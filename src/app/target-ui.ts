/**
 * 591차: 프로그램이 깎은 모양을 목표 모양(STL · 3MF · OBJ)과 견주는 「견주기」 탭 — 정보 탭의 단추를 누를 때 받는 조각.
 * 준비는 shape-setup.ts goalSetup, 셈은 src/sim/shape.ts · target.ts(워커), 판정 · 자리 · 3D 칠하기는 shape-ui.ts의 것을 물려받는다.
 *
 * - 파일은 워커가 읽는다(기기 밖으로 보내지 않는다). 놓는 값(단위 · 옮길 거리)이나 허용치를 바꾸면 처음부터 다시 셈한다
 * - STL에는 단위가 적혀 있지 않다 — 문서의 단위로 읽고(이 앱이 저장한 것은 머리글의 단위) 두 범위를 나란히 적어 사용자가 가리게 한다
 * - 594차: 탭으로 붙은 바깥 틀은 부피만 적고, 탭으로 보이는 곳은 따로 늘어놓는다(규칙은 src/sim/frame.ts 머리의 표)
 * - 592차: 위로 올 면과 90° 돌림을 고르고, 아래에서 깎는 프로그램을 더해 두 쪽을 함께 견준다(셈 src/sim/flip.ts). 방향을 바꾸면 그 프로그램의 소재 윗면 가운데에 맞춰 놓는다
 * - 596차: 두 물림을 한 파일에 이어 적었으면 고른 자리에서 나눠 뒤쪽을 아래에서 깎는 프로그램으로 쓴다(split.ts). 둘째 파일과 나눈 자리는 하나만 쓴다 — 하나를 고르면 다른 하나는 비운다.
 *   뒤집지 않고 멈춘 자리(공구 바꾸기 · 칩 치우기)를 골랐으면 틀린 답이 나온다: 뒤쪽이 파먹었으면 뒤집지 않고 그대로 깎아 보고, 그러면 파먹지 않으면서 앞쪽이 남긴 살을 걷어 낼 때 답 대신 그 말을 한다.
 *   파먹지 않는 것만으로는 모른다: 뒤집은 물림의 원점이 다른 구석이면 그대로 깎는 길은 허공을 지나고, 뒤쪽이 파먹은 진짜 답을 가린다
 * - 597차: 물림이 셋 이상이거나 같은 쪽을 여러 파일로 나눴으면 「물림을 차례로 늘어놓기」로 목록을 펴고(setups.ts), 자리마다 어느 물림의 몇째 줄인지 적는다. 펴지 않으면 화면과 답이 전과 같다.
 *   줄로 가는 단추는 연 문서를 깎는 물림에만 있다 — 다른 파일이면 파일 이름 · 줄 번호 · 그 줄의 글을 적는다. 뒤집지 않은 자리인지의 판정(596차)은 펴지 않았을 때만 한다(쪽을 스스로 고른다)
 * - 599차: 옆에서 깎는 물림도 목록에 넣는다(셈 src/sim/sides.ts). 옆의 자리는 그 물림의 좌표로 적는다. 600차: 누르면 목표 모양에 칠해 보인다. 602차: 깎은 소재의 그림에도 옆에서 판 홈과 구멍이 있고 같은 자리를 칠한다(src/sim/carved.ts)
 * - 601차: 나누지 않고 견준 답이 파먹었고 물림이 바뀐 것으로 보이는 자리가 있으면(turn-hint.ts), 답을 붙들고 부품이 놓였을 만한 자리들에 대어 보고(602차, seats.ts) 맞는 몇 곳만 깎아 본 뒤 답 위에 그렇게 적고 누르면 거기서 나눈다. 더한 파일도 그 안의 자리에서 나눈다(setups.ts sourceOf)
 * - 595차: 3MF에는 단위가 적혀 있어 그 값으로 시작한다. 부품이 여럿이면 모두를 파일에 놓인 자리 그대로 견주고, 하나만 고를 수 있다
 *
 * - 604차: 견준 뒤에도 워커를 두어(shape-ui.ts), 놓는 자리를 고치면 바뀌지 않은 물림은 다시 깎지 않는다(src/sim/keep.ts). 이 탭을 끄거나 다른 문서 · 다른 목표 모양을 열면 버린다
 *
 * - 606차: 고운 답에 앞서 성긴 칸으로 견준 어림을 보인다(shape-ui.ts early)
 *
 * 셈을 기다리는 동안 바뀔 수 있는 것과, 바뀌면 하는 일(답이 왔을 때 그대로인지는 shape-ui.ts의 sig와 now() 한곳에서 본다):
 * | 입력 | 고치는 곳 | 하는 일 |
 * |---|---|---|
 * | 고른 면 · 소재 · 공구 표 | 깎기 탭 | now()가 달라 이 탭으로 오거나 답이 오면 처음부터 |
 * | 단위 · 견줄 부품 · 방향 · 옮김 · 허용치 | 이 탭 | 바로 처음부터(again). 파일도 다시 읽는다 |
 * | 목표 파일 | 정보 탭 · 이 탭 · 끌어 놓기 | 새 TargetView로 바꾸고 앞 워커를 끝낸다(늦은 답은 받지 않는다) |
 * | 더한 프로그램(더하기 · 바꾸기 · 빼기) | 이 탭 | 읽고 나서 · 빼면 바로 처음부터. 읽는 동안 또 바꾸면 앞 읽기를 버리고 아직 읽지 않은 것을 모두 읽는다 |
 * | 나눌 자리 | 이 탭 | 나누고 바로 처음부터. M30 뒤의 프로그램이면 그 줄부터 다시 읽고 나서 |
 * | 물림의 쪽 · 차례 | 이 탭 | 토막을 다시 나누고(뒤집지 않고 잇는지가 바뀐다) 바로 처음부터 |
 * | 문서(읽는 설정) | 정보 탭 | start()가 불려 더한 프로그램도 새 설정으로 읽고 처음부터. 나눌 자리는 줄 · 지난 차례 · 그 줄의 글로 다시 찾고, 없으면 견주지 않는다 |
 */
import type { Pick3d, Scene3d } from 'opencad-viewer3d';
import type { ShapeInput } from '../sim/shape';
import type { ShapeDone, StlAsk } from '../sim/shape-protocol';
import type { StlLook, TargetUnit } from '../sim/target';
import type { SimBox } from '../sim/setup';
import { along } from '../sim/sides';
import { applyAffine } from '../affine';
import { ParseWorkerClient } from './client';
import { Spot, begin } from './compare-frame';
import { jobLineOf, jobLineToGlobal, lineLabel, toolLabel, unitLabel, type NcDoc } from './doc';
import { docLate } from './core';
import { h, mixSpan } from './dom';
import { fileText, joinMixed, mix, type Mixed } from './filetext';
import { mixText } from './i18n';
import { fmtInt, fmtNum } from './format';
import { COORD_RANGE, NUM_ANY, TARGET, group, pickFiles, pickTarget, readNum, row, wrapped, type InfoPanel } from './panel-info';
import { sourceLine } from '../text';
import { blankComments } from '../sim/setup';
import { errorParts, type NcOpenOptions, type NcPayload } from './protocol';
import { settingsOpenOptions } from './settings';
import { aloneOf, alternate, canSwap, carve, cutInto, cutOn, cutTurns, inAir, inOrder, joinWay, joinedTo, newSetup, placeOf, placed, refit, release, sameWay, seatAll, settleIn, sourceOf, takePlace, tryCuts, trySeats, trySides, turnedFrom, type Alone, type CutAt, type Lead, type LeadSeat, type Setup } from './setups';
import { UNIT_NAMES, UPS, flipped, goalSetup, goalTurns, setupName, toolsFor, type GoalPlace, type GoalReady, type GoalSeat, type Pose, type ShapeDoc, type ShapeOptions, type ShapeReady } from './shape-setup';
import { ShapeView, about, type ShapeHooks } from './shape-ui';
import { hasCuts, lowerOf, splitFind, splitLine, splitMove, splitRows, splitTrial, type SplitRow } from './split';
import { CELLS, pricesOf, seekTurns, type TurnHint } from './turn-hint';

/** 고를 허용치 — 둘째가 처음 값. CAD가 곡면을 삼각형으로 나누는 허용차(0.01~0.05 mm)보다 작게 고르면 곡면이 온통 다르다고 나온다 */
const TOLS = { mm: [0.02, 0.05, 0.1, 0.2, 0.5], inch: [0.001, 0.002, 0.005, 0.01, 0.02] } as const;

/** 604차: 다음 견주기에 쓰려고 워커에 두는 것의 한도(바이트). 넘으면 전처럼 답을 받고 워커를 끝낸다. 10만 줄에 목표 모양 삼각형 8만 개면 40 MB쯤이다 */
const roomOf = ({ phone, memory = 8 }: ShapeOptions): number => (phone || memory <= 4 ? 48 : 256) * 2 ** 20;

