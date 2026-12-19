# HomsCard evidence persistence idempotency — isolated SQL contract

**Status:** disposable PostgreSQL test only. No Supabase connection and no production writes.

## Contract under test

The existing evidence table has a unique key on `(supplier_attempt_id, response_sha256)`, a composite foreign key tying the attempt to the exact order and supplier, and an append-only trigger rejecting UPDATE/DELETE.

The disposable test verifies:

1. First insert of a valid evidence candidate succeeds.
2. Replaying the same attempt + exact response digest with `ON CONFLICT DO NOTHING` leaves one row and does not overwrite the original note.
3. A different exact response digest for the same attempt is retained as a separate evidence event.
4. An evidence row cannot attach an existing attempt to a different order.
5. The append-only trigger rejects UPDATE and DELETE.

## Limits

This test reconstructs only the relevant schema constraints and trigger behavior in a fresh PostgreSQL service container. It does not import production data, run Supabase triggers, contact HomsCard, or prove that a future Supabase client call uses the same conflict target/headers. It is not authorization to create evidence records in either BARAN project.

A future persistence implementation must use insert-ignore semantics, not an upsert that attempts UPDATE, because the evidence table is append-only. It must also prove the exact composite foreign-key tuple before attempting the insert. Any live write path requires separate explicit approval and a separate review of retry/concurrency behavior.
