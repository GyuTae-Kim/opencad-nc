/**
 * 648차: 글로 된 DXF에서 윤곽이 될 선만 읽기(순수 셈) — 가공 짓기(craft-draw.ts)의 도면. 이어서 윤곽으로 만드는 것은 outline.ts.
 *
 * | 도면의 것 | 읽는 법 |
 * |---|---|
 * | LINE · ARC · CIRCLE · LWPOLYLINE · POLYLINE | 그대로(불룩함은 원호로) |
 * | ELLIPSE · SPLINE, 가로와 세로의 배율이 다른 블록 안의 원호 | 넣은 오차 안의 원호로(두 원호를 접하게 이은 것을 반씩 나눠 가며) |
 * | INSERT | 기준점 · 배율 · 돌림 · 옮김, 줄과 칸으로 늘어놓은 것, 블록 안의 블록 |
 * | 글 · 치수와 지시선 | 윤곽으로는 쓰지 않고 센다. 653차: 구멍에 붙은 글을 읽게 글 · 자리 · 가리키는 데를 따로 준다(notes — callout.ts · hole-sets.ts) |
 * | 해치 · 점 · 그 밖 | 읽지 않고 센다 |
 *
 * **평면**: 밀어낸 방향(210)이 (0, 0, −1)이면 그 물체의 좌표는 X가 뒤집힌 평면의 것이다(임의 축 규칙: Ax = Y축 × N = (−1, 0, 0), Ay = N × Ax = (0, 1, 0)). 원호가 반대로 돈다.
 * LINE · ELLIPSE · SPLINE의 점은 늘 도면의 좌표다. 기울어진 평면의 것과 두 끝의 높이가 다른 선은 위에서 본 길이가 참이 아니므로 세기만 한다.
 *
 * 단위는 `$INSUNITS`가 적은 것을 돌려줄 뿐 스스로 바꾸지 않는다. 종이 공간(67 = 1)과 보이지 않게 한 것(60 = 1)은 뺀다.
 *
 * 일의 양: 글의 길이 + 블록을 편 토막 수.
 */
import { segEdge, type Run, type Seg } from './outline';
import { distanceTo } from './rest-curve';

export type DxfUnit = 'inch' | 'ft' | 'mm' | 'cm' | 'm';
/** 한 단위가 몇 mm인가 */
export const UNIT_MM: Record<DxfUnit, number> = { inch: 25.4, ft: 304.8, mm: 1, cm: 10, m: 1000 };
const UNITS: Record<number, DxfUnit> = { 1: 'inch', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm' };
/** text = 글, size = 치수와 지시선, hatch = 해치와 채운 면, point = 점, tilt = 기울어진 평면, slope = 높이가 바뀌는 선, fit = 맞춤점만 있는 스플라인, block = 없는 블록, other = 그 밖 */
export type DxfSkip = 'text' | 'size' | 'hatch' | 'point' | 'tilt' | 'slope' | 'fit' | 'block' | 'other';
export interface DxfDrawing {
  /** 파일이 적은 단위. 적지 않았으면 null, 모르는 것이면 그 번호 */
  unit: DxfUnit | number | null;
  layers: { name: string; /** 켜져 있고 얼지 않음 */ shown: boolean; count: number }[];
  shapes: Shape[];
  skipped: Partial<Record<DxfSkip, number>>;
  /** 653차: 글과, 지름 · 반지름 치수의 글(도면의 좌표) */
  notes: DxfNote[];
  /** 653차: 글과 따로 그려진 지시선들의 화살촉과 꼬리 */
  leads: DxfLead[];
}
/** 653차: 도면의 글 하나 */
export interface DxfNote {
  layer: string;
  /** 켜지지 않은 레이어의 것 */
  off: boolean;
  /** 꾸밈을 벗긴 글. 줄은 \n으로 */
  text: string;
  /** 글이 놓인 네모의 가운데와 반폭 · 반높이 · 돌린 각(라디안), 글자의 높이 */
  x: number;
  y: number;
  hw: number;
  hh: number;
  turn: number;
  h: number;
  /** 줄이 하나뿐인 TEXT: 아래위로 이어 적은 것일 수 있다 */
  single: boolean;
  /** 글에 딸린 지시선의 화살촉들과, 치수가 잰 원 */
  tips: [number, number][];
  circle: { x: number; y: number; r: number } | null;
}
interface DxfLead {
  layer: string;
  off: boolean;
  tip: [number, number];
  tail: [number, number];
}
/** 도면의 좌표에 놓인 것 하나 */
export interface Shape {
  layer: string;
  /** 653차: 선의 종류가 숨은선이거나 중심선 · 가상선 */
  dash?: Dash;
  parts: Part[];
  closed: boolean;
  single: boolean;
}
/** 곧은 것과 원호 · 타원(가운데 + u cos a + v sin a) · 스플라인 */
type Part = Seg | { cx: number; cy: number; ux: number; uy: number; vx: number; vy: number; a0: number; sweep: number } | { degree: number; knots: number[]; pts: [x: number, y: number, w: number][] };
/** hidden = 숨은선(아래쪽의 것), center = 중심선과 가상선(깎을 것이 아닌 것) */
type Dash = 'hidden' | 'center';
const dashOf = (name: string): Dash | undefined => (/HIDDEN|DASHED|VERDECKT|ISO0[23]W/i.test(name) ? 'hidden' : /CENT(?:ER|RE)|PHANTOM|DASHDOT|MITTE|ISO(?:04|05|08|09|10|12)W/i.test(name) ? 'center' : undefined);
export type DxfFault = 'binary' | 'dwg' | 'none' | 'broken';
type DxfRead = { ok: true; drawing: DxfDrawing } | { ok: false; fault: DxfFault; line: number };

/** x' = a x + c y + e, y' = b x + d y + f */
type Mat = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
const UNIT: Mat = [1, 0, 0, 1, 0, 0];
const mul = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const on = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const FLIP: Mat = [-1, 0, 0, 1, 0, 0];

interface Item {
  type: string;
  /** 코드와 값이 번갈아 */
  codes: number[];
  values: string[];
  /** POLYLINE의 꼭짓점 */
  kids: Item[];
}
/** 세기만 하는 것(파일의 글이 열쇠라 Map으로) */
const SKIP = new Map<string, DxfSkip>([
  ...['TEXT', 'MTEXT', 'ATTDEF', 'ATTRIB', 'ARCALIGNEDTEXT', 'RTEXT'].map((t) => [t, 'text'] as const),
  ...['DIMENSION', 'ARC_DIMENSION', 'LARGE_RADIAL_DIMENSION', 'LEADER', 'MULTILEADER', 'MLEADER', 'TOLERANCE'].map((t) => [t, 'size'] as const),
  ...['HATCH', 'MPOLYGON', 'SOLID', 'TRACE'].map((t) => [t, 'hatch'] as const),
  ...['POINT'].map((t) => [t, 'point'] as const),
]);

const first = (e: Item, code: number): string | undefined => {
  const k = e.codes.indexOf(code);
  return k < 0 ? undefined : e.values[k];
};
const num = (e: Item, code: number, or = 0): number => {
  const v = Number(first(e, code));
  return Number.isFinite(v) && first(e, code) !== undefined ? v : or;
};
const all = (e: Item, code: number): number[] => e.codes.flatMap((c, k) => (c === code ? [Number(e.values[k])] : []));
/** 이름 속의 \U+XXXX */
const named = (t: string): string => t.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16)));

