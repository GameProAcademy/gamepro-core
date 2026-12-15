#!/usr/bin/env bash
# Backup lógico criptografado de cada alvo em BACKUP_TARGETS para o R2 (via gamepro-r2-gateway).
#
# Por alvo <t>:
#   1. abre uma transação REPEATABLE READ READ ONLY e exporta o snapshot;
#   2. conta as linhas de todas as tabelas dos schemas do alvo NESSE snapshot;
#   3. roda pg_dump --snapshot (formato custom) — dump e contagens enxergam exatamente os mesmos dados;
#   4. criptografa com age (só a chave PÚBLICA fica neste serviço de backup);
#   5. envia em partes de 90 MB com SHA-256 verificado pelo R2, e por último o manifesto.
# Chaves: db/<t>/<AAAA-MM-DD>/<ts>.dump.age.partNNN e db/<t>/<AAAA-MM-DD>/<ts>.manifest.json
# A expiração (30 dias) é a regra de lifecycle do bucket no prefixo db/.
set -euo pipefail
cd "$(dirname "$0")"
. ./lib.sh

require_env BACKUP_TARGETS R2GW_URL R2GW_TOKEN AGE_RECIPIENT

close_snap() { # encerra a sessão que segura o snapshot (ROLLBACK implícito)
  if [ -n "${SNAP_PID:-}" ]; then
    kill "$SNAP_PID" 2>/dev/null || true
    wait "$SNAP_PID" 2>/dev/null || true
  fi
}

backup_one() {
  local t="$1" url schemas ts day work snap counts sha_all size parts_json='[]' i=0 part key psha
  url="$(target_url "$t")"
  [ -n "$url" ] || {
    log error target_without_url "$(jq -cn --arg t "$t" '{target:$t}')"
    return 1
  }
  local svar="BACKUP_SCHEMAS_${t^^}"
  schemas="${!svar:-public}"
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  day="$(date -u +%Y-%m-%d)"
  work="$(mktemp -d)"

  coproc SNAP { psql -X -A -t -q -v ON_ERROR_STOP=1 "$url" 2>"$work/snap.err"; }
  printf 'BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;\nSELECT pg_export_snapshot();\n' >&"${SNAP[1]}"
  if ! IFS= read -r -t 120 snap <&"${SNAP[0]}" || [ -z "$snap" ]; then
    close_snap
    log error snapshot_failed "$(jq -cn --arg t "$t" --arg e "$(head -c 300 "$work/snap.err")" '{target:$t,error:$e}')"
    rm -rf "$work"
    return 1
  fi
  printf '\\set schemas %s\n%s\n' "$schemas" "$COUNTS_SQL" >&"${SNAP[1]}"
  if ! IFS= read -r -t 600 counts <&"${SNAP[0]}" || ! jq -e 'type=="object"' <<<"$counts" >/dev/null; then
    log error counts_failed "$(jq -cn --arg t "$t" --arg e "$(head -c 300 "$work/snap.err")" '{target:$t,error:$e}')"
    close_snap
    rm -rf "$work"
    return 1
  fi

  local nargs=() s
  IFS=',' read -ra _s <<<"$schemas"
  for s in "${_s[@]}"; do nargs+=(-n "$s"); done
  if ! pg_dump --format=custom --compress=6 --snapshot="$snap" "${nargs[@]}" \
    --file="$work/db.dump" --dbname="$url" 2>"$work/dump.err"; then
    log error pg_dump_failed "$(jq -cn --arg t "$t" --arg e "$(head -c 500 "$work/dump.err")" '{target:$t,error:$e}')"
    close_snap
    rm -rf "$work"
    return 1
  fi
  printf 'COMMIT;\n\\q\n' >&"${SNAP[1]}"
  wait "$SNAP_PID" 2>/dev/null || true

  local server_version
  server_version="$(pg_restore --list "$work/db.dump" | sed -n 's/^;[[:space:]]*Dumped from database version:[[:space:]]*//p')"
  # set -e não vale dentro de função chamada com "||": cada passo crítico é checado explicitamente.
  if [ -z "$server_version" ] || ! age -r "$AGE_RECIPIENT" -o "$work/db.dump.age" "$work/db.dump"; then
    log error encrypt_failed "$(jq -cn --arg t "$t" '{target:$t}')"
    rm -rf "$work"
    return 1
  fi
  rm -f "$work/db.dump"
  sha_all="$(sha256sum "$work/db.dump.age" | cut -d' ' -f1)"
  size="$(stat -c %s "$work/db.dump.age")"

  split -b "$PART_BYTES" -d -a 3 "$work/db.dump.age" "$work/part." || {
    rm -rf "$work"
    return 1
  }
  for part in "$work"/part.*; do
    key="db/$t/$day/$ts.dump.age.part$(printf '%03d' "$i")"
    psha="$(gw_put "$part" "$key")" || {
      rm -rf "$work"
      return 1
    }
    parts_json="$(jq -c --arg k "$key" --arg s "$psha" --argjson b "$(stat -c %s "$part")" \
      '. + [{key:$k,sha256:$s,bytes:$b}]' <<<"$parts_json")"
    i=$((i + 1))
  done

  jq -n --arg target "$t" --arg ts "$ts" --arg schemas "$schemas" --arg sha "$sha_all" \
    --argjson size "$size" --argjson parts "$parts_json" --argjson counts "$counts" \
    --arg sv "$server_version" --arg dv "$(pg_dump --version)" --arg snap "$snap" '{
      format: "gamepro-db-backup/v1", target: $target, created_at: $ts,
      source_server_version: $sv, pg_dump: $dv, schemas: ($schemas | split(",")),
      consistency: "pg_dump --snapshot (counts and dump from the same REPEATABLE READ snapshot)",
      snapshot_id: $snap, encryption: "age X25519", encrypted_sha256: $sha, encrypted_bytes: $size,
      parts: $parts, row_counts: $counts, total_rows: ([$counts[]] | add // 0)
    }' >"$work/manifest.json"
  gw_put "$work/manifest.json" "db/$t/$day/$ts.manifest.json" >/dev/null || {
    rm -rf "$work"
    return 1
  }
  log info backup_ok "$(jq -c '{target, created_at, encrypted_bytes, parts: (.parts|length), tables: (.row_counts|length), total_rows}' "$work/manifest.json")"
  rm -rf "$work"
}

fail=0
for t in $BACKUP_TARGETS; do
  backup_one "$t" || fail=1
done
exit "$fail"
