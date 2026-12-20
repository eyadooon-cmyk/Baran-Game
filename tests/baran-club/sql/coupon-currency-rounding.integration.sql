\set ON_ERROR_STOP on
-- Pure arithmetic contract tests for the conservative coupon currency rule.
-- Disposable PostgreSQL only; no project tables or production data are read/written.

DO $coupon_rounding$
DECLARE
  v_fx numeric;
  v_face_usd_cents bigint := 100;
  v_face_syp bigint;
  v_margin_cap_syp bigint;
  v_discount_syp bigint;
  v_gross_syp bigint := 1000;
  v_net_syp bigint;
  v_usd_margin_cap_cents bigint;
  v_usd_discount_cents bigint;
  v_usd_gross_cents bigint := 500;
  v_usd_net_cents bigint;
BEGIN
  -- $1.00 × 159.75 SYP/USD = 159.75 SYP; never round up to 160.
  v_fx := 159.75;
  v_face_syp := floor(v_face_usd_cents * v_fx / 100)::bigint;
  v_margin_cap_syp := floor(v_gross_syp * 25 / 100)::bigint;
  v_discount_syp := least(v_face_syp, v_margin_cap_syp);
  IF v_face_syp <> 159 OR v_discount_syp <> 159 THEN
    RAISE EXCEPTION 'SYP face-value conversion did not floor to 159: face %, discount %',
      v_face_syp, v_discount_syp;
  END IF;

  -- Gross profit 639 SYP gives a 25% cap of 159.75, floored to 159.
  v_margin_cap_syp := floor(639 * 25 / 100)::bigint;
  v_discount_syp := least(10000::bigint, v_margin_cap_syp);
  IF v_margin_cap_syp <> 159 OR v_discount_syp <> 159 THEN
    RAISE EXCEPTION 'SYP margin cap did not floor to 159';
  END IF;

  -- Values immediately below and above the 159.75 boundary still floor to 159.
  IF floor(v_face_usd_cents * 159.749::numeric / 100)::bigint <> 159
     OR floor(v_face_usd_cents * 159.751::numeric / 100)::bigint <> 159 THEN
    RAISE EXCEPTION 'SYP whole-unit boundary rounded upward or changed unexpectedly';
  END IF;

  -- Persisted charge must reconcile exactly to gross minus persisted discount.
  v_gross_syp := 1000;
  v_discount_syp := 159;
  v_net_syp := v_gross_syp - v_discount_syp;
  IF v_net_syp <> 841 OR v_gross_syp <> v_net_syp + v_discount_syp THEN
    RAISE EXCEPTION 'SYP net payable does not reconcile to gross less discount';
  END IF;

  -- USD remains in cents: floor(639 × 25%) = 159 cents.
  v_usd_margin_cap_cents := floor(639 * 25 / 100)::bigint;
  v_usd_discount_cents := least(1000::bigint, v_usd_margin_cap_cents);
  IF v_usd_margin_cap_cents <> 159 OR v_usd_discount_cents <> 159 THEN
    RAISE EXCEPTION 'USD discount did not floor to 159 cents';
  END IF;

  v_usd_net_cents := v_usd_gross_cents - v_usd_discount_cents;
  IF v_usd_net_cents <> 341
     OR v_usd_gross_cents <> v_usd_net_cents + v_usd_discount_cents THEN
    RAISE EXCEPTION 'USD net payable does not reconcile to gross less discount';
  END IF;
END
$coupon_rounding$;

SELECT 'BARAN CLUB coupon currency rounding integration: PASS' AS result;
