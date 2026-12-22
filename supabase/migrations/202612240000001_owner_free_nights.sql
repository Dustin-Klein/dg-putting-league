-- Usage survives deletion so played nights still count and restores can reclaim releases.
CREATE TABLE putting_league.owner_free_nights (
  event_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  used_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz
);
CREATE INDEX owner_free_nights_used ON putting_league.owner_free_nights (owner_id)
  WHERE released_at IS NULL;

ALTER TABLE putting_league.owner_free_nights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.owner_free_nights FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, INSERT, UPDATE ON putting_league.owner_free_nights TO app_server;
