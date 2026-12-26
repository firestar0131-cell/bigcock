-- Explicit opt-in per grant. No access for new workout grants by default.
CREATE TABLE dot_private.body_access (
  grant_id uuid PRIMARY KEY REFERENCES public.dot_workout_grants(id) ON DELETE CASCADE
);
ALTER TABLE dot_private.body_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dot_private.body_access FROM PUBLIC, anon, authenticated;

CREATE FUNCTION dot_private.body_for_viewer(p_grant_id uuid, p_first_date date, p_last_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT g.user_id INTO owner_id FROM public.dot_workout_grants g
  JOIN public.dot_readonly_identities i ON i.user_id = g.viewer_user_id AND i.owner_user_id = g.user_id
  WHERE g.id = p_grant_id AND i.user_id = auth.uid() AND i.user_id <> g.user_id
    AND g.revoked_at IS NULL AND g.expires_at > now()
    AND p_first_date >= g.first_date AND p_last_date <= g.last_date
    AND p_last_date - p_first_date BETWEEN 0 AND 91;
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT FROM dot_private.body_access WHERE grant_id = p_grant_id) THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(
      jsonb_build_object('date', e->>'date', 'measuredAt',
        CASE WHEN e->>'measuredAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$'
          THEN e->>'measuredAt' END)
      || (SELECT jsonb_object_agg(k, CASE WHEN jsonb_typeof(e->k) = 'number' THEN e->k END)
          FROM unnest(ARRAY['weight','skeletalMuscleMass','bodyFatPercentage','fatMass',
            'leftArmMuscle','rightArmMuscle','leftLegMuscle','rightLegMuscle','trunkMuscle']) k)
      ORDER BY e->>'date', e->>'measuredAt'), '[]'::jsonb)
    FROM public.fitness_accounts a
    CROSS JOIN LATERAL jsonb_array_elements(a.payload->'weights') e
    WHERE a.user_id = owner_id AND jsonb_typeof(e->'weight') = 'number'
      AND e->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      AND e->>'date' BETWEEN to_char(p_first_date,'YYYY-MM-DD') AND to_char(p_last_date,'YYYY-MM-DD')
  );
END $$;
CREATE FUNCTION public.read_dot_body_for_viewer(p_grant_id uuid, p_first_date date, p_last_date date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT dot_private.body_for_viewer(p_grant_id,p_first_date,p_last_date)
$$;
REVOKE ALL ON FUNCTION dot_private.body_for_viewer(uuid,date,date), public.read_dot_body_for_viewer(uuid,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION dot_private.body_for_viewer(uuid,date,date), public.read_dot_body_for_viewer(uuid,date,date) TO authenticated;
