import type { GameListing, GameSchedule, GameState, Header, NextGame } from "../../../shared/model.ts";
import { seasonLabel } from "./format.ts";

/** A local day as the page names it: "Tuesday 2 December". */
export const dayLabel = (time: string | number | Date) =>
  new Date(time).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** The time left until `at` in whole minutes, rounded up: "4 d 03 h 05 m", "21 h 05 m", "5 m"; null once it has passed. */
export function countdown(at: string, now: number): string | null {
  const minutes = Math.ceil((Date.parse(at) - now) / 60_000);
  if (!(minutes > 0)) return null;
  const days = Math.floor(minutes / 1440),
    hours = Math.floor((minutes % 1440) / 60),
    mins = minutes % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days) return `${days} d ${pad(hours)} h ${pad(mins)} m`;
  return hours ? `${hours} h ${pad(mins)} m` : `${mins} m`;
}

/** A game's day: its scheduled start, else the Header's "DD/MM/YYYY" date (local midnight); null when neither is known. */
function dayOf(schedule: GameSchedule | undefined, header: Header | undefined): Date | null {
  if (schedule) return new Date(schedule.start);
  const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(header?.date ?? "");
  return date ? new Date(Number(date[3]), Number(date[2]) - 1, Number(date[1])) : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The listed games of one day by phase, zero parts left out: "4 games · 2 live · 1 final", or "1 game · upcoming". */
function counts(phases: GameState["phase"][]): string {
  const live = phases.filter((p) => p === "in-progress" || p === "finalizing").length,
    final = phases.filter((p) => p === "final").length,
    upcoming = phases.length - live - final;
  const parts = (
    [
      [live, "live"],
      [final, "final"],
      [upcoming, "upcoming"],
    ] as const
  ).filter(([n]) => n > 0);
  const total = plural(phases.length, "game");
  if (phases.length === 1) return `${total} · ${parts[0][1]}`;
  return [total, ...parts.map(([n, word]) => `${n} ${word}`)].join(" · ");
}

export type PageHeadingText = { eyebrow: string; title: string; subline: string | null };

/**
 * The page heading: the season and round, the day (the selected game's, else today), and that day's listed games by
 * phase. With no game listed and the schedule read (`noGames`), the subline names the next game day instead. Unknown
 * parts are left out rather than guessed.
 */
export function pageHeading({
  game,
  listing,
  games,
  next,
  noGames,
  now,
}: {
  game: GameState | null;
  listing: GameListing | undefined;
  games: GameListing[];
  next: NextGame[] | null;
  noGames: boolean;
  now: number;
}): PageHeadingText {
  const schedule = game?.schedule ?? listing?.schedule,
    header = game?.data.header ?? listing?.header;
  const round = (listing || game ? header?.round || schedule?.round : next?.[0]?.schedule.round) || null;
  const season = seasonLabel(game?.season ?? listing?.season ?? games[0]?.season ?? "E2026");
  const day = (listing || game ? dayOf(schedule, header) : null) ?? new Date(now);
  const title = dayLabel(day);
  let subline: string | null = null;
  if (games.length) {
    // The selected game's own phase moves with playback; the others come from the list.
    const phases = games
      .filter((g) => {
        const d = dayOf(g.schedule, g.header);
        return !d || dayLabel(d) === title;
      })
      .map((g) => (game && g.key === game.key ? game.phase : g.phase));
    if (phases.length) subline = counts(phases);
  } else if (noGames) subline = next?.length ? `No games today · next on ${dayLabel(next[0].schedule.start)}` : "No games today";
  return { eyebrow: round ? `${season} · Round ${round}` : season, title, subline };
}
