/**
 * 626차: 구멍마다의 공정 점검(순수 셈 — 화면은 src/app/hole-ui.ts). 자리마다 들어간 공구를 차례대로 모으고, 빠진 공정 · 얕은 드릴 · 어긋난 차례를 말한다.
 *
 * - **들어간 것**(readHits): 고정 사이클의 구멍(NcHoles), 고정 사이클 없이 G1로 곧장 내려갔다 나온 것(구멍을 내는 공구만), 온 바퀴를 도는 원호(원호로 넓힘 · 나사 밀링).
 * - **공구의 갈래**(kindOf): 사용자가 고른 것 → 탭 사이클 → 이름의 낱말 → 리밍 · 보링 사이클 → 공구 표의 종류 → 드릴 사이클에서 짐작. 무엇을 보고 알았는지(by)를 함께 준다.
 * - **깊이**: 공구 끝의 자리와, 드릴 끝의 원뿔을 뺀 온 지름의 자리(끝 + 반지름 ÷ tan(끝 각의 반)). 구멍의 윗면은 파일에 없으므로 깊이가 아니라 좌표로 견준다.
 * - **자리**(sitesOf): 같은 면 · 같은 축 · 같은 좌표계에서 same 안에 있는 것. 원점을 프로그램이 정한(G10) 좌표계끼리는 화면의 자리가 곧 실제 자리라 함께 본다.
 *   서로 다른 공구의 중심이 작은 쪽 반지름 안에서 어긋난 것은 한 자리로 보고 어긋났다고 말한다. 같은 공구가 든 것은 일부러 겹쳐 뚫은 것(줄지어 뚫기)일 수 있어 묶지 않는다.
 * - **묶음**(groupsOf): 들어간 공구의 차례가 같은 자리.
 *
 * | 말하는 것(code) | 언제 | 일부러 그러는 것이라 말하지 않는 것 |
 * |---|---|---|
 * | order | 탭 · 리머 · 나사 밀링이 구멍이 나기 전에 들어가고 드릴이 뒤에 옴 | 카운터보어를 드릴보다 먼저(자리를 먼저 파고 뚫는 일은 흔하다), 드릴 뒤의 스폿(모따기) |
 * | nodrill | 탭 · 리머 · 나사 밀링 앞에 구멍을 낸 공구가 없음 | 스폿 없이 뚫은 드릴, 구멍 없이 든 보링(주물의 구멍) |
 * | shallow | 탭 · 리머 · 보링 · 나사 밀링이 앞 드릴의 온 지름보다 깊음 | 온 지름이 소재의 아랫면을 지난 구멍 |
 * | narrow | 앞에서 더 크고 더 깊게 뚫어 이 공구가 닿지 않음 | 큰 드릴 뒤에 작은 드릴로 더 깊이 |
 * | twice | 같은 공구나 지름이 같은 드릴이 더 깊지 않게 다시 들어감 | 얕게 자리를 잡고 더 깊이, 보링의 마무리 되풀이, 탭 뒤에 칩을 털러 든 드릴 |
 * | offset | 공구마다의 중심이 조금 어긋남 | 큰 자리 안의 치우친 작은 구멍 |
 * | cone | 드릴의 끝만 아랫면을 지나고 온 지름은 못 지남 | — |
 * | size | 탭 드릴의 지름이 바깥지름 − 피치에서 사용자의 한계보다 멂 | 한계를 넣지 않음 |
 * | missing · swapped · other | 두 배 넘게 많은 묶음과 견주어 공구가 빠짐 · 차례가 다름 · 탭이나 리머의 앞 공구 하나가 다름 | 두 배가 되지 않는 묶음 |
 * | uneven | 같은 차례의 다른 자리와 견주어 한 공구만 깊이가 다름 | 모든 공구가 같은 만큼 어긋난 것(높이가 다른 면) |
 *
 * 일의 양: 이동 수 + 구멍 수 × (자리에 든 공구 수의 제곱) + 묶음 수의 제곱. 자리는 칸(해시)으로 찾는다.
 */
import { applyAffine } from './affine';
import { MOVE_ARC, MOVE_DRILL, MOVE_FEED, MOVE_RAPID, FLAG_MACHINE_EST, type NcCompRun, type NcFaces, type NcHoles } from './model';
import { pitchOf } from './sim/cond';
import { faceAt, faceBack } from './sim/face';

export type HoleKind = 'center' | 'drill' | 'ream' | 'bore' | 'cbore' | 'csink' | 'tap' | 'circle' | 'thread';
export const HOLE_KINDS: readonly HoleKind[] = ['center', 'drill', 'ream', 'bore', 'cbore', 'csink', 'tap', 'circle', 'thread'];
/** 갈래를 무엇에서 알았나 */
export type KindBy = 'user' | 'name' | 'cycle' | 'shape' | 'guess';

/** 공구 하나에서 아는 것(길이는 그 프로그램의 단위, 모르면 0) */
export interface HoleTool {
  number: number;
  name: string;
  dia: number;
  /** 끝 각(도)과, 평평한 끝의 지름 */
  angle: number;
  flat?: number;
  kind: HoleKind | null;
  by: KindBy;
  /** 나사의 바깥지름과 피치, 피치를 무엇에서 알았나 */
  tap?: { dia: number; pitch: number; from: 'name' | 'program' | 'coarse' | null };
}
/** 공구 표의 한 줄에서 넘겨받는 것(sim/tool.ts SimToolRow) */
interface HoleToolRow {
  number: number;
  tool: { kind: string; diameter: number; angle: number; tip?: number };
  diameterFrom: string;
  kindFrom: string;
}
interface HoleNc {
  kind: 'gcode' | 'heidenhain';
  units: 'mm' | 'inch';
  moves: { count: number; kind: Uint8Array; points: Float64Array; line: Uint32Array; tool: Int32Array; flags: Uint16Array; wcs: Uint8Array; arc: Int32Array };
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array };
  tools: readonly { number: number; name?: string }[];
  holes?: NcHoles;
  faces?: NcFaces;
  taps?: number[];
  compRuns?: readonly NcCompRun[];
  breaks?: { base: readonly number[] };
}
export interface HoleProgram {
  nc: HoleNc;
  tools: ReadonlyMap<number, HoleTool>;
}

