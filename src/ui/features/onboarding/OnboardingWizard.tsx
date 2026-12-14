import { useMemo, useState, type ReactNode } from 'react';
import { completeOnboarding } from '../../../application/onboarding';
import { isValidRate, projectYield } from '../../../domain/interest/effectiveAnnual';
import { formatCOP } from '../../../domain/money';
import {
  DEBT_PRODUCTS, DEBT_PRODUCT_NAMES, summarize, validateAnswers,
  type CreditCardAnswer, type DebtProduct, type OnboardingAnswers, type PocketAnswer,
} from '../../../domain/onboarding/initialState';
import {
  Amount, Button, Card, MoneyInput, Notice, NumberInput, PercentInput, ProgressBar, TextInput, Toggle,
} from '../../components/ui';
import { useDb } from '../../db-context';

interface Step {
  title: string;
  subtitle: string;
  paths: string[];
}

const STEPS: Step[] = [
  { title: 'Diagnóstico de hoy', subtitle: 'Antes de empezar, cuéntame cómo están tus finanzas hoy.', paths: [] },
  { title: 'Cuenta Nu', subtitle: 'Saldo disponible, Cajitas y tasa de rendimiento.', paths: ['nu.'] },
  { title: 'Nequi', subtitle: 'Saldo disponible y bolsillos.', paths: ['nequi.'] },
  { title: 'Davivienda', subtitle: 'Cuenta de ahorros.', paths: ['davivienda.'] },
  { title: 'Tarjetas de crédito', subtitle: 'Cupo, deuda de hoy, día de corte y día límite de pago.', paths: ['tcNu.', 'tcDavivienda.'] },
  { title: 'Addi', subtitle: 'Deuda pendiente y cuotas.', paths: ['addi.'] },
  { title: 'Arranque YNAB', subtitle: 'Decide cuánto efectivo queda reservado para tus deudas.', paths: ['reservations'] },
  { title: 'Resumen', subtitle: 'Revisa y confirma.', paths: [''] },
];

const EMPTY_CARD: CreditCardAnswer = { creditLimit: 0, debt: 0, statementDay: 0, dueDay: 0 };

interface Props {
  initial: OnboardingAnswers;
  onDone: () => void;
  onCancel?: () => void;
}

