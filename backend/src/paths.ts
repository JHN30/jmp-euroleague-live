import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// The backend package folder (data/, logs/, recordings/, drizzle/, .env, and ../frontend/dist are relative to it), found
// the same way when run from source (backend/src) and from the compiled build (backend/dist/backend/src).
const packageRoot = (start: string): string => {
  for (let dir = start; ; dir = dirname(dir)) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg) && (JSON.parse(readFileSync(pkg, "utf8")) as { name?: string }).name === "backend") return dir;
    if (dirname(dir) === dir) throw Error("backend/package.json not found above " + start);
  }
};
export const backendRoot = packageRoot(dirname(fileURLToPath(import.meta.url)));
