/**
 * 577차: 판재 가공 파일 둘(MPR·PGI·KDT XML)을 가공 하나하나로 짝지어 견준다(DOM 없음 — 화면은 src/app/compare-panel.ts).
 *
 * 가공은 구멍마다 하나로 펼치고, 자리는 들어가는 면 안 좌표(윗·아랫면 X·Y, 왼·오른쪽면 Y·Z, 앞·뒷면 X·Z)와 그 면에서 안쪽으로 들어간 거리로 본다 —
 * 판 길이가 바뀌어도 오른쪽면 구멍은 그대로다. 값은 모두 셈한 값(mm)이라 구멍 줄 하나와 낱개, 변수와 셈한 값, 적힌 차례는 차이가 아니다.
 *
 * 짝짓기(모두 해시라 가공 수에 비례한다):
 *  1. 같은 자리에서 모두 같은 것 → 치수가 같은 것 → 지름·폭이 같은 것 → 자리만 같은 것
 *  2. 남은 것 가운데 같은 종류·면·치수가 옮겨진 것(pairMoved): 판이 커진 만큼(전부·절반) → 절반 넘게 함께 옮겨진 만큼 → 50 mm 안(여럿이 함께 간 옮김부터,
 *     그다음 가까운 것부터) → 그 치수의 가공이 두 파일에 하나씩뿐이면 거리와 상관없이. 그 밖은 빠짐과 더해짐이다
 *  3. 홈·포켓·윤곽·띠는 가운데나 끝점·모서리가 같으면 치수가 바뀐 것, 아니면 같은 면의 50 mm 안 가장 가까운 것
 */
import { ExprError, evalMprExpr } from './expr';
import { Points } from './compare';
import type { NcWarningItem, PathPoint } from './model';
import type { MprOperation, MprPart, PanelFace } from './mpr';

/** 같은 자리·같은 치수로 보는 거리(mm): 셋째 자리로 반올림한 값의 셈(가운데·끝점·줄 간격)까지. 인치 파일은 넷째 자리 → 셋째 자리 반올림(0.0005 in)까지 */
export const TOL_MM = 0.0051;
export const TOL_INCH = 0.013;
/** 각도(도) */
const ANGLE_TOL = 0.0051;
/** 옮긴 것으로 보는 거리(mm) — 32 mm 줄 한 칸은 옮김, 두 칸은 빠짐과 더해짐 */
const MOVE_NEAR = 50;
/** 한 자리에서 살피는 이웃·견줄 모양 수의 끝(제곱으로 늘지 않게) */
const LOOK = 32;
const SHAPES = 64;
const CHUNK = 1 << 11;
const TAU = Math.PI * 2;
const STEP = Math.PI / 36;

/** 면 안 경로의 점: a, b, 면에서 깊이, 앞 점에서 온 호(중심·중심각) */
export interface FacePoint {
  a: number;
  b: number;
  n: number;
  arc?: { ca: number; cb: number; sweep: number };
}

export type SizeName = 'diameter' | 'length' | 'width' | 'radius' | 'angle' | 'thickness' | 'depth';

/** 견줄 가공 하나(구멍은 하나씩). 길이는 mm */
export interface PanelFeature {
  /** part.operations 번호 */
  op: number;
  line: number;
  kind: MprOperation['kind'];
  face: PanelFace;
  on: boolean;
  tool: string;
  /** 윤곽의 보정 쪽 */
  comp?: 'left' | 'right' | 'none';
  size: Partial<Record<SizeName, number>>;
  /** 판을 뚫는지와 뚫고 나간 길이 */
  through: boolean;
  over: number;
  /** 옮김을 재는 점(구멍·원은 중심, 경로는 둘레 상자의 작은 모서리) */
  at: [number, number, number];
  /** 구멍 줄의 간격 반올림이 쌓일 수 있는 거리 */
  slack: number;
  /** 원(반지름) 또는 경로. 구멍은 없음 */
  ring?: number;
  path?: FacePoint[];
  closed?: boolean;
  /** 경로 둘레 상자의 큰 모서리 */
  max?: [number, number];
}

export interface PanelChange {
  /** 치수·공구 등의 이름, 또는 파일 값 이름(file) */
  name: SizeName | 'tool' | 'comp' | 'on' | 'dir' | 'start' | 'shape' | 'file';
  /** file일 때 값 이름 */
  key?: string;
  from?: number | string | boolean;
  to?: number | string | boolean;
  /** 깊이: 판을 뚫음 */
  fromThrough?: boolean;
  toThrough?: boolean;
}

export const GONE = 0;
export const ADDED = 1;
export const CHANGED = 2;

/** 같은 차이를 모은 한 곳 */
export interface PanelPlace {
  type: typeof GONE | typeof ADDED | typeof CHANGED;
  kind: MprOperation['kind'];
  face: PanelFace;
  /** 연 문서·견준 파일의 가공(PanelCompare.a·b 번호). 바뀐 것은 짝끼리 같은 차례 */
  a: number[];
  b: number[];
  /** 옮겨진 만큼(면 안 두 축, 안쪽으로) */
  move?: [number, number, number];
  changes: PanelChange[];
}

/** 판 자체 값: name은 앱이 아는 이름, key는 파일 값 이름 */
interface PanelRow {
  name: 'length' | 'width' | 'thickness' | 'outline' | 'banding' | 'material' | 'file';
  key?: string;
  from: number | string | undefined;
  to: number | string | undefined;
}

export interface PanelCompare {
  a: PanelFeature[];
  b: PanelFeature[];
  places: PanelPlace[];
  /** 가공 수: 같음·빠짐·더해짐·바뀜(옮김 포함)·옮김 */
  same: number;
  removed: number;
  added: number;
  changed: number;
  moved: number;
  /** 짝지은 켜진 가공 가운데 차례가 밀린 연 문서의 가공(operations 번호) */
  order: number[];
  rows: PanelRow[];
  /** 견주지 못한 부분: 한쪽에만 있는 알림·모르는 가공의 줄, 줄 없는 알림 글, 한쪽에만 적은 파일 값 이름 */
  lines: [number[], number[]];
  notes: [string[], string[]];
  keys: [string[], string[]];
}

// ───────────────────────── 면 안 좌표 ─────────────────────────

export interface Dims {
  L: number;
  W: number;
  T: number;
}

/** 장면 점(mm) → 면 안 [a, b, 면에서 안쪽으로] */
function toFace(f: PanelFace, x: number, y: number, z: number, d: Dims): [number, number, number] {
  switch (f) {
    case 'top':
      return [x, y, d.T - z];
    case 'bottom':
      return [x, y, z];
    case 'left':
      return [y, z, x];
    case 'right':
      return [y, z, d.L - x];
    case 'front':
      return [x, z, y];
    default:
      return [x, z, d.W - y];
  }
}

function fromFace(f: PanelFace, a: number, b: number, n: number, d: Dims): [number, number, number] {
  switch (f) {
    case 'top':
      return [a, b, d.T - n];
    case 'bottom':
      return [a, b, n];
    case 'left':
      return [n, a, b];
    case 'right':
      return [d.L - n, a, b];
    case 'front':
      return [a, n, b];
    default:
      return [a, d.W - n, b];
  }
}

const faceOf = (d: readonly number[]): PanelFace => (Math.abs(d[2]!) > 0.5 ? (d[2]! < 0 ? 'top' : 'bottom') : Math.abs(d[0]!) > 0.5 ? (d[0]! > 0 ? 'left' : 'right') : d[1]! > 0 ? 'front' : 'back');
const reachOf = (f: PanelFace, d: Dims): number => (f === 'top' || f === 'bottom' ? d.T : f === 'left' || f === 'right' ? d.L : d.W);
const scaleOf = (p: MprPart): number => (p.units === 'inch' ? 25.4 : 1);
export const dimsOf = (p: MprPart): Dims => {
  const k = scaleOf(p);
  return { L: (p.workpiece?.length ?? 0) * k, W: (p.workpiece?.width ?? 0) * k, T: (p.workpiece?.thickness ?? 0) * k };
};

