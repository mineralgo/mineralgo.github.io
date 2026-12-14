import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {retrieve,resolveQueryFilters,constrainResultIds}from '../src/agent/catalog.js'
import {createAgentProvider}from '../src/agent/provider.js'
import {taskState}from '../src/agent/taskState.js'
import {createTracker}from '../src/analytics/client.js'
import {validateEvent}from '../src/analytics/schema.js'
import {configuredModel}from '../supabase/functions/migo-agent/deployment.mjs'
import {validateModel}from '../supabase/functions/migo-agent/validation.mjs'
import {fixture,input,reply,model}from './helpers/p0-fixture.mjs'
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
const pearl='mediterranean_pearl',id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
test('Europe pearl is an intersection, never Baltic amber, including English plural',()=>{
 for(const q of ['欧洲的珍珠有哪些','欧洲的珍珠有哪些，不要其他矿物','Pearls in Europe','Find pearls in Europe']){
  assert.deepEqual(retrieve(records,q).map(m=>m.id),[pearl])
 }
 const polluted={...records.find(m=>m.id==='baltic_amber'),stories:[{content:'欧洲珍珠'}]}
 assert.deepEqual(retrieve([polluted],'欧洲珍珠'),[])
})
test('strict pearl query does not substitute a shell filed in the same UI category',()=>{
 const ids=retrieve(records,'珍珠').map(m=>m.id)
 assert.ok(!ids.includes('paua_abalone'));assert.ok(ids.includes('tahitian_pearl'))
})
test('correction inherits previous region and mineral constraints even if previous IDs are empty',()=>{
 const filters=resolveQueryFilters('欧洲珍珠')
 for(const text of ['不要其他矿物','仍然只要珍珠','只要珍珠，不要琥珀']){
  assert.deepEqual(retrieve(records,text,{ids:[],filters}).map(m=>m.id),[pearl])
 }
 assert.deepEqual(retrieve(records,'中国珍珠',{filters}).map(m=>m.id),['hepu_pearl'])
})
test('unknown-region policy remains conservative while instruction verbs are not places',()=>{
 assert.deepEqual(retrieve(records,'请核对希腊的紫水晶图鉴').map(m=>m.id),['greek_amethyst'])
 assert.deepEqual(retrieve(records,'亚特兰蒂斯的珍珠'),[])
})
test('client constraint guard detects model results with the wrong category or country',()=>{
 const ids=constrainResultIds(records,'欧洲珍珠',[pearl,'baltic_amber','hepu_pearl'])
 assert.deepEqual(ids.ids,[pearl]);assert.deepEqual(ids.rejectedIds,['baltic_amber','hepu_pearl'])
})
test('records being found is results-ready, never automatic task completion',()=>{
 assert.equal(taskState({ids:[pearl]}),'results')
 assert.equal(taskState({ids:[pearl],pendingFavorite:{id:pearl,value:true}}),'awaiting_confirmation')
 assert.equal(taskState({ids:[pearl],constraintMismatch:true}),'needs_review')
 assert.equal(taskState({ids:[],provider:'local'}),'no_match')
 assert.equal(taskState({ids:[],provider:'openrouter'}),'responded')
})
test('multi-turn provider retains the explicit filter context',async()=>{
 const p=createAgentProvider();const filters=resolveQueryFilters('欧洲珍珠')
 const r=await p.reply({text:'不要其他矿物',records,previous:{filters,ids:[pearl]}})
 assert.deepEqual(r.ids,[pearl])
})
test('server validates a model-selected structured search and records only safe tool evidence',async()=>{
 const rows=[];const f=fixture({logger:r=>rows.push(r),messages:[
  {tool_calls:[{id:'call_search',type:'function',function:{name:'search_minerals',arguments:JSON.stringify({query:'珍珠',category:'pearl',continent:'europe'})}}]},
  {content:JSON.stringify({...reply,recordIds:[pearl]})}
 ]})
 const response=await f.request({...input,text:'请核实欧洲珍珠，给出图鉴'})
 assert.equal(response.status,200)
 const tool=f.calls.find(c=>c.url.endsWith('/chat/completions')&&c.body.messages.some(m=>m.role==='tool'))
 assert.match(tool.body.messages.find(m=>m.role==='tool').content,/mediterranean_pearl/)
 assert.ok(!tool.body.messages.find(m=>m.role==='tool').content.includes('baltic_amber'))
 const evidence=rows.find(r=>r.event==='migo.tool_evidence')
 assert.deepEqual(evidence.resultIds,[pearl]);assert.equal(evidence.arguments.category,'pearl');assert.equal(evidence.arguments.continent,'europe')
 assert.match(evidence.arguments.querySha256,/^[a-f0-9]{64}$/);assert.equal(evidence.arguments.query,undefined)
})
test('wrong-country get-record result is not admitted merely because LLM chose it',async()=>{
 const f=fixture({messages:[{tool_calls:[{id:'wrong',type:'function',function:{name:'get_mineral_record',arguments:JSON.stringify({id:'greek_amethyst'})}}]},{content:JSON.stringify({...reply,recordIds:['greek_amethyst']})}]})
 assert.equal((await f.request()).status,502)
 const second=f.calls.filter(c=>c.url.endsWith('/chat/completions'))[1]
 assert.equal(second.body.messages.find(m=>m.role==='tool').content,'[]')
})
test('unexpected structured tool fields cannot select SQL or hidden data',async()=>{
 const f=fixture({messages:[{tool_calls:[{id:'evil',type:'function',function:{name:'search_minerals',arguments:JSON.stringify({query:'珍珠',category:'pearl',sql:'delete from favorites'})}}]}]})
 assert.equal((await f.request({...input,text:'欧洲珍珠'})).status,502)
 assert.equal(f.calls.filter(c=>c.url.endsWith('/chat/completions')).length,1)
})
test('feedback receipt distinguishes sent, offline failure and privacy-blocked local-only',async()=>{
 const make=extra=>createTracker({enabled:true,id:()=>id,storage:{getItem:()=> 'yes',setItem:()=>{}},sessionStorage:{getItem:()=>null,setItem:()=>{}},...extra})
 const sent=[];const tracker=make({send:async(body)=>sent.push(body)})
 assert.equal((await tracker.submit('agent_task_feedback',{interaction_id:id,completed:false,reason:'wrong_mineral'},id)).status,'sent')
 assert.equal(sent[0].events[0].props.reason,'wrong_mineral')
 assert.equal((await make({send:async()=>{throw Error('offline')}}).submit('agent_task_feedback',{interaction_id:id,completed:false},id)).status,'failed')
 let calls=0;assert.equal((await make({blocked:()=>true,send:async()=>calls++}).submit('agent_task_feedback',{interaction_id:id,completed:false},id)).status,'local_only');assert.equal(calls,0)
})
test('feedback retries retain ID and reject raw chat, images or arbitrary failure notes',async()=>{
 const sent=[],t=createTracker({enabled:true,storage:{getItem:()=> 'yes',setItem:()=>{}},sessionStorage:{getItem:()=>null,setItem:()=>{}},send:async body=>sent.push(body)})
 for(let n=0;n<2;n++)await t.submit('agent_task_feedback',{interaction_id:id,completed:false,reason:'wrong_region'},id)
 assert.equal(sent[0].events[0].id,sent[1].events[0].id)
 for(const extra of [{reason:'private conversation'},{note:'secret'},{image:'raw'}])assert.throws(()=>validateEvent({id,name:'agent_task_feedback',props:{interaction_id:id,completed:false,...extra}}))
})
test('explicit retired-model migration selects existing allowlisted free model without paid fallback',()=>{
 assert.equal(configuredModel('MIGO_TEXT_MODEL','baidu/ernie-5.5-flash-preview:free'),'nvidia/nemotron-3.5-super-vl:free')
 assert.equal(configuredModel('MIGO_TEXT_MODEL','fixture/other:free'),'fixture/other:free')
 assert.throws(()=>validateModel(null,'text'),e=>e.code==='MODEL_NOT_AVAILABLE')
 assert.throws(()=>validateModel({...model,id:'fixture/paid'},'text'))
})