/** 구멍 자리에 한 번 들어간 것. 길이는 첫 프로그램의 단위 */
interface HoleHit {
  prog: number;
  tool: number;
  kind: HoleKind | null;
  by: KindBy;
  dia: number;
  /** 축을 따라 잰 자리(작을수록 깊다): 공구 끝, 온 지름(모르면 null), 들어가기 시작한 데 */
  tip: number;
  full: number | null;
  top: number;
  /** 축에 직교한 두 좌표 */
  u: number;
  v: number;
  move: number;
  line: number;
  way: 'cycle' | 'line' | 'circle';
  tap?: HoleTool['tap'];
  /** 자리의 중심에서 어긋난 거리(어긋난 것을 한 자리로 묶었을 때만) */
  off: number;
}
/** 같은 공구가 잇달아 든 것 */
export interface HoleStep {
  prog: number;
  tool: number;
  kind: HoleKind | null;
  dia: number;
  tip: number;
  full: number | null;
  dives: HoleHit[];
}
export interface HoleSite {
  u: number;
  v: number;
  /** 면의 번호, 축(0 X · 1 Y · 2 Z)과 공구가 선 쪽(+1 · −1), 작업 좌표계(255 = 모름) */
  face: number;
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  wcs: number;
  steps: HoleStep[];
  group: number;
}
export type HoleCode = 'order' | 'nodrill' | 'shallow' | 'narrow' | 'twice' | 'offset' | 'cone' | 'size' | 'missing' | 'swapped' | 'other' | 'uneven';
/** 말할 것 하나. 같은 말은 자리를 모은다 */
export interface HoleFinding {
  code: HoleCode;
  /** 1 공구가 부러질 수 있음, 2 확인할 것, 3 묶음과 다름 */
  level: 1 | 2 | 3;
  /** 이 말을 하는 단계의 공구와, 견준 단계의 공구 */
  tool: number;
  prog: number;
  mate: number;
  mateProg: number;
  /** 값들: shallow [이 공구 끝, 앞 공구의 온 지름, 모자란 길이] · narrow [이 지름, 앞 지름] · offset [거리] · cone [온 지름, 모자란 길이] · size [드릴 지름, 바깥지름 − 피치, 차] · uneven [이 끝, 묶음의 끝] */
  values: number[];
  /** missing: 빠진 공구들 */
  gone: Pick<HoleStep, 'prog' | 'tool' | 'kind'>[];
  /** 견준 묶음 */
  group: number;
  /** 아랫면을 몰라 통하는 구멍인지 알 수 없음(shallow) */
  open: boolean;
  sites: number[];
  /** 자리마다 짚을 이동 */
  moves: { prog: number; move: number }[];
}
export interface HoleGroup {
  steps: { prog: number; tool: number; kind: HoleKind | null }[];
  sites: number[];
}
export interface HoleReport {
  sites: HoleSite[];
  groups: HoleGroup[];
  findings: HoleFinding[];
  /** 축에서 기울었거나 면을 몰라 넣지 않은 구멍의 수 */
  lost: number;
}
export interface HoleAsk {
  /** 같은 자리로 볼 거리 */
  same: number;
  /** 탭 · 리머의 끝 밑에 남길 온 지름의 길이 */
  spare: number;
  /** 탭 드릴 지름의 차의 한계(null = 보지 않음) */
  limit: number | null;
  /** 똑바로 선 면의 소재 아랫면 Z(null = 모름) */
  bottom: number | null;
}

// ───────────────────────── 공구의 갈래 ─────────────────────────

