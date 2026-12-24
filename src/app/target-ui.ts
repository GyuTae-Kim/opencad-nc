/**
 * 591차: 프로그램이 깎은 모양을 목표 모양(STL · 3MF · OBJ)과 견주는 「견주기」 탭 — 정보 탭의 단추를 누를 때 받는 조각.
 * 준비는 shape-setup.ts goalSetup, 셈은 src/sim/shape.ts · target.ts(워커), 판정 · 자리 · 3D 칠하기는 shape-ui.ts의 것을 물려받는다.
 *
 * - 파일은 워커가 읽는다(기기 밖으로 보내지 않는다). 놓는 값(단위 · 옮길 거리)이나 허용치를 바꾸면 처음부터 다시 셈한다
 * - STL에는 단위가 적혀 있지 않다 — 문서의 단위로 읽고(이 앱이 저장한 것은 머리글의 단위) 두 범위를 나란히 적어 사용자가 가리게 한다
 * - 594차: 탭으로 붙은 바깥 틀은 부피만 적고, 탭으로 보이는 곳은 따로 늘어놓는다(규칙은 src/sim/frame.ts 머리의 표)
 * - 592차: 위로 올 면과 90° 돌림을 고르고, 아래에서 깎는 프로그램을 더해 두 쪽을 함께 견준다(셈 src/sim/flip.ts). 방향을 바꾸면 그 프로그램의 소재 윗면 가운데에 맞춰 놓는다
 * - 595차: 3MF에는 단위가 적혀 있어 그 값으로 시작한다. 부품이 여럿이면 모두를 파일에 놓인 자리 그대로 견주고, 하나만 고를 수 있다
 *
 * 셈을 기다리는 동안 바뀔 수 있는 것과, 바뀌면 하는 일(답이 왔을 때 그대로인지는 shape-ui.ts의 sig와 now() 한곳에서 본다):
 * | 입력 | 고치는 곳 | 하는 일 |
 * |---|---|---|
 * | 고른 면 · 소재 · 공구 표 | 깎기 탭 | now()가 달라 이 탭으로 오거나 답이 오면 처음부터 |
 * | 단위 · 견줄 부품 · 방향 · 옮김 · 허용치 | 이 탭 | 바로 처음부터(again). 파일도 다시 읽는다 |
 * | 목표 파일 | 정보 탭 · 이 탭 · 끌어 놓기 | 새 TargetView로 바꾸고 앞 워커를 끝낸다(늦은 답은 받지 않는다) |
 * | 아래에서 깎는 프로그램 | 이 탭 | 읽고 나서 · 빼면 바로 처음부터 |
 * | 문서(읽는 설정) | 정보 탭 | start()가 불려 아래 프로그램도 새 설정으로 읽고 처음부터 |
 */
