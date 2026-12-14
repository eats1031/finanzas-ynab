import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { cx } from './ui';

/** Hoja inferior estilo iOS. */
export function Sheet({
  open, onClose, title, children,
}: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center">
      <button type="button" aria-label="Cerrar" className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-mint-50 px-5 pb-safe pt-2 shadow-2xl dark:bg-ink-900"
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-ink-700" />
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="min-h-10 px-2 font-medium text-sky-700 dark:text-sky-300">
            Cerrar
          </button>
        </div>
        <div className="space-y-4 pb-6">{children}</div>
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, label,
}: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-2xl bg-sky-100/70 p-1 dark:bg-ink-800">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cx(
            'min-h-10 flex-1 rounded-xl px-2 text-sm font-semibold transition',
            value === v ? 'bg-white text-sky-800 shadow-sm dark:bg-ink-700 dark:text-sky-200' : 'text-slate-500 dark:text-slate-400',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Select({
  label, value, onChange, options, hideLabel = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string; group?: string }>;
  hideLabel?: boolean;
}) {
  const groups = [...new Set(options.map((o) => o.group ?? ''))];
  return (
    <label className="block space-y-1.5">
      <span className={cx('block text-sm font-medium text-slate-600 dark:text-slate-300', hideLabel && 'sr-only')}>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-h-11 rounded-2xl bg-white px-3 text-base ring-1 ring-sky-100 dark:bg-ink-800 dark:ring-ink-700"
      >
        {groups.map((g) =>
          g === '' ? (
            options.filter((o) => !o.group).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)
          ) : (
            <optgroup key={g} label={g}>
              {options.filter((o) => o.group === g).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </optgroup>
          ),
        )}
      </select>
    </label>
  );
}

const ToastContext = createContext<(message: string) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const show = useCallback((m: string) => setMessage(m), []);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 2200);
    return () => clearTimeout(t);
  }, [message]);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {message && (
        <div role="status" className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center pt-safe">
          <p className="mt-3 rounded-full bg-slate-900/90 px-5 py-2.5 text-sm font-medium text-white shadow-lg dark:bg-white/90 dark:text-slate-900">
            {message}
          </p>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
