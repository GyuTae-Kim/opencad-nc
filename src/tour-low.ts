/**
 * 636차: 물러나는 높이를 사이클을 적은 줄에서 낮춘다(순수 셈 — src/tour.ts가 부른다).
 *
 * G-code의 G98 · G99는 구멍마다 고를 수 있지만, 나머지는 사이클의 값 하나가 거기서 나온 모든 구멍의 것이다:
 *
 * | 꼴 | 고치는 데 | 뚫고 나서 가는 높이 |
 * |---|---|---|
 * | `MCALL CYCLE8x(RTP, RFP, SDIS, …)` | RTP = RFP + SDIS | 기준면 + 안전 거리 |
 * | `CYCL DEF 200 … Q204`(220 · 221도) | Q204 = Q200 | 안전 거리 |
 * | `CYCL CALL PAT`(637차) | Q204 = Q200, 부르는 줄의 앞뒤에 `GLOBAL DEF 125 … Q345`의 1과 0 | 안전 거리 |
 * | 부프로그램의 자리 목록이나 K · L · 볼트 구멍을 쓰는 G-code | 사이클 줄의 G98 → G99 | R점 |
 *
 * `CYCL CALL PAT`은 부를 때의 높이와 Q204 가운데 높은 데로 오간다(heidenhain.ts cycleCallPat). 부르기 앞의 높이를 낮추면 첫 자리로 가는 길까지 낮아지므로, 2차 안전 거리로만 오가게 하는 Q345=1을 그 부르기에만 켠다.
 * 줄을 더하는 것은 이것뿐이다: Heidenhain은 줄 번호로 건너뛰지 않고(LBL), 번호는 다시 매긴다.
 *
 * 그래서 마지막 구멍도 낮게 끝난다. 그 밖에는 줄을 더하지 않으므로, 뒤의 줄이 **높이를 먼저 올릴 때만** 낮춘다(exitsOf). 옆으로 먼저 가거나 비스듬히 가면 까닭을 말하고 그대로 둔다.
 * 자리 줄마다 부르는 `CYCLE81(…)`은 구멍마다 RTP가 있어 G98 · G99처럼 다음 구멍까지만 낮춘다(tour.ts).
 *
 * 일의 양: 구멍을 낸 이동 뒤에 옆으로 가거나 올라가기까지의 이동(모두 더해도 이동 수).
 */
import { FLAG_MACHINE_EST, MOVE_RAPID, type NcHoles } from './model';
import { heiLine, sieLine } from './words';

const LOW = {
  value: '물러나는 높이나 안전 거리를 변수나 식으로 적었거나 안전 거리가 0입니다',
  tail: '마지막 구멍 뒤에서 높이를 먼저 올리지 않고 옆으로 갑니다. 낮추면 그 길도 낮아집니다',
  level: '구멍마다 윗면의 높이가 다릅니다',
  own: '자리 줄에 G98이나 G99가 따로 있거나, 뒤의 사이클이 앞의 G98을 물려받습니다',
  pat: 'CYCL CALL PAT을 부르기 앞의 높이가 2차 안전 거리(Q204)보다 낮거나, 이 프로그램이 Q345를 스스로 바꿉니다',
  hit: '낮추면 공구가 소재나 고정구에 닿습니다',
} as const;
export type LowKeep = keyof typeof LOW;
export const lowText = (k: LowKeep): string => LOW[k];

/** 물러나는 높이를 적은 줄 하나와, 거기서 나온 구멍들(뚫는 차례) */
export interface TourDef {
  /** 사이클을 적은 줄 */
  line: number;
  /** 고칠 글: 그 줄의 [from, end)를 text로(G-code는 만들 때 정한다) */
  at: number;
  from: number;
  end: number;
  text: string;
  holes: number[];
  /** 부프로그램 · 되풀이 · 한 줄에 여럿이라 묶지 않은 구멍의 수 */
  loose: number;
  tool: number;
  cycle: number;
  why: LowKeep | null;
  /** G-code: 낮춘 뒤에 G98을 다시 적어야 하는 줄(없으면 -1) */
  then: number;
  /** 637차: 이 사이클을 부르는 CYCL CALL PAT의 줄들과, 앞뒤에 Q345를 켜고 끄는 줄을 더해야 하나 */
  pats: number[];
  lift: boolean;
}
/** CYCL CALL PAT의 앞과 뒤에 더하는 줄 */
export const AROUND = ['GLOBAL DEF 125 POSITIONING Q345=+1 ;SELECT POS. HEIGHT', 'GLOBAL DEF 125 POSITIONING Q345=+0 ;SELECT POS. HEIGHT'] as const;

