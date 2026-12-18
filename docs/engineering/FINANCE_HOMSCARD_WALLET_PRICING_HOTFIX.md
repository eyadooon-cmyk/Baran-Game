# Finance Hotfix — HomsCard Wallet Product Pricing

**Status:** Applied directly to production on 2026-12-18; documented separately from migration history.  
**Project:** Baran-Game / `yabpmdzsiuyxxkcqakfs`

## Problem

The existing supplier-cost trigger updated HomsCard-linked products only in categories `game`, `app`, and `telecom`. The new-product pricing trigger handled only `game` and `app`. This left `wallet` products outside automatic USD repricing when HomsCard cost changed or a wallet product was first inserted.

## Production change

Used `CREATE OR REPLACE FUNCTION` on the two existing trigger functions only:

- `public.sync_homscard_product_usd_price()`: added `wallet` to the eligible product categories; preserved the preferred-supplier, HomsCard, USD-currency, positive-cost checks; preserved upward-only price protection.
- `public.price_new_homscard_product_on_insert()`: added `wallet` to eligible categories for first-time automatic pricing.
- Existing `set_product_price_syp_new_currency` BEFORE trigger remains responsible for the SYP conversion/floor when `price_usd` is updated. No trigger was added or dropped.

No table, column, index, order, wallet balance, supplier record, or product price was changed by the deployment itself.

## Verification

A transaction-only test temporarily raised the SHAM CASH supplier cost from 1.02 USD to 1.04 USD. The supplier-cost trigger recalculated the product's protected USD sale price and SYP floor as expected. The transaction was rolled back.

Post-test checks confirmed the original values remained:
- supplier cost: 1.02 USD
- product USD price: 1.07 USD
- product SYP price: 174.35

Function-definition verification confirmed both functions now include `wallet`.

Read-only product audit after the change:
- 58 active HomsCard-linked USD products
- 3 wallet products
- 0 products below supplier cost
- 0 wallet products below supplier cost

## Migration-history note

This was a narrow in-place function replacement, not a migration-ledger repair. The pre-ledger bootstrap schema is still not historically recovered. Do not mark old migration versions as applied, run `db push`, or synthesize the missing baseline. When the ledger is reconciled from reliable evidence, include the equivalent function definitions in the canonical migration history and verify clean replay.

## Scope / safety

No actual supplier purchase was performed. No customer orders, wallets, balances, or retail prices were changed. No HomsCard catalog sync was triggered as part of this hotfix.