export function OnboardingWizard({ initial, onDone, onCancel }: Props) {
  const db = useDb();
  const [answers, setAnswers] = useState<OnboardingAnswers>(initial);
  const [stepIndex, setStepIndex] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const validation = useMemo(() => validateAnswers(answers), [answers]);
  const step = STEPS[stepIndex]!;
  const isLast = stepIndex === STEPS.length - 1;

  const stepErrors = validation.errors.filter((e) => step.paths.some((p) => e.path.startsWith(p)));
  const errorFor = (path: string) =>
    showErrors ? validation.errors.find((e) => e.path === path)?.message : undefined;
  const warningsFor = (prefixes: string[]) =>
    validation.warnings.filter((w) => prefixes.some((p) => w.path.startsWith(p)));

  const update = (fn: (draft: OnboardingAnswers) => void) => {
    setAnswers((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  };

  const goNext = async () => {
    if (stepErrors.length > 0) {
      setShowErrors(true);
      return;
    }
    setShowErrors(false);
    if (!isLast) {
      setStepIndex((i) => i + 1);
      window.scrollTo?.({ top: 0 });
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await completeOnboarding(db, answers);
      onDone();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const goBack = () => {
    setShowErrors(false);
    if (stepIndex === 0) onCancel?.();
    else setStepIndex((i) => i - 1);
  };

  let body: ReactNode;
  switch (stepIndex) {
    case 0:
      body = (
        <Card className="space-y-3 text-slate-700 dark:text-slate-200">
          <p>Vamos a registrar tu punto de partida en 7 pasos cortos:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Cuenta Nu con Cajitas, Nequi y Davivienda</li>
            <li>TC Nu, TC Davivienda y Addi</li>
            <li>Cuánto reservas para tus deudas y cuánto queda para presupuestar</li>
          </ul>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Ten a mano las apps de tus bancos. Todo se guarda solo en este iPhone y puedes ajustarlo después.
          </p>
        </Card>
      );
      break;
    case 1: {
      const rate = answers.nu.rateEA;
      const base = answers.nu.balance + answers.nu.cajitas.reduce((s, c) => s + c.balance, 0);
      body = (
        <>
          <Card className="space-y-4">
            <MoneyInput label="Saldo disponible en Cuenta Nu" value={answers.nu.balance}
              onChange={(v) => update((d) => { d.nu.balance = v; })} error={errorFor('nu.balance')} />
            <PercentInput label="Tasa de rendimiento" value={rate} hint="La que muestra la app de Nu, en % efectivo anual."
              onChange={(v) => update((d) => { d.nu.rateEA = v; })} error={errorFor('nu.rateEA')} />
          </Card>
          <PocketsEditor
            title="Cajitas Nu" singular="Cajita" pathPrefix="nu.cajitas" withRate
            pockets={answers.nu.cajitas} errorFor={errorFor}
            onChange={(p) => update((d) => { d.nu.cajitas = p; })}
          />
          {rate !== null && isValidRate(rate) && rate > 0 && <YieldPreview balance={base} rate={rate} />}
        </>
      );
      break;
    }
    case 2:
      body = (
        <>
          <Card>
            <MoneyInput label="Saldo disponible en Nequi" value={answers.nequi.balance}
              onChange={(v) => update((d) => { d.nequi.balance = v; })} error={errorFor('nequi.balance')} />
          </Card>
          <PocketsEditor
            title="Bolsillos (opcional)" singular="Bolsillo" pathPrefix="nequi.pockets"
            pockets={answers.nequi.pockets} errorFor={errorFor}
            onChange={(p) => update((d) => { d.nequi.pockets = p; })}
          />
        </>
      );
      break;
    case 3:
      body = (
        <Card className="space-y-4">
          <MoneyInput label="Saldo en cuenta de ahorros" value={answers.davivienda.balance}
            onChange={(v) => update((d) => { d.davivienda.balance = v; })} error={errorFor('davivienda.balance')} />
          <PercentInput label="Tasa de rendimiento (opcional)" value={answers.davivienda.rateEA}
            hint="Déjalo vacío si tu cuenta no genera rendimientos."
            onChange={(v) => update((d) => { d.davivienda.rateEA = v; })} error={errorFor('davivienda.rateEA')} />
        </Card>
      );
      break;
    case 4:
      body = (
        <>
          {(['tcNu', 'tcDavivienda'] as const).map((key) => (
            <CardEditor
              key={key} productKey={key} card={answers[key]} errorFor={errorFor}
              warnings={warningsFor([`${key}.`]).map((w) => w.message)}
              onChange={(card) => update((d) => {
                d[key] = card;
                if (!card) d.reservations[key] = 0;
              })}
            />
          ))}
        </>
      );
      break;
    case 5:
      body = (
        <Card className="space-y-4">
          <Toggle label="Tengo deuda con Addi" checked={answers.addi !== null}
            onChange={(on) => update((d) => {
              d.addi = on ? { debt: 0, installmentsRemaining: 0, installmentAmount: 0 } : null;
              if (!on) d.reservations.addi = 0;
            })} />
          {answers.addi && (
            <>
              <MoneyInput label="Deuda total pendiente" value={answers.addi.debt}
                onChange={(v) => update((d) => { d.addi!.debt = v; })} error={errorFor('addi.debt')} />
              <NumberInput label="Cuotas restantes" value={answers.addi.installmentsRemaining} max={99}
                onChange={(v) => update((d) => { d.addi!.installmentsRemaining = v; })} error={errorFor('addi.installmentsRemaining')} />
              <MoneyInput label="Valor de la cuota mensual" value={answers.addi.installmentAmount}
                onChange={(v) => update((d) => { d.addi!.installmentAmount = v; })} error={errorFor('addi.installmentAmount')} />
              <NumberInput label="Día de pago de la cuota (opcional)" value={answers.addi.dueDay ?? 0} max={31}
                hint="Para avisarte antes de que venza."
                onChange={(v) => update((d) => { d.addi!.dueDay = v; })} error={errorFor('addi.dueDay')} />
              {warningsFor(['addi.']).map((w) => <Notice key={w.path} tone="warning">{w.message}</Notice>)}
            </>
          )}
        </Card>
      );
      break;
    case 6:
      body = (
        <ReservationsStep answers={answers} errorFor={errorFor}
          onChange={(product, value) => update((d) => { d.reservations[product] = value; })} />
      );
      break;
    default:
      body = <SummaryStep answers={answers} warnings={validation.warnings.map((w) => w.message)} />;
  }

  const visibleErrors = showErrors ? stepErrors : [];
  const generalErrors = visibleErrors.filter((e) => e.path === 'reservations' || e.path === 'date' || isLast);

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col pt-safe">
      <header className="space-y-3 px-5 pb-4 pt-6">
        {stepIndex > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
              Paso {stepIndex} de {STEPS.length - 1}
            </p>
            <ProgressBar ratio={stepIndex / (STEPS.length - 1)} tone="sky" />
          </div>
        )}
        <h1 className="text-3xl font-bold tracking-tight">{step.title}</h1>
        <p className="text-slate-600 dark:text-slate-400">{step.subtitle}</p>
      </header>

      <main className="flex-1 space-y-4 px-5 pb-6">
        {body}
        {generalErrors.map((e) => <Notice key={e.path + e.message} tone="error">{e.message}</Notice>)}
        {saveError && <Notice tone="error">{saveError}</Notice>}
      </main>

      <footer className="sticky bottom-0 flex gap-3 bg-mint-50/90 px-5 pb-safe pt-3 backdrop-blur dark:bg-ink-950/90">
        {(stepIndex > 0 || onCancel) && (
          <Button variant="secondary" className="mb-3 flex-1" onClick={goBack}>
            {stepIndex === 0 ? 'Cancelar' : 'Atrás'}
          </Button>
        )}
        <Button className="mb-3 flex-[2]" onClick={goNext} disabled={saving}>
          {stepIndex === 0 ? 'Empezar' : isLast ? (saving ? 'Guardando…' : 'Confirmar y empezar') : 'Siguiente'}
        </Button>
      </footer>
    </div>
  );
}

function PocketsEditor({
  title, singular, pathPrefix, pockets, onChange, errorFor, withRate = false,
}: {
  title: string;
  singular: string;
  pathPrefix: string;
  pockets: PocketAnswer[];
  onChange: (pockets: PocketAnswer[]) => void;
  errorFor: (path: string) => string | undefined;
  withRate?: boolean;
}) {
  const set = (i: number, patch: Partial<PocketAnswer>) =>
    onChange(pockets.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <Card className="space-y-4">
      <h2 className="font-semibold">{title}</h2>
      {pockets.map((pocket, i) => (
        <div key={i} className="space-y-3 rounded-2xl bg-mint-50 p-3 dark:bg-ink-900">
          <TextInput label={`Nombre de la ${singular.toLowerCase()}`} value={pocket.name} placeholder="Ej. Emergencias"
            onChange={(v) => set(i, { name: v })} error={errorFor(`${pathPrefix}.${i}.name`)} />
          <MoneyInput label="Saldo" value={pocket.balance}
            onChange={(v) => set(i, { balance: v })} error={errorFor(`${pathPrefix}.${i}.balance`)} />
          {withRate && (
            <PercentInput label="Tasa propia (opcional)" value={pocket.rateEA} hint="Vacío = usa la tasa de la Cuenta Nu."
              onChange={(v) => set(i, { rateEA: v })} error={errorFor(`${pathPrefix}.${i}.rateEA`)} />
          )}
          <Button variant="ghost" className="w-full" onClick={() => onChange(pockets.filter((_, j) => j !== i))}>
            Quitar {singular.toLowerCase()}
          </Button>
        </div>
      ))}
      <Button variant="secondary" className="w-full"
        onClick={() => onChange([...pockets, { name: '', balance: 0, rateEA: null }])}>
        + Agregar {singular.toLowerCase()}
      </Button>
    </Card>
  );
}

function CardEditor({
  productKey, card, onChange, errorFor, warnings,
}: {
  productKey: 'tcNu' | 'tcDavivienda';
  card: CreditCardAnswer | null;
  onChange: (card: CreditCardAnswer | null) => void;
  errorFor: (path: string) => string | undefined;
  warnings: string[];
}) {
  const name = DEBT_PRODUCT_NAMES[productKey];
  return (
    <Card className="space-y-4">
      <Toggle label={`Tengo ${name}`} checked={card !== null} onChange={(on) => onChange(on ? { ...EMPTY_CARD } : null)} />
      {card && (
        <>
          <MoneyInput label="Cupo total" value={card.creditLimit}
            onChange={(v) => onChange({ ...card, creditLimit: v })} error={errorFor(`${productKey}.creditLimit`)} />
          <MoneyInput label="Deuda actual hoy" value={card.debt}
            onChange={(v) => onChange({ ...card, debt: v })} error={errorFor(`${productKey}.debt`)} />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label="Día de corte" value={card.statementDay} max={31}
              onChange={(v) => onChange({ ...card, statementDay: v })} error={errorFor(`${productKey}.statementDay`)} />
            <NumberInput label="Día límite de pago" value={card.dueDay} max={31}
              onChange={(v) => onChange({ ...card, dueDay: v })} error={errorFor(`${productKey}.dueDay`)} />
          </div>
          {warnings.map((w) => <Notice key={w} tone="warning">{w}</Notice>)}
        </>
      )}
    </Card>
  );
}

function YieldPreview({ balance, rate }: { balance: number; rate: number }) {
  const y = projectYield(balance, rate);
  return (
    <Card className="bg-mint-100/80 ring-mint-200 dark:bg-mint-950 dark:ring-mint-900">
      <p className="text-sm font-medium text-mint-800 dark:text-mint-200">Rendimiento estimado de Nu + Cajitas</p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        {([['Diario', y.daily], ['Mensual', y.monthly], ['Anual', y.annual]] as const).map(([label, v]) => (
          <div key={label}>
            <p className="text-xs text-mint-700 dark:text-mint-300">{label}</p>
            <Amount value={v} tone="positive" className="font-semibold" />
          </div>
        ))}
      </div>
    </Card>
  );
}

function Row({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? 'text-lg font-semibold' : ''}`}>
      <span className="text-slate-600 dark:text-slate-300">{label}</span>
      {children}
    </div>
  );
}

function ReservationsStep({
  answers, onChange, errorFor,
}: {
  answers: OnboardingAnswers;
  onChange: (product: DebtProduct, value: number) => void;
  errorFor: (path: string) => string | undefined;
}) {
  const s = summarize(answers);
  const products = DEBT_PRODUCTS.filter((p) => s.debts[p] > 0);

  const coverAll = () => {
    let left = s.totalCash;
    for (const p of products) {
      const value = Math.min(s.debts[p], Math.max(0, left));
      onChange(p, value);
      left -= value;
    }
  };

  return (
    <>
      <Card className="space-y-2">
        <Row label="Efectivo total"><Amount value={s.totalCash} /></Row>
        <Row label="Deuda total"><Amount value={s.totalDebt} tone={s.totalDebt > 0 ? 'negative' : 'neutral'} /></Row>
      </Card>

      {products.length === 0 ? (
        <Notice tone="info">No tienes deudas registradas: todo tu efectivo queda en Por Asignar.</Notice>
      ) : (
        <Card className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Lo que reserves queda apartado para pagar cada deuda y no se puede usar para otros gastos.
          </p>
          {products.map((p) => {
            const otherReserved = s.reserved - answers.reservations[p];
            const max = Math.min(s.debts[p], Math.max(0, s.totalCash - otherReserved));
            return (
              <div key={p} className="space-y-2">
                <MoneyInput label={`Reservar para ${DEBT_PRODUCT_NAMES[p]}`} value={answers.reservations[p]}
                  hint={`Deuda: ${formatCOP(s.debts[p])}`}
                  onChange={(v) => onChange(p, v)} error={errorFor(`reservations.${p}`)} />
                <Button variant="ghost" className="min-h-10 px-2 text-sm" onClick={() => onChange(p, max)}>
                  Cubrir {max === s.debts[p] ? 'toda la deuda' : 'lo máximo posible'}
                </Button>
              </div>
            );
          })}
          <Button variant="secondary" className="w-full" onClick={coverAll}>Reservar todo lo posible</Button>
        </Card>
      )}

      <Card className="space-y-2 bg-mint-100/70 ring-mint-200 dark:bg-mint-950 dark:ring-mint-900">
        <Row label="Reservado para deudas"><Amount value={s.reserved} /></Row>
        {s.uncoveredDebt > 0 && (
          <Row label="Deuda sin respaldo"><Amount value={s.uncoveredDebt} className="text-amber-700 dark:text-amber-300" /></Row>
        )}
        <Row label="Por Asignar" strong><Amount value={s.readyToAssign} tone={s.readyToAssign < 0 ? 'negative' : 'positive'} /></Row>
      </Card>
    </>
  );
}

function SummaryStep({ answers, warnings }: { answers: OnboardingAnswers; warnings: string[] }) {
  const s = summarize(answers);
  const pocketsTotal = (list: PocketAnswer[]) => list.reduce((sum, p) => sum + p.balance, 0);
  return (
    <>
      <Card className="space-y-2">
        <h2 className="font-semibold">Efectivo</h2>
        <Row label="Cuenta Nu"><Amount value={answers.nu.balance} /></Row>
        {answers.nu.cajitas.length > 0 && <Row label={`Cajitas (${answers.nu.cajitas.length})`}><Amount value={pocketsTotal(answers.nu.cajitas)} /></Row>}
        <Row label="Nequi"><Amount value={answers.nequi.balance} /></Row>
        {answers.nequi.pockets.length > 0 && <Row label={`Bolsillos (${answers.nequi.pockets.length})`}><Amount value={pocketsTotal(answers.nequi.pockets)} /></Row>}
        <Row label="Davivienda"><Amount value={answers.davivienda.balance} /></Row>
        <Row label="Total" strong><Amount value={s.totalCash} /></Row>
      </Card>
      <Card className="space-y-2">
        <h2 className="font-semibold">Deudas</h2>
        {DEBT_PRODUCTS.filter((p) => answers[p]).map((p) => (
          <Row key={p} label={DEBT_PRODUCT_NAMES[p]}><Amount value={s.debts[p]} tone={s.debts[p] > 0 ? 'negative' : 'neutral'} /></Row>
        ))}
        {s.totalDebt === 0 && <p className="text-sm text-slate-500">Sin deudas registradas.</p>}
        <Row label="Total" strong><Amount value={s.totalDebt} /></Row>
      </Card>
      <Card className="space-y-2 bg-mint-100/70 ring-mint-200 dark:bg-mint-950 dark:ring-mint-900">
        <Row label="Patrimonio neto"><Amount value={s.totalCash - s.totalDebt} tone="auto" /></Row>
        <Row label="Reservado para deudas"><Amount value={s.reserved} /></Row>
        <Row label="Por Asignar" strong><Amount value={s.readyToAssign} tone="positive" /></Row>
      </Card>
      {warnings.map((w) => <Notice key={w} tone="warning">{w}</Notice>)}
    </>
  );
}
