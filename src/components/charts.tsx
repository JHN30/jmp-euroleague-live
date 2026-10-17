import type { Comparison, GameState } from "../../shared/model.ts";
import { tableClass, tdClass, thClass } from "../lib/styles.ts";
import { useElementSize } from "../element-size.ts";
import { Empty } from "./ui.tsx";

/**
 * `fill` draws the chart at its container's measured size, for fixed-height dashboard panels, so it uses the whole
 * panel and its labels stay at their normal size. Otherwise it scales with the width at a fixed shape.
 */
export function Evolution({ game, fill = false }: { game: GameState; fill?: boolean }) {
  const [box, size] = useElementSize<HTMLDivElement>();
  const e = game.data.evolution;
  if (!e?.minutes.length) return <Empty text="Waiting for scoring progression." />;
  // Below `lg` the dashboard stacks and panels have no fixed height, so the chart keeps its usual shape there.
  const desktop = window.matchMedia("(min-width: 64rem)").matches;
  const measured = fill && desktop && size && size.width > 100 && size.height > 80;
  const width = measured ? size.width : 600,
    height = measured ? size.height : 220,
    max = Math.max(20, ...e.home, ...e.away),
    last = Math.max(40, ...e.minutes);
  const points = (v: number[]) =>
    v.map((p, i) => `${36 + ((e.minutes[i] ?? i) / last) * (width - 54)},${height - 28 - (p / max) * (height - 48)}`).join(" ");
  const minuteMarks = [
    0,
    10,
    20,
    30,
    40,
    ...Array.from({ length: Math.max(0, Math.ceil((last - 40) / 5)) }, (_, i) => 45 + i * 5),
  ];
  return (
    <div
      ref={box}
      className={`rounded-field border border-base-300 bg-base-100/60 p-2 sm:p-3 ${fill ? "lg:min-h-0 lg:flex-1" : ""}`}
    >
      <svg
        className={`viz-svg ${fill ? "lg:h-full" : ""}`}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Cumulative scores for the home and away teams over game minutes"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line
              className="guide"
              x1="36"
              y1={height - 28 - f * (height - 48)}
              x2={width - 18}
              y2={height - 28 - f * (height - 48)}
            />
            <text x="25" y={height - 24 - f * (height - 48)} textAnchor="end">
              {Math.round(f * max)}
            </text>
          </g>
        ))}
        {minuteMarks.map((m) => (
          <text key={m} x={36 + (m / last) * (width - 54)} y={height - 7} textAnchor="middle">
            {m}′
          </text>
        ))}
        <polyline points={points(e.home)} className="line line-home" />
        <polyline points={points(e.away)} className="line line-away" />
      </svg>
    </div>
  );
}

export function EvolutionLegend({ game }: { game: GameState }) {
  const h = game.data.header;
  return (
    <div className="mt-3 flex justify-center gap-5 text-xs font-semibold text-base-content/70">
      <span className="flex items-center gap-1.5">
        <i className="inline-block h-0.5 w-4 rounded bg-primary" aria-hidden="true" />
        {h?.homeCode || "Home"}
      </span>
      <span className="flex items-center gap-1.5">
        <i className="inline-block h-0.5 w-4 rounded bg-secondary" aria-hidden="true" />
        {h?.awayCode || "Away"}
      </span>
    </div>
  );
}

const quarterOrder = (s: string) =>
  s.startsWith("Extra") ? 4 + Number(s.replace("Extra", "")) : Number(s.replace("Quarter", ""));

export function QuarterTable({ box }: { box: GameState["data"]["boxscore"] }) {
  if (!box?.length) return <Empty text="Waiting for period scores." />;
  const keys = [...new Set(box.flatMap((t) => Object.keys(t.quarters)))].sort(
    (a, b) => quarterOrder(a) - quarterOrder(b),
  );
  return (
    <div className="overflow-x-auto">
      <table className={`${tableClass} data-table-sticky`}>
        <thead>
          <tr>
            <th className={thClass}>Team</th>
            {keys.map((k) => (
              <th key={k} className={thClass}>
                {k.replace("Quarter", "Q").replace("Extra", "OT")}
              </th>
            ))}
            <th className={thClass}>TOT</th>
          </tr>
        </thead>
        <tbody>
          {box.map((t, i) => (
            <tr key={t.name}>
              <td className={`${tdClass} max-w-40 whitespace-normal font-semibold leading-snug`}>
                <span className={i === 0 ? "text-primary" : "text-secondary"}>■ </span>
                {t.name}
              </td>
              {keys.map((k) => (
                <td key={k} className={tdClass}>
                  {t.quarters[k] ?? "—"}
                </td>
              ))}
              <td className={`${tdClass} font-black`}>{t.totals.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Compare({ rows }: { rows: Comparison }) {
  if (!rows.length) return <Empty text="Comparison data will appear when available." />;
  return (
    <div className="grid gap-4">
      {rows.map((r) => {
        const share = r.home + r.away ? (r.home / (r.home + r.away)) * 100 : 50;
        return (
          <div key={r.label}>
            <div className="flex items-baseline justify-between gap-3">
              <strong className="text-sm font-black tabular-nums text-primary">{r.home}</strong>
              <span className="text-center text-xs font-semibold text-base-content/70">{r.label}</span>
              <strong className="text-sm font-black tabular-nums text-secondary">{r.away}</strong>
            </div>
            <div className="mt-1.5 flex h-1.5 gap-1 overflow-hidden rounded-full">
              <i className="rounded-full bg-primary" style={{ width: `${share}%` }} />
              <i className="flex-1 rounded-full bg-secondary" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
