import type { RouteHandler } from "../routes.ts";
import { getDb, type QueryParams } from "../db.ts";

interface MessageRow {
  id: string;
  session_id: string;
  time_created: number;
  time_updated: number;
  data: string;
}

interface PartRow {
  id: string;
  message_id: string;
  session_id: string;
  time_created: number;
  time_updated: number;
  data: string;
}

function parseJson(s: string): Record<string, unknown> {
  try { return JSON.parse(s) as Record<string, unknown>; } catch { return {}; }
}

function parsePartData(s: string): Record<string, unknown> {
  try { return JSON.parse(s) as Record<string, unknown>; } catch { return { type: "invalid", raw: s }; }
}

export const getMessages: RouteHandler = (_req, params) => {
  const { db } = getDb();

  const exists = db.query<{ n: number }, any>(
    `SELECT 1 AS n FROM session WHERE id = ?`
  ).get(params.id);
  if (!exists) {
    return Response.json({ error: "session not found" }, { status: 404 });
  }

  const messageRows = db.query<MessageRow, any>(`
    SELECT * FROM message WHERE session_id = ? ORDER BY time_created ASC
  `).all(params.id) as MessageRow[];

  const partRows = db.query<PartRow, any>(`
    SELECT * FROM part WHERE session_id = ? ORDER BY time_created ASC
  `).all(params.id) as PartRow[];

  const partsByMessage: Record<string, PartRow[]> = {};
  for (const p of partRows) {
    (partsByMessage[p.message_id] ??= []).push(p);
  }

  const messages = messageRows.map((m) => {
    const d = parseJson(m.data);
    const role = (d.role as string) ?? null;
    const isAssistant = role === "assistant";

    let model: { providerID: string | null; modelID: string | null } | null = null;
    if (isAssistant) {
      model = {
        providerID: (d.providerID as string) ?? null,
        modelID: (d.modelID as string) ?? null,
      };
    } else if (d.model) {
      const um = d.model as Record<string, string>;
      model = {
        providerID: um.providerID ?? null,
        modelID: um.modelID ?? null,
      };
    }

    let tokens: {
      input: number;
      output: number;
      reasoning: number;
      cache: { read: number; write: number };
      total: number;
    } | null = null;
    if (isAssistant && d.tokens) {
      const t = d.tokens as Record<string, unknown>;
      const c = (t.cache as Record<string, number>) ?? {};
      tokens = {
        input: (t.input as number) ?? 0,
        output: (t.output as number) ?? 0,
        reasoning: (t.reasoning as number) ?? 0,
        cache: { read: c.read ?? 0, write: c.write ?? 0 },
        total: (t.total as number) ?? 0,
      };
    }

    const durationMs = isAssistant && d.time
      ? (((d.time as any).completed as number) - ((d.time as any).created as number))
      : null;

    return {
      id: m.id,
      role,
      time_created: m.time_created,
      time_updated: m.time_updated,
      agent: (d.agent as string) ?? null,
      model,
      cost: isAssistant ? ((d.cost as number) ?? 0) : 0,
      tokens,
      finish: isAssistant ? ((d.finish as string) ?? null) : null,
      error: isAssistant ? (d.error ?? null) : null,
      duration_ms: durationMs,
      parts: (partsByMessage[m.id] ?? []).map((p) => ({
        id: p.id,
        type: (parsePartData(p.data).type as string) ?? "unknown",
        time_created: p.time_created,
        data: parsePartData(p.data),
      })),
    };
  });

  return Response.json({
    session_id: params.id,
    messages,
  });
};
