import type { Locale } from '../identity/users.js';
import { LOCALES } from '../identity/users.js';

const pt_BR = {
  signInTitle: 'Entrar no GamePro ID',
  signInLead: 'Use sua conta GamePro para acessar {app}.',
  registerTitle: 'Criar conta GamePro',
  email: 'E-mail',
  password: 'Senha',
  passwordHint: 'Mínimo de 10 caracteres.',
  displayName: 'Nome de exibição',
  language: 'Idioma',
  signIn: 'Entrar',
  createAccount: 'Criar conta',
  noAccount: 'Ainda não tem conta?',
  haveAccount: 'Já tem conta?',
  cancel: 'Cancelar',
  invalidCredentials: 'E-mail ou senha incorretos.',
  accountUnavailable: 'Esta conta não pode entrar no momento. Fale com o suporte.',
  registrationFailed:
    'Não foi possível criar a conta com esses dados. Se você já tem conta, entre.',
  invalidForm: 'Revise os campos destacados e tente novamente.',
  tooManyAttempts: 'Muitas tentativas. Aguarde um minuto e tente novamente.',
  sessionExpired: 'Esta tela de login expirou. Volte ao aplicativo e tente novamente.',
  heroEyebrow: 'Ecossistema GamePro · CS2',
  heroTitle: 'Uma conta. Todo o seu jogo.',
  heroTitleAccent: 'Entre no servidor.',
  heroLead: 'O GamePro ID conecta CS2 PRO, GamePro Academy e Community com um único login seguro.',
  featSsoTitle: 'Login único',
  featSso: 'Entre uma vez e jogue em todos os apps GamePro.',
  featSecTitle: 'Anti-cheat de conta',
  featSec: 'PKCE, sessões revogáveis e proteção contra força bruta.',
  featRankTitle: 'Seu progresso',
  featRank: 'Planos e acessos ligados à sua identidade GamePro.',
  secureNote: 'Conexão protegida · seus dados ficam no GamePro ID',
  ecosystem: 'Apps do ecossistema',
  statusOnline: 'Servidores online',
  footerRights: 'GamePro — identidade do ecossistema',
  errorTitle: 'Algo saiu do mapa',
  backToApp: 'Voltar ao aplicativo',
  logoutTitle: 'Sair do GamePro ID?',
  logoutLead: 'Você sairá de todos os apps GamePro conectados neste navegador.',
  logoutConfirm: 'Sair agora',
  logoutDone: 'Você saiu do GamePro ID.',
  logoutDoneLead: 'Sua sessão foi encerrada com segurança.',
  round: 'Round',
};
type Messages = typeof pt_BR;

const pt_PT: Messages = {
  ...pt_BR,
  signInTitle: 'Iniciar sessão no GamePro ID',
  signInLead: 'Utilize a sua conta GamePro para aceder a {app}.',
  registerTitle: 'Criar conta GamePro',
  displayName: 'Nome a apresentar',
  signIn: 'Iniciar sessão',
  noAccount: 'Ainda não tem conta?',
  haveAccount: 'Já tem conta?',
  accountUnavailable: 'Esta conta não pode iniciar sessão neste momento. Contacte o suporte.',
  registrationFailed:
    'Não foi possível criar a conta com estes dados. Se já tem conta, inicie sessão.',
  invalidForm: 'Reveja os campos assinalados e tente novamente.',
  tooManyAttempts: 'Demasiadas tentativas. Aguarde um minuto e tente novamente.',
  sessionExpired: 'Este ecrã de início de sessão expirou. Volte à aplicação e tente novamente.',
  heroEyebrow: 'Ecossistema GamePro · CS2',
  heroTitle: 'Uma conta. Todo o seu jogo.',
  heroTitleAccent: 'Entre no servidor.',
  heroLead:
    'O GamePro ID liga o CS2 PRO, a GamePro Academy e a Community com um único início de sessão seguro.',
  featSsoTitle: 'Sessão única',
  featSso: 'Inicie sessão uma vez e jogue em todas as aplicações GamePro.',
  featSecTitle: 'Anti-cheat de conta',
  featSec: 'PKCE, sessões revogáveis e proteção contra força bruta.',
  featRankTitle: 'O seu progresso',
  featRank: 'Planos e acessos ligados à sua identidade GamePro.',
  secureNote: 'Ligação protegida · os seus dados ficam no GamePro ID',
  ecosystem: 'Aplicações do ecossistema',
  statusOnline: 'Servidores online',
  footerRights: 'GamePro — identidade do ecossistema',
  errorTitle: 'Algo saiu do mapa',
  backToApp: 'Voltar à aplicação',
  logoutTitle: 'Terminar sessão no GamePro ID?',
  logoutLead: 'Vai terminar a sessão em todas as aplicações GamePro ligadas neste navegador.',
  logoutConfirm: 'Terminar sessão',
  logoutDone: 'Terminou a sessão no GamePro ID.',
  logoutDoneLead: 'A sua sessão foi encerrada em segurança.',
  round: 'Ronda',
};

