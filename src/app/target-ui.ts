/**
 * 591차: 프로그램이 깎은 모양을 목표 모양(STL)과 견주는 「견주기」 탭 — 정보 탭의 단추를 누를 때 받는 조각.
 * 준비는 shape-setup.ts goalSetup, 셈은 src/sim/shape.ts · target.ts(워커), 판정 · 자리 · 3D 칠하기는 shape-ui.ts의 것을 물려받는다.
 *
 * - 파일은 워커가 읽는다(기기 밖으로 보내지 않는다). 놓는 값(단위 · 옮길 거리)이나 허용치를 바꾸면 처음부터 다시 셈한다
 * - STL에는 단위가 적혀 있지 않다 — 문서의 단위로 읽고(이 앱이 저장한 것은 머리글의 단위) 두 범위를 나란히 적어 사용자가 가리게 한다
 */
import type { Pick3d, Scene3d } from 'opencad-viewer3d';
import type { StlAsk } from '../sim/shape-protocol';
import type { StlLook } from '../sim/target';
import type { SimBox } from '../sim/setup';
import { Spot, begin } from './compare-frame';
import { unitLabel, type NcDoc } from './doc';
import { h } from './dom';
import { fileText, joinMixed, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { COORD_RANGE, NUM_ANY, TARGET, group, pickTarget, readNum, row, wrapped, type InfoPanel } from './panel-info';
import { goalSetup, goalTurn, type GoalPlace, type GoalReady, type ShapeOptions } from './shape-setup';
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
    private readonly place: (look: StlLook, o: ShapeOptions) => GoalReady,
  ) {
    super(p, d, null, hooks);
  }

  /** 고른 파일이니 저절로 셈한다 */
  override start(): void {
    void this.begin();
  }

  protected override prepare(): void {
    this.reading = true;
    this.sig = this.now();
    this.spawn().postMessage({ stl: this.file, turn: goalTurn(this.d, this.options().face) } satisfies StlAsk);
  }

  protected override looked(look: StlLook): void {
    // 읽는 동안 다른 면을 골랐으면 범위와 격자를 앞 면으로 잰 것이다
    if (this.sig !== this.now()) return void this.begin();
    this.reading = false;
    this.launch(this.place(look, this.options()).ready);
  }

  protected override progress(): string {
    if (this.reading) return 'STL 파일을 읽는 중…';
    return this.done ? `프로그램을 끝까지 깎아 목표 모양과 견주는 중… ${fmtInt(Math.min(99, Math.floor(this.done * 100)))}%` : super.progress();
  }

  override verdict(): string {
    const n = this.result!.places.length;
    const unsure = this.ready!.doubts.length;
    if (n) return unsure ? `목표 모양과 ${fmtInt(n)}곳에서 다릅니다. 아래 까닭으로 실제와 다를 수 있습니다.` : `목표 모양과 ${fmtInt(n)}곳에서 다릅니다.`;
    return unsure ? super.verdict() : '위에서 보이는 면이 목표 모양과 같습니다.';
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
    return joinMixed([[g.more ? `남은 살 ${deep} ${u}` : `파먹은 곳 ${deep} ${u}`], ...(mean < 0.9 * g.depth ? [[`평균 ${about(mean)} ${u}`]] : []), [`부피 약 ${about(g.volume)} ${u}³`], [fileText(`X ${fmtNum(g.at[0])} Y ${fmtNum(g.at[1])} Z ${fmtNum(g.at[2])} → ${fmtNum(g.at[3])}`)]]);
  }

  protected override method(tol: string, cell: string): (HTMLElement | null)[] {
    const { rest, places } = this.result!;
    const u = unitLabel(this.d.scene.units);
    return [
      rest ? h('p', { class: 'hint' }, `목표 모양의 둘레 밖에서 소재 끝까지 이어진 남은 소재 약 ${about(rest)} ${u}³는 부품에 닿지 않아 세지 않았습니다.`) : null,
      places.length ? h('p', { class: 'hint' }, '줄마다 Z는 깎은 높이 → 목표 모양의 높이입니다. 안쪽 모서리에는 공구 반지름만큼 살이 남습니다.') : null,
      h('p', { class: 'hint' }, `깎인 면이 목표 모양에서 ${tol} 넘게 떨어진 곳만 다르다고 봅니다. 벽과 모서리는 칸(${cell})보다 촘촘히 봅니다. 위에서 보이는 면만 견줍니다.`),
    ];
  }
}

const rangeOf = (b: SimBox | null | undefined, u: string): string => (b ? `${b.min.map((v, a) => `${'XYZ'[a]} ${fmtNum(v)} ~ ${fmtNum(b.max[a]!)}`).join(' · ')} ${u}` : '—');

class TargetView {
  private readonly spot: Spot;
  private readonly shape: TargetShape;
  private readonly at: { unit: GoalPlace['unit'] | null; shift: number[]; tol: number };
  private look: StlLook | null = null;
  private ready: GoalReady | null = null;
  private body: HTMLElement | null = null;

  constructor(
    private readonly p: InfoPanel,
    private readonly d: NcDoc,
    private readonly file: File,
  ) {
    this.spot = new Spot(p);
    this.at = { unit: null, shift: [0, 0, 0], tol: TOLS[this.units][1] };
    this.shape = new TargetShape(
      p,
      d,
      {
        gaps: () => false,
        show: (seg, origin, fly) => this.spot.light(seg, origin, fly),
        redraw: () => p.host.viewer && p.host.applyDoc?.(d, p.host.viewer.getCamera()),
      },
      file,
      (look, o) => {
        this.look = look;
        this.ready = goalSetup(d, look, { ...this.at, unit: this.unit }, o);
        this.facts();
        return this.ready;
      },
    );
  }

