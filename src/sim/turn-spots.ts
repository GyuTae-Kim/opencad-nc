/**
 * 615차: 선반에서 보통보다 뚜렷이 많이 깎는 곳 — 절입 × 한 바퀴에 나아가는 거리(칩의 단면)로 가린다(순수 셈 — turn.ts가 이송마다 부른다).
 *
 * 부피율로는 가릴 수 없다: 회전수가 고정이면 앞면을 깎는 부피율이 반지름에 비례해, 고르게 깎는 데가 바깥에서만 몇 배로 나온다. 칩의 단면은 반지름에 달려 있지 않다.
 *
 * **길** = 급속이나 깎지 않는 데로 끊기지 않고 이어 깎은 것. 창(1 mm나 노즈의 지름)마다 절입을 재고, 길마다 가운뎃값을 낸다. 찾는 것은 넷이다:
 *
 * | 꼴 | 견주는 것 |
 * |---|---|
 * | 깎던 길의 한 데서 갑자기 깊어짐(앞 공구가 남긴 턱) | 그 길의 가운뎃값. 같은 공구가 같은 이송으로 다른 길에서 늘 그만큼 깎으면 아니다(G71의 마지막 길이 층의 계단을 걷는 것) |
 * | 층마다 고르던 절입이 한 층에서 커짐(빠뜨린 층) | 앞의 비슷한 길 둘 이상. 그만큼 깎는 길이 전에 있었거나 셋 넘게 이어지면 다른 가공이다(황삭과 다듬기) |
 * | 첫 층만 깊음(소재가 프로그램이 생각한 것보다 큼) | 그 밑을 차례로 깎는 비슷한 층 셋 이상 |
 * | 이송이 FAST배 넘게 빠름(소수점을 빠뜨린 F) | 같은 공구의 느린 길. 절입까지 곱한 값이 뚜렷할 때만 |
 *
 * 헛것을 말하지 않으려고 뺀 것: 앞 공구의 노즈가 안쪽 귀에 남긴 살(corner), EXTRA보다 조금 깊어진 것, 홈 날과 드릴이 곧장 들어가는 절입(날의 폭을 넘을 수 없다).
 * 소재의 크기를 어림했으면 처음 소재의 겉을 깎은 살은 얼마인지 모른다: 그것을 빼고도 뚜렷한 곳만 적고, 나머지는 센다(unsure).
 *
 * 일의 양: 창의 수에 비례하고, 길의 수 × (공구와 이송이 같은 앞의 길) 대신 무리마다 가장 큰 값만 들고 간다. 창은 길이 끝나면 버린다.
 */

/** 보통의 몇 배부터(밀링과 같은 값 — kinds.ts SPOT) */
import { SPOT } from './kinds';

/** 이만큼(mm)은 더 깊어야 한다 */
const EXTRA = 0.2;
/** 비슷한 절입 */
const ALIKE = 1.5;
/** 이송을 잘못 적은 것으로 보는 배수 */
const FAST = 4;
/** 견줄 창의 수 */
const FEW = 3;
/** 길 안에서 깊어진 데는 창 이만큼 이어져야 한다: 턱의 앞면에 남긴 여유와 안쪽 귀는 그보다 짧다 */
const STEP = 2;
/** 616차: 절입을 재는 잔 토막의 길이(mm). 창의 평균은 계단처럼 깊어지는 턱의 절입을 절반까지 얕게 적는다 */
export const FINE = 0.125;
/** 이만큼(mm) 이어져야 절입으로 적는다: 턱의 앞면에 남긴 여유는 그보다 짧다 */
export const HOLD = 0.5;
/** 적은 절입보다 이만큼 넘게 깊은 데가 있으면 「적어도」 */
const MORE = 1.03;
/** 처음 소재의 겉에서 깎은 살이 이보다 적게 섞인 길만 절입을 아는 길로 본다 */
const OVER = 1.08;
/** 거의 깎지 않은 창: 길의 가운뎃값의 이만큼이 안 됨 */
const SCRAP = 0.05;
/** 반지름 1인 노즈가 직각인 귀에 남기는 넓이 */
const CORNER = 1 - Math.PI / 4;