/** AutoCAD의 도형 기호 글꼴(gdt · AIGDT)에서 글자가 뜻하는 기호: 자리파기 · 접시 · 깊이 · 지름 */
const GDT: Readonly<Record<string, string>> = { v: '\u2334', w: '\u2335', x: '\u21a7', n: '\u2300' };
/** 글의 꾸밈을 벗긴다: 여러 줄 글의 \\P · 글꼴 · 높이 · 분수, 두 글 모두의 %%c · %%d · %%p */
function plainNote(t: string, multi: boolean): string {
  const s = named(t).replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/%%([cdpuo])/gi, (_, c: string) => ({ c: '\u2300', d: '\u00b0', p: '\u00b1' })[c.toLowerCase()] ?? '');
  if (!multi) return s.trim();
  let out = '';
  /** 묶음마다의 글꼴이 기호 글꼴인가 */
  const fonts = [false];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    const at = fonts.length - 1;
    if (c === '{') fonts.push(fonts[at]!);
    else if (c === '}') {
      if (at) fonts.pop();
    } else if (c !== '\\') out += (fonts[at] && GDT[c]) || c;
    else {
      const k = s[++i] ?? '';
      if (k === 'P' || k === 'X' || k === 'N') out += '\n';
      else if (k === '~') out += ' ';
      else if (k === '\\' || k === '{' || k === '}') out += k;
      else if ('LlOoKk'.includes(k)) continue;
      else {
        const end = s.indexOf(';', i);
        if (end < 0) continue;
        const arg = s.slice(i + 1, end);
        if (k === 'S') out += arg.replace(/[#^]/, '/').replace(/\s+/g, '');
        else if (k === 'f' || k === 'F') fonts[at] = /gdt/i.test(arg.split('|')[0]!);
        i = end;
      }
    }
  }
  return out.trim();
}

/** 글 앞머리로 DXF인지. 이진 DXF와 DWG는 읽지 않는다고 말한다 */
export function dxfKind(head: string): DxfFault | null {
  if (head.startsWith('AutoCAD Binary DXF')) return 'binary';
  if (/^AC10\d\d|^AC1\.\d|^MC0\.0/.test(head)) return 'dwg';
  return null;
}

