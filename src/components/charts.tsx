import type { GameState } from "../../shared/model.ts";
import type { StatRow } from "../lib/boxstats.ts";
import { periodColumns } from "../lib/quarters.ts";
import { biggestLeads, currentScore, extendEvolution, lastScoringPlay, playMinute } from "../lib/scoring.ts";
import { tableClass, tdClass, thClass } from "../lib/styles.ts";
import { sideCodes } from "../lib/teams.ts";
import { useElementSize } from "../element-size.ts";
import { useSeriesTween } from "../series-tween.ts";
import { Empty } from "./ui.tsx";

// Right of the plot: room for a three-digit score label at the end of a line.
const RIGHT = 44;

/** Period boundaries inside the drawn range (10′ to 40′, then every 5′ of overtime) and each period's label and middle. */
function periods(last: number) {
  const out: { label: string; from: number; to: number }[] = [];
  for (let n = 1, from = 0; from < last; n++) {
    const to = n <= 4 ? n * 10 : 40 + (n - 4) * 5;
    out.push({ label: n <= 4 ? `Q${n}` : `OT${n - 4}`, from, to: Math.min(to, last) });
    from = to;
  }
  return out;
}

/**
 * `fill` draws the chart at its container's measured size, for fixed-height dashboard panels, so it uses the whole
 * panel and its labels stay at their normal size. Otherwise it scales with the width at a fixed shape. `animate` moves the
 * lines to newly reported points instead of jumping, and marks the head of each line.
 */
export function Evolution({ game, fill = false, animate = false }: { game: GameState; fill?: boolean; animate?: boolean }) {
  const [box, size] = useElementSize<HTMLDivElement>();
  // The Evolution feed trails the scoreboard by up to ~50 s, so its line is carried to the current score.
  const scoring = lastScoringPlay(game.data.playbyplay?.plays);
  const series = extendEvolution(game.data.evolution, currentScore(game.data), scoring && playMinute(scoring));
  const e = useSeriesTween(series, game.key, animate);
  // From the plays and the reported series, not the tween, so a marker does not move while the lines do.
  const leads = biggestLeads(game.data.playbyplay?.plays, series);
  if (!e?.minutes.length) return <Empty text="Waiting for scoring progression." />;
  // Below `lg` the dashboard stacks and panels have no fixed height, so the chart keeps its usual shape there.
  const desktop = window.matchMedia("(min-width: 64rem)").matches;
  // Below 40rem the chart's text is drawn at 20px (index.css), so labels need more room apart.
  const textPx = window.matchMedia("(max-width: 39.999rem)").matches ? 20 : 11;
  const measured = fill && desktop && size && size.width > 100 && size.height > 80;
  const width = measured ? size.width : 600,
    height = measured ? size.height : 220,
    max = Math.max(20, ...e.home, ...e.away),
    last = Math.max(40, ...e.minutes);
  const x = (minute: number) => 36 + (minute / last) * (width - 36 - RIGHT),
    y = (p: number) => height - 28 - (p / max) * (height - 48);
  const at = (p: number, i: number) => [x(e.minutes[i] ?? i), y(p)];
  const points = (v: number[]) => v.map((p, i) => at(p, i).join(",")).join(" ");
  const head = (v: number[], side: string) => {
    if (!animate || !v.length) return null;
    const [x, y] = at(v.at(-1)!, v.length - 1);
    return <circle cx={x} cy={y} r={4} className={`head head-${side}`} aria-hidden="true" data-testid="evolution-head" data-side={side} />;
  };
  const h = game.data.header;
  const codes = sideCodes(h);
  // The current scores beside the line ends, pushed apart when they would overlap; the higher score (home on a tie) on top.
  // Rounded: while a line animates its value passes through fractions, and the label counts up in whole points.
  const ends = [Math.round(e.home.at(-1) ?? 0), Math.round(e.away.at(-1) ?? 0)];
  const endX = x(e.minutes.at(-1) ?? 0) + 8;
  let endY = ends.map(y);
  const gap = textPx + 2;
  if (Math.abs(endY[0] - endY[1]) < gap) {
    const mid = (endY[0] + endY[1]) / 2,
      homeTop = ends[0] >= ends[1];
    endY = homeTop ? [mid - gap / 2, mid + gap / 2] : [mid + gap / 2, mid - gap / 2];
  }
  const sides = ["home", "away"] as const;
  const label = [
    "Cumulative scores for the home and away teams over game minutes",
    `now ${codes[0]} ${ends[0]}, ${codes[1]} ${ends[1]}`,
    ...leads.flatMap((l, i) => (l ? [`${codes[i]} biggest lead ${l.margin} at ${l.minute + 1}′`] : [])),
  ].join("; ");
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
        aria-label={label}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line
              className="guide"
              x1="36"
              y1={height - 28 - f * (height - 48)}
              x2={width - RIGHT}
              y2={height - 28 - f * (height - 48)}
            />
            <text x="25" y={height - 24 - f * (height - 48)} textAnchor="end">
              {Math.round(f * max)}
            </text>
          </g>
        ))}
        {minuteMarks.map((m) => (
          <text key={m} x={x(m)} y={height - 7} textAnchor="middle">
            {m}′
          </text>
        ))}
        {periods(last).map((p) => (
          <g key={p.label} data-testid="evolution-period">
            {p.from > 0 && <line className="divider" x1={x(p.from)} y1={14} x2={x(p.from)} y2={height - 28} />}
            <text className="period" x={x((p.from + p.to) / 2)} y={12} textAnchor="middle">
              {p.label}
            </text>
          </g>
        ))}
        <polyline points={points(e.home)} className="line line-home" />
        <polyline points={points(e.away)} className="line line-away" />
        {head(e.home, "home")}
        {head(e.away, "away")}
        {leads.map((l, i) =>
          l ? (
            <g key={sides[i]} className={`lead lead-${sides[i]}`} data-testid="evolution-lead" data-side={sides[i]}>
              <circle cx={x(l.minute)} cy={y(l.points)} r={5} />
              {/* Up and to the left: lines only rise, so that side of a point is clear of its own line. */}
              <text x={x(l.minute) - 7} y={y(l.points) - 7} textAnchor="end">
                +{l.margin}
              </text>
            </g>
          ) : null,
        )}
        {sides.map((side, i) => (
          <text key={side} className={`end end-${side}`} x={endX} y={endY[i]} dominantBaseline="middle" data-testid="evolution-end">
            {ends[i]}
          </text>
        ))}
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
        {sideCodes(h)[0]}
      </span>
      <span className="flex items-center gap-1.5">
        <i className="inline-block h-0.5 w-4 rounded bg-secondary" aria-hidden="true" />
        {sideCodes(h)[1]}
      </span>
    </div>
  );
}

