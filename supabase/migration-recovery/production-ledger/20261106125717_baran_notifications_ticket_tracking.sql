
alter table public.customer_feedback
  add column if not exists ticket_code text;

update public.customer_feedback
set ticket_code = 'BG-' || to_char(created_at at time zone 'UTC','YYYYMMDD') || '-' ||
  upper(substr(replace(gen_random_uuid()::text,'-',''),1,8))
where feedback_type = 'support' and ticket_code is null;

create unique index if not exists customer_feedback_ticket_code_uidx
  on public.customer_feedback(ticket_code)
  where ticket_code is not null;

create table if not exists public.baran_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  audience text not null check (audience in ('customer','admin')),
  kind text not null check (kind in ('deposit_new','deposit_status','support_new','support_update','order_status')),
  title text not null check (char_length(title) between 2 and 120),
  body text not null check (char_length(body) between 1 and 500),
  entity_type text,
  entity_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists baran_notifications_recipient_created_idx
  on public.baran_notifications(recipient_id, created_at desc);
create index if not exists baran_notifications_unread_idx
  on public.baran_notifications(recipient_id, created_at desc)
  where read_at is null;

alter table public.baran_notifications enable row level security;

drop policy if exists baran_notifications_select_own on public.baran_notifications;
create policy baran_notifications_select_own
  on public.baran_notifications for select to authenticated
  using ((select auth.uid()) = recipient_id);

revoke all on public.baran_notifications from anon, authenticated;
grant select on public.baran_notifications to authenticated;

create or replace function public.mark_baran_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  changed_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.baran_notifications
  set read_at = now()
  where recipient_id = auth.uid()
    and read_at is null
    and (p_ids is null or id = any(p_ids));

  get diagnostics changed_count = row_count;
  return changed_count;
end;
$$;

revoke all on function public.mark_baran_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_baran_notifications_read(uuid[]) to authenticated;

create or replace function public.baran_assign_ticket_code()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.feedback_type = 'support' and new.ticket_code is null then
    new.ticket_code := 'BG-' || to_char(coalesce(new.created_at, now()) at time zone 'UTC','YYYYMMDD') || '-' ||
      upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  end if;
  return new;
end;
$$;

drop trigger if exists baran_assign_ticket_code_before_insert on public.customer_feedback;
create trigger baran_assign_ticket_code_before_insert
before insert on public.customer_feedback
for each row execute function public.baran_assign_ticket_code();

create or replace function public.baran_emit_notifications()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  admin_row record;
  status_label text;
  target_title text;
  target_body text;
  target_kind text;
begin
  if tg_table_name = 'deposit_requests' then
    if tg_op = 'INSERT' then
      for admin_row in select user_id from public.admin_users loop
        insert into public.baran_notifications
          (recipient_id,audience,kind,title,body,entity_type,entity_id)
        values
          (admin_row.user_id,'admin','deposit_new','طلب إيداع جديد',
           'وصل طلب إيداع جديد بقيمة ' || new.amount::text || ' ' || new.currency || '، بانتظار مراجعتك.',
           'deposit',new.id);
      end loop;
    elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
      status_label := case new.status when 'approved' then 'تمت الموافقة' when 'rejected' then 'تم الرفض' else 'قيد المراجعة' end;
      insert into public.baran_notifications
        (recipient_id,audience,kind,title,body,entity_type,entity_id)
      values
        (new.user_id,'customer','deposit_status','تحديث طلب الإيداع',
         'حالة طلب الإيداع ' || status_label || '.',
         'deposit',new.id);
    end if;
    return coalesce(new,old);
  end if;

  if tg_table_name = 'customer_feedback' then
    if tg_op = 'INSERT' and new.feedback_type = 'support' then
      for admin_row in select user_id from public.admin_users loop
        insert into public.baran_notifications
          (recipient_id,audience,kind,title,body,entity_type,entity_id)
        values
          (admin_row.user_id,'admin','support_new','تذكرة دعم جديدة',
           'وصلت تذكرة ' || coalesce(new.ticket_code,'دعم جديد') || ': ' || coalesce(new.subject,'طلب دعم جديد'),
           'ticket',new.id);
      end loop;
    elsif tg_op = 'UPDATE' and new.feedback_type = 'support'
      and (old.status is distinct from new.status or old.admin_reply is distinct from new.admin_reply) then
      status_label := case new.status when 'in_progress' then 'قيد المعالجة' when 'completed' then 'تم الحل / الإغلاق' when 'rejected' then 'مرفوضة' else 'جديدة' end;
      target_body := 'تم تحديث تذكرتك ' || coalesce(new.ticket_code,'') || '، الحالة: ' || status_label || '.';
      if new.admin_reply is not null and new.admin_reply is distinct from old.admin_reply then
        target_body := target_body || ' يوجد رد جديد من الإدارة.';
      end if;
      insert into public.baran_notifications
        (recipient_id,audience,kind,title,body,entity_type,entity_id)
      values
        (new.user_id,'customer','support_update','تحديث تذكرة الدعم',target_body,'ticket',new.id);
    end if;
    return coalesce(new,old);
  end if;

  if tg_table_name = 'orders' and tg_op = 'UPDATE' and old.status is distinct from new.status then
    status_label := case new.status
      when 'completed' then 'مكتمل'
      when 'fulfilled' then 'تم التنفيذ'
      when 'delivered' then 'تم التسليم'
      when 'cancelled' then 'ملغي'
      when 'failed' then 'تعذر التنفيذ'
      else new.status
    end;
    insert into public.baran_notifications
      (recipient_id,audience,kind,title,body,entity_type,entity_id)
    values
      (new.user_id,'customer','order_status','تحديث حالة الطلب',
       'تم تحديث حالة طلبك ' || new.product_code || ' إلى: ' || status_label || '.',
       'order',new.id);
  end if;
  return coalesce(new,old);
end;
$$;

drop trigger if exists baran_notify_deposit_insert on public.deposit_requests;
create trigger baran_notify_deposit_insert
after insert on public.deposit_requests
for each row execute function public.baran_emit_notifications();

drop trigger if exists baran_notify_deposit_update on public.deposit_requests;
create trigger baran_notify_deposit_update
after update of status on public.deposit_requests
for each row execute function public.baran_emit_notifications();

drop trigger if exists baran_notify_feedback_insert on public.customer_feedback;
create trigger baran_notify_feedback_insert
after insert on public.customer_feedback
for each row execute function public.baran_emit_notifications();

drop trigger if exists baran_notify_feedback_update on public.customer_feedback;
create trigger baran_notify_feedback_update
after update of status, admin_reply on public.customer_feedback
for each row execute function public.baran_emit_notifications();

drop trigger if exists baran_notify_order_update on public.orders;
create trigger baran_notify_order_update
after update of status on public.orders
for each row execute function public.baran_emit_notifications();
