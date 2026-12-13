import {cleanReport,redact,PRODUCT_VERSION} from './schema.mjs'
import {executeTool} from '../agent/tools.js'
import {retrieve} from '../agent/catalog.js'
export function createSupportClient({endpoint,publishableKey,getSession,fetcher=fetch,enabled=false}){
 async function request(action,body,identity){
  if(!enabled)throw Error('SUPPORT_NOT_CONFIGURED')
  const {data}=await getSession();if(identity===null||(identity!==undefined&&data?.session?.user?.id!==identity)||!data?.session?.access_token)throw Error('AUTH_REQUIRED')
  const response=await fetcher(endpoint+'/'+action,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',apikey:publishableKey,Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body)})
  const value=await response.json();if(!response.ok)throw Error(value.error||'BACKEND_UNAVAILABLE');return value
 }
 return {submit:({id,report,note,confirmed,identity})=>{if(confirmed!==true)throw Error('CONFIRMATION_REQUIRED');return request('feedback',{id,report:cleanReport(report),note:redact(note),confirmed:true},identity)},
 list:(filters,identity)=>request('admin-list',filters,identity),update:(body,identity)=>request('admin-update',{...body,resolution:redact(body.resolution),regression:redact(body.regression)},identity),
 async health(url){if(!enabled)return {unavailable:true};const {data}=await getSession();try{const response=await fetcher(url,{headers:{apikey:publishableKey,...(data?.session?.access_token?{Authorization:'Bearer '+data.session.access_token}:{})},signal:AbortSignal.timeout(5000)});return {httpStatus:response.status,...await response.json()}}catch{return{unavailable:true}}},enabled}
}
export async function runDiagnostics({records=[],last={},online=true,health=async()=>({unavailable:true}),tool=executeTool}={}){
 const report=cleanReport({...last,createdAt:new Date().toISOString()}),checks=[]
 checks.push({name:'network',status:online?'pass':'fail'})
 let h=null;try{h=online?await health():null}catch{}
 checks.push({name:'backend',status:!h||h.unavailable?'unknown':h.service==='ok'?'pass':'fail'})
 checks.push({name:'model',status:h?.modelPath==='closed'||h?.modelPath==='blocked'?'blocked':h?.modelPath==='upstream_unavailable'?'fail':'unknown'})
 checks.push({name:'quota',status:h?.modelPath==='quota_exhausted'?'fail':h?.reasons?.some(c=>c.includes('DAILY_LIMIT'))?'fail':h?.quotaState==='available'?'pass':'unknown'})
 const first=records.find(m=>typeof m.id==='string'),found=first?retrieve(records,first.id):[]
 checks.push({name:'retrieval',status:first&&found.some(m=>m.id===first.id)?'pass':'fail'})
 // Read-only tool check; no map movement, no favorites, no model.
 try{const result=first?await tool({name:'query_culture',args:{id:first.id}},{records}):null;checks.push({name:'tools',status:Array.isArray(result)?'pass':'fail'})}catch{checks.push({name:'tools',status:'fail'})}
 return cleanReport({...report,errorCode:report.errorCode==='NONE'?(h?.reasons?.[0]||(!h||h.unavailable?'HEALTH_UNAVAILABLE':'NONE')):report.errorCode,checks,productVersion:PRODUCT_VERSION})
}
