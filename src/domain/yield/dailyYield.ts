import type { ISODate } from '../dates';
import type { COP } from '../money';
import type { Transaction } from '../types';

export interface YieldUpdatePlan {
  /** saldo antes de los movimientos de hoy */
  previousBalance: COP;
  /** entradas registradas hoy (transferencias e ingresos que no son rendimiento) */
  inflowsToday: COP;
  /** salidas registradas hoy (valor positivo) */
  outflowsToday: COP;
  /** saldo anterior + entradas − salidas */
  expectedBalance: COP;
  realBalance: COP;
  /** real − esperado */
  difference: COP;
  /** yield: la diferencia es rendimiento ganado · missing: falta registrar una salida · none: todo cuadra */
  outcome: 'yield' | 'missing' | 'none';
}

/**
 * Conciliación diaria de rendimientos:
 * rendimiento = saldo real de hoy − (saldo anterior + entradas del día − salidas del día).
 * Solo una diferencia positiva se reconoce como rendimiento; una negativa nunca se toma como rendimiento.
 */
export function planYieldUpdate(
  accountTransactions: readonly Transaction[],
  today: ISODate,
  realBalance: COP,
): YieldUpdatePlan {
  let previousBalance = 0;
  let inflowsToday = 0;
  let outflowsToday = 0;
  for (const t of accountTransactions) {
    if (t.date > today) continue;
    // el saldo inicial y los ajustes de conciliación son la base, no entradas/salidas del día
    if (t.date < today || t.kind === 'opening' || t.kind === 'adjustment') previousBalance += t.amount;
    else if (t.amount >= 0) inflowsToday += t.amount;
    else outflowsToday -= t.amount;
  }
  const expectedBalance = previousBalance + inflowsToday - outflowsToday;
  const difference = realBalance - expectedBalance;
  return {
    previousBalance, inflowsToday, outflowsToday, expectedBalance, realBalance, difference,
    outcome: difference > 0 ? 'yield' : difference < 0 ? 'missing' : 'none',
  };
}

export interface YieldHistory {
  entries: Transaction[];
  thisMonth: COP;
  last30Days: COP;
  total: COP;
}

/** Historial de rendimientos reales (ingresos de tipo rendimiento), separado del sueldo y de transferencias. */
export function yieldHistory(transactions: readonly Transaction[], today: ISODate, accountIds?: ReadonlySet<string>): YieldHistory {
  const month = today.slice(0, 7);
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const from30 = new Date(Date.UTC(y, m - 1, d - 29)).toISOString().slice(0, 10);
  const entries = transactions
    .filter((t) => t.kind === 'income' && t.incomeType === 'yield' && t.date <= today && (!accountIds || accountIds.has(t.accountId)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  let thisMonth = 0;
  let last30Days = 0;
  let total = 0;
  for (const t of entries) {
    total += t.amount;
    if (t.date.startsWith(month)) thisMonth += t.amount;
    if (t.date >= from30) last30Days += t.amount;
  }
  return { entries, thisMonth, last30Days, total };
}
