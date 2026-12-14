-- REVIEW ONLY. Execute only after explicit deployment/key/owner trial approval.
begin;
do $guard$
declare cfg atlas_ai.configuration%rowtype;owner_id uuid;
begin
 select id into strict owner_id from auth.users where lower(email)='moru6430@gmail.com';
 select * into strict cfg from atlas_ai.configuration where id for update;
 if cfg.enabled or not cfg.free_only or cfg.daily_budget_usd<>0 or cfg.user_daily_limit<>5 or cfg.site_daily_limit<>5
  or cardinality(cfg.allowed_users)<>1 or not coalesce(owner_id=any(cfg.allowed_users),false)
  or not coalesce('nvidia/nemotron-3.5-super-vl:free'=any(cfg.allowed_models),false)
  or exists(select 1 from atlas_billing.policy where paid_enabled or not reservations_enabled)
  or(select count(*)from atlas_ai.requests where day=(clock_timestamp()at time zone'UTC')::date)>0
 then raise exception 'TRIAL_PRECONDITION_CHANGED';end if;
 update atlas_ai.configuration set enabled=true where id;
end $guard$;
commit;
-- Cleanup/abort after the bounded trial: UPDATE atlas_ai.configuration SET enabled=false WHERE id;
