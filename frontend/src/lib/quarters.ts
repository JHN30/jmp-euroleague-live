import type { Play, TeamBox } from "../../../shared/model.ts";
import { playerName } from "./events.ts";

const order = (s: string) => (s.startsWith("Extra") ? 4 + Number(s.replace("Extra", "")) : Number(s.replace("Quarter", "")));

/** The period number of a header label: `Q3` is 3, `OT1` is 5; anything else is 0. */
export const periodNumber = (label: string | undefined) => {
  const m = label?.match(/^(Q|OT)(\d+)$/);
  return m ? Number(m[2]) + (m[1] === "OT" ? 4 : 0) : 0;
};

/** Q1 to Q4 always, then every overtime the feed reported, in game order, with their short labels (`Q1`, `OT1`). */
export function periodColumns(box: TeamBox[] | undefined) {
  const reported = (box ?? []).flatMap((t) => Object.keys(t.quarters));
  const keys = [...new Set(["Quarter1", "Quarter2", "Quarter3", "Quarter4", ...reported])].sort((a, b) => order(a) - order(b));
  return keys.map((key) => ({ key, n: order(key), label: key.replace("Quarter", "Q").replace("Extra", "OT") }));
}

/** A period has been played once it is the current one or earlier, or either team has scored in it. */
export const periodPlayed = (box: TeamBox[], key: string, n: number, current: number) =>
  n <= current || box.some((t) => (t.quarters[key] ?? 0) > 0);

/** The score after each period column, home first; null for a period either team has no score for yet. */
export function runningScores(box: TeamBox[], keys: string[]): ([number, number] | null)[] {
  const sums = [0, 0];
  return keys.map((key) => {
    const points = box.slice(0, 2).map((t) => t.quarters[key]);
    if (points.length < 2 || points.some((p) => p === undefined)) return null;
    points.forEach((p, i) => (sums[i] += p!));
    return [sums[0], sums[1]];
  });
}


/**
 * A play that adds to its team's foul count: a player's foul of any kind (`CM`, `OF`, the technicals `CMT1`/`CMT2`, the
 * unsportsmanlike and disqualifying `CMU_*`/`CMD*`). Coach (`C`) and bench (`B`) technicals do not. Counted this way, the
 * fouls add up to Header's whole-game FoultsA/B in every recording.
 */
const teamFoul = (p: Play) => p.type === "OF" || p.type.startsWith("CM");

/** Team fouls reset each quarter; the overtimes count together with Q4 (FIBA). */
const foulBlock = (n: number) => Math.min(n, 4);

/** From this many team fouls in the block, every further foul gives free throws. */
export const PENALTY_FOULS = 4;

/** Each team's fouls (home first) in the current period's block, from play-by-play. `codes` are the club codes. */
export function periodFouls(plays: Play[], codes: [string, string], period: string | undefined): [number, number] {
  const block = foulBlock(periodNumber(period));
  const fouls: [number, number] = [0, 0];
  if (!block) return fouls;
  for (const p of plays) {
    const i = codes.indexOf(p.team);
    if (i >= 0 && teamFoul(p) && foulBlock(periodNumber(p.period)) === block) fouls[i]++;
  }
  return fouls;
}

