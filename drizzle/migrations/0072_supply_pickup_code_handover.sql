ALTER TABLE public.supply_requests ADD COLUMN receiver_name text, ADD COLUMN receiver_rank text, ADD COLUMN receiver_position text, ADD COLUMN receiver_contact text;

-- One-time pickup codes. Deliberately has no audit trigger: the code is a credential and must not be copied into audit rows; issue and handover events are recorded in supply_requests.history, which is audited.
CREATE TABLE public.supply_pickup_codes (
  request_id uuid PRIMARY KEY REFERENCES public.supply_requests(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL,
  code text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supply_pickup_codes_requested_by_idx ON public.supply_pickup_codes(requested_by);
GRANT SELECT ON public.supply_pickup_codes TO authenticated;
GRANT ALL ON public.supply_pickup_codes TO service_role;
ALTER TABLE public.supply_pickup_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "requester reads own pickup code" ON public.supply_pickup_codes FOR SELECT TO authenticated USING (requested_by = auth.uid());
COMMENT ON TABLE public.supply_pickup_codes IS 'One-time pickup codes readable only by the requester; written only by command_pickup_code_issue and command_supply_handover.';

CREATE FUNCTION public.command_pickup_code_issue(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r supply_requests; c text;
BEGIN
  SELECT * INTO r FROM supply_requests WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR r.workflow_kind<>'Command' OR r.approval_status<>'Approved' OR r.stage<>7 THEN RAISE EXCEPTION 'Request is not ready for pickup'; END IF;
  c:=lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint) % 1000000)::text,6,'0');
  INSERT INTO supply_pickup_codes(request_id,requested_by,code,attempts) VALUES(r.id,r.requested_by,c,0)
    ON CONFLICT(request_id) DO UPDATE SET code=EXCLUDED.code,attempts=0,created_at=now(),requested_by=EXCLUDED.requested_by;
  UPDATE supply_requests SET history=history||jsonb_build_object('action','pickup code sent','actor_id',auth.uid(),'by',coalesce((SELECT full_name FROM profiles WHERE id=auth.uid()),'System'),'at',now(),'note','A pickup code was sent to the requester''s account') WHERE id=r.id;
  PERFORM command_notify(r.requested_by,'Approved items are ready for pickup at Logistics.',r.request_number||' — Your pickup code is '||c||'. Give this code to the Logistics officer when you collect your items.',r.id||':ready:'||clock_timestamp());
