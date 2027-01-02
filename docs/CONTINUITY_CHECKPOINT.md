# Checkpoint de continuidade — GamePro Core

> Toda sessão começa aqui, confere com o estado real do GitHub (o real prevalece) e atualiza este arquivo
> ao fim de cada etapa relevante.

## O Lobby sabe quem tem o Passe (02/01/2027, pedido do dono)

- `billing/entitlement-events.ts`: toda mudança de direito também avisa o Lobby (`entitlements.update`, client com
  `application_key = 'lobby'`), só com `{ gamepro_id, version, pass }`. `pass` = `subscriber` (assina, inclusive no teste grátis e na
  carência, ou é a administração), `access` (liberado sem assinar) ou `null`. Plano, valor e faturas **não** vão para o Lobby.
- Lá: `subscriber` ganha a medalha e o pacote Lobo Neon; `subscriber` e `access` deixam de ver a indicação do Passe.
- Migration 0036 enfileira a primeira foto de quem já tem. **Publicar o Lobby antes** (versões antigas ignoram o aviso).

## Acessos liberados sem o bônus da Academy (02/01/2027, pedido do dono)

- `/account/subscription`: `accessLabels` mostra uma etiqueta por produto. Saiu "GamePro Academy · Conteúdo bônus" (os bônus vivem no
  menu Bônus) e o Lobby não repete (`community` + `lobby`). O direito `academy:bonus_content` **continua** no banco: é a chave que
  abre `/account/bonus`. Não apagar.

## Ferramentas nos bônus e aviso por e-mail (02/01/2027, pedido do dono)

- Cinco bônus novos em `/account/bonus`, nos 5 idiomas, todos com `waitDays: 7`: `plano-de-treino`, `kit-de-configuracao`,
  `calls-de-bolso`, `anti-tilt` e `diagnostico-de-conexao` (`src/bonus/tools/`). O texto sai do servidor só para quem já pode abrir; o JavaScript é
  `/assets/bonus.js` (sem conteúdo, sem inline). O que a pessoa preenche fica só no `localStorage` dela: nada no banco.
- **Tela cheia própria** (dono, 02/01/2027): cada ferramenta é um documento separado (`toolDocument` em `tools/shared.ts`), sem
  menu, cabeçalho nem `/assets/id.css`; só voltar, nome e tela cheia. CSS em `/assets/bonus.css`, uma cor por ferramenta (`--a`).
  O Buks Space segue como link externo.
- **Explicação ao entrar** (dono, 02/01/2027): popup de vidro em todas as entradas, com o que é, para que serve e como usar
  (`tools/guide.ts`, 5 idiomas); o botão "?" reabre. Todo bônus com `body` precisa de `guide`.
- **Diagnóstico de conexão** (dono, 02/01/2027): `diagnostico-de-conexao` (`tools/net.ts`, contas em `tools/net-logic.ts`). Três
  testes de 30 s, 5 pedidos por segundo, comparam Wi-Fi, cabo e casa cheia; a pessoa pode somar o ping do CS2. Mede
  `https://gamepro.gg/cdn-cgi/trace` (ponto da Cloudflare mais próximo, sem custo e sem chegar a servidor nosso); se falhar, usa
  `/health`. `connect` em `BONUSES` abre a CSP `connect-src` **só nessa página**. Se `gamepro.gg` sair da Cloudflare, trocar
  `EDGE_ORIGIN`. Não mede o ping dentro do jogo, e a tela diz isso.
- **App GamePro** (`/app`): card Bônus embaixo das áreas, para todos. Sem o anual, diz "Só no plano anual" e leva à mesma página, com
  os cards fechados e o botão para o anual.
- **E-mail `bonus_open`** (`bonus/notify.ts`, migration 0035 `bonus_notices`): sai **1 dia depois** que o bônus abre, um só para os
  que abrem juntos, uma vez por bônus. Mesma regra da página (`bonusAccess`). Admin e liberação manual não recebem. Bônus novo em
  `BONUSES` leva `since` (data da publicação): quem já passou do prazo é avisado 1 dia depois dela.
- `/subscribe`: o item do anual diz quais são os bônus, e há uma dúvida nova explicando o prazo (7 dúvidas).
- Para manter: conjunto de mapas do Premier em `tools/plan.ts` (`MAPS`) e comandos do treino em `tools/config.ts` (`PRACTICE_CFG`).

## Membros com pagamento e acesso (01/01/2027, pedido do dono, 18:27 BRT)

## Lobby ligado para todas as contas (01/01/2027, 22:08 UTC, aprovação do dono às 19:08 BRT)

- `oauth_clients.events_uri` de `gamepro-lobby-web` = `https://lobby.gamepro.gg/auth/gamepro-events`, gravado por SQL em produção, sem
  deploy. O Lobby passou a aparecer em "Minhas plataformas".
- Resultado: 33 avisos entregues (29 contas criadas, 4 já existiam) e `lobby_welcome` para 32 pessoas (menos a equipe).
- Para desligar: `events_uri = null` nesse client. As contas criadas e os e-mails enviados ficam.

## Membros com pagamento e acesso; fim do bônus do anual (01/01/2027, pedido do dono, 18:27 BRT)

