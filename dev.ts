// `npm run dev -- <options>`: the backend API (its own options, port 3001 by default) plus the Vite page server, which
// proxies /api to it. `--help` and `--production` run the backend alone, as do options it rejects, so it prints its own
// message and exit code.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseOptions } from "./backend/src/options.ts";
import { startPage, type PageServer } from "./frontend/dev-server.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const args = process.argv.slice(2);
// Where the backend API listens, when the page server is needed.
let api: { port: number; host: string } | null = null;
try {
  const options = parseOptions(args, process.env);
  if (!options.help && !options.production) api = { port: options.port, host: options.host };
} catch {
  // The backend parses the same arguments and stops with the message.
}

const backend = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("backend/src/index.ts", import.meta.url)), ...args], {
  cwd: root,
  stdio: "inherit",
});
let page: PageServer | null = null;
let closing: Promise<void> | null = null;
const closePage = () => (closing ??= page ? page.close() : Promise.resolve());

backend.on("exit", (code, signal) => {
  void closePage().finally(() => process.exit(code ?? (signal ? 1 : 0)));
});
// Ctrl+C reaches the backend from the terminal too; on Windows a forwarded signal would kill it before its shutdown
// summary, so it is forwarded only elsewhere. SIGTERM always is.
process.on("SIGINT", () => {
  void closePage();
  if (process.platform !== "win32") backend.kill("SIGINT");
});
process.on("SIGTERM", () => {
  void closePage();
  backend.kill("SIGTERM");
});

if (api !== null) {
  try {
    page = await startPage({ backendPort: api.port, backendHost: api.host });
    page.vite.printUrls();
  } catch (error) {
    console.error(`Page server failed to start: ${error instanceof Error ? error.message : String(error)}`);
    backend.kill("SIGTERM");
  }
}
