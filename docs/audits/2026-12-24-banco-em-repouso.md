# Banco em repouso: auditoria do PR #103 (24/12/2026)

Objetivo: impedir que a cota do Neon Free (100 CU-h por projeto e mês) acabe e suspenda o banco do GamePro ID,
sem atrasar nem perder login, cobrança, e-mail ou conta em plataforma.

**Nada foi publicado.** Produção continua em `45e4432` (deploy `d903b4e1`). Todos os testes de escrita rodaram em
PostgreSQL local, com Stripe, SMTP e plataformas de mentira. No banco de produção houve só leitura.

## 1. Fatos medidos em produção

| Fato                                                       | Valor                                                    | Fonte                                |
| ---------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------ |
| Consumo do período até 24/12 17:15 UTC                     | 206.508 CU-s = 57,4 CU-h                                 | Neon, projeto `steep-sound-93144951` |
| Staging no mesmo momento                                   | 210.341 CU-s = 58,4 CU-h                                 | Neon, projeto `dawn-tooth-48165279`  |
| O banco nunca dormiu desde 15/12 14:11 UTC                 | nenhuma suspensão na lista de operações                  | Neon, operações                      |
| Outro banco da mesma organização (Lobby) dorme e acorda    | dorme 5 min 14–20 s após o último uso; liga em 0,3–1,2 s | Neon, 30 ciclos                      |
| Inícios do banco do Core                                   | 0,4–3,5 s                                                | Neon, operações                      |
| Minutos com algum pedido, de 17/12 18:00 a 24/12 17:14 UTC | 706 de 10.035 (7%), 4.073 pedidos                        | Railway, HTTP                        |
| Webhooks da Stripe                                         | 57, todos aplicados na 1ª tentativa                      | `stripe_webhook_events`              |
| Reconciliações                                             | 34, média 3,1 s, máximo 4,8 s                            | `billing_reconciliation_runs`        |
| Avisos às plataformas                                      | 152 entregues, 0 pendentes                               | `product_events`                     |
| Erros ou alertas no log desde 18/12                        | nenhum                                                   | Railway                              |

Sem mudança, a cota acaba em **31/12, entre 12:36 e 19:47 UTC** (0,261 e 0,25 CU). Em janeiro, com o banco sempre
ligado, 100 CU-h duram 400 h: até **17/01**.

## 2. Tarefas que usam o banco

"Pedido" é qualquer acesso, menos `/health`, `/ready`, `/assets`, favicon e robots.

| Tarefa (código)                                        | Hoje           | Com o PR                                                              | Depende de                    | Atraso novo                                               | Impacto                                                            |
| ------------------------------------------------------ | -------------- | --------------------------------------------------------------------- | ----------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------ |
| E-mails (`drainOutbox`)                                | 5 s, sempre    | 5 s com a janela aberta                                               | Hostinger                     | nenhum após um pedido; nova tentativa sai na hora marcada | verificação, senha, MFA e cobrança iguais                          |
| Eventos da Stripe (`processPendingEvents`)             | 10 s, sempre   | 10 s com a janela aberta; o próprio webhook abre                      | webhook                       | nenhum; se o banco dormia, o webhook espera ele ligar     | cobrança igual; se o banco falhar, resposta 500 e a Stripe reenvia |
| Lembrete de carência (`sendGraceReminders`)            | 10 s, sempre   | idem, e acorda na hora do lembrete                                    | carências                     | segundos                                                  | aviso na hora                                                      |
| Fim de carência (`expireGracePeriods`)                 | 10 s, sempre   | idem, e acorda no vencimento                                          | carências                     | segundos                                                  | acesso suspenso na hora                                            |
| Liberação com prazo (`expireTimedGrants`)              | 10 s, sempre   | idem, e acorda no vencimento                                          | liberações manuais            | segundos                                                  | acesso termina na hora                                             |
| Criar conta nas plataformas (`provisionEntitledUsers`) | 30 s, sempre   | 30 s com a janela aberta                                              | login, webhook                | nenhum                                                    | conta criada em até 30 s, como hoje                                |
| Avisos às plataformas (`deliverDueEvents`)             | 30 s, sempre   | idem; o pedido tenta entregar na hora; nova tentativa na hora marcada | Academy, Insights, Lobby      | nenhum                                                    | direitos e bloqueios iguais                                        |
| Repetir exclusão pendente (`recheckDeleting`)          | 30 s, após 1 h | na próxima janela ou ronda                                            | plataforma com exclusão lenta | até 1 h a mais                                            | hoje: 0 casos                                                      |
| Origens dos clients (`app.ts`, `originsTimer`)         | 60 s, sempre   | 60 s com a janela aberta                                              | alteração feita fora do Admin | até 60 min, só para mudança direta no banco               | alteração pelo Admin vale na hora                                  |
| Reconciliação (`reconcileSubscriptions`)               | 6 h            | 6 h, **fora** da janela, e 2 min após o início                        | Stripe, só leitura            | nenhum                                                    | acorda o banco 4 vezes por dia                                     |
| Hora do próximo item (`nextDueAt`)                     | não existe     | uma consulta quando a janela fecha                                    | filas e prazos                | —                                                         | se falhar, vale a ronda                                            |
| Ronda (`createActivityGate`)                           | não existe     | 75 s a cada 60 min sem uso                                            | relógio do processo           | —                                                         | rede de segurança                                                  |

