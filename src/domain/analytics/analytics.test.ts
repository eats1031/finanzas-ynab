import { sampleAnswers, seqDeps } from '../../../tests/fixtures';
import { balancesByAccount } from '../accounts/balances';
import { buildInitialState } from '../onboarding/initialState';
import { buildTransactions, type TransactionDraft } from '../transactions/drafts';
import { READY_TO_ASSIGN, type Statement, type Transaction } from '../types';
import { computeBudget } from '../ynab/budgetEngine';
import {
  budgetExecution, bufferDays, buildAlerts, cashFlow, cashFlowHistory, creditHealth, financialCosts,
} from './analytics';

const fmt = (v: number) => `$${v}`;

function world() {
  const s = buildInitialState(sampleAnswers(), seqDeps('s'));
  const id = (name: string) => (s.accounts.find((a) => a.name === name) ?? s.categories.find((c) => c.name === name))!.id;
  let n = 0;
  const tx: Transaction[] = [...s.transactions];
  const add = (d: TransactionDraft) => tx.push(...buildTransactions(d, s, { newId: () => `t${++n}`, now: '' }));
  return { s, id, tx, add };
}

describe('flujo de caja', () => {
  it('ingresos vs egresos sin transferencias ni saldos iniciales', () => {
    const w = world();
    w.add({ kind: 'income', accountId: w.id('Cuenta Nu'), categoryId: READY_TO_ASSIGN, amount: 5_000_000, date: '2026-12-01', incomeType: 'salary' });
    w.add({ kind: 'expense', accountId: w.id('TC Nu'), categoryId: w.id('Mercado'), amount: 600_000, date: '2026-12-05' });
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('4x1000 (GMF)'), amount: 4_000, date: '2026-12-05' });
    w.add({ kind: 'transfer', fromAccountId: w.id('Cuenta Nu'), toAccountId: w.id('TC Nu'), amount: 600_000, date: '2026-12-10' });
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Ocio'), amount: 1, date: '2027-01-02' });
    const f = cashFlow(w.tx, w.s.accounts, '2026-12');
    expect(f).toEqual({ month: '2026-12', income: 5_000_000, expenses: 604_000, net: 4_396_000, savingsRate: 0.8792 });
  });

  it('devoluciones reducen el egreso; sin ingresos la tasa de ahorro es null', () => {
    const w = world();
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Ocio'), amount: 100, date: '2026-12-05' });
    w.tx.push({ ...w.tx.at(-1)!, id: 'dev', amount: 30 });
    expect(cashFlow(w.tx, w.s.accounts, '2026-12')).toMatchObject({ expenses: 70, savingsRate: null });
  });

  it('historial de N meses en orden', () => {
    const w = world();
    expect(cashFlowHistory(w.tx, w.s.accounts, '2027-01', 3).map((f) => f.month)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
});

describe('ejecución del presupuesto', () => {
  it('asignado, gastado y disponible; oculta categorías sin movimiento', () => {
    const w = world();
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Mercado'), amount: 150_000, date: '2026-12-05' });
    const budget = computeBudget({ ...w.s, monthBudgets: [...w.s.monthBudgets, { month: '2026-12', categoryId: w.id('Mercado'), assigned: 600_000 }], transactions: w.tx }, '2026-12');
    const e = budgetExecution(budget, w.s.categories);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ assigned: 600_000, spent: 150_000, available: 450_000, ratio: 0.25 });
  });
  it('gasto sin presupuesto: ratio null', () => {
    const w = world();
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Ocio'), amount: 10, date: '2026-12-05' });
    const e = budgetExecution(computeBudget({ ...w.s, transactions: w.tx }, '2026-12'), w.s.categories);
    expect(e[0]).toMatchObject({ spent: 10, ratio: null, available: -10 });
  });
});

describe('costos financieros', () => {
  it('suma por tipo y por producto en el período', () => {
    const w = world();
    w.add({ kind: 'expense', accountId: w.id('TC Nu'), categoryId: w.id('Intereses'), amount: 45_000, date: '2026-12-05' });
    w.add({ kind: 'expense', accountId: w.id('TC Davivienda'), categoryId: w.id('Cuotas de manejo'), amount: 32_000, date: '2026-12-06' });
    w.add({ kind: 'expense', accountId: w.id('Davivienda Ahorros'), categoryId: w.id('4x1000 (GMF)'), amount: 2_000, date: '2026-12-07' });
    w.add({ kind: 'expense', accountId: w.id('TC Nu'), categoryId: w.id('Intereses'), amount: 1, date: '2027-01-01' });
    const c = financialCosts(w.tx, '2026-12-01', '2026-12-31');
    expect(c.total).toBe(79_000);
    expect(c.byType).toMatchObject({ interest: 45_000, handling_fee: 32_000, gmf: 2_000, insurance: 0 });
    expect(c.byAccount.get(w.id('TC Nu'))).toBe(45_000);
  });
});

