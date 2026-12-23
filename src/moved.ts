/**
 * 587차: 파일이 하나씩 짝지어진 폴더에서 **다른 파일로 옮겨 간 가공** 찾기(순수 셈 — DOM 없음). 짝마다 견주면 `OP10`에서 `OP20`으로 옮긴 드릴 가공은 한 짝에서 「빠짐」, 다른 짝에서
 * 「더해짐」으로만 나온다. 짝마다 짝이 없는 절삭 걸음을 모아 두었다가(`looseOf`) 다 견준 뒤 다른 짝의 것과 잇는다(`findMoved`).
 *
 * - 무엇이 같은 가공인가: 한 짝을 견줄 때(compare.ts)와 같다 — 걸음의 열쇠(공구·시작점·끝점·호의 가운데)와 값(이송·회전수·보정·냉각·작업 좌표계 — `valueBits`), 회전축 각.
 *   점은 허용치의 표가 아니라 0.0001 mm 칸의 해시로 견준다(칸의 경계를 적을 수 있는 값에서 비켜 두어 셈 오차로 갈리지 않는다). 허용치 안에서 다른 점은 옮겼다고 하지 않을 뿐이다
 * - 답이 하나일 때만 옮겼다고 한다: 빠진 곳과 더해진 곳의 수가 같고, 하나씩이거나 · 앞뒤에 이어진 걸음이 이미 정해졌거나 · 같은 폴더끼리(없으면 통틀어) 저마다 한 파일에만 있을 때.
 *   수가 다르면 하나는 정말 빠졌거나 더해진 것이라 고르지 않고 자리를 모두 돌려준다(`Doubt`)
 * - 값·공구·각이 다르거나 가공 사이의 급속이 다르면 옮긴 것이 아니라 살필 것이다(`Shift.bits`)
 *
 * - 589차: 짝이 없는 파일(새로 생기거나 없어진 파일)로 옮긴 것도 — 그 파일의 절삭 모두를 한쪽만 있는 짝으로 본다(`strayOf`). 사용자가 짝을 끊은 두 파일은 서로 잇지 않는다(`LooseRow.not`)
 *
 * 셈의 크기: 짝이 없는 절삭 걸음 수 n에 대해 O(n)(해시와 자리마다 한 번의 이어 보기), 기억은 걸음마다 35바이트쯤 — 글에서 그 줄이 차지하는 만큼이다
 */
import {
  ARC_ROW,
  CHUNK,
  DIFF_SPINDLE,
  DIFF_TURN,
  Keys,
  ONLY,
  arcAt,
  comparePaths,
  isHigh,
  mixHash,
  moveLength,
  toolKey,
  valueBits,
  viaWords,
  type ComparePath,
  type MoveValues,
  type PathCompare,
} from './compare';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_COOLANT, FLAG_INVERSE_TIME, FLAG_PER_REV, FLAG_TOOL_LENGTH } from './model';

/** Shift.bits: 공구가 다름(번호, 또는 번호는 같고 적힌 지름이 다름) */
export const DIFF_TOOL = 256;
/** Shift.bits: 이어진 절삭 사이의 급속이 다름 */
export const DIFF_RAPID = 512;

/** 한 짝의 한쪽에서 짝이 없는 절삭 걸음들(차례대로) */
export interface Loose extends Pick<ComparePath, 'kind' | 'dialect' | 'units' | 'tools'> {
  n: number;
  /** 길의 해시(걸음마다 둘) */
  key: Uint32Array;
  line: Uint32Array;
  /** 바로 앞 절삭도 짝이 없으면 그 사이 급속의 해시(0이 아님), 아니면 0 */
  gap: Uint32Array;
  tool: Int32Array;
  /** 걸음마다의 값, 그 뒤에 한 걸음 안에서 바뀐 값들(more의 번호) */
  vals: MoveValues;
  /** 한 직선을 여러 이동으로 적으며 값을 바꾼 걸음: [여기까지(0…1), vals의 번호] */
  more: Map<number, [number, number][]>;
  /** 회전축 각의 번호(PathCompare.angles·dirs), 그 각에 이르기까지 거친 것의 해시(걸음마다 [모두, G 코드만]) */
  turn?: Int32Array;
  via?: Uint32Array;
  angles: Float64Array;
  dirs: Float64Array;
  axes: number;
  /** 589차: 저쪽 어디에도 같은 길이 없어 뺀 걸음의 수(thin) */
  gone?: number;
}

/** 한 짝의 두 쪽(빠진 것·더해진 것). 모을 메모리가 모자랐으면 'lost' */
export type LoosePair = readonly [Loose | null, Loose | null] | 'lost' | null;

