import { sumCOP, type COP } from '../money';
import type { Account } from '../types';

/**
 * El saldo nunca se guarda: es la suma de los movimientos de la cuenta.
 * En tarjetas y créditos el saldo es negativo (deuda).
 */
export function balancesByAccount(
  transactions: ReadonlyArray<{ accountId: string; amount: COP }>,
): Map<string, COP> {
  const grouped = new Map<string, COP[]>();
  for (const tx of transactions) {
    const list = grouped.get(tx.accountId) ?? [];
    list.push(tx.amount);
    grouped.set(tx.accountId, list);
  }
  const result = new Map<string, COP>();
  for (const [id, amounts] of grouped) result.set(id, sumCOP(amounts));
  return result;
}

export function isLiability(account: Pick<Account, 'type'>): boolean {
  return account.type === 'credit_card' || account.type === 'installment' || account.type === 'loan';
}

/** Deuda positiva a partir del saldo de una cuenta de crédito. */
export function debtOf(balance: COP): COP {
  return balance < 0 ? -balance : 0;
}

export interface NetWorth {
  cash: COP;
  debt: COP;
  netWorth: COP;
}

export function netWorth(
  accounts: ReadonlyArray<Pick<Account, 'id' | 'type' | 'closed'>>,
  balances: ReadonlyMap<string, COP>,
): NetWorth {
  let cash = 0;
  let debt = 0;
  for (const account of accounts) {
    if (account.closed) continue;
    const balance = balances.get(account.id) ?? 0;
    if (isLiability(account)) debt += debtOf(balance);
    else cash += balance;
  }
  return { cash, debt, netWorth: cash - debt };
}
