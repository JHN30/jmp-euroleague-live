import { endpoints, type CollectionState, type GameSchedule, type GameState, type Player } from "../../../shared/model.ts";

// A game's state as table rows (build-plan 33), and what changed between two sets of rows. Pure: no database. Columns use
// the database names (db/schema.ts declares the same tables; a test keeps the two in step). `updated_at` is not part of a
// row: the writer sets it.
export const TABLES = [
  "games",
  "quarter_scores",
  "team_box_lines",
  "player_box_lines",
  "plays",
  "shots",
  "evolution",
  "comparisons",
] as const;
export type TableName = (typeof TABLES)[number];
export type Row = Record<string, string | number | boolean | string[] | GameSchedule | null>;
/** Per table, each row by its primary key (the key columns' values as a JSON array). */
export type GameRows = Record<TableName, Map<string, Row>>;
export type TableChange = { upsert: Row[]; remove: Row[] };

/** Each table's primary key columns; every table starts with season and game. */
export const PRIMARY_KEYS: Record<TableName, string[]> = {
  games: ["season", "game"],
  quarter_scores: ["season", "game", "team", "quarter"],
  team_box_lines: ["season", "game", "team"],
  player_box_lines: ["season", "game", "team", "player_id"],
  plays: ["season", "game", "play_id"],
  shots: ["season", "game", "shot_id"],
  evolution: ["season", "game", "ord"],
  comparisons: ["season", "game", "kind", "ord"],
};

/**
 * Where a game is in collection, as the poller holds it (build-plan 34): its state, when polling opened, and when its
 * final was first seen (epoch ms, null when not yet). Stored on the game's row so a restart can resume it.
 */
export type Lifecycle = { collection: CollectionState; openedAt: number | null; finalSince: number | null };
/** A game no poller has opened: what the column defaults say. */
export const NO_LIFECYCLE: Lifecycle = { collection: "scheduled", openedAt: null, finalSince: null };

const TEAMS = ["home", "away"] as const;
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

const stats = (p: Player): Row => ({
  minutes: p.minutes,
  points: p.points,
  rebounds: p.rebounds,
  off_rebounds: p.offRebounds,
  def_rebounds: p.defRebounds,
  assists: p.assists,
  steals: p.steals,
  blocks: p.blocks,
  blocks_against: p.blocksAgainst,
  turnovers: p.turnovers,
  fouls_committed: p.foulsCommitted,
  fouls_drawn: p.foulsDrawn,
  pir: p.pir,
  plus_minus: p.plusMinus,
  two: p.two,
  three: p.three,
  ft: p.ft,
});

const keyOf = (table: TableName, row: Row) => JSON.stringify(PRIMARY_KEYS[table].map((c) => row[c]));

/**
 * The rows of a game's current state and lifecycle; an endpoint without data yet has none (the games row always exists
 * and lists the endpoints that have data).
 */
