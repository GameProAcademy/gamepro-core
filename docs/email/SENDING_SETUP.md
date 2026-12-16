# Ativar o envio de e-mails do GamePro ID (Hostinger SMTP)

> Decisão do dono (15/12/2026): os e-mails transacionais saem pela **Hostinger**, por SMTP. Isso substitui a
> recomendação anterior (Brevo, ADR-0008). Estado em 15/12/2026 11:05 BRT: **staging envia** pela caixa
> `id@gamepro.gg` (criada com autorização do dono, plano gratuito); **produção ainda em `outbox`** (não envia).

## Teste real (staging, 15/12/2026)

Cadastro de teste com `ia@gamepro.academy` (endereço indicado pelo dono) → `verify_email`:

- Core: `status=sent`, 1 tentativa, `sent_at` 14:03:07 UTC, corpo apagado do outbox.
- Hostinger (log de saída): `id@gamepro.gg` → `ia@gamepro.academy`, **Delivered**, `250 2.0.0 Ok`,
  14:03:13 UTC, `is_spam: false`. Única mensagem de saída do domínio no dia.
- [PENDENTE] Confirmação do dono de chegada na caixa de entrada (e não no spam) e da aparência.

## O que existe na Hostinger (consulta somente leitura, 15/12/2026)

- Pedido de e-mail `ORbf07caf1850ae02c1053101ea417`, domínio `gamepro.gg`, plano **Free Business Email**
  (`hostinger_free`), ativo, expira em 02/05/2029.
- 7 caixas ativas, todas com SMTP de saída habilitado: `br@`, `en@`, `es@`, `fr@`, `pt@`, `site@`, `support@`.
- DNS (Cloudflare): MX `mx1/mx2.hostinger.com`, SPF `v=spf1 include:_spf.mail.hostinger.com ~all`, DMARC
  `v=DMARC1; p=none`. **Nenhum registro DKIM** encontrado nos seletores `hostingermail-a/b/c`, `hostingermail1/2`,
  `default`, `dkim`, `mail` ([AUSENTE] o seletor real, se existir, só aparece no hPanel).

## Comportamento do Core (código)

- Com `MAIL_TRANSPORT=smtp`, novas mensagens entram como `pending` e o worker as envia
  (`apps/core/src/mail/outbox.ts:54,78`). As mensagens `held` **nunca** são enviadas: ligar o SMTP não dispara
  os e-mails de teste acumulados.
- O transporte é `nodemailer.createTransport(SMTP_URL)` (`outbox.ts:22`).

## O que falta (ações do dono)

1. ~~Escolher a caixa remetente~~ **feito**: `id@gamepro.gg` (Hostinger `AC6b0dc31cd5866897180b91432ba4`), criada
   pelo Claude com autorização do dono. Senha gerada localmente (40 caracteres), gravada só nas variáveis do
   Railway; o dono pode trocá-la no hPanel (e então atualizar `SMTP_URL`).
2. **Gravar no Railway** — feito no staging (15/12); na produção, só com aprovação do dono:
   - `MAIL_TRANSPORT=smtp`
   - `SMTP_URL=smtps://id%40gamepro.gg:<senha codificada em URL>@smtp.hostinger.com:465` (SSL; o `@` do usuário
     vira `%40`; caracteres especiais da senha também precisam de codificação). Alternativa:
     `smtp://…@smtp.hostinger.com:587` (STARTTLS).
   - `MAIL_FROM=GamePro ID <id@gamepro.gg>` (o mesmo endereço da caixa autenticada).
3. **Teste controlado** no staging, para uma caixa do próprio dono, antes da produção.
4. **DKIM:** ativar no hPanel, se o plano permitir, e publicar o registro na Cloudflare. Sem DKIM, o DMARC só passa
   pelo SPF (que já autoriza a Hostinger e está alinhado com `gamepro.gg`).

## Limites e riscos (documentação da Hostinger)

- Plano gratuito: **100 mensagens por dia por caixa** (janela móvel de 24 h). Um pico de cadastros esgota a cota;
  a fila do Core tenta de novo com backoff, mas o usuário espera.
- Os planos Business Starter e Premium têm 1.000 e 3.000 por dia, e DKIM personalizado. Mudar de plano é decisão
  de custo do dono.
- A logo dos e-mails é carregada de `https://hub.gamepro.gg`; se o Core estiver fora, o e-mail mostra o `alt`.

## Railway Hobby bloqueia SMTP de saída → Hostinger Mail API (15/12/2026)

Evidência:

- A produção (`core-production`) nunca conseguiu enviar. O primeiro envio real (`verify_email` para
  `ia@gamepro.academy`, 22:16 UTC) falhou 5 vezes com `Connection timeout`, antes e depois de ligar a saída IPv6.
- O workspace "GamePro CS2" está no plano **Hobby**. A documentação do Railway diz que SMTP só existe a partir do
  Pro (https://docs.railway.com/networking/outbound-networking#email-delivery).
- O staging entregou mensagens às 14:03 e às 18:04 UTC pelo mesmo SMTP. [AUSENTE] Explicação para isso; não dá para
  contar com esse comportamento.

Solução sem custo: `MAIL_TRANSPORT=hostinger_api`. O envio usa HTTPS (porta 443) pela Hostinger Mail API, com a
mesma caixa `id@gamepro.gg`.

| Variável                   | Valor                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `MAIL_TRANSPORT`           | `hostinger_api`                                                                                         |
| `HOSTINGER_MAIL_API_TOKEN` | token da Mail API escopado **só** à caixa `id@gamepro.gg` (criado no hPanel ou pelo conector Hostinger) |
| `HOSTINGER_MAILBOX_ID`     | ID do recurso da caixa (`AC6b0dc31cd5866897180b91432ba4`)                                               |
| `MAIL_FROM`                | `GamePro ID <id@gamepro.gg>` (o nome vira `displayName`)                                                |

Chamada: `POST https://api.mail.hostinger.com/api/v1/mailboxes/{id}/send` com `Authorization: Bearer`. O corpo
JSON leva `to[]`, `subject`, `html`, `text` e `displayName`. A resposta `204` significa aceito para entrega; `429`
é limite de envio, e a fila tenta de novo. Código: `apps/core/src/mail/outbox.ts` (`createHostingerApiSender`).
Testes: `apps/core/test/mail-hostinger.test.ts`.

### Validação (16/12/2026)

| Ambiente                                | Envio                                                                                    | Log de saída da Hostinger                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| staging (deploy `860fd0a8`)             | e-mail de teste para `ia@gamepro.academy`, `sent` às 01:50:49 UTC; cópia em `INBOX.Sent` | Delivered às 01:51:00, `250 2.0.0 Ok: queued as 4jpxhh402tz4yg9`, `is_spam=false` |
| produção (`4a8f4c7`, deploy `2824c8bd`) | `verify_email` de `ia@gamepro.academy`, recolocado na fila, `sent` às 01:56:45 UTC       | Delivered às 01:56:55, `250 2.0.0 Ok: queued as 4jpxqW3rWVz4wpW`, `is_spam=false` |

Os 16 e-mails antigos da produção ficam `held` e não são enviados: o worker só envia `pending`.
