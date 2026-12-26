/**
 * 618차: 기계의 움직이는 범위 — 프로그램이 축마다 기계 좌표의 어디까지 가는지, 넣은 범위를 어느 줄에서 얼마나 넘는지, 원점과 공구 길이를 어디에 두면 다 들어가는지.
 *
 * 기계 좌표 = 프로그램 좌표 + 작업 원점(G54 …) + 공구 길이 보정(H). 어느 원점과 어느 길이가 들었는지는 축마다 다르다: 새 좌표계나 G43은 그 축을 절대값으로 적을 때까지 듣지 않고,
 * 증분은 앞의 것을 이어받으며, G53 · G28에는 둘 다 들지 않는다. 고정 사이클의 처음 높이, G92, G10 L20까지 하나하나 따라 적으면 해석기를 하나 더 짓는 셈이라, 해석기에게 두 번 묻는다:
 *
 * 1. **표를 붙여 한 번**(coded): 원점과 길이마다 서로 겹치지 않는 아주 큰 수를 넣고 읽는다. 자리에 든 큰 수가 어느 것인지 보면, 그 자리가 무엇에서 잰 것인지 안다.
 * 2. **넣은 값으로 한 번**: 자리가 곧 기계 좌표다. 1의 표로 모르는 값이 든 자리를 가린다.
 *
 * 앱은 기계의 수를 정해 두지 않는다. 넣지 않은 값이 든 자리는 「모름」이고, 그 자리의 프로그램 쪽 값(uses)은 남겨 값을 어디에 두면 되는지 셈한다.
 * 보지 않는 것: 기울인 평면과 공구 끝점 제어 동안(회전축의 중심을 몰라 직선 축의 자리를 모른다), 공구를 바꾸는 팔의 자리.
 *
 * 619차: 반경 보정(G41 · G42)을 켠 이동은 적힌 길이 아니라 옮긴 길(comp.ts)로 본다. 둘째 읽기의 자리가 기계 좌표이므로 옮긴 길도 기계 좌표로 나온다.
 * 반지름(선반은 노즈가 향한 쪽까지)을 모르면 적힌 자리로 보고, 그 자리가 정한 답에는 더 갈 수 있다는 표시(loose)를 남긴다.
 * 620차: 프로그램이 값을 적지 않은 보정 번호는 해석기가 묻는다(radius). 넣었으면 공구 주석의 지름보다 먼저 쓴다: 공구 중심의 길로 낸 프로그램이면 기계의 값은 0이나 마모 값뿐이다.
 *
 * 일의 양: 해석 두 번 + 이동마다 축 셋(보정을 켠 프로그램이면 옮긴 길의 조각 수를 더함).
 */
import { arcExtend, emptyBox, extendBox } from './bounds';
import { ncCompPath } from './comp';
import { MOVE_ARC, type NcProgram } from './model';

type Num = number | null;
/** 축마다 X · Y · Z. 값은 mm이고 선반의 X는 지름이다. 모르면 null */
export interface ReachSetup {
  min: Num[];
  max: Num[];
  /** 「G54」 · 「G54.1 P3」 · 「PRESET 2」(Heidenhain) → 원점의 기계 좌표 */
  origins: Record<string, Num[]>;
  /** 「H1」(보정 번호)이나 「T1」(공구) → 공구 길이. 밀링은 공구 축 하나라 Z 칸에, 선반은 X와 Z */
  lengths: Record<string, Num[]>;
  /** G28 기준점의 기계 좌표 */
  home: Num[];
  /** 620차: 「D1」(보정 번호) · 「T1」(공구 — LinuxCNC · Heidenhain) · 「T1 D1」(Sinumerik) → 기계에 넣은 반경 보정 값(반지름). 길이처럼 Z 칸에 */
  radii?: Record<string, Num[]>;
  /** 621차: 적힌 길이 이미 옮겨 둔 공구 중심의 길이다: 기계의 값을 모르는 구간을 주석의 지름만큼 옮기지 않는다 */
  center?: boolean;
}

