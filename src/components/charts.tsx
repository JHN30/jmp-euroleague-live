import type { GameState } from "../../shared/model.ts";
import type { StatRow } from "../lib/boxstats.ts";
import { periodColumns } from "../lib/quarters.ts";
import { tableClass, tdClass, thClass } from "../lib/styles.ts";
import { Empty, Hint } from "./ui.tsx";

export { Evolution, EvolutionLegend } from "./Evolution.tsx";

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
  <span className={`${className} inline-block size-1.5 shrink-0 rounded-full bg-current align-middle`} data-testid="better">
    <span className="sr-only">better</span>
  </span>
);

/**
 * Team statistics side by side, one line each, with a thin share bar under it; a null value shows "—". The feed
 * Comparison rows fit as they are. A `better` row marks the leading side with a dot, a `detail` (made/attempted) sits
 * beside its value, and a `hint` row explains itself behind an asterisk; a `shared` row shows its one value under the
 * label, without a bar.
 */
export function Compare({ rows }: { rows: StatRow[] }) {
  if (!rows.length) return <Empty text="Comparison data will appear when available." />;
  const detail = "text-[0.7rem] font-semibold text-base-content/60";
  return (
    <div className="grid gap-2">
      {rows.map((r) => {
        const [home, away] = [r.home ?? 0, r.away ?? 0];
        const share = home + away ? (home / (home + away)) * 100 : 50;
        const show = (v: number | null) => (v === null ? "—" : r.decimals === undefined ? v : v.toFixed(r.decimals));
        if (r.shared)
          return (
            <div key={r.label} className="text-center" data-testid="shared-row">
              <span className="text-xs font-semibold text-base-content/70">{r.label}</span>{" "}
              <strong className="text-sm font-black tabular-nums">{show(r.home)}</strong>
            </div>
          );
        const best = betterSide(r);
        return (
          <div key={r.label} className="relative" data-testid="compare-row">
            <div className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-2">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums">
                <strong className="text-sm font-black text-primary">{r.display?.[0] ?? show(r.home)}</strong>
                {r.detail && <span className={detail}>{r.detail[0]}</span>}
                {best === 0 && <Better className="self-center text-primary" />}
              </div>
              <div className="max-w-48 text-center leading-tight">
                <span className="text-xs font-semibold text-base-content/70">{r.label}</span>
                {r.hint && <Hint text={r.hint} mark="*" label={`About ${r.label}`} />}
                {r.note && <span className={`block ${detail}`}>{r.note}</span>}
              </div>
              <div className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 tabular-nums">
                {best === 1 && <Better className="self-center text-secondary" />}
                {r.detail && <span className={detail}>{r.detail[1]}</span>}
                <strong className="text-sm font-black text-secondary">{r.display?.[1] ?? show(r.away)}</strong>
              </div>
            </div>
            <div className="mt-0.5 flex h-1 gap-1 overflow-hidden rounded-full">
              <i className="rounded-full bg-primary" style={{ width: `${share}%` }} />
              <i className="flex-1 rounded-full bg-secondary" />
            </div>
          </div>
        );
      })}
    </div>
  );
}
