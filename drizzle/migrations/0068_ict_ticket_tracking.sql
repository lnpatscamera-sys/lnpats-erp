ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS assigned_name text,
  ADD COLUMN IF NOT EXISTS service_group text,
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS first_response_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolution_summary text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.ict_ticket_validation() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $fn$
BEGIN
  IF NEW.created_by IS NOT NULL AND (NEW.priority IS NULL OR NEW.priority NOT IN ('Low','Medium','High','Critical') OR NEW.status IS NULL OR NEW.status NOT IN ('Submitted','Under Review','Assigned','In Progress','Pending User Response','Pending Parts','Escalated','Resolved','Closed','Reopened')) THEN
    RAISE EXCEPTION 'Invalid ticket priority or status';
  END IF;
  RETURN NEW;
END $fn$;

UPDATE public.tickets t SET
  status = CASE WHEN t.status='Open' AND t.assigned_to IS NOT NULL THEN 'Assigned' WHEN t.status='Open' THEN 'Submitted' WHEN t.status='Pending' THEN 'Pending User Response' ELSE t.status END,
  assigned_name = (SELECT full_name FROM public.officers o WHERE o.id=t.assigned_to),
  resolution_summary = CASE WHEN t.status IN ('Resolved','Closed') THEN (SELECT h->>'note' FROM jsonb_array_elements(t.history) h WHERE h->>'action'='status' ORDER BY h->>'at' DESC LIMIT 1) END,
  updated_at = coalesce(t.resolved_at, t.created_at, now());