export function* readDxf(text: string): Generator<void, DxfRead> {
  const odd = dxfKind(text.slice(0, 32));
  if (odd) return { ok: false, fault: odd, line: -1 };
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let line = 0;
  const next = (): string | null => {
    if (at >= text.length) return null;
    let end = text.indexOf('\n', at);
    if (end < 0) end = text.length;
    const s = text.slice(at, end);
    at = end + 1;
    line++;
    return s;
  };
  let [code, value] = [0, ''];
  let broken = false;
  /** 다음 짝. 999는 주석이다 */
  const pair = (): boolean => {
    for (;;) {
      const c = next();
      if (c === null || !c.trim()) {
        if (c === null) return false;
        continue;
      }
      code = Number(c);
      const v = next();
      if (!Number.isInteger(code) || v === null) {
        broken = true;
        return false;
      }
      value = v.trim();
      if (code !== 999) return true;
    }
  };

  const units: { code: number | null } = { code: null };
  const layers = new Map<string, { shown: boolean; count: number }>();
  /** 레이어마다의 선의 종류 */
  const kinds = new Map<string, string>();
  const blocks = new Map<string, { x: number; y: number; items: Item[] }>();
  const items: Item[] = [];
  let sections = 0;
  let n = 0;
  /** 0으로 시작하는 것 하나를 읽는다: 지금 짝이 그 0이다. 다음 0에서 멈춘다 */
  let more = pair();
  const item = (): Item => {
    const e: Item = { type: value.toUpperCase(), codes: [], values: [], kids: [] };
    while ((more = pair()) && code !== 0) {
      // 확장 자료(1000부터)는 보지 않는다
      if (code >= 1000) continue;
      e.codes.push(code);
      e.values.push(value);
    }
    return e;
  };
  /** end가 나올 때까지의 물체들 */
  function* list(out: Item[], end: string): Generator<void, void> {
    let owner: Item | null = null;
    while (more && !(code === 0 && value.toUpperCase() === end) && !(code === 0 && /^(ENDSEC|EOF)$/i.test(value))) {
      if (code !== 0) {
        more = pair();
        continue;
      }
      const e = item();
      if (++n % 4000 === 0) yield;
      // 꼭짓점과 속성은 SEQEND까지 앞 물체의 것이다
      if (e.type === 'SEQEND') owner = null;
      else if (owner && (e.type === 'VERTEX' || e.type === 'ATTRIB')) owner.kids.push(e);
      else {
        out.push(e);
        owner = e.type === 'POLYLINE' || (e.type === 'INSERT' && num(e, 66)) ? e : null;
      }
    }
  }
  while (more) {
    if (code !== 0 || value.toUpperCase() !== 'SECTION') {
      if (code === 0 && value.toUpperCase() === 'EOF') break;
      more = pair();
      continue;
    }
    more = pair();
    if (!more || (code as number) !== 2) continue;
    const name = value.toUpperCase();
    sections++;
    more = pair();
    if (name === 'HEADER') {
      let key = '';
      while (more && code !== 0) {
        if (code === 9) key = value.toUpperCase();
        else if (key === '$INSUNITS' && code === 70) units.code = Number(value);
        more = pair();
      }
    } else if (name === 'TABLES') {
      const rows: Item[] = [];
      yield* list(rows, 'ENDSEC');
      for (const e of rows) if (e.type === 'LAYER') kinds.set(named(first(e, 2) ?? ''), first(e, 6) ?? '');
      for (const e of rows) if (e.type === 'LAYER' && first(e, 2) !== undefined) layers.set(named(first(e, 2)!), { shown: !(num(e, 70) & 1) && num(e, 62, 7) >= 0, count: 0 });
    } else if (name === 'BLOCKS') {
      while (more && !(code === 0 && /^(ENDSEC|EOF)$/i.test(value))) {
        if (code !== 0 || value.toUpperCase() !== 'BLOCK') {
          more = pair();
          continue;
        }
        const b = item();
        const inside: Item[] = [];
        yield* list(inside, 'ENDBLK');
        blocks.set((first(b, 2) ?? '').toUpperCase(), { x: num(b, 10), y: num(b, 20), items: inside });
      }
    } else if (name === 'ENTITIES') yield* list(items, 'ENDSEC');
  }
  if (!sections) return { ok: false, fault: 'none', line: -1 };
  if (broken) return { ok: false, fault: 'broken', line };

  // ── 편다 ──
  const shapes: Shape[] = [];
  const skipped: DxfDrawing['skipped'] = {};
  const skip = (k: DxfSkip): void => void (skipped[k] = (skipped[k] ?? 0) + 1);
  const notes: DxfNote[] = [];
  const leads: DxfLead[] = [];
  /** 지금 펴는 것의 선의 종류 */
  let dash: Dash | undefined;
  const put = (layer: string, parts: Part[], closed: boolean, single: boolean): void => {
    if (!parts.length) return;
    const l = layers.get(layer) ?? { shown: true, count: 0 };
    layers.set(layer, l);
    l.count++;
    shapes.push({ layer, parts, closed, single, ...(dash ? { dash } : {}) });
  };
  const offLayer = (layer: string): boolean => layers.get(layer)?.shown === false;
  /**
   * 글 하나: (x, y)가 글의 네모에서 (ax, ay)의 몫인 점(0 = 왼쪽 · 아래, 1 = 오른쪽 · 위), h = 글자의 높이, wide · high = 적힌 크기(없으면 어림), turn = 도면의 것의 각
   */
  const write = (m: Mat, layer: string, text: string, x: number, y: number, h: number, ax: number, ay: number, turn: number, more: Partial<Pick<DxfNote, 'tips' | 'circle' | 'single'>> & { wide?: number; high?: number } = {}): void => {
    if (!text) return;
    const size = Math.hypot(m[0], m[1]);
    const lines = text.split('\n');
    const w = more.wide || h * 0.85 * lines.reduce((q, l) => Math.max(q, l.length), 0);
    const tall = more.high || h * (1 + 1.65 * (lines.length - 1));
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [u, v] = [(0.5 - ax) * w, (0.5 - ay) * tall];
    const [cx, cy] = on(m, x + u * c - v * s, y + u * s + v * c);
    const [dx, dy] = [m[0] * c + m[2] * s, m[1] * c + m[3] * s];
    notes.push({ layer, off: offLayer(layer), text, x: cx, y: cy, hw: (w * size) / 2, hh: (tall * size) / 2, turn: Math.atan2(dy, dx), h: h * size, single: more.single ?? false, tips: (more.tips ?? []).map((p) => on(m, p[0], p[1])), circle: more.circle ? ((q) => ({ x: q[0], y: q[1], r: more.circle!.r * size }))(on(m, more.circle.x, more.circle.y)) : null });
  };
  /** 글과 지시선과 치수를 글로 */
  const noted = (e: Item, m: Mat, layer: string): void => {
    const turn = (num(e, 50) * Math.PI) / 180;
    const pts = (cx: number, cy: number): [number, number][] => ((xs, ys) => xs.flatMap((x, k): [number, number][] => (k < ys.length ? [[x, ys[k]!]] : [])))(all(e, cx), all(e, cy));
    if (e.type === 'TEXT' || e.type === 'ATTRIB') {
      if (e.type === 'ATTRIB' && num(e, 70) & 1) return;
      const [a, b] = [num(e, 72), num(e, e.type === 'ATTRIB' ? 74 : 73)];
      const own = (a || b) && first(e, 11) !== undefined ? 1 : 0;
      write(m, layer, plainNote(first(e, 1) ?? '', false), num(e, 10 + own), num(e, 20 + own), num(e, 40, 1), !own || a === 0 || a === 3 || a === 5 ? 0 : a === 2 ? 1 : 0.5, !own ? 0 : a === 4 || b === 2 ? 0.5 : b === 3 ? 1 : 0, turn, { single: true });
    } else if (e.type === 'MTEXT') {
      const at = num(e, 71, 1) - 1;
      const ends = pts(11, 21)[0];
      write(m, layer, plainNote(e.codes.map((c, k) => (c === 3 || c === 1 ? e.values[k]! : '')).join(''), true), num(e, 10), num(e, 20), num(e, 40, 1), (at % 3) / 2, 1 - Math.floor(at / 3) / 2, ends ? Math.atan2(ends[1], ends[0]) : turn, { wide: num(e, 42), high: num(e, 43) });
    } else if (e.type === 'LEADER') {
      const l = pts(10, 20);
      if (l.length > 1) leads.push({ layer, off: offLayer(layer), tip: on(m, ...l[0]!), tail: on(m, ...l[l.length - 1]!) });
    } else if (e.type === 'MULTILEADER' || e.type === 'MLEADER') {
      // 300 CONTEXT_DATA{ 안의 304가 글이고, 304 LEADER_LINE{ 부터 305까지의 10 · 20이 지시선의 꺾은점이다(첫 점이 화살촉)
      let [text, line, x] = ['', false, 0];
      let [at, h, turn]: [[number, number] | null, number, number] = [null, 0, 0];
      const lines: [number, number][][] = [];
      e.codes.forEach((c, k) => {
        const v = e.values[k]!;
        if (c === 304 && v === 'LEADER_LINE{') {
          line = true;
          lines.push([]);
        } else if (c === 305) line = false;
        else if (c === 304 && !text) text = v;
        else if (c === 41 && !h) h = Number(v);
        else if (c === 12) at ??= [Number(v), 0];
        else if (c === 22 && at && !at[1]) at[1] = Number(v);
        // 글이 뻗은 쪽
        else if (c === 13) turn = Math.atan2(num(e, 23), Number(v));
        else if (c === 10) x = Number(v);
        else if (c === 20 && line) lines[lines.length - 1]!.push([x, Number(v)]);
      });
      if (at && text) write(m, layer, plainNote(text, true), at[0], at[1], h || 1, 0, 1, turn, { tips: lines.flatMap((l) => (l.length ? [l[0]!] : [])) });
    } else if (e.type === 'DIMENSION') {
      const kind = num(e, 70) & 7;
      if (kind !== 3 && kind !== 4) return;
      const [x0, y0, x1, y1] = [num(e, 10), num(e, 20), num(e, 15), num(e, 25)];
      const long = Math.hypot(x1 - x0, y1 - y0);
      if (!(long > 0)) return;
      const mark = `${kind === 3 ? '\u2300' : 'R'}${Number(num(e, 42, long).toFixed(4))}`;
      const raw = plainNote(first(e, 1) ?? '', true);
      // 지름 치수의 두 점은 원의 마주 보는 두 점이고, 반지름 치수의 첫 점은 가운데다
      const circle = kind === 3 ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: long / 2 } : { x: x0, y: y0, r: long };
      write(m, layer, raw ? raw.replace('<>', mark) : mark, num(e, 11, x1), num(e, 21, y1), 1, 0.5, 0.5, 0, { circle });
    }
  };
  /** 물체의 평면: 그대로(1), 뒤집힘(-1), 기울어짐(0) */
  const plane = (e: Item): 1 | -1 | 0 => {
    const [x, y, z] = [num(e, 210), num(e, 220), num(e, 230, 1)];
    return Math.hypot(x, y) > 1e-6 * Math.abs(z) || !z ? 0 : z > 0 ? 1 : -1;
  };
  function* spread(l: readonly Item[], m: Mat, under: string | null, path: readonly string[]): Generator<void, void> {
    for (const e of l) {
      if (++n % 2000 === 0) yield;
      if (num(e, 67) === 1 || num(e, 60) === 1) continue;
      const kind = SKIP.get(e.type);
      const own = named(first(e, 8) ?? '0');
      // 블록 안의 0 레이어는 블록을 놓은 레이어를 따른다
      const layer = own === '0' && under !== null ? under : own;
      const side = plane(e);
      const flat = side < 0 ? mul(m, FLIP) : m;
      if (kind) {
        skip(kind);
        if ((kind === 'text' || kind === 'size') && side) noted(e, e.type === 'TEXT' ? flat : m, layer);
        continue;
      }
      const style = first(e, 6) ?? '';
      dash = dashOf(!style || /^BY/i.test(style) ? (kinds.get(layer) ?? '') : style);
      if (e.type === 'LINE') {
        if (Math.abs(num(e, 30) - num(e, 31)) > 1e-6) skip('slope');
        else put(layer, [segOn(m, { ax: num(e, 10), ay: num(e, 20), bx: num(e, 11), by: num(e, 21), bulge: 0 })], false, true);
      } else if (e.type === 'ARC' || e.type === 'CIRCLE') {
        const r = num(e, 40);
        if (!side) skip('tilt');
        else if (r > 0) {
          const a0 = e.type === 'ARC' ? (num(e, 50) * Math.PI) / 180 : 0;
          let sweep = e.type === 'ARC' ? ((num(e, 51) - num(e, 50)) * Math.PI) / 180 : 2 * Math.PI;
          while (sweep <= 1e-12) sweep += 2 * Math.PI;
          while (sweep > 2 * Math.PI + 1e-9) sweep -= 2 * Math.PI;
          put(layer, roundOn(flat, num(e, 10), num(e, 20), r, a0, sweep), e.type === 'CIRCLE', true);
        }
      } else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
        const flags = num(e, 70);
        if (e.type === 'POLYLINE' && flags & (16 | 64)) {
          skip('other');
          continue;
        }
        const three = e.type === 'POLYLINE' && !!(flags & 8);
        if (!three && !side) {
          skip('tilt');
          continue;
        }
        const pts: { x: number; y: number; z: number; b: number }[] = [];
        if (e.type === 'POLYLINE') {
          // 곡선을 맞춘 폴리선의 뼈대 점(16)은 지나는 점이 아니다
          for (const v of e.kids) if (v.type === 'VERTEX' && !(num(v, 70) & 16)) pts.push({ x: num(v, 10), y: num(v, 20), z: num(v, 30), b: three ? 0 : num(v, 42) });
        } else
          for (const [k, c] of e.codes.entries()) {
            const v = Number(e.values[k]);
            if (c === 10) pts.push({ x: v, y: 0, z: 0, b: 0 });
            else if (c === 20 && pts.length) pts[pts.length - 1]!.y = v;
            else if (c === 42 && pts.length) pts[pts.length - 1]!.b = v;
          }
        if (three && pts.some((p) => Math.abs(p.z - pts[0]!.z) > 1e-6)) {
          skip('slope');
          continue;
        }
        const closed = !!(flags & 1);
        const segs: Part[] = [];
        for (let k = 0; k < pts.length - (closed ? 0 : 1); k++) {
          const [a, b] = [pts[k]!, pts[(k + 1) % pts.length]!];
          if (a.x === b.x && a.y === b.y) continue;
          for (const s of bentOn(three ? m : flat, { ax: a.x, ay: a.y, bx: b.x, by: b.y, bulge: a.b })) segs.push(s);
        }
        put(layer, segs, closed, false);
      } else if (e.type === 'ELLIPSE') {
        const [ux, uy, ratio] = [num(e, 11), num(e, 21), num(e, 40, 1)];
        if (!side || Math.abs(num(e, 31)) > 1e-6) skip('tilt');
        else if (Math.hypot(ux, uy) > 0 && ratio > 0) {
          // 짧은 축은 N × 긴 축
          const [vx, vy] = [-side * uy * ratio, side * ux * ratio];
          const a0 = num(e, 41);
          let sweep = num(e, 42, 2 * Math.PI) - a0;
          while (sweep <= 1e-12) sweep += 2 * Math.PI;
          const whole = Math.abs(sweep - 2 * Math.PI) < 1e-9;
          put(layer, [conicOn(m, { cx: num(e, 10), cy: num(e, 20), ux, uy, vx, vy, a0, sweep })], whole, true);
        }
      } else if (e.type === 'SPLINE') {
        const [xs, ys, zs, knots, w, degree] = [all(e, 10), all(e, 20), all(e, 30), all(e, 40), all(e, 41), num(e, 71)];
        if (!xs.length) skip('fit');
        else if (zs.some((z) => Math.abs(z - zs[0]!) > 1e-6)) skip('slope');
        else if (degree < 1 || degree > 25 || ys.length !== xs.length || xs.length <= degree || knots.length !== xs.length + degree + 1 || (w.length > 0 && (w.length !== xs.length || w.some((v) => !(v > 0)))) || knots.some((k, i) => !(i ? k >= knots[i - 1]! : Number.isFinite(k)))) skip('other');
        else put(layer, [{ degree, knots, pts: xs.map((x, k): [number, number, number] => [...on(m, x, ys[k]!), w[k] ?? 1]) }], false, true);
      } else if (e.type === 'INSERT') {
        const name = (first(e, 2) ?? '').toUpperCase();
        const b = blocks.get(name);
        for (const k of e.kids) if (k.type === 'ATTRIB') noted(k, m, layer);
        if (!side) skip('tilt');
        else if (!b || path.includes(name)) skip('block');
        else {
          const [sx, sy, a] = [num(e, 41, 1), num(e, 42, 1), (num(e, 50) * Math.PI) / 180];
          const [c, s] = [Math.cos(a), Math.sin(a)];
          const [cols, rows] = [Math.max(1, num(e, 70, 1)), Math.max(1, num(e, 71, 1))];
          for (let j = 0; j < rows; j++)
            for (let i = 0; i < cols; i++) {
              // 기준점을 0으로 → 배율 → 늘어놓은 칸만큼 → 돌림 → 놓은 점
              const [u, v] = [i * num(e, 44), j * num(e, 45)];
              const own: Mat = [c * sx, s * sx, -s * sy, c * sy, num(e, 10) + u * c - v * s, num(e, 20) + u * s + v * c];
              yield* spread(b.items, mul(mul(flat, own), [1, 0, 0, 1, -b.x, -b.y]), layer, [...path, name]);
            }
        }
      } else if (e.type !== 'ENDBLK' && e.type !== 'VIEWPORT') skip('other');
    }
  }
  yield* spread(items, UNIT, null, []);
  const u = units.code;
  return { ok: true, drawing: { unit: u === null || u === 0 || !Number.isFinite(u) ? null : (UNITS[u] ?? u), layers: [...layers].map(([name, l]) => ({ name, ...l })).filter((l) => l.count), shapes, skipped, notes, leads } };
}

