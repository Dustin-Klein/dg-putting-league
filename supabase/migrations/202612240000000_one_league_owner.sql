DO $$
DECLARE
  league uuid;
  copy_id integer;
BEGIN
  SELECT league_id INTO league FROM putting_league.league_admins
  WHERE role = 'owner' GROUP BY league_id HAVING count(*) > 1 LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'League % has multiple owners. Resolve ownership before migrating.', league;
  END IF;

  SELECT target_id, id INTO league, copy_id FROM putting_league.deletion_copies
  WHERE kind = 'league' AND (
    SELECT count(*) FROM jsonb_array_elements(rows->'league_admins') AS a
    WHERE a->>'role' = 'owner'
  ) > 1 LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'League % deletion copy % has multiple owners. Resolve ownership before migrating.', league, copy_id;
  END IF;
END $$;

CREATE UNIQUE INDEX one_league_owner ON putting_league.league_admins (league_id) WHERE role = 'owner';