/** 원점 하나와 길이 하나를 함께 쓴 자리들의 프로그램 쪽 값(기계 좌표에서 원점과 길이를 뺀 것)의 범위 */
interface ReachUse {
  axis: number;
  /** null = 기계 좌표로 적은 자리(G53 · G28) */
  origin: string | null;
  length: string | null;
  /** G44: 길이를 뺀다 */
  minus: boolean;
  low: number;
  high: number;
  lowLine: number;
  highLine: number;
}
interface ReachSpot {
  line: number;
  /** 기계 좌표 */
  at: number;
  /** 619차: 반경 보정을 켰는데 얼마나 옮기는지 몰라 적힌 자리로 본 것: 보정 값만큼 더 갈 수 있다 */
  loose?: true;
}
/** 범위를 넘는 줄: 축, 쪽(0 최소 · 1 최대), 가장 많이 넘은 값과 넘은 횟수 */
interface ReachOver extends ReachSpot {
  axis: number;
  side: 0 | 1;
  by: number;
  count: number;
}
export interface ReachResult {
  lathe: boolean;
  /** 자리를 정하는 데 쓰인 원점과 공구 길이의 이름(처음 쓴 차례). 프로그램이 스스로 값을 적은 것은 들지 않는다 */
  origins: string[];
  lengths: string[];
  uses: ReachUse[];
  /** 처음 넘는 차례 */
  overs: ReachOver[];
  /** 축마다 [최소 쪽, 최대 쪽]의 가장 가까운 자리와 여유(기계 좌표로 적은 자리는 빼고). 넘었으면 음수 */
  near: ((ReachSpot & { room: number }) | null)[][];
  /** 축마다 가장 먼 두 자리(기계 좌표. 원호의 가운데와 기계 좌표로 적은 자리도). 본 자리가 없으면 null */
  ends: ([ReachSpot, ReachSpot] | null)[];
  /** 축마다 본 자리의 수, 넣지 않은 값이 들었거나 모르는 자리에서 증분으로 간 자리의 수(전원을 켠 자리나 기준점에 머무는 것은 세지 않는다) */
  seen: number[];
  unknown: number[];
  /** 축마다, 자리를 넣지 않은 G28 기준점으로 간다 */
  homeless: boolean[];
  /** 기울인 평면 · 공구 끝점 제어라 보지 않은 자리의 수와 첫 줄 */
  blind: number;
  blindLine: number;
  /** 두 번 읽은 것이 서로 맞지 않는다(매크로가 자리를 읽어 갈림): 아무것도 말하지 않는다 */
  odd: boolean;
  /** 원점이나 길이가 섞인 자리가 있는 축: 어디에 두면 되는지 셈하지 않는다 */
  mixed: boolean[];
  /** 619차: 옮긴 길로 본 보정의 반지름(문서의 단위)과 그것을 얻은 데(처음 쓴 차례로 하나씩) */
  comp: { radius: number; source: string }[];
  /** 620차: 프로그램이 값을 적지 않아 기계의 값을 물은 반경 보정의 이름(처음 쓴 차례) */
  radii: string[];
  /** 619차: 얼마나 옮기는지 몰라 적힌 자리로 본 보정 이동의 수와 첫 줄 */
  loose: number;
  looseLine: number;
}

/** 표의 단위. 좌표가 이 절반(50 m)보다 크면 표를 읽지 못한다. 클수록 자리의 끝자리를 잃으므로 이보다 키우지 않는다 */
const UNIT = 100_003;
/** 원점의 자리(길이의 표는 이 배수) */
const ROOM = 2048;
/**
 * 몇째 이름의 표. 넷으로 나누면 1이 남는다: G92를 켠 채 좌표계를 바꾸면 자리에 원점 둘의 차이가 들고, 그 차이는 넷의 배수라 다른 이름으로 읽히지 않는다
 */
