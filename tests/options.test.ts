import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { knownFlags, parseOptions, usage } from "../backend/src/options.ts";

const parse = (argv: string[], env: NodeJS.ProcessEnv = {}) => parseOptions(argv, env);

test("--production serves live games only", () => {
  assert.throws(() => parse(["--production"]), /--production serves live games only; play recorded games with npm run dev/);
  assert.throws(() => parse(["--production", "--games", "66"]), /--production serves live games only/);
  const o = parse(["--production", "--live", "--games", "48"]);
  assert.equal(o.production, true);
  assert.equal(o.live, true);
});

test("no flags keep the local defaults", () => {
  const o = parse([]);
  assert.equal(o.host, "127.0.0.1");
  assert.equal(o.port, 3001);
  assert.equal(o.publicOrigin, null);
  assert.equal(o.live, false);
  assert.deepEqual(o.games, ["66"], "playback loads only the default game");
  assert.equal(o.intervalSeconds, 10);
  assert.equal(o.log, true);
  assert.equal(o.record, true);
  assert.equal(o.recordDir, "recordings");
});

test("--port wins over PORT, and PORT wins over the default", () => {
  assert.equal(parse(["--port", "4000"], { PORT: "10000" }).port, 4000);
  assert.equal(parse(["--port=4001"]).port, 4001);
  assert.equal(parse([], { PORT: "10000" }).port, 10000);
});

test("an invalid PORT or --port stops at startup, naming the source", () => {
  for (const PORT of ["abc", "0", "70000", "", "3001.5"])
    assert.throws(() => parse([], { PORT }), /PORT environment variable/, `PORT=${PORT}`);
  assert.throws(() => parse(["--port", "0"]), /Invalid --port/);
  // A valid --port makes PORT irrelevant, even when PORT is invalid.
  assert.equal(parse(["--port", "3002"], { PORT: "abc" }).port, 3002);
});

test("--host takes IP literals only", () => {
  assert.equal(parse(["--host", "0.0.0.0"]).host, "0.0.0.0");
  assert.equal(parse(["--host", "::"]).host, "::");
  for (const host of ["localhost", "999.1.1.1", "example.com"])
    assert.throws(() => parse(["--host", host]), /--host must be an IP address/, host);
});

test("--public-origin is stored as a normalized origin", () => {
  assert.equal(parse(["--public-origin", "https://Demo.onrender.com"]).publicOrigin, "https://demo.onrender.com");
  assert.equal(parse(["--public-origin", "https://demo.onrender.com/"]).publicOrigin, "https://demo.onrender.com");
  assert.equal(parse(["--public-origin", "https://demo.onrender.com:443"]).publicOrigin, "https://demo.onrender.com");
  assert.equal(parse(["--public-origin", "http://localhost:5173"]).publicOrigin, "http://localhost:5173");
});

test("--public-origin rejects anything that is not a bare http(s) origin", () => {
  for (const value of [
    "https://demo.onrender.com/app",
    "https://demo.onrender.com/?x=1",
    "https://demo.onrender.com?",
    "https://demo.onrender.com/#top",
    "https://user:secret@demo.onrender.com",
    "ftp://demo.onrender.com",
    "demo.onrender.com",
    "file:///tmp",
  ])
    assert.throws(() => parse(["--public-origin", value]), /--public-origin must be/, value);
});

test("existing CLI rules still apply", () => {
  assert.throws(() => parse(["--games", "1,2,3,4,5,6,7,8,9,10,11"]), /up to 10 games/);
  assert.throws(() => parse(["--interval", "2"]), /at least 3/);
  assert.throws(() => parse(["--resource-interval", "0"]), /--resource-interval/);
  assert.throws(() => parse(["--season", "2026"]), /--season E2026/);
  assert.throws(() => parse(["--bogus"]), /Unknown argument --bogus/);
  assert.throws(() => parse(["--host"]), /--host needs a value/);
  assert.throws(() => parse(["--public-origin", "--live"]), /--public-origin needs a value/);
  const o = parse(["--live", "--no-log", "--no-record", "--record-dir", "tmp/rec", "--games", "84,85", "--interval", "10"]);
  assert.deepEqual([o.live, o.log, o.record, o.recordDir, o.games, o.intervalSeconds], [true, false, false, "tmp/rec", ["84", "85"], 10]);
});

test("a flag that npm consumed is reported, including the new ones", () => {
  assert.throws(() => parse([], { npm_config_interval: "10" }), /npm consumed --interval/);
  assert.throws(() => parse([], { npm_config_host: "0.0.0.0" }), /npm consumed --host/);
  assert.throws(() => parse([], { npm_config_public_origin: "https://x.dev" }), /npm consumed --public-origin/);
  assert.doesNotThrow(() => parse(["--host", "0.0.0.0"], { npm_config_host: "0.0.0.0" }));
});

