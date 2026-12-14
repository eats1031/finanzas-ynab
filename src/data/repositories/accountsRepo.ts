import { balancesByAccount } from '../../domain/accounts/balances';
import { buildAccountsOverview, type AccountsOverview } from '../../domain/accounts/overview';
import type { ISODate } from '../../domain/dates';
import type { COP } from '../../domain/money';
import type { Account } from '../../domain/types';
import type { FinanzasDB } from '../db';
import { getSetting } from './settingsRepo';

export async function listAccounts(db: FinanzasDB): Promise<Account[]> {
  return db.accounts.orderBy('id').toArray().then((list) => list.sort((a, b) => a.sortOrder - b.sortOrder));
}

export async function getBalances(db: FinanzasDB): Promise<Map<string, COP>> {
  return balancesByAccount(await db.transactions.toArray());
}

export async function loadAccountsOverview(db: FinanzasDB, today: ISODate): Promise<AccountsOverview> {
  const [accounts, balances, withholding] = await Promise.all([
    listAccounts(db),
    getBalances(db),
    getSetting(db, 'yieldWithholdingRate'),
  ]);
  return buildAccountsOverview(accounts, balances, today, withholding);
}
