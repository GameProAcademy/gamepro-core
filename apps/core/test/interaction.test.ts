import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  authorizeUrl,
  location,
  pkcePair,
  seedPublicClient,
  seedUser,
  startHarness,
  type Harness,
} from './harness.js';

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
  await seedPublicClient(h);
  await seedUser(h, 'known@example.com');
});
afterAll(async () => {
  await h?.close();
});

async function openInteraction(uiLocales?: string) {
  const browser = new Browser(h.base);
  const res = await browser.request(
    authorizeUrl({
      client_id: 'cs2pro-web',
      code_challenge: pkcePair().challenge,
      ...(uiLocales ? { ui_locales: uiLocales } : {}),
    }),
  );
  const loc = location(res);
  const uid = new URL(loc, h.base).pathname.split('/')[2] ?? '';
  return { browser, uid, loc };
}

describe('telas de interação', () => {
  it('renderiza login no idioma pedido (ui_locales) com CSP sem inline', async () => {
    const { browser, loc } = await openInteraction('fr');
    const res = await browser.request(loc);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('lang="fr"');
    expect(html).toContain('Se connecter à GamePro ID');
    // Atalhos do ecossistema no topo: abrem em nova guia, rótulos no idioma (Insights e Lobby são marca).
    for (const [label, href] of [
      ['Insights', 'https://gamepro.network/'],
      ['Équipes', 'https://gamepro.network/'],
      ['Academy', 'https://gamepro.academy/'],
      ['Lobby', 'https://lobby.gamepro.gg/'],
    ]) {
      expect(html).toContain(
        `<a class="chip chip-link" href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`,
      );
    }
    expect(html).not.toContain('>Community<');
    // Só scripts externos do próprio domínio (tela e App GamePro); nada inline.
    const scripts = [...html.matchAll(/<script[^>]*>/gi)].map((m) => m[0]);
    expect(scripts).toHaveLength(2);
    for (const [i, name] of ['id', 'app'].entries())
      expect(scripts[i]).toMatch(
        new RegExp(
          `^<script src="/assets/${name}\\.js\\?v=[0-9a-f]{12}"( data-skip="[^"]*")? defer>$`,
        ),
      );
    expect(html).not.toMatch(/<script>|<script[^>]*>[^<]+<\/script>/i);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
  });

  it('mesma mensagem para e-mail inexistente e senha errada (anti-enumeração)', async () => {
    const a = await openInteraction('en');
    await a.browser.request(a.loc);
    const unknown = await a.browser.post(`/interaction/${a.uid}/login`, {
      email: 'nobody@example.com',
      password: 'whatever-password',
    });
    const b = await openInteraction('en');
    await b.browser.request(b.loc);
    const wrong = await b.browser.post(`/interaction/${b.uid}/login`, {
      email: 'known@example.com',
      password: 'wrong-password-123',
    });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    const msg = 'Incorrect email or password.';
    expect(await unknown.text()).toContain(msg);
    expect(await wrong.text()).toContain(msg);
  });

  it('escapa HTML refletido no formulário', async () => {
    const { browser, uid, loc } = await openInteraction();
    await browser.request(loc);
    const res = await browser.post(`/interaction/${uid}/login`, {
      email: '"><script>alert(1)</script>',
      password: 'x',
    });
    const html = await res.text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('cadastro cria conta e conclui o login', async () => {
    const { browser, uid, loc } = await openInteraction('es');
    await browser.request(`${loc}?mode=register`);
    const res = await browser.post(`/interaction/${uid}/register`, {
      terms: 'on',
      displayName: 'Nueva',
      gameNick: 'Nick01',
      email: 'Nueva@Example.com',
      password: 'una-clave-larga-y-segura',
      locale: 'es',
    });
    expect(res.status).toBe(303);
    const rows = await h.db.query<{ email_normalized: string; preferred_locale: string }>(
      `select e.email_normalized, p.preferred_locale from user_emails e
         join user_profiles p using (user_id) where e.email_normalized = 'nueva@example.com'`,
    );
    expect(rows).toEqual([{ email_normalized: 'nueva@example.com', preferred_locale: 'es' }]);
  });

  it('cadastro exige os Termos; novidades por e-mail é opcional e fica registrada à parte', async () => {
    const no = await openInteraction();
    await no.browser.request(`${no.loc}?mode=register`);
    const refused = await no.browser.post(`/interaction/${no.uid}/register`, {
      displayName: 'Sem Termos',
      gameNick: 'Nick01',
      email: 'noterms@example.com',
      password: 'uma-senha-bem-longa-1',
      locale: 'pt-BR',
    });
    expect(refused.status).toBe(422);
    expect(await refused.text()).toContain('you need to agree to the Terms of Use');
    const none = await h.db.query(
      `select 1 from user_emails where email_normalized = 'noterms@example.com'`,
    );
    expect(none).toHaveLength(0);

    const page = await (await no.browser.request(`${no.loc}?mode=register`)).text();
    expect(page).toContain('name="terms"');
    expect(page).toContain('name="marketing"');
    expect(page).toContain('https://gamepro.network/terms');

    // (limite real de 5 cadastros/min por IP: um caso só — marketing desmarcado não é presumido)
    for (const [email, marketing] of [['consent-no@example.com', false]] as const) {
      const it = await openInteraction();
      await it.browser.request(`${it.loc}?mode=register`);
      const res = await it.browser.post(`/interaction/${it.uid}/register`, {
        terms: 'on',
        ...(marketing ? { marketing: 'on' } : {}),
        displayName: 'Consent',
        gameNick: 'Nick01',
        email,
        password: 'uma-senha-bem-longa-2',
        locale: 'pt-BR',
      });
      expect(res.status).toBe(303);
      const rows = await h.db.query<{ kind: string; version: string; granted: boolean }>(
        `select c.kind, c.version, c.granted from user_consents c
           join user_emails e using (user_id) where e.email_normalized = $1 order by c.kind`,
        [email],
      );
      expect(rows).toEqual([
        { kind: 'marketing', version: 'marketing-v2-2026-12-10', granted: marketing },
        { kind: 'terms', version: 'terms-2026-12-19', granted: true },
      ]);
    }
  });

  it('cadastro recusa senha curta e e-mail já usado (sem duplicar conta)', async () => {
    const short = await openInteraction();
    await short.browser.request(short.loc);
    const r1 = await short.browser.post(`/interaction/${short.uid}/register`, {
      terms: 'on',
      displayName: 'X',
      gameNick: 'Nick01',
      email: 'short@example.com',
      password: 'curta',
      locale: 'pt-BR',
    });
    expect(r1.status).toBe(422);

    const dup = await openInteraction();
    await dup.browser.request(dup.loc);
    const r2 = await dup.browser.post(`/interaction/${dup.uid}/register`, {
      terms: 'on',
      displayName: 'Dup',
      gameNick: 'Nick01',
      email: 'KNOWN@example.com',
      password: 'outra-senha-bem-longa',
      locale: 'pt-BR',
    });
    expect(r2.status).toBe(422);
    const count = await h.db.query<{ n: number }>(
      `select count(*)::int as n from user_emails where email_normalized = 'known@example.com'`,
    );
    expect(count[0]?.n).toBe(1);
  });

  it('POST de login sem o cookie da interação é recusado (CSRF de login)', async () => {
    const { uid, loc, browser } = await openInteraction();
    await browser.request(loc);
    const attacker = new Browser(h.base);
    const res = await attacker.post(`/interaction/${uid}/login`, {
      email: 'known@example.com',
      password: 'correct horse battery',
    });
    expect(res.status).toBe(400);
  });

  it('registra auditoria de login com falha sem gravar a senha', async () => {
    const rows = await h.db.query<{ outcome: string; metadata: Record<string, unknown> }>(
      `select outcome, metadata from audit_logs where action = 'auth.login' and outcome = 'failure'`,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain('wrong-password-123');
  });

  it('cancelar devolve access_denied ao app', async () => {
    const { browser, uid, loc } = await openInteraction();
    await browser.request(loc);
    let res = await browser.request(`/interaction/${uid}/abort`);
    let next = location(res);
    for (let i = 0; i < 3 && !next.startsWith('http://localhost:5173'); i++) {
      res = await browser.request(next);
      next = location(res);
    }
    expect(new URL(next).searchParams.get('error')).toBe('access_denied');
  });
});

describe('rate limit de login (limite real de produção: 10/min por IP)', () => {
  it('a 11ª tentativa no mesmo minuto recebe 429', async () => {
    const fresh = await startHarness();
    try {
      await seedPublicClient(fresh);
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) {
        const b = new Browser(fresh.base);
        const loc = location(
          await b.request(
            authorizeUrl({ client_id: 'cs2pro-web', code_challenge: pkcePair().challenge }),
          ),
        );
        const uid = new URL(loc, fresh.base).pathname.split('/')[2] ?? '';
        await b.request(loc);
        const res = await b.post(`/interaction/${uid}/login`, {
          email: 'nobody@example.com',
          password: 'wrong-password-123',
        });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses[10]).toBe(429);
    } finally {
      await fresh.close();
    }
  });
});

describe('saúde', () => {
  it('health e ready', async () => {
    expect((await fetch(`${h.base}/health`)).status).toBe(200);
    expect(await (await fetch(`${h.base}/ready`)).json()).toEqual({ status: 'ready' });
  });
});
