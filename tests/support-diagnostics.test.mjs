import test from 'node:test'
import assert from 'node:assert/strict'
import {createSupportDiagnostics} from '../supabase/functions/migo-support/diagnose.mjs'
import {createSupportClient,runDiagnostics} from '../src/diagnostics/client.mjs'
import {cleanReport} from '../src/diagnostics/schema.mjs'
const model='fixture/mineral:free',user={id:'11111111-1111-4111-8111-111111111111'}
function probe(options={}){
 let requests=0,rpcs=0;const env={SUPABASE_URL:'https://fixture.supabase.co',PUBLIC_KEY:'public',OPENROUTER_API_KEY:options.noKey?'':'private-not-used',MIGO_TEXT_MODEL:model,MIGO_ENABLED:options.runtimeDisabled?'false':'true'}
 const snapshot={enabled:true,freeOnly:true,dailyBudgetUsd:0,paidEnabled:false,allowedModels:[model],userAllowed:true,userExhausted:false,siteExhausted:false,supportEnabled:true,...options.snapshot}
 const run=createSupportDiagnostics({env,rpc:async()=>{rpcs++;if(options.noSnapshot)throw Error('private failure');return snapshot},fetcher:async(url,init)=>{
  requests++;assert.ok(!url.includes('/chat/completions'));assert.ok(!url.includes('private-not-used'))
  if(url.includes('openrouter')){assert.equal(init.headers?.Authorization,undefined);if(options.apiFails)throw Error('private network');return Response.json({data:options.missing?[]:[{id:model,pricing:{prompt:'0',completion:'0'},supported_parameters:['tools','tool_choice','structured_outputs']}]})}
  return Response.json([{id:'catalog-record'}])
 }})
 return {run:kind=>run({user,token:'Bearer fixture',kind}),requests:()=>requests,rpcs:()=>rpcs}
}
test('public API reachability is not credential or inference success',async()=>{
 const f=probe(),r=await f.run();assert.equal(r.inferencePerformed,false)
 assert.equal(r.checks.find(c=>c.name==='api').reason,'PUBLIC_API_REACHABLE_AUTH_UNTESTED')
 assert.equal(r.checks.find(c=>c.name==='response').reason,'NO_REQUEST_EVIDENCE')
})
test('missing private snapshot leaves a reason rather than invented quota',async()=>{
 const r=await probe({noSnapshot:true}).run();assert.equal(r.checks.find(c=>c.name==='backend').status,'pass')
 assert.equal(r.checks.find(c=>c.name==='quota').reason,'SNAPSHOT_UNAVAILABLE');assert.equal(r.quota,null)
})
test('model absence and missing key are distinct and do not invoke a paid model',async()=>{
 assert.equal((await probe({missing:true}).run()).checks.find(c=>c.name==='model').reason,'MODEL_NOT_LISTED')
 assert.equal((await probe({noKey:true}).run()).checks.find(c=>c.name==='model').reason,'KEY_NOT_CONFIGURED')
})
test('recent authenticated upstream error takes precedence over a healthy public catalog',async()=>{
 const r=await probe({snapshot:{request:{status:'failed',at:new Date().toISOString(),upstreamAt:new Date().toISOString(),upstreamStatus:401}}}).run()
 const api=r.checks.find(c=>c.name==='api');assert.equal(api.status,'fail');assert.equal(api.source,'request_record')
})
test('unreachable public API has unknown availability, not a fake model pass',async()=>{
 const r=await probe({apiFails:true}).run();assert.equal(r.checks.find(c=>c.name==='api').reason,'PUBLIC_API_UNREACHABLE')
 assert.equal(r.checks.find(c=>c.name==='model').status,'unknown')
})
test('same-request diagnosis reuses recent timestamped evidence without repeated probes',async()=>{
 const f=probe(),first=await f.run(),count=f.requests(),again=await f.run();assert.equal(again.cached,true)
 assert.equal(again.checkedAt,first.checkedAt);assert.equal(f.requests(),count);assert.equal(f.rpcs(),1)
})
test('a malformed saved receipt cannot be presented as successful feedback',async()=>{
 const id=crypto.randomUUID();let calls=0
 const c=createSupportClient({enabled:true,endpoint:'https://fixture',getSession:async()=>({data:{session:{user:{id:user.id},access_token:'fixture'}}}),fetcher:async()=>{calls++;return Response.json({saved:true,id:crypto.randomUUID()})}})
 await assert.rejects(c.submit({id,report:cleanReport({}),confirmed:true,identity:user.id}),/INVALID_RECEIPT/);assert.equal(calls,1)
})
test('report sanitizer drops nested private diagnostic fields and preserves unknown fees',()=>{
 const r=cleanReport({costUsd:null,checks:[{name:'api',status:'unknown',reason:'sk-secret',source:'Bearer private',headers:'raw',checkedAt:'private'}]})
 assert.equal(r.costUsd,null);const text=JSON.stringify(r);assert.ok(!text.includes('private'));assert.ok(!text.includes('sk-secret'))
})
test('expired login and backend dependency failure have explicit evidence',async()=>{
 const expired=await runDiagnostics({session:'present',health:async()=>({httpStatus:401,error:'AUTH_REQUIRED'})})
 assert.equal(expired.checks.find(c=>c.name==='auth').reason,'SESSION_REJECTED')
 const down=await runDiagnostics({health:async()=>({httpStatus:503,service:'dependency_unavailable'})})
 assert.equal(down.checks.find(c=>c.name==='backend').status,'fail')
})

test('runtime model switch is checked independently of the database gate',async()=>{
 const r=await probe({runtimeDisabled:true}).run()
 assert.equal(r.checks.find(c=>c.name==='model').reason,'MODEL_DISABLED')
 assert.equal(r.checks.find(c=>c.name==='model').status,'blocked')
})

test('text diagnostic cache cannot be reused as evidence for a vision lane',async()=>{
 const f=probe();await f.run('text');const r=await f.run('vision')
 assert.notEqual(r.cached,true)
 assert.equal(r.checks.find(c=>c.name==='model').reason,'DIAGNOSTIC_RATE_LIMITED')
})