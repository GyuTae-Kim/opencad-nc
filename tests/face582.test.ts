/**
 * 582차 면(공구 방향) 하나를 골라 깎기.
 * 답은 앱 코드를 보지 않고 따로 짠 것이다: (1) 같은 홈을 똑바로 선 면에 적은 프로그램을 깎은 소재, (2) 회전 행렬 손셈으로 옮긴 자리, (3) 이동마다의 면을 세는 작은 상태 모형.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { FLAG_MACHINE_EST, MOVE_ARC, MOVE_RAPID, type NcMachineOptions } from '../src/model';
import { SimEngine } from '../src/sim/engine';
import { faceBack, faceMatrix, faceMoves, faceRows, firstFace, toFacePoint, type FaceRow } from '../src/sim/face';
import { HeightGrid, gridFor, type GridSpec } from '../src/sim/grid';
import { cutBox, defaultStock, simBlocker, sweepArea } from '../src/sim/setup';
import { prepareTool } from '../src/sim/tool';

const view = (name: string, text: string, o: { machine?: Partial<NcMachineOptions> } & object = {}): NcPayload => parseForView(name, new TextEncoder().encode(text), o).nc!;

/** 난수(시드) */
function rng(seed: number): { r: () => number; int: (a: number, b: number) => number; of: <T>(l: readonly T[]) => T } {
  let s = seed >>> 0;
  const r = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
  return { r, int, of: (l) => l[int(0, l.length - 1)]! };
}

// ── 손셈: 3×3 행렬(행 우선) ──
type M3 = number[];
type V3 = number[];
const rot = (axis: number, deg: number): M3 => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return axis === 0 ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === 1 ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1];
};
const mul = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3]! * b[j]! + a[i * 3 + 1]! * b[3 + j]! + a[i * 3 + 2]! * b[6 + j]!));
const at = (m: M3, o: V3, p: V3): V3 => [0, 1, 2].map((i) => m[i * 3]! * p[0]! + m[i * 3 + 1]! * p[1]! + m[i * 3 + 2]! * p[2]! + o[i]!);
const off = (m: M3, o: V3, q: V3): V3 => [0, 1, 2].map((i) => [0, 1, 2].reduce((s, k) => s + m[k * 3 + i]! * (q[k]! - o[k]!), 0));
const far = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.max(...[0, 1, 2].map((k) => Math.abs(a[k]! - b[k]!)));
const I3 = rot(2, 0);

