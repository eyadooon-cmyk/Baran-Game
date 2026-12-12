# HomsCard balance poll hardening

This patch hardens the scheduled, read-only balance worker before any production activation.

- Uses a pure JavaScript .mjs parser with no TypeScript-only syntax.
- Persists successful transport health before the balance snapshot.
- If either persistence RPC fails, attempts a separate durable balance_check_failed event.
- A balance database-write failure does not mark a healthy supplier API connection offline.
- Adds executable tests for call ordering and failure recording.

Production activation remains blocked until the dedicated SQL migration is reconciled against the independently recovered production bootstrap schema. The scheduler must remain paused until the Edge Function is deployed and verified. No purchase, supplier order, wallet, price, margin, mapping, or settlement path is changed.
