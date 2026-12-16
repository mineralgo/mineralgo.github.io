import {check} from '../../../src/diagnostics/evidence.mjs'
import {validateModel,readJSON} from '../migo-agent/validation.mjs'
// Read-only diagnosis. Never reserves quota, reads a private model key value, or calls inference.
export function createSupportDiagnostics({env,rpc,fetcher=fetch,clock=()=>Date.now()}){
 let catalogCache=null,inflight=null;const checksByUser=new Map()
 async function publicCatalog(){
  if(catalogCache&&clock()-catalogCache.at<60000)return catalogCache.data
  if(inflight)return inflight
  inflight=(async()=>{const r=await fetcher('https://openrouter.ai/api/v1/models',{method:'GET',redirect:'error',signal:AbortSignal.timeout(3500)});if(!r.ok){await r.body?.cancel();throw Error('PUBLIC_API_UNREACHABLE')}const data=await readJSON(r,6000000);if(!Array.isArray(data.data))throw Error('PUBLIC_API_UNREACHABLE');catalogCache={at:clock(),data:data.data};return data.data})()
  try{return await inflight}finally{inflight=null}
 }
 return async({user,token,requestId=null,kind='text'})=>{
  const now=clock(),at=new Date(now).toISOString(),last=checksByUser.get(user.id)
  if(last&&now-last.at<15000&&last.requestId===requestId&&last.kind===kind&&last.result)return {...last.result,cached:true}
  if(last&&now-last.at<15000)return {service:'ok',checks:[check('auth','pass','SESSION_VERIFIED','auth',at),check('model','unknown','DIAGNOSTIC_RATE_LIMITED','edge',at)],rateLimited:true}
  checksByUser.set(user.id,{at:now,requestId,kind,result:null});if(checksByUser.size>100)checksByUser.delete(checksByUser.keys().next().value)
  const jobs=await Promise.allSettled([rpc('migo_support_snapshot',{p_user_id:user.id,p_request_id:requestId}),publicCatalog(),(async()=>{
   const r=await fetcher(env.SUPABASE_URL+'/rest/v1/minerals?select=id&limit=1',{headers:{apikey:env.PUBLIC_KEY,Authorization:token},redirect:'error',signal:AbortSignal.timeout(3500)});if(!r.ok){await r.body?.cancel();return null}return readJSON(r,20000)
  })()])
  const snapshot=jobs[0].status==='fulfilled'?jobs[0].value:null,catalog=jobs[1].status==='fulfilled'?jobs[1].value:null,catalogRead=jobs[2].status==='fulfilled'?jobs[2].value:null
  const checks=[check('backend','pass','BACKEND_RESPONDED','edge',at),check('auth','pass','SESSION_VERIFIED','auth',at)]
  checks.push(check('api',catalog?'pass':'unknown',catalog?'PUBLIC_API_REACHABLE_AUTH_UNTESTED':'PUBLIC_API_UNREACHABLE','public_catalog',at))
  const selected={text:env.MIGO_TEXT_MODEL,vision:env.MIGO_VISION_MODEL,research:env.MIGO_RESEARCH_MODEL}[kind]
  let modelReason='CONFIG_READY_NO_INFERENCE',modelStatus='pass'
  if(!selected?.endsWith(':free')){modelReason='MODEL_NOT_CONFIGURED';modelStatus='fail'}
  else if(!env.OPENROUTER_API_KEY){modelReason='KEY_NOT_CONFIGURED';modelStatus='fail'}
  else if(env.MIGO_ENABLED!=='true'){modelReason='MODEL_DISABLED';modelStatus='blocked'}
  else if(!snapshot){modelReason='SNAPSHOT_UNAVAILABLE';modelStatus='unknown'}
  else if(!snapshot.freeOnly||snapshot.dailyBudgetUsd!==0||snapshot.paidEnabled){modelReason='BUDGET_POLICY_BLOCKED';modelStatus='blocked'}
  else if(!snapshot.enabled){modelReason='MODEL_DISABLED';modelStatus='blocked'}
  else if(!snapshot.allowedModels?.includes(selected)){modelReason='MODEL_NOT_ALLOWED';modelStatus='blocked'}
  else if(!catalog){modelReason='PUBLIC_API_UNREACHABLE';modelStatus='unknown'}
  else{try{validateModel(catalog.find(m=>m.id===selected),kind)}catch(e){modelReason=e.code==='MODEL_NOT_AVAILABLE'?'MODEL_NOT_LISTED':e.code==='MODEL_NOT_FREE'?'MODEL_NOT_FREE':'MODEL_CAPABILITY_MISSING';modelStatus='fail'}}
  checks.push(check('model',modelStatus,modelReason,'database',at))
  let quotaStatus='unknown',quotaReason='SNAPSHOT_UNAVAILABLE'
  if(snapshot){quotaStatus=snapshot.userAllowed===false?'blocked':snapshot.siteExhausted||snapshot.userExhausted?'fail':'pass';quotaReason=snapshot.userAllowed===false?'USER_NOT_ALLOWED':quotaStatus==='fail'?'ALLOWANCE_EXHAUSTED':'ALLOWANCE_AVAILABLE'}
  checks.push(check('quota',quotaStatus,quotaReason,'database',at))
  checks.push(check('feedback',snapshot?snapshot.supportEnabled?'pass':'blocked':'unknown',snapshot?snapshot.supportEnabled?'FEEDBACK_READY':'SUPPORT_DISABLED':'SNAPSHOT_UNAVAILABLE','database',at))
  checks.push(check('retrieval',Array.isArray(catalogRead)?catalogRead.length?'pass':'unknown':'fail',Array.isArray(catalogRead)?catalogRead.length?'CATALOG_READABLE':'CATALOG_EMPTY':'CATALOG_READ_FAILED','database',at))
  const r=snapshot?.request,tool=snapshot?.tool
  checks.push(check('response',r?r.status==='succeeded'?'pass':r.status==='reserved'?'unknown':'fail':'unknown',r?r.status==='succeeded'?'REQUEST_SUCCEEDED':r.status==='reserved'?'REQUEST_PENDING':'REQUEST_FAILED':'NO_REQUEST_EVIDENCE','request_record',r?.at||at))
  checks.push(check('tools',tool?tool.failed?'fail':'pass':'unknown',tool?tool.failed?'TOOL_FAILED':'TOOL_EXECUTED':'NO_TOOL_EVIDENCE','request_record',tool?.at||at))
  if(r?.upstreamAt&&now-Date.parse(r.upstreamAt)>=0&&now-Date.parse(r.upstreamAt)<300000){
   const code=r.upstreamStatus
   if(Number.isInteger(code)&&code>=200){const api=checks.find(c=>c.name==='api');Object.assign(api,check('api',code<300?'pass':'fail',code<300?'RECENT_API_RESPONSE':'RECENT_API_FAILURE','request_record',r.upstreamAt))}
  }
  const result={service:'ok',schemaVersion:2,checkedAt:at,inferencePerformed:false,checks,quota:snapshot?{userRemaining:snapshot.userRemaining,siteRemaining:snapshot.siteRemaining}:null}
  checksByUser.set(user.id,{at:now,requestId,kind,result});return result
 }
}