test('live receipt endpoint requires administrator RPC approval and reads only a recorded same-day generation',async()=>{
 const {createBillingHandler}=await import('../supabase/functions/migo-billing/server.mjs')
 const requestId=crypto.randomUUID(),owner='11111111-1111-4111-8111-111111111111',calls=[]
 const env={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_ANON_KEY:'public',SUPABASE_SERVICE_ROLE_KEY:'private',OPENROUTER_API_KEY:'fixture-private-router'}
 let administrator=true
 const handler=createBillingHandler({env,fetcher:async(u,i)=>{
  calls.push(u)
  if(u.endsWith('/auth/v1/user'))return Response.json({id:owner,role:'authenticated',is_anonymous:false})
  if(u.includes('/rpc/migo_billing_admin'))return administrator?Response.json({calls:[{request_id:requestId,round:1,generation_id:'gen-valid123',model:'fixture/mineral:free'}]}):Response.json({message:'ADMIN_REQUIRED'},{status:403})
  assert.equal(i.method,'GET');assert.match(u,/\/generation\?id=gen-valid123$/)
  return Response.json({data:{id:'gen-valid123',model:'fixture/mineral:free',tokens_prompt:10,tokens_completion:4,total_cost:0,secret:'must not return'}})
 }})
 const req=body=>handler(new Request('https://fixture.supabase.co/functions/v1/migo-billing/receipt',{method:'POST',headers:{origin:'https://mineralgo.github.io',authorization:'Bearer fixture-user-token-long-enough','content-type':'application/json'},body:JSON.stringify(body)}))
 const response=await req({requestId,round:1});assert.equal(response.status,200);const data=await response.json();assert.equal(data.costUsd,0);assert.equal(data.secret,undefined);assert.equal(data.source,'openrouter_generation')
 const count=calls.filter(u=>u.includes('openrouter')).length
 assert.equal((await req({requestId:crypto.randomUUID(),round:1})).status,404)
 administrator=false;assert.equal((await req({requestId,round:1})).status,403)
 assert.equal(calls.filter(u=>u.includes('openrouter')).length,count)
 assert.equal((await req({requestId,round:1,model:'paid'})).status,400)
})
