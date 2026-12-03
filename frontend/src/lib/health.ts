import { endpoints, periodLabel, type GameState, type SourceState, type TeamBox } from "../../../shared/model.ts";
import { playsBehind, shotsBehind } from "./lag.ts";
import { NAMED_PLAY_TYPES } from "./pbp.ts";
import { rotations } from "./rotations.ts";
import { lastScoringPlay } from "./scoring.ts";
import { countWithoutLocation, isFieldGoal } from "./zones.ts";

/** pass: the feeds agree; warn: they do not; none: the feeds have no data yet, or the check does not apply now. */
export type CheckResult = "pass" | "warn" | "none";
export type DataCheck = { name: string; result: CheckResult; values: string };

const pair = (s: [number, number]) => `${s[0]}–${s[1]}`;
const none = (name: string, values = "no data"): DataCheck => ({ name, result: "none", values });
const check = (name: string, ok: boolean, values: string): DataCheck => ({ name, result: ok ? "pass" : "warn", values });
/** "45:00" elapsed is the end of OT1; 40:00 or less is Q4. */
const periodFromElapsed = (elapsed: string) => {
  const minutes = Number(elapsed.split(":")[0]);
  return Number.isFinite(minutes) && minutes > 0 ? periodLabel(minutes <= 40 ? Math.ceil(minutes / 10) : 4 + Math.ceil((minutes - 40) / 5)) : "";
};
const boxPair = (box: TeamBox[] | undefined) => (box?.length === 2 ? box : undefined);

/**
 * Whether the feeds agree with each other at this moment, one line per check. Uses the same helpers the other tabs use,
 * so a warning here is what those tabs would show.
 */
export function dataChecks(game: GameState): DataCheck[] {
  const { header: h, playbyplay: pbp, points } = game.data;
  const box = boxPair(game.data.boxscore);
  const plays = pbp?.plays ?? [];
  const final = game.phase === "final";
  const checks: DataCheck[] = [];

  // Score: every feed that has one must report the same.
  const scores: [string, [number, number]][] = [];
  if (h) scores.push(["Header", h.score]);
  if (box) scores.push(["Box score", [box[0].totals.points, box[1].totals.points]]);
  const last = lastScoringPlay(plays)?.score;
  if (last) scores.push(["Play-by-play", last]);
  checks.push(
    scores.length < 2
      ? none("Score")
      : check("Score", scores.every(([, s]) => pair(s) === pair(scores[0][1])), scores.map(([n, s]) => `${n} ${pair(s)}`).join(" · ")),
  );

  const sides = h ? ([0, 1] as const).map((i) => ({ i, code: i === 0 ? h.homeCode : h.awayCode, label: i === 0 ? "home" : "away" })) : [];
  const caughtUp = (name: string, ready: boolean, behind: (i: 0 | 1, code: string) => boolean) => {
    if (!h || !ready) return none(name);
    const late = sides.filter((s) => behind(s.i, s.code));
    return check(name, !late.length, late.length ? `${late.map((s) => s.label).join(" and ")} behind` : "both teams");
  };
  checks.push(caughtUp("Plays caught up", !!pbp, (i, code) => playsBehind(game.data, code, i, game.phase)));
  checks.push(caughtUp("Shots caught up", !!box && !!points, (i, code) => shotsBehind(game.data, code, i)));

  const sums = (name: string, part: (t: TeamBox) => number) => {
    if (!box) return none(name);
    const teams = box.map((t) => ({ sum: part(t), total: t.totals.points }));
    return check(name, teams.every((t) => t.sum === t.total), teams.map((t) => `${t.sum} of ${t.total}`).join(" · "));
  };
  checks.push(sums("Player points", (t) => t.players.reduce((n, p) => n + p.points, 0)));
  checks.push(sums("Period points", (t) => Object.values(t.quarters).reduce((n, p) => n + p, 0)));

  // Header reports no period during a break, and none once final, where its elapsed game time tells the last period.
  // A period's end play also means the next has not begun.
  const headerPeriod = h && (h.period || (final ? periodFromElapsed(h.elapsed) : ""));
  if (!h || !pbp || pbp.actualPeriod < 1) checks.push(none("Period"));
  else if (!headerPeriod || (!final && plays.at(-1)?.type === "EP")) checks.push(none("Period", "break, not checked"));
  else {
    const fromPlays = periodLabel(pbp.actualPeriod);
    checks.push(check("Period", headerPeriod === fromPlays, `Header ${headerPeriod} · Play-by-play ${fromPlays}`));
  }

  if (!final) checks.push(none("Minutes", "checked when final"));
  else if (!h || !box || !pbp) checks.push(none("Minutes"));
  else {
    const differ = rotations(box, plays, [h.homeCode, h.awayCode], true).reduce((n, t) => n + t.differ, 0);
    checks.push(check("Minutes", differ === 0, differ ? `${differ} player${differ === 1 ? "" : "s"} differ` : "all players match"));
  }

  if (!pbp) checks.push(none("Unknown plays"));
  else {
    const codes = [...new Set(plays.filter((p) => !NAMED_PLAY_TYPES.has(p.type)).map((p) => p.type || "(blank)"))];
    checks.push(check("Unknown plays", !codes.length, codes.length ? codes.join(", ") : "none"));
  }

  // Field goals only: free throws have no location.
  if (!points) checks.push(none("Shots without location"));
  else {
    const fieldGoals = points.filter(isFieldGoal);
    const missing = countWithoutLocation(fieldGoals);
    checks.push(check("Shots without location", !(final && missing > 0), `${missing} of ${fieldGoals.length} field goals`));
  }
  return checks;
}

/** A source whose last valid response is older than this is stale, as the scoreboard counts it. */
export const STALE_MS = 90_000;
export const isStale = (s: SourceState, reference: number) => !!s.validAt && reference - Date.parse(s.validAt) > STALE_MS;
/** Endpoints with a problem (live only: playback has no endpoint health). */
export const sourceProblems = (game: GameState, reference: number) =>
  game.mode === "live" ? endpoints.filter((e) => game.sources[e].status !== "ok" || isStale(game.sources[e], reference)).length : 0;
/** What the Source health badge counts: sources not ok or stale, plus failed data checks. */
export const problemCount = (game: GameState, reference: number, checks: DataCheck[]) =>
  sourceProblems(game, reference) + checks.filter((c) => c.result === "warn").length;
