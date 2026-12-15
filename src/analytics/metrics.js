// Pure aggregation used on the server and in deterministic fixture tests.
const DAY=86400000,day=t=>new Date(t).toISOString().slice(0,10),stamp=d=>Date.parse(d+'T00:00:00Z')
const ratio=(a,b)=>b?a/b:null,unique=values=>new Set(values.filter(Boolean)).size
export function validateRange({from,to,channel='all',includeTest=false}={},today=day(Date.now())){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||!/^\d{4}-\d{2}-\d{2}$/.test(to||'')||!Number.isFinite(stamp(from))||!Number.isFinite(stamp(to))||day(stamp(from))!==from||day(stamp(to))!==to||from>to||to>today||stamp(from)<stamp(today)-89*DAY||stamp(to)-stamp(from)>89*DAY||!['all','direct','xiaohongshu','tiktok','instagram','other'].includes(channel)||typeof includeTest!=='boolean')throw Error('INVALID_RANGE')
 return {from,to,channel,includeTest}
}
export function buildReport(snapshot,options,now=Date.now()){
 const {from,to,channel,includeTest}=validateRange(options,day(now)),start=stamp(from),end=stamp(to)+DAY,today=stamp(day(now))
 const sourceEvents=snapshot.events||[],testVisits=new Map()
 for(const e of sourceEvents.filter(e=>e.is_test)){if(!testVisits.has(e.visitor_key))testVisits.set(e.visitor_key,[]);testVisits.get(e.visitor_key).push(Date.parse(e.received_at))}
 const isTestEvent=e=>e.is_test||(!e.user_id&&(testVisits.get(e.visitor_key)||[]).some(at=>Math.abs(at-Date.parse(e.received_at))<=1800000))
 const keep=e=>includeTest||!e.is_test,all=sourceEvents.filter(e=>includeTest||!isTestEvent(e)),inRange=e=>Date.parse(e.received_at)>=start&&Date.parse(e.received_at)<end
 const attributed=e=>channel==='all'||e.utm?.source===channel
 const events=all.filter(e=>inRange(e)&&attributed(e)),userChannels=new Set(all.filter(attributed).map(e=>e.user_id).filter(Boolean))
 const users=(snapshot.registrations||[]).filter(keep).filter(u=>channel==='all'||userChannels.has(u.id))
 const registrations=users.filter(u=>Date.parse(u.created_at)>=start&&Date.parse(u.created_at)<end)
 const active=e=>e.name!=='session_heartbeat'&&e.name!=='agent_task_feedback'
 const rolling=n=>end-n*DAY<today-90*DAY?null:unique(all.filter(e=>active(e)&&attributed(e)&&Date.parse(e.received_at)>=end-n*DAY&&Date.parse(e.received_at)<end).map(e=>e.user_id))
 const trends=[]
 for(let at=start;at<end;at+=DAY){const d=day(at),es=events.filter(e=>day(e.received_at)===d);trends.push({date:d,dau:unique(es.filter(active).map(e=>e.user_id)),visitors:unique(es.filter(active).map(e=>e.visitor_key)),events:es.length,newUsers:registrations.filter(u=>day(u.created_at)===d).length})}
 function retention(n){
  const eligible=registrations.filter(u=>stamp(day(u.created_at))+n*DAY<today&&stamp(day(u.created_at))+n*DAY>=today-90*DAY)
  const retained=eligible.filter(u=>all.some(e=>e.user_id===u.id&&active(e)&&stamp(day(e.received_at))===stamp(day(u.created_at))+n*DAY)).length
  return {rate:ratio(retained,eligible.length),retained,eligible:eligible.length,immature:registrations.length-eligible.length}
 }
 const sessions=new Map()
 for(const e of events){const key=e.visitor_key+':'+e.session_key;if(!sessions.has(key))sessions.set(key,{first:Date.parse(e.received_at),last:Date.parse(e.received_at),ms:0})
 const s=sessions.get(key);s.first=Math.min(s.first,Date.parse(e.received_at));s.last=Math.max(s.last,Date.parse(e.received_at));if(e.name==='session_heartbeat')s.ms+=e.props.duration_ms||0}
 const durations=[...sessions.values()].map(s=>Math.min(s.ms,Math.max(15000,s.last-s.first+15000)))
 const features=Object.entries(events.reduce((o,e)=>{if(e.name!=='session_heartbeat')o[e.name]=(o[e.name]||0)+1;return o},{})).map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count)
 const channelStats=['direct','xiaohongshu','tiktok','instagram','other'].map(source=>{const es=events.filter(e=>e.utm?.source===source),ids=new Set(es.map(e=>e.user_id));return {source,visitors:unique(es.map(e=>e.visitor_key)),events:es.length,attributedRegistrations:registrations.filter(u=>ids.has(u.id)).length}}).filter(c=>c.events)
 // Ordered, same-browser funnel, not a cross-device or causal conversion claim.
 const names=['visit','registration','exploration','agent','favorite'],counts=[0,0,0,0,0],groups=new Map()
 for(const e of events){if(!groups.has(e.visitor_key))groups.set(e.visitor_key,[]);groups.get(e.visitor_key).push(e)}
 for(const es of groups.values()){
  es.sort((a,b)=>Date.parse(a.received_at)-Date.parse(b.received_at))
  const visit=es.find(e=>e.name==='page_view');if(!visit)continue;counts[0]++;let after=Date.parse(visit.received_at)
  const linked=new Set(es.map(e=>e.user_id).filter(Boolean))
  const reg=registrations.filter(u=>linked.has(u.id)&&Date.parse(u.created_at)>=after).sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at))[0]
  if(!reg)continue;counts[1]++;after=Date.parse(reg.created_at)
  for(const [i,match]of [[2,e=>['map_explore','mineral_view'].includes(e.name)],[3,e=>e.name==='agent_submit'],[4,e=>e.name==='favorite'&&e.props.value===true]]){
   const found=es.find(e=>Date.parse(e.received_at)>=after&&match(e));if(!found){break}counts[i]++;after=Date.parse(found.received_at)
  }
 }
 const ai=(snapshot.ai||[]).filter(keep).filter(r=>Date.parse(r.created_at)>=start&&Date.parse(r.created_at)<end)
 // A server request cannot be assigned a marketing channel without consented correlation.
 const requestIds=new Set(events.filter(e=>e.props.request_id).map(e=>e.props.request_id)),requests=channel==='all'?ai:ai.filter(r=>requestIds.has(r.id))
 const terminal=requests.filter(r=>r.status!=='reserved'),results=events.filter(e=>e.name==='agent_result')
 const lastResults=new Map(results.map(e=>[e.props.interaction_id,e])),feedback=new Map(events.filter(e=>e.name==='agent_task_feedback').sort((a,b)=>Date.parse(a.received_at)-Date.parse(b.received_at)).map(e=>[e.props.interaction_id,e]))
 const rated=[...feedback.entries()].filter(([id])=>lastResults.has(id)).map(([,e])=>e)
 const spans=(snapshot.spans||[]).filter(keep).filter(e=>Date.parse(e.created_at)>=start&&Date.parse(e.created_at)<end&&(channel==='all'||requestIds.has(e.request_id)))
 const sumKnown=field=>{const known=requests.filter(r=>r[field]!==null&&r[field]!==undefined);return {value:known.length?known.reduce((n,r)=>n+Number(r[field]),0):null,known:known.length,unknown:requests.length-known.length}}
 const latencies=requests.map(r=>r.latency_ms).filter(v=>typeof v==='number').sort((a,b)=>a-b)
 const routes=Object.fromEntries(['local','mock','remote','cache'].map(route=>[route,results.filter(e=>e.props.route===route).length]))
 const errorCounts={}
 for(const s of spans.filter(s=>s.error_code))errorCounts[s.error_code]=(errorCounts[s.error_code]||0)+1
 return {version:1,generatedAt:new Date(now).toISOString(),range:{from,to,timezone:'UTC',includesToday:to===day(now)},filters:{channel,includeTest},
  empty:events.length===0&&requests.length===0,coverage:{events:events.length,consentRequired:true,registrationSource:'auth.users',activitySource:'consented client events',retention:'exact UTC calendar day; mature cohorts only'},
  users:{registered:users.filter(u=>Date.parse(u.created_at)<end).length,newUsers:registrations.length,dau:rolling(1),wau:rolling(7),mau:rolling(30),visitors:unique(events.filter(active).map(e=>e.visitor_key)),d1:retention(1),d7:retention(7),averageActiveMs:durations.length?durations.reduce((n,v)=>n+v,0)/durations.length:null,sessions:durations.length},
  trends,features,channels:channelStats,funnel:names.map((name,i)=>({name,count:counts[i],stepRate:i?ratio(counts[i],counts[i-1]):null,totalRate:ratio(counts[i],counts[0])})),
  agent:{requests:requests.length,terminalRequests:terminal.length,requestSuccessRate:ratio(terminal.filter(r=>r.status==='succeeded').length,terminal.length),
   statuses:Object.fromEntries(['reserved','succeeded','failed','uncertain'].map(s=>[s,requests.filter(r=>r.status===s).length])),
   providerAttempts:requests.reduce((n,r)=>n+(r.provider_calls||0),0),promptTokens:sumKnown('prompt_tokens'),completionTokens:sumKnown('completion_tokens'),costUsd:sumKnown('actual_cost_usd'),
   latencySamples:latencies.length,meanLatencyMs:latencies.length?latencies.reduce((a,b)=>a+b,0)/latencies.length:null,p95LatencyMs:latencies.length?latencies[Math.ceil(latencies.length*.95)-1]:null,
   failureReasons:rated.filter(e=>e.props.completed===false&&e.props.reason).reduce((o,e)=>{o[e.props.reason]=(o[e.props.reason]||0)+1;return o},{}),taskCompletionRate:ratio(rated.filter(e=>e.props.completed).length,rated.length),feedbackSamples:rated.length,feedbackCoverage:ratio(rated.length,lastResults.size),
   clientResponseSuccessRate:ratio(results.filter(e=>e.props.ok).length,results.length),cacheHitRate:ratio(routes.cache,routes.cache+routes.remote),routes,
   serverTools:spans.filter(s=>s.kind==='tool').reduce((o,s)=>{const k=s.tool+':'+s.outcome;o[k]=(o[k]||0)+1;return o},{}),
   clientTools:events.filter(e=>e.name==='agent_tool').reduce((o,e)=>{const k=e.props.tool+':'+(e.props.ok?'succeeded':'failed');o[k]=(o[k]||0)+1;return o},{}),errors:errorCounts},
  quality:{testExcluded:!includeTest,linkedAnonymousExcluded:includeTest?0:sourceEvents.filter(e=>!e.is_test&&!e.user_id&&isTestEvent(e)&&inRange(e)&&attributed(e)).length,rawTextCollected:false,registrationAttribution:'consented browser linkage; incomplete across devices',limits:'No fingerprinting; blockers, consent refusal, network loss and unknown bots cause incomplete observation.'}
 }
}
export function reportCSV(report){
 const rows=[['section','metric','value'],['metadata','range',JSON.stringify(report.range)],['metadata','filters',JSON.stringify(report.filters)],['metadata','generatedAt',report.generatedAt],...Object.entries(report.users).map(([k,v])=>['users',k,typeof v==='object'?JSON.stringify(v):v]),...report.trends.map(r=>['trend',r.date,JSON.stringify(r)]),...report.features.map(r=>['feature',r.name,r.count]),...report.funnel.map(r=>['funnel',r.name,r.count]),...report.channels.map(r=>['channel',r.source,JSON.stringify(r)]),...Object.entries(report.agent).map(([k,v])=>['agent',k,typeof v==='object'?JSON.stringify(v):v])]
 const cell=v=>{let s=v===null||v===undefined?'':String(v);if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
 return '\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')
}
