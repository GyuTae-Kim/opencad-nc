/**
 * 632차: 깎는 양에 맞춰 F만 고쳐 쓴 새 파일(순수 셈 — 화면은 src/app/feeds-ui.ts). 길은 건드리지 않는다.
 *
 * 프로그램의 F는 대개 가장 힘든 자리에 맞춘 한 값이라 얕게 깎거나 허공을 지날 때도 그 값으로 가고, 귀에서는 감김이 커져 날이 상한다.
 * 길의 토막마다 잰 단면(src/sim/bite.ts)으로 F를 정한다. **재료와 공구의 권장값은 없다**: 기준은 이 프로그램이 적은 F로 깎던 자리이고, 한도는 모두 사용자가 넣는다.
 *
 * | 자리 | F |
 * |---|---|
 * | 기준보다 많이 깎는 곳(귀) | 부피율이 기준까지 내려오게. 넣은 가장 작은 F까지만 |
 * | 기준보다 적게 깎는 곳 | 처음 F를 넘겨도 된다고 했을 때만. 부피율과(chip이면 날 하나의 가장 두꺼운 칩도) 기준을 넘지 않게, 넣은 가장 큰 F까지 |
 * | 허공 | 넣은 허공의 F |
 * | 깎지 않지만 닿아 있음(다듬은 바닥 · 벽) | 처음 F |
 *
 * 기준은 공구와 적은 F와 회전수가 같은 것끼리 따로 잡는다: 황삭의 부피율로 다듬기의 F를 올리지 않는다.
 *
 * **차례**(planFeeds): 토막마다의 F → 앞을 내다본다(살이나 귀에 닿기 lead 앞부터 미리 줄이고, 나온 뒤에 늘린다) → 줄로 묶는다(나눌 수 없는 줄은 그 안의 가장 작은 값) → 한 번에 step보다 크게 바꾸지 않는다.
 *
 * **글**(makeFeeds): 처음 글 그대로 두고 F 낱말만 바꾸거나 더한다. 한 이동 안에서 F가 달라지면 같은 직선 · 같은 원호 위에서 나눈다: 앞 토막들을 새 줄로 끼우고 처음 줄은 끝점까지 가는 마지막 토막이 된다
 * (원호를 I · J로 적었으면 그 줄의 I · J도 새 시작점에서 다시 적는다). 손대지 않는 줄(사이클 · 부프로그램 · 되풀이 · G95 · 식으로 적은 F …)이 앞의 F를 물려받으면 그 앞에 처음 F를 되돌리는 줄을 넣는다.
 *
 * **지은 뒤에 다시 읽어 견준다**(sameButFeed): 이동마다의 자리 · 공구 · 회전수 · 상태가 처음과 같고, F가 정한 것보다 크지 않고 한도 안일 때만 낸다.
 *
 * 일의 양: 이동 수 + 토막 수 + 돈 블록의 수. STEP마다 쉰다(yield).
 */
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_CYCLE, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_OFF_WORK, FLAG_PER_REV, FLAG_START_EST, FLAG_TOOL_TILT, MODAL_INC, MODAL_POLAR, MOVE_ARC, MOVE_FEED, MOVE_RAPID, PLANE_AXES } from './model';
import { STEP, Stop, gsOf, readRow, stop } from './place';
import type { Why } from './restart';
import { BITE_AIR, BITE_CUT, type Bites } from './sim/bite';
import { STEP_BACK, STEP_CALL, STEP_CTRL, STEP_CYCLE, STEP_LOOP, STEP_SET, type NcStepFrame } from './steps';
import { sourceLine } from './text';
import { codesOf, framesOf, gap3, pack, sizeOf, toProgram, type Out, type UnfoldDoc, type Unfolded } from './unfold';
import { N_NUMBERS, inside, renumbered } from './unfold-words';
import { heiEnd, heiLine, sieLine } from './words';

/** 공구 하나의 한도(문서 단위/분). 비운 것은 그 쪽으로 바꾸지 않는다 */
export interface FeedLimit {
  max: number | null;
  min: number | null;
  air: number | null;
}
export interface FeedAsk {
  /** 처음 F를 넘겨도 된다 */
  over: boolean;
  /** 기준: 보통(깎는 길이의 가운뎃값)이거나 가장 힘든 자리 */
  base: 'usual' | 'most';
  /** 올릴 때 날 하나의 가장 두꺼운 칩도 기준을 넘지 않게 */
  chip: boolean;
  /** 한 번에 바꾸는 몫(0.25 = 25%) */
  step: number;
  /** 귀와 살에 닿기 앞에서 미리 줄이는 거리(문서 단위) */
  lead: number;
  limits: ReadonlyMap<number, FeedLimit>;
  /** 634차: 토막마다 동력 · 토크 · 힘의 한도에 맞는 F ÷ 처음 F(power.ts). 넘는 데는 여기까지 줄이고, 올릴 때도 넘지 않는다 */
  cap?: Float32Array;
  /** 소재의 크기를 정하지 않았다(어림): 허공이라 본 데가 살일 수 있으므로 올리지 않는다 */
  guessed: boolean;
  /** 지름을 모르거나 칸에 견주어 가는 공구: 손대지 않는다 */
  skip: ReadonlyMap<number, string>;
  /** 문서 단위로 1 mm */
  mm: number;
  /** 636차: 여러 면에서 깎는 프로그램: 면에 넣어 잰 이동이면 공구가 기울어 있어도 고친다 */
  sides?: boolean;
}

/** 손대지 않은 까닭 */
const KEEP = {
  cycle: '사이클(구멍 · 탭 · 보링 · 포켓)',
  sub: '부프로그램과 되풀이 안의 줄, 여러 번 도는 줄',
  rev: '회전당 이송(G95)이나 시간으로 적은 이송(G93)',
  thread: '주축과 맞물린 이동',
  value: 'F를 변수나 식, 날 하나의 이송(FZ · FU)으로 적은 줄',
  none: '앞에 F를 적은 적이 없는 줄',
  skip: '건너뛰기 표시(/)가 있는 줄',
  tilt: '공구가 기울었거나 자리를 모르는 이동',
} as const;
export type FeedKeep = keyof typeof KEEP;
type Keep = FeedKeep;
export const keepText = (k: Keep): string => KEEP[k];

export const NO_CHANGE = '넣은 한도 안에서 바꿀 F가 없습니다.';
const DIFFERS_PATH = '지은 파일을 다시 읽으니 이 줄의 길이나 상태가 처음 파일과 다릅니다.';
const DIFFERS_FEED = '지은 파일을 다시 읽으니 이 줄의 F가 정한 것과 다릅니다.';
const WARNED = '지은 파일을 읽으니 처음 파일에 없던 경고가 나옵니다.';
export const N_WHOLE = '이 줄들은 나누지 않고 줄 전체의 F를 가장 작은 값에 맞췄습니다: 증분(G91), 반경 보정을 켠 줄, 기울인 면의 원호, 다른 코드가 함께 있는 줄.';
const N_IJ = '나눈 원호는 I · J · K를 새 시작점에서 다시 적었습니다.';
export const N_BACK = '손대지 않는 줄 앞에는 처음 F로 되돌리는 줄을 넣었습니다.';

