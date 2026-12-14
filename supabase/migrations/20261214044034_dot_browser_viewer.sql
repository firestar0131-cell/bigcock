-- Isolated review only: do not apply to the production Supabase project.
-- Dedicated viewer identities can read ONLY an owner's granted workout projection.
BEGIN;

CREATE SCHEMA IF NOT EXISTS dot_private;
REVOKE ALL ON SCHEMA dot_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA dot_private TO authenticated;

CREATE TABLE public.dot_readonly_identities (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT dot_viewer_not_owner CHECK (user_id <> owner_user_id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.dot_readonly_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dot_readonly_identities FROM PUBLIC, anon, authenticated;
-- Provision a dedicated Auth user, then insert its ID using an admin SQL migration.
-- The viewer cannot mark itself, unmark itself, or list other identities.

CREATE FUNCTION dot_private.is_dot_viewer() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.dot_readonly_identities AS identity
    WHERE identity.user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION dot_private.is_dot_viewer() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION dot_private.is_dot_viewer() TO authenticated;

-- Existing owner-only RLS remains, with an extra write prohibition for viewer users.
DROP POLICY fitness_accounts_insert ON public.fitness_accounts;
CREATE POLICY fitness_accounts_insert ON public.fitness_accounts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND NOT (SELECT dot_private.is_dot_viewer()));
DROP POLICY fitness_accounts_update ON public.fitness_accounts;
CREATE POLICY fitness_accounts_update ON public.fitness_accounts
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND NOT (SELECT dot_private.is_dot_viewer()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND NOT (SELECT dot_private.is_dot_viewer()));
DROP POLICY fitness_accounts_delete ON public.fitness_accounts;
CREATE POLICY fitness_accounts_delete ON public.fitness_accounts
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND NOT (SELECT dot_private.is_dot_viewer()));

ALTER TABLE public.dot_workout_grants
  ADD COLUMN viewer_user_id uuid REFERENCES public.dot_readonly_identities(user_id);
ALTER TABLE public.dot_workout_grants
  ADD CONSTRAINT dot_workout_grant_distinct_users CHECK (viewer_user_id IS NULL OR viewer_user_id <> user_id);
CREATE FUNCTION dot_private.check_dot_viewer_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.viewer_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.dot_readonly_identities AS identity
     WHERE identity.user_id = NEW.viewer_user_id
       AND identity.owner_user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Viewer is not assigned to this owner' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION dot_private.check_dot_viewer_owner() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER dot_workout_grant_viewer_owner
  BEFORE INSERT ON public.dot_workout_grants
  FOR EACH ROW EXECUTE FUNCTION dot_private.check_dot_viewer_owner();
CREATE INDEX dot_workout_grants_viewer ON public.dot_workout_grants(viewer_user_id, expires_at DESC)
  WHERE viewer_user_id IS NOT NULL AND revoked_at IS NULL;
GRANT INSERT (viewer_user_id) ON public.dot_workout_grants TO authenticated;
CREATE POLICY dot_workout_grants_viewer_select ON public.dot_workout_grants
  FOR SELECT TO authenticated
  USING (viewer_user_id = (SELECT auth.uid()) AND (SELECT dot_private.is_dot_viewer()));
DROP POLICY dot_workout_grants_insert ON public.dot_workout_grants;
CREATE POLICY dot_workout_grants_insert ON public.dot_workout_grants
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND revoked_at IS NULL
    AND NOT (SELECT dot_private.is_dot_viewer()));

