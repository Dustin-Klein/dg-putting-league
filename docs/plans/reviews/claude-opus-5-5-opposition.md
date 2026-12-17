# Opposition memo: *Player identity, site administration and paid satellite leagues*

**Primary proposal:** `docs/plans/identity-and-satellite-billing.md` · **Rival:** `docs/plans/site-admin-player-editing.md` · **Snapshot:** `0d56e22`, read-only

## Verdict

**No-go as written. Go on a narrow subset.**

The primary proposal reads the code carefully. Nearly every repo claim I checked holds up. But the plan is sized for a multi-tenant SaaS with several operators and real payment volume. The snapshot shows something else: one operator on free tiers (`docs/architecture.md:228`, "Supabase Free plan, which has no backups or PITR"), and nothing in the repo showing any demand for paid satellites.

Four of its central choices would make day one worse than a simpler design:

1. It fixes the most common edit (a typo) with a league-local override.
2. It isolates seeding history by default, which hurts the satellites it is meant to serve.
3. It enforces payment at the worst possible moment: when the director opens the night.
4. It specifies a full player-claim system that nothing on day one uses.

Charging money also brings fixed obligations: commercial hosting terms, backups, refunds, tax and support on event nights. At pilot scale those plausibly cost more than the revenue. That last point is a forecast, labeled as one below.

The rival is closer to right on editing names and on *when* to block. It is wrong on email, orphan records, player caps and per-account limits.

What should survive from the primary: hardening account trust, optional guest email, guarding league deletion, a narrow fix for cross-league seeding, and the rule that scoring and progression never depend on billing.

---

## What I verified in the code (facts, not forecasts)

| Claim | Evidence | Status |
|---|---|---|
| Any signed-in user can create a league and become its owner | `authorizeLeagueCreation` `lib/services/auth/auth-service.ts:134-137`; `createLeague` `lib/services/league/league-service.ts:207-223` | True |
| Any league admin can create a global player, including a global `default_pool` | `authorizeAnyLeagueAdmin` `auth-service.ts:119-128`; `createPlayer` `lib/services/player/player-service.ts:25-46`; `insertPlayer` writes `player_profiles` `lib/repositories/player-repository.db.ts:18-39` | True |
| Email is mandatory at three layers | `app/api/players/route.ts:15`; `player-service.ts:34-36`; `components/player-picker.tsx:76`; `app/admin/event/[eventId]/components/player-management.tsx:536-547` | True |
| PFA has no league filter and no event-status filter | `getPfaScoresBulk` `lib/repositories/event-player-repository.db.ts:191-210` | True |
| A single function feeds every PFA consumer | `computePfaScores` `lib/services/event-player/event-player-service.ts:182-196`, called from `fill-bye.ts:242`, `second-chance.ts:164`, `substitution.ts:101` and bracket start (`:250`) | True. The primary lists five places to change; in practice it is one function. |
| Players are added only in `pre-bracket`, with the status read outside the transaction | `addPlayerToEvent` `event-player-service.ts:47-68`; `removePlayerFromEvent` has no transaction at all (`:86-105`) | True |
| `created → pre-bracket` happens only in `updateEventSettingsTx` | `event-service.ts:516-527`, `:692-696`; the only route is `app/api/event/[eventId]/route.ts:79`; the generic `updateEvent` (`event-service.ts:704-710`) has no route caller | True. The gate location is sound. |
| Admin grants go to any account matching an email, with confirmation off | `addLeagueAdmin` `league-service.ts:262-284`; `docs/architecture.md:237-243` (signup on, autoconfirm, no SMTP, captcha off, 6-character passwords) | True, as of the recorded 2026-10-19 configuration |
| The confirm route redirects to an unvalidated `next` | `app/auth/confirm/route.ts:10,21` | True |
| Deleting a league cascades through all play history | `deleteLeague` `league-repository.db.ts:182-188`; `events_league_id_fkey` cascade `lib/db/schema.ts:310-314`; `frame_results` cascades via `event_players` `schema.ts:347-351` | True |
| Webhooks would hit the CSRF check *and* the login redirect | `lib/supabase/proxy.ts:19-24`, `:70-89` | True |

---

## Ranked objections

### 1. Charging for satellites is probably net-negative at pilot scale, and the plan does not price in what charging obligates

**Evidence (facts).**
- Production runs on Supabase Free with no backups or PITR (`docs/architecture.md:228`). Recovery relies on a homelab nightly dump.
- The production URL is a `*.vercel.app` project domain (`architecture.md:234`). The hosting tier is unverified.
- The repo contains no satellite roster, no host request and no pricing conversation. The words "satellite" and "pricing" appear only in the two plan documents.

