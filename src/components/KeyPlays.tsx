import type { Header, Play } from "../../shared/model.ts";
import { useFreshIds } from "../fresh.ts";
import { momentRow, teamKeyPlays } from "../lib/moments.ts";
import { EventRow } from "./events.tsx";
import { Empty } from "./ui.tsx";

const LIMIT = 12;

/** One team's latest baskets, timeouts, and technical-type fouls, newest first; new ones slide in and flash. */
export function KeyPlays({ plays, code, header, gameKey }: { plays: Play[]; code: string; header?: Header; gameKey: string }) {
  const moments = teamKeyPlays(plays, code, LIMIT);
  const fresh = useFreshIds(
    moments.map((m) => m.id),
    gameKey,
  );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="key-plays">
      {moments.map((m) => (
        <EventRow key={m.id} row={momentRow(m)} header={header} fresh={fresh.has(m.id)} />
      ))}
      {!moments.length && <Empty text="No key plays yet." />}
    </div>
  );
}
