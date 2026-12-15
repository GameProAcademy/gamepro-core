/**
 * Prova automática da regra do dono (Missão Core 2.0 §8): os e-mails do GamePro ID usam exatamente o
 * template do CS2 PRO; a única diferença visual é o logo. Compara com as cópias intactas do CS2 PRO
 * (cs2-pro-hub @ 9eabb41) em test/fixtures/cs2pro-email/.
 */
import { describe, expect, it } from 'vitest';
import * as ours from '../src/mail/cs2pro/email.components.js';
import { renderEmailLayout as ourLayout } from '../src/mail/cs2pro/email.layout.js';
import { EMAIL_THEME as ourTheme } from '../src/mail/cs2pro/email.theme.js';
import { renderEmail } from '../src/mail/templates.js';
import { LOCALES } from '../src/identity/users.js';
import * as orig from './fixtures/cs2pro-email/email.components.js';
import { renderEmailLayout as origLayout } from './fixtures/cs2pro-email/email.layout.js';
import { EMAIL_THEME as origTheme } from './fixtures/cs2pro-email/email.theme.js';
import { renderSecondFactorCode } from './fixtures/cs2pro-email/secondFactorCode.templates.js';
import { renderAuthEmail } from './fixtures/cs2pro-email/email.templates.js';
import { EMAIL_BRAND } from '../src/mail/brand.js';

const CS2_LOGO = 'CS2 PRO INSIGHTS';
/** Decisão do dono (15/12/2026): imagem da logo GamePro + "HUB ID" em verde lima, no lugar do wordmark. */
const OUR_LOGO_IMG = `<img src="${EMAIL_BRAND.logoUrl}" width="${EMAIL_BRAND.logoWidth}" height="${EMAIL_BRAND.logoHeight}" alt="${EMAIL_BRAND.logoAlt}" style="display:block;border:0;outline:none;text-decoration:none;height:auto;max-width:${EMAIL_BRAND.logoWidth}px;">`;

/** A célula do logo é a primeira do cabeçalho (padding 0 4px 18px) — igual nos dois templates. */
const LOGO_CELL = /(<td style="padding:0 4px 18px;[^"]*">)([\s\S]*?)(<\/td>)/;
function logoCell(html: string): string {
  return LOGO_CELL.exec(html)?.[2]?.trim() ?? '';
}
function withoutLogo(html: string): string {
  return html.replace(LOGO_CELL, '$1§LOGO§$3');
}

/** Esqueleto visual: tags e estilos preservados; texto, hrefs e o código substituídos por marcadores. */
function skeleton(html: string): string {
  return html
    .replace(/href="[^"]*"/g, 'href="#"')
    .replace(/<title>[^<]*<\/title>/, '<title>T</title>')
    .replace(/lang="[^"]*"/, 'lang="L"')
    .replace(/>([^<]+)</g, (_m, text: string) => (text.trim() ? '>§<' : `>${text}<`));
}

