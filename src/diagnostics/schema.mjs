import {metadata} from '../../supabase/functions/migo-agent/diagnostics.mjs'
export const PRODUCT_VERSION='knowledge-boundary-20261215'
export const CHECKS=['network','backend','model','quota','retrieval','tools']
export function redact(value){
 return String(value||'').slice(0,3000).replace(/(?:sk-[a-z0-9_-]+|gh[opusr]_[a-z0-9]+|github_pat_[a-z0-9_]+|sb_secret_[a-z0-9_-]+|Bearer\s+\S+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/gi,'[凭证已移除]')
 .replace(/(?:authorization|cookie|session|password|api[_ -]?key|access_token|refresh_token|token|secret|密码|密钥|口令)\s*[:=]\s*[^\n,;]+/gi,'[敏感字段已移除]')
 .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[邮箱已移除]')
 .replace(/https?:\/\/[^\s]+/gi,'[链接已移除]').replace(/\b1[3-9]\d{9}\b/g,'[号码已移除]')
}
export function cleanReport(value={}){
 const data=metadata(value),checks=CHECKS.map(name=>({name,status:['pass','fail','unknown','blocked'].includes(value.checks?.find(c=>c.name===name)?.status)?value.checks.find(c=>c.name===name).status:'unknown'}))
 return {schemaVersion:1,productVersion:typeof value.productVersion==='string'&&/^[a-zA-Z0-9._-]{1,80}$/.test(value.productVersion)?value.productVersion:PRODUCT_VERSION,traceId:data.traceId,requestId:data.requestId,
 stage:data.stage,errorCode:data.errorCode,model:data.model,durationMs:data.durationMs,httpStatus:data.httpStatus,
 promptTokens:data.promptTokens,completionTokens:data.completionTokens,costUsd:data.costUsd,
 checks,createdAt:typeof value.createdAt==='string'&&Number.isFinite(Date.parse(value.createdAt))?new Date(value.createdAt).toISOString():new Date().toISOString()}
}
export function explain(code,en=false){
 const pairs={
 NONE:['尚未发现已确认的故障，可运行检测查看状态。','Run diagnostics to check the current status.'],
 AI_DISABLED:['模型通路已关闭，图鉴与地图仍可使用。','AI is disabled. The catalog and map remain available.'],
 RECONCILIATION_REQUIRED:['此前调用费用尚未核实，需要管理员先对账。','A previous request requires billing reconciliation.'],
 USER_DAILY_LIMIT:['今天的个人额度已用完，请明天再试。','Your daily allowance is used up.'],
 SITE_DAILY_LIMIT:['今天的全站额度已用完，请稍后再试。','The site daily allowance is used up.'],
 UPSTREAM_RATE_LIMITED:['免费模型目前限流，请稍后手动重试。','The free model is rate limited. Try again later.'],
 UPSTREAM_CREDIT_LIMIT:['上游账户额度受限，请联系管理员；不会转用付费模型。','The upstream account is restricted. Contact the administrator.'],
 UPSTREAM_REQUEST_REJECTED:['模型接口未接受本次请求，请提交诊断报告。','The model rejected this request. Submit a diagnostic report.'],
 AUTH_REQUIRED:['请登录后再提交反馈。仍可本地检测和导出。','Sign in to submit feedback. Local checks and export remain available.'],
 BACKEND_UNAVAILABLE:['服务暂时不可用，可先检测并导出报告。','The service is unavailable. Run diagnostics and export a report.']
 };return (pairs[code]||pairs.BACKEND_UNAVAILABLE)[en?1:0]
}
export function aggregateTraces(rows){
 const requests=new Map();for(const r of rows){const key=r.traceId||r.trace_id;if(!requests.has(key))requests.set(key,[]);requests.get(key).push(r)}
 const terminal=[...requests.values()].map(rs=>rs.findLast(r=>r.stage==='request'&&r.outcome!=='started')).filter(Boolean)
 const known=field=>{const model=rows.filter(r=>['model_initial','model_final'].includes(r.stage)&&r.outcome!=='started'),values=model.map(r=>r[field]).filter(v=>typeof v==='number');return {known:values.length,unknown:model.length-values.length,knownTotal:values.length?values.reduce((a,b)=>a+b,0):null}}
 return {requests:requests.size,requestSuccessRate:terminal.length?terminal.filter(r=>r.outcome==='succeeded').length/terminal.length:null,taskCompletionRate:null,latencySamples:terminal.map(r=>r.durationMs).filter(v=>typeof v==='number'),promptTokens:known('promptTokens'),completionTokens:known('completionTokens'),costUsd:known('costUsd')}
}
