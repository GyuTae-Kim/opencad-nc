/**
 * 590차: 깎은 모양 견주기의 준비(순수 셈 — 화면은 shape-ui.ts, 견주는 셈은 src/sim/shape.ts): 두 문서에서 같은 소재 · 같은 격자 · 두 쪽의 날과 이동을 만들고, 모르는 것을 센다.
 *
 * 같은 조건:
 * - 단위: 연 문서의 단위로. 다른 단위로 적은 파일은 길이에 25.4를 곱하거나 나눈다(점은 SimMoves.back, 날과 판재 재료는 값마다).
 * - 소재: 깎기 탭에서 정한 상자가 있으면 그것. 없으면 두 쪽의 자동 소재(적은 공작물 · 판 크기 · 절삭 범위로 어림한 것)를 모두 담는 상자.
 * - 날: 깎기 탭의 공구 표는 두 쪽에 똑같이 쓴다. 견준 파일이 같은 번호에 다른 날(지름 · 끝 모양)을 적었으면 연 문서에만 쓴다(그 값은 연 문서의 공구를 보고 정한 것이다).
 *   한쪽만 지름을 적었으면 그 지름을 빌리되 모르는 것으로 센다.
 * - 면: 처음 고르는 면(똑바로 선 면, 없으면 절삭이 가장 많은 면)과, 견준 파일의 같은 면.
 *
 * 모르는 것(doubts)이 하나라도 있으면 부르는 쪽이 「같다」고 하지 않는다.
 *
 * 591차: 목표 모양(STL — 595차부터 3MF · OBJ도. 아래의 STL은 셋 모두다)과 견줄 때(goalSetup)는 프로그램 하나다. STL은 고른 단위로 읽어 프로그램의 좌표 그대로 놓고(기운 면이면 그 면의 좌표로 돌리고) 고른 면의 좌표에서 옮길 값을 더한다.
 * 소재를 정했거나 파일에 적었으면 그 상자, 아니면 어림한 소재와 STL을 모두 담는 상자. 격자의 바닥은 STL의 가장 낮은 곳까지다 — 아랫면 밑에 남은 것은 뒤집어 깎을 몫이라 견주지 않는다.
 *
 * 592차: STL을 90°씩 돌려 놓을 수 있고(Pose — 돌린 다음 옮긴다), 아래에서 깎는 프로그램을 더하면(GoalPlace.more) 두 쪽을 함께 견준다(flip.ts).
 * - 두 프로그램의 자리는 STL로 잇는다: 저마다 STL을 제 좌표의 어디에 놓았는지를 정하므로, 아래쪽 좌표 → STL → 위쪽 좌표. 두 공구 방향이 서로 반대인 면만 합친다(어긋남 1e-9 안).
 * - 소재는 첫째 프로그램의 것(깎기 탭에서 정했거나 파일에 적은 것) 하나다. 둘째가 적은 소재는 이미 깎은 덩어리일 수 있어 넓히거나 줄이지 않는다. 첫째 소재를 모르면 위는 첫째의 어림, 아래는 둘째의 소재 윗면까지.
 *
 * 597차: 물림이 셋 이상이거나 같은 쪽이 둘 이상일 수 있다(GoalPlace.more · seq). 연 문서(첫째)의 좌표가 격자의 좌표이고 그쪽이 「위」다.
 * | 무엇 | 하는 일 |
 * |---|---|
 * | 공구 · 단위 · 좌표계 | 물림마다 제 것. 지름을 적지 않은 공구는 다른 물림들이 적은 값이 모두 같을 때만 빌린다 |
 * | 소재 | 깎기 탭에서 정한 것, 없으면 위에서 깎는 물림 가운데 깎는 차례로 처음 적은 것. 아무도 적지 않았으면 위쪽 물림들의 절삭을 모두 담아 한 프로그램처럼 어림하고 목표 모양과 함께 담는다 |
 * | 놓은 자리의 확인 | 소재를 적은 물림마다, 적지 않았으면 쪽마다 처음 것만 — 나눈 토막 하나가 부품 밖의 구멍만 뚫을 수도 있다 |
 *
 * 599차: 옆에서 깎는 물림(GoalSetup.across)도 넣는다(sides.ts). 옆은 공구가 연 문서의 X축이나 Y축과 나란한 것이고, 어느 옆인지는 목표 모양을 놓은 방향이 말한다.
 * | 무엇 | 하는 일 |
 * |---|---|
 * | 격자 | 옆 물림이 있는 축마다 그 축을 위로 놓은 것 하나. 칸은 그 옆면을 위로 놓고 따로 견줄 때와 같은 셈 |
 * | 소재 | 위아래 물림에서 정한 상자 그대로. 옆 물림에만 적은 소재는 이미 깎은 덩어리일 수 있어 쓰지 않는다 |
 * | 옆에서 보이는 아랫면 | 견주고 나서 안다(ShapeResult.hidden) — 면이 맞물리지 않은 파일만 미리 모르는 것으로 센다 |
 */
import { widenMoves, type CompAs } from '../sim/via';
import { compBlind, compOf, wideNc, type Comp } from './comp-ui';
import { applyAffine, composeAffine, invertAffine, type Affine } from '../affine';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_MACHINE_EST, FLAG_START_EST, MOVE_RAPID, type NcTool } from '../model';
import type { SimMoves } from '../sim/engine';
import { faceBack, faceRows, firstFace, type FaceRow } from '../sim/face';
import { MAX_GRID_NODES, gridFor, type GridSpec } from '../sim/grid';
import { PANEL_SKIP_TEXT, panelSimMoves, panelStock, type PanelSimSource } from '../sim/panel';
import { SHAPE_TOL, type ShapeInput, type ShapeSide } from '../sim/shape';
import type { StlLook, TargetUnit } from '../sim/target';
import { SIM_BLOCK_TEXT, autoLongCells, defaultStock, hasCutMoves, longCellsFor, panelBlocker, panelToolRows, simBlocker, simToolRows, sweepArea, usedTools, type SimBlock, type SimBox } from '../sim/setup';
import { prepareTool, toolHintsFromSource, type SimTool, type SimToolRow, type SimToolTable } from '../sim/tool';
import { firstSeat, oneSeat, seatsOf } from '../seats';
import { sourceLine, sourceText } from '../text';
import { lineAtLabel, sceneFeatures, toolLabel, unitLabel, type NcDoc } from './doc';
import { faceKey, faceName, faceStock, manyWcs } from './faces';
import { fileList, fileText, joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import type { NcPayload } from './protocol';

export const SIDES = ['연 문서', '견준 파일'] as const;
/** 592차: 뒤집어 두 번 물려 깎는 두 프로그램 */
const FLIP_SIDES = ['위에서 깎는 프로그램', '아래에서 깎는 프로그램'] as const;
/** 597차: 깎는 차례로 k번째(0부터) 물림의 이름 */
export const setupName = (k: number, under: boolean, across = false): string => (across ? `${fmtInt(k + 1)}번째 물림(옆)` : under ? `${fmtInt(k + 1)}번째 물림(아래)` : `${fmtInt(k + 1)}번째 물림(위)`);

/** 찾지 못한 프로그램 */
export const lostOf = (nc: NcPayload): string[] => nc.notices.flatMap((n) => (n.kind === 'missing-program' ? (n.programs ?? []) : []));
/** 한도에서 멈춘 읽기 */
export const cutOf = (nc: NcPayload): NcPayload['warnItems'][0] | undefined => nc.warnItems.find((w) => w.text.endsWith('나머지는 읽지 않음'));
/** 시간과 주축에 대한 알림(깎은 모양과 상관없다) */
export const TIME_NOTE = /시간 계산에서 뺌$|주축이 멈춘 채|rpm으로 자름$|S를 회전수로 봄$/;

/** 견줄 한쪽(NcDoc · ParseResult의 꼴) */
export type ShapeDoc = Pick<NcDoc, 'nc' | 'mpr' | 'scene'>;

export interface ShapeOptions {
  /** 깎기 탭의 공구 표 */
  tools: SimToolTable;
  /** 591차: 깎기 탭에서 고른 면(faces.ts faceKey, 고르지 않았으면 null) */
  face?: string | null;
  /** 깎기 탭에서 그 면에 정한 소재 */
  stock(face: string): SimBox | null;
  /** 작업 좌표계 번호 → 글(doc-late.ts wcsLabel) */
  wcs(v: number, dialect: string): string;
  phone: boolean;
  memory?: number;
  /** 긴 변의 칸 수를 정해 준다(시험) */
  cells?: number;
  /** 621차: 반경 보정을 켠 길을 무엇으로 볼지 깎기 탭에서 고른 것. 견준 파일과 더한 프로그램에도 같이 쓴다 */
  as?: CompAs | null;
}

export interface ShapeReady {
  input: ShapeInput;
  units: 'mm' | 'inch';
  box: SimBox;
  /** 소재를 어디서 얻었나 */
  from: string;
  /** 모르는 것. soft = 두 쪽의 이동이 똑같으면 상관없는 것(날의 치수 등) */
  doubts: { text: Mixed; soft?: boolean }[];
  /** 모르는 것은 아니지만 알려 둘 것 */
  notes: Mixed[];
  /** 깎기 탭의 공구 표에서 고르면 풀리는 것이 있다 */
  fixable: boolean;
  /** 고른 면의 좌표 → 화면(똑바로 선 면이면 null) */
  frame: ArrayLike<number> | null;
  /** 깎은 면을 알아보는 글(faces.ts faceKey)과, 똑바로 선 면 하나뿐인 프로그램이 아니면 그 이름 */
  face: string;
  faceName: string | null;
  /** 연 문서에 깎을 면이 둘 이상이다(깎기 탭에서 고를 수 있다) */
  many: boolean;
  /** 두 쪽의 이동 수 */
  moves: number;
  /** 592차: 격자의 좌표 → 아래에서 깎는 프로그램의 좌표(그 문서의 단위)와 그 단위 */
  flip?: Seen;
  /** 597차: 물림이 셋 이상이거나 같은 쪽이 둘이면 깎는 차례로(input.sides와 같은 차례): 이름, 몇째 것인가(0 = 연 문서, k = GoalPlace.more[k − 1]), 그 프로그램의 좌표 */
  setups?: (Seen & { name: string; of: number; way: Way })[];
}
/** 599차: 물림이 깎는 방향: 공구와 나란한 격자의 축(X · Y · Z)과, 그 축의 −쪽에서 깎나 */
interface Way {
  axis: 0 | 1 | 2;
  under: boolean;
}
/** 격자의 좌표 → 그 프로그램의 좌표(그 문서의 단위)와 그 단위 */
interface Seen {
  to: Affine;
  units: 'mm' | 'inch';
}

/** 날 끝이 평평하다고 볼 이름. 볼 · 불 노즈 · 드릴이라고 적은 것은 tool.ts가 먼저 가른다 */
const FLAT_NAME = /\bEND ?MILL|\bE\/?M\b|\bFLAT\b|\bSQUARE\b|\bFACE ?MILL|\bSHELL ?MILL|\bSLOT|SCHAFTFR|PLANFR|평|엔드밀|페이스/i;

interface Side {
  /** 연 문서의 단위로 바꾸는 수 */
  f: number;
  rows: SimToolRow[];
  /** 날 끝 모양을 적지 않은 공구 */
  blunt: Set<number>;
  label(n: number): Mixed;
  stock: SimBox | null;
  /** 적은 공작물 · 판 크기가 있나 */
  written: boolean;
}

const scaled = (t: SimTool, f: number): SimTool => ({ kind: t.kind, diameter: t.diameter * f, corner: t.corner * f, angle: t.angle, ...(t.tip ? { tip: t.tip * f } : {}) });
const boxTimes = (b: SimBox | null, f: number): SimBox | null => b && { min: b.min.map((v) => v * f) as SimBox['min'], max: b.max.map((v) => v * f) as SimBox['max'] };
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(a));
const size = (b: SimBox, u: string): string => `${b.max.map((v, a) => fmtNum(v - b.min[a]!)).join(' × ')} ${u}`;

