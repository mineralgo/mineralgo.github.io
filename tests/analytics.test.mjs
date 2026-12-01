import test from 'node:test'
import assert from 'node:assert/strict'
import {createTracker,CONSENT_KEY} from '../src/analytics/client.js'
import {validateEvent,readAttribution} from '../src/analytics/schema.js'
import {buildReport,validateRange,reportCSV} from '../src/analytics/metrics.js'
import {createAnalyticsHandler} from '../supabase/functions/atlas-analytics/server.mjs'
const uid='11111111-1111-4111-8111-111111111111',uuid=n=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const event=(name,props={},id=1)=>({id:uuid(id),name,props})
function storage(){const values=new Map();return {getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),values}}
function client(extra={}){let at=0,n=0;const sent=[],s=storage(),ss=storage();const tracker=createTracker({enabled:true,storage:s,sessionStorage:ss,now:()=>at,id:()=>uuid(++n),send:async(body,user)=>{sent.push({body,user})},...extra});return {tracker,s,ss,sent,at:value=>at=value}}
test('analytics is opt-in, default off and respects browser privacy blocking',async()=>{
 const c=client();assert.equal(c.tracker.track('page_view'),false);assert.equal(c.s.values.size,0);await c.tracker.flush();assert.equal(c.sent.length,0)
 c.tracker.setConsent(true);assert.equal(c.tracker.track('page_view'),true);await c.tracker.flush();assert.equal(c.sent.length,1)
 const off=client({enabled:false});off.tracker.setConsent(true);assert.equal(off.tracker.track('page_view'),false);assert.equal(off.s.values.has('mineralgo.analytics.visitor.v1'),false)
 const blocked=client({blocked:()=>true});blocked.tracker.setConsent(true);assert.equal(blocked.tracker.track('page_view'),false)
})
test('strict properties prevent prompt, query, image, precise location and user forgery',()=>{
 for(const props of [{text:'private'},{query:'private'},{image:'private'},{coordinates:[1,2]},{user_id:uid}])assert.throws(()=>validateEvent(event('page_view',props)))
 assert.throws(()=>validateEvent(event('agent_result',{interaction_id:uuid(1),route:'remote',ok:true,duration_ms:1,error_code:'NONE',cost:99})))
 assert.throws(()=>validateEvent(event('session_heartbeat',{duration_ms:15001})))
 assert.equal(validateEvent(event('myth_view',{source:'themes'})).name,'myth_view')
})
test('UTM only keeps controlled source and campaign slugs, not raw links or query content',()=>{
 assert.deepEqual(readAttribution('?utm_source=xhs&utm_medium=social&utm_campaign=beta_01&utm_term=secret'),{source:'xiaohongshu',medium:'social',campaign:'beta_01'})
 assert.deepEqual(readAttribution('?utm_source=somebody@example.invalid&utm_campaign=13800000000'),{source:'other',medium:'',campaign:''})
})
test('retry preserves event IDs and consent withdrawal drops queued data and IDs',async()=>{
 const sent=[];let attempts=0;const c=client({send:async b=>{sent.push(b);if(!attempts++)throw Error('network')}});c.tracker.setConsent(true);assert.equal(await c.tracker.flush(),false);assert.equal(await c.tracker.flush(),true);assert.deepEqual(sent[0],sent[1]);c.tracker.track('page_view');c.tracker.setConsent(false);await c.tracker.flush();assert.equal(sent.length,2);assert.equal(c.s.getItem(CONSENT_KEY),'no');assert.equal(c.s.values.has('mineralgo.analytics.visitor.v1'),false)
})
test('late acknowledgement cannot remove a new consent generation or cross-account queue',async()=>{
 let resolve;const sent=[];const c=client({send:b=>{sent.push(b);return new Promise(r=>resolve=r)}});c.tracker.setConsent(true);const pending=c.tracker.flush();await Promise.resolve();c.tracker.setConsent(false);c.tracker.setConsent(true);resolve();await pending
 const next=c.tracker.flush();await Promise.resolve();assert.equal(sent.length,2);assert.notEqual(sent[0].visitorId,sent[1].visitorId);resolve();await next
 c.tracker.identify(uid);const auth=c.tracker.flush();await Promise.resolve();assert.equal(sent[2].events.at(-1).name,'auth_identified');resolve();await auth
})
test('heartbeat counts visible recent activity only and session rotates after 30-minute idle',async()=>{
 const c=client();c.tracker.setConsent(true);await c.tracker.flush();const first=c.sent[0].body.sessionId
 c.at(15000);c.tracker.heartbeat(true);c.at(30000);c.tracker.heartbeat(false);await c.tracker.flush();assert.equal(c.sent[1].body.events.length,1);assert.equal(c.sent[1].body.events[0].props.duration_ms,15000)
 c.at(90000);c.tracker.heartbeat(true);assert.equal(await c.tracker.flush(),false)
 c.at(1900000);c.tracker.track('page_view');await c.tracker.flush();assert.notEqual(c.sent.at(-1).body.sessionId,first)
})
test('empty metrics use null denominators and unknown cost instead of fabricated scores',()=>{
 const r=buildReport({events:[],registrations:[],ai:[],spans:[]},{from:'2026-11-01',to:'2026-11-02'},Date.parse('2026-12-01T12:00:00Z'))
 assert.equal(r.empty,true);assert.equal(r.agent.requestSuccessRate,null);assert.equal(r.agent.taskCompletionRate,null);assert.equal(r.users.averageActiveMs,null);assert.equal(r.agent.costUsd.value,null);assert.equal(r.users.registered,0)
})
function fixtureData(){
 const e=(id,name,time,props={},user=uid,visitor='v',test=false)=>({id:uuid(id),name,received_at:'2026-11-'+time+'Z',props,user_id:user,visitor_key:visitor,session_key:'s',utm:{source:'tiktok'},is_test:test})
 return {registrations:[{id:uid,created_at:'2026-11-01T01:01:00Z',is_test:false},{id:'test',created_at:'2026-11-01T01:00:00Z',is_test:true}],
 events:[e(1,'page_view','01T01:00:00',{},null),e(2,'map_explore','01T01:02:00',{action:'continent',count:1}),e(3,'agent_submit','01T01:03:00',{interaction_id:uuid(9),has_image:false}),e(4,'agent_result','01T01:04:00',{interaction_id:uuid(9),route:'cache',ok:true,duration_ms:10,error_code:'NONE'}),e(5,'favorite','01T01:05:00',{mineral_id:'known',value:true}),e(6,'agent_task_feedback','01T01:06:00',{interaction_id:uuid(9),completed:false}),e(7,'page_view','02T01:00:00'),e(8,'page_view','08T01:00:00'),e(9,'page_view','01T02:00:00',{},'test','test',true)],
 ai:[{id:uuid(20),user_id:uid,created_at:'2026-11-01T01:03:00Z',status:'succeeded',prompt_tokens:100,completion_tokens:20,actual_cost_usd:0,provider_calls:1,latency_ms:123},{id:uuid(21),user_id:uid,created_at:'2026-11-01T01:03:30Z',status:'uncertain',prompt_tokens:null,completion_tokens:null,actual_cost_usd:null,provider_calls:1,latency_ms:null}],spans:[]}
}
test('retention uses exact UTC day and mature cohorts; requests and tasks are distinct',()=>{
 const r=buildReport(fixtureData(),{from:'2026-11-01',to:'2026-11-08'},Date.parse('2026-12-01T12:00:00Z'))
 assert.equal(r.users.registered,1);assert.equal(r.users.newUsers,1);assert.equal(r.users.d1.rate,1);assert.equal(r.users.d7.rate,1);assert.equal(r.users.dau,1);assert.equal(r.users.wau,1);assert.equal(r.users.mau,1)
 assert.equal(r.agent.requestSuccessRate,.5);assert.equal(r.agent.taskCompletionRate,0);assert.equal(r.agent.cacheHitRate,1);assert.equal(r.agent.costUsd.value,0);assert.equal(r.agent.costUsd.unknown,1);assert.deepEqual(r.funnel.map(s=>s.count),[1,1,1,1,1])
 const immature=buildReport(fixtureData(),{from:'2026-11-01',to:'2026-11-01'},Date.parse('2026-11-02T12:00:00Z'));assert.equal(immature.users.d1.rate,null);assert.equal(immature.users.d1.immature,1)
})
test('unordered funnel cannot count later stages, test filtering and channel attribution are explicit',()=>{
 const data=fixtureData();data.events.find(e=>e.name==='favorite').received_at='2026-11-01T01:02:30Z'
 const r=buildReport(data,{from:'2026-11-01',to:'2026-11-08'},Date.parse('2026-12-01T12:00:00Z'));assert.equal(r.funnel.at(-1).count,0)
 const other=buildReport(data,{from:'2026-11-01',to:'2026-11-08',channel:'instagram'},Date.parse('2026-12-01T12:00:00Z'));assert.equal(other.users.newUsers,0);assert.equal(other.agent.requests,0)
 const tests=buildReport(data,{from:'2026-11-01',to:'2026-11-08',includeTest:true},Date.parse('2026-12-01T12:00:00Z'));assert.equal(tests.users.registered,2)
})
test('range rejects rollover, future, oversized windows and CSV prevents formula injection',()=>{
 for(const v of [{from:'2026-02-30',to:'2026-03-01'},{from:'2025-01-01',to:'2026-01-01'},{from:'2026-11-01',to:'2099-01-01'}])assert.throws(()=>validateRange(v,'2026-12-01'))
 const r=buildReport(fixtureData(),{from:'2026-11-01',to:'2026-11-08'},Date.parse('2026-12-01T12:00:00Z'));r.features.push({name:'=1+1',count:1});const csv=reportCSV(r);assert.ok(csv.startsWith('\ufeff'));assert.ok(csv.includes("'=1+1"));assert.ok(csv.includes('d7'));assert.ok(csv.includes('filters'))
})
function edge(options={}){
 const calls=[],snapshot={enabled:false,events:[],registrations:[],ai:[],spans:[]}
 const handler=createAnalyticsHandler({env:{SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEYS:'{"default":"public-fixture"}',SUPABASE_SECRET_KEYS:'{"default":"private-fixture"}',ANALYTICS_HASH_SECRET:'fixture-only-not-real-'.repeat(3),ANALYTICS_ENABLED:'true',...options.env},clock:()=>Date.parse('2026-12-01T12:00:00Z'),hmac:async v=>'a'.repeat(64),fetcher:async(url,init={})=>{
  const body=init.body?JSON.parse(init.body):null;calls.push({url,init,body})
  if(url.endsWith('/auth/v1/user'))return Response.json(options.user||{id:uid,role:'authenticated',is_anonymous:false,user_metadata:{admin:true}},{status:options.authStatus||200})
  if(url.endsWith('/is_atlas_admin'))return Response.json(options.admin??true)
  if(url.endsWith('/analytics_accounts'))return Response.json(options.snapshot?.registrations||[])
  if(url.endsWith('/analytics_snapshot'))return Response.json(options.snapshot||snapshot)
  if(url.endsWith('/analytics_ingest'))return Response.json(1)
  if(url.endsWith('/analytics_set_exclusion')||url.endsWith('/analytics_prune'))return Response.json(true)
  throw Error('unexpected')
 }})
 const request=(action,body,headers={})=>handler(new Request('https://fixture.supabase.co/functions/v1/atlas-analytics/'+action,{method:'POST',headers:{origin:'https://mineralgo.github.io','content-type':'application/json',...headers},body:JSON.stringify(body)}))
 return {calls,request}
}
const batch={visitorId:uuid(1),sessionId:uuid(2),utm:{source:'direct',medium:'',campaign:''},events:[event('page_view')]}
const token={authorization:'Bearer fixture-token-long-enough'}
test('Edge blocks ordinary, forged metadata and anonymous access to report/export/admin actions',async()=>{
 for(const headers of [{},token]){const f=edge({admin:false});for(const action of ['report','exclude','prune']){const r=await f.request(action,{from:'2026-11-01',to:'2026-11-02'},headers);assert.ok([401,403].includes(r.status))}assert.ok(!f.calls.some(c=>c.url.endsWith('/analytics_snapshot')))}
 const f=edge({authStatus:401});assert.equal((await f.request('report',{},token)).status,401)
})
test('Edge allows anonymous privacy-safe events but never client-supplied identity/test flags',async()=>{
 const f=edge();assert.equal((await f.request('collect',batch)).status,200)
 const ingest=f.calls.find(c=>c.url.endsWith('/analytics_ingest'));assert.equal(ingest.body.p_user_id,null);assert.equal(ingest.body.p_is_test,false);assert.equal(ingest.body.p_visitor,'a'.repeat(64));assert.equal(ingest.init.headers.apikey,'private-fixture')
 for(const extra of [{userId:uid},{is_test:true},{email:'private@example.invalid'}])assert.equal((await f.request('collect',{...batch,...extra})).status,400)
 assert.equal((await f.request('collect',{...batch,events:[event('page_view',{text:'private'})]})).status,400)
})
test('Edge validates identity via Auth; test classification from server admin RPC only',async()=>{
 const f=edge();assert.equal((await f.request('collect',batch,token)).status,200);const body=f.calls.find(c=>c.url.endsWith('/analytics_ingest')).body;assert.equal(body.p_user_id,uid);assert.equal(body.p_is_test,true)
 const denied=edge({user:{id:uid,role:'authenticated',is_anonymous:true}});assert.equal((await denied.request('collect',batch,token)).status,401)
})
test('Edge excludes known bots and browser privacy signals; disabled configuration writes nothing',async()=>{
 for(const headers of [{'user-agent':'Googlebot'},{'sec-gpc':'1'},{dnt:'1'}]){const f=edge();assert.equal((await(await f.request('collect',batch,headers)).json()).accepted,0);assert.equal(f.calls.length,0)}
 const off=edge({env:{ANALYTICS_ENABLED:'false'}});assert.equal((await off.request('collect',batch)).status,503);assert.equal(off.calls.length,0)
 const cors=edge();assert.equal((await cors.request('collect',batch,{origin:'https://bad.invalid'})).status,403);assert.equal(cors.calls.length,0)
})
test('admin report exposes aggregates only, fails closed on truncation and rejects overlarge body',async()=>{
 const f=edge();const r=await f.request('report',{from:'2026-11-01',to:'2026-11-02'},token);assert.equal(r.status,200);const body=await r.json();assert.equal(body.empty,true);assert.equal(body.events,undefined);assert.equal(body.registrations,undefined);assert.equal(body.collectionEnabled,false)
 const huge=edge({snapshot:{events:Array(20001).fill({}),registrations:[],ai:[],spans:[]}});assert.equal((await huge.request('report',{from:'2026-11-01',to:'2026-11-02'},token)).status,413)
 assert.equal((await f.request('collect',{...batch,padding:'x'.repeat(21000)})).status,413)
})

