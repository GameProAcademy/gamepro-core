# Auditoria forense — GamePro Identity 2.0 (Fase 0)

Data: 2026-12-19 (UTC). Somente leitura. Nenhum dado pessoal aparece aqui: só agregados. As interseções de
e-mail entre sistemas foram calculadas por SHA-256 do e-mail normalizado, fora dos bancos, e os hashes não
foram gravados.

## 1. Fatos comprovados

### 1.1 Repositórios (`main`)

| Repo              | Commit     | Autenticação hoje                                                                           |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `gamepro-core`    | `4b55f54`  | GamePro ID próprio: `oidc-provider` 9.16.1 + Fastify, senha Argon2id, MFA por e-mail        |
| `gamepro-academy` | `e811dce`  | Supabase Auth do projeto `gamepro-academy` (e-mail + senha); `identity_links` existe, vazia |
| `cs2-pro-hub`     | `4fad6463` | Supabase Auth do projeto `cs2pro` (e-mail + senha) + FACEIT OAuth; sem OIDC do GamePro ID   |

### 1.2 GamePro ID em produção (`https://id.gamepro.gg`)

- Railway "GamePro Core": `core-production` em `c644916` (deploy `1d83814e`, SUCCESS); staging `core` em
  `4b55f54` (mesmo código: `#55` + revert `#56`). Produção não recebe deploy automático.
- Discovery lido do domínio real: `issuer` `https://id.gamepro.gg`; `response_types` só `code`; PKCE só `S256`;
  `grant_types` `authorization_code` e `refresh_token`; `id_token` RS256; `end_session_endpoint` presente;
  `backchannel_logout_supported` ausente; claims `sub, amr, gamepro_id, email, email_verified, name, locale,
country, sid, auth_time`; sem `picture`.
- JWKS: 1 chave RSA `sig` (`kid` `002f0ae3…`), sem parâmetros privados.
- Cabeçalhos: HSTS `max-age=31536000; includeSubDomains`; CSP com `default-src 'none'`, `script-src 'self'`,
  `frame-ancestors 'none'`. Servidor `railway-hikari`: **o domínio não passa pelo proxy da Cloudflare**.
- Neon `gamepro-core-production` (`steep-sound-93144951`): migrations até `0011`; 10 contas (1 ativa, 9
  suspensas de teste, retidas por decisão do dono); 3 e-mails verificados, 7 não verificados; 1 conta com MFA;
  1 `super_admin`; clients: `gamepro-account` (ativo) e dois de teste desativados. **Não existe client para
  CS2 PRO nem para a Academy.** A conta `id@gamepro.gg` **não existe** como usuário (é a caixa remetente).

### 1.3 Supabase (agregados)

| Projeto                                    | Usuários | Confirmados | Hash   | MFA | Identidades | Duplicados |
| ------------------------------------------ | -------- | ----------- | ------ | --- | ----------- | ---------- |
| `gamepro-academy` (`yojkjzrcjmhrzqsfpkwp`) | 27       | 27          | bcrypt | 0   | `email` 27  | 0          |
| `cs2pro` (`wnrqnkvuclvtfdkuuabs`)          | 13       | 12          | bcrypt | 0   | `email` 13  | 0          |

Academy: 27 perfis, 9 matrículas, papéis `student` 27 e `admin` 1, `identity_links` vazia.
Supabase `gamepro-core` (`cmnzbrvyxocsesmklwgw`): **INACTIVE** (pausado, como decidido).

### 1.4 Sobreposição de identidades

38 e-mails distintos no total; **2** existem nas duas aplicações; a única conta ativa do Core existe nas duas.
Nenhum caso de mesmo e-mail duplicado dentro de um mesmo sistema.

### 1.5 Outros

- Railway "GamePro Academy": `academy-api`. "GamePro Ops": `db-backup`, parser de staging e serviços de
  verificação.
- Neon `GamePro` (`wild-math-57652604`, sa-east-1, PG 18): projeto separado; **não** é o banco do Core.

## 2. Problemas e riscos encontrados

1. Três bases de senha independentes (Core Argon2id, dois Supabase bcrypt): a mesma pessoa pode ter senhas
   diferentes em cada produto.
2. Nenhum produto usa o GamePro ID para entrar; o SSO existe só no painel do próprio GamePro ID.
3. Sem controle de acesso por produto: qualquer conta ativa obteria tokens de qualquer client.
4. Sem back-channel logout: encerrar a sessão central não derruba as sessões Supabase dos apps.
5. `id.gamepro.gg` aponta direto para o Railway (sem WAF/DDoS da Cloudflare na frente).
6. Conta master `id@gamepro.gg` inexistente; o `super_admin` atual é outra conta.
7. MFA central só por e-mail (sem TOTP/passkey).

## 3. Evidência ausente

- Configuração de Auth dos dois Supabase (providers, auto-linking, Custom OIDC) não foi lida: o conector
  disponível não expõe a configuração de Auth.
- Regras da zona Cloudflare de `gamepro.gg` não foram lidas nesta fase.
