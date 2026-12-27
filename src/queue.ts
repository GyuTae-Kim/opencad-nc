/**
 * 638차: 기계에 걸 차례(순수 셈 — 화면은 src/app/queue-ui.ts).
 *
 * - **꽂는 것**(QueueItem): 공구와 그것을 부르는 번호다. 같은 공구라도 번호가 다르면 옮겨 꽂아야 하고, 번호가 같아도 다른 공구면 빼고 꽂아야 한다. 번호를 맞춰 고쳐 쓰는 곳이면
 *   번호를 null로 넣는다(공구만 본다).
 * - **뺄 공구**(mount): 자리가 모자라면 가장 늦게 다시 쓸 것을 뺀다. 다시 쓰기 전에 어차피 빼야 하는 것(번호가 부딪침)은 먼저 뺀다. 차례가 정해졌을 때 이보다 적게 꽂는 법은 없고,
 *   앞의 몇 작업까지만 보아도 그렇다(README 638차). 그래서 끝나는 때도 이보다 이를 수 없다.
 * - **차례**(planQueue): 늦는 작업이 적고, 늦는 날이 적고, 꽂는 수가 적고, 일찍 끝나는 차례로 견준다(goal 'soon'이면 끝나는 때가 꽂는 수보다 먼저). 가지를 쳐 가며 모든 차례를 대어 보고,
 *   너무 많으면 한도까지만 보고 그렇다고 한다(exact = false).
 * - **고정구**(639차, fixture · refit): 앞 작업과 고정구가 같으면 바꾸는 시간(refit)이 들지 않는다. 그래서 손이 가는 시간(꽂는 수 × swap + 고정구를 바꾼 수 × refit)을 먼저 견주고, 같으면 꽂는 수를 견준다.
 *   고정구를 적지 않은 작업은 늘 바꾸는 것으로 센다.
 * - **때**: 기계마다 도는 시간만 이어 센 초다. 날짜는 하루에 도는 시간과 쉬는 날로 옮긴다(clockOf · dueOf).
 * - **지금 꽂힌 것**(639차, now): 첫 작업부터 그대로 쓰고, 자리가 모자라면 뺀다. 늘 꽂아 두는 것과 번호가 같으면 없는 것으로 본다.
 * - **나누기**(639차, split): 나눠도 되는 작업 하나까지 개수를 두 기계에 나눠 본다. 나눈 뒤쪽 토막은 작업 뒤에 이어 붙인 번호로 다닌다(Table.jobs). 두 차례가 정해지면 꽂는 수는 개수와 상관없으므로,
 *   개수는 그 차례에서 가장 나은 것으로 정한다(weigh). 주문은 두 토막이 다 모여야 끝난 것이므로 늦는 작업 하나로 세고, 늦은 날과 끝나는 때는 늦은 쪽의 것이다.
 *
 * 일의 양: 견줄 차례의 수(한도 MOST) × 작업 수 × 꽂는 것의 수.
 */

/** 꽂는 것 하나: 어떤 공구를 몇 번으로 */
export interface QueueItem {
  id: string;
  number: number | null;
}
interface QueueJob {
  /** 꽂는 것의 번호(items의 차례) */
  needs: readonly number[];
  /** 걸고 끝날 때까지 도는 초(공구를 꽂는 시간과 고정구를 바꾸는 시간은 뺀 것) */
  sec: number;
  /** 약속한 날(1970-01-01부터의 날 수), 없으면 null */
  due: number | null;
  /** 걸 수 있는 기계 */
  on: readonly number[];
  /** 639차: 두 기계에 나눠도 되면, 만들 개수와 개수 하나의 초(둘을 곱한 것이 sec에 들어 있다) */
  split?: { parts: number; each: number };
  /** 639차: 고정구의 이름. 모르면 null */
  fixture?: string | null;
}
export interface QueueMachine {
  /** 늘 꽂아 두는 것 */
  fixed: readonly number[];
  /** 639차: 지금 꽂혀 있어 첫 작업부터 쓸 수 있고, 빼도 되는 것 */
  now?: readonly number[];
  /** 639차: 지금 물려 있는 고정구 */
  fixture?: string | null;
  /** 쓸 수 있는 자리(fixed도 자리를 차지한다). 모르면 Infinity */
  slots: number;
  /** 하루에 도는 초 */
  day: number;
  /** 비는 날(날 수) */
  from: number;
}
export interface QueueAsk {
  items: readonly QueueItem[];
  jobs: readonly QueueJob[];
  machines: readonly QueueMachine[];
  /** 공구 하나를 꽂는 초 */
  swap: number;
  /** 639차: 고정구를 바꿀 때 더 드는 초 */
  refit?: number;
  /** 쉬는 날: 0 없음 · 1 일요일 · 2 토요일과 일요일 */
  off: 0 | 1 | 2;
  goal: 'few' | 'soon';
}

// ───────────────────────── 날짜 ─────────────────────────

