/**
 * 614차: 선반의 깎은 모양 — 회전체라 축(Z)을 따라 반지름의 표 하나로 담는다(순수 셈 — 워커와 시험이 쓴다).
 *
 * 축을 토막으로 나누고, 토막마다 살이 있는 반지름의 구간들 [안, 바깥]을 두 끝의 값으로 적는다(사이는 곧은 선).
 * 토막은 고른 칸이 아니라 **모양이 꺾이는 자리에서만** 나뉜다. 그래서 벽의 자리와 반지름이 칸에 달리지 않고, 곧은 축은 아무리 길어도 토막 하나다.
 * 구간이 여럿이라 구멍과 앞면의 홈도 담는다. 위아래로 겹친 살(홈 밑의 턱)은 축의 같은 자리에 구간이 여럿인 것일 뿐이다.
 *
 * 깎기는 「축의 어디서부터 어디까지, 반지름 a(z) ~ b(z)를 없앤다」 하나다(carve). a와 b는 꺾은선이고, 살의 선과 만나는 자리에서 토막을 나눈다. 그래서 겹친 데를 셈하는 어림이 없다.
 * 부피는 토막마다 원뿔대의 식 그대로다.
 *
 * 일의 양: 깎는 데마다 그 자리에 든 토막의 수. 토막은 이웃한 것과 이어져 있어(앞뒤로 짚어 감) 짧은 이동이 많은 프로그램도 자리를 찾는 데 토막의 수를 곱하지 않는다. 멀리 옮겨 가면 그 사이를 한 번 지난다.
 * 깎은 뒤 한 직선이 된 이웃은 합쳐, 토막의 수는 이동의 수가 아니라 남은 모양의 꺾인 자리의 수를 따른다.
 */

/** 겉의 까닭: 처음 소재 · 이송이 깎음 · 급속이 지남 · X로만 가는 이송이 깎음(앞면을 거칠게 깎는 중에는 다 깎은 겉이 아니다 — turn.ts flank) */
export const SKIN_RAW = 0;
export const SKIN_CUT = 1;
export const SKIN_RAPID = 2;
export const SKIN_FACE = 3;
/** 한없이 먼 반지름과 자리 */
export const FAR = 1e9;

/** 축의 토막 하나 */
export interface Slab {
  z0: number;
  z1: number;
  /** 구간마다 넷: 안의 두 끝(z0 · z1에서), 바깥의 두 끝. 안에서 바깥으로 */
  iv: number[];
  /** 구간마다 둘: 안의 겉과 바깥 겉의 까닭 */
  skin: number[];
  prev: Slab | null;
  next: Slab | null;
}

/** 652차: 깎고 남은 모양을 다음 물림의 소재로 넘기는 꼴(오름차순으로 이어진 토막들) */
export type TurnLeft = Pick<Slab, 'z0' | 'z1' | 'iv' | 'skin'>[];
/** 없앨 데: z(오름차순)마다 반지름 a ~ b(사이는 곧은 선) */
interface Carve {
  z: number[];
  a: number[];
  b: number[];
}

/** 없앤 살: 단면의 넓이(반쪽), 부피, 반지름 방향으로 가장 두꺼운 데, 축으로 닿은 길이의 합과 처음 · 끝. raw = 넓이 가운데 날이 온 쪽의 겉이 처음 소재인 것 */
export interface Chip {
  area: number;
  raw: number;
  volume: number;
  thick: number;
  span: number;
  from: number;
  to: number;
}
export const noChip = (): Chip => ({ area: 0, raw: 0, volume: 0, thick: 0, span: 0, from: Infinity, to: -Infinity });

/** 두 끝의 반지름이 p · q이고 길이가 h인 원뿔대의 부피 */
export const cone = (p: number, q: number, h: number): number => (Math.PI * h * (p * p + p * q + q * q)) / 3;

