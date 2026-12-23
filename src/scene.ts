/**
 * NC 모델 → 3D 장면(Scene3d).
 *
 * ncToScene: 급속은 점선 한 묶음, 이송·호는 공구별 묶음(공구별 색 또는 이송 속도 색), 드릴 사이클의 내려가는 이송은
 * 공구별 굵은 선, 구멍 위치는 점. 선분 segmentIds·점 pointIds는 이동 번호(program.moves.line으로 원본 줄을 찾는다).
 * 호는 각도 허용치(기본 5도)로 나눈다. 공작물이 있으면 반투명 상자(group "공작물").
 *
 * mprToScene(MPR·WangShi PGI·KDT XML 공용): 판 상자(반투명), 수직·수평 구멍은 원기둥, 윤곽 가공은 공구 경로 선, 홈은 얇은 상자,
 * 포켓은 상자 또는 다각형 기둥(둥근 모서리·원·자유 경로·MPR 자유 형상 포켓 윤곽), 엣지 밴딩은 판 옆면에 띠 두께만큼 바깥으로 띄운 테두리 선(윗변·아랫변·양 끝).
 * meta에 모델 요약(공구 목록·통계·가공 목록)을 넣는다.
 */
import type { Box3, LineSet3d, Mesh3d, PointSet3d, Rgba, Scene3d } from 'opencad-viewer3d/types';
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_ARC, MOVE_DRILL, MOVE_RAPID, NC_DIALECT_NAMES, PLANE_AXES, ncPathSetId, type NcProgram, type PathPoint } from './model';
import { boxOf, emptyBox, extendBox } from './bounds';
import { compPathSegments, ncCompPath, type CompPathOptions, type NcCompPath } from './comp';
import { dirTicks } from './tooldir';
import { MeshAccum, TOOL_COLORS, cylinderAxes, rampColor, type TriRange } from './mesh';
import { drillByTool, pathPolyline, type MprEdgeOp, type MprHole, type MprOperation, type MprPart, type MprWorkpiece, type PanelFace, type PrismArcs } from './mpr';

export interface NcSceneOptions {
  /** 원호를 나눌 최대 각도(라디안, 기본 5도). 선분 예산을 넘으면 자동으로 키운다 */
  arcAngle?: number;
  /** 장면 선분 수 예산(기본 300만) — 넘을 것 같으면 호를 더 크게 나눈다(직선 이동은 그대로) */
  segmentBudget?: number;
  /** 원호 현 오차 허용치(표시 단위, 주면 각도와 함께 더 잘게) */
  arcTolerance?: number;
  /** 'tool'(기본): 공구별 색, 'feed': 이송 속도 색 */
  colorBy?: 'tool' | 'feed';
  /** 급속 이송을 넣을지(기본 true) */
  rapids?: boolean;
  /** 공작물 상자. 없으면 프로그램의 것(BLK FORM 등), 'auto'면 절삭 범위로, null이면 넣지 않는다 */
  stock?: Box3 | 'auto' | null;
  /**
   * 반경 보정 경로(공구 중심)를 따로 넣을지(기본 false). 넣으면 선분 묶음 'nc-comp'(묶음 '보정 경로', 실선·다른 색,
   * segmentIds = 이동 번호)와 meta.compRuns가 생긴다. 객체로 주면 반지름 선택(comp.ts CompPathOptions)
   */
  compPath?: boolean | CompPathOptions;
  /** compPath를 계산했으면 그 조각(직선·호 — 뷰어 앱의 측정 붙잡기가 보정 경로 요소의 가운데 점·호 중심을 찾는다) */
  onCompPath?: (c: NcCompPath) => void;
}

/** 장면 meta.compRuns 한 구간(화면 정보 탭이 쓴다). tool·orientation은 선반 모드만 */
export interface NcCompRunMeta {
  first: number;
  end: number;
  side: number;
  radius: number;
  source: string;
  line: number;
  computed: boolean;
  tool?: number;
  orientation?: number;
  orientationSource?: string;
}

const RAPID_COLOR: Rgba = [0.55, 0.55, 0.6, 1];
const MACHINE_COLOR: Rgba = [0.85, 0.6, 0.25, 1];
const COMP_COLOR: Rgba = [0.95, 0.3, 0.75, 1];
const DIR_COLOR: Rgba = [0.1, 0.62, 0.66, 1];
const AXIS_COLOR: Rgba = [0.45, 0.6, 0.85, 1];
const STOCK_COLOR: Rgba = [0.85, 0.72, 0.5, 0.22];
const HOLE_COLOR: Rgba = [0.9, 0.2, 0.1, 1];

/** 공구 번호 → 색(목록 차례대로) */
export function toolColors(tools: readonly { number: number }[]): Map<number, Rgba> {
  const m = new Map<number, Rgba>();
  tools.forEach((t, i) => m.set(t.number, TOOL_COLORS[i % TOOL_COLORS.length]!));
  return m;
}

function arcSegCount(sweep: number, r: number, maxAngle: number, tol: number | undefined): number {
  let step = maxAngle;
  if (tol && tol > 0 && r > tol) step = Math.min(step, 2 * Math.acos(1 - tol / r));
  return Math.max(1, Math.min(4096, Math.ceil(Math.abs(sweep) / Math.max(1e-4, step) - 1e-9)));
}

/**
 * 251차: 원점에서 먼 프로그램의 묶음 원점(코어 0.4.0 origin — 세계 = origin + position). 범위 끝 |좌표|가 8192(float32 칸이 0.001 mm를 넘기 시작하는 크기)를
 * 넘으면 범위 가운데(정수), 아니면 없음(전과 같은 장면). 세계 좌표 그대로면 X 1e7에서 칸이 1 mm라 코어가 고르고 붙잡는 끝점·측정 거리·고른 점 좌표가 그만큼 뭉개졌다
 */
function farOrigin(b: Box3 | undefined): [number, number, number] | undefined {
  if (!b || Math.max(...b.min.map(Math.abs), ...b.max.map(Math.abs)) <= 8192) return undefined;
  return [0, 1, 2].map((k) => Math.round((b.min[k]! + b.max[k]!) / 2)) as [number, number, number];
}

