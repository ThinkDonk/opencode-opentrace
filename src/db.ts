import { Database } from "bun:sqlite";
import { xdgData } from "xdg-basedir";
import path from "node:path";
import fs from "node:fs";

export interface DbInfo {
  path: string;
  source: "env" | "standard" | "channel-fallback";
}

/**
 * Resolve the opencode database file path with three-tier fallback:
 *   1. OPENCODE_DB env var (absolute path or filename relative to xdg-data/opencode)
 *   2. Standard path: <xdg-data>/opencode/opencode.db
 *   3. Channel db fallback: scan <xdg-data>/opencode/ for opencode-*.db
 */
export type QueryParams = Record<string, string | number | null>;

export function resolveDbPath(): DbInfo {
  if (!xdgData) {
    throw new Error("Cannot determine XDG data directory. Is HOME set?");
  }

  const dataDir = path.join(xdgData, "opencode");

  // 1. Explicit env override
  const envPath = process.env.OPENCODE_DB;
  if (envPath) {
    const resolved = path.isAbsolute(envPath) || envPath === ":memory:"
      ? envPath
      : path.join(dataDir, envPath);
    return { path: resolved, source: "env" };
  }

  // 2. Standard path
  const standard = path.join(dataDir, "opencode.db");
  if (fs.existsSync(standard)) {
    return { path: standard, source: "standard" };
  }

  // 3. Channel db fallback
  if (fs.existsSync(dataDir)) {
    const candidates = fs
      .readdirSync(dataDir)
      .filter((f) => /^opencode(-[\w.-]+)?\.db$/.test(f));

    if (candidates.length === 1) {
      return { path: path.join(dataDir, candidates[0]), source: "channel-fallback" };
    }

    if (candidates.length > 1) {
      throw new Error(
        `Multiple opencode databases found in ${dataDir}: ${candidates.join(", ")}. ` +
        `Please set OPENCODE_DB to specify which one to use.`
      );
    }
  }

  throw new Error(
    `Cannot find opencode database. Tried: ${standard}. ` +
    `Set OPENCODE_DB env var or run opencode at least once.`
  );
}

let cached: { db: Database; info: DbInfo } | null = null;

/**
 * Get a singleton read-only database connection.
 * Sets WAL mode for compatibility with concurrent opencode writes.
 */
export function getDb(): { db: Database; info: DbInfo } {
  if (cached) return cached;

  const info = resolveDbPath();
  const db = new Database(info.path, { readonly: true });

  // WAL pragmas - read-only, but still set busy_timeout for safety
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");

  cached = { db, info };
  return cached;
}

/**
 * Close the cached connection. Used for graceful shutdown.
 */
export function closeDb(): void {
  if (cached) {
    cached.db.close();
    cached = null;
  }
}

/**
 * CLI smoke test: run `bun src/db.ts` to verify the DB opens.
 */
if (import.meta.main) {
  try {
    const { db, info } = getDb();
    console.log(`[db] opened ${info.path} (source: ${info.source})`);
    const row = db.query("SELECT COUNT(*) AS n FROM session").get() as { n: number };
    console.log(`[db] session count: ${row.n}`);
    closeDb();
  } catch (err) {
    console.error("[db] failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