export class TurnSolid {
  /** 가장 왼쪽(척 쪽) 토막 */
  first: Slab;
  /** 마지막으로 본 토막 */
  private at: Slab;
  /** 토막을 본 수(되감기의 저장점과, 일의 양을 보는 시험이 쓴다) */
  work = 0;
  /** 살이 하나도 남지 않은 토막이 새로 생겼다(축까지 깎음 — 보는 쪽이 거짓으로 되돌린다) */
  bare = false;
  /** 이보다 짧은 토막은 만들지 않는다 */
  private readonly tiny: number;

  constructor(z0: number, z1: number, inner: number, outer: number) {
    this.tiny = Math.max(1e-9, (z1 - z0) * 1e-10);
    this.at = this.first = { z0, z1, iv: [inner, inner, outer, outer], skin: [SKIN_RAW, SKIN_RAW], prev: null, next: null };
  }

  /** 652차: 앞 물림이 남긴 모양에서 */
  static of(left: Readonly<TurnLeft>): TurnSolid {
    const out = new TurnSolid(left[0]!.z0, left[left.length - 1]!.z1, 0, 1);
    let last: Slab | null = null;
    for (const s of left) {
      const c: Slab = { z0: s.z0, z1: s.z1, iv: [...s.iv], skin: [...s.skin], prev: last, next: null };
      if (last) last.next = c;
      else out.at = out.first = c;
      last = c;
    }
    return out;
  }
  /** 652차: 부품을 돌려 물린 모양. from보다 앞에 있는 것만 남기고 z를 about − z로. 깎은 겉은 모두 다 깎은 겉이다(SKIN_CUT) */
  turned(from: number, about: number): TurnLeft {
    const out: TurnLeft = [];
    for (let s: Slab | null = this.first; s; s = s.next) {
      if (s.z1 <= from + this.tiny || !s.iv.length) continue;
      const t = Math.max(0, (from - s.z0) / (s.z1 - s.z0));
      const iv: number[] = [];
      for (let k = 0; k < s.iv.length; k += 2) iv.push(s.iv[k + 1]!, s.iv[k]! + (s.iv[k + 1]! - s.iv[k]!) * t);
      out.unshift({ z0: about - s.z1, z1: about - Math.max(from, s.z0), iv, skin: s.skin.map((q) => (q === SKIN_RAW ? SKIN_RAW : SKIN_CUT)) });
    }
    return out;
  }

  /** z가 든 토막(밖이면 끝의 것) */
  find(z: number): Slab {
    let s = this.at;
    while (s.z1 <= z && s.next) {
      s = s.next;
      this.work++;
    }
    while (s.z0 > z && s.prev) {
      s = s.prev;
      this.work++;
    }
    return (this.at = s);
  }

  /** 토막을 z에서 둘로. 오른쪽 것을 돌려준다 */
  private split(s: Slab, z: number): Slab {
    const t = (z - s.z0) / (s.z1 - s.z0);
    const right: Slab = { z0: z, z1: s.z1, iv: [], skin: s.skin.slice(), prev: s, next: s.next };
    for (let k = 0; k < s.iv.length; k += 2) {
      const [p, q] = [s.iv[k]!, s.iv[k + 1]!];
      const m = p === q ? p : p + (q - p) * t;
      right.iv.push(m, q);
      s.iv[k + 1] = m;
    }
    if (s.next) s.next.prev = right;
    s.next = right;
    s.z1 = z;
    return right;
  }

