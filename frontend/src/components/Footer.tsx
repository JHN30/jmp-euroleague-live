/** The page footer: the JMP Live logo only (no data source, season, or game code). */
export function Footer() {
  return (
    <footer
      className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-base-300 pt-6 text-xs text-base-content/60"
      data-testid="footer"
    >
      <img className="h-6 w-auto" src="/jmp-live-512x171.png" alt="JMP Live" width={512} height={171} />
    </footer>
  );
}
