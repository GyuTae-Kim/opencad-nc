/**
 * 636차: 첫 제품을 재고 고칠 보정(순수 셈 — 화면은 src/app/gauge-ui.ts, 재어 볼 치수를 찾는 것은 src/gauge-mill.ts · src/gauge-turn.ts).
 *
 * 치수 하나는 두 면의 사이다. 면마다 그것을 마지막으로 깎은 공구의 보정이 1 늘면 치수가 얼마나 변하는지(k)를 안다:
 *
 * | 면 | 보정 | 1 늘리면 |
 * |---|---|---|
 * | 반경 보정을 켜고 깎은 벽 | D(반지름) | 공구가 벽에서 1 물러난다: 포켓은 2 좁아지고 섬은 2 넓어진다 |
 * | 바닥 | H(길이) | 바닥이 1 올라간다: 깊이가 1 얕아진다 |
 * | 선반의 외경과 내경 | X(지름) | 둘 다 지름이 1 커진다 |
 * | 선반의 앞면과 턱 | Z | 면이 1 앞(+Z)으로 간다 |
 * | 깎은 면 모두 | 원점(G54) | 1 옮겨 간다. 깎지 않은 면(소재의 옆 · 윗면)에서 잰 치수만 변한다 |
 *
 * **셈**(solveGauge): 보정이 하나만 든 치수부터 정한다. 정한 것을 넣고 나면 하나만 남는 치수가 생기고, 그렇게 이어 간다.
 *
 * | 한 보정에 걸린 치수들이 | 답 |
 * |---|---|
 * | 같은 쪽을 말하고 모두 공차에 드는 값이 있음 | 공차에 견주어 가장 치우친 치수가 가장 덜 치우치는 값(하나뿐이면 공차의 가운데로 오는 값) |
 * | 하나는 늘리고 하나는 줄이라 함 | 값을 지어내지 않는다. 지금 모두 공차 안이면 그대로 두라 하고, 아니면 서로 어긋난다고 말한다 |
 * | 같은 쪽인데 한 값으로 모두 들지 못함 | 값을 주지 않는다 |
 *
 * 보정이 둘 이상 남은 치수들은 치수의 수가 넉넉할 때만 함께 푼다. 모자라면 어느 쪽인지 정할 수 없다고 말하고, 저마다 하나만 고칠 때의 값을 보인다.
 * 원점은 깎지 않은 면에서 잰 치수가 둘 이상 함께 밀렸을 때만 낸다.
 *
 * 일의 양: 치수의 수의 제곱(사람이 넣은 것이라 많아야 몇십 개).
 */

/** 보정 하나. len = 공구 길이, rad = 반경 보정(반지름), x = 선반의 X(지름), z = 선반의 Z, org = 작업 원점 */
export interface GaugeReg {
  id: string;
  kind: 'len' | 'rad' | 'x' | 'z' | 'org';
  /** 기계의 칸 이름(H1 · D1 · T1 DL · T0101 X · G54 Z) */
  name: string;
  tool: number;
}
export interface GaugeTerm {
  reg: string;
  k: number;
}
/** 재어 볼 수 있는 치수의 꼴 */
export type SpotKind = 'bore' | 'boss' | 'drill' | 'slot' | 'land' | 'step' | 'edge' | 'pitch' | 'depth' | 'height' | 'od' | 'id' | 'length';
/** 보정으로 바꿀 수 없는 까닭. off = 보정을 끈 채 깎음, slot = 어느 칸이 켜졌는지 글에서 알 수 없음(한 면이라도 그러면 치수의 값을 말하지 않는다) */
export type LockWhy = 'centre' | 'nolen' | 'drill' | 'same' | 'pitch' | 'raw' | 'g44' | 'bar' | 'off' | 'slot';
export interface GaugeFace {
  /** 깎지 않은 소재의 면이면 -1 */
  tool: number;
  line: number;
  terms: GaugeTerm[];
  /** 이 면을 움직이는 공구의 보정이 없는 까닭 */
  why: LockWhy | null;
  /** 반경 보정을 켠 길에서 윤곽의 반대쪽 벽(홈을 한 번에 판 것이 아니면 잴 면이 아니다) */
  far?: true;
}
export interface GaugeSpot {
  id: string;
  kind: SpotKind;
  /** 프로그램대로의 치수(문서의 단위) */
  value: number;
  faces: GaugeFace[];
  /** 치수가 변하는 몫(상쇄된 것은 뺀다). 원점은 따로 */
  terms: GaugeTerm[];
  org: GaugeTerm | null;
  why: LockWhy | null;
  /** 어디인지(문서의 좌표) */
  at: [number, number, number];
}
/** 두 면의 몫을 더한다. 상쇄된 것은 사라진다 */
function joinTerms(list: readonly GaugeTerm[]): GaugeTerm[] {
  const by = new Map<string, number>();
  for (const { reg, k } of list) by.set(reg, (by.get(reg) ?? 0) + k);
  return [...by].flatMap(([reg, k]) => (Math.abs(k) > 1e-9 ? [{ reg, k }] : []));
}

