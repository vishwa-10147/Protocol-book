@echo off
cd /d "%~dp0"
echo Starting Protocol Book...
py -3 server.py
if errorlevel 1 python server.py
pause
