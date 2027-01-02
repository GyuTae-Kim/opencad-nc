/**
 * 657차: 글자와 번호를 새기는 길(순수 셈). 글자의 획은 stroke-font.ts, 부르는 것은 craft.ts, 지은 글을 다시 읽어 재는 것은 craft-letter-check.ts, 화면은 src/app/craft-letter-ui.ts다.
 *
 * **폭**: 공구의 가운데가 획을 지나면 홈의 폭은 깊이 d에서 나온다(grooveAt).
 *
 * | 공구 | 홈의 폭 |
 * |---|---|
 * | 뾰족한 끝(날의 온 각 A, 끝의 폭 t) | t + 2 · d · tan(A ÷ 2) |
 * | 볼 엔드밀(지름 D) | 2 · √(d · (D − d)). 반지름보다 깊으면 D |
 *
 * **자리**(layLetters): 밑줄 위에 글자를 차례로 놓는다. 글자 사이는 이웃한 두 홈의 사이에 남는 살의 폭이다(글자의 가장 넓은 데끼리). 맞춤은 획의 가운데에서 잰다.
 *
 * | 놓는 법 | 밑줄 |
 * |---|---|
 * | 곧게 | 맞춤점을 지나는 곧은 줄. 각은 X+ 쪽에서 반시계로 잰 글이 가는 쪽 |
 * | 원호, 위가 바깥 | 가운데에서 본 시계 쪽으로 읽는다. 글자마다 제 가운데에서 원에 접한다 |
 * | 원호, 위가 가운데 | 반시계 쪽으로 읽는다 |
 *
 * 글자는 늘 돌리고 옮기기만 한다. 뒤집지 않으므로, 그 물림에서 위에서 본 그대로 읽힌다.
 *
 * **길**: 획의 처음에서 곧게 내려가 층마다 오가며 깎고, 다 깎으면 올라온다. 한 글 안에서는 윗면에서 뗀 높이로 건너가고(그보다 높은 살이 있으면 안전 높이로), 자리와 자리 사이는 늘 안전 높이로 건너간다.
 * 글자의 차례는 읽는 차례다: 도중에 멈추면 어디까지 새겼는지 안다.
 *
 * | 짓지 않는 것 | |
 * |---|---|
 * | 획이 굵어 글자의 안이 메워짐(THICK), 글자끼리 · 앞의 글과 붙음 | |
 * | 소재 밖으로 나감, 앞의 가공이 더 낮게 깎은 데(구멍 · 포켓)를 지남, 뒤의 가공이 글자를 깎아 없앰 | |
 * | 낮은 데에 새기며 공구의 옆이 곁에 선 살에 닿음, 바닥을 뚫음 | |
 *
 * 일의 양: 글자의 토막 수 × (곁의 토막 수 + 가공 수). 낮은 데에 새길 때만 토막의 길이 ÷ (공구 반지름 ÷ 4) × 둘레의 점을 더 본다.
 */
import { Walls, Way, holds, type DrawStep } from './craft-draw';
import { Air, type Cone, type Past } from './craft-edge';
import { Shelf, apart, arcEdge, ballOf, lengthOf, lineEdge, pointAt, type Edge, type P2 } from './rest-curve';
import { reversed } from './outline';
import { THICK, UNITS, glyphOf, lettersIn } from './stroke-font';

