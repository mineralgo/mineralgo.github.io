-- Additive billing subsystem. Existing AI configuration, functions and historical ledger unchanged.
begin;
create schema atlas_billing;
revoke all on schema atlas_billing from public,anon,authenticated;
grant usage on schema atlas_billing to service_role;
create table atlas_billing.policy(
 id boolean primary key default true check(id),
 request_cap numeric(14,8) not null default 0 check(request_cap between 0 and 10),
 user_daily_cap numeric(14,8) not null default 0 check(user_daily_cap between 0 and 100),
 site_daily_cap numeric(14,8) not null default 0 check(site_daily_cap between 0 and 1000),
 reservations_enabled boolean not null default true,
 paid_enabled boolean not null default false check(not paid_enabled),
 reconciliation_enabled boolean not null default false,
 version integer not null default 1,
 nonce_hash text,nonce_until timestamptz,last_tick timestamptz,
 paused_until timestamptz
);
insert into atlas_billing.policy(id)values(true);
create table atlas_billing.calls(
 id uuid primary key default gen_random_uuid(),request_id uuid not null,user_id uuid not null,
 round integer not null check(round between 0 and 2),trace_id uuid,
 model text not null check(length(model) between 1 and 200),
 created_at timestamptz not null default clock_timestamp(),finished_at timestamptz,
 generation_id text unique check(generation_id is null or generation_id ~ '^gen-[a-zA-Z0-9_-]{5,180}$'),
 status text not null default 'started' check(status in('started','succeeded','failed','unknown')),
 request_error text check(request_error is null or request_error ~ '^[A-Z_]{1,64}$'),failure_stage text check(failure_stage is null or failure_stage ~ '^[a-z_]{1,32}$'),
 request_outcome text check(request_outcome in('succeeded','failed')),
 billing_status text not null default 'pending' check(billing_status in('pending','confirmed','conflict','needs_attention')),
 source text not null default 'response' check(source in('response','generation','legacy')),
 error_code text check(error_code is null or error_code ~ '^[A-Z_]{1,64}$'),
 stage text not null default 'model_initial' check(stage in('model_initial','model_final','legacy')),
 http_status integer check(http_status between 100 and 599),duration_ms integer check(duration_ms between 0 and 120000),
 prompt_tokens integer check(prompt_tokens>=0),completion_tokens integer check(completion_tokens>=0),
 observed_cost numeric check(observed_cost>=0),
 actual_cost numeric check(actual_cost>=0),
 reserved_cap numeric(14,8) check(reserved_cap>=0),
 attempts integer not null default 0 check(attempts between 0 and 8),
 next_attempt timestamptz not null default clock_timestamp()+interval '1 minute',
 lease uuid,lease_until timestamptz,last_checked timestamptz,
 unique(request_id,round)
);
create index billing_calls_due on atlas_billing.calls(next_attempt)where billing_status='pending';
create index billing_calls_user_time on atlas_billing.calls(user_id,created_at);
create table atlas_billing.alerts(
 id uuid primary key default gen_random_uuid(),created_at timestamptz not null default clock_timestamp(),
 kind text not null,model text,request_id uuid,
 detail jsonb not null default '{}'::jsonb,acknowledged boolean not null default false
);
-- Preserve historical record; cannot reconstruct the two missing generation IDs.
insert into atlas_billing.calls(request_id,user_id,round,model,created_at,finished_at,status,billing_status,source,stage,prompt_tokens,completion_tokens,actual_cost,duration_ms,error_code)
select id,user_id,0,model,created_at,finished_at,'unknown','needs_attention','legacy','legacy',prompt_tokens,completion_tokens,actual_cost_usd,latency_ms,'LEGACY_UNVERIFIED'
from atlas_ai.requests where status in('uncertain','reserved');
insert into atlas_billing.alerts(kind,request_id)select 'MISSING_GENERATION_ID',request_id from atlas_billing.calls where source='legacy';
alter table atlas_billing.policy enable row level security;alter table atlas_billing.policy force row level security;
alter table atlas_billing.calls enable row level security;alter table atlas_billing.calls force row level security;
alter table atlas_billing.alerts enable row level security;alter table atlas_billing.alerts force row level security;
revoke all on all tables in schema atlas_billing from public,anon,authenticated;
grant select,insert,update on all tables in schema atlas_billing to service_role;

