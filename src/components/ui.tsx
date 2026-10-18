import type { ReactNode } from "react";
import { detailViews, type DetailView } from "../lib/detail.ts";
import { focusRing } from "../lib/styles.ts";

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`panel min-w-0 p-4 sm:p-5 ${className}`}>{children}</section>;
}

export function PanelTitle({ title, note, children }: { title: ReactNode; note?: string; children?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h3 className="text-base font-bold tracking-tight">{title}</h3>
        {note && (
          <p className="mt-1 text-xs leading-relaxed text-base-content/65" data-testid="panel-note">
            {note}
          </p>
        )}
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
      className={`shrink-0 rounded-field border border-base-300 px-2 py-0.5 text-[0.65rem] font-bold text-base-content/70 hover:border-primary/60 hover:text-primary ${focusRing}`}
      data-testid="detail-open"
      data-detail={view}
      data-from={from}
    >
      {buttonLabels[view]} ›
    </button>
  );
}