CREATE UNIQUE INDEX IF NOT EXISTS tickets_ticket_number_key ON public.tickets(ticket_number);
CREATE INDEX IF NOT EXISTS tickets_created_by_idx ON public.tickets(created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS tickets_assigned_to_idx ON public.tickets(assigned_to);
CREATE INDEX IF NOT EXISTS tickets_reported_by_idx ON public.tickets(reported_by);

CREATE TABLE public.ticket_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.tickets(id),
  actor uuid,
  actor_name text NOT NULL DEFAULT 'Staff',
  is_ict boolean NOT NULL DEFAULT false,
  event text NOT NULL,
  status text,
  note text,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.ticket_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.tickets(id),
  parent_id uuid REFERENCES public.ticket_comments(id),
  author uuid NOT NULL,
  author_name text NOT NULL,
  is_ict boolean NOT NULL DEFAULT false,
  body text NOT NULL,
  mentions jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.ticket_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.tickets(id),
  comment_id uuid REFERENCES public.ticket_comments(id),
  path text NOT NULL UNIQUE,
  name text NOT NULL,
  size bigint,
  uploaded_by uuid NOT NULL,
  uploader_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.ticket_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL UNIQUE REFERENCES public.tickets(id),
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  rated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_updates_ticket_idx ON public.ticket_updates(ticket_id, created_at);
CREATE INDEX ticket_comments_ticket_idx ON public.ticket_comments(ticket_id, created_at);
CREATE INDEX ticket_comments_parent_idx ON public.ticket_comments(parent_id);
CREATE INDEX ticket_attachments_ticket_idx ON public.ticket_attachments(ticket_id);
CREATE INDEX ticket_attachments_comment_idx ON public.ticket_attachments(comment_id);
CREATE INDEX ticket_ratings_rated_by_idx ON public.ticket_ratings(rated_by);

GRANT SELECT ON public.ticket_updates, public.ticket_comments, public.ticket_attachments, public.ticket_ratings TO authenticated;
GRANT ALL ON public.ticket_updates, public.ticket_comments, public.ticket_attachments, public.ticket_ratings TO service_role;
ALTER TABLE public.ticket_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_ratings ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.ict_my_ticket_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT t.id FROM tickets t
  WHERE auth.uid() IS NOT NULL AND (t.created_by = auth.uid()
     OR t.reported_by IN (SELECT id FROM officers WHERE user_id = auth.uid())
     OR t.assigned_to IN (SELECT id FROM officers WHERE user_id = auth.uid()))
$fn$;
REVOKE EXECUTE ON FUNCTION public.ict_my_ticket_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ict_my_ticket_ids() TO authenticated, service_role;

CREATE POLICY ticket_updates_read ON public.ticket_updates FOR SELECT TO authenticated USING ((SELECT public.ict_staff()) OR ticket_id IN (SELECT public.ict_my_ticket_ids()));
CREATE POLICY ticket_comments_read ON public.ticket_comments FOR SELECT TO authenticated USING ((SELECT public.ict_staff()) OR ticket_id IN (SELECT public.ict_my_ticket_ids()));
CREATE POLICY ticket_attachments_read ON public.ticket_attachments FOR SELECT TO authenticated USING ((SELECT public.ict_staff()) OR ticket_id IN (SELECT public.ict_my_ticket_ids()));
CREATE POLICY ticket_ratings_read ON public.ticket_ratings FOR SELECT TO authenticated USING ((SELECT public.ict_staff()) OR rated_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS ict_ticket_read ON public.tickets;
CREATE POLICY ict_ticket_read ON public.tickets FOR SELECT TO authenticated USING ((SELECT public.ict_staff()) OR id IN (SELECT public.ict_my_ticket_ids()));

CREATE TRIGGER audit_ticket_updates AFTER INSERT OR UPDATE OR DELETE ON public.ticket_updates FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();
CREATE TRIGGER audit_ticket_comments AFTER INSERT OR UPDATE OR DELETE ON public.ticket_comments FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();
CREATE TRIGGER audit_ticket_attachments AFTER INSERT OR UPDATE OR DELETE ON public.ticket_attachments FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();
CREATE TRIGGER audit_ticket_ratings AFTER INSERT OR UPDATE OR DELETE ON public.ticket_ratings FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

INSERT INTO public.ticket_updates(ticket_id, actor, actor_name, is_ict, event, status, note, created_at)
SELECT t.id, nullif(h->>'actor','')::uuid,
  coalesce((SELECT full_name FROM public.officers WHERE user_id = nullif(h->>'actor','')::uuid LIMIT 1), 'Staff'),
  nullif(h->>'actor','')::uuid IS DISTINCT FROM t.created_by,
  CASE h->>'action' WHEN 'create' THEN 'Ticket submitted' WHEN 'assign' THEN 'Assigned to ICT Officer' WHEN 'status' THEN 'Status updated' WHEN 'note' THEN 'Note added' WHEN 'close' THEN 'Ticket closed' WHEN 'reopen' THEN 'Ticket reopened' ELSE initcap(coalesce(h->>'action','Update')) END,
  NULL, h->>'note', coalesce(nullif(h->>'at','')::timestamptz, t.created_at, now())
FROM public.tickets t, jsonb_array_elements(t.history) h;

CREATE OR REPLACE FUNCTION public.ict_directory() RETURNS TABLE(id uuid,full_name text,office_id uuid,section_id uuid,user_id uuid,is_technician boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT o.id,o.full_name,o.office_id,o.section_id,o.user_id,EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=o.user_id AND ur.role IN ('ict_admin','ict_officer','system_admin')) FROM officers o WHERE auth.uid() IS NOT NULL AND (NOT public.officer_personal_only() OR o.user_id=auth.uid())
$fn$;

CREATE OR REPLACE FUNCTION public.ict_file_access(_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT EXISTS(SELECT 1 FROM ict_records r WHERE r.attachments @> jsonb_build_array(jsonb_build_object('path',_path)) AND (ict_staff() OR r.created_by=auth.uid() OR (r.kind='requests' AND ict_supervisor(r.officer_id)) OR (r.kind='knowledge' AND r.status='Published') OR (r.kind<>'accounts' AND has_any_role(auth.uid(),ARRAY['commandant']::app_role[]))))
      OR EXISTS(SELECT 1 FROM ticket_attachments a WHERE a.path=_path AND (ict_staff() OR a.ticket_id IN (SELECT ict_my_ticket_ids())))
$fn$;

CREATE FUNCTION public.ict_ticket_people(_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT jsonb_build_object(
    'technician', (SELECT jsonb_build_object('name',o.full_name,'rank',o.rank,'position',o.position,'phone',o.phone,'email',o.official_email) FROM officers o WHERE o.id=t.assigned_to),
    'requester', (SELECT jsonb_build_object('name',o.full_name,'rank',o.rank,'position',o.position,'phone',o.phone,'section',(SELECT name FROM sections s WHERE s.id=o.section_id)) FROM officers o WHERE o.id=t.reported_by))
  FROM tickets t WHERE t.id=_id AND auth.uid() IS NOT NULL AND (ict_staff() OR t.id IN (SELECT ict_my_ticket_ids()))
$fn$;
REVOKE EXECUTE ON FUNCTION public.ict_ticket_people(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ict_ticket_people(uuid) TO authenticated, service_role;

CREATE FUNCTION public.ict_ticket_action(_id uuid, _action text, _payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  u uuid := auth.uid(); v jsonb := coalesce(_payload,'{}'); staff boolean; o uuid; me text;
  t tickets; own boolean := false; mine boolean := false; ict boolean := false;
  tech uuid; techname text; techuser uuid; newstatus text; ev text; det jsonb := '{}';
  note text := nullif(trim(v->>'note'),''); upd uuid; cid uuid; f jsonb; p text; requester uuid;
  yr text; num text; subj text; rmsg text; tmsg text; smsg text; k text; m jsonb; mu uuid; sz bigint;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  staff := ict_staff();
  SELECT id, full_name INTO o, me FROM officers WHERE user_id = u ORDER BY (employment_status = 'Active') DESC NULLS LAST LIMIT 1;
  me := coalesce(me, 'Staff');

  IF _action = 'create' THEN
    IF nullif(trim(v->>'subject'),'') IS NULL OR nullif(trim(v->>'description'),'') IS NULL OR nullif(trim(v->>'category'),'') IS NULL THEN RAISE EXCEPTION 'Subject, category and description are required'; END IF;
    IF coalesce(nullif(v->>'priority',''),'Medium') NOT IN ('Low','Medium','High','Critical') THEN RAISE EXCEPTION 'Invalid priority'; END IF;
    yr := to_char(now() AT TIME ZONE 'Africa/Monrovia','YYYY');
    PERFORM pg_advisory_xact_lock(hashtext('ict_ticket_number'));
    num := 'ICT-'||yr||'-'||lpad((SELECT count(*)+1 FROM tickets WHERE ticket_number LIKE 'ICT-'||yr||'-%')::text,3,'0');
    INSERT INTO tickets(ticket_number,reported_by,issue_type,service_group,priority,description,status,created_by,subject,requester_name,department_id,phone,email,history)
    VALUES(num,o,trim(v->>'category'),nullif(v->>'service_group',''),coalesce(nullif(v->>'priority',''),'Medium'),trim(v->>'description'),'Submitted',u,trim(v->>'subject'),me,
      coalesce(nullif(v->>'department_id','')::uuid,(SELECT office_id FROM officers WHERE id=o)),nullif(v->>'phone',''),nullif(v->>'email',''),'[]')
    RETURNING id INTO _id;
    SELECT * INTO t FROM tickets WHERE id=_id;
    own := true; newstatus := 'Submitted'; ev := 'Ticket submitted';
    rmsg := format('Your ICT Ticket %s has been submitted.', num);
    smsg := format('New ICT Ticket %s from %s: %s', num, me, t.subject);
  ELSE
    SELECT * INTO t FROM tickets WHERE id=_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ticket not found'; END IF;
    own := t.created_by = u OR EXISTS(SELECT 1 FROM officers WHERE id=t.reported_by AND user_id=u);
    mine := EXISTS(SELECT 1 FROM officers WHERE id=t.assigned_to AND user_id=u);
    ict := staff OR mine;
    IF NOT (own OR ict) THEN RAISE EXCEPTION 'Access Denied'; END IF;
    num := t.ticket_number; subj := t.subject; newstatus := t.status;

    IF _action = 'comment' THEN
      IF nullif(trim(v->>'body'),'') IS NULL THEN RAISE EXCEPTION 'Write a comment first'; END IF;
      IF nullif(v->>'parent_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM ticket_comments WHERE id=(v->>'parent_id')::uuid AND ticket_id=_id) THEN RAISE EXCEPTION 'Reply target not found'; END IF;
      INSERT INTO ticket_comments(ticket_id,parent_id,author,author_name,is_ict,body) VALUES(_id,nullif(v->>'parent_id','')::uuid,u,me,ict AND NOT own,trim(v->>'body')) RETURNING id INTO cid;
      IF own AND NOT ict THEN tmsg := format('%s commented on ICT Ticket %s.', me, num);
      ELSE rmsg := format('%s commented on your ICT Ticket %s.', me, num); END IF;
    ELSIF _action = 'review' THEN
      IF NOT staff THEN RAISE EXCEPTION 'ICT supervisor authority required'; END IF;
      IF t.status NOT IN ('Submitted','Reopened') THEN RAISE EXCEPTION 'Only submitted or reopened tickets can be put under review'; END IF;
      newstatus := 'Under Review'; ev := 'Under review by ICT Section';
      rmsg := format('Your ICT Ticket %s is under review by the ICT Section.', num);
    ELSIF _action = 'assign' THEN
      IF NOT staff THEN RAISE EXCEPTION 'ICT supervisor authority required'; END IF;
      IF t.status IN ('Resolved','Closed') THEN RAISE EXCEPTION 'Resolved or closed tickets cannot be assigned'; END IF;
      tech := nullif(v->>'technician_id','')::uuid;
      SELECT x.full_name, x.user_id INTO techname, techuser FROM officers x WHERE x.id=tech AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=x.user_id AND ur.role IN ('ict_admin','ict_officer','system_admin'));
      IF techname IS NULL THEN RAISE EXCEPTION 'Select an ICT officer'; END IF;
      IF tech IS NOT DISTINCT FROM t.assigned_to THEN RAISE EXCEPTION 'Ticket is already assigned to this ICT officer'; END IF;
      ev := CASE WHEN t.assigned_to IS NULL THEN 'Assigned to '||techname ELSE 'Transferred to '||techname END;
      det := jsonb_build_object('technician_id',tech,'technician',techname,'previous_technician',t.assigned_name);
      newstatus := 'Assigned';
      rmsg := format('Your ICT Ticket %s has been assigned to %s.', num, techname);
      tmsg := format('ICT Ticket %s has been assigned to you: %s', num, subj);
    ELSIF _action = 'start' THEN
      IF NOT ict THEN RAISE EXCEPTION 'ICT authority required'; END IF;
      IF t.assigned_to IS NULL OR t.status NOT IN ('Assigned','Reopened','Under Review','Pending User Response','Pending Parts','Escalated') THEN RAISE EXCEPTION 'Assign the ticket before starting work'; END IF;
      newstatus := 'In Progress'; ev := 'Work started';
      rmsg := format('Work has started on your ICT Ticket %s.', num);
    ELSIF _action = 'status' THEN
      IF NOT ict THEN RAISE EXCEPTION 'ICT authority required'; END IF;
      newstatus := v->>'status';
      IF newstatus IS NULL OR newstatus NOT IN ('In Progress','Pending User Response','Pending Parts','Escalated','Resolved') OR t.status IN ('Resolved','Closed') OR newstatus = t.status THEN RAISE EXCEPTION 'Invalid ticket status change'; END IF;
      IF note IS NULL THEN RAISE EXCEPTION 'Explain the status change'; END IF;
      ev := CASE newstatus WHEN 'Resolved' THEN 'Issue resolved - awaiting requester confirmation' WHEN 'Escalated' THEN 'Escalated to senior ICT personnel' WHEN 'Pending User Response' THEN 'Waiting for requester response' WHEN 'Pending Parts' THEN 'Waiting for parts or approval' ELSE 'Work in progress' END;
      rmsg := CASE newstatus WHEN 'Resolved' THEN format('Your ICT Ticket %s has been resolved. Please accept the resolution or reopen it within 7 days.', num)
                             WHEN 'Pending User Response' THEN format('ICT needs more information on your Ticket %s: %s', num, note)
                             ELSE format('Your ICT Ticket %s status changed to %s.', num, newstatus) END;
      IF newstatus = 'Escalated' THEN smsg := format('ICT Ticket %s was escalated by %s: %s', num, me, note); END IF;
    ELSIF _action = 'update' THEN
      IF NOT ict THEN RAISE EXCEPTION 'ICT authority required'; END IF;
      IF t.status = 'Closed' THEN RAISE EXCEPTION 'Closed tickets cannot be updated'; END IF;
      det := jsonb_strip_nulls(jsonb_build_object('work_performed',nullif(trim(v->>'work_performed'),''),'findings',nullif(trim(v->>'findings'),''),'equipment_replaced',nullif(trim(v->>'equipment_replaced'),''),'testing',nullif(trim(v->>'testing'),''),'requirements',nullif(trim(v->>'requirements'),'')));
      IF det = '{}'::jsonb THEN RAISE EXCEPTION 'Enter at least one work detail'; END IF;
      ev := 'Work update';
      rmsg := format('ICT added a work update to your Ticket %s.', num);
    ELSIF _action = 'accept' THEN
      IF NOT own THEN RAISE EXCEPTION 'Only the requester can accept the resolution'; END IF;
      IF t.status <> 'Resolved' THEN RAISE EXCEPTION 'Ticket is not awaiting confirmation'; END IF;
      newstatus := 'Closed'; ev := 'Resolution accepted - ticket closed';
      rmsg := format('Your ICT Ticket %s has been closed.', num);
      tmsg := format('%s accepted the resolution of ICT Ticket %s.', me, num);
    ELSIF _action = 'reopen' THEN
      IF t.status NOT IN ('Resolved','Closed') THEN RAISE EXCEPTION 'Only resolved or closed tickets can be reopened'; END IF;
      IF note IS NULL THEN RAISE EXCEPTION 'Give the reason for reopening'; END IF;
      IF NOT staff THEN
        IF NOT own THEN RAISE EXCEPTION 'Only the requester can reopen this ticket'; END IF;
        IF coalesce(t.resolved_at, t.updated_at) < now() - interval '7 days' THEN RAISE EXCEPTION 'Tickets can only be reopened within 7 days of resolution'; END IF;
      END IF;
      newstatus := 'Reopened'; ev := 'Ticket reopened';
      tmsg := format('ICT Ticket %s was reopened by %s: %s', num, me, note);
      smsg := tmsg;
      IF NOT own THEN rmsg := format('Your ICT Ticket %s was reopened by ICT.', num); END IF;
    ELSIF _action = 'rate' THEN
      IF NOT own THEN RAISE EXCEPTION 'Only the requester can rate the service'; END IF;
      IF t.status NOT IN ('Resolved','Closed') THEN RAISE EXCEPTION 'Rate the service after the ticket is resolved'; END IF;
      IF coalesce((v->>'rating')::int,0) NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Choose a rating from 1 to 5'; END IF;
      IF EXISTS(SELECT 1 FROM ticket_ratings WHERE ticket_id=_id) THEN RAISE EXCEPTION 'This ticket has already been rated'; END IF;
      INSERT INTO ticket_ratings(ticket_id,rating,comment,rated_by) VALUES(_id,(v->>'rating')::int,nullif(trim(v->>'comment'),''),u) RETURNING id INTO upd;
      RETURN jsonb_build_object('ticket_id',_id,'event_id',upd,'kind','rating');
    ELSE RAISE EXCEPTION 'Unknown ticket action'; END IF;

    UPDATE tickets SET status = newstatus,
      assigned_to = CASE WHEN _action='assign' THEN tech ELSE assigned_to END,
      assigned_name = CASE WHEN _action='assign' THEN techname ELSE assigned_name END,
      started_at = CASE WHEN newstatus='In Progress' THEN coalesce(started_at, now()) ELSE started_at END,
      resolved_at = CASE WHEN _action='status' AND newstatus='Resolved' THEN now() WHEN _action='reopen' THEN NULL ELSE resolved_at END,
      resolution_summary = CASE WHEN _action='status' AND newstatus='Resolved' THEN note ELSE resolution_summary END,
      closed_at = CASE WHEN _action='accept' THEN now() WHEN _action='reopen' THEN NULL ELSE closed_at END,
      first_response_at = CASE WHEN first_response_at IS NULL AND ict AND u IS DISTINCT FROM created_by THEN now() ELSE first_response_at END,
      updated_at = now()
    WHERE id=_id;
  END IF;

  IF ev IS NOT NULL THEN
    INSERT INTO ticket_updates(ticket_id,actor,actor_name,is_ict,event,status,note,details) VALUES(_id,u,me,ict AND NOT own,ev,newstatus,note,det) RETURNING id INTO upd;
  END IF;

  FOR f IN SELECT x FROM jsonb_array_elements(coalesce(v->'attachments','[]')) x LOOP
    p := f->>'path';
    SELECT (so.metadata->>'size')::bigint INTO sz FROM storage.objects so WHERE so.bucket_id='ict-files' AND so.name=p;
    IF NOT FOUND OR split_part(p,'/',1) <> u::text THEN RAISE EXCEPTION 'Invalid attachment'; END IF;
    IF coalesce(sz,0) > 20971520 THEN RAISE EXCEPTION 'Attachments must be 20 MB or smaller'; END IF;
    INSERT INTO ticket_attachments(ticket_id,comment_id,path,name,size,uploaded_by,uploader_name) VALUES(_id,cid,p,coalesce(nullif(f->>'name',''),'Attachment'),sz,u,me);
  END LOOP;

  k := 'ict-ticket:'||coalesce(upd,cid)::text;
  requester := t.created_by;
  IF techuser IS NULL THEN SELECT user_id INTO techuser FROM officers WHERE id=t.assigned_to; END IF;
  IF rmsg IS NOT NULL AND requester IS NOT NULL AND (requester <> u OR _action IN ('create','accept')) THEN
    INSERT INTO notifications(user_id,title,body,event_key) VALUES(requester,'ICT ticket '||num,rmsg,k) ON CONFLICT DO NOTHING;
  END IF;
  IF tmsg IS NOT NULL AND techuser IS NOT NULL AND techuser <> u AND techuser IS DISTINCT FROM requester THEN
    INSERT INTO notifications(user_id,title,body,event_key) VALUES(techuser,'ICT ticket '||num,tmsg,k) ON CONFLICT DO NOTHING;
  END IF;
  IF smsg IS NOT NULL OR (tmsg IS NOT NULL AND techuser IS NULL) THEN
    INSERT INTO notifications(user_id,title,body,event_key)
    SELECT DISTINCT ur.user_id,'ICT ticket '||num,coalesce(smsg,tmsg),k FROM user_roles ur WHERE ur.role='ict_admin' AND ur.user_id <> u AND ur.user_id IS DISTINCT FROM requester ON CONFLICT DO NOTHING;
  END IF;
  IF cid IS NOT NULL THEN
    FOR m IN SELECT x FROM jsonb_array_elements(coalesce(v->'mentions','[]')) x LOOP
      mu := nullif(m->>'user_id','')::uuid;
      IF mu IS NOT NULL AND mu <> u AND (mu = requester OR mu IS NOT DISTINCT FROM techuser OR has_any_role(mu, ARRAY['ict_admin']::app_role[])) THEN
        UPDATE ticket_comments SET mentions = mentions || jsonb_build_array(jsonb_build_object('user_id',mu,'name',(SELECT full_name FROM officers WHERE user_id=mu LIMIT 1))) WHERE id=cid;
        INSERT INTO notifications(user_id,title,body,event_key) VALUES(mu,'ICT ticket '||num,format('%s mentioned you on ICT Ticket %s.', me, num),k||':mention') ON CONFLICT DO NOTHING;
      END IF;
    END LOOP;
  END IF;
  RETURN jsonb_build_object('ticket_id',_id,'event_id',coalesce(upd,cid),'kind',CASE WHEN cid IS NOT NULL THEN 'comment' ELSE 'update' END);
END $fn$;
REVOKE EXECUTE ON FUNCTION public.ict_ticket_action(uuid,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ict_ticket_action(uuid,text,jsonb) TO authenticated, service_role;

DO $do$
DECLARE d text; marker text := 'BEGIN IF public.officer_personal_only()'; i int;
BEGIN
  SELECT pg_get_functiondef('public.ict_action(text,uuid,text,jsonb)'::regprocedure) INTO d;
  i := position(marker in d);
  IF i = 0 THEN RAISE EXCEPTION 'ict_action marker not found'; END IF;
  d := overlay(d placing 'BEGIN IF _module=''tickets'' THEN RETURN (public.ict_ticket_action(_id,_action,_payload)->>''ticket_id'')::uuid; END IF; IF public.officer_personal_only()' from i for length(marker));
  EXECUTE d;
END $do$;

CREATE VIEW public.ticket_assignments WITH (security_invoker = true) AS
  SELECT id, ticket_id, (details->>'technician_id')::uuid AS technician_id, details->>'technician' AS technician_name, actor AS assigned_by, actor_name AS assigned_by_name, note, created_at
  FROM public.ticket_updates WHERE details ? 'technician_id';
CREATE VIEW public.ticket_notifications WITH (security_invoker = true) AS
  SELECT id, user_id, title, body, read, created_at, event_key FROM public.notifications WHERE event_key LIKE 'ict-ticket:%';
CREATE VIEW public.ticket_audit_logs WITH (security_invoker = true) AS
  SELECT * FROM public.audit_logs WHERE table_name IN ('tickets','ticket_updates','ticket_comments','ticket_attachments','ticket_ratings');
GRANT SELECT ON public.ticket_assignments, public.ticket_notifications, public.ticket_audit_logs TO authenticated;
GRANT ALL ON public.ticket_assignments, public.ticket_notifications, public.ticket_audit_logs TO service_role;