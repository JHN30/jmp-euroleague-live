import type { ReactNode } from "react";
import type { GameState, Play } from "../../shared/model.ts";
import { gameFlow, type FlowMoment, type GameFlow } from "../lib/flow.ts";
import { readable } from "../lib/overview.ts";
import { currentPeriod, currentScore, reconcileBox } from "../lib/scoring.ts";
import { QuarterTable } from "./charts.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";

type Teams = { names: [string, string]; codes: [string, string] };
const tones = ["text-primary", "text-secondary"] as const;
const badges = ["bg-primary/15 text-primary", "bg-secondary/15 text-secondary"] as const;

/** Minutes and seconds of game time, "22:10". */
const mmss = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
const when = (m: FlowMoment) => `${m.period} ${m.clock} · ${m.score[0]}-${m.score[1]}`;

function StatCard({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <Panel>
      <p className="eyebrow truncate" title={label}>
        {label}
      </p>
      <p className="mt-2 text-3xl font-black leading-none tabular-nums" data-testid="flow-value">
        {value}
      </p>
      <div className="mt-2 text-xs leading-relaxed text-base-content/65">{children}</div>
    </Panel>
  );
}

/** Home led, tied, and away led as one split bar, with the times beneath. */
function TimeLeading({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  const { home, away, tied } = flow.leading;
  const total = home + away + tied;
  if (!total) return null;
  return (
    <div className="mt-2" data-testid="time-leading">
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        <i className="bg-primary" style={{ width: `${(home / total) * 100}%` }} />
        <i className="bg-base-content/30" style={{ width: `${(tied / total) * 100}%` }} />
        <i className="bg-secondary" style={{ width: `${(away / total) * 100}%` }} />
      </div>
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-3">
        <span>
          <b className="text-primary">{teams.codes[0]}</b> led {mmss(home)}
        </span>
        <span>Tied {mmss(tied)}</span>
        <span>
          <b className="text-secondary">{teams.codes[1]}</b> led {mmss(away)}
        </span>
      </p>
    </div>
  );
}

function Cards({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  const started = flow.points.length > 1;
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="flow-cards">
      <StatCard label="Lead changes" value={started ? flow.changes : "—"}>
        {started && `${flow.ties} ${flow.ties === 1 ? "tie" : "ties"}`}
        <TimeLeading flow={flow} teams={teams} />
      </StatCard>
      {flow.leads.map((lead, i) => (
        <StatCard key={i} label={`${teams.names[i]} biggest lead`} value={lead ? `+${lead.size}` : "—"}>
          {lead ? when(lead) : started ? "Never led" : "Starts at tip-off"}
        </StatCard>
      ))}
      <StatCard label="Longest run" value={flow.longest ? `${flow.longest.size}-0` : "—"}>
        {flow.longest ? `${teams.names[flow.longest.team]} · ${when(flow.longest)}` : "Starts at tip-off"}
      </StatCard>
    </div>
  );
}

/** Period dividers and labels across the game length: 10-minute quarters, then 5-minute overtimes. */
function periods(length: number) {
  const out: { label: string; from: number; to: number }[] = [];
  for (let n = 1, from = 0; from < length; n++) {
    const to = n <= 4 ? n * 600 : 2400 + (n - 4) * 300;
    out.push({ label: n <= 4 ? `Q${n}` : `OT${n - 4}`, from, to });
    from = to;
  }
  return out;
}

/** The margin over game time as a step area: home's lead above the line, away's below. */
function LeadTracker({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  // Phones get a taller shape, so the chart is not a thin strip once it scales down to the screen.
  const phone = window.matchMedia("(max-width: 39.999rem)").matches;
  const W = phone ? 600 : 900,
    H = phone ? 440 : 300,
    left = phone ? 52 : 40,
    right = 12,
    top = 14,
    bottom = phone ? 40 : 30;
  const biggest = Math.max(...flow.points.map((p) => Math.abs(p.margin)));
  const step = biggest > 20 ? 10 : 5;
  const range = Math.max(10, Math.ceil(biggest / step) * step);
  const x = (s: number) => left + (s / flow.length) * (W - left - right);
  const mid = top + (H - top - bottom) / 2;
  const y = (m: number) => mid - (m / range) * ((H - top - bottom) / 2);
  const area = (clip: (m: number) => number) => {
    let d = `M${x(0)},${y(0)}`,
      prev = 0;
    for (const p of flow.points) {
      d += ` L${x(p.seconds)},${y(clip(prev))} L${x(p.seconds)},${y(clip(p.margin))}`;
      prev = p.margin;
    }
    return `${d} L${x(flow.end)},${y(clip(prev))} L${x(flow.end)},${y(0)} Z`;
  };
  const ticks: number[] = [];
  for (let t = -range; t <= range; t += step) ticks.push(t);
  const label = [
    "Lead tracker",
    ...flow.leads.map((l, i) => (l ? `${teams.codes[i]} led by up to ${l.size}` : `${teams.codes[i]} never led`)),
    `${flow.changes} lead changes`,
  ].join("; ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="viz-svg" role="img" aria-label={label} data-testid="lead-tracker">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} className="guide" />
          <text x={left - 8} y={y(t) + 4} textAnchor="end">
            {Math.abs(t)}
          </text>
        </g>
      ))}
      {periods(flow.length).map((p, i) => (
        <g key={p.label}>
          {i > 0 && <line x1={x(p.from)} x2={x(p.from)} y1={top} y2={H - bottom} className="guide" />}
          <text x={x((p.from + p.to) / 2)} y={H - (phone ? 6 : 8)} textAnchor="middle">
            {p.label}
          </text>
        </g>
      ))}
      <path d={area((m) => Math.max(0, m))} className="fill-primary" />
      <path d={area((m) => Math.min(0, m))} className="fill-secondary" />
      <line x1={left} x2={W - right} y1={y(0)} y2={y(0)} className="stroke-base-content/40" />
      <text x={left + 10} y={top + (phone ? 30 : 22)} className="flow-code">
        {teams.codes[0]}
      </text>
      <text x={left + 10} y={H - bottom - 8} className="flow-code">
        {teams.codes[1]}
      </text>
    </svg>
  );
}

