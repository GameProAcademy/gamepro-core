# Checkpoint de continuidade — GamePro Core

> Toda sessão começa aqui, confere com o estado real do GitHub (o real prevalece) e atualiza este arquivo
> ao fim de cada etapa relevante.

## Estado atual (2026-12-15)

- `main`: PRs #1–#6 mergeados com aprovação explícita do dono e CI verde (#4 hash de tokens bearer,
  ADR-0007; #5 design system GamePro/CS2, `docs/design/DESIGN_SYSTEM.md`; #6 verificação de e-mail,
  recuperação de senha e outbox, ADR-0008, migration 0003). Auditoria: `docs/audits/2026-12-15-staging-audit.md`.
- Fase 2 restante: MFA (TOTP + recovery codes), passkeys, área da conta (perfil, sessões/dispositivos,
  troca de senha e de e-mail).
- **Staging validado após #4–#6** (deploy `aecee0e3`): OIDC 14/14, hash de tokens, verificação de e-mail e
  recuperação de senha completas em staging (`docs/audits/2026-12-15-staging-audit.md`). Nenhum e-mail real
  enviado (`MAIL_TRANSPORT=outbox`).
- **Staging no ar**: `https://core-staging-a5e20f92.up.railway.app` — Railway "GamePro Core"/`staging`,
  serviço `core`, deploy `aecee0e3` SUCCESS (commit `c9cbca9`). Config do serviço: `docs/runbooks/deploy.md`.
- **Banco**: Supabase `gamepro-core` (ref `cmnzbrvyxocsesmklwgw`, us-east-1, free). Migrations 0001–0003
  aplicadas pelo pre-deploy; todas as tabelas com RLS, donas `core_app`, 0 grants para anon/authenticated;
  Data API testada de fora com a chave pública → 401/42501 em todas as tabelas.
- **Validação E2E em staging**: `scripts/smoke-staging.ts` 14/14 PASS (cadastro pela tela, code+PKCE,
  ID token, userinfo, rotação e reuso de refresh, replay de code revoga tokens, sem PKCE, open redirect).
- Client `staging-smoke` (público, redirect localhost) existe só no staging para o smoke test.
- Segredos do staging foram gravados pelo Claude no Railway com aprovação explícita do dono (15/12/2026).

## Regras do dono para este projeto

- Nunca operar o Lovable; não tocar no banco Lovable do CS2 PRO; não misturar com a infra da Academy.
- Sem gastos/planos pagos sem autorização; sem mudanças de DNS sem validação prévia.
- Nenhuma funcionalidade "concluída" sem teste e validação; nunca simular sucesso.

## Próximos passos

1. Fase 2 restante: MFA/TOTP + recovery codes, passkeys, sessões/dispositivos, área de conta.
2. Fase 3: `/v1` + entitlements.
