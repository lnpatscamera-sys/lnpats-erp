CREATE OR REPLACE FUNCTION public.ict_ticket_people(_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT jsonb_build_object(
    'technician', (SELECT jsonb_build_object('user_id',o.user_id,'name',o.full_name,'rank',o.rank,'position',o.position,'phone',o.phone,'email',o.official_email) FROM officers o WHERE o.id=t.assigned_to),
    'requester', (SELECT jsonb_build_object('user_id',o.user_id,'name',o.full_name,'rank',o.rank,'position',o.position,'phone',o.phone,'section',(SELECT name FROM sections s WHERE s.id=o.section_id)) FROM officers o WHERE o.id=t.reported_by))
  FROM tickets t WHERE t.id=_id AND auth.uid() IS NOT NULL AND (ict_staff() OR t.id IN (SELECT ict_my_ticket_ids()))
$fn$;