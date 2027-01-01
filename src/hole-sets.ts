/**
 * 653차: 도면의 동그라미들을 구멍으로 묶고, 글을 이어 종류를 권한다(순수 셈). 글 하나의 뜻은 callout.ts, 묶음을 깎는 차례와 깊이는 craft-holes.ts, 화면은 src/app/craft-holes-ui.ts다.
 *
 * 1. **자리**: 가운데가 같은 원들이 한 자리다(관통 ⌀9와 자리파기 ⌀15). 나사의 바깥지름은 반 바퀴가 넘는 원호(3/4 원호)로 그린다. 숨은선의 원은 뒷면의 것으로 따로 둔다.
 *    다른 구멍을 품거나 가로지르는 원(볼트 원 · 부품의 둘레)과 중심선의 원은 구멍이 아니다.
 * 2. **묶음**: 원의 지름들이 같은 자리들. 같은 지름이라도 글이 다르면 나뉜다.
 * 3. **글 잇기**: 지름 치수의 원 → 글에 딸린 지시선 → 따로 그린 지시선과 선 → 지시선이 없으면 크기가 꼭 하나의 묶음에만 맞을 때. 가깝다는 것만으로는 잇지 않는다.
 *
 * **짐작하지 않는 것**: 글과 그림의 지름이 다르거나, 같은 모양에 다른 글이 붙어 어느 구멍이 어느 것인지 모르면 종류를 비우고 까닭(why)을 준다. 고르는 것은 사람이다.
 *
 * | 까닭(why) | 뜻 |
 * |---|---|
 * | none | 이어진 글이 없음 |
 * | count | 글의 개수와 찾은 수가 다름 [글, 찾은 수] |
 * | spread | 글에 개수가 없는데 모양이 같은 자리가 여럿 [수] |
 * | differs | 글의 지름이 그림에 없음 [글의 지름] |
 * | mixed | 모양이 같은 자리들에 다른 글이 붙어, 가리킨 것 말고는 어느 것인지 모름 |
 * | far | 뒷면에서 하라는 글이나 숨은선의 원. 654차: 구멍째 뒷면의 것이면 이 면에는 종류를 권하지 않고, 뒷면에서 할 것을 rear에 준다 |
 * | both | 654차: 양면에 파라는 글. 이 면의 것과 뒷면의 것(rear)을 함께 준다 |
 * | twice · odd · stop | 한 글에 지름이 둘 · 읽지 못한 낱말 · 읽었지만 짓지 않는 것 |
 *
 * 656차: 관용 나사(Rc · G · NPT)에는 종류를 권하지 않되, 글에서 읽은 호칭과 깊이와 관통은 나사의 칸에 넣어 둔다. 사람이 종류를 「나사」로 고르고 규격의 값을 확인하면 나사 밀로 짓는다.
 *
 * 일의 양: 원과 선의 수 × log + 원의 수 × 곁의 원 + 구멍의 글 수 × 자리의 수. 글끼리와 글과 선은 X의 차례에서 곁의 것만 본다.
 */
import { readCallout, type Callout, type CalloutStop } from './callout';
import type { DxfDrawing, DxfNote } from './dxf';
import { pipeRow } from './pipe-thread';
import { segEdge, type Outline, type Outlines, type Run } from './outline';

