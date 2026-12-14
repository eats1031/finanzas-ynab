import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { categoryUsage, deleteTransaction, saveDraft } from '../../../application/transactions';
import { isLiability } from '../../../domain/accounts/balances';
import { addDays, todayInBogota } from '../../../domain/dates';
import { formatCOP, formatThousands } from '../../../domain/money';
import { draftFromTransaction, gmfFor, type TransactionDraft } from '../../../domain/transactions/drafts';
import { READY_TO_ASSIGN, type Account, type Category, type CategoryGroup, type Transaction } from '../../../domain/types';
import { getBalances } from '../../../data/repositories/accountsRepo';
import { Segmented, Sheet, useToast } from '../../components/overlay';
import { Amount, Button, cx, Notice, Toggle } from '../../components/ui';
import { useDb } from '../../db-context';

type Kind = 'expense' | 'income' | 'transfer';
type IncomeType = 'salary' | 'extra' | 'yield';

interface QuickEntryApi {
  openNew: () => void;
  openEdit: (txId: string) => void;
}

const QuickEntryContext = createContext<QuickEntryApi>({ openNew: () => undefined, openEdit: () => undefined });

export function useQuickEntry() {
  return useContext(QuickEntryContext);
}

export function QuickEntryProvider({ children, today }: { children: ReactNode; today?: string }) {
  const [state, setState] = useState<{ open: boolean; editId?: string; key: number }>({ open: false, key: 0 });
  const api = useMemo<QuickEntryApi>(() => ({
    openNew: () => setState((s) => ({ open: true, key: s.key + 1 })),
    openEdit: (editId) => setState((s) => ({ open: true, editId, key: s.key + 1 })),
  }), []);
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  return (
    <QuickEntryContext.Provider value={api}>
      {children}
      {state.open && <QuickEntrySheet key={state.key} editId={state.editId} onClose={close} today={today ?? todayInBogota()} />}
    </QuickEntryContext.Provider>
  );
}

export function Fab() {
  const { openNew } = useQuickEntry();
  return (
    <button
      type="button"
      aria-label="Registrar movimiento"
      onClick={openNew}
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] right-5 z-20 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-mint-500 text-4xl font-light text-white shadow-lg shadow-sky-500/30 active:scale-95"
    >
      +
    </button>
  );
}

const KIND_LABEL: Record<Kind, string> = { expense: 'Gasto', income: 'Ingreso', transfer: 'Transferencia' };
const INCOME_TYPES: Array<[IncomeType, string]> = [['salary', 'Sueldo'], ['extra', 'Extra'], ['yield', 'Rendimiento']];

function QuickEntrySheet({ editId, onClose, today }: { editId?: string; onClose: () => void; today: string }) {
  const db = useDb();
  const data = useLiveQuery(async () => {
    const [accounts, categories, groups, usage, balances, editing, all] = await Promise.all([
      db.accounts.toArray(), db.categories.toArray(), db.categoryGroups.orderBy('sortOrder').toArray(),
      categoryUsage(db, addDays(today, -90)), getBalances(db),
      editId ? db.transactions.get(editId) : Promise.resolve(undefined),
      editId ? db.transactions.toArray() : Promise.resolve([]),
    ]);
    return { accounts: accounts.filter((a) => !a.closed).sort((a, b) => a.sortOrder - b.sortOrder), categories, groups, usage, balances, editing, all };
  }, [db, editId, today]);

  if (!data) return null;
  const editDraft = data.editing ? draftFromTransaction(data.editing, data.all) : null;
  return <QuickEntryForm data={data} editId={editId} editDraft={editDraft} onClose={onClose} today={today} />;
}

interface FormData {
  accounts: Account[];
  categories: Category[];
  groups: CategoryGroup[];
  usage: Map<string, number>;
  balances: Map<string, number>;
  editing: Transaction | undefined;
}

