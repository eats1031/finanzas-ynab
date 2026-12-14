import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { addStatement, setAccountArchived, updateAccountSettings } from '../../../application/accounts';
import { reconcileAccount } from '../../../application/transactions';
import { debtOf, isLiability } from '../../../domain/accounts/balances';
import { todayInBogota } from '../../../domain/dates';
import type { Account } from '../../../domain/types';
import { getBalances } from '../../../data/repositories/accountsRepo';
import { Sheet, useToast } from '../../components/overlay';
import { Amount, Button, Card, MoneyInput, Notice, NumberInput, PercentInput, TextInput } from '../../components/ui';
import { useDb } from '../../db-context';
import { formatLongDate } from '../../format';
import { formatPercent } from '../../../domain/interest/effectiveAnnual';
import { monthlyToEA } from '../../../domain/loans/loans';
import { canPay, LoanPaymentSheet, LoanSummaryCard, PocketMoveSheet, YieldHistoryCard, YieldUpdateSheet } from './AccountExtras';
import { TransactionList } from '../transactions/TransactionList';

export function AccountDetail({ today = todayInBogota() }: { today?: string }) {
  const { id = '' } = useParams();
  const db = useDb();
  const [reconciling, setReconciling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [addingStatement, setAddingStatement] = useState(false);
  const [paying, setPaying] = useState(false);
  const [updatingYield, setUpdatingYield] = useState(false);
  const [moving, setMoving] = useState<'in' | 'out' | null>(null);
  const data = useLiveQuery(async () => {
    const account = await db.accounts.get(id);
    const accounts = await db.accounts.toArray();
    return {
      account,
      parent: account?.parentAccountId ? accounts.find((a) => a.id === account.parentAccountId) : undefined,
      payers: accounts.filter(canPay).sort((a, b) => a.sortOrder - b.sortOrder),
      balance: (await getBalances(db)).get(id) ?? 0,
      last: await db.reconciliations.where('accountId').equals(id).reverse().sortBy('date'),
      own: await db.transactions.where('accountId').equals(id).toArray(),
      // intereses pagados de este crédito (se registran en la cuenta de origen)
      related: account && isLiability(account) ? await db.transactions.filter((t) => t.relatedAccountId === id).toArray() : [],
    };
  }, [db, id]);
  if (!data) return null;
  if (!data.account) return <p className="p-5">La cuenta no existe.</p>;
  const { account, balance } = data;
  const liability = isLiability(account);
  const lastReconciled = data.last[0];
  const isLoan = account.type === 'loan' || account.type === 'installment';
  const pocket = account.type === 'pocket' && data.parent;

  return (
    <>
      <header className="space-y-1 px-5 pb-4 pt-4">
        <Link to="/cuentas" className="inline-block min-h-10 py-2 text-sky-700 dark:text-sky-300">‹ Cuentas</Link>
        <h1 className="text-3xl font-bold tracking-tight">{account.name}</h1>
        {account.closed && <p className="text-sm font-medium text-amber-700 dark:text-amber-300">Archivada</p>}
      </header>
      <div className="space-y-4 px-5">
        <Card className="space-y-3">
          <div>
            <p className="text-sm text-slate-500 dark:text-slate-400">{liability ? 'Deuda actual' : 'Saldo actual'}</p>
            <Amount value={liability ? debtOf(balance) : balance} tone={liability && balance < 0 ? 'negative' : 'neutral'} className="text-3xl font-bold" />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lastReconciled ? `Última conciliación: ${formatLongDate(lastReconciled.date)}` : 'Aún no la has conciliado con el banco.'}
          </p>
          {pocket && !account.closed && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setMoving('in')}>+ Entrada</Button>
              <Button variant="secondary" onClick={() => setMoving('out')}>− Salida</Button>
            </div>
          )}
          {!liability && !account.closed && (
            <Button className="w-full" onClick={() => setUpdatingYield(true)}>Actualizar saldo de hoy</Button>
          )}
          {isLoan && !account.closed && (
            <Button className="w-full" onClick={() => setPaying(true)}>Registrar pago de cuota</Button>
          )}
          <Button variant="secondary" className="w-full" onClick={() => setReconciling(true)}>Conciliar con el banco</Button>
          {account.type === 'credit_card' && (
            <Button variant="secondary" className="w-full" onClick={() => setAddingStatement(true)}>Registrar extracto</Button>
          )}
          <Button variant="ghost" className="w-full" onClick={() => setEditing(true)}>Ajustes de la cuenta</Button>
        </Card>
        {isLoan && <LoanSummaryCard account={account} balance={balance} transactions={data.related} today={today} />}
        {!liability && <YieldHistoryCard account={account} transactions={data.own} today={today} />}
        <TransactionList filter={{ accountId: account.id }} emptyText="Esta cuenta no tiene movimientos." />
      </div>
      {reconciling && <ReconcileSheet account={account} balance={balance} today={today} onClose={() => setReconciling(false)} />}
      {editing && <AccountSettingsSheet account={account} onClose={() => setEditing(false)} />}
      {addingStatement && <StatementSheet account={account} today={today} onClose={() => setAddingStatement(false)} />}
      {paying && <LoanPaymentSheet account={account} balance={balance} payers={data.payers} today={today} onClose={() => setPaying(false)} />}
      {updatingYield && <YieldUpdateSheet account={account} transactions={data.own} today={today} onClose={() => setUpdatingYield(false)} />}
      {moving && pocket && data.parent && (
        <PocketMoveSheet pocket={account} parent={data.parent} direction={moving} today={today} onClose={() => setMoving(null)} />
      )}
    </>
  );
}