  /** 없앤다. skin = 새로 드러난 겉의 까닭 */
  carve({ z, a, b }: Carve, skin: number, chip: Chip = noChip()): Chip {
    const { tiny } = this;
    const start = z[0]!;
    if (!(z[z.length - 1]! > this.first.z0)) return chip;
    let s: Slab | null = this.find(start);
    const back: Slab = s.prev ?? s;
    let last: Slab = s;
    for (let k = 0; k + 1 < z.length && s; k++) {
      const [za, zb] = [z[k]!, z[k + 1]!];
      if (zb - za <= tiny) continue;
      const at = (v: readonly number[], x: number): number => (v[k]! === v[k + 1]! ? v[k]! : v[k]! + ((v[k + 1]! - v[k]!) * (x - za)) / (zb - za));
      while (s && s.z1 <= za + tiny) s = s.next;
      while (s && s.z0 < zb - tiny) {
        this.work++;
        const l = Math.max(s.z0, za);
        const r = Math.min(s.z1, zb);
        if (r - l <= tiny || !this.meets(s, l, r, at(a, l), at(a, r), at(b, l), at(b, r))) {
          last = s;
          if (s.z1 > zb + tiny) break;
          s = s.next;
          continue;
        }
        if (l - s.z0 > tiny) s = this.split(s, l);
        if (s.z1 - r > tiny) this.split(s, r);
        last = this.cut(s, at(a, s.z0), at(a, s.z1), at(b, s.z0), at(b, s.z1), skin, chip);
        s = last.next;
      }
    }
    this.join(back, last);
    this.at = back;
    return chip;
  }

  /** 토막 s의 l ~ r에서 없앨 데와 살이 겹치나 */
  private meets(s: Slab, l: number, r: number, al: number, ar: number, bl: number, br: number): boolean {
    const w = s.z1 - s.z0;
    const [t, u] = [(l - s.z0) / w, (r - s.z0) / w];
    const { iv } = s;
    for (let k = 0; k < iv.length; k += 4) {
      const lo0 = iv[k]! + (iv[k + 1]! - iv[k]!) * t;
      const lo1 = iv[k]! + (iv[k + 1]! - iv[k]!) * u;
      const hi0 = iv[k + 2]! + (iv[k + 3]! - iv[k + 2]!) * t;
      const hi1 = iv[k + 2]! + (iv[k + 3]! - iv[k + 2]!) * u;
      // 곧은 선끼리라 두 끝에서 모두 비켜 있으면 사이에서도 비켜 있다
      if (!((al >= hi0 - 1e-9 && ar >= hi1 - 1e-9) || (bl <= lo0 + 1e-9 && br <= lo1 + 1e-9))) return true;
    }
    return false;
  }

  /** 토막 하나에서 [a, b]를 뺀다. 선이 만나는 자리에서 토막을 나누고, 나눈 것의 마지막을 돌려준다 */
  private cut(s: Slab, a0: number, a1: number, b0: number, b1: number, skin: number, chip: Chip): Slab {
    const cross: number[] = [];
    const meet = (p0: number, p1: number, q0: number, q1: number): void => {
      const [d, e] = [p0 - q0, p1 - q1];
      if (d * e < 0) cross.push(d / (d - e));
    };
    for (let k = 0; k < s.iv.length; k += 2) {
      meet(a0, a1, s.iv[k]!, s.iv[k + 1]!);
      meet(b0, b1, s.iv[k]!, s.iv[k + 1]!);
    }
    const { z0, z1 } = s;
    const width = z1 - z0;
    cross.sort((x, y) => x - y);
    let now = s;
    let from = 0;
    for (let k = 0; k <= cross.length; k++) {
      const t = k < cross.length ? cross[k]! : 1;
      if (k < cross.length && (t * width <= from * width + this.tiny || (1 - t) * width <= this.tiny)) continue;
      const right = t < 1 ? this.split(now, z0 + width * t) : null;
      this.take(now, a0 + (a1 - a0) * from, a0 + (a1 - a0) * t, b0 + (b1 - b0) * from, b0 + (b1 - b0) * t, skin, chip);
      from = t;
      if (right) now = right;
    }
    return now;
  }

