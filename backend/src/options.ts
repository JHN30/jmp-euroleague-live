import { isIP } from "node:net";

export type Options = {
  live: boolean;
  /** Games are discovered from the season schedule instead of `--games` (`games` is then empty). */
  auto: boolean;
  production: boolean;
  season: string;
  games: string[];
  intervalSeconds: number;
  /** The bound address and port; local defaults are 127.0.0.1 and 3001. */
  host: string;
  port: number;
  /** The page's public origin as `new URL(x).origin`, accepted for event streams besides the localhost ones. */
  publicOrigin: string | null;
  resourceSeconds: number;
  /** Minutes between successful season schedule reads (5 to 1440); failed reads retry sooner. */
  scheduleRefreshMinutes: number;
  /** Hours after its start that a collecting game without a final is stopped (1 to 48); null: no maximum. */
  maxTrackingHours: number | null;
  log: boolean;
  record: boolean;
  recordDir: string;
  /** `--help` or `-h`: print `usage` and exit; every other field then holds its default. */
  help: boolean;
};

const flags = new Set(["--help", "--live", "--auto", "--production", "--no-log", "--no-record"]),
  valued = new Set([
    "--season",
    "--games",
    "--interval",
    "--port",
    "--host",
    "--public-origin",
    "--record-dir",
    "--resource-interval",
    "--schedule-refresh",
    "--max-tracking",
  ]);

/** Every flag the parser accepts (besides `-h`), so tests can hold `usage` to it. */
export const knownFlags: readonly string[] = [...flags, ...valued];

/** The playback game when `--games` is not given (`--games all` lists every recording in data/). */
export const PLAYBACK_DEFAULT_GAME = "66";

/** The most games one server collects at once. */
export const MAX_GAMES = 10;

/** What `--help` prints: every option with its value, default, and range. Keep it in step with parseOptions. */
export const usage = `JMP Live EuroLeague demo server

Usage: npm run dev -- [options]     (Vite dev server)
       npm start -- [options]       (built frontend from dist/; run npm run build first)
Server options go after --; npm keeps the ones before it and the server then refuses to start.

Mode
  (no flag)                  Playback of recorded games from data/ (see --games), no upstream requests
  --live                     Poll live.euroleague.net for the games below
  --auto                     With --live: discover today's games (UTC day) from the season schedule
                             instead of --games
  --production               Serve the built frontend from dist/ (npm start sets it); live games only

Games
  --season <code>            Season, E followed by 4 digits (default E2026)
  --games <a,b,...>          Game codes, 1 to 4 digits, at most ${MAX_GAMES}. Live: games to poll (default 48; not
                             with --auto). Playback: recordings to load (default ${PLAYBACK_DEFAULT_GAME}; all: every one in data/)
  --interval <seconds>       Core endpoint poll interval, at least 3 (default 10); others every 1.5x

Schedule and collection
  --schedule-refresh <min>   Minutes between successful schedule reads, 5 to 1440 (default 60); a failed
                             read retries after 10 s, doubling up to 5 min
  --max-tracking <hours>     Stop a game with no final this long after its start, 1 to 48
                             (default 6 with --auto, otherwise none)

Hosting
  --host <ip>                Bind address, an IP literal such as 0.0.0.0 or :: (default 127.0.0.1)
  --port <n>                 Port 1 to 65535; precedence --port, then the PORT env var, then 3001
  --public-origin <origin>   https://host[:port] whose pages may open event streams, besides localhost

Output (live modes)
  --no-log                   Do not write logs/<season>_<games or auto>_<time>.log (stdout is kept)
  --no-record                Do not write per-game recordings
  --record-dir <path>        Parent folder for recordings (default recordings)
  --resource-interval <s>    Seconds between RESOURCES lines, 1 to 3600 (default 60)

  --help, -h                 Show this help and exit

Endpoints: GET /healthz and GET /api/health (process health), GET /api/status (schedule, collection, halt), GET /api/games.
Examples:
  npm run dev -- --live --season E2026 --games 54 --interval 10
  npm run dev -- --live --auto --season E2026 --interval 10 --no-log --no-record`;

const validPort = (value: string) => /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;

/** Parses `--public-origin`: an http(s) origin with nothing after it but an optional `/`. */
function parseOrigin(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error(`--public-origin must be an origin such as https://demo.onrender.com, not ${value}`);
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    value.includes("?") ||
    value.includes("#")
  )
    throw Error(`--public-origin must be an http(s) origin with no path, query, or credentials, not ${value}`);
  return url.origin;
}

/**
 * Reads the command line and the environment. Unknown flags, missing values, and invalid values throw, never fall back
 * to defaults. Port precedence: `--port`, then `PORT`, then 3001.
 */
