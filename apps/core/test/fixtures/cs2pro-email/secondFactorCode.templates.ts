/**
 * Advanced Defense §1.2 — the e-mail that carries a two-step verification code (5 languages).
 * States the code, its validity, its purpose, not to share it and what to do if the person did
 * not ask for it. No link that signs in, no IP, no other private data.
 */
import { divider, heading, muted, notice, paragraph } from "./email.components.js";
import { renderEmailLayout } from "./email.layout.js";
import type { EmailLocale } from "./email.locale.js";

export type SecondFactorPurpose = "sign_in" | "enable" | "disable";

type Copy = {
  subject: string;
  title: string;
  purpose: Record<SecondFactorPurpose, string>;
  validity: (minutes: number) => string;
  share: string;
  notYou: string;
  footer: string;
};

const C: Record<EmailLocale, Copy> = {
  "pt-BR": {
    subject: "Seu código de verificação GamePro",
    title: "Código de verificação",
    purpose: {
      sign_in: "Use este código para concluir o login na sua conta GamePro.",
      enable: "Use este código para ativar a verificação em duas etapas da sua conta GamePro.",
      disable: "Use este código para desativar a verificação em duas etapas da sua conta GamePro.",
    },
    validity: (m) => `Ele vale por ${m} minutos e só pode ser usado uma vez.`,
    share:
      "Não compartilhe este código com ninguém. A GamePro nunca pede este código por mensagem, chat ou telefone.",
    notYou:
      "Não foi você? Alguém pode ter a sua senha: troque-a agora em https://gamepro.network/login (“Esqueci minha senha”) e encerre as outras sessões em https://gamepro.network/settings/security.",
    footer: "Você recebe este e-mail porque ele é sobre a segurança da sua conta.",
  },
  "pt-PT": {
    subject: "O seu código de verificação GamePro",
    title: "Código de verificação",
    purpose: {
      sign_in: "Use este código para concluir o início de sessão na sua conta GamePro.",
      enable: "Use este código para ativar a verificação em dois passos da sua conta GamePro.",
      disable: "Use este código para desativar a verificação em dois passos da sua conta GamePro.",
    },
    validity: (m) => `É válido durante ${m} minutos e só pode ser usado uma vez.`,
    share:
      "Não partilhe este código com ninguém. A GamePro nunca pede este código por mensagem, chat ou telefone.",
    notYou:
      "Não foi você? Alguém pode ter a sua palavra-passe: altere-a agora em https://gamepro.network/login (“Esqueci-me da palavra-passe”) e termine as outras sessões em https://gamepro.network/settings/security.",
    footer: "Recebe este e-mail porque diz respeito à segurança da sua conta.",
  },
  en: {
    subject: "Your GamePro verification code",
    title: "Verification code",
    purpose: {
      sign_in: "Use this code to finish signing in to your GamePro account.",
      enable: "Use this code to turn on two-step verification for your GamePro account.",
      disable: "Use this code to turn off two-step verification for your GamePro account.",
    },
    validity: (m) => `It is valid for ${m} minutes and can be used only once.`,
    share:
      "Do not share this code with anyone. GamePro never asks for this code by message, chat or phone.",
    notYou:
      "Wasn't you? Someone may have your password: change it now at https://gamepro.network/login (“Forgot password”) and end the other sessions at https://gamepro.network/settings/security.",
    footer: "You receive this email because it concerns your account's security.",
  },
  es: {
    subject: "Tu código de verificación de GamePro",
    title: "Código de verificación",
    purpose: {
      sign_in: "Usa este código para terminar de iniciar sesión en tu cuenta de GamePro.",
      enable: "Usa este código para activar la verificación en dos pasos de tu cuenta de GamePro.",
      disable:
        "Usa este código para desactivar la verificación en dos pasos de tu cuenta de GamePro.",
    },
    validity: (m) => `Es válido durante ${m} minutos y solo se puede usar una vez.`,
    share:
      "No compartas este código con nadie. GamePro nunca pide este código por mensaje, chat o teléfono.",
    notYou:
      "¿No fuiste tú? Alguien podría tener tu contraseña: cámbiala ahora en https://gamepro.network/login («Olvidé mi contraseña») y cierra las demás sesiones en https://gamepro.network/settings/security.",
    footer: "Recibes este correo porque trata de la seguridad de tu cuenta.",
  },
  fr: {
    subject: "Votre code de vérification GamePro",
    title: "Code de vérification",
    purpose: {
      sign_in: "Utilisez ce code pour terminer la connexion à votre compte GamePro.",
      enable:
        "Utilisez ce code pour activer la vérification en deux étapes de votre compte GamePro.",
      disable:
        "Utilisez ce code pour désactiver la vérification en deux étapes de votre compte GamePro.",
    },
    validity: (m) => `Il est valable ${m} minutes et ne peut être utilisé qu'une seule fois.`,
    share:
      "Ne communiquez ce code à personne. GamePro ne demande jamais ce code par message, chat ou téléphone.",
    notYou:
      "Ce n'était pas vous ? Quelqu'un connaît peut-être votre mot de passe : changez-le sur https://gamepro.network/login (« Mot de passe oublié ») et fermez les autres sessions sur https://gamepro.network/settings/security.",
    footer: "Vous recevez cet e-mail car il concerne la sécurité de votre compte.",
  },
};

export function renderSecondFactorCode(input: {
  code: string;
  purpose: SecondFactorPurpose;
  locale: EmailLocale;
  minutes: number;
}): { subject: string; html: string; text: string } {
  if (!/^\d{6}$/.test(input.code)) throw new Error("INVALID_CODE_FORMAT");
  const c = C[input.locale];
  const spaced = `${input.code.slice(0, 3)} ${input.code.slice(3)}`;
  const codeBlock = `<p style="margin:16px 0;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:6px">${spaced}</p>`;
  const body = [
    heading(c.title),
    paragraph(c.purpose[input.purpose]),
    codeBlock,
    paragraph(c.validity(input.minutes)),
    notice(c.share, "warning"),
    paragraph(c.notYou),
    divider(),
    muted(c.footer),
  ].join("\n");
  return {
    subject: c.subject,
    // The preheader never contains the code (it shows in inbox previews / notifications).
    html: renderEmailLayout({
      subject: c.subject,
      preheader: c.purpose[input.purpose],
      body,
      footerNote: c.footer,
      lang: input.locale,
    }),
    text: [
      c.title,
      c.purpose[input.purpose],
      spaced,
      c.validity(input.minutes),
      c.share,
      c.notYou,
      c.footer,
    ].join("\n\n"),
  };
}
