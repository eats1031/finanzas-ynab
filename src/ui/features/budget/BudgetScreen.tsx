import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addCategory, loadBudget, moveMoney, setAssigned } from '../../../application/budget';
import { debtOf } from '../../../domain/accounts/balances';
import { monthOf, todayInBogota } from '../../../domain/dates';
import type { COP } from '../../../domain/money';
import type { CategoryMonth } from '../../../domain/ynab/budgetEngine';
import type { Category, CategoryGroup } from '../../../domain/types';
import { getBalances } from '../../../data/repositories/accountsRepo';
import { MonthSwitcher } from '../../components/MonthSwitcher';
import { Select, Sheet, useToast } from '../../components/overlay';
import { Amount, Button, Card, cx, MoneyInput, Notice, TextInput } from '../../components/ui';
import { useDb } from '../../db-context';
import { ScreenHeader } from '../../layout/ScreenHeader';

export function BudgetScreen({ today = todayInBogota() }: { today?: string }) {
  const db = useDb();
  const [month, setMonth] = useState(monthOf(today));
  const [selected, setSelected] = useState<string | null>(null);
  const [newInGroup, setNewInGroup] = useState<CategoryGroup | null>(null);
  const data = useLiveQuery(async () => ({ view: await loadBudget(db, month), balances: await getBalances(db) }), [db, month]);
  if (!data) return null;
  const { view, balances } = data;
  const { result } = view;
  const rta = result.readyToAssign;
  const debtFor = (c: Category) => (c.linkedAccountId ? debtOf(balances.get(c.linkedAccountId) ?? 0) : 0);
  const selectedCategory = view.categories.find((c) => c.id === selected);

  return (
    <>
      <ScreenHeader title="Presupuesto" action={<MonthSwitcher month={month} onChange={setMonth} />} />
      <div className="space-y-4 px-5">
        <Card className={cx('text-center', rta < 0
          ? 'bg-coral-100 ring-coral-300 dark:bg-coral-900/60 dark:ring-coral-900'
          : 'bg-gradient-to-br from-mint-100 to-sky-100 ring-mint-200 dark:from-mint-950 dark:to-sky-950 dark:ring-mint-900')}>
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{rta < 0 ? 'Asignaste más de lo que tienes' : 'Por Asignar'}</p>
          <Amount value={rta} tone={rta < 0 ? 'negative' : 'positive'} className="block text-4xl font-bold tracking-tight" />
          {result.cashOverspentPreviousMonths > 0 && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Incluye <Amount value={-result.cashOverspentPreviousMonths} /> de sobregastos de meses anteriores
            </p>
          )}
          {rta > 0 && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Dale un trabajo a cada peso: toca una categoría para asignar.</p>}
        </Card>

        {result.creditOverspentThisMonth > 0 && (
          <Notice tone="warning">
            Gastaste <Amount value={result.creditOverspentThisMonth} /> con tarjeta sin tener presupuesto. Esa deuda no tiene respaldo: asigna dinero a las categorías en amarillo.
          </Notice>
        )}
        {result.cashOverspentThisMonth > 0 && (
          <Notice tone="error">
            Hay <Amount value={result.cashOverspentThisMonth} /> de sobregasto en efectivo. Cúbrelo moviendo dinero o se descontará de Por Asignar el próximo mes.
          </Notice>
        )}

        {view.groups.map((group) => {
          const cats = view.categories.filter((c) => c.groupId === group.id && !c.hidden);
          if (cats.length === 0 && group.system === 'credit_payments') return null;
          return (
            <section key={group.id} className="space-y-2">
              <div className="flex items-end justify-between px-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <span>{group.name}</span>
                <span>Disponible</span>
              </div>
              <Card className="divide-y divide-sky-100 p-0 dark:divide-ink-700">
                {cats.map((c) => (
                  <CategoryRow key={c.id} category={c} data={result.categories.get(c.id)!} debt={debtFor(c)} onClick={() => setSelected(c.id)} />
                ))}
                {group.system !== 'credit_payments' && (
                  <button type="button" onClick={() => setNewInGroup(group)}
                    className="w-full px-4 py-3 text-left text-sm font-medium text-sky-700 dark:text-sky-300">
                    + Nueva categoría
                  </button>
                )}
              </Card>
            </section>
          );
        })}
      </div>

      {selectedCategory && (
        <CategorySheet
          key={selectedCategory.id + month}
          month={month}
          category={selectedCategory}
          data={result.categories.get(selectedCategory.id)!}
          debt={debtFor(selectedCategory)}
          readyToAssign={rta}
          others={view.categories.filter((c) => c.id !== selectedCategory.id && !c.hidden)}
          onClose={() => setSelected(null)}
        />
      )}
      {newInGroup && <NewCategorySheet group={newInGroup} onClose={() => setNewInGroup(null)} />}
    </>
  );
}

function AvailablePill({ data }: { data: CategoryMonth }) {
  const v = data.available;
  const style = v > 0
    ? 'bg-mint-100 text-mint-800 dark:bg-mint-950 dark:text-mint-200'
    : v === 0
      ? 'bg-slate-100 text-slate-500 dark:bg-ink-700 dark:text-slate-400'
      : data.cashOverspent > 0
        ? 'bg-coral-100 text-coral-600 dark:bg-coral-900 dark:text-coral-300'
        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200';
  return <Amount value={v} className={cx('rounded-full px-2.5 py-1 text-sm font-semibold', style)} />;
}

