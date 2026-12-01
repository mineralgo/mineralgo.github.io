-- User authorized collection on 2026-12-01. Run only after backend/Secrets and frontend are verified.
update atlas_analytics.settings set enabled=true where id=true and enabled=false returning id,enabled,per_minute_limit,daily_limit;
