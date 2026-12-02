-- ============================================================================
-- Substitutes take the place of the player they replace
--
-- A substitute who comes in for a player who has already putted plays without
-- paying (payment 'waived') and doesn't add an entry to the payout pot: the
-- outgoing entry still carries the fee. Payout counts, the per-player admin fee
-- and the pot total skip entries with counts_toward_payout = false.
--
-- Server-only: no grant to anon/authenticated.
--
-- Rollback: supabase/rollbacks/202612010000000_payout_replacement.down.sql
-- ============================================================================

ALTER TABLE putting_league.event_players
  ADD COLUMN counts_toward_payout boolean NOT NULL DEFAULT true;
