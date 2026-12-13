import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {receipt,generationReceipt,reconcileBatch,budgetDecision,backoff} from '../supabase/functions/migo-billing/core.mjs'
import {createHandler} from '../supabase/functions/migo-agent/server.mjs'
import {createBillingHandler} from '../supabase/functions/migo-billing/server.mjs'
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',model='fixture/mineral:free'
test('billing core keeps unknown distinct from zero and rejects foreign receipts',()=>{
 assert.equal(receipt({}).costUsd,null);assert.equal(receipt({usage:{cost:0}}).costUsd,0)
 assert.equal(receipt({usage:{cost:-1}}).costUsd,null);assert.equal(receipt({usage:{cost:'0'}}).costUsd,null)
 assert.throws(()=>generationReceipt({data:{id:'gen-valid123',model:'foreign',total_cost:0}},{generation_id:'gen-valid123',model}))
 assert.equal(generationReceipt({data:{id:'gen-valid123',model,total_cost:0}},{generation_id:'gen-valid123',model}).costUsd,0)
 assert.throws(()=>generationReceipt({data:{id:'gen-valid123',model}},{generation_id:'gen-valid123',model}))
})
test('budget policy denies paid use, unknown exposure and each configured scope',()=>{
 const policy={paid_enabled:true,request_cap:1,user_daily_cap:2,site_daily_cap:3}
 assert.equal(budgetDecision({paid:true}).reason,'PAID_CALLS_DISABLED')
 assert.equal(budgetDecision({paid:true,policy}).reason,'BUDGET_UNCERTAIN')
 const args={paid:true,policy,estimate:0.5,userUsed:0,siteUsed:0,unconfirmedHold:0}
 assert.equal(budgetDecision(args).allowed,true)
 assert.equal(budgetDecision({...args,estimate:1.1}).reason,'REQUEST_BUDGET')
 assert.equal(budgetDecision({...args,userUsed:2}).reason,'USER_BUDGET')
 assert.equal(budgetDecision({...args,siteUsed:3}).reason,'SITE_BUDGET')
 assert.equal(budgetDecision({...args,unconfirmedHold:null}).reason,'BUDGET_UNCERTAIN')
 assert.equal(budgetDecision({paid:false}).allowed,true)
 assert.equal(backoff(8,999999),86400)
})
test('reconciler is paused without any calls and only GETs exact generation metadata',async()=>{
 let calls=0;assert.deepEqual(await reconcileBatch({enabled:false,fetcher:()=>{calls++}}),{paused:true,queried:0});assert.equal(calls,0)
 const settled=[];const job={id:crypto.randomUUID(),lease:crypto.randomUUID(),generation_id:'gen-valid123',model,attempts:1}
 const result=await reconcileBatch({enabled:true,key:'fixture',nonce:'fixture',rpc:async(a,p)=>a==='claim'?[job]:settled.push(p),fetcher:async(u,i)=>{calls++;assert.equal(i.method,'GET');assert.equal(u,'https://openrouter.ai/api/v1/generation?id=gen-valid123');return Response.json({data:{id:job.generation_id,model,total_cost:0,tokens_prompt:10,tokens_completion:2}})}})
 assert.equal(result.queried,1);assert.equal(settled[0].costUsd,0)
})
test('reconciler does not invent IDs, retry inference, clear missing costs or bypass auth failures',async()=>{
 for(const mode of ['missing','404','403','429','mismatch','unknown']){
  const settled=[];let queries=0;const jobs=[{id:crypto.randomUUID(),lease:crypto.randomUUID(),generation_id:mode==='missing'?null:'gen-valid123',model,attempts:1}]
  await reconcileBatch({enabled:true,key:'fixture',nonce:'n',rpc:async(a,p)=>a==='claim'?jobs:settled.push(p),fetcher:async()=>{queries++;return ['404','403','429'].includes(mode)?new Response('',{status:Number(mode)}):Response.json({data:{id:mode==='mismatch'?'gen-foreign123':'gen-valid123',model,...(mode==='unknown'?{}:{total_cost:0})}})}})
  assert.equal(queries,mode==='missing'?0:1);assert.equal(settled[0].costUsd,undefined);assert.ok(settled[0].error)
 }
})
test('billing SQL permission, ledger, anomaly and retry integration',async t=>{
 const db=new PGlite();const scalar=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0]
 const role=async(name,user,fn)=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);await db.exec('set role '+name);try{return await fn()}finally{await db.exec('reset role')}}
 const bill=(action,p)=>role('service_role',null,()=>scalar('select public.migo_billing_service($1,$2)',[action,p]))
 const admin=(user,action,p)=>role('authenticated',user,()=>scalar('select public.migo_billing_admin($1,$2)',[action,p]))
 const reserve=()=>({requestId:crypto.randomUUID(),userId:owner,model,kind:'text',hash:'a'.repeat(64)})
 const start=p=>bill('start',{requestId:p.requestId,userId:owner,round:1,model,stage:'model_initial',traceId:crypto.randomUUID()})
 let historical
 try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;create schema auth;grant usage on schema auth to authenticated;create function auth.uid()returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.jwt()returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant execute on function auth.uid(),auth.jwt()to authenticated;create function public.is_atlas_admin()returns boolean language sql as $$select auth.uid()='11111111-1111-4111-8111-111111111111'::uuid$$;")
 await db.exec(fs.readFileSync(new URL('../supabase/review/agent-quota.sql',import.meta.url),'utf8'))
 historical=crypto.randomUUID();await db.query("insert into atlas_ai.requests(id,user_id,request_hash,model,kind,status,provider_calls)values($1,$2,$3,$4,'text','uncertain',2)",[historical,owner,'b'.repeat(64),model])
 await db.query("update atlas_ai.requests set created_at='2026-12-02T08:31:29Z',day='2026-12-02'where id=$1",[historical])
 const original=await scalar('select to_jsonb(x)from atlas_ai.requests x where id=$1',[historical])
 await db.exec(fs.readFileSync(new URL('../supabase/review/billing.sql',import.meta.url),'utf8'))
 await db.query('update atlas_ai.configuration set enabled=true,allowed_users=$1,allowed_models=$2',[[owner],[model]])
 await t.test('legacy record preserved with no inferred zero or fake generation',async()=>{
  assert.deepEqual(await scalar('select to_jsonb(x)from atlas_ai.requests x where id=$1',[historical]),original)
  const r=(await db.query('select * from atlas_billing.calls where request_id=$1',[historical])).rows[0]
  assert.equal(r.round,0);assert.equal(r.actual_cost,null);assert.equal(r.generation_id,null);assert.equal(r.billing_status,'needs_attention')
  assert.equal(await scalar('select paid_enabled from atlas_billing.policy'),false)
 })
 await t.test('ordinary and anonymous roles cannot read private tables, run service ops or edit budgets',async()=>{
  for(const name of ['anon','authenticated']){
   await role(name,other,()=>assert.rejects(db.exec('select * from atlas_billing.calls')))
   await role(name,other,()=>assert.rejects(scalar("select public.migo_billing_service('health','{}')")))
  }
  await assert.rejects(admin(other,'list',{from:'2026-12-01',to:'2026-12-31'}),/ADMIN_REQUIRED/)
  await assert.rejects(admin(other,'policy',{version:1,request_cap:0,user_daily_cap:0,site_daily_cap:0}),/ADMIN_REQUIRED/)
  await db.query("select set_config('request.jwt.claims',$1,false)",['{"is_anonymous":true}'])
  await assert.rejects(admin(owner,'list',{from:'2026-12-01',to:'2026-12-31'}),/AUTH_REQUIRED/)
  await db.query("select set_config('request.jwt.claims','{}',false)")
 })
 await t.test('administrator can version budgets but cannot enable paid or bypass ranges',async()=>{
  assert.equal((await admin(owner,'policy',{version:1,request_cap:0.1,user_daily_cap:0.5,site_daily_cap:1})).saved,true)
  await assert.rejects(admin(owner,'policy',{version:1,request_cap:0,user_daily_cap:0,site_daily_cap:0}),/POLICY_CONFLICT/)
  await assert.rejects(admin(owner,'policy',{version:2,request_cap:0,user_daily_cap:0,site_daily_cap:0,paid_enabled:true}),/INVALID_INPUT/)
  assert.equal(await scalar('select paid_enabled from atlas_billing.policy'),false)
 })
 await t.test('free reservation is not globally blocked by one old unknown bill; paid denied',async()=>{
  const p=reserve();assert.equal((await bill('reserve',p)).duplicate,false)
  assert.equal((await bill('reserve',p)).duplicate,true)
  await assert.rejects(bill('reserve',{...p,requestId:crypto.randomUUID(),userId:other}),/NOT_ALLOWED/)
  await assert.rejects(bill('reserve',{...p,requestId:crypto.randomUUID(),model:'fixture/paid'}),/NOT_ALLOWED/)
  await db.query("update atlas_ai.requests set created_at=clock_timestamp()-interval '1 minute'where id=$1",[p.requestId])
  const c=await start(p);await bill('receipt',{id:c.id,status:'failed',generationId:'gen-valid123',costUsd:null,httpStatus:502,durationMs:21,errorCode:'UPSTREAM_UNAVAILABLE'})
  await bill('finish',{requestId:p.requestId,userId:owner,outcome:'failed',durationMs:30})
  assert.equal(await scalar('select enabled from atlas_ai.configuration'),true)
  assert.equal(await scalar('select actual_cost_usd from atlas_ai.requests where id=$1',[p.requestId]),null)
 })
 await t.test('one-time nonce, lease, retries and metadata settlement retain the old ledger',async()=>{
  await db.exec("update atlas_billing.policy set reconciliation_enabled=true,nonce_hash=encode(sha256(convert_to(repeat('a',64),'UTF8')),'hex'),nonce_until=clock_timestamp()+interval '1 minute';update atlas_billing.calls set next_attempt=clock_timestamp()-interval '1 minute'")
  await assert.rejects(bill('claim',{nonce:'wrong'}),/INVALID_NONCE/)
  const jobs=await bill('claim',{nonce:'a'.repeat(64)});assert.equal(jobs.length,1)
  await assert.rejects(bill('claim',{nonce:'a'.repeat(64)}),/INVALID_NONCE/)
  await assert.rejects(bill('settle',{id:jobs[0].id,lease:crypto.randomUUID(),costUsd:0}),/INVALID_NONCE/)
  await bill('settle',{id:jobs[0].id,lease:jobs[0].lease,generationId:'gen-valid123',costUsd:0,promptTokens:20,completionTokens:4})
  assert.equal(await scalar('select billing_status from atlas_billing.calls where id=$1',[jobs[0].id]),'confirmed')
  assert.deepEqual(await scalar('select to_jsonb(x)from atlas_ai.requests x where id=$1',[historical]),original)
 })
 await t.test('unexpected free-route cost freezes only the affected route and alerts; cap precision retained',async()=>{
  await db.exec("update atlas_ai.requests set created_at=clock_timestamp()-interval '1 hour'where status='uncertain'")
  const p=reserve();await bill('reserve',p);const c=await start(p)
  await bill('receipt',{id:c.id,status:'failed',generationId:'gen-tinycost',costUsd:0.00000000001,httpStatus:200,durationMs:1,errorCode:'COST_ANOMALY'})
  assert.equal(Number(await scalar('select observed_cost from atlas_billing.calls where id=$1',[c.id])),0.00000000001)
  await assert.rejects(bill('reserve',reserve()),/COST_ANOMALY/)
  assert.ok(Number(await scalar("select count(*)from atlas_billing.alerts where kind='UNEXPECTED_CHARGE'"))>0)
  assert.equal(await scalar('select enabled from atlas_ai.configuration'),true)
 })
 await t.test('admin aggregates unknown costs, distinguishes real rounds from legacy and hides user IDs',async()=>{
  const data=await admin(owner,'list',{from:'2026-01-01',to:'2026-01-01'})
  assert.equal(data.stats.actualCostKnown,null);assert.equal(data.stats.taskCompletionRate,null)
  await assert.rejects(admin(owner,'list',{from:'2026-01-01',to:'2026-12-31'}),/INVALID_INPUT/)
  const now=new Date().toISOString().slice(0,10);const all=await admin(owner,'list',{from:now,to:now})
  assert.ok(all.stats.unknownCostRows>0);assert.equal(all.policy.nonce_hash,undefined)
  assert.equal(all.calls[0].user_id,undefined);assert.ok(all.stats.providerCalls>=2)
 })
 }finally{await db.close()}
})
test('billing proxy is paused by default and never exposes worker/admin without authentication',async()=>{
 let queries=0;const handler=createBillingHandler({env:{SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_ANON_KEY:'public',SUPABASE_SERVICE_ROLE_KEY:'private'},fetcher:async()=>{queries++;throw Error('unexpected')}})
 const req=(action,body,origin='https://mineralgo.github.io')=>handler(new Request('https://fixture.supabase.co/functions/v1/migo-billing/'+action,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}))
 assert.equal((await(await req('tick',{nonce:'a'.repeat(64)})).json()).paused,true)
 assert.equal((await req('list',{})).status,401);assert.equal((await req('list',{},'https://evil.invalid')).status,403)
 assert.equal(queries,0)
})

