import { useState } from "react";
import type { GameState, Play } from "../../../shared/model.ts";
import { fullName, playerName } from "../lib/events.ts";
import { gameSpan } from "../lib/flow.ts";
import { gameTime } from "../lib/format.ts";
import { readable } from "../lib/overview.ts";
import { rotations, type Mark, type PlayerRotation, type Stint, type TeamRotation } from "../lib/rotations.ts";
import { focusRing } from "../lib/styles.ts";
import { shortName } from "../lib/teams.ts";
import { Dot, Empty, Hint, Panel, TeamName } from "./ui.tsx";

const fills = ["bg-primary", "bg-secondary"] as const;
const tones = ["text-primary", "text-secondary"] as const;

/** Period dividers and labels across the game length: 10-minute quarters, then 5-minute overtimes. */
function periods(length: number) {
  const out: { label: string; from: number }[] = [];
  for (let n = 1, from = 0; from < length; n++) {
    out.push({ label: n <= 4 ? `Q${n}` : `OT${n - 4}`, from });
    from = n <= 4 ? n * 600 : 2400 + (n - 4) * 300;
  }
  return out;
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const describe = (name: string, s: Stint) =>
  `${name}: ${s.from} – ${s.open ? "now" : s.to}, ${gameTime(s.end - s.start)}, ${s.points} ${s.points === 1 ? "point" : "points"}, ${signed(s.plusMinus)}`;

/** How the team's margin moved: green when it gained, red when it lost, muted at zero or with no figure. */
function PlusMinus({ value }: { value: number | null }) {
  if (value === null) return <span className="text-base-content/60">—</span>;
  return <span className={value > 0 ? "text-success" : value < 0 ? "text-error" : "text-base-content/60"}>{signed(value)}</span>;
}

function Marks({ marks, pct }: { marks: Mark[]; pct: (s: number) => string }) {
  return marks.map((m, i) =>
    m.kind === "basket" ? (
      <i
        key={i}
        className="absolute top-0 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-base-content"
        style={{ left: pct(m.seconds), scale: String(0.6 + m.points * 0.25) }}
        title={`${m.points} ${m.points === 1 ? "point" : "points"} · ${m.at}`}
        aria-hidden="true"
        data-mark="basket"
      />
    ) : (
      <i
        key={i}
        className={`absolute bottom-0 h-2 w-0.5 -translate-x-1/2 translate-y-1/2 rounded-full ${m.count >= 5 ? "bg-error" : "bg-base-content/70"}`}
        style={{ left: pct(m.seconds) }}
        title={`${m.count >= 5 ? "Fifth foul" : `Foul ${m.count || ""}`.trim()} · ${m.at}`}
        aria-hidden="true"
        data-mark={m.count >= 5 ? "fifth-foul" : "foul"}
      />
    ),
  );
}

function Row({
  p,
  side,
  length,
  onDetail,
}: {
  p: PlayerRotation;
  side: number;
  length: number;
  onDetail: (text: string) => void;
}) {
  const name = fullName(p.player.name);
  const pct = (s: number) => `${(s / length) * 100}%`;
  return (
    <div className="contents" data-testid="rotation-row">
      <div className="sticky left-0 z-10 flex min-h-5 items-center gap-1.5 bg-base-100 pr-2 text-xs font-semibold leading-tight">
        {p.onCourt && <Dot tone="live" />}
        <span className="min-w-0 break-words" title={name}>
          {playerName(p.player.name)}
        </span>
      </div>
      <div className="relative my-[3px] h-3.5 rounded-field bg-base-200/70">
        {periods(length)
          .slice(1)
          .map((q) => (
            <i key={q.label} className="absolute inset-y-0 w-px bg-base-300" style={{ left: pct(q.from) }} aria-hidden="true" />
          ))}
        {p.stints.map((s, i) => {
          const text = describe(name, s);
          return (
            <button
              key={i}
              type="button"
              aria-label={text}
              title={text}
              onMouseEnter={() => onDetail(text)}
              onFocus={() => onDetail(text)}
              onClick={() => onDetail(text)}
              className={`absolute inset-y-0 min-w-1 rounded-field ${fills[side]} ${s.open ? "stint-open" : ""} ${focusRing}`}
              style={{ left: pct(s.start), width: pct(s.end - s.start) }}
              data-testid="stint"
            />
          );
        })}
        <Marks marks={p.marks} pct={pct} />
      </div>
      <div className="h-5 pl-2 text-right text-xs leading-5 tabular-nums" data-testid="rotation-min">
        {p.dnp ? (
          <span className="text-base-content/60">DNP</span>
        ) : p.matches ? (
          gameTime(p.seconds)
        ) : (
          <span
            className="font-bold text-warning"
          >
            {gameTime(p.boxSeconds)}
          </span>
        )}
      </div>
      <div className="h-5 pl-2 text-right text-xs font-semibold leading-5 tabular-nums" data-testid={p.dnp ? undefined : "rotation-pm"}>
        {!p.dnp && <PlusMinus value={p.player.plusMinus} />}
      </div>
    </div>
  );
}

const LEGEND =
  "Each bar is a spell on court: hover or tap it for its times, points, and plus/minus. Dots are baskets, ticks are fouls; a red tick is the fifth. +/- is how the team's margin moved while the player or five was on court.";

function TeamPanel({
  team,
  side,
  name,
  short,
  code,
  length,
  final,
}: {
  team: TeamRotation;
  side: number;
  name: string;
  short: string | null;
  code: string;
  length: number;
  final: boolean;
}) {
  const [detail, setDetail] = useState("");
  const top = team.lineups[0]?.seconds ?? 0;
  const heading = "text-[0.7rem] font-extrabold leading-4 text-base-content/60";
  return (
    <Panel>
      <div className="relative mb-1.5 flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-bold tracking-tight">
          <span className={`font-extrabold ${tones[side]}`}>{code}</span>
          <span className="min-w-0 break-words">
            <TeamName full={name} short={short} />
          </span>
          <Hint text={LEGEND} label="About this chart" />
        </h3>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[0.7rem] font-extrabold ${
            !final ? "bg-base-300 text-base-content/70" : team.differ ? "bg-warning/15 text-warning" : "bg-success/15 text-success"
          }`}
          data-testid="minutes-check"
        >
          {!final
            ? "Checked against the box score at the end"
            : team.differ
              ? `${team.differ} ${team.differ === 1 ? "player differs" : "players differ"} from the box score`
              : "Matches the box score"}
        </span>
      </div>
      <div className="grid gap-x-4 gap-y-2 xl:grid-cols-[minmax(0,1fr)_29rem] 2xl:grid-cols-1">
        <div className="min-w-0">
          <div className="overflow-x-auto">
            <div className="grid min-w-[34rem] grid-cols-[6.5rem_1fr_2.75rem_2.25rem] items-stretch" data-testid="rotations-timeline">
              <div className="sticky left-0 z-10 bg-base-100" />
              <div className={`relative h-4 ${heading}`}>
                {periods(length).map((q) => (
                  <span key={q.label} className="absolute top-0" style={{ left: `${(q.from / length) * 100}%` }}>
                    {q.label}
                  </span>
                ))}
              </div>
              <div className={`pl-2 text-right ${heading}`}>MIN</div>
              <div className={`pl-2 text-right ${heading}`}>+/-</div>
              {team.players.map((p) => (
                <Row key={p.player.id} p={p} side={side} length={length} onDetail={setDetail} />
              ))}
            </div>
          </div>
          <p className="mt-1 min-h-4 break-words text-xs leading-4 text-base-content/70" aria-live="polite" data-testid="stint-detail">
            {detail}
          </p>
        </div>
        <div className="min-w-0">
          <p className={`mb-0.5 uppercase tracking-wider ${heading}`}>Most-used lineups</p>
          {team.lineups.length ? (
            <ol data-testid="lineups">
              {team.lineups.map((l) => (
                <li key={l.ids.join("|")} className="relative flex min-h-5 items-center gap-2 overflow-hidden rounded-field px-1 py-0.5 text-xs leading-tight">
                  <i
                    className={`absolute inset-y-0 left-0 opacity-20 ${fills[side]}`}
                    style={{ width: `${(l.seconds / top) * 100}%` }}
                    aria-hidden="true"
                  />
                  <span className="relative min-w-0 flex-1 break-words font-semibold" title={l.names.join(", ")}>
                    {l.names.join(" · ")}
                  </span>
                  <span className="relative tabular-nums text-base-content/80">{gameTime(l.seconds)}</span>
                  <span className="relative w-7 text-right font-semibold tabular-nums" data-testid="lineup-pm">
                    <PlusMinus value={l.plusMinus} />
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-base-content/60">Lineups appear once play starts.</p>
          )}
        </div>
      </div>
    </Panel>
  );
}

/** Who played when: each player's spells on court, their baskets and fouls, plus/minus, the minutes check, and the most-used fives. */
export function RotationsTab({ game, plays }: { game: GameState; plays: Play[] }) {
  const h = game.data.header;
  const final = game.phase === "final";
  const teams = h ? rotations(game.data.boxscore, plays, [h.homeCode, h.awayCode], final) : [];
  const { length } = gameSpan(plays, final);
  return (
    <div className="grid gap-2 2xl:grid-cols-2" data-testid="rotations">
      {teams.length && h ? (
        teams.map((team, side) => (
          <TeamPanel
            key={side}
            team={team}
            side={side}
            name={readable(side ? h.away : h.home)}
            short={shortName(game.schedule, side ? 1 : 0)}
            code={h.tvCodes[side]}
            length={length}
            final={final}
          />
        ))
      ) : (
        <Panel className="2xl:col-span-2">
          <Empty text="Appears once the game starts." />
        </Panel>
      )}
    </div>
  );
}
