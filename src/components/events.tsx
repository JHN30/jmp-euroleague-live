import type { Play } from "../../shared/model.ts";

/** One play-by-play row; the team code is colored by side when it is shown. */
export function EventRow({ play: p, homeCode, showTeam }: { play: Play; homeCode?: string; showTeam: boolean }) {
  return (
    <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-base-300/60 py-3 last:border-b-0">
      <time className="text-[0.7rem] font-semibold leading-tight text-base-content/60">
        {p.period}
        <br />
        {p.clock || "—"}
      </time>
      <div className="min-w-0">
        <b className="text-sm font-semibold">
          {showTeam ? (
            <>
              <span className={p.team === homeCode ? "text-primary" : "text-secondary"}>{p.team}</span>{" "}
              {p.player || "Game event"}
            </>
          ) : (
            p.player || p.team || "Game event"
          )}
        </b>
        <p className="mt-0.5 text-xs text-base-content/65">{p.description}</p>
      </div>
      <strong className="text-sm font-black tabular-nums">{p.score?.join("–") ?? ""}</strong>
    </div>
  );
}
