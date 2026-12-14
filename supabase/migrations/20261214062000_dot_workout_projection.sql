-- Isolated review only. Do not apply to the production Supabase project.
-- Materialize only the permitted workout fields; viewer reads use ordinary RLS.
BEGIN;

CREATE TABLE public.dot_workout_projection (
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_order bigint NOT NULL,
  workout_date text NOT NULL CHECK (workout_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  exercises jsonb NOT NULL,
  PRIMARY KEY (owner_user_id, session_order)
);
CREATE INDEX dot_workout_projection_date
  ON public.dot_workout_projection(owner_user_id, workout_date);
ALTER TABLE public.dot_workout_projection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dot_workout_projection FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.dot_workout_projection TO authenticated;

CREATE FUNCTION dot_private.viewer_matches_owner(p_owner uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.dot_readonly_identities AS identity
    WHERE identity.user_id = auth.uid() AND identity.owner_user_id = p_owner
  );
$$;
REVOKE ALL ON FUNCTION dot_private.viewer_matches_owner(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION dot_private.viewer_matches_owner(uuid) TO authenticated;

CREATE POLICY dot_workout_projection_viewer_select ON public.dot_workout_projection
  FOR SELECT TO authenticated
  USING (
    (SELECT dot_private.viewer_matches_owner(owner_user_id))
    AND EXISTS (
      SELECT 1 FROM public.dot_workout_grants AS grant_row
      WHERE grant_row.user_id = owner_user_id
        AND grant_row.viewer_user_id = (SELECT auth.uid())
        AND grant_row.revoked_at IS NULL
        AND grant_row.expires_at > now()
        AND workout_date BETWEEN grant_row.first_date::text AND grant_row.last_date::text
    )
  );

CREATE FUNCTION dot_private.refresh_workout_projection(p_owner uuid, p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.dot_workout_projection WHERE owner_user_id = p_owner;
  WITH sessions AS (
    SELECT session_row.value AS body, session_row.ordinality AS session_order
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(p_payload->'sessions') = 'array'
        THEN p_payload->'sessions' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS session_row(value, ordinality)
    WHERE jsonb_typeof(session_row.value->'finishedAt') = 'number'
      AND session_row.value->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  ), valid_sets AS (
    SELECT sessions.session_order, sessions.body->>'date' AS workout_date,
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
    SELECT session_order, workout_date, exercise_order,
           jsonb_build_object(
             'name', exercise_name,
             'sets', jsonb_agg(jsonb_build_object(
               'setNumber', set_number, 'weightKg', weight_kg, 'reps', reps
             ) ORDER BY set_number)
           ) AS exercise
    FROM valid_sets
    GROUP BY session_order, workout_date, exercise_order, exercise_name
  )
  INSERT INTO public.dot_workout_projection(owner_user_id, session_order, workout_date, exercises)
  SELECT p_owner, session_order, workout_date,
         jsonb_agg(exercise ORDER BY exercise_order)
  FROM exercises
  GROUP BY session_order, workout_date;
END;
$$;
REVOKE ALL ON FUNCTION dot_private.refresh_workout_projection(uuid,jsonb)
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION dot_private.sync_workout_projection() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.dot_workout_projection WHERE owner_user_id = OLD.user_id;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.user_id <> NEW.user_id THEN
      DELETE FROM public.dot_workout_projection WHERE owner_user_id = OLD.user_id;
    ELSIF OLD.payload->'sessions' IS NOT DISTINCT FROM NEW.payload->'sessions' THEN
      RETURN NEW;
    END IF;
  END IF;
  PERFORM dot_private.refresh_workout_projection(NEW.user_id, NEW.payload);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION dot_private.sync_workout_projection()
  FROM PUBLIC, anon, authenticated;
CREATE TRIGGER dot_workout_projection_sync
  AFTER INSERT OR UPDATE OR DELETE ON public.fitness_accounts
  FOR EACH ROW EXECUTE FUNCTION dot_private.sync_workout_projection();

-- Existing rows are projected once. The projection contains only allowlisted fields.
SELECT dot_private.refresh_workout_projection(user_id, payload)
FROM public.fitness_accounts;

CREATE OR REPLACE FUNCTION public.read_dot_workouts_for_viewer(
  p_grant_id uuid, p_first_date date, p_last_date date
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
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
    AND grant_row.revoked_at IS NULL
    AND grant_row.expires_at > now()
    AND p_first_date >= grant_row.first_date
    AND p_last_date <= grant_row.last_date;
  IF owner_id IS NULL OR NOT dot_private.viewer_matches_owner(owner_id) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO session_count
  FROM public.dot_workout_projection AS projection
  WHERE projection.owner_user_id = owner_id
    AND projection.workout_date BETWEEN p_first_date::text AND p_last_date::text;
  IF session_count > 500 THEN
    RAISE EXCEPTION 'Too many sessions' USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_build_object('items', COALESCE(jsonb_agg(
    jsonb_build_object('date', projection.workout_date, 'exercises', projection.exercises)
    ORDER BY projection.workout_date, projection.session_order
  ), '[]'::jsonb)) INTO answer
  FROM public.dot_workout_projection AS projection
  WHERE projection.owner_user_id = owner_id
    AND projection.workout_date BETWEEN p_first_date::text AND p_last_date::text;
  RETURN answer;
END;
$$;
REVOKE ALL ON FUNCTION public.read_dot_workouts_for_viewer(uuid,date,date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_dot_workouts_for_viewer(uuid,date,date)
  TO authenticated;

COMMIT;
