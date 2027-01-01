/**
 * 655차: 나사 밀링의 길(순수 셈) — 곧은 나사, 안과 바깥, 오른나사와 왼나사. 656차: 관용 나사(1/16 테이퍼와 55도 산. 호칭과 표는 pipe-thread.ts). 글은 craft-write.ts, 다시 읽어 재는 것은 craft-thread-check.ts, 화면은 src/app/craft-thread-ui.ts다.
 *
 * 앱은 공구 · 회전수 · 날당 이송 · 밑구멍 · 나눠 깎는 몫을 지어 내지 않는다. 넣은 것에서 셈한다(T = 나사의 윗면, L = 나사의 깊이, D = 바깥지름, P = 피치, d = 공구의 지름, G = 골의 지름):
 *
 * | 셈 | 안 나사 | 바깥 나사 |
 * |---|---|---|
 * | 나선의 반지름(공구의 가운데) R | (G − d) ÷ 2 | (G + d) ÷ 2 |
 * | 이송(공구의 가운데. V = 날당 이송 × 날 수 × 회전수는 날 끝의 빠르기) | V × R ÷ (R + d/2) | V × R ÷ (R − d/2) |
 * | 들어가고 나오는 원호 | 구멍의 가운데에서 나선의 반지름을 지름으로 하는 반원 | 기둥 밖에서 반대로 도는 사분원 |
 * | 그동안의 Z | P ÷ 4 | P × r ÷ (4R) (r = 그 원호의 반지름) |
 *
 * **도는 쪽**: 위에서 보아 반시계로 돌며 올라가면 오른나사다. 그러므로 아래에서 위로 깎는 오른나사와 위에서 아래로 깎는 왼나사는 G3, 나머지 둘은 G2다.
 *
 * **들어가는 원호의 Z**: 안 나사의 반원은 구멍의 가운데를 지나는 원이라, 원 위에서 a만큼 돌면 구멍의 가운데에서 본 각은 a/2만큼 돈다(원주각). Z가 원호를 따라 고르게 가면 나선의 식 z = z0 + P × 각 ÷ 2π와 모든 데서 같다.
 * 바깥의 사분원은 나선에 닿는 데에서 기울기가 같게 한다. 거기서 멀어지는 동안의 차이는 날이 물러난 거리의 기울기(tan 30°)보다 작아 산을 더 파지 않는다.
 *
 * **산이 모든 각에서 온전하려면**: 나선에서 산의 가운데는 각마다 P만큼 다른 높이에 있다. 깊이 L까지 온전하게 하려면 가장 깊은 데가 T − L − P/2에서 시작해야 하고, 위로는 T + P/2까지 가야 한다. 그래서 공구의 끝은
 * T − L − 3P/4 − (앞 끝에서 첫 산의 가운데까지)까지 내려간다(들어가거나 나오는 원호의 P/4까지).
 *
 * **여러 산짜리**: 한 바퀴에 산의 수 N만큼을 함께 낸다. 모자라면 N × P씩 건너뛰어 되풀이한다. 한 산짜리는 이어서 돈다.
 *
 * **골의 지름**: 60도 산에서 유효지름(D − 0.649519 P)의 자리에 골의 폭이 P/2가 되게 하는 지름이다. 날 끝의 평평한 폭 w에서: 유효지름 ± (P/2 − w) × √3 ÷ 2의 두 배. 안 나사에서 w = P/8이면 꼭 D이고, 바깥 나사에서 w = P/4이면 D − 1.082532 P다.
 *
 * **더 파이는 양**(overOf): 날은 나선을 따라 기울지 않고 곧게 서서 도므로, 나선에서 비켜난 각에서도 같은 자리를 스쳐 골의 옆면을 조금 더 깎는다. 공구가 나사의 지름에 가까울수록 커진다.
 *
 * **테이퍼**(656차): 지름들(바깥지름 · 골 · 밑구멍)은 모두 **기준면**에서 잰 것이고, 거기서 z만큼 내려가면 z ÷ 16만큼 줄어든다(넓은 쪽이 늘 위). 기준면은 부품의 면이다: 모따기의 밑이 아니고, 카운터보어가 있으면 그 바닥이다(drop).
 * 그래서 나선의 반지름도 산의 높이에 따라 z ÷ 32씩 바뀐다. 한 바퀴를 90도씩 넷으로 나눠, 토막의 끝마다 반지름과 높이가 꼭 식에 있게 하고 그 두 끝을 90도로 잇는 원호를 적는다
 * (가운데는 구멍의 가운데에서 P ÷ 256 × √2쯤 비켜난다. 토막의 사이에서 식과 벌어지는 것은 P의 0.0002배가 안 된다).
 *
 * | 공구 | 길 |
 * |---|---|
 * | 한 산짜리 | 이어서 도는 나선. 어느 나사에나 쓴다 |
 * | 1/16 테이퍼로 놓인 여러 산짜리 | 한 바퀴. 산마다 지름이 이미 테이퍼에 맞으므로 같은 나선이 모든 산에 맞는다. 공구의 지름은 맨 앞 산의 것이다 |
 * | 곧게 놓인 여러 산짜리 | 테이퍼 나사에는 짓지 않는다: 산마다 지름이 같아 계단이 진다 |
 *
 * **산의 꼭대기**: 끝만 깎는 날이면 산의 꼭대기는 밑구멍 그대로다. 곧은 밑구멍이 기준면의 안지름보다 가늘면 입구의 산이 수나사의 골에 걸리므로 짓지 않는다. 온 산형의 날은 꼭대기까지 깎으므로 가장 깊은 산의 안지름까지 가늘어도 된다.
 *
 * | 산 | 유효지름 | 안지름까지 | 골의 지름이 나올 수 있는 데(유효지름에서) |
 * |---|---|---|---|
 * | 60도(M · UN) | D − 0.6495 P | D − 1.0825 P | + 0.6495 P ~ 0.8660 P |
 * | 55도(Rc · Rp · G) | D − 0.6403 P | D − 1.2807 P | + 0.6403 P(규격의 둥근 끝) ~ 0.9605 P(뾰족한 끝) |
 * | 60도(NPT) | E1 | E1 − 0.8 P | + 0.6495 P ~ 0.8660 P. 규격의 것은 0.8 P |
 *
 * 일의 양: 자리 × 나눠 깎는 횟수 × 바퀴 수.
 */
