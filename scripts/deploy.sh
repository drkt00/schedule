#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() {
  printf "[deploy] %s\n" "$1"
}

log "Installing frontend dependencies"
cd "$ROOT_DIR/frontend"
npm install --no-audit --no-fund
log "Building frontend"
npm run build

log "Installing backend dependencies"
cd "$ROOT_DIR/backend"
npm install --no-audit --no-fund
log "Building backend"
npm run build

log "Build complete. You can now restart the «Мій розклад» service."
