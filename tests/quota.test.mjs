import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

test('quota SQL permissions, limits, accounting and non-destructive rollback',async t=>{
  const db=new PGlite()
  const user='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222'
  const hash='a'.repeat(64),model='fixture/mineral:free'
  const sql=await fs.readFile(new URL('../supabase/review/agent-quota.sql',import.meta.url),'utf8')
  const rollback=await fs.readFile(new URL('../supabase/review/disable-agent.sql',import.meta.url),'utf8')
  const scalar=async(q,args=[])=>Object.values((await db.query(q,args)).rows[0])[0]
  const id=n=>`aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12,'0')}`
  const asRole=async(role,fn)=>{await db.exec(`set role ${role}`);try{return await fn()}finally{await db.exec('reset role')}}
  async function denied(fn,code){let error;try{await fn()}catch(e){error=e}assert.ok(error,'Expected rejection');if(code)assert.equal(error.code,code,error.message);return error}
  const reserve=(n=1,uid=user,extra={})=>asRole('service_role',()=>scalar('select public.migo_reserve($1,$2,$3,$4,$5)',[id(n),uid,extra.hash||hash,extra.model||model,extra.kind||'text']))
  const finish=(n=1,status='succeeded',cost=0,uid=user)=>asRole('service_role',()=>scalar('select public.migo_finish($1,$2,$3,100,50,$4,20,1)',[id(n),uid,status,cost]))
  const enable=()=>db.query('update atlas_ai.configuration set enabled=true,allowed_users=$1,allowed_models=$2',[ [user,other],[model] ])
  const age=()=>db.exec("update atlas_ai.requests set created_at=clock_timestamp()-interval '30 seconds'")
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      grant usage on schema public to anon,authenticated,service_role;
      alter default privileges in schema public grant execute on functions to anon,authenticated;
      create schema auth;create table auth.users(id uuid primary key,email text);
      insert into auth.users values ('${user}','existing@example.invalid');
      create table public.minerals(id text primary key,story text);insert into public.minerals values ('original','保留矿物与神话资料');
      create table public.favorites(user_id uuid,mineral_id text);insert into public.favorites values ('${user}','original');`)
    const business=()=>scalar("select jsonb_build_object('minerals',(select jsonb_agg(to_jsonb(m)) from public.minerals m),'users',(select jsonb_agg(to_jsonb(u)) from auth.users u),'favorites',(select jsonb_agg(to_jsonb(f)) from public.favorites f))")
    const before=await business()
    await t.test('review SQL creates only new objects and defaults disabled',async()=>{await db.exec(sql);assert.equal(await scalar('select enabled from atlas_ai.configuration'),false);assert.equal(await scalar('select user_daily_limit from atlas_ai.configuration'),5);await denied(()=>reserve(),'42501');assert.deepEqual(await business(),before)})
    await t.test('RLS and RPC grants reject anon and authenticated roles',async()=>{
      assert.equal(await scalar("select bool_and(relrowsecurity and relforcerowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='atlas_ai' and c.relkind='r'"),true)
      for(const role of ['anon','authenticated']){
        await asRole(role,async()=>{for(const q of ['select * from atlas_ai.requests','select * from atlas_ai.configuration','update atlas_ai.configuration set enabled=true',`select public.migo_reserve('${id(1)}','${user}','${hash}','${model}','text')`,`select public.migo_finish('${id(1)}','${user}','succeeded',0,0,0,0,0)`])await denied(()=>db.exec(q),'42501')})
      }
    })
    await t.test('no SECURITY DEFINER or user-metadata authorization',async()=>{assert.equal(await scalar("select bool_or(prosecdef) from pg_proc where proname in ('migo_reserve','migo_finish')"),false);assert.ok(!/user_metadata|create\s+or\s+replace|drop\s|delete\s+from/i.test(sql))})
    await t.test('explicit server allowlist denies ordinary identities and paid models',async()=>{await enable();await db.query('update atlas_ai.configuration set allowed_users=$1',[[user]]);await denied(()=>reserve(1,other),'42501');await denied(()=>reserve(1,user,{model:'paid/model'}),'42501');await enable()})
    await t.test('NULL allowlist entries cannot bypass membership',async()=>{await db.exec('update atlas_ai.configuration set allowed_users=array[null]::uuid[]');await denied(()=>reserve(),'42501');await enable()})
    await t.test('reservation is deduplicated and ID conflicts are rejected',async()=>{assert.equal((await reserve()).duplicate,false);assert.equal((await reserve()).duplicate,true);await denied(()=>reserve(1,other),'22023');await denied(()=>reserve(1,user,{hash:'b'.repeat(64)}),'22023');assert.equal(await scalar('select count(*) from atlas_ai.requests'),1)})
    await t.test('active requests prevent another inference for the same user',async()=>{await denied(()=>reserve(2));assert.equal(await scalar('select count(*) from atlas_ai.requests'),1)})
    await t.test('finish is owner-bound and idempotent',async()=>{assert.equal(await finish(1,'succeeded',0,other),false);assert.equal(await finish(),true);assert.equal(await finish(),false)})
    await t.test('15-second limit prevents immediate new request',async()=>{const e=await denied(()=>reserve(2));assert.match(e.message,/RATE_LIMIT/);await age()})
    await t.test('5 requests/user/day counts failed attempts too',async()=>{for(let n=2;n<=5;n++){await reserve(n);await finish(n,n===3?'failed':'succeeded');await age()}const e=await denied(()=>reserve(6));assert.match(e.message,/USER_DAILY_LIMIT/);assert.equal(await scalar('select count(*) from atlas_ai.requests where user_id=$1',[user]),5)})
    await t.test('site cap applies across different users',async()=>{await db.exec('update atlas_ai.configuration set site_daily_limit=5');const e=await denied(()=>reserve(6,other));assert.match(e.message,/SITE_DAILY_LIMIT/)})
    await t.test('UTC day boundary starts a new quota without deleting audit rows',async()=>{await db.exec("update atlas_ai.requests set day=day-1,created_at=created_at-interval '1 day'");await reserve(6);await finish(6);assert.equal(await scalar('select count(*) from atlas_ai.requests'),6)})
    await t.test('overlapping queued requests cannot exceed site cap',async()=>{await db.exec('update atlas_ai.configuration set site_daily_limit=2');await age();const outcomes=await Promise.allSettled([reserve(7,other),reserve(8,other)]);assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(await scalar("select count(*) from atlas_ai.requests where day=(clock_timestamp() at time zone 'UTC')::date"),2);await finish(7,'succeeded',0,other)})
    await t.test('uncertain billing disables AI and preserves audit',async()=>{await db.exec('update atlas_ai.configuration set site_daily_limit=100');await age();await reserve(9);await finish(9,'uncertain',null);assert.equal(await scalar('select enabled from atlas_ai.configuration'),false);await denied(()=>reserve(10));assert.equal(await scalar('select actual_cost_usd from atlas_ai.requests where id=$1',[id(9)]),null)})
    await t.test('reenabling alone cannot ignore an unresolved request',async()=>{await enable();const e=await denied(()=>reserve(10,other));assert.match(e.message,/RECONCILIATION_REQUIRED/)})
    await t.test('unexpected positive cost disables AI',async()=>{await db.query("update atlas_ai.requests set status='failed',actual_cost_usd=0 where id=$1",[id(9)]);await age();await reserve(10);await finish(10,'failed',0.01);assert.equal(await scalar('select enabled from atlas_ai.configuration'),false);await enable();await age();const e=await denied(()=>reserve(11,other));assert.match(e.message,/COST_ANOMALY/)})
    await t.test('safe rollback revokes inference and retains all audit/business data',async()=>{const count=await scalar('select count(*) from atlas_ai.requests');await db.exec(rollback);assert.equal(await scalar('select enabled from atlas_ai.configuration'),false);await denied(()=>reserve(12),'42501');assert.equal(await scalar('select count(*) from atlas_ai.requests'),count);assert.deepEqual(await business(),before)})
  }finally{await db.close()}
})
