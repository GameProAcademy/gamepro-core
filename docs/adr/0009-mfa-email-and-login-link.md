# ADR-0009 — MFA por código enviado por e-mail e autologin por link

- Status: aceito (2026-12-15) — decisão do dono: "MFA faça com código que vai pro e-mail"; "implemente
  sistema de autologin".

## MFA por e-mail

- Código de 6 dígitos (`crypto.randomInt`), guardado só como **HMAC-SHA256** com chave derivada por HKDF de
  `CLIENT_SECRET_ENCRYPTION_KEY` (fora do banco) e o id do desafio no HMAC. Um vazamento do banco não permite
  testar os 10⁶ códigos offline.
- Validade de 10 min, uso único, **5 tentativas** (no 5º erro o desafio trava), **5 códigos por hora** por conta,
  novo código invalida o anterior, comparação em tempo constante.
- No login, o desafio fica preso à interação OIDC (`interaction_uid`), que por sua vez está presa ao cookie da
  interação do navegador. Um código de uma interação não serve em outra.
- O ID token passa a trazer `amr`: `["pwd"]`, `["pwd","otp"]` ou `["email"]`, para os apps poderem exigir MFA.
- Ativar e desativar exige e-mail verificado e confirmação por código (step-up). Os dois geram aviso por e-mail.
- Pendente: MFA **obrigatória para administradores** (entra com o RBAC da Fase 6, reaproveitando este fluxo).
- Limitação conhecida: o fator extra é o próprio e-mail. Quem controla a caixa de e-mail consegue recuperar a
  senha e passar o código. Passkeys/WebAuthn continuam no roteiro como fator mais forte.

## Autologin (link de acesso por e-mail)

- Pedido na tela de login, válido por 15 min, uso único, hash SHA-256 no banco e máximo de 3 por hora.
- **Preso ao navegador de origem**: o link aponta para `/interaction/<uid>/link/confirm`, e o consumo exige o
  cookie da interação daquele `uid` (path-scoped, assinado). Aberto em outro navegador, é recusado **sem gastar o
  link**. Também não funciona em outra interação do mesmo navegador.
- O GET não consome (protege de scanners de link no e-mail). A resposta é idêntica com ou sem conta.
- Contas com MFA **não recebem link**: o link provaria só a posse do e-mail, que é um fator.
- Base para o autologin pós-compra (Fase 4): o mesmo ticket de uso único, emitido pelo backend após o webhook de
  pagamento e consumido via `initiate_login_uri` do app comprado.

## Painel da conta

O `/account` é um client OIDC first-party (`gamepro-account`, PKCE S256, `state` em cookie HttpOnly), garantido
na inicialização com o redirect do ambiente. As rotas leem a sessão SSO pelo `provider.Session.get`. Os POSTs
dependem do cookie SameSite=Lax e, além disso, de verificação de `Origin`.
