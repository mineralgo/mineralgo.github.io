import {analyzeTask} from './taskGrammar.js'
import {catalogTask} from './catalog.js'
// 2026-12-15: ordered task analysis -> explicit local admission -> entities.
function previousContext(previous,history){
 if(previous?.intent)return previous
 const users=(history||[]).map(m=>m.role==='user'?m.content:m.prompt).filter(t=>typeof t==='string')
 if(!users.length)return previous||{}
 const earlier=classifyIntent(users.at(-1),{history:users.slice(0,-1).slice(-5).map(content=>({role:'user',content}))})
 return {...previous,intent:earlier.kind,filters:earlier.localTask==='catalog'?earlier.filters:undefined}
}
export function classifyIntent(text,{image=false,previous={},history=[]}={}){
 const task=analyzeTask(text),context=previousContext(previous,history)
 let kind,localTask=null,filters=null,operation=null,rules=[...task.rules],confidence='high',reason
 if(image){kind='image';reason='image_input'}
 else if(task.families.length){kind=task.operationSignal?'mixed':task.families.includes('temporal')?'time_sensitive':'general_knowledge';reason='semantic_task_precedes_entities'}
 else if(task.reference){kind='action';localTask='reference';operation=task.reference.operation;rules.push('reference.exact_command');reason='whole_reference_command'}
 else {
  const local=catalogTask(text,context)
  if(local){kind=['open','favorite','reference_map'].includes(local.operation)?'action':'catalog';localTask=local.operation==='reference_map'?'reference_map':'catalog';filters=local.filters;operation=local.operation;rules.push(local.rule);reason='whole_task_and_complete_filters'}
  else if(task.followup&&['general_knowledge','time_sensitive','mixed'].includes(context.intent)){kind=context.intent;rules.push('context.semantic_followup');reason='semantic_context_retained'}
  else {kind='uncertain';confidence='low';rules.push(task.form?'catalog.target_not_fully_understood':'task.no_explicit_local_form');reason='model_resolves_uncertainty'}
 }
 return {kind,timeSensitive:task.families.includes('temporal')||kind==='time_sensitive',localTask,operation,filters,rules,reason,confidence,allowCatalogTools:['catalog','action','mixed','image','uncertain'].includes(kind),allowModelKnowledge:!['catalog','action'].includes(kind),requiresCatalogForActions:true}
}
