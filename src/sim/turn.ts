/**
 * 614차: 선반 프로그램을 깎는다 — 이동마다 날이 쓸고 간 자리를 회전체(turn-solid.ts)에서 없애고, 걷어 낸 양과 닿은 줄을 적는다(순수 셈 — 워커와 시험이 쓴다).
 *
 * 좌표는 해석기의 것 그대로 X = 반지름, Z = 축이다. 소재가 돌므로 날이 지난 반지름은 한 바퀴 모두 없어진다.
 *
 * **날의 꼴**. 인서트의 각은 프로그램에 없다. 그래서 노즈의 원(반지름 r)과, 날이 향한 쪽(tip)의 반대로는 공구의 몸이 있다는 것만 쓴다:
 *
 * | 공구 | 없애는 데 |
 * |---|---|
 * | 선삭 날(X−를 향함: 바깥지름 · 앞면) | 노즈의 원이 쓸고 간 자리와 그 바깥(X+) 모두. 앞면을 깎을 때(X로만 감)는 공구의 몸이 있는 쪽(Z+)으로 열린 데까지도(flank) |
 * | 선삭 날(X+를 향함: 안지름) | 같은 것을 축 쪽으로 |
 * | 홈 · 절단 | 폭이 있는 날(두 귀가 노즈의 원)과 그 바깥(안쪽 홈이면 축 쪽) |
 * | 앞면 홈 | 폭이 있는 날과 그 앞(Z+) |
 * | 드릴(축 위) | 끝 각이 있는 원뿔과 그 앞 |
 *
 * 뒷날이 벽에 닿는지(오르내리는 데서 인서트의 뒤쪽)는 각을 몰라 보지 않는다. 나사와 도는 공구(축에서 벗어난 구멍 · 옆을 파는 것), 치수를 모르는 홈 공구와 드릴은 깎지 않고 센다.
 *
 * **반경 보정**(G41 · G42)을 켠 구간은 노즈의 중심이 지나는 길(comp.ts)을 그대로 쓴다. 그 밖에는 적힌 자리가 가상의 날 끝이므로, 향한 쪽의 반대로 r만큼 옮긴 데가 노즈의 중심이다.
 *
 * 원호는 현의 처짐이 TOL 안인 선분들로 나눈다. 반지름의 어긋남은 원호와 노즈의 두 처짐을 더한 것보다 작다.
 *
 * **첫 급속**(647차). 파일의 첫 급속은 어디서 오는지 몰라 이동이 되지 않고, 기준점(G28)에서 온 급속도 길을 모른다. 둘은 온 자리만 본다: 날이 소재에 잠겼으면(buried) 가장 가까운 밖까지의 거리를 깊이로 적는다. 앞의 것은 이동 -1이다.
 * 소재를 어림했으면 닿은 데에 틀림없이 살이 있는지(guess.ts turnSure)를 함께 적는다(loose).
 *
 * 일의 양: 선분의 수 × 그 자리에 든 토막의 수(turn-solid.ts). 이동 수의 제곱으로 느는 고리는 없다. 되감기는 저장점에서 다시 깎는다.
 */
import { LATHE_TIP } from '../comp';
import { CondKeys, gauge, surface, type CutCond, type CutRow, type Gauge } from './cond';
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_DRILL, MOVE_RAPID } from '../model';
import { AirBook, AirRun, type SimAir } from './air';
import { eachChord, type SimMoves, type SimPosition } from './engine';
import { turnSure, type TurnSure } from './guess';
import { pointOf } from './load';
import type { TurnBites } from '../power';
import { turnGap } from './turn-air';
import { holdAt, type HoldHit, type HoldTool, type TurnHold } from './turn-hold';
import { FAR, SKIN_CUT, SKIN_FACE, SKIN_RAPID, TurnSolid, lowerChain, noChip, under, type Chip, type Slab, type TurnLeft } from './turn-solid';
import { FINE, HOLD, TurnSpots, type TurnSpot, type TurnUnsure } from './turn-spots';

/** live = 도는 공구(축에서 벗어난 구멍 · 옆을 파는 것), none = 사용자가 보지 않게 둔 것 */
export type TurnToolKind = 'turn' | 'groove' | 'face' | 'drill' | 'live' | 'none';
export const TURN_TOOL_KINDS: readonly TurnToolKind[] = ['turn', 'groove', 'face', 'drill', 'live', 'none'];

/** 선반 공구 하나(문서 단위) */
export interface TurnTool {
  kind: TurnToolKind;
  /** 향한 쪽(LinuxCNC 공구 방향 번호 1 ~ 8 — comp.ts LATHE_TIP) */
  tip: number;
  /** 노즈 반지름(0 = 뾰족한 날) */
  r: number;
  /** 홈 날의 폭, 드릴의 지름(모르면 0 — 깎지 않는다) */
  size: number;
  /** 드릴 끝 각 */
  angle: number;
  /** 안지름 바의 지름(모르면 0 — 보지 않는다) */
  bar: number;
  /** 634차: 바깥 공구의 홀더 폭(Z. 모르면 0 — 날만 본다) */
  wide?: number;
}

/** 소재: 환봉이나 관 */
export interface TurnStock {
  outer: number;
  inner: number;
  back: number;
  front: number;
  /** 652차: 돌려 물린 부품이면 앞 물림이 깎고 남긴 모양. 위의 넷은 그것을 두르는 크기다 */
  left?: TurnLeft;
}
const blankOf = (s: TurnStock): TurnSolid => (s.left?.length ? TurnSolid.of(s.left) : new TurnSolid(s.back, s.front, Math.max(0, s.inner), s.outer));

export interface TurnInput {
  /** 해석기의 이동 그대로 */
  moves: SimMoves;
  /** 이동마다 이송 속도(길이 단위/분, 모르면 0) */
  speed: Float32Array;
  /** 이동마다 한 바퀴에 나아가는 거리(회전수를 모르면 분당 이송에 음수 부호, 이송도 모르면 0 — turn-setup.ts turnFeeds) */
  feed: Float32Array;
  /** 619차: 이동마다 회전수와, 주속 일정이면 적은 주속 · 최고 회전수(turn-setup.ts turnSpins). 있으면 절삭 조건도 모은다 */
  spins?: Record<'spin' | 'css' | 'cap', Float32Array>;
  /** 가공이 바뀌는 이동(오름차순 — turn-setup.ts turnJobs) */
  jobs: Int32Array;
  /** 나사를 깎는 이동 [처음, 끝) 짝 */
  threads: Int32Array;
  tools: { number: number; tool: TurnTool }[];
  stock: TurnStock;
  /** 소재의 크기를 프로그램에서 어림함 */
  guess: boolean;
  /** 보정을 켠 이동의 노즈 중심 경로: 이동마다의 첫 조각(count + 1)과 조각(z0 x0 z1 x1) */
  comp: { at: Int32Array; seg: Float64Array } | null;
  /** 닿은 것으로 보지 않는 겹침 */
  tol: number;
  /** 634차: 사용자가 넣은 척과 심압대 */
  hold?: TurnHold;
  /** 634차: 살을 걷어 낸 토막마다의 부피와 단면도 적는다(깎는 힘과 동력 — power.ts) */
  bites?: true;
  /** 630차: 걷어 낸 부피와 닿은 줄과 끊은 자리만 적는다(가공마다의 절입 · 허공 · 절삭 조건은 재지 않는다 — turn-line.ts) */
  plain?: boolean;
}

/** 닿은 이동 하나 */
export interface TurnHit {
  /** 647차: -1 = 첫 이동 앞의 급속(SimMoves.entry) */
  move: number;
  /** 급속이 소재를 지남 · 안지름 바가 반대편 벽에 닿음 · 절단한 뒤 잘려 나간 쪽을 깎음 */
  what: 'rapid' | 'bar' | 'late';
  depth: number;
  /** 647차: 어림한 소재에서만 닿은 급속이다(소재의 크기를 넣어야 알 수 있다) */
  loose?: true;
}

