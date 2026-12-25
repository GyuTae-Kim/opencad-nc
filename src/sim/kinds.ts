/**
 * 606차: 공구 하나가 한 일을 **가공**(황삭 · 벽 다듬기 …)으로 나눈다 — 「보통 부피율」을 가공마다 내기 위한 것(load.ts).
 *
 * 한 공구로 황삭과 다듬기를 하면 두 값이 섞여, 다듬다가 정말로 많이 깎인 곳은 황삭의 보통 값에 묻히고, 다듬는 시간이 더 길면 거꾸로 멀쩡한 황삭이 모두 「몇 배」가 된다.
 *
 * 나누는 근거는 프로그램이 스스로 말한 것(이송 · 회전수 · 멈춤)과, 굵게 깎은 데를 다시 얇게 따라가는 것뿐이다. **깊이가 바뀐 것만으로는 나누지 않는다** — 그것이 찾는 것이다(빠뜨린 층, 갑자기 깊어진 홈).
 * 잘게 나뉘어 「보통」이 뜻을 잃지 않게:
 *
 * | 꼴 | 어떻게 |
 * |---|---|
 * | 이송이 잠깐(SHORT 줄이 안 되게) 바뀜: 귀 · 들어가는 호 · 잇는 길 | 앞의 가공에 붙임(길의 처음이면 뒤에) |
 * | 다른 이송으로 비스듬히 내려가 이어 깎음(램프 · 나선) | 뒤의 가공에 붙임 |
 * | 이동마다 이송이 다름(이송을 맞춰 주는 후처리기 · 역시간) | 모두 한 가공 |
 * | 같은 이송 · 회전수로 여러 번 나눠 깎음(층마다 황삭과 다듬기) | 떨어져 있어도 한 가공 |
 * | 모두 더해도 LEAST 줄이 안 됨(구멍 하나만 이송이 다름). 칸 반 개보다 얇게 스치기만 한 줄은 세지 않음 | 앞의 가공에 붙임 |
 * | 깎던 길 가운데서 처음 나타나고 바로 앞보다 많이 깎음(깊은 데서 이송을 줄임) | 앞의 가공에 붙임: 새 가공이면 급속으로 옮겨 가 시작한다 |
 * | 깎던 길 가운데서 처음 나타나고 드문드문 거의 깎지 않음(벽에 남은 부스러기를 제 이송으로 훑음) | 앞의 가공에 붙임 |
 * | 보통 값이 비슷함(ALIKE배 안) | 합침: 나누어도 답이 거의 같다 |
 * | 덜 깎는 가공의 길에 그 반도 안 되게 섞여 있음(온 폭으로 들어가는 첫 줄에 제 이송을 적음) | 그 가공에 붙임 |
 *
 * 이송도 회전수도 그대로인 다듬기는 급속이나 곧장 내려가는 이동으로 끊긴 길마다 물린 폭으로 가린다: 폭이 THIN배 넘게 벌어진 두 무리로 갈리고, 굵은 것이 먼저 나오고, 얇은 것은 굵게 깎은 데보다 깊이 들어가지 않을 때.
 * (첫 층만 깊고 그 아래를 얇게 깎아 내려간 것은 그래서 나누지 않는다.)
 *
 * 일의 양: 줄 수 × 가공의 갈래 수(ALIKE배씩 벌어지므로 열 남짓까지)에, 무리의 값을 줄 세우는 것을 더한 만큼. 이송이 다른 무리가 아무리 많아도 무리마다 온 줄을 다시 훑지 않는다.
 */

/** 이보다 짧은 토막은 가공으로 보지 않는다(줄 = 공구 지름의 1/4이라 지름 셋) */
const SHORT = 12;
/** 가공 하나가 되려면 모두 더해 이만큼(지름 열) */
const LEAST = 40;
const ALIKE = 1.5;
const THIN = 3;
/** 큰 값의 이만큼이 안 되면 깎는 시간으로 보지 않는다 */
export const SCRAP = 0.05;
/** 이송이 저마다 달라 하나로 말할 수 없음 */
const MIXED = -1;

