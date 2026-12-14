import { useLiveQuery } from 'dexie-react-hooks';
import { listTransactions, type TransactionFilter, type TransactionRow } from '../../../application/transactions';
import { isLiability } from '../../../domain/accounts/balances';
import { READY_TO_ASSIGN, type Account, type Category, type Transaction } from '../../../domain/types';
import { Amount, Card } from '../../components/ui';
import { useDb } from '../../db-context';
import { formatLongDate } from '../../format';
import { useQuickEntry } from './QuickEntry';

const INCOME_LABEL = { salary: 'Sueldo', extra: 'Ingreso extra', yield: 'Rendimiento' } as const;
const COST_LABEL = { interest: 'Intereses', handling_fee: 'Cuota de manejo', insurance: 'Seguro', gmf: '4x1000', other: 'Costo financiero' } as const;

export function describeTransaction(
  row: TransactionRow,
  accounts: Map<string, Account>,
  categories: Map<string, Category>,
): { title: string; subtitle: string } {
  const { tx } = row;
  const account = accounts.get(tx.accountId)?.name ?? '';
  const category = tx.categoryId === READY_TO_ASSIGN ? 'Por Asignar' : categories.get(tx.categoryId ?? '')?.name ?? '';
  switch (tx.kind) {
    case 'transfer': {
      const other = accounts.get(row.counterpartAccountId ?? '');
      const from = tx.amount < 0 ? account : other?.name ?? '';
      const to = tx.amount < 0 ? other : accounts.get(tx.accountId);
      const isPayment = to && isLiability(to);
      return { title: isPayment ? `Pago ${to.name}` : `${from} → ${to?.name ?? ''}`, subtitle: tx.memo ?? (isPayment ? `Desde ${from}` : 'Transferencia') };
    }
    case 'income':
      return { title: tx.payee ?? INCOME_LABEL[tx.incomeType ?? 'extra'], subtitle: `${category} · ${account}` };
    case 'opening':
      return { title: 'Saldo inicial', subtitle: account };
    case 'adjustment':
      return { title: 'Ajuste de conciliación', subtitle: account };
    case 'financial_cost':
      return { title: tx.payee ?? COST_LABEL[tx.costType ?? 'other'], subtitle: `${category} · ${account}` };
    default:
      return { title: tx.payee ?? category, subtitle: tx.payee ? `${category} · ${account}` : account };
  }
}

function amountTone(tx: Transaction) {
  if (tx.kind === 'transfer') return 'neutral' as const;
  return tx.amount > 0 ? ('positive' as const) : ('neutral' as const);
}

export function TransactionList({ filter, emptyText }: { filter: TransactionFilter; emptyText: string }) {
  const db = useDb();
  const { openEdit } = useQuickEntry();
  const data = useLiveQuery(async () => {
    const [rows, accounts, categories] = await Promise.all([listTransactions(db, filter), db.accounts.toArray(), db.categories.toArray()]);
    return { rows, accounts: new Map(accounts.map((a) => [a.id, a])), categories: new Map(categories.map((c) => [c.id, c])) };
  }, [db, JSON.stringify(filter)]);
  if (!data) return null;
  if (data.rows.length === 0) return <p className="py-10 text-center text-slate-500 dark:text-slate-400">{emptyText}</p>;

  const byDate = new Map<string, TransactionRow[]>();
  for (const row of data.rows) byDate.set(row.tx.date, [...(byDate.get(row.tx.date) ?? []), row]);

  return (
    <div className="space-y-4">
      {[...byDate].map(([date, rows]) => (
        <section key={date} className="space-y-2">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{formatLongDate(date)}</h3>
          <Card className="divide-y divide-sky-100 p-0 dark:divide-ink-700">
            {rows.map((row) => {
              const { title, subtitle } = describeTransaction(row, data.accounts, data.categories);
              const locked = row.tx.cleared === 'reconciled';
              return (
                <button key={row.tx.id} type="button" onClick={() => openEdit(row.tx.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-sky-50 dark:active:bg-ink-700">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{title}{locked && <span aria-label="conciliado" className="ml-1.5 text-xs text-mint-600">✓</span>}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
                  </div>
                  <Amount value={row.tx.kind === 'transfer' ? Math.abs(row.tx.amount) : row.tx.amount} tone={amountTone(row.tx)} className="font-semibold" />
                </button>
              );
            })}
          </Card>
        </section>
      ))}
    </div>
  );
}
