import { endpoints, type CollectionState, type Endpoint, type EndpointData, type GameSchedule, type GameState, type Header, type Player } from "../../../shared/model.ts";
import type pg from "pg";
import { GameStore } from "../state.ts";
import { listingWindow } from "../fixtures.ts";
import { TABLES, type Lifecycle, type TableName } from "./rows.ts";

// A game read back from its `live` rows (build-plan 34): the inverse of rowsOf. Pure: no database. Rows come in as pg
// returns them (column names as keys; timestamps as Date, json parsed); fields are rebuilt in the adapters' order, so the
// result is JSON-equal to the data the writer stored.

/** One stored row as read: column name to value. */
export type StoredRow = Record<string, unknown>;
/** A game's stored rows per table (the games table holds its one row). */
export type StoredRows = Record<TableName, StoredRow[]>;

const COLLECTIONS: readonly CollectionState[] = ["scheduled", "collecting", "excluded", "finished", "expired"];
const PHASES: readonly GameState["phase"][] = ["waiting", "pregame", "in-progress", "finalizing", "final"];

const ms = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
  if (Number.isNaN(t)) throw Error("bad timestamp");
  return t;
};
const byOrd = (a: StoredRow, b: StoredRow) => (a.ord as number) - (b.ord as number);
/** Quarter keys in feed order: Quarter1 to Quarter4, then Extra1 and on. */
const quarterRank = (q: string) => (q.startsWith("Extra") ? 100 : 0) + Number(q.replace(/^\D+/, ""));

/** Throws unless the stored schedule has the GameSchedule shape this service writes. */
function schedule(v: unknown): GameSchedule | undefined {
  if (v === null || v === undefined) return undefined;
  const s = v as GameSchedule;
  if (typeof s !== "object" || typeof s.start !== "string" || typeof s.opensAt !== "string" || Number.isNaN(Date.parse(s.start)) || Number.isNaN(Date.parse(s.opensAt)))
    throw Error("bad schedule");
  return s;
}

/** What the games row says about a game: its lifecycle, phase, schedule, and the endpoints that hold data. */
export type StoredGame = {
  season: string;
  game: string;
  lifecycle: Lifecycle;
  phase: GameState["phase"];
  schedule: GameSchedule | undefined;
  endpoints: Endpoint[];
  updatedAt: string;
  header: Header | undefined;
};

/** Reads a games row; throws when it holds a value this service never writes (the game is then not restorable). */
export function storedGame(row: StoredRow): StoredGame {
  const collection = row.collection as CollectionState;
  if (!COLLECTIONS.includes(collection)) throw Error(`unknown collection state ${JSON.stringify(row.collection)}`);
  const phase = row.phase as GameState["phase"];
  if (!PHASES.includes(phase)) throw Error(`unknown phase ${JSON.stringify(row.phase)}`);
  const list = row.data_endpoints as string[];
  if (!Array.isArray(list) || list.some((e) => !endpoints.includes(e as Endpoint))) throw Error("bad data_endpoints");
  const updatedAt = ms(row.updated_at);
  if (updatedAt === null) throw Error("no updated_at");
  return {
    season: row.season as string,
    game: String(row.game),
    lifecycle: { collection, openedAt: ms(row.opened_at), finalSince: ms(row.final_since) },
    phase,
    schedule: schedule(row.schedule),
    endpoints: endpoints.filter((e) => list.includes(e)),
    updatedAt: new Date(updatedAt).toISOString(),
    header: list.includes("header") ? header(row) : undefined,
  };
}

