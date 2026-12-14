import fc from 'fast-check';
import { sampleAnswers, seqDeps } from '../../../tests/fixtures';
import { balancesByAccount, isLiability } from '../accounts/balances';
import { monthOf } from '../dates';
import { buildInitialState, summarize } from '../onboarding/initialState';
import { buildTransactions, type TransactionDraft } from '../transactions/drafts';
import { READY_TO_ASSIGN, type Account, type Category, type MonthBudget, type Transaction } from '../types';
import { computeBudget, distributeProportionally, type BudgetInput } from './budgetEngine';

const acc = (id: string, type: Account['type']): Account => ({
  id, name: id, institution: 'otro', type, onBudget: true, closed: false, sortOrder: 0, createdAt: '', updatedAt: '',
});
const cat = (id: string, extra: Partial<Category> = {}): Category => ({
  id, groupId: 'g', name: id, kind: 'regular', hidden: false, sortOrder: 0, ...extra,
});

const accounts = [acc('nu', 'deposit'), acc('nequi', 'deposit'), acc('tcnu', 'credit_card'), acc('tcdavi', 'credit_card'), acc('addi', 'installment')];
const categories = [
  cat('mercado'), cat('ocio'), cat('meta'),
  cat('pago-tcnu', { kind: 'credit_payment', linkedAccountId: 'tcnu' }),
  cat('pago-tcdavi', { kind: 'credit_payment', linkedAccountId: 'tcdavi' }),
  cat('pago-addi', { kind: 'credit_payment', linkedAccountId: 'addi' }),
];

class World {
  tx: Transaction[] = [];
  budgets: MonthBudget[] = [];
  private n = 0;
  private deps = () => ({ newId: () => `t${++this.n}`, now: '' });
  income(amount: number, date = '2026-12-01', categoryId = READY_TO_ASSIGN, accountId = 'nu') {
    return this.add({ kind: 'income', accountId, categoryId, amount, date, incomeType: 'salary' });
  }
  spend(categoryId: string, amount: number, accountId = 'nu', date = '2026-12-10') {
    return this.add({ kind: 'expense', accountId, categoryId, amount, date });
  }
  refund(categoryId: string, amount: number, accountId: string, date = '2026-12-12') {
    this.tx.push({ id: `r${++this.n}`, accountId, categoryId, amount, date, kind: 'expense', cleared: 'cleared', createdAt: '', updatedAt: '' });
    return this;
  }
  transfer(from: string, to: string, amount: number, date = '2026-12-15') {
    return this.add({ kind: 'transfer', fromAccountId: from, toAccountId: to, amount, date });
  }
  assign(categoryId: string, assigned: number, month = '2026-12') {
    this.budgets.push({ month, categoryId, assigned });
    return this;
  }
  private add(d: TransactionDraft) {
    this.tx.push(...buildTransactions(d, { accounts, categories }, this.deps()));
    return this;
  }
  input(): BudgetInput {
    return { accounts, categories, monthBudgets: this.budgets, transactions: this.tx };
  }
  month(m = '2026-12') {
    return computeBudget(this.input(), m);
  }
}

const cm = (w: World, id: string, m = '2026-12') => w.month(m).categories.get(id)!;

