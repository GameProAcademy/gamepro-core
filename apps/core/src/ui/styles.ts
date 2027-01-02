import { FONT_FACES } from './fonts.js';
import { SUBSCRIBE_CSS } from './subscribe-styles.js';
import { BONUS_CSS } from '../bonus/tools/styles.js';
import { WEBAPP_CSS } from '../webapp/styles.js';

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
.chip-link{text-decoration:none;transition:color .2s,border-color .2s,box-shadow .2s,transform .2s}
.chip-link:hover,.chip-link:focus-visible{color:var(--primary);border-color:oklch(0.9 0.19 131 / 55%);box-shadow:0 0 18px -6px oklch(0.9 0.19 131 / 70%);transform:translateY(-1px)}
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
.pw-rules[hidden],.pw-rules li[hidden]{display:none}
.pw-rules li .rule-dot{background:var(--warning)}
.pw-wrap{position:relative}
.pw-wrap input{padding-right:46px;width:100%}
.pw-reveal{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:34px;height:34px;display:grid;place-items:center;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--muted-foreground);cursor:pointer}
.pw-reveal[hidden]{display:none}
.pw-reveal:hover{color:var(--foreground)}
.pw-reveal:focus-visible{outline:2px solid var(--ring,var(--primary));outline-offset:1px}
.pw-reveal svg{width:18px;height:18px}
.pw-reveal .eye-off,.pw-reveal[aria-pressed="true"] .eye-on{display:none}
.pw-reveal[aria-pressed="true"] .eye-off{display:block}
.platform-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0 6px}
.platform-actions>*{min-width:0}
.platform-actions form .btn,.platform-actions>.btn{width:100%;height:100%}
.platform-actions .btn{padding-inline:12px;white-space:nowrap}
@media (min-width:640px){.platform-actions{grid-template-columns:repeat(2,220px)}}
@media (max-width:420px){.platform-actions{gap:8px}.platform-actions .btn{font-size:13px;letter-spacing:.08em;padding-inline:8px}}
@media (max-width:360px){.platform-actions .btn{font-size:12px;letter-spacing:.04em;padding-inline:6px}}
.btn-brand{display:inline-flex;align-items:center;justify-content:center;gap:10px}
.btn-brand .brand-mark{width:20px;height:20px;flex:none}`;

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
.badge-err{color:oklch(0.78 0.14 25);border-color:oklch(0.65 0.19 25 / 45%);background:oklch(0.65 0.19 25 / 12%)}
.danger-zone{margin-top:12px}
.danger-zone>summary{cursor:pointer;color:oklch(0.78 0.14 25);font-weight:600}
.danger-zone form{display:grid;gap:10px;margin-top:10px}
.card-block{border:1px solid var(--border);border-radius:var(--radius-sm);padding:18px;display:flex;flex-direction:column;gap:12px;background:oklch(0.17 0.013 252 / 70%);max-width:720px}
.card-block .btn{width:auto;align-self:flex-start}
#foto{scroll-margin-top:96px}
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
.avatar-edit{display:flex;gap:20px;align-items:center;flex-wrap:wrap}
.avatar-actions{display:flex;flex-direction:column;gap:10px;flex:1 1 260px}
.avatar-pick{cursor:pointer;width:auto;align-self:flex-start}
.access-list{display:flex;flex-direction:column}
.access-row{display:grid;grid-template-columns:minmax(200px,1fr) minmax(0,2fr);gap:16px;align-items:center;padding:14px 0;border-top:1px solid var(--border)}
.access-row:first-child{border-top:none}
.access-name{display:flex;flex-direction:column;gap:4px;min-width:0}
.access-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.access-form{display:grid;grid-template-columns:170px minmax(0,1fr) auto;gap:8px;align-items:center}
.access-form .btn{width:auto;min-height:0;padding:10px 16px}
.bulk-form .field.grow{flex:1 1 260px}
th.pick,td.pick{width:36px;text-align:center}
@media (max-width:760px){.access-row{grid-template-columns:1fr}.access-form{grid-template-columns:1fr}}
.secret-once{white-space:pre-wrap;word-break:break-all;padding:12px;border:1px dashed var(--border);border-radius:8px;user-select:all}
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

/**
 * Camada "in-game" das páginas internas (body.app): HUD tático original no estilo CS2 — grade de radar
 * que deriva devagar, varredura de radar, linha de scan, neon verde-lima (lado de ação), CT azul e T dourado.
 * Entradas lentas em cascata (desfoque → nitidez). Tudo some com prefers-reduced-motion.
 */
const APP = `
body.app .backdrop{background:radial-gradient(1200px 700px at 85% -10%,oklch(0.9 0.19 131 / 13%),transparent 60%),radial-gradient(900px 600px at -5% 105%,oklch(0.71 0.14 245 / 16%),transparent 60%),radial-gradient(600px 400px at 50% 120%,oklch(0.83 0.14 92 / 7%),transparent 70%),var(--background-deep);overflow:hidden}
.bg-grid{position:absolute;inset:-60px;background:linear-gradient(oklch(0.9 0.19 131 / 6%) 1px,transparent 1px) 0 0/48px 48px,linear-gradient(90deg,oklch(0.9 0.19 131 / 6%) 1px,transparent 1px) 0 0/48px 48px;-webkit-mask-image:radial-gradient(ellipse 80% 70% at 50% 30%,#000 30%,transparent 80%);mask-image:radial-gradient(ellipse 80% 70% at 50% 30%,#000 30%,transparent 80%);animation:grid-drift 60s linear infinite}
@keyframes grid-drift{to{transform:translate3d(48px,48px,0)}}
.bg-radar{position:absolute;width:900px;height:900px;right:-300px;top:-380px;border-radius:50%;background:conic-gradient(from 0deg,oklch(0.9 0.19 131 / 0%) 0deg,oklch(0.9 0.19 131 / 0%) 300deg,oklch(0.9 0.19 131 / 16%) 358deg,oklch(0.9 0.19 131 / 0%) 360deg);box-shadow:inset 0 0 0 1px oklch(0.9 0.19 131 / 10%);animation:radar-spin 14s linear infinite;opacity:.7}
.bg-radar::before,.bg-radar::after{content:"";position:absolute;border-radius:50%;border:1px solid oklch(0.9 0.19 131 / 9%)}
.bg-radar::before{inset:150px}.bg-radar::after{inset:300px}
@keyframes radar-spin{to{transform:rotate(360deg)}}
.bg-scan{position:absolute;left:0;right:0;height:180px;top:-200px;background:linear-gradient(180deg,transparent,oklch(0.9 0.19 131 / 5%) 60%,oklch(0.9 0.19 131 / 12%) 98%,transparent);animation:scan 9s cubic-bezier(.4,0,.6,1) infinite}
@keyframes scan{to{transform:translateY(calc(100vh + 400px))}}
.bg-noise{position:absolute;inset:0;background:repeating-linear-gradient(0deg,oklch(1 0 0 / 1.6%) 0 1px,transparent 1px 3px);mix-blend-mode:overlay}

/* Entradas: cascata lenta com desfoque */
@keyframes enter{0%{opacity:0;transform:translate3d(0,22px,0) scale(.985);filter:blur(8px)}60%{filter:blur(0)}100%{opacity:1;transform:none;filter:none}}
@keyframes enter-side{0%{opacity:0;transform:translate3d(-24px,0,0);filter:blur(6px)}100%{opacity:1;transform:none;filter:none}}
body.app .side>*{animation:enter-side .9s cubic-bezier(.16,1,.3,1) both}
body.app .side>*:nth-child(2){animation-delay:.18s}
body.app .account-content,body.app .admin-content{animation:enter 1s cubic-bezier(.16,1,.3,1) .1s both}
.stagger>*{animation:enter 1.1s cubic-bezier(.16,1,.3,1) both}
.stagger>*:nth-child(1){animation-delay:.25s}.stagger>*:nth-child(2){animation-delay:.4s}.stagger>*:nth-child(3){animation-delay:.55s}.stagger>*:nth-child(4){animation-delay:.7s}.stagger>*:nth-child(5){animation-delay:.85s}.stagger>*:nth-child(6){animation-delay:1s}.stagger>*:nth-child(7){animation-delay:1.15s}.stagger>*:nth-child(n+8){animation-delay:1.3s}

/* Moldura neon dos painéis */
body.app .panel{background:linear-gradient(160deg,oklch(0.22 0.016 252 / 88%) 0%,oklch(0.17 0.013 252 / 92%) 100%);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 0 0 1px oklch(0.9 0.19 131 / 6%),0 30px 80px -40px oklch(0 0 0 / 80%),0 0 60px -30px oklch(0.9 0.19 131 / 25%)}
body.app .panel::before{content:"";position:absolute;left:24px;right:24px;top:-1px;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,var(--primary),transparent);opacity:.8;animation:edge-glow 4s ease-in-out infinite}
@keyframes edge-glow{0%,100%{opacity:.35;filter:drop-shadow(0 0 0 transparent)}50%{opacity:1;filter:drop-shadow(0 0 6px oklch(0.9 0.19 131 / 80%))}}
body.app .account{grid-template-columns:290px minmax(0,1fr)}
.side{display:flex;flex-direction:column;gap:16px;position:sticky;top:16px}
@media (max-width:860px){.side{position:static}body.app .account{grid-template-columns:minmax(0,1fr)}}

/* Cartão do jogador */
.player-card{gap:14px;padding:20px}
.pc-top{display:flex;align-items:center;gap:14px}
.pc-id{display:flex;flex-direction:column;gap:4px;min-width:0}
.pc-name{font:700 18px/1.15 var(--font-display);letter-spacing:.02em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pc-meta{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted-foreground)}
.presence{display:inline-flex;align-items:center;gap:6px;font:600 11px/1 var(--font-display);letter-spacing:.14em;text-transform:uppercase;color:var(--success)}
.presence i{width:7px;height:7px;border-radius:50%;background:var(--success);box-shadow:0 0 0 0 oklch(0.72 0.15 155 / 60%);animation:ping 2.4s ease-out infinite}
@keyframes ping{0%{box-shadow:0 0 0 0 oklch(0.72 0.15 155 / 60%)}80%,100%{box-shadow:0 0 0 8px oklch(0.72 0.15 155 / 0%)}}
.hex-avatar{position:relative;display:inline-grid;place-items:center;flex:none}
.hex-lg{width:64px;height:64px}.hex-sm{width:36px;height:36px}
.hex-avatar svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.hex-ring{fill:none;stroke:var(--primary);stroke-width:3;stroke-dasharray:60 14;filter:drop-shadow(0 0 6px oklch(0.9 0.19 131 / 70%));transform-origin:50% 50%;animation:hex-spin 18s linear infinite}
.hex-core{fill:oklch(0.2 0.03 140);stroke:oklch(0.9 0.19 131 / 35%);stroke-width:1.5}
@keyframes hex-spin{to{stroke-dashoffset:-296}}
.hex-avatar b{position:relative;font:700 20px/1 var(--font-display);color:var(--primary);letter-spacing:.04em;text-shadow:0 0 12px oklch(0.9 0.19 131 / 70%)}
.hex-sm b{font-size:12px}
.gp-chip{display:flex;align-items:center;gap:10px;width:100%;padding:8px 12px;border:1px dashed oklch(0.78 0.11 195 / 45%);border-radius:var(--radius-sm);background:oklch(0.78 0.11 195 / 7%);color:var(--foreground);cursor:pointer;font:inherit;transition:border-color .2s,background-color .2s,box-shadow .2s}
.gp-chip:hover{border-style:solid;box-shadow:0 0 24px -8px oklch(0.78 0.11 195 / 70%)}
.gp-chip-k{font:700 10px/1 var(--font-display);letter-spacing:.2em;color:var(--context)}
.gp-chip code{font:700 15px/1 var(--font-mono);letter-spacing:.12em;color:var(--context);flex:1;text-align:left}
.gp-chip svg{width:15px;height:15px;color:var(--muted-foreground)}
.gp-chip[data-state="copied"]{border-color:var(--success);background:oklch(0.72 0.15 155 / 12%)}
.xp{display:flex;flex-direction:column;gap:6px}
.xp-head{display:flex;justify-content:space-between;font:600 11px/1 var(--font-display);letter-spacing:.16em;text-transform:uppercase;color:var(--muted-foreground)}
.xp-head b{color:var(--primary)}
.xp-track{height:6px;border-radius:999px;background:var(--muted);overflow:hidden}
.xp-fill{height:100%;border-radius:inherit;background:var(--gradient-primary);box-shadow:0 0 12px oklch(0.9 0.19 131 / 70%);transform-origin:left;animation:xp-grow 1.6s cubic-bezier(.16,1,.3,1) .6s both}
.xp-0{width:4%}.xp-33{width:33%}.xp-67{width:67%}.xp-100{width:100%}
@keyframes xp-grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}

