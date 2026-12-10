DO $m$
DECLARE s text; g text[]:=ARRAY['recruitment_vacancies','recruitment_applicants','performance_appraisals','transfers','training_records','payroll_records','hr_reports'];
a text[]:=ARRAY['recruitment_vacancies','recruitment_applicants','performance_appraisals','promotions','transfers','training_records','disciplinary_actions','payroll_records','hr_reports'];
tail text:=$t$ ELSE RAISE EXCEPTION 'Invalid HR module'; END IF;$t$;
c_ins text; c_sel text; c_upd text; c_st text;
BEGIN
s:=pg_get_functiondef('public.hr_action(text,uuid,text,jsonb)'::regprocedure);
SELECT $t$new_status:=CASE WHEN _module IN ('transfers','appraisals') THEN 'Pending' ELSE 'Draft' END; $t$||string_agg(format($t$%s tbl=%L THEN INSERT INTO public.%I(officer_id,status,details,attachments,history,created_by) VALUES(oid,new_status,d,coalesce(_payload->'attachments','[]'),jsonb_build_array(h),auth.uid()) RETURNING id INTO rid;$t$,CASE WHEN o=1 THEN 'IF' ELSE 'ELSIF' END,t,t),' ' ORDER BY o)||tail INTO c_ins FROM unnest(g) WITH ORDINALITY u(t,o);
SELECT string_agg(format($t$%s tbl=%L THEN SELECT * INTO r FROM public.%I WHERE id=_id FOR UPDATE;$t$,CASE WHEN o=1 THEN 'IF' ELSE 'ELSIF' END,t,t),' ' ORDER BY o)||tail INTO c_sel FROM unnest(a) WITH ORDINALITY u(t,o);
SELECT string_agg(format($t$%s tbl=%L THEN UPDATE public.%I SET details=d,attachments=attachments||coalesce(_payload->'attachments','[]'),history=history||h WHERE id=_id;$t$,CASE WHEN o=1 THEN 'IF' ELSE 'ELSIF' END,t,t),' ' ORDER BY o)||tail INTO c_upd FROM unnest(g) WITH ORDINALITY u(t,o);
SELECT string_agg(format($t$%s tbl=%L THEN UPDATE public.%I SET status=new_status,details=details||(_payload-'attachments'),history=history||h WHERE id=_id;$t$,CASE WHEN o=1 THEN 'IF' ELSE 'ELSIF' END,t,t),' ' ORDER BY o)||tail INTO c_st FROM unnest(a) WITH ORDINALITY u(t,o);
s:=replace(s,$t$EXECUTE format('INSERT INTO public.%I(officer_id,status,details,attachments,history,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',tbl) INTO rid USING oid,CASE WHEN _module IN ('transfers','appraisals') THEN 'Pending' ELSE 'Draft' END,d,coalesce(_payload->'attachments','[]'),jsonb_build_array(h),auth.uid();$t$,c_ins);
s:=replace(s,$t$EXECUTE format('SELECT * FROM public.%I WHERE id=$1 FOR UPDATE',tbl) INTO r USING _id;$t$,c_sel);
s:=replace(s,$t$EXECUTE format('UPDATE public.%I SET details=$1,attachments=attachments||$2,history=history||$3 WHERE id=$4',tbl) USING d,coalesce(_payload->'attachments','[]'),h,_id;$t$,c_upd);
s:=replace(s,$t$EXECUTE format('UPDATE public.%I SET status=$1,details=details||$2,history=history||$3 WHERE id=$4',tbl) USING new_status,_payload-'attachments',h,_id;$t$,c_st);
IF position('EXECUTE' in s)>0 THEN RAISE EXCEPTION 'hr_action rewrite incomplete'; END IF;
EXECUTE s;
END $m$;