/** 배율이 고른가(뒤집힘도 된다): 원이 원으로 남는다 */
const even = (m: Mat): boolean => Math.abs(m[0] * m[2] + m[1] * m[3]) <= 1e-9 * (m[0] ** 2 + m[1] ** 2) && Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(m[2], m[3])) <= 1e-9 * Math.hypot(m[0], m[1]);
const mirrored = (m: Mat): boolean => m[0] * m[3] - m[1] * m[2] < 0;
const segOn = (m: Mat, s: Seg): Seg => {
  const [[ax, ay], [bx, by]] = [on(m, s.ax, s.ay), on(m, s.bx, s.by)];
  return { ax, ay, bx, by, bulge: mirrored(m) ? -s.bulge : s.bulge };
};
const conicOn = (m: Mat, q: { cx: number; cy: number; ux: number; uy: number; vx: number; vy: number; a0: number; sweep: number }): Part => {
  const [cx, cy] = on(m, q.cx, q.cy);
  const t = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y, m[1] * x + m[3] * y];
  const [[ux, uy], [vx, vy]] = [t(q.ux, q.uy), t(q.vx, q.vy)];
  return { cx, cy, ux, uy, vx, vy, a0: q.a0, sweep: q.sweep };
};
/** 원호 하나: 반 바퀴가 넘지 않게 나눈다 */
function roundOn(m: Mat, cx: number, cy: number, r: number, a0: number, sweep: number): Part[] {
  if (!even(m)) return [conicOn(m, { cx, cy, ux: r, uy: 0, vx: 0, vy: r, a0, sweep })];
  const n = Math.max(1, Math.ceil(sweep / Math.PI - 1e-9));
  const p = (k: number): [number, number] => ((a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)])(a0 + (sweep * (k === n && sweep > 2 * Math.PI - 1e-12 ? 0 : k)) / n) as [number, number];
  return Array.from({ length: n }, (_, k) => segOn(m, { ax: p(k)[0], ay: p(k)[1], bx: p(k + 1)[0], by: p(k + 1)[1], bulge: Math.tan(sweep / n / 4) }));
}
/** 불룩한 토막: 반 바퀴가 넘으면 둘로, 배율이 고르지 않으면 타원으로 */
function bentOn(m: Mat, s: Seg): Part[] {
  if (!s.bulge) return [segOn(m, s)];
  const e = segEdge(s);
  if (!even(m)) return [conicOn(m, { cx: e.cx, cy: e.cy, ux: e.r, uy: 0, vx: 0, vy: Math.sign(s.bulge) * e.r, a0: Math.sign(s.bulge) * e.a0, sweep: Math.abs(e.sweep) })];
  if (Math.abs(s.bulge) <= 1) return [segOn(m, s)];
  const a = e.a0 + e.sweep / 2;
  const [x, y] = [e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)];
  const bulge = Math.tan(e.sweep / 8);
  return [segOn(m, { ax: s.ax, ay: s.ay, bx: x, by: y, bulge }), segOn(m, { ax: x, ay: y, bx: s.bx, by: s.by, bulge })];
}

