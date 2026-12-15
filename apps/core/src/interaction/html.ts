const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
}

/** Página HTML mínima sem scripts; o CSS vem de /assets/id.css (CSP sem 'unsafe-inline'). */
export function page(title: string, body: string, lang = 'pt-BR'): string {
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="/assets/id.css">
</head>
<body><main class="card">${body}</main></body>
</html>`;
}

export const ID_CSS = `:root{color-scheme:dark;--bg:#0b0f14;--card:#121821;--line:#243042;--text:#e8eef6;--muted:#94a3b8;--accent:#a4ee65;--danger:#ff6b6b}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(1200px 600px at 50% -10%,#16233a 0,var(--bg) 60%);color:var(--text);font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:24px}
.card{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:32px;box-shadow:0 0 0 1px rgba(164,238,101,.05),0 20px 60px rgba(0,0,0,.45)}
.brand{font-weight:800;letter-spacing:.08em;color:var(--accent);font-size:13px;text-transform:uppercase}
h1{font-size:24px;margin:8px 0 4px}p{color:var(--muted);margin:0 0 20px}
label{display:block;font-size:14px;margin:14px 0 6px}input,select{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--line);background:#0d131b;color:var(--text);font:inherit}
input:focus,select:focus{outline:2px solid var(--accent);outline-offset:1px}
button{width:100%;margin-top:22px;padding:12px;border:0;border-radius:10px;background:var(--accent);color:#0b0f14;font-weight:700;font-size:16px;cursor:pointer}
.hint{font-size:13px;color:var(--muted);margin-top:4px}.error{background:rgba(255,107,107,.12);border:1px solid rgba(255,107,107,.4);color:#ffd1d1;padding:10px 12px;border-radius:10px;margin-bottom:12px}
.alt{margin-top:18px;font-size:14px;color:var(--muted);text-align:center}a{color:var(--accent)}
@media (max-width:480px){.card{padding:24px 18px}}`;
