import { addMonths, monthOf, type MonthKey } from '../dates';
import type { COP } from '../money';
import { READY_TO_ASSIGN, type Account, type Category, type MonthBudget, type Transaction } from '../types';
import { isLiability } from '../accounts/balances';

/**
 * Motor de presupuesto YNAB.
 *
 * Reglas (por categoría y por mes):
 * - Disponible = arrastre del mes anterior (solo si era positivo) + asignado + actividad.
 * - Compras con TC/Addi: la categoría baja por el total. A la reserva de pago de esa tarjeta
 *   pasa la parte que la categoría tenía cubierta. El efectivo de la categoría se usa primero
 *   para los gastos en efectivo y lo que sobra respalda las compras a crédito.
 * - Lo no cubierto de una compra a crédito es "sobregasto con crédito": queda como deuda sin respaldo.
 * - El sobregasto en efectivo se descuenta de Por Asignar del mes siguiente.
 * - Pagar la tarjeta desde una cuenta es una transferencia: consume la reserva de pago.
 */

export interface CategoryMonth {
  categoryId: string;
  carryIn: COP;
  assigned: COP;
  /** gastos e ingresos categorizados del mes (y, en reservas de pago, pagos y lo recibido de categorías) */
  activity: COP;
  available: COP;
  /** parte negativa por gastos en efectivo: se descuenta de Por Asignar del mes siguiente */
  cashOverspent: COP;
  /** parte negativa por compras a crédito no cubiertas: deuda sin respaldo */
  creditOverspent: COP;
}

export interface MonthBudgetResult {
  month: MonthKey;
  categories: Map<string, CategoryMonth>;
  readyToAssign: COP;
  /** desglose de Por Asignar */
  inflowsToDate: COP;
  assignedTotal: COP;
  cashOverspentPreviousMonths: COP;
  /** sobregasto en efectivo de este mes (afectará el mes siguiente) */
  cashOverspentThisMonth: COP;
  creditOverspentThisMonth: COP;
}

export interface BudgetInput {
  accounts: readonly Account[];
  categories: readonly Category[];
  monthBudgets: readonly MonthBudget[];
  transactions: readonly Transaction[];
}

interface MonthAgg {
  /** actividad en efectivo por categoría */
  cash: Map<string, COP>;
  /** actividad a crédito por categoría y por tarjeta (con signo: gasto negativo) */
  credit: Map<string, Map<string, COP>>;
  /** pagos recibidos por tarjeta (transferencias hacia la tarjeta) */
  payments: Map<string, COP>;
  /** entradas a Por Asignar */
  rtaInflows: COP;
}

const add = (map: Map<string, COP>, key: string, value: COP) => map.set(key, (map.get(key) ?? 0) + value);

function aggregate(input: BudgetInput): Map<MonthKey, MonthAgg> {
  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const result = new Map<MonthKey, MonthAgg>();
  const agg = (month: MonthKey) => {
    let m = result.get(month);
    if (!m) {
      m = { cash: new Map(), credit: new Map(), payments: new Map(), rtaInflows: 0 };
      result.set(month, m);
    }
    return m;
  };

  const legsByPair = new Map<string, Transaction[]>();
  for (const tx of input.transactions) {
    if (tx.transferPairId) legsByPair.set(tx.transferPairId, [...(legsByPair.get(tx.transferPairId) ?? []), tx]);
  }

  for (const tx of input.transactions) {
    const account = accountById.get(tx.accountId);
    if (!account || !account.onBudget) continue;
    const m = agg(monthOf(tx.date));
    const liability = isLiability(account);

    if (tx.transferPairId) {
      // Solo importan las transferencias que entran o salen de una tarjeta/crédito desde efectivo
      if (!liability) continue;
      const other = legsByPair.get(tx.transferPairId)?.find((t) => t.id !== tx.id);
      const otherAccount = other ? accountById.get(other.accountId) : undefined;
      if (otherAccount && !isLiability(otherAccount) && otherAccount.onBudget) add(m.payments, account.id, tx.amount);
      continue;
    }
    if (!tx.categoryId) continue;
    if (tx.categoryId === READY_TO_ASSIGN) {
      m.rtaInflows += tx.amount;
      continue;
    }
    if (liability) {
      const byCard = m.credit.get(tx.categoryId) ?? new Map<string, COP>();
      add(byCard, account.id, tx.amount);
      m.credit.set(tx.categoryId, byCard);
    } else {
      add(m.cash, tx.categoryId, tx.amount);
    }
  }
  return result;
}

