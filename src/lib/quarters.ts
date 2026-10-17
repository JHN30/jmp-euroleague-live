import type { TeamBox } from "../../shared/model.ts";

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
