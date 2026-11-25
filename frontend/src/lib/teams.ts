import { titleCase } from "./events.ts";
import type { GameSchedule, Header } from "../../../shared/model.ts";

type Codes = Pick<Header, "homeCode" | "awayCode" | "tvCodes"> | undefined;

/**
 * The TV code to show for a club code: this season's display code (Fenerbahce FBT for club code ULK). Club codes stay the
 * permanent identifiers that plays and shots carry, so matching uses them; only the text shown changes. Any code that is
 * neither team's comes back unchanged.
 */
export function tvCode(header: Codes, club: string) {
  if (!header || !club) return club;
  if (club === header.homeCode) return header.tvCodes?.[0] || club;
  if (club === header.awayCode) return header.tvCodes?.[1] || club;
  return club;
}

/** Both teams' TV codes for labels, "Home" and "Away" while there is no Header. */
export const sideCodes = (header: Codes): [string, string] => [
  header?.tvCodes?.[0] || header?.homeCode || "Home",
  header?.tvCodes?.[1] || header?.awayCode || "Away",
];

const CLUB_INITIALS = new Set(["FC", "AS", "BC", "KK", "EA7", "LDLC", "ASVEL"]);

/**
 * A team name in title case for tight spaces: Header's capitals (`"FC BAYERN MUNICH"`) become `"FC Bayern Munich"`,
 * keeping club initials. A name that already has lower case (the season schedule's) is returned as it is.
 */
export function teamName(name: string) {
  if (/\p{Ll}/u.test(name)) return name;
  return name
    .split(" ")
    .map((word) => (CLUB_INITIALS.has(word) ? word : titleCase(word)))
    .join(" ");
}

/**
 * A side's crest image URL (0 home, 1 away) from the schedule, only when it is an absolute https URL, else null. The page
 * re-checks because restored games come from the database, not from the schedule reader that already filters.
 */
export function crestUrl(schedule: GameSchedule | undefined, side: 0 | 1): string | null {
  const url = schedule?.crests?.[side];
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * A side's short name from the clubs list (0 home, 1 away), or null without one: playback, a failed clubs read, or a
 * game stored before short names existed. Re-checked because restored games come from the database.
 */
export function shortName(schedule: GameSchedule | undefined, side: 0 | 1): string | null {
  const name = schedule?.shortNames?.[side];
  return typeof name === "string" && name.trim() ? name.trim() : null;
}
