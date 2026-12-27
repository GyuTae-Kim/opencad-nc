/**
 * 638차: 기계에 걸 차례(순수 셈 — 화면은 src/app/queue-ui.ts).
 *
 * - **꽂는 것**(QueueItem): 공구와 그것을 부르는 번호다. 같은 공구라도 번호가 다르면 옮겨 꽂아야 하고, 번호가 같아도 다른 공구면 빼고 꽂아야 한다. 번호를 맞춰 고쳐 쓰는 곳이면
 *   번호를 null로 넣는다(공구만 본다).
 * - **뺄 공구**(mount): 자리가 모자라면 가장 늦게 다시 쓸 것을 뺀다. 다시 쓰기 전에 어차피 빼야 하는 것(번호가 부딪침)은 먼저 뺀다. 차례가 정해졌을 때 이보다 적게 꽂는 법은 없고,
 *   앞의 몇 작업까지만 보아도 그렇다(README 638차). 그래서 끝나는 때도 이보다 이를 수 없다.
 * - **차례**(planQueue): 늦는 작업이 적고, 늦는 날이 적고, 꽂는 수가 적고, 일찍 끝나는 차례로 견준다(goal 'soon'이면 끝나는 때가 꽂는 수보다 먼저). 가지를 쳐 가며 모든 차례를 대어 보고,
 *   너무 많으면 한도까지만 보고 그렇다고 한다(exact = false).
 * - **때**: 기계마다 도는 시간만 이어 센 초다. 날짜는 하루에 도는 시간과 쉬는 날로 옮긴다(clockOf · dueOf).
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
  /** 걸고 끝날 때까지 도는 초(공구를 꽂는 시간은 뺀 것) */
  sec: number;
  /** 약속한 날(1970-01-01부터의 날 수), 없으면 null */
  due: number | null;
  /** 걸 수 있는 기계 */
  on: readonly number[];
}
export interface QueueMachine {
  /** 늘 꽂아 두는 것 */
  fixed: readonly number[];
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
/** 약속한 날의 끝까지 돌 수 있는 초 */
const dueOf = (m: QueueMachine, due: number, off: number): number => workDays(m.from, due, off) * m.day;

// ───────────────────────── 꽂고 빼기 ─────────────────────────

/** 함께 꽂을 수 없는 것끼리의 표. 번호가 같은 다른 공구, 그리고 번호만 다른 같은 공구(한 벌로 본다 — 한 프로그램이 함께 부르면 그만큼 있는 것이다) */
function clashes(items: readonly QueueItem[], sets: readonly (readonly number[])[]): number[][] {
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
  return items.map((x, i) => items.flatMap((y, j) => (i === j ? [] : x.id === y.id ? (by.get(x.id)!.length > (copies.get(x.id) ?? 1) && !pairs.has(`${i} ${j}`) ? [j] : []) : x.number !== null && x.number === y.number ? [j] : [])));
}

/** 셈에 쓰는 표들. need · bar = 작업마다 [꽂는 것 → 쓰는가 · 그것과 함께 꽂을 수 없는 것을 쓰는가] */
interface Table {
  ask: QueueAsk;
  clash: number[][];
  need: Uint8Array[];
  bar: Uint8Array[];
  fixed: Uint8Array[];
}
function tableOf(ask: QueueAsk): Table {
  const n = ask.items.length;
  const clash = clashes(ask.items, [...ask.jobs.map((j) => j.needs), ...ask.machines.map((m) => m.fixed)]);
  const mark = (l: readonly number[]): Uint8Array => {
    const a = new Uint8Array(n);
    for (const i of l) a[i] = 1;
    return a;
  };
  return { ask, clash, need: ask.jobs.map((j) => mark(j.needs)), bar: ask.jobs.map((j) => mark(j.needs.flatMap((i) => clash[i]!))), fixed: ask.machines.map((m) => mark(m.fixed)) };
}

/** 작업 하나에서 꽂고 뺀 것. moved = 같은 공구를 [뺀 데, 꽂은 데]로 옮긴 것(put에도 out에도 든다) */
interface QueueStep {
  put: number[];
  out: number[];
  moved: [number, number][];
}
/** 차례대로 걸 때 작업마다 꽂고 빼는 것. 걸 수 없는 작업은 없어야 한다(cannot) */
function mount(t: Table, k: number, seq: readonly number[]): QueueStep[] {
  const { slots, fixed } = t.ask.machines[k]!;
  const on = new Set<number>(fixed);
  return seq.map((job, p) => {
    const need = t.need[job]!;
    const put = t.ask.jobs[job]!.needs.filter((i) => !on.has(i));
    const out: number[] = [];
    const moved: [number, number][] = [];
    for (const i of put)
      for (const c of t.clash[i]!) if (on.delete(c)) {
        out.push(c);
        if (t.ask.items[c]!.id === t.ask.items[i]!.id) moved.push([c, i]);
      }
    for (const i of put) on.add(i);
    if (on.size > slots) {
      const far = (i: number): number => {
        for (let q = p + 1; q < seq.length; q++) {
          if (t.need[seq[q]!]![i]) return q;
          if (t.bar[seq[q]!]![i]) break;
        }
        return Infinity;
      };
      const free = [...on].filter((i) => !need[i] && !t.fixed[k]![i]).map((i) => [far(i), i] as const).sort((a, b) => (a[0] === b[0] ? b[1] - a[1] : b[0] - a[0]));
      for (let q = 0; on.size > slots; q++) {
        on.delete(free[q]![1]);
        out.push(free[q]![1]);
      }
    }
    return { put, out, moved };
  });
}

/** 그 기계에 걸 수 없는 까닭: 자리가 모자람(모자란 수) · 늘 꽂아 두는 것과 부딪침(그 꽂는 것) */
export type Cannot = { short: number } | { fixed: number };
function cannot(t: Table, job: number, k: number): Cannot | null {
  const m = t.ask.machines[k]!;
  const hit = m.fixed.find((i) => t.bar[job]![i] && !t.need[job]![i]);
  if (hit !== undefined) return { fixed: hit };
  const n = new Set([...m.fixed, ...t.ask.jobs[job]!.needs]).size;
  return n > m.slots ? { short: n - m.slots } : null;
}

// ───────────────────────── 견주기 ─────────────────────────

/** 앞에서부터 견주는 값: 늦는 수 · 늦는 날 · (꽂는 수, 끝나는 때) · 끝나는 때의 합 */
type Score = [late: number, days: number, a: number, b: number, sum: number];
const less = (a: Score, b: Score): boolean => {
  for (let i = 0; i < 5; i++) if (Math.abs(a[i]! - b[i]!) > 1e-9) return a[i]! < b[i]!;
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
  const { due } = t.ask.jobs[job]!;
  if (due === null) return 0;
  const m = t.ask.machines[k]!;
  const over = (sec - dueOf(m, due, t.ask.off)) / m.day;
  return over * m.day > EPS ? over : 0;
};
function scoreOf(t: Table, plan: readonly (readonly number[])[]): Score {
  let [late, days, puts, last, sum] = [0, 0, 0, 0, 0];
  plan.forEach((seq, k) => {
    let sec = 0;
    mount(t, k, seq).forEach(({ put }, p) => {
      sec += put.length * t.ask.swap + t.ask.jobs[seq[p]!]!.sec;
      puts += put.length;
      const over = lateBy(t, seq[p]!, k, sec);
      if (over) late++;
      days += over;
      const at = realTime(t, k, sec);
      last = Math.max(last, at);
      sum += at;
    });
  });
  return t.ask.goal === 'few' ? [late, days, puts, last, sum] : [late, days, last, puts, sum];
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
      const sec = end[k]! + put * t.ask.swap + t.ask.jobs[j]!.sec;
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
  /** 꽂기 시작 · 돌기 시작 · 끝(기계가 도는 초) */
  from: number;
  run: number;
  to: number;
  /** 늦은 날의 수(약속한 날 뒤로 몇 날) */
  late: number;
}
export interface QueuePlan {
  /** 기계마다의 차례 */
  rows: QueueRow[][];
  puts: number;
  late: number;
  /** 모든 차례를 본 답인가, 아니면 끝까지 셈해 본 차례의 수 */
  exact: boolean;
  tried: number;
  /** 넣은 차례대로 걸었을 때의 꽂는 수와 늦는 수 */
  given: { puts: number; late: number };
  /** 어디에도 걸 수 없는 작업과 기계마다의 까닭 */
  left: { job: number; why: { machine: number; why: Cannot }[] }[];
  /** 두 기계에 같은 때 꽂혀 있어야 하는 공구(그 공구를 꽂는 것 하나) */
  twice: number[];
}

export function* planQueue(ask: QueueAsk, [most, tries] = MOST): Generator<void, QueuePlan> {
  const t = tableOf(ask);
  const { jobs, machines } = ask;
  const why = jobs.map((j, i) => j.on.map((k) => ({ machine: k, why: cannot(t, i, k) })));
  const can = why.map((l) => l.filter((x) => !x.why).map((x) => x.machine));
  const all = jobs.map((_, i) => i).filter((i) => can[i]!.length);
  const left = jobs.flatMap((_, i) => (can[i]!.length ? [] : [{ job: i, why: why[i]! as { machine: number; why: Cannot }[] }]));
  const first = asGiven(t, all, can);
  let best = first;
  let mark = scoreOf(t, first);
  let tried = 1;
  const given = mark;
  const offer = (plan: number[][]): boolean => {
    tried++;
    const s = scoreOf(t, plan);
    if (!less(s, mark)) return false;
    [best, mark] = [plan.map((l) => [...l]), s];
    return true;
  };
  /** 한 작업을 다른 자리로 옮기거나 둘을 바꿔 가며, 나아지지 않을 때까지 */
  function* improve(start: number[][], upto: number): Generator<void> {
    let now = start.map((l) => [...l]);
    let own = scoreOf(t, now);
    const stop = tried + upto;
    /** 그 작업을 건 기계 */
    const at = (j: number): number => now.reduce((k, l, q) => (l.includes(j) ? q : k), 0);
    const take = (plan: number[][]): boolean => {
      tried++;
      const s = scoreOf(t, plan);
      if (!less(s, own)) return false;
      [now, own] = [plan, s];
      return true;
    };
    for (let better = true; better && tried < stop; ) {
      better = false;
      for (const j of all) {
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
    }
    offer(now);
  }
  const byDue = [...all].sort((a, b) => (jobs[a]!.due ?? Infinity) - (jobs[b]!.due ?? Infinity) || a - b);
  yield* improve(first, 4000);
  yield* improve(asGiven(t, byDue, can), 4000);

  // ── 모든 차례 ──
  let nodes = 0;
  const plan: number[][] = machines.map(() => []);
  const used = new Uint8Array(jobs.length);
  /** 앞에서 이미 쓴(또는 늘 꽂힌) 것 */
  const seen = new Uint16Array(ask.items.length);
  for (const m of machines) for (const i of m.fixed) seen[i]!++;
  const few = ask.goal === 'few';
  function* walk(k: number, sec: number, puts: number, now: Score): Generator<void, boolean> {
    if (++nodes > most) return false;
    if (!(nodes & 63)) yield;
    const rest = all.filter((j) => !used[j]);
    if (!rest.length) {
      tried++;
      if (less(now, mark)) [best, mark] = [plan.map((l) => [...l]), [...now]];
      return true;
    }
    // ── 이보다 나을 수 없는 값 ──
    const low: Score = [...now];
    const fresh = new Set<number>();
    let work = 0;
    for (const j of rest) {
      let over = Infinity;
      for (const q of can[j]!) if (q >= k) over = Math.min(over, lateBy(t, j, q, (q === k ? sec : jobs[j]!.needs.filter((i) => !t.fixed[q]![i]).length * ask.swap) + jobs[j]!.sec));
      // 지난 기계에만 걸 수 있는 작업이 남았다
      if (over === Infinity) return true;
      if (over) low[0]++;
      low[1] += over;
      for (const i of jobs[j]!.needs) if (!seen[i]) fresh.add(i);
      work += jobs[j]!.sec;
    }
    low[few ? 2 : 3] += fresh.size;
    if (k === machines.length - 1) low[few ? 3 : 2] = Math.max(low[few ? 3 : 2], realTime(t, k, sec + work + fresh.size * ask.swap));
    if (!less(low, mark)) return true;
    const next = rest
      .filter((j) => can[j]!.includes(k))
      .map((j) => {
        plan[k]!.push(j);
        const put = mount(t, k, plan[k]!).reduce((n, x) => n + x.put.length, 0) - puts;
        plan[k]!.pop();
        return [put, j] as const;
      })
      .sort((a, b) => a[0] - b[0] || (jobs[a[1]]!.due ?? Infinity) - (jobs[b[1]]!.due ?? Infinity) || a[1] - b[1]);
    for (const [put, j] of next) {
      const to = sec + put * ask.swap + jobs[j]!.sec;
      const over = lateBy(t, j, k, to);
      const at = realTime(t, k, to);
      const s: Score = [...now];
      if (over) s[0]++;
      s[1] += over;
      s[few ? 2 : 3] += put;
      s[few ? 3 : 2] = Math.max(s[few ? 3 : 2], at);
      s[4] += at;
      plan[k]!.push(j);
      used[j] = 1;
      for (const i of jobs[j]!.needs) seen[i]!++;
      const ok = yield* walk(k, to, puts + put, s);
      for (const i of jobs[j]!.needs) seen[i]!--;
      used[j] = 0;
      plan[k]!.pop();
      if (!ok) return false;
    }
    return k + 1 < machines.length ? yield* walk(k + 1, 0, 0, now) : true;
  }
  const exact = yield* walk(0, 0, 0, [0, 0, 0, 0, 0]);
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
      }
      yield* improve(from, 6000);
    }
  }

  // ── 답 ──
  const rows = best.map((seq, k): QueueRow[] => {
    let sec = 0;
    return mount(t, k, seq).map((step, p) => {
      const from = sec;
      const run = from + step.put.length * ask.swap;
      sec = run + jobs[seq[p]!]!.sec;
      const { due } = jobs[seq[p]!]!;
      return { ...step, job: seq[p]!, from, run, to: sec, late: lateBy(t, seq[p]!, k, sec) ? clockOf(machines[k]!, sec, ask.off, true).day - due! : 0 };
    });
  });
  return { rows, puts: rows.flat().reduce((n, r) => n + r.put.length, 0), late: mark[0], exact, tried, given: { puts: given[few ? 2 : 3], late: given[0] }, left, twice: twiceOf(t, rows) };
}

