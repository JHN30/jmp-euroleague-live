import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "dotenv";
import { backendRoot } from "../paths.ts";

// Which database a --live run and `npm run db:migrate` use. Only these three variables are read from backend/.env (it may
// hold others, such as the main app's PORT or FRONTEND_URL, which are ignored, so the backend and the dev launcher keep
// agreeing on the port). A variable set in the real environment, even to "", wins over the file.
const KEYS = ["DB_TARGET", "DB_URL", "LOCAL_DB_URL"] as const;
export type DatabaseTarget = "neon" | "local";
export type DatabaseConfig = {
  target: DatabaseTarget;
  /** The variable that holds the URL for the target. */
  variable: "DB_URL" | "LOCAL_DB_URL";
  /** null when the variable is unset or empty: no database, everything stays in memory. */
  url: string | null;
};

/** Picks the database from the file's values and the environment; an unknown DB_TARGET throws. */
export function selectDatabase(file: Record<string, string>, env: Record<string, string | undefined>): DatabaseConfig {
  const value = (key: (typeof KEYS)[number]) => env[key] ?? file[key] ?? "";
  const raw = value("DB_TARGET").trim() || "neon";
  if (raw !== "neon" && raw !== "local") throw Error(`DB_TARGET must be "neon" or "local", not "${raw}"`);
  const variable = raw === "local" ? "LOCAL_DB_URL" : "DB_URL";
  return { target: raw, variable, url: value(variable).trim() || null };
}

/** The database config from backend/.env and the environment. */
export function databaseConfig(env: Record<string, string | undefined> = process.env, file = join(backendRoot, ".env")): DatabaseConfig {
  return selectDatabase(existsSync(file) ? parse(readFileSync(file)) : {}, env);
}

/** The URL's host, the only part of it ever printed. */
export const databaseHost = (url: string): string => {
  try {
    return new URL(url).hostname || "unknown host";
  } catch {
    return "unknown host";
  }
};

/** A driver message with the URL and its credentials taken out, so a log never holds them. */
export function redact(message: string, url: string): string {
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    // Not a URL: only the whole string is removed.
  }
  const secrets = [url, parsed && decodeURIComponent(parsed.password), parsed && decodeURIComponent(parsed.username)];
  return secrets.reduce<string>((text, secret) => (secret ? text.split(secret).join("***") : text), message);
}

/**
 * A driver error as text: its message, else its first inner error (a host with several addresses, such as localhost,
 * fails with an AggregateError whose own message is empty), else its code. Pass the result through `redact`.
 */
export function errorText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const code = (e as { code?: unknown }).code;
  const inner = e instanceof AggregateError && e.errors.length ? errorText(e.errors[0]) : "";
  return e.message || inner || (typeof code === "string" ? code : "") || e.name;
}
