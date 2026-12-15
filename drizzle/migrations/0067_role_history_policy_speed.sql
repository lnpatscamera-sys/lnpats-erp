drop policy "own role history or hr and command" on public.role_history;
create policy "own role history or hr and command" on public.role_history for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_any_role((select auth.uid()), array['hr_admin','hr_officer','commandant','deputy_commandant']::public.app_role[])));