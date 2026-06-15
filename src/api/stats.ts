import type { RouteHandler } from "../routes.ts";
import { getDb, type QueryParams } from "../db.ts";

interface TotalsRow {
  total_sessions: number;
  total_cost: number;
  total_input: number;
  total_output: number;
  total_reasoning: number;
  total_cache_read: number;
  total_cache_write: number;
}

const FALLBACK_TOTALS: TotalsRow = {
  total_sessions: 0, total_cost: 0,
  total_input: 0, total_output: 0, total_reasoning: 0,
  total_cache_read: 0, total_cache_write: 0,
};

export const getStats: RouteHandler = (req) => {
  const { db } = getDb();
  const url = new URL(req.url);
  const projectId = url.searchParams.get("project_id") ?? "";

  const projectFilter = projectId ? "WHERE project_id = $projectId" : "";
  const params: Record<string, string> = projectId ? { $projectId: projectId } : {};

  const totals = db.query<TotalsRow, QueryParams>(`
    SELECT
      COUNT(*) AS total_sessions,
      COALESCE(SUM(cost), 0) AS total_cost,
      COALESCE(SUM(tokens_input), 0) AS total_input,
      COALESCE(SUM(tokens_output), 0) AS total_output,
      COALESCE(SUM(tokens_reasoning), 0) AS total_reasoning,
      COALESCE(SUM(tokens_cache_read), 0) AS total_cache_read,
      COALESCE(SUM(tokens_cache_write), 0) AS total_cache_write
    FROM session ${projectFilter}
  `).get(params) ?? FALLBACK_TOTALS;

  const subagentRow = db.query<{ n: number }, QueryParams>(`
    SELECT COUNT(*) AS n FROM session
    WHERE parent_id IS NOT NULL
    ${projectId ? "AND project_id = $projectId" : ""}
  `).get(params) as { n: number } | undefined;

  const modelRows = db.query<{
    model: string | null; cost: number; sessions: number;
  }, QueryParams>(`
    SELECT
      model,
      COALESCE(SUM(cost), 0) AS cost,
      COUNT(*) AS sessions
    FROM session ${projectFilter}
    GROUP BY model
    HAVING model IS NOT NULL
    ORDER BY cost DESC
  `).all(params) as { model: string | null; cost: number; sessions: number }[];

  const modelUsage = modelRows.map((r) => {
    let parsed: { id?: string; providerID?: string } = {};
    try { parsed = JSON.parse(r.model ?? "{}"); } catch {}
    return {
      model: parsed.id ?? "unknown",
      provider: parsed.providerID ?? "unknown",
      cost: r.cost,
      sessions: r.sessions,
    };
  });

  const dailyRows = db.query<{ date: string; cost: number; sessions: number }, QueryParams>(`
    SELECT
      strftime('%Y-%m-%d', time_created / 1000, 'unixepoch') AS date,
      COALESCE(SUM(cost), 0) AS cost,
      COUNT(*) AS sessions
    FROM session ${projectFilter}
    GROUP BY date
    ORDER BY date DESC
    LIMIT 30
  `).all(params) as { date: string; cost: number; sessions: number }[];

  const toolRows = db.query<{ name: string; count: number }, QueryParams>(`
    SELECT
      json_extract(p.data, '$.tool') AS name,
      COUNT(*) AS count
    FROM part p
    ${projectId ? "JOIN session s ON s.id = p.session_id WHERE s.project_id = $projectId AND" : "WHERE"}
      json_extract(p.data, '$.type') = 'tool'
    GROUP BY name
    HAVING name IS NOT NULL
    ORDER BY count DESC
    LIMIT 10
  `).all(params) as { name: string; count: number }[];

  return Response.json({
    total_sessions: totals.total_sessions,
    total_cost: totals.total_cost,
    total_tokens: {
      input: totals.total_input,
      output: totals.total_output,
      reasoning: totals.total_reasoning,
      cache_read: totals.total_cache_read,
      cache_write: totals.total_cache_write,
    },
    subagent_calls: subagentRow?.n ?? 0,
    model_usage: modelUsage,
    daily_cost: dailyRows.reverse(),
    top_tools: toolRows,
  });
};