  /** 선이 서로 엇갈리지 않는 토막 하나에서 뺀다 */
  private take(s: Slab, a0: number, a1: number, b0: number, b1: number, skin: number, chip: Chip): void {
    const { iv, skin: was } = s;
    const w = s.z1 - s.z0;
    const next: number[] = [];
    const skins: number[] = [];
    let got = 0;
    for (let k = 0; k < iv.length; k += 4) {
      const [l0, l1, h0, h1] = [iv[k]!, iv[k + 1]!, iv[k + 2]!, iv[k + 3]!];
      const [sl, sh] = [was[k / 2]!, was[k / 2 + 1]!];
      if (a0 + a1 >= h0 + h1 || b0 + b1 <= l0 + l1) {
        next.push(l0, l1, h0, h1);
        skins.push(sl, sh);
        continue;
      }
      // 살에서 실제로 빠지는 데
      const [p0, p1] = [Math.max(l0, Math.min(h0, a0)), Math.max(l1, Math.min(h1, a1))];
      const [q0, q1] = [Math.min(h0, Math.max(l0, b0)), Math.min(h1, Math.max(l1, b1))];
      if (p0 + p1 > l0 + l1) {
        next.push(l0, l1, p0, p1);
        skins.push(sl, skin);
      }
      if (q0 + q1 < h0 + h1) {
        next.push(q0, q1, h0, h1);
        skins.push(skin, sh);
      }
      const area = ((q0 - p0 + q1 - p1) / 2) * w;
      chip.area += area;
      // 바깥으로 열린 것은 바깥 겉, 축으로 열린 것은 안의 겉이 날이 온 쪽이다
      if ((b0 >= FAR / 2 && sh === SKIN_RAW) || (a0 <= -FAR / 2 && sl === SKIN_RAW)) chip.raw += area;
      chip.volume += cone(q0, q1, w) - cone(p0, p1, w);
      chip.thick = Math.max(chip.thick, q0 - p0, q1 - p1);
      got += area;
    }
    if (got > 0) {
      chip.span += w;
      chip.from = Math.min(chip.from, s.z0);
      chip.to = Math.max(chip.to, s.z1);
    }
    if (!next.length && iv.length) this.bare = true;
    s.iv = next;
    s.skin = skins;
  }

  /** from부터 to의 다음까지, 이어져 한 직선인 이웃을 합친다 */
  private join(from: Slab, to: Slab): void {
    const end = to.next?.next ?? null;
    let s: Slab = from;
    while (s.next && s.next !== end) {
      const n = s.next;
      this.work++;
      if (!this.same(s, n)) {
        s = n;
        continue;
      }
      for (let k = 0; k < s.iv.length; k += 2) s.iv[k + 1] = n.iv[k + 1]!;
      s.z1 = n.z1;
      s.next = n.next;
      if (n.next) n.next.prev = s;
    }
    this.at = from;
  }

  private same(s: Slab, n: Slab): boolean {
    if (s.iv.length !== n.iv.length) return false;
    for (let k = 0; k < s.skin.length; k++) if (s.skin[k] !== n.skin[k]) return false;
    const t = (s.z1 - s.z0) / (n.z1 - s.z0);
    for (let k = 0; k < s.iv.length; k += 2) {
      const mid = s.iv[k]! + (n.iv[k + 1]! - s.iv[k]!) * t;
      if (Math.abs(mid - s.iv[k + 1]!) > 1e-9 || Math.abs(mid - n.iv[k]!) > 1e-9) return false;
    }
    return true;
  }

  /** 축의 z에서(side: -1 왼쪽, 1 오른쪽) 반지름 x0 ~ x1에 든 살의 길이 */
  solidAt(z: number, side: -1 | 1, x0: number, x1: number): number {
    let s: Slab | null = this.find(z);
    if (side < 0 && z - s.z0 <= this.tiny) s = z < s.z0 - this.tiny ? null : s.prev;
    else if (side > 0 && s.z1 - z <= this.tiny) s = z > s.z1 + this.tiny ? null : s.next;
    if (!s || z < s.z0 - this.tiny || z > s.z1 + this.tiny) return 0;
    const t = Math.max(0, Math.min(1, (z - s.z0) / (s.z1 - s.z0)));
    let sum = 0;
    for (let k = 0; k < s.iv.length; k += 4) {
      const lo = s.iv[k]! + (s.iv[k + 1]! - s.iv[k]!) * t;
      const hi = s.iv[k + 2]! + (s.iv[k + 3]! - s.iv[k + 2]!) * t;
      sum += Math.max(0, Math.min(hi, x1) - Math.max(lo, x0));
    }
    return sum;
  }

