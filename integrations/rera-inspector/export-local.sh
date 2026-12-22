#!/usr/bin/env bash
# Exports from the local RERA Inspector container without creating anything in it: the views in extract_v1.sql
# are turned into WITH clauses of read-only queries. Output goes to the git-ignored .data/rera-extract/.
#   ./export-local.sh [output-dir]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

cat >"$tmp/psql" <<'PSQL'
#!/bin/sh
# export.sh's psql flags are replaced by the ones here; SQL arrives on stdin.
{ echo "set default_transaction_read_only = on; set statement_timeout = '120s';"; cat; } |
  docker exec -i rera-postgres sh -c 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
PSQL
chmod +x "$tmp/psql"

prelude="with $(awk '
  /^[[:space:]]*--/ { next }
  /^create or replace view / { printf "%s%s as (\n", (n++ ? ",\n" : ""), $5; next }
  { if (sub(/;[[:space:]]*$/, "")) { print; print ")" } else print }
' "$here/extract_v1.sql")"

PSQL="$tmp/psql" PRELUDE="$prelude" STMT_TIMEOUT=120s "$here/export.sh" "${1:-$here/../../.data/rera-extract}"
