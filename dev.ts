// `npm run dev -- <options>`: the backend API (its own options, port 3001 by default) plus the Vite page server, which
// proxies /api to it. `--help` and `--production` run the backend alone, as do options it rejects, so it prints its own
// message and exit code. Outside --live, nodemon restarts the backend when backend/src or shared/ changes; a --live run
// is never restarted, because a restart drops live state and polls EuroLeague again.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseOptions } from "./backend/src/options.ts";
import { startPage, type PageServer } from "./frontend/dev-server.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const entry = "backend/src/index.ts";
const args = process.argv.slice(2);
// Where the backend API listens, when the page server is needed, and whether to restart it on changes.
let api: { port: number; host: string } | null = null;
let restartOnChange = false;
try {
  const options = parseOptions(args, process.env);
  if (!options.help && !options.production) api = { port: options.port, host: options.host };
  restartOnChange = api !== null && !options.live;
} catch {
  // The backend parses the same arguments and stops with the message.
}

const nodemon = createRequire(import.meta.url).resolve("nodemon/bin/nodemon.js");
const backend = restartOnChange
  ? // nodemon keeps running after a crash and waits for the next change, as it does in the main project.
    spawn(
      process.execPath,
      [nodemon, "--watch", "backend/src", "--watch", "shared", "--ext", "ts", "--exec", "node --import tsx", entry, "--", ...args],
      { cwd: root, stdio: "inherit" },
    )
  : spawn(process.execPath, ["--import", "tsx", entry, ...args], { cwd: root, stdio: "inherit" });
let page: PageServer | null = null;
let closing: Promise<void> | null = null;
const closePage = () => (closing ??= page ? page.close() : Promise.resolve());
// On Windows a signal to a child kills only that process; take nodemon's backend with it.
const stopBackend = () => {
  if (backend.exitCode !== null || backend.signalCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(backend.pid), "/T", "/F"], { stdio: "ignore" });
  else backend.kill("SIGTERM");
};

backend.on("exit", (code, signal) => {
  void closePage().finally(() => process.exit(code || process.exitCode || (signal ? 1 : 0)));
});
// Ctrl+C reaches the backend from the terminal too; on Windows a forwarded signal would kill it before its shutdown
// summary, so it is forwarded only elsewhere. SIGTERM always is.
process.on("SIGINT", () => {
  void closePage();
  if (process.platform !== "win32") backend.kill("SIGINT");
});
process.on("SIGTERM", () => {
  void closePage();
  stopBackend();
});

if (api !== null) {
  try {
    page = await startPage({ backendPort: api.port, backendHost: api.host });
    page.vite.printUrls();
  } catch (error) {
    console.error(`Page server failed to start: ${error instanceof Error ? error.message : String(error)}`);
    // Exit non-zero on every platform, whatever code the stopped backend reports.
    process.exitCode = 1;
    stopBackend();
  }
}
