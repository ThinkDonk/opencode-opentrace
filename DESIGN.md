# OpenCode OpenTrace — 设计文档

## 一、项目概述

### 1.1 目标
一个本地轻量 Web 面板，读取 opencode 的 SQLite 数据库，展示：
- 每次 LLM 对话的 token 消耗、费用、响应耗时
- 主 agent 与子 agent（subtask）之间的对话关系树
- 每轮对话内容（用户消息、AI 回复、工具调用及结果）
- 跨项目浏览（一份数据库包含用户所有项目的会话历史）

### 1.2 形态：纯独立工具
**经过对 opencode plugin 系统的考察后，决定不做成 plugin，而是纯独立的本地工具。** 理由：
- opencode plugin API 设计上不暴露 HTTP server 注册接口，无法把面板挂到 opencode 自身的 server 上
- plugin 只能在 opencode 进程生命周期内存活，多窗口下需要选举单实例 leader，逻辑复杂
- 用户真正想看面板时才会启动它，不需要让 opencode 启动时强制拉起
- 双击 `.bat` / `.sh` 启动符合此类工具（htop / grafana / activity monitor）的常规交互
- opencode 用 SQLite WAL 模式，独立进程只读连接没有冲突

虽然不是 plugin，本工具与 opencode 数据库格式紧耦合，作为 opencode 的"配套查看器"存在。

---

## 二、数据源

### 2.1 数据库路径解析

opencode 把数据存在 XDG data 目录下的 `opencode.db`。本工具按以下优先级解析路径：

1. **`OPENCODE_DB` 环境变量**（绝对路径或相对 xdg-data 的文件名）
2. **标准路径**：`<xdg-data>/opencode/opencode.db`
3. **Channel db fallback**：若标准路径不存在，扫描 `<xdg-data>/opencode/` 下所有 `opencode-*.db`（dev/canary 等渠道）。命中唯一一个则使用，多个则报错并提示用户用 `OPENCODE_DB` 显式指定

`xdg-basedir` npm 包负责跨平台路径计算（Win/macOS/Linux 一致）。

### 2.2 只读连接策略

- `new Database(dbPath, { readonly: true })` 打开
- 设置 `PRAGMA journal_mode = WAL`、`PRAGMA busy_timeout = 5000`，与 opencode 自身一致
- opencode 写入、本工具只读，理论上不会冲突；WAL 模式专门为此场景设计
- opencode 启动时执行 `wal_checkpoint(PASSIVE)`，保证主 .db 文件包含最新已提交数据；即使 opencode 没运行，历史数据也能完整看到

### 2.3 核心表结构

所有表使用 Drizzle ORM 管理（opencode 内部）。本工具直接用 `bun:sqlite` 写 SQL 查询，关键表：

#### `session` 表
```
id              TEXT PRIMARY KEY   -- SessionID, "ses_xxx"
project_id      TEXT NOT NULL FK   -- 项目 ID，跨项目筛选用
workspace_id    TEXT
parent_id       TEXT               -- 父 session ID，null 表示主 agent
directory       TEXT NOT NULL      -- 工作目录
title           TEXT NOT NULL
agent           TEXT               -- 使用的 agent 名（"build", "plan", ...）
model           JSON               -- { id, providerID, variant }
cost            REAL DEFAULT 0     -- 累计费用（美元）
tokens_input    INTEGER DEFAULT 0
tokens_output   INTEGER DEFAULT 0
tokens_reasoning INTEGER DEFAULT 0
tokens_cache_read  INTEGER DEFAULT 0
tokens_cache_write INTEGER DEFAULT 0
time_created    INTEGER            -- 毫秒时间戳
time_updated    INTEGER
summary_additions INTEGER          -- 代码变更行数
summary_deletions INTEGER
summary_diffs   JSON
```

**父/子 agent 关系**：`parent_id` 自引用。主 session 的 `parent_id = null`；子 agent 被调用时新建 session，`parent_id` 指向调用方 session。

#### `message` 表（V2 模型）
```
id              TEXT PRIMARY KEY   -- "msg_xxx"
session_id      TEXT NOT NULL FK
time_created    INTEGER NOT NULL
time_updated    INTEGER NOT NULL
data            JSON NOT NULL      -- 消息内容（已序列化）
```

`data` 用 `role` 字段区分：