const NAMES: readonly (readonly [HoleKind, RegExp])[] = [
  ['thread', /THREAD\s*-?\s*MILL|GEWINDEFR|나사\s*(?:밀링|엔드밀)|スレッドミル|ねじ切り(?:カッター|フライス)|螺纹铣/i],
  ['center', /CENT(?:ER|RE)\s*-?\s*DR|SPOT(?!\s*-?\s*FACE)|(?:^|[^A-Z])NC\s*-?\s*DRILL|ANBOHR|ZENTRIER|센터\s*드릴|센타\s*드릴|스[폿팟]|スポット|センタ|モミツケ|もみつけ|中心钻|定心钻|点钻/i],
  ['cbore', /COUNTER\s*-?\s*BORE|(?:^|[^A-Z])C\s*['/.-]?\s*BORE|SPOT\s*-?\s*FACE|FLACHSENK|카운터\s*보[어링]|자리\s*파기|ザグリ|座ぐり|沉头孔|锪/i],
  ['csink', /COUNTER\s*-?\s*SINK|(?:^|[^A-Z])C\s*['/.-]?\s*SINK|CHAMF|KEGELSENK|FASE|카운터\s*싱크|접시|모따기|면취|面取|皿|倒角/i],
  // 「M8 TAP DRILL」은 드릴이다
  ['drill', /TAP(?:PING)?\s*-?\s*DRILL|KERNLOCH|기초\s*드릴|탭\s*드릴|下穴/i],
  ['tap', /(?:^|[^A-Z])TAP(?:S|PING)?(?![A-Z])|GEWINDEBOHR|탭|タップ|丝锥|絲攻/i],
  ['ream', /REAM|REIBAHLE|리머|リーマ|铰/i],
  ['drill', /DRILL|BOHRER|드릴|ドリル|钻/i],
  ['bore', /(?:^|[^A-Z])BOR(?:E|ING)|AUSDREH|보링|ボーリング|中ぐり|镗/i],
  ['cbore', /END\s*-?\s*MILL|(?:^|[^A-Z])E\/?M(?![A-Z])|MILL|FR(?:Ä|AE)SER|엔드\s*밀|エンドミル|铣/i],
];
/** 이름이 말하는 갈래 */
const kindByName = (name: string): HoleKind | null => NAMES.find(([, re]) => re.test(name))?.[0] ?? null;

/** 거친 나사의 피치(ISO 261의 1 ~ 64 mm — 「M8」처럼 피치를 적지 않은 이름은 거친 나사다) */
export const COARSE: Readonly<Record<string, number>> = { 1: 0.25, 1.2: 0.25, 1.4: 0.3, 1.6: 0.35, 1.8: 0.35, 2: 0.4, 2.2: 0.45, 2.5: 0.45, 3: 0.5, 3.5: 0.6, 4: 0.7, 4.5: 0.75, 5: 0.8, 6: 1, 7: 1, 8: 1.25, 10: 1.5, 12: 1.75, 14: 2, 16: 2, 18: 2.5, 20: 2.5, 22: 2.5, 24: 3, 27: 3, 30: 3.5, 33: 3.5, 36: 4, 39: 4, 42: 4.5, 45: 4.5, 48: 5, 52: 5, 56: 5.5, 60: 5.5, 64: 6 };
/** 번호로 적은 유니파이 나사의 바깥지름(인치): 0.060 + 0.013 × 번호 */
export const NUMBERED = (n: number): number => 0.06 + 0.013 * n;

/** 탭의 이름이 적은 바깥지름과 피치(mm, 모르면 0) */
export function threadOf(name: string): { dia: number; pitch: number; from: 'name' | 'coarse' | null } {
  // T5 M6 TAP의 M6은 공구 교환일 수 있다(model.ts toolInfoFromComment와 같은 규칙)
  const t = name.replace(/T\d+\s+M0?6(?![\d.,]|\s*[X×*])/gi, '');
  const pitch = pitchOf(t);
  const metric = /(?:^|[^A-Z0-9])M(?:F|J)?\s?(\d+(?:[.,]\d+)?)/i.exec(t);
  if (metric) {
    const dia = Number(metric[1]!.replace(',', '.'));
    return pitch ? { dia, pitch, from: 'name' } : { dia, pitch: COARSE[dia] ?? 0, from: COARSE[dia] ? 'coarse' : null };
  }
  const num = /#\s?(\d{1,2})\s*-\s*\d/.exec(t);
  // 656차: 「NPT1/4-18」의 1/4은 관의 호칭이지 바깥지름이 아니다(피치는 맞다)
  const frac = /(?:^|[^A-Z])(?:NPTF?|BSP[PT]?|P[TFS]|R[CP]|G)\s?\d|\d\s?-?\s?(?:NPTF?|BSP[PT]?|P[TFS])(?![A-Z])/i.test(t) ? null : /(?:(\d+)[\s-]+)?(\d{1,2})\/(\d{1,2})\s*-\s*\d/.exec(t);
  const dia = num ? NUMBERED(Number(num[1])) * 25.4 : frac ? (Number(frac[1] ?? 0) + Number(frac[2]) / Number(frac[3])) * 25.4 : 0;
  return { dia, pitch, from: pitch ? 'name' : null };
}

/** Heidenhain의 사이클 번호와 G 코드에서 아는 갈래. 드릴 사이클은 스폿이나 자리 파기에도 쓰므로 짐작이다 */
const TAPS = { gcode: new Set([74, 84]), heidenhain: new Set([2, 17, 206, 207, 209]) };
const SURE = { gcode: new Map<number, HoleKind>([[76, 'bore'], [85, 'bore'], [86, 'bore'], [88, 'bore'], [89, 'bore']]), heidenhain: new Map<number, HoleKind>([[201, 'ream'], [202, 'bore'], [240, 'center']]) };
/** 뒤에서 앞으로 깎는 보링: 끝과 시작이 뒤집혀 깊이를 견줄 수 없다 */
const BACK = { gcode: 87, heidenhain: 204 };

/** 공구마다의 갈래와 치수. user = 사용자가 고른 갈래 */
export function holeTools(nc: HoleNc, rows: readonly HoleToolRow[], user: (row: HoleToolRow, name: string) => HoleKind | undefined): Map<number, HoleTool> {
  const cycles = new Map<number, Set<number>>();
  const { holes: h, taps = [], moves: m } = nc;
  for (let i = 0; h && i < h.count; i++) {
    const at = cycles.get(h.tool[i]!) ?? new Set();
    cycles.set(h.tool[i]!, at.add(h.cycle[i]!));
  }
  /** 탭 공구가 한 바퀴에 나아가는 거리 */
  const lead = new Map<number, number>();
  for (let k = 0; k < taps.length; k += 3) if (taps[k]! < m.count) lead.set(m.tool[taps[k]!]!, lead.get(m.tool[taps[k]!]!) || taps[k + 2]!);
  const mm = nc.units === 'inch' ? 25.4 : 1;
  const names = new Map(nc.tools.map((t) => [t.number, t.name ?? '']));
  const out = new Map<number, HoleTool>();
  for (const row of rows) {
    const { number, tool } = row;
    const name = names.get(number) ?? '';
    const used = [...(cycles.get(number) ?? [])];
    const named = kindByName(name);
    const own = user(row, name);
    let [kind, by]: [HoleKind | null, KindBy] = [null, 'guess'];
    const sure = used.map((c) => SURE[nc.kind].get(c)).find((x) => x);
    if (own) [kind, by] = [own, 'user'];
    else if (used.some((c) => TAPS[nc.kind].has(c)) || lead.has(number)) [kind, by] = ['tap', 'cycle'];
    else if (named) [kind, by] = [named, 'name'];
    else if (sure) [kind, by] = [sure, 'cycle'];
    else if (row.kindFrom !== 'default') [kind, by] = [tool.kind === 'drill' ? (tool.angle <= 100 ? 'center' : 'drill') : 'cbore', 'shape'];
    else if (used.length) [kind, by] = ['drill', 'guess'];
    let dia = row.diameterFrom === 'default' ? 0 : tool.diameter;
    const deg = /(\d{2,3})\s*(?:°|DEG|도|度)/i.exec(name);
    const angle = deg && row.kindFrom !== 'user' && Number(deg[1]) >= 60 && Number(deg[1]) < 180 ? Number(deg[1]) : tool.kind === 'drill' ? tool.angle : 118;
    let tap: HoleTool['tap'];
    if (kind === 'tap' || kind === 'thread') {
      const got = threadOf(name);
      const d = got.dia ? got.dia / mm : kind === 'tap' ? dia : 0;
      const run = lead.get(number) ?? 0;
      // 「M8」은 거친 나사다. 이송이 그보다 뚜렷이 촘촘하면 가는 나사이고(가장 가는 것이 거친 것의 3할쯤), 그 밖이면 이송이 틀린 것일 수 있어 이름을 따른다
      const fine = got.from === 'coarse' ? (run * mm) / got.pitch : 0.5;
      tap = got.from !== 'name' && run && fine >= 0.3 && fine <= 0.9 ? { dia: d, pitch: run, from: 'program' } : { dia: d, pitch: got.pitch / mm, from: got.from };
      if (kind === 'tap') dia = d;
    }
    out.set(number, { number, name, dia, angle, ...(tool.tip ? { flat: tool.tip } : {}), kind, by, ...(tap ? { tap } : {}) });
  }
  return out;
}

// ───────────────────────── 들어간 것 ─────────────────────────

const STEP = 4000;
const TINY = 1e-6;
/** 온 바퀴로 볼 각 */
const ROUND = 2 * Math.PI * 0.9995;
/** 구멍을 내는 공구: 고정 사이클 없이 곧장 내려간 것도 구멍으로 본다 */
const MAKERS: ReadonlySet<HoleKind | null> = new Set(['center', 'drill', 'ream', 'bore', 'cbore', 'csink', 'tap']);

interface RawHit extends HoleHit {
  face: number;
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  wcs: number;
  /** 원점을 아는 좌표계인가 */
  known: boolean;
}

/** 드릴 끝의 원뿔이 온 지름이 되는 데까지의 길이 */
const coneOf = (dia: number, angle: number): number => dia / 2 / Math.tan((angle * Math.PI) / 360);

function* readHits(p: HoleProgram, prog: number, f: number): Generator<void, { hits: RawHit[]; lost: number }> {
  const { nc, tools } = p;
  const { moves: m, arcs, holes: h, faces, breaks, compRuns = [] } = nc;
  const pts = m.points;
  const hits: RawHit[] = [];
  let lost = 0;
  const backs = new Map<number, Float64Array | null>();
  const backOf = (face: number): Float64Array | null => {
    if (!backs.has(face)) backs.set(face, faces?.list[face] ? faceBack(faces.list[face]!) : null);
    return backs.get(face)!;
  };
  const q = [0, 0, 0];
  const inFace = (face: number, a: ArrayLike<number>, i: number): [number, number, number] => {
    [q[0], q[1], q[2]] = [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
    const back = backOf(face);
    if (back) applyAffine(back, q, q);
    return [q[0]!, q[1]!, q[2]!];
  };
  const base = breaks?.base ?? [];
  /** 원점이 놓인 자리는 처음 쓰는 좌표계에서 잰 것이다. 다른 좌표계의 자리를 하나라도 알면 그 처음 것도 한 틀에 있다 */
  const placed = base.some((v, k) => k % 5 > 0 && k % 5 < 4 && Math.abs(v) > TINY);
  let ref = 0;
  while (ref < m.count - 1 && m.wcs[ref] === 255) ref++;
  let b = 0;
  const known = (i: number): boolean => {
    if (!placed) return false;
    if (b && base[b - 5]! > i) b = 0;
    for (; b < base.length && base[b]! <= i; b += 5);
    return m.wcs[i] === m.wcs[ref] || (b > 0 && Math.hypot(base[b - 4]!, base[b - 3]!, base[b - 2]!) > TINY);
  };
  const push = (face: number, axis: 0 | 1 | 2, sign: 1 | -1, u: number, v: number, tip: number, top: number, i: number, kind: HoleKind | null, way: HoleHit['way'], dia: number): void => {
    const t = tools.get(m.tool[i]!);
    const full = kind === 'drill' ? (dia && t ? tip + coneOf(Math.max(0, dia - (t.flat ?? 0)), t.angle) : null) : tip;
    hits.push({ prog, tool: m.tool[i]!, kind, by: t?.by ?? 'guess', dia: dia * f, tip: tip * f, full: full === null ? null : full * f, top: top * f, u: u * f, v: v * f, move: i, line: m.line[i]!, way, off: 0, face, axis, sign, wcs: m.wcs[i]!, known: known(i), ...(t?.tap ? { tap: { ...t.tap, dia: t.tap.dia * f, pitch: t.tap.pitch * f } } : {}) });
  };
  const faceOf = (i: number): number => (faces ? faceAt(faces, i) : 0);

  // ── 고정 사이클 ──
  const inside = new Set<number>();
  for (let i = 0; h && i < h.count; i++) {
    if (i % STEP === STEP - 1) yield;
    const at = h.move[i]!;
    inside.add(at);
    if (h.cycle[i] === BACK[nc.kind]) continue;
    const face = faceOf(at);
    if (face < 0) {
      lost++;
      continue;
    }
    const [a, c] = [inFace(face, h.top, i), inFace(face, h.bottom, i)];
    const d = [0, 1, 2].map((k) => a[k]! - c[k]!);
    const long = Math.hypot(d[0]!, d[1]!, d[2]!);
    const axis = ([2, 1, 0] as const).find((k) => Math.abs(d[k]!) > long * (1 - 1e-9));
    if (axis === undefined || !(long > TINY)) {
      lost++;
      continue;
    }
    const sign = d[axis]! > 0 ? 1 : -1;
    const [u, v] = axis === 2 ? [a[0], a[1]] : axis === 1 ? [a[0], a[2]] : [a[1], a[2]];
    const t = tools.get(h.tool[i]!);
    push(face, axis, sign, u, v, c[axis]! * sign, a[axis]! * sign, at, t?.kind === 'circle' || t?.kind === 'thread' ? null : (t?.kind ?? null), 'cycle', t?.dia ?? 0);
  }

  // ── G1로 곧장 내려간 것 · 온 바퀴 ──
  let run = 0;
  const side = (i: number): number => {
    while (run && compRuns[run - 1]!.end > i) run--;
    while (run < compRuns.length && compRuns[run]!.end <= i) run++;
    return run < compRuns.length && compRuns[run]!.first <= i ? run : -1;
  };
  /** 마지막 급속 뒤 처음으로 깎는 이송이 시작한 점 */
  let entry = -1;
  for (let i = 0; i < m.count; ) {
    if (i % STEP === STEP - 1) yield;
    const kind = m.kind[i]!;
    const face = faceOf(i);
    if (kind === MOVE_RAPID) entry = -1;
    else if (entry < 0) entry = i;
    if (face < 0 || m.flags[i]! & FLAG_MACHINE_EST) {
      i++;
      continue;
    }
    const s = inFace(face, pts, i);
    let e = inFace(face, pts, i + 1);
    // 원호: 똑바로 선 면의 XY 평면만(기운 면의 원호는 직선 조각이다)
    if (kind === MOVE_ARC && face === 0 && m.arc[i]! >= 0 && !arcs.plane[m.arc[i]!]) {
      const g = m.arc[i]!;
      let [cx, cy] = [arcs.center[g * 3]!, arcs.center[g * 3 + 1]!];
      let r = Math.hypot(s[0] - cx, s[1] - cy);
      // 653차: 적는 자리(mm 0.001 · inch 0.0001)로 반올림한 끝점과 중심은 그만큼씩 어긋난다. 전에는 자리가 딱 떨어지지 않는 원을 온 바퀴로 보지 못했다
      const close = Math.max(nc.units === 'inch' ? 1.5e-4 : 1.5e-3, r * 1e-4);
      let turn = arcs.sweep[g]!;
      let k = i + 1;
      /** 656차: 테이퍼 나사의 나선(반지름이 높이의 1/32씩 바뀌어 원호마다 가운데가 조금씩 비켜남). 앞 원호와 견주고, 가운데는 원호들의 것을 고르게 나눈다 */
      let [px, py, pr, sx, sy, all, most] = [cx, cy, r, cx, cy, 1, r];
      let drift = false;
      for (; k < m.count && m.kind[k] === MOVE_ARC && m.tool[k] === m.tool[i]; k++) {
        const n = m.arc[k]!;
        if (n < 0 || arcs.plane[n] || Math.sign(arcs.sweep[n]!) !== Math.sign(turn)) break;
        const [x, y] = [arcs.center[n * 3]!, arcs.center[n * 3 + 1]!];
        const q = Math.hypot(pts[k * 3]! - x, pts[k * 3 + 1]! - y);
        if (Math.hypot(x - cx, y - cy) > close || Math.abs(Math.hypot(pts[k * 3]! - cx, pts[k * 3 + 1]! - cy) - r) > close) {
          const by = close + Math.abs(pts[k * 3 + 5]! - pts[k * 3 + 2]!) / 16;
          if (by === close || Math.hypot(x - px, y - py) > by || Math.abs(q - pr) > by) break;
          drift = true;
        }
        [px, py, pr, sx, sy, all, most] = [x, y, q, sx + x, sy + y, all + 1, Math.max(most, q)];
        turn += arcs.sweep[n]!;
      }
      if (drift) [cx, cy, r] = [sx / all, sy / all, most];
      if (Math.abs(turn) >= ROUND && r > TINY) {
        const [z0, z1] = [s[2], pts[k * 3 + 2]!];
        const low = Math.min(z0, z1);
        const c = side(i);
        const comp = c < 0 ? null : compRuns[c]!;
        const tool = tools.get(m.tool[i]!);
        const from = entry < 0 ? i : entry;
        const gap = Math.hypot(pts[from * 3]! - cx, pts[from * 3 + 1]! - cy) - r;
        // 안쪽을 도는가: 보정을 켰으면 도는 쪽과 보정의 쪽, 아니면 들어간 데(안쪽이거나, 도는 길 위에서 내려감)
        const within = comp ? (comp.mirror ? 3 - comp.side : comp.side) === (turn > 0 ? 1 : 2) : gap < -close || (gap < close && Math.abs(z1 - z0) > TINY);
        const maybe = !comp && !within && gap < close;
        if (within || maybe) {
          const radius = tool?.dia ? tool.dia / 2 : NaN;
          const path = comp ? r - comp.radius : r;
          const dia = 2 * (path + radius);
          const cut = tool?.kind === 'thread' || (z1 - z0 > TINY && tool?.by !== 'user' && tool?.kind !== 'bore') ? 'thread' : 'circle';
          push(0, 2, 1, cx, cy, low, Math.max(z0, z1), i, cut, 'circle', Number.isFinite(dia) && dia > 0 ? dia : 0);
          if (maybe) hits[hits.length - 1]!.by = 'guess';
          if (maybe) hits[hits.length - 1]!.off = -1;
        }
      }
      i = k;
      continue;
    }
    // 옆으로 가지 않는 이동이 이어진 데
    const still = (a: readonly number[], c: readonly number[]): boolean => Math.abs(a[0]! - c[0]!) < TINY && Math.abs(a[1]! - c[1]!) < TINY;
    if (!still(s, e)) {
      i++;
      continue;
    }
    let k = i;
    let cycle = false;
    /** 들어간 것마다 [가장 깊은 데, 들어가기 시작한 데, 그 이동] */
    const dives: [low: number, high: number, at: number][] = [];
    let last = s[2];
    for (; k < m.count && m.tool[k] === m.tool[i] && faceOf(k) === face; k++) {
      const to = inFace(face, pts, k + 1);
      if (!still(s, to) || m.kind[k] === MOVE_ARC) break;
      cycle ||= inside.has(k);
      if ((m.kind[k] === MOVE_FEED || m.kind[k] === MOVE_DRILL) && to[2] < last - TINY) {
        // 처음 들어간 높이까지 나왔다가 더 깊지 않게 다시 들어가면 두 번째다. 쪼는 것은 다시 들어갈 때마다 더 깊다
        const now = dives[dives.length - 1];
        if (!now || (last >= now[1] - TINY && to[2] >= now[0] - TINY)) dives.push([to[2], last, k]);
        else now[0] = Math.min(now[0], to[2]);
      }
      last = to[2];
      e = to;
    }
    const tool = tools.get(m.tool[i]!);
    const before = i === 0 || m.kind[i - 1] === MOVE_RAPID || m.tool[i - 1] !== m.tool[i];
    const after = k >= m.count || m.kind[k] === MOVE_RAPID || m.tool[k] !== m.tool[i];
    if (!cycle && before && after && tool?.kind && MAKERS.has(tool.kind)) for (const [low, high, at] of dives) if (last > low + TINY) push(face, 2, 1, s[0], s[1], low, high, at, tool.kind, 'line', tool.dia);
    if (m.kind[k - 1] === MOVE_RAPID) entry = -1;
    i = Math.max(k, i + 1);
  }
  return { hits, lost };
}

// ───────────────────────── 자리 ─────────────────────────

interface Seat extends HoleSite {
  hits: RawHit[];
  /** 공구들(어긋난 것을 묶을 때 겹치는지 본다) */
  tools: Set<string>;
}
/** 구멍을 넓히거나 낸 공구(그 뒤의 공구가 지나갈 데를 낸다) */
const OPENS: ReadonlySet<HoleKind | null> = new Set(['drill', 'ream', 'bore', 'cbore', 'circle']);
const smallest = (s: Seat): number => s.hits.reduce((n, x) => (x.dia && x.kind !== 'csink' ? Math.min(n, x.dia) : n), Infinity);

function* sitesOf(hits: readonly RawHit[], same: number): Generator<void, Seat[]> {
  const seats: Seat[] = [];
  const cells = new Map<string, number[]>();
  const size = Math.max(same, 1e-9);
  const near = (cell: Map<string, number[]>, key: string, u: number, v: number, c: number, see: (k: number) => void): void => {
    const [a, b] = [Math.floor(u / c), Math.floor(v / c)];
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const k of cell.get(`${key} ${i} ${j}`) ?? []) see(k);
  };
  const keyOf = (x: Pick<RawHit, 'face' | 'axis' | 'sign' | 'wcs' | 'known'>): string => `${x.face} ${x.axis} ${x.sign} ${x.known ? 'k' : x.wcs}`;
  const keys: string[] = [];
  for (const [n, x] of hits.entries()) {
    if (n % STEP === STEP - 1) yield;
    const key = keyOf(x);
    let [best, gap] = [-1, size * (1 + 1e-9)];
    near(cells, key, x.u, x.v, size, (k) => {
      const d = Math.hypot(seats[k]!.u - x.u, seats[k]!.v - x.v);
      if (d <= gap) [best, gap] = [k, d];
    });
    if (best < 0) {
      best = seats.push({ u: x.u, v: x.v, face: x.face, axis: x.axis, sign: x.sign, wcs: x.wcs, steps: [], group: -1, hits: [], tools: new Set() }) - 1;
      keys.push(key);
      const cell = `${key} ${Math.floor(x.u / size)} ${Math.floor(x.v / size)}`;
      cells.set(cell, [...(cells.get(cell) ?? []), best]);
    }
    seats[best]!.hits.push(x);
    seats[best]!.tools.add(`${x.prog} ${x.tool}`);
  }
  // 어긋난 자리: 작은 쪽의 반지름 안에서 만난다. 반지름의 두 배씩 묶어, 큰 것부터 제 크기의 칸에 넣는다(칸 하나에 드는 자리가 몇 개뿐이다)
  const reach = seats.map((s) => {
    const d = smallest(s);
    return Number.isFinite(d) ? d / 2 : 0;
  });
  const level = (r: number): number => Math.ceil(Math.log2(r));
  const order = seats.map((_, k) => k).filter((k) => reach[k]! > size).sort((a, b) => reach[b]! - reach[a]!);
  const into = new Map<number, number>();
  const root = (k: number): number => (into.has(k) ? root(into.get(k)!) : k);
  let grid = new Map<string, number[]>();
  let now = NaN;
  const bigger: number[] = [];
  for (const k of order) {
    const r = reach[k]!;
    const s = seats[k]!;
    const c = 2 ** level(r);
    const put = (n: number): void => {
      const cell = `${keys[n]} ${Math.floor(seats[n]!.u / c)} ${Math.floor(seats[n]!.v / c)}`;
      const at = grid.get(cell);
      if (at) at.push(n);
      else grid.set(cell, [n]);
    };
    if (c !== now) {
      yield;
      now = c;
      grid = new Map();
      bigger.forEach(put);
    }
    let [best, gap] = [-1, r];
    near(grid, keys[k]!, s.u, s.v, c, (n) => {
      const o = root(n);
      const d = Math.hypot(seats[n]!.u - s.u, seats[n]!.v - s.v);
      if (d < gap && ![...s.tools].some((t) => seats[o]!.tools.has(t))) [best, gap] = [o, d];
    });
    if (best >= 0) into.set(k, best);
    if (best >= 0) for (const t of s.tools) seats[best]!.tools.add(t);
    bigger.push(k);
    put(k);
  }
  for (const [k] of into) {
    const [s, to] = [seats[k]!, seats[root(k)]!];
    for (const x of s.hits) to.hits.push(x);
  }
  const out = seats.filter((_, k) => !into.has(k));
  for (const s of out) {
    s.hits.sort((a, b) => a.prog - b.prog || a.move - b.move);
    // 자리의 중심은 구멍을 처음 낸 공구의 것(센터가 어긋났으면 센터가 어긋난 것이다)
    const [x] = [...s.hits.filter((o) => o.kind !== 'center' && o.kind !== 'csink'), ...s.hits];
    [s.u, s.v] = [x!.u, x!.v];
    // 도는 길 위에 곧장 내려가 도는 것은 바깥일 수도 있다: 다른 공구가 든 자리에서만 구멍으로 본다
    const alone = s.hits.every((o) => o.off < 0);
    s.hits = s.hits.filter((o) => o.off >= 0 || !alone);
    for (const o of s.hits) {
      const d = Math.hypot(o.u - s.u, o.v - s.v);
      o.off = d > size * (1 + 1e-9) ? d : 0;
    }
    for (const o of s.hits) {
      const back = s.steps[s.steps.length - 1];
      if (back && back.prog === o.prog && back.tool === o.tool && back.kind === o.kind) {
        back.dives.push(o);
        if (o.tip < back.tip) [back.tip, back.full] = [o.tip, o.full];
        back.dia = Math.max(back.dia, o.dia);
      } else s.steps.push({ prog: o.prog, tool: o.tool, kind: o.kind, dia: o.dia, tip: o.tip, full: o.full, dives: [o] });
    }
  }
  return out.filter((s) => s.steps.length).sort((a, b) => a.steps[0]!.prog - b.steps[0]!.prog || a.steps[0]!.dives[0]!.move - b.steps[0]!.dives[0]!.move);
}

// ───────────────────────── 말할 것 ─────────────────────────

/** 구멍이 있어야 드는 공구 */
const NEEDS: ReadonlySet<HoleKind | null> = new Set(['tap', 'ream', 'thread']);
const deep = (s: HoleStep): number => s.full ?? s.tip;
/** 나사의 바깥지름이나 그 공구가 내는 지름 */
const sizeOf = (s: HoleStep): number => s.dives[0]!.tap?.dia || s.dia;

type Say = Pick<HoleFinding, 'code' | 'level' | 'values'> & Partial<Pick<HoleFinding, 'gone' | 'group' | 'open'>> & { step: HoleStep; mate?: HoleStep };

/** 그 자리의 공정만 보고 말할 것 */
export function judge(s: Pick<HoleSite, 'steps' | 'axis' | 'sign' | 'face'>, ask: HoleAsk, eps: number): Say[] {
  const out: Say[] = [];
  const { steps } = s;
  const bottom = ask.bottom !== null && s.face === 0 && s.axis === 2 && s.sign === 1 ? ask.bottom : null;
  steps.forEach((e, i) => {
    const prior = steps.slice(0, i).filter((x) => OPENS.has(x.kind));
    const unsure = steps.slice(0, i).some((x) => x.kind === null);
    const size = sizeOf(e);
    // ── 구멍이 있는가 ──
    if (NEEDS.has(e.kind) && !prior.length && !unsure) {
      const later = steps.slice(i + 1).find((x) => x.kind === 'drill' || x.kind === 'circle');
      if (later) out.push({ code: 'order', level: 1, values: [], step: e, mate: later });
      else out.push({ code: 'nodrill', level: 1, values: [], step: e });
    }
    if ((NEEDS.has(e.kind) || e.kind === 'bore') && prior.length) {
      // ── 앞에서 낸 구멍이 이 공구의 끝까지 가는가 ── 이 공구보다 작은 것 가운데 가장 큰 것이 바로 앞의 구멍이다
      const less = prior.filter((x) => x.dia && size && x.dia < size - eps);
      const most = less.reduce((n, x) => Math.max(n, x.dia), 0);
      const ref = less.length ? prior.filter((x) => x.dia >= most * 0.98) : prior;
      const open = ref.reduce((a, x) => (deep(x) < deep(a) ? x : a));
      const [has, want] = [deep(open), e.tip - ask.spare];
      if (want < has - eps && !(bottom !== null && has <= bottom + eps)) out.push({ code: 'shallow', level: e.tip < has - eps && e.kind !== 'bore' ? 1 : 2, values: [e.tip, has, has - want], step: e, mate: open, open: bottom === null });
      // ── 탭 드릴의 지름 ──
      const { tap } = e.dives[0]!;
      if (tap?.pitch && tap.dia && most && ask.limit !== null) {
        const [drill] = less.filter((x) => x.dia === most);
        const off = most - (tap.dia - tap.pitch);
        if (Math.abs(off) > ask.limit + eps) out.push({ code: 'size', level: 2, values: [most, tap.dia - tap.pitch, off], step: e, mate: drill });
      }
    }
    // ── 닿지 않는 공구 · 두 번 ──
    if (OPENS.has(e.kind) || e.kind === 'tap') {
      const cover = prior.find((x) => (x.prog !== e.prog || x.tool !== e.tool) && x.dia && size && (e.kind === 'tap' || e.kind === 'ream' ? x.dia > size - eps : x.dia > size + eps) && deep(x) <= deep(e) + eps);
      if (cover) out.push({ code: 'narrow', level: e.kind === 'tap' || e.kind === 'ream' ? 1 : 2, values: [size, cover.dia], step: e, mate: cover });
      else if (e.kind === 'drill') {
        const twin = prior.find((x) => x.kind === 'drill' && (x.prog !== e.prog || x.tool !== e.tool) && x.dia && Math.abs(x.dia - e.dia) <= eps && x.tip <= e.tip + eps);
        if (twin) out.push({ code: 'twice', level: 2, values: [], step: e, mate: twin });
      }
    }
    if (e.kind === 'drill' || e.kind === 'ream' || e.kind === 'tap' || e.kind === 'center') {
      let again = false;
      let low = Infinity;
      for (const x of e.dives) {
        again ||= x.tip >= low - eps;
        low = Math.min(low, x.tip);
      }
      const was = steps.slice(0, i).reduce((n, x, k) => (x.prog === e.prog && x.tool === e.tool && x.tip <= e.tip + eps ? k : n), -1);
      // 탭이나 리머 뒤에 다시 든 드릴은 칩이나 거스러미를 터는 것일 수 있다. 센터는 뒤에 모따기로 다시 쓴다
      again ||= was >= 0 && e.kind !== 'center' && !steps.slice(was + 1, i).some((x) => x.kind === 'tap' || x.kind === 'ream' || x.kind === 'bore' || x.kind === 'thread');
      if (again) out.push({ code: 'twice', level: 2, values: [], step: e });
    }
    const off = e.dives.reduce((n, x) => Math.max(n, x.off), 0);
    if (off) out.push({ code: 'offset', level: 2, values: [off], step: e });
  });
  // ── 끝만 나간 드릴 ──
  if (bottom !== null) {
    const drills = steps.filter((x) => x.kind === 'drill' && x.full !== null && x.tip < bottom - eps);
    const half = drills.filter((x) => x.full! > bottom + eps && !steps.some((o) => OPENS.has(o.kind) && o.dia >= x.dia - eps && deep(o) <= bottom + eps));
    const x = half.reduce<HoleStep | undefined>((a, o) => (!a || o.dia > a.dia ? o : a), undefined);
    if (x) out.push({ code: 'cone', level: 2, values: [x.full!, x.full! - bottom], step: x });
  }
  return out;
}

// ───────────────────────── 묶음 ─────────────────────────

const nameOf = (x: Pick<HoleStep, 'prog' | 'tool' | 'kind'>): string => `${x.prog}:${x.tool}:${x.kind ?? ''}`;
/** 짧은 차례 a가 긴 차례 b에서 몇 개를 뺀 것이면 빠진 것의 자리, 아니면 null */
function lacks(a: readonly string[], b: readonly string[]): number[] | null {
  const out: number[] = [];
  let k = 0;
  b.forEach((x, i) => {
    if (a[k] === x) k++;
    else out.push(i);
  });
  return k === a.length && out.length ? out : null;
}

function* compare(sites: readonly Seat[], groups: readonly HoleGroup[], eps: number, add: (site: number, x: Say) => void): Generator<void, void> {
  const names = groups.map((g) => g.steps.map(nameOf));
  for (const [k, g] of groups.entries()) {
    yield;
    // ── 다른 묶음에서 벗어난 것 ──
    const big = groups.map((o, n) => [o, n] as const).filter(([o, n]) => n !== k && o.sites.length >= 2 * g.sites.length);
    const parents = big.flatMap(([o, n]) => {
      const gone = lacks(names[k]!, names[n]!);
      return gone ? [{ o, n, gone }] : [];
    });
    const parent = parents.reduce<(typeof parents)[number] | undefined>((a, x) => (!a || x.gone.length < a.gone.length || (x.gone.length === a.gone.length && x.o.sites.length > a.o.sites.length) ? x : a), undefined);
    if (parent) {
      for (const s of g.sites) add(s, { code: 'missing', level: 2, values: [], step: sites[s]!.steps[0]!, gone: parent.gone.map((i) => parent.o.steps[i]!), group: parent.n });
    } else {
      const sorted = [...names[k]!].sort().join();
      const swap = big.find(([, n]) => names[n]!.length > 1 && [...names[n]!].sort().join() === sorted);
      if (swap) for (const s of g.sites) add(s, { code: 'swapped', level: 2, values: [], step: sites[s]!.steps[0]!, group: swap[1] });
      const own = g.steps;
      const last = own[own.length - 1]!;
      const twin = swap || own.length < 3 || !NEEDS.has(last.kind) ? undefined : big.find(([o, n]) => o.steps.length === own.length && o.steps.filter((x, i) => nameOf(x) !== names[k]![i]).length === 1 && names[n]![own.length - 1] === nameOf(last) && o.steps.every((x, i) => x.kind === own[i]!.kind));
      if (twin) {
        const at = twin[0].steps.findIndex((x, i) => nameOf(x) !== names[k]![i]);
        for (const s of g.sites) add(s, { code: 'other', level: 2, values: [], step: sites[s]!.steps[at]!, mate: sites[twin[0].sites[0]!]!.steps[at]!, group: twin[1] });
      }
    }
    // ── 묶음 안에서 깊이가 다른 것 ──
    const by = new Map<string, number[]>();
    for (const s of g.sites) {
      const key = `${sites[s]!.face} ${sites[s]!.axis} ${sites[s]!.sign} ${sites[s]!.steps.map((x) => Math.round(x.tip / eps / 2)).join(' ')}`;
      by.set(key, [...(by.get(key) ?? []), s]);
    }
    const lists = [...by.values()].sort((a, b) => b.length - a.length);
    for (const list of lists.slice(1)) {
      const a = sites[list[0]!]!;
      const most = lists.find((l) => l.length >= (g.steps.length > 1 ? 2 : 3) * list.length && sites[l[0]!]!.face === a.face && sites[l[0]!]!.axis === a.axis && sites[l[0]!]!.sign === a.sign);
      if (!most) continue;
      const b = sites[most[0]!]!;
      const gaps = a.steps.map((x, i) => x.tip - b.steps[i]!.tip);
      const tops = a.steps.map((x, i) => x.dives[0]!.top - b.steps[i]!.dives[0]!.top);
      // 높이가 다른 면의 같은 구멍: 모든 공구가 같은 만큼, 하나뿐이면 들어가기 시작한 데도 그만큼 옮겨 간다
      const usual = gaps.reduce((n, v) => (gaps.filter((x) => Math.abs(x - v) <= eps).length > gaps.filter((x) => Math.abs(x - n) <= eps).length ? v : n), gaps.find((v) => Math.abs(v) <= eps) ?? gaps[0]!);
      gaps.forEach((v, i) => {
        const odd = gaps.length > 1 ? Math.abs(v - usual) > eps : Math.abs(v - tops[i]!) > eps;
        if (odd) for (const s of list) add(s, { code: 'uneven', level: 3, values: [sites[s]!.steps[i]!.tip, b.steps[i]!.tip + (gaps.length > 1 ? usual : 0)], step: sites[s]!.steps[i]!, group: k });
      });
    }
  }
}

/** 프로그램들(돌리는 차례대로)을 한데 보고 자리 · 묶음 · 말할 것을 낸다. 길이는 첫 프로그램의 단위 */
export function* holesOf(programs: readonly HoleProgram[], ask: HoleAsk): Generator<void, HoleReport> {
  const [first] = programs as [HoleProgram];
  const mm = (u: 'mm' | 'inch'): number => (u === 'inch' ? 25.4 : 1);
  const hits: RawHit[] = [];
  let lost = 0;
  for (const [k, p] of programs.entries()) {
    const got = yield* readHits(p, k, mm(p.nc.units) / mm(first.nc.units));
    lost += got.lost;
    // 프로그램마다 좌표계를 하나만 쓰면 그 부품 하나의 원점이다: 좌표계의 번호가 달라도 같은 자리로 본다
    for (const x of got.hits) hits.push(x);
  }
  const used = programs.map((_, k) => new Set(hits.filter((x) => x.prog === k).map((x) => x.wcs)));
  if (programs.length > 1 && used.every((s) => s.size < 2)) for (const x of hits) [x.wcs, x.known] = [hits[0]!.wcs, false];
  const sites = yield* sitesOf(hits, ask.same);
  const eps = 1e-3 / mm(first.nc.units);

  const groups: HoleGroup[] = [];
  const at = new Map<string, number>();
  for (const [k, s] of sites.entries()) {
    const key = s.steps.map(nameOf).join();
    let n = at.get(key);
    if (n === undefined) {
      n = groups.push({ steps: s.steps.map(({ prog, tool, kind }) => ({ prog, tool, kind })), sites: [] }) - 1;
      at.set(key, n);
    }
    groups[n]!.sites.push(k);
  }
  // 큰 묶음부터 번호를 매긴다(같으면 먼저 나온 것)
  groups.sort((a, b) => b.sites.length - a.sites.length || a.sites[0]! - b.sites[0]!);
  groups.forEach((g, n) => g.sites.forEach((k) => (sites[k]!.group = n)));

  const found = new Map<string, HoleFinding>();
  const add = (site: number, x: Say): void => {
    const { step, mate, code, level, values, gone = [], group = -1, open = false } = x;
    const r = (v: number): number => Math.round(v / eps);
    const key = [code, step.prog, step.tool, mate?.prog, mate?.tool, ...values.map(r), group, open, ...gone.map(nameOf)].join();
    let f = found.get(key);
    if (!f) found.set(key, (f = { code, level, tool: step.tool, prog: step.prog, mate: mate?.tool ?? -1, mateProg: mate?.prog ?? 0, values, gone: [...gone], group, open, sites: [], moves: [] }));
    f.sites.push(site);
    // 다시 든 것은 다시 든 자리를 짚는다
    const hit = code === 'offset' ? step.dives.find((o) => o.off)! : step.dives[code === 'twice' ? step.dives.length - 1 : 0]!;
    f.moves.push({ prog: hit.prog, move: hit.move });
  };
  for (const [k, s] of sites.entries()) {
    if (k % STEP === STEP - 1) yield;
    for (const x of judge(s, ask, eps)) add(k, x);
  }
  yield* compare(sites, groups, eps, add);
  const findings = [...found.values()].sort((a, b) => a.level - b.level || a.sites.length - b.sites.length || a.sites[0]! - b.sites[0]!);
  return { sites: sites.map(({ hits: _h, tools: _t, ...s }) => s), groups, findings, lost };
}