interface HoleSpot {
  /** 가장 안쪽 원의 이름(자리를 기억할 때)과 번호(1부터) */
  id: string;
  no: number;
  x: number;
  y: number;
  /** 온전히 보이는 원들의 지름(작은 것부터), 숨은선의 원들, 나사의 원호 */
  solid: number[];
  hidden: number[];
  arc: number | null;
}
export type HoleWhy = { text: 'none' | 'count' | 'spread' | 'differs' | 'mixed' | 'far' | 'both' | 'twice'; at: number[] } | { text: 'odd'; words: string[]; at: number[] } | { text: 'stop'; stop: CalloutStop; at: number[] };
export interface HoleSheet {
  sets: HoleSet[];
  /** 구멍의 글로 읽었지만 어느 구멍의 것인지 모르는 글들 */
  lost: string[];
}
/** 한 면에서 할 것 */
export interface HoleWork {
  /** 모르면 null */
  kind: 'drill' | 'tap' | 'ream' | null;
  end: 'thru' | 'blind' | null;
  /** 구멍의 지름과 온 지름의 깊이(프로그램의 단위) */
  dia: number | null;
  depth: number | null;
  thread: { name: string; dia: number; pitch: number | null; coarse: number | null; depth: number | null; /** 656차: 관용 나사(지름과 피치는 사람이 규격에서 확인한다) */ pipe?: true } | null;
  bore: { dia: number; depth: number | null; far: boolean } | null;
  /** 654차: 리머의 지름과 깊이(그러면 dia는 앞 드릴의 지름이고, 글에 없으면 null), 접시의 지름과 온 각 */
  ream: { dia: number; depth: number | null } | null;
  sink: { dia: number; angle: number | null; far: boolean } | null;
}
/** 종류와 치수는 이 면에서 권하는 것이다 */
export interface HoleSet extends HoleWork {
  spots: HoleSpot[];
  /** 이어진 글(여럿이면 모두)과, 무엇으로 이었나 */
  notes: string[];
  by: 'size' | 'lead' | 'dim' | null;
  why: HoleWhy[];
  /** 654차: 뒷면에서 할 것. made = 구멍은 앞에서 나 있고 자리만 판다 */
  rear: (HoleWork & { made: boolean }) | null;
}
interface Ask {
  lines: Pick<Outlines, 'loops'>;
  /** 잇기 앞의 선들(프로그램의 단위). 나사의 원호와 지시선은 여기서 본다: 지시선의 끝이 원호의 끝에 닿으면 한 선으로 이어져 버린다 */
  runs: readonly Run[];
  drawing: Pick<DxfDrawing, 'notes' | 'leads'>;
  /** 도면의 1이 프로그램의 단위로 얼마인가, 프로그램의 1이 몇 mm인가 */
  scale: number;
  mm: number;
  /** 끈 레이어 */
  off: ReadonlySet<string>;
  /** 켜고 끌 수 있는 레이어 */
  known: ReadonlySet<string>;
}

/** 자리마다의 원들 */
function* spotsOf({ loops }: Pick<Outlines, 'loops'>, runs: readonly Run[], tol: number): Generator<void, HoleSpot[]> {
  /** 다른 것을 품은 원: 안에 든 것이 모두 가운데가 같아야 구멍이다 */
  const wraps = new Set<number>();
  for (const [k, l] of loops.entries()) {
    if (k % 256 === 255) yield;
    for (let j = l.parent; j >= 0; j = loops[j]!.parent) {
      const [a, b] = [l.circle, loops[j]!.circle];
      if (b && !(a && Math.hypot(a.x - b.x, a.y - b.y) <= tol)) wraps.add(j);
    }
  }
  const rounds = loops.flatMap((l, k): { l: Outline; k: number; c: NonNullable<Outline['circle']> }[] => (l.circle && l.dash !== 'center' && !wraps.has(k) ? [{ l, k, c: l.circle }] : []));
  // 볼트 원: 다른 원의 가운데(반지름의 1/4 안)를 지나는 원. 이웃한 구멍과 겹치는 자리파기는 볼트 원이 아니다
  const byX = [...rounds].sort((a, b) => a.c.x - b.c.x);
  const first = (x: number): number => {
    let [lo, hi] = [0, byX.length];
    while (lo < hi) ((mid) => (byX[mid]!.c.x < x ? (lo = mid + 1) : (hi = mid)))((lo + hi) >> 1);
    return lo;
  };
  const real = rounds.filter(({ c }) => {
    for (let i = first(c.x - c.r - tol); i < byX.length && byX[i]!.c.x <= c.x + c.r + tol; i++) {
      const o = byX[i]!.c;
      const d = Math.hypot(o.x - c.x, o.y - c.y);
      if (d > tol && o.r < c.r && Math.abs(d - c.r) < o.r / 4) return false;
    }
    return true;
  });
  yield;
  const out: (HoleSpot & { far: number })[] = [];
  /** 작은 원부터 자리를 만든다: 안쪽의 것이 그 자리의 이름이다 */
  const at: number[] = [];
  const find = (x: number, y: number): HoleSpot | undefined => {
    let [lo, hi] = [0, at.length];
    while (lo < hi) ((mid) => (out[at[mid]!]!.x < x - tol ? (lo = mid + 1) : (hi = mid)))((lo + hi) >> 1);
    for (; lo < at.length && out[at[lo]!]!.x <= x + tol; lo++) if (Math.hypot(out[at[lo]!]!.x - x, out[at[lo]!]!.y - y) <= tol) return out[at[lo]!]!;
    return undefined;
  };
  for (const { l, k, c } of [...real].sort((a, b) => a.c.r - b.c.r || a.k - b.k)) {
    let s = find(c.x, c.y);
    if (!s) {
      s = { id: l.id, no: k + 1, x: c.x, y: c.y, solid: [], hidden: [], arc: null, far: 0 } as HoleSpot & { far: number };
      let [lo, hi] = [0, at.length];
      while (lo < hi) ((mid) => (out[at[mid]!]!.x < c.x ? (lo = mid + 1) : (hi = mid)))((lo + hi) >> 1);
      at.splice(lo, 0, out.push(s as HoleSpot & { far: number }) - 1);
    }
    (l.dash === 'hidden' ? s.hidden : s.solid).push(2 * c.r);
  }
  yield;
  for (const [k, l] of runs.entries()) {
    if (k % 1024 === 1023) yield;
    if (l.closed || l.dash === 'center' || !l.segs[0]?.bulge) continue;
    const edges = l.segs.map(segEdge);
    const [e] = edges as [(typeof edges)[0]];
    if (!edges.every((f) => f.r && Math.abs(f.r - e.r) <= tol && Math.hypot(f.cx - e.cx, f.cy - e.cy) <= tol)) continue;
    const sweep = edges.reduce((q, f) => q + Math.abs(f.sweep), 0);
    const s = sweep > Math.PI * 1.01 && sweep < 2 * Math.PI - 0.01 ? find(e.cx, e.cy) : undefined;
    // 안쪽의 원보다 조금 큰 원호만: 나사의 골은 피치의 두 배 안이다
    const inner = s ? innerOf(s) : 0;
    if (s && 2 * e.r > inner && 2 * e.r < inner * 1.6) s.arc = Math.max(s.arc ?? 0, 2 * e.r);
  }
  // 숨은선의 원만 있는 자리는 뒷면의 막힌 구멍이다. 그 가장 안쪽을 구멍으로 본다
  return out.map(({ far: _, ...s }) => s).sort((a, b) => a.no - b.no);
}

