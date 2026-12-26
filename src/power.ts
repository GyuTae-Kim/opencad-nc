/**
 * 634차: 깎는 힘과 동력 — 토막마다 무는 양(밀링 sim/bite.ts, 선반 sim/turn.ts)과 사용자가 넣은 비절삭 저항에서 동력 · 토크 · 힘을 셈해 기계와 공구의 한도와 견준다(순수 셈 — 화면은 app/power-ui.ts).
 * **앱이 아는 값은 없다**: 재료의 저항도 기계의 한도도 사용자가 넣는다. 셈한 값은 무디지 않은 날의 정격 식이고, 안전하다는 보증이 아니다.
 *
 * | 값 | 셈 |
 * |---|---|
 * | 부피율 Q | 단면 × 이송(mm³/분). 선반은 한 바퀴에 걷어 내는 살 × 회전수 |
 * | 칩의 평균 두께 h | 날 하나의 이송 × 단면 ÷ 날이 닿은 겉. 평 엔드밀이면 Sandvik의 hm = 360 · fz · ae ÷ (π · D · 물린 각)과 같다. 드릴은 fz · sin(끝 각의 반), 선반은 한 바퀴의 이송 × sin(절입각) |
 * | 비절삭 저항 kc | kc1 × h^(−mc)(N/mm²). mc를 비우면 kc1 그대로 |
 * | 동력 | Q × kc ÷ 60 000 000(kW) = 힘 × 속도 |
 * | 토크 | 동력 × 30 000 ÷ (π × 회전수)(N·m) |
 * | 힘 | 접선 방향의 평균: 토크 ÷ 닿은 반지름(N). 드릴은 축으로 미는 힘 0.5 × kc × (지름 ÷ 2) × fn × sin(끝 각의 반) |
 *
 * 근거: Sandvik Coromant의 「Drilling formulas and definitions」(읽음 — Pc = fn · vc · DC · kc ÷ 240 000, Mc = Pc · 30 000 ÷ (π · n), Ff = 0.5 · kc · DC/2 · fn · sin KAPR, kc = kc1 · (fz · sin KAPR)^−mc).
 * 드릴의 Pc는 Q × kc ÷ 60 000 000과 같은 식이다(Q = π/4 · D² · fn · n). 앞각의 몫(1 − γ0/100)은 넣지 않는다: 0도인 날의 값이라, 앞각이 큰 날은 이보다 적게 든다.
 *
 * 기계의 한도: 동력(kW, 효율을 곱함)과 토크(N·m)와, 회전수마다의 토크 표. 표의 사이는 **동력**을 곧게 이어 읽는다: 토크가 고른 데도 동력이 고른 데도 그렇게 하면 꼭 맞는다.
 *
 * 일의 양: 토막 수(표에서 자리 찾기는 표의 줄 수만큼)
 */
import { BITE_CUT, type Bites } from './sim/bite';

/** 재료: 비절삭 저항(N/mm², 칩 두께 1 mm · 폭 1 mm일 때)과 지수 */
export interface Stuff {
  kc: number | null;
  mc: number | null;
}
/** 기계의 주축 */
export interface Spindle {
  /** 동력(kW)과 거기서 날까지의 효율(%), 가장 큰 토크(N·m) */
  kw: number | null;
  eff: number | null;
  nm: number | null;
  /** [회전수, 토크(N·m)] */
  table: [number, number][];
}
/** 공구에서 아는 것 */
export interface PowerTool {
  /** 날 수(모르면 0). 드릴은 모르면 2로 본다 */
  teeth: number;
  /** 드릴이면 끝 각의 반(도). 아니면 0 */
  drill: number;
  /** 날의 절입각(도, 선반만) */
  kappa: number;
  /** 견딜 힘(N) */
  force: number | null;
  /** 지름(문서 단위) */
  dia: number;
  /** 끝에서 high만큼 위까지의 날 가운데 가장 굵은 지름(문서 단위) */
  wide(high: number): number;
}
/** 토막 하나에서 잰 것(mm · 분). 재료와 기계를 바꿔도 그대로다 */
export interface PowerCut {
  move: number;
  /** 깎은 시간(초) */
  sec: number;
  spin: number;
  /** 부피율(mm³/분)과 칩의 평균 두께(mm, 날 수를 몰라 셈할 수 없으면 0). 옆날과 바닥 */
  side: number;
  thick: number;
  down: number;
  flat: number;
  /** 칸의 어림까지 더하면 몇 배 */
  over: number;
  /** 힘을 셈하는 지름(mm). 드릴이면 음수(축으로 미는 힘) */
  dia: number;
  /** 드릴: 한 바퀴의 이송 × sin(끝 각의 반), 지름 가운데 깎는 몫 */
  push: number;
}
export type PowerLack = 'spin' | 'feed' | 'teeth' | 'tap' | 'thread' | 'size' | 'thin';
export interface PowerCuts {
  /** 토막의 번호 → cuts의 자리(없으면 −1) */
  of: Int32Array;
  cuts: PowerCut[];
  /** 셈하지 못한 까닭마다의 토막 수 · 처음 이동 · 공구 */
  lack: Map<PowerLack, { count: number; move: number; tools: Set<number> }>;
}
/** 토막 하나의 답 */
export interface Power {
  kw: number;
  nm: number;
  /** 접선 방향의 힘이나 드릴의 축으로 미는 힘(N) */
  newton: number;
}
interface PowerLimit {
  /** 그 회전수에서 날에 닿는 동력(kW)과 토크(N·m). 모르면 Infinity */
  kw: number;
  nm: number;
  /** 표보다 빠른 회전수 */
  fast: boolean;
}