**User 消息**（`role: "user"`）：
```json
{ "role": "user", "time": { "created": }, "agent": "build",
  "model": { "providerID": "", "modelID": "" }, "system": "", "tools": {} }
```

**Assistant 消息**（`role: "assistant"`）：
```json
{
  "role": "assistant",
  "time": { "created": , "completed":  },
  "agent": "build",
  "modelID": "gpt-4o", "providerID": "openai",
  "cost": 0.05,
  "tokens": { "total": 5000, "input": 3000, "output": 2000, "reasoning": 1500,
              "cache": { "read": 0, "write": 0 } },
  "finish": "stop", "error": null
}
```

注意：`message.data.tokens` 是该 message 累计值（含多轮 step），不是单次 LLM 调用的 token。

#### `part` 表（V2，消息子片段）
```
id              TEXT PRIMARY KEY   -- "prt_xxx"
message_id      TEXT NOT NULL FK
session_id      TEXT NOT NULL
time_created    INTEGER NOT NULL
time_updated    INTEGER NOT NULL
data            JSON NOT NULL
```

**Part 类型**：

| type | 用途 | 关键字段 |
|------|------|----------|
| `text` | LLM 输出文本块 | `text`, `time: { start, end? }`, `synthetic?` |
| `reasoning` | 推理/思考过程 | `text`, `time: { start, end? }` |
| `tool` | 工具调用（含结果） | `callID`, `tool`, `state` |
| `step-start` | 一轮 LLM 调用开始 | `snapshot?` |
| `step-finish` | 一轮 LLM 调用结束（含 token 统计） | `reason`, `cost`, `tokens` |
| `subtask` | 子 agent 调度 | `prompt`, `description`, `agent` |
| `compaction` | 上下文压缩事件 | `auto`, `overflow?`, `tail_start_id?` |
| `retry` | 重试 | `attempt`, `error` |
| `file` | 文件引用 | `mime`, `url`, `filename?` |
| `agent` | 用户消息中提到的 agent | `name` |
| `snapshot` | 文件快照引用 | `snapshot` |
| `patch` | 文件变更 | `hash`, `files[]` |

**`tool` part 的 `state` 状态机**：

| status | 含义 | 字段 |
|--------|------|------|
| `pending` | 参数流式接收中 | `input`, `raw` |
| `running` | 执行中 | `input`, `title?`, `time: { start }` |
| `completed` | 成功 | `input`, `output`, `title`, `time: { start, end }`, `attachments?` |
| `error` | 失败 | `input`, `error`, `time: { start, end }` |

**`step-finish` 是 token 统计的核心**（每次 LLM HTTP 调用对应一条）：
```json
{ "type": "step-finish", "reason": "stop", "cost": 0.015,
  "tokens": { "total": 2500, "input": 1500, "output": 1000, "reasoning": 800,
              "cache": { "read": 200, "write": 0 } } }
```

#### `session_message` 表（V1 格式，作为补充）
```
id, session_id (FK), type, time_created, time_updated, data (JSON)
```

`type` 取值：`user | assistant | shell | compaction | agent-switched | model-switched | synthetic`。当 V2 数据缺失时回退使用。

### 2.4 数据关联

```
session (主 agent, parent_id = null)
  ├── message (user) → parts[] (text, file, subtask, agent)
  └── message (assistant) → parts[] (text, reasoning, tool, step-start, step-finish, ...)
       ├── step-start / step-finish: 标记每轮 LLM 调用边界
       ├── tool: 工具调用详情
       └── subtask: 触发子 agent 的记录

session (子 agent, parent_id = 主 session.id)
  └── message (user)  ← 子 agent 收到的 prompt
       └── message (assistant) → parts[...]
```

**查询子 agent 完整链路**：
1. 主 session 的 part 表找 `type = "subtask"` → 拿到 `agent` 名和 `prompt`
2. session 表查 `parent_id = 主 session.id` → 找到子 session
3. 子 session 的 message/part 表 = 子 agent 的完整对话

---

## 三、技术栈

### 3.1 运行时

| 项目 | 选型 | 理由 |
|------|------|------|
| 运行时 | **Bun** | 自带 HTTP server 和 SQLite 驱动，与 opencode 同栈，零 npm install 即可跑 |
| 数据库驱动 | `bun:sqlite` 内置模块 | 只读连接 |
| 语言 | TypeScript | 直接 `bun src/server.ts` 跑，无构建步骤 |
| 前端 | 纯 HTML + CDN | 无构建工具 |

