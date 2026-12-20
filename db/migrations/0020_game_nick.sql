-- GamePro Core — 0020: "Nick no jogo" (decisão do dono, 20/12/2026). Aditiva.
-- O nome do perfil passa a ser o "Nome completo"; o nick é um campo separado, usado pelas plataformas
-- (claim OIDC `nickname` e dado do aviso de conta). Opcional para as contas que já existem.
alter table user_profiles add column game_nick text
  check (game_nick is null or (char_length(game_nick) between 2 and 32 and game_nick !~ '[[:cntrl:]]'));