-- The narrow definer is necessary because the viewer must never receive SELECT
-- access to the owner's fitness_accounts row. Verify caller, grant and scope
-- BEFORE reading that row. No user ID is accepted from the caller.
CREATE FUNCTION public.read_dot_workouts_for_viewer(
  p_grant_id uuid, p_first_date date, p_last_date date
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE answer jsonb;
DECLARE owner_id uuid;
DECLARE session_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT dot_private.is_dot_viewer() THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  IF p_first_date IS NULL OR p_last_date IS NULL OR p_first_date > p_last_date
     OR p_last_date - p_first_date >= 92 THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE = '22023';
  END IF;
  SELECT grant_row.user_id INTO owner_id
    FROM public.dot_workout_grants AS grant_row
   WHERE grant_row.id = p_grant_id
     AND grant_row.viewer_user_id = auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.dot_readonly_identities AS identity
        WHERE identity.user_id = grant_row.viewer_user_id
          AND identity.owner_user_id = grant_row.user_id
     )
     AND grant_row.revoked_at IS NULL
     AND grant_row.expires_at > now()
     AND p_first_date >= grant_row.first_date
     AND p_last_date <= grant_row.last_date;
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO session_count
    FROM public.fitness_accounts AS account
    CROSS JOIN LATERAL jsonb_array_elements(account.payload->'sessions') AS session_row(value)
   WHERE account.user_id = owner_id
     AND jsonb_typeof(session_row.value->'finishedAt') = 'number'
     AND session_row.value->>'date' BETWEEN p_first_date::text AND p_last_date::text;
  IF session_count > 500 THEN
    RAISE EXCEPTION 'Too many sessions' USING ERRCODE = '22023';
  END IF;

  WITH sessions AS (
    SELECT session_row.value AS body, session_row.ordinality AS session_order
      FROM public.fitness_accounts AS account
      CROSS JOIN LATERAL jsonb_array_elements(account.payload->'sessions')
        WITH ORDINALITY AS session_row(value, ordinality)
     WHERE account.user_id = owner_id
       AND jsonb_typeof(session_row.value->'finishedAt') = 'number'
       AND session_row.value->>'date' BETWEEN p_first_date::text AND p_last_date::text
  ), valid_sets AS (
    SELECT sessions.session_order,
           exercise_row.ordinality AS exercise_order,
           exercise_row.value->>'name' AS exercise_name,
           set_row.ordinality AS set_number,
           (set_row.value->>'weight')::numeric AS weight_kg,
           (set_row.value->>'reps')::numeric AS reps
      FROM sessions
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(sessions.body->'exercises') = 'array'
          THEN sessions.body->'exercises' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS exercise_row(value, ordinality)
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(exercise_row.value->'sets') = 'array'
          THEN exercise_row.value->'sets' ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS set_row(value, ordinality)
     WHERE jsonb_typeof(exercise_row.value->'name') = 'string'
       AND jsonb_typeof(set_row.value->'weight') = 'number'
       AND jsonb_typeof(set_row.value->'reps') = 'number'
       AND set_row.value->>'completed' = 'true'
       AND (set_row.value->>'weight')::numeric BETWEEN 0 AND 1000
       AND (set_row.value->>'reps')::numeric BETWEEN 1 AND 10000
       AND (set_row.value->>'reps')::numeric = trunc((set_row.value->>'reps')::numeric)
  ), exercises AS (
    SELECT session_order, exercise_order, exercise_name,
           jsonb_agg(jsonb_build_object(
             'setNumber', set_number, 'weightKg', weight_kg, 'reps', reps
           ) ORDER BY set_number) AS sets
      FROM valid_sets
     GROUP BY session_order, exercise_order, exercise_name
  ), records AS (
    SELECT sessions.session_order, sessions.body->>'date' AS workout_date,
           jsonb_agg(jsonb_build_object(
             'name', exercises.exercise_name, 'sets', exercises.sets
           ) ORDER BY exercises.exercise_order) AS exercises
      FROM sessions
      JOIN exercises ON exercises.session_order = sessions.session_order
     GROUP BY sessions.session_order, sessions.body->>'date'
  )
  SELECT jsonb_build_object('items', COALESCE(jsonb_agg(
    jsonb_build_object('date', workout_date, 'exercises', exercises)
    ORDER BY workout_date, session_order
  ), '[]'::jsonb)) INTO answer
    FROM records;

  RETURN answer;
END;
$$;
REVOKE ALL ON FUNCTION public.read_dot_workouts_for_viewer(uuid,date,date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_dot_workouts_for_viewer(uuid,date,date)
  TO authenticated;

COMMIT;