function CategoryRow({ category, data, debt, onClick }: { category: Category; data: CategoryMonth; debt: COP; onClick: () => void }) {
  const isPayment = category.kind === 'credit_payment';
  const unbacked = isPayment ? Math.max(0, debt - Math.max(0, data.available)) : 0;
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-sky-50 dark:active:bg-ink-700">
      <div className="min-w-0">
        <p className="truncate font-medium">{isPayment ? category.name.replace('Disponible para pagar ', 'Pagar ') : category.name}</p>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
          {isPayment ? (
            <>Deuda <Amount value={debt} />{unbacked > 0 && <> · <span className="text-amber-700 dark:text-amber-300">sin respaldo <Amount value={unbacked} /></span></>}</>
          ) : (
            <>Asignado <Amount value={data.assigned} /> · Gastado <Amount value={Math.max(0, -data.activity)} /></>
          )}
        </p>
      </div>
      <AvailablePill data={data} />
    </button>
  );
}

function Line({ label, value }: { label: string; value: COP }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-slate-600 dark:text-slate-300">{label}</span>
      <Amount value={value} />
    </div>
  );
}

function CategorySheet({
  month, category, data, debt, readyToAssign, others, onClose,
}: {
  month: string; category: Category; data: CategoryMonth; debt: COP; readyToAssign: COP; others: Category[]; onClose: () => void;
}) {
  const db = useDb();
  const toast = useToast();
  const navigate = useNavigate();
  const [assigned, setAssignedValue] = useState(data.assigned);
  const [moveTo, setMoveTo] = useState(others[0]?.id ?? '');
  const [moveAmount, setMoveAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const isPayment = category.kind === 'credit_payment';
  const missingForDebt = Math.max(0, debt - data.available);

  const run = async (fn: () => Promise<void>, message: string) => {
    setError(null);
    try {
      await fn();
      toast(message);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    }
  };

  return (
    <Sheet open onClose={onClose} title={category.name}>
      <Card className="space-y-1.5">
        <Line label="Del mes anterior" value={data.carryIn} />
        <Line label="Asignado este mes" value={data.assigned} />
        <Line label="Actividad" value={data.activity} />
        <div className="flex justify-between border-t border-sky-100 pt-1.5 font-semibold dark:border-ink-700">
          <span>Disponible</span>
          <AvailablePill data={data} />
        </div>
        {isPayment && <Line label="Deuda actual" value={debt} />}
        <p className="pt-1 text-xs text-slate-500 dark:text-slate-400">Por Asignar: <Amount value={readyToAssign} /></p>
      </Card>

      {data.available < 0 && (
        <Button variant="secondary" className="w-full"
          onClick={() => run(() => setAssigned(db, month, category.id, data.assigned - data.available), 'Sobregasto cubierto')}>
          Cubrir sobregasto (<Amount value={-data.available} />) desde Por Asignar
        </Button>
      )}
      {isPayment && missingForDebt > 0 && (
        <Button variant="secondary" className="w-full"
          onClick={() => run(() => setAssigned(db, month, category.id, data.assigned + missingForDebt), 'Deuda respaldada')}>
          Respaldar toda la deuda (+<Amount value={missingForDebt} />)
        </Button>
      )}

      <Card className="space-y-3">
        <MoneyInput label="Asignado este mes" value={assigned} onChange={setAssignedValue}
          hint={`Por Asignar quedaría en ${new Intl.NumberFormat('es-CO').format(readyToAssign - (assigned - data.assigned))}`} />
        <Button className="w-full" onClick={() => run(() => setAssigned(db, month, category.id, assigned), 'Asignación guardada')}>
          Guardar asignación
        </Button>
      </Card>

      {data.available > 0 && others.length > 0 && (
        <Card className="space-y-3">
          <h3 className="font-semibold">Mover dinero a otra categoría</h3>
          <Select label="Hacia" value={moveTo} onChange={setMoveTo} options={others.map((c) => ({ value: c.id, label: c.name }))} />
          <MoneyInput label="Monto a mover" value={moveAmount} onChange={setMoveAmount} />
          <Button variant="secondary" className="w-full"
            onClick={() => run(() => moveMoney(db, month, category.id, moveTo, moveAmount), 'Dinero movido')}>
            Mover
          </Button>
        </Card>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      {!isPayment && (
        <Button variant="ghost" className="w-full" onClick={() => navigate(`/movimientos?categoria=${category.id}`)}>
          Ver movimientos de esta categoría
        </Button>
      )}
    </Sheet>
  );
}

function NewCategorySheet({ group, onClose }: { group: CategoryGroup; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet open onClose={onClose} title={`Nueva categoría en ${group.name}`}>
      <TextInput label="Nombre" value={name} onChange={setName} placeholder="Ej. Mascotas" error={error ?? undefined} />
      <Button className="w-full" onClick={async () => {
        try {
          await addCategory(db, group.id, name);
          toast('Categoría creada');
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'No se pudo crear');
        }
      }}>Crear</Button>
    </Sheet>
  );
}
