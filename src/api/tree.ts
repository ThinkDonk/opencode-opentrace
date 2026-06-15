import type { RouteHandler } from "../routes.ts";
import { getDb, type QueryParams } from "../db.ts";

interface TreeNodeRow {
  id: string;
  parent_id: string | null;
  title: string;
  agent: string | null;
  cost: number;
  tokens_input: number;
  tokens_output: number;
  tokens_reasoning: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  time_created: number;
  time_updated: number;
  depth: number;
}

interface SerializedNode {
  id: string;
  title: string;
  agent: string | null;
  cost: number;
  tokens_total: number;
  time_created: number;
  time_updated: number;
  depth: number;
  children: SerializedNode[];
}

function serializeNode(row: TreeNodeRow): SerializedNode {
  return {
    id: row.id,
    title: row.title,
    agent: row.agent,
    cost: row.cost,
    tokens_total:
      row.tokens_input +
      row.tokens_output +
      row.tokens_reasoning +
      row.tokens_cache_read +
      row.tokens_cache_write,
    time_created: row.time_created,
    time_updated: row.time_updated,
    depth: row.depth,
    children: [],
  };
}

export const getChildren: RouteHandler = (_req, params) => {
  const { db } = getDb();

  const exists = db.query<{ n: number }, any>(
    `SELECT 1 AS n FROM session WHERE id = ?`
  ).get(params.id);
  if (!exists) {
    return Response.json({ error: "session not found" }, { status: 404 });
  }

  const rows = db.query<TreeNodeRow, QueryParams>(`
    WITH RECURSIVE descendants(id, parent_id, title, agent, cost, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, time_created, time_updated, depth) AS (
      SELECT id, parent_id, title, agent, cost, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write, time_created, time_updated, 0
      FROM session WHERE id = $id
      UNION ALL
      SELECT s.id, s.parent_id, s.title, s.agent, s.cost, s.tokens_input, s.tokens_output, s.tokens_reasoning, s.tokens_cache_read, s.tokens_cache_write, s.time_created, s.time_updated, d.depth + 1
      FROM session s JOIN descendants d ON s.parent_id = d.id
      WHERE d.depth < 20
    )
    SELECT * FROM descendants ORDER BY depth ASC, time_created ASC
  `).all({ $id: params.id }) as TreeNodeRow[];

  const nodeMap = new Map<string, SerializedNode>();
  for (const row of rows) {
    nodeMap.set(row.id, serializeNode(row));
  }

  let root: SerializedNode | null = null;
  for (const row of rows) {
    const node = nodeMap.get(row.id)!;
    if (row.depth === 0) {
      root = node;
    }
    if (row.parent_id) {
      const parent = nodeMap.get(row.parent_id);
      if (parent) {
        parent.children.push(node);
      }
    }
  }

  if (!root) {
    return Response.json({ error: "session not found" }, { status: 404 });
  }

  return Response.json({
    session_id: params.id,
    tree: root,
  });
};