/** 두 쪽의 날: 치수를 정하고, 모르는 것을 적는다 */
function pairTools(sides: readonly Side[], out: Pick<ShapeReady, 'doubts' | 'notes'>, units: 'mm' | 'inch', names?: Names, seq?: readonly number[]): { tools: ShapeSide['tools'][]; fixable: boolean } {
  const [guessed, lent, blunt] = [0, 0, 0].map(() => sides.map((): Mixed[] => [])) as [Mixed[][], Mixed[][], Mixed[][]];
  let size = '';
  const tools = sides.map((s, k) => {
    return s.rows.map((r): ShapeSide['tools'][0] => {
      let tool = scaled(r.tool, s.f);
      let known = r.diameterFrom !== 'default';
      const twins = known ? [] : sides.flatMap((o, j) => (j === k ? [] : o.rows.filter((x) => (x.key ?? x.number) === (r.key ?? r.number) && x.diameterFrom === 'file').map((x) => scaled(x.tool, o.f))));
      const [twin] = twins;
      // 597차: 물림마다 다른 공구를 같은 번호로 적었으면 어느 것인지 모른다
      if (twin && twins.every((x) => !clash(twin, x, 1))) {
        tool = twin;
        lent[k]!.push(s.label(r.number));
      } else if (!known) {
        guessed[k]!.push(s.label(r.number));
        size = `${fmtNum(tool.diameter)} ${unitLabel(units)}`;
      }
      if (s.blunt.has(r.number)) {
        blunt[k]!.push(s.label(r.number));
        known = false;
      }
      const shape = [tool.kind, tool.diameter, tool.corner, tool.kind === 'drill' ? tool.angle : 0, ...(tool.tip ? [tool.tip] : [])].map((v) => (typeof v === 'number' ? Math.round(v * 1e4) : v)).join(' ');
      // 치수를 모르는 날은 번호까지 같아야 같은 날이다
      const key = known ? shape : `${shape} ${r.key ?? r.number}`;
      return { number: r.number, tool: prepareTool(tool), key };
    });
  });
  const say = (list: Mixed[][], text: (names: Mixed) => Mixed): void => {
    for (const t of perSide(list.map((l) => (l.length ? text(joinMixed(l, ', ')) : null)), names, seq)) out.doubts.push({ text: t, soft: true });
  };
  say(guessed, (n) => mix`지름을 몰라 기본값(${size})으로 깎은 공구: ${n}`);
  say(lent, (n) => (sides.length > 2 ? mix`지름을 적지 않아 다른 물림에 적은 지름으로 깎은 공구: ${n}` : mix`지름을 적지 않아 다른 쪽 파일의 지름으로 깎은 공구: ${n}`));
  say(blunt, (n) => mix`날 끝 모양을 몰라 평 엔드밀로 깎은 공구: ${n}`);
  return { tools, fixable: [...guessed, ...lent, ...blunt].some((l) => l.length > 0) };
}

type Names = readonly string[];
/** 쪽마다의 글: 한쪽뿐이거나 모든 쪽이 같으면 한 번만, 아니면 어느 쪽인지와 함께 */
function perSide(list: readonly (Mixed | null)[], names: Names = SIDES, seq: readonly number[] = [...list.keys()]): Mixed[] {
  const [a] = list;
  if (a && list.every((t) => t && JSON.stringify(t) === JSON.stringify(a))) return [a];
  return seq.flatMap((k) => (list[k] ? [joinMixed([[names[k]!], list[k]])] : []));
}

/** 견준 파일에 적은 날이 연 문서의 날(적은 것, 안 적었으면 표에서 고른 것)과 어긋나나. 어느 쪽이든 모르는 값은 어긋난 것이 아니다 */
function clash(own: Partial<SimTool>, other: Partial<SimTool>, f: number): boolean {
  const off = (a: number | undefined, b: number | undefined): boolean => !!a && !!b && !near(a, b);
  const len = (v: number | undefined): number | undefined => v && v * f;
  if (off(own.diameter, len(other.diameter))) return true;
  if (!own.kind || !other.kind) return false;
  return own.kind !== other.kind || (own.kind === 'bull' && off(own.corner, len(other.corner))) || (own.kind === 'drill' && (off(own.angle, other.angle) || off(own.tip, len(other.tip))));
}

/**
 * 깎기 탭의 공구 표를 견준 파일에: 지름은 표를 고친 문서의 단위라 바꾸고, 견준 파일이 스스로 다른 날을 적은 번호는 뺀다(뺀 번호의 열쇠).
 * 빼지 않으면 적은 날을 덮어 다른 두 날이 같은 날이 된다
 */
function tableFor(user: SimToolTable, own: readonly SimToolRow[], other: readonly SimToolRow[], f: number): [SimToolTable, Set<string>] {
  const out: SimToolTable = {};
  const left = new Set<string>();
  for (const [key, v] of Object.entries(user)) {
    const file = (rows: readonly SimToolRow[]): Partial<SimTool> => rows.find((r) => (r.key ?? String(r.number)) === key)?.file ?? {};
    if (clash({ ...v, ...file(own) }, file(other), f)) left.add(key);
    else out[key] = { ...v, ...(v.diameter ? { diameter: v.diameter / f } : {}), ...(v.corner ? { corner: v.corner / f } : {}), ...(v.tip ? { tip: v.tip / f } : {}) };
  }
  return [out, left];
}

/** 604차: 더한 물림(nc) 하나만 깎아 볼 때 쓸 공구 표: 연 문서의 것 가운데 그 물림에도 쓰는 값만 */
export function toolsFor(lead: NcPayload, nc: NcPayload, user: SimToolTable): SimToolTable {
  const f = nc.units === lead.units ? 1 : lead.units === 'inch' ? 1 / 25.4 : 25.4;
  return tableFor(user, readRows(lead, user), readRows(nc, {}), f)[0];
}
const readRows = (nc: NcPayload, table: SimToolTable): SimToolRow[] =>
  simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, table);

/** 연 문서에만 쓴 표의 값을 알린다(연 문서에 그 번호가 없으면 쓴 데가 없다). 597차: 물림이 여럿이면 그 값을 쓰지 않은 물림마다 */
function ownOnly(left: ReadonlySet<string>, own: Side, out: Pick<ShapeReady, 'notes'>, setup?: string): void {
  const names = own.rows.filter((r) => left.has(r.key ?? String(r.number))).map((r) => own.label(r.number));
  if (names.length && setup) out.notes.push(joinMixed([[setup], mix`파일에 다른 공구가 적혀 있어 깎기 탭의 값을 쓰지 않은 공구: ${joinMixed(names, ', ')}`]));
  else if (names.length) out.notes.push(mix`파일마다 공구가 달라 깎기 탭의 값을 연 문서에만 쓴 공구: ${joinMixed(names, ', ')}`);
}

