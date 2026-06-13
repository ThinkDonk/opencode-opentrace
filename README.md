# OpenCode OpenTrace

OpenCode 配套的本地 LLM 调用分析面板，零侵入读取 opencode 的 SQLite 库，可视化展示会话 / 费用 / token / 工具用量

## 核心特性

- **纯只读**：不修改 opencode 数据库，不影响 opencode 运行
- **零构建**：Bun + 静态文件，无需编译，开箱即用
- **多窗口安全**：自动探活已运行实例，端口 7878..7888 自动 fallback，不会启动重复进程
- **中英双语**：基于 `navigator.language` 自动检测语言，支持手动切换并记忆偏好
- **跨项目**：自动发现所有 OpenCode 项目的所有历史会话，一键切换分析
- **子 agent 追踪**：递归树展示 `task` 工具触发的子会话链，支持无限层级展开

## 快速开始

```bash
# 1. 安装依赖
bun install
# 或 npm install（项目兼容两种包管理器）

# 2. 启动（自动打开浏览器）
# Windows
bin\opentrace.bat
# Linux/macOS
bin/opentrace.sh
```

启动后默认浏览器会自动打开 `http://127.0.0.1:7878`，无需手动访问。

## 配置

- `OPENCODE_DB` : 自定义 opencode.db 路径（默认 `~/.local/share/opencode/opencode.db`）
- `OPENTRACE_PORT` : 自定义起始端口（默认 7878）
- 命令行参数：`bun src/server.ts --port 8080`

## 运行要求

- Bun >= 1.1.0 ([安装](https://bun.sh))
- OpenCode 至少运行过一次（用于生成 opencode.db 文件）

## 故障排查

| 现象 | 原因 | 解决 |
|---|---|---|
| "数据库未找到" | OpenCode 未运行过 / 路径异常 | 设置 `OPENCODE_DB` 环境变量指向实际 db 文件 |
| 端口冲突 | 7878..7888 全部被占 | 用 `OPENTRACE_PORT` 指定其他起始端口 |
| 浏览器没自动开 | xdg-open / open 未安装 | 手动访问启动日志中打印的 URL |
| 数据为空 | OpenCode 还没产生会话 | 先用 OpenCode 跑几个对话再回来看 |

## 项目结构

```
src/
  db.ts              连接层 + 三层路径解析
  server.ts          HTTP 入口 + 端口 fallback
  routes.ts          路由分发 + 静态文件 serve
  api/
    ping.ts
    projects.ts
    sessions.ts
    messages.ts
    tree.ts
    steps.ts
    stats.ts
public/
  index.html         单页入口
  app.js             Alpine.js 主应用
  styles.css
  i18n/
    zh.js / en.js
bin/
  opentrace.bat      Windows 启动器
  opentrace.sh       Unix 启动器
docs/
  test-checklist.md  集成测试清单
DESIGN.md            设计文档
```

## API 端点速查

| 端点 | 说明 |
|---|---|
| GET /api/_ping | 健康检查 |
| GET /api/projects | 项目列表 |
| GET /api/sessions | 会话列表（支持 search/project_id/parent_only/limit/offset） |
| GET /api/sessions/:id | 会话详情 |
| GET /api/sessions/:id/messages | 消息 + parts |
| GET /api/sessions/:id/children | 子 agent 树 |
| GET /api/sessions/:id/steps | 步骤序列 |
| GET /api/stats?project_id= | 统计聚合 |

## License

MIT

---

## OpenCode OpenTrace

A local LLM usage analytics dashboard for OpenCode. Read-only inspection of opencode's SQLite database, visualizing sessions / cost / tokens / tool usage.

## Core Features

- **Read-only**: Never modifies the opencode database, never interferes with opencode
- **Zero build**: Bun + static files, no compilation needed, works out of the box
- **Multi-window safe**: Auto-detects running instances, port 7878..7888 auto-fallback, never starts duplicate processes
- **Bilingual**: Auto-detects language via `navigator.language`, supports manual toggle with preference persistence
- **Cross-project**: Auto-discovers all OpenCode project histories, switch with one click
- **Sub-agent tracing**: Recursive tree view of sub-session chains triggered by `task` tool, infinite depth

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
public/
  index.html         Single-page entry
  app.js             Alpine.js main app
  styles.css
  i18n/
    zh.js / en.js
bin/
  opentrace.bat      Windows launcher
  opentrace.sh       Unix launcher
docs/
  test-checklist.md  Integration test checklist
DESIGN.md            Design document
```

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

## License

MIT
