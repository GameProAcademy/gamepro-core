# Runner de backup/restore-test dos bancos GamePro (ver ops/db-backup/README.md).
# postgres:17 traz pg_dump/pg_restore 17 (mesma major dos bancos Neon e Supabase) e o servidor
# usado no teste de restauração descartável dentro do próprio container.
FROM postgres:17-bookworm

RUN apt-get update \
 && apt-get install -y --no-install-recommends age ca-certificates curl jq \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/db-backup
COPY lib.sh backup.sh restore-test.sh run.sh ./
RUN chmod 0755 ./*.sh

# O servidor do teste de restauração roda como o usuário não-root "postgres" da imagem.
USER postgres
ENTRYPOINT ["/opt/db-backup/run.sh"]
