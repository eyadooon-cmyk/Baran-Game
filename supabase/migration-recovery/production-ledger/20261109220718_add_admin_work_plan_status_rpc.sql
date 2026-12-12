create or replace function public.admin_update_work_plan_status(
   p_task_id uuid,
   p_expected_status text,
   p_new_status text,
   p_admin_id uuid,
   p_approval_note text default null
 )
 returns public.baran_admin_work_plan
 language plpgsql
 security invoker
 set search_path = public, pg_temp
 as $$
 declare
   changed public.baran_admin_work_plan;
 begin
   if p_new_status not in ('new','in_review','in_progress','blocked','completed') then
     raise exception 'Invalid work plan status';
   end if;
   if p_expected_status not in ('new','in_review','in_progress','blocked','completed') then
     raise exception 'Invalid expected status';
   end if;
   update public.baran_admin_work_plan
      set status = p_new_status,
          updated_by = p_admin_id,
          updated_at = now(),
          approval_note = case when p_approval_note is null then approval_note else left(p_approval_note,500) end,
          completed_at = case when p_new_status = 'completed' then now() else null end
    where id = p_task_id and status = p_expected_status
    returning * into changed;
   if not found then
     raise exception 'Task not found or status changed; reload the plan';
   end if;
   insert into public.admin_audit_log
     (admin_id, action, entity_type, entity_id, details)
   values
     (p_admin_id, 'admin_work_plan_status_changed', 'baran_admin_work_plan', changed.id::text,
      jsonb_build_object('task_code',changed.task_code,'title',changed.title,
        'previous_status',p_expected_status,'new_status',p_new_status,
        'approval_note',left(coalesce(p_approval_note,''),500)));
   return changed;
 end;
 $$;
 revoke all on function public.admin_update_work_plan_status(uuid,text,text,uuid,text) from public, anon, authenticated;
 grant execute on function public.admin_update_work_plan_status(uuid,text,text,uuid,text) to service_role;