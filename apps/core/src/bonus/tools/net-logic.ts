/**
 * Contas do Diagnóstico de conexão, em JavaScript puro: entram no /assets/bonus.js e são testadas em `bonus.test.ts`.
 * Os limites são referência nossa para jogo online, não um padrão oficial.
 */
export const NET_LOGIC = String.raw`
  /** Resumo de uma série de respostas em ms (null = não voltou a tempo). Sem metade das respostas, não há medida. */
  const netSummary = (list) => {
    const ok = list.filter((x) => x !== null).sort((a, b) => a - b);
    if (!list.length || ok.length < list.length / 2) return null;
    const med = ok[Math.floor(ok.length / 2)];
    const late = list.map((x) => x === null || x > med + 50);
    // Atrasos seguidos são uma travada só.
    const drops = late.filter((x, i) => x && !late[i - 1]).length;
    const calm = list.filter((x, i) => !late[i]);
    let sum = 0;
    for (let i = 1; i < calm.length; i++) sum += Math.abs(calm[i] - calm[i - 1]);
    return { ms: Math.round(med), jit: Math.round((sum / Math.max(1, calm.length - 1)) * 10) / 10, drops };
  };
  /** 0 estável, 1 oscila, 2 instável. */
  const netLevel = (r) => (r.drops >= 4 || r.jit > 20 ? 2 : r.drops >= 2 || r.jit > 8 ? 1 : 0);
  /** O que as medidas indicam, do mais próximo da pessoa para o mais distante. */
  const netFindings = (r, link, ping) => {
    const alone = r[link + '.alone'];
    const busy = r[link + '.busy'];
    const cable = r['cable.alone'];
    if (!alone) return [];
    const out = [];
    if (link === 'wifi' && netLevel(alone)) {
      if (!cable) out.push('needCable');
      else if (netLevel(cable) < netLevel(alone)) out.push('wifi');
    }
    if (cable && netLevel(cable)) out.push('isp');
    if (busy && (netLevel(busy) > netLevel(alone) || busy.ms - alone.ms >= 30)) out.push('house');
    // Só compara com o ping do jogo quando a medida foi até o ponto de rede mais próximo.
    if (ping >= 60 && alone.edge && ping - alone.ms >= 40) out.push('far');
    if (!out.length) out.push(busy ? 'fine' : 'needBusy');
    return out;
  };
`;