/** F를 함께 갖는 길의 한 마디: 나눌 수 있는 줄이면 토막 몇 개, 아니면 줄 전체 */
interface Node {
  /** 토막 [a, b) */
  a: number;
  b: number;
  /** 돈 차례 */
  step: number;
  move: number;
  len: number;
  /** 처음 F */
  feed: number;
  /** 처음 F의 몇 배까지 되나 */
  most: number;
  /** 손대지 않는 줄 */
  fixed: boolean;
  /** 급속 없이, 같은 F로 이어진 길의 번호 */
  run: number;
  /** 정한 F */
  value: number;
}
/** 기준 하나: 공구 · 적은 F · 회전수가 같은 것 */
interface FeedBase {
  tool: number;
  feed: number;
  spin: number;
  /** 기준이 된 단면과 칩 */
  area: number;
  chip: number;
}
export interface FeedPlan {
  nodes: Node[];
  bases: FeedBase[];
  /** 줄마다 나눌 수 있나(돈 차례 k) */
  lines: Map<number, Line>;
  /** 까닭 → 줄의 수와 처음 줄 */
  kept: Map<Keep, { count: number; line: number }>;
  /** 토막마다 되는 가장 큰 F(견줄 때 쓴다) */
  most: Float32Array;
}

// ───────────────────────── 줄 읽기 ─────────────────────────

interface Item {
  c: string;
  at: number;
  from: number;
  end: number;
  v: number | null;
}
interface Line {
  /** 자리와 F와 이동 방식 말고는 아무것도 없는 줄(나눌 수 있다) */
  plain: boolean;
  items: Item[];
  f: Item | null;
  /** 수로 적지 않은 F */
  odd: boolean;
  skip: boolean;
  /** F를 넣을 자리(주석 앞) */
  put: number;
  /** 앞의 F를 물려받지도, 바꾸지도 않는다고 말할 수 없는 줄(사이클 · 부르기 · 방식 바꾸기) */
  leans: boolean;
}
/** 이만큼(초)도 줄이지 못하는 토막은 올리지 않는다 */
const LITTLE = 0.3;
const PLAIN_G = new Set([1, 2, 3]);
/** 이 낱말들만 있으면 이동 말고는 하는 일이 없다 */
const PLAIN = new Set(['N', 'G', 'X', 'Y', 'Z', 'I', 'J', 'K', 'R', 'F', 'CR']);

