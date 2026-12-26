/**
 * 617차: 깎는 이송으로 움직이면서 아무것도 깎지 않은 시간 — 길의 토막을 차례로 받아 허공의 길을 잇고, 공구마다 모은다(순수 셈).
 * 토막이 소재에 닿는지는 밀링(air-mill.ts)과 선반(turn.ts)이 저마다 본다. 여기는 그 답을 시간과 자리로 바꾼다.
 *
 * | 토막 | 세는 것 |
 * |---|---|
 * | 깎음(cut) | 허공이 아니다 |
 * | 닿아 있음(touch): 깎인 마디는 없는데 재는 한계보다 가까운 데에 살이 있다 | 모름으로 따로 센다. 칸보다 얇은 다듬기를 허공이라 하지 않게 |
 * | 빈 데(clear): 공구를 재는 한계만큼 키워도 닿는 살이 없다 | 급속이나 깎은 데로 끊길 때까지 이은 것이 허공의 길 하나 |
 *
 * 허공의 길에서 닿기 바로 앞 LEAD와 깎고 나온 바로 뒤 LEAD는 접근과 이탈로 따로 센다. 남은 몸통만 허공이고, 소재까지의 가장 가까운 거리도 몸통에서 잰다
 * (끝까지 재면 닿는 데가 들어 늘 0이다). 허공을 가는 동안에는 소재가 바뀌지 않으므로, 밀링은 그 길이 끝날 때 한 번 잰다. 선반은 깎아 봐야 닿았는지 알므로(그때는 이미 깎였다) 몸통이 될 것이
 * 정해지는 대로 잰다(eager).
 *
 * 이송을 급속으로 바꾸라고 하지 않는다. 거리와, 기계의 급속으로 갔다면 걸릴 시간만 준다(화면이 셈한다).
 *
 * 일의 양: 토막마다 한 번, 허공의 길이 끝날 때 그 길의 토막마다 한 번(거리 재기).
 */

/** 닿기 바로 앞과 깎고 나온 바로 뒤에서 접근 · 이탈로 보는 길(mm) */
export const AIR_LEAD = 5;
/** 접근과 이탈을 뺀 몸통이 이보다 짧으면(mm) 허공으로 적지 않는다 */
export const AIR_LEAST = 1;
/** 이보다 먼 데(mm)는 재지 않는다 */
export const AIR_FAR = 25;
/** 길이와 이송이 이만큼 안에서 같으면 되풀이로 묶는다 */
const ALIKE = 0.02;

/** 길의 토막: 이동 move의 at(거리)에서 len만큼, 문서가 아니라 격자(선반이면 Z · 반지름)의 좌표로 a에서 b까지 */
export interface AirPiece {
  move: number;
  at: number;
  len: number;
  /** 초. 이송을 모르면 0 */
  sec: number;
  a: readonly [number, number, number];
  b: readonly [number, number, number];
  /** 같은 공구가 이미 지나간 길을 그대로 다시 지남 */
  again?: boolean;
}

/** 허공의 길 하나 */
export interface AirSpan {
  tool: number;
  /** 시작하는 이동과 그 안에서 온 거리, 끝나는 이동 */
  move: number;
  along: number;
  last: number;
  len: number;
  sec: number;
  /** 소재까지의 가장 가까운 거리(재는 한계를 뺀 것). AIR_FAR보다 멀면 null */
  gap: number | null;
  /** 0 옆으로, 1 내려감, 2 올라감 */
  way: 0 | 1 | 2;
  again: boolean;
  /** 시작하는 자리(화면의 좌표) */
  from: [number, number, number];
}

/** 공구 하나가 이송으로 간 시간(초) */
export interface AirTool {
  tool: number;
  /** 이송으로 간 모든 시간 */
  feed: number;
  air: number;
  /** 허공의 길이 */
  len: number;
  /** 짧은 접근과 이탈 */
  short: number;
  /** 닿아 있지만 깎는지 모름 */
  touch: number;
  /** 가장 오래 닿아 있던 데가 시작하는 이동(없으면 -1) */
  touchAt: number;
  /** 이송을 몰라 시간을 셈하지 못한 길이 */
  blind: number;
  /** 공구 하나가 여러 가공을 했으면, 허공의 시간을 그 뒤에 이어 깎은 가공에 나눈 것(load.ts — 곧장 내려감인가, 그 갈래의 kinds에서 몇 번째) */
  parts?: { down: boolean; kind: number; sec: number }[];
}

export interface SimAir {
  tools: AirTool[];
  /** 모두의 시간이 큰 것부터. 되풀이되는 것은 한 묶음(프로그램의 차례로) */
  spans: AirSpan[][];
}

const blank = (tool: number): AirTool => ({ tool, feed: 0, air: 0, len: 0, short: 0, touch: 0, touchAt: -1, blind: 0 });

