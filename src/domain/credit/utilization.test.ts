import { creditUtilization } from './utilization';

describe('utilización de cupo', () => {
  it.each([
    [0, 1_000_000, 'ok', 0],
    [300_000, 1_000_000, 'ok', 0.3],
    [300_001, 1_000_000, 'warning', 0.300001],
    [700_000, 1_000_000, 'warning', 0.7],
    [700_001, 1_000_000, 'high', 0.700001],
    [1_000_000, 1_000_000, 'high', 1],
    [1_200_000, 1_000_000, 'over', 1.2],
  ] as const)('deuda %d de cupo %d → %s', (debt, limit, level, ratio) => {
    const u = creditUtilization(debt, limit);
    expect(u.level).toBe(level);
    expect(u.ratio).toBeCloseTo(ratio, 6);
  });

  it('cupo disponible nunca negativo', () => {
    expect(creditUtilization(1_200_000, 1_000_000).available).toBe(0);
    expect(creditUtilization(250_000, 1_000_000).available).toBe(750_000);
  });

  it('sin cupo registrado', () => {
    expect(creditUtilization(0, 0)).toEqual({ ratio: null, level: 'ok', available: 0 });
    expect(creditUtilization(10, 0).level).toBe('over');
  });
});
