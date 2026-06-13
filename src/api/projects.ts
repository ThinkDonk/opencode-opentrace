import type { RouteHandler } from "../routes.ts";
import { getDb } from "../db.ts";

interface ProjectRow {
  id: string;
  worktree: string;
  name: string | null;
  session_count: number;
  total_cost: number;
  total_tokens_input: number;
  total_tokens_output: number;
  last_session_time: number | null;
}

export const listProjects: RouteHandler = () => {
  const { db } = getDb();
  const rows = db.query<ProjectRow, []>(`
    SELECT
      p.id,
      p.worktree,
      p.name,
      COUNT(s.id) AS session_count,
      COALESCE(SUM(s.cost), 0) AS total_cost,
      COALESCE(SUM(s.tokens_input), 0) AS total_tokens_input,
      COALESCE(SUM(s.tokens_output), 0) AS total_tokens_output,
      MAX(s.time_created) AS last_session_time
    FROM project p
    LEFT JOIN session s ON s.project_id = p.id
    GROUP BY p.id, p.worktree, p.name
    ORDER BY last_session_time DESC NULLS LAST
  `).all();

  return Response.json({ projects: rows });
};
