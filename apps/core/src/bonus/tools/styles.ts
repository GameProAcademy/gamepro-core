/**
 * Estilo próprio das ferramentas dos bônus (/assets/bonus.css): documento separado do GamePro ID, sem herdar o /assets/id.css.
 * Uma cor por ferramenta (`--a`), vinda da paleta do jogo.
 */
import { FONT_FACES } from '../../ui/fonts.js';

export const BONUS_CSS = `${FONT_FACES}
:root{color-scheme:dark;--d:'Chakra Petch',ui-sans-serif,system-ui,sans-serif;--s:'IBM Plex Sans',ui-sans-serif,system-ui,sans-serif;--m:ui-monospace,SFMono-Regular,Menlo,monospace;
--bg:#07090c;--up:#10141a;--up2:#181d25;--line:#232a34;--fg:#f2f5f8;--mut:#98a3b1;--a:#a4ee65;--on:#0c1606;--good:#5fd68b;--bad:#ff8f6b;--ease:cubic-bezier(.2,.8,.2,1)}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%;background:var(--bg)}
body{margin:0;min-height:100dvh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font:400 16px/1.55 var(--s);-webkit-font-smoothing:antialiased}
body:has(.app-config){--a:#5fdcd6;--on:#04211f}
body:has(.app-calls){--a:#f0cf5e;--on:#231b02}
body:has(.app-tilt){--a:#9db8ff;--on:#0a1330}
body:has(.app-net){--a:#e6a4f2;--on:#240a2b}
h1,h2,h3{font-family:var(--d);line-height:1.1;margin:0;text-wrap:balance}
p{margin:0;text-wrap:pretty}
button,input{font:inherit;color:inherit}
button{cursor:pointer;touch-action:manipulation}
a{color:var(--a);text-underline-offset:3px}
:focus-visible{outline:2px solid var(--a);outline-offset:3px}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
.skip{position:absolute;left:-999px;z-index:30;padding:12px 18px;background:var(--a);color:var(--on)}
.skip:focus{left:12px;top:12px}
.nojs{padding:20px;text-align:center}

.top{position:sticky;top:0;z-index:10;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;padding:calc(10px + env(safe-area-inset-top)) clamp(12px,2.5vw,32px) 10px;background:rgb(7 9 12 / 82%);backdrop-filter:blur(16px)}
.top h1{font-size:17px;font-weight:600;text-align:center}
.back{justify-self:start;display:inline-flex;align-items:center;gap:10px;min-height:44px;padding:0 16px 0 12px;border-radius:99px;color:var(--fg);font-weight:500;text-decoration:none;transition:background .2s}
.back:hover{background:var(--up2)}
.back svg{transition:transform .25s var(--ease)}
.back:hover svg{transform:translateX(-3px)}
.back svg,.icon-btn svg{width:20px;height:20px}
.icon-btn{display:grid;place-items:center;flex:none;width:44px;height:44px;border:0;border-radius:99px;background:transparent;color:var(--mut);font-size:17px;transition:background .2s,color .2s}
.icon-btn:hover{background:var(--up2);color:var(--fg)}
.top-r{justify-self:end;display:flex}

.app{flex:1;display:flex;flex-direction:column;width:100%;max-width:1240px;margin:0 auto;padding:clamp(16px,3vw,40px) clamp(16px,3vw,40px) calc(28px + env(safe-area-inset-bottom))}
.saved{margin-top:auto;padding-top:36px;color:var(--mut);font-size:13px;text-align:center}
.saved+.saved{margin-top:0;padding-top:4px}
.note{color:var(--mut);font-size:14px;max-width:68ch}
.lead{color:var(--mut);max-width:62ch}
.warn{color:var(--bad);font-size:14px}
.warn:empty,.result:empty{display:none}
.empty{padding:56px 20px;text-align:center;color:var(--mut)}
.row{display:flex;flex-wrap:wrap;gap:12px}
.center{justify-content:center}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 22px;border:1px solid transparent;border-radius:12px;background:var(--a);color:var(--on);font:700 16px/1.1 var(--d);transition:transform .15s var(--ease),filter .2s,background .2s,border-color .2s}
.btn:hover{filter:brightness(1.08)}
.btn:active,.tile:active span,.results button:active,.days button:active{transform:scale(.97)}
.btn.ghost{background:transparent;border-color:var(--line);color:var(--fg)}
.btn.ghost:hover{background:var(--up2);filter:none}
.btn-lg{min-height:56px;padding:0 32px;font-size:18px;border-radius:14px}
.wide{width:100%}
.link{align-self:flex-start;min-height:44px;padding:0;border:0;background:none;color:var(--mut);font-size:14px;text-decoration:underline;text-underline-offset:4px}
.link:hover{color:var(--fg)}
.enter{animation:enter .35s var(--ease) both}
@keyframes enter{from{opacity:0;transform:translateY(10px)}}

.choice{min-width:0;margin:0;padding:0;border:0}
.choice legend{padding:0;margin-bottom:12px;color:var(--mut);font-size:15px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px}
.small .tiles{display:flex;flex-wrap:wrap}
.tile{position:relative;display:flex;cursor:pointer}
.tile input,.langs input,.checks input{position:absolute;opacity:0;width:100%;height:100%;inset:0;margin:0;cursor:pointer}
.tile span{flex:1;display:flex;flex-direction:column;justify-content:center;gap:4px;min-height:72px;padding:14px 18px;border-radius:14px;background:var(--up);box-shadow:inset 0 0 0 1px var(--line);transition:background .2s,box-shadow .2s,transform .15s var(--ease)}
.tile strong{font:600 18px/1.2 var(--d)}
.tile small{color:var(--mut);font-size:14px;line-height:1.4}
.tile:hover span{background:var(--up2)}
.tile input:checked+span{background:color-mix(in srgb,var(--a) 13%,var(--up));box-shadow:inset 0 0 0 2px var(--a)}
.tile input:focus-visible+span,.langs input:focus-visible+span{outline:2px solid var(--a);outline-offset:3px}
.small .tile span{min-height:48px;padding:10px 18px}
.small .tile strong{font-size:16px}
.big-num .tiles{grid-template-columns:repeat(3,1fr)}
.big-num .tile span{align-items:center;min-height:112px;gap:0}
.big-num strong{font-size:clamp(38px,6vw,54px);line-height:1}

.bar{height:8px;border-radius:99px;background:var(--up2);overflow:hidden}
.bar i{display:block;height:100%;width:calc(var(--p,0)*1%);border-radius:99px;background:var(--a);transition:width .6s var(--ease)}
.ring{position:relative;width:210px;aspect-ratio:1;flex:none}
.ring-xl{width:min(74vw,42vh,380px);min-width:230px}
.ring svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg)}
.ring circle{fill:none;stroke:var(--up2);stroke-width:5}
.ring .ring-p{stroke:var(--a);stroke-linecap:round;stroke-dasharray:calc(var(--p,0)*1px) 200px;transition:stroke-dasharray .4s linear}
.ring-in{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:14%;text-align:center}
.ring-big{font:700 46px/1 var(--d);font-variant-numeric:tabular-nums}
.ring-xl .ring-big{font-size:clamp(50px,8.5vh,84px)}
.ring-sub{color:var(--mut);font-size:16px;line-height:1.3}

.setup{width:100%;max-width:760px;margin:auto;display:flex;flex-direction:column;gap:32px}
.intro{display:flex;flex-direction:column;gap:10px}
.intro h2{font-size:clamp(34px,5.4vw,56px)}
.intro p{color:var(--mut);font-size:18px}
.setup .btn{align-self:flex-start}
.train{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:clamp(28px,5vw,72px);align-items:center;margin:auto 0}
.stage{display:flex;flex-direction:column;align-items:center;gap:22px;text-align:center}
.stage-day{display:flex;align-items:center;gap:14px;font:600 20px/1.2 var(--d)}
.stage-day span{padding-left:14px;border-left:1px solid var(--line);color:var(--a)}
.stage-text{max-width:30em;min-height:4.6em;font-size:clamp(17px,1.7vw,20px);line-height:1.5}
.is-end .ring-big{color:var(--a)}
.rail{display:flex;flex-direction:column;gap:34px}
.rail section{display:flex;flex-direction:column;gap:14px}
.rail h3{font-size:17px;font-weight:600}
.steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.steps button{display:flex;width:100%;min-height:50px;align-items:center;justify-content:space-between;gap:12px;padding:0 16px;border:0;border-radius:12px;background:transparent;color:var(--mut);text-align:left;transition:background .2s,color .2s}
.steps strong{font-weight:500}
.steps span{font-variant-numeric:tabular-nums;white-space:nowrap}
.steps button:hover{background:var(--up)}
.steps .is-now{background:var(--up2);color:var(--fg)}
.steps .is-now span,.steps .is-past{color:var(--a)}
.days{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
.days button{min-height:44px;border:0;border-radius:10px;background:var(--up);color:var(--mut);font:600 15px/1 var(--d);transition:background .2s,transform .15s var(--ease)}
.days button:hover{background:var(--up2);color:var(--fg)}
.days .is-done{background:color-mix(in srgb,var(--a) 24%,var(--up));color:var(--a)}
.days .is-now{box-shadow:0 0 0 2px var(--a);color:var(--fg)}
.finished{color:var(--a)}

.app-config,.app-tilt,.app-net{display:grid;grid-template-columns:210px minmax(0,1fr);grid-template-rows:1fr auto;column-gap:clamp(28px,5vw,76px)}
.app-config .saved,.app-tilt .saved,.app-net .saved{grid-column:1/-1}
.tabs{position:sticky;top:96px;align-self:start;display:flex;flex-direction:column;gap:4px}
.tabs button{position:relative;min-height:50px;padding:0 18px;border:0;border-radius:12px;background:transparent;color:var(--mut);font:600 17px/1.2 var(--d);text-align:left;transition:background .2s,color .2s}
.tabs button:hover{color:var(--fg)}
.tabs button[aria-selected=true]{background:var(--up2);color:var(--a)}
.panels{min-width:0;max-width:820px}
.panel{display:flex;flex-direction:column;gap:24px}
.panel>h2,.binds h2{font-size:clamp(30px,4vw,44px)}
.panel h3{margin-top:12px;font-size:20px}
.specs{margin:0}
.specs div{display:flex;justify-content:space-between;gap:20px;padding:13px 2px;border-bottom:1px solid var(--line)}
.specs dt{color:var(--mut)}
.specs dd{margin:0;font-weight:600;text-align:right}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:14px}
.num{display:flex;flex-direction:column;gap:8px}
.num span{color:var(--mut);font-size:15px}
.num input,.call-bar>input{width:100%;min-height:58px;padding:0 18px;border:1px solid var(--line);border-radius:14px;background:var(--up);font-size:18px;transition:border-color .2s}
.num input[type=number]{font:600 24px/1 var(--d);font-variant-numeric:tabular-nums}
input:focus-visible{outline:0;border-color:var(--a);box-shadow:0 0 0 1px var(--a)}
.readouts{grid-template-columns:repeat(2,minmax(0,1fr))}
.readout{display:flex;flex-direction:column;gap:6px}
.readout strong{font:700 clamp(36px,6.5vw,72px)/1 var(--d);color:var(--a);font-variant-numeric:tabular-nums}
.readout span{color:var(--mut)}
.keys{display:flex;flex-wrap:wrap;gap:18px}
.key{display:flex;flex-direction:column;align-items:center;gap:8px;color:var(--mut);font-size:14px;cursor:pointer}
.key input{width:84px;height:72px;padding:0 4px;border:1px solid var(--line);border-bottom-width:5px;border-radius:14px;background:var(--up2);color:var(--a);font:700 24px/1 var(--d);text-align:center;text-transform:uppercase;caret-color:transparent;transition:border-color .15s,transform .1s}
.key input.is-long{font-size:15px}
.key input::placeholder{color:#566273;opacity:1}
.key input:focus::placeholder{opacity:0}
.key input:focus{transform:translateY(2px);border-bottom-width:3px}
.files{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px;align-items:start}
.file{display:flex;flex-direction:column;align-items:flex-start;gap:14px;padding:20px;border-radius:16px;background:var(--up)}
.file strong{font:600 17px/1.3 var(--m);overflow-wrap:anywhere}
.file p{margin-top:6px;color:var(--mut);font-size:15px;line-height:1.45}
.file details{width:100%}
summary{padding:6px 0;color:var(--mut);font-size:14px;cursor:pointer}
pre{margin:8px 0 0;padding:14px;border-radius:10px;background:var(--bg);font:400 13px/1.7 var(--m);overflow-x:auto}
.how{margin:0;padding-left:22px;display:flex;flex-direction:column;gap:10px;max-width:68ch}
.how li::marker{color:var(--a);font-weight:600}
.cmd{min-height:46px;padding:0 18px;border:1px dashed var(--line);border-radius:12px;background:transparent;font:500 15px/1 var(--m);transition:border-color .2s}
.cmd:hover{border-color:var(--a)}
.checks{list-style:none;margin:0;padding:0}
.checks li+li{border-top:1px solid var(--line)}
.checks label{position:relative;display:flex;align-items:center;gap:16px;min-height:64px;padding:12px 2px;font-size:17px;line-height:1.4;cursor:pointer}
.checks i{display:grid;place-items:center;flex:none;width:30px;height:30px;border-radius:10px;box-shadow:inset 0 0 0 2px #465262;color:transparent;transition:background .2s,box-shadow .2s,transform .25s var(--ease)}
.checks svg{width:20px;height:20px;stroke-width:3}
.checks input:checked+i{background:var(--a);box-shadow:none;color:var(--on);transform:scale(1.06)}
.checks input:focus-visible+i{outline:2px solid var(--a);outline-offset:3px}
.checks input:checked~span{color:var(--mut)}
.versus{display:flex;flex-direction:column;gap:10px}
.versus .bar{height:18px}
.versus .bar:first-child i{background:#566273}
.result{font:700 clamp(26px,3.6vw,38px)/1.15 var(--d);color:var(--a)}
.result.is-bad{color:var(--bad)}

.app-calls{gap:18px}
.call-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px}
.call-bar>input{flex:1 1 220px;max-width:340px;min-height:52px;font-size:16px}
.langs{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:5px;border:0;border-radius:16px;background:var(--up)}
.langs label{position:relative;display:flex}
.langs span{display:flex;align-items:center;gap:9px;min-height:44px;padding:0 16px;border-radius:12px;color:var(--mut);font-weight:500;transition:background .2s,color .2s}
.langs img{width:22px;height:auto;border-radius:3px}
.langs input:checked+span{background:var(--a);color:var(--on)}
.chips{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:2px}
.chips button{flex:none;min-height:44px;padding:0 18px;border:1px solid var(--line);border-radius:99px;background:transparent;color:var(--mut);transition:background .2s,color .2s,border-color .2s}
.chips button:hover{color:var(--fg)}
.chips [aria-pressed=true]{border-color:var(--a);color:var(--a);background:color-mix(in srgb,var(--a) 10%,transparent)}
.chips .is-star{margin-left:auto}
[data-lines]{display:flex;flex-direction:column;gap:34px;margin-top:8px}
.group{display:flex;flex-direction:column;gap:14px}
.group h2{font-size:21px}
.lines{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:10px}
.line{display:flex;align-items:center;padding-right:8px;border-radius:16px;background:var(--up);transition:background .2s}
.line:hover{background:var(--up2)}
.line-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;min-height:84px;justify-content:center;padding:14px 8px 14px 20px;border:0;border-radius:16px;background:none;text-align:left}
.line-main strong{font:700 21px/1.2 var(--d)}
.line-main span{color:var(--mut);font-size:15px}
.line .icon-btn:hover{background:var(--line)}
.icon-btn.is-on,.icon-btn.is-star[aria-pressed=true]{color:var(--a)}
.binds{display:flex;flex-direction:column;gap:22px;width:100%;max-width:760px;margin:12px auto 0}
.bind{display:flex;align-items:center;gap:20px;padding:14px 0;border-bottom:1px solid var(--line)}
.bind>div{flex:1;min-width:0;display:flex;flex-direction:column}
.bind strong{font:600 19px/1.25 var(--d)}
.bind span{color:var(--mut);font-size:15px}
[data-binds-out]{display:flex;flex-direction:column;align-items:flex-start;gap:14px}

.ready{display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:clamp(24px,4vw,60px);align-items:center}
.ready-side{display:flex;flex-direction:column;align-items:center;gap:18px;text-align:center}
.ready-side .link{align-self:center}
.verdict{min-height:3.2em;font:600 18px/1.35 var(--d)}
.ready-side.is-go{--a:#a4ee65}
.ready-side.is-go .verdict{color:var(--a)}
.results{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.results button{min-height:76px;border:0;border-radius:16px;background:var(--up2);font:700 19px/1 var(--d);transition:filter .2s,transform .15s var(--ease)}
.results button:hover{filter:brightness(1.15)}
.results .is-win{background:color-mix(in srgb,var(--good) 22%,var(--up));color:var(--good)}
.results .is-loss{background:color-mix(in srgb,var(--bad) 20%,var(--up));color:var(--bad)}
.log-form,.rule{display:flex;flex-direction:column;gap:18px}
.is-hot strong{color:var(--bad)}
.stepper{display:flex;align-items:center;justify-content:space-between;gap:16px}
.stepper div{display:flex;align-items:center;gap:4px;padding:4px;border-radius:14px;background:var(--up)}
.stepper button{width:46px;height:46px;border:0;border-radius:11px;background:transparent;font-size:22px}
.stepper button:hover{background:var(--line)}
.stepper output{min-width:40px;text-align:center;font:700 22px/1 var(--d);font-variant-numeric:tabular-nums}
[data-history]{display:flex;flex-direction:column;gap:22px}
.form-strip{display:flex;gap:5px;height:34px;align-items:flex-end}
.form-strip i{flex:1;max-width:30px;height:50%;border-radius:5px;background:#566273}
.form-strip .is-win{height:100%;background:var(--good)}
.form-strip .is-loss{height:28%;background:var(--bad)}
.moods{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:24px}
.moods div:not(.bar){display:flex;flex-direction:column;gap:10px}
.moods span{color:var(--mut);font-size:14px}
.entries{list-style:none;margin:0;padding:0}
.entries li{display:grid;grid-template-columns:auto 84px 1fr auto;align-items:center;gap:16px;min-height:56px;border-bottom:1px solid var(--line)}
.entries time,.entries span{color:var(--mut)}
.entries span{min-width:0;overflow-wrap:anywhere}
.entries time{font-variant-numeric:tabular-nums}
.entries .is-win strong{color:var(--good)}
.entries .is-loss strong{color:var(--bad)}
.stop{width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:24px;border:0;background:#080b16;color:var(--fg)}
.stop[open]{display:grid;place-items:center;animation:fade .4s both}
.stop>div{display:flex;flex-direction:column;align-items:center;gap:30px;text-align:center}
.stop h2{max-width:20em;font-size:clamp(22px,3vw,32px);line-height:1.25}
@keyframes fade{from{opacity:0}}

.is-l0{--c:var(--good)}
.is-l1{--c:#f0cf5e}
.is-l2{--c:var(--bad)}
.ring[class*=is-l]{--a:var(--c)}
.net-steps button span,.net-steps .is-now span,.net-row h3 span{color:var(--c,var(--mut));font-weight:600}
.net-stage{display:grid;grid-template-columns:auto minmax(0,1fr);gap:24px clamp(24px,4vw,48px);align-items:center}
.net-stage .ring{width:220px}
.net-side{display:flex;flex-direction:column;align-items:flex-start;gap:22px}
.net-stage .row .btn{padding:0 24px}
.net-stage .ring-big{font-size:58px}
.net-stage .ring-big.is-word{font-size:33px;color:var(--c,var(--a))}
.net-stage .stage-text{min-height:6em;font-size:17px;align-content:center}
.net-bars{grid-column:1/-1;display:flex;align-items:flex-end;gap:1px;width:100%;height:56px}
.net-bars i{flex:0 1 calc(100%/150);min-width:1px;height:calc(var(--h,3)*1%);border-radius:2px 2px 0 0;background:var(--a)}
.net-bars .is-late{background:var(--bad)}
.net-found{display:flex;flex-direction:column;gap:36px}
.found{display:flex;flex-direction:column;align-items:flex-start;gap:14px}
.panel .found h3{margin:0;font-size:clamp(24px,3vw,32px);color:var(--a)}
.found p{max-width:60ch;font-size:18px}
.net-ping{max-width:420px;margin-top:10px}
.net-results{display:flex;flex-direction:column}
.net-row{padding:18px 0;border-top:1px solid var(--line)}
.net-row h3{display:flex;justify-content:space-between;gap:16px;margin:0 0 14px}
.net-row dl{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:0}
.net-row dt{color:var(--mut);font-size:14px}
.net-row dd{margin:2px 0 0;font:600 22px/1.2 var(--d);font-variant-numeric:tabular-nums}
.net-row .was{color:var(--mut);font:400 14px/1.4 var(--s)}
.net-isp{display:flex;flex-direction:column;align-items:flex-start;gap:18px}
.net-msg{width:100%;padding:22px;border-radius:16px;background:var(--up);white-space:pre-line;user-select:text}

html:has(dialog[open]){overflow:hidden}
.guide{width:min(600px,calc(100vw - 28px));max-height:min(860px,calc(100dvh - 28px));margin:auto;padding:0;border:1px solid rgb(255 255 255 / 20%);border-radius:28px;overflow:hidden;color:var(--fg);background:radial-gradient(90% 60% at 0 0,color-mix(in srgb,var(--a) 20%,transparent),transparent 72%),linear-gradient(160deg,rgb(62 74 92 / 46%),rgb(18 23 31 / 40%));backdrop-filter:blur(26px) saturate(1.9) brightness(.8);-webkit-backdrop-filter:blur(26px) saturate(1.9) brightness(.8);box-shadow:inset 0 1px 0 rgb(255 255 255 / 26%),0 40px 110px rgb(0 0 0 / 65%)}
.guide[open]{display:flex;flex-direction:column;animation:glass .5s var(--ease) both}
.guide::backdrop{background:rgb(4 6 9 / 30%);animation:fade .35s both}
@keyframes glass{from{opacity:0;transform:translateY(22px) scale(.96)}}
.guide-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:22px;padding:clamp(24px,4.6vw,38px) clamp(20px,4.6vw,38px) 20px;scrollbar-width:thin;scrollbar-color:rgb(255 255 255 / 30%) transparent;mask-image:linear-gradient(#000 calc(100% - 26px),transparent)}
.guide-scroll:focus-visible{outline-offset:-4px;border-radius:28px}
.guide h2{padding-right:44px;font-size:clamp(25px,4vw,34px)}
.guide section{display:flex;flex-direction:column;gap:7px}
.guide h3{font-size:16px;font-weight:600;color:var(--a)}
.guide p{color:#dde4ec}
.guide ol{list-style:none;counter-reset:g;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:14px}
.guide li{counter-increment:g;display:flex;gap:14px;color:#dde4ec;line-height:1.5}
.guide li::before{content:counter(g);flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:10px;background:color-mix(in srgb,var(--a) 20%,transparent);color:var(--a);font:700 16px/1 var(--d)}
.guide li span{padding-top:2px}
.guide form{padding:12px clamp(20px,4.6vw,38px) clamp(20px,4vw,30px)}
.guide .guide-x{position:absolute;top:14px;right:14px;padding:0}
.guide-x .icon-btn{color:var(--fg);background:rgb(255 255 255 / 8%)}
@media (prefers-reduced-transparency:reduce){.guide{background:var(--up)}}
.toast{position:fixed;left:50%;bottom:calc(26px + env(safe-area-inset-bottom));z-index:20;max-width:calc(100vw - 32px);padding:13px 22px;border-radius:99px;background:var(--fg);color:#0b0e12;font-weight:600;opacity:0;transform:translate(-50%,16px);pointer-events:none;transition:opacity .25s,transform .3s var(--ease)}
.toast.is-on{opacity:1;transform:translate(-50%,0)}

@media (max-width:860px){
.train{grid-template-columns:minmax(0,1fr);margin:0}
.app-config,.app-tilt,.app-net{display:flex;gap:22px}
.tabs{top:calc(64px + env(safe-area-inset-top));z-index:5;align-self:stretch;flex-direction:row;margin:0 calc(-1*clamp(16px,3vw,40px));padding:6px clamp(16px,3vw,40px);overflow-x:auto;scrollbar-width:none;background:var(--bg)}
.tabs button{flex:none;min-height:46px;font-size:16px}
.panels{max-width:none}
.ready{grid-template-columns:minmax(0,1fr)}
.ready-side{order:-1}
.ready-side .verdict{min-height:0}
.ready-side .ring{width:150px}
.ready-side .ring-big{font-size:34px}
.chips{margin:0 -16px;padding:2px 16px}
.chips .is-star{margin-left:0;order:-1}
.call-bar>input{max-width:none;flex-basis:100%}
.langs{width:100%;display:grid;grid-template-columns:1fr 1fr}
.langs span{flex:1;font-size:15px;padding:0 12px}
}
@media (max-width:520px){
.back span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
.back{padding:0 12px}
.top{grid-template-columns:auto 1fr auto;gap:4px}
.top h1{overflow:hidden;font-size:16px;text-overflow:ellipsis;white-space:nowrap;text-align:left}
.stage .row{width:100%}
.stage .row .btn{flex:1 1 130px;padding:0 14px}
.setup .btn{align-self:stretch}
.net-stage{grid-template-columns:minmax(0,1fr);justify-items:center;gap:16px}
.net-side{align-items:stretch;width:100%;gap:16px;text-align:center}
.net-stage .stage-text{margin:0 auto;min-height:4.6em}
.net-stage .row .btn{flex:1 1 130px;padding:0 12px}
.stack .tiles{grid-template-columns:1fr}
.stack .tile span{min-height:64px}
.big-num .tile span{min-height:96px}
.stop .btn{width:100%}
.keys{gap:12px;justify-content:space-between}
.key input{width:70px}
.entries li{grid-template-columns:auto auto 1fr auto;gap:12px}
}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;
