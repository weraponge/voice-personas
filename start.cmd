@echo off
rem Double-click to open this app in your browser.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 8800
if errorlevel 1 pause