const COMP = FLAG_COMP_LEFT | FLAG_COMP_RIGHT;

/** 절삭을 한 번 훑어 센 것 */
interface Look {
  /** 자리를 몰라 깎지 않은 것 · 시작점이 어림인 것 */
  lost: number;
  start: number;
  /** 작업 좌표계 */
  wcs: Set<number>;
  /** 반지름 보정을 켠 이어진 구간(글 = 자리와 보정 번호) → 절삭 수 */
  comp: Map<string, number>;
}

/** blind = 얼마를 옮길지 몰라 적힌 길로 깎은 이동 */
function look(nc: NcPayload, flags: Uint16Array, top: number, f: number, back: Affine | null, blind: Uint8Array | null): Look {
  const m = nc.moves;
  const out: Look = { lost: 0, start: 0, wcs: new Set(), comp: new Map() };
  // 자리는 mm의 셋째 자리까지
  const q = nc.units === 'inch' ? 25400 : 1000;
  let [h1, h2, n, open] = [0, 0, 0, false];
  const feed = (x: number): void => {
    h1 = Math.imul(h1 ^ Math.round(x), 0x01000193);
    h2 = Math.imul((h2 << 5) ^ (h2 >>> 27) ^ Math.round(x), 0x85ebca6b);
  };
  const close = (): void => {
    if (open && n) out.comp.set(`${h1} ${h2}`, (out.comp.get(`${h1} ${h2}`) ?? 0) + n);
    [h1, h2, n, open] = [0x811c9dc5, 17, 0, false];
  };
  close();
  for (let i = 0; i < m.count; i++) {
    const cut = m.kind[i] !== MOVE_RAPID;
    if (cut && m.flags[i]! & FLAG_MACHINE_EST) out.lost++;
    if (flags[i]! & FLAG_MACHINE_EST) continue;
    const on = m.flags[i]! & COMP;
    if (on) {
      if (!open) for (const v of [on, m.tool[i]!, m.dNum[i]!, m.points[i * 3]! * q, m.points[i * 3 + 1]! * q, m.points[i * 3 + 2]! * q]) feed(v);
      open = true;
      for (const v of [on, m.dNum[i]!, m.arc[i]! >= 0 ? nc.arcs.sweep[m.arc[i]!]! * 1000 : 0, m.points[i * 3 + 3]! * q, m.points[i * 3 + 4]! * q, m.points[i * 3 + 5]! * q]) feed(v);
      if (cut && blind?.[i]) n++;
    } else close();
    if (!cut) continue;
    out.wcs.add(m.wcs[i]!);
    // 소재 위 어딘가에서 곧게 내려오는 것은 어디서 오든 같은 곳을 깎는다. 기운 면은 화면의 좌표로 가릴 수 없어 모두 센다
    const p = (k: number): number => m.points[i * 3 + k]!;
    if (m.flags[i]! & FLAG_START_EST && (back || ((p(0) !== p(3) || p(1) !== p(4)) && Math.min(p(2), p(5)) * f < top))) out.start++;
  }
  close();
  return out;
}

const blocked = (k: number, b: SimBlock, one = false, names: Names = SIDES): Mixed => joinMixed([...(one ? [] : [[names[k]!]]), [SIM_BLOCK_TEXT[b.code]]]);

/** 준비한 것, 또는 견줄 수 없는 까닭 */
export function shapeSetup(a: ShapeDoc, b: ShapeDoc, o: ShapeOptions): ShapeReady | Mixed {
  return a.nc && b.nc ? ncSetup([a as MillDoc, b as MillDoc], o) : panelSetup(a.mpr?.sim, b.mpr?.sim, o);
}

type MillDoc = ShapeDoc & { nc: NcPayload };

/** 592차: STL을 세우는 방향 — 위로 올 STL의 축(UPS의 번호)과, 그다음 위에서 보아 반시계로 90°씩 돌리는 수(0~3) */
export interface Pose {
  up: number;
  turn: number;
}
/** 위로 올 축의 이름(고르는 차례). 저마다 +Z에서 가장 짧게 눕힌 것이고, −Z는 X축을 축으로 뒤집은 것이다 */
export const UPS = ['+Z', '-Z', '+X', '-X', '+Y', '-Y'] as const;
/** 돌린 뒤의 X · Y · Z를 STL의 좌표로 적은 행 셋 */
const UP_ROWS = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [1, 0, 0, 0, -1, 0, 0, 0, -1],
  [0, 0, -1, 0, 1, 0, 1, 0, 0],
  [0, 0, 1, 0, 1, 0, -1, 0, 0],
  [1, 0, 0, 0, 0, -1, 0, 1, 0],
  [1, 0, 0, 0, 0, 1, 0, -1, 0],
] as const;
export function poseOf(p: Pose): number[] {
  let m: number[] = [...UP_ROWS[p.up]!];
  for (let k = 0; k < p.turn; k++) m = [...m.slice(3, 6).map((v) => 0 - v), ...m.slice(0, 3), ...m.slice(6)];
  return m;
}
/** 고른 방향에서 X축을 축으로 뒤집은 방향(아래에서 깎는 프로그램의 처음 값) */
export const flipped = (p: Pose): Pose => rolled(p, (m) => m.map((v, k) => (k < 3 ? v : 0 - v)));
/** 599차: 고른 방향에서 X축을 축으로 앞면(−Y 쪽)이 위로 오게 세운 방향(옆에서 깎는 프로그램의 처음 값) */
export const tipped = (p: Pose): Pose => rolled(p, (m) => [...m.slice(0, 3), ...m.slice(6), ...m.slice(3, 6).map((v) => 0 - v)]);
function rolled(p: Pose, by: (m: number[]) => number[]): Pose {
  const want = by(poseOf(p)).join();
  for (let up = 0; up < 6; up++) for (let turn = 0; turn < 4; turn++) if (poseOf({ up, turn }).join() === want) return { up, turn };
  return p;
}

/** 591차: 목표 모양(STL)을 놓는 값 */
export interface GoalPlace {
  /** 596차: 위에서 깎는 쪽이 문서 전부가 아니라 앞부분이면 그것 */
  first?: ShapeDoc | null;
  /** 목표 모양 파일의 단위 */
  unit: TargetUnit;
  /** 세우는 방향(없으면 STL의 +Z가 위) */
  pose?: Pose;
  /** 고른 면의 좌표에서 옮길 값(문서 단위) */
  shift: readonly number[];
  /** 허용치(문서 단위) */
  tol: number;
  /** 592차: 더한 프로그램들(597차부터 여럿) */
  more?: readonly GoalSetup[];
  /** 597차: 깎는 차례(0 = 첫째, k = more[k − 1]). 없으면 첫째부터 더한 차례로 */
  seq?: readonly number[];
}
/** 더한 물림: 프로그램과, 그 프로그램의 좌표에서 STL을 놓는 값(그 문서의 단위) */
interface GoalSetup {
  doc: ShapeDoc;
  pose: Pose;
  shift: readonly number[];
  /** 597차: 첫째와 같은 쪽에서 깎는다(아니면 아래에서) */
  same?: boolean;
  /** 599차: 옆에서 깎는다 */
  across?: boolean;
  /** 596차: 이 파일에 든 다음 프로그램 */
  here?: boolean;
  /** 597차: 뒤집지 않고 이어 깎는 토막이면 앞 토막의 원점이 이 토막의 좌표에서 놓인 Z(소재의 윗면을 나누지 않은 문서처럼 어림한다) */
  z0?: number;
}

/** 놓은 STL의 상자와 견줄 소재(고른 면의 좌표, 문서 단위) */
export interface GoalSeat {
  box: SimBox;
  stock: SimBox | null;
  /** 소재를 정했거나 파일에 적었다(아니면 절삭 범위로 어림한 것) */
  given: boolean;
  /** 597차: 더한 프로그램의 소재를 어림한 근거 */
  rough?: Rough;
}
/** 절삭 범위로 어림한 소재와 그 근거: 절삭 범위(모르면 null), 원점의 Z, 가장 굵은 공구의 반지름 */
export interface Rough {
  stock: SimBox;
  cut: SimBox | null;
  z0: number;
  r: number;
}
export interface GoalReady extends GoalSeat {
  /** 견줄 준비가 된 것이나 견줄 수 없는 까닭 */
  ready: ShapeReady | Mixed;
  /** 592차: 더한 프로그램마다 그 좌표에서 */
  more?: GoalSeat[];
}

/** 깎기 탭에서 고른 면, 고르지 않았으면 처음 고르는 면(깎기 탭과 같은 셈) */
const pickFace = (rows: readonly FaceRow[], want?: string | null): FaceRow | undefined => rows.find((r) => faceKey(r.face) === want) ?? firstFace(rows);
/** 견줄 면(면을 나누지 않는 프로그램은 null) */
const faceOf = (nc: NcPayload, want?: string | null): FaceRow | null => ((nc.faces && pickFace(faceRows(nc.moves, nc.faces).rows, want)) ?? null);