function ReconcileSheet({ account, balance, today, onClose }: { account: Account; balance: number; today: string; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const liability = isLiability(account);
  const appValue = liability ? debtOf(balance) : balance;
  const [bankValue, setBankValue] = useState(appValue);
  const [error, setError] = useState<string | null>(null);
  const difference = liability ? -(bankValue - appValue) : bankValue - appValue;

  const confirm = async () => {
    try {
      await reconcileAccount(db, account.id, today, liability ? -bankValue : bankValue);
      toast(difference === 0 ? 'Cuenta conciliada' : 'Cuenta conciliada con ajuste');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo conciliar');
    }
  };

  return (
    <Sheet open onClose={onClose} title={`Conciliar ${account.name}`}>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Abre la app de tu banco y escribe {liability ? 'la deuda total que te muestra' : 'el saldo que te muestra'} hoy.
      </p>
      <MoneyInput label={liability ? 'Deuda según el banco' : 'Saldo según el banco'} value={bankValue} onChange={setBankValue} />
      <Card className="space-y-1.5">
        <div className="flex justify-between text-sm"><span>En esta app</span><Amount value={appValue} /></div>
        <div className="flex justify-between text-sm"><span>En el banco</span><Amount value={bankValue} /></div>
        <div className="flex justify-between border-t border-sky-100 pt-1.5 font-semibold dark:border-ink-700">
          <span>Diferencia</span>
          <Amount value={bankValue - appValue} tone={bankValue === appValue ? 'positive' : 'negative'} />
        </div>
      </Card>
      {difference !== 0 && (
        <Notice tone="warning">
          Se creará un ajuste de <Amount value={difference} /> que {difference > 0 ? 'suma a' : 'resta de'} Por Asignar.
          Si te falta registrar un movimiento, mejor regístralo primero.
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <Button className="w-full" onClick={confirm}>{difference === 0 ? 'Todo cuadra: conciliar' : 'Conciliar y crear ajuste'}</Button>
    </Sheet>
  );
}

function AccountSettingsSheet({ account, onClose }: { account: Account; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [name, setName] = useState(account.name);
  const [rate, setRate] = useState<number | null>(account.rateEA ?? null);
  const [limit, setLimit] = useState(account.creditLimit ?? 0);
  const [statementDay, setStatementDay] = useState(account.statementDay ?? 0);
  const [dueDay, setDueDay] = useState(account.dueDay ?? 0);
  const [installments, setInstallments] = useState(account.installmentsRemaining ?? 0);
  const [installmentAmount, setInstallmentAmount] = useState(account.installmentAmount ?? 0);
  const [lender, setLender] = useState(account.lender ?? '');
  const [monthlyRate, setMonthlyRate] = useState<number | null>(account.monthlyRate ?? null);
  const [principal, setPrincipal] = useState(account.principal ?? 0);
  const [error, setError] = useState<string | null>(null);
  const card = account.type === 'credit_card';
  const addi = account.type === 'installment';
  const loan = account.type === 'loan';

  const toggleArchive = async () => {
    setError(null);
    try {
      await setAccountArchived(db, account.id, !account.closed);
      toast(account.closed ? 'Cuenta reactivada' : 'Cuenta archivada');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar');
    }
  };

  const save = async () => {
    try {
      await updateAccountSettings(db, account.id, {
        name,
        ...(!card && !addi && !loan ? { rateEA: rate ?? undefined } : {}),
        ...(card ? { creditLimit: limit, statementDay: statementDay || undefined } : {}),
        ...(card || addi || loan ? { dueDay: dueDay || undefined } : {}),
        ...(addi ? { installmentsRemaining: installments, installmentAmount } : {}),
        ...(loan ? { lender, monthlyRate: monthlyRate ?? Number.NaN, principal, installmentAmount } : {}),
      });
      toast('Cuenta actualizada');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    }
  };

  return (
    <Sheet open onClose={onClose} title="Ajustes de la cuenta">
      <TextInput label="Nombre" value={name} onChange={setName} />
      {!card && !addi && !loan && <PercentInput label="Tasa de rendimiento (opcional)" value={rate} onChange={setRate} />}
      {loan && <TextInput label="Entidad o persona" value={lender} onChange={setLender} />}
      {loan && (
        <PercentInput label="Tasa de interés mensual" suffix="% mensual" value={monthlyRate} onChange={setMonthlyRate}
          hint={monthlyRate !== null && Number.isFinite(monthlyRate) ? `Equivale a ${formatPercent(monthlyToEA(monthlyRate))} E.A.` : undefined} />
      )}
      {loan && <MoneyInput label="Monto prestado (capital original)" value={principal} onChange={setPrincipal} />}
      {loan && <MoneyInput label="Valor de la cuota" value={installmentAmount} onChange={setInstallmentAmount} />}
      {card && <MoneyInput label="Cupo total" value={limit} onChange={setLimit} />}
      {card && <NumberInput label="Día de corte" value={statementDay} max={31} onChange={setStatementDay} />}
      {(card || addi || loan) && <NumberInput label="Día límite de pago" value={dueDay} max={31} onChange={setDueDay} />}
      {addi && <NumberInput label="Cuotas restantes" value={installments} max={99} onChange={setInstallments} />}
      {addi && <MoneyInput label="Valor de la cuota" value={installmentAmount} onChange={setInstallmentAmount} />}
      {error && <Notice tone="error">{error}</Notice>}
      <Button className="w-full" onClick={save}>Guardar</Button>
      <div className="space-y-2 border-t border-sky-100 pt-4 dark:border-ink-700">
        <Button variant="ghost" className="w-full" onClick={toggleArchive}>{account.closed ? 'Reactivar cuenta' : 'Archivar cuenta'}</Button>
        {!account.closed && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Archivar la oculta de tus listas y del registro rápido; su historial se conserva. Solo se puede con saldo en $ 0.
          </p>
        )}
      </div>
    </Sheet>
  );
}

function StatementSheet({ account, today, onClose }: { account: Account; today: string; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [cutoffDate, setCutoff] = useState(today);
  const [dueDate, setDue] = useState(today);
  const [total, setTotal] = useState(0);
  const [minimum, setMinimum] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const dateInput = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-600 dark:text-slate-300">{label}</span>
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} className="w-full min-h-12 rounded-2xl bg-sky-50 px-4 dark:bg-ink-900" />
    </label>
  );
  return (
    <Sheet open onClose={onClose} title={`Extracto ${account.name}`}>
      <p className="text-sm text-slate-600 dark:text-slate-300">Copia los datos del extracto que te envió el banco.</p>
      {dateInput('Fecha de corte', cutoffDate, setCutoff)}
      {dateInput('Fecha límite de pago', dueDate, setDue)}
      <MoneyInput label="Pago total" value={total} onChange={setTotal} />
      <MoneyInput label="Pago mínimo" value={minimum} onChange={setMinimum} />
      {error && <Notice tone="error">{error}</Notice>}
      <Button className="w-full" onClick={async () => {
        try {
          await addStatement(db, account.id, { cutoffDate, dueDate, totalPayment: total, minimumPayment: minimum });
          toast('Extracto guardado');
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'No se pudo guardar');
        }
      }}>Guardar extracto</Button>
    </Sheet>
  );
}