function QuickEntryForm({
  data, editId, editDraft, onClose, today,
}: { data: FormData; editId?: string; editDraft: TransactionDraft | null; onClose: () => void; today: string }) {
  const db = useDb();
  const toast = useToast();
  const d = editDraft;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [kind, setKind] = useState<Kind>(d?.kind ?? 'expense');
  const [amount, setAmount] = useState(d?.amount ?? 0);
  const [categoryId, setCategoryId] = useState(d && d.kind !== 'transfer' ? d.categoryId : '');
  const [incomeType, setIncomeType] = useState<IncomeType>(d?.kind === 'income' ? d.incomeType : 'salary');
  const [fromAccountId, setFromAccountId] = useState(d?.kind === 'transfer' ? d.fromAccountId : '');
  const [date, setDate] = useState(d?.date ?? today);
  const [note, setNote] = useState((d?.kind === 'transfer' ? d.memo : d ? d.payee ?? d.memo : '') ?? '');
  const [withGmf, setWithGmf] = useState(false);
  const [countsAsInstallment, setCountsAsInstallment] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const editingTx = data.editing;
  const locked = !!editingTx && (editingTx.cleared === 'reconciled' || !editDraft);

  const { accounts, categories, groups, usage, balances } = data;

  const save = async (accountId: string) => {
    setError(null);
    const text = note.trim();
    let draft: TransactionDraft;
    if (kind === 'transfer') draft = { kind, fromAccountId, toAccountId: accountId, amount, date, memo: text };
    else if (kind === 'income') draft = { kind, accountId, categoryId, amount, date, incomeType, payee: text };
    else draft = { kind, accountId, categoryId, amount, date, payee: text };
    try {
      await saveDraft(db, draft, { editingId: editId, withGmf, countsAsInstallment });
      toast(`${KIND_LABEL[kind]} de ${formatCOP(amount)} guardado`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    }
  };

  const remove = async () => {
    if (!editId) return;
    try {
      await deleteTransaction(db, editId);
      toast('Movimiento eliminado');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo eliminar');
    }
  };

  const title = editId ? 'Editar movimiento' : `Nuevo ${KIND_LABEL[kind].toLowerCase()}`;

  if (editingTx?.paymentGroupId && editingTx.cleared !== 'reconciled') {
    return (
      <Sheet open onClose={onClose} title="Pago de crédito">
        <Notice tone="info">
          Este movimiento es parte de un pago de cuota (abono a capital + intereses). No se edita por partes:
          si te equivocaste, elimínalo y regístralo de nuevo desde el crédito.
        </Notice>
        {error && <Notice tone="error">{error}</Notice>}
        <Button variant="secondary" className="w-full text-coral-700 dark:text-coral-300" onClick={remove}>Eliminar el pago completo</Button>
      </Sheet>
    );
  }

  if (locked) {
    return (
      <Sheet open onClose={onClose} title="Movimiento">
        <Notice tone="info">
          {editingTx?.kind === 'opening' ? 'Este es un saldo inicial del diagnóstico.' : editingTx?.kind === 'adjustment' ? 'Este es un ajuste de conciliación.' : 'Este movimiento ya está conciliado con el banco.'}{' '}
          No se puede editar ni borrar.
        </Notice>
      </Sheet>
    );
  }

  const deposits = accounts.filter((a) => !isLiability(a));
  const accountChoices: Account[] =
    kind === 'income' ? deposits : kind === 'transfer' ? accounts.filter((a) => a.id !== fromAccountId) : accounts;
  const source = accounts.find((a) => a.id === (kind === 'transfer' ? fromAccountId : ''));
  const regular = categories.filter((c) => c.kind === 'regular' && !c.hidden);
  const frequent = [...regular].filter((c) => (usage.get(c.id) ?? 0) > 0)
    .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0)).slice(0, 6);
  const target = kind === 'transfer' ? null : categories.find((c) => c.id === categoryId);
  const showInstallment = kind === 'transfer' && accounts.some((a) => a.type === 'installment');

  return (
    <Sheet open onClose={onClose} title={title}>
      {step === 1 && (
        <>
          <Segmented label="Tipo de movimiento" value={kind}
            options={[['expense', 'Gasto'], ['income', 'Ingreso'], ['transfer', 'Transferencia']]}
            onChange={(k) => { setKind(k); setCategoryId(''); setFromAccountId(''); }} />
          <label className="block">
            <span className="sr-only">Monto</span>
            <div className="flex items-baseline justify-center gap-1 py-4">
              <span className="text-3xl text-slate-400">$</span>
              <input
                autoFocus
                inputMode="numeric"
                aria-label="Monto"
                placeholder="0"
                className={cx(
                  'w-full bg-transparent text-center text-5xl font-bold tabular outline-none',
                  kind === 'income' ? 'text-mint-700 dark:text-mint-300' : '',
                )}
                value={amount > 0 ? formatThousands(amount) : ''}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 13);
                  setAmount(digits === '' ? 0 : Number(digits));
                }}
                onKeyDown={(e) => { if (e.key === 'Enter' && amount > 0) setStep(2); }}
              />
            </div>
          </label>
          <Button className="w-full" disabled={amount <= 0} onClick={() => setStep(2)}>Siguiente</Button>
          {editId && <Button variant="ghost" className="w-full text-coral-600 dark:text-coral-400" onClick={remove}>Eliminar movimiento</Button>}
        </>
      )}

      {step === 2 && (
        <>
          <StepHeader amount={amount} kind={kind} onBack={() => setStep(1)} />
          {kind === 'transfer' ? (
            <>
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">¿Desde qué cuenta sale?</p>
              <AccountGrid accounts={deposits} balances={balances} selected={fromAccountId}
                onPick={(id) => { setFromAccountId(id); setStep(3); }} />
            </>
          ) : (
            <>
              {kind === 'income' && (
                <Segmented label="Tipo de ingreso" value={incomeType} options={INCOME_TYPES} onChange={setIncomeType} />
              )}
              {kind === 'income' && (
                <CategoryButton label="Por Asignar" highlight selected={categoryId === READY_TO_ASSIGN}
                  onClick={() => { setCategoryId(READY_TO_ASSIGN); setStep(3); }} />
              )}
              {frequent.length > 0 && (
                <CategoryGroupGrid title="Más usadas" categories={frequent} selected={categoryId}
                  onPick={(id) => { setCategoryId(id); setStep(3); }} />
              )}
              {groups.filter((g) => g.system !== 'credit_payments').map((g) => (
                <CategoryGroupGrid key={g.id} title={g.name} categories={regular.filter((c) => c.groupId === g.id)}
                  selected={categoryId} onPick={(id) => { setCategoryId(id); setStep(3); }} />
              ))}
            </>
          )}
        </>
      )}

      {step === 3 && (
        <>
          <StepHeader amount={amount} kind={kind} onBack={() => setStep(2)}
            detail={kind === 'transfer' ? `Desde ${source?.name ?? ''}` : categoryId === READY_TO_ASSIGN ? 'Por Asignar' : target?.name} />
          <details className="rounded-2xl bg-white/80 p-3 ring-1 ring-sky-100 dark:bg-ink-800 dark:ring-ink-700">
            <summary className="cursor-pointer text-sm font-medium text-sky-700 dark:text-sky-300">Más opciones (fecha, nota, 4x1000)</summary>
            <div className="mt-3 space-y-3">
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">Fecha</span>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-11 rounded-xl bg-sky-50 px-3 dark:bg-ink-900" />
              </label>
              <label className="block space-y-1">
                <span className="text-sm text-slate-600 dark:text-slate-300">{kind === 'transfer' ? 'Nota' : 'Comercio o nota'}</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opcional"
                  className="w-full min-h-11 rounded-xl bg-sky-50 px-3 dark:bg-ink-900" />
              </label>
              {kind !== 'income' && (
                <Toggle label={`Cobrar 4x1000 (${formatCOP(gmfFor(amount))})`} checked={withGmf} onChange={setWithGmf} />
              )}
              {showInstallment && (
                <Toggle label="Si es pago a Addi, descontar una cuota" checked={countsAsInstallment} onChange={setCountsAsInstallment} />
              )}
            </div>
          </details>
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {kind === 'expense' ? '¿Con qué pagaste?' : kind === 'income' ? '¿A qué cuenta entró?' : '¿A qué cuenta va?'}
          </p>
          <AccountGrid accounts={accountChoices} balances={balances} onPick={save} />
          {error && <Notice tone="error">{error}</Notice>}
        </>
      )}
    </Sheet>
  );
}

