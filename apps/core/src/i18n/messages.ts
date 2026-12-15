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
