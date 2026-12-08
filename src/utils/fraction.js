const gcd = (a, b) => { a = a < 0n ? -a : a; while (b) { const r = a % b; a = b; b = r; } return a; };

class Fraction {
  constructor(n, d = 1n) {
    if (d === 0n) throw new RangeError('División entre cero.');
    if (d < 0n) { n = -n; d = -d; }
    const divisor = gcd(n, d);
    this.n = n / divisor; this.d = d / divisor;
    Object.freeze(this);
  }
  static from(value) {
    if (value instanceof Fraction) return value;
    if (!['string', 'number', 'bigint'].includes(typeof value)) throw new TypeError('Se requiere un decimal.');
    const text = String(value).trim();
    if (text.length > 80) throw new RangeError('Decimal demasiado largo.');
    const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
    if (!match) throw new TypeError('Decimal inválido.');
    const exponent = Number(match[4] || 0);
    if (Math.abs(exponent) > 40) throw new RangeError('Exponente fuera de rango.');
    const scale = (match[3] || '').length - exponent;
    const n = BigInt(match[2] + (match[3] || '')) * (match[1] === '-' ? -1n : 1n);
    return scale >= 0 ? new Fraction(n, 10n ** BigInt(scale)) : new Fraction(n * 10n ** BigInt(-scale));
  }
  add(value) { const b = Fraction.from(value); return new Fraction(this.n * b.d + b.n * this.d, this.d * b.d); }
  sub(value) { const b = Fraction.from(value); return new Fraction(this.n * b.d - b.n * this.d, this.d * b.d); }
  mul(value) { const b = Fraction.from(value); return new Fraction(this.n * b.n, this.d * b.d); }
  div(value) { const b = Fraction.from(value); return new Fraction(this.n * b.d, this.d * b.n); }
  compare(value) { const b = Fraction.from(value), diff = this.n * b.d - b.n * this.d; return diff === 0n ? 0 : diff > 0n ? 1 : -1; }
  decimal(digits = 40) {
    let n = this.n < 0n ? -this.n : this.n, remainder = n % this.d;
    const whole = n / this.d; let decimals = '';
    for (let i = 0; remainder && i < digits; i++) { remainder *= 10n; decimals += remainder / this.d; remainder %= this.d; }
    return (this.n < 0n ? '-' : '') + whole + (decimals ? '.' + decimals : '');
  }
}

const R = value => Fraction.from(value);
const sum = values => values.reduce((total, value) => total.add(value), R(0));
const nonnegative = value => value.compare(0) < 0 ? R(0) : value;
function metrics(values) {
  const result = { exact: {} };
  for (const [key, value] of Object.entries(values)) {
    result[key] = value == null ? null : R(value).decimal();
    if (value != null) { const fraction = R(value); result.exact[key] = { numerator: String(fraction.n), denominator: String(fraction.d) }; }
  }
  return result;
}
module.exports = { Fraction, R, sum, nonnegative, metrics };
