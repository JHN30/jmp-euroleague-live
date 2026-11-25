import { useEffect, useRef, useState } from "react";
import type { GameState } from "../../../shared/model.ts";
import { useFreshIds } from "../fresh.ts";
import type { RevealedPlays } from "../reveal.ts";
import { focusRing, switchClass, toggleClass } from "../lib/styles.ts";
import { gameCounts } from "../lib/events.ts";
import { keyMoments } from "../lib/moments.ts";
import {
  filterPbpRows,
  momentPbpRow,
  PBP_SHOWS,
  pbpRows,
  periodDividers,
  type PbpFilter,
  type PbpRow as Row,
  type PeriodDivider,
} from "../lib/pbp.ts";
import { tvCode } from "../lib/teams.ts";
import { PbpRow, PeriodHeading } from "./PbpRow.tsx";
import { Empty, Panel } from "./ui.tsx";

/** The site header's height; the toolbar sticks under it from `lg`. */
const SITE_HEADER = 57;
const chips = `${switchClass} flex-wrap`;

/**
 * Every play, newest or oldest first, with a toolbar that stays in view from `lg`: period, Show (one kind at a time),
 * team, and search choices that combine, the order, and the count of rows shown out of the whole game. The heading of
 * the period being read sticks under the toolbar.
 */
export function PlayByPlayTab({
  game,
  revealed,
  filter,
  onFilter,
}: {
  game: GameState;
  revealed: RevealedPlays;
  filter: PbpFilter;
  onFilter: (filter: PbpFilter) => void;
}) {
  const h = game.data.header;
  const plays = revealed.plays;
  const periods = [...new Set(plays.map((p) => p.period))];
  // After a seek back, a period not reached yet counts as no choice.
  const period = filter.period && periods.includes(filter.period) ? filter.period : null;
  const { show, team, search, oldest } = filter;
  const set = (next: Partial<PbpFilter>) => onFilter({ ...filter, period, ...next });
  const moments = show === "Key moments";
  const filtered = !!period || show !== "All" || !!team || !!search.trim();

  const inPeriod = (p: { period: string }) => !period || p.period === period;
  const allMoments = keyMoments(game.data.playbyplay?.plays ?? [], false, game.data.header);
  const freshMoments = useFreshIds(
    allMoments.map((m) => m.id),
    game.key,
  );
  const counts = gameCounts(plays);
  const all = pbpRows(plays, allMoments, counts);
  // Rows are built from the period's plays, so a merged row never spans a filtered-out play.
  const base = moments
    ? allMoments.filter((m) => inPeriod(m.play)).map(momentPbpRow)
    : period
      ? pbpRows(plays.filter(inPeriod), allMoments, counts)
      : all;
  const kept = filterPbpRows(base, { show, team, search });
  const timeline = oldest ? kept : kept.reverse();

  // Rows grouped under their period's heading, which sits above the period's first row in the chosen order. The feed
  // sometimes records a play after the next period has begun; such a row stays in the group being read.
  const dividers = new Map(periodDividers(plays).map((d) => [d.period, d]));
  const groups: { d?: PeriodDivider; key: string; rows: Row[] }[] = [];
  for (const r of timeline) {
    if (!groups.some((g) => g.key === r.period)) groups.push({ d: dividers.get(r.period), key: r.period, rows: [] });
    groups.at(-1)!.rows.push(r);
  }

  const bar = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBarHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const teams = [
    ["", "Both"],
    [h?.homeCode ?? "", tvCode(h, h?.homeCode ?? "")],
    [h?.awayCode ?? "", tvCode(h, h?.awayCode ?? "")],
  ].filter(([code], i) => i === 0 || code);
  return (
    <Panel>
      <div
        ref={bar}
        className="-mx-3 -mt-3 mb-1 rounded-t-box border-b border-base-300/60 bg-base-100 px-3 py-2 lg:sticky lg:z-20"
        style={{ top: SITE_HEADER }}
        data-testid="pbp-toolbar"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h3 className="text-base font-bold tracking-tight">
            Play-by-play{" "}
            <span
              className="ml-1 rounded bg-base-300 px-1.5 py-px align-middle text-[0.7rem] font-bold text-base-content/70"
              data-testid="pbp-count"
            >
              {timeline.length}
            </span>
            {filtered && (
              <span className="ml-1 align-middle text-xs font-semibold text-base-content/60" data-testid="pbp-total">
                of {all.length}
              </span>
            )}
            {revealed.pending > 0 && (
              <span
                className="ml-1.5 rounded bg-primary/15 px-1.5 py-px align-middle text-[0.7rem] font-bold text-primary"
                data-testid="pbp-pending"
                title="New events still appearing"
              >
                +{revealed.pending}
              </span>
            )}
            <span className="sr-only" aria-live="polite">
              {revealed.burst > 1 ? `${revealed.burst} new events` : ""}
            </span>
          </h3>
          <div className={chips} role="group" aria-label="Period" data-testid="pbp-periods">
            {[null, ...periods].map((p) => (
              <button className={toggleClass} aria-pressed={period === p} key={p ?? "All"} onClick={() => set({ period: p })}>
                {p ?? "All"}
              </button>
            ))}
          </div>
          <div className={chips} role="group" aria-label="Show" data-testid="pbp-shows">
            {PBP_SHOWS.map((s) => (
              <button className={toggleClass} aria-pressed={show === s} key={s} onClick={() => set({ show: s })}>
                {s}
              </button>
            ))}
          </div>
          <div className={chips} role="group" aria-label="Team" data-testid="pbp-teams">
            {teams.map(([code, label]) => (
              <button className={toggleClass} aria-pressed={team === code} key={label} onClick={() => set({ team: code })}>
                {label}
              </button>
            ))}
          </div>
          <input
            type="search"
            aria-label="Search plays by player or event"
            placeholder="Player or event"
            className={`min-h-10 w-40 border border-base-300 bg-base-100 px-2.5 py-1 text-sm text-base-content placeholder:text-base-content/60 ${focusRing}`}
            value={search}
            onChange={(e) => set({ search: e.target.value })}
            data-testid="pbp-search"
          />
          <div className={chips} role="group" aria-label="Order" data-testid="pbp-order">
            {(["Newest first", "Oldest first"] as const).map((o, i) => (
              <button className={toggleClass} aria-pressed={oldest === !!i} key={o} onClick={() => set({ oldest: !!i })}>
                {o}
              </button>
            ))}
          </div>
        </div>
      </div>
      {groups.map((g, i) => (
        <div key={g.key} className={i ? "mt-3" : ""}>
          {g.d && <PeriodHeading d={g.d} header={h} top={SITE_HEADER + barHeight} />}
          {g.rows.map((r) => (
            <PbpRow
              key={r.id}
              row={r}
              header={h}
              fresh={moments ? freshMoments.has(r.id) : r.plays.some((p) => revealed.fresh.has(p.id))}
            />
          ))}
        </div>
      ))}
      {!timeline.length && <Empty text={moments ? "No key moments for this selection yet." : "No events for this selection yet."} />}
    </Panel>
  );
}
