import fc from 'fast-check';
import { sampleAnswers, seqDeps } from '../../../tests/fixtures';
import { balancesByAccount, netWorth } from '../accounts/balances';
import { READY_TO_ASSIGN } from '../types';
import {
  buildInitialState, emptyAnswers, OnboardingValidationError, summarize, validateAnswers,
  type OnboardingAnswers,
} from './initialState';

const errorPaths = (a: OnboardingAnswers) => validateAnswers(a).errors.map((e) => e.path);
const warningPaths = (a: OnboardingAnswers) => validateAnswers(a).warnings.map((e) => e.path);

describe('resumen del arranque YNAB', () => {
  it('efectivo, deudas, reservas y Por Asignar', () => {
    const s = summarize(sampleAnswers());
    expect(s.totalCash).toBe(6_800_000);
    expect(s.totalDebt).toBe(2_250_000);
    expect(s.reserved).toBe(1_850_000);
    expect(s.readyToAssign).toBe(4_950_000);
    expect(s.uncoveredDebt).toBe(400_000);
  });

  it('sin deudas todo queda en Por Asignar', () => {
    const a = emptyAnswers('2026-12-14');
    a.nu.balance = 100;
    expect(summarize(a)).toMatchObject({ totalDebt: 0, reserved: 0, readyToAssign: 100, uncoveredDebt: 0 });
  });
});

describe('validación del diagnóstico', () => {
  it('el escenario de ejemplo es válido y sin advertencias', () => {
    expect(validateAnswers(sampleAnswers())).toEqual({ errors: [], warnings: [] });
  });

  it('rechaza saldos negativos o con decimales', () => {
    const a = sampleAnswers();
    a.nu.balance = -1;
    a.nequi.balance = 10.5;
    expect(errorPaths(a)).toEqual(expect.arrayContaining(['nu.balance', 'nequi.balance']));
  });

  it('rechaza tasas fuera de rango', () => {
    const a = sampleAnswers();
    a.nu.rateEA = 1.5;
    a.davivienda.rateEA = -0.1;
    expect(errorPaths(a)).toEqual(expect.arrayContaining(['nu.rateEA', 'davivienda.rateEA']));
  });

  it('Cajitas y bolsillos necesitan nombre único', () => {
    const a = sampleAnswers();
    a.nu.cajitas = [
      { name: 'Viaje', balance: 1, rateEA: null },
      { name: ' viaje ', balance: 1, rateEA: null },
      { name: '  ', balance: 1, rateEA: null },
    ];
    expect(errorPaths(a)).toEqual(expect.arrayContaining(['nu.cajitas.1.name', 'nu.cajitas.2.name']));
  });

  it('días de corte y pago entre 1 y 31', () => {
    const a = sampleAnswers({ tcNu: { creditLimit: 1, debt: 0, statementDay: 0, dueDay: 32 } });
    expect(errorPaths(a)).toEqual(expect.arrayContaining(['tcNu.statementDay', 'tcNu.dueDay']));
  });

  it('advierte sobrecupo y corte = pago, pero lo permite', () => {
    const a = sampleAnswers({
      tcNu: { creditLimit: 1_000_000, debt: 1_200_000, statementDay: 10, dueDay: 10 },
      reservations: { tcNu: 0, tcDavivienda: 0, addi: 0 },
    });
    expect(errorPaths(a)).toEqual([]);
    expect(warningPaths(a)).toEqual(['tcNu.debt', 'tcNu.dueDay']);
  });

  it('Addi con deuda necesita cuotas y valor de cuota', () => {
    const a = sampleAnswers({ addi: { debt: 600_000, installmentsRemaining: 0, installmentAmount: 0 } });
    expect(errorPaths(a)).toEqual(
      expect.arrayContaining(['addi.installmentsRemaining', 'addi.installmentAmount']),
    );
  });

  it('día de pago de Addi opcional pero válido', () => {
    expect(errorPaths(sampleAnswers({ addi: { debt: 600_000, installmentsRemaining: 3, installmentAmount: 200_000, dueDay: 32 } }))).toEqual(['addi.dueDay']);
    expect(errorPaths(sampleAnswers({ addi: { debt: 600_000, installmentsRemaining: 3, installmentAmount: 200_000, dueDay: 0 } }))).toEqual([]);
    const s = buildInitialState(sampleAnswers({ addi: { debt: 600_000, installmentsRemaining: 3, installmentAmount: 200_000, dueDay: 10 } }), seqDeps());
    expect(s.accounts.find((a) => a.name === 'Addi')!.dueDay).toBe(10);
  });

  it('Addi sin deuda no exige cuotas', () => {
    const a = sampleAnswers({ addi: { debt: 0, installmentsRemaining: 0, installmentAmount: 0 }, reservations: { tcNu: 0, tcDavivienda: 0, addi: 0 } });
    expect(errorPaths(a)).toEqual([]);
  });

  it('advierte si las cuotas de Addi no cubren la deuda', () => {
    const a = sampleAnswers({ addi: { debt: 600_000, installmentsRemaining: 2, installmentAmount: 200_000 } });
    expect(warningPaths(a)).toEqual(['addi.installmentAmount']);
  });

  it('no permite reservar más que la deuda del producto', () => {
    const a = sampleAnswers({ reservations: { tcNu: 1_200_001, tcDavivienda: 0, addi: 0 } });
    expect(errorPaths(a)).toEqual(['reservations.tcNu']);
  });

  it('no permite reservar para un producto que no registraste', () => {
    const a = sampleAnswers({ tcDavivienda: null, reservations: { tcNu: 0, tcDavivienda: 1, addi: 0 } });
    expect(errorPaths(a)).toEqual(['reservations.tcDavivienda']);
  });

  it('no permite reservar más efectivo del que hay', () => {
    const a = sampleAnswers();
    a.nu = { balance: 100_000, rateEA: null, cajitas: [] };
    a.nequi = { balance: 0, pockets: [] };
    a.davivienda = { balance: 0, rateEA: null };
    expect(errorPaths(a)).toEqual(['reservations']);
  });

  it('rechaza reservas negativas y fecha inválida', () => {
    const a = sampleAnswers({ date: '2026-02-30', reservations: { tcNu: -5, tcDavivienda: 0, addi: 0 } });
    expect(errorPaths(a)).toEqual(expect.arrayContaining(['date', 'reservations.tcNu']));
  });
});

