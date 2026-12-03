import { useState, type ReactNode } from "react";
import type { GameState, Play, TeamBox } from "../../../shared/model.ts";
import { useElementSize } from "../element-size.ts";
import { flowAxis, gameFlow, runLabelSides, type FlowMoment, type FlowPoint, type GameFlow, type Spot } from "../lib/flow.ts";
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

/** The chart's readout for one scoring play: "Q3 04:12 · 56-38 · PAR +18", or "· Tied" when level. */
const readoutText = (p: FlowPoint, codes: [string, string]) =>
  `${p.period} ${p.clock} · ${p.score[0]}-${p.score[1]} · ${p.margin ? `${codes[p.margin > 0 ? 0 : 1]} +${Math.abs(p.margin)}` : "Tied"}`;

/** One cell of the summary strip: a label, a big value, and a detail line (kept one line tall even when empty). */
function Cell({
  label,
  title,
  value,
  mark,
  detail,
  wrap = false,
}: {
  label: ReactNode;
  title: string;
  value: ReactNode;
  mark?: ReactNode;
  detail?: string;
  /** Let the detail wrap instead of being cut: a drought's "Q4 03:04 → OT1 03:09" is wider than a phone's column. */
  wrap?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs font-bold text-base-content/65" title={title}>
        {label}
      </p>
      <div className="mt-1 flex items-center gap-1.5">
        <p className="stat-value text-2xl" data-testid="flow-value">
          {value}
        </p>
        {mark}
      </div>
      <p className={`mt-1 min-h-4 text-xs text-base-content/60 ${wrap ? "" : "truncate"}`}>{detail}</p>
    </div>
  );
}

/**
 * Lead changes, ties, and each team's biggest lead, best run, and longest drought in one strip: two across on phones,
 * four from `sm`, eight from `xl` (at `lg` eight columns are too narrow for the details).
 */
