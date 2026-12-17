import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { resolveLocale, t } from '../i18n/messages.js';
import type { Locale } from '../identity/users.js';
import { escapeHtml, homePage, signInAgainButton, statePage } from '../interaction/html.js';

function localeOf(req: FastifyRequest): Locale {
  const q = (req.query as { lang?: unknown } | undefined)?.lang;
  return resolveLocale(typeof q === 'string' ? q : undefined, req.headers['accept-language']);
}

/** Navegador (quer HTML) × cliente de API. As APIs continuam recebendo JSON. */
function wantsHtml(req: FastifyRequest): boolean {
  const accept = req.headers.accept ?? '';
  return accept.includes('text/html');
}

function backHome(locale: Locale): string {
  return `<p class="alt"><a class="btn btn-ghost" href="/?lang=${encodeURIComponent(locale)}">${escapeHtml(t(locale, 'backHome'))}</a></p>`;
}

function errorKeys(status: number) {
  if (status === 404) return { heading: 'notFoundTitle', lead: 'notFoundLead' } as const;
  if (status === 429) return { heading: 'tooManyAttempts', lead: undefined } as const;
  if (status >= 500) return { heading: 'serverErrorTitle', lead: 'serverErrorLead' } as const;
  return { heading: 'badRequestTitle', lead: 'badRequestLead' } as const;
}

function sendError(req: FastifyRequest, reply: FastifyReply, status: number) {
  reply.code(status);
  if (!wantsHtml(req)) {
    const error =
      status === 404
        ? 'not_found'
        : status === 429
          ? 'too_many_requests'
          : status >= 500
            ? 'server_error'
            : 'bad_request';
    return reply.send({ error });
  }
  const locale = localeOf(req);
  const keys = errorKeys(status);
  return reply.type('text/html').send(
    statePage({
      locale,
      kind: status === 429 ? 'info' : 'error',
      heading: t(locale, keys.heading),
      ...(keys.lead ? { lead: t(locale, keys.lead) } : {}),
      actions: status === 404 ? backHome(locale) : signInAgainButton(locale),
    }),
  );
}

/** Página inicial, atalhos de login/cadastro e páginas de erro (HTML para navegador, JSON para API). */
export function registerSiteRoutes(app: FastifyInstance) {
  app.get('/', async (req, reply) =>
    reply
      .type('text/html')
      .header('cache-control', 'no-store')
      .send(homePage(localeOf(req))),
  );

  app.get('/login', async (req, reply) =>
    reply.redirect(`/account/login?lang=${encodeURIComponent(localeOf(req))}`, 303),
  );

  app.get('/register', async (req, reply) =>
    reply.redirect(`/account/login?mode=register&lang=${encodeURIComponent(localeOf(req))}`, 303),
  );

  app.setNotFoundHandler((req, reply) => sendError(req, reply, 404));

  // Nunca devolve a mensagem interna do erro (stack, detalhes de validação ou do banco). O detalhe vai
  // só para o log estruturado, que já omite cookies, Authorization e query strings.
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status =
      err instanceof ZodError
        ? 400
        : typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
          ? err.statusCode
          : 500;
    if (status >= 500) req.log.error({ err }, 'erro interno');
    else req.log.info({ status, code: err.code }, 'erro do cliente');
    return sendError(req, reply, status);
  });
}
