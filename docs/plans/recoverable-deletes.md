# Recoverable deletes: plan

Status: implemented · 2026-12-19

## Goal
Deleting an event or a league first saves a full copy, then removes it as today. In an emergency a
site admin puts it back by running a command. Nothing new appears on screen except corrected wording.

## Decisions

**Deleting**
- **One new table, `putting_league.deletion_copies`**, with one row per delete: `id` (identity),
  `deleted_at`, `deleted_by`, `kind` (`event` or `league`), `target_id`, `label`, and `rows` (jsonb,
  `{table name: [rows]}`). There are no foreign keys, so a copy outlives what it describes. RLS is on,
  clients get no grants, and `app_server` gets SELECT and INSERT only. Copies contain access codes
  and payment types, so no route reads them.
- **A fixed, ordered table list decides what is copied**, parents first (`events`, then
  `player_zone_periods`, then `event_players`). An event covers 20 tables. A league adds 6 more: `leagues`, `league_admins`, `league_handicap_settings`, `league_handicap_zones`,
  `league_player_settings` and `player_zone_periods`. A test compares the list with the database's
  foreign keys.
- **Copying locks each row it reads** (`FOR UPDATE`, parents first). Today's locks don't stop every
  write, such as marking a player paid, so a change could otherwise land between copy and delete.
- **Event deletes now take the league handicap lock**, last. With the handicap guard gone, the delete
  removes zone evaluations and clears `player_zone_periods.started_by_event_id`. Zones stay as they are.
- **A second chance is copied after its borrowed lanes go back.** Restored, it has no lanes until
  the coordinator lends some, so it can't take a lane the main event is using.
- **Both league deletes share one locking function**, moved out of `deleteSiteLeague`.

**Restoring**
- **`npm run restore:deleted` lists the copies; adding an id does a dry run; `--apply` saves.** A dry
  run does the real inserts in one transaction, then rolls back, so it finds the same problems.
- Rows return with their original ids. Any conflict stops the restore with nothing written.

| Conflict | What happens |
|---|---|
| Already restored, or an id is taken | Refuse |
| Access code reused | Refuse, unless `--access-code old=new` |
| League name and city reused | Refuse, unless `--league-name "New name"` |
| Second-chance slot refilled | Refuse: delete the replacement first (it is copied too) |
| The event's league, or a second chance's main event, is gone | Refuse: restore that first |
| A player is gone | Refuse and list the player ids |
| A user account is gone | Clear the reference, or skip that `league_admins` row, and report it. Warn if the league has no owner left |
| Column added since | Use its default; refuse if it has none |
| Column removed since | Refuse and name it |

## Tasks
All three ship in one PR, in this order.

| # | Outcome | Depends on | Area | Est. lines |
|---|---|---|---|---|
| 1 | Deleting any event saves a full copy first | none | backend | 250 |
| 2 | Deleting any league saves a full copy first | 1 | backend + wording | 120 |
| 3 | A site admin can restore a copy from the command line | 1, 2 | backend | 280 |

### 1. Deleting any event saves a full copy first
- **Change:**
  - Add the migration, using the revoke-first pattern from `202612140000000_site_admin.sql`. The
    rollback moves the table to a restricted archive schema, as the site admin rollback does, so
    copies aren't lost. Regenerate `schema.ts`.
  - Add a repository with the table list for both kinds and `saveDeletionCopy(tx, …)`. Read each table
    as JSON text so numbers and timestamps aren't altered.
  - `match_frames` include unlinked, hand-entered ones, even when another event shares them.
    `frame_results` are copied if they belong to the event's players, matches or linked match frames.
    Another event's results in a shared frame are left out, because they aren't deleted.
  - For an event copy, also save the id and `started_by_event_id` of each zone period the event
    started, under a separate key. Those rows survive the delete, but the reference is cleared.
  - In `deleteEventTx`, remove the `hasEvaluationsForEvent` guard and accept the actor id. The order
    is: existing locks, return lanes, `lockLeagueHandicap`, copy, delete. Children still in `created`
    go in the same copy as their parent.
  - Label the copy as the site audit does (league, date, link type) by sharing `eventLabel`.
  - Keep `hasEvaluationsForEvent` itself, because `evaluate.ts` uses it.
- **Files:** new migration and rollback, `lib/db/schema.ts` (generated),
  `lib/repositories/deletion-copy-repository.db.ts`, `lib/services/event/event-service.ts`,
  `lib/services/site-admin/oversight.ts`, the handicap paragraph in `docs/architecture.md`.
