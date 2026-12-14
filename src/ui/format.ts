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

const monthFormatter = new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "2026-12" → "Diciembre 2026" */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const parts = monthFormatter.formatToParts(new Date(Date.UTC(y, m - 1, 1)));
  const name = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

const dayFormatter = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** "2026-12-14" → "Lunes 14 de diciembre" */
export function formatLongDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const text = dayFormatter.format(new Date(Date.UTC(y, m - 1, d))).replace(',', '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
