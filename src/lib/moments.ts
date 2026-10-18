import type { GameState, Header, Play } from "../../shared/model.ts";
import { describe, playerName, type EventRowData } from "./events.ts";

export type StatusTone = "live" | "pause" | "end";
export type GameStatus = { label: string; tone: StatusTone };

/**
 * The scoreboard's status chip, derived from the last play (the feed records no event for a stoppage ending, so a
 * stoppage lasts until the next play). Substitutions are logged during stoppages, so they never end one. A team timeout
 * that coincides with the scheduled TV timeout is logged as both at the same clock, in either order; the chip names the
 * team. Null while the existing phase badge already says it all.
 */
export function gameStatus(phase: GameState["phase"], header: Header | undefined, plays: Play[]): GameStatus | null {
  if (!header || phase === "waiting" || phase === "pregame") return null;
  if (phase === "final") return { label: "Final", tone: "end" };
  let i = plays.length - 1;
  while (i >= 0 && (plays[i].type === "IN" || plays[i].type === "OUT")) i--;
  const last = plays[i];
  const team = last?.team ? ` · ${last.team}` : "";
  switch (last?.type) {
    case "TOUT":
    case "TOUT_TV": {
      const called = plays.find((p) => p.type === "TOUT" && p.period === last.period && p.clock === last.clock);
      if (!called) return { label: "TV timeout", tone: "pause" };
      return { label: `Timeout${called.team ? ` · ${called.team}` : ""}`, tone: "pause" };
    }
    case "CCH":
      return { label: `Coach's challenge${team}`, tone: "pause" };
    case "EP":
      return { label: last.period === "Q2" ? "Halftime" : `End of ${last.period}`, tone: "pause" };
    case "EG":
      return { label: "End of game", tone: "end" };
  }
  return phase === "finalizing" ? { label: "Finalizing", tone: "end" } : { label: "Play on", tone: "live" };
}

export type MomentKind = "period" | "timeout" | "challenge" | "technical" | "foulout" | "score" | "lead";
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

/** Key moments in play order. Recomputed from the whole list, so corrected or reordered plays stay consistent. */
export function keyMoments(plays: Play[]): Moment[] {
  const moments: Moment[] = [];
  let score: [number, number] | null = null; // latest scoring play's score
  let leader = 0; // sign of the last nonzero margin (home minus away)
  for (const play of plays) {
    const kind = kinds[play.type];
    if (kind) {
      const { title, detail } = describe(play);
      const stoppage = kind === "timeout" || kind === "challenge";
      moments.push({
        id: play.id,
        play,
        kind,
        title: play.type === "EP" && play.period === "Q2" ? `${title} · Halftime` : title,
        detail: stoppage ? [play.team, detail].filter(Boolean).join(" · ") : detail,
        score: play.score ?? score,
      });
    } else if (personalFouls.has(play.type) && foulCount(play) === 5) {
      moments.push({
        id: play.id,
        play,
        kind: "foulout",
        title: "Fouled out",
        detail: [playerName(play.player), play.team].filter(Boolean).join(" · "),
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
      moments.push({ id: `lead:${play.id}`, play, kind: "lead", title: "Lead change", detail: `${play.team} lead`, score: play.score });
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

/** A team's baskets, own timeouts, and technical-type fouls, newest first. Plays with another or no team never match. */
export function teamKeyPlays(plays: Play[], teamCode: string, limit: number): Moment[] {
  if (!teamCode) return [];
  return keyMoments(plays)
    .filter(
      (m) =>
        m.play.team === teamCode && (m.kind === "score" || m.kind === "technical" || (m.kind === "timeout" && m.play.type === "TOUT")),
    )
    .slice(-limit)
    .reverse();
}
