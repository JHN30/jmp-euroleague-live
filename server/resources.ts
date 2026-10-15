import { monitorEventLoopDelay } from "node:perf_hooks";

export type ResourceSample = {
  rss: number;
  heapUsed: number;
  heapTotal: number;
  /** Process CPU time (user + system) since start, in microseconds. */
  cpuMicros: number;
  loopP99Ms: number;
  loopMaxMs: number;
};
export type Sampler = { sample(): ResourceSample; resetLoop(): void };

/** Samples this Node process; the event loop histogram covers the time since the last reset. */
export function processSampler(): Sampler {
  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  const ms = (ns: number) => (Number.isFinite(ns) ? ns / 1e6 : 0);
  return {
    sample() {
      const memory = process.memoryUsage();
      const cpu = process.cpuUsage();
      return {
        rss: memory.rss,
        heapUsed: memory.heapUsed,
        heapTotal: memory.heapTotal,
        cpuMicros: cpu.user + cpu.system,
        loopP99Ms: ms(histogram.percentile(99)),
        loopMaxMs: ms(histogram.max),
      };
    },
    resetLoop() {
      histogram.reset();
    },
  };
}

export const formatBytes = (n: number) =>
  n < 1e3 ? `${n}B` : n < 1e6 ? `${(n / 1e3).toFixed(1)}kB` : n < 1e9 ? `${(n / 1e6).toFixed(1)}MB` : `${(n / 1e9).toFixed(1)}GB`;

export const formatDuration = (ms: number) => {
  const minutes = Math.floor(ms / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60}m` : `${minutes}m ${Math.floor((ms % 60_000) / 1000)}s`;
};

// CPU time over wall time, as a percentage of one core; above 100% means more than one core was busy.
const cpuPercent = (cpuMicros: number, wallMs: number) => (wallMs > 0 ? (cpuMicros / (wallMs * 1000)) * 100 : 0);

/** Run counters and process samples for the periodic RESOURCES line and the shutdown summary. */
export class ResourceMonitor {
  private intervalRequests = 0;
  private intervalBytes = 0;
  private totalRequests = 0;
  private totalBytes = 0;
  private logBytes = 0;
  private recordingBytes = 0;
  private snapshots = 0;
  private peakRss: number;
  private maxLoopMs = 0;
  private readonly startAt: number;
  private readonly startCpu: number;
  private lastAt: number;
  private lastCpu: number;

  constructor(
    private readonly sampler: Sampler = processSampler(),
    private readonly now: () => number = Date.now,
  ) {
    const first = sampler.sample();
    this.startAt = this.lastAt = now();
    this.startCpu = this.lastCpu = first.cpuMicros;
    this.peakRss = first.rss;
  }

  countRequest(bytes: number) {
    this.intervalRequests++;
    this.totalRequests++;
    this.intervalBytes += bytes;
    this.totalBytes += bytes;
  }

  addLogBytes(n: number) {
    this.logBytes += n;
  }

  addRecordingBytes(n: number, snapshot: boolean) {
    this.recordingBytes += n;
    if (snapshot) this.snapshots++;
  }

  private written() {
    return `written log ${formatBytes(this.logBytes)} rec ${formatBytes(this.recordingBytes)} (${this.snapshots} snapshots)`;
  }

  /** The periodic line; starts a new interval for CPU, event loop delay, and upstream counts. */
  line(viewers: number) {
    const s = this.sampler.sample();
    const at = this.now();
    const cpu = cpuPercent(s.cpuMicros - this.lastCpu, at - this.lastAt);
    this.peakRss = Math.max(this.peakRss, s.rss);
    this.maxLoopMs = Math.max(this.maxLoopMs, s.loopMaxMs);
    const text =
      `${new Date(at).toISOString()} RESOURCES rss ${formatBytes(s.rss)} ` +
      `heap ${(s.heapUsed / 1e6).toFixed(1)}/${(s.heapTotal / 1e6).toFixed(1)}MB cpu ${cpu.toFixed(1)}% ` +
      `loop p99 ${Math.round(s.loopP99Ms)}ms max ${Math.round(s.loopMaxMs)}ms | ` +
      `upstream ${this.intervalRequests} req ${formatBytes(this.intervalBytes)} | viewers ${viewers} | ${this.written()}`;
    this.sampler.resetLoop();
    this.intervalRequests = 0;
    this.intervalBytes = 0;
    this.lastAt = at;
    this.lastCpu = s.cpuMicros;
    return text;
  }

  /** The whole-run line printed on shutdown. */
  summary() {
    const s = this.sampler.sample();
    const at = this.now();
    this.peakRss = Math.max(this.peakRss, s.rss);
    this.maxLoopMs = Math.max(this.maxLoopMs, s.loopMaxMs);
    const cpu = cpuPercent(s.cpuMicros - this.startCpu, at - this.startAt);
    return (
      `${new Date(at).toISOString()} RESOURCES SUMMARY ${formatDuration(at - this.startAt)} run | ` +
      `upstream ${this.totalRequests} req ${formatBytes(this.totalBytes)} | cpu avg ${cpu.toFixed(1)}% | ` +
      `peak rss ${formatBytes(this.peakRss)} | loop max ${Math.round(this.maxLoopMs)}ms | ${this.written()}`
    );
  }
}
