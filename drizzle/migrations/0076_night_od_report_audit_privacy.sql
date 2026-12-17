ALTER TABLE public.night_od_roster ADD COLUMN reported boolean NOT NULL DEFAULT false;
UPDATE public.night_od_roster d SET reported=true WHERE EXISTS(SELECT 1 FROM public.night_od_reports r WHERE r.roster_id=d.id);

CREATE FUNCTION public.night_od_report_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rec jsonb:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END; headers jsonb;
BEGIN
  BEGIN headers:=nullif(current_setting('request.headers',true),'')::jsonb; EXCEPTION WHEN OTHERS THEN headers:='{}'; END;
  INSERT INTO public.audit_logs(user_id,user_email,action,table_name,record_id,details,ip_address)
    VALUES(auth.uid(),(SELECT email FROM public.profiles WHERE id=auth.uid()),TG_OP,TG_TABLE_NAME,rec->>'id',
      jsonb_build_object('id',rec->'id','roster_id',rec->'roster_id','officer_id',rec->'officer_id','duty_date',rec->'duty_date','submitted_by',rec->'submitted_by','submitted_at',rec->'submitted_at'),
      coalesce(headers->>'x-forwarded-for',headers->>'cf-connecting-ip'));
  IF TG_OP='INSERT' THEN UPDATE public.night_od_roster SET reported=true WHERE id=NEW.roster_id; END IF;
  RETURN coalesce(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION public.night_od_report_audit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER audit_night_od_reports ON public.night_od_reports;
CREATE TRIGGER audit_night_od_reports AFTER INSERT OR UPDATE OR DELETE ON public.night_od_reports FOR EACH ROW EXECUTE FUNCTION public.night_od_report_audit();
COMMENT ON TRIGGER audit_night_od_reports ON public.night_od_reports IS 'Metadata only: report contents stay out of audit_logs so audit readers cannot read them.';