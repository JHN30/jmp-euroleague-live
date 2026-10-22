import type { ReactNode } from "react";
import type { GameState } from "../../shared/model.ts";
import { FIT_SCREEN_WIDTH } from "../lib/court.ts";
import { sideCodes } from "../lib/teams.ts";
import { countWithoutLocation, isFieldGoal, summarizeZones } from "../lib/zones.ts";
import { TeamShooting } from "./TeamShooting.tsx";
import { Empty, Panel, PanelTitle } from "./ui.tsx";
import { ZoneCourt } from "./ZoneCourt.tsx";

/** Both teams' zone heat maps, each under its team shooting header; `controls` sit beside the title. */
export function ShotZones({ game, controls }: { game: GameState; controls?: ReactNode }) {
  const h = game.data.header;
  const fieldGoals = (game.data.points ?? []).filter(isFieldGoal);
  const missing = countWithoutLocation(fieldGoals);
  // Labels are TV codes; shots are filtered by the club codes they carry.
  const teams = sideCodes(h);
  const note = `Field goals by zone, free throws excluded${missing ? ` · ${missing} without a location not shown` : ""}`;
  return (
    <Panel className="lg:col-span-2">
      <PanelTitle title="Shot zones" note={note}>
        {controls}
      </PanelTitle>
      {h && fieldGoals.length ? (
        <div className="grid gap-4 md:grid-cols-2" data-testid="zone-courts">
          {[h.homeCode, h.awayCode].map((code, i) => (
            <div key={i} className="mx-auto w-full min-w-0" style={{ maxWidth: FIT_SCREEN_WIDTH }}>
              <TeamShooting game={game} side={i as 0 | 1} />
              <ZoneCourt team={teams[i]!} rows={summarizeZones(fieldGoals.filter((s) => s.team === code))} />
            </div>
          ))}
        </div>
      ) : (
        <Empty text="Shot zones appear once shots are recorded." />
      )}
    </Panel>
  );
}
