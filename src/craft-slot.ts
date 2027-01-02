/**
 * 658차: 홈 깎기 — 키 홈 · 긴 구멍 · T홈의 길(순수 셈). 글은 craft-write.ts, 다시 읽어 재는 것은 craft-slot-check.ts, 화면은 src/app/craft-slot-ui.ts다.
 *
 * 홈은 **가운데 줄** 하나와 폭이다. 막힌 끝은 반지름이 폭의 반인 둥근 끝이고, 트인 끝은 줄을 그대로 늘여 공구가 빠져나간다. 줄은 부드럽게 이어진 선과 원호여야 한다(꺾인 데에서는 홈의 안쪽 귀가 생기므로 짓지 않는다).
 * 그러면 벽에서 같은 거리만큼 떨어진 길이 꼭 선과 원호다: 공구의 가운데는 줄에서 **δ = (폭 − 공구의 지름) ÷ 2** 떨어져 벽을 만진다.
 *
 * | 가공 | 길 |
 * |---|---|
 * | slot(곧은 벽: 키 홈 · 긴 구멍 · T홈의 목) | 층마다 가운데를 지나고, 벽마다 다듬질할 살(skin)을 남기는 데까지 옆으로 넓힌다. 다 내려간 뒤 온 깊이에서 두 벽을 한 바퀴로 다듬는다: 안을 한쪽으로 도니 **두 벽이 모두 같은 쪽(하향이나 상향)으로** 깎인다 |
 * | tee(T홈의 머리) | 트인 끝의 밖이나 넓은 구멍에서만 내려가고 올라온다. 가운데를 지난 뒤 머리의 폭까지 옆으로 넓히고, 날이 머리의 높이보다 낮으면 높이를 나눈다. 살 속에서는 급속으로 가지 않는다 |
 *
 * 폭의 공차가 있으면 폭은 공차의 가운데다. 공차가 있는 홈을 다듬지 않고 한 번에 깎지 않는다: 한 벽은 하향, 한 벽은 상향이라 두 벽이 다르게 나온다.
 *
 * **트인 끝**(mouth): 끝점의 바로 밖이 그 깊이까지 비어 있어야 하고(소재의 밖이나 앞의 가공이 더 깊이 깎은 데), 줄을 늘여 공구가 여유(clear)까지 모두 빠져나가는 첫 자리까지 간다.
 * 여유는 공구의 둘레에서 남은 살(소재에서 앞의 가공이 깎은 데를 뺀 것)까지다. 659차부터 넣은 값보다 작은 자리를 내주지 않는다.
 * 비스듬히 트인 끝의 늦게 끝나는 벽도 그동안 다 깎인다. 빠져나가는 길에 맞은편 벽이나 섬이 있으면 짓지 않는다.
 *
 * **고리 모양의 홈**(659차 — O링 홈): 줄이 닫혀 있다(ring). 끝이 없으므로 넣고 뺄 데도 없이 줄을 돌며 비스듬히 내려가고, 층마다 바깥쪽과 안쪽으로 번갈아 넓힌다. 바깥벽은 반시계로, 안벽은 시계로 돌아 두 벽이 모두 하향이다.
 * 다듬질은 벽마다 접하는 원호로 들어가고 나와, 벽에 공구가 멈춘 자국을 내지 않는다. 바닥까지 뚫으면 가운데가 떨어지므로 짓지 않는다. 밑이 넓은 고리 홈은 커터를 넣을 구멍이 있어야 해 짓지 않는다.
 *
 * **더브테일**(660차): 길과 넣을 데는 T홈의 머리 그대로이고 높이를 나누지 않는다. 바닥과 옆면의 각이 α인 커터는 바닥에서 h만큼 위에서 반지름이 h ÷ tan α만큼 가늘다. 그래서
 * 윗면의 폭 = 바닥의 폭 − 2 × 깊이 ÷ tan α이고, 먼저 파는 곧은 홈은 이보다 넓을 수 없다. 폭은 모두 **날의 끝이 뾰족할 때의 귀**에서 잰다: 끝이 반지름 ρ로 둥근 커터는 재어 본 지름보다 2ρ(cot(α ÷ 2) − 1)만큼 굵은 커터가 낸 옆면을 낸다.
 * 재는 법: 지름 P의 핀 둘을 바닥의 두 귀에 대면 핀과 핀 사이는 바닥의 폭 − P(1 + cot(α ÷ 2))다.
 *
 * 일의 양: 층 수 × 토막 수 + 줄의 길이 ÷ (폭 ÷ 8) × 곁의 토막 수.
 */
import { Walls, Way, holds, type DrawStep } from './craft-draw';
import type { Air } from './craft-edge';
import { stretched } from './craft-line';
import { areaOf, reversed } from './outline';
import { Road, Shelf, arcEdge, distanceTo, headingAt, lengthOf, lineEdge, part, pointAt, shifted, type Edge, type P2, type Rim } from './rest-curve';

