import type { RouteHandler } from "../routes.ts";
import { xdgData } from "xdg-basedir";
import path from "node:path";
import fs from "node:fs";

const TRACE_DIR = xdgData ? path.join(xdgData, "opencode", "log", "direct") : "";

const MAX_RECV_DATA = 10 * 1024;

type TraceEvent = {
  time?: string;
  pid?: number;
  type: string;
  data?: unknown;
};

interface TraceStartData {
  pid?: number;
  time?: string;
  cwd?: string;
  argv?: string[];
}

export const getTraceLogs: RouteHandler = () => {
  if (!TRACE_DIR || !fs.existsSync(TRACE_DIR)) {
    return Response.json({
      available: false,
      directory: TRACE_DIR || "",
      files: [],
    });
  }

  const latestPath = path.join(TRACE_DIR, "latest.json");
  let latestFile = "";
  if (fs.existsSync(latestPath)) {
    try {
      const latestRaw = fs.readFileSync(latestPath, "utf-8");
      const latest = JSON.parse(latestRaw);
      if (latest.path && typeof latest.path === "string") {
        latestFile = path.basename(latest.path);
      }
    } catch {
      // ignore broken latest.json
    }
  }

  const entries = fs.readdirSync(TRACE_DIR);
  const jsonlFiles = entries.filter((f) => f.endsWith(".jsonl"));

  const files = [];
  for (const filename of jsonlFiles) {
    const filePath = path.join(TRACE_DIR, filename);
    let stat: fs.Stats | null = null;
    try {
      stat = fs.statSync(filePath);
    } catch {
      stat = null;
    }

    let traceStart: TraceStartData | null = null;
    try {
      const raw = fs.readFileSync(filePath, "utf-8");
      const firstLine = raw.split("\n", 1)[0].trim();
      if (firstLine) {
        const evt: TraceEvent = JSON.parse(firstLine);
        if (evt.type === "trace.start" && evt.data) {
          traceStart = evt.data as TraceStartData;
        }
      }
    } catch {
      // skip unreadable files
    }

    files.push({
      filename,
      pid: traceStart?.pid ?? 0,
      time: traceStart?.time ?? "",
      cwd: traceStart?.cwd ?? "",
      size_bytes: stat?.size ?? 0,
      is_latest: filename === latestFile,
    });
  }

  files.sort((a, b) => b.time.localeCompare(a.time));

  return Response.json({
    available: true,
    directory: TRACE_DIR,
    files,
  });
};

export const getTraceDetail: RouteHandler = (req, params) => {
  const filename = params.filename;

  if (!filename) {
    return Response.json({ error: "Invalid filename" }, { status: 400 });
  }

  const resolved = path.resolve(TRACE_DIR, filename);
  if (!resolved.startsWith(TRACE_DIR + path.sep) && resolved !== TRACE_DIR) {
    return Response.json({ error: "Invalid filename" }, { status: 400 });
  }

  const filePath = path.join(TRACE_DIR, filename);
  if (!fs.existsSync(filePath)) {
    return Response.json({ error: "File not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const filterType = url.searchParams.get("type") ?? "";

  const raw = fs.readFileSync(filePath, "utf-8");
  const lines = raw.split("\n");

  const events: TraceEvent[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const evt: TraceEvent = JSON.parse(trimmed);

      if (evt.type === "ui.patch") continue;

      if (filterType && evt.type !== filterType) continue;

      const result: TraceEvent = {
        time: evt.time,
        pid: evt.pid,
        type: evt.type,
        data: evt.data,
      };

      if (evt.type === "recv.event" && evt.data) {
        const dataStr = JSON.stringify(evt.data);
        if (dataStr.length > MAX_RECV_DATA) {
          result.data = JSON.parse(
            dataStr.slice(0, MAX_RECV_DATA)
          );
        }
      }

      events.push(result);
    } catch {
      // skip unparseable lines
    }
  }

  return Response.json({
    filename,
    total_events: lines.filter((l) => l.trim()).length,
    filtered_events: events.length,
    events,
  });
};
