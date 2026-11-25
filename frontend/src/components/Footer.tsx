/** The page footer: the JMP LIVE mark only (no data source, season, or game code). */
export function Footer() {
  return (
    <footer
      className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-base-300 pt-6 text-xs text-base-content/60"
      data-testid="footer"
    >
      <b className="text-sm font-extrabold text-base-content/80">
        JMP<span className="ml-1 text-[0.65rem] tracking-widest text-primary">LIVE</span>
      </b>
    </footer>
  );
}
