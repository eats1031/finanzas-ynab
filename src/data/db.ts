import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  Account, Category, CategoryGroup, MonthBudget, Reconciliation, Statement, Transaction,
} from '../domain/types';

export interface SettingRow {
  key: string;
  value: unknown;
}

export const DB_NAME = 'finanzas-ynab';
/** Sube con cada cambio de esquema; cada versión nueva lleva su migración y su prueba. */
export const SCHEMA_VERSION = 2;

export class FinanzasDB extends Dexie {
  accounts!: EntityTable<Account, 'id'>;
  categoryGroups!: EntityTable<CategoryGroup, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  monthBudgets!: Table<MonthBudget, [string, string]>;
  transactions!: EntityTable<Transaction, 'id'>;
  reconciliations!: EntityTable<Reconciliation, 'id'>;
  statements!: EntityTable<Statement, 'id'>;
  settings!: EntityTable<SettingRow, 'key'>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(1).stores({
      accounts: 'id, type, institution, parentAccountId',
      categoryGroups: 'id, sortOrder',
      categories: 'id, groupId, kind, linkedAccountId',
      monthBudgets: '[month+categoryId], month, categoryId',
      transactions: 'id, accountId, date, categoryId, kind, transferPairId, [accountId+date]',
      reconciliations: 'id, accountId, date',
      statements: 'id, accountId, dueDate',
      settings: 'key',
    });
    // v2: créditos (entidad, tasa mensual, capital) y pagos agrupados. Solo agrega campos: no borra nada.
    this.version(2)
      .stores({
        transactions: 'id, accountId, date, categoryId, kind, transferPairId, paymentGroupId, [accountId+date]',
      })
      .upgrade(async (tx) => {
        await tx.table('accounts').toCollection().modify((account: Account) => {
          if (account.type === 'installment' && !account.lender) {
            account.lender = 'Addi';
            account.lenderType = 'entity';
          }
        });
      });
  }

  /** Tablas con datos financieros (todo menos ajustes). */
  get dataTables() {
    return [
      this.accounts, this.categoryGroups, this.categories, this.monthBudgets,
      this.transactions, this.reconciliations, this.statements,
    ];
  }
}

let instance: FinanzasDB | null = null;

export function getDb(): FinanzasDB {
  instance ??= new FinanzasDB();
  return instance;
}
