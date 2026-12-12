-- Bring mapped HomsCard products up to the current commercial FX price without lowering any existing retail price.
-- This is a one-time alignment for all currently mapped categories, including HomsCard wallet products.
UPDATE public.products p
   SET price_syp = greatest(
     coalesce(p.price_syp, 0),
     round(
       p.price_usd * (ss.market_exchange_rate * (1 + ss.fx_buffer_percent / 100) / 100),
       2
     )
   ),
       updated_at = now()
  FROM public.store_settings ss
 WHERE ss.id = 'main'
   AND p.price_usd > 0
   AND p.category IN ('game', 'app', 'telecom', 'wallet')
   AND EXISTS (
     SELECT 1
       FROM public.supplier_products sp
       JOIN public.suppliers su ON su.id = sp.supplier_id
      WHERE sp.product_id = p.id
        AND sp.is_preferred = true
        AND upper(sp.currency) = 'USD'
        AND lower(trim(su.name)) = 'homscard'
   );