/** 606차: 격자의 마디가 이보다 많으면 네 배 굵은 칸으로 견준 어림을 먼저 받는다(이보다 적으면 고운 답도 바로 나온다) */
const AHEAD = 60_000;

class TargetShape extends ShapeView {
  protected override readonly stays = true;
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
    /** 596차: 이 문서를 나눠 견주는 중이면 그 자리(아니면 null) */
    private readonly split: () => { sure: boolean } | null,
    /** 뒤쪽의 첫 구간을 뒤집어 깎는 셈(뒤쪽 전부면 null), 뒤집지 않고 깎는 셈, 앞쪽만 깎는 셈. 할 수 없으면 null. split.ts splitTrial */
    private readonly trials: (o: ShapeOptions) => { part: ShapeInput | null; flat: ShapeInput; top: ShapeInput } | null,
    /** 597차: 더한 파일이 있나, 물림 of(ShapeReady.setups)의 이동을 가리키는 글과 그 줄로 가기(연 문서가 아니면 null) */
    private readonly filed: () => boolean,
    private readonly source: (of: number, move: number) => { text: Mixed[]; go: (() => void) | null },
    /** 601차: 나누지 않은 파일에 나눌 자리가 있으면, 물림이 바뀐 자리를 찾는 셈(아니면 null)과, 물림이 연 문서 하나뿐이면 그 자리들의 이동(그 답에서 바로 찾는다), 찾은 것을 적는 묶음 */
    private readonly seek: (o: ShapeOptions) => ((r: ShapeDone['result']) => ReturnType<typeof seekTurns>) | null,
    private readonly rows: () => number[] | null,
    private readonly hinted: (h: TurnHint) => HTMLElement,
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
    const part = this.part();
    // 읽는 사이에 다른 부품으로 바꾸면 워커가 무엇을 읽었는지 모른다 — 다 읽었다는 답을 받아야 적는다(looked)
    if (this.have !== part) this.have = null;
    this.post({ stl: this.have === null ? this.file : null, ...goalTurns(this.place().first ?? this.d, this.place(), this.options().face), part } satisfies StlAsk);
  }

  protected override looked(look: StlLook): void {
    this.have = this.part();
    if (!this.holds) this.holds = this.file.size <= roomOf(this.options());
    // 읽는 동안 다른 면을 골랐으면 범위와 격자를 앞 면으로 잰 것이다
    if (this.sig !== this.now()) return void this.begin();
    this.reading = false;
    this.launch(this.seat(look, this.options()).ready);
  }

  /** 나눈 대로 견준 답과 더 깎아 볼 것: 뒤쪽의 첫 구간을 뒤집어(뒤쪽 전부면 null), 뒤집지 않고, 앞쪽만. left = 뒤집지 않고 깎았을 때 남은 살 */
  private trial: { held: ShapeDone; part: ShapeInput | null; flat: ShapeInput; top: ShapeInput; left?: number } | null = null;
  /** 뒤집으면 파먹고, 그대로면 파먹지 않으면서 남은 살을 걷어 낸다 */
  private flat = false;

  /** 601차: 물림이 바뀐 자리를 찾는 중이면 견준 답과 그 셈, 찾은 것 */
  private seeking: { held: ShapeDone; steps: ReturnType<typeof seekTurns> } | null = null;
  private hint: TurnHint | null = null;

  // 새로 셈하는 길은 모두 이 자리를 지난다(wait)
  protected override reset(): void {
    [this.trial, this.flat, this.seeking, this.hint] = [null, false, null, null];
    super.reset();
  }

  /** 601차: 물림이 하나로 보이는 답에 파먹은 곳마다 어느 이동인지 적게 한다 */
  protected override launch(ready: ShapeReady | Mixed): void {
    if ('input' in ready) {
      const rows = this.rows();
      if (rows && this.seek(this.options())) ready.input.who = rows;
      ready.input.keep = roomOf(this.options());
      // 606차: 뒤집어 물린 자리가 아닌 듯하면 답을 보이지 않으므로(settle), 확인하기 전에는 어림도 보이지 않는다
      const { goal, spec, across = [] } = ready.input;
      if (!goal!.own && [spec, ...across].some((s) => s && s.nx * s.ny >= AHEAD) && (this.split()?.sure ?? true)) ready.input.ahead = true;
    }
    super.launch(ready);
  }

  private step({ held, steps }: NonNullable<TargetShape['seeking']>, m?: ShapeDone): ShapeDone | null {
    this.seeking = null;
    let ask: ShapeInput;
    try {
      const r = m ? steps.next(m.result) : steps.next();
      if (r.done) return (this.hint = r.value), held;
      ask = r.value;
    } catch {
      // 나눈 토막을 담을 메모리가 모자람: 견준 답은 그대로다
      return held;
    }
    this.seeking = { held, steps };
    this.tell();
    this.post(ask);
    return null;
  }
  protected override get held(): ShapeDone | null {
    return (this.seeking ?? this.trial)?.held ?? null;
  }
  protected override above(): HTMLElement | null {
    return this.hint && this.hinted(this.hint);
  }

  /** 596차: 뒤쪽이 파먹었으면, 뒤집지 않고 그대로 깎아도 파먹는지와 그때 남은 살을 걷어 내는지 */
  protected override settle(m: ShapeDone): ShapeDone | null {
    const under = (r: ShapeDone): number => r.result.places.reduce((n, g) => n + (!g.more && g.side === 1 ? g.volume : 0), 0);
    const ask = (input: ShapeInput): null => (this.post(input), null);
    if (this.seeking) return this.step(this.seeking, m);
    const seek = this.seek(this.options());
    if (seek) return this.step({ held: m, steps: seek(m.result) });
    const t = this.trial;
    if (!t) {
      const more = this.split() && under(m) ? this.trials(this.options()) : null;
      if (!more) return m;
      this.trial = { held: m, ...more };
      return ask(more.part ?? more.flat);
    }
    const { held, left } = t;
    if (t.part) {
      t.part = null;
      if (under(m)) return ask(t.flat);
    } else if (left === undefined) {
      // 앞쪽이 파먹은 것은 어느 쪽으로 보든 있다
      const above = held.result.places.reduce((n, g) => n + (g.more || g.side ? 0 : g.volume), 0);
      t.left = m.result.more;
      if (m.result.less <= above * 1.01 + 1e-6) return ask(t.top);
      // 걷어 낸 살이 파먹은 것에 견줘 없는 것과 같으면(허공을 지났으면) 뒤집은 자리다
    } else this.flat = m.result.more - left > under(held) * 0.01;
    this.trial = null;
    return held;
  }

  protected override instead(says: (t: string) => HTMLElement): HTMLElement[] | null {
    const at = this.split();
    if (!this.flat || !at || at.sure) return null;
    return [
      says('뒤집어 물린 자리가 아닌 것으로 보여 견준 결과를 보이지 않습니다. 나눈 자리 뒤를 뒤집어 깎으면 목표 모양을 파먹고, 뒤집지 않고 그대로 깎으면 파먹지 않고 남은 살을 깎아 냅니다.'),
      h('p', { class: 'hint' }, '공구를 바꾸거나 칩을 치우려고 멈춘 자리였으면 뒤집어 물린 자리를 다시 고르거나 나누지 말고 견주십시오. 뒤집어 물린 자리가 맞으면 아래에서 깎는 프로그램에서 목표 모양을 놓는 자리를 고치십시오.'),
      this.button('그래도 견준 결과 보기', () => {
        at.sure = true;
        this.fill();
      }),
    ];
  }

  protected override progress(): string {
    if (this.reading) return '목표 모양 파일을 읽는 중…';
    if (this.seeking) return '이 파일 안에서 물림이 바뀌었는지 보는 중…';
    return this.done ? `프로그램을 끝까지 깎아 목표 모양과 견주는 중… ${fmtInt(Math.min(99, Math.floor(this.done * 100)))}%` : super.progress();
  }

  override verdict(): string {
    const n = this.result!.places.length;
    const unsure = this.doubts().length;
    // 594차: 탭이 남아 있으면 같다고 하지 않는다 — 떼고 다듬어야 목표 모양이다
    const tabs = this.result!.places.filter((g) => g.tab).length;
    if (tabs && !unsure) return tabs === n ? `목표 모양과 ${fmtInt(n)}곳에서 다릅니다. 모두 탭(브리지)으로 보이는 곳입니다.` : `목표 모양과 ${fmtInt(n)}곳에서 다릅니다. 그 가운데 ${fmtInt(tabs)}곳은 탭(브리지)으로 보입니다.`;
    if (n) return unsure ? `목표 모양과 ${fmtInt(n)}곳에서 다릅니다. 아래 까닭으로 실제와 다를 수 있습니다.` : `목표 모양과 ${fmtInt(n)}곳에서 다릅니다.`;
    if (!unsure && this.ready!.input.across) return this.ready!.flip ? '위와 아래와 옆에서 보이는 면이 목표 모양과 같습니다.' : '위와 옆에서 보이는 면이 목표 모양과 같습니다.';
    return unsure ? super.verdict() : this.ready!.flip ? '위와 아래에서 보이는 면이 목표 모양과 같습니다.' : '위에서 보이는 면이 목표 모양과 같습니다.';
  }

  /** 592차: 견주고 나서야 아는 것까지 */
  protected override doubts(): Mixed[] {
    const { film, hidden } = this.result!;
    const u = unitLabel(this.d.scene.units);
    const near = (at: readonly number[]): Mixed => [fileText(at.map((v, a) => `${'XYZ'[a]!} ${fmtNum(v)}`).join(' '))];
    return [
      ...super.doubts(),
      ...(film ? [joinMixed([[`뚫을 곳에 허용치보다 얇은 막이 남습니다(두께 ${fmtNum(film.thick, 4)} ${u}).`], near(film.at)])] : []),
      ...(hidden ? [joinMixed([[this.ready!.input.across ? '목표 모양에 물림들이 깎는 어느 쪽에서도 보이지 않는 면이 있습니다(물림을 더하지 않은 옆의 구멍이나 안에서 넓어지는 곳). 그 면은 견주지 않았습니다.' : hidden.overlap ? '목표 모양에 서로 파고든 덩어리가 있어, 위에서도 아래에서도 보이지 않는 면이 있는지 다 가리지 못했습니다.' : '목표 모양에 위에서도 아래에서도 보이지 않는 면이 있습니다(옆 구멍이나 옆에서 판 홈). 그 면은 견주지 않았습니다.'], near(hidden.at)])] : []),
    ];
  }

  protected override fixMore(): HTMLElement | null {
    // 공구 표는 번호마다 하나라 다른 문서를 열어 고른 값도 쓴다. 이 문서의 표에는 이 문서의 공구만 나온다
    if (this.ready!.setups) return this.filed() ? h('p', { class: 'hint' }, '더한 프로그램에만 있는 공구는 그 파일을 열어 「깎기」 탭에서 고르십시오.') : null;
    return this.ready!.flip && !this.split() ? h('p', { class: 'hint' }, '아래에서 깎는 프로그램에만 있는 공구는 그 파일을 열어 「깎기」 탭에서 고르십시오.') : null;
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
    const { flip, setups, input } = this.ready!;
    const side = g.across !== undefined;
    const what = g.tab ? `탭(브리지)으로 보이는 남은 살 ${deep} ${u}` : side && g.side !== 2
      ? g.more ? `옆에 남은 살 ${deep} ${u}` : `옆에서 파먹은 곳 ${deep} ${u}`
      : !flip && !input.across
      ? g.more ? `남은 살 ${deep} ${u}` : `파먹은 곳 ${deep} ${u}`
      : g.more
        ? g.side === 2 ? `뚫을 곳에 남은 살 ${deep} ${u}` : g.side ? `아래쪽에 남은 살 ${deep} ${u}` : `위쪽에 남은 살 ${deep} ${u}`
        : g.side ? `아래에서 파먹은 곳 ${deep} ${u}` : `위에서 파먹은 곳 ${deep} ${u}`;
    // 아래쪽의 자리는 그 프로그램의 좌표로(그 줄을 찾아 고칠 수 있게). 597차: 어느 물림인지 적은 줄은 그 물림의 좌표로
    let unit = '';
    const by = setups && g.by && setups[g.by[0]]!;
    const own = side && g.side !== 2 ? setups!.find((s) => s.way.axis === g.across && s.way.under === (g.side === 1))! : null;
    const seen = g.side === 2 ? null : (by ?? own ?? (g.side === 1 ? flip : null));
    const ends = [g.at[2], g.at[3]].map((w) => along(g.across ?? 2, g.at[0], g.at[1], w) as number[]) as [number[], number[]];
    if (seen) {
      for (const p of ends) applyAffine(seen.to, p.slice(), p);
      if (seen.units !== this.d.nc!.units) unit = ` ${unitLabel(seen.units)}`;
    }
    // 깊이를 잰 쪽(적힌 물림의 공구 방향이 아닐 수 있다)만 두 값이다
    const wide = ends[0].map((v, a) => Math.abs(v - ends[1][a]!));
    const deepest = wide[2]! >= Math.max(wide[0]!, wide[1]!) ? 2 : wide[0]! > wide[1]! ? 0 : 1;
    const xyz = ends[0].map((v, a) => `${'XYZ'[a]!} ${fmtNum(v)}${a === deepest ? ` → ${fmtNum(ends[1][a]!)}` : ''}`).join(' ');
    const who: Mixed[] = !setups ? [] : by ? [[by.name], ...this.source(by.of, g.by![1]).text] : [...(own ? [[own.name]] : []), ['가까이 지난 이동 없음']];
    return joinMixed([[what], ...(mean < 0.9 * g.depth ? [[`평균 ${about(mean)} ${u}`]] : []), [`부피 약 ${about(g.volume)} ${u}³`], [fileText(xyz + unit)], ...who]);
  }

  protected override beside(k: number): HTMLElement | null {
    const { by } = this.result!.places[k]!;
    const at = by && this.ready!.setups?.[by[0]];
    const go = at && this.source(at.of, by[1]).go;
    return go ? this.button('이 줄을 코드에서 보기', go) : null;
  }

  protected override method(tol: string, cell: string): (HTMLElement | null)[] {
    const { rest, held, places } = this.result!;
    const u = unitLabel(this.d.scene.units);
    const { flip, setups, input } = this.ready!;
    return [
      rest ? h('p', { class: 'hint' }, `목표 모양의 둘레 밖에서 소재 끝까지 이어진 남은 소재 약 ${about(rest)} ${u}³는 부품에 닿지 않아 세지 않았습니다.`) : null,
      held ? h('p', { class: 'hint' }, `아직 부품에 붙어 있는 바깥 틀 약 ${about(held)} ${u}³는 세지 않았습니다. 부품의 둘레를 따라 난 홈의 건너편에서 소재 끝까지 이어진 소재입니다.`) : null,
      places.some((g) => g.tab) ? h('p', { class: 'hint' }, '탭(브리지)으로 보이는 곳은 모양만 보고 고른 것입니다. 홈을 가로질러 좁게 덜 깎은 곳도 모양이 같으면 여기에 듭니다.') : null,
      places.length ? h('p', { class: 'hint' }, '줄마다 Z는 깎은 높이 → 목표 모양의 높이입니다. 안쪽 모서리에는 공구 반지름만큼 살이 남습니다.') : null,
      setups && places.length ? h('p', { class: 'hint' }, input.across ? '줄마다 X · Y · Z는 그 줄에 적은 물림의 좌표입니다. 뚫을 곳에 남은 살은 연 문서의 좌표이고, 화살표(→)는 그 살의 한쪽 끝 → 다른 쪽 끝입니다.' : '줄마다 X · Y · Z는 그 줄에 적은 물림의 좌표입니다. 뚫을 곳에 남은 살은 연 문서의 좌표이고 그 Z는 살의 윗면 → 아랫면입니다.') : null,
      places.some((g) => g.across !== undefined) ? h('p', { class: 'hint' }, '옆에서 본 차이의 줄을 누르면 목표 모양을 그 옆에서 보고 그 자리를 칠합니다. 목표 모양이 없는 자리에 남은 살은 덩어리로 보입니다. 「깎은 소재에 칠하기」를 켜면 옆에서 판 홈과 구멍까지 깎고 남은 소재에서 같은 자리를 봅니다.') : null,
      setups && places.length ? h('p', { class: 'hint' }, '파먹은 곳에는 그곳을 깎은 물림과 줄을, 남은 살에는 그 면을 마지막으로 깎았거나 바로 옆을 지난 물림과 줄을 적었습니다.') : null,
      !setups && flip && places.length ? h('p', { class: 'hint' }, '아래쪽에 남은 살과 아래에서 파먹은 곳의 X · Y · Z는 아래에서 깎는 프로그램의 좌표입니다. 뚫을 곳에 남은 살의 Z는 그 살의 윗면 → 아랫면입니다.') : null,
      h('p', { class: 'hint' }, input.across ? `깎인 면이 목표 모양에서 ${tol} 넘게 떨어진 곳만 다르다고 봅니다. 벽과 모서리는 칸(${cell})보다 촘촘히 봅니다. 물림마다 깎는 쪽에서 보이는 면만 견줍니다.` : flip ? `깎인 면이 목표 모양에서 ${tol} 넘게 떨어진 곳만 다르다고 봅니다. 벽과 모서리는 칸(${cell})보다 촘촘히 봅니다. 위와 아래에서 보이는 면만 견줍니다.` : `깎인 면이 목표 모양에서 ${tol} 넘게 떨어진 곳만 다르다고 봅니다. 벽과 모서리는 칸(${cell})보다 촘촘히 봅니다. 위에서 보이는 면만 견줍니다.`),
    ];
  }
}