/** 글 하나를 놓는 자리. 곧게면 밑줄의 맞춤점, 원호면 그 가운데 */
interface LetterSpot {
  x: number;
  y: number;
  text: string;
  /** 글의 주석(컨트롤러 화면에 나오는 글자만) */
  say?: string;
}
export interface LetterDraw {
  /** 대문자의 높이와, 이웃한 두 글자의 홈 사이에 남는 폭 */
  high: number;
  gap: number;
  /** 맞춤: −1 왼쪽, 0 가운데, 1 오른쪽 */
  align: -1 | 0 | 1;
  /** 곧게면 글이 가는 쪽, 원호면 가운데에서 본 맞춤점의 쪽(도, 반시계) */
  turn: number;
  /** 원호: 밑줄의 반지름과, 글자의 위가 바깥을 보는가 */
  arc: { r: number; out: boolean } | null;
  /** 새기는 깊이(윗면에서) */
  deep: number;
  /** 번호를 새기면 처음과 끝(글의 머리에 적는다) */
  nos?: readonly [string, string];
  spots: LetterSpot[];
}
/** 글에서 번호가 들어갈 자리 */
export const MARK = '{n}';
/** 첫 번호에서 k만큼 뒤의 번호. 0으로 시작하게 적었으면(0001) 그 자릿수를 지키고, 그 자릿수를 넘으면 null(99 다음이 00이 되지 않게) */
export function numberAt(first: string, k: number): string | null {
  const t = String(Number(first) + k);
  if (!/^0\d/.test(first)) return t;
  return t.length > first.length ? null : t.padStart(first.length, '0');
}
/** 부품마다의 글: 부품의 수와 사이, 번호가 먼저 느는 쪽 */
interface LetterPlan {
  text: string;
  first: string;
  x: number;
  y: number;
  nx: number;
  ny: number;
  px: number;
  py: number;
  by: 'x' | 'y';
}
/** 부품마다의 자리와 글. 번호는 부품마다 하나씩 오르고, 줄이 바뀌어도 늘 같은 쪽에서 다시 시작한다. 번호가 자릿수를 넘으면 null */
export function spotsFor(p: LetterPlan, most = Infinity): LetterSpot[] | null {
  const all = p.nx * p.ny;
  const has = p.text.includes(MARK);
  const out: LetterSpot[] = [];
  if (has && numberAt(p.first, all - 1) === null) return null;
  for (let k = 0; k < Math.min(all, most); k++) {
    const [i, j] = p.by === 'x' ? [k % p.nx, Math.floor(k / p.nx)] : [Math.floor(k / p.ny), k % p.ny];
    const n = has ? numberAt(p.first, k)! : '';
    out.push({ x: p.x + i * p.px, y: p.y + j * p.py, text: p.text.replaceAll(MARK, n), ...(all > 1 || has ? { say: `PART ${k + 1} OF ${all}${has ? ` - NO ${n}` : ''}` } : {}) });
  }
  return out;
}
/** 놓은 글자 하나. no = 그 글의 몇 번째 글자(1부터, 빈칸도 셈) */
interface Letter {
  spot: number;
  no: number;
  strokes: Edge[][];
}
export type LetterReason = 'letter-none' | 'letter-odd' | 'letter-cone' | 'letter-dia' | 'letter-small' | 'letter-fill' | 'letter-lap' | 'letter-arc' | 'letter-out' | 'letter-over' | 'letter-later' | 'letter-solid' | 'letter-through';
export interface LetterMade {
  steps: DrawStep[];
  /** 공구 끝의 높이와 홈의 폭 */
  low: number;
  wide: number;
  /** 새긴 글자의 수(빈칸은 빼고)와 내려가는 횟수 */
  count: number;
  dives: number;
  /** 이어진 글자 사이도 안전 높이로 건너가는가(새길 면보다 높은 살이 있을 때) */
  lifted: boolean;
  /** 글자와 글자 사이에 남는 가장 얇은 살과 그 자리(모두 넣은 사이보다 두꺼우면 null) */
  thin: { x: number; y: number; t: number } | null;
  /** 위에서 본 획들 */
  lines: Edge[];
}
/** 앞이나 뒤의 가공 하나가 지난 길: 윗면의 높이에서 날이 뻗는 반지름과, 이동마다 가장 낮은 높이 */
export interface Trod {
  part: number;
  r: number;
  runs: { e: Edge; z: number }[];
}
interface Cutter {
  dia: number;
  cone?: Cone | null;
}
/** 이보다 작은 글자는 적는 자리(0.001 mm)와 확인하는 폭(0.01 mm)에 뭉개진다(mm) */
const LEAST = 0.5;

