export class AgentError extends Error {
  constructor(code,status=400){ super(code); this.code=code; this.status=status }
}
export const fail=(code,status=400)=>{throw new AgentError(code,status)}
export const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)
export function fields(value,allowed,required=allowed){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k))||required.some(k=>!Object.hasOwn(value,k)))fail('INVALID_FIELDS')
}
export async function readJSON(source,maximum){
  if(Number(source.headers.get('content-length'))>maximum)fail('BODY_TOO_LARGE',413)
  const reader=source.body?.getReader();if(!reader)fail('INVALID_BODY')
  const chunks=[];let length=0
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>maximum){await reader.cancel();fail('BODY_TOO_LARGE',413)}chunks.push(value)}}finally{reader.releaseLock()}
  const joined=new Uint8Array(length);let offset=0;for(const c of chunks){joined.set(c,offset);offset+=c.length}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(joined))}catch{fail('INVALID_JSON')}
}
function imageDimensions(bytes,mime){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(mime==='image/png'&&bytes.length>=33&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)&&String.fromCharCode(...bytes.slice(12,16))==='IHDR')return [view.getUint32(16),view.getUint32(20)]
  if(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216){
    let i=2
    while(i+8<bytes.length){
      if(bytes[i++]!==255)fail('INVALID_IMAGE')
      while(bytes[i]===255)i++
      const marker=bytes[i++];if(marker===0xd9||marker===0xda)break
      if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue
      if(i+2>bytes.length)break
      const size=view.getUint16(i);if(size<2||i+size>bytes.length)break
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&size>=8)return [view.getUint16(i+5),view.getUint16(i+3)]
      i+=size
    }
  }
  if(mime==='image/webp'&&bytes.length>=30&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'){
    const chunk=String.fromCharCode(...bytes.slice(12,16))
    if(chunk==='VP8X')return [1+bytes[24]+bytes[25]*256+bytes[26]*65536,1+bytes[27]+bytes[28]*256+bytes[29]*65536]
    if(chunk==='VP8 '&&bytes[23]===0x9d&&bytes[24]===1&&bytes[25]===0x2a)return [view.getUint16(26,true)&0x3fff,view.getUint16(28,true)&0x3fff]
    if(chunk==='VP8L'&&bytes[20]===0x2f){const bits=view.getUint32(21,true);return [(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1]}
  }
  fail('INVALID_IMAGE')
}
export function validateImageData(image){
  fields(image,['mime','base64'])
  if(!['image/jpeg','image/png','image/webp'].includes(image.mime)||typeof image.base64!=='string'||image.base64.length>6990508||image.base64.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(image.base64))fail('INVALID_IMAGE')
  let decoded;try{decoded=atob(image.base64)}catch{fail('INVALID_IMAGE')}
  if(decoded.length>5*1024*1024)fail('IMAGE_TOO_LARGE',413)
  const bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0));const [width,height]=imageDimensions(bytes,image.mime)
  if(!width||!height||width*height>20000000||width>16384||height>16384)fail('IMAGE_DIMENSIONS')
  return {url:`data:${image.mime};base64,${image.base64}`,width,height}
}
export function validateInput(body){
  fields(body,['requestId','text','language','kind','history','previousIds','image'],['requestId','text','language','kind','history','previousIds'])
  if(!uuid(body.requestId)||typeof body.text!=='string'||body.text.length>1000||(!body.text.trim()&&!body.image)||!['zh-CN','en'].includes(body.language)||!['text','vision','research'].includes(body.kind))fail('INVALID_INPUT')
  if(!Array.isArray(body.history)||body.history.length>6||!Array.isArray(body.previousIds)||body.previousIds.length>114||!body.previousIds.every(id=>typeof id==='string'&&id.length<=100))fail('INVALID_CONTEXT')
  let size=0
  for(const message of body.history){fields(message,['role','content']);if(!['user','assistant'].includes(message.role)||typeof message.content!=='string'||message.content.length>3000)fail('INVALID_CONTEXT');size+=message.content.length}
  if(size>6000)fail('CONTEXT_TOO_LONG')
  const image=body.image?validateImageData(body.image):null
  if((body.kind==='vision')!==!!image)fail('INVALID_KIND')
  return {...body,text:body.text.trim(),image}
}
export function validateModel(model,kind){
  if(!model)fail('MODEL_NOT_AVAILABLE',503)
  if(!model.id?.endsWith(':free'))fail('MODEL_NOT_FREE',503)
  const prices=model.pricing
  if(!prices||!Object.hasOwn(prices,'prompt')||!Object.hasOwn(prices,'completion')||Object.values(prices).some(v=>v===null||v===''||!Number.isFinite(Number(v))||Number(v)!==0))fail('MODEL_NOT_FREE',503)
  if(!model.supported_parameters?.includes('tool_choice')||!model.supported_parameters?.includes('tools')||!model.supported_parameters?.includes('structured_outputs'))fail('MODEL_CAPABILITY',503)
  if(kind==='vision'&&!model.architecture?.input_modalities?.includes('image'))fail('MODEL_CAPABILITY',503)
}
export const REPLY_SCHEMA={type:'object',additionalProperties:false,required:['text','recordIds','actions','observations','candidates'],properties:{
  text:{type:'string'},recordIds:{type:'array',items:{type:'string'}},
  actions:{type:'array',items:{type:'object',additionalProperties:false,required:['name','id','value'],properties:{name:{type:'string',enum:['open_mineral','set_favorite']},id:{type:'string'},value:{type:'boolean'}}}},
  observations:{type:'array',items:{type:'string'}},candidates:{type:'array',items:{type:'object',additionalProperties:false,required:['name','reason'],properties:{name:{type:'string'},reason:{type:'string'}}}},
}}
export function validateReply(reply,allowedIds,image,english){
  fields(reply,['text','recordIds','actions','observations','candidates'])
  if(typeof reply.text!=='string'||!reply.text.trim()||reply.text.length>8000||!Array.isArray(reply.recordIds)||reply.recordIds.length>114||!reply.recordIds.every(id=>allowedIds.has(id))||!Array.isArray(reply.actions)||reply.actions.length>4||!Array.isArray(reply.observations)||reply.observations.length>8||!reply.observations.every(s=>typeof s==='string'&&s.length<=300)||!Array.isArray(reply.candidates)||reply.candidates.length>5)fail('INVALID_MODEL_RESPONSE',502)
  for(const action of reply.actions){fields(action,['name','id','value']);if(!['open_mineral','set_favorite'].includes(action.name)||!allowedIds.has(action.id)||!reply.recordIds.includes(action.id)||typeof action.value!=='boolean')fail('INVALID_MODEL_ACTION',502)}
  if(reply.actions.filter(a=>a.name==='set_favorite').length>1||reply.actions.filter(a=>a.name==='open_mineral').length>1)fail('INVALID_MODEL_ACTION',502)
  for(const item of reply.candidates){fields(item,['name','reason']);if(typeof item.name!=='string'||item.name.length>100||typeof item.reason!=='string'||item.reason.length>400)fail('INVALID_MODEL_RESPONSE',502)}
  const observationText=reply.observations.join('; ')
  const candidateText=reply.candidates.map(c=>`${c.name}: ${c.reason}`).join('\n')
  const disclaimer=english?'Photo analysis is uncertain. Candidates are not a confirmed identification; a photo cannot establish actual origin, authenticity or value. Further physical tests or a qualified laboratory may be needed.':'照片分析具有不确定性，候选不等于准确鉴定。仅凭照片不能确认实际产地、真伪或价值；仍需进一步物理测试或专业检测。'
  const favorite=reply.actions.find(a=>a.name==='set_favorite')
  return {text:[reply.text,image&&observationText,image&&candidateText,image&&disclaimer].filter(Boolean).join('\n\n'),ids:[...new Set(reply.recordIds)],actions:reply.actions.filter(a=>a.name==='open_mineral').map(a=>({name:a.name,args:{id:a.id}})),pendingFavorite:favorite?{id:favorite.id,value:favorite.value}:null,provider:'openrouter',source:'MineralGo catalog'}
}