A janela dura 75 s após o último pedido e continua aberta enquanto alguma fila anda.

O único atraso real é de trabalho **escrito direto no banco, sem passar pelo Core**: até 60 min. Além disso, o primeiro
acesso depois do repouso espera o banco ligar (0,4–3,5 s medidos).

## 3. Reconciliação da Stripe

- Não impede o repouso: são 4 leituras por dia, de 3,1 s em média. Cada uma mantém o banco ligado por 5 min depois.
- Custo: **1,6 CU-h por mês** (simulação com e sem ela: 57,9 e 56,3 CU-h em 30 dias).
- Fica fora da janela de propósito: é ela que acha o que nenhum webhook contou.
- Só faz `GET` na Stripe (teste "reconciliação com o banco dormindo").
- O PR original deixava os avisos gerados por ela esperando a ronda. Agora ela conta como atividade ao terminar.

## 4. Defeitos encontrados na revisão e corrigidos

| Defeito                                                                                                                    | Desde quando   | Prova                                                               | Correção                                                            |
| -------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Conexão derrubada pelo banco **encerra o servidor** (`Unhandled 'error' event`, saída 1)                                   | já em produção | reproduzido com o código atual                                      | erro registrado, conexão descartada, transação desfeita             |
| Dois processadores juntos aplicam o evento N+1 antes do N: o estado final fica certo, mas o aviso e o histórico do N somem | já em produção | 8 de 10 rodadas perderam passos (29 de 31); com a correção, 0 de 10 | trava por transação: um processador por vez                         |
| `pool.on('error', () => undefined)` escondia a queda                                                                       | PR original    | leitura do código                                                   | uma linha de log com código e mensagem, sem dados da conexão        |
| Nova tentativa, carência e prazo esperavam a ronda (até 60 min)                                                            | PR original    | teste "item agendado"                                               | acorda na hora marcada                                              |
| Item que vencia entre a última passada e o fim da janela esperava a ronda                                                  | esta revisão   | teste falha 3 de 3 sem a correção                                   | a pergunta inclui o que acabou de vencer e espera a tarefa em curso |
| Fila maior que uma janela parava no meio                                                                                   | PR original    | teste falha sem a correção                                          | fila andando mantém a janela aberta                                 |

## 5. Ordem, repetição e perda

- **Perda.** O webhook só recebe 2xx depois de gravado. Banco fora do ar: 500, e a Stripe reenvia. A linha só muda de
  estado na mesma transação dos efeitos.
- **Repetição.** `stripe_event_id` único; avisos com chave por assinatura; `for update skip locked` em eventos e e-mails.
- **Ordem.** Fila por `event_created, id`, um processador por vez; evento mais antigo que o último aplicado não volta o
  estado.

Limites que já existiam e **não** mudam com o PR:

1. **E-mail é "pelo menos uma vez".** Se a conexão cair entre o aceite do provedor e a gravação, pode sair em dobro.
2. **Evento que falha e é repetido depois de um mais novo** é descartado como antigo: o estado fica certo, o aviso
   daquele passo pode não sair.
3. **Eventos do mesmo segundo** são aplicados na ordem de chegada.
4. **Reconciliação grava com a hora da aplicação.** Um evento criado nos segundos entre a leitura na Stripe e a gravação
   pode ser tratado como antigo até a rodada seguinte (6 h). Merece correção própria.
5. **O pool não tem prazo para obter conexão.**

## 6. Testes

