ALTER TABLE putting_league.leagues ADD COLUMN history_verified boolean NOT NULL DEFAULT false;

CREATE TABLE putting_league.league_player_settings (
  league_id uuid NOT NULL REFERENCES putting_league.leagues(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  default_pool putting_league.pool_type NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (league_id, player_id)
);
CREATE INDEX league_player_settings_player_idx ON putting_league.league_player_settings(player_id);
ALTER TABLE putting_league.league_player_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.league_player_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON putting_league.league_player_settings TO app_server;

INSERT INTO putting_league.league_player_settings (league_id, player_id, default_pool)
SELECT l.id, p.player_id, p.default_pool
FROM putting_league.player_profiles p
LEFT JOIN (
  SELECT DISTINCT ep.player_id, e.league_id
  FROM putting_league.event_players ep
  JOIN putting_league.events e ON e.id = ep.event_id
) played ON played.player_id = p.player_id
JOIN putting_league.leagues l ON played.league_id IS NULL OR l.id = played.league_id
WHERE p.default_pool IS NOT NULL;

ALTER TABLE putting_league.site_admin_audit
  DROP CONSTRAINT site_admin_audit_valid,
  ADD CONSTRAINT site_admin_audit_valid CHECK (
    (subject_id IS NULL AND target_label IS NULL AND (
      (action = 'bootstrap' AND actor_id IS NULL AND reason IN ('onboarding', 'security')
        AND changed_fields = '{}')
      OR (action IN ('grant', 'revoke') AND actor_id IS NOT NULL AND actor_id <> target_id
        AND reason IN ('onboarding', 'offboarding', 'security', 'coverage') AND changed_fields = '{}')
      OR (action = 'correct_player' AND actor_id IS NOT NULL
        AND reason IN ('typo', 'player_request', 'duplicate_name')
        AND changed_fields IN ('{full_name}', '{nickname}', '{full_name,nickname}'))
    ))
    OR (actor_id IS NOT NULL
      AND reason IN ('organizer_request', 'correction', 'cleanup', 'security', 'coverage')
      AND (
        (subject_id IS NULL AND (
          (action = 'update_league' AND changed_fields IN ('{name}', '{city}', '{name,city}', '{city,name}'))
          OR (action IN ('verify_league_history', 'unverify_league_history')
            AND changed_fields = '{history_verified}')
          OR (action = 'update_event' AND changed_fields IN
            ('{event_date}', '{location}', '{event_date,location}', '{location,event_date}'))
          OR (action IN ('delete_league', 'delete_event') AND changed_fields = '{}')
        ))
        OR (subject_id IS NOT NULL AND subject_id <> actor_id AND (
          (action = 'transfer_league_owner' AND changed_fields = '{owner}')
          OR (action IN ('add_league_admin', 'remove_league_admin') AND changed_fields = '{admins}')
        ))
      )
    )
  );
