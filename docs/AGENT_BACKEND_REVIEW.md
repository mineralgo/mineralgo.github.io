# Migo backend implementation and database review

For the later user-authorized JWT compatibility change and owner-only trial activation, see [current trial status](AI_OWNER_TRIAL.md). The original migration/backup scope described below remains unchanged.

Status: implemented and tested locally; the user-approved quota migration is now applied, **AI remains disabled, no Edge/frontend deployment or real model requests**. See [the execution receipt](AGENT_MIGRATION_RECEIPT.md). Default frontend mode remains Mock. This extends the existing atlas; it does not replace the site or modify its mineral data.

## Implemented request path

`src/agent/provider.js` keeps recognized, deterministic catalog operations local. Unexplained words (for example an unsupported country) route to the model instead of silently discarding that condition. Manual map/catalog/favorite operations never use AI quota.

In remote mode the browser obtains its existing Supabase user session and calls the fixed `migo-agent` Edge endpoint. It never accepts or transmits an OpenRouter key. Image/context submission is disclosed in the UI. Text, history, images and previous record IDs are bounded. A user-scoped, context-scoped in-memory text cache lasts at most ten minutes and is cleared on account change; images are never cached. No browser persistence or long-term memory is introduced. Stale/aborted responses cannot change the map after an account change. Failures do not auto retry.

The Edge handler requires the exact MineralGo origin, POST/JSON and a real non-anonymous user verified by Supabase Auth `/auth/v1/user`. Client-supplied model, user ID, system messages, code and SQL are rejected. User metadata does not authorize anything. Server keys are read only from server environment variables. New named secret/publishable key dictionaries are supported, with legacy environment fallback; secret keys are used on the `apikey` header, not masqueraded as user JWTs.

Before catalog reads or inference, a service-only RPC atomically checks the user/model trial allowlists, a 15-second request interval, no other active request, 5 requests/user/UTC day and 100 requests/site/UTC day. Each request can make at most two inference calls (read-only tool selection then structured answer), each with at most 900 output tokens. Actual provider call count, aggregate tokens, cost and latency are recorded separately. Failed attempts count toward the request allowance. Duplicate request IDs never repeat inference. Pending/uncertain accounting is not automatically released to make room for more calls.

Server-controlled text, vision and research model IDs are switchable. This increment deliberately permits only explicit `:free` model IDs: checks current model metadata, all listed prices equal zero, tool/structured-output capabilities and vision input support. The request also caps provider prompt/completion/request/image prices at zero and disables provider fallbacks. No paid fallback, router auto-selection, model ranking decision or paid activation is included. A later paid rollout needs a separately reviewed cost-reservation design; these SQL constraints cannot be changed from the browser.

The catalog is read under the user's RLS token, never with the service key. Existing retrieval is reused. The model gets bounded evidence and may invoke only `search_minerals` and `get_mineral_record`; no external URLs or arbitrary SQL/code. Returned record IDs/actions must reference detailed evidence actually supplied or retrieved. Map/detail tools run through the existing validated UI interface. A favorite proposal requires a separate confirmation and the existing authenticated favorite hook/RLS. No Edge favorite write exists.

Images are limited to 5 MB, PNG/JPEG/WebP signature and image-header dimensions up to 20 megapixels and 16,384 pixels/side. The server does not fully decode image pixels; the browser additionally uses `createImageBitmap`. No image file or prompt is stored in SQL. Image answers append a mandatory uncertainty/physical-testing notice, and catalog localities do not establish specimen origin, authenticity or value. Actual recognition quality still needs real labeled-image evaluation.

Total request timeout is 25 seconds; browser timeout is 28 seconds. A short separate audit-finalization timeout is used after failures. Unknown usage remains null; it is not invented as zero. Positive reported cost or an uncertain audit disables AI in SQL. A failed finalization keeps the reservation and returns an error; a stale reservation blocks subsequent inference pending reconciliation.

## Complete proposed SQL and exact scope

Review the complete files:

- `supabase/review/agent-quota.sql` — transaction containing the additive proposal.
- `supabase/review/disable-agent.sql` — preferred rollback that preserves audit records.

The proposal creates exactly:

1. Private schema `atlas_ai`.
2. Private `configuration` table, one initial row: disabled, free-only, zero-dollar budget, 5 user requests/day, 100 site requests/day, empty user/model allowlists.
3. Private `requests` table and two indexes: request ID, user ID, request hash, model/task, UTC day/status, actual tokens/cost/latency/provider calls. No raw prompt, image, email, password or answer content.
4. Public RPCs `migo_reserve` and `migo_finish`, both **SECURITY INVOKER**, empty search path, executable only by `service_role`.