describe('motor YNAB: asignar y gastar en efectivo', () => {
  it('Por Asignar = ingresos − asignado; disponible = asignado − gastado', () => {
    const w = new World().income(3_000_000).assign('mercado', 800_000).spend('mercado', 250_000);
    expect(w.month().readyToAssign).toBe(2_200_000);
    expect(cm(w, 'mercado')).toMatchObject({ assigned: 800_000, activity: -250_000, available: 550_000, cashOverspent: 0, creditOverspent: 0 });
  });

  it('el disponible positivo pasa al mes siguiente; los meses vacíos no lo pierden', () => {
    const w = new World().income(1_000_000).assign('ocio', 200_000).spend('ocio', 50_000);
    expect(cm(w, 'ocio', '2027-03')).toMatchObject({ carryIn: 150_000, available: 150_000 });
    expect(w.month('2027-03').readyToAssign).toBe(800_000);
  });

  it('sobregasto en efectivo: categoría negativa este mes y se descuenta de Por Asignar el mes siguiente', () => {
    const w = new World().income(1_000_000).assign('ocio', 50_000).spend('ocio', 80_000);
    expect(cm(w, 'ocio')).toMatchObject({ available: -30_000, cashOverspent: 30_000, creditOverspent: 0 });
    expect(w.month().readyToAssign).toBe(950_000);
    expect(w.month('2027-01').readyToAssign).toBe(920_000);
    expect(cm(w, 'ocio', '2027-01')).toMatchObject({ carryIn: 0, available: 0 });
  });

  it('asignar en un mes futuro reduce Por Asignar desde ya', () => {
    const w = new World().income(1_000_000).assign('meta', 300_000, '2027-01');
    expect(w.month().readyToAssign).toBe(700_000);
    expect(cm(w, 'meta', '2026-12').available).toBe(0);
    expect(cm(w, 'meta', '2027-01').available).toBe(300_000);
  });

  it('un ingreso dirigido a una meta suma a esa categoría y no a Por Asignar', () => {
    const w = new World().income(500_000, '2026-12-05', 'meta');
    expect(w.month().readyToAssign).toBe(0);
    expect(cm(w, 'meta').available).toBe(500_000);
  });

  it('meses anteriores al primer movimiento no existen; un mes sin datos funciona', () => {
    const w = new World();
    expect(w.month().readyToAssign).toBe(0);
    expect(cm(w, 'mercado').available).toBe(0);
  });
});

describe('motor YNAB: compras con TC y Addi', () => {
  it('ejemplo clave: $100.000 en Mercado con TC Nu baja Mercado y sube "Disponible para pagar TC Nu", sin duplicar', () => {
    const w = new World().income(2_000_000).assign('mercado', 300_000).spend('mercado', 100_000, 'tcnu');
    const month = w.month();
    expect(cm(w, 'mercado')).toMatchObject({ activity: -100_000, available: 200_000, creditOverspent: 0 });
    expect(cm(w, 'pago-tcnu')).toMatchObject({ activity: 100_000, available: 100_000 });
    expect(month.readyToAssign).toBe(1_700_000);
    const balances = balancesByAccount(w.tx);
    expect(balances.get('tcnu')).toBe(-100_000);
    expect(balances.get('nu')).toBe(2_000_000); // el efectivo no se mueve hasta pagar la tarjeta
  });

  it('lo mismo aplica para Addi', () => {
    const w = new World().income(500_000).assign('ocio', 300_000).spend('ocio', 300_000, 'addi');
    expect(cm(w, 'pago-addi').available).toBe(300_000);
    expect(cm(w, 'ocio').available).toBe(0);
  });

  it('compra parcialmente cubierta: solo lo cubierto pasa a la reserva; el resto es deuda sin respaldo', () => {
    const w = new World().income(1_000_000).assign('mercado', 60_000).spend('mercado', 100_000, 'tcnu');
    expect(cm(w, 'mercado')).toMatchObject({ available: -40_000, creditOverspent: 40_000, cashOverspent: 0 });
    expect(cm(w, 'pago-tcnu').available).toBe(60_000);
    // el sobregasto con crédito NO se descuenta de Por Asignar
    expect(w.month('2027-01').readyToAssign).toBe(w.month().readyToAssign);
    expect(cm(w, 'mercado', '2027-01').available).toBe(0);
  });

  it('asignar después para cubrir el sobregasto mueve ese dinero a la reserva', () => {
    const w = new World().income(1_000_000).assign('mercado', 60_000).spend('mercado', 100_000, 'tcnu').assign('mercado', 40_000);
    expect(cm(w, 'mercado')).toMatchObject({ available: 0, creditOverspent: 0 });
    expect(cm(w, 'pago-tcnu').available).toBe(100_000);
  });

  it('efectivo y crédito en la misma categoría: el efectivo se cubre primero', () => {
    const w = new World().income(1_000_000).assign('mercado', 100_000)
      .spend('mercado', 70_000, 'nu').spend('mercado', 50_000, 'tcnu');
    expect(cm(w, 'mercado')).toMatchObject({ available: -20_000, creditOverspent: 20_000, cashOverspent: 0 });
    expect(cm(w, 'pago-tcnu').available).toBe(30_000);
  });

  it('sobregasto mixto: parte en efectivo y parte con crédito', () => {
    const w = new World().income(1_000_000).spend('ocio', 10_000, 'nu').spend('ocio', 20_000, 'tcnu');
    expect(cm(w, 'ocio')).toMatchObject({ available: -30_000, cashOverspent: 10_000, creditOverspent: 20_000 });
    expect(cm(w, 'pago-tcnu').available).toBe(0);
    expect(w.month('2027-01').readyToAssign).toBe(990_000);
  });

  it('compras con dos tarjetas en una categoría sin fondos suficientes se reparten proporcionalmente', () => {
    const w = new World().income(1_000_000).assign('mercado', 100_000)
      .spend('mercado', 150_000, 'tcnu').spend('mercado', 50_000, 'tcdavi');
    expect(cm(w, 'pago-tcnu').available).toBe(75_000);
    expect(cm(w, 'pago-tcdavi').available).toBe(25_000);
    expect(cm(w, 'mercado').creditOverspent).toBe(100_000);
  });

  it('una devolución a la tarjeta regresa el dinero a la categoría y lo saca de la reserva', () => {
    const w = new World().income(1_000_000).assign('mercado', 100_000)
      .spend('mercado', 100_000, 'tcnu').refund('mercado', 30_000, 'tcnu');
    expect(cm(w, 'mercado').available).toBe(30_000);
    expect(cm(w, 'pago-tcnu').available).toBe(70_000);
  });
});

