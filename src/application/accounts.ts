import { isValidDayOfMonth, isValidISODate, type ISODate } from '../domain/dates';
import { isValidRate } from '../domain/interest/effectiveAnnual';
import { isCOP, type COP } from '../domain/money';
import { isLiability } from '../domain/accounts/balances';
import { buildNewAccount, MAX_MONTHLY_RATE, type NewAccountInput } from '../domain/accounts/newAccount';
import { splitLoanPayment, LoanPaymentError, type PaymentSplit } from '../domain/loans/loans';
import { planYieldUpdate, type YieldUpdatePlan } from '../domain/yield/dailyYield';
import { READY_TO_ASSIGN, type Account, type Statement, type Transaction } from '../domain/types';
import type { FinanzasDB } from '../data/db';

export class AccountSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountSettingsError';
  }
}

export type AccountSettingsPatch = Partial<Pick<Account,
  'name' | 'rateEA' | 'creditLimit' | 'statementDay' | 'dueDay' | 'installmentsRemaining' | 'installmentAmount'
  | 'lender' | 'monthlyRate' | 'principal'>>;

/** Ajusta datos de una cuenta (nombre, tasa, cupo, fechas, cuotas). `undefined` borra el dato opcional. */
export async function updateAccountSettings(db: FinanzasDB, id: string, patch: AccountSettingsPatch, now = new Date().toISOString()): Promise<void> {
  if (patch.name !== undefined && patch.name.trim() === '') throw new AccountSettingsError('El nombre no puede quedar vacío');
  if (patch.rateEA !== undefined && !isValidRate(patch.rateEA)) throw new AccountSettingsError('La tasa debe estar entre 0 % y 100 %');
  for (const key of ['creditLimit', 'installmentAmount'] as const) {
    const v = patch[key];
    if (v !== undefined && (!isCOP(v) || v < 0)) throw new AccountSettingsError('Monto inválido');
  }
  for (const key of ['statementDay', 'dueDay'] as const) {
    const v = patch[key];
    if (v !== undefined && !isValidDayOfMonth(v)) throw new AccountSettingsError('Los días deben estar entre 1 y 31');
  }
  if (patch.lender !== undefined && patch.lender.trim() === '') throw new AccountSettingsError('Escribe la entidad o persona');
  if (patch.monthlyRate !== undefined && (!Number.isFinite(patch.monthlyRate) || patch.monthlyRate < 0 || patch.monthlyRate > MAX_MONTHLY_RATE)) {
    throw new AccountSettingsError('La tasa mensual debe estar entre 0 % y 10 %');
  }
  if (patch.principal !== undefined && (!isCOP(patch.principal) || patch.principal <= 0)) throw new AccountSettingsError('Monto del crédito inválido');
  if (patch.installmentsRemaining !== undefined && (!Number.isInteger(patch.installmentsRemaining) || patch.installmentsRemaining < 0)) {
    throw new AccountSettingsError('Cuotas restantes inválidas');
  }
  await db.transaction('rw', db.accounts, db.categories, async () => {
    const account = await db.accounts.get(id);
    if (!account) throw new AccountSettingsError('La cuenta no existe');
    const newName = patch.name?.trim();
    if (newName !== undefined && newName !== account.name) {
      const taken = await db.accounts.filter((a) => a.id !== id && !a.closed && a.name.toLowerCase() === newName.toLowerCase()).count();
      if (taken > 0) throw new AccountSettingsError('Ya tienes otra cuenta con ese nombre');
      // la reserva de pago de tarjetas y créditos sigue el nombre nuevo
      await db.categories.where('linkedAccountId').equals(id)
        .filter((c) => c.name === `Disponible para pagar ${account.name}`)
        .modify({ name: `Disponible para pagar ${newName}` });
    }
    const next: Account = { ...account, updatedAt: now };
    for (const [key, value] of Object.entries(patch) as Array<[keyof AccountSettingsPatch, unknown]>) {
      if (value === undefined) delete next[key];
      else (next as unknown as Record<string, unknown>)[key] = key === 'name' || key === 'lender' ? String(value).trim() : value;
    }
    await db.accounts.put(next);
  });
}

export interface StatementInput {
  cutoffDate: ISODate;
  dueDate: ISODate;
  totalPayment: COP;
  minimumPayment: COP;
}