- `pnpm verify`: 321 testes, lint, tipos, formato, auditoria de dependências e build.
- `pnpm --filter @gamepro/core test:pg`: 15 testes com servidor, tarefas e PostgreSQL reais atrás de um proxy que dorme
  e demora a ligar como o Neon. Rodam no CI (job `migrations-postgres`). Tempos comprimidos.
- `test-pg/real-time.manual.ts`: servidor compilado, intervalos de produção e repouso de 5 min 15 s, por cerca de
  75 min.

| Pedido                                 | Teste                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------- |
| Ciclo completo de repouso e volta      | "pedido, janela, parada, sono, primeiro acesso, retomada" e o ensaio real |
| Deploy e reinício durante o repouso    | "cada início trata o que ficou na fila", "dois processos ao mesmo tempo"  |
| A ronda não deixa tarefas paradas      | "a ronda pega o que ninguém anunciou" e o ensaio real                     |
| Queda de conexão visível e recuperável | os três testes de "conexões"                                              |
| Cobrança e e-mail                      | os cinco testes de "cobrança e e-mails, sem nada real"                    |

Ensaio em tempo real de 24/12 (18:00–19:27 UTC, versão deste PR, banco local com repouso de 5 min 15 s):

| Minuto | O que aconteceu                                                                        |
| ------ | -------------------------------------------------------------------------------------- |
| 0,0    | webhook 1 aceito e aplicado em 10,0 s                                                  |
| 2,0    | reconciliação                                                                          |
| 8,5    | banco dormiu                                                                           |
| 10,5   | webhook 2 com o banco dormindo: HTTP 200 em 532 ms, já com o banco ligando, e aplicado |
| 17     | deploy com o banco dormindo; evento 3, gravado com o servidor parado, saiu em 11,0 s   |
| 19,2   | reconciliação 2 min após o início                                                      |
| 25,7   | banco dormiu; evento 4 gravado direto no banco, sem nenhum aviso                       |
| 80,5   | a ronda acordou o banco e aplicou o evento 4 (54,8 min depois)                         |
| 87,0   | banco dormiu de novo; fim                                                              |

Banco ligado em 30,2 de 87,0 min. Os quatro eventos foram aplicados. A Stripe de mentira recebeu 6 chamadas, todas `GET`.

## 7. Consumo: simulação, não medição

Pedidos reais de 7 dias (resolução de 1 min) passados pelo modelo da janela, com repouso após 5 min 15 s e 0,25 CU.

| Cenário                          | Banco ligado | 30 dias  | 31 dias  |
| -------------------------------- | ------------ | -------- | -------- |
| Hoje (**medido**: nunca dorme)   | 100%         | 180      | 186      |
| PR original, janela de 3 min     | 37%          | 67,8     | 70,1     |
| **PR final, janela de 75 s**     | **32%**      | **57,9** | **59,8** |
| Piso: só pedidos e reconciliação | 26%          | 47,3     | 48,8     |

Com mais uso, visitas isoladas espalhadas entre 9h e 24h (31 dias, CU-h):

| Visitas a mais por dia | PR original | PR final | Piso, sem as outras tarefas |
| ---------------------- | ----------- | -------- | --------------------------- |
| 25                     | 85,6        | 72,8     | 61,2                        |
| 50                     | 96,6        | 82,8     | 71,0                        |
| 100                    | 114,4       | **99,9** | 87,2                        |
| 200                    | 132,7       | 121,0    | 109,3                       |

**O PR resolve o uso de hoje, não o crescimento.** Com cerca de 100 visitas isoladas a mais por dia a cota volta a
acabar, e perto de 200 nem sem tarefas ela bastaria. Abrir o Lobby ao público pede antes um plano pago no Neon.

## 8. O que ainda não está provado

- O banco do Core dormindo **no Neon**, com o pool do Core conectado. O pool fecha conexões ociosas em 10 s (padrão
  do `pg`), e o Lobby dorme na mesma organização, mas só o staging prova.
- O consumo real com o PR.
- O tempo do primeiro login com o banco de produção frio.

## 9. Riscos restantes

1. Crescimento de uso (seção 7).
2. Primeiro acesso após o repouso mais lento (segundos). (Aqui estava escrito que o Railway só
   chama o `/ready` no deploy. **Era falso**: ver seção 12.)
3. O staging usa a mesma versão e tem cota própria, hoje mais gasta que a de produção.
4. Escrita direta no banco espera até 60 min. Depois de mexer por SQL, abrir qualquer página do Core.