/** 방언 하나: 같은 뜻의 줄 */
interface Lang {
  name: string;
  file: string;
  wrap: (l: string[]) => string;
  /** 직선(적은 축만) — 회전축 셋을 함께 적을 수 있다 */
  line: (rapid: boolean, p: (number | null)[], abc?: number[]) => string;
  /** 원점 o, 각 e의 평면을 켬(공구를 맞출지) */
  plane: (o: V3, e: V3, align: boolean) => string[];
  /** 그 평면의 방향 */
  turn: (e: V3) => M3;
  angles: (g: ReturnType<typeof rng>) => V3;
  planeOff: string[];
  /** 각이 모두 0인 평면으로 돌리면 C도 0도로 돌아오는가 */
  home?: boolean;
  wcs?: (n: number) => string;
}
const words = (p: (number | null)[], names: string, sign: boolean): string[] => p.flatMap((v, k) => (v === null ? [] : [`${names[k]}${sign && v >= 0 ? '+' : ''}${v.toFixed(3)}`]));
const iso = (rapid: boolean, p: (number | null)[], abc: number[] = []): string => [rapid ? 'G0' : 'G1', ...words(p, 'XYZ', false), ...words(abc, 'ABC', false), ...(rapid ? [] : ['F500'])].join(' ');
const euler = (e: V3): M3 => mul(mul(rot(2, e[0]!), rot(0, e[1]!)), rot(2, e[2]!));
/** 축 하나만 도는 평면(여러 축을 겹치는 차례는 572·580차 시험이 본다) */
const single = (e: V3): M3 => e.reduce<M3>((m, d, k) => (d ? rot(k, d) : m), I3);
const one = (g: ReturnType<typeof rng>): V3 => {
  const [k, d] = [g.int(0, 5), g.of([10, 25, 30, 45, 60, 90, -20, -37, -90])];
  return k === 5 ? [0, 0, d] : k === 4 ? [0, 0, 0] : k % 2 ? [0, d, 0] : [d, 0, 0];
};
const eul = (g: ReturnType<typeof rng>): V3 => [g.of([0, 0, 90, 30, -45]), g.of([0, 20, 30, 45, 90, 120]), g.of([0, 0, 90, -30])];
const s2 = (v: number): string => `${v < 0 ? '' : '+'}${v}`;
const LANGS: Lang[] = [
  {
    name: 'fanuc', file: 'a.nc', wrap: (l) => ['%', 'O1', 'G21 G17 G90 G54', 'T1 M6', 'S5000 M3', ...l, 'M30', '%'].join('\n'), line: iso,
    plane: (o, e, align) => [`G68.2 X${o[0]} Y${o[1]} Z${o[2]} I${e[0]} J${e[1]} K${e[2]}`, ...(align ? ['G53.1'] : [])], turn: euler, angles: eul, planeOff: ['G69'], wcs: (n) => `G${54 + n}`,
  },
  {
    name: 'haas', file: 'a.nc', wrap: (l) => ['%', 'O01000 (HAAS UMC)', 'G187 P3 E0.1', 'G21 G17 G90 G54', 'T1 M6', 'S5000 M3', ...l, 'M30', '%'].join('\n'), line: iso,
    plane: (o, e, align) => [`G268 X${o[0]}. Y${o[1]}. Z${o[2]}. I${e[0]}. J${e[1]}. K${e[2]}. Q313`, ...(align ? ['G253'] : [])], turn: euler, angles: eul, planeOff: ['G269'], wcs: (n) => `G${54 + n}`,
  },
  {
    name: 'siemens', file: 'a.mpf', wrap: (l) => ['G17 G90 G71 G54', 'T1 D1 M6', 'S5000 M3', ...l, 'M30'].join('\n'), line: iso,
    plane: (o, e, align) => [`CYCLE800(1,"TC",200000,57,${o.join()},${e.join()},0,0,0,${align ? 1 : 0})`], turn: single, angles: one, planeOff: ['CYCLE800()'], home: true, wcs: (n) => `G${54 + n}`,
  },
  {
    name: 'heidenhain', file: 'a.h', wrap: (l) => ['BEGIN PGM A MM', 'TOOL CALL 1 Z S5000', 'M3', ...l, 'END PGM A MM'].map((t, i) => `${i} ${t}`).join('\n'),
    line: (rapid, p, abc = []) => ['L', ...words(p, 'XYZ', true), ...words(abc, 'ABC', true), 'R0', rapid ? 'FMAX' : 'F500'].join(' '),
    plane: (o, e, align) => ['CYCL DEF 7.0 DATUM SHIFT', ...o.map((v, k) => `CYCL DEF 7.${k + 1} ${'XYZ'[k]}${s2(v)}`), `PLANE SPATIAL SPA${s2(e[0]!)} SPB${s2(e[1]!)} SPC${s2(e[2]!)} ${align ? 'TURN FMAX' : 'STAY'}`],
    turn: single, angles: one, home: true, planeOff: ['PLANE RESET STAY', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+0', 'CYCL DEF 7.2 Y+0', 'CYCL DEF 7.3 Z+0'],
  },
];

const BOX = { min: [-10, -30, -20] as [number, number, number], max: [90, 30, 0] as [number, number, number] };
const SPEC = gridFor(BOX, 120);
/** 면 하나만 깎기(깎기 화면과 같은 준비) */
function carve(nc: NcPayload, id: number, spec: GridSpec = SPEC, bodies = false): { h: Float32Array; engine: SimEngine } {
  const m = nc.moves;
  const { flags, skip } = nc.faces ? faceMoves(m, nc.faces, id) : { flags: m.flags, skip: null };
  const back = nc.faces ? faceBack(nc.faces.list[id]!) : null;
  const grid = new HeightGrid(spec);
  const engine = new SimEngine(
    { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep, ...(skip ? { doubt: skip.move } : {}), ...(back ? { back } : {}) },
    grid,
    () => prepareTool({ kind: 'flat', diameter: 8, corner: 0, angle: 118, ...(bodies ? { fluteLen: 3, shankDia: 20 } : {}) }),
  );
  engine.advance({ move: m.count, frac: 0 });
  return { h: grid.h, engine };
}
const diff = (a: Float32Array, b: Float32Array): number => (a.length === b.length ? a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0) : NaN);
const cutCount = (h: Float32Array): number => h.reduce((n, v) => n + (v < 0 ? 1 : 0), 0);
const rows = (nc: NcPayload): FaceRow[] => faceRows(nc.moves, nc.faces!).rows;
const why = (nc: NcPayload): string | null => simBlocker({ kind: nc.kind, lathe: false, rotaryAxes: false, text: '', hasCut: true, ...(nc.dirs ? { dirs: nc.dirs } : {}), ...(nc.faces ? { faces: nc.faces } : {}), moves: nc.moves })?.code ?? null;