  /** 문서의 단위 */
  private get units(): 'mm' | 'inch' {
    return this.d.nc!.units;
  }
  /** STL의 단위: 고른 것, 이 앱이 저장한 것이면 적힌 것, 아니면 문서의 단위 */
  private get unit(): 'mm' | 'inch' {
    return this.at.unit ?? this.look?.own ?? this.units;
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

  async start(): Promise<void> {
    this.shape.start();
  }

  drop(): void {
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

  // ── 탭 ──

  /** 놓은 자리의 두 범위와 단추 */
  private facts(): void {
    const { body } = this;
    if (!body?.isConnected) return;
    const u = unitLabel(this.units);
    const [a, b] = [this.ready?.box, this.ready?.stock];
    for (const [id, v] of [
      ['stl-range', rangeOf(a, u)],
      ['stock-range', rangeOf(b, u)],
    ] as const) {
      const el = body.querySelector<HTMLElement>(`#${id} .v`)!;
      el.textContent = v;
    }
    if (b) body.querySelector('#stock-range .k')!.textContent = this.ready!.given ? '소재의 범위' : '절삭 범위로 어림한 소재';
    body.querySelector<HTMLSelectElement>('#stl-unit')!.value = this.unit;
    body.querySelector<HTMLButtonElement>('#stl-fit')!.disabled = !a || !b;
  }

  private again(): void {
    void this.shape.begin();
  }

  private move(shift: number[]): void {
    this.at.shift = shift;
    this.body!.querySelectorAll<HTMLInputElement>('.stl-move').forEach((el, a) => {
      el.value = String(shift[a]!);
      readNum(el, NUM_ANY);
    });
    this.again();
  }

  render(body: HTMLElement): void {
    const { d, p, at } = this;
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
        h('div', { class: 'share-actions' }, button('다른 STL 고르기', () => pickTarget(p, d)), button('견주기 끄기', () => this.stop())),
      ),
      this.shape.render(),
    );
    const u = unitLabel(this.units);
    const unit = h('select', { class: 'select', id: 'stl-unit' }, h('option', { value: 'mm' }, 'mm'), h('option', { value: 'inch' }, 'inch'));
    unit.addEventListener('change', () => {
      at.unit = unit.value as 'mm' | 'inch';
      this.again();
    });
    const tol = h('select', { class: 'select', id: 'stl-tol' }, ...TOLS[this.units].map((v) => h('option', { value: String(v) }, `${fmtNum(v, 4)} ${u}`)));
    tol.value = String(at.tol);
    tol.addEventListener('change', () => {
      at.tol = Number(tol.value);
      this.again();
    });
    const moves = [0, 1, 2].map((a) => {
      const el = h('input', { type: 'number', step: 'any', class: 'num-input stl-move', 'aria-label': `${'XYZ'[a]!} 옮길 거리` });
      el.value = String(at.shift[a]!);
      el.addEventListener('change', () => {
        const n = readNum(el, NUM_ANY, undefined, COORD_RANGE);
        if (n === undefined) return;
        at.shift[a] = n ?? 0;
        el.value = String(at.shift[a]!);
        this.again();
      });
      return el;
    });
    const label = (text: string, el: HTMLElement): HTMLElement => h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, text), el);
    const range = (id: string, text: string): HTMLElement => {
      const r = wrapped(row(text, '—', true));
      r.id = id;
      return r;
    };
    body.append(
      group(
        '목표 모양을 놓는 자리',
        label('STL의 단위', unit),
        label('허용치', tol),
        h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, `X · Y · Z 옮길 거리(${u})`), h('span', { class: 'sim-pair', style: 'grid-template-columns: repeat(3, minmax(0, 1fr))' }, ...moves)),
        range('stl-range', '목표 모양의 범위'),
        range('stock-range', '소재의 범위'),
        h(
          'div',
          { class: 'share-actions' },
          button('STL 좌표 그대로', () => this.move([0, 0, 0])),
          button(
            '소재 윗면 가운데에 맞춤',
            () => {
              const { box, stock } = this.ready!;
              const mid = (b: SimBox, a: number): number => (a < 2 ? (b.min[a]! + b.max[a]!) / 2 : b.max[2]);
              this.move(at.shift.map((v, a) => Math.round((v + mid(stock!, a) - mid(box, a)) * 1e6) / 1e6));
            },
            'stl-fit',
          ),
        ),
        h('p', { class: 'hint' }, 'STL에는 단위와 원점의 뜻이 적혀 있지 않습니다. 처음에는 STL의 좌표를 프로그램의 좌표로 봅니다. 두 범위가 어긋나 있으면 단위를 고르거나 옮기십시오. 윗면이 +Z를 보게 저장한 STL이어야 합니다.'),
        h('p', { class: 'hint' }, 'STL은 곡면을 삼각형으로 나눈 것이라, 저장할 때의 허용차보다 작은 허용치를 고르면 곡면이 다르다고 나옵니다.'),
      ),
    );
    this.facts();
  }
}

/** 고른 파일과 견준다 */
export const startTarget = (p: InfoPanel, d: NcDoc, file: File): void => begin(p, d, () => new TargetView(p, d, file));
