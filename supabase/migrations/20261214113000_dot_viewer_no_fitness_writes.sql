-- Isolated review only: do not apply to production without approval.
-- Restrictive policies cannot be bypassed by another permissive write policy.
BEGIN;

CREATE POLICY dot_viewer_no_account_insert ON public.fitness_accounts
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()));
CREATE POLICY dot_viewer_no_account_update ON public.fitness_accounts
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT (SELECT dot_private.is_dot_viewer()))
  WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()));
CREATE POLICY dot_viewer_no_account_delete ON public.fitness_accounts
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT (SELECT dot_private.is_dot_viewer()));

CREATE POLICY dot_viewer_no_photo_insert ON public.fitness_progress_photos
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()));
CREATE POLICY dot_viewer_no_photo_update ON public.fitness_progress_photos
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT (SELECT dot_private.is_dot_viewer()))
  WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()));
CREATE POLICY dot_viewer_no_photo_delete ON public.fitness_progress_photos
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT (SELECT dot_private.is_dot_viewer()));

-- Applies to every bucket, including legacy body-photos policies. A Dot viewer
-- has no business writing any object; normal users retain their existing grants.
CREATE POLICY dot_viewer_no_object_insert ON storage.objects
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()));
CREATE POLICY dot_viewer_no_object_update ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT (SELECT dot_private.is_dot_viewer()))
  WITH CHECK (NOT (SELECT dot_private.is_dot_viewer()));
CREATE POLICY dot_viewer_no_object_delete ON storage.objects
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT (SELECT dot_private.is_dot_viewer()));

COMMIT;
