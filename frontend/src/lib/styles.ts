import type { StatusTone } from "./moments.ts";

// Shared utility strings, kept out of component files so those export only components (React fast refresh).
export const selectClass =
  "rounded-field border border-base-300 bg-base-100 px-3 py-2 text-sm text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** The game's scoreboard on every tab: the page watches it scroll away, and the pinned mini score scrolls back to it. */
export const SCOREBOARD_ID = "game-scoreboard";

export const tableClass = "w-full border-collapse whitespace-nowrap text-xs sm:text-sm";
const thBase =
  "border-b border-base-300 text-right text-[0.7rem] font-extrabold uppercase tracking-wider text-base-content/60 first:text-left";
const tdBase = "border-b border-base-300/60 text-right tabular-nums first:text-left";
export const thClass = `${thBase} px-2 py-2.5`;
export const tdClass = `${tdBase} px-2 py-2.5`;
/** The box score's small text and tight cells (rows about 22 px), so both teams' rosters and totals fit on one screen. */
export const boxTableClass = "w-full border-collapse whitespace-nowrap text-xs";
export const compactThClass = `${thBase} px-1 py-1`;
export const compactTdClass = `${tdBase} px-1 py-0.5`;

export const alertClass = {
  warning: "rounded-box border border-warning/40 bg-warning/10 px-4 py-3 text-sm leading-relaxed text-warning",
  error: "rounded-box border border-error/40 bg-error/10 px-4 py-3 text-sm leading-relaxed text-error",
};

export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-field";

/** The game status chip's colors: play on, a stoppage, the end. */
export const statusTone: Record<StatusTone, string> = {
  live: "bg-success/15 text-success",
  pause: "bg-warning/15 text-warning",
  end: "bg-base-300 text-base-content/80",
};

/** A button in a pressed-state switch (Box score views, Shooting views). */
export const toggleClass = "strip-tab min-h-10 min-w-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

/** A row of pressed-state chips (Shooting and Play-by-play filters): the level 2 tab strip without its rule. */
export const switchClass = "tab-strip tab-level-2 border-b-0";
