import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TransactionFilter } from '../../../application/transactions';
import { monthOf, todayInBogota } from '../../../domain/dates';
import type { TransactionKind } from '../../../domain/types';
import { MonthSwitcher } from '../../components/MonthSwitcher';
import { Segmented, Select } from '../../components/overlay';
import { useDb } from '../../db-context';
import { ScreenHeader } from '../../layout/ScreenHeader';
import { TransactionList } from './TransactionList';

type KindFilter = 'all' | 'expense' | 'income' | 'transfer' | 'financial_cost';
const KIND_MAP: Record<Exclude<KindFilter, 'all'>, TransactionKind[]> = {
  expense: ['expense', 'financial_cost'],
  income: ['income'],
  transfer: ['transfer'],
  financial_cost: ['financial_cost'],
};

export function TransactionsScreen({ today = todayInBogota() }: { today?: string }) {
  const db = useDb();
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(monthOf(today));
  const [kind, setKind] = useState<KindFilter>('all');
  const accountId = params.get('cuenta') ?? '';
  const categoryId = params.get('categoria') ?? '';
  const options = useLiveQuery(async () => ({
    accounts: (await db.accounts.toArray()).sort((a, b) => a.sortOrder - b.sortOrder),
    categories: (await db.categories.toArray()).filter((c) => c.kind === 'regular'),
  }), [db]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const filter: TransactionFilter = {
    month,
    ...(accountId ? { accountId } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(kind !== 'all' ? { kinds: KIND_MAP[kind] } : {}),
  };

  return (
    <>
      <ScreenHeader title="Movimientos" action={<MonthSwitcher month={month} onChange={setMonth} />} />
      <div className="space-y-4 px-5">
        <Segmented label="Filtrar por tipo" value={kind} onChange={setKind}
          options={[['all', 'Todos'], ['expense', 'Gastos'], ['income', 'Ingresos'], ['transfer', 'Transf.'], ['financial_cost', 'Costos']]} />
        {options && (
          <div className="grid grid-cols-2 gap-2">
            <Select label="Cuenta" hideLabel value={accountId} onChange={(v) => setParam('cuenta', v)}
              options={[{ value: '', label: 'Todas las cuentas' }, ...options.accounts.map((a) => ({ value: a.id, label: a.name }))]} />
            <Select label="Categoría" hideLabel value={categoryId} onChange={(v) => setParam('categoria', v)}
              options={[{ value: '', label: 'Todas las categorías' }, ...options.categories.map((c) => ({ value: c.id, label: c.name }))]} />
          </div>
        )}
        <TransactionList filter={filter} emptyText="No hay movimientos con estos filtros. Usa el botón + para registrar uno." />
      </div>
    </>
  );
}
