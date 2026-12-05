#!/usr/bin/env bash
# Starts a throw-away local PostgreSQL 16 cluster in ./.data/pg (no Docker needed).
# Usage: pnpm db:local [stop]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.data/pg"
PORT="${PGPORT:-5432}"
BIN="$(dirname "$(command -v pg_ctl 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/pg_ctl 2>/dev/null | sort -V | tail -1)")"
if [ ! -x "$BIN/pg_ctl" ]; then echo "PostgreSQL binaries not found. Install PostgreSQL 16 or use docker compose." >&2; exit 1; fi

run() { if [ "$(id -u)" = "0" ]; then runuser -u postgres -- "$@"; else "$@"; fi; }

if [ "${1:-}" = "stop" ]; then run "$BIN/pg_ctl" -D "$DATA" stop -m fast; exit 0; fi

mkdir -p "$DATA"
if [ "$(id -u)" = "0" ]; then chown -R postgres:postgres "$ROOT/.data"; fi
if [ ! -f "$DATA/PG_VERSION" ]; then
  run "$BIN/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 >/dev/null
  echo "listen_addresses = 'localhost'" >> "$DATA/postgresql.conf"
  echo "port = $PORT" >> "$DATA/postgresql.conf"
  echo "unix_socket_directories = '/tmp'" >> "$DATA/postgresql.conf"
fi
if ! run "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  run "$BIN/pg_ctl" -D "$DATA" -l "$ROOT/.data/postgres.log" -w start >/dev/null
fi
for db in mintora mintora_test; do
  run "$BIN/psql" -h localhost -p "$PORT" -U postgres -tc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 \
    || run "$BIN/psql" -h localhost -p "$PORT" -U postgres -c "CREATE DATABASE $db" >/dev/null
done
echo "PostgreSQL running on localhost:$PORT (databases: mintora, mintora_test)"
