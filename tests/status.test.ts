import { test } from "node:test";
import assert from "node:assert/strict";
import { hourMinute, serviceMessage } from "../frontend/src/lib/status.ts";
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
});
const haltText = `Upstream access restricted: HTTP 429 from schedule E2026 at ${hourMinute("2026-11-10T19:02:00.000Z")}. All polling has stopped until the service is restarted.`;

test("a halt is an error alert with its status, source, and time, with or without games", () => {
  assert.deepEqual(serviceMessage(service(schedule("ok"), true), 2), {
    alert: { tone: "error", text: haltText },
    panel: null,
  });
  assert.deepEqual(serviceMessage(service(null, true), 0), {
    alert: { tone: "error", text: haltText },
    panel: "No games are being collected.",
  });
});

test("a halt wins over a schedule retry", () => {
  assert.equal(serviceMessage(service(schedule("retrying"), true), 1).alert!.tone, "error");
});

test("a retry is a warning with the error and the next attempt, and with no games a panel", () => {
  const text = `Schedule unavailable (HTTP 503); retrying at ${hourMinute("2026-11-10T19:05:00.000Z")}.`;
  assert.deepEqual(serviceMessage(service(schedule("retrying")), 3), { alert: { tone: "warning", text }, panel: null });
  assert.deepEqual(serviceMessage(service(schedule("retrying")), 0), {
    alert: { tone: "warning", text },
    panel: "No fixtures known yet.",
  });
  assert.deepEqual(serviceMessage(service(schedule("retrying", null)), 1).alert, {
    tone: "warning",
    text: "Schedule unavailable (HTTP 503).",
  });
});

test("loading with no games shows the schedule panel; loading with games, ok, playback, and no status show nothing", () => {
  assert.deepEqual(serviceMessage(service(schedule("loading", null)), 0), {
    alert: null,
    panel: "Reading the season schedule…",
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
  const empty = "No games in the last 12 hours or the next 24 hours.";
  assert.deepEqual(serviceMessage(service(schedule("ok"), false, "auto"), 0), { alert: null, panel: empty });
  assert.deepEqual(serviceMessage(service(schedule("ok"), false, "auto"), 2), { alert: null, panel: null });
  assert.deepEqual(serviceMessage(service(schedule("ok")), 0), { alert: null, panel: null });
  assert.deepEqual(serviceMessage(service(null, false, "playback"), 0), { alert: null, panel: null });
  assert.equal(serviceMessage(service(schedule("loading"), false, "auto"), 0).panel, "Reading the season schedule…");
  assert.equal(serviceMessage(service(schedule("retrying", "2026-11-10T19:05:00.000Z"), false, "auto"), 0).panel, "No fixtures known yet.");
});

test("on standby the page says another instance is collecting, with no alert, whatever the schedule says", () => {
  const standby = (s: ScheduleStatus | null): ServiceStatus => ({ ...service(s, false, "auto"), collection: { ...service(s).collection, state: "standby" } });
  for (const s of [schedule("loading"), schedule("retrying"), null])
    assert.deepEqual(serviceMessage(standby(s), 0), { alert: null, panel: "Another instance is collecting. This one takes over when it stops." });
  assert.deepEqual(serviceMessage(standby(schedule("loading")), 1), { alert: null, panel: null });
});
