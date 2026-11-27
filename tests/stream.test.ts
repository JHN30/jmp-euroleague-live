// The event stream router in-process, with each game's polling window set by the test instead of the poller.
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { eventsRouter, originCheck, type StreamWindow } from "../backend/src/routes/events.ts";
import { GameStore } from "../backend/src/state.ts";
import type { GameListing, GameState, ServiceStatus, StreamEnd } from "../shared/model.ts";
import { openStream } from "./support/events.ts";

const schedule = { start: "2026-10-29T19:00:00.000Z", opensAt: "2026-10-29T18:50:00.000Z" };

async function serve(window: StreamWindow, publicOrigin: string | null = null) {
  const store = new GameStore("E2026", "48", "live");
  store.setSchedule(schedule);
  const lines: string[] = [];
  const state: { window: StreamWindow; status: ServiceStatus | null } = { window, status: null };
  // The games the router follows; a test adds or removes some, then calls sync().
  const stores = [store];
  // A minimal listing: the router only serializes it.
  const listings = () => stores.map((s) => ({ key: s.state.key })) as GameListing[];
  const events = eventsRouter(() => stores, listings, () => state.window, 0, (line) => lines.push(line), publicOrigin, () => state.status);
  const server = express().use("/api", events.router).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const stop = async () => {
    events.close();
    server.close();
    await once(server, "close");
  };
  return { store, stores, events, state, lines, base, stop };
}

const within = <T>(promise: Promise<T>, what: string) =>
  Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(Error(what)), 3000))]);

test("before polling opens, a stream gets the state once, then end with the opening time, and closes", async () => {
  const s = await serve("before");
  try {
    const stream = await openStream(s.base, "E2026:48");
    assert.equal(stream.status, 200);
    await within(stream.ended, "the stream did not close");
    assert.deepEqual(
      stream.events.map((e) => e.event),
      ["snapshot", "games", "end"],
      "the current game list comes with the state, so the page's strip starts current",
    );
    assert.equal((stream.events[0].data as GameState).schedule?.opensAt, schedule.opensAt);
    assert.deepEqual(stream.events[1].data, [{ key: "E2026:48" }]);
    assert.deepEqual(stream.events[2].data as StreamEnd, { reason: "not-open", opensAt: schedule.opensAt });
    assert.equal(s.events.count(), 0, "no stream is held");
    assert.match(s.lines.join("\n"), /stream 1 ended E2026:48 \(not-open\)/);
    assert.doesNotMatch(s.lines.join("\n"), /opened/);
  } finally {
    await s.stop();
  }
});

test("after polling finished, a stream gets the final state once, then end, and closes", async () => {
  const s = await serve("finished");
  try {
    const stream = await openStream(s.base, "E2026:48");
    await within(stream.ended, "the stream did not close");
    assert.deepEqual(
      stream.events.map((e) => [e.event, e.data]),
      [
        ["snapshot", stream.events[0].data],
        ["games", [{ key: "E2026:48" }]],
        ["end", { reason: "final" }],
      ],
    );
    assert.equal(s.events.count(), 0);
  } finally {
    await s.stop();
  }
});

test("a push that finishes the game sends its update, then end, to every open stream, and closes them", async () => {
  const s = await serve("open");
  try {
    const a = await openStream(s.base, "E2026:48"),
      b = await openStream(s.base, "E2026:48");
    await within(Promise.all([a.first("snapshot"), b.first("snapshot")]), "no snapshot");
    assert.equal(s.events.count(), 2);
    s.events.broadcast(s.store);
    s.store.setSchedule({ ...schedule, venue: "BELGRADE ARENA" });
    s.state.window = "finished";
    s.events.broadcast(s.store);
    await within(Promise.all([a.ended, b.ended]), "the streams did not close");
    for (const stream of [a, b]) {
      assert.deepEqual(
        stream.events.map((e) => e.event),
        ["snapshot", "games", "update", "end"],
        "an unchanged push sends nothing; the finishing push sends its update first",
      );
      assert.deepEqual(stream.events[3].data, { reason: "final" });
    }
    assert.equal(s.events.count(), 0);
    const log = s.lines.join("\n");
    assert.match(log, /stream 1 ended E2026:48 \(final\)/);
    assert.match(log, /stream 2 ended E2026:48 \(final\)/);
  } finally {
    await s.stop();
  }
});