/** 무작위 홈과 구멍: 이 줄은 똑바로 선 면에서나 기운 면에서나 글자까지 같다 */
function pocket(g: Lang, q: ReturnType<typeof rng>): string[] {
  const l = [g.line(true, [q.int(-50, 800) / 10, q.int(-250, 250) / 10, 50])];
  for (let n = q.int(2, 5); n > 0; n--) {
    l.push(g.line(true, [q.int(-50, 850) / 10, q.int(-250, 250) / 10, null]), g.line(true, [null, null, 2]), g.line(false, [null, null, -q.int(5, 150) / 10]));
    for (let k = q.int(1, 4); k > 0; k--) l.push(g.line(false, [q.r() < 0.7 ? q.int(-50, 850) / 10 : null, q.int(-250, 250) / 10, q.r() < 0.3 ? -q.int(5, 150) / 10 : null]));
    l.push(g.line(true, [null, null, 50]));
  }
  return l;
}

describe('같은 홈은 어느 면에 적어도 그 면의 좌표에서 칸마다 같은 소재다', () => {
  it.each(LANGS)('$name: 기운 평면(각과 원점 무작위)과 회전축을 돌려 세운 면', (g) => {
    const q = rng(5820 + g.name.length);
    let [n, tilts] = [0, 0];
    for (let t = 0; t < 30; t++) {
      const l = pocket(g, q);
      const o = [q.int(-60, 60), q.int(-60, 60), q.int(-40, 40)];
      let e = g.angles(q);
      while (Math.abs(g.turn(e)[8]!) > 1 - 1e-9) e = g.angles(q);
      const abc = q.of([[0, 90, 0], [90, 0, 0], [0, 180, 0], [-30, 0, 45], [0, 0, 90]]);
      const up = view(g.file, g.wrap(l));
      const plane = view(g.file, g.wrap([g.line(true, [0, 0, 100]), ...g.plane(o, e, true), ...l]));
      const turned = view(g.file, g.wrap([g.line(true, [0, 0, 100]), g.line(true, [], abc), ...l]));
      const want = carve(up, 0).h;
      const said = `${g.name} ${o.join()} ${e.join()}\n${l.join('\n')}`;
      expect([up.faces, why(plane), why(turned)], said).toEqual([undefined, null, null]);
      const [p, r] = [firstFace(rows(plane))!, firstFace(rows(turned))!];
      expect([p.id > 0, r.id > 0, p.cuts, r.cuts], said).toEqual([true, true, ...Array<number>(2).fill(faceRows(up.moves, { move: Int32Array.of(0), face: Int32Array.of(0), list: [{ dir: [0, 0, 1], wcs: -1, top: 0 }] }).rows[0]!.cuts)]);
      expect([cutCount(want) > 50, diff(carve(plane, p.id).h, want), diff(carve(turned, r.id).h, want)], said).toEqual([true, 0, 0]);
      // 소재 상자와 해상도를 정하는 넓이도 그 면의 좌표로 같다
      const auto = (nc: NcPayload, f: FaceRow | null): unknown => {
        const m = { ...nc.moves, flags: f ? faceMoves(nc.moves, nc.faces!, f.id).flags : nc.moves.flags };
        const back = f && faceBack(f.face);
        const box = defaultStock({ cutBounds: cutBox(m, nc.arcs, 0, back), units: 'mm', moves: m, back, ...(f ? { z0: f.face.top } : {}) }, 4)!;
        return [box, Math.round(sweepArea(m, () => 4, box.max[2], back) * 1e6)];
      };
      expect([auto(plane, p), auto(turned, r)], said).toEqual([auto(up, null), auto(up, null)]);
      // 그물을 놓을 자리: 면의 좌표로 적은 점이 손셈한 공작물 자리에 온다 = 경로의 점
      const w = faceMatrix(p.face.frame!);
      const m = plane.moves;
      const R = g.turn(e);
      for (let i = p.move; i < m.count; i++) {
        const s = Array.from(m.points.subarray((i + 1) * 3, (i + 1) * 3 + 3));
        const f = off(R, o, s);
        const placed = [0, 1, 2].map((k) => w[k]! * f[0]! + w[4 + k]! * f[1]! + w[8 + k]! * f[2]! + w[12 + k]!);
        expect(far(placed, s), said).toBeLessThan(1e-6);
        n++;
      }
      expect([far([w[8]!, w[9]!, w[10]!], [R[2]!, R[5]!, R[8]!]) < 1e-6, r.face.frame], said).toEqual([true, undefined]);
      tilts++;
    }
    expect([tilts, n > 300]).toEqual([30, true]);
  });

  it('원호와 고정 사이클도 같다(기운 평면의 호는 잘게 나눈 선이라 가장자리 마디 몇 개만 다르다)', () => {
    const body = ['G0 X10 Y0 Z50', 'Z2', 'G1 Z-4 F300', 'G1 X40 F500', 'G3 X60 Y20 R20', 'G2 X70 Y10 I0 J-10', 'G0 Z50', 'G81 X10 Y20 Z-9 R2 F200', 'X25', 'G80', 'G0 Z50'];
    const f = LANGS[0]!;
    const up = carve(view(f.file, f.wrap(body)), 0).h;
    const tilt = view(f.file, f.wrap(['G0 X0 Y0 Z100', ...f.plane([20, -10, 5], [30, 40, 0], true), ...body]));
    const table = view(f.file, f.wrap(['G0 X0 Y0 Z100', 'G0 B90', ...body]));
    expect(Array.from(table.moves.kind).filter((k) => k === MOVE_ARC).length).toBe(2);
    const n = cutCount(up);
    expect([n > 1000, diff(carve(tilt, 1).h, up) < n * 0.02, diff(carve(table, 1).h, up)]).toEqual([true, true, 0]);
  });
});

