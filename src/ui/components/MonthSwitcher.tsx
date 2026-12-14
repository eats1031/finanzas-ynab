import { addMonths } from '../../domain/dates';
import { formatMonth } from '../format';

export function MonthSwitcher({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const btn = 'flex h-10 w-10 items-center justify-center rounded-full text-2xl text-sky-700 active:bg-sky-100 dark:text-sky-300 dark:active:bg-ink-800';
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Mes anterior" className={btn} onClick={() => onChange(addMonths(month, -1))}>‹</button>
      <span className="min-w-36 text-center font-semibold">{formatMonth(month)}</span>
      <button type="button" aria-label="Mes siguiente" className={btn} onClick={() => onChange(addMonths(month, 1))}>›</button>
    </div>
  );
}
