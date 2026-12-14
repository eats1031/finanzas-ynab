import { computeBudget, type MonthBudgetResult } from '../domain/ynab/budgetEngine';
import type { MonthKey } from '../domain/dates';
import { isCOP, type COP } from '../domain/money';
import type { Category, CategoryGroup } from '../domain/types';
import type { FinanzasDB } from '../data/db';

export interface BudgetView {
  result: MonthBudgetResult;
  groups: CategoryGroup[];
  categories: Category[];
}

export async function loadBudget(db: FinanzasDB, month: MonthKey): Promise<BudgetView> {
  const [accounts, categories, monthBudgets, transactions, groups] = await Promise.all([
    db.accounts.toArray(), db.categories.toArray(), db.monthBudgets.toArray(), db.transactions.toArray(),
    db.categoryGroups.orderBy('sortOrder').toArray(),
  ]);
  return {
    result: computeBudget({ accounts, categories, monthBudgets, transactions }, month),
    groups,
    categories: categories.sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

export class BudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetError';
  }
}

/** Fija lo asignado a una categoría en un mes. */
export async function setAssigned(db: FinanzasDB, month: MonthKey, categoryId: string, assigned: COP): Promise<void> {
  if (!isCOP(assigned)) throw new BudgetError('Monto inválido');
  await db.transaction('rw', db.monthBudgets, db.categories, async () => {
    if (!(await db.categories.get(categoryId))) throw new BudgetError('La categoría no existe');
    if (assigned === 0) await db.monthBudgets.delete([month, categoryId]);
    else await db.monthBudgets.put({ month, categoryId, assigned });
  });
}

/** Mueve dinero disponible de una categoría a otra en el mismo mes. */
export async function moveMoney(db: FinanzasDB, month: MonthKey, fromId: string, toId: string, amount: COP): Promise<void> {
  if (!isCOP(amount) || amount <= 0) throw new BudgetError('Escribe un monto mayor a $ 0');
  if (fromId === toId) throw new BudgetError('Elige dos categorías diferentes');
  await db.transaction('rw', [db.monthBudgets, db.categories, db.accounts, db.transactions, db.categoryGroups], async () => {
    const { result } = await loadBudget(db, month);
    const from = result.categories.get(fromId);
    if (!from || !result.categories.has(toId)) throw new BudgetError('La categoría no existe');
    if (from.available < amount) throw new BudgetError('No hay suficiente dinero disponible en esa categoría');
    const current = async (id: string) => (await db.monthBudgets.get([month, id]))?.assigned ?? 0;
    const fromAssigned = (await current(fromId)) - amount;
    const toAssigned = (await current(toId)) + amount;
    await db.monthBudgets.put({ month, categoryId: fromId, assigned: fromAssigned });
    await db.monthBudgets.put({ month, categoryId: toId, assigned: toAssigned });
  });
}

export async function addCategory(db: FinanzasDB, groupId: string, name: string, newId: () => string = () => crypto.randomUUID()): Promise<Category> {
  const clean = name.trim();
  if (!clean) throw new BudgetError('Ponle un nombre a la categoría');
  return db.transaction('rw', db.categories, db.categoryGroups, async () => {
    const group = await db.categoryGroups.get(groupId);
    if (!group || group.system === 'credit_payments') throw new BudgetError('No puedes agregar categorías a ese grupo');
    const siblings = await db.categories.where('groupId').equals(groupId).toArray();
    if (siblings.some((c) => c.name.toLowerCase() === clean.toLowerCase())) throw new BudgetError('Ya existe esa categoría');
    const category: Category = { id: newId(), groupId, name: clean, kind: 'regular', hidden: false, sortOrder: siblings.length };
    await db.categories.add(category);
    return category;
  });
}
