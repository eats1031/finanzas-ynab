import { isCOP, sumCOP, type COP } from '../money';
import { isValidDayOfMonth, isValidISODate, monthOf, type ISODate } from '../dates';
import { isValidRate } from '../interest/effectiveAnnual';
import {
  READY_TO_ASSIGN,
  type Account,
  type Category,
  type CategoryGroup,
  type MonthBudget,
  type Transaction,
} from '../types';
import {
  CREDIT_PAYMENTS_GROUP_NAME,
  DEFAULT_CATEGORY_GROUPS,
  FINANCIAL_COSTS_GROUP_NAME,
  FINANCIAL_COST_CATEGORIES,
} from './defaults';

export interface PocketAnswer {
  name: string;
  balance: COP;
  /** null = usa la tasa de la cuenta principal */
  rateEA: number | null;
}

export interface CreditCardAnswer {
  creditLimit: COP;
  debt: COP;
  statementDay: number;
  dueDay: number;
}

export interface InstallmentAnswer {
  debt: COP;
  installmentsRemaining: number;
  installmentAmount: COP;
  /** día del mes en que se paga la cuota (opcional, para alertas) */
  dueDay?: number;
}

export type DebtProduct = 'tcNu' | 'tcDavivienda' | 'addi';
export const DEBT_PRODUCTS: readonly DebtProduct[] = ['tcNu', 'tcDavivienda', 'addi'];
export const DEBT_PRODUCT_NAMES: Record<DebtProduct, string> = {
  tcNu: 'TC Nu',
  tcDavivienda: 'TC Davivienda',
  addi: 'Addi',
};

export interface OnboardingAnswers {
  date: ISODate;
  nu: { balance: COP; rateEA: number | null; cajitas: PocketAnswer[] };
  nequi: { balance: COP; pockets: PocketAnswer[] };
  davivienda: { balance: COP; rateEA: number | null };
  tcNu: CreditCardAnswer | null;
  tcDavivienda: CreditCardAnswer | null;
  addi: InstallmentAnswer | null;
  /** Efectivo reservado hoy para cubrir la deuda de cada producto */
  reservations: Record<DebtProduct, COP>;
}

export function emptyAnswers(date: ISODate): OnboardingAnswers {
  return {
    date,
    nu: { balance: 0, rateEA: null, cajitas: [] },
    nequi: { balance: 0, pockets: [] },
    davivienda: { balance: 0, rateEA: null },
    tcNu: null,
    tcDavivienda: null,
    addi: null,
    reservations: { tcNu: 0, tcDavivienda: 0, addi: 0 },
  };
}

export interface StartSummary {
  totalCash: COP;
  debts: Record<DebtProduct, COP>;
  totalDebt: COP;
  reserved: COP;
  /** Lo que queda libre para presupuestar categorías */
  readyToAssign: COP;
  /** Deuda que todavía no tiene dinero reservado */
  uncoveredDebt: COP;
}

export function debtOfProduct(answers: OnboardingAnswers, product: DebtProduct): COP {
  return answers[product]?.debt ?? 0;
}

export function summarize(answers: OnboardingAnswers): StartSummary {
  const totalCash = sumCOP([
    answers.nu.balance,
    ...answers.nu.cajitas.map((c) => c.balance),
    answers.nequi.balance,
    ...answers.nequi.pockets.map((p) => p.balance),
    answers.davivienda.balance,
  ]);
  const debts = {
    tcNu: debtOfProduct(answers, 'tcNu'),
    tcDavivienda: debtOfProduct(answers, 'tcDavivienda'),
    addi: debtOfProduct(answers, 'addi'),
  };
  const totalDebt = sumCOP(Object.values(debts));
  const reserved = sumCOP(DEBT_PRODUCTS.map((p) => answers.reservations[p]));
  return {
    totalCash,
    debts,
    totalDebt,
    reserved,
    readyToAssign: totalCash - reserved,
    uncoveredDebt: Math.max(0, totalDebt - reserved),
  };
}

export interface Issue {
  path: string;
  message: string;
}

export interface ValidationResult {
  errors: Issue[];
  warnings: Issue[];
}

