CREATE SCHEMA putting_practice;
REVOKE ALL ON SCHEMA putting_practice FROM PUBLIC, anon, authenticated, app_server;
GRANT USAGE ON SCHEMA putting_practice TO app_server;

CREATE TABLE putting_practice.practice_sessions (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('free', 'ladder', 'pressure_18')),
  rules_version integer NOT NULL CHECK (rules_version > 0),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz CHECK (finished_at >= started_at),
  game_points integer,
  CONSTRAINT practice_sessions_result CHECK (
    CASE WHEN finished_at IS NULL OR mode = 'free' THEN game_points IS NULL
         ELSE game_points IS NOT NULL AND game_points >= 0 END
  )
);
CREATE UNIQUE INDEX practice_sessions_one_draft ON putting_practice.practice_sessions (owner_id)
  WHERE finished_at IS NULL;
CREATE INDEX practice_sessions_history ON putting_practice.practice_sessions (owner_id, finished_at, id)
  WHERE finished_at IS NOT NULL;

CREATE TABLE putting_practice.practice_sets (
  session_id uuid NOT NULL REFERENCES putting_practice.practice_sessions(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position > 0),
  distance_ft integer NOT NULL CHECK (distance_ft BETWEEN 1 AND 100),
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 20),
  makes integer NOT NULL CHECK (makes BETWEEN 0 AND attempts),
  PRIMARY KEY (session_id, position)
);

ALTER TABLE putting_practice.practice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE putting_practice.practice_sets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA putting_practice FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, DELETE, INSERT (id, owner_id, mode, rules_version),
  UPDATE (revision, finished_at, game_points) ON putting_practice.practice_sessions TO app_server;
GRANT SELECT, INSERT, DELETE ON putting_practice.practice_sets TO app_server;
