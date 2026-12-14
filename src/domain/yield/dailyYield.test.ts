import type { Transaction } from '../types';
import { planYieldUpdate, yieldHistory } from './dailyYield';

let n = 0;
const tx = (date: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, accountId: 'cajita', date, amount, kind: 'transfer', cleared: 'cleared', createdAt: date, updatedAt: '', ...extra,
});

describe('conciliación diaria de rendimientos', () => {
  const history = [tx('2026-12-01', 4_000_000, { kind: 'opening' }), tx('2026-12-10', 500_000), tx('2026-12-12', -200_000)];

  it('sin movimientos hoy: rendimiento = saldo real − saldo anterior', () => {
    const p = planYieldUpdate(history, '2026-12-14', 4_300_950);
    expect(p).toMatchObject({ previousBalance: 4_300_000, inflowsToday: 0, outflowsToday: 0, expectedBalance: 4_300_000, difference: 950, outcome: 'yield' });
  });

  it('un saldo inicial creado hoy es la base, no una entrada del día', () => {
    const p = planYieldUpdate([tx('2026-12-14', 4_000_000, { kind: 'opening' }), tx('2026-12-14', 500_000)], '2026-12-14', 4_500_700);
    expect(p).toMatchObject({ previousBalance: 4_000_000, inflowsToday: 500_000, difference: 700, outcome: 'yield' });
  });

  it('con entradas y salidas del día: real − (anterior + entradas − salidas)', () => {
    const today = [...history, tx('2026-12-14', 1_000_000), tx('2026-12-14', -150_000)];
    const p = planYieldUpdate(today, '2026-12-14', 5_151_020);
    expect(p).toMatchObject({ previousBalance: 4_300_000, inflowsToday: 1_000_000, outflowsToday: 150_000, expectedBalance: 5_150_000, difference: 1_020, outcome: 'yield' });
  });

  it('una entrada sin registrar NO se confunde si ya está registrada; si falta registrar una salida, no es rendimiento', () => {
    const p = planYieldUpdate(history, '2026-12-14', 4_100_000);
    expect(p).toMatchObject({ difference: -200_000, outcome: 'missing' });
  });

  it('todo cuadra', () => {
    expect(planYieldUpdate(history, '2026-12-14', 4_300_000).outcome).toBe('none');
  });

  it('ignora movimientos con fecha futura', () => {
    const p = planYieldUpdate([...history, tx('2026-12-20', 999)], '2026-12-14', 4_300_000);
    expect(p.outcome).toBe('none');
  });
});

describe('historial de rendimientos', () => {
  it('solo ingresos tipo rendimiento, separados del sueldo', () => {
    const txs = [
      tx('2026-12-13', 900, { kind: 'income', incomeType: 'yield' }),
      tx('2026-12-14', 950, { kind: 'income', incomeType: 'yield' }),
      tx('2026-11-20', 800, { kind: 'income', incomeType: 'yield', accountId: 'otra' }),
      tx('2026-10-01', 700, { kind: 'income', incomeType: 'yield' }),
      tx('2026-12-14', 5_000_000, { kind: 'income', incomeType: 'salary' }),
      tx('2026-12-14', 1_000, { kind: 'transfer' }),
    ];
    const h = yieldHistory(txs, '2026-12-14');
    expect(h.entries.map((e) => e.amount)).toEqual([950, 900, 800, 700]);
    expect(h).toMatchObject({ thisMonth: 1_850, last30Days: 2_650, total: 3_350 });
    expect(yieldHistory(txs, '2026-12-14', new Set(['cajita'])).total).toBe(2_550);
  });
});