/** 거의 반원인 호는 반원으로: R로 적은 반원의 중심은 끝점 반올림(0.0005 mm)에 √로 흔들린다(R50이면 0.2 mm) */
function halfTurn(p: FacePoint, a: number, b: number): FacePoint['arc'] {
  const k = p.arc!;
  const [ma, mb] = [(a + p.a) / 2, (b + p.b) / 2];
  const c = Math.hypot(p.a - a, p.b - b) / 2;
  const h = Math.hypot(k.ca - ma, k.cb - mb);
  return c > 1e-6 && Math.abs(k.sweep) < TAU - 1e-6 && h * h <= 2 * Math.max(c, h) * 0.0015 ? { ca: ma, cb: mb, sweep: Math.sign(k.sweep) * Math.PI } : k;
}

/** 경로의 둘레 상자(호의 바깥 끝까지) */
function boxOf(path: readonly FacePoint[]): [number, number, number, number] {
  const q: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const put = (a: number, b: number): void => {
    q[0] = Math.min(q[0], a);
    q[1] = Math.min(q[1], b);
    q[2] = Math.max(q[2], a);
    q[3] = Math.max(q[3], b);
  };
  path.forEach((p, i) => {
    put(p.a, p.b);
    const s = path[i - 1];
    if (!p.arc || !s) return;
    const { ca, cb, sweep } = p.arc;
    const r = Math.hypot(s.a - ca, s.b - cb);
    const t0 = Math.atan2(s.b - cb, s.a - ca);
    for (let k = 0; k < 4; k++) {
      const t = (k * Math.PI) / 2;
      const turn = sweep > 0 ? (((t - t0) % TAU) + TAU) % TAU : (((t0 - t) % TAU) + TAU) % TAU;
      if (turn <= Math.abs(sweep)) put(ca + r * Math.cos(t), cb + r * Math.sin(t));
    }
  });
  return q;
}

/** 한 원으로만 된 닫힌 경로면 [중심 a, b, 반지름, 도는 쪽] */
function ringOf(path: readonly FacePoint[], tol: number): [number, number, number, number] | null {
  const k = path[1]?.arc;
  const s = path[0]!;
  const e = path[path.length - 1]!;
  if (!k || Math.hypot(e.a - s.a, e.b - s.b) > tol) return null;
  let sum = 0;
  for (let i = 1; i < path.length; i++) {
    const c = path[i]!.arc;
    if (!c || Math.hypot(c.ca - k.ca, c.cb - k.cb) > tol * 2) return null;
    sum += c.sweep;
  }
  return Math.abs(Math.abs(sum) - TAU) < 1e-2 ? [k.ca, k.cb, Math.hypot(s.a - k.ca, s.b - k.cb), Math.sign(sum)] : null;
}

/** 기둥 둘레(나눈 다각형)를 호를 살린 경로로 */
function prismPath(o: { outline: number[]; arcs?: { elements: number[] } }, face: PanelFace, k: number, d: Dims): FacePoint[] {
  const pt = (i: number): [number, number, number] => toFace(face, o.outline[i * 3]! * k, o.outline[i * 3 + 1]! * k, o.outline[i * 3 + 2]! * k, d);
  const n = o.outline.length / 3;
  const el = o.arcs?.elements ?? [];
  const out: FacePoint[] = [];
  let e = 0;
  const first = pt(0);
  out.push({ a: first[0], b: first[1], n: 0 });
  const at = (m: number): [number, number, number] => toFace(face, el[m]! * k, el[m + 1]! * k, el[m + 2]! * k, d);
  const meet = (p: readonly number[], q: readonly number[]): boolean => Math.abs(p[0]! - q[0]!) < 1e-6 && Math.abs(p[1]! - q[1]!) < 1e-6;
  for (let i = 0; i < n; ) {
    const p = pt(i);
    if (e < el.length) {
      const s = at(e);
      if (meet(s, p)) {
        const q = at(e + 3);
        const sweep = el[e + 8]!;
        // 앞·뒷면 호의 평면은 ZX라 두 축이 뒤바뀌어 도는 쪽도 반대다
        const flip = face === 'front' || face === 'back';
        const [c0, c1] = [el[e + 6]! * k, el[e + 7]! * k];
        out.push({ a: q[0], b: q[1], n: 0, arc: flip ? { ca: c1, cb: c0, sweep: -sweep } : { ca: c0, cb: c1, sweep } });
        // 나눈 점은 건너뛰어 호의 끝점으로(끝이 첫 점이면 한 바퀴가 끝난다)
        do i++;
        while (i < n && !meet(pt(i), q));
        e += 9;
        continue;
      }
    }
    const q = pt((i + 1) % n);
    out.push({ a: q[0], b: q[1], n: 0 });
    i++;
  }
  return out;
}

const facePath = (path: readonly PathPoint[], face: PanelFace, k: number, d: Dims): FacePoint[] =>
  path.map((p) => {
    const [a, b, n] = toFace(face, p.x * k, p.y * k, p.z * k, d);
    // 호는 XY 평면에만 있다(옆면 경로는 나눈 꺾은선)
    return { a, b, n, ...(p.arc ? { arc: { ca: p.arc.cx * k, cb: p.arc.cy * k, sweep: p.arc.sweep } } : {}) };
  });