/** NC 프로그램을 장면으로 */
export function ncToScene(p: NcProgram, opts: NcSceneOptions = {}): Scene3d {
  let maxAngle = opts.arcAngle ?? Math.PI / 36;
  const tol = opts.arcTolerance;
  const byFeed = opts.colorBy === 'feed';
  const m = p.moves;
  const a = p.arcs;
  const pts = m.points;
  const n = m.count;
  // 251차: 원점에서 먼 프로그램은 공구 경로·구멍·보정 경로·공작물을 이 점 기준 좌표로(가까우면 없음 — 0을 빼도 같은 값)
  const O = farOrigin(p.bounds ?? p.stock);
  const [ox, oy, oz] = O ?? [0, 0, 0];

  // 공구 차례(묶음 번호)
  const colors = toolColors(p.tools);
  const toolSet = new Map<number, number>();
  const toolOrder: number[] = [];
  for (const t of p.tools) {
    toolSet.set(t.number, toolOrder.length);
    toolOrder.push(t.number);
  }
  const setOf = (tool: number): number => {
    let s = toolSet.get(tool);
    if (s === undefined) {
      s = toolOrder.length;
      toolSet.set(tool, s);
      toolOrder.push(tool);
    }
    return s;
  };

  // 0) 선분 예산: 호 각도 합으로 나누기 각을 정한다
  {
    let sweepSum = 0;
    for (let i = 0; i < a.count; i++) sweepSum += Math.abs(a.sweep[i]!);
    const straight = n - a.count;
    const budget = Math.max(opts.segmentBudget ?? 3_000_000, straight + a.count);
    if (straight + sweepSum / maxAngle > budget) maxAngle = Math.min(Math.PI / 4, sweepSum / Math.max(1, budget - straight));
  }

  // 1) 묶음마다 선분 수 세기
  const segCut: number[] = [];
  const segDrill: number[] = [];
  let segRapid = 0;
  let segMach = 0;
  let feedMin = Infinity;
  let feedMax = -Infinity;
  const arcN = new Uint32Array(a.count);
  for (let i = 0; i < n; i++) {
    const k = m.kind[i]!;
    if (m.flags[i]! & FLAG_MACHINE_EST) {
      segMach++;
      continue;
    }
    if (k === MOVE_RAPID) {
      segRapid++;
      continue;
    }
    const s = setOf(m.tool[i]!);
    if (k === MOVE_DRILL) {
      segDrill[s] = (segDrill[s] ?? 0) + 1;
      continue;
    }
    let c = 1;
    if (k === MOVE_ARC) {
      const ai = m.arc[i]!;
      const [a0, a1] = PLANE_AXES[a.plane[ai]!]!;
      const r = Math.hypot(pts[i * 3 + a0]! - a.center[ai * 3 + a0]!, pts[i * 3 + a1]! - a.center[ai * 3 + a1]!);
      c = arcSegCount(a.sweep[ai]!, r, maxAngle, tol);
      arcN[ai] = c;
    }
    segCut[s] = (segCut[s] ?? 0) + c;
    const f = m.feed[i]!;
    if (f > 0) {
      if (f < feedMin) feedMin = f;
      if (f > feedMax) feedMax = f;
    }
  }

  // 2) 채우기
  interface Buf {
    pos: Float32Array;
    ids: Uint32Array;
    col?: Float32Array;
    k: number;
    /** 출발점만 추정 안전 높이인 이동(FLAG_START_EST)이 들었는지 — 들었으면 맞춤 상자(fitOf) */
    est: boolean;
  }
  const mk = (cnt: number, withColor: boolean): Buf => ({
    pos: new Float32Array(cnt * 6),
    ids: new Uint32Array(cnt),
    col: withColor ? new Float32Array(cnt * 8) : undefined,
    k: 0,
    est: false,
  });
  const rapid = mk(opts.rapids === false ? 0 : segRapid, false);
  const mach = mk(segMach, false);
  const cut = toolOrder.map((_, s) => mk(segCut[s] ?? 0, byFeed));
  const drill = toolOrder.map((_, s) => mk(segDrill[s] ?? 0, byFeed));
  const put = (b: Buf, id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c?: Rgba): void => {
    const o = b.k * 6;
    b.pos[o] = x0 - ox;
    b.pos[o + 1] = y0 - oy;
    b.pos[o + 2] = z0 - oz;
    b.pos[o + 3] = x1 - ox;
    b.pos[o + 4] = y1 - oy;
    b.pos[o + 5] = z1 - oz;
    b.ids[b.k] = id;
    if (b.col && c) {
      const q = b.k * 8;
      b.col[q] = b.col[q + 4] = c[0];
      b.col[q + 1] = b.col[q + 5] = c[1];
      b.col[q + 2] = b.col[q + 6] = c[2];
      b.col[q + 3] = b.col[q + 7] = c[3];
    }
    b.k++;
  };
  const span = feedMax > feedMin ? feedMax - feedMin : 1;
  const P = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const k = m.kind[i]!;
    const o = i * 3;
    const x0 = pts[o]!;
    const y0 = pts[o + 1]!;
    const z0 = pts[o + 2]!;
    const x1 = pts[o + 3]!;
    const y1 = pts[o + 4]!;
    const z1 = pts[o + 5]!;
    if (m.flags[i]! & FLAG_MACHINE_EST) {
      put(mach, i, x0, y0, z0, x1, y1, z1);
      continue;
    }
    const est = (m.flags[i]! & FLAG_START_EST) !== 0;
    if (k === MOVE_RAPID) {
      if (opts.rapids !== false) {
        put(rapid, i, x0, y0, z0, x1, y1, z1);
        if (est) rapid.est = true;
      }
      continue;
    }
    const s = toolSet.get(m.tool[i]!)!;
    const c = byFeed ? rampColor(m.feed[i]! > 0 ? (m.feed[i]! - feedMin) / span : 0) : undefined;
    if (k === MOVE_DRILL) {
      put(drill[s]!, i, x0, y0, z0, x1, y1, z1, c);
      if (est) drill[s]!.est = true;
      continue;
    }
    if (est) cut[s]!.est = true;
    if (k !== MOVE_ARC) {
      put(cut[s]!, i, x0, y0, z0, x1, y1, z1, c);
      continue;
    }
    // 호 나누기
    const ai = m.arc[i]!;
    const [a0, a1, a2] = PLANE_AXES[a.plane[ai]!]!;
    const cx = a.center[ai * 3 + a0]!;
    const cy = a.center[ai * 3 + a1]!;
    const s0 = [x0, y0, z0];
    const e0 = [x1, y1, z1];
    const u0 = s0[a0]! - cx;
    const v0 = s0[a1]! - cy;
    const r0 = Math.hypot(u0, v0);
    const r1 = Math.hypot(e0[a0]! - cx, e0[a1]! - cy);
    const t0 = Math.atan2(v0, u0);
    const sw = a.sweep[ai]!;
    const cnt = arcN[ai]!;
    const l0 = s0[a2]!;
    const dl = e0[a2]! - l0;
    let px = x0;
    let py = y0;
    let pz = z0;
    for (let j = 1; j <= cnt; j++) {
      let qx: number;
      let qy: number;
      let qz: number;
      if (j === cnt) {
        qx = x1;
        qy = y1;
        qz = z1;
      } else {
        const f = j / cnt;
        const t = t0 + sw * f;
        const r = r0 + (r1 - r0) * f;
        P[a0] = cx + r * Math.cos(t);
        P[a1] = cy + r * Math.sin(t);
        P[a2] = l0 + dl * f;
        qx = P[0]!;
        qy = P[1]!;
        qz = P[2]!;
      }
      put(cut[s]!, i, px, py, pz, qx, qy, qz, c);
      px = qx;
      py = qy;
      pz = qz;
    }
  }

  // 출발점만 추정 안전 높이인 이동(FLAG_START_EST — G28 뒤 G1 진입 등)이 든 묶음의 화면 맞춤 상자(코어 0.67.0 LineSet3d.fitBox, 72차):
  // Scene3d.bounds(해석기 build)처럼 그 이동은 끝점만(호를 나눈 조각은 마지막 조각 끝), 나머지 선분은 두 끝 — 장면 float32 좌표 그대로.
  // 코어는 아무것도 숨기지 않으면 Scene3d.bounds로, 묶음 하나라도 숨기면 보이는 묶음 범위의 합으로 맞추므로 이 상자가 없으면 그 합에 추정 높이의
  // 출발점이 들어 다른 묶음 하나를 숨겼을 때 맞춤이 추정 높이(+25 mm·1 inch)까지 넓어졌다(70차가 남긴 것). 그런 이동이 없는 묶음은 상자를 주지 않는다
  const fitOf = (b: Buf): { fitBox: Box3 } | Record<string, never> => {
    if (!b.est) return {};
    const box = emptyBox();
    const { pos, ids } = b;
    for (let j = 0; j < b.k; j++) {
      const o = j * 6;
      const i = ids[j]!;
      if (m.flags[i]! & FLAG_START_EST) {
        if (j + 1 < b.k && ids[j + 1] === i) continue;
      } else extendBox(box, pos[o]! + ox, pos[o + 1]! + oy, pos[o + 2]! + oz);
      // 맞춤 상자는 세계 좌표(코어 0.67.0 fitBox — 251차: 묶음 원점을 더한다)
      extendBox(box, pos[o + 3]! + ox, pos[o + 4]! + oy, pos[o + 5]! + oz);
    }
    const fb = boxOf(box);
    return fb ? { fitBox: fb } : {};
  };

  const lines: LineSet3d[] = [];
  if (rapid.k > 0)
    lines.push({ id: 'nc-rapid', name: '급속 이송', positions: rapid.pos, color: RAPID_COLOR, dashed: true, group: '급속 이송', segmentIds: rapid.ids, ...fitOf(rapid) });
  // 기계 좌표 쪽 추정 이동(G53·G28·M91 등 — 안전 높이로 그림): 범위에 넣지 않는 따로 점선.
  // 화면 맞춤에서도 뺀다(코어 0.65.0 fit: false) — 코어는 아무것도 숨기지 않으면 Scene3d.bounds, 묶음 하나라도 숨기면 보이는 묶음 범위 합으로 맞추므로
  // 빼지 않으면 공구 하나를 숨겼을 때 맞춤이 추정 안전 높이(+25 mm·1 inch)까지 넓어졌다(70차)
  if (mach.k > 0)
    lines.push({ id: 'nc-machine', name: '기계 원점 쪽 이동(추정)', positions: mach.pos, color: MACHINE_COLOR, dashed: true, group: '기계 원점 쪽 이동(추정)', segmentIds: mach.ids, fit: false });
  // 묶음 이름: T번호(이름만 있는 공구는 이름), 공구 없으면 '공구 없음'
  const toolName = (t: number): string => {
    if (t < 0) return '공구 없음';
    const named = t >= 100000 ? p.tools.find((x) => x.number === t)?.name : undefined;
    return named ?? `T${t}`;
  };
  toolOrder.forEach((t, s) => {
    const col = colors.get(t) ?? TOOL_COLORS[s % TOOL_COLORS.length]!;
    const group = toolName(t);
    const c = cut[s]!;
    if (c.k > 0) {
      const ls: LineSet3d = { id: ncPathSetId(MOVE_ARC, 0, t), name: `${group} 이송`, positions: c.pos, color: col, group, segmentIds: c.ids, width: 1.5, ...fitOf(c) };
      if (c.col) ls.colors = c.col;
      lines.push(ls);
    }
    const d = drill[s]!;
    if (d.k > 0) {
      const ls: LineSet3d = { id: ncPathSetId(MOVE_DRILL, 0, t), name: `${group} 드릴`, positions: d.pos, color: col, group, segmentIds: d.ids, width: 3, ...fitOf(d) };
      if (d.col) ls.colors = d.col;
      lines.push(ls);
    }
  });

  const points: PointSet3d[] = [];
  const h = p.holes;
  if (h.count > 0) {
    points.push({
      id: 'nc-holes',
      name: '구멍 위치',
      positions: O ? Float32Array.from(h.top, (v, i) => v - O[i % 3]!) : new Float32Array(h.top),
      color: HOLE_COLOR,
      size: 6,
      group: '구멍',
      pointIds: new Uint32Array(h.move),
      ...(O ? { origin: O } : {}),
    });
  }

  // 반경 보정 경로(선택)
  const extraWarnings: string[] = [];
  let compMeta: NcCompRunMeta[] | undefined;
  const compBox = emptyBox();
  if (opts.compPath) {
    const cp = ncCompPath(p, typeof opts.compPath === 'object' ? opts.compPath : {});
    compMeta = cp.runs.map((r) => ({
      first: r.first,
      end: r.end,
      side: r.side,
      radius: r.used,
      source: r.source,
      line: r.line,
      computed: r.computed,
      // 선반만: 앱 선반 공구 표 열쇠·공구 방향
      ...(r.tool !== undefined ? { tool: r.tool } : {}),
      ...(r.orientation !== undefined ? { orientation: r.orientation, orientationSource: r.orientationSource ?? '' } : {}),
    }));
    for (const w of cp.warnings) extraWarnings.push(`보정 경로: ${w}`);
    opts.onCompPath?.(cp);
    if (cp.count) {
      const seg = compPathSegments(cp, maxAngle, O);
      const q = seg.positions;
      for (let i = 0; i < q.length; i += 3) extendBox(compBox, q[i]! + ox, q[i + 1]! + oy, q[i + 2]! + oz);
      // 선반 공구 방향(1~8)으로 옮긴 구간이 있으면 가상 공구 끝 경로
      const name = cp.runs.some((r) => r.tip) ? '보정 경로(가상 공구 끝)' : '보정 경로(공구 중심)';
      lines.push({ id: 'nc-comp', name, positions: q, color: COMP_COLOR, group: '보정 경로', segmentIds: seg.ids, width: 2 });
    }
  }
  // 578차: 벡터로 적은 공구 방향 — 절삭 길을 따라 짧은 선(공구 끝 → 자루). 고르기·측정·화면 맞춤에서 뺀다(app.ts applyDoc)
  const ticks = p.dirs && dirTicks(p, [ox, oy, oz]);
  if (ticks) lines.push({ id: 'tool-dir', name: '공구 축 방향', positions: ticks.positions, color: DIR_COLOR, group: '공구 축 방향', segmentIds: ticks.ids, width: 1.5, fit: false });
  // 251차: 여기까지의 선분 묶음(급속·기계 쪽 추정·공구별 이송·드릴·보정 경로)은 묶음 원점 기준 좌표다(아래 회전축 보조선은 세계 좌표 그대로)
  if (O) for (const l of lines) l.origin = O;
  // 선반: 회전축(Z) 표시 — 범위 둘레로 늘인 보조선이라 Scene3d.bounds처럼 화면 맞춤에서도 뺀다(70차 — 숨김과 상관없이 같은 맞춤)
  if (p.lathe && p.bounds) {
    const z0 = Math.min(p.bounds.min[2], 0);
    const z1 = Math.max(p.bounds.max[2], 0);
    const pad = Math.max(1, (z1 - z0) * 0.05);
    lines.push({ id: 'lathe-axis', name: '회전축(Z)', positions: new Float32Array([0, 0, z0 - pad, 0, 0, z1 + pad]), color: AXIS_COLOR, dashed: true, group: '회전축', fit: false });
  }

  const meshes: Mesh3d[] = [];
  let stock: Box3 | undefined;
  if (opts.stock === undefined) stock = p.stock;
  else if (opts.stock === 'auto') stock = p.feedBounds ?? p.bounds;
  else if (opts.stock) stock = opts.stock;
  if (stock) meshes.push(stockMesh('nc-stock', stock, undefined, O));

  const box = emptyBox();
  for (const b of [p.bounds, stock, boxOf(compBox)]) {
    if (!b) continue;
    extendBox(box, b.min[0], b.min[1], b.min[2]);
    extendBox(box, b.max[0], b.max[1], b.max[2]);
  }
  const scene: Scene3d = {
    name: p.name,
    units: p.units,
    meshes,
    lines,
    points,
    warnings: extraWarnings.length ? [...p.warnings, ...extraWarnings] : p.warnings.slice(),
    meta: {
      kind: 'nc',
      format: p.format,
      dialect: p.dialect,
      dialectName: NC_DIALECT_NAMES[p.dialect],
      units: p.units,
      lineCount: p.source.lineCount,
      moveCount: m.count,
      holeCount: h.count,
      stats: { ...p.stats },
      tools: p.tools.map((t) => ({ ...t, color: colors.get(t.number) ?? RAPID_COLOR })),
      feedRange: feedMax >= feedMin ? [feedMin, feedMax] : undefined,
      /** 실제로 쓴 호 나누기 각(라디안) */
      arcAngle: maxAngle,
      /** 이동 번호 → 원본 줄 번호(0부터). segmentIds·pointIds를 줄로 바꿀 때 */
      moveLine: m.line,
      /** 반경 보정 구간 수(보정 코드가 있으면) */
      compRunCount: p.compRuns?.length ?? 0,
      /** 보정 경로를 넣었으면 구간마다 반지름·계산 여부 */
      compRuns: compMeta,
      lathe: !!p.lathe,
      rotaryAxes: !!p.rotaryAxes,
    },
  };
  const bb = boxOf(box);
  if (bb) scene.bounds = bb;
  return scene;
}

