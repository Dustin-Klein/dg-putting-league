# Architecture Guide (Next.js + Supabase)

This document explains how the project is structured and how pieces interact.

## High-Level Flow

```
HTTP Request
  → API Route
    → Service
      → Repository
        → Postgres (Drizzle)
```

Dependencies flow **downward only**. No upward or sideways dependencies.

---

## Next.js Conventions

### Routing

- Use **App Router** (`/app`) where possible
- API routes live in `/app/api/*/route.ts`
- Each route should:
  - Parse input
  - Authenticate via Supabase
  - Call a single service entry point
  - Return a response

### Server vs Client

- Default to **server components**
- Use client components only for interactivity
- Never access Supabase service keys in client code

### Player names

- Show a player's name through `PlayerLink` / `PlayerNames` (`components/player-link.tsx`), so it opens
  `/player/N`. A name without a player number stays text.
- Keep names as text on TV views, on scoring screens, inside another control, and in a form or dialog
  in progress. Components shared with those views take `linkPlayers`, off by default.

### Environment Variables

- `NEXT_PUBLIC_*` → browser-safe only
- `DATABASE_URL` → server-only direct Postgres connection used for all server data access (never `NEXT_PUBLIC_`); required in production (startup fails via `instrumentation.ts` if missing). In production, connects via Supabase Supavisor transaction pooler (port 6543, user `app_server.<project-ref>`, `?sslmode=require`). Local: `postgresql://app_server:app_server@127.0.0.1:54322/postgres`.
- `DATABASE_POOL_MAX` → optional maximum pool size for Drizzle connection (default: 3)
- Routes touching the DB must use the Node.js runtime (never Edge) due to TCP sockets
- No Supabase secret/service-role key is used; never add one to client code or a `NEXT_PUBLIC_*` var
- Fail fast if required env vars are missing

---

## Supabase Usage

### Trust Model & Clients

- The browser only authenticates (Supabase Auth) and subscribes to Realtime.
- Database roles `anon` and `authenticated` can only `SELECT` (governed by RLS policies). They cannot write to any table or execute business functions.
- Supabase is used only for **Auth** (sessions, sign-up, password reset) and **Realtime** (`postgres_changes` in client pages). Every server read and write goes through Drizzle as role `app_server` after an explicit service-layer authorization check. No secret-key Supabase client exists.
- `app_server` bypasses RLS, so RLS no longer filters server reads: each service read calls one of the authorization functions below. The read-only SELECT policies stay because Realtime and any direct browser read still go through them.
- The Drizzle connection (`lib/db/client.ts`) uses the `postgres` driver, is lazily created and cached on `globalThis`, and is type-branded as `Db`.
- Direct imports of `lib/db/client` are restricted by ESLint to `lib/services/auth/**`, `lib/db/**`, `integration/**`, and tests.
- Services obtain clients exclusively through authorization functions in `lib/services/auth/auth-service.ts`:
  - `authorizeLeagueAdmin` and `authorizeLeagueOwner` return `{ user, pg, isSiteAdmin }`. They check ordinary league rights or verified site access to an existing league. `authorizeEventAdmin` returns `{ user, event, pg }` and keeps the real league role in `event.admin_role`. `authorizeAnyLeagueAdmin` also accepts verified site access. Any signed-in user can still create a league with `authorizeLeagueCreation` and becomes its owner.
  - `requireEventAdmin(eventId)` returns `{ user, pg }` from `authorizeEventAdmin`. It lives in `lib/services/auth/require-event-admin.ts` and is imported by that path, not through the `@/lib/services/auth` barrel or the event service.
  - Admin-or-public reads: `authorizeEventView(eventId, scope)` returns `{ user | null, event, isAdmin, pg }`. League admins may read their own events and verified site admins may read all events. Other viewers need a publicly visible scope or receive `NotFoundError`. Scopes and rules live in `lib/services/auth/visibility.ts` and mirror the SELECT policies: `event` (bracket/completed, or pre-bracket with qualification), `bracket` (bracket/completed), `lanes` (bracket), `qualification` (pre-bracket with qualification).
  - `GET /api/public/event/[eventId]/second-chance` uses the parent's bracket authorization and rate limit. `isSecondChanceSignupPubliclyVisible` permits only a signup summary for a bracket or completed parent with a created or pre-bracket second chance. Only main-event players may be named. Other entrants contribute to a count. The child's ID, access code and payment details stay private. This exception does not change RLS.
  - `GET /api/public/event/[eventId]/lane-board` authorizes the requested event with the `bracket` scope and also returns its main event or second chance. That authorization does not cover the partner, so `getPublicLaneBoard` returns the partner's ID, player names and numbers, and matches only while the partner's own status is `bracket`. Until a second chance starts, the board only marks the lanes lent to it.
  - `GET /api/event/[eventId]/partner-access-code` lets an admin of the requested event read the access code of its main event or second chance, for the TV lane board. `getPartnerAccessCode` returns null unless that partner's status is `bracket` and both events are in the same league, since the caller is authorized for the requested event only. The public lane board never includes a code.
  - Public reads of data that is public for every row (leagues, players without email, placements): `authorizePublicRead()` returns `{ pg }`; anything event-scoped must still pass a visibility check (in SQL, commented as mirroring `visibility.ts`, when filtering lists).
  - `authorizeAuthenticated()` returns `{ user, pg, isSiteAdmin }`. Scope private reads to the user's records unless the operation accepts verified site access. `getViewer()` returns `{ id, isSiteAdmin }` or null for viewer-aware lists and profiles. `getAdminSessionIdentity()` exposes only the signed user and session UUIDs for detecting session changes in the UI. It grants no permissions.
  - Access codes: `authorizeAccessCode` returns `{ event, pg }`; reads and writes stay scoped to `event.id`.
  - Each performs its check before returning `pg`. Every service read has a unit test for the unauthorized case.
- `league_admins.role` is `owner` or `admin`. Both can manage events and handicaps. League deletion and administrator management require `authorizeLeagueOwner`. Verified site access applies on the server only. Browser RLS and Realtime policies still use explicit league membership and public visibility.

### Auth