const ID: readonly number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
/** 단위마다의 mm(3MF Core 명세의 여섯 가지) */
const MM: Readonly<Record<TargetUnit, number>> = { mm: 1, inch: 25.4, cm: 10, m: 1000, micron: 0.001, ft: 304.8 };
const inUnits = (from: TargetUnit, to: 'mm' | 'inch'): number => (from === to ? 1 : MM[from] / MM[to]);
/** 고를 단위와 그 글(흔한 것부터) */
export const UNIT_NAMES: Readonly<Record<TargetUnit, string>> = { mm: 'mm', inch: 'inch', cm: 'cm', m: 'm', micron: 'µm', ft: 'ft' };

/** STL의 수 → 그 프로그램에서 고른 면의 좌표(문서 단위) */
function seat(nc: NcPayload, face: FaceRow | null, unit: TargetUnit, pose: Pose | undefined, shift: readonly number[]): Affine {
  const back = face && faceBack(face.face);
  const f = inUnits(unit, nc.units);
  const m = composeAffine(back ?? Float64Array.from(ID), Float64Array.from([...poseOf(pose ?? { up: 0, turn: 0 }), 0, 0, 0]));
  return m.map((v, k) => (k < 9 ? v * f : v + shift[k - 9]!));
}

/** 옮기지도 키우지도 않은 회전만 */
const turnOf = (m: Affine, f: number): Float64Array => m.slice(0, 9).map((v) => v / f);
const TURNED = '회전축을 돌려 깎는 면은 목표 모양이 어느 쪽으로 도는지 알 수 없어 견주지 않습니다.';

/** 592차: 더한 프로그램의 면 가운데 첫째 프로그램의 면과 공구 방향이 반대인(597차: 같은 쪽이면 같은) 것. m = STL → 그 면, to = 그 면 → 첫째의 면(단위까지) */
interface Fit extends Way {
  row: FaceRow | null;
  m: Affine;
  to: Affine;
}
function fitOf(d: ShapeDoc, at: GoalPlace, { doc, pose, shift, same, across }: GoalSetup, want?: string | null, setup?: string): Fit | Mixed {
  const nc = doc.nc!;
  const first = seat(d.nc!, faceOf(d.nc!, want), at.unit, at.pose, at.shift);
  const f = inUnits(nc.units, d.nc!.units);
  const all = (nc.faces ? faceRows(nc.moves, nc.faces).rows : [null]).map((row) => {
    const m = seat(nc, row, at.unit, pose, shift);
    const to = composeAffine(first, invertAffine(m)!);
    // 공구의 방향(면의 +Z)이 첫째의 X · Y · Z 가운데 어느 것과 나란한가
    const dir = [to[2]! / f, to[5]! / f, to[8]! / f];
    const axis = dir.findIndex((v) => Math.abs(v) > 1 - 1e-9);
    return { row, m, to, axis: axis as Way['axis'], under: dir[axis]! < 0, z: (same ? 1 : -1) * dir[2]! };
  });
  const hits = all.filter((x) => (across ? x.axis === 0 || x.axis === 1 : x.z > 1 - 1e-9));
  const best = firstFace(hits.flatMap((x) => x.row ?? []));
  const hit = hits.find((x) => x.row === (best ?? null));
  if (hit) return hit.row?.face.turn && !hit.row.face.frame ? [TURNED] : hit;
  const back = all.some((x) => x.z < -1 + 1e-9);
  if (setup)
    return joinMixed([[setup], [
      all.every((x) => x.axis < 0)
        ? '연 문서에서 깎는 쪽에 비스듬한 쪽에서 깎습니다. 비스듬히 깎는 물림은 함께 견줄 수 없습니다. 이 물림을 빼십시오.'
        : across
          ? '옆이 아니라 위나 아래에서 깎습니다. 깎는 쪽이나 위로 올 면을 고치십시오.'
          : back
            ? '고른 쪽의 반대쪽에서 깎습니다. 깎는 쪽이나 위로 올 면을 고치십시오.'
            : '위나 아래가 아니라 옆에서 깎습니다. 깎는 쪽을 옆으로 고르거나 위로 올 면을 고치십시오.',
    ]]);
  return [
    back
      ? '더한 프로그램도 위에서 깎습니다. 두 프로그램이 서로 반대쪽에서 깎을 때만 함께 견줍니다. 위로 올 면을 고치거나 따로 견주십시오.'
      : all.every((x) => x.axis < 0)
        ? '더한 프로그램은 연 문서에서 깎는 쪽에 비스듬한 쪽에서 깎습니다. 비스듬히 깎는 물림은 함께 견줄 수 없습니다. 따로 견주십시오.'
        : '더한 프로그램은 아래가 아니라 옆에서 깎습니다. 위로 올 면을 고치거나, 물림을 차례로 늘어놓고 깎는 쪽을 옆으로 고르십시오.',
  ];
}

/** 645차: 목표 모양은 부품 하나라, 여러 자리에 놓은 파일이면 처음 자리의 부품만 본다 */
function lone(d: ShapeDoc): ShapeDoc {
  const l = d.nc && seatsOf(d.nc);
  return l ? { ...d, nc: oneSeat(d.nc!, firstSeat(l)) } : d;
}

/** 목표 모양을 프로그램의 면으로 돌리는 회전: 첫째 프로그램(돌리지 않으면 null)과, 592차: 더한 프로그램마다(함께 견줄 수 없으면 그 프로그램의 처음 면) */
export function goalTurns(all: ShapeDoc, at: GoalPlace, want?: string | null): { turn: Float64Array | null; more?: Float64Array[] } {
  const d = lone(all);
  const turn = turnOf(seat(d.nc!, faceOf(d.nc!, want), at.unit, at.pose, [0, 0, 0]), inUnits(at.unit, d.nc!.units));
  const same = turn.every((v, k) => v === ID[k]);
  const more = at.more?.map((s) => {
    const { nc } = s.doc;
    if (!nc) return Float64Array.from(ID.slice(0, 9));
    const fit = fitOf(d, at, s, want);
    return turnOf('m' in fit ? fit.m : seat(nc, faceOf(nc), at.unit, s.pose, [0, 0, 0]), inUnits(at.unit, nc.units));
  });
  return { turn: same ? null : turn, ...(more?.length ? { more } : {}) };
}

/** 돌린 뒤의 상자(파일의 단위)를 놓은 상자로 */
const seated = (b: { min: number[]; max: number[] }, m: Affine, f: number): SimBox => ({ min: b.min.map((v, a) => v * f + m[9 + a]!), max: b.max.map((v, a) => v * f + m[9 + a]!) }) as unknown as SimBox;

/** 목표 모양과 견줄 준비(given = 물림의 이름을 정해 준다) */
export function goalSetup(all: ShapeDoc, stl: StlLook, at: GoalPlace, o: ShapeOptions, given?: Names): GoalReady {
  const d = lone(all);
  const nc = d.nc!;
  const f = inUnits(at.unit, nc.units);
  const face = faceOf(nc, o.face);
  const m = seat(nc, face, at.unit, at.pose, at.shift);
  const box = seated(stl, m, f);
  const goal: GoalIn = { ...at, stl, box, f, m, stock: null, given: false, more: [], names: given ?? SIDES, seq: at.seq ?? [0, ...(at.more ?? [])].map((_, k) => k) };
  const said = (ready: ShapeReady | Mixed): GoalReady => (d !== all && 'notes' in ready && ready.notes.push(['여러 자리에 놓은 파일이라 처음 자리의 부품 하나만 견줬습니다.']), { box, stock: goal.stock, given: goal.given, ready, ...(goal.more.length ? { more: goal.more } : {}) });
  if (face?.face.turn && !face.face.frame) return said([TURNED]);
  const more = at.more ?? [];
  if (!more.length) return said(ncSetup([d as MillDoc], o, goal));
  const pair = !given && more.length === 1 && !more[0]!.same && !more[0]!.across;
  const names = given ?? (pair ? FLIP_SIDES : [0, ...more.keys()].map((_, k) => setupName(goal.seq.indexOf(k), !!k && !more[k - 1]!.same, !!k && !!more[k - 1]!.across)));
  goal.names = names;
  const alien = more.find((s) => !s.doc.nc);
  if (alien) return said(pair ? ['아래에서 깎는 프로그램으로는 G-code나 Heidenhain 프로그램만 더할 수 있습니다.'] : joinMixed([[names[more.indexOf(alien) + 1]!], ['G-code나 Heidenhain 프로그램이 아니라 함께 견줄 수 없습니다.']]));
  if (!pair) {
    const live = more.flatMap((s, k) => (hasCutMoves(s.doc.nc!.moves) ? [k] : []));
    if (live.length < more.length) return without(d, stl, at, o, names, goal.seq, live);
  }
  if (stl.own && more.some((s) => !s.same || s.across)) return said(['이 앱이 저장한 STL은 한쪽에서 깎은 모양이라 두 프로그램과 함께 견줄 수 없습니다. 설계 프로그램에서 저장한 파일을 고르십시오.']);
  // 깎아 볼 수 없는 까닭이 먼저다(면을 모르는 프로그램은 어느 쪽에서 깎는지도 모른다)
  const docs = [d, ...more.map((s) => s.doc)] as MillDoc[];
  const why = uncut(docs, names);
  if (why) return said(why);
  const fits: GoalIn['more'] = [];
  for (const [k, s] of more.entries()) {
    const fit = fitOf(d, at, s, o.face, pair ? undefined : names[k + 1]!);
    if (!('m' in fit)) return said(fit);
    fits.push({ ...fit, here: !!s.here, z0: s.z0 ?? 0, box: seated(stl.more![k]!, fit.m, inUnits(at.unit, s.doc.nc!.units)), stock: null, given: false });
  }
  goal.more = fits;
  return said(ncSetup(docs, o, goal));
}