import type { CraftPart } from './craft';
import { PIPE, type PipeKind } from './pipe-thread';

/** 656차: 관용 나사에만 있는 것 */
export interface PipeMill {
  kind: PipeKind;
  /** 손으로 조이는 길이(기준 길이)와, 그 뒤로 더 조일 길이(곧은 나사면 0) */
  gauge: number;
  more: number;
  /** 밑구멍도 1/16 테이퍼인가(지름은 기준면에서) */
  cone: boolean;
  /** 윗면에서 기준면까지(카운터보어의 깊이) */
  drop: number;
  /** 공구: 산의 온 각(도), 온 산형인가(산의 꼭대기까지 깎나), 여러 산이 1/16 테이퍼로 놓였나 */
  angle: number;
  full: boolean;
  slant: boolean;
}
export interface ThreadMill {
  /** 나사. 656차: 관용 나사면 지름은 기준면의 것이고, NPT의 dia는 E1 + 0.8 P다 */
  side: 'in' | 'out';
  dia: number;
  pitch: number;
  left: boolean;
  /** 윗면에서 잰, 모든 각에서 산이 온전할 깊이 */
  depth: number;
  /** 밑구멍의 지름(안)이나 기둥의 지름(바깥)과, 낼 골의 지름 */
  bare: number;
  root: number;
  /** 공구의 끝이 이보다 낮게 가면 안 되는 Z(막힌 구멍이면 드릴의 온 지름이 끝나는 데, 관통이면 받침, 바깥이면 기둥 밑의 바닥) */
  floor: number;
  /** 거기서 뗄 거리 */
  spare: number;
  /** 아래에서 위로 */
  up: boolean;
  /** 나눠 깎는 몫(지름 쪽 깊이의 몫. 합이 1) */
  shares: readonly number[];
  /** 공구: 축을 따라 놓인 산의 수, 앞 끝에서 첫 산의 가운데까지, 날 수, 날당 이송 */
  rows: number;
  tip: number;
  teeth: number;
  load: number;
  /** 목의 지름과, 날 끝에서 굵은 자루까지의 길이(날이 있는 길이 안에서만 쓰면 null) */
  neck: number | null;
  reach: number | null;
  /** 밑구멍이나 기둥이 이미 나 있다(앞의 가공이 내지 않았다) */
  made: boolean;
  /** 바깥: 기둥의 어느 쪽에서 들어가는가(0 X+ · 1 Y+ · 2 X− · 3 Y−) */
  from: 0 | 1 | 2 | 3;
  pipe?: PipeMill | null;
}
/** 낸 길에서 화면과 견줌이 쓰는 것 */
export interface ThreadMade {
  /** 횟수마다: 낸 골의 지름, 나선의 반지름, 공구 가운데의 이송, 들어가고 나오는 원호의 반지름과 이송 */
  passes: { dia: number; r: number; feed: number; lead: number; slow: number; /** 656차: 테이퍼면 가장 낮은 데의 반지름 */ low?: number }[];
  /** 656차: 테이퍼의 나선 — 기준면의 Z, 높이 1마다 반지름이 느는 양, 밑구멍에 닿기만 하는 반지름(이보다 좁히지 않는다), 날 끝의 빠르기, 공구의 반지름, 이송을 적는 자리 */
  cone?: { face: number; slope: number; least: number; speed: number; rc: number; grain: number };
  /** 가장 깊은 산의 가운데가 가는 Z(나선의 끝)와, 공구의 끝이 가는 가장 낮은 Z */
  deep: number;
  low: number;
  /** 한 번 들어가 도는 바퀴 수, 건너뛰며 되풀이하는 수 */
  turns: number;
  blocks: number;
  /** 도는 쪽(+1 = G3) */
  way: 1 | -1;
}
export type ThreadReason = 'mill-thin' | 'mill-big' | 'mill-boss' | 'mill-root' | 'mill-fit' | 'mill-floor' | 'mill-neck' | 'mill-neck-none' | 'mill-reach' | 'mill-share' | 'mill-deep' | 'mill-angle' | 'mill-upright' | 'mill-slant' | 'mill-male' | 'mill-hand' | 'mill-cone' | 'mill-crest' | 'mill-shallow';

