# OpenCode OpenTrace

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Bun](https://img.shields.io/badge/Runtime-Bun-f9d300?logo=bun&logoColor=000)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6?logo=typescript&logoColor=fff)](https://www.typescriptlang.org/)
[![Alpine.js](https://img.shields.io/badge/Alpine.js-3.x-8bc34a?logo=alpinedotjs&logoColor=000)](https://alpinejs.dev/)
[![Chart.js](https://img.shields.io/badge/Chart.js-4.x-ff6384?logo=chartdotjs&logoColor=fff)](https://www.chartjs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-Readonly-003b57?logo=sqlite&logoColor=fff)](https://www.sqlite.org/)

[English](README.md)

OpenCode 配套的本地 LLM 调用分析面板，零侵入读取 opencode 的 SQLite 库，可视化展示会话 / 费用 / token / 工具用量

## 核心特性

- **纯只读**：不修改 opencode 数据库，不影响 opencode 运行
- **零构建**：Bun + 静态文件，无需编译，开箱即用
- **多窗口安全**：自动探活已运行实例，端口 7878..7888 自动 fallback
- **中英双语**：navigator.language 自动检测，支持手动切换并记忆偏好
- **跨项目**：自动发现所有 OpenCode 项目的历史会话
- **子 agent 追踪**：递归树展示 task 工具触发的子会话链
- **暗色模式**：系统偏好检测 + 手动切换
- **数据导出**：支持 JSON 和 Markdown 格式导出
- **会话对比**：多个会话横向对比分析
- **Trace 日志**：OPENCODE_DIRECT_TRACE 日志查看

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
    trace.ts         DIRECT_TRACE 日志解析
public/
  index.html         单页入口
  app.js             Alpine.js 主应用
  styles.css         CSS 变量（亮色 + 暗色）
  i18n/
    zh.js / en.js
bin/
  opentrace.bat      Windows 启动器（自动安装 bun）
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
| GET /api/trace/logs | 列出可用的 trace 日志文件 |
| GET /api/trace/logs/:filename | 解析并查看 trace 事件 |

## License

[MIT](LICENSE) © 2025