const SEED = 0x2545f491;
/** 추정 안전 높이(프로그램마다 다른 값)는 한 값으로 본다 */
const HIGH = 0x7ffffff1;
/** 0.0001 mm(각은 0.001도)의 칸. 적을 수 있는 값은 칸의 3/10 자리라 셈 오차로 옆 칸에 가지 않는다 */
const cell = (v: number, fine = 1e4): number => Math.floor(v * fine + 0.3);

/** 견준 결과의 한쪽에서 짝이 없는 절삭을 모은다(없으면 null) */
export function* looseOf(c: PathCompare, p: ComparePath, side: 0 | 1): Generator<void, Loose | null> {
  const s = side ? c.b : c.a;
  const state = side ? c.stateB : c.stateA;
  const m = p.moves;
  let n = 0;
  for (let i = 0; i < s.n; i++) if (s.cut[i] && state[i] === ONLY) n++;
  if (!n) return null;
  const out: Loose = {
    kind: p.kind,
    dialect: p.dialect,
    units: p.units,
    tools: p.tools,
    n,
    key: new Uint32Array(n * 2),
    line: new Uint32Array(n),
    gap: new Uint32Array(n),
    tool: new Int32Array(n),
    vals: m,
    more: new Map(),
    ...(s.turn ? { turn: new Int32Array(n), via: new Uint32Array(n * 2) } : {}),
    angles: c.angles.xyz.slice(0, c.angles.n * 3),
    dirs: c.dirs.xyz.slice(0, c.dirs.n * 3),
    axes: c.axes,
  };
  /** 값을 베낄 이동 */
  const from: number[] = [];
  const later: [number, [number, number][]][] = [];
  const e = s.ends;
  const point = (h: number, o: number, high: boolean): number => mixHash(mixHash(mixHash(h, cell(e[o]!)), cell(e[o + 1]!)), high ? HIGH : cell(e[o + 2]!));
  const q = [0, 0, 0];
  const uniform = valueBits(p, m, p, m);
  const viaHash = c.via.map((t): [number, number] => {
    let [all, codes] = [t ? SEED : 0, 0];
    for (const w of viaWords(t)) {
      if (w[0] === 'G') for (const ch of w) (all = mixHash(all, ch.charCodeAt(0))), (codes = mixHash(codes || SEED, ch.charCodeAt(0)));
      else for (const v of place(out, +w)) all = mixHash(all, v);
    }
    return [all, codes];
  });
  let k = 0;
  let gap = SEED;
  let open = false;
  for (let i = 0; i < s.n; i++) {
    if (!(i % CHUNK)) yield;
    const o = i * 6;
    const [x0, x1] = [s.first[i]!, s.last[i]!];
    const end = isHigh(m.flags, m.count, x1 + 1);
    if (!s.cut[i]) {
      gap = point(gap, o + 3, end);
      continue;
    }
    const was = open;
    open = state[i] === ONLY;
    if (open) {
      const start = isHigh(m.flags, m.count, x0);
      for (let t = 0; t < 2; t++) {
        let h = point(point(mixHash(SEED, t), o, start), o + 3, end);
        if (s.arc[i]! >= 0)
          for (const at of [0.5, 0.25]) {
            arcAt(e, o, s.arcs, s.arc[i]! * ARC_ROW, at, q);
            for (const v of q) h = mixHash(h, cell(v));
          }
        out.key[k * 2 + t] = h;
      }
      out.line[k] = m.line[x0]!;
      out.gap[k] = was ? gap | 1 : 0;
      out.tool[k] = m.tool[x0]!;
      if (s.turn) {
        out.turn![k] = s.turn[i]!;
        out.via!.set(viaHash[s.via![i]!]!, k * 2);
      }
      from.push(x0);
      for (let x = x0 + 1; x <= x1; x++)
        if (uniform(x0, x)) {
          // 한 걸음 안에서 값이 바뀐다: 자리마다(움직이지 않는 이동은 빼고)
          let total = 0;
          for (let y = x0; y <= x1; y++) total += moveLength(p, y);
          const list: [number, number][] = [];
          let at = 0;
          for (let y = x0; y <= x1; y++) {
            const l = moveLength(p, y) / total;
            if (l <= 1e-9) continue;
            at += l;
            if (list.length && !uniform(list[list.length - 1]![1], y)) list[list.length - 1]![0] = at;
            else list.push([at, y]);
          }
          if (list.length > 1) later.push([k, list]);
          else if (list.length) from[k] = list[0]![1];
          break;
        }
      k++;
    }
    gap = SEED;
  }
  for (const [i, list] of later) out.more.set(i, list.map(([at, x]) => [at, from.push(x) - 1]));
  const pick = <T extends Float32Array | Uint16Array | Int16Array | Uint8Array>(a: T): T => {
    const b = new (a.constructor as new (n: number) => T)(from.length);
    for (let i = 0; i < from.length; i++) b[i] = a[from[i]!]!;
    return b;
  };
  yield;
  out.vals = { feed: pick(m.feed), spindle: pick(m.spindle), flags: pick(m.flags), hNum: pick(m.hNum), dNum: pick(m.dNum), wcs: pick(m.wcs) };
  return out;
}