describe('motor YNAB: pagos y transferencias', () => {
  it('pagar la TC desde Nu consume la reserva, baja deuda y efectivo, y no es gasto', () => {
    const w = new World().income(1_000_000).assign('mercado', 300_000)
      .spend('mercado', 100_000, 'tcnu').transfer('nu', 'tcnu', 100_000);
    expect(cm(w, 'pago-tcnu')).toMatchObject({ activity: 0, available: 0 });
    expect(cm(w, 'mercado').available).toBe(200_000);
    expect(w.month().readyToAssign).toBe(700_000);
    const b = balancesByAccount(w.tx);
    expect(b.get('tcnu')).toBe(0);
    expect(b.get('nu')).toBe(900_000);
  });

  it('pagar más de lo reservado deja la reserva negativa y se descuenta de Por Asignar el mes siguiente', () => {
    const w = new World().income(1_000_000).assign('pago-tcnu', 50_000).transfer('nu', 'tcnu', 80_000);
    expect(cm(w, 'pago-tcnu')).toMatchObject({ available: -30_000, cashOverspent: 30_000 });
    expect(w.month('2027-01').readyToAssign).toBe(920_000);
  });

  it('transferencias entre cuentas de ahorro no afectan categorías ni Por Asignar', () => {
    const w = new World().income(1_000_000).transfer('nu', 'nequi', 400_000);
    expect(w.month().readyToAssign).toBe(1_000_000);
    for (const c of w.month().categories.values()) expect(c.available).toBe(0);
    expect(balancesByAccount(w.tx).get('nequi')).toBe(400_000);
  });
});

describe('motor YNAB con el estado inicial del diagnóstico', () => {
  it('Por Asignar y reservas coinciden con lo que se eligió en el arranque', () => {
    const answers = sampleAnswers();
    const s = buildInitialState(answers, seqDeps());
    const result = computeBudget(s, '2026-12');
    expect(result.readyToAssign).toBe(summarize(answers).readyToAssign);
    const payment = s.categories.find((c) => c.name === 'Disponible para pagar TC Nu')!;
    expect(result.categories.get(payment.id)!.available).toBe(1_200_000);
    // la deuda inicial no cuenta como sobregasto
    expect(result.creditOverspentThisMonth).toBe(0);
    expect(result.cashOverspentThisMonth).toBe(0);
  });
});

