drop policy if exists customer_feedback_public_reviews on public.customer_feedback;
drop policy if exists customer_feedback_select_own on public.customer_feedback;
create policy customer_feedback_select_allowed
  on public.customer_feedback for select to authenticated
  using (
    (select auth.uid()) = user_id
    or (feedback_type = 'review' and status = 'approved')
  );
create index if not exists customer_feedback_reviewer_id_idx
  on public.customer_feedback(reviewer_id);
create index if not exists admin_finance_entries_created_by_idx
  on public.admin_finance_entries(created_by);
create index if not exists store_settings_updated_by_idx
  on public.store_settings(updated_by);