describe('días de respaldo', () => {
  it('efectivo ÷ gasto diario promedio (mínimo un mes de base)', () => {
    const w = world();
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Mercado'), amount: 3_000_000, date: '2026-12-10' });
    const b = bufferDays(w.tx, w.s.accounts, balancesByAccount(w.tx), '2026-12-14');
    // efectivo: 6.800.000 − 3.000.000 (Nequi queda negativo → cuenta como 0)
    expect(b.liquidCash).toBe(1_500_000 + 4_000_000 + 0 + 200_000 + 800_000);
    expect(b.averageDailySpending).toBe(100_000);
    expect(b.days).toBe(65);
    expect(b.preliminary).toBe(true);
  });
  it('sin gastos no hay estimación', () => {
    const w = world();
    expect(bufferDays(w.tx, w.s.accounts, balancesByAccount(w.tx), '2026-12-14').days).toBeNull();
  });
  it('usa como máximo la ventana de 90 días', () => {
    const w = world();
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Mercado'), amount: 900_000, date: '2026-09-16' });
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Mercado'), amount: 999_999, date: '2026-09-15' });
    const b = bufferDays(w.tx, w.s.accounts, balancesByAccount(w.tx), '2026-12-14');
    expect(b.averageDailySpending).toBe(10_000);
    expect(b.preliminary).toBe(false);
  });
});

describe('salud de crédito y alertas', () => {
  const setup = (today: string, statements: Statement[] = []) => {
    const w = world();
    const budget = computeBudget({ ...w.s, transactions: w.tx }, '2026-12');
    return { w, budget, health: creditHealth(w.s.accounts, balancesByAccount(w.tx), budget, w.s.categories, statements, today) };
  };

  it('deuda, reserva, sin respaldo y utilización', () => {
    const { health } = setup('2026-12-14');
    const tcNu = health.find((h) => h.account.name === 'TC Nu')!;
    expect(tcNu).toMatchObject({ debt: 1_200_000, reserved: 1_200_000, unbacked: 0, limit: 5_000_000, level: 'ok', nextDueDate: '2027-01-05', daysToDue: 22 });
    const addi = health.find((h) => h.account.name === 'Addi')!;
    expect(addi).toMatchObject({ debt: 600_000, reserved: 200_000, unbacked: 400_000, limit: null, utilization: null, nextDueDate: null });
  });

  it('el extracto registrado define la fecha y los montos de pago', () => {
    const { w, health } = setup('2026-12-14', [
      { id: 'st', accountId: '', cutoffDate: '2026-11-25', dueDate: '2026-12-16', totalPayment: 900_000, minimumPayment: 120_000 },
    ].map((s) => ({ ...s, accountId: world().s.accounts.find((a) => a.name === 'TC Nu')!.id })));
    void w;
    const tcNu = health.find((h) => h.account.name === 'TC Nu')!;
    expect(tcNu).toMatchObject({ nextDueDate: '2026-12-16', daysToDue: 2 });
    const alerts = buildAlerts({ credit: health, budget: setup('2026-12-14').budget, daysSinceBackup: 1, backupReminderDays: 7 }, fmt);
    expect(alerts[0]).toMatchObject({ severity: 'critical', message: 'TC Nu: el pago vence en 2 días. Pago total $900000, mínimo $120000.' });
  });

  it('alertas: deuda sin respaldo, corte cercano, respaldo vencido, ordenadas por gravedad', () => {
    const { budget, health } = setup('2026-12-28');
    const alerts = buildAlerts({ credit: health, budget, daysSinceBackup: null, backupReminderDays: 7, today: '2026-12-28' }, fmt);
    const ids = alerts.map((a) => a.id);
    expect(ids).toContain(`unbacked-${health.find((h) => h.account.name === 'Addi')!.account.id}`);
    expect(ids).toContain(`cutoff-${health.find((h) => h.account.name === 'TC Davivienda')!.account.id}`);
    expect(ids).toContain('backup');
    const sev = alerts.map((a) => a.severity);
    expect([...sev].sort((a, b) => ['critical', 'warning', 'info'].indexOf(a) - ['critical', 'warning', 'info'].indexOf(b))).toEqual(sev);
  });

  it('alertas de cupo alto, Por Asignar negativo, sobregasto y respaldo atrasado', () => {
    const w = world();
    const tc = w.id('TC Davivienda');
    w.add({ kind: 'expense', accountId: tc, categoryId: w.id('Ocio'), amount: 2_700_000, date: '2026-12-05' });
    w.add({ kind: 'expense', accountId: w.id('Nequi'), categoryId: w.id('Salud'), amount: 50_000, date: '2026-12-05' });
    const budget = computeBudget({ ...w.s, monthBudgets: [...w.s.monthBudgets, { month: '2026-12', categoryId: w.id('Mercado'), assigned: 9_000_000 }], transactions: w.tx }, '2026-12');
    const health = creditHealth(w.s.accounts, balancesByAccount(w.tx), budget, w.s.categories, [], '2026-12-14');
    const alerts = buildAlerts({ credit: health, budget, daysSinceBackup: 9, backupReminderDays: 7 }, fmt);
    const msgs = alerts.map((a) => a.message);
    expect(msgs).toContain('TC Davivienda: usas el 105 % del cupo.');
    expect(msgs.some((m) => m.startsWith('Asignaste'))).toBe(true);
    expect(msgs).toContain('Tienes $50000 de sobregasto en efectivo este mes.');
    expect(msgs).toContain('Tu último respaldo fue hace 9 días.');
  });
});
