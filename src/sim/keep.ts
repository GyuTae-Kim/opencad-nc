/**
 * 604차: 목표 모양과 견준 뒤에도 워커에 간직하는 것(순수 셈 — 워커와 시험이 쓴다). 놓는 자리를 고치면 바뀌지 않은 물림을 다시 깎지 않는다.
 *
 * 격자의 좌표는 연 문서의 것이라, 무엇을 고치느냐에 따라 그대로인 것이 다르다:
 *
 * | 고친 것 | 그대로인 것 | 다시 하는 것 |
 * |---|---|---|
 * | 연 문서에서 놓는 자리 | 연 문서와 같은 쪽의 물림들이 깎은 마디의 높이와, 길을 따라 놓은 점의 높이 | 목표 모양을 훑기, 목표 모양을 따라 놓은 점, 반대쪽과 옆의 물림 |
 * | 더한 물림에서 놓는 자리 | 다른 쪽의 물림들. 다른 축이면 그 축에서 훑은 목표 모양까지 모두 | 그 물림이 든 쪽 |
 *
 * | 허용치 · 공구 · 소재 | 파일에서 읽은 삼각형 | 모두 — 날의 띠와 원호를 나누는 잘기가 허용치에서 나온다 |
 *
 * 답은 처음부터 셈한 것과 비트까지 같다. 간직한 것은 이동 · 날 · 격자 · 허용치가 비트까지 같을 때만 쓰고(own · find), 마디와 점의 높이는 저마다 그 자리를 지나간 날의 가장 낮은 것이라 어떤 차례로 깎든, 다른 점과 함께 재든 따로 재든 같다.
 * 급속이 깎은 깊이만은 차례에 달려 있어 그 쪽의 물림이 모두 같을 때만 센 것을 쓴다.
 *
 * 606차: 놓는 자리를 고치면 네 배 굵은 칸으로 먼저 견줘 어림을 보인다(shape-protocol.ts). 그 셈도 제 것(rough)을 같은 꼴로 간직한다.
 *
 * 기억: room 바이트까지. 넘으면 오래된 것부터 버리고, 지금 것만으로도 넘으면 모두 버린다(kept가 거짓 — 부르는 쪽이 워커를 끝낸다). 쪽마다 MANY까지 두므로 고친 값을 되돌리면 바로 나온다.
 */
import type { SimMoves } from './engine';
import type { GridSpec } from './grid';
import type { ShapeSide } from './shape';
import { kept, type Goal, type Stl } from './target';

/** 한쪽에서 본 물림들을 끝까지 깎은 것 */
export interface Cut {
  /** 축 · 쪽(축 × 2 + 쪽) */
  slot: number;
  /** 그쪽에서 깎는 물림들(own이 준 것 그대로) */
  sides: readonly ShapeSide[];
  spec: GridSpec;
  tol: number;
  /** 날을 줄이고 늘린 만큼 */
  e: number;
  /** 길을 따라 칸마다 놓을 점의 수(shape.ts walk) */
  want: number;
  /** 마디의 위 띠와 아래 띠. 부르는 쪽은 고치지 않는다 */
  up: Float32Array;
  low: Float32Array;
  /** 물림마다 급속이 소재를 지난 수와 첫 이동 */
  rapid: [number, number][];
  /** 토막 낼 이동들과, 토막마다 깎아 낸 것이 없나(shape.ts ShapeInput.who) */
  who?: readonly number[];
  idle?: boolean[];
  /** 높이를 잰 점과 그 두 띠 */
  x: Float64Array;
  y: Float64Array;
  zu: Float32Array;
  zl: Float32Array;
}
/** 한 축의 두 쪽을 견줄 준비가 모두 끝난 것(flip.ts prepare). up = 두 쪽의 Cut을 알아보는 것 */
interface Whole {
  axis: number;
  goal: Goal;
  up: readonly Float32Array[];
  plain: boolean;
  data: object;
}

type Asked = Pick<Cut, 'slot' | 'sides' | 'spec' | 'tol' | 'e' | 'who'>;

/** 쪽마다 간직하는 수 */
const MANY = 4;