## 10. Publicar

Só com aprovação do dono, por versão (`docs/runbooks/production-release.md`).

1. Mesclar o #103. O staging publica sozinho.
2. Staging: `/health` com o commit novo, `/ready` 200, `smoke-staging.ts` e `smoke-staging-mfa.ts`.
3. Deixar o staging parado por 10 min e conferir no Neon (`dawn-tooth-48165279`) uma operação `suspend_compute`. Abrir a
   página de login e conferir `start_compute` e o tempo da resposta. **Sem a suspensão, não publicar.**
4. Esperar 24 h e comparar o consumo do staging: precisa ficar bem abaixo de 6 CU-h por dia.
5. O dono aprova o commit X. Railway: `connect-service-source` do `core-production` com o SHA completo X.
6. Conferir `/health`, `/ready`, `/.well-known/openid-configuration`, JWKS, um login real e o log sem `level` 50.
7. No Neon (`steep-sound-93144951`), a primeira suspensão em até 20 min sem uso. Consumo de novo após 1 h, 24 h e 72 h.

Não há migration, segredo novo nem mudança de configuração.

## 11. Voltar atrás

Railway: `connect-service-source` do `core-production` com
`45e44320a9bbf743e54eab1d472d72033e82c15a`. O banco não muda e as filas continuam de onde estavam; a versão anterior
volta a consultar sem parar e a gastar 6 CU-h por dia.

Voltar se: `/ready` falhar, houver `level` 50 repetido, evento `received` há mais de 5 min depois de um webhook, ou
e-mail `pending` vencido há mais de 5 min depois de um pedido.

## 12. Correção de 24/12, 19h: o `/ready` mantinha o banco acordado

**Provado.** O Railway chama `/ready` a cada 30 s, sempre, e não só no deploy: nos logs do `core-production`, cerca de
120 pedidos por hora de 22/12 14:00 a 24/12 22:00 UTC, com `host: healthcheck.railway.app`. Cada um consultava o banco.
O #103, mesclado em `cd9aac4` e no staging desde 22:10 UTC, não bastava: o banco não dormiria e o consumo não cairia. A
auditoria errou ao afirmar o contrário sem olhar os logs, e nem os testes nem o ensaio em tempo real imitavam essa chamada.
A produção não recebeu o #103.

**Correção.** `/ready` consulta o banco até o primeiro "sim", sempre que a última consulta falhou e enquanto há
atividade; parado, repete o último "sim". O deploy continua protegido: sem todas as migrations, 503.

**Provas.** `idle-cycle.test.ts`: "a verificação do Railway… não impede o sono" falha sem a correção e passa com ela;
"/ready só dispensa a consulta depois de um sim". O ensaio manual passou a chamar `/ready` a cada 30 s.

**O que se perde.** Com o Core parado, uma queda do banco só aparece no `/ready` no primeiro acesso ou na ronda seguinte.

## 13. Publicação, 24/12

