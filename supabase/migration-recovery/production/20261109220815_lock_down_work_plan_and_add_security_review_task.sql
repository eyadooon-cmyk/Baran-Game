drop policy if exists baran_admin_work_plan_deny_client_access on public.baran_admin_work_plan;
 create policy baran_admin_work_plan_deny_client_access
 on public.baran_admin_work_plan
 for all
 to anon, authenticated
 using (false)
 with check (false);