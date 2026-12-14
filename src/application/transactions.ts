import { isLiability } from '../domain/accounts/balances';
import { monthOf, type ISODate, type MonthKey } from '../domain/dates';
import {
  buildAdjustment, buildTransactions, gmfFor, planReconciliation, type BuildTxDeps, type DraftContext,
  type ReconcilePlan, type TransactionDraft,
} from '../domain/transactions/drafts';
import type { Transaction, TransactionKind } from '../domain/types';
import type { FinanzasDB } from '../data/db';

export class LockedTransactionError extends Error {
  constructor() {
    super('Este movimiento ya está conciliado o es un saldo inicial y no se puede cambiar.');
    this.name = 'LockedTransactionError';
  }
}

export function defaultTxDeps(): BuildTxDeps {
  return { newId: () => crypto.randomUUID(), now: new Date().toISOString() };
}

export async function loadDraftContext(db: FinanzasDB): Promise<DraftContext> {
  const [accounts, categories] = await Promise.all([db.accounts.toArray(), db.categories.toArray()]);
  return { accounts, categories };
}

export interface SaveOptions {
  /** id de un movimiento existente que se reemplaza (edición) */
  editingId?: string;
  /** agrega el 4x1000 como costo financiero en la cuenta de origen */
  withGmf?: boolean;
  /** en pagos a Addi: descuenta una cuota de las restantes */
  countsAsInstallment?: boolean;
}

/** Todas las partes de un movimiento: las dos patas de una transferencia y, en pagos de crédito, capital + intereses. */
async function legsOf(db: FinanzasDB, tx: Transaction): Promise<Transaction[]> {
  const found = new Map<string, Transaction>([[tx.id, tx]]);
  if (tx.paymentGroupId) {
    for (const t of await db.transactions.where('paymentGroupId').equals(tx.paymentGroupId).toArray()) found.set(t.id, t);
  }
  for (const t of [...found.values()]) {
    if (t.transferPairId) {
      for (const leg of await db.transactions.where('transferPairId').equals(t.transferPairId).toArray()) found.set(leg.id, leg);
    }
  }
  return [...found.values()];
}

function assertEditable(legs: Transaction[]): void {
  if (legs.some((t) => t.cleared === 'reconciled' || t.kind === 'opening' || t.kind === 'adjustment')) {
    throw new LockedTransactionError();
  }
}

/** Guarda (o reemplaza) un movimiento en una sola transacción atómica. Devuelve los movimientos creados. */
export async function saveDraft(
  db: FinanzasDB,
  draft: TransactionDraft,
  options: SaveOptions = {},
  deps: BuildTxDeps = defaultTxDeps(),
): Promise<Transaction[]> {
  return db.transaction('rw', db.transactions, db.accounts, db.categories, async () => {
    const ctx = await loadDraftContext(db);
    const created = buildTransactions(draft, ctx, deps);

    if (options.editingId) {
      const existing = await db.transactions.get(options.editingId);
      if (!existing) throw new Error('El movimiento ya no existe');
      const legs = await legsOf(db, existing);
      assertEditable(legs);
      if (existing.paymentGroupId) throw new Error('Los pagos de crédito no se editan: elimínalo y regístralo de nuevo.');
      await db.transactions.bulkDelete(legs.map((l) => l.id));
      // se conserva la fecha de creación original
      for (const tx of created) tx.createdAt = existing.createdAt;
    }

    const sourceId = draft.kind === 'transfer' ? draft.fromAccountId : draft.accountId;
    const source = ctx.accounts.find((a) => a.id === sourceId);
    if (options.withGmf && draft.kind !== 'income' && source && !isLiability(source)) {
      const gmfCategory = ctx.categories.find((c) => c.costType === 'gmf');
      if (gmfCategory) {
        created.push(...buildTransactions(
          { kind: 'expense', accountId: source.id, categoryId: gmfCategory.id, amount: gmfFor(draft.amount), date: draft.date, memo: '4x1000' },
          ctx, deps,
        ));
      }
    }

    if (options.countsAsInstallment && draft.kind === 'transfer') {
      const target = ctx.accounts.find((a) => a.id === draft.toAccountId);
      if (target?.type === 'installment' && target.installmentsRemaining) {
        await db.accounts.update(target.id, {
          installmentsRemaining: Math.max(0, target.installmentsRemaining - 1),
          updatedAt: deps.now,
        });
      }
    }

    await db.transactions.bulkAdd(created);
    return created;
  });
}