/** T홈의 머리를 깎을 때만: 목의 폭, 머리의 높이, 커터의 목의 지름, 날 끝에서 굵은 자루까지 */
export interface SlotHead {
  neck: number;
  high: number;
  shank: number;
  reach: number;
  /** 660차: 더브테일이면 바닥과 옆면 사이의 각(도). high와 reach는 날의 높이다 */
  slant?: number;
}
export interface SlotDraw {
  /** 가운데 줄. 막힌 끝이면 둥근 끝의 가운데까지 */
  line: Edge[];
  /** 659차: 고리 모양이다(line이 닫혀 있다). open과 holes는 쓰지 않는다 */
  ring?: boolean;
  /** 두 끝이 트였는가 */
  open: readonly [boolean, boolean];
  /** 막힌 끝점에 이미 뚫려 있는 넓은 구멍의 지름(T홈의 머리에서만 본다) */
  holes: readonly [number | null, number | null];
  /** 깎을 폭(공차가 있으면 그 가운데)과, 넣은 폭과 허용차(위, 아래) */
  wide: number;
  size: number;
  fit: readonly [up: number, low: number] | null;
  /** 벽마다 다듬질로 걷을 살. 0이면 다듬지 않는다 */
  skin: number;
  /** 날의 높이(공구의 끝에서) */
  flute: number;
  head: SlotHead | null;
}
export type SlotReason = 'slot-short' | 'slot-bend' | 'slot-curve' | 'slot-self' | 'slot-thin' | 'slot-tight' | 'slot-long' | 'slot-inside' | 'slot-mouth' | 'slot-side' | 'ring-through' | 'ring-small' | 'tee-none' | 'tee-wide' | 'tee-neck' | 'tee-tall' | 'tee-reach' | 'tee-through' | 'tee-flange' | 'tee-shallow' | 'tee-hole' | 'tee-shut' | 'dove-angle' | 'dove-cone' | 'dove-tall' | 'dove-neck' | 'dove-through' | 'deep-ramp' | 'many';
interface SlotAsk {
  slot: SlotDraw;
  dia: number;
  top: number;
  floor: number;
  /** 층마다의 높이(slot에서만) */
  zs: number[];
  /** 옆으로 먹는 폭의 한도 */
  side: number;
  up: boolean;
  /** 비스듬히 내려가는 각의 탄젠트. 곧게면 null */
  tan: number | null;
  bottom: number;
  safe: number;
  gap: number;
  clear: number;
  mm: number;
  /** 소재의 네모까지(안이면 +) */
  inside(x: number, y: number): number;
  /** 그 높이까지 비어 있는가(소재의 밖 · 앞의 가공이 깎은 데) */
  air: Pick<Air, 'clear' | 'disc'>;
}
export interface SlotMade {
  steps: DrawStep[];
  /** 트인 끝에서 늘인 가운데 줄과, 넣은 홈의 둘레(늘이지 않은 것) */
  road: Edge[];
  rim: Edge[];
  /** 줄에서 가장 멀리 간 거리(δ)와, 옆으로 나눈 겹의 수와 그 폭, 머리의 높이마다의 Z */
  half: number;
  rings: number;
  step: number;
  levels: number[];
  /** 홈의 벽에서 소재의 옆까지 남는 가장 얇은 살과 그 벽의 자리 */
  side: { x: number; y: number; t: number } | null;
}

/** 꺾였다고 볼 각(라디안)과, 겹치는 몫 */
const BEND = 1e-3;
const LAP = 0.98;
/** 비스듬히 내려가려면 줄이 이보다 길어야 한다(공구 지름의 몇 배) */
const ROOM = 0.5;
/** 커터의 목과 홈의 벽, 커터의 머리와 넣을 구멍 사이에 있어야 하는 틈(mm) */
export const SLOT_GAP = 0.1;

const cot = (deg: number): number => 1 / Math.tan((deg * Math.PI) / 180);
/** 660차: 바닥에서 high만큼 위의 더브테일의 폭(커터의 지름도 같다) */
export const doveAt = (wide: number, high: number, slant: number): number => wide - 2 * high * cot(slant);
/** 끝이 둥근 더브테일 커터의 재어 본 지름에서, 옆면과 바닥을 늘여 만나는 귀의 지름 */
export const doveDia = (dia: number, tip: number, slant: number): number => dia + 2 * tip * (cot(slant / 2) - 1);
/** 바닥의 두 귀에 지름 pin의 핀을 대었을 때 핀과 핀 사이. high = 핀이 옆면에 닿는 높이 */
export const pinsOf = (wide: number, slant: number, pin: number): { gap: number; high: number } => ({ gap: wide - pin * (1 + cot(slant / 2)), high: (pin / 2) * (1 + Math.cos((slant * Math.PI) / 180)) });