describe('repartir en enteros', () => {
  it('reparte exacto y proporcional', () => {
    const r = distributeProportionally(100, [['a', 1], ['b', 1], ['c', 1]]);
    expect([...r.values()].reduce((s, v) => s + v, 0)).toBe(100);
    expect(r.get('a')).toBe(34);
    expect(distributeProportionally(0, [['a', 5]]).get('a')).toBe(0);
    expect(distributeProportionally(10, []).size).toBe(0);
  });
  it('siempre suma el total (propiedad)', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 1e9 }),
      fc.array(fc.integer({ min: 1, max: 1e7 }), { minLength: 1, maxLength: 5 }),
      (total, ws) => {
        const r = distributeProportionally(total, ws.map((w, i) => [`k${i}`, w]));
        expect([...r.values()].reduce((s, v) => s + v, 0)).toBe(total);
      },
    ));
  });
});

describe('invariante YNAB: el dinero no aparece ni desaparece (propiedad)', () => {
  const op = fc.oneof(
    fc.record({ t: fc.constant('income' as const), amount: fc.integer({ min: 1, max: 5_000_000 }), cat: fc.constantFrom(READY_TO_ASSIGN, 'meta') }),
    fc.record({ t: fc.constant('spend' as const), amount: fc.integer({ min: 1, max: 2_000_000 }), cat: fc.constantFrom('mercado', 'ocio', 'meta'), acc: fc.constantFrom('nu', 'nequi', 'tcnu', 'tcdavi', 'addi') }),
    fc.record({ t: fc.constant('refund' as const), amount: fc.integer({ min: 1, max: 500_000 }), cat: fc.constantFrom('mercado', 'ocio'), acc: fc.constantFrom('tcnu', 'addi') }),
    fc.record({ t: fc.constant('transfer' as const), amount: fc.integer({ min: 1, max: 2_000_000 }), from: fc.constantFrom('nu', 'nequi'), to: fc.constantFrom('nequi', 'tcnu', 'tcdavi', 'addi') }),
    fc.record({ t: fc.constant('assign' as const), amount: fc.integer({ min: -500_000, max: 2_000_000 }), cat: fc.constantFrom('mercado', 'ocio', 'meta', 'pago-tcnu', 'pago-addi') }),
  );
  const monthArb = fc.constantFrom('2026-11', '2026-12', '2027-01');

  it('Por Asignar + Σ disponible + sobregasto con crédito del mes = efectivo en cuentas', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(op, monthArb, fc.integer({ min: 1, max: 28 })), { maxLength: 40 }), (ops) => {
        const w = new World();
        for (const [o, month, day] of ops) {
          const date = `${month}-${String(day).padStart(2, '0')}`;
          if (o.t === 'income') w.income(o.amount, date, o.cat);
          else if (o.t === 'spend') w.spend(o.cat, o.amount, o.acc, date);
          else if (o.t === 'refund') w.refund(o.cat, o.amount, o.acc, date);
          else if (o.t === 'transfer') { if (o.from !== o.to) w.transfer(o.from, o.to, o.amount, date); }
          else w.assign(o.cat, o.amount, month);
        }
        for (const month of ['2026-11', '2026-12', '2027-01', '2027-02']) {
          const r = w.month(month);
          const sumAvailable = [...r.categories.values()].reduce((s, c) => s + c.available, 0);
          const cash = w.tx
            .filter((t) => monthOf(t.date) <= month && !isLiability(accounts.find((a) => a.id === t.accountId)!))
            .reduce((s, t) => s + t.amount, 0);
          const futureAssigned = w.budgets.filter((b) => b.month > month).reduce((s, b) => s + b.assigned, 0);
          expect(r.readyToAssign + futureAssigned + sumAvailable + r.creditOverspentThisMonth).toBe(cash);
          for (const c of r.categories.values()) {
            expect(Number.isInteger(c.available)).toBe(true);
            expect(c.cashOverspent).toBeGreaterThanOrEqual(0);
            expect(c.creditOverspent).toBeGreaterThanOrEqual(0);
            expect(c.cashOverspent + c.creditOverspent).toBe(Math.max(0, -c.available));
          }
        }
      }),
      { numRuns: 400 },
    );
  });
});