const en: Messages = {
  signInTitle: 'Sign in to GamePro ID',
  signInLead: 'Use your GamePro account to access {app}.',
  registerTitle: 'Create a GamePro account',
  email: 'Email',
  password: 'Password',
  passwordHint: 'At least 10 characters.',
  displayName: 'Display name',
  language: 'Language',
  signIn: 'Sign in',
  createAccount: 'Create account',
  noAccount: "Don't have an account?",
  haveAccount: 'Already have an account?',
  cancel: 'Cancel',
  invalidCredentials: 'Incorrect email or password.',
  accountUnavailable: 'This account cannot sign in right now. Please contact support.',
  registrationFailed:
    'We could not create an account with these details. If you already have one, sign in.',
  invalidForm: 'Please check the highlighted fields and try again.',
  tooManyAttempts: 'Too many attempts. Wait a minute and try again.',
  sessionExpired: 'This sign-in screen has expired. Go back to the app and try again.',
  heroEyebrow: 'GamePro ecosystem · CS2',
  heroTitle: 'One account. Your whole game.',
  heroTitleAccent: 'Join the server.',
  heroLead:
    'GamePro ID connects CS2 PRO, GamePro Academy and Community with a single secure sign-in.',
  featSsoTitle: 'Single sign-on',
  featSso: 'Sign in once and play across every GamePro app.',
  featSecTitle: 'Account anti-cheat',
  featSec: 'PKCE, revocable sessions and brute-force protection.',
  featRankTitle: 'Your progress',
  featRank: 'Plans and access tied to your GamePro identity.',
  secureNote: 'Protected connection · your data stays in GamePro ID',
  ecosystem: 'Ecosystem apps',
  statusOnline: 'Servers online',
  footerRights: 'GamePro — ecosystem identity',
  errorTitle: 'Something went off the map',
  backToApp: 'Back to the app',
  logoutTitle: 'Sign out of GamePro ID?',
  logoutLead: 'You will be signed out of every GamePro app connected in this browser.',
  logoutConfirm: 'Sign out now',
  logoutDone: 'You signed out of GamePro ID.',
  logoutDoneLead: 'Your session was closed securely.',
  round: 'Round',
};

const es: Messages = {
  signInTitle: 'Inicia sesión en GamePro ID',
  signInLead: 'Usa tu cuenta GamePro para acceder a {app}.',
  registerTitle: 'Crear una cuenta GamePro',
  email: 'Correo electrónico',
  password: 'Contraseña',
  passwordHint: 'Mínimo 10 caracteres.',
  displayName: 'Nombre visible',
  language: 'Idioma',
  signIn: 'Iniciar sesión',
  createAccount: 'Crear cuenta',
  noAccount: '¿Aún no tienes cuenta?',
  haveAccount: '¿Ya tienes cuenta?',
  cancel: 'Cancelar',
  invalidCredentials: 'Correo o contraseña incorrectos.',
  accountUnavailable: 'Esta cuenta no puede iniciar sesión ahora. Contacta con soporte.',
  registrationFailed:
    'No se pudo crear la cuenta con estos datos. Si ya tienes una, inicia sesión.',
  invalidForm: 'Revisa los campos marcados e inténtalo de nuevo.',
  tooManyAttempts: 'Demasiados intentos. Espera un minuto e inténtalo de nuevo.',
  sessionExpired:
    'Esta pantalla de inicio de sesión caducó. Vuelve a la aplicación e inténtalo de nuevo.',
  heroEyebrow: 'Ecosistema GamePro · CS2',
  heroTitle: 'Una cuenta. Todo tu juego.',
  heroTitleAccent: 'Entra al servidor.',
  heroLead:
    'GamePro ID conecta CS2 PRO, GamePro Academy y Community con un único inicio de sesión seguro.',
  featSsoTitle: 'Inicio único',
  featSso: 'Inicia sesión una vez y juega en todas las apps GamePro.',
  featSecTitle: 'Anti-cheat de cuenta',
  featSec: 'PKCE, sesiones revocables y protección contra fuerza bruta.',
  featRankTitle: 'Tu progreso',
  featRank: 'Planes y accesos vinculados a tu identidad GamePro.',
  secureNote: 'Conexión protegida · tus datos permanecen en GamePro ID',
  ecosystem: 'Apps del ecosistema',
  statusOnline: 'Servidores en línea',
  footerRights: 'GamePro — identidad del ecosistema',
  errorTitle: 'Algo se salió del mapa',
  backToApp: 'Volver a la aplicación',
  logoutTitle: '¿Cerrar sesión en GamePro ID?',
  logoutLead: 'Cerrarás sesión en todas las apps GamePro conectadas en este navegador.',
  logoutConfirm: 'Cerrar sesión ahora',
  logoutDone: 'Cerraste sesión en GamePro ID.',
  logoutDoneLead: 'Tu sesión se cerró de forma segura.',
  round: 'Ronda',
};

