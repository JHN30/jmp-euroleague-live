import type { GameState, Header } from "../../shared/model.ts";
import { stamp } from "../lib/format.ts";
import { focusRing, selectClass } from "../lib/styles.ts";

type Replay = NonNullable<GameState["replay"]>;

/** Playback controls: shared by every viewer in --replay mode, or this viewer's own for a downloaded finished game. */
export function ReplayLab({
  replay: r,
  header,
  ready,
  shared,
  control,
}: {
  replay: Replay;
  header?: Header;
  ready: boolean;
  shared: boolean;
  control: (command: unknown) => void;
}) {
  const shortcut = `text-xs font-semibold text-base-content/70 hover:text-primary ${focusRing}`;
  return (
    <section className="panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <b className="text-sm font-bold text-primary">↻ Replay lab</b>
        <span className="order-3 w-full text-xs text-base-content/65 sm:order-none sm:w-auto">
          {[header && `${header.home} – ${header.away}`, header?.date, shared ? "shared playback" : "your own playback"]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <time className="ml-auto text-sm font-bold tabular-nums">{stamp(r.position)}</time>
      </div>
      <div className="mt-4 flex items-center gap-3 sm:gap-5">
        <button
          className={`min-w-[5.5rem] rounded-field bg-primary px-4 py-2 text-sm font-bold text-primary-content hover:brightness-110 disabled:cursor-wait disabled:opacity-50 ${focusRing}`}
          disabled={!ready}
          onClick={() => control({ action: r.playing ? "pause" : "play" })}
        >
          {r.playing ? "Ⅱ Pause" : "▶ Play"}
        </button>
        <label className="sr-only" htmlFor="seek">
          Replay position
        </label>
        <input
          id="seek"
          className="min-w-0 flex-1 cursor-pointer accent-primary"
          type="range"
          min={r.start}
          max={r.end}
          value={r.position}
          onChange={(e) => control({ action: "seek", position: Number(e.target.value) })}
        />
        <label className="sr-only" htmlFor="speed">
          Playback speed
        </label>
        <select
          id="speed"
          className={selectClass}
          value={r.speed}
          onChange={(e) => control({ action: "speed", speed: Number(e.target.value) })}
        >
          {[1, 2, 5, 10, 30, 50].map((n) => (
            <option key={n} value={n}>
              {n}× speed
            </option>
          ))}
        </select>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button className={shortcut} onClick={() => control({ action: "seek", position: r.start })}>
          Pregame
        </button>
        {r.tipOff !== undefined && (
          <button className={shortcut} onClick={() => control({ action: "seek", position: r.tipOff })}>
            Tip-off
          </button>
        )}
        <button className={shortcut} onClick={() => control({ action: "seek", position: r.end })}>
          Final state
        </button>
        <span className="ml-auto hidden text-xs text-base-content/60 sm:inline">
          Times shown in your browser’s timezone · no upstream requests
        </span>
      </div>
    </section>
  );
}
