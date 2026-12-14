import { parseISODate, type ISODate } from '../domain/dates';

const shortDate = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "2026-12-25" → "25 dic" */
export function formatShortDate(date: ISODate): string {
  const { year, month, day } = parseISODate(date);
  const parts = shortDate.formatToParts(new Date(Date.UTC(year, month - 1, day)));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')} ${get('month').replace('.', '')}`;
}

export function inDays(days: number): string {
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  return `en ${days} días`;
}
