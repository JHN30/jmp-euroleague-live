import type { Play, Player, TeamBox } from "../../../shared/model.ts";
import { minutesPlayed } from "./boxstats.ts";
import { playerName } from "./events.ts";
import { elapsedSeconds, gameSpan } from "./flow.ts";

/**
 * One spell on court in game seconds, with where it began and ended ("Q2 06:12"), the player's points in it, and how the
 * team's margin moved during it.
 */
export type Stint = { start: number; end: number; from: string; to: string; points: number; plusMinus: number; open: boolean };
/** A basket (1 to 3 points) or a foul (its number in the player's count) at a game second. */
export type Mark = { seconds: number; at: string } & ({ kind: "basket"; points: number } | { kind: "foul"; count: number });
export type PlayerRotation = {
  player: Player;
  stints: Stint[];
  marks: Mark[];
  /** Rebuilt from the substitutions; `boxSeconds` is the box score's own figure. */
  seconds: number;
  boxSeconds: number;
  matches: boolean;
  onCourt: boolean;
  dnp: boolean;
  /** The team's margin with the player on court minus its margin with them off; null for a player who didn't play. */
  onOff: number | null;
};
/**
 * A five on court together: its time, the points it scored and conceded and the margin change in that time, and its
 * stretches on court in game seconds. `names` are surnames (with the initial when two teammates share one), `full` the
 * short names ("C. Jones").
 */
export type Lineup = {
  ids: string[];
  names: string[];
  full: string[];
  seconds: number;
  plusMinus: number;
  pointsFor: number;
  pointsAgainst: number;
  spans: [number, number][];
};
export type TeamRotation = { players: PlayerRotation[]; lineups: Lineup[]; differ: number };

/** Rebuilt minutes within this many seconds of the box score count as a match. */
export const MATCH_SECONDS = 2;
const basketPoints: Record<string, number> = { "2FGM": 2, "3FGM": 3, FTM: 1 };
const isFoul = (type: string) => type === "CM" || type === "OF" || type.startsWith("CMU") || type.startsWith("CMT");
const foulCount = (play: Play) => Number(play.description.match(/\((\d+)\)\s*$/)?.[1]) || 0;
const at = (play: Play) => `${play.period} ${play.clock}`;
const id = (s: string) => s.trim();

/** "Q4 00:00" at the end of regulation, "OT1 00:00" after the first overtime. */
const endLabel = (length: number) => (length <= 2400 ? "Q4 00:00" : `OT${(length - 2400) / 300} 00:00`);

/**
 * Each team's stints, marks, minutes check, and most-used lineups, from the substitutions in play-by-play. Starters are on
 * court from 0:00; an IN opens a stint and an OUT closes it, matched by player ID (names are spelled differently across
 * feeds). An IN while on court, or an OUT while off, is skipped and left for the minutes check to show. A stint still open
 * ends at the end of a final game, or at the latest play while it is live. Plus/minus follows the score through both
 * teams' plays, from this team's side.
 */
