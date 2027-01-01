/** Mercado regional do preço e eventos de cliente da Stripe (missão Global Billing & Identity, G5/G8). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyEvent } from '../src/billing/processor.js';
import { marketForCountry, marketFromNickname, referenceCountry } from '../src/billing/region.js';
import { seedUser, startHarness, type Harness } from './harness.js';

describe('mercado regional', () => {
  it('separa os dois preços em USD: EUA e LATAM', () => {
    expect(marketForCountry('US')).toBe('US');
    expect(marketForCountry('CA')).toBe('US');
    for (const c of ['AR', 'CL', 'CO', 'PE', 'UY', 'EC', 'VE'])
      expect(marketForCountry(c)).toBe('LATAM');
  });
  it('Brasil, México, Reino Unido, Austrália e Europa têm mercado próprio; sem país vai para EUA', () => {
    expect(marketForCountry('BR')).toBe('BR');
    expect(marketForCountry('MX')).toBe('MX');
    expect(marketForCountry('GB')).toBe('GB');
    expect(marketForCountry('NZ')).toBe('AU');
    expect(marketForCountry('PT')).toBe('EU');
    expect(marketForCountry('FR')).toBe('EU');
    expect(marketForCountry(null)).toBe('US');
    expect(marketForCountry('zz9')).toBe('US');
  });
  it('rótulos da Stripe viram mercado; rótulo desconhecido não', () => {
    expect(marketFromNickname('Dólar / LATAM')).toBe('LATAM');
    expect(marketFromNickname('Dólar / Estados Unidos')).toBe('US');
    expect(marketFromNickname('Outro')).toBeNull();
  });
  it('país de cobrança > perfil > IP; IP desconhecido (XX/T1) não conta', () => {
    expect(
      referenceCountry({ billingCountry: 'PT', profileCountry: 'BR', ipCountry: 'US' }),
    ).toEqual({
      country: 'PT',
      source: 'billing',
    });
    expect(referenceCountry({ profileCountry: 'br', ipCountry: 'US' })).toEqual({
      country: 'BR',
      source: 'profile',
    });
    expect(referenceCountry({ ipCountry: 'AR' })).toEqual({ country: 'AR', source: 'ip' });
    expect(referenceCountry({ ipCountry: 'XX' })).toEqual({ country: null, source: 'fallback' });
  });
});

describe('eventos de cliente', () => {
  let h: Harness;
  const opts = { graceDays: 7, now: () => new Date() };
  const ev = (type: string, created: number, object: Record<string, unknown>) => ({
    object: 'event' as const,
    id: `evt_${type.replace(/\W/g, '')}${created}`,
    type,
    livemode: false,
    created,
    data: { object },
  });
  beforeAll(async () => {
    h = await startHarness({ paymentMode: 'paid' });
  });
  afterAll(async () => {
    await h.close();
  });
  const row = async () =>
    (
      await h.db.query<{
        email_normalized: string | null;
        country: string | null;
        preferred_locale: string | null;
        user_id: string | null;
        link_status: string;
      }>(
        `select email_normalized, country, preferred_locale, user_id, link_status from billing_customers
          where stripe_customer_id = 'cus_regionA'`,
      )
    )[0];

  it('customer.created grava e-mail, país e idioma, sem vincular conta mesmo com e-mail igual', async () => {
    await seedUser(h, 'same@example.com');
    const r = await h.db.transaction((tx) =>
      applyEvent(
        tx,
        ev('customer.created', 100, {
          id: 'cus_regionA',
          email: ' Same@Example.com ',
          address: { country: 'pt' },
          preferred_locales: ['pt-PT'],
        }),
        opts,
      ),
    );
    expect(r).toBe('processed');
    expect(await row()).toMatchObject({
      email_normalized: 'same@example.com',
      country: 'PT',
      preferred_locale: 'pt-PT',
      user_id: null,
    });
    expect((await row())?.link_status).not.toBe('linked');
  });

  it('customer.updated mais novo atualiza; um evento atrasado não sobrescreve', async () => {
    await h.db.transaction((tx) =>
      applyEvent(
        tx,
        ev('customer.updated', 300, {
          id: 'cus_regionA',
          email: 'new@example.com',
          address: { country: 'FR' },
          preferred_locales: ['fr-FR'],
        }),
        opts,
      ),
    );
    await h.db.transaction((tx) =>
      applyEvent(
        tx,
        ev('customer.updated', 200, {
          id: 'cus_regionA',
          email: 'old@example.com',
          address: { country: 'ES' },
          preferred_locales: ['es'],
        }),
        opts,
      ),
    );
    expect(await row()).toMatchObject({
      email_normalized: 'new@example.com',
      country: 'FR',
      preferred_locale: 'fr',
    });
  });

  it('checkout.session.async_payment_failed não concede nada e fica auditado', async () => {
    const r = await h.db.transaction((tx) =>
      applyEvent(
        tx,
        ev('checkout.session.async_payment_failed', 400, {
          id: 'cs_test_failed1',
          mode: 'subscription',
          customer: 'cus_regionA',
          subscription: null,
        }),
        opts,
      ),
    );
    expect(r).toBe('processed');
    const [a] = await h.db.query<{ n: string }>(
      `select count(*) as n from audit_logs where action = 'billing.checkout.async_payment_failed'`,
    );
    expect(Number(a?.n)).toBe(1);
    const [g] = await h.db.query<{ n: string }>(`select count(*) as n from entitlement_grants`);
    expect(Number(g?.n)).toBe(0);
  });
});

describe('/subscribe por região', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ paymentMode: 'paid' });
    const [plan] = await h.db.query<{ id: string }>(
      `select id from gamepro_plans where slug = 'passe'`,
    );
    await h.db.query(
      `insert into billing_products (stripe_product_id, livemode, name, active)
       values ('prod_VodPVzv2LLu9ze', false, 'Passe', true) on conflict (stripe_product_id) do nothing`,
    );
    for (const [id, amount, nick, market] of [
      ['price_usM', 1790, 'Dólar / Estados Unidos', 'US'],
      ['price_laM', 399, 'Dólar / LATAM', 'LATAM'],
    ] as const) {
      await h.db.query(
        `insert into billing_prices (stripe_price_id, stripe_product_id, livemode, currency, unit_amount,
            recurring_interval, recurring_interval_count, active, checkout_enabled, nickname)
         values ($1, 'prod_VodPVzv2LLu9ze', false, 'usd', $2, 'month', 1, true, true, $3)`,
        [id, amount, nick],
      );
      await h.db.query(
        `insert into gamepro_plan_prices (stripe_price_id, livemode, plan_id, market) values ($1, false, $2, $3)`,
        [id, plan?.id ?? '', market],
      );
    }
  });
  afterAll(async () => {
    await h.close();
  });
  const featured = async (country: string) => {
    const html = await (
      await fetch(`${h.base}/subscribe?lang=pt-BR`, { headers: { 'cf-ipcountry': country } })
    ).text();
    const start = html.indexOf('data-market=');
    const end = html.indexOf('</section>', start);
    return { market: /data-market="(\w+)"/.exec(html)?.[1], first: html.slice(start, end), html };
  };
  it('visitante da Argentina vê o preço LATAM primeiro; o dos EUA não aparece', async () => {
    const r = await featured('AR');
    expect(r.market).toBe('LATAM');
    expect(r.first).toContain('price_laM');
    expect(r.first).not.toContain('price_usM');
    // Dono, 01/01/2027: sem seletor de região; a moeda é automática.
    expect(r.html).not.toContain('region=');
    expect(r.html).not.toMatch(/Outra região|Preço para/);
  });
  it('?region= de um link antigo não troca a moeda de quem visita', async () => {
    const html = await (
      await fetch(`${h.base}/subscribe?lang=pt-BR&region=US`, { headers: { 'cf-ipcountry': 'AR' } })
    ).text();
    expect(html).toContain('data-market="LATAM"');
  });
  it('visitante dos EUA vê o preço dos EUA primeiro', async () => {
    const r = await featured('US');
    expect(r.market).toBe('US');
    expect(r.first).toContain('price_usM');
    expect(r.first).not.toContain('price_laM');
  });
});