const tag = (n: number): number => 4 * n + 1;
/** 모르는 자리(전원을 켠 자리 · 넣지 않은 기준점). 다른 표를 모두 더한 것보다 크다 */
const LOST = UNIT * 2 ** 26;
const UNKNOWN = Number.MAX_SAFE_INTEGER;
const BLIND = UNKNOWN - 1;
/** 원점이나 길이가 둘 넘게 섞인 자리: 모두 알면 자리는 맞지만 어느 하나로 거꾸로 셈할 수 없다 */
const MIXED = UNKNOWN - 2;

interface Points {
  points: Float64Array;
  kind: Uint8Array;
  arc: Int32Array;
  arcCenter: Float64Array;
  arcPlane: Uint8Array;
  arcSweep: Float64Array;
}
/** 원호가 지나는 상자(emitter.ts) */
type ArcBox = (s: ArrayLike<number>, e: ArrayLike<number>, c: ArrayLike<number>, plane: number, sweep: number) => ArrayLike<number>;

/**
 * 자리 하나의 한 축. was = 앞 자리의 표, lo · hi = 원호가 지나는 데까지, k = 화면의 단위로 바꾸는 배수, i = 이동의 번호(움직이지 않았으면 -1), loose = 보정으로 더 갈 수 있음
 */
type Take = (axis: number, code: number, was: number, line: number, end: number, lo: number, hi: number, k: number, moved: boolean, i: number, loose?: boolean) => void;

/** 해석기가 묻고 적는 쪽 */
export class ReachPass {
  /** 이 뒤의 값은 문서의 단위이고 선반의 X는 반지름이다 */
  private k = 1;
  lathe = false;
  /** 자리가 있던 블록의 수, 그 줄의 차례, 지금 블록과 거기서 첫 자리의 번호 */
  private blocks = 0;
  private hash = 0;
  private block = -1;
  private first = 0;
  /** 이 블록에서 아직 적지 않은 자리들: 이동의 번호(없으면 -1), 줄, 자리, 처음과 다른 축(비트), 볼 수 없는 자리인가 */
  private held: { i: number; line: number; at: number[]; moved: number; blind: boolean }[] = [];
  /** 볼 수 없는 자리에서 온 뒤로 아직 옮기지 않은 축 */
  private stale = 0;

  constructor(
    private readonly setup: ReachSetup,
    private readonly names: { origins: string[]; lengths: string[]; radii: string[] },
    /** 축마다 [몇째 자리부터, 표]가 바뀔 때마다. 둘째 번이면 읽는다 */
    private readonly refs: [number, number][][],
    /** 자리가 있던 블록마다 자리의 수 */
    private readonly counts: number[],
    private readonly coded: boolean,
    private readonly take?: Take,
  ) {}

  start(inch: boolean, lathe: boolean): void {
    this.k = inch ? 1 / 25.4 : 1;
    this.lathe = lathe;
  }

  private own(list: string[], name: string): number {
    const k = list.indexOf(name);
    return k < 0 ? list.push(name) : k + 1;
  }
  private value(v: Num | undefined, a: number): number {
    return (v ?? 0) * this.k * (this.lathe && !a ? 0.5 : 1);
  }
  /** 원점의 a축. 표는 음수다: 위에 있던 자리(기계 좌표 0)는 표를 붙여도 작업물보다 위라, 높이를 견주는 사이클이 같은 길로 간다 */
  origin(name: string, a: number): number {
    const id = this.own(this.names.origins, name);
    return this.coded ? -tag(id) * UNIT : this.value(this.setup.origins[name]?.[a], a);
  }
  length(name: string, a: number): number {
    const id = this.own(this.names.lengths, name);
    return this.coded ? -tag(id) * ROOM * UNIT : this.value(this.setup.lengths[name]?.[a], a);
  }
  /** 620차: 기계에 넣은 반경 보정 값(넣지 않았으면 undefined) */
  radius(name: string): number | undefined {
    this.own(this.names.radii, name);
    const v = this.setup.radii?.[name]?.[2];
    return known(v) ? v * this.k : undefined;
  }
  get lost(): number {
    return this.coded ? LOST : 0;
  }
  home(a: number): number {
    const v = this.setup.home[a] ?? null;
    this.homeless[a] ||= v === null;
    return v === null ? this.lost : this.value(v, a);
  }

