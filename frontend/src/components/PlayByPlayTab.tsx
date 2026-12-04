import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { GameState } from "../../../shared/model.ts";
import { useFreshIds } from "../fresh.ts";
import type { RevealedPlays } from "../reveal.ts";
import { focusRing, selectClass, switchClass, toggleClass } from "../lib/styles.ts";
import { gameCounts } from "../lib/events.ts";
import { keyMoments } from "../lib/moments.ts";
import {
  filterPbpRows,
  momentPbpRow,
  NO_PBP_FILTER,
  PBP_SHOWS,
  pbpRows,
  periodDividers,
  type PbpFilter,
  type PbpRow as Row,
  type PbpShow,
  type PeriodDivider,
} from "../lib/pbp.ts";
import { tvCode } from "../lib/teams.ts";
import { PbpRow, PeriodHeading } from "./PbpRow.tsx";
import { Empty, Panel } from "./ui.tsx";

/** The site header's height from `lg` until it is measured; the toolbar sticks under it there. */
const SITE_HEADER = 57;
const chips = `${switchClass} flex-wrap`;

/**
 * A phone filter: a native dropdown with a small arrow of its own, so its value keeps the width (under 24 rem the text
 * is smaller, so "Key moments" fits a 320 px screen).
 */
function Pick({
  label,
  value,
  options,
  onPick,
  testId,
}: {
  label: string;
  value: string;
  options: (readonly [string, string])[];
  onPick: (value: string) => void;
  testId: string;
}) {
  return (
    <span className="relative min-w-0">
      <select
        className={`${selectClass} min-h-10 w-full appearance-none py-1 pr-6 pl-2 max-[24rem]:text-xs`}
        aria-label={label}
        value={value}
        onChange={(e) => onPick(e.target.value)}
        data-testid={testId}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <span
        className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[0.55rem] text-base-content/60"
        aria-hidden="true"
      >
        ▼
      </span>
    </span>
  );
}

/**
 * Every play, newest or oldest first, with a toolbar that stays in view from `lg`: period, Show (one kind at a time),
 * team, and search choices that combine, one order button, and the count of rows shown out of the whole game. It opens
 * on Key moments. Below `lg` the choices fold behind a Filters button (the three choices as dropdowns) and the toolbar
 * scrolls away. The heading of the period being read sticks under
 * the toolbar (under the site header below `lg`, and under the pinned score bar while it shows). "Latest" returns to
 * the newest play from far down the list.
 */