/** 가공 하나에서 걷어 낸 것 */
export interface TurnJob {
  /** 깎기 시작한 이동 */
  move: number;
  tool: number;
  volume: number;
  /** 가장 깊은 절입(나아가는 쪽에 수직인 두께)과 그 이동. 617차: 창의 평균이 아니라 HOLD만큼 이어진 데의 것 */
  depth: number;
  depthAt: number;
  /** 부피율(단위³/분): 깎는 시간의 가운뎃값과 가장 큰 값. 이송을 모르면 null */
  usual: number | null;
  peak: number | null;
  peakAt: number;
  /** 깎은 시간(분). 이송을 모르는 데는 빼고 */
  minutes: number;
  /** 619차: 절삭 조건 */
  cut?: CutRow;
}

/** 깎지 않은 까닭마다의 절삭 이동 수와 처음 이동 */
export type TurnSkip = 'thread' | 'live' | 'size' | 'none';
export interface TurnFacts {
  hits: TurnHit[];
  jobs: TurnJob[];
  /** 615차: 보통보다 뚜렷이 많이 깎는 곳(이동의 차례로)과, 확실하지 않아 적지 않은 곳의 수(turn-spots.ts) */
  spots: TurnSpot[];
  unsure: TurnUnsure;
  /** 617차: 이송으로 허공을 지난 시간(다 깎은 뒤에) */
  air?: SimAir;
  /** 걷어 낸 부피(급속까지)와 처음 소재의 부피 */
  volume: number;
  stock: number;
  skips: Partial<Record<TurnSkip, { count: number; move: number; tools: number[] }>>;
  /** 이 이동부터는 깎지 않은 살이 남아 있어 급속이 닿은 것이 확실하지 않다(없으면 -1) */
  doubt: number;
  /** 절단한 이동과 그 자리(가장 왼쪽 Z). 없으면 null */
  parted: { move: number; z: number } | null;
  /** 634차: 척 · 심압대에 든 이동(hold를 넣었을 때만) */
  holds?: HoldHit[];
  /** 634차: bites를 물었을 때만 */
  bites?: TurnBites;
}

/** 나눈 선분의 처짐(mm로 0.0005) */
const TOL = 0.0005;
/** 앞면을 깎는 것으로 보는 기울기: X로 가는 길의 이만큼 안에서만 Z가 바뀜 */
const FACING = 0.02;
/** 앞면을 깎을 때 함께 없앨 살의 두께(mm): 축을 따라 깎은 겉이 있는 살은 SKIM까지, 처음 소재는 FLANK까지 */
const SKIM = 1;
const FLANK = 10;
/** 절입과 부피율을 재는 창(mm, 적어도 노즈의 지름) */
const WINDOW = 1;
/** 없앤 살이 반지름이나 축으로 이만큼(mm)보다 얇으면 허공을 지난 것으로 본다 */
const SKIM_AIR = 0.002;
/** 최고 회전수를 적지 않은 주속 일정(gcode.ts cssSpeed와 같은 값) */
const CAP = 10000;
/** 가장 큰 부피율의 이만큼이 안 되면 깎는 시간으로 보지 않는다 */
const SCRAP = 0.05;

interface Ready {
  tool: TurnTool;
  /** 향한 쪽 */
  tz: number;
  tx: number;
  /** 음의 X에서만 일하는 공구면 -1: 축의 반대편에서 깎는 것이라 거울로 보고, 향한 쪽도 축에서 본 것(X− = 축 쪽)으로 읽는다 */
  flip: 1 | -1;
}

/** 저장점 */
interface Save {
  move: number;
  solid: TurnSolid;
  parted: number;
}