test('blocked browser storage degrades to stable in-memory identifiers after consent',async()=>{
 const broken={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}}
 const c=client({storage:broken,sessionStorage:broken});c.tracker.setConsent(true);c.tracker.track('page_view');await c.tracker.flush();assert.equal(c.sent.length,1);assert.equal(c.sent[0].body.events.length,2)
 c.tracker.track('page_view');await c.tracker.flush();assert.equal(c.sent[0].body.visitorId,c.sent[1].body.visitorId);assert.equal(c.sent[0].body.sessionId,c.sent[1].body.sessionId)
})

test('test-account exclusion includes linked anonymous activity within 30 minutes without swallowing other users or times',()=>{
 const make=(minute,{test=false,user=null,visitor='shared'}={})=>({name:'page_view',props:{},received_at:'2026-11-01T'+minute+':00Z',is_test:test,user_id:user,visitor_key:visitor,session_key:'s',utm:{source:'direct'}})
 const snapshot={events:[make('01:01',{test:true,user:uid}),make('00:59'),make('01:20'),make('02:10'),make('01:10',{user:'another-real-user'}),make('01:00',{visitor:'another-device'})],registrations:[],ai:[],spans:[]}
 const r=buildReport(snapshot,{from:'2026-11-01',to:'2026-11-02'},Date.parse('2026-12-01T12:00:00Z'))
 assert.equal(r.coverage.events,3);assert.equal(r.quality.linkedAnonymousExcluded,2);assert.equal(r.users.visitors,2)
 const included=buildReport(snapshot,{from:'2026-11-01',to:'2026-11-02',includeTest:true},Date.parse('2026-12-01T12:00:00Z'))
 assert.equal(included.coverage.events,6);assert.equal(included.quality.linkedAnonymousExcluded,0)
})