### 3.2 前端 CDN 依赖

| 库 | 用途 | CDN |
|----|------|-----|
| Alpine.js | 交互式 UI | `unpkg.com/alpinejs` |
| Chart.js | 图表 | `cdn.jsdelivr.net/npm/chart.js` |
| Tailwind CSS | 样式 | `cdn.tailwindcss.com` |

### 3.3 npm 依赖（运行时）

| 包 | 用途 |
|----|------|
| `xdg-basedir` | 跨平台数据目录 |

仅一个依赖，目的是与 opencode 路径策略保持一致。

### 3.4 项目结构

```
opencode-opentrace/
├── package.json
├── tsconfig.json
├── README.md
├── DESIGN.md
├── bin/
│   ├── opentrace.bat         # Windows 入口（含探活）
│   └── opentrace.sh          # macOS/Linux 入口（含探活）
├── src/
│   ├── server.ts             # Bun.serve 入口
│   ├── db.ts                 # 路径解析 + 只读连接
│   ├── routes.ts             # 路由分发
│   └── api/
│       ├── sessions.ts       # 会话列表/详情
│       ├── messages.ts       # 消息+parts
│       ├── tree.ts           # 子 agent 树
│       ├── steps.ts          # step 级 token 明细
│       ├── stats.ts          # 全局统计
│       └── projects.ts       # 项目列表
└── public/
    ├── index.html            # 单页应用
    ├── app.js                # Alpine 应用逻辑
    ├── styles.css            # 自定义样式
    └── i18n/
        ├── zh.js             # 中文文案
        └── en.js             # 英文文案
```

---

## 四、API 设计

所有 API 返回 JSON。只读，无 POST/PUT/DELETE。

| 端点 | 用途 |
|------|------|
| `GET /api/_ping` | 健康检查（.bat 探活用） |
| `GET /api/projects` | 项目列表（按 project_id 聚合） |
| `GET /api/sessions` | 会话列表（分页、搜索、project/directory 筛选） |
| `GET /api/sessions/:id` | 单会话详情 |
| `GET /api/sessions/:id/messages` | 会话下所有消息及 parts |
| `GET /api/sessions/:id/children` | 子 agent 会话树 |
| `GET /api/sessions/:id/steps` | 每轮 LLM 调用 token/耗时明细 |
| `GET /api/stats` | 全局统计概览 |
| `GET /` | 静态 HTML |
| `GET /static/*` | 静态资源（JS/CSS/i18n） |

### 4.1 `GET /api/_ping`

**用途**：.bat 启动时探活，判断是否已有实例运行。

**返回**：
```json
{ "ok": true, "version": "0.1.0", "pid": 12345, "startedAt": 1718000000000 }
```

### 4.2 `GET /api/projects`

**用途**：项目列表，用于筛选下拉。

**返回**：
```json
{
  "projects": [
    { "id": "prj_xxx", "directory": "D:/projects/foo", "session_count": 23, "total_cost": 5.2 },
    { "id": "prj_global", "directory": null, "session_count": 4, "total_cost": 0.3 }
  ]
}
```

**SQL**：按 `project_id` 聚合 + 关联 `directory`（取该 project 下任一 session 的 directory，或 `project` 表）。

### 4.3 `GET /api/sessions?search=&limit=50&offset=0&directory=&project_id=`

**返回**：
```json
{
  "sessions": [{
    "id": "ses_xxx", "title": "Fix login bug", "agent": "build",
    "model": { "providerID": "openai", "modelID": "gpt-4o" },
    "cost": 0.15,
    "tokens": { "input": 5000, "output": 3000, "reasoning": 1000, "cache_read": 500, "cache_write": 0 },
    "time_created": 1718000000000,
    "parent_id": null,
    "directory": "D:/projects/myapp",
    "project_id": "prj_xxx",
    "message_count": 12
  }],
  "total": 150, "offset": 0, "limit": 50
}
```

### 4.4 `GET /api/sessions/:id`

完整 session 字段 + `message_count` + `children_count`。

### 4.5 `GET /api/sessions/:id/messages`

