-- REVIEW ONLY: do not execute until the owner approves this exact SQL.
-- Additive analytics objects only. Does not alter auth, minerals, favorites, AI quota or administrator permissions.
begin;
create schema atlas_analytics;
revoke all on schema atlas_analytics from public,anon,authenticated;
grant usage on schema atlas_analytics to service_role,authenticated;
create table atlas_analytics.settings(
 id boolean primary key default true check(id),
 enabled boolean not null default false,
 per_minute_limit integer not null default 120 check(per_minute_limit between 20 and 1000),
 daily_limit integer not null default 20000 check(daily_limit between 100 and 100000),
 last_pruned date
);
insert into atlas_analytics.settings(id) values(true);
create table atlas_analytics.excluded_users(
 user_id uuid primary key, reason text not null check(reason in ('administrator-at-install','admin-defined'))
);
-- Copies IDs into an ANALYTICS exclusion list; grants no role or admin permission.
insert into atlas_analytics.excluded_users(user_id,reason)
 select user_id,'administrator-at-install' from atlas_private.administrators;
create table atlas_analytics.events(
 id uuid primary key,
 received_at timestamptz not null default clock_timestamp(),
 visitor_key text not null check(visitor_key ~ '^[a-f0-9]{64}$'),
 session_key text not null check(session_key ~ '^[a-f0-9]{64}$'),
 user_id uuid,
 name text not null check(name in ('page_view','auth_identified','map_explore','mineral_view','search','filter','favorite','myth_view','agent_submit','agent_result','agent_tool','agent_task_feedback','session_heartbeat')),
 props jsonb not null check(jsonb_typeof(props)='object' and octet_length(props::text)<=2000),
 utm jsonb not null check(jsonb_typeof(utm)='object'),
 is_test boolean not null default false
);
create index analytics_events_time on atlas_analytics.events(received_at);
create index analytics_events_user_time on atlas_analytics.events(user_id,received_at);
create index analytics_events_visitor_time on atlas_analytics.events(visitor_key,received_at);
create table atlas_analytics.rate_buckets(
 key text not null check(key ~ '^[a-f0-9]{64}$'),minute timestamptz not null,
 count integer not null check(count>=0),primary key(key,minute)
);
create table atlas_analytics.agent_spans(
 id bigint generated always as identity primary key,
 request_id uuid not null,user_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 kind text not null check(kind in ('tool','error')),
 tool text check(tool in ('search_minerals','get_mineral_record')),
 outcome text not null check(outcome in ('succeeded','failed','empty')),
 error_code text check(error_code ~ '^[A-Z_]{1,64}$'),
 duration_ms integer check(duration_ms between 0 and 120000)
);
create index analytics_spans_request on atlas_analytics.agent_spans(request_id,created_at);
create index analytics_spans_time on atlas_analytics.agent_spans(created_at);
alter table atlas_analytics.settings enable row level security;
alter table atlas_analytics.settings force row level security;
alter table atlas_analytics.excluded_users enable row level security;
alter table atlas_analytics.excluded_users force row level security;
alter table atlas_analytics.events enable row level security;
alter table atlas_analytics.events force row level security;
alter table atlas_analytics.rate_buckets enable row level security;
alter table atlas_analytics.rate_buckets force row level security;
alter table atlas_analytics.agent_spans enable row level security;
alter table atlas_analytics.agent_spans force row level security;
revoke all on all tables in schema atlas_analytics from public,anon,authenticated;
revoke all on all sequences in schema atlas_analytics from public,anon,authenticated;
grant select,insert,update,delete on all tables in schema atlas_analytics to service_role;
grant usage,select on all sequences in schema atlas_analytics to service_role;

create function public.analytics_prune() returns boolean language plpgsql security invoker set search_path='' as $$
begin
 delete from atlas_analytics.events where received_at<clock_timestamp()-interval '90 days';
 delete from atlas_analytics.agent_spans where created_at<clock_timestamp()-interval '90 days';
 delete from atlas_analytics.rate_buckets where minute<clock_timestamp()-interval '2 days';
 update atlas_analytics.settings set last_pruned=(clock_timestamp() at time zone 'UTC')::date where id;
 return true;
