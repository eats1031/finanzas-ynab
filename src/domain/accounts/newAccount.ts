import { isValidDayOfMonth, type ISODate } from '../dates';
import { isValidRate } from '../interest/effectiveAnnual';
import { isCOP, type COP } from '../money';
import type { Issue } from '../onboarding/initialState';
import { READY_TO_ASSIGN, type Account, type Category, type CategoryGroup, type Institution, type LenderType, type Transaction } from '../types';
import { isLiability } from './balances';

export type NewAccountInput =
  | { kind: 'deposit'; name: string; institution: Institution; balance: COP; rateEA: number | null }
  | { kind: 'pocket'; name: string; parentAccountId: string; balance: COP; rateEA: number | null }
  | { kind: 'credit_card'; name: string; institution: Institution; creditLimit: COP; debt: COP; statementDay: number; dueDay: number }
  | {
      kind: 'loan'; name: string; lender: string; lenderType: LenderType; monthlyRate: number;
      principal: COP; pendingBalance: COP; installmentAmount: COP; dueDay: number;
    };

export interface NewAccountContext {
  accounts: readonly Account[];
  categories: readonly Category[];
  categoryGroups: readonly CategoryGroup[];
}

/** Tope de tasa mensual aceptada (10 % mensual ≈ 214 % E.A.) para detectar errores de digitación. */
export const MAX_MONTHLY_RATE = 0.1;

export function validateNewAccount(input: NewAccountInput, ctx: NewAccountContext): Issue[] {
  const issues: Issue[] = [];
  const amount = (path: string, v: unknown, label: string, positive = false) => {
    if (!isCOP(v) || v < 0 || (positive && v === 0)) issues.push({ path, message: `${label}: escribe un monto ${positive ? 'mayor a $ 0' : 'válido'}` });
  };
  const name = input.kind === 'loan' && input.name.trim() === '' ? input.lender : input.name;
  if (name.trim() === '') issues.push({ path: 'name', message: 'Ponle un nombre' });
  else if (ctx.accounts.some((a) => !a.closed && a.name.toLowerCase() === name.trim().toLowerCase())) {
    issues.push({ path: 'name', message: 'Ya tienes una cuenta con ese nombre' });
  }

  switch (input.kind) {
    case 'deposit':
    case 'pocket':
      amount('balance', input.balance, 'Saldo');
      if (input.rateEA !== null && !isValidRate(input.rateEA)) issues.push({ path: 'rateEA', message: 'La tasa debe estar entre 0 % y 100 %' });
      if (input.kind === 'pocket') {
        const parent = ctx.accounts.find((a) => a.id === input.parentAccountId && !a.closed);
        if (!parent || parent.type !== 'deposit') issues.push({ path: 'parentAccountId', message: 'Elige la cuenta a la que pertenece' });
      }
      break;
    case 'credit_card':
      amount('creditLimit', input.creditLimit, 'Cupo', true);
      amount('debt', input.debt, 'Deuda');
      if (!isValidDayOfMonth(input.statementDay)) issues.push({ path: 'statementDay', message: 'El día de corte debe estar entre 1 y 31' });
      if (!isValidDayOfMonth(input.dueDay)) issues.push({ path: 'dueDay', message: 'El día de pago debe estar entre 1 y 31' });
      break;
    case 'loan':
      if (input.lender.trim() === '') issues.push({ path: 'lender', message: 'Escribe la entidad o persona que te prestó' });
      if (!Number.isFinite(input.monthlyRate) || input.monthlyRate < 0 || input.monthlyRate > MAX_MONTHLY_RATE) {
        issues.push({ path: 'monthlyRate', message: 'La tasa mensual debe estar entre 0 % y 10 %' });
      }
      amount('principal', input.principal, 'Monto del crédito', true);
      amount('pendingBalance', input.pendingBalance, 'Saldo pendiente');
      if (isCOP(input.principal) && isCOP(input.pendingBalance) && input.pendingBalance > input.principal) {
        issues.push({ path: 'pendingBalance', message: 'El saldo pendiente no puede ser mayor que el monto del crédito' });
      }
      amount('installmentAmount', input.installmentAmount, 'Cuota', true);
      if (!isValidDayOfMonth(input.dueDay)) issues.push({ path: 'dueDay', message: 'El día de pago debe estar entre 1 y 31' });
      break;
  }
  return issues;
}