/** 0 축을 따라, 1 앞면을 따라, 2 홈 날 · 드릴이 곧장 들어감 */
type TurnWay = 0 | 1 | 2;

/** 뚜렷이 많이 깎는 곳 하나 */
export interface TurnSpot {
  move: number;
  tool: number;
  /** 칩의 단면이 보통의 몇 배 */
  times: number;
  /** 절입과 보통 절입 */
  depth: number;
  usual: number;
  /** 한 바퀴에 나아가는 거리와 보통 값(회전수를 모르면 분당 이송에 음수 부호) */
  feed: number;
  usualFeed: number;
  /** 그 자리(축 · 반지름) */
  at: [z: number, x: number];
  /** 616차: 이보다 더 깊다(짧은 데서 더 깊어지거나, 어림한 소재의 겉이라 다 재지 못함) */
  least: boolean;
}

/** 뚜렷한데 적지 않은 곳의 수: 소재의 크기를 어림함 · 깎지 않은 공구가 앞에 있음 */
export interface TurnUnsure {
  stock: number;
  skip: number;
}

interface Win {
  way: TurnWay;
  feed: number;
  len: number;
  /** 걷어 낸 단면과, 그 가운데 처음 소재의 겉에서부터인 것 */
  area: number;
  raw: number;
  top: number;
  move: number;
  at: [number, number];
  size: number;
  /** 잔 토막마다 셋: 길이, 걷어 낸 단면, 그 가운데 처음 소재의 겉에서부터인 것 */
  fine: number[];
}

/** 다 깎은 길 하나 */
interface Path {
  move: number;
  tool: number;
  way: TurnWay;
  feed: number;
  /** 절입의 가운뎃값, 처음 소재의 겉을 뺀 것의 가운뎃값, 창의 수 */
  depth: number;
  sure: number;
  n: number;
  /** 가장 많이 깎은 창 */
  peak: TurnSpot;
  z: [number, number];
  /** 이 길에서 갑자기 깊어진 곳들. sure = 처음 소재의 겉을 빼고도 뚜렷함, flat = 창의 평균으로 본 절입(다른 길과 견주는 데 쓴다) */
  jumps: { spot: TurnSpot; sure: number; flat: number }[];
  /** 가장 깊은 데가 축에서 떨어진 거리 */
  x: number;
  late: boolean;
}

const depthOf = (w: Win): number => w.area / Math.max(w.len, w.size);
const sureOf = (w: Win): number => (w.area - w.raw) / Math.max(w.len, w.size);
const alike = (a: number, b: number): boolean => a <= ALIKE * b && b <= ALIKE * a;

/**
 * 창들을 이은 데서 HOLD만큼 이어진 절입 가운데 가장 깊은 것: [절입, 그 창, 가장 깊은 잔 토막]. 잔 토막은 FINE보다 짧지 않으므로(창의 끝만 빼고) 자리마다 몇 개만 본다.
 * skin이 1이면 처음 소재의 겉에서부터인 살을 뺀다
 */
function held(list: readonly Win[], hold: number, skin: 0 | 1): [number, Win, number] {
  const part: [len: number, depth: number, w: Win][] = [];
  for (const w of list) for (let k = 0; k < w.fine.length; k += 3) part.push([w.fine[k]!, Math.max(0, w.fine[k + 1]! - skin * w.fine[k + 2]!) / w.fine[k]!, w]);
  let [best, at, most] = [0, list[0]!, 0];
  part.forEach(([, d, w], i) => {
    most = Math.max(most, d);
    let least = d;
    for (let [j, len] = [i, 0]; j < part.length && least > best; j++) {
      least = Math.min(least, part[j]![1]);
      if ((len += part[j]![0]) >= hold - 1e-9) {
        if (least > best) [best, at] = [least, w];
        break;
      }
    }
  });
  return [best, at, most];
}

