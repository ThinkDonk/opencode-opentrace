import { ping } from "./api/ping.ts";
import { listProjects } from "./api/projects.ts";
import { listSessions, getSession } from "./api/sessions.ts";
import { getStats } from "./api/stats.ts";
import { getMessages } from "./api/messages.ts";
import { getChildren } from "./api/tree.ts";
import { getSteps } from "./api/steps.ts";

export type RouteHandler = (req: Request, params: Record<string, string>) => Response | Promise<Response>;

interface Route {
  method: string;
  pattern: RegExp;
  paramNames: string[];
  handler: RouteHandler;
}

function compilePattern(path: string): { pattern: RegExp; paramNames: string[] } {
  const paramNames: string[] = [];
  const regexStr = path.replace(/:([a-zA-Z_]+)/g, (_, name) => {
    paramNames.push(name);
    return "([^/]+)";
  });
  return { pattern: new RegExp(`^${regexStr}$`), paramNames };
}

const routes: Route[] = [];

function register(method: string, path: string, handler: RouteHandler) {
  const { pattern, paramNames } = compilePattern(path);
  routes.push({ method, pattern, paramNames, handler });
}

// === Route registration ===
register("GET", "/api/_ping", ping);

// Placeholder for future endpoints (return 404 for now)
const notImplemented: RouteHandler = () =>
  Response.json({ error: "Not implemented yet" }, { status: 501 });

register("GET", "/api/projects", listProjects);
register("GET", "/api/sessions", listSessions);
register("GET", "/api/sessions/:id", getSession);
register("GET", "/api/sessions/:id/messages", getMessages);
register("GET", "/api/sessions/:id/children", getChildren);
register("GET", "/api/sessions/:id/steps", getSteps);
register("GET", "/api/stats", getStats);

// Root route - placeholder HTML
register("GET", "/", () =>
  new Response(
    `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>OpenCode OpenTrace</title></head>
<body style="font-family:sans-serif;padding:2rem;">
<h1>OpenCode OpenTrace</h1>
<p>Server is running. Frontend coming in step 6.</p>
<p>Try: <a href="/api/_ping">/api/_ping</a></p>
</body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  )
);

export async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const pathname = url.pathname;

  for (const route of routes) {
    if (route.method !== req.method) continue;
    const match = pathname.match(route.pattern);
    if (!match) continue;
    const params: Record<string, string> = {};
    route.paramNames.forEach((name, i) => {
      params[name] = decodeURIComponent(match[i + 1]);
    });
    try {
      return await route.handler(req, params);
    } catch (err) {
      console.error(`[route] ${req.method} ${pathname} failed:`, err);
      return Response.json(
        { error: err instanceof Error ? err.message : String(err) },
        { status: 500 }
      );
    }
  }

  return Response.json({ error: "Not Found" }, { status: 404 });
}