返回该 session 的所有 message，每条带其 parts（按 time_created 排序）。结构详见 message/part 表说明。

**SQL**：分别查 message 和 part，JS 层按 message_id 分组挂载。

### 4.6 `GET /api/sessions/:id/children`

子 agent 树，递归 CTE：

```sql
WITH RECURSIVE descendants AS (
  SELECT * FROM session WHERE id = :id
  UNION ALL
  SELECT s.* FROM session s JOIN descendants d ON s.parent_id = d.id
)
SELECT * FROM descendants WHERE id != :id ORDER BY time_created ASC
```

并联表 `part WHERE type = "subtask"` 取 prompt/description。

### 4.7 `GET /api/sessions/:id/steps`

遍历该 session 所有 part，配对 step-start 和 step-finish。每对 = 一次 LLM HTTP 调用。

**返回**：
```json
{
  "steps": [{
    "index": 0, "reason": "tool_calls", "cost": 0.02,
    "tokens": { "input": 1200, "output": 800, "reasoning": 600, "cache": { "read": 0, "write": 0 } },
    "duration_ms": 1500,
    "text_output": "I'll search for the file...",
    "tools_called": ["read", "grep"]
  }]
}
```

### 4.8 `GET /api/stats`

全局统计，可选 `?project_id=` 限定范围。

```json
{
  "total_sessions": 150, "total_cost": 23.45,
  "total_tokens": { "input": 500000, "output": 350000, "reasoning": 120000,
                    "cache_read": 80000, "cache_write": 15000 },
  "model_usage": [{ "model": "gpt-4o", "provider": "openai", "cost": 15.2, "messages": 450 }],
  "top_tools": [{ "name": "read", "count": 1200 }],
  "daily_cost": [{ "date": "2026-06-10", "cost": 2.30, "sessions": 5 }]
}
```

---

## 五、前端设计

### 5.1 整体布局

```
┌──────────────────────────────────────────────────────┐
│ OpenCode OpenTrace        [项目▾] [中/En] [总览][会话][详情] │
├──────────────────────────────────────────────────────┤
│  (当前 Tab 内容)                                      │
└──────────────────────────────────────────────────────┘
```

顶部：
- 项目筛选下拉（"所有项目" / 单个项目）
- 语言切换（中/En）
- Tab 切换

### 5.2 Tab 1：总览

- 顶部统计卡片：总费用 / 总会话 / 总 Token / 子 agent 调用次数
- 中部：每日费用折线图 + 模型用量饼图
- 底部：最近 10 条会话 + Top 10 工具排行

### 5.3 Tab 2：会话列表

- 搜索框（标题/目录）
- 列表项：标题、日期、模型、费用、token、消息数、所属项目
- 分页

### 5.4 Tab 3：会话详情

- **A. 会话信息头**：标题、agent、模型、目录、累计 cost/token
- **B. 子 Agent 树**：递归树形，每节点显示 agent 名、prompt 摘要、cost、token
- **C. 消息时间线**：assistant 消息折叠面板（文本、推理、工具调用表）；subtask part 显示为"→ 调用子 agent" 卡片
- **D. Step 级 Token 表**：Step # | 耗时 | input | output | reasoning | cache | cost | finish reason

---

## 六、多语言支持

### 6.1 设计原则

- 纯前端实现，后端 API 返回纯数据无文案
- 默认从浏览器/系统语言推断；用户可手动切换并记忆
- 仅支持中文（zh）和英文（en）两种语言

### 6.2 语言检测优先级

1. URL 参数 `?lang=zh|en`（显式指定）
2. `localStorage.opentrace.lang`（用户上次选择）
3. `navigator.language`：以 `zh` 开头 → 中文，否则英文
4. fallback：英文

### 6.3 实现

- `public/i18n/zh.js` 和 `en.js` 各导出一个嵌套对象（`nav.overview`、`stats.totalCost` 等）
- Alpine 组件提供 `t(key)` 函数：按点路径取值
- 时间格式用 `Intl.DateTimeFormat(locale)`，数字/货币用 `Intl.NumberFormat(locale)`
- 切换语言后 reactive 重渲染（Alpine 自动）

### 6.4 文案分类

- 导航/Tab 名
- 统计指标名（"总费用"、"总会话"等）
- 表格列名
- 状态/枚举值（"成功"、"失败"、"运行中"等）
- 按钮/操作（"展开"、"折叠"、"搜索"等）
- 空状态/错误提示