const kcOf = ({ kc, mc }: Stuff, thick: number): number => (mc ? kc! * thick ** -mc : kc!);
const RAD = Math.PI / 180;

export function powerOf(c: PowerCut, s: Stuff): Power {
  const [side, flat] = [c.side ? kcOf(s, c.thick) : 0, c.down ? kcOf(s, c.flat) : 0];
  const kw = (c.side * side + c.down * flat) / 6e7;
  const nm = (kw * 3e4) / (Math.PI * c.spin);
  return { kw, nm, newton: c.dia < 0 ? 0.25 * flat * -c.dia * c.push : (2000 * nm) / c.dia };
}

/** 회전수 n에서의 한도 */
export function limitAt({ kw, eff, nm, table }: Spindle, n: number): PowerLimit {
  const least = { kw: Infinity, nm: Infinity, fast: false };
  const torque = (t: number): void => {
    least.nm = Math.min(least.nm, t);
    least.kw = Math.min(least.kw, (t * Math.PI * n) / 3e4);
  };
  if (kw) {
    const p = (kw * (eff ?? 100)) / 100;
    least.kw = p;
    least.nm = (p * 3e4) / (Math.PI * n);
  }
  if (nm) torque(nm);
  if (table.length) {
    /** 바로 아래와 바로 위의 줄 */
    let [low, high]: ([number, number] | null)[] = [null, null];
    for (const x of table) {
      if (x[0] < n && !(low && low[0] >= x[0])) low = x;
      if (x[0] >= n && !(high && high[0] <= x[0])) high = x;
    }
    if (!low) torque(high![1]);
    else if (!high) {
      // 표보다 빠르면 마지막 줄의 동력이 이어지는 것으로 본다
      least.fast = n > low[0] * (1 + 1e-6);
      torque((low[1] * low[0]) / n);
    } else {
      const [[a, s], [b, t]] = [low, high];
      torque((a * s + ((b * t - a * s) * (n - a)) / (b - a)) / n);
    }
  }
  return least;
}
/** 한도의 몇 배인가(가장 많이 쓰는 것과 그 몫). 한도가 없으면 null */
export function loadOf(p: Power, l: PowerLimit, force: number | null): { times: number; what: 'kw' | 'nm' | 'newton' } | null {
  // 동력과 토크의 몫은 같은 회전수에서 늘 같다: 어느 한도에 걸렸는지만 말이 다르다
  const list = [[p.kw / l.kw, 'kw'], [p.nm / l.nm, 'nm'], [force ? p.newton / force : 0, 'newton']] as const;
  const top = list.reduce((a, b) => (b[0] > a[0] * (1 + 1e-9) ? b : a));
  return top[0] > 0 ? { times: top[0], what: top[1] } : null;
}
/** 이 토막의 이송을 몇 배로 하면 times배인 것이 한도에 맞는가: 이송을 r배로 하면 칩도 r배 얇아져 힘은 r^(1 − mc)배다 */
export const feedFor = (times: number, s: Stuff): number => (1 / times) ** (1 / (1 - Math.min(0.9, s.mc ?? 0)));

const lacks = (out: PowerCuts, why: PowerLack, move: number, tool: number): void => {
  const had = out.lack.get(why);
  if (had) [had.count, had.tools] = [had.count + 1, had.tools.add(tool)];
  else out.lack.set(why, { count: 1, move, tools: new Set([tool]) });
};