/** 상태 모형: 이동 하나의 답 — 면(글, null = 어느 면도 아님)과 화면 자리(모르면 null) */
interface Want {
  face: string | null;
  to: V3 | null;
}
describe('이동마다의 면과 자리는 따로 짠 상태 모형과 같다', () => {
  it.each(LANGS)('$name', (g) => {
    let [cuts, some, none, sure] = [0, 0, 0, 0];
    const kinds = new Set<string>();
    for (let t = 0; t < 120; t++) {
      const q = rng(91 * t + g.name.length);
      const text: string[] = [];
      const want = new Map<number, Want>();
      /** 회전축 각(null = 모름), C를 적은 적이 있는가, 켠 평면, 좌표계 */
      let abc: (number | null)[] = [0, 0, 0];
      let seen = false;
      /** 마지막으로 평면에 맞춘 공구 방향 — 평면을 꺼도 공구는 그대로라, 같은 방향의 평면을 다시 켜면 맞추지 않아도 수직이다 */
      let tool: V3 | null = null;
      let plane: { R: M3; o: V3; ok: boolean } | null = null;
      let wcs = 0;
      /** 공구가 있는 화면 자리와, 지금 면의 좌표에서 아는 축 */
      let pos: V3 = [0, 0, 0];
      let known = [true, true, true];
      let open = false;
      let last = { face: 'up' as string | null, raw: true, wcs: 0 };
      const flat = (R: M3): boolean => R[8]! > 1 - 1e-9;
      const now = (): { face: string | null; raw: boolean } => {
        const still = abc.every((v) => v !== null && v % 360 === 0);
        if (plane) return { raw: flat(plane.R), face: flat(plane.R) ? (plane.ok || still ? 'up' : null) : plane.ok ? `dir ${[2, 5, 8].map((k) => Math.round(plane!.R[k]! * 1e4) + 0).join()} ${wcs}` : null };
        return { raw: true, face: abc.includes(null) ? null : still ? 'up' : `turn ${abc.map((v) => ((v! % 360) + 360) % 360).join()} ${wcs}` };
      };
      /** 평면을 바꾼다: 축이 돌면 두 축만 알던 자리는 모르는 것이다 */
      const swap = (next: typeof plane): void => {
        const [a, b] = [plane?.R ?? I3, next?.R ?? I3];
        if (!known.every((v) => v) && a.some((v, k) => Math.abs(v - b[k]!) > 1e-9)) known = [false, false, false];
        plane = next;
      };
      const move = (rapid: boolean, p: (number | null)[], turn?: V3): void => {
        const spin = !!turn && turn.some((v, k) => v !== abc[k]);
        if (turn) (abc = turn), (seen = true), (tool = null);
        const to = now();
        // 똑바로 선 면은 좌표계를 바꿔도 이어서 깎지만(원점 사이 거리를 0으로 보던 전과 같음), 그 뒤 다른 면으로 갈 때는 새 좌표계에서 적은 축만 안다
        const all = known.every((v) => v);
        if (last.wcs !== wcs) {
          open = last.face === 'up' && to.face === 'up' && (open || all);
          known = [false, false, false];
        } else if (!(last.face === 'up' && to.face === 'up') && !(to.face !== null && last.face === to.face) && !(last.raw && to.raw)) known = [false, false, false];
        if (to.face !== 'up') open = false;
        const [R, o] = plane ? [plane.R, plane.o] : [I3, [0, 0, 0]];
        const was = off(R, o, pos);
        const start = open || known.every((v) => v);
        known = known.map((v, k) => v || p[k] !== null);
        const end = at(R, o, p.map((v, k) => v ?? was[k]!));
        const line = text.length + (g.file === 'a.h' ? 3 : g.name === 'haas' ? 6 : g.name === 'fanuc' ? 5 : 3);
        text.push(g.line(rapid, p, turn));
        if (!rapid) want.set(line, { face: start && !spin ? to.face : null, to: known.every((v) => v) ? end : null });
        pos = end;
        last = { ...to, wcs };
      };
      // 이미 그 자리인 축도 자주 나오게 몇 값은 되풀이한다
      const few = t % 3 === 0;
      const c = (): number => (few ? 25 * q.int(-1, 2) : q.int(-400, 900) / 10);
      move(true, [0, 0, 100]);
      for (let k = 0; k < 22; k++) {
        const r = q.r();
        if (r < 0.34) move(q.r() < 0.3, [q.r() < 0.6 ? c() : null, c(), q.r() < 0.6 ? c() : null]);
        else if (r < 0.46) move(true, [c(), c(), null]), move(true, [null, null, c()]), move(false, [c(), null, null]);
        else if (r < 0.6) {
          if (plane) text.push(...g.planeOff), swap(null);
          const e = g.angles(q);
          const [o, ok] = [[q.int(-60, 60), q.int(-60, 60), q.int(-40, 40)], q.r() < 0.85];
          text.push(...g.plane(o, e, ok));
          swap({ R: g.turn(e), o, ok });
          // 공구를 맞추면 회전축이 어디에 서는지 글로는 모른다(0도 평면이면 A·B는 0). C는 비스듬한 방향일 때만 돌았을 것으로 본다(581차에 정한 것)
          const R = g.turn(e);
          // 0도가 아니던 C는 0도 평면에 맞춘 뒤에도 그대로인지 글로는 모른다
          const back = abc[2] !== null && abc[2]! % 360 === 0 ? abc[2]! : null;
          const skew = Math.abs(R[2]!) > 1e-6 && Math.abs(R[5]!) > 1e-6;
          const n = [R[2]!, R[5]!, R[8]!];
          if (!ok && !flat(R) && tool && far(tool, n) < 1e-6 && back !== null) plane!.ok = true;
          if (ok) tool = n;
          if (ok) abc = flat(R) ? [0, 0, g.home && R[0]! > 1 - 1e-9 ? 0 : back] : [null, null, seen && skew ? null : back];
        } else if (r < 0.7) {
          if (plane) text.push(...g.planeOff);
          swap(null);
        } else if (r < 0.9) {
          if (plane) continue;
          const turn = q.of([[0, 0, 0], [0, 0, 0], [0, 90, 0], [90, 0, 0], [-90, 0, 0], [0, 270, 0], [0, 30, 45], [0, 0, 180], [0, 0, 360]]);
          if (q.r() < 0.25) move(false, [c(), c(), q.r() < 0.5 ? c() : null], turn);
          else {
            text.push(g.line(true, [], turn));
            abc = turn;
            seen = true;
            tool = null;
          }
        } else if (g.wcs && !plane) {
          text.push(g.wcs((wcs = q.int(0, 1))));
          move(true, [c(), q.r() < 0.5 ? c() : null, null]);
        }
      }
      const nc = view(g.file, g.wrap(text));
      const m = nc.moves;
      const said = g.wrap(text);
      const ids = nc.faces ?? { move: Int32Array.of(0), face: Int32Array.of(0), list: [] };
      let k = 0;
      for (let i = 0; i < m.count; i++) {
        while (k + 1 < ids.move.length && ids.move[k + 1]! <= i) k++;
        if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
        const w = want.get(m.line[i]!)!;
        const id = ids.face[k]!;
        const f = ids.list[id];
        const got = id < 0 ? null : !f || f.wcs < 0 ? 'up' : f.turn ? `turn ${f.turn.join()} ${f.wcs}` : `dir ${f.dir.map((v) => Math.round(v * 1e4) + 0).join()} ${f.wcs}`;
        expect([m.line[i], got], said).toEqual([m.line[i], w.face]);
        const s = m.points.subarray((i + 1) * 3, (i + 1) * 3 + 3);
        if (w.to) {
          sure++;
          expect(far(s, w.to), `${m.line[i]} ${w.to.join()} ${Array.from(s).join()}\n${said}`).toBeLessThan(1e-6);
        }
        if (f?.frame) {
          // 면으로 옮겼다가 되돌리면 제자리다
          const b: number[] = [];
          toFacePoint(faceBack(f)!, s[0]!, s[1]!, s[2]!, b);
          expect(far(at([...f.frame.slice(0, 9)], f.frame.slice(9), b), s)).toBeLessThan(1e-6);
        }
        cuts++;
        if (w.face) some++;
        else none++;
        kinds.add(w.face?.split(' ')[0] ?? '없음');
      }
    }
    expect([cuts > 500, some > 150, none > 60, sure > 300, [...kinds].sort()], `${cuts} ${some} ${none} ${sure}`).toEqual([true, true, true, true, ['dir', 'turn', 'up', '없음']]);
  });
});

