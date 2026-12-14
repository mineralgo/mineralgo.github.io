// Shared validation: no free text, query text, photos, coordinates or user IDs.
export const EVENT_NAMES=['page_view','auth_identified','map_explore','mineral_view','search','filter','favorite','myth_view','agent_submit','agent_result','agent_tool','agent_task_feedback','session_heartbeat']
export const CHANNELS=['direct','xiaohongshu','tiktok','instagram','other']
export const UUID=/^[a-f\d]{8}-[a-f\d]{4}-[1-5][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i
const errors=['RESULT_CONSTRAINT_MISMATCH','NONE','AUTH_REQUIRED','AI_DISABLED','USER_DAILY_LIMIT','SITE_DAILY_LIMIT','NOT_ALLOWED','RATE_LIMIT','REQUEST_TIMEOUT','REQUEST_ALREADY_USED','BACKEND_UNAVAILABLE','INVALID_MODEL_RESPONSE','UPSTREAM_UNAVAILABLE','QUOTA_UNAVAILABLE','COST_ANOMALY','MODEL_CAPABILITY','MODEL_NOT_FREE','INVALID_MODEL_ACTION','TOOL_LIMIT','RECONCILIATION_REQUIRED','OTHER']
const spec={
 page_view:{},auth_identified:{},map_explore:{action:['continent','drag','zoom','agent'],count:'count'},
 mineral_view:{mineral_id:'id',source:['map','search','agent','other']},
 search:{length_bucket:['1-5','6-20','21+'],result_count:'count'},filter:{kind:['category','continent','favorites','theme']},
 favorite:{mineral_id:'id',value:'boolean'},myth_view:{mineral_id:'optional_id',source:['detail','themes','timeline']},
 agent_submit:{interaction_id:'uuid',has_image:'boolean'},
 agent_result:{interaction_id:'uuid',request_id:'optional_uuid',route:['local','mock','remote','cache'],ok:'boolean',duration_ms:'duration',error_code:errors},
 agent_tool:{interaction_id:'uuid',tool:['search_minerals','show_on_map','open_mineral','query_culture','set_favorite'],ok:'boolean'},
 agent_task_feedback:{interaction_id:'uuid',completed:'boolean',reason:'optional_reason'},session_heartbeat:{duration_ms:'heartbeat'}
}
export function validateEvent(e){
 if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(k=>!['id','name','props'].includes(k))||!UUID.test(e.id)||!EVENT_NAMES.includes(e.name))throw Error('INVALID_EVENT')
 const p=e.props||{},f=spec[e.name]
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!Object.hasOwn(f,k)))throw Error('INVALID_PROPERTIES')
 for(const [k,t] of Object.entries(f)){const v=p[k];if((t==='optional_uuid'||t==='optional_id'||t==='optional_reason')&&v===undefined)continue
 const ok=t==='optional_reason'?['wrong_mineral','wrong_region','missing_data','wrong_action','unclear_answer','image_issue','other'].includes(v):Array.isArray(t)?t.includes(v):t==='id'||t==='optional_id'?typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v):t==='uuid'||t==='optional_uuid'?typeof v==='string'&&UUID.test(v):t==='boolean'?typeof v==='boolean':Number.isInteger(v)&&v>=0&&v<=(t==='heartbeat'?15000:t==='duration'?120000:10000)
 if(!ok)throw Error('INVALID_PROPERTY_'+k)}
 return {id:e.id,name:e.name,props:p}
}
export function readAttribution(search=''){
 const p=new URLSearchParams(search),raw=(p.get('utm_source')||'').toLowerCase()
 const source=({xhs:'xiaohongshu',red:'xiaohongshu',xiaohongshu:'xiaohongshu',tiktok:'tiktok',instagram:'instagram',ig:'instagram'})[raw]||(raw?'other':'direct')
 const clean=k=>{const v=p.get(k)||'';return /^[a-z][a-z0-9_-]{0,39}$/i.test(v)?v.toLowerCase():''}
 return {source,medium:clean('utm_medium'),campaign:clean('utm_campaign')}
}
export function validAttribution(v){return v&&Object.keys(v).every(k=>['source','medium','campaign'].includes(k))&&CHANNELS.includes(v.source)&&['medium','campaign'].every(k=>typeof v[k]==='string'&&(!v[k]||/^[a-z][a-z0-9_-]{0,39}$/i.test(v[k])))}
export function safeError(code){return errors.includes(code)?code:'OTHER'}
