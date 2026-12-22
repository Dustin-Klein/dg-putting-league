-- Run before reverting to a build older than 202612170000000. Recreates the table empty; that rollback refills it.
CREATE TABLE putting_league.player_profiles (
  player_id uuid PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  default_pool putting_league.pool_type
);

ALTER TABLE putting_league.player_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read player profiles"
ON putting_league.player_profiles
FOR SELECT
TO anon, authenticated
USING (true);

GRANT SELECT ON putting_league.player_profiles TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON putting_league.player_profiles TO app_server;