describe('면의 경계(손으로 정한 답)', () => {
  const [F, , S, H] = LANGS as [Lang, Lang, Lang, Lang];
  /** 면마다 [이름, 절삭 수]와 어느 면에도 넣지 못한 수 */
  const split = (nc: NcPayload): unknown[] => {
    const { rows: l, loose } = faceRows(nc.moves, nc.faces!);
    return [l.map((r) => [r.face.turn?.join() ?? (r.face.wcs < 0 ? 'up' : r.face.dir.map((v) => Math.round(v * 1e3) / 1e3 + 0).join()), r.cuts]), loose];
  };
  const run = (g: Lang, l: string[], o = {}): NcPayload => view(g.file, g.wrap(['G0 X0 Y0 Z50', ...l]), o);

  it('회전축을 감는 동안 고정 사이클에서 회전축만 적은 블록은 다 돈 뒤에 뚫는다: 구멍마다 그 면의 것이고, 도는 동안의 모서리(RND)는 돌기 앞 면의 것이다', () => {
    expect(split(run(F, ['G81 X10 Y0 Z-5 R2 F200', 'B90.', 'X20', 'B180.', 'G80'], { rotary: true }))).toEqual([[['up', 1], ['0,90,0', 2], ['0,180,0', 1]], 0]);
    expect(split(run(S, ['G1 X0 Y0 Z0 F500', 'G1 X30 RND=3', 'G1 Y20 A90', 'G1 X10']))).toEqual([[['up', 3], ['90,0,0', 1]], 1]);
  });

  it('면이 바뀐 뒤 세 축을 다 적을 때까지는 깎지 않는다: 평면을 켜고 처음 가는 급속이 소재를 가로질러도 없는 구멍을 내지 않는다', () => {
    const body = ['G0 X5 Y5', 'G0 Z2', 'G1 Z-4 F300', 'G1 X40', 'G0 Z50'];
    const plane = run(F, ['G0 Z-10', 'G68.2 X0 Y0 Z0 I0 J30 K0', 'G53.1', ...body]);
    expect(split(plane)).toEqual([[['0,-0.5,0.866', 2]], 0]);
    const got = carve(plane, 1);
    expect([got.engine.events.length, diff(got.h, carve(run(F, body), 0).h)]).toEqual([0, 0]);
    // Z를 적지 않으면 출발점을 끝까지 모른다. 증분도 마찬가지로 앞 자리에서 잰 값이 아니다
    expect(split(run(F, ['G68.2 X0 Y0 Z0 I0 J30 K0', 'G53.1', 'G1 X40 F500', 'G1 Y20', 'G1 X0']))).toEqual([[], 3]);
  });

  it('방향이 같은 평면은 원점이 달라도 한 면이고(윗면은 가장 높은 원점), 작업 좌표계가 다르면 나눈다', () => {
    const at = (o: string): string[] => ['G69', `G68.2 ${o} I0 J90 K0`, 'G53.1', 'G0 X5 Y5 Z20', 'G1 Z-4 F300', 'G1 X40', 'G0 Z50'];
    const nc = run(F, [...at('X0 Y0 Z0'), ...at('X50 Y-30 Z0'), 'G69', 'G55', ...at('X0 Y0 Z0')]);
    expect(split(nc)).toEqual([[['0,-1,0', 4], ['0,-1,0', 2]], 0]);
    const [a, b] = rows(nc).map((r) => r.face) as [FaceRow['face'], FaceRow['face']];
    expect([a.wcs, Math.round(a.top * 1e6) / 1e6, b.wcs, b.top]).toEqual([0, 30, 1, 0]);
    // 둘째 원점의 Z0은 첫 원점보다 공구 쪽으로 30 높다
    const m = { ...nc.moves, flags: faceMoves(nc.moves, nc.faces!, 1).flags };
    const back = faceBack(a);
    const box = defaultStock({ cutBounds: cutBox(m, nc.arcs, 0, back), units: 'mm', moves: m, back, z0: a.top }, 4)!;
    expect([Math.round(box.max[2] * 1e6) / 1e6, box.min[2] < -4, box.max[0] > 90]).toEqual([30, true, true]);
  });

  it('벡터로 적은 방향은 멈춰 있는 동안 한 면이고, 끝점 제어의 각은 기계 구조를 골라야 방향을 안다', () => {
    const vec = run(S, ['TRAORI', 'G0 X0 Y0 Z40 A3=0 B3=-0.5 C3=0.8660254037844386', 'G1 X10 Y5 Z-2 F500', 'G1 X20', 'G1 X30 A3=0 B3=0.5 C3=0.8660254037844386', 'G1 X40']);
    expect(split(vec)).toEqual([[['0,-0.5,0.866', 2], ['0,0.5,0.866', 1]], 1]);
    const [r] = rows(vec);
    // 면의 Z는 공구 쪽으로 잰 거리, X는 수평
    const p: number[] = [];
    toFacePoint(faceBack(r!.face)!, 10, 5, -2, p);
    expect(far(p, [10, 5 * 0.8660254037844386 - 2 * 0.5, -5 * 0.5 - 2 * 0.8660254037844386])).toBeLessThan(1e-6);
    const tcp = ['L M128', 'L X+0 Y+0 Z+40 B+30 C+0 R0 FMAX', 'L X+10 Y+5 Z-2 R0 F500', 'L X+20 R0 F500'];
    const hh = (o = {}): NcPayload => view(H.file, H.wrap(['L X+0 Y+0 Z+50 R0 FMAX', ...tcp]), o);
    expect([split(hh()), why(hh())]).toEqual([[[], 2], 'vector']);
    expect(split(hh({ machine: { axes5: 'head-CB' } }))).toEqual([[['0.5,0,0.866', 2]], 0]);
  });

  it('평면도 끝점 제어도 없이 돌린 축: 고른 구조에서 머리가 돌면 적힌 Z가 공구 방향이 아니라 면이 아니다', () => {
    const l = ['G0 B90', 'G0 X0 Y0 Z40', 'G1 Z-2 F500', 'G1 X20'];
    const of = (axes5?: string): unknown => split(run(F, l, axes5 ? { machine: { axes5 } } : {}));
    expect([of(), of('table-BC'), of('head-CB'), of('mixed-BC')]).toEqual([[[['0,90,0', 2]], 0], [[['0,90,0', 2]], 0], [[], 2], [[], 2]]);
  });

  it('회전축 감기를 켜면 감긴 자리에 그리지만, 면의 좌표로는 적힌 그대로다', () => {
    const q = rng(77);
    for (const abc of ['A90', 'A-30', 'B90', 'A180 C45']) {
      const l = pocket(F, q);
      const nc = run(F, [`G0 ${abc}`, ...l], { rotary: true });
      const f = firstFace(rows(nc))!;
      expect([f.face.turn !== undefined, f.face.frame?.length, diff(carve(nc, f.id).h, carve(run(F, l), 0).h)], abc).toEqual([true, 12, 0]);
      // 그린 경로는 돌아가 있다
      expect(far(nc.moves.points.subarray(-3), run(F, l).moves.points.subarray(-3))).toBeGreaterThan(1);
    }
  });

  it('급속이 지난 자리와 자루가 닿은 자리도 고른 면의 것이다: 똑바로 선 면에 적은 것과 깊이·자리(면의 좌표)가 같고, 앞에서 다른 면을 깎았으면 확실하지 않다', () => {
    const q = rng(58);
    let [events, hits] = [0, 0];
    for (let t = 0; t < 12; t++) {
      const l = [...pocket(F, q), 'G0 X20 Y0', 'G0 Z-3', 'G0 X60', 'G0 Z50'];
      const e = [q.int(-90, 90), q.of([20, 45, 90]), q.int(-90, 90)];
      const [a, b] = [carve(run(F, l), 0, SPEC, true), carve(run(F, [...F.plane([5, -8, 3], e, true), ...l]), 1, SPEC, true)];
      const near = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;
      const flat = (r: typeof a): unknown => [r.engine.events.map((x) => near(x.depth)), r.engine.hits.map((x) => [x.part, near(x.depth), near(x.x), near(x.y), near(x.z)])];
      expect(flat(b)).toEqual(flat(a));
      events += a.engine.events.length;
      hits += a.engine.hits.length;
    }
    expect([events > 12, hits > 12]).toEqual([true, true]);
    const two = run(F, ['G0 X10 Y0', 'G1 Z-3 F300', 'G0 Z50', ...F.plane([0, 0, 0], [0, 30, 0], true), 'G0 X10 Y0 Z50', 'G1 Z-3']);
    const m = faceMoves(two.moves, two.faces!, 1);
    expect([m.skip, two.moves.line[rows(two)[1]!.move]]).toEqual([{ count: 1, move: rows(two)[0]!.move, line: 7 }, 12]);
  });
});