/** 길이로 무게를 준 가운뎃값 */
const middle = (list: readonly Win[], of: (w: Win) => number): number => median(list.map((w): [number, number] => [of(w), w.len]));
/** 616차: 같은 것을 잔 토막으로: 짧은 길에서는 가운데의 창이 턱에 걸쳐 보통 절입이 두 배로 나온다 */
const midFine = (list: readonly Win[]): number => median(list.flatMap((w) => w.fine.flatMap((len, k, l): [number, number][] => (k % 3 ? [] : [[l[k + 1]! / len, len]]))));
function median(v: [number, number][]): number {
  v.sort((a, b) => a[0] - b[0]);
  let left = v.reduce((n, x) => n + x[1], 0) / 2;
  for (const [x, len] of v) if ((left -= len) <= 0) return x;
  return v.length ? v[v.length - 1]![0] : 0;
}

export class TurnSpots {
  private win: Win | null = null;
  private wins: Win[] = [];
  private tool = 0;
  /** 이어서 깎지 않은 길이 */
  private idle = 0;
  private readonly paths: Path[] = [];

  /** mm = 문서 단위로 mm 하나, guess = 소재의 크기를 어림함, nose = 가장 큰 노즈 반지름, doubt = 이 이동부터는 깎지 않은 살이 있음(-1이면 없음) */
  constructor(
    private readonly mm: number,
    private readonly guess: boolean,
    private readonly nose: number,
    private readonly doubt: number,
  ) {}

  /** 이송으로 간 토막 하나(창보다 길지 않다). feed = 한 바퀴에 나아간 거리(회전수를 모르면 분당 이송에 음수 부호, 이송도 모르면 0). fine = 잔 토막마다 [길이, 단면, 처음 겉의 단면] */
  add(move: number, tool: number, way: TurnWay, feed: number, len: number, size: number, area: number, raw: number, z: number, x: number, fine: readonly number[]): void {
    if (tool !== this.tool) this.cut();
    this.tool = tool;
    if (!(area > 0)) {
      // 창 하나보다 길게 비면 다른 길이다
      this.idle += len;
      if (this.win) this.win.len += len;
      if (this.idle >= size) this.cut();
      return;
    }
    this.idle = 0;
    const w = this.win;
    if (w && (w.way !== way || w.feed !== feed || w.size !== size)) this.close();
    const cur = (this.win ??= { way, feed, len: 0, area: 0, raw: 0, top: 0, move, at: [z, x], size, fine: [] });
    cur.len += len;
    cur.area += area;
    cur.raw += this.guess ? raw : 0;
    if (area > cur.top) [cur.top, cur.move, cur.at] = [area, move, [z, x]];
    const f = cur.fine;
    for (let k = 0; k < fine.length; k += 3) {
      const e = f.length - 3;
      // 짧은 이동은 FINE이 될 때까지, 고른 데는 하나로 모은다
      const like = (q: 1 | 2): boolean => Math.abs(f[e + q]! * fine[k]! - fine[k + q]! * f[e]!) <= 1e-3 * f[e + 1]! * fine[k]!;
      if (e >= 0 && (f[e]! < FINE * this.mm - 1e-9 || (like(1) && like(2)))) for (let q = 0; q < 3; q++) f[e + q]! += fine[k + q]!;
      else f.push(fine[k]!, fine[k + 1]!, fine[k + 2]!);
    }
    if (cur.len >= size) this.close();
  }

  private close(): void {
    if (this.win) this.wins.push(this.win);
    this.win = null;
  }

