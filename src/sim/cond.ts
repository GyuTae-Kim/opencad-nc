/**
 * 619차: 절삭 조건 — 한 가공 안에서 같은 회전수와 이송으로 깎은 것끼리(CutCond) 모아 절삭 속도 · 절입 · 칩이 얇아지는 몫을 재고, 사용자가 넣은 한계와 견준다(순수 셈).
 * 앱이 권하는 값은 없다: 공구와 재질의 값은 파일에 없다.
 *
 * | 값 | 셈 |
 * |---|---|
 * | 절삭 속도 | π × 지름 × 회전수. 볼 · 불 노즈 · 원뿔 끝은 살에 닿은 가장 높은 데의 지름. 선반은 날 끝의 X이고, 주속 일정이면 적은 주속(최고 회전수에 걸리면 그 회전수의 것) |
 * | 날 하나의 이송 | 분당 이송 ÷ (회전수 × 날 수). 날 수를 모르면 비운다 |
 * | 칩의 가장 두꺼운 데 | 날 하나의 이송 × thinAt: 지름의 반보다 좁게 물리면 2√(a(1 − a)) (a = 옆 방향 절입 ÷ 닿은 지름), 둥근 날의 아래쪽이나 원뿔이면 날이 기운 만큼 더 |
 *
 * 셈은 Sandvik Coromant의 「Milling formulas and definitions」(읽음): vc = π · Dcap · n / 1000, 볼의 Dcap = √(D² − (D − 2ap)²), 옆으로 깎으면 fz = D · hex / √(Dcap² − (Dcap − 2ae)²).
 * 거기의 ap 자리에 앱은 「끝에서 살에 닿은 가장 높은 데까지」를 쓴다: 평평한 데서는 절입과 같고, 기운 면을 훑을 때는 절입이 얕아도 볼의 옆이 닿아 지름이 크다.
 */
import type { PreparedTool } from './tool';

/** 깎은 시간의 가운뎃값과 가장 큰 값, 그 이동 */
export interface Gauge {
  usual: number;
  high: number;
  at: number;
}
interface CutGauges {
  /** 절삭 속도(m/분, 인치면 ft/분) */
  vc: Gauge | null;
  /** 축 방향 절입(선반은 절입, 곧장 내려가면 깊이) */
  ap: Gauge | null;
  /** 옆 방향 절입(선반과 곧장 내려가는 것은 없음) */
  ae: Gauge | null;
}
export interface CutCond extends CutGauges {
  /** 회전수(0 = 모름). 주속 일정이면 0 */
  spin: number;
  /** 선반의 주속 일정: 적은 주속과 최고 회전수(적지 않았으면 0), 깎은 데 가운데 가장 느린 속도와 그 이동 */
  css?: { speed: number; cap: number; low: number; at: number };
  /** 분당 이송(0 = 모름. 주속 일정이면 회전수가 바뀌므로 0) */
  feed: number;
  /** 한 바퀴에 나아가는 거리(0 = 모름) */
  rev: number;
  /** 깎은 시간(초)과 처음 깎은 이동 */
  sec: number;
  move: number;
  /** 620차: 안쪽 원호의 벽에 닿은 날 끝이 공구의 중심보다 빠른 몫(1.1배부터, 가장 큰 것)과 그 이동. 칩의 두께는 바꾸지 않는다: 원호에서도 중심의 이송 × sin(물린 각)이고, 옆 방향 절입(단면 ÷ 중심의 길)에 그 각이 이미 들어 있다 */
  brim?: { times: number; at: number };
  /** 소재에 닿아 지나지만 칸보다 얇아 절입을 재지 못한 것 */
  faint?: true;
}
/** 가공 하나 */
export interface CutRow extends CutGauges {
  /** 살에 닿은 지름과, 칩이 얇아지는 몫(1 = 날 하나의 이송 그대로) */
  dia: Gauge | null;
  thin: Gauge | null;
  sec: number;
  /** 오래 깎은 것부터 */
  conds: CutCond[];
}

/** 끝에서 high만큼 위까지의 날 가운데 가장 굵은 지름 */
export function diaAt(t: PreparedTool, high: number): number {
  const round = (r: number): number => (high < r ? Math.sqrt(Math.max(0, high * (2 * r - high))) : r);
  switch (t.code) {
    case 1:
      return 2 * round(t.r);
    case 2:
      return 2 * (t.flat + round(t.rc));
    case 3:
      return 2 * Math.min(t.r, t.flat + high / t.slope);
    default:
      return 2 * t.r;
  }
}

/** 날 하나의 이송에 견준 칩의 가장 두꺼운 데. high = 살에 닿은 가장 높은 데, ae = 옆 방향 절입(0 = 모름이거나 온 폭) */
export function thinAt(t: PreparedTool, high: number, ae: number): number {
  const r = t.code === 2 ? t.rc : t.r;
  const lean = t.code === 3 ? (high < (t.r - t.flat) * t.slope ? 1 / Math.hypot(1, t.slope) : 1) : t.code && high < r ? Math.sqrt(Math.max(0, high * (2 * r - high))) / r : 1;
  const a = ae / Math.max(1e-12, diaAt(t, high));
  return lean * (a > 0 && a < 0.5 ? 2 * Math.sqrt(a * (1 - a)) : 1);
}

