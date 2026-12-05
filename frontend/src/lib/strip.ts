import type { GameListing } from "../../../shared/model.ts";
import { phaseLabels, startText } from "./format.ts";
import { breakLabel } from "./moments.ts";
import { crestUrl, shortName, teamName } from "./teams.ts";

/** Where a game is listed on the games home screen. */
export type GameGroup = "live" | "upcoming" | "finished";

/**
 * One game on the games home screen. `codes` is null when neither the Header nor the schedule names both teams;
 * `names` are the Header's, else the schedule's, title case (null when neither has them); `shortNames` and `crests`
 * come from the clubs list (null each when missing). `score` is the Header's, shown once the game is under way;
 * `start` the start time of an upcoming game; `status` the period and clock, a break, Finalizing, Final, or the
 * waiting phase.
 */
export type GameTile = {
  key: string;
  group: GameGroup;
  codes: [string, string] | null;
  names: [string, string] | null;
  shortNames: [string | null, string | null];
  crests: [string | null, string | null];
  title: string;
  score: [number, number] | null;
  start: string | null;
  status: string;
  live: boolean;
};

// Live and finalizing first, then upcoming, then finished.
const group = (phase: GameListing["phase"]) =>
  phase === "in-progress" || phase === "finalizing" ? 0 : phase === "final" ? 2 : 1;
const groups: GameGroup[] = ["live", "upcoming", "finished"];

function status(g: GameListing) {
  const h = g.header;
  // Collection states the feed phase cannot show: due without a slot, or stopped at the maximum tracking time.
  if (g.collection === "excluded") return "Not followed live";
  if (g.collection === "expired") return "Updates stopped";
  switch (g.phase) {
    case "final":
      return "Final";
    case "finalizing":
      return "Finalizing";
    case "in-progress":
      if (h?.period) return h.clock ? `${h.period} · ${h.clock}` : h.period;
      return breakLabel(h) ?? phaseLabels["in-progress"];
    default:
      return g.schedule ? "Scheduled" : phaseLabels[g.phase];
  }
}

/**
 * The home screen's tiles in display order: live games first, then upcoming ones by start time (those without one after),
 * then finished ones; within a group the list keeps its own order. Only a live-mode game in play is `live`.
 */
export function gameTiles(games: GameListing[]): GameTile[] {
  const startOf = (g: GameListing) => (g.schedule ? Date.parse(g.schedule.start) : Infinity);
  const order = (a: { g: GameListing; i: number }, b: { g: GameListing; i: number }) => {
    const ga = group(a.g.phase),
      gb = group(b.g.phase);
    if (ga !== gb) return ga - gb;
    if (ga === 1 && startOf(a.g) !== startOf(b.g)) return startOf(a.g) < startOf(b.g) ? -1 : 1;
    return a.i - b.i;
  };
  return games
    .map((g, i) => ({ g, i }))
    .sort(order)
    .map(({ g }) => {
      const h = g.header,
        upcoming = group(g.phase) === 1;
      // TV codes, this season's display codes: from Header, else the schedule, else the club codes.
      const home = h?.tvCodes?.[0] || h?.homeCode || g.schedule?.tvCodes?.[0] || g.schedule?.home,
        away = h?.tvCodes?.[1] || h?.awayCode || g.schedule?.tvCodes?.[1] || g.schedule?.away;
      const codes: [string, string] | null = home && away ? [home, away] : null;
      const named = h?.home && h.away ? [h.home, h.away] : g.schedule?.names;
      return {
        key: g.key,
        group: groups[group(g.phase)],
        codes,
        names: named?.[0] && named[1] ? [teamName(named[0]), teamName(named[1])] : null,
        shortNames: [shortName(g.schedule, 0), shortName(g.schedule, 1)],
        crests: [crestUrl(g.schedule, 0), crestUrl(g.schedule, 1)],
        title: codes ? `${codes[0]} – ${codes[1]}` : `Game ${g.game}`,
        score: !upcoming && h ? h.score : null,
        start: upcoming && g.schedule ? startText(g.schedule) : null,
        status: status(g),
        live: g.mode === "live" && group(g.phase) === 0 && g.collection !== "expired",
      };
    });
}
