import { useState } from "react";
import type { NextGame } from "../../../shared/model.ts";
import { countdown, dayLabel } from "../lib/heading.ts";
import { hourMinute } from "../lib/status.ts";
import { crestUrl } from "../lib/teams.ts";

/**
 * The no-games panel in `--auto`: the next round, a countdown to its first tip-off (by the minute), and its games under
 * each local day, one row per game with its local time and both clubs (without a round: the first game's day as the
 * title). Below 640 px the clubs show their TV codes, as the game strip does.
 */
export function NextGameDay({ games, now }: { games: NextGame[]; now: number }) {
  const first = games[0].schedule;
  const left = countdown(first.start, now);
  // The games under each local day, in order (they arrive by start).
  const days: { day: string; games: NextGame[] }[] = [];
  for (const g of games) {
    const day = dayLabel(g.schedule.start);
    if (days.at(-1)?.day === day) days.at(-1)!.games.push(g);
    else days.push({ day, games: [g] });
  }
  return (
    <section className="panel p-4 sm:p-6" data-testid="next-games">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="micro-label">Next games</p>
          <h2 className="mt-1 text-lg font-bold sm:text-xl" data-testid="next-title">
            {first.round ? `Round ${first.round}` : dayLabel(first.start)}
          </h2>
        </div>
        <p className="text-sm text-base-content/70" data-testid="next-countdown">
          {left ? (
            <>
              First tip-off in <strong className="font-bold tabular-nums text-base-content">{left}</strong>
            </>
          ) : (
            "Starting soon"
          )}
        </p>
      </div>
      {days.map(({ day, games: dayGames }) => (
        <div key={day} className="mt-4" data-testid="next-day">
          {first.round && (
            <h3 className="micro-label mb-1" data-testid="next-day-label">
              {day}
            </h3>
          )}
          <ul className="border-t border-base-300">
            {dayGames.map(({ game, schedule }) => (
              <li
                key={game}
                className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-base-300 py-2.5 last:border-b-0 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-3"
                data-testid="next-game"
              >
                <time className="text-sm font-semibold tabular-nums text-base-content/70" dateTime={schedule.start}>
                  {hourMinute(schedule.start)}
                </time>
                <Club side={0} code={schedule.tvCodes?.[0]} name={schedule.names?.[0]} crest={crestUrl(schedule, 0)} />
                <span className="text-xs text-base-content/50">vs</span>
                <Club side={1} code={schedule.tvCodes?.[1]} name={schedule.names?.[1]} crest={crestUrl(schedule, 1)} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** One club: the crest (or a badge in the side's colour) beside the name, the TV code below 640 px; home faces "vs". */
function Club({ side, code, name, crest }: { side: 0 | 1; code?: string; name?: string; crest: string | null }) {
  const home = side === 0;
  // A crest that fails to load falls back to the badge.
  const [failed, setFailed] = useState<string | null>(null);
  const showCrest = !!crest && failed !== crest;
  const fallback = home ? "Home" : "Away";
  return (
    <span className={`flex min-w-0 items-center gap-2 ${home ? "flex-row-reverse text-right" : ""}`}>
      <span
        className={`grid size-8 shrink-0 place-items-center rounded-box text-[0.6rem] font-extrabold ${showCrest ? "" : home ? "border border-primary/40 bg-primary/10 text-primary" : "border border-secondary/40 bg-secondary/10 text-secondary"}`}
      >
        {showCrest ? (
          <img src={crest} alt="" referrerPolicy="no-referrer" className="size-full object-contain" onError={() => setFailed(crest)} />
        ) : (
          (code ?? (home ? "A" : "B"))
        )}
      </span>
      <span className="min-w-0 text-sm font-semibold leading-tight">
        <span className="sm:hidden" data-testid="next-code">
          {code ?? name ?? fallback}
        </span>
        <span className="hidden break-words sm:inline" data-testid="next-name">
          {name ?? code ?? fallback}
        </span>
      </span>
    </span>
  );
}
