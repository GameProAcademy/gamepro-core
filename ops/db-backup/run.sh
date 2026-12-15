#!/usr/bin/env bash
# MODE=backup | restore-test | both (padrão: both — backup diário seguido do teste de restauração
# do backup recém-enviado, lido de volta do R2).
set -euo pipefail
cd "$(dirname "$0")"
. ./lib.sh
mode="${MODE:-both}"
log info run_start "$(jq -cn --arg m "$mode" --arg t "${BACKUP_TARGETS:-}" '{mode:$m,targets:$t}')"
rc=0
case "$mode" in
  backup) ./backup.sh || rc=1 ;;
  restore-test) ./restore-test.sh || rc=1 ;;
  both)
    ./backup.sh || rc=1
    ./restore-test.sh || rc=1
    ;;
  *)
    log error invalid_mode "$(jq -cn --arg m "$mode" '{mode:$m}')"
    exit 2
    ;;
esac
if [ "$rc" = 0 ]; then log info run_ok; else log error run_failed; fi
exit "$rc"