function checkAmount(errors: Issue[], path: string, value: unknown, label: string): void {
  if (!isCOP(value)) errors.push({ path, message: `${label}: escribe un monto válido en pesos` });
  else if (value < 0) errors.push({ path, message: `${label} no puede ser negativo` });
}

function checkRate(errors: Issue[], path: string, value: number | null, label: string): void {
  if (value !== null && !isValidRate(value)) {
    errors.push({ path, message: `${label}: la tasa debe estar entre 0 % y 100 %` });
  }
}

function checkPockets(errors: Issue[], path: string, pockets: PocketAnswer[], label: string): void {
  const seen = new Set<string>();
  pockets.forEach((pocket, i) => {
    const name = pocket.name.trim();
    if (name === '') errors.push({ path: `${path}.${i}.name`, message: `${label} ${i + 1}: ponle un nombre` });
    else if (seen.has(name.toLowerCase())) {
      errors.push({ path: `${path}.${i}.name`, message: `${label} "${name}" está repetido` });
    }
    seen.add(name.toLowerCase());
    checkAmount(errors, `${path}.${i}.balance`, pocket.balance, `Saldo de ${name || `${label} ${i + 1}`}`);
    checkRate(errors, `${path}.${i}.rateEA`, pocket.rateEA, name || label);
  });
}

function checkCard(result: ValidationResult, key: 'tcNu' | 'tcDavivienda', card: CreditCardAnswer): void {
  const label = DEBT_PRODUCT_NAMES[key];
  checkAmount(result.errors, `${key}.creditLimit`, card.creditLimit, `Cupo de ${label}`);
  checkAmount(result.errors, `${key}.debt`, card.debt, `Deuda de ${label}`);
  if (!isValidDayOfMonth(card.statementDay)) {
    result.errors.push({ path: `${key}.statementDay`, message: `${label}: el día de corte debe estar entre 1 y 31` });
  }
  if (!isValidDayOfMonth(card.dueDay)) {
    result.errors.push({ path: `${key}.dueDay`, message: `${label}: el día de pago debe estar entre 1 y 31` });
  }
  if (isCOP(card.debt) && isCOP(card.creditLimit) && card.debt > card.creditLimit) {
    result.warnings.push({ path: `${key}.debt`, message: `${label}: la deuda supera el cupo (sobrecupo)` });
  }
  if (card.statementDay === card.dueDay) {
    result.warnings.push({ path: `${key}.dueDay`, message: `${label}: el corte y el pago caen el mismo día, revísalo` });
  }
}