/** 1970-01-01은 목요일이다. 0 = 일요일 */
const weekday = (day: number): number => (((day + 4) % 7) + 7) % 7;
const rests = (day: number, off: number): boolean => (off > 0 && weekday(day) === 0) || (off > 1 && weekday(day) === 6);
/** from부터 k번째(0부터) 도는 날 */
function workDay(from: number, k: number, off: number): number {
  const week = 7 - off;
  let day = from + Math.floor(k / week) * 7;
  for (let left = k % week; ; day++) if (!rests(day, off) && !left--) return day;
}
/** from부터 last까지(그날도) 도는 날의 수 */
export function workDays(from: number, last: number, off: number): number {
  if (last < from) return 0;
  const weeks = Math.floor((last - from + 1) / 7);
  let n = weeks * (7 - off);
  for (let day = from + weeks * 7; day <= last; day++) if (!rests(day, off)) n++;
  return n;
}
const EPS = 1e-6;
/** 돌기 시작해 sec초 뒤의 때: 날과 그날 돈 초. end = 끝나는 때(하루의 끝에 꼭 맞으면 그날) */
export function clockOf(m: Pick<QueueMachine, 'from' | 'day'>, sec: number, off: number, end: boolean): { day: number; sec: number } {
  let k = Math.floor((sec + EPS) / m.day);
  let left = Math.max(0, sec - k * m.day);
  if (end && k && left < 2 * EPS) [k, left] = [k - 1, m.day];
  return { day: workDay(m.from, k, off), sec: left };
}
/** 약속한 날의 끝까지 돌 수 있는 초. 그 뒤에야 비는 기계면 사이의 도는 날만큼 이미 늦었다(음수) */
const dueOf = (m: QueueMachine, due: number, off: number): number => (due >= m.from ? workDays(m.from, due, off) : -workDays(due + 1, m.from - 1, off)) * m.day;

// ───────────────────────── 꽂고 빼기 ─────────────────────────

/** 함께 꽂을 수 없는 것끼리의 표. 번호가 같은 다른 공구, 그리고 번호만 다른 같은 공구(한 벌로 본다 — 한 프로그램이 함께 부르면 그만큼 있는 것이다) */
function clashes(items: readonly QueueItem[], sets: readonly (readonly number[])[]): { clash: number[][]; most: Map<string, number> } {
  const by = new Map<string, number[]>();
  items.forEach((x, i) => by.set(x.id, [...(by.get(x.id) ?? []), i]));
  /** 공구마다 한꺼번에 쓰는 가장 많은 수 */
  const copies = new Map<string, number>();
  const pairs = new Set<string>();
  for (const s of sets) {
    const n = new Map<string, number[]>();
    for (const i of s) n.set(items[i]!.id, [...(n.get(items[i]!.id) ?? []), i]);
    for (const [id, l] of n) {
      copies.set(id, Math.max(copies.get(id) ?? 0, l.length));
      for (const a of l) for (const b of l) pairs.add(`${a} ${b}`);
    }
  }
  const clash = items.map((x, i) => items.flatMap((y, j) => (i === j ? [] : x.id === y.id ? (by.get(x.id)!.length > (copies.get(x.id) ?? 1) && !pairs.has(`${i} ${j}`) ? [j] : []) : x.number !== null && x.number === y.number ? [j] : [])));
  // 두 벌을 세 번호로 부르면 짝마다는 함께 꽂혀도 셋이 함께는 아니다
  return { clash, most: new Map([...copies].filter(([id, n]) => n > 1 && by.get(id)!.length > n)) };
}

/** 셈에 쓰는 표들. need · bar = 작업마다 [꽂는 것 → 쓰는가 · 그것과 함께 꽂을 수 없는 것을 쓰는가] */
interface Table {
  ask: QueueAsk;
  /** 작업들과, 그 뒤에 나눌 수 있는 작업의 뒤쪽 토막 */
  jobs: readonly QueueJob[];
  /** 토막 → 작업, 작업 → 뒤쪽 토막 */
  whole: number[];
  half: Map<number, number>;
  clash: number[][];
  /** 부르는 번호보다 벌 수가 적은 공구(두 벌부터) → 함께 꽂을 수 있는 수 */
  most: Map<string, number>;
  need: Uint8Array[];
  bar: Uint8Array[];
  fixed: Uint8Array[];
  /** 기계마다 처음에 꽂힌 것(늘 꽂아 두는 것 + 지금 꽂힌 것) */
  start: number[][];
}
function tableOf(ask: QueueAsk): Table {
  const n = ask.items.length;
  const both = (m: QueueMachine): number[] => [...new Set([...m.fixed, ...(m.now ?? [])])];
  const { clash, most } = clashes(ask.items, [...ask.jobs.map((j) => j.needs), ...ask.machines.map(both)]);
  // 같은 번호에 둘이 꽂혀 있을 수 없다: 늘 꽂아 두는 것, 먼저 적은 것이 앞선다
  const start = ask.machines.map((m) => both(m).reduce<number[]>((l, i) => (l.some((x) => clash[i]!.includes(x)) ? l : [...l, i]), []));
  const whole = ask.jobs.map((_, i) => i);
  const half = new Map<number, number>();
  ask.jobs.forEach((j, i) => {
    if (j.split && j.split.parts > 1 && j.on.length > 1) half.set(i, whole.push(i) - 1);
  });
  const jobs = whole.map((i) => ask.jobs[i]!);
  const mark = (l: readonly number[]): Uint8Array => {
    const a = new Uint8Array(n);
    for (const i of l) a[i] = 1;
    return a;
  };
  return { ask, jobs, whole, half, clash, most, need: jobs.map((j) => mark(j.needs)), bar: jobs.map((j) => mark(j.needs.flatMap((i) => clash[i]!))), fixed: ask.machines.map((m) => mark(m.fixed)), start };
}

