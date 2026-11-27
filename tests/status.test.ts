import { test } from "node:test";
import assert from "node:assert/strict";
import { hourMinute, NO_GAMES, serviceMessage } from "../frontend/src/lib/status.ts";
import type { ScheduleStatus, ServiceStatus } from "../shared/model.ts";

const schedule = (state: ScheduleStatus["state"], next: string | null = "2026-11-10T19:05:00.000Z"): ScheduleStatus => ({
  state,
  fixtures: state === "loading" ? null : 380,
  lastAttemptAt: state === "loading" ? null : "2026-11-10T19:04:00.000Z",
  lastSuccessAt: state === "ok" ? "2026-11-10T19:04:00.000Z" : null,
  nextAttemptAt: next,
  error: state === "retrying" ? "HTTP 503" : null,
});
const service = (s: ScheduleStatus | null, halted = false, mode: ServiceStatus["mode"] = "manual"): ServiceStatus => ({
  mode,
  schedule: s,
  collection: {
    state: halted ? "halted" : "running",
    halt: halted ? { httpStatus: 429, source: "schedule E2026", at: "2026-11-10T19:02:00.000Z" } : null,
    limit: 12,
    collecting: [],
    excluded: [],
  },
  window: null,
  maxTrackingHours: null,
  next: null,
});
const haltText = "Live data is unavailable right now. Scores shown are the last ones received.";

test("a halt is an error alert in plain words, with or without games", () => {
  assert.deepEqual(serviceMessage(service(schedule("ok"), true), 2), {
    alert: { tone: "error", text: haltText },
    panel: null,
  });
  assert.deepEqual(serviceMessage(service(null, true), 0), {
    alert: { tone: "error", text: haltText },
    panel: "No live games right now.",
  });
});

test("a halt wins over a schedule retry", () => {
  assert.equal(serviceMessage(service(schedule("retrying"), true), 1).alert!.tone, "error");
});

test("a retry is a warning with the next attempt but not the error, and with no games a panel", () => {
  const text = `Today's games can't be loaded right now. Trying again at ${hourMinute("2026-11-10T19:05:00.000Z")}.`;
  assert.deepEqual(serviceMessage(service(schedule("retrying")), 3), { alert: { tone: "warning", text }, panel: null });
  assert.deepEqual(serviceMessage(service(schedule("retrying")), 0), {
    alert: { tone: "warning", text },
    panel: "Loading today's games…",
  });
  assert.deepEqual(serviceMessage(service(schedule("retrying", null)), 1).alert, {
    tone: "warning",
    text: "Today's games can't be loaded right now.",
  });
});

test("loading with no games shows the schedule panel; loading with games, ok, playback, and no status show nothing", () => {
  assert.deepEqual(serviceMessage(service(schedule("loading", null)), 0), {
    alert: null,
    panel: "Loading today's games…",
  });
  const none = { alert: null, panel: null };
  assert.deepEqual(serviceMessage(service(schedule("loading", null)), 2), none);
  assert.deepEqual(serviceMessage(service(schedule("ok")), 0), none);
  assert.deepEqual(serviceMessage({ ...service(null), mode: "playback" }, 1), none);
  assert.deepEqual(serviceMessage(null, 0), none);
});

test("hourMinute gives local HH:MM", () => {
  assert.match(hourMinute("2026-11-10T19:05:00.000Z"), /^\d\d:\d\d$/);
});

test("--auto with a read schedule and no games shows the no-games panel; manual and playback do not", () => {
  const empty = NO_GAMES;
  assert.equal(empty, "No games today.", "the panel's text when the schedule has no later game");
  assert.deepEqual(serviceMessage(service(schedule("ok"), false, "auto"), 0), { alert: null, panel: empty });
  assert.deepEqual(serviceMessage(service(schedule("ok"), false, "auto"), 2), { alert: null, panel: null });
  assert.deepEqual(serviceMessage(service(schedule("ok")), 0), { alert: null, panel: null });
  assert.deepEqual(serviceMessage(service(null, false, "playback"), 0), { alert: null, panel: null });
  assert.equal(serviceMessage(service(schedule("loading"), false, "auto"), 0).panel, "Loading today's games…");
  assert.equal(serviceMessage(service(schedule("retrying", "2026-11-10T19:05:00.000Z"), false, "auto"), 0).panel, "Loading today's games…");
});

test("on standby the page says live games will appear, with no alert, whatever the schedule says", () => {
  const standby = (s: ScheduleStatus | null): ServiceStatus => ({ ...service(s, false, "auto"), collection: { ...service(s).collection, state: "standby" } });
  for (const s of [schedule("loading"), schedule("retrying"), null])
    assert.deepEqual(serviceMessage(standby(s), 0), { alert: null, panel: "Live games will appear shortly." });
  assert.deepEqual(serviceMessage(standby(schedule("loading")), 1), { alert: null, panel: null });
});

test("no message uses internal words: HTTP codes, sources, polling, instances, or upstream", () => {
  const states: ServiceStatus[] = [
    service(schedule("ok"), true),
    service(null, true),
    service(schedule("retrying")),
    service(schedule("retrying", null)),
    service(schedule("loading", null)),
    service(schedule("ok"), false, "auto"),
    { ...service(schedule("loading"), false, "auto"), collection: { ...service(null).collection, state: "standby" } },
  ];
  for (const s of states)
    for (const count of [0, 2]) {
      const m = serviceMessage(s, count);
      for (const text of [m.alert?.text, m.panel])
        if (text) assert.doesNotMatch(text, /HTTP|d{3}|polling|schedule E|Upstream|instance/i, text);
    }
});
