import type { ReactNode } from "react";
import { endpoints, type CollectionState, type GameState,type ServiceStatus, type SourceCheck, type SourceState } from "../../../shared/model.ts";
import { phaseLabels, stamp } from "../lib/format.ts";
import { isStale, problemCount, type CheckResult, type DataCheck } from "../lib/health.ts";
import { hourMinute } from "../lib/status.ts";
import { boxTableClass, compactTdClass, compactThClass } from "../lib/styles.ts";
import { Panel } from "./ui.tsx";

const SLOW_MS = 2000;

const statusTone: Record<SourceState["status"], string> = {
  ok: "bg-success/15 text-success",
  empty: "bg-warning/15 text-warning",
  error: "bg-error/15 text-error",
  blocked: "bg-error/25 text-error",
  waiting: "bg-base-300 text-base-content/70",
};

const markTone: Record<SourceCheck["outcome"], string> = {
  changed: "bg-success",
  unchanged: "bg-base-content/30",
  empty: "bg-warning",
  error: "bg-error",
  blocked: "bg-base-content",
};

const resultMark: Record<CheckResult, { mark: string; label: string; tone: string }> = {
  pass: { mark: "✓", label: "pass", tone: "text-success" },
  warn: { mark: "!", label: "warning", tone: "text-warning" },
  none: { mark: "–", label: "no data", tone: "text-base-content/60" },
};

/** "12s", "4m", "2h" from now to `time`, with "ago" or "in"; "—" without a time. */
function age(time: string | null, now: number) {
  if (!time) return "—";
  const seconds = Math.round((Date.parse(time) - now) / 1000),
    s = Math.abs(seconds);
  const span = s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
  return seconds > 0 ? `in ${span}` : seconds < 0 ? `${span} ago` : "now";
}

const left = (cls: string) => cls.replace("text-right", "text-left");

/** One age cell: the age in the cell, the full time in its `title`. */
function AgeCell({ time, now }: { time: string | null; now: number }) {
  return (
    <td className={compactTdClass} title={time ? stamp(time) : ""}>
      {age(time, now)}
    </td>
  );
}

/** The latest checks as small marks, oldest on the left; each names its outcome and time. */
function History({ recent }: { recent: SourceCheck[] }) {
  return (
    <span className="flex items-center gap-px" data-testid="source-history">
      {recent.map((c, i) => {
        const label = `${c.outcome}, ${stamp(c.at)}`;
        return (
          <span
            key={i}
            role="img"
            aria-label={label}
            title={label}
            data-outcome={c.outcome}
            className={`inline-block h-3.5 w-1.5 rounded-[1px] ${markTone[c.outcome]}`}
          />
        );
      })}
    </span>
  );
}

