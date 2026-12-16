import {classifyIntent} from './intent.js'
import {localReferenceReply} from './localCommands.js'
import {mockReply} from './mock.js'
// All modes share task admission; catalog-only mode never substitutes entity search for reasoning.
export function createAgentProvider({mode='mock',remote=null,onRouteDecision=()=>{}}={}){
 if(mode!=='mock'&&(mode!=='remote'||typeof remote?.reply!=='function'))throw new Error('An authenticated backend provider is required')
 const report=row=>{try{onRouteDecision(row)}catch{}}
 return {mode,clear:()=>remote?.clear?.(),async reply(input){
  const decision=classifyIntent(input.text,{image:!!input.image,previous:input.previous,history:input.history})
  const selected={decisionId:crypto.randomUUID(),intent:decision.kind,confidence:decision.confidence,rules:decision.rules,reason:decision.reason,
   route:decision.localTask==='reference'?'local_reference':decision.localTask==='reference_map'?'local_reference_map':decision.localTask==='catalog'?'local_catalog':mode==='remote'?'remote':'model_unavailable'}
  report({...selected,event:'selected',remoteProviderInvoked:false})
  if(decision.localTask){
   let reply
   if(decision.localTask==='reference')reply=localReferenceReply(input)
   else if(decision.localTask==='reference_map'){
    const known=new Set(input.records.map(r=>r.id)),ids=[...new Set(input.previous?.ids||[])].filter(id=>known.has(id))
    reply={text:input.english?(ids.length?'Showing those catalog records.':'Choose catalog results first.'):(ids.length?'正在地图上展示这些图鉴记录。':'请先选择图鉴记录，再显示到地图。'),ids,actions:[],suppressMap:!ids.length,reference:true}
   }else reply=await mockReply({...input,filters:decision.filters})
   report({...selected,event:'outcome',outcome:'succeeded',remoteProviderInvoked:false,proxyRequestMade:false,modelCallStatus:'reported_not_called',reportedModelCalls:0})
   return {...reply,answerIntent:decision.kind,routeDecision:decision,provider:'local',usage:{providerCalls:0,costUsd:0}}
  }
  if(mode==='mock'){
   const text=input.english?'This question needs AI reasoning. Only catalog queries are available in this mode; sign in to an account with AI access. I have not replaced your question with keyword results.':'这个问题需要知识推理。当前仅开放图鉴查询，请登录已开放 AI 的账户后再试；我没有把问题替换成关键词结果。'
   report({...selected,event:'outcome',outcome:'unavailable',remoteProviderInvoked:false,proxyRequestMade:false,modelCallStatus:'reported_not_called',reportedModelCalls:0})
   return {text,ids:[],actions:[],requiresModel:true,imagePending:!!input.image,provider:'local',answerIntent:decision.kind,usage:{providerCalls:0,costUsd:0}}
  }
  let transport={}
  try{
   const reply=await remote.reply({...input,onInvocation:value=>{transport={...transport,...value}}})
   const n=reply.cacheHit?0:reply.usage?.providerCalls
   report({...selected,...transport,event:'outcome',outcome:'succeeded',remoteProviderInvoked:true,cacheHit:reply.cacheHit===true,
    modelCallStatus:Number.isInteger(n)?n>0?'reported_called':'reported_not_called':transport.modelCallStatus||'unknown',reportedModelCalls:Number.isInteger(n)?n:null,traceId:reply.diagnostic?.traceId,requestId:reply.requestId})
   return {...reply,routeDecision:decision}
  }catch(error){
   report({...selected,...transport,event:'outcome',outcome:'failed',remoteProviderInvoked:true,traceId:error.diagnostic?.traceId,requestId:error.diagnostic?.requestId})
   throw error
  }
 }}
}
export function routeTask({image=false,research=false,deterministic=false}){
 if(deterministic&&!image)return 'local'
 if(image)return 'vision'
 return research?'research':'text'
}