/** 가장 안쪽 원의 지름 */
const innerOf = (s: HoleSpot): number => [...s.solid, ...s.hidden].reduce((q, v) => Math.min(q, v), Infinity);

/** 글이 놓인 네모까지의 거리 */
const away = (n: DxfNote, x: number, y: number): number => {
  const [c, s] = [Math.cos(n.turn), Math.sin(n.turn)];
  const [dx, dy] = [x - n.x, y - n.y];
  return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - n.hw), Math.max(0, Math.abs(dy * c - dx * s) - n.hh));
};
/** X의 차례로 늘어놓고, 그 X의 곁에 있는 것들만 준다 */
function besideOf<T>(l: readonly T[], x: (v: T) => number): (at: number, by: number) => T[] {
  const rows = l.map((v) => ({ v, x: x(v) })).sort((p, q) => p.x - q.x);
  return (at, by) => {
    let [lo, hi] = [0, rows.length];
    while (lo < hi) ((mid) => (rows[mid]!.x < at - by ? (lo = mid + 1) : (hi = mid)))((lo + hi) >> 1);
    const out: T[] = [];
    for (; lo < rows.length && rows[lo]!.x <= at + by; lo++) out.push(rows[lo]!.v);
    return out;
  };
}
/** 아래위로 이어 적은 한 줄짜리 글들을 하나로: 아랫줄이 개수로 시작하지 않고, 합쳐도 구멍의 지름이 둘이 되지 않을 때 */
function* stacked(l: readonly DxfNote[]): Generator<void, DxfNote[]> {
  const out: DxfNote[] = l.filter((a) => !a.single);
  const rows = l.filter((a) => a.single);
  /** 왼쪽 변의 가운데 */
  const left = (a: DxfNote): [number, number] => [a.x - a.hw * Math.cos(a.turn), a.y - a.hw * Math.sin(a.turn)];
  const beside = besideOf(rows, (a) => left(a)[0]);
  /** b가 a의 바로 아랫줄인가: 왼쪽 끝이 맞고 줄의 사이가 글자 높이의 두 배 남짓이다 */
  const under = (a: DxfNote, b: DxfNote): boolean => {
    if (a === b || Math.abs(a.h - b.h) > 0.05 * a.h || Math.abs(a.turn - b.turn) > 0.01) return false;
    const [c, s] = [Math.cos(a.turn), Math.sin(a.turn)];
    const [[px, py], [qx, qy]] = [left(a), left(b)];
    const [u, v] = [(qx - px) * c + (qy - py) * s, (qx - px) * -s + (qy - py) * c];
    return Math.abs(u) < a.h && -v > 0.5 * (a.hh + b.hh) && -v - a.hh - b.hh < 1.3 * a.h;
  };
  const near = (a: DxfNote): DxfNote[] => beside(left(a)[0], 4 * a.h);
  /** 윗줄이 있는 것은 거기서 이어 간다 */
  const below = new Set<DxfNote>();
  for (const [k, a] of rows.entries()) {
    if (k % 256 === 255) yield;
    if (near(a).some((b) => under(b, a) && joins(b.text, a.text))) below.add(a);
  }
  const used = new Set<DxfNote>();
  for (const [k, a] of [...rows.filter((q) => !below.has(q)), ...rows.filter((q) => below.has(q))].entries()) {
    if (k % 256 === 255) yield;
    if (used.has(a)) continue;
    used.add(a);
    const lines = [a];
    let text = a.text;
    for (;;) {
      const last = lines[lines.length - 1]!;
      const next = near(last).find((b) => !used.has(b) && under(last, b) && joins(text, b.text));
      if (!next) break;
      used.add(next);
      lines.push(next);
      text += `\n${next.text}`;
    }
    if (lines.length === 1) {
      out.push(a);
      continue;
    }
    // 합친 네모: 윗줄의 왼쪽 위에서 아랫줄의 아래까지
    const [c, s] = [Math.cos(a.turn), Math.sin(a.turn)];
    const z = lines[lines.length - 1]!;
    const [[px, py], [qx, qy]] = [left(a), left(z)];
    const [hw, hh] = [lines.reduce((q, b) => Math.max(q, b.hw), 0), ((px - qx) * -s + (py - qy) * c + a.hh + z.hh) / 2];
    out.push({ ...a, text, x: px + hw * c + (hh - a.hh) * s, y: py + hw * s - (hh - a.hh) * c, hw, hh, tips: lines.flatMap((b) => b.tips), circle: lines.find((b) => b.circle)?.circle ?? null });
  }
  return out;
}
function joins(a: string, b: string): boolean {
  const [p, q] = [readCallout(a), readCallout(`${a}\n${b}`)];
  const own = readCallout(b);
  // 아랫줄이 깊이뿐이어도(THRU · DP 9) 잇는다
  return !!p && !!q && !q.twice && (own ? own.count === null && (own.dia === null || p.dia === null) && !(own.thread && p.thread) : JSON.stringify({ ...p, odd: 0 }) !== JSON.stringify({ ...q, odd: 0 }));
}

