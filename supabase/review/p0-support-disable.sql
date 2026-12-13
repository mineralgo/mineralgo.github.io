-- REVIEW ONLY. Disable support, preserve all data and original AI safeguards.
begin;
update atlas_support.settings set enabled=false where id;
revoke execute on function public.migo_support(uuid,text,jsonb) from authenticated;
revoke execute on function public.migo_diagnostic_write(uuid,uuid,jsonb) from service_role;
revoke execute on function public.migo_health_snapshot(uuid) from service_role;
revoke execute on function public.migo_support_prune() from service_role;
commit;
-- Separately restore previous frontend/backend builds. No DROP or DELETE.
