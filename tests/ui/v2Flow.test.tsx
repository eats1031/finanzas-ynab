import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { completeOnboarding } from '../../src/application/onboarding';
import { createAccount } from '../../src/application/accounts';
import { FinanzasDB } from '../../src/data/db';
import { getBalances } from '../../src/data/repositories/accountsRepo';
import { App } from '../../src/ui/App';
import { sampleAnswers, seqDeps } from '../fixtures';

let db: FinanzasDB;
let n = 0;
const ids: Record<string, string> = {};

beforeEach(async () => {
  db = new FinanzasDB(`uiv2-${++n}-${Date.now()}`);
  await completeOnboarding(db, sampleAnswers(), seqDeps('s'));
  for (const a of await db.accounts.toArray()) ids[a.name] = a.id;
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const typeMoney = async (user: ReturnType<typeof userEvent.setup>, scope: HTMLElement, label: string, value: string) => {
  const input = within(scope).getByLabelText(label);
  await user.clear(input);
  await user.type(input, value);
};

describe('Mejoras v2 en pantalla', () => {
  it('agregar un crédito con tasa mensual y ver su equivalente E.A.', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/cuentas/nueva';
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('radio', { name: 'Crédito' }));
    const main = document.body;
    await user.type(screen.getByLabelText('Entidad'), 'Banco de Bogotá');
    await user.type(screen.getByLabelText('Tasa de interés mensual (NMV)'), '2,16');
    expect(screen.getByText(/Equivale a 29,23\s%\sE\.A\./)).toBeInTheDocument();
    await typeMoney(user, main, 'Monto prestado (capital original)', '3000000');
    await typeMoney(user, main, 'Valor estimado de la cuota', '1000000');
    await user.type(screen.getByLabelText('Día de pago de la cuota'), '10');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('heading', { name: 'Crédito Banco de Bogotá' })).toBeInTheDocument();
    expect(screen.getByText('Capital vs. intereses')).toBeInTheDocument();
    const loan = (await db.accounts.toArray()).find((a) => a.type === 'loan')!;
    expect(loan).toMatchObject({ lender: 'Banco de Bogotá', monthlyRate: 0.0216, principal: 3_000_000, installmentAmount: 1_000_000, dueDay: 10 });
    expect((await getBalances(db)).get(loan.id)).toBe(-3_000_000);
  });

  it('un crédito sin datos obligatorios muestra los errores', async () => {
    const user = userEvent.setup();
    window.location.hash = '#/cuentas/nueva?tipo=loan';
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Escribe la entidad o persona que te prestó')).toBeInTheDocument();
    expect(screen.getByText(/tasa mensual debe estar/)).toBeInTheDocument();
    expect(await db.accounts.filter((a) => a.type === 'loan').count()).toBe(0);
  });

  it('pagar cuotas hasta cubrir el capital: aviso y pagos posteriores como intereses', async () => {
    const loan = await createAccount(db, {
      kind: 'loan', name: '', lender: 'Banco de Bogotá', lenderType: 'entity', monthlyRate: 0.0216,
      principal: 1_000_000, pendingBalance: 1_000_000, installmentAmount: 1_000_000, dueDay: 10,
    }, '2026-12-14', seqDeps('L'));
    const user = userEvent.setup();
    window.location.hash = `#/cuentas/${loan.id}`;
    render(<App db={db} today="2026-12-14" />);

    await user.click(await screen.findByRole('button', { name: 'Registrar pago de cuota' }));
    let sheet = await screen.findByRole('dialog', { name: 'Registrar pago de cuota' });
    await user.click(within(sheet).getByRole('button', { name: 'Registrar pago' }));
    expect(await screen.findByText('¡Cubriste el capital de la deuda!')).toBeInTheDocument();
    expect(await screen.findByText('En teoría ya pagaste el capital de la deuda')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Registrar pago de cuota' }));
    sheet = await screen.findByRole('dialog', { name: 'Registrar pago de cuota' });
    expect(within(sheet).getByText(/se registra completo como intereses/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Registrar pago' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await getBalances(db)).get(loan.id)).toBe(0);
    const interest = await db.transactions.filter((t) => t.relatedAccountId === loan.id).toArray();
    expect(interest.map((t) => t.amount)).toEqual([-1_000_000]);
  });

  it('Cajita: entrada de hoy y luego actualizar saldo registra el rendimiento', async () => {
    const user = userEvent.setup();
    window.location.hash = `#/cuentas/${ids['Emergencias']}`;
    render(<App db={db} today="2026-12-16" />);

    await user.click(await screen.findByRole('button', { name: '+ Entrada' }));
    let sheet = await screen.findByRole('dialog', { name: 'Entrada a Emergencias' });
    await typeMoney(user, sheet, 'Monto', '500000');
    await user.click(within(sheet).getByRole('button', { name: 'Guardar entrada' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Actualizar saldo de hoy' }));
    sheet = await screen.findByRole('dialog', { name: 'Actualizar saldo de hoy' });
    await typeMoney(user, sheet, 'Saldo real de hoy', '4501500');
    expect(within(sheet).getByText('Rendimiento de hoy')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: /Registrar .*1\.500 de rendimiento/ }));
    expect(await screen.findByText(/¡Listo! Hoy te pagaron \$\s1\.500 de rendimientos/)).toBeInTheDocument();
    expect((await getBalances(db)).get(ids['Emergencias']!)).toBe(4_501_500);
    expect(await screen.findByText('Rendimientos reales')).toBeInTheDocument();
  });

  it('archivar una Cajita en $ 0 y verla en Archivadas', async () => {
    const c = await createAccount(db, { kind: 'pocket', name: 'Temporal', parentAccountId: ids['Cuenta Nu']!, balance: 0, rateEA: null }, '2026-12-14', seqDeps('P'));
    const user = userEvent.setup();
    window.location.hash = `#/cuentas/${c.id}`;
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('button', { name: 'Ajustes de la cuenta' }));
    await user.click(await screen.findByRole('button', { name: 'Archivar cuenta' }));
    expect(await screen.findByText('Cuenta archivada')).toBeInTheDocument();
    expect((await db.accounts.get(c.id))?.closed).toBe(true);
    await user.click(screen.getByRole('link', { name: '‹ Cuentas' }));
    expect(await screen.findByText('Archivadas (1)')).toBeInTheDocument();
  });
});