const headOf = (l: readonly Edge[]): P2 => [l[0]!.ax, l[0]!.ay];
const tailOf = (l: readonly Edge[]): P2 => [l[l.length - 1]!.bx, l[l.length - 1]!.by];
const slotLength = (l: readonly Edge[]): number => l.reduce((q, e) => q + lengthOf(e), 0);
/** 공차 안의 폭인 공구로 다듬지 않고 한 번에 깎는가: 그러면 홈의 폭은 공구의 지름이다 */
const plain = (s: SlotDraw, dia: number): boolean => !s.head && !s.skin && !!s.fit && dia <= s.size + s.fit[0] + 1e-9 && dia >= s.size + s.fit[1] - 1e-9;
/** 다 깎은 홈의 폭 */
export const slotWidth = (s: SlotDraw, dia: number): number => (plain(s, dia) ? dia : s.wide);
/** 줄의 왼쪽으로 v만큼 옮긴 것. 토막의 이음매는 끝자리만 어긋난다 */
function moved(l: readonly Edge[], v: number): Edge[] {
  if (Math.abs(v) < 1e-12) return [...l];
  const out: Edge[] = [];
  for (const e of l) {
    const s = shifted(e, v)!;
    const was = out[out.length - 1];
    if (!was || Math.hypot(was.bx - s.ax, was.by - s.ay) < 1e-9) out.push(s);
    else if (!s.r) out.push(lineEdge(was.bx, was.by, s.bx, s.by));
    else out.push(lineEdge(was.bx, was.by, s.ax, s.ay), s);
  }
  return out;
}
/** 줄의 끝을 오른쪽 v에서 왼쪽 v로 도는 것: 막혔으면 반 바퀴, 트였으면 밖에서 곧게. 반지름이 적는 자리의 몇 칸뿐인 원호는 반올림에 꼴을 잃으므로(tiny) 45도씩 곧게 */
function cap(l: readonly Edge[], v: number, open: boolean, tiny: number): Edge[] {
  const [[x, y], [hx, hy]] = [tailOf(l), headingAt(l[l.length - 1]!, 1)];
  if (open) return [lineEdge(x + hy * v, y - hx * v, x - hy * v, y + hx * v)];
  const e = arcEdge(x, y, v, Math.atan2(-hx, hy), Math.PI);
  return v >= tiny ? [e] : [0, 1, 2, 3].map((k) => lineEdge(...(pointAt(e, k / 4) as [number, number]), ...(pointAt(e, (k + 1) / 4) as [number, number])));
}
/** 줄에서 v만큼 떨어져 도는 고리. 줄의 끝의 옆에서 시작해 거기서 끝난다. up이면 시계 방향(상향) */
function ring(l: readonly Edge[], v: number, open: readonly [boolean, boolean], up: boolean, tiny: number): Edge[] {
  const back = reversed(l);
  const [far, near, right, left] = [cap(l, v, open[1], tiny), cap(back, v, open[0], tiny), moved(l, -v), moved(back, -v)];
  return up ? reversed([...left, ...near, ...right, ...far]) : [...far, ...left, ...near, ...right];
}
/** 홈의 둘레. 고리 모양이면 바깥벽과 안벽을 이어 적은 것이다(slotRims로 나눈다) */
export const slotRim = (s: Pick<SlotDraw, 'line' | 'open' | 'ring'>, half: number): Edge[] => (s.ring ? [...moved(s.line, half), ...moved(s.line, -half)] : ring(s.line, half, s.open, false, 0));
/** 닫힌 줄을 바깥으로 by만큼 옮긴 것(안으로면 −). 굽은 데의 반지름보다 많이 들어가 옮길 수 없으면 빈 줄: 짧다고 말하게 한다 */
export function ringLine(l: readonly Edge[], by: number): Edge[] {
  const ccw = areaOf(l) > 0 ? [...l] : reversed(l);
  if (Math.abs(by) < 1e-12) return ccw;
  return ccw.some((e) => e.r && e.r + Math.sign(e.sweep) * by <= 1e-9) ? [] : moved(ccw, -by);
}
/** 그림에 그릴 둘레들 */
export const slotRims = (s: Pick<SlotDraw, 'ring'>, rim: readonly Edge[]): Edge[][] => (s.ring ? [rim.slice(0, rim.length / 2), rim.slice(rim.length / 2)] : [[...rim]]);

/** 줄이 홈이 될 수 있는가: 길이 · 꺾임 · 굽은 정도 · 스스로 붙음 */
function shapeFault(l: readonly Edge[], half: number, fine: number, ring = false): [SlotReason, ...number[]] | null {
  if (!l.length || slotLength(l) < fine) return ['slot-short', ...(l.length ? headOf(l) : [0, 0])];
  for (const [k, e] of l.entries()) {
    const next = l[k + 1] ?? (ring ? l[0] : undefined);
    if (next) {
      const [[ax, ay], [bx, by]] = [headingAt(e, 1), headingAt(next, 0)];
      const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
      if (turn > BEND) return ['slot-bend', e.bx, e.by, (turn * 180) / Math.PI];
    }
    if (e.r && e.r < half + fine) return ['slot-curve', ...pointAt(e, 0.5), e.r, half];
  }
  // 반지름이 폭의 반보다 큰 줄에서는, 줄을 따라 폭 × π ÷ 2보다 먼 두 점이 폭보다 가까울 수 없다. 그러면 홈이 저와 붙은 것이다
  const shelf = new Shelf<number>(2 * half);
  const bits: { e: Edge; at: number }[] = [];
  let at = 0;
  for (const e of l) {
    const len = lengthOf(e);
    const n = Math.max(1, Math.ceil(len / half));
    for (let i = 0; i < n; i++) bits.push({ e: part(e, i / n, (i + 1) / n), at: at + (len * i) / n });
    at += len;
  }
  for (const [k, { e }] of bits.entries()) shelf.add(e, k);
  for (const { e, at: from } of bits)
    for (const s of [0, 0.5]) {
      const [x, y] = pointAt(e, s);
      const here = from + lengthOf(e) * s;
      let hit = false;
      shelf.near(x, y, 2 * half, (_, k) => {
        const b = bits[k]!;
        const along = Math.min(Math.abs(b.at - here), Math.abs(b.at + lengthOf(b.e) - here));
        // 고리에서는 두 쪽 가운데 가까운 쪽으로
        const far = ring ? Math.min(along, at - Math.max(Math.abs(b.at - here), Math.abs(b.at + lengthOf(b.e) - here))) : along;
        hit = far > Math.PI * half + 1e-9 && distanceTo(b.e, x, y) < 2 * half - fine;
        return hit;
      });
      if (hit) return ['slot-self', x, y];
    }
  return null;
}

/**
 * 트인 끝에서 줄을 얼마나 늘여야 공구가 모두 빠져나가나. 끝의 바로 밖이 비어 있지 않거나(inside), 빠져나갈 자리가 없으면(mouth) 까닭.
 * 끝에서 잰 (u, v)의 그물에서 본다: u는 나가는 쪽, v는 옆
 */
