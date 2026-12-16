import {supportFixture,owner,member,model} from './helpers/support-fixture.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const migration=fs.readFileSync(new URL('../supabase/review/enable-all-logged-in-free-20261216.sql',import.meta.url),'utf8')
const old='e049b673-5b62-424f-901a-1f5e08e671d7'
const anonymous='33333333-3333-4333-8333-333333333333'
const unknown='44444444-4444-4444-8444-444444444444'
const f=await supportFixture()
const scalar=(q,a)=>f.scalar(q,a)
const asService=(q,a)=>f.as('service_role',null,()=>scalar(q,a))
const reserve=(id,user,m=model)=>asService('select public.migo_billing_service($1,$2)',['reserve',{requestId:id,userId:user,hash:'a'.repeat(64),model:m,kind:'text'}])
try{
 await f.db.exec('create table auth.users(id uuid primary key,is_anonymous boolean not null default false)')
 await f.db.query('insert into auth.users(id,is_anonymous) values($1,false),($2,false),($3,true)',[owner,member,anonymous])
 await f.db.query('update atlas_ai.configuration set allowed_models=$1,user_daily_limit=5,site_daily_limit=5',[[model,'nvidia/nemotron-3.5-super-vl:free']])
 await f.db.query("insert into atlas_ai.requests(id,user_id,request_hash,model,kind,status,created_at,day) values($1,$2,$3,$4,'text','uncertain','2026-12-02T08:31:29Z','2026-12-02')",[old,owner,'b'.repeat(64),model])
 await f.db.exec(migration)
 assert.equal(await scalar('select user_daily_limit from atlas_ai.configuration'),10)
 assert.equal(await scalar('select site_daily_limit from atlas_ai.configuration'),20)
 for(const [who,want] of [[owner,true],[member,true],[anonymous,false],[unknown,false]]){
  assert.equal(await asService('select atlas_ai.is_real_user($1)',[who]),want)
 }
 assert.equal(await scalar("select has_function_privilege('anon','atlas_ai.is_real_user(uuid)','execute')"),false)
 assert.equal(await scalar("select has_function_privilege('authenticated','atlas_ai.is_real_user(uuid)','execute')"),false)
 const health=await asService('select public.migo_billing_service($1,$2)',['health',{userId:member}])
 assert.equal(health.userAllowed,true)
 assert.equal(health.reconciliationRequired,false)
 assert.equal((await reserve(crypto.randomUUID(),member)).duplicate,false)
 await assert.rejects(reserve(crypto.randomUUID(),anonymous),/NOT_ALLOWED/)
 await assert.rejects(reserve(crypto.randomUUID(),unknown),/NOT_ALLOWED/)
 await assert.rejects(reserve(crypto.randomUUID(),owner,'fixture/paid'),/NOT_ALLOWED/)
 await f.db.query("update atlas_ai.requests set status='succeeded',created_at=clock_timestamp()-interval '30 seconds' where user_id=$1 and status='reserved'",[member])
 for(let i=0;i<9;i++)await f.db.query("insert into atlas_ai.requests(id,user_id,request_hash,model,kind,status,created_at) values($1,$2,$3,$4,'text','succeeded',clock_timestamp()-interval '30 seconds')",[crypto.randomUUID(),member,'c'.repeat(64),model])
 await assert.rejects(reserve(crypto.randomUUID(),member),/USER_DAILY_LIMIT/)
 await f.db.query("insert into atlas_ai.requests(id,user_id,request_hash,model,kind,status) values($1,$2,$3,$4,'text','uncertain')",[crypto.randomUUID(),owner,'d'.repeat(64),model])
 const blocked=await asService('select public.migo_billing_service($1,$2)',['health',{userId:owner}])
 assert.equal(blocked.reconciliationRequired,true)
 await assert.rejects(reserve(crypto.randomUUID(),owner),/RECONCILIATION_REQUIRED/)
 console.log(JSON.stringify({passed:true,perUser:10,site:20,existingUncertainIgnored:true,newUncertainBlocks:true,anonymousDenied:true,unknownDenied:true,paidDenied:true,attemptedInference:0}))
}finally{await f.close()}
