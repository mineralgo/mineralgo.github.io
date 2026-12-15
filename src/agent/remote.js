// No vendor key is accepted here. All model requests use the authenticated proxy.
const messages={
  RESULT_CONSTRAINT_MISMATCH:['检索结果未满足你指定的矿物和地区条件，未执行地图或收藏操作。可重试或提交反馈。','The result did not match your mineral and region constraints. No map or favorite action was performed.'],
  MODEL_NOT_AVAILABLE:['当前免费模型未在可用目录中，未转用付费模型。请联系管理员更新配置。','The selected free model is unavailable; no paid fallback was used. Contact the administrator.'],
  AUTH_REQUIRED:['请先登录后使用 AI 分析。','Sign in to use AI analysis.'],
  AI_DISABLED:['AI 分析尚未启用，可继续使用图鉴和地图。','AI analysis is not enabled. The catalog and map remain available.'],
  USER_DAILY_LIMIT:['今天的 AI 额度已用完，明天再来探索吧。','Your daily AI allowance is used up. Try again tomorrow.'],
  SITE_DAILY_LIMIT:['今天全站 AI 额度已用完，请稍后再试。','The site AI allowance is used up for today.'],
  NOT_ALLOWED:['AI 正在小范围测试，你的账户暂未开放。','AI is in a limited trial and is not yet available to your account.'],
  RATE_LIMIT:['请求过于频繁，请稍等再试。','Please wait before sending another AI request.'],
  REQUEST_TIMEOUT:['分析超时，未自动重试。可稍后检查并重试。','Analysis timed out. It was not automatically retried.'],
  REQUEST_ALREADY_USED:['这次请求已处理或正在处理中，未重复调用模型。','This request is already processing or completed; the model was not called again.'],
}
export class RemoteAgentError extends Error {
  constructor(code,diagnostic=null){super(code);this.code=code;this.diagnostic=diagnostic}
}
export function agentErrorText(error,en){const pair=messages[error?.code];return pair?pair[en?1:0]:(en?'AI is temporarily unavailable. It was not automatically retried.':'AI 暂时不可用，未自动重试。')}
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
  return {mode:'remote',clear:()=>cache.clear(),async reply({text,image,previous={},english,history=[],signal}){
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
      const response=await fetcher(endpoint,{method:'POST',signal:abort.signal,redirect:'error',headers:{'Content-Type':'application/json',Authorization:`Bearer ${data.session.access_token}`,apikey:publishableKey},body:JSON.stringify(body)})
      const value=await response.json()
      if(!response.ok)throw new RemoteAgentError(value.error||'BACKEND_UNAVAILABLE',value.diagnostic)
      if(typeof value.text!=='string'||value.text.length>12000||!Array.isArray(value.ids)||value.ids.length>114||!value.ids.every(id=>typeof id==='string')||!Array.isArray(value.actions||[])||(value.actions||[]).some(call=>call.name!=='open_mineral'||typeof call.args?.id!=='string'))throw new RemoteAgentError('INVALID_MODEL_RESPONSE')
      if(!image){if(cache.size>=24)cache.delete(cache.keys().next().value);cache.set(key,{time:now(),reply:value})}
      return value
    }catch(error){if(error instanceof RemoteAgentError)throw error;throw new RemoteAgentError(abort.signal.aborted?'REQUEST_TIMEOUT':'BACKEND_UNAVAILABLE')}
    finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
  }}
}