test("a push that puts the opening ahead ends a stream opened before the schedule was read", async () => {
  const s = await serve("open");
  try {
    const stream = await openStream(s.base, "E2026:48");
    await within(stream.first("snapshot"), "no snapshot");
    s.store.setSchedule({ ...schedule, round: 9 });
    s.state.window = "before";
    s.events.broadcast(s.store);
    await within(stream.ended, "the stream did not close");
    assert.deepEqual(stream.events.at(-1)?.data, { reason: "not-open", opensAt: schedule.opensAt });
  } finally {
    await s.stop();
  }
});

test("an Origin is accepted when absent, a localhost page on the bound port, or the public origin, compared whole", () => {
  const check = originCheck(3001, "https://demo.onrender.com");
  for (const origin of [
    undefined,
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "https://demo.onrender.com",
    "HTTPS://DEMO.onrender.com",
    "https://demo.onrender.com:443",
  ])
    assert.equal(check(origin), "accept", String(origin));
  for (const origin of [
    "http://demo.onrender.com",
    "https://demo.onrender.com:8443",
    "https://evil.example",
    "http://localhost:3002",
    "https://localhost:3001",
  ])
    assert.equal(check(origin), "reject", origin);
  for (const origin of ["null", "not a url", "file:///x", "", "ws://localhost:3001"])
    assert.equal(check(origin), "malformed", origin);
  assert.equal(originCheck(3001)("https://demo.onrender.com"), "reject", "no public origin configured");
});

test("over HTTP, the public origin opens a stream; a foreign or malformed origin gets 403 and a log line", async () => {
  const s = await serve("open", "https://demo.onrender.com");
  try {
    const ok = await openStream(s.base, "E2026:48", { Origin: "https://demo.onrender.com" });
    assert.equal(ok.status, 200);
    await within(ok.first("snapshot"), "no snapshot for the public origin");
    ok.close();
    const foreign = await openStream(s.base, "E2026:48", { Origin: "http://evil.example" });
    assert.equal(foreign.status, 403);
    const malformed = await openStream(s.base, "E2026:48", { Origin: `null${"x".repeat(200)}` });
    assert.equal(malformed.status, 403);
    // A long path is not logged at all, and a long host is cut to 100 characters.
    const longPath = await openStream(s.base, "E2026:48", { Origin: `http://evil.example/${"a".repeat(8000)}` });
    assert.equal(longPath.status, 403);
    const longHost = `https://${Array.from({ length: 5 }, () => "h".repeat(60)).join(".")}.example`;
    const longHosted = await openStream(s.base, "E2026:48", { Origin: longHost });
    assert.equal(longHosted.status, 403);
    const log = s.lines.join("\n");
    assert.match(log, /stream rejected: origin http:\/\/evil\.example \(open https:\/\/demo\.onrender\.com\)/);
    const rejected = s.lines.filter((l) => l.includes("stream rejected: origin "));
    assert.equal(rejected.length, 3, "foreign, long path, and long host are each logged once");
    assert.ok(
      rejected[1].endsWith("stream rejected: origin http://evil.example (open https://demo.onrender.com)"),
      `the path is dropped: ${rejected[1].slice(0, 200)}`,
    );
    const logged = rejected[2].split("stream rejected: origin ")[1].split(" (open ")[0];
    assert.equal(logged, longHost.slice(0, 100), "the host is cut to 100 characters");
    assert.ok(rejected.every((l) => l.length < 250), "every rejection line stays short");
    const line = log.split("\n").find((l) => l.includes("malformed origin"))!;
    assert.ok(line, "the malformed origin is logged");
    assert.match(line, /malformed origin "nullx+"$/);
    assert.equal(line.split('"')[1].length, 100, "the logged value is cut to 100 characters");
  } finally {
    await s.stop();
  }
});

const status = (state: "running" | "halted"): ServiceStatus => ({
  mode: "manual",
  schedule: {
    state: "ok",
    fixtures: 380,
    lastAttemptAt: "2026-10-29T18:00:00.000Z",
    lastSuccessAt: "2026-10-29T18:00:00.000Z",
    nextAttemptAt: "2026-10-29T19:00:00.000Z",
    error: null,
  },
  collection: {
    state,
    halt: state === "halted" ? { httpStatus: 429, source: "schedule E2026", at: "2026-10-29T18:01:00.000Z" } : null,
    limit: 12,
    collecting: ["E2026:48"],
    excluded: [],
  },
  window: null,
  maxTrackingHours: null,
  next: null,
});