function EndpointTable({ game, reference, now }: { game: GameState; reference: number; now: number }) {
  const headings = ["Endpoint", "Status", "HTTP", "Checked", "Valid", "Changed", "Next", "Time", "Failures", "Last 30", "Details"];
  return (
    <Panel>
      <h3 className="mb-1.5 text-sm font-bold tracking-tight">Endpoints</h3>
      <div className="overflow-x-auto">
        <table className={boxTableClass} data-testid="sources-table">
          <thead>
            <tr>
              {headings.map((c) => (
                <th key={c} className={c === "Details" || c === "Last 30" ? left(compactThClass) : compactThClass}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {endpoints.map((ep) => {
              const s = game.sources[ep];
              const stale = isStale(s, reference);
              const tint = s.status === "error" || s.status === "blocked" ? "bg-error/10" : s.status !== "ok" || stale ? "bg-warning/10" : "";
              const next = game.halted ? null : s.nextCheckAt;
              return (
                <tr key={ep} className={`h-7 ${tint}`} data-endpoint={ep}>
                  <td className={`${compactTdClass} font-semibold`}>{ep}</td>
                  <td className={compactTdClass}>
                    <span
                      className={`inline-block rounded-full px-2 py-px text-[0.65rem] font-extrabold uppercase tracking-wide ${statusTone[s.status]}`}
                    >
                      {s.status}
                      {stale ? " · stale" : ""}
                    </span>
                  </td>
                  <td className={compactTdClass}>{s.httpStatus ?? "—"}</td>
                  <AgeCell time={s.checkedAt} now={now} />
                  <AgeCell time={s.validAt} now={now} />
                  <AgeCell time={s.changedAt} now={now} />
                  {game.halted ? <td className={compactTdClass}>stopped</td> : <AgeCell time={next} now={now} />}
                  <td className={`${compactTdClass} ${s.ms !== null && s.ms > SLOW_MS ? "font-semibold text-warning" : ""}`}>
                    {s.ms === null ? "—" : `${s.ms.toLocaleString("en-GB")} ms`}
                  </td>
                  <td className={compactTdClass} title="Failures in a row · failed checks since the server started">
                    {s.failures} · {s.failed}
                  </td>
                  <td className={left(compactTdClass)}>
                    <History recent={s.recent} />
                  </td>
                  <td
                    className={`${left(compactTdClass)} max-w-64 truncate text-base-content/70`}
                    title={s.error ?? undefined}
                  >
                    {s.error || (s.status === "ok" ? "Valid response" : "Waiting for first response")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.7rem] text-base-content/65">
        {(Object.keys(markTone) as SourceCheck["outcome"][]).map((o) => (
          <span key={o} className="inline-flex items-center gap-1">
            <i className={`inline-block h-3 w-1.5 rounded-[1px] ${markTone[o]}`} aria-hidden="true" />
            {o}
          </span>
        ))}
        <span>Ages: hover for the time · Time: latest response</span>
      </p>
    </Panel>
  );
}

function DataChecks({ checks }: { checks: DataCheck[] }) {
  return (
    <Panel>
      <h3 className="mb-1.5 text-sm font-bold tracking-tight">Data checks</h3>
      <ul className="grid gap-0.5 text-xs" data-testid="data-checks">
        {checks.map((c) => {
          const r = resultMark[c.result];
          return (
            <li key={c.name} className="flex min-w-0 items-baseline gap-2" data-check={c.name} data-result={c.result}>
              <span className={`w-3 shrink-0 text-center font-bold ${r.tone}`} role="img" aria-label={r.label} title={r.label}>
                {r.mark}
              </span>
              <span className="shrink-0 font-semibold">{c.name}</span>
              <span className="min-w-0 flex-1 truncate text-right text-base-content/70" title={c.values}>
                {c.values}
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Pair({ label, children, tone = "" }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <>
      <dt className="text-base-content/65">{label}</dt>
      <dd className={`min-w-0 truncate font-medium ${tone}`}>{children}</dd>
    </>
  );
}

function Service({ status, connected }: { status: ServiceStatus | null; connected: boolean }) {
  const schedule = status?.schedule ?? null;
  const collection = status?.collection;
  const halt = collection?.halt ?? null;
  const list = (keys: string[]) => (keys.length ? keys.join(", ") : "none");
  return (
    <Panel>
      <h3 className="mb-1.5 text-sm font-bold tracking-tight">Service</h3>
      {!status || !collection ? (
        <p className="text-xs text-base-content/65">Status not received yet.</p>
      ) : (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]" data-testid="service-panel">
          <Pair label="Mode">{status.mode}</Pair>
          <Pair label="Stream" tone={connected ? "" : "text-warning"}>
            {connected ? "connected" : "not connected"}
          </Pair>
          <Pair label="Schedule" tone={schedule?.state === "retrying" ? "text-warning" : ""}>
            {schedule ? `${schedule.state}${schedule.fixtures !== null ? ` · ${schedule.fixtures} fixtures` : ""}` : "not read"}
          </Pair>
          <Pair label="Last read">{schedule?.lastSuccessAt ? stamp(schedule.lastSuccessAt) : "—"}</Pair>
          <Pair label="Next read">{schedule?.nextAttemptAt ? stamp(schedule.nextAttemptAt) : "—"}</Pair>
          <Pair label="Collection" tone={collection.state === "halted" ? "text-error" : ""}>
            {collection.state}
            {halt ? ` · HTTP ${halt.httpStatus} from ${halt.source} at ${stamp(halt.at)}` : ""}
          </Pair>
          <Pair label="Collecting">
            <span title={list(collection.collecting)}>
              {collection.collecting.length} of {collection.limit}
              {collection.collecting.length ? ` · ${list(collection.collecting)}` : ""}
            </span>
          </Pair>
          <Pair label="Excluded">
            <span title={list(collection.excluded)}>{list(collection.excluded)}</span>
          </Pair>
          <Pair label="Window">{status.window ? `${hourMinute(status.window.from)} – ${hourMinute(status.window.to)}` : "—"}</Pair>
          <Pair label="Max tracking">{status.maxTrackingHours ? `${status.maxTrackingHours} h` : "none"}</Pair>
          {schedule?.error && (
            <Pair label="Schedule error" tone="text-warning">
              <span title={schedule.error}>{schedule.error}</span>
            </Pair>
          )}
        </dl>
      )}
    </Panel>
  );
}

export function SourceHealthTab({
  game,
  checks,
  reference,
  now,
  status,
  connected,
  collection,
}: {
  game: GameState;
  checks: DataCheck[];
  reference: number;
  now: number;
  status: ServiceStatus | null;
  connected: boolean;
  /** Where the game is in live collection, from the game list. */
  collection?: CollectionState;
}) {
  const live = game.mode === "live";
  const problems = problemCount(game, reference, checks);
  return (
    <div className="grid gap-2" data-testid="source-health">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/70" data-testid="health-summary">
        <b className={`font-bold ${problems ? "text-warning" : "text-success"}`}>
          {problems ? `${problems} problem${problems === 1 ? "" : "s"}` : "All clear"}
        </b>
        {game.halted && <b className="font-bold text-error">Polling halted</b>}
        <span>{phaseLabels[game.phase]}</span>
        {live ? (
          <>
            {collection && <span>Collection {collection}</span>}
            <span>Revision {game.revision}</span>
            <span>Source time {stamp(game.sourceTime)}</span>
            <span>Clock as reported</span>
          </>
        ) : (
          <span>
            Recorded clock · Recorded at{" "}
            <b className="font-semibold text-base-content" data-testid="recorded-at">
              {stamp(game.sourceTime)}
            </b>
          </span>
        )}
      </p>
      {live ? (
        <div className="grid min-w-0 gap-2 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <EndpointTable game={game} reference={reference} now={now} />
          <div className="grid content-start gap-2">
            <DataChecks checks={checks} />
            <Service status={status} connected={connected} />
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 gap-2 xl:grid-cols-2">
          <DataChecks checks={checks} />
          <Service status={status} connected={connected} />
        </div>
      )}
      <details className="panel px-3 py-2 text-xs">
        <summary className="cursor-pointer font-semibold">How polling works</summary>
        <div className="mt-2 max-w-3xl space-y-2 leading-relaxed text-base-content/70">
          <p>
            200 with an empty body is a source condition, not a zero score. The interface keeps the previous valid
            response. A game-end event enters “Finalizing”; Header confirms the completed state.
          </p>
          <p>
            Points currently contains {game.data.points?.length ?? 0} recorded attempts, including free throws.
            ShootingGraphic supplies scoring breakdowns.
          </p>
          <p>
            Core feeds poll at the configured interval; supplementary feeds at twice that interval. Empty bodies and
            failures back off per endpoint (doubling, up to 16× or five minutes), so pregame checks are sparse; Next
            shows when each endpoint is due. 403/429 stops all polling. Final games continue for a ten-minute
            correction window. Games with a known start time are not polled until five minutes before it; their Next
            shows that opening time.
          </p>
        </div>
      </details>
    </div>
  );
}
