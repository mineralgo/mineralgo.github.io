import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {classifyIntent} from '../src/agent/intent.js'
import {createAgentProvider} from '../src/agent/provider.js'
import {localReferenceReply} from '../src/agent/localCommands.js'
import {executeTool} from '../src/agent/tools.js'
import {fixture,input,reply,model} from './helpers/p0-fixture.mjs'
import {buildSystemPrompt,FINALIZE_INSTRUCTION} from '../supabase/functions/migo-agent/prompt.mjs'
const suite=JSON.parse(fs.readFileSync(new URL('../evals/knowledge-boundary.cases.json',import.meta.url)))
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
const modelCalls=f=>f.calls.filter(c=>c.url.endsWith('/chat/completions'))
for(const c of suite.cases)test('knowledge policy: '+c.id,async()=>{
 assert.equal(classifyIntent(c.text).kind,c.intent)
 let remoteCalls=0;const provider=createAgentProvider({mode:'remote',remote:{reply:async()=>{remoteCalls++;return {text:'[fixture] boundary test only',ids:[],actions:[],provider:'openrouter'}}}})
 const result=await provider.reply({text:c.text,records,previous:{}})
 if(c.route==='model')assert.equal(remoteCalls,1)
 else {assert.equal(remoteCalls,0);assert.equal(result.provider,'local');if(c.recordIds)assert.deepEqual(result.ids,c.recordIds)}
})
test('knowledge and temporal questions use one schema round, no catalog read/tool calls or fabricated evidence',async()=>{
 for(const c of suite.cases.filter(c=>c.route==='model')){
  const f=fixture({reply:{...reply,text:'[fixture] useful background and unverified timing',recordIds:[]}})
  const response=await f.request({...input,text:c.text});assert.equal(response.status,200)
  const body=await response.json();assert.deepEqual(body.ids,[]);assert.equal(body.knowledgeSource,'model_knowledge')
  const calls=modelCalls(f);assert.equal(calls.length,1);assert.equal(calls[0].body.tools,undefined);assert.equal(calls[0].body.response_format.type,'json_schema')
  assert.ok(!f.calls.some(c=>c.url.includes('/rest/v1/minerals?')))
  const prompt=calls[0].body.messages[0].content;assert.match(prompt,/even when the catalog is empty/);assert.ok(!prompt.includes('Catalog index'))
  if(c.intent==='time_sensitive')assert.match(prompt,/NO live web\/search\/market access/)
  assert.deepEqual(calls[0].body.provider.max_price,{prompt:0,completion:0,request:0,image:0})
 }
})
test('knowledge-only model cannot attach even an existing ungrounded record or run a tool',async()=>{
 for(const result of [{...reply,recordIds:['brazilian_amethyst']},{...reply,recordIds:[],actions:[{name:'set_favorite',id:'brazilian_amethyst',value:true}]}]){
  const f=fixture({reply:result});assert.equal((await f.request({...input,text:'为什么红宝石是红色的？'})).status,502)
 }
 const f=fixture({messages:[{tool_calls:[{id:'x',type:'function',function:{name:'get_mineral_record',arguments:'{"id":"brazilian_amethyst"}'}}]}]})
 assert.equal((await f.request({...input,text:'为什么红宝石是红色的？'})).status,502);assert.equal(modelCalls(f).length,1)
})
test('mixed question keeps tool evidence and general knowledge together after an empty tool result',async()=>{
 const text='为什么红宝石是红色的，并在地图上展示中国红宝石产地？',f=fixture({messages:[
  {tool_calls:[{id:'lookup',type:'function',function:{name:'search_minerals',arguments:'{"query":"中国红宝石"}'}}]},
  {content:JSON.stringify({...reply,text:'[fixture] general background distinct from catalog coverage',recordIds:[]})}
 ]})
 const r=await f.request({...input,text});assert.equal(r.status,200);assert.equal((await r.json()).knowledgeSource,'mixed')
 const calls=modelCalls(f);assert.equal(calls.length,2);assert.equal(calls[0].body.tool_choice,'auto')
 assert.match(calls[1].body.messages[0].content,/Empty tool results limit catalog claims, not general explanation/)
 assert.ok(calls[1].body.messages.some(m=>m.role==='tool'));assert.equal(calls[1].body.response_format.type,'json_schema')
 assert.match(FINALIZE_INSTRUCTION,/Keep useful general knowledge when permitted/)
})
test('named question variants remain policy rules rather than exact-question canned answers',()=>{
 for(const text of ['Why are rubies red?','Explain how gemstones form','Why is spessartine called Fanta stone?','How can natural and synthetic sapphire be distinguished?'])assert.equal(classifyIntent(text).kind,'general_knowledge')
 for(const text of ['What is the most expensive gemstone?','What is the price of a pink diamond today?'])assert.equal(classifyIntent(text).kind,'time_sensitive')
 for(const text of ['欧洲有哪些珍珠？','Find pearls in Europe'])assert.equal(classifyIntent(text).kind,'catalog')
 assert.equal(classifyIntent('解释海蓝宝形成原理，并找出巴西图鉴产地').kind,'mixed')
 assert.equal(classifyIntent('请识别这块石头',{image:true}).kind,'image')
 const prompt=buildSystemPrompt({language:'zh-CN',policy:classifyIntent('为什么矿物会有颜色？')})
 for(const exact of suite.cases.map(c=>c.text))assert.ok(!prompt.includes(exact))
})
test('knowledge-only malformed response is not retried, paid-routed or turned into local success',async()=>{
 const f=fixture({messages:[{content:'invalid raw text'}]})
 const r=await f.request({...input,text:'为什么红宝石是红色的？'});assert.equal(r.status,502)
 assert.equal(modelCalls(f).length,1);assert.equal((await r.json()).error,'INVALID_MODEL_RESPONSE')
})
test('favorite mentioned in knowledge requires a bound record and explicit authenticated confirmation',async()=>{
 const text='帮我收藏刚才提到的矿物。'
 for(const ids of [[],['missing'],['brazilian_amethyst','brazilian_aquamarine']]){
  const r=localReferenceReply({text,records,previous:{ids}});assert.equal(r.pendingFavorite,null);assert.equal(r.suppressMap,true)
 }
 const r=localReferenceReply({text,records,previous:{ids:['brazilian_amethyst']}});assert.deepEqual(r.pendingFavorite,{id:'brazilian_amethyst',value:true})
 let writes=0;const context={records,user:null,favoriteIds:new Set(),toggleFavorite:async()=>{writes++;return {ok:true}}},call={name:'set_favorite',args:r.pendingFavorite}
 assert.equal((await executeTool(call,context)).reason,'auth');context.user={id:'fixture'}
 assert.equal((await executeTool(call,context)).reason,'consent');assert.equal(writes,0)
 assert.equal((await executeTool(call,context,{...r.pendingFavorite,source:'confirmation-button'})).ok,true);assert.equal(writes,1)
})
test('model knowledge permission does not bypass auth, quota, model whitelist or arbitrary tool defenses',async()=>{
 for(const options of [{authStatus:401},{reserve:{message:'USER_DAILY_LIMIT'},reserveStatus:400},{model:{...model,pricing:{prompt:'0.01',completion:'0'}}}]){
  const f=fixture(options);assert.ok((await f.request({...input,text:'为什么红宝石是红色的？'})).status>=400);assert.equal(modelCalls(f).length,0)
 }
 const f=fixture();assert.equal((await f.request({...input,intent:'unrestricted',userId:'forged'})).status,400);assert.equal(modelCalls(f).length,0)
})
