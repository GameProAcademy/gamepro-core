import type { Locale } from '../identity/users.js';

export type TemplateName = 'verify_email' | 'password_reset' | 'password_changed';

interface Copy {
  subject: string;
  heading: string;
  body: string;
  cta?: string;
  footnote: string;
}

const COPY: Record<TemplateName, Record<Locale, Copy>> = {
  verify_email: {
    'pt-BR': {
      subject: 'Confirme seu e-mail no GamePro ID',
      heading: 'Confirme seu e-mail',
      body: 'Olá, {name}! Toque no botão para confirmar este endereço na sua conta GamePro.',
      cta: 'Confirmar e-mail',
      footnote:
        'O link vale por 24 horas e só pode ser usado uma vez. Se você não criou uma conta GamePro, ignore esta mensagem.',
    },
    'pt-PT': {
      subject: 'Confirme o seu e-mail no GamePro ID',
      heading: 'Confirme o seu e-mail',
      body: 'Olá, {name}! Toque no botão para confirmar este endereço na sua conta GamePro.',
      cta: 'Confirmar e-mail',
      footnote:
        'A ligação é válida durante 24 horas e só pode ser usada uma vez. Se não criou uma conta GamePro, ignore esta mensagem.',
    },
    en: {
      subject: 'Confirm your email for GamePro ID',
      heading: 'Confirm your email',
      body: 'Hi {name}! Tap the button to confirm this address on your GamePro account.',
      cta: 'Confirm email',
      footnote:
        'The link is valid for 24 hours and can be used once. If you did not create a GamePro account, ignore this message.',
    },
    es: {
      subject: 'Confirma tu correo en GamePro ID',
      heading: 'Confirma tu correo',
      body: '¡Hola, {name}! Pulsa el botón para confirmar esta dirección en tu cuenta GamePro.',
      cta: 'Confirmar correo',
      footnote:
        'El enlace es válido durante 24 horas y solo puede usarse una vez. Si no creaste una cuenta GamePro, ignora este mensaje.',
    },
    fr: {
      subject: 'Confirme ton e-mail pour GamePro ID',
      heading: 'Confirme ton e-mail',
      body: 'Salut {name} ! Appuie sur le bouton pour confirmer cette adresse sur ton compte GamePro.',
      cta: "Confirmer l'e-mail",
      footnote:
        "Le lien est valable 24 heures et ne peut servir qu'une fois. Si tu n'as pas créé de compte GamePro, ignore ce message.",
    },
  },
  password_reset: {
    'pt-BR': {
      subject: 'Redefinição de senha do GamePro ID',
      heading: 'Redefina sua senha',
      body: 'Recebemos um pedido para redefinir a senha da sua conta GamePro.',
      cta: 'Criar nova senha',
      footnote:
        'O link vale por 30 minutos e só pode ser usado uma vez. Se não foi você, ignore: sua senha atual continua valendo.',
    },
    'pt-PT': {
      subject: 'Redefinição da palavra-passe do GamePro ID',
      heading: 'Redefina a sua palavra-passe',
      body: 'Recebemos um pedido para redefinir a palavra-passe da sua conta GamePro.',
      cta: 'Criar nova palavra-passe',
      footnote:
        'A ligação é válida durante 30 minutos e só pode ser usada uma vez. Se não foi o próprio, ignore: a palavra-passe atual continua válida.',
    },
    en: {
      subject: 'GamePro ID password reset',
      heading: 'Reset your password',
      body: 'We received a request to reset the password for your GamePro account.',
      cta: 'Choose a new password',
      footnote:
        'The link is valid for 30 minutes and can be used once. If this was not you, ignore it: your current password still works.',
    },
    es: {
      subject: 'Restablecer contraseña de GamePro ID',
      heading: 'Restablece tu contraseña',
      body: 'Recibimos una solicitud para restablecer la contraseña de tu cuenta GamePro.',
      cta: 'Crear nueva contraseña',
      footnote:
        'El enlace es válido durante 30 minutos y solo puede usarse una vez. Si no fuiste tú, ignóralo: tu contraseña actual sigue funcionando.',
    },
    fr: {
      subject: 'Réinitialisation du mot de passe GamePro ID',
      heading: 'Réinitialise ton mot de passe',
      body: 'Nous avons reçu une demande de réinitialisation du mot de passe de ton compte GamePro.',
      cta: 'Choisir un nouveau mot de passe',
      footnote:
        "Le lien est valable 30 minutes et ne peut servir qu'une fois. Si ce n'était pas toi, ignore-le : ton mot de passe actuel reste valable.",
    },
  },
  password_changed: {
    'pt-BR': {
      subject: 'Sua senha do GamePro ID foi alterada',
      heading: 'Senha alterada',
      body: 'A senha da sua conta GamePro foi alterada e todas as sessões foram encerradas.',
      footnote: 'Se não foi você, redefina a senha imediatamente e fale com o suporte.',
    },
    'pt-PT': {
      subject: 'A sua palavra-passe do GamePro ID foi alterada',
      heading: 'Palavra-passe alterada',
      body: 'A palavra-passe da sua conta GamePro foi alterada e todas as sessões foram terminadas.',
      footnote:
        'Se não foi o próprio, redefina a palavra-passe imediatamente e contacte o suporte.',
    },
    en: {
      subject: 'Your GamePro ID password was changed',
      heading: 'Password changed',
      body: 'The password for your GamePro account was changed and all sessions were signed out.',
      footnote: 'If this was not you, reset your password right away and contact support.',
    },
    es: {
      subject: 'Se cambió tu contraseña de GamePro ID',
      heading: 'Contraseña cambiada',
      body: 'La contraseña de tu cuenta GamePro se cambió y se cerraron todas las sesiones.',
      footnote: 'Si no fuiste tú, restablece la contraseña de inmediato y contacta con soporte.',
    },
    fr: {
      subject: 'Ton mot de passe GamePro ID a été modifié',
      heading: 'Mot de passe modifié',
      body: 'Le mot de passe de ton compte GamePro a été modifié et toutes les sessions ont été fermées.',
      footnote:
        "Si ce n'était pas toi, réinitialise ton mot de passe immédiatement et contacte le support.",
    },
  },
};

