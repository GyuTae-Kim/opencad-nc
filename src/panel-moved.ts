/**
 * 593차: 판재 가공 파일(MPR·PGI·KDT XML) 여러 장을 견준 뒤 **다른 판으로 옮겨 간 가공** 찾기(순수 셈 — DOM 없음). 이동 프로그램의 것은 src/moved.ts(587·589차).
 * 짝마다 빠진 가공과 더해진 가공을 모아 두었다가(panelLooseOf·panelStrayOf) 다 견준 뒤 다른 짝의 것과 잇는다(findPanelMoved).
 *
 * 판의 구멍은 값이 같은 것이 수십 개라 값만으로는 어느 것이 어느 것인지 모른다. 그래서 자리로 가른다(표는 README 「다른 판으로 옮긴 가공」):
 * - 후보: 좌표까지 같은 것, 또는 **무리** — 한 판에서 빠지고 다른 한 판에 더해진 값이 같은 가공 가운데 같은 거리만큼 옮겨진 자리가 셋 이상(MANY)인 것
 * - 옮김: 빠진 쪽에서도 더해진 쪽에서도 갈 수 있는 판이 하나이고(좌표까지 같은 무리가 먼저 — firm), 같은 두 판에서 다르게 이어도(한 칸 밀기·돌리기) 그만큼 맞으면서 남는 것이 달라지지는 않을 때.
 *   좌표가 다른 무리는 떨어진 자리가 셋 이상(ENOUGH — 줄 구멍 한 줄과 경첩 하나는 저마다 한 자리)이거나, 판을 통째로 나누거나 합쳤을 때(filled)만. 좌표까지 같지만 셋이
 *   안 되면 폴더를 통틀어 그 값이 남김없이 이어질 때만
 * - 살필 것: 값(깊이·공구·켜짐·그 밖에 적힌 값)이 다름, 거울상이나 90° 돎, 갈 수 있는 판이 여럿, 다르게 이어도 맞음, 값이 같은 것이 다른 데에도 남음, 흔한 꼴이 다른 자리로
 * - 면·지름·모양이 다르면 잇지 않는다. 짝 안에서 옮긴 것으로 이은 가공(held)도 후보로는 센다
 *
 * 일의 양: 가공 수 n에 대해 O(n)(좌표까지 같은 것은 해시로) + 값마다 (빠진 수 × 더해진 수)의 합 — 무리를 찾느라 그 값의 빠진 것과 더해진 것을 맞댄다. 합이 WORK(2백만)를 넘으면
 * 곱이 큰 값부터 좌표까지 같은 것만 보고, 그것도 옮겼다고 하지 않는다(살필 것). 파일 수나 크기로 거르지 않는다
 */
import { CHUNK, Points } from './compare';
import type { MprPart, PanelFace } from './mpr';
import { ADDED, GONE, Shapes, TOL_INCH, TOL_MM, dimsOf, fileValues, majorOf, panelFeatures, samePanelFamily, type Dims, type PanelChange, type PanelCompare, type PanelFeature } from './panel-compare';

/** 이만큼의 자리가 같은 거리만큼 옮겨졌으면 무리다 */
const MANY = 3;
/** 좌표가 다른 무리는 떨어진 자리(basis)가 이만큼은 함께 가야 옮긴 것이다: 32 mm 줄이나 경첩 한둘은 다른 판에 새로 뚫어도 서로의 자리가 똑같다 */
const ENOUGH = 3;
/** 이 안(mm)의 가공은 한 자리로 본다: 경첩의 컵과 나사 구멍, 32 mm 줄(하나가 빠져도) */
const TOGETHER = 64.1;
const WORK = 1 << 21;
/** 「좌표까지 같다」고 보는 거리(mm) — 구멍 줄의 간격 반올림이 쌓인 것과 인치 셋째 자리까지. 이보다 작게 다르면 옮긴 거리로 적는다 */
const HERE = 0.03;
/** 옮긴 거리를 세는 칸(mm). 칸의 끝에서 EDGE 안쪽이면 옆 칸에도 센다 — 반올림이 다른 두 파일에서 한 무리가 두 칸으로 갈리지 않게 */
const STEP = 0.5;
const EDGE = 0.03;
/** 거리가 드는 칸(하나나 둘) */
const cellsOf = (d: number): number[] => {
  const v = (d + 0.02) / STEP;
  const c = Math.round(v);
  const e = v - c;
  return (0.5 - Math.abs(e)) * STEP > EDGE ? [c] : [c, c + Math.sign(e)];
};

/** 한 짝의 한쪽에서 짝이 없는 가공들(파일에 적힌 차례대로) */
export interface PanelLoose {
  /** 짝이 없는 가공의 수. list에서 이 뒤의 것은 짝 안에서 멀리 옮긴 것으로 이은 것 — 후보를 셀 때만 본다(그 자리에서 다른 판으로 갔을 수도 있어서) */
  n: number;
  list: readonly PanelFeature[];
  /** 가공마다 자리·치수에 들지 않는 파일 값 */
  extra: readonly ReadonlyMap<string, string>[];
  format: MprPart['format'];
  units: MprPart['units'];
  dims: Dims;
  /** 짝이 없는 파일이라 그 판의 가공 모두인가 */
  whole?: boolean;
}
export type PanelLoosePair = readonly [PanelLoose | null, PanelLoose | null] | 'lost' | null;

