import { useId, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { formatCOP, formatThousands, type COP } from '../../domain/money';
import { formatPercent, parsePercent } from '../../domain/interest/effectiveAnnual';

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cx(
        'rounded-3xl bg-white/90 p-4 shadow-sm ring-1 ring-sky-100 dark:bg-ink-800 dark:ring-ink-700',
        className,
      )}
    >
      {children}
    </section>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost';

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const styles: Record<ButtonVariant, string> = {
    primary: 'bg-sky-600 text-white active:bg-sky-700 disabled:bg-sky-300 dark:disabled:bg-sky-900',
    secondary: 'bg-sky-100 text-sky-800 active:bg-sky-200 dark:bg-sky-950 dark:text-sky-200',
    ghost: 'text-sky-700 active:bg-sky-50 dark:text-sky-300 dark:active:bg-ink-700',
  };
  return (
    <button
      type="button"
      className={cx('min-h-12 rounded-2xl px-5 font-semibold transition-colors', styles[variant], className)}
      {...props}
    />
  );
}

export type AmountTone = 'auto' | 'neutral' | 'positive' | 'negative';

export function Amount({ value, tone = 'neutral', className }: { value: COP; tone?: AmountTone; className?: string }) {
  const resolved = tone === 'auto' ? (value < 0 ? 'negative' : value > 0 ? 'positive' : 'neutral') : tone;
  const color = {
    neutral: '',
    positive: 'text-mint-700 dark:text-mint-300',
    negative: 'text-coral-600 dark:text-coral-400',
  }[resolved];
  return <span className={cx('tabular whitespace-nowrap', color, className)}>{formatCOP(value)}</span>;
}

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string) => ReactNode;
}

export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-600 dark:text-slate-300">
        {label}
      </label>
      {children(id)}
      {hint && !error && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs font-medium text-coral-600 dark:text-coral-400">
          {error}
        </p>
      )}
    </div>
  );
}

const inputClass = (invalid: boolean) =>
  cx(
    'w-full min-h-12 rounded-2xl bg-sky-50 px-4 text-lg tabular outline-none ring-1 transition',
    'focus:ring-2 focus:ring-sky-400 dark:bg-ink-900',
    invalid ? 'ring-coral-400' : 'ring-sky-100 dark:ring-ink-700',
  );

interface MoneyInputProps {
  label: string;
  value: COP;
  onChange: (value: COP) => void;
  hint?: string;
  error?: string;
}

/** Campo de pesos: teclado numérico del iPhone y separador de miles al escribir. */
export function MoneyInput({ label, value, onChange, hint, error }: MoneyInputProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => (
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg text-slate-400">$</span>
          <input
            id={id}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            aria-invalid={!!error}
            className={cx(inputClass(!!error), 'pl-8')}
            value={value > 0 ? formatThousands(value) : ''}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 15);
              onChange(digits === '' ? 0 : Number(digits));
            }}
          />
        </div>
      )}
    </Field>
  );
}

interface PercentInputProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  hint?: string;
  error?: string;
  /** texto a la derecha: "% E.A." por defecto, "% mensual" para créditos */
  suffix?: string;
}

/** Tasa en % E.A. Acepta coma o punto decimal. Vacío = sin tasa. Inválido = NaN (lo rechaza la validación). */
export function PercentInput({ label, value, onChange, hint, error, suffix = '% E.A.' }: PercentInputProps) {
  const [text, setText] = useState(() =>
    value === null || Number.isNaN(value) ? '' : formatPercent(value).replace(/\s?%$/, '').replace(/\u00a0/g, ''),
  );
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => (
        <div className="relative">
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Ej. 8,25"
            aria-invalid={!!error}
            className={cx(inputClass(!!error), 'pr-24')}
            value={text}
            onChange={(e) => {
              const next = e.target.value;
              setText(next);
              if (next.trim() === '') onChange(null);
              else onChange(parsePercent(next) ?? Number.NaN);
            }}
          />
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-slate-400">{suffix}</span>
        </div>
      )}
    </Field>
  );
}

interface NumberInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
  error?: string;
  max?: number;
}

export function NumberInput({ label, value, onChange, hint, error, max = 999 }: NumberInputProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => (
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          placeholder="—"
          aria-invalid={!!error}
          className={inputClass(!!error)}
          value={value > 0 ? String(value) : ''}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, String(max).length);
            onChange(digits === '' ? 0 : Number(digits));
          }}
        />
      )}
    </Field>
  );
}

export function TextInput({
  label, value, onChange, error, placeholder,
}: { label: string; value: string; onChange: (v: string) => void; error?: string; placeholder?: string }) {
  return (
    <Field label={label} error={error}>
      {(id) => (
        <input
          id={id}
          autoComplete="off"
          placeholder={placeholder}
          aria-invalid={!!error}
          className={cx(inputClass(!!error), 'text-base')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full min-h-12 items-center justify-between rounded-2xl px-1 text-left font-medium"
    >
      <span>{label}</span>
      <span
        className={cx(
          'relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors',
          checked ? 'bg-mint-500' : 'bg-slate-300 dark:bg-ink-700',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5.5' : 'translate-x-0.5',
          )}
        />
      </span>
    </button>
  );
}

export function ProgressBar({ ratio, tone }: { ratio: number; tone: 'mint' | 'sky' | 'amber' | 'coral' }) {
  const color = { mint: 'bg-mint-400', sky: 'bg-sky-400', amber: 'bg-amber-400', coral: 'bg-coral-500' }[tone];
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-sky-100 dark:bg-ink-700">
      <div className={cx('h-full rounded-full transition-all', color)} style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }} />
    </div>
  );
}

export function Notice({ tone, children }: { tone: 'info' | 'warning' | 'error'; children: ReactNode }) {
  const styles = {
    info: 'bg-sky-50 text-sky-900 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-100 dark:ring-sky-900',
    warning: 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-100 dark:ring-amber-900',
    error: 'bg-coral-100 text-coral-600 ring-coral-300 dark:bg-coral-900/50 dark:text-coral-300 dark:ring-coral-900',
  }[tone];
  return <div className={cx('rounded-2xl p-3 text-sm ring-1', styles)}>{children}</div>;
}
