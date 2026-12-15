#!/usr/bin/env bash
# Funções comuns. Nunca imprimir URLs de banco, tokens ou chaves: os logs só levam nome do alvo,
# chaves de objeto, tamanhos e hashes de conteúdo.
set -euo pipefail

PART_BYTES="${BACKUP_PART_BYTES:-$((90 * 1024 * 1024))}" # o gateway aceita no máximo 95 MB por PUT

log() { # log <nivel> <evento> [json extra]
  local extra="${3:-{\}}"
  jq -cn --arg level "$1" --arg event "$2" --arg ts "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    --argjson extra "$extra" '{ts:$ts,level:$level,event:$event,message:$event} + $extra' >&2
}

require_env() {
  local v
  for v in "$@"; do
    if [ -z "${!v:-}" ]; then
      log error missing_env "$(jq -cn --arg v "$v" '{variable:$v}')"
      exit 2
    fi
  done
}

# URL do banco de um alvo: BACKUP_URL_<ALVO EM MAIÚSCULAS>
target_url() {
  local var="BACKUP_URL_${1^^}"
  printf '%s' "${!var:-}"
}

# O token vai num arquivo de cabeçalho (fora da linha de comando e dos logs).
gw_header_file() {
  local f
  f="$(mktemp)"
  chmod 600 "$f"
  printf 'authorization: Bearer %s\n' "$R2GW_TOKEN" >"$f"
  printf '%s' "$f"
}

gw_put() { # gw_put <arquivo> <chave>
  local file="$1" key="$2" sha hdr code
  sha="$(sha256sum "$file" | cut -d' ' -f1)"
  hdr="$(gw_header_file)"
  code="$(curl -sS -o /tmp/gw_put.out -w '%{http_code}' --retry 3 --retry-all-errors \
    -X PUT -H @"$hdr" -H "x-sha256: $sha" -H 'content-type: application/octet-stream' \
    --data-binary @"$file" "$R2GW_URL/v1/backups/$key")"
  rm -f "$hdr"
  if [ "$code" != 201 ] && [ "$code" != 200 ]; then
    log error gateway_put_failed "$(jq -cn --arg key "$key" --arg code "$code" \
      --arg body "$(head -c 300 /tmp/gw_put.out)" '{key:$key,http:$code,body:$body}')"
    return 1
  fi
  printf '%s' "$sha"
}

gw_get() { # gw_get <chave> <arquivo destino>
  local hdr code
  hdr="$(gw_header_file)"
  code="$(curl -sS -o "$2" -w '%{http_code}' --retry 3 --retry-all-errors -H @"$hdr" \
    "$R2GW_URL/v1/backups/$1")"
  rm -f "$hdr"
  [ "$code" = 200 ] || {
    log error gateway_get_failed "$(jq -cn --arg key "$1" --arg code "$code" '{key:$key,http:$code}')"
    return 1
  }
}

gw_list() { # gw_list <prefixo>  -> JSON {objects:[...]} (todas as páginas)
  local hdr cursor="" page all='[]' qs
  hdr="$(gw_header_file)"
  while :; do
    qs="prefix=$(jq -rn --arg p "$1" '$p|@uri')"
    [ -n "$cursor" ] && qs="$qs&cursor=$(jq -rn --arg c "$cursor" '$c|@uri')"
    page="$(curl -fsS --retry 3 -H @"$hdr" "$R2GW_URL/v1/backups?$qs")" || {
      rm -f "$hdr"
      return 1
    }
    all="$(jq -c --argjson a "$all" '$a + .objects' <<<"$page")"
    cursor="$(jq -r '.cursor // empty' <<<"$page")"
    [ -n "$cursor" ] || break
  done
  rm -f "$hdr"
  jq -cn --argjson o "$all" '{objects:$o}'
}

# Contagem exata de linhas de todas as tabelas, em JSON {"schema.tabela": n}, executada na
# sessão/snapshot corrente (dentro da transação REPEATABLE READ do backup e no restore).
# Gera um SELECT count(*) por tabela e o executa com \gexec (não depende de libxml nem de criar funções).
COUNTS_SQL="select coalesce(
  'select coalesce(json_object_agg(k, n order by k), ''{}'')::text from ('
    || string_agg(format('select %L::text as k, count(*) as n from %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname), ' union all ')
    || ') t',
  'select ''{}''::text')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r','p') and not c.relispartition
   and n.nspname = any (string_to_array(:'schemas', ','))
\\gexec"
