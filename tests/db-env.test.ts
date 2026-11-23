import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { databaseConfig, databaseHost, redact, selectDatabase } from "../backend/src/db/env.ts";

const neon = "postgresql://owner:s3cret@ep-x.neon.tech/main?sslmode=require";
const local = "postgresql://postgres:pw@localhost:5432/jmp";

test("DB_TARGET defaults to neon and DB_URL; local selects LOCAL_DB_URL", () => {
  assert.deepEqual(selectDatabase({ DB_URL: neon, LOCAL_DB_URL: local }, {}), { target: "neon", variable: "DB_URL", url: neon });
  assert.deepEqual(selectDatabase({ DB_TARGET: "local", DB_URL: neon, LOCAL_DB_URL: local }, {}), {
    target: "local",
    variable: "LOCAL_DB_URL",
    url: local,
  });
  assert.equal(selectDatabase({ DB_TARGET: "neon", DB_URL: neon }, {}).url, neon);
});

test("an empty or missing URL for the target means no database", () => {
  assert.equal(selectDatabase({}, {}).url, null);
  assert.equal(selectDatabase({ DB_TARGET: "local", DB_URL: neon }, {}).url, null);
  assert.equal(selectDatabase({ DB_URL: "  " }, {}).url, null);
});

test("an unknown DB_TARGET is rejected", () => {
  assert.throws(() => selectDatabase({ DB_TARGET: "staging" }, {}), /DB_TARGET must be "neon" or "local", not "staging"/);
  assert.throws(() => selectDatabase({}, { DB_TARGET: "Local" }), /not "Local"/);
});

test("the real environment wins over backend/.env, even when it is empty", () => {
  assert.equal(selectDatabase({ DB_URL: neon }, { DB_URL: "postgresql://env@h/db" }).url, "postgresql://env@h/db");
  assert.equal(selectDatabase({ DB_URL: neon }, { DB_URL: "" }).url, null);
  assert.equal(selectDatabase({ DB_TARGET: "local", LOCAL_DB_URL: local }, { DB_TARGET: "neon", DB_URL: neon }).target, "neon");
});

test("databaseConfig reads only the database variables from the file, and a missing file means none", () => {
  const dir = mkdtempSync(join(tmpdir(), "db-env-"));
  try {
    const file = join(dir, ".env");
    writeFileSync(file, `PORT=4000\nDB_TARGET=local\n# a comment\nLOCAL_DB_URL=${local}\nDB_URL=${neon}\n`);
    assert.deepEqual(databaseConfig({}, file), { target: "local", variable: "LOCAL_DB_URL", url: local });
    assert.equal(process.env.LOCAL_DB_URL === local, false, "the file is not injected into process.env");
    assert.deepEqual(databaseConfig({}, join(dir, "missing.env")), { target: "neon", variable: "DB_URL", url: null });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only the host is shown, and driver messages lose the URL and credentials", () => {
  assert.equal(databaseHost(neon), "ep-x.neon.tech");
  assert.equal(databaseHost("not a url"), "unknown host");
  assert.equal(redact('password authentication failed for user "owner"', neon), 'password authentication failed for user "***"');
  assert.equal(redact(`cannot parse ${neon} (s3cret)`, neon), "cannot parse *** (***)");
});
