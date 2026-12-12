create index if not exists baran_payment_provider_controls_updated_by_idx
on private.baran_payment_provider_controls (updated_by)
where updated_by is not null;