- **Membros** (`admin/member-access.ts`): filtro "Pagamento" (Pagos, No teste grátis, Gratuitos) e uma tag colorida por produto em
  que a pessoa entra (Insights, Academy, Lobby), com a mesma regra do login (teste compara as duas). Liberado pelo admin sem pagar
  conta como gratuito. O CSV ganhou `pagamento` e `acessos`.
- **Bônus do anual continua** (ordem do dono às 18:53 BRT, que substitui a das 18:27). A 0033 desligou e a 0034 devolve tudo ao que
  era, com histórico; publicar sempre as duas juntas. A Academy segue **paga**: qualquer Passe vigente (`academy:all_access`) abre
  todos os cursos publicados.

## Item Bônus no GamePro ID (01/01/2027)

- `/account/bonus` (`src/bonus/`): item no menu para todos. Cada item de `BONUSES` (`content.ts`, textos nos 5 idiomas)
  ganha card, com link externo (`url`) ou página própria (`body`). Com `academy:bonus_content` (anual vigente ou conta admin) o card
  abre; sem ele, aparece fechado, com o botão. Link e conteúdo só saem do servidor para quem já pode abrir.
- **1º bônus: 30 dias grátis no Buks Space** (dono, 02/01/2027; `https://buks.space/ativar/`). `waitDays: 7`: abre 7 dias depois do
  primeiro pagamento confirmado (14 dias desde a assinatura, com os 7 grátis). Regra em `bonus/access.ts`: fatura de R$ 0,00 não conta;
  importado vale pela data da importação; admin e liberação manual não esperam. No período grátis o card mostra a data prevista.
  Cada abertura fica na auditoria (`account.bonus.open`).
- **Mudar para o anual** (`billing/upgrade.ts`): portal da Stripe no fluxo `subscription_update_confirm`, com uma configuração só
  para isso por preço anual (`metadata.gamepro_upgrade_price`), criada na primeira vez. A configuração geral do portal Live continua
  sem troca de plano. O botão "Trocar plano" do mensal em Minha assinatura usa o mesmo caminho.
- Sem assinatura: checkout do anual do mercado da pessoa. Pagamento pendente ou cancelamento agendado: vai para Minha assinatura.

## Teste grátis e medição de vendas (01/01/2027, pedido do dono)

- **/subscribe com prova e dúvidas** (`billing/subscribe-more.ts`, em produção desde 01/01 20:13 UTC): os planos seguem na
  primeira dobra; abaixo, 3 telas do produto por idioma (`assets/product`), 3 falas reais de alunos autorizadas pelo dono
  (não reescrever) e 6 dúvidas. A resposta de cobrança muda com a chave dos dias grátis.
