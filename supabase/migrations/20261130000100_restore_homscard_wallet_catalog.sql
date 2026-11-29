-- Restore the three approved live digital-wallet catalog rows.
-- Prices remain calculated from the live supplier API in the read-only gateway.
-- Database prices are kept for internal product records and use the existing SYP FX trigger.
ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_category_check;

ALTER TABLE public.products
  ADD CONSTRAINT products_category_check
  CHECK (category = ANY (ARRAY[
    'game'::text, 'ai'::text, 'vpn'::text, 'gift_card'::text,
    'app'::text, 'subscription'::text, 'wallet'::text
  ]));

WITH wallet_seed(product_code, supplier_sku, product_name, sort_order) AS (
  VALUES
    ('HOMSCARD_WALLET_USDT_BEP20', '1217', 'USDT BEP20', 210),
    ('HOMSCARD_WALLET_WHISH_MONEY', '1218', 'ويش موني Whish Money', 220),
    ('HOMSCARD_WALLET_SHAM_CASH', '1219', 'شام كاش Sham Cash', 230)
),
verified_catalog AS (
  SELECT
    seed.product_code,
    seed.supplier_sku,
    coalesce(nullif(cache.product_name, ''), seed.product_name) AS product_name,
    (cache.product_data->>'price')::numeric AS supplier_cost,
    seed.sort_order
  FROM wallet_seed seed
  JOIN public.baran_homscard_catalog_cache cache
    ON cache.product_id = seed.supplier_sku
   AND cache.is_present = true
   AND cache.product_data->>'category' = 'محافظ'
   AND cache.product_data->>'available' = 'true'
   AND cache.product_data->>'product_type' = 'quantity'
  WHERE (cache.product_data->>'price') ~ '^[0-9]+(\.[0-9]+)?$'
    AND (cache.product_data->>'price')::numeric > 0
    AND (cache.product_data->'qty_values'->>'min') ~ '^[0-9]+$'
    AND (cache.product_data->'qty_values'->>'max') ~ '^[0-9]+$'
)
INSERT INTO public.products (
  product_code, category, name, description, price_usd, price_syp,
  is_active, sort_order, catalog_group, catalog_visible, markup_percent
)
SELECT
  product_code, 'wallet', product_name,
  'خدمة محفظة رقمية — بيانات المورد للعرض المباشر فقط.',
  round(supplier_cost * 1.05, 2), 0,
  true, sort_order, 'homscard_wallet', false, 5.000
FROM verified_catalog
ON CONFLICT (product_code) DO UPDATE
SET category = 'wallet',
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    price_usd = greatest(coalesce(public.products.price_usd, 0), EXCLUDED.price_usd),
    price_syp = greatest(coalesce(public.products.price_syp, 0), EXCLUDED.price_syp),
    is_active = true,
    sort_order = EXCLUDED.sort_order,
    catalog_group = 'homscard_wallet',
    catalog_visible = false,
    markup_percent = 5.000,
    updated_at = now();

WITH wallet_seed(product_code, supplier_sku) AS (
  VALUES
    ('HOMSCARD_WALLET_USDT_BEP20', '1217'),
    ('HOMSCARD_WALLET_WHISH_MONEY', '1218'),
    ('HOMSCARD_WALLET_SHAM_CASH', '1219')
)
INSERT INTO public.supplier_products (
  supplier_id, product_id, supplier_sku, unit_cost, currency, is_preferred, notes
)
SELECT
  supplier.id, product.id, seed.supplier_sku,
  (cache.product_data->>'price')::numeric, 'USD', true,
  'Live wallet catalog mapping; customer checkout remains disabled.'
FROM wallet_seed seed
JOIN public.products product ON product.product_code = seed.product_code
JOIN public.baran_homscard_catalog_cache cache
  ON cache.product_id = seed.supplier_sku
 AND cache.is_present = true
 AND cache.product_data->>'category' = 'محافظ'
 AND cache.product_data->>'available' = 'true'
 AND cache.product_data->>'product_type' = 'quantity'
JOIN public.suppliers supplier ON supplier.name = 'HomsCard' AND supplier.is_active = true
WHERE (cache.product_data->>'price') ~ '^[0-9]+(\.[0-9]+)?$'
  AND (cache.product_data->>'price')::numeric > 0
ON CONFLICT (supplier_id, product_id) DO UPDATE
SET supplier_sku = EXCLUDED.supplier_sku,
    unit_cost = EXCLUDED.unit_cost,
    currency = 'USD',
    is_preferred = true,
    notes = EXCLUDED.notes,
    updated_at = now();

DO $verify$
DECLARE
  product_count integer;
  mapping_count integer;
BEGIN
  SELECT count(*) INTO product_count
  FROM public.products
  WHERE product_code IN (
    'HOMSCARD_WALLET_USDT_BEP20',
    'HOMSCARD_WALLET_WHISH_MONEY',
    'HOMSCARD_WALLET_SHAM_CASH'
  ) AND category = 'wallet' AND is_active = true AND markup_percent = 5.000;

  SELECT count(*) INTO mapping_count
  FROM public.supplier_products sp
  JOIN public.products p ON p.id = sp.product_id
  JOIN public.suppliers s ON s.id = sp.supplier_id
  WHERE p.product_code IN (
    'HOMSCARD_WALLET_USDT_BEP20',
    'HOMSCARD_WALLET_WHISH_MONEY',
    'HOMSCARD_WALLET_SHAM_CASH'
  ) AND s.name = 'HomsCard' AND sp.is_preferred = true
    AND sp.currency = 'USD' AND sp.supplier_sku IN ('1217','1218','1219')
    AND sp.unit_cost > 0;

  IF product_count <> 3 OR mapping_count <> 3 THEN
    RAISE EXCEPTION 'Wallet catalog restoration incomplete: products %, mappings %', product_count, mapping_count;
  END IF;
END
$verify$;