const pack = (p: MprPart, own: PanelFeature[], held: PanelFeature[] = []): PanelLoose | null => {
  const of = fileValues(p);
  const list = [...own, ...held];
  return list.length ? { n: own.length, list, extra: list.map((f) => of(f.op)), format: p.format, units: p.units, dims: dimsOf(p) } : null;
};

/** 견준 결과의 빠진 가공과 더해진 가공 */
export function panelLooseOf(c: PanelCompare, a: MprPart, b: MprPart): readonly [PanelLoose | null, PanelLoose | null] | null {
  const of = (type: typeof GONE | typeof ADDED): number[] => c.places.flatMap((p) => (p.type === type ? (type === GONE ? p.a : p.b) : [])).sort((x, y) => x - y);
  const far = c.places.filter((p) => p.move);
  const got = [pack(a, of(GONE).map((i) => c.a[i]!), far.flatMap((p) => p.a.map((i) => c.a[i]!))), pack(b, of(ADDED).map((j) => c.b[j]!), far.flatMap((p) => p.b.map((j) => c.b[j]!)))] as const;
  return got[0] || got[1] ? got : null;
}

/** 짝이 없는 파일의 가공 모두(모르는 가공은 견줄 때처럼 세지 않는다) */
export function* panelStrayOf(p: MprPart): Generator<void, PanelLoose | null> {
  const { list } = yield* panelFeatures(p);
  const l = pack(p, list.filter((f) => f.kind !== 'other'));
  return l && { ...l, whole: true };
}

/** 견준 짝 하나(짝이 없는 파일은 한쪽이 빔). not = 빠진 것과 잇지 않을 짝 — 사용자가 짝을 끊은 두 파일 */
export interface PanelLooseRow {
  loose: readonly [PanelLoose | null, PanelLoose | null];
  not?: ReadonlySet<number>;
}
/** 자리 하나: [짝의 번호, 그 짝에서 가공의 번호] */
export type PanelSpot = readonly [row: number, at: number];
/** 90°씩 돌리거나 뒤집은 것 */
type PanelTurn = 'mirror' | 'half' | 'quarter';
/** 한 판에서 다른 판으로 간 값이 같은 가공들. 살필 것이면 changes(달라진 값)·turn·why 가운데 하나 */
export interface PanelShift {
  from: PanelSpot[];
  to: PanelSpot[];
  /** 옮긴 만큼(면 안 두 축 — 그대로면 없음) */
  move?: readonly [number, number];
  changes: PanelChange[];
  turn?: PanelTurn;
  /** slide = 줄을 밀어도 맞음, more = 값이 같은 것이 다른 데에도 남음, place = 하나뿐인 값인데 자리가 다름, common = 자리가 다르고 어디에나 있는 꼴(ENOUGH) */
  why?: 'slide' | 'more' | 'place' | 'common';
}
/** 갈 수 있는 판이 여럿이라 정하지 못한 것: 판마다 첫 자리와, 빠진 가공의 수 */
export interface PanelDoubt {
  from: PanelSpot[];
  to: PanelSpot[];
  n: number;
}
export interface PanelFound {
  moved: PanelShift[];
  maybe: PanelShift[];
  doubt: PanelDoubt[];
  /** 옮긴 것(moved)을 뺀 빠진 가공·더해진 가공의 수 */
  left: readonly [number, number];
}

interface Item {
  row: number;
  at: number;
  f: PanelFeature;
  /** 옮김이 함께 가는 면의 짝: 0 = 윗·아랫면, 1 = 왼·오른쪽면, 2 = 앞·뒷면 */
  side: 0 | 1 | 2;
  /** 값이 모두 같은 것끼리의 번호, 종류·면·모양·지름만 같은 것끼리의 번호 */
  strict: number;
  weak: number;
  /** 같은 판 같은 면의 같은 자리면 같은 번호(겹친 구멍은 근거 하나) */
  spot: number;
  /** 짝 안에서 멀리 옮긴 것으로 이은 것 */
  held: boolean;
  /** 0 = 아직, 1 = 옮김, 2 = 살필 것이나 정하지 못한 것 */
  state: 0 | 1 | 2;
  /** 갈 수 있는 짝(−1 = 아직 없음, −2 = 여럿) */
  mate: number;
  /** 다른 판에서도 값과 좌표가 똑같은 가공이 빠졌다(더해졌다) — 어느 판의 것인지 모른다 */
  twin: boolean;
}
type Link = readonly [Item, Item];
/** 한 짝에서 다른 짝으로 같은 거리만큼 간 것들 */
interface Group {
  links: Link[];
  /** 좌표까지 같은가 */
  here: boolean;
  turn?: PanelTurn;
}

