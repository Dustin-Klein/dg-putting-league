ALTER TABLE putting_league.events
  ADD COLUMN qualification_distance_ft numeric(5,2) CHECK (qualification_distance_ft > 0);