export class NewAccountError extends Error {
  constructor(public readonly issues: Issue[]) {
    super(issues.map((i) => i.message).join('\n'));
    this.name = 'NewAccountError';
  }
}

export interface NewAccountResult {
  account: Account;
  transactions: Transaction[];
  /** reserva de pago, para tarjetas y créditos */
  paymentCategory?: Category;
}

/**
 * Crea un producto nuevo:
 * - cuentas y Cajitas: el saldo inicial entra a Por Asignar;
 * - tarjetas y créditos: la deuda entra como saldo inicial negativo y se crea su reserva de pago.
 */
export function buildNewAccount(
  input: NewAccountInput, ctx: NewAccountContext, date: ISODate, deps: { newId: () => string; now: string },
): NewAccountResult {
  const issues = validateNewAccount(input, ctx);
  if (issues.length > 0) throw new NewAccountError(issues);
  const { newId, now } = deps;
  const sortOrder = Math.max(-1, ...ctx.accounts.map((a) => a.sortOrder)) + 1;
  const base = { id: newId(), onBudget: true, closed: false, sortOrder, createdAt: now, updatedAt: now };
  let account: Account;
  let openingAmount: COP;

  switch (input.kind) {
    case 'deposit':
      account = { ...base, name: input.name.trim(), institution: input.institution, type: 'deposit', ...(input.rateEA !== null ? { rateEA: input.rateEA } : {}) };
      openingAmount = input.balance;
      break;
    case 'pocket': {
      const parent = ctx.accounts.find((a) => a.id === input.parentAccountId)!;
      account = {
        ...base, name: input.name.trim(), institution: parent.institution, type: 'pocket', parentAccountId: parent.id,
        ...(input.rateEA !== null ? { rateEA: input.rateEA } : parent.rateEA !== undefined ? { rateEA: parent.rateEA } : {}),
      };
      openingAmount = input.balance;
      break;
    }
    case 'credit_card':
      account = {
        ...base, name: input.name.trim(), institution: input.institution, type: 'credit_card',
        creditLimit: input.creditLimit, statementDay: input.statementDay, dueDay: input.dueDay,
      };
      openingAmount = -input.debt;
      break;
    case 'loan':
      account = {
        ...base, name: (input.name.trim() || `Crédito ${input.lender.trim()}`), institution: 'otro', type: 'loan',
        lender: input.lender.trim(), lenderType: input.lenderType, monthlyRate: input.monthlyRate,
        principal: input.principal, capitalPaidBefore: input.principal - input.pendingBalance,
        installmentAmount: input.installmentAmount, dueDay: input.dueDay,
      };
      openingAmount = -input.pendingBalance;
      break;
  }

  const liability = isLiability(account);
  const transactions: Transaction[] = openingAmount === 0 ? [] : [{
    id: newId(), accountId: account.id, date, amount: openingAmount, kind: 'opening',
    ...(liability ? {} : { categoryId: READY_TO_ASSIGN }),
    payee: 'Saldo inicial', cleared: 'reconciled', createdAt: now, updatedAt: now,
  }];

  let paymentCategory: Category | undefined;
  if (liability) {
    const group = ctx.categoryGroups.find((g) => g.system === 'credit_payments');
    if (!group) throw new NewAccountError([{ path: 'kind', message: 'Falta el grupo de pagos de tarjetas y créditos' }]);
    paymentCategory = {
      id: newId(), groupId: group.id, name: `Disponible para pagar ${account.name}`, kind: 'credit_payment',
      linkedAccountId: account.id, hidden: false,
      sortOrder: ctx.categories.filter((c) => c.groupId === group.id).length,
    };
  }
  return { account, transactions, ...(paymentCategory ? { paymentCategory } : {}) };
}