/** Registra el extracto de una tarjeta (pago total y mínimo los calcula el banco). */
export async function addStatement(db: FinanzasDB, accountId: string, input: StatementInput, newId: () => string = () => crypto.randomUUID()): Promise<Statement> {
  if (!isValidISODate(input.cutoffDate) || !isValidISODate(input.dueDate)) throw new AccountSettingsError('Fechas inválidas');
  if (input.dueDate < input.cutoffDate) throw new AccountSettingsError('La fecha límite debe ser posterior al corte');
  if (!isCOP(input.totalPayment) || !isCOP(input.minimumPayment) || input.totalPayment < 0 || input.minimumPayment < 0) {
    throw new AccountSettingsError('Montos inválidos');
  }
  if (input.minimumPayment > input.totalPayment) throw new AccountSettingsError('El pago mínimo no puede ser mayor que el total');
  const account = await db.accounts.get(accountId);
  if (!account || account.type !== 'credit_card') throw new AccountSettingsError('Solo las tarjetas tienen extracto');
  const statement: Statement = { id: newId(), accountId, ...input };
  await db.statements.add(statement);
  return statement;
}

const defaultDeps = () => ({ newId: () => crypto.randomUUID() as string, now: new Date().toISOString() });

/** Agrega una cuenta, Cajita, tarjeta o crédito en cualquier momento. */
export async function createAccount(
  db: FinanzasDB, input: NewAccountInput, date: ISODate, deps = defaultDeps(),
): Promise<Account> {
  return db.transaction('rw', db.accounts, db.categories, db.categoryGroups, db.transactions, async () => {
    const [accounts, categories, categoryGroups] = await Promise.all([db.accounts.toArray(), db.categories.toArray(), db.categoryGroups.toArray()]);
    const result = buildNewAccount(input, { accounts, categories, categoryGroups }, date, deps);
    await db.accounts.add(result.account);
    if (result.transactions.length) await db.transactions.bulkAdd(result.transactions);
    if (result.paymentCategory) await db.categories.add(result.paymentCategory);
    return result.account;
  });
}

async function balanceOf(db: FinanzasDB, accountId: string): Promise<number> {
  let total = 0;
  await db.transactions.where('accountId').equals(accountId).each((t) => { total += t.amount; });
  return total;
}

/** Archiva una cuenta: solo con saldo en $ 0 y sin Cajitas activas. Su historial se conserva. */
export async function setAccountArchived(db: FinanzasDB, accountId: string, archived: boolean, now = new Date().toISOString()): Promise<void> {
  await db.transaction('rw', db.accounts, db.transactions, db.categories, async () => {
    const account = await db.accounts.get(accountId);
    if (!account) throw new AccountSettingsError('La cuenta no existe');
    if (archived) {
      if ((await balanceOf(db, accountId)) !== 0) throw new AccountSettingsError('Para archivarla, primero deja su saldo en $ 0 (transfiere o paga lo pendiente).');
      const children = await db.accounts.where('parentAccountId').equals(accountId).filter((a) => !a.closed).count();
      if (children > 0) throw new AccountSettingsError('Primero archiva sus Cajitas o bolsillos.');
    } else if (account.parentAccountId) {
      const parent = await db.accounts.get(account.parentAccountId);
      if (parent?.closed) throw new AccountSettingsError('Primero reactiva la cuenta principal.');
    }
    await db.accounts.update(accountId, { closed: archived, updatedAt: now });
    await db.categories.where('linkedAccountId').equals(accountId).modify({ hidden: archived });
  });
}

export interface LoanPaymentInput {
  loanId: string;
  fromAccountId: string;
  amount: number;
  date: ISODate;
  /** división informada por el banco (opcional) */
  split?: PaymentSplit;
}

export interface LoanPaymentResult extends PaymentSplit {
  /** este pago terminó de cubrir el capital original */
  capitalJustCovered: boolean;
  /** el capital ya estaba cubierto antes de este pago */
  capitalWasCovered: boolean;
  transactions: Transaction[];
}

/**
 * Registra el pago de una cuota: la parte de capital es una transferencia que baja la deuda
 * (y consume la reserva de pago); la parte de intereses es un costo financiero.
 */