/* Navegação lateral */
body.app .side-nav{flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:4px;padding:18px}
.nav-group{margin:10px 4px 6px}
.nav-group:first-child{margin-top:0}
body.app .nav-item{position:relative;overflow:hidden;transition:background-color .25s,color .25s,border-color .25s,transform .25s}
body.app .nav-item:hover{transform:translateX(3px);background:oklch(0.9 0.19 131 / 6%);color:var(--foreground)}
body.app .nav-item.active{background:linear-gradient(90deg,oklch(0.9 0.19 131 / 16%),oklch(0.9 0.19 131 / 3%));border-color:oklch(0.9 0.19 131 / 35%);color:var(--primary);box-shadow:inset 3px 0 0 var(--primary),0 0 24px -10px oklch(0.9 0.19 131 / 70%)}
body.app .nav-item.active svg{filter:drop-shadow(0 0 6px oklch(0.9 0.19 131 / 80%))}
.nav-exit{margin-top:8px;border-top:1px solid var(--border)!important;border-radius:0!important;padding-top:14px!important}

/* Cabeçalho HUD */
.hud-head{position:relative;display:flex;flex-direction:column;gap:10px;padding-bottom:18px}
.neon-title{font-size:clamp(30px,3.6vw,48px);background:linear-gradient(180deg,#fff 20%,oklch(0.9 0.19 131) 140%);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 0 40px oklch(0.9 0.19 131 / 18%);animation:flicker 1.8s steps(1,end) .3s both}
@keyframes flicker{0%{opacity:0}8%{opacity:.8}10%{opacity:.1}14%{opacity:1}22%{opacity:.4}24%,100%{opacity:1}}
.hud-sub{margin:0;color:var(--muted-foreground);font-size:14px}
.callout{position:absolute;right:0;top:0;font:700 11px/1 var(--font-display);letter-spacing:.28em;color:var(--side-t);padding:6px 10px;border:1px solid oklch(0.83 0.14 92 / 40%);border-radius:4px;background:oklch(0.83 0.14 92 / 8%);text-shadow:0 0 10px oklch(0.83 0.14 92 / 60%)}
.scanline{position:absolute;left:0;bottom:0;height:2px;width:100%;background:linear-gradient(90deg,var(--primary),oklch(0.9 0.19 131 / 0%) 70%);transform-origin:left;animation:line-in 1.4s cubic-bezier(.16,1,.3,1) .5s both}
.scanline::after{content:"";position:absolute;top:-2px;width:60px;height:6px;background:radial-gradient(closest-side,oklch(0.9 0.19 131 / 90%),transparent);animation:line-run 3.5s ease-in-out 2s infinite}
@keyframes line-in{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes line-run{0%{left:0;opacity:0}20%{opacity:1}80%{opacity:1}100%{left:calc(100% - 60px);opacity:0}}
@media (max-width:640px){.callout{position:static;align-self:flex-start}}

/* Indicadores */
.stat-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,42%),1fr));gap:12px}
.stat-tile{position:relative;display:flex;flex-direction:column;gap:8px;padding:16px;border:1px solid var(--border);border-radius:var(--radius-sm);background:linear-gradient(160deg,oklch(0.2 0.015 252 / 90%),oklch(0.15 0.012 252 / 90%));overflow:hidden;transition:transform .35s cubic-bezier(.16,1,.3,1),border-color .35s,box-shadow .35s}
.stat-tile::after{content:"";position:absolute;inset:0;background:linear-gradient(120deg,transparent 30%,oklch(1 0 0 / 6%) 50%,transparent 70%);transform:translateX(-120%);transition:transform .9s}
.stat-tile:hover{transform:translateY(-3px);border-color:oklch(0.9 0.19 131 / 45%);box-shadow:0 14px 40px -18px oklch(0.9 0.19 131 / 45%)}
.stat-tile:hover::after{transform:translateX(120%)}
.st-icon{display:grid;place-items:center;width:34px;height:34px;border-radius:8px;background:oklch(0.9 0.19 131 / 10%);color:var(--primary);box-shadow:inset 0 0 0 1px oklch(0.9 0.19 131 / 25%)}
.st-icon svg{width:18px;height:18px}
.st-k{font:700 11px/1.2 var(--font-display);letter-spacing:.16em;text-transform:uppercase;color:var(--muted-foreground)}
.st-v{font:600 15px/1.3 var(--font-sans);color:var(--foreground);min-height:22px;display:flex;align-items:center}
.stat-tile.tone-ct .st-icon{background:oklch(0.71 0.14 245 / 12%);color:var(--side-ct);box-shadow:inset 0 0 0 1px oklch(0.71 0.14 245 / 30%)}
.stat-tile.tone-t .st-icon{background:oklch(0.83 0.14 92 / 12%);color:var(--side-t);box-shadow:inset 0 0 0 1px oklch(0.83 0.14 92 / 30%)}
.stat-tile.tone-warn .st-icon{background:oklch(0.75 0.16 52 / 12%);color:var(--warning);box-shadow:inset 0 0 0 1px oklch(0.75 0.16 52 / 30%)}
.stat-tile .st-v .big{font:700 30px/1 var(--font-display);letter-spacing:.02em}

