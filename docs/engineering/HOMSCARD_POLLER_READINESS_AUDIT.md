# HomsCard Balance Poller Readiness Audit

This read-only helper evaluates the sanitized structural schema inventory produced by the secure production schema export.

## Run

```sh
node scripts/engineering/audit-homscard-poller-readiness.mjs --input inventory.json --output readiness.json
```

## Safety

- Reads a JSON inventory only; no database connection or SQL execution.
- Does not contact HomsCard or invoke supplier endpoints.
- Does not create migrations, modify cron, change balances, or touch checkout.
- Always reports activation as not ready. Structural metadata cannot prove replay safety, live ACLs, cron state, or the purchase freshness/sufficiency guards.
- Missing poll state and fenced RPCs are blockers, not inferred schema repairs.

This is an engineering gate, not a deployment authorization or bootstrap schema.