const NOTHING: Omit<ComparePath, 'kind' | 'dialect' | 'units'> = {
  moves: {
    count: 0,
    kind: new Uint8Array(0),
    points: new Float64Array(3),
    line: new Uint32Array(0),
    tool: new Int32Array(0),
    feed: new Float32Array(0),
    spindle: new Float32Array(0),
    flags: new Uint16Array(0),
    modal: new Uint16Array(0),
    hNum: new Int16Array(0),
    dNum: new Int16Array(0),
    arc: new Int32Array(0),
    wcs: new Uint8Array(0),
  },
  arcs: { center: new Float64Array(0), plane: new Uint8Array(0), sweep: new Float64Array(0) },
  tools: [],
};
/** 589차: 짝이 없는 파일의 절삭 전부 — 아무것도 없는 프로그램과 견준 것과 같다 */
export function* strayOf(p: ComparePath): Generator<void, Loose | null> {
  return yield* looseOf(yield* comparePaths(p, { ...NOTHING, kind: p.kind, dialect: p.dialect, units: p.units }), p, 0);
}

/**
 * 589차: 한쪽에 나온 길의 해시들(크기가 정해진 표 — 없는 것을 있다고 할 수는 있어도 있는 것을 없다고 하지는 않는다). 짝이 없는 파일이 많고 길 때 저쪽에 같은 길이 없는 걸음을 바로 버린다
 */
export class Ways {
  private readonly bits = new Uint32Array(1 << 19);
  any = false;
  add(l: Loose): void {
    this.any = true;
    for (let i = 0; i < l.n; i++) this.bits[l.key[i * 2]! >>> 13]! |= 1 << (l.key[i * 2]! >>> 8);
  }
  has(key: number): boolean {
    return !!(this.bits[key >>> 13]! & (1 << (key >>> 8)));
  }
}
/** 저쪽(ways)에 같은 길이 있을 수 있는 걸음만 남긴다. 버린 것을 사이에 둔 걸음은 이어진 것으로 보지 않는다. 수는 gone에 */
export function thin(l: Loose, ways: Ways): Loose {
  const keep: number[] = [];
  /** 앞 번호 → 남은 번호 */
  const now = new Int32Array(l.n).fill(-1);
  for (let i = 0; i < l.n; i++) if (ways.has(l.key[i * 2]!)) now[i] = keep.push(i) - 1;
  const n = keep.length;
  if (n === l.n) return l;
  const from = keep.slice();
  const more: Loose['more'] = new Map();
  for (const [i, list] of l.more) if (now[i]! >= 0) more.set(now[i]!, list.map(([at, x]) => [at, from.push(x) - 1]));
  const pick = <T extends Uint32Array | Int32Array | Float32Array | Uint16Array | Int16Array | Uint8Array>(a: T, of: readonly number[], wide = 1): T => {
    const b = new (a.constructor as new (n: number) => T)(of.length * wide);
    of.forEach((i, k) => {
      for (let w = 0; w < wide; w++) b[k * wide + w] = a[i * wide + w]!;
    });
    return b;
  };
  const { feed, spindle, flags, hNum, dNum, wcs } = l.vals;
  const gap = pick(l.gap, keep);
  keep.forEach((i, k) => !(k && keep[k - 1] === i - 1) && (gap[k] = 0));
  return {
    ...l,
    n,
    key: pick(l.key, keep, 2),
    line: pick(l.line, keep),
    gap,
    tool: pick(l.tool, keep),
    vals: { feed: pick(feed, from), spindle: pick(spindle, from), flags: pick(flags, from), hNum: pick(hNum, from), dNum: pick(dNum, from), wcs: pick(wcs, from) },
    more,
    ...(l.turn ? { turn: pick(l.turn, keep), via: pick(l.via!, keep, 2) } : {}),
    gone: (l.gone ?? 0) + l.n - n,
  };
}

/** 각의 번호 → 견줄 정수들(각 셋, 또는 벡터 셋과 표지) */
function place(l: Pick<Loose, 'angles' | 'dirs'>, id: number): number[] {
  const [t, o, fine] = id < 0 ? [l.dirs, (-1 - id) * 3, 1e4] : [l.angles, id * 3, 1e3];
  return [cell(t[o]!, fine), cell(t[o + 1]!, fine), cell(t[o + 2]!, fine), id < 0 ? 1 : 0];
}
const ZERO = [0, 0, 0, 0];

