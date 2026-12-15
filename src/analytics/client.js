import {validateEvent,readAttribution,UUID,validAttribution} from './schema.js'
export const CONSENT_KEY='mineralgo.analytics.consent.v1'
const VISITOR_KEY='mineralgo.analytics.visitor.v1',SESSION_KEY='mineralgo.analytics.session.v1'
export function createTracker({enabled=false,storage,sessionStorage,now=()=>Date.now(),id=()=>crypto.randomUUID(),send=async()=>{},blocked=()=>false,search=()=>''}={}){
 let visitorState=null,sessionState=null,epoch=0,queue=[],inflight=null,identity=null,lastActivity=now(),lastHeartbeat=now(),consent=read(CONSENT_KEY)==='yes',disposed=false
 function read(k){try{return storage?.getItem(k)}catch{return null}}
 function put(k,v){try{storage?.setItem(k,v)}catch{}}
 function allowed(){return enabled&&consent&&!blocked()&&!disposed}
 function session(){
  let s=sessionState;if(!s)try{s=JSON.parse(sessionStorage?.getItem(SESSION_KEY)||'null')}catch{}
  if(!s||!UUID.test(s.id)||now()-s.last>1800000||s.user!==identity)s={id:id(),last:now(),user:identity}
  s.last=now();sessionState=s;try{sessionStorage?.setItem(SESSION_KEY,JSON.stringify(s))}catch{}
  return s.id
 }
 function visitor(){
  let v=visitorState;if(!v)try{v=JSON.parse(read(VISITOR_KEY)||'null')}catch{}
  if(!UUID.test(v?.id||'')||!validAttribution(v.utm)){v={id:id(),utm:readAttribution(search())};put(VISITOR_KEY,JSON.stringify(v))}
  visitorState=v;return v
 }
 function track(name,props={}){
  if(!allowed())return false
  try{const v=visitor(),event=validateEvent({id:id(),name,props});if(queue.length>=100)return false;queue.push({event,visitorId:v.id,utm:v.utm,sessionId:session(),identity});return true}catch{return false}
 }
 async function flush(){
  if(!allowed()||inflight||!queue.length)return false
  const batch=queue.slice(0,20),generation=identity,version=epoch
  const body={visitorId:batch[0].visitorId,sessionId:batch[0].sessionId,utm:batch[0].utm,events:[]}
  for(const item of batch){if(item.sessionId!==body.sessionId||item.identity!==generation)break;body.events.push(item.event)}
  if(!body.events.length){queue=[];return false}
  inflight=Promise.resolve().then(()=>send(body,generation))
  try{await inflight;if(version===epoch&&generation===identity&&allowed())queue.splice(0,body.events.length);return true}catch{return false}finally{inflight=null}
 }
 async function submit(name,props={},eventId=id()){
  if(!allowed())return {status:'local_only'}
  const generation=identity,version=epoch
  try{
   const v=visitor(),event=validateEvent({id:eventId,name,props})
   const body={visitorId:v.id,sessionId:session(),utm:v.utm,events:[event]}
   await send(body,generation)
   return version===epoch&&generation===identity&&allowed()?{status:'sent'}:{status:'identity_changed'}
  }catch{return {status:'failed'}}
 }
 return {track,submit,flush,allowed,
  consent:()=>consent,
  setConsent(value){epoch++;consent=value===true;put(CONSENT_KEY,consent?'yes':'no');queue=[];lastHeartbeat=now();if(!consent){visitorState=null;sessionState=null;try{storage?.removeItem(VISITOR_KEY);sessionStorage?.removeItem(SESSION_KEY)}catch{}}else if(allowed()){track('page_view');if(identity)track('auth_identified')}},
  identify(user){const next=user||null;if(next===identity)return;epoch++;identity=next;queue=[];sessionState=null;try{sessionStorage?.removeItem(SESSION_KEY)}catch{};if(allowed()){track('page_view');if(identity)track('auth_identified')}},
  activity(){lastActivity=now()},
  heartbeat(visible=true){const at=now(),duration=Math.min(15000,Math.max(0,at-lastHeartbeat));lastHeartbeat=at;if(visible&&at-lastActivity<=60000&&duration>0)track('session_heartbeat',{duration_ms:Math.floor(duration)})},
  start(){disposed=false;if(allowed()){track('page_view');if(identity)track('auth_identified')}},
  dispose(){epoch++;disposed=true;queue=[]},
 }
}
