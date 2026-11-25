import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchClubs, fetchSchedule } from "../backend/src/schedule.ts";

const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

test("a valid schedule maps game codes to UTC start times and asks the v2 games endpoint", async () => {
  let url = "";
  const result = await fetchSchedule("E2026", async (input) => {
    url = String(input);
    return new Response(
      JSON.stringify({ data: [{ gameCode: 54, utcDate: "2026-10-15T17:45:00Z", venue: "x" }], total: 1 }),
    );
  });
  assert.equal(url, "https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/games");
  assert.ok(result.ok);
  assert.deepEqual([...result.starts], [[54, Date.parse("2026-10-15T17:45:00Z")]]);
  assert.ok(result.bytes > 0);
});

test("team codes come from local.club.code and road.club.code, and only when both are present", async () => {
  const result = await fetchSchedule(
    "E2026",
    json({
      data: [
        { gameCode: 62, utcDate: "2026-10-22T18:05:00Z", local: { club: { code: "TEL " } }, road: { club: { code: "MAD" } } },
        { gameCode: 63, utcDate: "2026-10-22T18:30:00Z", local: { club: { code: "MIL" } } },
        { gameCode: 64, utcDate: "2026-10-22T17:30:00Z" },
        { gameCode: 65, local: { club: { code: "MUN" } }, road: { club: { code: "DUB" } } },
      ],
    }),
  );
  assert.ok(result.ok);
  assert.deepEqual([...result.starts.keys()], [62, 63, 64], "a missing code keeps the start; a missing start skips the game");
  assert.deepEqual([...result.teams], [[62, ["TEL", "MAD"]]]);
});

test("venue capacity is kept only when it is a positive number", async () => {
  const result = await fetchSchedule(
    "E2026",
    json({
      data: [
        { gameCode: 61, utcDate: "2026-10-21T16:00:00Z", venue: { name: "ARENA 8888 SOFIA", capacity: 12373 } },
        { gameCode: 62, utcDate: "2026-10-22T18:05:00Z", venue: { capacity: 0 } },
        { gameCode: 63, utcDate: "2026-10-22T18:30:00Z", venue: { capacity: "10000" } },
        { gameCode: 64, utcDate: "2026-10-22T17:30:00Z" },
      ],
    }),
  );
  assert.ok(result.ok);
  assert.deepEqual([...result.capacities], [[61, 12373]]);
});

test("team names, round, and venue name are kept for the pre-game page, each only when usable", async () => {
  const club = (code: string, name?: string) => ({ club: { code, ...(name === undefined ? {} : { name }) } });
  const result = await fetchSchedule(
    "E2026",
    json({
      data: [
        {
          gameCode: 81,
          utcDate: "2026-10-29T19:00:00Z",
          round: 9,
          local: club("RED", "Crvena Zvezda Meridianbet Belgrade "),
          road: club("MUN", "FC Bayern Munich"),
          venue: { name: "BELGRADE ARENA", capacity: 21000 },
        },
        { gameCode: 82, utcDate: "2026-10-29T19:30:00Z", round: "9", local: club("PAN", "Panathinaikos"), road: club("OLY") },
        { gameCode: 83, utcDate: "2026-10-29T20:00:00Z", round: 0, venue: { name: " " } },
      ],
    }),
  );
  assert.ok(result.ok);
  assert.deepEqual(result.facts.get(81), {
    names: ["Crvena Zvezda Meridianbet Belgrade", "FC Bayern Munich"],
    round: 9,
    venue: "BELGRADE ARENA",
  });
  assert.equal(result.facts.has(82), false, "a single name and a text round are not kept");
  assert.equal(result.facts.has(83), false, "round 0 and a blank venue are not kept");
});

test("entries without an integer game code or a parsable start are skipped", async () => {
  const result = await fetchSchedule(
    "E2026",
    json({
      data: [
        { gameCode: 1, utcDate: "2026-10-01T18:00:00Z" },
        { gameCode: "2", utcDate: "2026-10-01T18:00:00Z" },
        { gameCode: 3, utcDate: "not a date" },
        { gameCode: 4 },
        { utcDate: "2026-10-01T18:00:00Z" },
        null,
      ],
    }),
  );
  assert.ok(result.ok);
  assert.deepEqual([...result.starts.keys()], [1]);
});

test("HTTP failures report their status, including 403 and 429", async () => {
  for (const status of [503, 403, 429]) {
    const result = await fetchSchedule("E2026", json({}, status));
    assert.ok(!result.ok);
    assert.equal(result.httpStatus, status);
    assert.equal(result.error, `HTTP ${status}`);
  }
});