**Forecast (to verify).**
- Three pilot satellites at $19 bring in at most **$57 a month before fees**.
- Taking money for a hosted service plausibly requires a commercial hosting tier. The primary flags Vercel Hobby terms itself.
- A paid service also needs real backups. Supabase Pro and Vercel Pro list prices would roughly cancel that revenue.
- On top of that come Stripe onboarding (the primary itself notes prize-competition restrictions), refund and tax handling, and being on call on event nights.

**Counterexample.** WEEZY-style leagues send 100% of the $10 entry to payouts (cited by the primary). The $19 then comes out of a volunteer's pocket or out of the pot. The obvious substitute is dgputt at $2.49 a month, also cited by the primary. A host who declines is not a failed pricing experiment. They leave, and the main league loses the cross-venue players and data that satellites were supposed to bring.

**Fix.** Run the pilot satellites as complimentary, and say so. Ask the price question in person after night two, as the primary suggests, but collect any money outside the app: an invoice or a hosted payment link, with no webhook. Build no ledger until someone has paid twice.

**What would falsify this:** two hosts each pay at the quoted price for two consecutive months *and* the operator logs support minutes per league below the primary's own breakeven (`identity-and-satellite-billing.md:150`).

**Needs your judgment:** is this a community tool that subsidizes satellites, or a business? The primary's whole billing section assumes the second without asking.

### 2. Gating at `created → pre-bracket` fails at the worst moment and breaks a current workflow

**Evidence (facts).**
- Check-in only works in `pre-bracket` (`event-player-service.ts:52`).
- A `pre-bracket` event without qualification is **not publicly visible** (`lib/services/auth/visibility.ts:15-21`). Opening registration early is therefore invisible and harmless today. A director can open on Tuesday and pre-enter Thursday's regulars.
- The primary's pilot rule, "limit opening to the event's local date with … an explicit venue time zone" (`identity-and-satellite-billing.md:180`), would forbid that.
- No time zone exists anywhere. `events.event_date` is a bare `date` (`schema.ts:274`), and `leagues` has only `name` and `city` (`schema.ts:481-486`).

**Counterexample (a scenario the authors did not consider).** The satellite runs the same weeknight as the main league. The operator, the only person who can issue an extension, is putting at the main venue. The satellite's sponsor card failed eight days ago, just past the primary's seven-day grace. At 6:45 pm the director, who is not the billing manager, presses Open with twenty people holding cash and gets `coverage_required`. The primary's remedy, "a designated operator can issue a logged short extension", assumes someone is reachable. The night moves to paper. In a volunteer scene, that venue is gone.

**Fix.** Use the rival's rule ("only block at creation time", `site-admin-player-editing.md:118`): check coverage when the **event is created**, with a creation horizon of about 14 days to stop stockpiling, and **never** block opening. Hosts get days of warning instead of a refusal at the door.

The primary objects that charging at creation "penalizes advance scheduling". That only applies to per-night credits. With a coverage date, a validity check at creation costs the host nothing.

For the pilot, log the decision and never block.

**What would falsify this:** in production, count entries whose `event_players.created_at::date < events.event_date`, excluding roster copies made at event creation. If that count is near zero, nobody opens early, and the date-window cost disappears. The fail-at-the-door risk remains either way.

### 3. A league-local override is the wrong primary tool for the most common edit

**Evidence (facts).**
- Search matches only `players.full_name` (`player-repository.db.ts:44-59`).
- Public statistics read `full_name` directly (`lib/services/event-stats/build.ts:193`, `:272`, `:317`).
- Team labels are already stored strings built from names at generation time (`lib/services/team/composition.ts:58`).

**Counterexample.** "Micheal → Michael" gets fixed through **Edit in this league**. Search, the public profile, the other league, the career totals and the next week's picker all still say "Micheal". Next week a volunteer searches "Michael", finds nothing and creates a duplicate. That duplicate is exactly what the primary's own duplicates section calls expensive to unwind (`identity-and-satellite-billing.md:91`).

The design also adds a third competing source of labels (local, then player preference, then canonical, `:65`), an entry-level label snapshot and safety redaction across caches. All of that serves a case, "different name in different leagues", that nobody in the repo has asked for.

**Fix.** Edit the canonical name and nickname directly, with an audit row. Use the rival's scope rule with orphans removed: a league admin may edit only when **every** appearance of the player is in leagues they administer **and** there is at least one appearance. Everything else goes to the site queue. Never read or edit email. Drop `league_player_settings.display_name` until a real request for it exists.

**What would falsify this:** log the first 20 edit requests from the pilot. If most are about preference or context rather than errors, local overrides earn their place.

### 4. Isolating PFA by default harms satellites; the real hole is untrusted writers, and closing it takes one clause

