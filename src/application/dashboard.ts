import { balancesByAccount } from '../domain/accounts/balances';
import { buildAccountsOverview } from '../domain/accounts/overview';
import {
  budgetExecution, bufferDays, buildAlerts, cashFlowHistory, creditHealth, financialCosts,
  type Buffer, type CashFlow, type CategoryExecution, type CreditHealth, type FinancialAlert, type FinancialCostSummary,
} from '../domain/analytics/analytics';
import { addDays, monthOf, type ISODate } from '../domain/dates';
import { formatCOP } from '../domain/money';
import type { NetWorth } from '../domain/accounts/balances';
import type { YieldProjection } from '../domain/interest/effectiveAnnual';
import { computeBudget } from '../domain/ynab/budgetEngine';
import { backupStatus } from '../data/backup/backup';
import type { FinanzasDB } from '../data/db';
import { getAllSettings } from '../data/repositories/settingsRepo';

export interface Dashboard {
  alerts: FinancialAlert[];
  totals: NetWorth;
  history: CashFlow[];
  execution: CategoryExecution[];
  credit: CreditHealth[];
  /** rendimiento estimado al mes de cuentas con tasa */
  monthlyYield: YieldProjection;
  /** costos financieros de los últimos 30 días */
  costs30: FinancialCostSummary;
  buffer: Buffer;
}

export async function loadDashboard(db: FinanzasDB, today: ISODate): Promise<Dashboard> {
  const [accounts, categories, monthBudgets, transactions, statements, settings] = await Promise.all([
    db.accounts.toArray(), db.categories.toArray(), db.monthBudgets.toArray(), db.transactions.toArray(),
    db.statements.toArray(), getAllSettings(db),
  ]);
  const month = monthOf(today);
  const balances = balancesByAccount(transactions);
  const budget = computeBudget({ accounts, categories, monthBudgets, transactions }, month);
  const overview = buildAccountsOverview(accounts, balances, today, settings.yieldWithholdingRate);
  const credit = creditHealth(accounts, balances, budget, categories, statements, today);
  const backup = backupStatus(settings.lastBackupAt, today, settings.backupReminderDays);
  return {
    alerts: buildAlerts({ credit, budget, daysSinceBackup: backup.daysSince, backupReminderDays: settings.backupReminderDays, today }, formatCOP),
    totals: overview.totals,
    history: cashFlowHistory(transactions, accounts, month, 6),
    execution: budgetExecution(budget, [...categories].sort((a, b) => a.sortOrder - b.sortOrder)),
    credit,
    monthlyYield: overview.totalYield,
    costs30: financialCosts(transactions, addDays(today, -29), today),
    buffer: bufferDays(transactions, accounts, balances, today),
  };
}