test("invalid JSON, a missing data list, no usable games, and network failures are failures (status 0 only when no response arrived)", async () => {
  const bad: [string, typeof fetch][] = [
    ["invalid JSON", async () => new Response("{broken")],
    ["empty body", async () => new Response("")],
    ["missing data", json({ total: 0 })],
    ["null", json(null)],
    ["no usable games", json({ data: [{ gameCode: 1, utcDate: "x" }] })],
    [
      "network",
      async () => {
        throw Error("Network down");
      },
    ],
  ];
  for (const [name, fetcher] of bad) {
    const result = await fetchSchedule("E2026", fetcher);
    assert.ok(!result.ok, name);
    assert.equal(result.httpStatus, name === "network" ? 0 : 200, name);
    assert.ok(result.error, name);
  }
});

test("a clubs list maps club codes to https crest URLs and asks the v2 clubs endpoint", async () => {
  let url = "";
  const result = await fetchClubs("E2026", async (input) => {
    url = String(input);
    return new Response(
      JSON.stringify({
        data: [
          { code: "ULK", images: { crest: "https://media.example.com/crests/ulk.png" } },
          { code: " PRS ", images: { crest: "https://media.example.com/crests/prs.png" } },
        ],
      }),
    );
  });
  assert.equal(url, "https://api-live.euroleague.net/v2/competitions/E/seasons/E2026/clubs");
  assert.ok(result.ok);
  assert.deepEqual([...result.crests], [
    ["ULK", "https://media.example.com/crests/ulk.png"],
    ["PRS", "https://media.example.com/crests/prs.png"],
  ]);
  assert.ok(result.bytes > 0);
});

test("clubs entries with an unsafe crest URL or a missing code are skipped", async () => {
  const result = await fetchClubs(
    "E2026",
    json({
      data: [
        { code: "AAA", images: { crest: "http://x.example.com/a.png" } },
        { code: "BBB", images: { crest: "javascript:alert(1)" } },
        { code: "CCC", images: { crest: "data:image/png;base64,AAAA" } },
        { code: "DDD", images: { crest: "/img/a.png" } },
        { code: "EEE", images: { crest: "https//x" } },
        { code: "FFF" },
        { code: "GGG", images: {} },
        { images: { crest: "https://x.example.com/n.png" } },
        { code: "  ", images: { crest: "https://x.example.com/b.png" } },
        null,
        { code: "OK1", images: { crest: "https://x.example.com/ok.png" } },
      ],
    }),
  );
  assert.ok(result.ok);
  assert.deepEqual([...result.crests], [["OK1", "https://x.example.com/ok.png"]]);
});

test("a clubs list with no usable crest is still a success with an empty map", async () => {
  const result = await fetchClubs("E2026", json({ data: [{ code: "AAA", images: { crest: "http://x.example.com/a.png" } }] }));
  assert.ok(result.ok);
  assert.equal(result.crests.size, 0);
});

test("clubs HTTP failures report their status", async () => {
  for (const status of [503, 403, 429]) {
    const result = await fetchClubs("E2026", json({}, status));
    assert.ok(!result.ok);
    assert.equal(result.httpStatus, status);
    assert.equal(result.error, `HTTP ${status}`);
  }
});

test("a non-JSON clubs body fails", async () => {
  const result = await fetchClubs("E2026", async () => new Response("<html>nope</html>"));
  assert.ok(!result.ok);
  assert.ok(result.error.length > 0);
});

test("a clubs network error fails with httpStatus 0", async () => {
  const result = await fetchClubs("E2026", async () => {
    throw new Error("socket hang up");
  });
  assert.ok(!result.ok);
  assert.equal(result.httpStatus, 0);
  assert.equal(result.error, "socket hang up");
});

test("a clubs list also gives each club's abbreviated name and TV code, trimmed, each kept on its own", async () => {
  const result = await fetchClubs(
    "E2026",
    json({
      data: [
        { code: "IST", abbreviatedName: " Anadolu Efes ", tvCode: " EFS ", images: { crest: "https://x.example.com/ist.png" } },
        { code: "RED", abbreviatedName: "Crvena Zvezda", tvCode: "CZV" },
        { code: "EMP", abbreviatedName: "  ", tvCode: "", images: { crest: "https://x.example.com/emp.png" } },
        { code: "NUM", abbreviatedName: 7, tvCode: null },
        { code: " ", abbreviatedName: "No code", tvCode: "NOC" },
      ],
    }),
  );
  assert.ok(result.ok);
  assert.deepEqual([...result.shortNames], [
    ["IST", "Anadolu Efes"],
    ["RED", "Crvena Zvezda"],
  ]);
  assert.deepEqual([...result.tvCodes], [
    ["IST", "EFS"],
    ["RED", "CZV"],
  ]);
  // A club without a crest still gives its name; one with only a crest gives only that.
  assert.deepEqual([...result.crests], [
    ["IST", "https://x.example.com/ist.png"],
    ["EMP", "https://x.example.com/emp.png"],
  ]);
});
