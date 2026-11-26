@echo off
cd /d %~dp0
if not exist backend\node_modules call npm --prefix backend install
if not exist frontend\node_modules call npm --prefix frontend install
if not exist frontend\dist call npm --prefix frontend run build
echo Open http://localhost:5000
call npm --prefix backend start
