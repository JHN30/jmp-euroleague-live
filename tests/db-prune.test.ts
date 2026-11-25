import { test } from "node:test";
import assert from "node:assert/strict";
import { KEEP_MS, expiredGames, type AgedRow } from "../backend/src/db/prune.ts";

const now = Date.parse("2026-11-25T06:00:00Z");
const at = (offsetMs: number) => new Date(now + offsetMs).toISOString();
const row = (game: number, start: string | null, extra: Partial<AgedRow> = {}): AgedRow => ({
  season: "E2026",
  game,
  collection: "finished",
  schedule: start === null ? null : { start, opensAt: start },
  updated_at: new Date(now),
  ...extra,
});
const codes = (rows: AgedRow[], held: string[] = []) => expiredGames(rows, now, new Set(held)).map((g) => `${g.season}:${g.game}`);

test("a game goes 7 days after its scheduled start, not a moment before", () => {
  assert.deepEqual(codes([row(1, at(-KEEP_MS + 1000)), row(2, at(-KEEP_MS)), row(3, at(-KEEP_MS - 60_000))]), ["E2026:2", "E2026:3"]);
});

test("without a readable schedule the last write decides, so no game is kept forever", () => {
  const old = new Date(now - KEEP_MS - 1);
  assert.deepEqual(
    codes([
      row(1, null, { updated_at: old }),
      row(2, null),
      row(3, "not a date", { updated_at: old.toISOString() }),
      row(4, null, { schedule: { opensAt: "x" }, updated_at: old }),
    ]),
    ["E2026:1", "E2026:3", "E2026:4"],
  );
});

test("a collecting game and a game held in memory are kept however old; other seasons are included", () => {
  const old = at(-KEEP_MS * 3);
  assert.deepEqual(
    codes([row(1, old, { collection: "collecting" }), row(2, old), row(3, old, { collection: "expired" }), row(9, old, { season: "E2025" })], ["E2026:2"]),
    ["E2026:3", "E2025:9"],
  );
});
