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
- A disposable PostgreSQL integration script creates a synthetic admin and supplier, records two balance snapshots, and asserts the freshness timestamp plus exactly one `admin_monitor` increase notification; it rolls back all fixture data.
- The free current-production-schema clone workflow applies this candidate only to its isolated local database and runs that integration script. It never applies the candidate to production.
- Production deployment remains blocked by the repository's explicit migration freeze and missing verified pre-ledger bootstrap baseline. Do not bypass this gate by moving DDL to another folder. No production SQL or supplier order is executed by this candidate.