// ───────────────────────── 곡선을 원호로 ─────────────────────────

/** 곡선의 점과 가는 쪽 */
type Curve = (t: number) => { x: number; y: number; dx: number; dy: number };

/** 스플라인의 한 구간(매듭과 매듭 사이): de Boor의 나눔. 가는 쪽은 마지막 나눔의 차에서 */
function splineAt(q: { degree: number; knots: readonly number[]; pts: readonly [number, number, number][] }, span: number): Curve {
  const { degree: p, knots: k } = q;
  return (t) => {
    const d = Array.from({ length: p + 1 }, (_, i) => { const [x, y, w] = q.pts[span - p + i]!; return [x * w, y * w, w]; });
    let slope = [0, 0, 0];
    for (let r = 1; r <= p; r++) {
      if (r === p) slope = d[p]!.map((v, c) => ((v - d[p - 1]![c]!) * p) / (k[span + 1]! - k[span]!));
      for (let i = p; i >= r; i--) {
        const [lo, hi] = [k[span - p + i]!, k[span + 1 + i - r]!];
        const a = hi > lo ? (t - lo) / (hi - lo) : 0;
        d[i] = d[i]!.map((v, c) => (1 - a) * d[i - 1]![c]! + a * v);
      }
    }
    const [X, Y, W] = d[p] as [number, number, number];
    return { x: X / W, y: Y / W, dx: (slope[0]! - (X / W) * slope[2]!) / W, dy: (slope[1]! - (Y / W) * slope[2]!) / W };
  };
}
/** 두 점과 두 방향을 지나는, 서로 접하는 두 원호: 두 접선의 길이를 같게 잡는다(그 길이는 이차식의 양의 풀이) */
function twoArcs(a: { x: number; y: number }, u: readonly [number, number], b: { x: number; y: number }, w: readonly [number, number]): Seg[] | null {
  const [vx, vy] = [b.x - a.x, b.y - a.y];
  const vv = vx * vx + vy * vy;
  const vt = vx * (u[0] + w[0]) + vy * (u[1] + w[1]);
  const k = 2 * (1 - (u[0] * w[0] + u[1] * w[1]));
  const d = k > 1e-9 ? (-vt + Math.sqrt(vt * vt + k * vv)) / k : vt > 1e-12 * Math.sqrt(vv) ? vv / (2 * vt) : NaN;
  if (!(d > 0) || d > 1e6 * Math.sqrt(vv)) return null;
  const m = { x: (a.x + b.x + d * (u[0] - w[0])) / 2, y: (a.y + b.y + d * (u[1] - w[1])) / 2 };
  const angle = (p: readonly [number, number], q: readonly [number, number]): number => Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]);
  const s1: Seg = { ax: a.x, ay: a.y, bx: m.x, by: m.y, bulge: Math.tan(angle(u, [m.x - a.x, m.y - a.y]) / 2) };
  const s2: Seg = { ax: m.x, ay: m.y, bx: b.x, by: b.y, bulge: Math.tan(angle([b.x - m.x, b.y - m.y], w) / 2) };
  return [s1, s2];
}
function* arcsOf(c: Curve, t0: number, t1: number, tol: number): Generator<void, Seg[]> {
  const out: Seg[] = [];
  const aim = (t: number, to: 1 | -1): [number, number] => {
    // 끝에서 가는 쪽이 0이면(겹친 조절점) 조금 안에서 본다
    for (const s of [0, 1e-6, 1e-4, 1e-2]) {
      const q = c(t + to * s * (t1 - t0));
      const l = Math.hypot(q.dx, q.dy);
      if (l > 1e-9) return [q.dx / l, q.dy / l];
    }
    return [1, 0];
  };
  let done = 0;
  function* go(s0: number, s1: number, u: [number, number], deep: number): Generator<void, void> {
    if (++done % 256 === 0) yield;
    const [a, b] = [c(s0), c(s1)];
    const w = aim(s1, -1);
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    const got = twoArcs(a, u, b, w);
    let ok = !!got;
    if (got) {
      const edges = got.map(segEdge);
      for (let k = 1; k < 16 && ok; k++) {
        const p = c(s0 + ((s1 - s0) * k) / 16);
        ok = edges.some((e) => distanceTo(e, p.x, p.y) <= tol * 0.8);
      }
      // 크게 도는 원호는 점들 사이에서 벗어난다
      ok &&= edges.every((e) => Math.abs(e.sweep) < 2);
    }
    if (ok || deep > 30) {
      // 거의 곧은 것은 곧게(처짐이 오차의 천분의 일)
      if (chord > 0) for (const s of got ?? [{ ax: a.x, ay: a.y, bx: b.x, by: b.y, bulge: 0 }]) if (s.ax !== s.bx || s.ay !== s.by) out.push(Math.abs(s.bulge) * Math.hypot(s.bx - s.ax, s.by - s.ay) < tol * 2e-3 ? { ...s, bulge: 0 } : s);
      return;
    }
    const mid = (s0 + s1) / 2;
    yield* go(s0, mid, u, deep + 1);
    yield* go(mid, s1, aim(mid, 1), deep + 1);
  }
  yield* go(t0, t1, aim(t0, 1), 0);
  return out;
}

