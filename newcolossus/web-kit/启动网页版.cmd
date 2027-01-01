@echo off
setlocal
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0start-web.ps1" %*
if errorlevel 1 (
  echo Launch failed. Install Edge or Chrome, or set NC_WEB_BROWSER to its executable.
  if "%~1"=="" pause
  exit /b 1
)
exit /b 0
