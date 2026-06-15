@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0\.."

REM Add common bun install paths to PATH
set PATH=%PATH%;%USERPROFILE%\.bun\bin

REM Check if bun is available
where bun >nul 2>&1
if %errorlevel% equ 0 goto :bun_found

REM bun not found, try to install
echo [opentrace] bun not found, installing...
powershell -c "irm bun.sh/install.ps1|iex"
if %errorlevel% neq 0 (
  echo [opentrace] failed to install bun. Please install manually from https://bun.sh
  pause
  endlocal
  exit /b 1
)
REM Refresh PATH after install
set PATH=%PATH%;%USERPROFILE%\.bun\bin
where bun >nul 2>&1
if %errorlevel% neq 0 (
  echo [opentrace] bun installed but still not in PATH. Please restart this script.
  pause
  endlocal
  exit /b 1
)
echo [opentrace] bun installed successfully.

:bun_found
REM Probe existing instance on ports 7878..7888
set FOUND_PORT=
for /L %%P in (7878,1,7888) do (
  if not defined FOUND_PORT (
    curl --max-time 1 -s "http://127.0.0.1:%%P/api/_ping" >nul 2>&1
    if !errorlevel! equ 0 set FOUND_PORT=%%P
  )
)

if not defined FOUND_PORT goto :start_server

echo [opentrace] already running on port !FOUND_PORT!
start "" "http://127.0.0.1:!FOUND_PORT!"
pause
endlocal
exit /b 0

:start_server
REM Start bun server in background
echo [opentrace] starting server...
start "" /B bun src/server.ts

REM Poll until ready (max 20 x 500ms = 10s)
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

if defined READY_PORT goto :server_ready

echo [opentrace] server failed to start within 10s
pause
endlocal
exit /b 1

:server_ready
echo [opentrace] running on port !READY_PORT!
start "" "http://127.0.0.1:!READY_PORT!"
endlocal
pause
