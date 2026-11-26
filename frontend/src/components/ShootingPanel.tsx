import type { GameState } from "../../../shared/model.ts";
import { tvCode } from "../lib/teams.ts";
import { chartShots } from "../lib/shots.ts";
import { countWithoutLocation, isFieldGoal, summarizeZones } from "../lib/zones.ts";
import { ShotCourt } from "./ShotCourt.tsx";
import { ZoneCourt } from "./ZoneCourt.tsx";

export type ShootingView = "zones" | "shots";
type View = ShootingView;
const COLOR = { home: "var(--color-primary)", away: "var(--color-secondary)" } as const;

/** The shot chart's markers, drawn as on the court: a dot for a make, a cross for a miss. */
function Marker({ made, color }: { made: boolean; color: string }) {
  return (
    <svg viewBox="0 0 12 12" className="mr-1 inline-block size-2.5 align-[-0.1em]" aria-hidden="true">
      {made ? (
        <circle cx="6" cy="6" r="4.5" fill={color} />
      ) : (
        <path d="M 2,2 L 10,10 M 2,10 L 10,2" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      )}
    </svg>
  );
}

/**
 * One team's field goals as a zone heat map, or as a shot chart. A click on the court or the buttons asks the dashboard
 * to switch, and it switches both teams together.
 */
export function ShootingPanel({
  game,
  side,
  view,
  onView,
  turn = false,
}: {
  game: GameState;
  side: "home" | "away";
  view: View;
  onView: (view: View) => void;
  /** Turn the court 180 degrees: the away court beside the home one. */
  turn?: boolean;
}) {
  const set = onView;

  const h = game.data.header;
  const code = (side === "home" ? h?.homeCode : h?.awayCode) ?? "";
  const mine = (game.data.points ?? []).filter((s) => isFieldGoal(s) && s.team === code);
  const missing = countWithoutLocation(mine);
  const shots = h ? chartShots(mine, h) : [];
  // Filtered by club code, labelled by TV code.
  const team = tvCode(h, code) || (side === "home" ? "Home" : "Away");
  const unlocated = missing ? `${missing} without a location not shown` : "";
  // Before the first shot the court is drawn empty, so the dashboard keeps its in-game layout.
  const waiting = !shots.length && !missing;
  const key = view === "shots" && shots.length > 0;
  const caption = waiting ? "Shots appear once they are recorded." : [key && "made · missed", unlocated].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-2 pt-2 lg:min-h-0 lg:flex-1" data-testid="shooting-panel" data-view={view}>
      {caption && <div className="flex items-center justify-between gap-2">
        <span
          className="line-clamp-2 min-w-0 text-[0.7rem] leading-snug text-base-content/65"
          title={caption || undefined}
          data-testid="shooting-legend"
        >
          {key ? (
            <>
              <Marker made color={COLOR[side]} />
              made <Marker made={false} color={COLOR[side]} />
              missed
              {unlocated && ` · ${unlocated}`}
            </>
          ) : (
            caption
          )}
        </span>

      </div>}
      {/* The shared buttons are the keyboard route; a click anywhere on the court is the mouse shortcut. The court is as tall as its width
          allows; on a desktop it shrinks, keeping its shape, when the column is too short for it. */}
      <div
        className="cursor-pointer lg:min-h-0 lg:flex-1"
        onClick={() => set(view === "zones" ? "shots" : "zones")}
        data-testid="shooting-court"
      >
        {view === "zones" ? (
          <ZoneCourt key={game.key} team={team} rows={summarizeZones(mine)} fill animate turn={turn} away={side === "away"} />
        ) : (
          <ShotCourt key={game.key} team={team} shots={shots} fill animate gameKey={game.key} turn={turn} />
        )}
      </div>
    </div>
  );
}
