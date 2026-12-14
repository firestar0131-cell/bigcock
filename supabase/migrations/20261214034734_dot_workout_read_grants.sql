-- Draft for isolated validation only. Do not apply to production without approval.
-- A connected MCP service must retain the user's authenticated context. This
-- migration never widens fitness_accounts RLS or returns its full payload.
BEGIN;

CREATE TABLE public.dot_workout_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  first_date date NOT NULL,
  last_date date NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dot_workout_grant_dates CHECK (last_date >= first_date AND last_date - first_date < 92),
  CONSTRAINT dot_workout_grant_expiry CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days')
);

CREATE INDEX dot_workout_grants_owner ON public.dot_workout_grants(user_id, created_at DESC);
ALTER TABLE public.dot_workout_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dot_workout_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.dot_workout_grants TO authenticated;
GRANT INSERT (first_date, last_date, expires_at) ON public.dot_workout_grants TO authenticated;
GRANT UPDATE (revoked_at) ON public.dot_workout_grants TO authenticated;

CREATE POLICY dot_workout_grants_select ON public.dot_workout_grants
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY dot_workout_grants_insert ON public.dot_workout_grants
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND revoked_at IS NULL);
CREATE POLICY dot_workout_grants_revoke ON public.dot_workout_grants
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND revoked_at IS NULL)
  WITH CHECK (user_id = (SELECT auth.uid()) AND revoked_at IS NOT NULL);

CREATE FUNCTION public.read_dot_workouts(
  p_grant_id uuid,
  p_first_date date,
  p_last_date date
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE answer jsonb;
DECLARE session_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_first_date IS NULL OR p_last_date IS NULL OR p_first_date > p_last_date
     OR p_last_date - p_first_date >= 92 THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.dot_workout_grants AS grant_row
     WHERE grant_row.id = p_grant_id
       AND grant_row.user_id = auth.uid()
       AND grant_row.revoked_at IS NULL
       AND grant_row.expires_at > now()
       AND p_first_date >= grant_row.first_date
       AND p_last_date <= grant_row.last_date
  ) THEN
    RAISE EXCEPTION 'Grant is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO session_count
    FROM public.fitness_accounts AS account
    CROSS JOIN LATERAL jsonb_array_elements(account.payload->'sessions') AS session_row(value)
   WHERE account.user_id = auth.uid()
     AND jsonb_typeof(session_row.value->'finishedAt') = 'number'
     AND session_row.value->>'date' BETWEEN p_first_date::text AND p_last_date::text;
  IF session_count > 500 THEN
    RAISE EXCEPTION 'Too many sessions' USING ERRCODE = '22023';
  END IF;

  WITH authorized AS (
    SELECT account.payload
      FROM public.dot_workout_grants AS grant_row
      JOIN public.fitness_accounts AS account ON account.user_id = grant_row.user_id
     WHERE grant_row.id = p_grant_id
       AND grant_row.user_id = auth.uid()
       AND grant_row.revoked_at IS NULL
       AND grant_row.expires_at > now()
       AND p_first_date >= grant_row.first_date
       AND p_last_date <= grant_row.last_date
  ), sessions AS (
    SELECT session_row.value AS body, session_row.ordinality AS session_order
      FROM authorized
      CROSS JOIN LATERAL jsonb_array_elements(authorized.payload->'sessions')
        WITH ORDINALITY AS session_row(value, ordinality)
     WHERE jsonb_typeof(session_row.value->'finishedAt') = 'number'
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
             'setNumber', set_number,
             'weightKg', weight_kg,
             'reps', reps
           ) ORDER BY set_number) AS sets
      FROM valid_sets
     GROUP BY session_order, exercise_order, exercise_name
  ), records AS (
    SELECT sessions.session_order, sessions.body->>'date' AS workout_date,
           jsonb_agg(jsonb_build_object(
             'name', exercises.exercise_name,
             'sets', exercises.sets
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

REVOKE ALL ON FUNCTION public.read_dot_workouts(uuid,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.read_dot_workouts(uuid,date,date) TO authenticated;

COMMIT;