/** 597차: 깎는 이동이 없는 물림을 빼고(live = 남길 것) 견주고, 뺐다고 적는다 */
function without(d: ShapeDoc, stl: StlLook, at: GoalPlace, o: ShapeOptions, names: Names, seq: readonly number[], live: readonly number[]): GoalReady {
  const more = at.more!;
  const g = goalSetup(d, { ...stl, more: live.map((k) => stl.more![k]!) }, { ...at, more: live.map((k) => more[k]!), seq: seq.flatMap((k) => (k && !live.includes(k - 1) ? [] : [k && live.indexOf(k - 1) + 1])) }, o, [names[0]!, ...live.map((k) => names[k + 1]!)]);
  if ('input' in g.ready) {
    for (const [k] of more.entries()) if (!live.includes(k)) g.ready.doubts.push({ text: joinMixed([[names[k + 1]!], ['깎는 이동이 없어 빼고 견줬습니다.']]) });
    g.ready.setups = g.ready.setups?.map((x) => ({ ...x, of: x.of && live[x.of - 1]! + 1 }));
  }
  const seen = ({ doc, pose, shift }: GoalSetup, k: number): SimBox => seated(stl.more![k]!, seat(doc.nc!, faceOf(doc.nc!), at.unit, pose, shift), inUnits(at.unit, doc.nc!.units));
  return { ...g, more: more.map((s, k) => g.more?.[live.indexOf(k)] ?? { box: seen(s, k), stock: null, given: false }) };
}

interface GoalIn extends Omit<GoalPlace, 'more'> {
  stl: StlLook;
  box: SimBox;
  /** STL의 수 → 문서 단위 */
  f: number;
  m: Float64Array;
  /** 견줄 소재(정해지면 적는다) */
  stock: SimBox | null;
  given: boolean;
  /** 592차: 더한 프로그램마다 그 면과 놓인 자리 */
  more: (Fit & GoalSeat & { here: boolean; z0: number })[];
  names: Names;
  seq: readonly number[];
}
/** 597차: 물림이 셋 이상이거나 같은 쪽이 둘이다 */
const manySetups = (g: GoalIn): boolean => g.names !== SIDES && g.names !== FLIP_SIDES;

/** 돌려 놓으면 소재에 들어가나: 지금 방향이 소재보다 클 때, 들어가는 방향들이 모두 STL의 같은 축을 위아래로 세우면 그 축을 말한다 */
function poseHint(g: GoalIn, own: SimBox): Mixed | null {
  const [part, room] = [g.box, own].map((b) => b.max.map((v, a) => v - b.min[a]!)) as [number[], number[]];
  const fits = (x: number, y: number, z: number): boolean => part[x]! <= room[0]! + g.tol && part[y]! <= room[1]! + g.tol && part[z]! <= room[2]! + g.tol;
  if (fits(0, 1, 2)) return null;
  const axes = [2, 0, 1].filter((z) => fits((z + 1) % 3, (z + 2) % 3, z) || fits((z + 2) % 3, (z + 1) % 3, z));
  if (axes.length !== 1) return null;
  if (axes[0] === 2) return ['목표 모양이 소재보다 크지만, 위에서 보아 90° 돌리면 들어갑니다.'];
  // 기운 면이면 STL의 축과 나란하지 않다
  const axis = 'XYZ'[[0, 1, 2].findIndex((c) => Math.abs(Math.abs(g.m[axes[0]! * 3 + c]! / g.f) - 1) < 1e-9)];
  return axis ? [`목표 모양이 소재보다 크지만, 목표 모양의 ${axis}축을 위아래로 세우면 들어갑니다. 어느 쪽이 위인지는 크기로 알 수 없습니다.`] : null;
}

/** 목표 모양의 모르는 것을 적고, 소재와 격자의 상자를 정한다(겹치지 않으면 그 까닭) */
function goalStock(g: GoalIn, sides: readonly Side[], user: SimBox | null, out: Pick<ShapeReady, 'doubts' | 'notes'>, units: 'mm' | 'inch', cuts: readonly (SimBox | null)[]): { box: SimBox; from: string } | string {
  const u = unitLabel(units);
  const { stl, box, more, names } = g;
  const many = manySetups(g);
  const isUnder = (s: Way): boolean => s.axis === 2 && s.under;
  const [below, across] = [more.some(isUnder), more.some((s) => s.axis !== 2)];
  const doubt = (text: Mixed): void => void out.doubts.push({ text });
  const thick = (k: number): number => sides[k]!.rows.reduce((r, x) => Math.max(r, x.tool.diameter / 2), 0);
  more.forEach((s, k) => {
    [s.stock, s.given] = [sides[k + 1]!.stock, sides[k + 1]!.written];
    if (!s.given) s.rough = { stock: s.stock!, cut: cuts[k + 1] ?? null, z0: s.z0, r: thick(k + 1) };
  });
  /** 물림 k의 상자를 첫째의 좌표로 */
  const here = (b: SimBox, k: number): SimBox => (k ? cornersOf(b, more[k - 1]!.to) : b);
  const tops = g.seq.filter((k) => !k || (more[k - 1]!.axis === 2 && !more[k - 1]!.under));
  const lead = tops.find((k) => sides[k]!.written) ?? -1;
  /** 물림 k의 원점의 Z를 첫째의 좌표로 */
  const datum = (k: number): number => (k ? more[k - 1]!.z0 * more[k - 1]!.to[8]! + more[k - 1]!.to[11]! : 0);
  const own = user ?? (lead >= 0 ? here(sides[lead]!.stock!, lead) : roughStock(tops.map((k) => ({ stock: here(sides[k]!.stock!, k), cut: cuts[k] ? here(cuts[k]!, k) : null, z0: datum(k), r: thick(k) * sides[k]!.f })), units));
  g.stock = own;
  g.given = !!user || lead >= 0;
  const apart = (a: SimBox, b: SimBox): boolean => a.min.some((v, k) => v >= b.max[k]! || a.max[k]! <= b.min[k]!);
  const hint = g.given ? poseHint(g, own) : null;
  if (apart(box, own)) return '목표 모양이 소재와 겹치지 않습니다. 파일의 단위와 놓는 자리를 고치십시오.';
  // 어림한 소재의 윗면은 가장 높은 절삭일 뿐이다: 꿰뚫어 지나가기만 하는 프로그램은 부품보다 밑에서만 깎는다(공구가 지나간 위는 모두 깎인다)
  /** 물림 s의 쪽에서 처음 깎는 것(위는 연 문서가 맡는다) */
  const first = (s: Way): number | undefined => (s.axis === 2 && !s.under ? undefined : g.seq.find((k) => k && more[k - 1]!.axis === s.axis && more[k - 1]!.under === s.under));
  for (const [k, s] of more.entries())
    if ((s.given || k + 1 === first(s)) && apart(s.box, s.given ? s.stock! : { min: s.stock!.min, max: [s.stock!.max[0], s.stock!.max[1], Infinity] }))
      return many ? `목표 모양이 ${names[k + 1]!}의 소재와 겹치지 않습니다. 그 물림에서 놓는 자리를 고치십시오.` : '목표 모양이 아래에서 깎는 프로그램의 소재와 겹치지 않습니다. 그 프로그램에서 놓는 자리를 고치십시오.';
  if (hint) out.notes.push(hint);
  if (stl.cut) doubt([`STL 파일이 끝맺지 않아 읽은 삼각형 ${fmtInt(stl.count - stl.bad)}개만 견줬습니다.`]);
  if (stl.bad) doubt([`파일에서 읽지 못한 삼각형 ${fmtInt(stl.bad)}개를 뺐습니다.`]);
  // 595차: 3MF · OBJ에서 빠진 모양
  const { file } = stl;
  if (file?.lost) doubt([`3MF가 가리키는 물체 ${fmtInt(file.lost)}개를 읽지 못해 뺐습니다.`]);
  if (file?.unread.length) doubt(mix`3MF에 이 앱이 읽지 않는 확장이 쓰여, 그 확장으로 적은 모양은 빠졌습니다: ${fileList(file.unread)}`);
  if (file?.curves) doubt([`OBJ의 자유 곡면 ${fmtInt(file.curves)}개는 읽지 않았습니다. 곡면을 삼각형으로 나눠 저장한 파일을 고르십시오.`]);
  if (file?.spare) out.notes.push([`3MF에서 부품이 아닌 물체(지지대 등) ${fmtInt(file.spare)}개는 뺐습니다.`]);
  if (file?.unit && file.unit !== g.unit) out.notes.push([`3MF에 적힌 단위(${UNIT_NAMES[file.unit]}) 대신 고른 단위(${UNIT_NAMES[g.unit]})로 견줬습니다.`]);
  if (stl.own) doubt(['이 앱이 저장한 깎은 모양이라 칸마다 잰 높이끼리만 견줬습니다. 칸보다 작은 차이는 알 수 없습니다.']);
  else {
    if (!stl.closed || !stl.matched) doubt(['목표 모양의 면이 서로 맞물리지 않습니다(빈틈, 겹친 면이나 뒤집힌 면). 빈틈은 뚫린 곳으로 봤고, 위에서 보이지 않는 면이 있는지는 다 가리지 못했습니다.']);
    if (!below && stl.under * g.f > g.tol && !(across && stl.closed && stl.matched)) doubt(['목표 모양에 위에서 보이지 않는 면이 있습니다(옆에서 판 곳이나 아랫면의 모양). 그 면은 견주지 않았습니다.']);
  }
  const fixed = g.given;
  const all: SimBox = fixed ? { min: [...own.min], max: [...own.max] } : { min: own.min.map((v, a) => Math.min(v, box.min[a]!)) as SimBox['min'], max: own.max.map((v, a) => Math.max(v, box.max[a]!)) as SimBox['max'] };
  /** 더한 프로그램의 소재가 첫째의 좌표에서 놓인 상자 */
  const theirs = more.map((s) => cornersOf(s.stock!, s.to));
  // 첫째의 소재를 모르면 바닥은 둘째가 윗면으로 본 곳이다(첫째의 어림은 가장 깊은 절삭보다 조금 아래일 뿐이다)
  if (below && !fixed) all.min[2] = Math.min(box.min[2], -topOf(more.flatMap((s, k) => (isUnder(s) ? [{ top: -theirs[k]!.min[2], low: s.given || !cuts[k + 1] ? Infinity : -here(cuts[k + 1]!, k + 1).max[2], z0: -datum(k + 1) }] : []))));
  const outside = (b: SimBox): number => Math.max(...all.min.map((v, a) => Math.max(v - b.min[a]!, b.max[a]! - all.max[a]!)));
  const over = outside(box);
  if (over > g.tol) doubt([`목표 모양이 소재 밖으로 ${fmtNum(over)} ${u} 나갑니다. 소재 안만 견줬습니다.`]);
  more.forEach((s, k) => {
    const far = outside(theirs[k]!);
    if (!fixed || !s.given || k + 1 === lead || far <= g.tol) return;
    doubt([many ? `${names[k + 1]!}에 적은 소재가 견준 소재 밖으로 ${fmtNum(far)} ${u} 나갑니다.` : `아래에서 깎는 프로그램에 적은 소재가 위에서 깎는 프로그램의 소재 밖으로 ${fmtNum(far)} ${u} 나갑니다. 위에서 깎는 프로그램의 소재로 견줬습니다.`]);
  });
  const from = user ? '깎기 탭에서 정한 소재' : lead > 0 ? `${names[lead]!}에 적은 소재` : lead === 0 ? '파일에 적은 소재' : many ? '모든 물림의 절삭 범위와 목표 모양을 모두 담는 상자' : below ? '두 프로그램의 절삭 범위와 목표 모양을 모두 담는 상자' : '절삭 범위와 목표 모양을 모두 담는 상자';
  if (below) return { box: all, from };
  if (fixed && box.min[2] - own.min[2] > g.tol) out.notes.push([`목표 모양의 아랫면(Z ${fmtNum(box.min[2])}) 밑에 남은 소재는 견주지 않았습니다.`]);
  const bottom = Math.max(all.min[2], box.min[2]);
  return { box: { min: [all.min[0], all.min[1], bottom], max: all.max }, from };
}

