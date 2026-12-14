import { sampleAnswers, seqDeps } from '../../../tests/fixtures';
import { buildInitialState } from '../onboarding/initialState';
import { balancesByAccount } from './balances';
import { buildAccountsOverview } from './overview';

describe('vista de cuentas', () => {
  const state = buildInitialState(sampleAnswers(), seqDeps());
  const overview = buildAccountsOverview(state.accounts, balancesByAccount(state.transactions), '2026-12-14');

  it('agrupa Cajitas y bolsillos bajo su cuenta', () => {
    expect(overview.deposits.map((d) => d.account.name)).toEqual(['Cuenta Nu', 'Nequi', 'Davivienda Ahorros']);
    const nu = overview.deposits[0]!;
    expect(nu.pockets.map((p) => p.account.name)).toEqual(['Emergencias']);
    expect(nu.groupTotal).toBe(5_500_000);
  });

  it('calcula rendimientos de las cuentas con tasa y los totaliza', () => {
    const nu = overview.deposits[0]!;
    expect(nu.yield!.annual).toBe(123_750);
    expect(nu.pockets[0]!.yield!.annual).toBe(330_000);
    expect(overview.totalYield.annual).toBe(453_750);
    expect(overview.deposits[1]!.yield).toBeNull();
  });

  it('tarjetas: deuda, utilización y próximas fechas', () => {
    const tcNu = overview.credits.find((c) => c.account.name === 'TC Nu')!;
    expect(tcNu.debt).toBe(1_200_000);
    expect(tcNu.utilization!.ratio).toBeCloseTo(0.24);
    expect(tcNu.nextStatementDate).toBe('2026-12-25');
    expect(tcNu.nextDueDate).toBe('2027-01-05');
    expect(tcNu.daysToDue).toBe(22);
    const addi = overview.credits.find((c) => c.account.name === 'Addi')!;
    expect(addi.utilization).toBeNull();
    expect(addi.nextDueDate).toBeNull();
  });

  it('patrimonio neto', () => {
    expect(overview.totals).toEqual({ cash: 6_800_000, debt: 2_250_000, netWorth: 4_550_000 });
  });

  it('retención reduce el rendimiento estimado', () => {
    const o = buildAccountsOverview(state.accounts, balancesByAccount(state.transactions), '2026-12-14', 0.07);
    expect(o.deposits[0]!.yield!.annual).toBe(115_088);
  });

  it('ignora cuentas cerradas', () => {
    const closed = state.accounts.map((a) => (a.name === 'Nequi' ? { ...a, closed: true } : a));
    const o = buildAccountsOverview(closed, balancesByAccount(state.transactions), '2026-12-14');
    expect(o.deposits.map((d) => d.account.name)).not.toContain('Nequi');
  });
});
