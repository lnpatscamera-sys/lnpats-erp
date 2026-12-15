create table public.role_history(
  id uuid primary key default gen_random_uuid(),
  officer_id uuid not null references public.officers(id),
  user_id uuid not null,
  old_roles public.app_role[] not null default '{}',
  new_role public.app_role not null,
  change_type text not null default 'Role Change' check (change_type in ('Role Assignment','Role Change','Promotion','Transfer','Demotion')),
  old_section_id uuid references public.sections(id),
  new_section_id uuid references public.sections(id),
  effective_date date not null default current_date,
  reason text not null,
  authorized_by text not null,
  remarks text,
  status text not null default 'pending' check (status in ('pending','applied','rejected','cancelled')),
  changed_by uuid not null,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  applied_at timestamptz,
  ip_address text,
  device text,
  created_at timestamptz not null default now()
);
create index role_history_officer_idx on public.role_history(officer_id);
create index role_history_user_idx on public.role_history(user_id);
create index role_history_status_idx on public.role_history(status);
create index role_history_old_section_idx on public.role_history(old_section_id);
create index role_history_new_section_idx on public.role_history(new_section_id);
grant select on public.role_history to authenticated;
grant all on public.role_history to service_role;
alter table public.role_history enable row level security;
create policy "own role history or hr and command" on public.role_history for select to authenticated
  using (user_id = auth.uid() or public.has_any_role(auth.uid(), array['hr_admin','hr_officer','commandant','deputy_commandant']::public.app_role[]));

create or replace function public.role_history_immutable() returns trigger language plpgsql set search_path=public as $$
begin
  if TG_OP='DELETE' then raise exception 'Role history cannot be deleted'; end if;
  if OLD.status <> 'pending' then raise exception 'Decided role history cannot be changed'; end if;
  return NEW;
end $$;
create trigger role_history_immutable before update or delete on public.role_history for each row execute function public.role_history_immutable();
create trigger audit_role_history after insert or update or delete on public.role_history for each row execute function public.audit_trigger();

create or replace function public.role_change_protected(_role public.app_role) returns boolean language sql immutable set search_path=public as $$
  select _role in ('system_admin','commandant') $$;
create or replace function public.role_change_sensitive(_role public.app_role) returns boolean language sql immutable set search_path=public as $$
  select _role = any(array['hr_admin','hr_officer','finance_officer','finance_admin','auditor','procurement_admin','ict_admin','dc_admin','dc_academy','assistant_commissioner','deputy_commandant']::public.app_role[]) $$;
create or replace function public.role_change_approvers() returns public.app_role[] language sql immutable set search_path=public as $$
  select array['commandant']::public.app_role[] $$;
create or replace function public.role_label(_role public.app_role) returns text language sql immutable set search_path=public as $$
  select replace(replace(replace(replace(initcap(replace(_role::text,'_',' ')),'Hr ','HR '),'Ict ','ICT '),'Iss ','ISS '),'Dc ','DC ') $$;