function stockMesh(id: string, b: Box3, name = '공작물', o?: [number, number, number]): Mesh3d {
  const acc = new MeshAccum();
  // 251차: 묶음 원점(o — 원점에서 먼 NC 장면)이 있으면 그 점 기준 좌표로
  const at = (v: readonly number[]): number[] => (o ? v.map((x, k) => x - o[k]!) : [...v]);
  acc.aabb(at(b.min), at(b.max));
  const arr = acc.arrays();
  return { id, name, ...arr, color: STOCK_COLOR, group: '공작물', doubleSided: true, ...(o ? { origin: o } : {}) };
}

// ───────────────────────── MPR ─────────────────────────

export interface MprSceneOptions {
  /** 원호를 나눌 최대 각도(라디안, 기본 5도) */
  arcAngle?: number;
  /** 꺼진 가공(??=0, EN=0)도 그릴지(기본 false) */
  disabled?: boolean;
  /** 가공에 쓰이지 않은 윤곽도 얇은 선으로 그릴지(기본 true) */
  contours?: boolean;
  /** 주면 장면과 같은 묶음 id로 측정 붙잡기 표를 만들어 넘긴다(뷰어 앱 — 원호 중심·윤곽 요소 가운데 점) */
  onSnapTable?: (t: PanelSnapTable) => void;
}

