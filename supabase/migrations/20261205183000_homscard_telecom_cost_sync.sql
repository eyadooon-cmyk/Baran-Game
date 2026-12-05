-- Extend the scheduled HomsCard cost reconciliation to telecom without changing checkout.
-- Telecom keeps its 1% product margin. USD and SYP customer prices may rise with supplier
-- costs/FX, but an automatic supplier-cost decrease must never lower an existing sale price.
CREATE OR REPLACE FUNCTION public.sync_homscard_product_usd_price()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  supplier_name text;
BEGIN
  IF NEW.is_preferred IS DISTINCT FROM true
     OR NEW.currency <> 'USD'
     OR NEW.unit_cost IS NULL
     OR NEW.unit_cost <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT s.name INTO supplier_name
  FROM public.suppliers s
  WHERE s.id = NEW.supplier_id;

  IF supplier_name <> 'HomsCard' THEN
    RETURN NEW;
  END IF;

  UPDATE public.products p
  SET markup_percent = CASE WHEN p.category = 'telecom' THEN 1 ELSE p.markup_percent END,
      price_usd = CASE
        WHEN p.category = 'telecom' THEN greatest(
          coalesce(p.price_usd, 0),
          round(NEW.unit_cost * 1.01, 8)
        )
        ELSE greatest(
          coalesce(p.price_usd, 0),
          round(NEW.unit_cost * (1 + p.markup_percent / 100), 2)
        )
      END,
      price_syp = CASE
        WHEN p.category = 'telecom' THEN round(
          greatest(
            coalesce(p.price_usd, 0),
            round(NEW.unit_cost * 1.01, 8)
          )
          * ss.market_exchange_rate
          * (1 + ss.fx_buffer_percent / 100) / 100,
          2
        )
        ELSE p.price_syp
      END,
      updated_at = now()
  FROM public.store_settings ss
  WHERE ss.id = 'main'
    AND p.id = NEW.product_id
    AND p.category IN ('game','app','telecom');

  RETURN NEW;
END;
$function$;
