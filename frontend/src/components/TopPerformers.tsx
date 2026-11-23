import type { GameState } from "../../../shared/model.ts";
import { sideCodes } from "../lib/teams.ts";
import { topPerformers, type Leader } from "../lib/performers.ts";
import { tableClass, tdClass, thClass } from "../lib/styles.ts";
import { Empty } from "./ui.tsx";

function Cell({ leader, best }: { leader: Leader | null; best: boolean }) {
  return (
    <td className={`${tdClass} whitespace-normal !text-left align-top`}>
      {leader ? (
        <>
          <span className={`mr-2 tabular-nums ${best ? "font-extrabold text-primary" : "font-semibold"}`}>{leader.value}</span>
          <span className="text-base-content/80">{leader.players.map((p) => p.name).join(", ")}</span>
        </>
      ) : (
        "—"
      )}
    </td>
  );
}

export function TopPerformers({ game }: { game: GameState }) {
  const h = game.data.header;
  const box = game.data.boxscore;
  if (!box?.some((t) => t.players.length)) {
    return <Empty text="Top performers appear once the box score is available." />;
  }
  return (
    <div className="overflow-x-auto">
      <table className={tableClass} data-testid="top-performers">
        <thead>
          <tr>
            <th className={thClass}>Statistic</th>
            <th className={`${thClass} !text-left`}>{sideCodes(h)[0]}</th>
            <th className={`${thClass} !text-left`}>{sideCodes(h)[1]}</th>
          </tr>
        </thead>
        <tbody>
          {topPerformers(box).map(({ key, label, teams: [home, away] }) => (
            <tr key={key}>
              <td className={`${tdClass} font-semibold`}>{label}</td>
              <Cell leader={home} best={!!home && (!away || home.value > away.value)} />
              <Cell leader={away} best={!!away && (!home || away.value > home.value)} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
