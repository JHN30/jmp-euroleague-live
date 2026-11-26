import { Fragment, useState } from "react";
import type { GameState, Play } from "../../../shared/model.ts";
import { fullName, playerName } from "../lib/events.ts";
import { gameSpan } from "../lib/flow.ts";
import { gameTime } from "../lib/format.ts";
import { readable } from "../lib/overview.ts";
import { rotations, type Lineup, type Mark, type PlayerRotation, type Stint, type TeamRotation } from "../lib/rotations.ts";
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
  if (value === null) return <span className="text-base-content/60">-</span>;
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

/**
 * Each timeline row is its own grid: a subgrid of the timeline's five columns from `sm`, and on phones two lines, the
 * figures beside the name and the bar track at full width under them.
 */
const rowGrid = "grid grid-cols-[minmax(0,1fr)_2.75rem_2.25rem_3.25rem] sm:col-span-full sm:grid-cols-subgrid";
const track = "relative col-span-full row-start-2 mr-1 sm:col-span-1 sm:mr-0 sm:col-start-2 sm:row-start-1";
const figure = "h-5 pl-2 text-right text-xs leading-5 tabular-nums sm:row-start-1";

/** One player: name, MIN, +/-, and on/off, with the bar track. */
function Row({
  p,
  side,
  length,
  shade,
  faded,
  onDetail,
}: {
  p: PlayerRotation;
  side: number;
  length: number;
  /** The selected lineup's stretches on court, shaded in the track. */
  shade: [number, number][];
  faded: boolean;
  onDetail: (text: string) => void;
}) {
  const name = fullName(p.player.name);
  const pct = (s: number) => `${(s / length) * 100}%`;
  return (
    <div className={`${rowGrid} transition-opacity ${faded ? "opacity-40" : ""}`} data-testid="rotation-row" data-faded={faded || undefined}>
      <div className="flex min-h-5 items-center gap-1.5 pr-2 text-xs font-semibold leading-tight sm:row-start-1">
        {p.onCourt && <Dot tone="live" />}
        <span className="min-w-0 break-words" title={name}>
          {playerName(p.player.name)}
        </span>
      </div>
      <div className={`${figure} sm:col-start-3`} data-testid="rotation-min">
        {p.dnp ? (
          <span className="text-base-content/60">DNP</span>
        ) : p.matches ? (
          gameTime(p.seconds)
        ) : (
          <span className="font-bold text-warning">{gameTime(p.boxSeconds)}</span>
        )}
      </div>
      <div className={`${figure} font-semibold sm:col-start-4`} data-testid={p.dnp ? undefined : "rotation-pm"}>
        {!p.dnp && <PlusMinus value={p.player.plusMinus} />}
      </div>
      <div className={`${figure} font-semibold sm:col-start-5`} data-testid="rotation-onoff">
        <PlusMinus value={p.onOff} />
      </div>
      <div className={`${track} mb-1.5 h-3.5 rounded-field bg-base-200/70 sm:my-[3px]`}>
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
        {shade.map(([from, to]) => (
          <i
            key={from}
            className="pointer-events-none absolute -inset-y-0.5 rounded-field bg-base-content/20 ring-1 ring-base-content/60"
            style={{ left: pct(from), width: pct(to - from) }}
            aria-hidden="true"
            data-testid="lineup-span"
          />
        ))}
      </div>
    </div>
  );
}

const LEGEND =
  "Each bar is a spell on court: hover or tap it for its times, points, and plus/minus. Dots are baskets, ticks are fouls; a red tick is the fifth. +/- is how the team's margin moved while the player or five was on court. ON/OFF is the team's margin with the player on court less its margin with them off. Hover or tap a lineup to see when that five played.";

const sep = <span className="text-base-content/50"> · </span>;

/** What the marks mean, shown under the chart while nothing is selected. */
function Key() {
  return (
    <span data-testid="rotation-key">
      <i className="mr-1 inline-block size-1.5 rounded-full bg-base-content align-middle" aria-hidden="true" />
      Basket (bigger, more points)
      {sep}
      <i className="mr-1 inline-block h-2 w-0.5 rounded-full bg-base-content/70 align-middle" aria-hidden="true" />
      Foul
      {sep}
      <i className="mr-1 inline-block h-2 w-0.5 rounded-full bg-error align-middle" aria-hidden="true" />
      Fifth foul
      {sep}
      Hover or tap a bar or lineup for details
    </span>
  );
}