/**
 * 판재 가공의 측정 붙잡기 표(mprToScene이 그린 것과 같은 묶음 id). 장면은 호를 짧은 선분으로 나누므로, 고른 선분이 속한
 * 윤곽 요소(직선·호)의 진짜 가운데 점과 호 중심을 찾을 수 있게 요소를 그대로 둔다.
 */
export interface PanelSnapTable {
  /** 늘 후보인 중심 xyz(윤곽·판 외곽선의 원호 중심, 원형 포켓 중심)와 점마다 그 묶음 id(같은 묶음 안 같은 자리는 하나) */
  centers: Float64Array;
  centerIds: string[];
  /**
   * `${선분 묶음 id}#${segmentIds 값}` → 그 윤곽의 요소들(9개씩: 시작 xyz, 끝 xyz, 호 중심 x·y, 중심각 — 직선은 중심각 0).
   * 윤곽 가공(mpr-op-번호, segmentIds = 가공 번호)과 가공 없는 윤곽(mpr-contours, segmentIds = 윤곽 번호)
   */
  paths: Map<string, Float64Array>;
  /**
   * 그물 id → 그 기둥 둘레(그물 윤곽선 Mesh3d.edges로 그린 위·아래 고리)의 호 요소(paths와 같은 9개씩 — 한 바퀴 원은 시작 = 끝,
   * 중심각 ±2π). 판 외곽선(mpr-board — PGI·XML), MPR 자유 형상 포켓의 윤곽, PGI·XML 둥근 사각·원형·경로 포켓(옆면 포함 — 17차),
   * 구멍 테두리(원기둥 위·아래 원 — 17차). 호가 있을 때만. 여기 둔 그물은 둘레의 호를 모두 둔다(나머지 윤곽선은 곧은 모서리)
   */
  outlines?: Map<string, Float64Array>;
  /**
   * 17차: 그물 id → 그 둘레 호의 평면(PLANE_AXES 번호 — 0 XY, 1 ZX, 2 YZ. 호 요소의 중심 두 값은 그 평면의 두 축)과 장면이 그 호를
   * 나눈 각(라디안 — 토막 하나가 도는 각). 없으면 XY 평면·판 장면의 나누기 각(5°)
   */
  outlineForms?: Map<string, OutlineForm>;
  /**
   * 19차: 윤곽선이 모두 곧은 그물 id — 직사각형 판(mpr-board), 상자 가공(홈·RD 없는 사각 포켓 — MeshAccum.aabb·box),
   * 호가 없는 기둥(각진 포켓·곧은 경로 포켓·호 없는 자유 형상 포켓). 측정 교차점 다듬기가 이 그물 윤곽선을 직선으로 보아,
   * 호(윤곽 경로·구멍 테두리·둥근 모서리)와 만나는 점을 원 위로 옮긴다. outlines에 둔 그물의 나머지 윤곽선도 곧다(따로 두지 않는다)
   */
  straight?: Set<string>;
}

/** 둘레 호의 평면과 나눈 각(PanelSnapTable.outlineForms) */
export interface OutlineForm {
  plane: number;
  step: number;
}

/** 붙잡기 표 모으기(mprToScene 안에서 장면과 같은 조건으로 부른다) */
class SnapTableBuilder {
  private readonly centers: number[] = [];
  private readonly centerIds: string[] = [];
  private readonly seen = new Set<string>();
  readonly paths = new Map<string, Float64Array>();

  center(id: string, x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    const key = `${id}|${Math.round(x * 1e6)}|${Math.round(y * 1e6)}|${Math.round(z * 1e6)}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.centers.push(x, y, z);
    this.centerIds.push(id);
  }

  /** 경로의 호 중심(호 높이 — 나선이면 시작·끝 가운데) */
  arcCenters(id: string, path: readonly PathPoint[], z?: number): void {
    for (let i = 1; i < path.length; i++) {
      const b = path[i]!;
      if (b.arc) this.center(id, b.arc.cx, b.arc.cy, z ?? (path[i - 1]!.z + b.z) / 2);
    }
  }

  /** 고른 선분 → 윤곽 요소, 그리고 그 호 중심 */
  path(id: string, segId: number, path: readonly PathPoint[]): void {
    const out: number[] = [];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      out.push(a.x, a.y, a.z, b.x, b.y, b.z, b.arc?.cx ?? 0, b.arc?.cy ?? 0, b.arc?.sweep ?? 0);
    }
    if (!out.length) return;
    const key = `${id}#${segId}`;
    const prev = this.paths.get(key);
    this.paths.set(key, prev ? Float64Array.from([...prev, ...out]) : Float64Array.from(out));
    this.arcCenters(id, path);
  }