  /** 자리 하나(이동 i의 끝. 움직이지 않았으면 -1). 모서리를 둥글리면 끝점이 바뀌므로 다음 블록의 자리가 올 때 적는다 */
  at(mb: Points, box: ArcBox, block: number, i: number, line: number, from: ArrayLike<number>, to: readonly number[], blind: boolean): void {
    if (block !== this.block) this.flush(mb, box);
    this.block = block;
    this.held.push({ i, line, at: [...to], moved: (to[0] !== from[0] ? 1 : 0) | (to[1] !== from[1] ? 2 : 0) | (to[2] !== from[2] ? 4 : 0), blind });
  }

  /** 블록 하나의 자리들을 적는다 */
  flush(mb: Points, box: ArcBox): void {
    const { held, first } = this;
    const all = held.length;
    if (!all) return;
    this.held = [];
    this.hash = (Math.imul(this.hash, 31) + held[0]!.line) | 0;
    const many = this.coded ? all : (this.counts[this.blocks] ?? 1);
    if (this.coded) this.counts.push(all);
    this.blocks++;
    this.first += many;
    let last = 0;
    held.forEach((h, q) => {
      const o = h.i * 3;
      const end = h.i < 0 ? h.at : [mb.points[o + 3]!, mb.points[o + 4]!, mb.points[o + 5]!];
      if (this.coded) {
        this.stale = h.blind ? 7 : this.stale & ~h.moved;
        for (let a = 0; a < 3; a++) {
          const code = h.blind ? BLIND : this.stale & (1 << a) ? UNKNOWN : this.read(end[a]!);
          const l = this.refs[a]!;
          if (l[l.length - 1]?.[1] !== code) l.push([first + q, code]);
        }
        return;
      }
      // 쪼아 뚫는 횟수는 끝자리의 반올림에 따라 하나 다를 수 있다: 블록의 앞쪽은 앞에서, 뒤쪽은 뒤에서 센다
      last = Math.max(last, q < all / 2 ? Math.min(q, many - 1) : many - all + q);
      const n = first + last;
      const arc = h.i >= 0 && mb.kind[h.i] === MOVE_ARC ? mb.arc[h.i]! : -1;
      const b = arc < 0 ? null : box(mb.points.subarray(o, o + 3), end, mb.arcCenter.subarray(arc * 3, arc * 3 + 3), mb.arcPlane[arc]!, mb.arcSweep[arc]!);
      for (let a = 0; a < 3; a++) {
        const l = this.refs[a]!;
        const was = l[this.pos[a]!]?.[1] ?? UNKNOWN;
        while (this.pos[a]! + 1 < l.length && l[this.pos[a]! + 1]![0] <= n) this.pos[a]!++;
        const v = end[a]!;
        const code = l[this.pos[a]!]?.[1] ?? UNKNOWN;
        this.take!(a, code, was, h.line, v, b ? Math.min(v, b[a]!) : v, b ? Math.max(v, b[a + 3]!) : v, (this.lathe && !a ? 2 : 1) / this.k, !!(h.moved & (1 << a)), h.i);
      }
    });
  }
  private readonly pos = [0, 0, 0];
  readonly homeless = [false, false, false];

  private read(v: number): number {
    if (v > LOST / 2) return UNKNOWN;
    const n = Math.round(v / UNIT);
    return Math.abs(v - n * UNIT) > UNIT * 0.4 || !split(-n) ? MIXED : -n;
  }

  /** 다 읽었다: 자리가 있던 블록의 수와 줄의 차례 */
  get mark(): string {
    return `${this.blocks} ${this.hash}`;
  }
}