create or replace function public.role_change_apply(_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare r role_history; o officers; _old app_role[]; _from text; headers jsonb;
begin
  select * into r from role_history where id=_id for update;
  if r.id is null or r.status<>'pending' then raise exception 'Role change is not pending'; end if;
  select * into o from officers where id=r.officer_id for update;
  if o.user_id is null then raise exception 'This officer has no staff account'; end if;
  select coalesce(array_agg(role order by role),'{}') into _old from user_roles where user_id=o.user_id;
  if 'system_admin'=any(_old) and r.new_role<>'system_admin' and (select count(*) from user_roles where role='system_admin')<=1 then
    raise exception 'The last System Administrator cannot be changed';
  end if;
  delete from user_roles where user_id=o.user_id and role not in ('officer', r.new_role);
  insert into user_roles(user_id,role) values (o.user_id,'officer') on conflict do nothing;
  insert into user_roles(user_id,role) values (o.user_id,r.new_role) on conflict do nothing;
  if r.new_section_id is not null and r.new_section_id is distinct from o.section_id then
    update officers set section_id=r.new_section_id where id=o.id;
  end if;
  update role_history set status='applied', old_roles=_old, old_section_id=o.section_id, user_id=o.user_id, applied_at=now() where id=_id;
  select coalesce(string_agg(role_label(x), ', '),'Officer') into _from from unnest(_old) x where x<>'officer';
  perform command_notify(o.user_id, 'Your role has been updated',
    format('Your role has been changed from %s to %s effective %s. Your dashboard and menus now follow the new role.', _from, role_label(r.new_role), to_char(r.effective_date,'FMMonth FMDD, YYYY')),
    'role-change:'||_id);
  begin headers:=nullif(current_setting('request.headers',true),'')::jsonb; exception when others then headers:='{}'; end;
  insert into audit_logs(user_id,user_email,action,table_name,record_id,details,ip_address)
  values(auth.uid(),(select email from profiles where id=auth.uid()),'role_change','role_history',_id::text,
    jsonb_build_object('officer_id',o.id,'officer',o.full_name,'previous_roles',_old,'new_role',r.new_role,'change_type',r.change_type,'effective_date',r.effective_date,'requested_by',r.changed_by,'approved_by',r.decided_by,'device',coalesce(headers->>'user-agent',r.device)),
    coalesce(headers->>'x-forwarded-for',headers->>'cf-connecting-ip'));
end $$;

create or replace function public.hr_change_role(_officer uuid, _role public.app_role, _type text, _effective date, _reason text, _authorized_by text, _remarks text, _section uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o officers; _cur app_role[]; _admin boolean := public.has_role(auth.uid(),'system_admin'); _id uuid; headers jsonb;
begin
  if not public.hr_staff() then raise exception 'Only Human Resource can change roles'; end if;
  select * into o from officers where id=_officer;
  if o.id is null then raise exception 'Unknown officer'; end if;
  if o.user_id is null then raise exception 'Open a staff account for this officer before assigning a role'; end if;
  if o.user_id = auth.uid() then raise exception 'You cannot change your own role'; end if;
  if coalesce(trim(_reason),'')='' then raise exception 'Give the reason for the change'; end if;
  if coalesce(trim(_authorized_by),'')='' then raise exception 'State who authorized the change'; end if;
  if _effective is null or _effective > (now() at time zone 'Africa/Monrovia')::date then raise exception 'The effective date cannot be in the future'; end if;
  if _section is not null and not exists(select 1 from sections where id=_section) then raise exception 'Unknown section'; end if;
  select coalesce(array_agg(role),'{}') into _cur from user_roles where user_id=o.user_id;
  if not _admin and (role_change_protected(_role) or exists(select 1 from unnest(_cur) x where role_change_protected(x))) then
    raise exception 'Only a System Administrator can change the System Administrator or Commandant role';
  end if;
  if (select coalesce(array_agg(x order by x),'{}') from unnest(_cur) x where x<>'officer') = (case when _role='officer' then '{}'::app_role[] else array[_role] end)
     and (_section is null or _section is not distinct from o.section_id) then
    raise exception 'This officer already holds that role';
  end if;
  if exists(select 1 from role_history where officer_id=_officer and status='pending') then raise exception 'This officer already has a role change awaiting approval'; end if;
  begin headers:=nullif(current_setting('request.headers',true),'')::jsonb; exception when others then headers:='{}'; end;
  insert into role_history(officer_id,user_id,old_roles,new_role,change_type,old_section_id,new_section_id,effective_date,reason,authorized_by,remarks,changed_by,ip_address,device)
  values(_officer,o.user_id,_cur,_role,coalesce(nullif(trim(_type),''),'Role Change'),o.section_id,_section,_effective,trim(_reason),trim(_authorized_by),nullif(trim(_remarks),''),auth.uid(),
    coalesce(headers->>'x-forwarded-for',headers->>'cf-connecting-ip'),headers->>'user-agent') returning id into _id;
  if not _admin and role_change_sensitive(_role) then
    insert into notifications(user_id,title,body,event_key)
    select distinct ur.user_id,'Role change awaiting approval', format('HR requested %s for %s. Open Role Management to decide.', role_label(_role), o.full_name), 'role-change-request:'||_id||':'||ur.user_id
    from user_roles ur where ur.role = any(role_change_approvers()) on conflict do nothing;
    return jsonb_build_object('id',_id,'status','pending');
  end if;
  perform role_change_apply(_id);
  return jsonb_build_object('id',_id,'status','applied');
end $$;

create or replace function public.decide_role_change(_id uuid, _approve boolean, _note text) returns void language plpgsql security definer set search_path=public as $$
declare r role_history;
begin
  if not public.has_any_role(auth.uid(), role_change_approvers()) then raise exception 'You are not authorized to decide role changes'; end if;
  select * into r from role_history where id=_id for update;
  if r.id is null or r.status<>'pending' then raise exception 'Role change is not pending'; end if;
  if r.changed_by = auth.uid() then raise exception 'You cannot approve a role change you requested'; end if;
  if _approve then
    update role_history set decided_by=auth.uid(), decided_at=now(), decision_note=nullif(trim(_note),'') where id=_id;
    perform role_change_apply(_id);
  else
    if coalesce(trim(_note),'')='' then raise exception 'Give the reason for rejecting'; end if;
    update role_history set status='rejected', decided_by=auth.uid(), decided_at=now(), decision_note=trim(_note) where id=_id;
  end if;
  perform command_notify(r.changed_by, case when _approve then 'Role change approved' else 'Role change rejected' end,
    'Your role change request has been decided. Open Role Management for details.', 'role-change-decision:'||_id);
end $$;

create or replace function public.cancel_role_change(_id uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.hr_staff() then raise exception 'Only Human Resource can cancel'; end if;
  update role_history set status='cancelled', decided_by=auth.uid(), decided_at=now() where id=_id and status='pending';
  if not found then raise exception 'Role change is not pending'; end if;
end $$;

create or replace function public.role_directory() returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
  if not (public.hr_staff() or public.has_any_role(auth.uid(), role_change_approvers())) then raise exception 'Not authorized'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',o.id,'full_name',o.full_name,'service_number',o.service_number,'rank',o.rank,'position',o.position,
    'department',(select name from offices where id=o.office_id),'section',(select name from sections where id=o.section_id),'section_id',o.section_id,
    'supervisor',(select s.full_name from officers s where s.id=o.supervisor_id),
    'status',o.employment_status,'has_account',o.user_id is not null,
    'roles',(select coalesce(jsonb_agg(ur.role),'[]'::jsonb) from user_roles ur where ur.user_id=o.user_id)) order by o.full_name),'[]'::jsonb)
    from officers o);
