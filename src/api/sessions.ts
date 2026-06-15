import type { RouteHandler } from "../routes.ts";
import { getDb, type QueryParams } from "../db.ts";

interface SessionRow {
  id: string;
  project_id: string;
  parent_id: string | null;
  directory: string;
  title: string;
  agent: string | null;
  model: string | null;
  cost: number;
  tokens_input: number;
  tokens_output: number;
  tokens_reasoning: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  time_created: number;
  time_updated: number;
  summary_additions: number | null;
  summary_deletions: number | null;
  message_count: number;
  children_count: number;
}

function parseJsonField<T>(s: string | null): T | null {
  if (!s) return null;
  try { return JSON.parse(s) as T; } catch { return null; }
}

function serializeSession(row: SessionRow) {
  return {
    id: row.id,
    project_id: row.project_id,
    parent_id: row.parent_id,
    directory: row.directory,
    title: row.title,
    agent: row.agent,
    model: parseJsonField<{ id?: string; providerID?: string; variant?: string }>(row.model),
    cost: row.cost,
    tokens: {
      input: row.tokens_input,
      output: row.tokens_output,
      reasoning: row.tokens_reasoning,
      cache_read: row.tokens_cache_read,
      cache_write: row.tokens_cache_write,
    },
    time_created: row.time_created,
    time_updated: row.time_updated,
    summary: {
      additions: row.summary_additions,
      deletions: row.summary_deletions,
    },
    message_count: row.message_count,
    children_count: row.children_count,
  };
}

export const listSessions: RouteHandler = (req) => {
  const { db } = getDb();
  const url = new URL(req.url);
  const search = url.searchParams.get("search") ?? "";
  const directory = url.searchParams.get("directory") ?? "";
  const projectId = url.searchParams.get("project_id") ?? "";
  const parentOnly = url.searchParams.get("parent_only") === "1";
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50), 1), 500);
  const offset = Math.max(Number(url.searchParams.get("offset") ?? 0), 0);

  const where: string[] = [];
  const params: QueryParams = {};

  if (search) { where.push("(s.title LIKE $search OR s.directory LIKE $search)"); params.$search = `%${search}%`; }
  if (directory) { where.push("s.directory = $directory"); params.$directory = directory; }
  if (projectId) { where.push("s.project_id = $projectId"); params.$projectId = projectId; }
  if (parentOnly) { where.push("s.parent_id IS NULL"); }
  params.$limit = limit;
  params.$offset = offset;

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const rows = db.query<SessionRow, QueryParams>(`
    SELECT
      s.id, s.project_id, s.parent_id, s.directory, s.title, s.agent, s.model,
      s.cost, s.tokens_input, s.tokens_output, s.tokens_reasoning,
      s.tokens_cache_read, s.tokens_cache_write,
      s.time_created, s.time_updated, s.summary_additions, s.summary_deletions,
      (SELECT COUNT(*) FROM message m WHERE m.session_id = s.id) AS message_count,
      (SELECT COUNT(*) FROM session c WHERE c.parent_id = s.id) AS children_count
    FROM session s
    ${whereSql}
    ORDER BY s.time_created DESC
    LIMIT $limit OFFSET $offset
  `).all(params) as SessionRow[];

  const totalRow = db.query<{ n: number }, QueryParams>(`
    SELECT COUNT(*) AS n FROM session s ${whereSql}
  `).get(params) as { n: number } | undefined;

  return Response.json({
    sessions: rows.map(serializeSession),
    total: totalRow?.n ?? 0,
    offset,
    limit,
  });
};

export const getSession: RouteHandler = (_req, params) => {
  const { db } = getDb();
  const row = db.query<SessionRow, any>(`
    SELECT
      s.id, s.project_id, s.parent_id, s.directory, s.title, s.agent, s.model,
      s.cost, s.tokens_input, s.tokens_output, s.tokens_reasoning,
      s.tokens_cache_read, s.tokens_cache_write,
      s.time_created, s.time_updated, s.summary_additions, s.summary_deletions,
      (SELECT COUNT(*) FROM message m WHERE m.session_id = s.id) AS message_count
    FROM session s WHERE s.id = ?
  `).get(params.id) as SessionRow | undefined;

  if (!row) {
    return Response.json({ error: "Session not found" }, { status: 404 });
  }

  const childrenCountRow = db.query<{ n: number }, any>(
    `SELECT COUNT(*) AS n FROM session WHERE parent_id = ?`
  ).get(params.id) as { n: number } | undefined;

  return Response.json({
    ...serializeSession(row),
    children_count: childrenCountRow?.n ?? 0,
  });
};
