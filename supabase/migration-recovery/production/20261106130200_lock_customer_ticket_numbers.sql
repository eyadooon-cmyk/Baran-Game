
drop policy if exists customer_feedback_insert_own on public.customer_feedback;
create policy customer_feedback_insert_own
  on public.customer_feedback for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and status = 'pending'
    and admin_reply is null
    and reviewed_at is null
    and reviewer_id is null
    and ticket_code is null
  );