end $$;

create or replace function public.role_history_list(_officer uuid default null) returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
  if not (public.hr_staff() or public.has_any_role(auth.uid(), array['commandant','deputy_commandant']::app_role[])) then raise exception 'Not authorized'; end if;
  return (select coalesce(jsonb_agg(x order by x.created_at desc),'[]'::jsonb) from (
    select h.id,h.officer_id,o.full_name as officer,o.service_number,o.rank,(select name from offices where id=o.office_id) as department,
      h.old_roles,h.new_role,h.change_type,(select name from sections where id=h.old_section_id) as old_section,(select name from sections where id=h.new_section_id) as new_section,
      h.effective_date,h.reason,h.authorized_by,h.remarks,h.status,h.changed_by,(select full_name from profiles where id=h.changed_by) as changed_by_name,
      (select full_name from profiles where id=h.decided_by) as decided_by_name,h.decided_at,h.decision_note,h.applied_at,h.created_at
    from role_history h join officers o on o.id=h.officer_id
    where _officer is null or h.officer_id=_officer
    order by h.created_at desc limit 2000) x);
end $$;

revoke execute on function public.role_change_apply(uuid), public.hr_change_role(uuid,public.app_role,text,date,text,text,text,uuid), public.decide_role_change(uuid,boolean,text), public.cancel_role_change(uuid), public.role_directory(), public.role_history_list(uuid) from public, anon, authenticated;
grant execute on function public.hr_change_role(uuid,public.app_role,text,date,text,text,text,uuid), public.decide_role_change(uuid,boolean,text), public.cancel_role_change(uuid), public.role_directory(), public.role_history_list(uuid) to authenticated;