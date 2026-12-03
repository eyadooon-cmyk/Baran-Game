-- Preserve each HomsCard product's highest automatically reached new-SYP retail price.
-- The market exchange rate itself remains fully editable in either direction.
-- Only HomsCard-mapped products are repriced; BARO/manual products are excluded.

CREATE OR REPLACE FUNCTION public.set_product_price_syp_new_currency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  commercial_rate_new numeric;
  calculated_price_syp numeric;
BEGIN
  SELECT (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100
    INTO commercial_rate_new
    FROM public.store_settings s
   WHERE s.id = 'main';

  IF commercial_rate_new IS NULL OR commercial_rate_new <= 0 THEN
    RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
  END IF;

  IF NEW.price_usd IS NOT NULL AND NEW.price_usd > 0 THEN
    calculated_price_syp := round(NEW.price_usd * commercial_rate_new, 2);

    IF TG_OP = 'UPDATE' THEN
      -- Keep the previous product price, any explicitly higher new value,
      -- and the current FX calculation; never accept an automatic decrease.
      NEW.price_syp := greatest(
        coalesce(OLD.price_syp, 0),
        coalesce(NEW.price_syp, 0),
        calculated_price_syp
      );
    ELSE
      NEW.price_syp := calculated_price_syp;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_homscard_product_syp_price_floor()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  commercial_rate_new numeric;
BEGIN
  IF NEW.id <> 'main'
     OR (
       NEW.market_exchange_rate IS NOT DISTINCT FROM OLD.market_exchange_rate
       AND NEW.fx_buffer_percent IS NOT DISTINCT FROM OLD.fx_buffer_percent
     ) THEN
    RETURN NEW;
  END IF;

  commercial_rate_new := (NEW.market_exchange_rate * (1 + NEW.fx_buffer_percent / 100)) / 100;

  IF commercial_rate_new IS NULL OR commercial_rate_new <= 0 THEN
    RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
  END IF;

  UPDATE public.products p
     SET price_syp = greatest(
       coalesce(p.price_syp, 0),
       round(p.price_usd * commercial_rate_new, 2)
     )
   WHERE p.price_usd > 0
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

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS store_settings_sync_homscard_syp_price_floor
  ON public.store_settings;

CREATE TRIGGER store_settings_sync_homscard_syp_price_floor
AFTER UPDATE OF market_exchange_rate, fx_buffer_percent
ON public.store_settings
FOR EACH ROW
EXECUTE FUNCTION public.sync_homscard_product_syp_price_floor();
