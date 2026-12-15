# Design system GamePro Core (GamePro/CS2)

## Origem: auditoria somente leitura do CS2 PRO (`GameProAcademy/cs2-pro-hub` @ `24fdf40`)

| Item             | CS2 PRO (fonte)                                                                                                                                                                     | GamePro Core                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Fontes           | `src/styles.css` L22–24: Chakra Petch (display), IBM Plex Sans (texto), IBM Plex Mono                                                                                               | Chakra Petch 600/700 e IBM Plex Sans 400/500/600 auto-hospedadas (`@fontsource`, SIL OFL 1.1), subsets latin + latin-ext |
| Hierarquia       | h1–h4 em `--font-display`, `letter-spacing:-0.01em` (L180–190)                                                                                                                      | igual; h1 `clamp(28px,3.2vw,44px)`                                                                                       |
| Cores            | tokens oklch L86–147: fundo `0.16 0.012 250`, card `0.205`, primário lima `0.9 0.19 131`, hover `0.75 0.185 133`, contexto ciano, CT azul `0.71 0.14 245`, T dourado `0.83 0.14 92` | mesmos valores; CT/T só como lados (regra VGL7)                                                                          |
| Gradientes       | `--gradient-primary` `#a4ee65 → #23ad27`, `--gradient-surface`                                                                                                                      | iguais                                                                                                                   |
| Sombras / brilho | `--shadow-card`, `--shadow-glow`                                                                                                                                                    | iguais; brilho só no hover do botão primário                                                                             |
| Raios            | 8 px controles, 12 px painéis (V-1)                                                                                                                                                 | iguais                                                                                                                   |
| Fundo            | `grid-backdrop` 44 px                                                                                                                                                               | grade 44 px com máscara radial + halos lima/CT                                                                           |
| Movimento        | `vgl-rise`, `vgl-sweep`, desligados em `prefers-reduced-motion`                                                                                                                     | `rise`, varredura do radar, blips; desligados em reduced-motion                                                          |
| Interação        | verde padrão, verde mais escuro no hover                                                                                                                                            | igual                                                                                                                    |

Não foram copiados componentes React do CS2 PRO (o Core renderiza HTML no servidor, sem JS no cliente).

## Componentes (apps/core/src/ui, apps/core/src/interaction/html.ts)

`authPage` (hero tático + painel do formulário; empilha abaixo de 1024 px com o formulário primeiro),
`statePage` (sucesso/erro/info), `page` (painel simples), `alertBox`, `primaryButton`, `heroRadar`,
`brandMark`, `icon`, `stateIcon`. Largura máxima 1440 px; colunas `1.25fr / 360–520px`.
Telas cobertas hoje: login, cadastro, sessão expirada, erro OIDC, confirmação e sucesso de logout. Telas
futuras (conta, sessões, MFA, passkeys, Admin) devem usar os mesmos componentes.

## Política de assets

- **Usados:** só arte vetorial original (radar com mapa fictício, mira, bombsites A/B, placar CT×T, insígnias)
  e fontes OFL. Nenhuma URL externa em tempo de execução (teste `design.test.ts`).
- **Não usados de propósito:** os assets do CS2 PRO (`public/cs2/*`: artes e emblemas de mapas, armas, HUD,
  operadores). O próprio `cs2-pro-hub/docs/reference/CS2_ASSETS.md` registra que são arte da Valve sem
  licença aberta, permitidos lá só na fase de desenvolvimento e a revisar antes de lançamento comercial. O
  Core hospeda login e cobrança (uso comercial), então ficam de fora até haver licença ou decisão do dono.
- **Fotos de jogadores e campeonatos:** não incluídas. Exigem licença de uso de imagem verificável e não
  podem sugerir associação oficial com jogadores, equipes ou torneios.
- **Fotos genéricas de esports (sem pessoas identificáveis):** candidatas em Unsplash/Pexels (licenças
  permitem uso comercial); a adicionar via Cloudflare R2 numa etapa futura, com registro de origem.

## Evidência visual

Capturas em `docs/design/screenshots/` (Chrome headless, HTML real renderizado pelo servidor, CSS e fontes
reais): login desktop 1440, cadastro EN 1440, erro 1440, login mobile 390, erro tablet 800.
