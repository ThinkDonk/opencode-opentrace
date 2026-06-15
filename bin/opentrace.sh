#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."

# Add common bun install paths to PATH
export PATH="$HOME/.bun/bin:$PATH"

# Check if bun is available, install if not
if ! command -v bun > /dev/null 2>&1; then
  echo "[opentrace] bun not found, installing..."
  curl -fsSL https://bun.sh/install | bash
  if [ $? -ne 0 ]; then
    echo "[opentrace] failed to install bun. Please install manually from https://bun.sh"
    exit 1
  fi
  # Refresh PATH after install
  export PATH="$HOME/.bun/bin:$PATH"
  if ! command -v bun > /dev/null 2>&1; then
    echo "[opentrace] bun installed but still not in PATH. Please restart this script."
    exit 1
  fi
  echo "[opentrace] bun installed successfully."
fi

# Probe function: check if opentrace is running on a given port
probe_port() {
  local port="$1"
  curl --max-time 1 -fsS "http://127.0.0.1:$port/api/_ping" > /dev/null 2>&1
}

# Open browser function (prefer xdg-open, fallback to open)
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

# Check if an instance is already running (probe 7878..7888)
for port in 7878 7879 7880 7881 7882 7883 7884 7885 7886 7887 7888; do
  if probe_port "$port"; then
    echo "[opentrace] already running on port $port"
    open_url "http://127.0.0.1:$port"
    exit 0
  fi
done

# Start bun server in background
echo "[opentrace] starting server..."
bun src/server.ts &
SERVER_PID=$!

# Poll until ready (max 20 x 500ms = 10s)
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

# Open browser after successful start
echo "[opentrace] running on port $READY_PORT (pid $SERVER_PID)"
open_url "http://127.0.0.1:$READY_PORT"
wait "$SERVER_PID"
