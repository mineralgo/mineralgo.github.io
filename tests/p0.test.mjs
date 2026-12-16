import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {fixture,input,reply,model} from './helpers/p0-fixture.mjs'
import {healthResult} from '../supabase/functions/migo-agent/health.mjs'
import {metadata,assistantToolMessage} from '../supabase/functions/migo-agent/diagnostics.mjs'
import {retrieve,isDeterministicQuery} from '../src/agent/catalog.js'
import {cleanReport,redact,aggregateTraces} from '../src/diagnostics/schema.mjs'
import {createSupportClient,runDiagnostics} from '../src/diagnostics/client.mjs'
import {createSupportHandler,validateFeedback,validateFilters} from '../supabase/functions/migo-support/server.mjs'
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
test('explicit unmatched places never broaden to other countries, including follow-up',()=>{
 for(const q of ['智利的紫水晶','Chilean amethyst','amethyst in Atlantis','来自火星的紫水晶','这些在智利','秘鲁紫水晶'])assert.deepEqual(retrieve(records,q,{ids:['brazilian_amethyst']}),[],q)
 for(const q of ['巴西紫水晶','Find amethyst in Brazil'])assert.deepEqual(retrieve(records,q).map(m=>m.id),['brazilian_amethyst'])
 assert.equal(isDeterministicQuery('帮我找智利的紫水晶'),true)
 assert.equal(isDeterministicQuery('amethyst in Atlantis'),false)
 const polluted=[{id:'fake_amethyst',name:'智利紫水晶',region:'巴西',region_en:'Brazil',stories:[{content:'来自智利'}]}]
 assert.deepEqual(retrieve(polluted,'智利紫水晶'),[])
})
test('second model round retains tool schemas and disables further calls; reasoning replay is private',async()=>{
 const logs=[],reasoning=[{type:'reasoning.encrypted',data:'private-reasoning',signature:'opaque'}]
 const f=fixture({logger:e=>logs.push(e),messages:[{content:null,reasoning_details:reasoning,tool_calls:[{id:'call_a',type:'function',function:{name:'search_minerals',arguments:'{"query":"巴西紫水晶"}'}}]},{content:JSON.stringify(reply)}],chatResponder:null})
 assert.equal((await f.request()).status,200)
 const rounds=f.calls.filter(c=>c.url.endsWith('/chat/completions'))
 assert.equal(rounds.length,2);assert.deepEqual(rounds[1].body.tools,rounds[0].body.tools);assert.equal(rounds[1].body.tool_choice,'none')
 assert.deepEqual(rounds[1].body.messages.find(m=>m.role==='assistant').reasoning_details,reasoning)
 assert.ok(rounds[1].body.messages.some(m=>m.role==='tool'&&m.tool_call_id==='call_a'))
 assert.ok(!JSON.stringify(logs).includes('private-reasoning'));assert.ok(logs.every(l=>l.productVersion&&l.traceId))
})
test('second-round HTTP failure preserves first-round usage in logs and aggregate unknown',async()=>{
 const logs=[],f=fixture({logger:e=>logs.push(e),chatResponder:(round,body)=>round===1?Response.json({id:'gen-first',model:model.id,usage:{prompt_tokens:12,completion_tokens:3,cost:0},choices:[{finish_reason:'stop',message:{tool_calls:[{id:'call_a',type:'function',function:{name:'search_minerals',arguments:'{"query":"紫水晶"}'}}]}}]}):Response.json({error:{code:429,message:'Bearer must-never-leak',metadata:{provider_code:429}}},{status:429,headers:{'retry-after':'30','x-request-id':'req-second'}})})
 const response=await f.request(),value=await response.json()
 assert.equal(response.status,429);assert.equal(value.error,'UPSTREAM_RATE_LIMITED');assert.equal(value.diagnostic.stage,'model_final')
 const first=logs.find(l=>l.stage==='model_initial'),second=logs.find(l=>l.stage==='model_final')
 assert.equal(first.promptTokens,12);assert.equal(first.costUsd,0);assert.equal(second.costUsd,null);assert.equal(second.httpStatus,429);assert.equal(second.upstreamRequestId,'req-second');assert.equal(second.retryAfterSeconds,30)
 assert.ok(!JSON.stringify(logs).includes('must-never-leak'))
 const finish=f.calls.find(c=>c.url.endsWith('/migo_finish')).body
 assert.equal(finish.p_status,'uncertain');assert.equal(finish.p_prompt_tokens,null);assert.equal(finish.p_actual_cost_usd,null)
})
test('non-JSON HTTP errors retain status without exposing raw text',async()=>{
 const logs=[],f=fixture({logger:e=>logs.push(e),chatResponder:()=>new Response('private prompt Cookie=secret',{status:400})})
 const r=await f.request();assert.equal((await r.json()).error,'UPSTREAM_REQUEST_REJECTED')
 assert.ok(logs.some(l=>l.httpStatus===400));assert.ok(!JSON.stringify(logs).includes('private prompt'))
})
test('health distinguishes disabled, reconciliation, quotas, upstream failure and unknown readiness',()=>{
 const snapshot={enabled:true,freeOnly:true,dailyBudgetUsd:0,reconciliationRequired:false,siteExhausted:false,userAllowed:true,userExhausted:false}
 const run=(extra={})=>healthResult({configured:true,runtimeEnabled:true,snapshot:{...snapshot,...extra},now:1000000})
 assert.equal(run().body.modelPath,'ready_unverified');assert.equal(run().body.modelProbePerformed,false)
 assert.equal(run({enabled:false}).body.modelPath,'closed')
 assert.equal(run({reconciliationRequired:true}).body.modelPath,'blocked')
 assert.equal(run({siteExhausted:true}).body.modelPath,'quota_exhausted')
 assert.equal(run({userExhausted:true}).http,429)
 assert.equal(run({recentErrors:[{at:new Date(999000).toISOString(),code:'UPSTREAM_UNAVAILABLE'}]}).body.modelPath,'upstream_unavailable')
 assert.equal(run({recentErrors:[{at:new Date(0).toISOString(),code:'UPSTREAM_UNAVAILABLE'}]}).body.upstream,'unverified')
 assert.equal(healthResult({configured:true,runtimeEnabled:true,snapshot:null}).body.runtimeReady,false)
})
test('health backend uses read-only snapshot RPC and no model reservation',async()=>{
 const f=fixture(),r=await f.handler(new Request('https://fixture/functions/v1/migo-agent/health',{headers:{origin:'https://mineralgo.github.io'}}))
 assert.equal(r.status,503);assert.equal((await r.json()).runtimeReady,false)
 assert.equal(f.calls.length,1);assert.ok(f.calls[0].url.endsWith('/migo_health_snapshot'))
})
test('metadata and report sanitizer drop credentials, raw content, images and arbitrary objects',()=>{
 const safe=cleanReport({traceId:'bad',prompt:'private chat',image:'data:...',cookie:'secret',model:'sk-or-secret',stage:{raw:'secret'},costUsd:null,checks:[{name:'tools',status:'pass',raw:'not allowed'}]})
 assert.equal(safe.traceId,null);assert.equal(safe.model,null);assert.equal(safe.costUsd,null)
 assert.ok(!JSON.stringify(safe).includes('private chat'));assert.ok(!JSON.stringify(safe).includes('secret'));assert.ok(!JSON.stringify(safe).includes('raw'))
 const note=redact('key=sk-or-v1-abcdef user@test.com\nCookie: session=value\nBearer token-hidden\npassword: keep-private')
 for(const secret of ['sk-or','user@test.com','session=value','token-hidden','keep-private'])assert.ok(!note.includes(secret))
 assert.throws(()=>validateFeedback({id:crypto.randomUUID(),report:{prompt:'raw'},note:'',confirmed:true}))
})
test('model-free diagnostics distinguish checked configuration, untested inference and local tool self-check',async()=>{
 const report=await runDiagnostics({records,last:{costUsd:null},health:async()=>({service:'ok',modelPath:'ready_unverified',quotaState:'available'})})
 assert.equal(report.checks.find(c=>c.name==='model').status,'pass');assert.equal(report.checks.find(c=>c.name==='api').status,'unknown')
 assert.equal(report.checks.find(c=>c.name==='retrieval').status,'pass');assert.equal(report.checks.find(c=>c.name==='localTools').status,'pass');assert.equal(report.checks.find(c=>c.name==='tools').status,'unknown');assert.equal(report.costUsd,null)
 const offline=await runDiagnostics({records,online:false,health:()=>{throw Error('must not call')}})
 assert.equal(offline.checks.find(c=>c.name==='network').status,'fail')
})
test('feedback requires explicit confirmation and session, strips supplemental secrets',async()=>{
 let sent=null
 const client=createSupportClient({enabled:true,endpoint:'https://fixture/',getSession:async()=>({data:{session:{access_token:'fixture-token'}}}),fetcher:async(url,init)=>{sent=JSON.parse(init.body);return Response.json({saved:true,id:sent.id})}})
 assert.throws(()=>client.submit({confirmed:false}))
 await client.submit({id:crypto.randomUUID(),report:{prompt:'no'},note:'Cookie: private',confirmed:true})
 assert.equal(sent.report.prompt,undefined);assert.ok(!sent.note.includes('private'))
 const disabled=createSupportClient({enabled:false});await assert.rejects(disabled.submit({confirmed:true}),/SUPPORT_NOT_CONFIGURED/)
})
test('support proxy checks verified Auth and routes RPC using user token rather than private admin key',async()=>{
 const calls=[],env={MIGO_SUPPORT_ENABLED:'true',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEYS:'{"default":"public"}'}
 const uid='11111111-1111-4111-8111-111111111111',body={id:crypto.randomUUID(),report:cleanReport({}),note:'safe',confirmed:true}
 const handler=createSupportHandler({env,fetcher:async(url,init)=>{calls.push({url,init});return url.endsWith('/user')?Response.json({id:uid,role:'authenticated',is_anonymous:false,user_metadata:{admin:true}}):Response.json({message:'ADMIN_REQUIRED'},{status:403})}})
 const request=payload=>handler(new Request('https://fixture/functions/v1/migo-support/admin-list',{method:'POST',headers:{origin:'https://mineralgo.github.io',authorization:'Bearer fixture-signed-user-token','content-type':'application/json'},body:JSON.stringify(payload)}))
 const r=await request({from:'2026-12-01',to:'2026-12-01'});assert.equal(r.status,403)
 assert.equal(calls[1].init.headers.Authorization,'Bearer fixture-signed-user-token');assert.equal(calls[1].init.headers.apikey,'public')
 const invalid=await request({from:'2026-12-01',to:'2026-12-01',admin:true});assert.equal(invalid.status,400)
 assert.throws(()=>validateFilters({from:'2026-02-30',to:'2026-03-01'}))
})
test('metrics distinguish unknown cost and request success from unmeasured task completion',()=>{
 const trace=crypto.randomUUID(),r=aggregateTraces([{traceId:trace,stage:'model_initial',outcome:'succeeded',costUsd:0,promptTokens:10},{traceId:trace,stage:'model_final',outcome:'failed',costUsd:null},{traceId:trace,stage:'request',outcome:'failed',durationMs:123}])
 assert.equal(r.costUsd.knownTotal,0);assert.equal(r.costUsd.unknown,1);assert.equal(r.requestSuccessRate,0);assert.equal(r.taskCompletionRate,null)
})