export function validateAnswers(answers: OnboardingAnswers): ValidationResult {
  const result: ValidationResult = { errors: [], warnings: [] };
  const { errors, warnings } = result;

  if (!isValidISODate(answers.date)) errors.push({ path: 'date', message: 'Fecha de inicio inválida' });

  checkAmount(errors, 'nu.balance', answers.nu.balance, 'Saldo de Cuenta Nu');
  checkRate(errors, 'nu.rateEA', answers.nu.rateEA, 'Cuenta Nu');
  checkPockets(errors, 'nu.cajitas', answers.nu.cajitas, 'Cajita');
  checkAmount(errors, 'nequi.balance', answers.nequi.balance, 'Saldo de Nequi');
  checkPockets(errors, 'nequi.pockets', answers.nequi.pockets, 'Bolsillo');
  checkAmount(errors, 'davivienda.balance', answers.davivienda.balance, 'Saldo de Davivienda');
  checkRate(errors, 'davivienda.rateEA', answers.davivienda.rateEA, 'Davivienda');

  if (answers.tcNu) checkCard(result, 'tcNu', answers.tcNu);
  if (answers.tcDavivienda) checkCard(result, 'tcDavivienda', answers.tcDavivienda);

  if (answers.addi) {
    const addi = answers.addi;
    checkAmount(errors, 'addi.debt', addi.debt, 'Deuda de Addi');
    checkAmount(errors, 'addi.installmentAmount', addi.installmentAmount, 'Valor de cuota de Addi');
    if (addi.dueDay !== undefined && addi.dueDay !== 0 && !isValidDayOfMonth(addi.dueDay)) {
      errors.push({ path: 'addi.dueDay', message: 'Addi: el día de pago debe estar entre 1 y 31' });
    }
    if (isCOP(addi.debt) && addi.debt > 0) {
      if (!Number.isInteger(addi.installmentsRemaining) || addi.installmentsRemaining < 1) {
        errors.push({ path: 'addi.installmentsRemaining', message: 'Addi: las cuotas restantes deben ser 1 o más' });
      }
      if (isCOP(addi.installmentAmount) && addi.installmentAmount <= 0) {
        errors.push({ path: 'addi.installmentAmount', message: 'Addi: el valor de la cuota debe ser mayor a 0' });
      }
      if (
        Number.isInteger(addi.installmentsRemaining) &&
        isCOP(addi.installmentAmount) &&
        addi.installmentsRemaining * addi.installmentAmount < addi.debt
      ) {
        warnings.push({
          path: 'addi.installmentAmount',
          message: 'Addi: las cuotas restantes no alcanzan a cubrir la deuda total, revisa los valores',
        });
      }
    }
  }

  for (const product of DEBT_PRODUCTS) {
    const reserved = answers.reservations[product];
    const label = DEBT_PRODUCT_NAMES[product];
    checkAmount(errors, `reservations.${product}`, reserved, `Reserva para ${label}`);
    if (isCOP(reserved) && reserved > 0) {
      if (!answers[product]) {
        errors.push({ path: `reservations.${product}`, message: `No registraste ${label}, no puedes reservar para ella` });
      } else if (reserved > debtOfProduct(answers, product)) {
        errors.push({ path: `reservations.${product}`, message: `No puedes reservar más que la deuda de ${label}` });
      }
    }
  }

  if (errors.length === 0) {
    const summary = summarize(answers);
    if (summary.reserved > summary.totalCash) {
      errors.push({ path: 'reservations', message: 'Estás reservando más dinero del que tienes en efectivo' });
    }
  }
  return result;
}

export interface InitialState {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  categories: Category[];
  transactions: Transaction[];
  monthBudgets: MonthBudget[];
}

export interface BuildDeps {
  newId: () => string;
  /** marca de tiempo ISO para createdAt/updatedAt */
  now: string;
}

export class OnboardingValidationError extends Error {
  constructor(public readonly issues: Issue[]) {
    super(issues.map((i) => i.message).join('\n'));
    this.name = 'OnboardingValidationError';
  }
}

/**
 * Convierte las respuestas del diagnóstico en el estado inicial de la app:
 * - cada saldo de efectivo entra como saldo inicial a "Por Asignar";
 * - cada deuda entra como saldo inicial negativo de su tarjeta o crédito;
 * - lo reservado queda asignado en la reserva de pago de cada producto en el mes de inicio.
 */
