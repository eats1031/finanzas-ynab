import { debtOf, isLiability } from '../accounts/balances';
import { addDays, addMonths, daysBetween, monthOf, nextDayOfMonth, type ISODate, type MonthKey } from '../dates';
import { creditUtilization, type UtilizationLevel } from '../credit/utilization';
import type { COP } from '../money';
import type { Account, Category, FinancialCostType, Statement, Transaction } from '../types';
import type { MonthBudgetResult } from '../ynab/budgetEngine';

const isSpending = (t: Transaction) => t.kind === 'expense' || t.kind === 'financial_cost';

function onBudgetIds(accounts: readonly Account[]): Set<string> {
  return new Set(accounts.filter((a) => a.onBudget).map((a) => a.id));
}

export interface CashFlow {
  month: MonthKey;
  income: COP;
  /** egresos reales (gastos + costos financieros, neto de devoluciones). Excluye transferencias. */
  expenses: COP;
  net: COP;
  /** (ingresos − egresos) / ingresos; null si no hubo ingresos */
  savingsRate: number | null;
}

/** Flujo de caja del mes: ingresos reales vs. egresos reales, sin transferencias internas ni saldos iniciales. */
export function cashFlow(transactions: readonly Transaction[], accounts: readonly Account[], month: MonthKey): CashFlow {
  const ids = onBudgetIds(accounts);
  let income = 0;
  let expenses = 0;
  for (const t of transactions) {
    if (!ids.has(t.accountId) || monthOf(t.date) !== month) continue;
    if (t.kind === 'income') income += t.amount;
    else if (isSpending(t)) expenses -= t.amount;
  }
  const net = income - expenses;
  return { month, income, expenses, net, savingsRate: income > 0 ? net / income : null };
}

export function cashFlowHistory(
  transactions: readonly Transaction[], accounts: readonly Account[], lastMonth: MonthKey, count: number,
): CashFlow[] {
  return Array.from({ length: count }, (_, i) => cashFlow(transactions, accounts, addMonths(lastMonth, i - count + 1)));
}

export interface CategoryExecution {
  category: Category;
  assigned: COP;
  spent: COP;
  available: COP;
  /** gastado / (arrastre + asignado); null si no había presupuesto */
  ratio: number | null;
}

/** Ejecución del presupuesto: asignado vs. gastado vs. disponible por categoría (solo categorías normales). */
export function budgetExecution(result: MonthBudgetResult, categories: readonly Category[]): CategoryExecution[] {
  return categories
    .filter((c) => c.kind === 'regular' && !c.hidden)
    .map((category) => {
      const cm = result.categories.get(category.id);
      const budget = (cm?.carryIn ?? 0) + (cm?.assigned ?? 0);
      const spent = Math.max(0, -(cm?.activity ?? 0));
      return { category, assigned: cm?.assigned ?? 0, spent, available: cm?.available ?? 0, ratio: budget > 0 ? spent / budget : null };
    })
    .filter((e) => e.assigned !== 0 || e.spent !== 0 || e.available !== 0);
}

export interface FinancialCostSummary {
  total: COP;
  byType: Record<FinancialCostType, COP>;
  byAccount: Map<string, COP>;
}

/** Costos financieros (intereses, cuotas de manejo, seguros, 4x1000) entre dos fechas, incluidas. */
export function financialCosts(transactions: readonly Transaction[], from: ISODate, to: ISODate): FinancialCostSummary {
  const byType: Record<FinancialCostType, COP> = { interest: 0, handling_fee: 0, insurance: 0, gmf: 0, other: 0 };
  const byAccount = new Map<string, COP>();
  let total = 0;
  for (const t of transactions) {
    if (t.kind !== 'financial_cost' || t.date < from || t.date > to) continue;
    const cost = -t.amount;
    total += cost;
    byType[t.costType ?? 'other'] += cost;
    byAccount.set(t.accountId, (byAccount.get(t.accountId) ?? 0) + cost);
  }
  return { total, byType, byAccount };
}

export interface Buffer {
  liquidCash: COP;
  averageDailySpending: COP;
  /** cuántos días de gasto cubre el efectivo actual; null si no hay gastos registrados */
  days: number | null;
  /** true si hay menos de 60 días de historia: el promedio todavía es poco confiable */
  preliminary: boolean;
}

/**
 * Días de respaldo: efectivo disponible ÷ gasto diario promedio de los últimos `windowDays` días.
 * Si llevas menos tiempo usando la app, el promedio usa solo los días desde el primer gasto.
 */
export function bufferDays(
  transactions: readonly Transaction[], accounts: readonly Account[], balances: ReadonlyMap<string, COP>,
  today: ISODate, windowDays = 90,
): Buffer {
  const liquidCash = accounts
    .filter((a) => a.onBudget && !a.closed && !isLiability(a))
    .reduce((s, a) => s + Math.max(0, balances.get(a.id) ?? 0), 0);
  const from = addDays(today, -(windowDays - 1));
  let spent = 0;
  let first: ISODate | null = null;
  for (const t of transactions) {
    if (!isSpending(t) || t.date < from || t.date > today) continue;
    spent -= t.amount;
    if (!first || t.date < first) first = t.date;
  }
  if (!first || spent <= 0) return { liquidCash, averageDailySpending: 0, days: null, preliminary: true };
  const span = Math.max(30, daysBetween(first, today) + 1); // mínimo un mes para no exagerar al empezar
  const average = Math.round(spent / Math.min(span, windowDays));
  return {
    liquidCash, averageDailySpending: average, days: Math.floor(liquidCash / Math.max(1, average)),
    preliminary: daysBetween(first, today) + 1 < 60,
  };
}

