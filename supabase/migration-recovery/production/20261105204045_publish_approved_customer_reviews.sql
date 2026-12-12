drop policy if exists customer_feedback_public_reviews on public.customer_feedback;
create policy customer_feedback_public_reviews
  on public.customer_feedback for select to authenticated
  using (feedback_type = 'review' and status = 'approved');