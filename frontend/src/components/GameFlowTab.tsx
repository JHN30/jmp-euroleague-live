import type { ReactNode } from "react";
import type { GameState, Play, TeamBox } from "../../../shared/model.ts";
import { useElementSize } from "../element-size.ts";
import { flowAxis, gameFlow, runLabelSides, type FlowMoment, type GameFlow } from "../lib/flow.ts";
import { gameTime } from "../lib/format.ts";
import { readable } from "../lib/overview.ts";
import { periodNumber, periodPlayed } from "../lib/quarters.ts";
import { currentPeriod, currentScore, reconcileBox } from "../lib/scoring.ts";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

type Teams = { names: [string, string]; codes: [string, string] };
const tones = ["text-primary", "text-secondary"] as const;
const badges = ["bg-primary/15 text-primary", "bg-secondary/15 text-secondary"] as const;
const sides = ["home", "away"] as const;

const when = (m: FlowMoment) => `${m.period} ${m.clock} · ${m.score[0]}-${m.score[1]}`;

/** One cell of the summary strip: a label, a big value, and a detail line (kept one line tall even when empty). */
function Cell({ label, title, value, mark, detail }: { label: ReactNode; title: string; value: ReactNode; mark?: ReactNode; detail?: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs font-bold text-base-content/65" title={title}>
        {label}
      </p>
      <div className="mt-1 flex items-center gap-1.5">
        <p className="text-2xl font-black leading-none tabular-nums" data-testid="flow-value">
          {value}
        </p>
        {mark}
      </div>
      <p className="mt-1 min-h-4 truncate text-xs text-base-content/60">{detail}</p>
    </div>
  );
}