/** 표 → [원점의 번호(0 = 기계 좌표), 길이의 번호(0 = 없음), G44인가]. 하나씩이 아니면 null */
function split(code: number): [number, number, boolean] | null {
  const g = ((code % ROOM) + ROOM) % ROOM;
  const h = (code - g) / ROOM;
  const one = (v: number): boolean => !v || v % 4 === 1;
  const nth = (v: number): number => (v ? (v - 1) / 4 : 0);
  return one(g) && one(Math.abs(h)) ? [nth(g), nth(Math.abs(h)), h < 0] : null;
}

const known = (v: Num | undefined): v is number => typeof v === 'number';

/** 619차: 보정을 켠 이동의 자리들(log — 이동의 차례, 자리마다 축 셋)을 옮긴 길이 지나는 데로 바꾼다. p = 기계 좌표로 읽은 프로그램 */
function shiftComp(p: NcProgram, log: Parameters<Take>[], out: ReachResult, center = false): void {
  const path = ncCompPath(center ? { ...p, compRuns: p.compRuns?.map((r) => (r.noted || (r.slot && !Number.isFinite(r.radius)) ? { ...r, radius: 0 } : r)) } : p);
  /** 이동마다: 1 = 옮긴 길로, 2 = 얼마나 옮기는지 모름 */
  const on = new Uint8Array(p.moves.count + 1);
  for (const r of path.runs) {
    // 선반은 노즈의 중심이 아니라 가상의 날 끝이 원점과 맞으므로, 향한 쪽을 모르면 어디로 옮기는지 모른다
    const lost = !Number.isFinite(r.used) || (!!p.lathe && r.plane === 1 && !r.orientation && r.used !== 0);
    on.fill(lost ? 2 : r.computed ? 1 : 0, r.first, r.end);
    if (lost || !r.computed) continue;
    on[r.end] = 1;
    if (r.used && !out.comp.some((c) => c.radius === r.used && c.source === r.source)) out.comp.push({ radius: r.used, source: r.source });
  }
  let at = 0;
  let last = 0;
  /** 이 이동이 지나는 상자와, 지금까지의 끝 */
  let box = emptyBox();
  const end: number[] = [0, 0, 0];
  for (const t of log) {
    const [axis, , , line, , , , , , i] = t;
    const m = i < 0 ? last : i;
    if (!axis) {
      box = emptyBox();
      // 모서리를 둥글린 원호처럼 스스로 자리를 적지 않은 이동의 조각은 다음 자리의 것
      for (; at < path.count && path.move[at]! <= m; at++) {
        if (on[path.move[at]!] !== 1) continue;
        const o = at * 6;
        const e = path.points.subarray(o + 3, o + 6);
        if (path.kind[at]) arcExtend(path.points.subarray(o, o + 3), e, path.center.subarray(at * 3, at * 3 + 3), path.plane[at]!, path.sweep[at]!, box);
        else extendBox(box, e[0]!, e[1]!, e[2]!);
        end.splice(0, 3, e[0]!, e[1]!, e[2]!);
      }
      if (on[m] === 2 && i >= 0 && !out.loose++) out.looseLine = line;
    }
    last = m;
    if (on[m] === 2) t[10] = true;
    // 이 이동에 조각이 없으면(옮긴 뒤 길이가 0) 앞의 끝에 머문다. 한 번도 조각이 없었으면 적힌 자리 그대로
    else if (on[m] === 1 && at) [t[4], t[5], t[6]] = [end[axis]!, Math.min(box[axis]!, end[axis]!), Math.max(box[axis + 3]!, end[axis]!)];
  }
}

