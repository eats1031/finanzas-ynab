import { formatShortDate, inDays } from './format';

describe('formato de fechas cortas', () => {
  it('día y mes abreviado en español', () => {
    expect(formatShortDate('2027-01-05')).toBe('5 ene');
    expect(formatShortDate('2026-12-25')).toBe('25 dic');
  });
  it('días relativos', () => {
    expect(inDays(0)).toBe('hoy');
    expect(inDays(1)).toBe('mañana');
    expect(inDays(22)).toBe('en 22 días');
  });
});
