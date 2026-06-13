import { handleRequest } from "./routes.ts";
import { getDb, closeDb } from "./db.ts";
import { xdgState } from "xdg-basedir";
import path from "node:path";
import fs from "node:fs";

// === Configuration ===
function parseArgs(): { port: number } {
  const args = process.argv.slice(2);
  let port = Number(process.env.OPENTRACE_PORT) || 7878;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port" && args[i + 1]) {
      port = Number(args[i + 1]);
      i++;
    }
  }

  if (!Number.isFinite(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid port: ${port}`);
  }

  return { port };
}

const PORT_FALLBACK_LIMIT = 11; // try 7878..7888

function tryServe(initialPort: number): { server: ReturnType<typeof Bun.serve>; port: number } {
  let lastErr: unknown = null;
  for (let i = 0; i < PORT_FALLBACK_LIMIT; i++) {
    const port = initialPort + i;
    try {
      const server = Bun.serve({
        port,
        hostname: "127.0.0.1",
        async fetch(req) {
          return handleRequest(req);
        },
        error(err) {
          console.error("[server] error:", err);
          return new Response("Internal Server Error", { status: 500 });
        },
      });
      return { server, port };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: string })?.code;
            const inUse =
              code === "EADDRINUSE" ||
              msg.includes("EADDRINUSE") ||
              msg.includes("address already in use") ||
              (msg.includes("port") && msg.includes("in use")) ||
              msg.includes("Failed to start server");
            if (inUse) {
              console.warn(`[server] port ${port} in use, trying next...`);
              continue;
            }
      throw err;
    }
  }
  throw new Error(
    `Could not bind to any port in range ${initialPort}..${initialPort + PORT_FALLBACK_LIMIT - 1}: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`
  );
}

// === State file ===
function getStateFilePath(): string | null {
  if (!xdgState) return null;
  return path.join(xdgState, "opencode", "opentrace.json");
}

function writeStateFile(port: number): void {
  const file = getStateFilePath();
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({ port, pid: process.pid, startedAt: Date.now() }, null, 2),
      "utf-8"
    );
  } catch (err) {
    console.warn("[server] failed to write state file:", err);
  }
}

function removeStateFile(): void {
  const file = getStateFilePath();
  if (!file) return;
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore
  }
}

// === Main ===
function main() {
  const { port: requestedPort } = parseArgs();

  // Open DB before starting server (fail fast on missing/broken DB)
  const { info } = getDb();
  console.log(`[opentrace] using database: ${info.path} (${info.source})`);

  const { server, port } = tryServe(requestedPort);
  writeStateFile(port);

  console.log(`[opentrace] ready: http://localhost:${port}`);
  if (port !== requestedPort) {
    console.log(`[opentrace] (requested ${requestedPort}, fell back to ${port})`);
  }

  const shutdown = (signal: string) => {
    console.log(`\n[opentrace] received ${signal}, shutting down...`);
    server.stop();
    closeDb();
    removeStateFile();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("exit", () => {
    closeDb();
    removeStateFile();
  });
}

main();
