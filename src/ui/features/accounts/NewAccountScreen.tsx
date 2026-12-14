import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createAccount } from '../../../application/accounts';
import { isLiability } from '../../../domain/accounts/balances';
import { NewAccountError, type NewAccountInput } from '../../../domain/accounts/newAccount';
import { todayInBogota } from '../../../domain/dates';
import { formatPercent } from '../../../domain/interest/effectiveAnnual';
import { monthlyToEA } from '../../../domain/loans/loans';
import type { Institution, LenderType } from '../../../domain/types';
import { Segmented, Select, useToast } from '../../components/overlay';
import { Button, Card, MoneyInput, Notice, NumberInput, PercentInput, TextInput } from '../../components/ui';
import { useDb } from '../../db-context';

type Kind = NewAccountInput['kind'];

const KINDS: Array<[Kind, string]> = [['deposit', 'Ahorro'], ['pocket', 'Cajita'], ['credit_card', 'Tarjeta'], ['loan', 'Crédito']];

const INSTITUTIONS: Array<{ value: Institution; label: string }> = [
  { value: 'nu', label: 'Nu' },
  { value: 'nequi', label: 'Nequi' },
  { value: 'davivienda', label: 'Davivienda' },
  { value: 'otro', label: 'Otra entidad' },
];

/** Agregar una cuenta, Cajita/bolsillo, tarjeta o crédito en cualquier momento. */
export function NewAccountScreen({ today = todayInBogota() }: { today?: string }) {
  const db = useDb();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const deposits = useLiveQuery(
    async () => (await db.accounts.toArray()).filter((a) => !a.closed && !isLiability(a) && a.type === 'deposit').sort((a, b) => a.sortOrder - b.sortOrder),
    [db],
  );

  const [kind, setKind] = useState<Kind>(() => (KINDS.some(([k]) => k === params.get('tipo')) ? (params.get('tipo') as Kind) : 'deposit'));
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState<Institution>('otro');
  const [parentId, setParentId] = useState('');
  const [balance, setBalance] = useState(0);
  const [rateEA, setRateEA] = useState<number | null>(null);
  const [creditLimit, setCreditLimit] = useState(0);
  const [debt, setDebt] = useState(0);
  const [statementDay, setStatementDay] = useState(0);
  const [dueDay, setDueDay] = useState(0);
  const [lender, setLender] = useState('');
  const [lenderType, setLenderType] = useState<LenderType>('entity');
  const [monthlyRate, setMonthlyRate] = useState<number | null>(null);
  const [principal, setPrincipal] = useState(0);
  const [pending, setPending] = useState<number | null>(null);
  const [installment, setInstallment] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  if (!deposits) return null;
  const parent = parentId || deposits[0]?.id || '';

  const build = (): NewAccountInput => {
    switch (kind) {
      case 'deposit': return { kind, name, institution, balance, rateEA };
      case 'pocket': return { kind, name, parentAccountId: parent, balance, rateEA };
      case 'credit_card': return { kind, name, institution, creditLimit, debt, statementDay, dueDay };
      case 'loan': return {
        kind, name, lender, lenderType, monthlyRate: monthlyRate ?? Number.NaN,
        principal, pendingBalance: pending ?? principal, installmentAmount: installment, dueDay,
      };
    }
  };

  const save = async () => {
    setError(null);
    setErrors({});
    try {
      const account = await createAccount(db, build(), today);
      toast(`${account.name} agregada`);
      navigate(`/cuentas/${account.id}`, { replace: true });
    } catch (e) {
      if (e instanceof NewAccountError) setErrors(Object.fromEntries(e.issues.map((i) => [i.path, i.message])));
      else setError(e instanceof Error ? e.message : 'No se pudo guardar');
    }
  };

  const nameField = (placeholder: string, label = 'Nombre') => (
    <TextInput label={label} value={name} onChange={setName} placeholder={placeholder} error={errors.name} />
  );

  return (
    <>
      <header className="space-y-1 px-5 pb-4 pt-4">
        <Link to="/cuentas" className="inline-block min-h-10 py-2 text-sky-700 dark:text-sky-300">‹ Cuentas</Link>
        <h1 className="text-3xl font-bold tracking-tight">Agregar</h1>
      </header>
      <div className="space-y-4 px-5">
        <Segmented label="Qué quieres agregar" value={kind} options={KINDS} onChange={(k) => { setKind(k); setErrors({}); }} />

        {kind === 'deposit' && (
          <Card className="space-y-4">
            {nameField('Ej. Bancolombia Ahorros, Daviplata')}
            <Select label="Entidad" value={institution} onChange={(v) => setInstitution(v as Institution)} options={INSTITUTIONS} />
            <MoneyInput label="Saldo de hoy" value={balance} onChange={setBalance} error={errors.balance}
              hint="Entra a Por Asignar para que lo repartas." />
            <PercentInput label="Rendimiento (opcional)" value={rateEA} onChange={setRateEA} error={errors.rateEA} />
          </Card>
        )}

        {kind === 'pocket' && (
          <Card className="space-y-4">
            {deposits.length === 0 ? (
              <Notice tone="warning">Primero agrega una cuenta de ahorro; las Cajitas viven dentro de una cuenta.</Notice>
            ) : (
              <Select label="Dentro de la cuenta" value={parent} onChange={setParentId}
                options={deposits.map((d) => ({ value: d.id, label: d.name }))} />
            )}
            {nameField('Ej. Viaje, Impuestos, Carro')}
            <MoneyInput label="Saldo de hoy" value={balance} onChange={setBalance} error={errors.balance} />
            <PercentInput label="Rendimiento (opcional)" value={rateEA} onChange={setRateEA} error={errors.rateEA}
              hint="Si lo dejas vacío usa la tasa de la cuenta principal." />
          </Card>
        )}

        {kind === 'credit_card' && (
          <Card className="space-y-4">
            {nameField('Ej. TC Bancolombia')}
            <Select label="Entidad" value={institution} onChange={(v) => setInstitution(v as Institution)} options={INSTITUTIONS} />
            <MoneyInput label="Cupo total" value={creditLimit} onChange={setCreditLimit} error={errors.creditLimit} />
            <MoneyInput label="Deuda actual" value={debt} onChange={setDebt} error={errors.debt} />
            <div className="grid grid-cols-2 gap-3">
              <NumberInput label="Día de corte" value={statementDay} max={31} onChange={setStatementDay} error={errors.statementDay} />
              <NumberInput label="Día de pago" value={dueDay} max={31} onChange={setDueDay} error={errors.dueDay} />
            </div>
          </Card>
        )}

        {kind === 'loan' && (
          <Card className="space-y-4">
            <Segmented label="Quién te prestó" value={lenderType} options={[['entity', 'Entidad'], ['person', 'Persona']]} onChange={setLenderType} />
            <TextInput label={lenderType === 'entity' ? 'Entidad' : 'Nombre de la persona'} value={lender} onChange={setLender}
              placeholder={lenderType === 'entity' ? 'Ej. Banco de Bogotá' : 'Ej. Tío Carlos'} error={errors.lender} />
            <PercentInput label="Tasa de interés mensual (NMV)" suffix="% mensual" value={monthlyRate} onChange={setMonthlyRate}
              error={errors.monthlyRate}
              hint={monthlyRate !== null && Number.isFinite(monthlyRate) ? `Equivale a ${formatPercent(monthlyToEA(monthlyRate))} E.A.` : 'Ej. 2,16. Si es sin intereses escribe 0.'} />
            <MoneyInput label="Monto prestado (capital original)" value={principal} onChange={setPrincipal} error={errors.principal} />
            <MoneyInput label="Saldo pendiente hoy" value={pending ?? principal} onChange={setPending} error={errors.pendingBalance}
              hint="Si es un crédito nuevo, es igual al monto prestado." />
            <MoneyInput label="Valor estimado de la cuota" value={installment} onChange={setInstallment} error={errors.installmentAmount} />
            <NumberInput label="Día de pago de la cuota" value={dueDay} max={31} onChange={setDueDay} error={errors.dueDay} />
            {nameField(lender ? `Crédito ${lender}` : 'Crédito …', 'Nombre (opcional)')}
          </Card>
        )}

        {error && <Notice tone="error">{error}</Notice>}
        {Object.keys(errors).length > 0 && <Notice tone="error">Revisa los campos marcados.</Notice>}
        <Button className="w-full" onClick={save} disabled={kind === 'pocket' && deposits.length === 0}>Guardar</Button>
        {(kind === 'credit_card' || kind === 'loan') && (
          <p className="pb-4 text-xs text-slate-500 dark:text-slate-400">
            Se crea su categoría “Disponible para pagar” en el presupuesto, igual que tus otras tarjetas.
          </p>
        )}
      </div>
    </>
  );
}
