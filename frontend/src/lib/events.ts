import type { Play } from "../../../shared/model.ts";

export const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|[\s\-'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());

/** `"SATORANSKY, TOMAS"` → `"T. Satoransky"`; a name without a comma is title-cased whole. */
export function playerName(raw: string) {
  const name = raw.trim();
  if (!name) return "";
  const comma = name.indexOf(",");
  if (comma < 0) return titleCase(name);
  const surname = titleCase(name.slice(0, comma).trim());
  const given = name.slice(comma + 1).trim();
  return given ? `${given[0].toUpperCase()}. ${surname}` : surname;
}

/** `"ITOUDIS, DIMITRIS"` → `"Dimitris Itoudis"`: coaches and referees by their full name; no comma is title-cased whole. */
export function fullName(raw: string) {
  const [surname, given = ""] = raw.split(",").map((part) => titleCase(part.trim()));
  return [given, surname].filter(Boolean).join(" ");
}

export const ordinal = (n: number) => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
};

// PLAYINFO counters as recorded: shots "(1/3 -  4 pt)", other events "(2)".
const shotCounter = (description: string, kind: string) => {
  const m = description.match(/\((\d+)\/(\d+)\s*-\s*(\d+)\s*pt\)\s*$/);
  return m ? `${m[1]}/${m[2]} ${kind} · ${m[3]} pts` : "";
};
const eventCounter = (description: string) => {
  const m = description.match(/\((\d+)\)\s*$/);
  return m ? ordinal(Number(m[1])) : "";
};
const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");

type Wording = { title: string; detail: "shot" | "count" | "none" | "timeout"; kind?: string };
// Titles for every code in docs/data-inventory.md. Details reuse only the counters the feed records.
const wording: Record<string, Wording> = {
  "2FGM": { title: "Two-pointer made", detail: "shot", kind: "2PT" },
  "2FGA": { title: "Two-pointer missed", detail: "shot", kind: "2PT" },
  "3FGM": { title: "Three-pointer made", detail: "shot", kind: "3PT" },
  "3FGA": { title: "Three-pointer missed", detail: "shot", kind: "3PT" },
  FTM: { title: "Free throw made", detail: "shot", kind: "FT" },
  FTA: { title: "Free throw missed", detail: "shot", kind: "FT" },
  D: { title: "Defensive rebound", detail: "count" },
  O: { title: "Offensive rebound", detail: "count" },
  AS: { title: "Assist", detail: "count" },
  ST: { title: "Steal", detail: "count" },
  TO: { title: "Turnover", detail: "count" },
  FV: { title: "Block", detail: "count" },
  AG: { title: "Shot blocked", detail: "count" },
  CM: { title: "Foul", detail: "count" },
  RV: { title: "Foul drawn", detail: "count" },
  OF: { title: "Offensive foul", detail: "count" },
  CMT1: { title: "Technical foul", detail: "count" },
  CMT2: { title: "Second technical foul", detail: "count" },
  B: { title: "Bench technical", detail: "count" },
  C: { title: "Coach technical", detail: "count" },
  CMU_DI: { title: "Disruptive foul", detail: "count" },
  CMU_FL: { title: "Flagrant foul", detail: "count" },
  IN: { title: "Substitution", detail: "none" },
  OUT: { title: "Substitution", detail: "none" },
  TOUT: { title: "Timeout", detail: "timeout" },
  TOUT_TV: { title: "TV timeout", detail: "none" },
  CCH: { title: "Coach's challenge", detail: "timeout" },
  JB: { title: "Jump ball", detail: "none" },
  BP: { title: "Start of", detail: "none" },
  EP: { title: "End of", detail: "none" },
  EG: { title: "End of game", detail: "none" },
};

export const knownCode = (type: string) => type in wording;

/**
 * Each timeout and coach's challenge numbered by its team's running total for the game, in play order. The feed's own
 * counters can't be used: timeouts restart every period, and challenges run across both teams. Plays without a team
 * are left out, so they keep the feed's counter.
 */
export function gameCounts(plays: Play[]): Map<string, number> {
  const counts = new Map<string, number>(),
    totals = new Map<string, number>();
  for (const p of plays) {
    if ((p.type !== "TOUT" && p.type !== "CCH") || !p.team) continue;
    const key = `${p.type}:${p.team}`;
    totals.set(key, (totals.get(key) ?? 0) + 1);
    counts.set(p.id, totals.get(key)!);
  }
  return counts;
}

/**
 * Plain title and detail for one play; an unknown code keeps the recorded text and shows the code. With `counts` (from
 * `gameCounts`), a timeout or challenge shows its team's game total instead of the feed's counter.
 */
export function describe(p: Play, counts?: Map<string, number>): { title: string; detail: string } {
  const w = wording[p.type];
  if (!w) return { title: p.description || "Game event", detail: p.type ? `code ${p.type}` : "" };
  const who = playerName(p.player) || (p.team ? "(team)" : "");
  if (p.type === "BP" || p.type === "EP") return { title: `${w.title} ${p.period}`, detail: "" };
  if (p.type === "IN" || p.type === "OUT") return { title: w.title, detail: `${who} ${p.type === "IN" ? "in" : "out"}` };
  if (w.detail === "shot") return { title: w.title, detail: join(who, shotCounter(p.description, w.kind!)) };
  if (w.detail === "count") return { title: w.title, detail: join(who, eventCounter(p.description)) };
  if (w.detail === "timeout") {
    const n = counts?.get(p.id);
    return { title: w.title, detail: n ? ordinal(n) : eventCounter(p.description) };
  }
  return { title: w.title, detail: "" };
}

export type EventRowData = {
  /** The first play's id, so the row keeps its identity as more of a substitution is revealed. */
  id: string;
  plays: Play[];
  period: string;
  clock: string;
  /** Team code; empty for game events. */
  team: string;
  title: string;
  detail: string;
  score: [number, number] | null;
  /** Short labels shown under the score (a team's key plays). */
  tags?: string[];
};

const isSub = (p: Play) => p.type === "IN" || p.type === "OUT";

/**
 * Plays as display rows, in order. Each run of consecutive IN/OUT plays with the same team, period, and clock is one
 * substitution row: "X in for Y" for one-for-one, otherwise In/Out lists (the feed does not say who replaced whom).
 */
export function eventRows(plays: Play[]): EventRowData[] {
  const rows: EventRowData[] = [];
  const counts = gameCounts(plays);
  for (let i = 0; i < plays.length; i++) {
    const p = plays[i];
    if (!isSub(p)) {
      rows.push({ id: p.id, plays: [p], period: p.period, clock: p.clock, team: p.team, ...describe(p, counts), score: p.score });
      continue;
    }
    const group = [p];
    while (
      i + 1 < plays.length &&
      isSub(plays[i + 1]) &&
      plays[i + 1].team === p.team &&
      plays[i + 1].period === p.period &&
      plays[i + 1].clock === p.clock
    )
      group.push(plays[++i]);
    const names = (type: string) => group.filter((g) => g.type === type).map((g) => playerName(g.player) || "(team)");
    const ins = names("IN"),
      outs = names("OUT");
    const detail =
      ins.length === 1 && outs.length === 1
        ? `${ins[0]} in for ${outs[0]}`
        : join(ins.length ? `In: ${ins.join(", ")}` : "", outs.length ? `Out: ${outs.join(", ")}` : "");
    rows.push({ id: p.id, plays: group, period: p.period, clock: p.clock, team: p.team, title: "Substitution", detail, score: null });
  }
  return rows;
}