/** 작업 하나에서 꽂고 뺀 것. moved = 같은 공구를 [뺀 데, 꽂은 데]로 옮긴 것(put에도 out에도 든다) */
interface QueueStep {
  put: number[];
  out: number[];
  moved: [number, number][];
}
/** 차례대로 걸 때 작업마다 꽂고 빼는 것. 걸 수 없는 작업은 없어야 한다(cannot) */
function mount(t: Table, k: number, seq: readonly number[]): QueueStep[] {
  const { slots } = t.ask.machines[k]!;
  const on = new Set<number>(t.start[k]);
  return seq.map((job, p) => {
    const need = t.need[job]!;
    const put = t.jobs[job]!.needs.filter((i) => !on.has(i));
    const out: number[] = [];
    const moved: [number, number][] = [];
    for (const i of put)
      for (const c of t.clash[i]!) if (on.delete(c)) {
        out.push(c);
        if (t.ask.items[c]!.id === t.ask.items[i]!.id) moved.push([c, i]);
      }
    for (const i of put) on.add(i);
    /** 뺄 수 있는 것을 늦게 다시 쓸 것부터 */
    const spare = (l: readonly number[]): (readonly [number, number])[] => {
      const far = (i: number): number => {
        for (let q = p + 1; q < seq.length; q++) {
          if (t.need[seq[q]!]![i]) return q;
          if (t.bar[seq[q]!]![i]) break;
        }
        return Infinity;
      };
      return l.filter((i) => !need[i] && !t.fixed[k]![i]).map((i) => [far(i), i] as const).sort((a, b) => (a[0] === b[0] ? b[1] - a[1] : b[0] - a[0]));
    };
    // 있는 벌 수를 넘겨 꽂을 수 없다: 다른 번호에 있던 것을 옮겨 온다
    if (t.most.size)
      for (const id of new Set(put.map((i) => t.ask.items[i]!.id))) {
        const held = [...on].filter((i) => t.ask.items[i]!.id === id);
        const over = held.length - (t.most.get(id) ?? Infinity);
        const into = put.filter((i) => t.ask.items[i]!.id === id && !moved.some(([, to]) => to === i));
        for (const [q, [, c]] of (over > 0 ? spare(held).slice(0, over) : []).entries()) {
          on.delete(c);
          out.push(c);
          moved.push([c, into[q]!]);
        }
      }
    if (on.size > slots) {
      const free = spare([...on]);
      for (let q = 0; on.size > slots; q++) {
        on.delete(free[q]![1]);
        out.push(free[q]![1]);
      }
    }
    return { put, out, moved };
  });
}

/** 차례대로 걸 때 작업마다 고정구를 바꾸는가 */
function refits(t: Table, k: number, seq: readonly number[]): boolean[] {
  let on = t.ask.machines[k]!.fixture ?? null;
  return seq.map((lot) => {
    const own = t.jobs[lot]!.fixture ?? null;
    const same = own !== null && own === on;
    on = own;
    return !same;
  });
}

/** 그 기계에 걸 수 없는 까닭: 자리가 모자람(모자란 수) · 늘 꽂아 두는 것과 부딪침(그 꽂는 것) */
export type Cannot = { short: number } | { fixed: number };
function cannot(t: Table, job: number, k: number): Cannot | null {
  const m = t.ask.machines[k]!;
  const hit = m.fixed.find((i) => t.bar[job]![i] && !t.need[job]![i]);
  if (hit !== undefined) return { fixed: hit };
  const all = [...new Set([...m.fixed, ...t.jobs[job]!.needs])];
  const extra = m.fixed.find((i) => all.filter((x) => t.ask.items[x]!.id === t.ask.items[i]!.id).length > (t.most.get(t.ask.items[i]!.id) ?? Infinity));
  if (extra !== undefined) return { fixed: extra };
  const n = all.length;
  return n > m.slots ? { short: n - m.slots } : null;
}

// ───────────────────────── 견주기 ─────────────────────────