export function rowsOf(state: GameState, lifecycle: Lifecycle = NO_LIFECYCLE): GameRows {
  const id = { season: state.season, game: Number(state.game) };
  const rows = Object.fromEntries(TABLES.map((t) => [t, new Map<string, Row>()])) as GameRows;
  const add = (table: TableName, row: Row) => rows[table].set(keyOf(table, row), row);
  const { header: h, boxscore, playbyplay, points, evolution, comparison, shootinggraphic } = state.data;

  add("games", {
    ...id,
    home: h?.home ?? null,
    away: h?.away ?? null,
    home_code: h?.homeCode ?? null,
    away_code: h?.awayCode ?? null,
    home_tv_code: h?.tvCodes[0] ?? null,
    away_tv_code: h?.tvCodes[1] ?? null,
    home_score: h?.score[0] ?? null,
    away_score: h?.score[1] ?? null,
    period: h?.period ?? null,
    clock: h?.clock ?? null,
    elapsed: h?.elapsed ?? null,
    live: h?.live ?? null,
    venue: h?.venue ?? null,
    round: h?.round ?? null,
    date: h?.date ?? null,
    competition: h?.competition ?? null,
    feed_phase: h?.phase ?? null,
    hour: h?.hour ?? null,
    home_coach: h?.coaches[0] ?? null,
    away_coach: h?.coaches[1] ?? null,
    referees: h ? [...h.referees] : null,
    attendance: h?.attendance ?? null,
    home_fouls: h ? h.fouls[0] : null,
    away_fouls: h ? h.fouls[1] : null,
    home_timeouts: h?.timeouts[0] ?? null,
    away_timeouts: h?.timeouts[1] ?? null,
    phase: state.phase,
    actual_period: playbyplay?.actualPeriod ?? null,
    play_by_play_ended: playbyplay?.ended ?? null,
    collection: lifecycle.collection,
    opened_at: iso(lifecycle.openedAt),
    final_since: iso(lifecycle.finalSince),
    schedule: state.schedule ?? null,
    data_endpoints: endpoints.filter((e) => state.data[e] !== undefined),
  });

  boxscore?.forEach((box, i) => {
    const team = TEAMS[i];
    if (!team) return;
    for (const [quarter, points] of Object.entries(box.quarters)) add("quarter_scores", { ...id, team, quarter, points });
    add("team_box_lines", { ...id, team, name: box.name, ...stats(box.totals) });
    box.players.forEach((p, ord) =>
      add("player_box_lines", {
        ...id,
        team,
        player_id: p.id,
        ord,
        name: p.name,
        number: p.number,
        starter: p.starter,
        playing: p.playing,
        ...stats(p),
      }),
    );
  });

  for (const p of playbyplay?.plays ?? [])
    add("plays", {
      ...id,
      play_id: p.id,
      ord: p.order,
      period: p.period,
      clock: p.clock,
      team_code: p.team,
      player: p.player,
      player_id: p.playerId,
      description: p.description,
      type: p.type,
      home_score: p.score?.[0] ?? null,
      away_score: p.score?.[1] ?? null,
    });

  points?.forEach((s, ord) =>
    add("shots", {
      ...id,
      shot_id: s.id,
      ord,
      team_code: s.team,
      player: s.player,
      action: s.action,
      x: s.x,
      y: s.y,
      minute: s.minute,
      clock: s.clock,
      points: s.points,
      fast_break: !!s.fastBreak,
      second_chance: !!s.secondChance,
      off_turnover: !!s.offTurnover,
    }),
  );

  evolution?.minutes.forEach((minute, ord) =>
    add("evolution", { ...id, ord, minute, home: evolution.home[ord] ?? 0, away: evolution.away[ord] ?? 0 }),
  );

  for (const [kind, list] of [
    ["comparison", comparison],
    ["shootinggraphic", shootinggraphic],
  ] as const)
    list?.forEach((c, ord) => add("comparisons", { ...id, kind, ord, label: c.label, home: c.home, away: c.away }));

  return rows;
}

/** What to write to go from `previous` (the last committed rows) to `next`: new or changed rows, and rows that are gone. */
export function diffRows(previous: GameRows, next: GameRows): Record<TableName, TableChange> {
  const out = {} as Record<TableName, TableChange>;
  for (const table of TABLES) {
    const before = previous[table],
      after = next[table];
    const upsert: Row[] = [];
    const remove: Row[] = [];
    for (const [key, row] of after) {
      const old = before.get(key);
      if (!old || JSON.stringify(old) !== JSON.stringify(row)) upsert.push(row);
    }
    for (const [key, row] of before) if (!after.has(key)) remove.push(row);
    out[table] = { upsert, remove };
  }
  return out;
}

/** Whether a diff writes nothing. */
export const isEmpty = (diff: Record<TableName, TableChange>) =>
  TABLES.every((t) => diff[t].upsert.length === 0 && diff[t].remove.length === 0);
