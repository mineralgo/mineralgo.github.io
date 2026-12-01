# Free-only trial preparation: deployed backend, activation blocked

Historical snapshot, superseded by the user's explicit JWT and owner-trial approvals. See [current owner trial status](AI_OWNER_TRIAL.md). Rejected actions below were not retried until the user gave the corresponding specific authorization.

## Verified work

- The user configured `OPENROUTER_API_KEY` in Supabase Secrets and authorized economical continuation. No private key was read into the agent, local files, repository or frontend.
- `migo-agent` version 1 was deployed successfully with **gateway `verify_jwt=true`**. Its handler separately verifies each model request through Supabase Auth `/auth/v1/user` and rejects anonymous users.
- Live `/health` returned only configuration booleans: the OpenRouter key is present, backend keys are present and free-only protection is in place. This confirms presence, **not that the key is valid for inference**.
- Live checks rejected requests without a token (401), the public anonymous token (401/AUTH_REQUIRED), and a foreign origin (403). Health and rejection probes made zero model calls.
- The public project JWKS advertises ES256. Supabase's signing-key documentation warns that the legacy gateway JWT-verification feature may be incompatible with rotated asymmetric signing keys. An actual signed-in end-to-end request has not yet been tested.
- Current database state remains disabled/free-only/$0 budget, empty allowlists and zero request rows. All 114 minerals, the existing user/favorites and disabled marketplace remain intact.
- 55 automated checks and default/remote production builds passed. Updated admin-only browser regression has **not** run: automatic approval review could not complete because its usage allowance was exhausted. This is not an OpenRouter balance error or a failed safety determination for those browser commands.

## Prepared code (not released to production)

The frontend's remote provider is enabled only when both the release build flag and the existing server-verified administrator result are true. Visitors/ordinary users keep local catalog behavior. The backend user/model allowlists remain the authoritative permission boundary. No trial allowlist was enabled and no production frontend was deployed.

Public deployment defaults select provisional free candidates: `baidu/ernie-5.5-flash-preview:free` for text/research and `nvidia/nemotron-3.5-super-vl:free` for vision. These were filtered from the current official catalog for zero prices, tool/structured-output support and image input where needed. They are **not final model selections or business-evaluation results**. The runtime rechecks model pricing/capabilities, enforces zero provider price caps and disables fallbacks. Optional reasoning is disabled and unsupported parallel-tool flags are omitted. Real recognition/knowledge quality, cost and latency remain unmeasured.

## Exact pending authentication change

An attempted change of the single function `migo-agent` from gateway `verify_jwt=true` to `false` was **rejected by automatic approval review**. Reason: it would remove a persistent gateway verification layer and conflict with the earlier recorded deployment requirement. **That change did not execute; version 1 with `verify_jwt=true` remains live.** No alternate endpoint, token-header workaround, forged session or other bypass was created.

The proposed alternative authentication path is already implemented in the existing handler: every inference request must carry a user Bearer token; the function sends it to this project's Supabase Auth server, checks the verified user ID/role/non-anonymous status, then applies the private database allowlist and quota RPC. Raw user metadata is never trusted. There is no model request, catalog query or reservation before identity verification. The health route exposes booleans only and performs no inference.

Benefit: compatibility with asymmetric user tokens without altering the site's login system, JWT signing keys, user accounts, business RLS or database schema. Risk/tradeoff: requests with malformed or missing tokens would reach the function instead of being rejected by the gateway first, adding function/Auth traffic. Removing the gateway layer requires explicit approval after the automatic rejection; it must not be treated as a routine retry.

Remaining choices are to retain gateway verification and first test a genuine user session, or explicitly approve the single-function gateway change while preserving the handler's verified Auth/allowlist/quota checks. Either path still needs signed-in acceptance and browser verification before AI activation or frontend release. Do not purchase credits, use a paid fallback or enable the global trial merely to work around a blocker.

References: [Supabase signing keys](https://supabase.com/docs/guides/auth/signing-keys), [OpenRouter free variants](https://openrouter.ai/docs/guides/routing/model-variants/free), [official model catalog](https://openrouter.ai/api/v1/models).
