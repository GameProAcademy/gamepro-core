/**
 * JavaScript das ferramentas dos bônus (/assets/bonus.js). Não traz conteúdo: textos e frases vêm no `data-t` da página,
 * que só sai do servidor para quem já pode abrir o bônus. O que a pessoa preenche fica no `localStorage`.
 */
import { NET_LOGIC } from './net-logic.js';

export const BONUS_JS = String.raw`(() => {
  'use strict';
  const root = document.querySelector('[data-tool]');
  if (!root) return;
  const id = root.getAttribute('data-tool');
  const T = JSON.parse(root.getAttribute('data-t') || '{}');
  const ui = T.ui || {};
  const $ = (s, r) => (r || root).querySelector(s);
  const $$ = (s, r) => Array.from((r || root).querySelectorAll(s));
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (tag === 'button') n.type = 'button';
    return n;
  };
  const KEY = 'gp-bonus-' + id;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  const save = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* sem armazenamento: vale só nesta visita */ } };
  const download = (name, text) => {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const pct = (node, v) => node.style.setProperty('--p', String(Math.max(0, Math.min(100, v))));
  /** Reinicia a entrada suave de um trecho trocado. */
  const enter = (node) => { node.classList.remove('enter'); void node.offsetWidth; node.classList.add('enter'); };
  let toastTimer = 0;
  const toast = (text) => {
    const t = document.querySelector('[data-toast]');
    t.textContent = text;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), 1800);
  };
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast(T.shell.copied + ': ' + text); } catch (e) { /* sem permissão para copiar */ }
  };
  let audio = null;
  const beep = () => {
    try {
      audio = audio || new AudioContext();
      const o = audio.createOscillator();
      const g = audio.createGain();
      g.gain.value = 0.08;
      o.frequency.value = 880;
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.25);
    } catch (e) { /* sem som */ }
  };
  /** A tela não apaga enquanto um cronômetro corre. */
  let lock = null;
  const awake = async (on) => {
    try {
      if (on && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      else if (!on && lock) await lock.release();
    } catch (e) { /* navegador sem esse recurso */ }
  };
  const okKey = (k) => /^([a-z0-9]|mouse[45])$/.test(k);
  const radio = (name) => { const r = $('input[name="' + name + '"]:checked'); return r ? r.value : ''; };
  const setRadio = (name, v) => { for (const r of $$('input[name="' + name + '"]')) r.checked = r.value === v; };

  /** Campo de tecla: o que a pessoa aperta vira o valor. */
  const keyField = (input, changed) => {
    const size = () => input.classList.toggle('is-long', input.value.length > 1);
    const set = (v) => { input.value = v; size(); changed(v); };
    input.placeholder = '+';
    size();
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Escape') { e.preventDefault(); set(''); return; }
      if (e.key.length === 1) { e.preventDefault(); set(e.key.toLowerCase()); }
    });
    // Teclado do celular e colar não passam pelo keydown.
    input.addEventListener('input', () => {
      const v = input.value.trim().toLowerCase();
      set(okKey(v) ? v : v.slice(-1));
    });
    input.addEventListener('mousedown', (e) => {
      if (e.button === 3 || e.button === 4) { e.preventDefault(); set('mouse' + (e.button + 1)); }
    });
    // O botão lateral também volta a página; aqui, não.
    input.addEventListener('mouseup', (e) => { if (e.button > 2) e.preventDefault(); });
  };

  // Tela cheia do navegador
  const full = document.querySelector('[data-full]');
  if (document.fullscreenEnabled) {
    full.hidden = false;
    full.addEventListener('click', () => {
      (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
    });
    document.addEventListener('fullscreenchange', () => {
      const label = full.getAttribute(document.fullscreenElement ? 'data-on' : 'data-off');
      full.setAttribute('aria-label', label);
      full.title = label;
    });
  }
  // Explicação do bônus: abre por cima a cada entrada; o botão "?" abre de novo.
  const guide = document.querySelector('[data-guide]');
  if (guide) {
    const show = () => { if (!guide.open) guide.showModal(); };
    document.querySelector('[data-guide-open]').addEventListener('click', show);
    // Tocar fora do vidro também fecha.
    guide.addEventListener('click', (e) => { if (e.target === guide) guide.close(); });
    // Voltar pelo navegador pode trazer a página pronta da memória: também é uma entrada.
    window.addEventListener('pageshow', (e) => { if (e.persisted) show(); });
    show();
  }
  for (const b of $$('[data-copy]')) b.addEventListener('click', () => copy(b.getAttribute('data-copy')));

  // Abas: setas do teclado e a última aba aberta
  const tabs = $$('[role=tab]');
  const openTab = (t, focus) => {
    for (const x of tabs) {
      const on = x === t;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      const p = document.getElementById(x.getAttribute('aria-controls'));
      p.hidden = !on;
      if (on) enter(p);
    }
    if (focus) t.focus();
    const strip = t.parentElement;
    if (strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: t.offsetLeft - 20, behavior: 'smooth' });
    try { sessionStorage.setItem(KEY + '-tab', t.id); } catch (e) { /* segue sem lembrar */ }
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => { openTab(t); window.scrollTo({ top: 0 }); });
    t.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      openTab(tabs[(i + d + tabs.length) % tabs.length], true);
    });
  });
  if (tabs.length) {
    let last = null;
    try { last = sessionStorage.getItem(KEY + '-tab'); } catch (e) { /* começa na primeira */ }
    const t = tabs.find((x) => x.id === last);
    if (t) openTab(t);
  }

${NET_LOGIC}
  const tools = {
    plan() {
      let s = load();
      let shown = 0;
      let cur = 0;
      let timer = null;
      const box = $('[data-plan]');
      const setup = $('[data-setup]');
      const MIN = { 15: [5, 8, 2], 30: [8, 17, 5], 60: [15, 38, 7] };

      const build = (c) => {
        const themes = ['aim', 'util', 'dec'];
        const rest = themes.filter((x) => x !== c.focus);
        const order = c.focus === 'all' ? themes.concat(themes) : [c.focus, rest[0], c.focus, rest[1], c.focus, c.focus];
        const used = { aim: 0, util: 0, dec: 0 };
        const m = MIN[c.min] || MIN[30];
        const days = [];
        let k = 0;
        for (let d = 1; d <= 30; d++) {
          let text = '';
          let tag = '';
          if (d === 1) { tag = ui.base; text = T.fixed.first; }
          else if (d === 30) { tag = ui.end; text = T.fixed.last; }
          else if (d % 7 === 0) { tag = ui.match; text = T.fixed.match; }
          else {
            const th = order[k++ % order.length];
            tag = ui[th];
            text = T.drills[th][used[th]++ % T.drills[th].length];
          }
          // Partida e envio de demo não cabem num cronômetro: sem minutos.
          const free = d === 1 || d === 30 || d % 7 === 0;
          days.push({
            tag,
            blocks: [
              { name: ui.warm, text: T.warm[(d - 1) % T.warm.length], min: m[0] },
              { name: ui.main, text, min: free ? 0 : m[1] },
              { name: ui.review, text: T.fixed.review, min: m[2] },
            ].map((b) => ({ name: b.name, min: b.min, text: fill(b.text, { map: c.map }) })),
          });
        }
        return days;
      };
      let days = s.cfg ? build(s.cfg) : [];
      const ring = $('.ring');
      const go = $('[data-go]');
      const next = $('[data-next]');
      const stop = () => { if (timer) clearInterval(timer.h); timer = null; awake(false); };
      const isDone = (n) => (s.done || []).includes(n);

      /** O palco: uma etapa por vez. */
      const stage = (i, run) => {
        stop();
        cur = i;
        const day = days[shown - 1];
        const end = i >= day.blocks.length;
        const b = end ? null : day.blocks[i];
        box.classList.toggle('is-end', end);
        $('[data-clock]').textContent = end ? '✓' : b.min ? clock(b.min * 60) : ui.free;
        $('[data-block-name]').textContent = end ? ui.timeUp : b.name;
        $('[data-block-text]').textContent = end ? T.fixed.review : b.text;
        pct(ring, end || !b.min ? 100 : 0);
        $$('[data-blocks] button').forEach((x, j) => {
          x.classList.toggle('is-now', j === i);
          x.classList.toggle('is-past', j < i);
          if (j === i) x.setAttribute('aria-current', 'step'); else x.removeAttribute('aria-current');
        });
        enter($('[data-block-text]'));
        next.hidden = end;
        go.hidden = !end && !b.min;
        go.textContent = end ? (isDone(shown) ? ui.undo : ui.done) : ui.start;
        next.classList.toggle('ghost', !go.hidden);
        if (run && b && b.min) start(b);
      };
      const start = (b) => {
        const t = { left: b.min * 60, at: Date.now(), on: true, h: 0 };
        const now = () => (t.on ? t.left - (Date.now() - t.at) / 1000 : t.left);
        const tick = () => {
          const n = now();
          if (n <= 0) { beep(); stage(cur + 1, true); return; }
          $('[data-clock]').textContent = clock(Math.ceil(n));
          pct(ring, 100 - (n / (b.min * 60)) * 100);
        };
        t.toggle = () => {
          t.left = now();
          t.at = Date.now();
          t.on = !t.on;
          go.textContent = t.on ? ui.pause : ui.resume;
          awake(t.on);
        };
        t.h = setInterval(tick, 250);
        timer = t;
        go.textContent = ui.pause;
        awake(true);
        tick();
      };
      const toggleDay = () => {
        const was = shown;
        const on = !isDone(was);
        s.done = on ? (s.done || []).concat(was) : s.done.filter((n) => n !== was);
        save(s);
        if (on) { toast(fill(ui.dayDone, { n: was })); shown = 0; }
        draw();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };

      const draw = () => {
        setup.hidden = !!s.cfg;
        box.hidden = !s.cfg;
        if (!s.cfg) { stop(); enter(setup); return; }
        const done = s.done || [];
        const following = days.findIndex((_, i) => !done.includes(i + 1)) + 1;
        if (!shown) shown = following || 30;
        const day = days[shown - 1];
        $('[data-day]').textContent = fill(ui.day, { n: shown });
        $('[data-tag]').textContent = day.tag;
        $('[data-progress]').textContent = fill(ui.progress, { n: done.length });
        pct($('[data-bar]'), (done.length / 30) * 100);
        $('[data-finished]').hidden = !!following;
        $('[data-done]').textContent = isDone(shown) ? ui.undo : ui.done;
        $('[data-blocks]').replaceChildren(...day.blocks.map((b, i) => {
          const li = el('li');
          const x = el('button');
          x.append(el('strong', '', b.name), el('span', '', b.min ? b.min + ' min' : ui.free));
          x.addEventListener('click', () => stage(i, !!timer));
          li.append(x);
          return li;
        }));
        $('[data-days]').replaceChildren(...days.map((d, i) => {
          const n = i + 1;
          const b = el('button', (done.includes(n) ? 'is-done' : '') + (n === shown ? ' is-now' : ''), String(n));
          b.title = d.tag;
          b.setAttribute('aria-label', fill(ui.day, { n }) + ', ' + d.tag + (done.includes(n) ? ' ✓' : ''));
          if (n === shown) b.setAttribute('aria-current', 'true');
          b.addEventListener('click', () => { shown = n; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
          return b;
        }));
        stage(0, false);
      };

      go.addEventListener('click', () => {
        if (timer) timer.toggle();
        else if (cur >= days[shown - 1].blocks.length) toggleDay();
        else stage(cur, true);
      });
      next.addEventListener('click', () => stage(cur + 1, true));
      $('[data-done]').addEventListener('click', toggleDay);
      $('[data-again]').addEventListener('click', () => {
        if ((s.done || []).length && !window.confirm(ui.sure)) return;
        s = {}; shown = 0; save(s); draw();
      });
      setup.addEventListener('submit', (e) => {
        e.preventDefault();
        s = { cfg: { min: Number(radio('min')), focus: radio('focus'), map: radio('map') }, done: [] };
        days = build(s.cfg);
        shown = 0;
        save(s);
        draw();
        enter(box);
        window.scrollTo({ top: 0 });
      });
      draw();
    },

    config() {
      const s = load();
      const fields = ['dpi', 'sens', 'cap', 'k6', 'k7', 'k8', 'k10', 'before', 'after'];
      const val = (k) => $('#bt-' + k).value.trim();
      const num = (k) => { const n = Number(val(k)); return Number.isFinite(n) && n > 0 ? n : 0; };
      for (const k of fields) if (s[k] !== undefined) $('#bt-' + k).value = s[k];
      if (s.tier) setRadio('tier', s.tier);
      const nf = (n, d) => n.toLocaleString(document.documentElement.lang, { maximumFractionDigits: d });
      const files = {};
      const update = () => {
        for (const k of fields) s[k] = val(k);
        s.tier = radio('tier');
        save(s);
        for (const t of $$('[data-tier]')) t.hidden = t.getAttribute('data-tier') !== s.tier;
        const e = num('dpi') * num('sens');
        // CS2: 0,022 grau por contagem do mouse.
        $('[data-edpi]').textContent = e ? nf(e, 1) : '–';
        $('[data-cm]').textContent = e ? nf((360 / (0.022 * e)) * 2.54, 1) + ' cm' : '–';
        const bad = [];
        const lines = ['// GamePro - gamepro_settings.cfg'];
        if (num('sens')) lines.push('sensitivity ' + num('sens'));
        if (val('cap') !== '') lines.push('fps_max ' + Math.round(num('cap')));
        for (const k of ['k6', 'k7', 'k8', 'k10']) {
          const v = val(k).toLowerCase();
          if (!v) continue;
          if (okKey(v)) lines.push('bind "' + v + '" "slot' + k.slice(1) + '"');
          else bad.push(v);
        }
        files.personal = ['gamepro_settings.cfg', lines.join('\n') + '\n'];
        files.practice = ['gamepro_practice.cfg', T.practice];
        $('[data-key-out]').textContent = bad.length ? fill(ui.badKey, { k: bad.join(', ') }) : '';
        for (const k of Object.keys(files)) $('[data-src="' + k + '"]').textContent = files[k][1];
        const b = num('before');
        const a = num('after');
        const d = b && a ? Math.round(((a - b) / b) * 100) : null;
        const out = $('[data-fps-out]');
        out.textContent = d === null ? '' : d === 0 ? ui.same : fill(d > 0 ? ui.better : ui.worse, { n: Math.abs(d) });
        out.classList.toggle('is-bad', d !== null && d < 0);
        const vs = $('[data-versus]');
        vs.hidden = d === null;
        const [x, y] = $$('.bar', vs);
        pct(x, (b / Math.max(a, b, 1)) * 100);
        pct(y, (a / Math.max(a, b, 1)) * 100);
      };
      for (const k of fields) {
        const i = $('#bt-' + k);
        if (i.hasAttribute('data-key')) keyField(i, update);
        else i.addEventListener('input', update);
      }
      for (const r of $$('input[name=tier]')) r.addEventListener('change', () => { update(); enter($('[data-tier="' + s.tier + '"]')); });
      for (const b of $$('[data-file]')) b.addEventListener('click', () => download.apply(null, files[b.getAttribute('data-file')]));
      const list = $$('[data-check]');
      const count = () => pct($('[data-check-bar]'), (list.filter((c) => c.checked).length / list.length) * 100);
      for (const c of list) {
        c.checked = (s.checks || []).includes(c.getAttribute('data-check'));
        c.addEventListener('change', () => {
          s.checks = list.filter((x) => x.checked).map((x) => x.getAttribute('data-check'));
          save(s);
          count();
        });
      }
      count();
      update();
    },

    calls() {
      const s = load();
      s.keys = s.keys || {};
      if (s.lang && $('input[name=lang][value="' + s.lang + '"]')) setRadio('lang', s.lang);
      let lang = radio('lang');
      let view = 'all';
      const fold = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const all = T.groups.flatMap((g, gi) => g.lines.map((x, i) => ({ id: gi + '.' + i, group: gi, me: x.me, to: x.to })));
      const starred = () => all.filter((x) => x.id in s.keys);
      const binds = () => starred().filter((x) => okKey(s.keys[x.id]))
        .map((x) => 'bind "' + s.keys[x.id] + '" "say_team ' + x.to[lang].replace(/[";\\]/g, '') + '"');
      const query = $('#bt-q');

      const chips = () => {
        const items = [['all', ui.all]].concat(T.groups.map((g, i) => [String(i), g.title]), [['binds', '★ ' + ui.binds + ' ' + (starred().length || '')]]);
        $('[data-chips]').replaceChildren(...items.map(([v, label]) => {
          const b = el('button', v === 'binds' ? 'is-star' : '', label.trim());
          b.setAttribute('aria-pressed', String(v === view));
          b.addEventListener('click', () => { view = v; if (v !== 'all') query.value = ''; draw(); });
          return b;
        }));
      };
      const say = (text, b) => {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = T.speech[lang];
        const v = speechSynthesis.getVoices();
        u.voice = v.find((y) => y.lang === u.lang) || v.find((y) => y.lang.slice(0, 2) === u.lang.slice(0, 2)) || null;
        u.onend = u.onerror = () => b.classList.remove('is-on');
        speechSynthesis.cancel();
        b.classList.add('is-on');
        speechSynthesis.speak(u);
      };
      const line = (x) => {
        const row = el('div', 'line');
        const text = x.to[lang];
        const main = el('button', 'line-main');
        main.append(el('strong', '', text), el('span', '', x.me));
        main.firstChild.lang = lang;
        main.addEventListener('click', () => copy(text));
        row.append(main);
        if ('speechSynthesis' in window) {
          const hear = el('button', 'icon-btn', '▶');
          hear.setAttribute('aria-label', ui.hear + ': ' + text);
          hear.addEventListener('click', () => say(text, hear));
          row.append(hear);
        }
        const star = el('button', 'icon-btn is-star');
        const paint = () => {
          const on = x.id in s.keys;
          star.textContent = on ? '★' : '☆';
          star.setAttribute('aria-pressed', String(on));
        };
        star.setAttribute('aria-label', ui.fav + ': ' + x.me);
        star.addEventListener('click', () => {
          if (x.id in s.keys) delete s.keys[x.id]; else s.keys[x.id] = '';
          save(s);
          paint();
          chips();
        });
        paint();
        row.append(star);
        return row;
      };
      const ready = () => { $('[data-binds-out]').hidden = !binds().length; };
      const drawBinds = () => {
        const list = starred();
        $('[data-binds]').replaceChildren(...(list.length ? list.map((x) => {
          const row = el('div', 'bind');
          const label = el('label', 'key');
          const input = el('input');
          input.maxLength = 6;
          input.value = s.keys[x.id];
          input.autocomplete = 'off';
          input.setAttribute('aria-label', ui.key + ': ' + x.to[lang]);
          keyField(input, (v) => { s.keys[x.id] = okKey(v) ? v : ''; input.value = s.keys[x.id]; input.classList.toggle('is-long', input.value.length > 1); save(s); ready(); });
          label.append(input);
          const text = el('div');
          text.append(el('strong', '', x.to[lang]), el('span', '', x.me));
          const rm = el('button', 'icon-btn', '×');
          rm.setAttribute('aria-label', ui.remove + ': ' + x.me);
          rm.addEventListener('click', () => { delete s.keys[x.id]; save(s); draw(); });
          row.append(label, text, rm);
          return row;
        }) : [el('p', 'empty', ui.empty)]));
        ready();
      };
      const draw = () => {
        chips();
        const showBinds = view === 'binds';
        $('[data-binds-view]').hidden = !showBinds;
        $('[data-tip]').hidden = showBinds;
        const box = $('[data-lines]');
        box.hidden = showBinds;
        if (showBinds) { drawBinds(); enter($('[data-binds-view]')); return; }
        const q = fold(query.value.trim());
        const out = [];
        T.groups.forEach((g, gi) => {
          if (view !== 'all' && view !== String(gi)) return;
          const lines = all.filter((x) => x.group === gi && (!q || fold(g.title + ' ' + x.me + ' ' + x.to[lang]).includes(q)));
          if (!lines.length) return;
          const sec = el('section', 'group');
          const grid = el('div', 'lines');
          grid.append(...lines.map(line));
          sec.append(el('h2', '', g.title), grid);
          out.push(sec);
        });
        box.replaceChildren(...(out.length ? out : [el('p', 'empty', ui.none)]));
        enter(box);
      };
      for (const r of $$('input[name=lang]')) r.addEventListener('change', () => { lang = s.lang = radio('lang'); save(s); draw(); });
      query.addEventListener('input', () => { view = 'all'; draw(); });
      $('[data-binds-file]').addEventListener('click', () => download('gamepro_calls.cfg', '// GamePro - gamepro_calls.cfg\n' + binds().join('\n') + '\n'));
      draw();
    },

    tilt() {
      const s = load();
      s.log = s.log || [];
      const today = (d) => new Date(d).toDateString() === new Date().toDateString();
      const loss = $('#bt-loss');
      const games = $('#bt-games');
      if (s.loss) loss.textContent = s.loss;
      if (s.games) games.textContent = s.games;

      const pre = $$('[data-pre]');
      // O checklist vale para o dia: amanhã começa vazio.
      if (s.pre && today(s.preAt)) pre.forEach((c, i) => { c.checked = s.pre.includes(i); });
      const verdict = () => {
        const n = pre.filter((c) => c.checked).length;
        const v = $('[data-verdict]');
        const level = n === pre.length ? 'is-go' : n >= 3 ? 'is-almost' : 'is-wait';
        v.textContent = n === 0 ? '' : n === pre.length ? ui.go : n >= 3 ? ui.almost : ui.wait;
        $('.ready-side').className = 'ready-side ' + level;
        $('[data-ready]').textContent = n + '/' + pre.length;
        pct($('.ready-side .ring'), (n / pre.length) * 100);
      };
      const keep = () => {
        s.pre = pre.map((c, i) => (c.checked ? i : -1)).filter((i) => i >= 0);
        s.preAt = Date.now();
        save(s);
        verdict();
      };
      pre.forEach((c) => c.addEventListener('change', keep));
      $('[data-pre-reset]').addEventListener('click', () => { pre.forEach((c) => { c.checked = false; }); keep(); });

      const dialog = $('[data-stop]');
      let pause = 0;
      const endPause = () => { clearInterval(pause); pause = 0; awake(false); };
      $('[data-break]').addEventListener('click', () => {
        endPause();
        awake(true);
        const end = Date.now() + 600000;
        const out = $('[data-break-out]');
        const tick = () => {
          const left = (end - Date.now()) / 1000;
          pct($('.ring', dialog), 100 - left / 6);
          if (left <= 0) { endPause(); beep(); out.textContent = '0:00'; toast(ui.breakDone); return; }
          out.textContent = clock(Math.ceil(left));
        };
        pause = setInterval(tick, 250);
        tick();
      });
      $('[data-close]').addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => { endPause(); $('[data-break-out]').textContent = '10:00'; pct($('.ring', dialog), 0); });

      const draw = (logged) => {
        const day = s.log.filter((x) => today(x.at));
        let streak = 0;
        for (let i = day.length - 1; i >= 0 && day[i].r === 'loss'; i--) streak++;
        const hit = streak >= Number(loss.textContent) || day.length >= Number(games.textContent);
        $('[data-games]').textContent = day.length + '/' + games.textContent;
        $('[data-streak]').textContent = streak + '/' + loss.textContent;
        $('[data-streak-box]').classList.toggle('is-hot', streak > 0);
        if (logged && hit && !dialog.open) dialog.showModal();

        const box = $('[data-history]');
        box.replaceChildren();
        if (!s.log.length) { box.append(el('p', 'empty', ui.empty)); return; }
        const win = (l) => Math.round((l.filter((x) => x.r === 'win').length / l.length) * 100);
        const rate = (l) => fill(ui.rate, { w: win(l), n: l.length });
        const form = el('div', 'form-strip');
        form.setAttribute('aria-hidden', 'true');
        for (const x of s.log.slice(-20)) form.append(el('i', 'is-' + x.r));
        const moods = el('div', 'moods');
        for (const m of ['calm', 'normal', 'angry']) {
          const l = s.log.filter((x) => x.m === m);
          const c = el('div');
          const bar = el('div', 'bar');
          bar.append(el('i'));
          pct(bar, l.length ? win(l) : 0);
          c.append(el('strong', '', ui[m]), bar, el('span', '', l.length ? rate(l) : '–'));
          moods.append(c);
        }
        const list = el('ul', 'entries');
        s.log.slice(-20).reverse().forEach((x) => {
          const li = el('li', 'is-' + x.r);
          const rm = el('button', 'icon-btn', '×');
          rm.setAttribute('aria-label', ui.remove);
          rm.addEventListener('click', () => { s.log.splice(s.log.indexOf(x), 1); save(s); draw(); });
          li.append(el('time', '', new Date(x.at).toLocaleDateString(T.locale, { day: '2-digit', month: '2-digit' })),
            el('strong', '', ui[x.r]), el('span', '', x.t || ui[x.m]), rm);
          list.append(li);
        });
        const wipe = el('button', 'link', ui.erase);
        wipe.addEventListener('click', () => { if (window.confirm(ui.sure)) { s.log = []; save(s); draw(); } });
        box.append(el('p', 'result', rate(s.log)), form, moods, el('p', 'note', ui.few), el('h3', '', ui.last), list, wipe);
      };
      for (const b of $$('[data-step]'))
        b.addEventListener('click', () => {
          const o = document.getElementById(b.getAttribute('data-for'));
          const v = Math.max(1, Math.min(Number(o.getAttribute('data-max')), Number(o.textContent) + Number(b.getAttribute('data-step'))));
          o.textContent = v;
          s[o === loss ? 'loss' : 'games'] = String(v);
          save(s);
          draw();
        });
      for (const b of $$('[data-log]'))
        b.addEventListener('click', () => {
          s.log.push({ at: Date.now(), r: b.getAttribute('data-log'), m: radio('mood'), t: $('#bt-learn').value.trim() });
          if (s.log.length > 500) s.log.splice(0, s.log.length - 500);
          $('#bt-learn').value = '';
          save(s);
          toast(ui.logged);
          draw(true);
        });
      verdict();
      draw();
    },
    net() {
      const s = load();
      s.r = s.r || {};
      const COUNT = 150;
      const GAP = 200;
      const LATE = 2000;
      const level = (r) => ui['l' + netLevel(r)];
      const nf = (n) => n.toLocaleString(T.locale, { maximumFractionDigits: 1 });
      const numbers = (r) => [[ui.ms, nf(r.ms) + ' ms'], [ui.jit, nf(r.jit) + ' ms'], [ui.drops, nf(r.drops)]];
      if (s.link) setRadio('link', s.link);
      const link = () => radio('link');
      /** Testes da ligação escolhida. O resultado no cabo vale para as duas. */
      const list = () => (link() === 'cable'
        ? [['cable.alone', ui.nameAlone, ui.howAlone], ['cable.busy', ui.nameBusy, ui.howBusy]]
        : [['wifi.alone', ui.nameAlone, ui.howAlone], ['cable.alone', ui.nameCable, ui.howCable], ['wifi.busy', ui.nameBusy, ui.howBusy]]);
      const firstOpen = () => Math.max(0, list().findIndex((x) => !s.r[x[0]]));
      let cur = firstOpen();
      let shown = '';
      let run = null;
      const go = $('[data-go]');
      const again = $('[data-again]');
      const ring = $('.net-stage .ring');
      const live = $('[data-live]');
      const how = $('[data-how]');
      const bars = $('[data-bars]');

      const probe = async (url) => {
        const c = new AbortController();
        const k = setTimeout(() => c.abort(), LATE);
        const t = performance.now();
        try {
          const r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: c.signal });
          return r.ok ? performance.now() - t : null;
        } catch (e) { return null; } finally { clearTimeout(k); }
      };
      /** Abre a ligação antes de medir e confirma quem responde. */
      const target = async () => {
        for (const url of [T.edge, '/health']) {
          let ok = 0;
          for (let i = 0; i < 3; i++) if ((await probe(url)) !== null) ok++;
          if (ok > 1) return url;
        }
        return null;
      };

      const steps = () => {
        $('[data-steps]').replaceChildren(...list().map(([key, name], i) => {
          const li = el('li');
          const b = el('button', i === cur ? 'is-now' : '');
          const r = s.r[key];
          if (i === cur) b.setAttribute('aria-current', 'step');
          b.append(el('strong', '', (i + 1) + '. ' + name), el('span', r ? 'is-l' + netLevel(r) : 'is-todo', r ? level(r) : ui.todo));
          b.addEventListener('click', () => { stop(); cur = i; stage(); });
          li.append(b);
          return li;
        }));
      };
      const stage = (message) => {
        const [key, , text] = list()[cur];
        const r = s.r[key];
        steps();
        if (shown !== key || message) bars.replaceChildren();
        shown = key;
        ring.className = 'ring' + (r ? ' is-l' + netLevel(r) : '');
        pct(ring, r ? 100 : 0);
        live.textContent = r ? level(r) : '30';
        live.classList.toggle('is-word', !!r);
        $('[data-live-sub]').textContent = r ? '' : ui.sec;
        how.textContent = message || (r ? numbers(r).map((x) => x.join(': ')).join(' · ') : text);
        const left = list().findIndex((x) => !s.r[x[0]]);
        go.textContent = !r || message ? ui.start : left < 0 ? ui.see : ui.next;
        go.classList.remove('ghost');
        again.hidden = !r || !!message;
        findings();
      };
      const stop = () => {
        if (!run) return;
        clearInterval(run.h);
        run = null;
        awake(false);
      };
      const start = async () => {
        const me = { h: 0 };
        const key = list()[cur][0];
        const v = [];
        const waiting = [];
        run = me;
        awake(true);
        ring.className = 'ring';
        pct(ring, 0);
        live.textContent = '…';
        live.classList.remove('is-word');
        $('[data-live-sub]').textContent = '';
        how.textContent = ui.running;
        go.textContent = ui.stop;
        go.classList.add('ghost');
        again.hidden = true;
        bars.replaceChildren();
        const url = await target();
        if (run !== me) return;
        if (!url) { stop(); stage(ui.failed); return; }
        $('[data-live-sub]').textContent = 'ms';
        const shoot = () => {
          const i = v.length;
          v.push(null);
          const bar = el('i');
          bars.append(bar);
          waiting.push(probe(url).then((ms) => {
            v[i] = ms;
            if (run !== me) return;
            if (ms !== null) live.textContent = String(Math.round(ms));
            const ok = v.filter((x) => x !== null).sort((a, b) => a - b);
            const med = ok[Math.floor(ok.length / 2)] || 0;
            bar.classList.toggle('is-late', ms === null || ms > med + 50);
            bar.style.setProperty('--h', String(ms === null ? 100 : Math.max(6, Math.min(100, 6 + (ms - ok[0]) / 1.5))));
          }));
          pct(ring, (v.length / COUNT) * 100);
          if (v.length >= COUNT) { clearInterval(me.h); finish(); }
        };
        const finish = async () => {
          await Promise.all(waiting);
          if (run !== me) return;
          stop();
          const r = netSummary(v);
          if (!r) { stage(ui.failed); return; }
          const old = s.r[key];
          s.r[key] = Object.assign(r, { at: Date.now(), edge: url === T.edge, old: old ? { ms: old.ms, jit: old.jit, drops: old.drops } : undefined });
          save(s);
          beep();
          stage();
        };
        me.h = setInterval(shoot, GAP);
      };

      const showTab = (k) => { openTab(document.getElementById('tab-' + k)); window.scrollTo({ top: 0 }); };
      const findings = () => {
        const found = netFindings(s.r, link(), Number(s.ping) || 0);
        $('[data-found]').replaceChildren(...(found.length ? found.map((k) => {
          const f = T.findings[k];
          const box = el('section', 'found is-' + k);
          box.append(el('h3', '', f.title), el('p', '', f.text));
          if (f.fixes.length) {
            const ol = el('ol', 'how');
            ol.append(...f.fixes.map((x) => el('li', '', x)));
            box.append(ol);
          } else {
            const b = el('button', 'btn', ui.next);
            b.addEventListener('click', () => {
              cur = list().findIndex((x) => x[0] === (k === 'needCable' ? 'cable.alone' : link() + '.busy'));
              stage();
              showTab('test');
            });
            box.append(b);
          }
          return box;
        }) : [el('p', 'lead', ui.noDiag)]));
        $('[data-results]').replaceChildren(...list().filter((x) => s.r[x[0]]).map(([key, name]) => {
          const r = s.r[key];
          const row = el('section', 'net-row');
          const head = el('h3', '', name);
          head.append(el('span', 'is-l' + netLevel(r), level(r)));
          const dl = el('dl');
          const was = r.old ? numbers(r.old) : null;
          numbers(r).forEach(([k, x], i) => {
            const d = el('div');
            d.append(el('dt', '', k), el('dd', '', x));
            if (was) d.append(el('dd', 'was', ui.before + ': ' + was[i][1]));
            dl.append(d);
          });
          row.append(head, dl);
          return row;
        }));
        const c = s.r['cable.alone'];
        const bad = !!c && netLevel(c) > 0;
        $('[data-isp-lead]').textContent = !c ? ui.ispEmpty : bad ? ui.ispLead : ui.ispFine;
        $('[data-isp]').hidden = !bad;
        if (bad) {
          $('[data-isp-text]').textContent = fill(ui.ispText, {
            date: new Date(c.at).toLocaleString(T.locale, { dateStyle: 'long', timeStyle: 'short' }),
            ms: nf(c.ms), jit: nf(c.jit), drops: nf(c.drops),
          });
        }
      };

      go.addEventListener('click', () => {
        if (run) { stop(); stage(); return; }
        if (go.textContent === ui.start) { start(); return; }
        const left = list().findIndex((x) => !s.r[x[0]]);
        if (left < 0) { showTab('diag'); return; }
        cur = left;
        stage();
      });
      again.addEventListener('click', start);
      // Aba escondida: o navegador atrasa o relógio e a medida sairia errada.
      document.addEventListener('visibilitychange', () => { if (document.hidden && run) { stop(); stage(ui.hidden); } });
      for (const t of tabs) t.addEventListener('click', () => { if (run && t.id !== 'tab-test') { stop(); stage(); } });
      for (const r of $$('input[name=link]')) r.addEventListener('change', () => { stop(); s.link = link(); save(s); cur = firstOpen(); stage(); });
      const ping = $('#bt-ping');
      if (s.ping) ping.value = s.ping;
      ping.addEventListener('input', () => { s.ping = ping.value; save(s); findings(); });
      const copyBtn = $('[data-isp-copy]');
      copyBtn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText($('[data-isp-text]').textContent); toast(T.shell.copied); } catch (e) { /* sem permissão para copiar */ }
      });
      const game = $$('[data-game]');
      for (const c of game) {
        c.checked = (s.game || []).includes(c.getAttribute('data-game'));
        c.addEventListener('change', () => { s.game = game.filter((x) => x.checked).map((x) => x.getAttribute('data-game')); save(s); });
      }
      stage();
    },
  };
  tools[id]();
  document.documentElement.classList.add('is-ready');
})();
`;
