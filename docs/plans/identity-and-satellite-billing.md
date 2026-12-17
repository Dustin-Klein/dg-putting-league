# Player identity, site administration and paid satellite leagues

Decision proposal · 13 December 2026 · Reviewed against worktree `0d56e22`. Prices in USD are experiments. No production settings, player records or payments were changed.

[Permissions](#who-can-change-what) · [Player claims](#linking-a-player-to-an-account) · [Research](#what-comparable-products-tell-us) · [Pricing](#what-to-charge-and-when) · [Billing design](#how-paid-access-works) · [Claude comparison](#comparison-with-claudes-draft) · [Rollout](#rollout-and-verification)

## What I would ship

**Let the league run the night, the player control their profile, and the site resolve disputes. Charge the organizer for running a league.** Someone who walks in with three putters should still be able to play and score without signing up, providing an email or buying anything from the platform.

1. Give directors **Edit in this league** and **Report a player issue**. A spelling fix should be immediate at the venue. A director should never be able to change someone else's login, read their stored email or rewrite their identity everywhere.
2. Give site operators explicit tools for identity cases and sponsorship, with MFA and an audit trail for sensitive actions. They get no automatic rights to run events.
3. Let a player optionally claim an existing player number. Preserve the player ID, history and public URL. Signing up alone creates no player, staff role or subscription.
4. Pilot **two full live nights free, no card**, then test **$19 per league per month** for weekly play. Offer **$7 for one main night** manually to occasional hosts. Keep planning, public results, player accounts and access-code scoring free. Existing leagues continue under explicit complimentary coverage.
5. Start by granting access manually to a few known hosts. Automate checkout after someone actually wants to pay. A paid pilot can run before self-service player claims exist.

The important distinction for satellites is **who can operate the events**. If the same crew runs two venues and wants shared handicaps, use two events in one league. If each venue has its own director who should see only its own operations, create two leagues. A sponsor can cover both without getting either roster's private information. A shared season leaderboard can later combine agreed results without combining admin rights.

## Where the existing design matters

| Evidence in this checkout | Consequence |
| --- | --- |
| [Authorization](../../lib/services/auth/auth-service.ts) and [league creation](../../lib/services/league/league-service.ts) let any signed-in account create a league and become its owner. Any league admin can create a player. | Owning a league is easy to obtain. It proves no relationship to any particular person. Paying $19 would prove little more. |
| [The schema](../../lib/db/schema.ts) has a global `public.players`, unique player number, nullable non-unique email, no login link and one entry per event/player pair. [Search](../../lib/repositories/player-repository.db.ts) exposes name, ID and number. | All three search fields are identifiers. None is a secret. Claiming must leave all existing foreign keys intact. |
| [Create player](../../app/api/players/route.ts) and the [player service](../../lib/services/player/player-service.ts) require email. [Check-in](../../app/admin/event/[eventId]/components/player-management.tsx) creates a player and then adds them in another request. [The reusable picker](../../components/player-picker.tsx) can create before the caller saves. | A failed add or abandoned picker can leave a globally searchable player with no league. This is a real problem for a rule granting all admins access to unassigned players. |
| [The roster query](../../lib/repositories/handicap-repository.db.ts) treats a zone period **or** an event entry as membership. [Creating an event](../../lib/services/event/event-service.ts) can copy an entire roster before play. | Membership supports local operations. It is weak evidence that anyone attended, consented, or entrusted their contact details to that director. |
| [Player profiles](../../lib/services/player-statistics/player-statistics-service.ts) are already public subject to event visibility. [Login](../../components/login-form.tsx) sends everyone to admin leagues. | Give players a reason to sign in, such as a saved home page, correction requests and preferred display name. Keep current public viewing free. |
| [The recorded auth configuration](../architecture.md#backups) says public signup, email confirmation off and no custom SMTP. [Admin assignment](../../lib/services/league/league-service.ts) directly grants by matching account email. | Verify deployed settings before rollout. The written snapshot is not a live inspection. Existing accounts and the invitation path need attention before increasing privileges. |

### A separate risk to competition integrity

[PFA](../../lib/services/event-player/event-player-service.ts) uses an 18-month lookback. [The SQL](../../lib/repositories/event-player-repository.db.ts) aggregates by player and recording time across leagues, without a completed-event filter. `putting_league.player_profiles.default_pool` is keyed only by player. It is shared across this entire app, despite the schema name. A satellite could add an established player by mistake and its results could affect another league's next draw. A practice event with real IDs can do the same.

Before opening self-service hosting, **isolate the inputs to competition**. New leagues should start with their own completed history for PFA and an explicit league default pool. Keep qualification scoring unchanged. Allow an explicitly trusted set of leagues to share history if desired. Inventory existing cross-season use, compare proposed draws with current ones, and preserve approved historical sources for existing leagues before switching. Never recompute old draws. Apply the same rule in preview, bracket start, [bye fills](../../lib/services/bracket/fill-bye.ts), [substitutions](../../lib/services/team/substitution.ts) and [second chances](../../lib/services/event/second-chance.ts). Review the separate [zone seeding source picker](../../lib/services/handicap/zone-service.ts) with the same directors.

Public career statistics can still span leagues. Show the source league and provide a way to report an incorrect appearance. For open hosting, keep untrusted events out of official cross-league totals pending approval. A league's payment status must never determine which results are credible.

## Who can change what

An account can hold several of these relationships at the same time. Check each action against its target. No global role ladder is needed.

Keep five separate identifiers. The login is `auth.users.id`. The person is `public.players.id`, with `player_number` as the public handle. Staff authority comes from the pair `(league_id, user_id)`. A particular appearance is `event_players.id`. A payer has a separate billing account ID. None of these relationships should be inferred from an email address.

| Actor | Allowed | Out of scope |
| --- | --- | --- |
| Visitor or scorer with a valid code | Public views, plus the existing scoring operations for that event and phase with the code | Identity proof, roster administration, billing |
| Signed-in account without a player | Manage its own credentials through Supabase, request a claim, accept a staff invite, draft a league | Automatic ownership of a player or access to any private event |
| Linked player | Set own nickname or preferred public display, request a canonical correction, report a wrong result or association | Changing scores, pool, handicap, staff, fees or someone else's account. No new visibility into private events or organizer notes |
| League admin | Check in guests, choose the right player, correct the local label, manage local default pool, zone, entries, payments and play under existing rules | Global edits, login or contact lookup, approving a global claim alone, incurring a new charge |
| League owner | Same operations, plus invite and revoke staff, accept coverage, transfer ownership, archive the league | Automatic rights to a sponsor's card, other leagues or shared player identity |
| Billing manager | Purchase, cancel renewal and see receipts for their own billing account. See covered league names and usage summaries | Player data, event access codes, admin grants or scoring |
| Site operator with identity permission | Review and correct canonical records, approve or freeze claims, investigate duplicates with a reason | Editing login credentials, bulk email access, changing match results or granting themselves a league |
| Site operator with billing permission | Issue a time-limited comp, extend a trial, reconcile or approve a credit with a reason | Identity decisions, reading card data, editing the provider's payment history |
| Site operator with security permission | Manage site grants and documented orphaned-league recovery | Routine private league access or user impersonation |

One operator can hold all three site permissions initially. Keep actions separate in code so the first support volunteer never needs control of payouts, billing or staff. If a one-night volunteer needs more than an access code, add an event-scoped assignment with an expiry. Every row of `league_admins` currently confers league-wide power in service and SQL checks. Adding a restricted role to that table alone would grant too much.

An owner already sees the login addresses of their own staff through the owner-only admin list. Keep that purpose separate from guest contact data. Site support can initiate recovery to the account's verified channel without seeing a password, choosing a replacement address or signing in as that person.

### A practical editing flow

* **“Micheal” should be “Michael.”** Show the player number, current global name and proposed local label side by side. Save a league-specific override for a person already on that roster. Offer a separate global correction request with a reason. For claimed records, ask the linked person to confirm ordinary canonical changes. For unclaimed records, support checks the original source and evidence. Recheck claim status and version on save. A player or staff member can flag an abusive label. Clearing the override restores the shared display.
* **“Wrong Michael.”** Before any play, replace the entry through a scoped, locked correction that checks duplicates and refreshes the correct player's zone and pool. Confirm what happens to the collected fee. Once frames, teams or dependent records exist, stop and escalate. A name edit, a substitute, a wrong entrant and a duplicate person are four different operations.
* **“My login email changed.”** Use the account holder's reauthenticated Supabase flow. Never sync that into `players.email` or find a different player by the new email. Stop collecting mandatory guest email in both forms, route and service. Allow null and shared contact addresses. Treat old values as unverified and review retention. If leagues need communications later, collect a purpose-specific, revocable opt-in separately.
* **“Which name does the bracket show?”** Resolve local override, then player preference, then canonical public label. Snapshot the competition label per entry at bracket start, or on late entry, and use it for member names and generated team and participant labels. Before the bracket, refresh local screens immediately. After the draw, keep the announced labels stable and apply ordinary edits next night. Reopening must preserve existing labels for retained entries. Backfill legacy displays conservatively. Handle safety redactions across stored labels, cached views and exports as a separate operation.

Use `putting_league.league_player_settings(league_id, player_id, display_name, default_pool, version)` with a unique pair. Migrate approved existing defaults for existing rosters, retain the current fallback during comparison and avoid writing new global defaults. Keep admin controls separate from the public profile and remove any misleading global pool badge once defaults vary by league.

The existing [column grants](../../supabase/migrations/202610210000000_putting_league_schema.sql) allow direct reads of names and nicknames. A preference alone cannot hide a name. Treat public labels as public at check-in, allow a chosen alias, and avoid collecting a legal name or date of birth without a purpose. Before promising privacy, change direct grants and RLS, search, profile URLs, team strings, event results, Realtime payloads and caches together. Offer a non-identifying display for young players and defer guardian-managed accounts until there is a separate verified delegation and removal process.

## Linking a player to an account

**Example.** Alex has played 22 nights as #184 and never signed in. Alex signs up, verifies the mailbox and chooses **Find my player number**. The app shows the same public results everyone can see. Alex chooses #184, confirms the request in person and gets a review receipt. After approval, **My play** points to the existing 22 nights. Joining a second league uses #184 again. Becoming a director later adds **Manage leagues**. Losing that job leaves the player link intact.

An organizer who never plays skips the claim. Someone new can sign up before playing and wait for first check-in. Offer a separate **Run a league** action. Remember the last appropriate landing page for people who do both. Never silently match on name, email, player number, an event access code, knowing results, or possession of a paid subscription.

### Establish account trust first

1. Check real production and preview settings. Configure a delivery service, test signup, recovery and email changes end to end, then enable confirmation. [Supabase's default SMTP](https://supabase.com/docs/guides/auth/auth-smtp) restricts delivery to project team addresses. [Disabling confirmation](https://supabase.com/docs/guides/auth/general-configuration) implicitly confirms accounts in the database. A historical confirmation timestamp alone cannot prove mailbox control.
2. Require fresh proof for legacy users before new sensitive grants. Bind the proof to the account and current address, invalidate it on address change. Review existing owners and site candidates directly. For an unexpected pre-existing login, recover through a trusted channel, replace credentials, check attached factors and revoke prior sessions before granting power. A verification click on its own can leave a previous controller signed in. See [USENIX research on account pre-hijacking](https://www.usenix.org/conference/usenixsecurity22/presentation/sudhodanan).
3. Replace immediate `addLeagueAdmin(email)` with an expiring, revocable invitation. Return the same response for unknown and known recipients. Require verified control of the invited address and explicit acceptance by the signed-in recipient. Bind league and proposed role server-side, recheck the inviter's authority, and consume once in the grant transaction. An invitation never grants a player claim. Do the same for billing access. Restrict [the confirmation redirect](../../app/auth/confirm/route.ts) to known local destinations and set [exact production callback URLs](https://supabase.com/docs/guides/auth/redirect-urls).

### Prove the association separately

* **Pilot with people you know.** The signed-in player requests one ID. A site identity reviewer verifies them in person or through an established organizer who independently knows the player from earlier participation. For a new guest, the reviewer can witness creation and confirmation together. Record the method and reviewer. If evidence is weak, leave the request pending and let them keep playing. No directory of claimant accounts or hints about other people's inboxes.
* **At more venues.** Give specifically vetted verifiers a narrow ability to attest to prior participants in their own league, with a record of who originally established the association. At check-in the player shows a short-lived QR challenge from their signed-in device. The verifier matches the person, number and prior association, and the player confirms the exact profile. A new owner cannot manufacture authority by copying a roster, adding a zone or paying. Keep disputed, cross-league, legacy and self-attested cases in site review. An independently verified contact previously bound to that player by a trusted process could later support remote claims.
* **Implementation.** Store the digest of a cryptographically random, single-use challenge bound to purpose, requesting account, target and expiry, for example ten minutes. Require an authenticated POST to confirm. Never consume on a link preview. Expire replaced challenges, limit attempts per account, target and IP, and avoid token or contact data in URLs and logs. Apply [OWASP's token safeguards](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) and [reauthentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html). Keep review cases separate from short-lived challenges.
* **Concurrency.** In one service transaction lock the case and player in a consistent order, verify authority, proof, expiry and current state again, consume the challenge if applicable, insert the link, close competing requests, audit and queue notification. Enforce one live link per player and per account with database uniqueness. A losing concurrent request gets a generic conflict. A retry of the successful request returns its prior result. A pending request alone cannot reserve a person indefinitely.
* **Recovery.** Prefer recovering the existing login. A challenge to an existing link opens a private case. Only an authorized reviewer can freeze edits after triage. Keep the frozen link reserved, notify trusted channels, require independent proof and record any revocation and reassignment. Never allow immediate self-unlink followed by unrestricted reclaim. Keep old and new account grants separate. Never transfer league or billing authority through player recovery.

**Duplicates are another workflow.** No automatic merges in v1. A family can share a contact address. Two people with the same name may even play the same night. Link one verified record, keep others intact and collect a review case. A future merge needs a dry run over every referencing app, same-event collisions, overlapping zone periods, evaluations, substitutions and two claimed IDs. Block unresolved collisions and live play. Plan a reversible mapping, old-number lookup, audit and reconciliation of career totals before moving any history. Do not sum colliding scores or renumber players. Keep guardianship separate from the one-to-one self link.

### Site operations and storage

| Proposed record | Boundary and invariants |
| --- | --- |
| `app_private.player_account_links` and `player_claims` | Cross-app association between `auth.users.id` and `public.players.id`. Partial unique indexes for each side while active or frozen. Keep claim state, evidence category and timestamps private. No new identity column on the public player. |
| `putting_league.site_grants` | App-scoped permissions keyed by auth UUID and capability, with issuer, expiry and revocation. If other apps use the same players, explicitly designate the shared identity steward. No implicit authority over another app. |
| `putting_league.staff_invites` and `league_player_settings` | Server-only invitation state and local settings. Authorize a particular league and check the target belongs to its roster in the write. Use expected version for concurrent edits, return conflict and show the newer value. |
| Private audit records | Actor, permission used, action, target, scope, reason, time, request ID, outcome and safe field changes. Write successes atomically, track denials separately, deny application update/delete of the audit. Keep sensitive evidence out of logs. Define retention, restricted access and redaction before collecting it. |

Bootstrap the first verified, MFA-enrolled operator by exact UUID through a documented privileged provisioning step, separate from the schema migration. No first-signup rule or hardcoded personal address. Start with controlled provisioning, keep an independent recovery path, and protect the last security operator. Require a second reviewer for self-interested decisions and high-impact transfers when available. Defer contested cases if the sole operator has a conflict.

Implement `authorizeSitePermission`, `authorizeLinkedPlayer` and `authorizeBillingManager` alongside the existing auth helpers. Check current grants server-side on every sensitive request, recheck under lock on writes and require verified [AAL2](https://supabase.com/docs/guides/auth/auth-mfa) for site actions plus recent step-up for grants and recovery. Allow immediate revocation, including [session validation](https://supabase.com/docs/guides/auth/sessions) for sensitive operations. [User metadata is user-editable](https://supabase.com/docs/guides/database/postgres/row-level-security). Never trust it for roles. Site support needing private event access must be invited by the owner or use a separately authorized, expiring, logged support grant. No self-add shortcut.

Enforce at most one league owner with a partial unique index after inspecting existing rows. Require an accepted transfer and atomically demote/promote under a league lock. Protect the last owner on removal **and auth deletion**. The current auth foreign key cascades, so add a database guard such as a restrictive owner reference or replace the cascade with restrict and an explicit offboarding workflow. Transfer billing responsibility separately. Account closure revokes links and grants, preserves competition records subject to the privacy policy, and leaves a review hold on relinking. Archive leagues with historical play or billing records instead of cascading deletion.

## What comparable products tell us

Public product pages and league listings checked 13 December 2026. These give design examples and price anchors. They do not establish what this app's customers would pay.

| Example | Applicable lesson |
| --- | --- |
| [PlayHQ participant administration](https://support.playhq.com/hc/en-us/articles/23942881858588-Viewing-participant-profiles-and-registration-details) and [claiming](https://support.playhq.com/hc/en-us/articles/23973558985628-Registration-Claiming-Profiles) | Separates organizer-editable registration fields from personal details and offers verification and support for claims. Borrow the separation. Its matching and merge shortcuts depend on evidence we do not collect or trust. |
| [dgputt, US App Store](https://apps.apple.com/us/app/dgputt-disc-golf-putting/id1536711552) | Putting events require Pro to create and are free to join. Listed full access is $2.49 monthly or $20.99 annually. A real low-cost alternative. Show directors how much time lane management, double elimination, late entries and handicaps save. A leaderboard alone is a weak reason to pay $19. |
| [UDisc weekly leagues](https://help.udisc.com/en/articles/13605808-running-your-weekly-league-ongoing-operations) and [eligibility](https://help.udisc.com/en/articles/13465380-how-to-apply-for-a-udisc-league) | Weekly league operation is free to both sides. Its league guidance explicitly excludes putting leagues. Expect a strong free reference price, with room for specialist tools. |
| [Disc Golf Scene fees](https://www.discgolfscene.com/help/category/11/payments-and-fees) | Free tournament tools, $1.84 per paid online registrant per transaction plus processing. A charge attached to online registration buys different value from a charge on each walk-up. |
| [Leaguer pricing](https://leaguer.golf/pricing) | In traditional golf, a 24-player starter tier, $32/month Pro price per league and 30-day no-card trial illustrate a league plan and seasonality. An adjacent comparison only. |
| [Phase Three](https://www.phasethreebrewing.com/event-calendar/2026/11/12/indoordiscgolfputtingleague) and [WEEZY Wednesdays](https://www.discgolfscene.com/league/16154/weezy-wednesdays-putting-league) | Both advertise $10 putting nights. WEEZY describes random partners, double elimination and the whole entry going to payouts. A dollar per entry either raises the price, takes 10% of the pot, or requires a sponsor. |

## What to charge and when

**Do we need a free version?** Keep participation and history free. A permanent free live organizer tier is optional. For a handful of satellites, two real main nights with all features let a host learn once and repeat once. A 30-day clock can disappear during venue setup or weather cancellations. A 16-player limit can turn the 17th walk-up into a sales conversation. Avoid both during the pilot.

| Offer | Proposed experience |
| --- | --- |
| Free planning | A verified user can set up a draft. Limit draft abuse and isolate practice to synthetic players and separate data. No real check-in, global player creation or scoring side effects from a demo. |
| Trial | Site-issued once per approved host for one designated league. Two main-night credits, no card, no automatic conversion. Explain consumption on the start button. Warn after the first night. Staff changes and recreating a league do not reset the grant. |
| Weekly | Test $19 per league per billing month for all staff and nights. Month-to-month, explicit renewal terms, cancellation through the paid-through date, no off-season restart fee. Keep existing handicaps and stats accessible. |
| Occasional | Test a $7 main-night pass by request. Include its second chance. Offer the monthly plan before buying a third pass in a month. Do not enroll anyone automatically. |
| House league or sponsored satellite | Record payer, league, coverage dates and reason. Existing leagues get a named legacy grant. A sponsor can fund several independent leagues. Display the coverage to each director without exposing invoices from the others. |

If acquisition stalls after the pilot, compare two free nights against one free main night per month for small community hosts. The latter supports occasional organizers indefinitely and competes with the pass. Test it with a separate cohort. If a strict paid launch is preferred, remove the trial grant and leave the same activation check in place.

### Compare a normal paid month

One entry is one starting place on one main night. The same person playing four nights counts four times. Assume every seat paid $10, no discounts and no trial nights. The **organizer** owes the software fee in every column.

| League schedule | Entries | Entry fees collected | $1 per entry | $7 per night | $19 monthly | Cheaper flat option per entry |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 players once | 8 | $80 | $8 | $7 | $19 | $0.88 |
| 12 players twice | 24 | $240 | $24 | $14 | $19 | $0.58 |
| 24 players weekly, 4 nights | 96 | $960 | $96 | $28 | $19 | $0.20 |
| 48 players weekly, 4 nights | 192 | $1,920 | $192 | $28 | $19 | $0.10 |

At 19 entries the monthly plan ties the dollar model. From three nights it beats passes. For six friends playing once, $1 each beats both. For a sponsor covering three 24-player weekly satellites, monthly costs **$57 versus $288** per four-night month. At 24 players over 12 nights in three paid billing periods, the season costs **$57 versus $288** for one league too. A league active for just three months yields only $57 gross per season on that plan. Budget support accordingly.

**Collection cost matters.** Using [Stripe US standard domestic card pricing](https://stripe.com/pricing) of 2.9% + $0.30 and [pay-as-you-go subscription pricing](https://stripe.com/billing/subscriptions/pricing) of 0.7%, a $19 renewal leaves approximately $18.02. A one-time $7 card payment leaves about $6.50. Twenty-four separate $1 payments lose roughly $7.90 in card fees versus about $1 on one $24 payment. Aggregate any future usage charges to the organizer. These estimates exclude taxes, disputes, refunds, additional products, hosting and support.

As a sensitivity check, $50 of monthly fixed costs would take three $19 leagues to cover before labor. At 15 minutes of support per league per month valued at $30/hour, that becomes five leagues. These are illustrative inputs. Measure time spent setting up and supporting each satellite before deciding the price is sustainable.

### If $1 per player becomes the business model

Use an explicit **$1 per starting place per main night** contract. A per-unique-player-per-season fee is another product entirely. It would make invoices depend on deduplication and account claims. For the 24 regulars above, that could be $24 for the whole season instead of $288.

* For a pilot, show a running estimate and a disclosed cap, for example $15 per night. Require billing-manager agreement to usage billing and a spending ceiling first. Bill monthly in arrears. An ordinary director should know the maximum cost before opening registration.
* Record immutable usage for the confirmed starting lineup at bracket start and newly filled bye positions later. Use a stable billable place ID independent of player IDs and regenerated team IDs. Carry it through substitutions, reopen and redraw. A substitution inherits a place even when the outgoing entry remains with frames. A new late place counts once. Waived entries count if they occupy a place. Exclude copied no-shows, byes, child events and cancelled pre-bracket sessions. Qualification-only play would be free under this specific rule.
* For reopen, reconcile against the prior charged capacity, credit places discarded before play, reuse places on replacement, and review ambiguous cases before invoicing. Preserve previously used places when a redraw deletes frames. Store the calculation, policy version and adjustments separately from mutable event records. No invoice recalculation on name edits, account claims, merges, score resets or deletion.
* Start with a shadow invoice that never charges anyone. Compare with the director's headcount, test two simultaneous adds, and show a line per night with a correction window. [Stripe meter events](https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage-api) are processed asynchronously. Keep a local deduplicated record and reconcile it before collection.

That extra accounting is the strongest engineering argument for a flat pass or subscription. Existing `payment_type`, `counts_toward_payout`, `entry_fee_per_player` and admin fees describe the league's own money. Leave their scoring, payment validation and payout semantics alone.

## How paid access works

There are two checks at the door. **May this account run this event?** Then **does this league have coverage for a new main night?** Always check authorization first. A person who belongs to paid League A cannot start an uncovered event in League B. A site operator covering B cannot run B unless separately authorized.

### Keep the first version small

* **Pilot.** Only two billing concepts are necessary. A league grant records source (legacy, sponsor, trial, pass or manually confirmed paid period), start, end, optional number of starts, issuer, reason and policy version. An immutable activation records the league, root event, grant, actor, time and policy version. Retain stable IDs even after archival. Enforce one activation per root. Manual credits are new, audited records linked to the original. Never reset use by deleting an event.
* **Automated payments.** Add a billing account with authorized managers, a provider customer mapping, subscriptions or orders, and an explicit allocation to each league. Initially create a billing account only on purchase and let the owner manage it by explicit grant. One payer can cover several leagues. A league has one effective recurring payer at a time. Require payer and league-owner acceptance on reassignment. Do not pool trial credits across leagues. Keep receipts, adjustments and provider IDs when staff change.
* **Separate financial facts from access.** Keep provider payment state, manual grants and computed access distinct. Cancellation, refund, comp and trial exhaustion mean different things. Store amounts in minor currency units with currency and versioned price terms. Use a unique provider invoice line or order ID to prevent duplicate grants. A late payment event cannot overwrite a manual extension. Resolve already-activated nights first, then valid unlimited grants before spending trial credits or prepaid passes. Show which grant will be used.

### Enforce at first registration

In [`updateEventSettingsTx`](../../lib/services/event/event-service.ts), the authoritative transition is **`created → pre-bracket`**. That is when check-in opens and qualification can become public. Charging at event creation penalizes advance scheduling. Waiting for bracket generation could strand a room full of players with completed qualifications.

1. Show coverage, price terms, credits left and the next action at scheduling and again before the night. Warn the owner in advance of expiry. A draft is not a paid reservation. Offer the owner a prepaid pass for a specific date if they need a guarantee. Keep the general admin out of checkout unless separately authorized.
2. In the service transaction take sorted event locks and lock the event row for update. Verify current status, league, linkage and actor. For a child, confirm an actual same-league second chance under that parent's activation. Use the existing server-defined relationship, never a date match or caller-supplied flag. A repeated main event with copied players needs its own activation.
3. For a new root, serialize on a permanent per-league entitlement row, then atomically check availability and consume at most one credit. Two different events have different event locks and could otherwise spend the last credit twice. All grant writers use that same row. When limited, update only if a credit remains. Persist activation, status and entry snapshots in one transaction. A failed transition spends nothing. A repeated request may return the recorded outcome or a state conflict, never a second debit.
4. Document the additional lock position after event rows and before any match, lane or handicap work. Billing-only writers never acquire event locks afterward. Keep the league handicap lock last. Avoid outgoing network requests while holding locks. Use database time for expiry. Check both the activation time and scheduled coverage to prevent stockpiling future nights under a short subscription. For the pilot, limit opening to the event's local date with a defined setup window and an explicit venue time zone. Allow audited rescheduling and review stale opens without a mid-event cutoff.
5. A valid activation covers the whole event family through completion, including walk-ups, substitutions, late teams, qualification, [reopening](../../lib/services/event/reopen-registration.ts), redraws, corrections, lane loans and the linked second chance. No subscription lookup in frame submission or event progression. Preserve all normal scoring, payment and status checks. Ordinary staff revocation still takes effect. Investigate abuse separately.

| Situation | What the director sees |
| --- | --- |
| Last trial credit | “Open registration · uses your last free night.” No charge or auto-renewal. |
| No credits, new payment pending or failed | Draft and prior data stay available. New main starts wait for verified coverage. Authorized staff see a machine-readable `coverage_required` error and a message to contact the payer. |
| Failed renewal after prior paid service | Warn immediately. As a pilot policy, allow seven days from the last paid-through time while renewal is unresolved. Retries never restart grace. Afterward only new starts stop. |
| Cancel at period end | Honor the paid period. No extra renewal grace on voluntary cancellation. Allow off-season access to results, export, account management and existing operations. |
| Internet or provider outage | Honor recorded grants and activations without provider calls. A designated operator can issue a logged short extension if the app is reachable. This does not provide offline scoring when the app database is down. |
| Weather, mistaken activation or refund | Before opening, a cancelled draft consumes nothing. After opening, replace an unused night by reviewed credit once. Record refunds and disputes as adjustments, notify the payer, review future coverage and preserve already-started play. |
| Owner leaves or league closes | Show who pays before transfer. Require explicit continuation by the payer or schedule nonrenewal of that allocation. On archive, stop future renewals for the league, reconcile provider confirmation and alert on failure. Preserve other sponsored leagues and prior receipts. |

### Payment integration, after the pilot

**Preflight the business model.** Sell hosted organizer software. Keep entry collection, prize money and disbursement outside the platform. [Stripe's prohibited-business list](https://stripe.com/legal/restricted-businesses) includes specified skill competitions with prizes and certain entry payments. Describe the real product, prize features and money flows to the processor and get confirmation before committing to it. Software-only charges do not guarantee acceptance. Also verify commercial hosting eligibility ([Vercel Hobby terms](https://vercel.com/legal/terms)), cancellation and refund disclosures, tax handling, email delivery, restore drills and who will support event nights. Location and live account terms have not been verified.

* Use hosted Checkout and a [customer portal](https://docs.stripe.com/customer-management) if supported. Resolve account, league, currency and allowed price server-side from the authorized manager. Never accept an arbitrary customer ID, amount or return URL. A portal can expose all subscriptions for that customer, so a sponsored league owner gets only their coverage view. Reserve a unique pending order before redirect and use [provider idempotency keys](https://docs.stripe.com/api/idempotent_requests) for retried writes.
* A success redirect can show **Confirming payment**. Grant access only from server-verified payment state. For subscriptions reconcile the paid invoice, correct customer, price, service period and [subscription status](https://docs.stripe.com/billing/subscriptions/webhooks). For passes require a settled payment for the expected order. Handle delayed success, failure, cancellation, disputes and refunds. Keep all provider secrets server-side.
* [The proxy](../../lib/supabase/proxy.ts) checks **both** [same origin](../../lib/utils/same-origin.ts) and signed-in access. Exempt only the exact `POST /api/billing/webhook` from both browser checks while preserving request IDs. A CSRF exemption alone leaves a login redirect. Verify the [signature over raw bytes](https://docs.stripe.com/webhooks) with the correct environment secret and timestamp tolerance before granting any DB access. Use a dedicated verified webhook authorization path in `lib/services/auth`. No cookie fallback. All other billing routes retain normal CSRF and auth.
* Durably insert the verified event into a private inbox keyed by provider, environment and event ID before acknowledging. Return an error on storage failure. Process with retries and a visible failed queue. [Stripe can deliver duplicates and reorder events](https://docs.stripe.com/webhooks). Deduplicate the business effect as well as delivery, serialize reconciliation per subscription, fetch current state outside DB locks and guard against stale writes. Reconcile on a schedule and after restores. Alert on mismatches, long-pending orders and processing delays. Never rely on work continuing after a serverless response.

## Comparison with Claude's draft

I recorded my initial recommendations before reading the 13 December draft of `docs/plans/site-admin-player-editing.md` in the main checkout. The draft is not tracked in this worktree.

| Claude's proposal | My decision and why |
| --- | --- |
| Separate site and league authority, separate roles and plans, grant existing leagues uninterrupted service | **Keep.** Make the ongoing free coverage explicit so it cannot be mistaken for revenue. Adopt the shared edit dialog idea with a clear local scope. |
| Let a director edit global name, nickname and email when they administer all of the player's leagues, including none | **Reject.** An abandoned picker record is enough to expose contact info to any new owner. Even one legitimate league does not establish consent across future apps. Roster changes would unexpectedly change rights. Limit edits to local data and route global corrections to support. |
| Site users can add themselves to league administration | **Change.** Current staff management is owner-only. Require an owner invitation or separately reviewed recovery. Never grant access by quietly inserting oneself. |
| Make a read exception for email, consider rejecting duplicates, use last write wins | **Reject.** Retain the no-return invariant. Permit shared and absent guest contact, verify accounts independently, version edits and audit from the first release. A claim that races a correction must force review. |
| One `league_plans` row with Stripe fields, cascading on deletion | **Keep league-level access, change storage.** A sponsor may pay for multiple satellites, a comp may overlap a paid period, and an owner can leave. Keep payment records separate and durable. |
| One free league, 30 days of Pro, then limited players and features | **Test later.** Two actual nights are a better initial trial for irregular play. No player cap, surprise at the door or lost handicap continuity. Limit the grant to an approved host. An owner count alone resets too easily. |
| Central checks, no disruption to an ongoing bracket, lock cap checks and exempt the signed webhook from CSRF | **Keep and extend.** Protect registration onward. Lock across events for a finite allowance. Cover copied rosters and late entries if caps ever ship. Handle the login redirect as well as CSRF. |

## Rollout and verification

### In order of risk

1. **Verify the starting data.** Review aggregate counts of orphaned players, missing or repeated contact addresses, potential duplicate names, leagues with zero or multiple owners, current staff, live events and cross-league scoring dependencies. Do this in an authorized environment without exporting email lists. Verify backups, email delivery and owner recovery. Do not infer links or merge from the inventory.
2. **Secure administration.** Add audited site permissions, MFA, verified invitations, safe transfer and offboarding. Start with a small case queue and grant screen. Use an allowlist of fields per action. Keep claim actions on `/api/me/…`, league changes on `/api/league/[leagueId]/…` and support actions on `/api/site/…`. Keep anonymous search and public profiles free of private fields and capability data. Use private, uncached responses for sensitive controls.
3. **Protect guest play.** Add optional email, league-scoped edits and correction reports. Replace standalone global creation for ordinary admins with an authorized event operation. Stage new guest details in the picker until confirmation. Insert player, local settings and entry in one transaction with a unique request key. Cover both regular and late entry paths. In [add and remove](../../lib/services/event-player/event-player-service.ts), move the status check under event and event-row locks. Test racing bracket start. Retire the old unscoped creation route once clients migrate. Compare seeding and generated names against current results before enabling independent hosts.
4. **Pilot two or three satellites.** Invite verified owners, issue manual grants and provide a day-before coverage check. First log what the gate would decide without blocking. Backfill legacy coverage and activations for every already-started root, including completed parents eligible for a later child. Reconcile in-flight starts before enabling enforcement. Disable enforcement independently if a release misclassifies nights. Preserve the ledger and normal authorization throughout.
5. **Run player claims separately.** Start with known participants and human review. Track claim completion, reversals, disputed appearances, duplicate creation and time to correct a name. Expand verifier permissions only after recovery works. A claim outage must never stop check-in.
6. **Automate proven demand.** Ask each host after night two to choose and actually purchase a pass or month at the quoted price. Record the next-night decision, active months, support minutes, unused passes, denied starts, credits and cancellations. If hosts run weekly and renew, automate subscriptions first. If most run isolated events, automate passes first. If pricing is the objection, test the capped shadow invoice before writing a usage engine. Treat this small sample as pilot feedback.

Follow the [project architecture](../architecture.md). Use additive SQL migrations and rollbacks, CI for hosted schema changes, regenerated Drizzle tables and explicit private schema mappings. `app_private` is outside the current [introspection filter](../../drizzle.config.ts). Follow the [private view mapping](../../lib/db/auth-schema.ts) pattern or extend the generator deliberately. Grant only required server privileges, revoke default update/delete on audit records and keep private tables out of client grants and Realtime. No new Supabase service key or business RPC. Parse and rate-limit at the route boundary, derive users from auth, authorize in services, own transactions there and keep queries in executor-based repositories.

### Release tests

| Test | Required result |
| --- | --- |
| Newly created league, orphan player, shared player or self-added zone. Guess an ID, call the API directly and attempt a concurrent edit. | No shared identity or email access. A local override stays in its league. A stale version conflicts. |
| Old unconfirmed mailbox, reused invite, changed email, expired QR, two accounts racing for one player, one account racing for two players, dispute and reclaim | Only a verified, authorized request succeeds once. No leaked account existence, stale grant, role transfer or duplicate active link. |
| Remove an admin mid-session, delete the last owner, transfer a league with a sponsor, expire a support grant | Recheck permissions, prevent orphaning and keep invoices and payment access scoped to the correct payer. |
| Run a real event in A and a practice event in B for the same ID. Compare preview, qualification, PFA, substitutions and handicaps. | No unapproved cross-league effect. Existing scores, player numbers and official results survive. |
| Two directors race for the last pass, reload after a timeout, fail snapshot refresh, reopen and add a second chance after expiry | One activation or full rollback. No extra spend. All authorized play finishes, with no payment network call. |
| Invalid or duplicate webhooks, missing origin, provider outage, reordered renewal and cancellation, interrupted processing, refund, database restore | Only verified webhook requests reach the inbox, other API routes still reject cross-origin writes, eventual coverage matches paid periods, credits and orders exactly once. |

Use service authorization tests, pgTAP checks for direct reads, real concurrent Postgres integration tests and mobile walkthroughs for check-in, claims and trial expiry. Before charging for an event, rehearse one full night with the payment provider unavailable.