export function rotations(box: TeamBox[] | undefined, plays: Play[], codes: [string, string], final: boolean): TeamRotation[] {
  if (!box || box.length < 2) return [];
  const { end, length } = gameSpan(plays, final);
  const latest = [...plays].reverse().find((p) => elapsedSeconds(p) !== undefined);
  const openLabel = final ? endLabel(length) : latest ? at(latest) : "Q1 10:00";
  return box.slice(0, 2).map((team, side) => {
    const code = codes[side];
    const ids = new Set(team.players.map((p) => id(p.id)));
    const stints = new Map<string, Stint[]>(),
      marks = new Map<string, Mark[]>(),
      open = new Map<string, { start: number; from: string; margin: number }>();
    for (const p of team.players) {
      stints.set(id(p.id), []);
      marks.set(id(p.id), []);
      if (p.starter) open.set(id(p.id), { start: 0, from: "Q1 10:00", margin: 0 });
    }
    const lineups = new Map<string, { seconds: number; pointsFor: number; pointsAgainst: number; spans: [number, number][] }>();
    let since = 0,
      margin = 0,
      score: [number, number] = [0, 0],
      sinceScore: [number, number] = [0, 0];
    // Credit the span and the points since the last change to the five on court, when there are exactly five.
    const credit = (until: number) => {
      const scored = score[0] - sinceScore[0],
        conceded = score[1] - sinceScore[1];
      if (open.size === 5 && (until > since || scored || conceded)) {
        const key = [...open.keys()].sort().join("|");
        const l = lineups.get(key) ?? { seconds: 0, pointsFor: 0, pointsAgainst: 0, spans: [] };
        const last = l.spans.at(-1);
        if (until > since) {
          if (last && last[1] === since) last[1] = until;
          else l.spans.push([since, until]);
        }
        lineups.set(key, { ...l, seconds: l.seconds + Math.max(0, until - since), pointsFor: l.pointsFor + scored, pointsAgainst: l.pointsAgainst + conceded });
      }
      since = Math.max(since, until);
      sinceScore = score;
    };
    for (const play of plays) {
      if (play.score) {
        score = side ? [play.score[1], play.score[0]] : [play.score[0], play.score[1]];
        margin = score[0] - score[1];
      }
      const who = id(play.playerId);
      if (play.team !== code || !ids.has(who)) continue;
      const seconds = elapsedSeconds(play);
      if (seconds === undefined) continue;
      if (play.type === "IN" && !open.has(who)) {
        credit(seconds);
        open.set(who, { start: seconds, from: at(play), margin });
      } else if (play.type === "OUT" && open.has(who)) {
        credit(seconds);
        const s = open.get(who)!;
        open.delete(who);
        stints.get(who)!.push({ start: s.start, end: seconds, from: s.from, to: at(play), points: 0, plusMinus: margin - s.margin, open: false });
      } else if (basketPoints[play.type]) {
        marks.get(who)!.push({ seconds, at: at(play), kind: "basket", points: basketPoints[play.type] });
      } else if (isFoul(play.type)) {
        marks.get(who)!.push({ seconds, at: at(play), kind: "foul", count: foulCount(play) });
      }
    }
    credit(end);
    for (const [who, s] of open)
      stints.get(who)!.push({ start: s.start, end, from: s.from, to: openLabel, points: 0, plusMinus: margin - s.margin, open: !final });
    const players = team.players.map((player): PlayerRotation => {
      const own = stints.get(id(player.id))!,
        mine = marks.get(id(player.id))!;
      for (const s of own)
        s.points = mine.reduce((sum, m) => sum + (m.kind === "basket" && m.seconds >= s.start && m.seconds <= s.end ? m.points : 0), 0);
      const seconds = own.reduce((sum, s) => sum + s.end - s.start, 0);
      const boxSeconds = Math.round(minutesPlayed(player.minutes) * 60);
      const dnp = !own.length && boxSeconds === 0;
      // On: the margin change during the player's stints; off: the rest of the team's margin so far.
      const on = own.reduce((sum, s) => sum + s.plusMinus, 0);
      return {
        onOff: dnp ? null : on - (margin - on),
        player,
        stints: own,
        marks: mine,
        seconds,
        boxSeconds,
        // Live, the box score's minutes trail the play-by-play clock, so only a final game is checked.
        matches: !final || Math.abs(seconds - boxSeconds) <= MATCH_SECONDS,
        onCourt: own.some((s) => s.open),
        dnp,
      };
    });
    // Starters first, then the bench, then those who didn't play; by minutes within each.
    players.sort((a, b) => Number(a.dnp) - Number(b.dnp) || Number(b.player.starter) - Number(a.player.starter) || b.seconds - a.seconds);
    const names = new Map(team.players.map((p) => [id(p.id), playerName(p.name)]));
    const surname = (short: string) => short.replace(/^\S\. /, "");
    const shared = new Set([...names.values()].map(surname).filter((s, i, all) => all.indexOf(s) !== i));
    return {
      players,
      differ: players.filter((p) => !p.matches).length,
      lineups: [...lineups]
        .sort((a, b) => b[1].seconds - a[1].seconds)
        .slice(0, 5)
        .map(([key, l]) => {
          const ids = key.split("|");
          const full = ids.map((k) => names.get(k) ?? k);
          return { ids, full, names: full.map((n) => (shared.has(surname(n)) ? n : surname(n))), plusMinus: l.pointsFor - l.pointsAgainst, ...l };
        }),
    };
  });
}