/** 깊이 d에서 홈의 폭. 끝의 각이 없으면 볼 엔드밀이다 */
export function grooveAt(t: Cutter, d: number): number {
  if (t.cone) return t.cone.tip + 2 * d * Math.tan((t.cone.point * Math.PI) / 360);
  return d >= t.dia / 2 ? t.dia : 2 * Math.sqrt(Math.max(0, d * (t.dia - d)));
}
/** 끝에서 h만큼 위에서 날의 반지름 */
const radiusAt = (t: Cutter, h: number): number => Math.min(t.dia / 2, grooveAt(t, Math.max(0, h)) / 2);
/** 끝에서 가로로 rho인 데의 날의 높이 */
const heightAt = (t: Cutter, rho: number): number => (t.cone ? Math.max(0, rho - t.cone.tip / 2) / Math.tan((t.cone.point * Math.PI) / 360) : t.dia / 2 - Math.sqrt(Math.max(0, (t.dia / 2) ** 2 - rho * rho)));

/** 글자 단위의 토막을 (x, y)에 k배로, 각 a만큼 돌려 놓는다 */
function put(e: Edge, x: number, y: number, k: number, a: number): Edge {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const at = (u: number, v: number): [number, number] => [x + k * (u * c - v * s), y + k * (u * s + v * c)];
  const [p, q] = [at(e.ax, e.ay), at(e.bx, e.by)];
  if (!e.r) return lineEdge(...p, ...q);
  return { ...arcEdge(...at(e.cx, e.cy), e.r * k, e.a0 + a, e.sweep), ax: p[0], ay: p[1], bx: q[0], by: q[1] };
}
/** 글 하나의 길이(첫 글자의 왼쪽 획에서 끝 글자의 오른쪽 획까지) */
export function textLong(text: string, high: number, gap: number, wide: number): number {
  const l = lettersIn(text);
  return l.reduce((q, c) => q + (glyphOf(c)!.wide * high) / UNITS, 0) + Math.max(0, l.length - 1) * (gap + wide);
}
/** 글들을 놓는다. 글자마다 획(빈칸은 없음) */
export function layLetters(d: LetterDraw, wide: number): Letter[] {
  const k = d.high / UNITS;
  const t = (d.turn * Math.PI) / 180;
  return d.spots.flatMap(({ x, y, text }, spot) => {
    // 맞춤점에서 첫 글자의 왼쪽 획까지
    let s = (-(1 + d.align) / 2) * textLong(text, d.high, d.gap, wide);
    return lettersIn(text).flatMap((c, i): Letter[] => {
      const g = glyphOf(c)!;
      const own = g.wide * k;
      const from = s;
      s += own + d.gap + wide;
      if (!g.strokes.length) return [];
      let [u, v, a] = [x + from * Math.cos(t), y + from * Math.sin(t), t];
      if (d.arc) {
        const dir = d.arc.out ? -1 : 1;
        const at = t + (dir * (from + own / 2)) / d.arc.r;
        a = at + (dir * Math.PI) / 2;
        [u, v] = [x + d.arc.r * Math.cos(at) - (own / 2) * Math.cos(a), y + d.arc.r * Math.sin(at) - (own / 2) * Math.sin(a)];
      }
      return [{ spot, no: i + 1, strokes: g.strokes.map((l) => l.map((e) => put(e, u, v, k, a))) }];
    });
  });
}

/** 지은 글자들: 다른 글자와 붙는지 볼 때 함께 본다 */
export class Engraved {
  private shelf: Shelf<{ id: number; r: number }> | null = null;
  private most = 0;
  private next = 0;
  /** 글자들을 더하며, 다른 글자와의 사이에 남는 가장 얇은 살을 준다(far보다 두꺼우면 null) */
  *add(letters: readonly Letter[], r: number, size: number, far: number): Generator<void, { x: number; y: number; t: number } | null> {
    const shelf = (this.shelf ??= new Shelf(size));
    this.most = Math.max(this.most, r);
    let thin: { x: number; y: number; t: number } | null = null;
    for (const [n, l] of letters.entries()) {
      if (n % 64 === 63) yield;
      const all = l.strokes.flat();
      const id = this.next++;
      for (const e of all) {
        const [x, y, b] = ballOf(e);
        // far보다 두꺼운 살은 찾지 않는다
        shelf.near(x, y, b + r + this.most + far, (f, v) => {
          if (v.id === id) return false;
          const [u, w, q] = ballOf(f);
          if (Math.hypot(u - x, w - y) - q - b - r - v.r >= (thin?.t ?? far)) return false;
          const t = apart(e, f) - r - v.r;
          if (!thin || t < thin.t) {
            const p = [0, 0.25, 0.5, 0.75, 1].map((s) => pointAt(e, s)).reduce((a, q) => (near(f, q) < near(f, a) ? q : a));
            thin = { x: p[0], y: p[1], t };
          }
          return false;
        });
      }
      for (const e of all) shelf.add(e, { id, r });
    }
    return thin;
  }
}
const near = (f: Edge, [x, y]: P2): number => apart(f, lineEdge(x, y, x, y));

