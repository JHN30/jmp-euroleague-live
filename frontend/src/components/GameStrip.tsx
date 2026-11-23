import type { GameListing } from "../../../shared/model.ts";
import { gameTiles } from "../lib/strip.ts";
import { focusRing } from "../lib/styles.ts";
import { Dot } from "./ui.tsx";

/**
 * Every listed game as a tile; a click switches the page to that game. The tiles share the full width and scroll
 * sideways only once they would be narrower than 10rem.
 */
export function GameStrip({
  games,
  selected,
  onSelect,
}: {
  games: GameListing[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <nav aria-label="Games" className="-mx-1 overflow-x-auto px-1 pt-1 pb-2" data-testid="game-strip">
      <ul className="flex gap-2">
        {gameTiles(games).map((t) => {
          const current = t.key === selected;
          return (
            <li key={t.key} className="min-w-40 flex-1">
              <button
                type="button"
                onClick={() => onSelect(t.key)}
                aria-current={current ? "true" : undefined}
                className={`flex w-full flex-col gap-0.5 border px-3 py-2 text-left ${focusRing} ${current ? "border-primary/60 bg-primary/10" : "border-base-300 bg-base-100 hover:border-base-content/30"}`}
                data-testid="game-tile"
                data-key={t.key}
                data-live={t.live || undefined}
              >
                <span className="flex items-center justify-between gap-2 text-xs font-extrabold tracking-wide">
                  {t.codes ? (
                    <span>
                      <span className="text-primary">{t.codes[0]}</span>
                      <span className="text-base-content/50"> – </span>
                      <span className="text-secondary">{t.codes[1]}</span>
                    </span>
                  ) : (
                    <span>{t.title}</span>
                  )}
                  {t.live && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-1.5 py-0.5 text-[0.6rem] text-success">
                      <Dot tone="live" />
                      LIVE
                    </span>
                  )}
                </span>
                <span className="text-sm font-extrabold tabular-nums">
                  {t.score ? `${t.score[0]} : ${t.score[1]}` : (t.start ?? "—")}
                </span>
                <span className="truncate text-[0.7rem] font-semibold text-base-content/65">{t.status}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
