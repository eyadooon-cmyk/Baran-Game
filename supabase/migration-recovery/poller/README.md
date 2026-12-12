# HomsCard balance poller — staged, non-deployable review artifact

This directory contains the proposed database migration for the scheduled HomsCard balance monitor. It is intentionally outside `supabase/migrations` because the repository's pre-ledger bootstrap schema has not yet been recovered and the migration freeze remains active.

**Do not copy this SQL into the deployable migration directory, run `db push`, or deploy the Edge Function to production yet.**

## Staging rehearsal

The SQL was applied only to the existing `Baran-Restore-Test` project using test-only migration names. The staging HomsCard configuration remained:

- integration disabled;
- execution disabled;
- no HomsCard API token or HMAC secret in Vault;
- no scheduled HomsCard poll job created;
- no pg_net HTTP responses generated.

Verified in a transaction and rolled back:
- disabled integration returns `claimed=false`;
- the first enabled test claim succeeds and the second is rejected as `poll_already_claimed`;
- an active Retry-After pause blocks a new claim;
- a 429 failure writes a durable `balance_check_failed` event and retry timestamp without changing `last_balance_check_at`;
- a successful health-then-balance sequence refreshes the timestamp and clears the old error/retry pause;
- the claim RPC is executable by `service_role` only, not `anon` or `authenticated`;
- the HMAC verifier rejects requests when the dedicated secret is absent.

The migration adds `balance_check_failed` to the supplier-event constraint after staging testing exposed that the existing constraint rejected that new event type.

## Production rollout order — still blocked

1. Recover the pre-ledger bootstrap schema and complete migration-baseline reconciliation.
2. Merge the reviewed migration into `supabase/migrations` only after the migration freeze is safely replaced with a manifest-enforced guard.
3. Apply the database migration.
4. Deploy `baran-homscard-balance-poll` with platform JWT verification disabled only because the handler verifies its dedicated HMAC signature itself.
5. Verify the function, HMAC secret, and supplier configuration.
6. Activate the five-minute cron job. The migration deliberately creates it paused; it is not activated automatically.

No production function has been deployed and no production schedule has been created.