const fr: Messages = {
  signInTitle: 'Se connecter à GamePro ID',
  signInLead: 'Utilisez votre compte GamePro pour accéder à {app}.',
  registerTitle: 'Créer un compte GamePro',
  email: 'E-mail',
  password: 'Mot de passe',
  passwordHint: '10 caractères minimum.',
  displayName: "Nom d'affichage",
  language: 'Langue',
  signIn: 'Se connecter',
  createAccount: 'Créer un compte',
  noAccount: 'Pas encore de compte ?',
  haveAccount: 'Vous avez déjà un compte ?',
  cancel: 'Annuler',
  invalidCredentials: 'E-mail ou mot de passe incorrect.',
  accountUnavailable: 'Ce compte ne peut pas se connecter pour le moment. Contactez le support.',
  registrationFailed:
    'Impossible de créer un compte avec ces informations. Si vous avez déjà un compte, connectez-vous.',
  invalidForm: 'Vérifiez les champs signalés et réessayez.',
  tooManyAttempts: 'Trop de tentatives. Patientez une minute et réessayez.',
  sessionExpired: "Cet écran de connexion a expiré. Revenez à l'application et réessayez.",
  heroEyebrow: 'Écosystème GamePro · CS2',
  heroTitle: 'Un compte. Tout ton jeu.',
  heroTitleAccent: 'Rejoins le serveur.',
  heroLead:
    'GamePro ID relie CS2 PRO, GamePro Academy et Community avec une seule connexion sécurisée.',
  featSsoTitle: 'Connexion unique',
  featSso: 'Connecte-toi une fois et joue sur toutes les apps GamePro.',
  featSecTitle: 'Anti-triche du compte',
  featSec: 'PKCE, sessions révocables et protection contre la force brute.',
  featRankTitle: 'Ta progression',
  featRank: 'Abonnements et accès liés à ton identité GamePro.',
  secureNote: 'Connexion protégée · tes données restent dans GamePro ID',
  ecosystem: "Apps de l'écosystème",
  statusOnline: 'Serveurs en ligne',
  footerRights: "GamePro — identité de l'écosystème",
  errorTitle: 'Quelque chose est sorti de la carte',
  backToApp: "Retour à l'application",
  logoutTitle: 'Se déconnecter de GamePro ID ?',
  logoutLead: 'Tu seras déconnecté de toutes les apps GamePro connectées dans ce navigateur.',
  logoutConfirm: 'Se déconnecter',
  logoutDone: 'Tu es déconnecté de GamePro ID.',
  logoutDoneLead: 'Ta session a été fermée en toute sécurité.',
  round: 'Manche',
};

export const MESSAGES: Record<Locale, Messages> = { 'pt-BR': pt_BR, 'pt-PT': pt_PT, en, es, fr };
export type MessageKey = keyof Messages;

export const LANGUAGE_NAMES: Record<Locale, string> = {
  'pt-BR': 'Português (Brasil)',
  'pt-PT': 'Português (Portugal)',
  en: 'English',
  es: 'Español',
  fr: 'Français',
};

/** Escolhe o idioma: ui_locales do pedido OIDC, depois Accept-Language, depois pt-BR. */
export function resolveLocale(...candidates: (string | undefined)[]): Locale {
  for (const candidate of candidates) {
    if (!candidate) continue;
    for (const raw of candidate.split(/[\s,]+/)) {
      const tag = raw.split(';')[0]?.trim().toLowerCase();
      if (!tag) continue;
      const exact = LOCALES.find((l) => l.toLowerCase() === tag);
      if (exact) return exact;
      if (tag === 'pt-pt' || tag === 'pt-ao' || tag === 'pt-mz') return 'pt-PT';
      if (tag.startsWith('pt')) return 'pt-BR';
      const base = LOCALES.find((l) => l === tag.split('-')[0]);
      if (base) return base;
    }
  }
  return 'pt-BR';
}

export function t(locale: Locale, key: MessageKey, vars: Record<string, string> = {}): string {
  return MESSAGES[locale][key].replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);
}
