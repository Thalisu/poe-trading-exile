#!/usr/bin/env bash
# Usage: prod-seed.sh pull|load|all
#   pull  dump production public-schema data into supabase/seed/prod.sql
#   load  reset the local database and load that snapshot into it
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
snapshot="$root/supabase/seed/prod.sql"
project_id="$(sed -nE 's/^project_id = "(.*)"/\1/p' "$root/supabase/config.toml")"
container="supabase_db_${project_id}"

pull() {
  if [[ -z "${MIGRATIONS_DATABASE_URL:-}" ]]; then
    set -a
    # shellcheck disable=SC1091
    . "$root/.env.production"
    set +a
  fi
  mkdir -p "$(dirname "$snapshot")"
  # The migrations role owns the tables, so the dump sees every row regardless of RLS.
  supabase db dump --remote="$MIGRATIONS_DATABASE_URL" --data-only --use-copy --schema public -f "$snapshot"
  ls -lh "$snapshot"
}

load() {
  [[ -f "$snapshot" ]] || { echo "No snapshot at $snapshot, run: pnpm db:seed:pull" >&2; exit 1; }
  (cd "$root" && supabase db reset)
  # The CLI seeder rejects COPY FROM stdin and single-row INSERTs take >10 min for item_history,
  # so the snapshot is streamed into psql inside the local db container instead.
  docker exec -i "$container" psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 --single-transaction < "$snapshot"
  docker exec "$container" psql -U postgres -d postgres -q -c "set client_min_messages = error" -c "vacuum analyze"
  docker exec "$container" psql -U postgres -d postgres -At -F ' ' -c \
    "select relname, n_live_tup from pg_stat_user_tables where schemaname = 'public' order by relname"
}

case "${1:-all}" in
  pull) pull ;;
  load) load ;;
  all) pull; load ;;
  *) echo "Usage: $0 pull|load|all" >&2; exit 1 ;;
esac
