import type { Account, Category, Transaction } from '../../domain/types';
import { READY_TO_ASSIGN } from '../../domain/types';

const KIND: Record<Transaction['kind'], string> = {
  income: 'Ingreso', expense: 'Gasto', transfer: 'Transferencia', financial_cost: 'Costo financiero',
  opening: 'Saldo inicial', adjustment: 'Ajuste',
};
const CLEARED: Record<Transaction['cleared'], string> = { pending: 'Pendiente', cleared: 'Registrado', reconciled: 'Conciliado' };

function cell(value: string | number): string {
  const text = String(value);
  // evita que Excel interprete fórmulas
  const safe = /^[=+\-@]/.test(text) && typeof value === 'string' ? `'${text}` : text;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * CSV en formato de Excel/Numbers en español: separador ";", BOM UTF-8 para tildes,
 * montos como enteros sin separador de miles.
 */
export function transactionsToCsv(transactions: readonly Transaction[], accounts: readonly Account[], categories: readonly Category[]): string {
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const pairs = new Map<string, Transaction[]>();
  for (const t of transactions) if (t.transferPairId) pairs.set(t.transferPairId, [...(pairs.get(t.transferPairId) ?? []), t]);

  const header = ['Fecha', 'Tipo', 'Cuenta', 'Categoría', 'Contraparte', 'Descripción', 'Monto', 'Estado'];
  const rows = [...transactions]
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    .map((t) => {
      const other = t.transferPairId ? pairs.get(t.transferPairId)?.find((x) => x.id !== t.id) : undefined;
      const category = t.categoryId === READY_TO_ASSIGN ? 'Por Asignar' : categoryName.get(t.categoryId ?? '') ?? '';
      return [
        t.date, KIND[t.kind], accountName.get(t.accountId) ?? '', category,
        other ? accountName.get(other.accountId) ?? '' : '', [t.payee, t.memo].filter(Boolean).join(' · '),
        t.amount, CLEARED[t.cleared],
      ].map(cell).join(';');
    });
  return `\uFEFF${[header.join(';'), ...rows].join('\r\n')}\r\n`;
}
