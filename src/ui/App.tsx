import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { loadOnboardingAnswers } from '../application/onboarding';
import { ensurePersistentStorage } from '../data/persistence';
import { getAllSettings, setSetting } from '../data/repositories/settingsRepo';
import { todayInBogota } from '../domain/dates';
import { emptyAnswers } from '../domain/onboarding/initialState';
import type { FinanzasDB } from '../data/db';
import { DbProvider, useDb } from './db-context';
import { AccountsScreen } from './features/accounts/AccountsScreen';
import { ComingSoon } from './features/ComingSoon';
import { OnboardingWizard } from './features/onboarding/OnboardingWizard';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { AppLayout } from './layout/AppLayout';
import { useApplyTheme } from './theme/useTheme';

export function App({ db, today }: { db?: FinanzasDB; today?: string }) {
  return (
    <DbProvider db={db}>
      <HashRouter>
        <Root today={today} />
      </HashRouter>
    </DbProvider>
  );
}

function Root({ today }: { today?: string }) {
  const db = useDb();
  const settings = useLiveQuery(() => getAllSettings(db), [db]);
  useApplyTheme(settings?.theme);

  useEffect(() => {
    ensurePersistentStorage().then((status) => setSetting(db, 'persistStatus', status));
  }, [db]);

  if (!settings) return null;

  if (!settings.onboardingCompleted) {
    return <OnboardingWizard initial={emptyAnswers(today ?? todayInBogota())} onDone={() => undefined} />;
  }

  return (
    <Routes>
      <Route path="/diagnostico" element={<EditOnboarding today={today} />} />
      <Route element={<AppLayout />}>
        <Route path="/cuentas" element={<AccountsScreen today={today} />} />
        <Route path="/presupuesto" element={
          <ComingSoon title="Presupuesto" phase={2} items={['Asignar dinero a categorías', 'Por Asignar y reservas de tarjetas', 'Mover dinero entre categorías']} />
        } />
        <Route path="/movimientos" element={
          <ComingSoon title="Movimientos" phase={2} items={['Registro rápido en 3 toques', 'Gastos con TC y Addi', 'Transferencias y costos financieros', 'Filtros y conciliación']} />
        } />
        <Route path="/analisis" element={
          <ComingSoon title="Análisis" phase={3} items={['Flujo de caja y tasa de ahorro', 'Ejecución del presupuesto', 'Salud de crédito y alertas', 'Días de respaldo']} />
        } />
        <Route path="/ajustes" element={<SettingsScreen />} />
        <Route path="*" element={<Navigate to="/cuentas" replace />} />
      </Route>
    </Routes>
  );
}

function EditOnboarding({ today }: { today?: string }) {
  const db = useDb();
  const navigate = useNavigate();
  const saved = useLiveQuery(async () => ({ answers: await loadOnboardingAnswers(db) }), [db]);
  if (!saved) return null;
  const initial = saved.answers ? { ...saved.answers, date: today ?? todayInBogota() } : emptyAnswers(today ?? todayInBogota());
  return (
    <OnboardingWizard
      initial={initial}
      onDone={() => navigate('/cuentas', { replace: true })}
      onCancel={() => navigate('/ajustes')}
    />
  );
}
