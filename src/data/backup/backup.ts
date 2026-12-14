import { z } from 'zod';
import { daysBetween, todayInBogota, type ISODate } from '../../domain/dates';
import { READY_TO_ASSIGN, type Transaction } from '../../domain/types';
import { SCHEMA_VERSION, type FinanzasDB } from '../db';

export const BACKUP_APP_ID = 'finanzas-ynab';

const int = z.number().int().refine(Number.isSafeInteger);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const month = z.string().regex(/^\d{4}-\d{2}$/);
const day = z.number().int().min(1).max(31);
const rate = z.number().min(0).max(1);

const account = z.object({
  id: z.string().min(1), name: z.string().min(1),
  institution: z.enum(['nu', 'nequi', 'davivienda', 'addi', 'otro']),
  type: z.enum(['deposit', 'pocket', 'credit_card', 'installment', 'loan']),
  parentAccountId: z.string().optional(), onBudget: z.boolean(), rateEA: rate.optional(),
  creditLimit: int.optional(), statementDay: day.optional(), dueDay: day.optional(),
  installmentsRemaining: int.optional(), installmentAmount: int.optional(),
  lender: z.string().optional(), lenderType: z.enum(['entity', 'person']).optional(),
  monthlyRate: rate.optional(), principal: int.optional(), capitalPaidBefore: int.optional(),
  closed: z.boolean(), sortOrder: z.number(), createdAt: z.string(), updatedAt: z.string(),
});
const costType = z.enum(['interest', 'handling_fee', 'insurance', 'gmf', 'other']);
const group = z.object({ id: z.string().min(1), name: z.string(), sortOrder: z.number(), system: z.enum(['credit_payments', 'financial_costs']).optional() });
const category = z.object({
  id: z.string().min(1), groupId: z.string(), name: z.string(), kind: z.enum(['regular', 'credit_payment']),
  linkedAccountId: z.string().optional(), costType: costType.optional(),
  goalType: z.enum(['target_balance', 'monthly']).optional(), goalAmount: int.optional(), goalDate: date.optional(),
  hidden: z.boolean(), sortOrder: z.number(),
});
const monthBudget = z.object({ month, categoryId: z.string(), assigned: int });
const transaction = z.object({
  id: z.string().min(1), accountId: z.string(), date, amount: int,
  kind: z.enum(['income', 'expense', 'transfer', 'financial_cost', 'opening', 'adjustment']),
  categoryId: z.string().optional(), transferPairId: z.string().optional(),
  incomeType: z.enum(['salary', 'extra', 'yield']).optional(), costType: costType.optional(),
  payee: z.string().optional(), memo: z.string().optional(),
  paymentGroupId: z.string().optional(), relatedAccountId: z.string().optional(),
  cleared: z.enum(['pending', 'cleared', 'reconciled']), createdAt: z.string(), updatedAt: z.string(),
});
const reconciliation = z.object({ id: z.string(), accountId: z.string(), date, bankBalance: int, appBalance: int, adjustmentTxId: z.string().optional() });
const statement = z.object({ id: z.string(), accountId: z.string(), cutoffDate: date, dueDate: date, totalPayment: int, minimumPayment: int });
const setting = z.object({ key: z.string(), value: z.unknown() });

export const backupSchema = z.object({
  app: z.literal(BACKUP_APP_ID),
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  data: z.object({
    accounts: z.array(account), categoryGroups: z.array(group), categories: z.array(category),
    monthBudgets: z.array(monthBudget), transactions: z.array(transaction),
    reconciliations: z.array(reconciliation), statements: z.array(statement), settings: z.array(setting),
  }),
});

export type Backup = z.infer<typeof backupSchema>;

