import { isValidDayOfMonth, isValidISODate, type ISODate } from '../domain/dates';
import { isValidRate } from '../domain/interest/effectiveAnnual';
import { isCOP, type COP } from '../domain/money';
import type { Account, Statement } from '../domain/types';
import type { FinanzasDB } from '../data/db';

export class AccountSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountSettingsError';
  }
}

export type AccountSettingsPatch = Partial<Pick<Account,
  'name' | 'rateEA' | 'creditLimit' | 'statementDay' | 'dueDay' | 'installmentsRemaining' | 'installmentAmount'>>;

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
  if (patch.installmentsRemaining !== undefined && (!Number.isInteger(patch.installmentsRemaining) || patch.installmentsRemaining < 0)) {
    throw new AccountSettingsError('Cuotas restantes inválidas');
  }
  await db.transaction('rw', db.accounts, async () => {
    const account = await db.accounts.get(id);
    if (!account) throw new AccountSettingsError('La cuenta no existe');
    const next: Account = { ...account, updatedAt: now };
    for (const [key, value] of Object.entries(patch) as Array<[keyof AccountSettingsPatch, unknown]>) {
      if (value === undefined) delete next[key];
      else (next as unknown as Record<string, unknown>)[key] = key === 'name' ? String(value).trim() : value;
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