const around = (list: readonly SimBox[]): SimBox => ({ min: [0, 1, 2].map((a) => list.reduce((v, b) => Math.min(v, b.min[a]!), Infinity)) as SimBox['min'], max: [0, 1, 2].map((a) => list.reduce((v, b) => Math.max(v, b.max[a]!), -Infinity)) as SimBox['max'] });

/** 597차: 같은 쪽 물림들의 어림한 윗면. 원점(z0)이 같은 물림들은 하나라도 그 아래를 깎으면(low) 원점이고, 원점이 다른 것들 가운데서는 가장 높은 것 */
function topOf(list: readonly { top: number; low: number; z0: number }[]): number {
  if (list.length === 1) return list[0]!.top;
  return list.reduce((z, x) => Math.max(z, list.some((y) => Math.abs(y.z0 - x.z0) < 1e-6 && y.low < y.z0 - 1e-9) ? x.z0 : x.top), -Infinity);
}

/** 597차: 같은 쪽 물림들의 소재 어림(한 좌표로 옮긴 것들). 절삭 범위를 모두 아는 물림들이면 이어 적은 한 프로그램과 같은 셈(defaultStock)으로 */
export function roughStock(list: readonly Rough[], units: 'mm' | 'inch'): SimBox {
  if (list.length === 1) return list[0]!.stock;
  const all = around(list.map((x) => x.stock));
  const cuts = list.flatMap((x) => x.cut ?? []);
  if (cuts.length < list.length) return all;
  const top = topOf(list.map((x) => ({ top: x.stock.max[2], low: x.cut!.min[2], z0: x.z0 })));
  const one = defaultStock({ cutBounds: around(cuts), units, z0: top }, list.reduce((r, x) => Math.max(r, x.r), 0))!;
  return { min: one.min, max: [one.max[0], one.max[1], top] };
}

/** 상자의 여덟 모서리를 옮겨 담는 상자 */
function cornersOf(b: SimBox, m: Affine): SimBox {
  const out: SimBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const p = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    applyAffine(m, [0, 1, 2].map((a) => ((k >> a) & 1 ? b.max : b.min)[a]!), p);
    for (const a of [0, 1, 2] as const) {
      out.min[a] = Math.min(out.min[a], p[a]!);
      out.max[a] = Math.max(out.max[a], p[a]!);
    }
  }
  return out;
}

/** 이 앱이 저장한 STL의 마디에 맞춘 격자(소재가 더 크면 칸을 이어 넓힌다). 맞출 수 없으면 null */
function latticeSpec(g: GoalIn, box: SimBox): GridSpec | null {
  const l = g.stl.lattice;
  if (!g.stl.own || !l) return null;
  const axis = (a: 0 | 1, from: number, d: number, n: number): [number, number] => {
    // 소재의 가장자리가 마디에 있을 때만
    const more = [(from - box.min[a]) / d, (box.max[a] - from) / d - (n - 1)].map((v) => (Math.abs(v - Math.round(v)) < 0.02 ? Math.max(0, Math.round(v)) : 0));
    return [from - more[0]! * d, n + more[0]! + more[1]!];
  };
  const [dx, dy] = [l.dx * g.f, l.dy * g.f];
  const at = (a: 0 | 1, v: number): number => v * g.f + g.m[9 + a]!;
  const [x0, nx] = axis(0, at(0, l.x0), dx, l.nx);
  const [y0, ny] = axis(1, at(1, l.y0), dy, l.ny);
  return nx * ny > MAX_GRID_NODES ? null : { x0, y0, nx, ny, dx, dy, top: Math.max(box.max[2], g.box.max[2]), bottom: box.min[2] };
}

/** 깎아 볼 수 없는 프로그램이 있으면 그 까닭 */
function uncut(docs: readonly MillDoc[], names: Names): Mixed | null {
  for (const [k, { nc, scene }] of docs.entries()) {
    const { lathe, rotaryAxes } = sceneFeatures(scene);
    const why = simBlocker({ kind: nc.kind, lathe: lathe || !!nc.lathe, rotaryAxes, text: sourceText(nc.source), hasCut: hasCutMoves(nc.moves), dirs: nc.dirs, faces: nc.faces, moves: nc.moves });
    if (why) return blocked(k, why, docs.length < 2, names);
  }
  return null;
}

