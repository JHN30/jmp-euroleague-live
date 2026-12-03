import { periodLabel, type Endpoint, type EndpointData, type Player, type Play } from "../../shared/model.ts";
type Obj = Record<string, unknown>;
const object = (x: unknown): Obj => {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw Error("Expected JSON object");
  return x as Obj;
};
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown) => (x == null ? "" : String(x).trim());
const num = (x: unknown) => {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
};
const nullable = (x: unknown) =>
  x === null || x === undefined || text(x) === "" ? null : Number.isFinite(Number(x)) ? Number(x) : null;
const requireArray = (x: unknown, key: string) => {
  if (!Array.isArray(x)) throw Error(`Missing or invalid ${key}`);
};
function player(value: unknown): Player {
  const p = object(value);
  const pair = (a: string, b: string) => `${num(p[a])}/${num(p[b])}`;
  return {
    id: text(p.Player_ID),
    name: text(p.Player) || "Team total",
    number: text(p.Dorsal),
    minutes: text(p.Minutes) || "—",
    starter: num(p.IsStarter) === 1,
    playing: num(p.IsPlaying) === 1,
    points: num(p.Points),
    rebounds: num(p.TotalRebounds),
    offRebounds: num(p.OffensiveRebounds),
    defRebounds: num(p.DefensiveRebounds),
    assists: num(p.Assistances),
    steals: num(p.Steals),
    blocks: num(p.BlocksFavour),
    blocksAgainst: num(p.BlocksAgainst),
    turnovers: num(p.Turnovers),
    foulsCommitted: num(p.FoulsCommited),
    foulsDrawn: num(p.FoulsReceived),
    pir: num(p.Valuation),
    plusMinus: nullable(p.Plusminus),
    two: pair("FieldGoalsMade2", "FieldGoalsAttempted2"),
    three: pair("FieldGoalsMade3", "FieldGoalsAttempted3"),
    ft: pair("FreeThrowsMade", "FreeThrowsAttempted"),
  };
}

const basketPoints: Record<string, number> = { "2FGM": 2, "3FGM": 3, FTM: 1 };

/**
 * The feed leaves the score empty on some baskets (four of RED's first in game 56, still empty at the final whistle).
 * Such a basket gets the previous score plus its points for its team; a reported score always wins, so any later
 * reported score corrects the count.
 */