/** 두 기계에 같은 때 꽂혀 있어야 하는 공구: 꽂은 때부터 (빼기 전에) 마지막으로 쓴 때까지가 겹치는 것 */
function twiceOf(t: Table, rows: readonly (readonly QueueRow[])[]): number[] {
  const { items, machines, off, jobs } = t.ask;
  const spans = new Map<string, [machine: number, from: number, to: number, item: number][]>();
  const add = (i: number, k: number, from: number, to: number): void => void spans.set(items[i]!.id, [...(spans.get(items[i]!.id) ?? []), [k, from, to, i]]);
  rows.forEach((l, k) => {
    const m = machines[k]!;
    const at = (sec: number, end: boolean): number => {
      const c = clockOf(m, sec, off, end);
      return c.day + c.sec / m.day;
    };
    if (l.length) for (const i of m.fixed) add(i, k, at(0, false), Infinity);
    const on = new Map<number, [from: number, to: number]>();
    for (const r of l) {
      for (const i of r.out) {
        const s = on.get(i);
        if (s) add(i, k, ...s);
        on.delete(i);
      }
      for (const i of jobs[r.job]!.needs) if (!t.fixed[k]![i]) on.set(i, [on.get(i)?.[0] ?? at(r.from, false), at(r.to, true)]);
    }
    for (const [i, s] of on) add(i, k, ...s);
  });
  return [...spans].filter(([, l]) => l.some((a, i) => l.some((b, j) => i < j && a[0] !== b[0] && a[1] < b[2] - 1e-9 && b[1] < a[2] - 1e-9))).map(([, l]) => l[0]![3]);
}
