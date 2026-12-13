-- Preserve records and finish capability; disable new reservations and periodic outbound work.
begin;
update atlas_billing.policy set reconciliation_enabled=false,reservations_enabled=false,nonce_hash=null,nonce_until=null where id;
select cron.unschedule(jobid)from cron.job where jobname='migo-billing-reconcile';
revoke execute on function public.migo_billing_tick() from public,anon,authenticated,service_role;
-- Restore old Agent v4/front-end release. Keep billing service finish available for in-flight writes.
commit;
