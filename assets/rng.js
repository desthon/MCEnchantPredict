/**
 * java.util.Random 的逐位复刻。
 *
 * Minecraft 用 48 位线性同余（L'Ecuyer 常数 0x5DEECE66D），JS 的 double 只有 53 位
 * 有效位，所以这里把 48 位种子拆成两个 24 位半字做乘法，避免用 BigInt 拖慢模拟。
 * JavaRandomRef 是最直观的 BigInt 版本，仅用于测试对拍。
 */

const MASK48 = 281474976710656; // 2^48
const TWO24 = 16777216; // 2^24
const MULT = 0x5deece66d;
const MULT_LO = 0xece66d; // MULT % 2^24
const MULT_HI = 0x5de; // MULT / 2^24
const POW2 = new Float64Array(49);
for (let i = 0; i < POW2.length; i++) POW2[i] = 2 ** i;

export class JavaRandom {
  /** @param {number} seed 32 位整数种子（负数按补码符号扩展，与 Java 一致） */
  constructor(seed) {
    // 低 32 位：seed ^ (MULT & 0xFFFFFFFF)
    const low32 = ((seed >>> 0) ^ 0xdeece66d) >>> 0;
    // MULT = 5 * 2^32 + 0xDEECE66D，高 16 位只需异或 0x0005
    const high16 = (seed < 0 ? 0xffff : 0x0000) ^ 0x0005;
    this.s = high16 * 4294967296 + low32;
  }

  next(bits) {
    const s = this.s;
    const lo = s % TWO24;
    const hi = (s - lo) / TWO24;
    // (s * MULT + 0xB) mod 2^48，只保留低 24 位进位的部分
    const low = (lo * MULT_LO) % MASK48;
    const mid = ((lo * MULT_HI + hi * MULT_LO) % TWO24) * TWO24;
    const next = (low + mid + 0xb) % MASK48;
    this.s = next;
    return Math.floor(next / POW2[48 - bits]);
  }

  nextInt(bound) {
    if ((bound & -bound) === bound) {
      return Math.floor((bound * this.next(31)) / 2147483648);
    }
    let bits;
    let val;
    do {
      bits = this.next(31);
      val = bits % bound;
    } while (bits - val + (bound - 1) < 0);
    return val;
  }

  nextFloat() {
    return this.next(24) / 16777216;
  }
}

/** 同语义的参考实现，慢但一眼能看懂，给测试用。 */
export class JavaRandomRef {
  constructor(seed) {
    const mask = (1n << 48n) - 1n;
    const s = BigInt.asIntN(48, BigInt(Math.trunc(seed)));
    this.s = (s ^ 0x5deece66dn) & mask;
  }

  next(bits) {
    const mask = (1n << 48n) - 1n;
    this.s = (this.s * 0x5deece66dn + 0xbn) & mask;
    return Number(this.s >> BigInt(48 - bits));
  }

  nextInt(bound) {
    if ((bound & -bound) === bound) {
      return Math.floor((bound * this.next(31)) / 2147483648);
    }
    let bits;
    let val;
    do {
      bits = this.next(31);
      val = bits % bound;
    } while (bits - val + (bound - 1) < 0);
    return val;
  }

  nextFloat() {
    return this.next(24) / 16777216;
  }
}