RLS is enabled and forced on both private tables, with no ordinary-user policies or grants. Schema access is revoked from PUBLIC/anon/authenticated. No new administrator identity or permission is added. The service role gets only the new schema/table/function permissions it needs.

There is no DELETE, DROP, TRUNCATE, CREATE OR REPLACE, alteration of business columns/policies/triggers, user foreign key/cascade, auth setting change, or modification to the administrator list or publication settings. Existing namespace/object conflicts fail the transaction. Normal runtime UPDATEs affect only the new AI tables. No existing user, mineral, story, favorite or marketplace row is referenced by DML.

The exact SQL was approved and applied through the migration tool as `20261130174532_migo_ai_quota_disabled_by_default`. Its hash and actual execution checks are recorded in the execution receipt. The matching migration file uses the actual database history version; the review copy remains an immutable approval artifact and must not be reapplied. No reviewed SQL was silently changed.

## Verification and backup gate

The local Node suite has 53 passing checks (including nested SQL checks). PostgreSQL/PGlite checks cover RLS/grants, forged allowlist membership, duplicate IDs, user/global quotas, queued overlapping reservations, UTC reset, owner-bound finalization, unknown/positive costs, non-destructive rollback and unchanged synthetic business rows. PGlite uses one database connection; this is not a production multi-session load test. Handler tests use fake Auth/OpenRouter/RPC responses and do not measure real model accuracy, latency or cost. Browser checks cover default Mock at four sizes and simulated remote mode on phone/desktop.

Pre-migration aggregate read-only audit: 114 minerals, one user, two favorites, marketplace disabled, no `atlas_ai` schema. Original ten business-table content fingerprints/counts match the previously recorded baseline. The existing logical snapshot's SHA256 matches its previously verified artifact. Its original validation normalized JSON numeric scale; raw JSON round-tripping can format numeric values differently and is not used as evidence of a database change. Post-migration checks preserved all eleven existing business tables and their security/structure fingerprints; the new AI schema is present and disabled.

Automatic approval rejected a new complete business-table export because it could copy non-public profiles/favorites. No new full export was performed and the rejection was not bypassed. The permitted alternative is existing verified backup plus aggregate fingerprints. Existing backup coverage excludes later `atlas_settings`, passwords, sessions, identities, storage and a full database/schema restore. Do not claim a fresh full backup or tested disaster recovery. Before executing, review this coverage with the user and confirm the additive-only scope is acceptable; if fuller export is required, obtain explicit authorization for that exact sensitive local copy first.

Immediately before any approved execution: recheck namespace/function-name absence, the approved SQL hash, source/production branch, existing row counts/fingerprints, RLS/grants, available backup evidence and rollback text. Execute no business DML. Afterwards compare fingerprints and grants again, verify disabled/free-only/empty allowlist defaults and deny ordinary roles. Never mark migration done without the actual tool result.

## Rollback and deployment gates

Rollback first sets AI disabled and revokes the reservation RPC from service_role. Keep the finish RPC available for in-flight reconciliation; retain request/audit tables. Set `MIGO_ENABLED=false`, restore frontend Mock, and if necessary revert the frontend commit. No table/schema drop is part of the rollback. Reenabling after rollback requires reviewing reservations and restoring the exact reservation grant explicitly.

The SQL and documented backup scope have been approved. Deployment still requires secure `OPENROUTER_API_KEY` setup, free-call authorization, reviewed model selection and live tests. Installed configuration remains disabled and allowlists empty. Keep gateway JWT verification enabled for the initial deployment and independently verify the user inside the handler. Inspect the project's signing-key compatibility before deploying; do not silently disable gateway verification to fix an authentication error.

Real model selection/evaluation, live Edge deployment, real quota/RLS checks, physical iOS/Android tests, IP reference artwork, product feedback/statistics UI, consent-based long-term preferences and final production release remain pending. Keep both repositories/sites. No purchase or subscription was made.

Primary references: [Supabase secrets](https://supabase.com/docs/guides/functions/secrets), [API key migration](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys), [OpenRouter tool calling](https://openrouter.ai/docs/guides/features/tool-calling), [structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs), [free variants](https://openrouter.ai/docs/guides/routing/model-variants/free), [provider price caps](https://openrouter.ai/docs/guides/routing/provider-selection).