const sideOf = (f: PanelFace): 0 | 1 | 2 => (f === 'top' || f === 'bottom' ? 0 : f === 'left' || f === 'right' ? 1 : 2);
/** 고른 줄인가: 간격이 모두 가장 좁은 간격의 배수(하나가 빠진 32 mm 줄까지) */
function evenRow(l: number[]): boolean {
  const gaps = l.sort((x, y) => x - y).slice(1).map((v, i) => v - l[i]!).filter((v) => v > HERE);
  const pitch = gaps.reduce((x, y) => Math.min(x, y), Infinity);
  return gaps.length + 1 >= MANY && gaps.every((v) => Math.abs(v / pitch - Math.round(v / pitch)) * pitch <= HERE * 2);
}
/** 떨어진 자리의 수: 가까운 가공(TOGETHER)끼리와 값이 같은 고른 줄은 통째로 하나 */
function basis(links: readonly Link[]): number {
  const own = [...new Map(links.map(([x]) => [x.spot, x])).values()];
  const to = own.map((_, i) => i);
  const root = (i: number): number => (to[i] === i ? i : (to[i] = root(to[i]!)));
  const cells = new Map<string, number[]>();
  const rows = new Map<string, number[]>();
  own.forEach(({ f, strict }, i) => {
    const [a, b] = f.at.map((v) => Math.floor(v / TOGETHER)) as [number, number, number];
    for (let p = -1; p <= 1; p++)
      for (let q = -1; q <= 1; q++)
        for (const j of cells.get(`${a + p},${b + q}`) ?? []) if (root(i) !== root(j) && Math.hypot(f.at[0] - own[j]!.f.at[0], f.at[1] - own[j]!.f.at[1]) <= TOGETHER) to[root(i)] = root(j);
    const cell = cells.get(`${a},${b}`);
    if (cell) cell.push(i);
    else cells.set(`${a},${b}`, [i]);
    for (const k of [0, 1] as const) {
      const key = `${strict}|${k}|${Math.round(f.at[k] * 10)}`;
      const row = rows.get(key);
      if (row) row.push(i);
      else rows.set(key, [i]);
    }
  });
  for (const [key, row] of rows) if (row.length >= MANY && evenRow(row.map((i) => own[i]!.f.at[key.split('|')[1] === '0' ? 1 : 0]!))) for (const i of row) to[root(i)] = root(row[0]!);
  return own.filter((_, i) => root(i) === i).length;
}
/** 90°씩의 돌림과 뒤집음: [a의 a, a의 b, b의 a, b의 b, 이름] — 앞의 것이 먼저다(대칭인 무리는 여럿에 맞는다) */
const TURNS: readonly (readonly [number, number, number, number, PanelTurn])[] = [
  [-1, 0, 0, 1, 'mirror'],
  [1, 0, 0, -1, 'mirror'],
  [-1, 0, 0, -1, 'half'],
  [0, -1, 1, 0, 'quarter'],
  [0, 1, -1, 0, 'quarter'],
  [0, 1, 1, 0, 'mirror'],
  [0, -1, -1, 0, 'mirror'],
];

