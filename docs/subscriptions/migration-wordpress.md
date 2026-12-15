# Migração dos assinantes do WordPress (UAP)

## Princípios (decisão do dono, 15/12/2026)

- O Core assume tudo.
- Nada é escrito na Stripe: nenhuma cobrança, nenhum contrato alterado, nenhuma assinatura cancelada. As
  assinaturas continuam as mesmas na Stripe, com as mesmas datas, valores e moedas; o Core só passa a espelhá-las e
  a controlar o acesso.
- Primeiro vem a simulação, com relatório de divergências; a importação só depois de revisada.
- A importação é idempotente: rodar de novo não duplica nada (testado).

## Fonte dos dados

A Stripe é a fonte: todas as assinaturas (`status=all`) e todos os clientes. O WordPress/UAP não tem dado
financeiro que a Stripe não tenha, e o vínculo é o e-mail do cliente na Stripe.

[AUSENTE] Auditoria direta do banco do WordPress (`hub.gamepro.academy`). Ela é útil para cruzar o login do WP com
o e-mail da Stripe e o histórico de acesso concedido pelo UAP. Pelas regras do projeto, o banco da Academy não é
tocado; isso precisa de autorização explícita e de acesso de leitura.

## Ações da simulação (`/admin/subscriptions/migration`)

| Ação                    | Critério                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| `already_linked`        | cliente já vinculado no Core                                                                                 |
| `record_only`           | assinatura não viva (`canceled`, `unpaid`, `incomplete_expired`): grava histórico, não vincula               |
| `review`                | sem e-mail, cliente excluído, ou o mesmo e-mail com mais de uma assinatura viva (possível cobrança em dobro) |
| `link_existing_account` | e-mail já tem GamePro ID                                                                                     |
| `create_account`        | e-mail sem GamePro ID: conta sem senha (convite opcional)                                                    |

Divergências marcadas:

- `sem_email`;
- `cliente_excluido`;
- `itens_multiplos`;
- `email_com_varias_assinaturas_vivas`;
- `preco_fora_do_catalogo_sincronizado`;
- `produto_sem_politica_de_acesso`;
- `inadimplente_em_carencia`.

## Continuidade do acesso

Hoje o acesso dos assinantes vem do WordPress/UAP. O Core só passa a conceder acesso nos apps quando estes
consultarem `/v1/apps/:appId/entitlements` ou `/v1/me/entitlements`. A virada é feita app por app, só depois da
importação, então nenhum assinante legítimo perde acesso no meio.

## Dados do Gate 0 (Live, 1ª página)

9 `active`, 63 `unpaid`, 15 `incomplete_expired` e 13 `canceled`, todas em BRL, sem metadata, e a listagem tinha
mais páginas (`has_more`). A simulação Live completa depende da chave Live restrita (somente leitura basta para
simular).
