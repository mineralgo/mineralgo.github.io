import {reconcileBatch,generationReceipt,validGeneration} from './core.mjs'
import {readJSON,uuid} from '../migo-agent/validation.mjs'
const origin='https://mineralgo.github.io'
function key(env,name,legacy){try{return JSON.parse(env[name]||'{}').default||env[legacy]||''}catch{return ''}}
export function createBillingHandler({env={},fetcher=fetch}={}){
 const url=env.SUPABASE_URL,secret=key(env,'SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY'),publishable=key(env,'SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY')
 return async request=>{
  const headers={'Content-Type':'application/json','Cache-Control':'no-store'}
  const answer=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers})
  const action=new URL(request.url).pathname.split('/').at(-1)
  if(action!=='tick'){
   if(request.headers.get('origin')!==origin)return answer({error:'ORIGIN_DENIED'},403)
   Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'})
  }
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers})
  if(request.method!=='POST')return answer({error:'METHOD_NOT_ALLOWED'},405)
  if(!secret||!publishable||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url||''))return answer({error:'BILLING_NOT_CONFIGURED'},503)
  async function rpc(name,args,asUser){
   const response=await fetcher(url+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),headers:{apikey:asUser?publishable:secret,...(asUser?{Authorization:asUser}:secret.startsWith('eyJ')?{Authorization:'Bearer '+secret}:{}),'Content-Type':'application/json'},body:JSON.stringify(args)})
   const result=await readJSON(response,2000000)
   if(!response.ok)throw Error(['ADMIN_REQUIRED','AUTH_REQUIRED','INVALID_INPUT','INVALID_NONCE','POLICY_CONFLICT'].includes(result.message)?result.message:'BILLING_UNAVAILABLE')
   return result
  }
  try{
   if(!request.headers.get('content-type')?.startsWith('application/json'))return answer({error:'CONTENT_TYPE'},415)
   const body=await readJSON(request,16000)
   if(action==='tick'){
    if(env.MIGO_RECONCILIATION_ENABLED!=='true')return answer({paused:true,queried:0})
    if(Object.keys(body).some(k=>k!=='nonce')||typeof body.nonce!=='string'||!/^[a-f0-9]{64}$/.test(body.nonce))return answer({error:'INVALID_NONCE'},401)
    const result=await reconcileBatch({enabled:true,key:env.OPENROUTER_API_KEY,nonce:body.nonce,fetcher,rpc:(a,p)=>rpc('migo_billing_service',{p_action:a,p:p})})
    return answer(result)
   }
   if(!['list','policy','receipt'].includes(action))return answer({error:'NOT_FOUND'},404)
   const token=request.headers.get('authorization')
   if(!/^Bearer [\w.-]{20,8192}$/.test(token||''))return answer({error:'AUTH_REQUIRED'},401)
   const auth=await fetcher(url+'/auth/v1/user',{headers:{apikey:publishable,Authorization:token},redirect:'error',signal:AbortSignal.timeout(5000)})
   if(!auth.ok)return answer({error:'AUTH_REQUIRED'},401)
   const user=await readJSON(auth,64000)
   if(!uuid(user.id)||user.role!=='authenticated'||user.is_anonymous)return answer({error:'AUTH_REQUIRED'},401)
   if(action==='receipt'){
    if(!body||Object.keys(body).some(k=>!['requestId','round'].includes(k))||!uuid(body.requestId)||![1,2].includes(body.round))throw Error('INVALID_INPUT')
    const day=new Date().toISOString().slice(0,10)
    const snapshot=await rpc('migo_billing_admin',{p_action:'list',p:{from:day,to:day}},token)
    const record=snapshot.calls?.find(c=>c.request_id===body.requestId&&c.round===body.round)
    if(!record||!validGeneration(record.generation_id))return answer({error:'RECEIPT_NOT_FOUND'},404)
    if(!env.OPENROUTER_API_KEY)return answer({error:'BILLING_NOT_CONFIGURED'},503)
    // Read one already-recorded generation. No inference, no settlement or AI switch writes.
    const upstream=await fetcher('https://openrouter.ai/api/v1/generation?id='+encodeURIComponent(record.generation_id),{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+env.OPENROUTER_API_KEY},signal:AbortSignal.timeout(7000)})
    if(!upstream.ok){await upstream.body?.cancel();return answer({error:upstream.status===429?'BILLING_RATE_LIMITED':[401,403].includes(upstream.status)?'BILLING_AUTH_REQUIRED':'RECEIPT_UNAVAILABLE',upstreamStatus:upstream.status},upstream.status===429?429:502)}
    const receipt=generationReceipt(await readJSON(upstream,64000),record)
    return answer({requestId:body.requestId,round:body.round,model:record.model,...receipt,source:'openrouter_generation',verifiedAt:new Date().toISOString()})
   }
   return answer(await rpc('migo_billing_admin',{p_action:action,p:body},token))
  }catch(e){const code=['AUTH_REQUIRED','ADMIN_REQUIRED','INVALID_INPUT','INVALID_NONCE','POLICY_CONFLICT'].includes(e.message)?e.message:'BILLING_UNAVAILABLE';return answer({error:code},['AUTH_REQUIRED','INVALID_NONCE'].includes(code)?401:code==='ADMIN_REQUIRED'?403:code==='BILLING_UNAVAILABLE'?503:400)}
 }
}
