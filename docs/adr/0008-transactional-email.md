# ADR-0008 — E-mail transacional: SMTP genérico + outbox; Brevo gratuito como provedor recomendado

- Status: aceito (código) / provedor **pendente de decisão do dono** (2026-12-15)

## Comparação (pesquisa de 2026-12-15)

| Provedor                 | Gratuito                                             | Observações                                                                       |
| ------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Brevo**                | 300/dia (~9.000/mês), API e SMTP, sem cartão         | Dados na UE (FR/DE). Relatos de suspensão de conta — manter alternativa pronta    |
| Resend                   | 3.000/mês com teto de 100/dia                        | Teto diário estoura num pico de cadastros; Pro US$ 20/mês (50 mil)                |
| Amazon SES               | Sem free tier para contas novas desde 21/07/2026     | Mais barato em escala (US$ 0,10–0,16 por mil); exige conta AWS e saída do sandbox |
| Cloudflare Email Service | Envio a destinatários arbitrários exige Workers Paid | Beta pública; bom candidato futuro (DNS já na Cloudflare)                         |

## Decisão

- O Core fala **SMTP genérico** (`nodemailer`), então trocar de provedor é só trocar `SMTP_URL`/`MAIL_FROM`.
- **Outbox no banco** (`email_outbox`): a requisição só enfileira; um worker no mesmo processo envia com
  `for update skip locked`, backoff exponencial e até 5 tentativas. Após o envio o corpo é apagado (o link
  contém token).
- `MAIL_TRANSPORT=outbox` (padrão): grava como `held` e **não envia nada** — é o modo do staging enquanto
  não houver conta de provedor. Os testes E2E leem o link no outbox.
- Recomendação: **Brevo gratuito** agora; reavaliar SES quando o volume passar de ~9.000/mês.

## Pendência do dono

Criar a conta do provedor, verificar o domínio remetente (SPF/DKIM/DMARC) e cadastrar `SMTP_URL`,
`MAIL_FROM` e `MAIL_TRANSPORT=smtp` no Railway. Até lá nenhum e-mail real é enviado.
