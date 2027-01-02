/**
 * 646차: 가공 짓기 — 자주 하는 가공(윗면 · 네모와 둥근 포켓 · 네모와 둥근 바깥 둘레 · 볼트 원과 격자의 구멍)의 길(순수 셈. 글은 craft-write.ts, 다시 읽은 것과 견주기는 craft-check.ts, 화면은 src/app/craft-ui.ts).
 *
 * 앱은 회전수 · 이송 · 깊이를 지어 내지 않는다. 넣은 치수에서 공구의 가운데가 갈 길만 셈하고, 넣은 대로 깎을 수 없으면 짓지 않고 까닭을 준다.
 *
 * | 가공 | 길 |
 * |---|---|
 * | 윗면 | 소재의 긴 쪽을 따라 한 줄씩. 줄의 처음과 끝은 소재 밖(clear)이다 |
 * | 포켓 | 가운데의 작은 고리에서 내려가 바깥으로 한 겹씩. 마지막 겹에는 원호로 접하며 들어가고 나온다 |
 * | 바깥 둘레 | 소재 밖에서 내려가 소재의 끝에서부터 안으로 한 겹씩. 겹마다 원호로 접하며 들어가고 나온다 |
 * | 구멍 | 자리와 깊이만(사이클은 컨트롤러가 돈다) |
 * | 도면의 바깥 둘레 · 포켓(648차) | craft-draw.ts |
 * | 도면의 선 · 모따기(649차) | craft-line.ts · craft-edge.ts |
 * | 나사 밀링(655차) | craft-thread.ts |
 * | 글자 새기기(657차) | craft-letter.ts(글꼴은 stroke-font.ts) |
 * | 홈 깎기(658차): 키 홈 · 긴 구멍 · T홈의 목(slot)과 머리(tee), 더브테일(660차 — 옆면도 tee) | craft-slot.ts |
 * | 3D 모형에서 황삭(661차) | craft-solid.ts. 길은 워커가 먼저 셈해 가공에 담아 온다(craft-solid-job.ts) |
 * | 3D 모형을 볼로 다듬기(662차) | craft-scan.ts. 길은 앞의 가공들이 깎은 소재까지 본 워커가 셈해 온다 |
 * | 도면의 구멍 묶음(653차) | craft-holes.ts가 센터 · 드릴 · 카운터보어 · 탭의 가공들로 편다(카운터보어를 돌아서 파면 둥근 포켓) |
 *
 * **옆으로 먹는 두께**(side)는 살의 어느 점에서도 넣은 값을 넘지 않는다: 이웃한 두 겹이 깎은 데의 경계끼리 가장 먼 거리로 잡는다. 귀가 뾰족한 고리를 s씩 키우면 귀에서는 √2 · s만큼 먹으므로 그만큼 촘촘히 돈다(그러지 않으면
 * 옆 폭이 지름의 0.71배를 넘을 때 귀와 귀 사이에 살이 섬으로 남는다). 막힌 포켓을 여는 가운데 고리만은 온 폭을 먹는다.
 *
 * **윗면**(top)은 앞의 가공들이 깎은 것까지 본 지금의 높이다: 그 자리를 통째로 깎은 가공이 앞에 있을 때만 낮아진 것으로 본다. 그래서 다음 가공으로 가는 급속과 첫 층의 깊이가 아직 남은 소재를 놓치지 않는다.
 *
 * 일의 양: 층 수 × 겹 수. 겹치는 구멍은 이웃끼리만 본다.
 */
import { holds, makeDraw, tracks, within, type CraftDraw, type DrawFault, type DrawMade } from './craft-draw';
import { Air, edgeTops, makeEdge, pastOf, type Cone, type Past } from './craft-edge';
import { Engraved, layLetters, letterFault, grooveAt, lower, makeLetters, type LetterDraw, type LetterMade, type LetterReason, type Trod } from './craft-letter';
import { makeLine, stretched } from './craft-line';
import { makeSlot, slotWidth, type SlotDraw, type SlotMade, type SlotReason } from './craft-slot';
import { leastTol, rise, stepFor, tipOf } from './craft-reach';
import type { ScanAsk, ScanFault, ScanMade } from './craft-scan';
import type { SolidAsk, SolidFault, SolidMade } from './craft-solid';
import type { ScanBefore } from './craft-solid-job';
import { planThread, threadSteps, type ThreadMade, type ThreadMill, type ThreadReason } from './craft-thread';
import { boxOf, windingOf } from './outline';
import { arcEdge, distanceTo, lengthOf, lineEdge, part, pointAt, type Edge } from './rest-curve';

