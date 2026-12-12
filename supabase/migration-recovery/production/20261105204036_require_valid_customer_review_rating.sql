alter table public.customer_feedback
  drop constraint if exists customer_feedback_type_fields;
alter table public.customer_feedback
  add constraint customer_feedback_type_fields check (
    (feedback_type = 'review'
      and rating is not null
      and rating between 1 and 5
      and order_id is not null
      and (subject is null or char_length(btrim(subject)) <= 120))
    or
    (feedback_type in ('suggestion','support')
      and rating is null
      and order_id is null
      and subject is not null)
  );