export async function deleteTransaction(db: FinanzasDB, id: string): Promise<void> {
  await db.transaction('rw', db.transactions, async () => {
    const tx = await db.transactions.get(id);
    if (!tx) return;
    const legs = await legsOf(db, tx);
    assertEditable(legs);
    await db.transactions.bulkDelete(legs.map((l) => l.id));
  });
}

export interface TransactionFilter {
  month?: MonthKey;
  accountId?: string;
  categoryId?: string;
  kinds?: TransactionKind[];
}

export interface TransactionRow {
  tx: Transaction;
  /** en transferencias: la otra cuenta */
  counterpartAccountId?: string;
}

/**
 * Lista de movimientos, más recientes primero.
 * Las transferencias aparecen una sola vez (la pata de salida), salvo que se filtre por cuenta.
 */
export async function listTransactions(db: FinanzasDB, filter: TransactionFilter = {}): Promise<TransactionRow[]> {
  const all = await db.transactions.toArray();
  const pairs = new Map<string, Transaction[]>();
  for (const t of all) if (t.transferPairId) pairs.set(t.transferPairId, [...(pairs.get(t.transferPairId) ?? []), t]);

  const rows: TransactionRow[] = [];
  for (const tx of all) {
    if (filter.month && monthOf(tx.date) !== filter.month) continue;
    if (filter.categoryId && tx.categoryId !== filter.categoryId) continue;
    if (filter.kinds && !filter.kinds.includes(tx.kind)) continue;
    const other = tx.transferPairId ? pairs.get(tx.transferPairId)?.find((t) => t.id !== tx.id) : undefined;
    if (filter.accountId) {
      if (tx.accountId !== filter.accountId) continue;
    } else if (tx.transferPairId && tx.amount > 0) {
      continue;
    }
    rows.push({ tx, ...(other ? { counterpartAccountId: other.accountId } : {}) });
  }
  rows.sort((a, b) => b.tx.date.localeCompare(a.tx.date) || b.tx.createdAt.localeCompare(a.tx.createdAt));
  return rows;
}

/** Categorías más usadas en gastos (para mostrarlas primero en el registro rápido). */
export async function categoryUsage(db: FinanzasDB, since: ISODate): Promise<Map<string, number>> {
  const usage = new Map<string, number>();
  await db.transactions.where('date').aboveOrEqual(since).each((t) => {
    if (t.categoryId && (t.kind === 'expense' || t.kind === 'financial_cost')) {
      usage.set(t.categoryId, (usage.get(t.categoryId) ?? 0) + 1);
    }
  });
  return usage;
}

/**
 * Concilia una cuenta contra el saldo del banco a una fecha.
 * Si hay diferencia crea un ajuste (que entra o sale de Por Asignar) y bloquea los movimientos conciliados.
 * Para tarjetas y créditos `bankBalance` es la deuda en negativo.
 */
export async function reconcileAccount(
  db: FinanzasDB,
  accountId: string,
  date: ISODate,
  bankBalance: number,
  deps: BuildTxDeps = defaultTxDeps(),
): Promise<ReconcilePlan> {
  return db.transaction('rw', db.transactions, db.reconciliations, async () => {
    const txs = await db.transactions.where('accountId').equals(accountId).filter((t) => t.date <= date).toArray();
    const appBalance = txs.reduce((s, t) => s + t.amount, 0);
    const plan = planReconciliation(appBalance, bankBalance);
    let adjustmentTxId: string | undefined;
    if (plan.difference !== 0) {
      const adjustment = buildAdjustment(accountId, date, plan.difference, deps);
      adjustmentTxId = adjustment.id;
      await db.transactions.add(adjustment);
    }
    await db.transactions.bulkUpdate(txs.map((t) => ({ key: t.id, changes: { cleared: 'reconciled' as const } })));
    await db.reconciliations.add({
      id: deps.newId(), accountId, date, bankBalance, appBalance, ...(adjustmentTxId ? { adjustmentTxId } : {}),
    });
    return plan;
  });
}
