# MineralGo analytics

Consent-based product analytics and an independent administrator dashboard at /#/admin/analytics. The browser never receives service secrets. No chat/search text, photos, email or map coordinates are included in event properties.

## Components

- src/analytics: strict event schema, bounded in-memory queue, first-touch UTM, UTC metrics and CSV.
- AnalyticsPrivacy: opt-in, withdrawal, DNT/GPC and browser storage failure handling.
- AnalyticsDashboard: Auth and administrator UI gate; server repeats authorization.
- atlas-analytics Edge: Auth validation, administrator RPC, bounded snapshots, aggregate-only reports.
- atlas_analytics private tables: FORCE RLS and explicit grants; schema reviewed separately.
- Existing atlas_ai.requests remains the cost/request ledger; optional agent_spans contains only bounded tool/error metadata.

## Deployment

Production Pages explicitly builds with VITE_ANALYTICS_ENABLED=true. Collection also requires the private database switch and ANALYTICS_ENABLED=true in Supabase Secrets, plus a dedicated ANALYTICS_HASH_SECRET (32+ characters). MIGO_ANALYTICS_ENABLED enables the optional server telemetry. Never commit the secret values or put them into VITE variables.

Only users who allow analytics are tracked by the client. Existing AI security/cost auditing is independent. Admin/test accounts are excluded from default reports. The dashboard never substitutes fixtures for missing production data.

## Definitions and limits

DAU/WAU/MAU deduplicate signed-in users over UTC days; anonymous visitor devices are separate. D1/D7 use mature exact-calendar-day registration cohorts. Active time is heartbeat-based, not total page-open time. Ordered conversion is same-browser and consent-limited. Request success, client flow success and self-reported task completion are separate metrics.

The MVP refuses reports exceeding its 20,000-row-per-kind safe bound instead of silently truncating. Unknown usage is null, not zero. Raw events use a 90-day reporting window; expired rows are removed on collection or administrator cleanup. Browser events are not authoritative for billing or permissions.

## Verification

npm test runs isolated logic, proxy and PGlite permission/accounting tests. The optional scripts/check-analytics-browser.mjs uses an existing local Playwright/Edge installation and intercepts all remote calls; fixture percentages are not real product metrics. Internal production audit evidence and private Secrets files stay outside the public release.

Test filtering also excludes anonymous events sharing a known test visitor ID within 30 minutes of a test event. Other authenticated accounts, other visitor IDs and anonymous times outside that window remain separate. This is a conservative reporting rule, not a claim to identify natural people; raw rows are preserved.