/** 두 면의 몫. 한 면의 칸을 모르면 다른 면의 것도 답이 아니다 */
export function faceTerms(faces: readonly GaugeFace[], signs: readonly number[]): GaugeTerm[] {
  return faces.some((f) => f.why === 'slot') ? [] : joinTerms(faces.flatMap((f, k) => f.terms.map((t) => ({ reg: t.reg, k: t.k * signs[k]! }))));
}
/** 몫이 없는 까닭 */
export function faceWhy(faces: readonly GaugeFace[]): LockWhy {
  if (faces.some((f) => f.why === 'slot')) return 'slot';
  return faces.some((f) => f.terms.length) ? 'same' : (faces.find((f) => f.why && f.why !== 'raw')?.why ?? 'raw');
}

/** 잰 치수 하나(문서의 단위). up · low = 도면 치수에 더하는 공차 */
export interface GaugeDim {
  nominal: number;
  up: number;
  low: number;
  got: number;
  terms: readonly GaugeTerm[];
  org: GaugeTerm | null;
}
type RegState =
  /** 값을 냈다 · 이미 가운데라 그대로 · 서로 다른 쪽을 말하지만 모두 공차 안이라 그대로 */
  | 'set'
  | 'fine'
  | 'keep'
  /** 하나는 늘리고 하나는 줄이라 함 · 같은 쪽인데 한 값으로 들지 못함 · 치수가 모자라 정할 수 없음 · 기댈 보정이 정해지지 않음 */
  | 'split'
  | 'apart'
  | 'under'
  | 'stuck';
export interface GaugeAnswer {
  reg: string;
  state: RegState;
  /** 더할 값(반지름 · 길이는 그대로, 선반의 X는 지름). 내지 않았으면 null */
  value: number | null;
  /** 모두 공차에 드는 범위(없으면 null) */
  range: [number, number] | null;
  /** 이 보정을 정한 치수들 */
  dims: number[];
  /** under: 이것 하나만 고치면 될 때의 값 */
  alone: number | null;
}
export interface GaugeResult {
  regs: GaugeAnswer[];
  /** 치수마다 넣은 뒤의 예상(정하지 못한 보정이 들었으면 null) */
  after: (number | null)[];
  /** 깎지 않은 면에서 잰 치수들이 함께 밀렸다: 공구마다 고치는 대신 원점 하나로 */
  together: { reg: string; value: number; dims: number[] }[];
}

interface Want {
  i: number;
  /** 가운데로 오는 값과 공차에 드는 범위의 반 */
  mid: number;
  half: number;
  lo: number;
  hi: number;
}
const wants = (list: readonly { i: number; miss: number; half: number; k: number }[]): Want[] =>
  list.map(({ i, miss, half, k }) => {
    const [mid, h] = [miss / k, Math.max(half / Math.abs(k), 1e-9)];
    return { i, mid, half: h, lo: mid - h, hi: mid + h };
  });
/** 이만큼(공차의 반에 견줌) 안으로 치우친 것은 어느 쪽도 말하지 않는 것으로 본다 */
const QUIET = 0.05;

/** 한 보정에 걸린 치수들에서 값 하나 */
function decide(list: readonly Want[]): Pick<GaugeAnswer, 'state' | 'value' | 'range'> {
  const [lo, hi] = [list.reduce((v, w) => Math.max(v, w.lo), -Infinity), list.reduce((v, w) => Math.min(v, w.hi), Infinity)];
  const range: [number, number] | null = lo <= hi + 1e-9 ? [lo, Math.max(lo, hi)] : null;
  const says = (s: number): boolean => list.some((w) => s * w.mid > QUIET * w.half);
  if (says(1) && says(-1)) return lo <= 1e-9 && hi >= -1e-9 ? { state: 'keep', value: 0, range } : { state: 'split', value: null, range };
  if (!range) return { state: 'apart', value: null, range };
  if (!says(1) && !says(-1)) return { state: 'fine', value: 0, range };
  // 공차에 견주어 가장 치우친 두 치수가 똑같이 치우치는 값
  let [value, worst] = [list[0]!.mid, -1];
  for (const a of list)
    for (const b of list) {
      const t = (b.mid - a.mid) / (a.half + b.half);
      if (t > worst) [value, worst] = [a.mid + t * a.half, t];
    }
  return { state: 'set', value, range };
}

