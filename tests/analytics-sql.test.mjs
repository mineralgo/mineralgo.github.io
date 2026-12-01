import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
test('analytics SQL isolation, permissions, deduplication, limits and non-destructive rollback',async t=>{
 const db=new PGlite(),user='11111111-1111-4111-8111-111111111111',id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',hash='a'.repeat(64)
 const sql=await fs.readFile(new URL('../supabase/review/analytics.sql',import.meta.url),'utf8'),rollback=await fs.readFile(new URL('../supabase/review/disable-analytics.sql',import.meta.url),'utf8')
 const scalar=async(q,args=[])=>Object.values((await db.query(q,args)).rows[0])[0]
 const asService=async fn=>{await db.exec('set role service_role');try{return await fn()}finally{await db.exec('reset role')}}
 const batch=JSON.stringify([{id,name:'page_view',props:{}}]),utm=JSON.stringify({source:'direct',medium:'',campaign:''})
 const ingest=(events=batch,uid=user)=>asService(()=>scalar('select public.analytics_ingest($1,$2,$3,$4,$5,false,$6)',[hash,hash,uid,events,utm,hash]))
 async function denied(fn){await assert.rejects(fn)}
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   grant usage on schema public to anon,authenticated,service_role;
   alter default privileges in schema public grant execute on functions to anon,authenticated;
   create schema auth;grant usage on schema auth to service_role;create table auth.users(id uuid primary key,created_at timestamptz);
   insert into auth.users values('${user}',clock_timestamp());grant usage on schema auth to authenticated;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function public.is_atlas_admin() returns boolean language sql stable security definer set search_path='' as $$select auth.uid()='11111111-1111-4111-8111-111111111111'::uuid$$;
   create schema atlas_private;create table atlas_private.administrators(user_id uuid primary key,email text);insert into atlas_private.administrators values('${user}','fixture@example.invalid');
   create table public.minerals(id text,story text);insert into public.minerals values('existing','保留矿物与神话');
   create table public.favorites(user_id uuid,mineral_id text);insert into public.favorites values('${user}','existing');
   create schema atlas_ai;grant usage on schema atlas_ai to service_role;
   create table atlas_ai.requests(id uuid,user_id uuid,created_at timestamptz,status text,prompt_tokens integer,completion_tokens integer,actual_cost_usd numeric,latency_ms integer,provider_calls integer);
   insert into atlas_ai.requests values('${id}','${user}',clock_timestamp(),'succeeded',100,50,0,20,1);grant select on atlas_ai.requests to service_role;`)
  const business=()=>scalar("select jsonb_build_object('minerals',(select jsonb_agg(to_jsonb(m)) from public.minerals m),'users',(select jsonb_agg(to_jsonb(u)) from auth.users u),'favorites',(select jsonb_agg(to_jsonb(f)) from public.favorites f),'ai',(select jsonb_agg(to_jsonb(a)) from atlas_ai.requests a),'admins',(select jsonb_agg(to_jsonb(a)) from atlas_private.administrators a))")
  const before=await business()
  await t.test('additive review SQL preserves all existing data and starts disabled',async()=>{await db.exec(sql);assert.equal(await scalar('select enabled from atlas_analytics.settings'),false);assert.deepEqual(await business(),before);await denied(()=>ingest())})
  await t.test('all five tables use FORCE RLS; ordinary users cannot read, write or execute private RPCs',async()=>{
   assert.equal(await scalar("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='atlas_analytics' and c.relkind='r' and c.relrowsecurity and c.relforcerowsecurity"),5)
   for(const role of ['anon','authenticated']){await db.exec('set role '+role);try{for(const q of ['select * from atlas_analytics.events','update atlas_analytics.settings set enabled=true',"select public.analytics_snapshot(current_date,current_date)",'select public.analytics_prune()','select public.analytics_accounts(current_date)',`select public.analytics_set_exclusion('${user}',false)`])await denied(()=>db.exec(q))}finally{await db.exec('reset role')}}
   assert.equal(await scalar("select bool_or(prosecdef) from pg_proc where proname like 'analytics_%'"),false)
  })
  await t.test('duplicate event IDs cannot double count or overwrite another identity',async()=>{await db.exec('update atlas_analytics.settings set enabled=true');assert.equal(await ingest(),1);assert.equal(await ingest(),0);assert.equal(await ingest(batch,null),0);assert.equal(await scalar('select count(*) from atlas_analytics.events'),1);assert.equal(await scalar('select user_id from atlas_analytics.events'),user)})
  await t.test('test exclusions are copied without granting administrator privileges',async()=>{assert.equal(await scalar('select count(*) from atlas_analytics.excluded_users'),1);assert.equal(await scalar('select is_test from atlas_analytics.events'),true);await asService(()=>scalar('select public.analytics_set_exclusion($1,false)',[user]));assert.equal(await scalar('select count(*) from atlas_private.administrators'),1);await asService(()=>scalar('select public.analytics_set_exclusion($1,true)',[user]))})
  await t.test('minute limit rejects atomically without inserting or incrementing a rejected batch',async()=>{await db.exec('update atlas_analytics.rate_buckets set count=120');await denied(()=>ingest());assert.equal(await scalar('select count from atlas_analytics.rate_buckets'),120);assert.equal(await scalar('select count(*) from atlas_analytics.events'),1);await db.exec('update atlas_analytics.rate_buckets set count=0')})
  await t.test('daily cap prevents excess accepted events',async()=>{await db.exec('update atlas_analytics.settings set daily_limit=100');await db.exec("insert into atlas_analytics.events(id,visitor_key,session_key,user_id,name,props,utm) select gen_random_uuid(),repeat('b',64),repeat('b',64),null,'page_view','{}','{}' from generate_series(1,99)");assert.equal(await ingest(),0);await denied(()=>ingest(batch.replace(id,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')));assert.equal(await scalar('select count(*) from atlas_analytics.events'),100)})
  await t.test('server spans require a real owned AI request and do not change inference accounting',async()=>{
   assert.equal(await asService(()=>scalar('select public.analytics_agent_span($1,$2,$3,$4,$5,$6,$7)',[id,user,'tool','search_minerals','empty',null,1])),true)
   assert.equal(await asService(()=>scalar('select public.analytics_agent_span($1,$2,$3,$4,$5,$6,$7)',[id,'22222222-2222-4222-8222-222222222222','error',null,'failed','OTHER',1])),false)
   assert.deepEqual(await business(),before)
  })
  await t.test('snapshot reads existing usage and account creation without emails or private raw content',async()=>{const s=await asService(()=>scalar('select public.analytics_snapshot(current_date,current_date)'));assert.equal(s.ai.length,1);assert.equal(s.registrations.length,0);assert.equal(s.spans.length,1);await denied(()=>asService(()=>scalar("select public.analytics_snapshot(current_date-100,current_date)")))})
  await t.test('narrow Auth helper denies ordinary identities, permits real admin and grants no broad Auth access',async()=>{
   assert.equal(await scalar("select has_table_privilege('service_role','auth.users','SELECT')"),false)
   await db.exec("set role authenticated;select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false)")
   try{await denied(()=>scalar('select public.analytics_accounts(current_date)'))}finally{await db.exec('reset role')}
   await db.exec("set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false)")
   try{const accounts=await scalar('select public.analytics_accounts(current_date)');assert.equal(accounts.length,1);assert.equal(accounts[0].email,undefined);assert.equal(accounts[0].id,user)}finally{await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)")}
  })
  await t.test('retention cleanup deletes only expired new analytics records',async()=>{await db.exec("update atlas_analytics.events set received_at=clock_timestamp()-interval '100 days'");await asService(()=>scalar('select public.analytics_prune()'));assert.equal(await scalar('select count(*) from atlas_analytics.events'),0);assert.deepEqual(await business(),before)})
  await t.test('safe rollback disables collection, retains telemetry and preserves business data',async()=>{const spans=await scalar('select count(*) from atlas_analytics.agent_spans');await db.exec(rollback);assert.equal(await scalar('select enabled from atlas_analytics.settings'),false);await denied(()=>ingest());assert.equal(await scalar('select count(*) from atlas_analytics.agent_spans'),spans);assert.deepEqual(await business(),before)})
 }finally{await db.close()}
})