export type CraftKind = 'face' | 'pocket' | 'round' | 'boss' | 'disc' | 'bolt' | 'grid' | 'outline' | 'cavity' | 'marks' | 'line' | 'edge' | 'thread' | 'letter' | 'slot' | 'tee' | 'solid' | 'scan';
export interface CraftTool {
  /** 공구 번호(Sinumerik · Heidenhain은 이름도)와 길이 보정 번호(없으면 공구 번호) */
  call: string;
  h: number | null;
  dia: number;
  spin: number;
  /** 옆으로 깎는 이송과 내려가는 이송(1분에) */
  feed: number;
  plunge: number;
  /** 649차: 모따기 공구의 날의 온 각과 끝 지름(dia는 가장 굵은 데의 지름). 평 엔드밀과 드릴에는 없다 */
  cone?: Cone | null;
  /** 657차: 볼 엔드밀(글자 새기기에서만) */
  ball?: boolean;
  /** 658차: T홈 커터의 머리 위의 가는 목의 지름(dia는 머리의 것) */
  shank?: number;
  /** 660차: 더브테일 커터의 각 · 끝의 둥근 반지름 · 재어 본 지름. dia는 날의 끝이 뾰족할 때의 지름, shank는 홈의 윗면에서의 지름이다 */
  dove?: { angle: number; tip: number; size: number };
  /** 661차: 코너 R 엔드밀의 귀의 둥근 반지름(3D 모형의 황삭과 다듬기에서만. 볼이면 지름의 반) */
  nose?: number;
  /** 653차: 나사의 이름(M8X1.25). 탭과 나사 밀(655차)의 주석에 적는다 */
  name?: string;
}
export interface CraftPart {
  kind: CraftKind;
  tool: CraftTool;
  /** 깎기 시작하는 윗면(없으면 앞의 가공까지 본 지금의 높이)과 바닥(윗면 깎기는 남길 높이, 구멍은 공구 끝의 깊이) */
  top: number | null;
  floor: number;
  /** 한 층의 깊이 · 옆으로 먹는 폭 · 옆과 바닥에 남길 살 */
  down: number;
  side: number;
  leave: number;
  under: number;
  /** climb = 하향, up = 상향, zig = 오가며(윗면만) */
  way: 'climb' | 'up' | 'zig';
  /** 포켓에서 내려가는 법과 그 각(도) */
  enter: 'ramp' | 'helix' | 'plunge';
  angle: number;
  /** 가운데(격자는 첫 구멍)와 크기(둥근 것과 볼트 원은 w가 지름), 귀의 반지름, 각(도) */
  x: number;
  y: number;
  w: number;
  l: number;
  r: number;
  turn: number;
  /** 볼트 원의 구멍 수와 첫 구멍의 각, 격자의 수와 사이 */
  n: number;
  start: number;
  nx: number;
  ny: number;
  px: number;
  py: number;
  /** 653차: flat = 평 엔드밀로 곧게(카운터보어), tap = 탭. 654차: sink = 접시, ream = 리머(이송으로 들어갔다 이송으로 나온다) */
  cycle: 'spot' | 'drill' | 'peck' | 'flat' | 'tap' | 'sink' | 'ream';
  /** 653차: 탭의 피치. 화면의 몇째 칸에서 나온 가공인가(없으면 제 번호) */
  pitch?: number;
  card?: number;
  /** 654차: blind = 반대쪽으로 뚫리면 안 되는 구멍, seat = 앞 물림에서 뚫은 구멍에 파는 자리 */
  hole?: 'blind' | 'seat';
  /** 깊은 구멍에서 한 번에 들어가는 깊이 */
  q: number;
  /** 648차: 도면의 윤곽과 자리(outline · cavity · marks에서만). 나사 밀링은 자리가 여럿일 때 spots만 */
  draw?: CraftDraw | null;
  /** 655차: 나사 밀링(thread에서만) */
  thread?: ThreadMill;
  /** 657차: 글자 새기기(letter에서만). 바닥은 floor가 아니라 윗면에서 잰 깊이로 정한다 */
  letter?: LetterDraw;
  /** 658차: 홈 깎기(slot · tee에서만) */
  slot?: SlotDraw;
  /** 661차: 3D 모형에서 황삭(solid에서만) */
  solid?: SolidDraw;
  /** 662차: 3D 모형을 다듬기(scan에서만) */
  scan?: ScanDraw;
}
/** 661차: 줄의 방향과 모형의 이름, 작업 좌표로 놓은 모형의 상자, 워커가 셈한 길(아직이거나 못 지으면 없다) */
interface SolidDraw {
  along: 'x' | 'y';
  name: string;
  min: readonly number[];
  max: readonly number[];
  /** 돌린 모형의 왼쪽 앞 바닥 귀(파일의 수). 파일의 수로 잰 자리를 작업 좌표로 옮길 때 쓴다 */
  from?: readonly number[];
  made?: SolidMade | { fault: SolidFault };
}
/** 662차: 3D 모형을 다듬기에 넣은 것과, 워커가 셈한 길 */
interface ScanDraw extends Pick<SolidDraw, 'along' | 'name' | 'min' | 'max' | 'from'> {
  /** 줄의 사이나 평평한 데에 남길 골의 높이(하나만) */
  step: number | null;
  high: number | null;
  tol: number;
  most: number;
  /** 황삭을 따로 한 글이면 거기서 모형에 남긴 가장 두꺼운 살 */
  rough: number | null;
  link: boolean;
  box: readonly [x0: number, y0: number, x1: number, y1: number] | null;
  made?: ScanMade | { fault: ScanFault };
}
export interface CraftJob {
  /** 소재의 크기와 윗면 · 바닥의 높이. 원점은 왼쪽 앞 귀나 가운데 */
  stock: { x: number; y: number; top: number; bottom: number };
  origin: 'corner' | 'center';
  /** 안전 높이, 이송으로 내려가기 시작할 때 윗면에서 뗄 거리, 소재의 옆에서 뗄 거리 */
  safe: number;
  gap: number;
  clear: number;
  parts: CraftPart[];
  /** 648차: 넣은 수의 단위가 몇 mm인가(없으면 1) */
  mm?: number;
  /** 654차: 소재의 가운데가 작업 원점에서 어디인가(뒤집어 물린 둘째 글. 없으면 origin대로) */
  mid?: readonly [x: number, y: number];
  /** 659차: 첫 물림에서 바닥까지 뚫려 없는 데(둘째 글에서만): 지난 길과, 끝까지 잘라 낸 부품의 둘레(그 밖은 모두 비었다)와 거기에 남긴 살 */
  gone?: { past: readonly Past[]; edges: Edge[][] | null; leave: number };
}
/** 0 급속, 1 내려가는 이송, 2 깎는 이송 */
interface CraftStep {
  how: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  arc?: { cx: number; cy: number; sweep: number };
  /** 655차: 이 이동만의 이송(없으면 how대로 공구의 것) */
  feed?: number;
  /** 657차: 이 이동 앞에 적을 주석 */
  say?: string;
}
export interface CraftCut {
  part: number;
  /** 처음 내려가는 자리와, 이송으로 바꾸는 높이 */
  x: number;
  y: number;
  near: number;
  top: number;
  steps: CraftStep[];
  /** 구멍이면 자리들 */
  holes: [number, number][];
  layers: number;
  /** 한 층의 깊이, 이웃한 겹 사이, 겹 수 */
  deep: number;
  over: number;
  rings: number;
  /** 안쪽 귀에 남는 살(포켓). 남길 살보다 두꺼울 수 있다 */
  corner: number;
  /** 648차: 도면의 윤곽에서 나온 것 — 남는 데 · 넣은 폭보다 넓게 먹는 데 · 붙임살 · 마지막 겹 */
  draw?: Omit<DrawMade, 'steps' | 'rings' | 'over'>;
  /** 649차: 공구의 끝이 가는 가장 낮은 높이(모따기에서만. 다른 가공은 바닥에 남길 살을 더한 것)와, 윗면의 높이에서 날이 뻗는 반지름 */
  low?: number;
  reach?: number;
  /** 653차: 앞의 가공까지 깎은 그 자리의 높이(top은 넣은 윗면일 수 있다) */
  level?: number;
  /** 655차: 나사 밀링의 나선 */
  thread?: ThreadMade;
  /** 657차: 새긴 글자들 */
  letter?: Omit<LetterMade, 'steps' | 'low'>;
  /** 658차: 깎은 홈 */
  slot?: Omit<SlotMade, 'steps' | 'rings'>;
  /** 661차: 3D 모형의 황삭에서 층마다의 높이와, 내려갈 데가 없어 깎지 않은 데 */
  solid?: Pick<SolidMade, 'levels' | 'dead' | 'cusp'>;
  /** 662차: 다듬은 줄들 */
  scan?: Omit<ScanMade, 'steps' | 'low'>;
}
/** 공구의 끝이 가는 가장 낮은 높이 */
export const lowOf = (p: CraftPart, c: Pick<CraftCut, 'low'> | undefined): number => c?.low ?? p.floor + (drills(p.kind) ? 0 : p.under);
/** part = 몇째 가공(-1 = 모두의 값). text의 수는 at에(글의 {0}, {1} 자리) */
export interface CraftWhy {
  part: number;
  text: CraftText;
  at: number[];
}
export type CraftText = 'safe' | 'near' | 'stock' | 'nothing' | 'buried' | 'thick' | 'corner' | 'helix' | 'ramp' | 'out' | 'hole-out' | 'hole-lap' | 'side' | 'radius' | 'many' | 'tool' | 'shape-tool' | 'length' | DrawFault | ThreadReason | LetterReason | SlotReason | SolidReason;
/** 661차: nose 귀의 반지름이 공구의 반지름보다 큼, solid-out 모형이 소재 밖으로 나감(쪽과 길이), solid-miss 깎을 것이 없음, solid-cusp 둥근 귀가 줄 사이에 남기는 골이 한 번에 내려갈 깊이에 가까움, solid-mix 한 글에 넣지 못하는 가공 */
export type SolidReason = 'nose' | 'solid-cusp' | 'solid-out' | 'solid-miss' | 'solid-mix' | ScanReason;
/** 662차: scan-flat 귀가 둥글지 않은 공구, scan-tol 벗어남이 적는 자리보다 너무 작음, scan-wide 줄의 사이가 공구의 지름에 가까움, scan-high 남길 골이 귀의 반지름보다 높음, scan-most 깎을 살이 공구의 반지름보다 두꺼움, scan-rough 황삭이 남긴 살이 그보다 두꺼움, scan-order 황삭보다 앞에 있음, scan-box 네모가 비었음, scan-miss 거기에 모형이 없음, scan-heavy 모두 살이 두꺼워 깎을 데가 없음 */
export type ScanReason = 'scan-flat' | 'scan-tol' | 'scan-wide' | 'scan-high' | 'scan-most' | 'scan-rough' | 'scan-order' | 'scan-box' | 'scan-miss' | 'scan-heavy';

/** 모서리가 둥근 네모. 원이면 hx = hy = r */
export interface Shape {
  x: number;
  y: number;
  hx: number;
  hy: number;
  r: number;
  /** 라디안 */
  turn: number;
}
const RAD = Math.PI / 180;
const ROOT = Math.SQRT2;
/** 겹치는 몫: 옆 폭을 지름과 같게 넣어도 겹과 겹 사이에 실오라기가 남지 않게 */
const LAP = 0.98;
/** 가운데 고리의 반폭(공구 반지름의 몇 배) */
const CORE = 0.8;
/** 나선과 비스듬히 내려가는 길이 이보다 좁으면 짓지 않는다(공구 지름의 몇 배) */
const ROOM = 0.25;
/** 지을 이동의 수가 이보다 많으면 넣은 값을 다시 보게 한다(앱이 읽는 이동의 한도보다 적다) */
const MANY = 1_000_000;