end $$;

create function public.analytics_ingest(p_visitor text,p_session text,p_user_id uuid,p_events jsonb,p_utm jsonb,p_is_test boolean,p_rate_key text)
returns integer language plpgsql security invoker set search_path='' as $$
declare cfg atlas_analytics.settings; bucket timestamptz; current_count integer; accepted integer; new_count integer;
begin
 perform pg_catalog.pg_advisory_xact_lock(53091,2);
 select * into strict cfg from atlas_analytics.settings where id;
 if not cfg.enabled then raise exception 'ANALYTICS_DISABLED' using errcode='42501';end if;
 if p_visitor is null or p_visitor!~'^[a-f0-9]{64}$' or p_session is null or p_session!~'^[a-f0-9]{64}$' or p_rate_key is null or p_rate_key!~'^[a-f0-9]{64}$' or p_is_test is null
 or p_events is null or jsonb_typeof(p_events)<>'array' or jsonb_array_length(p_events) not between 1 and 20
 or p_utm is null or jsonb_typeof(p_utm)<>'object' or octet_length(p_utm::text)>256 then raise exception 'INVALID_BATCH' using errcode='22023';end if;
 if cfg.last_pruned is distinct from (clock_timestamp() at time zone 'UTC')::date then perform public.analytics_prune();end if;
 bucket=date_trunc('minute',clock_timestamp());
 insert into atlas_analytics.rate_buckets(key,minute,count) values(p_rate_key,bucket,jsonb_array_length(p_events))
 on conflict(key,minute) do update set count=atlas_analytics.rate_buckets.count+excluded.count returning count into current_count;
 if current_count>cfg.per_minute_limit then raise exception 'ANALYTICS_RATE_LIMIT' using errcode='54000';end if;
 select count(*) into new_count from (select distinct (v->>'id')::uuid as id from jsonb_array_elements(p_events) v) incoming where not exists(select 1 from atlas_analytics.events stored where stored.id=incoming.id);
 if (select count(*) from atlas_analytics.events where received_at>=date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC')+new_count>cfg.daily_limit then raise exception 'ANALYTICS_DAILY_LIMIT' using errcode='54000';end if;
 insert into atlas_analytics.events(id,visitor_key,session_key,user_id,name,props,utm,is_test)
 select (v->>'id')::uuid,p_visitor,p_session,p_user_id,v->>'name',v->'props',p_utm,
   p_is_test or exists(select 1 from atlas_analytics.excluded_users where user_id=p_user_id)
 from jsonb_array_elements(p_events) v on conflict(id) do nothing;
 get diagnostics accepted=row_count;
 return accepted;
end $$;

create function public.analytics_agent_span(p_request_id uuid,p_user_id uuid,p_kind text,p_tool text,p_outcome text,p_error_code text,p_duration_ms integer)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from atlas_analytics.settings where id and enabled) then return false;end if;
 if not exists(select 1 from atlas_ai.requests where id=p_request_id and user_id=p_user_id) then return false;end if;
 -- Existing requests are authoritative; no replacement inference ledger or raw prompts.
 if (select count(*) from atlas_analytics.agent_spans where request_id=p_request_id)>=8 then return false;end if;
 insert into atlas_analytics.agent_spans(request_id,user_id,kind,tool,outcome,error_code,duration_ms)
 values(p_request_id,p_user_id,p_kind,p_tool,p_outcome,p_error_code,p_duration_ms);
 return true;
end $$;

