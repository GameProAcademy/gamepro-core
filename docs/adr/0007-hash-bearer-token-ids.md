# ADR-0007 — Ids de tokens bearer guardados como hash

- Status: aceito (2026-12-15)

O `oidc-provider` usa o valor do token opaco como `id` no adapter. Gravá-lo em claro torna qualquer leitura do
banco (backup vazado, operador, injeção) equivalente a roubar sessões ativas.

Decisão: para `AccessToken`, `RefreshToken`, `AuthorizationCode`, `ClientCredentials`, `DeviceCode`,
`BackchannelAuthenticationRequest` e `PushedAuthorizationRequest`, a chave gravada é
`sha256:<base64url(SHA-256(id))>` e o `jti` é removido do payload; na leitura, o `jti` é reconstruído a partir
do id apresentado. SHA-256 sem sal basta porque os ids têm ~256 bits aleatórios (não há dicionário a atacar).

Não aplicado a `Session`/`Interaction`/`Grant`: seus ids não são credenciais bearer isoladas (sessão exige o
cookie assinado com `COOKIE_KEYS`; grant/interação exigem sessão). `findByUid` continua funcionando.
