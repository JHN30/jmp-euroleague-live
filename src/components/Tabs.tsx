import type { ReactNode } from "react";

const tabNames = [
  "Dashboard",
  "Overview",
  "Box score",
  "Game flow",
  "Rotations",
  "Team comparison",
  "Shooting",
  "Play-by-play",
  "Source health",
] as const;
export type TabName = (typeof tabNames)[number];
const tabId = (name: TabName) => `tab-${name.toLowerCase().replace(/\W+/g, "-")}`;

export function Tabs({
  current,
  onChange,
  names = tabNames,
  showSourceCount = true,
}: {
  current: TabName;
  onChange: (name: TabName) => void;
  names?: readonly TabName[];
  showSourceCount?: boolean;
}) {
  return (
    <nav className="tab-strip tab-level-1" role="tablist" aria-label="Game views" data-testid="tabs">
      {names.map((t) => (
        <button
          key={t}
          id={tabId(t)}
          role="tab"
          className="tab focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          aria-selected={current === t}
          aria-controls="game-view"
          onClick={() => onChange(t)}
        >
          {t}
          {t === "Source health" && showSourceCount && (
            <span className="ml-2 rounded bg-base-300 px-1.5 py-px text-[0.65rem] font-bold text-base-content/70">
              7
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
