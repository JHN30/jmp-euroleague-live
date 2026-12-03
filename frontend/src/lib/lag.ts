import { tvCode } from "./teams.ts";
import type { EndpointData, GameState } from "../../../shared/model.ts";
import { currentScore } from "./scoring.ts";
import { isFieldGoal } from "./zones.ts";

const basketPoints: Record<string, number> = { "2FGM": 2, "3FGM": 3, FTM: 1 };

/**
 * Whether Play-by-Play has not yet logged baskets the scoreboard already counts for team `i` (0 home, 1 away). The
 * baskets are counted from the plays themselves: a play's own score fields are empty on some baskets in every
 * recorded game.
 */
export function playsBehind(data: Partial<EndpointData>, code: string, i: 0 | 1, phase?: GameState["phase"]) {
  const score = currentScore(data, phase);
  if (!score) return false;
  let logged = 0;
  for (const p of data.playbyplay?.plays ?? []) if (p.team === code) logged += basketPoints[p.type] ?? 0;
  return logged < score[i];
}

const attempts = (madeOfAttempted: string) => Number(madeOfAttempted.split("/")[1]) || 0;

/** Whether the Points feed has fewer field-goal attempts for team `i` than the box score; ahead is not marked. */
export function shotsBehind(data: Partial<EndpointData>, code: string, i: 0 | 1) {
  const team = data.boxscore?.length === 2 ? data.boxscore[i] : undefined;
  if (!team) return false;
  const shots = (data.points ?? []).filter((s) => isFieldGoal(s) && s.team === code).length;
  return shots < attempts(team.totals.two) + attempts(team.totals.three);
}

export function lagNotes(data: Partial<EndpointData>, phase?: GameState["phase"]) {
  return ([0, 1] as const).flatMap(i => {
    const h = data.header;
    const code = (i === 0 ? h?.homeCode : h?.awayCode) ?? "";
    const team = tvCode(h, code) || (i === 0 ? "Home" : "Away");
    return [
      playsBehind(data, code, i, phase) ? `${team}: Play-by-play has not caught up with the score yet` : "",
      shotsBehind(data, code, i) ? `${team}: Shot data has not caught up with the box score yet` : "",
    ].filter(Boolean);
  });
}