/** round = 기계에 넣는 자리로 맞춘 값 */
export function solveGauge(dims: readonly GaugeDim[], round: (reg: string, v: number) => number = (_, v) => v): GaugeResult {
  const known = new Map<string, number | null>();
  const answers = new Map<string, GaugeAnswer>();
  const put = (reg: string, a: Omit<GaugeAnswer, 'reg' | 'alone'>, alone: number | null = null): void => {
    const value = a.value === null ? null : round(reg, a.value);
    answers.set(reg, { reg, ...a, value, alone });
    known.set(reg, value);
  };
  const mid = (d: GaugeDim): number => d.nominal + (d.up + d.low) / 2;
  const half = (d: GaugeDim): number => (d.up - d.low) / 2;
  /** 정한 보정을 넣은 뒤에 남은 어긋남과, 아직 정하지 않은 보정 */
  const left = (d: GaugeDim): { miss: number; open: GaugeTerm[]; dead: boolean } => {
    let [miss, dead] = [mid(d) - d.got, false];
    const open: GaugeTerm[] = [];
    for (const t of d.terms) {
      const v = known.get(t.reg);
      if (v === undefined) open.push(t);
      else if (v === null) dead = true;
      else miss -= t.k * v;
    }
    return { miss, open, dead };
  };
  const ids = [...new Set(dims.flatMap((d) => d.terms.map((t) => t.reg)))];
  /** 보정이 하나만 남은 치수들로 정하기를 더 정할 것이 없을 때까지 */
  const settle = (): void => {
    for (let go = true; go; ) {
      go = false;
      for (const reg of ids) {
        if (known.has(reg)) continue;
        const list = dims.flatMap((d, i) => {
          const { miss, open, dead } = left(d);
          return !dead && open.length === 1 && open[0]!.reg === reg ? [{ i, miss, half: half(d), k: open[0]!.k }] : [];
        });
        if (!list.length) continue;
        put(reg, { ...decide(wants(list)), dims: list.map((x) => x.i) });
        go = true;
      }
    }
  };
  settle();
  // ── 보정이 둘 이상 남은 치수들: 이어진 것끼리 함께 ──
  for (const reg of ids) {
    if (known.has(reg)) continue;
    const [regs, rows] = [new Set([reg]), new Set<number>()];
    for (let grew = true; grew; ) {
      grew = false;
      dims.forEach((d, i) => {
        const { open } = left(d);
        if (rows.has(i) || !open.some((t) => regs.has(t.reg))) return;
        rows.add(i);
        for (const t of open) regs.add(t.reg);
        grew = true;
      });
    }
    const list = [...rows].map((i) => ({ i, ...left(dims[i]!), half: Math.max(half(dims[i]!), 1e-9) }));
    const all = [...regs];
    if (list.some((x) => x.dead)) {
      for (const r of all) put(r, { state: 'stuck', value: null, range: null, dims: [...rows] });
      continue;
    }
    const v = together(list, all);
    if (v) {
      const fits = list.every((x) => Math.abs(x.miss - x.open.reduce((n, t) => n + t.k * v[all.indexOf(t.reg)]!, 0)) <= x.half + 1e-9);
      all.forEach((r, k) => put(r, { state: fits ? 'set' : 'apart', value: fits ? v[k]! : null, range: null, dims: [...rows] }));
      continue;
    }
    for (const r of all) {
      const own = list.flatMap((x) => x.open.flatMap((t) => (t.reg === r ? [{ i: x.i, miss: x.miss, half: x.half, k: t.k }] : [])));
      const one = own.length === list.length ? decide(wants(own)) : null;
      put(r, { state: 'under', value: null, range: null, dims: [...rows] }, one?.value === undefined || one.value === null ? null : round(r, one.value));
    }
  }
  const after = dims.map((d) => {
    let v = d.got;
    for (const t of d.terms) {
      const x = known.get(t.reg);
      if (x === null || x === undefined) return null;
      v += t.k * x;
    }
    return v;
  });
  // ── 깎지 않은 면에서 잰 치수들이 함께 밀렸나 ──
  const shared: GaugeResult['together'] = [];
  for (const reg of new Set(dims.flatMap((d) => (d.org ? [d.org.reg] : [])))) {
    const list = dims.flatMap((d, i) => (d.org?.reg === reg ? [{ i, miss: mid(d) - d.got, half: half(d), k: d.org.k }] : []));
    // 저마다 다른 공구가(또는 마주 본 벽이) 깎은 치수가 둘은 있어야 원점의 일이다
    const kinds = new Set(list.map((x) => dims[x.i]!.terms.map((t) => `${t.reg} ${Math.sign(t.k * x.k)}`).join() || String(x.i)));
    if (list.length < 2 || kinds.size < 2) continue;
    const one = decide(wants(list));
    if (one.state === 'set') shared.push({ reg, value: round(reg, one.value!), dims: list.map((x) => x.i) });
  }
  return { regs: ids.map((r) => answers.get(r)!), after, together: shared };
}

