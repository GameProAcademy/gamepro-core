# GamePro Core — visão geral

```
                 ┌──────────────── login.gamepro.network ────────────────┐
 CS2 PRO  ──┐    │  GamePro Core (Railway, 1 serviço Node 22)            │
 Academy  ──┼──► │  ├─ OIDC (oidc-provider): /.well-known, /oauth/*       │
 Community ─┤    │  ├─ Interações: /interaction/:uid (login, cadastro)    │──► PostgreSQL próprio
 Admin    ──┘    │  ├─ /v1/entitlements, /v1/... (Fase 3+)                │    (Supabase do Core,
   ▲  SDK         │  ├─ Payments + webhooks Stripe (Fase 4)                │     Data API fechada)
   │ @gamepro/    │  └─ Notifications (Fase 5)                             │
   │ id-sdk       └───────────────────────────────────────────────────────┘
                                   ▲ webhooks assinados        │ API
                                   └────────── Stripe ◄────────┘
```

- Cada app é um OAuth client próprio (`client_id`, redirect URIs exatas, escopos) e guarda seus próprios
  dados, ligados à identidade central por `iss + sub`.
- O Core é a autoridade de identidade e de direitos comerciais (entitlements); não acessa bancos dos apps.
- Decisões: ver `docs/adr/`.

## Fluxo de login (implementado)

1. App chama `startLogin()` do SDK → redireciona para `/oauth/authorize` com PKCE S256, `state`, `nonce`.
2. Sem sessão → `/interaction/:uid` (login ou cadastro, 5 idiomas via `ui_locales`/`Accept-Language`).
3. Login ok → consentimento automático para app first-party → redirect com `code`.
4. App troca o `code` + `code_verifier` em `/oauth/token`; SDK valida o ID token (assinatura, iss, aud, nonce).
5. Outro app GamePro no mesmo navegador recebe `code` sem nova senha (SSO), provado em teste.

## Estado por fase

| Fase             | Estado                                                                                                                                     | Evidência                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 0 Auditoria/ADRs | concluída                                                                                                                                  | ADRs 0001–0006, `operations/external-actions.md`                             |
| 1 Fundação       | concluída                                                                                                                                  | CI verde na `main`; staging publicado e validado (`docs/runbooks/deploy.md`) |
| 2 GamePro ID     | **parcial**: OIDC/PKCE/SSO, login, cadastro, refresh com rotação, revogação, logout, i18n                                                  | 40 testes em `apps/core/test`                                                |
| 2 pendente       | verificação de e-mail, recuperação de senha, MFA (TOTP, recovery codes, passkeys), sessões/dispositivos, área de conta, backchannel logout | —                                                                            |
| 3–10             | não iniciadas                                                                                                                              | —                                                                            |
