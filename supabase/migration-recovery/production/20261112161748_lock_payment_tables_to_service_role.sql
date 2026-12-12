
drop policy if exists baran_payment_intents_service_access on private.baran_payment_intents;
create policy baran_payment_intents_service_access on private.baran_payment_intents
  for all to service_role using (true) with check (true);
drop policy if exists baran_payment_events_service_access on private.baran_payment_events;
create policy baran_payment_events_service_access on private.baran_payment_events
  for all to service_role using (true) with check (true);