/** Reparte `total` proporcionalmente a `weights` en enteros (método del mayor residuo). */
export function distributeProportionally(total: COP, weights: ReadonlyArray<[string, COP]>): Map<string, COP> {
  const result = new Map<string, COP>();
  const sum = weights.reduce((s, [, w]) => s + w, 0);
  if (sum <= 0 || total <= 0) {
    for (const [k] of weights) result.set(k, 0);
    return result;
  }
  let assigned = 0;
  const remainders: Array<[string, number]> = [];
  for (const [k, w] of weights) {
    const exact = (total * w) / sum;
    const floor = Math.floor(exact);
    result.set(k, floor);
    assigned += floor;
    remainders.push([k, exact - floor]);
  }
  remainders.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (let i = 0; i < total - assigned; i++) {
    const key = remainders[i % remainders.length]![0];
    result.set(key, result.get(key)! + 1);
  }
  return result;
}

function firstMonth(input: BudgetInput, target: MonthKey): MonthKey {
  let first = target;
  for (const tx of input.transactions) {
    const m = monthOf(tx.date);
    if (m < first) first = m;
  }
  for (const b of input.monthBudgets) if (b.month < first) first = b.month;
  return first;
}

export function computeBudget(input: BudgetInput, target: MonthKey): MonthBudgetResult {
  const months = aggregate(input);
  const assignedByMonth = new Map<MonthKey, Map<string, COP>>();
  let assignedTotal = 0;
  for (const b of input.monthBudgets) {
    const map = assignedByMonth.get(b.month) ?? new Map<string, COP>();
    add(map, b.categoryId, b.assigned);
    assignedByMonth.set(b.month, map);
    assignedTotal += b.assigned; // incluye meses futuros: ese dinero ya no está libre
  }

  const regular = input.categories.filter((c) => c.kind === 'regular');
  const payments = input.categories.filter((c) => c.kind === 'credit_payment');

  let prev = new Map<string, COP>();
  let inflows = 0;
  let cashOverPrev = 0;
  let current: MonthBudgetResult | null = null;

  for (let month = firstMonth(input, target); month <= target; month = addMonths(month, 1)) {
    const agg = months.get(month);
    const assigned = assignedByMonth.get(month) ?? new Map<string, COP>();
    const categories = new Map<string, CategoryMonth>();
    const movedToCard = new Map<string, COP>();
    inflows += agg?.rtaInflows ?? 0;

    for (const c of regular) {
      const carryIn = Math.max(0, prev.get(c.id) ?? 0);
      const asg = assigned.get(c.id) ?? 0;
      const cash = agg?.cash.get(c.id) ?? 0;
      const byCard = agg?.credit.get(c.id) ?? new Map<string, COP>();
      let spends = 0;
      let refunds = 0;
      const spendWeights: Array<[string, COP]> = [];
      for (const [card, amount] of byCard) {
        if (amount < 0) {
          spends += -amount;
          spendWeights.push([card, -amount]);
        } else if (amount > 0) {
          refunds += amount;
          add(movedToCard, card, -amount); // la devolución sale de la reserva de pago y vuelve a la categoría
        }
      }
      const pool = carryIn + asg + cash + refunds;
      const funded = Math.min(Math.max(pool, 0), spends);
      for (const [card, share] of distributeProportionally(funded, spendWeights)) add(movedToCard, card, share);
      const available = pool - spends;
      categories.set(c.id, {
        categoryId: c.id,
        carryIn,
        assigned: asg,
        activity: cash + refunds - spends,
        available,
        creditOverspent: spends - funded,
        cashOverspent: Math.max(0, -pool),
      });
    }

    for (const c of payments) {
      const card = c.linkedAccountId ?? '';
      const carryIn = Math.max(0, prev.get(c.id) ?? 0);
      const asg = assigned.get(c.id) ?? 0;
      const activity = (movedToCard.get(card) ?? 0) - (agg?.payments.get(card) ?? 0);
      const available = carryIn + asg + activity;
      categories.set(c.id, {
        categoryId: c.id, carryIn, assigned: asg, activity, available,
        cashOverspent: Math.max(0, -available), creditOverspent: 0,
      });
    }

    let cashOverThis = 0;
    let creditOverThis = 0;
    for (const cm of categories.values()) {
      cashOverThis += cm.cashOverspent;
      creditOverThis += cm.creditOverspent;
    }

    if (month === target) {
      current = {
        month,
        categories,
        readyToAssign: inflows - assignedTotal - cashOverPrev,
        inflowsToDate: inflows,
        assignedTotal,
        cashOverspentPreviousMonths: cashOverPrev,
        cashOverspentThisMonth: cashOverThis,
        creditOverspentThisMonth: creditOverThis,
      };
    }
    cashOverPrev += cashOverThis;
    prev = new Map([...categories].map(([id, cm]) => [id, cm.available]));
  }
  return current!;
}