function TurningPoints({ flow, teams }: { flow: GameFlow; teams: Teams }) {
  const cards = [0, 1].flatMap((team) => [
    { team, title: "peak lead", moment: flow.leads[team], text: (m: FlowMoment) => `Up by ${m.size}`, none: "Never led" },
    { team, title: "best run", moment: flow.runs[team], text: (m: FlowMoment) => `${m.size} unanswered points`, none: "No run yet" },
  ]);
  // Production order: both peak leads, then both best runs.
  cards.sort((a, b) => (a.title === b.title ? a.team - b.team : a.title === "peak lead" ? -1 : 1));
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="turning-points">
      {cards.map((c) => (
        <Panel key={`${c.team}-${c.title}`} className="flex items-start gap-3">
          <span
            className={`grid size-11 shrink-0 place-items-center rounded-full text-xs font-black ${badges[c.team]}`}
            aria-hidden="true"
          >
            {teams.codes[c.team]}
          </span>
          <div className="min-w-0">
            <p className="font-bold leading-snug">
              {teams.names[c.team]} {c.title}
            </p>
            <p className={`text-sm font-semibold ${c.moment ? tones[c.team] : "text-base-content/60"}`}>
              {c.moment ? c.text(c.moment) : c.none}
            </p>
            {c.moment && <p className="text-xs text-base-content/60">{when(c.moment)}</p>}
          </div>
        </Panel>
      ))}
    </div>
  );
}

/** How the game went: lead changes, biggest leads, runs, the margin over time, period margins, and turning points. */
export function GameFlowTab({ game, plays }: { game: GameState; plays: Play[] }) {
  const h = game.data.header;
  const flow = gameFlow(plays, game.phase === "final");
  const teams: Teams = {
    names: [h ? readable(h.home) : "Home", h ? readable(h.away) : "Away"],
    codes: h?.tvCodes ?? ["HOME", "AWAY"],
  };
  const started = flow.points.length > 1;
  const box = reconcileBox(game.data.boxscore, currentScore(game.data), currentPeriod(game.data));
  return (
    <div className="grid gap-2" data-testid="game-flow">
      <Cards flow={flow} teams={teams} />
      <Panel>
        <p className="eyebrow">Flow</p>
        <PanelTitle title="Lead tracker" note="The margin after every basket: home above the line, away below" />
        {started ? <LeadTracker flow={flow} teams={teams} /> : <Empty text="The lead tracker starts at tip-off." />}
      </Panel>
      <Panel>
        <PanelTitle title="Score by quarter" />
        <QuarterTable box={box} margin />
      </Panel>
      <section className="mt-2">
        <p className="eyebrow">Moments</p>
        <h3 className="mb-3 text-base font-bold tracking-tight">Turning points</h3>
        {started ? <TurningPoints flow={flow} teams={teams} /> : <Empty text="Turning points start at tip-off." />}
      </section>
    </div>
  );
}
