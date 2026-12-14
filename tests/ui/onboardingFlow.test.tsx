import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FinanzasDB } from '../../src/data/db';
import { getSetting } from '../../src/data/repositories/settingsRepo';
import { App } from '../../src/ui/App';

let db: FinanzasDB;
let n = 0;
beforeEach(() => {
  window.location.hash = '';
  db = new FinanzasDB(`ui-${++n}-${Date.now()}`);
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const next = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Siguiente' }));

describe('asistente de diagnóstico (flujo completo)', () => {
  it('registra cuentas, tarjeta, Addi y reservas, y muestra el patrimonio', async () => {
    const user = userEvent.setup();
    render(<App db={db} today="2026-12-14" />);

    await user.click(await screen.findByRole('button', { name: 'Empezar' }));

    // Paso 1: Nu
    await user.type(screen.getByLabelText('Saldo disponible en Cuenta Nu'), '1500000');
    expect(screen.getByLabelText('Saldo disponible en Cuenta Nu')).toHaveValue('1.500.000');
    await user.type(screen.getByLabelText('Tasa de rendimiento'), '8,25');
    await user.click(screen.getByRole('button', { name: '+ Agregar cajita' }));
    await user.type(screen.getByLabelText('Nombre de la cajita'), 'Emergencias');
    await user.type(screen.getByLabelText('Saldo'), '4000000');
    expect(screen.getByText('Rendimiento estimado de Nu + Cajitas')).toBeInTheDocument();
    await next(user);

    // Paso 2: Nequi
    await user.type(await screen.findByLabelText('Saldo disponible en Nequi'), '300000');
    await next(user);

    // Paso 3: Davivienda
    await user.type(await screen.findByLabelText('Saldo en cuenta de ahorros'), '800000');
    await next(user);

    // Paso 4: Tarjetas — sin datos completos no deja avanzar
    await user.click(await screen.findByRole('switch', { name: 'Tengo TC Nu' }));
    await next(user);
    expect(await screen.findByText('TC Nu: el día de corte debe estar entre 1 y 31')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Cupo total'), '5000000');
    await user.type(screen.getByLabelText('Deuda actual hoy'), '1200000');
    await user.type(screen.getByLabelText('Día de corte'), '25');
    await user.type(screen.getByLabelText('Día límite de pago'), '5');
    await next(user);

    // Paso 5: Addi
    await user.click(await screen.findByRole('switch', { name: 'Tengo deuda con Addi' }));
    await user.type(screen.getByLabelText('Deuda total pendiente'), '600000');
    await user.type(screen.getByLabelText('Cuotas restantes'), '3');
    await user.type(screen.getByLabelText('Valor de la cuota mensual'), '200000');
    await next(user);

    // Paso 6: Arranque YNAB
    await user.click(await screen.findByRole('button', { name: 'Reservar todo lo posible' }));
    expect(screen.getByLabelText('Reservar para TC Nu')).toHaveValue('1.200.000');
    expect(screen.getByLabelText('Reservar para Addi')).toHaveValue('600.000');
    const porAsignar = screen.getByText('Por Asignar').parentElement!;
    expect(within(porAsignar).getByText(/4\.800\.000/)).toBeInTheDocument();
    await next(user);

    // Paso 7: Resumen y confirmar
    await user.click(await screen.findByRole('button', { name: 'Confirmar y empezar' }));

    expect(await screen.findByRole('heading', { name: 'Presupuesto' })).toBeInTheDocument();
    expect(await screen.findByText(/4\.800\.000/)).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Cuentas' }));
    expect(await screen.findByText('Patrimonio neto')).toBeInTheDocument();
    expect(screen.getByText('Emergencias')).toBeInTheDocument();
    expect(screen.getByText('24 % del cupo usado')).toBeInTheDocument();
    expect(screen.getByText(/5 ene/)).toBeInTheDocument();
    expect(await getSetting(db, 'onboardingCompleted')).toBe(true);
    expect(await db.monthBudgets.count()).toBe(2);
  });

  it('no deja reservar más de lo que tienes', async () => {
    const user = userEvent.setup();
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('button', { name: 'Empezar' }));
    await user.type(screen.getByLabelText('Saldo disponible en Cuenta Nu'), '100000');
    await next(user);
    await next(user);
    await next(user);
    await user.click(await screen.findByRole('switch', { name: 'Tengo TC Davivienda' }));
    await user.type(screen.getByLabelText('Cupo total'), '1000000');
    await user.type(screen.getByLabelText('Deuda actual hoy'), '500000');
    await user.type(screen.getByLabelText('Día de corte'), '30');
    await user.type(screen.getByLabelText('Día límite de pago'), '15');
    await next(user);
    await next(user);
    // Escribe a mano una reserva mayor al efectivo
    await user.type(await screen.findByLabelText('Reservar para TC Davivienda'), '200000');
    await next(user);
    expect(await screen.findByText('Estás reservando más dinero del que tienes en efectivo')).toBeInTheDocument();
    // "Cubrir lo máximo posible" ajusta al efectivo disponible
    await user.click(screen.getByRole('button', { name: 'Cubrir lo máximo posible' }));
    expect(screen.getByLabelText('Reservar para TC Davivienda')).toHaveValue('100.000');
    await next(user);
    expect(await screen.findByRole('button', { name: 'Confirmar y empezar' })).toBeInTheDocument();
  });
});

describe('ajustes', () => {
  it('cambia a modo oscuro y lo recuerda', async () => {
    const user = userEvent.setup();
    await db.settings.put({ key: 'onboardingCompleted', value: true });
    window.location.hash = '#/ajustes';
    render(<App db={db} today="2026-12-14" />);
    await user.click(await screen.findByRole('radio', { name: 'Oscuro' }));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
    expect(await getSetting(db, 'theme')).toBe('dark');
    await user.click(screen.getByRole('radio', { name: 'Claro' }));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(false));
  });
});
