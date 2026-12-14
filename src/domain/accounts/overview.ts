import type { COP } from '../money';
import { daysBetween, nextDayOfMonth, type ISODate } from '../dates';
import { projectYield, type YieldProjection } from '../interest/effectiveAnnual';
import { creditUtilization, type CreditUtilization } from '../credit/utilization';
import type { Account } from '../types';
import { debtOf, isLiability, netWorth, type NetWorth } from './balances';

export interface DepositView {
  account: Account;
  balance: COP;
  yield: YieldProjection | null;
  pockets: DepositView[];
  /** saldo propio + bolsillos/Cajitas */
  groupTotal: COP;
}

export interface CreditView {
  account: Account;
  debt: COP;
  utilization: CreditUtilization | null;
  nextStatementDate: ISODate | null;
  nextDueDate: ISODate | null;
  daysToDue: number | null;
}

export interface AccountsOverview {
  deposits: DepositView[];
  credits: CreditView[];
  totals: NetWorth;
  /** rendimiento estimado sumando todas las cuentas con tasa */
  totalYield: YieldProjection;
}

export function buildAccountsOverview(
  accounts: readonly Account[],
  balances: ReadonlyMap<string, COP>,
  today: ISODate,
  withholdingRate = 0,
): AccountsOverview {
  const open = [...accounts].filter((a) => !a.closed).sort((a, b) => a.sortOrder - b.sortOrder);
  const totalYield: YieldProjection = { daily: 0, monthly: 0, annual: 0 };

  const toDeposit = (account: Account): DepositView => {
    const balance = balances.get(account.id) ?? 0;
    const y = account.rateEA !== undefined ? projectYield(balance, account.rateEA, withholdingRate) : null;
    if (y) {
      totalYield.daily += y.daily;
      totalYield.monthly += y.monthly;
      totalYield.annual += y.annual;
    }
    const pockets = open.filter((p) => p.parentAccountId === account.id).map(toDeposit);
    return { account, balance, yield: y, pockets, groupTotal: balance + pockets.reduce((s, p) => s + p.groupTotal, 0) };
  };

  const deposits = open.filter((a) => !isLiability(a) && !a.parentAccountId).map(toDeposit);

  const credits = open.filter(isLiability).map((account): CreditView => {
    const debt = debtOf(balances.get(account.id) ?? 0);
    const isCard = account.type === 'credit_card';
    const nextDueDate = account.dueDay ? nextDayOfMonth(today, account.dueDay) : null;
    return {
      account,
      debt,
      utilization: isCard && account.creditLimit !== undefined ? creditUtilization(debt, account.creditLimit) : null,
      nextStatementDate: account.statementDay ? nextDayOfMonth(today, account.statementDay) : null,
      nextDueDate,
      daysToDue: nextDueDate ? daysBetween(today, nextDueDate) : null,
    };
  });

  return { deposits, credits, totals: netWorth(open, balances), totalYield };
}
