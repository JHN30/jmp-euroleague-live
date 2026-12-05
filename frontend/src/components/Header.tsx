import { useState, type ReactNode } from "react";
import { IconChevronLeft, IconMoon, IconSun } from "@tabler/icons-react";
import type { StreamEnd } from "../../../shared/model.ts";
import type { Link } from "../feed.ts";
import type { PageHeadingText } from "../lib/heading.ts";
import { hourMinute } from "../lib/status.ts";
import { focusRing } from "../lib/styles.ts";
import { THEME_KEY, otherTheme, parseTheme } from "../lib/theme.ts";
import { Dot } from "./ui.tsx";

const linkLabel: Record<Link, { tone: "live" | "idle" | "warn"; text: string }> = {
  live: { tone: "live", text: "Live" },
  connecting: { tone: "idle", text: "Connecting…" },
  reconnecting: { tone: "warn", text: "Reconnecting…" },
  idle: { tone: "idle", text: "No live games" },
};

export function Header({
  link,
  ended,
  start,
  playback,
  dashboard = false,
  score = null,
  scoreShown = false,
  onBack,
}: {
  link: Link;
  /** The server ended the stream: the game is final, or collection has not opened yet. */
  ended: StreamEnd | null;
  /** The selected game's scheduled start (ISO), shown while its stream has not opened. */
  start: string | null;
  /** A recorded game playing in the browser (dev build only). */
  playback: boolean;
  /** On desktop: not pinned, so the dashboard can fill the screen. */
  dashboard?: boolean;
  /** Below a desktop, the dashboard's pinned score, in a row just below the header. */
  score?: ReactNode;
  /** Whether the pinned score shows: once the scoreboard has scrolled away. */
  scoreShown?: boolean;
  /** With a game open: the control back to the games list. */
  onBack?: () => void;
}) {
  return (
    <header
      className={`sticky top-0 z-30 border-b border-base-300 bg-base-100/85 backdrop-blur ${dashboard ? "lg:static" : ""}`}
    >
      <div
        className="mx-auto flex w-full items-center justify-between gap-3 px-3 py-3 sm:px-5 lg:px-6"
      >
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="All games"
              className={`-ml-2 inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1 px-2 text-sm font-semibold text-base-content/70 transition-colors hover:text-base-content ${focusRing}`}
              data-testid="games-back"
            >
              <IconChevronLeft size={18} aria-hidden />
              <span className="hidden sm:inline">Games</span>
            </button>
          )}
          <a className={`flex min-h-10 items-center gap-3 ${focusRing}`} href="/" aria-label="JMP Live home">
            <img className="h-8 w-auto" src="/jmp-live-512x171.png" alt="JMP Live" width={512} height={171} data-testid="logo" />
            <small className="micro-label hidden border-l border-base-300 pl-3 sm:inline">EuroLeague</small>
          </a>
        </div>
        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-2 text-right text-xs text-base-content/70"
            data-testid="connection"
          >
            {import.meta.env.DEV && playback ? (
              <>
                <Dot tone="idle" />
                Playback · downloaded
              </>
            ) : ended ? (
              <>
                <Dot tone="idle" />
                {ended.reason === "final"
                  ? "Final"
                  : ended.reason === "expired"
                    ? "Updates stopped"
                    : start
                      ? `Starts ${hourMinute(start)}`
                      : "Upcoming"}
              </>
            ) : (
              <>
                <Dot tone={linkLabel[link].tone} />
                {linkLabel[link].text}
              </>
            )}
          </div>
          <ThemeToggle />
        </div>
      </div>
      {/* Positioned below the header, so neither the header's height nor the page moves when it shows. It fades and slides
          in and out; while hidden it is invisible, so it cannot take focus. */}
      {score && (
        <div
          className={`absolute inset-x-0 top-full border-b border-base-300 bg-base-100/95 transition-[opacity,translate,visibility] duration-200 ease-out motion-reduce:transition-none lg:hidden ${scoreShown ? "visible translate-y-0 opacity-100" : "invisible -translate-y-1 opacity-0"}`}
          data-testid="mini-score-bar"
          data-shown={scoreShown || undefined}
        >
          {score}
        </div>
      )}
    </header>
  );
}

/** The season and round, the day, and that day's games (see `pageHeading`). */
export function PageHeading({ text }: { text: PageHeadingText }) {
  return (
    <div className="min-w-0" data-testid="page-heading">
      <p className="eyebrow" data-testid="page-eyebrow">
        {text.eyebrow}
      </p>
      <h1 className="page-title mt-2 text-3xl/[1.05] sm:text-4xl/[1.05]" data-testid="page-title">
        {text.title}
        <span className="text-primary">.</span>
      </h1>
      {text.subline && (
        <p className="mt-2 text-sm text-base-content/65" data-testid="page-subline">
          {text.subline}
        </p>
      )}
    </div>
  );
}

/** Switches between the main app's dark and light themes. The page starts in the theme index.html applied from storage. */
function ThemeToggle() {
  const [theme, setTheme] = useState(() => parseTheme(document.documentElement.dataset.theme));
  const next = otherTheme(theme);
  const label = next === "light-euroleague" ? "Switch to light theme" : "Switch to dark theme";
  const toggle = () => {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage is unavailable (private mode, blocked): the choice lasts until the page is left.
    }
    setTheme(next);
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={`-my-1 grid size-10 shrink-0 place-items-center text-base-content/70 transition-colors hover:text-base-content ${focusRing}`}
      data-testid="theme-toggle"
    >
      {theme === "dark-euroleague" ? <IconMoon size={18} aria-hidden /> : <IconSun size={18} aria-hidden />}
    </button>
  );
}
