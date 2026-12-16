import {cleanReport,redact,PRODUCT_VERSION} from './schema.mjs'
import {CHECK_NAMES,check} from './evidence.mjs'
import {readJSON} from '../../supabase/functions/migo-agent/validation.mjs'
import {executeTool} from '../agent/tools.js'
import {retrieve} from '../agent/catalog.js'
export function createSupportClient({endpoint,publishableKey,getSession,fetcher=fetch,enabled=false}){
 async function request(action,body,identity){
  if(!enabled)throw Error('SUPPORT_NOT_CONFIGURED')
  const {data}=await getSession();if(identity===null||(identity!==undefined&&data?.session?.user?.id!==identity)||!data?.session?.access_token)throw Error('AUTH_REQUIRED')
  const response=await fetcher(endpoint+'/'+action,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',apikey:publishableKey,Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body)})
  const value=await readJSON(response,2000000);if(!response.ok)throw Error(value.error||'BACKEND_UNAVAILABLE');return value
 }
 return {submit:({id,report,note='',confirmed,identity})=>{
  if(confirmed!==true)throw Error('CONFIRMATION_REQUIRED')
  return request('feedback',{id,report:cleanReport(report),note:redact(note),confirmed:true},identity).then(value=>{
   if(value.id!==id||value.saved!==true&&value.duplicate!==true)throw Error('INVALID_RECEIPT')
   return {id:value.id,saved:true,duplicate:value.duplicate===true}
  })
 },
 list:(filters,identity)=>request('admin-list',filters,identity),update:(body,identity)=>request('admin-update',{...body,resolution:redact(body.resolution),regression:redact(body.regression)},identity),
 status:async(identity)=>enabled?request('status',{},identity):{ready:false,enabled:false},
 diagnose:body=>request('diagnose',body),
 async sessionState(){try{const {data}=await getSession();return data?.session?.access_token?'present':'missing'}catch{return 'unknown'}},
 async health(url){try{const {data}=await getSession();const response=await fetcher(url,{headers:{apikey:publishableKey,...(data?.session?.access_token?{Authorization:'Bearer '+data.session.access_token}:{})},signal:AbortSignal.timeout(5000)});return {httpStatus:response.status,...await readJSON(response,100000)}}catch{return{unavailable:true}}},
 enabled}
}
export async function runDiagnostics({records=[],last={},online=true,session='unknown',health=async()=>({unavailable:true}),diagnose=null,feedbackStatus=null,tool=executeTool}={}){
 const at=new Date().toISOString(),report=cleanReport({...last,createdAt:at}),rows=new Map(CHECK_NAMES.map(name=>[name,check(name,'unknown','NOT_CHECKED','none',at)]))
 const put=c=>rows.set(c.name,c)
 if(!online)put(check('network','fail','BROWSER_OFFLINE','browser_hint',at))
 let h=null,d=null
 if(online){try{h=await health()}catch{};if(diagnose)try{d=await diagnose()}catch(e){if(e.message==='AUTH_REQUIRED')put(check('auth','blocked','SIGN_IN_REQUIRED','auth',at))}}
 const reached=h&&!h.unavailable&&Number.isInteger(h.httpStatus)||d?.service==='ok'
 if(online)put(check('network',reached?'pass':'unknown',reached?'HTTP_REACHABLE':'FETCH_FAILED',reached?'http':'browser_hint',at))
 if(h&&!h.unavailable){
  put(check('backend',h.service==='ok'?'pass':h.httpStatus===401?'pass':'fail',h.service==='ok'||h.httpStatus===401?'BACKEND_RESPONDED':'BACKEND_DEPENDENCY_FAILED','http',at))
  if(h.httpStatus===401)put(check('auth','fail','SESSION_REJECTED','auth',at))
  else if(session==='present'&&h.service==='ok')put(check('auth','pass','SESSION_VERIFIED','auth',at))
  else if(session==='missing')put(check('auth','blocked','SIGN_IN_REQUIRED','browser_hint',at))
  const blocked=['closed','blocked'].includes(h.modelPath)
  put(check('model',blocked?'blocked':h.modelPath==='ready_unverified'?'pass':'unknown',blocked?h.reasons?.includes('COST_POLICY_INVALID')?'BUDGET_POLICY_BLOCKED':'MODEL_DISABLED':h.modelPath==='ready_unverified'?'CONFIG_READY_NO_INFERENCE':'LEGACY_HEALTH_ONLY','database',at))
  put(check('api',h.upstream==='recent_failure'?'fail':'unknown',h.upstream==='recent_failure'?'RECENT_API_FAILURE':'NO_RECENT_AUTHENTICATED_PROBE','request_record',at))
  put(check('quota',h.quotaState==='available'?'pass':h.modelPath==='quota_exhausted'?'fail':h.reasons?.includes('NOT_ALLOWED')?'blocked':'unknown',h.quotaState==='available'?'ALLOWANCE_AVAILABLE':h.modelPath==='quota_exhausted'?'ALLOWANCE_EXHAUSTED':h.reasons?.includes('NOT_ALLOWED')?'USER_NOT_ALLOWED':session==='missing'?'SIGN_IN_REQUIRED':'LEGACY_HEALTH_ONLY','database',at))
 }else put(check('backend','unknown','FETCH_FAILED','http',at))
 if(d?.service==='ok'){
  for(const row of d.checks||[])if(CHECK_NAMES.includes(row.name))put(check(row.name,row.status,row.reason,row.source,row.checkedAt))
 }
 if(feedbackStatus&&online){try{const state=await feedbackStatus();put(check('feedback',state.ready&&state.enabled?'pass':'blocked',state.ready?state.enabled?'FEEDBACK_READY':'SUPPORT_DISABLED':'SUPPORT_NOT_DEPLOYED','database',at))}catch(e){put(check('feedback',e.message==='AUTH_REQUIRED'?'blocked':'unknown',e.message==='AUTH_REQUIRED'?'SIGN_IN_REQUIRED':'SUPPORT_NOT_DEPLOYED','http',at))}}
 const first=records.find(m=>typeof m.id==='string'),found=first?retrieve(records,first.id):[]
 if(!d?.checks?.some(c=>c.name==='retrieval'))put(check('retrieval',first&&found.some(m=>m.id===first.id)?'pass':'fail',first&&found.some(m=>m.id===first.id)?'LOCAL_SELF_CHECK':'SELF_CHECK_FAILED','local_self_check',at))
 try{const result=first?await tool({name:'query_culture',args:{id:first.id}},{records}):null;put(check('localTools',Array.isArray(result)?'pass':'fail',Array.isArray(result)?'LOCAL_SELF_CHECK':'SELF_CHECK_FAILED','local_self_check',at))}catch{put(check('localTools','fail','SELF_CHECK_FAILED','local_self_check',at))}
 if(!d?.checks?.some(c=>c.name==='tools'))put(check('tools','unknown','NO_TOOL_EVIDENCE','request_record',at))
 return cleanReport({...report,errorCode:report.errorCode==='NONE'?(h?.reasons?.[0]||(!reached?'HEALTH_UNAVAILABLE':'NONE')):report.errorCode,checks:[...rows.values()],productVersion:PRODUCT_VERSION})
}
