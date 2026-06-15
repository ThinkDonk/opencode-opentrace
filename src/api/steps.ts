import type { RouteHandler } from "../routes.ts";
import { getDb, type QueryParams } from "../db.ts";

interface PartRow {
  id: string;
  message_id: string;
  session_id: string;
  time_created: number;
  time_updated: number;
  data: string;
}

interface SerializedStep {
  index: number;
  message_id: string;
  time_start: number;
  time_end: number | null;
  duration_ms: number | null;
  reason: string | null;
  cost: number;
  tokens: {
    input: number;
    output: number;
    reasoning: number;
    cache: { read: number; write: number };
    total: number;
  } | null;
  tool_calls: { name: string; status: string; callID: string }[];
}

function parseJson(s: string): Record<string, unknown> {
  try { return JSON.parse(s) as Record<string, unknown>; } catch { return {}; }
}

export const getSteps: RouteHandler = (_req, params) => {
  const { db } = getDb();

  const exists = db.query<{ n: number }, any>(
    `SELECT 1 AS n FROM session WHERE id = ?`
  ).get(params.id);
  if (!exists) {
    return Response.json({ error: "session not found" }, { status: 404 });
  }

  const allParts = db.query<PartRow, any>(`
    SELECT * FROM part WHERE session_id = ? ORDER BY time_created ASC
  `).all(params.id) as PartRow[];

  const toolPartsByMessage = new Map<string, PartRow[]>();
  for (const p of allParts) {
    const d = parseJson(p.data);
    if (d.type === "tool") {
      const list = toolPartsByMessage.get(p.message_id) ?? [];
      list.push(p);
      toolPartsByMessage.set(p.message_id, list);
    }
  }

  const pendingByMessage = new Map<string, { time_created: number }[]>();
  const steps: SerializedStep[] = [];

  for (const p of allParts) {
    const d = parseJson(p.data);
    if (d.type === "step-start") {
      const list = pendingByMessage.get(p.message_id) ?? [];
      list.push({ time_created: p.time_created });
      pendingByMessage.set(p.message_id, list);
    } else if (d.type === "step-finish") {
      const pending = pendingByMessage.get(p.message_id) ?? [];
      const start = pending.shift();

      const time_start = start?.time_created ?? p.time_created;
      const time_end = p.time_created;

      const finishTokens = d.tokens as Record<string, unknown> | undefined;
      const cacheTokens = (finishTokens?.cache as Record<string, number>) ?? {};

      let tokens: SerializedStep["tokens"] = null;
      if (finishTokens) {
        tokens = {
          input: (finishTokens.input as number) ?? 0,
          output: (finishTokens.output as number) ?? 0,
          reasoning: (finishTokens.reasoning as number) ?? 0,
          cache: {
            read: cacheTokens.read ?? 0,
            write: cacheTokens.write ?? 0,
          },
          total: (finishTokens.total as number) ?? 0,
        };
      }

      const msgToolParts = toolPartsByMessage.get(p.message_id) ?? [];
      const tool_calls = msgToolParts
        .filter((tp) => tp.time_created >= time_start && tp.time_created <= time_end)
        .map((tp) => {
          const td = parseJson(tp.data);
          const ts = (td.state as Record<string, unknown>) ?? {};
          return {
            name: (td.tool as string) ?? "unknown",
            status: (ts.status as string) ?? "unknown",
            callID: (td.callID as string) ?? tp.id,
          };
        });

      steps.push({
        index: steps.length,
        message_id: p.message_id,
        time_start,
        time_end,
        duration_ms: start ? time_end - time_start : null,
        reason: (d.reason as string) ?? null,
        cost: (d.cost as number) ?? 0,
        tokens,
        tool_calls,
      });
    }
  }

  for (const [msgId, pending] of pendingByMessage) {
    for (const start of pending) {
      steps.push({
        index: steps.length,
        message_id: msgId,
        time_start: start.time_created,
        time_end: null,
        duration_ms: null,
        reason: "incomplete",
        cost: 0,
        tokens: null,
        tool_calls: [],
      });
    }
  }

  steps.sort((a, b) => a.time_start - b.time_start);

  steps.forEach((s, i) => { s.index = i; });

  return Response.json({
    session_id: params.id,
    steps,
  });
};
