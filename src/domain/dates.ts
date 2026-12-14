/** Fechas locales "YYYY-MM-DD" y meses "YYYY-MM" en hora de Colombia. */
export type ISODate = string;
export type MonthKey = string;

export const APP_TIME_ZONE = 'America/Bogota';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY = /^(\d{4})-(\d{2})$/;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toISODate(year: number, month: number, day: number): ISODate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseISODate(date: ISODate): { year: number; month: number; day: number } {
  const match = ISO_DATE.exec(date);
  if (!match) throw new RangeError(`Fecha inválida: ${date}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`Fecha inválida: ${date}`);
  }
  return { year, month, day };
}

export function isValidISODate(date: string): boolean {
  try {
    parseISODate(date);
    return true;
  } catch {
    return false;
  }
}

export function todayInBogota(now: Date = new Date()): ISODate {
  // en-CA produce exactamente YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function monthOf(date: ISODate): MonthKey {
  const { year, month } = parseISODate(date);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function addMonths(monthKey: MonthKey, delta: number): MonthKey {
  const match = MONTH_KEY.exec(monthKey);
  if (!match) throw new RangeError(`Mes inválido: ${monthKey}`);
  const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + delta;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function toUTC(date: ISODate): number {
  const { year, month, day } = parseISODate(date);
  return Date.UTC(year, month - 1, day);
}

export function addDays(date: ISODate, days: number): ISODate {
  const d = new Date(toUTC(date) + days * 86_400_000);
  return toISODate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Días desde `from` hasta `to` (positivo si `to` es posterior). */
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / 86_400_000);
}

export function isValidDayOfMonth(day: unknown): day is number {
  return typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31;
}

/**
 * Próxima fecha (incluida `from`) que cae en el día `day` del mes.
 * Si el mes no tiene ese día (ej. 31 en febrero) se usa el último día del mes,
 * como hacen los bancos con las fechas de corte.
 */
export function nextDayOfMonth(from: ISODate, day: number): ISODate {
  if (!isValidDayOfMonth(day)) throw new RangeError(`Día del mes inválido: ${day}`);
  const { year, month, day: fromDay } = parseISODate(from);
  const thisMonthDay = Math.min(day, daysInMonth(year, month));
  if (thisMonthDay >= fromDay) return toISODate(year, month, thisMonthDay);
  const next = addMonths(monthOf(from), 1);
  const [ny, nm] = next.split('-').map(Number) as [number, number];
  return toISODate(ny, nm, Math.min(day, daysInMonth(ny, nm)));
}