describe('estado inicial', () => {
  const state = buildInitialState(sampleAnswers(), seqDeps());
  const byName = (name: string) => state.accounts.find((a) => a.name === name)!;

  it('crea cuentas, Cajitas y bolsillos enlazados a su cuenta principal', () => {
    expect(state.accounts.map((a) => a.name)).toEqual([
      'Cuenta Nu', 'Emergencias', 'Nequi', 'Viajes', 'Davivienda Ahorros', 'TC Nu', 'TC Davivienda', 'Addi',
    ]);
    expect(byName('Emergencias')).toMatchObject({ type: 'pocket', parentAccountId: byName('Cuenta Nu').id, onBudget: true });
    expect(byName('Viajes').parentAccountId).toBe(byName('Nequi').id);
  });

  it('la Cajita hereda la tasa de Nu si no tiene una propia', () => {
    expect(byName('Emergencias').rateEA).toBe(0.0825);
    expect(byName('Viajes').rateEA).toBeUndefined();
    expect(byName('Davivienda Ahorros').rateEA).toBeUndefined();
  });

  it('los saldos calculados coinciden con lo que respondiste', () => {
    const b = balancesByAccount(state.transactions);
    expect(b.get(byName('Cuenta Nu').id)).toBe(1_500_000);
    expect(b.get(byName('Emergencias').id)).toBe(4_000_000);
    expect(b.get(byName('TC Nu').id)).toBe(-1_200_000);
    expect(b.get(byName('Addi').id)).toBe(-600_000);
    expect(netWorth(state.accounts, b)).toEqual({ cash: 6_800_000, debt: 2_250_000, netWorth: 4_550_000 });
  });

  it('el efectivo entra a Por Asignar y las deudas no tocan categorías', () => {
    for (const tx of state.transactions) {
      const account = state.accounts.find((a) => a.id === tx.accountId)!;
      if (account.type === 'credit_card' || account.type === 'installment') expect(tx.categoryId).toBeUndefined();
      else expect(tx.categoryId).toBe(READY_TO_ASSIGN);
      expect(tx.kind).toBe('opening');
    }
  });

  it('crea una reserva de pago por producto y asigna lo reservado en el mes de inicio', () => {
    const payments = state.categories.filter((c) => c.kind === 'credit_payment');
    expect(payments.map((c) => c.name)).toEqual([
      'Disponible para pagar TC Nu', 'Disponible para pagar TC Davivienda', 'Disponible para pagar Addi',
    ]);
    expect(payments[0]!.linkedAccountId).toBe(byName('TC Nu').id);
    expect(state.monthBudgets).toEqual([
      { month: '2026-12', categoryId: payments[0]!.id, assigned: 1_200_000 },
      { month: '2026-12', categoryId: payments[1]!.id, assigned: 450_000 },
      { month: '2026-12', categoryId: payments[2]!.id, assigned: 200_000 },
    ]);
  });

  it('crea categorías base y costos financieros', () => {
    const names = state.categories.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Mercado', 'Fondo de emergencia', '4x1000 (GMF)', 'Intereses']));
    expect(state.categories.find((c) => c.name === '4x1000 (GMF)')!.costType).toBe('gmf');
    expect(state.categoryGroups.filter((g) => g.system).map((g) => g.system)).toEqual(['credit_payments', 'financial_costs']);
  });

  it('no crea movimientos de saldo cero ni productos que no tienes', () => {
    const a = emptyAnswers('2026-12-14');
    a.nu.balance = 50_000;
    const s = buildInitialState(a, seqDeps());
    expect(s.transactions).toHaveLength(1);
    expect(s.accounts.some((x) => x.type === 'credit_card')).toBe(false);
    expect(s.categories.some((c) => c.kind === 'credit_payment')).toBe(false);
    expect(s.monthBudgets).toEqual([]);
  });

  it('los ids son únicos', () => {
    const ids = [...state.accounts, ...state.categories, ...state.categoryGroups, ...state.transactions].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('falla con errores claros si el diagnóstico es inválido', () => {
    const bad = sampleAnswers();
    bad.nu.balance = -1;
    expect(() => buildInitialState(bad, seqDeps())).toThrow(OnboardingValidationError);
  });
});

describe('invariante: el dinero no aparece ni desaparece (propiedad)', () => {
  const amount = fc.integer({ min: 0, max: 50_000_000_000 });
  it('reservado + Por Asignar = efectivo inicial en presupuesto, para cualquier diagnóstico válido', () => {
    fc.assert(
      fc.property(
        amount, amount, amount, amount,
        fc.array(amount, { maxLength: 4 }),
        fc.tuple(amount, amount, amount),
        fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true })),
        (nu, nequi, davi, debtBase, cajitas, debts, fractions) => {
          const a = emptyAnswers('2026-12-14');
          a.nu = { balance: nu, rateEA: 0.1, cajitas: cajitas.map((b, i) => ({ name: `C${i}`, balance: b, rateEA: null })) };
          a.nequi.balance = nequi;
          a.davivienda.balance = davi;
          a.tcNu = { creditLimit: debtBase, debt: debts[0], statementDay: 1, dueDay: 15 };
          a.tcDavivienda = { creditLimit: debtBase, debt: debts[1], statementDay: 2, dueDay: 16 };
          a.addi = { debt: debts[2], installmentsRemaining: 1, installmentAmount: Math.max(1, debts[2]) };
          const cash = summarize(a).totalCash;
          // reservar una fracción de cada deuda sin pasarse del efectivo
          let left = cash;
          (['tcNu', 'tcDavivienda', 'addi'] as const).forEach((p, i) => {
            const want = Math.floor(debts[i]! * fractions[i]!);
            a.reservations[p] = Math.min(want, left);
            left -= a.reservations[p];
          });
          const state = buildInitialState(a, seqDeps());
          const openingCash = state.transactions
            .filter((t) => t.categoryId === READY_TO_ASSIGN)
            .reduce((s, t) => s + t.amount, 0);
          const assigned = state.monthBudgets.reduce((s, m) => s + m.assigned, 0);
          const s = summarize(a);
          expect(openingCash).toBe(cash);
          expect(assigned + s.readyToAssign).toBe(openingCash);
          expect(s.readyToAssign).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 300 },
    );
  });
});
