import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { completeOnboarding } from '../../src/application/onboarding';
import { loadBudget } from '../../src/application/budget';
import { FinanzasDB } from '../../src/data/db';
import { getBalances } from '../../src/data/repositories/accountsRepo';
import { App } from '../../src/ui/App';
import { sampleAnswers, seqDeps } from '../fixtures';

let db: FinanzasDB;
let n = 0;
const ids: Record<string, string> = {};

beforeEach(async () => {
  db = new FinanzasDB(`ui2-${++n}-${Date.now()}`);
  await completeOnboarding(db, sampleAnswers(), seqDeps('s'));
  for (const a of await db.accounts.toArray()) ids[a.name] = a.id;
  for (const c of await db.categories.toArray()) ids[c.name] = c.id;
  window.location.hash = '#/presupuesto';
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const available = async (name: string) => (await loadBudget(db, '2026-12')).result.categories.get(ids[name]!)!.available;

describe('Fase 2 en pantalla', () => {
  it('asignar a Mercado y registrar un gasto con TC Nu en 3 toques', async () => {
    const user = userEvent.setup();
    render(<App db={db} today="2026-12-14" />);

    // Asignar $600.000 a Mercado
    await user.click(await screen.findByRole('button', { name: /^Mercado/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Mercado' });
    const input = within(sheet).getByLabelText('Asignado este mes');
    await user.clear(input);
    await user.type(input, '600000');
    await user.click(within(sheet).getByRole('button', { name: 'Guardar asignación' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText(/4\.350\.000/)).toBeInTheDocument();

    // Registro rápido: monto → Siguiente (1) → Mercado (2) → TC Nu (3)
    await user.click(screen.getByRole('button', { name: 'Registrar movimiento' }));
    await user.type(await screen.findByLabelText('Monto'), '100000');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    const entry = screen.getByRole('dialog');
    await user.click(within(entry).getByRole('button', { name: 'Mercado' }));
    await user.click(within(entry).getByRole('button', { name: /^TC Nu/ }));

    expect(await screen.findByRole('status')).toHaveTextContent(/Gasto de \$\s100\.000 guardado/);
    expect(await available('Mercado')).toBe(500_000);
    expect(await available('Disponible para pagar TC Nu')).toBe(1_300_000);
    expect((await getBalances(db)).get(ids['TC Nu']!)).toBe(-1_300_000);
  });

  it('ingreso a Por Asignar y transferencia que paga la tarjeta', async () => {
    const user = userEvent.setup();
    render(<App db={db} today="2026-12-14" />);
    const fab = await screen.findByRole('button', { name: 'Registrar movimiento' });

    await user.click(fab);
    await user.click(await screen.findByRole('radio', { name: 'Ingreso' }));
    await user.type(screen.getByLabelText('Monto'), '5000000');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(screen.getByRole('button', { name: 'Por Asignar' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Cuenta Nu/ }));
    expect(await screen.findByText(/9\.950\.000/)).toBeInTheDocument();

    await user.click(fab);
    await user.click(await screen.findByRole('radio', { name: 'Transferencia' }));
    await user.type(screen.getByLabelText('Monto'), '1200000');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Cuenta Nu/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^TC Nu/ }));
    await screen.findByText(/Transferencia de/);
    expect((await getBalances(db)).get(ids['TC Nu']!)).toBe(0);
    expect(await available('Disponible para pagar TC Nu')).toBe(0);
  });

  it('editar y eliminar un movimiento desde la lista', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/movimientos';
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('button', { name: 'Registrar movimiento' }));
    await user.type(await screen.findByLabelText('Monto'), '30000');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ocio' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Nequi/ }));

    await user.click(await screen.findByRole('button', { name: /Ocio.*Nequi/ }));
    expect(await screen.findByRole('dialog', { name: 'Editar movimiento' })).toBeInTheDocument();
    expect(screen.getByLabelText('Monto')).toHaveValue('30.000');
    await user.click(screen.getByRole('button', { name: 'Eliminar movimiento' }));
    expect(await screen.findByText('Movimiento eliminado')).toBeInTheDocument();
    expect(await db.transactions.where('kind').equals('expense').count()).toBe(0);
  });

  it('conciliar una cuenta desde su detalle', async () => {
    const user = userEvent.setup();
    window.location.hash = `#/cuentas/${ids['Nequi']}`;
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('button', { name: 'Conciliar con el banco' }));
    const input = screen.getByLabelText('Saldo según el banco');
    await user.clear(input);
    await user.type(input, '295000');
    expect(screen.getByText(/Se creará un ajuste/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Conciliar y crear ajuste' }));
    expect(await screen.findByText('Cuenta conciliada con ajuste')).toBeInTheDocument();
    expect((await getBalances(db)).get(ids['Nequi']!)).toBe(295_000);
  });

  it('el saldo inicial no se puede editar', async () => {
    const user = userEvent.setup();
    window.location.hash = `#/cuentas/${ids['Nequi']}`;
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('button', { name: /Saldo inicial/ }));
    expect(await screen.findByText(/No se puede editar ni borrar/)).toBeInTheDocument();
  });
});