const QUARTER = Math.PI / 2;
/** 60도 산의 높이(피치의 몇 배)와, 바깥지름에서 유효지름 · 안지름까지 */
const HIGH = Math.sqrt(3) / 2;
const MID = 0.75 * HIGH;
export const LOW = 1.25 * HIGH;
const SLOPE = Math.tan(Math.PI / 6);
/** 공구와 밑구멍 사이에 한쪽마다 있어야 하는 틈(mm) */
export const GAP = 0.1;

interface Form {
  /** 산의 반각의 탄젠트 */
  slope: number;
  /** 바깥지름에서 유효지름 · 안지름까지, 유효지름에서 가장 얕은 골까지(피치의 몇 배) */
  mid: number;
  low: number;
  least: number;
}
/** 55도 산: 뾰족한 높이의 2/3 */
const WHIT = 1 / 3 / Math.tan((27.5 * Math.PI) / 180);
const FORMS = {
  iso: { slope: SLOPE, mid: MID, low: LOW, least: MID },
  whit: { slope: Math.tan((27.5 * Math.PI) / 180), mid: WHIT, low: 2 * WHIT, least: WHIT },
  npt: { slope: SLOPE, mid: 0.8, low: 1.6, least: MID },
} as const satisfies Record<string, Form>;
export const formOf = (t: { pipe?: Pick<PipeMill, 'kind'> | null }): Form => (!t.pipe ? FORMS.iso : t.pipe.kind === 'npt' ? FORMS.npt : FORMS.whit);
/** 깊이 1마다 지름이 줄어드는 양 */
export const taperOf = (t: { pipe?: Pick<PipeMill, 'kind'> | null }): number => (t.pipe ? PIPE[t.pipe.kind].taper : 0);
/** 유효지름 */
export const pitchDia = (dia: number, pitch: number, f: Form = FORMS.iso): number => dia - f.mid * pitch;
/** 55도 날 끝의 둥근 반지름에서 골의 지름(안 나사) */
export const roundRoot = (dia: number, pitch: number, nose: number): number => pitchDia(dia, pitch, FORMS.whit) + pitch / 2 / FORMS.whit.slope - 2 * nose * (1 / Math.sin((27.5 * Math.PI) / 180) - 1);
/** 날 끝의 평평한 폭에서 골의 지름 */
export const rootFor = (side: 'in' | 'out', dia: number, pitch: number, flat: number): number => pitchDia(dia, pitch) + (side === 'in' ? 1 : -1) * (pitch / 2 - flat) * 2 * HIGH;
/** 낼 수 있는 골의 지름 [작은 것, 큰 것]: 날 끝이 뾰족한 데에서, 안은 바깥지름까지 · 바깥은 기본 안지름까지 */
const rootRange = (side: 'in' | 'out', dia: number, pitch: number, f: Form): [number, number] => ((e, far) => (side === 'in' ? [e + f.least * pitch, e + far] : [e - far, dia - f.low * pitch]))(pitchDia(dia, pitch, f), pitch / 2 / f.slope);
/** 안 나사에서 공구의 끝이 윗면에서 내려가는 깊이 */
export const tipDepth = (t: Pick<ThreadMill, 'depth' | 'pitch' | 'tip'>): number => t.depth + 0.75 * t.pitch + t.tip;
/** 들어가거나 나오는 원호 하나에서 Z가 가는 거리 */
const sinkOf = (t: Pick<ThreadMill, 'side' | 'pitch'>, p: { r: number; lead: number }): number => (t.pitch * (t.side === 'in' ? 1 : p.lead / p.r)) / 4;
/** 날이 있는 길이: 앞 끝에서 마지막 산까지 */
const bladeOf = (t: Pick<ThreadMill, 'tip' | 'rows' | 'pitch'>): number => t.tip + (t.rows - 0.5) * t.pitch;
/** 목이 산의 꼭대기에 닿지 않는 가장 굵은 지름. 테이퍼면 맨 위의 산을 낼 때가 가장 좁다 */
const neckMost = (t: Pick<ThreadMill, 'side' | 'bare' | 'root' | 'rows' | 'pitch' | 'pipe'>, dia: number): number => dia - Math.abs(t.root - (t.pipe?.full && t.side === 'in' ? Math.max(t.bare, t.root - formOf(t).low * t.pitch) : t.bare)) + taperOf(t) * (t.rows - 0.5) * t.pitch;