  /** 살이 있는 데의 두 끝 사이에 끊긴 자리(살이 하나도 없는 토막)가 있으면 그 왼쪽과 오른쪽 끝 */
  gap(): [number, number] | null {
    let s: Slab | null = this.first;
    while (s && !s.iv.length) s = s.next;
    while (s && s.iv.length) s = s.next;
    const from = s?.z0;
    while (s && !s.iv.length) s = s.next;
    return s && from !== undefined ? [from, s.z0] : null;
  }

  volume(): number {
    let v = 0;
    for (let s: Slab | null = this.first; s; s = s.next) for (let k = 0; k < s.iv.length; k += 4) v += cone(s.iv[k + 2]!, s.iv[k + 3]!, s.z1 - s.z0) - cone(s.iv[k]!, s.iv[k + 1]!, s.z1 - s.z0);
    return v;
  }

  count(): number {
    let n = 0;
    for (let s: Slab | null = this.first; s; s = s.next) n++;
    return n;
  }

  /** 되감기의 저장점: 같은 모양의 사본 */
  copy(): TurnSolid {
    const out = Object.create(TurnSolid.prototype) as TurnSolid;
    Object.assign(out, { tiny: this.tiny, work: 0, bare: false });
    let last: Slab | null = null;
    for (let s: Slab | null = this.first; s; s = s.next) {
      const c: Slab = { z0: s.z0, z1: s.z1, iv: s.iv.slice(), skin: s.skin.slice(), prev: last, next: null };
      if (last) last.next = c;
      else out.first = c;
      last = c;
    }
    out.at = out.first;
    return out;
  }
}

/**
 * 반지름 r인 원이 볼록한 사슬(v 오름차순, 아래로 볼록)을 따라 쓸고 간 자리의 아랫선: [v…], [아래 값…].
 * 원은 처짐이 tol 안인 꺾은선(꼭짓점이 원 위)으로 나눈다. r이 0이면 사슬 그대로
 */
export function under(v: readonly number[], h: readonly number[], r: number, tol: number): [number[], number[]] {
  if (!(r > 0)) return [v.slice(), h.slice()];
  const [ov, oh]: [number[], number[]] = [[], []];
  const step = Math.min(Math.PI / 6, 2 * Math.acos(Math.max(0, 1 - tol / r)));
  let from = -Math.PI / 2;
  for (let k = 0; k < v.length; k++) {
    const to = k + 1 < v.length ? Math.atan2(h[k + 1]! - h[k]!, v[k + 1]! - v[k]!) : Math.PI / 2;
    const n = Math.max(1, Math.ceil((to - from) / step - 1e-9));
    for (let j = 0; j <= n; j++) {
      const p = from + ((to - from) * j) / n;
      ov.push(v[k]! + r * Math.sin(p));
      oh.push(h[k]! - r * Math.cos(p));
    }
    from = to;
  }
  return [ov, oh];
}

/** 점들의 아래쪽 볼록 사슬(v 오름차순) */
export function lowerChain(points: readonly (readonly [number, number])[]): [number[], number[]] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: (readonly [number, number])[] = [];
  for (const q of p) {
    if (out.length && q[0] - out[out.length - 1]![0] <= 1e-12) continue;
    while (out.length > 1) {
      const [a, b] = [out[out.length - 2]!, out[out.length - 1]!];
      if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
      out.pop();
    }
    out.push(q);
  }
  return [out.map((q) => q[0]), out.map((q) => q[1])];
}
