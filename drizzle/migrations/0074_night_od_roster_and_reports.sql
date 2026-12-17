CREATE FUNCTION public.night_od_a6_user() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT o.user_id FROM reporting_lines l JOIN offices f ON f.id=l.office_id JOIN officers o ON o.id=l.officer_id
  WHERE l.kind='Department Head' AND f.name='Assistant Commissioner for Administration' AND o.user_id IS NOT NULL LIMIT 1 $$;
REVOKE ALL ON FUNCTION public.night_od_a6_user() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.night_od_recipient() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT auth.uid() IS NOT NULL AND (auth.uid()=public.night_od_a6_user() OR public.has_any_role(auth.uid(),ARRAY[]::public.app_role[])) $$;
REVOKE ALL ON FUNCTION public.night_od_recipient() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.night_od_recipient() TO authenticated, service_role;

CREATE FUNCTION public.night_od_my_officer() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT id FROM officers WHERE user_id=auth.uid() ORDER BY created_at LIMIT 1 $$;
REVOKE ALL ON FUNCTION public.night_od_my_officer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.night_od_my_officer() TO authenticated, service_role;

CREATE TABLE public.night_od_roster(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  officer_id uuid NOT NULL REFERENCES public.officers(id),
  officer_name text NOT NULL,
  officer_rank text,
  duty_date date NOT NULL,
  notes text,
  assigned_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(officer_id,duty_date)
);
CREATE INDEX night_od_roster_date_idx ON public.night_od_roster(duty_date);
GRANT SELECT ON public.night_od_roster TO authenticated;
GRANT ALL ON public.night_od_roster TO service_role;
ALTER TABLE public.night_od_roster ENABLE ROW LEVEL SECURITY;
CREATE POLICY night_od_roster_read ON public.night_od_roster FOR SELECT TO authenticated
  USING ((select public.hr_staff()) OR (select public.night_od_recipient()) OR officer_id=(select public.night_od_my_officer()));
CREATE TRIGGER audit_night_od_roster AFTER INSERT OR UPDATE OR DELETE ON public.night_od_roster FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

