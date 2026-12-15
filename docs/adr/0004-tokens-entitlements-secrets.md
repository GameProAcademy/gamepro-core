# ADR-0004 — Tokens sem direitos comerciais; segredos de clients cifrados

- Status: aceito (2026-12-15)

- O token identifica e autentica; **direitos de acesso (entitlements) não vão em JWT**. Apps consultam
  `GET /v1/entitlements/me` (Fase 3), com cache curto e invalidação por evento.
- Access token **opaco** (persistido): revogação e suspensão de conta têm efeito imediato (provado em teste:
  `userinfo` devolve 401 após revogação ou suspensão).
- `sub` = `users.id` (UUID imutável = `gamepro_user_id`). Apps devem vincular contas locais por `iss + sub`, nunca por e-mail.
- Segredos de clients confidenciais: o `oidc-provider` compara o segredo em claro, então hash não é possível;
  ficam **cifrados com AES-256-GCM** (`CLIENT_SECRET_ENCRYPTION_KEY`, fora do banco) e só são exibidos na criação.
  Alternativa futura sem segredo compartilhado: `private_key_jwt`.