/** 창 하나의 토막 수 */
export const PARTS = 4;

const FLOATS = ['along', 'rate', 'err', 'area', 'depth', 'sec', 'vol', 'feed', 'z'] as const;
const INTS = ['gid', 'move', 'stage', 'run'] as const;

/** 창 하나 */
export type Row = Record<(typeof FLOATS)[number] | (typeof INTS)[number], number>;

/** 자라는 표: 창마다 한 줄 */
export class Rows {
  n = 0;
  gid = new Int32Array(64);
  move = new Int32Array(64);
  /** 회전수와 멈춤으로 가른 번호, 급속마다 오르는 번호 */
  stage = new Int32Array(64);
  run = new Int32Array(64);
  along = new Float32Array(64);
  rate = new Float32Array(64);
  err = new Float32Array(64);
  area = new Float32Array(64);
  depth = new Float32Array(64);
  /** 마지막 토막의 시간과 이송, 앞줄부터 여기까지 걷어 낸 부피, 끝난 자리의 공구 끝 높이 */
  sec = new Float32Array(64);
  feed = new Float32Array(64);
  vol = new Float32Array(64);
  z = new Float32Array(64);
  volume = 0;

  add(r: Row): void {
    const i = this.n++;
    if (i === this.gid.length) {
      for (const k of INTS) {
        const wide = new Int32Array(i * 2);
        wide.set(this[k]);
        this[k] = wide;
      }
      for (const k of FLOATS) {
        const wide = new Float32Array(i * 2);
        wide.set(this[k]);
        this[k] = wide;
      }
    }
    this.gid[i] = r.gid;
    this.move[i] = r.move;
    this.stage[i] = r.stage;
    this.run[i] = r.run;
    this.along[i] = r.along;
    this.rate[i] = r.rate;
    this.err[i] = r.err;
    this.area[i] = r.area;
    this.depth[i] = r.depth;
    this.sec[i] = r.sec;
    this.feed[i] = r.feed;
    this.vol[i] = r.vol;
    this.z[i] = r.z;
  }
}

/** 가공 하나를 알아보는 것 */
export interface Kind {
  /** 가장 흔한 이송(단위/분). 여럿이 섞였으면 [가장 느린, 가장 빠른] */
  feed: [number, number];
  /** 같은 이송으로 굵게 깎은 데를 얇게 다시 따라감 */
  thin: boolean;
}

/** 이어 깎은 길에서 이송이 같은 토막: 줄 [from, to) */
interface Leg {
  from: number;
  to: number;
  feed: number;
  stage: number;
  run: number;
  /** 뒤에 올 것에 붙일 것 */
  loose: boolean;
  /** 앞에 붙인 짧은 토막(내려가는 길 말고)의 이송과 번호 */
  led?: string;
  group: number;
}

/** 줄 세운 값에서 거의 깎지 않는 것(위에서 1할째 값의 SCRAP배)을 뺀 가운뎃값 */
function middle(v: Float32Array): number {
  v.sort();
  const least = SCRAP * v[Math.min(v.length - 1, Math.floor(v.length * 0.9))]!;
  let k = 0;
  while (k < v.length - 1 && v[k]! <= least) k++;
  return v[(k + v.length) >> 1]!;
}

const keyOf = (l: Leg): string => `${l.stage} ${l.feed}`;