test("a stream gets the service status after the game list, whether it stays open or ends", async () => {
  const open = await serve("open");
  const finished = await serve("finished");
  try {
    open.state.status = status("running");
    finished.state.status = status("running");
    const a = await openStream(open.base, "E2026:48");
    await within(a.first("status"), "no status on open");
    assert.deepEqual(a.events.map((e) => e.event), ["snapshot", "games", "status"]);
    assert.deepEqual(a.events[2].data, status("running"));
    a.close();
    const b = await openStream(finished.base, "E2026:48");
    await within(b.ended, "the finished stream did not close");
    assert.deepEqual(b.events.map((e) => e.event), ["snapshot", "games", "status", "end"]);
  } finally {
    await open.stop();
    await finished.stop();
  }
});

test("pushStatus sends the status once when it changes, and nothing while it stays the same", async () => {
  const s = await serve("open");
  try {
    s.state.status = status("running");
    const stream = await openStream(s.base, "E2026:48");
    await within(stream.first("status"), "no status on open");
    const count = () => stream.events.filter((e) => e.event === "status").length;
    s.events.pushStatus();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(count(), 1, "unchanged: nothing sent");
    s.state.status = status("halted");
    s.events.pushStatus();
    const pushed = await within(stream.next<ServiceStatus>("status"), "no status after a change");
    assert.equal(pushed.collection.state, "halted");
    s.events.pushStatus();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(count(), 2, "sent once per change");
    stream.close();
  } finally {
    await s.stop();
  }
});

test("an expired game's stream gets the state once, then end with reason expired, and closes", async () => {
  const s = await serve("expired");
  try {
    const stream = await openStream(s.base, "E2026:48");
    await within(stream.ended, "the stream did not close");
    assert.deepEqual(stream.events.map((e) => e.event), ["snapshot", "games", "end"]);
    assert.deepEqual(stream.events[2].data as StreamEnd, { reason: "expired" });
    assert.match(s.lines.join("\n"), /stream 1 ended E2026:48 \(expired\)/);
  } finally {
    await s.stop();
  }
});

test("a push that expires the game ends its open streams with reason expired", async () => {
  const s = await serve("open");
  try {
    const a = await openStream(s.base, "E2026:48");
    await within(a.first("snapshot"), "no snapshot");
    s.state.window = "expired";
    s.events.broadcast(s.store);
    await within(a.ended, "the stream did not close");
    assert.deepEqual(a.events.at(-1)!.data, { reason: "expired" });
    assert.equal(s.events.count(), 0);
  } finally {
    await s.stop();
  }
});

test("sync() after a game is added pushes the list, and a stream on the new game opens", async () => {
  const s = await serve("open");
  try {
    const a = await openStream(s.base, "E2026:48");
    await within(a.first("games"), "no list on open");
    const before = s.events.size();
    s.stores.push(new GameStore("E2026", "49", "live"));
    s.events.sync();
    const list = await within(a.next<GameListing[]>("games"), "no list after the addition");
    assert.deepEqual(list.map((g) => g.key), ["E2026:48", "E2026:49"]);
    assert.deepEqual(s.events.size(), { viewers: before.viewers + 1, delivered: before.delivered + 1 });
    const b = await openStream(s.base, "E2026:49");
    assert.equal(b.status, 200);
    await within(b.first("snapshot"), "no snapshot for the added game");
    s.events.sync();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(a.events.filter((e) => e.event === "games").length, 2, "an unchanged list is not sent again");
    a.close();
    b.close();
  } finally {
    await s.stop();
  }
});

test("sync() after a game is removed closes its streams without end; a new request gets 404 with the list", async () => {
  const s = await serve("open");
  try {
    const baseline = s.events.size();
    const extra = new GameStore("E2026", "49", "live");
    s.stores.push(extra);
    s.events.sync();
    const a = await openStream(s.base, "E2026:49");
    await within(a.first("snapshot"), "no snapshot");
    s.stores.splice(s.stores.indexOf(extra), 1);
    s.events.sync();
    await within(a.ended, "the removed game's stream did not close");
    assert.ok(!a.events.some((e) => e.event === "end"), "closed without end, so EventSource reconnects");
    assert.match(s.lines.join("\n"), /stream \d+ closed E2026:49 \(removed\)/);
    assert.equal(s.events.count(), 0);
    assert.deepEqual(s.events.size(), baseline, "both maps back to their size");
    const response = await fetch(`${s.base}/api/games/E2026/49/events`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "Unknown game", games: [{ key: "E2026:48" }] });
    s.events.broadcast(extra);
    assert.deepEqual(s.events.size(), baseline, "broadcast of a removed game is a no-op");
  } finally {
    await s.stop();
  }
});