function SummaryStrip({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  const started = flow.points.length > 1;
  const code = (i: number) => <b className={tones[i]}>{teams.codes[i]}</b>;
  return (
    <Panel>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 xl:grid-cols-8" data-testid="flow-strip">
        <Cell label="Lead changes" title="Lead changes" value={started ? flow.changes : "-"} />
        <Cell label="Ties" title="Ties" value={started ? flow.ties : "-"} />
        {flow.leads.map((lead, i) => (
          <Cell
            key={`lead-${i}`}
            label={<>{code(i)} biggest lead</>}
            title={`${teams.names[i]} biggest lead`}
            value={lead ? `+${lead.size}` : "-"}
            detail={lead ? when(lead) : started ? "Never led" : ""}
          />
        ))}
        {flow.runs.map((run, i) => (
          <Cell
            key={`run-${i}`}
            label={<>{code(i)} best run</>}
            title={`${teams.names[i]} best run`}
            value={run ? `${run.size}-0` : "-"}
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
        {flow.droughts.map((d, i) => (
          <Cell
            key={`drought-${i}`}
            label={<>{code(i)} longest drought</>}
            title={`${teams.names[i]}: longest stretch without a point`}
            value={started && d ? gameTime(d.seconds) : "-"}
            detail={started && d ? `${d.from.period} ${d.from.clock} → ${d.to.period} ${d.to.clock}` : ""}
            wrap
          />
        ))}
      </div>
    </Panel>
  );
}

/**
 * Home led, tied, and away led as one split bar, with the times beneath; while the chart is pointed at or focused, the
 * readout for the picked play takes the times' line.
 */
function TimeLeading({ flow, teams, readout }: { flow: GameFlow; teams: Teams; readout: string | null }) {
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
      {readout ? (
        <p className="mt-1 truncate font-bold text-base-content" data-testid="flow-readout" aria-live="polite">
          {readout}
        </p>
      ) : (
        <p className="mt-1 flex flex-wrap justify-between gap-x-3" data-testid="time-leading-labels">
          <span>
            <b className="text-primary">{teams.codes[0]}</b> led {gameTime(home)}
          </span>
          <span>Tied {gameTime(tied)}</span>
          <span>
            <b className="text-secondary">{teams.codes[1]}</b> led {gameTime(away)}
          </span>
        </p>
      )}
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
 * that team's biggest lead. Dots mark the biggest leads, ticks and dots on the zero line the lead changes and ties, and
 * each period's score sits under its label. From `sm` a lane above the plot holds each team's best run and a lane below
 * it each team's longest drought, and the chart fills the screen at the panel's measured size; phones keep a taller
 * shape without the lanes (the same facts are text under the chart there).
 */
function LeadTracker({
  flow,
  teams,
  box,
  current,
  pick,
  onPick,
}: {
  flow: GameFlow;
  teams: Teams;
  box: TeamBox[] | undefined;
  current: number;
  /** The picked point's index in `flow.points`, or null. */
  pick: number | null;
  onPick: (index: number | null) => void;
}) {
  const [area, size] = useElementSize<HTMLDivElement>();
  const phone = window.matchMedia("(max-width: 39.999rem)").matches;
  // Phone text is drawn larger (it shrinks with the chart), so the space around it grows by `k`.
  const k = phone ? 1.8 : 1;
  // From sm the box's CSS height (280 to 480 px, filling the screen) sets the drawing's height, as its width does.
  const W = phone ? 600 : Math.max(320, size?.width ?? 0),
    H = phone ? 440 : Math.max(280, Math.round(size?.height ?? 280)),
    left = phone ? 52 : 40,
    right = 12,
    // From sm the best runs' lane sits above the plot.
    top = phone ? 16 * k : 34,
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
  // Two lanes, each a bar per team from start to end with its label on whichever side stays clear of the other bar
  // and label in that lane: the best runs above the plot, the longest droughts below it.
  const lane = (y: number, spans: ({ i: 0 | 1; from: number; to: number; text: string } | null)[]) => {
    const bars = spans.flatMap((b) => (b ? [{ ...b, from: x(b.from), to: Math.max(x(b.from) + 3, x(b.to)), width: b.text.length * 6.5 }] : []));
    const labelSides = runLabelSides(bars, left, W - right, 5);
    return bars.map((b, n) => ({ ...b, y, side: labelSides[n] }));
  };
  const runBars = phone ? [] : lane(12, flow.runs.map((r) => r && { i: r.team, from: r.from ?? r.seconds, to: r.seconds, text: `${r.size}-0 run` }));
  const droughtBars = phone
    ? []
    : lane(H - bottom + 6, flow.droughts.map((d, i) => d && { i: i as 0 | 1, from: d.start, to: d.end, text: `${gameTime(d.seconds)} drought` }));
  // The scoring play in effect at a game time: the last one at or before it.
  const at = (seconds: number) => {
    let i = 0;
    while (i + 1 < flow.points.length && flow.points[i + 1].seconds <= seconds) i++;
    return i;
  };
  const picked = pick === null ? null : flow.points[pick];
  const label = [
    "Lead tracker",
    ...flow.leads.map((l, i) => (l ? `${teams.codes[i]} led by up to ${l.size}` : `${teams.codes[i]} never led`)),
    `${flow.changes} lead changes`,
  ].join("; ");
  return (
    // From sm the box fills the screen below the tab strip: 100dvh less the page header, tab strip, summary strip, the
    // panel's title, and time leading (19rem, measured at 1366 x 768 and 1600 x 900), between 280 and 480 px.
    <div ref={area} className="min-w-0 sm:h-[clamp(280px,calc(100dvh-19rem),480px)]">
      {(phone || size) && (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="viz-svg cursor-crosshair touch-pan-y focus-visible:outline-2 focus-visible:outline-primary"
          role="img"
          aria-label={`${label}. Point at the chart or use the arrow keys for the score at each basket.`}
          data-testid="lead-tracker"
          tabIndex={0}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const sx = ((e.clientX - r.left) / r.width) * W;
            onPick(at(((sx - left) / (W - left - right)) * flow.length));
          }}
          onPointerLeave={() => onPick(null)}
          onBlur={() => onPick(null)}
          onFocus={() => onPick(pick ?? flow.points.length - 1)}
          onKeyDown={(e) => {
            const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
            if (!step) return;
            e.preventDefault();
            onPick(Math.min(flow.points.length - 1, Math.max(0, (pick ?? flow.points.length - 1) + step)));
          }}
        >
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
          {flow.marks.map((m, n) =>
            m.kind === "tie" ? (
              <circle key={n} cx={x(m.seconds)} cy={y(0)} r={3} className="fill-base-content/70" data-testid="flow-mark-tie">
                <title>Tied</title>
              </circle>
            ) : (
              <line
                key={n}
                x1={x(m.seconds)}
                x2={x(m.seconds)}
                y1={y(0) - 7}
                y2={y(0) + 7}
                strokeWidth={2.5}
                className={m.leader ? "stroke-secondary" : "stroke-primary"}
                data-testid="flow-mark-change"
              >
                <title>{`Lead change: ${teams.codes[m.leader ?? 0]} lead`}</title>
              </line>
            ),
          )}
          <text x={left + 10} y={top + 22 * k} className="flow-code">
            {teams.codes[0]}
          </text>
          <text x={left + 10} y={H - bottom - 8} className="flow-code">
            {teams.codes[1]}
          </text>
          {[...runBars.map((b) => ({ ...b, kind: "run" })), ...droughtBars.map((b) => ({ ...b, kind: "drought" }))].map((b) => (
            <g key={`${b.kind}-${b.i}`} data-testid={`${b.kind}-bar`}>
              <rect x={b.from} y={b.y} width={b.to - b.from} height={4} rx={2} className={b.i ? "fill-secondary" : "fill-primary"} />
              <text
                {...(b.side === "right" ? { x: b.to + 5, textAnchor: "start" as const } : { x: b.from - 5, textAnchor: "end" as const })}
                y={b.y + 5}
                className={`end end-${sides[b.i]}`}
              >
                {b.text}
              </text>
            </g>
          ))}
          {picked && (
            <g data-testid="flow-guide" pointerEvents="none">
              <line x1={x(picked.seconds)} x2={x(picked.seconds)} y1={top} y2={H - bottom} className="stroke-base-content/70" strokeDasharray="3 3" />
              <circle cx={x(picked.seconds)} cy={y(picked.margin)} r={4} className="fill-base-content" />
            </g>
          )}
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

const spot = (s: Spot) => `${s.period} ${s.clock}`;
const scored = (s: Spot) => `${s.score[0]}-${s.score[1]}`;

/**
 * Phones only, where the chart is too narrow for the lanes: each team's best run and longest drought as text, with when
 * it started and ended and how the score went: "PAR 9-0 run · Q1 00:11 → Q2 07:58 · 29-21 → 38-21".
 */
function FlowNotes({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  const lines = [
    ...flow.runs.map((r, i) =>
      r ? { i, what: `${r.size}-0 run`, from: r.start!, to: { period: r.period, clock: r.clock, score: r.score } } : null,
    ),
    ...flow.droughts.map((d, i) => (d ? { i, what: `${gameTime(d.seconds)} drought`, from: d.from, to: d.to } : null)),
  ];
  if (!lines.some(Boolean)) return null;
  return (
    <ul className="mt-2 grid gap-1 text-xs text-base-content/70 sm:hidden" data-testid="flow-notes">
      {lines.map(
        (l, n) =>
          l && (
            <li key={n}>
              <b className={tones[l.i]}>
                {teams.codes[l.i]} {l.what}
              </b>{" "}
              · {spot(l.from)} → {spot(l.to)} · {scored(l.from)} → {scored(l.to)}
            </li>
          ),
      )}
    </ul>
  );
}

/**
 * How the game went: one summary strip, then time leading and the lead tracker with peaks, best runs, longest
 * droughts, lead changes, ties, and period scores. Pointing at the chart or focusing it reads out the score at each
 * basket.
 */
export function GameFlowTab({ game, plays }: { game: GameState; plays: Play[] }) {
  const h = game.data.header;
  const flow = gameFlow(plays, game.phase === "final");
  const teams: Teams = {
    names: [h ? readable(h.home) : "Home", h ? readable(h.away) : "Away"],
    codes: h?.tvCodes ?? ["HOME", "AWAY"],
  };
  const started = flow.points.length > 1;
  const period = currentPeriod(game.data);
  const box = reconcileBox(game.data.boxscore, currentScore(game.data, game.phase), period);
  const [pick, setPick] = useState<number | null>(null);
  const picked = pick !== null && pick < flow.points.length ? flow.points[pick] : null;
  return (
    <div className="grid gap-2" data-testid="game-flow">
      <SummaryStrip flow={flow} teams={teams} />
      <Panel>
        <PanelTitle title="Lead tracker" note="The margin after every basket: home above the line, away below" />
        {started ? (
          <>
            <TimeLeading flow={flow} teams={teams} readout={picked ? readoutText(picked, teams.codes) : null} />
            <LeadTracker flow={flow} teams={teams} box={box} current={periodNumber(period)} pick={picked ? pick : null} onPick={setPick} />
            <FlowNotes flow={flow} teams={teams} />
          </>
        ) : (
          <Empty text="The lead tracker starts at tip-off." />
        )}
      </Panel>
    </div>
  );
}
