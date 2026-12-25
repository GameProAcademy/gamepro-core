/**
 * Único script do site (/assets/id.js, servido do próprio domínio; CSP `script-src 'self'`, nada inline).
 * Melhoria progressiva: sem JS, tudo funciona com `<details>`, `<select>` e validação no servidor.
 * - seletor de idioma: fecha ao clicar fora e com Esc (como o Radix Select do CS2 PRO);
 * - país: `<select data-flag-select>` vira uma caixa com busca e bandeiras SVG (o Windows não desenha
 *   bandeira em emoji);
 * - senha: barra de força e confirmação ao vivo (`data-password-meter`);
 * - planos no celular: o dedo e o alternador Mensal/Anual andam juntos (`.pp-intervals`);
 * - entrar pela página inicial troca o painel pelo formulário de login sem recarregar (`data-swap-login`).
 */
export const ID_JS = String.raw`(() => {
  'use strict';
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const flag = (code) => {
    const img = document.createElement('img');
    img.className = 'flag';
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.width = 640; img.height = 480; img.decoding = 'async'; img.loading = 'lazy';
    if (code) img.src = '/assets/flags/' + code.toLowerCase() + '.svg';
    return img;
  };
  const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // Seletor de idioma
  const openLang = () => $$('details.lang-select[open]');
  document.addEventListener('click', (e) => {
    for (const d of openLang()) if (!d.contains(e.target)) d.removeAttribute('open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    for (const d of openLang()) { d.removeAttribute('open'); const s = d.querySelector('summary'); if (s) s.focus(); }
  });

  // Melhorias por elemento; roda na página e de novo no conteúdo trocado sem recarregar.
  const enhance = (root) => {
    // Copiar o Identificador GamePro
    for (const btn of $$('[data-copy]', root)) {
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.getAttribute('data-copy') || '');
          btn.dataset.state = 'copied';
          const code = btn.querySelector('code');
          const old = code ? code.textContent : '';
          if (code) code.textContent = btn.getAttribute('data-copied') || old;
          setTimeout(() => { delete btn.dataset.state; if (code) code.textContent = old; }, 1600);
        } catch (e) { /* sem permissão de área de transferência: nada a fazer */ }
      });
    }

    // Confirmação de ações administrativas destrutivas
    // Foto global: envia os bytes da imagem; o Core valida, recorta e regrava.
    for (const input of $$('input[data-avatar-upload]', root)) {
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        const status = document.querySelector('[data-avatar-status]');
        if (!file) return;
        const say = (msg) => { if (status) status.textContent = msg; };
        if (file.size > Number(input.getAttribute('data-max') || 0)) return say(input.getAttribute('data-err-large'));
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return say(input.getAttribute('data-err-invalid'));
        try {
          const res = await fetch(input.getAttribute('data-avatar-upload'), { method: 'POST', headers: { 'content-type': file.type }, body: file, credentials: 'same-origin' });
          if (res.ok) return window.location.reload();
          say(input.getAttribute(res.status === 413 ? 'data-err-large' : 'data-err-invalid'));
        } catch (e) { say(input.getAttribute('data-err-invalid')); }
      });
    }
    for (const all of $$('input[data-select-all]', root)) {
      all.addEventListener('change', () => {
        for (const box of $$('input[type=checkbox][name="' + all.getAttribute('data-select-all') + '"]')) box.checked = all.checked;
      });
    }
    for (const form of $$('form[data-confirm]', root)) {
      form.addEventListener('submit', (e) => {
        if (!window.confirm(form.getAttribute('data-confirm') || '')) e.preventDefault();
      });
    }
    // Um clique só: o segundo envio do mesmo formulário (duplo clique em "Entrar") chegaria depois de o
    // primeiro já ter concluído o login e cairia em "tela expirada".
    for (const form of $$('form[method="post"]', root)) {
      form.addEventListener('submit', (e) => {
        if (e.defaultPrevented) return;
        if (form.dataset.submitting === '1') { e.preventDefault(); return; }
        form.dataset.submitting = '1';
        setTimeout(() => { delete form.dataset.submitting; }, 8000);
      });
    }

    // País com bandeiras e busca
    for (const select of $$('select[data-flag-select]', root)) {
      const wrap = document.createElement('div');
      wrap.className = 'combo';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'combo-trigger';
      button.setAttribute('aria-haspopup', 'listbox');
      button.setAttribute('aria-expanded', 'false');
      const label = document.querySelector('label[for="' + select.id + '"]');
      if (label) { label.id = label.id || select.id + '-label'; button.setAttribute('aria-labelledby', label.id + ' ' + select.id + '-value'); }
      const value = document.createElement('span');
      value.className = 'combo-value';
      value.id = select.id + '-value';
      const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('viewBox', '0 0 24 24'); chevron.setAttribute('class', 'combo-chevron'); chevron.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'm6 9 6 6 6-6'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
      chevron.appendChild(path);
      button.append(value, chevron);
      const pop = document.createElement('div');
      pop.className = 'combo-pop';
      pop.hidden = true;
      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'combo-search';
      search.placeholder = select.getAttribute('data-search') || '';
      search.setAttribute('aria-label', search.placeholder);
      search.autocomplete = 'off';
      const list = document.createElement('div');
      list.className = 'combo-list';
      list.setAttribute('role', 'listbox');
      list.id = select.id + '-list';
      button.setAttribute('aria-controls', list.id);
      pop.append(search, list);
      const items = Array.from(select.options).map((opt, i) => {
        const it = document.createElement('div');
        it.className = 'combo-item';
        it.setAttribute('role', 'option');
        it.id = select.id + '-opt-' + i;
        it.dataset.value = opt.value;
        it.dataset.search = fold(opt.text + ' ' + opt.value);
        if (opt.value) it.append(flag(opt.value));
        const t = document.createElement('span'); t.textContent = opt.text; it.append(t);
        list.append(it);
        return it;
      });
      let active = -1;
      const visible = () => items.filter((it) => !it.hidden);
      const render = () => {
        const opt = select.options[select.selectedIndex];
        value.textContent = '';
        if (opt && opt.value) value.append(flag(opt.value));
        const t = document.createElement('span'); t.textContent = opt ? opt.text : ''; value.append(t);
        for (const it of items) it.setAttribute('aria-selected', String(it.dataset.value === select.value));
      };
      const highlight = (it) => {
        for (const x of items) x.classList.remove('active');
        if (!it) { active = -1; return; }
        it.classList.add('active');
        active = items.indexOf(it);
        search.setAttribute('aria-activedescendant', it.id);
        it.scrollIntoView({ block: 'nearest' });
      };
      const open = () => {
        pop.hidden = false; button.setAttribute('aria-expanded', 'true');
        search.value = ''; for (const it of items) it.hidden = false;
        highlight(items.find((it) => it.dataset.value === select.value) || items[0]);
        search.focus();
      };
      const close = (focus) => { pop.hidden = true; button.setAttribute('aria-expanded', 'false'); if (focus) button.focus(); };
      const choose = (it) => { if (!it) return; select.value = it.dataset.value; select.dispatchEvent(new Event('change', { bubbles: true })); render(); close(true); };
      button.addEventListener('click', () => (pop.hidden ? open() : close(false)));
      search.addEventListener('input', () => {
        const q = fold(search.value.trim());
        for (const it of items) it.hidden = q !== '' && !it.dataset.search.includes(q);
        highlight(visible()[0]);
      });
      search.addEventListener('keydown', (e) => {
        const vis = visible();
        const pos = vis.indexOf(items[active]);
        if (e.key === 'ArrowDown') { e.preventDefault(); highlight(vis[Math.min(pos + 1, vis.length - 1)]); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(vis[Math.max(pos - 1, 0)]); }
        else if (e.key === 'Enter') { e.preventDefault(); choose(items[active]); }
        else if (e.key === 'Escape') { e.preventDefault(); close(true); }
        else if (e.key === 'Tab') close(false);
      });
      list.addEventListener('click', (e) => { const it = e.target.closest('.combo-item'); if (it) choose(it); });
      list.addEventListener('mousemove', (e) => { const it = e.target.closest('.combo-item'); if (it && items.indexOf(it) !== active) highlight(it); });
      document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(false); });
      select.classList.add('combo-native');
      select.tabIndex = -1;
      select.setAttribute('aria-hidden', 'true');
      select.parentNode.insertBefore(wrap, select);
      wrap.append(button, pop, select);
      render();
    }

    // Senha: mostrar/ocultar
    for (const btn of $$('[data-reveal]', root)) {
      const input = document.getElementById(btn.dataset.reveal);
      if (!input) continue;
      btn.hidden = false;
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', show ? btn.dataset.hide : btn.dataset.show);
        input.focus();
      });
      // Ao enviar, volta a esconder (o navegador não guarda a senha visível no histórico do campo).
      const form = input.closest('form');
      if (form) form.addEventListener('submit', () => { input.type = 'password'; });
    }

    // Senha: força + confirmação
    for (const box of $$('[data-password-meter]', root)) {
      const form = box.closest('form');
      const pw = form && form.querySelector('input[name="password"]');
      const confirm = form && form.querySelector('input[name="passwordConfirm"]');
      if (!pw) continue;
      box.hidden = false;
      const bar = box.querySelector('.meter-fill');
      const status = box.querySelector('.meter-label');
      const rules = $$('[data-rule]', box);
      const mismatch = form.querySelector('[data-mismatch]');
      const labels = JSON.parse(box.getAttribute('data-labels') || '[]');
      const list = box.querySelector('[data-rules]');
      const tests = {
        length: (v) => v.length >= 8,
        case: (v) => /[a-z]/.test(v) && /[A-Z]/.test(v),
        digit: (v) => /[0-9]/.test(v),
        symbol: (v) => /[^A-Za-z0-9]/.test(v),
      };
      const update = () => {
        const v = pw.value;
        let score = 0;
        let missing = 0;
        for (const r of rules) {
          const ok = tests[r.dataset.rule](v);
          // Só aparece o que ainda falta.
          r.hidden = ok;
          if (ok) score++;
          else missing++;
        }
        if (v.length >= 12) score++;
        if (list) list.hidden = !v || missing === 0;
        const minOk = tests.length(v);
        const level = !v ? 0 : !minOk ? 1 : score <= 2 ? 2 : score <= 3 ? 3 : 4;
        box.dataset.level = String(level);
        bar.style.width = (v ? Math.max(score, 1) / (rules.length + 1) * 100 : 0) + '%';
        status.textContent = labels[level] || '';
        if (confirm && mismatch) {
          const bad = confirm.value !== '' && confirm.value !== v;
          mismatch.hidden = !bad;
          confirm.setAttribute('aria-invalid', String(bad));
        }
      };
      pw.addEventListener('input', update);
      if (confirm) confirm.addEventListener('input', update);
      update();
    }
  };
  enhance(document);

  // Planos (/subscribe) no celular: os cards deslizam na horizontal, começando pelo Mensal. Deslizar marca o
  // plano no alternador; tocar no alternador desliza até o card. No computador os dois ficam lado a lado.
  const track = document.querySelector('.pp-intervals');
  const month = document.getElementById('bill-m');
  const year = document.getElementById('bill-y');
  if (track && month && year) {
    const phone = window.matchMedia('(max-width:900px)');
    let moving = 0;
    const slide = () => track.scrollWidth - track.clientWidth;
    const start = () => { track.scrollLeft = 0; (phone.matches ? month : year).checked = true; };
    start();
    phone.addEventListener('change', start);
    const mark = () => {
      if (moving || !phone.matches || slide() < 8) return;
      (track.scrollLeft > slide() / 2 ? year : month).checked = true;
    };
    track.addEventListener('scroll', mark, { passive: true });
    const free = () => { clearTimeout(moving); moving = 0; };
    track.addEventListener('pointerdown', free, { passive: true });
    for (const radio of [month, year]) {
      radio.addEventListener('change', () => {
        if (!phone.matches || slide() < 8) return;
        free();
        moving = setTimeout(() => { moving = 0; mark(); }, 700);
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        track.scrollTo({ left: radio === year ? slide() : 0, behavior: still ? 'auto' : 'smooth' });
      });
    }
  }

  // Entrar sem recarregar a página: na inicial, o painel sai devagar e o formulário de login entra no mesmo
  // lugar (o hero fica). Sem JS, com movimento reduzido ou se algo falhar, o link segue o caminho normal.
  const swapLink = document.querySelector('a[data-swap-login]');
  if (swapLink && window.fetch && window.DOMParser && window.history && history.pushState) {
    swapLink.addEventListener('click', async (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const panel = swapLink.closest('section.panel');
      if (!panel) return;
      e.preventDefault();
      const go = (url) => { window.location.href = url || swapLink.href; };
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const wait = (ms) => new Promise((r) => setTimeout(r, reduce ? 0 : ms));
      panel.classList.add('swap-out');
      panel.setAttribute('aria-busy', 'true');
      try {
        const [res] = await Promise.all([
          fetch(swapLink.href, { credentials: 'same-origin', headers: { accept: 'text/html' } }),
          wait(750),
        ]);
        const url = new URL(res.url);
        if (!res.ok || url.origin !== location.origin || !url.pathname.startsWith('/interaction/')) return go(res.url);
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const next = doc.querySelector('main section.panel');
        if (!next) return go(res.url);
        panel.className = next.className.replace(/\brise\b/g, '') + ' swap-in';
        panel.removeAttribute('aria-labelledby');
        panel.removeAttribute('aria-busy');
        panel.innerHTML = next.innerHTML;
        document.title = doc.title;
        history.pushState({ gpSwap: true }, '', url.pathname + url.search);
        enhance(panel);
        void panel.offsetWidth;
        panel.classList.add('swap-in-go');
        const first = panel.querySelector('input:not([type=hidden])');
        if (first) setTimeout(() => first.focus({ preventScroll: true }), reduce ? 0 : 950);
      } catch (err) { go(); }
    });
    window.addEventListener('popstate', () => window.location.reload());
  }
})();`;
