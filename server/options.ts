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
};

const flags = new Set(["--live", "--auto", "--production", "--no-log", "--no-record"]),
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

/** The most games one server collects at once. */
export const MAX_GAMES = 12;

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
  const parsed = new Map<string, string>();
  // Accept `--name value` and `--name=value`. Unknown flags and missing values are errors, never silent defaults.
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].split(/=(.*)/s, 2);
    if (flags.has(name) && inline === undefined) parsed.set(name, "true");
    else if (valued.has(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined || value === "" || value.startsWith("--")) throw Error(`${name} needs a value`);
      parsed.set(name, value);
    } else throw Error(`Unknown argument ${argv[i]}. Use --live --season E2026 --games 49,50 --interval 10 --port 3000`);
  }
  const arg = (name: string, fallback: string) => parsed.get(name) ?? fallback;
  const auto = parsed.has("--auto");
  if (auto && !parsed.has("--live")) throw Error("--auto needs --live");
  if (auto && parsed.has("--games")) throw Error("Use --auto or --games, not both");
  const season = arg("--season", "E2026"),
    games = arg("--games", "48").split(",");
  const intervalSeconds = Number(arg("--interval", "30")),
    resourceSeconds = Number(arg("--resource-interval", "60"));
  if (!/^E\d{4}$/.test(season) || !games.length || games.length > MAX_GAMES || games.some((g) => !/^\d{1,4}$/.test(g)))
    throw Error("Use --season E2026 --games 49,50 (up to 12 games)");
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
    live: parsed.has("--live"),
    auto,
    production: parsed.has("--production"),
    season,
    games: auto ? [] : games,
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
  };
}
