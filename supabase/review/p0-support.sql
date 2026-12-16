-- REVIEW ONLY. Not applied. Additive support objects, collection defaults OFF.
begin;
create schema atlas_support;
revoke all on schema atlas_support from public,anon,authenticated;
grant usage on schema atlas_support to service_role;
create table atlas_support.settings(id boolean primary key default true check(id),enabled boolean not null default false);
insert into atlas_support.settings(id) values(true);
create table atlas_support.feedback(
 id uuid primary key,user_id uuid not null,created_at timestamptz not null default clock_timestamp(),
 consented_at timestamptz not null default clock_timestamp(),report jsonb not null check(jsonb_typeof(report)='object'),note text not null check(length(note)<=3000),
 status text not null default 'new' check(status in('new','triaged','in_progress','resolved')),
 badcase boolean not null default false,cause text not null default 'unknown' check(cause in('unknown','network','model','routing','retrieval','tools','quota','protocol','data','security')),
 resolution text not null default '',regression text not null default '',updated_at timestamptz not null default clock_timestamp()
);
create index support_feedback_user_time on atlas_support.feedback(user_id,created_at);
create index support_feedback_time on atlas_support.feedback(created_at);
create index support_feedback_trace on atlas_support.feedback((report->>'traceId'));
create table atlas_support.traces(
 trace_id uuid not null,sequence integer not null check(sequence between 0 and 30),user_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),payload jsonb not null check(jsonb_typeof(payload)='object'),
 primary key(trace_id,sequence)
);
create index support_traces_time on atlas_support.traces(created_at);
create index support_traces_user_trace on atlas_support.traces(user_id,trace_id);
alter table atlas_support.settings enable row level security;
alter table atlas_support.settings force row level security;
alter table atlas_support.feedback enable row level security;
alter table atlas_support.feedback force row level security;
alter table atlas_support.traces enable row level security;
alter table atlas_support.traces force row level security;
revoke all on all tables in schema atlas_support from public,anon,authenticated;
grant select,insert on atlas_support.traces to service_role;
grant select on atlas_support.settings to service_role;

