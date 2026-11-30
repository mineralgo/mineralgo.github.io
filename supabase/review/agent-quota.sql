-- REVIEW ONLY. Not an applied migration. No existing business object is changed.
begin;
-- Fail on pre-existing namespace; never overwrite an unknown deployment.
create schema atlas_ai;
revoke all on schema atlas_ai from public, anon, authenticated;
grant usage on schema atlas_ai to service_role;

create table atlas_ai.configuration (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  free_only boolean not null default true check (free_only),
  user_daily_limit integer not null default 5 check (user_daily_limit between 1 and 100),
  site_daily_limit integer not null default 100 check (site_daily_limit between 1 and 10000),
  daily_budget_usd numeric(14,8) not null default 0 check (daily_budget_usd = 0),
  allowed_users uuid[] not null default '{}',
  allowed_models text[] not null default '{}'
);
insert into atlas_ai.configuration (id) values (true);

create table atlas_ai.requests (
  id uuid primary key,
  user_id uuid not null,
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  model text not null check (length(model) between 1 and 200),
  kind text not null check (kind in ('text','vision','research')),
  created_at timestamptz not null default clock_timestamp(),
  day date not null default ((clock_timestamp() at time zone 'UTC')::date),
  status text not null default 'reserved' check (status in ('reserved','succeeded','failed','uncertain')),
  finished_at timestamptz,
  prompt_tokens integer check (prompt_tokens >= 0),
  completion_tokens integer check (completion_tokens >= 0),
  actual_cost_usd numeric(14,8) check (actual_cost_usd >= 0),
  provider_calls integer not null default 0 check (provider_calls between 0 and 2),
  latency_ms integer check (latency_ms >= 0)
);
create index atlas_ai_requests_user_day on atlas_ai.requests (user_id,day);
create index atlas_ai_requests_day on atlas_ai.requests (day);
alter table atlas_ai.configuration enable row level security;
alter table atlas_ai.configuration force row level security;
alter table atlas_ai.requests enable row level security;
alter table atlas_ai.requests force row level security;
revoke all on all tables in schema atlas_ai from public,anon,authenticated;
grant select,insert,update on all tables in schema atlas_ai to service_role;
-- No user FK/cascade, auth trigger, business policy or administrator row changes.

create function public.migo_reserve(
  p_request_id uuid, p_user_id uuid, p_hash text, p_model text, p_kind text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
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
  if not coalesce(p_user_id = any(cfg.allowed_users),false) or not coalesce(p_model = any(cfg.allowed_models),false)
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
    or (status='reserved' and created_at<clock_timestamp()-interval '2 minutes')) then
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
end $$;

create function public.migo_finish(
  p_request_id uuid, p_user_id uuid, p_status text,
  p_prompt_tokens integer, p_completion_tokens integer,
  p_actual_cost_usd numeric, p_latency_ms integer, p_provider_calls integer
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(53091,1);
  if p_status is null or p_status not in ('succeeded','failed','uncertain') then
    raise exception 'INVALID_STATUS' using errcode='22023';
  end if;
  update atlas_ai.requests set status=p_status,finished_at=clock_timestamp(),
    prompt_tokens=p_prompt_tokens,completion_tokens=p_completion_tokens,
    actual_cost_usd=p_actual_cost_usd,latency_ms=p_latency_ms,provider_calls=p_provider_calls
    where id=p_request_id and user_id=p_user_id and status='reserved';
  if not found then return false; end if;
  if p_actual_cost_usd>0 or p_status='uncertain' then update atlas_ai.configuration set enabled=false where id; end if;
  return true;
end $$;

revoke all on function public.migo_reserve(uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.migo_finish(uuid,uuid,text,integer,integer,numeric,integer,integer) from public,anon,authenticated;
grant execute on function public.migo_reserve(uuid,uuid,text,text,text) to service_role;
grant execute on function public.migo_finish(uuid,uuid,text,integer,integer,numeric,integer,integer) to service_role;
commit;
