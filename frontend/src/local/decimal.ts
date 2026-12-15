// Minimal non-negative decimal matching Java BigDecimal with MathContext.DECIMAL128 (34 digits, HALF_EVEN)
// for divide and multiply; add and subtract are exact. Used only by the day-weight rounding.
const DIGITS = 34;

function digits(n: bigint) {
  return n === 0n ? 1 : (n < 0n ? -n : n).toString().length;
}
function pow10(n: number) {
  return 10n ** BigInt(n);
}

export class Dec {
  /** value = m * 10^e */
  private constructor(
    readonly m: bigint,
    readonly e: number,
  ) {}

  static of(n: number | bigint) {
    return new Dec(BigInt(n), 0);
  }

  /** Rounds an exact value (m * 10^e, with sticky = discarded nonzero remainder) to 34 digits, half-even. */
  private static round(m: bigint, e: number, sticky = false): Dec {
    const drop = digits(m) - DIGITS;
    if (drop <= 0) return new Dec(m, e);
    const div = pow10(drop);
    let q = m / div;
    const r = m % div;
    const twice = r * 2n;
    // Above half, or exactly half with an odd quotient (half-even). A nonzero discarded remainder makes "half" above half.
    if (twice > div || (twice === div && (sticky || q % 2n === 1n))) q += 1n;
    // Rounding up may add a digit (999.. -> 1000..); keep 34 digits.
    if (digits(q) > DIGITS) return new Dec(q / 10n, e + drop + 1);
    return new Dec(q, e + drop);
  }

  private align(o: Dec): [bigint, bigint, number] {
    const e = Math.min(this.e, o.e);
    return [this.m * pow10(this.e - e), o.m * pow10(o.e - e), e];
  }

  add(o: Dec) {
    const [a, b, e] = this.align(o);
    return new Dec(a + b, e);
  }

  subtract(o: Dec) {
    const [a, b, e] = this.align(o);
    return new Dec(a - b, e);
  }

  multiply(o: Dec) {
    return Dec.round(this.m * o.m, this.e + o.e);
  }

  divide(o: Dec) {
    if (o.m === 0n) throw new RangeError("Division by zero");
    if (this.m === 0n) return new Dec(0n, 0);
    const k = Math.max(0, DIGITS + 1 + digits(o.m) - digits(this.m));
    const num = this.m * pow10(k);
    const q = num / o.m;
    const r = num % o.m;
    return Dec.round(q, this.e - o.e - k, r !== 0n);
  }

  compare(o: Dec) {
    const [a, b] = this.align(o);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  sign() {
    return this.m === 0n ? 0 : this.m > 0n ? 1 : -1;
  }

  /** Floor to an integer (values here are non-negative). */
  floor() {
    if (this.e >= 0) return this;
    const div = pow10(-this.e);
    let q = this.m / div;
    if (this.m < 0n && this.m % div !== 0n) q -= 1n;
    return new Dec(q, 0);
  }

  toBigInt() {
    return this.e >= 0 ? this.m * pow10(this.e) : this.floor().m;
  }
}