不翻译的：模型名、agent 名、工具名、用户输入内容、AI 回复内容、文件路径。

---

## 七、启动方式

### 7.1 探活机制

`.bat` 和 `.sh` 都先 GET `http://localhost:7878/api/_ping`：
- **响应 200**：已有实例在运行 → 直接 `start`/`open` 浏览器，**不重复启动 server**
- **无响应**：启动新 server，再开浏览器

### 7.2 端口冲突 fallback

`server.ts` 启动时若默认端口（7878）被占（且 `_ping` 不是自己——返回非 OpenTrace 响应或 ECONNREFUSED 之外的错误），自动尝试 7879、7880 ... 7888。全部失败则报错退出。

启动成功后在控制台和 `<xdg-state>/opencode/opentrace.json` 里写入实际端口（供 .bat 二次启动时探活准确定位）。

### 7.3 配置

支持以下方式（优先级递减）：
- 命令行：`bun src/server.ts --port 7878`
- 环境变量：`OPENTRACE_PORT=7878`
- 默认：7878

数据库路径同样支持 `OPENCODE_DB` 环境变量覆盖。

### 7.4 Windows .bat

```bat
@echo off
setlocal
set PORT=7878
set INFO_FILE=%LOCALAPPDATA%\opencode\opentrace.json

:: 探活
curl -s -o nul -w "%%{http_code}" http://localhost:%PORT%/api/_ping > nul 2>&1
if %errorlevel%==0 (
  start http://localhost:%PORT%
  exit /b 0
)

:: 启动
cd /d "%~dp0\.."
start http://localhost:%PORT%
bun src/server.ts --port %PORT%
```

### 7.5 macOS / Linux .sh

```bash
#!/bin/bash
set -e
PORT=${OPENTRACE_PORT:-7878}

if curl -s -f http://localhost:$PORT/api/_ping > /dev/null 2>&1; then
  open "http://localhost:$PORT" 2>/dev/null || xdg-open "http://localhost:$PORT"
  exit 0
fi

cd "$(dirname "$0")/.."
(open "http://localhost:$PORT" 2>/dev/null || xdg-open "http://localhost:$PORT") &
exec bun src/server.ts --port $PORT
```

---

## 八、实现注意事项

### 8.1 数据库
- 只读模式 + WAL，busy_timeout 5000
- 三列 JSON 字段（`message.data`、`part.data`、`session_message.data`）需 `JSON.parse()`
- channel db fallback 见 2.1

### 8.2 Token 统计的坑
- `message.data.tokens` 是该 message 累计（多 step 叠加），不是单次 LLM 调用
- `session` 表 `tokens_*` 列也是累计（opencode 用投影器实时物化）
- 单次 LLM 调用 token 必须从 `part` 表 `step-finish` 取
- V1（`session_message`）和 V2（`message` + `part`）可能并存，优先 V2

### 8.3 子 Agent 追踪
- 数据库级：`session.parent_id`
- 消息级：`part.type = "subtask"`（含 prompt/description）
- 完整视图需同时查两者

### 8.4 性能
- session 数量可能数百到数千，列表必须分页
- messages API 一次返回该 session 全部消息和 parts，不分页（单 session 一般百条内）
- `/api/stats` 在大数据量下可能慢，前端异步加载、加 loading

### 8.5 耗时估算
- message 级：`time.completed - time.created`
- step 级：相邻 step-start 与 step-finish 时间差；若无 step-start，回退到 message.created
- 工具级：`tool.state.time.end - tool.state.time.start`

### 8.6 CORS
默认监听 localhost，无需 CORS。如需外部访问，仅允许 `localhost`/`127.0.0.1`。

### 8.7 退出清理
- `process.on("SIGINT" | "SIGTERM" | "exit")` 关闭 sqlite 连接，删除 opentrace.json info 文件
- Bun.serve 自带优雅停机

---

## 九、后续可扩展（不在 v0.1 范围）

- 解析 `OPENCODE_DIRECT_TRACE` 日志，补充原始 HTTP 请求/响应
- 导出 CSV/JSON
- session 对比功能
- 实时监听新 session（需 fs watch + WAL 增量读取）
- 更多语言（日文/韩文等）
- 主题切换（暗色模式）