interface LetterAsk {
  letter: LetterDraw;
  letters: readonly Letter[];
  tool: Cutter;
  top: number;
  /** 층마다의 높이. 마지막이 공구 끝의 높이다 */
  zs: readonly number[];
  /** 온 면을 걷은 데까지 본 소재의 윗면과, 바닥 */
  high: number;
  bottom: number;
  safe: number;
  gap: number;
  mm: number;
  /** 앞의 가공들이 깎은 데와, 그 가공들이 지난 길 */
  past: readonly Past[];
  trod: readonly Trod[];
  engraved: Engraved;
  inside(x: number, y: number): number;
}
/** 글과 공구만 보아 짓지 못하는 까닭. 길을 놓기 앞에 본다 */
export function letterFault(d: LetterDraw, t: Cutter, mm: number): [LetterReason, ...number[]] | null {
  if (!d.spots.length || d.spots.some((s) => !s.text.trim())) return ['letter-none'];
  for (const s of d.spots) {
    const k = lettersIn(s.text).map((c) => !!glyphOf(c)).indexOf(false);
    if (k >= 0) return ['letter-odd', k + 1];
  }
  if (t.cone && (!(t.cone.point > 0 && t.cone.point < 180) || t.cone.tip >= t.dia)) return ['letter-cone', t.cone.point, t.cone.tip, t.dia];
  if (d.high * mm < LEAST - 1e-9) return ['letter-small', d.high, LEAST / mm];
  const wide = grooveAt(t, d.deep);
  if (t.cone && wide > t.dia + 1e-9) return ['letter-dia', wide, t.dia];
  if (wide > THICK * d.high + 1e-9) return ['letter-fill', wide, THICK * d.high];
  // 글자의 위가 가운데에 닿으면 이웃한 글자와 엉킨다(가장 높은 기호는 높이의 1.15배)
  if (d.arc && !d.arc.out && d.arc.r <= 1.15 * d.high) return ['letter-arc', d.arc.r, d.high];
  return null;
}

export function* makeLetters(a: LetterAsk): Generator<void, LetterMade | [LetterReason, ...number[]]> {
  const { letters, tool, top, zs, mm } = a;
  const low = zs[zs.length - 1]!;
  const fine = 0.004 / mm;
  const wide = grooveAt(tool, a.letter.deep);
  const r = wide / 2;
  if (low <= a.bottom + fine) return ['letter-through', low, a.bottom];
  const lines = letters.flatMap((l) => l.strokes.flat());
  const thin = yield* a.engraved.add(letters, r, a.letter.high, a.letter.gap * 1.01 + 2 * fine);
  if (thin && thin.t <= fine) return ['letter-lap', thin.x, thin.y];
  yield;
  // ── 새길 살이 그 높이에 온전히 있나 ──
  for (const [n, e] of lines.entries()) {
    if (n % 256 === 255) yield;
    if (!holds(e, a.inside, r, fine)) return ['letter-out', ...(pointAt(e, 0.5) as [number, number])];
  }
  const hole = yield* lower(lines, r, a.trod, top, fine);
  if (hole) return ['letter-over', hole.x, hole.y, hole.z, top];
  const deepIn = top < a.high - fine;
  if (deepIn) {
    const hit = yield* beside(lines, a, low, fine);
    if (hit) return ['letter-solid', ...hit];
  }

  // ── 길 ──
  const way = new Way(5e4 / mm, fine);
  const over = Math.min(a.safe, top + a.gap);
  let [dives, spot] = [0, -1];
  for (const [n, l] of letters.entries()) {
    if (n % 256 === 255) yield;
    const rest = [...l.strokes];
    while (rest.length) {
      let [best, flip, far] = [0, false, Infinity];
      for (const [k, s] of rest.entries())
        for (const back of [false, true]) {
          const [x, y] = back ? pointAt(s[s.length - 1]!, 1) : pointAt(s[0]!, 0);
          const d = dives && spot === l.spot ? Math.hypot(x - way.x, y - way.y) : k + +back;
          if (d < far - 1e-9) [best, flip, far] = [k, back, d];
        }
      const [s] = rest.splice(best, 1) as [Edge[]];
      let run = flip ? reversed(s) : s;
      let [x, y] = pointAt(run[0]!, 0);
      const first = way.steps.length;
      if (dives) {
        const up = deepIn || spot !== l.spot ? a.safe : over;
        way.to(0, way.x, way.y, up);
        way.to(0, x, y, up);
        way.to(0, x, y, over);
      }
      dives++;
      const dot = run.length === 1 && !lengthOf(run[0]!);
      for (const z of zs) {
        way.to(1, x, y, z);
        if (dot) continue;
        way.run(2, run, z);
        [x, y] = [way.x, way.y];
        run = reversed(run);
      }
      const { say } = a.letter.spots[l.spot]!;
      if (spot !== l.spot && say) way.steps[first]!.say = say;
      spot = l.spot;
    }
  }
  return { steps: way.steps, low, wide, count: letters.length, dives, lifted: deepIn, thin, lines };
}

