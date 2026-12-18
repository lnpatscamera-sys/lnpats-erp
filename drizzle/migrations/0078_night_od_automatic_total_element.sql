DO $$
DECLARE definition text; original text;
BEGIN
  original := pg_get_functiondef('public.night_od_submit(uuid,jsonb)'::regprocedure);
  definition := replace(original, 'ARRAY[''total_element'',''dismissed'']', 'ARRAY[''dismissed'']');
  definition := replace(definition, 'CASE WHEN p ? ''total_element'' THEN jsonb_build_object(''total_element'',(p->>''total_element'')::integer) ELSE ''{}''::jsonb END', 'jsonb_build_object(''total_element'',(p->>''male'')::integer + (p->>''female'')::integer)');
  IF definition = original OR position('CASE WHEN p ? ''total_element''' in definition) > 0 THEN RAISE EXCEPTION 'Night OD calculation update did not match the existing function'; END IF;
  EXECUTE definition;
END $$;