/** 그 공구가 깎는 이동이 모두 X의 음수 쪽인가(축을 건너 반대편에서 깎는 기계) */
function flipped(m: SimMoves, tool: number): boolean {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < m.count; i++) {
    if (m.tool[i] !== tool || m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
    for (const k of m.flags[i]! & FLAG_START_EST ? [3] : [0, 3]) {
      const x = m.points[i * 3 + k]!;
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
  }
  return hi <= 1e-6 && lo < -1e-6;
}

/** 이동마다의 갈래: 0 깎음, 1 나사, 2 도는 공구, 3 치수를 모름, 4 보지 않는 공구 */
const WHY: readonly TurnSkip[] = ['thread', 'live', 'size', 'none'];

export class TurnEngine {
  solid: TurnSolid;
  /** [0, move)를 다 했고 move번을 frac만큼 했다 */
  at: SimPosition = { move: 0, frac: 0 };
  facts: TurnFacts;
  readonly count: number;
  private readonly ready = new Map<number, Ready>();
  private readonly skip: Uint8Array;
  /** 문서 단위로 mm 하나 */
  private readonly mm: number;
  private readonly saves: Save[] = [];
  private saveWork = 2e5;
  private lastWork = 0;
  /** 절단한 자리의 오른쪽 끝(그 오른쪽은 떨어져 나갔다). 아직이면 FAR */
  private parted = FAR;
  /** 처음 끝까지 가는 동안만 적는다 */
  private known = 0;
  // ── 재는 창 ──
  private job = -1;
  private rows: { rate: number; min: number; depth: number; move: number }[] = [];
  /** 619차: 이 가공에서 살을 걷어 낸 토막마다의 이동과 시간(초), 속도(가운데 · 두 끝의 큰 것과 작은 것) */
  private bits: { move: number; sec: number; mid: number; high: number; low: number }[] = [];
  private win = { area: 0, volume: 0, len: 0, min: 0, move: -1, top: 0, size: 0 };
  /** 617차: 이어 깎는 길의 끝에서 HOLD만큼의 잔 토막(FINE보다 짧지 않게 모으므로 몇 개뿐이다)과, 이 가공에서 그만큼 이어진 가장 깊은 절입 */
  private tail: { len: number; area: number; move: number }[] = [];
  private deep = { depth: 0, move: -1 };
  private readonly spots: TurnSpots;
  /** 617차: 허공의 길. 하고 있는 이동에서 온 거리 */
  private readonly book = new AirBook();
  private readonly air: AirRun;
  private gone = 0;
  /** 적힌 자리에서 노즈의 중심까지 */
  private shift: [number, number] = [0, 0];

  constructor(
    private readonly input: TurnInput,
    inch: boolean,
  ) {
    const { moves: m, stock, tools, threads } = input;
    this.mm = inch ? 1 / 25.4 : 1;
    this.count = m.count;
    this.solid = blankOf(stock);
    for (const { number, tool } of tools) {
      const [tz, tx] = LATHE_TIP[tool.tip] ?? LATHE_TIP[4]!;
      const flip = flipped(m, number) ? -1 : 1;
      this.ready.set(number, { tool, tz, tx, flip });
    }
    this.skip = new Uint8Array(m.count);
    for (let k = 0; k < threads.length; k += 2) this.skip.fill(1, threads[k]!, threads[k + 1]!);
    this.facts = { ...(input.hold ? { holds: [] } : {}), ...(input.bites ? { bites: { rows: [], path: [] } } : {}), hits: [], jobs: [], volume: 0, stock: this.solid.volume(), skips: {}, doubt: -1, parted: null, spots: [], unsure: { stock: 0, skip: 0 } };
    this.divide();
    this.air = new AirRun(this.book, this.mm, () => 0, (run, from, to, tool, most) => turnGap(this.solid, this.ready.get(tool)!.tool, this.mm, run, from, to, most), (i, along) => pointOf(m, i, along), true);
    this.spots = new TurnSpots(this.mm, input.guess, tools.reduce((n, { tool }) => Math.max(n, tool.kind === 'turn' ? tool.r : 0), 0), this.facts.doubt);
  }

  /** 깎지 않을 이동을 가른다 */
  private divide(): void {
    const { moves: m } = this.input;
    const p = m.points;
    for (let i = 0; i < m.count; i++) {
      const cut = m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);
      if (this.skip[i]) {
        // 나사를 깎는 이동 사이의 급속은 급속으로 본다
        if (!cut) this.skip[i] = 0;
      }
      const t = this.ready.get(m.tool[i]!)?.tool;
      const far = Math.abs(p[i * 3 + 3]!) > 1e-6 || Math.abs(p[i * 3]!) > 1e-6;
      const off = Math.abs(p[i * 3 + 1]!) > 1e-6 || Math.abs(p[i * 3 + 4]!) > 1e-6 || (far && (t?.kind === 'drill' || (m.kind[i] === MOVE_DRILL && t?.kind !== 'groove' && t?.kind !== 'face')));
      if (!this.skip[i] && (t?.kind === 'live' || (cut && off))) this.skip[i] = 2;
      if (!this.skip[i] && (!t || t.kind === 'none')) this.skip[i] = 4;
      if (!this.skip[i] && (t!.kind === 'groove' || t!.kind === 'face' || t!.kind === 'drill') && !(t!.size > 0)) this.skip[i] = 3;
      const why = this.skip[i];
      if (!why || !cut) continue;
      const key = WHY[why - 1]!;
      const row = (this.facts.skips[key] ??= { count: 0, move: i, tools: [] });
      row.count++;
      if (!row.tools.includes(m.tool[i]!)) row.tools.push(m.tool[i]!);
      if (why > 2 && this.facts.doubt < 0) this.facts.doubt = i;
    }
  }

  /** 목표까지 간다. budget(ms)을 넘기면 거짓을 돌려주고 멈춘다 */
  advance(to: SimPosition, budget = Infinity, now: () => number = () => performance.now()): boolean {
    const goal = to.move + to.frac;
    if (goal < this.at.move + this.at.frac - 1e-12) this.rewind(to.move);
    const t0 = now();
    const { moves: m } = this.input;
    for (let n = 0; this.at.move < Math.min(to.move, this.count); n++) {
      const i = this.at.move;
      this.gone = 0;
      if (i >= this.known) this.air.begin(m.tool[i]!);
      if (!i && m.entry) this.enter();
      this.move(i, 1);
      if (i >= this.known) this.air.commit();
      this.at = { move: i + 1, frac: 0 };
      if (i + 1 > this.known) this.known = i + 1;
      if (this.solid.work - this.lastWork > this.saveWork) this.save();
      if ((n & 15) === 15 && now() - t0 > budget) return false;
    }
    if (to.frac > this.at.frac && this.at.move < this.count) {
      if (!this.at.move && !this.at.frac && m.entry) this.enter();
      this.move(this.at.move, to.frac);
      this.at = { move: this.at.move, frac: to.frac };
    }
    if (this.known === this.count && this.job >= 0) {
      this.endJob();
      this.air.stop();
      Object.assign(this.facts, this.spots.result(), { air: this.book.result() });
      // 많이 깎는 곳에 적은 절입보다 얕게 적지 않는다
      for (const x of this.facts.spots) {
        let job = this.facts.jobs[0];
        for (const j of this.facts.jobs) if (j.move <= x.move) job = j;
        if (!job || !(x.depth > job.depth)) continue;
        [job.depth, job.depthAt] = [x.depth, x.move];
        if (job.cut?.ap && x.depth > job.cut.ap.high) [job.cut.ap.high, job.cut.ap.at] = [x.depth, x.move];
      }
    }
    return true;
  }

  private save(): void {
    this.lastWork = this.solid.work;
    if (this.saves.length && this.saves[this.saves.length - 1]!.move >= this.at.move) return;
    this.saves.push({ move: this.at.move, solid: this.solid.copy(), parted: this.parted });
    if (this.saves.length > 24) {
      for (let k = this.saves.length - 2; k > 0; k -= 2) this.saves.splice(k, 1);
      this.saveWork *= 2;
    }
  }

  private rewind(move: number): void {
    const { stock } = this.input;
    let s: Save | undefined;
    for (const x of this.saves) if (x.move <= move) s = x;
    this.solid = s ? s.solid.copy() : blankOf(stock);
    this.parted = s ? s.parted : FAR;
    this.ghost = null;
    this.at = { move: s?.move ?? 0, frac: 0 };
    this.lastWork = this.solid.work;
  }

  /** 이동 i를 처음부터 to(비율)까지. 이미 조금 했으면 그만큼은 다시 지나도 답이 같다 */
  private move(i: number, to: number): void {
    const { moves: m, speed, jobs } = this.input;
    const fresh = i >= this.known;
    if (fresh && this.job + 1 < jobs.length && jobs[this.job + 1]! <= i) {
      this.endJob();
      while (this.job + 1 < jobs.length && jobs[this.job + 1]! <= i) this.job++;
    }
    const flags = m.flags[i]!;
    const rapid = m.kind[i] === MOVE_RAPID;
    if (fresh && (rapid || this.skip[i] || flags & FLAG_MACHINE_EST)) this.air.stop();
    if (flags & FLAG_MACHINE_EST && !(flags & FLAG_START_EST)) return;
    if (fresh && this.input.hold) this.gripped(i);
    if (this.skip[i]) {
      if (fresh) this.spots.cut();
      this.tail = [];
      return;
    }
    // 깎지 않은 이동(나사 등)에서 물러나는 급속은 그 살 속에서 나온다
    if (rapid && i && this.skip[i - 1]! && m.kind[i - 1] !== MOVE_RAPID) return;
    const t = this.ready.get(m.tool[i]!)!;
    if (rapid && fresh) {
      this.flush();
      this.tail = [];
      this.spots.cut();
    }
    this.shift = t.tool.kind === 'turn' ? [-t.tz * t.tool.r, -t.tx * t.tool.r] : [0, 0];
    if (rapid && flags & FLAG_START_EST) return this.land(i, t, m.points[i * 3 + 5]!, m.points[i * 3 + 3]!, fresh);
    this.along(i, t, to, (z0, x0, z1, x1) => this.line(i, t, rapid, z0, x0, z1, x1, speed[i]!, fresh));
  }

  /** 647차: 첫 이동 앞의 급속이 온 자리 */
  private enter(): void {
    const { moves: m } = this.input;
    const t = this.ready.get(m.tool[0]!);
    // 나사의 앞은 급속이다. 도는 공구와 치수를 모르는 공구는 보지 않는다
    if (t && this.skip[0]! < 2) this.land(-1, t, m.points[2]!, m.points[0]!, !this.known);
  }
  /** 647차: 길을 모르는 급속 i(-1 = 첫 이동 앞의 것)가 적힌 자리 (z, x)에 왔다 */
  private land(i: number, t: Ready, z: number, x: number, fresh: boolean): void {
    const [dz, dx] = this.nose(t);
    const [cz, cx] = [z + dz, t.flip * x + dx];
    const depth = this.buried(t, cz, cx);
    const chip = this.sweep(t, cz, cx, cz, cx, SKIN_RAPID);
    if (!fresh) return;
    if (chip.from < this.parted || !(chip.area > 0)) this.facts.volume += chip.volume;
    if (depth > this.input.tol) this.hit(i, 'rapid', depth, this.loose(t, cz, cx));
    this.barred(i, t, cz, cx);
  }
  /**
   * 노즈의 중심이 (z, x)인 날이 소재에 잠긴 깊이. 선삭 날과 홈 날은 반지름과 앞(Z+) 가운데 가까운 밖까지, 드릴과 앞면 홈은 앞으로만 나온다. 겉에 꼭 맞닿은 것은 잠긴 것이 아니다.
   * 일의 양: 그 앞의 토막 수
   */
  private buried(t: Ready, z: number, x: number): number {
    const { tool, tz, tx } = t;
    const { tol, stock } = this.input;
    if (tool.kind === 'drill') {
      const [half, slope] = [tool.size / 2, Math.tan((tool.angle * Math.PI) / 360)];
      return this.ahead(z, false, (a, b) => ((near) => (near >= half - tol ? Infinity : z + near / slope))(Math.max(0, a - tol - x, x - b - tol)));
    }
    const r = tool.kind === 'turn' ? tool.r : this.corner(tool);
    const back = (gap: number): number => (gap >= Math.max(r, 1e-9) ? Infinity : z - Math.sqrt(Math.max(0, r * r - gap * gap)));
    if (tool.kind === 'face') return this.ahead(z - r, false, (a, b) => back(Math.max(0, a - x - tool.size + 2 * r, x - b)));
    // 소재의 바깥을 지나는 안지름 공구(sweep의 out)
    if (tx > 0 && x - r >= stock.outer) return 0;
    /** 다른 귀의 중심 */
    const far = tool.kind === 'groove' ? z + tool.size - 2 * r : z;
    /** a ~ b에서 날의 아랫면(안쪽 날은 윗면)보다 몸 쪽에 살이 있으면, 반지름으로 다 빠져나올 때까지의 거리 */
    const look = (a: number, b: number): number => {
      let most = 0;
      for (let q: Slab | null = this.solid.find(a + 1e-9); q && q.z0 < b - tol; q = q.next) {
        const [l, h] = [Math.max(a, q.z0), Math.min(b, q.z1)];
        if (h - l <= tol) continue;
        for (const p of [l, h, Math.max(l, Math.min(h, z)), Math.max(l, Math.min(h, far))]) {
          const off = Math.max(0, z - p, p - far);
          const edge = r * r > off * off ? Math.sqrt(r * r - off * off) : 0;
          const w = (p - q.z0) / (q.z1 - q.z0);
          for (let k = 0; k < q.iv.length; k += 4) {
            const [lo, hi] = [q.iv[k]! + (q.iv[k + 1]! - q.iv[k]!) * w, q.iv[k + 2]! + (q.iv[k + 3]! - q.iv[k + 2]!) * w];
            if (hi - lo > tol) most = Math.max(most, tx > 0 ? x + edge - lo : hi - x + edge);
          }
        }
      }
      return most;
    };
    // 뾰족한 날은 몸이 있는 쪽을 본다. 앞뒤로 곧은 날은 두 쪽 모두에 살이 있을 때만
    const thick = far - z + 2 * r > 2 * tol ? look(z - r, far + r) : tz ? look(z - (tz > 0 ? 3 * tol : 0), z + (tz < 0 ? 3 * tol : 0)) : Math.min(look(z - 3 * tol, z), look(z, z + 3 * tol));
    if (thick <= tol) return 0;
    // 몸이 척 쪽에 있는 뾰족한 날은 앞으로 얼마나 물러나야 하는지 모른다
    if (tool.kind === 'turn' && !r && tz > 0) return thick;
    return Math.min(thick, this.ahead(z - r, true, (a, b) => back(Math.max(0, tx > 0 ? a - x : x - b))));
  }
  /**
   * 앞(Z+)으로 다 빠져나올 때까지의 거리. face(a, b) = 반지름 a ~ b의 살에 닿는 날의 가장 왼쪽 Z(닿지 않으면 Infinity). from에서 앞으로 보고, joined면 살이 이어진 데까지만
   */
  private ahead(from: number, joined: boolean, face: (a: number, b: number) => number): number {
    const { tol } = this.input;
    let most = 0;
    for (let q: Slab | null = this.solid.find(from + 1e-9); q; q = q.next) {
      let some = q.z1 <= from + tol;
      for (let k = 0; k < q.iv.length; k += 4) {
        const at = face(Math.min(q.iv[k]!, q.iv[k + 1]!) + tol, Math.max(q.iv[k + 2]!, q.iv[k + 3]!) - tol);
        if (at === Infinity) continue;
        some = true;
        most = Math.max(most, q.z1 - at);
      }
      if (joined && !some) break;
    }
    return most > tol ? most : 0;
  }
  private sure: TurnSure | null = null;
  /** 647차: 어림한 소재에서만 닿은 급속인가. 날의 왼쪽 끝이 z, 깎는 반지름이 x */
  private loose(t: Ready, z: number, x: number): boolean {
    const { guess, plain, moves, threads, stock } = this.input;
    if (!guess || plain) return false;
    const { tool, tx } = t;
    this.sure ??= turnSure(moves, (n) => ((o) => (o && o.tool.kind !== 'live' && o.tool.kind !== 'none' ? { flip: o.flip, kind: o.tool.kind, inside: o.tx > 0, size: o.tool.size } : null))(this.ready.get(n)), threads, stock, this.mm);
    const { sure } = this;
    const r = tool.kind === 'turn' ? tool.r : tool.kind === 'drill' ? 0 : this.corner(tool);
    const { tol } = this.input;
    if (z - r > sure.front - tol) return true;
    return (tool.kind === 'turn' || tool.kind === 'groove') && tx > 0 ? x + r <= sure.inside + tol : Math.max(0, x - (tool.kind === 'drill' ? tool.size / 2 : r)) >= sure.outside - tol;
  }

  /** 이동 i를 처음부터 to까지, 노즈의 중심(홈 날은 왼쪽 · 안쪽 귀의 중심, 드릴은 끝)이 가는 선분마다 */
  private along(i: number, t: Ready, to: number, f: (z0: number, x0: number, z1: number, x1: number) => void): void {
    const { moves: m, comp } = this.input;
    const ends = m.flags[i]! & FLAG_START_EST;
    if (comp && comp.at[i + 1]! > comp.at[i]! && t.tool.kind === 'turn' && !ends) {
      // 보정을 켠 이동: 노즈 중심의 조각들을 길이의 몫으로
      const [a, b] = [comp.at[i]!, comp.at[i + 1]!];
      let all = 0;
      for (let k = a; k < b; k++) all += Math.hypot(comp.seg[k * 4 + 2]! - comp.seg[k * 4]!, comp.seg[k * 4 + 3]! - comp.seg[k * 4 + 1]!);
      let s = 0;
      for (let k = a; k < b; k++) {
        const [z0, x0, z1, x1] = [comp.seg[k * 4]!, comp.seg[k * 4 + 1]!, comp.seg[k * 4 + 2]!, comp.seg[k * 4 + 3]!];
        const len = Math.hypot(z1 - z0, x1 - x0);
        const g = len > 0 ? Math.min(1, (to * all - s) / len) : 1;
        s += len;
        if (g > 0) f(z0, x0, z0 + (z1 - z0) * g, x0 + (x1 - x0) * g);
      }
      return;
    }
    const { flip } = t;
    const [dz, dx] = this.nose(t);
    if (ends) {
      const k = i * 3 + 3;
      return f(m.points[k + 2]! + dz, flip * m.points[k]! + dx, m.points[k + 2]! + dz, flip * m.points[k]! + dx);
    }
    eachChord(m, i, to, TOL * this.mm, (ax, _ay, az, bx, _by, bz) => f(az + dz, flip * ax + dx, bz + dz, flip * bx + dx));
  }

  /** 노즈의 중심(홈 날은 왼쪽 · 안쪽 귀의 중심, 드릴은 끝)이 적힌 자리에서 떨어진 만큼 [z, x] */
  private nose({ tool, tz, tx }: Ready): [number, number] {
    if (tool.kind === 'turn') return [-tz * tool.r, -tx * tool.r];
    if (tool.kind === 'groove') return [(tz > 0 ? -tool.size : tz < 0 ? 0 : -tool.size / 2) + this.corner(tool), -tx * this.corner(tool)];
    if (tool.kind === 'face') return [this.corner(tool), (tx > 0 ? -tool.size : tx < 0 ? 0 : -tool.size / 2) + this.corner(tool)];
    return [0, 0];
  }

  /** 634차: 이 이동에서 공구가 척 · 심압대에 드는가. 나사와 치수를 모르는 공구도 본다(도는 공구와 보지 않게 둔 것만 뺀다) */
  private gripped(i: number): void {
    const { moves: m, hold, stock, tol } = this.input;
    const t = this.ready.get(m.tool[i]!);
    if (!t || t.tool.kind === 'live' || t.tool.kind === 'none') return;
    const { chuck, tail } = hold!;
    const on = [...(chuck ? [['chuck', chuck] as const] : []), ...(tail && !tail.away?.[i] ? [['tail', tail] as const] : [])];
    if (!on.length) return;
    const shape = this.shapeOf(t);
    const most = on.map(() => ({ edge: -Infinity, holder: -Infinity }));
    this.along(i, t, 1, (z0, x0, z1, x1) => {
      on.forEach(([name, where], k) => {
        const got = holdAt(shape, where, name === 'tail', stock.outer, z0, x0, z1, x1);
        most[k] = { edge: Math.max(most[k]!.edge, got.edge), holder: Math.max(most[k]!.holder, got.holder) };
      });
    });
    on.forEach(([name], k) => {
      const { edge, holder } = most[k]!;
      if (Math.max(edge, holder) > tol) this.facts.holds!.push({ move: i, on: name, part: edge > tol ? 'edge' : 'holder', depth: edge > tol ? edge : holder });
    });
  }
  private readonly shapes = new Map<Ready, HoldTool>();
  private shapeOf(t: Ready): HoldTool {
    let s = this.shapes.get(t);
    if (!s) this.shapes.set(t, (s = shapeOf(t, this.corner(t.tool))));
    return s;
  }

  /** 홈 날의 귀 반지름: 폭의 반까지 */
  private corner(t: TurnTool): number {
    return Math.min(t.r, t.size / 2);
  }

  /** 노즈의 중심이 곧게 가는 선분 하나 */
  private line(i: number, t: Ready, rapid: boolean, z0: number, x0: number, z1: number, x1: number, speed: number, fresh: boolean): void {
    const len = Math.hypot(z1 - z0, x1 - x0);
    this.low = t.tx > 0 ? -Math.max(x0, x1) : Math.min(x0, x1);
    this.away = t.tx > 0 ? x1 < x0 : x1 > x0;
    if (rapid) {
      const chip = this.sweep(t, z0, x0, z1, x1, SKIN_RAPID);
      if (!fresh) return;
      let depth = 0;
      const across = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      const gone = chip.from >= this.parted;
      if (chip.area > 0 && !gone) depth = (across ? chip.thick : Math.min(chip.thick, chip.span)) + this.input.tol;
      if (this.stab > 0) depth = Math.max(depth, this.stab + this.input.tol);
      // 겹친 두께가 셈의 끝자리뿐이면 막 깎은 겉을 따라 나오는 것이다(647차)
      if (depth > this.input.tol + 1e-9) this.hit(i, 'rapid', depth, this.loose(t, Math.min(z0, z1), t.tx > 0 ? Math.max(x0, x1) : Math.min(x0, x1)));
      if (!gone) this.facts.volume += chip.volume;
      this.barred(i, t, Math.min(z0, z1), Math.min(x0, x1));
      return;
    }
    const skin = Math.abs(z1 - z0) <= FACING * Math.abs(x1 - x0) ? SKIN_FACE : SKIN_CUT;
    if (!fresh) {
      this.sweep(t, z0, x0, z1, x1, skin);
      return;
    }
    if (this.input.plain) {
      const chip = this.sweep(t, z0, x0, z1, x1, skin);
      if (chip.area > 0 && chip.from >= this.parted) this.hit(i, 'late', chip.thick);
      else this.facts.volume += chip.volume;
      return this.severed(i);
    }
    // 길게 적은 이동도 잘게 적은 이동과 같은 창에 담기게 나눈다
    const size = Math.max(WINDOW * this.mm, 2 * t.tool.r);
    const n = Math.max(1, Math.min(256, Math.ceil(len / size - 1e-9)));
    const across = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const { kind } = t.tool;
    const way = kind === 'drill' || (kind === 'groove' && across) || (kind === 'face' && !across) ? 2 : across ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const [f, g] = [k / n, (k + 1) / n];
      const [az, ax, bz, bx] = [z0 + (z1 - z0) * f, x0 + (x1 - x0) * f, z0 + (z1 - z0) * g, x0 + (x1 - x0) * g];
      const chip = noChip();
      const fine: number[] = [];
      // 앞에 계단이 있으면 잘게 나눠 절입을 잰다(합은 한 번에 쓸고 간 것과 같다)
      const parts = way < 2 && len / n > FINE * this.mm + 1e-9 && this.uneven(t, across, az, ax, bz, bx) ? Math.ceil(len / n / (FINE * this.mm) - 1e-6) : 1;
      for (let q = 0; q < parts; q++) {
        const [c, d] = [q / parts, (q + 1) / parts];
        const bit = this.sweep(t, az + (bz - az) * c, ax + (bx - ax) * c, az + (bz - az) * d, ax + (bx - ax) * d, skin);
        fine.push(len / n / parts, bit.area, this.rawOf(bit, skin));
        chip.area += bit.area;
        chip.raw += bit.raw;
        chip.volume += bit.volume;
        chip.span += bit.span;
        chip.thick = Math.max(chip.thick, bit.thick);
        chip.from = Math.min(chip.from, bit.from);
        chip.to = Math.max(chip.to, bit.to);
      }
      if (chip.from < this.parted || !(chip.area > 0)) this.held(i, fine);
      else this.tail = [];
      // 거의 없앤 것이 없으면(다시 지난 원호를 달리 나눈 처짐) 깎은 것이 아니다
      const sec = speed > 0 ? (len / n / speed) * 60 : 0;
      if (Math.min(chip.thick, chip.span) > SKIM_AIR * this.mm) this.air.cut(len / n, sec);
      else this.air.clear({ move: i, at: this.gone, len: len / n, sec, a: [az, ax, 0], b: [bz, bx, 0] });
      this.gone += len / n;
      if (Math.min(chip.thick, chip.span) > SKIM_AIR * this.mm && chip.from < this.parted) {
        this.speeds(i, t, ax, bx, sec);
        this.facts.bites?.rows.push(i, chip.volume, chip.area, len / n, Math.abs((ax + bx) / 2 - (kind === 'groove' ? -t.tx * this.corner(t.tool) : this.shift[1])), kind === 'drill' ? 3 : way);
        const [dz, dx] = this.shift;
        this.facts.bites?.path.push(t.flip * (ax - dx), az - dz, t.flip * (bx - dx), bz - dz);
      }
      this.measure(i, chip, len / n, speed, size);
      if (chip.from < this.parted || !(chip.area > 0)) this.spots.add(i, this.input.moves.tool[i]!, way, this.input.feed[i]!, len / n, size, chip.area, this.rawOf(chip, skin), bz - this.shift[0], Math.abs(bx - this.shift[1]), fine);
    }
    this.barred(i, t, Math.min(z0, z1), Math.min(x0, x1));
    this.severed(i);
  }

  /** 방금 깎은 것이 봉을 끊었으면 그 자리를 적는다 */
  private severed(i: number): void {
    if (this.solid.bare && this.parted === FAR) {
      const gap = this.solid.gap();
      if (gap) {
        this.parted = gap[1];
        this.facts.parted = { move: i, z: gap[0] };
      }
    }
    this.solid.bare = false;
  }

  /** 걷어 낸 단면 가운데 처음 소재의 겉에서부터인 것 */
  private rawOf(chip: Chip, skin: number): number {
    return skin === SKIN_FACE ? (chip.to >= this.input.stock.front - 1e-9 ? chip.area : 0) : chip.raw;
  }

  /** 616차: 나아가는 쪽에 놓인 살이 고르지 않은가(앞 가공의 층이 남긴 계단). 축을 따라가면 노즈 앞의 살이 토막 하나인지, 앞면을 따라가면 날의 몸 쪽에 놓인 살이 반지름 전부에 걸치는지 본다 */
  private uneven(t: Ready, across: boolean, z0: number, x0: number, z1: number, x1: number): boolean {
    const { tool, tz } = t;
    const r = tool.kind === 'turn' ? tool.r : this.corner(tool);
    const wide = tool.kind === 'groove' ? tool.size - 2 * r : 0;
    if (!across) {
      const on = z1 < z0 ? -r : r + wide;
      return this.solid.find(Math.min(z0, z1) + on + 1e-9).z1 < Math.max(z0, z1) + on - 1e-9;
    }
    const [lo, hi] = [Math.max(0, Math.min(x0, x1) - r), Math.max(x0, x1)];
    const right = tz <= 0;
    for (let q: Slab | null = this.solid.find(right ? z0 - r + 1e-9 : z0 + r - 1e-9); q; q = right ? q.next : q.prev) {
      let some = false;
      for (let k = 0; k < q.iv.length; k += 4) {
        const [a, b] = [Math.max(q.iv[k]!, q.iv[k + 1]!), Math.min(q.iv[k + 2]!, q.iv[k + 3]!)];
        if (Math.min(b, hi) - Math.max(a, lo) <= 1e-9) continue;
        if (a > lo + 1e-9 || b < hi - 1e-9) return true;
        some = true;
      }
      if (!some) return false;
    }
    return false;
  }

  /** 떨어져 나간 쪽의 사본: 그쪽을 더 깎는 이동을 가리는 데만 쓴다 */
  private ghost: TurnSolid | null = null;
  /** 지금 가는 선분(나눠 깎는 토막이 아니라 통째)에서 노즈 가운데의 가장 낮은 높이(안지름 날은 반지름의 부호를 바꿔) */
  private low = 0;
  /** 그 선분이 몸에서 멀어지며 가는가 */
  private away = false;
  /** 지금의 이동까지 X로만 곧게 이어 온 길이(enough를 넘으면 그만 센다) */
  private facedBy(enough: number): number {
    const { kind, points: p, arc } = this.input.moves;
    let run = 0;
    for (let i = this.at.move; i >= 0 && run < enough; i--) {
      const [dx, dz] = [p[i * 3 + 3]! - p[i * 3]!, p[i * 3 + 5]! - p[i * 3 + 2]!];
      const [now, was] = [p[this.at.move * 3 + 3]! - p[this.at.move * 3]!, Math.abs(dx)];
      if (kind[i] === MOVE_RAPID || arc[i]! >= 0 || !(dx * now > 0) || Math.abs(dz) > FACING * was) break;
      run += was;
    }
    return run;
  }
  /** 뾰족한 날이 곧장 옆으로 들어간 깊이(폭이 0이라 없애는 데가 없다). 들어간 길로 물러나는 것은 앞의 이동이 이미 말한 자리다 */
  private stab = 0;

  /** 날이 쓸고 간 자리를 없앤다 */
  private sweep(t: Ready, z0: number, x0: number, z1: number, x1: number, skin: number): Chip {
    const { tool, tx, tz } = t;
    const chip = noChip();
    const tol = TOL * this.mm;
    const rapid = skin === SKIN_RAPID;
    // 급속은 tol보다 깊은 데만: 겉을 스치는 급속이 셈의 끝자리로 닿았다고 하지 않게
    const lift = rapid ? this.input.tol : 0;
    this.stab = 0;
    const beside = tool.kind === 'drill' && (Math.abs(x0) > 1e-6 || Math.abs(x1) > 1e-6);
    if (tool.kind === 'drill' && !beside) {
      const tip = Math.min(z0, z1);
      const k = Math.tan((tool.angle * Math.PI) / 360);
      const top = tool.size / 2 - lift;
      this.off({ z: [tip + lift, tip + lift + top / k, FAR], a: [-FAR, -FAR, -FAR], b: [0, top, top] }, skin, chip);
    } else if (tool.kind === 'face' || beside) {
      // 축을 벗어나 옮겨 가는 드릴은 지름만 한 막대로 본다
      const r = beside ? 0 : this.corner(tool);
      const f = tool.size - 2 * r;
      const o = beside ? tool.size / 2 : 0;
      const [v, h] = lowerChain([[x0 - o, z0], [x0 - o + f, z0], [x1 - o, z1], [x1 - o + f, z1]]);
      const [px, pz] = under(v, h, r, tol);
      this.off(ahead(px, pz.map((z) => z + lift)), skin, chip);
    } else {
      // 안쪽을 향한 날은 반지름의 부호를 바꿔 같은 셈으로
      const s = tx > 0 ? -1 : 1;
      const r = tool.kind === 'groove' ? this.corner(tool) : tool.r;
      const f = tool.kind === 'groove' ? tool.size - 2 * r : 0;
      const [v, h] = lowerChain(f > 0 ? [[z0, s * x0], [z0 + f, s * x0], [z1, s * x1], [z1 + f, s * x1]] : [[z0, s * x0], [z1, s * x1]]);
      const [pz, px] = under(v, h, r, tol);
      const edge = px.map((x) => s * (x + lift));
      // 소재의 바깥을 지나는 안지름 공구: 바가 어디까지 뻗는지 모르므로 날(지름을 적었으면 바까지)만 본다
      const out = s < 0 && Math.min(x0, x1) - r >= this.input.stock.outer;
      const far = out ? edge.map((x) => x - Math.max(2 * r, tool.bar)) : px.map(() => s * FAR);
      if (pz[pz.length - 1]! > pz[0]!) this.off(s > 0 ? { z: pz, a: edge, b: far } : { z: pz, a: far, b: edge }, skin, chip);
      if (tool.kind === 'turn' && (rapid ? s * (x1 - x0) < 0 : tz) && Math.abs(x1 - x0) > 1e-9 && Math.abs(z1 - z0) <= FACING * Math.abs(x1 - x0)) this.flank(t, r, tz > 0 ? Math.min(z0, z1) : Math.max(z0, z1), Math.min(s * x0, s * x1) - r, Math.max(s * x0, s * x1), s, skin, chip);
    }
    return chip;
  }

  private off(c: { z: number[]; a: number[]; b: number[] }, skin: number, chip: Chip): void {
    // 떨어져 나간 쪽은 더 깎지 않는다(적기만 한다)
    if (c.z[c.z.length - 1]! > this.parted) {
      if (c.z[0]! >= this.parted) {
        (this.ghost ??= this.solid.copy()).carve(c, skin, chip);
        return;
      }
      let k = 0;
      while (c.z[k + 1]! < this.parted) k++;
      const t = (this.parted - c.z[k]!) / (c.z[k + 1]! - c.z[k]!);
      const cut = (v: number[]): number[] => [...v.slice(0, k + 1), v[k]! === v[k + 1]! ? v[k]! : v[k]! + (v[k + 1]! - v[k]!) * t];
      c = { z: [...c.z.slice(0, k + 1), this.parted], a: cut(c.a), b: cut(c.b) };
    }
    this.solid.carve(c, skin, chip);
  }

  /**
   * X로만 가며 앞면을 깎을 때, 날의 몸이 있는 쪽에 남은 살(노즈의 지름보다 두꺼운 여유)도 함께 없앤다: 옆날이 깎는 몫이다.
   * 651차: 몸에서 멀어지며 가거나 노즈의 반지름보다 짧게 안으로 간 것은, 몸 쪽의 살이 그 선분에서 노즈 가운데의 가장 낮은 높이보다 높을 때만 앞면을 깎는 것으로 본다. 들어간 데의 바닥에서 벽을 따라 나오거나, 짧은 선으로 적은 비탈을 내려가다 반올림으로 Z가 그대로인 한 걸음은 앞의 비탈을 깎지 않는다(전에는 비탈이 통째로 없어졌다).
   * 처음 소재나 앞면을 깎던 살은 FLANK까지 이어서 없애고, 축을 따라 깎은 겉이 있는 살은 다 깎은 모양일 수 있으므로 거기서 멈춘다(그 반지름에 살이 없는 데까지 SKIM 안이면 함께 없앤다)
   */
  private flank(t: Ready, r: number, z: number, lo: number, hi: number, s: 1 | -1, skin: number, chip: Chip): void {
    const right = t.tz < 0;
    if (z >= this.parted) return;
    const [a, b] = s > 0 ? [lo, hi] : [-hi, -lo];
    if (skin === SKIN_RAPID) {
      // 어느 쪽에 몸이 있는지 모르면(앞뒤로 곧은 날) 두 쪽 모두에 살이 있을 때만
      const deep = (side: -1 | 1): number => this.solid.solidAt(z, side, Math.max(0, a + this.input.tol), b);
      this.stab = t.tz ? deep(right ? 1 : -1) : Math.min(deep(1), deep(-1));
      return;
    }
    if (b - Math.max(0, a) <= 1e-9) return;
    // 노즈의 원이 지나간 데의 끝에서부터 본다(그 안쪽은 원이 이미 비웠다)
    const edge = right ? z + r : z - r;
    const far = (v: number): number => Math.abs(v - edge);
    let raw = edge;
    let end = edge;
    let open = false;
    for (let q: Slab | null = this.solid.find(right ? edge + 1e-9 : edge - 1e-9); ; q = right ? q.next : q.prev) {
      // 소재의 끝을 지났으면 열린 데다
      open = !q;
      if (!q) break;
      const to = right ? q.z1 : q.z0;
      if (right ? to - edge <= 1e-9 : edge - to <= 1e-9) continue;
      open = true;
      let mine = true;
      if (end === edge) {
        const near = right ? 0 : 1;
        const top = q.iv.length ? (s > 0 ? q.iv[q.iv.length - 2 + near]! : -q.iv[near]!) : -Infinity;
        // 안으로 가며 앞면을 층층이 깎을 때 가운데 남은 기둥의 잔 턱은 전처럼 함께 걷는다
        if (top <= this.low + 1e-6 && (this.away || this.facedBy(r) < r)) return;
      }
      for (let k = 0; k < q.iv.length; k += 4) {
        if (Math.min(b, Math.max(q.iv[k + 2]!, q.iv[k + 3]!)) - Math.max(a, 0, Math.min(q.iv[k]!, q.iv[k + 1]!)) <= 1e-6) continue;
        open = false;
        // 바깥지름 날이면 바깥 겉, 안지름 날이면 안의 겉
        if (q.skin[k / 2 + (s > 0 ? 1 : 0)] === SKIN_CUT) mine = false;
      }
      if (open) break;
      if (mine && raw === end) raw = to;
      end = to;
      if (far(end) - far(raw) > SKIM * this.mm || far(raw) > FLANK * this.mm) break;
    }
    // 처음 소재가 FLANK 넘게 이어지면 속으로 곧장 들어간 것이다: 앞면을 깎는 것이 아니다
    if (far(raw) > FLANK * this.mm) return;
    if (!open) end = raw;
    if (Math.abs(end - z) <= 1e-9) return;
    const [l, h] = right ? [z, end] : [end, z];
    this.off({ z: [l, h], a: [a, a], b: [b, b] }, skin, chip);
  }

  private hit(move: number, what: TurnHit['what'], depth: number, loose = false): void {
    const { hits } = this.facts;
    const last = hits[hits.length - 1];
    if (last && last.move === move && last.what === what) {
      last.depth = Math.max(last.depth, depth);
      if (!loose) delete last.loose;
    } else hits.push({ move, what, depth, ...(loose ? { loose: true as const } : {}) });
  }

  /**
   * 안지름 바가 반대편 벽에 닿나: 바는 날 끝에서 축 쪽으로 제 지름만큼 있고, 끝에서 앞면까지 뻗어 있다. 날 끝이 축에 가까울수록 바가 반대편으로 많이 나간다.
   * 바의 지름을 적은 공구의 이동마다 그 앞의 토막 수만큼 본다
   */
  private barred(i: number, t: Ready, z: number, x: number): void {
    const { bar, r, kind } = t.tool;
    if (!(bar > 0) || t.tx <= 0 || kind === 'drill' || kind === 'none') return;
    const across = bar - (x + r);
    if (across <= 0) return;
    let most = 0;
    for (let q: Slab | null = this.solid.find(z - r + 1e-6); q; q = q.next) if (q.iv.length && q.z1 > z - r + 1e-6) most = Math.max(most, across - Math.min(q.iv[0]!, q.iv[1]!));
    if (most > this.input.tol) this.hit(i, 'bar', most);
  }

  /** 617차: 잔 토막들(turn-spots.ts add의 fine과 같은 꼴)을 길의 끝에 잇고, HOLD만큼 이어진 데의 가장 얕은 값을 그 자리의 절입으로 본다 */
  private held(move: number, fine: readonly number[]): void {
    const { tail, mm } = this;
    for (let k = 0; k < fine.length; k += 3) {
      const last = tail[tail.length - 1];
      if (last && last.len < FINE * mm - 1e-9) [last.len, last.area] = [last.len + fine[k]!, last.area + fine[k + 1]!];
      else tail.push({ len: fine[k]!, area: fine[k + 1]!, move });
      let all = tail.reduce((n, x) => n + x.len, 0);
      while (all - tail[0]!.len >= HOLD * mm - 1e-9) all -= tail.shift()!.len;
      if (all < HOLD * mm - 1e-9) continue;
      const depth = tail.reduce((n, x) => Math.min(n, x.area / x.len), Infinity);
      if (depth > this.deep.depth) this.deep = { depth, move: tail[0]!.move };
    }
  }

  /** 619차: 살을 걷어 낸 토막 하나의 절삭 속도. 날 끝의 X에서(축 위의 드릴은 제 지름에서) */
  private speeds(i: number, { tool, tx }: Ready, x0: number, x1: number, sec: number): void {
    const { spins, stock } = this.input;
    if (!spins) return;
    const off = tool.kind === 'groove' ? -tx * this.corner(tool) : this.shift[1];
    const [a, b] = tool.kind === 'drill' ? [tool.size / 2, tool.size / 2] : [x0, x1].map((x) => Math.min(stock.outer, Math.abs(x - off)));
    const inch = this.mm !== 1;
    const [spin, css, cap] = [spins.spin[i]!, spins.css[i]!, spins.cap[i]! || CAP];
    const at = (r: number): number => (css ? Math.min(css, surface(2 * r, cap, inch)) : surface(2 * r, spin, inch));
    const [u, v] = [at(a!), at(b!)];
    this.bits.push({ move: i, sec, mid: at((a! + b!) / 2), high: Math.max(u, v), low: Math.min(u, v) });
  }

  /** 619차: 이 가공의 절삭 조건 */
  private cutOf(drill: boolean): CutRow {
    const { spins, feed, speed } = this.input;
    const { bits, rows } = this;
    const by = new Map<string, { bits: number[]; rows: number[] }>();
    const same = new CondKeys();
    const revOf = (i: number): number => Math.max(0, feed[i]!);
    const of = (i: number): { bits: number[]; rows: number[] } => {
      const key = `${spins!.css[i] ? `S${spins!.css[i]} ${spins!.cap[i]}` : ''} ${same.of(spins!.css[i] ? 0 : spins!.spin[i]!, revOf(i) || speed[i]!)}`;
      let k = by.get(key);
      if (!k) by.set(key, (k = { bits: [], rows: [] }));
      return k;
    };
    bits.forEach((b, n) => of(b.move).bits.push(n));
    rows.forEach((r, n) => of(r.move).rows.push(n));
    const vc = (list: readonly number[]): Gauge | null => {
      const g = gauge(list, (n) => bits[n]!.mid, (n) => bits[n]!.sec, (n) => bits[n]!.move);
      if (g) for (const n of list) if (bits[n]!.high > g.high * (1 + 1e-9)) [g.high, g.at] = [bits[n]!.high, bits[n]!.move];
      return g;
    };
    const ap = (list: readonly number[]): Gauge | null => (drill ? null : gauge(list, (n) => rows[n]!.depth, (n) => rows[n]!.min * 60, (n) => rows[n]!.move));
    const conds = [...by.values()].flatMap((k): CutCond[] => {
      if (!k.bits.length) return [];
      const { move } = bits[k.bits[0]!]!;
      const [css, spin] = [spins!.css[move]!, spins!.spin[move]!];
      const slow = k.bits.reduce((a, n) => (bits[n]!.low < bits[a]!.low * (1 - 1e-9) ? n : a), k.bits[0]!);
      return [
        {
          spin: css ? 0 : spin,
          ...(css ? { css: { speed: css, cap: spins!.cap[move]!, low: bits[slow]!.low, at: bits[slow]!.move } } : {}),
          feed: css ? 0 : speed[move]!,
          rev: revOf(move),
          sec: k.bits.reduce((n, b) => n + bits[b]!.sec, 0),
          move,
          vc: vc(k.bits),
          ap: ap(k.rows),
          ae: null,
        },
      ];
    });
    conds.sort((a, b) => b.sec - a.sec || a.move - b.move);
    return { vc: vc(bits.map((_, n) => n)), ap: ap(rows.map((_, n) => n)), ae: null, dia: null, thin: null, sec: conds.reduce((n, c) => n + c.sec, 0), conds };
  }

  /** 걷어 낸 것을 창에 모은다 */
  private measure(i: number, chip: Chip, len: number, speed: number, size: number): void {
    if (chip.area > 0 && chip.from >= this.parted) return this.hit(i, 'late', chip.thick);
    this.facts.volume += chip.volume;
    const w = this.win;
    if (w.size && w.size !== size) this.flush();
    w.size = size;
    w.area += chip.area;
    w.volume += chip.volume;
    w.len += len;
    w.min += speed > 0 ? len / speed : NaN;
    if (chip.area > w.top) {
      w.top = chip.area;
      w.move = i;
    }
    if (w.len >= size) this.flush();
  }

  /** 창 하나를 가공에 적는다. 길이 끊겨 창보다 짧으면 창만큼 나아간 것으로 나눈다 */
  private flush(): void {
    const w = this.win;
    if (w.volume > 0 && this.job >= 0) {
      const { facts, input } = this;
      const start = input.jobs[this.job]!;
      let job = facts.jobs[facts.jobs.length - 1];
      if (!job || job.move < start) facts.jobs.push((job = { move: w.move, tool: input.moves.tool[w.move]!, volume: 0, depth: 0, depthAt: w.move, usual: null, peak: null, peakAt: w.move, minutes: 0 }));
      const len = Math.max(w.len, w.size);
      const depth = w.area / len;
      job.volume += w.volume;
      if (depth > job.depth) [job.depth, job.depthAt] = [depth, w.move];
      if (this.deep.depth > job.depth) [job.depth, job.depthAt] = [this.deep.depth, this.deep.move];
      if (Number.isFinite(w.min) && w.min > 0) {
        const min = (w.min * len) / w.len;
        const rate = w.volume / min;
        this.rows.push({ rate, min: w.min, depth, move: w.move });
        if (rate > (job.peak ?? 0)) [job.peak, job.peakAt] = [rate, w.move];
      }
    }
    this.win = { area: 0, volume: 0, len: 0, min: 0, move: -1, top: 0, size: 0 };
  }

  private endJob(): void {
    this.flush();
    const job = this.facts.jobs[this.facts.jobs.length - 1];
    if (job && job.usual === null && this.rows.length) {
      const list = this.rows.filter((r) => r.rate >= SCRAP * job.peak!).sort((a, b) => a.rate - b.rate);
      const all = list.reduce((n, r) => n + r.min, 0);
      let sum = 0;
      for (const r of list) {
        sum += r.min;
        job.usual = r.rate;
        if (sum * 2 >= all) break;
      }
      job.minutes = this.rows.reduce((n, r) => n + r.min, 0);
    }
    if (job && this.bits.length) {
      job.cut = this.cutOf(this.ready.get(job.tool)?.tool.kind === 'drill');
      const { ap } = job.cut;
      // 표의 「가장 깊은 절입」과 같은 값을 적는다
      if (ap && job.depth > ap.high) [ap.high, ap.at] = [job.depth, job.depthAt];
    }
    this.bits = [];
    this.rows = [];
    this.tail = [];
    this.deep = { depth: 0, move: -1 };
    if (this.known === this.count) this.job = -1;
  }
}

