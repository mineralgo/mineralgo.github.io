-- For an existing installation with collection disabled. All privileges are preserved.
begin;
do $guard$
begin
 if (select enabled from atlas_support.settings where id) is distinct from false
    or exists(select from atlas_support.feedback) or exists(select from atlas_support.traces) then
   raise exception 'SUPPORT_STATE_CHANGED';
 end if;
 if not exists (
  select 1 from pg_proc p where p.oid='public.migo_support(uuid,text,jsonb)'::regprocedure
  and p.prosecdef and pg_get_userbyid(p.proowner)='postgres'
  and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='771e712375eba0b2e0aec981cbfbca50c7bdadece4d04048a881054580ee35bf'
  and has_function_privilege('authenticated',p.oid,'EXECUTE')
  and not has_function_privilege('anon',p.oid,'EXECUTE')
  and not has_function_privilege('service_role',p.oid,'EXECUTE')
 ) then raise exception 'SUPPORT_BASE_CHANGED';end if;
end $guard$;
create or replace function public.migo_support(p_actor uuid,p_action text,p_data jsonb)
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
do $verify$
begin
 if (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_proc
     where oid='public.migo_support(uuid,text,jsonb)'::regprocedure) is distinct from '6bb82a25985c36f0240f8d790afd1f6b340f93eba99dc8333c4c4e4c57b3513a' then
   raise exception 'SUPPORT_VERIFY_FAILED';
 end if;
end $verify$;
commit;