/** 앞에서부터 견주는 값: 늦는 수 · 늦는 날 · (손이 가는 시간, 꽂는 수, 끝나는 때. goal 'soon'이면 끝나는 때가 앞) · 끝나는 때의 합 */
type Score = [late: number, days: number, a: number, b: number, c: number, sum: number];
/** goal마다 손이 가는 시간 · 꽂는 수 · 끝나는 때의 자리 */
const SPOTS = { few: [2, 3, 4], soon: [3, 4, 2] } as const;
const less = (a: Score, b: Score): boolean => {
  for (let i = 0; i < 6; i++) if (Math.abs(a[i]! - b[i]!) > 1e-9) return a[i]! < b[i]!;
  return false;
};
/** 끝나는 때를 기계끼리 견줄 수로: 날 + 그날의 몫 */
const realTime = (t: Table, k: number, sec: number): number => {
  const m = t.ask.machines[k]!;
  const c = clockOf(m, sec, t.ask.off, true);
  return c.day - t.ask.machines.reduce((v, x) => Math.min(v, x.from), Infinity) + c.sec / m.day;
};
/** 늦은 날(도는 날로, 끝수까지) */
const lateBy = (t: Table, job: number, k: number, sec: number): number => {
  const { due } = t.jobs[job]!;
  if (due === null) return 0;
  const m = t.ask.machines[k]!;
  const over = (sec - dueOf(m, due, t.ask.off)) / m.day;
  return over * m.day > EPS ? over : 0;
};
/** 토막의 초. share = 나눈 작업의 앞쪽 토막에 준 개수(나누지 않았으면 0) */
function secOf(t: Table, lot: number, share: number, cut: number): number {
  const { sec, split } = t.jobs[lot]!;
  return share && t.whole[lot] === cut ? sec - (lot === cut ? split!.parts - share : share) * split!.each : sec;
}
/** 이 개수까지는 나누는 수를 모두 대어 본다. 넘으면 답이 바뀌는 데만 본다: 늦기 시작하는 개수, 두 기계가 함께 끝나는 개수, 두 토막이 함께 끝나는 개수 */
const EACH = 60;
/** 차례들의 값. 나눈 작업(cut)이 있으면 가장 나은 개수로 나눈 것 */
function weigh(t: Table, plan: readonly (readonly number[])[]): { mark: Score; share: number; cut: number } {
  const puts = plan.map((seq, k) => mount(t, k, seq).map((x) => x.put.length));
  const n = puts.flat().reduce((a, b) => a + b, 0);
  const refit = t.ask.refit ?? 0;
  const fresh = plan.map((seq, k) => refits(t, k, seq));
  const hand = n * t.ask.swap + fresh.flat().filter(Boolean).length * refit;
  let [cut, ka, kb] = [-1, -1, -1];
  plan.forEach((seq, k) => {
    for (const j of seq) if (j >= t.ask.jobs.length) [cut, kb] = [t.whole[j]!, k];
  });
  plan.forEach((seq, k) => {
    if (cut >= 0 && seq.includes(cut)) ka = k;
  });
  /** 기계 k의 끝나는 때마다 */
  const ends = (k: number, share: number, see: (lot: number, sec: number) => void): number => {
    let sec = 0;
    plan[k]!.forEach((lot, p) => {
      sec += puts[k]![p]! * t.ask.swap + (fresh[k]![p] ? refit : 0) + secOf(t, lot, share, cut);
      see(lot, sec);
    });
    return sec;
  };
  const at = (share: number): Score => {
    let [late, days, last, sum] = [0, 0, 0, 0];
    /** 나눈 작업의 늦은 쪽 */
    let [most, done] = [0, 0];
    plan.forEach((_, k) => {
      ends(k, share, (lot, sec) => {
        const over = lateBy(t, lot, k, sec);
        const end = realTime(t, k, sec);
        last = Math.max(last, end);
        if (t.whole[lot] === cut) {
          [most, done] = [Math.max(most, over), Math.max(done, end)];
          return;
        }
        if (over) late++;
        days += over;
        sum += end;
      });
    });
    if (most) late++;
    days += most;
    sum += done;
    return t.ask.goal === 'few' ? [late, days, hand, n, last, sum] : [late, days, last, hand, n, sum];
  };
  if (cut < 0) return { mark: at(0), share: 0, cut };
  const { parts, each } = t.jobs[cut]!.split!;
  const tries = new Set<number>();
  if (parts <= EACH) for (let q = 1; q < parts; q++) tries.add(q);
  else {
    const add = (q: number): void => {
      for (const v of [Math.floor(q) - 1, Math.floor(q), Math.floor(q) + 1, Math.floor(q) + 2]) tries.add(Math.min(parts - 1, Math.max(1, v)));
    };
    add(1);
    add(parts - 1);
    // 하나를 앞 기계에 더 주면 거기서는 늦어지고 뒤 기계에서는 일러진다
    if (each > 0) for (const [k, way] of [[ka, 1], [kb, -1]] as const) ends(k, 1, (lot, sec) => {
      const { due } = t.jobs[lot]!;
      if (due !== null) add(1 + (way * (dueOf(t.ask.machines[k]!, due, t.ask.off) - sec)) / each);
    });
    // 두 기계가 함께 끝나는 데와 두 토막이 함께 끝나는 데(토막 뒤에 다른 작업이 있으면 다르다)
    for (const whole of [true, false]) {
      const end = (k: number, q: number): number => {
        let own = 0;
        const all = ends(k, q, (lot, sec) => void (t.whole[lot] === cut && (own = sec)));
        return realTime(t, k, whole ? all : own);
      };
      let [lo, hi] = [1, parts - 1];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (end(ka, mid) >= end(kb, mid)) hi = mid;
        else lo = mid + 1;
      }
      add(lo);
    }
  }
  let best: Score | null = null;
  let share = 1;
  for (const q of [...tries].sort((a, b) => a - b)) {
    const s = at(q);
    if (!best || less(s, best)) [best, share] = [s, q];
  }
  return { mark: best!, share, cut };
}

