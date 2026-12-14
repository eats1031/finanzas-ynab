import { useState } from 'react';
import type { CashFlow } from '../../../domain/analytics/analytics';
import { formatCOP } from '../../../domain/money';
import { Amount, cx } from '../../components/ui';
import { formatMonth } from '../../format';

/**
 * Barras agrupadas ingresos vs. egresos por mes (un solo eje, base en cero).
 * Colores validados para daltonismo: menta #43946a (ingresos) y azul cielo (egresos).
 * Tocar un mes muestra sus valores exactos (sirve como vista de tabla).
 */
export function CashFlowChart({ history }: { history: CashFlow[] }) {
  const [selected, setSelected] = useState(history.length - 1);
  const max = Math.max(1, ...history.flatMap((h) => [h.income, h.expenses]));
  const current = history[selected];
  const short = (m: string) => formatMonth(m).slice(0, 3);

  return (
    <div className="space-y-3">
      <div className="flex gap-4 text-xs text-slate-600 dark:text-slate-300">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#43946a]" />Ingresos</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#0284c7] dark:bg-[#0ea5e9]" />Egresos</span>
      </div>
      <div className="relative flex h-36 items-end gap-1 border-b border-slate-200 dark:border-ink-700" role="group" aria-label="Ingresos y egresos de los últimos 6 meses">
        {history.map((h, i) => (
          <button
            key={h.month}
            type="button"
            aria-label={`${formatMonth(h.month)}: ingresos ${formatCOP(h.income)}, egresos ${formatCOP(h.expenses)}`}
            aria-pressed={i === selected}
            onClick={() => setSelected(i)}
            className={cx('flex h-full flex-1 items-end justify-center gap-0.5 rounded-t-lg pt-1', i === selected && 'bg-sky-50 dark:bg-ink-700/60')}
          >
            <span className="w-3 rounded-t bg-[#43946a]" style={{ height: `${(h.income / max) * 100}%` }} />
            <span className="w-3 rounded-t bg-[#0284c7] dark:bg-[#0ea5e9]" style={{ height: `${(h.expenses / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        {history.map((h, i) => (
          <span key={h.month} className={cx('flex-1 text-center text-[11px] text-slate-500 dark:text-slate-400', i === selected && 'font-semibold text-slate-800 dark:text-slate-100')}>
            {short(h.month)}
          </span>
        ))}
      </div>
      {current && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-2xl bg-sky-50 p-3 text-sm dark:bg-ink-900">
          <dt className="col-span-2 font-semibold">{formatMonth(current.month)}</dt>
          <dt className="text-slate-600 dark:text-slate-300">Ingresos</dt><dd className="text-right"><Amount value={current.income} /></dd>
          <dt className="text-slate-600 dark:text-slate-300">Egresos</dt><dd className="text-right"><Amount value={current.expenses} /></dd>
          <dt className="text-slate-600 dark:text-slate-300">Neto</dt><dd className="text-right font-semibold"><Amount value={current.net} tone="auto" /></dd>
          <dt className="text-slate-600 dark:text-slate-300">Tasa de ahorro</dt>
          <dd className="text-right font-semibold">{current.savingsRate === null ? '—' : `${Math.round(current.savingsRate * 100)} %`}</dd>
        </dl>
      )}
    </div>
  );
}
