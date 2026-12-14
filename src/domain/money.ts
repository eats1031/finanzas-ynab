/**
 * Dinero en pesos colombianos (COP) representado como ENTEROS.
 * Nunca se guardan decimales: así se evitan los errores de punto flotante.
 */
export type COP = number;

export function isCOP(value: unknown): value is COP {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/** Redondea al peso más cercano (mitades se alejan de cero) y evita el -0. */
export function roundCOP(value: number): COP {
  if (!Number.isFinite(value)) throw new RangeError('El monto no es un número finito');
  const rounded = Math.sign(value) * Math.round(Math.abs(value));
  if (!Number.isSafeInteger(rounded)) throw new RangeError('El monto es demasiado grande');
  return rounded === 0 ? 0 : rounded;
}

/**
 * Redondea el resultado de un cálculo con decimales (tasas, porcentajes).
 * Primero elimina el ruido de punto flotante (ej. 115087.49999999 → 115087.5)
 * para que las mitades exactas se redondeen bien.
 */
export function roundComputed(value: number): COP {
  if (!Number.isFinite(value)) throw new RangeError('El monto no es un número finito');
  return roundCOP(Math.round(value * 1e6) / 1e6);
}

export function sumCOP(values: readonly COP[]): COP {
  let total = 0;
  for (const v of values) {
    if (!isCOP(v)) throw new TypeError(`Monto inválido: ${String(v)}`);
    total += v;
  }
  if (!Number.isSafeInteger(total)) throw new RangeError('La suma excede el rango seguro');
  return total === 0 ? 0 : total;
}

const currencyFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const plainFormatter = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

/** "$ 1.234.567" (con espacio no separable para que no se parta en dos líneas). */
export function formatCOP(value: COP): string {
  return currencyFormatter.format(value === 0 ? 0 : value);
}

/** "1.234.567" sin símbolo, para campos de entrada. */
export function formatThousands(value: COP): string {
  return plainFormatter.format(value);
}

const THOUSANDS_ONLY = /^\d{1,3}(\.\d{3})+$/;

/**
 * Interpreta lo que escribe una persona en Colombia:
 * "1.234.567", "$ 1.234.567", "1234567", "1.234,50" (se redondea), "-50.000".
 * Devuelve null si el texto no es un monto válido.
 */
export function parseCOP(input: string): COP | null {
  let text = input.trim();
  if (text === '') return null;
  let negative = false;
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1);
  }
  text = text.replace(/^\$/, '').replace(/[\s\u00a0]/g, '');
  if (text === '' || /[^\d.,]/.test(text)) return null;

  let numeric: number;
  if (text.includes(',')) {
    const parts = text.split(',');
    if (parts.length !== 2) return null;
    const [intPart = '', decPart = ''] = parts;
    if (!/^\d+$/.test(decPart)) return null;
    const cleanInt = intPart.replace(/\./g, '');
    if (cleanInt !== '' && !/^\d+$/.test(cleanInt)) return null;
    if (intPart.includes('.') && !THOUSANDS_ONLY.test(intPart)) return null;
    numeric = Number(`${cleanInt || '0'}.${decPart}`);
  } else if (text.includes('.')) {
    if (THOUSANDS_ONLY.test(text)) numeric = Number(text.replace(/\./g, ''));
    else if (/^\d+\.\d{1,2}$/.test(text)) numeric = Number(text);
    else return null;
  } else {
    if (!/^\d+$/.test(text)) return null;
    numeric = Number(text);
  }
  if (!Number.isFinite(numeric) || numeric > Number.MAX_SAFE_INTEGER) return null;
  return roundCOP(negative ? -numeric : numeric);
}