function readLine(t: string, kind: 'g' | 's' | 'h'): Line {
  const items: Item[] = [];
  const out: Line = { plain: false, items, f: null, odd: false, skip: false, put: 0, leans: false };
  if (kind === 'g') {
    const r = readRow(t);
    for (const w of r.words) items.push({ c: w.comma ? `,${w.c}` : w.c, at: w.at, from: w.from, end: w.end, v: w.v });
    out.skip = r.skip;
    const gs = gsOf(r);
    out.plain = !r.skip && !r.flow && !r.set && r.odd === null && items.length > 0 && items.every((x) => PLAIN.has(x.c) && x.v !== null && (x.c !== 'G' || PLAIN_G.has(x.v)));
    out.leans = r.flow || r.set || r.odd !== null || gs.some((g) => (g >= 65 && g < 68) || (g >= 70 && g < 90) || g === 93 || g === 94 || g === 95 || g === 20 || g === 21) || r.words.some((w) => w.c === 'M' && (w.v === null || w.v === 97 || w.v === 98 || w.v === 99 || w.v === 198));
  } else if (kind === 's') {
    const r = sieLine(t);
    for (const w of r.tokens) items.push({ c: w.as === 'word' || w.as === 'set' ? w.c : `${w.as}:${w.c}`, at: w.at, from: w.from, end: w.end, v: w.v });
    out.skip = r.skip;
    out.plain = !r.skip && r.odd === null && items.length > 0 && items.every((x) => PLAIN.has(x.c) && x.v !== null && (x.c !== 'G' || PLAIN_G.has(x.v)));
    // 모서리에서만 듣는 이송(FRC · FRCM)과 날 하나의 이송(FZ)은 F를 바꿔도 따라오지 않는다
    out.leans = r.odd !== null || r.tokens.some((w) => w.as === 'call' || w.as === 'label' || (w.as === 'name' && w.c !== 'SUPA') || /^(?:FRCM?|FZ|FB|FGREF|L|P)$/.test(w.c) || (w.c === 'G' && w.v !== null && ((w.v >= 93 && w.v <= 97) || w.v === 70 || w.v === 71 || w.v === 700 || w.v === 710 || w.v === 33 || w.v === 331 || w.v === 332 || w.v === 63)));
    out.odd = r.tokens.some((w) => /^(?:FRCM?|FZ|FB)$/.test(w.c));
  } else {
    const r = heiLine(t);
    out.skip = r.skip;
    for (const [i, w] of r.words.entries()) {
      const m = /^(I?[XYZ]|F|CR|R(?=[-+\d])|DR|C$|L$|M)([-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+))?$/.exec(w.t);
      const v = m?.[2] ? Number(m[2].replace(',', '.')) : null;
      items.push(m && (v !== null || i === 0 || /^DR/.test(w.t)) ? { c: m[1]!, at: w.at, from: w.at + m[1]!.length, end: w.end, v } : { c: /^DR[-+]$/.test(w.t) ? 'DR' : `?${w.t}`, at: w.at, from: w.at, end: w.end, v: null });
    }
    const head = items[0]?.c;
    out.plain = !r.skip && !r.more && (head === 'L' || head === 'C' || head === 'CR') && items.slice(1).every((x) => (/^[XYZ]$/.test(x.c) && x.v !== null) || x.c === 'DR' || x.c === 'R' || (x.c === 'F' && x.v !== null));
    out.odd = r.words.some((w) => /^F(?!MAX$)[^-+\d.]/.test(w.t));
    out.leans = r.more || out.odd || r.words.some((w) => /^M(?:89|99|98|97|103|109|110|136|137)$/.test(w.t) || /[^A-Z"]?Q[LRS]?\d/.test(w.t)) || (r.words.length > 0 && !/^(?:L|C|CR|CC|CT|CP|LP|CTP|RND|CHF|TOOL|BLK|BEGIN|END|STOP|M\d+|RND\d.*|RNDR.*|CHF\d.*)$/.test(r.words[0]!.t));
  }
  out.f = items.find((x) => x.c === 'F') ?? null;
  if (out.f && out.f.v === null) out.odd = true;
  const last = items[items.length - 1];
  out.put = last ? last.end : t.length;
  return out;
}

// ───────────────────────── F 정하기 ─────────────────────────

const middle = (list: [value: number, weight: number][]): number => {
  list.sort((a, b) => a[0] - b[0]);
  const all = list.reduce((n, x) => n + x[1], 0);
  let sum = 0;
  for (const [v, w] of list) if ((sum += w) >= all / 2) return v;
  return 0;
};

/** 앞으로 ahead 안에서 가장 작은 값(같은 길 안에서만). pos = 토막이 시작하는 자리 */
function ahead(v: Float32Array, pos: Float64Array, run: ArrayLike<number>, far: number): Float32Array {
  const out = new Float32Array(v.length);
  const line = new Int32Array(v.length);
  let [head, tail] = [0, 0];
  for (let i = v.length - 1; i >= 0; i--) {
    if (i + 1 < v.length && run[i + 1] !== run[i]) [head, tail] = [0, 0];
    while (tail > head && v[line[tail - 1]!]! >= v[i]!) tail--;
    line[tail++] = i;
    // 토막 i의 끝에서 far 안에 시작하는 것까지
    const end = (i + 1 < v.length && run[i + 1] === run[i] ? pos[i + 1]! : pos[i]!) + far;
    while (line[head] !== i && pos[line[head]!]! > end + 1e-9) head++;
    out[i] = v[line[head]!]!;
  }
  return out;
}

/** 돈 차례마다 F를 손댈 수 있나. seen = 면에 넣어 잰 이동(여러 면에서 깎는 프로그램), rev = 회전당 이송도, subs = 부프로그램과 여러 번 도는 줄도(637차 — finish-feeds.ts) */
export function* freeLines(d: UnfoldDoc, { seen, rev, subs }: { seen: Uint8Array | null; rev: boolean; subs: boolean }): Generator<void, { lines: Map<number, Line>; stepOf: Int32Array; free: Uint8Array; whys: Map<number, Keep> }> {
  const { moves: m, source } = d;
  const s = d.steps!;
  const kind = d.kind === 'heidenhain' ? 'h' : d.dialect === 'siemens' ? 's' : 'g';
  const times = new Uint32Array(source.lineCount);
  for (let k = 0; k < s.count; k++) times[s.line[k]!]!++;
  const lines = new Map<number, Line>();
  /** 손대지 않는 돈 차례와 그 까닭 */
  const whys = new Map<number, Keep>();
  /** 이동마다: 돈 차례, 손대는가 */
  const stepOf = new Int32Array(m.count).fill(-1);
  const free = new Uint8Array(m.count);
  let known = false;
  for (let k = 0; k < s.count; k++) {
    if (k % STEP === STEP - 1) yield;
    const l = s.line[k]!;
    const [from, to] = [s.move[k]!, k + 1 < s.count ? s.move[k + 1]! : m.count];
    for (let i = from; i < to; i++) stepOf[i] = k;
    let cuts = false;
    for (let i = from; i < to; i++) if (m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST)) cuts = true;
    const t = readLine(sourceLine(source, l), kind);
    lines.set(k, t);
    if (t.f) known = t.f.v !== null;
    if (!cuts) continue;
    let why: Keep | null = null;
    for (let i = from; i < to; i++) {
      const f = m.flags[i]!;
      if (m.kind[i] === MOVE_RAPID) continue;
      if (f & FLAG_CYCLE || (m.kind[i] !== MOVE_FEED && m.kind[i] !== MOVE_ARC) || m.modal[i]! >> 8) why ??= 'cycle';
      if (f & FLAG_INVERSE_TIME || (f & FLAG_PER_REV && !rev)) why ??= 'rev';
      if (seen ? !seen[i] || f & (FLAG_OFF_WORK | FLAG_START_EST) : f & (FLAG_TOOL_TILT | FLAG_OFF_WORK | FLAG_START_EST)) why ??= 'tilt';
      if (!(m.feed[i]! > 0)) why ??= 'none';
    }
    if (s.flags[k]! & (STEP_CYCLE | STEP_CALL)) why ??= 'cycle';
    if (((s.depth[k] || times[l]! > 1) && !subs) || s.flags[k]! & (STEP_CTRL | STEP_LOOP | STEP_BACK | STEP_SET)) why ??= 'sub';
    if (t.skip) why ??= 'skip';
    if (t.odd || !known) why ??= t.odd ? 'value' : 'none';
    if (t.leans) why ??= 'cycle';
    for (let i = from; i < to; i++) if (leadsAt(d.threads, i)) why ??= 'thread';
    if (why) whys.set(k, why);
    else free.fill(1, from, to);
  }
  return { lines, stepOf, free, whys };
}

export function* planFeeds(d: UnfoldDoc, b: Bites, ask: FeedAsk): Generator<void, FeedPlan | { ok: false; whys: Why[] }> {
  try {
    const s = d.steps!;
    if (s.fault) throw new Stop(s.fault);
    const { moves: m } = d;
    const kind = d.kind === 'heidenhain' ? 'h' : d.dialect === 'siemens' ? 's' : 'g';
    const seen = ask.sides ? new Uint8Array(m.count) : null;
    if (seen) for (let p = 0; p < b.count; p++) seen[b.move[p]!] = 1;
    const kept: FeedPlan['kept'] = new Map();
    const { lines, stepOf, free, whys } = yield* freeLines(d, { seen, rev: false, subs: false });
    for (const [l, k] of whys) {
      const had = kept.get(k);
      if (had) had.count++;
      else kept.set(k, { count: 1, line: s.line[l]! });
    }

    // ── 기준: 공구와 적은 F와 회전수마다 ──
    const groups = new Map<string, { base: FeedBase; area: [number, number][]; chip: [number, number][] }>();
    const groupOf = (i: number): string => `${m.tool[i]} ${m.feed[i]} ${m.spindle[i]}`;
    const err = b.cell / 2;
    for (let p = 0; p < b.count; p++) {
      const i = b.move[p]!;
      if (b.state[p] !== BITE_CUT || b.down[p] || !free[i] || ask.skip.has(m.tool[i]!)) continue;
      const key = groupOf(i);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { base: { tool: m.tool[i]!, feed: m.feed[i]!, spin: m.spindle[i]!, area: 0, chip: 0 }, area: [], chip: [] }));
      g.area.push([b.area[p]!, b.len[p]!]);
      g.chip.push([b.chip[p]!, b.len[p]!]);
    }
    const bases: FeedBase[] = [];
    for (const g of groups.values()) {
      const most = (l: [number, number][]): number => l.reduce((n, x) => Math.max(n, x[0]), 0);
      // 거의 스치기만 하는 토막은 보통을 정하지 않는다
      const top = most(g.area);
      const real = g.area.flatMap((x, q) => (x[0] > 0.05 * top ? [q] : []));
      g.base.area = ask.base === 'most' ? top : middle(real.map((q) => g.area[q]!));
      g.base.chip = ask.base === 'most' ? most(g.chip) : middle(real.map((q) => g.chip[q]!));
      bases.push(g.base);
    }
    yield;

    // ── 토막마다 되는 F의 몫 ──
    const ratio = new Float32Array(b.count).fill(1);
    /** 줄인 데의 F(문서 단위/분). lowest = 넣은 가장 작은 F의 몫 */
    const slow = new Float32Array(b.count).fill(Infinity);
    const lowest = new Float32Array(b.count).fill(1);
    const steps = Math.log(1 + ask.step);
    for (let p = 0; p < b.count; p++) {
      if (p % STEP === STEP - 1) yield;
      const i = b.move[p]!;
      const [tool, feed] = [m.tool[i]!, m.feed[i]!];
      const limit = ask.limits.get(tool);
      if (free[i] && limit && !ask.skip.has(tool)) {
        const over = ask.over && !ask.guessed;
        const cap = limit.max !== null ? (over ? limit.max / feed : Math.min(1, limit.max / feed)) : 1;
        const low = Math.min(cap, limit.min !== null ? Math.min(1, limit.min / feed) : 1);
        lowest[p] = low;
        let r = 1;
        if (b.state[p] === BITE_AIR) r = over && limit.air !== null ? Math.max(1, limit.air / feed) : Math.min(1, cap);
        else if (b.state[p] === BITE_CUT) {
          const g = groups.get(groupOf(i))?.base;
          if (g && !b.down[p]) {
            const force = ask.cap?.[p] ?? Infinity;
            const room = Math.min(g.area / Math.max(1e-12, b.over[p]!), ask.chip ? g.chip / Math.max(1e-6, b.chipOver[p]!) : Infinity, force);
            // 칸의 어림을 빼고도 기준보다 많이 깎는 데만 줄이고, 줄일 때는 어림을 더한 단면으로 줄인다
            const sure = b.area[p]! - err * b.depth[p]!;
            const down = Math.min(sure > g.area ? g.area / b.over[p]! : 1, force);
            r = down < 1 ? down : Math.max(1, room);
            // 단으로 나눈 값 아래로 맞춘다: F가 줄마다 조금씩 달라지지 않게
            if (r !== 1) r = Math.exp(Math.floor(Math.log(r) / steps + 1e-6) * steps);
            if (r > 1) r = Math.max(1, Math.min(r, cap));
          }
          r = Math.max(low, Math.min(r, cap));
        } else r = Math.min(1, cap);
        ratio[p] = r;
      }
      if (ratio[p]! < 1) slow[p] = ratio[p]! * feed;
    }
    // ── 앞을 내다본다 ──
    const pos = new Float64Array(b.count);
    /** 급속 없이 이어지고 적은 F도 같은 길 */
    const same = new Int32Array(b.count);
    let id = 0;
    for (let p = 1; p < b.count; p++) {
      pos[p] = pos[p - 1]! + b.len[p - 1]!;
      const [i, j] = [b.move[p]!, b.move[p - 1]!];
      if (b.run[p] !== b.run[p - 1] || m.feed[i] !== m.feed[j] || m.tool[i] !== m.tool[j]) id++;
      same[p] = id;
    }
    const lead = Math.max(ask.lead, 1.5 * b.size);
    const near = ahead(ratio, pos, same, lead);
    const calm = ahead(slow, pos, b.run, lead);
    const most = new Float32Array(b.count);
    /** 적은 F가 다른 다음 길에서 허공이 아닌 첫 자리: 거기로 다가가는 동안에는 처음 F를 넘지 않는다 */
    const other = new Float64Array(b.count).fill(Infinity);
    let [solid, beyond] = [Infinity, Infinity];
    for (let p = b.count - 1; p >= 0; p--) {
      if (p + 1 < b.count && b.run[p + 1] !== b.run[p]) solid = beyond = Infinity;
      else if (p + 1 < b.count && same[p + 1] !== same[p]) beyond = solid;
      other[p] = beyond;
      if (b.state[p] !== BITE_AIR || !free[b.move[p]!]) solid = pos[p]!;
    }
    // 나온 뒤에 늘린다: 바로 앞 토막의 것까지
    for (let p = 0; p < b.count; p++) {
      const next = other[p]! <= pos[p]! + b.len[p]! + lead ? 1 : Infinity;
      const back = p && same[p] === same[p - 1] ? ratio[p - 1]! : Infinity;
      most[p] = Math.min(near[p]!, next, back, Math.max(lowest[p]!, calm[p]! / m.feed[b.move[p]!]!));
    }

    // ── 마디로 묶는다 ──
    const nodes: Node[] = [];
    const least = Math.max(b.size, ask.mm);
    const comp = compAt(d);
    const modes = splitModes(d, kind);
    for (let p = 0; p < b.count; ) {
      const i = b.move[p]!;
      const k = stepOf[i]!;
      let q = p + 1;
      if (free[i] && modes(i, k, lines.get(k)!) && !comp(i)) {
        // 이 이동의 토막들을 너무 짧지 않게
        let end = q;
        while (end < b.count && b.move[end] === i) end++;
        const each = Math.max(1, Math.ceil(least / b.len[p]! - 1e-6));
        while (p < end) {
          const stopAt = end - p < 2 * each ? end : p + each;
          nodes.push(nodeOf(p, stopAt, i, k));
          p = stopAt;
        }
        continue;
      }
      while (q < b.count && stepOf[b.move[q]!] === k && b.run[q] === b.run[p]) q++;
      nodes.push(nodeOf(p, q, i, k));
      p = q;
    }
    function nodeOf(a: number, e: number, move: number, step: number): Node {
      let [len, top] = [0, Infinity];
      for (let q = a; q < e; q++) [len, top] = [len + b.len[q]!, Math.min(top, most[q]!)];
      const fixed = !free[move] || ask.skip.has(m.tool[move]!) || !ask.limits.has(m.tool[move]!);
      return { a, b: e, step, move, len, feed: m.feed[move]!, most: fixed ? 1 : top, fixed, run: same[a]!, value: 0 };
    }
    // 급속으로 끊겨 두 마디가 된 줄도 F는 하나다
    for (let q = 1; q < nodes.length; q++) if (nodes[q]!.step === nodes[q - 1]!.step && nodes[q]!.move !== nodes[q - 1]!.move) nodes[q]!.most = nodes[q - 1]!.most = Math.min(nodes[q]!.most, nodes[q - 1]!.most);
    yield;
    // ── 한 번에 바꾸는 몫 ──
    const pace = (list: Node[]): void => {
      let gone = Infinity;
      for (let q = 1; q < list.length; q++) {
        const [u, v] = [list[q - 1]!, list[q]!];
        gone += u.len;
        if (u.run !== v.run) {
          gone = Infinity;
          continue;
        }
        if (v.fixed || v.most <= u.most) {
          if (v.most !== u.most) gone = Infinity;
          continue;
        }
        const top = gone >= least - 1e-9 ? u.most * (1 + ask.step) : u.most;
        v.most = Math.min(v.most, top);
        if (v.most > u.most) gone = 0;
      }
    };
    pace(nodes);
    nodes.reverse();
    pace(nodes);
    nodes.reverse();
    // 위의 둘은 낮추기만 하므로, 한 줄에 든 두 마디를 다시 맞춘다
    for (let q = 1; q < nodes.length; q++) if (nodes[q]!.step === nodes[q - 1]!.step && nodes[q]!.move !== nodes[q - 1]!.move) nodes[q]!.most = nodes[q - 1]!.most = Math.min(nodes[q]!.most, nodes[q - 1]!.most);
    // 잠깐 올렸다 내리는 토막은 줄만 늘린다: 이어서 올린 데가 LITTLE초도 줄이지 못하면 처음 F로
    for (let q = 0; q < nodes.length; ) {
      let [e, saved] = [q, 0];
      while (e < nodes.length && nodes[e]!.most > 1 + 1e-6 && nodes[e]!.run === nodes[q]!.run) {
        const { len, feed, most: v } = nodes[e++]!;
        saved += (len / feed) * (1 - 1 / v) * 60;
      }
      if (e > q && saved < LITTLE) for (let k = q; k < e; k++) nodes[k]!.most = 1;
      q = Math.max(e, q + 1);
    }
    for (const n of nodes) n.value = n.fixed || Math.abs(n.most - 1) < 1e-6 ? n.feed : roundDown(n.feed * n.most, ask.limits.get(m.tool[n.move]!)!.min, d.units === 'inch');
    const bound = new Float32Array(b.count);
    for (let p = 0; p < b.count; p++) bound[p] = Math.max(most[p]!, 0) * m.feed[b.move[p]!]!;
    return { nodes, bases, lines, kept, most: bound };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}

