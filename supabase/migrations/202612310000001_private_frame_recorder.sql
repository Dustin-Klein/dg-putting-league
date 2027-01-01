-- qualification_frames.recorded_by holds the auth user id of the admin who corrected a score.
-- Realtime publishes this table to anonymous subscribers, so the column is server-only, and
-- deleting that admin's account keeps the frame.
--
-- Rollback: supabase/rollbacks/202612310000001_private_frame_recorder.down.sql

REVOKE SELECT (recorded_by) ON putting_league.qualification_frames FROM anon, authenticated;

ALTER TABLE putting_league.qualification_frames
  DROP CONSTRAINT qualification_frames_recorded_by_fkey,
  ADD CONSTRAINT qualification_frames_recorded_by_fkey
    FOREIGN KEY (recorded_by) REFERENCES auth.users(id) ON DELETE SET NULL;
