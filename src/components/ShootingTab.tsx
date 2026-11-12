import { useState } from "react";
import type { GameState, Shot } from "../../shared/model.ts";
import { FIT_SCREEN_WIDTH } from "../lib/court.ts";
import { playerName } from "../lib/events.ts";
import { areaRows, chartShots, selectShots, shooters, shootingFigures, shotPeriods, type Shooter } from "../lib/shots.ts";
import { toggleClass } from "../lib/styles.ts";
import { sideCodes } from "../lib/teams.ts";
import { countWithoutLocation, hasLocation, isFieldGoal, summarizeZones } from "../lib/zones.ts";
import { Compare } from "./charts.tsx";
import { ShotCourt } from "./ShotCourt.tsx";
import { TeamShooting } from "./TeamShooting.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";
import { ZoneCourt } from "./ZoneCourt.tsx";

export const shootingViews = ["Zones", "Chart"] as const;
export type ShootingTabView = (typeof shootingViews)[number];

type Players = [string | null, string | null];
type Choice = { key: string; period: string | null; players: Players };

const switchClass = "tab-strip tab-level-2 border-b-0";
const tones = ["text-primary", "text-secondary"] as const;

/** One team's shooters, each a button that shows only that player's shots on the team's court. */
function ShooterList({
  side,
  code,
  list,
  chosen,
  onChoose,
}: {
  side: 0 | 1;
  code: string;
  list: Shooter[];
  chosen: string | null;
  onChoose: (player: string | null) => void;
}) {
  const row = `flex w-full min-w-0 items-baseline justify-between gap-2 rounded-field px-1.5 py-px text-left text-xs leading-[1.125rem] hover:bg-base-200 focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-base-200 aria-pressed:font-bold`;
  return (
    <div className="min-w-0" role="group" aria-label={`${code} shooters`} data-testid="shooter-list">
      <button type="button" className={`${row} font-semibold ${tones[side]}`} aria-pressed={!chosen} onClick={() => onChoose(null)}>
        {code} · All players
      </button>
      {list.map((s) => (
        <button
          type="button"
          key={s.player}
          className={`${row}${s.attempted ? "" : " text-base-content/40"}`}
          aria-pressed={chosen === s.player}
          onClick={() => onChoose(chosen === s.player ? null : s.player)}
          data-testid="shooter"
          data-player={s.player}
        >
          <span className="truncate" title={playerName(s.player)}>
            {playerName(s.player)}
          </span>
          <span className="shrink-0 tabular-nums">
            {s.made}/{s.attempted}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * The Shooting tab, also the dashboard's Shooting detail view: zone heat maps or the shot chart behind a switch, home
 * and away courts either side of a centre column (shooting by area, then each team's shooters). A period filter acts
 * on both courts, a player filter on that player's court; both reset when another game opens.
 */
export function Shooting({
  game,
  view,
  onView,
}: {
  game: GameState;
  view: ShootingTabView;
  onView: (view: ShootingTabView) => void;
}) {
  const [choice, setChoice] = useState<Choice>({ key: game.key, period: null, players: [null, null] });
  const h = game.data.header;
  const fieldGoals: Shot[] = (game.data.points ?? []).filter(isFieldGoal);
  const periods = shotPeriods(fieldGoals);
  const codes = [h?.homeCode ?? "", h?.awayCode ?? ""] as const;
  const teams = sideCodes(h);
  const lists = codes.map((code) => shooters(fieldGoals, code, null));

  // A choice belongs to one game; after a seek back, a period or player not reached yet counts as no choice.
  const own = choice.key === game.key ? choice : { key: game.key, period: null, players: [null, null] as Players };
  const period = own.period && periods.includes(own.period) ? own.period : null;
  const players = own.players.map((p, i) => (p && lists[i]!.some((s) => s.player === p) ? p : null)) as Players;
  const update = (next: Partial<Choice>) => setChoice({ key: game.key, period, players, ...next });
  const choosePlayer = (side: 0 | 1, player: string | null) =>
    update({ players: (side ? [players[0], player] : [player, players[1]]) as Players });

  const chosen = codes.map((code, i) => selectShots(fieldGoals, code, period, players[i as 0 | 1]));
  const byPeriod = codes.map((code) => selectShots(fieldGoals, code, period, null).filter(hasLocation));
  const centreLists = codes.map((code) => shooters(fieldGoals, code, period));
  const missing = countWithoutLocation(chosen.flat());
  const located = fieldGoals.filter(hasLocation);

  const selection = [period, ...players.map((p, i) => p && `${playerName(p)} (${teams[i]})`)].filter(Boolean).join(", ");
  const note = [
    view === "Zones" ? "Field goals by zone, free throws excluded" : "Field goals at their recorded position, free throws excluded",
    view === "Chart" && "Dot made, cross missed",
    missing && `${missing} without a location not shown`,
    selection && `Showing ${selection}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const ready = h && (view === "Zones" ? fieldGoals.length : located.length);

  const controls = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className={switchClass} role="group" aria-label="Period" data-testid="shooting-periods">
        {[null, ...periods].map((p) => (
          <button className={toggleClass} aria-pressed={period === p} key={p ?? "All"} onClick={() => update({ period: p })}>
            {p ?? "All"}
          </button>
        ))}
      </div>
      <div className={switchClass} role="group" aria-label="Shooting view" data-testid="shooting-switch">
        {shootingViews.map((v) => (
          <button className={toggleClass} aria-pressed={view === v} key={v} onClick={() => onView(v)}>
            {v}
          </button>
        ))}
      </div>
    </div>
  );

  const court = (i: 0 | 1) => (
    <div className="mx-auto w-full min-w-0" style={{ maxWidth: FIT_SCREEN_WIDTH }}>
      <TeamShooting game={game} side={i} figures={period || players[i] ? shootingFigures(chosen[i]!) : undefined} />
      {view === "Zones" ? (
        <ZoneCourt team={teams[i]} rows={summarizeZones(chosen[i]!)} />
      ) : (
        <ShotCourt team={teams[i]} shots={h ? chartShots(chosen[i]!, h) : []} />
      )}
    </div>
  );

  return (
    <Panel className="lg:col-span-2">
      <PanelTitle title={view === "Zones" ? "Shot zones" : "Shot chart"} note={note}>
        {controls}
      </PanelTitle>
      {ready ? (
        <div
          className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)_minmax(0,1fr)]"
          data-testid={view === "Zones" ? "zone-courts" : "shot-chart"}
        >
          {court(0)}
          <div className="flex min-w-0 flex-col gap-3 md:order-last md:col-span-2 xl:order-none xl:col-span-1" data-testid="shooting-centre">
            <div data-testid="shooting-areas">
              <div className="mb-1 grid grid-cols-[1fr_auto_1fr] text-[0.65rem] font-extrabold uppercase tracking-[0.1em]">
                <span className={tones[0]}>{teams[0]}</span>
                <span className="text-base-content/60">By area</span>
                <span className={`text-right ${tones[1]}`}>{teams[1]}</span>
              </div>
              <Compare rows={areaRows(byPeriod[0]!, byPeriod[1]!)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([0, 1] as const).map((i) => (
                <ShooterList
                  key={i}
                  side={i}
                  code={teams[i]}
                  list={centreLists[i]!}
                  chosen={players[i]}
                  onChoose={(p) => choosePlayer(i, p)}
                />
              ))}
            </div>
          </div>
          {court(1)}
        </div>
      ) : (
        <Empty text={view === "Zones" ? "Shot zones appear once shots are recorded." : "The shot chart appears once shots are recorded."} />
      )}
    </Panel>
  );
}
