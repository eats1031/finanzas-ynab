import type { COP } from './money';
import type { ISODate, MonthKey } from './dates';

export type Institution = 'nu' | 'nequi' | 'davivienda' | 'addi' | 'otro';
/**
 * deposit = cuenta de ahorros/billetera · pocket = Cajita Nu o bolsillo Nequi
 * credit_card = tarjeta · installment = crédito por cuotas del diagnóstico (Addi)
 * loan = crédito o préstamo con entidad o persona (capital vs. intereses)
 */
export type AccountType = 'deposit' | 'pocket' | 'credit_card' | 'installment' | 'loan';
export type LenderType = 'entity' | 'person';

export interface Account {
  id: string;
  name: string;
  institution: Institution;
  type: AccountType;
  parentAccountId?: string;
  onBudget: boolean;
  rateEA?: number;
  creditLimit?: COP;
  statementDay?: number;
  dueDay?: number;
  installmentsRemaining?: number;
  installmentAmount?: COP;
  /** créditos: entidad o persona que prestó */
  lender?: string;
  lenderType?: LenderType;
  /** créditos: tasa mensual pactada como decimal (2,16 % = 0.0216) */
  monthlyRate?: number;
  /** créditos: monto original (capital) */
  principal?: COP;
  /** créditos: capital que ya estaba pagado antes de registrarlo en la app */
  capitalPaidBefore?: COP;
  closed: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type CategoryKind = 'regular' | 'credit_payment';
export type SystemGroup = 'credit_payments' | 'financial_costs';

export interface CategoryGroup {
  id: string;
  name: string;
  sortOrder: number;
  system?: SystemGroup;
}

export type FinancialCostType = 'interest' | 'handling_fee' | 'insurance' | 'gmf' | 'other';

export interface Category {
  id: string;
  groupId: string;
  name: string;
  kind: CategoryKind;
  /** Para reservas de pago: la tarjeta o crédito que cubren */
  linkedAccountId?: string;
  /** Para categorías de costos financieros */
  costType?: FinancialCostType;
  goalType?: 'target_balance' | 'monthly';
  goalAmount?: COP;
  goalDate?: ISODate;
  hidden: boolean;
  sortOrder: number;
}

export interface MonthBudget {
  month: MonthKey;
  categoryId: string;
  assigned: COP;
}

export type TransactionKind =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'financial_cost'
  | 'opening'
  | 'adjustment';

export type ClearedStatus = 'pending' | 'cleared' | 'reconciled';

export interface Transaction {
  id: string;
  accountId: string;
  date: ISODate;
  /** con signo: salida negativa, entrada positiva */
  amount: COP;
  kind: TransactionKind;
  categoryId?: string;
  transferPairId?: string;
  incomeType?: 'salary' | 'extra' | 'yield';
  costType?: FinancialCostType;
  payee?: string;
  memo?: string;
  /** une las partes de un mismo pago (ej. capital + intereses de un crédito) */
  paymentGroupId?: string;
  /** en intereses de créditos: el crédito al que corresponden */
  relatedAccountId?: string;
  cleared: ClearedStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Reconciliation {
  id: string;
  accountId: string;
  date: ISODate;
  bankBalance: COP;
  appBalance: COP;
  adjustmentTxId?: string;
}

export interface Statement {
  id: string;
  accountId: string;
  cutoffDate: ISODate;
  dueDate: ISODate;
  totalPayment: COP;
  minimumPayment: COP;
}

/** Categoría especial de ingresos: "Por Asignar" */
export const READY_TO_ASSIGN = 'ready-to-assign';
