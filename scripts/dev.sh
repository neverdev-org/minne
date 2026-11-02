#!/usr/bin/env bash
# Start (or restart) the local dev stack: Postgres (compose), API (watch, :4301), web (Vite, :4300).
# Logs go to ./data/logs. Usage: scripts/dev.sh [start|stop|status|logs]
set -euo pipefail
cd "$(dirname "$0")/.."
LOG_DIR="data/logs"; mkdir -p "$LOG_DIR"
PID_DIR="data/pids"; mkdir -p "$PID_DIR"

stop_one() {
  # Each service runs in its own session (setsid) so stopping it kills the whole
  # tree: npm → nest/vite → the node child that actually holds the port. Killing
  # only the wrapper left orphaned watchers that grabbed the next free ports.
  local name="$1" pidfile="$PID_DIR/$1.pid"
  if [[ -f "$pidfile" ]]; then
    local pid; pid=$(cat "$pidfile")
    if kill -0 "$pid" 2>/dev/null; then
      kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
      for _ in 1 2 3 4 5; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
      kill -KILL -- "-$pid" 2>/dev/null || true
    fi
    rm -f "$pidfile"
    echo "stopped $name"
  fi
}

start_one() {
  local name="$1"; shift
  stop_one "$name"
  setsid nohup "$@" >"$LOG_DIR/$name.log" 2>&1 < /dev/null &
  echo $! >"$PID_DIR/$name.pid"
  echo "started $name (pid $!) → $LOG_DIR/$name.log"
}

case "${1:-start}" in
  start)
    # Bring up the local Dex issuer too when .env points OIDC_ISSUER_URL at <frontend>/dex.
    services=(db)
    if [[ -f .env ]] && grep -Eq '^OIDC_ISSUER_URL=.*/dex/?\s*$' .env; then
      frontend=$(grep -E '^FRONTEND_BASE_URL=' .env | tail -1 | cut -d= -f2- | tr -d '[:space:]')
      mkdir -p data/dex
      sed "s|\${FRONTEND_BASE_URL}|${frontend:-http://localhost:4300}|g" \
        deploy/dev/dex.template.yml > data/dex/config.yml
      services+=(dex)
    fi
    docker compose --profile oidc up -d "${services[@]}" >/dev/null
    npm run build -w @minne/core >/dev/null
    npm run db:migrate -w @minne/api
    start_one api npm run start:dev -w @minne/api
    start_one web npm run dev -w @minne/web
    ;;
  stop)
    stop_one api; stop_one web
    docker compose --profile oidc stop dex >/dev/null 2>&1 || true
    ;;
  status)
    for n in api web; do
      if [[ -f "$PID_DIR/$n.pid" ]] && kill -0 "$(cat "$PID_DIR/$n.pid")" 2>/dev/null; then echo "$n: running"; else echo "$n: stopped"; fi
    done
    docker compose ps
    ;;
  logs)
    tail -n 50 -f "$LOG_DIR"/*.log
    ;;
  *) echo "usage: $0 [start|stop|status|logs]"; exit 1;;
esac