/**
 * 골의 옆면을 한쪽에서 축 쪽으로 더 파는 두께(유효지름의 자리에서). 나선의 식과 날의 꼴에서 바로 찾는다: 날의 가운데가 각 q만큼 비켜 있을 때, 유효지름의 점까지의 거리 s에서 날의 반폭은 (끝에서 s까지) × tan 30°만큼 넓고, 날은 P q ÷ 2π만큼 높다
. 테이퍼면 가장 좁은 데(기준면에서 down만큼 아래)의 것이 가장 크고, 비켜난 날은 그만큼 더 나가 있다
 */
export function overOf(t: Pick<ThreadMill, 'side' | 'dia' | 'pitch' | 'root' | 'pipe'>, dia: number, down = 0): number {
  const f = formOf(t);
  const taper = taperOf(t);
  const [rc, at] = [dia / 2, (pitchDia(t.dia, t.pitch, f) - taper * down) / 2];
  const r = ((t.root - taper * down) / 2) + (t.side === 'in' ? -rc : rc);
  const gain = (q: number): number => {
    const by = r + (taper * t.pitch * q) / (4 * Math.PI);
    const s = Math.sqrt(Math.max(0, at * at + by * by - 2 * at * by * Math.cos(q)));
    return s > rc ? -Infinity : (Math.abs(at - r) - s) * f.slope + (t.pitch * q) / (2 * Math.PI);
  };
  // 처음에는 오르고 그 뒤로 내린다: 날이 그 점에서 떨어지기 전까지 셋으로 나눠 찾는다
  let [lo, hi] = [0, Math.PI];
  while (hi > 1e-9 && gain(hi) === -Infinity) hi /= 2;
  hi *= 2;
  for (let k = 0; k < 80; k++) {
    const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
    if (gain(a) < gain(b)) lo = a;
    else hi = b;
  }
  return Math.max(0, gain(lo));
}