/** 파일의 가공 → 견줄 가공 목록(주석은 뺀다). bad = 모양을 알 수 없는 가공(operations 번호) */
export function* panelFeatures(part: MprPart): Generator<void, { list: PanelFeature[]; bad: number[] }> {
  const k = scaleOf(part);
  const d = dimsOf(part);
  const tol = part.units === 'inch' ? TOL_INCH : TOL_MM;
  const list: PanelFeature[] = [];
  const bad: number[] = [];
  const read = valueReader(part);
  let n = 0;
  for (let i = 0; i < part.operations.length; i++) {
    const op = part.operations[i]!;
    if (!(++n % CHUNK)) yield;
    if (op.kind === 'comment') continue;
    const tool = op.tool !== undefined ? `T${op.tool}` : (op.params.toolName ?? op.params.ToolName ?? '').trim();
    const base = { op: i, line: op.line, kind: op.kind, on: op.enabled, tool, slack: 0 };
    const deep = (face: PanelFace, depth: number, inset = 0): Pick<PanelFeature, 'through' | 'over'> => {
      const over = depth - (reachOf(face, d) - inset);
      return { through: reachOf(face, d) > 0 && over >= -tol, over };
    };
    /** 경로·원 가공을 넣는다 */
    const shape = (face: PanelFace, path: FacePoint[], closed: boolean, size: PanelFeature['size'], comp?: PanelFeature['comp']): void => {
      if (path.length < 2) path.push({ ...path[0]! });
      for (let q = 1; q < path.length; q++) {
        const p = path[q]!;
        if (p.arc && Math.abs(p.arc.sweep) < 1e-9) delete p.arc;
        if (p.arc) p.arc = halfTurn(p, path[q - 1]!.a, path[q - 1]!.b);
      }
      const e = path[path.length - 1]!;
      closed ||= (path.length > 2 || !!e.arc) && Math.hypot(e.a - path[0]!.a, e.b - path[0]!.b) <= tol;
      const depth = size.depth ?? 0;
      const ring = closed ? ringOf(path, tol) : null;
      const q = boxOf(path);
      list.push({
        ...base,
        face,
        size: ring && op.kind === 'pocket' ? { diameter: ring[2] * 2, depth } : size,
        ...deep(face, depth),
        at: ring ? [ring[0], ring[1], 0] : [q[0], q[1], 0],
        path,
        closed,
        max: [q[2], q[3]],
        ...(ring ? { ring: ring[2] } : {}),
        ...(comp ? { comp } : {}),
      });
    };
    switch (op.kind) {
      case 'drillV':
      case 'drillH': {
        const h0 = op.holes[0];
        for (let q = 0; q < op.holes.length; q++) {
          if (!(++n % CHUNK)) yield;
          const h = op.holes[q]!;
          const face = faceOf(h.dir);
          const at = toFace(face, h.start[0] * k, h.start[1] * k, h.start[2] * k, d);
          const far = Math.hypot(h.start[0] - h0!.start[0], h.start[1] - h0!.start[1], h.start[2] - h0!.start[2]) * k;
          const depth = op.depth * k;
          // 줄의 q번째 구멍은 간격 반올림이 q번, 각도 반올림(0.0005도)이 거리만큼 쌓인다
          list.push({ ...base, face, size: { diameter: op.diameter * k, depth }, ...deep(face, depth, at[2]), at, slack: q * 0.0005 * k + far * 1e-5 });
        }
        if (!op.holes.length) bad.push(i);
        break;
      }
      case 'contour': {
        if (!op.path?.length) {
          bad.push(i);
          break;
        }
        const face = op.face ?? 'top';
        const path = facePath(op.path, face, k, d);
        let deepest = -Infinity;
        for (const p of path) deepest = Math.max(deepest, p.n);
        for (const p of path) p.n -= deepest;
        shape(face, path, false, { ...(op.diameter ? { diameter: op.diameter * k } : {}), depth: deepest }, op.comp);
        break;
      }
      case 'edge': {
        if (!op.path?.length) {
          bad.push(i);
          break;
        }
        shape('top', facePath(op.path, 'top', k, d).map((p) => ({ ...p, n: 0 })), false, { ...(op.thickness ? { thickness: op.thickness * k } : {}) });
        break;
      }
      case 'groove':
      case 'pocket': {
        const depth = op.depth * k;
        if (op.kind === 'groove') {
          if (!op.box) {
            bad.push(i);
            break;
          }
          const { origin: o, u, v, w } = op.box;
          const face = op.face ?? 'top';
          const p = [0, 1].map((e) => toFace(face, (o[0]! + v[0]! / 2 + u[0]! * e) * k, (o[1]! + v[1]! / 2 + u[1]! * e) * k, (o[2]! + v[2]! / 2 + u[2]! * e + (op.face ? 0 : w[2]!)) * k, d));
          const line = p.map(([a, b]) => ({ a, b, n: 0 }));
          shape(face, line, false, { length: Math.hypot(...u) * k, width: (op.width ?? 0) * k, depth });
          break;
        }
        const face = op.prism ? faceOf(op.prism.dir) : (op.face ?? 'top');
        const angle = Number(read(op.params.WI ?? op.params.angle ?? op.params.Angle, true));
        const size: PanelFeature['size'] = { ...(op.length ? { length: op.length * k, width: op.width! * k } : {}), depth };
        const free = op.contour === undefined ? undefined : part.contours.find((c) => c.id === op.contour);
        let path: FacePoint[];
        if (free) path = facePath(free.elements, face, k, d).map((p) => ({ ...p, n: 0 }));
        else if (op.prism) path = prismPath(op.prism, face, k, d);
        else if (op.box) {
          const { origin: o, u, v } = op.box;
          path = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]].map(([p, q]) => ({ a: (o[0]! + u[0]! * p! + v[0]! * q!) * k, b: (o[1]! + u[1]! * p! + v[1]! * q!) * k, n: 0 }));
        } else {
          bad.push(i);
          break;
        }
        const e = path[path.length - 1]!;
        // 닫히지 않은 윤곽은 끝을 잇는다(그림과 같게)
        if (Math.hypot(e.a - path[0]!.a, e.b - path[0]!.b) > 1e-6) path.push({ ...path[0]! });
        if (op.length) {
          // L × W @90 = W × L @0
          let t = Number.isFinite(angle) ? ((angle % 180) + 180) % 180 : 0;
          if (t > 180 - ANGLE_TOL) t -= 180;
          if (t > 90 - ANGLE_TOL) {
            t -= 90;
            [size.length, size.width] = [size.width!, size.length!];
          }
          size.angle = t;
          const arc = path.find((p) => p.arc)?.arc;
          const s = arc ? path[path.findIndex((p) => p.arc) - 1]! : null;
          size.radius = arc ? Math.hypot(s!.a - arc.ca, s!.b - arc.cb) : 0;
        }
        shape(face, path, true, size);
        break;
      }
      default: {
        const face = op.face ?? 'top';
        const at = op.at ? toFace(face, op.at[0] * k, op.at[1] * k, op.at[2] * k, d) : ([0, 0, 0] as [number, number, number]);
        list.push({ ...base, face, size: {}, through: false, over: 0, at });
      }
    }
  }
  return { list, bad };
}

// ───────────────────────── 모양 ─────────────────────────

const lineDist = (a: number, b: number, n: number, p: FacePoint, q: FacePoint): number => {
  if (q.arc) {
    const { ca, cb, sweep } = q.arc;
    const r = Math.hypot(p.a - ca, p.b - cb);
    const t0 = Math.atan2(p.b - cb, p.a - ca);
    let t = Math.atan2(b - cb, a - ca) - t0;
    if (sweep > 0) while (t < -1e-9) t += TAU;
    else while (t > 1e-9) t -= TAU;
    const f = t / sweep;
    if (f <= 1) return Math.hypot(Math.hypot(a - ca, b - cb) - r, p.n + (q.n - p.n) * f - n);
    return Math.min(Math.hypot(a - p.a, b - p.b, n - p.n), Math.hypot(a - q.a, b - q.b, n - q.n));
  }
  const [da, db, dn] = [q.a - p.a, q.b - p.b, q.n - p.n];
  const c = da * da + db * db + dn * dn;
  const f = c > 0 ? Math.max(0, Math.min(1, ((a - p.a) * da + (b - p.b) * db + (n - p.n) * dn) / c)) : 0;
  return Math.hypot(p.a + da * f - a, p.b + db * f - b, p.n + dn * f - n);
};

/** 경로 p의 점(호는 4등분 점까지)이 차례대로 경로 q 위에 있는가(da·db = q를 옮겨 볼 만큼). 두 쪽 모두 앞으로만 가 O(점 수) */
function rides(p: readonly FacePoint[], q: readonly FacePoint[], tol: number, da: number, db: number): boolean {
  let j = 1;
  const on = (a: number, b: number, n: number): boolean => {
    for (let k = j; k < q.length; k++)
      if (lineDist(a + da, b + db, n, q[k - 1]!, q[k]!) <= tol) {
        j = k;
        return true;
      }
    return false;
  };
  for (let i = 0; i < p.length; i++) {
    const e = p[i]!;
    const s = p[i - 1];
    if (e.arc && s) {
      const { ca, cb, sweep } = e.arc;
      const r = Math.hypot(s.a - ca, s.b - cb);
      const t0 = Math.atan2(s.b - cb, s.a - ca);
      for (let f = 0.25; f < 1; f += 0.25) if (!on(ca + r * Math.cos(t0 + sweep * f), cb + r * Math.sin(t0 + sweep * f), s.n + (e.n - s.n) * f)) return false;
    }
    if (!on(e.a, e.b, e.n)) return false;
  }
  return true;
}

function reversed(p: readonly FacePoint[]): FacePoint[] {
  const out = p.map((_, i): FacePoint => {
    const e = p[p.length - 1 - i]!;
    const arc = p[p.length - i]?.arc;
    return { a: e.a, b: e.b, n: e.n, ...(arc ? { arc: { ...arc, sweep: -arc.sweep } } : {}) };
  });
  return out;
}

/** 닫힌 경로를 (a, b)를 지나는 자리에서 시작하게 돌린 것들(스스로 만나는 경로면 여럿 — 셋까지) */
function turnedTo(p: readonly FacePoint[], a: number, b: number, n: number, tol: number): FacePoint[][] {
  const out: FacePoint[][] = [];
  for (let i = 1; i < p.length && out.length < 3; i++) {
    const [s, e] = [p[i - 1]!, p[i]!];
    if (lineDist(a, b, n, s, e) > tol) continue;
    const mid: FacePoint = { a, b, n };
    let head: FacePoint = { a: e.a, b: e.b, n: e.n };
    let tail: FacePoint = { ...mid };
    if (e.arc) {
      const { ca, cb, sweep } = e.arc;
      let t = Math.atan2(b - cb, a - ca) - Math.atan2(s.b - cb, s.a - ca);
      if (sweep > 0) while (t < -1e-9) t += TAU;
      else while (t > 1e-9) t -= TAU;
      if (Math.abs(t) > Math.abs(sweep)) t = Math.hypot(a - s.a, b - s.b) < Math.hypot(a - e.a, b - e.b) ? 0 : sweep;
      head = { ...head, arc: { ca, cb, sweep: sweep - t } };
      tail = { ...tail, arc: { ca, cb, sweep: t } };
      // 길이가 없는 호는 곧은 점으로
      if (Math.abs(sweep - t) < 1e-9) delete head.arc;
      if (Math.abs(t) < 1e-9) delete tail.arc;
    }
    out.push([mid, head, ...p.slice(i + 1), ...p.slice(1, i), tail]);
    // 꼭짓점이면 다음 변도 같은 자리다
    if (Math.hypot(a - e.a, b - e.b) <= tol) i++;
  }
  return out;
}

