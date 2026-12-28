# HomsCard balance notification kind repair

Production log inspection on 2026-12-28 confirmed the five-minute balance poll reached HomsCard and received a successful profile response, but the atomic snapshot commit failed in the existing `baran_supplier_record_balance` function.

Root cause:
- The function inserted notification kind `supplier_balance_increased`.
- The live `public.baran_notifications_kind_check` constraint does not allow that value; it does allow `admin_monitor`.
- This caused SQLSTATE 23514 and rolled back the balance snapshot/config timestamp update. The poll worker correctly recorded a fenced failure and retried on the next schedule.

Repair:
- Keep the existing notification title/body and use the already-supported `admin_monitor` kind.
- Preserve the snapshot, supplier event, threshold, and config timestamp behavior.
- Do not change the notification constraint, checkout gates, health status, supplier orders, wallets, prices, or purchase controls.
- `CREATE OR REPLACE FUNCTION` does not add grant changes.

Verification:
- Regression test enumerates the allowed notification kinds and checks every inserted kind in this migration.
- Production deployment remains blocked pending the repository's documented bootstrap-schema/provenance gate. No production SQL or supplier order is executed by this candidate.
