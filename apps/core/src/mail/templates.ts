/**
 * E-mails transacionais do GamePro ID. Visual = template real do CS2 PRO (`./cs2pro/*`, vendorizado
 * de cs2-pro-hub @ 9eabb41), com a mesma composição de blocos de cada família de lá:
 *  - link (verificação, redefinição, link de acesso) = `renderAuthEmail` do CS2 PRO;
 *  - código (MFA por e-mail)                        = `renderSecondFactorCode` do CS2 PRO;
 *  - aviso de segurança (senha/MFA alterados)        = `renderSteamNotice` do CS2 PRO.
 * Só o texto é do GamePro ID. Nenhum e-mail leva senha, token de sessão ou dado de cartão.
 */
import type { Locale } from '../identity/users.js';
import {
  button,
  detailList,
  divider,
  fallbackLink,
  heading,
  muted,
  notice,
  paragraph,
} from './cs2pro/email.components.js';
import { renderEmailLayout } from './cs2pro/email.layout.js';
import {
  isBillingTemplate,
  renderBillingEmail,
  type BillingTemplate,
} from './billing-templates.js';

import { renderBonusEmail, type BonusTemplate } from './bonus-templates.js';
import { isLobbyTemplate, renderLobbyEmail, type LobbyTemplate } from './lobby-templates.js';

export type LinkTemplate = 'verify_email' | 'password_reset' | 'login_link' | 'account_invite';
export type CodeTemplate = 'mfa_code';
export type NoticeTemplate = 'password_changed' | 'mfa_enabled' | 'mfa_disabled';
export type TemplateName =
  LinkTemplate | CodeTemplate | NoticeTemplate | BillingTemplate | LobbyTemplate | BonusTemplate;
export type MfaPurpose = 'sign_in' | 'enable' | 'disable';