/** 밀링의 토막들. speed = 이동마다 이송 속도(문서 단위/분, 모르면 0), mm = 문서 단위 1이 몇 mm */
export function millCuts(b: Bites, m: { tool: ArrayLike<number>; spindle: ArrayLike<number> }, speed: ArrayLike<number>, mm: number, toolOf: (n: number) => PowerTool, o: { taps: readonly number[]; skip(tool: number, down: boolean): PowerLack | null; thin: boolean }): PowerCuts {
  const out: PowerCuts = { of: new Int32Array(b.count).fill(-1), cuts: [], lack: new Map() };
  const taps = new Set(o.taps.filter((_, i) => i % 3 === 0));
  for (let p = 0; p < b.count; p++) {
    // 이송으로 곧장 올라오는 길(탭 · 보링)은 바닥이 누르지 않는다
    if (b.state[p] !== BITE_CUT || (b.down[p] && !(b.push[p]! > 0))) continue;
    const i = b.move[p]!;
    const n = m.tool[i]!;
    const t = toolOf(n);
    const spin = Math.abs(m.spindle[i]!);
    const vf = speed[i]! * mm;
    const down = !!b.down[p];
    const teeth = t.teeth || (t.drill ? 2 : 0);
    const why = taps.has(i) ? 'tap' : (o.skip(n, down) ?? (!(spin > 0) ? 'spin' : !(vf > 0) ? 'feed' : !teeth && o.thin ? 'teeth' : null));
    if (why) {
      lacks(out, why, i, n);
      continue;
    }
    const [area, push] = [b.area[p]! * mm * mm, b.push[p]! * mm * mm];
    const fn = vf / spin;
    const chip = (part: number, skin: number): number => (teeth && skin > 0 ? ((fn / teeth) * part) / (skin * mm * mm) : 0);
    const side = Math.max(0, area - push);
    out.of[p] = out.cuts.length;
    const full = (Math.PI * (t.dia * mm) ** 2) / 4;
    out.cuts.push({
      move: i,
      sec: ((b.len[p]! * mm) / vf) * 60,
      spin,
      side: side * vf,
      thick: chip(side, b.skin[p]!),
      down: push * vf,
      flat: chip(push, b.press[p]!),
      over: b.over[p]! / Math.max(1e-12, b.area[p]!),
      // 미리 뚫은 구멍을 넓히면 날의 바깥쪽만 깎는다. 지름의 6분의 1보다 가는 구멍은 없는 것으로 본다(칸의 어림이 거기에 든다)
      dia: down && t.drill ? -t.dia * mm : Math.max(1e-6, t.wide(b.depth[p]!) * mm),
      push: down && t.drill ? fn * Math.sin(t.drill * RAD) * (push > 0.97 * full ? 1 : 1 - Math.sqrt(1 - push / full)) : 0,
    });
  }
  return out;
}

/** 선반의 토막들(sim/turn.ts TurnBites) */
export interface TurnBites {
  /** 여섯씩 [이동, 걷어 낸 부피, 단면, 길이, 적힌 X(반지름)의 가운데, 갈래(0 축을 따라 · 1 앞면을 따라 · 2 곧장, 드릴이면 3)] */
  rows: number[];
  /** 635차: 토막마다 넷씩 [처음 X, 처음 Z, 끝 X, 끝 Z](적힌 점의 자리 — 3D에 칠할 때) */
  path: number[];
}
export function turnCuts(b: TurnBites, m: { tool: ArrayLike<number> }, o: { feed: ArrayLike<number>; spins: Record<'spin' | 'css' | 'cap', ArrayLike<number>>; inch: boolean }, toolOf: (n: number) => PowerTool): PowerCuts {
  const mm = o.inch ? 25.4 : 1;
  const out: PowerCuts = { of: new Int32Array(b.rows.length / 6).fill(-1), cuts: [], lack: new Map() };
  for (let k = 0; k < b.rows.length; k += 6) {
    const [i, volume, area, len, x, way] = b.rows.slice(k, k + 6) as [number, number, number, number, number, number];
    const n = m.tool[i]!;
    const t = toolOf(n);
    const fn = o.feed[i]! * mm;
    const css = o.spins.css[i]!;
    // 주속 일정: 그 X에서의 회전수(최고 회전수에 걸리면 그것)
    const spin = css ? Math.min(o.spins.cap[i]! || Infinity, (css * (o.inch ? 304.8 : 1000)) / (2 * Math.PI * Math.max(1e-6, x * mm))) : o.spins.spin[i]!;
    const why = !(spin > 0) ? 'spin' : !(fn > 0) ? 'feed' : null;
    if (why) {
      lacks(out, why, i, n);
      continue;
    }
    const rate = ((volume * mm ** 3) / (len * mm)) * fn * spin;
    // 걷어 낸 살의 부피 ÷ 단면 = 한 바퀴의 둘레: 힘은 거기에 걸린다
    const round = (volume * mm) / Math.max(1e-12, area);
    const drill = way === 3;
    const thick = fn * (drill ? Math.sin(t.drill * RAD) / (t.teeth || 2) : way === 2 ? 1 : Math.sin(t.kappa * RAD));
    out.of[k / 6] = out.cuts.length;
    out.cuts.push({ move: i, sec: ((len * mm) / (fn * spin)) * 60, spin, side: drill ? 0 : rate, thick: drill ? 0 : thick, down: drill ? rate : 0, flat: drill ? thick : 0, over: 1, dia: drill ? -t.dia * mm : round / Math.PI, push: drill ? fn * Math.sin(t.drill * RAD) : 0 });
  }
  return out;
}
