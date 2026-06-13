@echo off
setlocal enabledelayedexpansion
pushd "%~dp0\.."

REM 检查 bun 是否可用
where bun >nul 2>&1
if errorlevel 1 (
  echo [opentrace] bun not found in PATH. Install from https://bun.sh
  popd
  exit /b 1
)

REM 检查是否已有实例在运行（逐一探活 7878..7888）
set FOUND_PORT=
for /L %%P in (7878,1,7888) do (
  if not defined FOUND_PORT (
    curl --max-time 1 -s "http://127.0.0.1:%%P/api/_ping" >nul 2>&1
    if !errorlevel! equ 0 set FOUND_PORT=%%P
  )
)

if defined FOUND_PORT (
  echo [opentrace] already running on port !FOUND_PORT!
  start "" "http://127.0.0.1:!FOUND_PORT!"
  popd
  exit /b 0
)

REM 启动 bun 后台进程
echo [opentrace] starting server...
start "opentrace" /B bun src/server.ts

REM 轮询等待启动完成（最多 20 次 x 500ms = 10 秒）
set READY_PORT=
for /L %%i in (1,1,20) do (
  if not defined READY_PORT (
    for /L %%P in (7878,1,7888) do (
      if not defined READY_PORT (
        curl --max-time 1 -s "http://127.0.0.1:%%P/api/_ping" >nul 2>&1
        if !errorlevel! equ 0 set READY_PORT=%%P
      )
    )
    if not defined READY_PORT timeout /t 1 /nobreak >nul
  )
)

if not defined READY_PORT (
  echo [opentrace] server failed to start within 10s
  popd
  exit /b 1
)

REM 启动成功后打开浏览器
echo [opentrace] running on port !READY_PORT!
start "" "http://127.0.0.1:!READY_PORT!"
popd
endlocal