/** Signed from the home side: "+14", "-10", "0". */
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Points per period; with `margin`, a row of each period's and the game's margin from the home side. */
export function QuarterTable({ box, margin = false }: { box: GameState["data"]["boxscore"]; margin?: boolean }) {
  if (!box?.length) return <Empty text="Waiting for period scores." />;
  const columns = periodColumns(box);
  return (
    <div className="overflow-x-auto">
      <table className={`${tableClass} data-table-sticky`}>
        <thead>
          <tr>
            <th className={thClass}>Team</th>
            {columns.map(({ key, label }) => (
              <th key={key} className={thClass}>
                {label}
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
              {columns.map(({ key }) => (
                <td key={key} className={tdClass}>
                  {t.quarters[key] ?? "—"}
                </td>
              ))}
              <td className={`${tdClass} font-black`}>{t.totals.points}</td>
            </tr>
          ))}
          {margin && box.length > 1 && (
            <tr data-testid="margin-row">
              <td className={`${tdClass} text-base-content/65`}>Margin</td>
              {columns.map(({ key }) => {
                const [home, away] = [box[0].quarters[key], box[1].quarters[key]];
                return (
                  <td key={key} className={`${tdClass} text-base-content/70`}>
                    {home === undefined || away === undefined ? "—" : signed(home - away)}
                  </td>
                );
              })}
              <td className={`${tdClass} font-bold text-base-content/80`}>{signed(box[0].totals.points - box[1].totals.points)}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** The side with the better value (`better` says whether higher or lower wins); none on a tie or a missing value. */
function betterSide(r: StatRow) {
  if (!r.better || r.home === null || r.away === null || r.home === r.away) return -1;
  return (r.home > r.away) === (r.better === "high") ? 0 : 1;
}

const Better = ({ className }: { className: string }) => (
  <span className={`${className} inline-block size-1.5 rounded-full bg-current align-middle`} data-testid="better">
    <span className="sr-only">better</span>
  </span>
);

/**
 * Team statistics side by side with a share bar; a null value shows "—". The feed Comparison rows fit as they are. A
 * `better` row marks the leading side with a dot; a `shared` row shows its one value under the label, without a bar.
 */
export function Compare({ rows }: { rows: StatRow[] }) {
  if (!rows.length) return <Empty text="Comparison data will appear when available." />;
  return (
    <div className="grid gap-4">
      {rows.map((r) => {
        const [home, away] = [r.home ?? 0, r.away ?? 0];
        const share = home + away ? (home / (home + away)) * 100 : 50;
        const show = (v: number | null) => (v === null ? "—" : r.decimals === undefined ? v : v.toFixed(r.decimals));
        if (r.shared)
          return (
            <div key={r.label} className="text-center" data-testid="shared-row">
              <span className="block text-xs font-semibold text-base-content/70">{r.label}</span>
              <strong className="text-sm font-black tabular-nums">{show(r.home)}</strong>
            </div>
          );
        const best = betterSide(r);
        return (
          <div key={r.label}>
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
              <div className="tabular-nums">
                <strong className="text-sm font-black text-primary">{r.display?.[0] ?? show(r.home)}</strong>
                {best === 0 && <Better className="ml-1.5 text-primary" />}
                {r.detail && <span className="block text-[0.7rem] font-semibold text-base-content/60">{r.detail[0]}</span>}
              </div>
              <div className="text-center">
                <span className="text-xs font-semibold text-base-content/70">{r.label}</span>
                {r.note && <span className="block text-[0.7rem] font-semibold text-base-content/60">{r.note}</span>}
              </div>
              <div className="text-right tabular-nums">
                {best === 1 && <Better className="mr-1.5 text-secondary" />}
                <strong className="text-sm font-black text-secondary">{r.display?.[1] ?? show(r.away)}</strong>
                {r.detail && <span className="block text-[0.7rem] font-semibold text-base-content/60">{r.detail[1]}</span>}
              </div>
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
