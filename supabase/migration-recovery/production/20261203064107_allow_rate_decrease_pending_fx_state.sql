alter table public.fx_rate_state
    drop constraint fx_rate_state_status_check;
  alter table public.fx_rate_state
    add constraint fx_rate_state_status_check
    check (status = any (array[
      'waiting'::text,
      'success'::text,
      'source_disagreement'::text,
      'source_unavailable'::text,
      'stale'::text,
      'disabled'::text,
      'rate_decrease_pending'::text
    ]));