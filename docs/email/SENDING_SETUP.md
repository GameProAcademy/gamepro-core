# Ativar o envio de e-mails do GamePro ID (Hostinger SMTP)

> Decisão do dono (15/12/2026): os e-mails transacionais saem pela **Hostinger**, por SMTP. Isso substitui a
> recomendação anterior (Brevo, ADR-0008). Estado agora: **nada é enviado**; staging e produção usam
> `MAIL_TRANSPORT=outbox` e as mensagens ficam em `email_outbox` com status `held`.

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

1. **Escolher a caixa remetente.** Recomendo uma caixa só para o GamePro ID (ex.: `id@gamepro.gg` ou
   `no-reply@gamepro.gg`), para não misturar com o atendimento e porque o limite de envio é **por caixa**.
   Criar caixa é uma alteração na Hostinger: o Claude não fez.
2. **Gravar no Railway** (primeiro no serviço `core` do staging, depois no `core-production`), sem passar a senha
   pelo chat:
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
