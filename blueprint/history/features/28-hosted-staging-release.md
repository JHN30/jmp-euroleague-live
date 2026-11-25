# Feature: Hosted staging release

**From build-plan:** feature 28
**Build attempt:** 1
**Branch:** feature/hosted-staging-release
**Status:** verified

## Goal

Run the service unattended on one Render web service that serves the built page and the API on one origin, collects
games with `--auto`, stores them in Neon, and is reached on its `onrender.com` URL (Cloudflare waits for a domain). For now the service uses Render's **free**
instance type (user decision, 2026-11-25): the user accepts that it sleeps after about 15 minutes without inbound
traffic, which pauses collection until the next visit, and has a separate plan for always-on hosting later.

## In scope

- Record the free-instance decision in the plans: the build-plan line for 28, `blueprint/project-plan.md` (§5 hosting
  and §8 item 3), and the Deployment section of `blueprint/context/project-overview.md` currently say "always-on paid".
  The user gave this change with the `/feature` request; approving this spec approves the wording.
- Correct the same passages' `DATABASE_URL` to the variables the code has read since feature 32 (`DB_URL`, with
  `DB_TARGET` defaulting to `neon`; see `backend/src/db/env.ts`).
- A `render.yaml` Blueprint at the repository root describing one free Node web service: build command, start command
  that runs migrations before the server, `/healthz` health check, `DB_URL` as a secret entered in the Render dashboard
  (never committed), and a pinned Node major.
- README: replace the "has not been done yet" line ([README.md:118](../../README.md)) with a "Deploying to Render" section:
  creating the service from the Blueprint, entering `DB_URL`, what the free instance does when it sleeps and wakes, how a
  deploy hands over the collector lease, and putting the service behind Cloudflare.
- Validation on the real host (user-run, Build step 4): SSE on the `onrender.com` URL. Validation through Cloudflare is
  deferred until the user has a domain (Build step 5 records that).

## Out of scope

