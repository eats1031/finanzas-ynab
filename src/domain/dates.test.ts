import {
  addDays, addMonths, daysBetween, daysInMonth, isValidDayOfMonth, isValidISODate,
  monthOf, nextDayOfMonth, parseISODate, todayInBogota,
} from './dates';

describe('fechas', () => {
  it('valida fechas reales, incluidos bisiestos', () => {
    expect(isValidISODate('2028-02-29')).toBe(true);
    expect(isValidISODate('2027-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('2026-1-01')).toBe(false);
    expect(() => parseISODate('hoy')).toThrow();
  });

  it('días por mes', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('usa la hora de Colombia: 11 p. m. en Bogotá sigue siendo el mismo día', () => {
    // 2026-12-15 03:30 UTC = 2026-12-14 22:30 en Bogotá (UTC−5)
    expect(todayInBogota(new Date('2026-12-15T03:30:00Z'))).toBe('2026-12-14');
    expect(todayInBogota(new Date('2026-12-15T05:00:00Z'))).toBe('2026-12-15');
  });

  it('meses y suma de meses cruzando años', () => {
    expect(monthOf('2026-12-14')).toBe('2026-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-05', -17)).toBe('2024-12');
    expect(() => addMonths('2026-5', 1)).toThrow();
  });

  it('suma y diferencia de días', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2026-12-14', '2027-01-14')).toBe(31);
    expect(daysBetween('2027-01-14', '2026-12-14')).toBe(-31);
  });

  it('próxima fecha de corte o pago', () => {
    expect(nextDayOfMonth('2026-12-14', 20)).toBe('2026-12-20');
    expect(nextDayOfMonth('2026-12-14', 14)).toBe('2026-12-14');
    expect(nextDayOfMonth('2026-12-14', 5)).toBe('2027-01-05');
    // día 31 en meses cortos: último día del mes
    expect(nextDayOfMonth('2027-02-01', 31)).toBe('2027-02-28');
    expect(nextDayOfMonth('2027-01-31', 30)).toBe('2027-02-28');
    expect(nextDayOfMonth('2028-02-10', 30)).toBe('2028-02-29');
    expect(() => nextDayOfMonth('2026-12-14', 0)).toThrow();
    expect(() => nextDayOfMonth('2026-12-14', 32)).toThrow();
  });

  it('día del mes válido', () => {
    expect(isValidDayOfMonth(1)).toBe(true);
    expect(isValidDayOfMonth(31)).toBe(true);
    expect(isValidDayOfMonth(0)).toBe(false);
    expect(isValidDayOfMonth(15.5)).toBe(false);
    expect(isValidDayOfMonth('5')).toBe(false);
  });
});