  readonly outlines = new Map<string, Float64Array>();

  private addOutline(id: string, out: readonly number[]): void {
    if (!out.length) return;
    const prev = this.outlines.get(id);
    this.outlines.set(id, prev ? Float64Array.from([...prev, ...out]) : Float64Array.from(out));
  }

  /** 기둥 둘레(XY 평면 경로를 높이 zs마다 고리로 그린 그물 윤곽선)의 호 요소 — 측정이 그 모서리 위 점을 호 위로 다듬고 접선으로 잠근다 */
  outline(id: string, path: readonly PathPoint[], zs: readonly number[]): void {
    const out: number[] = [];
    for (const z of zs)
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!;
        const b = path[i]!;
        if (b.arc && b.arc.sweep) out.push(a.x, a.y, z, b.x, b.y, z, b.arc.cx, b.arc.cy, b.arc.sweep);
      }
    this.addOutline(id, out);
  }

  readonly forms = new Map<string, OutlineForm>();

  /** 둘레 호의 평면·나눈 각을 적는다(XY·5°면 적지 않는다). 그물마다 하나 — 이미 다른 것이 있으면 false(그 호는 넣지 않는다) */
  private form(id: string, plane: number, step: number): boolean {
    const f = this.forms.get(id);
    if (f) return f.plane === plane && f.step === step;
    if (this.outlines.has(id)) return plane === 0 && step === Math.PI / 36;
    if (plane !== 0 || step !== Math.PI / 36) this.forms.set(id, { plane, step });
    return true;
  }

  /**
   * 해석기가 준 기둥 둘레 호(PrismArcs — PGI·XML 둥근 사각·원형·경로 포켓, 옆면 포함): 들어가는 면의 고리와 깊이만큼 민 고리.
   * 미는 방향은 그 평면의 법선 축이어야 한다(호 중심이 두 고리에서 같다)
   */
  prismArcs(id: string, arcs: PrismArcs, dir: readonly number[], depth: number): void {
    const [a0, a1] = PLANE_AXES[arcs.plane] ?? PLANE_AXES[0]!;
    const e = arcs.elements;
    if (!e.length || dir[a0] || dir[a1] || !(arcs.step > 0) || !this.form(id, arcs.plane, arcs.step)) return;
    const out: number[] = [];
    for (const k of [0, depth])
      for (let i = 0; i + 9 <= e.length; i += 9)
        out.push(e[i]! + dir[0]! * k, e[i + 1]! + dir[1]! * k, e[i + 2]! + dir[2]! * k, e[i + 3]! + dir[0]! * k, e[i + 4]! + dir[1]! * k, e[i + 5]! + dir[2]! * k, e[i + 6]!, e[i + 7]!, e[i + 8]!);
    this.addOutline(id, out);
  }

  /**
   * 구멍 테두리(MeshAccum.cylinder가 그린 위·아래 원 — 둘레를 seg개 토막으로): 원마다 첫 꼭짓점(중심 + r·e1)에서 한 바퀴.
   * 축 방향 구멍만(수직 구멍은 XY, 옆면 구멍은 ZX·YZ 평면). 중심각의 부호는 꼭짓점이 도는 쪽(그 평면의 두 축으로 본 e1 × e2)
   */
  holeRims(id: string, holes: readonly MprHole[], r: number, seg: number): void {
    const out: number[] = [];
    let plane = -1;
    for (const h of holes) {
      const d = h.dir;
      const k = [0, 1, 2].find((i) => Math.abs(d[i]!) === 1 && !d[(i + 1) % 3] && !d[(i + 2) % 3]);
      if (k === undefined || !(r > 0)) continue;
      const pl = k === 2 ? 0 : k === 1 ? 1 : 2;
      if (plane < 0) plane = pl;
      if (pl !== plane) continue;
      const [a0, a1] = PLANE_AXES[pl]!;
      const [e1, e2] = cylinderAxes(d);
      const sweep = e1[a0]! * e2[a1]! - e1[a1]! * e2[a0]! > 0 ? 2 * Math.PI : -2 * Math.PI;
      const a = h.start;
      const b = [a[0] + d[0] * h.depth, a[1] + d[1] * h.depth, a[2] + d[2] * h.depth];
      for (const c of [a, b]) {
        const s = [c[0]! + r * e1[0]!, c[1]! + r * e1[1]!, c[2]! + r * e1[2]!];
        out.push(s[0]!, s[1]!, s[2]!, s[0]!, s[1]!, s[2]!, c[a0]!, c[a1]!, sweep);
      }
    }
    if (out.length && this.form(id, plane, (2 * Math.PI) / seg)) this.addOutline(id, out);
  }

  /** 원형 포켓(지름을 아는 기둥): 외곽선 꼭짓점의 가운데가 모두 반지름 안팎 1%면 그 자리(들어가는 면 위) */
  circlePocket(id: string, outline: readonly number[], diameter: number): void {
    const n = Math.floor(outline.length / 3);
    if (n < 6 || !(diameter > 0)) return;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let i = 0; i < n; i++) {
      x += outline[i * 3]!;
      y += outline[i * 3 + 1]!;
      z += outline[i * 3 + 2]!;
    }
    x /= n;
    y /= n;
    z /= n;
    const r = diameter / 2;
    for (let i = 0; i < n; i++) if (Math.abs(Math.hypot(outline[i * 3]! - x, outline[i * 3 + 1]! - y, outline[i * 3 + 2]! - z) - r) > r * 0.01) return;
    this.center(id, x, y, z);
  }

  /** 윤곽선이 모두 곧은 그물(PanelSnapTable.straight) */
  private readonly straightIds = new Set<string>();

  straight(id: string): void {
    this.straightIds.add(id);
  }

  table(): PanelSnapTable {
    const forms = new Map([...this.forms].filter(([id]) => this.outlines.has(id)));
    return {
      centers: Float64Array.from(this.centers),
      centerIds: this.centerIds.slice(),
      paths: this.paths,
      ...(this.outlines.size ? { outlines: this.outlines } : {}),
      ...(forms.size ? { outlineForms: forms } : {}),
      ...(this.straightIds.size ? { straight: this.straightIds } : {}),
    };
  }
}

const BOARD_COLOR: Rgba = [0.86, 0.74, 0.55, 0.35];
const DRILL_V_COLOR: Rgba = [0.75, 0.2, 0.15, 1];
const DRILL_H_COLOR: Rgba = [0.15, 0.35, 0.8, 1];
const GROOVE_COLOR: Rgba = [0.2, 0.6, 0.3, 0.85];
const POCKET_COLOR: Rgba = [0.55, 0.3, 0.7, 0.75];
const CONTOUR_COLOR: Rgba = [0.5, 0.5, 0.5, 1];
const EDGE_COLOR: Rgba = [0.05, 0.6, 0.58, 1];
/** 판 면으로 들어가는 방향 */
const FACE_DIR: Record<PanelFace, readonly [number, number, number]> = { top: [0, 0, -1], bottom: [0, 0, 1], left: [1, 0, 0], right: [-1, 0, 0], front: [0, 1, 0], back: [0, -1, 0] };

