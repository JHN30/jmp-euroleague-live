import type { ReactNode } from "react";

const fanTabs = [
  "Dashboard",
  "Overview",
  "Box score",
  "Game flow",
  "Rotations",
  "Team comparison",
  "Shooting",
  "Play-by-play",
] as const;
// Source health is a developer view: it exists only in the dev build, so the production bundle never contains it.
export type TabName = (typeof fanTabs)[number] | "Source health";
const tabId = (name: TabName) => `tab-${name.toLowerCase().replace(/\W+/g, "-")}`;

export function Tabs({
  current,
  onChange,
  sourceHealth = false,
  problems = 0,
}: {
  current: TabName;
  onChange: (name: TabName) => void;
  /** Whether Source health is listed (dev build only). */
  sourceHealth?: boolean;
  /** Source health problems; no badge when there are none. */
  problems?: number;
}) {
  const names: readonly TabName[] = import.meta.env.DEV && sourceHealth ? [...fanTabs, "Source health"] : fanTabs;
  return (
    <nav className="tab-strip tab-level-1" role="tablist" aria-label="Game views" data-testid="tabs">
      {names.map((t) => (
        <button
          key={t}
          id={tabId(t)}
          role="tab"
          className="strip-tab focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          aria-selected={current === t}
          aria-controls="game-view"
          onClick={() => onChange(t)}
        >
          {t}
          {import.meta.env.DEV && t === "Source health" && problems > 0 && (
            <span className="ml-2 rounded bg-warning/20 px-1.5 py-px text-[0.65rem] font-bold text-warning" data-testid="health-badge">
              {problems}
              <span className="sr-only"> {problems === 1 ? "problem" : "problems"}</span>
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}

export function TabPanel({
  current,
  className = "",
  children,
}: {
  current: TabName;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div id="game-view" role="tabpanel" aria-labelledby={tabId(current)} className={`min-w-0 ${className}`}>
      {children}
    </div>
  );
}
