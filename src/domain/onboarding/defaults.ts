import type { FinancialCostType } from '../types';

/** Categorías base editables. Las de sistema se crean solas. */
export const DEFAULT_CATEGORY_GROUPS: ReadonlyArray<{ name: string; categories: readonly string[] }> = [
  { name: 'Gastos fijos', categories: ['Vivienda', 'Servicios', 'Suscripciones'] },
  { name: 'Día a día', categories: ['Mercado', 'Transporte', 'Restaurantes', 'Salud', 'Ocio'] },
  { name: 'Ahorro y metas', categories: ['Fondo de emergencia'] },
];

export const FINANCIAL_COST_CATEGORIES: ReadonlyArray<{ name: string; costType: FinancialCostType }> = [
  { name: 'Intereses', costType: 'interest' },
  { name: 'Cuotas de manejo', costType: 'handling_fee' },
  { name: 'Seguros', costType: 'insurance' },
  { name: '4x1000 (GMF)', costType: 'gmf' },
];

export const CREDIT_PAYMENTS_GROUP_NAME = 'Pagos de tarjetas y créditos';
export const FINANCIAL_COSTS_GROUP_NAME = 'Costos financieros';
