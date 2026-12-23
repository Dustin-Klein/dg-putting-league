-- Usage survives deletion so played nights still count and restores can reclaim releases.
CREATE TABLE putting_league.owner_nights (
  event_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  covered_by text NOT NULL CHECK (covered_by IN ('free', 'complimentary', 'paid')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz
);
CREATE INDEX owner_nights_used ON putting_league.owner_nights (owner_id)
  WHERE released_at IS NULL;

ALTER TABLE putting_league.owner_nights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.owner_nights FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, INSERT, UPDATE ON putting_league.owner_nights TO app_server;
