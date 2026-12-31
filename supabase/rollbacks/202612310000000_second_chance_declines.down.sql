-- Revert application first: the newer version reads this table on every event deletion.
-- Until this file runs, the older version can't restore copies saved by the newer one,
-- because it rejects their unknown second_chance_declines key.
-- This permanently deletes every saved choice, live and in deletion copies. If they are needed,
-- first export the table and the second_chance_declines rows in deletion_copies.
BEGIN;
UPDATE putting_league.deletion_copies
SET rows = rows - 'second_chance_declines'
WHERE rows ? 'second_chance_declines';

DROP TABLE putting_league.second_chance_declines;
COMMIT;
