import {createSupportDiagnostics} from './diagnose.mjs'
import {configuredModel} from '../migo-agent/deployment.mjs'
import {CHECK_NAMES} from '../../../src/diagnostics/evidence.mjs'
import {cleanReport,redact} from '../../../src/diagnostics/schema.mjs'
import {readJSON,uuid} from '../migo-agent/validation.mjs'
const ORIGIN='https://mineralgo.github.io'
const allowed=new Set(['schemaVersion','productVersion','traceId','requestId','stage','errorCode','model','durationMs','httpStatus','promptTokens','completionTokens','costUsd','checks','createdAt'])
const statuses=['new','triaged','in_progress','resolved'],causes=['unknown','network','model','routing','retrieval','tools','quota','protocol','data','security']
export function validateFeedback(input){
 if(!input||Object.keys(input).some(k=>!['id','report','note','confirmed'].includes(k))||!uuid(input.id)||input.confirmed!==true||!input.report||typeof input.report!=='object'||Array.isArray(input.report)||Object.keys(input.report).some(k=>!allowed.has(k))||typeof input.note!=='string'||input.note.length>3000)throw Error('INVALID_FEEDBACK')
 if(input.report.checks&&(!Array.isArray(input.report.checks)||input.report.checks.length>CHECK_NAMES.length||input.report.checks.some(c=>!c||Object.keys(c).some(k=>!['name','status','reason','source','checkedAt'].includes(k)))))throw Error('INVALID_REPORT')
 return {id:input.id,report:cleanReport(input.report),note:redact(input.note),confirmed:true}
}
export function validateFilters(input,now=Date.now()){
 if(!input||Object.keys(input).some(k=>!['from','to','version','model','error','traceId'].includes(k)))throw Error('INVALID_FILTERS')
 const from=Date.parse(input.from+'T00:00:00Z'),to=Date.parse(input.to+'T00:00:00Z')
 if(!/^\d{4}-\d{2}-\d{2}$/.test(input.from)||!Number.isFinite(from)||new Date(from).toISOString().slice(0,10)!==input.from||!Number.isFinite(to)||new Date(to).toISOString().slice(0,10)!==input.to||to<from||to-from>89*86400000||to>Date.parse(new Date(now).toISOString().slice(0,10)))throw Error('INVALID_RANGE')
 for(const key of ['version','model','error'])if(input[key]!==undefined&&(typeof input[key]!=='string'||input[key].length>200||/[^\w./:-]/.test(input[key])))throw Error('INVALID_FILTERS')
 if(input.traceId&&!uuid(input.traceId))throw Error('INVALID_FILTERS')
 return input
}
export function createSupportHandler({env,fetcher=fetch,clock=()=>Date.now()}){
 const secret=(()=>{try{return JSON.parse(env.SUPABASE_SECRET_KEYS||'{}').default||env.SUPABASE_SERVICE_ROLE_KEY}catch{return null}})()
 const publishable=(()=>{try{return JSON.parse(env.SUPABASE_PUBLISHABLE_KEYS||'{}').default||env.SUPABASE_ANON_KEY}catch{return null}})()
 const diagnosticEnv={...env,PUBLIC_KEY:publishable,MIGO_ENABLED:configuredModel('MIGO_ENABLED',env.MIGO_ENABLED),...Object.fromEntries(['MIGO_TEXT_MODEL','MIGO_VISION_MODEL','MIGO_RESEARCH_MODEL'].map(n=>[n,configuredModel(n,env[n])]))}
 const diagnose=createSupportDiagnostics({env:diagnosticEnv,fetcher,clock,rpc:async(name,args)=>{
  const r=await fetcher(env.SUPABASE_URL+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:secret,...(secret?.startsWith('eyJ')?{Authorization:'Bearer '+secret}:{}),'Content-Type':'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(5000)})
  const value=await readJSON(r,100000);if(!r.ok)throw Error('SNAPSHOT_UNAVAILABLE');return value
 }})
 return async request=>{
  const headers={'Content-Type':'application/json','Cache-Control':'no-store'}
  const answer=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers})
  if(request.headers.get('origin')!==ORIGIN)return answer({error:'ORIGIN_DENIED'},403)
  Object.assign(headers,{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'})
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers})

  if(request.method!=='POST')return answer({error:'METHOD_NOT_ALLOWED'},405)
  if(!publishable||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.SUPABASE_URL||''))return answer({error:'SUPPORT_NOT_CONFIGURED'},503)
  const token=request.headers.get('authorization')
  if(!/^Bearer [\w.-]{20,8192}$/.test(token||''))return answer({error:'AUTH_REQUIRED'},401)
  try{
   const auth=await fetcher(env.SUPABASE_URL+'/auth/v1/user',{headers:{apikey:publishable,Authorization:token},redirect:'error',signal:AbortSignal.timeout(5000)})
   if(!auth.ok)return answer({error:'AUTH_REQUIRED'},401)
   const user=await readJSON(auth,64000)
   if(!uuid(user.id)||user.role!=='authenticated'||user.is_anonymous)return answer({error:'AUTH_REQUIRED'},401)
   if(!request.headers.get('content-type')?.startsWith('application/json'))return answer({error:'CONTENT_TYPE'},415)
   const action=new URL(request.url).pathname.split('/').at(-1),body=await readJSON(request,64000)
   let payload
   if(action==='diagnose'){
    if(!body||Object.keys(body).some(k=>!['requestId','kind'].includes(k))||body.requestId!==undefined&&body.requestId!==null&&!uuid(body.requestId)||body.kind!==undefined&&!['text','vision','research'].includes(body.kind))throw Error('INVALID_REPORT')
    return answer(await diagnose({user,token,requestId:body.requestId,kind:body.kind}))
   }
   if(env.MIGO_SUPPORT_ENABLED!=='true')return answer({error:'SUPPORT_NOT_CONFIGURED'},503)
   if(action==='status'){if(Object.keys(body).length)throw Error('INVALID_REPORT');payload={}}
   else if(action==='feedback')payload=validateFeedback(body)
   else if(action==='admin-list')payload=validateFilters(body)
   else if(action==='admin-update'){
    if(!body||Object.keys(body).some(k=>!['id','status','badcase','cause','resolution','regression'].includes(k))||!uuid(body.id)||!statuses.includes(body.status)||!causes.includes(body.cause)||typeof body.badcase!=='boolean'||typeof body.resolution!=='string'||typeof body.regression!=='string'||body.resolution.length>3000||body.regression.length>3000)throw Error('INVALID_UPDATE')
    payload={...body,resolution:redact(body.resolution),regression:redact(body.regression)}
   }else return answer({error:'NOT_FOUND'},404)
   const rpc=await fetcher(env.SUPABASE_URL+'/rest/v1/rpc/migo_support',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{apikey:publishable,Authorization:token,'Content-Type':'application/json'},body:JSON.stringify({p_actor:user.id,p_action:action,p_data:payload})})
   const value=await readJSON(rpc,2000000)
   if(!rpc.ok){const code=['SUPPORT_DISABLED','ADMIN_REQUIRED','RATE_LIMIT','FEEDBACK_CONFLICT','NOT_FOUND','REPORT_TOO_LARGE','INVALID_FILTERS','CONFIRMATION_REQUIRED'].find(c=>value.message===c)||'BACKEND_UNAVAILABLE';return answer({error:code},code==='ADMIN_REQUIRED'?403:code==='RATE_LIMIT'?429:code==='FEEDBACK_CONFLICT'?409:503)}
   if(action==='feedback'&&(value.saved!==true&&value.duplicate!==true||value.id!==body.id))return answer({error:'INVALID_RECEIPT'},502)
   return answer(value)
  }catch(e){const code=['INVALID_FEEDBACK','INVALID_REPORT','INVALID_RANGE','INVALID_FILTERS','INVALID_UPDATE','BODY_TOO_LARGE','INVALID_JSON'].includes(e.message)?e.message:'BACKEND_UNAVAILABLE';return answer({error:code},code==='BACKEND_UNAVAILABLE'?503:400)}
 }
}
