import { test } from "node:test";
import assert from "node:assert/strict";
import { ResourceMonitor, formatBytes, formatDuration, type ResourceSample, type Sampler } from "../backend/src/resources.ts";

const start = Date.parse("2026-10-16T17:00:00Z");

// A scripted process: each sample() returns the next queued sample; the clock is set by the test.
function scripted(samples: Partial<ResourceSample>[]) {
  let clock = start,
    resets = 0;
  const base: ResourceSample = { rss: 80e6, heapUsed: 30e6, heapTotal: 45e6, cpuMicros: 0, loopP99Ms: 10, loopMaxMs: 20 };
  const sampler: Sampler = {
    sample: () => ({ ...base, ...(samples.shift() ?? {}) }),
    resetLoop: () => void resets++,
  };
  return { sampler, now: () => clock, advance: (ms: number) => (clock += ms), resets: () => resets };
}

test("formats sizes and durations", () => {
  assert.equal(formatBytes(950), "950B");
  assert.equal(formatBytes(6_100), "6.1kB");
  assert.equal(formatBytes(85_240_000), "85.2MB");
  assert.equal(formatBytes(1_200_000_000), "1.2GB");
  assert.equal(formatDuration(65_000), "1m 5s");
  assert.equal(formatDuration(2 * 3_600_000 + 14 * 60_000 + 30_000), "2h14m");
});

test("periodic line reports the interval and resets interval counters while run totals grow", () => {
  const p = scripted([
    { cpuMicros: 0 },
    { rss: 85_240_000, heapUsed: 31_000_000, heapTotal: 45_600_000, cpuMicros: 1_080_000, loopP99Ms: 12.4, loopMaxMs: 30.2 },
    { rss: 82_000_000, cpuMicros: 1_680_000 },
  ]);
  const m = new ResourceMonitor(p.sampler, p.now);
  for (let i = 0; i < 34; i++) m.countRequest(12_132);
  m.addLogBytes(6_100);
  m.addRecordingBytes(200_000, true);
  m.addRecordingBytes(20_300, false);
  p.advance(60_000);
  assert.equal(
    m.line(2),
    "2026-10-16T17:01:00.000Z RESOURCES rss 85.2MB heap 31.0/45.6MB cpu 1.8% loop p99 12ms max 30ms | upstream 34 req 412.5kB | viewers 2 | written log 6.1kB rec 220.3kB (1 snapshots)",
  );
  assert.equal(p.resets(), 1);
  m.countRequest(500);
  p.advance(60_000);
  const second = m.line(0);
  assert.match(second, /cpu 1\.0% .*\| upstream 1 req 500B \| viewers 0 \| written log 6\.1kB rec 220\.3kB \(1 snapshots\)$/);
});

test("CPU can exceed one core and is not clamped", () => {
  const p = scripted([{ cpuMicros: 0 }, { cpuMicros: 15_000_000 }]);
  const m = new ResourceMonitor(p.sampler, p.now);
  p.advance(10_000);
  assert.match(m.line(0), / cpu 150\.0% /);
});

test("summary covers the whole run with peak memory and worst event loop delay", () => {
  const p = scripted([
    { rss: 70e6, cpuMicros: 0 },
    { rss: 96_400_000, cpuMicros: 600_000, loopMaxMs: 45 },
    { rss: 75e6, cpuMicros: 1_200_000, loopMaxMs: 5 },
  ]);
  const m = new ResourceMonitor(p.sampler, p.now);
  m.countRequest(1_000);
  m.countRequest(2_000);
  m.addLogBytes(1_234);
  m.addRecordingBytes(5_000, true);
  p.advance(30_000);
  m.line(1);
  p.advance(45_000);
  assert.equal(
    m.summary(),
    "2026-10-16T17:01:15.000Z RESOURCES SUMMARY 1m 15s run | upstream 2 req 3.0kB | cpu avg 1.6% | peak rss 96.4MB | loop max 45ms | written log 1.2kB rec 5.0kB (1 snapshots)",
  );
});

test("the recorder counts exactly the bytes and snapshots it writes", async () => {
  const { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { Recorder } = await import("../backend/src/recorder.ts");
  const dir = mkdtempSync(join(tmpdir(), "jmp-recorder-"));
  try {
    const seen: [number, boolean][] = [];
    const r = new Recorder(dir, (bytes, snapshot) => seen.push([bytes, snapshot]));
    const result = (body: string | null, error: string | null = null) => ({
      outcome: "changed" as const, httpStatus: 200, durationMs: 5, bytes: body?.length ?? 0, completedAt: start,
      body, error, age: "", etag: "", cacheControl: "",
    });
    r.record("header", result('{"ScoreA":"1","Name":"Žalgiris"}'));
    r.record("header", result('{"ScoreA":"1","Name":"Žalgiris"}'));
    r.record("header", result(null, "Empty response body"));
    r.record("header", result('{"ScoreA":"3","Name":"Žalgiris"}'));
    const files = [join(dir, "observations.csv"), ...readdirSync(join(dir, "snapshots")).map((f) => join(dir, "snapshots", f))];
    const onDisk = files.reduce((sum, f) => sum + statSync(f).size, 0);
    assert.equal(r.bytesWritten, onDisk);
    assert.equal(r.snapshots, 2);
    assert.equal(seen.reduce((sum, [b]) => sum + b, 0), onDisk);
    assert.equal(seen.filter(([, s]) => s).length, 2);
    assert.equal(readFileSync(files[0], "utf8").trim().split("\n").length, 5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