/** 한도를 넘지 않게 버림한다: 유효 숫자 셋쯤. 가장 작은 F보다 작아지면 그 값으로 */
export function roundDown(v: number, min: number | null, inch: boolean): number {
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
  const p = 10 ** Math.min(digits, inch ? 2 : 1);
  const r = Math.floor(v * p + 1e-4) / p;
  return min !== null && r < min && v >= min - 1e-3 ? min : r > 0 ? r : v;
}

const leadsAt = (list: readonly number[] | undefined, move: number): boolean => {
  for (let k = 0; k < (list?.length ?? 0); k += 2) if (list![k]! <= move && move < list![k + 1]!) return true;
  return false;
};
/** 반경 보정을 켠 이동인가. 이동의 차례로 묻는다 */
function compAt(d: UnfoldDoc): (move: number) => boolean {
  const runs = d.compRuns ?? [];
  let k = 0;
  return (move) => {
    while (k < runs.length && runs[k]!.end <= move) k++;
    return k < runs.length && runs[k]!.first <= move;
  };
}
/** 반경 보정을 끄며 떠나는 이동인가(633차). 공구는 옮겨 둔 자리에서 그 이동의 끝으로 비스듬히 간다. 나누면 첫 조각의 끝으로 먼저 가서 방금 깎은 벽을 파고든다. 이동의 차례로 묻는다 */
function leavesAt(d: UnfoldDoc): (move: number) => boolean {
  const { moves: m } = d;
  let [k, on] = [0, false];
  return (move) => {
    for (; k < move; k++) {
      if (m.flags[k]! & (FLAG_COMP_LEFT | FLAG_COMP_RIGHT)) on = true;
      else if (on && [0, 1, 2].filter((a) => Math.abs(m.points[k * 3 + 3 + a]! - m.points[k * 3 + a]!) > 1e-9).length > (Math.abs(m.points[k * 3 + 5]! - m.points[k * 3 + 2]!) > 1e-9 ? 1 : 0)) on = false;
    }
    return on;
  };
}
/** 그 이동을 같은 직선 · 같은 원호 위에서 나눠 적을 수 있나. 이동의 차례로 묻는다 */
function splitModes(d: UnfoldDoc, kind: 'g' | 's' | 'h'): (move: number, step: number, t: Line) => boolean {
  const { moves: m, arcs } = d;
  const s = d.steps!;
  const absolute = kind === 'g' && /G\s*90\.1(?!\d)/i.test(new TextDecoder('latin1').decode(d.source.bytes));
  const leaves = leavesAt(d);
  return (i, k, t) => {
    const [from, to] = [s.move[k]!, k + 1 < s.count ? s.move[k + 1]! : m.count];
    if (leaves(i) || !t.plain || to - from !== 1 || m.modal[i]! & (MODAL_INC | MODAL_POLAR)) return false;
    const a = m.arc[i]!;
    if (m.kind[i] === MOVE_ARC) {
      if (a < 0 || absolute || Math.abs(arcs.sweep[a]!) > 2 * Math.PI + 1e-9) return false;
      const r = t.items.find((x) => x.c === 'R' || x.c === 'CR');
      // 반지름으로 적은 원호는 180도까지만: 나눈 뒤에도 같은 글이 같은 원호를 뜻한다
      if (r && r.v !== null && (r.v < 0 || Math.abs(arcs.sweep[a]!) > Math.PI + 1e-9)) return false;
      if (kind === 'h' && t.items[0]!.c === 'L') return false;
    }
    return true;
  };
}

