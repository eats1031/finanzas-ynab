import { balancesByAccount, debtOf, isLiability, netWorth } from './balances';

describe('saldos', () => {
  it('suma movimientos por cuenta', () => {
    const b = balancesByAccount([
      { accountId: 'a', amount: 100 },
      { accountId: 'a', amount: -30 },
      { accountId: 'tc', amount: -500 },
    ]);
    expect(b.get('a')).toBe(70);
    expect(b.get('tc')).toBe(-500);
    expect(b.get('x')).toBeUndefined();
  });

  it('deuda y pasivos', () => {
    expect(debtOf(-500)).toBe(500);
    expect(debtOf(200)).toBe(0);
    expect(isLiability({ type: 'credit_card' })).toBe(true);
    expect(isLiability({ type: 'installment' })).toBe(true);
    expect(isLiability({ type: 'pocket' })).toBe(false);
  });

  it('patrimonio neto = efectivo − deudas, ignorando cuentas cerradas', () => {
    const accounts = [
      { id: 'nu', type: 'deposit', closed: false },
      { id: 'cajita', type: 'pocket', closed: false },
      { id: 'tc', type: 'credit_card', closed: false },
      { id: 'addi', type: 'installment', closed: false },
      { id: 'vieja', type: 'deposit', closed: true },
    ] as const;
    const balances = new Map([
      ['nu', 1_000_000], ['cajita', 2_000_000], ['tc', -800_000], ['addi', -300_000], ['vieja', 999],
    ]);
    expect(netWorth(accounts, balances)).toEqual({ cash: 3_000_000, debt: 1_100_000, netWorth: 1_900_000 });
  });
});
