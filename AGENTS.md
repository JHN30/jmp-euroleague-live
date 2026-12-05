# AGENTS.md

Instructions for AI coding agents working in this project. This is the cross-tool
entry point. Codex, Google Antigravity, and OpenCode read `AGENTS.md`. Other
compatible tools do too. Claude Code reads `CLAUDE.md`, which imports this file,
so there is a single source of truth.

Claude Code, Codex, and every other AI tool must not add AI attribution to
commits or pull requests, including AI `Co-Authored-By` trailers or generated-by
signatures. Preserve genuine human attribution. See
[Commit and PR attribution](blueprint/context/ai-interaction.md#commit-and-pr-attribution)
for optional tool settings.

## What this is

JMP Live EuroLeague demo: a standalone, local live game centre that polls the seven
official `live.euroleague.net/api/` endpoints from one Node.js server and pushes complete
game state to a React page over Server-Sent Events. It is used to test real EuroLeague games and
polish the approach before it moves into the main JMP EuroLeague project, which this
repository stays separate from.

This project is built with the **AI Blueprint**, a workflow layer, not an
app skeleton. To start a new project, scaffold the app first in an empty folder
(create-next-app, Vite, etc.), then overlay these files on top. Never run a
framework scaffolder inside a directory that already holds the blueprint files
(`AGENTS.md`, `CLAUDE.md`, `.agents/`, `.claude/`, `blueprint/`); it fails
because the directory isn't empty.

The workflow is defined by the local skills and context files below.

## Proportional engineering

Build for established requirements, not hypothetical scale, threats, or future
flexibility. Reuse existing code, the standard library, native platform features,
and installed dependencies before adding machinery.

- Unknown scale or extensibility defaults to the smaller reversible design. Do
  not infer enterprise, multi-tenant, hostile-user, or compliance requirements.
- Derive trust and data-integrity boundaries from actual reachability: untrusted
  input, auth/session/ownership, shared persisted data, destructive operations,
  payments, secrets, and sensitive data.
- Ask only when an unknown materially changes behavior, architecture, persisted
  data, interoperability, a real security boundary, or cost. Otherwise choose the
  simplest repository-native implementation.
- Add an abstraction, dependency, service, configuration surface, compatibility
  layer, or security mechanism only for a current requirement.
- Simplicity never removes real trust-boundary validation, data-loss prevention,
  accessibility, explicit security requirements, configured tests, or project rules.
- Stack-specific template standards apply only when the project uses that stack.

## Read these when relevant

- `blueprint/config.json` - deterministic project workflow settings
- `blueprint/context/project-overview.md` - the project's source of truth
- `blueprint/context/coding-standards.md` - read before changing code
- `blueprint/context/ai-interaction.md` - read when running the Blueprint workflow
- `blueprint/context/current-feature.md` - the one feature, fix, or rollback being built in this checkout

Reuse relevant context already loaded in the session. Claude Code imports only
this file; its Blueprint skills load the other files on demand.

## Project configuration

`blueprint/config.json` is the user-owned, machine-readable workflow policy for
this project. Workflow skills read the relevant settings before acting. A
missing file means built-in defaults. An invalid file falls back to defaults for
read-only status reporting, but mutating workflow commands stop and point to
`/doctor` instead of guessing.

Configuration can make review or verification stricter and can tune local
branch names and automated-mode limits. It never grants permission to commit,
merge, push, deploy, publish, send, delete data, waive a failing check, or accept
a finding. Those approval and safety boundaries are not configurable.

`qualityGates.regular` controls automatic audit, independent-review, check, and
try-guide behavior for the normal workflow and Autopilot.
`qualityGates.continuous` controls the same per-feature gates for Continuous
Mode. The existing `tryGuide` keys select `/check guide`, which generates
instructions without performing verification or recording acceptance.
Independent review defaults to `when-sensitive` in both workflows, while
audit and check default to `manual`. Try guide defaults to `when-testable`,
which generates one small `## Try it now` demonstration only when the work has
a safe, meaningful direct observation path. Sensitive or unusually broad work
therefore selects independent review automatically; ordinary small work does
not. Setting a workflow's independent review to `manual` disables that automatic
selection, while an explicit `/audit independent current` remains available.
The other conditional modes are `when-sensitive` for audit, `when-behavioral`
for check, and `when-user-facing` for try guides. Existing `manual`, `always`,
and `when-user-facing` try-guide policies remain supported.

`review.independentExecution` controls how a selected independent-review gate
runs. Its default, `automatic`, uses a fresh isolated reviewer child when the
active adapter can prove isolation, exact reviewer identity and model, and
completion. Otherwise it preserves the request and falls back to the manual
handoff. This setting changes execution only; the quality-gate policy still
decides whether review is selected.
The automatic path spawns a generic child through the current runtime and gives
it the installed project-local Audit skill and review contract. It never requires
or discovers global agent roles, skills, prompts, or TraversyFlow components.
New review requests record requested execution and completed receipts record
actual execution. Manual uses `fresh session`; automatic uses `fresh subagent`;
an explicit automatic fallback records actual manual with `fresh session`.

`git.landing` controls only how `/complete` offers to land finished regular
work. Its default, `local-merge`, keeps the local squash-merge flow. Set it to
`pull-request` when completed branches should be pushed and opened as pull
requests for provider review and squash merge. Configuration never supplies the
required push, pull-request, or merge approvals. Continuous Mode remains
local-only and ignores this setting.

New projects default to one review packet after all small implementation steps
(`workflow.stepReview: "feature"`) with step checkpoint commits disabled. This
keeps the normal loop reviewable without repeating the full session context after
every step. Set `stepReview` to `every` when teaching, pairing closely, or working
on a high-risk change. That restores the per-step approval pauses. To fully
restore the previous workflow, including optional checkpoint prompts after an
approved step, also set `checkpointCommits` to `enabled`. Onboarding presents
these pairs as Efficient and Guided choices, but stores only the two low-level
settings. They can be changed at any time. Both styles end with an optional
read-only code walkthrough. Review cadence controls approval pauses, not whether
the user can ask for an explanation of the finished implementation.

## Workflow

Build one feature, fix, or rollback at a time, behind review gates. Each step's instructions
are plain markdown skills any capable agent can read and follow. The workflow is
exposed through tool-specific adapters:

- Codex: `.agents/skills/<skill>/SKILL.md`
- Claude Code: `.claude/skills/<skill>/SKILL.md`
- GitHub Copilot: `AGENTS.md` plus `.agents/skills/<skill>/SKILL.md`
- Google Antigravity: `AGENTS.md` plus `.agents/skills/<skill>/SKILL.md`
- OpenCode: `AGENTS.md` plus the compatible `.agents/skills/` or
  `.claude/skills/` tree already installed for the selected tools

Unused adapters can be removed. Codex and GitHub Copilot share `.agents/`, and
Google Antigravity uses that tree too. OpenCode can reuse `.agents/` or
`.claude/`. Projects without Claude Code can delete `CLAUDE.md` and `.claude/`.
Claude Code-only projects can delete `.agents/`, but should keep `AGENTS.md`
because `CLAUDE.md` imports it. Do not create `.opencode/skills/` or an
Antigravity-specific skill tree. Both tools use the supported shared trees.

When changing shared workflow behavior, update the matching skill in both
adapter folders so every supported tool stays aligned.

### Parallel work

Blueprint supports parallel work through isolated Git checkouts, without a
separate team mode. Give each developer or agent its own clone or Git worktree
and one dedicated branch before starting `/feature` or `/fix`. The branch must
use the configured prefix and the work item's lowercase kebab-case title. Each
checkout keeps its own
`blueprint/context/current-feature.md`, findings, and review state. Never run two
active work items in the same working directory or replace another worker's
active spec.

Parallel branches may both update `blueprint/build-plan.md`; resolve any normal
Git conflict when the later branch lands. Use `git.landing: "pull-request"` when
the default branch is protected or several isolated checkouts are active. This
model intentionally does not add per-item state folders or automatic agent
coordination.

Learn the feature loop: `/feature` -> `/implement` -> `/check` -> `/audit current` ->
`/complete`. Approve the Feature spec before Implement. Check proves behavior;
Audit reviews code and records findings. Showing both in this path does not
change configured gates or make Audit mandatory. `/check guide` only generates
manual instructions and never performs verification or records acceptance.

Core skills:

### Build

- `feature` - turn a build-plan item into a spec, or propose a reviewed plan addition for a genuinely new feature
- `implement` - build the current spec one small, reviewed step at a time
- `check` - prove the current spec against the running app, or use `check guide`
  for a read-only manual review guide: where to go, what to click, what to expect
- `complete` - run the final safety pass, log features, fixes, or rollbacks under `blueprint/history/`, then request approval for the configured local merge or pull-request landing

### Understand and review

- `explore` - investigate an idea against the actual code without writing files or requiring plans
- `brief` - read-only briefing on an upcoming build-plan feature (scope, dependencies, size) before you spec it
- `status` - read-only progress summary, workflow drift warning, and suggested next action
- `debug` - reproduce and isolate a failure without editing code, then hand the evidence to `fix` or `implement`
- `audit` - branch-aware or full-project review across all concerns or a focused quality, security, performance, or tests lens; `audit independent current` prepares an immutable checkpoint for a fresh reviewer session or configured isolated reviewer child; records findings in `blueprint/context/findings.md` and independent receipts in `blueprint/context/review.md`, where blocking findings or stale review state stop `complete`
- `doctor` - Blueprint health check for setup, adapters, plans, overview freshness, dashboard state, and workflow drift; it may offer to reset only malformed generated dashboard state after approval

### Plan and set up

- `onboard` - tune commands, standards, visibility, ignore rules, and tool adapters after overlaying the Blueprint onto a freshly scaffolded or early project
- `adopt` - bootstrap the Blueprint into an existing brownfield app with shipped features
- `discovery` - optional deep, multi-turn planning conversation that drafts the two user-owned plans only after review and approval; direct plan writing remains fully supported
- `overview` - distill the two planning docs into
  `blueprint/context/project-overview.md`, then offer a reviewed initial planning
  baseline commit before Feature 1
- `prototype` - optional, pre-build static mockups to lock the look
- `tests` - set up unit testing by default, or a repeatable browser harness with `tests browser`
- `ci` - explicitly set up one project-specific Verify command and matching automatic GitHub checks, with an optional local pre-push hook

### Recover and release

- `fix` - document an ad-hoc bug or change into `blueprint/context/current-feature.md`
- `rollback` - plan a safe reversal of a completed feature from its archive and exact git commit, with later-dependency review before code changes
- `release` - optional Render or Vercel deployment readiness, local config, env review, and smoke-test planning

In Codex, invoke these as skills (`$onboard`, `$discovery`, `$overview`, `$feature`,
`$implement`, and so on) or ask naturally, such as "run the overview." In Claude
Code and Google Antigravity, use slash commands such as `/onboard` or `/feature`.
These are AI chat commands, not terminal commands. In OpenCode or other tools
without a dedicated invocation syntax, ask the agent to run the matching skill
or follow its `SKILL.md` manually. The
conventions in `blueprint/context/` apply however a step is invoked. `/discovery`
is never required: users may write detailed plans directly or develop them
through any conversation before running `/overview`.

### Automation

Optional explicit-only skill: `autopilot` combines `feature` or `fix` with
`implement` in one bounded pass when directly invoked, including the configured
regular quality gates. The normal workflow stops for human approval of the spec
before implementation; Autopilot continues through that review point. It may
create checkpoint commits on the feature or fix branch after passing steps and
repair confirmed P0/P1 findings when its audit gate runs. It stops before
`/complete`, merge, push, deploy, or destructive actions.

Optional explicit-only skill: `continuous` can resume or select the next planned
feature and repeat the complete local feature lifecycle through the configured
limit or end of the build plan. It creates one branch and one local main commit
per feature, applies the Continuous quality gates, archives and merges serially,
and stops on decisions or failed safety gates. It never pushes, deploys,
publishes, sends, or performs destructive actions.

Deployment is also explicit. `/release` can prepare local Render or Vercel config
and run readiness checks, but it must stop before deploy, remote service changes,
push, or publish unless the user gives a separate yes in the current chat.

## Dashboard activity

The dashboard can show the active or most recent substantial Blueprint command
from `blueprint/.state/run.json`. This file is generated local state, ignored by
Git, and never part of a feature commit.

Commands with meaningful progress or a durable handoff should write it when the
state directory exists: `onboard`, `adopt`, `discovery`, `overview`, `feature`,
`fix`, `rollback`, `implement`, `debug`, `check`, `audit`, `tests`,
`ci`, `prototype`, `autopilot`, `continuous`, `complete`, and
`release`. Short orientation commands such as `explore`, `brief`, `status`, and `doctor`
do not write activity state. The `check guide` mode also never writes activity
state; select the Check mode before any activity call. Doctor's optional
approved reset removes malformed activity instead of recording another run.

Writing the initial activity record is the first action of a tracked command,
before project inspection, preflight, or other tool calls. This one generated
state write does not authorize product changes or bypass any safety check.

Never create or edit `run.json` directly. From the project root, use the first
helper that exists:

```text
node .agents/skills/doctor/scripts/run-state.mjs <action> <options>
node .claude/skills/doctor/scripts/run-state.mjs <action> <options>
```

Start with `start --command <skill> --summary <truthful-summary> --boundary
<boundary>`. Use `update` at meaningful milestones or for a blocker, with
`--status blocked` and `--resume <exact-command>` when recovery is needed. End
with `finish --status ready|completed --summary <truthful-summary>`. The helper
validates every field before atomically replacing the generated file. If it is
missing or fails, report the activity warning and continue the workflow without
writing a manual fallback.

The helper writes this schema:

```json
{
  "schemaVersion": 1,
  "command": "continuous",
  "status": "running",
  "summary": "Completing the remaining build plan",
  "detail": "Implementing feature 3.",
  "boundary": "local-only",
  "startedAt": "<ISO-8601 timestamp>",
  "updatedAt": "<ISO-8601 timestamp>",
  "resumeCommand": "/continuous resume",
  "progress": { "current": 2, "total": 5, "label": "features" },
  "feature": { "id": "3", "title": "Export reports" }
}
```

`status` must be `running`, `blocked`, `ready`, or `completed`. Use `ready` when
the command reached its intended review handoff, such as Autopilot waiting for
review before `/complete`. Use `blocked` with the exact recovery command when
work can resume. `boundary` must be `read-only`, `reviewed`, or `local-only`.
The progress, feature, detail, boundary, and resume fields are optional. Never
put secrets, raw logs, prompts, or user content in this file. Activity tracking
must not change a command's approval boundaries or turn a reporting failure into
a workflow failure.

## Automatic verification

Automatic GitHub checks are a separate explicit setup. `/onboard` and `/adopt`
only report existing checks and point to `/ci` or `$ci` when none exist. Running
`/ci` inspects the real project and defines one `Verify` command from checks that
already exist. Use this order when available: typecheck, tests, then build. Never
invent a test runner or another check just to fill the command.

For JavaScript and TypeScript projects, prefer a package script such as `verify`
and use the detected package manager. For other stacks, use the native task
runner or exact combined command. Record the exact command under Commands below.

The optional `.github/workflows/verify.yml` must run that same command for pull
requests and pushes to the default branch. Preserve existing workflows, use the
project's real runtime and install command, and grant only `contents: read` by
default. This setup does not add coverage, browser tests, security scans, or
version matrices; those remain later project choices. A local pre-push hook that
runs the same `Verify` command is offered as an opt-in at the end of `/ci`, and
`git push --no-verify` still bypasses it, so the remote ruleset stays the lock.

GitHub branch protection or a ruleset can require the check after the repository
is pushed, but that is a separate remote setting. Missing automatic GitHub
checks do not make the Blueprint unusable.

## Commands

- Layout: npm workspace, run every command from the root. `backend/` (Express API, `backend/src/`, scripts, and the
  git-ignored `data/`, `logs/`, `recordings/`), `frontend/` (React page, Vite), `shared/` (types both import), `tests/`
- Dev server (finished game playback from `backend/data/`, no event stream): `npm run dev` starts the backend API on
  3001 and the Vite page server (open its `Local:` address, normally http://127.0.0.1:5174; `/api` is proxied) and
  plays game 66 only (the page opens on the games list; `/?game=E2026-66` opens a game directly); `npm run dev -- --games 86` (or `86,87,88`) picks recordings, `--games all` lists every one in
  game order; only the chosen files are read, and an unknown code stops startup listing the available games.
  Outside `--live`, nodemon restarts the backend when `backend/src/` or `shared/` changes; `--live` runs never restart
- Dev server, live games: `npm run dev -- --live --season E2026 --games 54 --interval 15`
  (server arguments go after `--`; writes `backend/logs/` and `backend/recordings/` unless `--no-log` /
  `--no-record`)
- Every server option with its default and range: `npm run dev -- --help` (README "Command-line options" has the same
  table). Output options for live runs: `--record-dir <path>` (default `recordings`, relative to `backend/`),
  `--resource-interval <seconds>` (1 to 3600, default 60)
- Build (typecheck, backend compiled with `tsc` to `backend/dist/`, Vite build to `frontend/dist/`): `npm run build`
- Production server (requires a build; the compiled backend on plain Node, one port serves the page and the API;
  live only: `--production` without `--live` stops with an error, playback is `npm run dev` only):
  `npm start -- --live --season E2026 --games 54 --interval 15`
- Hosting settings (any mode; local defaults unchanged): `--host <ip>` (default `127.0.0.1`),
  `--port <n>` then the `PORT` env var then 3001, `--public-origin <https://…>` (event streams are
  also accepted from that origin besides localhost pages); `GET /healthz` answers `{"ok":true}`
  for process health with no upstream calls, even after a 403/429; `GET /api/health` answers `{"status":"ok"}` the
  same way (the main site's server polls it before sending a visitor here, so keep that exact body)
- Theme from the address: `?theme=light` / `?theme=dark` (added by the main site's Live link) is applied and stored by
  the pre-paint script in `frontend/index.html` as if picked with the toggle, then removed from the address bar
- Service status: `GET /api/status` (schedule read, collection, any 403/429 halt; from memory, no upstream
  calls; also pushed as a `status` stream event). `--schedule-refresh <minutes>` (5 to 1440, default 60)
  sets the time between successful schedule reads; a failed read retries after 10 s, doubling up to 5 min
- Team crests (live runs only): the season clubs list (`…/v2/competitions/E/seasons/<season>/clubs`) is read once per run
  after the first successful schedule read (retried with the next schedule read on failure; 403/429 halts) and each
  crest is joined on club code into `schedule.crests`, and each `abbreviatedName` into `schedule.shortNames` (shown below
  640 px instead of the full name; its `tvCode` fills `schedule.tvCodes` only when the schedule has none); the browser
  loads the images, playback keeps placeholder badges and full names
- Collection lifecycle: at most 10 games collected at once (others due wait as `excluded`); `--max-tracking <hours>`
  (1 to 48; default none) stops a game with no final that long after its start (`expired`, last data kept)
- Automatic discovery: `--auto` (needs `--live`; not with `--games`) lists the games whose start (`utcDate`) falls on the
  current UTC day, from the cached schedule (read for the whole run). A game being collected stays listed
  outside that window; others leave it once their in-flight requests settle. `--max-tracking` defaults to 6 h in
  `--auto`. Try it locally: `npm run dev -- --live --auto --season E2026 --interval 15 --no-log --no-record`
- Unattended (hosted) command: `npm start -- --live --auto --season E2026 --interval 15 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record`
- Render staging: `render.yaml` (free instance, `frankfurt`, `NODE_ENV=production`) builds with
  `npm ci --include=dev && npm run build` and starts with
  `npm run db:migrate && ` the unattended command above, with `--public-origin "$RENDER_EXTERNAL_URL"`; `DB_URL` is a
  dashboard secret. README "Deploying to Render" has the steps. Local `--live` smoke runs that must not touch a database
  set `DB_TARGET=neon DB_URL=` in the environment
- One game on a host (debug): `npm start -- --live --season E2026 --games <code> --interval 15 --host 0.0.0.0 --public-origin https://<service>.onrender.com --no-log --no-record`
- Database (live runs only; optional): `backend/.env` (git-ignored) supplies `DB_TARGET` (`neon` default, or `local`),
  `DB_URL` (Neon), and `LOCAL_DB_URL` (local Postgres); the server reads nothing else from it (the database tests read
  `TEST_DB_URL` there too). Everything lives in the `live`
  schema. `npm run db:generate` writes a migration into `backend/drizzle/` (review the SQL), `npm run db:migrate` applies
  pending migrations to the `DB_TARGET` database. Never `drizzle-kit push`. A `--live` run with a URL stops on an
  unreachable database or pending migrations; without one it runs in memory. Playback never connects. With a database a
  live run writes every collected game to the eight `live` tables (`games`, `quarter_scores`, `team_box_lines`,
  `player_box_lines`, `plays`, `shots`, `evolution`, `comparisons`): changed rows only, one transaction per game per poll
  burst; a failed write is logged and retried with the next burst or once a minute, with a last attempt on shutdown; viewers
  of collected games never read the database. Games are removed 7 days after their scheduled start (`db/prune.ts`, by
  the lease holder: before each restore, then every 24 h; collecting and in-memory games are kept). `live.games` also stores each game's collection state (`collection`,
  `opened_at`, `final_since`, `schedule`, `data_endpoints`, migration `0002`), and a restart restores from it: the
  `--games` codes, or in `--auto` every collecting game plus finished/expired ones that started on the current UTC day.
  Collecting games resume polling (a correction window only for its remaining time); finished/expired games are never
  polled and their rows are read on first view (once per run; a failed read answers the stream 503). Only the holder
  of the collector lease (`live.collector_lease`, migration `0003`; renewed every 10 s, expires 30 s after the last
  renewal) restores, polls, and writes; another run waits on standby (`/healthz` up, `/api/status` `standby`, no games)
  and takes over when the holder releases it on shutdown or it expires; a holder that loses it exits 1. Run
  `npm run db:migrate` locally again after pulling `0002`, `0003`, or `0004` (`live.shots` play context flags)
- Typecheck: `npm run typecheck` (TypeScript 7)
- Convert live recordings into playback games (writes `backend/data/<season>-<game>.json.gz`; offline; folder paths
  are relative to `backend/`): `npm run record -- recordings/monitor-E2026-86-live-only [more folders]`
- Endpoint data inventory (regenerates `docs/data-inventory.md`; offline; folder paths are relative to `backend/`):
  `npm run inventory -- ../../euroleague-live-test/monitor-E2026-45-live ../../euroleague-live-test/monitor-E2026-46-live`
  (add `recordings/monitor-…` folders from live runs)
- Test: `npm test` (run `npm run build` first; includes the headless browser tests; the database tests use
  `TEST_DB_URL`, a separate local database created once by the user, skip without it, drop and recreate `live` there,
  and refuse the database `LOCAL_DB_URL` or `DB_URL` names, so they never touch a live run's data)
- Browser tests: `node --import tsx --test tests/browser.test.ts` (skips without Chrome,
  Edge, or Chromium)
- Lint: `npm run lint` (oxlint over `frontend/`, config `frontend/.oxlintrc.json`; hooks, exhaustive-deps, and refresh
  rules are errors, React Compiler rules are warnings)
- Verify: none configured (no combined script or CI yet)

Testing is opt-in. If this project does not already have a unit test runner, run
`/tests` or `$tests` to add one and update this section with the real test
commands.

Browser testing is also opt-in. Run `/tests browser` or `$tests browser` to add
or normalize a browser harness and document its exact command as `Browser
tests`. Check and Continuous Mode can then reuse it without installing tooling
mid-feature.
