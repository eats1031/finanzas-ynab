import { roundComputed, type COP } from '../money';

/** Tasas como decimal: 8,25 % E.A. = 0.0825. Se acepta de 0 % a 100 %. */
export function isValidRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && rate <= 1;
}

function assertRate(rate: number): void {
  if (!isValidRate(rate)) throw new RangeError(`Tasa inválida: ${rate}`);
}

/** Tasa diaria equivalente: (1 + E.A.)^(1/365) − 1 */
export function dailyRateFromEA(ea: number): number {
  assertRate(ea);
  return Math.pow(1 + ea, 1 / 365) - 1;
}

/** Tasa mensual equivalente: (1 + E.A.)^(1/12) − 1 */
export function monthlyRateFromEA(ea: number): number {
  assertRate(ea);
  return Math.pow(1 + ea, 1 / 12) - 1;
}

export interface YieldProjection {
  daily: COP;
  monthly: COP;
  annual: COP;
}

/**
 * Rendimiento estimado de un saldo a una tasa E.A., con capitalización diaria.
 * `withholdingRate` permite descontar retención en la fuente si aplica (por defecto 0).
 */
export function projectYield(balance: COP, ea: number, withholdingRate = 0): YieldProjection {
  assertRate(ea);
  assertRate(withholdingRate);
  const base = Math.max(0, balance);
  const net = 1 - withholdingRate;
  return {
    daily: roundComputed(base * dailyRateFromEA(ea) * net),
    monthly: roundComputed(base * monthlyRateFromEA(ea) * net),
    annual: roundComputed(base * ea * net),
  };
}

/** "8,25", "8.25", "8,25 %" → 0.0825. Null si no es válido o está fuera de 0–100 %. */
export function parsePercent(input: string): number | null {
  const text = input.trim().replace(/%$/, '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return Number((value / 100).toFixed(8));
}

const percentNumber = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** 0.0825 → "8,25 %" (formato consistente en todos los navegadores). */
export function formatPercent(rate: number): string {
  return `${percentNumber.format(rate * 100)}\u00a0%`;
}