/** 지름과 회전수 → 절삭 속도 */
export const surface = (dia: number, spin: number, inch: boolean): number => (Math.PI * dia * spin) / (inch ? 12 : 1000);

/** 이보다 많으면 줄 세우지 않고 1%마다의 갈래에 모은다 */
const FEW = 2048;
/** list의 줄마다 값(양수만)과 시간으로 */
export function gauge(list: readonly number[], value: (i: number) => number, sec: (i: number) => number, move: (i: number) => number): Gauge | null {
  let high = 0;
  let at = -1;
  let all = 0;
  const on: [number, number][] = [];
  const bins = list.length > FEW ? new Float64Array(8192) : null;
  for (const i of list) {
    const v = value(i);
    const s = sec(i);
    if (!(v > 0) || !(s > 0)) continue;
    if (v > high * (1 + 1e-9)) [high, at] = [v, move(i)];
    all += s;
    if (bins) {
      const k = 2 * Math.max(0, Math.min(4095, Math.round(2048 + 64 * Math.log2(v))));
      bins[k]! += s;
      bins[k + 1]! += s * v;
    } else on.push([v, s]);
  }
  if (at < 0) return null;
  let got = 0;
  if (bins) {
    for (let k = 0; k < bins.length; k += 2) if ((got += bins[k]!) >= all / 2 && bins[k]!) return { usual: bins[k + 1]! / bins[k]!, high, at };
  }
  on.sort((a, b) => a[0] - b[0]);
  for (const [v, s] of on) if ((got += s) >= all / 2 - 1e-12) return { usual: v, high, at };
  return { usual: high, high, at };
}

/** 이만큼 안에서 다른 이송은 같은 것이다: 역시간(G93)의 이송은 길이에서 셈하므로 좌표를 적은 자리만큼 흔들린다 */
const SAME = 0.002;
/** 회전수와 이송이 같은 것끼리 같은 글을 준다 */
export class CondKeys {
  private readonly by = new Map<string, { feed: number; key: string }>();
  of(spin: number, feed: number): string {
    const s = Number(spin.toPrecision(5));
    if (!(feed > 0)) return `${s} 0`;
    const slot = Math.round(Math.log(feed) / SAME);
    for (const k of [slot, slot - 1, slot + 1]) {
      const had = this.by.get(`${s} ${k}`);
      if (had && Math.abs(had.feed / feed - 1) <= SAME) return had.key;
    }
    const key = `${s} ${feed}`;
    this.by.set(`${s} ${slot}`, { feed, key });
    return key;
  }
}

// ───────────────────────── 한계 ─────────────────────────

type Num = number | null;
type Pair = [Num, Num];
/** 사용자가 넣은 한계. 빈 것은 보지 않는다. 같은 재질이라도 밀링 · 드릴 · 선삭의 값은 서로 다르므로 따로 둔다 */
export interface CutLimit {
  /** 밀링: 절삭 속도(m/분), 날 하나의 이송(mm), 축 방향 · 옆 방향 절입이 지름의 몇 배까지인가 */
  vc: Pair;
  fz: Pair;
  ap: Num;
  ae: Num;
  /** 드릴(선반에서 축 위를 뚫는 것도): 절삭 속도와 한 바퀴의 이송(mm) */
  drillVc: Pair;
  drillFn: Pair;
  /** 선삭: 절삭 속도, 한 바퀴의 이송, 절입(mm) */
  turnVc: Pair;
  turnFn: Pair;
  doc: Num;
}
export type CutWhat = 'vc' | 'fz' | 'fn' | 'ap' | 'ae' | 'doc';
export interface CutBad {
  what: CutWhat;
  /** 0 = 최소보다 작음, 1 = 최대보다 큼 */
  side: 0 | 1;
  /** 문서의 단위로 잰 값과 한계(ap · ae는 지름의 배수) */
  value: number;
  limit: number;
  move: number;
  cond: CutCond;
}
/** 견줄 때 공구와 문서에서 아는 것. dia = 공구의 지름(선반이면 0), drill = 구멍을 뚫는 날, cell = 옆 방향 절입의 어림 */
interface CutFor {
  dia: number;
  teeth: number;
  drill: boolean;
  down: boolean;
  lathe: boolean;
  inch: boolean;
  cell: number;
}

/** 회전수와 이송을 정수로 적어 생기는 만큼은 벗어난 것이 아니다 */
const CLOSE = 0.005;
/** 가공의 이만큼도 깎지 않은 조건은 최소보다 작은지 보지 않는다: 들어가는 길과 귀에서는 일부러 줄인다 */
const SOME = 0.1;

