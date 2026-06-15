# OpenCode OpenTrace

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Bun](https://img.shields.io/badge/Runtime-Bun-f9d300?logo=bun&logoColor=000)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6?logo=typescript&logoColor=fff)](https://www.typescriptlang.org/)
[![Alpine.js](https://img.shields.io/badge/Alpine.js-3.x-8bc34a?logo=alpinedotjs&logoColor=000)](https://alpinejs.dev/)
[![Chart.js](https://img.shields.io/badge/Chart.js-4.x-ff6384?logo=chartdotjs&logoColor=fff)](https://www.chartjs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-Readonly-003b57?logo=sqlite&logoColor=fff)](https://www.sqlite.org/)

[中文](README.zh-CN.md)

A local LLM usage analytics dashboard for OpenCode. Read-only inspection of opencode's SQLite database, visualizing sessions / cost / tokens / tool usage.

## Core Features

- **Read-only**: Never modifies the opencode database
- **Zero build**: Bun + static files, no compilation needed
- **Multi-window safe**: Auto-detects running instances, port fallback
- **Bilingual**: Auto-detects language, manual toggle with persistence
- **Cross-project**: All OpenCode project histories at a glance
- **Sub-agent tracing**: Recursive tree view of sub-session chains
- **Dark mode**: System preference detection + manual toggle
- **Export**: JSON and Markdown export for sessions and details
- **Session comparison**: Side-by-side comparison of multiple sessions
- **Trace viewer**: OpenCode DIRECT_TRACE log inspection

## Quick Start

```bash
bun install
# or npm install (both supported)

# Windows
bin\opentrace.bat
# Linux/macOS
bin/opentrace.sh
```

Your default browser will open `http://127.0.0.1:7878` automatically.

## Configuration

- `OPENCODE_DB` : Custom path to opencode.db (default: `~/.local/share/opencode/opencode.db`)
- `OPENTRACE_PORT` : Custom starting port (default: 7878)
- CLI arguments: `bun src/server.ts --port 8080`

## Requirements

- Bun >= 1.1.0 ([install](https://bun.sh))
- OpenCode must have been run at least once (to generate the db file)

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| "Database not found" | OpenCode has not been run / path is wrong | Set `OPENCODE_DB` env var to point to the actual db file |
| Port conflict | All ports 7878..7888 are occupied | Use `OPENTRACE_PORT` to specify a different starting port |
| Browser did not open | xdg-open / open is not installed | Manually visit the URL printed in the startup log |
| Empty data | OpenCode has not produced any sessions yet | Run a few conversations in OpenCode first, then revisit |

## API Quick Reference

| Endpoint | Description |
|---|---|
| GET /api/_ping | Health check |
| GET /api/projects | Project list |
| GET /api/sessions | Session list (supports search/project_id/parent_only/limit/offset) |
| GET /api/sessions/:id | Session detail |
| GET /api/sessions/:id/messages | Messages + parts |
| GET /api/sessions/:id/children | Sub-agent tree |
| GET /api/sessions/:id/steps | Step sequence |
| GET /api/stats?project_id= | Stats aggregation |
| GET /api/trace/logs | List available trace log files |
| GET /api/trace/logs/:filename | Parse and view trace events |

## Project Structure

```
src/
  db.ts              Connection layer + three-tier path resolution
  server.ts          HTTP entry + port fallback
  routes.ts          Route dispatch + static file serving
  api/
    ping.ts
    projects.ts
    sessions.ts
    messages.ts
    tree.ts
    steps.ts
    stats.ts
    trace.ts         DIRECT_TRACE log parser
public/
  index.html         Single-page entry
  app.js             Alpine.js main app
  styles.css         CSS variables (light + dark)
  i18n/
    zh.js / en.js
bin/
  opentrace.bat      Windows launcher (auto-installs bun)
  opentrace.sh       Unix launcher
docs/
  test-checklist.md  Integration test checklist
DESIGN.md            Design document
```

## License

[MIT](LICENSE) © 2025
