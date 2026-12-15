# E-mails transacionais do GamePro ID — template do CS2 PRO

## Regra (Missão Core 2.0 §8)

Mesmo template transacional do CS2 PRO; **única alteração visual: o logo**. Texto próprio de cada operação.

## Origem (auditoria somente leitura de `GameProAcademy/cs2-pro-hub` @ `9eabb41`)

| Arquivo de origem                   | SHA-256 na origem    | No Core                                         | Alteração                                                        |
| ----------------------------------- | -------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `src/lib/email/email.theme.ts`      | `9085b193…3ad083`    | `apps/core/src/mail/cs2pro/email.theme.ts`      | nenhuma (só comentário de procedência)                           |
| `src/lib/email/email.components.ts` | `04369c7c…c40cbe0`   | `apps/core/src/mail/cs2pro/email.components.ts` | nenhuma (só comentário de procedência)                           |
| `src/lib/email/email.layout.ts`     | `c3c134dc…cb1431e65` | `apps/core/src/mail/cs2pro/email.layout.ts`     | célula do logo: wordmark em texto → imagem `EMAIL_BRAND` (15/12) |

Os três arquivos ficam fora do Prettier (`.prettierignore`) para continuarem byte a byte iguais. Cópias intactas
(mais `secondFactorCode.templates.ts`, `email.templates.ts` e `email.locale.ts` reais) estão em
`apps/core/test/fixtures/cs2pro-email/` e servem de referência para o teste.

Elementos herdados sem mudança: fundo `#0B0F14`, cartão `#111821` com borda `#1E2A36` e raio 12 px, largura
máxima 600 px, fonte `'Segoe UI', … Arial`, cor de sinal `#00E5A0`, botão em célula de tabela, link
alternativo em monoespaçada `#4DA3FF`, aviso com borda lateral de 3 px, divisor, preheader oculto, rodapé.

## Composição por tipo (mesma do CS2 PRO)

| GamePro ID                                        | Equivalente no CS2 PRO                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------- |
| `verify_email`, `password_reset`, `login_link`    | `renderAuthEmail` (`confirm_signup`, `recovery`, `magic_link`)                  |
| `mfa_code` (entrar, ativar, desativar)            | `renderSecondFactorCode`                                                        |
| `password_changed`, `mfa_enabled`, `mfa_disabled` | `renderSteamNotice` (cabeçalho, lista de detalhes, aviso info, aviso de perigo) |

## Prova

- `apps/core/test/email-parity.test.ts`: tema igual; cada componente gera **o mesmo HTML**; layout difere
  **só** pela legenda do logo; esqueleto visual (tags e estilos, sem texto) igual ao `renderSecondFactorCode`
  e ao `renderAuthEmail` reais nos 5 idiomas.
- `docs/email/previews/cs2pro-vs-gameproid-pt-BR.jpg`: original × GamePro ID × diferença de pixels (vermelho =
  pixels diferentes): só texto e legenda do logo mudam.
- `docs/email/previews/all-templates-<idioma>.jpg`: 7 modelos × 5 idiomas renderizados (Chrome headless).

## Compatibilidade

Herdada do CS2 PRO: tabelas, estilos inline, sem web fonts, sem imagens, sem JS (Gmail, Outlook, Apple Mail).
Não houve teste em clientes reais (Litmus/Email on Acid são pagos); fica como verificação manual quando o
provedor estiver ativo.

## Logo (decisão do dono, 15/12/2026)

O cabeçalho do e-mail usa a **imagem** da logo oficial GamePro (`apps/core/assets/brand/gamepro-logo.png`,
enviada pelo dono) com **"HUB ID" em verde lima** ao lado, no mesmo padrão da Academy ("ACADEMY"). O PNG
(`apps/core/assets/email/gamepro-hub-id-logo-v1.png`, 617×120, exibido a 206×40) foi renderizado em 3x com
fundo transparente, na fonte IBM Plex Sans 600 e na cor `oklch(0.9 0.19 131)`, a mesma do site.

- Servido pelo Core em `https://hub.gamepro.gg/assets/email/gamepro-hub-id-logo-v1.png`, com cache imutável e
  `Cross-Origin-Resource-Policy: cross-origin` (webmails carregam de outro domínio).
- Marcação idêntica à da Academy (`<img … style="display:block;border:0;…">`); `apps/core/src/mail/brand.ts`.
- Nome versionado: ao trocar a arte, gerar `-v2`.
- `test/email-parity.test.ts` prova que, fora da célula do logo, o layout é byte a byte o do CS2 PRO, e que a
  única imagem de cada e-mail é essa logo, em https.
- Prévias: `docs/email/previews/hub-id-verify_email-pt-BR.png`, `hub-id-mfa_code-pt-BR.png`.

A imagem só aparece nos e-mails de produção depois do deploy aprovado que inclui este arquivo.
