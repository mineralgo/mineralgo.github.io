import {agentErrorExperience} from './errorExperience.js'
// No vendor key is accepted here. All model requests use the authenticated proxy.
export class RemoteAgentError extends Error {
  constructor(code,diagnostic=null){super(code);this.code=code;this.diagnostic=diagnostic}
}
export function agentErrorText(error,en){return agentErrorExperience(error,en).text}
export function boundedHistory(messages){
  const result=[];let remaining=6000
  for(const message of messages.slice(-3).reverse()){
    const turns=[{role:'user',content:String(message.prompt||'').slice(0,1000)},{role:'assistant',content:String(message.text||'').slice(0,1500)}]
    const length=turns.reduce((sum,m)=>sum+m.content.length,0)
    if(length>remaining)break
    remaining-=length;result.unshift(...turns)
  }
  return result
}
async function encodeImage(image){
  if(!image)return undefined
  const bytes=new Uint8Array(await image.arrayBuffer());let binary=''
  for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192))
  return {mime:image.type,base64:btoa(binary)}
}
export function createRemoteProvider({endpoint,publishableKey,getSession,fetcher=fetch,makeId=()=>crypto.randomUUID(),now=()=>Date.now()}){
  const cache=new Map()
  return {mode:'remote',clear:()=>cache.clear(),async reply({text,image,previous={},english,history=[],signal,onInvocation=()=>{}}){
    try{onInvocation({proxyRequestMade:false,modelCallStatus:'reported_not_called',reportedModelCalls:0})}catch{}
    const {data,error}=await getSession()
    if(error||!data?.session?.user?.id||!data.session.access_token)throw new RemoteAgentError('AUTH_REQUIRED')
    const userId=data.session.user.id
    const body={requestId:makeId(),text,kind:image?'vision':/深入|研究|research|in.depth/i.test(text)?'research':'text',language:english?'en':'zh-CN',history:boundedHistory(history),previousIds:(previous.ids||[]).slice(0,114),image:await encodeImage(image)}
    const key=JSON.stringify({userId,text,history:body.history,previousIds:body.previousIds,language:body.language})
    if(!image){const hit=cache.get(key);if(hit&&now()-hit.time<600000)return {...hit.reply,cacheHit:true,usage:{model:hit.reply.usage?.model,providerCalls:0,promptTokens:0,completionTokens:0,costUsd:0}}}
    const abort=new AbortController(),cancel=()=>abort.abort()
    signal?.addEventListener('abort',cancel,{once:true})
    const timer=setTimeout(cancel,28000)
    try{
      if(signal?.aborted)throw new RemoteAgentError('REQUEST_TIMEOUT')
      try{onInvocation({proxyRequestMade:true,modelCallStatus:'unknown',reportedModelCalls:null})}catch{}
      const response=await fetcher(endpoint,{method:'POST',signal:abort.signal,redirect:'error',headers:{'Content-Type':'application/json',Authorization:`Bearer ${data.session.access_token}`,apikey:publishableKey},body:JSON.stringify(body)})
      const value=await response.json()
      const early=['auth','input','reserve','model_catalog','catalog_read'].includes(value.diagnostic?.stage)
      try{onInvocation({proxyRequestMade:true,modelCallStatus:early&&!response.ok?'reported_not_called':'unknown',...(early&&!response.ok?{reportedModelCalls:0}:{})})}catch{}
      if(!response.ok)throw new RemoteAgentError(value.error||'BACKEND_UNAVAILABLE',value.diagnostic)
      if(typeof value.text!=='string'||value.text.length>12000||!Array.isArray(value.ids)||value.ids.length>114||!value.ids.every(id=>typeof id==='string')||!Array.isArray(value.actions||[])||(value.actions||[]).some(call=>call.name!=='open_mineral'||typeof call.args?.id!=='string'))throw new RemoteAgentError('INVALID_MODEL_RESPONSE')
      if(!image){if(cache.size>=24)cache.delete(cache.keys().next().value);cache.set(key,{time:now(),reply:value})}
      return value
    }catch(error){if(error instanceof RemoteAgentError)throw error;throw new RemoteAgentError(abort.signal.aborted?'REQUEST_TIMEOUT':'BACKEND_UNAVAILABLE')}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
  }}
}