/** read = 해석기에 이 옵션을 주고 프로그램을 한 번 읽는다 */
export function checkReach(setup: ReachSetup, read: (pass: ReachPass) => NcProgram | null): ReachResult {
  const names = { origins: [] as string[], lengths: [] as string[], radii: [] as string[] };
  const refs: [number, number][][] = [[], [], []];
  const counts: number[] = [];
  const first = new ReachPass(setup, names, refs, counts, true);
  const once = read(first);
  const { lathe } = first;
  /** 표가 가리키는 원점과 길이, 넣은 값(모르면 null이나 undefined) */
  const of = (a: number, code: number): Pick<ReachUse, 'origin' | 'length' | 'minus'> & { w: Num | undefined; h: Num | undefined } => {
    if (code === MIXED) {
      // 쓰는 값을 모두 알 때만 자리를 안다
      const all = names.origins.every((n) => known(setup.origins[n]?.[a])) && names.lengths.every((n) => (!lathe && a < 2) || known(setup.lengths[n]?.[a]));
      return { origin: '', length: null, minus: false, w: all ? 0 : null, h: 0 };
    }
    const [o, l, minus] = split(code)!;
    const [origin, length] = [o ? names.origins[o - 1]! : null, l ? names.lengths[l - 1]! : null];
    return { origin, length, minus, w: origin === null ? 0 : setup.origins[origin]?.[a], h: length === null ? 0 : setup.lengths[length]?.[a] };
  };
  const uses = new Map<string, ReachUse>();
  /** 축과 쪽마다, 밖에 나가 있으면 그 자리 */
  const stay = [0, 1, 2].map(() => [NaN, NaN]);
  const overs = new Map<string, ReachOver>();
  const out: ReachResult = { lathe, ...names, uses: [], overs: [], near: [0, 1, 2].map(() => [null, null]), ends: [null, null, null], seen: [0, 0, 0], unknown: [0, 0, 0], homeless: first.homeless, blind: 0, blindLine: -1, odd: false, mixed: [false, false, false], comp: [], loose: 0, looseLine: -1 };
  const use: Take = (a, code, was, line, end, lo, hi, k, moved, _, loose) => {
    const soft = loose ? { loose: true as const } : {};
    if (code === BLIND) {
      if (!a) out.blind++;
      if (out.blindLine < 0) out.blindLine = line;
      return;
    }
    if (code === UNKNOWN) {
      // 633차: 모르는 자리에 다녀오면 그대로 있던 것이 아니다. 전에는 기준점에 갔다가 같은 높이로 돌아와 다시 넘는 줄을 적지 않았다
      stay[a]!.fill(NaN);
      return void (out.unknown[a]! += was === UNKNOWN && moved ? 1 : 0);
    }
    [end, lo, hi] = [end * k, lo * k, hi * k];
    const { origin, length, minus, w, h } = of(a, code);
    // 원호가 다른 원점에서 잰 자리에서 시작했으면: 그 값도 알 때만 가운데를 보고, 원점을 거꾸로 셈하는 데는 끝점만 쓴다
    if (was !== code) {
      const s = was >= BLIND ? null : of(a, was);
      if (!s || !known(s.w) || !known(s.h)) lo = hi = end;
    }
    const base = (w ?? 0) + (minus ? -1 : 1) * (h ?? 0);
    const [low, high] = was === code ? [lo - base, hi - base] : [end - base, end - base];
    const key = `${a} ${code}`;
    if (code === MIXED) out.mixed[a] = true;
    let u = uses.get(key);
    if (!u) uses.set(key, (u = { axis: a, origin, length, minus, low: Infinity, high: -Infinity, lowLine: line, highLine: line }));
    if (low < u.low - 1e-9) [u.low, u.lowLine] = [low, line];
    if (high > u.high + 1e-9) [u.high, u.highLine] = [high, line];
    if (!known(w) || !known(h)) return void out.unknown[a]!++;
    out.seen[a]!++;
    const e = (out.ends[a] ??= [{ line, at: lo, ...soft }, { line, at: hi, ...soft }]);
    if (lo < e[0].at - 1e-9) e[0] = { line, at: lo, ...soft };
    if (hi > e[1].at + 1e-9) e[1] = { line, at: hi, ...soft };
    for (const side of [0, 1] as const) {
      const edge = (side ? setup.max : setup.min)[a];
      if (!known(edge)) continue;
      const at = side ? hi : lo;
      const room = side ? edge - at : at - edge;
      // 밖에 나가 있는 채 다른 축만 움직이는 줄은 넘는 줄이 아니다
      const stays = hi - lo < 1e-6 && Math.abs(at - stay[a]![side]!) < 1e-6;
      stay[a]![side] = (side ? end - edge : edge - end) > SLACK ? end : NaN;
      const near = out.near[a]!;
      if (origin !== null && !(near[side] && near[side]!.room <= room)) near[side] = { room, line, at, ...soft };
      if (!(room < -SLACK) || stays) continue;
      const id = `${a} ${side} ${line}`;
      const v = overs.get(id);
      if (!v) overs.set(id, { axis: a, side, line, at, by: -room, count: 1, ...soft });
      else {
        v.count++;
        if (-room > v.by) [v.by, v.at] = [-room, at];
      }
    }
  };
  const log: Parameters<Take>[] = [];
  const second = new ReachPass(setup, names, refs, counts, false, once?.compRuns ? (...t) => void log.push(t) : use);
  const program = read(second);
  if (first.mark !== second.mark) return { ...out, near: out.near.map(() => [null, null]), odd: true };
  if (log.length) {
    shiftComp(program!, log, out, setup.center);
    for (const t of log) use(...t);
  }
  // 고르기만 하고 간 자리가 없거나 값을 글이 적은 이름은 묻지 않는다. 섞인 자리가 있으면 어느 것이 들었는지 몰라 모두 둔다
  const all = [...uses.values()];
  const used = (list: string[], of: 'origin' | 'length'): string[] => (out.mixed.includes(true) ? list : list.filter((n) => all.some((u) => u[of] === n)));
  return { ...out, origins: used(names.origins, 'origin'), lengths: used(names.lengths, 'length'), uses: all.filter((u) => u.origin !== ''), overs: [...overs.values()] };
}
/** 이만큼(mm)은 넘은 것으로 보지 않는다: 원호 중심의 반올림 */
const SLACK = 0.005;