export const drills = (k: CraftKind): boolean => k === 'bolt' || k === 'grid' || k === 'marks';
/** 도면의 윤곽을 따라가는 가공인가 */
export const drawn = (k: CraftKind): boolean => k === 'outline' || k === 'cavity';
/** 649차: 도면의 선이나 모서리를 따라가는 가공인가 */
export const follows = (k: CraftKind): k is 'line' | 'edge' => k === 'line' || k === 'edge';
export const shapeOf = (p: Pick<CraftPart, 'kind' | 'x' | 'y' | 'w' | 'l' | 'r' | 'turn'>): Shape => {
  const round = p.kind === 'round' || p.kind === 'disc';
  return { x: p.x, y: p.y, hx: p.w / 2, hy: (round ? p.w : p.l) / 2, r: round ? p.w / 2 : p.r, turn: round ? 0 : p.turn * RAD };
};
export function stockShape({ stock: s, origin, mid }: Pick<CraftJob, 'stock' | 'origin' | 'mid'>): Shape {
  const c = origin === 'corner' ? 0.5 : 0;
  return { x: mid?.[0] ?? s.x * c, y: mid?.[1] ?? s.y * c, hx: s.x / 2, hy: s.y / 2, r: 0, turn: 0 };
}
/** 테두리에서 안쪽으로 떨어진 거리(밖이면 음수) */
export function inside(s: Shape, x: number, y: number): number {
  const [c, q] = [Math.cos(s.turn), Math.sin(s.turn)];
  const [dx, dy] = [x - s.x, y - s.y];
  const [u, v] = [Math.abs(dx * c + dy * q) - s.hx + s.r, Math.abs(dy * c - dx * q) - s.hy + s.r];
  return s.r - Math.hypot(Math.max(0, u), Math.max(0, v)) - Math.min(0, Math.max(u, v));
}
/** 테두리의 점들(귀는 5도마다, 곧은 데는 gap마다) */
export function* rim(s: Shape, gap: number): Generator<[number, number]> {
  for (const e of ring(s.hx, s.hy, s.r, 0)) {
    const n = Math.max(1, Math.ceil(e.r ? (Math.abs(e.sweep) * 36) / Math.PI : lengthOf(e) / gap));
    for (let k = 0; k < n; k++) yield world(s, 1, ...pointAt(e, k / n));
  }
}
function world(s: Pick<Shape, 'x' | 'y' | 'turn'>, dir: number, u: number, v: number): [number, number] {
  const [c, q] = [Math.cos(s.turn), Math.sin(s.turn)];
  return [s.x + dir * u * c - v * q, s.y + dir * u * q + v * c];
}
/** 아래 변의 (t, −hy)에서 시작해 반시계로 도는 고리. 원이면 t는 각(라디안, 0 = 맨 아래) */
export function ring(hx: number, hy: number, r: number, t: number): Edge[] {
  const quarter = Math.PI / 2;
  if (r > 0 && Math.abs(hx - r) < 1e-9 && Math.abs(hy - r) < 1e-9) return [0, 1, 2, 3].map((k) => arcEdge(0, 0, r, t + (k - 1) * quarter, quarter));
  const [a, b] = [hx - r, hy - r];
  const out: Edge[] = [];
  let [x, y] = [t, -hy];
  const line = (u: number, v: number): void => {
    if (Math.hypot(u - x, v - y) > 1e-9) out.push(lineEdge(x, y, u, v));
    [x, y] = [u, v];
  };
  const bend = (cx: number, cy: number, a0: number): void => {
    if (r > 1e-9) out.push(arcEdge(cx, cy, r, a0, quarter));
    [x, y] = [cx + r * Math.cos(a0 + quarter), cy + r * Math.sin(a0 + quarter)];
  };
  line(a, -hy);
  bend(a, -b, -quarter);
  line(hx, b);
  bend(a, b, 0);
  line(-a, hy);
  bend(-a, b, quarter);
  line(-hx, -b);
  bend(-a, -b, 2 * quarter);
  line(t, -hy);
  return out;
}

/** 제자리(가공의 가운데 · 각 · 도는 쪽)의 좌표로 적는 길 */
class Pen {
  readonly steps: CraftStep[] = [];
  u = 0;
  v = 0;
  constructor(private readonly at: Pick<Shape, 'x' | 'y' | 'turn'>, private readonly dir: number) {}
  to(how: 0 | 1 | 2, u: number, v: number, z: number): void {
    const [x, y] = world(this.at, this.dir, u, v);
    this.steps.push({ how, x, y, z });
    [this.u, this.v] = [u, v];
  }
  edge(how: 1 | 2, e: Edge, z: number): void {
    if (!e.r) return this.to(how, e.bx, e.by, z);
    const [x, y] = world(this.at, this.dir, e.bx, e.by);
    const [cx, cy] = world(this.at, this.dir, e.cx, e.cy);
    this.steps.push({ how, x, y, z, arc: { cx, cy, sweep: this.dir * e.sweep } });
    [this.u, this.v] = [e.bx, e.by];
  }
  loop(l: readonly Edge[], z: number): void {
    for (const e of l) this.edge(2, e, z);
  }
  /** 고리의 끝에서 거꾸로 len만큼 앞에서 시작해 고리의 처음까지 내려가는 길: 토막들. 원호는 통째로 쓴다(끝점이 하나로 정해지게) */
  static before(l: readonly Edge[], len: number): Edge[] {
    const out: Edge[] = [];
    let left = len;
    for (let k = l.length - 1; left > 1e-9; k = (k + l.length - 1) % l.length) {
      const e = l[k]!;
      const long = lengthOf(e);
      out.push(e.r || long <= left ? e : part(e, 1 - left / long, 1));
      left -= long;
    }
    return out.reverse();
  }
  /** 토막들을 따라 z0에서 z1로 고르게 */
  sink(l: readonly Edge[], z0: number, z1: number): void {
    const all = l.reduce((s, e) => s + lengthOf(e), 0);
    let done = 0;
    for (const e of l) {
      done += lengthOf(e);
      this.edge(1, e, z0 + ((z1 - z0) * done) / all);
    }
  }
}

/** 층마다의 높이. 마지막 층이 꼭 바닥이다 */
export function layersOf(top: number, floor: number, down: number): number[] {
  const n = Math.max(1, Math.ceil((top - floor) / down - 1e-9));
  return Array.from({ length: n }, (_, k) => (k === n - 1 ? floor : top - ((top - floor) * (k + 1)) / n));
}

