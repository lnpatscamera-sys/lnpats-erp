CREATE OR REPLACE FUNCTION public.night_od_submit(_roster uuid, _payload jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r night_od_roster; p jsonb; k text; nm text; seen text[]:='{}'; clean jsonb:='[]'::jsonb; new_id uuid;
  tm integer:=0; tf integer:=0; ts integer:=0; tp integer:=0; inc text:=btrim(coalesce(_payload->>'incidents',''));
  sick text:=nullif(btrim(coalesce(_payload->>'sick_call_response','')),'');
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
    FOREACH k IN ARRAY ARRAY['total_element','dismissed'] LOOP
      IF p ? k AND coalesce(p->>k,'') !~ '^[0-9]{1,5}$' THEN RAISE EXCEPTION 'Enter a non-negative whole number for % in platoon %', replace(k,'_',' '), nm; END IF;
    END LOOP;
    tm:=tm+(p->>'male')::integer; tf:=tf+(p->>'female')::integer; ts:=ts+(p->>'sick_call')::integer; tp:=tp+(p->>'on_pass')::integer;
    clean:=clean||jsonb_build_array(jsonb_build_object('platoon',nm,'male',(p->>'male')::integer,'female',(p->>'female')::integer,'sick_call',(p->>'sick_call')::integer,'on_pass',(p->>'on_pass')::integer) || CASE WHEN p ? 'total_element' THEN jsonb_build_object('total_element',(p->>'total_element')::integer) ELSE '{}'::jsonb END || CASE WHEN p ? 'dismissed' THEN jsonb_build_object('dismissed',(p->>'dismissed')::integer) ELSE '{}'::jsonb END);
  END LOOP;
  IF ts>0 AND sick IS NULL THEN RAISE EXCEPTION 'State the response taken for the recruits on sick call'; END IF;
  INSERT INTO night_od_reports(roster_id,officer_id,officer_name,officer_rank,duty_date,platoons,total_male,total_female,total_sick_call,total_on_pass,incidents,remarks,submitted_by,sick_call_response,incident_response)
    VALUES(r.id,r.officer_id,r.officer_name,r.officer_rank,r.duty_date,clean,tm,tf,ts,tp,inc,nullif(btrim(coalesce(_payload->>'remarks','')),''),auth.uid(),sick,nullif(btrim(coalesce(_payload->>'incident_response','')),'')) RETURNING id INTO new_id;
  PERFORM public.command_notify(public.night_od_a6_user(),'Night OD report received',coalesce(r.officer_rank||' ','')||r.officer_name||' submitted the Night OD report for '||to_char(r.duty_date,'DD Mon YYYY')||': '||tm||' male, '||tf||' female, '||ts||' sick call, '||tp||' on pass.','night-od-report:'||new_id);
  RETURN new_id;
END $$;