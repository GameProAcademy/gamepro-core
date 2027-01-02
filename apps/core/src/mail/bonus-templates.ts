/** Aviso de bônus do plano anual liberado (pedido do dono, 02/01/2027). Um e-mail só para os que abrem juntos. */
import type { Locale } from '../identity/users.js';
import { button, fallbackLink, heading, paragraph, notice } from './cs2pro/email.components.js';
import { renderEmailLayout } from './cs2pro/email.layout.js';
import { EMAIL_THEME as T, escapeHtml } from './cs2pro/email.theme.js';
import type { EmailVars, RenderedEmail } from './templates.js';

export type BonusTemplate = 'bonus_open';

interface Copy {
  hi: string;
  subject: string;
  title: string;
  intro: string;
  cta: string;
  info: string;
  fallback: string;
  footer: string;
}
const COPY: Record<Locale, Copy> = {
  'pt-BR': {
    hi: 'Fala',
    subject: 'Bônus liberado no seu Passe anual 🎁',
    title: 'Já pode abrir',
    intro: 'O seu Passe GamePro anual acabou de liberar:',
    cta: 'Abrir meus bônus',
    info: 'Os bônus ficam no menu Bônus da sua conta, em id.gamepro.gg, enquanto o plano anual estiver ativo.',
    fallback: 'Se o botão não funcionar, copie e cole este endereço no navegador:',
    footer: 'Você recebe este aviso porque tem o Passe GamePro anual.',
  },
  'pt-PT': {
    hi: 'Olá',
    subject: 'Bónus disponível no seu Passe anual 🎁',
    title: 'Já pode abrir',
    intro: 'O seu Passe GamePro anual acabou de disponibilizar:',
    cta: 'Abrir os meus bónus',
    info: 'Os bónus ficam no menu Bónus da sua conta, em id.gamepro.gg, enquanto o plano anual estiver ativo.',
    fallback: 'Se o botão não funcionar, copie e cole este endereço no navegador:',
    footer: 'Recebe este aviso porque tem o Passe GamePro anual.',
  },
  en: {
    hi: 'Hey',
    subject: 'Bonus unlocked on your yearly Pass 🎁',
    title: 'Ready to open',
    intro: 'Your yearly GamePro Pass just unlocked:',
    cta: 'Open my bonuses',
    info: 'You will find them under Bonuses in your account at id.gamepro.gg for as long as your yearly plan is active.',
    fallback: 'If the button does not work, copy and paste this address into your browser:',
    footer: 'You are receiving this because you have the yearly GamePro Pass.',
  },
  es: {
    hi: 'Hola',
    subject: 'Bono desbloqueado en tu Pase anual 🎁',
    title: 'Ya puedes abrirlo',
    intro: 'Tu Pase GamePro anual acaba de desbloquear:',
    cta: 'Abrir mis bonos',
    info: 'Están en el menú Bonos de tu cuenta, en id.gamepro.gg, mientras tu plan anual esté activo.',
    fallback: 'Si el botón no funciona, copia y pega esta dirección en el navegador:',
    footer: 'Recibes este aviso porque tienes el Pase GamePro anual.',
  },
  fr: {
    hi: 'Bonjour',
    subject: 'Bonus débloqué sur votre Pass annuel 🎁',
    title: 'C’est ouvert',
    intro: 'Votre Pass GamePro annuel vient de débloquer :',
    cta: 'Ouvrir mes bonus',
    info: 'Retrouvez-les dans le menu Bonus de votre compte, sur id.gamepro.gg, tant que votre formule annuelle est active.',
    fallback: 'Si le bouton ne fonctionne pas, copiez-collez cette adresse dans votre navigateur :',
    footer: 'Vous recevez cet avis car vous avez le Pass GamePro annuel.',
  },
};

export function renderBonusEmail(locale: Locale, vars: EmailVars): RenderedEmail {
  const c = COPY[locale];
  const url = vars.url ?? '';
  const items = vars.items ?? [];
  if (!items.length) throw new Error('bonus_items_required');
  const intro = vars.name ? `${c.hi}, ${vars.name}! ${c.intro}` : c.intro;
  const list = items
    .map(
      (i) =>
        `<p style="margin:0 0 16px;padding:0 0 0 14px;border-left:3px solid ${T.primary};font-family:${T.fontFamily};font-size:15px;line-height:1.5;color:${T.textSecondary};"><strong style="color:${T.textPrimary};font-size:16px;">${escapeHtml(i.title)}</strong><br>${escapeHtml(i.text)}</p>`,
    )
    .join('\n');
  return {
    subject: c.subject,
    html: renderEmailLayout({
      subject: c.subject,
      preheader: `${c.intro} ${items.map((i) => i.title).join(', ')}`,
      body: [
        heading(c.title),
        paragraph(intro),
        list,
        button(c.cta, url),
        fallbackLink(c.fallback, url),
        notice(c.info, 'info'),
      ].join('\n'),
      footerNote: c.footer,
      lang: locale,
    }),
    text: [
      c.title,
      intro,
      ...items.map((i) => `${i.title}\n${i.text}`),
      `${c.cta}: ${url}`,
      c.info,
      c.footer,
    ].join('\n\n'),
  };
}