/* Cartões HUD */
/* Foto do perfil + País lado a lado; Nome e nick lado a lado (desktop) */
.card-pair{display:grid;grid-template-columns:1fr;gap:inherit}
.card-pair>.card-block{margin:0}
.name-pair{display:grid;grid-template-columns:1fr;gap:14px}
@media (min-width:1024px){.card-pair{grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch}.name-pair{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}}
body.app .card-block{max-width:none;position:relative;background:linear-gradient(160deg,oklch(0.19 0.014 252 / 85%),oklch(0.155 0.012 252 / 85%));transition:border-color .35s,box-shadow .35s}
body.app .card-block:hover{border-color:oklch(0.9 0.19 131 / 30%);box-shadow:0 0 40px -24px oklch(0.9 0.19 131 / 60%)}
body.app .card-block::before{content:"";position:absolute;left:-1px;top:14px;bottom:14px;width:2px;background:linear-gradient(180deg,transparent,var(--primary),transparent);opacity:.6}
.hc-head{display:flex;align-items:center;gap:12px}
.hc-head h2{font-size:clamp(18px,1.6vw,22px);letter-spacing:.02em}
.hc-icon{display:grid;place-items:center;width:32px;height:32px;border-radius:8px;color:var(--primary);background:oklch(0.9 0.19 131 / 10%);box-shadow:inset 0 0 0 1px oklch(0.9 0.19 131 / 25%)}
.hc-icon svg{width:17px;height:17px}
.hc-tag{margin-left:auto;white-space:nowrap;font:700 10px/1 var(--font-display);letter-spacing:.26em;color:var(--muted-foreground);padding:5px 8px;border:1px solid var(--border);border-radius:4px}
body.app .kv{grid-template-columns:minmax(120px,200px) minmax(0,1fr)}
@media (max-width:640px){body.app .kv{grid-template-columns:minmax(0,1fr)}}