/** 한계를 벗어난 것(가공 안에서 조건마다, 값마다 하나) */
export function cutBads(row: CutRow, limit: CutLimit, on: CutFor): CutBad[] {
  const out: CutBad[] = [];
  const mm = on.inch ? 1 / 25.4 : 1;
  const all = row.conds.reduce((n, c) => n + c.sec, 0);
  for (const cond of row.conds) {
    const main = cond.sec >= SOME * all;
    const test = (what: CutWhat, [min, max]: Pair, unit: number, low: number, high: number, at: number, slack = 0): void => {
      if (max !== null && high - slack > max * unit * (1 + CLOSE)) out.push({ what, side: 1, value: high, limit: max * unit, move: at, cond });
      else if (min !== null && main && low > 0 && low < min * unit * (1 - CLOSE)) out.push({ what, side: 0, value: low, limit: min * unit, move: cond.move, cond });
    };
    const { vc, ap, ae, rev, move } = cond;
    const hole = on.drill && (on.lathe || on.down);
    // 센터 드릴이나 뚫기 시작하는 끝은 지름이 작다: 드릴의 최소는 온 지름의 속도로 본다
    const slow = hole && on.dia > 0 && cond.spin > 0 ? surface(on.dia, cond.spin, on.inch) : (vc?.usual ?? 0);
    if (vc) test('vc', hole ? limit.drillVc : on.lathe ? limit.turnVc : limit.vc, on.inch ? 1 / 0.3048 : 1, slow, vc.high, vc.at);
    if (hole || on.lathe) test('fn', hole ? limit.drillFn : limit.turnFn, mm, rev, rev, move);
    // 날이 옆에 있는 공구로 곧장 내려가는 이송은 일부러 느리다: 큰 쪽만
    else if (on.teeth > 0) test('fz', on.down ? [null, limit.fz[1]] : limit.fz, mm, rev / on.teeth, rev / on.teeth, move);
    if (on.lathe) {
      if (ap) test('doc', [null, limit.doc], mm, 0, ap.high, ap.at);
    } else if (!on.down) {
      if (ap) test('ap', [null, limit.ap], 1, 0, ap.high / on.dia, ap.at);
      if (ae) test('ae', [null, limit.ae], 1, 0, ae.high / on.dia, ae.at, on.cell / on.dia);
    }
  }
  return out;
}

// ───────────────────────── 공구 이름에서 ─────────────────────────

/** 주석이 적은 날 수: 4 FLUTE · 3FL · 4날 · 2 SCHNEIDEN · 4枚刃 · 4刃. 「FL=20」 · 「D=6 FL 20」은 날의 길이라 읽지 않는다 */
export function teethOf(text: string | undefined): number {
  const m = /(?:^|[^\d.=A-Z])(\d{1,2})\s*-?\s*(?:FLUTES?\b|FLTS?\b|FL\b|SCHNEIDEN\b|날(?!\s*(?:길이|장))|枚?刃)(?!\s*[=:]?\s*\d)/i.exec(text ?? '');
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 40 ? n : 0;
}

/** 나사 밀의 이름(깎기 탭의 공구 표 tool.ts와 구멍마다의 공정 점검 holes.ts가 함께 씀) */
export const THREAD_MILL = /THREAD\s*-?\s*MILL|GEWINDEFR|나사\s*(?:밀(?![가-힣])|밀링|엔드밀)|スレッドミル|ねじ切り(?:カッター|フライス)|螺纹铣/i;

/** 658차: 위에서 보이지 않는 데를 깎는 커터의 이름: T홈 커터와 더브테일 커터(660차). T25나 T 25 SLOT MILL은 공구 번호다 */
export const T_SLOT = /(?:^|[^A-Z\d])T[\s-]?(?:SLOT|NUTENFR|홈|슬롯|溝|スロット|型槽|形槽)|DOVE-?TAIL|SCHWALBENSCHWANZ|더브테일|[アあ][リり]溝|燕尾/i;

/** 탭의 이름이 적은 피치(mm). M8X1.25 · M10 P1.5 · 1/4-20 · #10-32 · 3/8-16 UNC. 피치를 적지 않은 M10은 모른다(0) */
export function pitchOf(text: string | undefined): number {
  const t = text ?? '';
  const metric = /(?:^|[^A-Z0-9])MF?\s?\d+(?:[.,]\d+)?\s*(?:[X×*]|P)\s*(\d*[.,]?\d+)/i.exec(t) ?? /(?:PITCH|STEIGUNG|피치)\s*[=:]?\s*(\d*[.,]?\d+)/i.exec(t);
  const p = metric ? Number(metric[1]!.replace(',', '.')) : 0;
  if (p > 0 && p <= 12) return p;
  // 분수나 번호로 적은 크기 뒤의 산 수
  const inch = /(?:#\s?\d{1,2}|(?:^|[^\d./])(?:\d{1,2}\/\d{1,2}|\d{1,2}(?=\s*-\s*\d{1,2}\s*UN)))\s*-\s*(\d{1,2}(?:\.5)?)(?![\d./]|\s*F)/i.exec(t);
  const n = inch ? Number(inch[1]) : 0;
  return n >= 4 && n <= 80 ? 25.4 / n : 0;
}
