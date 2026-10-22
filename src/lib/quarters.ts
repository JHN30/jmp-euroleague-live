import type { TeamBox } from "../../shared/model.ts";
import type { StatRow } from "./boxstats.ts";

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

/** The Overview's period rows: each team's points per period with the score after it as the note, then the final total. */
export function periodRows(box: TeamBox[] | undefined): StatRow[] {
  if (!box || box.length < 2) return [];
  const columns = periodColumns(box);
  const after = runningScores(box, columns.map((c) => c.key));
  return [
    ...columns.map(({ key, label }, i) => ({
      label,
      home: box[0].quarters[key] ?? null,
      away: box[1].quarters[key] ?? null,
      note: after[i] ? `${after[i]![0]}–${after[i]![1]} after ${label}` : undefined,
    })),
    { label: "Total", home: box[0].totals.points, away: box[1].totals.points },
  ];
}
