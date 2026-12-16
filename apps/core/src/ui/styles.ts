import { FONT_FACES } from './fonts.js';

/**
 * Design system GamePro Core — derivado do Visual Game Language (VGL) do CS2 PRO
 * (`cs2-pro-hub/src/styles.css`): mesmos tokens oklch, mesmas fontes (Chakra Petch nos títulos,
 * IBM Plex Sans no texto), raios 8/12 px, verde-lima de ação, CT azul e T dourado só como lados.
 * Servido como arquivo estático (/assets/id.css): a CSP não permite estilos inline.
 */
const TOKENS = `
:root{
  color-scheme:dark;
  --font-display:'Chakra Petch',ui-sans-serif,system-ui,sans-serif;
  --font-sans:'IBM Plex Sans',ui-sans-serif,system-ui,sans-serif;
  --font-mono:ui-monospace,SFMono-Regular,Menlo,monospace;
  --radius-sm:8px;--radius-lg:12px;
  --background:oklch(0.16 0.012 250);
  --background-deep:oklch(0.12 0.012 252);
  --foreground:oklch(0.96 0.004 250);
  --card:oklch(0.205 0.014 252);
  --elevated:oklch(0.25 0.016 252);
  --primary:oklch(0.9 0.19 131);
  --primary-foreground:oklch(0.22 0.05 133);
  --primary-hover:oklch(0.75 0.185 133);
  --muted:oklch(0.27 0.016 252);
  --muted-foreground:oklch(0.72 0.014 252);
  --context:oklch(0.78 0.11 195);
  --destructive:oklch(0.65 0.19 25);
  --success:oklch(0.72 0.15 155);
  --warning:oklch(0.75 0.16 52);
  --side-ct:oklch(0.71 0.14 245);
  --side-t:oklch(0.83 0.14 92);
  --border:oklch(0.3 0.016 252);
  --border-strong:oklch(0.38 0.018 252);
  --input:oklch(0.32 0.016 252);
  --ring:oklch(0.9 0.19 131);
  --gradient-primary:linear-gradient(60deg,#a4ee65 0%,#23ad27 100%);
  --gradient-surface:linear-gradient(160deg,oklch(0.235 0.016 252) 0%,oklch(0.2 0.013 252) 100%);
  --shadow-card:0 1px 0 0 oklch(1 0 0 / 5%) inset,0 1px 2px 0 oklch(0 0 0 / 30%),0 18px 40px -28px oklch(0 0 0 / 70%);
  --shadow-glow:0 0 0 1px oklch(0.9 0.19 131 / 25%),0 18px 50px -20px oklch(0.9 0.19 131 / 35%);
  --content-max:1300px;
}`;

const BASE = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;background:var(--background-deep);color:var(--foreground);font:400 16px/1.55 var(--font-sans);-webkit-font-smoothing:antialiased;overflow-x:hidden}
h1,h2,h3,.display{font-family:var(--font-display);letter-spacing:-0.01em;line-height:1.1;margin:0}
h1{font-size:clamp(28px,3.2vw,44px);font-weight:700}
h2{font-size:clamp(22px,2vw,28px);font-weight:700}
h3{font-size:18px;font-weight:600}
p{margin:0}
a{color:var(--primary);text-underline-offset:3px}
a:hover{color:var(--primary-hover)}
:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.skip{position:absolute;left:12px;top:-60px;z-index:10;background:var(--primary);color:var(--primary-foreground);padding:8px 12px;border-radius:var(--radius-sm);font-weight:600}
.skip:focus{top:12px}`;

const SHELL = `
.backdrop{position:fixed;inset:0;z-index:-1;background:
  radial-gradient(900px 520px at 78% -8%,oklch(0.9 0.19 131 / 10%),transparent 60%),
  radial-gradient(700px 480px at 6% 110%,oklch(0.71 0.14 245 / 12%),transparent 60%),
  var(--background-deep)}