/** 짝이 없는 가공들을 다른 짝의 것과 잇는다. 이을 것이 하나도 없으면 null */
export function* findPanelMoved(rows: readonly PanelLooseRow[]): Generator<void, PanelFound | null> {
  const loose = (s: 0 | 1, r: number): PanelLoose => rows[r]!.loose[s]!;
  const tol = rows.some((r) => r.loose.some((l) => l?.units === 'inch')) ? TOL_INCH : TOL_MM;
  let n = 0;
  // ── 열쇠 ──
  const [shapes, values, spots] = [new Shapes(tol, true), new Points(tol), new Points(0.05)];
  const V = (v: number): number => values.id(v, 0, 0);
  const names = [new Map<string, number>(), new Map<string, number>()] as const;
  const idOf = (m: Map<string, number>, t: string): number => {
    let i = m.get(t);
    if (i === undefined) m.set(t, (i = m.size));
    return i;
  };
  const FACES: readonly PanelFace[] = ['top', 'bottom', 'left', 'right', 'front', 'back'];
  const all: [Item[], Item[]] = [[], []];
  for (const s of [0, 1] as const)
    for (const [row, r] of rows.entries())
      for (const [at, f] of (r.loose[s]?.list ?? []).entries()) {
        if (!(++n % CHUNK)) yield;
        const [rel, way] = shapes.of(f);
        const start = f.closed && f.kind === 'contour' ? `${V(f.path![0]!.a - f.at[0])},${V(f.path![0]!.b - f.at[1])}` : '';
        const base = `${f.kind}|${f.face}|${rel}|${V(majorOf(f))}|${V(f.at[2])}`;
        // 관통은 뚫고 나간 길이로(두께가 다른 판에서도 관통은 관통)
        const depth = f.size.depth === undefined ? '' : f.through ? `t${V(f.over)}` : V(f.size.depth);
        const strict = idOf(names[0], `${base}|${depth}|${f.on}|${f.tool}|${f.comp ?? ''}|${f.kind === 'contour' || f.kind === 'groove' ? way : ''}|${start}`);
        all[s].push({ row, at, f, side: sideOf(f.face), strict, weak: idOf(names[1], base), spot: spots.id(f.at[0], f.at[1], (row * 2 + s) * 8 + FACES.indexOf(f.face)), held: at >= r.loose[s]!.n, state: 0, mate: -1, twin: false });
      }
  const total = all.map((l) => l.filter((x) => !x.held).length) as [number, number];
  if (!total[0] || !total[1] || rows.length < 2) return null;

  /** 잇지 않을 두 판: 사용자가 짝을 끊은 두 파일, 좌표를 재는 쪽이 다를 수 있는 MPR과 PGI·XML */
  const apart = (r: number, s: number): boolean => !!rows[r]!.not?.has(s) || !samePanelFamily(loose(0, r).format, loose(1, s).format);
  const formats = rows.flatMap((r) => r.loose.flatMap((l) => (l ? [l.format] : [])));
  const choosy = rows.some((r) => r.not) || formats.some((f) => !samePanelFamily(f, formats[0]!));
  const tolOf = ([x, y]: Link): number => (loose(0, x.row).units === 'inch' || loose(1, y.row).units === 'inch' ? TOL_INCH : TOL_MM) + x.f.slack + y.f.slack;
  const shift = ([x, y]: Link): [number, number] => [y.f.at[0] - x.f.at[0], y.f.at[1] - x.f.at[1]];
  /** 옆면의 높이는 두께가 다르면 아랫면·가운데·윗면 어디에서 잰 것이든 같은 자리다 */
  const lift = ([x, y]: Link): number => {
    const d = y.f.at[1] - x.f.at[1];
    const t = loose(1, y.row).dims.T - loose(0, x.row).dims.T;
    return x.side && [t, t / 2].some((v) => Math.abs(d - v) <= HERE) ? 0 : d;
  };
  const isHere = (l: Link): boolean => Math.abs(shift(l)[0]) <= HERE && Math.abs(lift(l)) <= HERE;
  const places = (links: readonly Link[]): number => new Set(links.map((l) => l[0].spot)).size;
  const open = (x: Item): boolean => !x.state && !x.held;
  const still = ([x, y]: Link): boolean => open(x) && open(y);

  const res = { moved: [] as PanelShift[], maybe: [] as PanelShift[], doubt: [] as PanelDoubt[] };
  /** 이은 것을 값과 거리가 같은 것끼리 한 줄로 적는다 */
  const put = (links: readonly Link[], more: Pick<PanelShift, 'why' | 'turn'>): Map<number, PanelShift> => {
    const byValue = new Map<number, PanelShift>();
    const lines = new Map<string, PanelShift>();
    const by = new Points(HERE * 2);
    for (const l of links) {
      const [x, y] = l;
      const changes = changesOf(l);
      x.state = y.state = more.why || more.turn || changes.length ? 2 : 1;
      const t = shift(l);
      const far = Math.hypot(t[0], t[1]) > tolOf(l) ? t : null;
      const key = `${x.row}|${y.row}|${x.strict}|${more.turn ? '' : far ? by.id(far[0], far[1], 0) : ''}|${JSON.stringify(changes)}`;
      const was = lines.get(key);
      if (was) was.from.push([x.row, x.at]), was.to.push([y.row, y.at]);
      else lines.set(key, { from: [[x.row, x.at]], to: [[y.row, y.at]], changes, ...(far && !more.turn ? { move: far } : {}), ...more });
      if (!was) byValue.set(x.strict, lines.get(key)!);
    }
    for (const l of lines.values()) (l.why || l.turn || l.changes.length ? res.maybe : res.moved).push(l);
    return byValue;
  };
  /** 종류·면·모양·지름이 같은 두 가공의 다른 값 */
  const changesOf = ([x, y]: Link): PanelChange[] => {
    const [f, g] = [x.f, y.f];
    const [p, q] = [loose(0, x.row), loose(1, y.row)];
    const out: PanelChange[] = [];
    const e = tolOf([x, y]);
    const deep = f.size.depth !== undefined && g.size.depth !== undefined && (f.through !== g.through || Math.abs(f.through ? f.over - g.over : f.size.depth - g.size.depth) > e);
    if (deep) out.push({ name: 'depth', from: f.size.depth, to: g.size.depth, fromThrough: f.through, toThrough: g.through });
    const mixed = p.format !== q.format;
    if (f.tool !== g.tool && !(mixed && (!f.tool || !g.tool))) out.push({ name: 'tool', from: f.tool, to: g.tool });
    if (f.comp !== g.comp) out.push({ name: 'comp', from: f.comp, to: g.comp });
    if (f.on !== g.on) out.push({ name: 'on', from: f.on, to: g.on });
    if (x.strict !== y.strict && !out.length && f.path) out.push({ name: f.closed ? 'start' : 'dir' });
    if (!mixed)
      for (const key of new Set([...p.extra[x.at]!.keys(), ...q.extra[y.at]!.keys()])) {
        const [v, w] = [p.extra[x.at]!.get(key) ?? '', q.extra[y.at]!.get(key) ?? ''];
        if (v !== w) out.push({ name: 'file', key, from: v, to: w });
      }
    return out;
  };

  /** 값의 번호마다 빠진 것과 더해진 것 */
  const bagsOf = (key: 'strict' | 'weak', ok: (x: Item) => boolean = () => true): Map<number, [Item[], Item[]]> => {
    const bags = new Map<number, [Item[], Item[]]>();
    for (const s of [0, 1] as const)
      for (const x of all[s])
        if (!x.state && ok(x)) {
          const b = bags.get(x[key]);
          if (b) b[s].push(x);
          else bags.set(x[key], s ? [[], [x]] : [[x], []]);
        }
    for (const [k, b] of bags) if (!b[0].length || !b[1].length) bags.delete(k);
    return bags;
  };
  const claim = (x: Item, row: number): void => void (x.mate = x.mate === -1 || x.mate === row ? row : -2);

  /**
   * 같은 거리만큼 간 것들(셋 이상)을 찾는다: 값이 같은 빠진 것과 더해진 것을 모두 맞대 거리의 칸마다 센다. 먼저 해시 칸으로 수만 세고, 셋이 넘는 칸만 다시 모은다.
   * turn = 빠진 쪽을 돌려 볼 때의 번호(TURNS). 맞대지 못한 값은 wide에
   */
  function* groupsOf(bags: ReadonlyMap<number, readonly [Item[], Item[]]>, wide: Set<number>, turn = -1): Generator<void, Map<number, Group[]>> {
    const out = new Map<number, Group[]>();
    const small = [...bags].map(([k, [p, q]]) => [k, p.length * q.length] as const).sort((x, y) => x[1] - y[1]);
    let work = 0;
    const use = small.filter(([k, w]) => (work += w) <= WORK || (wide.add(k), false));
    const m = turn < 0 ? null : TURNS[turn]!;
    /** 판을 뒤집거나 돌려 놓은 것이면 거꾸로 가는 축의 거리는 판의 길이나 폭이다. 아니면 우연히 맞은 것(고른 줄은 어디서나 뒤집힌다) */
    const flips = (pair: number, mid: readonly [number, number]): boolean => {
      const [p, q] = [loose(0, Math.floor(pair / 3 / rows.length)).dims, loose(1, Math.floor(pair / 3) % rows.length).dims];
      const size = (v: number): boolean => [p.L, p.W, q.L, q.W].some((d) => Math.abs(d - v) <= HERE);
      return (m![0] + m![1] > 0 || size(mid[0])) && (m![2] + m![3] > 0 || size(mid[1]));
    };
    const count = new Uint8Array(1 << 20);
    const cells = new Map<number, Map<number, Link[]>>();
    for (const pass of [0, 1])
      for (const [k] of use) {
        const [lost, added] = bags.get(k)!;
        for (const x of lost) {
          const [a, b] = m ? [m[0] * x.f.at[0] + m[1] * x.f.at[1], m[2] * x.f.at[0] + m[3] * x.f.at[1]] : x.f.at;
          for (const y of added) {
            if (!(++n % (CHUNK * 8))) yield;
            if (apart(x.row, y.row) || (!m && isHere([x, y]))) continue;
            const pair = (x.row * rows.length + y.row) * 3 + x.side;
            for (const ca of cellsOf(y.f.at[0] - a))
              for (const cb of cellsOf(y.f.at[1] - b)) {
                let h = Math.imul(pair ^ Math.imul(ca, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(cb, 0xc2b2ae35);
                h = (h ^ (h >>> 15)) & (count.length - 1);
                if (!pass) count[h] = Math.min(255, count[h]! + 1);
                else if (count[h]! >= MANY) {
                  let c = cells.get(pair);
                  if (!c) cells.set(pair, (c = new Map()));
                  const cell = ca * 1048576 + cb;
                  const l = c.get(cell);
                  if (l) l.push([x, y]);
                  else c.set(cell, [[x, y]]);
                }
              }
          }
        }
      }
    for (const [pair, list] of cells) {
      const got: Group[] = [];
      const seen: [number, number][] = [];
      for (let links of list.values())
        // 한 칸 안에서도 거리가 갈리면 가운데 값에 맞는 것부터
        while (links.length >= MANY) {
          if (!(++n % CHUNK)) yield;
          const t = links.map((l): [number, number] => (m ? [l[1].f.at[0] - m[0] * l[0].f.at[0] - m[1] * l[0].f.at[1], l[1].f.at[1] - m[2] * l[0].f.at[0] - m[3] * l[0].f.at[1]] : shift(l)));
          const mid = [0, 1].map((k) => t.map((v) => v[k as 0 | 1]).sort((x, y) => x - y)[t.length >> 1]!) as [number, number];
          const near = links.map((l, i) => Math.abs(t[i]![0] - mid[0]) <= tolOf(l) * 2 && Math.abs(t[i]![1] - mid[1]) <= tolOf(l) * 2);
          const [used, own] = [new Set<Item>(), [] as Link[]];
          links.forEach((l, i) => {
            if (!near[i] || used.has(l[0]) || used.has(l[1])) return;
            used.add(l[0]).add(l[1]);
            own.push(l);
          });
          // 두 칸에 든 같은 무리는 하나만
          if (places(own) >= MANY && (!m || flips(pair, mid)) && !seen.some((v) => Math.abs(v[0] - mid[0]) <= EDGE && Math.abs(v[1] - mid[1]) <= EDGE)) {
            seen.push(mid);
            got.push({ links: own, here: false });
          }
          const rest = links.filter((_, i) => !near[i]);
          if (rest.length === links.length) break;
          links = rest;
        }
      if (!got.length) continue;
      const key = Math.floor(pair / 3);
      const was = out.get(key);
      if (was) for (const g of got) was.push(g);
      else out.set(key, got);
    }
    return out;
  }

  /** 하나나 둘뿐인 값이 다른 자리로 간 것 */
  const lone: Link[][] = [];
  // ── 값이 같은 것 → 깊이·공구 등이 다른 것 ──
  for (const key of ['strict', 'weak'] as const) {
    const exact = key === 'strict';
    const bags = bagsOf(key);
    for (const s of [0, 1] as const) for (const x of all[s]) x.mate = -1;
    const wide = new Set<number>();
    const groups = yield* groupsOf(bags, wide);
    // 돌리거나 뒤집으면 맞는 무리: 자리만 보면 되는 구멍과 둥근 포켓만. 늘 살필 것이지만, 옮김이 맞는지 가릴 때도 견준다
    const turned = new Map<number, Group[]>();
    if (exact) {
      const flat = bagsOf('strict', (x) => !x.side && (!x.f.path || (x.f.ring !== undefined && x.f.kind === 'pocket')));
      for (const turn of TURNS.keys())
        for (const [pair, list] of yield* groupsOf(flat, new Set(), turn)) {
          const own = turned.get(pair) ?? [];
          if (!own.length) turned.set(pair, own);
          for (const g of list) own.push({ ...g, turn: TURNS[turn]![4] });
        }
    }

    // 좌표까지 같은 것: 자리마다 한 번씩만 본다(그 자리에 든 짝이 많아도 맞대지 않는다)
    const here = new Points(HERE);
    const at: [Item[], Item[]][] = [];
    for (const [k, bag] of bags)
      for (const s of [0, 1] as const)
        for (const x of bag[s]) {
          if (!(++n % CHUNK)) yield;
          const { T } = loose(s, x.row).dims;
          const [a, b] = x.f.at;
          // 옆면은 아랫면·윗면·가운데에서 잰 높이마다
          (x.side ? [b, b - T, b - T / 2] : [b]).forEach((z, v) => (at[here.id(a, z, k * 4 + v)] ??= [[], []])[s].push(x));
        }
    const rowsIn = (l: readonly Item[]): number[] => [...new Set(l.map((x) => x.row))];
    const linked = new Set<Item>();
    for (const [lost, added] of at.values()) {
      for (const l of [lost, added]) if (l.length > 1 && rowsIn(l.filter(open)).length > 1) for (const x of l) x.twin = true;
      if (!lost.length || !added.length) continue;
      const [p, q] = [rowsIn(lost), rowsIn(added)];
      for (const x of lost) for (const s of choosy ? q.filter((v) => !apart(x.row, v)) : q.slice(0, 2)) claim(x, s);
      for (const y of added) for (const r of choosy ? p.filter((v) => !apart(v, y.row)) : p.slice(0, 2)) claim(y, r);
      if (p.length * q.length > 16) continue;
      for (const r of p)
        for (const s of q) {
          const [l, m] = [lost.filter((x) => x.row === r && open(x)), added.filter((y) => y.row === s && open(y))];
          if (apart(r, s) || !l.length || !m.length) continue;
          // 같은 자리에 겹쳐 적힌 가공은 수가 같을 때만 차례대로
          if (l.length !== m.length) {
            for (const x of [...l, ...m]) x.mate = -2;
            continue;
          }
          const pair = r * rows.length + s;
          const list = groups.get(pair) ?? [];
          if (!list.length) groups.set(pair, list);
          let g = list.find((v) => v.here);
          if (!g) list.push((g = { links: [], here: true }));
          for (const [i, x] of l.entries()) if (!linked.has(x) && !linked.has(m[i]!)) linked.add(x).add(m[i]!), g.links.push([x, m[i]!]);
        }
    }
    // 좌표까지 똑같은 무리가 간 판이 하나면 빠진 가공은 그 판이 먼저다. 더해진 가공에는 거리를 옮겨야 맞는 판도 후보지만, 그 무리가 똑같은 무리보다 작으면(더해진 것을 다 풀지 못함) 서로 후보가 아니다
    const firm = new Map<Item, number>();
    for (const list of groups.values())
      for (const g of list) {
        const own = g.here ? g.links.filter(([x, y]) => x.mate === y.row && y.mate === x.row) : [];
        const byValue = new Map<number, Link[]>();
        for (const l of own) {
          const v = byValue.get(l[0][key]);
          if (v) v.push(l);
          else byValue.set(l[0][key], [l]);
        }
        for (const l of byValue.values()) {
          const size = places(l);
          if (size >= MANY) for (const x of l.flat()) firm.set(x, size);
        }
      }
    // 무리가 갈 수 있는 짝. 같은 파일 안에서 옮겨진 무리도 후보다
    for (const of of [groups, turned])
      for (const [pair, list] of of)
        for (const g of list) {
          if (g.here) continue;
          const size = places(g.links);
          for (const [x, y] of g.links) {
            if (firm.has(x) || size < (firm.get(y) ?? 0)) continue;
            claim(x, pair % rows.length);
            claim(y, Math.floor(pair / rows.length));
          }
        }
    const clear = (l: Link): boolean => still(l) && l[0].mate === l[1].row && l[1].mate === l[0].row;
    const pairs = [...groups].filter(([pair]) => Math.floor(pair / rows.length) !== pair % rows.length).sort((x, y) => x[0] - y[0]);

    // 좌표까지 같은 무리를 모두 본 뒤에 거리를 옮긴 무리를 본다(먼저 본 판의 옮긴 무리가 다른 판의 똑같은 무리를 가져가지 않게)
    for (const [pair, list, exactly] of [...pairs.map((v) => [...v, true] as const), ...pairs.map((v) => [...v, false] as const)]) {
      const rivals = [...list, ...(turned.get(pair) ?? [])];
      for (;;) {
        if (!(++n % 64)) yield;
        /** 갈 곳이 하나인 것만 남긴 무리 가운데 자리가 가장 많은 것. 옆면의 무리는 윗·아랫면의 무리를 다 본 뒤에(따라가지 못하고 흔한 꼴로 끝나지 않게 — follow) */
        let best: [Group, Link[], number] | null = null;
        for (const g of list) {
          if (exactly && !g.here) continue;
          const own = g.links.filter((l) => clear(l) && !wide.has(l[0][key]));
          const size = places(own);
          if (size < MANY) continue;
          const late = best ? +!!g.links[0]![0].side - +!!best[0].links[0]![0].side : -1;
          if (exactly ? !best || size > best[2] : late < 0 || (!late && size > best![2])) best = [g, own, size];
        }
        if (!best) break;
        const [g, own, size] = best;
        const [lost, added] = [new Set(own.map((l) => l[0])), new Set(own.map((l) => l[1]))];
        // 같은 두 판 사이에서 다르게 이어도(다른 거리·돌림) 그만큼 맞고 남는 것이 달라지면, 어느 것이 정말 빠졌는지 모른다
        const other = rivals.filter((v) => {
          const l = v === g ? [] : v.links.filter(([x, y]) => !x.state && !y.state);
          return places(l) >= size && !(g.here && v.turn) && l.some(([x, y]) => lost.has(x) || added.has(y)) && l.some(([x, y]) => !lost.has(x) || (!g.here && !added.has(y)));
        });
        if (!other.length) {
          const twin = (l: Link): boolean => l[0].twin || l[1].twin;
          const also = own[0]![0].side || g.here ? [] : follow(own, key);
          const n = g.here ? ENOUGH : basis(own);
          if (n >= ENOUGH || (n > 1 && filled([...own, ...also]))) {
            put([...own.filter((l) => !twin(l)), ...also], {});
            put(own.filter(twin), { why: 'more' });
          } else put(own, { why: 'common' });
        }
        else {
          // 좌표까지 같은 것은 저마다의 근거라, 다르게 이을 수 있는 것만 정하지 못한다(나머지는 다시 본다). 거리를 옮긴 무리는 통째로
          const loops = new Set(other.flatMap((v) => v.links.flat()));
          const lines = put(g.here ? own.filter(([x, y]) => loops.has(x) || loops.has(y)) : own, { why: 'slide' });
          for (const v of other)
            for (const l of v.links)
              if (lost.has(l[0]) || added.has(l[1]))
                for (const s of [0, 1] as const)
                  if (open(l[s])) {
                    l[s].state = 2;
                    lines.get(l[s].strict)?.[s ? 'to' : 'from'].push([l[s].row, l[s].at]);
                  }
        }
      }
    }
    for (const [pair, list] of turned) {
      if (Math.floor(pair / rows.length) === pair % rows.length) continue;
      if (!(++n % 64)) yield;
      for (const g of list.sort((x, y) => y.links.length - x.links.length)) {
        const own = g.links.filter(clear);
        if (places(own) >= MANY) put(own, { turn: g.turn! });
      }
    }
    // 셋이 안 되는 것: 좌표까지 같고, 폴더를 통틀어 그 값이 남김없이 이어질 때만
    const few = new Map<number, Link[]>();
    for (const [, list] of pairs)
      for (const l of list.find((v) => v.here)?.links.filter(clear) ?? []) {
        const own = few.get(l[0][key]);
        if (own) own.push(l);
        else few.set(l[0][key], [l]);
      }
    for (const [k, own] of few) {
      const mine = new Set<Item>(own.flat());
      const even = !wide.has(k) && bags.get(k)!.every((l) => l.every((x) => x.held || x.state === 1 || mine.has(x)));
      if (even || exact) put(own, even ? {} : { why: 'more' });
    }

    if (!exact) break;
    // 하나나 둘뿐인 값이 다른 자리로. 둘이면 파일에 적힌 차례가 바뀐 것도 본다. 깊이 등이 달라진 무리와 함께 갔을 수 있으므로 적는 것은 맨 뒤에
    for (const [lost, added] of bags.values()) {
      if (lost.length !== added.length || lost.length >= MANY || ![...lost, ...added].every((x) => open(x) && x.mate === -1)) continue;
      const [r, s] = [lost[0]!.row, added[0]!.row];
      if (r === s || apart(r, s) || lost.some((x) => x.row !== r) || added.some((y) => y.row !== s)) continue;
      const own = [added, [...added].reverse()].map((l) => lost.map((x, i): Link => [x, l[i]!])).find((l) => l.every((v) => shift(v).every((d, k) => Math.abs(d - shift(l[0]!)[k]!) <= HERE)));
      if (own) lone.push(own);
    }
    // 갈 수 있는 판이 여럿인 것: 값마다 빠진 판과 더해진 판을 한 덩이로 묶는다
    const knot = new Map<string, string>();
    const root = (x: string): string => {
      let r = x;
      while (knot.has(r) && knot.get(r) !== r) r = knot.get(r)!;
      knot.set(x, r);
      return r;
    };
    const node = (s: 0 | 1, x: Item): string => `${x[key]}|${s}|${x.row}`;
    const tie = (x: string, y: string): void => void knot.set(root(x), root(y));
    const may = (x: Item): boolean => !x.state && x.mate !== -1;
    for (const l of at.values()) {
      const [p, q] = l.map((v) => v.filter(may)) as [Item[], Item[]];
      if (p.length && q.length && [...p, ...q].some((x) => x.mate === -2 && !x.held)) for (const s of [0, 1] as const) for (const x of [p, q][s]!) tie(node(0, p[0]!), node(s, x));
    }
    for (const list of groups.values()) for (const g of list) if (!g.here) for (const [x, y] of g.links) if (may(x) && may(y) && ((x.mate === -2 && !x.held) || (y.mate === -2 && !y.held))) tie(node(0, x), node(1, y));
    const knots = new Map<string, [Map<number, PanelSpot>, Map<number, PanelSpot>, number, number]>();
    for (const s of [0, 1] as const)
      for (const x of all[s]) {
        if (!may(x) || !knot.has(node(s, x))) continue;
        const t = root(node(s, x));
        let e = knots.get(t);
        if (!e) knots.set(t, (e = [new Map(), new Map(), 0, 0]));
        if (!e[s].has(x.row)) e[s].set(x.row, [x.row, x.at]);
        if (!x.held) e[s ? 3 : 2]++, (x.state = 2);
      }
    for (const [p, q, count, came] of knots.values()) if (count && came) res.doubt.push({ from: [...p.values()], to: [...q.values()], n: count });
  }
  for (const own of lone) if (own.every(still)) put(own, { why: 'place' });

  /** 새 판의 가공이 모두 이 무리에서 왔거나, 없어진 판의 가공이 모두 이 무리로 갔는가(판을 나누거나 합친 것) */
  function filled(links: readonly Link[]): boolean {
    return ([0, 1] as const).some((s) => {
      const { row } = links[0]![s];
      const mine = new Set(links.map((l) => l[s]));
      return loose(s, row).whole && all[s].every((x) => x.row !== row || mine.has(x));
    });
  }

  /** 윗·아랫면의 무리와 같은 거리만큼 간 옆면의 가공(셋이 안 되어도 — 판의 한쪽을 떼어 새 판으로 만들면 끝의 구멍 한둘이 함께 간다) */
  function follow(own: readonly Link[], key: 'strict' | 'weak'): Link[] {
    const [x0, y0] = own[0]!;
    const t = shift(own[0]!);
    const out: Link[] = [];
    const used = new Set<Item>();
    const free = (s: 0 | 1, row: number, far: number): Item[] => all[s].filter((x) => x.side && x.row === row && open(x) && (x.mate === -1 || x.mate === far));
    const to = free(1, y0.row, x0.row);
    for (const x of free(0, x0.row, y0.row)) {
      const fit = to.filter((y) => !used.has(y) && y[key] === x[key] && Math.abs(y.f.at[0] - x.f.at[0] - t[x.side === 1 ? 1 : 0]!) <= HERE && Math.abs(lift([x, y])) <= HERE);
      if (fit.length !== 1) continue;
      used.add(fit[0]!);
      out.push([x, fit[0]!]);
    }
    return out;
  }

  const count = res.moved.reduce((k, m) => k + m.from.length, 0);
  if (!res.moved.length && !res.maybe.length && !res.doubt.length) return null;
  const order = (x: { from: PanelSpot[]; to: PanelSpot[] }, y: typeof x): number => x.from[0]![0] - y.from[0]![0] || x.from[0]![1] - y.from[0]![1] || x.to[0]![0] - y.to[0]![0];
  return { moved: res.moved.sort(order), maybe: res.maybe.sort(order), doubt: res.doubt.sort(order), left: [total[0] - count, total[1] - count] };
}
