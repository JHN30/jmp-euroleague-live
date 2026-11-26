import { periodLabel, type GameState, type Header, type Play } from "../../../shared/model.ts";
import { describe, gameCounts, playerName, type EventRowData } from "./events.ts";
import { periodNumber } from "./quarters.ts";
import { extendRun, RUN_POINTS, type Run } from "./scoring.ts";
import { tvCode } from "./teams.ts";

export type StatusTone = "live" | "pause" | "end";
export type GameStatus = { label: string; tone: StatusTone };

/** The latest play that is not a substitution; substitutions are logged during stoppages and say nothing about play. */
function lastRealPlay(plays: Play[]) {
  for (let i = plays.length - 1; i >= 0; i--) if (plays[i].type !== "IN" && plays[i].type !== "OUT") return plays[i];
  return undefined;
}

const periodEnd = (period: string) => (period === "Q2" ? "Halftime" : `End of ${period}`);

/**
 * The period whose end Header reports: no period, clock run out, and the game time at a period boundary (10:00 is Q1,
 * 45:00 is OT1). Undefined while Header reports a period or before tip-off.
 */
function breakPeriod(header: Header | undefined) {
  if (header?.period !== "" || header.clock !== "00:00") return undefined;
  const minute = Number(header.elapsed?.split(":")[0]);
  if (minute > 0 && minute <= 40 && minute % 10 === 0) return periodLabel(minute / 10);
  if (minute > 40 && minute % 5 === 0) return periodLabel(4 + (minute - 40) / 5);
  return undefined;
}

/** "Halftime" or "End of Q3" while Header reports a period break, else undefined. */
export function breakLabel(header: Header | undefined) {
  const ended = breakPeriod(header);
  return ended ? periodEnd(ended) : undefined;
}

/**
 * The period the scoreboard's clock line shows: Header's; during a break (Header reports none) the later of the period
 * Header reports ended and the latest real play's period, since Play-by-Play may already be in the next period.
 * Play-by-Play's own current period is not used: during a break it already names the next one.
 */
export function displayPeriod(header: Header | undefined, plays: Play[]) {
  if (header?.period) return header.period;
  const ended = breakPeriod(header),
    played = lastRealPlay(plays)?.period;
  if (ended && played) return periodNumber(played) > periodNumber(ended) ? played : ended;
  return ended || played || undefined;
}

/**
 * The scoreboard's status chip, derived from the last play (the feed records no event for a stoppage ending, so a
 * stoppage lasts until the next play). Substitutions are logged during stoppages, so they never end one. A team timeout
 * that coincides with the scheduled TV timeout is logged as both at the same clock, in either order; the chip names the
 * team. Null while the existing phase badge already says it all.
 */
export function gameStatus(phase: GameState["phase"], header: Header | undefined, plays: Play[]): GameStatus | null {
  if (!header || phase === "waiting" || phase === "pregame") return null;
  if (phase === "final") return { label: "Final", tone: "end" };
  const last = lastRealPlay(plays);
  const team = last?.team ? ` · ${tvCode(header, last.team)}` : "";
  switch (last?.type) {
    case "TOUT":
    case "TOUT_TV": {
      const called = plays.find((p) => p.type === "TOUT" && p.period === last.period && p.clock === last.clock);
      if (!called) return { label: "TV timeout", tone: "pause" };
      return { label: `Timeout${called.team ? ` · ${tvCode(header, called.team)}` : ""}`, tone: "pause" };
    }
    case "CCH":
      return { label: `Coach's challenge${team}`, tone: "pause" };
    case "EP":
      return { label: periodEnd(last.period), tone: "pause" };
    case "EG":
      return { label: "End of game", tone: "end" };
  }
  if (phase === "finalizing") return { label: "Finalizing", tone: "end" };
  // Header confirms a break before Play-by-Play logs the period end. A real play in a later period (BP included) means
  // the next period has begun per Play-by-Play, the fresher feed then, so play is on.
  const ended = breakPeriod(header);
  const begun = last && periodNumber(last.period) > periodNumber(ended);
  if (ended && !begun) return { label: periodEnd(ended), tone: "pause" };
  return { label: "Play on", tone: "live" };
}

export type MomentKind = "period" | "timeout" | "challenge" | "technical" | "foulout" | "score" | "freethrow" | "lead";
/** `score` is the game score at the moment: the play's own on a scoring play, else the latest scoring play's. */
export type Moment = {
  id: string;
  play: Play;
  kind: MomentKind;
  title: string;
  detail: string;
  score: [number, number] | null;
  /** Only on a team's key plays: what the play did to the game ("Lead change", "Tied", "9–0 run"). */
  tags?: string[];
};

const kinds: Record<string, MomentKind> = {
  BP: "period",
  EP: "period",
  EG: "period",
  TOUT: "timeout",
  TOUT_TV: "timeout",
  CCH: "challenge",
  CMT1: "technical",
  CMT2: "technical",
  B: "technical",
  C: "technical",
  CMU_DI: "technical",
  CMU_FL: "technical",
  "2FGM": "score",
  "3FGM": "score",
};

// Personal fouls: the feed's counter is the player's running total across both, so a fifth ends their game.
const personalFouls = new Set(["CM", "OF"]);
const foulCount = (play: Play) => Number(play.description.match(/\((\d+)\)\s*$/)?.[1]);

const freeThrows: Record<string, MomentKind> = { FTM: "freethrow", FTA: "freethrow" };

/**
 * Key moments in play order. Recomputed from the whole list, so corrected or reordered plays stay consistent. With
 * `withFreeThrows` made and missed free throws are moments too (a team's Key plays panel); the game-wide lists leave them out.
 * With `header`, teams in the texts are shown by their TV codes; the moments' plays keep the club codes.
 */