- API routes must validate the session/user
- Never trust client-provided user IDs
- Derive user identity from Supabase auth context
- Google sign-in: the browser starts a PKCE flow, Google returns to Supabase, and Supabase returns to `/auth/callback`, which exchanges the code for session cookies and redirects like email sign-in: to the form's validated `next` path, or `/auth/landing`. Because Supabase's redirect allowlist matches exact URLs, `next` travels in a 10-minute `auth_next` cookie scoped to `/auth/callback`, not in `redirectTo`. The button is always shown, so [enable the provider](#google-sign-in) in a project before deploying to it

### Site administration and recovery

Site access is an explicit grant to a Supabase Auth UUID. With verified TOTP, operators can manage every league and event, including empty leagues, private events, second chances and completed events. They can use the existing league administrator list and account lookup, add and remove administrators, delete leagues and access admin-only event and handicap data. All normal state, entity and scoring constraints still apply. League roles, signup, account metadata and player identities confer no site access.

**Manage leagues** lists only the viewer's recorded memberships. `getUserAdminLeagues()` always returns a local owner or admin role. Verified operators use **Leagues**, **Owners** and **Events** under `/admin/site` for site-wide oversight. They can still open any coordinator league or event page without joining a league. `checkIsLeagueOwner` reports only recorded ownership. `canManageLeague` includes verified site access. Without current TOTP evidence or after revocation, coordinator requests use ordinary league roles and public visibility.

The oversight API under `/api/site-admin` lists all leagues with owner, administrators and event counts, and all events with optional status, league and inclusive date filters. Match counts use the coordinator's bracket progress rules. League name and city edits and event date and location edits compare both original values under a row lock. Event edits require `created` or `pre-bracket` status. Status transitions stay on the coordinator page. League creation and edits trim names and reject blank values or embedded control characters. Site admins can repair legacy names because the original value is compared exactly. League deletion and ownership transfer require the exact, nonblank stored name. Event deletion requires the exact current event date and applies the coordinator's linked-event, lane return and handicap safeguards. Neither confirmation is trimmed. Both league deletion paths collect hand-entered frames before the cascade and delete only those left without results afterward.

`GET /api/site-admin/deleted` lists the newest copy per event or league with deletion metadata and whether the target exists now. `POST /api/site-admin/deleted/[copyId]/restore` accepts a reason and optional league name and access codes keyed by event ID. It restores only the newest copy and audits the original label and changed field names in the same transaction. A 409 can include conflicts to resolve. Neither endpoint returns saved rows or codes.

`GET /api/site-admin/owners` feeds the **Owners** tab: one row per account that owns a league, with its email, coverage, leagues and `nightsUsed`, plus whether limits are on (`limitsOn`). `nightsUsed` counts unreleased `owner_nights` of every coverage type and isn't capped, so it can exceed the two free nights. Nights created while limits are off are never recorded, so they aren't in the count.

`PUT /api/site-admin/owners/[ownerId]/coverage` takes a reason and sets complimentary coverage for every league the account owns, with an optional end date, or removes it when `coverage` is null. It returns 404 when the account owns no league, and writes no audit row when nothing changes.

Operators cannot assign themselves a local role or remove themselves. Only an `admin` row can be removed. A transfer demotes previous owners to admin and promotes or inserts the new owner in one transaction. Transfers and administrator additions resolve the email through the server-only `app_private.active_user_emails` view before and after writing the role. If the address no longer identifies the same active, non-anonymous account, the transaction rolls back. Membership changes and coordinator owner writes serialize on the league row. Coordinator writes recheck ownership there so a concurrent transfer cannot leave the former owner with stale privileges.

Operators can also look up a public player by UUID and correct the current full name or nickname. A correction compares both original strings under a row lock and leaves player numbers, team labels, results and account data intact. Views that resolve current player names can show the correction immediately or after cache expiry.

- `getSiteAdminAccess()` reveals only the caller's own membership and MFA readiness for navigation and setup. The dashboard, oversight, membership changes and player corrections require `authorizeSiteAdmin()`. It shares the same site access check as league and event services. This requires a live non-anonymous Auth user, verified AAL2 claims for that same user, a currently verified TOTP factor and current membership. The signed JWT must include `totp` or `mfa/totp` in `amr` as a string or the entry’s `method`, including after token refresh. Other MFA methods alone cannot authorize site operations. Privileged site reads recheck membership in the same repeatable-read snapshot as the data.
- Every site write takes the transaction advisory lock on `hashtextextended('site-admin', 0)` first and rechecks the grant before taking entity locks. Event changes follow the event advisory lock, event row, match and lane order. League deletion takes the handicap lock after those locks and checks for newly created events before cascading. No operator can change their own site grant. Each successful write appends one audit row in the same transaction. The dashboard shows the latest 50 in descending sequence order. History retains actor and target UUIDs, time, action, controlled reason and changed field names. Oversight actions on leagues and events snapshot the original league name in `target_label`. Event actions include the original event date and, for linked events, the link type. This label survives edits and deletion. For league membership changes the league remains the target and `subject_id` identifies the affected account. For bootstrap, grant, revoke and owner coverage actions the target itself is the affected account, and `target_label` and `subject_id` stay null. The dashboard resolves the current actor and affected account emails when reading history and returns null for missing accounts. Audit rows never store account emails. The server cannot edit or erase history. The oversight rollback archives these new actions in a restricted schema while preserving earlier actions in place.
- Coordinator league deletion and league administrator changes using site access also take the site lock first and recheck the grant. A recorded owner retains coordinator authority after site revocation. Other coordinator actions check authorization on entry and follow their existing transaction and locking rules. Operations through coordinator routes retain their existing logging outside the site audit.
- Local TOTP enrollment and verification are enabled in `supabase/config.toml`. Before rollout confirm both are enabled separately in the intended hosted project's Auth MFA settings. The migration changes no hosted Auth settings and provisions nobody. Keep preview and production identities separate.

#### Player claims

A signed-in, non-anonymous user claims a player from its profile and is linked at once. They
can unlink themselves. This needs no check because a link grants no private access and no
league rights. **If linking ever unlocks anything private, instant claims must be revisited.**

An account linked to no player can report a claimed one with a short note. A report means "I am
this player". It is queued while it is open and the player is claimed, so it leaves the queue if
the holder unlinks and returns if anyone else claims. Claiming any player deletes the caller's
report. Sending the same open report again changes nothing. A report on another player, or after
a dismissal, replaces the old one under a new ID.

TOTP-verified site admins move the link to the reporter, dismiss the report or remove a link.
Before a move, confirm with the reporter in person or through a trusted contact. The email hint
compares the account's email with the one on file for the player. A match is a hint, not proof:
Supabase can set `email_confirmed_at` automatically when email confirmation is disabled. Both
decisions send the report ID and the claim ID shown, and either one having changed is a 409. A
move also requires the reporter in `app_private.active_user_emails`. Rival reports stay open
against the new holder.

Site decisions are audited in the same transaction, with the player as target, its number as
label and the account as `subject_id`. A move writes two rows, one per account. Users' own
claims, unlinks and reports are not audited.

Visibility:

- Signed-in users see whether a player is claimed and their own link and report, never who holds
  the player or whether the holder was reported. Signed-out visitors see no claim status.
- Only site admins see report notes. Never copy a note to the audit or logs. Drizzle puts bound
  values in its error messages, so `reportPlayer` replaces an unexpected write error with a fixed
  message and the SQLSTATE.
- `players.email` is compared in SQL and never selected.

Practice stats and games belong to the account that recorded them. Moving a player link leaves them in place.
For a finished session, the usual rate at each distance uses makes and attempts from the same account
and mode in the preceding 720 hours. Compare stored finish timestamps in SQL, including the start of
the window and excluding the session's finish time. The API returns totals only for distances used in
the session. The summary requires at least 10 earlier attempts at a distance to show a usual rate.

Sign-in and sign-up with an immediate session honor a safe internal `next` path first.
Otherwise `/auth/landing` sends linked accounts with no league owner or admin role to
`/player/N` and everyone else to `/admin/leagues`. **My player** (`/me`) opens the linked
profile even for organizers.

#### Personalized pages

`useMyPlayer` (`lib/hooks/use-my-player.ts`) tells the score, qualification and public bracket pages
which player the viewer's account is linked to. An open report is not a link. The hook reads the
browser session, then `GET /api/me/player` (`private, no-store`). Signed-out and anonymous visitors
make no request. It keeps the known player when a reload fails, and clears it on sign-out, an
account change or a refused session.

- A link only changes what is shown first or marked. It still grants no access: scoring needs the
  access code.
- Shared responses are the same for every viewer. `/api/score`, the public bracket and the lane
  board never read the claim. The browser compares the `player_id` values they return.
- Identity never holds up scoring. `useIdentityGrace` lets a scoring list wait at most 500 ms for it
  once the list has loaded. A later answer may add labels, notes or a button, but must not move or
  hide anything until the viewer taps or refreshes. A lane chosen for the device beats the filter.
- The bracket and lane board compare the player with each team's current members. After a
  substitution, the new player also sees the team's earlier matches marked, and the player who left
  sees none.
- TV views and admin pages are never personalized. Pass `myPlayerId` to `BracketView` and
  `LaneBoard` from the public bracket page only.

#### Bootstrap the first operator

1. Have an independent project custodian verify the intended operator in person or on an established trusted channel. Confirm control of the signed-in account in a live session. Obtain its **Auth user UUID** from the selected project's Supabase Authentication user record and match it to the operator's signed-in user ID. Use only the UUID. Never collect session cookies, tokens or authenticator secrets. A player UUID, display name or claimed contact address is insufficient proof.
2. After the migration, use a privileged project database session in the verified environment. Replace the placeholder below with that exact UUID. Expect one returned audit row. Zero rows means there was already a grant or the account was ineligible. Investigate before proceeding.

```sql
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('site-admin', 0));
WITH added AS (
  INSERT INTO putting_league.site_admins (user_id)
  SELECT id FROM auth.users
  WHERE id = '<verified-auth-uuid>'::uuid
    AND deleted_at IS NULL AND NOT is_anonymous
    AND (banned_until IS NULL OR banned_until <= now())
    AND NOT EXISTS (SELECT FROM putting_league.site_admins)
  RETURNING user_id
)
INSERT INTO putting_league.site_admin_audit (action, target_id, reason)
SELECT 'bootstrap', user_id, 'onboarding' FROM added
RETURNING id, target_id, created_at;
COMMIT;
```

3. Stay with the operator while they immediately open `/admin/site`, enroll their own authenticator if needed, verify the code and check the bootstrap record. Supervise this first enrollment because a password holder could enroll an unprotected account. Add a second trusted operator for recovery when available. For every normal grant repeat the live verification above, confirm the account is active, and use the authenticated site UI with its exact UUID and reason. The grant's FK only confirms that the UUID exists.

#### Lost authenticator or disputed access

Have a different verified operator revoke the affected grant immediately. Suspend suspected compromised accounts through the project's Auth administrator. Verify identity independently before recovering the factor through the project's Auth recovery procedure, re-enrolling and regranting access. Keep a separate incident record with the approving custodian and audit IDs. Avoid recording secrets. The affected operator cannot adjudicate their own dispute.

If no other operator can sign in, a trusted project custodian independent of the case must confirm the incident and verify a different active operator using the same live process. Run the bootstrap transaction above with the new UUID, replacing the `NOT EXISTS (...)` condition with `EXISTS (SELECT FROM putting_league.site_admins WHERE user_id = '<affected-auth-uuid>'::uuid)` and the reason with `'security'`. Check that exactly one new grant was logged. The new operator must verify MFA and revoke the affected UUID using the site UI. Resolve the dispute before restoring access. Revoke grants before deleting Auth accounts. The emergency rollback archives each membership snapshot and audit history in a restricted `site_admin_archive_<transaction id>` schema and restores no grants automatically.

### Database Access

- All queries live in `lib/repositories/*.db.ts` (Drizzle); there are no `supabase.from(...)` or `.rpc(...)` calls in `lib/`
- Repositories receive explicit IDs and parameters and take `ex: Executor` first
- Repositories return the JSON shapes PostgREST used to: convert `numeric` with `toNumber` and `timestamptz` with `toIsoTimestamp` (`lib/db/mappers.ts`)
- Column restrictions: never select `events.access_code` except in `getEventAccessCode`/`getEventByAccessCode`, never return `players.email`, and include `event_players.payment_type` only for admins
- Account emails come from `app_private.user_emails` (`lib/db/auth-schema.ts`), a view over `auth.users` (id, email) that only `app_server` can read

---

## Transactions & Locking (Drizzle)

- **Direct Postgres connection**: Server writes for transactional flows go through a direct Postgres connection with Drizzle ORM (`drizzle-orm` + `postgres` driver) in `lib/db/`.
  - `lib/db/client.ts`: Server-only, lazily creates and caches (on `globalThis`) the connection from `DATABASE_URL` with `prepare: false` and a small pool (`DATABASE_POOL_MAX`, default 3). Branded type `Db`.
  - `lib/db/tx.ts`: Provides `withTransaction(ex, fn)` (nested call → savepoint), `lockEvent(tx, eventId)` (`pg_advisory_xact_lock`, transaction-scoped and safe behind the transaction-mode pooler), `lockMatch(tx, matchId, eventId)` (`SELECT … FOR UPDATE`, scoped to event), and types `Db`, `Tx`, `Executor = Db | Tx`.
- **Transaction ownership**: Services own transactions (like Spring `@Transactional`). Repositories never open transactions.
- **Keep transactions short**: Keep transactions to DB work only; build response DTOs and read-backs after commit.
- **Repository convention (`.db.ts`)**: Repositories live in `lib/repositories/` with a `.db.ts` suffix (e.g. `lib/repositories/bracket-repository.db.ts`). Every function takes `ex: Executor` as its first parameter.
- **Lock order (prevents deadlocks)**:
  1. Event advisory lock (`lockEvent(tx, eventId)`)
  2. Event row (`getEventBracketConfig(tx, eventId, { lock: 'share' })`; `'update'` when changing the event). Holding it means the event can't be completed under a write that already checked its status.
  3. Match rows (`lockMatch(tx, matchId, eventId)`, ordered by ascending id)
  4. Lane rows (ordered by ascending id)
  5. Entry rows (`event_players`, `FOR NO KEY UPDATE`, ordered by ascending id). Taken by starting-zone confirmation (after the league's unstarted event locks and rows, before the league handicap lock) and admin qualification corrections so payment changes serialize against them without blocking frame FK checks.
  6. League handicap lock (`lockLeagueHandicap(tx, leagueId)`). Every writer of `player_zone_periods`, `player_zone_evaluations`, `league_handicap_settings` or `league_handicap_zones` takes it before reading the open periods. Never take an event, match, lane or entry lock after it (`setPlayerZone`, `confirmStartingZones` and the completion runner take their event and entry locks first).
  7. Take `lockLeagueOwner(tx, leagueId)` before reading the owner for a new night. Transfers take the same advisory lock after locking the league row and before changing ownership.
  8. Take `lockOwnerPlan(tx, ownerId)` last to serialize night creation across leagues. With billing enforced, `owner_nights` records the owner at creation and what covered each night, excluding same-date second chances. Complimentary coverage takes priority. All unreleased nights count toward the two-night free limit. Releases and restores update by event ID under the event lock.
  - Several events at once (a parent and its linked events): take the event locks with `lockEvents`, ascending by event id, never "parent first" — a child's id can sort below its parent's.
  - Any operation mutating bracket structure/progression or lanes takes the event lock first.
  - Score submission locks only the match row.
  - Check event status after taking the locks, never before. Roster writes (adding, creating or removing a player, removing unpaid players) take the event lock, then the event row `FOR UPDATE`, then require `pre-bracket`. Payout edits take the event lock and event row, then require `bracket`.
  - `startBracketPlay` takes the event lock and event row, refuses an event already in `bracket`, and recomputes the qualification ranking inside the transaction. Every qualification preview includes a revision of the saved team format, entries, registration times, frame scores by number and, for pool draws, Default Pool. The revision comes from the rows used to rank the players. Submitted teams must echo it, including kept teams and hand-edited draws. A missing or changed revision returns "Preview is out of date", as does a missing or changed qualification total on a submitted pool assignment. Starts without submitted teams compute a fresh draw. Past averages can change during other events and are never compared.
- **Player claims lock**: every app write to `player_claims` or `player_claim_reports` takes `lockPlayerClaims(tx)`, then reads state and decides. Site admin writes take the site lock and recheck the grant first. This path is separate from the order above: a transaction that writes claims or reports never takes an event, match, lane or handicap lock.
  - Hard deletion of an account skips this lock. It locks the `auth.users` row, then cascades to the account's link and report. So **never hold an account's report while waiting for that account's row**, which an insert does through its foreign key. Otherwise the two deadlock. Do not read reports `FOR UPDATE`, and write in this order:
    - Claim: insert the link, then delete the caller's report.
    - Move: delete the old link by claim ID, insert the reporter's link, check that the account is still available, delete the report, then write the audit rows.
    - Report: one `INSERT … ON CONFLICT (reporter_id) DO UPDATE`, never delete then insert.
  - A conditional write that affects no rows, or a foreign key error on the account, is a 409 and rolls everything back. `integration/player-claim-report.db.int.test.ts` and `integration/site-player-reports.db.int.test.ts` prove the order against concurrent deletion.
- **Bracket storage**: `brackets-manager` runs on `DrizzleBracketStorage` (`lib/repositories/bracket-storage.db.ts`), constructed per transaction with `(tx, eventId)`. Every read/update/delete is scoped to that event's bracket; throws on DB errors (rollback) instead of returning false; `position` in opponent JSON is structural and never changed by callers.
  - Live progression and edits use `DrizzleBracketStorage`. Two paths run the library on `MemoryBracketStorage` (`lib/services/bracket/memory-bracket-storage.ts`, request-local) instead, so they don't make a round trip per row: bracket creation generates the structure in memory and writes it with `insertGeneratedBracket` (ids reserved from the serial sequences in one statement, every reference remapped, one insert per table and chunk); match reset runs `find.nextMatches` over the snapshot it already loaded.
- **Transactional flows today**:
  - Score submission (`lib/services/scoring/score-submission.ts`)
  - Match completion incl. progression, grand final, and lane release/reassign (`lib/services/scoring/match-completion.ts`)
  - Start bracket (`startBracketPlay` → `startBracket` in `event-service`)
  - Reset match result, manual advance/remove, lane assign/release/maintenance/idle, clear placements, grand-final toggles
  - Lane add/delete (event lock → event row → match → lanes), league + owner creation, event creation with copied players, adding a player, qualification frames (the round row is locked before the max-frames check; a group's frame is one all-or-nothing request, `POST /api/score/qualification/frames`), team generation
- **Handicaps** (`lib/services/handicap/`): event completion and league-admin actions are the only writers of a zone. `evaluateEventHandicaps` runs inside the completion transaction (after the status update, so its frames count) and records one `player_zone_evaluations` row per player whatever it decides, which is also its idempotency key. Entry snapshots (`event_players.zone / putt_distance_ft / zone_period_id`) are refreshed at `created → pre-bracket` and at bracket start, and normal refreshes stop once a frame uses the entry distance (`applyEntrySnapshots` enforces it in SQL). Stats are aggregated from frames on read (`lib/services/handicap/stats.ts`), never kept as counters. A completed event with evaluations cannot change its grand-final format. Deleting an event saves a copy under the league handicap lock, removes its evaluations and clears references to it on zone periods. Players keep their current zones. `seedPlayerZones` sets starting zones from another league's pre-handicap points: it writes `initial` periods only (new, or in place while unused), never closes one, and refreshes entries in events that have not started.
- **Shared qualification distance**. When enabled for new qualifying events, `events.qualification_distance_ft` sets one distance for everyone. One-distance events use the event distance even for players with a custom distance. NULL preserves entry-based qualification for older events. The first qualifying frame fixes the shared distance. Each shared frame records that distance and a NULL zone period, and corrections preserve both stamps. These frames count as play for starting-zone seeding but never toward zone moves. Zones, event zone distances and custom distances remain editable until bracket start.
- **Qualification rollback**. Use one switch shared by the server and wizard to stop creating shared-distance events. Keep the readers, writers and columns so running events can finish and deletion copies remain restorable.
- **Statement counts**: a write path's statement count must not grow with the number of players, teams, matches or lanes. Write rows in multi-row statements (`chunks`/`MAX_BATCH_ROWS` in `lib/db/batch.ts`), not one statement per row; `integration/query-budgets.db.int.test.ts` and `integration/bracket-creation.db.int.test.ts` count statements with `createCountingTestDb`. Composite operations authorize once and pass the connection to `…Db` helpers (e.g. `startBracketPlay`, `computePlayerScoresDb`).
- **Score writer**: `syncMatchScores` is the sole application score writer. Inside the caller's transaction it writes manual override totals when present, otherwise sums `frame_results` by the opponent teams; matches without either source have no `score` key. Manual final scores live in the `score_override_*` columns, frame edits are blocked until an admin clears the override, and clearing it restores frame-derived totals without changing the recorded winner.
- **Overtime** (frames past `bracket_frame_count`): for an unfinished match, public or admin, any overtime write needs every regulation frame scored by every player and regulation tied. A new overtime frame also needs the match tied through the previous frame; adding players to an existing overtime frame stays allowed, so a partial frame can still end the match. Corrections to finished matches keep the winner check instead. A later correction can still leave overtime that no longer counts, so `completeMatchTx` refuses to finish from frame scores unless the match was tied through the frame before each scored overtime frame. Final scores (or an existing override) skip that check: on **Bracket** an admin taps the match, then **Final Scores Only** → **Edit Scores** → **Save Score**. Public completion also requires every regulation frame scored.
- **Lanes in bracket play**: a public scorer needs a lane only to start a Ready match. A Running match whose lane was taken away can still be finished, and admins can score without a lane. Admins can assign a lane only to a Waiting, Ready or Running match with both teams placed. Removing a team from a match moves a Ready match back to Waiting and, if the match has a lane, releases it and hands it to the next match (`releaseLaneAndAutoAssignTx`).
- **Clear Placements** (`clearBracketPlacements`, bracket play only): under the event lock it locks every match, deletes the bracket's frames, empties every match slot and sets occupied lanes idle. Recorded scores are gone for good.

- **Event stats** (`lib/services/event-stats/`): a per-event report built on read from one snapshot statement (`getEventStatsSnapshot`), never stored. Official results (W–L, margins, placements) come from canonical match scores; frame performance (make %, points per match, putts mix) from `frame_results` only, so a manual override is never attributed to players. Every match-based number uses `playedMatchState` (`lib/brackets/match-state.ts`: no BYEs, no unused grand-final reset). `getPublicEventStats` (visible with the bracket) goes through the allowlisting `toPublicEventStats` mapper and a ~10 s per-instance cache (season context ~5 min); `getAdminEventStats` is uncached (`Cache-Control: private, no-store`) and adds flags, warnings, qualification, evaluation windows and analytics. `events.putt_counts_reliable` is false for imported points-only events: their make % shows "—" and season make % baselines skip them.
- **Linked events** (`events.parent_event_id` + `link_type`; today only `second_chance`, at most one per parent via a unique index): a linked event is a normal event in its parent's league, so authorization is unchanged. Links are one level deep (a child is never a parent), enforced only in `createSecondChanceEvent`. A second chance is singles (single elimination unless chosen otherwise) and can be created once its parent is in bracket play: it starts empty, and `syncSecondChancePlayers` adds players knocked out so far (`lib/brackets/elimination.ts`; after completion, every player whose team placed below the cut) until the child's bracket starts. Sync never removes anyone; entrants no longer knocked out (after a match reset in the parent) are only reported. Both take the two event locks with `lockEvents`. Entrants copy `player_id` only: `payment_type`, `pool`, `qualification_seed` start NULL and seeding scores are recomputed when the child's bracket starts. `parent_event_id` is `ON DELETE RESTRICT`; `deleteEvent` deletes children still in `created` with the parent and refuses once one has moved past it.
  - `second_chance_declines` records a player's decision per child event. A child admin can mark a knocked-out player who has neither entered nor been substituted out, or undo the decision even after a match reset. Both writes take both event locks and the child row `FOR SHARE` while the child is `created` or `pre-bracket`. Public signup and bulk sync skip declines. Explicit entry still works and takes precedence, so deleting that entry reveals the decline again. Only the admin roster lists declined players.
- **Lane loans** (`lane_loans`): a second chance plays on lanes its main event lends it, since both run on one set of physical lanes. A loan moves a lane's use, not its ownership: `lanes.event_id` stays the main event, and the lane repository's queries for "an event's lanes" (`usableBy`) mean its own lanes not lent out plus lanes lent to it, while numbering, adding and deleting go by ownership. Lanes can be lent when the second chance is created or later (main event; not lanes in maintenance) and returned from either side (refused while a second-chance match is on the lane); both take both event locks via `lockEvents`, then lane rows. A lane lent while a main-event match is on it stays the main event's until that match leaves it, gets no other main-event match, and then passes to the second chance: the main event's `autoAssignLanesTx` calls the second chance's next match to it, under `tryLockEvent` since that lock comes out of order (if it is busy, the second chance's own next assignment picks the lane up). Completing or deleting a second chance returns every lent lane (`returnAllLanesTx`), taking any match still on one off it first. A second chance never gets lanes of its own.

---

## Services

- One service per domain concept
- Services expose intent-driven functions
  - Example: `createLeague`, not `insertLeagueRow`
- Services may:
  - Call multiple repositories
  - Enforce authorization rules (obtaining `pg` via `authorize*` / `authorizeEventView`)
  - Perform transactional logic
- **Verify event ownership**: Because direct Postgres bypasses RLS, services must verify that every ID they receive (match, lane, frame, player) belongs to the authorized event before writing

---

## Repositories

- One repository per table or aggregate
- Keep queries simple and predictable
- Do not leak database-specific shapes upward
- Drizzle repositories receive `Executor` as their first argument and never authorize or open transactions.
- Respect column restrictions: never return `events.access_code` or `players.email` to the UI

---

## Logging & Errors

- Server code (`lib/**`, `app/api/**`, `proxy.ts`, `instrumentation.ts`) logs through `logger` (`lib/utils/logger.ts`), which writes one JSON line per entry; ESLint `no-console` enforces it. Client components may use `console`.
- The proxy assigns every request an `x-request-id` (on the request and the response; a client-sent value is replaced). `getRequestId()` (`lib/utils/request-id.ts`) reads it on the server.
- `handleError` logs unhandled errors with the request id, name, message and stack, and returns `{ error: 'Internal server error', requestId }` with status 500 so users can report the id. Domain errors map to 4xx without leaking internals.
- Errors Next.js catches itself (server components, uncaught route errors) are logged by `onRequestError` in `instrumentation.ts` with the request id and the error `digest`. `app/error.tsx` and `app/global-error.tsx` show the digest so it can be matched to that log line.
- Monitoring: errors are structured log lines in the hosting platform's logs (Vercel). Hook an alerting/monitoring tool (log drain or Sentry) to `level: "error"` entries.

---

## Security

### CSRF Protection

- The proxy (`lib/supabase/proxy.ts`) automatically rejects every non-GET/HEAD/OPTIONS `/api/**` request whose `Origin` header does not match `Host` with a 403 Forbidden.
- `validateCsrfOrigin` (`lib/utils/csrf.ts`) remains available for explicit route-level checks.

### Rate Limiting

- Rate limiting (`lib/middleware/rate-limit.ts`) is backed by Postgres (`putting_league.rate_limits`, written by `app_server` through `lib/repositories/rate-limit-repository.db.ts`; no client access) and shared across serverless instances.
- Fails open if the database store is unavailable.
- `withRateLimit` and `withStrictRateLimit` are async (`await`).
- Public scoring routes (`app/api/score/**`) use `withScoringRateLimit` and call `recordAccessCodeFailure` in their catch blocks; failed access-code guesses are limited to 30/min per IP, and all scoring traffic to 500/min per IP.
- Public bracket views (`withPublicBracketRateLimit`) allow 1000/min per IP. Limits on routes used during an event are deliberately generous because a venue's spectators and scorers often share one IP.
- `GET /api/me/player` without `playerId`, which `useMyPlayer` calls, has its own counter (`withMyPlayerRateLimit`, 500/min per IP) for the same reason. `GET ?playerId=`, `POST` and `DELETE` keep their separate counters at 60/min.

### Access Codes

- Stored normalized (`lower(trim())`, enforced by a DB `CHECK` constraint).
- Matched with exact equality (never `ilike`).
- Minimum length of 6 characters for new events (`lib/utils/access-code.ts`).

---

## Database & Migrations

### Schemas

```
public           players, player_number_seq      shared player identity, every app
putting_league   leagues, events, brackets, …     this app (tables, enums, RLS helpers)
                 league_player_settings           default pool per league and player
putting_practice practice_sessions, practice_sets  private practice sessions per Auth account
app_private      user_emails                      server-only view over auth.users
future apps      approach.*, driving.*, …         FK to public.players(id)
```

- `public` holds only cross-app player identity (`id, player_number, full_name, nickname, email, created_at`). The A/B `default_pool` lives in `putting_league.league_player_settings`, keyed by league and player.
- Creating a player with a default pool requires event admin access. The server derives the league from that event and inserts the player and setting in one transaction. Event reads default to B when the setting is absent.
- Seeding PFA averages putts made per frame over 18 months. It includes all local frames, even in live events, plus frames from leagues with `history_verified` whose actual distance is within one foot of the destination event distance. Imported estimates count. Stored seeds stay unchanged. Site admins change verification through `PUT /api/site-admin/leagues/[leagueId]/verification` under the site lock and league row lock, with a reason and an audit entry for each change.
- Public player profiles include explicit league pool settings even before a first entry. Event statistics use visible completed events, with points per frame by league. Make rates combine reliable frames across leagues by rounded distance, starting at 30 attempts.
- Each app owns one schema. Apps that share player identity reference `public.players(id)`. No app references another app's schema. Enums live with the tables that use them.
- Practice belongs directly to `auth.users(id)`. A player claim is optional and never transfers practice sessions. Hard deletion cascades through sessions to sets. Soft deletion retains them. Every service scopes access to the signed-in, non-anonymous account, including for site admins. Lock the owned session before changing it or its sets. Keep this schema out of PostgREST and Realtime. RLS has no policies and browser roles have no grants. Revert the app first in an emergency. The schema rollback preserves both tables in a restricted `practice_archive_<transaction id>` schema.
- `putting_league` is not in `supabase/config.toml [api] schemas`: nothing reads it through PostgREST. `anon`/`authenticated` have `USAGE` on it only so Realtime can apply their SELECT grants and RLS; Realtime subscriptions use `schema: 'putting_league'`.
- Drizzle tables (`lib/db/schema.ts`) are schema-qualified automatically. Raw SQL must qualify league names itself, e.g. `'idle'::putting_league.lane_status` (the server role's default `search_path` doesn't include it).
- Introduced by `202610210000000_putting_league_schema.sql` (rollback in `supabase/rollbacks/`).

#### Player claim storage

`putting_league.player_claims` and `putting_league.player_claim_reports` have RLS enabled, no
policies, no browser grants and no Realtime.

- `player_claims` is the link itself, with no status. `user_id` and `player_id` are each unique.
- `player_claim_reports` holds at most one report per account (`reporter_id` is unique), with its
  note and `dismissed_at`. It names the player, not the holder. An account has a link or a report,
  never both. `lockPlayerClaims` enforces this, not a constraint.
- Hard-deleting an account cascades to its link or report, leaving the player and results intact.
  Soft deletion and bans keep both rows, so the player stays claimed until a site admin moves or
  removes the link.
- A link prevents deletion of the player (`ON DELETE RESTRICT`). Reports are deleted with it.
- `app_server` can insert only the columns it supplies, so inserts use raw SQL: Drizzle's
  `insert()` names every column, which the grants refuse.

### Migrations

- Schema changes are **additive migrations** (new timestamped files in `supabase/migrations/`, starting with `202610070000000_security_lockdown.sql`). Do not edit existing `init_*` migration files.
- `lib/db/schema.ts`: GENERATED by `npm run db:pull` (`drizzle-kit pull`, `casing: preserve`) from the local Supabase database. Never hand-edit. Supabase SQL migrations stay the source of truth.
  - Workflow: write an additive migration → apply locally (`supabase migration up` or `supabase db reset`) → `npm run db:pull` → commit `schema.ts`.
  - CI runs `npm run db:check`, which fails if `schema.ts` drifted.
  - The output is normalized (tables, constraints and imports sorted; RLS policies omitted, since migrations own them and pgTAP tests them) so it doesn't depend on a database's history.
  - `drizzle.config.ts` introspects `public`, `putting_league` and `putting_practice`. drizzle-kit suffixes non-public names (`eventsInPutting_league`); `tools/db-pull.mjs` strips the suffix so exports keep the table name, and fails if two schemas would then export the same name.
  - Known quirk: numeric columns with a `NULL` default are generated as `.default('NULL')`; pass those columns explicitly (e.g. `null`) when inserting `events` through Drizzle.
- Database role `app_server`: Migration `supabase/migrations/202610080000000_app_server_role.sql` creates role `app_server` (`LOGIN`, `BYPASSRLS`, DML on public tables, sequence usage) WITHOUT a password; `202610210000000_putting_league_schema.sql` gives it the same on `putting_league`. Since `202610120000000_retire_rpc_functions.sql` it can execute no functions; the only functions left are the three RLS helper predicates (`putting_league.is_league_admin`, `is_league_admin_for_event`, `is_tournament_admin`). Business logic lives in the services, not plpgsql.
  - Production: set password out-of-band (`ALTER ROLE app_server WITH PASSWORD '…'`), never in git.
  - Local development: `supabase/seed.sql` sets throwaway password `app_server`.
  - Rollback script: `supabase/rollbacks/202610080000000_app_server_role.down.sql`.
- Emergency rollback scripts live in `supabase/rollbacks/` (not read or executed by the Supabase CLI).
- Default privileges: Any new table or function starts with NO client privileges (default privileges revoked). New `SECURITY DEFINER` functions must not be granted to `anon` or `authenticated` unless they are RLS helper predicates; grant privileges explicitly.
- Keep schema compatible with existing code where possible
- Prefer explicit constraints over application checks
- Database security tests (pgTAP) live in `supabase/tests/` and run with `supabase test db`.
- Integration tests in `integration/`: Run with `npm run test:int` against the local Supabase stack (`supabase start`). `*.db.int.test.ts` run services against real Postgres as `app_server` (`TEST_DATABASE_URL` overrides; global setup sets local `app_server` password). Most tests run inside a rolled-back transaction (`withRollback` in `integration/db/harness.ts`); concurrency tests commit seeded events (`integration/db/seed.ts`: `seedEvent`, `seedBracket`, `cleanupLeague`) and clean up after themselves. Flows ported to transactions are tested here, not with mocked Supabase chains.
- Client pages refetch on Realtime changes through `useCoalescedRefresh` (`lib/hooks/use-coalesced-refresh.ts`): one read at a time per resource, a burst of changes becomes one follow-up read, and obsolete reads are aborted (after a save that returned fresher data, a resource change or unmount).
- Local and CI Postgres must use image version `17.6.1.063` (production version). Image `17.6.1.106` has a supautils bug that segfaults the server whenever a role calls a function it lacks `EXECUTE` on. Pin it with `mkdir -p supabase/.temp && echo 17.6.1.063 > supabase/.temp/postgres-version` before `supabase start`.

### Applying migrations to hosted databases (CI)

Migrations reach the hosted projects only through CI (`.github/workflows/ci.yml`), never by hand. Jobs connect with `supabase ... --remote=<db-url>` (no `supabase link`) and install the latest CLI.

- `migrate-preview` (PRs touching `supabase/migrations/**`, after `database` passes): applies the PR's migrations to the non-prod project behind the Vercel preview env. It is gated by the `Preview` environment's required reviewer, so it shows as **Waiting** in the PR checks until approved (*Review deployments → Approve*). Each new push needs another approval. Before `db push --include-all` it runs `tools/preview-db.sh check-drift`, which fails if the DB has migration versions this branch lacks (another PR's or an abandoned one).
- `Reset preview DB` (`.github/workflows/reset-preview.yml`, manual from the Actions tab, input `ref`, default `main`): `supabase db reset --no-seed` against non-prod, rebuilding it from that branch's migrations. Use it after a drift failure or after abandoning/rewriting a migration PR. Reset truncates the `auth` schema, so the workflow backs up and restores `auth.users`/`auth.identities` (sessions are lost; testers sign in again). App data in `public`, `putting_league` and `putting_practice` is wiped. `seed.sql` is never applied to hosted DBs; `app_server` and its password survive the reset (roles are cluster-level).
- `migrate-production` (push to `main`, after all checks): `supabase db push` to production. Migrations are additive, so they run before the new app version goes live: Vercel **Deployment Checks** for Production require this job.
- Setup (once, outside git):
  - GitHub Environments `Preview` (required reviewer) and `Production` (deployment branches: `main` only; both shared with Vercel's deployments), each with secret `SUPABASE_DB_URL`: the session pooler URL (port 5432) as `postgres`, percent-encoded.
  - Vercel → Settings → Deployment Checks: add `Migrate production DB` for Production.
  - Before enabling, check `supabase migration list --remote=<url>` on both projects. Record hand-applied migrations with `supabase migration repair --status applied <version>`.

### Production domain

Vercel serves production at `https://dgputtingleague.app`. In Cloudflare, keep the apex and
`www` records set to **DNS only**. Vercel redirects both `www.dgputtingleague.app` and
`dg-putting-league.vercel.app` to the production domain with HTTP 307. Keep these redirects
in place to preserve paths and query strings for bookmarks and scoring QR codes such as
`/score?code=TEST`. Preview deployments use their own Vercel URLs and the preview Supabase project.

### Releases

Every push to `main` is a production release. After `migrate-production` passes, the `release` job in `ci.yml` runs semantic-release (`tools/release/`, its own `package.json` and lockfile on Node 26). It reads the commits since the last `v*` tag, tags the commit and publishes a GitHub Release. It never commits to `main`, and no version is stored in the repo.

- **Version:** the highest-impact commit decides. `fix`, `perf` and reverts give a patch, `feat` a minor, and a breaking change (`feat!:` or a `BREAKING CHANGE:` footer) a major. Other types release nothing. See "Commit messages and PR titles" in `AGENTS.md`.
- **Overlapping pushes:** `release` jobs queue one at a time. A job whose commit is behind `main` exits successfully without releasing, and the newest run releases every commit since the last tag.
- **Recovery:**
  - If the newest run on `main` failed or was cancelled, rerun its failed jobs. Rerunning an older run releases nothing.
  - If the tag exists but its GitHub Release does not, a rerun won't create it. Run `gh release create <tag> --verify-tag --generate-notes`.

### Backups

The production project is on the Supabase Free plan, which has no backups or PITR. The homelab dumps it nightly (roles, schema, and data including `auth.users`) and keeps copies on a Longhorn volume and in encrypted Google Drive. Restore steps: [homelab `docs/restore-drill.md`](https://github.com/Dustin-Klein/homelab/blob/main/docs/restore-drill.md#supabase-dg-putting-league). Changing the production `postgres` password breaks that dump until the homelab secret `kubernetes/apps/supabase-backup/supabase-backup-secrets.sops.yaml` is updated. Auth settings are project config, not database rows, so a restore re-enters them by hand.

Production auth settings (Supabase Dashboard → Authentication). The URLs and providers reflect
the 2026-12-28 domain move. The remaining settings come from the 2026-10-19 Management API
`config/auth` snapshot. Verify them against the dashboard before a restore.

| Setting | Value |
|---|---|
| Site URL | `https://dgputtingleague.app` |
| Redirect URLs | `https://dgputtingleague.app/auth/callback`, `https://dgputtingleague.app/auth/update-password`, `https://dgputtingleague.app/leagues` |
| Providers | Email, Google |
| Allow new users to sign up | On |
| Confirm email | Off (`mailer_autoconfirm = true`); a new project defaults to on |
| SMTP | None (Supabase built-in mailer) |
| Email templates | Defaults |
| Minimum password length | 6 |
| JWT expiry | 3600 s |
| Captcha | Off |

Update this table when a dashboard auth setting changes. To compare with production: `curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" https://api.supabase.com/v1/projects/bhnltoseabypzxnotsye/config/auth`.

During the transition, allow `https://dg-putting-league.vercel.app/**` in production too.
After a week of successful sign-ins and password resets, remove the old Vercel URLs from
the production Supabase allowlist. Keep the Vercel domain redirects in place.

### Google sign-in

Set this up for the production and the preview Supabase project. Until the provider is enabled, "Continue with Google" lands on a raw Supabase error (`provider is not enabled`).

1. In Google Cloud, configure the [Google Auth Platform](https://console.cloud.google.com/auth/overview): branding, an **External** audience, and the `openid`, `userinfo.email` and `userinfo.profile` scopes. Sign-in works for any Google account even while the app's publishing status is **Testing**, because [Google exempts apps that request only these scopes](https://support.google.com/cloud/answer/15549945?hl=en) from the test user list.
2. [Create an OAuth client](https://console.cloud.google.com/auth/clients/create) of type **Web application** with the authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Use a separate client per project so preview never holds the production secret.
3. Production only, recommended before enabling the provider, because Supabase links a Google identity to an existing account with the same email: set up custom SMTP (the built-in mailer only delivers to members of the Supabase organization), turn on **Confirm email**, then review the existing accounts. Update the table above to match.
4. In that Supabase project, open Authentication → Providers → Google, enter the client ID and secret, and enable it.
5. Under Authentication → URL Configuration, check that the redirect URLs match `<app origin>/auth/callback` for every origin in use. Supabase sends users to the Site URL when they don't match, and sign-in never finishes.
6. In Google Auth Platform → Branding for production, add `dgputtingleague.app` as an authorized
   domain. Use `https://dgputtingleague.app` for the home page, `https://dgputtingleague.app/privacy`
   for the privacy policy and `https://dgputtingleague.app/terms` for the terms of service.

---

## Recover a deleted event or league

For emergency use by a site admin only. Set `DATABASE_URL` to the target database's
`app_server` connection in a private shell. This tool bypasses application authorization.
Keep terminal output and shell history private. Use npm's silent mode to avoid echoing arguments.

```sh
npm run restore:deleted
npm run --silent restore:deleted -- 123
npm run --silent restore:deleted -- 123 --apply
```

Choose the copy by id, date and label. Without `--apply` the tool performs the inserts
and rolls back. Review counts, skipped rows, missing users and any owner warning.
For conflicts, repeat `--access-code EVENT_ID=new` using each event id in the report or supply
`--league-name "New name"` for a league. Dry-run again and use the same arguments
with `--apply`. Restore a missing league or main event first. A replacement second
chance must be deleted before restoring the original.

At rollout, complimentary coverage includes current owners and owners in the newest
copy of each deleted league. After restoring an older copy, check who owns the league
and grant coverage on the site admin **Owners** tab if that owner was meant to be covered.

Recovery keeps the copy and original ids. It reconnects only empty zone references.
Check scores and league ownership afterwards. A second chance restored from an event
copy has no borrowed lanes, whether restored alone or with its main event. Lend lanes
again as needed. Only a league copy preserves lane loans.

---

## User guide

The public guide at `/guide` is plain TSX with no data access.

- Each page is a `GuidePage` module in `components/guide/content/<slug>.tsx`.
  `components/guide/registry.ts` lists the pages in order. `app/guide/[slug]/page.tsx` prerenders
  them (`dynamicParams = false`, so unknown slugs return 404), and `app/guide/page.tsx` is the index.
- Section ids are a link contract. Other pages and the app link to them, so add sections freely but
  never rename or remove an id. `components/guide/__tests__/guide.test.tsx` lists the required ids.
- Every link into the guide goes through `guideHref('<slug>#<id>')`, `<GuideLink to>` (between
  guide pages) or `<HelpLink to>` (from the app; opens a new tab). Pass `to` as a string literal.
  The guide test checks that every target in `app/`, `components/` and `lib/` resolves, and it
  rejects raw `/guide/…#` strings outside `components/guide/`.
- Wrap each literal button or field label in `<Ui>`. The test checks that each one appears
  verbatim in the app's source, after decoding `&apos;`, `&quot;` and `&amp;` and collapsing
  whitespace. Use `<Ui dynamic>` for labels with values filled in. When you rename a label in the
  app, the test fails until the guide matches. It proves only that the label exists, not that the
  guide describes its behavior correctly.

---

## TypeScript Standards

- Strict mode assumed
- No `any`
- Export types for service and repo boundaries
- Narrow types as data flows upward

---

## Common Pitfalls

- ❌ Business logic in API routes
- ❌ Queries in services, or Supabase data queries anywhere (Supabase is Auth + Realtime only)
- ❌ Opening a transaction in a repository
- ❌ Taking locks out of order (event → event row → match → lane)
- ❌ Hand-editing `lib/db/schema.ts`
- ❌ Client components performing mutations directly
- ❌ Leaking database rows or sensitive columns (`events.access_code`, `players.email`) to the UI
- ❌ Writing to the database without verifying entity IDs belong to the authorized event
- ❌ Importing `lib/db/client.ts` outside the authorized locations enforced by ESLint
- ❌ A service read without an `authorize*` / `authorizeEventView` / visibility check (RLS doesn't protect server reads)
- ❌ Editing old `init_*` migration files instead of adding timestamped migrations

---

## Design Goal

The system should be:
- Easy to reason about
- Testable without HTTP
- Safe by default
- Boring in the best way