// ───────────────────────── 글 짓기 ─────────────────────────

export interface FeedMade extends Unfolded {
  /** 토막마다 적은 F(문서 단위/분) */
  want: Float32Array;
  /** 고친 줄 · 나눈 줄 · 더한 줄의 수 */
  changed: number;
  split: number;
  added: number;
}

export function* makeFeeds(d: UnfoldDoc, bytes: Uint8Array, plan: FeedPlan): Generator<void, { ok: true; made: FeedMade } | { ok: false; whys: Why[] }> {
  try {
    const { moves: m, arcs, source } = d;
    const s = d.steps!;
    const kind = d.kind === 'heidenhain' ? 'h' : d.dialect === 'siemens' ? 's' : 'g';
    const textOf = (l: number): string => sourceLine(source, l);
    // 자리마다의 소수: 프로그램이 적은 만큼
    let digits = d.units === 'inch' ? 4 : 3;
    let [spaced, dotted, plus] = [0, false, kind === 'h'];
    for (const t of plan.lines.values()) {
      for (const x of t.items) if (/^[XYZIJKR]$/.test(x.c) && x.v !== null) digits = Math.max(digits, Math.min(6, String(x.v).split('.')[1]?.length ?? 0));
      if (t.items.length > 1) spaced += t.items[1]!.at > t.items[0]!.end ? 1 : -1;
    }
    for (let l = 0; l < source.lineCount && kind === 'g' && !dotted; l++) dotted = /F\s*\d+\.\d*/i.test(textOf(l));
    const gap = spaced >= 0 ? ' ' : '';
    plus = kind === 'h';
    const num = (v: number): string => {
      const r = Number(v.toFixed(digits)) + 0;
      const t = String(Math.abs(r) < 1e-9 ? 0 : r);
      return kind === 'g' ? (t.includes('.') ? t : `${t}.`) : plus && r >= 0 ? `+${t}` : t;
    };
    const fNum = (v: number): string => {
      const t = String(Number(v.toFixed(4)));
      return kind === 'g' && dotted && !t.includes('.') ? `${t}.` : t;
    };
    // ── 돈 차례마다의 마디 ──
    const at = new Map<number, Node[]>();
    for (const n of plan.nodes) {
      const l = at.get(n.step);
      if (l) l.push(n);
      else at.set(n.step, [n]);
    }
    /** 줄마다: 앞에 끼울 줄, 고친 글, 뒤에 끼울 줄 */
    const edits = new Map<number, { before: string[]; text: string | null; after: string[] }>();
    const editOf = (l: number): { before: string[]; text: string | null; after: string[] } => {
      let e = edits.get(l);
      if (!e) edits.set(l, (e = { before: [], text: null, after: [] }));
      return e;
    };
    const frame = framesOf(s);
    /** 새 글에서 켜진 F와, 처음 글에서 켜진 F(문서 단위). text = 처음 글에 적힌 그 F */
    let now = NaN;
    let was = NaN;
    let text = '';
    let last = -1;
    const counts = { changed: 0, split: 0, added: 0 };
    const want = new Float32Array(plan.most.length);
    for (const n of plan.nodes) want.fill(n.value, n.a, n.b);
    let [arcsCut, backs] = [false, false];
    for (let k = 0; k < s.count; k++) {
      if (k % STEP === STEP - 1) yield;
      const f = frame.next().value;
      const l = s.line[k]!;
      const t = plan.lines.get(k)!;
      const src = textOf(l);
      const list = at.get(k)?.filter((n) => !n.fixed);
      const [from, to] = [s.move[k]!, k + 1 < s.count ? s.move[k + 1]! : m.count];
      if (!list?.length) {
        // 이 줄이 앞의 F를 물려받는가
        let cuts = false;
        for (let i = from; i < to; i++) if (m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST)) cuts = true;
        const leans = !t.f && (cuts || t.leans || !!s.depth[k] || !!(s.flags[k]! & (STEP_CTRL | STEP_SET | STEP_CALL | STEP_LOOP | STEP_BACK | STEP_CYCLE)));
        if (leans && Math.abs(now - was) > 1e-6 && !Number.isNaN(now)) {
          if (last < 0 || !text) stop(DIFFERS_FEED, l);
          editOf(last).after.push(kind === 'h' ? `L F${text}` : `F${text}`);
          counts.added++;
          backs = true;
          now = was;
        }
        if (t.f) {
          text = src.slice(t.f.from, t.f.end).trim();
          for (let i = from; i < to; i++) if (m.kind[i] !== MOVE_RAPID) was = m.feed[i]!;
          // 이동 없이 F만 적은 줄: 다음 이동이 그 값을 말해 준다
          if (!cuts) was = nextFeed(m, to);
          now = was;
        } else if (cuts) now = was = m.feed[to - 1]!;
        last = kind === 'h' ? heiEnd(textOf, l, source.lineCount) - 1 : l;
        continue;
      }
      if (t.f) text = src.slice(t.f.from, t.f.end).trim();
      was = list[0]!.feed;
      // F가 같은 이웃 마디를 하나로
      const parts: { value: number; end: number }[] = [];
      for (const n of list) {
        const p = parts[parts.length - 1];
        if (p && Math.abs(p.value - n.value) < 1e-6) p.end = n.b;
        else parts.push({ value: n.value, end: n.b });
      }
      const e = editOf(l);
      const i = list[0]!.move;
      const ends = parts.length > 1 ? cutsOf(d, plan, list, parts, i, f, kind, t) : null;
      const parts2 = ends ? parts : [{ value: parts.reduce((v, p) => Math.min(v, p.value), Infinity), end: 0 }];
      if (!ends) for (const n of list) want.fill(parts2[0]!.value, n.a, n.b);
      let line = src;
      if (ends) {
        const arc = m.kind[i] === MOVE_ARC;
        const a = m.arc[i]!;
        const [u, v] = arc ? PLANE_AXES[arcs.plane[a]!]! : [0, 1];
        const byCentre = arc && kind !== 'h' && !t.items.some((x) => x.c === 'R' || x.c === 'CR');
        const goes = [0, 1, 2].filter((q) => Math.abs(ends.at[0]![q]! - ends.at[ends.at.length - 1]![q]!) > 1e-9 || (arc && (q === u || q === v)));
        const g = arc ? (kind === 'h' ? '' : `G${codeOf(t, s.motion[k]!)}`) : kind === 'h' ? 'L' : 'G1';
        for (let q = 0; q + 1 < parts2.length; q++) {
          const [a0, b0] = [ends.at[q]!, ends.at[q + 1]!];
          const words = goes.map((x) => `${'XYZ'[x]}${num(b0[x]!)}`);
          if (byCentre) for (const x of centreWords(ends.centre!, a0, u, v, num)) words.push(x);
          else if (arc && kind === 'h') words.unshift(t.items[0]!.c);
          // Heidenhain의 첫 낱말 CR은 반지름이 아니라 이동의 이름이다
          if (arc && !byCentre) for (const x of kind === 'h' ? t.items.slice(1) : t.items) if (x.c === 'R' || x.c === 'CR' || x.c === 'DR') words.push(src.slice(x.at, x.end));
          if (!(Math.abs(parts2[q]!.value - now) <= 1e-6)) words.push(`F${fNum(parts2[q]!.value)}`);
          now = parts2[q]!.value;
          e.before.push([g, ...words].filter(Boolean).join(kind === 'h' ? ' ' : gap));
          counts.added++;
        }
        counts.split++;
        if (byCentre) {
          line = recentre(line, t, ends, u, v, num, gap);
          arcsCut = true;
        }
      }
      const value = parts2[parts2.length - 1]!.value;
      const t2 = line === src ? t : readLine(line, kind);
      if (t2.f) {
        if (Math.abs(value - was) > 1e-6 || ends) {
          line = `${line.slice(0, t2.f.from)}${fNum(value)}${line.slice(t2.f.end)}`;
        }
      } else if (Number.isNaN(now) || Math.abs(now - value) > 1e-6) line = `${line.slice(0, t2.put)}${kind === 'g' ? gap : ' '}F${fNum(value)}${line.slice(t2.put)}`;
      now = value;
      if (line !== src) {
        e.text = line;
        counts.changed++;
      }
      last = l;
    }
    if (!counts.changed && !counts.added) throw new Stop({ text: NO_CHANGE, line: -1 });
    const all: Out[] = [];
    for (let l = 0; l < source.lineCount; l++) {
      if (l % STEP === STEP - 1) yield;
      const e = edits.get(l);
      for (const text of e?.before ?? []) all.push({ from: l, text, slack: 0 });
      all.push({ from: l, text: e?.text ?? null, slack: 0 });
      for (const text of e?.after ?? []) all.push({ from: l, text, slack: 0 });
    }
    const numbered = kind === 'h' && /^\s*\d+(?:\s|$)/.test(textOf(0)) && renumbered(all, textOf);
    for (const x of all) if (x.text !== null && x.text === textOf(x.from)) x.text = null;
    const notes: Why[] = [];
    if (arcsCut) notes.push({ text: N_IJ, line: -1 });
    if (backs) notes.push({ text: N_BACK, line: -1 });
    if (numbered) notes.push({ text: N_NUMBERS, line: -1 });
    const made = yield* pack(bytes, all, { digits, loose: 1.1, notes, counts: { calls: 0, values: 0, holes: 0, arcs: 0, segments: 0, frames: 0 } });
    return { ok: true, made: { ...made, ...counts, want } };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}
