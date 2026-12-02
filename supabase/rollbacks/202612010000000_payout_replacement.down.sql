-- Emergency rollback for 202612010000000_payout_replacement.sql. Substitutes count toward payouts again.

BEGIN;
ALTER TABLE putting_league.event_players DROP COLUMN counts_toward_payout;
COMMIT;