/** 자리 하나: [짝의 번호, 그 짝에서 걸음의 번호] */
export type Spot = readonly [row: number, step: number];
/** 옮겨 간 가공 하나(한 공구로 이어진 절삭 n걸음). bits = 옮기며 달라진 것(없으면 0) */
export interface Shift {
  from: Spot;
  to: Spot;
  n: number;
  bits: number;
  /** 달라진 자리가 몇 곳인가와, 그 가운데 앞의 `SHOWN`곳: 무엇이, 어느 걸음에서(빠진 쪽·더해진 쪽) */
  places: number;
  parts: { bits: number; at: readonly [number, number] }[];
}
const SHOWN = 4;
/** 어느 것이 어느 것인지 정하지 못한 가공: 빠진 자리와 더해진 자리 모두 */
export interface Doubt {
  from: Spot[];
  to: Spot[];
  n: number;
}
export interface Found {
  moved: Shift[];
  changed: Shift[];
  doubt: Doubt[];
  /** 옮긴 것(moved)을 뺀 빠진 절삭·더해진 절삭의 수 */
  left: readonly [number, number];
}

/** 견준 짝 하나: 빠진 것·더해진 것과, 어느 폴더의 짝인가 */
export interface LooseRow {
  loose: readonly [Loose | null, Loose | null];
  folder: string;
  /** 589차: 이 짝의 빠진 것과 잇지 않을 짝(차례 번호) — 사용자가 짝을 끊은 두 파일 */
  not?: ReadonlySet<number>;
}

/** 한쪽을 통틀어 이은 것 */
class Pool {
  readonly n: number;
  /** 걸음마다 짝의 번호, 짝마다 첫 걸음 */
  readonly row: Int32Array;
  readonly at: Int32Array;
  readonly list: (Loose | null)[];
  /** 저쪽의 짝(−1 = 없음), 그것이 같은 파일 안의 것인가 */
  readonly mate: Int32Array;
  readonly inside: Uint8Array;
  /** 더 꼼꼼한 단계에서 답이 여럿이던 걸음: 덜 꼼꼼히 보면 수가 맞더라도 잇지 않는다 */
  readonly stuck: Uint8Array;
  constructor(rows: readonly LooseRow[], side: 0 | 1) {
    this.list = rows.map((r) => r.loose[side]);
    this.at = new Int32Array(rows.length + 1);
    this.list.forEach((l, r) => (this.at[r + 1] = this.at[r]! + (l?.n ?? 0)));
    this.n = this.at[rows.length]!;
    this.row = new Int32Array(this.n);
    this.list.forEach((_, r) => this.row.fill(r, this.at[r], this.at[r + 1]));
    this.mate = new Int32Array(this.n).fill(-1);
    this.inside = new Uint8Array(this.n);
    this.stuck = new Uint8Array(this.n);
  }
  of(x: number): [Loose, number] {
    const r = this.row[x]!;
    return [this.list[r]!, x - this.at[r]!];
  }
  gap(x: number): number {
    const [l, i] = this.of(x);
    return l.gap[i]!;
  }
  spot(x: number): Spot {
    return [this.row[x]!, x - this.at[this.row[x]!]!];
  }
}

const floats = new Float32Array(1);
const words = new Uint32Array(floats.buffer);
const f32 = (v: number): number => ((floats[0] = Number.isNaN(v) ? -1 : v), words[0]!);

