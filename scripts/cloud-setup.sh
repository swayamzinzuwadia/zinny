#!/usr/bin/env bash
# npm run cloud:setup -- [agent] [port]
#
# Gets a cloud session (or any fresh Linux box with Postgres 16 installed) ready to build
# and test Zinny. Safe to run again: every step checks before it acts.
#   1. starts the local Postgres cluster if it is down,
#   2. creates the admin role agent:setup expects (zinny_owner) if it is missing,
#   3. installs node packages if node_modules is missing or older than the lockfile,
#   4. runs agent:setup, which creates this agent's dev and test databases and .env.local.
#
# The databases live only in the container. Nothing here touches Supabase, Vercel or any
# hosted database.
set -euo pipefail

AGENT="${1:-lead}"
PORT="${2:-3100}"
cd "$(dirname "$0")/.."

if ! pg_isready -q -h localhost -p 5432; then
  echo "Starting Postgres."
  if command -v pg_ctlcluster >/dev/null; then
    CLUSTER="$(pg_lsclusters -h | awk 'NR==1 {print $1" "$2}')"
    # shellcheck disable=SC2086
    pg_ctlcluster $CLUSTER start
  else
    service postgresql start
  fi
  for _ in $(seq 1 30); do pg_isready -q -h localhost -p 5432 && break; sleep 1; done
fi
pg_isready -h localhost -p 5432

as_postgres() {
  if [ "$(id -u)" = "0" ]; then su postgres -c "$1"; else sudo -u postgres bash -c "$1"; fi
}
if ! as_postgres "psql -tAc \"select 1 from pg_roles where rolname = 'zinny_owner'\"" | grep -q 1; then
  echo "Creating the local admin role zinny_owner."
  as_postgres "psql -qc \"create role zinny_owner login superuser createdb password 'zinny'\""
fi

if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "Installing packages."
  npm ci --no-audit --no-fund
fi

npm run agent:setup -- "$AGENT" "$PORT"
