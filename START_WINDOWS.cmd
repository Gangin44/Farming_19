@echo off
setlocal
cd /d "%~dp0"
if not exist "package-lock.json" goto missing
where node.exe >nul 2>&1
if errorlevel 1 goto node
where npm.cmd >nul 2>&1
if errorlevel 1 goto node
node -e "const [m,n]=process.versions.node.split('.').map(Number);process.exit(m===24||(m===22&&n>=17)?0:1)"
if errorlevel 1 goto node
set NEXT_TELEMETRY_DISABLED=1
echo [1/4] Checking project dependencies...
if exist "node_modules\.bin\next.cmd" if exist "node_modules\.bin\playwright.cmd" goto setup
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto error
:setup
echo [2/4] Preparing .env.local and checking settings...
call npm.cmd run setup
if errorlevel 1 goto error
echo [3/4] Preparing Chromium for local tests...
call node_modules\.bin\playwright.cmd install chromium
if errorlevel 1 echo Browser setup failed. Retry npx.cmd playwright install chromium before UI tests.
echo [4/4] Open http://localhost:3000 in a browser. Stop the server with Ctrl+C.
call npm.cmd run dev -- --hostname localhost --port 3000
if errorlevel 1 goto error
exit /b 0
:node
echo Install Node.js 24 with npm and reopen this file.
goto error
:missing
echo Extract the complete ZIP before running this file.
:error
echo Check README.md and docs\SETUP.md for manual setup steps.
pause
exit /b 1
