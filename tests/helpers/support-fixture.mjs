import fs from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {createSupportHandler} from '../../supabase/functions/migo-support/server.mjs'
import {createSupportClient} from '../../src/diagnostics/client.mjs'
export const owner='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',model='fixture/mineral:free'
const jwt=id=>[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:id,role:'authenticated',exp:4102444800})).toString('base64url'),'fixture-not-a-real-signature'].join('.')
export const tokens={owner:jwt(owner),member:jwt(member)}
export const records=JSON.parse(fs.readFileSync(new URL('../../src/data/minerals.json',import.meta.url)))
export async function supportFixture(){
 const db=new PGlite(),calls=[],faults={publicApi:false,catalog:false,lostAck:false,feedbackOffline:false};let tick=Date.now(),queue=Promise.resolve(),inferenceCalls=0
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;create schema auth;grant usage on schema auth to authenticated;create function auth.uid()returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant execute on function auth.uid()to authenticated;create function auth.jwt()returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant execute on function auth.jwt()to authenticated;create function public.is_atlas_admin()returns boolean language sql as $$select auth.uid()='11111111-1111-4111-8111-111111111111'::uuid$$;create table public.minerals(id text primary key);grant select on public.minerals to authenticated;alter table public.minerals enable row level security;create policy read_catalog on public.minerals for select to authenticated using(true);create table public.favorites(id text);insert into public.favorites values('preserve');")
 for(const r of records)await db.query('insert into public.minerals values($1)',[r.id])
 for(const name of ['agent-quota.sql','billing.sql','p0-support.sql'])await db.exec(fs.readFileSync(new URL('../../supabase/review/'+name,import.meta.url),'utf8'))
 await db.query('update atlas_ai.configuration set enabled=true,site_daily_limit=5,allowed_users=$1,allowed_models=$2',[[owner],[model]])
 await db.exec('update atlas_support.settings set enabled=true')
 const scalar=async(q,args=[])=>Object.values((await db.query(q,args)).rows[0])[0]
 async function as(role,user,fn){
  const run=async()=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);await db.exec('set role '+role);try{return await fn()}finally{await db.exec('reset role')}}
  const value=queue.then(run);queue=value.catch(()=>{});return value
 }
 function userFor(token){return token==='Bearer '+tokens.owner?owner:token==='Bearer '+tokens.member?member:null}
 async function rpc(name,args,token,service=false){
  return as(service?'service_role':'authenticated',service?null:userFor(token),async()=>{
   const order={migo_support:['p_actor','p_action','p_data'],migo_support_snapshot:['p_user_id','p_request_id'],migo_health_snapshot:['p_user_id'],migo_diagnostic_write:['p_user_id','p_trace_id','p_records']}[name]
   if(!order)throw Error('Unexpected SQL RPC')
   return scalar('select public.'+name+'('+order.map((_,i)=>'$'+(i+1)).join(',')+')',order.map(k=>args[k]??null))
  })
 }
 const env={MIGO_SUPPORT_ENABLED:'true',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEYS:'{"default":"fixture-public"}',SUPABASE_SECRET_KEYS:'{"default":"fixture-private"}',OPENROUTER_API_KEY:'fixture-present-not-used-for-api',MIGO_TEXT_MODEL:model,MIGO_VISION_MODEL:model,MIGO_RESEARCH_MODEL:model}
 let handler
 const fetcher=async(url,init={})=>{
  calls.push({url,method:init.method||'GET',hasCredential:!!init.headers?.Authorization})
  if(url.includes('/chat/completions')){inferenceCalls++;throw Error('Inference forbidden')}
  if(url==='https://openrouter.ai/api/v1/models'){
   if(init.headers?.Authorization)throw Error('Model credential must not be used for public diagnostics')
   if(faults.publicApi)throw Error('fixture public API offline')
   return Response.json({data:[{id:model,pricing:{prompt:'0',completion:'0'},supported_parameters:['tools','tool_choice','structured_outputs'],architecture:{input_modalities:['text','image']}}]})
  }
  if(url.endsWith('/auth/v1/user')){const id=userFor(init.headers?.Authorization);return id?Response.json({id,role:'authenticated',is_anonymous:false,user_metadata:{admin:true}}):Response.json({error:'invalid'},{status:401})}
  if(url.includes('/rest/v1/minerals?')){
   if(faults.catalog)return Response.json({error:'fixture unreadable'},{status:503})
   const rows=await as('authenticated',userFor(init.headers?.Authorization),()=>db.query('select id from public.minerals limit 1'));return Response.json(rows.rows)
  }
  if(url.includes('/rpc/')){
   try{return Response.json(await rpc(url.split('/').at(-1),JSON.parse(init.body),init.headers?.Authorization,init.headers?.apikey==='fixture-private'))}
   catch(e){return Response.json({message:e.message},{status:400})}
  }
  if(url.includes('/functions/v1/migo-support/')){
   if(faults.feedbackOffline&&url.endsWith('/feedback'))throw Error('fixture network interruption')
   const r=await handler(new Request(url,{method:'POST',headers:{...init.headers,origin:'https://mineralgo.github.io'},body:init.body}))
   if(faults.lostAck&&url.endsWith('/feedback')){faults.lostAck=false;await r.text();throw Error('fixture response lost after commit')}
   return r
  }
  throw Error('Unexpected fixture endpoint')
 }
 handler=createSupportHandler({env,fetcher,clock:()=>tick})
 const client=name=>createSupportClient({enabled:true,endpoint:env.SUPABASE_URL+'/functions/v1/migo-support',publishableKey:'fixture-public',getSession:async()=>({data:{session:{user:{id:name==='owner'?owner:member},access_token:tokens[name]}}}),fetcher})
 const seed=async(user=owner,status='failed')=>{
  const id=crypto.randomUUID(),trace=crypto.randomUUID()
  await db.query("insert into atlas_ai.requests(id,user_id,request_hash,model,kind,status,actual_cost_usd)values($1,$2,$3,$4,'text',$5,null)",[id,user,'a'.repeat(64),model,status])
  await db.query("insert into atlas_billing.calls(request_id,user_id,round,trace_id,model,stage,status,http_status,observed_cost,generation_id,request_outcome)values($1,$2,1,$3,$4,'model_initial','succeeded',200,0,('gen-fixture-'||$1::uuid::text),'failed')",[id,user,trace,model])
  return {id,trace}
 }
 return {db,handler,client,rpc,as,scalar,env,faults,calls,seed,fetcher,advance:ms=>{tick+=ms},inferenceCalls:()=>inferenceCalls,close:()=>db.close()}
}
