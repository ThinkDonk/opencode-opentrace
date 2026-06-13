#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."

# 检查 bun 是否可用
if ! command -v bun > /dev/null 2>&1; then
  echo "[opentrace] bun not found in PATH. Install from https://bun.sh"
  exit 1
fi

# 探活函数：检查指定端口是否有 opentrace 实例
probe_port() {
  local port="$1"
  curl --max-time 1 -fsS "http://127.0.0.1:$port/api/_ping" > /dev/null 2>&1
}

# 打开浏览器函数（优先 xdg-open，其次 open）
open_url() {
  local url="$1"
  if command -v xdg-open > /dev/null 2>&1; then
    xdg-open "$url" > /dev/null 2>&1 &
  elif command -v open > /dev/null 2>&1; then
    open "$url"
  else
    echo "[opentrace] please open $url in your browser"
  fi
}

# 检查是否已有实例在运行（逐一探活 7878..7888）
for port in 7878 7879 7880 7881 7882 7883 7884 7885 7886 7887 7888; do
  if probe_port "$port"; then
    echo "[opentrace] already running on port $port"
    open_url "http://127.0.0.1:$port"
    exit 0
  fi
done

# 启动 bun 后台进程
echo "[opentrace] starting server..."
bun src/server.ts &
SERVER_PID=$!

# 轮询等待启动完成（最多 20 次 x 500ms = 10 秒）
READY_PORT=""
for i in $(seq 1 20); do
  for port in 7878 7879 7880 7881 7882 7883 7884 7885 7886 7887 7888; do
    if probe_port "$port"; then
      READY_PORT="$port"
      break 2
    fi
  done
  sleep 0.5
done

if [ -z "$READY_PORT" ]; then
  echo "[opentrace] server failed to start within 10s"
  kill "$SERVER_PID" 2> /dev/null || true
  exit 1
fi

# 启动成功后打开浏览器
echo "[opentrace] running on port $READY_PORT (pid $SERVER_PID)"
open_url "http://127.0.0.1:$READY_PORT"
wait "$SERVER_PID"