.backdrop::after{content:"";position:absolute;inset:0;background-image:
  linear-gradient(to right,oklch(1 0 0 / 3.5%) 1px,transparent 1px),
  linear-gradient(to bottom,oklch(1 0 0 / 3.5%) 1px,transparent 1px);background-size:44px 44px;
  mask-image:radial-gradient(ellipse at 50% 30%,#000 30%,transparent 80%)}
.topbar{max-width:var(--content-max);margin:0 auto;padding:18px clamp(16px,3vw,40px);display:flex;align-items:center;justify-content:space-between;gap:16px}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:var(--foreground)}
.brand-mark{width:38px;height:38px;flex:none}
.brand-logo{display:block;height:28px;width:auto;flex:none}
.brand-hub{font:600 12px/1 var(--font-sans);letter-spacing:.25em;color:var(--primary)}
.brand-word{font:700 18px/1 var(--font-display);letter-spacing:.14em;text-transform:uppercase}
.brand-word b{color:var(--primary);font-weight:700}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border:1px solid var(--border);border-radius:999px;font:600 11px/1.4 var(--font-display);letter-spacing:.12em;text-transform:uppercase;color:var(--muted-foreground);background:oklch(0.2 0.013 252 / 70%)}
.chip-dot{width:7px;height:7px;border-radius:50%;background:var(--success);box-shadow:0 0 0 3px oklch(0.72 0.15 155 / 20%)}
.apps{display:flex;gap:8px;flex-wrap:wrap}
.split{max-width:var(--content-max);margin:0 auto;padding:8px clamp(16px,3vw,40px) 40px;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(360px,520px);gap:clamp(20px,3vw,40px);align-items:stretch}
.split-state{grid-template-columns:minmax(0,1fr) minmax(0,1.15fr)}
.compact{max-width:var(--content-max);margin:0 auto;padding:8px clamp(16px,3vw,40px) 40px;display:grid;grid-template-columns:minmax(0,1fr);gap:24px}
.footer{max-width:var(--content-max);margin:0 auto;padding:0 clamp(16px,3vw,40px) 28px;color:var(--muted-foreground);font-size:13px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
@media (max-width:1024px){.split{grid-template-columns:minmax(0,1fr)}.split>.panel{order:-1}.split-state{grid-template-columns:minmax(0,1fr)}.hero{min-height:auto}}
@media (max-width:640px){.apps{display:none}.topbar{padding-top:14px}}
.topbar-right{display:flex;align-items:center;gap:8px}
.lang-select{position:relative;flex:none}
.lang-trigger{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 12px;border:1px solid oklch(0.3 0.016 252 / 80%);border-radius:6px;background:oklch(0.205 0.014 252 / 60%);color:var(--foreground);font:500 12px/1 var(--font-sans);white-space:nowrap;cursor:pointer;list-style:none;box-shadow:0 1px 2px 0 rgb(0 0 0 / 5%);user-select:none}
.lang-trigger::-webkit-details-marker{display:none}
.lang-trigger::marker{content:''}
.lang-trigger:focus-visible{outline:none;box-shadow:0 0 0 1px var(--ring)}
.lang-globe{width:14px;height:14px;color:var(--muted-foreground);flex:none}
.lang-value{display:flex;align-items:center;gap:6px}
.lang-chevron{width:16px;height:16px;opacity:.5;flex:none}
.flag{display:inline-block;flex:none;width:16px;height:12px;border-radius:2px;overflow:hidden;object-fit:cover;vertical-align:-.125em;box-shadow:inset 0 0 0 1px rgb(0 0 0 / 15%)}
.lang-menu{position:absolute;right:0;top:calc(100% + 4px);z-index:50;min-width:8rem;padding:4px;border:1px solid var(--border);border-radius:6px;background:oklch(0.213 0.014 252);color:oklch(0.96 0.004 250);box-shadow:0 4px 6px -1px rgb(0 0 0 / 10%),0 2px 4px -2px rgb(0 0 0 / 10%);transform-origin:top right;animation:lang-in .15s ease-out}
@keyframes lang-in{from{opacity:0;transform:scale(.95) translateY(-8px)}to{opacity:1;transform:none}}
.lang-item{position:relative;display:flex;width:100%;align-items:center;padding:6px 32px 6px 8px;border-radius:4px;font:400 14px/20px var(--font-sans);color:inherit;text-decoration:none;white-space:nowrap;cursor:default;outline:none}
.lang-item:hover,.lang-item:focus-visible{background:oklch(0.78 0.11 195);color:oklch(0.18 0.03 195)}
.lang-item-text{display:flex;align-items:center;gap:8px}
.lang-check{position:absolute;right:8px;display:flex;width:14px;height:14px;align-items:center;justify-content:center}
.lang-check svg{width:16px;height:16px}
.lang-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.country-name{display:inline-flex;align-items:center;gap:8px}
.country-form{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}
.country-form .field{flex:1 1 260px;margin:0}
.country-form .btn{width:auto}
.combo{position:relative}
.combo-native{position:absolute;inset:0;opacity:0;pointer-events:none}
.combo-trigger{display:flex;width:100%;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:10px 12px;border:1px solid var(--input);border-radius:var(--radius-sm);background:var(--background-deep);color:var(--foreground);font:400 15px/1.3 var(--font-sans);text-align:left;cursor:pointer}
.combo-trigger:focus-visible{outline:none;border-color:var(--ring);box-shadow:0 0 0 1px var(--ring)}
.combo-value{display:flex;align-items:center;gap:8px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.combo-chevron{width:16px;height:16px;opacity:.5;flex:none}
.combo-pop{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:60;padding:4px;border:1px solid var(--border);border-radius:6px;background:oklch(0.213 0.014 252);box-shadow:0 10px 30px -10px rgb(0 0 0 / 60%);animation:lang-in .15s ease-out}
.combo-pop[hidden]{display:none}
.combo-search{width:100%;margin:0 0 4px;padding:8px 10px;border:1px solid var(--input);border-radius:4px;background:var(--background-deep);color:var(--foreground);font:400 14px var(--font-sans)}
.combo-search:focus{outline:none;border-color:var(--ring)}
.combo-list{max-height:280px;overflow-y:auto;overscroll-behavior:contain}
.combo-item{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:4px;font:400 14px/20px var(--font-sans);cursor:default}
.combo-item[hidden]{display:none}
.combo-item.active{background:oklch(0.78 0.11 195);color:oklch(0.18 0.03 195)}
.combo-item[aria-selected="true"]{font-weight:600}
.pw-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.pw-grid .field{margin:0}
@media (max-width:560px){.pw-grid{grid-template-columns:1fr}}
.pw-mismatch{color:oklch(0.8 0.12 25);margin:6px 0 0}
.pw-meter{margin-top:10px}
.pw-meter[hidden]{display:none}
.pw-meter:not([hidden])~#pw-hint{display:none}
.meter-track{height:6px;border-radius:999px;background:var(--muted);overflow:hidden}
.meter-fill{height:100%;width:0;border-radius:inherit;background:var(--destructive);transition:width .25s ease,background-color .25s ease}
.pw-meter[data-level="2"] .meter-fill{background:var(--warning)}
.pw-meter[data-level="3"] .meter-fill{background:oklch(0.8 0.17 120)}
.pw-meter[data-level="4"] .meter-fill{background:var(--success)}
.meter-label{display:block;margin-top:6px;font:600 12px/1.4 var(--font-sans);color:var(--muted-foreground)}
.pw-meter[data-level="4"] .meter-label{color:var(--success)}
.pw-rules{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:13px;color:var(--muted-foreground)}
@media (max-width:560px){.pw-rules{grid-template-columns:1fr}}
.pw-rules li{display:flex;align-items:center;gap:6px}
.rule-dot{width:8px;height:8px;border-radius:999px;background:var(--muted);flex:none;transition:background-color .2s}
.pw-rules li.ok{color:var(--foreground)}
.pw-rules li.ok .rule-dot{background:var(--success)}`;

const HERO = `
.hero{position:relative;overflow:hidden;border:1px solid var(--border);border-radius:var(--radius-lg);background:var(--gradient-surface);box-shadow:var(--shadow-card);padding:clamp(22px,3vw,40px);display:flex;flex-direction:column;justify-content:space-between;gap:28px;min-height:620px;isolation:isolate}
.hero::before{content:"";position:absolute;inset:0;z-index:-1;background:
  radial-gradient(520px 340px at 85% 30%,oklch(0.9 0.19 131 / 12%),transparent 70%),
  linear-gradient(115deg,oklch(0.71 0.14 245 / 10%) 0%,transparent 40%,transparent 60%,oklch(0.83 0.14 92 / 9%) 100%)}
.hero-art{position:absolute;right:-40px;top:50%;width:min(700px,70%);transform:translateY(-50%);opacity:.9;z-index:-1;pointer-events:none;-webkit-mask-image:linear-gradient(to right,transparent 0%,#000 38%);mask-image:linear-gradient(to right,transparent 0%,#000 38%)}
.hero-tag{position:absolute;top:18px;right:22px;font:600 11px/1 var(--font-display);letter-spacing:.2em;color:var(--muted-foreground);opacity:.8}
.hero-copy{max-width:640px;display:flex;flex-direction:column;gap:14px}
.eyebrow{font:600 12px/1 var(--font-display);letter-spacing:.24em;text-transform:uppercase;color:var(--primary)}
.hero h1 .accent{background-image:var(--gradient-primary);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero-lead{color:var(--muted-foreground);font-size:17px;max-width:520px;text-shadow:0 1px 12px oklch(0.16 0.012 250)}
.features{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;max-width:760px}
.feature{border:1px solid var(--border);border-radius:var(--radius-sm);padding:14px;background:oklch(0.17 0.013 252 / 92%);backdrop-filter:blur(6px);transition:border-color .2s,transform .2s}
.feature:hover{border-color:oklch(0.9 0.19 131 / 45%);transform:translateY(-2px)}
.feature .k svg{width:16px;height:16px;flex:none}
.feature .k{font:700 12px/1 var(--font-display);letter-spacing:.16em;color:var(--primary);text-transform:uppercase;margin-bottom:6px;display:flex;align-items:center;gap:8px}
.feature p{font-size:14px;color:var(--muted-foreground)}
.scorebar{display:flex;align-items:stretch;border:1px solid var(--border);border-radius:var(--radius-sm);overflow:hidden;max-width:420px;font-family:var(--font-display)}
.scorebar .side{flex:1;padding:8px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:700;letter-spacing:.08em}
.scorebar .ct{background:linear-gradient(90deg,oklch(0.71 0.14 245 / 28%),oklch(0.71 0.14 245 / 6%));color:var(--side-ct)}
.scorebar .t{background:linear-gradient(270deg,oklch(0.83 0.14 92 / 26%),oklch(0.83 0.14 92 / 5%));color:var(--side-t);flex-direction:row-reverse}
.scorebar .mid{padding:8px 12px;background:var(--background-deep);color:var(--muted-foreground);font-size:12px;letter-spacing:.18em;display:flex;align-items:center}
.scorebar .n{font-size:22px;color:var(--foreground)}
@media (max-width:1024px){.hero{min-height:360px}.hero-art{width:min(560px,90%);right:-80px;opacity:.45}}
@media (max-width:760px){.hero-tag{display:none}.features{grid-template-columns:minmax(0,1fr)}.hero-art{opacity:.3}.scorebar{display:none}}`;

const PANEL = `
.panel{border:1px solid var(--border);border-radius:var(--radius-lg);background:var(--gradient-surface);box-shadow:var(--shadow-card);padding:clamp(22px,3vw,40px);display:flex;flex-direction:column;justify-content:center;gap:18px;position:relative}
.panel::before{content:"";position:absolute;left:24px;right:24px;top:-1px;height:2px;background:var(--gradient-primary);border-radius:2px;opacity:.85}
.panel-head{display:flex;flex-direction:column;gap:8px}
.panel-head p{color:var(--muted-foreground)}
.hud-corners{position:relative}
.hud-corners::after{content:"";position:absolute;inset:-8px;pointer-events:none;border:1px solid transparent;
  background:linear-gradient(var(--primary),var(--primary)) top left/14px 2px no-repeat,linear-gradient(var(--primary),var(--primary)) top left/2px 14px no-repeat,
  linear-gradient(var(--primary),var(--primary)) bottom right/14px 2px no-repeat,linear-gradient(var(--primary),var(--primary)) bottom right/2px 14px no-repeat;opacity:.7}
form{display:flex;flex-direction:column;gap:14px}
.field{display:flex;flex-direction:column;gap:6px}
label{font:600 13px/1.3 var(--font-sans);color:var(--foreground)}
input,select{width:100%;min-height:46px;padding:11px 14px;border-radius:var(--radius-sm);border:1px solid var(--input);background:oklch(0.14 0.012 252);color:var(--foreground);font:inherit;transition:border-color .15s,box-shadow .15s}
input:hover,select:hover{border-color:var(--border-strong)}
input:focus,select:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 3px oklch(0.9 0.19 131 / 22%)}
.hint{font-size:13px;color:var(--muted-foreground)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;width:100%;padding:12px 18px;border:0;border-radius:var(--radius-sm);background:var(--primary);color:var(--primary-foreground);font:700 15px/1 var(--font-display);letter-spacing:.14em;text-transform:uppercase;cursor:pointer;text-decoration:none;transition:background-color .15s,transform .15s,box-shadow .15s}
.btn:hover{background:var(--primary-hover);color:var(--primary-foreground);box-shadow:var(--shadow-glow)}
.btn:active{transform:translateY(1px)}
.btn-ghost{background:transparent;color:var(--foreground);border:1px solid var(--border-strong)}
.btn-ghost:hover{background:var(--muted);color:var(--foreground);box-shadow:none}
.btn .arrow{width:16px;height:16px}
.alert{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:var(--radius-sm);border:1px solid;font-size:14px}
.alert svg{flex:none;width:18px;height:18px;margin-top:1px}
.alert-error{border-color:oklch(0.65 0.19 25 / 45%);background:oklch(0.65 0.19 25 / 12%);color:oklch(0.9 0.06 25)}
.alert-success{border-color:oklch(0.72 0.15 155 / 45%);background:oklch(0.72 0.15 155 / 12%);color:oklch(0.92 0.06 155)}
.alert-info{border-color:oklch(0.78 0.11 195 / 40%);background:oklch(0.78 0.11 195 / 10%);color:oklch(0.92 0.05 195)}
.divider{display:flex;align-items:center;gap:12px;color:var(--muted-foreground);font:600 11px/1 var(--font-display);letter-spacing:.2em;text-transform:uppercase}
.divider::before,.divider::after{content:"";flex:1;height:1px;background:var(--border)}
.alt{font-size:14px;color:var(--muted-foreground);text-align:center}
.secure{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted-foreground)}
.secure svg{width:14px;height:14px;color:var(--success)}
.state{display:flex;flex-direction:column;align-items:flex-start;gap:16px;max-width:640px}
.state-icon{width:64px;height:64px}
.state-success{color:var(--success)}.state-error{color:var(--destructive)}.state-info{color:var(--context)}`;

const MOTION = `
@keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes sweep{to{transform:rotate(360deg)}}
@keyframes blip{0%,100%{opacity:.25}50%{opacity:1}}
@keyframes dash{to{stroke-dashoffset:0}}
.rise{animation:rise .45s cubic-bezier(.2,.7,.2,1) both}
.rise-2{animation-delay:.08s}.rise-3{animation-delay:.16s}
.radar-sweep{transform-origin:300px 300px;animation:sweep 6s linear infinite}
.blip{animation:blip 2.4s ease-in-out infinite}
.blip-2{animation-delay:.8s}.blip-3{animation-delay:1.6s}
.route{stroke-dasharray:6 8}
.draw{stroke-dasharray:420;stroke-dashoffset:420;animation:dash 1.6s ease-out .2s forwards}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}.draw{stroke-dashoffset:0}}`;

const ART = `
.art-grid{stroke:oklch(1 0 0 / 7%)}
.art-ring{stroke:oklch(0.9 0.19 131 / 28%);fill:none}
.art-ring-soft{stroke:oklch(0.9 0.19 131 / 12%);fill:none}
.art-sweep{fill:url(#sweepGrad)}
.art-wall{fill:oklch(0.24 0.016 252 / 85%);stroke:oklch(0.42 0.02 252);stroke-width:1.5}
.art-lane{stroke:oklch(0.9 0.19 131 / 55%);stroke-width:2;fill:none}
.art-ct{fill:var(--side-ct)}.art-t{fill:var(--side-t)}
.art-site{fill:oklch(0.16 0.012 250 / 90%);stroke:var(--primary);stroke-width:2}
.art-site-text{fill:var(--primary);font:700 30px var(--font-display)}
.art-cross{stroke:var(--primary);stroke-width:3;stroke-linecap:square}
.art-cross-dot{fill:var(--primary)}
.art-label{fill:var(--muted-foreground);font:600 12px var(--font-display);letter-spacing:.18em}
.art-tick{stroke:oklch(0.9 0.19 131 / 40%);stroke-width:2}
.mark-bg{fill:oklch(0.14 0.012 252)}.mark-ring{fill:none;stroke:var(--primary);stroke-width:2.5}
.mark-cross{stroke:var(--primary);stroke-width:2.5;stroke-linecap:square}.mark-dot{fill:var(--primary)}
.rank{color:var(--primary)}`;

const ACCOUNT = `
.account{max-width:var(--content-max);margin:0 auto;padding:8px clamp(16px,3vw,40px) 40px;display:grid;grid-template-columns:260px minmax(0,1fr);gap:clamp(16px,2.5vw,32px);align-items:start}
.side-nav{gap:6px;justify-content:flex-start;padding:20px}
.side-nav .eyebrow{margin-bottom:8px}
.nav-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:var(--radius-sm);color:var(--muted-foreground);text-decoration:none;font:600 14px/1.2 var(--font-sans);border:1px solid transparent;transition:background-color .15s,color .15s,border-color .15s}
.nav-item svg{width:16px;height:16px;flex:none}
.nav-item:hover{background:var(--muted);color:var(--foreground)}
.nav-item.active{background:oklch(0.9 0.19 131 / 10%);border-color:oklch(0.9 0.19 131 / 35%);color:var(--primary)}
.account-content{justify-content:flex-start;min-height:420px}
.kv{display:grid;grid-template-columns:minmax(140px,220px) minmax(0,1fr);gap:14px 24px;margin:0}
.kv dt{color:var(--muted-foreground);font-size:14px}
.kv dd{margin:0;word-break:break-word}
.kv code{font-family:var(--font-mono);font-size:13px;color:var(--context)}
.badge{display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;font:700 11px/1.4 var(--font-display);letter-spacing:.12em;text-transform:uppercase;border:1px solid}
.badge-ok{color:var(--success);border-color:oklch(0.72 0.15 155 / 45%);background:oklch(0.72 0.15 155 / 12%)}
.badge-warn{color:var(--warning);border-color:oklch(0.75 0.16 52 / 45%);background:oklch(0.75 0.16 52 / 12%)}
.card-block{border:1px solid var(--border);border-radius:var(--radius-sm);padding:18px;display:flex;flex-direction:column;gap:12px;background:oklch(0.17 0.013 252 / 70%);max-width:720px}
.card-block .btn{width:auto;align-self:flex-start}
.code-input{font:700 24px/1 var(--font-mono);letter-spacing:.4em;text-align:center}
@media (max-width:860px){.account{grid-template-columns:minmax(0,1fr)}.side-nav{flex-direction:row;flex-wrap:wrap;align-items:center}.side-nav .eyebrow{width:100%}.kv{grid-template-columns:minmax(0,1fr)}.kv dd{margin-bottom:6px}}`;

const HOME = `
.home{gap:22px}
.home-actions{display:flex;flex-direction:column;gap:10px}
.home-actions .btn{text-decoration:none;justify-content:center}
.home-link{align-self:center;color:var(--context);font:600 14px/1.4 var(--font-sans);text-decoration:none;padding:6px 4px}
.home-link:hover,.home-link:focus-visible{text-decoration:underline}
.home-block{display:flex;flex-direction:column;gap:10px;border-top:1px solid var(--border);padding-top:16px}
.app-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.app-list li{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px}
.app-name{font:700 14px/1.3 var(--font-display);letter-spacing:.04em;color:var(--foreground)}
.app-desc{color:var(--muted-foreground);font-size:14px}
.langs{display:flex;flex-wrap:wrap;gap:8px}
.langs a{padding:6px 12px;border:1px solid var(--border);border-radius:999px;color:var(--muted-foreground);text-decoration:none;font:600 13px/1.2 var(--font-sans)}
.langs a:hover,.langs a:focus-visible{border-color:var(--border-strong);color:var(--foreground)}
.langs a.active{border-color:oklch(0.9 0.19 131 / 45%);color:var(--primary);background:oklch(0.9 0.19 131 / 10%)}`;

/** Billing: tabelas de dados, chips, admin (mesmos tokens VGL). */
const BILLING = `
.table-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:var(--radius-sm)}
table.data{width:100%;border-collapse:collapse;font-size:14px}
table.data th{text-align:left;font:700 11px/1.4 var(--font-display);letter-spacing:.12em;text-transform:uppercase;color:var(--muted-foreground);padding:10px 12px;border-bottom:1px solid var(--border);background:oklch(0.17 0.013 252 / 70%)}
table.data td{padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:middle}
table.data tr:last-child td{border-bottom:none}
table.data td.num{font-family:var(--font-mono);text-align:right}
table.data .btn{width:auto;padding:8px 14px;min-height:0}
.chips{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0}
.admin{max-width:var(--content-max);margin:0 auto;padding:8px clamp(16px,3vw,40px) 40px;display:grid;grid-template-columns:240px minmax(0,1fr);gap:24px;align-items:start}
.admin-content{display:flex;flex-direction:column;gap:20px;min-width:0}
.metrics{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.metric{border:1px solid var(--border);border-radius:var(--radius-sm);padding:14px;background:oklch(0.17 0.013 252 / 70%)}
.metric .k{font:700 11px/1.4 var(--font-display);letter-spacing:.12em;text-transform:uppercase;color:var(--muted-foreground)}
.metric .v{font:700 24px/1.2 var(--font-display);color:var(--foreground);margin-top:6px}
.inline-form{display:flex;flex-wrap:wrap;gap:8px;align-items:end}
.inline-form label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted-foreground)}
.inline-form input,.inline-form select,.inline-form textarea{background:var(--background-deep);color:var(--foreground);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px 10px;font:14px var(--font-sans)}
.inline-form .btn{width:auto}
.btn-danger{background:var(--destructive);color:var(--foreground)}
.mono{font-family:var(--font-mono);font-size:12px}
.sub-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.sub-actions form{margin:0}
.sub-actions .btn{width:auto}
.btn-link-danger{background:transparent;border:none;color:oklch(0.8 0.12 25);text-decoration:underline;padding:8px 4px;min-height:0;width:auto;box-shadow:none}
.btn-link-danger:hover{background:transparent;color:oklch(0.88 0.1 25);box-shadow:none}
.sub-alert{margin-top:12px}
.save{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;font-size:11px;font-weight:700;background:oklch(0.72 0.15 155 / 18%);color:oklch(0.9 0.08 155)}
.faq{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;color:var(--muted-foreground);font-size:14px}
@media (max-width:860px){.admin{grid-template-columns:minmax(0,1fr)}}`;

export const ID_CSS = [
  FONT_FACES,
  TOKENS,
  BASE,
  SHELL,
  HERO,
  PANEL,
  ACCOUNT,
  HOME,
  MOTION,
  ART,
  BILLING,
].join('\n');