/** 두 프로그램, 또는 목표 모양과 프로그램 하나(592차: 아래에서 깎는 것까지 둘, 597차: 물림마다 하나씩) */
function ncSetup(docs: readonly MillDoc[], o: ShapeOptions, goal?: GoalIn): ShapeReady | Mixed {
  const [a, b] = docs as [MillDoc, MillDoc | undefined];
  const { units } = a.nc;
  const names = goal?.names ?? SIDES;
  /** 더한 물림(k = docs의 번호) */
  const fit = (k: number): GoalIn['more'][0] | undefined => goal?.more[k - 1];
  const fs = docs.map(({ nc }) => (nc.units === units ? 1 : units === 'inch' ? 1 / 25.4 : 25.4));
  const why = uncut(docs, names);
  if (why) return why;
  // 면: 깎기 탭에서 고른 면(고르지 않았으면 처음 고르는 면)과, 견준 파일의 같은 면(면을 나누지 않는 프로그램은 똑바로 선 면)
  const faces = docs.map(({ nc }) => (nc.faces ? faceRows(nc.moves, nc.faces) : null));
  const own = faces[0] && pickFace(faces[0].rows, o.face)!;
  const up = !own || own.id === 0;
  const other = faces[1] ? faces[1].rows.find((r) => (up ? r.id === 0 : faceKey(r.face) === faceKey(own.face))) : null;
  if (b && !goal && (faces[1] ? !other : !up)) return [own && faceKey(own.face) === o.face ? '깎기 탭에서 고른 면을 견준 파일에서는 깎지 않아 깎은 모양을 견주지 않습니다.' : '두 파일에 같은 방향에서 깎는 면이 없어 깎은 모양을 견주지 않습니다.'];
  const picked = docs.map((_, k) => (!k ? own : goal ? fit(k)!.row : (other ?? null)));

  const rowsA = readRows(a.nc, o.tools);
  const tables = docs.map(({ nc }, k) => (k ? tableFor(o.tools, rowsA, readRows(nc, {}), fs[k]!) : ([o.tools, new Set<string>()] as const)));
  /** 621차: 프로그램마다 반경 보정으로 옮긴 길 */
  const comps: (Comp | null)[] = [];
  const sides = docs.map(({ nc }, k): Side & ReturnType<typeof faceStock> => {
    const rows = k ? readRows(nc, tables[k]![0]) : rowsA;
    const maxR = rows.reduce((r, x) => Math.max(r, x.tool.diameter / 2), 0);
    const face = picked[k];
    const { via } = (comps[k] = compOf(nc, rows, o.as ?? null)) ?? {};
    const wide = via ? wideNc(nc, via) : nc;
    const s = face ? { ...faceStock({ ...nc, faces: nc.faces! }, face, maxR), ...(via ? { stock: faceStock({ ...wide, faces: wide.faces! }, face, maxR).stock } : {}) } : { flags: nc.moves.flags, skip: null, back: null, stock: defaultStock({ stock: nc.stock ?? null, cutBounds: wide.cutBounds ?? null, units: nc.units, moves: wide.moves, z0: k ? goal?.more[k - 1]!.z0 : 0 }, maxR) };
    return { ...s, f: fs[k]!, rows, blunt: bluntOf(nc, rows), label: (n) => (n < 0 ? ['공구 없음'] : asMixed(toolLabel(nc, n))), written: !!nc.stock && !(face && face.id) };
  });

  const out: Pick<ShapeReady, 'doubts' | 'notes'> = { doubts: [], notes: [] };
  const face = own ? faceKey(own.face) : 'up';
  if (goal && !sides.every((s) => s.stock)) return ['깎기 범위를 알 수 없어 깎은 모양을 견주지 않습니다.'];
  const base = goal ? goalStock(goal, sides, o.stock(face), out, units, docs.map(({ nc }, k) => (nc.faces ? null : ((comps[k]?.via ? wideNc(nc, comps[k]!.via!) : nc).cutBounds ?? null)))) : stockFor(sides, o.stock(face), out, units);
  if (!base || typeof base === 'string') return [base || '깎기 범위를 알 수 없어 깎은 모양을 견주지 않습니다.'];
  const { tools, fixable } = pairTools(sides, out, units, names, goal?.seq);
  const many = !!goal && manySetups(goal);
  for (const [k, [, left]] of tables.entries()) ownOnly(left, sides[0]!, out, many ? names[k]! : undefined);

  // 더한 물림은 그 문서의 좌표로 본다: 아래에서 깎으면 격자의 바닥이, 옆에서 깎으면 그 옆면이 그 프로그램의 소재 윗면이다
  const looks = docs.map(({ nc }, k) => {
    const [s, on, blind] = [sides[k]!, fit(k), compBlind(comps[k]!, nc.moves.count)];
    return on ? look(nc, s.flags, on.under ? (on.to[9 + on.axis]! - base.box.min[on.axis]) / s.f : (base.box.max[on.axis] - on.to[9 + on.axis]!) / s.f, 1, s.back, blind) : look(nc, s.flags, base.box.max[2], s.f, s.back, blind);
  });
  const doubt = (list: (Mixed | null)[], soft = false): void => {
    for (const text of perSide(list, names, goal?.seq)) out.doubts.push({ text, ...(soft ? { soft } : {}) });
  };
  if (goal) {
    doubt(docs.map(({ nc }) => (lostOf(nc).length ? mix`부르는 프로그램을 찾지 못해 빼고 깎았습니다: ${fileList(lostOf(nc))}` : null)));
    doubt(docs.map(({ nc }) => ((t) => (t ? [t.text] : null))(cutOf(nc))));
  }
  // 더한 프로그램의 알림은 다른 데서 볼 수 없다
  for (const [k, s] of (goal?.more ?? []).entries()) {
    const says = (t: Mixed): void => doubt(docs.map((_, j) => (j === k + 1 ? t : null)));
    const items = docs[k + 1]!.nc.warnItems.filter((w) => w.lines.length && !TIME_NOTE.test(w.text));
    const lines = new Set(items.flatMap((w) => w.lines)).size;
    // 596차: 같은 파일의 다음 프로그램이면 열어 볼 파일이 따로 없다
    if (s.here) {
      for (const w of items.slice(0, 5)) says(mix`${lineAtLabel({ job: null }, w.line)}: ${w.text}`);
      if (items.length > 5) says([`그리지 않거나 어림한 줄이 모두 ${fmtInt(lines)}개입니다.`]);
    } else if (lines) says([`그리지 않거나 어림한 줄이 ${fmtInt(lines)}개 있습니다. 그 파일을 열면 줄마다 볼 수 있습니다.`]);
  }
  doubt(sides.map((s) => s.skip && [`고른 면 밖에서 깎거나 방향을 모르는 절삭 ${fmtInt(s.skip.count)}개는 견주지 않았습니다.`]));
  doubt(looks.map((l) => (l.lost ? [`자리를 몰라 깎지 않은 이동 ${fmtInt(l.lost)}개`] : null)));
  doubt(looks.map((l) => (l.start ? [`시작 자리를 몰라 어림한 절삭 ${fmtInt(l.start)}개`] : null)), true);
  // 보정: 두 쪽에 똑같이 있는 구간은 얼마를 옮기든 함께 옮긴다(서로 반대쪽에서 깎는 프로그램이면 아니다)
  doubt(looks.map((l, k) => {
    let n = 0;
    for (const [key, c] of l.comp) if (goal || looks[1 - k]?.comp.get(key) !== c) n += c;
    return n ? [`반지름 보정(G41/G42)을 켠 절삭 ${fmtInt(n)}개는 보정량을 몰라 적은 길로 깎았습니다.`] : null;
  }));
  const wcs = docs.map(({ nc }, k) => [...looks[k]!.wcs].sort((x, y) => x - y).map((v) => o.wcs(v, nc.dialect)));
  doubt(wcs.map((l) => (l.length > 1 ? mix`작업 좌표계를 둘 이상 쓰는데(${fileList(l)}) 서로의 자리를 몰라 적은 좌표 그대로 겹쳐 깎았습니다.` : null)));
  if (b && !goal && wcs[0]!.length === 1 && wcs[1]!.length === 1 && wcs[0]![0] !== wcs[1]![0]) out.notes.push(mix`작업 좌표계가 다르지만(${fileText(wcs[0]![0]!)} → ${fileText(wcs[1]![0]!)}) 원점이 같은 자리라고 보고 견줬습니다.`);

  const moves = docs.map(({ nc }, k): SimMoves => {
    const m = nc.moves;
    const s = sides[k]!;
    // 어디서 오는지 모르는 급속은 깎지 않는다(시작점이 화면의 원점이라 소재를 가로지른 것처럼 된다)
    let { flags } = s;
    if (flags === m.flags) flags = flags.slice();
    for (let i = 0; i < m.count; i++) if (m.kind[i] === MOVE_RAPID && flags[i]! & FLAG_START_EST) flags[i] = flags[i]! | FLAG_MACHINE_EST;
    // 592차: 더한 물림은 그 문서의 화면 → 그 면 → 첫째의 면(단위까지), 아래에서 깎으면 Z의 부호를 뒤집은 자리. 599차: 옆에서 깎으면 그 축이 위인 좌표로 돌리고 나서
    const on = fit(k);
    const seen = on && composeAffine(on.to, s.back ?? Float64Array.from(ID));
    const back = seen ? ((at) => (on.under ? composeAffine(MIRROR, at) : at))(on.axis === 2 ? seen : composeAffine(stood(on.axis), seen)) : s.f === 1 ? s.back : times(s.back, s.f);
    const written: SimMoves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep, ...(back ? { back } : {}) };
    const { via } = comps[k] ?? {};
    return via ? widenMoves(written, via) : written;
  });
  /** 축마다 그 축에서 깎는 물림들이 쓸고 지난 넓이 */
  const area = [0, 0, 0];
  moves.forEach((m, k) => {
    const radius = new Map(tools[k]!.map((t) => [t.number, t.tool.r]));
    const { axis, under } = fit(k) ?? { axis: 2, under: false };
    area[axis]! += sweepArea(m, (i) => radius.get(m.tool[i]!) ?? 0, under ? -base.box.min[axis] : base.box.max[axis], m.back);
  });
  return finish(moves, tools, base, out, { units, fixable, area, fs, frame: own?.face.frame ?? null, face, many: !!faces[0] && faces[0].rows.length > 1, faceName: own && (own.id || faces[0]!.rows.length > 1) ? faceName(own.face, manyWcs(faces[0]!.rows) && own.face.wcs >= 0 ? o.wcs(own.face.wcs, a.nc.dialect) : null) : null }, o, goal);
}

