import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { addStatement, updateAccountSettings } from '../../../application/accounts';
import { reconcileAccount } from '../../../application/transactions';
import { debtOf, isLiability } from '../../../domain/accounts/balances';
import { todayInBogota } from '../../../domain/dates';
import type { Account } from '../../../domain/types';
import { getBalances } from '../../../data/repositories/accountsRepo';
import { Sheet, useToast } from '../../components/overlay';
import { Amount, Button, Card, MoneyInput, Notice, NumberInput, PercentInput, TextInput } from '../../components/ui';
import { useDb } from '../../db-context';
import { formatLongDate } from '../../format';
import { TransactionList } from '../transactions/TransactionList';

export function AccountDetail({ today = todayInBogota() }: { today?: string }) {
  const { id = '' } = useParams();
  const db = useDb();
  const [reconciling, setReconciling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [addingStatement, setAddingStatement] = useState(false);
  const data = useLiveQuery(async () => ({
    account: await db.accounts.get(id),
    balance: (await getBalances(db)).get(id) ?? 0,
    last: await db.reconciliations.where('accountId').equals(id).reverse().sortBy('date'),
  }), [db, id]);
  if (!data) return null;
  if (!data.account) return <p className="p-5">La cuenta no existe.</p>;
  const { account, balance } = data;
  const liability = isLiability(account);
  const lastReconciled = data.last[0];

  return (
    <>
      <header className="space-y-1 px-5 pb-4 pt-4">
        <Link to="/cuentas" className="inline-block min-h-10 py-2 text-sky-700 dark:text-sky-300">‹ Cuentas</Link>
        <h1 className="text-3xl font-bold tracking-tight">{account.name}</h1>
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
          <Button variant="secondary" className="w-full" onClick={() => setReconciling(true)}>Conciliar con el banco</Button>
          {account.type === 'credit_card' && (
            <Button variant="secondary" className="w-full" onClick={() => setAddingStatement(true)}>Registrar extracto</Button>
          )}
          <Button variant="ghost" className="w-full" onClick={() => setEditing(true)}>Ajustes de la cuenta</Button>
        </Card>
        <TransactionList filter={{ accountId: account.id }} emptyText="Esta cuenta no tiene movimientos." />
      </div>
      {reconciling && <ReconcileSheet account={account} balance={balance} today={today} onClose={() => setReconciling(false)} />}
      {editing && <AccountSettingsSheet account={account} onClose={() => setEditing(false)} />}
      {addingStatement && <StatementSheet account={account} today={today} onClose={() => setAddingStatement(false)} />}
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
  const [error, setError] = useState<string | null>(null);
  const card = account.type === 'credit_card';
  const addi = account.type === 'installment';

  const save = async () => {
    try {
      await updateAccountSettings(db, account.id, {
        name,
        ...(!card && !addi ? { rateEA: rate ?? undefined } : {}),
        ...(card ? { creditLimit: limit, statementDay: statementDay || undefined } : {}),
        ...(card || addi ? { dueDay: dueDay || undefined } : {}),
        ...(addi ? { installmentsRemaining: installments, installmentAmount } : {}),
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
      {!card && !addi && <PercentInput label="Tasa de rendimiento (opcional)" value={rate} onChange={setRate} />}
      {card && <MoneyInput label="Cupo total" value={limit} onChange={setLimit} />}
      {card && <NumberInput label="Día de corte" value={statementDay} max={31} onChange={setStatementDay} />}
      {(card || addi) && <NumberInput label="Día límite de pago" value={dueDay} max={31} onChange={setDueDay} />}
      {addi && <NumberInput label="Cuotas restantes" value={installments} max={99} onChange={setInstallments} />}
      {addi && <MoneyInput label="Valor de la cuota" value={installmentAmount} onChange={setInstallmentAmount} />}
      {error && <Notice tone="error">{error}</Notice>}
      <Button className="w-full" onClick={save}>Guardar</Button>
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