/** 획에서 r 안을 top보다 낮게 깎은 길이 있으면 그 자리와 높이 */
export function* lower(lines: readonly Edge[], r: number, trod: readonly Trod[], top: number, fine: number): Generator<void, { part: number; x: number; y: number; z: number } | null> {
  for (const t of trod) {
    const runs = t.runs.filter((q) => q.z < top - 2 * fine);
    if (!runs.length) continue;
    const walls = new Walls(Math.max(2 * t.r, 1e-3), runs.map((q) => q.e));
    const need = t.r + r;
    for (const [n, e] of lines.entries()) {
      if (n % 256 === 255) yield;
      if (holds(e, (x, y) => walls.dist(x, y, 2 * need + lengthOf(e)), need - 2 * fine, fine)) continue;
      const [x, y] = [0, 0.25, 0.5, 0.75, 1].map((s) => pointAt(e, s)).reduce((a, q) => (walls.dist(q[0], q[1]) < walls.dist(a[0], a[1]) ? q : a));
      return { part: t.part, x, y, z: runs.reduce((z, q) => (near(q.e, [x, y]) < need ? Math.min(z, q.z) : z), top) };
    }
  }
  return null;
}
/** 낮은 데에 새길 때: 공구가 그보다 높이 선 살에 닿는 자리 */
function* beside(lines: readonly Edge[], a: LetterAsk, low: number, fine: number): Generator<void, [number, number] | null> {
  const { tool, top, high } = a;
  const slack = 0.02 / a.mm;
  const air = new Air(a.past, a.inside, slack, high);
  const big = tool.dia / 2;
  const levels = [...new Set([high, top, ...a.past.flatMap((p) => p.floors)])].filter((h) => h >= top - fine && h <= high);
  /** 높이 h에 선 살은 날이 거기서 뻗는 반지름보다 가까우면 닿는다: 그 바로 안의 둘레와, 사이의 둘레들 */
  const rounds = [...levels.flatMap((h) => ((rho) => [rho - slack, rho / 2])(radiusAt(tool, h - low))), big - slack].filter((rho, k, l) => rho > 0 && !l.slice(k + 1).some((v) => Math.abs(v - rho) < slack));
  let n = 0;
  for (const e of lines) {
    const parts = Math.max(1, Math.ceil(lengthOf(e) / (big / 4)));
    for (let k = 0; k <= parts; k++) {
      const [x, y] = pointAt(e, k / parts) as [number, number];
      if (++n % 64 === 0) yield;
      if (!air.clear(x, y, top)) return [x, y];
      if (air.room(x, y, top) >= big) continue;
      for (const rho of rounds)
        for (let i = 0; i < 48; i++) {
          const [u, v] = [x + rho * Math.cos((i * Math.PI) / 24), y + rho * Math.sin((i * Math.PI) / 24)];
          if (!air.clear(u, v, Math.max(top, low + heightAt(tool, rho)))) return [u, v];
        }
    }
  }
  return null;
}