test('actual Agent billing hook writes before inference, records both rounds and final outcome',async()=>{
 const {fixture,input}=await import('./helpers/p0-fixture.mjs')
 const f=fixture({env:{MIGO_BILLING_ENABLED:'true'},messages:[{tool_calls:[{id:'call_a',type:'function',function:{name:'search_minerals',arguments:'{"query":"巴西紫水晶"}'}}]},{content:JSON.stringify({text:'已检索图鉴',recordIds:['brazilian_amethyst'],actions:[],observations:[],candidates:[]})}]})
 assert.equal((await f.request()).status,200)
 const events=f.calls.filter(c=>c.url.endsWith('/migo_billing_service')).map(c=>c.body)
 assert.deepEqual(events.map(p=>p.p_action),['reserve','start','receipt','start','receipt','finish'])
 assert.equal(events[2].p.costUsd,0);assert.equal(events[5].p.outcome,'succeeded')
 const firstStart=f.calls.findIndex(c=>c.body?.p_action==='start'),firstModel=f.calls.findIndex(c=>c.url.endsWith('/chat/completions'))
 assert.ok(firstStart<firstModel)
})
test('billing hook fails closed before provider on ledger outage and retains unknown on timeout',async()=>{
 const {fixture}=await import('./helpers/p0-fixture.mjs')
 const broken=fixture({env:{MIGO_BILLING_ENABLED:'true'},billingFailure:'start'})
 assert.notEqual((await broken.request()).status,200);assert.equal(broken.calls.filter(c=>c.url.endsWith('/chat/completions')).length,0)
 const timeout=fixture({env:{MIGO_BILLING_ENABLED:'true'},networkFailure:1})
 assert.notEqual((await timeout.request()).status,200)
 const row=timeout.calls.find(c=>c.body?.p_action==='receipt').body.p
 assert.equal(row.costUsd,null);assert.equal(row.status,'unknown');assert.equal(row.generationId,null)
 assert.equal(timeout.calls.filter(c=>c.url.endsWith('/migo_finish')).length,0)
})
test('scheduler SQL installs on isolated network stub and performs no HTTP while paused',async()=>{
 const db=new PGlite()
 try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;create schema auth;create function auth.uid()returns uuid language sql as $$select null::uuid$$;create function auth.jwt()returns jsonb language sql as $$select '{}'::jsonb$$;create function public.is_atlas_admin()returns boolean language sql as $$select false$$;")
 await db.exec(fs.readFileSync(new URL('../supabase/review/agent-quota.sql',import.meta.url),'utf8'))
 await db.exec(fs.readFileSync(new URL('../supabase/review/billing.sql',import.meta.url),'utf8'))
 await db.exec("create schema net;create table net.sent(body jsonb);create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)returns bigint language plpgsql as $$begin insert into net.sent values(body);return 1;end$$;create schema cron;create function cron.schedule(text,text,text)returns bigint language sql as $$select 1::bigint$$;")
 const sql=fs.readFileSync(new URL('../supabase/review/billing-scheduler.sql',import.meta.url),'utf8').replace(/^create extension.*;\r?$/gm,'')
 await db.exec(sql)
 assert.equal((await db.query('select public.migo_billing_tick()as result')).rows[0].result,null)
 assert.equal((await db.query('select count(*)as count from net.sent')).rows[0].count,0)
 await db.query("insert into atlas_billing.calls(request_id,user_id,round,model,generation_id,status,next_attempt)values($1,$2,1,$3,'gen-valid123','succeeded',clock_timestamp()-interval '1 hour')",[crypto.randomUUID(),owner,model])
 await db.exec('update atlas_billing.policy set reconciliation_enabled=true')
 assert.equal((await db.query('select public.migo_billing_tick()as result')).rows[0].result,1)
 const body=(await db.query('select body from net.sent')).rows[0].body
 assert.match(body.nonce,/^[a-f0-9]{64}$/);assert.deepEqual(Object.keys(body),['nonce'])
 await db.query('select public.migo_billing_tick()')
 assert.equal((await db.query('select count(*)as count from net.sent')).rows[0].count,1)
 }finally{await db.close()}
})
