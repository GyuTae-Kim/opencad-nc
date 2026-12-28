/**
 * 깎기 시뮬레이션 준비(순수 함수 — 화면 모듈과 시험이 쓴다): 3축으로 시뮬레이션할 수 있는지, 소재 기본값, 격자 크기, 공구 표.
 *
 * 3축(공구 방향 Z)이 아닌 프로그램은 그리지 않고 까닭을 알린다: 선반, 공구 축이 X·Y인 Heidenhain TOOL CALL, 회전축(A·B·C)만 돌고 좌표계가 따라가지 않는 프로그램.
 * 581차: 기울인 작업 평면·공구 끝점 제어(G68.2·G43.4·TRAORI·CYCLE800·PLANE·M128 …)가 든 프로그램은 이동마다의 표시(FLAG_TOOL_TILT·FLAG_OFF_WORK —
 * emitter.ts setPose)로 갈라 똑바로 선 이동만 깎고, 깎지 않은 이동은 세어 알린다(cutSplit). 전에는 그 낱말이 하나라도 있으면 통째로 깎지 않았다. 글에서 찾는 낱말은 이제 까닭을 말할 때만 쓴다.
 * 582차: 회전축을 돌려 세운 면과 공구를 맞춘 기울인 평면은 면 하나를 골라 깎는다(face.ts) — 깎을 수 있는 면이 하나라도 있으면 막지 않는다.
 * 판재 형식(MPR·PGI·XML)은 해석 워커가 만든 재료(src/sim/panel.ts)로 윗면 가공만 시뮬레이션한다 — 재료가 없거나 윗면 가공이 없으면 알린다.
 */
import { arcExtend, arcPoints, boxOf, emptyBox, extendBox } from '../bounds';
import { FLAG_MACHINE_EST, FLAG_OFF_WORK, FLAG_START_EST, FLAG_TOOL_TILT, MOVE_ARC, MOVE_FEED, MOVE_RAPID, type NcDirs, type NcFaces, type NcTool } from '../model';
import { tiltedCuts } from '../tooldir';
import { faceRows, toFacePoint } from './face';
import type { PanelSimSource } from './panel';
import type { SimHits } from './protocol';
import { bodySeen, resolveTool, fileTool, toolBodies, toolHintsFromSource, type SimToolRow, type SimToolTable } from './tool';

export type SimBlockCode = 'panel' | 'panel-none' | 'lathe' | 'rotary' | 'tilt' | 'vector' | 'tool-axis' | 'no-cut';

/** 시뮬레이션하지 않는 까닭 */
export interface SimBlock {
  code: SimBlockCode;
  /** 찾은 낱말(G68.2·PLANE 등 — 파일 자료) */
  token?: string;
  /** 찾은 줄(0부터, 모르면 -1) */
  line: number;
  /** 578차: 벡터로 적은 방향으로 공구가 기운 절삭 이동 수(있을 때만) */
  tilted?: number;
}

/** 까닭 → 화면 글(사전에 같은 글이 있다) */
export const SIM_BLOCK_TEXT: Record<SimBlockCode, string> = {
  panel: '판재 파일의 시뮬레이션 자료가 없습니다(파일을 다시 열어 보십시오).',
  'panel-none': '판 윗면에서 위→아래로 깎는 가공이 없어 시뮬레이션할 것이 없습니다.',
  // 614차: 깎기 탭은 회전체로 깎는다(turn-ui.ts). 이 까닭은 깎은 모양끼리 견줄 때만 나온다
  lathe: '선반 프로그램의 깎은 모양은 견주지 않습니다.',
  rotary: '회전축(A·B·C)이 함께 돌거나 어느 면인지 모르는 이동으로만 깎아 시뮬레이션하지 않습니다(4·5축).',
  tilt: '기울인 작업 평면·공구 끝점 제어(5축)로 깎지만 공구가 어느 방향으로 멈춰 있는지 몰라 시뮬레이션하지 않습니다.',
  vector: '공구 방향이 계속 바뀌거나 방향을 모르는 이동으로만 깎아 시뮬레이션하지 않습니다.',
  'tool-axis': '공구 축이 Z가 아닌 공구 호출이 있어 시뮬레이션하지 않습니다.',
  'no-cut': '절삭 이동(이송·원호·드릴)이 없어 시뮬레이션할 것이 없습니다.',
};