/** 두 경로가 같은 모양인가: 0 다름, 1 같은 쪽으로, −1 거꾸로. q는 (da, db)만큼 옮겨 본다 */
function samePath(p: readonly FacePoint[], q: readonly FacePoint[], closed: boolean, tol: number, da = 0, db = 0): 0 | 1 | -1 {
  const both = (x: readonly FacePoint[]): boolean => rides(p, x, tol, da, db) && rides(x, p, tol, -da, -db);
  const s = p[0]!;
  for (const way of [1, -1] as const) {
    const x = way > 0 ? q : reversed(q);
    if (!closed) {
      const [h, e] = [x[0]!, p[p.length - 1]!];
      const t = x[x.length - 1]!;
      if (Math.hypot(s.a + da - h.a, s.b + db - h.b) <= tol * 1.5 && Math.hypot(e.a + da - t.a, e.b + db - t.b) <= tol * 1.5 && both(x)) return way;
    } else for (const y of turnedTo(x, s.a + da, s.b + db, s.n, tol * 1.5)) if (both(y)) return way;
  }
  return 0;
}

/** 모양 → 번호(같은 모양이면 같은 번호)와 대표에 견준 방향. rel이면 옮긴 것도 같은 모양 */
export class Shapes {
  /** 구멍·원의 자리와 반지름 */
  private readonly fine: Points;
  /** 경로 둘레 상자(모양은 samePath가 다시 본다) */
  private readonly pts: Points;
  private readonly table = new Map<string, [number, PanelFeature][]>();
  private n = 0;
  constructor(
    private readonly tol: number,
    private readonly rel: boolean,
  ) {
    this.fine = new Points(tol);
    this.pts = new Points(tol * 2);
  }
  of(f: PanelFeature): [string, number] {
    if (f.ring !== undefined) return [`o${this.rel ? '' : this.fine.id(f.at[0], f.at[1], 0)}:${this.fine.id(f.ring, 0, 1e6)}`, 1];
    const p = f.path;
    if (!p) return [this.rel ? 'p' : `p${this.fine.id(...f.at)}`, 1];
    const [oa, ob] = this.rel ? f.at : [0, 0];
    const box = `${this.pts.id(f.at[0] - oa, f.at[1] - ob, 0)},${this.pts.id(f.max![0] - oa, f.max![1] - ob, 0)}`;
    const key = `${f.closed ? 'c' : 'l'}${box}`;
    let list = this.table.get(key);
    if (!list) this.table.set(key, (list = []));
    for (let i = 0; i < list.length && i < SHAPES; i++) {
      const [id, g] = list[i]!;
      const way = samePath(p, g.path!, !!f.closed, this.tol, this.rel ? g.at[0] - f.at[0] : 0, this.rel ? g.at[1] - f.at[1] : 0);
      if (way) return [`k${id}`, way];
    }
    list.push([this.n, f]);
    return [`k${this.n++}`, 1];
  }
}

// ───────────────────────── 견주기 ─────────────────────────

/** 가공마다의 열쇠 */
interface Keyed {
  kind: string;
  where: string;
  rel: string;
  /** 지름·폭·공구 지름·띠 두께 */
  major: string;
  depth: string;
  attr: string;
  way: number;
}

export const majorOf = (f: PanelFeature): number => (f.kind === 'groove' ? f.size.width : f.kind === 'edge' ? f.size.thickness : f.kind === 'pocket' ? undefined : f.size.diameter) ?? 0;

/** 그 밖의 값에서 뺄 이름: 이미 자리·치수로 견준 값, 이름·주석·차례 */
const KNOWN: Record<MprPart['format'], Set<string>> = {
  mpr: new Set('?? EN KM MNM KAT ORI XA YA XE YE ZA TI DU AN AB WI MI LA BR RD NB RK TNO EA EE DK SM'.split(' ')),
  pgi: new Set('x y z xi yi zi no diameter depth direction enable order id name description remark label startx starty startz endx endy endz width length issaw cornerradius angle centerx centery centerz radius close empty tooloffset toolname'.split(' ')),
  xml: new Set('typeno typename x1 y1 z1 x y z beginx beginy beginz endx endy endz centerx centery centerz diameter depth width length radius angle quadrant usesaw enable empty close relative correction toolname name id order remark'.split(' ')),
};

/** 판 머리 값에서 뺄 이름: 판 치수, 읽기에 쓴 단위, 판 번호가 아닌 파일 쓴 때·쓴 프로그램 */
const HEADER_SKIP = /^(_.*|ww|inch|length|width|thickness|panel(length|width|thickness)|.*(date|time|version|guid|uuid).*)$/i;

/** 파일 값 글을 견줄 글로: 수이거나 변수를 쓰는 식(calc면 아무 식)이면 셈한 값(소수 셋째 자리), 아니면 글 그대로(날짜 「2024-01-02」를 빼기로 셈하지 않게) */
function valueReader(part: MprPart): (raw: string | undefined, calc?: boolean) => string {
  const env = new Map<string, number>();
  const put = (n: string, v: number | undefined): void => void (v !== undefined && env.set(n.toUpperCase(), v));
  const w = part.workpiece;
  for (const [n, v] of part.format === 'mpr' ? ([['_BSX', w?.length], ['_BSY', w?.width], ['_BSZ', w?.thickness]] as const) : ([['L', w?.length], ['W', w?.width], ['T', w?.thickness]] as const)) put(n, v);
  for (const v of part.variables) put(v.name, v.value);
  const get = { get: (n: string) => env.get(n.toUpperCase()) };
  return (raw, calc) => {
    const t = (raw ?? '').trim();
    if (!t || /^standard$/i.test(t)) return '';
    if (calc || /^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) || (t.match(/[A-Za-z_]\w*/g) ?? []).some((w) => env.has(w.toUpperCase()))) {
      try {
        const v = evalMprExpr(t, get);
        if (Number.isFinite(v)) return String(Math.round(v * 1000) / 1000 + 0);
      } catch (e) {
        if (!(e instanceof ExprError)) throw e;
      }
    }
    return t;
  };
}

/** 가공(operations 번호)마다 자리·치수에 들지 않는 파일 값(속도·들머리 등 — 식은 셈한 값) */
export function fileValues(part: MprPart): (op: number) => ReadonlyMap<string, string> {
  const read = valueReader(part);
  const known = KNOWN[part.format];
  const got = new Map<number, ReadonlyMap<string, string>>();
  return (op) => {
    let m = got.get(op);
    if (!m) {
      const o = part.operations[op]!;
      got.set(op, (m = new Map(Object.entries(o.params).flatMap(([k, v]): [string, string][] => (k.startsWith('.') || known.has(part.format === 'mpr' ? k : k.toLowerCase()) || (k === 'BM' && o.kind === 'drillH') ? [] : [[k, read(v)]])))));
    }
    return m;
  };
}

/** 가장 긴 줄지 않는 차례에 들지 않은 자리들 */
function outOfOrder(seq: readonly number[]): number[] {
  const tails: number[] = [];
  const prev = new Int32Array(seq.length).fill(-1);
  seq.forEach((v, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (seq[tails[m]!]! <= v) lo = m + 1;
      else hi = m;
    }
    if (lo) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  });
  const keep = new Uint8Array(seq.length);
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = prev[i]!) keep[i] = 1;
  return seq.flatMap((_, i) => (keep[i] ? [] : [i]));
}

/** MPR ↔ PGI·XML은 견주지 않는다: 같은 판도 뒤집어 적는 짝이 있어(README 「MPR·PGI 한 짝」) 면이 서로 바뀐 것인지 다른 판인지 파일로는 모른다 */
export const samePanelFamily = (a: MprPart['format'], b: MprPart['format']): boolean => (a === 'mpr') === (b === 'mpr');

