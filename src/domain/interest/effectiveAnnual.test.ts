import fc from 'fast-check';
import {
  dailyRateFromEA, formatPercent, isValidRate, monthlyRateFromEA, parsePercent, projectYield,
} from './effectiveAnnual';

describe('tasas E.A.', () => {
  it('la tasa diaria capitalizada 365 días reproduce la E.A.', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (ea) => {
        expect(Math.pow(1 + dailyRateFromEA(ea), 365) - 1).toBeCloseTo(ea, 10);
        expect(Math.pow(1 + monthlyRateFromEA(ea), 12) - 1).toBeCloseTo(ea, 10);
      }),
    );
  });

  it('valores conocidos al 8,25 % E.A.', () => {
    expect(dailyRateFromEA(0.0825)).toBeCloseTo(0.000217, 6);
    expect(monthlyRateFromEA(0.0825)).toBeCloseTo(0.006628, 6);
  });

  it('0 % no genera rendimiento', () => {
    expect(projectYield(10_000_000, 0)).toEqual({ daily: 0, monthly: 0, annual: 0 });
  });

  it('proyección de $10.000.000 al 8,25 % E.A.', () => {
    const p = projectYield(10_000_000, 0.0825);
    expect(p.annual).toBe(825_000);
    expect(p.monthly).toBe(66_280);
    expect(p.daily).toBe(2_172);
  });

  it('aplica retención si se configura', () => {
    const p = projectYield(10_000_000, 0.0825, 0.07);
    expect(p.annual).toBe(767_250);
  });

  it('saldo negativo o cero no rinde', () => {
    expect(projectYield(-500_000, 0.1)).toEqual({ daily: 0, monthly: 0, annual: 0 });
  });

  it('rechaza tasas inválidas', () => {
    expect(() => dailyRateFromEA(-0.01)).toThrow();
    expect(() => monthlyRateFromEA(1.5)).toThrow();
    expect(() => projectYield(1, Number.NaN)).toThrow();
    expect(isValidRate(0.5)).toBe(true);
    expect(isValidRate(null)).toBe(false);
  });

  it('el rendimiento siempre es entero y crece con el saldo (propiedad)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1e11 }),
        fc.integer({ min: 0, max: 1e9 }),
        fc.double({ min: 0, max: 0.5, noNaN: true }),
        (balance, extra, ea) => {
          const a = projectYield(balance, ea);
          const b = projectYield(balance + extra, ea);
          for (const v of [a.daily, a.monthly, a.annual]) expect(Number.isInteger(v)).toBe(true);
          expect(b.annual).toBeGreaterThanOrEqual(a.annual);
          expect(a.daily).toBeLessThanOrEqual(a.monthly);
          expect(a.monthly).toBeLessThanOrEqual(a.annual);
        },
      ),
    );
  });
});

describe('porcentajes', () => {
  it.each([
    ['8,25', 0.0825],
    ['8.25', 0.0825],
    ['8,25 %', 0.0825],
    ['8,25%', 0.0825],
    ['0', 0],
    ['100', 1],
    ['12', 0.12],
  ])('"%s" → %d', (input, expected) => {
    expect(parsePercent(input)).toBe(expected);
  });

  it.each(['', '-1', '101', 'abc', '8,2,5', '8.'])('rechaza "%s"', (input) => {
    expect(parsePercent(input)).toBeNull();
  });

  it('formatea en español', () => {
    expect(formatPercent(0.0825).replace(/\u00a0/g, ' ')).toBe('8,25 %');
  });
});