END $$;
REVOKE ALL ON FUNCTION public.command_pickup_code_issue(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.command_supply_send_code(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT has_any_role(auth.uid(),ARRAY['storekeeper']::app_role[]) THEN RAISE EXCEPTION 'Logistics authority required'; END IF;
  PERFORM command_pickup_code_issue(_id);
END $$;
REVOKE ALL ON FUNCTION public.command_supply_send_code(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.command_supply_send_code(uuid) TO authenticated;

CREATE FUNCTION public.command_supply_handover(_id uuid,_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r supply_requests; pc supply_pickup_codes; nm text; rk text; ps text; ct text; entered text; max_tries CONSTANT integer:=5;
BEGIN
  IF auth.uid() IS NULL OR NOT has_any_role(auth.uid(),ARRAY['storekeeper']::app_role[]) THEN RAISE EXCEPTION 'Logistics authority required'; END IF;
  SELECT * INTO r FROM supply_requests WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR r.workflow_kind<>'Command' OR r.approval_status<>'Approved' OR r.stage<>7 THEN RAISE EXCEPTION 'Request is not ready for pickup'; END IF;
  nm:=nullif(trim(_payload->>'receiver_name'),''); rk:=nullif(trim(_payload->>'receiver_rank'),''); ps:=nullif(trim(_payload->>'receiver_position'),''); ct:=nullif(trim(_payload->>'receiver_contact'),''); entered:=regexp_replace(coalesce(_payload->>'code',''),'\s','','g');
  IF nm IS NULL OR rk IS NULL OR ps IS NULL OR ct IS NULL THEN RAISE EXCEPTION 'Receiver name, rank, position and contact are required'; END IF;
  IF coalesce(_payload->>'acknowledged','')<>'true' THEN RAISE EXCEPTION 'The receiver must confirm receipt of the items'; END IF;
  SELECT * INTO pc FROM supply_pickup_codes WHERE request_id=_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','No pickup code has been sent for this request. Send a new code to the requester.'); END IF;
  IF pc.attempts>=max_tries THEN RETURN jsonb_build_object('ok',false,'locked',true,'error','Too many wrong codes. Send a new code to the requester and try again.'); END IF;
  IF entered='' OR entered<>pc.code THEN
    UPDATE supply_pickup_codes SET attempts=attempts+1 WHERE request_id=_id;
    RETURN jsonb_build_object('ok',false,'locked',pc.attempts+1>=max_tries,'attempts_left',max_tries-pc.attempts-1,'error',CASE WHEN pc.attempts+1>=max_tries THEN 'Too many wrong codes. Send a new code to the requester and try again.' ELSE 'Wrong pickup code. Check the code sent to the requester''s account.' END);
  END IF;
  UPDATE supply_requests SET stage=8,collection_status='Collected',reserved_quantity=0,receiver_name=nm,receiver_rank=rk,receiver_position=ps,receiver_contact=ct,pickup_signature=nm,pickup_signed_at=now(),
    history=history||jsonb_build_object('action','collect','actor_id',auth.uid(),'by',(SELECT full_name FROM profiles WHERE id=auth.uid()),'at',now(),'note','Received and signed by '||nm||' ('||rk||', '||ps||', '||ct||'); pickup code verified') WHERE id=_id;
  INSERT INTO store_issues(issue_number,request_id,item_id,quantity,section_id,remarks,warehouse_id) VALUES('COLLECT-'||r.request_number,r.id,r.item_id,r.quantity,r.section_id,'Received and signed by '||nm||' ('||rk||', '||ps||', '||ct||'); pickup code verified',r.fulfillment_warehouse);
  DELETE FROM supply_pickup_codes WHERE request_id=_id;
  PERFORM command_notify(r.requested_by,'Supply collection confirmed',r.request_number||' — received by '||nm,r.id||':collected');
  RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.command_supply_handover(uuid,jsonb) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.command_supply_handover(uuid,jsonb) TO authenticated;

-- Route the existing workflow function through the code: 'ready' issues a code; the old unverified 'collect' and remote 'sign_pickup' are closed.
DO $$ DECLARE d text; n text; BEGIN
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname='public' AND p.proname='command_supply_action';
  n:=replace(d,$a$PERFORM command_notify(r.requested_by,'Approved items are ready for pickup at Logistics.',r.request_number,r.id||':ready');$a$,$b$PERFORM public.command_pickup_code_issue(r.id);$b$);
  IF n=d THEN RAISE EXCEPTION 'ready step not found'; END IF; d:=n;
  n:=replace(d,$a$IF r.stage<>7 OR r.pickup_signed_by IS DISTINCT FROM r.requested_by THEN RAISE EXCEPTION 'Requester must sign pickup before Logistics confirms collection'; END IF;$a$,$b$RAISE EXCEPTION 'Hand over the items in the pickup window using the receiver''s pickup code';$b$);
  IF n=d THEN RAISE EXCEPTION 'collect step not found'; END IF; d:=n;
  n:=replace(d,$a$ELSIF _action='sign_pickup' THEN sig:=$a$,$b$ELSIF _action='sign_pickup' THEN RAISE EXCEPTION 'Pickup is signed at the Logistics desk with your pickup code'; sig:=$b$);
  IF n=d THEN RAISE EXCEPTION 'sign step not found'; END IF;
  EXECUTE n;
END $$;

-- Requests already waiting for pickup get a code now.
DO $$ DECLARE rid uuid; BEGIN
  FOR rid IN SELECT id FROM public.supply_requests WHERE workflow_kind='Command' AND approval_status='Approved' AND stage=7 ORDER BY id LOOP
    UPDATE public.supply_requests SET pickup_signature=NULL,pickup_signed_at=NULL,pickup_signed_by=NULL WHERE id=rid AND pickup_signed_at IS NOT NULL;
    PERFORM public.command_pickup_code_issue(rid);
  END LOOP;
END $$;