function fillBasketScores(plays: Play[], codes: [string, string]) {
  let running: [number, number] = [0, 0];
  for (const p of plays) {
    if (p.score) running = p.score;
    else if (basketPoints[p.type] && p.team && codes.includes(p.team)) {
      const side = codes.indexOf(p.team);
      running = side ? [running[0], running[1] + basketPoints[p.type]] : [running[0] + basketPoints[p.type], running[1]];
      p.score = running;
    }
  }
}
export function normalize<E extends Endpoint>(endpoint: E, value: unknown, previous?: EndpointData[E]): EndpointData[E] {
  const d = object(value);
  let result: unknown;
  switch (endpoint) {
    case "header": {
      if (
        typeof d.Live !== "boolean" ||
        !text(d.TeamA) ||
        !text(d.TeamB) ||
        nullable(d.ScoreA) === null ||
        nullable(d.ScoreB) === null
      )
        throw Error("Incomplete Header");
      const q = text(d.Quarter);
      const elapsed = num(text(d.GameTime).split(":")[0]);
      const period =
        q === "OT"
          ? periodLabel(Math.max(5, 4 + Math.ceil(Math.max(1, elapsed - 40) / 5)))
          : /^\d+$/.test(q)
            ? periodLabel(Number(q))
            : q;
      result = {
        home: text(d.TeamA),
        away: text(d.TeamB),
        homeCode: text(d.CodeTeamA),
        awayCode: text(d.CodeTeamB),
        // This season's display codes (Fenerbahce FBT, club code ULK); the club code is the permanent identifier.
        tvCodes: [text(d.TVCodeA) || text(d.CodeTeamA), text(d.TVCodeB) || text(d.CodeTeamB)],
        score: [num(d.ScoreA), num(d.ScoreB)],
        period,
        clock: text(d.RemainingPartialTime),
        elapsed: text(d.GameTime),
        live: d.Live,
        venue: text(d.Stadium),
        round: text(d.Round),
        date: text(d.Date),
        competition: text(d.Competition),
        phase: text(d.Phase),
        hour: text(d.Hour),
        coaches: [text(d.CoachA), text(d.CoachB)],
        referees: [d.Referee1, d.Referee2, d.Referee3].map(text).filter(Boolean),
        // The feed's Capacity is the attendance, 0 until it is announced (around halftime); it never reports capacity.
        attendance: num(d.Capacity) || null,
        fouls: [nullable(d.FoultsA), nullable(d.FoultsB)],
        timeouts: [num(d.TimeoutsA), num(d.TimeoutsB)],
      };
      break;
    }
    case "boxscore": {
      requireArray(d.Stats, "Stats");
      if (list(d.Stats).length !== 2) throw Error("Expected two box score teams");
      result = list(d.Stats).map((v, i) => {
        const t = object(v);
        requireArray(t.PlayersStats, "PlayersStats");
        const q = object(list(d.ByQuarter)[i] ?? {});
        return {
          name: text(t.Team),
          players: list(t.PlayersStats).map(player),
          totals: player(t.totr),
          quarters: Object.fromEntries(
            Object.entries(q)
              .filter(([k]) => /^(Quarter|Extra)\d+$/.test(k))
              .map(([k, v]) => [k, num(v)]),
          ),
        };
      });
      break;
    }
    case "playbyplay": {
      const actualPeriod = nullable(d.ActualQuarter);
      if (typeof d.Live !== "boolean" || actualPeriod === null || !Number.isInteger(actualPeriod) || actualPeriod < 0)
        throw Error("Incomplete PlaybyPlay");
      const previousPlays = (previous as EndpointData["playbyplay"] | undefined)?.plays ?? [];
      const previousPeriods = new Set(previousPlays.map((p) => p.period.startsWith("OT") ? "OT1" : p.period));
      const plays: Play[] = [];
      for (const [key, base] of [
        ["FirstQuarter", 1],
        ["SecondQuarter", 2],
        ["ThirdQuarter", 3],
        ["ForthQuarter", 4],
        ["ExtraTime", 5],
      ] as const) {
        if (d[key] != null || base === Math.min(actualPeriod, 5) || previousPeriods.has(periodLabel(base))) requireArray(d[key], key);
        for (const v of list(d[key])) {
          const p = object(v);
          const minute = num(p.MINUTE);
          // An overtime's closing EP/EG carries the next minute (46 for OT1), so it counts from the minute before.
          const closing = text(p.PLAYTYPE) === "EP" || text(p.PLAYTYPE) === "EG";
          const period = base === 5 ? 5 + Math.floor(Math.max(0, minute - (closing ? 42 : 41)) / 5) : base;
          plays.push({
            id: `${period}:${text(p.NUMBEROFPLAY)}`,
            order: num(p.NUMBEROFPLAY),
            period: periodLabel(period),
            clock: text(p.MARKERTIME),
            team: text(p.CODETEAM),
            player: text(p.PLAYER),
            playerId: text(p.PLAYER_ID),
            description: text(p.PLAYINFO) || text(p.COMMENT),
            type: text(p.PLAYTYPE),
            score:
              nullable(p.POINTS_A) !== null && nullable(p.POINTS_B) !== null ? [num(p.POINTS_A), num(p.POINTS_B)] : null,
          });
        }
      }
      // Replace complete timelines, including upstream corrections/removals; never append blindly.
      const unique = [...new Map(plays.map((p) => [p.id, p])).values()].sort((a, b) => a.order - b.order);
      fillBasketScores(unique, [text(d.CodeTeamA), text(d.CodeTeamB)]);
      result = { plays: unique, actualPeriod, ended: unique.some((p) => p.type === "EG") };
      break;
    }
    case "points":
      requireArray(d.Rows, "Rows");
      result = list(d.Rows).map((v) => {
        const p = object(v);
        return {
          id: text(p.NUM_ANOT),
          team: text(p.TEAM),
          player: text(p.PLAYER),
          action: text(p.ID_ACTION),
          x: nullable(p.COORD_X),
          y: nullable(p.COORD_Y),
          minute: num(p.MINUTE),
          clock: text(p.CONSOLE),
          points: num(p.POINTS),
          // Play context flags, "1" when set.
          fastBreak: text(p.FASTBREAK) === "1",
          secondChance: text(p.SECOND_CHANCE) === "1",
          offTurnover: text(p.POINTS_OFF_TURNOVER) === "1",
        };
      });
      break;
    case "evolution": {
      if (!("PointsList" in d) || !("MinutesList" in d)) throw Error("Incomplete Evolution");
      if (d.PointsList !== null) requireArray(d.PointsList, "PointsList");
      if (d.MinutesList !== null) requireArray(d.MinutesList, "MinutesList");
      const points = list(d.PointsList);
      result = { minutes: list(d.MinutesList).map(num), home: list(points[0]).map(num), away: list(points[1]).map(num) };
      break;
    }
    case "comparison": {
      if (!("maxLeadA" in d)) throw Error("Incomplete Comparison");
      const sum = (a: string, b: string) => num(d[a]) + num(d[b]);
      result = [
        { label: "Largest lead", home: num(d.maxLeadA), away: num(d.maxLeadB) },
        { label: "Bench points", home: num(d.PointsBenchA), away: num(d.PointsBenchB) },
        { label: "Offensive rebounds", home: num(d.OffensiveReboundsA), away: num(d.OffensiveReboundsB) },
        { label: "Assists", home: sum("AssistsStartersA", "AssistsBenchA"), away: sum("AssistsStartersB", "AssistsBenchB") },
      ];
      break;
    }
    case "shootinggraphic": {
      if (!("FastbreakPointsA" in d)) throw Error("Incomplete ShootingGraphic");
      result = [
        ["Fast-break points", "FastbreakPoints"],
        ["Points off turnovers", "TurnoversPoints"],
        ["Second-chance points", "SecondChancePoints"],
      ].map(([label, k]) => ({ label, home: num(d[k + "A"]), away: num(d[k + "B"]) }));
      break;
    }
  }
  return result as EndpointData[E];
}
