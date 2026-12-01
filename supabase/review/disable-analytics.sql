-- Non-destructive rollback: new telemetry retained; existing business and AI quota untouched.
begin;
update atlas_analytics.settings set enabled=false where id;
revoke execute on function public.analytics_ingest(text,text,uuid,jsonb,jsonb,boolean,text) from service_role;
revoke execute on function public.analytics_agent_span(uuid,uuid,text,text,text,text,integer) from service_role;
commit;