/** 소재의 네모까지의 거리가 far가 될 때까지 (x, y)에서 (dx, dy)로 가야 하는 거리 */
function leaves(s: Shape, x: number, y: number, dx: number, dy: number, far: number): number {
  const ok = (t: number): boolean => -inside(s, x + dx * t, y + dy * t) >= far;
  if (ok(0)) return 0;
  let hi = 1;
  while (!ok(hi)) hi *= 2;
  let lo = 0;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

type Made = Omit<CraftCut, 'part' | 'near' | 'top'>;
/** 짓지 못하는 까닭을 던지지 않고 돌려주는 꼴 */
type Try = Made | [CraftText, ...number[]];
const from = (pen: Pen, more: Omit<Made, 'x' | 'y' | 'steps' | 'holes'>): Made => ({ x: pen.steps[0]!.x, y: pen.steps[0]!.y, steps: pen.steps, holes: [], ...more });

function face(p: CraftPart, stock: Shape, top: number, job: CraftJob): Try {
  const r = p.tool.dia / 2;
  const long = stock.hx >= stock.hy;
  const [sx, sy] = long ? [stock.hx, stock.hy] : [stock.hy, stock.hx];
  const at = { ...stock, turn: long ? 0 : Math.PI / 2 };
  const lap = Math.min(p.side, LAP * p.tool.dia);
  // 끝 줄이 소재의 끝을 조금 넘게
  const wide = 2 * sy + 0.02 * p.tool.dia;
  const rows = Math.ceil(wide / lap - 1e-9);
  const zs = layersOf(top, p.floor + p.under, p.down);
  if (rows * zs.length * 4 > MANY) return ['many', rows * zs.length];
  // 하향은 아직 깎지 않은 살이 가는 쪽의 오른쪽에 있다
  const pen = new Pen(at, p.way === 'up' ? 1 : -1);
  const far = sx + r + job.clear;
  const near = top + job.gap;
  const y = (k: number): number => -sy + (wide * (k + 1)) / rows - r;
  for (const [q, z] of zs.entries()) {
    for (let k = 0; k < rows; k++) {
      const flip = p.way === 'zig' && k % 2 === 1 ? -1 : 1;
      if (!k || p.way !== 'zig') {
        if (q || k) {
          pen.to(0, pen.u, pen.v, job.safe);
          pen.to(0, -far, y(k), job.safe);
        }
        pen.to(0, -far, y(k), near);
        pen.to(1, -far, y(k), z);
      } else pen.to(2, -far * flip, y(k), z);
      pen.to(2, far * flip, y(k), z);
    }
  }
  return from(pen, { layers: zs.length, deep: (top - p.floor - p.under) / zs.length, over: wide / rows, rings: rows, corner: 0 });
}

function pocket(p: CraftPart, s: Shape, top: number): Try {
  const dia = p.tool.dia;
  const r = dia / 2;
  const d = r + p.leave;
  const turned = s.hx < s.hy;
  const at = turned ? { ...s, turn: s.turn + Math.PI / 2 } : s;
  const [hx, hy] = turned ? [s.hy, s.hx] : [s.hx, s.hy];
  if (hy - d < -1e-9) return ['thick', 2 * hy - 2 * p.leave, dia];
  if (s.r < r - 1e-9) return ['corner', s.r, r, (r - s.r) * (ROOT - 1)];
  /** 가운데 길의 긴 쪽이 짧은 쪽보다 긴 만큼(어느 겹이나 같다) */
  const extra = hx - hy;
  const round = extra < 1e-9 && s.r > hy - 1e-9;
  const lap = Math.min(p.side, LAP * dia);
  const rings = [{ h: Math.max(0, hy - d), r: round ? Math.max(0, hy - d) : Math.max(0, s.r - d) }];
  const want = rings[0]!.h - CORE * r;
  if (want > 1e-9) {
    const raw: number[] = [];
    let [sum, q] = [0, rings[0]!.r];
    if (want / lap > MANY) return ['many', want / lap];
    while (sum < want - 1e-9) {
      const step = round || q >= lap ? lap : (lap + (ROOT - 1) * q) / ROOT;
      raw.push(step);
      sum += step;
      q = Math.max(0, q - step);
    }
    for (const step of raw) {
      const { h, r: c } = rings[rings.length - 1]!;
      const by = (step * want) / sum;
      rings.push({ h: h - by, r: round ? h - by : Math.max(0, c - by) });
    }
  }
  const last = rings.length - 1;
  const core = rings[last]!;
  if (p.enter === 'helix' && core.h < ROOM * dia - 1e-9) return ['helix', 2 * hy, 2 * (r + ROOM * dia + p.leave)];
  if (p.enter === 'ramp' && core.h + extra < ROOM * dia - 1e-9) return ['ramp', 2 * hx, 2 * (r + ROOM * dia + p.leave)];
  const zs = layersOf(top, p.floor + p.under, p.down);
  if (zs.length * rings.length * 12 > MANY) return ['many', zs.length * rings.length];

  const pen = new Pen(at, p.way === 'up' ? -1 : 1);
  // ── 마지막 겹에 접하며 들어가는 원호 ──
  const [P, Q] = [rings[0]!.h, rings[1]?.h ?? 0];
  const step = P - Q;
  let lead = 0;
  /** 안쪽 겹들이 시작하는 데(원이면 각) */
  let t = 0;
  if (last && round && 2 * Q * Q >= P * P) {
    lead = (P - Math.sqrt(2 * Q * Q - P * P)) / 2;
    t = -Math.atan2(lead, P - lead);
  } else if (last && !round && Q + extra - rings[1]!.r >= step) [lead, t] = [step, -step];
  const loops = rings.map((x, k) => ring(x.h + extra, x.h, x.r, !k ? 0 : round ? t : Math.max(t, -(x.h + extra - x.r))));
  const home = loops[last]!;
  const start = (l: readonly Edge[]): readonly [number, number] => (l.length ? [l[0]!.ax, l[0]!.ay] : [0, 0]);
  const [cx, cy] = start(home);
  // ── 내려가는 길 ──
  let sink: Edge[] = [];
  const deep = (top - zs[zs.length - 1]!) / zs.length;
  if (p.enter !== 'plunge') sink = Pen.before(p.enter === 'helix' && !round ? ring(core.h, core.h, core.h, 0) : home, deep / Math.tan(p.angle * RAD));
  if (sink.length * zs.length > MANY) return ['many', sink.length * zs.length];
  const [ex, ey] = sink.length ? start(sink) : [cx, cy];
  pen.to(1, ex, ey, top);
  let was = top;
  for (const z of zs) {
    if (Math.hypot(pen.u - ex, pen.v - ey) > 1e-9) pen.to(2, ex, ey, was);
    if (sink.length) pen.sink(sink, was, z);
    else pen.to(1, cx, cy, z);
    if (Math.hypot(pen.u - cx, pen.v - cy) > 1e-9) pen.to(2, cx, cy, z);
    pen.loop(home, z);
    for (let k = last - 1; k >= 0; k--) {
      const l = loops[k]!;
      const [x, y] = start(l);
      if (!k && lead) pen.edge(2, arcEdge(0, -P + lead, lead, Math.PI, Math.PI / 2), z);
      else pen.to(2, x, y, z);
      pen.loop(l, z);
    }
    if (last) {
      if (lead) pen.edge(2, arcEdge(0, -P + lead, lead, -Math.PI / 2, Math.PI / 2), z);
      else pen.to(2, 0, -Q, z);
    }
    was = z;
  }
  // 이웃한 두 겹의 경계끼리 가장 먼 데는 귀의 대각선이다
  let over = last ? 0 : dia;
  for (let k = 0; k < last; k++) over = Math.max(over, ROOT * (rings[k]!.h - rings[k + 1]!.h) - (ROOT - 1) * (rings[k]!.r - rings[k + 1]!.r));
  return from(pen, { layers: zs.length, deep, over, rings: rings.length, corner: round ? p.leave : Math.max(p.leave, s.r - r + (d - s.r) * ROOT) });
}

function boss(p: CraftPart, s: Shape, stock: Shape, top: number, job: CraftJob): Try {
  const r = p.tool.dia / 2;
  const [c, q] = [Math.abs(Math.cos(s.turn)), Math.abs(Math.sin(s.turn))];
  const [a, b] = [s.hx - s.r, s.hy - s.r];
  if (a * c + b * q + s.r + Math.abs(s.x - stock.x) > stock.hx + 1e-6 || a * q + b * c + s.r + Math.abs(s.y - stock.y) > stock.hy + 1e-6) return ['out'];
  const lap = Math.min(p.side, LAP * p.tool.dia);
  // 볼록한 것까지의 거리는 볼록한 함수라 네모의 귀에서 가장 멀다
  let far = 0;
  for (const i of [-1, 1]) for (const j of [-1, 1]) far = Math.max(far, -inside(s, stock.x + i * stock.hx, stock.y + j * stock.hy));
  const want = far - lap - p.leave;
  const more = want > 1e-9 ? Math.ceil(want / lap - 1e-9) : 0;
  const step = more ? want / more : 0;
  const zs = layersOf(top, p.floor + p.under, p.down);
  if (zs.length * (more + 1) * 12 > MANY) return ['many', zs.length * (more + 1)];
  /** 네 변 가운데 소재 밖으로 가장 빨리 나가는 데서 들어온다 */
  let best: { at: Shape; hx: number; hy: number; u: number } | null = null;
  const dir = p.way === 'up' ? 1 : -1;
  const d = (k: number): number => r + p.leave + k * step;
  for (let k = 0; k < 4; k++) {
    const at = { ...s, turn: s.turn + (k * Math.PI) / 2 };
    const [hx, hy] = k % 2 ? [s.hy, s.hx] : [s.hx, s.hy];
    const [x, y] = world(at, dir, -lap, -hy - d(more) - lap);
    const [ox, oy] = world({ ...at, x: 0, y: 0 }, dir, 0, -1);
    const u = leaves(stock, x, y, ox, oy, r + job.clear);
    if (!best || u < best.u - 1e-9) best = { at, hx, hy, u };
  }
  const { at, hx, hy, u } = best!;
  const pen = new Pen(at, dir);
  const y = (k: number): number => -hy - d(k);
  const [ex, ey] = [-lap, y(more) - lap - u];
  pen.to(1, ex, ey, top);
  for (const z of zs) {
    if (Math.hypot(pen.u - ex, pen.v - ey) > 1e-9) pen.to(2, ex, ey, pen.steps[pen.steps.length - 1]!.z);
    pen.to(1, ex, ey, z);
    for (let k = more; k >= 0; k--) {
      if (Math.hypot(pen.u + lap, pen.v - y(k) + lap) > 1e-9) pen.to(2, -lap, y(k) - lap, z);
      pen.edge(2, arcEdge(0, y(k) - lap, lap, Math.PI, -Math.PI / 2), z);
      pen.loop(ring(hx + d(k), hy + d(k), s.r + d(k), 0), z);
      pen.edge(2, arcEdge(0, y(k) - lap, lap, Math.PI / 2, -Math.PI / 2), z);
    }
  }
  return from(pen, { layers: zs.length, deep: (top - p.floor - p.under) / zs.length, over: Math.min(lap, more ? step : far - p.leave), rings: more + 1, corner: p.leave });
}

/** 구멍의 자리들 */
export function holesOf(p: CraftPart): [number, number][] {
  if (p.kind === 'marks') return nearby(p.draw?.spots ?? []);
  if (p.kind === 'bolt') return Array.from({ length: p.n }, (_, k) => { const a = (p.start + (360 * k) / p.n) * RAD; return [p.x + (p.w / 2) * Math.cos(a), p.y + (p.w / 2) * Math.sin(a)]; });
  const at = { x: p.x, y: p.y, turn: p.turn * RAD };
  // 줄마다 거꾸로 돌아온다
  return Array.from({ length: p.nx * p.ny }, (_, k) => { const j = Math.floor(k / p.nx); const i = j % 2 ? p.nx - 1 - (k % p.nx) : k % p.nx; return world(at, 1, i * p.px, j * p.py); });
}
/** 655차: 나사 밀링의 자리들 */
export const threadSpots = (p: Pick<CraftPart, 'x' | 'y' | 'draw'>): [number, number][] => (p.draw?.spots.length ? nearby(p.draw.spots) : [[p.x, p.y]]);
/** 가장 가까운 두 구멍의 사이 */
function closest(l: readonly [number, number][]): number {
  const rows = [...l].sort((a, b) => a[0] - b[0]);
  let best = Infinity;
  for (const [i, a] of rows.entries()) for (let j = i + 1; j < rows.length && rows[j]![0] - a[0] < best; j++) best = Math.min(best, Math.hypot(rows[j]![0] - a[0], rows[j]![1] - a[1]));
  return best;
}
function holes(p: CraftPart, stock: Shape, top: number): Try {
  const { cone, dia } = p.tool;
  // 654차: 센터와 접시는 공구의 지름이 아니라 윗면에 낸 자국만큼 넓다
  const wide = cone ? Math.min(dia, cone.tip + 2 * (top - p.floor) * Math.tan((cone.point / 2) * RAD)) : dia;
  const r = wide / 2;
  if (p.n * +(p.kind === 'bolt') + p.nx * p.ny * +(p.kind === 'grid') > MANY / 4) return ['many', p.kind === 'bolt' ? p.n : p.nx * p.ny];
  const near = p.kind === 'marks' ? closest(p.draw!.spots) : p.kind === 'bolt' ? (p.n > 1 ? p.w * Math.sin(Math.PI / p.n) : Infinity) : Math.min(p.nx > 1 ? p.px : Infinity, p.ny > 1 ? p.py : Infinity);
  if (near < wide - 1e-9) return ['hole-lap', near, wide];
  const list = holesOf(p);
  const out = list.findIndex(([x, y]) => inside(stock, x, y) < r - 1e-6);
  if (out >= 0) return ['hole-out', out + 1, ...list[out]!];
  return { x: list[0]![0], y: list[0]![1], steps: [], holes: list, layers: 1, deep: 0, over: 0, rings: 0, corner: 0 };
}

/** 도면의 구멍들을 왼쪽 앞에서 시작해 가까운 것부터 */
function nearby(l: readonly [number, number][]): [number, number][] {
  const rest = [...l];
  const out: [number, number][] = [];
  let [x, y] = rest.reduce(([a, b], [u, v]) => [Math.min(a, u), Math.min(b, v)], [Infinity, Infinity]);
  while (rest.length) {
    let [best, far] = [0, Infinity];
    for (const [k, [u, v]] of rest.entries()) {
      const d = Math.hypot(u - x, v - y);
      if (d < far - 1e-9) [best, far] = [k, d];
    }
    [[x, y]] = rest.splice(best, 1) as [[number, number]];
    out.push([x, y]);
  }
  return out;
}

/** 도면의 윤곽을 따라가는 가공 */
function* traced(p: CraftPart, stock: Shape, top: number, job: CraftJob): Generator<void, Try> {
  const draw = p.draw ?? { loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [] };
  const mm = job.mm ?? 1;
  for (const l of draw.loops) {
    const b = boxOf(l);
    const out = Math.max(stock.x - stock.hx - b[0], stock.y - stock.hy - b[1], b[2] - stock.x - stock.hx, b[3] - stock.y - stock.hy);
    // 포켓은 소재의 옆으로 열릴 수 있다
    if (p.kind === 'outline' ? out > 1e-6 : b[0] >= stock.x + stock.hx || b[2] <= stock.x - stock.hx || b[1] >= stock.y + stock.hy || b[3] <= stock.y - stock.hy) return ['out'];
  }
  const zs = layersOf(top, p.floor + p.under, p.down);
  const long = draw.loops.reduce((q, l) => q + l.reduce((s, e) => s + lengthOf(e), 0), 0);
  if (zs.length * (draw.loops.reduce((q, l) => q + l.length, 0) + long / p.tool.dia) > MANY) return ['many', zs.length];
  const got = yield* makeDraw({
    draw, out: p.kind === 'outline', dia: p.tool.dia, side: p.side, leave: p.leave, up: p.way === 'up', enter: p.enter, tan: Math.tan(p.angle * RAD), top, zs, bottom: job.stock.bottom, safe: job.safe, gap: job.gap, clear: job.clear, mm,
    stock: { inside: (x, y) => inside(stock, x, y), leaves: (x, y, dx, dy, far) => leaves(stock, x, y, dx, dy, far), box: [stock.x - stock.hx, stock.y - stock.hy, stock.x + stock.hx, stock.y + stock.hy] },
  });
  if (Array.isArray(got)) return got;
  const { steps, rings, over, ...more } = got;
  if (steps.length > MANY) return ['many', steps.length];
  return { x: steps[0]!.x, y: steps[0]!.y, steps, holes: [], layers: zs.length, deep: (top - p.floor - p.under) / zs.length, over, rings, corner: p.leave + more.left.reduce((q, l) => Math.max(q, l.t), 0), draw: more };
}

/** 도면의 선을 따라가는 가공 */
function* lined(p: CraftPart, stock: Shape, top: number, job: CraftJob): Generator<void, Try> {
  const line = p.draw?.line ?? { list: [], side: 0 as const, more: 0 };
  const edges = line.list.flatMap((l) => l.edges);
  if (edges.length && !line.list.some((l) => l.edges.some((e) => [0, 0.5, 1].some((s) => inside(stock, ...(pointAt(e, s) as [number, number])) > -p.tool.dia / 2)))) return ['out'];
  const zs = layersOf(top, p.floor, p.down);
  const long = edges.reduce((s, e) => s + lengthOf(e), 0);
  if (zs.length * (edges.length + long / p.tool.dia) > MANY) return ['many', zs.length];
  const got = yield* makeLine({ line, dia: p.tool.dia, leave: line.side ? p.leave : 0, way: p.way, tan: p.enter === 'plunge' ? null : Math.tan(p.angle * RAD), top, zs, safe: job.safe, gap: job.gap, mm: job.mm ?? 1, stop: p.draw!.stop, inside: (x, y) => inside(stock, x, y) });
  if (Array.isArray(got)) return got;
  const { steps, ...more } = got;
  if (steps.length > MANY) return ['many', steps.length];
  return { x: steps[0]!.x, y: steps[0]!.y, steps, holes: [], layers: zs.length, deep: (top - p.floor) / zs.length, over: p.tool.dia, rings: 1, corner: (line.side ? p.leave : 0) + more.left.reduce((q, l) => Math.max(q, l.t), 0), draw: { ...more, wide: [], tabs: [] } };
}
/** 도면의 윤곽에 내는 모따기 */
function* edged(p: CraftPart, stock: Shape, top: number, job: CraftJob, past: readonly Past[]): Generator<void, Try> {
  const { loops, islands, edge, stop } = p.draw!;
  const got = yield* makeEdge({ loops, islands, edge: edge!, cone: p.tool.cone ?? { point: 90, tip: 0 }, dia: p.tool.dia, up: p.way === 'up', stop, top, high: job.stock.top, safe: job.safe, gap: job.gap, mm: job.mm ?? 1, past, inside: (x, y) => inside(stock, x, y) });
  if (Array.isArray(got)) return got;
  const { steps, rings, low, reach, bites, ...more } = got;
  if (steps.length > MANY) return ['many', steps.length];
  return { x: steps[0]!.x, y: steps[0]!.y, steps, holes: [], layers: bites.length, deep: Math.max(bites[0]!, bites[bites.length - 1]!), over: edge!.wide, rings, corner: more.left.reduce((q, l) => Math.max(q, l.t), 0), draw: more, low, reach };
}

/** 655차: 나사 밀링 */
function threaded(p: CraftPart, stock: Shape, top: number, job: CraftJob): Made | [CraftText, ...number[]][] {
  const t = p.thread!;
  const mm = job.mm ?? 1;
  const grid = mm > 1 ? 1e-4 : 1e-3;
  const spots = threadSpots(p);
  const got = planThread(t, p.tool, top, grid, job.clear, mm);
  if (!got.ok) return got.whys;
  const out = t.side === 'in' ? spots.findIndex(([x, y]) => inside(stock, x, y) < t.root / 2 - 1e-6) : -1;
  if (out >= 0) return [['hole-out', out + 1, ...spots[out]!]];
  const { made } = got;
  if (spots.length * made.passes.length * made.blocks * (2 * made.turns + 4) > MANY) return [['many', made.turns]];
  const steps = threadSteps(t, made, spots, top + job.gap, job.safe, grid);
  // 한 번에 먹는 반지름 쪽 깊이
  let [was, deep] = [t.bare, 0];
  for (const { dia } of made.passes) {
    deep = Math.max(deep, Math.abs(dia - was) / 2);
    was = dia;
  }
  return { x: steps[0]!.x, y: steps[0]!.y, steps, holes: [], layers: made.passes.length, deep, over: deep, rings: made.turns * made.blocks, corner: 0, low: made.low, thread: made };
}

/** 657차: 그 가공이 윗면의 높이에서 뻗는 반지름과 지난 길 */
function trodBy(p: CraftPart, c: CraftCut): Trod {
  const { cone, dia } = p.tool;
  // T홈 커터의 머리는 윗면의 아래에 있다: 위에서 보이는 것은 목이 지난 데뿐이다
  const r = c.reach ?? (drills(p.kind) && cone ? Math.min(dia, cone.tip + 2 * (c.top - p.floor) * Math.tan((cone.point / 2) * RAD)) : (p.tool.shank ?? dia)) / 2;
  const runs: Trod['runs'] = c.holes.map(([x, y]) => ({ e: lineEdge(x, y, x, y), z: p.floor }));
  for (const { e, how, z0, z1 } of tracks(c)) if (how) runs.push({ e, z: Math.min(z0, z1) });
  return { part: c.part, r, runs };
}
/** 657차: 글자 새기기. 윗면은 글자마다의 높이 가운데 가장 높은 데다: 낮은 데를 지나는 글자가 있으면 짓지 않는다 */
function* lettered(p: CraftPart, stock: Shape, job: CraftJob, a: { k: number; at(s: readonly Edge[][], band: number): number; crest: number; past: readonly Past[]; trod: readonly Trod[]; engraved: Engraved }): Generator<void, CraftCut | [CraftText, ...number[]]> {
  const d = p.letter!;
  const mm = job.mm ?? 1;
  // 글자마다 적어도 이동 셋이 든다: 놓아 보기 앞에 거른다
  const count = d.spots.reduce((q, s) => q + s.text.replaceAll(' ', '').length, 0);
  if (count * 3 > MANY) return ['many', count];
  const bad = letterFault(d, p.tool, mm);
  if (bad) return bad;
  const wide = grooveAt(p.tool, d.deep);
  const letters = layLetters(d, wide);
  let now = -Infinity;
  for (const [n, l] of letters.entries()) {
    if (n % 64 === 63) yield;
    now = Math.max(now, a.at(l.strokes, wide / 2));
  }
  const top = p.top ?? now;
  if (top < now - 1e-9) return ['buried', top, now];
  if (top + job.gap > job.safe + 1e-9) return ['near', top + job.gap, job.safe];
  const zs = layersOf(top, top - d.deep, p.down);
  if (zs.length * letters.reduce((q, l) => q + l.strokes.reduce((s, e) => s + e.length + 3, 0), 0) > MANY) return ['many', zs.length];
  const got = yield* makeLetters({ letter: d, letters, tool: p.tool, top, zs, high: a.crest, bottom: job.stock.bottom, safe: job.safe, gap: job.gap, mm, past: a.past, trod: a.trod, engraved: a.engraved, inside: (x, y) => inside(stock, x, y) });
  if (Array.isArray(got)) return got;
  const { steps, low, ...letter } = got;
  return { part: a.k, x: steps[0]!.x, y: steps[0]!.y, near: top + job.gap, top, level: now, steps, holes: [], layers: zs.length, deep: d.deep / zs.length, over: wide, rings: letters.length, corner: 0, low, reach: wide / 2, letter };
}

/** 659차: 부품의 옆까지(안이면 +): 소재의 네모와, 첫 물림에서 끝까지 잘라 낸 둘레 */
function bodyOf(job: CraftJob): (x: number, y: number) => number {
  const stock = stockShape(job);
  const rims = job.gone?.edges;
  if (!rims) return (x, y) => inside(stock, x, y);
  const own = { loops: rims, islands: [] };
  return (x, y) => Math.min(inside(stock, x, y), roomIn(own, x, y) + job.gone!.leave);
}
/** 658차: 그 높이까지 비어 있는가: 소재의 밖이거나 앞의 가공이 깎은 데. 홈의 곁(공구가 빠져나가는 데까지)을 지난 길만 담는다 */
export function airOf(past: readonly Past[], job: CraftJob, p: CraftPart): Air {
  const mm = job.mm ?? 1;
  const reach = 6 * (p.tool.dia + p.slot!.wide) + 4 * job.clear;
  const [x0, y0, x1, y1] = boxOf(p.slot!.line);
  const near = [...past, ...(job.gone?.past ?? [])].map((q) => ({ ...q, runs: q.runs.filter(({ e }) => ((b) => b[0] - q.r < x1 + reach && b[2] + q.r > x0 - reach && b[1] - q.r < y1 + reach && b[3] + q.r > y0 - reach)(boxOf([e]))) }));
  return new Air(near, bodyOf(job), 0.02 / mm, job.stock.top);
}
/** 658차: 홈 깎기. now = 가운데 줄의 곁의 지금 높이 */
function* slotted(p: CraftPart, k: number, now: number, job: CraftJob, past: readonly Past[]): Generator<void, CraftCut | [CraftText, ...number[]]> {
  const s = p.slot!;
  const mm = job.mm ?? 1;
  const top = p.top ?? now;
  if (top < now - 1e-9) return ['buried', top, now];
  if (p.floor >= top - 1e-9) return ['nothing', p.floor, top];
  if (top + job.gap > job.safe + 1e-9) return ['near', top + job.gap, job.safe];
  if (p.side > p.tool.dia + 1e-9) return ['side', p.side, p.tool.dia];
  if (!s.head && (top - p.floor) / p.down > MANY) return ['many', 0];
  const zs = s.head ? [] : layersOf(top, p.floor, p.down);
  const got = yield* makeSlot({ slot: s, dia: p.tool.dia, top, floor: p.floor, zs, side: p.side, up: p.way === 'up', tan: p.enter === 'plunge' ? null : Math.tan(p.angle * RAD), bottom: job.stock.bottom, safe: job.safe, gap: job.gap, clear: job.clear, mm, inside: bodyOf(job), air: airOf(past, job, p) });
  if (Array.isArray(got)) return got;
  const { steps, rings, ...slot } = got;
  if (steps.length > MANY) return ['many', steps.length];
  const layers = s.head ? slot.levels.length : zs.length;
  return { part: k, x: steps[0]!.x, y: steps[0]!.y, near: top + job.gap, top, level: now, steps, holes: [], layers, deep: s.head ? Math.min(s.flute, s.head.high, top - p.floor) : (top - p.floor) / layers, over: slot.step, rings, corner: 0, low: p.floor, slot };
}

/** 앞의 가공이 통째로 깎은 데 */
interface Cleared {
  shape: Shape | null;
  /** 648차: 도면의 포켓(둘레와 섬) */
  draw?: CraftDraw;
  /** 테두리에서 이만큼 안쪽까지 */
  skin: number;
  z: number;
}
/** 도면의 포켓에서 가장 가까운 벽까지(밖이거나 섬 위면 음수) */
function roomIn(d: Pick<CraftDraw, 'loops' | 'islands'>, x: number, y: number): number {
  const on = d.loops.some((l) => windingOf(l, x, y) !== 0) && !d.islands.some((l) => windingOf(l, x, y) !== 0);
  let far = Infinity;
  for (const l of [...d.loops, ...d.islands]) for (const e of l) far = Math.min(far, distanceTo(e, x, y));
  return on ? far : -far;
}
/** s = 다음 가공의 네모나 원, 또는 도면의 윤곽들. fine = 도면의 윤곽을 볼 때의 가장 작은 걸음. band = 윤곽의 곁으로 이만큼까지(649차: 선과 모따기는 선의 곁만 깎는다) */
const covers = (c: Cleared, s: Shape | readonly Edge[][], fine: number, band = 0): boolean => {
  if (!c.shape && !c.draw) return true;
  const flat = Array.isArray(s) ? null : (s as Shape);
  const loops = flat ? [] : (s as readonly Edge[][]);
  if (flat && c.shape) {
    for (const [x, y] of rim(flat, Math.max(1e-3, (flat.hx + flat.hy) / 20))) if (inside(c.shape, x, y) < c.skin + 1e-4 * (1 + c.shape.r)) return false;
    return true;
  }
  // 벽까지의 거리는 길보다 빨리 바뀌지 않는다: 긴 변의 가운데가 섬이나 벽을 지나는지 끝까지 안다
  const room = (x: number, y: number): number => (c.draw ? roomIn(c.draw, x, y) : inside(c.shape!, x, y));
  const pts = flat ? [...rim(flat, Math.max(1e-3, (flat.hx + flat.hy) / 20))] : [];
  const edges = flat ? pts.map(([x, y], k) => lineEdge(x, y, ...pts[(k + 1) % pts.length]!)) : loops.flat();
  if (!edges.every((e) => holds(e, room, c.skin + band + 1e-4, fine))) return false;
  if (band) return true;
  // 섬을 품은 가공이면 그 자리에는 섬이 서 있다
  return !c.draw?.islands.some((q) => (flat ? inside(flat, q[0]!.ax, q[0]!.ay) > 0 : loops.some((l) => within(q, l))));
};

/**
 * 선의 곁이 통째로 깎인 데에 들었으면 그 바닥, 아니면 소재의 윗면.
 * 654차: 이미 깎은 벽의 모따기는 그 벽의 곁에서 본다(전에는 볼 선이 없어, 다른 데를 판 포켓의 바닥이라도 그것을 모서리의 높이로 삼았다)
 */
function beside(p: CraftPart, at: (s: readonly Edge[][], band: number) => number): number {
  if (p.kind === 'edge') return at([...p.draw!.loops, ...p.draw!.islands], p.draw!.edge!.wide);
  const line = p.draw?.line;
  const r = p.tool.dia / 2;
  const more = line?.more ?? 0;
  return at((line?.list ?? []).map((l) => (l.closed ? l.edges : (stretched(l.edges, more, more) ?? l.edges))), line?.side ? 2 * r + p.leave : r);
}

/** 661차: 그 가공의 앞까지 온 면을 걷은 높이 */
const crestAt = (job: CraftJob, k: number): number => job.parts.slice(0, k).reduce((z, p) => (p.kind === 'face' ? Math.min(z, p.floor + p.under) : z), job.stock.top);
/** 661차: 3D 모형의 황삭을 지을 수 없는 까닭(지을 수 있으면 비었다). 모형은 소재의 안에 있어야 한다 */
function solidWhys(job: CraftJob, k: number): [CraftText, ...number[]][] {
  const p = job.parts[k]!;
  const d = (p.solid ?? p.scan)!;
  const now = crestAt(job, k);
  const top = p.top ?? now;
  const s = stockShape(job);
  const tol = 0.01 / (job.mm ?? 1);
  // 여섯 쪽: 왼쪽 · 오른쪽 · 앞 · 뒤 · 아래 · 위
  const out = [s.x - s.hx - d.min[0]!, d.max[0]! - s.x - s.hx, s.y - s.hy - d.min[1]!, d.max[1]! - s.y - s.hy, job.stock.bottom - d.min[2]!, d.max[2]! - job.stock.top];
  return [
    ...(top < now - 1e-9 ? [['buried', top, now] as [CraftText, ...number[]]] : []),
    ...(p.floor >= top - 1e-9 ? [['nothing', p.floor, top] as [CraftText, ...number[]]] : []),
    ...(top + job.gap > job.safe + 1e-9 ? [['near', top + job.gap, job.safe] as [CraftText, ...number[]]] : []),
    ...(p.solid && p.side > p.tool.dia + 1e-9 ? [['side', p.side, p.tool.dia] as [CraftText, ...number[]]] : []),
    ...((p.tool.nose ?? 0) > p.tool.dia / 2 + tol / 10 ? [['nose', p.tool.nose!, p.tool.dia / 2] as [CraftText, ...number[]]] : []),
    ...out.flatMap((v, n): [CraftText, ...number[]][] => (v > tol ? [['solid-out', n, v]] : [])),
  ];
}
/** 661차: 워커에 보낼 물음. 지을 수 없는 값이면 null(까닭은 makeCraft가 준다) */
export function solidAsk(job: CraftJob, k: number): Omit<SolidAsk, 'tri'> | null {
  const p = job.parts[k]!;
  if (solidWhys(job, k).length || !(job.stock.top > job.stock.bottom) || job.safe <= job.stock.top) return null;
  const s = stockShape(job);
  return { stock: { x0: s.x - s.hx, y0: s.y - s.hy, x1: s.x + s.hx, y1: s.y + s.hy }, top: p.top ?? crestAt(job, k), floor: p.floor, dia: p.tool.dia, nose: Math.min(p.tool.nose ?? 0, p.tool.dia / 2), down: p.down, side: p.side, leave: p.leave, under: p.under, tan: Math.tan(p.angle * RAD), up: p.way === 'up', along: p.solid!.along, safe: job.safe, gap: job.gap, clear: job.clear, mm: job.mm ?? 1 };
}

/** 662차: 다듬기를 지을 수 없는 까닭 */
function scanWhys(job: CraftJob, k: number): [CraftText, ...number[]][] {
  const p = job.parts[k]!;
  const d = p.scan!;
  const mm = job.mm ?? 1;
  const r = p.tool.dia / 2;
  const nose = Math.min(p.tool.nose ?? 0, r);
  const why = (on: boolean, ...w: [CraftText, ...number[]]): [CraftText, ...number[]][] => (on ? [w] : []);
  return [
    ...solidWhys(job, k),
    ...why(job.parts.slice(k).some((q) => q.solid), 'scan-order'),
    ...why(!(nose > 0), 'scan-flat'),
    ...why(d.tol < leastTol(mm) - 1e-12, 'scan-tol', d.tol, leastTol(mm)),
    ...why(d.step !== null && d.step > LAP * p.tool.dia, 'scan-wide', d.step ?? 0, p.tool.dia),
    ...why(nose > 0 && d.high !== null && d.high > 0.8 * nose, 'scan-high', d.high ?? 0, nose),
    ...why(d.most > r + 1e-9, 'scan-most', d.most, r),
    ...why(d.rough !== null && d.rough > d.most + 1e-9, 'scan-rough', d.rough ?? 0, d.most),
    ...why(!!d.box && !(d.box[2] > d.box[0] && d.box[3] > d.box[1]), 'scan-box'),
  ];
}
/** 662차: 다듬는 줄의 사이: 넣은 것이나, 넣은 골의 높이에서 */
const scanStep = (p: CraftPart): number => p.scan!.step ?? stepFor(tipOf(p.tool.dia, p.tool.nose ?? 0), p.scan!.high!);
/** 662차: 다듬는 길을 셈할 물음과, 앞의 가공들의 길(before = 그 가공들을 지은 것. 황삭이 없으면 소재를 모른다). 지을 수 없는 값이면 null */
export function scanAsk(job: CraftJob, k: number, before: readonly CraftCut[]): { ask: Omit<ScanAsk, 'tri' | 'left'>; before: ScanBefore | null } | null {
  const p = job.parts[k]!;
  const d = p.scan!;
  if (scanWhys(job, k).length || !(job.stock.top > job.stock.bottom) || job.safe <= job.stock.top) return null;
  const s = stockShape(job);
  const rough = before.find((c) => c.solid);
  return {
    ask: { min: d.min, max: d.max, top: p.top ?? crestAt(job, k), floor: p.floor, dia: p.tool.dia, nose: Math.min(p.tool.nose!, p.tool.dia / 2), leave: p.leave, step: scanStep(p), tol: d.tol, most: d.most, along: d.along, way: p.way, link: d.link, box: d.box, tan: Math.tan(p.angle * RAD), safe: job.safe, gap: job.gap, mm: job.mm ?? 1 },
    before: rough
      ? {
          min: [s.x - s.hx, s.y - s.hy, job.stock.bottom], max: [s.x + s.hx, s.y + s.hy, job.stock.top], safe: job.safe, more: rough.deep + job.parts[rough.part]!.under,
          cuts: before.map((c) => ((t) => ({ dia: t.dia, nose: t.nose ?? 0, ball: !!t.ball, steps: Float64Array.from(c.steps.flatMap((q) => [q.how, q.x, q.y, q.z])) }))(job.parts[c.part]!.tool)),
        }
      : null,
  };
}

/** 가공마다의 길. 하나라도 지을 수 없으면 까닭들 */
export function* makeCraft(job: CraftJob): Generator<void, { ok: true; cuts: CraftCut[] } | { ok: false; whys: CraftWhy[] }> {
  const whys: CraftWhy[] = [];
  const cuts: CraftCut[] = [];
  const stock = stockShape(job);
  const { top: high, bottom } = job.stock;
  const no = (part: number, text: CraftText, ...at: number[]): void => void whys.push({ part, text, at });
  if (!(high > bottom)) no(-1, 'stock', high, bottom);
  if (job.safe <= high) no(-1, 'safe', job.safe, high);
  const cleared: Cleared[] = [{ shape: null, skin: 0, z: high }];
  const calls = new Map<string, CraftTool>();
  const lengths = new Map<number, string>();
  /** 649차: 앞의 가공들이 지난 길(모따기가 박히지 않는지 본다) */
  const past: Past[] = [];
  const rough = job.parts.findIndex((p) => p.solid);
  const solid = rough < 0 ? job.parts.findIndex((p) => p.scan) : rough;
  const keeps = job.parts.some((p) => (p.kind === 'edge' && !p.draw?.edge?.done) || p.kind === 'letter' || p.slot);
  /** 657차: 글자가 지나는 데를 앞뒤의 가공이 깎는지 볼 길들, 온 면을 걷은 높이, 새긴 글자들 */
  const writes = job.parts.some((p) => p.kind === 'letter');
  const trod: Trod[] = [];
  let crest = high;
  const engraved = new Engraved();
  const at = (s: Shape | readonly Edge[][], band = 0): number => cleared.reduce((z, c) => (c.z < z && covers(c, s, 0.004 / (job.mm ?? 1), band) ? c.z : z), high);
  for (const [k, p] of job.parts.entries()) {
    yield;
    const { tool } = p;
    const same = calls.get(tool.call);
    if (same && Math.abs(same.dia - tool.dia) > 1e-9) no(k, 'tool', same.dia, tool.dia);
    else if (same && (!same.cone !== !tool.cone || (same.cone && (same.cone.point !== tool.cone!.point || same.cone.tip !== tool.cone!.tip)) || !same.ball !== !tool.ball || (same.nose ?? 0) !== (tool.nose ?? 0) || !same.dove !== !tool.dove || (same.dove ? same.dove.angle !== tool.dove!.angle || same.dove.tip !== tool.dove!.tip : same.shank !== tool.shank))) no(k, 'shape-tool');
    calls.set(tool.call, same ?? tool);
    const h = tool.h ?? (/^\d+$/.test(tool.call) ? Number(tool.call) : null);
    if (h !== null) {
      if ((lengths.get(h) ?? tool.call) !== tool.call) no(k, 'length', h);
      lengths.set(h, lengths.get(h) ?? tool.call);
    }
    const drill = drills(p.kind);
    const trace = drawn(p.kind);
    const follow = follows(p.kind);
    const mill = p.kind === 'thread';
    // 661차: 다른 가공은 모형을 모른다. 모형에 견준 확인을 지날 수 있는 것은 모형보다 위만 깎는 윗면 깎기뿐이다
    if (solid >= 0 && solid !== k && p.kind !== 'face' && !p.scan) {
      no(k, 'solid-mix');
      continue;
    }
    if (p.solid) {
      const whys0 = solidWhys(job, k);
      const { made } = p.solid;
      for (const [text, ...v] of whys0) no(k, text, ...v);
      if (!whys0.length && (!made || 'fault' in made)) no(k, made?.fault === 'many' ? 'many' : made?.fault === 'cusp' ? 'solid-cusp' : 'solid-miss', rise(tipOf(tool.dia, tool.nose ?? 0), Math.min(p.side, LAP * tool.dia) / 2), p.down);
      if (whys0.length || !made || 'fault' in made) continue;
      const top = p.top ?? crestAt(job, k);
      cuts.push({ part: k, x: made.steps[0]!.x, y: made.steps[0]!.y, near: top + job.gap, top, level: crestAt(job, k), steps: made.steps, holes: [], layers: made.levels.length, deep: made.deep, over: made.over, rings: made.rows, corner: p.leave, low: made.levels[made.levels.length - 1]!, solid: { levels: made.levels, dead: made.dead, cusp: made.cusp } });
      continue;
    }
    if (p.scan) {
      const whys0 = scanWhys(job, k);
      const { made } = p.scan;
      for (const [text, ...v] of whys0) no(k, text, ...v);
      // 앞의 가공을 지을 수 없으면 그것만 말한다: 이 길은 아직 셈하지 않았다
      if (whys0.length || (!made && whys.length)) continue;
      if (!made || 'fault' in made) {
        no(k, made?.fault === 'many' ? 'many' : made?.fault === 'heavy' ? 'scan-heavy' : 'scan-miss', p.scan.most);
        continue;
      }
      const top = p.top ?? crestAt(job, k);
      const { steps, low, ...own } = made;
      cuts.push({ part: k, x: steps[0]!.x, y: steps[0]!.y, near: top + job.gap, top, level: crestAt(job, k), steps, holes: [], layers: 1, deep: p.scan.most, over: made.step, rings: made.rows.length, corner: p.leave, low, scan: own });
      continue;
    }
    if (p.kind === 'letter') {
      const got = yield* lettered(p, stock, job, { k, at, crest, past, trod, engraved });
      if (!Array.isArray(got)) cuts.push(got);
      else no(k, got[0], ...(got.slice(1) as number[]));
      continue;
    }
    if (p.slot) {
      const got = yield* slotted(p, k, at([p.slot.line], slotWidth(p.slot, tool.dia) / 2), job, past);
      if (Array.isArray(got)) no(k, got[0], ...(got.slice(1) as number[]));
      else {
        cuts.push(got);
        if (writes) trod.push(trodBy(p, got));
        // 머리는 윗면의 아래를 깎으므로 위에서 비어 있게 만들지 않는다
        if (!p.slot.head) past.push(pastOf(got, tool.dia / 2));
      }
      continue;
    }
    const own = mill ? null : trace || follow ? stock : p.kind === 'face' || p.kind === 'boss' || p.kind === 'disc' ? stock : drill ? null : shapeOf(p);
    if (own && own !== stock && own.r > Math.min(own.hx, own.hy) + 1e-9) no(k, 'radius', own.r, Math.min(own.hx, own.hy));
    if ((p.kind === 'boss' || p.kind === 'disc') && shapeOf(p).r > Math.min(p.w, p.kind === 'disc' ? p.w : p.l) / 2 + 1e-9) no(k, 'radius', p.r, Math.min(p.w, p.l) / 2);
    if (!drill && !mill && !follow && (!trace || p.draw?.whole) && p.side > tool.dia + 1e-9) no(k, 'side', p.side, tool.dia);
    const level = p.kind === 'edge' && !p.draw?.edge?.done ? yield* edgeTops(p.draw?.loops ?? [], p.draw?.islands ?? [], past, (x, y) => inside(stock, x, y), high, job.mm ?? 1) : null;
    const now = level ? level.top : follow ? beside(p, at) : trace && p.kind === 'cavity' ? at(p.draw?.loops ?? []) : own ? at(own) : mill ? threadSpots(p).reduce((z, [x, y]) => Math.max(z, at({ x, y, hx: p.thread!.root / 2, hy: p.thread!.root / 2, r: p.thread!.root / 2, turn: 0 })), -Infinity) : holesOf({ ...p, n: Math.min(p.n, 1e4), nx: Math.min(p.nx, 1e3), ny: Math.min(p.ny, 1e3) }).reduce((z, [x, y]) => Math.max(z, at({ x, y, hx: tool.dia / 2, hy: tool.dia / 2, r: tool.dia / 2, turn: 0 })), -Infinity);
    const top = p.top ?? now;
    if (p.kind === 'marks' && !p.draw?.spots.length) {
      no(k, 'none');
      continue;
    }
    // 이미 깎아 둔 부품의 모서리는 사람이 넣은 높이를 믿는다
    if (top < now - 1e-9 && !p.draw?.edge?.done && !p.thread?.made) no(k, 'buried', top, now);
    if (level && top >= now - 1e-9 && level.low[2] < top - 1e-6) no(k, 'edge-gone', ...level.low, top);
    const floor = p.floor + (drill || follow ? 0 : p.under);
    if (p.kind !== 'edge' && !mill && floor >= top - 1e-9) no(k, 'nothing', floor, top);
    if (top + job.gap > job.safe + 1e-9) no(k, 'near', top + job.gap, job.safe);
    if (whys.length && whys[whys.length - 1]!.part === k) continue;
    if (mill) {
      const q = threaded(p, stock, top, job);
      if (Array.isArray(q)) for (const [text, ...v] of q) no(k, text, ...v);
      else {
        cuts.push({ part: k, near: top + job.gap, top, level: now, ...q });
        if (writes) trod.push(trodBy(p, cuts[cuts.length - 1]!));
      }
      continue;
    }
    const got = p.kind === 'line' ? yield* lined(p, stock, top, job) : p.kind === 'edge' ? yield* edged(p, stock, top, job, past) : trace ? yield* traced(p, stock, top, job) : drill ? holes(p, stock, top) : p.kind === 'face' ? face(p, stock, top, job) : p.kind === 'pocket' || p.kind === 'round' ? pocket(p, shapeOf(p), top) : boss(p, shapeOf(p), stock, top, job);
    if (Array.isArray(got)) {
      no(k, got[0], ...got.slice(1) as number[]);
      continue;
    }
    const cut: CraftCut = { part: k, near: top + job.gap, top, level: now, ...got };
    cuts.push(cut);
    if (writes) trod.push(trodBy(p, cut));
    // 드릴의 끝은 뾰족하다: 온 지름으로 깎인 것은 끝에서 반지름만큼 위부터로 본다(90도까지의 날에서 맞다)
    if (keeps && drill && p.cycle !== 'spot' && p.cycle !== 'tap' && p.cycle !== 'sink') past.push({ r: tool.dia / 2, runs: cut.holes.map(([x, y]) => ({ e: lineEdge(x, y, x, y), z: floor + (p.cycle === 'flat' || p.cycle === 'ream' ? 0 : tool.dia / 2) })), floors: [] });
    else if (keeps && !drill && p.kind !== 'edge') past.push(pastOf(cut, tool.dia / 2));
    if (p.kind === 'face') {
      cleared.push({ shape: null, skin: 0, z: floor });
      crest = Math.min(crest, floor);
    }
    else if (p.kind === 'pocket' || p.kind === 'round') cleared.push({ shape: shapeOf(p), skin: got.corner, z: floor });
    else if (p.kind === 'cavity' && p.draw?.whole) cleared.push({ shape: null, draw: p.draw, skin: got.corner, z: floor });
  }
  // ── 657차: 새긴 뒤의 가공이 글자를 깎아 없애나 ──
  for (const c of whys.length ? [] : cuts) {
    if (!c.letter) continue;
    const gone = yield* lower(c.letter.lines, c.letter.wide / 2, trod.filter((t) => t.part > c.part), c.top, 0.004 / (job.mm ?? 1));
    if (gone) no(c.part, 'letter-later', job.parts[gone.part]!.card === undefined ? gone.part + 1 : job.parts[gone.part]!.card! + 1, gone.x, gone.y, gone.z);
  }
  return whys.length ? { ok: false, whys } : { ok: true, cuts };
}
