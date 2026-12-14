-- Dedicated Dot identities must not inherit unrelated app write permissions.
-- Optional modules may be absent from the isolated test project.
BEGIN;
DO $$
DECLARE table_name text;
DECLARE table_oid regclass;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'body_logs', 'english_lab_accounts', 'english_lab_v3_events'
  ] LOOP
    table_oid := to_regclass(format('public.%I', table_name));
    IF table_oid IS NULL THEN
      CONTINUE;
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = table_oid) THEN
      RAISE EXCEPTION 'RLS required for public.%', table_name;
    END IF;
    EXECUTE format(
      'CREATE POLICY dot_viewer_no_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()))',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY dot_viewer_no_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (NOT (SELECT dot_private.is_dot_viewer())) WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()))',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY dot_viewer_no_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (NOT (SELECT dot_private.is_dot_viewer()))',
      table_name
    );
  END LOOP;
END
$$;
COMMIT;
