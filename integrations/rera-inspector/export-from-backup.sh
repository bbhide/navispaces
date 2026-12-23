#!/usr/bin/env bash
# The extract from the local RERA Inspector database plus the detail filings in one of its backups, for when the local
# copy has been stripped of them. Reads both and writes to neither: they meet in a scratch database in another
# container, which is dropped at the end. Filings are kept only for registrations inside the extract's filter.
# Where both hold a filing, the local one wins, unless reading it had failed (ok = false). `read_at` is the backup's date for a filing taken from it.
#   ./export-from-backup.sh <backup.dump> <output-dir>
#   SCRATCH=<container> SCRATCH_USER=postgres   where to build it: any Postgres 16 container of your own
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dump="${1:?usage: export-from-backup.sh <backup.dump> <output-dir>}"
out="${2:?usage: export-from-backup.sh <backup.dump> <output-dir>}"
scratch="${SCRATCH:-navispaces-test-pg}"
user="${SCRATCH_USER:-postgres}"
db="rera_extract_$$"
apis="getProjectAndAssociatedPromoterDetails getProjectGeneralDetailsByProjectId getProjectCurrentStatus getUploadedDocuments getMigratedDocuments getProjectPreviousExtensionDetails getBuildingWingUnitSummary getProjectBuildingWingsFloorUnit"
tables="projects project_details project_enrichment project_group_member project_group_catalog project_brand promoter_brand promoter_brand_catalog project_geo pin_audit project_score project_sales_velocity project_progress project_price_stats locality_price_index"

run() { docker exec -i "$scratch" psql -X -q -v ON_ERROR_STOP=1 -U "$user" -d "$db" "$@"; }
tmp="$(mktemp -d)"
docker exec "$scratch" createdb -U "$user" "$db"
trap 'rm -rf "$tmp"; docker exec "$scratch" dropdb -U "$user" --force "$db"' EXIT

args=""
for t in $tables; do args="$args -t public.$t"; done
docker exec rera-postgres sh -c "pg_dump -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" --no-owner --no-privileges --section=pre-data --section=data $args" | run -o /dev/null
run <"$here/extract_v1.sql"
run -At -c "select project_id from navispaces_extract_v1_scope" >"$tmp/ids"

# Rows of one table of the backup, for the registrations in the filter, as COPY text. The first column is project_id.
rows() { # <table> <column list> <allowed third columns, or empty>
  docker exec -i "$scratch" pg_restore -f - -a -t "$1" <"$dump" | awk -v ids="$tmp/ids" -v want="COPY public.$1 ($2) FROM stdin;" -v apis="$3" '
    BEGIN { FS = "\t"; while ((getline id < ids) > 0) keep[id] = 1; n = split(apis, a, " "); for (i = 1; i <= n; i++) api[a[i]] = 1 }
    /^COPY / { if ($0 != want) { print "export-from-backup.sh: the backup has other columns: " $0 > "/dev/stderr"; exit 1 } on = 1; next }
    /^\\\.$/ { on = 0 }
    on && ($1 in keep) && (n == 0 || ($3 in api))'
}
details="project_id, endpoint, api_name, http_status, ok, message, payload, fetched_at"
enriched="project_id, status, user_profile_id, endpoints_ok, endpoints_err, error, enriched_at, updated_at"
run -c "create table old_details (like project_details)" -c "create table old_enrichment (like project_enrichment)"
rows project_details "$details" "$apis" | run -c "\\copy old_details($details) from pstdin"
rows project_enrichment "$enriched" "" | run -c "\\copy old_enrichment($enriched) from pstdin"
run <<'SQL'
insert into project_details select * from old_details o
 where not exists (select 1 from project_details d where d.project_id = o.project_id and d.api_name = o.api_name and d.ok);
insert into project_enrichment select * from old_enrichment o
 where not exists (select 1 from project_enrichment e where e.project_id = o.project_id);
create index on project_details (project_id, api_name);
analyze;
SQL
PSQL="docker exec -i $scratch psql -U $user -d $db" "$here/export.sh" "$out"