/** 공구마다의 합과 허공의 길들. 면마다 따로 보는 것들이 하나를 나눠 쓴다 */
export class AirBook {
  readonly tools = new Map<number, AirTool>();
  readonly spans: AirSpan[] = [];
  /** 공구마다 가장 오래 닿아 있던 시간 */
  readonly longest = new Map<number, number>();
  /** 619차: 있으면 이동마다 닿아 있지만 깎는지 모른 시간(칸보다 얇은 다듬기의 조건 — load.ts) */
  rubs: Float32Array | null = null;

  of(tool: number): AirTool {
    let t = this.tools.get(tool);
    if (!t) this.tools.set(tool, (t = blank(tool)));
    return t;
  }

  result(): SimAir {
    const groups = new Map<string, AirSpan[][]>();
    const all: AirSpan[][] = [];
    for (const s of this.spans) {
      // 갈래마다 길이로 어림해 나눈 칸과 이웃 칸만 본다: 묶음의 수가 많아도 하나씩 견주지 않는다
      const slot = Math.round(Math.log(s.len) / ALIKE);
      const key = (k: number): string => `${s.tool} ${s.way} ${s.again} ${k}`;
      const rate = s.len / s.sec;
      const near = (l: AirSpan[]): boolean => Math.abs(l[0]!.len / s.len - 1) <= ALIKE && Math.abs(l[0]!.len / l[0]!.sec / rate - 1) <= ALIKE;
      const g = [0, -1, 1].flatMap((k) => groups.get(key(slot + k)) ?? []).find(near);
      if (g) g.push(s);
      else {
        const list = [s];
        all.push(list);
        groups.set(key(slot), [...(groups.get(key(slot)) ?? []), list]);
      }
    }
    const sum = (l: AirSpan[]): number => l.reduce((n, s) => n + s.sec, 0);
    const spans = all.map((l): [number, AirSpan[]] => [sum(l), l]).sort((a, b) => b[0] - a[0] || a[1][0]!.move - b[1][0]!.move).map(([, l]) => l);
    return { tools: [...this.tools.values()].filter((t) => t.feed > 0 || t.blind > 0), spans };
  }
}

/** 적어 둔 것(이동이 끝나야 표에 더한다: 되감으면 버린다) */
interface Note {
  feed: number;
  short: number;
  touch: number;
  touchAt: number;
  /** 이 이동에서 닿아 있던 시간과 그 이동 */
  rub: [move: number, sec: number];
  blind: number;
  spans: AirSpan[];
}

export class AirRun {
  private tool = -1;
  /** 이어지고 있는 허공의 길과 그 길이, 그 앞이 깎던 데였나 */
  private run: AirPiece[] = [];
  private len = 0;
  private hot = false;
  /** 닿아 있는 채 이어진 길. part = 깎는 길에 바로 이어진 것 */
  private rub = { len: 0, sec: 0, move: -1, part: false };
  private note = this.clean();
  private saved: { tool: number; run: AirPiece[]; n: number; len: number; hot: boolean; rub: { len: number; sec: number; move: number; part: boolean } } | null = null;
  private readonly lead: number;
  private readonly least: number;
  /** eager: 여기까지 쟀다(길의 거리), 그 토막의 번호와 그 토막이 시작하는 데, 지금까지의 가장 가까운 거리 */
  private seen = { to: 0, k: 0, at: 0, best: Infinity };

  /**
   * mm = 문서 단위로 1 mm, slack = 그 공구가 이보다 짧게 닿아 있는 것은 깎는 중으로 본다(칸보다 짧은 이동은 마디를 하나도 낮추지 않을 수 있고, 깎고 나오는 날의 뒤쪽은 아직 벽 곁에 있다),
   * gap = 그 토막들(처음 from만큼과 to 뒤는 빼고)에서 소재까지의 가장 가까운 거리(most보다 멀면 null), place = 이동 move를 along만큼 간 자리(화면의 좌표)
   */
  constructor(
    private readonly book: AirBook,
    mm: number,
    private readonly slack: (tool: number) => number,
    private readonly gap: (run: readonly AirPiece[], from: number, to: number, tool: number, most: number) => number | null,
    private readonly place: (move: number, along: number) => [number, number, number],
    private readonly eager = false,
  ) {
    this.lead = AIR_LEAD * mm;
    this.least = AIR_LEAST * mm;
  }

  private clean(): Note {
    return { feed: 0, short: 0, touch: 0, touchAt: -1, rub: [-1, 0], blind: 0, spans: [] };
  }

  /** 이동을 시작한다: 되감을 때 돌아올 데를 적어 둔다 */
  begin(tool: number): void {
    if (tool !== this.tool) this.stop();
    this.tool = tool;
    this.saved = { tool, run: this.run, n: this.run.length, len: this.len, hot: this.hot, rub: { ...this.rub } };
  }

  /** 이동을 다 했다 */
  commit(): void {
    const t = this.book.of(this.tool);
    const { note } = this;
    t.feed += note.feed;
    t.short += note.short;
    t.blind += note.blind;
    if (this.book.rubs && note.rub[1] > 0) this.book.rubs[note.rub[0]]! += note.rub[1];
    if (note.touch > 0) {
      t.touch += note.touch;
      if (note.touch > (this.book.longest.get(this.tool) ?? 0)) {
        this.book.longest.set(this.tool, note.touch);
        t.touchAt = note.touchAt;
      }
    }
    for (const s of note.spans) {
      t.air += s.sec;
      t.len += s.len;
      this.book.spans.push(s);
    }
    this.note = this.clean();
    this.saved = null;
  }

