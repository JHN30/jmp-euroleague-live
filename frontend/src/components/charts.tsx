import { useState } from "react";
import type { StatRow } from "../lib/boxstats.ts";
import { focusRing } from "../lib/styles.ts";
import { Empty, Hint } from "./ui.tsx";

export { Evolution, EvolutionLegend } from "./Evolution.tsx";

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
 * Team statistics side by side, one line each, with a thin share bar under it; a null value shows "-". The feed
 * Comparison rows fit as they are. A `better` row marks the leading side with a dot, a `detail` (made/attempted) sits
 * beside its value, and a `hint` or `note` row explains itself behind an asterisk; `shared` rows show their one value
 * beside the label, without a bar, and neighbouring ones share a line.
 *
 * `compact` (the Team comparison tab) draws every row at the same height below xl (the 40 px tap target), and on phones
 * as a table: the label (its `short` form when it has one) on the left, then the two values in columns under the team
 * `codes`, a divider in place of the share bar. A short detail ("9/11", "3 team") sits in grey before its value; a
 * longer one ("Q3 08:55") gets a grey line under the row. A row with `leaders` opens on a tap or click to show each
 * team's top players for it; one row is open at a time.
 */
export function Compare({
  rows,
  compact = false,
  codes,
  wide = false,
}: {
  rows: StatRow[];
  compact?: boolean;
  codes?: [string, string];
  /** Wider phone value columns, for rows whose values all carry a detail ("7/25 28.0%"). */
  wide?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) return <Empty text="Comparison data will appear when available." />;
  const detail = "text-[0.7rem] font-semibold text-base-content/60";
  const columns = wide ? "max-sm:grid-cols-[minmax(0,1fr)_5.75rem_5.75rem]" : "max-sm:grid-cols-[minmax(0,1fr)_4.75rem_4.75rem]";
  return (
    <div className={`grid gap-1 ${compact ? "max-sm:gap-0" : ""}`}>
      {compact && codes && (
        <div
          className={`grid gap-x-2 border-b border-base-300/60 pb-1 text-right text-xs font-extrabold sm:hidden ${columns}`}
          data-testid="compare-codes"
        >
          <span />
          <span className="text-primary">{codes[0]}</span>
          <span className="text-secondary">{codes[1]}</span>
        </div>
      )}
      {rows.map((r, i) => {
        const [home, away] = [r.home ?? 0, r.away ?? 0];
        const share = home + away ? (home / (home + away)) * 100 : 50;
        const show = (v: number | null) => (v === null ? "-" : r.decimals === undefined ? v : v.toFixed(r.decimals));
        if (r.shared) {
          // A run of shared rows is one line, drawn at its first row.
          if (rows[i - 1]?.shared) return null;
          const run = rows.slice(i, rows.findIndex((x, j) => j > i && !x.shared) >>> 0);
          return (
            <div
              key={r.label}
              className={`h-[23px] text-center leading-[23px] ${compact ? "max-sm:flex max-sm:h-10 max-sm:items-center max-sm:justify-center max-sm:border-b max-sm:border-base-300/60" : ""}`}
              data-testid="shared-row"
            >
              {run.map((s, j) => (
                <span key={s.label}>
                  {j > 0 && <span className="text-xs text-base-content/60"> · </span>}
                  <span className="text-xs font-semibold text-base-content/70">{s.label}</span>{" "}
                  <strong className="text-sm/[1.125rem] font-extrabold tabular-nums">{s.home ?? "-"}</strong>
                </span>
              ))}
            </div>
          );
        }
        const best = betterSide(r);
        const opens = !!r.leaders && (!!r.leaders[0] || !!r.leaders[1]);
        const isOpen = opens && open === r.label;
        // Phones, compact: a short detail stays beside its value, a long one moves to a line under the row.
        const inline = !!r.detail && r.detail.every((d) => d.length <= 6);
        const cellDetail = `${detail} ${compact ? (inline ? "max-sm:order-1" : "max-sm:hidden") : ""}`;
        const cell = compact ? "max-sm:flex-nowrap max-sm:justify-end max-sm:gap-x-1" : "";
        const tall = compact || opens;
        return (
          <div
            key={r.label}
            className={`relative ${tall ? "max-xl:flex max-xl:min-h-10 max-xl:flex-col max-xl:justify-center" : ""} ${
              compact ? "max-sm:border-b max-sm:border-base-300/60 max-sm:py-1" : ""
            }`}
            data-testid="compare-row"
          >
            {/* Below 640 px the label goes on its own line above the two values (one line with `compact`), so a long label
                never squeezes them. */}
            <div
              className={`grid items-baseline gap-x-2 leading-[1.125rem] sm:grid-cols-[1fr_auto_1fr] sm:gap-2 ${
                compact ? `${columns} max-sm:items-center` : "grid-cols-2"
              }`}
            >
              <div className={`flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums ${cell}`}>
                <strong className={`text-sm/[1.125rem] font-extrabold text-primary ${compact ? "max-sm:order-3" : ""}`}>
                  {r.display?.[0] ?? show(r.home)}
                </strong>
                {r.detail && <span className={cellDetail}>{r.detail[0]}</span>}
                {best === 0 && <Better className={`self-center text-primary ${compact ? "max-sm:order-2" : ""}`} />}
              </div>
              <div
                className={`order-first sm:order-none sm:col-span-1 sm:text-center ${
                  compact ? "min-w-0 self-center text-left" : "col-span-2 text-center"
                }`}
              >
                <span className={`text-xs/[1.125rem] font-semibold text-base-content/70 ${compact && r.short ? "max-sm:hidden" : ""}`}>
                  {r.label}
                </span>
                {compact && r.short && <span className="text-xs/[1.125rem] font-semibold text-base-content/70 sm:hidden">{r.short}</span>}
                {(r.hint || r.note) && (
                  <Hint text={[r.hint, r.note].filter(Boolean).join(" ")} mark="*" label={`About ${r.label}`} />
                )}
              </div>
              <div className={`flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 tabular-nums ${cell}`}>
                {best === 1 && <Better className={`self-center text-secondary ${compact ? "max-sm:order-2" : ""}`} />}
                {r.detail && <span className={cellDetail}>{r.detail[1]}</span>}
                <strong className={`text-sm/[1.125rem] font-extrabold text-secondary ${compact ? "max-sm:order-3" : ""}`}>
                  {r.display?.[1] ?? show(r.away)}
                </strong>
              </div>
              {compact && !inline && r.detail && (r.detail[0] || r.detail[1]) && (
                <div className={`col-span-full text-right leading-4 sm:hidden ${detail}`} data-testid="phone-detail">
                  {/* One side only when the other has no detail. */}
                  {r.detail[0]}
                  {r.detail[0] && r.detail[1] && <span className="text-base-content/40"> · </span>}
                  {r.detail[1]}
                </div>
              )}
            </div>
            <div className={`flex h-[3px] gap-1 overflow-hidden rounded-full ${compact ? "max-sm:hidden" : ""}`}>
              <i className="rounded-full bg-primary" style={{ width: `${share}%` }} />
              <i className="flex-1 rounded-full bg-secondary" />
            </div>
            {opens && (
              <button
                type="button"
                className={`absolute inset-0 cursor-pointer rounded-field hover:bg-base-content/5 ${compact ? "max-sm:-bottom-px" : ""} ${focusRing}`}
                aria-expanded={isOpen}
                aria-label={`${r.label}: top players`}
                onClick={() => setOpen(isOpen ? null : r.label)}
                data-testid="open-leaders"
              />
            )}
            {isOpen && (
              <div className="grid grid-cols-2 gap-x-3 pt-0.5 text-[0.7rem] font-semibold leading-4" data-testid="leaders">
                <span className="text-primary">{r.leaders![0] || "-"}</span>
                <span className="text-right text-secondary">{r.leaders![1] || "-"}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
