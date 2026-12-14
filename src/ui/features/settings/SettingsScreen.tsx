import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { canEditOnboarding } from '../../../application/onboarding';
import { storageUsage } from '../../../data/persistence';
import { getAllSettings, setSetting, type ThemePreference } from '../../../data/repositories/settingsRepo';
import { Button, Card, cx, Notice } from '../../components/ui';
import { useDb } from '../../db-context';
import { ScreenHeader } from '../../layout/ScreenHeader';

const THEMES: Array<[ThemePreference, string]> = [['light', 'Claro'], ['dark', 'Oscuro'], ['system', 'Sistema']];

const PERSIST_TEXT = {
  granted: 'Protegido: iOS no borrará tus datos por inactividad.',
  denied: 'El navegador no confirmó la protección. Instala la app en la pantalla de inicio y haz respaldos frecuentes.',
  unsupported: 'Este navegador no permite pedir protección. Haz respaldos frecuentes.',
} as const;

export function SettingsScreen() {
  const db = useDb();
  const navigate = useNavigate();
  const settings = useLiveQuery(() => getAllSettings(db), [db]);
  const editable = useLiveQuery(() => canEditOnboarding(db), [db]);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);

  useEffect(() => {
    storageUsage().then(setUsage);
  }, []);

  if (!settings) return null;

  return (
    <>
      <ScreenHeader title="Ajustes" />
      <div className="space-y-4 px-5">
        <Card className="space-y-3">
          <h2 className="font-semibold">Apariencia</h2>
          <div role="radiogroup" aria-label="Tema" className="grid grid-cols-3 gap-2 rounded-2xl bg-sky-50 p-1 dark:bg-ink-900">
            {THEMES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={settings.theme === value}
                onClick={() => setSetting(db, 'theme', value)}
                className={cx(
                  'min-h-10 rounded-xl text-sm font-medium',
                  settings.theme === value ? 'bg-white shadow-sm dark:bg-ink-700' : 'text-slate-500',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold">Seguridad de los datos</h2>
          <Notice tone={settings.persistStatus === 'granted' ? 'info' : 'warning'}>
            {PERSIST_TEXT[settings.persistStatus ?? 'unsupported']}
          </Notice>
          {usage && (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Espacio usado: {(usage.usage / 1024).toFixed(0)} KB
            </p>
          )}
          <p className="text-sm text-slate-500 dark:text-slate-400">Respaldos a iCloud Drive: llegan en la Fase 3.</p>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-semibold">Diagnóstico inicial</h2>
          {editable ? (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Puedes corregir tus saldos y deudas de arranque mientras no registres movimientos.
              </p>
              <Button variant="secondary" className="w-full" onClick={() => navigate('/diagnostico')}>
                Editar diagnóstico
              </Button>
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Ya tienes movimientos registrados. Para corregir saldos usa la conciliación de cada cuenta.
            </p>
          )}
        </Card>
        <p className="pb-4 text-center text-xs text-slate-400">Finanzas · v{__APP_VERSION__} · datos solo en este dispositivo</p>
      </div>
    </>
  );
}
