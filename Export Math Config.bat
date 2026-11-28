@echo off
rem Cash-Collect-Proto: writes math\cashcollect.config.json from the math workbook
rem (math\CashCollect.xlsm if it exists, otherwise math\CashCollect.xlsx).
title Cash-Collect-Proto - Export Math Config
cd /d "%~dp0"
rem --- Check Node.js is installed and new enough (Vite 8 needs 20.19+ or 22.12+) ---
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed, or this window can't find it.
  echo  Install the LTS version from https://nodejs.org, accept the defaults,
  echo  then run this file again.
  echo.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)"
if errorlevel 1 (
  echo.
  echo  Your Node.js is too old. Install the current LTS version from https://nodejs.org
  echo  and run this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo First run: installing packages...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)
echo.
echo  Exporting the math workbook. SAVE YOUR CHANGES IN EXCEL FIRST:
echo  the export reads the saved file, so unsaved edits are not included.
echo  (The workbook can stay open in Excel.)
echo.
call npm run export-config
if errorlevel 1 (
  echo.
  echo  Export failed. Nothing was written. Fix the problems listed above in the
  echo  workbook, save it, and run this again.
  echo.
  pause
  exit /b 1
)
echo.
echo  Done. A running prototype reloads by itself; "Run Simulation.bat" now uses the new math.
echo.
pause
