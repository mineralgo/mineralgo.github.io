import {test} from 'node:test'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {supportFixture,owner,member,records,tokens} from './helpers/support-fixture.mjs'
import {cleanReport} from '../src/diagnostics/schema.mjs'
import {runDiagnostics} from '../src/diagnostics/client.mjs'
import {diagnosticSummary} from '../src/diagnostics/evidence.mjs'
test('support proxy -> isolated SQL -> administrator feedback loop and real read-only evidence',async t=>{
 const f=await supportFixture(),admin=f.client('owner'),user=f.client('member')
 try{
 const request=await f.seed(),id=crypto.randomUUID(),body={id,report:cleanReport({traceId:request.trace,requestId:request.id,errorCode:'INVALID_MODEL_RESPONSE',stage:'reply_validation'}),note:'',confirmed:true,identity:owner}
 await t.test('authenticated diagnosis reads policy, own request, public API and RLS catalog without inference or reservation',async()=>{
  const before=await f.scalar('select count(*)from atlas_ai.requests'),d=await admin.diagnose({requestId:request.id})
  for(const name of ['backend','auth','model','api','quota','retrieval','feedback'])assert.equal(d.checks.find(c=>c.name===name).status,'pass',name)
  assert.equal(d.checks.find(c=>c.name==='response').status,'fail')
  assert.equal(d.checks.find(c=>c.name==='tools').reason,'NO_TOOL_EVIDENCE')
  assert.equal(await f.scalar('select count(*)from atlas_ai.requests'),before);assert.equal(f.inferenceCalls(),0)
 })
 await t.test('reviewed enable SQL changes only the new feedback switch and guards the free policy',async()=>{
  const sql=fs.readFileSync(new URL('../supabase/review/enable-support-20261216.sql',import.meta.url),'utf8')
  const before=await f.scalar('select row_to_json(c)::text from atlas_ai.configuration c')
  await f.db.exec('update atlas_support.settings set enabled=false');await f.db.exec(sql)
  assert.equal(await f.scalar('select enabled from atlas_support.settings'),true)
  assert.equal(await f.scalar('select row_to_json(c)::text from atlas_ai.configuration c'),before)
  await f.db.exec('update atlas_support.settings set enabled=false;update atlas_ai.configuration set user_daily_limit=6')
  await assert.rejects(f.db.exec(sql),/FREE_ONLY_POLICY_CHANGED/);await f.db.exec('rollback')
  assert.equal(await f.scalar('select enabled from atlas_support.settings'),false)
  await f.db.exec('update atlas_ai.configuration set user_daily_limit=5');await f.db.exec(sql)
 })
 await t.test('feedback can be sent with no note and returns a matching saved receipt',async()=>{
  const ack=await admin.submit(body);assert.equal(ack.id,id);assert.equal(ack.saved,true)
  const list=await admin.list({from:new Date().toISOString().slice(0,10),to:new Date().toISOString().slice(0,10)},owner)
  assert.equal(list.feedback.length,1);assert.equal(list.feedback[0].report.requestId,request.id);assert.equal(list.feedback[0].note,'')
 })
 await t.test('lost response after commit is retried idempotently with the same ID',async()=>{
  const attempt={...body,id:crypto.randomUUID(),note:'public fixture note'};f.faults.lostAck=true
  await assert.rejects(admin.submit(attempt));const ack=await admin.submit(attempt);assert.equal(ack.duplicate,true)
  assert.equal(await f.scalar('select count(*)from atlas_support.feedback where id=$1',[attempt.id]),1)
 })
 await t.test('ordinary user can report but cannot read admin data or impersonate another actor',async()=>{
  const own={...body,id:crypto.randomUUID(),identity:member};await user.submit(own)
  await assert.rejects(user.list({from:new Date().toISOString().slice(0,10),to:new Date().toISOString().slice(0,10)},member),/ADMIN_REQUIRED/)
  await assert.rejects(f.rpc('migo_support',{p_actor:owner,p_action:'feedback',p_data:own},'Bearer '+tokens.member))
  await f.as('authenticated',member,()=>assert.rejects(f.scalar('select public.migo_support_snapshot($1,null)',[owner])))
  await f.as('authenticated',member,()=>assert.rejects(f.scalar('select count(*)from atlas_support.feedback')))
 })
 await t.test('foreign request IDs never produce response/tool evidence for the caller',async()=>{
  f.advance(16000);const other=await user.diagnose({requestId:request.id})
  assert.equal(other.checks.find(c=>c.name==='response').reason,'NO_REQUEST_EVIDENCE')
  assert.equal(other.checks.find(c=>c.name==='quota').reason,'USER_NOT_ALLOWED')
 })
 await t.test('administrator triages actual stored feedback and records regression work',async()=>{
  await admin.update({id,status:'resolved',badcase:true,cause:'protocol',resolution:'isolated fix fixture',regression:'passed this integration'},owner)
  assert.equal(await f.scalar('select badcase from atlas_support.feedback where id=$1',[id]),true)
  assert.equal(await f.scalar('select regression from atlas_support.feedback where id=$1',[id]),'passed this integration')
 })
 await t.test('trusted tool evidence is distinct from a local self-check',async()=>{
  await f.rpc('migo_diagnostic_write',{p_user_id:owner,p_trace_id:request.trace,p_records:[{traceId:request.trace,requestId:request.id,sequence:0,stage:'tool_execution',outcome:'succeeded',errorCode:'NONE',productVersion:'fixture-v2'}]},null,true)
  f.advance(16000);const d=await admin.diagnose({requestId:request.id})
  assert.equal(d.checks.find(c=>c.name==='tools').reason,'TOOL_EXECUTED')
 })
 await t.test('allowance exhaustion, model closure and public API failure have scoped reasons',async()=>{
  for(let i=0;i<4;i++)await f.seed()
  f.advance(61000);await f.db.exec('update atlas_ai.configuration set enabled=false');f.faults.publicApi=true
  const d=await admin.diagnose({requestId:request.id})
  assert.equal(d.checks.find(c=>c.name==='quota').reason,'ALLOWANCE_EXHAUSTED')
  assert.equal(d.checks.find(c=>c.name==='model').reason,'MODEL_DISABLED')
  assert.equal(d.checks.find(c=>c.name==='api').source,'request_record')
  assert.equal(await f.scalar('select paid_enabled from atlas_billing.policy'),false)
 })
 await t.test('disabled feedback collection preserves administrator reads and existing data',async()=>{
  await f.db.exec('update atlas_support.settings set enabled=false')
  assert.equal((await admin.status(owner)).enabled,false)
  await assert.rejects(admin.submit({...body,id:crypto.randomUUID()}),/SUPPORT_DISABLED/)
  assert.ok((await admin.list({from:new Date().toISOString().slice(0,10),to:new Date().toISOString().slice(0,10)},owner)).feedback.length>=3)
  assert.equal(await f.scalar('select count(*)from public.minerals'),records.length);assert.equal(await f.scalar('select count(*)from public.favorites'),1)
  assert.equal(await f.scalar('select actual_cost_usd from atlas_ai.requests where id=$1',[request.id]),null)
 })
 }finally{await f.close()}
})
test('diagnostic evidence keeps unverified connectivity separate, and missing backend has a reason',async()=>{
 const d=await runDiagnostics({records,session:'present',health:async()=>({httpStatus:200,service:'ok',modelPath:'ready_unverified',quotaState:'available'})})
 assert.equal(d.checks.find(c=>c.name==='model').reason,'CONFIG_READY_NO_INFERENCE')
 assert.equal(d.checks.find(c=>c.name==='api').status,'unknown')
 assert.equal(d.checks.find(c=>c.name==='localTools').status,'pass');assert.equal(d.checks.find(c=>c.name==='tools').status,'unknown')
 const offline=await runDiagnostics({records,online:false});assert.equal(offline.checks.find(c=>c.name==='network').reason,'BROWSER_OFFLINE')
 const failed=await runDiagnostics({records,health:async()=>({unavailable:true})});assert.equal(failed.checks.find(c=>c.name==='backend').reason,'FETCH_FAILED')
 assert.equal(failed.checks.find(c=>c.name==='network').status,'unknown')
 const quota=cleanReport({checks:[{name:'quota',status:'fail',reason:'ALLOWANCE_EXHAUSTED'}]})
 assert.match(diagnosticSummary(quota),/次数用完/);assert.match(diagnosticSummary(quota,true),/allowance/)
})
