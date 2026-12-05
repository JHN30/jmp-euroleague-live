import { useId, type ReactNode } from "react";
import type { GameListing } from "../../../shared/model.ts";
import { gameTiles, type GameGroup, type GameTile } from "../lib/strip.ts";
import { focusRing } from "../lib/styles.ts";
import { Crest, Dot, TeamName } from "./ui.tsx";

const groupTitles: Record<GameGroup, string> = { live: "Live", upcoming: "Upcoming", finished: "Finished" };

/**
 * The page with no game open: every listed game in its group (live, then upcoming by start time, then finished; an
 * empty group is left out), one card each, which opens that game. `notice` says the game the address named is not
 * available. Before the first list read it shows `Loading games…`; with no games, `empty`.
 */
export function GamesHome({
  games,
  loading,
  notice,
  empty,
  onOpen,
}: {
  games: GameListing[];
  loading: boolean;
  notice: boolean;
  empty: ReactNode;
  onOpen: (key: string) => void;
}) {
  const tiles = gameTiles(games);
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="games-home">
      <p role="status" className={notice ? "rounded-box border border-base-300 bg-base-200 px-4 py-3 text-sm text-base-content/80" : "sr-only"} data-testid="games-notice">
        {notice ? "That game isn't available. Choose one below." : ""}
      </p>
      {loading ? (
        <section className="panel p-8 text-center text-sm text-base-content/60">Loading games…</section>
      ) : !tiles.length ? (
        empty
      ) : (
        (["live", "upcoming", "finished"] as const).map((group) => {
          const shown = tiles.filter((t) => t.group === group);
          return shown.length ? <Group key={group} group={group} tiles={shown} onOpen={onOpen} /> : null;
        })
      )}
    </div>
  );
}

function Group({ group, tiles, onOpen }: { group: GameGroup; tiles: GameTile[]; onOpen: (key: string) => void }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid="games-group" data-group={group}>
      <h2 id={id} className="micro-label flex items-center gap-2">
        {groupTitles[group]}
        <span className="rounded bg-base-300 px-1.5 py-px text-[0.7rem] font-bold text-base-content/70">{tiles.length}</span>
      </h2>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((t) => (
          <li key={t.key} className="min-w-0">
            <GameCard tile={t} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One game: its status (and start time when upcoming), LIVE while in play, then each team with crest, name, and score.
 * Before any team data arrives the status starts with the game number, so such cards still differ.
 */
function GameCard({ tile: t, onOpen }: { tile: GameTile; onOpen: (key: string) => void }) {
  const when = t.group === "upcoming" ? [t.start, t.status === "Scheduled" ? null : t.status].filter(Boolean).join(" · ") || t.status : t.status;
  const status = t.names || t.codes ? when : `${t.title} · ${when}`;
  const team = (i: 0 | 1) => (
    <span className="flex min-h-8 items-center gap-2" data-testid="tile-team">
      <Crest crest={t.crests[i]} code={t.codes?.[i] ?? (i ? "B" : "A")} home={i === 0} className="size-8 text-[0.6rem]" />
      <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-tight">
        {t.names ? <TeamName full={t.names[i]} short={t.shortNames[i]} /> : (t.codes?.[i] ?? (i ? "Away" : "Home"))}
      </span>
      {t.score && <span className="stat-value text-lg leading-none tabular-nums">{t.score[i]}</span>}
    </span>
  );
  return (
    <button
      type="button"
      onClick={() => onOpen(t.key)}
      className={`flex w-full flex-col gap-2 border border-base-300 bg-base-100 p-3 text-left hover:border-base-content/30 ${focusRing}`}
      data-testid="game-tile"
      data-key={t.key}
      data-live={t.live || undefined}
    >
      <span className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-base-content/70">
        <span className="min-w-0 break-words" data-testid="tile-status">
          {status}
        </span>
        {t.live && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/15 px-1.5 py-0.5 text-[0.6rem] font-extrabold text-success">
            <Dot tone="live" />
            LIVE
          </span>
        )}
      </span>
      {team(0)}
      {team(1)}
    </button>
  );
}
