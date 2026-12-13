// Readiness is read-only. It NEVER probes a model or reserves AI quota.
export function healthResult({configured,runtimeEnabled,snapshot,now=Date.now()}){
 const reasons=[]
 if(!configured)return {http:503,body:{service:'misconfigured',modelPath:'closed',runtimeReady:false,reasons:['BACKEND_NOT_CONFIGURED'],upstream:'unverified'}}
 if(!snapshot||typeof snapshot.enabled!=='boolean'||typeof snapshot.freeOnly!=='boolean'||typeof snapshot.reconciliationRequired!=='boolean'||typeof snapshot.siteExhausted!=='boolean'||typeof snapshot.dailyBudgetUsd!=='number')
  return {http:503,body:{service:'dependency_unavailable',modelPath:'unknown',runtimeReady:false,reasons:['HEALTH_UNAVAILABLE'],upstream:'unverified'}}
 if(!runtimeEnabled||!snapshot.enabled)reasons.push('AI_DISABLED')
 if(!snapshot.freeOnly||snapshot.dailyBudgetUsd!==0)reasons.push('COST_POLICY_INVALID')
 if(snapshot.reconciliationRequired)reasons.push('RECONCILIATION_REQUIRED')
 if(snapshot.userAllowed===false)reasons.push('NOT_ALLOWED')
 if(snapshot.siteExhausted)reasons.push('SITE_DAILY_LIMIT')
 if(snapshot.userExhausted===true)reasons.push('USER_DAILY_LIMIT')
 const recent=Array.isArray(snapshot.recentErrors)?snapshot.recentErrors.filter(e=>['UPSTREAM_UNAVAILABLE','UPSTREAM_RATE_LIMITED','UPSTREAM_CREDIT_LIMIT','UPSTREAM_AUTH_ERROR','UPSTREAM_REQUEST_REJECTED','UPSTREAM_NETWORK_ERROR','REQUEST_TIMEOUT'].includes(e.code)&&Number.isFinite(Date.parse(e.at))&&Date.parse(e.at)<=now&&now-Date.parse(e.at)<300000):[]
 if(recent.length)reasons.push('RECENT_UPSTREAM_FAILURE')
 const closed=reasons.includes('AI_DISABLED'),blocked=reasons.some(c=>['RECONCILIATION_REQUIRED','COST_POLICY_INVALID','NOT_ALLOWED'].includes(c)),quota=reasons.some(c=>['SITE_DAILY_LIMIT','USER_DAILY_LIMIT'].includes(c))
 const modelPath=closed?'closed':blocked?'blocked':quota?'quota_exhausted':recent.length?'upstream_unavailable':'ready_unverified'
 // "ready_unverified" states policy readiness, never successful inference.
 return {http:closed||blocked?503:quota?429:recent.length?503:200,body:{service:'ok',billingPending:Number.isInteger(snapshot.billingPending)?snapshot.billingPending:null,paidEnabled:false,modelPath,runtimeReady:modelPath==='ready_unverified',reasons,upstream:recent.length?'recent_failure':'unverified',quotaState:quota?'exhausted':snapshot.userAllowed===true&&snapshot.userExhausted===false?'available':'unknown',checkedAt:new Date(now).toISOString(),modelProbePerformed:false}}
}
