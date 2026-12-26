/**
 * 635차: 자리들을 한 번씩 지나는 짧은 차례(순수 셈 — src/tour.ts가 구멍의 묶음마다 부른다).
 *
 * | 자리의 수 | 방법 | 답 |
 * |---|---|---|
 * | SMALL까지 | 지난 자리의 모음과 마지막 자리마다 가장 짧은 길(동적 계획) | 모든 차례를 대어 본 것과 같다 |
 * | 그보다 많음 | 가까운 데부터 이은 것과 처음 차례를 저마다 고친다: 길의 토막 뒤집기(2-opt)와 자리 셋까지 옮기기(or-opt), 흔들고 다시 고치기 | 가장 짧다는 보증은 없다. 처음보다 길어지지는 않는다 |
 *
 * 앞뒤에서 오가는 거리(from · to)와 지날 수 없는 짝(cost가 WALL)을 함께 본다. 흔드는 수는 정해 두어 같은 입력이면 늘 같은 답이다.
 * 일의 양: SMALL까지 2^n · n², 그 밖은 자리마다 가까운 NEAR개를 보는 걸음의 수(WORK까지). STEP마다 쉰다(yield).
 */
export const SMALL = 10;
/** 지날 수 없는 짝의 거리 */
export const WALL = 1e12;
const NEAR = 10;
const WORK = 20_000_000;

export interface Spots {
  n: number;
  cost(a: number, b: number): number;
  /** 앞에서 a로, a에서 뒤로 */
  from(a: number): number;
  to(a: number): number;
}
export const lengthOfOrder = (s: Spots, order: readonly number[]): number => {
  let sum = s.from(order[0]!) + s.to(order[order.length - 1]!);
  for (let k = 1; k < order.length; k++) sum += s.cost(order[k - 1]!, order[k]!);
  return sum;
};

/** 처음 자리마다 · 마지막 자리마다 가장 짧은 길. pick(a, b)가 그 차례를 준다 */
export function* everyEnd({ n, cost }: Pick<Spots, 'n' | 'cost'>): Generator<void, { long(a: number, b: number): number; pick(a: number, b: number): number[] }> {
  const all = 1 << n;
  const best: Float64Array[] = [];
  const back: Int8Array[] = [];
  for (let a = 0; a < n; a++) {
    const d = new Float64Array(all * n).fill(Infinity);
    const p = new Int8Array(all * n).fill(-1);
    d[(1 << a) * n + a] = 0;
    for (let m = 1; m < all; m++) {
      if (!(m & (1 << a))) continue;
      for (let e = 0; e < n; e++) {
        const v = d[m * n + e]!;
        if (v === Infinity) continue;
        for (let q = 0; q < n; q++) {
          if (m & (1 << q)) continue;
          const at = (m | (1 << q)) * n + q;
          const w = v + cost(e, q);
          if (w < d[at]!) [d[at], p[at]] = [w, e];
        }
      }
    }
    best.push(d);
    back.push(p);
    yield;
  }
  return {
    long: (a, b) => best[a]![(all - 1) * n + b]!,
    pick: (a, b) => {
      const out: number[] = [];
      for (let m = all - 1, e = b; e >= 0; ) {
        out.push(e);
        const was = back[a]![m * n + e]!;
        m &= ~(1 << e);
        e = was;
      }
      return out.reverse();
    },
  };
}

