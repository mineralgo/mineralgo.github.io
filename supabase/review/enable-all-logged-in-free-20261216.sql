begin;
do $guard$
begin
 if not exists(select 1 from atlas_ai.configuration c cross join atlas_billing.policy b
   where c.id and b.id and c.enabled and c.free_only and c.daily_budget_usd=0
   and c.user_daily_limit=5 and c.site_daily_limit=5 and not b.paid_enabled
   and b.request_cap=0 and b.site_daily_cap=0 and b.user_daily_cap=0
   and b.reservations_enabled
   and cardinality(c.allowed_models)=2
   and not exists(select 1 from unnest(c.allowed_models) m where m not like '%:free'))
 then raise exception 'FREE_POLICY_CHANGED';end if;
 if (select count(*) from atlas_ai.requests where status='uncertain'
      or (status='reserved' and created_at<clock_timestamp()-interval '2 minutes'))<>1
    or not exists(select 1 from atlas_ai.requests
      where id='e049b673-5b62-424f-901a-1f5e08e671d7'::uuid and status='uncertain')
 then raise exception 'UNRESOLVED_BASELINE_CHANGED';end if;
 if not exists(select 1 from information_schema.columns
      where table_schema='auth' and table_name='users' and column_name='is_anonymous')
 then raise exception 'AUTH_SCHEMA_CHANGED';end if;
 if not exists(select 1 from pg_proc p where p.oid='public.migo_billing_service(text,jsonb)'::regprocedure
    and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='9f3ddc82e1b53e3399aebf6ae0c716f46a29d4fb931885c37356f64207b7c4b8'
    and not p.prosecdef
    and has_function_privilege('service_role',p.oid,'EXECUTE')
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('authenticated',p.oid,'EXECUTE'))
 then raise exception 'FUNCTION_BASE_CHANGED migo_billing_service';end if;
 if not exists(select 1 from pg_proc p where p.oid='public.migo_diagnostic_write(uuid,uuid,jsonb)'::regprocedure
    and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='b5bb29e212c393f28c54d8806acf760fa7bb3a52a64341668c73db6e8bd12050'
    and not p.prosecdef
    and has_function_privilege('service_role',p.oid,'EXECUTE')
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('authenticated',p.oid,'EXECUTE'))
 then raise exception 'FUNCTION_BASE_CHANGED migo_diagnostic_write';end if;
 if not exists(select 1 from pg_proc p where p.oid='public.migo_health_snapshot(uuid)'::regprocedure
    and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='d1df681ba76d90b9102e7e14c7e520fa701cfc9a513a5bd72ff166f8e4349bcb'
    and not p.prosecdef
    and has_function_privilege('service_role',p.oid,'EXECUTE')
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('authenticated',p.oid,'EXECUTE'))
 then raise exception 'FUNCTION_BASE_CHANGED migo_health_snapshot';end if;
 if not exists(select 1 from pg_proc p where p.oid='public.migo_reserve(uuid,uuid,text,text,text)'::regprocedure
    and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='8609026aee14b81383385578d2ae07557dd9e3a612df74132e6842dd159450d3'
    and not p.prosecdef
    and has_function_privilege('service_role',p.oid,'EXECUTE')
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('authenticated',p.oid,'EXECUTE'))
 then raise exception 'FUNCTION_BASE_CHANGED migo_reserve';end if;
 if not exists(select 1 from pg_proc p where p.oid='public.migo_support_snapshot(uuid,uuid)'::regprocedure
    and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='f18509244518c20f0a280f977402262fcc2af3fb6495f994e6ea62bbb7e8e9ff'
    and not p.prosecdef
    and has_function_privilege('service_role',p.oid,'EXECUTE')
    and not has_function_privilege('anon',p.oid,'EXECUTE')
    and not has_function_privilege('authenticated',p.oid,'EXECUTE'))
 then raise exception 'FUNCTION_BASE_CHANGED migo_support_snapshot';end if;
 if to_regprocedure('atlas_ai.is_real_user(uuid)') is not null then raise exception 'AUTH_HELPER_ALREADY_EXISTS';end if;
end $guard$;
create function atlas_ai.is_real_user(p_user_id uuid)
returns boolean language sql stable security definer set search_path='' as $real$
 select p_user_id is not null and exists(
  select 1 from auth.users u where u.id=p_user_id and u.is_anonymous is false
 );
