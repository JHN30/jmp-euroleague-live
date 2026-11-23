import type { GameState } from "../../../shared/model.ts";

export function Footer({ game }: { game: GameState }) {
  return (
    <footer
      className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-base-300 pt-6 text-xs text-base-content/60"
      data-testid="footer"
    >
      <b className="text-sm font-extrabold text-base-content/80">
        JMP<span className="ml-1 text-[0.65rem] tracking-widest text-primary">LIVE</span>
      </b>
      <span>
        {game.mode === "live" ? "EuroLeague Live API · experimental demo" : "Recorded source data · not a live broadcast"}{" "}
        · {game.season} / {game.game}
      </span>
      <span className="sm:ml-auto">Standalone research demo</span>
    </footer>
  );
}