function header(g: StoredRow): Header {
  return {
    home: g.home as string,
    away: g.away as string,
    homeCode: g.home_code as string,
    awayCode: g.away_code as string,
    tvCodes: [g.home_tv_code as string, g.away_tv_code as string],
    score: [g.home_score as number, g.away_score as number],
    period: g.period as string,
    clock: g.clock as string,
    elapsed: g.elapsed as string,
    live: g.live as boolean,
    venue: g.venue as string,
    round: g.round as string,
    date: g.date as string,
    competition: g.competition as string,
    phase: g.feed_phase as string,
    hour: g.hour as string,
    coaches: [g.home_coach as string, g.away_coach as string],
    referees: g.referees as string[],
    attendance: g.attendance as number | null,
    fouls: [g.home_fouls as number | null, g.away_fouls as number | null],
    timeouts: [g.home_timeouts as number, g.away_timeouts as number],
  };
}

/** A box line's statistics, in the adapter's field order after the identity fields. */
const line = (r: StoredRow, identity: Pick<Player, "id" | "name" | "number">, starter: boolean, playing: boolean): Player => ({
  ...identity,
  minutes: r.minutes as string,
  starter,
  playing,
  points: r.points as number,
  rebounds: r.rebounds as number,
  offRebounds: r.off_rebounds as number,
  defRebounds: r.def_rebounds as number,
  assists: r.assists as number,
  steals: r.steals as number,
  blocks: r.blocks as number,
  blocksAgainst: r.blocks_against as number,
  turnovers: r.turnovers as number,
  foulsCommitted: r.fouls_committed as number,
  foulsDrawn: r.fouls_drawn as number,
  pir: r.pir as number,
  plusMinus: r.plus_minus as number | null,
  two: r.two as string,
  three: r.three as string,
  ft: r.ft as string,
});

/** A game's endpoint data from its rows; only the endpoints its games row lists are present. */
export function dataFromRows(rows: StoredRows): Partial<EndpointData> {
  const game = rows.games[0];
  if (!game) throw Error("no games row");
  const stored = storedGame(game);
  const has = new Set(stored.endpoints);
  const data: Partial<EndpointData> = {};
  for (const endpoint of stored.endpoints) {
    switch (endpoint) {
      case "header":
        data.header = stored.header;
        break;
      case "boxscore":
        data.boxscore = (["home", "away"] as const)
          .map((team) => rows.team_box_lines.find((r) => r.team === team))
          .filter((t): t is StoredRow => !!t)
          .map((t) => ({
            name: t.name as string,
            players: rows.player_box_lines
              .filter((p) => p.team === t.team)
              .sort(byOrd)
              .map((p) => line(p, { id: p.player_id as string, name: p.name as string, number: p.number as string }, p.starter as boolean, p.playing as boolean)),
            // A team's totals line has no player identity: the adapter gives it these values.
            totals: line(t, { id: "", name: "Team total", number: "" }, false, false),
            quarters: Object.fromEntries(
              rows.quarter_scores
                .filter((q) => q.team === t.team)
                .sort((a, b) => quarterRank(a.quarter as string) - quarterRank(b.quarter as string))
                .map((q) => [q.quarter as string, q.points as number]),
            ),
          }));
        break;
      case "playbyplay":
        data.playbyplay = {
          plays: [...rows.plays].sort(byOrd).map((p) => ({
            id: p.play_id as string,
            order: p.ord as number,
            period: p.period as string,
            clock: p.clock as string,
            team: p.team_code as string,
            player: p.player as string,
            playerId: p.player_id as string,
            description: p.description as string,
            type: p.type as string,
            score: p.home_score === null || p.away_score === null ? null : [p.home_score as number, p.away_score as number],
          })),
          actualPeriod: game.actual_period as number,
          ended: game.play_by_play_ended as boolean,
        };
        break;
      case "points":
        data.points = [...rows.shots].sort(byOrd).map((s) => ({
          id: s.shot_id as string,
          team: s.team_code as string,
          player: s.player as string,
          action: s.action as string,
          x: s.x as number | null,
          y: s.y as number | null,
          minute: s.minute as number,
          clock: s.clock as string,
          points: s.points as number,
          fastBreak: s.fast_break as boolean,
          secondChance: s.second_chance as boolean,
          offTurnover: s.off_turnover as boolean,
        }));
        break;
      case "evolution": {
        const list = [...rows.evolution].sort(byOrd);
        data.evolution = { minutes: list.map((r) => r.minute as number), home: list.map((r) => r.home as number), away: list.map((r) => r.away as number) };
        break;
      }
      case "comparison":
      case "shootinggraphic":
        data[endpoint] = rows.comparisons
          .filter((r) => r.kind === endpoint)
          .sort(byOrd)
          .map((r) => ({ label: r.label as string, home: r.home as number, away: r.away as number }));
        break;
    }
  }
  if (has.has("playbyplay") && (game.actual_period === null || game.play_by_play_ended === null)) throw Error("play-by-play without its status");
  return data;
}