/** 두 배열이 비트까지 같나 */
function same(a: ArrayBufferView, b: ArrayBufferView): boolean {
  if (a.buffer === b.buffer && a.byteOffset === b.byteOffset && a.byteLength === b.byteLength) return true;
  if (a.byteLength !== b.byteLength) return false;
  const words = a.byteOffset % 4 || b.byteOffset % 4 ? 0 : a.byteLength >> 2;
  const [p, q] = [new Uint32Array(a.buffer, words ? a.byteOffset : 0, words), new Uint32Array(b.buffer, words ? b.byteOffset : 0, words)];
  for (let i = 0; i < words; i++) if (p[i] !== q[i]) return false;
  const [r, s] = [new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(b.buffer, b.byteOffset, b.byteLength)];
  for (let i = words * 4; i < r.length; i++) if (r[i] !== s[i]) return false;
  return true;
}
/** 이동의 배열들(놓은 자리는 빼고)이 같나 */
function sameMoves(a: SimMoves, b: SimMoves): boolean {
  if (a.count !== b.count || a.doubt !== b.doubt || a.entry !== b.entry || a.regions || b.regions) return false;
  return same(a.kind, b.kind) && same(a.tool, b.tool) && same(a.flags, b.flags) && same(a.arc, b.arc) && same(a.arcCenter, b.arcCenter) && same(a.arcPlane, b.arcPlane) && same(a.arcSweep, b.arcSweep) && same(a.points, b.points);
}
const sameSpec = (a: GridSpec, b: GridSpec): boolean => a.x0 === b.x0 && a.y0 === b.y0 && a.nx === b.nx && a.ny === b.ny && a.dx === b.dx && a.dy === b.dy && Object.is(a.top, b.top);

/** v 안의 배열들이 차지하는 바이트를 담는다 */
function buffersOf(v: unknown, to: Set<ArrayBufferLike>): void {
  if (v === null || typeof v !== 'object') return;
  if (ArrayBuffer.isView(v)) return void to.add(v.buffer);
  for (const x of Object.values(v)) buffersOf(x, to);
}

export class Keep {
  private cuts: Cut[] = [];
  private wholes: Whole[] = [];
  private goal: { stl: Stl; of: Goal } | null = null;
  /** 읽은 파일의 바이트(삼각형은 그 바이트에서 바로 읽는다) */
  file = 0;
  /** 606차: 성긴 칸으로 먼저 견주는 셈이 간직한 것. 옮긴 목표 모양은 나눠 쓰고, room은 둘을 더한 것의 한도다 */
  rough: Keep | null = null;

  constructor(public room: number) {}

  /** 물림들을, 간직한 것과 비트까지 같으면 간직한 그것으로. 놓은 자리만 다르면 이동의 배열은 나눠 쓴다 */
  own(sides: readonly ShapeSide[]): ShapeSide[] {
    const known = [...new Set(this.cuts.flatMap((c) => c.sides))];
    return sides.map((s) => {
      const like = known.find((k) => sameMoves(k.moves, s.moves));
      if (!like) return known.push(s), s;
      const { points, kind, tool, flags, arc, arcCenter, arcPlane, arcSweep } = like.moves;
      const key = JSON.stringify([s.tools, s.scale, !!s.under, s.across ?? 2]);
      const back = s.moves.back;
      const old = known.find((k) => k.moves.points === points && (k.moves.back && back ? same(k.moves.back, back) : k.moves.back === back) && JSON.stringify([k.tools, k.scale, !!k.under, k.across ?? 2]) === key);
      if (old) return old;
      const own: ShapeSide = { ...s, moves: { ...s.moves, points, kind, tool, flags, arc, arcCenter, arcPlane, arcSweep } };
      known.push(own);
      return own;
    });
  }

  /** 격자의 좌표로 옮긴 목표 모양(같은 자리면 간직한 것) */
  goalOf(stl: Stl, m: Float64Array): Goal {
    const fits = (g: Keep['goal']): g is NonNullable<Keep['goal']> => g?.stl === stl && same(g.of.m, m);
    if (!fits(this.goal)) this.goal = fits(this.rough?.goal ?? null) ? this.rough!.goal : { stl, of: kept({ stl, m }) };
    return this.goal!.of;
  }