  /** 길이 끊김(급속 · 공구 교환 · 빈 데) */
  cut(): void {
    this.close();
    this.idle = 0;
    const { wins, tool } = this;
    if (!wins.length) return;
    this.wins = [];
    const spot = (w: Win, depth: number, usual: number, feed: number, least = false): TurnSpot => ({ move: w.move, tool, times: (depth * Math.abs(w.feed)) / Math.max(1e-12, usual * Math.abs(feed)), depth, usual, feed: w.feed, usualFeed: feed, at: w.at, least });
    // 갈래마다: 곧장 들어가는 것은 늘 날의 폭이라 이송만 본다
    for (const part of [wins.filter((w) => w.way < 2), wins.filter((w) => w.way === 2)]) {
      if (!part.length) continue;
      const straight = part[0]!.way === 2;
      const top = part.reduce((n, w) => Math.max(n, depthOf(w)), 0);
      const least = Math.max(1e-4 * this.mm, SCRAP * middle(part, depthOf));
      const real = part.filter((w) => depthOf(w) > least);
      if (!real.length) continue;
      const ways = ([0, 1] as const).map((k) => real.filter((w) => w.way === k)).filter((l) => l.length);
      // 축을 따라서와 앞면을 따라서는 여유가 달라도 된다: 큰 쪽에 견준다
      const usual = straight ? top : ways.reduce((n, l) => Math.max(n, l.length >= FEW ? middle(l, depthOf) : 0), 0) || middle(real, depthOf);
      const told = straight ? top : Math.min(usual, ways.reduce((n, l) => Math.max(n, l.length >= FEW ? midFine(l) : 0), 0) || midFine(real));
      const feed = middle(real, (w) => w.feed);
      const main = ways.length > 1 && ways[1]!.reduce((n, w) => n + w.len, 0) > ways[0]!.reduce((n, w) => n + w.len, 0) ? 1 : (part[0]!.way === 1 && ways.length === 1 ? 1 : 0);
      const big = real.reduce((a, b) => (depthOf(b) * Math.abs(b.feed) > depthOf(a) * Math.abs(a.feed) ? b : a));
      const jumps: Path['jumps'] = [];
      const calm = real.filter((w) => depthOf(w) <= ALIKE * usual && Math.abs(w.feed) <= ALIKE * Math.abs(feed));
      let run: Win[] = [];
      // next = 이어지는 창. 길의 끝에 걸친 창은 얕게 나와 run에 들지 않지만, 가장 깊은 데가 그 앞부분일 수 있다
      const end = (next?: Win): void => {
        const fast = run.filter((w) => this.fast(w, straight ? top : depthOf(w), usual, feed));
        const list = fast.length ? fast : run;
        const long = run.reduce((n, w) => n + w.len, 0) >= STEP * wins[0]!.size - 1e-6;
        const less = run.reduce((n, w) => n + w.len, 0) < calm.reduce((n, w) => n + w.len, 0);
        if (run.length && less && (fast.length || long)) {
          // 턱의 처음에 걸친 창은 얕게, 길의 끝에 닿은 창은 앞면에 남긴 여유까지 재어 깊게 나온다: 그 사이의 창에서 가장 깊은 것
          const inner = list.length > 1 ? list.slice(1, list[list.length - 1] === real[real.length - 1] && list.length > 2 ? -1 : undefined) : list;
          const at = inner.reduce((p, w) => (depthOf(w) * Math.abs(w.feed) > depthOf(p) * Math.abs(p.feed) ? w : p));
          const flat = straight ? top : depthOf(at);
          const sure = fast.length || run.filter((w) => this.hot(w, sureOf(w), usual, feed)).reduce((n, w) => n + w.len, 0) >= STEP * wins[0]!.size - 1e-6 ? 1 : 0;
          if (straight) jumps.push({ spot: spot(at, top, usual, feed), sure, flat });
          else jumps.push({ spot: this.deepest(next ? [...list, next] : list, at, (w, depth, least) => spot(w, depth, told, feed, least)), sure, flat });
        }
        run = [];
      };
      if (calm.length >= FEW)
        for (const w of real) {
          if (this.fast(w, straight ? top : depthOf(w), usual, feed) || (!straight && this.hot(w, depthOf(w), usual, feed))) run.push(w);
          else end(w);
        }
      end();
      let [z0, z1, x] = [Infinity, -Infinity, 0];
      for (const w of real) [z0, z1, x] = [Math.min(z0, w.at[0]), Math.max(z1, w.at[0]), x + (w.at[1] * w.len)];
      this.paths.push({ move: wins[0]!.move, tool, way: straight ? 2 : main, feed, depth: usual, sure: straight ? usual : middle(real, sureOf), n: real.length, peak: spot(big, straight ? top : depthOf(big), usual, feed), z: [z0, z1], jumps, x: x / Math.max(1e-12, real.reduce((n, w) => n + w.len, 0)), late: this.doubt >= 0 && wins[0]!.move > this.doubt });
    }
  }