/** 판재 가공 모델(MPR·PGI·XML)을 장면으로 */
export function mprToScene(part: MprPart, opts: MprSceneOptions = {}): Scene3d {
  const maxAngle = opts.arcAngle ?? Math.PI / 36;
  const meshes: Mesh3d[] = [];
  const lines: LineSet3d[] = [];
  const points: PointSet3d[] = [];
  const box = emptyBox();
  const wp = part.workpiece;
  // 578차: 머리가 적은 판 재료(MPR 머리의 …MATERIAL, PGI material, KDT XML …Material — 글 그대로)
  const material = Object.entries(part.header).find(([k, v]) => /material$/i.test(k) && v.trim())?.[1].trim();
  const snap = opts.onSnapTable ? new SnapTableBuilder() : null;
  if (wp) {
    const acc = new MeshAccum();
    if (wp.outline && wp.outline.length > 2) {
      snap?.arcCenters('mpr-board', wp.outline, wp.thickness);
      // 위·아래 고리(그물 윤곽선)의 호 — 측정이 판 외곽선 호 위 점을 다듬고 접선으로 잠근다
      snap?.outline('mpr-board', wp.outline, [wp.thickness, 0]);
      // 직사각형이 아닌 판(PGI·XML 외곽선): 윗면 외곽선을 두께만큼 아래로 민 기둥
      const seg: number[] = [];
      tessellatePath(wp.outline.map((q) => ({ ...q, z: wp.thickness })), maxAngle, seg);
      const ring = seg.slice(0, 3);
      for (let i = 3; i < seg.length; i += 6) ring.push(seg[i]!, seg[i + 1]!, seg[i + 2]!);
      acc.prism(ring, [0, 0, -1], wp.thickness);
      for (let i = 0; i < ring.length; i += 3) extendBox(box, ring[i]!, ring[i + 1]!, 0);
    }
    if (acc.isEmpty()) {
      acc.aabb([0, 0, 0], [wp.length, wp.width, wp.thickness]);
      snap?.straight('mpr-board');
    }
    meshes.push({ id: 'mpr-board', name: `판 ${fmt(wp.length, part.units)}×${fmt(wp.width, part.units)}×${fmt(wp.thickness, part.units)}`, ...acc.arrays(), color: BOARD_COLOR, group: '공작물', doubleSided: true });
    extendBox(box, 0, 0, 0);
    extendBox(box, wp.length, wp.width, wp.thickness);
  }
  const colors = new Map<number, Rgba>();
  const toolColor = (t: number | undefined): Rgba => {
    const k = t ?? -1;
    let c = colors.get(k);
    if (!c) {
      c = TOOL_COLORS[colors.size % TOOL_COLORS.length]!;
      colors.set(k, c);
    }
    return c;
  };
  const usedContours = new Set<number>();
  const centers: number[] = [];
  const centerIds: number[] = [];
  const others: number[] = [];
  const otherIds: number[] = [];
  /** 포켓·홈 그물 id → 뚜껑(들어가는 판 면 자리의 끝면) 삼각형 구간 — meta.lids */
  const lids: Record<string, TriRange> = {};
  part.operations.forEach((op, oi) => {
    if (!op.enabled && !opts.disabled) return;
    const group = op.enabled ? opGroup(op.kind) : '꺼진 가공';
    switch (op.kind) {
      case 'drillV':
      case 'drillH': {
        if (!op.holes.length) return;
        if (!(op.diameter > 0)) {
          // 554차: 지름(DU) 대신 공구 번호로 뚫는 구멍(drillByTool)은 지름을 몰라 원기둥 대신 구멍 축(들어가는 점 → 깊이)을 선으로, 들어가는 점을 구멍 중심으로 —
          // 전에는 지름 0 구멍처럼 통째로 빠졌다. 공구 번호도 없는 지름 0은 그대로 그리지 않는다(알림은 해석기)
          if (!drillByTool(op)) return;
          const seg: number[] = [];
          for (const h of op.holes) {
            const [x, y, z] = h.start;
            centers.push(x, y, z);
            centerIds.push(oi);
            extendBox(box, x, y, z);
            if (!(h.depth > 0)) continue;
            const e = [x + h.dir[0] * h.depth, y + h.dir[1] * h.depth, z + h.dir[2] * h.depth] as const;
            seg.push(x, y, z, e[0], e[1], e[2]);
            extendBox(box, e[0], e[1], e[2]);
          }
          if (seg.length)
            lines.push({
              id: `mpr-op-${oi}`,
              name: op.label,
              positions: new Float32Array(seg),
              color: op.kind === 'drillV' ? DRILL_V_COLOR : DRILL_H_COLOR,
              group,
              segmentIds: new Uint32Array(seg.length / 6).fill(oi),
              width: 2,
            });
          return;
        }
        const acc = new MeshAccum();
        const r = op.diameter / 2;
        const seg = Math.max(12, Math.min(32, Math.round(op.diameter * 2)));
        // 구멍 테두리(위·아래 원) — 측정이 그 위 점을 원 위로 다듬고 접선으로 잠근다
        snap?.holeRims(`mpr-op-${oi}`, op.holes, r, seg);
        for (const hole of op.holes) {
          acc.cylinder(hole.start, hole.dir, hole.depth, r, seg, true);
          centers.push(hole.start[0]!, hole.start[1]!, hole.start[2]!);
          centerIds.push(oi);
          for (const q of [hole.start, [hole.start[0]! + hole.dir[0]! * hole.depth, hole.start[1]! + hole.dir[1]! * hole.depth, hole.start[2]! + hole.dir[2]! * hole.depth]])
            extendBox(box, q[0]!, q[1]!, q[2]!);
        }
        meshes.push({
          id: `mpr-op-${oi}`,
          // PGI·XML 이름에는 지름·깊이가 이미 들어 있다
          name: op.face ? op.label : `${op.label} Ø${fmt(op.diameter, part.units)} 깊이 ${fmt(op.depth, part.units)}`,
          ...acc.arrays(),
          color: op.kind === 'drillV' ? DRILL_V_COLOR : DRILL_H_COLOR,
          group,
        });
        return;
      }
      case 'groove':
      case 'pocket': {
        if (op.contour !== undefined) usedContours.add(op.contour);
        if (op.prism) {
          const pr = op.prism;
          const acc = new MeshAccum();
          acc.prism(pr.outline, pr.dir, pr.depth);
          if (acc.isEmpty()) return;
          if (snap) {
            // MPR 자유 형상 포켓은 윤곽의 호 중심(포켓 면 높이), 지름을 아는 원형 포켓(PGI·XML)은 외곽선 가운데
            const c = op.contour !== undefined ? part.contours.find((k) => k.id === op.contour) : undefined;
            if (c) snap.arcCenters(`mpr-op-${oi}`, c.elements, pr.outline[2]);
            else if (op.kind === 'pocket' && op.diameter) snap.circlePocket(`mpr-op-${oi}`, pr.outline, op.diameter);
            // 둘레 위·아래 고리(그물 윤곽선)의 호: 해석기가 준 호(PGI·XML 둥근 사각·원형·경로 포켓 — 옆면도), 아니면 윤곽의 호(윗면·아랫면에서 판 것만)
            if (pr.arcs) snap.prismArcs(`mpr-op-${oi}`, pr.arcs, pr.dir, pr.depth);
            else if (c && !pr.dir[0] && !pr.dir[1]) snap.outline(`mpr-op-${oi}`, c.elements, [pr.outline[2]!, pr.outline[2]! + pr.dir[2] * pr.depth]);
            // 호가 하나도 없는 기둥(각진 포켓·곧은 경로 포켓·호 없는 자유 형상 포켓)은 윤곽선이 모두 곧다
            if (!pr.arcs?.elements.length && !c?.elements.some((e) => e.arc?.sweep)) snap.straight(`mpr-op-${oi}`);
          }
          meshes.push({ id: `mpr-op-${oi}`, name: op.label, ...acc.arrays(), color: op.kind === 'groove' ? GROOVE_COLOR : POCKET_COLOR, group, doubleSided: true });
          // 뚜껑 = 다각형 쪽(들어가는 면 위 — 해석기는 외곽선을 들어가는 면에 두고 dir로 판 안쪽으로 민다)
          if (acc.caps) lids[`mpr-op-${oi}`] = acc.caps[0];
          for (let i = 0; i + 2 < pr.outline.length; i += 3)
            for (const k of [0, pr.depth])
              extendBox(box, pr.outline[i]! + pr.dir[0] * k, pr.outline[i + 1]! + pr.dir[1] * k, pr.outline[i + 2]! + pr.dir[2] * k);
          return;
        }
        if (!op.box) return;
        const acc = new MeshAccum();
        acc.box(op.box.origin, op.box.u, op.box.v, op.box.w);
        snap?.straight(`mpr-op-${oi}`);
        meshes.push({
          id: `mpr-op-${oi}`,
          name: op.label,
          ...acc.arrays(),
          color: op.kind === 'groove' ? GROOVE_COLOR : POCKET_COLOR,
          group,
          doubleSided: true,
        });
        // 뚜껑 = 들어가는 면 쪽 끝면: w가 판 안쪽(들어가는 방향)이면 원점 쪽 면(PGI·XML 톱 홈 — 원점이 면 위), 아니면 +w 면(MPR — 원점이 바닥)
        if (acc.caps) {
          const into = FACE_DIR[op.face ?? 'top'];
          const w = op.box.w;
          lids[`mpr-op-${oi}`] = acc.caps[w[0]! * into[0] + w[1]! * into[1] + w[2]! * into[2] > 0 ? 0 : 1];
        }
        const o = op.box.origin;
        for (const [a, b, c] of [
          [0, 0, 0],
          [1, 1, 1],
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [1, 1, 0],
          [0, 1, 1],
          [1, 0, 1],
        ] as const)
          extendBox(
            box,
            o[0]! + a * op.box.u[0]! + b * op.box.v[0]! + c * op.box.w[0]!,
            o[1]! + a * op.box.u[1]! + b * op.box.v[1]! + c * op.box.w[1]!,
            o[2]! + a * op.box.u[2]! + b * op.box.v[2]! + c * op.box.w[2]!,
          );
        return;
      }
      case 'contour': {
        if (op.contour !== undefined) usedContours.add(op.contour);
        const path = op.path;
        if (!path || path.length < 2) return;
        const seg: number[] = [];
        tessellatePath(path, maxAngle, seg);
        for (let i = 0; i < seg.length; i += 3) extendBox(box, seg[i]!, seg[i + 1]!, seg[i + 2]!);
        // 시작의 깊이 표시(들어가는 면에서 경로까지 선. 면을 모르면(MPR) 윗면에서)
        if (op.face && op.depth !== undefined && op.depth > 0) {
          const d = FACE_DIR[op.face];
          const s0 = path[0]!;
          seg.push(s0.x - d[0] * op.depth, s0.y - d[1] * op.depth, s0.z - d[2] * op.depth, s0.x, s0.y, s0.z);
        } else if (wp) {
          const top = wp.thickness;
          const sx = path[0]!.x;
          const sy = path[0]!.y;
          const sz = path[0]!.z;
          if (sz < top) seg.push(sx, sy, top, sx, sy, sz);
        }
        const ids = new Uint32Array(seg.length / 6).fill(oi);
        lines.push({ id: `mpr-op-${oi}`, name: op.label, positions: new Float32Array(seg), color: toolColor(op.tool), group, segmentIds: ids, width: 2 });
        snap?.path(`mpr-op-${oi}`, oi, path);
        return;
      }
      case 'edge': {
        if (op.contour !== undefined) usedContours.add(op.contour);
        const seg = edgeBandSegments(op, wp);
        if (!seg.length) return;
        for (let i = 0; i < seg.length; i += 3) extendBox(box, seg[i]!, seg[i + 1]!, seg[i + 2]!);
        lines.push({ id: `mpr-op-${oi}`, name: op.label, positions: new Float32Array(seg), color: EDGE_COLOR, group, segmentIds: new Uint32Array(seg.length / 6).fill(oi), width: 3 });
        return;
      }
      case 'other':
        // 모르는 매크로: 위치만 점으로(묶음 '기타 가공(위치)')
        if (op.at) {
          others.push(op.at[0], op.at[1], op.at[2]);
          otherIds.push(oi);
          extendBox(box, op.at[0], op.at[1], op.at[2]);
        }
        return;
      default:
        return;
    }
  });
  if (opts.contours !== false) {
    const seg: number[] = [];
    const ids: number[] = [];
    for (const c of part.contours) {
      if (usedContours.has(c.id) || c.elements.length < 2) continue;
      const before = seg.length;
      tessellatePath(c.elements, maxAngle, seg);
      for (let i = before; i < seg.length; i += 6) ids.push(c.id);
      snap?.path('mpr-contours', c.id, c.elements);
      for (let i = before; i < seg.length; i += 3) extendBox(box, seg[i]!, seg[i + 1]!, seg[i + 2]!);
    }
    if (seg.length) lines.push({ id: 'mpr-contours', name: '윤곽(가공 없음)', positions: new Float32Array(seg), color: CONTOUR_COLOR, dashed: true, group: '윤곽', segmentIds: new Uint32Array(ids) });
  }
  if (centers.length)
    points.push({ id: 'mpr-hole-centers', name: '구멍 중심', positions: new Float32Array(centers), color: [0.1, 0.1, 0.1, 1], size: 4, group: '구멍', pointIds: new Uint32Array(centerIds) });
  if (others.length)
    points.push({ id: 'mpr-other-pos', name: '지원하지 않는 가공 위치', positions: new Float32Array(others), color: [0.95, 0.6, 0.1, 1], size: 7, group: '기타 가공(위치)', pointIds: new Uint32Array(otherIds) });
  const scene: Scene3d = {
    name: part.name,
    units: part.units,
    meshes,
    lines,
    points,
    warnings: part.warnings.slice(),
    meta: {
      kind: 'mpr',
      format: part.format,
      version: part.version,
      units: part.units,
      workpiece: wp,
      ...(material ? { material } : {}),
      lineCount: part.lines.length,
      tools: [...new Set(part.operations.map((o) => o.tool).filter((t): t is number => t !== undefined))].map((t) => ({ number: t, color: toolColor(t) })),
      operations: part.operations.map((o, i) => ({
        index: i,
        kind: o.kind,
        macroId: o.macroId,
        macro: o.macro,
        label: o.label,
        line: o.line,
        enabled: o.enabled,
        tool: o.tool,
        diameter: 'diameter' in o ? o.diameter : undefined,
        depth: 'depth' in o ? o.depth : undefined,
        holeCount: 'holes' in o ? o.holes.length : undefined,
        // 573차: MPR 가공 이름은 파일 글이라 옆면·아랫면 구멍이 어느 면의 것인지 없었다(PGI·XML은 앱이 지은 이름에 이미 있다)
        ...(part.format === 'mpr' ? sideOf(o) : o.face ? { face: o.face } : {}),
        // 564차: MPR 가공 이름은 파일 글이라 홈 폭·포켓 크기가 어디에도 없었다. 578차: PGI·XML도(이름에는 있지만 작업 시트와 가공 표 CSV의 크기 칸이 비었다)
        ...((o.kind === 'groove' || o.kind === 'pocket') && !o.diameter ? { width: o.width, length: o.length } : {}),
        // 565차: 판을 뚫는 가공(세 형식이 같은 잣대 — 전에는 판 두께 18에 「깊이 23」만 보였다)과 윤곽 길이
        ...(passesBoard(o, wp?.thickness ?? 0) ? { through: true } : {}),
        ...(o.kind === 'contour' && o.path ? { length: pathLength(o.path) } : {}),
        ...(o.kind === 'edge' && o.thickness !== undefined ? { thickness: o.thickness } : {}),
      })),
      contourCount: part.contours.length,
      variables: part.variables.map((v) => ({ name: v.name, value: v.value, expr: v.expr, comment: v.comment })),
      stats: part.stats,
      // 포켓·홈 그물의 뚜껑 삼각형 구간(그물 id별): 앱이 판 너머 고르기에서 뚜껑만 지나가게 한다(그림과는 상관없다)
      ...(Object.keys(lids).length ? { lids } : {}),
    },
  };
  const bb = boxOf(box);
  if (bb) scene.bounds = bb;
  if (snap) opts.onSnapTable!(snap.table());
  return scene;
}

