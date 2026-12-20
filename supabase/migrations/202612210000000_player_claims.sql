CREATE TABLE putting_league.player_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  player_id uuid NOT NULL UNIQUE REFERENCES public.players(id) ON DELETE RESTRICT,
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE putting_league.player_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.player_claims FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, DELETE, INSERT (user_id, player_id)
  ON putting_league.player_claims TO app_server;

CREATE TABLE putting_league.player_claim_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
  reported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  dismissed_at timestamptz
);
CREATE INDEX player_claim_reports_player_idx ON putting_league.player_claim_reports (player_id);

ALTER TABLE putting_league.player_claim_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.player_claim_reports FROM PUBLIC, anon, authenticated, app_server;
-- A new report replaces the account's old one in place, under a new id.
GRANT SELECT, DELETE, INSERT (reporter_id, player_id, note),
  UPDATE (id, player_id, note, reported_at, dismissed_at)
  ON putting_league.player_claim_reports TO app_server;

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
          OR (action = 'restore_event' AND changed_fields IN ('{}', '{access_code}'))
          OR (action = 'restore_league' AND changed_fields IN ('{}', '{access_code}', '{name}', '{name,access_code}'))
        ))
        OR (subject_id IS NOT NULL AND subject_id <> actor_id AND (
          (action = 'transfer_league_owner' AND changed_fields = '{owner}')
          OR (action IN ('add_league_admin', 'remove_league_admin') AND changed_fields = '{admins}')
        ))
      )
    )
    OR (actor_id IS NOT NULL AND subject_id IS NOT NULL AND target_label IS NOT NULL
      AND changed_fields = '{}' AND (
        (action = 'remove_player_link'
          AND reason IN ('wrong_player', 'player_request', 'account_unavailable', 'security', 'moved'))
        OR (action = 'assign_player_link'
          AND reason IN ('confirmed_in_person', 'confirmed_by_contact', 'evidence'))
        OR (action = 'dismiss_player_report' AND reason IN ('not_confirmed', 'holder_confirmed', 'misuse'))
      )
    )
  );