const near = (a: number, b: number, by: number): boolean => Math.abs(a - b) <= by;
/** 한 글의 수들을 프로그램의 단위로 */
function sized(c: Callout, scale: number, mm: number): Pick<HoleWork, 'dia' | 'depth' | 'thread' | 'ream'> & { bore: { dia: number | null; depth: number | null } | null; sink: { dia: number | null; angle: number | null } | null } {
  const f = (v: number | null): number | null => (v === null ? null : v * scale);
  const t = c.thread;
  const k = t ? (t.unit === 'mm' ? 1 : 25.4) / mm : 1;
  return { dia: f(c.dia), depth: f(c.depth), thread: t && { name: t.name, dia: t.dia * k, pitch: t.pitch === null ? null : t.pitch * k, coarse: t.coarse === null ? null : t.coarse * k, depth: f(t.depth) }, bore: c.bore && { dia: f(c.bore.dia), depth: f(c.bore.depth) }, sink: c.sink && { dia: f(c.sink.dia), angle: c.sink.angle }, ream: c.ream && { dia: c.ream.dia * scale, depth: f(c.ream.depth) } };
}
/** 글의 지름들이 그 자리의 그림에 있는가. 나사는 바깥지름이 원호나 원으로 있거나, 안쪽 원이 안지름에서 바깥지름 사이면 */
function fits(c: Callout, s: HoleSpot, scale: number, mm: number): number | null {
  const by = 0.051 / mm;
  const q = sized(c, scale, mm);
  const inner = innerOf(s);
  const all = [...s.solid, ...s.hidden];
  const bad = (v: number): number => v;
  const t = q.thread;
  const row = c.pipe && pipeRow(c.pipe);
  if (row) {
    // 관용 나사의 구멍은 기준면의 바깥지름에서, 끝의 안지름까지의 어느 것으로나 그린다
    const [most, least] = [row.dia / mm + by, (row.dia - (1.2807 * 25.4) / row.tpi - row.gauge / 8) / mm - by];
    if (![...all, ...(s.arc === null ? [] : [s.arc])].some((v) => v >= least && v <= most)) return bad(row.dia / mm);
  }
  const pitch = t && (t.pitch ?? t.coarse ?? t.dia * 0.16);
  const pilot = (v: number): boolean => !!t && v > t.dia - 1.25 * pitch! - by && v < t.dia + by;
  // 리머의 구멍은 다 깎은 지름으로 그린다. 앞 드릴의 지름은 그림에 없어도 된다
  if (q.ream ? !near(q.ream.dia, inner, by) && !(q.dia !== null && near(q.dia, inner, by) && all.some((v) => near(v, q.ream!.dia, by))) : q.dia !== null && !near(q.dia, inner, by) && !(t && all.some((v) => near(v, q.dia!, by)))) return bad(q.ream?.dia ?? q.dia!);
  if (t && !(s.arc !== null && near(s.arc, t.dia, by)) && !all.some((v) => near(v, t.dia, by)) && !pilot(inner)) return bad(t.dia);
  if (t && s.arc !== null && !near(s.arc, t.dia, by)) return bad(t.dia);
  for (const w of [q.bore, q.sink]) if (w?.dia != null && !all.some((v) => near(v, w.dia!, by) && v > inner + by)) return bad(w.dia);
  return null;
}
/** 그 자리에 그려진 원이 모두 글에 있는가: 크기만으로 이을 때는 글이 말하지 않은 원(접시 · 자리파기)이 남으면 다른 구멍의 글일 수 있다 */
function covers(c: Callout, s: HoleSpot, scale: number, mm: number): boolean {
  const by = 0.051 / mm;
  const q = sized(c, scale, mm);
  const all = [...s.solid, ...s.hidden];
  const inner = innerOf(s);
  return all.every((v) => v === inner || [q.dia, q.thread?.dia, q.bore?.dia, q.sink?.dia, q.ream?.dia].some((w) => w != null && near(v, w, by)) || [q.bore, q.sink].some((w) => w && w.dia === null));
}
const sameAs = (c: Callout): string => JSON.stringify([c.dia, c.depth, c.thru, c.thread && [c.thread.dia, c.thread.pitch, c.thread.unit, c.thread.depth, c.thread.thru], c.bore, c.sink, c.ream, c.side, c.stop, c.odd, ...(c.pipe ? [[c.pipe.name, c.pipe.depth, c.pipe.thru]] : [])]);

