# AI quota migration execution receipt

The user approved the exact additive SQL and the documented existing-backup coverage. It was successfully applied to Supabase project `xmejqnlituqhrvielcgu` using the migration tool.

- Migration history version: `20261130174532`.
- Name: `migo_ai_quota_disabled_by_default`.
- Execution time: 2026-11-30 17:45:32 UTC / 2026-12-01 01:45:32 Asia/Shanghai.
- Approved SQL SHA256: `580da50318a990330cccfac43ab0b3639b411c3e6d53e3269e5c33cbaefc8c45`.
- Applied source: `supabase/migrations/20261130174532_migo_ai_quota_disabled_by_default.sql`.

The applied source preserves the exact approved bytes, including its original approval-time review comments. The matching file in `supabase/review` is retained as the approval artifact; do not apply that proposal again to this project. The filename version comes from actual Supabase migration history, not a fabricated local timestamp.

Post-execution checks passed:

- AI remains disabled; free-only, budget zero, user/model allowlists empty, no request rows.
- Both new private tables have RLS and FORCE RLS enabled.
- Both functions are invoker functions with empty search paths, executable only by service_role.
- Actual anon and authenticated role probes each rejected six access/write/RPC attempts inside a rolled-back transaction.
- The service role reservation call was rejected specifically with `AI_DISABLED` and created no row.
- All eleven existing business-table row counts/content fingerprints, user identity fingerprint, administrator mapping, existing columns, table grants/RLS, policies and existing function definitions/grants were unchanged.
- All 114 mineral records remain present; marketplace remains disabled.

No anomaly required rollback. No model request, Edge deployment, frontend deployment or paid service purchase occurred. Existing backup limitations remain as accepted; no new full sensitive export was performed.

The preferred rollback still disables AI and revokes the reservation entry point while preserving audit records. Secrets/model configuration, explicit AI activation approval and real integration acceptance are pending. This receipt is not approval to enable AI or expand the schema.