/** 짝이 없는 절삭들을 다른 짝의 것과 잇는다. 이을 것이 하나도 없으면 null */
export function* findMoved(rows: readonly LooseRow[]): Generator<void, Found | null> {
  const pools = [new Pool(rows, 0), new Pool(rows, 1)] as const;
  const [a, b] = pools;
  if (!a.n || !b.n || rows.length < 2) return null;
  const tools = new Map<string, number>();
  const toolIds = pools.map((p) => p.list.map((l) => new Map(l?.tools.map((t) => [t.number, tools.get(toolKey(t)) ?? (tools.set(toolKey(t), tools.size + 1), tools.size)]))));
  const seven = new Int32Array(7);
  /** 값과 각의 해시 */
  const values = (l: Loose, i: number): number => {
    const { feed, spindle, flags, hNum, dNum, wcs } = l.vals;
    let h = SEED;
    for (const [at, x] of l.more.get(i) ?? [[0, i] as const]) {
      const f = flags[x]!;
      h = mixHash(h, cell(at, 1e6));
      h = mixHash(h, f & (FLAG_INVERSE_TIME | FLAG_PER_REV | FLAG_COMP_LEFT | FLAG_COMP_RIGHT | FLAG_COOLANT | FLAG_TOOL_LENGTH));
      h = mixHash(h, f32(feed[x]! * (l.units === 'inch' && !(f & FLAG_INVERSE_TIME) ? 25.4 : 1)));
      h = mixHash(h, f32(spindle[x]!));
      h = mixHash(h, f & (FLAG_COMP_LEFT | FLAG_COMP_RIGHT) ? dNum[x]! : -9);
      h = mixHash(h, f & FLAG_TOOL_LENGTH ? hNum[x]! : -9);
      h = mixHash(h, wcs[x]!);
    }
    for (const v of l.turn ? place(l, l.turn[i]!) : ZERO) h = mixHash(h, v);
    return h;
  };

  /** 열쇠마다 아직 잇지 않은 수(빠진 것·더해진 것), 걸음마다의 열쇠, 열쇠마다의 자리들 — 마지막 단계의 것이 남는다 */
  let left: [Int32Array, Int32Array] = [new Int32Array(0), new Int32Array(0)];
  let ids: Int32Array[] = [];
  let lists: [Int32Array, Int32Array][] = [];
  /** 하나씩 잇는 단계: 0 = 공구·값까지 같음, 1 = 공구까지, 2 = 길만 */
  for (const stage of [0, 1, 2]) {
    const keys = new Keys();
    ids = [];
    for (const [side, p] of pools.entries()) {
      const id = new Int32Array(p.n).fill(-1);
      for (let x = 0; x < p.n; x++) {
        if (!(x % CHUNK)) yield;
        if (p.mate[x]! >= 0) continue;
        const [l, i] = p.of(x);
        seven[0] = l.key[i * 2]!;
        seven[1] = l.key[i * 2 + 1]!;
        seven[2] = stage < 2 ? (toolIds[side]![p.row[x]!]!.get(l.tool[i]!) ?? 0) : 0;
        seven[3] = stage ? 0 : values(l, i);
        id[x] = keys.id(seven);
      }
      ids.push(id);
    }
    unbar(rows, pools, ids as [Int32Array, Int32Array], keys.n);
    yield;
    lists = ids.map((id) => buckets(id, keys.n)) as typeof lists;
    left = [new Int32Array(keys.n), new Int32Array(keys.n)];
    for (let k = 0; k < keys.n; k++) for (const s of [0, 1] as const) left[s][k] = lists[s]![0][k + 1]! - lists[s]![0][k]!;
    const stuck = new Uint8Array(keys.n);
    pools.forEach((p, s) => p.stuck.forEach((v, x) => v && ids[s]![x]! >= 0 && (stuck[ids[s]![x]!] = 1)));
    // 같은 파일 안에서 차례만 바뀐 것이 먼저다(한 짝을 견줄 때 차례가 엇갈려 남은 것)
    for (let k = 0; k < keys.n; k++) {
      if (!(k % CHUNK)) yield;
      if (!left[0][k] || !left[1][k] || stuck[k]) continue;
      const [[sa, la], [sb, lb]] = lists as [[Int32Array, Int32Array], [Int32Array, Int32Array]];
      for (let i = sa[k]!, j = sb[k]!; i < sa[k + 1]! && j < sb[k + 1]!; ) {
        const [x, y] = [la[i]!, lb[j]!];
        const d = a.row[x]! - b.row[y]!;
        if (!d) {
          a.mate[x] = y;
          b.mate[y] = x;
          a.inside[x] = b.inside[y] = stage + 1;
          left[0][k]!--;
          left[1][k]!--;
        }
        if (d <= 0) i++;
        if (d >= 0) j++;
      }
    }
    yield* settle(pools, ids as [Int32Array, Int32Array], lists as [[Int32Array, Int32Array], [Int32Array, Int32Array]], left, stuck, rows);
    pools.forEach((p, s) => ids[s]!.forEach((k, x) => k >= 0 && p.mate[x]! < 0 && left[0][k] && left[1][k] && (p.stuck[x] = 1)));
  }

  const res: Found = { moved: [], changed: [], doubt: [], left: [0, 0] };
  const rest = pools.map((p) => p.list.reduce((n, l) => n + (l?.gone ?? 0), p.n));
  const diffs = new Map<number, ReturnType<typeof stepBits>>();
  /** 걸음 x가 그 짝과 다른 것(이송·공구·각 …) */
  const bitsOf = (x: number, first: boolean): number => {
    const y = a.mate[x]!;
    const at = a.row[x]! * rows.length + b.row[y]!;
    let f = diffs.get(at);
    if (!f) diffs.set(at, (f = stepBits(a.list[a.row[x]!]!, b.list[b.row[y]!]!)));
    return f(x - a.at[a.row[x]!]!, y - b.at[b.row[y]!]!, first);
  };
  for (let x = 0; x < a.n; ) {
    if (a.mate[x]! < 0 || a.inside[x]) {
      if (a.inside[x] === 1) rest[0]!--, rest[1]!--;
      if (!(++x % CHUNK)) yield;
      continue;
    }
    const x0 = x;
    const y0 = a.mate[x]!;
    let bits = bitsOf(x, true);
    const it: Shift = { from: a.spot(x0), to: b.spot(y0), n: 0, bits, places: 0, parts: [] };
    const part = (): void => {
      if (bits && ++it.places <= SHOWN) it.parts.push({ bits, at: [a.spot(x)[1], b.spot(a.mate[x]!)[1]] });
    };
    part();
    for (x++; x < a.n && a.gap(x) && a.mate[x] === y0 + x - x0 && !a.inside[x] && b.gap(a.mate[x]!); x++) {
      if (!(x % CHUNK)) yield;
      const [[l, i], [m, j]] = [a.of(x), b.of(a.mate[x]!)];
      if (l.tool[i] !== l.tool[i - 1] || m.tool[j] !== m.tool[j - 1]) break;
      const next = bitsOf(x, false);
      if (l.gap[i] !== m.gap[j]) it.bits |= DIFF_RAPID;
      if (next === bits && (!bits || steady(l, i, m, j, bits))) continue;
      it.bits |= bits = next;
      part();
    }
    it.n = x - x0;
    if (it.bits) res.changed.push(it);
    else {
      res.moved.push(it);
      rest[0]! -= it.n;
      rest[1]! -= it.n;
    }
  }
  // 정하지 못한 것: 길이 같은 것이 양쪽에 남았다. 앞뒤로 이어진 것은 하나로
  const [ia, ib] = ids as [Int32Array, Int32Array];
  const seen = new Uint8Array(left[0].length);
  const free = (s: 0 | 1, k: number): number[] => {
    const [at, list] = lists[s]!;
    const l: number[] = [];
    for (let i = at[k]!; i < at[k + 1]!; i++) if (pools[s].mate[list[i]!]! < 0) l.push(list[i]!);
    return l;
  };
  for (let x = 0; x < a.n; x++) {
    if (!(x % CHUNK)) yield;
    const k = ia[x]!;
    if (k < 0 || a.mate[x]! >= 0 || seen[k] || !left[1][k]) continue;
    seen[k] = 1;
    const from = free(0, k);
    const to = free(1, k);
    let n = 1;
    for (; ; n++) {
      // 모든 자리에서 다음 걸음이 같은 것이면 함께(그 열쇠의 자리가 이것뿐일 때)
      const z = x + n;
      const next = z < a.n ? ia[z]! : -1;
      if (next < 0 || seen[next] || left[0][next] !== from.length || left[1][next] !== to.length) break;
      const go = (p: Pool, id: Int32Array, l: readonly number[]): boolean =>
        l.every((v) => v + n < p.n && id[v + n] === next && p.mate[v + n]! < 0 && p.gap(v + n) !== 0 && p.of(v + n)[0].tool[p.of(v + n)[1]] === p.of(v)[0].tool[p.of(v)[1]]);
      if (!go(a, ia, from) || !go(b, ib, to)) break;
      seen[next] = 1;
    }
    res.doubt.push({ from: from.map((v) => a.spot(v)), to: to.map((v) => b.spot(v)), n });
  }
  res.left = [rest[0]!, rest[1]!];
  return res.moved.length + res.changed.length + res.doubt.length ? res : null;
}

