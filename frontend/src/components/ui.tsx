import { useId, type ReactNode } from "react";

/** A team name: the full one from 640 px (sm) up, the clubs list's short one below it, when there is one. */
export function TeamName({ full, short }: { full: string; short: string | null }) {
  if (!short || short === full) return <>{full}</>;
  return (
    <>
      <span className="hidden sm:inline" data-testid="name-full">{full}</span>
      <span className="sm:hidden" data-testid="name-short">{short}</span>
    </>
  );
}
import { detailViews, type DetailView } from "../lib/detail.ts";
import { focusRing } from "../lib/styles.ts";

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`panel min-w-0 p-3 ${className}`}>{children}</section>;
}

/**
 * A small focusable mark whose explanation shows on hover and on keyboard focus. The text stays in the page (and is the
 * mark's description) for screen readers. It is positioned against the nearest `relative` ancestor, across its width, so
 * it never widens the page.
 */
export function Hint({ text, mark = "i", label, testId }: { text: string; mark?: string; label: string; testId?: string }) {
  const id = useId();
  return (
    <span className="group/hint">
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        className={`group/mark -my-3 -mr-3 -ml-2 inline-grid size-10 cursor-help place-items-center align-middle ${focusRing}`}
      >
        {/* The 16 px mark; the button around it is the 40 px tap target, its negative margins keep the text in place. */}
        <span className="inline-grid size-4 place-items-center rounded-full border border-base-content/30 text-[0.65rem] font-bold leading-none text-base-content/65 group-hover/mark:border-primary/60 group-hover/mark:text-primary">
          {mark}
        </span>
      </button>
      <span
        id={id}
        role="tooltip"
        className="pointer-events-none absolute inset-x-0 top-full z-20 mt-1 rounded-box border border-base-300 bg-base-100 px-2.5 py-1.5 text-left text-xs font-normal leading-relaxed text-base-content/80 opacity-0 shadow-lg transition-opacity group-focus-within/hint:opacity-100 group-hover/hint:opacity-100"
        data-testid={testId}
      >
        {text}
      </span>
    </span>
  );
}

export function PanelTitle({ title, note, children }: { title: ReactNode; note?: string; children?: ReactNode }) {
  return (
    <div className="relative mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center">
        <h3 className="min-w-0 text-base font-bold tracking-tight">{title}</h3>
        {note && <Hint text={note} label="About this panel" testId="panel-note" />}
      </div>
      {children}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="px-2 py-8 text-center text-sm leading-relaxed text-base-content/60">{text}</p>;
}

export function Dot({ tone }: { tone: "live" | "idle" | "warn" }) {
  const color = tone === "live" ? "bg-success" : tone === "warn" ? "bg-warning" : "bg-base-content/40";
  return <i className={`inline-block size-1.5 shrink-0 rounded-full ${color}`} aria-hidden="true" />;
}

/** What each detail view shows, as its button says it on the dashboard. */
const buttonLabels: Record<DetailView, string> = {
  "game-summary": "Summary",
  "score-evolution": "Full chart",
  players: "All leaders",
  plays: "Moments",
  shooting: "Charts",
};

/** The small button on a dashboard panel that opens its detail view. `from` names the panel, so focus can return to it. */
export function DetailsButton({
  view,
  from,
  onOpen,
  team,
}: {
  view: DetailView;
  from: string;
  onOpen: (view: DetailView, from: string) => void;
  team?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(view, from)}
      aria-label={`Open ${detailViews[view]} details${team ? ` (${team})` : ""}`}
      className={`group/open -my-[9px] min-w-10 shrink-0 py-[9px] ${focusRing}`}
      data-testid="detail-open"
      data-detail={view}
      data-from={from}
    >
      {/* The visible chip; the button's transparent padding makes a 40 px tap target without moving the panel header. */}
      <span className="block rounded-field border border-base-300 px-2 py-0.5 text-[0.65rem] font-bold text-base-content/70 group-hover/open:border-primary/60 group-hover/open:text-primary">
        {buttonLabels[view]} ›
      </span>
    </button>
  );
}
