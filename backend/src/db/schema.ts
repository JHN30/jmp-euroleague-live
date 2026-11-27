import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, integer, json, pgSchema, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

// Everything this service stores lives in one schema of the main JMP database, never touching the main app's tables.
export const live = pgSchema("live");

// The normalized endpoint data of every game a --live run collects (build-plan 33), keyed by season and game. Rows are
// written by db/writer.ts from db/rows.ts; live viewers never read them. `team` is "home" or "away" (the box score's first
// and second team); `ord` is a row's position in the feed's list.
const key = { season: text("season").notNull(), game: integer("game").notNull() };
const updatedAt = { updatedAt: timestamp("updated_at", { withTimezone: true }).notNull() };

/** Statistics shared by a player's line and a team's totals. */
const stats = {
  minutes: text("minutes").notNull(),
  points: integer("points").notNull(),
  rebounds: integer("rebounds").notNull(),
  offRebounds: integer("off_rebounds").notNull(),
  defRebounds: integer("def_rebounds").notNull(),
  assists: integer("assists").notNull(),
  steals: integer("steals").notNull(),
  blocks: integer("blocks").notNull(),
  blocksAgainst: integer("blocks_against").notNull(),
  turnovers: integer("turnovers").notNull(),
  foulsCommitted: integer("fouls_committed").notNull(),
  foulsDrawn: integer("fouls_drawn").notNull(),
  pir: integer("pir").notNull(),
  plusMinus: integer("plus_minus"),
  two: text("two").notNull(),
  three: text("three").notNull(),
  ft: text("ft").notNull(),
};

/** One row per game: the Header (null until one arrives), the derived phase, and the play-by-play status. */
export const games = live.table(
  "games",
  {
    ...key,
    home: text("home"),
    away: text("away"),
    homeCode: text("home_code"),
    awayCode: text("away_code"),
    homeTvCode: text("home_tv_code"),
    awayTvCode: text("away_tv_code"),
    homeScore: integer("home_score"),
    awayScore: integer("away_score"),
    period: text("period"),
    clock: text("clock"),
    elapsed: text("elapsed"),
    live: boolean("live"),
    venue: text("venue"),
    round: text("round"),
    date: text("date"),
    competition: text("competition"),
    feedPhase: text("feed_phase"),
    hour: text("hour"),
    homeCoach: text("home_coach"),
    awayCoach: text("away_coach"),
    referees: text("referees").array(),
    attendance: integer("attendance"),
    homeFouls: integer("home_fouls"),
    awayFouls: integer("away_fouls"),
    homeTimeouts: integer("home_timeouts"),
    awayTimeouts: integer("away_timeouts"),
    phase: text("phase").notNull(),
    actualPeriod: integer("actual_period"),
    playByPlayEnded: boolean("play_by_play_ended"),
    // Restart recovery (build-plan 34): where the game is in collection, when polling opened, when the final was first
    // seen (its correction window ends FINAL_WINDOW_MS later), the schedule facts as GameState holds them (json, not
    // jsonb, so the field order comes back as written), and which endpoints hold data (an empty list is still data).
    collection: text("collection").notNull().default("scheduled"),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    finalSince: timestamp("final_since", { withTimezone: true }),
    schedule: json("schedule"),
    dataEndpoints: text("data_endpoints").array().notNull().default([]),
    ...updatedAt,
  },
  (t) => [primaryKey({ columns: [t.season, t.game] })],
);

/** BoxScore: points per team and quarter (feed keys such as Quarter1 and Extra1). */
export const quarterScores = live.table(
  "quarter_scores",
  { ...key, team: text("team").notNull(), quarter: text("quarter").notNull(), points: integer("points").notNull(), ...updatedAt },
  (t) => [primaryKey({ columns: [t.season, t.game, t.team, t.quarter] })],
);

/** BoxScore: each team's name and totals line. */
export const teamBoxLines = live.table(
  "team_box_lines",
  { ...key, team: text("team").notNull(), name: text("name").notNull(), ...stats, ...updatedAt },
  (t) => [primaryKey({ columns: [t.season, t.game, t.team] })],
);

/** BoxScore: each player's line, in roster order. */
export const playerBoxLines = live.table(
  "player_box_lines",
  {
    ...key,
    team: text("team").notNull(),
    playerId: text("player_id").notNull(),
    ord: integer("ord").notNull(),
    name: text("name").notNull(),
    number: text("number").notNull(),
    starter: boolean("starter").notNull(),
    playing: boolean("playing").notNull(),
    ...stats,
    ...updatedAt,
  },
  (t) => [primaryKey({ columns: [t.season, t.game, t.team, t.playerId] })],
);

/** PlaybyPlay: one row per play, `play_id` being `<period>:<number>`. */
export const plays = live.table(
  "plays",
  {
    ...key,
    playId: text("play_id").notNull(),
    ord: integer("ord").notNull(),
    period: text("period").notNull(),
    clock: text("clock").notNull(),
    teamCode: text("team_code").notNull(),
    player: text("player").notNull(),
    playerId: text("player_id").notNull(),
    description: text("description").notNull(),
    type: text("type").notNull(),
    homeScore: integer("home_score"),
    awayScore: integer("away_score"),
    ...updatedAt,
  },
  (t) => [primaryKey({ columns: [t.season, t.game, t.playId] })],
);

/** Points: one row per shot; coordinates are null when the feed has none. */
export const shots = live.table(
  "shots",
  {
    ...key,
    shotId: text("shot_id").notNull(),
    ord: integer("ord").notNull(),
    teamCode: text("team_code").notNull(),
    player: text("player").notNull(),
    action: text("action").notNull(),
    x: doublePrecision("x"),
    y: doublePrecision("y"),
    minute: integer("minute").notNull(),
    clock: text("clock").notNull(),
    points: integer("points").notNull(),
    fastBreak: boolean("fast_break").notNull().default(false),
    secondChance: boolean("second_chance").notNull().default(false),
    offTurnover: boolean("off_turnover").notNull().default(false),
    ...updatedAt,
  },
  (t) => [primaryKey({ columns: [t.season, t.game, t.shotId] })],
);

/** Evolution: the score at each listed minute. */
export const evolution = live.table(
  "evolution",
  { ...key, ord: integer("ord").notNull(), minute: integer("minute").notNull(), home: integer("home").notNull(), away: integer("away").notNull(), ...updatedAt },
  (t) => [primaryKey({ columns: [t.season, t.game, t.ord] })],
);

/** Comparison and ShootingGraphic: label, home, and away rows, told apart by `kind`. */
export const comparisons = live.table(
  "comparisons",
  {
    ...key,
    kind: text("kind").notNull(),
    ord: integer("ord").notNull(),
    label: text("label").notNull(),
    home: doublePrecision("home").notNull(),
    away: doublePrecision("away").notNull(),
    ...updatedAt,
  },
  (t) => [primaryKey({ columns: [t.season, t.game, t.kind, t.ord] })],
);

/**
 * The collector lease (build-plan 35): at most one row (id 1). Only the instance named in `holder` may poll and write;
 * `expires_at` (database time) is pushed 30 s ahead by each renewal, so a holder that died frees it on its own.
 */
export const collectorLease = live.table(
  "collector_lease",
  {
    id: integer("id").primaryKey(),
    holder: text("holder").notNull(),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [check("collector_lease_one_row", sql`${t.id} = 1`)],
);