/** 나사 하나의 길을 정한다. grid = 적을 자리의 한 칸, clear = 기둥에서 뗄 거리, mm = 1이 몇 mm인가 */
export function planThread(t: ThreadMill, tool: Pick<CraftPart['tool'], 'dia' | 'spin'>, top: number, grid: number, clear: number, mm: number): { ok: true; made: ThreadMade } | { ok: false; whys: [ThreadReason, ...number[]][] } {
  const whys: [ThreadReason, ...number[]][] = [];
  const { dia: D, pitch: P, bare, root } = t;
  const d = tool.dia;
  const tol = 1e-6;
  const inside = t.side === 'in';
  const near = 0.005 / mm;
  const f = formOf(t);
  const { pipe } = t;
  const taper = taperOf(t);
  /** 기준면과, 거기서 온전한 산이 이어질 길이 */
  const face = top - (pipe?.drop ?? 0);
  const long = t.depth - (pipe?.drop ?? 0);
  const deep = top - t.depth - P / 2;
  const minor = D - f.low * P;
  /** 곧은 밑구멍에 내는 테이퍼 나사면, 가장 깊은 산에서 골이 그만큼 좁다 */
  const shrink = pipe && !pipe.cone ? taper * Math.max(0, long) : 0;
  if (pipe) {
    const { angle } = PIPE[pipe.kind];
    if (pipe.angle !== angle) whys.push(['mill-angle', pipe.angle, angle]);
    if (t.rows > 1 && pipe.slant !== taper > 0) whys.push([taper ? 'mill-upright' : 'mill-slant', t.rows]);
    if (!inside && taper) whys.push(['mill-male']);
    if (pipe.cone && (!taper || !t.made)) whys.push(['mill-cone']);
    if (taper && long < pipe.gauge + pipe.more - tol) whys.push(['mill-hand', t.depth, t.depth - long + pipe.gauge + pipe.more]);
  }
  const thin = pipe?.full ? minor - shrink : minor;
  if (inside && bare < thin - tol) whys.push([shrink && !pipe!.full ? 'mill-crest' : 'mill-thin', bare, thin]);
  if (inside && bare > D - shrink - 0.25 * P) whys.push([bare > D - 0.25 * P ? 'mill-big' : 'mill-shallow', bare, D - shrink]);
  // 기둥이 바깥지름보다 굵으면 산이 뾰족하게 남아 너트가 들지 않고, 너무 가늘면 산이 깎여 있다
  if (!inside && (bare > D + near || bare < D - 0.25 * P)) whys.push(['mill-boss', bare, D - 0.25 * P, D]);
  const [least, most] = rootRange(t.side, D, P, f);
  if (root < least - near || root > most + near) whys.push(['mill-root', root, least, most]);
  // 들어가고 나오는 원호에서 첫 산이 가는 가장 낮은 데. 테이퍼 날은 위쪽 산이 굵고, 테이퍼 밑구멍은 바닥이 좁다
  const nadir = deep - P / 4;
  const wide = d + (pipe?.slant && !pipe.cone ? (Math.min(t.rows - 1, Math.max(0, Math.floor((face - nadir) / P))) * P) / 16 : 0);
  const tight = pipe?.cone ? bare - taper * (face - nadir) : bare;
  if (inside && wide > tight - (2 * GAP) / mm + tol) whys.push(['mill-fit', wide, tight]);
  if (!(t.depth > 0)) whys.push(['mill-deep', t.depth]);
  const sum = t.shares.reduce((a, b) => a + b, 0);
  if (!t.shares.length || t.shares.some((s) => !(s > 0)) || Math.abs(sum - 1) > 1e-6) whys.push(['mill-share', sum * 100]);
  const speed = t.load * t.teeth * tool.spin;
  const at = (v: number): number => Math.round(v / grid) * grid;
  /** 이송은 끝자리에서 낮춘다(1분에 0.1 mm · 0.01인치까지) */
  const pace = (v: number): number => ((g) => Math.max(g, Math.floor(v / g + 1e-9) * g))(mm > 1 ? 0.01 : 0.1);
  let part = 0;
  const passes = t.shares.map((s, k) => {
    part = k === t.shares.length - 1 ? 1 : part + s;
    const cut = bare + (root - bare) * part;
    // 반지름이 바뀌는 나선은 점마다 따로 적으므로 여기서 반올림하지 않는다
    const r = taper ? (cut - d) / 2 : at(inside ? (cut - d) / 2 : (cut + d) / 2);
    // 바깥: 기둥의 겉에서 공구의 옆이 clear만큼 떨어질 때까지
    const least = pipe?.cone ? 0 : (bare - d) / 2;
    /** 테이퍼면 가장 낮은 데의 반지름. 나눠 깎는 앞 횟수에서는 곧은 밑구멍보다 좁아질 수 있다: 거기서는 벽에 닿기만 한다 */
    const low = taper ? Math.max(least, r + (taper / 2) * (deep - face)) : r;
    const lead = inside ? low / 2 : at((bare - cut) / 2 + clear);
    return { dia: inside ? 2 * r + d : 2 * r - d, r, feed: pace((speed * low) / (inside ? low + d / 2 : low - d / 2)), lead, slow: pace((speed * lead) / (lead + d / 2)), ...(taper ? { low } : {}) };
  });
  const low = deep - t.tip - passes.reduce((q, p) => Math.max(q, sinkOf(t, p)), 0);
  if (low < t.floor + t.spare - tol) whys.push(['mill-floor', low, t.floor, t.spare]);
  // ── 목과 자루 ──
  const down = top - low;
  if (down > bladeOf(t) + tol) {
    if (t.neck === null || t.reach === null) whys.push(['mill-neck-none', down, bladeOf(t)]);
    else {
      if (t.neck > neckMost(t, d) - tol) whys.push(['mill-neck', t.neck, neckMost(t, d)]);
      if (down > t.reach + tol) whys.push(['mill-reach', down, t.reach]);
    }
  }
  if (whys.length) return { ok: false, whys };

  // 가장 깊은 산의 가운데에서 윗면의 반 피치 위까지
  const span = long / P + 1;
  const turns = t.rows > 1 ? 1 : Math.ceil(span - 1e-9);
  const blocks = t.rows > 1 ? Math.ceil(span / t.rows - 1e-9) : 1;
  return { ok: true, made: { passes, deep, low, turns, blocks, way: t.up !== t.left ? 1 : -1, ...(taper ? { cone: { face, slope: taper / 2, least: pipe!.cone ? 0 : (bare - d) / 2, speed, rc: d / 2, grain: mm > 1 ? 0.01 : 0.1 } } : {}) } };
}
/** 656차: 산의 가운데가 높이 z에 있을 때의 나선의 반지름 */
export const radiusAt = (m: Pick<ThreadMade, 'cone'>, p: Pick<ThreadMade['passes'][number], 'r'>, z: number): number => (m.cone ? Math.max(m.cone.least, p.r + m.cone.slope * (z - m.cone.face)) : p.r);
/** 반지름이 바뀌는 길의 이송: 날 끝의 빠르기를 넘지 않게 좁은 쪽에서 셈해 낮춘다 */
const paceAt = ({ speed, rc, grain }: NonNullable<ThreadMade['cone']>, r: number): number => Math.max(grain, Math.floor((speed * r) / (r + rc) / grain + 1e-9) * grain);
const QUARTERS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

