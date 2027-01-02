/** App GamePro: escolha de área (/app) e instalação (/app/install). Parte de /assets/id.css. */
export const WEBAPP_CSS = `
[hidden]{display:none!important}
.app-chip{cursor:pointer;background:transparent;gap:8px;color:var(--primary);border-color:oklch(0.9 0.19 131 / 45%)}
.app-chip svg{width:14px;height:14px}
.app-chip:hover{background:oklch(0.9 0.19 131 / 12%)}
button.nav-item{width:100%;background:none;text-align:left;cursor:pointer}
.hub-me{display:block;text-decoration:none;line-height:0}
.hub{max-width:1180px;min-height:calc(100dvh - 90px);margin:0 auto;padding:12px clamp(16px,3vw,40px) calc(28px + env(safe-area-inset-bottom));display:flex;flex-direction:column;justify-content:center;gap:clamp(20px,3vh,36px)}
.hub-head{display:grid;gap:10px;text-align:center;justify-items:center}
.hub-head h1{font-size:clamp(26px,3.6vw,46px);text-wrap:balance}
.areas{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}
.area{--c:oklch(0.9 0.19 131);animation:area-in .9s cubic-bezier(.16,1,.3,1) both}
.area-academy{--c:oklch(0.83 0.14 92)}.area-lobby{--c:oklch(0.8 0.12 215)}.area-account{--c:oklch(0.76 0.13 300)}
/* Bônus: faixa inteira embaixo das áreas */
.area-bonus{--c:oklch(0.82 0.15 60);grid-column:1/-1}
.area.area-bonus a{min-height:0;flex-direction:row;align-items:center;gap:22px;padding:18px 24px}
.area-bonus .area-art{width:64px;height:64px;border-radius:18px;flex:none}.area-bonus .area-art svg{width:38px;height:38px}
.area-bonus .area-copy{margin:0;flex:1;min-width:0;gap:3px}.area-bonus .area-copy>span{min-height:0}
.area-i4{animation-delay:.4s}.area-i1{animation-delay:.1s}.area-i2{animation-delay:.2s}.area-i3{animation-delay:.3s}
.area a{position:relative;isolation:isolate;overflow:hidden;height:100%;min-height:clamp(300px,44vh,390px);display:flex;flex-direction:column;justify-content:space-between;gap:18px;padding:26px 24px 24px;border-radius:20px;border:1px solid color-mix(in oklab,var(--c) 32%,transparent);background:radial-gradient(120% 70% at 50% 0%,color-mix(in oklab,var(--c) 17%,transparent),transparent 70%),var(--gradient-surface);color:var(--foreground);text-decoration:none;transition:transform .5s cubic-bezier(.16,1,.3,1),border-color .4s,box-shadow .5s}
.area a::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(115deg,transparent 42%,color-mix(in oklab,var(--c) 14%,transparent) 50%,transparent 58%);transform:translateX(-100%)}
.area a:hover,.area a:focus-visible{color:var(--foreground);transform:translateY(-6px);border-color:var(--c);box-shadow:0 26px 60px -30px var(--c)}
.area a:hover::after{transform:translateX(100%);transition:transform 1.2s ease}
.area a:active{transform:scale(.985)}
.area-art{display:grid;place-items:center;width:92px;height:92px;border-radius:24px;color:var(--c);background:color-mix(in oklab,var(--c) 12%,transparent);border:1px solid color-mix(in oklab,var(--c) 30%,transparent)}
.area-art svg{width:54px;height:54px}
.area-copy{display:grid;gap:6px;margin-top:auto}
.area-copy strong{font:700 24px/1.1 var(--font-display)}
.area-copy>span{color:var(--muted-foreground);font-size:15px;line-height:1.45;min-height:2.9em}
.area-copy .area-note{min-height:0;display:inline-flex;align-items:center;gap:7px;margin-top:4px;color:var(--c);font-size:13px;font-weight:600}
.area-note svg{width:14px;height:14px;flex:none}
.area-go{display:inline-flex;align-items:center;gap:9px;font:700 14px/1 var(--font-display);letter-spacing:.1em;text-transform:uppercase;color:var(--c)}
.area-go svg{width:16px;height:16px;transition:transform .3s}
.area a:hover .area-go svg{transform:translateX(5px)}
.area a:not([data-area-state=open]) .area-art{opacity:.55}
.hub-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px 26px}
.hub-foot .btn{width:auto;white-space:nowrap}.hub-foot .btn svg{width:18px;height:18px;flex:none}
.hub-out{color:var(--muted-foreground);font-size:15px;padding:12px 8px;text-decoration:none}
.hub-out:hover{color:var(--foreground);text-decoration:underline}
.app-install{max-width:620px;min-height:calc(100dvh - 90px);margin:0 auto;padding:12px 16px 40px;display:grid;align-items:center}
.app-install .panel{display:grid;gap:18px;justify-items:center;text-align:center;padding:clamp(26px,5vw,46px)}
.app-icon{width:96px;height:96px;border-radius:24px;box-shadow:0 20px 50px -18px oklch(0.9 0.19 131 / 60%)}
.app-install .panel>div{width:100%;display:grid;gap:14px;justify-items:center}
.app-install .btn{max-width:360px}
.app-go{min-height:58px;font-size:17px}
.app-go-busy,.app-go[aria-busy=true] .app-go-idle{display:none}
.app-go[aria-busy=true] .app-go-busy{display:inline}
.app-go[aria-busy=true]{pointer-events:none;opacity:.8}
.app-chips{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;justify-content:center;gap:10px}
.app-chips li{--c:oklch(0.9 0.19 131);display:inline-flex;align-items:center;gap:8px;padding:8px 13px;border-radius:99px;border:1px solid color-mix(in oklab,var(--c) 35%,transparent);font-size:14px;font-weight:600}
.app-chips svg{width:20px;height:20px;color:var(--c)}
.app-chips .area-academy{--c:oklch(0.83 0.14 92)}.app-chips .area-lobby{--c:oklch(0.8 0.12 215)}.app-chips .area-account{--c:oklch(0.76 0.13 300)}
.app-steps{list-style:none;counter-reset:s;margin:0;padding:0;display:grid;gap:10px;width:100%;max-width:440px;text-align:left}
.app-steps li{counter-increment:s;display:flex;gap:14px;align-items:center;padding:14px 16px;border-radius:14px;border:1px solid var(--border);background:oklch(0.17 0.013 252 / 70%);line-height:1.4}
.app-steps li::before{content:counter(s);flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:10px;font:700 17px/1 var(--font-display);color:var(--primary);background:oklch(0.9 0.19 131 / 14%)}
@keyframes area-in{from{opacity:0;transform:translateY(30px)}}
@media (max-width:980px){.areas{grid-template-columns:repeat(2,minmax(0,1fr))}.area a{min-height:230px}}
@media (max-width:640px){
.hub{justify-content:flex-start}
.areas{grid-template-columns:minmax(0,1fr);gap:12px}
.area a{min-height:0;flex-direction:row;align-items:center;gap:16px;padding:16px}
.area-art{width:64px;height:64px;border-radius:18px;flex:none}.area-art svg{width:38px;height:38px}
.area-copy{margin:0;flex:1;min-width:0;gap:3px}.area-copy strong{font-size:20px}.area-copy>span{font-size:14px;min-height:0}
.area.area-bonus a{gap:16px;padding:16px}.area-go{font-size:0;gap:0}.area-go svg{width:22px;height:22px}
.app-chip span{display:none}
}
@media (prefers-reduced-motion:reduce){.area{animation:none}.area a,.area a::after,.area-go svg{transition:none}}
`;