function mouth(a: SlotAsk, [x, y]: P2, [hx, hy]: P2, half: number, z: number): number | [SlotReason, ...number[]] {
  const r = a.dia / 2;
  const d = Math.max(0, half - r);
  const c = Math.max(a.clear, SLOT_GAP / a.mm);
  if (!a.air.clear(x, y, z)) return ['slot-inside', x, y];
  const step = Math.min(r / 6, Math.max(c / 1.5, r / 16));
  const far = Math.ceil((4 * (half + r) + c) / step);
  const wide = Math.ceil((d + r + c) / step);
  /** 그물의 마디마다 비어 있나: 0 모름, 1 비었음, 2 살 */
  const [rows, base] = [2 * wide + 1, wide + 1];
  const seen = new Uint8Array((far + 2 * base + 1) * rows);
  const clear = (i: number, j: number): boolean => {
    const k = (i + base) * rows + j + wide;
    return (seen[k] ||= a.air.clear(x + hx * i * step - hy * j * step, y + hy * i * step + hx * j * step, z) ? 1 : 2) === 1;
  };
  /** t만큼 나갔을 때 공구와 여유가 닿는 데가 모두 비어 있나 */
  const free = (i: number): boolean => {
    for (let j = -wide; j <= wide; j++) {
      const reach = (r + c) ** 2 - Math.max(0, Math.abs(j * step) - d) ** 2;
      if (reach < 0) continue;
      const w = Math.sqrt(reach) / step;
      for (let k = Math.ceil(i - w); k <= i + w; k++) if (!clear(k, j)) return false;
    }
    return true;
  };
  /** 그물의 사이까지: 남은 살의 귀가 그물보다 가늘 수 있다. 앞 판은 테두리를 5도마다 보아 넣은 여유보다 0.3 mm 가까운 자리를 내주었다 */
  const round = (t: number): boolean => {
    const [u, v] = [x + hx * t, y + hy * t];
    return a.air.disc(u + hy * d, v - hx * d, u - hy * d, v + hx * d, r + c, z);
  };
  for (let i = 0; i <= far; i++) {
    if (!free(i) || !round(i * step)) continue;
    // 거기까지 가는 동안, 비었다가 다시 나오는 살(맞은편 벽이나 섬)을 깎지 않는가
    for (let j = -wide; j <= wide; j++) {
      if (Math.abs(j * step) > half) continue;
      let was = false;
      for (let k = 0; k <= i; k++) {
        const on = clear(k, j);
        if (was && !on) return ['slot-mouth', x, y, 2 * (r + c)];
        was = on;
      }
    }
    return i * step;
  }
  return ['slot-mouth', x, y, 2 * (r + c)];
}

/**
 * 홈의 옆과 소재의 옆 사이. 벽과 막힌 끝이 소재 밖으로 나가면 까닭(slot-side). 트인 끝의 곁에서는 벽이 소재 밖에서 시작해도 된다:
 * 비스듬히 트이면 한 벽이 늦게 들어온다. 줄이 소재에 드는 데에서 폭의 반 × 3.8(15도로 비스듬한 것)까지만 그렇게 본다
 */
function flank(a: SlotAsk, half: number, fine: number): SlotMade['side'] | [SlotReason, ...number[]] {
  const { line, open } = a.slot;
  const L = slotLength(line);
  const road = new Road<Rim>({ edges: [...line], of: line.map((e) => ({ e, side: 1 })), closed: false });
  const n = Math.min(4000, Math.max(8, Math.ceil(L / (half / 16))));
  const spots = Array.from({ length: n + 1 }, (_, k) => {
    const [[x, y], [hx, hy]] = [road.at((L * k) / n), road.heading((L * k) / n)];
    return { x, y, room: a.inside(x, y), walls: [a.inside(x - hy * half, y + hx * half), a.inside(x + hy * half, y - hx * half)] as const };
  });
  /** 트인 끝에서부터, 벽이 아직 소재 밖이어도 되는 데 */
  const free = new Uint8Array(n + 1);
  for (const k of [0, 1] as const) {
    if (!open[k]) continue;
    const at = (i: number): number => (k ? n - i : i);
    let zero = 0;
    while (zero < n && spots[at(zero)]!.room <= 0) zero++;
    for (let i = 0; i <= n && ((i - zero) * L) / n <= 3.8 * half; i++) {
      const { walls } = spots[at(i)]!;
      if (i >= zero && walls[0] > fine && walls[1] > fine) break;
      free[at(i)] = 1;
    }
  }
  for (const [k, q] of spots.entries()) if (!free[k] && (q.walls[0] < -fine || q.walls[1] < -fine)) return ['slot-side', q.x, q.y];
  for (const k of [0, 1] as const) {
    if (open[k] || a.slot.ring) continue;
    const q = spots[k ? n : 0]!;
    const [hx, hy] = road.heading(k ? L : 0);
    for (let i = -6; i <= 6; i++) {
      const g = Math.atan2(k ? hy : -hy, k ? hx : -hx) + (i * Math.PI) / 12;
      if (a.inside(q.x + half * Math.cos(g), q.y + half * Math.sin(g)) < -fine) return ['slot-side', q.x, q.y];
    }
  }
  // 얇은 살: 벽에서 벽에 곧게, 막힌 끝에서는 둥근 끝의 바깥쪽으로 소재의 옆까지. 비스듬히 트인 끝의 곁에서는 뾰족해지는 것이 맞으므로 세지 않는다
  let best: SlotMade['side'] = null;
  const ray = (x: number, y: number, ux: number, uy: number): void => {
    let [lo, hi] = [0, half];
    while (a.inside(x + ux * hi, y + uy * hi) > 0) hi *= 2;
    if (best && a.inside(x + ux * best.t, y + uy * best.t) > 0) return;
    for (let k = 0; k < 40; k++) ((mid) => (a.inside(x + ux * mid, y + uy * mid) > 0 ? (lo = mid) : (hi = mid)))((lo + hi) / 2);
    best = { x, y, t: lo };
  };
  const slant = ([0, 1] as const).map((k) => open[k] && spots[k ? n : 0]!.room < half && Math.abs(spots[k ? n : 0]!.walls[0] - spots[k ? n : 0]!.walls[1]) > half / 20);
  const near = Math.ceil((3.8 * half * n) / L);
  for (const [k, q] of spots.entries()) {
    if (free[k] || (slant[0] && k < near) || (slant[1] && k > n - near)) continue;
    const [hx, hy] = road.heading((L * k) / n);
    for (const v of [1, -1]) ray(q.x - v * hy * half, q.y + v * hx * half, -v * hy, v * hx);
  }
  for (const k of [0, 1] as const) {
    if (open[k] || a.slot.ring) continue;
    const q = spots[k ? n : 0]!;
    const [hx, hy] = road.heading(k ? L : 0);
    for (let i = -6; i <= 6; i++) {
      const g = Math.atan2(k ? hy : -hy, k ? hx : -hx) + (i * Math.PI) / 12;
      ray(q.x + half * Math.cos(g), q.y + half * Math.sin(g), Math.cos(g), Math.sin(g));
    }
  }
  return best;
}