export function keyMoments(plays: Play[], withFreeThrows = false, header?: Header): Moment[] {
  const moments: Moment[] = [];
  const counts = gameCounts(plays);
  let score: [number, number] | null = null; // latest scoring play's score
  let leader = 0; // sign of the last nonzero margin (home minus away)
  for (const play of plays) {
    const kind = kinds[play.type] ?? (withFreeThrows ? freeThrows[play.type] : undefined);
    if (kind) {
      const { title, detail } = describe(play, counts);
      const stoppage = kind === "timeout" || kind === "challenge";
      moments.push({
        id: play.id,
        play,
        kind,
        title: play.type === "EP" && play.period === "Q2" ? `${title} · Halftime` : title,
        detail: stoppage ? [tvCode(header, play.team), detail].filter(Boolean).join(" · ") : detail,
        score: play.score ?? score,
      });
    } else if (personalFouls.has(play.type) && foulCount(play) === 5) {
      moments.push({
        id: play.id,
        play,
        kind: "foulout",
        title: "Fouled out",
        detail: [playerName(play.player), tvCode(header, play.team)].filter(Boolean).join(" · "),
        score,
      });
    }
    if (!play.score) continue;
    const [home, away] = play.score;
    const margin = home - away;
    const sign = Math.sign(margin);
    const prev: [number, number] = score ?? [0, 0];
    score = play.score;
    if (sign !== 0 && leader !== 0 && sign !== leader)
      moments.push({ id: `lead:${play.id}`, play, kind: "lead", title: "Lead change", detail: `${tvCode(header, play.team)} lead`, score: play.score });
    else if (sign === 0 && prev[0] !== prev[1])
      moments.push({ id: `lead:${play.id}`, play, kind: "lead", title: "Tied", detail: "", score: play.score });
    if (sign !== 0) leader = sign;
  }
  return moments;
}

/** A moment as a display row, so it renders like any other event. */
export const momentRow = (m: Moment): EventRowData => ({
  id: m.id,
  plays: [m.play],
  period: m.play.period,
  clock: m.play.clock,
  team: m.play.team,
  title: m.title,
  detail: m.detail,
  score: m.score,
  ...(m.tags ? { tags: m.tags } : {}),
});

/** Labels by scoring play: "Lead change" or "Tied" from the lead moments, and "N–0 run" where a run reaches `RUN_POINTS`. */
function scoringTags(plays: Play[], moments: Moment[]) {
  const tags = new Map<string, string[]>();
  const add = (id: string, tag: string) => tags.set(id, [...(tags.get(id) ?? []), tag]);
  for (const m of moments) if (m.kind === "lead") add(m.play.id, m.title);
  let run: Run | null = null,
    score: [number, number] = [0, 0];
  for (const p of plays) {
    if (!p.score) continue;
    const next = extendRun(run, score, p.score);
    if (next && next !== run && (run?.side === next.side ? run.points : 0) < RUN_POINTS && next.points >= RUN_POINTS)
      add(p.id, `${next.points}–0 run`);
    run = next;
    score = p.score;
  }
  return tags;
}

const sameTrip = (a: Moment, b: Moment) =>
  a.kind === "freethrow" &&
  b.kind === "freethrow" &&
  a.play.player === b.play.player &&
  a.play.period === b.play.period &&
  a.play.clock === b.play.clock;

/**
 * The teams' baskets, free-throw trips, own timeouts, and technical-type fouls, newest first: one team's (the desktop
 * column) or both teams' in one feed (the phone dashboard). Free throws by one player at one clock are one row ("Free
 * throws 1/2") that keeps the first throw's id while the trip grows, and carries the last throw's detail and score; a
 * trip joins its own team's latest row, so the other team's plays in the same feed never split it. A row whose play
 * changed the lead, tied the game, or completed a run says so in `tags`. Plays with another or no team never match.
 */
export function teamKeyPlays(plays: Play[], teamCodes: string[], limit: number, header?: Header): Moment[] {
  const teams = teamCodes.filter(Boolean);
  if (!teams.length) return [];
  const all = keyMoments(plays, true, header);
  const tags = scoringTags(plays, all);
  const rows: { first: Moment; last: Moment; made: number; throws: number; tags: string[] }[] = [];
  for (const m of all) {
    const mine =
      teams.includes(m.play.team) &&
      (m.kind === "score" || m.kind === "freethrow" || m.kind === "technical" || (m.kind === "timeout" && m.play.type === "TOUT"));
    if (!mine) continue;
    const made = m.play.type === "FTM" ? 1 : 0;
    const own = tags.get(m.play.id) ?? [];
    let at = rows.length - 1;
    while (at >= 0 && rows[at].last.play.team !== m.play.team) at--;
    const trip = rows[at];
    if (trip && sameTrip(trip.last, m))
      rows[at] = { first: trip.first, last: m, made: trip.made + made, throws: trip.throws + 1, tags: [...trip.tags, ...own] };
    else rows.push({ first: m, last: m, made, throws: 1, tags: own });
  }
  return rows
    .slice(-limit)
    .reverse()
    .map(({ first, last, made, throws, tags }) => ({
      ...last,
      id: first.id,
      // The title counts the trip, so the detail drops the player's game count ("3/4 FT") and keeps name and points.
      ...(throws > 1 ? { title: `Free throws ${made}/${throws}`, detail: last.detail.replace(/ · \d+\/\d+ FT/, "") } : {}),
      ...(tags.length ? { tags } : {}),
    }));
}