**Evidence (facts).**
- PFA counts frames from any league, from events in any status, over 18 months (`event-player-repository.db.ts:191-210`).
- A player with no frames gets `'default'`, and `default_pool` falls back to `'B'` (`event-player-service.ts:191-193`, `:247`, `:260`).
- The roster is read in no defined order (`event-repository.db.ts:138-143`).
- Zone seeding *deliberately* reads other leagues, using completed events only (`lib/services/handicap/zone-service.ts:201-217`; `seedEntryFilter` `handicap-repository.db.ts:598`). Cross-league history is an existing product feature, not just an accident.

**Counterexample A (against the primary).** Its default is that "new leagues should start with their own completed history" (`:34`). Under that rule, a satellite's first nights have no local frames. Every entrant falls to `'default'`, `default_pool` is null or `'B'`, and `assignPools` (`event-player-service.ts:159-165`) puts the overflow into Pool A in whatever order the rows came back. Random-pairing draws become arbitrary for weeks, in exactly the leagues the proposal exists to serve.

**Counterexample B (live today, stronger than the "mistake" framing).** Signup is open, autoconfirm is on and captcha is off (`architecture.md:237-243`). Anyone can create a league, find player #184 through public search, add them to an event, score zero-point frames through the access code, and pull #184's PFA down in the main league for 18 months. A player can sandbag themselves the same way. Separately, a satellite owner who deletes their league cascades away frames (`schema.ts:310-314`, `:347-351`) and so changes *other* leagues' future draws.

**Fix (day one, proportional).** Add a site-controlled flag, `leagues.counts_for_seeding boolean default false`, backfilled to `true` for existing leagues. Add `e.status = 'completed'` plus that flag to `getPfaScoresBulk`. Because every consumer goes through `computePfaScores`, this is one change. The operator turns the flag on for each approved satellite, so satellites inherit main-league history and new strangers can't write into it.

Defer per-league `default_pool`. It only decides players with zero frames, and it acts as a tie-break (`event-player-service.ts:142-144`), so it is low-stakes.

**What would falsify this:** replay the last N bracket starts with the old and new queries and compare the pool assignments. If any differ for existing leagues, find out why before enabling.

**Needs your judgment, later.** PFA ignores `frame_results.putt_distance_ft` (`schema.ts:336`). Frames shot from 15 ft and 25 ft already average together *within* a handicap league. Whether cross-league scores are fair is a question about distance normalization, not only about which leagues count.

### 5. The player-claim system has no day-one consumer

**Facts.** Nothing in the app reads a player-to-account link. Public profiles and search are free and anonymous (`proxy.ts:77-79`). The primary agrees that a paid pilot can run without claims (`:15`). Even so, it specifies digests, QR challenges, verifier attestation, freeze and reclaim, three separate site permissions, AAL2 and a second reviewer (`:77-106`).

**Counterexample.** With one operator, "require a second reviewer … when available" and "defer contested cases if the sole operator has a conflict" (`:102`) mean the conflicted cases stay pending forever. The operator is plausibly a player in the main league too, which is common in volunteer leagues and inferred here, not verified.

**Fix.** Take claims out of this decision entirely. Keep the primary's correct invariants on file for later: never match by email, keep `public.players` free of identity columns, never transfer league authority through player recovery. Revisit when players ask for accounts.

**What would falsify this:** a real number of player requests for "my history" or self-service corrections during the pilot.

### 6. Account trust is the real day-one security item, and its order matters

**Facts.** Any owner can grant admin to whichever account holds an email string (`league-service.ts:262-284`). Confirmation is off (`architecture.md:238`). The confirm route redirects to an unvalidated `next` (`app/auth/confirm/route.ts:10,21`). Deleting the last owner's auth user cascades their `league_admins` row (`schema.ts:423-427`). Owners cannot be transferred, and `removeLeagueAdmin` only stops self-removal (`league-service.ts:289-297`).

**Counterexample (pre-hijacking).** Someone registers a prospective satellite director's email address first. With autoconfirm, no proof of the mailbox is needed. When the owner types that address into the admin list, the grant goes to the impostor's account. This is real today, independent of billing.