-- Privileged operations need private-table access. Fixed empty search_path,
-- caller's verified auth.uid() and the existing administrator function guard it.
-- No users receive private schema/table access.
create function public.migo_support(p_actor uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare existing atlas_support.feedback%rowtype;result jsonb;feedback_rows jsonb;trace_rows jsonb;report jsonb;k text;
begin
 if coalesce((auth.jwt()->>'is_anonymous')::boolean,false)then raise exception 'AUTH_REQUIRED' using errcode='42501';end if;
 if p_actor is null or auth.uid() is null or auth.uid() is distinct from p_actor then raise exception 'AUTH_REQUIRED' using errcode='42501';end if;
 if p_action='status'then return jsonb_build_object('ready',true,'enabled',(select enabled from atlas_support.settings where id));end if;
 if p_action='feedback' and (select enabled from atlas_support.settings where id) is not true then raise exception 'SUPPORT_DISABLED';end if;
 if p_action='feedback' then
  if p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'CONFIRMATION_REQUIRED';end if;
  if jsonb_typeof(p_data) is distinct from 'object'
     or jsonb_typeof(p_data->'report') is distinct from 'object'
     or coalesce(p_data->>'id','') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
     or (p_data ? 'note' and jsonb_typeof(p_data->'note') is distinct from 'string')
     or length(coalesce(p_data->>'note',''))>3000 then raise exception 'INVALID_REPORT';end if;
  report:=p_data->'report';
  if jsonb_typeof(report->'checks') is distinct from 'array' then raise exception 'INVALID_REPORT';end if;
  if jsonb_array_length(report->'checks')>11 or length(report::text)>12000 then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_array_elements(report->'checks') c
      where jsonb_typeof(c) is distinct from 'object' or jsonb_typeof(c->'name') is distinct from 'string'
         or jsonb_typeof(c->'status') is distinct from 'string') then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_each_text(report)e where e.key in('traceId','requestId')and e.value is not null and e.value!~*'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$')then raise exception 'INVALID_REPORT';end if;
  for k in select jsonb_object_keys(report) loop
   if k<>all(array['schemaVersion','productVersion','traceId','requestId','stage','errorCode','model','durationMs','httpStatus','promptTokens','completionTokens','costUsd','checks','createdAt'])then raise exception 'INVALID_REPORT';end if;
  end loop;
  if exists(select 1 from jsonb_each(report) e where e.key in('productVersion','traceId','requestId','stage','errorCode','model','createdAt')and jsonb_typeof(e.value)not in('string','null'))then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_each(report) e where e.key in('schemaVersion','durationMs','httpStatus','promptTokens','completionTokens','costUsd')and jsonb_typeof(e.value)not in('number','null'))then raise exception 'INVALID_REPORT';end if;
  if report->>'productVersion'!~'^[A-Za-z0-9._-]{1,80}$'or report->>'errorCode'!~'^[A-Z_]{1,64}$'or report->>'stage'<>all(array['health','auth','input','reserve','model_catalog','catalog_read','model_initial','tool_execution','model_final','reply_validation','finalize','request'])then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_array_elements(report->'checks')c where c->>'name'<>all(array['network','backend','auth','model','api','quota','response','retrieval','tools','localTools','feedback'])or c->>'status'<>all(array['pass','fail','unknown','blocked']))then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_array_elements(report->'checks')c where c?'reason'and (jsonb_typeof(c->'reason')<>'string'or c->>'reason'<>all(array['NOT_CHECKED','BROWSER_OFFLINE','HTTP_REACHABLE','FETCH_FAILED','BACKEND_RESPONDED','BACKEND_DEPENDENCY_FAILED','SESSION_VERIFIED','SIGN_IN_REQUIRED','SESSION_REJECTED','CONFIG_READY_NO_INFERENCE','KEY_NOT_CONFIGURED','MODEL_NOT_CONFIGURED','MODEL_NOT_ALLOWED','MODEL_DISABLED','MODEL_NOT_LISTED','MODEL_NOT_FREE','MODEL_CAPABILITY_MISSING','BUDGET_POLICY_BLOCKED','PUBLIC_API_REACHABLE_AUTH_UNTESTED','PUBLIC_API_UNREACHABLE','RECENT_API_RESPONSE','RECENT_API_FAILURE','NO_RECENT_AUTHENTICATED_PROBE','ALLOWANCE_AVAILABLE','ALLOWANCE_EXHAUSTED','USER_NOT_ALLOWED','SNAPSHOT_UNAVAILABLE','NO_REQUEST_EVIDENCE','REQUEST_SUCCEEDED','REQUEST_FAILED','REQUEST_PENDING','TOOL_EXECUTED','TOOL_FAILED','NO_TOOL_EVIDENCE','CATALOG_READABLE','CATALOG_EMPTY','CATALOG_READ_FAILED','LOCAL_SELF_CHECK','SELF_CHECK_FAILED','FEEDBACK_READY','SUPPORT_DISABLED','SUPPORT_NOT_DEPLOYED','DIAGNOSTIC_RATE_LIMITED','LEGACY_HEALTH_ONLY'])))then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_array_elements(report->'checks')c where c?'source'and (jsonb_typeof(c->'source')<>'string'or c->>'source'<>all(array['none','browser_hint','http','auth','database','public_catalog','request_record','local_self_check','edge'])))then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_array_elements(report->'checks')c where c->>'checkedAt'is not null and (jsonb_typeof(c->'checkedAt')<>'string'or c->>'checkedAt'!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$'))then raise exception 'INVALID_REPORT';end if;
  if exists(select 1 from jsonb_array_elements(report->'checks') c where jsonb_typeof(c)<>'object' or exists(select 1 from jsonb_object_keys(c) ck where ck<>all(array['name','status','reason','source','checkedAt'])))then raise exception 'INVALID_REPORT';end if;
  -- Defense in depth against direct RPC calls bypassing browser/proxy redaction.
  if (report::text||coalesce(p_data->>'note','')) ~* '(sk-|sb_secret_|ghp_|github_pat_|Bearer[ ]|eyJ[A-Za-z0-9_-]+[.]|Cookie[ ]*[:=]|password[ ]*[:=]|api[_ -]?key[ ]*[:=])' then raise exception 'INVALID_REPORT';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_actor::text),19013);
  select * into existing from atlas_support.feedback where id=(p_data->>'id')::uuid;
  if found then
   if existing.user_id is distinct from p_actor or existing.report is distinct from report or existing.note is distinct from coalesce(p_data->>'note','')then raise exception 'FEEDBACK_CONFLICT';end if;
   return jsonb_build_object('id',existing.id,'saved',true,'duplicate',true);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(19013,0);
  if(select count(*)from atlas_support.feedback where created_at>clock_timestamp()-interval '1 day')>=500 then raise exception 'RATE_LIMIT';end if;
  if(select count(*)from atlas_support.feedback where user_id=p_actor and created_at>clock_timestamp()-interval '1 day')>=10 then raise exception 'RATE_LIMIT';end if;
  insert into atlas_support.feedback(id,user_id,report,note)values((p_data->>'id')::uuid,p_actor,report,coalesce(p_data->>'note',''));
  return jsonb_build_object('id',p_data->>'id','saved',true);
 end if;
 if public.is_atlas_admin() is not true then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 if p_action='admin-list'then
  if p_data->>'from' is null or p_data->>'to' is null or (p_data->>'to')::date<(p_data->>'from')::date or (p_data->>'to')::date-(p_data->>'from')::date>89 or (p_data->>'to')::date>(clock_timestamp()at time zone'UTC')::date then raise exception 'INVALID_FILTERS';end if;
  select coalesce(jsonb_agg(to_jsonb(x)-'user_id'),'[]')into feedback_rows from(
   select * from atlas_support.feedback f where created_at>=(p_data->>'from')::date and created_at<(p_data->>'to')::date+interval '1 day'
    and(coalesce(p_data->>'version','')=''or f.report->>'productVersion'=p_data->>'version')
    and(coalesce(p_data->>'model','')=''or f.report->>'model'=p_data->>'model')
    and(coalesce(p_data->>'error','')=''or f.report->>'errorCode'=p_data->>'error')
    and(coalesce(p_data->>'traceId','')=''or f.report->>'traceId'=p_data->>'traceId')
   order by created_at desc limit 101)x;
  -- Select full chains for matching events, never pretend a sliced chain is complete.
  with matching as(select distinct t.trace_id from atlas_support.traces t where t.created_at>=(p_data->>'from')::date and t.created_at<(p_data->>'to')::date+interval '1 day'
    and(coalesce(p_data->>'version','')=''or payload->>'productVersion'=p_data->>'version')
    and(coalesce(p_data->>'model','')=''or payload->>'model'=p_data->>'model')
    and(coalesce(p_data->>'error','')=''or payload->>'errorCode'=p_data->>'error')
    and(coalesce(p_data->>'traceId','')=''or t.trace_id::text=p_data->>'traceId'))
  select coalesce(jsonb_agg(to_jsonb(x)-'user_id'),'[]') into trace_rows from(select t.* from atlas_support.traces t join matching m using(trace_id)order by t.created_at,t.sequence limit 1001)x;
  if jsonb_array_length(feedback_rows)>100 or jsonb_array_length(trace_rows)>1000 then raise exception 'REPORT_TOO_LARGE';end if;
  -- A report's traceId is a client claim. Verified linkage also requires ownership.
  select coalesce(jsonb_agg(f||jsonb_build_object('verifiedTraceLink',exists(select 1 from atlas_support.traces t join atlas_support.feedback own on own.id=(f->>'id')::uuid where t.trace_id::text=f->'report'->>'traceId'and t.user_id=own.user_id))),'[]')into feedback_rows from jsonb_array_elements(feedback_rows)f;
  return jsonb_build_object('feedback',feedback_rows,'traces',trace_rows);
 elsif p_action='admin-update'then
  if p_data->>'status'<>all(array['new','triaged','in_progress','resolved'])or p_data->>'cause'<>all(array['unknown','network','model','routing','retrieval','tools','quota','protocol','data','security'])or length(coalesce(p_data->>'resolution',''))>3000 or length(coalesce(p_data->>'regression',''))>3000 then raise exception 'INVALID_UPDATE';end if;
  if(coalesce(p_data->>'resolution','')||coalesce(p_data->>'regression',''))~*'(sk-|sb_secret_|ghp_|github_pat_|Bearer[ ]|Cookie[ ]*[:=]|password[ ]*[:=])'then raise exception 'INVALID_UPDATE';end if;
  update atlas_support.feedback set status=p_data->>'status',badcase=(p_data->>'badcase')::boolean,cause=p_data->>'cause',resolution=coalesce(p_data->>'resolution',''),regression=coalesce(p_data->>'regression',''),updated_at=clock_timestamp()where id=(p_data->>'id')::uuid;
  if not found then raise exception 'NOT_FOUND';end if;
  return '{"saved":true}'::jsonb;
 end if;
 raise exception 'NOT_FOUND';
