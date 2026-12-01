import {UUID,validateEvent,validAttribution} from '../../../src/analytics/schema.js'
import {buildReport,validateRange} from '../../../src/analytics/metrics.js'
const ORIGIN='https://mineralgo.github.io'
const key=(env,name,legacy)=>{try{return JSON.parse(env[name]||'{}').default||env[legacy]||''}catch{return ''}}
const fail=(code,status=400)=>{const e=Error(code);e.status=status;throw e}
async function json(response,max=64000){
 if(Number(response.headers.get('content-length'))>max)fail('PAYLOAD_TOO_LARGE',413)
 if(!response.body)fail('INVALID_JSON')
 const reader=response.body.getReader(),parts=[];let size=0
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)fail('PAYLOAD_TOO_LARGE',413);parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}
 try{return JSON.parse(new TextDecoder().decode(bytes))}catch{fail('INVALID_JSON')}
}
const exact=(obj,fields)=>{if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!fields.includes(k)))fail('INVALID_FIELDS')}
export function createAnalyticsHandler({env={},fetcher=fetch,clock=()=>Date.now(),hmac=async value=>{
 const secret=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.ANALYTICS_HASH_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',secret,new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,'0')).join('')
}}={}){
 const url=env.SUPABASE_URL,pub=key(env,'SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY'),secret=key(env,'SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY')
 return async request=>{
  const origin=request.headers.get('origin'),headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'}
  if(origin===ORIGIN)Object.assign(headers,{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'})
  const answer=(body,status=200)=>new Response(JSON.stringify(body),{status,headers})
  if(origin!==ORIGIN)return answer({error:'ORIGIN_DENIED'},403)
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers})
  if(request.method!=='POST')return answer({error:'METHOD_NOT_ALLOWED'},405)
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000)
  const call=async(path,options={},maximum=64000)=>{
   const response=await fetcher(url+path,{...options,signal:abort.signal,redirect:'error'}),body=await json(response,maximum)
   if(!response.ok){const message=String(body.message||'');fail(message.startsWith('ANALYTICS_')?message:'BACKEND_UNAVAILABLE',response.status===401?401:/ANALYTICS_(RATE|DAILY)_LIMIT/.test(message)?429:503)}
   return body
  }
  const rpc=(name,body,service=false,max=64000,token=null)=>call('/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:service?secret:pub,'Content-Type':'application/json',...(service?(secret.startsWith('eyJ')?{Authorization:'Bearer '+secret}:{}):{Authorization:token})},body:JSON.stringify(body)},max)
  try{
   if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url||'')||!pub||!secret)fail('NOT_CONFIGURED',503)
   if(!request.headers.get('content-type')?.startsWith('application/json'))fail('CONTENT_TYPE',415)
   const action=new URL(request.url).pathname.split('/').pop()
   if(!['collect','report','exclude','prune'].includes(action))fail('NOT_FOUND',404)
   const token=request.headers.get('authorization')
   let user=null,isAdmin=false
   if(token){
    if(!/^Bearer [A-Za-z0-9_.-]{20,8192}$/.test(token))fail('AUTH_REQUIRED',401)
    const response=await fetcher(url+'/auth/v1/user',{headers:{apikey:pub,Authorization:token},signal:abort.signal,redirect:'error'})
    if(!response.ok){await response.body?.cancel();fail('AUTH_REQUIRED',401)}
    user=await json(response)
    if(!UUID.test(user.id)||user.role!=='authenticated'||user.is_anonymous===true)fail('AUTH_REQUIRED',401)
    isAdmin=await rpc('is_atlas_admin',{},false,64000,token)===true
   }
   if(action!=='collect'&&!isAdmin)fail('ADMIN_REQUIRED',user?403:401)
   const body=await json(request,20000)
   if(action==='collect'){
    if(env.ANALYTICS_ENABLED!=='true'||(env.ANALYTICS_HASH_SECRET||'').length<32)fail('ANALYTICS_DISABLED',503)
    if(/bot|crawler|spider|headless|playwright|selenium/i.test(request.headers.get('user-agent')||'')||request.headers.get('sec-gpc')==='1'||request.headers.get('dnt')==='1')return answer({accepted:0,excluded:true})
    exact(body,['visitorId','sessionId','utm','events'])
    if(!UUID.test(body.visitorId)||!UUID.test(body.sessionId)||!validAttribution(body.utm)||!Array.isArray(body.events)||!body.events.length||body.events.length>20)fail('INVALID_BATCH')
    let events;try{events=body.events.map(validateEvent)}catch{fail('INVALID_EVENT')}
    // Client-provided IDs can never choose the authenticated account.
    const ip=request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||body.visitorId
    const date=new Date(clock()).toISOString().slice(0,10)
    const accepted=await rpc('analytics_ingest',{p_visitor:await hmac('visitor:'+body.visitorId),p_session:await hmac('session:'+body.sessionId),p_user_id:user?.id||null,p_events:events,p_utm:body.utm,p_is_test:isAdmin,p_rate_key:await hmac('rate:'+date+':'+ip)},true)
    return answer({accepted})
   }
   if(action==='exclude'){exact(body,['userId','excluded']);if(!UUID.test(body.userId)||typeof body.excluded!=='boolean')fail('INVALID_EXCLUSION');await rpc('analytics_set_exclusion',{p_user_id:body.userId,p_excluded:body.excluded},true);return answer({ok:true})}
   if(action==='prune'){exact(body,[]);await rpc('analytics_prune',{},true);return answer({ok:true})}
   exact(body,['from','to','channel','includeTest'])
   let range;try{range=validateRange(body,new Date(clock()).toISOString().slice(0,10))}catch{fail('INVALID_RANGE')}
   const snapshot=await rpc('analytics_snapshot',{p_from:range.from,p_to:range.to},true,16000000)
   snapshot.registrations=await rpc('analytics_accounts',{p_to:range.to},false,4000000,token)
   if(['events','registrations','ai','spans'].some(k=>!Array.isArray(snapshot[k])||snapshot[k].length>20000))fail('REPORT_TOO_LARGE',413)
   snapshot.events=snapshot.events.map(e=>({...e,is_test:e.is_test||e.excluded}))
   return answer({...buildReport(snapshot,range,clock()),collectionEnabled:snapshot.enabled===true})
  }catch(error){return answer({error:abort.signal.aborted?'REQUEST_TIMEOUT':error.status?error.message:'BACKEND_UNAVAILABLE'},abort.signal.aborted?504:error.status||503)}
  finally{clearTimeout(timer)}
 }
}