- **Tests:** new `integration/deletion-copies.db.int.test.ts` and a pgTAP grants test. Update
  `handicap.db.int.test.ts:968`, which expects the old refusal (keep its grand-final check), and the
  `event-service` and `site-oversight` unit mocks. Integration tests that delete events as
  `'integration-user'` need a UUID.
- **Done when:**
  - Coordinator and site deletes each write one copy, for events in `created`, `pre-bracket`,
    `bracket` and `completed`. If the delete fails, no copy remains.
  - A completed handicap event can be deleted, and its players' open zones don't change.
  - A started second chance still blocks deleting its parent.
  - The coverage test fails if any table has a foreign key into a listed table but isn't on that
    kind's list. The one exception, for events, is `player_zone_periods_started_by_event_id_fkey`.
  - A payment change made during the delete either waits or is in the copy.

### 2. Deleting any league saves a full copy first
- **Change:**
  - Move the locking in `deleteSiteLeague` (event locks through the final "League events changed"
    check) into `lockLeagueForDelete` in the league service. Both deletes call it.
  - Coordinator `deleteLeague` currently takes the league row first through `ownerWrite`. Make it call
    `lockLeagueForDelete` instead, then recheck ownership. The site lock still comes first for site
    admins. Lowercase the league id, because it is part of the handicap lock key.
  - `deleteLeagueTx` accepts the actor id and saves the copy just before deleting.
  - Replace "cannot be undone" and "permanently" in the four delete confirmations with: "Only a site
    admin can recover it, and only in an emergency." Leave `next-status-button.tsx` alone, since
    completing an event is still final.
- **Files:** `lib/services/league/league-service.ts`, `lib/services/site-admin/oversight.ts`,
  `app/admin/leagues/components/leagues-list.tsx`,
  `app/admin/leagues/[leagueId]/components/events-list.tsx`,
  `app/admin/site/components/{event,league}-dialogs.tsx`.
- **Tests:** extend `deletion-copies.db.int.test.ts`. Update `league-service`, `site-oversight`,
  `leagues-list` and `site-leagues` tests for the new lock order and wording.
- **Done when:**
  - Both paths write one copy holding the league and all its events, including a started second
    chance and its lane loans.
  - An owner demoted while the delete waits is still refused.
  - A coordinator league delete running alongside score entry or event creation doesn't deadlock, and
    leaves either a complete copy or a "League events changed" error.
  - Deleting a league with 50 completed events finishes in under 10 seconds locally. Report the
    time and copy size in the PR.
  - In the browser, each of the four deletes shows the new text, and the item stays gone after reload.

### 3. A site admin can restore a copy from the command line
- **Change:**
  - `restore.ts` does the work and `cli.ts` handles arguments and output. Both stay in `tools/`
    because they have no authorization check; holding the database connection is the permission.
    `DATABASE_URL` is the app's own `app_server` connection.
  - Run with `tsx --tsconfig`, mapping `server-only` as `e2e/visual/tsconfig.seed.json` does.
  - Lock the copied events and any parent event, then the parent's row, then the league handicap lock.
    Insert in list order, naming the columns found in the copy. Insert all events in one statement.
  - Skip an unlinked `match_frames` row that still exists, because another event shares it.
  - Point zone periods back to the event only where `started_by_event_id` is still empty.
  - Check accounts through `app_private.user_emails`. Report all known conflicts together. For any
    other database error, print the constraint and write nothing.
  - Print row counts per table, plus anything cleared or skipped.
  - Add a short "Recover a deleted event or league" section to `docs/architecture.md`.
- **Files:** `tools/restore-deleted/{cli,restore}.ts`, `tools/restore-deleted/tsconfig.json`,
  `package.json`, `docs/architecture.md`.
- **Tests:** new `integration/restore-deleted.db.int.test.ts`.
- **Done when:**
  - For a completed handicap event and for a league with several events, every copied table has
    identical rows before the delete and after the restore, and zone periods point back to the event.
  - A hand-entered frame shared by two leagues survives deleting and restoring both, in either order.
  - A dry run and every "Refuse" row in the conflict table leave the database unchanged. Both
    overrides work.
  - The command itself, run against the local database, lists, dry-runs and applies. The restored
    event then opens in the browser with its scores.

## Not in this change
- Undoing zone changes when an event is deleted. A director changes a zone by hand.
- A site audit entry for restores. The audit table only accepts a fixed set of actions.
- Removing old copies.
- Recovering anything deleted before this ships.