/** 두 판재 파일을 견준다(조금씩 쉰다) */
export function* comparePanels(pa: MprPart, pb: MprPart): Generator<void, PanelCompare> {
  const parts = [pa, pb] as const;
  const tol = pa.units === 'inch' || pb.units === 'inch' ? TOL_INCH : TOL_MM;
  const [fa, fb] = [yield* panelFeatures(pa), yield* panelFeatures(pb)];
  const list = [fa.list, fb.list] as const;
  const dims = [dimsOf(pa), dimsOf(pb)] as const;
  const near = (x: number, y: number): boolean => Math.abs(x - y) <= tol;
  const read = [valueReader(pa), valueReader(pb)] as const;
  /** 모르는 가공의 이름과 값(적힌 차례·식은 셈해서) */
  const params = (side: 0 | 1, op: number): string => {
    const o = parts[side].operations[op]!;
    return JSON.stringify([o.macroId, o.macro.toLowerCase(), ...Object.entries(o.params).map(([k, v]) => [k, read[side](v)]).sort(([x], [y]) => (x! < y! ? -1 : 1))]);
  };
  const places = new Shapes(tol, false);
  const rels = new Shapes(tol, true);
  const values = new Points(tol);
  const V = (v: number): number => values.id(v, 0, 0);
  let n = 0;

  // 열쇠
  const keys: [Keyed[], Keyed[]] = [[], []];
  for (const side of [0, 1] as const)
    for (const f of list[side]) {
      if (!(++n % CHUNK)) yield;
      const [where, way] = places.of(f);
      const [rel, relWay] = rels.of(f);
      const sameReach = near(reachOf(f.face, dims[0]), reachOf(f.face, dims[1]));
      const s = f.path?.[0];
      keys[side].push({
        kind: `${f.kind}|${f.face}`,
        where: `${f.kind}|${f.face}|${where}`,
        rel: `${f.kind}|${f.face}|${rel}`,
        major: f.kind === 'other' ? params(side, f.op) : String(V(majorOf(f))),
        // 두께가 바뀐 판의 관통 구멍은 뚫고 나간 길이로 견준다(두께 18 → 19, 깊이 18 → 19는 그대로 관통)
        depth: f.size.depth === undefined ? '' : !sameReach && f.through ? `t${V(f.over)}` : String(V(f.size.depth)),
        attr: `${f.on ? 1 : 0}|${f.tool}|${f.comp ?? ''}|${f.kind === 'contour' || f.kind === 'groove' ? relWay : ''}|${f.closed && f.kind === 'contour' && s ? V(s.a) + ',' + V(s.b) : ''}`,
        way: f.kind === 'contour' || f.kind === 'groove' ? way : 1,
      });
    }

  const mate: [Int32Array, Int32Array] = [new Int32Array(list[0].length).fill(-1), new Int32Array(list[1].length).fill(-1)];
  const pair = (i: number, j: number): void => {
    mate[0][i] = j;
    mate[1][j] = i;
  };
  const isOther = (f: PanelFeature): boolean => f.kind === 'other';
  /** 같은 열쇠끼리 차례대로 짝짓는다 */
  function* tier(key: (k: Keyed, f: PanelFeature) => string | null): Generator<void> {
    const bag = new Map<string, number[]>();
    for (let j = list[1].length - 1; j >= 0; j--) {
      if (mate[1][j]! >= 0) continue;
      if (!(++n % CHUNK)) yield;
      const t = key(keys[1][j]!, list[1][j]!);
      if (t === null) continue;
      const q = bag.get(t);
      if (q) q.push(j);
      else bag.set(t, [j]);
    }
    if (!bag.size) return;
    for (let i = 0; i < list[0].length; i++) {
      if (mate[0][i]! >= 0) continue;
      if (!(++n % CHUNK)) yield;
      const t = key(keys[0][i]!, list[0][i]!);
      const j = t === null ? undefined : bag.get(t)?.pop();
      if (j !== undefined) pair(i, j);
    }
  }
  yield* tier((k) => `${k.where}|${k.major}|${k.depth}|${k.attr}`);
  yield* tier((k) => `${k.where}|${k.major}|${k.depth}`);
  yield* tier((k, f) => (isOther(f) ? null : `${k.where}|${k.major}`));
  yield* tier((k, f) => (isOther(f) ? null : k.where));

  // 옮김
  const totals = [new Map<string, number>(), new Map<string, number>()] as const;
  for (const side of [0, 1] as const)
    for (const k of keys[side]) {
      const t = `${k.rel}|${k.major}|${k.depth}`;
      totals[side].set(t, (totals[side].get(t) ?? 0) + 1);
    }
  const grown = (f: PanelFace): [number, number][] => {
    const by = (x: 'L' | 'W' | 'T'): number[] => {
      const v = dims[1][x] - dims[0][x];
      return near(v, 0) ? [0] : [0, v, v / 2];
    };
    const [p, q] = f === 'top' || f === 'bottom' ? [by('L'), by('W')] : f === 'left' || f === 'right' ? [by('W'), by('T')] : [by('L'), by('T')];
    return p.flatMap((x) => q.map((y): [number, number] => [x, y])).filter(([x, y]) => x || y);
  };
  let looked = 0;
  function* pairMoved(keyOf: (k: Keyed) => string, exact: boolean): Generator<void> {
    const groups = new Map<string, [number[], number[]]>();
    for (const side of [0, 1] as const)
      for (let i = 0; i < list[side].length; i++) {
        if (mate[side][i]! >= 0 || isOther(list[side][i]!)) continue;
        if (!(++n % CHUNK)) yield;
        const t = keyOf(keys[side][i]!);
        let g = groups.get(t);
        if (!g) groups.set(t, (g = [[], []]));
        g[side].push(i);
      }
    for (const [key, g] of groups) {
      if (!g[0].length || !g[1].length) continue;
      if (!(++looked % 64)) yield;
      const spots = new Points(tol * 1.5);
      const held: number[][] = [];
      for (const j of g[1]) {
        const id = spots.id(...list[1][j]!.at);
        (held[id] ??= []).push(j);
      }
      for (const q of held) q.reverse();
      let left = g[0];
      const open = (): number[] => (left = left.filter((i) => mate[0][i]! < 0));
      /** t만큼 옮기면 겹치는 짝(같은 자리에 여럿이면 차례대로) */
      function* moved(t: ArrayLike<number>): Generator<void, [number, number][]> {
        const used = new Map<number, number>();
        const out: [number, number][] = [];
        for (const i of left) {
          if (!(++n % CHUNK)) yield;
          const at = list[0][i]!.at;
          const id = spots.find(at[0] + t[0]!, at[1] + t[1]!, at[2] + t[2]!);
          if (id < 0) continue;
          const u = used.get(id) ?? 0;
          const j = held[id]![held[id]!.length - 1 - u];
          if (j === undefined) continue;
          used.set(id, u + 1);
          out.push([i, j]);
        }
        return out;
      }
      const take = (pairs: readonly (readonly [number, number])[]): void => {
        for (const [i, j] of pairs) {
          pair(i, j);
          held[spots.find(...list[1][j]!.at)]!.pop();
        }
        open();
      };
      const free = (): number => held.reduce((s, q) => s + q.length, 0);
      // 구멍 줄의 간격·각도 반올림이 쌓인 만큼(slack)만 벗어난 것은 제자리다 — 옮김 표에 들어가면 32 mm 옆 구멍과 갈린다
      if (left.some((i) => list[0][i]!.slack) || g[1].some((j) => list[1][j]!.slack)) {
        const wide = new Points(0.2);
        const by: number[][] = [];
        for (let id = 0; id < held.length; id++) (by[wide.id(spots.xyz[id * 3]!, spots.xyz[id * 3 + 1]!, spots.xyz[id * 3 + 2]!)] ??= []).push(id);
        for (const i of left) {
          if (!(++n % CHUNK)) yield;
          const f = list[0][i]!;
          for (const id of (by[wide.find(...f.at)] ?? []).slice(0, LOOK)) {
            const j = held[id]![held[id]!.length - 1];
            if (j === undefined || Math.hypot(...f.at.map((v, x) => v - list[1][j]!.at[x]!)) > tol + f.slack + list[1][j]!.slack) continue;
            pair(i, j);
            held[id]!.pop();
            break;
          }
        }
        open();
      }
      if (exact && left.length) {
        // 판이 커진 만큼(오른쪽·뒤쪽에서 잰 가공은 전부, 가운데에서 잰 가공은 절반)
        const plans: [number, [number, number]][] = [];
        for (const t of grown(list[0][left[0]!]!.face)) plans.push([(yield* moved([t[0], t[1], 0])).length, t]);
        plans.sort((x, y) => y[0] - x[0]);
        for (const [c, t] of plans) if (c && left.length) take(yield* moved([t[0], t[1], 0]));
      }
      // 절반 넘게 함께 옮겨진 만큼: 고르게 고른 8개에서 갈 수 있는 자리를 세어 많은 것 셋만 모두에 맞춰 본다
      for (let round = 0; round < 4 && left.length > 1; round++) {
        const by = new Points(tol * 2);
        const votes: number[] = [];
        const m = Math.min(8, left.length);
        for (let q = 0; q < m; q++) {
          const at = list[0][left[Math.floor((q * left.length) / m)]!]!.at;
          for (let id = 0; id < held.length; id++) {
            if (!held[id]!.length) continue;
            if (!(++n % CHUNK)) yield;
            const v = by.id(spots.xyz[id * 3]! - at[0], spots.xyz[id * 3 + 1]! - at[1], spots.xyz[id * 3 + 2]! - at[2]);
            votes[v] = (votes[v] ?? 0) + 1;
          }
        }
        const size = (v: number): number => Math.hypot(by.xyz[v * 3]!, by.xyz[v * 3 + 1]!, by.xyz[v * 3 + 2]!);
        const top: number[] = [];
        for (let v = 0; v < votes.length; v++) {
          top.push(v);
          top.sort((x, y) => votes[y]! - votes[x]! || size(x) - size(y));
          if (top.length > 3) top.pop();
        }
        let best: [number, number][] = [];
        for (const v of top) {
          const got = yield* moved(by.xyz.subarray(v * 3, v * 3 + 3));
          if (got.length > best.length) best = got;
        }
        if (best.length < 2 || best.length * 2 <= Math.min(left.length, free())) break;
        take(best);
      }
      // 가까운 것(MOVE_NEAR): 같은 만큼 간 짝이 많은 옮김부터, 같으면 가까운 것부터 — 32 mm 줄을 20 mm 옮겨도 12 mm 옆 구멍과 짝지어지지 않게
      if (left.length && free()) {
        const cells = new Map<string, number[]>();
        const cell = (v: number): number => Math.floor(v / MOVE_NEAR);
        for (let id = 0; id < held.length; id++) {
          if (!held[id]!.length) continue;
          const t = `${cell(spots.xyz[id * 3]!)},${cell(spots.xyz[id * 3 + 1]!)}`;
          const q = cells.get(t);
          if (q) q.push(id);
          else cells.set(t, [id]);
        }
        const by = new Points(tol * 2);
        const votes: [number, number][][] = [];
        for (const i of left) {
          if (!(++n % CHUNK)) yield;
          const at = list[0][i]!.at;
          let seen = 0;
          for (let p = -1; p <= 1; p++)
            for (let q = -1; q <= 1; q++)
              for (const id of cells.get(`${cell(at[0]) + p},${cell(at[1]) + q}`) ?? []) {
                if (++seen > LOOK) break;
                const t = [0, 1, 2].map((x) => spots.xyz[id * 3 + x]! - at[x]!) as [number, number, number];
                if (Math.hypot(...t) <= MOVE_NEAR + tol) (votes[by.id(...t)] ??= []).push([i, id]);
              }
        }
        const size = (v: number): number => Math.hypot(by.xyz[v * 3]!, by.xyz[v * 3 + 1]!, by.xyz[v * 3 + 2]!);
        for (const [, q] of votes.map((q, v) => [v, q] as const).sort(([x, p], [y, q]) => q.length - p.length || size(x) - size(y)))
          for (const [i, id] of q) {
            const j = held[id]![held[id]!.length - 1];
            if (mate[0][i]! >= 0 || j === undefined) continue;
            pair(i, j);
            held[id]!.pop();
          }
        open();
      }
      // 그 치수의 가공이 두 파일에 하나씩뿐
      if (exact && left.length === 1 && totals[0].get(key) === 1 && totals[1].get(key) === 1) {
        const j = held.find((q) => q.length)?.[0];
        if (j !== undefined) pair(left[0]!, j);
      }
    }
  }
  yield* pairMoved((k) => `${k.rel}|${k.major}|${k.depth}`, true);
  yield* pairMoved((k) => `${k.rel}|${k.major}`, false);

  // 치수가 바뀐 홈·포켓·윤곽·띠: 같은 가운데 → 같은 끝점·모서리 → 가까운 것
  const spots = new Points(tol * 2);
  const S = (a: number, b: number): number => spots.id(a, b, 0);
  /** 가운데도 끝점도 다른데 가까워서 짝지은 것 */
  const guessed = new Set<number>();
  const centre = (f: PanelFeature): [number, number] => (f.ring !== undefined ? [f.at[0], f.at[1]] : [(f.at[0] + f.max![0]) / 2, (f.at[1] + f.max![1]) / 2]);
  const shaped = (f: PanelFeature): boolean => !!f.path;
  const ends = (f: PanelFeature): [FacePoint, FacePoint] => [f.path![0]!, f.path![f.path!.length - 1]!];
  yield* tier((k, f) => (shaped(f) ? `${k.kind}|${S(...centre(f))}` : null));
  yield* tier((k, f) => (shaped(f) && !f.closed ? `${k.kind}|${S(ends(f)[0].a, ends(f)[0].b)}` : null));
  yield* tier((k, f) => (shaped(f) && !f.closed ? `${k.kind}|${S(ends(f)[1].a, ends(f)[1].b)}` : null));
  yield* tier((k, f) => (shaped(f) && f.closed ? `${k.kind}|${S(f.at[0], f.at[1])}` : null));
  yield* tier((k, f) => (shaped(f) && f.closed ? `${k.kind}|${S(f.max![0], f.max![1])}` : null));
  {
    const cells = new Map<string, number[]>();
    const cell = (v: number): number => Math.floor(v / MOVE_NEAR);
    list[1].forEach((f, j) => {
      if (mate[1][j]! >= 0 || !shaped(f)) return;
      const c = centre(f);
      const t = `${keys[1][j]!.kind}|${cell(c[0])},${cell(c[1])}`;
      const q = cells.get(t);
      if (q) q.push(j);
      else cells.set(t, [j]);
    });
    if (cells.size)
      for (let i = 0; i < list[0].length; i++) {
        const f = list[0][i]!;
        if (mate[0][i]! >= 0 || !shaped(f)) continue;
        if (!(++n % CHUNK)) yield;
        const c = centre(f);
        let best = -1;
        let far = MOVE_NEAR;
        let seen = 0;
        for (let p = -1; p <= 1; p++)
          for (let q = -1; q <= 1; q++)
            for (const j of cells.get(`${keys[0][i]!.kind}|${cell(c[0]) + p},${cell(c[1]) + q}`) ?? []) {
              if (mate[1][j]! >= 0) continue;
              if (++seen > LOOK) break;
              const o = centre(list[1][j]!);
              const r = Math.hypot(o[0] - c[0], o[1] - c[1]);
              if (r <= far) [best, far] = [j, r];
            }
        if (best >= 0) {
          pair(i, best);
          guessed.add(i);
        }
      }
  }

  // 차이
  const own2 = [fileValues(pa), fileValues(pb)] as const;
  const oneSided: [Set<string>, Set<string>] = [new Set(), new Set()];
  const extras = new Map<number, PanelChange[]>();
  /** 자리·치수에 들지 않는 파일 값(속도·들머리 등). 같은 꼴의 파일끼리만 */
  const extra = (x: number, y: number): PanelChange[] => {
    if (pa.format !== pb.format) return [];
    const at = x * pb.operations.length + y;
    let out = extras.get(at);
    if (out) return out;
    out = [];
    const [p, q] = [own2[0](x), own2[1](y)];
    for (const key of new Set([...p.keys(), ...q.keys()])) {
      const [v, w] = [p.get(key), q.get(key)];
      if ((v ?? '') === (w ?? '')) continue;
      if (v === undefined || w === undefined) oneSided[v === undefined ? 1 : 0].add(key);
      else out.push({ name: 'file', key, from: v, to: w });
    }
    extras.set(at, out);
    return out;
  };
  /** 모양과 따로 정하는 치수(공구 지름·홈 폭·띠 두께)와 모양의 치수 */
  const LOOSE: Partial<Record<MprOperation['kind'], SizeName[]>> = { drillV: ['diameter'], drillH: ['diameter'], contour: ['diameter'], groove: ['width'], edge: ['thickness'] };
  const FORM: Partial<Record<MprOperation['kind'], SizeName[]>> = { groove: ['length'], pocket: ['diameter', 'length', 'width', 'radius', 'angle'] };
  const diff = (i: number, j: number): { move?: [number, number, number]; changes: PanelChange[] } => {
    const [f, g] = [list[0][i]!, list[1][j]!];
    const [k, l] = [keys[0][i]!, keys[1][j]!];
    const changes: PanelChange[] = [];
    const alike = k.rel === l.rel;
    if (!alike) {
      for (const name of FORM[f.kind] ?? []) {
        const [v, w] = [f.size[name], g.size[name]];
        if (v !== undefined && w !== undefined && Math.abs(v - w) > (name === 'angle' ? ANGLE_TOL : tol)) changes.push({ name, from: v, to: w });
      }
      if (!changes.length) changes.push({ name: 'shape' });
    }
    for (const name of LOOSE[f.kind] ?? []) {
      const [v, w] = [f.size[name], g.size[name]];
      if (v !== w && !(v !== undefined && w !== undefined && Math.abs(v - w) <= tol)) changes.push({ name, from: v, to: w });
    }
    if (k.depth !== l.depth) changes.push({ name: 'depth', from: f.size.depth, to: g.size.depth, fromThrough: f.through, toThrough: g.through });
    const mixed = pa.format !== pb.format;
    if (f.tool !== g.tool && !(mixed && (!f.tool || !g.tool))) changes.push({ name: 'tool', from: f.tool, to: g.tool });
    if (f.comp !== g.comp) changes.push({ name: 'comp', from: f.comp, to: g.comp });
    if (f.on !== g.on) changes.push({ name: 'on', from: f.on, to: g.on });
    let move: [number, number, number] | undefined;
    if (alike) {
      if (k.where !== l.where) {
        const t: [number, number, number] = [g.at[0] - f.at[0], g.at[1] - f.at[1], g.at[2] - f.at[2]];
        if (Math.hypot(...t) > tol + f.slack + g.slack) move = t;
      }
      // 거꾸로 가거나 닫힌 경로의 시작점이 다름(옮긴 것은 옮긴 만큼 빼고)
      if (f.path && (f.kind === 'contour' || f.kind === 'groove')) {
        const way = f.ring !== undefined ? Math.sign(sweepOf(f)) * Math.sign(sweepOf(g)) : samePath(f.path, g.path!, !!f.closed, tol, g.at[0] - f.at[0], g.at[1] - f.at[1]);
        if (way < 0) changes.push({ name: 'dir' });
        else if (f.kind === 'contour' && f.closed && Math.hypot(g.path![0]!.a - g.at[0] - f.path[0]!.a + f.at[0], g.path![0]!.b - g.at[1] - f.path[0]!.b + f.at[1]) > tol * 3) changes.push({ name: 'start' });
      }
    } else if (guessed.has(i) && f.kind !== 'contour' && f.kind !== 'edge') {
      const [p, q] = [centre(f), centre(g)];
      move = [q[0] - p[0], q[1] - p[1], 0];
    }
    for (const x of extra(f.op, g.op)) changes.push(x);
    return { ...(move ? { move } : {}), changes };
  };
  const out: PanelPlace[] = [];
  const index = new Map<string, [PanelPlace, number]>();
  const shifts = new Points(tol * 3);
  const res: PanelCompare = { a: list[0], b: list[1], places: out, same: 0, removed: 0, added: 0, changed: 0, moved: 0, order: [], rows: [], lines: [[], []], notes: [[], []], keys: [[], []] };
  const put = (type: PanelPlace['type'], i: number, j: number, rank: number, d: { move?: [number, number, number]; changes: PanelChange[] }): void => {
    const f = (i >= 0 ? list[0][i] : list[1][j])!;
    const val = (v: PanelChange['from']): string => (typeof v === 'number' ? `#${V(v)}` : String(v));
    const key = [type, f.kind, f.face, f.on, ...(['diameter', 'length', 'width', 'radius', 'thickness', 'depth'] as const).map((s) => (f.size[s] === undefined ? '' : V(f.size[s]!))), d.move ? shifts.id(...d.move) : '', ...d.changes.map((c) => `${c.name}${c.key ?? ''}${val(c.from)}>${val(c.to)}${c.fromThrough}${c.toThrough}`)].join('|');
    let e = index.get(key);
    if (!e) {
      const p: PanelPlace = { type, kind: f.kind, face: f.face, a: [], b: [], changes: d.changes, ...(d.move ? { move: d.move } : {}) };
      index.set(key, (e = [p, rank]));
    }
    if (i >= 0) e[0].a.push(i);
    if (j >= 0) e[0].b.push(j);
  };
  const lost: [number[], number[]] = [[], []];
  for (let i = 0; i < list[0].length; i++) {
    if (!(++n % CHUNK)) yield;
    const j = mate[0][i]!;
    const f = list[0][i]!;
    if (j < 0) {
      if (isOther(f)) {
        lost[0].push(f.line);
        continue;
      }
      res.removed++;
      put(GONE, i, -1, f.line, { changes: [] });
      continue;
    }
    const d = isOther(f) ? { changes: [] } : diff(i, j);
    if (!d.move && !d.changes.length) {
      res.same++;
      continue;
    }
    res.changed++;
    if (d.move) res.moved++;
    put(CHANGED, i, j, f.line, d);
  }
  // 더해진 것은 견준 파일에서 바로 앞에 있는 짝과 연 문서의 그다음 짝 사이에(그 사이에서 빠진 것 뒤)
  const met = [...new Set(list[0].flatMap((f, i) => (mate[0][i]! >= 0 ? [f.line] : [])))].sort((x, y) => x - y);
  const next = new Map(met.map((l, k) => [l, (met[k + 1] ?? Infinity) - 0.5]));
  let after = (met[0] ?? Infinity) - 0.5;
  for (let j = 0; j < list[1].length; j++) {
    const i = mate[1][j]!;
    const g = list[1][j]!;
    if (i >= 0) after = next.get(list[0][i]!.line)!;
    else if (isOther(g)) lost[1].push(g.line);
    else {
      res.added++;
      put(ADDED, -1, j, after, { changes: [] });
    }
  }
  for (const [p] of [...index.values()].sort((x, y) => x[1] - y[1])) out.push(p);

  // 가공 차례: 짝지은 켜진 가공(한 가공 안의 차례는 기계의 것이라 보지 않는다)
  const line: [number, number][] = [];
  for (let i = 0; i < list[0].length; i++) {
    const j = mate[0][i]!;
    if (j >= 0 && list[0][i]!.on && list[1][j]!.on && !isOther(list[0][i]!)) line.push([list[0][i]!.op, list[1][j]!.op]);
  }
  line.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  yield;
  res.order = [...new Set(outOfOrder(line.map((x) => x[1])).map((x) => line[x]![0]))];

  // 판
  for (const [name, x] of [['length', 'L'], ['width', 'W'], ['thickness', 'T']] as const) if (!near(dims[0][x], dims[1][x])) res.rows.push({ name, from: dims[0][x], to: dims[1][x] });
  const rim = parts.map((p, s) => (p.workpiece?.outline ? facePath(p.workpiece.outline, 'bottom', scaleOf(p), dims[s]!).map((q) => ({ ...q, n: 0 })) : null));
  if (rim[0] || rim[1]) if (!rim[0] || !rim[1] || !samePath(rim[0], rim[1], true, tol)) res.rows.push({ name: 'outline', from: rim[0] ? rim[0].length - 1 : 0, to: rim[1] ? rim[1].length - 1 : 0 });
  const bands = parts.map((p) => (p.format === 'mpr' ? '' : bandingOf(p)));
  if (bands[0] !== bands[1]) res.rows.push({ name: 'banding', from: bands[0], to: bands[1] });
  if (pa.format === pb.format) {
    const heads = parts.map((p, s) => new Map([...Object.entries(p.header), ...rawPart(p)].map(([k, v]) => [k, read[s]!(v)])));
    for (const key of new Set([...heads[0]!.keys(), ...heads[1]!.keys()])) {
      const [v, w] = [heads[0]!.get(key) ?? '', heads[1]!.get(key) ?? ''];
      if (HEADER_SKIP.test(key) || v === w) continue;
      res.rows.push(/material$/i.test(key) ? { name: 'material', from: v, to: w } : { name: 'file', key, from: v, to: w });
    }
  }

  // 견주지 못한 부분
  yield;
  gaps(parts, [fa.bad, fb.bad], list, mate, lost, params, res);
  res.keys = [[...oneSided[0]].sort(), [...oneSided[1]].sort()];
  return res;
}