/** 값 하나를 둘 수 있는 범위. 어디에 두어도 들어가지 않으면 lo > hi, 한쪽 끝을 넣지 않았으면 그쪽은 무한 */
export interface ReachRange {
  name: string;
  axis: number;
  lo: number;
  hi: number;
  /** 정하게 하는 줄(최소 쪽, 최대 쪽) */
  loLine: number;
  hiLine: number;
  /** 길이나 원점을 몰라 셈에서 뺀 것 */
  without: string[];
}

/** 원점마다(what = 'origin') 또는 공구 길이마다(what = 'length') 프로그램이 다 들어가는 범위 */
export function reachRanges(setup: ReachSetup, r: ReachResult, what: 'origin' | 'length'): ReachRange[] {
  const out: ReachRange[] = [];
  for (const name of what === 'origin' ? r.origins : r.lengths)
    for (let a = 0; a < 3; a++) {
      if (r.mixed[a]) continue;
      const row: ReachRange = { name, axis: a, lo: -Infinity, hi: Infinity, loLine: -1, hiLine: -1, without: [] };
      let any = false;
      for (const u of r.uses) {
        if (u.axis !== a || u[what] !== name) continue;
        any = true;
        const other = what === 'origin' ? u.length : u.origin;
        const v = other === null ? 0 : (what === 'origin' ? setup.lengths : setup.origins)[other]?.[a];
        if (!known(v)) {
          if (!row.without.includes(other!)) row.without.push(other!);
          continue;
        }
        const plus = what === 'origin' && u.minus ? -v : v;
        // min ≤ 프로그램 쪽 + 나머지 ± 이 값 ≤ max
        const [min, max] = [setup.min[a] ?? -Infinity, setup.max[a] ?? Infinity];
        let [lo, hi, loLine, hiLine] = [min - (u.low + plus), max - (u.high + plus), u.lowLine, u.highLine];
        if (what === 'length' && u.minus) [lo, hi, loLine, hiLine] = [-hi, -lo, hiLine, loLine];
        if (lo > row.lo) [row.lo, row.loLine] = [lo, loLine];
        if (hi < row.hi) [row.hi, row.hiLine] = [hi, hiLine];
      }
      if (any) out.push(row);
    }
  return out;
}
