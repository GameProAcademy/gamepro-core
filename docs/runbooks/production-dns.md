# Runbook — DNS de produção (`hub.gamepro.gg`)

> O Claude **não** altera DNS. Este runbook é para o proprietário.

## Onde criar

Consulta pública (Google DNS, 15/12/2026): `gamepro.gg` tem NS `cameron.ns.cloudflare.com` e
`evangeline.ns.cloudflare.com`. O registrador é a Spaceship, mas **quem responde pelo DNS é a Cloudflare**:
crie os registros na zona `gamepro.gg` da **Cloudflare**. No painel de DNS da Spaceship eles não têm efeito.

## Registros (valores reais devolvidos pelo Railway em 15/12/2026)

Domínio adicionado ao serviço `core-production` do ambiente `production` (id do domínio
`1820cec2-9aa6-42ad-adf5-64ed64d3e9a9`, porta 8080). Não foi adicionado ao staging.

| Tipo  | Nome (Cloudflare)     | Conteúdo                                                                          | Proxy                      |
| ----- | --------------------- | --------------------------------------------------------------------------------- | -------------------------- |
| CNAME | `hub`                 | `krzehibm.up.railway.app`                                                         | **DNS only** (nuvem cinza) |
| TXT   | `_railway-verify.hub` | `railway-verify=5311b5260fa6b8fdf6e40466713f8d4ef34e64a2e1adaf2e2baf04947597b42c` | n/a                        |

**DNS only**: o Railway precisa ver o CNAME para validar e emitir o certificado. O proxy laranja pode ser
ligado depois, com SSL/TLS em Full (strict); não é necessário.

## Depois de criar

1. O Railway tenta validar o TXT sozinho por até 72 h. Passado isso, o Claude usa `retry-domain-certificate`.
2. O Claude confere (`domain-status`: verified + certificado emitido) e roda os testes pela URL definitiva.
3. HSTS já é enviado em produção (`max-age=31536000; includeSubDomains`, **sem preload**). O navegador só o
   aplica a `hub.gamepro.gg` depois de uma resposta HTTPS válida nesse host, ou seja, depois do certificado.
   Preload exigiria analisar todo o `gamepro.gg` e não deve ser pedido.

Estado em 15/12/2026: domínio **não verificado**, certificado `VALIDATING_OWNERSHIP`, CNAME e TXT inexistentes.
