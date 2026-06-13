# OpenCode OpenTrace - 集成测试清单

> 给主开发者用：所有功能都已写完并通过 tsc 静态检查，下面这些点请人工验证。

## 启动测试

- [ ] **首次启动（Windows）**：双击 `bin\opentrace.bat`
  - 预期：浏览器自动打开 http://127.0.0.1:7878，看到 OpenCode OpenTrace 页面
  - 关注：日志是否有错误、页面 banner 是否报错

- [ ] **首次启动（Linux/macOS）**：`bash bin/opentrace.sh`
  - 预期：同上

- [ ] **重复启动探活**：保持上一个实例运行，再双击 .bat 一次
  - 预期：日志显示 "already running on port 7878"，浏览器开了新 tab，未启动第二个 bun 进程

- [ ] **端口 fallback**：占用 7878（比如 `python -m http.server 7878`），启动 .bat
  - 预期：bun 自动用 7879，state 文件 port=7879

- [ ] **环境变量端口**：`OPENTRACE_PORT=9000 bun src/server.ts`
  - 预期：从 9000 起算

## 数据库测试

- [ ] **默认路径**：直接启动，看 console 是否打印类似 `[db] opened C:\Users\admin\.local\share\opencode\opencode.db (source: standard)`
- [ ] **自定义路径**：`OPENCODE_DB=/some/other/opencode.db bun src/server.ts`，应使用此路径，console 显示 source: env
- [ ] **路径不存在**：把 OPENCODE_DB 指向不存在的文件，应启动失败并打印清晰错误信息

## API 端点测试（curl）

逐个跑，预期返回 200 + JSON 结构：

- [ ] `curl http://127.0.0.1:7878/api/_ping`
  - 字段：ok/name/version/pid/startedAt
- [ ] `curl http://127.0.0.1:7878/api/projects`
  - 数组，每条含 id/worktree/session_count/total_cost
- [ ] `curl "http://127.0.0.1:7878/api/sessions?limit=5"`
  - sessions 数组，每条含 id/title/agent/model/cost/tokens
- [ ] `curl "http://127.0.0.1:7878/api/sessions?search=test"`
  - 应返回标题或目录含 "test" 的会话
- [ ] `curl "http://127.0.0.1:7878/api/sessions?parent_only=true&limit=3"`
  - 都是 parent_id 为 null 的根会话
- [ ] `curl http://127.0.0.1:7878/api/sessions/<某个真实 ID>`
  - 单 session 含 children_count
- [ ] `curl http://127.0.0.1:7878/api/sessions/<某个真实 ID>/messages`
  - messages 数组，每条含 parts 子数组
- [ ] `curl http://127.0.0.1:7878/api/sessions/<某个真实 ID>/children`
  - tree 嵌套结构，含 depth
- [ ] `curl http://127.0.0.1:7878/api/sessions/<某个真实 ID>/steps`
  - steps 数组，每条含 duration_ms / cost / tokens
- [ ] `curl http://127.0.0.1:7878/api/stats`
  - 含 totals/subagent_calls/model_usage/daily_cost/top_tools
- [ ] `curl "http://127.0.0.1:7878/api/stats?project_id=<某个真实 ID>"`
  - 数据应只反映该项目

错误情况:

- [ ] `curl http://127.0.0.1:7878/api/sessions/nonexistent` → 404
- [ ] `curl http://127.0.0.1:7878/api/wrong` → 404 JSON

## 前端 UI 测试

### 总览 Tab

- [ ] 4 张统计卡片显示数字（不是 NaN/undefined）
- [ ] 折线图（最近 30 天费用）渲染，X 轴日期、Y 轴数字
- [ ] 饼图（模型分布）渲染，hover 显示工具提示
- [ ] Top tools 表格有数据
- [ ] 项目下拉切换：选某项目后，所有图表/统计应改变（重渲染 Chart 实例不报错）
- [ ] 切换语言后，所有文案、图表 label 都翻译

### 会话列表 Tab

- [ ] 默认显示前 50 条会话，按时间倒序
- [ ] 搜索框输入关键词后会话列表刷新
- [ ] 项目筛选下拉切换有效
- [ ] parent_only 复选框切换有效
- [ ] 分页上一页/下一页按钮工作
- [ ] 点击行打开详情 Tab

### 会话详情 Tab

- [ ] 信息头显示标题/agent/模型/时间/费用/tokens
- [ ] 子 agent 树：如果有 children，递归展示，点节点跳转
- [ ] 消息时间线：user/assistant 区分，parts 按 type 渲染（text/reasoning/tool/step-*）
- [ ] tool part 的 input/output JSON 折叠/展开
- [ ] Steps 表显示每步耗时/原因/cost
- [ ] 父会话链接（如有）能跳转回父详情

### 通用

- [ ] 顶部右上角语言切换 → 中英文切换 → 刷新页面后语言记忆生效
- [ ] 网络错误（手动断网）→ 红色 error banner 显示，可点击关闭
- [ ] 移动端宽度（< 768px）布局不爆掉

## 退出与重启

- [ ] Ctrl+C 关 server → console 打印 shutdown 日志，state 文件被删除
- [ ] kill -9（暴力杀）→ state 文件残留，但下次启动 .bat 探活会发现端口已不响应，自动重启 bun

## 已知限制（不算 bug）

- step-finish.cost 字段在某些 opencode 版本里恒为 0（用 session.cost 看总费用）
- 旧版本 opencode 可能用 V1 schema（session_message 表），当前代码只读 V2（message + part），V1 数据不显示
- 一次显示最多 500 条会话（limit 上限），更多需要分页
- 子 agent 树 CTE 限制深度 20 防止环引用
