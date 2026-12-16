import {TASK_RULES,LOCAL_FORMS} from './taskGrammar.js'
const ruleIds=new Set([...TASK_RULES,...LOCAL_FORMS].map(r=>r.id).concat(['context.filter_followup','reference.exact_command','context.semantic_followup','catalog.target_not_fully_understood','task.no_explicit_local_form']))
// 2026-12-15: development-only bounded metadata. Never prompts, aliases or IDs of users.
const flags=new Set(['local_catalog','local_reference','local_reference_map','remote','model_unavailable'])
const kinds=new Set(['catalog','action','mixed','general_knowledge','time_sensitive','uncertain','image'])
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)?v:null
export function createRouteRecorder({enabled=false,logger=console.debug,limit=50}={}){
 const rows=[]
 return {record(input){
  if(!enabled)return
  const row={at:new Date().toISOString(),routingVersion:'task-gate-20261215',decisionId:uuid(input.decisionId),event:['selected','outcome'].includes(input.event)?input.event:'outcome',intent:kinds.has(input.intent)?input.intent:'uncertain',route:flags.has(input.route)?input.route:'remote',
   confidence:['high','low'].includes(input.confidence)?input.confidence:'low',
   rules:(input.rules||[]).filter(r=>ruleIds.has(r)).slice(0,12),
   reason:['image_input','semantic_task_precedes_entities','whole_reference_command','whole_task_and_complete_filters','semantic_context_retained','model_resolves_uncertainty'].includes(input.reason)?input.reason:'model_resolves_uncertainty',
   remoteProviderInvoked:input.remoteProviderInvoked===true,proxyRequestMade:typeof input.proxyRequestMade==='boolean'?input.proxyRequestMade:null,cacheHit:input.cacheHit===true,
   modelCallStatus:['reported_called','reported_not_called','unknown'].includes(input.modelCallStatus)?input.modelCallStatus:'unknown',
   reportedModelCalls:Number.isInteger(input.reportedModelCalls)&&input.reportedModelCalls>=0&&input.reportedModelCalls<=2?input.reportedModelCalls:null,
   traceId:uuid(input.traceId),requestId:uuid(input.requestId),
   outcome:['succeeded','failed','unavailable'].includes(input.outcome)?input.outcome:null}
  rows.push(row);if(rows.length>limit)rows.shift();try{logger('[Migo routing]',structuredClone(row))}catch{}
 },read:()=>structuredClone(rows),clear:()=>{rows.length=0}}
}