end $fn$;
revoke all on function public.migo_support(uuid,text,jsonb)from public,anon,authenticated,service_role;
grant execute on function public.migo_support(uuid,text,jsonb)to authenticated;

create function public.migo_diagnostic_write(p_user_id uuid,p_trace_id uuid,p_records jsonb)
returns integer language plpgsql security invoker set search_path=''as $fn$
declare row jsonb; k text;seq integer;total integer:=0;
begin
 if not(select enabled from atlas_support.settings where id)then return 0;end if;
 if p_user_id is null or p_trace_id is null or not coalesce(p_user_id=any(coalesce((select allowed_users from atlas_ai.configuration where id),'{}'::uuid[])),false)then raise exception 'NOT_ALLOWED';end if;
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
end $fn$;
revoke all on function public.migo_diagnostic_write(uuid,uuid,jsonb)from public,anon,authenticated;
grant execute on function public.migo_diagnostic_write(uuid,uuid,jsonb)to service_role;

create function public.migo_health_snapshot(p_user_id uuid default null)
returns jsonb language sql security invoker set search_path=''as $fn$
select jsonb_build_object('enabled',c.enabled,'freeOnly',c.free_only,'dailyBudgetUsd',c.daily_budget_usd,
 'reconciliationRequired',exists(select 1 from atlas_ai.requests where status='uncertain'or(status='reserved'and created_at<clock_timestamp()-interval'2 minutes')),
 'siteExhausted',(select count(*)from atlas_ai.requests where day=(clock_timestamp()at time zone'UTC')::date)>=c.site_daily_limit,
 'userAllowed',case when p_user_id is null then null else coalesce(p_user_id=any(c.allowed_users),false)end,
 'userExhausted',case when p_user_id is null then null else(select count(*)from atlas_ai.requests where user_id=p_user_id and day=(clock_timestamp()at time zone'UTC')::date)>=c.user_daily_limit end,
 'recentErrors',coalesce((select jsonb_agg(jsonb_build_object('code',payload->>'errorCode','at',created_at))from(select created_at,payload from atlas_support.traces where created_at>clock_timestamp()-interval'5 minutes'and payload->>'errorCode' like'UPSTREAM_%'order by created_at desc limit 10)x),'[]'::jsonb))