export async function createBackup(db: FinanzasDB, now = new Date()): Promise<Backup> {
  return db.transaction('r', [...db.dataTables, db.settings], async () => ({
    app: BACKUP_APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    data: {
      accounts: await db.accounts.toArray(),
      categoryGroups: await db.categoryGroups.toArray(),
      categories: await db.categories.toArray(),
      monthBudgets: await db.monthBudgets.toArray(),
      transactions: await db.transactions.toArray(),
      reconciliations: await db.reconciliations.toArray(),
      statements: await db.statements.toArray(),
      settings: (await db.settings.toArray()).filter((s) => s.key !== 'persistStatus'),
    },
  }));
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

/** Revisa que las referencias internas cuadren (cuentas, categorías, transferencias). */
function checkIntegrity(backup: Backup): void {
  const { data } = backup;
  const accounts = new Set(data.accounts.map((a) => a.id));
  const categories = new Set(data.categories.map((c) => c.id));
  const groups = new Set(data.categoryGroups.map((g) => g.id));
  const unique = (ids: string[], what: string) => {
    if (new Set(ids).size !== ids.length) throw new BackupError(`El respaldo tiene ${what} repetidos`);
  };
  unique(data.accounts.map((a) => a.id), 'cuentas');
  unique(data.transactions.map((t) => t.id), 'movimientos');
  unique(data.categories.map((c) => c.id), 'categorías');
  for (const c of data.categories) if (!groups.has(c.groupId)) throw new BackupError('Una categoría apunta a un grupo que no existe');
  for (const b of data.monthBudgets) if (!categories.has(b.categoryId)) throw new BackupError('Una asignación apunta a una categoría que no existe');
  const pairs = new Map<string, Transaction[]>();
  for (const t of data.transactions) {
    if (!accounts.has(t.accountId)) throw new BackupError('Un movimiento apunta a una cuenta que no existe');
    if (t.categoryId && t.categoryId !== READY_TO_ASSIGN && !categories.has(t.categoryId)) {
      throw new BackupError('Un movimiento apunta a una categoría que no existe');
    }
    if (t.transferPairId) pairs.set(t.transferPairId, [...(pairs.get(t.transferPairId) ?? []), t]);
  }
  for (const legs of pairs.values()) {
    if (legs.length !== 2 || legs[0]!.amount + legs[1]!.amount !== 0) throw new BackupError('Hay una transferencia incompleta en el respaldo');
  }
}

/** Lee y valida un respaldo. No toca la base. */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('El archivo no es un respaldo válido (no es JSON)');
  }
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    const app = (raw as { app?: unknown } | null)?.app;
    throw new BackupError(app === BACKUP_APP_ID ? 'El respaldo está dañado o incompleto' : 'Este archivo no es un respaldo de esta app');
  }
  if (parsed.data.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError('El respaldo es de una versión más nueva de la app. Actualiza la app primero.');
  }
  checkIntegrity(parsed.data);
  return parsed.data;
}

/** Reemplaza TODOS los datos por los del respaldo, de forma atómica. */
export async function restoreBackup(db: FinanzasDB, backup: Backup): Promise<void> {
  await db.transaction('rw', [...db.dataTables, db.settings], async () => {
    await Promise.all([...db.dataTables, db.settings].map((t) => t.clear()));
    const d = backup.data;
    // respaldos de la versión 1: misma actualización que la migración de Dexie
    await db.accounts.bulkAdd(d.accounts.map((a) =>
      a.type === 'installment' && !a.lender ? { ...a, lender: 'Addi', lenderType: 'entity' as const } : a));
    await db.categoryGroups.bulkAdd(d.categoryGroups);
    await db.categories.bulkAdd(d.categories);
    await db.monthBudgets.bulkAdd(d.monthBudgets);
    await db.transactions.bulkAdd(d.transactions as Transaction[]);
    await db.reconciliations.bulkAdd(d.reconciliations);
    await db.statements.bulkAdd(d.statements);
    await db.settings.bulkAdd(d.settings.map((s) => ({ key: s.key, value: s.value })));
  });
}

export function backupFileName(today: ISODate = todayInBogota()): string {
  return `finanzas-respaldo-${today}.json`;
}

export interface BackupStatus {
  daysSince: number | null;
  overdue: boolean;
}

export function backupStatus(lastBackupAt: string | null, today: ISODate, reminderDays: number): BackupStatus {
  if (!lastBackupAt) return { daysSince: null, overdue: true };
  const daysSince = Math.max(0, daysBetween(todayInBogota(new Date(lastBackupAt)), today));
  return { daysSince, overdue: daysSince >= reminderDays };
}
