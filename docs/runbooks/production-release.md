# Runbook — publicar em produção (com aprovação explícita)

Política desde 15/12/2026 (decisão do dono):

- merge na `main` → **staging** publica sozinho (serviço `core`, ambiente `staging`, segue a branch);
- **produção não publica sozinha**: o serviço `core-production` está **fixado num commit** (`commitSha`). Pushes na
  `main` não geram deploy nele (o Railway só constrói o commit fixado).

## Como funciona

Railway → serviço `core-production` → fonte `GameProAcademy/gamepro-core`, branch `main`, **commit fixado**.
Configurado com `connect-service-source` + `commitSha` (API do Railway). O staging não foi alterado.

## Publicar uma versão (só com aprovação do dono, por versão)

1. A versão está na `main`, com CI verde, e foi validada no staging (`smoke-staging.ts`,
   `smoke-staging-mfa.ts`, e o que mais o PR exigir).
2. O dono aprova, por escrito, **o commit X** para produção.
3. Fixar a produção no commit X (Railway: conectar a fonte com o SHA completo X). O Railway constrói X; o
   pre-deploy aplica as migrations pela conexão direta; o healthcheck `/ready` precisa passar.
4. Conferir `https://hub.gamepro.gg/health`, `/ready`, discovery e JWKS; registrar commit e deploy no checkpoint.

**Não** reconectar a fonte sem `commitSha`: isso religaria o deploy automático da produção.

## Rollback

Fixar de novo no SHA anterior (ou usar "Rollback" no deploy anterior). As migrations são só aditivas, então a
versão anterior roda sobre o schema novo (`production-rollback.md`).

## Prova (15/12/2026)

- Produção fixada em `994a2546d6bd…` às 12:53 UTC (deploy `7fe2e448`).
- Merge do PR #16 (`31df0af`, 13:16 UTC): o Railway criou o deploy `c0fb1f1d` **só** no serviço `core`
  (staging). O serviço `core-production` não recebeu deploy: continuou em `7fe2e448` / `994a254`.
- Efeito visível de fora: `GET /` → **200** (homepage nova) no staging e **404** (código antigo) na URL de
  produção, no mesmo instante.
- Staging com `31df0af`: OIDC 14/14, painel/MFA/link 24/24, e-mail de verificação gerado já com a logo nova.

## Histórico de publicações em produção

