import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {cleanReport} from '../src/diagnostics/schema.mjs'
test('P0 support SQL permissions, privacy, idempotency, health and preserved billing protection',async t=>{
 const db=new PGlite(),owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',trace='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
 const scalar=async(q,args=[])=>Object.values((await db.query(q,args)).rows[0])[0]
 const role=async(name,user,fn)=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);await db.exec('set role '+name);try{return await fn()}finally{await db.exec('reset role')}}
 const support=(user,action,payload)=>role('authenticated',user,()=>scalar('select public.migo_support($1,$2,$3)',[user,action,payload]))
 const health=user=>role('service_role',null,()=>scalar('select public.migo_health_snapshot($1)',[user]))
 const feedback={id:crypto.randomUUID(),report:cleanReport({traceId:trace}),note:'safe note',confirmed:true}
 const filters={from:new Date().toISOString().slice(0,10),to:new Date().toISOString().slice(0,10)}
 try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;create schema auth;grant usage on schema auth to authenticated;create function auth.uid()returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant execute on function auth.uid()to authenticated;create function auth.jwt()returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant execute on function auth.jwt()to authenticated;create function public.is_atlas_admin()returns boolean language sql as $$select auth.uid()='11111111-1111-4111-8111-111111111111'::uuid$$;create table public.minerals(id text);insert into public.minerals values('preserve');create table public.favorites(id text);insert into public.favorites values('preserve');")
 await db.exec(fs.readFileSync(new URL('../supabase/review/agent-quota.sql',import.meta.url),'utf8'))
 await t.test('additive SQL installs with collection disabled and existing data preserved',async()=>{
  await db.exec(fs.readFileSync(new URL('../supabase/review/p0-support.sql',import.meta.url),'utf8'))
  assert.equal(await scalar('select enabled from atlas_support.settings'),false)
  assert.equal(await scalar('select count(*)from public.minerals'),1);assert.equal(await scalar('select count(*)from public.favorites'),1)
  await assert.rejects(support(other,'feedback',feedback))
 })
 await db.query('update atlas_ai.configuration set allowed_users=$1,allowed_models=$2',[[owner],['fixture/mineral:free']])
 await t.test('public and authenticated roles cannot directly access support private tables',async()=>{
  for(const name of ['anon','authenticated'])for(const sql of ['select * from atlas_support.feedback','select * from atlas_support.traces','update atlas_support.settings set enabled=true','select public.migo_health_snapshot(null)','select public.migo_diagnostic_write(null,null,null)'])await role(name,other,()=>assert.rejects(db.exec(sql)))
 })
 await db.exec('update atlas_support.settings set enabled=true')
 await t.test('confirmation and authenticated identity cannot be omitted or forged',async()=>{
  await assert.rejects(support(other,'feedback',{...feedback,confirmed:false}))
  await role('authenticated',other,()=>assert.rejects(scalar('select public.migo_support($1,$2,$3)',[owner,'feedback',feedback])))
  await role('anon',null,()=>assert.rejects(scalar('select public.migo_support($1,$2,$3)',[other,'feedback',feedback])))
 })
 await t.test('anonymous authenticated JWT cannot bypass proxy by calling RPC directly',async()=>{
  await db.query("select set_config('request.jwt.claims',$1,false)",['{"is_anonymous":true}'])
  await assert.rejects(support(other,'feedback',feedback))
  await db.query("select set_config('request.jwt.claims',$1,false)",['{}'])
 })
 await t.test('feedback retry is idempotent and a changed payload cannot overwrite it',async()=>{
  assert.equal((await support(other,'feedback',feedback)).saved,true)
  assert.equal((await support(other,'feedback',feedback)).duplicate,true)
  await assert.rejects(support(other,'feedback',{...feedback,note:'changed'}))
  assert.equal(await scalar('select count(*)from atlas_support.feedback'),1)
 })
 await t.test('ordinary users cannot read admin reports or change badcase status',async()=>{
  await assert.rejects(support(other,'admin-list',filters))
  await assert.rejects(support(other,'admin-update',{id:feedback.id,status:'resolved',badcase:true,cause:'network',resolution:'',regression:''}))
 })
 await t.test('direct RPC rejects raw credentials and nested chat hidden in report fields',async()=>{
  for(const change of [{prompt:'raw'},{stage:{prompt:'raw'}},{checks:[{name:'tools',status:'pass',cookie:'secret'}]}])await assert.rejects(support(other,'feedback',{...feedback,id:crypto.randomUUID(),report:{...feedback.report,...change}}))
  await assert.rejects(support(other,'feedback',{...feedback,id:crypto.randomUUID(),note:'Cookie: session=secret'}))
 })
 await t.test('only allowed server identity can persist diagnostic records',async()=>{
  const row={traceId:trace,sequence:0,stage:'model_final',outcome:'failed',errorCode:'UPSTREAM_UNAVAILABLE',productVersion:'0e8959f-p0',costUsd:null}
  await role('service_role',null,()=>assert.rejects(scalar('select public.migo_diagnostic_write($1,$2,$3)',[other,trace,[row]])))
  assert.equal(await role('service_role',null,()=>scalar('select public.migo_diagnostic_write($1,$2,$3)',[owner,trace,[row]])),1)
  assert.equal(await role('service_role',null,()=>scalar('select public.migo_diagnostic_write($1,$2,$3)',[owner,trace,[row]])),0)
 })
 await t.test('client cannot attach another account trace by claiming its Trace ID',async()=>{
  const report=await support(owner,'admin-list',filters);assert.equal(report.feedback[0].verifiedTraceLink,false);assert.equal(report.traces.length,1)
  assert.equal(JSON.stringify(report).includes('user_id'),false)
  assert.equal((await support(owner,'admin-list',{...filters,traceId:crypto.randomUUID()})).traces.length,0)
  assert.equal((await support(owner,'admin-list',{...filters,version:'wrong'})).feedback.length,0)
 })
 await t.test('administrator can triage a badcase and retain regression notes',async()=>{
  await support(owner,'admin-update',{id:feedback.id,status:'resolved',badcase:true,cause:'protocol',resolution:'fixed','regression':'passed local contract'})
  const report=await support(owner,'admin-list',filters);assert.equal(report.feedback[0].badcase,true);assert.equal(report.feedback[0].regression,'passed local contract')
 })
 await t.test('health snapshots are read-only and unfinished billing stays protected',async()=>{
  const before=await scalar('select count(*)from atlas_ai.requests')
  const state=await health(owner);assert.equal(state.enabled,false);assert.equal(state.freeOnly,true);assert.equal(state.dailyBudgetUsd,0)
  assert.equal(await scalar('select count(*)from atlas_ai.requests'),before)
  await db.query("insert into atlas_ai.requests(id,user_id,request_hash,model,kind,status,actual_cost_usd)values($1,$2,$3,'fixture/mineral:free','text','uncertain',null)",[crypto.randomUUID(),owner,'a'.repeat(64)])
  assert.equal((await health(owner)).reconciliationRequired,true)
  await db.exec('update atlas_ai.configuration set enabled=true')
  await role('service_role',null,()=>assert.rejects(scalar('select public.migo_reserve($1,$2,$3,$4,$5)',[crypto.randomUUID(),owner,'b'.repeat(64),'fixture/mineral:free','text'])))
  assert.equal(await scalar('select actual_cost_usd from atlas_ai.requests'),null)
  assert.equal(await scalar('select count(*)from atlas_ai.requests'),1)
 })

 await t.test('feedback daily limit applies atomically and duplicate retries do not spend it',async()=>{
  for(let i=1;i<10;i++)await support(other,'feedback',{...feedback,id:crypto.randomUUID()})
  await assert.rejects(support(other,'feedback',{...feedback,id:crypto.randomUUID()}))
  assert.equal((await support(other,'feedback',feedback)).duplicate,true)
 })
 await t.test('retention removes only expired new data and keeps unresolved billing trace',async()=>{
  const request=(await db.query('select id from atlas_ai.requests')).rows[0].id,expired=crypto.randomUUID()
  await db.query("insert into atlas_support.traces(trace_id,sequence,user_id,created_at,payload)values($1,0,$2,clock_timestamp()-interval'91 days',$3)",[expired,owner,{requestId:request}])
  await db.query("insert into atlas_support.traces(trace_id,sequence,user_id,created_at,payload)values($1,0,$2,clock_timestamp()-interval'91 days','{}')",[crypto.randomUUID(),owner])
  await db.exec("update atlas_support.feedback set created_at=clock_timestamp()-interval'91 days'")
  await role('authenticated',other,()=>assert.rejects(scalar('select public.migo_support_prune()')))
  const result=await role('service_role',null,()=>scalar('select public.migo_support_prune()'))
  assert.equal(result.feedback,10);assert.equal(result.traces,1)
  assert.equal(await scalar('select count(*)from atlas_support.traces where trace_id=$1',[expired]),1)
  assert.equal(await scalar('select actual_cost_usd from atlas_ai.requests'),null)
  assert.equal(await scalar('select count(*)from public.minerals'),1)
 })

 }finally{await db.close()}
})
