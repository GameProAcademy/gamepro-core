# ADR-0012 — GamePro Identity 2.0: federação dos produtos e acesso por produto

Estado: **aceito** (2026-12-19). Base: auditoria `docs/audits/2026-12-19-identity-2-0-audit.md`.

## Contexto

O GamePro ID (`https://id.gamepro.gg`) já é um OpenID Provider completo (`oidc-provider` 9.16.1, code + PKCE
S256 obrigatório, refresh rotativo, revogação, RP-initiated logout, Argon2id, MFA por e-mail). Os produtos
(Insights em `gamepro.network`, Academy em `gamepro.academy`) usam cada um o próprio Supabase Auth, com
`auth.uid()` em todas as policies de RLS. Trocar o UUID local quebraria RLS, partidas, matrículas e progresso.

## Decisões

1. **Manter o provedor atual.** Não há impedimento técnico para trocar `oidc-provider`; ele já cobre o que a
   missão pede (PKCE, rotação, revogação, logout). Back-channel logout é um recurso dele a ligar.
2. **Federação pelos Custom OIDC Providers do Supabase** (`custom:gamepro`), um client confidencial por
   produto no GamePro ID (`cs2pro`, `academy`). O Supabase faz o code flow com PKCE e nonce no servidor e
   mantém a sessão local: `auth.uid()` e RLS continuam iguais. O plano Free permite até 3 providers custom.
   Third-Party Auth (o Supabase aceitar tokens do GamePro ID direto) **não** é usado: exigiria reescrever as
   policies para o `sub` central.
3. **Vínculo da identidade.** Depois do primeiro login, o vínculo é `issuer + sub` (`auth.identities`). O
   primeiro vínculo de uma conta local existente acontece pelo e-mail **verificado** pelo GamePro ID. Isso só é
   aceitável porque o GamePro ID nunca afirma `email_verified=true` sem prova de posse da caixa (código ou link)
   e porque essa prova já dá, hoje, o poder de redefinir a senha da conta local. Contas locais com e-mail não
   confirmado **não** são vinculadas: ficam pendentes até a confirmação. Antes de ligar a federação em um
   projeto, a configuração de vínculo automático do Supabase tem de ser lida e documentada (evidência ausente).
4. **Acesso por produto no Core** (migration 0012): produto desligado → ninguém; exceção individual → vale a
   exceção; senão regra padrão (`enabled` + `default_access`). Sem acesso, a interação devolve `access_denied`
   e nenhum code; refresh e userinfo param na hora. Produto desconhecido é negado. Plano pago continua sendo
   entitlement (billing) e não é concedido pelo acesso ao produto.
5. **Senhas.** Os dois Supabase usam bcrypt e o Core usa Argon2id. A importação de hashes bcrypt para o Core
   (com re-hash para Argon2id no primeiro login) é tecnicamente possível, mas só pode valer para contas sem
   conflito; para as 2 identidades presentes nos dois produtos, nenhuma senha é presumida igual: a pessoa prova
   cada conta antes da união. Nenhum e-mail é enviado durante a migração.
6. **Corte gradual.** O login local dos produtos só é desligado depois de: client e provider criados, login de
   conta controlada comprovado nos dois produtos, logout e bloqueio central comprovados. Até lá, os dois
   caminhos coexistem e o rollback é remover o botão do GamePro ID.

## Fases

| PR  | Repo          | Conteúdo                                                                         |
| --- | ------------- | -------------------------------------------------------------------------------- |
| 1   | gamepro-core  | Acesso por produto, regra global e exceções com auditoria (este ADR)             |
| 2   | gamepro-core  | Clients `cs2pro`/`academy`, back-channel logout, claim `picture`                 |
| 3   | gamepro-core  | Importação de identidades (dry-run, pendências, sem e-mail)                      |
| 4   | academy / hub | Botão "Entrar com GamePro ID" (`custom:gamepro`) atrás de flag, callback, logout |
| 5   | gamepro-core  | TOTP/passkeys, sessões e dispositivos, conta master, dashboard                   |
| 6   | infra         | Cloudflare na frente de `id.gamepro.gg` (WAF, rate limit) — exige DNS            |

## Consequências

- Um produto novo (Lobby) entra criando um client e uma linha em `billing_applications`.
- O Core vira a autoridade de "pode entrar no produto"; cada app continua dono dos dados de negócio.
- O vínculo inicial por e-mail verificado é um risco aceito e documentado (item 3), revisto se o Supabase
  permitir desligar o vínculo automático por provider.
