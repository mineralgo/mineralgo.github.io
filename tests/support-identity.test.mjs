import {test} from 'node:test'
import assert from 'node:assert/strict'
import {supportFixture,owner,member,tokens} from './helpers/support-fixture.mjs'
import {cleanReport} from '../src/diagnostics/schema.mjs'
import {createSupportHandler} from '../supabase/functions/migo-support/server.mjs'
test('Feedback authorization and safe retry invariants',async t=>{
 const f=await supportFixture()
 const id=crypto.randomUUID(),data={id,report:cleanReport({}),note:'',confirmed:true}
 const call=(actor,payload=data,who='member',action='feedback')=>f.rpc('migo_support',{p_actor:actor,p_action:action,p_data:payload},'Bearer '+tokens[who])
 try{
  await t.test('status, feedback and administration require a non-null matching actor',async()=>{
   for(const action of ['status','feedback','admin-list','admin-update'])
    for(const actor of [null,owner])await assert.rejects(call(actor,data,'member',action),/AUTH_REQUIRED/)
   assert.equal(await f.scalar('select count(*) from atlas_support.feedback'),0)
  })
  await t.test('members can retry only a matching own receipt',async()=>{
   assert.equal((await call(member,data,'member')).id,id)
   assert.equal((await call(member,data,'member')).duplicate,true)
   await assert.rejects(call(null,data,'owner'),/AUTH_REQUIRED/)
   await assert.rejects(call(owner,data,'owner'),/FEEDBACK_CONFLICT/)
   await assert.rejects(call(member,{...data,note:'other'},'member'),/FEEDBACK_CONFLICT/)
  })
  await t.test('missing and malformed fields are rejected before returning a receipt',async()=>{
   for(const report of [undefined,null,{}, {checks:null},{checks:[null]},{checks:[{}]},{checks:[{name:'auth',status:null}]}])
    await assert.rejects(call(member,{...data,report},'member'),/INVALID_REPORT/)
   for(const field of [{id:null},{id:''},{note:{}},{note:null}])
    await assert.rejects(call(member,{...data,...field},'member'),/INVALID_REPORT/)
   assert.equal(await f.scalar('select count(*) from atlas_support.feedback'),1)
  })
  await t.test('missing settings fail closed; only an explicit admin result permits reads',async()=>{
   await f.db.exec('delete from atlas_support.settings')
   await assert.rejects(call(member,data,'member'),/SUPPORT_DISABLED/)
   await f.db.exec('create or replace function public.is_atlas_admin() returns boolean language sql as $$select null::boolean$$')
   await assert.rejects(call(owner,{},'owner','admin-list'),/ADMIN_REQUIRED/)
  })
  await t.test('gateway off: missing, invalid, anonymous and non-user credentials never reach RPC',async()=>{
   const urls=[]
   for (const response of [null,{id:owner,role:'authenticated',is_anonymous:true},{id:owner,role:'anon'}]){
    const handler=createSupportHandler({env:f.env,fetcher:async u=>{urls.push(u);return Response.json(response||{},{status:response?200:401})}})
    for(const path of ['status','diagnose','feedback','admin-list','admin-update']){
     for(const auth of [null,'Bearer '+tokens.owner]){
      const headers={origin:'https://mineralgo.github.io','content-type':'application/json'}
      if(auth)headers.authorization=auth
      const res=await handler(new Request('https://fixture.invalid/'+path,{method:'POST',headers,body:'{}'}))
      assert.equal(res.status,401)
     }
    }
   }
   assert.equal(urls.length,15);assert.ok(urls.every(u=>u.endsWith('/auth/v1/user')))
   assert.equal(f.inferenceCalls(),0)
  })
 }finally{await f.close()}
})
