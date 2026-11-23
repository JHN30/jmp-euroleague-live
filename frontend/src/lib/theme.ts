// The two daisyUI themes from the main app (index.css). The chosen one is set as data-theme on <html> and remembered per
// browser; with no attribute the page uses the dark default. frontend/index.html applies a stored choice before the page
// draws, with the same key and names.
export const THEMES = ["dark-euroleague", "light-euroleague"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_KEY = "jmp-live-theme";
export const DEFAULT_THEME: Theme = "dark-euroleague";

/** A stored or attribute value as a theme: anything other than a theme name is the default. */
export const parseTheme = (value: string | null | undefined): Theme =>
  THEMES.find((t) => t === value) ?? DEFAULT_THEME;

export const otherTheme = (theme: Theme): Theme => (theme === "dark-euroleague" ? "light-euroleague" : "dark-euroleague");
