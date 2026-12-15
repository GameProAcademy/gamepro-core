/**
 * Logo dos e-mails do GamePro ID — a ÚNICA diferença visual em relação aos templates do CS2 PRO
 * (vendorizados em ./cs2pro). Decisão do dono (15/12/2026): a imagem da logo GamePro com "HUB ID" em verde
 * lima ao lado, como a Academy faz com "ACADEMY". O PNG (3x, fundo transparente) é renderizado a partir de
 * assets/brand/gamepro-logo.png (logo oficial enviada pelo dono) e servido pelo próprio Core em
 * /assets/email/. Nome versionado (-v1): ao trocar a arte, gere -v2 para clientes de e-mail não reaproveitarem
 * a imagem antiga em cache.
 */
export const HUB_ORIGIN = 'https://hub.gamepro.gg';

export const EMAIL_BRAND = {
  logoUrl: `${HUB_ORIGIN}/assets/email/gamepro-hub-id-logo-v1.png`,
  logoWidth: 206,
  logoHeight: 40,
  logoAlt: 'GamePro HUB ID',
} as const;