/** 많은 자리의 짧은 차례. first = 처음 차례 */
export function* shortOrder(s: Spots, first: readonly number[]): Generator<void, number[]> {
  const { n, cost, from, to } = s;
  // ── 가까운 자리들 ──
  const near = new Int32Array(n * NEAR).fill(-1);
  const far = new Float64Array(NEAR);
  for (let a = 0; a < n; a++) {
    if (a % 256 === 255) yield;
    let have = 0;
    for (let b = 0; b < n; b++) {
      if (a === b) continue;
      const d = cost(a, b);
      if (d >= WALL || (have === NEAR && d >= far[NEAR - 1]!)) continue;
      let k = Math.min(have, NEAR - 1);
      for (; k > 0 && far[k - 1]! > d; k--) [far[k], near[a * NEAR + k]] = [far[k - 1]!, near[a * NEAR + k - 1]!];
      [far[k], near[a * NEAR + k]] = [d, b];
      have = Math.min(NEAR, have + 1);
    }
  }
  let work = 0;
  const path = new Int32Array(n);
  const at = new Int32Array(n);
  /** 자리 k의 앞(-1) · 뒤(n)는 앞뒤에서 오가는 거리다 */
  const link = (i: number, j: number): number => (i < 0 ? (j >= n ? 0 : from(path[j]!)) : j >= n ? to(path[i]!) : cost(path[i]!, path[j]!));
  const flip = (i: number, j: number): void => {
    for (; i < j; i++, j--) {
      const [a, b] = [path[i]!, path[j]!];
      [path[i], path[j]] = [b, a];
      [at[b], at[a]] = [i, j];
    }
  };
  const moved: number[] = [];
  /** [i … j]를 자리 k와 k+1 사이로(k는 토막 밖). turn이면 뒤집어 */
  const carry = (i: number, j: number, k: number, turn: boolean): void => {
    moved.length = 0;
    for (let q = i; q <= j; q++) moved.push(path[q]!);
    if (turn) moved.reverse();
    const m = moved.length;
    if (k > j) for (let q = i; q + m <= k; q++) at[(path[q] = path[q + m]!)] = q;
    else for (let q = j; q - m > k; q--) at[(path[q] = path[q - m]!)] = q;
    const start = k > j ? k - m + 1 : k + 1;
    for (let q = 0; q < m; q++) at[(path[start + q] = moved[q]!)] = start + q;
    work += Math.abs(k - i) + m;
  };
  const LEAST = 1e-9;
  /** 자리 a 둘레에서 짧아지는 고침 하나. 없으면 거짓 */
  const better = (a: number): boolean => {
    const i = at[a]!;
    for (let q = 0; q < NEAR; q++) {
      const c = near[a * NEAR + q]!;
      if (c < 0) break;
      const d = cost(a, c);
      const j = at[c]!;
      work += 8;
      // a의 뒤에 c가 오게, a의 앞에 c가 오게 뒤집는다
      const [lo, hi] = [Math.min(i, j), Math.max(i, j)];
      if (d < link(i, i + 1) || d < link(i - 1, i)) {
        const after = link(lo, lo + 1) + link(hi, hi + 1);
        const g1 = after - d - (hi + 1 >= n ? to(path[lo + 1]!) : cost(path[lo + 1]!, path[hi + 1]!));
        if (hi > lo + 1 && g1 > LEAST) {
          flip(lo + 1, hi);
          work += hi - lo;
          return true;
        }
        const before = link(lo - 1, lo) + link(hi - 1, hi);
        const g2 = before - d - (lo ? cost(path[lo - 1]!, path[hi - 1]!) : from(path[hi - 1]!));
        if (hi > lo + 1 && g2 > LEAST) {
          flip(lo, hi - 1);
          work += hi - lo;
          return true;
        }
      }
      // a에서 시작하거나 끝나는 토막(셋까지)을 c의 곁으로 옮긴다
      for (let m = 1; m <= 3; m++)
        for (const [s0, e0] of m === 1 ? [[i, i]] : [[i, i + m - 1], [i - m + 1, i]] as const) {
          if (s0! < 0 || e0! >= n || (j >= s0! && j <= e0!)) continue;
          const [s1, e1] = [s0!, e0!];
          const gone = link(s1 - 1, s1) + link(e1, e1 + 1) - (s1 ? (e1 + 1 >= n ? to(path[s1 - 1]!) : cost(path[s1 - 1]!, path[e1 + 1]!)) : e1 + 1 >= n ? 0 : from(path[e1 + 1]!));
          if (gone - d <= LEAST - Math.max(link(j, j + 1), link(j - 1, j))) continue;
          const other = path[i === s1 ? e1 : s1]!;
          // c의 뒤: c → a … other → 다음. c의 앞: 앞 → other … a → c
          for (const k of [j, j - 1]) {
            if (k >= s1 - 1 && k <= e1) continue;
            const add = k === j ? d + (j + 1 >= n ? to(other) : cost(other, path[j + 1]!)) - link(j, j + 1) : d + (j ? cost(path[j - 1]!, other) : from(other)) - link(j - 1, j);
            if (gone - add <= LEAST) continue;
            carry(s1, e1, k, k === j ? i !== s1 : i === s1);
            return true;
          }
        }
    }
    return false;
  };
  const queue: number[] = [];
  const waits = new Uint8Array(n);
  const wake = (k: number): void => {
    if (k < 0 || k >= n || waits[path[k]!]) return;
    waits[path[k]!] = 1;
    queue.push(path[k]!);
  };
  function* settle(): Generator<void> {
    let told = work;
    while (queue.length && work < WORK) {
      const a = queue.shift()!;
      waits[a] = 0;
      while (work < WORK) {
        const was = at[a]!;
        const sides = [path[was - 1], path[was + 1]];
        if (!better(a)) break;
        for (const x of [...sides, a]) if (x !== undefined) for (const k of [at[x]! - 1, at[x]!, at[x]! + 1]) wake(k);
      }
      if (work - told > 60_000) {
        told = work;
        yield;
      }
    }
    for (const a of queue) waits[a] = 0;
    queue.length = 0;
  }
  const put = (l: ArrayLike<number>): void => {
    for (let k = 0; k < n; k++) at[(path[k] = l[k]!)] = k;
  };
  const long = (): number => {
    let sum = 0;
    for (let k = 0; k <= n; k++) sum += link(k - 1, k);
    return sum;
  };
  // ── 두 차례에서 시작한다 ──
  const greedy: number[] = [];
  const used = new Uint8Array(n);
  for (let k = 0, last = -1; k < n; k++) {
    let [b, d] = [-1, Infinity];
    if (last >= 0) for (let q = 0; q < NEAR && b < 0; q++) if (near[last * NEAR + q]! >= 0 && !used[near[last * NEAR + q]!]) b = near[last * NEAR + q]!;
    if (b < 0)
      for (let q = 0; q < n; q++) {
        const v = used[q] ? Infinity : last < 0 ? from(q) : cost(last, q);
        if (v < d || (b < 0 && !used[q])) [b, d] = [q, v];
      }
    used[(last = b)] = 1;
    greedy.push(b);
    if (k % 512 === 511) yield;
  }
  let best: Int32Array | null = null;
  let least = Infinity;
  for (const l of [first, greedy]) {
    put(l);
    for (let k = 0; k < n; k++) wake(k);
    yield* settle();
    const v = long();
    if (v < least - LEAST) [best, least] = [path.slice(), v];
  }
  // ── 흔들고 다시: 이웃한 토막 둘을 서로 바꾸고, 그 둘레만 고친다 ──
  put(best!);
  let seed = 7;
  const dice = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % m;
  const rounds = Math.min(2000, 20 * n);
  for (let r = 0; r < rounds && n > 7 && work < WORK; r++) {
    if (r % 8 === 7) yield;
    const span = Math.min(50, Math.floor(n / 3));
    const p = dice(n - 3);
    const q = Math.min(n - 2, p + 1 + dice(span));
    const e = Math.min(n - 1, q + 1 + dice(span));
    const was = path.slice(p, e + 1);
    const cut = [...was.slice(q - p + 1), ...was.slice(0, q - p + 1)];
    const old = least;
    cut.forEach((a, k) => (at[(path[p + k] = a)] = p + k));
    for (const k of [p - 1, p, p + e - q - 1, p + e - q, e, e + 1]) wake(k);
    yield* settle();
    const v = long();
    work += n;
    if (v < old - LEAST) [best, least] = [path.slice(), v];
    else put(best!);
  }
  return Array.from(best!);
}