/** 도면의 구멍들을 묶음으로 */
export function* holeSets({ lines, runs, drawing, scale, mm, off, known }: Ask): Generator<void, HoleSheet> {
  const tol = 0.02 / mm;
  const by = 0.051 / mm;
  const spots = yield* spotsOf(lines, runs, tol);
  if (!spots.length) return { sets: [], lost: [] };
  // ── 모양이 같은 자리들 ──
  const alike = (a: HoleSpot, b: HoleSpot): boolean => a.solid.length === b.solid.length && a.hidden.length === b.hidden.length && (a.arc === null) === (b.arc === null) && (a.arc === null || near(a.arc, b.arc!, tol)) && a.solid.every((v, k) => near(v, b.solid[k]!, tol)) && a.hidden.every((v, k) => near(v, b.hidden[k]!, tol));
  const groups: HoleSpot[][] = [];
  for (const [k, s] of spots.entries()) {
    if (k % 256 === 255) yield;
    (groups.find((g) => alike(g[0]!, s)) ?? groups[groups.push([]) - 1]!).push(s);
  }
  // ── 글 ──
  const live = (x: { layer: string; off: boolean }): boolean => (known.has(x.layer) ? !off.has(x.layer) : !x.off);
  const size = <T extends DxfNote>(n: T): T => ({ ...n, x: n.x * scale, y: n.y * scale, hw: n.hw * scale, hh: n.hh * scale, h: n.h * scale, tips: n.tips.map(([x, y]): [number, number] => [x * scale, y * scale]), circle: n.circle && { x: n.circle.x * scale, y: n.circle.y * scale, r: n.circle.r * scale } });
  const notes: { n: DxfNote; c: Callout; by: HoleSet['by']; at: HoleSpot[] }[] = [];
  for (const [k, n] of (yield* stacked(drawing.notes.filter(live).map(size))).entries()) {
    if (k % 256 === 255) yield;
    const c = readCallout(n.text);
    if (c) notes.push({ n, c, by: null, at: [] });
  }
  /** 그 점이 가리키는 자리: 원의 선에 닿거나 안에 든 것. 둘이 비슷하게 가까우면 모른다 */
  const aim = (x: number, y: number, h: number): HoleSpot | null => {
    let [best, least, next] = [null as HoleSpot | null, Infinity, Infinity];
    for (const s of spots) {
      const d = Math.hypot(x - s.x, y - s.y);
      const rings = [...s.solid, ...s.hidden, ...(s.arc ? [s.arc] : [])].map((v) => v / 2);
      const most = rings.reduce((q, r) => Math.max(q, r), 0);
      if (d > most + 0.5 * h) continue;
      const gap = rings.reduce((q, r) => Math.min(q, Math.abs(d - r)), d);
      if (gap < least) [next, least, best] = [least, gap, s];
      else next = Math.min(next, gap);
    }
    return best && next > 2 * least + 1e-9 ? best : null;
  };
  /** 따로 그린 지시선: LEADER와, 글의 곁에서 시작해 원에서 끝나는 곧은 선 */
  const roads: { tip: [number, number]; tail: [number, number] }[] = drawing.leads.filter(live).map((l) => ({ tip: [l.tip[0] * scale, l.tip[1] * scale], tail: [l.tail[0] * scale, l.tail[1] * scale] }));
  for (const l of runs) {
    if (l.closed || l.dash || l.segs.length > 3 || l.segs.some((e) => e.bulge)) continue;
    const [a, b] = [l.segs[0]!, l.segs[l.segs.length - 1]!];
    roads.push({ tip: [a.ax, a.ay], tail: [b.bx, b.by] }, { tip: [b.bx, b.by], tail: [a.ax, a.ay] });
  }
  for (const q of notes) {
    const { n } = q;
    if (n.circle) {
      const s = spots.find((o) => Math.hypot(o.x - n.circle!.x, o.y - n.circle!.y) <= by && [...o.solid, ...o.hidden, ...(o.arc ? [o.arc] : [])].some((v) => near(v, 2 * n.circle!.r, by)));
      if (s) [q.by, q.at] = ['dim', [s]];
      continue;
    }
    for (const t of n.tips) ((s) => s && !q.at.includes(s) && q.at.push(s))(aim(t[0], t[1], n.h));
    if (q.at.length) q.by = 'lead';
  }
  yield;
  // 꼬리마다 가장 가까운 글 하나에만. 제 지시선이 있는 글이나 치수에는 곁을 지나는 선을 잇지 않는다
  const tails = besideOf(roads, (r) => r.tail[0]);
  const best = new Map<(typeof roads)[number], { q: (typeof notes)[number]; d: number }>();
  for (const [k, q] of notes.entries()) {
    if (k % 64 === 63) yield;
    if (q.n.tips.length || q.n.circle) continue;
    for (const r of tails(q.n.x, Math.hypot(q.n.hw, q.n.hh) + 1.5 * q.n.h)) {
      const d = away(q.n, ...r.tail);
      if (d <= 1.5 * q.n.h && d < (best.get(r)?.d ?? Infinity)) best.set(r, { q, d });
    }
  }
  for (const [r, { q, d }] of best) {
    const s = aim(r.tip[0], r.tip[1], 0.5 * q.n.h);
    if (!s || away(q.n, ...r.tip) < d) continue;
    if (!q.at.includes(s)) q.at.push(s);
    q.by = 'lead';
  }
  yield;
  // ── 지시선이 없는 글: 크기가 맞는 묶음이 꼭 하나이고, 그 묶음에 다른 글이 없을 때 ──
  const groupOf = new Map(groups.flatMap((g) => g.map((s) => [s, g] as const)));
  // 모르는 낱말이 든 글(볼트 M8X25 4EA)은 구멍의 것이 아닐 수 있다
  const loose = notes.filter((q) => !q.at.length && !q.n.tips.length && !q.n.circle && !q.c.odd.length);
  const want = new Map<HoleSpot[], (typeof notes)[number][]>();
  /** 가리킨 글의 개수가 꼭 맞아 더 볼 것이 없는 묶음 */
  const done = new Set(groups.filter((g) => notes.reduce((n, q) => n + (q.at.some((s) => groupOf.get(s) === g) ? (q.c.count ?? 0) : 0), 0) === g.length));
  for (const q of loose) {
    let hit = groups.filter((g) => !done.has(g) && fits(q.c, g[0]!, scale, mm) === null && covers(q.c, g[0]!, scale, mm));
    // 여럿이면 차례로: 다른 글이 가리키지 않은 것, 나사의 바깥지름까지 그려진 것, 개수가 꼭 맞는 것
    const free = hit.filter((g) => !notes.some((o) => o.at.some((s) => groupOf.get(s) === g)));
    if (free.length) hit = free;
    const t = sized(q.c, scale, mm).thread;
    const sure = t ? hit.filter(([s]) => [...s!.solid, ...s!.hidden, s!.arc ?? 0].some((v) => near(v, t.dia, by))) : [];
    if (sure.length) hit = sure;
    const even = hit.filter((g) => g.length === q.c.count);
    if (even.length) hit = even;
    if (hit.length === 1) want.set(hit[0]!, [...(want.get(hit[0]!) ?? []), q]);
  }
  for (const [g, l] of want) {
    if (notes.some((q) => q.at.some((s) => groupOf.get(s) === g)) || new Set(l.map((q) => sameAs(q.c))).size > 1) continue;
    for (const q of l) [q.by, q.at] = ['size', [g[0]!]];
  }

  // ── 묶음마다 ──
  const out: HoleSet[] = [];
  const order = { size: 0, lead: 1, dim: 2 } as const;
  const make = (l: HoleSpot[], mine: typeof notes, why: HoleWhy[]): void => void out.push(suggest(l, mine, why, scale, mm, order));
  for (const g of groups) {
    yield;
    const mine = notes.filter((q) => q.at.some((s) => groupOf.get(s) === g));
    const kinds: (typeof notes)[] = [];
    for (const q of mine) (kinds.find((k) => sameAs(k[0]!.c) === sameAs(q.c)) ?? kinds[kinds.push([]) - 1]!).push(q);
    if (!kinds.length) make(g, [], [{ text: 'none', at: [] }]);
    else if (kinds.length === 1) {
      const l = kinds[0]!;
      const aimed = new Set(l.flatMap((q) => (q.by === 'size' ? [] : q.at)));
      const count = l.reduce<number | null>((n, q) => (q.c.count === null ? n : (n ?? 0) + q.c.count), null);
      // 같은 글을 자리마다 하나씩 적은 도면도 있다
      const all = count === null ? g.length === 1 || aimed.size === g.length : count === g.length || l.some((q) => q.c.count === g.length);
      if (!all && count !== null && count === aimed.size) {
        make(g.filter((s) => aimed.has(s)), l, []);
        make(g.filter((s) => !aimed.has(s)), [], [{ text: 'none', at: [] }]);
      } else make(g, l, all ? [] : count === null ? [{ text: 'spread', at: [g.length] }] : [{ text: 'count', at: [count, g.length] }]);
    } else {
      const rest = new Set(g);
      for (const l of kinds) {
        const at = new Set(l.flatMap((q) => q.at.filter((s) => rest.has(s))));
        if (!at.size) continue;
        for (const s of at) rest.delete(s);
        const count = l.reduce<number | null>((n, q) => (q.c.count === null ? n : (n ?? 0) + q.c.count), null);
        make([...at], l, count === null || count === at.size ? [] : [{ text: 'count', at: [count, at.size] }]);
      }
      if (rest.size) make([...rest], [...new Map(mine.map((q) => [q.n.text, q])).values()], [{ text: 'mixed', at: [] }]);
    }
  }
  return { sets: out.filter((s) => s.spots.length).sort((a, b) => a.spots[0]!.no - b.spots[0]!.no), lost: [...new Set(notes.flatMap((q) => (q.at.length ? [] : [q.n.text])))] };
}