/** 가지를 쳐 가며 볼 마디의 수와, 넘으면 고쳐 가며 볼 차례의 수(작업 20개에서 2초 남짓) */
const MOST: readonly [nodes: number, tries: number] = [150_000, 60_000];

/** 넣은 차례대로, 가장 먼저 끝나는 기계에 */
function asGiven(t: Table, order: readonly number[], can: readonly (readonly number[])[]): number[][] {
  const plan: number[][] = t.ask.machines.map(() => []);
  const end = t.ask.machines.map(() => 0);
  for (const j of order) {
    let best: [at: number, k: number, sec: number] | null = null;
    for (const k of can[j]!) {
      const put = mount(t, k, [...plan[k]!, j]).at(-1)!.put.length;
      const sec = end[k]! + put * t.ask.swap + (refits(t, k, [...plan[k]!, j]).at(-1) ? (t.ask.refit ?? 0) : 0) + t.jobs[j]!.sec;
      const at = realTime(t, k, sec);
      if (!best || at < best[0] - 1e-9) best = [at, k, sec];
    }
    plan[best![1]]!.push(j);
    end[best![1]] = best![2];
  }
  return plan;
}

export interface QueueRow extends QueueStep {
  job: number;
  /** 639차: 나눈 작업이면 이 기계에서 만드는 개수, 나누지 않았으면 null */
  parts: number | null;
  /** 639차: 고정구를 바꾸는가(앞 작업의 것과 다르거나 모름) */
  refit: boolean;
  /** 꽂기 시작 · 돌기 시작 · 끝(기계가 도는 초) */
  from: number;
  run: number;
  to: number;
  /** 늦은 날의 수(약속한 날 뒤로 몇 날). 나눈 작업이면 이 토막의 것 */
  late: number;
  /** 639차 검토: 이것이 끝나면 주문이 끝나는가(나눈 작업은 늦게 끝나는 토막만) */
  closes: boolean;
}
export interface QueuePlan {
  /** 기계마다의 차례 */
  rows: QueueRow[][];
  puts: number;
  /** 늦는 작업의 수. 나눈 작업은 하나로 센다 */
  late: number;
  /** 모든 차례를 본 답인가, 아니면 끝까지 셈해 본 차례의 수 */
  exact: boolean;
  tried: number;
  /** 넣은 차례대로 걸었을 때의 꽂는 수와 늦는 수 */
  given: { puts: number; late: number };
  /** 어디에도 걸 수 없는 작업과 기계마다의 까닭 */
  left: { job: number; why: { machine: number; why: Cannot }[] }[];
  /** 두 기계에 같은 때 꽂혀 있어야 하는 공구(그 공구를 꽂는 것 하나). 처음부터 두 기계에 꽂혀 있던 것은 두 벌이 있는 것이다 */
  twice: number[];
  /** 639차: 두 기계에 같은 때 물려 있어야 하는 고정구 */
  shared: string[];
  /** 639차: 다 끝난 뒤 기계마다 꽂혀 있는 것 */
  ends: number[][];
}

