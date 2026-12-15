# ADR-0003 — Senhas, login e anti-enumeração

- Status: aceito (2026-12-15)

- Hash **Argon2id** (`@node-rs/argon2`), m=19 MiB, t=2, p=1 (mínimo recomendado pelo OWASP Password Storage Cheat Sheet).
- Política: 10–128 caracteres, sem regras de composição (NIST SP 800-63B). Verificação contra senhas vazadas (HIBP k-anonymity): **pendente**.
- E-mail inexistente e senha errada produzem a mesma resposta e custo de tempo equivalente (verificação "queimada").
- Rate limit por IP: login 10/min, cadastro 5/min (`@fastify/rate-limit`, em memória — com mais de uma instância precisa de store compartilhado; Cloudflare WAF/Turnstile como camada adicional, não substituta).
- CSRF de login: o POST só é aceito com o cookie de interação vinculado ao `uid` (SameSite=Lax); provado em teste.
- Cadastro com e-mail já existente: mensagem genérica. Ainda permite inferir existência — a mitigação completa (sempre "verifique seu e-mail") depende do provedor de e-mail (Fase 5).