export function buildInitialState(answers: OnboardingAnswers, deps: BuildDeps): InitialState {
  const { errors } = validateAnswers(answers);
  if (errors.length > 0) throw new OnboardingValidationError(errors);

  const { newId, now } = deps;
  const month = monthOf(answers.date);
  const accounts: Account[] = [];
  const transactions: Transaction[] = [];
  let order = 0;

  const addAccount = (data: Omit<Account, 'id' | 'closed' | 'sortOrder' | 'createdAt' | 'updatedAt'>): Account => {
    const account: Account = { id: newId(), closed: false, sortOrder: order++, createdAt: now, updatedAt: now, ...data };
    accounts.push(account);
    return account;
  };

  const addOpening = (account: Account, amount: COP, categoryId?: string): void => {
    if (amount === 0) return;
    transactions.push({
      id: newId(),
      accountId: account.id,
      date: answers.date,
      amount,
      kind: 'opening',
      ...(categoryId ? { categoryId } : {}),
      payee: 'Saldo inicial',
      cleared: 'reconciled',
      createdAt: now,
      updatedAt: now,
    });
  };

  const addDeposit = (
    name: string,
    institution: Account['institution'],
    balance: COP,
    rateEA: number | null,
    parent?: Account,
  ): Account => {
    const account = addAccount({
      name,
      institution,
      type: parent ? 'pocket' : 'deposit',
      onBudget: true,
      ...(parent ? { parentAccountId: parent.id } : {}),
      ...(rateEA !== null ? { rateEA } : {}),
    });
    addOpening(account, balance, READY_TO_ASSIGN);
    return account;
  };

  const nu = addDeposit('Cuenta Nu', 'nu', answers.nu.balance, answers.nu.rateEA);
  for (const cajita of answers.nu.cajitas) {
    addDeposit(cajita.name.trim(), 'nu', cajita.balance, cajita.rateEA ?? answers.nu.rateEA, nu);
  }
  const nequi = addDeposit('Nequi', 'nequi', answers.nequi.balance, null);
  for (const pocket of answers.nequi.pockets) {
    addDeposit(pocket.name.trim(), 'nequi', pocket.balance, pocket.rateEA, nequi);
  }
  addDeposit('Davivienda Ahorros', 'davivienda', answers.davivienda.balance, answers.davivienda.rateEA);

  // Grupos y categorías
  const categoryGroups: CategoryGroup[] = [];
  const categories: Category[] = [];
  let groupOrder = 0;
  const addGroup = (name: string, system?: CategoryGroup['system']): CategoryGroup => {
    const group: CategoryGroup = { id: newId(), name, sortOrder: groupOrder++, ...(system ? { system } : {}) };
    categoryGroups.push(group);
    return group;
  };
  const addCategory = (group: CategoryGroup, data: Partial<Category> & { name: string }): Category => {
    const category: Category = {
      id: newId(),
      groupId: group.id,
      kind: 'regular',
      hidden: false,
      sortOrder: categories.filter((c) => c.groupId === group.id).length,
      ...data,
    };
    categories.push(category);
    return category;
  };

  const paymentsGroup = addGroup(CREDIT_PAYMENTS_GROUP_NAME, 'credit_payments');
  const monthBudgets: MonthBudget[] = [];

  const addDebtProduct = (product: DebtProduct, account: Account, debt: COP): void => {
    addOpening(account, -debt);
    const payment = addCategory(paymentsGroup, {
      name: `Disponible para pagar ${DEBT_PRODUCT_NAMES[product]}`,
      kind: 'credit_payment',
      linkedAccountId: account.id,
    });
    const reserved = answers.reservations[product];
    if (reserved > 0) monthBudgets.push({ month, categoryId: payment.id, assigned: reserved });
  };

  if (answers.tcNu) {
    const card = answers.tcNu;
    const account = addAccount({
      name: 'TC Nu', institution: 'nu', type: 'credit_card', onBudget: true,
      creditLimit: card.creditLimit, statementDay: card.statementDay, dueDay: card.dueDay,
    });
    addDebtProduct('tcNu', account, card.debt);
  }
  if (answers.tcDavivienda) {
    const card = answers.tcDavivienda;
    const account = addAccount({
      name: 'TC Davivienda', institution: 'davivienda', type: 'credit_card', onBudget: true,
      creditLimit: card.creditLimit, statementDay: card.statementDay, dueDay: card.dueDay,
    });
    addDebtProduct('tcDavivienda', account, card.debt);
  }
  if (answers.addi) {
    const addi = answers.addi;
    const account = addAccount({
      name: 'Addi', institution: 'addi', type: 'installment', onBudget: true, lender: 'Addi', lenderType: 'entity',
      installmentsRemaining: addi.installmentsRemaining, installmentAmount: addi.installmentAmount,
      ...(addi.dueDay ? { dueDay: addi.dueDay } : {}),
    });
    addDebtProduct('addi', account, addi.debt);
  }

  for (const def of DEFAULT_CATEGORY_GROUPS) {
    const group = addGroup(def.name);
    for (const name of def.categories) addCategory(group, { name });
  }
  const costsGroup = addGroup(FINANCIAL_COSTS_GROUP_NAME, 'financial_costs');
  for (const def of FINANCIAL_COST_CATEGORIES) addCategory(costsGroup, { name: def.name, costType: def.costType });

  return { accounts, categoryGroups, categories, transactions, monthBudgets };
}