/**
 * 이을 수 있는 곳이 잇지 않기로 한 짝(LooseRow.not)뿐인 걸음을 이 단계의 셈에서 뺀다 — 나머지끼리 수가 맞으면 답은 하나다.
 * 열쇠마다 그것이 든 짝의 수와, 그 가운데 끊은 짝의 수를 센다(끊은 짝이 없으면 아무것도 세지 않는다)
 */
function unbar(rows: readonly LooseRow[], pools: readonly [Pool, Pool], ids: readonly [Int32Array, Int32Array], count: number): void {
  const not = [rows.map((r) => [...(r.not ?? [])]), rows.map((): number[] => [])] as const;
  if (!not[0].some((l) => l.length)) return;
  not[0].forEach((l, r) => l.forEach((t) => not[1][t]!.push(r)));
  const seen = new Int32Array(count).fill(-1);
  let turn = 0;
  /** 그 짝에 든 열쇠마다 한 번씩 센다 */
  const tally = (n: Int32Array, s: 0 | 1, r: number, by: number): void => {
    const p = pools[s];
    for (let x = p.at[r]!; x < p.at[r + 1]!; x++) {
      const k = ids[s][x]!;
      if (k < 0 || seen[k] === turn) continue;
      seen[k] = turn;
      n[k]! += by;
    }
    turn++;
  };
  const all = [new Int32Array(count), new Int32Array(count)] as const;
  rows.forEach((_, r) => ([0, 1] as const).forEach((s) => tally(all[s], s, r, 1)));
  const off: [number[], number[]] = [[], []];
  const hit = new Int32Array(count);
  for (const s of [0, 1] as const)
    not[s].forEach((far, r) => {
      if (!far.length) return;
      const o = s ? 0 : 1;
      for (const t of far) tally(hit, o, t, 1);
      for (let x = pools[s].at[r]!; x < pools[s].at[r + 1]!; x++) {
        const k = ids[s][x]!;
        if (k >= 0 && hit[k] && hit[k] === all[o][k]) off[s].push(x);
      }
      for (const t of far) tally(hit, o, t, -1);
    });
  for (const s of [0, 1] as const) for (const x of off[s]) ids[s][x] = -1;
}