const rangeOf = (b: SimBox | null | undefined, u: string): string => (b ? `${b.min.map((v, a) => `${'XYZ'[a]} ${fmtNum(v)} ~ ${fmtNum(b.max[a]!)}`).join(' · ')} ${u}` : '—');

/** 마디마다 따로 옮겨 잇는다: 한 글로 옮기면 「줄 {0}」의 자리가 뒤의 프로그램 글까지 잡아 「第 9 · STOP 行」이 된다 */
const apart = (list: readonly Mixed[], cls: string): HTMLElement => h('span', { class: cls, 'data-i18n-skip': true }, ...list.flatMap((m, i) => [i ? ' · ' : '', mixSpan(m)]));

/** 어느 물림의 칸인가를 앞에 붙인 이름(사전에는 통째로 있다) */
const named = (of: string, text: string): string => `${of}: ${text}`;
/** 하나부터 세는 번호 칸 */
const countInput = (id: string, value: string): HTMLInputElement => h('input', { type: 'number', min: '1', step: '1', class: 'num-input', id, value });

/** 건너뛸 수 있는 멈춤(M1)인가 */
const skippable = (nc: NcPayload) => (r: SplitRow): boolean => /\bM0*1\b/i.test(blankComments(sourceLine(nc.source, r.line)));

