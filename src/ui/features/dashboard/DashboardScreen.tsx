import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { loadDashboard } from '../../../application/dashboard';
import type { AlertSeverity } from '../../../domain/analytics/analytics';
import { todayInBogota } from '../../../domain/dates';
import { Amount, Card, cx, ProgressBar } from '../../components/ui';
import { useDb } from '../../db-context';
import { formatShortDate, inDays } from '../../format';
import { ScreenHeader } from '../../layout/ScreenHeader';
import { CashFlowChart } from './CashFlowChart';

const SEVERITY: Record<AlertSeverity, { label: string; icon: string; style: string }> = {
  critical: { label: 'Urgente', icon: '⚠︎', style: 'bg-coral-100 text-coral-600 ring-coral-300 dark:bg-coral-900/50 dark:text-coral-300 dark:ring-coral-900' },
  warning: { label: 'Atención', icon: '!', style: 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-100 dark:ring-amber-900' },
  info: { label: 'Aviso', icon: 'i', style: 'bg-sky-50 text-sky-900 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-100 dark:ring-sky-900' },
};
const LEVEL_TONE = { ok: 'mint', warning: 'amber', high: 'coral', over: 'coral' } as const;

function SectionTitle({ children }: { children: string }) {
  return <h2 className="px-1 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{children}</h2>;
}

export function DashboardScreen({ today = todayInBogota() }: { today?: string }) {
  const db = useDb();
  const d = useLiveQuery(() => loadDashboard(db, today), [db, today]);
  if (!d) return null;
  const thisMonth = d.history.at(-1)!;
  const interest30 = d.costs30.byType.interest;
  // el aviso de respaldo ya aparece en la franja superior de todas las pantallas
  const alerts = d.alerts.filter((a) => a.id !== 'backup');

  return (
    <>
      <ScreenHeader title="Análisis" />
      <div className="space-y-5 px-5">
        {alerts.length > 0 && (
          <section className="space-y-2" aria-label="Alertas">
            {alerts.map((a) => (
              <div key={a.id} className={cx('flex gap-3 rounded-2xl p-3 text-sm ring-1', SEVERITY[a.severity].style)}>
                <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-current/15 text-xs font-bold">{SEVERITY[a.severity].icon}</span>
                <p><span className="font-semibold">{SEVERITY[a.severity].label}: </span>{a.message}</p>
              </div>
            ))}
          </section>
        )}

        <Card className="bg-gradient-to-br from-sky-100 to-mint-100 ring-sky-200 dark:from-sky-950 dark:to-mint-950 dark:ring-sky-900">
          <p className="text-sm font-medium text-sky-800 dark:text-sky-200">Patrimonio neto</p>
          <Amount value={d.totals.netWorth} tone={d.totals.netWorth < 0 ? 'negative' : 'neutral'} className="block text-4xl font-bold tracking-tight" />
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Efectivo y Cajitas <Amount value={d.totals.cash} /> − deudas <Amount value={d.totals.debt} />
          </p>
        </Card>

        <section className="space-y-3">
          <SectionTitle>Flujo de caja</SectionTitle>
          <Card className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Neto este mes</p>
                <Amount value={thisMonth.net} tone="auto" className="text-2xl font-bold" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Tasa de ahorro</p>
                <p className="text-2xl font-bold">{thisMonth.savingsRate === null ? '—' : `${Math.round(thisMonth.savingsRate * 100)} %`}</p>
              </div>
            </div>
            <CashFlowChart history={d.history} />
            <p className="text-xs text-slate-500 dark:text-slate-400">No incluye transferencias entre tus cuentas ni pagos de tarjetas.</p>
          </Card>
        </section>

        <section className="space-y-3">
          <SectionTitle>Respaldo de tu efectivo</SectionTitle>
          <Card className="flex items-center gap-4">
            <div className="text-center">
              <p className="text-4xl font-bold text-mint-700 dark:text-mint-300">{d.buffer.days ?? '—'}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">días</p>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {d.buffer.days === null
                ? 'Cuando registres gastos te diré cuántos días cubre tu efectivo.'
                : <>Con <Amount value={d.buffer.liquidCash} /> cubres unos {(d.buffer.days / 30).toFixed(1).replace('.', ',')} meses al ritmo de <Amount value={d.buffer.averageDailySpending} /> diarios.{d.buffer.preliminary && ' Es un estimado inicial: se vuelve preciso con 2 a 3 meses de registros.'}</>}
            </p>
          </Card>
        </section>

        <section className="space-y-3">
          <SectionTitle>Ejecución del presupuesto</SectionTitle>
          <Card className="space-y-4">
            {d.execution.length === 0 && <p className="text-sm text-slate-500">Asigna dinero a tus categorías para ver su ejecución.</p>}
            {d.execution.map((e) => (
              <div key={e.category.id} className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <span className="font-medium">{e.category.name}</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    <Amount value={e.spent} /> de <Amount value={e.spent + e.available} />
                  </span>
                </div>
                <ProgressBar ratio={e.ratio ?? 1} tone={e.available < 0 ? 'coral' : (e.ratio ?? 0) > 0.85 ? 'amber' : 'mint'} />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Disponible <Amount value={e.available} tone={e.available < 0 ? 'negative' : 'neutral'} />
                </p>
              </div>
            ))}
          </Card>
        </section>

        {d.credit.length > 0 && (
          <section className="space-y-3">
            <SectionTitle>Salud de crédito</SectionTitle>
            {d.credit.map((c) => (
              <Card key={c.account.id} className="space-y-2.5">
                <div className="flex items-baseline justify-between">
                  <Link to={`/cuentas/${c.account.id}`} className="font-semibold">{c.account.name}</Link>
                  <span className="text-sm">Deuda <Amount value={c.debt} tone={c.debt > 0 ? 'negative' : 'neutral'} className="font-semibold" /></span>
                </div>
                {c.utilization !== null && (
                  <>
                    <ProgressBar ratio={c.utilization} tone={LEVEL_TONE[c.level]} />
                    <p className="text-xs text-slate-500 dark:text-slate-400">{Math.round(c.utilization * 100)} % del cupo de <Amount value={c.limit ?? 0} /></p>
                  </>
                )}
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <p><span className="text-slate-500 dark:text-slate-400">Reservado </span><Amount value={c.reserved} tone="positive" /></p>
                  <p><span className="text-slate-500 dark:text-slate-400">Sin respaldo </span><Amount value={c.unbacked} className={c.unbacked > 0 ? 'text-amber-700 dark:text-amber-300' : ''} /></p>
                </div>
                {c.nextDueDate && c.daysToDue !== null && (
                  <p className="text-sm">
                    <span className="text-slate-500 dark:text-slate-400">Próximo pago </span>
                    {formatShortDate(c.nextDueDate)} ({inDays(c.daysToDue)})
                    {c.statement && <> · total <Amount value={c.statement.totalPayment} />, mínimo <Amount value={c.statement.minimumPayment} /></>}
                    {!c.statement && c.account.type === 'installment' && c.account.installmentAmount !== undefined && <> · cuota <Amount value={c.account.installmentAmount} /></>}
                  </p>
                )}
                {c.nextStatementDate && <p className="text-xs text-slate-500 dark:text-slate-400">Próximo corte {formatShortDate(c.nextStatementDate)}</p>}
              </Card>
            ))}
          </section>
        )}

        <section className="space-y-3">
          <SectionTitle>Rendimientos vs. costos</SectionTitle>
          <Card className="space-y-2 text-sm">
            <div className="flex justify-between"><span>Rendimiento estimado al mes</span><Amount value={d.monthlyYield.monthly} tone="positive" className="font-semibold" /></div>
            <div className="flex justify-between"><span>Intereses pagados (30 días)</span><Amount value={interest30} className={interest30 > 0 ? 'font-semibold text-coral-600 dark:text-coral-400' : 'font-semibold'} /></div>
            <div className="flex justify-between border-t border-sky-100 pt-2 font-semibold dark:border-ink-700">
              <span>Balance</span><Amount value={d.monthlyYield.monthly - interest30} tone="auto" />
            </div>
            <p className="pt-1 text-xs text-slate-500 dark:text-slate-400">
              Otros costos en 30 días: cuotas de manejo <Amount value={d.costs30.byType.handling_fee} />, seguros <Amount value={d.costs30.byType.insurance} />, 4x1000 <Amount value={d.costs30.byType.gmf} />.
            </p>
          </Card>
        </section>
      </div>
    </>
  );
}
