import { useLiveQuery } from 'dexie-react-hooks';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { backupStatus } from '../../data/backup/backup';
import { getAllSettings } from '../../data/repositories/settingsRepo';
import { todayInBogota } from '../../domain/dates';
import { useDb } from '../db-context';
import { cx } from '../components/ui';
import { Fab } from '../features/transactions/QuickEntry';

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden>
    <path d={d} />
  </svg>
);

const TABS = [
  { to: '/presupuesto', label: 'Presupuesto', icon: icon('M4 5h16M4 12h16M4 19h10') },
  { to: '/movimientos', label: 'Movimientos', icon: icon('M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3') },
  { to: '/cuentas', label: 'Cuentas', icon: icon('M3 10h18M5 10V7l7-4 7 4v3M6 10v8m4-8v8m4-8v8m4-8v8M3 21h18') },
  { to: '/analisis', label: 'Análisis', icon: icon('M4 20V10m6 10V4m6 16v-7m4 7H2') },
  { to: '/ajustes', label: 'Ajustes', icon: icon('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.2-1.3L14.3 3h-4l-.4 2.4a7.5 7.5 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.2 1.3l.4 2.4h4l.4-2.4a7.5 7.5 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3Z') },
];

function BackupBanner({ today }: { today: string }) {
  const db = useDb();
  const settings = useLiveQuery(() => getAllSettings(db), [db]);
  if (!settings) return null;
  const status = backupStatus(settings.lastBackupAt, today, settings.backupReminderDays);
  if (!status.overdue) return null;
  return (
    <Link to="/ajustes" className="mx-5 mt-3 block rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-100 dark:ring-amber-900">
      <span className="font-semibold">Respaldo pendiente: </span>
      {status.daysSince === null ? 'aún no has guardado una copia de tus datos.' : `tu última copia es de hace ${status.daysSince} días.`} Toca para hacerlo.
    </Link>
  );
}

export function AppLayout({ today = todayInBogota() }: { today?: string }) {
  return (
    <div className="mx-auto min-h-dvh max-w-lg pt-safe">
      <BackupBanner today={today} />
      <main className="pb-32">
        <Outlet />
      </main>
      <Fab />
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-sky-100 bg-white/85 pb-safe backdrop-blur-xl dark:border-ink-800 dark:bg-ink-950/85"
      >
        <ul className="mx-auto flex max-w-lg">
          {TABS.map((tab) => (
            <li key={tab.to} className="flex-1">
              <NavLink
                to={tab.to}
                className={({ isActive }) =>
                  cx(
                    'flex flex-col items-center gap-0.5 pb-1.5 pt-2 text-[10px] font-medium',
                    isActive ? 'text-sky-600 dark:text-sky-300' : 'text-slate-400 dark:text-slate-500',
                  )
                }
              >
                {tab.icon}
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