/** 573차: MPR 가공이 들어가는 면이 윗면이 아니면 그 이름(구멍은 나아가는 쪽으로) */
function sideOf(o: MprOperation): { side?: string } {
  const d = 'holes' in o ? o.holes[0]?.dir : undefined;
  if (o.face === 'bottom' || (d && d[2] > 0)) return { side: '아랫면' };
  if (!d || (!d[0] && !d[1])) return {};
  return { side: d[0] ? (d[0] > 0 ? '왼쪽면' : '오른쪽면') : d[1] > 0 ? '앞면' : '뒷면' };
}

/** 판을 뚫는 가공인지: 구멍은 해석기가 본 대로(벽까지의 거리), 윗면·아랫면의 홈·포켓·윤곽은 깊이가 판 두께 이상 */
function passesBoard(o: MprOperation, thickness: number): boolean {
  if ('through' in o) return o.through;
  const broad = !('face' in o) || o.face === undefined || o.face === 'top' || o.face === 'bottom';
  return broad && thickness > 0 && 'depth' in o && o.depth !== undefined && o.depth >= thickness - 1e-9;
}

/** 경로 길이(호는 반지름 × 중심각, 높이가 바뀌면 나선) */
function pathLength(path: readonly PathPoint[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const flat = b.arc ? Math.hypot(b.x - b.arc.cx, b.y - b.arc.cy) * Math.abs(b.arc.sweep) : Math.hypot(b.x - a.x, b.y - a.y);
    sum += Math.hypot(flat, b.z - a.z);
  }
  return sum;
}

