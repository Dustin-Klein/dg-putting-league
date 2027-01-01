-- Emergency rollback for 202612310000001_private_frame_recorder.sql.
-- SELECT (recorded_by) stays revoked: no client reads it, and granting it would publish admins' auth ids.
-- Recorders already cleared by an account deletion stay null.

BEGIN;
ALTER TABLE putting_league.qualification_frames
  DROP CONSTRAINT qualification_frames_recorded_by_fkey,
  ADD CONSTRAINT qualification_frames_recorded_by_fkey
    FOREIGN KEY (recorded_by) REFERENCES auth.users(id);
COMMIT;
