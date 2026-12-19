CREATE TABLE putting_league.deletion_copies (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  deleted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_by uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('event', 'league')),
  target_id uuid NOT NULL,
  label text NOT NULL,
  rows jsonb NOT NULL
);

ALTER TABLE putting_league.deletion_copies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.deletion_copies FROM PUBLIC, anon, authenticated, app_server;
REVOKE ALL ON SEQUENCE putting_league.deletion_copies_id_seq FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, INSERT (deleted_by, kind, target_id, label, rows)
  ON putting_league.deletion_copies TO app_server;