/** 달라진 값이 앞 걸음과 같은 값에서 같은 값으로인가(「F300 → F350」 한 줄로 묶는다). 회전수가 양쪽 모두 걸음마다 바뀌는 것(주속 일정 G96)과 함께 도는 각은 한 가공이다 */
function steady(l: Loose, i: number, m: Loose, j: number, bits: number): boolean {
  if (l.more.has(i) || l.more.has(i - 1) || m.more.has(j) || m.more.has(j - 1)) return false;
  const [p, q] = [valueBits(l, l.vals, l, l.vals)(i - 1, i) & bits, valueBits(m, m.vals, m, m.vals)(j - 1, j) & bits];
  return !((p | q) & ~DIFF_SPINDLE) && p === q;
}

/** 열쇠마다의 자리들: [열쇠의 첫 자리(끝은 다음 열쇠의 첫 자리), 걸음들(차례대로)] */
function buckets(ids: Int32Array, count: number): [Int32Array, Int32Array] {
  const at = new Int32Array(count + 2);
  for (const k of ids) if (k >= 0) at[k + 2]!++;
  for (let k = 2; k < at.length; k++) at[k]! += at[k - 1]!;
  const list = new Int32Array(at[count + 1]!);
  for (let x = 0; x < ids.length; x++) if (ids[x]! >= 0) list[at[ids[x]! + 1]!++] = x;
  return [at, list];
}

/**
 * 답이 하나인 것을 모두 잇는다. 열쇠마다 양쪽에 남은 수가 같을 때만 — 다르면 어느 하나는 옮긴 것이 아니다.
 * 걸음마다 한 번만 이어지고 이어질 때 앞뒤만 보므로 O(n). 한 바퀴(이은 것들의 앞뒤)를 한꺼번에 정해 앞뒤를 바꿔 견줘도 같은 짝이 나온다
 */
