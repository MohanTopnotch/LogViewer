@echo off
cd /d "%~dp0"
echo Starting EVAMS Log Agent on port 4103...
node agent/server.js --config agent-evams.config.json
pause

