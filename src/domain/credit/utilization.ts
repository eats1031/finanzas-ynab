import type { COP } from '../money';

export type UtilizationLevel = 'ok' | 'warning' | 'high' | 'over';

export interface CreditUtilization {
  /** deuda / cupo; null si no hay cupo registrado */
  ratio: number | null;
  level: UtilizationLevel;
  /** cupo disponible (nunca negativo) */
  available: COP;
}

/** Hasta 30 % sano, hasta 70 % precaución, más de 70 % alto, más de 100 % sobrecupo. */
export function creditUtilization(debt: COP, limit: COP): CreditUtilization {
  const safeDebt = Math.max(0, debt);
  if (limit <= 0) {
    return { ratio: null, level: safeDebt > 0 ? 'over' : 'ok', available: 0 };
  }
  const ratio = safeDebt / limit;
  const level: UtilizationLevel =
    ratio > 1 ? 'over' : ratio > 0.7 ? 'high' : ratio > 0.3 ? 'warning' : 'ok';
  return { ratio, level, available: Math.max(0, limit - safeDebt) };
}