from atlas_ai.configuration c where id;
$fn$;
revoke all on function public.migo_health_snapshot(uuid)from public,anon,authenticated;
grant execute on function public.migo_health_snapshot(uuid)to service_role;
-- Service-only, read-only narrow snapshot. Never returns user identities or raw content.
create function public.migo_support_snapshot(p_user_id uuid,p_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path=''as $fn$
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
 'userAllowed',coalesce(p_user_id=any(c.allowed_users),false),'siteExhausted',site_used>=c.site_daily_limit,'userExhausted',user_used>=c.user_daily_limit,
 'siteRemaining',greatest(0,c.site_daily_limit-site_used),'userRemaining',greatest(0,c.user_daily_limit-user_used),'request',request_data,'tool',tool_data);
end $fn$;
revoke all on function public.migo_support_snapshot(uuid,uuid)from public,anon,authenticated;
grant execute on function public.migo_support_snapshot(uuid,uuid)to service_role;


-- Explicit maintenance only. No cron is installed. Unresolved billing traces stay.
grant select,delete on atlas_support.feedback to service_role;
grant delete on atlas_support.traces to service_role;
create function public.migo_support_prune()
returns jsonb language plpgsql security invoker set search_path=''as $fn$
declare feedback_count integer;trace_count integer;
begin
 delete from atlas_support.feedback where created_at<clock_timestamp()-interval'90 days';
 get diagnostics feedback_count=row_count;
 delete from atlas_support.traces t where t.created_at<clock_timestamp()-interval'90 days'
  and not exists(select 1 from atlas_ai.requests r where r.id::text=t.payload->>'requestId'and r.status in('uncertain','reserved'));
 get diagnostics trace_count=row_count;
 return jsonb_build_object('feedback',feedback_count,'traces',trace_count);
end $fn$;
revoke all on function public.migo_support_prune()from public,anon,authenticated;
grant execute on function public.migo_support_prune()to service_role;

commit;
