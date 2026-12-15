# Runbook — DNS de produção (`hub.gamepro.gg`)

> O Claude **não** altera DNS. Este runbook é para o proprietário.

## Onde criar os registros

Consulta pública (Google DNS, 15/12/2026): `gamepro.gg` tem NS `cameron.ns.cloudflare.com` e
`evangeline.ns.cloudflare.com`; `hub.gamepro.gg` → NXDOMAIN. O registrador pode ser a Spaceship, mas **quem
responde pelo DNS é a Cloudflare**. Registros criados no painel de DNS da Spaceship **não terão efeito**
enquanto os nameservers forem os da Cloudflare. Crie os registros na zona `gamepro.gg` da Cloudflare (ou, se
a intenção for usar o DNS da Spaceship, trocar os nameservers é uma decisão separada, que afeta todo o
`gamepro.gg`).

## Registros

O domínio só pode ser adicionado ao serviço depois que o ambiente `production` existir. Os valores abaixo
serão preenchidos com o que o Railway devolver — **nunca inventados**.

| Tipo  | Host                        | Valor                        | Proxy Cloudflare           |
| ----- | --------------------------- | ---------------------------- | -------------------------- |
| CNAME | `hub`                       | _pendente: valor do Railway_ | **DNS only** (nuvem cinza) |
| TXT   | _pendente: host do Railway_ | _pendente: token do Railway_ | n/a                        |

**DNS only** na criação: o Railway precisa ver o CNAME para validar e emitir o certificado. Ativar o proxy
laranja depois é possível, com SSL/TLS em **Full (strict)**; não é necessário.

## Depois de criar

1. Aguardar o Railway mostrar o domínio verificado e o certificado emitido.
2. O Claude confere (`domain-status`) e só então troca `ISSUER` para `https://hub.gamepro.gg` e redeploya.
3. HSTS já é enviado em produção (`max-age` 1 ano, `includeSubDomains`, **sem preload**). Preload exige
   análise de todo o `gamepro.gg` e não deve ser pedido.
