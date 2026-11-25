import type { GameState } from "../../../shared/model.ts";
import type { StatRow } from "../lib/boxstats.ts";
import { periodColumns } from "../lib/quarters.ts";
import { tableClass, tdClass, thClass } from "../lib/styles.ts";
import { Empty, Hint, TeamName } from "./ui.tsx";

export { Evolution, EvolutionLegend } from "./Evolution.tsx";

/** Points per period. */
export function QuarterTable({
  box,
  short = [null, null],
}: {
  box: GameState["data"]["boxscore"];
  /** The clubs list's short names, shown below 640 px. */
  short?: [string | null, string | null];
}) {
  if (!box?.length) return <Empty text="Not available yet." />;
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
                <TeamName full={t.name} short={short[i] ?? null} />
              </td>
              {columns.map(({ key }) => (
                <td key={key} className={tdClass}>
                  {t.quarters[key] ?? "—"}
                </td>
              ))}
              <td className={`${tdClass} font-extrabold`}>{t.totals.points}</td>
            </tr>
          ))}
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
  <span className={`${className} inline-block size-1.5 shrink-0 rounded-full bg-current align-middle`} data-testid="better">
    <span className="sr-only">better</span>
  </span>
);

/**
 * Team statistics side by side, one line each, with a thin share bar under it; a null value shows "—". The feed
 * Comparison rows fit as they are. A `better` row marks the leading side with a dot, a `detail` (made/attempted) sits
 * beside its value, and a `hint` or `note` row explains itself behind an asterisk; `shared` rows show their one value
 * beside the label, without a bar, and neighbouring ones share a line.
 */
export function Compare({ rows }: { rows: StatRow[] }) {
  if (!rows.length) return <Empty text="Comparison data will appear when available." />;
  const detail = "text-[0.7rem] font-semibold text-base-content/60";
  return (
    <div className="grid gap-1">
      {rows.map((r, i) => {
        const [home, away] = [r.home ?? 0, r.away ?? 0];
        const share = home + away ? (home / (home + away)) * 100 : 50;
        const show = (v: number | null) => (v === null ? "—" : r.decimals === undefined ? v : v.toFixed(r.decimals));
        if (r.shared) {
          // A run of shared rows is one line, drawn at its first row.
          if (rows[i - 1]?.shared) return null;
          const run = rows.slice(i, rows.findIndex((x, j) => j > i && !x.shared) >>> 0);
          return (
            <div key={r.label} className="h-[23px] text-center leading-[23px]" data-testid="shared-row">
              {run.map((s, j) => (
                <span key={s.label}>
                  {j > 0 && <span className="text-xs text-base-content/60"> · </span>}
                  <span className="text-xs font-semibold text-base-content/70">{s.label}</span>{" "}
                  <strong className="text-sm/[1.125rem] font-extrabold tabular-nums">{s.home ?? "—"}</strong>
                </span>
              ))}
            </div>
          );
        }
        const best = betterSide(r);
        return (
          <div key={r.label} className="relative" data-testid="compare-row">
            {/* Below 640 px the label goes on its own line above the two values, so a long label never squeezes them. */}
            <div className="grid grid-cols-2 items-baseline gap-x-2 leading-[1.125rem] sm:grid-cols-[1fr_auto_1fr] sm:gap-2">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums">
                <strong className="text-sm/[1.125rem] font-extrabold text-primary">{r.display?.[0] ?? show(r.home)}</strong>
                {r.detail && <span className={detail}>{r.detail[0]}</span>}
                {best === 0 && <Better className="self-center text-primary" />}
              </div>
              <div className="order-first col-span-2 text-center sm:order-none sm:col-span-1">
                <span className="text-xs/[1.125rem] font-semibold text-base-content/70">{r.label}</span>
                {(r.hint || r.note) && (
                  <Hint text={[r.hint, r.note].filter(Boolean).join(" ")} mark="*" label={`About ${r.label}`} />
                )}
              </div>
              <div className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 tabular-nums">
                {best === 1 && <Better className="self-center text-secondary" />}
                {r.detail && <span className={detail}>{r.detail[1]}</span>}
                <strong className="text-sm/[1.125rem] font-extrabold text-secondary">{r.display?.[1] ?? show(r.away)}</strong>
              </div>
            </div>
            <div className="flex h-[3px] gap-1 overflow-hidden rounded-full">
              <i className="rounded-full bg-primary" style={{ width: `${share}%` }} />
              <i className="flex-1 rounded-full bg-secondary" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
