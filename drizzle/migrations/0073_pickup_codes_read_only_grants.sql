REVOKE ALL ON public.supply_pickup_codes FROM anon, authenticated;
GRANT SELECT ON public.supply_pickup_codes TO authenticated;