describe('paridade com o template de e-mail do CS2 PRO', () => {
  it('tema idêntico (cores, fontes, raios, largura)', () => {
    expect(ourTheme).toEqual(origTheme);
  });

  it('todos os componentes geram exatamente o mesmo HTML', () => {
    const href = 'https://example.com/x?a=1&b=2';
    expect(ours.heading('Título <x>')).toBe(orig.heading('Título <x>'));
    expect(ours.heading('T', 2)).toBe(orig.heading('T', 2));
    expect(ours.paragraph('p')).toBe(orig.paragraph('p'));
    expect(ours.muted('m')).toBe(orig.muted('m'));
    expect(ours.button('Ir', href)).toBe(orig.button('Ir', href));
    expect(ours.fallbackLink('i', href)).toBe(orig.fallbackLink('i', href));
    expect(ours.codeBlock('123456')).toBe(orig.codeBlock('123456'));
    for (const tone of ['info', 'success', 'warning', 'danger'] as const) {
      expect(ours.notice('n', tone)).toBe(orig.notice('n', tone));
    }
    expect(ours.divider()).toBe(orig.divider());
    const rows = [{ label: 'Data', value: '15/12/2026' }];
    expect(ours.detailList(rows)).toBe(orig.detailList(rows));
  });

  it('o layout difere SOMENTE no logo', () => {
    const input = {
      subject: 'S',
      preheader: 'P',
      body: '<p>b</p>',
      footerNote: 'F',
      lang: 'pt-BR',
    };
    const a = ourLayout(input);
    const b = origLayout(input);
    expect(a).not.toBe(b);
    expect(logoCell(b)).toContain(CS2_LOGO);
    expect(logoCell(a)).toBe(OUR_LOGO_IMG);
    // Fora da célula do logo, byte a byte igual ao CS2 PRO.
    expect(withoutLogo(a)).toBe(withoutLogo(b));
  });

  it('e-mail de código: mesmo esqueleto do renderSecondFactorCode real, nos 5 idiomas', () => {
    for (const locale of LOCALES) {
      for (const purpose of ['sign_in', 'enable', 'disable'] as const) {
        const ourMail = renderEmail('mfa_code', locale, {
          code: '123456',
          purpose,
          minutes: 10,
          issuer: 'https://id.example',
        });
        const cs2 = renderSecondFactorCode({ code: '123456', purpose, locale, minutes: 10 });
        expect(skeleton(withoutLogo(ourMail.html))).toBe(skeleton(withoutLogo(cs2.html)));
      }
    }
  });

  it('e-mails de link: mesmo esqueleto do renderAuthEmail real, nos 5 idiomas', () => {
    const pairs = [
      ['verify_email', 'confirm_signup'],
      ['password_reset', 'recovery'],
      ['login_link', 'magic_link'],
    ] as const;
    for (const locale of LOCALES) {
      for (const [mine, theirs] of pairs) {
        const ourMail = renderEmail(mine, locale, { url: 'https://id.example/x?token=abc' });
        const cs2 = renderAuthEmail(theirs, locale);
        expect(skeleton(withoutLogo(ourMail.html))).toBe(skeleton(withoutLogo(cs2.html)));
      }
    }
  });

  it('todos os modelos existem nos 5 idiomas; a única imagem é a logo HUB ID, em https', () => {
    const names = [
      'verify_email',
      'password_reset',
      'login_link',
      'mfa_code',
      'password_changed',
      'mfa_enabled',
      'mfa_disabled',
    ] as const;
    for (const n of names) {
      for (const l of LOCALES) {
        const r = renderEmail(n, l, {
          name: '<b>x</b>',
          url: 'https://id.example/a',
          code: '654321',
          date: '15/12/2026',
          issuer: 'https://id.example',
        });
        expect(logoCell(r.html)).toBe(OUR_LOGO_IMG);
        expect(r.html.match(/<img/gi)?.length).toBe(1);
        expect(r.html.match(/src="/gi)?.length).toBe(1);
        expect(EMAIL_BRAND.logoUrl.startsWith('https://hub.gamepro.gg/assets/email/')).toBe(true);
        expect(r.html).not.toContain(CS2_LOGO);
        expect(r.html).toContain(`lang="${l}"`);
        expect(r.html).not.toContain('<b>x</b>');
        expect(r.subject).toContain('GamePro ID');
      }
    }
  });

  it('o preheader do e-mail de código não vaza o código', () => {
    const r = renderEmail('mfa_code', 'pt-BR', {
      code: '987654',
      purpose: 'sign_in',
      minutes: 10,
      issuer: 'https://id.example',
    });
    const preheader = /<div style="display:none[^>]*>([^<]*)<\/div>/.exec(r.html)?.[1] ?? '';
    expect(preheader).not.toMatch(/987/);
    expect(r.html).toContain('987 654');
  });
});