/* Formulário de país (corrigido: coluna, campo largo, botão embaixo) */
.country-form{display:flex;flex-direction:column;align-items:stretch;gap:12px;max-width:520px}
.country-form .field{flex:none;width:100%}
.country-form .btn{width:auto;align-self:flex-start}

/* Botões neon */
body.app .btn:not(.btn-ghost){box-shadow:0 0 0 1px oklch(0.9 0.19 131 / 30%),0 10px 30px -12px oklch(0.9 0.19 131 / 60%)}
body.app .btn{transition:transform .2s,box-shadow .3s,background-color .2s}
body.app .btn:hover{transform:translateY(-1px)}
body.app .btn:active{transform:translateY(1px) scale(.99)}
.btn-danger{background:oklch(0.65 0.19 25 / 14%);color:oklch(0.9 0.08 25);border:1px solid oklch(0.65 0.19 25 / 55%)}
.btn-danger:hover{background:oklch(0.65 0.19 25 / 24%);color:#fff;box-shadow:0 0 24px -6px oklch(0.65 0.19 25 / 70%)}
body.app .btn.btn-danger{box-shadow:none}

/* Tabelas */
body.app .table-wrap{background:oklch(0.15 0.012 252 / 70%)}
body.app table.data tbody tr{transition:background-color .2s}
body.app table.data tbody tr:hover{background:oklch(0.9 0.19 131 / 5%)}
body.app table.data tbody tr{animation:enter .8s cubic-bezier(.16,1,.3,1) both}
body.app table.data tbody tr:nth-child(2){animation-delay:.05s}body.app table.data tbody tr:nth-child(3){animation-delay:.1s}body.app table.data tbody tr:nth-child(4){animation-delay:.15s}body.app table.data tbody tr:nth-child(5){animation-delay:.2s}body.app table.data tbody tr:nth-child(n+6){animation-delay:.25s}
.member-cell{display:flex;align-items:center;gap:10px;min-width:220px}
.member-cell a{color:var(--foreground);text-decoration:none;font-weight:600}
.member-cell a:hover{color:var(--primary)}
.member-cell small{display:block;color:var(--muted-foreground);font-size:12px}
.ip{font:500 12px/1.3 var(--font-mono);color:var(--context)}
.badge-danger{color:oklch(0.85 0.1 25);border-color:oklch(0.65 0.19 25 / 50%);background:oklch(0.65 0.19 25 / 14%)}
.badge-info{color:var(--context);border-color:oklch(0.78 0.11 195 / 45%);background:oklch(0.78 0.11 195 / 10%)}
.toolbar{display:flex;flex-direction:row;flex-wrap:wrap;gap:10px;align-items:flex-end}
.toolbar .field select,.toolbar .field input{min-height:42px}
.when{white-space:nowrap;font-size:13px}
.stat-tile .badge{border-radius:6px;line-height:1.35}
body.app table.data td,body.app table.data th{padding:10px 10px}
.toolbar .field{flex:1 1 180px;margin:0}
.toolbar .field.grow{flex:3 1 280px}
.toolbar .btn{width:auto}
.pager{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;color:var(--muted-foreground)}
.pager a{padding:8px 14px;border:1px solid var(--border);border-radius:var(--radius-sm);text-decoration:none;color:var(--foreground)}
.pager a:hover{border-color:var(--primary);color:var(--primary)}
.action-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.action-grid form{margin:0;display:flex;flex-direction:column;gap:8px}
.action-grid .btn{width:100%}
.timeline{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.timeline li{position:relative;display:grid;grid-template-columns:150px minmax(0,1fr) auto;gap:12px;padding:10px 0 10px 18px;border-bottom:1px solid var(--border);font-size:14px}
.timeline li::before{content:"";position:absolute;left:2px;top:16px;width:7px;height:7px;border-radius:50%;background:var(--primary);box-shadow:0 0 8px var(--primary)}
.timeline li.fail::before{background:var(--destructive);box-shadow:0 0 8px var(--destructive)}
.timeline time{color:var(--muted-foreground);font-size:12px;font-family:var(--font-mono)}
@media (max-width:640px){.timeline li{grid-template-columns:minmax(0,1fr)}}
textarea{width:100%;min-height:90px;padding:11px 14px;border-radius:var(--radius-sm);border:1px solid var(--input);background:oklch(0.14 0.012 252);color:var(--foreground);font:inherit;resize:vertical}
textarea:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 3px oklch(0.9 0.19 131 / 22%)}
.check{display:flex;align-items:center;gap:10px;font-weight:500}
.check input{width:18px;height:18px;min-height:0;accent-color:var(--primary)}
.danger-zone{border-color:oklch(0.65 0.19 25 / 35%)!important}
.danger-zone::before{background:linear-gradient(180deg,transparent,var(--destructive),transparent)!important}

@media (prefers-reduced-motion:reduce){.bg-grid,.bg-radar,.bg-scan,.hex-ring,.presence i,body.app .panel::before,.scanline::after{animation:none!important}.bg-scan{display:none}.stagger>*,body.app .side>*,body.app .account-content,body.app .admin-content,body.app table.data tbody tr,.neon-title,.xp-fill,.scanline{animation:none!important;opacity:1!important;filter:none!important;transform:none!important}}`;

const ADMIN_UI = `
/* Página inicial → login no mesmo lugar: o painel some devagar e o formulário entra em cascata. */
.panel.swap-out>*{animation:swap-out .7s cubic-bezier(.7,0,.84,0) both}
.panel.swap-out>*:nth-child(2){animation-delay:.07s}
.panel.swap-out>*:nth-child(3){animation-delay:.14s}
.panel.swap-out>*:nth-child(n+4){animation-delay:.21s}
@keyframes swap-out{to{opacity:0;transform:translateY(-16px) scale(.985);filter:blur(8px)}}
.panel.swap-in>*{opacity:0}
.panel.swap-in.swap-in-go>*{animation:swap-in .95s cubic-bezier(.16,1,.3,1) both}
.panel.swap-in.swap-in-go>*:nth-child(2){animation-delay:.12s}
.panel.swap-in.swap-in-go>*:nth-child(3){animation-delay:.24s}
.panel.swap-in.swap-in-go>*:nth-child(4){animation-delay:.36s}
.panel.swap-in.swap-in-go>*:nth-child(n+5){animation-delay:.48s}
@keyframes swap-in{from{opacity:0;transform:translateY(20px);filter:blur(10px)}to{opacity:1;transform:none;filter:none}}
.panel.swap-out{box-shadow:0 0 0 1px oklch(0.9 0.19 131 / 30%),0 0 60px -20px oklch(0.9 0.19 131 / 60%);transition:box-shadow .7s}
.state-actions{margin-top:22px;display:flex;gap:10px;flex-wrap:wrap}
.state-actions .btn{width:auto;min-width:220px}
@media (prefers-reduced-motion:reduce){.panel.swap-out>*,.panel.swap-in.swap-in-go>*{animation:none!important}.panel.swap-in>*{opacity:1}}

/* ── Menu da equipe (submenus) e páginas do Admin ───────────────────────────────── */
.nav-sub{display:flex;flex-direction:column}
.nav-sub>summary{list-style:none;cursor:pointer;user-select:none}
.nav-sub>summary::-webkit-details-marker{display:none}
.nav-parent .nav-caret{margin-left:auto;width:14px;height:14px;opacity:.7;transition:transform .35s cubic-bezier(.16,1,.3,1)}
.nav-sub[open]>.nav-parent .nav-caret{transform:rotate(180deg)}
.nav-parent.has-active{color:var(--foreground)}
.nav-parent.has-active>svg:first-child{color:var(--primary);filter:drop-shadow(0 0 6px oklch(0.9 0.19 131 / 70%))}
.nav-children{display:flex;flex-direction:column;gap:2px;margin:2px 0 6px 18px;padding-left:10px;border-left:1px solid oklch(0.9 0.19 131 / 22%)}
.nav-sub[open] .nav-children{animation:sub-in .45s cubic-bezier(.16,1,.3,1) both}
@keyframes sub-in{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
body.app .nav-item.nav-child{padding:8px 10px;font-size:13px}
body.app .nav-item.nav-child svg{width:14px;height:14px}

.btn-sm{min-height:0!important;padding:7px 12px!important;font-size:12px!important;letter-spacing:.1em!important;gap:6px}
.btn-sm svg{width:14px;height:14px}
.btn.tone-danger{color:oklch(0.88 0.09 25);border-color:oklch(0.65 0.19 25 / 50%)}
.page-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.page-actions form,.quick-form{display:inline-flex;flex-direction:row;margin:0;gap:0}
.page-actions .btn{width:auto}

/* Formulários do Admin: grade responsiva com rótulos acima dos campos. */
.sub-switch{display:grid;gap:12px;margin:28px 0 24px;padding:20px;border:1px solid var(--border);border-left:3px solid var(--primary);border-radius:12px;background:rgba(255,255,255,.03)}
.sub-switch>*{margin:0}
.form-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(230px,100%),1fr));gap:16px 18px;align-items:start}
.form-grid .field{margin:0}
.form-grid .field.wide,.form-grid .wide,.form-grid .form-actions{grid-column:1/-1}
.form-actions{display:flex;justify-content:flex-start;gap:10px}
.form-actions .btn{width:auto}
.field label{font:600 12px/1.3 var(--font-sans);color:var(--muted-foreground);letter-spacing:.02em}
.toolbar{padding:14px;border:1px solid var(--border);border-radius:var(--radius-sm);background:oklch(0.17 0.013 252 / 60%)}
.toolbar .btn{min-height:46px}
.toolbar .field select,.toolbar .field input{height:46px;min-height:46px}
.inline-form{flex-direction:row}
.sub-title{margin:8px 0 0;font:700 13px/1.4 var(--font-display);letter-spacing:.14em;text-transform:uppercase;color:var(--muted-foreground)}

