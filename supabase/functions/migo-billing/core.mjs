// No inference endpoint is used by this module.
export const validGeneration=id=>typeof id==='string'&&/^gen-[a-zA-Z0-9_-]{5,180}$/.test(id)
const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null
const tokens=v=>Number.isSafeInteger(v)&&v>=0?v:null
export function receipt(value={}){
 return {generationId:validGeneration(value.id)?value.id:null,promptTokens:tokens(value.usage?.prompt_tokens),completionTokens:tokens(value.usage?.completion_tokens),costUsd:number(value.usage?.cost)}
}
export function generationReceipt(value,expected){
 const d=value?.data
 if(!d||d.id!==expected.generation_id||!validGeneration(d.id)||d.model!==expected.model)throw Error('RECEIPT_MISMATCH')
 const cost=number(d.total_cost)
 if(cost===null)throw Error('COST_UNKNOWN')
 return {generationId:d.id,promptTokens:tokens(d.tokens_prompt),completionTokens:tokens(d.tokens_completion),costUsd:cost}
}
export function backoff(attempt,retryAfter=0){
 return Math.min(86400,Math.max(60,60*2**Math.min(attempt,10),Math.min(86400,retryAfter)))
}
export async function reconcileBatch({rpc,fetcher=fetch,key,nonce,enabled=false}){
 if(!enabled)return {paused:true,queried:0}
 if(!key)throw Error('BILLING_NOT_CONFIGURED')
 const jobs=await rpc('claim',{nonce});let queried=0
 for(const job of jobs){
  if(!validGeneration(job.generation_id)){await rpc('settle',{id:job.id,lease:job.lease,error:'MISSING_GENERATION_ID',terminal:true});continue}
  try{
   // Fixed HTTPS endpoint, validated ID, GET only. Never repeat inference.
   queried++
   const response=await fetcher('https://openrouter.ai/api/v1/generation?id='+encodeURIComponent(job.generation_id),{method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(7000)})
   if(!response.ok){
    const code=[401,403].includes(response.status)?'BILLING_AUTH_REQUIRED':response.status===429?'BILLING_RATE_LIMITED':response.status===404?'RECEIPT_NOT_READY':'BILLING_UPSTREAM_ERROR'
    await response.body?.cancel()
    await rpc('settle',{id:job.id,lease:job.lease,error:code,retryAfter:backoff(job.attempts,Number(response.headers.get('retry-after'))||0)})
    if([401,403,429].includes(response.status))break
    continue
   }
   const raw=await response.text();if(raw.length>64000)throw Error('RECEIPT_INVALID')
   const data=generationReceipt(JSON.parse(raw),job)
   await rpc('settle',{id:job.id,lease:job.lease,...data})
  }catch(e){
   const code=['RECEIPT_MISMATCH','COST_UNKNOWN','RECEIPT_INVALID'].includes(e.message)?e.message:'BILLING_NETWORK_ERROR'
   await rpc('settle',{id:job.id,lease:job.lease,error:code,retryAfter:backoff(job.attempts)})
  }
 }
 return {queried}
}

export function budgetDecision({paid=false,policy={},estimate=null,userUsed=null,siteUsed=null,unconfirmedHold=null}={}){
 // A zero quote is allowed only for the separately enforced free-only/max_price=0 route.
 if(!paid)return {allowed:true,paid:false}
 if(policy.paid_enabled!==true)return {allowed:false,reason:'PAID_CALLS_DISABLED'}
 const values=[estimate,userUsed,siteUsed,unconfirmedHold,policy.request_cap,policy.user_daily_cap,policy.site_daily_cap]
 if(values.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0))return {allowed:false,reason:'BUDGET_UNCERTAIN'}
 if(estimate>policy.request_cap)return {allowed:false,reason:'REQUEST_BUDGET'}
 if(userUsed+unconfirmedHold+estimate>policy.user_daily_cap)return {allowed:false,reason:'USER_BUDGET'}
 if(siteUsed+unconfirmedHold+estimate>policy.site_daily_cap)return {allowed:false,reason:'SITE_BUDGET'}
 return {allowed:true,held:estimate}
}