/** 599차: X · Y · Z → 축 a가 위인 좌표(flip.ts Axis와 같은 차례) */
const stood = (a: number): Affine => Float64Array.from({ length: 12 }, (_, k) => (k < 9 && k % 3 === (a + 1 + Math.floor(k / 3)) % 3 ? 1 : 0));
const MIRROR = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, -1, 0, 0, 0]);
const asMixed = (t: string | Mixed[number]): Mixed => [t];

/** 날 끝 모양을 적지 않은 공구: 종류를 모르고 이름과 주석에도 평 엔드밀이라는 말이 없다 */
export function bluntOf(nc: NcPayload, rows: readonly SimToolRow[]): Set<number> {
  const hints = toolHintsFromSource((i) => sourceLine(nc.source, i), nc.source.lineCount, nc.tools);
  return new Set(rows.filter((r) => r.kindFrom === 'default' && !FLAT_NAME.test(`${nc.tools.find((t: NcTool) => t.number === r.number)?.name ?? ''} ${hints.get(r.number)?.text ?? ''}`)).map((r) => r.number));
}

/** 변환 뒤에 f를 곱한 것(null = 그대로) */
function times(m: Affine | null, f: number): Float64Array {
  return Float64Array.from(m ?? ID, (v) => v * f);
}

/** 함께 쓸 소재 */
function stockFor(sides: readonly Side[], user: SimBox | null, out: Pick<ShapeReady, 'doubts'>, units: 'mm' | 'inch'): { box: SimBox; from: string } | null {
  if (user) return { box: user, from: '깎기 탭에서 정한 소재' };
  const [a, b] = sides.map((s) => boxTimes(s.stock, s.f));
  if (!a || !b) return null;
  const box: SimBox = { min: a.min.map((v, i) => Math.min(v, b.min[i]!)) as SimBox['min'], max: a.max.map((v, i) => Math.max(v, b.max[i]!)) as SimBox['max'] };
  const [w0, w1] = sides.map((s) => s.written);
  if (w0 && w1 && !a.min.every((v, i) => near(v, b.min[i]!) && near(a.max[i]!, b.max[i]!))) {
    const u = unitLabel(units);
    out.doubts.push({ text: mix`파일에 적은 소재가 다릅니다(${size(a, u)} → ${size(b, u)}). 둘을 모두 담는 상자에서 깎았습니다.` });
  }
  return { box, from: w0 && w1 ? '파일에 적은 소재' : w0 || w1 ? '한쪽 파일에 적은 소재와 다른 쪽의 절삭 범위를 모두 담는 상자' : '두 쪽의 절삭 범위로 어림한 소재' };
}

function finish(moves: readonly SimMoves[], tools: readonly ShapeSide['tools'][], base: { box: SimBox; from: string }, out: Pick<ShapeReady, 'doubts' | 'notes'>, x: { units: 'mm' | 'inch'; fixable: boolean; area: readonly number[]; fs: readonly number[]; frame: ArrayLike<number> | null; face: string; many: boolean; faceName: string | null }, o: ShapeOptions, goal?: GoalIn): ShapeReady {
  const { box } = base;
  const grid = goal ? latticeSpec(goal, box) : null;
  /** 축 a를 위로 놓은 격자 */
  const specOf = (a: number): GridSpec => {
    const [min, max] = [box.min, box.max].map((p) => [p[(a + 1) % 3]!, p[(a + 2) % 3]!, p[a]!]) as [SimBox['min'], SimBox['max']];
    const long = Math.max(max[0] - min[0], max[1] - min[1]);
    return gridFor({ min, max }, o.cells ?? autoLongCells(longCellsFor('auto', o.phone, o.memory), long, x.area[a]!, o.phone));
  };
  const spec = grid ?? specOf(2);
  const more = goal?.more ?? [];
  const sided = [0, 1].map((a) => (more.some((s) => s.axis === a) ? specOf(a) : null)) as [GridSpec | null, GridSpec | null];
  const seq = goal?.seq ?? moves.map((_, k) => k);
  const sides = seq.map((k): ShapeSide => ({ moves: moves[k]!, tools: tools[k]!, scale: k && moves[k]!.back ? x.fs[k]! : 1, ...(more[k - 1]?.under ? { under: true } : {}), ...((a) => (a === 0 || a === 1 ? { across: a } : {}))(more[k - 1]?.axis) }));
  const seen = (k: number): Seen => ({ to: k ? invertAffine(more[k - 1]!.to)! : Float64Array.from(ID), units: x.fs[k] === 1 ? x.units : x.units === 'mm' ? 'inch' : 'mm' });
  const below = seq.find((k) => more[k - 1]?.under && more[k - 1]!.axis === 2);
  return { input: { spec, tol: goal?.tol ?? (x.units === 'inch' ? SHAPE_TOL / 25.4 : SHAPE_TOL), sides, ...(goal ? { goal: { m: goal.m, own: !!grid, whole: goal.stl.closed && goal.stl.matched } } : {}), ...(below ? { flip: true } : {}), ...(sided[0] || sided[1] ? { across: sided } : {}) }, ...(below ? { flip: seen(below) } : {}), ...(goal && manySetups(goal) ? { setups: seq.map((k) => ({ ...seen(k), name: goal.names[k]!, of: k, way: { axis: more[k - 1]?.axis ?? 2, under: !!more[k - 1]?.under } })) } : {}), units: x.units, ...base, ...out, fixable: x.fixable, frame: x.frame, face: x.face, many: x.many, faceName: x.faceName, moves: moves.reduce((n, m) => n + m.count, 0) };
}

/** 판재 재료의 길이에 f를 곱한 것 */
function panelTimes(s: PanelSimSource, f: number): PanelSimSource {
  if (f === 1) return s;
  const all = (l: readonly number[]): number[] => l.map((v) => v * f);
  return {
    ...s,
    board: s.board && { length: s.board.length * f, width: s.board.width * f, thickness: s.board.thickness * f },
    outline: s.outline && all(s.outline),
    tools: s.tools.map((t) => (t.diameter === undefined ? t : { ...t, diameter: t.diameter * f })),
    items: s.items.map((it) =>
      it.type === 'drill' ? { ...it, holes: all(it.holes) } : it.type === 'region' ? { ...it, rings: it.rings.map(all), z: it.z * f } : { ...it, path: it.path.map((p) => ({ x: p.x * f, y: p.y * f, z: p.z * f, ...(p.arc ? { arc: { ...p.arc, cx: p.arc.cx * f, cy: p.arc.cy * f } } : {}) })) },
    ),
  };
}

function panelSetup(a: PanelSimSource | undefined, b: PanelSimSource | undefined, o: ShapeOptions): ShapeReady | Mixed {
  for (const [k, s] of [a, b].entries()) {
    const why = panelBlocker(s);
    // 윗면 가공이 없는 판도 견줄 수 있다(다른 쪽에만 있는 가공이 차이다) — 둘 다 없으면 깎을 것이 없다
    if (why && (why.code === 'panel' || (!a!.items.length && !b?.items.length))) return blocked(k, why);
  }
  const { units } = a!;
  const f = units === b!.units ? 1 : units === 'inch' ? 1 / 25.4 : 25.4;
  const src = [a!, { ...panelTimes(b!, f), units }] as const;
  const rowsA = panelToolRows(src[0], o.tools);
  const [table, left] = tableFor(o.tools, rowsA, panelToolRows(src[1], {}), 1);
  const sides = src.map((s, k): Side => {
    const rows = k ? panelToolRows(s, table) : rowsA;
    // 판재 파일은 구멍의 지름과 깊이까지만 적는다 — 날 끝 모양은 파일이 말하지 않은 것이라 모르는 것으로 세지 않는다(두 쪽을 같은 끝으로 깎는다)
    return { f: 1, rows, blunt: new Set(), label: (n) => [fileText(rows[n]!.key!.replace('panel:', ''))], stock: panelStock(s, (t) => rows[t]!.tool.diameter / 2), written: !!s.board };
  }) as [Side, Side];
  const out: Pick<ShapeReady, 'doubts' | 'notes'> = { doubts: [], notes: [] };
  const base = stockFor(sides, o.stock('up'), out, units);
  if (!base) return ['깎기 범위를 알 수 없어 깎은 모양을 견주지 않습니다.'];
  const { tools, fixable } = pairTools(sides, out, units);
  ownOnly(left, sides[0], out);
  // 엣지 밴딩은 깎기가 아니다
  const codes = ['side', 'bottom', 'unsupported', 'no-shape'] as const;
  for (const code of codes) for (const text of perSide(src.map((s) => {
    const n = s.skipped.filter((x) => x.code === code).length;
    return n ? joinMixed([[`깎아 보지 않은 가공 ${fmtInt(n)}개`], [PANEL_SKIP_TEXT[code]]]) : null;
  }))) out.doubts.push({ text });
  const moves = sides.map((s, k) => panelSimMoves(src[k]!, (t) => s.rows[t]!.tool.diameter / 2, base.box));
  return finish(moves, tools, base, out, { units, fixable, area: [0, 0, moves[0]!.area + moves[1]!.area], fs: [1, 1], frame: null, face: 'up', many: false, faceName: null }, o);
}