**Order trap (forecast, per the primary's cited Supabase docs).** Turning on confirmation *before* configuring SMTP blocks ordinary signups, because the built-in mailer only delivers to project team addresses. The same limit suggests password recovery may not reach ordinary users today. Confirm that before relying on any recovery story.

**Fix.** Configure SMTP, test it, then enable confirmation and captcha. Restrict `next` to relative paths. Replace `addLeagueAdmin(email)` with an owner-generated, single-use, expiring invite link that a signed-in account consumes. That is smaller than the primary's version and enough at this scale. Handle owner recovery and transfer with a documented SQL runbook, not a UI.

### 7. The billing ledger and its lock semantics are overbuilt for a manual pilot

The primary's own pilot hand-grants coverage to two or three known hosts (`:223`). That does not need the machinery around credits: a permanent per-league entitlement row, a new position in the lock order, one activation per root event, backfilled activations and credit races (`:169-181`). With no credits, nobody can race for the last one.

**Fix.** Add one `league_coverage(league_id, covered_until, source, note)` row written by SQL, checked at event creation as in objection 2, and logged but never blocking during the pilot.

**Keep** the primary's best invariant: no billing lookup anywhere in scoring, progression, reopen or second chance (`:181`).

**What would falsify this:** if hosts actually choose per-night passes over monthly coverage, a small credit ledger earns its place. Build it then.

---

## Testing the strongest rival

The rival is right about three things:
- Keep roles and plans in separate code (`site-admin-player-editing.md:22-29`).
- Use a tiny server-only `site_admins` table, bootstrapped by SQL (`:45-48`).
- Block at creation, never mid-event (`:118`).

It also correctly found the unlocked status read in `addPlayerToEvent`, which I verified.

It fails in these places:
- **Orphan players.** "A player in no league counts as allowed for any league admin" (`:64`). Combined with open league creation (`auth-service.ts:134`), any new account can read and edit email on every abandoned picker record. Picker records can be created without any league link (`player-picker.tsx:82-85`).
- **The email exception** (`:58`). It breaks the documented "never return `players.email`" rule (`architecture.md:78`) for a field that nothing uses.
- **Site admins adding themselves** (`:41`). This contradicts owner-only staff management (`league-service.ts:262-263`).
- **`league_plans … ON DELETE CASCADE`** (`:98`). This deletes payment history when an owner deletes a league.
- **"1 free league per owner"** (`:124`). With autoconfirm and no captcha, accounts are unlimited, so the limit can be bypassed.
- **A 16-player cap.** It turns the 17th walk-up into a sales conversation, as the primary says.
- **Wiring entitlement checks with no limits** (`:116`). This is dead code until someone picks a limit.

## What survives opposition

- **From the primary:** keep guest email optional; harden auth first; use invites instead of email grants; never infer identity from email; keep payment state out of scoring paths; archive instead of cascading delete; treat the satellite-versus-event question as "who operates" (`:17`); write no shared global defaults from new leagues.
- **From the rival:** canonical edits scoped to the player's leagues (minus orphans); block at creation; a minimal `site_admins` table.

## Decisions that need evidence or your judgment

1. Community subsidy or business? This decides whether any billing code is built at all.
2. Should approved satellites share seeding history with the main league? I recommend yes, through the flag.
3. Do directors open registration before event day? Use the query in objection 2 to find out.
4. Should PFA be normalized for distance? That is a fairness question, not something to decide on day one.
5. Do players want accounts? Measure it before building claims.

---

## Smallest alternative rollout

**Phase 0: harden what is already exposed (about a week, solo).**
1. SMTP, then email confirmation and captcha; validate `next` in the confirm route; switch admin grants to single-use invite links.
2. Optional email in the route, service and both forms.
3. Block `deleteLeague` when the league has any completed event, mirroring the existing child-event guard (`event-service.ts:423-441`).
4. Add `counts_for_seeding` and the completed-event filter in `getPfaScoresBulk`, only after the replay comparison shows no unexplained diffs.
5. A `site_admins` table via SQL, plus a canonical name/nickname edit with the scoped rule and an audit row.
6. Move the `addPlayerToEvent` status check under `lockEvent` and the event row lock.

**Phase 1: comped pilot (two or three hosts, about six weeks).** Set up `league_coverage` rows by SQL, a creation-time check that logs only, and `counts_for_seeding = true` for approved satellites. Record support minutes per league, edit requests by type, duplicate players created and any failed or paper nights.

**Phase 2: ask for money outside the app.** After night two, quote a price and collect through an invoice or payment link. Do not change any code.

**Phase 3: automate only what was bought.** Subscriptions if hosts renew monthly, passes if they buy single nights.

### Go / no-go

| Gate | Go if | No-go if |
|---|---|---|
| Phase 0 ships | The replay shows identical pools for existing leagues, or every diff is explained. Signup, recovery and invite work end to end against real inboxes. | Any unexplained pool diff, or recovery email fails to arrive |
| Pilot continues | No pilot night falls back to paper because of the app. Zero entries made by untrusted leagues show up in seeding inputs. | Any night blocked or lost to the app |
| Build billing | At least two hosts pay the quoted price manually for two months, *and* support minutes and fixed costs (hosting tier, backups) are covered on the primary's own sensitivity model | Hosts decline, or expected revenue is below the cost of a commercial hosting tier plus backups |
| Build player claims | A recurring stream of player requests that site-queue edits can't handle | Requests are rare or are just typo fixes |