/* Ações dentro de tabelas: botão pequeno que abre um mini formulário flutuante. */
.row-actions{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.row-act{display:flex;flex-direction:column;align-items:flex-end}
.row-act>summary{list-style:none;white-space:nowrap}
.row-act>summary::-webkit-details-marker{display:none}
.row-act[open]>summary{border-color:var(--primary);color:var(--primary)}
.row-form{width:min(300px,70vw);margin:8px 0 0 auto;text-align:left;display:flex;flex-direction:column;gap:10px;padding:14px;border:1px solid oklch(0.9 0.19 131 / 35%);border-radius:var(--radius-sm);background:oklch(0.16 0.013 252 / 98%);box-shadow:0 24px 60px -20px #000,0 0 30px -12px oklch(0.9 0.19 131 / 40%);animation:sub-in .35s cubic-bezier(.16,1,.3,1) both}
.row-form .field{margin:0}
.row-form .btn{width:100%}
table.data td:last-child{text-align:right}
table.data td{font-size:13.5px}

.badge-muted{color:var(--muted-foreground);border-color:var(--border-strong);background:oklch(0.22 0.012 252 / 60%)}
.mono-id{font:500 12px/1.4 var(--font-mono);color:var(--context);overflow-wrap:anywhere}
table.data .mono-id{white-space:nowrap;overflow-wrap:normal}
a.mono-id{text-decoration:none;border-bottom:1px dashed oklch(0.78 0.11 195 / 50%)}
a.mono-id:hover{color:var(--primary);border-color:var(--primary)}
.clip{display:inline-block;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom}
.err-text{color:oklch(0.85 0.1 25);font-size:12px}
.empty-state{margin:0;padding:22px;text-align:center;color:var(--muted-foreground);border:1px dashed var(--border-strong);border-radius:var(--radius-sm)}
.st-sub{display:block;font-size:12px;color:var(--muted-foreground);margin-top:4px}

.report-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}
.report-card{display:flex;flex-direction:column;gap:8px;padding:18px;border:1px solid var(--border);border-radius:var(--radius-sm);background:linear-gradient(160deg,oklch(0.2 0.015 252 / 90%),oklch(0.15 0.012 252 / 90%));color:var(--foreground);text-decoration:none;transition:transform .35s cubic-bezier(.16,1,.3,1),border-color .35s,box-shadow .35s}
.report-card svg{width:22px;height:22px;color:var(--primary)}
.report-card span{color:var(--muted-foreground);font-size:13px}
.report-card code{font:500 12px var(--font-mono);color:var(--context)}
.report-card:hover{transform:translateY(-3px);border-color:oklch(0.9 0.19 131 / 45%);box-shadow:0 14px 40px -18px oklch(0.9 0.19 131 / 45%)}
.role-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:0}
.role-list>div{padding:14px;border:1px solid var(--border);border-radius:var(--radius-sm);background:oklch(0.16 0.012 252 / 70%)}
.role-list dt{font-weight:700;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.role-list dd{margin:6px 0 0;color:var(--muted-foreground);font-size:13px}
.block-form{display:flex;flex-direction:column;gap:10px}
.bonus-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}
.bonus-card{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:12px;align-content:start;padding:22px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:linear-gradient(160deg,oklch(0.21 0.016 252 / 90%),oklch(0.155 0.012 252 / 90%));color:var(--foreground);text-decoration:none}
.bonus-card .badge{justify-self:end}
.bonus-card h2,.bonus-card p,.bonus-card .bonus-open{grid-column:1/-1;margin:0}
.bonus-card h2{font:700 21px/1.2 var(--font-display)}
.bonus-card p{color:var(--muted-foreground);font-size:15px;line-height:1.5}
.bonus-icon{display:grid;place-items:center;width:44px;height:44px;border-radius:var(--radius-sm);background:oklch(0.9 0.19 131 / 12%);color:var(--primary)}
.bonus-icon svg{width:22px;height:22px}
.bonus-open{display:inline-flex;align-items:center;gap:8px;font-weight:700;color:var(--primary)}
.bonus-open svg{width:16px;height:16px}
a.bonus-card{transition:border-color .2s,transform .2s}
a.bonus-card:hover,a.bonus-card:focus-visible{border-color:var(--primary);transform:translateY(-2px)}
.bonus-when{grid-column:1/-1;display:flex;flex-direction:column;gap:2px;padding-top:12px;border-top:1px solid var(--border-strong);font-size:14px;color:var(--muted-foreground)}
.bonus-when strong{color:var(--foreground);font-size:16px}
.bonus-card.is-waiting .bonus-icon{background:oklch(0.8 0.12 195 / 12%);color:var(--context)}
.bonus-card.is-locked .bonus-icon{background:oklch(0.75 0.16 52 / 12%);color:var(--warning)}
.bonus-card.is-locked h2{color:oklch(0.85 0.01 252)}
body.app .bonus-cta{border-color:oklch(0.9 0.19 131 / 45%)}
.bonus-cta form{margin:0}
.bonus-price{margin:0;font:700 26px/1.1 var(--font-display);color:var(--primary)}
.bonus-back{align-self:flex-start;color:var(--muted-foreground);font-size:14px;text-decoration:none;padding:6px 0}
.bonus-back:hover{color:var(--primary)}
.bonus-body{display:flex;flex-direction:column;gap:18px}
.bonus-soon{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:44px 24px;border:1px dashed var(--border-strong);border-radius:var(--radius-sm)}
.bonus-soon h2{margin:0;font:700 22px/1.2 var(--font-display)}
.bonus-soon p{margin:0;max-width:52ch;color:var(--muted-foreground);line-height:1.5}
.badge-stack{display:flex;flex-wrap:wrap;gap:4px}
.badge-app-cs2pro{color:oklch(0.84 0.11 225);border-color:oklch(0.72 0.14 235 / 50%);background:oklch(0.72 0.14 235 / 14%)}
.badge-app-academy{color:oklch(0.82 0.12 305);border-color:oklch(0.66 0.18 300 / 55%);background:oklch(0.66 0.18 300 / 16%)}
.badge-app-lobby{color:oklch(0.86 0.13 80);border-color:oklch(0.76 0.15 75 / 50%);background:oklch(0.76 0.15 75 / 14%)}
.badge svg{width:12px;height:12px;margin-right:6px}
.country-code{display:inline-flex;align-items:center;gap:6px;font:600 12px var(--font-mono)}
.country-code .flag{width:18px;height:auto;border-radius:2px}
.member-cell small{display:block;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.member-cell small .gp-id{font-size:11px}
.member-cell .country-code{margin-left:6px;vertical-align:middle;font-size:11px;color:var(--muted-foreground)}
@media (prefers-reduced-motion:reduce){.nav-sub[open] .nav-children,.row-form{animation:none!important}}
`;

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
  APP,
  ADMIN_UI,
  SUBSCRIBE_CSS,
  WEBAPP_CSS,
  BONUS_CSS,
].join('\n');