const TAKEN = '이미 나눈 자리입니다. 다른 자리를 고르십시오.';
const NUM_LINE = '120처럼 줄 번호를 넣으십시오.';

class TargetView {
  private readonly spot: Spot;
  private readonly shape: TargetShape;
  /** auto = 옮길 거리를 소재 윗면 가운데에 맞춘 것이고 손대지 않았다 */
  private readonly at: { unit: TargetUnit | null; part: number; pose: Pose; shift: number[]; tol: number; fresh: boolean; auto: boolean };
  /** 물림의 목록(깎는 차례, null = 연 문서) */
  private turns: (Setup | null)[] = [null];
  /** 597차: 목록을 폈다(아니면 아래에서 깎는 프로그램 하나까지) */
  private many = false;
  /** 이 문서를 나눴으면 첫 토막 */
  private first: ShapeDoc | null = null;
  private reads = 0;
  private client: ParseWorkerClient | null = null;
  private look: StlLook | null = null;
  private ready: GoalReady | null = null;
  private body: HTMLElement | null = null;
  /** 프로그램마다 나눌 자리들 */
  private readonly spots = new WeakMap<NcPayload, SplitRow[]>();

  constructor(
    private readonly p: InfoPanel,
    private readonly d: NcDoc,
    private readonly file: File,
  ) {
    this.spot = new Spot(p);
    this.at = { unit: null, part: -1, pose: { up: 0, turn: 0 }, shift: [0, 0, 0], tol: TOLS[this.units][1], fresh: false, auto: false };
    this.shape = new TargetShape(
      p,
      d,
      {
        gaps: () => false,
        show: (seg, origin, fly, from, lean) => this.spot.light(seg, origin, fly, from, lean),
        redraw: () => p.host.viewer && p.host.applyDoc?.(d, p.host.viewer.getCamera()),
      },
      file,
      () => this.place(),
      () => JSON.stringify([this.at.unit, this.at.part, this.at.pose, this.at.shift, this.at.tol, this.turns.map((s) => s && [s.no, s.across ? 2 : s.under, placeOf(this.turns, s, this.lead)])]),
      (look, o) => {
        this.look = look;
        const { second } = this;
        const on = this.on;
        const ready = seatAll(d, this.first, this.turns, on, look, o);
        [this.at.shift, this.at.fresh] = [on.shift, on.fresh];
        // 읽지 못한 프로그램을 빼고 견준 답을 두 쪽의 답으로 읽지 않게
        const bad = this.many ? this.more.find((s) => s.error) : null;
        if (bad) ready.ready = joinMixed([[this.nameOf(bad)], [bad.split ? '고른 자리에서 나눌 수 없어 견주지 않았습니다. 다른 자리를 고르거나 이 물림을 빼십시오.' : '읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 이 물림을 빼십시오.']]);
        else if (second?.error) ready.ready = [second.split ? '고른 자리에서 나눌 수 없어 견주지 않았습니다. 다른 자리를 고르거나 나누지 말고 견주십시오.' : '아래에서 깎는 프로그램을 읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 빼십시오.'];
        this.ready = ready;
        this.facts();
        return ready;
      },
      () => this.more.some((s) => !s.doc && !s.error),
      () => this.at.part,
      () => this.second?.split ?? null,
      (o) => {
        const { look, second } = this;
        const at = second?.split && splitFind(d.nc!, second.split);
        // M30 뒤의 프로그램은 컨트롤러가 이어 돌리지 않는다. 기울인 면은 구간마다 고르는 면이 다를 수 있다
        if (!at || !this.first || d.nc!.faces) return null;
        const top = this.first.nc!;
        const [below, flat] = splitTrial(d.nc!, at);
        const place = this.place();
        let stock: SimBox | null = null;
        const ask = (nc: NcPayload, under: NcPayload | null): ShapeInput | null => {
          const g = goalSetup({ nc, mpr: null, scene: d.scene }, look!, { ...place, more: under ? [{ ...place.more![0]!, doc: { ...second.doc!, nc: under } }] : [], seq: undefined }, stock ? { ...o, stock: () => stock } : o);
          if (!('input' in g.ready)) return null;
          if (!under) stock = g.stock;
          return g.ready.input;
        };
        const part = below && ask(top, below);
        const whole = ask(flat, null);
        // 두 셈의 남은 살을 견주므로 소재가 같아야 한다
        const above = whole && ask(top, null);
        return above && (part || !below) ? { part, flat: whole, top: above } : null;
      },
      () => this.more.some((s) => !s.split),
      (of, move) => {
        const s = of ? this.read[of - 1]! : null;
        const doc = (s ? s.doc : (this.first ?? d))!.nc!;
        const line = doc.moves.line[move]!;
        const text = sourceLine(doc.source, line).trim();
        const own = !sourceOf(s);
        const file = this.fileOf(s);
        const at = lineLabel(file, line);
        const from = !s ? 0 : (s.split?.move ?? -1);
        return {
          text: [...(own || (file.job?.files.length ?? 0) > 1 ? [] : [[fileText(file.name)]]), at, [fileText(text.length > 60 ? `${text.slice(0, 59)}…` : text)]],
          go: !own ? null : () => {
            d.panelTab = 'code';
            p.render();
            p.host.selectLine(line, from < 0 ? [] : [from + move], true);
          },
        };
      },
      (o) => {
        const { look } = this;
        const files = this.uncut();
        if (!look || !files.length) return null;
        if (!this.more.length) return (r) => this.seekIn({ d, on: this.on, look }, this.ready!, o, r);
        // 이 앱이 저장한 STL은 한쪽에서 깎은 모양이라 함께 견주지 않는다
        return look.own ? null : () => this.seekAll(files, o);
      },
      () => (this.more.length ? null : this.rowsOf(null).flatMap((r) => (r.move < 0 ? [] : [r.move]))),
      (x) => this.hintBox(x),
    );
  }

  /** 604차: 나누지 않았고 나눌 만한 자리가 있는 파일들(null = 연 문서) */
  private uncut(): (Setup | null)[] {
    return [null, ...this.more.filter((s) => !s.split && s.doc)].filter((f) => this.rowsOf(f).length > 0 && !this.more.some((x) => x.split && sourceOf(x) === f));
  }
  /** 601차: 파일 하나를 나누지 않고 견준 답(r)에서 물림이 바뀐 자리를 찾는다. g = 그 견주기의 준비 */
  private seekIn({ d, on, look }: Alone, g: GoalReady, o: ShapeOptions, r: ShapeDone['result'], added = false): ReturnType<typeof seekTurns> {
    const nc = d.nc!;
    return seekTurns(nc, r, {
      optional: skippable(nc),
      // 기울인 면의 이동은 화면의 좌표라 고른 면의 소재와 견줄 수 없다
      air: nc.faces ? () => false : inAir(nc, g),
      given: g.given,
      added,
      seats: (rows) => trySeats(nc, rows, g, on),
      sides: (rows) => trySides(nc, rows, g, on),
      plan: (rows, how, to) => tryCuts(d, rows, how, on, look, { ...o, cells: CELLS }, to),
    });
  }
  /** 604차: 찾은 것(프로그램마다, 놓은 자리와 공구마다). 다른 물림을 고쳐도 다시 찾지 않는다 */
  private readonly sought = new WeakMap<NcPayload, Map<string, TurnHint | null>>();
  /** 604차: 더한 물림이 있으면 나누지 않은 파일마다 그 하나만 견줘 보고 찾는다. 처음 찾은 것 하나를 말한다 — 거기서 나누면 다음 파일의 것을 말한다 */
  private *seekAll(files: readonly (Setup | null)[], o: ShapeOptions): ReturnType<typeof seekTurns> {
    for (const from of files) {
      const alone = aloneOf(this.d, this.turns, from, this.on, this.look!);
      const nc = alone.d.nc!;
      const rows = this.rowsOf(from);
      // 공구마다 M1만 적힌 파일이면 그 하나를 따로 견줘 볼 것도 없다
      if (pricesOf(nc, rows, skippable(nc)).every((p) => p === Infinity) && !rows.some((x) => x.move < 0)) continue;
      const own: ShapeOptions = { ...o, cells: CELLS, ...(from ? { face: null, stock: () => null, tools: toolsFor(this.d.nc!, nc, o.tools) } : {}) };
      const g = goalSetup(alone.d, alone.look, alone.on, own);
      if (!('input' in g.ready)) continue;
      const known = this.sought.get(nc) ?? new Map<string, TurnHint | null>();
      this.sought.set(nc, known);
      const key = JSON.stringify([alone.on, this.at.part, own.tools, g.stock, g.given]);
      let hint = known.get(key);
      if (hint === undefined) {
        const r = yield { ...g.ready.input, who: rows.flatMap((x) => (x.move < 0 ? [] : [x.move])) };
        hint = yield* this.seekIn(alone, g, own, r, !!from);
        known.set(key, hint);
      }
      if (hint) return { ...hint, from };
    }
    return null;
  }