/** 보정 여럿을 함께: 치수가 모자라면 null. 공차가 좁은 치수에 무게를 둔 가장 작은 제곱 */
function together(list: readonly { miss: number; half: number; open: readonly GaugeTerm[] }[], regs: readonly string[]): number[] | null {
  const n = regs.length;
  if (list.length < n) return null;
  const a = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  for (const { miss, half, open } of list) {
    const w = 1 / (half * half);
    for (const p of open) {
      const row = a[regs.indexOf(p.reg)]!;
      for (const q of open) row[regs.indexOf(q.reg)]! += w * p.k * q.k;
      row[n]! += w * p.k * miss;
    }
  }
  const scale = a.reduce((v, r, k) => Math.max(v, Math.abs(r[k]!)), 0);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[best]![c]!)) best = r;
    [a[c], a[best]] = [a[best]!, a[c]!];
    if (!(Math.abs(a[c]![c]!) > 1e-9 * scale)) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r]![c]! / a[c]![c]!;
      for (let k = c; k <= n; k++) a[r]![k]! -= f * a[c]![k]!;
    }
  }
  return a.map((r, k) => r[n]! / r[k]!);
}

// ───────────────────────── 고르기 ─────────────────────────

/** 도면의 치수에 가까운 것부터. 같은 거리면 앞의 것(구멍 · 폭 · 깊이의 차례) */
export function nearest(spots: Iterable<GaugeSpot>, nominal: number, within: number, limit: number): GaugeSpot[] {
  const out: [number, GaugeSpot][] = [];
  for (const s of spots) {
    const far = Math.abs(s.value - nominal);
    if (far <= within + 1e-9) out.push([Math.round(far * 1e4), s]);
  }
  const rank: SpotKind[] = ['bore', 'boss', 'od', 'id', 'slot', 'land', 'depth', 'length', 'edge', 'height', 'step', 'drill', 'pitch'];
  /** 보정으로 바꿀 수 있는 것, 그 가운데 한 공구만으로 된 것(두 면을 모두 깎은 것 · 소재 면에서 잰 것의 차례), 두 공구가 나눠 깎은 것은 그 뒤(637차): 하나를 재면 어느 보정인지 바로 정해진다 */
  const raw = (s: GaugeSpot): number => {
    const cut = s.faces.filter((f) => f.tool >= 0);
    return (s.terms.length ? 0 : 9) + (s.faces.some((f) => f.far) ? 5 : 0) + (new Set(s.terms.map((t) => t.reg)).size > 1 || cut.some((f) => f.tool !== cut[0]!.tool) ? 2 : s.faces.length - cut.length);
  };
  return out.sort((a, b) => a[0] - b[0] || raw(a[1]) - raw(b[1]) || rank.indexOf(a[1].kind) - rank.indexOf(b[1].kind)).slice(0, limit).map((x) => x[1]);
}

/** 붙여 넣은 표의 한 줄: 이름, 도면 치수, 위 공차, 아래 공차, 잰 값(뒤의 셋은 비울 수 있다) */
export interface GaugeEntry {
  name: string;
  nominal: number;
  up: number | null;
  low: number | null;
  got: number | null;
}
const cellNumber = (t: string): number | null | undefined => {
  const s = t.trim().replace(/^[ØøΦφ⌀]/, '').replace('−', '-');
  if (!s) return null;
  const v = Number(/^[-+]?\d+,\d+$/.test(s) ? s.replace(',', '.') : s);
  return Number.isFinite(v) && s !== '' ? v : undefined;
};
/** 표 계산 프로그램에서 붙여 넣은 글(탭 · 세미콜론 · 쉼표). bad = 읽지 못한 줄(0부터). 머리줄은 말없이 뺀다 */
export function readEntries(text: string): { rows: GaugeEntry[]; bad: number[] } {
  const rows: GaugeEntry[] = [];
  const bad: number[] = [];
  const lines = text.split(/\r\n|\r|\n/);
  let seen = false;
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const cut = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const cells = line.split(cut).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
    // 이름이 없는 표도 받는다: 첫 칸이 수이고 칸이 넷까지면 도면 치수부터다
    const first = cellNumber(cells[0] ?? '');
    const list = typeof first === 'number' && cells.length <= 4 ? ['', ...cells] : cells;
    const [nominal, up, low, got] = [1, 2, 3, 4].map((k) => cellNumber(list[k] ?? ''));
    if (typeof nominal !== 'number' || up === undefined || low === undefined || got === undefined) {
      if (seen || cells.some((c) => /\d/.test(c))) bad.push(i);
      seen = true;
      return;
    }
    seen = true;
    // 아래 공차를 부호 없이 적은 표: 위 공차만 있으면 ±로 본다
    rows.push({ name: list[0]!.slice(0, 60), nominal, up, low: low ?? (up === null ? null : -Math.abs(up)), got });
  });
  return { rows, bad };
}