const sweepOf = (f: PanelFeature): number => f.path!.find((p) => p.arc)?.arc?.sweep ?? 1;

/** 외곽선 변마다의 엣지 두께(PGI outline banding · XML Vertex Banding — 모델에는 없어 원문에서) */
function bandingOf(p: MprPart): string {
  const out: string[] = [];
  for (const l of p.lines) for (const m of l.matchAll(/(?:\bbanding\s*=\s*"([^"]*)"|<Banding>([^<]*)<)/gi)) {
    const v = m[1] ?? m[2]!;
    out.push(Number.isNaN(Number(v)) ? v : String(Number(v)));
  }
  return out.some((v) => v !== '0') ? out.join(' · ') : '';
}

/** MPR WerkStck의 나머지 값(판 앞·옆 여유 등 — 모델에는 치수 셋만 있다) */
function rawPart(p: MprPart): [string, string][] {
  const at = p.format === 'mpr' ? (p.workpiece?.line ?? -1) : -1;
  const out: [string, string][] = [];
  if (at >= 0)
    for (let i = at + 1; i < p.lines.length && !/^\s*[<[\]!]/.test(p.lines[i]!); i++) {
      const m = /^\s*([A-Za-z_]\w*)\s*=\s*"?([^"]*)"?\s*$/.exec(p.lines[i]!);
      if (m && !/^(LA|BR|DI|EN|KM|MNM|KAT|ORI)$/.test(m[1]!)) out.push([m[1]!, m[2]!]);
    }
  return out;
}

