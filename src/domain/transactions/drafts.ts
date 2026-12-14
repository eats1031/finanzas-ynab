import { isValidISODate, type ISODate } from '../dates';
import { isCOP, roundComputed, type COP } from '../money';
import { isLiability } from '../accounts/balances';
import { READY_TO_ASSIGN, type Account, type Category, type Transaction } from '../types';
import type { Issue } from '../onboarding/initialState';

/** Lo que la persona registra. Los montos se escriben siempre positivos. */
export type TransactionDraft =
  | { kind: 'expense'; accountId: string; categoryId: string; amount: COP; date: ISODate; payee?: string; memo?: string }
  | {
      kind: 'income'; accountId: string; categoryId: string; amount: COP; date: ISODate;
      incomeType: 'salary' | 'extra' | 'yield'; payee?: string; memo?: string;
    }
  | { kind: 'transfer'; fromAccountId: string; toAccountId: string; amount: COP; date: ISODate; memo?: string };

export interface DraftContext {
  accounts: readonly Account[];
  categories: readonly Category[];
}

export const GMF_RATE = 0.004;

/** 4x1000: 0,4 % del monto, redondeado al peso. */
export function gmfFor(amount: COP): COP {
  return roundComputed(Math.abs(amount) * GMF_RATE);
}

function findAccount(ctx: DraftContext, id: string): Account | undefined {
  return ctx.accounts.find((a) => a.id === id && !a.closed);
}

export function validateDraft(draft: TransactionDraft, ctx: DraftContext): Issue[] {
  const issues: Issue[] = [];
  if (!isCOP(draft.amount) || draft.amount <= 0) issues.push({ path: 'amount', message: 'Escribe un monto mayor a $ 0' });
  if (!isValidISODate(draft.date)) issues.push({ path: 'date', message: 'Fecha inválida' });

  if (draft.kind === 'transfer') {
    const from = findAccount(ctx, draft.fromAccountId);
    const to = findAccount(ctx, draft.toAccountId);
    if (!from) issues.push({ path: 'fromAccountId', message: 'Elige la cuenta de origen' });
    if (!to) issues.push({ path: 'toAccountId', message: 'Elige la cuenta de destino' });
    if (from && to) {
      if (from.id === to.id) issues.push({ path: 'toAccountId', message: 'El origen y el destino deben ser diferentes' });
      else if (isLiability(from)) {
        issues.push({ path: 'fromAccountId', message: 'Los avances desde tarjetas o créditos todavía no están soportados' });
      }
    }
    return issues;
  }

  const account = findAccount(ctx, draft.accountId);
  if (!account) issues.push({ path: 'accountId', message: 'Elige el medio de pago' });

  if (draft.kind === 'income') {
    if (account && isLiability(account)) {
      issues.push({ path: 'accountId', message: 'Los ingresos deben entrar a una cuenta de ahorro o billetera' });
    }
    if (draft.categoryId !== READY_TO_ASSIGN) {
      const category = ctx.categories.find((c) => c.id === draft.categoryId);
      if (!category || category.kind !== 'regular') {
        issues.push({ path: 'categoryId', message: 'Elige Por Asignar o una categoría' });
      }
    }
    return issues;
  }

  const category = ctx.categories.find((c) => c.id === draft.categoryId);
  if (!category || category.kind !== 'regular') issues.push({ path: 'categoryId', message: 'Elige una categoría' });
  return issues;
}

export class DraftValidationError extends Error {
  constructor(public readonly issues: Issue[]) {
    super(issues.map((i) => i.message).join('\n'));
    this.name = 'DraftValidationError';
  }
}

export interface BuildTxDeps {
  newId: () => string;
  now: string;
}

const optional = (key: 'payee' | 'memo', value: string | undefined) =>
  value && value.trim() !== '' ? { [key]: value.trim() } : {};

/** Convierte un borrador en uno o dos movimientos (las transferencias tienen dos patas). */
export function buildTransactions(draft: TransactionDraft, ctx: DraftContext, deps: BuildTxDeps): Transaction[] {
  const issues = validateDraft(draft, ctx);
  if (issues.length > 0) throw new DraftValidationError(issues);
  const base = { date: draft.date, cleared: 'cleared' as const, createdAt: deps.now, updatedAt: deps.now };

  if (draft.kind === 'transfer') {
    const pair = deps.newId();
    return [
      { ...base, id: deps.newId(), accountId: draft.fromAccountId, amount: -draft.amount, kind: 'transfer', transferPairId: pair, ...optional('memo', draft.memo) },
      { ...base, id: deps.newId(), accountId: draft.toAccountId, amount: draft.amount, kind: 'transfer', transferPairId: pair, ...optional('memo', draft.memo) },
    ];
  }
  if (draft.kind === 'income') {
    return [{
      ...base, id: deps.newId(), accountId: draft.accountId, amount: draft.amount, kind: 'income',
      categoryId: draft.categoryId, incomeType: draft.incomeType,
      ...optional('payee', draft.payee), ...optional('memo', draft.memo),
    }];
  }
  const category = ctx.categories.find((c) => c.id === draft.categoryId)!;
  return [{
    ...base, id: deps.newId(), accountId: draft.accountId, amount: -draft.amount,
    kind: category.costType ? 'financial_cost' : 'expense',
    categoryId: draft.categoryId,
    ...(category.costType ? { costType: category.costType } : {}),
    ...optional('payee', draft.payee), ...optional('memo', draft.memo),
  }];
}

/** Reconstruye el borrador de un movimiento existente (para editarlo). */
export function draftFromTransaction(tx: Transaction, all: readonly Transaction[]): TransactionDraft | null {
  if (tx.kind === 'transfer' && tx.transferPairId) {
    const other = all.find((t) => t.transferPairId === tx.transferPairId && t.id !== tx.id);
    if (!other) return null;
    const [from, to] = tx.amount < 0 ? [tx, other] : [other, tx];
    return { kind: 'transfer', fromAccountId: from.accountId, toAccountId: to.accountId, amount: Math.abs(tx.amount), date: tx.date, memo: tx.memo };
  }
  if (tx.kind === 'income' && tx.categoryId) {
    return {
      kind: 'income', accountId: tx.accountId, categoryId: tx.categoryId, amount: tx.amount, date: tx.date,
      incomeType: tx.incomeType ?? 'extra', payee: tx.payee, memo: tx.memo,
    };
  }
  if ((tx.kind === 'expense' || tx.kind === 'financial_cost') && tx.categoryId) {
    return { kind: 'expense', accountId: tx.accountId, categoryId: tx.categoryId, amount: -tx.amount, date: tx.date, payee: tx.payee, memo: tx.memo };
  }
  return null;
}

export interface ReconcilePlan {
  appBalance: COP;
  bankBalance: COP;
  difference: COP;
}

/** Compara el saldo de la app con el del banco. Para tarjetas, `bankBalance` es negativo (deuda). */
export function planReconciliation(appBalance: COP, bankBalance: COP): ReconcilePlan {
  return { appBalance, bankBalance, difference: bankBalance - appBalance };
}

export function buildAdjustment(accountId: string, date: ISODate, difference: COP, deps: BuildTxDeps): Transaction {
  return {
    id: deps.newId(), accountId, date, amount: difference, kind: 'adjustment', categoryId: READY_TO_ASSIGN,
    payee: 'Ajuste de conciliación', cleared: 'reconciled', createdAt: deps.now, updatedAt: deps.now,
  };
}
