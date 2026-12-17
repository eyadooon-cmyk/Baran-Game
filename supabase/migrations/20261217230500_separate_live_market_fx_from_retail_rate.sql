-- Keep the live market quote separate from the protected retail pricing rate.
-- This column is costing/monitoring only; retail price triggers do not watch it.
alter table public.store_settings
  add column if not exists live_market_exchange_rate numeric(20,6);

-- Initialize from the latest complete two-provider snapshot when available.
-- Existing installations without snapshots retain their current approved rate.
update public.store_settings s
   set live_market_exchange_rate = coalesce(
     (
       select avg(latest.sell_old)
         from (
           select distinct on (provider) provider, sell_old
             from public.fx_rate_snapshots
            where city = 'damascus'
              and currency = 'USD'
              and sell_old > 0
            order by provider, fetched_at desc
         ) latest
       having count(*) = 2
     ),
     s.market_exchange_rate
   )
 where s.id = 'main'
   and s.live_market_exchange_rate is null;

alter table public.store_settings
  drop constraint if exists store_settings_live_market_exchange_rate_check;
alter table public.store_settings
  add constraint store_settings_live_market_exchange_rate_check
  check (live_market_exchange_rate is null or (live_market_exchange_rate > 0 and live_market_exchange_rate <= 100000000));
