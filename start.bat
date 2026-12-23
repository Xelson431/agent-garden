@echo off
setlocal
cd /d "%~dp0" || exit /b 1

where node >nul 2>nul
if errorlevel 1 goto no_node

node -e "process.exit(Number(process.versions.node.split('.')[0]) < 20 ? 1 : 0)"
if errorlevel 1 goto old_node

if exist node_modules\ goto run
echo Installing dependencies...
call npm install --no-audit --no-fund
if errorlevel 1 goto fail

:run
node "scripts\start.mjs" %*
set "status=%errorlevel%"
exit /b %status%

:no_node
echo Agent Garden needs Node.js 20+. Install it from https://nodejs.org and run start.bat again.
exit /b 1

:old_node
echo Agent Garden needs Node.js 20+ but an older version was found. Install Node.js 20+ from https://nodejs.org and run start.bat again.
exit /b 1

:fail
exit /b %errorlevel%
