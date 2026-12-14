import { useRef, useState } from 'react';
import { backupFileName, backupStatus, createBackup, parseBackup, restoreBackup, type Backup } from '../../../data/backup/backup';
import { transactionsToCsv } from '../../../data/backup/csv';
import { setSetting, type Settings } from '../../../data/repositories/settingsRepo';
import { todayInBogota } from '../../../domain/dates';
import { Segmented, Sheet, useToast } from '../../components/overlay';
import { Button, Card, Notice } from '../../components/ui';
import { useDb } from '../../db-context';
import { saveFile } from '../../share';

export function BackupSection({ settings, today = todayInBogota() }: { settings: Settings; today?: string }) {
  const db = useDb();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = backupStatus(settings.lastBackupAt, today, settings.backupReminderDays);

  const exportJson = async () => {
    setError(null);
    const backup = await createBackup(db);
    const result = await saveFile(backupFileName(today), JSON.stringify(backup, null, 1), 'application/json');
    if (result === 'cancelled') return;
    await setSetting(db, 'lastBackupAt', new Date().toISOString());
    toast('Respaldo listo');
  };

  const exportCsv = async () => {
    const [txs, accounts, categories] = await Promise.all([db.transactions.toArray(), db.accounts.toArray(), db.categories.toArray()]);
    const result = await saveFile(`finanzas-movimientos-${today}.csv`, transactionsToCsv(txs, accounts, categories), 'text/csv');
    if (result !== 'cancelled') toast('CSV listo');
  };

  const onFile = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    try {
      setPending(parseBackup(await file.text()));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const confirmRestore = async () => {
    if (!pending) return;
    try {
      await restoreBackup(db, pending);
      setPending(null);
      toast('Respaldo restaurado');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo restaurar');
      setPending(null);
    }
  };

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Respaldos</h2>
      <Notice tone={status.overdue ? 'warning' : 'info'}>
        {status.daysSince === null
          ? 'Aún no has hecho ningún respaldo.'
          : status.daysSince === 0 ? 'Último respaldo: hoy.' : `Último respaldo: hace ${status.daysSince} ${status.daysSince === 1 ? 'día' : 'días'}.`}
        {' '}Guárdalo en Archivos → iCloud Drive para no perder nada si cambias de iPhone.
      </Notice>
      <Button className="w-full" onClick={exportJson}>Hacer respaldo completo (JSON)</Button>
      <Button variant="secondary" className="w-full" onClick={exportCsv}>Exportar movimientos (CSV)</Button>
      <Button variant="ghost" className="w-full" onClick={() => fileInput.current?.click()}>Restaurar desde un respaldo…</Button>
      <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" aria-label="Archivo de respaldo"
        onChange={(e) => onFile(e.target.files?.[0])} />
      <div className="space-y-1.5">
        <p className="text-sm text-slate-600 dark:text-slate-300">Recordarme hacer respaldo cada</p>
        <Segmented label="Frecuencia del recordatorio" value={String(settings.backupReminderDays)}
          options={[['3', '3 días'], ['7', '7 días'], ['14', '14 días']]}
          onChange={(v) => setSetting(db, 'backupReminderDays', Number(v))} />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {pending && (
        <Sheet open onClose={() => setPending(null)} title="¿Restaurar respaldo?">
          <Notice tone="warning">
            Esto reemplaza TODOS los datos actuales de la app por los del respaldo del{' '}
            {new Date(pending.exportedAt).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota' })}{' '}
            ({pending.data.accounts.length} cuentas, {pending.data.transactions.length} movimientos). No se puede deshacer.
          </Notice>
          <Button className="w-full" onClick={confirmRestore}>Sí, restaurar</Button>
          <Button variant="secondary" className="w-full" onClick={() => setPending(null)}>Cancelar</Button>
        </Sheet>
      )}
    </Card>
  );
}