/** 옆으로 넓히는 거리들: most까지 by를 넘지 않게 고르게 */
function offsets(most: number, by: number, fine: number): number[] {
  if (most <= fine / 4) return [];
  const n = Math.ceil(most / by - 1e-9);
  return Array.from({ length: n }, (_, k) => (most * (k + 1)) / n);
}

export function* makeSlot(a: SlotAsk): Generator<void, SlotMade | [SlotReason, ...number[]]> {
  const { slot: s, mm, top, floor, up } = a;
  const fine = 0.004 / mm;
  const tiny = 0.03 / mm;
  const r = a.dia / 2;
  const tee = s.head;
  // ── 공구와 폭 ──
  const gap = SLOT_GAP / mm;
  const half = (slotWidth(s, a.dia) - a.dia) / 2;
  if (half < -1e-9) return tee ? ['tee-wide', a.dia, s.wide] : ['slot-thin', a.dia, s.wide];
  if (!tee) {
    if (s.skin && half < s.skin - 1e-9) return ['slot-tight', a.dia, s.wide - 2 * s.skin, s.skin];
    if (top - floor > s.flute + 1e-9) return ['slot-long', top - floor, s.flute];
  } else if (tee.slant !== undefined) {
    const deep = top - floor;
    if (!(tee.slant > 0 && tee.slant < 90)) return ['dove-angle', tee.slant];
    if (doveAt(a.dia, s.flute, tee.slant) <= 1e-9) return ['dove-cone', a.dia, s.flute];
    if (deep > s.flute + 1e-9) return ['dove-tall', deep, s.flute];
    if (tee.neck > doveAt(s.wide, deep, tee.slant) + 1e-9) return ['dove-neck', tee.neck, doveAt(s.wide, deep, tee.slant)];
    if (s.skin && half < s.skin - 1e-9) return ['slot-tight', a.dia, s.wide - 2 * s.skin, s.skin];
    if (floor <= a.bottom + 1e-9) return ['dove-through', floor, a.bottom];
  } else {
    if (s.wide <= tee.neck + 1e-9) return ['tee-none', s.wide, tee.neck];
    if (2 * half + tee.shank + 2 * gap > tee.neck + 1e-9) return ['tee-neck', 2 * half + tee.shank, tee.neck];
    if (s.flute > tee.high + 1e-9) return ['tee-tall', s.flute, tee.high];
    if (floor + tee.high >= top - 1e-9) return ['tee-flange', floor + tee.high, top];
    if (top - floor > tee.reach + 1e-9) return ['tee-reach', top - floor, tee.reach];
    if (floor <= a.bottom + 1e-9) return ['tee-through', floor, a.bottom];
  }
  const own = slotWidth(s, a.dia) / 2;
  if (s.ring && !s.line.length) return ['ring-small', s.wide];
  if (s.ring && floor <= a.bottom + 1e-9) return ['ring-through', floor, a.bottom];
  const fault = shapeFault(s.line, own, fine, s.ring);
  if (fault) return fault;
  yield;
  const side = flank(a, own, fine);
  if (Array.isArray(side)) return side;
  // ── 트인 끝을 늘인다 ──
  const ends = [headOf(s.line), tailOf(s.line)] as const;
  const out: number[] = [];
  for (const k of [0, 1] as const) {
    if (!s.open[k]) {
      out.push(0);
      continue;
    }
    const h = k ? headingAt(s.line[s.line.length - 1]!, 1) : headingAt(s.line[0]!, 0);
    const t = mouth(a, ends[k], k ? h : [-h[0], -h[1]], r + half, floor);
    if (Array.isArray(t)) return t;
    out.push(t);
    yield;
  }
  const reached = stretched(s.line, out[0]!, out[1]!)!;
  const made = { road: reached, rim: slotRim(s, own), half, side };
  const way = new Way(5e4 / mm, fine);
  const lap = Math.min(a.side, LAP * a.dia);
  if (s.ring) return yield* looped(a, made, way, offsets(half - s.skin, lap, fine), fine, tiny);
  let L = reached;
  let open = [...s.open] as [boolean, boolean];
  const turn = (): void => {
    L = reversed(L);
    open = [open[1], open[0]];
  };
  const off = (l: readonly Edge[], v: number): P2 => {
    const [[x, y], [hx, hy]] = [tailOf(l), headingAt(l[l.length - 1]!, 1)];
    return up ? [x - hy * v, y + hx * v] : [x + hy * v, y - hx * v];
  };
  /** 줄의 끝에서 옆으로 한 겹씩 넓힌다 */
  const widen = (list: readonly number[], z: number): void => {
    for (const v of list) {
      way.to(2, ...(off(L, v) as [number, number]), z);
      way.run(2, ring(L, v, open, up, tiny), z);
    }
  };
  let begun = false;
  const hop = ([x, y]: P2, was: number): void => {
    if (begun) {
      way.to(0, way.x, way.y, a.safe);
      way.to(0, x, y, a.safe);
      way.to(0, x, y, Math.min(a.safe, was + a.gap));
    }
    begun = true;
  };

  if (tee) {
    // ── 넣을 데 ──
    const rim = r + gap;
    const fits = (k: 0 | 1): boolean => {
      if (s.open[k]) return true;
      const [x, y] = ends[k];
      const bore = s.holes[k];
      return (bore !== null && bore / 2 >= rim - 1e-9) || a.air.disc(x, y, x, y, rim, floor);
    };
    const enter: [boolean, boolean] = [fits(0), fits(1)];
    if (!enter[0] && !enter[1]) {
      const small = Math.max(s.holes[0] ?? 0, s.holes[1] ?? 0);
      return small ? ['tee-hole', small, 2 * rim] : ['tee-shut', 2 * rim];
    }
    if (!enter[0]) turn();
    const gates = enter[0] ? enter : ([enter[1], enter[0]] as [boolean, boolean]);
    const dove = tee.slant !== undefined;
    const list = s.skin ? [...offsets(half - s.skin, lap, fine), half] : offsets(half, lap, fine);
    // ── 커터의 목이 지나는 데가 비어 있나 ── 더브테일의 커터는 윗면까지 날이다
    const shank = tee.shank / 2 + gap / 2;
    const near = (x: number, y: number): boolean => s.holes.some((d, k) => d !== null && Math.hypot(x - ends[k]![0], y - ends[k]![1]) <= d / 2 - 1e-9);
    let n = 0;
    for (const e of dove ? [] : [L, ...list.slice(-1).map((v) => ring(L, v, open, up, tiny))].flat()) {
      const m = Math.max(1, Math.ceil(lengthOf(e) / (shank / 2)));
      for (let i = 0; i <= m; i++) {
        if (++n % 512 === 0) yield;
        const [x, y] = pointAt(e, i / m);
        for (let q = 0; q < 12; q++) {
          const [u, v] = [x + shank * Math.cos((q * Math.PI) / 6), y + shank * Math.sin((q * Math.PI) / 6)];
          if (!near(u, v) && !a.air.clear(u, v, floor + s.flute)) return ['tee-shallow', x, y, floor + s.flute];
        }
      }
    }
    // ── 길: 낮은 데부터 ──
    const tall = dove ? 0 : tee.high - s.flute;
    const rows = tall > 1e-9 ? Math.ceil(tall / (LAP * s.flute) - 1e-9) : 0;
    const levels = Array.from({ length: rows + 1 }, (_, k) => (k === rows && rows ? floor + tall : floor + (tall * k) / Math.max(1, rows)));
    if (levels.length * (list.length + 1) * (L.length + 4) * 2 > 1e6) return ['many', levels.length];
    for (const z of levels) {
      way.to(1, ...(headOf(L) as [number, number]), z);
      way.run(2, L, z);
      widen(list, z);
      if (list.length) way.to(2, ...(tailOf(L) as [number, number]), z);
      if (gates[1]) {
        turn();
        gates.reverse();
      } else way.run(2, reversed(L), z);
      yield;
    }
    return { ...made, steps: way.steps, rings: list.length + 1, step: Math.max((a.dia - tee.neck) / 2, list[0] ?? 0), levels };
  }

  // ── 곧은 벽: 층마다 가운데를 지나고 다듬질할 살까지 넓힌다 ──
  if (!open[0] && open[1]) turn();
  const list = offsets(half - s.skin, lap, fine);
  const long = slotLength(L);
  if (!open[0] && a.tan !== null && long < ROOM * a.dia - fine) return ['deep-ramp', ...headOf(L), long, ROOM * a.dia];
  if (a.zs.length * (list.length + 2) * (L.length + 4) * 2 > 1e6) return ['many', a.zs.length];
  let was = top;
  for (const [k, z] of a.zs.entries()) {
    yield;
    const start = headOf(L);
    if (open[0]) {
      if (!k || open[1]) begun = true;
      else hop(start, was);
      way.to(1, start[0], start[1], z);
    } else {
      begun = true;
      way.to(1, start[0], start[1], was);
      if (a.tan === null) way.to(1, start[0], start[1], z);
      else {
        const road = new Road<Rim>({ edges: L, of: L.map((e) => ({ e, side: 1 })), closed: false });
        const walk = (from: number, to: number): Edge[] => (to < from ? reversed(road.slice(to, from).edges) : road.slice(from, to).edges);
        let [v, need] = [0, (was - z) / a.tan];
        if (need / long > 5000) return ['many', need / long];
        for (let dir = 1; need > 1e-9; dir = -dir) {
          const by = Math.min(need, dir > 0 ? long - v : v);
          if (by > 1e-9) way.sink(walk(v, v + dir * by), way.z - ((way.z - z) * by) / need);
          v += dir * by;
          need -= by;
        }
        // 나눠 더한 끝자리가 층의 높이와 다르면, 적는 자리에서 한 칸 어긋나 바닥이 기운다
        way.steps[way.steps.length - 1]!.z = way.z = z;
        if (v > 1e-9) way.run(2, walk(v, 0), z);
      }
    }
    way.run(2, L, z);
    widen(list, z);
    was = z;
    if (k === a.zs.length - 1) break;
    if (list.length && (open[1] || !open[0])) way.to(2, ...(tailOf(L) as [number, number]), z);
    if (open[1] || !open[0]) turn();
  }
  // ── 두 벽을 온 깊이에서 한 바퀴로 다듬는다 ──
  if (s.skin && open[0]) {
    const [right, left] = [moved(L, -half), reversed(moved(L, half))];
    const whole = [...right, ...cap(L, half, open[1], tiny), ...left];
    const loop = up ? reversed(whole) : whole;
    hop(headOf(loop), was);
    way.to(1, ...(headOf(loop) as [number, number]), floor);
    way.run(2, loop, floor);
  } else if (s.skin) {
    if (list.length) way.to(2, ...(tailOf(L) as [number, number]), floor);
    turn();
    const around = ring(L, half, open, up, tiny);
    const loop = new Road<Rim>({ edges: around, of: around.map((e) => ({ e, side: 1 })), closed: true });
    // 가장 긴 토막의 가운데에서 가운데 줄로부터 접하며 들어간다
    const k = L.reduce((q, e, i) => (lengthOf(e) > lengthOf(L[q]!) ? i : q), 0);
    const mid = L.slice(0, k).reduce((q, e) => q + lengthOf(e), 0) + lengthOf(L[k]!) / 2;
    const foot = pointAt(L[k]!, 0.5);
    const h = headingAt(L[k]!, 0.5);
    /** 도는 쪽: 하향이면 줄의 오른쪽을 줄의 쪽으로 간다 */
    const on = up ? [-h[1], h[0]] : [h[1], -h[0]];
    const p = [foot[0] + on[0]! * half, foot[1] + on[1]! * half] as const;
    const at = nearest(loop, p[0], p[1]);
    const [cx, cy, sign] = [p[0] - on[0]! * half, p[1] - on[1]! * half, up ? -1 : 1];
    // 원호의 가운데는 벽 길에서 half만큼 안쪽(가운데 줄 위)이다: 줄의 곧은 데면 줄 위의 점에서 시작해 줄 위의 점에서 끝난다
    const a0 = Math.atan2(p[1] - cy, p[0] - cx);
    const [come, quit] = [arcEdge(cx, cy, half, a0 - (sign * Math.PI) / 2, (sign * Math.PI) / 2), arcEdge(cx, cy, half, a0, (sign * Math.PI) / 2)];
    const walls = new Walls(Math.max(half, fine) * 4, L);
    const ok = [come, quit].every((e) => holds(e, (x, y) => -walls.dist(x, y), -half - fine / 2, fine)) && mid > half && half >= tiny;
    const walk = (from: number, to: number): Edge[] => new Road<Rim>({ edges: L, of: L.map((e) => ({ e, side: 1 })), closed: false }).slice(from, to).edges;
    way.run(2, walk(0, ok ? mid - half : mid), floor);
    if (ok) {
      way.to(2, come.ax, come.ay, floor);
      way.run(2, [{ ...come, bx: p[0], by: p[1] }], floor);
    } else way.to(2, p[0], p[1], floor);
    way.run(2, loop.slice(at, at + loop.length).edges, floor);
    if (ok) way.run(2, [{ ...quit, ax: p[0], ay: p[1] }], floor);
    else way.to(2, foot[0], foot[1], floor);
  }
  return { ...made, steps: way.steps, rings: list.length + 1 + +!!s.skin, step: a.dia, levels: [] };
}
/**
 * 659차: 고리 모양의 홈. 가장 긴 토막의 가운데에서 시작해 반시계로(상향이면 시계로) 줄을 돌며 비스듬히 내려가고, 바닥이 평평해지게 한 바퀴를 더 돈다.
 * 그 뒤 바깥쪽과 안쪽으로 한 겹씩 번갈아 넓힌다: 바깥은 온 줄과 같은 쪽으로, 안은 거꾸로 돌아 깎을 살이 늘 가는 쪽의 오른쪽(상향이면 왼쪽)에 있다.
 */