import type { Pick3d, Scene3d } from 'opencad-viewer3d';
import type { StlAsk } from '../sim/shape-protocol';
import type { StlLook, TargetUnit } from '../sim/target';
import type { SimBox } from '../sim/setup';
import { applyAffine } from '../affine';
import { ParseWorkerClient } from './client';
import { Spot, begin } from './compare-frame';
import { unitLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { fileText, joinMixed, mix, type Mixed } from './filetext';
import { mixText } from './i18n';
import { fmtInt, fmtNum } from './format';
import { COORD_RANGE, NUM_ANY, TARGET, group, pickFiles, pickTarget, readNum, row, wrapped, type InfoPanel } from './panel-info';
import { errorParts } from './protocol';
import { settingsOpenOptions } from './settings';
import { UNIT_NAMES, UPS, flipped, goalSetup, goalTurns, type GoalPlace, type GoalReady, type GoalSeat, type Pose, type ShapeDoc, type ShapeOptions } from './shape-setup';
import { ShapeView, about, type ShapeHooks } from './shape-ui';

/** 고를 허용치 — 둘째가 처음 값. CAD가 곡면을 삼각형으로 나누는 허용차(0.01~0.05 mm)보다 작게 고르면 곡면이 온통 다르다고 나온다 */
const TOLS = { mm: [0.02, 0.05, 0.1, 0.2, 0.5], inch: [0.001, 0.002, 0.005, 0.01, 0.02] } as const;

class TargetShape extends ShapeView {
  private reading = true;
  constructor(
    p: InfoPanel,
    d: NcDoc,
    hooks: ShapeHooks,
    private readonly file: File,
    /** 지금 놓는 값과, 그것을 알아보는 글(아래에서 깎는 프로그램은 읽을 때마다 다른 번호) */
    private readonly place: () => GoalPlace,
    private readonly key: () => string,
    private readonly seat: (look: StlLook, o: ShapeOptions) => GoalReady,
    /** 아래에서 깎는 프로그램을 아직 읽는 중인가 */
    private readonly late: () => boolean,
    /** 견줄 부품(-1 = 모두) */
    private readonly part: () => number,
  ) {
    super(p, d, null, hooks);
  }

  /**
   * 고른 파일이니 저절로 셈한다.
   * 일의 양은 곱이 아니라 합이다: (두 프로그램의 이동마다 지나간 칸의 수) + (삼각형마다 덮는 칸의 수, 두 쪽이면 두 번) + (고른 점마다 가까운 이동의 수).
   * 칸의 수는 MAX_GRID_NODES가, 이동은 grid.ts의 칸 셈 한도가 막는다. 이 스레드가 아니라 워커에서 돈다
   */
  override start(): void {
    void this.begin();
  }

  protected override now(): string {
    return `${super.now()} ${this.key()}`;
  }

  /** 아래에서 깎는 프로그램을 다 읽었다: 그동안 그만두었으면 그대로 둔다 */
  resume(): void {
    if (this.busy) void this.begin();
  }

  protected override prepare(): void {
    // 한쪽만 견준 답을 잠깐이라도 보이지 않는다 — 다 읽으면 resume()
    if (this.late()) return;
    this.reading = true;
    this.sig = this.now();
    this.spawn().postMessage({ stl: this.file, ...goalTurns(this.d, this.place(), this.options().face), part: this.part() } satisfies StlAsk);
  }

  protected override looked(look: StlLook): void {
    // 읽는 동안 다른 면을 골랐으면 범위와 격자를 앞 면으로 잰 것이다
    if (this.sig !== this.now()) return void this.begin();
    this.reading = false;
    this.launch(this.seat(look, this.options()).ready);
  }

  protected override progress(): string {
    if (this.reading) return '목표 모양 파일을 읽는 중…';
    return this.done ? `프로그램을 끝까지 깎아 목표 모양과 견주는 중… ${fmtInt(Math.min(99, Math.floor(this.done * 100)))}%` : super.progress();
  }

  override verdict(): string {
    const n = this.result!.places.length;
    const unsure = this.doubts().length;
    // 594차: 탭이 남아 있으면 같다고 하지 않는다 — 떼고 다듬어야 목표 모양이다
    const tabs = this.result!.places.filter((g) => g.tab).length;
    if (tabs && !unsure) return tabs === n ? `목표 모양과 ${fmtInt(n)}곳에서 다릅니다. 모두 탭(브리지)으로 보이는 곳입니다.` : `목표 모양과 ${fmtInt(n)}곳에서 다릅니다. 그 가운데 ${fmtInt(tabs)}곳은 탭(브리지)으로 보입니다.`;
    if (n) return unsure ? `목표 모양과 ${fmtInt(n)}곳에서 다릅니다. 아래 까닭으로 실제와 다를 수 있습니다.` : `목표 모양과 ${fmtInt(n)}곳에서 다릅니다.`;
    return unsure ? super.verdict() : this.ready!.flip ? '위와 아래에서 보이는 면이 목표 모양과 같습니다.' : '위에서 보이는 면이 목표 모양과 같습니다.';
  }

  /** 592차: 견주고 나서야 아는 것까지 */
  protected override doubts(): Mixed[] {
    const { film, hidden } = this.result!;
    const u = unitLabel(this.d.scene.units);
    const near = (at: readonly number[]): Mixed => [fileText(`X ${fmtNum(at[0]!)} Y ${fmtNum(at[1]!)}`)];
    return [
      ...super.doubts(),
      ...(film ? [joinMixed([[`뚫을 곳에 허용치보다 얇은 막이 남습니다(두께 ${fmtNum(film.thick, 4)} ${u}).`], near(film.at)])] : []),
      ...(hidden ? [joinMixed([[hidden.overlap ? '목표 모양에 서로 파고든 덩어리가 있어, 위에서도 아래에서도 보이지 않는 면이 있는지 다 가리지 못했습니다.' : '목표 모양에 위에서도 아래에서도 보이지 않는 면이 있습니다(옆 구멍이나 옆에서 판 홈). 그 면은 견주지 않았습니다.'], near(hidden.at)])] : []),
    ];
  }

  protected override fixMore(): HTMLElement | null {
    // 공구 표는 번호마다 하나라 다른 문서를 열어 고른 값도 쓴다. 이 문서의 표에는 이 문서의 공구만 나온다
    return this.ready!.flip ? h('p', { class: 'hint' }, '아래에서 깎는 프로그램에만 있는 공구는 그 파일을 열어 「깎기」 탭에서 고르십시오.') : null;
  }

  protected override names(): [string, string, string] {
    return ['남은 살', '파먹은 곳', '목표 모양과 다른 곳'];
  }

  override placeText(k: number): Mixed {
    const g = this.result!.places[k]!;
    const u = unitLabel(this.d.scene.units);
    const deep = fmtNum(g.depth);
    // 모서리에 남은 살과 이어진 얕은 바닥은 가장 깊은 값만으로 알 수 없다
    const mean = g.area > 0 ? Math.min(g.depth, g.volume / g.area) : g.depth;
    const { flip } = this.ready!;
    const what = g.tab ? `탭(브리지)으로 보이는 남은 살 ${deep} ${u}` : !flip
      ? g.more ? `남은 살 ${deep} ${u}` : `파먹은 곳 ${deep} ${u}`
      : g.more
        ? g.side === 2 ? `뚫을 곳에 남은 살 ${deep} ${u}` : g.side ? `아래쪽에 남은 살 ${deep} ${u}` : `위쪽에 남은 살 ${deep} ${u}`
        : g.side ? `아래에서 파먹은 곳 ${deep} ${u}` : `위에서 파먹은 곳 ${deep} ${u}`;
    // 아래쪽의 자리는 그 프로그램의 좌표로(그 줄을 찾아 고칠 수 있게)
    let [x, y, z0, z1] = g.at;
    let unit = '';
    if (flip && g.side === 1) {
      const p = [0, 0, 0];
      applyAffine(flip.to, [x, y, z1], p);
      z1 = p[2]!;
      applyAffine(flip.to, [x, y, z0], p);
      [x, y, z0] = p as [number, number, number];
      if (flip.units !== this.d.nc!.units) unit = ` ${unitLabel(flip.units)}`;
    }
    return joinMixed([[what], ...(mean < 0.9 * g.depth ? [[`평균 ${about(mean)} ${u}`]] : []), [`부피 약 ${about(g.volume)} ${u}³`], [fileText(`X ${fmtNum(x)} Y ${fmtNum(y)} Z ${fmtNum(z0)} → ${fmtNum(z1)}${unit}`)]]);
  }

  protected override method(tol: string, cell: string): (HTMLElement | null)[] {
    const { rest, held, places } = this.result!;
    const u = unitLabel(this.d.scene.units);
    const { flip } = this.ready!;
    return [
      rest ? h('p', { class: 'hint' }, `목표 모양의 둘레 밖에서 소재 끝까지 이어진 남은 소재 약 ${about(rest)} ${u}³는 부품에 닿지 않아 세지 않았습니다.`) : null,
      held ? h('p', { class: 'hint' }, `아직 부품에 붙어 있는 바깥 틀 약 ${about(held)} ${u}³는 세지 않았습니다. 부품의 둘레를 따라 난 홈의 건너편에서 소재 끝까지 이어진 소재입니다.`) : null,
      places.some((g) => g.tab) ? h('p', { class: 'hint' }, '탭(브리지)으로 보이는 곳은 모양만 보고 고른 것입니다. 홈을 가로질러 좁게 덜 깎은 곳도 모양이 같으면 여기에 듭니다.') : null,
      places.length ? h('p', { class: 'hint' }, '줄마다 Z는 깎은 높이 → 목표 모양의 높이입니다. 안쪽 모서리에는 공구 반지름만큼 살이 남습니다.') : null,
      flip && places.length ? h('p', { class: 'hint' }, '아래쪽에 남은 살과 아래에서 파먹은 곳의 X · Y · Z는 아래에서 깎는 프로그램의 좌표입니다. 뚫을 곳에 남은 살의 Z는 그 살의 윗면 → 아랫면입니다.') : null,
      h('p', { class: 'hint' }, flip ? `깎인 면이 목표 모양에서 ${tol} 넘게 떨어진 곳만 다르다고 봅니다. 벽과 모서리는 칸(${cell})보다 촘촘히 봅니다. 위와 아래에서 보이는 면만 견줍니다.` : `깎인 면이 목표 모양에서 ${tol} 넘게 떨어진 곳만 다르다고 봅니다. 벽과 모서리는 칸(${cell})보다 촘촘히 봅니다. 위에서 보이는 면만 견줍니다.`),
    ];
  }
}

const rangeOf = (b: SimBox | null | undefined, u: string): string => (b ? `${b.min.map((v, a) => `${'XYZ'[a]} ${fmtNum(v)} ~ ${fmtNum(b.max[a]!)}`).join(' · ')} ${u}` : '—');

/** 아래에서 깎는 프로그램: 고른 파일과 읽은 것(읽는 중이면 null), 놓는 값(fresh = 소재 윗면 가운데에 맞출 것) */
interface Second {
  files: File[];
  /** 읽을 때마다 다른 번호 */
  no: number;
  title: string;
  doc: ShapeDoc | null;
  error: Mixed | null;
  pose: Pose;
  /** 방향을 손대지 않았다: 위에서 깎는 쪽의 방향을 따라간다 */
  follow: boolean;
  shift: number[];
  fresh: boolean;
}

/** 놓은 STL의 윗면 가운데를 소재 윗면 가운데로 옮기는 거리 */
function centered(shift: readonly number[], { box, stock }: GoalSeat): number[] {
  const mid = (b: SimBox, a: number): number => (a < 2 ? (b.min[a]! + b.max[a]!) / 2 : b.max[2]);
  return shift.map((v, a) => Math.round((v + mid(stock!, a) - mid(box, a)) * 1e6) / 1e6);
}

class TargetView {
  private readonly spot: Spot;
  private readonly shape: TargetShape;
  private readonly at: { unit: TargetUnit | null; part: number; pose: Pose; shift: number[]; tol: number; fresh: boolean };
  private second: Second | null = null;
  private reads = 0;
  private client: ParseWorkerClient | null = null;
  private look: StlLook | null = null;
  private ready: GoalReady | null = null;
  private body: HTMLElement | null = null;

  constructor(
    private readonly p: InfoPanel,
    private readonly d: NcDoc,
    private readonly file: File,
  ) {
    this.spot = new Spot(p);
    this.at = { unit: null, part: -1, pose: { up: 0, turn: 0 }, shift: [0, 0, 0], tol: TOLS[this.units][1], fresh: false };
    this.shape = new TargetShape(
      p,
      d,
      {
        gaps: () => false,
        show: (seg, origin, fly, from) => this.spot.light(seg, origin, fly, from),
        redraw: () => p.host.viewer && p.host.applyDoc?.(d, p.host.viewer.getCamera()),
      },
      file,
      () => this.place(),
      () => JSON.stringify([this.at.unit, this.at.part, this.at.pose, this.at.shift, this.at.tol, this.second && [this.second.no, this.second.pose, this.second.shift]]),
      (look, o) => {
        this.look = look;
        let ready = goalSetup(d, look, this.place(), o);
        // 방향을 바꿨거나 새로 더한 프로그램이면 소재 윗면 가운데에
        const { at, second } = this;
        const [first, below] = [at.fresh && ready.stock, second?.fresh && ready.second?.stock];
        if (first) [at.shift, at.fresh] = [centered(at.shift, ready), false];
        if (below) [second!.shift, second!.fresh] = [centered(second!.shift, ready.second!), false];
        if (first || below) ready = goalSetup(d, look, this.place(), o);
        // 읽지 못한 프로그램을 빼고 견준 답을 두 쪽의 답으로 읽지 않게
        if (second?.error) ready.ready = ['아래에서 깎는 프로그램을 읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 빼십시오.'];
        this.ready = ready;
        this.facts();
        return ready;
      },
      () => !!this.second && !this.second.doc && !this.second.error,
      () => this.at.part,
    );
  }

  /** 문서의 단위 */
  private get units(): 'mm' | 'inch' {
    return this.d.nc!.units;
  }
  /** 파일의 단위: 고른 것, 적힌 것(3MF와 이 앱이 저장한 STL), 아니면 문서의 단위 */
  private get unit(): TargetUnit {
    return this.at.unit ?? this.look?.own ?? this.look?.file?.unit ?? this.units;
  }
  private place(): GoalPlace {
    const { at, second } = this;
    return { unit: this.unit, pose: at.pose, shift: at.shift, tol: at.tol, second: second?.doc ? { doc: second.doc, pose: second.pose, shift: second.shift } : null };
  }

  // ── DocCompare(doc.ts) ──

  overlay(s: Scene3d): Scene3d {
    return this.shape.painted ? this.shape.paint(s) : s;
  }

  pick(p: Pick3d): boolean {
    if (!p.id.startsWith('shape-')) return false;
    this.d.panelTab = 'cmp';
    this.p.render();
    return this.shape.pick(p);
  }

  /** 문서를 새 설정으로 다시 읽었으면 아래에서 깎는 프로그램도 */
  async start(): Promise<void> {
    // 단위가 바뀌었으면 앞 단위에서 고른 허용치는 뜻이 다르다
    const tols: readonly number[] = TOLS[this.units];
    if (!tols.includes(this.at.tol)) this.at.tol = tols[1]!;
    if (this.second) return this.open(this.second);
    this.shape.start();
  }

  drop(): void {
    this.client?.dispose();
    this.client = null;
    this.reads++;
    this.shape.drop();
  }

  private stop(): void {
    const { d, p } = this;
    const back = this.spot.back();
    const walked = this.shape.at >= 0;
    this.drop();
    delete d.compare;
    if (d.panelTab === 'cmp') d.panelTab = 'info';
    if (walked) this.spot.light([], [0, 0, 0], false);
    if (p.host.viewer) p.host.applyDoc?.(d, back);
    p.render();
  }

  // ── 아래에서 깎는 프로그램 ──

  private add(): void {
    pickFiles(this.p, (files) => void this.open({ files, no: 0, title: files[0]!.name, doc: null, error: null, pose: this.second?.pose ?? flipped(this.at.pose), follow: this.second?.follow ?? true, shift: [0, 0, 0], fresh: true }));
  }

  private remove(): void {
    this.client?.dispose();
    this.client = null;
    this.reads++;
    this.second = null;
    this.redraw();
    this.again();
  }

  /** 고른 파일을 연 문서와 같은 설정으로 읽고 견준다 */
  private async open(s: Second): Promise<void> {
    const { d, p } = this;
    this.client?.dispose();
    const no = (s.no = ++this.reads);
    const alive = (): boolean => this.reads === no && d.compare === this && p.doc === d;
    [s.doc, s.error] = [null, null];
    this.second = s;
    this.shape.wait();
    this.redraw();
    const client = (this.client = new ParseWorkerClient());
    try {
      const read: { name: string; bytes: ArrayBuffer }[] = [];
      for (const f of s.files) {
        s.title = f.name;
        read.push({ name: f.name, bytes: await f.arrayBuffer() });
      }
      if (!alive()) return;
      const [head, ...more] = read;
      s.title = head!.name;
      const { comp: _c, jobMain: _j, ...opts } = d.ncOptions;
      const res = await client.open(head!.name, head!.bytes, { ...opts, ...settingsOpenOptions(p.host.settings) }, undefined, more);
      if (!alive()) return;
      s.title = res.job?.main ?? s.title;
      s.doc = { nc: res.nc ?? null, mpr: res.mpr ?? null, scene: res.scene };
    } catch (e) {
      if (!alive()) return;
      s.error = mix`${fileText(s.title)}: ${errorParts(e, true, true)}`;
    } finally {
      client.dispose();
      if (this.client === client) this.client = null;
    }
    this.redraw();
    this.shape.resume();
  }

  /** 탭이 보이면 다시 그린다 */
  private redraw(): void {
    if (this.d.panelTab === 'cmp' && this.p.doc === this.d) this.p.render();
  }

  // ── 탭 ──

  /** 놓은 자리의 두 범위와 단추 */
  private facts(): void {
    const { body } = this;
    if (!body?.isConnected) return;
    const put = (id: string, seat: GoalSeat | null | undefined, units: 'mm' | 'inch', shift: readonly number[]): void => {
      if (!body.querySelector(`#${id}-range`)) return;
      const u = unitLabel(units);
      const stock = body.querySelector<HTMLElement>(`#${id}-stock`)!;
      body.querySelector(`#${id}-range .v`)!.textContent = rangeOf(seat?.box, u);
      stock.querySelector('.v')!.textContent = rangeOf(seat?.stock, u);
      if (seat?.stock) stock.querySelector('.k')!.textContent = seat.given ? '소재의 범위' : '절삭 범위로 어림한 소재';
      body.querySelector<HTMLButtonElement>(`#${id}-fit`)!.disabled = !seat?.stock;
      this.write(id, shift);
    };
    put('stl', this.ready, this.units, this.at.shift);
    const { second } = this;
    if (second) put('stl2', this.ready?.second, second.doc?.nc?.units ?? 'mm', second.shift);
    body.querySelector<HTMLSelectElement>('#stl-unit')!.value = this.unit;
    // 부품은 파일을 읽어야 안다
    const part = body.querySelector<HTMLSelectElement>('#stl-part')!;
    const parts = this.look?.file?.parts ?? [];
    if (part.options.length !== parts.length + 1) {
      part.replaceChildren(h('option', { value: '-1' }, `모두(${fmtInt(parts.length)}개)`), ...parts.map((q, k) => h('option', { value: String(k), 'data-i18n-skip': true }, q.name ? mixText([`부품 ${fmtInt(k + 1)}`, ' · ', fileText(q.name)]) : mixText([`부품 ${fmtInt(k + 1)}`]))));
      part.parentElement!.hidden = !parts.length;
    }
    part.value = String(this.at.part);
  }

  private again(): void {
    void this.shape.begin();
  }

  /** 옮길 거리 칸에 값을 적는다(치던 칸은 그대로 — 적어 준 값은 defaultValue에 남는다) */
  private write(id: string, shift: readonly number[], all = false): void {
    this.body!.querySelectorAll<HTMLInputElement>(`#${id}-move input`).forEach((el, a) => {
      if (!all && el.value !== el.defaultValue) return;
      el.value = el.defaultValue = String(shift[a]!);
      if (all) readNum(el, NUM_ANY);
    });
  }

  render(body: HTMLElement): void {
    const { d, p, at, second } = this;
    this.body = body;
    const button = (text: string, run: () => void, id?: string): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button', id: id ?? null }, text);
      b.addEventListener('click', run);
      return b;
    };
    body.append(
      group(
        TARGET,
        row('연 문서', d.name, true),
        row('목표 모양', this.file.name, true),
        h('div', { class: 'share-actions' }, button('다른 목표 모양 고르기', () => pickTarget(p, d)), button('견주기 끄기', () => this.stop())),
      ),
      this.shape.render(),
    );
    const u = unitLabel(this.units);
    const unit = h('select', { class: 'select', id: 'stl-unit' }, ...Object.entries(UNIT_NAMES).map(([value, text]) => h('option', { value }, text)));
    unit.addEventListener('change', () => {
      at.unit = unit.value as TargetUnit;
      this.again();
    });
    const tol = h('select', { class: 'select', id: 'stl-tol' }, ...TOLS[this.units].map((v) => h('option', { value: String(v) }, `${fmtNum(v, 4)} ${u}`)));
    tol.value = String(at.tol);
    tol.addEventListener('change', () => {
      at.tol = Number(tol.value);
      this.again();
    });
    const part = h('select', { class: 'select', id: 'stl-part' });
    part.addEventListener('change', () => {
      at.part = Number(part.value);
      this.again();
    });
    const label = (text: string, el: HTMLElement): HTMLElement => h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, text), el);
    const range = (id: string, text: string): HTMLElement => {
      const r = wrapped(row(text, '—', true));
      r.id = id;
      return r;
    };
    /** 한 프로그램에서 놓는 칸들: 방향 · 옮길 거리 · 두 범위 · 단추 */
    const placing = (id: string, on: { pose: Pose; shift: number[]; fresh: boolean }, units: string, name: (text: string) => string, reset: HTMLElement | null): HTMLElement[] => {
      const turned = (text: string, key: 'up' | 'turn', options: readonly string[]): HTMLElement => {
        const el = h('select', { class: 'select', id: `${id}-${key}`, 'aria-label': name(text) }, ...options.map((t, k) => h('option', { value: String(k) }, t)));
        el.value = String(on.pose[key]);
        el.addEventListener('change', () => {
          on.pose = { ...on.pose, [key]: Number(el.value) };
          on.fresh = true;
          const { second } = this;
          if (second && on === second) second.follow = false;
          else if (second?.follow) {
            [second.pose, second.fresh] = [flipped(at.pose), true];
            for (const k of ['up', 'turn'] as const) {
              const el = body.querySelector<HTMLSelectElement>(`#stl2-${k}`);
              if (el) el.value = String(second.pose[k]);
            }
          }
          this.again();
        });
        return label(text, el);
      };
      const moves = [0, 1, 2].map((a) => {
        const el = h('input', { type: 'number', step: 'any', class: 'num-input stl-move', 'aria-label': name(`${'XYZ'[a]!} 옮길 거리`) });
        el.value = el.defaultValue = String(on.shift[a]!);
        el.addEventListener('change', () => {
          const n = readNum(el, NUM_ANY, undefined, COORD_RANGE);
          if (n === undefined) return;
          on.shift[a] = n ?? 0;
          on.fresh = false;
          el.value = el.defaultValue = String(on.shift[a]!);
          this.again();
        });
        return el;
      });
      return [
        turned('위로 올 면', 'up', UPS),
        turned('위에서 보아 반시계로 돌림', 'turn', ['0°', '90°', '180°', '270°']),
        h('div', { class: 'prop-row edit', id: `${id}-move` }, h('span', { class: 'k' }, `X · Y · Z 옮길 거리(${units})`), h('span', { class: 'sim-pair', style: 'grid-template-columns: repeat(3, minmax(0, 1fr))' }, ...moves)),
        range(`${id}-range`, '목표 모양의 범위'),
        range(`${id}-stock`, '소재의 범위'),
        // 방향이나 단위를 막 바꿨으면 재 둔 범위가 옛것이라, 파일을 다시 재고 나서 맞춘다
        h('div', { class: 'share-actions' }, reset, button('소재 윗면 가운데에 맞춤', () => this.move(id, on, on.shift, true), `${id}-fit`)),
      ];
    };
    const parts = label('견줄 부품', part);
    parts.hidden = true;
    body.append(
      group(
        '목표 모양을 놓는 자리',
        parts,
        label('파일의 단위', unit),
        label('허용치', tol),
        ...placing('stl', at, u, (text) => text, button('파일 좌표 그대로', () => this.move('stl', at, [0, 0, 0]))),
        h('p', { class: 'hint' }, 'STL과 OBJ에는 단위가 적혀 있지 않아 이 문서의 단위로 읽고, 3MF는 적힌 단위로 읽습니다. 원점의 뜻과 깎을 때 어느 쪽이 위인지는 어느 파일에도 없습니다. 처음에는 파일의 좌표를 프로그램의 좌표로 보고 +Z를 위로 봅니다. 두 범위가 어긋나 있으면 단위나 위로 올 면을 고르거나 옮기십시오. 방향을 바꾸면 소재 윗면 가운데에 맞춰 놓습니다.'),
        h('p', { class: 'hint' }, '목표 모양 파일은 곡면을 삼각형으로 나눈 것이라, 저장할 때의 허용차보다 작은 허용치를 고르면 곡면이 다르다고 나옵니다.'),
      ),
    );
    const adds = button(second ? '다른 프로그램 고르기' : '아래에서 깎는 프로그램 더하기…', () => this.add());
    const u2 = second?.doc?.nc?.units;
    body.append(
      group(
        '아래에서 깎는 프로그램',
        second && row('파일', second.title, true),
        second && !second.doc ? h('p', { class: 'hint', id: 'stl2-why' }, second.error ? mixSpan(second.error, undefined, true) : '여는 중') : null,
        ...(second && u2 ? placing('stl2', second, unitLabel(u2), (text) => `아래에서 깎는 프로그램: ${text}`, null) : []),
        h('div', { class: 'share-actions' }, adds, second && button('이 프로그램 빼기', () => this.remove())),
        u2
          ? h('p', { class: 'hint' }, '이 묶음의 방향과 옮길 거리는 아래에서 깎는 프로그램의 좌표에서 목표 모양을 놓는 값입니다. 처음에는 X축을 축으로 뒤집어 그 프로그램의 소재 윗면 가운데에 놓습니다. Y축을 축으로 뒤집어 물렸으면 180° 돌리십시오.')
          : second
            ? null
            : h('p', { class: 'hint' }, '뒤집어 두 번 물려 깎는 부품이면 아래에서 깎는 프로그램을 더하십시오. 두 쪽에서 모두 깎은 뒤에도 남은 살과, 어느 쪽에서든 파먹은 곳을 함께 찾습니다.'),
      ),
    );
    this.facts();
  }

  private move(id: string, on: { shift: number[]; fresh: boolean }, shift: number[], fresh = false): void {
    [on.shift, on.fresh] = [shift, fresh];
    this.write(id, shift, true);
    this.again();
  }
}

/** 고른 파일과 견준다 */
export const startTarget = (p: InfoPanel, d: NcDoc, file: File): void => begin(p, d, () => new TargetView(p, d, file));