export function* planQueue(ask: QueueAsk, [most, tries] = MOST): Generator<void, QueuePlan> {
  const t = tableOf(ask);
  const { jobs, machines } = ask;
  const why = jobs.map((j, i) => j.on.map((k) => ({ machine: k, why: cannot(t, i, k) })));
  const can = why.map((l) => l.filter((x) => !x.why).map((x) => x.machine));
  /** 나눠 볼 작업. 걸 수 있는 기계가 둘은 있어야 한다 */
  const cuts = [...t.half.keys()].filter((i) => can[i]!.length > 1);
  for (const [i, q] of t.half) can[q] = can[i]!;
  const all = jobs.map((_, i) => i).filter((i) => can[i]!.length);
  const left = jobs.flatMap((_, i) => (can[i]!.length ? [] : [{ job: i, why: why[i]! as { machine: number; why: Cannot }[] }]));
  const first = asGiven(t, all, can);
  let best = first;
  let mark = weigh(t, first).mark;
  let tried = 1;
  const given = mark;
  const offer = (plan: number[][]): boolean => {
    tried++;
    const s = weigh(t, plan).mark;
    if (!less(s, mark)) return false;
    [best, mark] = [plan.map((l) => [...l]), s];
    return true;
  };
  /** 나눈 두 토막은 다른 기계에 있어야 한다 */
  const apart = (plan: readonly (readonly number[])[]): boolean => !plan.some((l) => l.some((x) => x >= jobs.length && l.includes(t.whole[x]!)));
  /** 한 작업을 다른 자리로 옮기거나 둘을 바꿔 가며, 나아지지 않을 때까지 */
  function* improve(start: number[][], upto: number): Generator<void> {
    let now = start.map((l) => [...l]);
    let own = weigh(t, now).mark;
    const stop = tried + upto;
    /** 그 작업을 건 기계 */
    const at = (j: number): number => now.reduce((k, l, q) => (l.includes(j) ? q : k), 0);
    const take = (plan: number[][]): boolean => {
      if (!apart(plan)) return false;
      tried++;
      const s = weigh(t, plan).mark;
      if (!less(s, own)) return false;
      [now, own] = [plan, s];
      return true;
    };
    for (let better = true; better && tried < stop; ) {
      better = false;
      for (const j of [...all, ...now.flat().filter((x) => x >= jobs.length)]) {
        yield;
        const k0 = at(j);
        const base = now.map((l) => l.filter((x) => x !== j));
        for (const k of can[j]!) for (let p = 0; p <= base[k]!.length; p++) if (take(base.map((l, q) => (q === k ? [...l.slice(0, p), j, ...l.slice(p)] : l)))) better = true;
        if (better) continue;
        for (const i of all) {
          const k1 = at(i);
          if (i > j && can[i]!.includes(k0) && can[j]!.includes(k1) && take(now.map((l) => l.map((x) => (x === i ? j : x === j ? i : x))))) {
            better = true;
            break;
          }
        }
      }
      // 한 작업을 두 기계에 나누거나, 나눈 것을 도로 합친다
      const [b] = now.flat().filter((x) => x >= jobs.length);
      if (b !== undefined && take(now.map((l) => l.filter((x) => x !== b)))) better = true;
      if (b === undefined)
        for (const j of cuts) {
          yield;
          const base = now;
          for (const k of can[j]!) for (let p = 0; p <= base[k]!.length; p++) if (now === base && take(base.map((l, q) => (q === k ? [...l.slice(0, p), t.half.get(j)!, ...l.slice(p)] : l)))) better = true;
          if (now !== base) break;
        }
    }
    offer(now);
  }
  const byDue = [...all].sort((a, b) => (jobs[a]!.due ?? Infinity) - (jobs[b]!.due ?? Infinity) || a - b);
  yield* improve(first, 4000);
  yield* improve(asGiven(t, byDue, can), 4000);

  // ── 모든 차례 ──
  let nodes = 0;
  const plan: number[][] = machines.map(() => []);
  const used = new Uint8Array(t.jobs.length);
  /** 이번에 나눠 보는 작업(없으면 -1)과 그 뒤쪽 토막, 걸 것 모두. 앞쪽 토막을 번호가 작은 기계에 둔다(두 토막은 같은 것이다) */
  let [cut, tail] = [-1, -1];
  let lots = all;
  let front = -1;
  /** 이미 건 앞쪽 토막의 늦음과 끝나는 때(하나만 만든다고 본 것): 뒤쪽 토막은 이보다 늦은 만큼만 더한다 */
  let [frontOver, frontAt] = [0, 0];
  const spots = (j: number, k: number): number[] => can[j]!.filter((q) => q >= k && (j === tail ? q > (front < 0 ? k : front) : j !== cut || can[j]!.some((x) => x > q)));
  /** 아무리 짧아도 드는 초: 나눈 토막은 하나만 만든다고 본다 */
  const least = (j: number): number => (j === cut || j === tail ? jobs[cut]!.sec - (jobs[cut]!.split!.parts - 1) * jobs[cut]!.split!.each : t.jobs[j]!.sec);
  /** 앞에서 이미 쓴(또는 늘 꽂힌) 것 */
  const seen = new Uint16Array(ask.items.length);
  for (const l of t.start) for (const i of l) seen[i]!++;
  const [H, P, L] = SPOTS[ask.goal];
  const refit = ask.refit ?? 0;
  /** 앞에서 이미 물린 고정구마다의 수 */
  const held = new Map<string, number>();
  const hold = (f: string | null | undefined, n: number): void => void (f && held.set(f, (held.get(f) ?? 0) + n));
  for (const m of machines) hold(m.fixture, 1);
  function* walk(k: number, sec: number, puts: number, now: Score): Generator<void, boolean> {
    if (++nodes > most) return false;
    if (!(nodes & 63)) yield;
    const rest = lots.filter((j) => !used[j]);
    if (!rest.length) {
      if (cut >= 0) offer(plan);
      else {
        tried++;
        if (less(now, mark)) [best, mark] = [plan.map((l) => [...l]), [...now]];
      }
      return true;
    }
    // ── 이보다 나을 수 없는 값 ──
    const low: Score = [...now];
    const fresh = new Set<number>();
    /** 적어도 한 번은 더 바꿔야 하는 고정구. 이름이 없으면 작업마다 */
    const jigs = new Set<string | number>();
    let work = 0;
    /** 나눈 작업의 늦음: 두 토막 가운데 큰 것 */
    let pair = frontOver;
    for (const j of rest) {
      let over = Infinity;
      for (const q of spots(j, k)) over = Math.min(over, lateBy(t, j, q, (q === k ? sec : t.jobs[j]!.needs.filter((i) => !t.start[q]!.includes(i)).length * ask.swap) + least(j)));
      // 지난 기계에만 걸 수 있는 작업이 남았다
      if (over === Infinity) return true;
      if (j === cut || j === tail) pair = Math.max(pair, over);
      else {
        if (over) low[0]++;
        low[1] += over;
      }
      for (const i of t.jobs[j]!.needs) if (!seen[i]) fresh.add(i);
      const jig = t.jobs[j]!.fixture ?? null;
      if (jig === null) jigs.add(j);
      else if (!held.get(jig)) jigs.add(jig);
      work += least(j);
    }
    if (pair && !frontOver) low[0]++;
    low[1] += pair - frontOver;
    const more = fresh.size * ask.swap + jigs.size * refit;
    low[H] += more;
    low[P] += fresh.size;
    if (k === machines.length - 1) low[L] = Math.max(low[L], realTime(t, k, sec + work + more));
    if (!less(low, mark)) return true;
    const next = rest
      .filter((j) => spots(j, k).includes(k) && (j !== tail || front >= 0))
      .map((j) => {
        plan[k]!.push(j);
        const put = mount(t, k, plan[k]!).reduce((n, x) => n + x.put.length, 0) - puts;
        const jig = refits(t, k, plan[k]!).at(-1) ? refit : 0;
        plan[k]!.pop();
        return [put, j, put * ask.swap + jig] as const;
      })
      .sort((a, b) => a[2] - b[2] || a[0] - b[0] || (t.jobs[a[1]]!.due ?? Infinity) - (t.jobs[b[1]]!.due ?? Infinity) || a[1] - b[1]);
    for (const [put, j, hand] of next) {
      const to = sec + hand + least(j);
      const over = lateBy(t, j, k, to);
      const at = realTime(t, k, to);
      const s: Score = [...now];
      const [had, was] = j === tail ? [frontOver, frontAt] : [0, 0];
      if (over && !had) s[0]++;
      s[1] += Math.max(0, over - had);
      s[H] += hand;
      s[P] += put;
      s[L] = Math.max(s[L], at);
      s[5] += Math.max(0, at - was);
      plan[k]!.push(j);
      used[j] = 1;
      if (j === cut) [front, frontOver, frontAt] = [k, over, at];
      for (const i of t.jobs[j]!.needs) seen[i]!++;
      hold(t.jobs[j]!.fixture, 1);
      const ok = yield* walk(k, to, puts + put, s);
      for (const i of t.jobs[j]!.needs) seen[i]!--;
      hold(t.jobs[j]!.fixture, -1);
      if (j === cut) [front, frontOver, frontAt] = [-1, 0, 0];
      used[j] = 0;
      plan[k]!.pop();
      if (!ok) return false;
    }
    return k + 1 < machines.length ? yield* walk(k + 1, 0, 0, now) : true;
  }
  let exact = yield* walk(0, 0, 0, [0, 0, 0, 0, 0, 0]);
  for (const j of cuts) {
    if (!exact) break;
    [cut, tail] = [j, t.half.get(j)!];
    lots = [...all, tail];
    exact = yield* walk(0, 0, 0, [0, 0, 0, 0, 0, 0]);
  }
  if (!exact) {
    // 다 볼 수 없으면 뒤섞은 데서 다시 고쳐 간다. 같은 물음에는 늘 같은 답이 나오게 정해 둔 수로 섞는다
    let seed = 638;
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (const stop = tried + tries; tried < stop; ) {
      const order = [...all];
      for (let i = order.length - 1; i > 0; i--) {
        const q = random(i + 1);
        [order[i], order[q]] = [order[q]!, order[i]!];
      }
      const from = random(3) ? best.map((l) => [...l]) : asGiven(t, order, can);
      for (let q = 0; q < 3; q++) {
        const j = order[q % order.length]!;
        const base = from.map((l) => l.filter((x) => x !== j));
        const k = can[j]![random(can[j]!.length)]!;
        base[k]!.splice(random(base[k]!.length + 1), 0, j);
        base.forEach((l, i) => (from[i] = l));
        if (!apart(from)) from.forEach((l, i) => (from[i] = l.filter((x) => x < jobs.length)));
      }
      yield* improve(from, 6000);
    }
  }

  // ── 답 ──
  const { share, cut: split } = weigh(t, best);
  /** 나눈 작업의 토막마다 끝나는 때 */
  const shut: [lot: number, at: number][] = [];
  const rows = best.map((seq, k): QueueRow[] => {
    let sec = 0;
    const jigs = refits(t, k, seq);
    return mount(t, k, seq).map((step, p) => {
      const lot = seq[p]!;
      const job = t.whole[lot]!;
      const from = sec;
      const run = from + step.put.length * ask.swap + (jigs[p] ? refit : 0);
      sec = run + secOf(t, lot, share, split);
      const { due } = jobs[job]!;
      if (job === split) shut.push([lot, realTime(t, k, sec)]);
      return { ...step, job, parts: job === split ? (lot === job ? share : jobs[job]!.split!.parts - share) : null, refit: jigs[p]!, from, run, to: sec, late: lateBy(t, lot, k, sec) ? clockOf(machines[k]!, sec, ask.off, true).day - due! : 0, closes: true };
    });
  });
  // 주문은 늦게 끝나는 토막에서 끝난다(같으면 앞의 것)
  if (shut.length === 2) {
    const early = shut[1]![1] > shut[0]![1] + 1e-9 ? shut[0]![0] : shut[1]![0];
    rows.forEach((l, k) => l.forEach((r, p) => (r.closes = best[k]![p] !== early)));
  }
  const ends = rows.map((l, k) => [...l.reduce((on, r) => {
    for (const i of r.out) on.delete(i);
    for (const i of r.put) on.add(i);
    return on;
  }, new Set(t.start[k]))]);
  return { rows, puts: rows.flat().reduce((n, r) => n + r.put.length, 0), late: mark[0], exact, tried, given: { puts: given[P], late: given[0] }, left, twice: twiceOf(t, rows), shared: sharedOf(t, rows), ends };
}

