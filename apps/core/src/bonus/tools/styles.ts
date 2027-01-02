/** Estilo das ferramentas dos bônus (prefixo `bt-`). */
export const BONUS_CSS = `
.bt{display:flex;flex-direction:column;gap:18px}
.bt [hidden]{display:none!important}
.bt [data-plan]{display:flex;flex-direction:column;gap:18px}
.bt-card h3{margin-top:8px}
.bt-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:14px;align-items:end}
.bt-actions{display:flex;flex-wrap:wrap;gap:10px}
.bt-actions .btn{flex:0 1 auto}
.bt-big{font:700 24px/1.2 var(--font-display);color:var(--primary);font-variant-numeric:tabular-nums}
.bt-big:empty,.bt-warn:empty,.bt-verdict:empty{display:none}
.bt-warn{color:var(--warning);font-size:14px}
.bt-checks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.bt-checks label{display:flex;gap:12px;align-items:flex-start;padding:10px 0;font-weight:400;font-size:15px;line-height:1.5;cursor:pointer}
.bt-checks input{flex:none;width:20px;height:20px;min-height:0;margin:1px 0 0;padding:0;accent-color:#a4ee65}
.bt-checks input:checked+span{color:var(--muted-foreground)}
.bt-verdict{padding:12px 14px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);font-weight:600}
.bt-verdict.is-go{border-color:oklch(0.9 0.19 131 / 50%);color:var(--primary)}
.bt-verdict.is-almost{border-color:oklch(0.75 0.16 52 / 50%);color:var(--warning)}
.bt-verdict.is-wait{border-color:oklch(0.8 0.12 195 / 50%);color:var(--context)}
.bt-progress{display:flex;flex-direction:column;gap:8px}
.bt-progress strong{font:700 20px/1.2 var(--font-display)}
.bt-progress progress{width:100%;height:10px;border:0;border-radius:99px;overflow:hidden;background:var(--muted);appearance:none}
.bt-progress progress::-webkit-progress-bar{background:var(--muted)}
.bt-progress progress::-webkit-progress-value{background:#a4ee65}
.bt-progress progress::-moz-progress-bar{background:#a4ee65}
.bt-day-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.bt-blocks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.bt-blocks li{padding:14px;border:1px solid var(--border);border-radius:var(--radius-sm);background:oklch(0.16 0.012 252 / 70%)}
.bt-blocks li.is-now{border-color:var(--primary)}
.bt-blocks p{margin-top:4px;color:oklch(0.85 0.01 252)}
.bt-block-head{display:flex;justify-content:space-between;gap:12px}
.bt-min{color:var(--primary);font-weight:600;white-space:nowrap}
.bt-days{display:grid;grid-template-columns:repeat(auto-fill,minmax(44px,1fr));gap:8px}
.bt-dot{min-height:44px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:transparent;color:var(--foreground);font:600 15px/1 var(--font-display);cursor:pointer}
.bt-dot:hover{border-color:var(--primary)}
.bt-dot.is-done{background:oklch(0.9 0.19 131 / 18%);color:var(--primary)}
.bt-dot.is-now{border-color:var(--primary);box-shadow:0 0 0 1px var(--primary)}
.bt-table{width:100%;border-collapse:collapse;font-size:15px}
.bt-table th,.bt-table td{padding:10px 8px;text-align:left;border-bottom:1px solid var(--border);vertical-align:top}
.bt-table thead th{color:var(--muted-foreground);font-size:13px}
.bt-table tbody th{font-weight:400}
.bt-table td{font-weight:600;color:var(--primary)}
.bt-file{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--border)}
.bt-file div{display:flex;flex-direction:column;gap:2px;flex:1 1 220px;min-width:0}
.bt-file span{color:var(--muted-foreground);font-size:14px}
.bt-file strong{overflow-wrap:anywhere}
.card-block .bt-file .btn{align-self:center}
.bt-src summary{cursor:pointer;font-size:14px;color:var(--muted-foreground)}
.bt-src pre{margin:8px 0 0;padding:12px;border:1px solid var(--border);border-radius:var(--radius-sm);background:oklch(0.14 0.012 252);font:400 13px/1.6 var(--font-mono);overflow-x:auto}
.bt-steps{margin:0;padding-left:22px;display:flex;flex-direction:column;gap:8px;overflow-wrap:anywhere}
.bt [data-lines]{display:flex;flex-direction:column;gap:22px}
.bt-group{display:flex;flex-direction:column;gap:10px}
.bt-lines{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,310px),1fr));gap:10px}
.bt-line{display:flex;align-items:stretch;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:oklch(0.17 0.013 252 / 70%)}
.bt-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;padding:12px 14px;border:0;background:transparent;color:var(--foreground);font:inherit;text-align:left;cursor:pointer}
.bt-copy strong{font:700 17px/1.25 var(--font-display)}
.bt-copy span{color:var(--muted-foreground);font-size:14px}
.bt-copy:hover strong{color:var(--primary)}
.bt-ic{flex:none;width:44px;min-height:44px;border:0;background:transparent;color:var(--muted-foreground);font-size:18px;cursor:pointer}
.bt-ic:hover,.bt-ic[aria-pressed=true]{color:var(--primary)}
.bt-binds{display:flex;flex-direction:column;gap:10px}
.bt-bind{display:flex;align-items:center;gap:12px;font-weight:400;font-size:15px}
.bt-bind input{flex:none;width:96px}
.bt-stop{display:flex;flex-direction:column;gap:12px;padding:16px;border:1px solid oklch(0.75 0.16 52 / 55%);border-radius:var(--radius-sm);background:oklch(0.75 0.16 52 / 10%)}
.bt [data-history]{display:flex;flex-direction:column;gap:12px}
.bt-moods{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:10px}
.bt-moods div{display:flex;flex-direction:column;gap:2px;padding:12px;border:1px solid var(--border);border-radius:var(--radius-sm)}
.bt-moods span{color:var(--muted-foreground);font-size:14px}
.bt-log{list-style:none;margin:0;padding:0}
.bt-log li{display:grid;grid-template-columns:auto auto 1fr auto;align-items:center;gap:12px;border-bottom:1px solid var(--border);font-size:15px}
.bt-log span{min-width:0;overflow-wrap:anywhere;color:var(--muted-foreground)}
.bt-log time{font-variant-numeric:tabular-nums;color:var(--muted-foreground)}
.bt-log .is-win strong{color:var(--success)}
.bt-log .is-loss strong{color:var(--warning)}
`;
