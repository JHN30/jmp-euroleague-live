// --auto against a spawned server: the mock schedule's games inside the listing window, served over HTTP and SSE.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { GameListing, ServiceStatus } from "../shared/model.ts";
import { openStream } from "./support/events.ts";
import { root, startServer, utcDay } from "./support/server.ts";

const args = ["--live", "--auto", "--no-log", "--interval", "3", "--production"];
// Game 48 started up to 10 minutes ago (collecting); 49 starts later today, up to 2 hours ahead (scheduled; polling opens
// 5 minutes before). Both stay inside the current UTC day. The mock schedule also holds a 2026-10-01 game and a 2027
// game, both outside the window.
const day = utcDay();
const env = {
  MOCK_SCHEDULE: JSON.stringify({ 48: -Math.min(600, day.since), 49: Math.min(7200, day.until - 120) }),
  MOCK_UPSTREAM_PATTERN: "change,same",
};
// Within about 7 minutes of midnight UTC no start later today is still more than 5 minutes away.
const nearMidnight = day.until < 420 && "too close to midnight UTC for a game starting later today";
const logFiles = () => (existsSync(join(root, "backend", "logs")) ? readdirSync(join(root, "backend", "logs")).length : 0);

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (ok(value)) return value;
    await delay(100);
  }
  throw Error(`timed out: ${what}`);
}

test("--auto lists only the games inside the window, streams a discovered game, and records only what it collects", { timeout: 60000, skip: nearMidnight }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "jmp-auto-"));
  const logsBefore = logFiles();
  const server = await startServer([...args, "--record-dir", dir], { env });
  try {
    const games = () => fetch(`${server.base}/api/games`).then((r) => r.json() as Promise<GameListing[]>);
    const list = await until(games, (l) => l.some((g) => g.collection === "collecting"), "game 48 collecting");
    assert.deepEqual(
      list.map((g) => [g.key, g.collection]),
      [
        ["E2026:48", "collecting"],
        ["E2026:49", "scheduled"],
      ],
    );
    const status = (await fetch(`${server.base}/api/status`).then((r) => r.json())) as ServiceStatus;
    assert.equal(status.mode, "auto");
    assert.equal(status.maxTrackingHours, 6);
    assert.equal(status.schedule?.state, "ok");
    assert.ok(status.window, "the window is reported");
    assert.equal(Date.parse(status.window.to) - Date.parse(status.window.from), 24 * 3_600_000, "one UTC day");
    assert.match(status.window.from, /T00:00:00\.000Z$/);
    assert.deepEqual(status.collection.collecting, ["E2026:48"]);
    const stream = await openStream(server.base, "E2026:48");
    try {
      assert.equal(stream.status, 200);
      await stream.next("update", 15000);
      assert.deepEqual(stream.events.slice(0, 3).map((e) => e.event), ["snapshot", "games", "status"]);
    } finally {
      stream.close();
    }
    assert.match(server.output(), /Games: discovered from the season schedule/);
    assert.match(server.output(), /E2026:48 listed/);
    assert.match(server.output(), /E2026:48 recording to .*monitor-E2026-48-live-only/);
  } finally {
    await server.stop();
  }
  try {
    assert.deepEqual(readdirSync(dir), ["monitor-E2026-48-live-only"], "a recorder only for the collecting game");
    assert.equal(logFiles(), logsBefore, "--no-log writes no log file");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--auto with --no-record writes nothing, and with no game in the window lists none and the next game day", { timeout: 30000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "jmp-auto-"));
  const server = await startServer([...args, "--no-record", "--record-dir", dir], {
    env: { MOCK_SCHEDULE: '{"60":200000}', MOCK_CLUBS: "list" },
  });
  try {
    const status = await until(
      () => fetch(`${server.base}/api/status`).then((r) => r.json() as Promise<ServiceStatus>),
      (s) => s.schedule?.state === "ok" && !!s.next?.[0]?.schedule.crests,
      "schedule and clubs read",
    );
    assert.deepEqual(status.collection.collecting, []);
    // The next game day comes from the cached schedule, with the facts an opened game gets (game 60, about 2.3 days on).
    assert.deepEqual(status.next?.map((g) => g.game), ["60"]);
    const next = status.next![0].schedule;
    assert.ok(Date.parse(next.start) >= Date.parse(status.window!.to));
    assert.deepEqual(
      { round: next.round, names: next.names, tvCodes: next.tvCodes, venue: next.venue, crests: next.crests },
      {
        round: 9,
        names: ["Crvena Zvezda Meridianbet Belgrade", "FC Bayern Munich"],
        tvCodes: ["CZV", "BAY"],
        venue: "BELGRADE ARENA",
        crests: ["https://img.example/czv.png", "https://img.example/mun.png"],
      },
    );
    assert.deepEqual(await fetch(`${server.base}/api/games`).then((r) => r.json()), []);
  } finally {
    await server.stop();
  }
  try {
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--auto without --live, or with --games, stops at startup with its message", async () => {
  await assert.rejects(startServer(["--auto", "--no-log", "--no-record"]), /--auto needs --live/);
  await assert.rejects(
    startServer(["--live", "--auto", "--games", "48", "--no-log", "--no-record"]),
    /Use --auto or --games, not both/,
  );
});