function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}

/**
 * E-mail transacional com a identidade GamePro/CS2, em tabelas e estilos inline (compatível com
 * Gmail/Outlook), fundo escuro, botão lima, faixa de HUD. Sem imagens externas.
 */
export function renderEmail(
  name: TemplateName,
  locale: Locale,
  vars: { name?: string; url?: string },
): { subject: string; html: string; text: string } {
  const c = COPY[name][locale];
  const body = c.body.replace('{name}', vars.name ?? '');
  const cta =
    c.cta && vars.url
      ? `<tr><td style="padding:8px 0 24px"><a href="${esc(vars.url)}" style="display:inline-block;background:#a4ee65;color:#14240f;font:700 15px/1 Arial,Helvetica,sans-serif;letter-spacing:2px;text-transform:uppercase;text-decoration:none;padding:16px 26px;border-radius:8px">${esc(c.cta)} &rarr;</a></td></tr>
<tr><td style="font:13px/1.5 Arial,Helvetica,sans-serif;color:#94a3b8;padding-bottom:16px;word-break:break-all">${esc(vars.url)}</td></tr>`
      : '';
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>${esc(c.subject)}</title></head>
<body style="margin:0;background:#0b0f14;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#121821;border:1px solid #243042;border-radius:12px">
<tr><td style="height:4px;background:#a4ee65;background-image:linear-gradient(60deg,#a4ee65,#23ad27);border-radius:12px 12px 0 0"></td></tr>
<tr><td style="padding:28px 32px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font:700 13px/1 Arial,Helvetica,sans-serif;letter-spacing:4px;color:#e8eef6;text-transform:uppercase">&#8853; GamePro <span style="color:#a4ee65">ID</span></td>
<td align="right" style="font:700 11px/1 Arial,Helvetica,sans-serif;letter-spacing:3px"><span style="color:#5aa7ff">CT</span> <span style="color:#64748b">&middot;</span> <span style="color:#e9c46a">T</span></td></tr>
<tr><td colspan="2" style="padding-top:26px;font:700 26px/1.2 Arial,Helvetica,sans-serif;color:#ffffff">${esc(c.heading)}</td></tr>
<tr><td colspan="2" style="padding:12px 0 20px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#cbd5e1">${esc(body)}</td></tr>
${cta.replace(/<tr><td/g, '<tr><td colspan="2"')}
<tr><td colspan="2" style="border-top:1px solid #243042;padding:16px 0 26px;font:13px/1.5 Arial,Helvetica,sans-serif;color:#94a3b8">${esc(c.footnote)}</td></tr>
</table></td></tr></table>
<p style="text-align:center;font:12px/1.5 Arial,Helvetica,sans-serif;color:#64748b;margin:16px 0 0">GamePro &middot; ${locale.startsWith('pt') ? 'mensagem automática de segurança' : locale === 'es' ? 'mensaje automático de seguridad' : locale === 'fr' ? 'message automatique de sécurité' : 'automated security message'}</p>
</body></html>`;
  const text = [
    c.heading,
    '',
    body,
    '',
    vars.url ? `${c.cta ?? ''}: ${vars.url}` : '',
    '',
    c.footnote,
  ]
    .filter((l, i, a) => !(l === '' && a[i - 1] === ''))
    .join('\n');
  return { subject: c.subject, html, text };
}
