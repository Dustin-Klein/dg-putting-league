# Agent Instructions

## Default workflow for code changes

Follow the user's scope and platform permissions. Use this workflow for code
changes only. Skip it for questions and standalone reviews.

1. **Coordinate.** The lead orchestrates only: it announces assignments, gives each one
   to the matching role below, checks the results against the request and reports progress.
   Roles stay within their assignments and do not delegate further.
2. **Isolate.** Start one fresh branch and worktree from updated `origin/main`. Check
   `git status` and `git log origin/main..HEAD` before editing. Install dependencies there
   with `npm ci`. All roles on the feature share that worktree.
3. **Plan.** Skip this step if the change is clearly one task by the size rules in
   `.claude/agents/planner.md`. Otherwise `planner` writes `docs/plans/<feature>.md` split
   into tasks of that size, and `plan-reviewer` challenges it. Show the user the task list,
   and wait only for open questions that the user must answer. Plans stay local: `docs/plans/`
   is gitignored, so never commit one.
4. **Build each task.** `dev` implements it, `tester` verifies it in the running app and
   `code-reviewer` reviews its diff. Send confirmed findings back to `dev`, then repeat the
   affected checks and the review of the fix. When commits are authorized, the lead commits
   each finished task locally before starting one that shares its files. Tasks with no
   shared files or dependencies may run at the same time.
5. **Check the whole.** When there was more than one task, `tester` exercises the complete
   flow and `code-reviewer` reviews the combined diff, focusing on how the tasks interact.
6. **Deliver.** When authorized, `shipper` opens the PR with one commit per task and follows
   CI. Report pending approval gates such as **Migrate preview DB** without waiting
   indefinitely. Disclose any steps that could not run.

## Agent roles

| Role | Job | Writes |
|---|---|---|
| `planner` | Split a feature into tasks a person can review in one sitting | `docs/plans/` (gitignored) |
| `plan-reviewer` | Challenge the plan before any code is written | nothing |
| `dev` | Implement one task with its tests, fix confirmed findings | assigned files |
| `tester` | Run checks, exercise the app, capture screenshots | nothing in the repo |
| `code-reviewer` | Review a diff against its task and the guidance below | nothing |
| `shipper` | Commits, PR, visual baselines, CI | git and the PR |

- `.claude/agents/<role>.md` holds each role's instructions. `.codex/agents/<role>.toml`
  points Codex at the same file. Put lasting lessons about a role there, not in prompts.
- Keep assignments short, since the role already knows its job: the worktree, the plan and
  task number (or the request), the files it owns, the base to diff against, and anything
  unusual. Start reviewers fresh, without the author's reasoning.
- **Reviews use a different model from the author when usage allows.** Claude's work goes to
  Codex and Codex's to Claude; for mixed work, use the model that wrote less of it. This
  covers plans and code. If that model is unavailable or near its limit, use a fresh
  reviewer on the author's model, and say so in the report and the PR.
- Otherwise prefer Claude for UI and split the remaining work about evenly. Use Claude
  Opus 5.5 or Codex Astra at medium effort when available.
- To run a role on the other model, write the assignment to a file outside the repository
  and run `tools/agent.sh <claude|codex> <role> <file>`. Exit code 75 means Codex is near
  its usage limit. Roles on the lead's own model run as native subagents.

## Commit messages and PR titles

Every merge to `main` goes to production, and commit prefixes decide the release version.
Start each commit subject with a type and an optional scope: `fix(lanes): Release the lane on undo`.

| Type | Releases |
|---|---|
| `feat` | minor |
| `fix`, `perf` | patch |
| `docs`, `style`, `refactor`, `test`, `build`, `ci`, `chore` | nothing |

- Git's default `Revert "..."` message is accepted and releases a patch.
- The PR title follows the same rule and uses the highest-impact type among its commits, because
  a squash merge can use it as the commit message.
- Mark a breaking change (`feat!:` or a `BREAKING CHANGE:` footer) only when the user asks for it:
  it publishes 1.0.0.
- The **Commit Messages** check enforces the prefixes on PRs (`tools/release/commitlint.config.mjs`).

## Project context

DG Putting League is a Next.js (App Router) + Supabase (Postgres, Auth) app for
running disc golf putting leagues: events, qualification rounds, pool/team
assignment, live scoring, and double-elimination brackets (`brackets-manager`).