/** 두 기계에 같은 때 꽂혀 있어야 하는 공구: 꽂은 때부터 (빼기 전에) 마지막으로 쓴 때까지가 겹치는 것 */
function twiceOf(t: Table, rows: readonly (readonly QueueRow[])[]): number[] {
  const { items, machines, off, jobs } = t.ask;
  interface Span {
    machine: number;
    from: number;
    to: number;
    item: number;
    /** 처음부터 꽂혀 있던 것 */
    had: boolean;
  }
  const spans = new Map<string, Span[]>();
  const add = (item: number, machine: number, from: number, to: number, had: boolean): void => void spans.set(items[item]!.id, [...(spans.get(items[item]!.id) ?? []), { machine, from, to, item, had }]);
  rows.forEach((l, k) => {
    const m = machines[k]!;
    const at = (sec: number, end: boolean): number => {
      const c = clockOf(m, sec, off, end);
      return c.day + c.sec / m.day;
    };
    if (l.length) for (const i of m.fixed) add(i, k, at(0, false), Infinity, true);
    const start = new Set(t.start[k]);
    const on = new Map<number, [from: number, to: number, had: boolean]>();
    for (const r of l) {
      for (const i of r.out) {
        const s = on.get(i);
        if (s) add(i, k, ...s);
        on.delete(i);
        start.delete(i);
      }
      for (const i of jobs[r.job]!.needs) {
        if (t.fixed[k]![i]) continue;
        const [from, , had] = on.get(i) ?? [at(start.has(i) ? 0 : r.from, false), 0, start.has(i)];
        on.set(i, [from, at(r.to, true), had]);
      }
    }
    for (const [i, s] of on) add(i, k, ...s);
  });
  return [...spans].filter(([, l]) => l.some((a, i) => l.some((b, j) => i < j && a.machine !== b.machine && !(a.had && b.had) && a.from < b.to - 1e-9 && b.from < a.to - 1e-9))).map(([, l]) => l[0]!.item);
}

/** 두 기계에 같은 때 물려 있어야 하는 고정구: 물리기 시작한 때부터 그 고정구의 마지막 작업이 끝나는 때까지가 겹치는 것 */
function sharedOf(t: Table, rows: readonly (readonly QueueRow[])[]): string[] {
  const { machines, off, jobs } = t.ask;
  const spans = new Map<string, [machine: number, from: number, to: number][]>();
  rows.forEach((l, k) => {
    const at = (sec: number, end: boolean): number => {
      const c = clockOf(machines[k]!, sec, off, end);
      return c.day + c.sec / machines[k]!.day;
    };
    for (const r of l) {
      const jig = jobs[r.job]!.fixture;
      if (!jig) continue;
      const own = spans.get(jig) ?? [];
      spans.set(jig, own);
      if (r.refit || own.at(-1)?.[0] !== k) own.push([k, at(r.from, false), at(r.to, true)]);
      else own.at(-1)![2] = at(r.to, true);
    }
  });
  return [...spans].filter(([, l]) => l.some((a, i) => l.some((b, j) => i < j && a[0] !== b[0] && a[1] < b[2] - 1e-9 && b[1] < a[2] - 1e-9))).map(([jig]) => jig);
}
