import type { ReactNode } from "react";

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
