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
      -- An explicit paired decrease of both sale-price fields is a deliberate
      -- manual price decision. Preserve it; automatic repricing still cannot
      -- lower either field because it does not submit both lower values.
      IF NEW.price_syp IS NOT NULL
         AND OLD.price_syp IS NOT NULL
         AND NEW.price_syp < OLD.price_syp
         AND NEW.price_usd < OLD.price_usd THEN
        RETURN NEW;
      END IF;

      -- Keep the previous price and current FX calculation for ordinary
      -- updates, preventing unintended automatic decreases.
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

WITH targets(product_code, target_syp) AS (
  VALUES
    ('PUBG_MOBILE_60_UC', 146::numeric),
    ('PUBG_MOBILE_325_UC', 728::numeric),
    ('PUBG_MOBILE_660_UC', 1500::numeric),
    ('PUBG_MOBILE_1800_UC', 7200::numeric),
    ('PUBG_MOBILE_8100_UC', 14395::numeric)
),
rate AS (
  SELECT (market_exchange_rate * (1 + fx_buffer_percent / 100)) / 100 AS commercial_rate
  FROM public.store_settings
  WHERE id = 'main'
)
UPDATE public.products p
SET price_syp = t.target_syp,
    price_usd = round(t.target_syp / rate.commercial_rate, 8),
    updated_at = now()
FROM targets t, rate
WHERE p.product_code = t.product_code
RETURNING p.product_code, p.price_syp, p.price_usd, p.markup_percent;