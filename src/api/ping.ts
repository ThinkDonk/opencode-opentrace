import type { RouteHandler } from "../routes.ts";

const startedAt = Date.now();
const pid = process.pid;

// Read version from package.json at startup
let version = "0.1.0";
try {
  const pkg = await import("../../package.json", { with: { type: "json" } });
  version = (pkg.default as { version?: string }).version ?? "0.1.0";
} catch {
  // ignore
}

export const ping: RouteHandler = () =>
  Response.json({
    ok: true,
    name: "opencode-opentrace",
    version,
    pid,
    startedAt,
  });