export function parseOptions(argv: string[], env: NodeJS.ProcessEnv): Options {
  // `npm run dev --interval 10` (no `--`) hands the flag to npm, not the server, which would then run on defaults.
  for (const name of [...flags, ...valued]) {
    // npm stores a negated flag under its positive name: a swallowed `--no-log` arrives as `npm_config_log=""`.
    const keys = name.startsWith("--no-") ? [name.slice(2), name.slice(5)] : [name.slice(2)];
    const value = keys
      .flatMap((key) => [env[`npm_config_${key}`], env[`npm_config_${key.replaceAll("-", "_")}`]])
      .find((v) => v !== undefined);
    if (value !== undefined && !argv.some((a) => a === name || a.startsWith(name + "=")))
      throw Error(`npm consumed ${name}. Put server arguments after --, e.g. npm run dev -- --live --games 54 --interval 10`);
  }
  // Help wins over everything else on the line, valid or not.
  if (argv.includes("--help") || argv.includes("-h")) return { ...parseOptions([], {}), help: true };
  const parsed = new Map<string, string>();
  // Accept `--name value` and `--name=value`. Unknown flags and missing values are errors, never silent defaults.
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].split(/=(.*)/s, 2);
    if (flags.has(name) && inline === undefined) parsed.set(name, "true");
    else if (valued.has(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined || value === "" || value.startsWith("--")) throw Error(`${name} needs a value`);
      parsed.set(name, value);
    } else throw Error(`Unknown argument ${argv[i]}. Use --live --season E2026 --games 49,50 --interval 10 --port 3000. Run with --help for every option.`);
  }
  const arg = (name: string, fallback: string) => parsed.get(name) ?? fallback;
  const auto = parsed.has("--auto");
  if (auto && !parsed.has("--live")) throw Error("--auto needs --live");
  // The built page has no playback tools, so a production server only serves live games.
  if (parsed.has("--production") && !parsed.has("--live"))
    throw Error("--production serves live games only; play recorded games with npm run dev");
  if (auto && parsed.has("--games")) throw Error("Use --auto or --games, not both");
  const live = parsed.has("--live");
  // Live defaults to game 48; playback to PLAYBACK_DEFAULT_GAME, or every recording with `--games all` (an empty list).
  const allRecordings = !live && parsed.get("--games") === "all";
  const season = arg("--season", "E2026"),
    games = allRecordings ? [] : arg("--games", live ? "48" : PLAYBACK_DEFAULT_GAME).split(",");
  const intervalSeconds = Number(arg("--interval", "10")),
    resourceSeconds = Number(arg("--resource-interval", "60"));
  if (!/^E\d{4}$/.test(season) || (!games.length && !allRecordings) || games.length > MAX_GAMES || games.some((g) => !/^\d{1,4}$/.test(g)))
    throw Error(`Use --season E2026 --games 49,50 (up to ${MAX_GAMES} games)`);
  if (!Number.isFinite(intervalSeconds) || intervalSeconds < 3)
    throw Error("--interval must be a number of seconds, at least 3");
  const port = parsed.get("--port");
  if (port !== undefined && !validPort(port)) throw Error("Invalid --port");
  if (port === undefined && env.PORT !== undefined && !validPort(env.PORT))
    throw Error(`Invalid PORT environment variable ${JSON.stringify(env.PORT)}: use a whole number from 1 to 65535`);
  const host = arg("--host", "127.0.0.1");
  if (!isIP(host)) throw Error(`--host must be an IP address such as 127.0.0.1 or 0.0.0.0, not ${host}`);
  if (!Number.isInteger(resourceSeconds) || resourceSeconds < 1 || resourceSeconds > 3600)
    throw Error("--resource-interval must be a whole number of seconds from 1 to 3600");
  const scheduleRefresh = arg("--schedule-refresh", "60");
  if (!/^\d+$/.test(scheduleRefresh) || Number(scheduleRefresh) < 5 || Number(scheduleRefresh) > 1440)
    throw Error("--schedule-refresh must be a whole number of minutes from 5 to 1440");
  const maxTracking = parsed.get("--max-tracking");
  if (maxTracking !== undefined && (!/^\d+$/.test(maxTracking) || Number(maxTracking) < 1 || Number(maxTracking) > 48))
    throw Error("--max-tracking must be a whole number of hours from 1 to 48");
  const origin = parsed.get("--public-origin");
  return {
    live,
    auto,
    production: parsed.has("--production"),
    season,
    // One spelling per game: `048` is game 48, so its key, stored rows, and recording file are those of `48`.
    games: auto ? [] : games.map((g) => String(Number(g))),
    intervalSeconds,
    host,
    port: Number(port ?? env.PORT ?? 3001),
    publicOrigin: origin === undefined ? null : parseOrigin(origin),
    resourceSeconds,
    scheduleRefreshMinutes: Number(scheduleRefresh),
    // Unattended runs stop a game that never reports final; local manual runs keep polling until told otherwise.
    maxTrackingHours: maxTracking !== undefined ? Number(maxTracking) : auto ? 6 : null,
    log: !parsed.has("--no-log"),
    record: !parsed.has("--no-record"),
    recordDir: arg("--record-dir", "recordings"),
    help: false,
  };
}