  /** 그쪽에서 이 물림들을 이 격자에서 깎은 것. 바닥만 올랐고 급속이 소재를 지나지 않았으면 새 바닥까지 올려서 준다 */
  find(v: Asked): Cut | undefined {
    const { spec, who } = v;
    const fits = this.like(v);
    // 토막이 깎아 낸 것이 있는지는 바닥에 달려 있다
    const c = fits.find((x) => Object.is(x.spec.bottom, spec.bottom)) ?? fits.find((x) => !who && x.spec.bottom < spec.bottom && !x.rapid.some((r) => r[0]));
    return c && (Object.is(c.spec.bottom, spec.bottom) ? c : raised(c, spec));
  }
  /** 바닥이 v보다 높은 것만 있다(급속이 소재를 지나면 올려 쓸 수 없으니 깊이 깎아 두지 않는다) */
  sunk(v: Asked): boolean {
    const all = this.like(v);
    return !v.who && all.length > 0 && all.every((c) => !c.rapid.some((r) => r[0]));
  }
  /** 바닥만 다를 수 있는 것들 */
  private like({ slot, sides, spec, tol, e, who }: Asked): Cut[] {
    return this.cuts.filter((c) => c.slot === slot && c.tol === tol && c.e === e && c.sides.length === sides.length && c.sides.every((s, k) => s === sides[k]) && sameSpec(c.spec, spec) && (!who || c.who?.join() === who.join()));
  }
  put(c: Cut): void {
    const rest = this.cuts.filter((x) => x.up !== c.up);
    this.cuts = [c, ...rest.filter((x) => x.slot !== c.slot), ...rest.filter((x) => x.slot === c.slot).slice(0, MANY - 1)];
  }

  /** 두 쪽과 목표 모양이 모두 그대로인 축 */
  whole(axis: number, goal: Goal, up: readonly (Float32Array | undefined)[], plain: boolean): object | undefined {
    return this.wholes.find((w) => w.axis === axis && w.goal === goal && w.plain === plain && w.up.every((u, k) => u === up[k]))?.data;
  }
  putWhole(w: Whole): void {
    this.wholes = [w, ...this.wholes.filter((x) => x.goal === w.goal && x.axis !== w.axis)];
  }

  private get bytes(): number {
    const all = new Set<ArrayBufferLike>();
    for (const k of [this, this.rough]) if (k) for (const v of [k.cuts, k.wholes, k.goal?.of.all?.t]) buffersOf(v, all);
    return [...all].reduce((n, b) => n + b.byteLength, this.file);
  }
  /** 견주기가 끝났다: 자리를 넘는 것을 버린다. 거짓이면 지금 것도 담지 못해 모두 버렸다 */
  settle(): boolean {
    /** 쪽마다 마지막에 쓴 것 */
    const now = new Map(this.cuts.map((c) => [c.slot, c] as const).reverse());
    while (this.bytes > this.room) {
      const old = this.cuts.filter((c) => now.get(c.slot) !== c);
      if (this.wholes.length) this.wholes.pop();
      else if (old.length) this.cuts = this.cuts.filter((c) => c !== old[old.length - 1]);
      else {
        [this.cuts, this.goal] = [[], null];
        return false;
      }
    }
    return this.cuts.length > 0;
  }
}

/** 바닥이 오른 격자에서 깎은 것: 높이는 바닥보다 낮아지지 않게 적은 것이라, 낮은 바닥에서 적은 것을 올리면 새 바닥에서 적은 것과 비트까지 같다 */
function raised(c: Cut, spec: GridSpec): Cut {
  const b = Math.fround(spec.bottom);
  const up = (v: Float32Array): Float32Array => v.map((z) => (z < b ? b : z));
  const { who: _w, idle: _i, ...rest } = c;
  return { ...rest, spec, up: up(c.up), low: up(c.low), zu: up(c.zu), zl: up(c.zl) };
}

/** 점 (x[i], y[i])의 번호를 찾는 표(같은 비트의 자리만. 없으면 −1) */
export function finder(x: Float64Array, y: Float64Array): (px: number, py: number) => number {
  const f = new Float64Array(2);
  const u = new Uint32Array(f.buffer);
  const hash = (px: number, py: number): number => {
    f[0] = px;
    f[1] = py;
    let h = Math.imul(u[0]! ^ (u[1]! >>> 3), 0xcc9e2d51) ^ Math.imul(u[2]! ^ (u[3]! >>> 3), 0x1b873593);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return (h ^ (h >>> 13)) >>> 0;
  };
  let size = 1024;
  while (size < x.length * 2) size *= 2;
  const t = new Int32Array(size);
  for (let i = 0; i < x.length; i++) {
    let k = hash(x[i]!, y[i]!) & (size - 1);
    while (t[k]) k = (k + 1) & (size - 1);
    t[k] = i + 1;
  }
  return (px, py) => {
    for (let k = hash(px, py) & (size - 1); t[k]; k = (k + 1) & (size - 1)) if (x[t[k]! - 1] === px && y[t[k]! - 1] === py) return t[k]! - 1;
    return -1;
  };
}
