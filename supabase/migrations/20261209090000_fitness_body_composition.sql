-- Body composition extends fitness_accounts.payload.weights in place.
-- Existing weight objects remain valid. The owning fitness_accounts row supplies
-- user_id, created/updated metadata, revision control, and existing owner-only RLS.
-- Individual objects carry id, date, measuredAt, weight, optional metrics, source,
-- and per-metric provenance. No historical object is rewritten by this migration.
CREATE OR REPLACE FUNCTION public.fitness_body_measurements_valid(items jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE entry jsonb;
DECLARE metric text;
DECLARE source_name text;
DECLARE detail jsonb;
BEGIN
  IF jsonb_typeof(items) <> 'array' THEN RETURN false; END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(items) AS value LOOP
    IF jsonb_typeof(entry) <> 'object' THEN RETURN false; END IF;
    IF entry ? 'measuredAt' AND jsonb_typeof(entry->'measuredAt') <> 'string' THEN RETURN false; END IF;
    IF entry ? 'source' AND entry->>'source' NOT IN ('manual','fitdays_excel','fitdays_image','apple_health') THEN RETURN false; END IF;
    FOREACH metric IN ARRAY ARRAY['skeletalMuscleMass','skeletalMusclePercentage','bodyFatPercentage','fatMass','leftArmMuscle','rightArmMuscle','leftLegMuscle','rightLegMuscle','trunkMuscle'] LOOP
      IF entry ? metric AND jsonb_typeof(entry->metric) <> 'null' THEN
        IF jsonb_typeof(entry->metric) <> 'number' THEN RETURN false; END IF;
        IF (entry->>metric)::numeric <= 0 OR (entry->>metric)::numeric > 500 THEN RETURN false; END IF;
      END IF;
    END LOOP;
    IF entry ? 'provenance' THEN
      IF jsonb_typeof(entry->'provenance') <> 'object' THEN RETURN false; END IF;
      FOR metric, detail IN SELECT key, value FROM jsonb_each(entry->'provenance') LOOP
        IF metric NOT IN ('weight','skeletalMuscleMass','skeletalMusclePercentage','bodyFatPercentage','fatMass','leftArmMuscle','rightArmMuscle','leftLegMuscle','rightLegMuscle','trunkMuscle') THEN RETURN false; END IF;
        source_name := detail->>'source';
        IF source_name IS NULL OR source_name NOT IN ('manual','fitdays_excel','fitdays_image','apple_health') OR jsonb_typeof(detail->'calculated') <> 'boolean' THEN RETURN false; END IF;
      END LOOP;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.fitness_body_measurements_valid(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fitness_body_measurements_valid(jsonb) TO authenticated;

ALTER TABLE public.fitness_accounts
  ADD CONSTRAINT fitness_body_measurements_shape
  CHECK (public.fitness_body_measurements_valid(payload->'weights')) NOT VALID;
ALTER TABLE public.fitness_accounts VALIDATE CONSTRAINT fitness_body_measurements_shape;