create function public.migo_billing_service(p_action text,p jsonb)
returns jsonb language plpgsql security invoker set search_path=''as $fn$
declare c atlas_ai.configuration%rowtype;b atlas_billing.policy%rowtype;r atlas_billing.calls%rowtype;
 q atlas_ai.requests%rowtype;v uuid;cost numeric;pt integer;ct integer;s text;rows jsonb;known numeric;delta boolean;
begin
 if jsonb_typeof(p)<>'object'or octet_length(p::text)>16000 then raise exception 'INVALID_INPUT';end if;
 perform pg_catalog.pg_advisory_xact_lock(53091,1);
 select * into strict b from atlas_billing.policy where id for update;
 if p_action='health'then
 select * into strict c from atlas_ai.configuration where id;
 return jsonb_build_object('enabled',c.enabled,'freeOnly',c.free_only,'dailyBudgetUsd',c.daily_budget_usd,'reconciliationRequired',false,
 'billingPending',(select count(*)from atlas_billing.calls where billing_status<>'confirmed'),'paidEnabled',false,
 'siteExhausted',(select count(*)from atlas_ai.requests where day=(clock_timestamp()at time zone'UTC')::date)>=c.site_daily_limit,
 'userAllowed',case when p->>'userId'is null then null else coalesce((p->>'userId')::uuid=any(c.allowed_users),false)end,
 'userExhausted',case when p->>'userId'is null then null else(select count(*)from atlas_ai.requests where user_id=(p->>'userId')::uuid and day=(clock_timestamp()at time zone'UTC')::date)>=c.user_daily_limit end);
 elsif p_action='reserve'then
  if not b.reservations_enabled then raise exception 'AI_DISABLED';end if;
  if exists(select 1 from jsonb_object_keys(p) k where k not in('requestId','userId','hash','model','kind'))then raise exception 'INVALID_INPUT';end if;
  select * into strict c from atlas_ai.configuration where id;
  if not c.enabled then raise exception 'AI_DISABLED';end if;
  if not c.free_only or c.daily_budget_usd<>0 or b.paid_enabled then raise exception 'COST_POLICY_INVALID';end if;
  if not coalesce((p->>'userId')::uuid=any(c.allowed_users),false)or not coalesce(p->>'model'=any(c.allowed_models),false)or p->>'model'not like '%:free'then raise exception 'NOT_ALLOWED';end if;
  if coalesce(p->>'hash','')!~'^[a-f0-9]{64}$'or coalesce(p->>'kind','')not in('text','vision','research')then raise exception 'INVALID_INPUT';end if;
  if exists(select 1 from atlas_billing.alerts where model=p->>'model'and kind in('UNEXPECTED_CHARGE','RECEIPT_CONFLICT'))then raise exception 'COST_ANOMALY';end if;
  select * into q from atlas_ai.requests where id=(p->>'requestId')::uuid;
  if found then
   if q.user_id<>(p->>'userId')::uuid or q.request_hash<>p->>'hash'or q.model<>p->>'model'or q.kind<>p->>'kind'then raise exception 'REQUEST_CONFLICT';end if;
   return jsonb_build_object('duplicate',true);
  end if;
  if exists(select 1 from atlas_ai.requests where user_id=(p->>'userId')::uuid and created_at>clock_timestamp()-interval '15 seconds')then raise exception 'RATE_LIMIT';end if;
  if exists(select 1 from atlas_ai.requests where user_id=(p->>'userId')::uuid and status='reserved'and created_at>clock_timestamp()-interval '2 minutes')then raise exception 'RATE_LIMIT';end if;
  if(select count(*)from atlas_ai.requests where user_id=(p->>'userId')::uuid and day=(clock_timestamp()at time zone'UTC')::date)>=c.user_daily_limit then raise exception 'USER_DAILY_LIMIT';end if;
  if(select count(*)from atlas_ai.requests where day=(clock_timestamp()at time zone'UTC')::date)>=c.site_daily_limit then raise exception 'SITE_DAILY_LIMIT';end if;
  insert into atlas_ai.requests(id,user_id,request_hash,model,kind)values((p->>'requestId')::uuid,(p->>'userId')::uuid,p->>'hash',p->>'model',p->>'kind');
  return jsonb_build_object('duplicate',false);
 elsif p_action='start'then
  if not b.reservations_enabled then raise exception 'AI_DISABLED';end if;
  select * into strict q from atlas_ai.requests where id=(p->>'requestId')::uuid and user_id=(p->>'userId')::uuid and status='reserved';
  if p->>'model'<>q.model or (p->>'round')::integer not between 1 and 2 or p->>'stage'not in('model_initial','model_final')then raise exception 'INVALID_INPUT';end if;
  if q.model not like '%:free'then raise exception 'PAID_CALLS_DISABLED';end if;
  if exists(select 1 from atlas_billing.alerts where model=q.model and kind in('UNEXPECTED_CHARGE','RECEIPT_CONFLICT'))then raise exception 'COST_ANOMALY';end if;
  insert into atlas_billing.calls(request_id,user_id,round,trace_id,model,stage,reserved_cap)
  values(q.id,q.user_id,(p->>'round')::integer,(p->>'traceId')::uuid,q.model,p->>'stage',0) returning id into v;
  return jsonb_build_object('id',v);
 elsif p_action='receipt'then
  select * into strict r from atlas_billing.calls where id=(p->>'id')::uuid for update;
  if r.status<>'started'then raise exception 'RECEIPT_ALREADY_RECORDED';end if;
  if p->>'status'not in('succeeded','failed','unknown')then raise exception 'INVALID_INPUT';end if;
  cost:=case when jsonb_typeof(p->'costUsd')='number'then(p->>'costUsd')::numeric else null end;
  if cost<0 or cost>100000 then raise exception 'INVALID_INPUT';end if;
  update atlas_billing.calls set status=p->>'status',generation_id=p->>'generationId',
   prompt_tokens=(p->>'promptTokens')::integer,completion_tokens=(p->>'completionTokens')::integer,
   observed_cost=cost,duration_ms=(p->>'durationMs')::integer,http_status=(p->>'httpStatus')::integer,
   error_code=p->>'errorCode',finished_at=clock_timestamp(),
   billing_status=case when p->>'generationId'is null then 'needs_attention'else 'pending'end
   where id=r.id;
  if cost>0 then
   insert into atlas_billing.alerts(kind,model,request_id,detail)values('UNEXPECTED_CHARGE',r.model,r.request_id,jsonb_build_object('observedCost',cost));
   if cost>=b.request_cap then insert into atlas_billing.alerts(kind,model,request_id)values('REQUEST_BUDGET',r.model,r.request_id);end if;
   if(select coalesce(sum(coalesce(actual_cost,observed_cost)),0)from atlas_billing.calls where user_id=r.user_id and (created_at at time zone'UTC')::date=(clock_timestamp()at time zone'UTC')::date)>=b.user_daily_cap then insert into atlas_billing.alerts(kind,model,request_id)values('USER_BUDGET',r.model,r.request_id);end if;
   if(select coalesce(sum(coalesce(actual_cost,observed_cost)),0)from atlas_billing.calls where (created_at at time zone'UTC')::date=(clock_timestamp()at time zone'UTC')::date)>=b.site_daily_cap then insert into atlas_billing.alerts(kind,model,request_id)values('SITE_BUDGET',r.model,r.request_id);end if;
  end if;
  if p->>'generationId'is null then insert into atlas_billing.alerts(kind,model,request_id)values('MISSING_GENERATION_ID',r.model,r.request_id);end if;
  return 'true'::jsonb;
 elsif p_action='finish'then
  select * into strict q from atlas_ai.requests where id=(p->>'requestId')::uuid and user_id=(p->>'userId')::uuid;
  if q.status<>'reserved'then return 'true'::jsonb;end if;
  update atlas_billing.calls set status='unknown',billing_status='needs_attention',error_code='RECEIPT_WRITE_FAILED',finished_at=clock_timestamp()
  where request_id=q.id and status='started';
  update atlas_billing.calls set request_error=p->>'errorCode',failure_stage=p->>'failureStage',request_outcome=case when p->>'outcome'='succeeded'then 'succeeded'else 'failed'end where request_id=q.id;
  select case when count(*)=0 or count(*)filter(where observed_cost is null)>0 then null else sum(observed_cost)end into cost from atlas_billing.calls where request_id=q.id;
  select case when count(*)=0 or count(*)filter(where prompt_tokens is null)>0 then null else sum(prompt_tokens)::integer end,
   case when count(*)=0 or count(*)filter(where completion_tokens is null)>0 then null else sum(completion_tokens)::integer end into pt,ct from atlas_billing.calls where request_id=q.id;
  update atlas_ai.requests set status=case when cost is null then 'uncertain'when p->>'outcome'='succeeded'then 'succeeded'else 'failed'end,
   actual_cost_usd=cost,prompt_tokens=pt,completion_tokens=ct,provider_calls=(select count(*)from atlas_billing.calls where request_id=q.id and round>0),
   latency_ms=(p->>'durationMs')::integer,finished_at=clock_timestamp()where id=q.id;
  return 'true'::jsonb;
 elsif p_action='claim'then
  if not b.reconciliation_enabled or b.paused_until>clock_timestamp()then return '[]'::jsonb;end if;
  if p->>'nonce'is null or b.nonce_until<clock_timestamp()or b.nonce_hash is null or encode(sha256(convert_to(p->>'nonce','UTF8')),'hex')<>b.nonce_hash then raise exception 'INVALID_NONCE';end if;
  update atlas_billing.policy set nonce_hash=null,nonce_until=null where id;
  -- Recover a crashed provider request without inventing a receipt or replaying inference.
  update atlas_billing.calls set status='unknown',billing_status='needs_attention',error_code='RECEIPT_WRITE_FAILED'
   where status='started'and created_at<clock_timestamp()-interval '2 minutes';
  with picked as(select id from atlas_billing.calls where billing_status='pending'and next_attempt<=clock_timestamp()and(lease_until is null or lease_until<clock_timestamp())and attempts<8 order by next_attempt limit 3 for update skip locked),
  leased as(update atlas_billing.calls x set lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes',attempts=attempts+1 from picked where x.id=picked.id returning x.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease,'generation_id',generation_id,'model',model,'attempts',attempts)),'[]'::jsonb)into rows from leased;
  return rows;
 elsif p_action='settle'then
  select * into strict r from atlas_billing.calls where id=(p->>'id')::uuid for update;
  if r.lease is null or r.lease<>(p->>'lease')::uuid or r.lease_until<clock_timestamp()then raise exception 'INVALID_NONCE';end if;
  if p->>'error'is not null then
   if p->>'error'!~'^[A-Z_]{1,64}$'then raise exception 'INVALID_INPUT';end if;
   s:=case when r.attempts>=8 or coalesce((p->>'terminal')::boolean,false)then 'needs_attention'else 'pending'end;
   update atlas_billing.calls set billing_status=s,error_code=p->>'error',lease=null,lease_until=null,last_checked=clock_timestamp(),
    next_attempt=clock_timestamp()+make_interval(secs=>least(86400,greatest(60,coalesce((p->>'retryAfter')::integer,60))))where id=r.id;
   if p->>'error'='BILLING_AUTH_REQUIRED'then update atlas_billing.policy set paused_until=clock_timestamp()+interval '1 hour'where id;end if;
   if s='needs_attention'or p->>'error'='BILLING_AUTH_REQUIRED'then insert into atlas_billing.alerts(kind,model,request_id)values(p->>'error',r.model,r.request_id);end if;
   return 'true'::jsonb;
  end if;
  if p->>'generationId'is distinct from r.generation_id or jsonb_typeof(p->'costUsd')is distinct from 'number'then raise exception 'INVALID_INPUT';end if;
  cost:=(p->>'costUsd')::numeric;if cost<0 or cost>100000 then raise exception 'INVALID_INPUT';end if;
  delta:=r.observed_cost is not null and r.observed_cost<>cost;
  update atlas_billing.calls set actual_cost=cost,prompt_tokens=coalesce((p->>'promptTokens')::integer,prompt_tokens),
   completion_tokens=coalesce((p->>'completionTokens')::integer,completion_tokens),
   billing_status=case when delta then 'conflict'else 'confirmed'end,source='generation',
   lease=null,lease_until=null,last_checked=clock_timestamp()where id=r.id;
  if delta or cost>0 then insert into atlas_billing.alerts(kind,model,request_id,detail)
   values(case when cost>0 then 'UNEXPECTED_CHARGE'else 'RECEIPT_CONFLICT'end,r.model,r.request_id,jsonb_build_object('observedCost',r.observed_cost,'actualCost',cost));end if;
  -- Deliberately never rewrite historical requests or auto-release an uncertain legacy ledger.
  return 'true'::jsonb;
 end if;
 raise exception 'INVALID_INPUT';
end $fn$;
revoke all on function public.migo_billing_service(text,jsonb)from public,anon,authenticated;
grant execute on function public.migo_billing_service(text,jsonb)to service_role;

create function public.migo_billing_admin(p_action text,p jsonb)
returns jsonb language plpgsql security definer set search_path=''as $fn$
declare b atlas_billing.policy%rowtype;f timestamptz;t timestamptz;calls jsonb;stats jsonb;days jsonb;alerts jsonb;
begin
 if auth.uid()is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)then raise exception 'AUTH_REQUIRED';end if;
 if not public.is_atlas_admin()then raise exception 'ADMIN_REQUIRED';end if;
 if jsonb_typeof(p)is distinct from 'object'or octet_length(p::text)>4000 then raise exception 'INVALID_INPUT';end if;
 select * into strict b from atlas_billing.policy where id for update;
 if p_action='policy'then
  if exists(select 1 from jsonb_object_keys(p)k where k not in('version','request_cap','user_daily_cap','site_daily_cap'))then raise exception 'INVALID_INPUT';end if;
  if(p->>'version')::integer<>b.version then raise exception 'POLICY_CONFLICT';end if;
  if jsonb_typeof(p->'request_cap')is distinct from 'number'or jsonb_typeof(p->'user_daily_cap')is distinct from 'number'or jsonb_typeof(p->'site_daily_cap')is distinct from 'number'then raise exception 'INVALID_INPUT';end if;
  if(p->>'request_cap')::numeric>(p->>'user_daily_cap')::numeric or(p->>'user_daily_cap')::numeric>(p->>'site_daily_cap')::numeric then raise exception 'INVALID_INPUT';end if;
  update atlas_billing.policy set request_cap=(p->>'request_cap')::numeric,user_daily_cap=(p->>'user_daily_cap')::numeric,site_daily_cap=(p->>'site_daily_cap')::numeric,version=version+1 where id;
  insert into atlas_billing.alerts(kind,detail)values('POLICY_CHANGED',jsonb_build_object('previous',jsonb_build_object('request_cap',b.request_cap,'user_daily_cap',b.user_daily_cap,'site_daily_cap',b.site_daily_cap),'next',p));
  return jsonb_build_object('saved',true,'paid_enabled',false);
 elsif p_action<>'list'then raise exception 'INVALID_INPUT';end if;
 if exists(select 1 from jsonb_object_keys(p)k where k not in('from','to'))then raise exception 'INVALID_INPUT';end if;
 if coalesce(p->>'from','')!~'^\d{4}-\d{2}-\d{2}$'or coalesce(p->>'to','')!~'^\d{4}-\d{2}-\d{2}$'then raise exception 'INVALID_INPUT';end if;
 f:=((p->>'from')::date::text||'T00:00:00Z')::timestamptz;t:=((p->>'to')::date::text||'T00:00:00Z')::timestamptz+interval '1 day';
 if t<=f or t-f>interval '90 days'then raise exception 'INVALID_INPUT';end if;
 select coalesce(jsonb_agg(to_jsonb(x)-'user_id'-'lease'-'lease_until'),'[]'::jsonb)into calls from(select * from atlas_billing.calls where created_at>=f and created_at<t order by created_at desc limit 500)x;
 select jsonb_build_object('providerCalls',count(*)filter(where round>0),'legacyUnresolved',count(*)filter(where round=0),
 'requests',count(distinct request_id),'pending',count(*)filter(where billing_status<>'confirmed'),
 'promptTokensKnown',sum(prompt_tokens),'completionTokensKnown',sum(completion_tokens),
 'unknownTokenRows',count(*)filter(where prompt_tokens is null or completion_tokens is null),
 'actualCostKnown',sum(actual_cost),'unknownCostRows',count(*)filter(where actual_cost is null),
 'observedCostKnown',sum(observed_cost),
 'providerSuccessRate',count(*)filter(where round>0 and status='succeeded')::numeric/nullif(count(*)filter(where round>0),0),
 'requestSuccessRate',count(distinct request_id)filter(where request_outcome='succeeded')::numeric/nullif(count(distinct request_id)filter(where request_outcome is not null),0),'taskCompletionRate',null)into stats from atlas_billing.calls where created_at>=f and created_at<t;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)into days from(select(created_at at time zone'UTC')::date as day,count(*)filter(where round>0)as calls,sum(prompt_tokens)as prompt_tokens,sum(completion_tokens)as completion_tokens,sum(actual_cost)as known_cost,count(*)filter(where actual_cost is null)as unknown_cost_rows from atlas_billing.calls where created_at>=f and created_at<t group by 1 order by 1)x;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)into alerts from(select * from atlas_billing.alerts order by created_at desc limit 100)x;
 return jsonb_build_object('policy',to_jsonb(b)-'nonce_hash'-'nonce_until','calls',calls,'stats',stats,'days',days,'alerts',alerts,'displayLimit',500,'timezone','UTC');
end $fn$;
revoke all on function public.migo_billing_admin(text,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.migo_billing_admin(text,jsonb)to authenticated;
commit;