test("a negated flag npm consumed is reported: npm stores --no-log as npm_config_log", () => {
  assert.throws(() => parse([], { npm_config_log: "" }), /npm consumed --no-log/);
  assert.throws(() => parse([], { npm_config_record: "" }), /npm consumed --no-record/);
  assert.doesNotThrow(() => parse(["--no-log"], { npm_config_log: "" }));
});

test("--schedule-refresh takes whole minutes from 5 to 1440, default 60", () => {
  assert.equal(parse([]).scheduleRefreshMinutes, 60);
  assert.equal(parse(["--schedule-refresh", "5"]).scheduleRefreshMinutes, 5);
  assert.equal(parse(["--schedule-refresh=1440"]).scheduleRefreshMinutes, 1440);
  for (const value of ["4", "1441", "30.5", "abc", "-10"])
    assert.throws(() => parse(["--schedule-refresh", value]), /--schedule-refresh must be/, value);
});

test("--max-tracking takes whole hours from 1 to 48; without it there is no maximum", () => {
  assert.equal(parse([]).maxTrackingHours, null);
  assert.equal(parse(["--max-tracking", "1"]).maxTrackingHours, 1);
  assert.equal(parse(["--max-tracking=48"]).maxTrackingHours, 48);
  for (const value of ["0", "49", "2.5", "abc"])
    assert.throws(() => parse(["--max-tracking", value]), /--max-tracking must be/, value);
});

test("--auto discovers games instead of --games, needs --live, and defaults the maximum tracking to 6 h", () => {
  const o = parse(["--live", "--auto"]);
  assert.deepEqual([o.auto, o.games, o.maxTrackingHours], [true, [], 6]);
  assert.equal(parse(["--live", "--auto", "--max-tracking", "2"]).maxTrackingHours, 2);
  assert.equal(parse(["--live"]).auto, false);
  assert.equal(parse(["--live"]).maxTrackingHours, null, "manual mode keeps no maximum");
  assert.throws(() => parse(["--auto"]), /--auto needs --live/);
  assert.throws(() => parse(["--live", "--auto", "--games", "48"]), /Use --auto or --games, not both/);
  assert.throws(() => parse([], { npm_config_auto: "true" }), /npm consumed --auto/);
});

test("playback --games picks recordings: default 66, a list as given, all for every one; live keeps 48 and refuses all", () => {
  assert.deepEqual(parse([]).games, ["66"]);
  assert.deepEqual(parse(["--games", "85"]).games, ["85"]);
  assert.deepEqual(parse(["--games", "84,85,86"]).games, ["84", "85", "86"]);
  assert.deepEqual(parse(["--games", "all"]).games, []);
  assert.deepEqual(parse(["--live"]).games, ["48"]);
  assert.throws(() => parse(["--live", "--games", "all"]), /up to 10 games/);
  assert.throws(() => parse(["--games", "x"]), /up to 10 games/);
});

test("--help and -h ask for help, even next to an invalid argument, and keep every default", () => {
  assert.equal(parse([]).help, false);
  for (const argv of [["--help"], ["-h"], ["--live", "--bogus", "--help"], ["--interval", "1", "-h"]]) {
    const o = parse(argv);
    assert.equal(o.help, true, argv.join(" "));
    assert.deepEqual({ ...o, help: false }, parse([]), "defaults otherwise");
  }
  assert.throws(() => parse(["--bogus"]), /Run with --help for every option/);
});

test("the help text names every option the parser accepts, PORT, and -h", () => {
  for (const flag of knownFlags) assert.match(usage, new RegExp(`^  ${flag}\\b`, "m"), flag);
  assert.match(usage, /PORT env var/);
  assert.match(usage, /--help, -h/);
});

test("server --help prints the options and exits 0 without starting or writing a log", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const logs = () => (existsSync(join(root, "backend", "logs")) ? readdirSync(join(root, "backend", "logs")).length : 0);
  const before = logs();
  const out = execFileSync(process.execPath, ["--import", "tsx", "backend/src/index.ts", "--live", "--help"], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(out, `${usage}\n`);
  assert.equal(logs(), before);
});

test("--games codes drop leading zeros, so 048 is the same game as 48", () => {
  assert.deepEqual(parse(["--live", "--games", "048,0007,50"]).games, ["48", "7", "50"]);
  assert.deepEqual(parse(["--games", "066"]).games, ["66"]);
});
