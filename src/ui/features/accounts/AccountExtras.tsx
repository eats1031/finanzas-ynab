import { useState } from 'react';
import { applyYieldUpdate, recordLoanPayment } from '../../../application/accounts';
import { saveDraft } from '../../../application/transactions';
import { isLiability } from '../../../domain/accounts/balances';
import { formatPercent } from '../../../domain/interest/effectiveAnnual';
import { loanSummary } from '../../../domain/loans/loans';
import { formatCOP } from '../../../domain/money';
import { planYieldUpdate, yieldHistory } from '../../../domain/yield/dailyYield';
import type { Account, Transaction } from '../../../domain/types';
import { Select, Sheet, useToast } from '../../components/overlay';
import { Amount, Button, Card, MoneyInput, Notice, Toggle } from '../../components/ui';
import { useDb } from '../../db-context';
import { formatShortDate, inDays } from '../../format';
import { daysBetween, nextDayOfMonth } from '../../../domain/dates';

function Row({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className={strong ? 'flex justify-between border-t border-sky-100 pt-1.5 font-semibold dark:border-ink-700' : 'flex justify-between text-sm'}>
      <span className={strong ? '' : 'text-slate-600 dark:text-slate-300'}>{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

/* ───────────── Créditos ───────────── */

export function LoanSummaryCard({ account, balance, transactions, today }: {
  account: Account; balance: number; transactions: readonly Transaction[]; today: string;
}) {
  const s = loanSummary(account, balance, transactions);
  const nextDue = account.dueDay ? nextDayOfMonth(today, account.dueDay) : null;
  const capitalRatio = s.principal > 0 ? Math.min(1, s.capitalPaid / s.principal) : 0;
  return (
    <Card className="space-y-3" >
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Capital vs. intereses</h2>
        {account.lender && <span className="text-sm text-slate-500 dark:text-slate-400">{account.lender}</span>}
      </div>
      {s.capitalCovered && (
        <Notice tone="info">
          <strong>En teoría ya pagaste el capital de la deuda</strong> (<Amount value={s.principal} />).
          Desde aquí, lo que pagues se cuenta como intereses y costo financiero.
        </Notice>
      )}
      <div role="img" aria-label={`Capital pagado ${Math.round(capitalRatio * 100)} %`}
        className="h-2.5 overflow-hidden rounded-full bg-sky-100 dark:bg-ink-700">
        <div className="h-full rounded-full bg-mint-500" style={{ width: `${capitalRatio * 100}%` }} />
      </div>
      <div className="space-y-1.5">
        <Row label="Monto prestado"><Amount value={s.principal} /></Row>
        <Row label="Capital pagado"><Amount value={s.capitalPaid} tone="positive" /></Row>
        <Row label="Intereses pagados"><Amount value={s.interestPaid} tone={s.interestPaid > 0 ? 'negative' : 'neutral'} /></Row>
        <Row label="Total pagado" strong><Amount value={s.totalPaid} /></Row>
      </div>
      <div className="space-y-1.5 border-t border-sky-100 pt-3 dark:border-ink-700">
        {s.monthlyRate !== null && s.ea !== null && (
          <Row label="Tasa">{formatPercent(s.monthlyRate)} mensual · {formatPercent(s.ea)} E.A.</Row>
        )}
        {account.installmentAmount !== undefined && <Row label="Cuota estimada"><Amount value={account.installmentAmount} /></Row>}
        {nextDue && <Row label="Próximo pago">{formatShortDate(nextDue)} ({inDays(daysBetween(today, nextDue))})</Row>}
        {s.monthlyInterestEstimate !== null && s.debt > 0 && (
          <Row label="Interés de un mes sobre la deuda"><Amount value={s.monthlyInterestEstimate} /></Row>
        )}
        {s.installmentsLeft !== null && s.debt > 0 && <Row label="Cuotas estimadas restantes">≈ {s.installmentsLeft}</Row>}
        {s.installmentsLeft === null && s.debt > 0 && s.monthlyRate !== null && account.installmentAmount !== undefined && (
          <Notice tone="warning">La cuota no alcanza a cubrir los intereses del mes: la deuda no bajaría.</Notice>
        )}
      </div>
    </Card>
  );
}

export function LoanPaymentSheet({ account, balance, payers, today, onClose }: {
  account: Account; balance: number; payers: Account[]; today: string; onClose: () => void;
}) {
  const db = useDb();
  const toast = useToast();
  const [fromId, setFromId] = useState(payers[0]?.id ?? '');
  const [amount, setAmount] = useState(account.installmentAmount ?? 0);
  const [date, setDate] = useState(today);
  const [manual, setManual] = useState(false);
  const [capital, setCapital] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const debt = Math.max(0, -balance);
  const autoCapital = Math.min(amount, debt);
  const shownCapital = manual ? capital : autoCapital;

  const save = async () => {
    setError(null);
    try {
      const r = await recordLoanPayment(db, {
        loanId: account.id, fromAccountId: fromId, amount, date,
        ...(manual ? { split: { capital, interest: amount - capital } } : {}),
      });
      toast(r.capitalJustCovered ? '¡Cubriste el capital de la deuda!' : `Pago de ${formatCOP(amount)} registrado`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar');
    }
  };

  return (
    <Sheet open onClose={onClose} title="Registrar pago de cuota">
      {payers.length === 0 ? <Notice tone="warning">No tienes cuentas de ahorro activas para pagar.</Notice> : (
        <Select label="Pagaste desde" value={fromId} onChange={setFromId} options={payers.map((p) => ({ value: p.id, label: p.name }))} />
      )}
      <MoneyInput label="Valor pagado" value={amount} onChange={setAmount} />
      <label className="block space-y-1">
        <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Fecha</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full min-h-12 rounded-2xl bg-white px-4 ring-1 ring-sky-100 dark:bg-ink-800 dark:ring-ink-700" />
      </label>
      <Toggle label="El banco me dio la división capital / intereses" checked={manual} onChange={(v) => { setManual(v); setCapital(autoCapital); }} />
      {manual && <MoneyInput label="Parte que fue a capital" value={capital} onChange={setCapital} hint="El resto se registra como intereses." />}
      <Card className="space-y-1.5">
        <Row label="A capital"><Amount value={shownCapital} tone="positive" /></Row>
        <Row label="Intereses / costo financiero"><Amount value={Math.max(0, amount - shownCapital)} /></Row>
        <Row label="Deuda después del pago" strong><Amount value={Math.max(0, debt - shownCapital)} /></Row>
      </Card>
      {!manual && debt === 0 && (
        <Notice tone="info">Ya cubriste el capital: este pago se registra completo como intereses.</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <Button className="w-full" onClick={save} disabled={!fromId || amount <= 0}>Registrar pago</Button>
    </Sheet>
  );
}

/* ───────────── Cajitas ───────────── */

export function PocketMoveSheet({ pocket, parent, direction, today, onClose }: {
  pocket: Account; parent: Account; direction: 'in' | 'out'; today: string; onClose: () => void;
}) {
  const db = useDb();
  const toast = useToast();
  const [amount, setAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const into = direction === 'in';
  const save = async () => {
    try {
      await saveDraft(db, {
        kind: 'transfer', amount, date: today,
        fromAccountId: into ? parent.id : pocket.id, toAccountId: into ? pocket.id : parent.id,
        memo: into ? `Entrada a ${pocket.name}` : `Salida de ${pocket.name}`,
      }, {});
      toast(`${into ? 'Entrada' : 'Salida'} de ${formatCOP(amount)} registrada`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    }
  };
  return (
    <Sheet open onClose={onClose} title={into ? `Entrada a ${pocket.name}` : `Salida de ${pocket.name}`}>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {into ? `Pasa dinero de ${parent.name} a la Cajita.` : `Devuelve dinero de la Cajita a ${parent.name}.`} Es un movimiento interno: no es ingreso ni gasto.
      </p>
      <MoneyInput label="Monto" value={amount} onChange={setAmount} />
      {error && <Notice tone="error">{error}</Notice>}
      <Button className="w-full" onClick={save} disabled={amount <= 0}>Guardar {into ? 'entrada' : 'salida'}</Button>
    </Sheet>
  );
}

export function YieldUpdateSheet({ account, transactions, today, onClose }: {
  account: Account; transactions: readonly Transaction[]; today: string; onClose: () => void;
}) {
  const db = useDb();
  const toast = useToast();
  const initial = planYieldUpdate(transactions, today, 0).expectedBalance;
  const [real, setReal] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const plan = planYieldUpdate(transactions, today, real);

  const confirm = async () => {
    setError(null);
    try {
      const r = await applyYieldUpdate(db, account.id, real, today);
      if (r.outcome === 'yield') toast(`¡Listo! Hoy te pagaron ${formatCOP(r.difference)} de rendimientos`);
      else toast('Todo cuadra: sin rendimiento nuevo');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo actualizar');
    }
  };

  return (
    <Sheet open onClose={onClose} title="Actualizar saldo de hoy">
      <p className="text-sm text-slate-600 dark:text-slate-300">Abre tu banco y escribe el saldo que ves hoy en {account.name}.</p>
      <MoneyInput label="Saldo real de hoy" value={real} onChange={setReal} />
      <Card className="space-y-1.5">
        <Row label="Saldo anterior"><Amount value={plan.previousBalance} /></Row>
        <Row label="+ Entradas de hoy"><Amount value={plan.inflowsToday} /></Row>
        <Row label="− Salidas de hoy"><Amount value={plan.outflowsToday} /></Row>
        <Row label="Saldo esperado" strong><Amount value={plan.expectedBalance} /></Row>
        <Row label={plan.outcome === 'yield' ? 'Rendimiento de hoy' : 'Diferencia'} strong>
          <Amount value={plan.difference} tone={plan.outcome === 'yield' ? 'positive' : plan.outcome === 'missing' ? 'negative' : 'neutral'} />
        </Row>
      </Card>
      {plan.outcome === 'yield' && (
        <Notice tone="info">Se registrará como rendimiento real (aparte de tu sueldo y transferencias) y entrará a Por Asignar.</Notice>
      )}
      {plan.outcome === 'missing' && (
        <Notice tone="warning">
          El banco muestra menos de lo esperado. Probablemente falta registrar una salida o un gasto. Regístralo y vuelve a intentarlo,
          o usa “Conciliar con el banco” si quieres ajustar.
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <Button className="w-full" onClick={confirm} disabled={plan.outcome === 'missing'}>
        {plan.outcome === 'yield' ? `Registrar ${formatCOP(plan.difference)} de rendimiento` : 'Confirmar saldo'}
      </Button>
    </Sheet>
  );
}

export function YieldHistoryCard({ account, transactions, today }: { account: Account; transactions: readonly Transaction[]; today: string }) {
  const h = yieldHistory(transactions, today, new Set([account.id]));
  if (h.entries.length === 0) return null;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Rendimientos reales</h2>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div><p className="text-xs text-slate-500 dark:text-slate-400">Este mes</p><Amount value={h.thisMonth} tone="positive" className="font-semibold" /></div>
        <div><p className="text-xs text-slate-500 dark:text-slate-400">30 días</p><Amount value={h.last30Days} tone="positive" className="font-semibold" /></div>
        <div><p className="text-xs text-slate-500 dark:text-slate-400">Total</p><Amount value={h.total} tone="positive" className="font-semibold" /></div>
      </div>
      <ul className="space-y-1 border-t border-sky-100 pt-2 text-sm dark:border-ink-700">
        {h.entries.slice(0, 5).map((t) => (
          <li key={t.id} className="flex justify-between"><span>{formatShortDate(t.date)}</span><Amount value={t.amount} tone="positive" /></li>
        ))}
      </ul>
    </Card>
  );
}

export const canPay = (a: Account) => !a.closed && !isLiability(a);