function* settle([a, b]: readonly [Pool, Pool], [ia, ib]: readonly [Int32Array, Int32Array], lists: readonly [[Int32Array, Int32Array], [Int32Array, Int32Array]], left: readonly [Int32Array, Int32Array], stuck: Uint8Array, rows: readonly LooseRow[]): Generator<void> {
  const free = (s: 0 | 1, k: number): number[] => {
    const [at, list] = lists[s];
    const p = s ? b : a;
    const l: number[] = [];
    for (let i = at[k]!; i < at[k + 1]!; i++) if (p.mate[list[i]!]! < 0) l.push(list[i]!);
    return l;
  };
  let front: [number, number][] = [];
  const link = (x: number, y: number): void => {
    if (rows[a.row[x]!]!.not?.has(b.row[y]!)) return;
    a.mate[x] = y;
    b.mate[y] = x;
    front.push([x, y]);
  };
  let work = 0;
  /** 이은 것의 앞뒤로 번져 간다 */
  const spread = function* (): Generator<void> {
    while (front.length) {
      const now = front;
      front = [];
      const single = new Set<number>();
      for (const [x] of now) {
        const k = ia[x]!;
        left[1][k]!--;
        if (--left[0][k]! === 1 && left[1][k] === 1) single.add(k);
      }
      const [px, py] = [new Map<number, number>(), new Map<number, number>()];
      for (const [x, y] of now)
        for (const d of [1, -1]) {
          const [u, v] = [x + d, y + d];
          if (!(++work % CHUNK)) yield;
          if (u < 0 || v < 0 || u >= a.n || v >= b.n || !(d > 0 ? a.gap(u) && b.gap(v) : a.gap(x) && b.gap(y))) continue;
          if (ia[u]! < 0 || ia[u] !== ib[v] || a.mate[u]! >= 0 || b.mate[v]! >= 0 || stuck[ia[u]!] || left[0][ia[u]!] !== left[1][ia[u]!]) continue;
          // 앞에서 온 답과 뒤에서 온 답이 다르면 정하지 않는다
          px.set(u, (px.get(u) ?? v) === v ? v : -1);
          py.set(v, (py.get(v) ?? u) === u ? u : -1);
        }
      for (const [u, v] of px) if (v >= 0 && py.get(v) === u) link(u, v);
      for (const k of single) {
        const [x, y] = [free(0, k), free(1, k)];
        if (x.length === 1 && y.length === 1) link(x[0]!, y[0]!);
      }
    }
  };
  for (let k = 0; k < left[0].length; k++) {
    if (!(k % CHUNK)) yield;
    if (left[0][k] === 1 && left[1][k] === 1 && !stuck[k]) link(free(0, k)[0]!, free(1, k)[0]!);
  }
  yield* spread();
  // 되풀이된 가공: 같은 폴더끼리 저마다 한 파일에만 있으면 차례대로. 폴더로 갈리지 않으면 통틀어 한 파일에서 한 파일로일 때
  for (let k = 0; k < left[0].length; k++) {
    if (!(k % CHUNK)) yield;
    if (left[0][k]! < 2 || left[0][k] !== left[1][k] || stuck[k]) continue;
    const [x, y] = [free(0, k), free(1, k)];
    const by = (l: readonly number[], p: Pool): Map<string, number[]> => {
      const m = new Map<string, number[]>();
      for (const v of l) {
        const f = rows[p.row[v]!]!.folder;
        const was = m.get(f);
        if (was) was.push(v);
        else m.set(f, [v]);
      }
      return m;
    };
    const one = (l: readonly number[], p: Pool): boolean => l.every((v) => p.row[v] === p.row[l[0]!]);
    const [fx, fy] = [by(x, a), by(y, b)];
    const each = [...fx].map(([f, l]) => [l, fy.get(f) ?? []] as const);
    const parts = each.every(([l, m]) => l.length === m.length && one(l, a) && one(m, b)) ? each : one(x, a) && one(y, b) ? [[x, y] as const] : [];
    for (const [l, m] of parts) l.forEach((v, i) => link(v, m[i]!));
    if (parts.length) yield* spread();
  }
}

/** 두 짝의 걸음 i·j가 어디가 다른가. first = 이어진 가공의 첫 걸음(그 앞에 거친 각은 가공이 아니라 다가오는 길이다) */
function stepBits(l: Loose, m: Loose): (i: number, j: number, first: boolean) => number {
  const bits = valueBits(l, l.vals, m, m.vals);
  const mm = (p: Loose): number => (p.units === 'inch' ? 25.4 : 1);
  const tool = new Map<string, number>();
  const tools = (x: number, y: number): number => {
    const key = `${x} ${y}`;
    let r = tool.get(key);
    if (r === undefined) {
      const [t, u] = [l.tools.find((q) => q.number === x), m.tools.find((q) => q.number === y)];
      const named = (t ? toolKey(t) : `T${x}`) === (u ? toolKey(u) : `T${y}`);
      r = named && (t?.diameter === undefined || u?.diameter === undefined || Math.abs(t.diameter * mm(l) - u.diameter * mm(m)) <= 0.002) ? 0 : DIFF_TOOL;
      tool.set(key, r);
    }
    return r;
  };
  return (i, j, first) => {
    let r = tools(l.tool[i]!, m.tool[j]!);
    const [p, q] = [l.turn ? place(l, l.turn[i]!) : ZERO, m.turn ? place(m, m.turn[j]!) : ZERO];
    const seen = first ? 1 : 0;
    if (p.some((v, k) => v !== q[k]) || (l.via?.[i * 2 + seen] ?? 0) !== (m.via?.[j * 2 + seen] ?? 0)) r |= DIFF_TURN;
    const [u, v] = [l.more.get(i), m.more.get(j)];
    if (!u && !v) return r | bits(i, j);
    // 걸음 안에서 값이 바뀌면 같은 자리끼리
    const [x, y] = [u ?? [[1, i] as const], v ?? [[1, j] as const]];
    for (let s = 0, t = 0, at = 0; s < x.length && t < y.length; ) {
      const to = Math.min(x[s]![0], y[t]![0]);
      if (to - at > 1e-9) r |= bits(x[s]![1], y[t]![1]);
      at = to;
      if (x[s]![0] <= to + 1e-9) s++;
      if (y[t]![0] <= to + 1e-9) t++;
    }
    return r;
  };
}