export function PlayByPlayTab({
  game,
  revealed,
  filter,
  onFilter,
  pinned = false,
}: {
  game: GameState;
  revealed: RevealedPlays;
  filter: PbpFilter;
  onFilter: (filter: PbpFilter) => void;
  /** Below `lg`: the pinned score bar shows under the site header, so the period headings stick below it. */
  pinned?: boolean;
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
  // Below lg the choices fold behind a Filters button, which counts those that differ from the defaults.
  const [open, setOpen] = useState(false);
  const panel = useId();
  const active = [!!period, show !== NO_PBP_FILTER.show, !!team, !!search.trim()].filter(Boolean).length;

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

  // The toolbar sticks under the site header from lg and the period headings under the toolbar there; below lg the
  // headings stick under the site header itself (taller on phones), so both heights are measured.
  const bar = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  const [siteHeader, setSiteHeader] = useState(SITE_HEADER);
  const [miniHeight, setMiniHeight] = useState(0);
  useEffect(() => {
    const el = bar.current,
      site = document.querySelector("header"),
      mini = document.querySelector<HTMLElement>("[data-testid=mini-score-bar]");
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setBarHeight(el.offsetHeight);
      if (site) setSiteHeader(site.offsetHeight);
      if (mini) setMiniHeight(mini.offsetHeight);
    });
    observer.observe(el);
    if (site) observer.observe(site);
    if (mini) observer.observe(mini);
    return () => observer.disconnect();
  }, []);

  // "Latest" shows once the newest play (the list's top, or its end when oldest first) is 1.5 screens away.
  const list = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const check = () => {
      const r = list.current?.getBoundingClientRect();
      if (!r) return;
      const distance = oldest ? r.bottom - innerHeight : -r.top;
      setAway(distance > 1.5 * innerHeight);
    };
    check();
    addEventListener("scroll", check, { passive: true });
    addEventListener("resize", check);
    return () => {
      removeEventListener("scroll", check);
      removeEventListener("resize", check);
    };
  }, [oldest, timeline.length]);
  const toLatest = () => {
    const r = list.current?.getBoundingClientRect();
    if (!r) return;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    // Newest first: the toolbar back under the site header. Oldest first: the last row at the bottom of the screen.
    const top = oldest ? scrollY + r.bottom - innerHeight + 16 : scrollY + r.top - siteHeader - 8;
    // From far away, jump to a screen short of it first, so the smooth part stays short.
    if (Math.abs(top - scrollY) > innerHeight) scrollTo({ top: top + (top > scrollY ? -innerHeight : innerHeight) });
    scrollTo({ top: Math.max(0, top), behavior });
  };

  const teams = [
    ["", "Both"],
    [h?.homeCode ?? "", tvCode(h, h?.homeCode ?? "")],
    [h?.awayCode ?? "", tvCode(h, h?.awayCode ?? "")],
  ].filter(([code], i) => i === 0 || code);
  const order = (
    <button
      type="button"
      className={`${toggleClass} shrink-0 whitespace-nowrap`}
      aria-label={oldest ? "Oldest first: show newest first" : "Newest first: show oldest first"}
      onClick={() => set({ oldest: !oldest })}
      data-testid="pbp-order"
    >
      {oldest ? "↑ Oldest" : "↓ Newest"}
    </button>
  );
  return (
    <Panel>
      <div ref={list} style={{ "--pbp-head": `${siteHeader + (pinned ? miniHeight : 0)}px`, "--pbp-head-lg": `${siteHeader + barHeight}px` } as CSSProperties}>
        <div
          ref={bar}
          className="-mx-3 -mt-3 mb-1 rounded-t-box border-b border-base-300/60 bg-base-100 px-3 py-2 lg:sticky lg:z-20"
          style={{ top: siteHeader }}
          data-testid="pbp-toolbar"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-[24rem]:gap-x-2 lg:gap-x-3 lg:gap-y-1">
            <h3 className="text-base font-bold tracking-tight max-[24rem]:text-sm">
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
            <button
              type="button"
              className={`ml-auto inline-flex min-h-10 items-center gap-1.5 border border-base-300 px-3 text-sm max-[24rem]:gap-1 max-[24rem]:px-2 font-semibold lg:hidden ${focusRing}`}
              aria-expanded={open}
              aria-controls={panel}
              onClick={() => setOpen(!open)}
              data-testid="pbp-filters-button"
            >
              Filters
              {active > 0 && (
                <span className="rounded bg-primary px-1.5 text-[0.7rem] font-bold text-primary-content" data-testid="pbp-active">
                  {active}
                </span>
              )}
              <span className="text-[0.55rem] text-base-content/60" aria-hidden="true">
                {open ? "▲" : "▼"}
              </span>
            </button>
            {/* Below lg the choices open under the title line; from lg they sit in the toolbar's one line. */}
            <div
              id={panel}
              className={`${open ? "flex" : "hidden"} w-full flex-wrap items-center gap-x-4 gap-y-2 lg:contents`}
              data-testid="pbp-filters"
            >
              {/* Below lg: the same three choices as dropdowns in one row. */}
              <div
                className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] gap-1.5 sm:w-auto sm:grid-cols-[auto_auto_auto] lg:hidden"
                data-testid="pbp-selects"
              >
                <Pick
                  label="Quarter"
                  value={period ?? ""}
                  options={[["", "Full game"], ...periods.map((p) => [p, p] as const)]}
                  onPick={(v) => set({ period: v || null })}
                  testId="pbp-period-select"
                />
                <Pick
                  label="Show"
                  value={show}
                  options={PBP_SHOWS.map((s) => [s, s === "All" ? "All plays" : s] as const)}
                  onPick={(v) => set({ show: v as PbpShow })}
                  testId="pbp-show-select"
                />
                <Pick
                  label="Team"
                  value={team}
                  options={teams.map(([code, label]) => [code, label] as const)}
                  onPick={(v) => set({ team: v })}
                  testId="pbp-team-select"
                />
              </div>
              <div className={`${chips} max-lg:hidden`} role="group" aria-label="Period" data-testid="pbp-periods">
                {[null, ...periods].map((p) => (
                  <button className={toggleClass} aria-pressed={period === p} key={p ?? "All"} onClick={() => set({ period: p })}>
                    {p ?? "All"}
                  </button>
                ))}
              </div>
              <div className={`${chips} max-lg:hidden`} role="group" aria-label="Show" data-testid="pbp-shows">
                {PBP_SHOWS.map((s) => (
                  <button className={toggleClass} aria-pressed={show === s} key={s} onClick={() => set({ show: s })}>
                    {s}
                  </button>
                ))}
              </div>
              <div className={`${chips} max-lg:hidden`} role="group" aria-label="Team" data-testid="pbp-teams">
                {teams.map(([code, label]) => (
                  <button className={toggleClass} aria-pressed={team === code} key={label} onClick={() => set({ team: code })}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 max-sm:w-full sm:min-w-56 sm:flex-1 lg:flex-none">
                <input
                  type="search"
                  aria-label="Search plays by player or event"
                  placeholder="Player or event"
                  className={`min-h-10 min-w-0 border border-base-300 bg-base-100 px-2.5 py-1 text-sm text-base-content placeholder:text-base-content/60 max-lg:flex-1 lg:w-36 ${focusRing}`}
                  value={search}
                  onChange={(e) => set({ search: e.target.value })}
                  data-testid="pbp-search"
                />
                {order}
              </div>
            </div>
          </div>
        </div>
        {groups.map((g, i) => (
          <div key={g.key} className={i ? "mt-3" : ""}>
            {g.d && <PeriodHeading d={g.d} header={h} />}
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
      </div>
      {away && (
        <button
          type="button"
          className={`fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 min-h-10 rounded-full bg-primary px-4 text-sm font-bold text-primary-content shadow-lg ${focusRing}`}
          aria-label="Back to the latest play"
          onClick={toLatest}
          data-testid="pbp-latest"
        >
          {oldest ? "↓ Latest" : "↑ Latest"}
        </button>
      )}
    </Panel>
  );
}