/** Lead changes, ties, and each team's biggest lead and best run in one strip: six across from `lg`. */
function SummaryStrip({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  const started = flow.points.length > 1;
  const code = (i: number) => <b className={tones[i]}>{teams.codes[i]}</b>;
  return (
    <Panel>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="flow-strip">
        <Cell label="Lead changes" title="Lead changes" value={started ? flow.changes : "—"} />
        <Cell label="Ties" title="Ties" value={started ? flow.ties : "—"} />
        {flow.leads.map((lead, i) => (
          <Cell
            key={`lead-${i}`}
            label={<>{code(i)} biggest lead</>}
            title={`${teams.names[i]} biggest lead`}
            value={lead ? `+${lead.size}` : "—"}
            detail={lead ? when(lead) : started ? "Never led" : ""}
          />
        ))}
        {flow.runs.map((run, i) => (
          <Cell
            key={`run-${i}`}
            label={<>{code(i)} best run</>}
            title={`${teams.names[i]} best run`}
            value={run ? `${run.size}-0` : "—"}
            mark={
              run &&
              run === flow.longest && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none ${badges[i]}`} data-testid="longest-run">
                  Longest
                </span>
              )
            }
            detail={run ? when(run) : started ? "No run yet" : ""}
          />
        ))}
      </div>
    </Panel>
  );
}

/** Home led, tied, and away led as one split bar, with the times beneath. */
function TimeLeading({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  const { home, away, tied } = flow.leading;
  const total = home + away + tied;
  if (!total) return null;
  return (
    <div className="mb-2 text-xs text-base-content/65" data-testid="time-leading">
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        <i className="bg-primary" style={{ width: `${(home / total) * 100}%` }} />
        <i className="bg-base-content/30" style={{ width: `${(tied / total) * 100}%` }} />
        <i className="bg-secondary" style={{ width: `${(away / total) * 100}%` }} />
      </div>
      <p className="mt-1 flex flex-wrap justify-between gap-x-3">
        <span>
          <b className="text-primary">{teams.codes[0]}</b> led {gameTime(home)}
        </span>
        <span>Tied {gameTime(tied)}</span>
        <span>
          <b className="text-secondary">{teams.codes[1]}</b> led {gameTime(away)}
        </span>
      </p>
    </div>
  );
}

/** Period dividers and labels across the game length: 10-minute quarters, then 5-minute overtimes. */
function periods(length: number) {
  const out: { label: string; key: string; n: number; from: number; to: number }[] = [];
  for (let n = 1, from = 0; from < length; n++) {
    const to = n <= 4 ? n * 600 : 2400 + (n - 4) * 300;
    out.push({ label: n <= 4 ? `Q${n}` : `OT${n - 4}`, key: n <= 4 ? `Quarter${n}` : `Extra${n - 4}`, n, from, to });
    from = to;
  }
  return out;
}

/**
 * The margin over game time as a step area: home's lead above the line, away's below, each side's axis running to
 * that team's biggest lead. Dots mark the biggest leads, bars under the plot the best runs, and each period's score sits
 * under its label. From `sm` the chart is 280 px tall at the panel's measured width; phones keep a taller shape.
 */
function LeadTracker({ flow, teams, box, current }: { flow: GameFlow; teams: Teams; box: TeamBox[] | undefined; current: number }) {
  const [area, size] = useElementSize<HTMLDivElement>();
  const phone = window.matchMedia("(max-width: 39.999rem)").matches;
  // Phone text is drawn larger (it shrinks with the chart), so the space around it grows by `k`.
  const k = phone ? 1.8 : 1;
  const W = phone ? 600 : Math.max(320, size?.width ?? 0),
    H = phone ? 440 : 280,
    left = phone ? 52 : 40,
    right = 12,
    top = 16 * k,
    bottom = 50 * k;
  const { step, top: up, bottom: down } = flowAxis(flow.leads);
  const x = (s: number) => left + (s / flow.length) * (W - left - right);
  const y = (m: number) => top + ((up - m) / (up + down)) * (H - bottom - top);
  const shape = (clip: (m: number) => number) => {
    let d = `M${x(0)},${y(0)}`,
      prev = 0;
    for (const p of flow.points) {
      d += ` L${x(p.seconds)},${y(clip(prev))} L${x(p.seconds)},${y(clip(p.margin))}`;
      prev = p.margin;
    }
    return `${d} L${x(flow.end)},${y(clip(prev))} L${x(flow.end)},${y(0)} Z`;
  };
  const ticks: number[] = [];
  for (let t = -down; t <= up; t += step) ticks.push(t);
  // A label beside its mark, flipped to the left near the right edge.
  const beside = (at: number, gap: number) => (at > W - right - 48 * k ? { x: at - gap, textAnchor: "end" as const } : { x: at + gap, textAnchor: "start" as const });
  const lane = H - bottom + 6 * k;
  // Each best run as a bar from its first basket to its last, labelled on whichever side stays clear of the other run.
  const bars = flow.runs.flatMap((run, i) => {
    if (!run) return [];
    const from = x(run.from ?? run.seconds);
    return [{ i, run, from, to: Math.max(from + 3, x(run.seconds)), width: `${run.size}-0`.length * 7 * k }];
  });
  const labelSides = runLabelSides(bars, left, W - right, 5 * k);
  const label = [
    "Lead tracker",
    ...flow.leads.map((l, i) => (l ? `${teams.codes[i]} led by up to ${l.size}` : `${teams.codes[i]} never led`)),
    `${flow.changes} lead changes`,
  ].join("; ");
  return (
    <div ref={area} className="min-w-0 sm:min-h-[280px]">
      {(phone || size) && (
        <svg viewBox={`0 0 ${W} ${H}`} className="viz-svg" role="img" aria-label={label} data-testid="lead-tracker">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} className="guide" />
              <text x={left - 8} y={y(t) + 4 * k} textAnchor="end">
                {Math.abs(t)}
              </text>
            </g>
          ))}
          {periods(flow.length).map((p, i) => {
            const points = box?.length === 2 && periodPlayed(box, p.key, p.n, current) ? box.map((t) => t.quarters[p.key] ?? 0) : null;
            const won = points && points[0] !== points[1] ? sides[points[0] > points[1] ? 0 : 1] : null;
            return (
              <g key={p.label}>
                {i > 0 && <line x1={x(p.from)} x2={x(p.from)} y1={top} y2={H - bottom} className="guide" />}
                <text x={x((p.from + p.to) / 2)} y={H - bottom + 26 * k} textAnchor="middle">
                  {p.label}
                </text>
                {points && (
                  <text x={x((p.from + p.to) / 2)} y={H - bottom + 41 * k} textAnchor="middle" className={won ? `end end-${won}` : ""} data-testid="period-score">
                    {points[0]}-{points[1]}
                  </text>
                )}
              </g>
            );
          })}
          <path d={shape((m) => Math.max(0, m))} className="fill-primary" />
          <path d={shape((m) => Math.min(0, m))} className="fill-secondary" />
          <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} className="stroke-base-content/40" />
          <text x={left + 10} y={top + 22 * k} className="flow-code">
            {teams.codes[0]}
          </text>
          <text x={left + 10} y={H - bottom - 8} className="flow-code">
            {teams.codes[1]}
          </text>
          {bars.map(({ i, run, from, to }, n) => (
            <g key={`run-${i}`} data-testid="run-bar">
              <rect x={from} y={lane} width={to - from} height={4} rx={2} className={i ? "fill-secondary" : "fill-primary"} />
              <text
                {...(labelSides[n] === "right" ? { x: to + 5 * k, textAnchor: "start" as const } : { x: from - 5 * k, textAnchor: "end" as const })}
                y={lane + 2 + 3 * k}
                className={`end end-${sides[i]}`}
              >
                {run.size}-0
              </text>
            </g>
          ))}
          {flow.leads.map(
            (lead, i) =>
              lead && (
                <g key={`lead-${i}`} className={`lead lead-${sides[i]}`} data-testid="peak">
                  <circle cx={x(lead.seconds)} cy={y(i ? -lead.size : lead.size)} r={4.5} />
                  <text {...beside(x(lead.seconds), 9 * k)} y={y(i ? -lead.size : lead.size) + 4 * k}>
                    +{lead.size}
                  </text>
                </g>
              ),
          )}
        </svg>
      )}
    </div>
  );
}

/** How the game went: one summary strip, then time leading and the lead tracker with peaks, runs, and period scores. */
export function GameFlowTab({ game, plays }: { game: GameState; plays: Play[] }) {
  const h = game.data.header;
  const flow = gameFlow(plays, game.phase === "final");
  const teams: Teams = {
    names: [h ? readable(h.home) : "Home", h ? readable(h.away) : "Away"],
    codes: h?.tvCodes ?? ["HOME", "AWAY"],
  };
  const started = flow.points.length > 1;
  const period = currentPeriod(game.data);
  const box = reconcileBox(game.data.boxscore, currentScore(game.data), period);
  return (
    <div className="grid gap-2" data-testid="game-flow">
      <SummaryStrip flow={flow} teams={teams} />
      <Panel>
        <PanelTitle title="Lead tracker" note="The margin after every basket: home above the line, away below" />
        {started ? (
          <>
            <TimeLeading flow={flow} teams={teams} />
            <LeadTracker flow={flow} teams={teams} box={box} current={periodNumber(period)} />
          </>
        ) : (
          <Empty text="The lead tracker starts at tip-off." />
        )}
      </Panel>
    </div>
  );
}
