# RLS e isolamento entre usuários — GamePro Core

> Auditoria de 15/12/2026 no banco de produção (Neon `steep-sound-93144951`) e no código (`main` `994a254` +
> PR desta auditoria). Fatos provados, hipóteses e lacunas estão separados.

## Fatos (banco de produção)

| Pergunta                   | Resposta                                                                                                                                     | Evidência                            |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Dono de cada tabela        | `core_app` é dona das 11 tabelas de `public` e da sequência `audit_logs_id_seq`                                                              | `pg_class.relowner`                  |
| `FORCE ROW LEVEL SECURITY` | **desligado** nas 11 tabelas; RLS ligado em todas; **0 policies**                                                                            | `relforcerowsecurity`, `pg_policies` |
| Privilégios concedidos     | nenhum: ACL padrão (só o dono). Banco: `core_app` tem `CONNECT, TEMPORARY`. Schema `public`: `core_app` `USAGE, CREATE`; `PUBLIC` só `USAGE` | `relacl`, `datacl`, `nspacl`         |
| Funções / SECURITY DEFINER | nenhuma função em `public`                                                                                                                   | `pg_proc`                            |
| Roles que ignoram RLS      | `core_owner` e `neon_superuser` (`bypassrls`, administração do Neon). `core_app` não tem `bypassrls` e não é membro de nenhuma role          | `pg_roles`, `pg_auth_members`        |
| Data API do Neon           | desligada (`enabled: false`)                                                                                                                 | `get_data_api`                       |

## Como a aplicação funciona sem policies

No PostgreSQL, o **dono** de uma tabela não é filtrado por RLS, a menos que haja `FORCE`. Como `core_app` é a
dona, o RLS **não filtra nada para a aplicação**. O RLS fecha o banco para **qualquer outra role**: sem `GRANT`
ela não lê; mesmo com `GRANT SELECT`, as policies ausentes fazem ela ver **0 linhas**. Isso é provado pelo teste
`apps/core/test/database.test.ts` ("RLS sem policies…"), com as migrations reais e mutação conferida
(desligar o RLS faz a sonda ver a linha).

**O isolamento entre usuários é feito pela aplicação, não pelo banco**, por construção:

- todas as consultas são parametrizadas; nenhuma monta SQL com dado do usuário (busca no código);
- nenhuma rota recebe id de usuário do cliente: o painel tira o usuário da sessão OIDC assinada
  (`apps/core/src/account/panel.ts:54-55`); interação, MFA e link exigem o cookie assinado da própria interação;
- tokens de uso único guardam só o hash e estão presos ao usuário e, no link, à interação.

## Testes reais com dois usuários (produção, 15/12/2026)

`apps/core/scripts/smoke-cross-user.ts` contra `https://core-production-production-cc3ed162.up.railway.app`,
client temporário `prod-xuser-temp` (desativado ao final). **17/17 PASS**:

- `userinfo` com o token de A devolve só A; com o de B, só B;
- painel de A mostra A e não B (e vice-versa); `?user=`, `?id=`, `?sub=` com o id de B não mudam nada;
- link de acesso emitido para A, usado na interação de B → 400; o mesmo token ainda funciona para A (a recusa
  foi pela amarração, não por o token ser inválido);
- troca de senha de A revoga access e refresh de A; access, refresh e painel de B continuam válidos e de B.

## Riscos e decisão

- [FATO] Um bug na aplicação que esquecesse o filtro por usuário **não** seria barrado pelo banco. Mitigação
  atual: consultas parametrizadas, nenhuma rota com id vindo do cliente, testes de isolamento.
- [FATO] `FORCE RLS` sem policies derrubaria a aplicação inteira (a dona também seria bloqueada). Policies por
  usuário exigiriam `SET LOCAL app.user_id` em toda transação e exceções para os fluxos sem usuário (login,
  descoberta de client, tokens do provider). É um redesenho, não uma "correção mínima"; não foi feito.
- [RECOMENDAÇÃO] Se o Core ganhar APIs de dados por usuário (fase de entitlements), adotar policies por usuário
  nessas tabelas novas desde a criação, com `FORCE RLS` e role de runtime separada da de migrations.
- [FATO] Os ids de `Session`/`Interaction`/`Grant` ficam em texto no `oidc_payloads` (só os modelos bearer são
  hash, ADR-0007). Atenuante: os cookies são assinados com `COOKIE_KEYS`, que não estão no banco; quem só lê o
  banco não forja o cookie. [AUSENTE] teste explícito disso.
