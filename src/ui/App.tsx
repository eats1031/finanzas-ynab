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
import { DashboardScreen } from './features/dashboard/DashboardScreen';
import { OnboardingWizard } from './features/onboarding/OnboardingWizard';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { AppLayout } from './layout/AppLayout';
import { ToastProvider } from './components/overlay';
import { AccountDetail } from './features/accounts/AccountDetail';
import { NewAccountScreen } from './features/accounts/NewAccountScreen';
import { BudgetScreen } from './features/budget/BudgetScreen';
import { QuickEntryProvider } from './features/transactions/QuickEntry';
import { TransactionsScreen } from './features/transactions/TransactionsScreen';
import { useApplyTheme } from './theme/useTheme';

export function App({ db, today }: { db?: FinanzasDB; today?: string }) {
  return (
    <DbProvider db={db}>
      <HashRouter>
        <ToastProvider>
          <QuickEntryProvider today={today}>
            <Root today={today} />
          </QuickEntryProvider>
        </ToastProvider>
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
      <Route element={<AppLayout today={today} />}>
        <Route path="/cuentas" element={<AccountsScreen today={today} />} />
        <Route path="/cuentas/nueva" element={<NewAccountScreen today={today} />} />
        <Route path="/cuentas/:id" element={<AccountDetail today={today} />} />
        <Route path="/presupuesto" element={<BudgetScreen today={today} />} />
        <Route path="/movimientos" element={<TransactionsScreen today={today} />} />
        <Route path="/analisis" element={<DashboardScreen today={today} />} />
        <Route path="/ajustes" element={<SettingsScreen />} />
        <Route path="*" element={<Navigate to="/presupuesto" replace />} />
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
      onDone={() => navigate('/presupuesto', { replace: true })}
      onCancel={() => navigate('/ajustes')}
    />
  );
}
