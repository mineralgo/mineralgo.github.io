-- Optional hosted scheduler. Installed paused. Never stores OpenRouter keys in SQL.
begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create function public.migo_billing_tick()
returns bigint language plpgsql security invoker set search_path=''as $fn$
declare b atlas_billing.policy%rowtype;nonce text;job bigint;
begin
 perform pg_catalog.pg_advisory_xact_lock(53091,2);
 select * into strict b from atlas_billing.policy where id for update;
 -- Expired in-flight model calls become unknown; never retry inference.
 update atlas_billing.calls set status='unknown',billing_status='needs_attention',error_code='RECEIPT_WRITE_FAILED'
 where status='started'and created_at<clock_timestamp()-interval '2 minutes';
 if not b.reconciliation_enabled or b.paused_until>clock_timestamp()or b.last_tick>clock_timestamp()-interval '4 minutes'then return null;end if;

 if not exists(select 1 from atlas_billing.calls where billing_status='pending'and attempts<8 and next_attempt<=clock_timestamp()and(lease_until is null or lease_until<clock_timestamp()))then return null;end if;
 nonce:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 update atlas_billing.policy set nonce_hash=encode(sha256(convert_to(nonce,'UTF8')),'hex'),nonce_until=clock_timestamp()+interval '2 minutes',last_tick=clock_timestamp()where id;
 select net.http_post(url:='https://xmejqnlituqhrvielcgu.supabase.co/functions/v1/migo-billing/tick',
  headers:='{"Content-Type":"application/json"}'::jsonb,body:=jsonb_build_object('nonce',nonce),timeout_milliseconds:=30000)into job;
 return job;
end $fn$;
revoke all on function public.migo_billing_tick()from public,anon,authenticated,service_role;
select cron.schedule('migo-billing-reconcile','*/5 * * * *','select public.migo_billing_tick();');
commit;
