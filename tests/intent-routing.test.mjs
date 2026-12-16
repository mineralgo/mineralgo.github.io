import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {classifyIntent} from '../src/agent/intent.js'
import {createAgentProvider} from '../src/agent/provider.js'
import {createRemoteProvider} from '../src/agent/remote.js'
import {createRouteRecorder} from '../src/agent/routingDiagnostics.js'
import {catalogTask} from '../src/agent/catalog.js'
import {taskState} from '../src/agent/taskState.js'
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
const cases=JSON.parse(fs.readFileSync(new URL('../evals/intent-routing.cases.json',import.meta.url))).cases
const run=({remote,mode='remote'}={})=>{let calls=0;const rows=[],p=createAgentProvider({mode,onRouteDecision:r=>rows.push(r),remote:remote||{reply:async()=>{calls++;return {text:'[fixture] reasoning path, not a model evaluation',ids:[]}}}});return {p,rows,calls:()=>calls}}
for(const item of cases)test('sentence route '+item.id+': '+item.text,async()=>{
 const f=run();await f.p.reply({text:item.text,records,previous:{}})
 assert.equal(f.calls(),item.route==='remote'?1:0)
 assert.equal(!!classifyIntent(item.text).localTask,item.route==='local')
})
test('catalog-only mode never substitutes seven quartz records for a semantic or ambiguous question',async()=>{
 for(const text of ['水晶和宝石区别','比较海蓝宝和蓝色托帕石','水晶','crystals vs gemstones']){
  const f=run({mode:'mock'}),r=await f.p.reply({text,records});assert.deepEqual(r.ids,[]);assert.equal(r.requiresModel,true)
  assert.equal(taskState(r),'needs_model');assert.equal(f.rows.at(-1).route,'model_unavailable');assert.equal(f.rows.at(-1).reportedModelCalls,0)
 }
})
test('catalog follow-up filters are inherited only from a completed catalog task',async()=>{
 const prior=classifyIntent('查找欧洲的珍珠'),previous={intent:prior.kind,filters:prior.filters,ids:['mediterranean_pearl']}
 const f=run(),r=await f.p.reply({text:'中国呢',records,previous})
 assert.equal(f.calls(),0);assert.deepEqual(r.ids,['hepu_pearl'])
 const semantic=run();await semantic.p.reply({text:'蓝宝石呢',records,previous:{intent:'general_knowledge',filters:prior.filters,ids:[]}})
 assert.equal(semantic.calls(),1)
 for(const text of ['硬度呢','What about hardness?','那两者呢？']){
  assert.equal(classifyIntent(text,{history:[{prompt:'比较水晶和宝石',text:'fixture'}]}).localTask,null)
  assert.equal(classifyIntent(text,{history:[{role:'user',content:'比较水晶和宝石'}]}).kind,'general_knowledge')
 }
})
test('explicit local command overrides prior knowledge context without dropping constraints',async()=>{
 const f=run(),r=await f.p.reply({text:'找找欧洲的珍珠',records,previous:{intent:'general_knowledge',ids:[]},history:[{prompt:'为什么红宝石是红色的',text:'fixture'}]})
 assert.equal(f.calls(),0);assert.deepEqual(r.ids,['mediterranean_pearl'])
 assert.equal(catalogTask('查找欧洲珍珠并解释原因'),null)
})
test('a comparison/action compound never triggers an early reference or favorite operation',async()=>{
 const f=run(),r=await f.p.reply({text:'打开第一颗，再解释区别',records,previous:{ids:['brazilian_amethyst'],intent:'catalog'}})
 assert.equal(f.calls(),1);assert.equal(r.pendingFavorite,undefined);assert.equal(classifyIntent('打开第一颗，再解释区别').kind,'mixed')
})
test('exact favorite reference still needs a real record and explicit later confirmation',async()=>{
 const f=run(),r=await f.p.reply({text:'收藏它',records,previous:{ids:['brazilian_amethyst'],intent:'catalog'}})
 assert.equal(f.calls(),0);assert.deepEqual(r.pendingFavorite,{id:'brazilian_amethyst',value:true});assert.deepEqual(r.actions,[])
})
test('schema/layout cannot force image input into local route',async()=>{
 const f=run();await f.p.reply({text:'查找欧洲珍珠',image:{fixture:true},records})
 assert.equal(f.calls(),1);assert.equal(f.rows.at(-1).intent,'image')
})
test('development logs are allowlisted, bounded and off by default',()=>{
 let writes=0;const disabled=createRouteRecorder({logger:()=>writes++});disabled.record({intent:'catalog'});assert.equal(writes,0);assert.deepEqual(disabled.read(),[])
 const r=createRouteRecorder({enabled:true,limit:2,logger:()=>{}}),raw={intent:'general_knowledge',route:'remote',rules:['semantic.comparison','semantic.raw_secret'],reason:'semantic_task_precedes_entities',prompt:'private text',token:'sk-secret',image:'raw',userId:'private'}
 for(let n=0;n<3;n++)r.record(raw)
 const rows=r.read();assert.equal(rows.length,2);assert.deepEqual(rows[0].rules,['semantic.comparison'])
 assert.ok(!JSON.stringify(rows).includes('private'));assert.ok(!JSON.stringify(rows).includes('sk-secret'));rows[0].rules.push('mutation');assert.equal(r.read()[0].rules.length,1)
 r.clear();assert.equal(r.read().length,0)
})
const session={user:{id:'fixture-owner'},access_token:'fixture-user-token'}
const input={text:'水晶和宝石区别',records,previous:{},history:[]}
test('proxy invocation and a backend-reported model call are separate from routing and cache',async()=>{
 const remote=createRemoteProvider({endpoint:'https://fixture/agent',getSession:async()=>({data:{session}}),fetcher:async()=>Response.json({text:'fixture answer',ids:[],actions:[],provider:'openrouter',usage:{providerCalls:1}})})
 const f=run({remote});await f.p.reply(input);let row=f.rows.at(-1)
 assert.equal(row.remoteProviderInvoked,true);assert.equal(row.proxyRequestMade,true);assert.equal(row.modelCallStatus,'reported_called');assert.equal(row.reportedModelCalls,1)
 await f.p.reply(input);row=f.rows.at(-1);assert.equal(row.cacheHit,true);assert.equal(row.modelCallStatus,'reported_not_called');assert.equal(row.proxyRequestMade,false)
})
test('quota and auth rejection never cause keyword fallback or a fake successful result',async()=>{
 for(const type of ['auth','quota','network']){
  let calls=0;const remote=createRemoteProvider({endpoint:'https://fixture/agent',getSession:async()=>({data:{session:type==='auth'?null:session}}),fetcher:async()=>{calls++;if(type==='network')throw Error('private raw message');return Response.json({error:'USER_DAILY_LIMIT',diagnostic:{stage:'reserve'}},{status:429})}})
  const f=run({remote});await assert.rejects(f.p.reply(input));const row=f.rows.at(-1)
  assert.equal(row.outcome,'failed');assert.equal(row.route,'remote')
  assert.equal(row.modelCallStatus,type==='network'?'unknown':'reported_not_called')
  if(type==='network')assert.equal(row.reportedModelCalls,null)
  assert.equal(calls,type==='auth'?0:1)
 }
})
test('a remote spy without usage evidence is unknown, not proof of a real model call',async()=>{
 const f=run();await f.p.reply(input);assert.equal(f.rows.at(-1).modelCallStatus,'unknown');assert.equal(f.rows.at(-1).reportedModelCalls,null)
})