export interface EmailVars {
  name?: string;
  url?: string;
  code?: string;
  purpose?: MfaPurpose;
  minutes?: number;
  /** Data/hora já formatada no idioma do destinatário. */
  date?: string;
  /** Base pública do GamePro ID (links de segurança). */
  issuer?: string;
  /** Campos dos e-mails de cobrança (já formatados). */
  plan?: string;
  amount?: string;
  graceUntil?: string;
  reference?: string;
  /** Descadastro dos convites. Sem ele, convite não é gerado. */
  unsubscribeUrl?: string;
  /** Bônus que acabaram de abrir, já no idioma da pessoa. */
  items?: { title: string; text: string }[];
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface LinkCopy {
  subject: string;
  preheader: string;
  title: string;
  intro: string;
  cta: string;
  fallbackIntro: string;
  security: string;
  footer: string;
}

interface NoticeCopy {
  subject: string;
  preheader: string;
  title: string;
  intro: string;
  info: string;
  warn: string;
  footer: string;
  greeting: string;
  labelDate: string;
}

interface CodeCopy {
  subject: string;
  title: string;
  purpose: Record<MfaPurpose, string>;
  validity: (minutes: number) => string;
  share: string;
  notYou: (forgotUrl: string, securityUrl: string) => string;
  footer: string;
}

const FALLBACK: Record<Locale, string> = {
  'pt-BR': 'Se o botão não funcionar, copie e cole este endereço no navegador:',
  'pt-PT': 'Se o botão não funcionar, copie e cole este endereço no navegador:',
  en: "If the button doesn't work, copy and paste this address into your browser:",
  es: 'Si el botón no funciona, copia y pega esta dirección en el navegador:',
  fr: 'Si le bouton ne fonctionne pas, copiez et collez cette adresse dans votre navigateur :',
};

const LINK: Record<Locale, Record<LinkTemplate, LinkCopy>> = {
  'pt-BR': {
    account_invite: {
      subject: 'Sua conta GamePro ID está pronta',
      preheader: 'A equipe GamePro criou sua conta. Defina sua senha para entrar.',
      title: 'Sua conta GamePro ID está pronta',
      intro:
        'A equipe GamePro criou uma conta GamePro ID para este e-mail. Defina sua senha para entrar no CS2 INSIGHTS, na GamePro Academy e na Community.',
      cta: 'Definir minha senha',
      fallbackIntro: FALLBACK['pt-BR'],
      security:
        'O link vale por 72 horas e só pode ser usado uma vez. Ninguém da GamePro vai pedir sua senha.',
      footer:
        'Se você não esperava este e-mail, ignore-o: sem definir a senha, ninguém entra na conta.',
    },
    verify_email: {
      subject: 'Confirme seu e-mail — GamePro ID',
      preheader: 'Falta um clique para confirmar sua conta GamePro.',
      title: 'Confirme seu e-mail',
      intro:
        'Você criou uma conta GamePro ID. Confirme seu e-mail para proteger sua conta e usar todos os apps GamePro.',
      cta: 'Confirmar e-mail',
      fallbackIntro: FALLBACK['pt-BR'],
      security: 'O link vale por 24 horas e só pode ser usado uma vez.',
      footer:
        'Você recebeu este e-mail porque alguém usou este endereço para criar uma conta GamePro ID. Se não foi você, ignore esta mensagem.',
    },
    password_reset: {
      subject: 'Redefinir sua senha — GamePro ID',
      preheader: 'Crie uma nova senha para sua conta GamePro.',
      title: 'Redefinir sua senha',
      intro: 'Recebemos um pedido para redefinir a senha da sua conta GamePro ID.',
      cta: 'Criar nova senha',
      fallbackIntro: FALLBACK['pt-BR'],
      security:
        'O link vale por 30 minutos e só pode ser usado uma vez. Sua senha atual continua válida até você criar a nova.',
      footer:
        'Se você não pediu isso, ignore esta mensagem: nada será alterado sem você concluir o processo.',
    },
    login_link: {
      subject: 'Seu link de acesso — GamePro ID',
      preheader: 'Entre na sua conta sem digitar senha.',
      title: 'Seu link de acesso',
      intro:
        'Use o botão abaixo para entrar na sua conta GamePro. Abra o link no mesmo navegador em que você pediu o acesso.',
      cta: 'Entrar na conta',
      fallbackIntro: FALLBACK['pt-BR'],
      security: 'O link vale por 15 minutos e só pode ser usado uma vez. Nunca o compartilhe.',
      footer:
        'Você recebeu este e-mail porque um acesso foi solicitado para esta conta. Se não foi você, ignore esta mensagem e sua conta continua segura.',
    },
  },
  'pt-PT': {
    account_invite: {
      subject: 'A sua conta GamePro ID está pronta',
      preheader: 'A equipa GamePro criou a sua conta. Defina a sua palavra-passe para entrar.',
      title: 'A sua conta GamePro ID está pronta',
      intro:
        'A equipa GamePro criou uma conta GamePro ID para este e-mail. Defina a sua palavra-passe para entrar no CS2 INSIGHTS, na GamePro Academy e na Community.',
      cta: 'Definir a minha palavra-passe',
      fallbackIntro: FALLBACK['pt-PT'],
      security:
        'A ligação é válida durante 72 horas e só pode ser usada uma vez. Ninguém da GamePro lhe vai pedir a palavra-passe.',
      footer:
        'Se não esperava este e-mail, ignore-o: sem definir a palavra-passe, ninguém entra na conta.',
    },
    verify_email: {
      subject: 'Confirme o seu e-mail — GamePro ID',
      preheader: 'Falta um clique para confirmar a sua conta GamePro.',
      title: 'Confirme o seu e-mail',
      intro:
        'Criou uma conta GamePro ID. Confirme o seu e-mail para proteger a sua conta e usar todas as aplicações GamePro.',
      cta: 'Confirmar e-mail',
      fallbackIntro: FALLBACK['pt-PT'],
      security: 'A ligação é válida durante 24 horas e só pode ser usada uma vez.',
      footer:
        'Recebeu este e-mail porque alguém usou este endereço para criar uma conta GamePro ID. Se não foi o próprio, ignore esta mensagem.',
    },
    password_reset: {
      subject: 'Redefinir a sua palavra-passe — GamePro ID',
      preheader: 'Crie uma nova palavra-passe para a sua conta GamePro.',
      title: 'Redefinir a sua palavra-passe',
      intro: 'Recebemos um pedido para redefinir a palavra-passe da sua conta GamePro ID.',
      cta: 'Criar nova palavra-passe',
      fallbackIntro: FALLBACK['pt-PT'],
      security:
        'A ligação é válida durante 30 minutos e só pode ser usada uma vez. A sua palavra-passe atual continua válida até criar a nova.',
      footer:
        'Se não fez este pedido, ignore esta mensagem: nada será alterado sem concluir o processo.',
    },
    login_link: {
      subject: 'A sua ligação de acesso — GamePro ID',
      preheader: 'Inicie sessão sem escrever a palavra-passe.',
      title: 'A sua ligação de acesso',
      intro:
        'Use o botão abaixo para iniciar sessão na sua conta GamePro. Abra a ligação no mesmo navegador em que pediu o acesso.',
      cta: 'Iniciar sessão',
      fallbackIntro: FALLBACK['pt-PT'],
      security:
        'A ligação é válida durante 15 minutos e só pode ser usada uma vez. Nunca a partilhe.',
      footer:
        'Recebeu este e-mail porque foi pedido um acesso a esta conta. Se não foi o próprio, ignore esta mensagem e a sua conta continua segura.',
    },
  },
  en: {
    account_invite: {
      subject: 'Your GamePro ID account is ready',
      preheader: 'The GamePro team created your account. Set your password to sign in.',
      title: 'Your GamePro ID account is ready',
      intro:
        'The GamePro team created a GamePro ID account for this email. Set your password to sign in to CS2 INSIGHTS, GamePro Academy and the Community.',
      cta: 'Set my password',
      fallbackIntro: FALLBACK.en,
      security:
        'The link is valid for 72 hours and can be used only once. Nobody from GamePro will ever ask for your password.',
      footer:
        "If you weren't expecting this email, ignore it: without setting a password, nobody can sign in.",
    },
    verify_email: {
      subject: 'Confirm your email — GamePro ID',
      preheader: 'One click left to confirm your GamePro account.',
      title: 'Confirm your email',
      intro:
        'You created a GamePro ID account. Confirm your email to protect your account and use every GamePro app.',
      cta: 'Confirm email',
      fallbackIntro: FALLBACK.en,
      security: 'The link is valid for 24 hours and can be used only once.',
      footer:
        'You received this email because someone used this address to create a GamePro ID account. If it wasn’t you, ignore this message.',
    },
    password_reset: {
      subject: 'Reset your password — GamePro ID',
      preheader: 'Create a new password for your GamePro account.',
      title: 'Reset your password',
      intro: 'We received a request to reset the password for your GamePro ID account.',
      cta: 'Create new password',
      fallbackIntro: FALLBACK.en,
      security:
        'The link is valid for 30 minutes and can be used only once. Your current password keeps working until you create the new one.',
      footer:
        'If you didn’t ask for this, ignore this message: nothing changes unless you finish the process.',
    },
    login_link: {
      subject: 'Your sign-in link — GamePro ID',
      preheader: 'Sign in without typing a password.',
      title: 'Your sign-in link',
      intro:
        'Use the button below to sign in to your GamePro account. Open the link in the same browser where you asked for it.',
      cta: 'Sign in',
      fallbackIntro: FALLBACK.en,
      security: 'The link is valid for 15 minutes and can be used only once. Never share it.',
      footer:
        'You received this email because sign-in was requested for this account. If it wasn’t you, ignore this message and your account stays safe.',
    },
  },
  es: {
    account_invite: {
      subject: 'Tu cuenta GamePro ID está lista',
      preheader: 'El equipo GamePro creó tu cuenta. Define tu contraseña para entrar.',
      title: 'Tu cuenta GamePro ID está lista',
      intro:
        'El equipo GamePro creó una cuenta GamePro ID para este correo. Define tu contraseña para entrar en CS2 INSIGHTS, GamePro Academy y la Community.',
      cta: 'Definir mi contraseña',
      fallbackIntro: FALLBACK.es,
      security:
        'El enlace es válido durante 72 horas y solo puede usarse una vez. Nadie de GamePro te pedirá tu contraseña.',
      footer:
        'Si no esperabas este correo, ignóralo: sin definir la contraseña, nadie entra en la cuenta.',
    },
    verify_email: {
      subject: 'Confirma tu correo — GamePro ID',
      preheader: 'Falta un clic para confirmar tu cuenta GamePro.',
      title: 'Confirma tu correo',
      intro:
        'Creaste una cuenta GamePro ID. Confirma tu correo para proteger tu cuenta y usar todas las apps GamePro.',
      cta: 'Confirmar correo',
      fallbackIntro: FALLBACK.es,
      security: 'El enlace es válido durante 24 horas y solo se puede usar una vez.',
      footer:
        'Recibiste este correo porque alguien usó esta dirección para crear una cuenta GamePro ID. Si no fuiste tú, ignora este mensaje.',
    },
    password_reset: {
      subject: 'Restablecer tu contraseña — GamePro ID',
      preheader: 'Crea una nueva contraseña para tu cuenta GamePro.',
      title: 'Restablecer tu contraseña',
      intro: 'Recibimos una solicitud para restablecer la contraseña de tu cuenta GamePro ID.',
      cta: 'Crear nueva contraseña',
      fallbackIntro: FALLBACK.es,
      security:
        'El enlace es válido durante 30 minutos y solo se puede usar una vez. Tu contraseña actual sigue siendo válida hasta que crees la nueva.',
      footer: 'Si no lo pediste, ignora este mensaje: nada cambiará si no completas el proceso.',
    },
    login_link: {
      subject: 'Tu enlace de acceso — GamePro ID',
      preheader: 'Inicia sesión sin escribir la contraseña.',
      title: 'Tu enlace de acceso',
      intro:
        'Usa el botón de abajo para iniciar sesión en tu cuenta GamePro. Abre el enlace en el mismo navegador en el que lo pediste.',
      cta: 'Iniciar sesión',
      fallbackIntro: FALLBACK.es,
      security:
        'El enlace es válido durante 15 minutos y solo se puede usar una vez. Nunca lo compartas.',
      footer:
        'Recibiste este correo porque se solicitó un acceso para esta cuenta. Si no fuiste tú, ignora este mensaje y tu cuenta sigue segura.',
    },
  },
  fr: {
    account_invite: {
      subject: 'Votre compte GamePro ID est prêt',
      preheader:
        'L’équipe GamePro a créé votre compte. Définissez votre mot de passe pour vous connecter.',
      title: 'Votre compte GamePro ID est prêt',
      intro:
        'L’équipe GamePro a créé un compte GamePro ID pour cette adresse. Définissez votre mot de passe pour accéder à CS2 INSIGHTS, GamePro Academy et la Community.',
      cta: 'Définir mon mot de passe',
      fallbackIntro: FALLBACK.fr,
      security:
        'Le lien est valable 72 heures et ne peut être utilisé qu’une fois. Personne chez GamePro ne vous demandera votre mot de passe.',
      footer:
        'Si vous n’attendiez pas cet e-mail, ignorez-le : sans mot de passe défini, personne ne peut se connecter.',
    },
    verify_email: {
      subject: 'Confirmez votre e-mail — GamePro ID',
      preheader: 'Plus qu’un clic pour confirmer votre compte GamePro.',
      title: 'Confirmez votre e-mail',
      intro:
        'Vous avez créé un compte GamePro ID. Confirmez votre e-mail pour protéger votre compte et utiliser toutes les apps GamePro.',
      cta: 'Confirmer l’e-mail',
      fallbackIntro: FALLBACK.fr,
      security: 'Le lien est valable 24 heures et ne peut être utilisé qu’une seule fois.',
      footer:
        'Vous recevez cet e-mail parce que quelqu’un a utilisé cette adresse pour créer un compte GamePro ID. Si ce n’était pas vous, ignorez ce message.',
    },
    password_reset: {
      subject: 'Réinitialiser votre mot de passe — GamePro ID',
      preheader: 'Créez un nouveau mot de passe pour votre compte GamePro.',
      title: 'Réinitialiser votre mot de passe',
      intro:
        'Nous avons reçu une demande de réinitialisation du mot de passe de votre compte GamePro ID.',
      cta: 'Créer un nouveau mot de passe',
      fallbackIntro: FALLBACK.fr,
      security:
        'Le lien est valable 30 minutes et ne peut être utilisé qu’une seule fois. Votre mot de passe actuel reste valable jusqu’à la création du nouveau.',
      footer:
        'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : rien ne changera sans que vous terminiez le processus.',
    },
    login_link: {
      subject: 'Votre lien de connexion — GamePro ID',
      preheader: 'Connectez-vous sans saisir de mot de passe.',
      title: 'Votre lien de connexion',
      intro:
        'Utilisez le bouton ci-dessous pour vous connecter à votre compte GamePro. Ouvrez le lien dans le navigateur où vous l’avez demandé.',
      cta: 'Se connecter',
      fallbackIntro: FALLBACK.fr,
      security:
        'Le lien est valable 15 minutes et ne peut être utilisé qu’une seule fois. Ne le partagez jamais.',
      footer:
        'Vous recevez cet e-mail parce qu’une connexion a été demandée pour ce compte. Si ce n’était pas vous, ignorez ce message : votre compte reste protégé.',
    },
  },
};

const CODE: Record<Locale, CodeCopy> = {
  'pt-BR': {
    subject: 'Seu código de verificação GamePro ID',
    title: 'Código de verificação',
    purpose: {
      sign_in: 'Use este código para concluir o login na sua conta GamePro ID.',
      enable: 'Use este código para ativar a verificação em duas etapas da sua conta GamePro ID.',
      disable:
        'Use este código para desativar a verificação em duas etapas da sua conta GamePro ID.',
    },
    validity: (m) => `Ele vale por ${m} minutos e só pode ser usado uma vez.`,
    share:
      'Não compartilhe este código com ninguém. A GamePro nunca pede este código por mensagem, chat ou telefone.',
    notYou: (f, s) =>
      `Não foi você? Alguém pode ter a sua senha: troque-a agora em ${f} e encerre as outras sessões em ${s}.`,
    footer: 'Você recebe este e-mail porque ele é sobre a segurança da sua conta.',
  },
  'pt-PT': {
    subject: 'O seu código de verificação GamePro ID',
    title: 'Código de verificação',
    purpose: {
      sign_in: 'Use este código para concluir o início de sessão na sua conta GamePro ID.',
      enable: 'Use este código para ativar a verificação em dois passos da sua conta GamePro ID.',
      disable:
        'Use este código para desativar a verificação em dois passos da sua conta GamePro ID.',
    },
    validity: (m) => `É válido durante ${m} minutos e só pode ser usado uma vez.`,
    share:
      'Não partilhe este código com ninguém. A GamePro nunca pede este código por mensagem, chat ou telefone.',
    notYou: (f, s) =>
      `Não foi você? Alguém pode ter a sua palavra-passe: altere-a agora em ${f} e termine as outras sessões em ${s}.`,
    footer: 'Recebe este e-mail porque diz respeito à segurança da sua conta.',
  },
  en: {
    subject: 'Your GamePro ID verification code',
    title: 'Verification code',
    purpose: {
      sign_in: 'Use this code to finish signing in to your GamePro ID account.',
      enable: 'Use this code to turn on two-step verification for your GamePro ID account.',
      disable: 'Use this code to turn off two-step verification for your GamePro ID account.',
    },
    validity: (m) => `It is valid for ${m} minutes and can be used only once.`,
    share:
      'Do not share this code with anyone. GamePro never asks for this code by message, chat or phone.',
    notYou: (f, s) =>
      `Wasn't you? Someone may have your password: change it now at ${f} and end the other sessions at ${s}.`,
    footer: "You receive this email because it concerns your account's security.",
  },
  es: {
    subject: 'Tu código de verificación de GamePro ID',
    title: 'Código de verificación',
    purpose: {
      sign_in: 'Usa este código para terminar de iniciar sesión en tu cuenta de GamePro ID.',
      enable:
        'Usa este código para activar la verificación en dos pasos de tu cuenta de GamePro ID.',
      disable:
        'Usa este código para desactivar la verificación en dos pasos de tu cuenta de GamePro ID.',
    },
    validity: (m) => `Es válido durante ${m} minutos y solo se puede usar una vez.`,
    share:
      'No compartas este código con nadie. GamePro nunca pide este código por mensaje, chat o teléfono.',
    notYou: (f, s) =>
      `¿No fuiste tú? Alguien podría tener tu contraseña: cámbiala ahora en ${f} y cierra las demás sesiones en ${s}.`,
    footer: 'Recibes este correo porque trata de la seguridad de tu cuenta.',
  },
  fr: {
    subject: 'Votre code de vérification GamePro ID',
    title: 'Code de vérification',
    purpose: {
      sign_in: 'Utilisez ce code pour terminer la connexion à votre compte GamePro ID.',
      enable:
        'Utilisez ce code pour activer la vérification en deux étapes de votre compte GamePro ID.',
      disable:
        'Utilisez ce code pour désactiver la vérification en deux étapes de votre compte GamePro ID.',
    },
    validity: (m) => `Il est valable ${m} minutes et ne peut être utilisé qu'une seule fois.`,
    share:
      'Ne communiquez ce code à personne. GamePro ne demande jamais ce code par message, chat ou téléphone.',
    notYou: (f, s) =>
      `Ce n'était pas vous ? Quelqu'un connaît peut-être votre mot de passe : changez-le sur ${f} et fermez les autres sessions sur ${s}.`,
    footer: 'Vous recevez cet e-mail car il concerne la sécurité de votre compte.',
  },
};

const NOTICE_COMMON: Record<Locale, { greeting: string; labelDate: string; warn: string }> = {
  'pt-BR': {
    greeting: 'Olá',
    labelDate: 'Data',
    warn: 'Se não foi você, redefina sua senha imediatamente e encerre as outras sessões.',
  },
  'pt-PT': {
    greeting: 'Olá',
    labelDate: 'Data',
    warn: 'Se não foi o próprio, redefina a palavra-passe imediatamente e termine as outras sessões.',
  },
  en: {
    greeting: 'Hi',
    labelDate: 'Date',
    warn: 'If this wasn’t you, reset your password right away and end your other sessions.',
  },
  es: {
    greeting: 'Hola',
    labelDate: 'Fecha',
    warn: 'Si no fuiste tú, restablece tu contraseña de inmediato y cierra las demás sesiones.',
  },
  fr: {
    greeting: 'Bonjour',
    labelDate: 'Date',
    warn: 'Si ce n’était pas vous, réinitialisez votre mot de passe immédiatement et fermez vos autres sessions.',
  },
};

const NOTICE: Record<
  Locale,
  Record<NoticeTemplate, Omit<NoticeCopy, 'greeting' | 'labelDate' | 'warn'>>
> = {
  'pt-BR': {
    password_changed: {
      subject: 'Sua senha foi alterada — GamePro ID',
      preheader: 'Aviso de segurança da sua conta.',
      title: 'Sua senha foi alterada',
      intro: 'A senha da sua conta GamePro ID foi alterada.',
      info: 'Por segurança, todas as sessões e apps conectados foram desconectados. Entre de novo com a nova senha.',
      footer:
        'Você recebe este aviso de segurança porque a senha da sua conta GamePro ID foi alterada.',
    },
    mfa_enabled: {
      subject: 'Verificação em duas etapas ativada — GamePro ID',
      preheader: 'Aviso de segurança da sua conta.',
      title: 'Verificação em duas etapas ativada',
      intro: 'A verificação em duas etapas por e-mail foi ativada na sua conta GamePro ID.',
      info: 'A partir de agora, depois da senha, pediremos um código enviado para este e-mail.',
      footer:
        'Você recebe este aviso de segurança porque uma configuração de segurança da sua conta mudou.',
    },
    mfa_disabled: {
      subject: 'Verificação em duas etapas desativada — GamePro ID',
      preheader: 'Aviso de segurança da sua conta.',
      title: 'Verificação em duas etapas desativada',
      intro: 'A verificação em duas etapas por e-mail foi desativada na sua conta GamePro ID.',
      info: 'Sua conta volta a pedir apenas a senha para entrar. Recomendamos manter a verificação ativada.',
      footer:
        'Você recebe este aviso de segurança porque uma configuração de segurança da sua conta mudou.',
    },
  },
  'pt-PT': {
    password_changed: {
      subject: 'A sua palavra-passe foi alterada — GamePro ID',
      preheader: 'Aviso de segurança da sua conta.',
      title: 'A sua palavra-passe foi alterada',
      intro: 'A palavra-passe da sua conta GamePro ID foi alterada.',
      info: 'Por segurança, todas as sessões e aplicações ligadas foram desligadas. Inicie sessão novamente com a nova palavra-passe.',
      footer:
        'Recebe este aviso de segurança porque a palavra-passe da sua conta GamePro ID foi alterada.',
    },
    mfa_enabled: {
      subject: 'Verificação em dois passos ativada — GamePro ID',
      preheader: 'Aviso de segurança da sua conta.',
      title: 'Verificação em dois passos ativada',
      intro: 'A verificação em dois passos por e-mail foi ativada na sua conta GamePro ID.',
      info: 'A partir de agora, depois da palavra-passe, pediremos um código enviado para este e-mail.',
      footer:
        'Recebe este aviso de segurança porque uma definição de segurança da sua conta mudou.',
    },
    mfa_disabled: {
      subject: 'Verificação em dois passos desativada — GamePro ID',
      preheader: 'Aviso de segurança da sua conta.',
      title: 'Verificação em dois passos desativada',
      intro: 'A verificação em dois passos por e-mail foi desativada na sua conta GamePro ID.',
      info: 'A sua conta volta a pedir apenas a palavra-passe. Recomendamos manter a verificação ativada.',
      footer:
        'Recebe este aviso de segurança porque uma definição de segurança da sua conta mudou.',
    },
  },
  en: {
    password_changed: {
      subject: 'Your password was changed — GamePro ID',
      preheader: 'Security notice for your account.',
      title: 'Your password was changed',
      intro: 'The password for your GamePro ID account was changed.',
      info: 'For your safety, every session and connected app was signed out. Sign in again with the new password.',
      footer: 'You receive this security notice because your GamePro ID password was changed.',
    },
    mfa_enabled: {
      subject: 'Two-step verification turned on — GamePro ID',
      preheader: 'Security notice for your account.',
      title: 'Two-step verification turned on',
      intro: 'Email two-step verification was turned on for your GamePro ID account.',
      info: 'From now on, after your password we will ask for a code sent to this email.',
      footer:
        'You receive this security notice because a security setting on your account changed.',
    },
    mfa_disabled: {
      subject: 'Two-step verification turned off — GamePro ID',
      preheader: 'Security notice for your account.',
      title: 'Two-step verification turned off',
      intro: 'Email two-step verification was turned off for your GamePro ID account.',
      info: 'Your account only asks for the password again. We recommend keeping verification on.',
      footer:
        'You receive this security notice because a security setting on your account changed.',
    },
  },
  es: {
    password_changed: {
      subject: 'Tu contraseña fue cambiada — GamePro ID',
      preheader: 'Aviso de seguridad de tu cuenta.',
      title: 'Tu contraseña fue cambiada',
      intro: 'La contraseña de tu cuenta GamePro ID fue cambiada.',
      info: 'Por seguridad, se cerraron todas las sesiones y apps conectadas. Inicia sesión de nuevo con la nueva contraseña.',
      footer:
        'Recibes este aviso de seguridad porque la contraseña de tu cuenta GamePro ID fue cambiada.',
    },
    mfa_enabled: {
      subject: 'Verificación en dos pasos activada — GamePro ID',
      preheader: 'Aviso de seguridad de tu cuenta.',
      title: 'Verificación en dos pasos activada',
      intro: 'Se activó la verificación en dos pasos por correo en tu cuenta GamePro ID.',
      info: 'A partir de ahora, después de la contraseña, pediremos un código enviado a este correo.',
      footer:
        'Recibes este aviso de seguridad porque cambió una configuración de seguridad de tu cuenta.',
    },
    mfa_disabled: {
      subject: 'Verificación en dos pasos desactivada — GamePro ID',
      preheader: 'Aviso de seguridad de tu cuenta.',
      title: 'Verificación en dos pasos desactivada',
      intro: 'Se desactivó la verificación en dos pasos por correo en tu cuenta GamePro ID.',
      info: 'Tu cuenta vuelve a pedir solo la contraseña. Recomendamos mantener la verificación activada.',
      footer:
        'Recibes este aviso de seguridad porque cambió una configuración de seguridad de tu cuenta.',
    },
  },
  fr: {
    password_changed: {
      subject: 'Votre mot de passe a été modifié — GamePro ID',
      preheader: 'Avis de sécurité de votre compte.',
      title: 'Votre mot de passe a été modifié',
      intro: 'Le mot de passe de votre compte GamePro ID a été modifié.',
      info: 'Par sécurité, toutes les sessions et apps connectées ont été déconnectées. Reconnectez-vous avec le nouveau mot de passe.',
      footer:
        'Vous recevez cet avis de sécurité parce que le mot de passe de votre compte GamePro ID a été modifié.',
    },
    mfa_enabled: {
      subject: 'Vérification en deux étapes activée — GamePro ID',
      preheader: 'Avis de sécurité de votre compte.',
      title: 'Vérification en deux étapes activée',
      intro: 'La vérification en deux étapes par e-mail a été activée sur votre compte GamePro ID.',
      info: 'Désormais, après le mot de passe, nous demanderons un code envoyé à cette adresse.',
      footer:
        'Vous recevez cet avis de sécurité parce qu’un paramètre de sécurité de votre compte a changé.',
    },
    mfa_disabled: {
      subject: 'Vérification en deux étapes désactivée — GamePro ID',
      preheader: 'Avis de sécurité de votre compte.',
      title: 'Vérification en deux étapes désactivée',
      intro:
        'La vérification en deux étapes par e-mail a été désactivée sur votre compte GamePro ID.',
      info: 'Votre compte ne demande à nouveau que le mot de passe. Nous recommandons de garder la vérification activée.',
      footer:
        'Vous recevez cet avis de sécurité parce qu’un paramètre de sécurité de votre compte a changé.',
    },
  },
};

function textOf(lines: (string | null | undefined)[]): string {
  return lines.filter((l): l is string => Boolean(l)).join('\n\n');
}

function renderLink(id: LinkTemplate, locale: Locale, vars: EmailVars): RenderedEmail {
  const copy = LINK[locale][id];
  const url = vars.url ?? '';
  const body = [
    heading(copy.title),
    paragraph(copy.intro),
    `${button(copy.cta, url)}${fallbackLink(copy.fallbackIntro, url)}`,
    notice(copy.security, 'warning'),
    divider(),
    muted(copy.footer),
  ].join('\n');
  return {
    subject: copy.subject,
    html: renderEmailLayout({
      subject: copy.subject,
      preheader: copy.preheader,
      body,
      footerNote: copy.footer,
      lang: locale,
    }),
    text: textOf([copy.title, copy.intro, url, copy.security, copy.footer]),
  };
}

function renderCode(locale: Locale, vars: EmailVars): RenderedEmail {
  const code = vars.code ?? '';
  if (!/^\d{6}$/.test(code)) throw new Error('INVALID_CODE_FORMAT');
  const c = CODE[locale];
  const purpose = vars.purpose ?? 'sign_in';
  const minutes = vars.minutes ?? 10;
  const issuer = vars.issuer ?? '';
  const notYou = c.notYou(`${issuer}/account/password/forgot`, `${issuer}/account/security`);
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  // Idêntico ao bloco de código de secondFactorCode.templates.ts do CS2 PRO.
  const codeBlock = `<p style="margin:16px 0;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:6px">${spaced}</p>`;
  const body = [
    heading(c.title),
    paragraph(c.purpose[purpose]),
    codeBlock,
    paragraph(c.validity(minutes)),
    notice(c.share, 'warning'),
    paragraph(notYou),
    divider(),
    muted(c.footer),
  ].join('\n');
  return {
    subject: c.subject,
    // O preheader nunca contém o código (aparece em prévias e notificações).
    html: renderEmailLayout({
      subject: c.subject,
      preheader: c.purpose[purpose],
      body,
      footerNote: c.footer,
      lang: locale,
    }),
    text: textOf([
      c.title,
      c.purpose[purpose],
      spaced,
      c.validity(minutes),
      c.share,
      notYou,
      c.footer,
    ]),
  };
}

function renderNotice(id: NoticeTemplate, locale: Locale, vars: EmailVars): RenderedEmail {
  const copy = { ...NOTICE[locale][id], ...NOTICE_COMMON[locale] };
  const rows = vars.date ? [{ label: copy.labelDate, value: vars.date }] : [];
  const intro = vars.name ? `${copy.greeting}, ${vars.name}. ${copy.intro}` : copy.intro;
  const body = [
    heading(copy.title),
    paragraph(intro),
    detailList(rows),
    notice(copy.info, 'info'),
    notice(copy.warn, 'danger'),
    divider(),
    muted(copy.footer),
  ].join('\n');
  return {
    subject: copy.subject,
    html: renderEmailLayout({
      subject: copy.subject,
      preheader: copy.preheader,
      body,
      footerNote: copy.footer,
      lang: locale,
    }),
    text: textOf([
      copy.title,
      intro,
      rows.map((r) => `${r.label}: ${r.value}`).join('\n'),
      copy.info,
      copy.warn,
      copy.footer,
    ]),
  };
}

export function renderEmail(name: TemplateName, locale: Locale, vars: EmailVars): RenderedEmail {
  if (name === 'bonus_open') return renderBonusEmail(locale, vars);
  if (isLobbyTemplate(name)) return renderLobbyEmail(name, locale, vars);
  if (isBillingTemplate(name)) return renderBillingEmail(name, locale, vars);
  if (name === 'mfa_code') return renderCode(locale, vars);
  if (name === 'password_changed' || name === 'mfa_enabled' || name === 'mfa_disabled') {
    return renderNotice(name, locale, vars);
  }
  return renderLink(name, locale, vars);
}

export function formatDate(date: Date, locale: Locale): string {
  return (
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(date) + ' UTC'
  );
}