/** 주석을 같은 길이의 빈칸으로(줄 위치를 지킨다) */
export function blankComments(text: string, semicolon = true): string {
  let out = text.replace(/\([^()\n]*\)/g, (m) => ' '.repeat(m.length));
  if (semicolon) out = out.replace(/;[^\n]*/g, (m) => ' '.repeat(m.length));
  return out;
}

const GCODE_TILT = /\b((?:G68\.[234]|G268|G43\.[45]|G53\.[16])(?![\d.])|TRAORI\b|CYCLE800\b|A?ROT\s+[XY](?=\s*=?\s*[-+.\d]))/i;
const HEID_TILT = /\b(PLANE\s+(?!RESET\b)[A-Z]+|CYCL\s+DEF\s+19|M128|FUNCTION\s+TCPM)\b/i;
const HEID_AXIS = /\bTOOL\s+CALL\b(?:\s+(?:\d+(?:\.\d+)?|"[^"\n]*"|'[^'\n]*'|[A-Z_][\w.]*))?\s+([XY])\b/i;
const HEID_ISO_AXIS = /^\s*\/?\s*N?\d*\s*\/?\s*T\d+\s+(G1[89])\b/im;

function lineOf(text: string, index: number): number {
  let n = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < index; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

/** 3축으로 깎지 않는 이동의 표시 */
const SKIP = FLAG_TOOL_TILT | FLAG_OFF_WORK;

/** 깎지 않은 절삭 이동(581차) */
export interface SimSkip {
  count: number;
  /** 처음 이동과 그 줄 */
  move: number;
  line: number;
}

/** 절삭 이동을 셋으로: 똑바로 선 공구로 깎는 것 · 기울었거나 방향을 모르는 것(좌표는 공작물의 것) · 좌표가 공작물의 것이 아닌 것. first = 처음으로 깎지 않는 이동(없으면 -1) */
export function cutSplit(m: SimMoveData): { up: number; tilt: number; off: number; first: number } {
  const out = { up: 0, tilt: 0, off: 0, first: -1 };
  for (let i = 0; i < m.count; i++) {
    const f = m.flags[i]!;
    if (m.kind[i] === MOVE_RAPID || f & FLAG_MACHINE_EST) continue;
    if (!(f & SKIP)) out.up++;
    else {
      if (f & FLAG_OFF_WORK) out.off++;
      else out.tilt++;
      if (out.first < 0) out.first = i;
    }
  }
  return out;
}

/** 표시 without가 없는 절삭 이동의 범위(호는 지나는 자리까지 — emitter.ts의 feedBounds와 같은 셈). 582차: back을 주면 그 면의 좌표로(호는 5도씩 나눈 점으로) */
export function cutBox(m: SimMoveData & { arc: ArrayLike<number> }, arcs: { center: Float64Array; plane: ArrayLike<number>; sweep: ArrayLike<number> }, without: number, back?: Float64Array | null): SimBox | null {
  const b = emptyBox();
  const q = [0, 0, 0];
  const put = (x: number, y: number, z: number): void => {
    if (back) toFacePoint(back, x, y, z, q);
    if (back) extendBox(b, q[0]!, q[1]!, q[2]!);
    else extendBox(b, x, y, z);
  };
  const at = (i: number): Float64Array => m.points.subarray(i * 3, i * 3 + 3);
  for (let i = 0; i < m.count; i++) {
    const f = m.flags[i]!;
    if (m.kind[i] === MOVE_RAPID || f & (FLAG_MACHINE_EST | without)) continue;
    const e = at(i + 1);
    const s = f & FLAG_START_EST ? e : at(i);
    const a = m.arc[i]!;
    const arc = m.kind[i] === MOVE_ARC && a >= 0 && s !== e;
    if (arc && !back) arcExtend(s, e, arcs.center.subarray(a * 3, a * 3 + 3), arcs.plane[a]!, arcs.sweep[a]!, b);
    else for (const p of [s, e]) put(p[0]!, p[1]!, p[2]!);
    if (arc && back) {
      const pts: number[] = [];
      arcPoints(Array.from(s), Array.from(e), Array.from(arcs.center.subarray(a * 3, a * 3 + 3)), arcs.plane[a]!, arcs.sweep[a]!, Math.PI / 36, pts);
      for (let k = 0; k < pts.length; k += 3) put(pts[k]!, pts[k + 1]!, pts[k + 2]!);
    }
  }
  const box = boxOf(b);
  return box ? { min: [box.min[0], box.min[1], box.min[2]], max: [box.max[0], box.max[1], box.max[2]] } : null;
}

/**
 * 시뮬레이션할 수 있는지(되면 null). text는 프로그램 글(없으면 글 검사를 건너뛴다).
 * 578차: 벡터로 적은 공구 방향(dirs)으로 기운 절삭 이동이 있으면 — TRAORI·M128을 다른 파일이나 기계 매크로가 켜는 프로그램은 똑바로 선 공구로 깎아 틀린 모양을 그렸다
 * 581차: 이동(moves)을 주면 이동마다의 표시로 가른다 — 똑바로 선 절삭이 하나라도 있으면 그것만 깎는다(나머지는 skippedCuts가 알린다).
 * 회전축만 돌고 좌표계가 따라가지 않는 프로그램(기운 것은 없고 자리를 모르는 절삭만 섞임)은 전처럼 통째로 하지 않는다: 돌린 뒤의 X·Y·Z가 0도에서 깎은 면 위에 겹쳐 그려지고,
 * 0도가 부품의 어느 면인지도 글로는 모른다(작업 좌표계마다 다를 수 있음). 부품 하나를 깎는 것처럼 보이면 안 된다
 * 582차: 면 기록(faces)을 주면 그런 프로그램도 면 하나를 골라 깎으므로, 절삭이 든 면이 하나도 없을 때만 막는다
 */
export function simBlocker(input: { kind: string; lathe: boolean; rotaryAxes: boolean; text: string | null; hasCut: boolean; dirs?: NcDirs; faces?: NcFaces; moves?: SimMoveData & { line: ArrayLike<number> } }): SimBlock | null {
  const { dirs, faces, moves } = input;
  const b = blocker(input);
  if (!moves || b?.code === 'panel' || b?.code === 'lathe') return b;
  const axis = input.kind === 'heidenhain' && input.text ? toolAxis(blankComments(input.text, true)) : null;
  if (axis) return axis;
  if (!input.hasCut) return { code: 'no-cut', line: -1 };
  const { up, tilt, first } = cutSplit(moves);
  if (faces ? faceRows(moves, faces).rows.length : first < 0 || (up && tilt)) return null;
  const line = moves.line[Math.max(0, first)]!;
  if (!tilt) return { code: 'rotary', line };
  const tilted = dirs ? tiltedCuts(dirs, moves).count : 0;
  return { ...(b?.token ? b : { code: b ? 'rotary' : 'vector', line }), ...(tilted ? { tilted } : {}) };
}

function toolAxis(t: string): SimBlock | null {
  const ax = HEID_AXIS.exec(t) ?? HEID_ISO_AXIS.exec(t);
  return ax && { code: 'tool-axis', token: ax[0].trim().replace(/\s+/g, ' ').toUpperCase(), line: lineOf(t, ax.index + (ax[0].length - ax[0].trimStart().length)) };
}

/** 글과 회전축 낱말로 본 까닭 */
function blocker(input: { kind: string; lathe: boolean; rotaryAxes: boolean; text: string | null; hasCut: boolean }): SimBlock | null {
  if (input.kind !== 'gcode' && input.kind !== 'heidenhain') return { code: 'panel', line: -1 };
  if (input.lathe) return { code: 'lathe', line: -1 };
  const heid = input.kind === 'heidenhain';
  if (input.rotaryAxes && !heid) return { code: 'rotary', line: -1 };
  if (input.text) {
    const t = blankComments(input.text, true);
    const tilt = (heid ? HEID_TILT : GCODE_TILT).exec(t);
    if (tilt) return { code: 'tilt', token: tilt[1]!.replace(/\s+/g, ' ').toUpperCase(), line: lineOf(t, tilt.index) };
    if (heid) {
      const ax = toolAxis(t);
      if (ax) return ax;
    }
  }
  // 578차: Heidenhain은 줄을 짚어 주는 위의 까닭(PLANE·M128)이 먼저다
  if (input.rotaryAxes) return { code: 'rotary', line: -1 };
  if (!input.hasCut) return { code: 'no-cut', line: -1 };
  return null;
}

/** 판재 파일을 시뮬레이션할 수 있는지(되면 null): 재료가 없으면 panel, 윗면에서 깎는 가공이 없으면 panel-none */
export function panelBlocker(src: PanelSimSource | null | undefined): SimBlock | null {
  if (!src) return { code: 'panel', line: -1 };
  if (!src.items.length) return { code: 'panel-none', line: -1 };
  return null;
}

/** 소재 상자 */
export interface SimBox {
  min: [number, number, number];
  max: [number, number, number];
}

/** 이동 자료(모델 꼴의 일부) */
export interface SimMoveData {
  count: number;
  kind: Uint8Array;
  points: Float64Array;
  flags: Uint16Array;
}

/**
 * 소재 기본값: 프로그램의 공작물(Heidenhain BLK FORM)이 있으면 그것, 없으면 절삭 범위(공구 중심)에서 추정 —
 * 옆은 가장 큰 공구 반지름 + 여유(2 mm·0.08 inch와 크기의 4% 가운데 큰 것), 윗면은 Z0 아래를 깎으면 Z0(작업 원점 = 소재 윗면,
 * 가장 흔한 약속), 아니면 가장 높은 수평 절삭 높이, 바닥은 가장 깊은 절삭보다 여유(2 mm와 깊이의 1/4 가운데 큰 것)만큼 아래.
 * 581차: 깎지 않는 기운 절삭이 섞였으면(upBounds) 옆과 바닥은 기운 절삭까지 담고(그 자리도 부품이다) 윗면은 똑바로 선 절삭으로만 정한다
 * 582차: 고른 면의 상자는 그 면의 좌표(back)로, 원점이 여럿인 면(z0 = 가장 높은 것)은 그 원점을 윗면으로 본다
 */
export function defaultStock(
  input: { stock?: SimBox | null; cutBounds?: SimBox | null; upBounds?: SimBox | null; units: 'mm' | 'inch'; moves?: SimMoveData; back?: Float64Array | null; z0?: number },
  maxToolRadius: number,
): SimBox | null {
  if (input.stock) return { min: [...input.stock.min] as SimBox['min'], max: [...input.stock.max] as SimBox['max'] };
  const cb = input.cutBounds;
  if (!cb) return null;
  const u = input.units === 'inch' ? 1 / 25.4 : 1;
  const w = cb.max[0] - cb.min[0];
  const l = cb.max[1] - cb.min[1];
  const pad = Math.max(0, maxToolRadius) + Math.max(2 * u, 0.04 * Math.max(w, l));
  const minZ = cb.min[2];
  const up = input.upBounds ?? cb;
  const z0 = input.z0 ?? 0;
  const { back } = input;
  let top: number;
  if (up.min[2] < z0 - 1e-9) top = z0;
  else {
    // 작업 원점이 소재 위가 아니면: 가장 높은 수평 절삭(XY로 움직이는 이송·원호) 높이
    top = up.max[2];
    const m = input.moves;
    if (m) {
      let best = -Infinity;
      const at = ends(m, back);
      for (let i = 0; i < m.count; i++) {
        const k = m.kind[i]!;
        if ((k !== MOVE_FEED && k !== MOVE_ARC) || m.flags[i]! & FLAG_MACHINE_EST) continue;
        const p = at(i);
        const za = p[2]!;
        if (Math.abs(p[5]! - za) > 1e-9 * Math.max(1, Math.abs(za))) continue;
        if (Math.hypot(p[3]! - p[0]!, p[4]! - p[1]!) <= 1e-9) continue;
        if (za > best) best = za;
      }
      if (Number.isFinite(best)) top = best;
    }
  }
  const depth = Math.max(0, top - minZ);
  const bottom = Math.min(minZ, top) - Math.max(2 * u, depth / 4);
  return { min: [cb.min[0] - pad, cb.min[1] - pad, bottom], max: [cb.max[0] + pad, cb.max[1] + pad, top] };
}

/** 이동의 두 끝 xyz xyz(back이 있으면 그 면의 좌표) — 돌려주는 배열은 다음 부름에 다시 쓴다 */
function ends(m: SimMoveData, back?: Float64Array | null): (i: number) => ArrayLike<number> {
  const w = new Float64Array(6);
  return (i) => {
    if (!back) for (let k = 0; k < 6; k++) w[k] = m.points[i * 3 + k]!;
    else for (const k of [0, 3]) toFacePoint(back, m.points[i * 3 + k]!, m.points[i * 3 + k + 1]!, m.points[i * 3 + k + 2]!, w, k);
    return w;
  };
}

/** 격자 해상도(긴 변 칸 수) 고르기 */
export type SimResolution = 'auto' | 256 | 512 | 1024 | 2048;
export const SIM_RESOLUTIONS: readonly SimResolution[] = ['auto', 256, 512, 1024, 2048];

/** 자동: 휴대폰(또는 메모리 2 GB 이하) 384, 메모리 4 GB 이하 512, 그 밖 1024 */
export function longCellsFor(r: SimResolution, phone: boolean, deviceMemory?: number): number {
  if (r !== 'auto') return r;
  if (phone || (deviceMemory !== undefined && deviceMemory <= 2)) return 384;
  if (deviceMemory !== undefined && deviceMemory <= 4) return 512;
  return 1024;
}

/**
 * 계산량 어림(살펴볼 마디 수 × 칸 넓이): 소재 윗면 아래로 내려가는 이동마다 기울어진 이동은 공구 원 넓이 + 지나간 띠,
 * 수평 이동은 띠, 수직 이동은 공구 원(같은 자리를 다시 지나는 수평 이동은 덩어리 건너뛰기로 거의 공짜라 띠만 센다)
 */
export function sweepArea(m: SimMoveData, radiusOf: (i: number) => number, top: number, back?: Float64Array | null): number {
  let area = 0;
  const at = ends(m, back);
  for (let i = 0; i < m.count; i++) {
    if (m.flags[i]! & FLAG_MACHINE_EST) continue;
    const p = at(i);
    const z0 = p[2]!;
    const z1 = p[5]!;
    if (Math.min(z0, z1) >= top) continue;
    const r = radiusOf(i);
    const l = Math.hypot(p[3]! - p[0]!, p[4]! - p[1]!);
    const dz = Math.abs(z1 - z0);
    area += 2 * r * l + (dz > 1e-9 ? Math.PI * r * r : 0);
  }
  return area;
}

/**
 * 자동 해상도의 긴 변 칸 수: 기기 기준(longCellsFor)에서 시작해, 어림 계산량(sweepArea / 칸 넓이)이 한도(넓은 화면 2억, 휴대폰 4천만 마디)를
 * 넘으면 칸을 키운다(256칸 아래로는 줄이지 않는다). 큰 3D 다듬기 프로그램이 몇십 초씩 걸리지 않게
 */
export function autoLongCells(base: number, longSide: number, area: number, phone: boolean): number {
  const budget = phone ? 4e7 : 2e8;
  if (!(area > 0) || !(longSide > 0)) return base;
  const cell = Math.sqrt(area / budget);
  const n = Math.floor(longSide / cell);
  return Math.max(Math.min(256, base), Math.min(base, n));
}

/** 절삭 이동이 있는지(기계 좌표 쪽 추정 이동은 빼고) */
export function hasCutMoves(m: SimMoveData): boolean {
  for (let i = 0; i < m.count; i++) {
    const k = m.kind[i]!;
    if (k !== 0 && !(m.flags[i]! & FLAG_MACHINE_EST)) return true;
  }
  return false;
}

/** 해석기가 이미 내는 급속 경고(가장 깊은 절삭보다 아래로 · 공작물 윗면보다 낮은 급속 수평 이동) */
const RAPID_WARNING = /^(?:급속 이동이 가장 깊은 절삭|공작물 윗면\()/;

/**
 * 급속 사건 → 줄마다 한 줄(가장 깊은 깊이, 처음 이동). 해석 경고에 이미 급속 경고가 있는 줄은 빼고 그 수를 센다(같은 줄을 두 번 알리지 않게).
 * 520차: 줄은 모두(전에는 200줄에서 자르고 「그 밖 N곳은 목록에 넣지 않았습니다」 — 화면이 나눠 그린다).
 * more는 워커가 객체 2,000개 뒤에 이어 보낸 사건(SimUpdate.moreEvents — 131차)이고 events 뒤 같은 차례로 센다.
 * 646차: 이동 -1은 첫 이동 앞의 급속이다. 그 줄은 entry가 말하고, 화면에서는 첫 이동을 고른다(그 이동이 거기서 떠난다)
 * 581차: doubt = 깎지 않은 첫 절삭 이동(611차: 다른 면도 함께 보면 어디를 깎는지 모르는 첫 절삭 이동). 그 뒤의 사건은 기운 공구가 이미 깎아 낸 살일 수 있어(모형 소재가 실제보다 크거나 같다) 따로(unsure) 준다
 * 647차: loose = 어림한 소재에서만 닿은 급속인가(guess.ts looseRapid). 소재의 크기를 넣어야 알 수 있어 따로(loose) 준다. 같은 줄의 다른 이동이 틀림없이 닿았으면 그 줄은 rows에만 있다
 */
export function rapidEventRows(
  events: readonly { move: number; depth: number }[],
  lineOfMove: ArrayLike<number>,
  warnItems: readonly { text: string; line: number; lines: readonly number[] }[],
  more?: { readonly move: ArrayLike<number>; readonly depth: ArrayLike<number> },
  doubt = Infinity,
  entry = -1,
  loose: (move: number) => boolean = () => false,
): Record<'rows' | 'unsure' | 'loose', { move: number; line: number; depth: number }[]> & { skipped: number } {
  const warned = new Set<number>();
  for (const w of warnItems) if (RAPID_WARNING.test(w.text)) for (const l of w.lines.length ? w.lines : [w.line]) warned.add(l);
  const byLine = new Map<number, { move: number; line: number; depth: number }>();
  const after: typeof byLine = new Map();
  const maybe: typeof byLine = new Map();
  const skipped = new Set<number>();
  const add = (at: number, depth: number): void => {
    const line = at < 0 ? entry : (lineOfMove[at] ?? -1);
    const move = Math.max(0, at);
    if (warned.has(line)) {
      skipped.add(line);
      return;
    }
    const to = move > doubt ? after : loose(at) ? maybe : byLine;
    const cur = to.get(line);
    if (cur) cur.depth = Math.max(cur.depth, depth);
    else to.set(line, { move, line, depth });
  };
  for (const e of events) add(e.move, e.depth);
  if (more) for (let i = 0; i < more.move.length; i++) add(more.move[i]!, more.depth[i]!);
  const rest = (l: typeof byLine, ...had: (typeof byLine)[]): { move: number; line: number; depth: number }[] => [...l.values()].filter((r) => !had.some((o) => o.has(r.line)));
  return { rows: [...byLine.values()], skipped: skipped.size, unsure: rest(after, byLine), loose: rest(maybe, byLine, after) };
}

/** 576차: 자루(0)·홀더(1)가 소재에 닿은 줄 — 같은 줄·공구·쪽은 한 줄로(처음 이동, 가장 깊은 깊이와 그 자리) */
export interface BodyHitRow {
  move: number;
  line: number;
  tool: number;
  part: 0 | 1;
  depth: number;
  at: [number, number, number];
}

/** 576차: 닿은 이동 → 줄(이동 차례). 581차: pick = 볼 이동 */
export function bodyHitRows(hits: SimHits | null, lineOfMove: ArrayLike<number>, toolOfMove: ArrayLike<number>, pick: (move: number) => boolean = () => true): BodyHitRow[] {
  const by = new Map<string, BodyHitRow>();
  for (let i = 0; i < (hits?.move.length ?? 0); i++) {
    const move = hits!.move[i]!;
    if (!pick(move)) continue;
    const part = hits!.part[i] as 0 | 1;
    const depth = hits!.depth[i]!;
    const at: BodyHitRow['at'] = [hits!.at[i * 3]!, hits!.at[i * 3 + 1]!, hits!.at[i * 3 + 2]!];
    const [line, tool] = [lineOfMove[move] ?? -1, toolOfMove[move] ?? -1];
    const key = `${line}/${tool}/${part}`;
    const cur = by.get(key);
    if (!cur) by.set(key, { move, line, tool, part, depth, at });
    else if (depth > cur.depth) Object.assign(cur, { depth, at });
  }
  return [...by.values()];
}

/** 576차: 자루·홀더마다 — 보는 공구 수, 치수가 없어 보지 않는 공구 수, 칸(cell)이 커서 보지 못하는 공구 수 */
export function bodyCoverage(rows: readonly SimToolRow[], cell: number): Record<'seen' | 'blank' | 'coarse', [number, number]> {
  const out = { seen: [0, 0], blank: [0, 0], coarse: [0, 0] } as Record<'seen' | 'blank' | 'coarse', [number, number]>;
  for (const r of rows) {
    const bodies = toolBodies(r.tool);
    for (const part of [0, 1] as const) {
      const b = bodies.find((x) => x.part === part);
      out[!b ? 'blank' : bodySeen(b.r, cell) ? 'seen' : 'coarse'][part]++;
    }
  }
  return out;
}

/** 이동이 쓰는 공구 번호(처음 나온 차례, -1 = 공구 없음) */
export function usedTools(tool: Int32Array, count: number): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = tool[i]!;
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

/**
 * 공구 표: 이동이 쓰는 공구마다 파일 값(지름·이름·주석 CR=)과 사용자 표를 합친 값.
 * 124차: 이름으로 부른 공구(Heidenhain TOOL CALL "이름"·Siemens T="이름")는 해석기가 그 파일에서 처음 나온 차례(100000, 100001, …)를 번호로 붙여
 * 번호 글 열쇠면 다른 파일의 다른 이름 공구가 같은 값을 이어받았다 — 사용자 표 열쇠를 이름('name:' 앞붙임 — 번호 글·판재 'panel:'과 섞이지 않게)으로.
 * 옛 차례 번호 열쇠 값은 어느 파일의 어느 이름 공구 것인지 몰라 이름 공구에는 쓰지 않는다. 이름이 빈 공구와 번호 공구는 번호 글 그대로
 */
export function simToolRows(
  input: { tools: readonly NcTool[]; units: 'mm' | 'inch'; used: readonly number[]; lineAt: (i: number) => string; lineCount: number },
  user: SimToolTable,
): SimToolRow[] {
  const hints = toolHintsFromSource(input.lineAt, input.lineCount, input.tools);
  return input.used.map((n) => {
    const t = input.tools.find((x) => x.number === n);
    const file = t ? fileTool(t, hints.get(n)) : {};
    const key = n >= 100000 && t?.name ? `name:${t.name}` : undefined;
    const row = resolveTool(n, file, user[key ?? String(n)], input.units);
    return key ? { ...row, key } : row;
  });
}

/** 판재 공구의 사용자 표 열쇠(G-code 공구 번호와 섞이지 않게 'panel:' 앞붙임 — panel:D8 · panel:T101 · panel:R12) */
export function panelToolKey(t: { key: string }): string {
  return `panel:${t.key}`;
}

/**
 * 판재 공구 표: 재료의 공구마다 파일 값(구멍 지름·공구 폭)과 사용자 표를 합친 값. number = 재료의 공구 차례(이동의 공구 번호), key = 사용자 표 열쇠
 */
export function panelToolRows(src: PanelSimSource, user: SimToolTable): SimToolRow[] {
  return src.tools.map((t, i) => {
    const key = panelToolKey(t);
    return { ...resolveTool(i, t.diameter !== undefined && t.diameter > 0 ? { diameter: t.diameter } : {}, user[key], src.units), key };
  });
}