function StepHeader({ amount, kind, onBack, detail }: { amount: number; kind: Kind; onBack: () => void; detail?: string }) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-white/80 px-3 py-2 ring-1 ring-sky-100 dark:bg-ink-800 dark:ring-ink-700">
      <button type="button" onClick={onBack} className="min-h-10 pr-3 text-sky-700 dark:text-sky-300">‹ Atrás</button>
      <div className="text-right">
        <p className="text-xs text-slate-500">{KIND_LABEL[kind]}{detail ? ` · ${detail}` : ''}</p>
        <Amount value={amount} className="text-lg font-bold" />
      </div>
    </div>
  );
}

function CategoryButton({ label, onClick, selected, highlight }: { label: string; onClick: () => void; selected?: boolean; highlight?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'min-h-12 rounded-2xl px-3 text-left text-sm font-medium ring-1 transition active:scale-[0.98]',
        highlight ? 'w-full bg-mint-100 text-mint-900 ring-mint-200 dark:bg-mint-950 dark:text-mint-100 dark:ring-mint-900' : 'bg-white ring-sky-100 dark:bg-ink-800 dark:ring-ink-700',
        selected && 'ring-2 ring-sky-500',
      )}
    >
      {label}
    </button>
  );
}

function CategoryGroupGrid({ title, categories, selected, onPick }: { title: string; categories: Category[]; selected: string; onPick: (id: string) => void }) {
  if (categories.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</p>
      <div className="grid grid-cols-2 gap-2">
        {categories.map((c) => <CategoryButton key={c.id} label={c.name} selected={selected === c.id} onClick={() => onPick(c.id)} />)}
      </div>
    </div>
  );
}

function AccountGrid({
  accounts, balances, onPick, selected,
}: { accounts: Account[]; balances: Map<string, number>; onPick: (id: string) => void; selected?: string }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {accounts.map((a) => {
        const balance = balances.get(a.id) ?? 0;
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => onPick(a.id)}
            className={cx(
              'min-h-16 rounded-2xl bg-white px-3 py-2 text-left ring-1 ring-sky-100 active:scale-[0.98] dark:bg-ink-800 dark:ring-ink-700',
              selected === a.id && 'ring-2 ring-sky-500',
            )}
          >
            <p className="text-sm font-semibold">{a.name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isLiability(a) ? <>Deuda <Amount value={Math.max(0, -balance)} /></> : <Amount value={balance} />}
            </p>
          </button>
        );
      })}
    </div>
  );
}
