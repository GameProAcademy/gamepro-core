/** Estilos da página pública /subscribe (billing/subscribe-page.ts); entra no /assets/id.css. */
export const SUBSCRIBE_CSS = `
.pp-body{margin:0;min-height:100dvh;overflow-x:hidden;background:var(--background-deep);color:var(--foreground);font-family:var(--font-sans);display:flex;flex-direction:column}
.pp-bg{position:fixed;inset:0;pointer-events:none;z-index:0;overflow:hidden}
.pp-glow{position:absolute;width:70vmax;height:70vmax;right:-18vmax;top:-30vmax;background:radial-gradient(closest-side,oklch(0.9 0.19 131 / 22%),transparent 70%);filter:blur(10px)}
.pp-grid{position:absolute;inset:0;background-image:linear-gradient(oklch(1 0 0 / 4%) 1px,transparent 1px),linear-gradient(90deg,oklch(1 0 0 / 4%) 1px,transparent 1px);background-size:44px 44px;mask-image:radial-gradient(ellipse at 70% 40%,#000 20%,transparent 75%)}
.pp-top{position:relative;z-index:10;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:clamp(10px,2vh,22px) clamp(16px,4vw,56px)}
.pp-top .brand-logo{height:26px;width:auto}
.pp-main{position:relative;z-index:1;flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);align-items:center;gap:clamp(20px,4vw,64px);padding:0 clamp(16px,4vw,56px) clamp(10px,2.5vh,28px);max-width:1280px;width:100%;margin:0 auto;box-sizing:border-box}
.pp-eyebrow{font:700 12px/1 var(--font-display);letter-spacing:.28em;text-transform:uppercase;color:var(--primary)}
.pp-h1{font:700 clamp(28px,4.6vw,58px)/1.02 var(--font-display);letter-spacing:-.01em;margin:clamp(8px,1.6vh,16px) 0;text-wrap:balance}
.pp-lead{color:var(--muted-foreground);font-size:clamp(14px,1.25vw,17px);line-height:1.5;margin:0 0 clamp(10px,2vh,22px);max-width:46ch}
.pp-trust{list-style:none;margin:0 0 clamp(10px,2.2vh,24px);padding:0;display:grid;gap:8px;font-size:14px}
.pp-trust li,.pp-feats li{display:flex;gap:9px;align-items:center}
.pp-ic{width:18px;height:18px;flex:none;color:var(--primary)}
.pp-login{display:inline-flex;font:600 13px/1 var(--font-display);letter-spacing:.06em;text-transform:uppercase;color:var(--foreground);text-decoration:none;border:1px solid var(--border-strong);border-radius:10px;padding:12px 16px}
.pp-signed{margin:0;font-size:13px;color:var(--muted-foreground)}
.pp-narrow{display:none}
.pp-login:hover{border-color:var(--primary);color:var(--primary)}
.pp-offer{display:flex;flex-direction:column;align-items:center;gap:clamp(10px,1.8vh,18px);min-width:0}
.pp-radio{position:absolute;width:1px;height:1px;min-height:0;margin:0;padding:0;opacity:0;pointer-events:none}
.pp-toggle{display:inline-flex;padding:4px;border-radius:999px;background:oklch(0.2 0.014 252 / 80%);border:1px solid var(--border);backdrop-filter:blur(8px)}
.pp-toggle label{cursor:pointer;font:700 13px/1 var(--font-display);letter-spacing:.06em;text-transform:uppercase;padding:10px 16px;border-radius:999px;color:var(--muted-foreground);display:inline-flex;gap:8px;align-items:center;user-select:none}
.pp-toggle-save{font:700 10px/1 var(--font-sans);text-transform:none;letter-spacing:0;padding:4px 7px;border-radius:999px;background:oklch(0.9 0.19 131 / 18%);color:var(--primary)}
#bill-y:checked~.pp-toggle label[for=bill-y],#bill-m:checked~.pp-toggle label[for=bill-m]{background:var(--gradient-primary);color:var(--primary-foreground)}
#bill-y:checked~.pp-toggle label[for=bill-y] .pp-toggle-save{background:oklch(0.22 0.05 133 / 25%);color:var(--primary-foreground)}
.pp-radio:focus-visible~.pp-toggle{outline:2px solid var(--ring);outline-offset:3px}
#bill-y:checked~.pp-cards .pp-m,#bill-m:checked~.pp-cards .pp-y{display:none}
.pp-cards{display:grid;gap:clamp(10px,1.6vw,20px);width:100%;justify-items:center}
.pp-cards.pp-n2{grid-template-columns:repeat(2,minmax(0,1fr))}
.pp-cards.pp-n3{grid-template-columns:repeat(3,minmax(0,1fr))}
.pp-card{position:relative;width:100%;max-width:420px;box-sizing:border-box;padding:clamp(16px,2.6vh,30px) clamp(18px,2vw,30px);border-radius:18px;background:linear-gradient(165deg,oklch(0.25 0.018 252 / 92%),oklch(0.19 0.014 252 / 92%));border:1px solid var(--border-strong);box-shadow:var(--shadow-card);backdrop-filter:blur(14px);overflow:hidden}
.pp-card.pp-featured,#bill-y:checked~.pp-cards .pp-card-y,#bill-m:checked~.pp-cards .pp-card-m{border-color:oklch(0.9 0.19 131 / 55%);box-shadow:var(--shadow-glow),var(--shadow-card)}
.pp-card.pp-featured::before,#bill-y:checked~.pp-cards .pp-card-y::before,#bill-m:checked~.pp-cards .pp-card-m::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1px;background:linear-gradient(130deg,oklch(0.9 0.19 131 / 90%),transparent 40%,transparent 60%,oklch(0.75 0.185 133 / 70%));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
.pp-intervals .pp-card{transition:opacity .2s,transform .2s}
#bill-y:checked~.pp-cards .pp-card-m,#bill-m:checked~.pp-cards .pp-card-y{opacity:.78}
#bill-y:checked~.pp-cards .pp-card-y,#bill-m:checked~.pp-cards .pp-card-m{transform:translateY(-4px)}
.pp-kicker{display:block;font:700 11px/1 var(--font-display);letter-spacing:.22em;text-transform:uppercase;color:var(--muted-foreground);margin-bottom:8px}
.pp-off{color:var(--muted-foreground);text-decoration:line-through;text-decoration-color:oklch(1 0 0 / 25%)}
.pp-ic-x{color:var(--muted-foreground)}
.pp-badge{position:absolute;top:14px;right:14px;font:700 10px/1 var(--font-display);letter-spacing:.14em;text-transform:uppercase;padding:6px 10px;border-radius:999px;background:var(--gradient-primary);color:var(--primary-foreground)}
.pp-name{font:700 clamp(18px,1.8vw,22px)/1.1 var(--font-display);margin:0 0 clamp(8px,1.6vh,16px);letter-spacing:.02em}
.pp-price{display:flex;align-items:baseline;gap:4px 6px;flex-wrap:wrap}
.pp-amount{font:700 clamp(30px,3.1vw,46px)/1 var(--font-display);letter-spacing:-.02em;white-space:nowrap}
.pp-per{white-space:nowrap}
.pp-per{color:var(--muted-foreground);font-weight:600}
.pp-save{margin-left:6px;font:700 11px/1 var(--font-sans);padding:5px 8px;border-radius:999px;background:oklch(0.72 0.15 155 / 18%);color:var(--success);align-self:center}
.pp-billed{margin:6px 0 clamp(10px,2vh,20px);color:var(--muted-foreground);font-size:13px}
.pp-feats{list-style:none;padding:0;margin:0 0 clamp(12px,2.2vh,22px);display:grid;gap:clamp(6px,1.1vh,10px);font-size:15px}
.pp-bonus span{color:var(--primary);font-weight:600}
.pp-new{display:inline-flex;align-self:flex-start;letter-spacing:.12em;padding:8px 14px;border-radius:999px;background:var(--gradient-primary);color:var(--primary-foreground)}
.pp-amount.pp-free{color:var(--primary);font-size:clamp(28px,2.5vw,38px);line-height:1.1}
.pp-billed.pp-then{color:var(--foreground);font-size:16px;font-weight:600}
.pp-note{margin:0;max-width:60ch;text-align:center;font-size:13px;line-height:1.45;color:var(--muted-foreground)}
.pp-cta{width:100%;min-height:52px;border:0;border-radius:12px;cursor:pointer;font:700 15px/1 var(--font-display);letter-spacing:.12em;text-transform:uppercase;background:var(--gradient-primary);color:var(--primary-foreground);box-shadow:0 10px 30px -12px oklch(0.9 0.19 131 / 70%);position:relative;overflow:hidden;isolation:isolate;transition:transform .18s cubic-bezier(.2,.8,.3,1.2),filter .18s,box-shadow .18s}
.pp-cta:focus-visible{outline:2px solid var(--foreground);outline-offset:3px}
.pp-region{display:flex;gap:10px;align-items:center;font-size:12px;color:var(--muted-foreground);position:relative}
.pp-regions summary{cursor:pointer;color:var(--foreground);text-decoration:underline;text-underline-offset:3px;list-style:none}
.pp-regions summary::-webkit-details-marker{display:none}
.pp-region-list{position:absolute;bottom:calc(100% + 8px);right:0;display:grid;gap:2px;min-width:180px;padding:8px;border-radius:12px;background:var(--card);border:1px solid var(--border-strong);box-shadow:var(--shadow-card);z-index:5}
.pp-region-list a{color:var(--foreground);text-decoration:none;padding:8px 10px;border-radius:8px}
.pp-region-list a:hover{background:var(--muted)}
.pp-empty{color:var(--muted-foreground)}
.pp-fold{position:relative;z-index:1;min-height:100dvh;display:flex;flex-direction:column}
.pp-links{display:flex;flex-wrap:wrap;align-items:center;gap:14px 22px}
.pp-more-link{display:inline-block;padding:10px 0;font-size:14px;color:var(--foreground);text-underline-offset:4px}
.pp-more-link:hover{color:var(--primary)}
.pp-more{position:relative;z-index:1;display:grid;gap:clamp(56px,9vh,96px);max-width:1280px;width:100%;margin:0 auto;padding:clamp(40px,7vh,72px) clamp(16px,4vw,56px) clamp(48px,8vh,88px);box-sizing:border-box}
.pp-h2{font:700 clamp(24px,2.8vw,36px)/1.12 var(--font-display);margin:0 0 clamp(20px,3.5vh,32px);text-wrap:balance}
.pp-shots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(18px,2.4vw,32px)}
.pp-shot img{display:block;width:100%;height:auto;border-radius:14px;border:1px solid var(--border-strong);box-shadow:var(--shadow-card)}
.pp-shot h3{font:700 19px/1.25 var(--font-display);margin:18px 0 6px}
.pp-shot p{margin:0;font-size:15px;line-height:1.5;color:var(--muted-foreground)}
.pp-voices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(18px,2.4vw,32px)}
.pp-voice{margin:0;display:flex;flex-direction:column;gap:18px;padding-top:18px;border-top:2px solid var(--primary)}
.pp-voice blockquote{margin:0;flex:1;font-size:16px;line-height:1.55}
.pp-voice figcaption{display:flex;align-items:center;gap:12px;font-size:13px;color:var(--muted-foreground)}
.pp-voice figcaption img{border-radius:50%;object-fit:cover}
.pp-voice figcaption b{display:block;font-size:14px;color:var(--foreground)}
.pp-small{margin:20px 0 0;font-size:13px;color:var(--muted-foreground)}
.pp-faq{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.9fr);gap:clamp(12px,4vw,56px)}
.pp-q{border-top:1px solid var(--border-strong)}
.pp-q:last-child{border-bottom:1px solid var(--border-strong)}
.pp-q summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:16px;padding:16px 0;font-weight:600;font-size:16px}
.pp-q summary::-webkit-details-marker{display:none}
.pp-q summary::after{content:"+";color:var(--primary);font:700 20px/1 var(--font-display)}
.pp-q[open] summary::after{content:"–"}
.pp-q summary:focus-visible,.pp-more-link:focus-visible{outline:2px solid var(--ring);outline-offset:3px}
.pp-q p{margin:0;padding:0 32px 18px 0;color:var(--muted-foreground);font-size:15px;line-height:1.55;max-width:65ch}
.pp-back{margin:0;text-align:center}
.pp-cta-a{display:inline-flex;align-items:center;justify-content:center;width:auto;min-width:280px;box-sizing:border-box;padding:0 28px;text-decoration:none}
@media (max-width:900px){.pp-shots,.pp-voices,.pp-faq{grid-template-columns:1fr}.pp-shots,.pp-voices{gap:36px}.pp-more-link{padding:2px 0}}
@media (prefers-reduced-motion:no-preference){html:has(.pp-body){scroll-behavior:smooth}}
/* Efeitos dos botões: brilho que atravessa e aura no plano em destaque; subir no hover, afundar no clique. */
.pp-cta::after{content:"";position:absolute;z-index:-1;top:0;bottom:0;left:0;width:45%;background:linear-gradient(100deg,transparent,oklch(1 0 0 / 60%),transparent);transform:translateX(-120%) skewX(-18deg);pointer-events:none}
.pp-cta:hover{transform:translateY(-3px) scale(1.015);filter:brightness(1.08);box-shadow:0 16px 36px -10px oklch(0.9 0.19 131 / 85%)}
.pp-cta:hover::after{animation:pp-shine .75s ease-out}
.pp-cta:active,.pp-login:active{transform:translateY(1px) scale(.975);transition-duration:.06s}
.pp-featured .pp-cta:not(:hover),#bill-y:checked~.pp-cards .pp-card-y .pp-cta:not(:hover),#bill-m:checked~.pp-cards .pp-card-m .pp-cta:not(:hover){animation:pp-aura 2.8s ease-in-out infinite}
.pp-featured .pp-cta:not(:hover)::after,#bill-y:checked~.pp-cards .pp-card-y .pp-cta:not(:hover)::after,#bill-m:checked~.pp-cards .pp-card-m .pp-cta:not(:hover)::after{animation:pp-shine-loop 3.6s ease-in-out infinite}
.pp-login{transition:transform .18s,border-color .18s,color .18s,box-shadow .18s}
.pp-login:hover{transform:translateY(-2px);box-shadow:0 0 22px -6px oklch(0.9 0.19 131 / 60%)}
.pp-toggle label{transition:color .18s,transform .12s}
.pp-toggle label:hover{color:var(--foreground)}
.pp-toggle label:active{transform:scale(.95)}
@keyframes pp-shine{to{transform:translateX(340%) skewX(-18deg)}}
@keyframes pp-shine-loop{0%,55%{transform:translateX(-120%) skewX(-18deg)}85%,100%{transform:translateX(340%) skewX(-18deg)}}
@keyframes pp-aura{0%,100%{box-shadow:0 10px 30px -12px oklch(0.9 0.19 131 / 60%)}50%{box-shadow:0 10px 40px -6px oklch(0.9 0.19 131 / 95%)}}
@media (prefers-reduced-motion:reduce){.pp-body *,.pp-body *::before,.pp-body *::after{animation:none!important;transition:none!important}}
@media (max-width:900px){
  .pp-main{grid-template-columns:1fr;align-content:center;gap:clamp(8px,1.6vh,18px)}
  .pp-hero{text-align:center;display:flex;flex-direction:column;align-items:center}
  .pp-lead{display:none}
  .pp-trust{display:none}
  .pp-wide{display:none}
  .pp-narrow{display:inline-flex}
  .pp-login{padding:12px 14px;font-size:12px}
  .pp-h1{font-size:clamp(24px,7vw,34px);margin:6px 0 0}
  .pp-new{align-self:center;font-size:11px;padding:7px 12px}
  .pp-cards.pp-n2,.pp-cards.pp-n3{grid-template-columns:1fr}
  /* Mensal e Anual em fila: desliza com o dedo e um pedaço do próximo card fica à vista na lateral. */
  .pp-cards.pp-intervals{--pp-edge:clamp(16px,4vw,56px);display:flex;gap:12px;width:calc(100% + 2*var(--pp-edge));box-sizing:border-box;margin:-14px calc(-1*var(--pp-edge)) -36px;padding:14px var(--pp-edge) 36px;scroll-padding-inline:var(--pp-edge);overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;scrollbar-width:none}
  .pp-cards.pp-intervals::-webkit-scrollbar{display:none}
  .pp-intervals .pp-card{flex:0 0 min(420px,calc(100% - 40px));display:flex;flex-direction:column;scroll-snap-align:start;scroll-snap-stop:always;transform:none!important}
  .pp-intervals .pp-card form{margin-top:auto}
  }
@media (max-width:900px) and (min-height:880px){.pp-lead{display:block;font-size:14px;margin:8px 0 0}}
@media (max-width:389px){.pp-intervals .pp-card .pp-save{display:none}.pp-intervals .pp-amount{font-size:28px}}
@media (max-width:900px) and (max-height:700px){.pp-intervals .pp-card{padding-block:14px}.pp-intervals .pp-feats{font-size:14px;gap:4px;margin-bottom:12px}.pp-intervals .pp-billed{margin-bottom:8px}.pp-intervals .pp-cta{min-height:48px}}
@media (max-height:640px){.pp-trust,.pp-lead{display:none}.pp-feats{font-size:13px}.pp-amount{font-size:34px}.pp-cta{min-height:44px}}
`;