- Layering is strict and flows downward only: `app/api/*/route.ts` → `lib/services/*`
  → `lib/repositories/*.db.ts` → Postgres (Drizzle). Supabase is used only for Auth and Realtime.
  See `docs/architecture.md`.
- Routes parse input (zod), authenticate, call one service entry point, and return
  errors via `handleError` (`lib/errors`). Business logic does not belong in routes;
  queries do not belong in services.
- Trust model: browser/client roles (`anon`, `authenticated`) can only SELECT via RLS.
  All server reads and writes use the Drizzle `Db` (`lib/db/`, direct Postgres connection as role
  `app_server`, which bypasses RLS) obtained via authorization functions in
  `lib/services/auth/auth-service.ts` (`authorize*`, `authorizeEventView`, `authorizePublicRead`) or
  `requireEventAdmin`. Every service read needs an explicit authorization or visibility check
  (`lib/services/auth/visibility.ts`), and services must verify that all entity IDs belong to the
  authorized event before writing.
- Services own transactions (`withTransaction`); repositories never open transactions. Repositories
  using Drizzle use `.db.ts` suffix and take `ex: Executor` (`Db | Tx`) as their first parameter.
- Lock order (prevents deadlocks): event advisory lock (`lockEvent`) → event row (`FOR SHARE`, or
  `FOR UPDATE` when changing it) → match rows (`lockMatch`, ascending id) → lane rows (ascending id)
  → league handicap lock (`lockLeagueHandicap`) → league owner lock (`lockLeagueOwner`) → owner plan lock (`lockOwnerPlan`, always last). Mutating bracket structure/progression or lanes takes the
  event lock first; score submission locks only the match row. Every writer of zone periods,
  zone evaluations or a league's handicap settings/ladder takes the league handicap lock.
- CSRF protection is enforced centrally in `lib/supabase/proxy.ts` (rejects non-GET/HEAD/OPTIONS
  `/api/**` requests where Origin does not match Host). `validateCsrfOrigin` (`lib/utils/csrf.ts`)
  remains available for explicit checks. Many routes use `lib/middleware/rate-limit.ts`.
- Authorization is enforced in two places: service-layer checks and Postgres RLS
  policies / `SECURITY DEFINER` functions in `supabase/migrations/`.
- Postgres schemas: `public` holds only the player identity shared by every app (`players`,
  `player_number_seq`). This app's tables, enums and RLS helpers live in `putting_league`
  (league-specific player data such as `default_pool` is in `putting_league.league_player_settings`).
  Future apps get their own schema that references `public.players(id)`; no app references another
  app's schema. Raw SQL must schema-qualify league names (`putting_league.lane_status`); Drizzle
  tables from `lib/db/schema` are qualified automatically. Realtime subscriptions use
  `schema: 'putting_league'`. `putting_league` is not exposed through PostgREST.
- Schema changes are additive migrations (new timestamped files in `supabase/migrations/`,
  starting with `202610070000000_security_lockdown.sql`). Do not edit existing `init_*`
  migration files (flag any edits to them). Emergency rollback SQL lives in `supabase/rollbacks/`.
- User-visible changes add a What's New entry (`lib/changelog.ts`) in the same PR, headed by date
  with no version. If that date already has an entry without a version, add to it.
- Checks: `npm run lint`, `npm run type-check`, `npm test` (Jest), `npm run test:int` (integration tests, needs `supabase start`), `npm run test:visual` (screenshot tests; see `playwright.config.ts`, baselines come from the Visual workflow), `npm run db:check`, `npm run build`.

# Code Review Instructions

## Review priorities

Prioritize findings that could cause:

- Incorrect behavior or regressions
- Production outages or operational issues
- Security vulnerabilities
- Data corruption or inconsistent state
- Concurrency or race-condition bugs
- Resource leaks
- Incorrect error handling
- Breaking API or contract changes
- Performance regressions in meaningful code paths
- Missing tests for important behavior changes

## Review style

- Only leave comments for issues that are actionable and worth fixing.
- Prefer a small number of high-confidence findings over many speculative findings.
- Do not comment on formatting, whitespace, import ordering, or other issues handled
  by ESLint/TypeScript.
- Do not leave subjective style comments unless the code is materially harder to
  understand or maintain.
