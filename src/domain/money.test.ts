import fc from 'fast-check';
import { formatCOP, formatThousands, isCOP, parseCOP, roundCOP, roundComputed, sumCOP } from './money';

const norm = (s: string) => s.replace(/\u00a0/g, ' ');

describe('roundCOP', () => {
  it('redondea mitades alejándose de cero y nunca devuelve -0', () => {
    expect(roundCOP(1.5)).toBe(2);
    expect(roundCOP(-1.5)).toBe(-2);
    expect(roundCOP(2.4999)).toBe(2);
    expect(Object.is(roundCOP(-0.4), 0)).toBe(true);
  });
  it('rechaza NaN, infinito y montos fuera de rango', () => {
    expect(() => roundCOP(Number.NaN)).toThrow();
    expect(() => roundCOP(Infinity)).toThrow();
    expect(() => roundCOP(2 ** 60)).toThrow();
  });
});

describe('sumCOP', () => {
  it('suma enteros y rechaza decimales', () => {
    expect(sumCOP([100_000, -25_000, 3])).toBe(75_003);
    expect(sumCOP([])).toBe(0);
    expect(() => sumCOP([1.5])).toThrow();
  });
  it('detecta desbordes', () => {
    expect(() => sumCOP([Number.MAX_SAFE_INTEGER, 1])).toThrow();
  });
  it('es exacta sin importar el orden (propiedad)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1e12, max: 1e12 })), (xs) => {
        expect(sumCOP(xs)).toBe(sumCOP([...xs].reverse()));
      }),
    );
  });
});

describe('formato', () => {
  it('formatea pesos colombianos sin decimales', () => {
    expect(norm(formatCOP(1_234_567))).toBe('$ 1.234.567');
    expect(norm(formatCOP(0))).toBe('$ 0');
    expect(norm(formatCOP(-50_000))).toBe('-$ 50.000');
    expect(formatThousands(1_000_000)).toBe('1.000.000');
  });
});

describe('parseCOP', () => {
  it.each([
    ['1.234.567', 1_234_567],
    ['$ 1.234.567', 1_234_567],
    ['$1.234.567', 1_234_567],
    ['1234567', 1_234_567],
    ['1.234,50', 1_235],
    ['1.234,49', 1_234],
    ['-50.000', -50_000],
    ['0', 0],
    ['  100  ', 100],
    ['1500.5', 1_501],
    [',5', 1],
  ])('"%s" → %d', (input, expected) => {
    expect(parseCOP(input)).toBe(expected);
  });

  it.each(['', '   ', 'abc', '1.23.4', '12,34,56', '1.2345', '$', '-', '1e5', '1,2a', '12.3456.789'])(
    'rechaza "%s"',
    (input) => {
      expect(parseCOP(input)).toBeNull();
    },
  );

  it('formatear y volver a leer devuelve el mismo monto (propiedad)', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e13, max: 1e13 }), (n) => {
        expect(parseCOP(formatCOP(n))).toBe(n === 0 ? 0 : n);
        expect(parseCOP(formatThousands(n))).toBe(n === 0 ? 0 : n);
      }),
    );
  });

  it('isCOP solo acepta enteros seguros', () => {
    expect(isCOP(10)).toBe(true);
    expect(isCOP(10.5)).toBe(false);
    expect(isCOP('10')).toBe(false);
    expect(isCOP(2 ** 60)).toBe(false);
  });
});

describe('roundComputed', () => {
  it('corrige el ruido de punto flotante antes de redondear', () => {
    expect(roundComputed(1_500_000 * 0.0825 * 0.93)).toBe(115_088);
    expect(roundComputed(0.1 + 0.2)).toBe(0);
    expect(() => roundComputed(Number.NaN)).toThrow();
  });
});
