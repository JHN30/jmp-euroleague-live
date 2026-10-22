import type { GameState } from "../../shared/model.ts";
import { sideCodes } from "../lib/teams.ts";
import { countWithoutLocation, isFieldGoal, summarizeZones } from "../lib/zones.ts";
import { Empty, Panel, PanelTitle } from "./ui.tsx";
import { ZoneCourt } from "./ZoneCourt.tsx";

export function ShotZones({ game }: { game: GameState }) {
  const h = game.data.header;
  const fieldGoals = (game.data.points ?? []).filter(isFieldGoal);
  const missing = countWithoutLocation(fieldGoals);
  // Labels are TV codes; shots are filtered by the club codes they carry.
  const teams = sideCodes(h);
  const note = `Field goals by zone, free throws excluded${missing ? ` · ${missing} without a location not shown` : ""}`;
  return (
    <Panel className="lg:col-span-2">
      <PanelTitle title="Shot zones" note={note} />
      {h && fieldGoals.length ? (
        <div className="grid gap-4 md:grid-cols-2" data-testid="zone-courts">
          {[h.homeCode, h.awayCode].map((code, i) => (
            <ZoneCourt key={i} team={teams[i]!} rows={summarizeZones(fieldGoals.filter((s) => s.team === code))} />
          ))}
        </div>
      ) : (
        <Empty text="Shot zones appear once shots are recorded." />
      )}
    </Panel>
  );
}
