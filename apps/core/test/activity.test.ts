import { describe, expect, it } from 'vitest';
import {
  AWAKE_MS,
  countsAsActivity,
  createActivityGate,
  SWEEP_EVERY_MS,
  SWEEP_MS,
} from '../src/lib/activity.js';

describe('tarefas de fundo deixam o banco dormir', () => {
  it('rodam após um pedido, param sem pedidos e fazem uma ronda por hora', () => {
    let t = 0;
    const gate = createActivityGate(() => t);
    expect(gate.awake()).toBe(true);
    t = AWAKE_MS;
    expect(gate.awake()).toBe(false);
    gate.touch();
    expect(gate.awake()).toBe(true);
    t += AWAKE_MS + SWEEP_EVERY_MS - 1;
    expect(gate.awake()).toBe(false);
    t += 1;
    expect(gate.awake()).toBe(true);
    t += SWEEP_MS - 1;
    expect(gate.awake()).toBe(true);
    t += 1;
    expect(gate.awake()).toBe(false);
  });

  it('acorda na hora do próximo item agendado, uma vez, e a hora nova substitui a antiga', () => {
    let t = 0;
    const gate = createActivityGate(() => t);
    t = AWAKE_MS;
    gate.wakeAt(new Date(t + 600_000));
    gate.wakeAt(new Date(t + 300_000));
    t += 299_999;
    expect(gate.awake()).toBe(false);
    t += 1;
    expect(gate.awake()).toBe(true);
    t += SWEEP_MS;
    expect(gate.awake()).toBe(false);
    gate.wakeAt(null);
    t += SWEEP_EVERY_MS - 1;
    expect(gate.awake()).toBe(false);
    t += 1;
    expect(gate.awake()).toBe(true);
  });

  it('relógio que anda para trás ou salta não deixa as tarefas paradas', () => {
    let t = 10 * SWEEP_EVERY_MS;
    const gate = createActivityGate(() => t);
    t -= 5 * SWEEP_EVERY_MS;
    expect(gate.awake()).toBe(true);
    t += 50 * SWEEP_EVERY_MS;
    expect(gate.awake()).toBe(true);
  });

  it('num dia sem pedidos, o banco fica acordado menos de 4 horas', () => {
    let t = 0;
    const gate = createActivityGate(() => t);
    const NEON_IDLE = 5 * 60_000;
    let lastQuery = 0;
    let awakeMs = 0;
    // A tarefa mais frequente roda a cada 5 s.
    for (; t < 24 * 3_600_000; t += 5_000) {
      if (gate.awake()) lastQuery = t;
      if (t - lastQuery < NEON_IDLE) awakeMs += 5_000;
    }
    expect(awakeMs / 3_600_000).toBeLessThan(4);
  });

  it('verificações de saúde e arquivos não contam como atividade; login e webhook contam', () => {
    for (const p of ['/health', '/ready', '/assets/id.js', '/favicon.ico', '/robots.txt'])
      expect(countsAsActivity(p)).toBe(false);
    for (const p of ['/', '/oauth/token', '/v1/stripe/webhook', '/account/admin'])
      expect(countsAsActivity(p)).toBe(true);
  });
});