  /**
   * 616차: 깊어진 데의 절입은 창의 평균이 아니라 잔 토막에서 HOLD만큼 이어진 가장 깊은 것이다(층마다 끝나는 자리가 다르면 턱이 계단이라, 마지막 계단이 창 하나에 다 들지 않는다).
   * 소재를 어림했으면 처음 겉의 살은 얼마인지 모르므로 그것을 뺀 것을 적는다. 더 깊은 데가 있으면 「적어도」다. at = 창의 평균으로 고른 데(이보다 얕게 적지 않는다)
   */
  private deepest(list: readonly Win[], at: Win, say: (w: Win, depth: number, least: boolean) => TurnSpot): TurnSpot {
    const hold = HOLD * this.mm;
    const [all, w, most] = held(list, hold, 0);
    const [sure, v] = this.guess ? held(list, hold, 1) : [all, w];
    const known = all <= sure + 1e-6 * this.mm;
    const [depth, where] = known ? [all, w] : [sure, v];
    const flat = known ? depthOf(at) : sureOf(at);
    return depth >= flat ? say(where, depth, !known || most > MORE * depth) : say(at, flat, true);
  }

  /** 이송이 몇 배로 빠르고, 얕게 깎는 몫을 빼고도 뚜렷한가 */
  private fast(w: Win, depth: number, usual: number, feed: number): boolean {
    return w.feed > 0 && feed > 0 && w.feed >= FAST * feed && depth * w.feed > SPOT * usual * feed;
  }

  /** 창 하나의 절입이 보통보다 뚜렷이 깊은가(칩의 단면도 그만큼 커야 한다) */
  private hot(w: Win, depth: number, usual: number, feed: number): boolean {
    const net = depth - (CORNER * this.nose * this.nose) / Math.max(w.len, w.size);
    return net > SPOT * usual && net - usual > EXTRA * this.mm && net * Math.abs(w.feed) > SPOT * usual * Math.abs(feed);
  }