export interface CreditHealth {
  account: Account;
  debt: COP;
  /** reserva disponible para pagarla */
  reserved: COP;
  unbacked: COP;
  limit: COP | null;
  utilization: number | null;
  level: UtilizationLevel;
  nextStatementDate: ISODate | null;
  nextDueDate: ISODate | null;
  daysToDue: number | null;
  /** del último extracto registrado con fecha límite vigente */
  statement: Statement | null;
}

export function creditHealth(
  accounts: readonly Account[], balances: ReadonlyMap<string, COP>, budget: MonthBudgetResult,
  categories: readonly Category[], statements: readonly Statement[], today: ISODate,
): CreditHealth[] {
  return accounts.filter((a) => !a.closed && isLiability(a)).map((account) => {
    const debt = debtOf(balances.get(account.id) ?? 0);
    const payment = categories.find((c) => c.kind === 'credit_payment' && c.linkedAccountId === account.id);
    const reserved = Math.max(0, payment ? budget.categories.get(payment.id)?.available ?? 0 : 0);
    const limit = account.type === 'credit_card' && account.creditLimit ? account.creditLimit : null;
    const u = limit ? creditUtilization(debt, limit) : null;
    const statement = statements
      .filter((s) => s.accountId === account.id && s.dueDate >= today)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? null;
    const nextDueDate = statement?.dueDate ?? (account.dueDay ? nextDayOfMonth(today, account.dueDay) : null);
    return {
      account, debt, reserved, unbacked: Math.max(0, debt - reserved), limit,
      utilization: u?.ratio ?? null, level: u?.level ?? 'ok',
      nextStatementDate: account.statementDay ? nextDayOfMonth(today, account.statementDay) : null,
      nextDueDate, daysToDue: nextDueDate ? daysBetween(today, nextDueDate) : null, statement,
    };
  });
}

export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface FinancialAlert {
  id: string;
  severity: AlertSeverity;
  message: string;
}

export interface AlertInput {
  credit: readonly CreditHealth[];
  budget: MonthBudgetResult;
  daysSinceBackup: number | null;
  backupReminderDays: number;
  today?: ISODate;
}

const ORDER: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

/** Alertas accionables, de la más urgente a la menos. */
export function buildAlerts(input: AlertInput, format: (v: COP) => string): FinancialAlert[] {
  const alerts: FinancialAlert[] = [];
  for (const c of input.credit) {
    const name = c.account.name;
    if (c.debt > 0 && c.daysToDue !== null && c.daysToDue <= 5) {
      const when = c.daysToDue === 0 ? 'hoy' : c.daysToDue === 1 ? 'mañana' : `en ${c.daysToDue} días`;
      const amount = c.statement ? ` Pago total ${format(c.statement.totalPayment)}, mínimo ${format(c.statement.minimumPayment)}.` : '';
      alerts.push({ id: `due-${c.account.id}`, severity: c.daysToDue <= 2 ? 'critical' : 'warning', message: `${name}: el pago vence ${when}.${amount}` });
    }
    if (c.unbacked > 0) {
      alerts.push({ id: `unbacked-${c.account.id}`, severity: 'warning', message: `${name}: ${format(c.unbacked)} de deuda sin dinero reservado.` });
    }
    if (c.level === 'over' || c.level === 'high') {
      alerts.push({
        id: `util-${c.account.id}`, severity: c.level === 'over' ? 'critical' : 'warning',
        message: `${name}: usas el ${Math.round((c.utilization ?? 0) * 100)} % del cupo.`,
      });
    }
    if (c.nextStatementDate && input.today) {
      const d = daysBetween(input.today, c.nextStatementDate);
      if (d <= 3) {
        alerts.push({ id: `cutoff-${c.account.id}`, severity: 'info', message: `${name}: el corte es ${d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`}.` });
      }
    }
  }
  if (input.budget.readyToAssign < 0) {
    alerts.push({ id: 'rta', severity: 'critical', message: `Asignaste ${format(-input.budget.readyToAssign)} más de lo que tienes.` });
  }
  if (input.budget.cashOverspentThisMonth > 0) {
    alerts.push({ id: 'overspent', severity: 'warning', message: `Tienes ${format(input.budget.cashOverspentThisMonth)} de sobregasto en efectivo este mes.` });
  }
  if (input.daysSinceBackup === null) {
    alerts.push({ id: 'backup', severity: 'warning', message: 'Aún no has hecho ningún respaldo de tus datos.' });
  } else if (input.daysSinceBackup >= input.backupReminderDays) {
    alerts.push({ id: 'backup', severity: 'warning', message: `Tu último respaldo fue hace ${input.daysSinceBackup} días.` });
  }
  return alerts.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}