/** 고른 레이어의 것들을 이을 토막으로: scale = 도면의 1이 새 프로그램의 단위로 얼마인가, tol = 곡선을 원호로 바꿀 때의 오차(새 프로그램의 단위) */
export function* runsOf(d: DxfDrawing, layers: ReadonlySet<string>, scale: number, tol: number): Generator<void, Run[]> {
  const out: Run[] = [];
  let n = 0;
  for (const s of d.shapes) {
    if (!layers.has(s.layer)) continue;
    if (++n % 1000 === 0) yield;
    const segs: Seg[] = [];
    let [closed, single] = [s.closed, s.single];
    for (const p of s.parts) {
      if ('bulge' in p) segs.push({ ax: p.ax * scale, ay: p.ay * scale, bx: p.bx * scale, by: p.by * scale, bulge: p.bulge });
      else if ('knots' in p) {
        const pts = p.pts.map(([x, y, w]): [number, number, number] => [x * scale, y * scale, w]);
        const [lo, hi] = [p.degree, p.pts.length];
        for (let k = lo; k < hi; k++) if (p.knots[k + 1]! > p.knots[k]!) for (const s of yield* arcsOf(splineAt({ ...p, pts }, k), p.knots[k]!, p.knots[k + 1]!, tol)) segs.push(s);
        single = false;
      } else {
        const [cx, cy, ux, uy, vx, vy] = [p.cx, p.cy, p.ux, p.uy, p.vx, p.vy].map((v) => v * scale) as [number, number, number, number, number, number];
        // 네 분점에서 나눈다: 그 사이에서는 굽이가 한쪽으로만 바뀐다
        const cuts = [p.a0];
        for (let q = Math.floor(p.a0 / (Math.PI / 2)) + 1; q * (Math.PI / 2) < p.a0 + p.sweep - 1e-9; q++) if (q * (Math.PI / 2) > p.a0 + 1e-9) cuts.push(q * (Math.PI / 2));
        cuts.push(p.a0 + p.sweep);
        const c: Curve = (t) => ({ x: cx + ux * Math.cos(t) + vx * Math.sin(t), y: cy + uy * Math.cos(t) + vy * Math.sin(t), dx: -ux * Math.sin(t) + vx * Math.cos(t), dy: -uy * Math.sin(t) + vy * Math.cos(t) });
        for (let k = 0; k + 1 < cuts.length; k++) for (const s of yield* arcsOf(c, cuts[k]!, cuts[k + 1]!, tol)) segs.push(s);
        single = false;
      }
    }
    if (!segs.length) continue;
    const [a, b] = [segs[0]!, segs[segs.length - 1]!];
    // 처음과 끝이 같은 폴리선과 스플라인은 닫으라고 적지 않았어도 고리다
    if (segs.length > 1 && !closed && Math.hypot(a.ax - b.bx, a.ay - b.by) <= 1e-9 * Math.max(1, Math.abs(a.ax), Math.abs(a.ay))) closed = true;
    if (closed) segs[segs.length - 1] = { ...b, bx: a.ax, by: a.ay };
    out.push({ layer: s.layer, segs, closed, single: single && segs.length === 1, ...(s.dash ? { dash: s.dash } : {}) });
  }
  return out;
}