/** 이어진 글에서 종류와 값을 권한다 */
function suggest(spots: HoleSpot[], mine: readonly { n: DxfNote; c: Callout; by: HoleSet['by'] }[], why: HoleWhy[], scale: number, mm: number, order: Record<'size' | 'lead' | 'dim', number>): HoleSet {
  const s = spots[0]!;
  const inner = innerOf(s);
  const all = [...s.solid, ...s.hidden];
  const texts = [...new Set(mine.map((q) => q.n.text))];
  const by = mine.reduce<HoleSet['by']>((q, x) => (x.by && (!q || order[x.by] > order[q]) ? x.by : q), null);
  const none: HoleWork = { kind: null, end: null, dia: null, depth: null, thread: null, bore: null, ream: null, sink: null };
  const out: HoleSet = { spots, notes: texts, by, why: [...why], ...none, rear: null };
  const blank = why.some((w) => w.text === 'mixed');
  const c = blank ? undefined : mine[0]?.c;
  if (!c) {
    // 글이 없으면 보이는 것만: 원 하나면 그 지름
    if (all.length === 1 && s.arc === null) out.dia = inner;
    if (!s.solid.length || (s.hidden.length && s.hidden.some((v) => v > inner))) out.why.push({ text: 'far', at: [] });
    return out;
  }
  const off = fits(c, s, scale, mm);
  if (off !== null) out.why.push({ text: 'differs', at: [off] });
  if (c.twice) out.why.push({ text: 'twice', at: [] });
  if (c.odd.length) out.why.push({ text: 'odd', words: c.odd, at: [] });
  for (const stop of c.stop) out.why.push({ text: 'stop', stop, at: [] });
  const q = sized(c, scale, mm);
  const tol = 0.051 / mm;
  /** 지름을 적지 않은 자리는 그림에서 가장 굵은 원 */
  const wide = (w: { dia: number | null } | null): number | null => (w ? (w.dia ?? [...all].sort((a, b) => b - a).find((v) => v > inner + tol) ?? null) : null);
  const [bore, sink] = [wide(q.bore), wide(q.sink)];
  /** 숨은선으로만 그린 지름인가 */
  const unseen = (v: number): boolean => s.hidden.some((w) => near(w, v, tol)) && !s.solid.some((w) => near(w, v, tol));
  const seat = bore ?? sink;
  /** 구멍째 뒷면의 것: 모든 원이 숨은선이거나, 자리 없이 뒷면이라고 적었거나 */
  const whole = !s.solid.length || (c.side === 'far' && seat === null);
  const far = whole || (seat !== null && (c.side === 'far' || unseen(seat)));
  const both = !far && c.side === 'both';
  if (far) out.why.push({ text: 'far', at: [] });
  else if (both) out.why.push({ text: 'both', at: [] });
  // 그림과 다르거나, 짓지 않는 것이 섞였으면 종류를 권하지 않는다
  const pipe = c.pipe?.kind && c.stop.every((x) => x === 'pipe' || x === 'left') ? c.pipe : null;
  if (off !== null || c.twice || (c.stop.length && !pipe)) return out;
  // 나사의 깊이가 적혀 있어도 구멍은 관통일 수 있다(⌀6.8 THRU, M8 DP 15)
  const thru = c.thru || !!c.thread?.thru || !!pipe?.thru;
  const blind = q.depth !== null || (!thru && ((pipe && pipe.depth !== null) || (q.thread !== null && q.thread.depth !== null) || (q.ream !== null && q.ream.depth !== null)));
  const work: HoleWork = {
    kind: pipe ? null : c.thread ? 'tap' : c.ream ? 'ream' : q.dia !== null || seat !== null ? 'drill' : null,
    thread: pipe ? { name: `${pipe.name}${c.stop.includes('left') ? ' LH' : ''}`, dia: 0, pitch: null, coarse: null, depth: pipe.depth === null ? null : pipe.depth * scale, pipe: true } : q.thread,
    ream: q.ream,
    dia: pipe || c.thread || c.ream ? q.dia : (q.dia ?? inner),
    depth: q.depth,
    end: thru && !blind ? 'thru' : blind && !thru ? 'blind' : null,
    bore: q.bore && bore !== null ? { dia: bore, depth: q.bore.depth, far } : null,
    sink: q.sink && sink !== null ? { dia: sink, angle: q.sink.angle, far } : null,
  };
  const turned = { bore: work.bore && { ...work.bore, far: false }, sink: work.sink && { ...work.sink, far: false } };
  if (whole) out.rear = { ...work, ...turned, made: false };
  else if (far || both) out.rear = { ...none, kind: 'drill', end: work.end, dia: q.ream?.dia ?? q.thread?.dia ?? work.dia, ...turned, made: true };
  return Object.assign(out, whole ? {} : work);
}
