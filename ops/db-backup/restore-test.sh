#!/usr/bin/env bash
# Teste real de restauração: para cada alvo, baixa do R2 o backup mais recente, confere o SHA-256
# de cada parte e do arquivo inteiro, descriptografa com a identidade age, restaura num PostgreSQL 17
# descartável dentro do container e compara a contagem exata de linhas de cada tabela com o
# manifesto (contado no mesmo snapshot do dump). Qualquer diferença => falha.
# Pré-SQL opcional por alvo (ex.: roles/extensões stub do Supabase): RESTORE_PRESQL_<ALVO>.
set -euo pipefail
cd "$(dirname "$0")"
. ./lib.sh

require_env BACKUP_TARGETS R2GW_URL R2GW_TOKEN AGE_IDENTITY

PGLOCAL="$(mktemp -d)"
ID_FILE="$(mktemp)"
chmod 600 "$ID_FILE"
printf '%s\n' "$AGE_IDENTITY" >"$ID_FILE"
cleanup() {
  pg_ctl -D "$PGLOCAL/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$PGLOCAL" "$ID_FILE"
}
trap cleanup EXIT

RPORT="${RESTORE_PORT:-55432}"
initdb -D "$PGLOCAL/data" -U postgres --auth=trust >/dev/null
pg_ctl -D "$PGLOCAL/data" -l "$PGLOCAL/log" -w \
  -o "-k $PGLOCAL -p $RPORT -c listen_addresses='' -c fsync=off" start >/dev/null
export PGHOST="$PGLOCAL" PGPORT="$RPORT" PGUSER=postgres

restore_one() {
  local t="$1" list mkey work db t0
  t0="$(date +%s)"
  list="$(gw_list "db/$t/")" || return 1
  mkey="$(jq -r '[.objects[].key | select(endswith(".manifest.json"))] | sort | last // empty' <<<"$list")"
  [ -n "$mkey" ] || {
    log error no_backup_found "$(jq -cn --arg t "$t" '{target:$t}')"
    return 1
  }
  work="$(mktemp -d)"
  gw_get "$mkey" "$work/manifest.json" || return 1

  local n i key want got
  n="$(jq '.parts|length' "$work/manifest.json")"
  : >"$work/db.dump.age"
  for ((i = 0; i < n; i++)); do
    key="$(jq -r ".parts[$i].key" "$work/manifest.json")"
    want="$(jq -r ".parts[$i].sha256" "$work/manifest.json")"
    gw_get "$key" "$work/part" || return 1
    got="$(sha256sum "$work/part" | cut -d' ' -f1)"
    [ "$got" = "$want" ] || {
      log error part_sha_mismatch "$(jq -cn --arg k "$key" '{key:$k}')"
      return 1
    }
    cat "$work/part" >>"$work/db.dump.age"
  done
  got="$(sha256sum "$work/db.dump.age" | cut -d' ' -f1)"
  [ "$got" = "$(jq -r .encrypted_sha256 "$work/manifest.json")" ] || {
    log error file_sha_mismatch "$(jq -cn --arg t "$t" '{target:$t}')"
    return 1
  }
  # set -e não vale dentro de função chamada com "||": cada passo crítico é checado explicitamente.
  age -d -i "$ID_FILE" -o "$work/db.dump" "$work/db.dump.age" || {
    log error decrypt_failed "$(jq -cn --arg t "$t" '{target:$t}')"
    return 1
  }
  rm -f "$work/db.dump.age" "$work/part"

  db="restore_${t//[^a-zA-Z0-9]/_}"
  psql -X -q -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists \"$db\"" -c "create database \"$db\"" || {
    log error restore_db_create_failed "$(jq -cn --arg t "$t" '{target:$t}')"
    return 1
  }
  # O dump traz CREATE SCHEMA public; o banco novo está vazio, então o public padrão sai.
  if jq -e '.schemas | index("public")' "$work/manifest.json" >/dev/null; then
    psql -X -q -d "$db" -v ON_ERROR_STOP=1 -c 'drop schema public' || return 1
  fi
  local pvar="RESTORE_PRESQL_${t^^}"
  if [ -n "${!pvar:-}" ]; then
    psql -X -q -d "$db" -v ON_ERROR_STOP=1 <<<"${!pvar}" 2>"$work/presql.err" || {
      log error restore_presql_failed "$(jq -cn --arg t "$t" --arg e "$(head -c 300 "$work/presql.err")" '{target:$t,error:$e}')"
      return 1
    }
  fi
  if ! pg_restore --no-owner --no-acl --exit-on-error -d "$db" "$work/db.dump" 2>"$work/restore.err"; then
    log error pg_restore_failed "$(jq -cn --arg t "$t" --arg e "$(head -c 800 "$work/restore.err")" '{target:$t,error:$e}')"
    return 1
  fi

  local schemas restored diff
  schemas="$(jq -r '.schemas|join(",")' "$work/manifest.json")"
  restored="$(printf '\\set schemas %s\n%s\n' "$schemas" "$COUNTS_SQL" | psql -X -A -t -q -v ON_ERROR_STOP=1 -d "$db")" || {
    log error restore_count_failed "$(jq -cn --arg t "$t" '{target:$t}')"
    return 1
  }
  diff="$(jq -c --argjson r "$restored" '.row_counts as $m
    | [($m + $r | keys[]) as $k | select($m[$k] != $r[$k]) | {table:$k, manifest:$m[$k], restored:$r[$k]}]' \
    "$work/manifest.json")"
  psql -X -q -d postgres -c "drop database \"$db\"" >/dev/null
  if [ "$diff" != "[]" ]; then
    log error restore_count_mismatch "$(jq -cn --arg t "$t" --argjson d "$diff" '{target:$t,diff:$d}')"
    return 1
  fi
  log info restore_test_ok "$(jq -c --argjson s "$(($(date +%s) - t0))" \
    '{target, backup: .created_at, tables: (.row_counts|length), total_rows, seconds: $s}' "$work/manifest.json")"
  rm -rf "$work"
}

fail=0
for t in $BACKUP_TARGETS; do
  restore_one "$t" || fail=1
done
exit "$fail"
