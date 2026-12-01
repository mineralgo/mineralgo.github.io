# Current release: owner-only, free-model trial

The user explicitly authorized (1) the single-function JWT compatibility change and (2) activation of a free-only trial restricted to the existing administrator account. These supersede the earlier blocked/disabled status snapshots.

## Live backend

- `migo-agent` version 2: ACTIVE, `verify_jwt=false` as explicitly approved. The deployed source is unchanged from version 1; every inference request still requires a real user token verified by Supabase Auth, a non-anonymous authenticated account, the private trial allowlist and quota reservation. No signing key, existing login configuration, business RLS or user account was changed.
- Live missing-token, anonymous and foreign-origin probes still return 401, 401/AUTH_REQUIRED and 403. Health exposes configuration booleans only. No secret was printed, copied out or stored in frontend/repository files.
- Trial configuration is enabled for exactly the existing owner UUID, validated against its administrator/email mapping. User and site request caps are both 5/UTC day. Budget remains $0 and `free_only=true`; model allowlist contains only the two explicit free variants below. No other account has trial permission.
- Text/research candidate: `baidu/ernie-5.5-flash-preview:free`; vision candidate: `nvidia/nemotron-3.5-super-vl:free`. Runtime checks current prices/capabilities and zero-price provider caps, with no paid fallback. These are provisional candidates; no fabricated model quality scores are published.
- The enable action changed only the new AI configuration row. Original minerals, accounts, favorites and publication settings remain intact; marketplace is disabled.

## Frontend and acceptance

The release build prepares the real AI provider only for the existing server-verified administrator. Visitors and other users retain the explicitly labeled local catalog assistant. The database whitelist is authoritative even if someone modifies their browser UI.

55 automated checks, both production builds, four viewport Mock flows and phone/desktop simulated-owner flows passed before release preparation. The owner flow waits for administrator verification before submitting real-provider-mode cases. Permission rejection, restored failed prompts and local queries bypassing the model were checked.

Authenticated real model inference and image recognition still require an actual owner login and first trial request. The assistant has not minted, extracted or fabricated a user session to claim this test. A key-presence check is not key-validity or model-quality evidence. Initial signed-in acceptance must record the real request status, provider calls/tokens/cost and any badcase; never relabel Mock results as model results.

No paid service was purchased. The old site/repository are retained. IP artwork, physical phone keyboard/pinch checks, product feedback UI and opt-in long-term preferences are still pending; this is a constrained trial rather than general availability.

## Stop / rollback

`update atlas_ai.configuration set enabled=false where id;` stops new trial reservations without deleting audit or business rows. Existing request reconciliation stays available. Restore the frontend to Mock if required. Do not reenable for other accounts or paid models without separate authorization.

Primary references: [Supabase signing-key compatibility](https://supabase.com/docs/guides/auth/signing-keys), [OpenRouter free variants](https://openrouter.ai/docs/guides/routing/model-variants/free).
