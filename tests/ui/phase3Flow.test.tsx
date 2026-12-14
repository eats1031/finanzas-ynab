import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { completeOnboarding } from '../../src/application/onboarding';
import { saveDraft } from '../../src/application/transactions';
import { createBackup } from '../../src/data/backup/backup';
import { FinanzasDB } from '../../src/data/db';
import { getSetting } from '../../src/data/repositories/settingsRepo';
import { App } from '../../src/ui/App';
import { sampleAnswers, seqDeps } from '../fixtures';

let db: FinanzasDB;
let n = 0;
const ids: Record<string, string> = {};

beforeEach(async () => {
  db = new FinanzasDB(`ui3-${++n}-${Date.now()}`);
  await completeOnboarding(db, sampleAnswers(), seqDeps('s'));
  for (const a of await db.accounts.toArray()) ids[a.name] = a.id;
  for (const c of await db.categories.toArray()) ids[c.name] = c.id;
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  db.close();
  await db.delete();
  vi.restoreAllMocks();
});

describe('Fase 3 en pantalla', () => {
  it('el análisis muestra alertas, flujo de caja, salud de crédito y respaldo de efectivo', async () => {
    await saveDraft(db, { kind: 'income', accountId: ids['Cuenta Nu']!, categoryId: 'ready-to-assign', amount: 4_000_000, date: '2026-12-01', incomeType: 'salary' });
    await saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Mercado']!, amount: 1_000_000, date: '2026-12-05' });
    window.location.hash = '#/analisis';
    render(<App db={db} today="2026-12-14" />);
    expect(await screen.findByRole('heading', { name: 'Análisis' })).toBeInTheDocument();
    expect(screen.getByText(/Addi: \$\s400\.000 de deuda sin dinero reservado/)).toBeInTheDocument();
    expect(screen.getByText(/Respaldo pendiente/)).toBeInTheDocument();
    expect(screen.getByText(/estimado inicial/)).toBeInTheDocument();
    expect(screen.getAllByText('75 %').length).toBeGreaterThan(0); // tasa de ahorro
    expect(screen.getByRole('button', { name: /Diciembre 2026: ingresos \$\s4\.000\.000, egresos \$\s1\.000\.000/ })).toBeInTheDocument();
    expect(screen.getByText('Salud de crédito')).toBeInTheDocument();
    expect(screen.getByText('24 % del cupo de', { exact: false })).toBeInTheDocument();
  });

  it('respaldo: exportar marca la fecha, quita el aviso y restaurar pide confirmación', async () => {
    const user = userEvent.setup();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    window.location.hash = '#/ajustes';
    render(<App db={db} today="2026-12-14" />);
    expect(await screen.findByText(/Respaldo pendiente/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hacer respaldo completo (JSON)' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    await waitFor(async () => expect(await getSetting(db, 'lastBackupAt')).not.toBeNull());
    await waitFor(() => expect(screen.queryByText(/Respaldo pendiente/)).toBeNull());

    // Restaurar un respaldo con un movimiento extra
    await saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 1, date: '2026-12-05' });
    const text = JSON.stringify(await createBackup(db));
    await db.transactions.where('kind').equals('expense').delete();
    const input = screen.getByLabelText('Archivo de respaldo');
    fireEvent.change(input, { target: { files: [new File([text], 'r.json', { type: 'application/json' })] } });
    expect(await screen.findByRole('dialog', { name: '¿Restaurar respaldo?' })).toHaveTextContent('8 cuentas');
    await user.click(screen.getByRole('button', { name: 'Sí, restaurar' }));
    expect(await screen.findByText('Respaldo restaurado')).toBeInTheDocument();
    expect(await db.transactions.where('kind').equals('expense').count()).toBe(1);
  });

  it('un archivo que no es respaldo muestra error y no toca nada', async () => {
    window.location.hash = '#/ajustes';
    render(<App db={db} today="2026-12-14" />);
    const input = await screen.findByLabelText('Archivo de respaldo');
    fireEvent.change(input, { target: { files: [new File(['hola'], 'x.json')] } });
    expect(await screen.findByText(/no es un respaldo válido/)).toBeInTheDocument();
    expect(await db.accounts.count()).toBe(8);
  });

  it('registrar un extracto y editar el día de pago de Addi', async () => {
    const user = userEvent.setup();
    window.location.hash = `#/cuentas/${ids['Addi']}`;
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('button', { name: 'Ajustes de la cuenta' }));
    await user.type(screen.getByLabelText('Día límite de pago'), '20');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Cuenta actualizada')).toBeInTheDocument();
    expect((await db.accounts.get(ids['Addi']!))!.dueDay).toBe(20);
    expect(screen.queryByRole('button', { name: 'Registrar extracto' })).toBeNull();
  });
});