export async function recordLoanPayment(db: FinanzasDB, input: LoanPaymentInput, deps = defaultDeps()): Promise<LoanPaymentResult> {
  return db.transaction('rw', db.accounts, db.transactions, db.categories, async () => {
    const [loan, from] = await Promise.all([db.accounts.get(input.loanId), db.accounts.get(input.fromAccountId)]);
    if (!loan || (loan.type !== 'loan' && loan.type !== 'installment')) throw new LoanPaymentError('Elige un crédito');
    if (!from || from.closed || isLiability(from)) throw new LoanPaymentError('Elige la cuenta desde la que pagaste');
    if (!isValidISODate(input.date)) throw new LoanPaymentError('Fecha inválida');
    const debt = Math.max(0, -(await balanceOf(db, loan.id)));
    const split = splitLoanPayment(input.amount, debt, input.split);
    const interestCategory = await db.categories.filter((c) => c.costType === 'interest').first();
    if (split.interest > 0 && !interestCategory) throw new LoanPaymentError('Falta la categoría de Intereses');

    const group = deps.newId();
    const base = { date: input.date, cleared: 'cleared' as const, createdAt: deps.now, updatedAt: deps.now, paymentGroupId: group };
    const txs: Transaction[] = [];
    if (split.capital > 0) {
      const pair = deps.newId();
      txs.push(
        { ...base, id: deps.newId(), accountId: from.id, amount: -split.capital, kind: 'transfer', transferPairId: pair, memo: `Abono a capital ${loan.name}` },
        { ...base, id: deps.newId(), accountId: loan.id, amount: split.capital, kind: 'transfer', transferPairId: pair, memo: `Abono a capital ${loan.name}` },
      );
    }
    if (split.interest > 0) {
      txs.push({
        ...base, id: deps.newId(), accountId: from.id, amount: -split.interest, kind: 'financial_cost', costType: 'interest',
        categoryId: interestCategory!.id, relatedAccountId: loan.id, payee: `Intereses ${loan.name}`,
      });
    }
    await db.transactions.bulkAdd(txs);
    if (loan.type === 'installment' && loan.installmentsRemaining) {
      await db.accounts.update(loan.id, { installmentsRemaining: loan.installmentsRemaining - 1, updatedAt: deps.now });
    }
    return {
      ...split,
      capitalWasCovered: debt === 0,
      capitalJustCovered: debt > 0 && split.capital === debt,
      transactions: txs,
    };
  });
}

export interface YieldUpdateResult extends YieldUpdatePlan {
  transaction?: Transaction;
}

/**
 * "Actualizar saldo de hoy": si el saldo real supera al esperado, registra la diferencia como
 * rendimiento real (ingreso tipo rendimiento) en `categoryId` (Por Asignar por defecto).
 * Si es menor, no registra nada: hay una salida sin registrar o hace falta conciliar.
 */
export async function applyYieldUpdate(
  db: FinanzasDB, accountId: string, realBalance: number, today: ISODate,
  categoryId: string = READY_TO_ASSIGN, deps = defaultDeps(),
): Promise<YieldUpdateResult> {
  if (!isCOP(realBalance) || realBalance < 0) throw new AccountSettingsError('Escribe el saldo que ves en tu banco');
  return db.transaction('rw', db.accounts, db.transactions, db.reconciliations, async () => {
    const account = await db.accounts.get(accountId);
    if (!account || isLiability(account)) throw new AccountSettingsError('Solo para cuentas de ahorro y Cajitas');
    const plan = planYieldUpdate(await db.transactions.where('accountId').equals(accountId).toArray(), today, realBalance);
    if (plan.outcome !== 'yield') return plan;
    const transaction: Transaction = {
      id: deps.newId(), accountId, date: today, amount: plan.difference, kind: 'income', incomeType: 'yield',
      categoryId, payee: `Rendimiento ${account.name}`, cleared: 'cleared', createdAt: deps.now, updatedAt: deps.now,
    };
    await db.transactions.add(transaction);
    await db.reconciliations.add({
      id: deps.newId(), accountId, date: today, bankBalance: realBalance, appBalance: plan.expectedBalance, adjustmentTxId: transaction.id,
    });
    return { ...plan, transaction };
  });
}