interface Step {
  how: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  arc?: { cx: number; cy: number; sweep: number };
  feed?: number;
}
/** 자리마다의 길. 처음 내려가는 자리는 첫 이동의 X · Y다 */
export function threadSteps(t: ThreadMill, m: ThreadMade, spots: readonly (readonly [number, number])[], near: number, safe: number, grid: number): Step[] {
  const out: Step[] = [];
  const at = (v: number): number => Math.round(v / grid) * grid;
  const { pitch: P, tip } = t;
  const rise = t.up ? 1 : -1;
  const turn = m.way * Math.PI;
  const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][t.side === 'in' ? 0 : t.from] as [number, number];
  for (const [k, [x, y]] of spots.entries()) {
    const [cx, cy] = [at(x), at(y)];
    /** 기둥의 들어가는 쪽을 +X로 놓은 좌표에서 */
    const to = (u: number, v: number): { x: number; y: number } => ({ x: cx + u * c - v * s, y: cy + u * s + v * c });
    const arc = (u: number, v: number, sweep: number): NonNullable<Step['arc']> => ((q) => ({ cx: q.x, cy: q.y, sweep }))(to(u, v));
    const home = (p: ThreadMade['passes'][number]): { x: number; y: number } => (t.side === 'in' ? to(0, 0) : to(p.r + p.lead, -m.way * p.lead));
    const first = home(m.passes[0]!);
    if (k) out.push({ how: 0, ...to(...(t.side === 'in' ? ([0, 0] as const) : ([m.passes[0]!.r + m.passes[0]!.lead, -m.way * m.passes[0]!.lead] as const))), z: safe });
    if (k) out.push({ how: 0, ...first, z: near });
    for (const p of m.passes) {
      for (let b = 0; b < m.blocks; b++) {
        /** 이번에 도는 나선의 처음(가장 아래 산의 가운데)과 들어가는 동안의 Z */
        const from = m.deep + P * (t.up ? b * t.rows : (m.blocks - 1 - b) * t.rows + m.turns);
        const by = rise * sinkOf(t, p);
        const end = from + rise * P * m.turns;
        const begin = home(p);
        const [r0, r1] = [radiusAt(m, p, from), radiusAt(m, p, end)];
        const last = out[out.length - 1];
        // 기둥의 곁에서는 먼저 옆으로 비킨 자리에서 오르내린다
        if (last && last.how && (last.x !== begin.x || last.y !== begin.y)) out.push({ how: 1, ...begin, z: last.z });
        out.push({ how: 1, ...begin, z: from - by - tip });
        if (t.side === 'in') out.push({ how: 2, ...to(r0, 0), z: from - tip, arc: arc(r0 / 2, 0, turn), feed: m.cone ? paceAt(m.cone, r0 / 2) : p.slow });
        else out.push({ how: 2, ...to(p.r, 0), z: from - tip, arc: arc(p.r + p.lead, 0, -m.way * QUARTER), feed: p.slow });
        // 반지름이 바뀌는 나선: 90도마다, 두 끝이 꼭 식에 있고 꼭 90도를 도는 원호
        for (let q = 1, [u, v, was] = [r0, 0, r0]; m.cone && q <= 4 * m.turns; q++) {
          const z = from + (rise * P * q) / 4;
          const r = radiusAt(m, p, z);
          const [a, b] = QUARTERS[q % 4]!;
          const [x1, y1] = [r * a, r * b * m.way];
          out.push({ how: 2, ...to(x1, y1), z: z - tip, arc: arc((u + x1 - m.way * (y1 - v)) / 2, (v + y1 + m.way * (x1 - u)) / 2, m.way * QUARTER), feed: paceAt(m.cone, Math.min(was, r)) });
          [u, v, was] = [x1, y1, r];
        }
        for (let q = 1; !m.cone && q <= 2 * m.turns; q++) out.push({ how: 2, ...to(q % 2 ? -p.r : p.r, 0), z: from + (rise * P * q) / 2 - tip, arc: arc(0, 0, turn), feed: p.feed });
        if (t.side === 'in') out.push({ how: 2, ...to(0, 0), z: end + by - tip, arc: arc(r1 / 2, 0, turn), feed: m.cone ? paceAt(m.cone, r1 / 2) : p.slow });
        else out.push({ how: 2, ...to(p.r + p.lead, m.way * p.lead), z: end + by - tip, arc: arc(p.r + p.lead, 0, -m.way * QUARTER), feed: p.slow });
      }
    }
    if (k < spots.length - 1) out.push({ how: 0, x: out[out.length - 1]!.x, y: out[out.length - 1]!.y, z: safe });
  }
  return out;
}
