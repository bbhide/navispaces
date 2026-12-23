#!/usr/bin/env bash
# Proposed nightly job for `rerarating` (copy it there with extract_v1.sql; nothing installs it).
# Writes each view as newline-delimited JSON plus manifest.json.
#   DATABASE_URL=... ./export.sh /path/to/out
#   PSQL="docker exec -i rera-postgres psql -U rera -d rera" ./export.sh /path/to/out
set -euo pipefail

out="${1:?usage: export.sh <output-dir>}"
files="phases buildings unit_mix possession_revisions progress prices locality_prices"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

if [ -n "${PSQL:-}" ]; then read -r -a psql_cmd <<<"$PSQL"; else psql_cmd=(psql "${DATABASE_URL:?set DATABASE_URL or PSQL}"); fi

order() {
  case "$1" in
    phases) echo "t.registration_no" ;;
    buildings) echo "t.registration_no, t.building_name" ;;
    unit_mix) echo "t.registration_no, t.unit_type, t.is_residential" ;;
    possession_revisions) echo "t.registration_no, t.seq" ;;
    progress) echo "t.registration_no" ;;
    prices) echo "t.registration_no, t.quarter" ;;
    locality_prices) echo "t.scope_kind, t.scope_key, t.quarter" ;;
  esac
}

# One read-only transaction, so every file is the same moment. Marker lines split the stream.
{
  echo "begin transaction isolation level repeatable read read only;"
  echo "set local statement_timeout = '${STMT_TIMEOUT:-15min}';"
  for f in $files; do
    echo "select '@@${f}';"
    # PRELUDE (export-local.sh) stands in for the views where they cannot be created.
    printf '%s select row_to_json(t) from navispaces_extract_v1_%s t order by %s;\n' "${PRELUDE:-}" "$f" "$(order "$f")"
  done
  echo "commit;"
} | "${psql_cmd[@]}" -X -q -A -t -v ON_ERROR_STOP=1 >"$tmp/all"

for f in $files; do : >"$tmp/$f.ndjson"; done
awk -v d="$tmp" '/^@@/ { file = d "/" substr($0, 3) ".ndjson"; next } /^\{/ { print > file }' "$tmp/all"

sha() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
{
  printf '{\n  "extract": "navispaces_extract",\n  "version": 1,\n  "generated_at": "%s",\n  "synthetic": false,\n  "files": [\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  sep=""
  for f in $files; do
    printf '%s    {"name": "%s.ndjson", "rows": %d, "sha256": "%s"}' "$sep" "$f" "$(wc -l <"$tmp/$f.ndjson")" "$(sha "$tmp/$f.ndjson")"
    sep=$',\n'
  done
  printf '\n  ]\n}\n'
} >"$tmp/manifest.json"

# The manifest moves last: a reader that sees it has the files it describes.
mkdir -p "$out"
rm -f "$out/manifest.json"
for f in $files; do mv "$tmp/$f.ndjson" "$out/"; done
mv "$tmp/manifest.json" "$out/"
echo "export.sh: wrote $out ($(wc -l <"$out/phases.ndjson" | tr -d ' ') phases)"