const lineupKey = (l: Lineup) => l.ids.join("|");
const lineupText = (l: Lineup, names: string[]) =>
  `${names.join(" · ")}: ${gameTime(l.seconds)} on court, ${l.pointsFor}-${l.pointsAgainst}, ${signed(l.plusMinus)}`;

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
  // The selected lineup: hover or focus shows it until the pointer or focus leaves; a tap or click keeps it (pinned)
  // until the next tap on it.
  const [picked, setPicked] = useState<{ key: string; pinned: boolean } | null>(null);
  const lineup = team.lineups.find((l) => lineupKey(l) === picked?.key);
  const five = new Set(lineup?.ids);
  const show = (l: Lineup) => setPicked((now) => (now?.pinned ? now : { key: lineupKey(l), pinned: false }));
  const leave = () => setPicked((now) => (now?.pinned ? now : null));
  const tap = (l: Lineup) => setPicked((now) => (now?.pinned && now.key === lineupKey(l) ? null : { key: lineupKey(l), pinned: true }));
  const top = team.lineups[0]?.seconds ?? 0;
  const heading = "text-[0.7rem] font-extrabold leading-4 text-base-content/60";
  // The Bench row parts the starters from the rest, when the starters are known.
  const bench = team.players.some((p) => p.player.starter) ? team.players.findIndex((p) => !p.player.starter) : -1;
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
          <div className="grid sm:grid-cols-[6.5rem_1fr_2.75rem_2.25rem_3.25rem]" data-testid="rotations-timeline">
            <div className={rowGrid}>
              <div className="sm:row-start-1" />
              <div className={`${heading} pl-2 text-right sm:col-start-3 sm:row-start-1`}>MIN</div>
              <div className={`${heading} pl-2 text-right sm:col-start-4 sm:row-start-1`}>+/-</div>
              <div
                className={`${heading} pl-2 text-right sm:col-start-5 sm:row-start-1`}
                title="The team's margin with the player on court less its margin with them off"
              >
                ON/OFF
              </div>
              <div className={`${track} h-4 ${heading}`}>
                {periods(length).map((q) => (
                  <span key={q.label} className="absolute top-0" style={{ left: `${(q.from / length) * 100}%` }}>
                    {q.label}
                  </span>
                ))}
              </div>
            </div>
            {team.players.map((p, i) => (
              <Fragment key={p.player.id}>
                {i === bench && i > 0 && (
                  <div className="micro-label col-span-full h-4 border-t border-base-300 text-[0.65rem] leading-4" data-testid="rotation-bench">
                    Bench
                  </div>
                )}
                <Row
                  p={p}
                  side={side}
                  length={length}
                  shade={lineup && five.has(p.player.id.trim()) ? lineup.spans : []}
                  faded={!!lineup && !five.has(p.player.id.trim())}
                  onDetail={setDetail}
                />
              </Fragment>
            ))}
          </div>
          <p className="mt-1 min-h-4 break-words text-xs leading-4 text-base-content/70" aria-live="polite" data-testid="stint-detail">
            {lineup ? lineupText(lineup, lineup.names) : detail || <Key />}
          </p>
        </div>
        <div className="min-w-0">
          <p className={`mb-0.5 uppercase tracking-wider ${heading}`}>Most-used lineups</p>
          {team.lineups.length ? (
            <ol data-testid="lineups">
              {team.lineups.map((l) => {
                const on = picked?.key === lineupKey(l);
                return (
                  <li key={lineupKey(l)}>
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={lineupText(l, l.full)}
                      title={l.full.join(", ")}
                      onMouseEnter={() => show(l)}
                      onMouseLeave={leave}
                      onFocus={() => show(l)}
                      onBlur={leave}
                      onClick={() => tap(l)}
                      className={`grid w-full content-center gap-0.5 rounded-field px-1 pt-0.5 pb-1 text-left text-xs leading-tight max-xl:min-h-10 ${
                        on ? "bg-base-200" : "hover:bg-base-200/60"
                      } ${focusRing}`}
                      data-testid="lineup"
                    >
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 break-words font-semibold">{l.names.join(" · ")}</span>
                        <span className="tabular-nums text-base-content/80">{gameTime(l.seconds)}</span>
                        <span className="w-11 text-right tabular-nums text-base-content/80" title="Points for-against" data-testid="lineup-score">
                          {l.pointsFor}-{l.pointsAgainst}
                        </span>
                        <span className="w-7 text-right font-semibold tabular-nums" data-testid="lineup-pm">
                          <PlusMinus value={l.plusMinus} />
                        </span>
                      </span>
                      <span className="block h-1 overflow-hidden rounded-full bg-base-200" aria-hidden="true">
                        <i className={`block h-full rounded-full opacity-70 ${fills[side]}`} style={{ width: `${(l.seconds / top) * 100}%` }} />
                      </span>
                    </button>
                  </li>
                );
              })}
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