$real$;
revoke all on function atlas_ai.is_real_user(uuid) from public,anon,authenticated,service_role;
grant execute on function atlas_ai.is_real_user(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.migo_billing_service(p_action text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c atlas_ai.configuration%rowtype;b atlas_billing.policy%rowtype;r atlas_billing.calls%rowtype;
 q atlas_ai.requests%rowtype;v uuid;cost numeric;pt integer;ct integer;s text;rows jsonb;known numeric;delta boolean;
begin
 if jsonb_typeof(p)<>'object'or octet_length(p::text)>16000 then raise exception 'INVALID_INPUT';end if;
 perform pg_catalog.pg_advisory_xact_lock(53091,1);
 select * into strict b from atlas_billing.policy where id for update;
 if p_action='health'then
 select * into strict c from atlas_ai.configuration where id;
 return jsonb_build_object('enabled',c.enabled,'freeOnly',c.free_only,'dailyBudgetUsd',c.daily_budget_usd,'reconciliationRequired',exists(select 1 from atlas_ai.requests where (status='uncertain' or (status='reserved' and created_at<clock_timestamp()-interval '2 minutes')) and id<>'e049b673-5b62-424f-901a-1f5e08e671d7'::uuid),
 'billingPending',(select count(*)from atlas_billing.calls where billing_status<>'confirmed'),'paidEnabled',false,
 'siteExhausted',(select count(*)from atlas_ai.requests where day=(clock_timestamp()at time zone'UTC')::date)>=c.site_daily_limit,
 'userAllowed',case when p->>'userId'is null then null else atlas_ai.is_real_user((p->>'userId')::uuid)end,
 'userExhausted',case when p->>'userId'is null then null else(select count(*)from atlas_ai.requests where user_id=(p->>'userId')::uuid and day=(clock_timestamp()at time zone'UTC')::date)>=c.user_daily_limit end);
 elsif p_action='reserve'then
  if not b.reservations_enabled then raise exception 'AI_DISABLED';end if;
  if exists(select 1 from jsonb_object_keys(p) k where k not in('requestId','userId','hash','model','kind'))then raise exception 'INVALID_INPUT';end if;
  select * into strict c from atlas_ai.configuration where id;
  if not c.enabled then raise exception 'AI_DISABLED';end if;
  if not c.free_only or c.daily_budget_usd<>0 or b.paid_enabled then raise exception 'COST_POLICY_INVALID';end if;
  if not atlas_ai.is_real_user((p->>'userId')::uuid)or not coalesce(p->>'model'=any(c.allowed_models),false)or p->>'model'not like '%:free'then raise exception 'NOT_ALLOWED';end if;
  if coalesce(p->>'hash','')!~'^[a-f0-9]{64}$'or coalesce(p->>'kind','')not in('text','vision','research')then raise exception 'INVALID_INPUT';end if;
  if exists(select 1 from atlas_billing.alerts where model=p->>'model'and kind in('UNEXPECTED_CHARGE','RECEIPT_CONFLICT'))then raise exception 'COST_ANOMALY';end if;
  if exists(select 1 from atlas_ai.requests where (status='uncertain' or (status='reserved' and created_at<clock_timestamp()-interval '2 minutes')) and id<>'e049b673-5b62-424f-901a-1f5e08e671d7'::uuid) then raise exception 'RECONCILIATION_REQUIRED';end if;
  if exists(select 1 from atlas_ai.requests where actual_cost_usd>0) then raise exception 'COST_ANOMALY';end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.migo_diagnostic_write(p_user_id uuid, p_trace_id uuid, p_records jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare row jsonb; k text;seq integer;total integer:=0;
begin
 if not(select enabled from atlas_support.settings where id)then return 0;end if;
 if p_user_id is null or p_trace_id is null or not atlas_ai.is_real_user(p_user_id)then raise exception 'NOT_ALLOWED';end if;
 if jsonb_typeof(p_records)<>'array'or jsonb_array_length(p_records)>30 then raise exception 'INVALID_REPORT';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user_id::text),19014);
 if not exists(select 1 from atlas_support.traces where trace_id=p_trace_id)and(select count(distinct trace_id)from atlas_support.traces where user_id=p_user_id and created_at>clock_timestamp()-interval'1 day')>=100 then return 0;end if;
 for row in select value from jsonb_array_elements(p_records)loop
  for k in select jsonb_object_keys(row)loop
   if k<>all(array['version','event','traceId','requestId','model','tool','stage','round','outcome','errorCode','httpStatus','upstreamCode','providerCode','generationId','upstreamRequestId','durationMs','retryAfterSeconds','promptTokens','completionTokens','costUsd','productVersion','sequence'])then raise exception 'INVALID_REPORT';end if;
  end loop;
  if row->>'traceId'<>p_trace_id::text or length(row::text)>5000 or row::text~*'(sk-|sb_secret_|ghp_|github_pat_|Bearer[ ]|eyJ[A-Za-z0-9_-]+[.])'then raise exception 'INVALID_REPORT';end if;
  seq:=(row->>'sequence')::integer;
  if exists(select 1 from atlas_support.traces where trace_id=p_trace_id and sequence=seq and(user_id<>p_user_id or payload<>row))then raise exception 'TRACE_CONFLICT';end if;
  insert into atlas_support.traces(trace_id,sequence,user_id,payload)values(p_trace_id,seq,p_user_id,row)on conflict do nothing;
  if found then total:=total+1;end if;
 end loop;
 return total;
end $function$
;

CREATE OR REPLACE FUNCTION public.migo_health_snapshot(p_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
select jsonb_build_object('enabled',c.enabled,'freeOnly',c.free_only,'dailyBudgetUsd',c.daily_budget_usd,
 'reconciliationRequired',exists(select 1 from atlas_ai.requests where (status='uncertain'or(status='reserved'and created_at<clock_timestamp()-interval'2 minutes')) and id<>'e049b673-5b62-424f-901a-1f5e08e671d7'::uuid),
 'siteExhausted',(select count(*)from atlas_ai.requests where day=(clock_timestamp()at time zone'UTC')::date)>=c.site_daily_limit,
 'userAllowed',case when p_user_id is null then null else atlas_ai.is_real_user(p_user_id)end,
 'userExhausted',case when p_user_id is null then null else(select count(*)from atlas_ai.requests where user_id=p_user_id and day=(clock_timestamp()at time zone'UTC')::date)>=c.user_daily_limit end,
 'recentErrors',coalesce((select jsonb_agg(jsonb_build_object('code',payload->>'errorCode','at',created_at))from(select created_at,payload from atlas_support.traces where created_at>clock_timestamp()-interval'5 minutes'and payload->>'errorCode' like'UPSTREAM_%'order by created_at desc limit 10)x),'[]'::jsonb))
from atlas_ai.configuration c where id;
$function$
;

CREATE OR REPLACE FUNCTION public.migo_reserve(p_request_id uuid, p_user_id uuid, p_hash text, p_model text, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  cfg atlas_ai.configuration%rowtype;
  existing atlas_ai.requests%rowtype;
  today date := (clock_timestamp() at time zone 'UTC')::date;
begin
  -- One transaction lock serializes all reservations across Edge instances.
  perform pg_catalog.pg_advisory_xact_lock(53091,1);
  select * into strict cfg from atlas_ai.configuration where id;
  if not cfg.enabled then raise exception 'AI_DISABLED' using errcode='42501'; end if;
  if p_request_id is null or p_user_id is null or p_hash is null
    or p_hash !~ '^[a-f0-9]{64}$' or p_model is null
    or p_kind is null or p_kind not in ('text','vision','research') then
    raise exception 'INVALID_REQUEST' using errcode='22023';
  end if;
  if not atlas_ai.is_real_user(p_user_id) or not coalesce(p_model = any(cfg.allowed_models),false)
    or p_model not like '%:free' then
    raise exception 'NOT_ALLOWED' using errcode='42501';
  end if;
  select * into existing from atlas_ai.requests where id=p_request_id;
  if found then
    if existing.user_id<>p_user_id or existing.request_hash<>p_hash or existing.model<>p_model or existing.kind<>p_kind then
      raise exception 'REQUEST_CONFLICT' using errcode='22023';
    end if;
    return jsonb_build_object('duplicate',true,'status',existing.status);
  end if;
  if exists(select 1 from atlas_ai.requests where status='uncertain'
    or (status='reserved' and created_at<clock_timestamp()-interval '2 minutes')) and id<>'e049b673-5b62-424f-901a-1f5e08e671d7'::uuid then
    raise exception 'RECONCILIATION_REQUIRED' using errcode='42501';
  end if;
  if exists(select 1 from atlas_ai.requests where user_id=p_user_id and status='reserved') then
    raise exception 'RATE_LIMIT' using errcode='P0001';
  end if;
  if exists(select 1 from atlas_ai.requests where user_id=p_user_id and created_at>clock_timestamp()-interval '15 seconds') then
    raise exception 'RATE_LIMIT' using errcode='P0001';
  end if;
  if (select count(*) from atlas_ai.requests where day=today and user_id=p_user_id)>=cfg.user_daily_limit then
    raise exception 'USER_DAILY_LIMIT' using errcode='P0001';
  end if;
  if (select count(*) from atlas_ai.requests where day=today)>=cfg.site_daily_limit then
    raise exception 'SITE_DAILY_LIMIT' using errcode='P0001';
  end if;
  if exists(select 1 from atlas_ai.requests where actual_cost_usd>0) then
    raise exception 'COST_ANOMALY' using errcode='42501';
  end if;
  insert into atlas_ai.requests (id,user_id,request_hash,model,kind)
    values (p_request_id,p_user_id,p_hash,p_model,p_kind);
  return jsonb_build_object('duplicate',false,'status','reserved');
end $function$
;

CREATE OR REPLACE FUNCTION public.migo_support_snapshot(p_user_id uuid, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c atlas_ai.configuration%rowtype;r atlas_ai.requests%rowtype;user_used integer;site_used integer;request_data jsonb;tool_data jsonb;upstream_at timestamptz;upstream_status integer;paid boolean:=false;
begin
 select * into strict c from atlas_ai.configuration where id;
 select count(*) into user_used from atlas_ai.requests where user_id=p_user_id and day=(clock_timestamp()at time zone'UTC')::date;
 select count(*) into site_used from atlas_ai.requests where day=(clock_timestamp()at time zone'UTC')::date;
 select * into r from atlas_ai.requests where user_id=p_user_id and(p_request_id is null or id=p_request_id)order by created_at desc limit 1;
 if r.id is not null then
  if to_regclass('atlas_billing.calls')is not null then
   select created_at,http_status into upstream_at,upstream_status from atlas_billing.calls where request_id=r.id and user_id=p_user_id and round>0 order by round desc limit 1;
  end if;
  request_data:=jsonb_build_object('status',r.status,'at',r.created_at,'upstreamAt',upstream_at,'upstreamStatus',upstream_status);
  select jsonb_build_object('failed',bool_or(payload->>'outcome'='failed'),'at',max(created_at))into tool_data from atlas_support.traces where user_id=p_user_id and payload->>'requestId'=r.id::text and payload->>'stage'='tool_execution'having count(*)>0;
 end if;
 if to_regclass('atlas_billing.policy')is not null then select paid_enabled into paid from atlas_billing.policy where id;end if;
 return jsonb_build_object('enabled',c.enabled,'freeOnly',c.free_only,'dailyBudgetUsd',c.daily_budget_usd,'allowedModels',c.allowed_models,'paidEnabled',paid,
 'supportEnabled',(select enabled from atlas_support.settings where id),
 'userAllowed',atlas_ai.is_real_user(p_user_id),'siteExhausted',site_used>=c.site_daily_limit,'userExhausted',user_used>=c.user_daily_limit,
 'siteRemaining',greatest(0,c.site_daily_limit-site_used),'userRemaining',greatest(0,c.user_daily_limit-user_used),'request',request_data,'tool',tool_data);
end $function$
;
update atlas_ai.configuration set user_daily_limit=10,site_daily_limit=20 where id;
do $verify$
begin
 if not exists(select 1 from atlas_ai.configuration c cross join atlas_billing.policy b
   where c.id and b.id and c.enabled and c.free_only and c.daily_budget_usd=0
   and c.user_daily_limit=10 and c.site_daily_limit=20 and not b.paid_enabled
   and b.request_cap=0 and b.site_daily_cap=0 and b.user_daily_cap=0)
 then raise exception 'FREE_POLICY_VERIFY_FAILED';end if;
end $verify$;
commit;
