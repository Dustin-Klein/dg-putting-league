-- No foreign key: coverage must survive account deletion.
CREATE TABLE putting_league.owner_comps (
  owner_id uuid PRIMARY KEY,
  covered_through date,
  granted_by uuid,
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON COLUMN putting_league.owner_comps.covered_through IS 'Last covered event date. Null means no end date.';
COMMENT ON COLUMN putting_league.owner_comps.granted_by IS 'Site admin who last set this. Null for owners covered when plans were introduced.';

ALTER TABLE putting_league.owner_comps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.owner_comps FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, INSERT, UPDATE, DELETE ON putting_league.owner_comps TO app_server;

WITH newest AS (
  SELECT DISTINCT ON (target_id) target_id, rows
  FROM putting_league.deletion_copies
  WHERE kind = 'league'
  ORDER BY target_id, id DESC
)
INSERT INTO putting_league.owner_comps (owner_id)
SELECT user_id FROM putting_league.league_admins WHERE role = 'owner'
UNION
SELECT (admin->>'user_id')::uuid
FROM newest
CROSS JOIN LATERAL jsonb_array_elements(rows->'league_admins') admin
WHERE admin->>'role' = 'owner'
  AND NOT EXISTS (SELECT FROM putting_league.leagues WHERE id = newest.target_id);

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
          OR (target_label IS NULL AND action IN ('set_owner_coverage', 'remove_owner_coverage') AND changed_fields = '{coverage}')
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