function* looped(a: SlotAsk, made: Pick<SlotMade, 'road' | 'rim' | 'half' | 'side'>, way: Way, list: readonly number[], fine: number, tiny: number): Generator<void, SlotMade | [SlotReason, ...number[]]> {
  const { slot: s, top, floor } = a;
  const { half } = made;
  const L = areaOf(s.line) > 0 === !a.up ? [...s.line] : reversed(s.line);
  const road = new Road<Rim>({ edges: L, of: L.map((e) => ({ e, side: 1 })), closed: true });
  const long = slotLength(L);
  if (a.tan !== null && long < ROOM * a.dia - fine) return ['deep-ramp', ...headOf(L), long, ROOM * a.dia];
  if (a.zs.length * (2 * list.length + 3) * (L.length + 4) * 2 > 1e6) return ['many', a.zs.length];
  // 가는 쪽의 오른쪽이 하향에서 깎을 살이다. 반시계로 돌면 오른쪽이 바깥이고, 상향이면 시계로 도니 왼쪽이 바깥이다
  const out = a.up ? 1 : -1;
  let v = ((k) => L.slice(0, k).reduce((q, e) => q + lengthOf(e), 0) + lengthOf(L[k]!) / 2)(L.reduce((q, e, i) => (lengthOf(e) > lengthOf(L[q]!) + fine ? i : q), 0));
  /**
   * 층을 시작하는 자리가 토막의 이음매에 바싹 붙으면 몇 µm짜리 토막이 생긴다: 적는 자리의 반올림에 내려가던 높이나 원호의 가운데를 잃어, 다시 읽은 것이 다르다고 나온다.
   * 이음매에서 0.5 mm(짧은 토막이면 그 1/3)와, 적는 자리로 세 칸 내려갈 만큼 떨어진 데까지 더 간다. 그만큼 더 완만하게 내려간다
   */
  const least = Math.max(0.5 / a.mm, (a.mm > 1 ? 3e-4 : 3e-3) / (a.tan ?? 1));
  const spare = (e: Edge): number => Math.min(least, lengthOf(e) / 3);
  const settle = (p: number): number => {
    let s = p % long;
    for (const [k, e] of L.entries()) {
      const len = lengthOf(e);
      if (s > len && k < L.length - 1) {
        s -= len;
        continue;
      }
      if (s < spare(e)) return p + spare(e) - s;
      return len - s < spare(e) ? p + len - s + spare(L[(k + 1) % L.length]!) : p;
    }
    return p;
  };
  const turn = (): Edge[] => road.slice(v, v + long).edges;
  /** 줄에서 비킨 고리: 바깥이면 가던 쪽으로, 안이면 거꾸로 */
  const lane = (off: number, outer: boolean): Edge[] => ((l) => (outer ? l : reversed(l)))(moved(turn(), (outer ? out : -out) * off));
  way.to(1, ...road.at(v), top);
  let was = top;
  for (const z of a.zs) {
    yield;
    if (Math.hypot(way.x - road.at(v)[0], way.y - road.at(v)[1]) > fine / 4) way.to(2, ...road.at(v), was);
    if (a.tan === null) way.to(1, ...road.at(v), z);
    else {
      if ((was - z) / a.tan / long > 5000) return ['many', (was - z) / a.tan / long];
      const need = settle(v + (was - z) / a.tan) - v;
      for (let left = need; left > 1e-9; ) {
        const by = Math.min(left, long);
        way.sink(road.slice(v, v + by).edges, way.z - ((way.z - z) * by) / left);
        v = (v + by) % long;
        left -= by;
      }
      way.steps[way.steps.length - 1]!.z = way.z = z;
    }
    way.run(2, turn(), z);
    for (const off of list)
      for (const outer of [true, false]) {
        const l = lane(off, outer);
        way.to(2, l[0]!.ax, l[0]!.ay, z);
        way.run(2, l, z);
      }
    was = z;
  }
  if (s.skin) {
    const foot = road.at(v);
    const h = road.heading(v);
    const walls = new Walls(Math.max(half, fine) * 4, L);
    for (const outer of [true, false]) {
      const l = lane(half, outer);
      const p = [l[0]!.ax, l[0]!.ay] as const;
      /** 줄에서 그 벽으로, 그리고 그 벽을 따라 도는 쪽 */
      const a0 = Math.atan2(p[1] - foot[1], p[0] - foot[0]);
      const go = outer ? h : ([-h[0], -h[1]] as const);
      const sign = Math.cos(a0) * go[1] - Math.sin(a0) * go[0] > 0 ? 1 : -1;
      const [come, quit] = [arcEdge(...foot, half, a0 - (sign * Math.PI) / 2, (sign * Math.PI) / 2), arcEdge(...foot, half, a0, (sign * Math.PI) / 2)];
      const ok = half >= tiny && [come, quit].every((e) => holds(e, (x, y) => -walls.dist(x, y), -half - fine / 2, fine));
      if (ok) {
        way.to(2, come.ax, come.ay, floor);
        way.run(2, [{ ...come, bx: p[0], by: p[1] }], floor);
      } else {
        way.to(2, ...foot, floor);
        way.to(2, ...p, floor);
      }
      way.run(2, l, floor);
      if (ok) way.run(2, [{ ...quit, ax: p[0], ay: p[1] }], floor);
      else way.to(2, ...foot, floor);
    }
  }
  return { ...made, steps: way.steps, rings: 2 * list.length + 1 + 2 * +!!s.skin, step: a.dia, levels: [] };
}
/** 닫힌 길에서 그 점이 놓인 데 */
function nearest(road: Road<Rim>, x: number, y: number): number {
  let [best, at, sum] = [Infinity, 0, 0];
  for (const e of road.c.edges) {
    const len = lengthOf(e);
    const d = distanceTo(e, x, y);
    if (d < best) {
      const s = !e.r ? ((x - e.ax) * (e.bx - e.ax) + (y - e.ay) * (e.by - e.ay)) / Math.max(1e-18, len * len) : (((Math.atan2(y - e.cy, x - e.cx) - e.a0) * Math.sign(e.sweep)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) / Math.abs(e.sweep);
      [best, at] = [d, sum + Math.min(1, Math.max(0, s)) * len];
    }
    sum += len;
  }
  return at;
}
