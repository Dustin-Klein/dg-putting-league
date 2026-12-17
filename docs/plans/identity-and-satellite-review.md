# What changes after the opposition review

13 December 2026 · Design decision record for `0d56e22` · [Original proposal](identity-and-satellite-billing.md) · [Claude's full opposition memo](reviews/claude-opus-5-5-opposition.md)

**Proceed with an invited pilot. Defer automated billing and player claims.** I originally put too much work between the first interested host and their first night. I would now protect account and competition integrity first, support a few known directors manually, and use repeat purchases to decide which billing features to build.

Claude Code ran the independent review with `--model claude-opus-5-5 --effort high`. Its usage report lists only that model. It read both proposals and a restricted copy of the relevant source. The linked memo preserves its original text. This assessment checks its claims, including the places where I disagree. Neither proposal was overwritten.

## Decisions

| Opposition | Decision | Consequence for the first release |
| --- | --- | --- |
| 1. Charging may cost more than it earns | **Accept the risk.** The repository cannot establish demand or incremental operating costs. | Offer two comped nights with the price disclosed in advance. Test actual paid continuation before automating it. |
| 2. Refusing registration can ruin a night | **Accept.** An arbitrary 14-day creation horizon would also disrupt advance scheduling. | Allow early registration. Check and resolve coverage in advance. No automated refusal in the pilot. |
| 3. Local spelling changes leave public search wrong | **Accept the diagnosis. Reject the proposed permission.** | Give site support one audited canonical correction tool. Let a director submit a proposed fix from check-in. Defer permanent local aliases. |
| 4. Isolated satellite draws can be arbitrary | **Accept. Reject the blanket completed-event filter.** | Let approved satellites opt into a reviewed source of history. Preserve legitimate live parent scores and imported history. |
| 5. A claim system is premature | **Accept for the pilot.** | Keep guest play, public profiles and existing numbers. Save the account-link design until a specific personal feature needs it. |
| 6. Existing account trust comes first | **Accept with a stronger invitation rule.** | Verify the intended recipient. An invitation forwarded to someone else must not grant them access. |
| 7. Credits and new locks are premature | **Accept while access is manual.** | Record the agreed dates, payer, amount, receipts and exceptions. Add transactional consumption before selling finite self-service passes. |

## The decisions most likely to cause lasting damage

### 1. A typo needs a real correction, and a player needs protection from a mistaken entry

[Name search](../../lib/repositories/player-repository.db.ts) uses the canonical full name. Claude is right that fixing only a local label leaves the next volunteer searching for the corrected spelling at risk of creating a duplicate. My first proposal made that too easy.

Claude would let a director edit globally when the player has at least one appearance and the director runs all of the player's leagues. Consider an existing unassigned player #184. The director can add #184 to their own event, thereby satisfying the rule themselves. Even a legitimate sole director might have selected the wrong person. A [zone or entry](../../lib/repositories/handicap-repository.db.ts) says nothing about other apps sharing that identity. The authority to change a person everywhere should never be created by adding them to a roster.

**Pilot workflow.** Confirm spelling before saving a new guest. Make guest contact optional. Save guest and entry together, including late additions, to avoid abandoned global records. For an existing player, show the number and offer **Report typo** or **Wrong player**. Keep play moving by number. Route true typos to site support for a version-checked, audited change. Tell the director when search is fixed. Keep historical team labels as announced and explain that some [results rebuild names](../../lib/services/event-stats/build.ts) while [team names are stored](../../lib/services/team/composition.ts). Handle safety redactions separately. If staff repeatedly need a temporary display at the venue, introduce an event-only label with lookup by both spellings.

For a wrong entry, recheck under the event lock and an event row lock that conflicts with [qualification writes](../../lib/repositories/qualification-repository.db.ts). Before play, correct the entry, zone, and payment attribution together. After dependent play exists, require review. Never resolve a wrong participant by renaming the selected person. Track the first 20 cases by type and time to resolution.

### 2. Separate permission to use history from permission to contribute history

I ran [the actual pool assignment function](../../lib/services/event-player/event-player-service.ts) on all 24 input orders for four unscored players with default B. **All six possible Pool A pairs occurred.** The [roster query](../../lib/repositories/event-repository.db.ts) has no explicit ordering. That confirms the cold-start problem in random doubles without qualification or meaningful defaults. It does not establish how often a real director would accept those assignments. Qualification, manual pool corrections and other formats change the outcome.

Claude's proposed `counts_for_seeding AND completed` rule has three problems.

* [Second chances](../../lib/services/event/second-chance.ts) deliberately include the main event's frames while it can still be running. In a synthetic singles example, A has 6 points in 2 previous frames and B has 5 in 2. One zero from A in the live parent puts B first, 2.5 to 2.0. Omitting it puts A first, 3.0 to 2.5. I confirmed both orders using [the seeding functions](../../lib/services/team/composition.ts). The same people and frame history could produce different seeds solely because the director clicked **Complete** on the parent.
* [The existing PFA integration test](../../integration/event-player.db.int.test.ts) explicitly expects a hand-entered frame in a `created` event to count. A blanket filter excludes that fixture. Inventory real imports and preserve their reviewed provenance before changing the rule.
* A global boolean either spreads every approved satellite's scores everywhere or excludes an unapproved league's own records even from its own draw. Blanket approval of all existing leagues assumes they were vetted. Open signup gives no such guarantee.

**Pilot policy.** Default to a league's own eligible history. For a known satellite with comparable rules, explicitly allow it to use the home league's eligible records. The reverse direction requires a separate decision. Leave unrelated leagues out. Preserve the live parent exception and reviewed imports. If formats or distances differ materially, use qualification or director-reviewed pools for the first draw. Keep a local starting pool for unscored players where needed. Billing confers no seeding trust.

Pass the destination event and league through the shared PFA function. Check preview, start, second chance, substitutions and bye fills. Compare suggested pools **and seeds** on the same inputs, including ties and manual choices. Replaying today's mutable rows cannot reconstruct every past draw. Run side-by-side comparisons on new previews before switching, and never rewrite past brackets.

### 3. Verify staff and protect the record before inviting another venue

The [documented production settings](../architecture.md#backups) are a snapshot. Confirm live settings first. [Supabase implicitly confirms addresses](https://supabase.com/docs/guides/auth/general-configuration) under the recorded configuration and [its default mailer restricts delivery](https://supabase.com/docs/guides/auth/auth-smtp). Test external delivery and recovery before enabling confirmation. Require fresh proof for older staff accounts. Replace [immediate email grants](../../lib/services/league/league-service.ts) with acceptance bound to the verified invited address, role and league. Recheck the inviter, consume once and allow revocation. Restrict [the callback](../../app/auth/confirm/route.ts) to known internal destinations.

Start with one explicitly provisioned site operator, MFA and logged actions. Keep identity corrections, staff recovery and complimentary access distinct. Never grant automatic private league access. A documented recovery process for the sole owner is sufficient at first. Include an independent fallback for a disputed case involving the operator. A future player claim must leave staff and billing access unchanged.

Protect active play as well as completed history. [League deletion](../../lib/repositories/league-repository.db.ts) can cascade past [event deletion safeguards](../../lib/services/event/event-service.ts). A completed-only guard still leaves the first live night exposed. Allow routine deletion only for empty drafts. Archive or require a reviewed cancellation when there are payments, scores, active registration, handicap evidence or billing obligations. Verify a restore and document how much play could be lost between nightly dumps.

## What to sell, and when to check it

**Pilot with two or three invited hosts.** Offer two full nights without a card. Quote $19 per month or $7 for an occasional night up front. Ask for a real purchase after the second night. Record the choice, why they declined if applicable, support time and whether they return. If the aim is community growth, measure returning venues and participation and agree on the subsidy. If the aim is a business, require evidence of repeat purchases and a sustainable margin. Absence of customer interviews in a source tree is weak evidence either way.

During the pilot, confirm dates and payment manually before the event, leave the app usable and resolve exceptions afterward. Keep written records from the first payment. A hosted invoice still requires suitable hosting, processor approval, refund terms and a clear description of the service. [Vercel limits Hobby to personal or noncommercial use](https://vercel.com/legal/terms). [Stripe lists restrictions involving prize competitions](https://stripe.com/legal/restricted-businesses). Verify eligibility for the actual model even if all entry fees and payouts stay with the director.

**If automation earns its keep, separate scheduling, confirmation and usage.**

1. Keep drafts schedulable months ahead. Show coverage for the planned date. Let directors confirm early and reserve an eligible pass or covered date. Record the event, date and entitlement so a later failed renewal cannot invalidate a confirmed night. Make changes and cancellations release or move a reservation exactly once.
2. Offer early check-in. Honor the reservation when opening registration and record consumption atomically on the first `created → pre-bracket` transition. Direct same-day starts can confirm and open together. Show a clear warning about uncovered dates before the director commits to the venue. Avoid promising automatic access to unconfirmed, unpaid events.
3. Never recheck payment during play, late additions, scoring, reopening or completion. Include a linked second chance on the same scheduled night, even if play crosses midnight. A separately scheduled later date needs its own coverage unless explicitly rescheduled as a continuation. The [route accepts another date](../../app/api/event/[eventId]/second-chance/route.ts) and [the calendar tests](../../lib/utils/__tests__/league-nights.test.ts) treat that as another night. Determine billing from persisted event relationships and dates, independent of what a viewer can see.

This changes my earlier recommendation. Opening registration is a useful point to record usage. It is a poor place to discover for the first time that the venue is uncovered. Claude's creation-only check also fails when someone drafts the whole season during a paid month.

### The economics that change the recommendation

An illustrative US subscription at [Stripe's listed 2.9% plus $0.30 and 0.7% subscription fees](https://stripe.com/pricing) leaves roughly $18.02 from $19. At 15 minutes per active league monthly valued at $30/hour, each contributes about $10.52 toward fixed costs. [Vercel Pro](https://vercel.com/pricing) at $20 and [Supabase Pro](https://supabase.com/pricing) from $25 give a **scenario** of $45/month. Neither upgrade is assumed to be an actual incremental bill. The project already documents independent nightly dumps.

| Scenario | Result before tax, refunds, extra usage and development |
| --- | --- |
| Three monthly leagues at $19, with those fees, support and fixed costs | About **$13.45 loss per active month** |
| Three monthly leagues at $29, same assumptions | About **$15.47 surplus per active month**, if demand holds |
| $19 plan, $45 monthly fixed costs, all year | **5** continuously active leagues to break even |
| $19 plan, same fixed costs all year, each league paying only three months | **18** such leagues to break even, assuming no off-season support |

Two hosts paying twice are a useful demand signal. They would not cover the modeled overhead. Use actual incremental costs, season length and support time before committing to integrations. If occasional hosts dominate, test passes. Defer per-player metering until hosts prefer a defined billable unit and can reconcile sample statements.

## Release decisions

* **Before independent operation**, verify staff recovery with a real external inbox, exercise the last-owner and live-deletion guards, and confirm an unrelated league cannot affect a trusted draw. Compare live and imported seeding cases. Keep access-code play free.
* **Before billing automation**, prove repeat demand and establish whether the real margin funds support or the community subsidy is deliberate. Rehearse failed renewals, concurrent reservations, retries, reschedules and a full night without a payment provider.
* **Before player claims**, identify a repeated personal need beyond public statistics. If the request is simply “find my results faster,” test a saved public player link first. Require separate identity proof and recovery before unlocking personal edits.

**Verification scope.** Seven existing backend Jest suites passed, 164 tests total, using the parent checkout's installed dependencies. The two synthetic examples used the worktree's pool and team functions. I inspected the database fixture and migration behavior. The local Supabase database was unavailable, so I did not run integration tests or replay production data. Live account settings, actual costs, host demand and organizer behavior remain unverified. No proposed features have been implemented.