  /** 더한 물림들(깎는 차례) */
  private get more(): Setup[] {
    return this.turns.filter((s): s is Setup => !!s);
  }
  /** 그 가운데 읽은 것(GoalPlace.more의 차례) */
  private get read(): Setup[] {
    return this.more.filter((s) => s.doc);
  }
  /** 목록을 펴지 않았을 때 아래에서 깎는 프로그램 */
  private get second(): Setup | null {
    return this.many ? null : (this.more[0] ?? null);
  }
  private get lead(): Lead {
    return { nc: this.d.nc!, pose: this.at.pose, shift: this.at.shift };
  }
  /** 연 문서에 놓는 값 */
  private get on(): LeadSeat {
    return { ...this.at, unit: this.unit };
  }
  /** 물림이나 연 문서(null)의 파일: 나누기 전의 프로그램과 작업 */
  private fileOf(s: Setup | null): Pick<NcDoc, 'nc' | 'job' | 'name'> {
    const from = sourceOf(s);
    return from ? { nc: (from.whole ?? from.doc)?.nc ?? null, job: from.job, name: from.title } : this.d;
  }
  /** 그 파일에서 나눌 만한 자리들 */
  private rowsOf(from: Setup | null): SplitRow[] {
    const { nc } = this.fileOf(from);
    if (!nc) return [];
    if (!this.spots.has(nc)) this.spots.set(nc, splitRows(nc));
    return this.spots.get(nc)!;
  }
  private nameOf(s: Setup | null): string {
    return setupName(this.turns.indexOf(s), !!s?.under, !!s?.across);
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
    const { at } = this;
    return { first: this.first, unit: this.unit, pose: at.pose, shift: at.shift, tol: at.tol, ...placed(this.turns, this.lead) };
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
    const { more } = this;
    for (const s of more) [s.doc, s.error, s.whole] = [null, null, null];
    if (more.length) return this.load();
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

  // ── 더한 물림 ──

  private add(): void {
    pickFiles(this.p, (files) => this.open(this.fresh({ files, title: files[0]!.name })));
  }

  /** 새로 고른 아래쪽. 방향은 앞에 고른 것을 이어 쓴다 */
  private fresh(of: Partial<Setup>): Setup {
    return newSetup({ pose: this.second?.pose ?? flipped(this.at.pose), follow: this.second?.follow ?? true, ...of });
  }

  /** 596차: 이 문서나 더한 파일(from)을 고른 자리에서 나눈다. typed = 치던 줄(그 줄에 이동이 없으면 r은 다음 줄이다) */
  private divide(r: SplitRow, typed = r.line, from: Setup | null = null): void {
    const s = this.fresh({ split: cutOn(this.fileOf(from).nc!, r, typed), ...(from ? { of: from } : {}) });
    if (this.many) this.split(s);
    else this.open(s);
  }

  /** 목록을 폈을 때: 자리를 하나 더 나눈다 */
  private split(s: Setup): void {
    this.insert(s);
    this.renew();
  }
  private insert(s: Setup): void {
    // 더한 파일의 토막은 그 파일의 마지막 토막 뒤에
    const from = sourceOf(s);
    const last = from ? this.turns.reduce((n, x, k) => (sourceOf(x) === from ? k : n), 0) : this.turns.length - 1;
    this.turns = [...this.turns.slice(0, last + 1), s, ...this.turns.slice(last + 1)];
    settleIn(this.turns, s, this.at.pose);
  }

  /** 601차: 물림이 바뀐 것으로 보이는 자리들에서 나눈다 */
  private divideAll({ at, how, to, cut, from = null }: TurnHint): void {
    if (!this.more.length) {
      if (at.length > 1 || to) this.many = true;
      this.turns = cutTurns(this.d.nc!, at, how, this.lead, to);
      return this.renew();
    }
    // 604차: 더한 물림들 사이에 끼운다
    this.many = true;
    if (cut) {
      const { turns, shift } = cutInto(this.turns, from, cut, this.lead);
      this.turns = turns;
      if (shift) [this.at.shift, this.at.fresh, this.at.auto] = [shift, false, false];
    } else for (const r of at) this.insert(this.fresh({ split: cutOn(this.fileOf(from).nc!, r), ...(from ? { of: from } : {}) }));
    this.renew();
  }

  /** 그 자리에서 이미 나눈 물림 */
  private cutAt(r: SplitRow, from: Setup | null = null): Setup | undefined {
    return this.more.find((s) => s.split && sourceOf(s) === from && s.split.move === r.move && (r.move >= 0 || s.split.line === r.line));
  }

  /** 목록을 폈을 때: 나눈 자리를 옮긴다(쪽과 놓는 자리는 그대로) */
  private recut(s: Setup, r: SplitRow): void {
    s.split = { ...s.split!, nth: r.nth, move: r.move };
    this.renew();
  }

  /** 물림을 뺀다. 나눈 파일이면 그 토막들도 함께 */
  private remove(s = this.more[0]!): void {
    for (const x of this.more.filter((x) => x === s || x.of === s)) {
      release(this.turns, x, this.lead);
      this.turns = this.turns.filter((y) => y !== x);
    }
    if (this.more.length) return this.renew();
    this.client?.dispose();
    this.client = null;
    this.reads++;
    this.first = null;
    this.at.fresh ||= this.at.auto;
    this.redraw();
    this.again();
  }

  /** 아래에서 깎는 프로그램을 이것으로 */
  private open(s: Setup): void {
    this.turns = [null, s];
    this.renew();
  }

  /** 597차: 목록에 파일을 더하거나(was가 있으면 그 물림의 파일을 바꾼다) */
  private put(under: boolean, was?: Setup, across = false): void {
    pickFiles(this.p, (files) => {
      // 고르는 사이에 뺐으면 그만둔다
      if (was && !this.turns.includes(was)) return;
      const s = was ?? this.fresh({ under, across });
      [s.files, s.title, s.job, s.doc, s.error, s.whole] = [files, files[0]!.name, null, null, null, null];
      for (const x of this.more) if (x.of === s) x.doc = null;
      if (!was) {
        this.turns = [...this.turns, s];
        settleIn(this.turns, s, this.at.pose);
      }
      this.renew();
    });
  }

  private renew(): void {
    // 물림이 바뀌면 어림한 소재도 바뀐다
    this.at.fresh ||= this.at.auto;
    if (this.many) {
      this.turns = inOrder(this.turns);
      alternate(this.turns, this.lead);
      refit(this.turns);
    }
    void this.load();
  }

  /** 아직 읽지 않은 물림을 연 문서와 같은 설정으로 읽고, 이 문서의 토막을 나눠 견준다 */
  private async load(): Promise<void> {
    const { d, p } = this;
    this.client?.dispose();
    const no = ++this.reads;
    const alive = (): boolean => this.reads === no && d.compare === this && p.doc === d;
    for (const s of this.more) if (s.split) [s.doc, s.error, s.no] = [s.split.move < 0 ? s.doc : null, null, no];
    this.first = this.carve(null);
    for (const s of this.more) if (s.whole) this.carve(s);
    const cut = this.more.filter((s) => s.split && !s.of && s.split.move >= 0 && s.doc);
    if (this.first && !hasCuts(this.first.nc!)) this.fail(cut[0]!, '나눈 자리 앞에 깎는 이동이 없습니다. 더 뒤의 자리를 고르십시오.');
    else if (!this.many && cut[0] && !hasCuts(cut[0].doc!.nc!)) this.fail(cut[0], '나눈 자리 뒤에 깎는 이동이 없습니다. 더 앞의 자리를 고르십시오.');
    this.shape.wait();
    this.redraw();
    const client = (this.client = new ParseWorkerClient());
    const { comp: _c, jobMain: _j, ...opts } = { ...d.ncOptions, ...settingsOpenOptions(p.host.settings) };
    try {
      for (const s of this.more) {
        if (s.doc || s.error) continue;
        s.no = no;
        try {
          if (s.split) await this.next(s, client, opts, alive);
          else await this.parse(s, client, opts, alive);
        } catch (e) {
          if (alive()) s.error = s.split ? errorParts(e, true, true) : mix`${fileText(s.title)}: ${errorParts(e, true, true)}`;
        }
        if (!alive()) return;
        if (!s.split) this.carve(s);
      }
    } finally {
      client.dispose();
      if (this.client === client) this.client = null;
    }
    this.redraw();
    this.shape.resume();
  }

  /** 이 문서(null)나 더한 파일의 토막들을 채우고 그 첫 토막을 준다(나누지 않았으면 null) */
  private carve(from: Setup | null): ShapeDoc | null {
    const cuts = this.more.filter((s) => s.split && sourceOf(s) === from);
    const { nc } = this.fileOf(from);
    let first: ShapeDoc | null = null;
    if (!cuts.length) {
      if (from?.whole) from.doc = from.whole;
      return null;
    }
    // 읽지 못한 파일의 토막은 그 파일과 같은 까닭으로
    if (!nc) for (const s of cuts) s.error = from!.error ?? ['다시 읽은 프로그램에서 나눈 자리를 찾지 못했습니다. 나눌 자리를 다시 고르십시오.'];
    else
      try {
        [this.turns, first] = carve(from ? from.whole! : this.d, this.turns, (line) => sourceLine(nc.source, line), from);
      } catch (e) {
        // 토막을 담을 메모리가 모자람
        for (const s of cuts) [s.doc, s.error] = [null, errorParts(e, true, true)];
      }
    if (from?.whole) from.doc = first ?? from.whole;
    return first;
  }

  private fail(s: Setup, why: string): void {
    [s.doc, s.error] = [null, [why]];
    if (!this.many) this.first = null;
  }

  /** M30 뒤의 프로그램: 그 줄부터 다시 읽는다 */
  private async next(s: Setup, client: ParseWorkerClient, opts: NcOpenOptions, alive: () => boolean): Promise<void> {
    const { nc: whole, name } = this.fileOf(s);
    const nc = whole!;
    const res = await client.open(name, nc.source.bytes.slice().buffer as ArrayBuffer, { ...opts, from: s.split!.line });
    if (!alive()) return;
    const below = lowerOf(res.nc!, nc);
    if (!this.many && !hasCuts(nc)) s.error = ['나눈 자리 앞에 깎는 이동이 없습니다. 더 뒤의 자리를 고르십시오.'];
    else if (!this.many && !hasCuts(below)) s.error = ['나눈 자리 뒤에 깎는 이동이 없습니다. 더 앞의 자리를 고르십시오.'];
    else s.doc = { nc: below, mpr: null, scene: res.scene };
  }

  /** 고른 파일(여럿이면 함께) */
  private async parse(s: Setup, client: ParseWorkerClient, opts: NcOpenOptions, alive: () => boolean): Promise<void> {
    const read: { name: string; bytes: ArrayBuffer }[] = [];
    for (const f of s.files) {
      s.title = f.name;
      read.push({ name: f.name, bytes: await f.arrayBuffer() });
    }
    if (!alive()) return;
    const [head, ...more] = read;
    s.title = head!.name;
    const res = await client.open(head!.name, head!.bytes, opts, undefined, more);
    if (!alive()) return;
    s.title = res.job?.main ?? s.title;
    s.job = res.job ?? null;
    s.doc = s.whole = { nc: res.nc ?? null, mpr: res.mpr ?? null, scene: res.scene };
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
    this.read.forEach((s, k) => {
      const [id, on] = [this.idOf(s), placeOf(this.turns, s, this.lead)];
      put(id, this.ready?.more?.[k], s.doc!.nc?.units ?? 'mm', on.shift);
      for (const key of ['up', 'turn'] as const) {
        const el = body.querySelector<HTMLSelectElement>(`#${id}-${key}`);
        if (el) el.value = String(on.pose[key]);
      }
    });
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

  /** 물림의 칸들의 id */
  private idOf(s: Setup): string {
    return `stl${this.more.indexOf(s) + 2}`;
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
    // of = 어느 물림의 단추인가: 같은 이름이 여럿이면 다시 그릴 때 초점이 첫 물림으로 튄다(panel.ts keys)
    const button = (text: string, run: () => void, id?: string | null, of?: string): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button', id: id ?? null, 'aria-label': of ? named(of, text) : null }, text);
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
    const placing = (id: string, on: { pose: Pose; shift: number[]; fresh: boolean }, units: string, name: (text: string) => string, reset: HTMLElement | null, of?: string): HTMLElement[] => {
      const turned = (text: string, key: 'up' | 'turn', options: readonly string[]): HTMLElement => {
        const el = h('select', { class: 'select', id: `${id}-${key}`, 'aria-label': name(text) }, ...options.map((t, k) => h('option', { value: String(k) }, t)));
        el.value = String(on.pose[key]);
        el.addEventListener('change', () => {
          on.pose = { ...on.pose, [key]: Number(el.value) };
          on.fresh = true;
          for (const s of this.more) {
            if (on === s) [s.follow, s.how] = [false, undefined];
            else if (on === at && s.like === undefined && s.follow) [s.pose, s.fresh] = [turnedFrom(at.pose, s), true];
          }
          this.seat(on, false);
          // 옆 물림은 위로 올 면이 같은 것끼리만 같은 자리에 놓는다 — 단추가 생기거나 없어진다
          if (this.more.some((s) => s.across)) this.redraw();
          else this.facts();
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
          this.seat(on, true);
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
        h('div', { class: 'share-actions' }, reset, button('소재 윗면 가운데에 맞춤', () => this.move(id, on, on.shift, true), `${id}-fit`, of)),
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
    if (this.many) {
      // 601차: 더한 파일은 나눌 만한 자리가 있을 때만
      body.append(...this.list(button, label, placing), this.splitting(label), ...this.more.filter((s) => !s.split && (this.rowsOf(s).length || this.more.some((x) => x.of === s))).map((s) => this.splitting(label, s)));
      return this.facts();
    }
    const files = !!second && !second.split;
    const adds = button(files ? '다른 프로그램 고르기' : '아래에서 깎는 프로그램 더하기…', () => this.add());
    const u2 = second?.doc?.nc?.units;
    body.append(
      group(
        '아래에서 깎는 프로그램',
        files ? row('파일', second.title, true) : null,
        second?.split ? this.chosen(second) : null,
        this.first && second?.doc ? row('나눈 이동', `앞 ${fmtInt(this.first.nc!.moves.count)}개 · 뒤 ${fmtInt(second.doc.nc!.moves.count)}개`) : null,
        second && !second.doc ? h('p', { class: 'hint', id: 'stl2-why' }, second.error ? mixSpan(second.error, undefined, true) : '여는 중') : null,
        ...(second && u2 ? placing('stl2', second, unitLabel(u2), (text) => `아래에서 깎는 프로그램: ${text}`, null) : []),
        h('div', { class: 'share-actions' }, adds, second && button(files ? '이 프로그램 빼기' : '나누지 않기', () => this.remove())),
        u2
          ? h('p', { class: 'hint' }, '이 묶음의 방향과 옮길 거리는 아래에서 깎는 프로그램의 좌표에서 목표 모양을 놓는 값입니다. 처음에는 X축을 축으로 뒤집어 그 프로그램의 소재 윗면 가운데에 놓습니다. Y축을 축으로 뒤집어 물렸으면 180° 돌리십시오.')
          : second
            ? null
            : h('p', { class: 'hint' }, '뒤집어 두 번 물려 깎는 부품이면 아래에서 깎는 프로그램을 더하십시오. 두 쪽에서 모두 깎은 뒤에도 남은 살과, 어느 쪽에서든 파먹은 곳을 함께 찾습니다.'),
      ),
    );
    body.append(
      this.splitting(label),
      group(
        '물림이 여럿인 부품',
        h('p', { class: 'hint' }, '위와 아래에서 셋 넘게 물려 깎거나, 옆면도 따로 물려 깎거나, 같은 쪽을 황삭과 정삭처럼 여러 파일로 나눠 저장했으면, 물림을 깎는 차례로 늘어놓고 함께 견주십시오.'),
        h('div', { class: 'share-actions' }, button('물림을 차례로 늘어놓기', () => this.spread(true), 'stl-many')),
      ),
    );
    this.facts();
  }

  /** 597차: 목록을 펴거나 접는다. 물림은 그대로지만, 접혔을 때는 뒤집지 않은 자리인지도 본다 */
  private spread(on: boolean): void {
    this.many = on;
    this.renew();
  }

  /** 597차: 깎는 차례로 늘어놓은 물림들 */
  private list(
    button: (text: string, run: () => void, id?: string | null, of?: string) => HTMLElement,
    label: (text: string, el: HTMLElement) => HTMLElement,
    placing: (id: string, on: Setup, units: string, name: (text: string) => string, reset: HTMLElement | null, of?: string) => HTMLElement[],
  ): HTMLElement[] {
    const { turns } = this;
    const off = (b: HTMLElement, disabled: boolean): HTMLElement => (((b as HTMLButtonElement).disabled = disabled), b);
    const swap = (k: number): void => {
      [turns[k], turns[k + 1]] = [turns[k + 1]!, turns[k]!];
      this.renew();
    };
    const blocks = turns.map((s, k) => {
      const nth = `${fmtInt(k + 1)}번째 물림`;
      const side = h('select', { class: 'select', 'aria-label': named(nth, '깎는 쪽') }, h('option', { value: '0' }, '위'), h('option', { value: '1' }, '아래'), h('option', { value: '2' }, '옆'));
      side.value = s?.across ? '2' : s?.under ? '1' : '0';
      side.disabled = !s;
      side.addEventListener('change', () => {
        release(turns, s!, this.lead);
        [s!.under, s!.across, s!.back, s!.side] = [side.value === '1', side.value === '2', false, true];
        settleIn(turns, s!, this.at.pose);
        this.renew();
      });
      const units = s?.doc?.nc?.units;
      const like = s && (s.like === undefined ? undefined : (joinedTo(turns, s) ?? s.like));
      const root = s && sameWay(turns, s);
      return group(
        nth,
        row(sourceOf(s) ? '파일' : '연 문서', this.fileOf(s).name, true),
        ...(s?.split ? [this.chosen(s), ...this.passes(s, `split-nth-${k}`, label, (r) => this.recut(s, r), nth)] : []),
        label('깎는 쪽', side),
        s && !s.doc ? h('p', { class: 'hint' }, s.error ? mixSpan(s.error, undefined, true) : '여는 중') : null,
        ...(!s || !units
          ? []
          : like !== undefined
            ? [
                wrapped(row('목표 모양을 놓는 자리', joinedTo(turns, s) !== undefined ? `${fmtInt(turns.indexOf(like) + 1)}번째 물림에서 뒤집지 않고 이어 깎음` : `${fmtInt(turns.indexOf(like) + 1)}번째 물림과 같음`)),
                h('div', { class: 'share-actions' }, button('따로 놓기', () => (takePlace(turns, s, this.lead), this.renew()), null, nth)),
              ]
            : placing(this.idOf(s), s, unitLabel(units), (text) => named(nth, text), root === undefined ? null : button('같은 쪽 물림과 같게 놓기', () => (joinWay(turns, s, this.lead), this.renew()), null, nth), nth)),
        h(
          'div',
          { class: 'share-actions' },
          off(button('앞으로', () => swap(k - 1), null, nth), !canSwap(turns, k - 1)),
          off(button('뒤로', () => swap(k), null, nth), !canSwap(turns, k)),
          s && !s.split ? button('다른 프로그램 고르기', () => this.put(s.under, s), null, nth) : null,
          s ? button(s.split ? '여기서 나누지 않기' : '이 프로그램 빼기', () => this.remove(s), null, nth) : null,
        ),
        this.more.some((x) => x.of && x.of === s) ? h('p', { class: 'hint' }, '이 프로그램을 빼면 이 파일에서 나눈 물림도 함께 빠집니다.') : null,
      );
    });
    return [
      group(
        '물림의 차례',
        h('p', { class: 'hint' }, '깎는 차례로 늘어놓은 것입니다. 연 문서가 깎는 쪽이 위입니다.'),
        h('p', { class: 'hint' }, '같은 쪽에서 깎는 물림은 원점이 같다고 보고 목표 모양을 같은 자리에 놓습니다. 원점이 다르면 그 물림만 따로 놓으십시오.'),
        turns.some((s) => s?.across) ? h('p', { class: 'hint' }, '옆에서 깎는 물림은 처음에 X축을 축으로 90° 세워 앞면(−Y 쪽)이 위로 오게 물렸다고 봅니다. 다른 옆면을 깎았으면 그 물림의 「위로 올 면」과 돌림을 고르십시오. 비스듬히 세워 깎는 물림은 함께 견줄 수 없습니다.') : null,
        h('div', { class: 'share-actions' }, button('위에서 깎는 프로그램 더하기…', () => this.put(false)), button('아래에서 깎는 프로그램 더하기…', () => this.put(true)), button('옆에서 깎는 프로그램 더하기…', () => this.put(false, undefined, true)), turns.length < 3 && !turns[0] && turns[1]?.under !== false ? button('늘어놓지 않기', () => this.spread(false)) : null),
      ),
      ...blocks,
    ];
  }

  /** 고른 자리의 글 */
  private chosen(s: Setup): HTMLElement {
    const { line, text } = s.split!;
    const r = wrapped(row('나눈 자리', ''));
    r.lastElementChild!.replaceWith(apart([lineLabel(this.fileOf(s), line), [fileText(text.trim().slice(0, 80))]], 'v'));
    return r;
  }

  /** 멈춘 까닭을 적은 글: 그 줄에 주석이 없으면 바로 앞이나 뒤의, 주석뿐인 줄 */
  private noteBy({ source, kind }: NcPayload, line: number): string {
    const says = (l: number): string => {
      const t = l >= 0 && l < source.lineCount ? sourceLine(source, l).trim() : '';
      // Heidenhain의 구조 주석(* - …), Siemens의 MSG("…")
      const note = kind === 'heidenhain' ? t.split(' ').slice(0, 2).some((w) => w.startsWith('*')) : t.toUpperCase().includes('MSG(');
      return t && (note || !blankComments(t).trim()) ? t : '';
    };
    const own = sourceLine(source, line).trim();
    return blankComments(own).trim() === own ? says(line - 1) || says(line + 1) : '';
  }

  /** 나눌 자리 하나: 줄과 그 글, 이웃한 주석, 몇 번째 지날 때인지, 앞뒤의 공구와 좌표계 */
  private spotText(r: SplitRow, from: Setup | null = null): Mixed[] {
    const d = this.fileOf(from);
    const nc = d.nc!;
    const { moves: m } = nc;
    const cut = (s: string): Mixed => [fileText(s.length > 80 ? `${s.slice(0, 79)}…` : s)];
    // 기계 좌표(255)로 움직인 줄의 좌표계는 없다
    const state = (i: number): Mixed => {
      const [t, w] = [m.tool[i]!, m.wcs[i]!];
      const on: Mixed[] = [...(t < 0 ? [] : [[toolLabel(nc, t)]]), ...(nc.kind === 'heidenhain' || w === 255 ? [] : [[docLate().wcsLabel(w, nc.dialect)]])];
      return joinMixed(on, ' ');
    };
    const [was, next] = r.move < 0 ? [[], []] : [state(r.last), state(r.first)];
    const note = this.noteBy(nc, r.line);
    return [
      lineLabel(d, r.line),
      cut(sourceLine(nc.source, r.line).trim()),
      ...(note ? [cut(note)] : []),
      ...(r.move < 0 ? [['앞 프로그램이 끝난 다음의 프로그램']] : next.length ? [was.length ? mix`앞 ${was} → 뒤 ${next}` : mix`앞 공구 없음 → 뒤 ${next}`] : []),
      ...(r.of > 1 ? [[`모두 ${fmtInt(r.of)}번 가운데 ${fmtInt(r.nth + 1)}번째`]] : []),
      ...(r.call >= 0 ? [mix`부른 곳: ${lineLabel(d, r.call)}`] : []),
    ];
  }

  /** 601차: 물림이 바뀐 것으로 보이는 자리와, 거기서 나누는 단추 */
  private hintBox(x: TurnHint): HTMLElement {
    const b = h('button', { class: 'btn small', type: 'button', id: 'shape-turns-go' }, x.at.length > 1 ? '이 자리들에서 나눠 견주기' : '여기서 나눠 견주기');
    b.addEventListener('click', () => this.divideAll(x));
    return h(
      'div',
      { id: 'shape-turns' },
      this.more.length ? row('파일', this.fileOf(x.from ?? null).name, true) : null,
      h(
        'p',
        { class: 'hint' },
        x.to
          ? '이 파일 안에서 공작물을 옆으로 세워 다시 물린 것으로 보입니다. 아래 자리에서 나눠 저마다 적은 쪽에서 깎은 것으로 보면 날이 목표 모양에 맞게 지나갑니다.'
          : x.why === 'seen'
          ? '이 파일 안에서 공작물을 뒤집어 다시 물린 것으로 보입니다. 아래 자리에서 나눠 저마다 앞부분의 반대쪽에서 깎은 것으로 보면 파먹은 곳이 없어지거나 크게 줄어듭니다.'
          : x.why === 'fits'
            ? '이 파일 안에서 공작물을 뒤집어 다시 물린 것으로 보입니다. 아래 자리에서 나눠 저마다 앞부분의 반대쪽에서 깎은 것으로 보면 날이 목표 모양의 면을 따라 지나갑니다.'
            : x.why === 'halves'
            ? '이 파일 안에서 공작물을 뒤집어 다시 물린 것으로 보입니다. 아래 자리 뒤의 이동을 위에서 깎은 것으로 보면 이미 깎은 데를 다시 지날 뿐인데, 반대쪽에서 깎은 것으로 보면 앞부분과 만나 남은 살을 모두 걷어 냅니다.'
            : x.why === 'idle'
            ? '아래 자리 뒤의 이동은 이 부품에서 깎아 내는 것이 없습니다. 거기서 공작물을 뒤집어 물렸으면 나눠 함께 견주십시오.'
            : '이 프로그램이 끝난 뒤에 다른 프로그램이 더 적혀 있고, 견준 결과에는 들지 않았습니다. 공작물을 뒤집어 물려 이어 깎는 프로그램이면 거기서 나눠 함께 견주십시오.',
      ),
      h('ul', { class: 'warn-list', 'aria-label': '물림이 바뀐 것으로 보이는 자리' }, ...x.at.map((r, k) => h('li', {}, apart([...this.spotText(r, x.from), ...(x.to ? [[x.to[k]?.side ? `옆으로 세움(목표 모양의 ${UPS[x.to[k]!.side!.up]!} 쪽이 위)` : x.to[k] ? '뒤집음' : '처음과 같은 쪽이 위']] : [])], 'msg')))),
      h('div', { class: 'share-actions' }, b),
      x.to ? h('p', { class: 'hint' }, '목표 모양도 그렇게 세워 놓습니다. 실제로 물린 것과 다르면 나눈 뒤에 고치십시오.') : x.why === 'next' ? null : h('p', { class: 'hint' }, x.how.turn % 2 ? `뒤집은 물림에서는 X축을 축으로 뒤집고 위에서 보아 반시계 방향으로 ${fmtInt(x.how.turn * 90)}° 돌린 것으로 보고 목표 모양을 놓습니다. 실제로 물린 것과 다르면 나눈 뒤에 고치십시오.` : x.how.turn ? '뒤집은 물림에서는 Y축을 축으로 뒤집은 것으로 보고(180° 돌림) 목표 모양을 놓습니다. 실제로 물린 것과 다르면 나눈 뒤에 고치십시오.' : '뒤집은 물림에서는 X축을 축으로 뒤집은 것으로 보고 목표 모양을 놓습니다. 실제로 물린 것과 다르면 나눈 뒤에 고치십시오.'),
      x.how.drop ? h('p', { class: 'hint' }, `뒤집은 물림의 원점은 적혀 있지 않은 소재의 윗면이고, 부품의 윗면은 그보다 ${fmtNum(x.how.drop)} ${unitLabel(this.fileOf(x.from ?? null).nc!.units)} 낮다고 봅니다.`) : null,
    );
  }

  /** 596차: 한 파일에 이어 적은 두 물림(597차부터 여럿)을 나눌 자리 고르기. from = 더한 파일(601차), 없으면 연 문서 */
  private splitting(label: (text: string, el: HTMLElement) => HTMLElement, from: Setup | null = null): HTMLElement {
    const d = this.fileOf(from);
    const nc = d.nc!;
    const { selLine, selMoves } = from ? { selLine: -1, selMoves: [] } : this.d;
    const id = from ? `split${this.more.indexOf(from) + 2}` : 'split';
    const at = this.second?.split;
    const rows = this.rowsOf(from);
    const same = (r: SplitRow): boolean => !!at && r.kind === at.kind && r.line === at.line && r.nth === at.nth;
    const item = (k: number): HTMLElement => {
      const b = h('button', { class: 'warn-item', type: 'button', 'data-split': k }, apart(this.spotText(rows[k]!, from), 'msg'));
      const on = this.many ? this.cutAt(rows[k]!, from) : undefined;
      if (on || same(rows[k]!)) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => (on ? this.remove(on) : this.divide(rows[k]!, undefined, from)));
      return h('li', {}, b);
    };
    // 여러 파일 작업이면 고른 줄이 있는 파일의 줄 번호(코드 탭의 「:120」과 같게)
    const byLine = !!at && at.kind < 0;
    const was = byLine ? at.typed : selLine;
    const job = jobLineOf(d.job, Math.max(0, was));
    const shown = was < 0 ? '' : String(job?.local ?? was + 1);
    const line = countInput(`${id}-line`, shown);
    const go = h('button', { class: 'btn small', type: 'button', id: `${id}-go` }, '이 줄부터 뒤쪽으로 나누기');
    const run = (): void => {
      const n = readNum(line, NUM_LINE, (v) => Number.isInteger(v) && v > 0);
      if (n === null) line.focus({ preventScroll: true });
      if (!n) return;
      const want = jobLineToGlobal(d.job, job?.index ?? 0, n);
      // 3D에서나 ← →로 고른 이동이 있으면 그 줄의 바로 그 차례
      const move = want === selLine && selMoves.length === 1 ? selMoves[0]! : -1;
      const r = want >= nc.source.lineCount ? null : move >= 0 ? splitMove(nc, move) : splitLine(nc, want);
      if (r && this.many && this.cutAt(r, from)) readNum(line, TAKEN, () => false);
      else if (r) this.divide(r, want, from);
      else readNum(line, '그 줄부터 끝까지 이동이 없습니다. 더 앞의 줄을 넣으십시오.', () => false);
    };
    go.addEventListener('click', run);
    line.addEventListener('change', run);
    return group(
      from ? '더한 파일에 든 물림 나누기' : this.many ? '이 파일에 든 물림 나누기' : '이 파일에 든 두 물림 나누기',
      from ? row('파일', d.name, true) : null,
      this.many ? h('p', { class: 'hint' }, '자리를 누르면 거기서 물림을 하나 더 나누고, 나눈 자리를 다시 누르면 나누지 않습니다. 처음에는 앞 물림의 반대쪽에서 깎는다고 봅니다. 뒤집지 않고 멈춘 자리면 깎는 쪽을 앞 물림과 같게 고르십시오.') : h('p', { class: 'hint' }, '위를 깎고 뒤집어 물린 뒤 아래를 깎는 프로그램이 이 파일 하나에 이어 적혀 있으면, 아래를 깎기 시작하는 자리를 고르십시오. 어디서 뒤집어 물렸는지는 파일에 없습니다.'),
      rows.length ? h('p', { class: 'hint' }, `멈춤, 작업 좌표계가 바뀌는 자리, 다음 프로그램이 시작하는 자리 ${fmtInt(rows.length)}곳입니다.`) : h('p', { class: 'hint' }, '멈춤이나 작업 좌표계가 바뀌는 자리가 없습니다. 줄 번호로 나누십시오.'),
      ...(rows.length ? docLate().moreList(this.d, id, h('ul', { class: 'warn-list', id: `${id}-spots`, 'aria-label': from ? mixText([fileText(d.name), ' · ', '나눌 자리']) : '나눌 자리' }), rows.length, 6, item) : []),
      label('줄 번호로 나누기', line),
      ...(at ? this.passes(this.second!, 'split-nth', label, (r) => this.divide(r, at.typed)) : []),
      h('div', { class: 'share-actions' }, go),
    );
  }

  /** 줄 번호로 나눈 자리: 여러 번 지나는 줄이면 몇 번째인지 고르고, 넣은 줄에 이동이 없었으면 말한다 */
  private passes(s: Setup, id: string, label: (text: string, el: HTMLElement) => HTMLElement, run: (r: SplitRow) => void, of?: string): (HTMLElement | null)[] {
    const at: CutAt = s.split!;
    if (at.kind >= 0) return [];
    const d = this.fileOf(s);
    const text = `몇 번째 지날 때(모두 ${fmtInt(at.of)}번)`;
    const nth = countInput(id, String(at.nth + 1));
    if (of) nth.setAttribute('aria-label', named(of, text));
    nth.addEventListener('change', () => {
      const n = readNum(nth, `1~${fmtInt(at.of)} 사이의 수를 넣으십시오.`, (v) => Number.isInteger(v) && v > 0 && v <= at.of);
      const r = n && splitLine(d.nc!, at.line, n - 1);
      if (r && of && this.cutAt(r, sourceOf(s))) readNum(nth, TAKEN, () => false);
      else if (r) run(r);
    });
    return [
      at.of > 1 ? label(text, nth) : null,
      at.typed !== at.line ? h('p', { class: 'hint' }, mixSpan(mix`${lineLabel(d, at.typed)}에는 이동이 없어 이동이 있는 ${lineLabel(d, at.line)}부터 나눴습니다.`, undefined, true)) : null,
    ];
  }

  private move(id: string, on: { shift: number[]; fresh: boolean; how?: unknown }, shift: number[], fresh = false): void {
    [on.shift, on.fresh] = [shift, fresh];
    delete on.how;
    this.seat(on, false);
    this.write(id, shift, true);
    this.again();
  }

  /** 옮길 거리를 사용자가 정했는지 적는다 */
  private seat(on: object, own: boolean): void {
    if (on === this.at) this.at.auto = this.at.fresh;
    for (const s of this.more) if (on === s) s.seat = own;
  }
}

/** 고른 파일과 견준다 */
export const startTarget = (p: InfoPanel, d: NcDoc, file: File): void => begin(p, d, () => new TargetView(p, d, file));