const nextFeed = (m: UnfoldDoc['moves'], from: number): number => {
  for (let i = from; i < m.count; i++) if (m.kind[i] !== MOVE_RAPID && m.feed[i]! > 0) return m.feed[i]!;
  return NaN;
};
const codeOf = (t: Line, motion: number): number => t.items.find((x) => x.c === 'G')?.v ?? motion;
const inOrder = (u: number, v: number): [number, number] => (u < v ? [u, v] : [v, u]);
const centreWords = (c: readonly number[], from: readonly number[], u: number, v: number, num: (v: number) => string): string[] =>
  inOrder(u, v).flatMap((x) => (Number((c[x]! - from[x]!).toFixed(6)) || x === u ? [`${'IJK'[x]}${num(c[x]! - from[x]!)}`] : []));
/** 마지막 토막이 될 처음 줄: 원호의 가운데를 새 시작점에서 다시 적고, 끝점을 적지 않은 온 원이면 끝점도 */
function recentre(line: string, t: Line, ends: Ends, u: number, v: number, num: (v: number) => string, gap: string): string {
  const [from, to] = [ends.at[ends.at.length - 2]!, ends.at[ends.at.length - 1]!];
  const add: string[] = [];
  const cuts: { at: number; end: number; text: string }[] = [];
  for (const x of inOrder(u, v)) {
    if (!t.items.some((w) => w.c === 'XYZ'[x])) add.push(`${'XYZ'[x]}${num(to[x]!)}`);
  }
  for (const x of inOrder(u, v)) {
    const w = t.items.find((q) => q.c === 'IJK'[x]);
    const text = num(ends.centre![x]! - from[x]!);
    if (w) cuts.push({ at: w.from, end: w.end, text });
    else add.push(`${'IJK'[x]}${text}`);
  }
  let out = line;
  if (add.length) out = `${out.slice(0, t.put)}${gap}${add.join(gap)}${out.slice(t.put)}`;
  for (const c of cuts.sort((a, b) => b.at - a.at)) out = `${out.slice(0, c.at)}${c.text}${out.slice(c.end)}`;
  return out;
}
interface Ends {
  /** 처음 점, 나눈 점들, 끝점(프로그램의 좌표) */
  at: number[][];
  centre: number[] | null;
}
/** 나눌 점들. 적힌 끝점과 셈한 끝점이 다르면(모서리 다듬기 · 길이 보정 …) 나누지 않는다(null) */
function cutsOf(d: UnfoldDoc, plan: FeedPlan, list: Node[], parts: { end: number }[], i: number, f: NcStepFrame, kind: 'g' | 's' | 'h', t: Line): Ends | null {
  const { moves: m, arcs } = d;
  const size = sizeOf(f.xf);
  // 636차: 기울인 평면은 늘이지 않고 돌리기만 했으면 직선을 나눌 수 있다
  if (size ? Number.isNaN(size[0]) : m.kind[i] === MOVE_ARC || !turnsOnly(f.xf!)) return null;
  const back = (p: readonly number[]): number[] => (kind === 'g' ? toProgram(f, p) : inside(f, p, kind === 'h'));
  const p0 = [0, 1, 2].map((a) => m.points[i * 3 + a]!);
  const p1 = [0, 1, 2].map((a) => m.points[i * 3 + 3 + a]!);
  const end = back(p1);
  for (const x of t.items) {
    const a = 'XYZ'.indexOf(x.c);
    if (a >= 0 && x.c.length === 1 && Math.abs(x.v! - end[a]!) > 1e-4) return null;
  }
  const at: number[][] = [back(p0)];
  const g = m.arc[i]!;
  const [first, all] = [list[0]!.a, list.reduce((n, x) => n + x.len, 0)];
  let gone = 0;
  let q = first;
  for (const p of parts.slice(0, -1)) {
    for (; q < p.end; q++) gone += plan.nodes.length ? lenOf(list, q) : 0;
    const w = gone / all;
    if (m.kind[i] === MOVE_ARC && g >= 0) {
      const [u, v, z] = PLANE_AXES[arcs.plane[g]!]!;
      const [cu, cv] = [arcs.center[g * 3 + u]!, arcs.center[g * 3 + v]!];
      const [du, dv] = [p0[u]! - cu, p0[v]! - cv];
      const turn = arcs.sweep[g]! * w;
      const [r0, r1] = [Math.hypot(du, dv), Math.hypot(p1[u]! - cu, p1[v]! - cv)];
      const k = r0 > 0 ? (r0 + (r1 - r0) * w) / r0 : 1;
      const o = [0, 0, 0];
      o[u] = cu + (du * Math.cos(turn) - dv * Math.sin(turn)) * k;
      o[v] = cv + (du * Math.sin(turn) + dv * Math.cos(turn)) * k;
      o[z] = p0[z]! + (p1[z]! - p0[z]!) * w;
      at.push(back(o));
    } else at.push(back([0, 1, 2].map((a) => p0[a]! + (p1[a]! - p0[a]!) * w)));
  }
  at.push(end);
  return { at, centre: g >= 0 ? back([0, 1, 2].map((a) => arcs.center[g * 3 + a]!)) : null };
}
const turnsOnly = (x: readonly number[]): boolean => [0, 1, 2].every((a) => [0, 1, 2].every((b) => Math.abs(x[a]! * x[b]! + x[a + 3]! * x[b + 3]! + x[a + 6]! * x[b + 6]! - (a === b ? 1 : 0)) < 1e-9));
/** 토막 q의 길이: 한 이동 안의 토막은 길이가 모두 같다 */
const lenOf = (list: Node[], q: number): number => {
  const n = list.find((x) => q >= x.a && q < x.b)!;
  return n.len / (n.b - n.a);
};

// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

const bareText = (t: string): string => t.replace(/[-+]?\d+(?:\.\d+)?/g, '#');
interface FeedSame {
  moves: number;
  /** 나눈 점이 처음 길에서 벗어난 가장 먼 거리 */
  off: number;
  /** 토막마다 새 F(문서 단위/분) */
  feed: Float32Array;
}
export function* sameButFeed(first: UnfoldDoc, now: UnfoldDoc, made: Pick<FeedMade, 'source' | 'digits' | 'want'>, b: Bites, plan: FeedPlan, ask: FeedAsk): Generator<void, FeedSame | (Why & { what: string; more?: string })> {
  const [m, w] = [first.moves, now.moves];
  const bad = (what: string, i: number, text = DIFFERS_PATH): Why & { what: string } => ({ text, what, line: m.count ? m.line[Math.min(m.count - 1, i)]! : -1 });
  const known = new Set(first.warnItems.map((x) => bareText(x.text)));
  for (const x of now.warnItems) if (!known.has(bareText(x.text))) return { text: WARNED, more: x.text, what: '경고', line: made.source[x.line] ?? -1 };
  const tol = (first.units === 'inch' ? 2e-6 : 5e-5) + 0.51 * 10 ** -made.digits;
  const free = new Set<number>();
  for (const n of plan.nodes) if (!n.fixed) for (let q = n.a; q < n.b; q++) free.add(b.move[q]!);
  const feed = new Float32Array(b.count);
  let [j, q, off] = [0, 0, 0];
  const p = (l: Float64Array, i: number, a: number): number => l[i * 3 + a]!;
  for (let i = 0; i < m.count; i++) {
    if (i % STEP === STEP - 1) yield;
    const g = m.arc[i]!;
    const from = j;
    /** 이 이동에서 간 몫 */
    let gone = 0;
    const size = [0, 1, 2].map((a) => p(m.points, i, a + 3) - p(m.points, i, a));
    const l2 = size.reduce((n, v) => n + v * v, 0);
    const c = g >= 0 ? [0, 1, 2].map((a) => first.arcs.center[g * 3 + a]!) : null;
    const [u, v, z] = g >= 0 ? PLANE_AXES[first.arcs.plane[g]!]! : [0, 1, 2];
    let turned = 0;
    for (;;) {
      if (j >= w.count) return bad('이동 수', i);
      if (made.source[w.line[j]!] !== m.line[i]) return bad('차례', i);
      if (w.kind[j] !== m.kind[i] || w.tool[j] !== m.tool[i] || Math.abs(w.spindle[j]! - m.spindle[i]!) > 0.5 || w.wcs[j] !== m.wcs[i] || w.hNum[j] !== m.hNum[i] || w.dNum[j] !== m.dNum[i] || w.modal[j] !== m.modal[i]) return bad('상태', i);
      if (w.flags[j] !== m.flags[i]) return bad('상태', i);
      if (j === from) for (let a = 0; a < 3; a++) if (Math.abs(p(w.points, j, a) - p(m.points, i, a)) > tol) return bad('출발점', i);
      const e = [0, 1, 2].map((a) => p(w.points, j, a + 3));
      const ended = e.every((x, a) => Math.abs(x - p(m.points, i, a + 3)) <= tol);
      let part = 1;
      const h = w.arc[j]!;
      if ((g >= 0) !== (h >= 0)) return bad('원호', i);
      if (g >= 0) {
        for (let a = 0; a < 3; a++) if (a !== z && Math.abs(now.arcs.center[h * 3 + a]! - c![a]!) > tol * 6) return bad('원호', i);
        if (now.arcs.plane[h] !== first.arcs.plane[g] || Math.sign(now.arcs.sweep[h]!) !== Math.sign(first.arcs.sweep[g]!)) return bad('원호', i);
        turned += now.arcs.sweep[h]!;
        part = turned / first.arcs.sweep[g]!;
        const r = [Math.hypot(p(m.points, i, u) - c![u]!, p(m.points, i, v) - c![v]!), Math.hypot(p(m.points, i, u + 3) - c![u]!, p(m.points, i, v + 3) - c![v]!)];
        const miss = Math.max(Math.abs(Math.hypot(e[u]! - c![u]!, e[v]! - c![v]!) - (r[0]! + (r[1]! - r[0]!) * part)), Math.abs(e[z]! - (p(m.points, i, z) + size[z]! * part)));
        if (!ended) off = Math.max(off, miss);
        if (miss > tol * 6) return bad('원호', i);
      } else if (!ended) {
        part = l2 > 0 ? e.reduce((n, x, a) => n + (x - p(m.points, i, a)) * size[a]!, 0) / l2 : 1;
        const miss = gap3((a) => e[a]! - (p(m.points, i, a) + size[a]! * part));
        off = Math.max(off, miss);
        if (miss > tol * 1.8) return bad('길', i);
      }
      // ── F ──
      const [was, is] = [m.feed[i]!, w.feed[j]!];
      if (m.kind[i] === MOVE_RAPID) {
        // 급속에 남은 F는 쓰지 않는 값이다
      } else if (!free.has(i)) {
        if (Math.abs(was - is) > 1e-4 * Math.max(1, was)) return bad('손대지 않는 줄의 F', i, DIFFERS_FEED);
      } else {
        const t = ask.limits.get(m.tool[i]!)!;
        const top = ask.over && !ask.guessed ? Math.max(was, t.max ?? 0, t.air ?? 0) : was;
        const low = Math.min(was, t.min ?? was, t.max ?? was);
        if (is > top * 1.0001 + 1e-3 || is < low * 0.999 - 1e-3) return bad('한도', i, DIFFERS_FEED);
      }
      // 이 토막들에서 정한 것보다 크지 않은가. 나눈 점의 반올림만큼은 봐준다
      const slip = l2 > 0 || g >= 0 ? tol / Math.max(1e-9, g >= 0 ? Math.abs(first.arcs.sweep[g]!) * Math.hypot(p(m.points, i, u) - c![u]!, p(m.points, i, v) - c![v]!) : Math.sqrt(l2)) : 0;
      while (q < b.count && b.move[q] === i && (ended || (b.from[q]! + b.to[q]!) / 2 <= part)) {
        if (free.has(i) && (Math.abs(is - made.want[q]!) > 1e-4 * is + 1e-3 || made.want[q]! > plan.most[q]! * 1.0001 + 1e-3)) return bad('정한 F', i, DIFFERS_FEED);
        feed[q] = is;
        q++;
      }
      // 토막의 끝에서만 나눈다
      if (!ended && (part <= gone || !q || b.move[q - 1] !== i || Math.abs(b.to[q - 1]! - part) > 2 * (j - from + 1) * slip + 1e-5)) return bad('길', i);
      gone = part;
      j++;
      if (ended) {
        if (g >= 0 && Math.abs(turned - first.arcs.sweep[g]!) > 1e-3 + (tol * 4 * (j - from + 1)) / Math.max(1e-9, Math.hypot(p(m.points, i, u) - c![u]!, p(m.points, i, v) - c![v]!))) return bad('원호', i);
        break;
      }
    }
    if (j - from > 1 && !free.has(i)) return bad('이동 수', i);
  }
  if (j < w.count) return bad('이동 수', m.count);
  const none = { subs: false, macros: false, cycles: false, arcs: 0, frames: false };
  const [ca, cb] = [codesOf(first, none), codesOf(now, none)];
  for (;;) {
    const [x, y] = [ca.next(), cb.next()];
    if (x.done && y.done) break;
    if (x.done || y.done || x.value[1] !== y.value[1] || made.source[y.value[0]] !== x.value[0]) return { text: DIFFERS_PATH, what: '코드', line: x.done ? (made.source[y.value![0]] ?? -1) : x.value[0] };
  }
  return { moves: m.count, off, feed };
}
