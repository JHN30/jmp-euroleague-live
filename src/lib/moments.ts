import { periodLabel, type GameState, type Header, type Play } from "../../shared/model.ts";
import { describe, gameCounts, playerName, type EventRowData } from "./events.ts";
import { periodNumber } from "./quarters.ts";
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
});

/** A team's baskets, free throws (made and missed), own timeouts, and technical-type fouls, newest first. Plays with another or no team never match. */
export function teamKeyPlays(plays: Play[], teamCode: string, limit: number, header?: Header): Moment[] {
  if (!teamCode) return [];
  return keyMoments(plays, true, header)
    .filter(
      (m) =>
        m.play.team === teamCode &&
        (m.kind === "score" || m.kind === "freethrow" || m.kind === "technical" || (m.kind === "timeout" && m.play.type === "TOUT")),
    )
    .slice(-limit)
    .reverse();
}