/** 셈만 다르고 결과는 같은 알림 */
const HARMLESS = '뒤에 정의된 변수를 쓰는 변수 식이 있음';
/** 양쪽에 다 있어도 다 견주지 못했다는 알림 */
const PARTIAL = /개를 넘어 거기까지 그림$|첫 판만 읽음$|^서로 다른 경고가 /;

function gaps(parts: readonly [MprPart, MprPart], bad: readonly [number[], number[]], list: readonly [PanelFeature[], PanelFeature[]], mate: readonly [Int32Array, Int32Array], lost: [number[], number[]], params: (side: 0 | 1, op: number) => string, res: PanelCompare): void {
  /** 줄 → 가공 번호 */
  const opAt = parts.map((p) => (l: number): number => {
    let lo = 0;
    let hi = p.operations.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (p.operations[m]!.line <= l) lo = m + 1;
      else hi = m;
    }
    return lo && l <= p.operations[lo - 1]!.endLine ? lo - 1 : -1;
  });
  const bare = (t: string): string => t.replace(/[-+]?\d+(\.\d+)?/g, '#');
  const items = (p: MprPart): readonly NcWarningItem[] => p.warningItems ?? [];
  /** 가공마다의 알림 글 */
  const said = parts.map((p, s) => {
    const m = new Map<number, Set<string>>();
    for (const w of items(p))
      for (const l of w.lines) {
        const o = opAt[s]!(l);
        if (o < 0) continue;
        const q = m.get(o);
        if (q) q.add(bare(w.text));
        else m.set(o, new Set([bare(w.text)]));
      }
    return m;
  });
  const shapeless = bad.map((q) => new Set(q));
  const unknown = parts.map((p, s) => (o: number): boolean => p.operations[o]!.kind === 'other' || shapeless[s]!.has(o));
  for (const side of [0, 1] as const) {
    const other = side ? 0 : 1;
    const lines = new Set<number>(lost[side]);
    // 짝지은 가공 가운데 한쪽에만 알림이 있는 것
    const mates = new Map<number, Set<number>>();
    list[side].forEach((f, i) => {
      if (!said[side]!.has(f.op) || unknown[side]!(f.op)) return;
      const q = mates.get(f.op) ?? new Set<number>();
      if (mate[side][i]! >= 0) q.add(list[other][mate[side][i]!]!.op);
      mates.set(f.op, q);
    });
    for (const [op, set] of mates) for (const t of said[side]!.get(op)!) if (set.size && ![...set].some((o) => said[other]!.get(o)?.has(t))) lines.add(parts[side].operations[op]!.line);
    // 가공 밖 줄(변수·윤곽·머리): 알림과 글이 같은 줄의 수로
    for (const l of outside(side)) lines.add(l);
    res.lines[side] = [...lines].sort((x, y) => x - y);
    for (const w of items(parts[side])) if (PARTIAL.test(w.text) || (!w.lines.length && !w.text.startsWith(HARMLESS) && !items(parts[other]).some((v) => v.text === w.text))) res.notes[side].push(w.text);
  }
  /** 가공 밖의 알림 줄과 모양을 모르는 가공 가운데 다른 쪽에 없는 것 */
  function outside(side: 0 | 1): number[] {
    const rows = ([0, 1] as const).map((s) => {
      const out: [number, string][] = [];
      for (const w of items(parts[s])) if (!w.text.startsWith(HARMLESS)) for (const l of w.lines) if (opAt[s]!(l) < 0) out.push([l, `${w.text}|${(parts[s].lines[l] ?? '').replace(/\s+/g, '')}`]);
      for (const o of bad[s]!) out.push([parts[s].operations[o]!.line, params(s, o)]);
      return out;
    });
    const count = new Map<string, number>();
    for (const [, t] of rows[side ? 0 : 1]!) count.set(t, (count.get(t) ?? 0) + 1);
    const out: number[] = [];
    for (const [l, t] of rows[side]!) {
      const c = count.get(t) ?? 0;
      if (c) count.set(t, c - 1);
      else out.push(l);
    }
    return out;
  }
}

