/**
 * JavaScript das ferramentas dos bônus (/assets/bonus.js). Não traz conteúdo: textos e frases vêm no `data-t` da página,
 * que só sai do servidor para quem já pode abrir o bônus. O que a pessoa preenche fica no `localStorage`.
 */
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
  const okKey = (k) => /^([a-z0-9]|mouse[45])$/.test(k);

  const tools = {
    plan() {
      let s = load();
      let shown = 0;
      let timer = null;
      const box = $('[data-plan]');
      const setup = $('[data-setup]').closest('section');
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
          let name = ui.main;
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
              { name, text, min: free ? 0 : m[1] },
              { name: ui.review, text: T.fixed.review, min: m[2] },
            ].map((b) => ({ name: b.name, min: b.min, text: fill(b.text, { map: c.map }) })),
          });
        }
        return days;
      };
      const stop = () => { if (timer) clearInterval(timer.h); timer = null; };

      const draw = () => {
        setup.hidden = !!s.cfg;
        box.hidden = !s.cfg;
        box.replaceChildren();
        if (!s.cfg) return;
        const days = build(s.cfg);
        const done = new Set(s.done || []);
        const next = days.findIndex((_, i) => !done.has(i + 1)) + 1;
        if (!shown) shown = next || 30;
        const day = days[shown - 1];

        const head = el('div', 'bt-progress');
        const p = el('progress');
        p.max = 30; p.value = done.size;
        p.setAttribute('aria-label', fill(ui.progress, { n: done.size }));
        head.append(el('strong', '', fill(ui.progress, { n: done.size })), p,
          el('span', 'hint', [s.cfg.min + ' min', s.cfg.focus === 'all' ? ui.balanced : ui[s.cfg.focus], s.cfg.map].join(' · ')));
        if (!next) head.append(el('p', 'bt-verdict is-go', ui.finished));

        const c = el('section', 'card-block bt-card bt-day');
        const h = el('div', 'bt-day-head');
        h.append(el('h2', '', fill(ui.day, { n: shown })), el('span', 'badge badge-ok', day.tag));
        const list = el('ol', 'bt-blocks');
        day.blocks.forEach((b, i) => {
          const li = el('li');
          li.dataset.block = String(i);
          const top = el('div', 'bt-block-head');
          top.append(el('strong', '', b.name));
          if (b.min) top.append(el('span', 'bt-min', b.min + ' min'));
          li.append(top, el('p', '', b.text));
          list.append(li);
        });
        const out = el('p', 'bt-big');
        out.setAttribute('role', 'timer');
        const acts = el('div', 'bt-actions');
        const go = el('button', 'btn btn-ghost', ui.start);
        go.type = 'button';
        const skip = el('button', 'btn btn-ghost', ui.next);
        skip.type = 'button';
        skip.hidden = true;
        const end = el('button', 'btn', done.has(shown) ? ui.undo : ui.done);
        end.type = 'button';

        const mark = (i) => $$('li', list).forEach((li, j) => li.classList.toggle('is-now', j === i));
        const begin = (i) => {
          while (i < day.blocks.length && !day.blocks[i].min) i++;
          stop();
          mark(i);
          if (i >= day.blocks.length) {
            out.textContent = ui.timeUp;
            go.textContent = ui.start;
            skip.hidden = true;
            return;
          }
          const t = { i, left: day.blocks[i].min * 60, at: Date.now(), on: true, h: 0 };
          const now = () => (t.on ? t.left - (Date.now() - t.at) / 1000 : t.left);
          const tick = () => {
            const n = now();
            if (n <= 0) { beep(); begin(t.i + 1); return; }
            out.textContent = clock(Math.ceil(n));
          };
          t.toggle = () => {
            t.left = now();
            t.at = Date.now();
            t.on = !t.on;
            go.textContent = t.on ? ui.pause : ui.resume;
          };
          t.h = setInterval(tick, 250);
          timer = t;
          go.textContent = ui.pause;
          skip.hidden = false;
          tick();
        };
        go.addEventListener('click', () => (timer ? timer.toggle() : begin(0)));
        skip.addEventListener('click', () => timer && begin(timer.i + 1));
        end.addEventListener('click', () => {
          stop();
          if (done.has(shown)) done.delete(shown);
          else done.add(shown);
          const was = shown;
          s.done = Array.from(done);
          save(s);
          shown = done.has(was) ? 0 : was;
          draw();
        });
        acts.append(go, skip, end);
        c.append(h, list, out, acts);

        const all = el('section', 'card-block bt-card');
        const grid = el('div', 'bt-days');
        days.forEach((d, i) => {
          const b = el('button', 'bt-dot' + (done.has(i + 1) ? ' is-done' : '') + (i + 1 === shown ? ' is-now' : ''), String(i + 1));
          b.type = 'button';
          b.title = d.tag;
          b.setAttribute('aria-label', fill(ui.day, { n: i + 1 }) + ', ' + d.tag + (done.has(i + 1) ? ' ✓' : ''));
          if (i + 1 === shown) b.setAttribute('aria-current', 'true');
          b.addEventListener('click', () => { stop(); shown = i + 1; draw(); });
          grid.append(b);
        });
        const again = el('button', 'btn btn-ghost', ui.restart);
        again.type = 'button';
        again.addEventListener('click', () => {
          if (done.size && !window.confirm(ui.sure)) return;
          stop();
          s = {}; shown = 0; save(s); draw();
        });
        all.append(el('h2', '', ui.all), grid, again);
        box.append(head, c, all);
      };
      $('[data-setup]').addEventListener('submit', (e) => {
        e.preventDefault();
        s = { cfg: { min: Number($('#bt-min').value), focus: $('#bt-focus').value, map: $('#bt-map').value }, done: [] };
        shown = 0;
        save(s);
        draw();
      });
      draw();
    },

    config() {
      const s = load();
      const fields = ['tier', 'dpi', 'sens', 'cap', 'k6', 'k7', 'k8', 'k10', 'before', 'after'];
      const val = (k) => $('#bt-' + k).value.trim();
      const num = (k) => { const n = Number(val(k)); return Number.isFinite(n) && n > 0 ? n : 0; };
      for (const k of fields) if (s[k] !== undefined) $('#bt-' + k).value = s[k];
      const nf = (n, d) => n.toLocaleString(document.documentElement.lang, { maximumFractionDigits: d });
      const files = {};
      const update = () => {
        for (const k of fields) s[k] = val(k);
        save(s);
        for (const t of $$('[data-tier]')) t.hidden = t.getAttribute('data-tier') !== s.tier;
        const e = num('dpi') * num('sens');
        // CS2: 0,022 grau por contagem do mouse.
        $('[data-sens-out]').textContent = e ? 'eDPI ' + nf(e, 1) + ' · ' + nf((360 / (0.022 * e)) * 2.54, 1) + ' cm ' + ui.turn : '';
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
        $('[data-fps-out]').textContent = d === null ? '' : d === 0 ? ui.same : fill(d > 0 ? ui.better : ui.worse, { n: Math.abs(d) });
      };
      for (const k of fields) $('#bt-' + k).addEventListener('input', update);
      for (const b of $$('[data-file]')) b.addEventListener('click', () => download.apply(null, files[b.getAttribute('data-file')]));
      for (const c of $$('[data-check]')) {
        const i = c.getAttribute('data-check');
        c.checked = (s.checks || []).includes(i);
        c.addEventListener('change', () => {
          s.checks = $$('[data-check]').filter((x) => x.checked).map((x) => x.getAttribute('data-check'));
          save(s);
        });
      }
      update();
    },

    calls() {
      const s = load();
      s.keys = s.keys || {};
      const lang = $('#bt-lang');
      if (s.lang && $$('option', lang).some((o) => o.value === s.lang)) lang.value = s.lang;
      const fold = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const all = T.groups.flatMap((g, gi) => g.lines.map((x, i) => ({ id: gi + '.' + i, group: gi, me: x.me, to: x.to })));
      const starred = () => all.filter((x) => x.id in s.keys);
      const files = () => starred().filter((x) => okKey(s.keys[x.id]))
        .map((x) => 'bind "' + s.keys[x.id] + '" "say_team ' + x.to[lang.value].replace(/[";\\]/g, '') + '"');
      const drawBinds = () => {
        const box = $('[data-binds]');
        box.replaceChildren();
        const list = starred();
        if (!list.length) box.append(el('p', 'hint', ui.empty));
        for (const x of list) {
          const row = el('label', 'bt-bind');
          const input = el('input');
          input.maxLength = 6;
          input.value = s.keys[x.id];
          input.placeholder = ui.key;
          input.autocomplete = 'off';
          input.addEventListener('input', () => {
            s.keys[x.id] = input.value.trim().toLowerCase();
            save(s);
            $('[data-binds-file]').hidden = !files().length;
          });
          row.append(input, el('span', '', x.to[lang.value]));
          box.append(row);
        }
        $('[data-binds-file]').hidden = !files().length;
      };
      const draw = () => {
        s.lang = lang.value;
        save(s);
        const q = fold($('#bt-q').value.trim());
        const box = $('[data-lines]');
        box.replaceChildren();
        T.groups.forEach((g, gi) => {
          const lines = all.filter((x) => x.group === gi && (!q || fold(g.title + ' ' + x.me + ' ' + x.to[lang.value]).includes(q)));
          if (!lines.length) return;
          const sec = el('section', 'bt-group');
          const grid = el('div', 'bt-lines');
          for (const x of lines) {
            const row = el('div', 'bt-line');
            const text = x.to[lang.value];
            const copy = el('button', 'bt-copy');
            copy.type = 'button';
            copy.append(el('strong', '', text), el('span', '', x.me));
            copy.firstChild.lang = lang.value;
            copy.addEventListener('click', async () => {
              try {
                await navigator.clipboard.writeText(text);
                copy.lastChild.textContent = ui.copied;
                $('[data-say]').textContent = ui.copied;
                setTimeout(() => { copy.lastChild.textContent = x.me; }, 1200);
              } catch (e) { /* sem permissão para copiar */ }
            });
            row.append(copy);
            if ('speechSynthesis' in window) {
              const hear = el('button', 'bt-ic', '▶');
              hear.type = 'button';
              hear.setAttribute('aria-label', ui.hear + ': ' + text);
              hear.addEventListener('click', () => {
                const u = new SpeechSynthesisUtterance(text);
                u.lang = T.speech[lang.value];
                const v = speechSynthesis.getVoices();
                u.voice = v.find((y) => y.lang === u.lang) || v.find((y) => y.lang.slice(0, 2) === u.lang.slice(0, 2)) || null;
                speechSynthesis.cancel();
                speechSynthesis.speak(u);
              });
              row.append(hear);
            }
            const star = el('button', 'bt-ic', x.id in s.keys ? '★' : '☆');
            star.type = 'button';
            star.setAttribute('aria-label', ui.fav + ': ' + x.me);
            star.setAttribute('aria-pressed', String(x.id in s.keys));
            star.addEventListener('click', () => {
              if (x.id in s.keys) delete s.keys[x.id];
              else s.keys[x.id] = '';
              const on = x.id in s.keys;
              star.textContent = on ? '★' : '☆';
              star.setAttribute('aria-pressed', String(on));
              save(s);
              drawBinds();
            });
            row.append(star);
            grid.append(row);
          }
          sec.append(el('h2', '', g.title), grid);
          box.append(sec);
        });
        if (!box.childNodes.length) box.append(el('p', 'hint', ui.none));
        drawBinds();
      };
      lang.addEventListener('change', draw);
      $('#bt-q').addEventListener('input', draw);
      $('[data-binds-file]').addEventListener('click', () => download('gamepro_calls.cfg', '// GamePro - gamepro_calls.cfg\n' + files().join('\n') + '\n'));
      draw();
    },

    tilt() {
      const s = load();
      s.log = s.log || [];
      const today = (d) => new Date(d).toDateString() === new Date().toDateString();
      if (s.loss) $('#bt-loss').value = s.loss;
      if (s.games) $('#bt-games').value = s.games;

      const pre = $$('[data-pre]');
      // O checklist vale para o dia: amanhã começa vazio.
      if (s.pre && today(s.preAt)) pre.forEach((c, i) => { c.checked = s.pre.includes(i); });
      const verdict = () => {
        const n = pre.filter((c) => c.checked).length;
        const v = $('[data-verdict]');
        v.textContent = n === 0 ? '' : n === pre.length ? ui.go : n >= 3 ? ui.almost : ui.wait;
        v.className = 'bt-verdict ' + (n === pre.length ? 'is-go' : n >= 3 ? 'is-almost' : 'is-wait');
      };
      const keep = () => {
        s.pre = pre.map((c, i) => (c.checked ? i : -1)).filter((i) => i >= 0);
        s.preAt = Date.now();
        save(s);
        verdict();
      };
      pre.forEach((c) => c.addEventListener('change', keep));
      $('[data-pre-reset]').addEventListener('click', () => { pre.forEach((c) => { c.checked = false; }); keep(); });

      let pause = 0;
      $('[data-break]').addEventListener('click', () => {
        clearInterval(pause);
        const end = Date.now() + 600000;
        const out = $('[data-break-out]');
        const tick = () => {
          const left = (end - Date.now()) / 1000;
          if (left <= 0) { clearInterval(pause); beep(); out.textContent = ui.breakDone; return; }
          out.textContent = clock(Math.ceil(left));
        };
        pause = setInterval(tick, 250);
        tick();
      });

      const draw = () => {
        const day = s.log.filter((x) => today(x.at));
        let streak = 0;
        for (let i = day.length - 1; i >= 0 && day[i].r === 'loss'; i--) streak++;
        $('[data-today]').textContent = fill(ui.today, { g: day.length, l: streak });
        $('[data-stop]').hidden = !(streak >= Number($('#bt-loss').value) || day.length >= Number($('#bt-games').value));

        const box = $('[data-history]');
        box.replaceChildren();
        if (!s.log.length) { box.append(el('p', 'hint', ui.empty)); return; }
        const rate = (l) => fill(ui.rate, { w: Math.round((l.filter((x) => x.r === 'win').length / l.length) * 100), n: l.length });
        const stats = el('div', 'bt-moods');
        for (const m of ['calm', 'normal', 'angry']) {
          const l = s.log.filter((x) => x.m === m);
          const c = el('div');
          c.append(el('strong', '', ui[m]), el('span', '', l.length ? rate(l) : '–'));
          stats.append(c);
        }
        const list = el('ul', 'bt-log');
        s.log.slice(-20).reverse().forEach((x) => {
          const li = el('li', 'is-' + x.r);
          const rm = el('button', 'bt-ic', '×');
          rm.type = 'button';
          rm.setAttribute('aria-label', ui.remove);
          rm.addEventListener('click', () => { s.log.splice(s.log.indexOf(x), 1); save(s); draw(); });
          li.append(el('time', '', new Date(x.at).toLocaleDateString(T.locale, { day: '2-digit', month: '2-digit' })),
            el('strong', '', ui[x.r]), el('span', '', x.t || ui[x.m]), rm);
          list.append(li);
        });
        const wipe = el('button', 'btn btn-ghost', ui.erase);
        wipe.type = 'button';
        wipe.addEventListener('click', () => { if (window.confirm(ui.sure)) { s.log = []; save(s); draw(); } });
        box.append(el('p', 'bt-big', rate(s.log)), stats, el('p', 'hint', ui.few), list, wipe);
      };
      for (const k of ['loss', 'games'])
        $('#bt-' + k).addEventListener('change', () => { s[k] = $('#bt-' + k).value; save(s); draw(); });
      for (const b of $$('[data-log]'))
        b.addEventListener('click', () => {
          s.log.push({ at: Date.now(), r: b.getAttribute('data-log'), m: $('#bt-mood').value, t: $('#bt-learn').value.trim() });
          if (s.log.length > 500) s.log.splice(0, s.log.length - 500);
          $('#bt-learn').value = '';
          save(s);
          draw();
        });
      verdict();
      draw();
    },
  };
  tools[id]();
})();
`;