function opGroup(kind: string): string {
  switch (kind) {
    case 'drillV':
      return '수직 구멍';
    case 'drillH':
      return '수평 구멍';
    case 'contour':
      return '윤곽 가공';
    case 'groove':
      return '홈';
    case 'pocket':
      return '포켓';
    case 'edge':
      return '엣지 밴딩';
    default:
      return '기타';
  }
}

/**
 * 엣지 밴딩 띠의 테두리 선분(xyz 쌍): 구간을 띠 쪽으로 두께만큼 띄운 꺾은선을 판 아랫면(Z 0)·윗면(두께) 높이에 긋고 양 끝을 세로로 잇는다.
 * 판을 모르면 윤곽 높이에 한 줄. 꺾이는 점은 앞뒤 조각의 법선을 더한 쪽으로(모서리에서 띠가 벌어지지 않게)
 */
export function edgeBandSegments(op: MprEdgeOp, wp: MprWorkpiece | undefined): number[] {
  const path = op.path;
  if (!path || path.length < 2) return [];
  const pts = pathPolyline(path).filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1]![0], q[1] - a[i - 1]![1]) > 1e-9);
  if (pts.length < 2) return [];
  const off = (op.thickness ?? 0) * (op.side ?? 1);
  const normals = pts.slice(1).map((b, i) => {
    const a = pts[i]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] as const;
  });
  const ring = pts.map((q, i) => {
    const n0 = normals[Math.max(0, i - 1)]!;
    const n1 = normals[Math.min(normals.length - 1, i)]!;
    let mx = n0[0] + n1[0];
    let my = n0[1] + n1[1];
    const ml = Math.hypot(mx, my);
    if (ml < 1e-9) {
      mx = n1[0];
      my = n1[1];
    } else {
      // 꺾인 점: 두 변에서 같은 거리(off)가 되게 늘린다(아주 뾰족하면 4배까지)
      const k = Math.min(4, 1 / Math.max(0.25, (mx * n1[0] + my * n1[1]) / ml));
      mx = (mx / ml) * k;
      my = (my / ml) * k;
    }
    return [q[0] + mx * off, q[1] + my * off] as const;
  });
  const out: number[] = [];
  const levels = wp && wp.thickness > 0 ? [0, wp.thickness] : [path[0]!.z];
  for (const z of levels) for (let i = 1; i < ring.length; i++) out.push(ring[i - 1]![0], ring[i - 1]![1], z, ring[i]![0], ring[i]![1], z);
  if (levels.length === 2)
    for (const q of [ring[0]!, ring[ring.length - 1]!]) out.push(q[0], q[1], levels[0]!, q[0], q[1], levels[1]!);
  return out;
}

/** 이름에 넣는 길이(mm 셋째·인치 넷째 자리 — 564차, 화면 글 fmtNum과 같게) */
function fmt(v: number, units?: string): string {
  const k = units === 'inch' ? 10000 : 1000;
  return String(Math.round(v * k) / k);
}

/** 윤곽 점열(선·호)을 선분 쌍으로 */
export function tessellatePath(path: readonly PathPoint[], maxAngle: number, out: number[]): void {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    if (!b.arc) {
      out.push(a.x, a.y, a.z, b.x, b.y, b.z);
      continue;
    }
    const { cx, cy, sweep } = b.arc;
    const r0 = Math.hypot(a.x - cx, a.y - cy);
    const r1 = Math.hypot(b.x - cx, b.y - cy);
    const t0 = Math.atan2(a.y - cy, a.x - cx);
    const n = Math.max(1, Math.min(2048, Math.ceil(Math.abs(sweep) / maxAngle - 1e-9)));
    let px = a.x;
    let py = a.y;
    let pz = a.z;
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      const t = t0 + sweep * f;
      const r = r0 + (r1 - r0) * f;
      const qx = k === n ? b.x : cx + r * Math.cos(t);
      const qy = k === n ? b.y : cy + r * Math.sin(t);
      const qz = a.z + (b.z - a.z) * f;
      out.push(px, py, pz, qx, qy, qz);
      px = qx;
      py = qy;
      pz = qz;
    }
  }
}
