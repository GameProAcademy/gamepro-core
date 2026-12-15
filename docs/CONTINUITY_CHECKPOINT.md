# Checkpoint de continuidade — GamePro Core

> Toda sessão começa aqui, confere com o estado real do GitHub (o real prevalece) e atualiza este arquivo
> ao fim de cada etapa relevante.

## Estado atual (2026-12-15)

- Repositório criado: `GameProAcademy/gamepro-core` (público, como os demais da organização).
- Branch `feat/foundation-gamepro-id`: fundação + núcleo do GamePro ID (ver `docs/architecture/overview.md`).
- Infraestrutura: **nada provisionado ainda** (sem projeto Railway, sem Supabase do Core, sem DNS, sem Stripe).

## Regras do dono para este projeto

- Nunca operar o Lovable; não tocar no banco Lovable do CS2 PRO; não misturar com a infra da Academy.
- Sem gastos/planos pagos sem autorização; sem mudanças de DNS sem validação prévia.
- Nenhuma funcionalidade "concluída" sem teste e validação; nunca simular sucesso.

## Próximos passos

1. Merge do PR de fundação com CI verde.
2. Provisionar Supabase do Core (free) e projeto Railway "GamePro Core" (staging), aplicar migrations, health check.
3. Fase 2 restante: verificação de e-mail, recuperação de senha, MFA/TOTP + recovery codes, passkeys, sessões/dispositivos, área de conta.
4. Fase 3: `/v1` + entitlements.
