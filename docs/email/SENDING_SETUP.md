# Ativar o envio de e-mails do GamePro ID

> Estado em 15/12/2026: **nenhum e-mail é enviado**. Staging e produção usam `MAIL_TRANSPORT=outbox`: as
> mensagens ficam em `email_outbox` com status `held`. Nada aqui foi contratado ou configurado.

## O que já está pronto no código

- Templates do CS2 PRO (só o logo muda) em 7 modelos × 5 idiomas (`EMAIL_TEMPLATES.md`).
- Transporte SMTP genérico (nodemailer), fila com retentativa e backoff exponencial (5 tentativas), corpo apagado
  depois do envio, worker com `for update skip locked` (`apps/core/src/mail/outbox.ts`).
- Com `MAIL_TRANSPORT=smtp`, o app exige `SMTP_URL` e `MAIL_FROM` no boot (`apps/core/src/env.ts`).

## O que falta (ações do dono)

1. **Conta no provedor.** Recomendação (ADR-0008): Brevo, plano Free (300 e-mails/dia). Criar a conta e gerar uma
   **chave SMTP** (não é a chave de API).
2. **Escolher o domínio remetente.** Não é `hub.gamepro.gg` (domínio de login). O `gamepro.gg` já recebe e-mail
   pela Hostinger (MX `mx1/mx2.hostinger.com`, SPF `include:_spf.mail.hostinger.com`, DMARC `p=none`, consulta
   pública de 15/12). Para não interferir nisso, use um **subdomínio dedicado**, por exemplo `mail.gamepro.gg`
   (remetente `GamePro ID <id@mail.gamepro.gg>`). Nome final: decisão do dono.
3. **Autenticar o domínio no Brevo** (Domínios → adicionar → autenticar). O Brevo mostra os valores exatos; eles
   não estão aqui porque dependem da conta:
   - TXT `brevo-code` (prova de posse);
   - DKIM: 1 TXT ou 2 CNAME (`brevo1._domainkey`, `brevo2._domainkey`);
   - DMARC: o domínio raiz já tem `p=none`, que vale para subdomínios. Se o Brevo pedir um DMARC próprio no
     subdomínio, criar `_dmarc.<subdomínio>`.
   - SPF: o Brevo não exige `include` de SPF para autenticar em IP compartilhado. **Não** altere o SPF do
     `gamepro.gg` raiz (é da Hostinger).
     Criar esses registros na **Cloudflare** (é ela que serve o DNS de `gamepro.gg`).
4. **Variáveis no Railway** (serviço do ambiente certo; primeiro no staging):
   - `MAIL_TRANSPORT=smtp`
   - `SMTP_URL=smtp://<login-smtp>:<chave-smtp>@smtp-relay.brevo.com:587` (STARTTLS)
   - `MAIL_FROM=GamePro ID <id@mail.gamepro.gg>`
5. **Teste controlado** no staging, para uma caixa do próprio dono, antes da produção. O worker também envia as
   mensagens `held` acumuladas; avaliar antes se elas devem sair (no staging, todas são de contas de teste
   `@example.com`, domínio reservado que não recebe e-mail).

## Riscos e limites

- Brevo Free: 300 e-mails/dia. Um pico de cadastros pode atrasar e-mails de verificação; a fila tenta de novo.
- Sem DMARC alinhado, a Microsoft (outlook.com/hotmail.com) marca como spam ou rejeita (documentação do Brevo).
- A logo é carregada de `https://hub.gamepro.gg`: se o Core estiver fora do ar, o e-mail chega sem imagem (o
  `alt` "GamePro HUB ID" aparece no lugar).