function legsOf(r: Rows, down: boolean, part: number): Leg[] {
  const legs: Leg[] = [];
  let sank = false;
  const close = (from: number, to: number): void => {
    const cur: Leg = { from, to, feed: r.feed[from]!, stage: r.stage[from]!, run: r.run[from]!, loose: false, group: -1 };
    const n = to - from;
    // 다른 이송으로 이어지기 전에 비스듬히 내려간 토막(길이의 1%보다 가파르게)
    const sinks = !down && r.z[from]! - r.z[to - 1]! > 0.01 * n * part;
    const last = legs[legs.length - 1];
    if (last?.run === cur.run) {
      const had = last.to - last.from;
      if (n < SHORT && had >= SHORT) {
        last.to = to;
        return;
      }
      if (last.loose) {
        legs.pop();
        cur.from = last.from;
        cur.led = last.led ?? (sank ? undefined : keyOf(last));
        if (n < SHORT && (last.feed !== cur.feed || last.stage !== cur.stage)) cur.feed = MIXED;
      }
    }
    cur.loose = sinks || cur.to - cur.from < SHORT;
    sank = sinks;
    legs.push(cur);
  };
  let from = -1;
  for (let i = 0; i <= r.n; i++) {
    if (i < r.n && !(r.rate[i]! > 0)) continue;
    if (from >= 0 && (i === r.n || r.feed[i] !== r.feed[from] || r.stage[i] !== r.stage[from] || r.run[i] !== r.run[from])) {
      close(from, i);
      from = -1;
    }
    if (from < 0) from = i;
  }
  return legs;
}

/**
 * 줄마다 어느 가공인지. 가공이 하나뿐이면 null.
 * down = 곧장 내려간 줄들(토막 하나가 창이다), part = 토막 하나의 길이
 */
export function kindsOf(r: Rows, down: boolean, part: number): { of: Int32Array; kinds: Kind[] } | null {
  const legs = legsOf(r, down, part);
  if (!legs.length) return null;
  // ── 이송 · 회전수 · 멈춤이 같은 것끼리 ──
  const ids = new Map<string, number>();
  const size: number[] = [];
  /** 무리마다 길에서 소재를 깎지 않은 데까지 센 토막 수 */
  const long: number[] = [];
  for (const l of legs) {
    const key = keyOf(l);
    if (!ids.has(key)) ids.set(key, ids.size);
    l.group = ids.get(key)!;
    size[l.group] ??= 0;
    long[l.group] = (long[l.group] ?? 0) + r.gid[l.to - 1]! - r.gid[l.from]! + 1;
    // 폭이 칸 반 개가 안 되게 스친 줄(절입 0)은 가공이라 할 만큼 깎은 것이 아니다
    for (let i = l.from; i < l.to; i++) if (r.depth[i]! > 0) size[l.group]!++;
  }
  if (size.length > 1) {
    // 모자란 것은 바로 앞의(없으면 뒤의) 넉넉한 것에
    let near = legs.find((l) => size[l.group]! >= LEAST)?.group;
    if (near === undefined) return null;
    for (const l of legs) {
      if (size[l.group]! >= LEAST) near = l.group;
      else l.group = near;
    }
  }
  /** 줄마다의 무리 */
  const of = new Int32Array(r.n);
  const spread = (): void => legs.forEach((l, k) => void of.fill(l.group, k ? l.from : 0, legs[k + 1]?.from ?? r.n));
  spread();
  // ── 깎던 길 가운데서 처음 나타나고 바로 앞보다 많이 깎는 것과, 드문드문 거의 깎지 않는 것 ──
  if (size.length > 1) {
    const u = usuals(r, of, size.length);
    const to = size.map((_, k) => k);
    const seen = new Set<number>();
    legs.forEach((l, k) => {
      if (seen.has(l.group)) return;
      seen.add(l.group);
      const last = legs[k - 1];
      const before = l.led !== undefined ? ids.get(l.led) : last?.run === l.run ? last.group : undefined;
      if (before === undefined || to[before] === l.group || !(u[before]! > 0)) return;
      const crumbs = u[l.group]! < SCRAP * u[before]! && size[l.group]! < 0.6 * long[l.group]!;
      if (crumbs || u[l.group]! > ALIKE * u[before]!) to[l.group] = to[before]!;
    });
    for (const l of legs) l.group = to[l.group]!;
    spread();
  }
  // ── 이송이 같은 다듬기 ──
  let groups = size.length;
  if (!down) for (const paths of pathsOf(r, of, groups)) if (thinner(r, of, paths, groups)) groups++;
  if (groups < 2) return null;
  // ── 보통 값이 비슷하면 합친다(많이 깎은 것부터) ──
  const u = usuals(r, of, groups);
  const rows = new Float64Array(groups);
  const first = new Float64Array(groups).fill(Infinity);
  of.forEach((g, i) => {
    rows[g]!++;
    first[g] = Math.min(first[g]!, i);
  });
  const kinds: { u: number; first: number; groups: number[] }[] = [];
  for (const g of [...rows.keys()].filter((k) => rows[k]! > 0).sort((a, b) => rows[b]! - rows[a]! || a - b)) {
    const like = kinds.find((k) => u[g]! <= ALIKE * k.u && k.u <= ALIKE * u[g]!);
    if (like) {
      like.groups.push(g);
      like.first = Math.min(like.first, first[g]!);
    } else kinds.push({ u: u[g]!, first: first[g]!, groups: [g] });
  }
  if (kinds.length < 2) return null;
  // 많이 깎는 것부터, 덜 깎는 길에 조금 섞여 있는 것이면 거기에 붙인다(제 이송을 적은 온 폭의 첫 줄)
  kinds.sort((a, b) => b.u - a.u);
  const kindOf = new Int32Array(groups);
  for (let n = 0; n < kinds.length - 1; ) {
    kinds.forEach((k, m) => k.groups.forEach((g) => (kindOf[g] = m)));
    const to = among(r, of, kindOf, n, kinds.length);
    if (to < 0) n++;
    else {
      kinds[to]!.groups = kinds[to]!.groups.concat(kinds[n]!.groups);
      kinds[to]!.first = Math.min(kinds[to]!.first, kinds[n]!.first);
      kinds.splice(n, 1);
    }
  }
  if (kinds.length < 2) return null;
  // 먼저 깎기 시작한 차례로
  kinds.sort((a, b) => a.first - b.first);
  kinds.forEach((k, n) => k.groups.forEach((g) => (kindOf[g] = n)));
  for (let i = 0; i < r.n; i++) of[i] = kindOf[of[i]!]!;
  // 창이 앞 토막에 걸친 줄은 많이 깎는 쪽의 것으로 본다
  if (!down) for (let i = 1; i < r.n; i++) {
    const [was, now] = [of[i - 1]!, of[i]!];
    if (was === now || r.gid[i]! - r.gid[i - 1]! >= PARTS || kinds[was]!.u < kinds[now]!.u) continue;
    for (const end = r.gid[i]! + PARTS - 1; i < r.n && of[i] === now && r.gid[i]! < end; i++) of[i] = was;
  }
  return { of, kinds: kinds.map((k, n) => ({ feed: feedOf(r, of, n), thin: k.groups.every((g) => g >= size.length) })) };
}