// ───────────────────────── 3D 선 ─────────────────────────

/** 가공 하나의 선분(장면 단위 — k = mm에 곱할 값): 구멍은 들어가는 원과 축, 홈·포켓은 둘레, 윤곽·띠는 경로 */
export function featureLines(f: PanelFeature, d: Dims, k: number, out: number[], seg = 24): void {
  const poly = (pts: readonly (readonly [number, number, number])[]): void => {
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [fromFace(f.face, ...(pts[i - 1] as [number, number, number]), d), fromFace(f.face, ...(pts[i] as [number, number, number]), d)];
      out.push(p[0] * k, p[1] * k, p[2] * k, q[0] * k, q[1] * k, q[2] * k);
    }
  };
  const depth = Math.max(0, f.size.depth ?? 0);
  if (!f.path) {
    const [a, b, n] = f.at;
    const r = (f.size.diameter || 4) / 2;
    poly(Array.from({ length: seg + 1 }, (_, i) => [a + r * Math.cos((i * TAU) / seg), b + r * Math.sin((i * TAU) / seg), n] as const));
    poly([[a, b, n], [a, b, n + depth]]);
    return;
  }
  if (f.kind === 'groove') {
    const [s, e] = [f.path[0]!, f.path[1]!];
    const len = Math.hypot(e.a - s.a, e.b - s.b) || 1;
    const [ua, ub] = [(-(e.b - s.b) / len) * (f.size.width! / 2), ((e.a - s.a) / len) * (f.size.width! / 2)];
    poly([[s.a + ua, s.b + ub, 0], [e.a + ua, e.b + ub, 0], [e.a - ua, e.b - ub, 0], [s.a - ua, s.b - ub, 0], [s.a + ua, s.b + ub, 0]]);
    return;
  }
  const z = f.kind === 'contour' ? depth : 0;
  const pts: [number, number, number][] = [];
  f.path.forEach((p, i) => {
    const s = f.path![i - 1];
    if (p.arc && s) {
      const { ca, cb, sweep } = p.arc;
      const r = Math.hypot(s.a - ca, s.b - cb);
      const t0 = Math.atan2(s.b - cb, s.a - ca);
      const m = Math.max(1, Math.ceil(Math.abs(sweep) / STEP - 1e-9));
      for (let q = 1; q < m; q++) pts.push([ca + r * Math.cos(t0 + (sweep * q) / m), cb + r * Math.sin(t0 + (sweep * q) / m), z + s.n + ((p.n - s.n) * q) / m]);
    }
    pts.push([p.a, p.b, z + p.n]);
  });
  poly(pts);
}
