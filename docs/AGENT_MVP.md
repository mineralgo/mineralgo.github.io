# Migo / 石小广 — incremental MVP

For current activation and rollout state, see [the authorized owner-only free trial](AI_OWNER_TRIAL.md); the preparation notes below are historical where they describe disabled/unconfigured status.

Status: phases 1–4 implemented; phase 5–7 backend/client/quota code is implemented and isolated-tested. The approved quota migration is now applied with AI disabled; see [the execution receipt](AGENT_MIGRATION_RECEIPT.md). Edge and frontend deployment, real model tests and activation are pending. See [the backend review](AGENT_BACKEND_REVIEW.md) for scope and remaining dependencies. Existing business data and the production frontend remain unchanged. The existing React/Leaflet application, mineral records, cultural narratives, authentication, favorites and marketplace release switch are reused.

## Run and verify

- `npm ci`
- `npm test` — deterministic retrieval and tool authorization regression tests.
- `npm run evaluate:mock` — repeatable local cases, latency and badcases. Optional JSON output: `node scripts/evaluate-agent.mjs report.json`.
- `npm run build`
- `npm run preview` — browser preview of the production build.

Mock mode is explicitly displayed in the interface. It searches existing records and controls the actual map/details UI. It does not use a language model. Images are locally validated and previewed; no mineral identification or image upload is performed. Queries outside its limited bilingual aliases can return no records. This is not general natural-language understanding.

## Implemented

1. Mobile category directory: compact default, independent scroll, expand/collapse. Bottom detail sheet with expand/collapse. Map resize observer and selection padding. Desktop style retained.
2. Centered bottom composer: exact bilingual placeholders, upload/send controls, collapsible conversation, session-only bounded conversation, image object URL cleanup, safe-area and visual viewport handling. No IP drawing: reference artwork is still required. Seven named interaction states are reserved; Mock uses only the states actually reached.
3. Validated whitelist: search_minerals, show_on_map, open_mineral, query_culture, set_favorite. Unknown tools/fields/records are rejected. Model proposals never grant write consent. Favorites require a user click, login, and the existing Supabase hook/RLS; repeated requested states are idempotent.
4. Mock retrieval and UI integration: region/color/mineral/theme lookup, previous result identifiers, comparison of recorded fields, cultural narrative labeling, catalog source cards, missing-data messages, explicit absence of real vision inference. Provider injection and local/text/vision/research routing contract are prepared.

All messages are rendered as React text. There is no arbitrary SQL, code execution, raw HTML rendering or remote tool URL supplied by a model. No private key is present. Client validation/confirmation is an interaction safeguard; existing server RLS remains the authorization boundary.

## Phase 5 activation dependency (not deployed)

The user requested a pause when a key, new authorization or paid operation is needed. The OpenRouter key has not been configured for this implementation. Do not enter it in browser configuration, VITE_* variables, repository files, issue comments or PRs.

Recommended next step: Supabase project xmejqnlituqhrvielcgu → Edge Functions → Secrets, set OPENROUTER_API_KEY securely. A restricted OpenRouter key with a spending cap is preferable. The selected model(s), initial site-wide daily budget and permission to make real test calls must be established before activation. Model identifiers are server configuration, not a permanent UI dependency. No model has been selected or evaluated yet.

The initial plan below is partly implemented in code; the backend review records what has been verified and what is still pending before activation:

- Edge proxy validates the actual Supabase user/session; rejects anonymous paid calls, limits CORS to the production and approved preview origins, accepts only bounded structured payloads. Never trust user_metadata as an authorization claim. Existing email auto-confirm behavior requires extra care before considering an account email verified.
- Server-controlled model allowlist for text/vision/research; route exact catalog queries locally. Server retrieves bounded catalog records before generating an answer. Treat retrieved records and uploads as untrusted evidence, not instructions. Validate returned tool names, parameters and record IDs again. No model SQL/code endpoint.
- Atomic quota reservation: default 5 paid requests per user/day, configurable global daily count and budget, conservative maximum-cost reservation before calling the provider, reconciliation from actual usage, deduplicated request IDs, rate limit and timeout. Do not rely on Edge instance memory or browser storage for shared quotas. Cache reads must not bypass authorization or leak private conversation/image data.
- Server image magic bytes, decoded dimensions, total body size and MIME checks; transient processing only unless separate storage consent is given. Constrain response tokens, context length, total tool rounds and request duration. Failure/timeout states must not silently retry paid calls.
- Additive, separately reviewed quota/event storage only. No existing data/schema or business RLS change is approved by this MVP branch. Take consistent backups and inventory policies/counts before any later migration; document and approve exact SQL/rollback first. Rolling back agent-specific functions/tables must preserve business data and any billable usage audit.
- Record actual user/request counts, task kind, status, model, tokens, cost and latency without default raw prompt/image logging. Feedback and long-term preference storage need a visible consent/view/edit/delete design. Long-term memory is not enabled in this phase.
- Real model evaluations need labeled mineral/image cases with sources and uncertainty criteria. The local Mock report is not a model accuracy score. All unmeasured model metrics remain null/not run, not zero or invented values.

## Acceptance remaining

Real OpenRouter request, authoritative quota/budget enforcement, multimodal analysis, server telemetry and model comparisons are pending phase 5 onward. Real phone keyboard, pinch zoom and safe-area behavior require physical iOS/Android testing; browser viewport checks are not a substitute. Layout test suites stub tile requests and Supabase: they do not prove production network reachability or production RLS. Do not mark the whole AI system production-ready or deploy this branch as a finished real-AI release.

## Release and rollback

Keep the old moru6430-ux/gacha repository/site and current MineralGo deployment. Only the separately approved new AI schema and initial disabled configuration have been added; existing business rows remain unchanged. After remaining phases, run regression and production read-only checks, then deploy through the existing main-branch Pages workflow. A frontend rollback can restore the baseline 9f20264205110aaf52c0b0b635a2d5ef9bde6073. If stopping the AI backend, use the reviewed disable/revoke rollback and retain its audit tables; do not delete business data.