/** 가공 n의 줄이, 그것이 든 길들(급속에서 급속까지)에 함께 있는 덜 깎는 가공(번호가 큰 것)의 줄의 반이 안 되면 그 가운데 가장 흔한 것. 아니면 -1 */
function among(r: Rows, of: Int32Array, kindOf: Int32Array, n: number, kinds: number): number {
  const less = new Float64Array(kinds);
  let mine = 0;
  for (let from = 0, to = 0; from < r.n; from = to) {
    let has = false;
    for (; to < r.n && r.run[to] === r.run[from]; to++) {
      if (kindOf[of[to]!] !== n) continue;
      has = true;
      mine++;
    }
    if (has) for (let i = from; i < to; i++) less[kindOf[of[i]!]!]!++;
  }
  let [all, most] = [0, -1];
  for (let k = n + 1; k < kinds; k++) {
    all += less[k]!;
    if (less[k]! > (most < 0 ? 0 : less[most]!)) most = k;
  }
  return all > 2 * mine ? most : -1;
}

/** 무리마다의 보통 값 */
function usuals(r: Rows, of: Int32Array, groups: number): number[] {
  const n = new Int32Array(groups);
  for (let i = 0; i < r.n; i++) if (r.rate[i]! > 0) n[of[i]!]!++;
  const v = Array.from(n, (k) => new Float32Array(k));
  n.fill(0);
  for (let i = 0; i < r.n; i++) if (r.rate[i]! > 0) v[of[i]!]![n[of[i]!]!++] = r.rate[i]!;
  return v.map((x) => (x.length ? middle(x) : 0));
}

