/**
 * 590차: 견주기 탭의 「깎은 모양」 묶음 — 두 프로그램을 같은 소재에서 끝까지 깎아 남은 모양을 견준다(준비 shape-setup.ts, 셈 src/sim/shape.ts는 워커 src/worker/shape.worker.ts).
 *
 * - 견주기를 열면 저절로 셈한다(이동이 아주 많으면 누를 때 — 거절하지 않는다). 셈하는 동안 화면은 그대로 쓰고, 「그만두기」는 워커를 끝낸다
 * - 판정: 다른 곳이 없고 모르는 것도 없을 때만 「같습니다」. 모르는 것이 하나라도 있으면 그 까닭을 적고 같다고 하지 않는다
 * - 자리마다 한 줄(부피가 큰 것부터, 칸보다 좁은 띠는 따로) — 누르면 둘레 상자를 그리고 카메라를 옮긴다. 3D 칠하기는 연 문서가 깎은 소재에 더 깎인 곳(파랑)과 덜 깎인 곳(주황)
 * - 깎기 탭의 공구 표나 소재를 고친 뒤 견주기 탭으로 오면 새 값으로 다시 셈한다
 * - 594차: 탭(브리지)으로 보이는 남은 살(src/sim/frame.ts)은 다른 곳과 따로 늘어놓는다(목표 모양과 견줄 때만 있다)
 * - 600차: 옆에서 본 자리는 소재의 그림에 없어, 고르면 그것을 칠한 목표 모양(src/sim/side-paint.ts)으로 그림을 바꾼다. 한 번에 하나만 그린다(두 덩어리의 면이 거의 겹친다)
 * - 604차: 목표 모양과 견줄 때는 답을 받은 뒤에도 워커를 두고 다음 셈을 거기에 맡긴다(stays — 간직한 물림을 다시 깎지 않는다). 맡긴 것마다 끝을 알리는 답이 차례대로 하나씩 오므로, 그만둔 셈의 답은 그 수만큼 흘려보낸다.
 *   끄거나 다른 문서 · 다른 목표 모양을 열거나 그만두면(drop), 실패했거나, 워커가 다 담지 못했다고 하면 끝낸다
 * - 606차: 고운 답을 셈하는 동안 성긴 칸으로 먼저 견준 어림(early)이 오면 부피와 칠한 소재만 보이고 어림이라고 적는다. 자리의 목록 · 판정 · 저장하는 것은 모두 고운 답(result)만 쓴다. 칠한 것을 보던 중이면 어림과 고운 답에도 이어 칠한다
 * - 591차: 목표 모양(STL)과 견주는 target-ui.ts가 물려받아 준비와 글만 바꾼다. 592차: 아래에서도 깎은 소재면 아래에서 본 그물을 뒤집어 함께 그린다
 */
