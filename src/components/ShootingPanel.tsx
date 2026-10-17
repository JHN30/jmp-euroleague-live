import type { GameState } from "../../shared/model.ts";
import { chartShots } from "../lib/shots.ts";
import { countWithoutLocation, isFieldGoal, summarizeZones } from "../lib/zones.ts";
import { ShotCourt } from "./ShotCourt.tsx";
import { ZoneCourt } from "./ZoneCourt.tsx";

export type ShootingView = "zones" | "shots";
type View = ShootingView;
const views: { view: View; label: string }[] = [
  { view: "zones", label: "Zones" },
  { view: "shots", label: "Shots" },
];

/**
 * One team's field goals as a zone heat map, or as a shot chart. A click on the court or the buttons asks the dashboard
 * to switch, and it switches both teams together.
 */
export function ShootingPanel({
  game,
  side,
  view,
  onView,
}: {
  game: GameState;
  side: "home" | "away";
  view: View;
  onView: (view: View) => void;
}) {
  const set = onView;

  const h = game.data.header;
  const code = (side === "home" ? h?.homeCode : h?.awayCode) ?? "";
  const mine = (game.data.points ?? []).filter((s) => isFieldGoal(s) && s.team === code);
  const missing = countWithoutLocation(mine);
  const shots = h ? chartShots(mine, h) : [];
  const team = code || (side === "home" ? "Home" : "Away");

  if (!shots.length)
    return (
      <p className="grid flex-1 place-items-center py-4 text-center text-xs text-base-content/60" data-testid="shooting-panel" data-view="empty">
        Shots appear once they are recorded.
      </p>
    );
  return (
    <div className="flex flex-col gap-2 pt-2" data-testid="shooting-panel" data-view={view}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[0.7rem] text-base-content/65">
          {missing ? `${missing} without a location not shown` : view === "zones" ? "Field goals by zone" : "Field goals by position"}
        </span>
        <div className="flex shrink-0 gap-1" role="group" aria-label={`${team} shooting view`}>
          {views.map(({ view: v, label }) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => set(v)}
              className={`rounded-field border px-2 py-0.5 text-[0.65rem] font-bold ${view === v ? "border-base-content/40 bg-base-300/60" : "border-base-300 text-base-content/70"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {/* The buttons are the keyboard route; a click anywhere on the court is the mouse shortcut. The court is as tall as its width allows. */}
      <div
        className="cursor-pointer"
        onClick={() => set(view === "zones" ? "shots" : "zones")}
        data-testid="shooting-court"
      >
        {view === "zones" ? (
          <ZoneCourt key={game.key} team={team} rows={summarizeZones(mine)} fill animate />
        ) : (
          <ShotCourt key={game.key} team={team} shots={shots} fill animate gameKey={game.key} />
        )}
      </div>
    </div>
  );
}
