import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createRemoteProvider,boundedHistory} from '../src/agent/remote.js'
import {createAgentProvider} from '../src/agent/provider.js'
import {isDeterministicQuery} from '../src/agent/catalog.js'
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
const session={user:{id:'test-user'},access_token:'fixture-user-token'}
const input={text:'请解释紫水晶为什么呈紫色',english:false,previous:{ids:[]},history:[]}
test('deterministic catalog queries bypass remote authentication, models and quota',async()=>{
  let calls=0
  const provider=createAgentProvider({mode:'remote',remote:{reply:async()=>{calls++;return {text:'fixture',ids:[]}}}})
  for(const text of ['帮我找找巴西的紫水晶','Find amethyst in Brazil','欧洲有哪些蓝色矿物？','有哪些与月亮有关的矿物神话？']){assert.equal(isDeterministicQuery(text),true);const reply=await provider.reply({text,records,previous:{}});assert.equal(reply.provider,'local');assert.equal(reply.usage.providerCalls,0)}
  assert.equal(calls,0)
  for(const text of ['帮我找亚特兰蒂斯的紫水晶','为什么紫水晶是紫色的？','深入研究海蓝宝的历史']){assert.equal(isDeterministicQuery(text),false);await provider.reply({text,records})}
  assert.equal(calls,3)
})
test('remote requires a session and never sends a private vendor key',async()=>{
  let sent
  const p=createRemoteProvider({endpoint:'https://fixture/functions/v1/migo-agent',publishableKey:'fixture-public',getSession:async()=>({data:{session}}),fetcher:async(url,init)=>{sent={url,...init};return Response.json({text:'fixture',ids:[],actions:[]})}})
  await p.reply(input)
  assert.equal(sent.headers.Authorization,'Bearer fixture-user-token');assert.equal(sent.headers.apikey,'fixture-public')
  const body=JSON.parse(sent.body);assert.equal(body.language,'zh-CN');assert.equal(body.kind,'text');assert.equal(body.model,undefined);assert.equal(body.apiKey,undefined)
  const anonymous=createRemoteProvider({getSession:async()=>({data:{session:null}}),fetcher:()=>{throw new Error('must not request')}})
  await assert.rejects(anonymous.reply(input),e=>e.code==='AUTH_REQUIRED')
})
test('cache is context/user scoped, transient and does not cache images',async()=>{
  let calls=0,user='one',time=0
  const p=createRemoteProvider({endpoint:'https://fixture/',publishableKey:'public',now:()=>time,getSession:async()=>({data:{session:{...session,user:{id:user}}}}),fetcher:async()=>{calls++;return Response.json({text:'fixture',ids:[],actions:[],usage:{model:'fixture:free',costUsd:0,providerCalls:1}})}})
  await p.reply(input);assert.equal((await p.reply(input)).cacheHit,true);assert.equal(calls,1)
  assert.equal((await p.reply(input)).usage.providerCalls,0)
  await p.reply({...input,history:[{prompt:'Different question',text:'Different answer'}]});assert.equal(calls,2)
  user='two';await p.reply(input);assert.equal(calls,3)
  time=600001;await p.reply(input);assert.equal(calls,4)
  p.clear();await p.reply(input);assert.equal(calls,5)
  const image=new Blob(['fixture'],{type:'image/png'});await p.reply({...input,image});await p.reply({...input,image});assert.equal(calls,7)
})
test('network errors and server limits do not auto retry',async()=>{
  for(const type of ['network','limit']){let calls=0;const p=createRemoteProvider({endpoint:'https://fixture/',getSession:async()=>({data:{session}}),fetcher:async()=>{calls++;if(type==='network')throw new Error('offline');return Response.json({error:'USER_DAILY_LIMIT'},{status:429})}});await assert.rejects(p.reply(input));assert.equal(calls,1)}
})
test('aborted turns do not start a model request',async()=>{const abort=new AbortController();abort.abort();let calls=0;const p=createRemoteProvider({getSession:async()=>({data:{session}}),fetcher:async()=>{calls++}});await assert.rejects(p.reply({...input,signal:abort.signal}));assert.equal(calls,0)})
test('history is bounded and contains no photo bytes or synthetic system role',()=>{const history=boundedHistory(Array.from({length:20},()=>({prompt:'a'.repeat(5000),text:'b'.repeat(12000),image:'sensitive photo'})));assert.ok(history.length<=6);assert.ok(history.reduce((n,m)=>n+m.content.length,0)<=6000);assert.ok(history.every(m=>['user','assistant'].includes(m.role)));assert.ok(!JSON.stringify(history).includes('sensitive photo'))})
