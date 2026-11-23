import type { Header, Play } from "../../../shared/model.ts";
import { useElementSize } from "../element-size.ts";
import { useFreshIds } from "../fresh.ts";
import { momentRow, teamKeyPlays } from "../lib/moments.ts";
import { EventRow } from "./events.tsx";
import { Empty } from "./ui.tsx";

const LIMIT = 12;
// A compact row is `h-12`. The list shows a whole number of rows (at least two) so none is cut off at the bottom.
const ROW_PX = 48;
const MIN_ROWS = 2;

/** One team's latest baskets, timeouts, and technical-type fouls, newest first; new ones slide in and flash. */
export function KeyPlays({ plays, code, header, gameKey }: { plays: Play[]; code: string; header?: Header; gameKey: string }) {
  const moments = teamKeyPlays(plays, code, LIMIT, header);
  const fresh = useFreshIds(
    moments.map((m) => m.id),
    gameKey,
  );
  const [area, size] = useElementSize<HTMLDivElement>();
  const rows = size ? Math.max(MIN_ROWS, Math.floor(size.height / ROW_PX)) : MIN_ROWS;
  return (
    <div ref={area} className="mt-1 min-h-24 flex-1 lg:min-h-0">
      <div className="overflow-x-hidden overflow-y-auto" style={{ height: rows * ROW_PX }} data-testid="key-plays">
        {moments.map((m) => (
          <EventRow key={m.id} row={momentRow(m)} header={header} fresh={fresh.has(m.id)} compact />
        ))}
        {!moments.length && <Empty text="No key plays yet." />}
      </div>
    </div>
  );
}
