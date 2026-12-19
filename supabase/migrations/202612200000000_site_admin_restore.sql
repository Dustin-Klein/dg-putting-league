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
  );