const plainNumber = (t: string): number | null => (/^\s*[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s*$/.test(t) ? Number(t) : t.trim() ? null : 0);
const tidy = (v: number): string => String(Number(v.toFixed(6)) + 0);

/** Sinumerik: 첫 자리(RTP)와 그것을 기준면 + 안전 거리로 낮춘 글. 고칠 수 없으면 null */
export function rtpOf(t: string): { from: number; end: number; text: string } | null {
  const call = sieLine(t).tokens.find((w) => w.as === 'call' && /^CYCLE8/.test(w.c));
  if (!call) return null;
  const cells: [from: number, end: number][] = [];
  let [deep, from] = [0, call.from + 1];
  for (let i = call.from; i < call.end; i++) {
    const c = t[i];
    if (c === '(' || c === '[') deep++;
    else if (c === ')' || c === ']') deep--;
    if ((c === ',' && deep === 1) || (c === ')' && !deep)) {
      cells.push([from, i]);
      from = i + 1;
    }
  }
  const [rtp, rfp, sdis] = [0, 1, 2].map((k) => (cells[k] ? plainNumber(t.slice(...cells[k]!)) : 0));
  if (rtp === null || rfp === null || !sdis || rtp! <= rfp! || !cells[0] || cells[0][1] === cells[0][0]) return null;
  const cell = t.slice(...cells[0]);
  const lead = /^\s*/.exec(cell)![0].length;
  const at = cells[0][0] + lead;
  return { from: at, end: at + cell.trim().length, text: tidy(rfp! + Math.abs(sdis)) };
}

/** Heidenhain: 사이클 정의의 줄들 [line, end)에서 Q204의 자리와 Q200의 글. Q204가 없으면 undefined, 고칠 수 없으면 null */
export function q204Of(text: (line: number) => string, line: number, end: number): { at: number; from: number; end: number; text: string } | null | undefined {
  const got = new Map<string, { at: number; from: number; end: number; t: string }>();
  for (let l = line; l < end; l++) {
    const t = text(l);
    const code = t.slice(0, heiLine(t, l > line).note);
    for (const m of code.matchAll(/(^|[^A-Z\d])(Q20[04])\s*=\s*([^\s;~]*)/gi)) {
      const from = m.index + m[0].length - m[3]!.length;
      got.set(m[2]!.toUpperCase(), { at: l, from, end: from + m[3]!.length, t: m[3]! });
    }
  }
  const [high, near] = [got.get('Q204'), got.get('Q200')];
  if (!high) return undefined;
  if (!near || plainNumber(high.t) === null || !plainNumber(near.t)) return null;
  return { at: high.at, from: high.from, end: high.end, text: near.t };
}

interface Exit {
  /** 뚫고 나온 높이와 R점(축을 따라) */
  out: number;
  top: number;
  /** 낮춘 높이에서: next = 그대로 다음 구멍으로, free = 먼저 올라감, bad = 다른 데로 옆으로 감 */
  go: 'next' | 'free' | 'bad';
}
/** 구멍마다 뚫고 나온 뒤에 어디로 가는가 */
export function exitsOf(m: { count: number; kind: Uint8Array; points: Float64Array; flags: Uint16Array; tool: Int32Array }, holes: NcHoles, near: number, stepEnd: (move: number) => number): Exit[] {
  const at = (l: Float64Array, i: number): [number, number, number] => [l[i * 3]!, l[i * 3 + 1]!, l[i * 3 + 2]!];
  const out: Exit[] = [];
  for (let h = 0; h < holes.count; h++) {
    const [top, bottom] = [at(holes.top, h), at(holes.bottom, h)];
    const deep = Math.hypot(top[0] - bottom[0], top[1] - bottom[1], top[2] - bottom[2]) || 1;
    const axis = top.map((v, q) => (v - bottom[q]!) / deep);
    const high = (p: readonly number[]): number => p[0]! * axis[0]! + p[1]! * axis[1]! + p[2]! * axis[2]!;
    const first = holes.move[h]!;
    const next = h + 1 < holes.count ? holes.move[h + 1]! : m.count;
    // 이 구멍의 이동들: 같은 줄 안에서 다음 구멍 앞까지. 그 가운데 가장 높은 데가 나온 높이다
    const last = Math.min(next, stepEnd(first));
    let [level, j] = [-Infinity, last];
    for (let i = first; i < last; i++) {
      const v = high(at(m.points, i + 1));
      if (v > level + near) [level, j] = [v, i + 1];
    }
    const e: Exit = { out: level, top: high(top), go: 'free' };
    out.push(e);
    let [crossed, slanted] = [false, false];
    for (let i = j; i < next; i++) {
      const [p, q] = [at(m.points, i), at(m.points, i + 1)];
      const [a, b] = [high(p), high(q)];
      const side = Math.hypot(q[0] - p[0] - axis[0]! * (b - a), q[1] - p[1] - axis[1]! * (b - a), q[2] - p[2] - axis[2]! * (b - a)) > near;
      if (!side) {
        // 637차: 그 자리에서 이송으로 오르내리는 것은 낮은 데서 시작하게 된다(G80 뒤의 G1 Z0.1)
        if (m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST) && Math.abs(b - a) > near) {
          slanted = true;
          break;
        }
        if (b > level + near || (m.flags[i]! & FLAG_MACHINE_EST && b >= a)) break;
        continue;
      }
      if (Math.abs(b - level) > near || Math.abs(a - level) > near || m.kind[i] !== MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) {
        slanted = true;
        break;
      }
      crossed = true;
    }
    if (crossed || slanted) e.go = !slanted && h + 1 < holes.count && m.tool[first] === m.tool[next] && reaches(next) ? 'next' : 'bad';
    /** 나온 높이로만 가서 다음 구멍에 닿는가 */
    function reaches(to: number): boolean {
      const [t2, b2] = [at(holes.top, h + 1), at(holes.bottom, h + 1)];
      const d2 = Math.hypot(t2[0] - b2[0], t2[1] - b2[1], t2[2] - b2[2]) || 1;
      if (t2.some((v, q) => Math.abs((v - b2[q]!) / d2 - axis[q]!) > 1e-6) || high(t2) > e.top + near) return false;
      for (let i = j; i < to; i++) if (m.kind[i] !== MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST || high(at(m.points, i + 1)) > level + near) return false;
      return true;
    }
  }
  return out;
}
