/** The detail views a dashboard panel can open, with their page titles. The names are the URL form. */
export const detailViews = {
  "game-summary": "Game summary",
  "score-evolution": "Score evolution",
  players: "Players",
  plays: "Plays",
  shooting: "Shooting",
} as const;
export type DetailView = keyof typeof detailViews;

const PREFIX = "#/dashboard/";
const isView = (name: string): name is DetailView => Object.hasOwn(detailViews, name);

/** The view a URL hash names, or null for anything else (no hash, another form, extra path parts, other casing). */
export function detailFromHash(hash: string): DetailView | null {
  if (!hash.startsWith(PREFIX)) return null;
  const name = hash.slice(PREFIX.length);
  return isView(name) ? name : null;
}

export const hashFor = (view: DetailView) => `${PREFIX}${view}`;