import type { Mesh3d, Pick3d, Scene3d } from 'opencad-viewer3d';
import { applyAffine, invertAffine } from '../affine';
import { faceMatrix } from '../sim/face';
import type { GridSpec } from '../sim/grid';
import { LESS_RGB, MORE_RGB, STOCK_RGB, fanIndices, gridIndices } from '../sim/mesh';
import type { ShapeInput, ShapePlace, ShapeResult } from '../sim/shape';
import type { ShapeDone, ShapeMesh, ShapeReply, ShapeRough, StlAsk } from '../sim/shape-protocol';
import { across, along } from '../sim/sides';
import type { StlLook } from '../sim/target';
import { docLate } from './core';
import { unitLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { TOOLS_KEY, readJson } from './faces';
import { fileText, joinMixed, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { shop } from './machine';
import { group, row, wrapped, type InfoPanel } from './panel-info';
import { errorText, rawParts, workerFault } from './protocol';
import { shapeSetup, type ShapeDoc, type ShapeOptions, type ShapeReady } from './shape-setup';

const SHAPE_GROUP = '깎은 모양 견주기';
const GOAL_GROUP = '목표 모양';
/** 두 쪽의 이동이 이보다 많으면 저절로 셈하지 않고 누를 때 셈한다(막지 않는다) */
const AUTO_MOVES = 300_000;

/** 견주기 틀(compare-ui.ts)이 해 주는 것 */
export interface ShapeHooks {
  /** 길을 견줄 때 견주지 못한 부분이 있나 */
  gaps(): boolean;
  /** 선분을 강조하고 카메라를 옮긴다(from = 그쪽에서 보아야 보이는 자리, lean = 그 방향에서 비스듬히 봐도 되는 만큼) */
  show(seg: number[], origin: readonly number[], fly: boolean, from: readonly number[] | null, lean?: number): void;
  /** 장면을 다시 올린다 */
  redraw(): void;
}

type State = 'idle' | 'busy' | 'done' | 'blocked' | 'error' | 'stopped';

/** 유효 숫자 셋: 부피는 고르게 흩은 점으로 센 어림이다 */
export const about = (v: number): string => fmtNum(v, Math.max(0, 2 - Math.floor(Math.log10(Math.max(v, 1e-6)))));
const css = (c: readonly number[]): string => `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`;

export class ShapeView {
  private state: State = 'busy';
  private worker: Worker | null = null;
  /** 604차: 워커에 맡기고 끝을 듣지 못한 수, 그 가운데 이미 그만둔 것의 수 */
  private owed = 0;
  private stale = 0;
  /** 604차: 답을 받은 뒤에도 워커를 두나(target-ui.ts), 지금 워커가 다음에 쓸 것을 갖고 있나 · 읽어 둔 부품 */
  protected readonly stays: boolean = false;
  protected holds = false;
  protected have: number | null = null;
  private run = 0;
  protected done = 0;
  private why: Mixed = [];
  protected ready: ShapeReady | null = null;
  result: ShapeResult | null = null;
  /** 606차: 고운 답을 기다리는 동안 보이는 어림과, 셈하기 전에 칠한 것을 보던 중이었나 */
  protected early: ShapeRough | null = null;
  private wish = false;
  private meshes: Mesh3d[] | null = null;
  /** 600차: 옆의 자리를 칠한 목표 모양과, 자리마다의 첫 삼각형(옆의 자리가 없으면 null) */
  private goal: { meshes: Mesh3d[]; starts: Uint32Array } | null = null;
  protected sig = '';
  private box: HTMLElement | null = null;
  /** 3D에 칠하는 중 */
  painted = false;
  /** 그 그림이 목표 모양인가(아니면 깎은 소재) */
  private onGoal = false;
  /** 고른 자리(−1 = 없음) */
  at = -1;

  constructor(
    protected readonly p: InfoPanel,
    protected readonly d: NcDoc,
    private readonly other: ShapeDoc | null,
    private readonly hooks: ShapeHooks,
  ) {}

  /** 견주기를 연 때: 이동이 아주 많으면 누를 때까지 기다린다 */
  start(): void {
    const n = (this.d.nc?.moves.count ?? 0) + (this.other?.nc?.moves.count ?? 0);
    if (n <= AUTO_MOVES) return void this.begin();
    this.state = 'idle';
    this.why = [`두 파일의 이동이 ${fmtInt(n)}개라 시간이 걸립니다.`];
    this.fill();
  }

  /** 도는 셈을 멈추고 결과를 놓는다 */
  drop(): void {
    this.quit();
    this.reset();
    this.wish = false;
  }
  /** 워커를 끝낸다(간직한 것도 함께 사라진다) */
  private quit(): void {
    this.worker?.terminate();
    [this.worker, this.owed, this.stale, this.holds, this.have] = [null, 0, 0, false, null];
  }
  /** 결과를 놓는다 */
  protected reset(): void {
    this.run++;
    this.ready = this.result = this.early = this.meshes = this.goal = null;
    this.painted = this.onGoal = false;
    this.at = -1;
    delete this.d.shown?.shape;
    delete this.d.shown?.thin;
    delete this.d.shown?.tab;
  }

  /** 깎기 탭의 공구 표와 고른 면과 소재 — 바뀌면 다시 셈한다 */
  protected now(): string {
    const pick = this.p.host.simPick?.();
    return JSON.stringify([readJson(TOOLS_KEY, {}), pick?.want ?? null, pick?.ownStock(this.ready?.face ?? 'up') ?? null, this.d.nc?.compRuns ? [this.d.compAs ?? null, shop.get().list[shop.get().use]?.radii ?? null] : 0]);
  }

  /** 견줄 것을 읽는 동안: 앞 결과를 놓고 기다린다 */
  wait(): void {
    const was = this.painted;
    // 어림이 오기 전에 또 고쳤으면 앞서 보던 대로
    this.wish = was || (this.wish && this.busy && !this.early);
    if (this.stays) {
      // 새로 맡기기까지 걸릴 수 있다(더한 파일을 읽는다)
      if (this.owed > this.stale) this.worker!.postMessage(null);
      this.stale = this.owed;
    } else this.quit();
    this.reset();
    if (was) this.hooks.redraw();
    this.state = 'busy';
    this.done = 0;
    this.fill();
  }

  async begin(): Promise<void> {
    this.wait();
    const { run } = this;
    // 탭을 먼저 그린다(준비는 이동을 몇 번 훑는다)
    await new Promise((r) => setTimeout(r));
    if (run !== this.run) return;
    try {
      this.prepare();
    } catch (e) {
      if (run === this.run) this.fail(e);
    }
  }

  protected options(): ShapeOptions {
    const { host } = this.p;
    return {
      tools: readJson(TOOLS_KEY, {}),
      face: host.simPick?.()?.want ?? null,
      stock: (face) => host.simPick?.()?.ownStock(face) ?? null,
      wcs: (v, dialect) => docLate().wcsLabel(v, dialect as never),
      phone: host.phone,
      memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      as: this.d.compAs ?? null,
    };
  }

  /** 두 쪽을 같은 조건으로 준비해 맡긴다 */
  protected prepare(): void {
    this.launch(shapeSetup(this.d, this.other!, this.options()));
  }

  protected launch(ready: ShapeReady | Mixed): void {
    if (!('input' in ready)) {
      this.why = ready;
      this.end('blocked');
      return;
    }
    if (this.hooks.gaps()) ready.doubts.push({ text: ['견주지 못한 부분에 적은 것이 있습니다.'] });
    this.ready = ready;
    this.sig = this.now();
    this.post(ready.input);
  }

  /** 워커에 맡긴다 */
  protected post(ask: ShapeInput | StlAsk): void {
    const w = this.spawn();
    this.owed++;
    w.postMessage(ask);
  }

  /** 셈하거나 견줄 것을 읽는 중인가 */
  protected get busy(): boolean {
    return this.state === 'busy';
  }

  /** 이번 셈의 워커(이미 있으면 그것) */
  private spawn(): Worker {
    if (this.worker) return this.worker;
    const w = (this.worker = new Worker(new URL('../worker/shape.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-shape' }));
    w.onmessage = (ev: MessageEvent<ShapeReply>) => {
      if (this.worker !== w) return;
      const m = ev.data;
      const ends = m.type !== 'progress' && m.type !== 'rough';
      if (ends) this.owed--;
      if (this.stale) {
        if (ends) this.stale--;
        return;
      }
      if (m.type === 'stopped') return;
      if (m.type === 'progress') {
        this.done = m.done;
        return this.tell();
      }
      if (m.type === 'rough') return this.glance(m);
      if (m.type === 'failed' && !this.held) return this.fail(new Error(m.why));
      if (m.type === 'stl') {
        try {
          this.looked(m.look);
        } catch (e) {
          this.fail(e);
        }
        return;
      }
      // 메모리가 모자라 실패했으면 간직한 것도 놓는다
      if (m.type === 'failed') this.holds = false;
      else if (m.kept !== undefined) this.holds = m.kept;
      // 셈하는 동안 공구 표나 소재를 고쳤으면 새 값으로
      if (this.sig !== this.now()) return void this.begin();
      const out = m.type === 'failed' ? this.held : this.settle(m);
      if (out) this.show(out);
    };
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      if (this.worker !== w) return;
      // 답을 이미 받았으면 간직한 것만 잃는다
      if (!this.busy) return this.quit();
      this.holds = false;
      if (this.held) this.show(this.held);
      else this.fail(workerFault(ev, '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'));
    };
    return w;
  }

  /** 606차: 어림을 보인다. 그 사이에 공구 표나 소재를 고쳤으면 두고, 고운 답이 왔을 때 처음부터 */
  private glance(m: ShapeRough): void {
    if (this.sig !== this.now()) return;
    this.early = m;
    this.meshes = m.mesh && this.meshesOf(m.mesh, this.ready!);
    this.fill();
    if (this.wish) this.setPaint(true);
  }

  private show(out: ShapeDone): void {
    const was = this.painted;
    this.painted = false;
    this.early = null;
    this.result = out.result;
    this.meshes = out.mesh && this.meshesOf(out.mesh, this.ready!);
    this.goal = out.mesh?.goal ? { meshes: this.goalOf(out.mesh, this.ready!), starts: out.mesh.goal.starts } : null;
    this.end('done');
    if (was && this.meshes) this.setPaint(true);
    else if (was) this.hooks.redraw();
  }

  /** 이미 견준 답을 붙들고 더 깎아 보는 중이면 그 답(target-ui.ts). 더 깎아 보다가 실패하면 이것을 보인다 */
  protected get held(): ShapeDone | null {
    return null;
  }

  /** 셈이 끝났다: 쓸 답, 더 셈할 것을 맡겼으면 null(target-ui.ts) */
  protected settle(m: ShapeDone): ShapeDone | null {
    return m;
  }

  /** 목표 모양을 읽었다(target-ui.ts) */
  protected looked(_look: StlLook): void {}

  private end(state: State): void {
    if (!this.holds || (state !== 'done' && state !== 'blocked')) this.quit();
    this.state = state;
    if (state === 'blocked') this.sig = this.now();
    this.fill();
  }

  /** 어림에 칠한 것을 보다가 그만두었거나 실패했다 */
  private unpaint(): void {
    this.early = null;
    if (!this.painted) return;
    this.painted = false;
    this.hooks.redraw();
  }

  private fail(e: unknown): void {
    this.unpaint();
    this.why = rawParts(`깎은 모양을 견주지 못했습니다: ${errorText(e, false)}`);
    this.sig = this.now();
    this.end('error');
  }

  /** 셈하는 동안의 글을 새로 적는다 */
  protected tell(): void {
    const el = this.box?.querySelector('#shape-status');
    if (el) el.textContent = this.progress();
  }

  protected progress(): string {
    return this.done ? `두 프로그램을 끝까지 깎아 견주는 중… ${fmtInt(Math.min(99, Math.floor(this.done * 100)))}%` : '깎은 모양을 견주려고 준비하는 중…';
  }

  // ── 3D ──

  private meshesOf(m: ShapeMesh, ready: ShapeReady): Mesh3d[] {
    const index = new Map<string, Uint32Array>();
    const shared = (cols: number, rows: number, flat: boolean, under = false): Uint32Array => {
      const k = `${under} ${flat} ${cols} ${rows}`;
      if (!index.has(k)) index.set(k, under ? shared(cols, rows, flat).slice().reverse() : flat ? fanIndices(cols, rows) : gridIndices(cols, rows));
      return index.get(k)!;
    };
    /** 아래에서 본 것(Z의 부호를 뒤집은 좌표)을 제자리로. 부호를 뒤집으면 삼각형의 앞뒤도 뒤집힌다 */
    const turned = (v: Float32Array): Float32Array => v.map((x, k) => (k % 3 === 2 ? 0 - x : x));
    const base = { name: SHAPE_GROUP, group: SHAPE_GROUP, color: [...STOCK_RGB, 1] as Mesh3d['color'], origin: m.origin, ...(ready.frame ? { matrix: faceMatrix(ready.frame) } : {}), doubleSided: false, triangleEdges: false, capGroup: 'shape-stock' };
    return [
      ...m.tiles.map((t) => ({ ...base, id: `shape-${t.tx}-${t.ty}`, positions: t.positions, colors: t.colors, ...(t.normals ? { normals: t.normals } : {}), indices: t.indices ?? shared(t.cols, t.rows, t.flat) })),
      ...(m.under ?? []).map((t) => ({ ...base, id: `shape-under-${t.tx}-${t.ty}`, positions: turned(t.positions), colors: t.colors, ...(t.normals ? { normals: turned(t.normals) } : {}), indices: t.indices?.slice().reverse() ?? shared(t.cols, t.rows, t.flat, true) })),
      ...m.rest.map((a, i) => ({ ...base, id: `shape-rest-${i}`, positions: a.positions, colors: a.colors, ...(a.normals ? { normals: a.normals } : {}), indices: a.indices })),
    ];
  }

  /** 600차: 목표 모양과, 옆의 자리에 칠한 조각 */
  private goalOf({ goal, origin }: ShapeMesh, { frame, input }: ShapeReady): Mesh3d[] {
    const base = { name: GOAL_GROUP, group: GOAL_GROUP, color: [...STOCK_RGB, 1] as Mesh3d['color'], origin, ...(frame ? { matrix: faceMatrix(frame) } : {}), triangleEdges: false };
    return [
      { ...base, id: 'shape-goal', positions: goal!.goal, ...(input.goal!.whole ? { closed: true } : {}) },
      { ...base, id: 'shape-spot', positions: goal!.spots, colors: goal!.colors },
    ];
  }

  /** 칠한 소재만 둔 장면: 길과 문서의 공작물 · 가공 그물, 깎기 탭의 소재는 뺀다(칠한 면을 가린다) */
  paint(s: Scene3d): Scene3d {
    return { ...s, meshes: [...s.meshes.filter((m) => !/^(nc-stock|mpr-|sim-)/.test(m.id)), ...(this.onGoal ? this.goal!.meshes : this.meshes!)], lines: [], points: [] };
  }

  /** 칠하기를 켜고 끈다(칠할 그물이 없으면 그대로). goal = 깎은 소재가 아니라 목표 모양에 */
  setPaint(on: boolean, goal = false): void {
    if ((on === this.painted && (!on || goal === this.onGoal)) || (on && !(goal ? this.goal : this.meshes))) return;
    [this.painted, this.onGoal] = [on, on && goal];
    this.d.hiddenGroups.delete(goal ? GOAL_GROUP : SHAPE_GROUP);
    this.hooks.redraw();
    for (const cb of this.box?.querySelectorAll<HTMLInputElement>('#shape-paint, #shape-paint-goal') ?? []) cb.checked = this.shows(cb.id === 'shape-paint-goal');
  }
  /** 그 그림을 보이는 중인가 */
  private shows(goal: boolean): boolean {
    return this.painted && this.onGoal === goal;
  }

  /** 칠한 소재를 눌렀으면 그 자리의 줄로. 참 = 이 그물이다 */
  pick(p: Pick3d): boolean {
    if (!p.id.startsWith('shape-')) return false;
    // 고른 자리는 줄이 말한다 — 칠한 것을 거둔 뒤에도 아래 띠에 「고른 것」이 남았다(591차)
    this.d.pick = null;
    const { ready, result } = this;
    if (!ready || !result) return true;
    if (this.onGoal) {
      // 칠한 조각이면 그 자리로. 칠하지 않은 면에는 말할 것이 없다
      const k = p.id === 'shape-spot' ? this.goal!.starts.filter((v) => v <= p.index).length - 1 : -1;
      if (k >= 0 && k < result.places.length) this.go(k, false);
      return true;
    }
    const q = [...p.point];
    if (ready.frame) applyAffine(invertAffine(Float64Array.from(ready.frame))!, p.point, q);
    // 599차: 옆의 자리는 그 축에서 본 좌표다. 칠하지 않은 것이라 깊이까지 맞을 때만
    const inside = (g: ShapePlace): boolean => {
      const { dx, dy } = specOf(ready, g);
      const [x, y, z] = across(g.across ?? 2, q);
      return x >= g.min[0] - dx && x <= g.max[0] + dx && y >= g.min[1] - dy && y <= g.max[1] + dy && (g.across === undefined || (z >= Math.min(g.at[2], g.at[3]) - dx && z <= Math.max(g.at[2], g.at[3]) + dx));
    };
    // 겹치면 누른 쪽의 것, 그 가운데 가장 작은 것. 602차: 옆면이나 옆에서 판 데를 눌렀고 깊이까지 맞으면 옆의 것이 먼저다
    const far = p.id.startsWith('shape-under-') ? 0 : 1;
    const area = (g: ShapePlace): number => (g.max[0] - g.min[0]) * (g.max[1] - g.min[1]) + (g.across !== undefined ? (p.id.startsWith('shape-rest-') ? -2e12 : 2e12) : g.side === far ? 1e12 : 0);
    let k = -1;
    result.places.forEach((g, i) => {
      if (inside(g) && (k < 0 || area(g) < area(result.places[k]!))) k = i;
    });
    if (k >= 0) this.go(k, false, false);
    return true;
  }

  /** 자리 k로: 칠하고, 둘레 상자를 그리고, 카메라를 옮긴다. goal = 옆의 자리면 목표 모양에(깎은 소재에서 눌렀으면 보던 그림 그대로) */
  go(k: number, fly = true, goal = true): void {
    const g = this.result!.places[k]!;
    this.setPaint(true, goal && g.across !== undefined && !!this.goal);
    this.at = k;
    const { dx, dy } = specOf(this.ready!, g);
    const [z0, z1] = [Math.min(g.at[2], g.at[3]), Math.max(g.at[2], g.at[3])];
    const at = (x: number, y: number, z: number): number[] => {
      const o: number[] = along(g.across ?? 2, x, y, z);
      if (this.ready!.frame) applyAffine(Float64Array.from(this.ready!.frame), o.slice(), o);
      return o;
    };
    const origin = at(g.at[0], g.at[1], z1);
    const seg: number[] = [];
    const line = (a: number[], b: number[]): void => {
      for (const q of [a, b]) at(q[0]!, q[1]!, q[2]!).forEach((v, i) => seg.push(v - origin[i]!));
    };
    const [xs, ys] = [[g.min[0] - dx / 2, g.max[0] + dx / 2], [g.min[1] - dy / 2, g.max[1] + dy / 2]];
    for (const a of [0, 1])
      for (const b of [0, 1]) {
        line([xs[0]!, ys[a]!, [z0, z1][b]!], [xs[1]!, ys[a]!, [z0, z1][b]!]);
        line([xs[a]!, ys[0]!, [z0, z1][b]!], [xs[a]!, ys[1]!, [z0, z1][b]!]);
        line([xs[a]!, ys[b]!, z0], [xs[a]!, ys[b]!, z1]);
      }
    // 가장 큰 차이의 자리
    line([g.at[0], g.at[1], z0], [g.at[0], g.at[1], z1]);
    // 592차: 위에서 깎은 것은 위에서, 아래에서 깎은 것은 아래에서 본다(뚫을 곳은 어느 쪽에서든 보인다)
    const { frame, setups } = this.ready!;
    const a = g.across ?? 2;
    const up = frame ? [a, a + 4, a + 8].map((i) => frame[i]!) : [0, 1, 2].map((i) => (i === a ? 1 : 0));
    // 옆의 뚫을 곳은 물림이 있는 쪽에서
    const from = g.side === 2 && a !== 2 ? (setups!.some((s) => s.way.axis === a && !s.way.under) ? 0 : 1) : g.side;
    // 600차: 옆의 자리는 홈이나 구멍의 바닥이다 — 소재의 옆면에서 그 깊이까지 들여다보이게
    const { top, bottom } = specOf(this.ready!, g);
    const deep = from ? z1 - bottom : top - z0;
    const lean = a === 2 ? undefined : Math.min(0.5, (0.35 * Math.min(xs[1]! - xs[0]!, ys[1]! - ys[0]!)) / Math.max(deep, 1e-9));
    this.hooks.show(seg, origin, fly, from === 0 || from === 1 ? up.map((v) => (from ? -v : v)) : null, lean);
    this.mark();
  }

  /** 길의 차이를 보러 간다: 칠한 것과 고른 줄을 거둔다 */
  leave(): void {
    this.at = -1;
    this.mark();
    this.setPaint(false);
  }

  /** 고른 줄 표시 */
  mark(): void {
    for (const el of this.box?.querySelectorAll<HTMLElement>('[data-shape]') ?? []) {
      if (Number(el.dataset.shape) === this.at) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    }
  }

  // ── 탭 ──

  render(): HTMLElement {
    this.box = h('div', { id: 'cmp-shape' });
    // 깎기 탭에서 공구 표나 소재를 고쳤으면 새 값으로
    if ((this.state === 'done' || this.state === 'blocked') && this.sig !== this.now()) void this.begin();
    else this.fill();
    return this.box;
  }

  protected button(text: string, run: () => void): HTMLElement {
    const b = h('button', { class: 'btn small', type: 'button' }, text);
    b.addEventListener('click', run);
    return h('div', { class: 'share-actions' }, b);
  }

  /** 묶음 하나만 다시 그린다(차이 목록의 굴린 자리와 초점은 그대로) */
  protected fill(): void {
    const { box } = this;
    if (!box) return;
    const had = box.contains(document.activeElement);
    const says = (t: Mixed | string, alert = false): HTMLElement => h('p', { class: 'hint', id: 'shape-status', role: alert ? 'alert' : 'status' }, typeof t === 'string' ? t : mixSpan(t, undefined, alert));
    const again = (t: string): HTMLElement => this.button(t, () => void this.begin());
    const body: (HTMLElement | null)[] =
      this.state === 'busy'
        ? [says(this.progress()), this.button('그만두기', () => (this.unpaint(), this.drop(), this.end('stopped'))), ...(this.early ? this.guess(this.early) : [])]
        : this.state === 'done'
          ? (this.instead(says) ?? this.report(says))
          : this.state === 'blocked'
            ? [says(this.why)]
            : this.state === 'error'
              ? [says(this.why, true), again('다시 시도')]
              : [says(this.state === 'idle' ? this.why : '깎은 모양 견주기를 그만두었습니다.'), again('깎은 모양 견주기')];
    box.replaceChildren(group('깎은 모양', ...body));
    this.mark();
    if (had) box.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
  }

  /** 판정에 쓰는 모르는 것(소재에 닿는 이동이 똑같으면 날의 치수를 몰라도 남는 모양은 같다) */
  protected doubts(): Mixed[] {
    return this.ready!.doubts.filter((x) => !(x.soft && this.result!.identical)).map((x) => x.text);
  }

  verdict(): string {
    const n = this.result!.places.length;
    const unsure = this.doubts().length;
    if (n) return unsure ? `깎은 모양이 ${fmtInt(n)}곳에서 다릅니다. 아래 까닭으로 실제와 다를 수 있습니다.` : `깎은 모양이 ${fmtInt(n)}곳에서 다릅니다.`;
    return unsure ? '찾은 차이는 없지만, 아래 까닭으로 같다고 하지는 않습니다.' : '깎은 모양이 같습니다.';
  }

  /** 둘째 쪽이 더 깎은 부피와 덜 깎은 부피의 이름, 자리 목록의 이름 */
  protected names(): [string, string, string] {
    return ['견준 파일이 더 깎은 부피', '견준 파일이 덜 깎은 부피', '깎은 모양이 다른 곳'];
  }

  /** 자리의 설명 */
  placeText(k: number): Mixed {
    const g = this.result!.places[k]!;
    const u = unitLabel(this.d.scene.units);
    const deep = fmtNum(g.depth);
    return joinMixed([[g.more ? `견준 파일이 ${deep} ${u} 더 깊음` : `견준 파일이 ${deep} ${u} 덜 깊음`], [`부피 약 ${about(g.volume)} ${u}³`], [fileText(`X ${fmtNum(g.at[0])} Y ${fmtNum(g.at[1])} Z ${fmtNum(g.at[2])} → ${fmtNum(g.at[3])}`)]]);
  }

  /** 공구를 고르는 법에 덧붙일 것 */
  protected fixMore(): HTMLElement | null {
    return null;
  }

  /** 판정과 그 까닭 밑에 적을 것(target-ui.ts) */
  protected above(): HTMLElement | null {
    return null;
  }

  /** 자리의 줄 옆에 붙일 것(target-ui.ts) */
  protected beside(_k: number): HTMLElement | null {
    return null;
  }

  /** 무엇을 어떻게 견줬나 */
  protected method(tol: string, cell: string): (HTMLElement | null)[] {
    return [
      h(
        'p',
        { class: 'hint' },
        this.result!.identical
          ? '소재를 깎는 이동이 두 파일에서 똑같습니다(차례와 방향은 보지 않음).'
          : `두 파일을 같은 소재에서 끝까지 깎아, 깎인 면이 ${tol} 넘게 떨어진 곳만 다르다고 봅니다. 길의 가운데와 벽과 모서리는 칸(${cell})보다 촘촘히 봅니다. 위에서 보이는 면만 견줍니다.`,
      ),
    ];
  }

  /** 606차: 어림: 부피와 가장 큰 깊이 차이, 칠하기. 몇 곳인지와 같은지는 말하지 않는다 */
  private guess({ result: { places, more, less }, cell }: ShapeRough): (HTMLElement | null)[] {
    const u = unitLabel(this.d.scene.units);
    const [deeper, higher] = this.names();
    const says = (text: string): HTMLElement => h('p', { class: 'hint' }, text);
    if (!places.length) return [says(`먼저 성긴 칸(${fmtNum(cell)} ${u})으로 견준 어림에서는 다른 곳이 보이지 않습니다. 작은 차이는 고운 칸의 답에서 말합니다.`)];
    const deep = places.reduce((d, g) => Math.max(d, g.depth), 0);
    return [
      says(`먼저 성긴 칸(${fmtNum(cell)} ${u})으로 견준 어림입니다. 다른 곳의 목록과 정확한 값은 고운 칸의 답이 나오면 보입니다.`),
      more ? this.keyed(true, row(deeper, `어림 ${about(more)} ${u}³`)) : null,
      less ? this.keyed(false, row(higher, `어림 ${about(less)} ${u}³`)) : null,
      row('가장 큰 깊이 차이', `어림 ${about(deep)} ${u}`),
    ].concat(this.paints());
  }
  /** 칠한 색을 앞에 붙인 줄 */
  private keyed(more: boolean, r: HTMLElement): HTMLElement {
    r.firstElementChild!.prepend(h('span', { class: 'cmp-key shape-key', 'aria-hidden': 'true', style: `background: ${css(more ? MORE_RGB : LESS_RGB)}` }));
    return r;
  }
  /** 칠하기를 켜고 끄는 칸 */
  private paints(): HTMLElement[] {
    if (!this.meshes) return [];
    return (this.goal ? [false, true] : [false]).map((goal) => {
      const cb = h('input', { type: 'checkbox', id: goal ? 'shape-paint-goal' : 'shape-paint' });
      cb.checked = this.shows(goal);
      cb.addEventListener('change', () => this.setPaint(cb.checked, goal));
      return h('label', { class: 'group-item opt' }, cb, h('span', { class: 'name' }, goal ? '목표 모양의 옆면에 칠하기' : '깎은 소재에 칠하기'));
    });
  }

  /** 결과 대신 보일 것(답을 믿을 수 없을 때 — target-ui.ts) */
  protected instead(_says: (t: string) => HTMLElement): HTMLElement[] | null {
    return null;
  }

  private report(says: (t: string) => HTMLElement): (HTMLElement | null)[] {
    const { result, ready, d } = this;
    const { places, more, less, identical } = result!;
    const u = unitLabel(d.scene.units);
    const specs = [ready!.input.spec, ...(ready!.input.across ?? [])].flatMap((s) => s ?? []);
    const out: (HTMLElement | null)[] = [says(this.verdict())];
    const doubts = this.doubts();
    if (doubts.length) {
      out.push(h('ul', { class: 'warn-list shape-why' }, ...doubts.map((t) => h('li', {}, mixSpan(t, undefined, true)))));
      if (ready!.fixable && !identical) out.push(h('p', { class: 'hint' }, '「깎기」 탭의 공구 표에서 지름과 날 끝을 고른 뒤 이 탭으로 돌아오면 그 값으로 다시 견줍니다.'), this.fixMore());
    }
    out.push(this.above());
    const key = (label: string, volume: number, side: boolean): HTMLElement | null => {
      const n = places.filter((g) => g.more === side).length;
      if (!n) return null;
      return this.keyed(side, row(label, `약 ${about(volume)} ${u}³ · ${fmtInt(n)}곳`));
    };
    const [deeper, higher, list0] = this.names();
    out.push(key(deeper, more, true), key(higher, less, false));
    if (places.length) {
      const top = places.reduce((a, g) => (g.depth > a.depth ? g : a));
      out.push(row('가장 큰 깊이 차이', `${fmtNum(top.depth)} ${u}`));
      for (const el of this.paints()) out.push(el);
      const li = (k: number): HTMLElement => {
        const b = h('button', { class: 'warn-item', type: 'button', 'data-shape': k }, mixSpan(this.placeText(k), 'msg'));
        b.addEventListener('click', () => this.go(k));
        return h('li', {}, b, this.beside(k));
      };
      const wide = places.flatMap((g, k) => (g.thin || g.tab ? [] : [k]));
      const thin = places.flatMap((g, k) => (g.thin && !g.tab ? [k] : []));
      const tabs = places.flatMap((g, k) => (g.tab ? [k] : []));
      const list = (key: 'shape' | 'thin' | 'tab', label: string, at: number[]): void => {
        for (const el of docLate().moreList(d, key, h('ul', { class: 'warn-list', 'aria-label': label }), at.length, 10, (i) => li(at[i]!))) out.push(el);
      };
      if (wide.length) list('shape', list0, wide);
      if (thin.length) {
        const name = `칸보다 좁은 곳 ${fmtInt(thin.length)}곳`;
        out.push(h('p', { class: 'hint' }, name));
        list('thin', name, thin);
      }
      // 594차: 탭이 스물이어도 진짜 덜 깎은 곳이 그 사이에 묻히지 않게 따로
      if (tabs.length) {
        const name = `탭(브리지)으로 보이는 곳 ${fmtInt(tabs.length)}곳 · 부피 약 ${about(tabs.reduce((s, k) => s + places[k]!.volume, 0))} ${u}³`;
        out.push(h('p', { class: 'hint' }, name));
        list('tab', name, tabs);
      }
    }
    for (const t of ready!.notes) out.push(h('p', { class: 'hint' }, mixSpan(t)));
    if (ready!.faceName) out.push(row('깎은 면', ready!.faceName));
    if (ready!.many) out.push(h('p', { class: 'hint' }, '「깎기」 탭에서 깎을 면을 고른 뒤 이 탭으로 돌아오면 그 면을 견줍니다.'));
    out.push(row('소재', `${sizeOf(ready!)} ${u}`), wrapped(row('소재를 정한 것', ready!.from)));
    const cut = result!.rapid.some((r) => r[0]);
    if (cut) out.push(h('p', { class: 'hint' }, '급속이 소재를 지난 곳도 깎은 것으로 셌습니다.'));
    out.push(...this.method(`${fmtNum(ready!.input.tol, 4)} ${u}`, `${fmtNum(Math.max(...specs.map((s) => Math.max(s.dx, s.dy))))} ${u}`));
    return out;
  }
}

/** 자리 g를 잰 격자 */
const specOf = ({ input }: ShapeReady, g: ShapePlace): GridSpec => (g.across === undefined ? input.spec : input.across![g.across]!);
/** 소재의 크기 글 */
const sizeOf = ({ box }: ShapeReady): string => box.max.map((v, a) => fmtNum(v - box.min[a]!)).join(' × ');