/**
 * Which stored games a run restores. `--auto` (codes null): a collecting game wherever its start is, and a finished or
 * expired one whose start is inside today's listing window, so it stays listed as long as it would have without the
 * restart. A manual run: its --games codes that were collecting, finished, or expired. Everything else starts fresh.
 */
export function restorable(games: StoredGame[], codes: string[] | null, now: number): StoredGame[] {
  return games.filter(({ game, lifecycle: { collection }, schedule }) => {
    if (collection !== "collecting" && collection !== "finished" && collection !== "expired") return false;
    if (codes) return codes.includes(game);
    if (collection === "collecting") return true;
    const start = schedule ? Date.parse(schedule.start) : NaN;
    const { from, to } = listingWindow(now);
    return start >= from && start < to;
  });
}

/** A live store holding a restored game: its data (or, until its rows are read, its header only) and its games row. */
export function restoredStore(stored: StoredGame, data: Partial<EndpointData> | null): GameStore {
  const store = new GameStore(stored.season, stored.game, "live");
  store.state.data = data ?? (stored.header ? { header: stored.header } : {});
  store.state.phase = stored.phase;
  if (stored.schedule) store.state.schedule = stored.schedule;
  store.state.revision = 1;
  store.state.sourceTime = stored.updatedAt;
  return store;
}

/** The part of a pg pool the reads use. */
export type ReadPool = Pick<pg.Pool, "connect">;

/**
 * Reads in one read-only transaction, so every table is seen at the same moment even if another instance is writing.
 * Identifiers come from TABLES; values are parameters.
 */
async function readOnly<T>(pool: ReadPool, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let failure: Error | undefined;
  const onError = (e: Error) => (failure ??= e);
  client.on("error", onError);
  try {
    await client.query("begin isolation level repeatable read read only");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (e) {
    failure ??= e instanceof Error ? e : Error(String(e));
    throw e;
  } finally {
    client.off("error", onError);
    client.release(failure);
  }
}

/** The games rows of a season that could be restored (collecting, finished, or expired), only `codes` when given. */
export function readStoredGames(pool: ReadPool, season: string, codes: string[] | null): Promise<StoredRow[]> {
  return readOnly(pool, async (client) => {
    const filter = codes ? ` and "game" = any($2::int[])` : "";
    const values: unknown[] = codes ? [season, codes.map(Number)] : [season];
    return (await client.query(`select * from "live"."games" where "season" = $1 and "collection" in ('collecting', 'finished', 'expired')${filter}`, values)).rows;
  });
}

/** Every table's rows of the given games, per game code. */
export function readGameRows(pool: ReadPool, season: string, games: string[]): Promise<Map<string, StoredRows>> {
  return readOnly(pool, async (client) => {
    const out = new Map(games.map((g) => [g, Object.fromEntries(TABLES.map((t) => [t, [] as StoredRow[]])) as StoredRows]));
    for (const table of TABLES) {
      const { rows } = await client.query(`select * from "live"."${table}" where "season" = $1 and "game" = any($2::int[])`, [season, games.map(Number)]);
      for (const row of rows) out.get(String(row.game))?.[table].push(row);
    }
    return out;
  });
}
