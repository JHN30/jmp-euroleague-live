/**
 * The open game in the page address: `?game=E2026-54` for the game key `E2026:54`. No parameter means the games list.
 * Other parameters and the hash are kept.
 */

/** The `game` parameter for a game key: "E2026:54" → "E2026-54". */
export const gameParam = (key: string) => key.replace(":", "-");

/**
 * The game key a `game` parameter names, split on its last hyphen: "E2026-54" → "E2026:54". Null for a missing or
 * malformed value (the season letters and digits only, the game a number).
 */
export function keyFromParam(value: string | null): string | null {
  if (!value) return null;
  const at = value.lastIndexOf("-");
  const season = value.slice(0, at),
    game = value.slice(at + 1);
  if (at <= 0 || !/^[A-Za-z0-9]+$/.test(season) || !/^\d+$/.test(game)) return null;
  return `${season}:${game}`;
}

/**
 * The game `href` names, and whether its `game` parameter is present but names none (empty or malformed). The name is
 * matched as the browser decodes it, so `?%67ame=` counts too.
 */
export function gameInAddress(href: string): { key: string | null; malformed: boolean } {
  const params = new URL(href).searchParams;
  const key = keyFromParam(params.get("game"));
  return { key, malformed: params.has("game") && !key };
}

// A query entry's name as URLSearchParams decodes it (the leading "&" stops a "?" being stripped).
const nameOf = (part: string) => new URLSearchParams(`&${part}`).keys().next().value;

/** The address (path, query, and hash) of `href` with `key` as the open game, or with no game for an empty key. */
export function addressFor(href: string, key: string): string {
  // Other parameters stay exactly as written (URLSearchParams would turn "?debug" into "?debug="); every spelling of
  // the game parameter goes.
  const url = new URL(href);
  const kept = url.search
    .slice(1)
    .split("&")
    .filter((part) => part && nameOf(part) !== "game");
  if (key) kept.push(`game=${gameParam(key)}`);
  return url.pathname + (kept.length ? `?${kept.join("&")}` : "") + url.hash;
}

/**
 * What the page shows for a game list: the `wanted` game while the list holds it (empty `wanted`: the list), or the
 * list with the not-available note when the address was `malformed` or names a game the list does not hold.
 */
export function resolveGame(list: { key: string }[], wanted: string, malformed: boolean): { key: string; unavailable: boolean } {
  if (malformed || (wanted && !list.some((g) => g.key === wanted))) return { key: "", unavailable: true };
  return { key: wanted, unavailable: false };
}