- A paid or always-on instance, a keep-awake pinger, or any workaround for free-tier sleep (the user's later plan).
- Code changes to shutdown, `/healthz`, origin checks, or static serving: they already exist (features 27a, 32 to 35).
  If validation exposes a defect there, it becomes a `/fix`, not hidden work here.
- CI (`/ci`), a Verify script, Docker, a second region, staging/production split, Render disks.
- Warehouse handoff and main-app integration (milestones 4 and 5).

## Build loop

`workflow.stepReview` is `feature`: build all steps, then present one review packet. `checkpointCommits` is disabled;
`/complete` creates the feature commit. Steps 4 and 5 are outward-facing: pushing a branch, creating the Render service,
and changing DNS each need a separate explicit yes from the user in the chat, and the user performs the dashboard work.

## Build steps

- [x] **1. Plans say free instance.** Update build-plan 28 ("one Render web service on the free instance type for now
  ..."), project-plan §5/§8, and the overview Deployment section: free instance; it sleeps after ~15 min without inbound
  HTTP traffic (outbound polling does not keep it awake) and Render stops it with SIGTERM, so the lease is released and
  restart recovery (34) resumes collecting games on the next wake; migrations run in the start command because Render
  offers a pre-deploy command only on paid instances; `DB_URL` (not `DATABASE_URL`) as the Render secret. Keep the
  overview under 20,000 bytes (it is 19,108 now: replace text, do not add a paragraph).
  *Done when* `grep -n -i "paid\|DATABASE_URL"` over the three files finds only wording that names paid hosting as the
  later option, and `wc -c blueprint/context/project-overview.md` is below 20,000.

- [x] **2. `render.yaml`.** One service:
  - `type: web`, `runtime: node`, `plan: free`, `name: jmp-euroleague-live` (the URL becomes
    `https://<name>.onrender.com`, or a suffixed variant if the name is taken), `region: frankfurt` (confirmed: same region as Neon)
  - `buildCommand: npm ci && npm run build` (installs dev dependencies, which `tsc`, Vite, and the `tsx`-based migration
    script need; the lockfile already lists the Linux x64 binaries for TypeScript 7, rolldown, oxide, and lightningcss)
  - `startCommand: npm run db:migrate && npm start -- --live --auto --season E2026 --interval 10 --host 0.0.0.0
    --public-origin "$RENDER_EXTERNAL_URL" --no-log --no-record` (`db:migrate` sets exit code 1 on failure, so `&&` stops a
    start without a reachable, migrated database; `RENDER_EXTERNAL_URL` is set by Render at runtime, so the origin is
    right even when the name gets a suffix)
  - `healthCheckPath: /healthz`
  - `envVars`: `DB_URL` with `sync: false` (prompted in the dashboard, never in Git); `NODE_VERSION: "24"` (the version
    the suite passes on locally; satisfies `engines >=22.12.0`)
  - `autoDeploy` left at its default.
  *Done when* the file exists, a comment at its top says it is the Render Blueprint for staging on the free instance, and
  `npm run build` passes. Local smoke of the server half of the start command, with the database switched off so nothing
  touches a database: `DB_TARGET=neon DB_URL= npm start -- --live --auto --season E2026 --interval 10 --host 127.0.0.1
  --port 3099 --public-origin https://example.onrender.com --no-log --no-record` logs `Database: none (in memory only)`,
  serves the page at `http://127.0.0.1:3099/`, and `/healthz` answers `{"ok":true}`. (Both variables must be set: the
  environment wins over `backend/.env`, which may select `DB_TARGET=local`. Never run the full start command locally,
  since `db:migrate` would read `backend/.env`.) Clean exit on SIGTERM cannot be sent to a background process on Windows;
  it is observed on Render in step 4 (`Collector lease: released`).

- [x] **3. README "Deploying to Render".** Replace README.md:118 with a short section: prerequisites (repo on GitHub,
  Neon `DB_URL`); New > Blueprint, pick the repo and branch, enter `DB_URL`; what the build and start commands do; the
  free instance (sleeps after ~15 min without visits, the first visit wakes it in about a minute, collection pauses while
  asleep and resumes from the database; 512 MB RAM and 0.1 CPU); a deploy or sleep sends SIGTERM, the lease is released,
  the new instance waits on standby until then; logs live in the Render dashboard (`--no-log`); Cloudflare: add the domain,
  a proxied CNAME to the `onrender.com` host and the custom domain in Render, SSL mode Full (strict); event streams send a
  `ping` every 20 s, inside Cloudflare's 100 s idle limit; same-origin pages on either hostname open streams without an
  `Origin` header, so no second `--public-origin` is needed. Update the README:357 "Not yet tested ... any hosted run"
  sentence only after step 4 has run.
  *Done when* the section names every value in `render.yaml` correctly and README has no remaining "has not been done
  yet" line for feature 28.

- [x] **4. Validate on the Render URL (user-run, needs explicit yes for the push).** Push
  `feature/hosted-staging-release` to `origin`, create the service from the Blueprint on that branch, enter `DB_URL`.
  Record observed results only: build log succeeds; start log shows the migration step then the server line
  (`JMP Live · ... · production · ...`); the health check passes; `https://<service>.onrender.com/` loads the page with
  crests and the games strip (or "No games today."); on a game day a game's event stream stays open and updates in the
  browser's network panel, with `ping` every 20 s; a manual deploy logs `Collector lease: released` from the old instance
  and the new instance takes over; after ~15 min idle the service sleeps and the next visit wakes it and resumes
  collection from the database. Note memory use from the Render metrics during collection. After `/complete` merges,
  switch the service's branch to `main` in the Render dashboard.
  *Done when* each observation above is recorded in this spec's Notes as passed, failed (with the log line), or not yet
  observable (for example, no game that day).

- [x] **5. Record the Cloudflare deferral.** The user chose (2026-11-25) not to buy a domain yet; the service is reached
  on its `onrender.com` URL. A Cloudflare proxy needs a domain in the user's own Cloudflare account, so validation through
  Cloudflare is deferred. The build-plan line for 28 (step 1) says Cloudflare comes with the later hosting plan, and a new
  unchecked build-plan item holds "SSE validated through Cloudflare on the user's own domain" so the requirement is not
  lost. The README Cloudflare paragraph (step 3) stays as instructions for that later step.
  *Done when* the build plan shows the deferred Cloudflare item unchecked and nothing claims Cloudflare was validated.

## Files / areas

- `render.yaml` (new, repository root)
- `README.md` (Running on a host section and the status paragraph near line 357)
- `blueprint/build-plan.md` (line for 28), `blueprint/project-plan.md` (§5, §8), `blueprint/context/project-overview.md`
  (Deployment)
- Read only, no changes expected: `backend/src/index.ts` (shutdown at lines 309 to 329, static serving at 177),
  `backend/src/options.ts` (`--public-origin`, `PORT`), `backend/src/db/env.ts`, `backend/scripts/migrate.ts`,
  `backend/src/routes/events.ts` (`PING_MS = 20_000`)

## Data / contracts

- Secret: `DB_URL` (Neon connection string with `sslmode=require`) is entered only in the Render dashboard. `DB_TARGET`
  is not set, so it defaults to `neon`. No secret, connection string, or hostname of the database appears in
  `render.yaml`, README, logs quoted in this spec, or commits.
- No schema change and no new migration. Migrations stay the reviewed files in `backend/drizzle/`, applied by
  `npm run db:migrate`; never `drizzle-kit push`.
- `/healthz` stays process-only (no upstream or database calls), so a 403/429 halt never triggers a platform restart.
- The hosted database is shared with the main JMP site; everything stays in the `live` schema.

## Testing

- No logic changes, so no new unit tests. Run `npm run typecheck` and `npm run build` (step 2), plus the local smoke
  described there. A full `npm test` is not required for config and docs changes; rerun only if a source file changes.
- Verify: none configured.
- Hosted evidence comes only from steps 4 and 5, run by the user, and is recorded as observed. Nothing is claimed for
  Render or Cloudflare before then.

## Notes for the AI

- Do not deploy, push, or touch DNS yourself; prepare and explain, then wait for the user's yes for each.
- Never read `backend/.env`. Any local run with `--live` must set `DB_TARGET=neon DB_URL=` in its environment so it
  cannot take the hosted collector lease or write to any database.
- The free tier is a deliberate, temporary choice. Do not add keep-awake pings or cron jobs.
- If Render's current docs contradict a field used here (free-tier health checks, `RENDER_EXTERNAL_URL` in the start
  command, `NODE_VERSION`), stop and report rather than improvising.
- Region `frankfurt` is confirmed by the user (2026-11-25): the Neon project is in Frankfurt too. A Render service cannot
  change region after creation.

## Implementation notes

- 2026-11-25, step 2 evidence: `npm run build` passed. In-memory smoke (`DB_TARGET=neon DB_URL=` ...) logged
  `Database: none (in memory only)`; `/healthz` returned `{"ok":true}`; `/` returned 200. A first smoke with only `DB_URL=`
  connected to the local Postgres instead (`backend/.env` selects `DB_TARGET=local`): it took the local collector lease,
  restored 0 games, wrote no game data (no games that day), and was force-stopped, so the local lease expired after 30 s.
  Neon was never contacted. The spec's smoke command was corrected.
- Step 4 is pending: it needs the user's yes to push the branch and the user's Render dashboard work.
- 2026-11-25, step 4 first run on Render (user-reported; the user then suspended the service). URL
  `https://jmp-euroleague-live-demo.onrender.com` (the name differs from `render.yaml`; `RENDER_EXTERNAL_URL` covers it).
  - Passed: build; migrations (user-reported, lines not in the pasted excerpt); database connected and restore ran
    (`restored 0 games`); service live behind the health check; schedule read (380 games) and clubs read (20 crests);
    `--auto` listed games 137 to 140 with polling opening 5 min before each start (137: 16:00Z, opens 15:55Z); the page
    loaded with crests; pre-game streams answered once and ended (`not-open`), as designed outside the polling window.
  - Resources: rss about 100 MB of 512 MB, cpu under 1 % with 0 games collecting.
  - Not yet observed: a stream updating during a live game with `ping` every 20 s; memory during collection; a manual
    deploy logging `Collector lease: released`; sleep after ~15 min idle and resume on the next visit.
- 2026-11-25: the user accepted the first Render run as validation for this feature and chose to complete it; the four
  not-yet-observed checks above stay open for the next live game night (the service must be resumed before polling opens,
  with a page kept open so the free instance stays awake). Final gate: no Verify command; `npm run build` passed after the
  last source-affecting change (none: this feature changes config and docs only). Findings F-04 (fixed) and F-05
  (unverified) are earlier P3s and do not block. Independent review not selected (`when-sensitive`: no code path, auth,
  data, or secret value changed; `DB_URL` stays a dashboard secret).


<!-- blueprint:completion {"schemaVersion":2,"specBytes":13578,"specSha256":"47dbd3ddb154ab5e09b11a08b4a71100005640cf4cb1178eb8f343a516046ee2","branch":"refs/heads/feature/hosted-staging-release","head":"a2e2b73ce591c1408138fb087101b013c45f8d5b","baseRef":"refs/heads/main","baseCommit":"5bde6f49e28ebf7c812541102a5fbe166ab90471","sourceTree":"4f46415a9b30bcc26fde7759a7d2bf78c49bccf2","landing":"local-merge","absentOptional":[]} -->