const clockSeconds = (clock: string | undefined) => {
  const m = clock?.match(/^(\d+):(\d+)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.NaN;
};
/** A period's timeout limit (FIBA, which EuroLeague follows): 2 in the first half, 3 in the second, 1 per overtime. */
export const timeoutLimit = (period: string | undefined) => {
  const n = Math.max(1, periodNumber(period));
  return n <= 2 ? 2 : n <= 4 ? 3 : 1;
};

/** The first half, the second half, then each overtime on its own. */
const timeoutBlock = (n: number) => (n <= 2 ? 1 : n <= 4 ? 2 : n);

/**
 * Each team's timeouts left (home first) in the current period's block, from its own `TOUT` plays (not TV timeouts):
 * 2 in the first half, 3 in the second half but at most 2 in Q4's last two minutes (`clock` at 2:00 or less), and 1 in
 * each overtime. Unused timeouts do not carry over.
 */
export function timeoutsLeft(plays: Play[], codes: [string, string], period: string | undefined, clock: string | undefined): [number, number] {
  const n = Math.max(1, periodNumber(period));
  const allowance = timeoutLimit(period);
  const late = n === 4 && clockSeconds(clock) <= 120;
  const left = codes.map((code) => {
    const taken = plays.filter((p) => p.type === "TOUT" && p.team === code && timeoutBlock(periodNumber(p.period)) === timeoutBlock(n));
    const lateTaken = taken.filter((p) => periodNumber(p.period) === 4 && clockSeconds(p.clock) <= 120).length;
    return Math.max(0, late ? Math.min(allowance - taken.length, 2 - lateTaken) : allowance - taken.length);
  });
  return [left[0], left[1]];
}

/** One block of timeouts: its label, its limit, and how many each team (home first) took in it. */
export type TimeoutBlock = { label: string; limit: number; taken: [number, number] };

/**
 * Timeouts taken per block from the teams' own `TOUT` plays (not TV timeouts): the 1st and 2nd half always, then each
 * overtime once played, labelled "OT" when there is one and "OT1", "OT2"… when there are more.
 */
export function timeoutsTaken(plays: Play[], codes: [string, string]): TimeoutBlock[] {
  const overtimes = Math.max(0, ...plays.map((p) => periodNumber(p.period) - 4));
  const blocks: (TimeoutBlock & { block: number })[] = [
    { block: 1, label: "1st half", limit: 2, taken: [0, 0] },
    { block: 2, label: "2nd half", limit: 3, taken: [0, 0] },
    ...Array.from({ length: overtimes }, (_, i) => ({
      block: 5 + i,
      label: overtimes === 1 ? "OT" : `OT${i + 1}`,
      limit: 1,
      taken: [0, 0] as [number, number],
    })),
  ];
  for (const p of plays) {
    const i = codes.indexOf(p.team);
    const n = periodNumber(p.period);
    if (p.type !== "TOUT" || i < 0 || !n) continue;
    const b = blocks.find((x) => x.block === timeoutBlock(n));
    if (b) b.taken[i]++;
  }
  return blocks.map(({ label, limit, taken }) => ({ label, limit, taken }));
}

/**
 * A fouled-out or ejected player, or a technical, unsportsmanlike, or flagrant foul, with who, what, and when.
 * `playerId` is the play's player id ("" for a coach or bench technical), which matches the box score's `Player.id`.
 */
export type FoulIncident = { who: string; playerId: string; what: string; period: string; clock: string };

const technical = (type: string) => type.startsWith("CMT");
const unsportsmanlike = (type: string) => type.startsWith("CMU");

/**
 * Each team's foul incidents (home first), in game order, from play-by-play:
 * - "fouled out" at a player's fifth foul, counted as team fouls are (`CM…` and `OF`);
 * - "ejected" at a disqualifying foul (`CMD…`) or a player's second technical or unsportsmanlike foul in any mix (FIBA);
 *   a player out either way is listed once, at whichever came first;
 * - every technical, unsportsmanlike foul (named as the feed names it, "Disruptive Foul (1)" as "disruptive foul"), and
 *   coach (`C`) or bench (`B`) technical.
 */
export function foulIncidents(plays: Play[], codes: [string, string]): [FoulIncident[], FoulIncident[]] {
  const found: [FoulIncident[], FoulIncident[]] = [[], []];
  const fouls = new Map<string, number>(),
    serious = new Map<string, number>(),
    out = new Set<string>();
  for (const p of [...plays].sort((a, b) => a.order - b.order)) {
    const i = codes.indexOf(p.team);
    if (i < 0) continue;
    const at = { playerId: p.playerId, period: p.period, clock: p.clock };
    if (p.type === "C" || p.type === "B") {
      found[i].push({ who: p.type === "C" ? "Coach" : "Bench", what: "technical", ...at });
      continue;
    }
    if (!teamFoul(p)) continue;
    const id = p.playerId || p.player;
    const who = playerName(p.player);
    if (technical(p.type) || unsportsmanlike(p.type)) {
      const what = technical(p.type) ? "technical" : p.description.replace(/\s*\(\d+\)\s*$/, "").toLowerCase() || "unsportsmanlike foul";
      found[i].push({ who, what, ...at });
    }
    const count = (fouls.get(id) ?? 0) + 1;
    fouls.set(id, count);
    const strikes = (serious.get(id) ?? 0) + (technical(p.type) || unsportsmanlike(p.type) ? 1 : 0);
    serious.set(id, strikes);
    if (out.has(id)) continue;
    const ejected = p.type.startsWith("CMD") || strikes >= 2;
    if (ejected || count >= 5) {
      out.add(id);
      found[i].push({ who, what: ejected ? "ejected" : "fouled out", ...at });
    }
  }
  return found;
}