/** 이어 깎은 길 하나(급속과 곧장 내려가는 이동에서 끊긴다): 줄 [from, to), 물린 폭의 가운데쯤과 절입, 가장 낮은 끝, 절입이 있는 줄 수 */
interface Path {
  from: number;
  to: number;
  w: number;
  d: number;
  low: number;
  n: number;
}
/** 무리마다의 길들 */
function pathsOf(r: Rows, of: Int32Array, groups: number): Path[][] {
  const out: Path[][] = Array.from({ length: groups }, () => []);
  let p: Path | null = null;
  for (let i = 0; i < r.n; i++) {
    if (!p || of[i] !== of[i - 1] || r.gid[i]! - r.gid[i - 1]! > PARTS) out[of[i]!]!.push((p = { from: i, to: i, w: 0, d: 0, low: Infinity, n: 0 }));
    p.to = i + 1;
    p.low = Math.min(p.low, r.z[i]!);
    if (!(r.depth[i]! > 0)) continue;
    p.w += Math.log(r.area[i]! / r.depth[i]!);
    p.d += r.depth[i]!;
    p.n++;
  }
  for (const list of out)
    for (const q of list) {
      q.w = Math.exp(q.w / q.n);
      q.d /= q.n;
    }
  return out;
}

/** 한 무리의 길들 가운데, 굵게 깎은 데를 얇게 다시 따라간 것들을 새 무리 made로 옮긴다. 그런 것이 없으면 false */
function thinner(r: Rows, of: Int32Array, paths: readonly Path[], made: number): boolean {
  // 거의 스치기만 한 길은 가리지 않고 앞의 것을 따른다
  const sure = (q: Path): boolean => q.n >= SHORT && q.n * 2 > q.to - q.from;
  const long = paths.filter(sure);
  if (long.length < 2) return false;
  // 가장 크게 벌어진 데
  const by = [...long].sort((a, b) => a.w - b.w);
  const all = by.reduce((n, q) => n + q.n, 0);
  let [below, gap, line] = [0, THIN, 0];
  for (let k = 0; k < by.length - 1; k++) {
    below += by[k]!.n;
    const step = by[k + 1]!.w / by[k]!.w;
    if (below >= LEAST && all - below >= LEAST && step >= gap) [gap, line] = [step, by[k + 1]!.w];
  }
  if (!line) return false;
  let low = Infinity;
  for (const q of long) {
    if (q.w >= line) low = Math.min(low, q.low);
    else if (q.low < low - q.d / 2) return false;
  }
  /** 굵은 길과 얇은 길(짧은 것은 앞의 것을 따른다) */
  const parts: [Path[], Path[]] = [[], []];
  let thin = 0;
  for (const q of paths) {
    if (sure(q)) thin = q.w < line ? 1 : 0;
    parts[thin]!.push(q);
  }
  const [thick, fine] = parts.map((list) => {
    const v = new Float32Array(list.reduce((n, q) => n + q.to - q.from, 0));
    let n = 0;
    for (const q of list) for (let i = q.from; i < q.to; i++) v[n++] = r.rate[i]!;
    return middle(v);
  }) as [number, number];
  // 벽에 남은 부스러기를 훑는 것은 가공이 아니다
  if (fine < SCRAP * thick) return false;
  for (const q of parts[1]) of.fill(made, q.from, q.to);
  return true;
}

/** 가공 하나의 이송: 셋에 둘이 넘는 것이 있으면 그것, 아니면 범위 */
function feedOf(r: Rows, of: Int32Array, kind: number): [number, number] {
  const n = new Map<number, number>();
  let all = 0;
  for (let i = 0; i < r.n; i++) {
    if (of[i] !== kind || !(r.rate[i]! > 0)) continue;
    n.set(r.feed[i]!, (n.get(r.feed[i]!) ?? 0) + 1);
    all++;
  }
  let [lo, hi] = [Infinity, 0];
  for (const [f, k] of n) {
    if (k * 3 > all * 2) return [f, f];
    lo = Math.min(lo, f);
    hi = Math.max(hi, f);
  }
  return [lo, hi];
}