CREATE TABLE public.night_od_reports(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  roster_id uuid NOT NULL UNIQUE REFERENCES public.night_od_roster(id),
  officer_id uuid NOT NULL REFERENCES public.officers(id),
  officer_name text NOT NULL,
  officer_rank text,
  duty_date date NOT NULL,
  platoons jsonb NOT NULL,
  total_male integer NOT NULL,
  total_female integer NOT NULL,
  total_sick_call integer NOT NULL,
  total_on_pass integer NOT NULL,
  incidents text NOT NULL,
  remarks text,
  submitted_by uuid NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX night_od_reports_officer_idx ON public.night_od_reports(officer_id);
CREATE INDEX night_od_reports_author_idx ON public.night_od_reports(submitted_by, duty_date DESC);
CREATE INDEX night_od_reports_date_idx ON public.night_od_reports(duty_date DESC);
GRANT SELECT ON public.night_od_reports TO authenticated;
GRANT ALL ON public.night_od_reports TO service_role;
ALTER TABLE public.night_od_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY night_od_reports_read ON public.night_od_reports FOR SELECT TO authenticated
  USING ((select public.night_od_recipient()) OR submitted_by=(select auth.uid()));
CREATE TRIGGER audit_night_od_reports AFTER INSERT OR UPDATE OR DELETE ON public.night_od_reports FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();

CREATE FUNCTION public.night_od_assign(_officer uuid, _date date, _notes text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o officers; new_id uuid; today date:=(now() AT TIME ZONE 'Africa/Monrovia')::date;
BEGIN
  IF NOT public.hr_staff() THEN RAISE EXCEPTION 'Only Human Resource staff can make the Night OD roster'; END IF;
  IF _date IS NULL OR _date<today THEN RAISE EXCEPTION 'Choose today or a later date'; END IF;
  SELECT * INTO o FROM officers WHERE id=_officer;
  IF o.id IS NULL OR o.employment_status IS DISTINCT FROM 'Active' THEN RAISE EXCEPTION 'Choose an active officer'; END IF;
  IF o.user_id IS NULL THEN RAISE EXCEPTION 'This officer has no account yet and could not submit the report'; END IF;
  IF EXISTS(SELECT 1 FROM night_od_roster WHERE officer_id=_officer AND duty_date=_date) THEN RAISE EXCEPTION 'This officer is already Night OD on that date'; END IF;
  INSERT INTO night_od_roster(officer_id,officer_name,officer_rank,duty_date,notes,assigned_by)
    VALUES(o.id,o.full_name,o.rank,_date,nullif(btrim(coalesce(_notes,'')),''),auth.uid()) RETURNING id INTO new_id;
  PERFORM public.command_notify(o.user_id,'Night OD duty assigned','You are selected to work as Night OD on '||to_char(_date,'DD Mon YYYY')||'. Conduct the recruit head count and submit the Night OD report.','night-od:'||new_id);
  RETURN new_id;
END $$;

CREATE FUNCTION public.night_od_remove(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r night_od_roster;
BEGIN
  IF NOT public.hr_staff() THEN RAISE EXCEPTION 'Only Human Resource staff can change the Night OD roster'; END IF;
  SELECT * INTO r FROM night_od_roster WHERE id=_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Night OD duty not found'; END IF;
  IF EXISTS(SELECT 1 FROM night_od_reports WHERE roster_id=_id) THEN RAISE EXCEPTION 'A report was already submitted for this duty; it cannot be removed'; END IF;
  DELETE FROM night_od_roster WHERE id=_id;
  PERFORM public.command_notify((SELECT user_id FROM officers WHERE id=r.officer_id),'Night OD duty removed','Your Night OD duty on '||to_char(r.duty_date,'DD Mon YYYY')||' was removed from the roster.','night-od-removed:'||_id);
END $$;

CREATE FUNCTION public.night_od_submit(_roster uuid, _payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r night_od_roster; p jsonb; k text; nm text; seen text[]:='{}'; clean jsonb:='[]'::jsonb; new_id uuid;
  tm integer:=0; tf integer:=0; ts integer:=0; tp integer:=0; inc text:=btrim(coalesce(_payload->>'incidents',''));
  today date:=(now() AT TIME ZONE 'Africa/Monrovia')::date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO r FROM night_od_roster WHERE id=_roster FOR UPDATE;
  IF r.id IS NULL OR NOT EXISTS(SELECT 1 FROM officers WHERE id=r.officer_id AND user_id=auth.uid()) THEN RAISE EXCEPTION 'Only the officer selected as Night OD can submit this report'; END IF;
  IF today<r.duty_date THEN RAISE EXCEPTION 'The report can be submitted from your duty date'; END IF;
  IF today>r.duty_date+1 THEN RAISE EXCEPTION 'The time to submit this report has passed'; END IF;
  IF EXISTS(SELECT 1 FROM night_od_reports WHERE roster_id=_roster) THEN RAISE EXCEPTION 'The report for this duty was already submitted'; END IF;
  IF jsonb_typeof(_payload->'platoons') IS DISTINCT FROM 'array' OR jsonb_array_length(_payload->'platoons')=0 THEN RAISE EXCEPTION 'Add at least one platoon'; END IF;
  IF inc='' THEN RAISE EXCEPTION 'State the incidents, or write that there was no incident'; END IF;
  FOR p IN SELECT * FROM jsonb_array_elements(_payload->'platoons') LOOP
    nm:=btrim(coalesce(p->>'platoon',''));
    IF nm='' THEN RAISE EXCEPTION 'Every platoon needs a name'; END IF;
    IF lower(nm)=ANY(seen) THEN RAISE EXCEPTION 'Platoon % is entered twice', nm; END IF;
    seen:=seen||lower(nm);
    FOREACH k IN ARRAY ARRAY['male','female','sick_call','on_pass'] LOOP
      IF coalesce(p->>k,'') !~ '^[0-9]{1,5}$' THEN RAISE EXCEPTION 'Enter a whole number for every count in platoon %', nm; END IF;
    END LOOP;
    tm:=tm+(p->>'male')::integer; tf:=tf+(p->>'female')::integer; ts:=ts+(p->>'sick_call')::integer; tp:=tp+(p->>'on_pass')::integer;
    clean:=clean||jsonb_build_array(jsonb_build_object('platoon',nm,'male',(p->>'male')::integer,'female',(p->>'female')::integer,'sick_call',(p->>'sick_call')::integer,'on_pass',(p->>'on_pass')::integer));
  END LOOP;
  INSERT INTO night_od_reports(roster_id,officer_id,officer_name,officer_rank,duty_date,platoons,total_male,total_female,total_sick_call,total_on_pass,incidents,remarks,submitted_by)
    VALUES(r.id,r.officer_id,r.officer_name,r.officer_rank,r.duty_date,clean,tm,tf,ts,tp,inc,nullif(btrim(coalesce(_payload->>'remarks','')),''),auth.uid()) RETURNING id INTO new_id;
  PERFORM public.command_notify(public.night_od_a6_user(),'Night OD report received',coalesce(r.officer_rank||' ','')||r.officer_name||' submitted the Night OD report for '||to_char(r.duty_date,'DD Mon YYYY')||': '||tm||' male, '||tf||' female, '||ts||' sick call, '||tp||' on pass.','night-od-report:'||new_id);
  RETURN new_id;
END $$;

REVOKE ALL ON FUNCTION public.night_od_assign(uuid,date,text), public.night_od_remove(uuid), public.night_od_submit(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.night_od_assign(uuid,date,text), public.night_od_remove(uuid), public.night_od_submit(uuid,jsonb) TO authenticated, service_role;