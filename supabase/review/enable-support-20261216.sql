-- REVIEW ONLY, 2026-12-16. Run separately AFTER schema/function/frontend acceptance.
-- Enables feedback reception only; never enables AI or modifies models, budgets or users.
begin;
do $guard$
begin
 if to_regclass('atlas_support.settings') is null then raise exception 'SUPPORT_SCHEMA_MISSING';end if;
 if not exists(select 1 from atlas_ai.configuration where id and free_only and daily_budget_usd=0
   and cardinality(allowed_users)=1 and cardinality(allowed_models)>0
   and user_daily_limit<=5 and site_daily_limit<=5
   and not exists(select 1 from unnest(allowed_models)m where m not like '%:free'))then
  raise exception 'FREE_ONLY_POLICY_CHANGED';end if;
 if not exists(select 1 from atlas_billing.policy where id and not paid_enabled)then
  raise exception 'PAID_POLICY_CHANGED';end if;
 if(select count(*)from atlas_support.settings where id)<>1 then raise exception 'SUPPORT_SETTINGS_INVALID';end if;
 update atlas_support.settings set enabled=true where id;
end $guard$;
commit;