/** 634차: 노즈의 중심(along이 주는 자리)에서 본 공구의 꼴. corner = 홈 날의 귀 반지름 */
function shapeOf({ tool, tz, tx }: Ready, corner: number): HoldTool {
  const { kind, size, bar } = tool;
  const wide = tool.wide ?? 0;
  if (kind === 'drill') return { out: false, r: 0, wide: 0, holder: null, span: [-size / 2, size / 2] };
  if (kind === 'face') return { out: false, r: corner, wide: 0, holder: null, span: [-corner, size - corner] };
  const r = kind === 'groove' ? corner : tool.r;
  const f = kind === 'groove' ? size - 2 * r : 0;
  if (tx > 0) return { out: false, r, wide: f, holder: null, span: [r - Math.max(2 * r, bar), r] };
  // 향한 쪽의 옆은 날과 나란하고, 홀더는 그 반대로 뻗는다. 홈 날과 곧은 날은 어느 쪽인지 몰라 두 쪽으로 똑같이 본다
  const mid = f / 2;
  const holder: [number, number] = kind === 'groove' || !tz ? [mid - wide / 2, mid + wide / 2] : tz < 0 ? [0, wide - r] : [r - wide, 0];
  return { out: true, r, wide: f, holder: wide > f + 2 * r ? holder : null, span: [0, 0] };
}

/** 앞(Z+)으로 열린 데: 아랫선 z(x)(아래로 볼록)를 z마다의 반지름 구간으로 뒤집는다 */
function ahead(x: readonly number[], z: readonly number[]): { z: number[]; a: number[]; b: number[] } {
  let low = 0;
  for (let k = 1; k < z.length; k++) if (z[k]! < z[low]!) low = k;
  let flat = low;
  while (flat + 1 < z.length && z[flat + 1]! <= z[low]! + 1e-12) flat++;
  const at = (up: 1 | -1, from: number, v: number): number => {
    let k = from;
    while (k + up >= 0 && k + up < z.length && z[k + up]! <= v) k += up;
    const n = k + up;
    if (n < 0 || n >= z.length || z[n]! <= z[k]!) return x[k]!;
    return x[k]! + ((x[n]! - x[k]!) * (v - z[k]!)) / (z[n]! - z[k]!);
  };
  const nodes = [...new Set(z)].sort((p, q) => p - q);
  nodes.push(FAR);
  return { z: nodes, a: nodes.map((v) => at(-1, low, v)), b: nodes.map((v) => at(1, flat, v)) };
}