create function public.analytics_snapshot(p_from date,p_to date) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>89 or p_to>(clock_timestamp() at time zone 'UTC')::date then raise exception 'INVALID_RANGE' using errcode='22023';end if;
 select jsonb_build_object(
  'enabled',(select enabled from atlas_analytics.settings where id),
  'events',coalesce((select jsonb_agg(to_jsonb(e)) from (
   select e.*,e.is_test or exists(select 1 from atlas_analytics.excluded_users x where x.user_id=e.user_id) as excluded
   from atlas_analytics.events e where received_at>=((p_from-29)::timestamp at time zone 'UTC')
    and received_at<((p_to+8)::timestamp at time zone 'UTC') and received_at>=clock_timestamp()-interval '90 days'
   order by received_at limit 20001) e),'[]'::jsonb),
  'registrations','[]'::jsonb,
  'ai',coalesce((select jsonb_agg(to_jsonb(r)) from (
   select r.id,r.user_id,r.created_at,r.status,r.prompt_tokens,r.completion_tokens,r.actual_cost_usd,r.latency_ms,r.provider_calls,
    exists(select 1 from atlas_analytics.excluded_users x where x.user_id=r.user_id) as is_test
   from atlas_ai.requests r where created_at>= (p_from::timestamp at time zone 'UTC') and created_at<((p_to+1)::timestamp at time zone 'UTC')
   order by created_at limit 20001) r),'[]'::jsonb),
  'spans',coalesce((select jsonb_agg(to_jsonb(s)) from (
   select s.*,exists(select 1 from atlas_analytics.excluded_users x where x.user_id=s.user_id) as is_test
   from atlas_analytics.agent_spans s where created_at>= (p_from::timestamp at time zone 'UTC') and created_at<((p_to+1)::timestamp at time zone 'UTC')
   order by created_at limit 20001) s),'[]'::jsonb)
 ) into result;
 return result;
end $$;

-- Narrow Auth lookup: the only new SECURITY DEFINER is private and checks the real caller.
-- Does NOT grant SELECT on auth.users to any application role.
create function atlas_analytics.read_accounts(p_to date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_atlas_admin() then raise exception 'ADMIN_REQUIRED' using errcode='42501';end if;
 if p_to is null or p_to>(clock_timestamp() at time zone 'UTC')::date then raise exception 'INVALID_RANGE';end if;
 select coalesce(jsonb_agg(to_jsonb(u)),'[]'::jsonb) into result from (
  select u.id,u.created_at,exists(select 1 from atlas_analytics.excluded_users x where x.user_id=u.id) as is_test
  from auth.users u where u.created_at<((p_to+1)::timestamp at time zone 'UTC') order by u.created_at limit 20001
 ) u;
 return result;
end $$;
create function public.analytics_accounts(p_to date) returns jsonb
language sql security invoker set search_path='' as $$select atlas_analytics.read_accounts(p_to)$$;
revoke all on function atlas_analytics.read_accounts(date) from public,anon,authenticated,service_role;
revoke all on function public.analytics_accounts(date) from public,anon,authenticated,service_role;
grant execute on function atlas_analytics.read_accounts(date) to authenticated;
grant execute on function public.analytics_accounts(date) to authenticated;

create function public.analytics_set_exclusion(p_user_id uuid,p_excluded boolean) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if p_user_id is null or p_excluded is null then raise exception 'INVALID_EXCLUSION';end if;
 if p_excluded then insert into atlas_analytics.excluded_users values(p_user_id,'admin-defined') on conflict(user_id) do nothing;
 else delete from atlas_analytics.excluded_users where user_id=p_user_id;end if;
 return true;
end $$;

revoke all on function public.analytics_prune() from public,anon,authenticated;
revoke all on function public.analytics_ingest(text,text,uuid,jsonb,jsonb,boolean,text) from public,anon,authenticated;
revoke all on function public.analytics_agent_span(uuid,uuid,text,text,text,text,integer) from public,anon,authenticated;
revoke all on function public.analytics_snapshot(date,date) from public,anon,authenticated;
revoke all on function public.analytics_set_exclusion(uuid,boolean) from public,anon,authenticated;
grant execute on function public.analytics_prune() to service_role;
grant execute on function public.analytics_ingest(text,text,uuid,jsonb,jsonb,boolean,text) to service_role;
grant execute on function public.analytics_agent_span(uuid,uuid,text,text,text,text,integer) to service_role;
grant execute on function public.analytics_snapshot(date,date) to service_role;
grant execute on function public.analytics_set_exclusion(uuid,boolean) to service_role;
commit;
