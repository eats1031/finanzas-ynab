import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import type { CreditView, DepositView } from '../../../domain/accounts/overview';
import { formatPercent } from '../../../domain/interest/effectiveAnnual';
import { monthlyToEA } from '../../../domain/loans/loans';
import { todayInBogota } from '../../../domain/dates';
import { loadAccountsOverview } from '../../../data/repositories/accountsRepo';
import { Amount, Card, cx, ProgressBar } from '../../components/ui';
import { useDb } from '../../db-context';
import { formatShortDate, inDays } from '../../format';
import { ScreenHeader } from '../../layout/ScreenHeader';

const INSTITUTION_DOT: Record<string, string> = {
  nu: 'bg-violet-400',
  nequi: 'bg-pink-400',
  davivienda: 'bg-red-400',
  addi: 'bg-sky-400',
  otro: 'bg-slate-400',
};

export function AccountsScreen({ today = todayInBogota() }: { today?: string }) {
  const db = useDb();
  const overview = useLiveQuery(() => loadAccountsOverview(db, today), [db, today]);
  const archived = useLiveQuery(async () => (await db.accounts.toArray()).filter((a) => a.closed).sort((a, b) => a.name.localeCompare(b.name)), [db]);
  if (!overview) return null;
  const { totals, totalYield } = overview;

  return (
    <>
      <ScreenHeader title="Cuentas" action={
        <Link to="/cuentas/nueva" className="ml-2 inline-flex min-h-10 items-center rounded-full bg-sky-100 px-4 text-sm font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
          + Agregar cuenta, tarjeta o crédito
        </Link>
      } />
      <div className="space-y-5 px-5">
        <Card className="bg-gradient-to-br from-sky-100 to-mint-100 ring-sky-200 dark:from-sky-950 dark:to-mint-950 dark:ring-sky-900">
          <p className="text-sm font-medium text-sky-800 dark:text-sky-200">Patrimonio neto</p>
          <Amount value={totals.netWorth} tone={totals.netWorth < 0 ? 'negative' : 'neutral'}
            className="mt-1 block text-4xl font-bold tracking-tight" />
          <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-slate-600 dark:text-slate-400">Efectivo y ahorro</p>
              <Amount value={totals.cash} className="font-semibold" />
            </div>
            <div>
              <p className="text-slate-600 dark:text-slate-400">Deudas</p>
              <Amount value={totals.debt} tone={totals.debt > 0 ? 'negative' : 'neutral'} className="font-semibold" />
            </div>
          </div>
          {totalYield.monthly > 0 && (
            <p className="mt-3 text-sm text-mint-800 dark:text-mint-300">
              Rendimiento estimado: <Amount value={totalYield.monthly} tone="positive" className="font-semibold" /> al mes
            </p>
          )}
        </Card>

        <section className="space-y-3">
          <h2 className="px-1 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Efectivo y ahorro</h2>
          {overview.deposits.map((d) => <DepositCard key={d.account.id} view={d} />)}
          <p className="px-1 text-xs text-slate-500 dark:text-slate-400">Toca una cuenta para ver sus movimientos o conciliarla.</p>
        </section>

        {overview.credits.length > 0 && (
          <section className="space-y-3">
            <h2 className="px-1 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Tarjetas y créditos</h2>
            {overview.credits.map((c) => <CreditCard key={c.account.id} view={c} />)}
          </section>
        )}

        {archived && archived.length > 0 && (
          <details className="rounded-3xl px-1 pb-4">
            <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Archivadas ({archived.length})
            </summary>
            <ul className="space-y-1 pt-1">
              {archived.map((a) => (
                <li key={a.id}><Link to={`/cuentas/${a.id}`} className="block min-h-10 py-2 text-slate-600 dark:text-slate-300">{a.name}</Link></li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </>
  );
}

function RateChip({ view }: { view: DepositView }) {
  if (view.account.rateEA === undefined || !view.yield) return null;
  return (
    <p className="text-xs text-mint-700 dark:text-mint-300">
      {formatPercent(view.account.rateEA)} E.A. · ≈ <Amount value={view.yield.monthly} /> /mes
    </p>
  );
}

function DepositCard({ view }: { view: DepositView }) {
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={cx('h-2.5 w-2.5 rounded-full', INSTITUTION_DOT[view.account.institution])} />
          <div>
            <Link to={`/cuentas/${view.account.id}`} className="font-semibold underline-offset-2 active:underline">{view.account.name}</Link>
            <RateChip view={view} />
          </div>
        </div>
        <Amount value={view.balance} className="text-lg font-semibold" />
      </div>
      {view.pockets.length > 0 && (
        <div className="space-y-2 border-t border-sky-100 pt-3 dark:border-ink-700">
          {view.pockets.map((p) => (
            <div key={p.account.id} className="flex items-start justify-between gap-3 pl-5">
              <div>
                <Link to={`/cuentas/${p.account.id}`} className="text-sm">{p.account.name}</Link>
                <RateChip view={p} />
              </div>
              <Amount value={p.balance} className="text-sm font-medium" />
            </div>
          ))}
          <div className="flex justify-between pl-5 text-sm text-slate-500 dark:text-slate-400">
            <span>Total</span>
            <Amount value={view.groupTotal} />
          </div>
        </div>
      )}
    </Card>
  );
}

const LEVEL_TONE = { ok: 'mint', warning: 'amber', high: 'coral', over: 'coral' } as const;

function CreditCard({ view }: { view: CreditView }) {
  const { account, debt, utilization } = view;
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={cx('h-2.5 w-2.5 rounded-full', INSTITUTION_DOT[account.institution])} />
          <div>
            <Link to={`/cuentas/${account.id}`} className="font-semibold">{account.name}</Link>
            {account.type === 'loan' && account.monthlyRate !== undefined && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {account.lenderType === 'person' ? 'Persona · ' : ''}{formatPercent(account.monthlyRate)} mensual · {formatPercent(monthlyToEA(account.monthlyRate))} E.A.
              </p>
            )}
          </div>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500 dark:text-slate-400">Deuda</p>
          <Amount value={debt} tone={debt > 0 ? 'negative' : 'neutral'} className="text-lg font-semibold" />
        </div>
      </div>
      {utilization && utilization.ratio !== null && account.creditLimit !== undefined && (
        <div className="space-y-1.5">
          <ProgressBar ratio={utilization.ratio} tone={LEVEL_TONE[utilization.level]} />
          <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{Math.round(utilization.ratio * 100)} % del cupo usado</span>
            <span>Disponible <Amount value={utilization.available} /></span>
          </div>
        </div>
      )}
      {account.type === 'installment' && account.installmentsRemaining !== undefined && account.installmentAmount !== undefined && debt > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {account.installmentsRemaining} cuotas de <Amount value={account.installmentAmount} />
        </p>
      )}
      {account.type === 'loan' && account.installmentAmount !== undefined && debt > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-300">Cuota de <Amount value={account.installmentAmount} /></p>
      )}
      {account.type === 'loan' && debt === 0 && account.principal !== undefined && (
        <p className="text-sm text-mint-700 dark:text-mint-300">Capital cubierto</p>
      )}
      {(view.nextStatementDate || view.nextDueDate) && (
        <div className="flex gap-4 text-sm">
          {view.nextStatementDate && (
            <p><span className="text-slate-500 dark:text-slate-400">Corte </span>{formatShortDate(view.nextStatementDate)}</p>
          )}
          {view.nextDueDate && view.daysToDue !== null && (
            <p className={cx(view.daysToDue <= 3 && debt > 0 && 'font-semibold text-coral-600 dark:text-coral-400')}>
              <span className="font-normal text-slate-500 dark:text-slate-400">Pago </span>
              {formatShortDate(view.nextDueDate)} ({inDays(view.daysToDue)})
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