| Data (UTC)       | Commit                                               | Deploy     | Aprovação                                                               | Verificação                                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ---------------------------------------------------- | ---------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15/12/2026 12:53 | `994a254`                                            | `7fe2e448` | missão de produção (Neon/Railway)                                       | OIDC 14/14, painel/MFA/link 24/24 (URL temporária)                                                                                                                                                                                                                                                                                                                |
| 15/12/2026 13:28 | `5821439`                                            | `cc00639d` | dono, na conversa (10:28 BRT)                                           | `hub.gamepro.gg`: `/` homepage, `/register`, `/login`, 404, logo, `/ready`                                                                                                                                                                                                                                                                                        |
| 15/12/2026 21:56 | `4172626`                                            | `39a4694c` | dono, na conversa (18:55 BRT)                                           | migrations 0005, 0006 (×2) e 0007 aplicadas (33 tabelas, todas com RLS; 9 usuários e 58 linhas de auditoria preservados); `/ready` ok; homepage; billing inerte (sem chave nem webhook Live: `/v1/stripe/webhook` 404, `/subscribe` indisponível); `/admin/subscriptions` pede login; `STRIPE_MODE=live`                                                          |
| 16/12/2026 01:52 | `4a8f4c7`                                            | `2824c8bd` | dono, na conversa (15/12 22:47 BRT)                                     | `MAIL_TRANSPORT=hostinger_api` e `HOSTINGER_MAILBOX_ID`; token criado pelo dono; `/ready` ok. O `verify_email` de `ia@gamepro.academy` foi recolocado na fila e saiu às 01:56:45; no log da Hostinger: **Delivered** às 01:56:55, `250 2.0.0`, `is_spam=false`. Antes, em 15/12 22:35: `ipv6EgressEnabled=true` (aprovado; não resolveu o SMTP, mas ficou ligado) |
| 16/12/2026 04:50 | `4a8f4c7` (rótulo Railway `3b6e091`, só docs a mais) | `5f9ef07e` | dono criou e colou a chave restrita Live                                | `STRIPE_SECRET_KEY` aceita (`loadEnv`: prefixo e modo Live); `/ready` ok. Duas tentativas anteriores (`2f2f447d`, `04b20f6d`) falharam no healthcheck com `STRIPE_SECRET_KEY inválida` (valor copiado era o ID `mk_…`, não a chave); o deploy anterior continuou servindo                                                                                         |
| 16/12/2026 04:57 | idem                                                 | `6e8518f3` | dono, na conversa (01:56 BRT)                                           | webhook Live do Core `we_1UnAH2H3Z2Dy2a3YX5zIsGDu` → `https://hub.gamepro.gg/v1/stripe/webhook` (24 eventos); `STRIPE_WEBHOOK_SECRET` gravado; webhook do WordPress `we_1TN9KAH3Z2Dy2a3YU8N8m01M` **intacto**                                                                                                                                                     |
| 19/12/2026 05:35 | `9cd90dd`                                            | `a61ffd44` | dono, na conversa (19/12 02:18 BRT: "pode mesclar, validar e publicar") | migrations 0012, 0013 e 0014 aplicadas; `/ready` 200; discovery com `backchannel_logout_supported`; JWKS 1 chave pública; produtos: Insights e Academy ligados, Community e Lobby reservados; 10 usuários e auditoria preservados; `LEGACY_ACADEMY_AUTH_URL`/`LEGACY_ACADEMY_ANON_KEY` (chave publicável) definidas                                               |
| 19/12/2026 09:12 | `61bccc3`                                            | `2ba63f1c` | dono, na conversa (19/12 ~06:00 BRT: "Sim, mesclar e publicar")         | #61 ações em massa e filtros de país/idioma; #62 foto global (migration 0015 aplicada, RLS); staging `6596452e` SUCCESS antes; 26 contas preservadas                                                                                                                                                                                                              |
| 22/12/2026 03:33 | `da5884f`                                            | `d68843b8` | dono, na conversa (22/12 00:33 BRT: "sim, autorizado")                  | #95 botão "Acessar" em Minhas plataformas (nova guia, origem do `initiate_login_uri`); sem migration; staging `420239a7` SUCCESS antes; deploy de produção SUCCESS                                                                                                                                                                                                |
| 22/12/2026 04:21 | `59c6b60`                                            | `b1d9300b` | dono, na conversa (22/12 01:21 BRT)                                     | #97 botões de Minhas plataformas lado a lado; sem migration; staging `dacfb367` SUCCESS antes; deploy de produção SUCCESS                                                                                                                                                                                                                                         |
| 22/12/2026 04:38 | `bd1aa9b`                                            | `f8754ee0` | dono, na conversa (22/12 01:37 BRT)                                     | #98 planos só do mercado da pessoa; foto+país e nome+nick lado a lado; sem migration; staging `f20c0ecf` SUCCESS antes; deploy de produção SUCCESS                                                                                                                                                                                                                |
| 22/12/2026 14:16 | `45e4432`                                            | `d903b4e1` | dono, na conversa (22/12 11:03 BRT: "sim, autorizado")                  | #101 conta admin entra em produto reservado; sem migration; staging `27bbf8df` SUCCESS antes; `/ready` ok; login real do super admin no Lobby com acesso à Administração                                                                                                                                                                                          |
| 24/12/2026 23:01 | `0f48c0c`                                            | `ec439d1f` | dono, na conversa (24/12 19:30 BRT: "sim")                              | #103 e #104 banco dorme sem uso; sem migration; staging `00e46a97`: OIDC 14/14, MFA 24/24, `suspend_compute` 22:58; produção: login real a quente e a frio, `suspend_compute` 23:14:46, nenhum erro no log                                                                                                                                                        |
| 25/12/2026 03:25 | `065582c`                                            | `4e63f9b6` | dono, na conversa (25/12 00:24 BRT: "Sim")                              | #106 robôs não acordam o banco e `robots.txt`; #107 dependências; sem migration; staging `a376472d`: OIDC 14/14, MFA 24/24; produção: 5 endereços 200, login real, nenhum erro no log                                                                                                                                                                             |
| 25/12/2026 04:45 | `dc8f0aa`                                            | `6006fa63` | dono, na conversa (25/12 01:45 BRT: "Sim")                              | #109 telas de `/account` sem sessão não acordam o banco; #110 foto de direitos em ordem; sem migration; staging `580b962e`: OIDC 14/14; produção: 5 endereços 200, login real, nenhum erro no log                                                                                                                                                                 |
| 25/12/2026 06:34 | `8b67224`                                            | `2457de40` | dono, na conversa (25/12 03:33 BRT: "sim")                              | #112 página de planos usa a cópia em memória com o banco em repouso; sem migration; staging `236aa596`: OIDC 14/14; produção: 5 endereços 200, login real, planos idênticos antes e depois, nenhum erro no log                                                                                                                                                    |
