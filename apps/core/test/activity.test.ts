import { describe, expect, it } from 'vitest';
import {
  AWAKE_MS,
  countsAsActivity,
  createActivityGate,
  SWEEP_EVERY_MS,
  SWEEP_MS,
} from '../src/lib/activity.js';

describe('tarefas de fundo deixam o banco dormir', () => {
  it('rodam após um pedido, param sem pedidos e fazem uma ronda por hora', () => {
    let t = 0;
    const gate = createActivityGate(() => t);
    expect(gate.awake()).toBe(true);
    t = AWAKE_MS;
    expect(gate.awake()).toBe(false);
    gate.touch();
    expect(gate.awake()).toBe(true);
    t += AWAKE_MS + SWEEP_EVERY_MS - 1;
    expect(gate.awake()).toBe(false);
    t += 1;
    expect(gate.awake()).toBe(true);
    t += SWEEP_MS - 1;
    expect(gate.awake()).toBe(true);
    t += 1;
    expect(gate.awake()).toBe(false);
  });

  it('acorda na hora do próximo item agendado, uma vez, e a hora nova substitui a antiga', () => {
    let t = 0;
    const gate = createActivityGate(() => t);
    t = AWAKE_MS;
    gate.wakeAt(new Date(t + 600_000));
    gate.wakeAt(new Date(t + 300_000));
    t += 299_999;
    expect(gate.awake()).toBe(false);
    t += 1;
    expect(gate.awake()).toBe(true);
    t += SWEEP_MS;
    expect(gate.awake()).toBe(false);
    gate.wakeAt(null);
    t += SWEEP_EVERY_MS - 1;
    expect(gate.awake()).toBe(false);
    t += 1;
    expect(gate.awake()).toBe(true);
  });

  it('relógio que anda para trás ou salta não deixa as tarefas paradas', () => {
    let t = 10 * SWEEP_EVERY_MS;
    const gate = createActivityGate(() => t);
    t -= 5 * SWEEP_EVERY_MS;
    expect(gate.awake()).toBe(true);
    t += 50 * SWEEP_EVERY_MS;
    expect(gate.awake()).toBe(true);
  });

  it('num dia sem pedidos, o banco fica acordado menos de 4 horas', () => {
    let t = 0;
    const gate = createActivityGate(() => t);
    const NEON_IDLE = 5 * 60_000;
    let lastQuery = 0;
    let awakeMs = 0;
    // A tarefa mais frequente roda a cada 5 s.
    for (; t < 24 * 3_600_000; t += 5_000) {
      if (gate.awake()) lastQuery = t;
      if (t - lastQuery < NEON_IDLE) awakeMs += 5_000;
    }
    expect(awakeMs / 3_600_000).toBeLessThan(4);
  });

  const get = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
    countsAsActivity({ url, method, headers });

  it('verificações de saúde e arquivos não contam como atividade; login e webhook contam', () => {
    for (const p of ['/health', '/ready', '/assets/id.js', '/favicon.ico', '/robots.txt'])
      expect(get(p, { cookie: 'x=1' })).toBe(false);
    for (const p of [
      '/oauth/token',
      '/v1/stripe/webhook',
      '/interaction/x/login',
      '/welcome',
      '/account/password/forgot',
      '/account/verify-email',
    ])
      expect(get(p, {}, 'POST')).toBe(true);
  });

  it('robô ou scanner (GET sem cookie) não abre a janela das tarefas; quem tem sessão abre', () => {
    const pages = [
      '/',
      '/subscribe',
      '/register',
      '/account',
      '/account/login',
      '/account/password/forgot',
      '/account/password/reset?token=t',
      '/account/verify-email?token=t',
      '/account/billing/resolve?s=1',
      '/interaction/abc',
      '/wp-login.php',
    ];
    for (const p of [...pages, '/.well-known/openid-configuration', '/oauth/jwks']) {
      expect(get(p), p).toBe(false);
      expect(get(p, {}, 'HEAD'), p).toBe(false);
      expect(get(p, { cookie: '_session=1' }), p).toBe(true);
    }
  });

  it('cookie de idioma ou de origem não é sessão; junto de uma sessão, conta', () => {
    for (const cookie of ['gamepro_locale=fr', 'gamepro_locale=pt-BR; gp_return=academy', ' ;']) {
      expect(get('/', { cookie }), cookie).toBe(false);
      expect(get('/interaction/abc', { cookie }), cookie).toBe(false);
      expect(get('/oauth/authorize?client_id=x', { cookie }), cookie).toBe(true);
      expect(get('/account/password/forgot', { cookie }, 'POST'), cookie).toBe(true);
    }
    expect(get('/account', { cookie: 'gamepro_locale=fr; _session=1' })).toBe(true);
    expect(get('/account', { cookie: 'desconhecido=1' })).toBe(true);
  });

  it('GET sem sessão que pode deixar trabalho na fila continua contando', () => {
    for (const p of [
      '/auth/faceit/callback?code=a&state=b',
      '/checkout/done?session_id=cs_1',
      '/welcome?token=t',
      '/oauth/authorize?client_id=x',
      '/v1/me/entitlements',
    ])
      expect(get(p), p).toBe(true);
  });
});
