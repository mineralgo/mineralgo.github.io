// Explicit metadata allowlist. Never log prompts, responses, tool args, reasoning,
// image bytes, tokens used as credentials, user IDs, URLs, headers or raw errors.
const stages=new Set(['health','auth','input','reserve','model_catalog','catalog_read','model_initial','tool_execution','model_final','reply_validation','finalize','request'])
const outcomes=new Set(['started','succeeded','failed','uncertain'])
const codes=new Set(['RESULT_CONSTRAINT_MISMATCH','NONE','AUTH_REQUIRED','AI_DISABLED','UPSTREAM_UNAVAILABLE','UPSTREAM_RATE_LIMITED','UPSTREAM_CREDIT_LIMIT','UPSTREAM_AUTH_ERROR','UPSTREAM_REQUEST_REJECTED','UPSTREAM_NETWORK_ERROR','REQUEST_TIMEOUT','INVALID_MODEL_RESPONSE','INVALID_MODEL_ACTION','INVALID_TOOL','INVALID_FIELDS','TOOL_LIMIT','MODEL_MISMATCH','COST_ANOMALY','AUDIT_UNAVAILABLE','BACKEND_UNAVAILABLE','HEALTH_UNAVAILABLE','QUOTA_UNAVAILABLE','RECONCILIATION_REQUIRED','USER_DAILY_LIMIT','SITE_DAILY_LIMIT','RATE_LIMIT','NOT_ALLOWED','REQUEST_CONFLICT','REQUEST_ALREADY_USED','MODEL_NOT_CONFIGURED','MODEL_NOT_AVAILABLE','MODEL_NOT_FREE','MODEL_CAPABILITY','INVALID_INPUT','INVALID_CONTEXT','CONTEXT_TOO_LONG','BODY_TOO_LARGE','CONTENT_TYPE','INVALID_BODY','INVALID_JSON','INVALID_KIND','INVALID_IMAGE','IMAGE_TOO_LARGE','IMAGE_DIMENSIONS'])
export const safeCode=code=>codes.has(code)?code:'BACKEND_UNAVAILABLE'
const number=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null
const identifier=value=>typeof value==='string'&&(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)||/^(gen-|req[_-])[a-zA-Z0-9._-]{1,150}$/.test(value))?value:null
const uuidId=value=>typeof value==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)?value:null
export function metadata(input){
 return {version:1,event:'migo.diagnostic',traceId:uuidId(input.traceId),requestId:uuidId(input.requestId),
 model:typeof input.model==='string'&&/^[a-z0-9._/-]{1,180}:free$/i.test(input.model)?input.model:null,
 tool:['search_minerals','get_mineral_record'].includes(input.tool)?input.tool:null,
 responseIssue:['needs_structured_final','invalid_json','invalid_shape','truncated','missing_message','unexpected_tool'].includes(input.responseIssue)?input.responseIssue:null,
 stage:stages.has(input.stage)?input.stage:'request',round:[1,2].includes(input.round)?input.round:null,
 outcome:outcomes.has(input.outcome)?input.outcome:'failed',errorCode:safeCode(input.errorCode||'NONE'),
 httpStatus:Number.isInteger(input.httpStatus)&&input.httpStatus>=100&&input.httpStatus<=599?input.httpStatus:null,
 upstreamCode:Number.isInteger(input.upstreamCode)?number(input.upstreamCode,599):null,
 providerCode:Number.isInteger(input.providerCode)?number(input.providerCode,99999):null,
 generationId:identifier(input.generationId),upstreamRequestId:identifier(input.upstreamRequestId),
 durationMs:number(input.durationMs,120000),retryAfterSeconds:number(input.retryAfterSeconds,86400),
 promptTokens:Number.isInteger(input.promptTokens)?number(input.promptTokens,10000000):null,
 completionTokens:Number.isInteger(input.completionTokens)?number(input.completionTokens,10000000):null,
 costUsd:number(input.costUsd,100000)}
}
export function usageFields(usage){return {promptTokens:usage?.prompt_tokens,completionTokens:usage?.completion_tokens,costUsd:usage?.cost}}
export function upstreamCode(status){return status===429?'UPSTREAM_RATE_LIMITED':status===402?'UPSTREAM_CREDIT_LIMIT':[401,403].includes(status)?'UPSTREAM_AUTH_ERROR':[400,404,422].includes(status)?'UPSTREAM_REQUEST_REJECTED':'UPSTREAM_UNAVAILABLE'}
export function retryAfter(value,now){const seconds=/^\d+$/.test(value||'')?Number(value):(Date.parse(value||'')-now)/1000;return number(Math.ceil(seconds),86400)}
export function emit(logger,input){const entry=metadata(input);try{logger(entry)}catch{}return entry}
export function assistantToolMessage(message){
 const result={role:'assistant',content:message.content||null,tool_calls:message.tool_calls}
 // Reasoning is replayed only in memory to the same model; never in diagnostics.
 if(message.reasoning_details!==undefined){if(!Array.isArray(message.reasoning_details)||JSON.stringify(message.reasoning_details).length>32000)throw Error('INVALID_REASONING');result.reasoning_details=message.reasoning_details}
 else if(typeof message.reasoning==='string'){if(message.reasoning.length>32000)throw Error('INVALID_REASONING');result.reasoning=message.reasoning}
 return result
}