- **Staging em `0f48c0c`** (#103 e #104, deploy `00e46a97`): OIDC 14/14 e MFA/link 24/24. Primeiro `suspend_compute` da
  história do projeto às 22:58:16 UTC, com o Railway chamando `/ready` a cada 30 s; `start_compute` às 23:01:01 (0,5 s) e
  primeira página em 1,5 s, contra 0,15 a 0,2 s a quente. Nenhum log de nível 40 ou mais.
- **O sono só veio 21 min depois dos testes**, por causa deles: 12 e-mails para `@example.com` falharam e as 5 tentativas
  de cada um acordaram o banco, como a fila deve fazer. Um destinatário inválido em produção custa o mesmo.
- **Smoke atualizado:** o cadastro passou a exigir nick e Termos, e o client `staging-smoke` é negado pelo acesso por produto
  (ADR-0012, `unknown_app`). Rodar com `SMOKE_CLIENT_ID=gamepro-account` e
  `SMOKE_REDIRECT=<STAGING_URL>/account/callback`.
- **Observação de 24 h no staging:** dispensada pelo dono (19:30 BRT).
- **Produção em `0f48c0c`** às 23:01 UTC (deploy `ec439d1f`, antes `45e4432`). Login real pelo Lobby às 23:04. Primeiro
  `suspend_compute` às 23:14:46; login real com o banco dormindo às 23:18: `start_compute` em 0,5 s, `/oauth/authorize` em
  0,9 s, 3,4 s do clique à página (o banco do Lobby também dormia). Nenhum log de nível 40 ou mais.
- **Risco novo, provado:** robôs de busca abrem a tela de login (Googlebot às 23:07, Reflectionbot às 23:08) e cada visita
  isolada deixa o banco ligado por uns 6 min. **Falta medir** quantas são por dia e o consumo real em 24 e 72 h.

## 14. Primeira medição real, 24/12 23:14 a 25/12 00:44 UTC

| Ambiente             | Período             | Ligado               | O que acordou                   | No ritmo medido, por mês |
| -------------------- | ------------------- | -------------------- | ------------------------------- | ------------------------ |
| Staging, sem visitas | 23:33:46 a 00:35:01 | 6 min 23 s em 61 min | só a ronda de hora em hora      | cerca de 19 CU-h         |
| Produção             | 23:14:46 a 00:43:30 | 42 min em 89 min     | 6 despertares: 1 login, 5 robôs | cerca de 88 CU-h         |

Amostra de hora e meia numa noite de Natal: é medida, mas não é média do mês.

**Provado:** Googlebot (23:37, 23:54, 00:23, 00:35) e Reflectionbot (00:10) acordaram a produção. O Core não tinha
`robots.txt` (404) e todo GET, até o que só devolve 400, abria a janela das tarefas de fundo.

**Correção** (staging; produção espera o dono): `robots.txt` fecha login, conta, OAuth e cadastro; início e planos seguem
abertos. GET sem cookie nem credencial deixa de contar como atividade, menos nos caminhos que podem deixar trabalho na
fila (volta da FACEIT e da compra, `/welcome`, `/account`, OAuth, `/v1`). O que escapar sai na ronda.

**Hipótese a medir:** com os robôs fora do login, a produção se aproxima do staging mais o uso real.

**Eventos da Stripe em produção:** 57 recebidos, 57 processados na 1ª tentativa, 0 repetidos; reconciliação de 23:04 com
107 registros e 0 diferença. Nenhum evento real chegou ainda com o banco dormindo: esse caso só tem prova no
PostgreSQL de teste.

## 15. Publicação de 25/12: preparada em 24/12, no ar às 03:25 UTC (seção 16)

- **O que muda:** #106 (robôs e `robots.txt`) e a atualização de `fastify`, `oidc-provider` e `@fastify/rate-limit`
  (só correções). Sem migration, sem variável nova, sem segredo novo.
- **Commit:** `065582cdfb511890d2556323d9c04e04afa9438d` (#106 e #107). Merges seguintes só com documentos não mudam o código.
- **Como:** fixar `core-production` nesse SHA (`docs/runbooks/production-release.md`).
- **Depois de publicar:** `/health`, `/ready`, discovery, JWKS e `/robots.txt` com 200; webhook sem assinatura recusado;
  login real pelo Lobby; nenhum erro no log; `suspend_compute` em até 10 min sem uso; nas 24 h seguintes, contar os
  despertares por visita anônima (esperado: só a ronda de hora em hora, logins e eventos).
- **Voltar:** fixar em `0f48c0c2a6d9cc77fc7edab352c9d70918909e0d`.
- **Staging em `065582c`** (deploy `a376472d`, 25/12 01:25 UTC): os cinco endereços com 200, webhook sem assinatura
  recusado, login 14/14, MFA e link 24/24, nenhum erro nem aviso no log.

**Prova da correção no Neon real, staging, 25/12:** o banco dormiu às 02:14:16. Às 02:18:31, onze visitas sem cookie com
nome de Googlebot (`/robots.txt`, `/locale/es`, quatro de `/interaction/…`, `/login`, `/account/login`, `/`, `/ready`,
`/admin`) não o acordaram: nenhum `start_compute` até 02:20:07, quando uma entrada OIDC de verdade o acordou em 0,4 s e
respondeu em 1,0 s. `/subscribe` acorda, porque lê preços e modo de pagamento.

**Produção sem a correção, 24/12 23:14:46 a 25/12 02:07:46:** ligada 90 min em 173, ritmo de cerca de 95 CU-h por mês.
Boa parte das visitas é de robôs, declarados (Googlebot, Reflectionbot) ou disfarçados de navegador: o mesmo endereço de
`/interaction/…` pedido por quatro redes diferentes em 9 s.

**Medição de 24 h:** de 25/12 02:20 a 26/12 02:20 UTC, somando os intervalos entre `start_compute` e `suspend_compute`.
O contador `compute_time_seconds` do Neon atrasa (parado por mais de 1 h em 25/12, com o banco ligado), então serve só de
conferência. Até lá, todo número por mês é projeção.

## 16. `065582c` em produção, 25/12 03:25 UTC

Deploy `4e63f9b6`, autorizado pelo dono às 00:24 BRT. Cinco endereços com 200, issuer `https://id.gamepro.gg`, 1 chave,
webhook sem assinatura recusado, login real pelo Lobby com conta de teste, nenhum erro nem aviso no log.

**Antes, medido:** de 23:14:46 a 03:16:31, ligada 151 min em 242, ritmo de cerca de 114 CU-h por mês, acima da cota.

**Depois, medido até 03:46:**

- 03:28:51 a 03:29:01: quatro visitas de robô a `/interaction/…`.
- 03:33: uma pessoa redefiniu a senha. O banco dormiu às 03:40:01.
- 03:45:22: um robô disfarçado de navegador abriu `/account/password/forgot`, e o banco acordou às 03:45:26.

**Causa:** a regra ainda contava como atividade todo GET sem sessão em `/account`, menos o login. Nenhuma dessas telas
deixa tarefa na fila sem sessão: o trabalho nasce no POST. A correção tira `/account` da lista e espera nova autorização
para produção.

**Prova no Neon real, staging em `c386bd8`:** o banco dormiu às 04:02:17. Às 04:03:09, doze visitas sem cookie, nove a
telas de `/account`, não o acordaram até 04:04:50. Login 14/14 em seguida.

**O que ainda acorda a produção:** `/subscribe`, que lê preços e modo de pagamento, e o robô que percorre
`/register` → `/account/login` → `/oauth/authorize` (04:01:59 a 04:02:05), que grava um começo de login de verdade.
`robots.txt` não detém robô disfarçado. O efeito das correções só se conhece com a medição de 24 h.

## 17. Foto de direitos fora de ordem (achado de 25/12)

`migrations-postgres` falhou na `main` em `c386bd8` depois de passar no PR #109: dois `entitlements.update` da mesma
pessoa, com versões a 33 µs, saíram trocados. O estado da assinatura no Core estava certo.

**Fato, reproduzido em `test-pg/idle-cycle.test.ts`:** uma foto pedida enquanto outra transação ainda não gravou a mudança
lia o direito antigo e recebia versão mais nova. A plataforma guarda a maior versão, então ficaria com o acesso antigo até
o próximo aviso. O caminho provável é a primeira compra, quando a conta nasce na plataforma e os eventos da Stripe chegam
juntos. O código é de 21/12 (`000f235`) e está em produção.

**Não provado:** que tenha acontecido com alguém. A janela é de milésimos de segundo.

**Correção:** trava por pessoa ao tirar a foto, até gravar (`billing/entitlement-events.ts`). Sem migration.

## 18. `dc8f0aa` em produção, 25/12 04:45 UTC

Deploy `6006fa63`, autorizado pelo dono às 01:45 BRT. Cinco endereços com 200, webhook sem assinatura recusado, login real
pelo Lobby, nenhum erro nem aviso no log até 05:17. Corrida da seção 17: 64 pares de pessoa e plataforma conferidos em
produção, só leitura, 0 divergentes e 0 versões trocadas.

**Medido, sem consulta nem acesso nosso depois das 04:47:45:** da publicação (04:45:52) a 05:16:44, ligado 19 min 55 s e
desligado 10 min 57 s.

**Provado:**

- As telas corrigidas não acordam mais: às 05:16:37 e 05:16:40 um robô abriu `/account` e `/account/login` com o banco
  dormindo, e ele só acordou às 05:16:44, no `/oauth/authorize`.
- O que manteve o banco ligado foi `/subscribe` (04:51:49, 04:56:56 e 04:59:21) e `/oauth/authorize` (04:50:10, de robô, e
  04:59:12, de uma pessoa).
- Um mesmo robô troca de IP a cada pedido e se apresenta como navegador. `robots.txt` não o detém.

**Conclusão:** a economia depende agora de barrar esse robô antes do Core ou de aceitar o custo no plano pago. No código
ainda cabe servir `/subscribe` sem consultar o banco a cada visita; `/oauth/authorize` precisa dele.

## 19. Página de planos sem acordar o banco (25/12)

**Medido em produção com `dc8f0aa`, 04:45:52 a 06:01:16:** ligado 43 min em 75, ritmo de cerca de 104 CU-h por mês (antes
das correções, 114). Os três despertares da segunda parte: 05:16:44, robô disfarçado em `/oauth/authorize`; 05:23:55,
Googlebot em `/subscribe`, quatro visitas; 05:55:13, Googlebot em `/account/login` e `/oauth/authorize`.

**Correção:** com o banco em repouso, `/subscribe` sem sessão usa a cópia tirada ao fim da última janela
(`billing/public-plans.ts`). A cópia só vale enquanto nada aconteceu no processo: painel, webhook ou tarefa a invalidam, e
com o banco em uso a página consulta sempre. A compra continua conferindo preço e modo no banco. Uma mudança feita direto
no banco, fora do Core, aparece em até 1 h.

**Hipótese a medir:** o Googlebot deixa `/account` e `/oauth` quando reler o `robots.txt`, publicado às 03:25 UTC.

**Continua:** o robô disfarçado que começa logins grava no banco e só para se for barrado antes do Core.

## 20. `8b67224` em produção, 25/12 06:34 UTC

Deploy `2457de40`, autorizado pelo dono às 03:33 BRT. Cinco endereços com 200, webhook sem assinatura recusado, login real
pelo Lobby, página de planos idêntica byte a byte à anterior, nenhum erro nem aviso no log até 07:16.

**Provado:** o banco dormiu às 06:43:16. Às 06:45:41, cinco visitas a `/subscribe`, de três mercados e em cinco idiomas,
trouxeram os preços certos sem o acordar. O mesmo valeu para um navegador automático na página inicial (06:48:51) e para o
Googlebot em `/subscribe` (06:58:54). Quem o acordou foi uma pessoa conectada, às 07:04:13.

**Medido, da publicação a 07:16:04:** ligado 16 min em 42, ritmo de cerca de 70 CU-h por mês (114 antes das correções). É
amostra curta, de madrugada, e o robô que começa logins não apareceu nela.

## 21. Medição de 24 h, 25/12 02:20 a 26/12 02:20 UTC

Soma dos intervalos entre `start_compute` e `suspend_compute` do Neon, a 0,25 CU. Só leitura. Conferência pelo contador
`compute_time_seconds`, de 25/12 00:48 a 26/12 02:20: produção 2,96 CU-h no contador e 2,90 nos intervalos; staging 1,71 e
1,68.

| Banco         | Ligado em 24 h | Despertares | CU-h no dia | Ritmo por mês (cota: 100) | Usado desde 15/12 |
| ------------- | -------------- | ----------- | ----------- | ------------------------- | ----------------- |
| Core produção | 638 min (44%)  | 58          | 2,66        | 81                        | 62,1              |
| Core staging  | 329 min (23%)  | 30          | 1,37        | 42                        | 61,7              |
| Lobby         | 211 min (15%)  | 28          | 0,88        | 27                        | 3,3               |

**O dia não foi típico:** produção teve oito publicações dentro da janela, e quase todos os acessos de pessoas foram testes.
Por versão, em ritmo mensal: `065582c` 135, `dc8f0aa` 112, `8b67224` 119, `c1ad5b5` 41 (119 min em 528). De 17:32 a 01:34 UTC,
sem publicação: 85 min em 483, ritmo de 32. Tarde de Natal, com pouco movimento. A projeção simulada era de cerca de 60.

**O que acordou a produção** (hora do despertar contra os pedidos de até 4,5 s antes; faltou ler os pedidos de
16:12 a 16:39, quando o banco já estava ligado):

| Causa                                                             | Despertares | Minutos ligados |
| ----------------------------------------------------------------- | ----------- | --------------- |
| Pessoas e testes                                                  | 20          | 267             |
| Sem pedido: ronda de hora em hora, conciliação e consultas nossas | 13          | 128             |
| Robô disfarçado de navegador, com IP trocado a cada pedido        | 13          | 112             |
| Googlebot                                                         | 5           | 56              |
| Publicação                                                        | 3           | 38              |
| Webhook da Stripe                                                 | 3           | 20              |
| Ensaio de publicação                                              | 1           | 11              |

**Provado agora:** evento real da Stripe com o banco dormindo. Três em produção: chegaram às 06:20:49, 19:47:14 e 00:50:30, um
segundo depois do despertar, e foram processados em 5,7 a 7,4 s, na primeira tentativa. No dia, 9 eventos, todos processados;
152 avisos entregues; conciliações com 107 assinaturas e nenhuma divergência; nenhum erro nem aviso no log.

**Defeito achado:** o robô segue `/locale/…`, recebe o cookie de idioma e volta com ele. `countsAsActivity` tratava qualquer
cookie como sessão e ligava as tarefas de fundo, que acordam o banco. Reproduzido em staging com o banco dormindo: às 02:22:29,
`/`, `/account/login` e `/interaction/xyz` sem cookie não o acordaram; às 02:23:45, `/` só com `gamepro_locale` o acordou às
02:23:46. **Correção:** `gamepro_locale` e `gp_return` não contam como sessão. Seis dos 13 despertares do robô (11:26, 12:22,
12:50, 13:24, 13:59 e 01:01; 59 min) seguem esse padrão.

**Hipótese não confirmada:** o Googlebot deixaria `/account` e `/oauth` ao reler o `robots.txt`. Ele ainda os visitou depois
das 12:05, mas não acordou mais o banco.

**Falta medir:** 24 h sem publicação nem testes, e o efeito da correção acima em produção.

## 22. `2a03be4` em produção, 26/12 05:09 UTC

Deploy `22c72ac2`, autorizado pelo dono às 02:09 BRT. O banco dormiu às 05:18:46. Às 05:20:23, `/`, `/account/login`,
`/interaction/xyz` e `/subscribe`, só com `gamepro_locale`, não o acordaram até 05:21:44, quando a conferência terminou. Login
real pelo Lobby, página de planos idêntica à anterior, nenhum erro nem aviso no log e nenhuma resposta 5xx.

O robô ainda acorda o banco quando começa um login em `/oauth/authorize`, que precisa dele.

## 23. Medição de 72 h, 25/12 00:48 a 28/12 02:20 UTC

Mesmo método da seção 21, só leitura. Contador `compute_time_seconds` em 28/12 02:20: produção 232076 s, staging 227840 s,
Lobby 13967 s. Da linha de base (212966 s e 216111 s) até aqui: produção 5,31 CU-h no contador e 5,09 nos intervalos;
staging 3,26 e 3,20.

Minutos ligados e CU-h por dia, de 02:20 a 02:20 UTC:

| Banco         | 25 a 26/12     | 26 a 27/12     | 27 a 28/12     |
| ------------- | -------------- | -------------- | -------------- |
| Core produção | 638 min (2,66) | 274 min (1,14) | 251 min (1,05) |
| Core staging  | 329 min (1,37) | 202 min (0,84) | 162 min (0,68) |
| Lobby         | 211 min (0,88) | 44 min (0,18)  | 79 min (0,33)  |

Projeção pelo contador, no ritmo das últimas 48 h. Cota: 100 CU-h por projeto e por mês.

| Banco         | Usado em dezembro | Fim de dezembro | Janeiro (31 dias) |
| ------------- | ----------------- | --------------- | ----------------- |
| Core produção | 64,5              | cerca de 69     | cerca de 36       |
| Core staging  | 63,3              | cerca de 66     | cerca de 24       |
| Lobby         | 3,9               | cerca de 5      | cerca de 9        |

**Provado:** depois de `2a03be4`, a produção ficou ligada 17% do tempo (462 de 2701 min), contra 44% no dia da seção 21. Dos 61
despertares, 48 (354 min) vieram sem login nem Stripe por perto, 9 (82 min) com `/oauth/authorize` e 4 (27 min) com a Stripe.
Nenhuma resposta 5xx, nenhum erro nem aviso no log. 12 eventos da Stripe, todos processados na primeira tentativa, em até 7,3 s; 8
conciliações com até 107 assinaturas e nenhuma divergência.

**A queda não é só da correção:** o primeiro dia teve oito publicações e muitos testes; estes dois não tiveram publicação em produção. A
parte de cada causa não foi separada.

**Hipóteses:** a maior parte dos 48 despertares é a ronda de hora em hora, pela distância entre eles, sem conferência um a um. Os 322
inícios de login vieram de 26 redes e só 3 chegaram à troca de token: parecem robôs, mas podem incluir testes nossos.

**Limite da projeção:** são dois dias entre o Natal e o Ano-Novo, com pouca gente. A cota só acaba se o banco passar de 54% do tempo
ligado a 0,25 CU, ou menos se o Neon subir a capacidade sob carga. Mesmo o ritmo do dia mais pesado (82 em 31 dias) caberia.