- Do not suggest refactors unrelated to the PR's purpose.
- Do not ask for additional abstractions unless they solve a concrete problem.
- Avoid duplicate comments about the same underlying issue.
- For dependency-bump PRs (Dependabot), focus on breaking changes that affect how
  this repo uses the package; do not summarize the changelog.

## Correctness

When reviewing a change:

- Compare the implementation against the intent described by the PR.
- Consider edge cases, failure paths, null/empty inputs, and partial failures.
- Check whether existing behavior could unintentionally change.
- Look for assumptions that are not enforced by the code.
- Check callers and downstream consumers when a contract changes — including
  client components that call API routes and the TypeScript types in `lib/types`.

Domain areas that deserve extra scrutiny:

- **Scoring**: frame results, bonus points, match score sync triggers, and
  qualification totals. Off-by-one or double-counting errors directly change
  standings.
- **Brackets**: match progression, winner/loser bracket advancement, grand finals,
  and the bracket transition/rollback functions. An incorrect state transition can
  strand an event mid-tournament.
- **Lanes**: assignment/release/maintenance must not leave two active matches on
  one lane or a lane stuck as occupied.
- **Pools and teams**: Pool A/B assignment from qualification scores or PFA, and
  team pairing.
- **Transactions and locking**: writes in ported flows must happen inside the service's
  transaction, under the documented lock order (event → event row → match → lane).

## Error handling

Flag cases where:

- Errors are swallowed or converted into misleading success responses.
- Supabase `{ error }` results are ignored, so a failed query is treated as empty
  data or success.
- Exceptions lose useful context, or internal error details leak to clients instead
  of going through `handleError`.
- Partial work can leave the system in an inconsistent state (e.g. multiple
  sequential writes from a service that should be a single RPC/transaction).
- Retries could duplicate non-idempotent operations (e.g. re-submitted scores).
- Resources may not be released on failure.

## Concurrency

Multiple scorers can submit results for the same event, match, or lane at the same
time. Flag read-modify-write sequences in application code that should be atomic in
the database, and changes that weaken existing atomic RPCs or row locking.

## Tests

Request tests when the PR introduces or changes meaningful behavior and:

- The changed behavior is not already covered.
- Important edge cases are missing.
- A bug fix does not include a regression test when practical.

Tests live in `__tests__` directories next to the code (Jest via `next/jest`).
Do not request tests solely to increase coverage percentage.

## Security

Pay particular attention to:

- Authentication and authorization boundaries: API routes must derive the user
  from Supabase auth, never from client-provided user IDs, and admin-only
  operations must verify league/event admin rights.
- Server data access rules: flag any import of `lib/db/client` outside `lib/services/auth/**`,
  `lib/db/**` and tests, any `supabase.from(...)`/`.rpc(...)` data access, and any service read
  that returns event-scoped data without `authorizeEventView`, an admin `authorize*` call, or a
  visibility check mirroring `lib/services/auth/visibility.ts`.
- RLS policies and `SECURITY DEFINER` functions: check that policies are not
  loosened unintentionally, that definer functions set `search_path` and perform
  their own authorization checks, and that `GRANT EXECUTE` is not broader than
  needed. Flag any new GRANT to `anon` or `authenticated`, and any new plpgsql business
  function (business logic belongs in services).
- Public access-code scoring endpoints (`app/api/score`, `app/api/public`): access
  codes must only grant access to their own event. New public routes should use
  the rate limiter like the existing ones in `app/api/public`.
- CSRF protection: proxy covers `/api/**` automatically; flag state-changing
  routes that bypass `/api`.
- Service-role keys or other secrets reaching client code or `NEXT_PUBLIC_*` vars.
- Input validation (zod schemas on route inputs), injection, sensitive data
  exposure (e.g. returning player emails or full DB rows to the UI), path
  traversal, and privilege escalation. Flag any read that returns `events.access_code`
  or `players.email`, or `event_players.payment_type` to non-admins.

## Review comments

For each finding:

- Explain the concrete failure scenario.
- Point to the relevant code.
- Explain why it matters.
- Suggest a fix when the fix is reasonably clear.
- Avoid vague comments such as "this could be cleaner" or "consider refactoring."

If you cannot identify a realistic failure mode or meaningful maintenance risk,
do not leave a comment.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