- **Produção em `df662aa`** (#146, deploy `2b677b37`, aprovação do dono em 02/01 às 00:44 BRT; volta: `62d7e40`): bônus Buks Space.
- Antes: `62d7e40` (#141 e #142, deploy `549fda13`, aprovação do dono às 19:15 BRT; volta: `df84f5b`): item Bônus e filtro/tags em Membros. Falta conferir a troca mensal → anual na Stripe Live.
- Antes: `df84f5b` (#139, deploy `8863311a`, aprovação do dono às 17:45 BRT; volta: `b0071da`): `/subscribe` sem seletor de região; moeda pelo país da conta ou do IP, `?region=` ignorado.
- Antes: **`b0071da`** (#137, deploy `63599241`, aprovação do dono às 17:13 BRT; volta: `511bc87`).
- Antes: **`511bc87`** (#134 e #135, deploy `a6afcc77`, 01/01 17:37 UTC, aprovação do dono às 14:36 BRT; volta: `c2efbc1`). gamepro.gg 3.9.0 no ar.
- **Chave dos dias grátis** (pedido do dono, 01/01 13:48 BRT): Admin → Configurações de venda → dentro de "Pagamento Global",
  só aparece com o pagamento ligado (`POST /settings/trial`, auditoria `billing.trial`). Ligada: `/subscribe` e as páginas de
  vendas do gamepro.gg mostram os dias grátis; desligada: pagamento normal. O site lê `GET /offer.json`
  (`{"trial_days": n}`, CORS aberto, 30 s de cache, 0 com o pagamento desligado, não acorda o banco).
- **Produção em `c2efbc1`** (#131 e #132, deploy `21a919c8`, 01/01 08:31 UTC, aprovação do dono às 05:29 BRT; volta: `a4c6d1f`).
  Migration 0032 aplicada. `trial_days` = 7 em produção desde 01/01 08:36 UTC (gravado por SQL; para desligar: Admin → 0).
  Cópia do banco: branch Neon `backup-antes-0032-2027-01-01`. Checkout real conferido até a tela da Stripe, sem pagar:
  "7 dias grátis", R$ 0,00 hoje. gamepro.gg 3.8.7 no ar. Falta: `GA4_API_SECRET` (o dono cria) e um teste completo com cartão.
- **Teste grátis**: `billing_settings.trial_days` (Admin → Configurações de venda). Cartão sempre pedido
  (`payment_method_collection=always`), cobrança automática no fim; cartão removido no teste → cancela sem cobrar.
  Um teste por pessoa, pela conta ou pelo e-mail (`trialDaysFor`). Limite conhecido: visitante sem login só informa o
  e-mail na Stripe, então quem refaz o checkout deslogado ainda vê a oferta; repetido com o mesmo e-mail cai no vínculo
  pendente. Textos em `/subscribe`, Minha assinatura, `/checkout/done` e e-mails `billing_trial_started`,
  `billing_trial_account_created` e `billing_trial_will_end` (3 dias antes, com data e valor).
- **Origem da venda** (`billing/attribution.ts`, migration 0032): vem no endereço de `/subscribe` (`utm_*`, `gp_src`,
  `gp_med`, `gp_cmp`, `gp_ref`), segue em campo oculto → metadata da Stripe → `billing_attributions`. Sem cookie nem dado
  pessoal. Admin → Faturas e reembolsos → "Vendas por canal (90 dias)".
- **Google Analytics pelo servidor** (`billing/ga4.ts`): `view_subscribe_page`, `begin_checkout`, `start_trial` e
  `purchase` (primeira cobrança maior que zero), só de quem aceitou a medição no gamepro.gg (`gp_ga` no link). Variáveis
  `GA4_MEASUREMENT_ID` e `GA4_API_SECRET` só em produção; sem elas nada é enviado.
- MRR do Admin não conta assinatura em teste.

## Atualização 31/12/2026

- **Todo mundo no Lobby, boas-vindas e convites do Passe** (pedido do dono, 31/12 16:11 BRT). Sem migration.
  - Toda conta ativa ganha conta em cada produto grátis e aberto com `events_uri` (`provisionFreeProducts`). O Lobby cria a conta em
    `POST /auth/gamepro-events` (gamepro-lobby #68). **O interruptor é o `events_uri` do client `gamepro-lobby-web`**: sem ele, nada acontece.
  - `lobby_welcome`: um por pessoa, menos equipe; link de acesso de 3 dias que entra direto no Lobby (`/welcome?…&app=lobby`).
    Conta com menos de um dia espera completar um dia.
  - `pass_invite_1…8`: a cada 4 dias, só no modo pago, para quem não tem direito vigente e **aceitou novidades por e-mail**.
    Descadastro em `/unsubscribe`, com link assinado pelas `COOKIE_KEYS`. O andamento é a própria `email_outbox`: não apagar essas linhas.
- **Produção em `607c790`** (#128, deploy `e8ece594`, 31/12 03:11 UTC, aprovação do dono às 00:07 BRT; volta: `2a03be4`). Sem
  migration. `PHOTO_UPLOAD` ligado no Lobby (gamepro-lobby #67). Falta uma troca de foto real de ponta a ponta em produção.
- **Foto trocada a partir do Lobby** (pedido do dono, 30/12 22:06 BRT). `POST /account/avatar` e `/account/avatar/delete` aceitam a
  origem de um client próprio ativo do mesmo site (`*.gamepro.gg`), com a sessão daqui e o GamePro ID esperado em `x-gamepro-id`
  (409 se for outra conta). São as únicas rotas com CORS e credenciais (`account/photo-platforms.ts`). Depois da troca ou remoção, feita em qualquer
  lugar, o Lobby recebe `POST /auth/profile-changed` só com o GamePro ID e vem buscar a foto. Sem migration.
- Academy e Insights leem a foto no login (claim `picture`): a troca aparece lá na próxima entrada.

## Atualização 28/12/2026

- **Banco medido por 72 h** (auditoria do banco em repouso, seção 23). No ritmo das últimas 48 h, janeiro ficaria em cerca de 36 CU-h
  na produção, 24 no staging e 9 no Lobby, de 100 por projeto. Cabe no plano gratuito. Medir de novo em janeiro, com
  movimento normal. Produção segue em `2a03be4`.

## Atualização 26/12/2026

- **Produção em `2a03be4`** (#123, deploy `22c72ac2`, 26/12 05:09 UTC; volta: `075bf1a`). Antes, `075bf1a` (#122, App GamePro; deploy `21695425`, 26/12 01:34 UTC, aprovação do dono às 22:34 BRT de 25/12; volta:
  `c1ad5b5`). Sem migration. No ar também no Insights (#752), Academy (#21 e #22), Lobby (#46) e gamepro.gg 3.7.0.
- **Banco medido por 24 h** (auditoria do banco em repouso, seção 21): Core produção 2,66 CU-h no dia, ritmo de 81 por mês;
  staging 42; Lobby 27. Cota: 100 por projeto. Medição de 72 h na seção 23.
- O cookie de idioma não conta mais como sessão, e o robô que o carregava deixa de acordar o banco. Em produção desde
  26/12 05:09 UTC (`2a03be4`, deploy `22c72ac2`; volta: `075bf1a`).

## Atualização 25/12/2026 (noite): App GamePro

- **Um só app (PWA) para Insights, Academy, Lobby e conta** (pedido do dono, 25/12 19:32 BRT). Código em `apps/core/src/webapp/`,
  sem migration. O app é `https://id.gamepro.gg/app`: sem sessão pede o login e volta para a tela de áreas; com sessão abre
  direto nela. `/app/install` instala; `/app/go/<área>` entra na plataforma.
- As plataformas carregam `https://id.gamepro.gg/assets/app.js` (convite + "Instalar App" no menu). O convite volta a cada 2 dias,
  mesmo fechado, por 30 dias desde a primeira vez, contado em cada site; some quando o app está instalado. Uso e atributos no
  comentário do topo de `webapp/client.ts`.
- Cada plataforma serve `/.well-known/web-app-origin-association` (com `https://id.gamepro.gg/app`) para o app abrir sem barra de
  endereço no computador, e `/gamepro-app.webmanifest` para o Android saber que já está instalado. Origens em `PLATFORM_ORIGINS`.
- Limites dos navegadores: no iPhone a instalação é manual (Compartilhar, Adicionar à Tela de Início); no celular, as plataformas em
  outro domínio mostram uma barra fina com o endereço.

## Atualização 25/12/2026

- **Lobby aberto ao público** às 07:52 UTC, pelo Admin: `lobby` passou de `reserved` para `enabled` com acesso padrão
  (ordem do dono às 04:31 BRT). Volta: `reserved` no mesmo lugar.
- Antes, produção em `33ae25e` (#114 e #115, deploy `96bb6e9e`, 25/12 09:41 UTC, aprovação do dono às 06:40 BRT; volta de
  código: `bd22420`). Migration 0031 aplicada: só o Lobby `free`. Cópia do banco antes dela: ramificação Neon
  `backup-antes-0031-2026-12-25` (`br-autumn-sea-avnshvgw`, sem compute); pode ser apagada quando o dono quiser.
- Produção até 26/12 01:34 UTC: `c1ad5b5` (#120, deploy `6a978122`, 25/12 16:46 UTC, aprovação do dono às 13:46 BRT; volta: `5141b1f`),
  sem migration.
- Antes, produção em `5141b1f` (#118, deploy `d907694e`, 25/12 16:16 UTC; volta: `33ae25e`), sem migration.
- **Planos no celular** (pedido do dono, 25/12 13:19 BRT): até 900px, o Mensal vem primeiro e marcado, os cards deslizam com
  o dedo (`scroll-snap`) e um pedaço do Anual fica à vista na direita; o alternador acompanha nos dois sentidos (`ui/script.ts`).
  `isPhone` marca o Mensal já no HTML. No computador nada mudou: lado a lado, Anual em destaque.
- **Planos sem "GamePro Community"** (pedido do dono, 25/12 13:07 BRT): em `/subscribe` e nos acessos da conta, o direito
  `community` do Passe aparece como "Lobby GamePro" nos 5 idiomas; a frase de abertura não cita mais a comunidade. Só texto:
  a chave `community`, os planos e os preços não mudaram.
- **Grátis ou pago por produto** (pedido do dono às 05:49 BRT): coluna `billing_applications.pricing` (migration 0031,
  aditiva; só o Lobby nasce `free`), regra em `billing/product-pricing.ts`, seletor "Cadastro e acesso" em
  Admin › Produtos, só para super_admin, com motivo e histórico.
  - Vale com o Pagamento Global ligado; desligado, tudo é grátis.
  - Produto grátis, ligado e com acesso padrão: quem chega por ele cria a conta na hora (formulário ou FACEIT) e entra sem
    Passe; `account.provision` vai só para esse produto (#114). Academy, Insights e o painel continuam mandando conta nova para `/subscribe`.
  - Produto pago fora de qualquer plano (o Lobby, se virar pago): entra quem tiver qualquer Passe vigente.
  - Trocar o preço avisa só a plataforma afetada (`commercial.mode`, que ela já entende). `/v1/commercial` segue global.
  - Voltar o código não exige voltar a migration: a versão anterior ignora a coluna.
- O atalho "Lobby" do topo leva a `https://lobby.gamepro.gg/`, e o client do Lobby ganhou `initiate_login_uri`: aparece o
  botão Acessar em Minhas plataformas.

## Atualização 24/12/2026

- **Cota do Neon**: o banco agora dorme sem uso. #103 e #104 em **produção em `0f48c0c`** (deploy `ec439d1f`, 23:01 UTC,
  aprovação do dono às 19:30 BRT). Primeira suspensão em produção às 23:14:46 UTC. Dezembro estava em 58,7 das 100 CU-h
  antes da troca. **Medir o consumo em 25/12 e 27/12**; crescimento de uso ainda pede plano pago. Provas, riscos e volta em
  `docs/audits/2026-12-24-banco-em-repouso.md` (seções 11 a 15).
- **Produção em `8b67224`** (#109, #110 e #112, deploy `2457de40`, 25/12 06:34 UTC, aprovação do dono às 03:33 BRT;
  volta: `dc8f0aa`). Telas de `/account` e `/subscribe` sem sessão não acordam o banco; foto de direitos com trava por
  pessoa. Falta barrar o robô que começa logins por `/oauth/authorize`: depende do dono, na Cloudflare ou com o plano pago
  do Neon (auditoria, seções 16 a 20).

## Atualização 22/12/2026

- **Conta admin entra em produto reservado** (`identity/app-access.ts`, origem `admin`): super_admin ativo tem acesso a
  todo produto que não esteja `disabled`, sem exceção individual. Pedido do dono (22/12 11:03 BRT) para administrar o
  Lobby antes da abertura. `user_admin` e demais funções não herdam. Sem migration. Produção em
  `45e4432` (#101, deploy `d903b4e1`).
- **GamePro Lobby** no ar em `https://lobby.gamepro.gg` (repo `gamepro-lobby`): client público `gamepro-lobby-web`,
  produto `lobby` ainda `reserved`; DDvgYO e 0jeANK entram por exceção individual.

- #95: botão **Acessar** em Minhas plataformas (abre a plataforma em nova guia; endereço = origem do
  `initiate_login_uri` do client ativo; só com conta ativa ou conta admin; 5 idiomas). Produção em `da5884f`
  (deploy `d68843b8`, aprovado pelo dono às 00:33 BRT).
- #97: botões dos cards lado a lado. Produção em `59c6b60` (deploy `b1d9300b`, aprovado às 01:21 BRT).
- #98, produção em `bd1aa9b` (deploy `f8754ee0`, aprovado às 01:37 BRT): Minha assinatura só com os planos do mercado da pessoa (sem
  "Outros países e moedas"); Foto do perfil + País e Nome + Nick lado a lado no desktop.

## Atualização 21/12/2026 (Missão 4.0, pedidos do dono das 21:35 BRT)

- **Modo pago ligado em produção** desde 22/12 00:11 UTC (Admin → Pagamento Global). `BILLING_LEGACY_EMAILS=true`
  no `core-production` (22/12 00:35 UTC, aprovado pelo dono): os 7 assinantes importados recebem os avisos de cobrança.
- **Portão de acesso pago no login** (`billing/access-gate.ts`): modo pago + produto do catálogo + sem direito vigente
  → sem code; página com o motivo (pagamento, cancelamento, liberação encerrada, sem plano) e ida automática (8 s)
  para `/subscribe`. Carência continua entrando (popup + bloqueio de demos nos apps). Refresh/userinfo também param.
- **Conta admin (super_admin)**: acesso eterno a todo o catálogo sem grant (`effectiveEntitlements` fonte `admin`);
  não pode ser bloqueada, perder acesso por produto, ter ciclo/pausa/revogação na liberação manual, nem desativar/
  excluir contas de plataforma. Não existe rota de troca de e-mail no Core.
- **`/subscribe` nova** (`billing/subscribe-page.ts`, `ui/subscribe-styles.ts`): uma dobra sem rolagem, sem menu
  lateral, cards Mensal/Anual lado a lado (Anual pré-selecionado, “Melhor valor”), alternador só com CSS, 5 idiomas,
  região por `?region=`. Conta logada sem Passe vê a página com a compra na própria conta.
- **Cadastro no modo pago** (`/interaction/:uid?mode=register`) vai direto para `/subscribe?lang=…`, sem tela no meio.
  `/subscribe` usa o mesmo `languageSelector` da página inicial; no celular, “Já tenho GamePro ID” fica sob a região.
- Landing pages / Payment Links e WordPress: **não tocar** (missão especial futura).

## Estado atual (2026-12-15)

- **Infraestrutura de bancos (15/12/2026, missão de migração; relatório `docs/INFRASTRUCTURE_MIGRATION_FINAL_REPORT.md`,
  EM ANDAMENTO):** staging do Core no Neon `dawn-tooth-48165279` (0001–0006, `core_owner`/`core_app`, ADR-0010, #24);
  Supabase `gamepro-core` antigo pausado; backups diários criptografados para o R2 com teste real de restauração em
  `ops/db-backup` (#29, #31; Railway projeto "GamePro Ops", serviço `db-backup`, 06:17 UTC), papel `gp_backup_ro`
  em Core prod e staging. Produção do Core em 0007 desde 15/12 21:56 UTC (`4172626`). As tabelas continuam com `core_app` como dona: a transferência para `core_owner` (ADR-0010) é da missão de infraestrutura.
- `main`: PRs #1–#10 mergeados com CI verde (#4 hash de tokens bearer, ADR-0007; #5 design system;
  #6 verificação de e-mail, recuperação de senha e outbox, ADR-0008; #8 template de e-mail do CS2 PRO;
  #9 MFA por e-mail, autologin por link, painel `/account` e `/account/security`, ADR-0009, migration 0004; #10 `amr` no cadastro + E2E de staging).
  Auditoria: `docs/audits/2026-12-15-staging-audit.md`.
- **Aprovação geral de merges** (dono, 15/12/2026 08:40 BRT, na conversa): o Claude pode mergear PRs do
  `gamepro-core` sem pedir um a um, desde que `pnpm verify` e o CI estejam verdes. Não cobre produção, DNS,
  Lovable nem bancos do CS2 PRO/Academy.
- Decisão do dono (15/12): MFA por código enviado por e-mail (não TOTP); autologin.
- **Produção (15/12)**: `https://hub.gamepro.gg` com **certificado válido** (Railway: verified + VALID), serviço
  `core-production` no ambiente `production`, banco Neon `gamepro-core-production` (Free). **Produção fixada num
  commit**: merge na `main` só publica o staging; produção exige aprovação por versão
  (`docs/runbooks/production-release.md`). Isolamento entre usuários 17/17; contas de teste inertes 6/6
  (`docs/security/rls-and-isolation.md`, `docs/operations/test-data-retention.md`). Contas, clients e 57
  linhas de auditoria de teste **retidos por decisão do dono** (não apagar). Snapshot Neon
  `snap-mute-cake-avvl1py7`. **Produção publicada com aprovação do dono em `5821439`** (deploy `cc00639d`,
  15/12 13:28 UTC). E-mail pela **Hostinger SMTP** (decisão do dono): **staging envia** por `id@gamepro.gg` (teste entregue a
  `ia@gamepro.academy` 15/12 14:03 UTC); produção ainda em `outbox`
  (`docs/email/SENDING_SETUP.md`). **Não está pronto para
  usuários reais**: envio de e-mail, backup testado, admin/RBAC e decisão sobre o plano Free pendentes.
- Fase 2 restante: passkeys, sessões/dispositivos, apps conectados, perfil/preferências, troca de e-mail,
  MFA obrigatória para admins (com RBAC).
- **Staging validado após #4–#6** (deploy `aecee0e3`): OIDC 14/14, hash de tokens, verificação de e-mail e
  recuperação de senha completas em staging (`docs/audits/2026-12-15-staging-audit.md`). Nenhum e-mail real
  enviado (`MAIL_TRANSPORT=outbox`).
- **Staging validado após #8–#10** (deploy `c903e078`, commit `4971151`): OIDC 14/14; painel, MFA por e-mail
  e autologin **24/24** (`apps/core/scripts/smoke-staging-mfa.ts`). A 1ª rodada (após #9) deu 22/24: defeito
  de `amr` no cadastro (corrigido no #10) e um erro do script (corrigido). 17/17 e-mails `held`, nenhum enviado.
- **Staging no ar**: `https://core-staging-a5e20f92.up.railway.app` — Railway "GamePro Core"/`staging`,
  serviço `core`. Config do serviço: `docs/runbooks/deploy.md`.
- **Banco**: Supabase `gamepro-core` (ref `cmnzbrvyxocsesmklwgw`, us-east-1, free). Migrations 0001–0004
  aplicadas pelo pre-deploy; todas as tabelas com RLS, donas `core_app`, 0 grants para anon/authenticated;
  Data API testada de fora com a chave pública → 401/42501 em todas as tabelas.
- **Validação E2E em staging**: `scripts/smoke-staging.ts` 14/14 PASS (cadastro pela tela, code+PKCE,
  ID token, userinfo, rotação e reuso de refresh, replay de code revoga tokens, sem PKCE, open redirect).
- Client `staging-smoke` (público, redirect localhost) existe só no staging para o smoke test.
- Segredos do staging foram gravados pelo Claude no Railway com aprovação explícita do dono (15/12/2026).

- **Subscriptions & Billing 1.0** (missão mestre de 15/12): Gate 0 em `docs/audits/subscriptions-gate-0.md`
  (PR #20). Decisões do dono: o Core assume tudo e migra os assinantes do WordPress/UAP; a Stripe foi
  reconectada em Test Mode; Passe CS2 PRO = All Access; carência de 7 dias.
  - Fundação: migration 0005, webhook assinado e idempotente, processador, entitlements e `/v1/me/*`;
    ADR-0011; estado em `docs/subscriptions/README.md`.
  - Sistema completo (decisões comerciais do dono às 15:06 BRT): migration 0006, Checkout, conta automática,
    reivindicação, Portal, reconciliação, Admin com RBAC e MFA, área do assinante, cupons, reembolsos com
    justificativa, disputas que suspendem só a assinatura afetada, 20 e-mails × 5 idiomas, migração do WordPress
    (simulação e importação idempotente), relatórios CSV.
  - Catálogo de teste: `prod_VodPVzv2LLu9ze` com 14 preços que espelham o Live.
  - Staging: Neon `dawn-tooth-48165279` (migrado pelo PR #24 paralelo), webhook de teste
    `we_1UmwsgH3Z2Dy2a3YN62vWQev`, `STRIPE_SECRET_KEY` de teste ativa e portal `bpc_1Un0aIH3Z2Dy2a3YlbinDLw7`.
    Checkout Session real validada.
  - Pendente: um pagamento com cartão de teste feito pelo dono.
  - PRs #26–#28 corrigiram defeitos achados no staging. #27 também afeta a produção (`5821439`): ativar MFA
    pelo navegador provavelmente recebe 403. Precisa de deploy aprovado.
  - Plano de produção: `docs/subscriptions/production-activation.md`.
  - **Produção publicada em `4172626`** (deploy `39a4694c`, 15/12 21:56 UTC, aprovação do dono às 18:55 BRT).
    Migrations 0005–0007 aplicadas e `STRIPE_MODE=live`. O billing segue inerte: não há chave Live nem webhook
    Live. Ativá-lo segue `docs/subscriptions/production-activation.md` a partir do passo 2, com aprovação.
  - MFA do admin é opcional (decisão do dono, #33).
  - **Stripe Live na produção (16/12):** chave restrita `rk_live` do dono aceita (deploy `5f9ef07e`). Webhook Live do
    Core `we_1UnAH2H3Z2Dy2a3YX5zIsGDu` criado com aprovação, segredo gravado (deploy `6e8518f3`). O webhook do
    WordPress segue ligado. Próximo: o dono sincroniza o catálogo no Admin (passo 5); depois vêm a simulação da
    migração Live (passo 7) e a importação, que exige aprovação.
  - **E-mail:** o Railway Hobby bloqueia SMTP de saída. Produção e staging enviam pela Hostinger Mail API
    (`MAIL_TRANSPORT=hostinger_api`, #35). Produção em `4a8f4c7` (deploy `2824c8bd`); entrega confirmada no log
    da Hostinger. `ia@gamepro.academy` é `super_admin` na produção (auditoria id 60).
  - Nunca tocar no webhook do WordPress (`we_1TN9KAH3Z2Dy2a3YU8N8m01M`) sem aprovação.
  - **Paridade com o Automator do WordPress + painel do assinante (16/12):** as 4 receitas foram analisadas;
    o mapeamento e as divergências intencionais estão em `docs/subscriptions/automator-parity.md`.
    - Migration 0008:
      - ciclo, valor e moeda no item;
      - políticas por ciclo, com `academy:bonus_content` só no anual;
      - país do cliente, `nickname` do preço, PDF da fatura e `started_at`.
    - Idioma pelo país, régua da carência (D3 e véspera) e dois e-mails novos (22 × 5 idiomas).
    - Painel com pagar fatura, atualizar cartão, trocar plano e cancelar por deep links do portal, mais reativar
      e PDF.
    - `plan_type` e `legacy_status` em `/v1/me/subscriptions`.
    - **Produção em `9aa89ef`** (deploy `baa60ff3`, 16/12 06:11 UTC, aprovação do dono às 03:10 BRT). Migration
      0008 aplicada; 33 tabelas, todas com RLS; usuários e auditoria preservados. A venda pelo Core continua
      fechada (`checkout_enabled=false`) até a Academy ler os direitos do Core.
    - #42 (`c0c1925`): todos os países de língua espanhola recebem `es` (pedido do dono). Está no staging; a
      produção depende de aprovação.
    - O portal Live usa a configuração padrão (a mesma do WordPress): cancelar, cartão e faturas ligados; troca
      de plano desligada. Uma configuração própria do Core depende de decisão do dono.

- **16/12, 07:08 UTC — produção em `edb64e6`** (deploy `ceeceb75`, aprovação do dono às 03:45 BRT):
  - **Domínio novo: `https://id.gamepro.gg`** (`ISSUER`). `hub.gamepro.gg` responde 308 para o domínio novo
    (`LEGACY_HOSTS`), exceto o webhook e as imagens de e-mail. DNS na Cloudflare: CNAME `id` e TXT
    `_railway-verify.id`. O webhook Live da Stripe aponta para `id.gamepro.gg`. Ver
    `docs/runbooks/domain-id-gamepro.md`.
  - Seletor de idioma igual ao do CS2 PRO no topo e ícone do site.
  - Migration 0009: `users.public_id` (6 caracteres [A-Za-z0-9], claim `gamepro_id`); o `sub` segue o UUID.
  - País no cadastro, no perfil e vindo da Stripe.

- **16/12, 08:03 UTC — produção em `a3665ad`** (deploy `ab24703f`, aprovação do dono às 05:02 BRT):
  - seletor de idioma compacto;
  - país com busca e bandeiras SVG, pré-selecionado pelo IP (base CC0 local);
  - senha + confirmação com medidor; mínimo de 8 caracteres;
  - largura máxima de 1300px;
  - `script-src 'self'` (só `/assets/id.js`);
  - CSS e JS com versão por hash na URL.

- **16/12 — Administração de membros + visual HUD nas páginas internas** (PR deste ramo):
  - `/account/admin` (painel) e `/account/admin/members`: lista, busca e filtros, IP de cadastro e último
    IP, bloquear e desbloquear com motivo (encerra sessões), criar membro com convite, sessões, notas, CSV,
    auditoria.
  - Migration 0010 e papéis `user_admin`/`user_support`. Ver `docs/runbooks/members-admin.md`.
  - Correção do campo País (layout em coluna).

- **16/12 (noite) — Menu da equipe unificado e Admin nos 5 idiomas** (PR deste ramo):
  - O Admin de cobrança deixou de ter layout próprio: entra no painel da conta com submenus Cobrança e Sistema.
  - "Papéis" virou "Funções", com nome e descrição legíveis.
  - Novo registro de auditoria em Sistema (`super_admin`/`auditor`).
  - Seletor de idioma vale para todas as páginas (cookie acima do perfil); textos da equipe traduzidos.
  - Formulários e tabelas do Admin redesenhados (grade, mini formulários por linha).
  - Ver `docs/runbooks/members-admin.md`.

- **16/12 (noite) — super_admin permanente:** ninguém remove a função, nem o próprio titular (tela, rota,
  `revokeRole` e gatilho no banco, migration 0011). Ver `docs/subscriptions/rbac.md`.

- **17/12 — Página inicial e idioma:**
  - Textos da inicial com os produtos oficiais (Insights, Times, Academy, Lobby).
  - Lista de idiomas do painel removida (vale o seletor do topo).
  - Entrar troca o painel pelo login sem recarregar (fetch same-origin; CSP `connect-src 'self'`).
  - Idioma: `?lang` > seletor > perfil > país do visitante > navegador > inglês (`i18n/geo-locale.ts`).
  - Telas de saída concluída e de erro com botão "Entrar novamente" e sem código técnico.

- **19/12 — Missão GamePro Identity 2.0 (em andamento):**
  - Auditoria da Fase 0: `docs/audits/2026-12-19-identity-2-0-audit.md`. Arquitetura: ADR-0012.
  - Mergeados: #57 acesso por produto (0012), #58 back-channel logout (0013), #59 contas da Academy com senha
    migrada por prova de posse (0014). **Produção em `9cd90dd`** (deploy `a61ffd44`, 05:35 UTC, aprovação do dono
    às 02:18 BRT); staging idem.
  - Conta administradora: e-mail trocado de `ia@gamepro.academy` para `id@gamepro.gg` no Core (mesmo UUID,
    GamePro ID `hyMYI9`, `super_admin`), no Supabase da Academy e no `auth.users` do `cs2pro`; perfil e funções do
    CS2 dependem do PR `cs2-pro-hub#715`.
  - Academy → GamePro ID: 25 alunos importados como identidades globais (UUID e GamePro ID novos, e-mail
    verificado, sem hash de senha; a senha migra no primeiro login por prova de posse no Supabase da Academy);
    `identity_links` da Academy com 26 vínculos `issuer + sub` (25 alunos + admin). Nenhum e-mail enviado.
  - Limpeza de contas de teste (pedido do dono): Core — 9 contas de teste apagadas (auditoria preservada: o
    vínculo virou `metadata.actor_deleted`; registro `admin.test_accounts.deleted`), restam 26 contas ativas
    (admin + 25 alunos). Insights — 12 contas de teste desativadas e com exclusão pedida pelo fluxo oficial do app
    (`account_deletion_jobs`, executado pelo cron `account-lifecycle`; evidência RAW preservada no modo
    `anonymize`); time de teste expurgado pela retenção. Academy — `e2e-student` **mantido** até decisão do dono:
    é a conta usada pelos testes E2E do CI da Academy (`E2E_STUDENT_*`).
  - **Produção em `61bccc3`** (deploy `2ba63f1c`): #61 Membros com ações em massa (produto, sessões,
    bloqueio), filtros de país e idioma, sem coluna Verificação, Acesso aos produtos em linhas; #62 foto global
    (0015 `user_avatars`, WebP 256 px sem metadados, `/avatars/<GamePro ID>.webp`, claim `picture`).
  - Insights (`cs2-pro-hub#719`, migration `identity_global_accounts` aplicada): 25 alunos provisionados com
    conta local sem senha, vinculados por `issuer + sub` (`identity_links`), fora dos lembretes e da
    desativação até o primeiro acesso; admin vinculado ao `sub` `5b959b15…`. 12 contas de teste do Insights
    concluídas pelo fluxo oficial (anonimizadas quando há evidência RAW). Academy: `e2e-student` apagado.
  - Próximo: provider `custom:gamepro` nos Supabase e botão "Entrar com GamePro ID" nos produtos (PR 4);
    sincronização de novos cadastros e da foto para os produtos; conta de teste do CI da Academy.

- **21/12 — Missão Master "GamePro Global Billing & Identity" (em andamento):**
  - Fase 0 (somente leitura): `docs/audits/2026-12-21-global-billing-identity-audit.md`. Espelho bate com a Stripe
    Live (107 assinaturas: 8 active, 1 past_due, 69 unpaid, 14 canceled, 15 incomplete_expired); 0 direitos
    concedidos; nenhum preço liberado para venda; nenhuma plataforma consome os direitos do Core (lacuna G1).
  - Produção em `82dae51` (21/12 11:40 UTC): #78 planos GamePro + `entitlements.update`; #79 mercado regional,
    dados do cliente e handlers de 3 eventos (0024); #80 boas-vindas com link mágico de uso único (0025); #81
    importação só por reivindicação do titular (0026). Plano Passe Live = 14 preços ativos, 7 mercados.
  - Webhook Live: 27 eventos (+ async_payment_failed, customer.created, customer.updated). WordPress intocado.
  - Simulação oficial run #1; paywalls prontos e desligados (Academy #18, Insights #736).
  - Plano de transição e runbook do paywall: `docs/subscriptions/transition-plan.md`.

## Regras do dono para este projeto

- Nunca operar o Lovable; não tocar no banco Lovable do CS2 PRO; não misturar com a infra da Academy.
- Sem gastos/planos pagos sem autorização; sem mudanças de DNS sem validação prévia.
- Nenhuma funcionalidade "concluída" sem teste e validação; nunca simular sucesso.

## Próximos passos

1. Fase 2 restante: sessões/dispositivos e revogação, apps conectados, perfil/preferências, troca de e-mail
   e de senha pelo painel, histórico de acessos, passkeys.
2. Admin com RBAC, primeiro admin seguro, MFA obrigatória para admins, gestão de clients.
3. Fase 3: `/v1` + entitlements; Stripe test mode (depende das chaves do dono).
4. E-mail: dono confirma o recebimento do teste; depois, aprovação para ligar o SMTP na produção.
5. Dono: conta Brevo + SPF/DKIM/DMARC no domínio remetente.
