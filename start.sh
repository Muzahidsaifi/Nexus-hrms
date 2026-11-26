#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
[ -d backend/node_modules ] || npm --prefix backend install
[ -d frontend/node_modules ] || npm --prefix frontend install
[ -d frontend/dist ] || npm --prefix frontend run build
echo "Open http://localhost:5000"
npm --prefix backend start