  /** 다 하지 않은 이동이 적은 것을 버린다 */
  drop(): void {
    const s = this.saved;
    this.note = this.clean();
    if (!s) return;
    s.run.length = s.n;
    [this.tool, this.run, this.len, this.hot, this.rub] = [s.tool, s.run, s.len, s.hot, s.rub];
    this.saved = null;
  }

  /** 길이 끊긴다(급속 · 공구 교환 · 깎지 않는 이동) */
  stop(): void {
    this.settle(false);
    this.wipe(false);
    this.hot = false;
    if (!this.saved && (this.note.short || this.note.touch || this.note.spans.length)) this.commit();
  }

  private spend(len: number, sec: number): void {
    if (sec > 0) this.note.feed += sec;
    else this.note.blind += len;
  }

  clear(p: AirPiece): void {
    this.spend(p.len, p.sec);
    this.wipe(false);
    this.run.push(p);
    this.len += p.len;
    if (this.eager) this.look(this.len - this.lead);
  }

  /** eager: 길의 to까지 거리를 잰다 */
  private look(to: number): void {
    const { seen, run } = this;
    const from = Math.max(seen.to, this.hot ? this.lead : 0);
    if (!(to > from)) return;
    while (seen.k < run.length && seen.at + run[seen.k]!.len <= from) seen.at += run[seen.k++]!.len;
    seen.best = Math.min(seen.best, this.gap(run.slice(seen.k), from - seen.at, to - seen.at, this.tool, seen.best) ?? Infinity);
    seen.to = to;
  }

  cut(len: number, sec: number): void {
    this.spend(len, sec);
    this.settle(true);
    this.wipe(true);
    this.hot = true;
  }

  touch(len: number, sec: number, move: number): void {
    this.spend(len, sec);
    if (this.rub.move < 0) [this.rub.move, this.rub.part] = [move, this.hot && !this.run.length];
    this.settle(true);
    this.hot = true;
    this.rub.len += len;
    this.rub.sec += sec;
    this.note.rub = [move, this.note.rub[1] + sec];
  }

  /** 닿아 있던 길이 끝났다. next = 깎기 시작해서 끝났다. 앞이나 뒤가 깎는 길이고 짧으면 깎는 중이다 */
  private wipe(next: boolean): void {
    const { rub, note } = this;
    if (!rub.len) return;
    if (!((next || rub.part) && rub.len < this.slack(this.tool))) {
      note.touch += rub.sec;
      if (note.touchAt < 0) note.touchAt = rub.move;
    }
    this.rub = { len: 0, sec: 0, move: -1, part: false };
  }

  /** 허공의 길이 끝났다. contact = 닿아서 끝났다 */
  private settle(contact: boolean): void {
    const { run, len, note } = this;
    if (!run.length) return;
    const all = run.reduce((n, p) => n + p.sec, 0);
    const from = this.hot ? this.lead : 0;
    const to = len - (contact ? this.lead : 0);
    if (this.eager) this.look(to);
    const { best } = this.seen;
    this.seen = { to: 0, k: 0, at: 0, best: Infinity };
    this.run = [];
    this.len = 0;
    if (!(all > 0)) return;
    if (to - from < this.least) {
      note.short += all;
      return;
    }
    let sec = 0;
    let at = 0;
    let first: AirPiece | null = null;
    let last = run[0]!;
    let along = 0;
    const head = [0, 0, 0];
    const tail = [0, 0, 0];
    let same = 0;
    for (const p of run) {
      const [lo, hi] = [Math.max(from, at), Math.min(to, at + p.len)];
      if (hi > lo) {
        const f = (v: number, k: 0 | 1 | 2): number => p.a[k] + ((p.b[k] - p.a[k]) * (v - at)) / p.len;
        if (!first) {
          first = p;
          along = p.at + lo - at;
          for (const k of [0, 1, 2] as const) head[k] = f(lo, k);
        }
        last = p;
        for (const k of [0, 1, 2] as const) tail[k] = f(hi, k);
        sec += (p.sec * (hi - lo)) / p.len;
        if (p.again) same += hi - lo;
      }
      at += p.len;
    }
    note.short += all - sec;
    if (!first || !(sec > 0)) return;
    const rise = (tail[2]! - head[2]!) / (to - from);
    note.spans.push({ tool: this.tool, move: first.move, along, last: last.move, len: to - from, sec, gap: same > 0 ? 0 : !this.eager ? this.gap(run, from, to, this.tool, Infinity) : best < Infinity ? best : null, way: rise < -0.7 ? 1 : rise > 0.7 ? 2 : 0, again: same > (to - from) / 2, from: this.place(first.move, along) });
  }
}
