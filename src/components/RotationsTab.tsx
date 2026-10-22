import { useState } from "react";
import type { GameState, Play } from "../../shared/model.ts";
import { fullName, playerName } from "../lib/events.ts";
import { gameSpan } from "../lib/flow.ts";
import { gameTime } from "../lib/format.ts";
import { readable } from "../lib/overview.ts";
import { rotations, type Mark, type PlayerRotation, type Stint, type TeamRotation } from "../lib/rotations.ts";
import { focusRing } from "../lib/styles.ts";
import { Dot, Empty, Panel } from "./ui.tsx";

const fills = ["bg-primary", "bg-secondary"] as const;
const badges = ["bg-primary/15 text-primary", "bg-secondary/15 text-secondary"] as const;

/** Period dividers and labels across the game length: 10-minute quarters, then 5-minute overtimes. */
function periods(length: number) {
  const out: { label: string; from: number }[] = [];
  for (let n = 1, from = 0; from < length; n++) {
    out.push({ label: n <= 4 ? `Q${n}` : `OT${n - 4}`, from });
    from = n <= 4 ? n * 600 : 2400 + (n - 4) * 300;
  }
  return out;
}

const describe = (name: string, s: Stint) =>
  `${name}: ${s.from} – ${s.open ? "now" : s.to}, ${gameTime(s.end - s.start)}, ${s.points} ${s.points === 1 ? "point" : "points"}`;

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
  const diff = p.seconds - p.boxSeconds;
  return (
    <div className="contents" data-testid="rotation-row">
      <div className="sticky left-0 z-10 flex items-center gap-1.5 truncate bg-base-100 py-1.5 pr-3 text-sm font-semibold">
        {p.onCourt && <Dot tone="live" />}
        <span className="truncate" title={name}>
          {name}
        </span>
      </div>
      <div className="relative my-1.5 h-5 rounded-field bg-base-200/70">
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
      <div className="py-1.5 pl-3 text-right text-sm tabular-nums" data-testid="rotation-min">
        {p.dnp ? (
          <span className="text-base-content/60">DNP</span>
        ) : p.matches ? (
          gameTime(p.seconds)
        ) : (
          <span className="text-warning" title={`Rebuilt ${gameTime(p.seconds)}; the box score says ${p.player.minutes}`}>
            {gameTime(p.boxSeconds)}
            <span className="block text-[0.65rem]">
              {diff > 0 ? "+" : "−"}
              {gameTime(Math.abs(diff))} rebuilt
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

function TeamPanel({
  team,
  side,
  name,
  code,
  length,
  final,
}: {
  team: TeamRotation;
  side: number;
  name: string;
  code: string;
  length: number;
  final: boolean;
}) {
  const [detail, setDetail] = useState("");
  const onCourt = team.players.filter((p) => p.onCourt);
  const top = team.lineups[0]?.seconds ?? 0;
  return (
    <Panel>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-full text-xs font-black ${badges[side]}`} aria-hidden="true">
            {code}
          </span>
          <h3 className="truncate text-base font-bold tracking-tight">{name}</h3>
        </div>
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
      {onCourt.length > 0 && (
        <p className="mb-3 text-xs text-base-content/70" data-testid="on-court">
          On court: {onCourt.map((p) => playerName(p.player.name)).join(", ")}
        </p>
      )}
      <div className="overflow-x-auto">
        <div className="grid min-w-[34rem] grid-cols-[7.5rem_1fr_3.5rem] items-stretch sm:min-w-[40rem] sm:grid-cols-[minmax(8rem,13rem)_1fr_4rem]">
          <div className="sticky left-0 z-10 bg-base-100" />
          <div className="relative h-5 text-[0.7rem] font-extrabold text-base-content/60">
            {periods(length).map((q) => (
              <span key={q.label} className="absolute top-0" style={{ left: `${(q.from / length) * 100}%` }}>
                {q.label}
              </span>
            ))}
          </div>
          <div className="pl-3 text-right text-[0.7rem] font-extrabold text-base-content/60">MIN</div>
          {team.players.map((p) => (
            <Row key={p.player.id} p={p} side={side} length={length} onDetail={setDetail} />
          ))}
        </div>
      </div>
      <p className="mt-2 min-h-5 text-xs text-base-content/70" aria-live="polite" data-testid="stint-detail">
        {detail || "Hover or tap a bar for that spell on court. Dots are baskets, ticks are fouls; a red tick is the fifth."}
      </p>
      <div className="mt-4">
        <p className="micro-label mb-2">Most-used lineups</p>
        {team.lineups.length ? (
          <ol className="grid gap-2" data-testid="lineups">
            {team.lineups.map((l) => (
              <li key={l.ids.join("|")} className="grid grid-cols-[1fr_auto] items-center gap-x-3 text-sm">
                <span className="min-w-0 font-semibold sm:truncate" title={l.names.join(", ")}>
                  {l.names.join(" · ")}
                </span>
                <span className="tabular-nums text-base-content/80">{gameTime(l.seconds)}</span>
                <span className="col-span-2 h-1 overflow-hidden rounded-full bg-base-300">
                  <i className={`block h-full rounded-full ${fills[side]}`} style={{ width: `${(l.seconds / top) * 100}%` }} />
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-base-content/60">Lineups appear once play starts.</p>
        )}
      </div>
    </Panel>
  );
}

/** Who played when: each player's spells on court, their baskets and fouls, the minutes check, and the most-used fives. */
export function RotationsTab({ game, plays }: { game: GameState; plays: Play[] }) {
  const h = game.data.header;
  const final = game.phase === "final";
  const teams = h ? rotations(game.data.boxscore, plays, [h.homeCode, h.awayCode], final) : [];
  const { length } = gameSpan(plays, final);
  return (
    <div className="grid gap-2" data-testid="rotations">
      <div className="px-1">
        <p className="eyebrow">Rotations</p>
        <h2 className="text-base font-bold tracking-tight">Minutes on the court</h2>
      </div>
      {teams.length && h ? (
        teams.map((team, side) => (
          <TeamPanel
            key={side}
            team={team}
            side={side}
            name={readable(side ? h.away : h.home)}
            code={h.tvCodes[side]}
            length={length}
            final={final}
          />
        ))
      ) : (
        <Panel>
          <Empty text="Waiting for box score and play-by-play data." />
        </Panel>
      )}
    </div>
  );
}