  /** 모두 본 뒤. 이동의 차례로 */
  result(): { spots: TurnSpot[]; unsure: TurnUnsure } {
    this.cut();
    const out: { spot: TurnSpot; sure: number; late: boolean }[] = [];
    const groups = new Map<string, Path[]>();
    const kin = new Map<string, Path[][]>();
    for (const p of this.paths) {
      const key = `${p.tool} ${p.way} ${p.feed.toPrecision(4)}`;
      const g = groups.get(key);
      if (g) g.push(p);
      else {
        const list = [p];
        groups.set(key, list);
        const k = `${p.tool} ${p.way}`;
        kin.set(k, [...(kin.get(k) ?? []), list]);
      }
    }
    const { mm } = this;
    const deeper = (a: number, b: number): boolean => a > SPOT * b && a - b > EXTRA * mm;
    const flagged = new Set<Path>();
    const say = (p: Path, usual: number, feed: number): void => {
      flagged.add(p);
      const times = (p.depth * Math.abs(p.feed)) / (usual * Math.abs(feed));
      const sure = p.way === 2 || deeper(p.sure, usual) || Math.abs(p.feed) >= FAST * Math.abs(feed) ? 1 : 0;
      out.push({ spot: { ...p.peak, times, depth: p.depth, feed: p.feed, usual, usualFeed: feed, least: false }, sure, late: p.late });
    };
    for (const list of groups.values()) {
      if (list[0]!.way === 2) continue;
      const long = list.filter((p) => p.n >= FEW);
      // ── 첫 층만 깊음 ──
      const [first, ...rest] = long;
      if (first && rest.length >= 3) {
        const under = rest.slice(0, 3);
        const usual = [...under.map((p) => p.depth)].sort((a, b) => a - b)[1]!;
        const side = Math.sign(under[0]!.x - first.x);
        const layered = under.every((p, k) => {
          const up = k ? under[k - 1]! : first;
          const over = Math.min(p.z[1], up.z[1]) - Math.max(p.z[0], up.z[0]);
          const moved = first.way ? up.z[1] - p.z[1] > 0 : Math.sign(p.x - up.x) === side && side !== 0;
          return alike(p.depth, usual) && moved && (first.way ? true : over >= 0.5 * Math.min(p.z[1] - p.z[0], up.z[1] - up.z[0]));
        });
        if (layered && deeper(first.depth, usual) && rest.filter((p) => alike(p.depth, first.depth)).length === 0) say(first, usual, first.feed);
      }
      // ── 고르던 층 가운데 하나 ──
      let peers: Path[] = [];
      let most = 0;
      for (const p of long) {
        if (flagged.has(p)) continue;
        const [a, b] = peers.slice(-2);
        if (a && b && alike(a.depth, b.depth)) {
          const usual = Math.max(a.depth, b.depth);
          const same = long.filter((q) => q !== p && alike(q.depth, p.depth)).length;
          if (deeper(p.depth, usual) && most < p.depth / ALIKE && same < 2 && same + 1 < long.length - same - 1) {
            say(p, usual, a.feed);
            continue;
          }
        }
        peers = [...peers.slice(-1), p];
        most = Math.max(most, p.depth);
      }
    }
    // ── 이송이 몇 배로 빠른 길 ──
    /** 견줄 보통 절입: 처음 소재의 겉을 깎은 길은 소재를 어림했으면 뺀다(얼마인지 모른다). 이송만 잘못 적은 것으로 보므로, 남은 것 가운데 절입이 가장 비슷한 길이다 */
    const usual = (l: readonly Path[], p: Path): number => {
      const known = l.filter((q) => q.depth <= OVER * q.sure);
      const far = (q: Path): number => Math.abs(Math.log(q.depth / p.depth));
      return (known.length ? known : l).reduce((a, b) => (far(b) < far(a) ? b : a)).depth;
    };
    for (const lists of kin.values())
      for (const list of lists) {
        const p = list[0]!;
        if (list.length > 2 || !(p.feed > 0)) continue;
        const slow = lists.find((l) => l.length >= 2 && l.length > list.length && l[1]!.move < p.move && l[0]!.feed > 0 && p.feed >= FAST * l[0]!.feed && p.depth * p.feed > SPOT * usual(l, p) * l[0]!.feed);
        if (slow) for (const q of list) if (!flagged.has(q)) say(q, usual(slow, q), slow[0]!.feed);
      }
    // ── 길 안에서 갑자기 깊어진 곳: 같은 공구가 같은 이송으로 늘 그만큼 깎는 길이 있으면 아니다 ──
    for (const list of groups.values()) {
      let [one, two, at] = [0, 0, -1];
      list.forEach((p, k) => {
        if (flagged.has(p) || p.n < FEW) return;
        if (p.depth > one) [one, two, at] = [p.depth, one, k];
        else two = Math.max(two, p.depth);
      });
      list.forEach((p, k) => {
        if (flagged.has(p)) return;
        const level = k === at ? two : one;
        for (const { spot, sure, flat } of p.jumps) if (Math.abs(spot.feed) >= FAST * Math.abs(p.feed) || deeper(flat, level)) out.push({ spot, sure, late: p.late });
      });
    }
    out.sort((a, b) => a.spot.move - b.spot.move);
    const unsure: TurnUnsure = { stock: 0, skip: 0 };
    const spots: TurnSpot[] = [];
    for (const { spot, sure, late } of out) {
      if (late) unsure.skip++;
      else if (!sure) unsure.stock++;
      else spots.push(spot);
    }
    return { spots, unsure };
  }
}
