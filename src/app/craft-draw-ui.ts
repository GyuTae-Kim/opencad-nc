/**
 * 648차: 가공 짓기 상자의 도면 칸 — DXF를 골라 단위와 레이어와 원점을 정하고, 이은 윤곽을 번호로 보인다. 읽기는 src/dxf.ts, 잇기는 src/outline.ts, 길은 src/craft-draw.ts.
 *
 * - 도면의 단위가 적혀 있지 않거나 새 프로그램의 단위와 다르면 묻는다. 고르기 전에는 짓지 않는다.
 * - 고른 윤곽은 번호가 아니라 윤곽의 이름(크기와 자리)으로 기억한다: 레이어를 끄거나 다른 도면을 열어 번호가 바뀌어도 엉뚱한 윤곽을 깎지 않는다.
 * - 649차: 닫히지 않은 선은 윤곽 다음의 번호를 받는다. 선의 처음(왼쪽과 오른쪽의 기준)을 그림에 ○로 보인다.
 * - 656차: 앞면의 가공에는 실선만, 둘째 물림의 가공에는 숨은선만 권한다(src/back-lines.ts). 고르는 것은 사람이다.
 * - 도면은 이 창이 열려 있는 동안만 들고 있는다. 원점과 각과 끈 레이어는 같은 파일을 다시 열면 돌아온다. 660차: 일감으로 저장하면 도면도 파일의 바이트 그대로 들어간다(craft-job-ui.ts).
 */
import { backLines, sidesOf, type BackLine, type Sided } from '../back-lines';
import type { CraftJob } from '../craft';
import { UNIT_MM, dxfKind, readDxf, runsOf, type DxfDrawing, type DxfFault, type DxfSkip, type DxfUnit } from '../dxf';
import { guessEncoding } from '../encoding';
import { holeSets, type HoleSheet } from '../hole-sets';
import { boxOf, outlinesOf, placed, type Outline, type OutlineFault, type Outlines, type Strand } from '../outline';
import { pointAt, type Edge } from '../rest-curve';
import { sliced } from './compare-ui';
import { h, mixSpan } from './dom';
import { fileText, mix } from './filetext';
import { ANY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { errorParts } from './protocol';
import { plain } from './settings';

type Num = number | null;
/** 파일마다의 값(key = 이름과 크기) */
export interface Sheet {
  key: string;
  unit: DxfUnit | '';
  off: string[];
  join: Num;
  bend: Num;
  bx: Num;
  by: Num;
  tilt: Num;
}
const UNITS: readonly DxfUnit[] = ['mm', 'inch', 'cm', 'm', 'ft'];
export const sheetIn = (v: unknown, inch: boolean): Sheet => {
  const o = plain(v) ? v : {};
  const n = (x: unknown, or: number): Num => (x === undefined ? or : finiteIn(x));
  return { key: typeof o.key === 'string' ? o.key : '', unit: oneOf(o.unit, ['', ...UNITS], ''), off: Array.isArray(o.off) ? o.off.filter((x): x is string => typeof x === 'string').slice(0, 1000) : [], join: n(o.join, inch ? 0.0005 : 0.01), bend: n(o.bend, inch ? 0.0002 : 0.005), bx: n(o.bx, 0), by: n(o.by, 0), tilt: n(o.tilt, 0) };
};
interface SheetHost {
  /** 650차: 선반의 단면을 읽는 칸: 작업 원점과 권하는 가공이 없다(축과 앞면은 craft-section-ui.ts가 정한다) */
  lathe?: boolean;
  inch(): boolean;
  sheet(): Sheet;
  put(patch: Partial<Sheet>): void;
  /** 소재와 원점(넣지 않은 값은 null) */
  stock(): { x: Num; y: Num; origin: CraftJob['origin'] };
  /** 윤곽이 바뀌었다: 가공의 칸을 다시 그리고 다시 짓는다 */
  changed(): void;
  /** 660차: 이미 선을 이은 같은 도면의 칸. 잇는 값이 같으면 다시 잇지 않고 그 윤곽을 쓴다 */
  like?: SheetPanel | null;
}
/** 연 도면. 상자를 닫았다 열어도 남는다 */
let held: { name: string; key: string; drawing: DxfDrawing; bytes: Uint8Array } | null = null;
const keyOf = (name: string, bytes: Uint8Array): string => `${name} ${bytes.length}`;
async function drawingIn(bytes: Uint8Array, alive: () => boolean): Promise<{ ok: true; drawing: DxfDrawing } | { ok: false; fault: DxfFault; line: number } | null> {
  const odd = dxfKind(new TextDecoder('latin1').decode(bytes.subarray(0, 32)));
  return odd ? { ok: false, fault: odd, line: -1 } : sliced(readDxf(new TextDecoder(guessEncoding(bytes)).decode(bytes)), alive);
}
/** 660차: 연 도면의 파일(일감에 담을 것) */
export const heldSheet = (): { name: string; bytes: Uint8Array } | null => held && { name: held.name, bytes: held.bytes };
/** 일감에 든 도면을 연 것으로 둔다(없으면 연 도면을 덮는다). 읽지 못하거나 그 사이에 그만두었으면 아무것도 바꾸지 않고 false */
export async function holdSheet(f: { name: string; bytes: Uint8Array } | null, alive = (): boolean => true): Promise<boolean> {
  const got = f && (await drawingIn(f.bytes, alive));
  if (!alive() || (f && !got?.ok)) return false;
  held = f && got?.ok ? { ...f, key: keyOf(f.name, f.bytes), drawing: got.drawing } : null;
  return true;
}

const FAULT: Record<DxfFault, (line: number) => string> = {
  binary: () => '이진 DXF는 읽지 않습니다. CAD에서 글로 된 DXF(ASCII)로 저장해 고르십시오.',
  dwg: () => 'DWG는 읽지 않습니다. CAD에서 글로 된 DXF(ASCII)로 저장해 고르십시오.',
  none: () => 'DXF 파일이 아닙니다.',
  broken: (n) => `DXF의 ${fmtInt(n)}번째 줄이 깨져 있어 읽지 않았습니다.`,
};
const SKIPS: Record<DxfSkip, (n: string) => string> = {
  text: (n) => `글 ${n}개`,
  size: (n) => `치수와 지시선 ${n}개`,
  hatch: (n) => `해치와 채운 면 ${n}개`,
  point: (n) => `점 ${n}개`,
  tilt: (n) => `기울어진 평면의 것 ${n}개`,
  slope: (n) => `높이가 바뀌는 선 ${n}개`,
  fit: (n) => `조절점이 없는 스플라인 ${n}개`,
  block: (n) => `파일에 없는 블록 ${n}개`,
  other: (n) => `그 밖의 것 ${n}개`,
};
const NOTES: Record<OutlineFault, string> = {
  same: '똑같이 겹쳐 그린 선은 하나만 썼습니다',
  lap: '일부만 겹친 선이 있습니다',
  open: '끝이 벌어져 닫히지 않은 선은 윤곽으로 쓰지 않습니다',
  fork: '선의 끝 셋이 넘게 만나 어느 쪽으로 이을지 몰라 잇지 않았습니다',
  cross: '스스로 가로지르는 선은 윤곽으로 쓰지 않습니다',
  pair: '두 윤곽이 서로 가로지릅니다. 함께 고르면 짓지 않습니다',
};
const SHOWN = 6;
/** 한 레이어의 닫히지 않은 선이 이보다 많으면 표에 한 줄로 묶는다 */
const MANY = 12;

/** 번호의 글(1 3-6)과 그 반대 */
export function numbersText(l: readonly number[]): string {
  const s = [...l].sort((a, b) => a - b);
  const out: string[] = [];
  for (let k = 0; k < s.length; k++) {
    const from = s[k]!;
    while (k + 1 < s.length && s[k + 1] === s[k]! + 1) k++;
    out.push(from === s[k] ? String(from) : s[k] === from + 1 ? `${from} ${s[k]}` : `${from}-${s[k]}`);
  }
  return out.join(' ');
}
export function numbersIn(t: string, most: number): number[] {
  const out = new Set<number>();
  for (const w of t.split(/[\s,;·]+/)) {
    const m = /^(\d{1,7})(?:[-~](\d{1,7}))?$/.exec(w);
    if (!m) continue;
    for (let k = Math.max(1, Number(m[1])); k <= Math.min(most, Number(m[2] ?? m[1])); k++) out.add(k);
  }
  return [...out].sort((a, b) => a - b);
}

export class SheetPanel {
  readonly el = h('div', { class: 'cr-sheet pl-form' });
  /** 이은 윤곽(아직 셈하지 않았거나 단위를 고르지 않았으면 null) */
  lines: Outlines | null = null;
  /** 653차: 도면에서 읽은 구멍의 묶음(lines와 함께) */
  holes: HoleSheet | null = null;
  /** 656차: 숨은선으로 그린 것들과, 윤곽마다 같은 면의 선만 센 겹 */
  back: BackLine[] = [];
  private sides: Sided[] = [];
  private scale = 1;
  /** 지금의 윤곽을 이은 값들 */
  private from = '';
  private busy = 0;
  private why: HTMLElement | null = null;
  private readonly told = h('p', { class: 'hint', 'aria-live': 'polite' });
  private live = true;
  private pending = false;

  constructor(private readonly host: SheetHost) {
    this.join();
  }
  stop(): void {
    this.live = false;
    this.busy++;
  }
  get name(): string | null {
    return held?.name ?? null;
  }
  /** 연 도면을 아직 잇는 중인가: 다 이으면 changed를 부른다 */
  get joining(): boolean {
    return this.pending;
  }
  /** 도면의 단위를 아직 고르지 않았나 */
  get asks(): boolean {
    return !!held && !this.unit();
  }
  private unit(): DxfUnit | '' {
    const s = this.host.sheet();
    if (s.unit) return s.unit;
    const own = held?.drawing.unit;
    // 새 프로그램의 단위와 같을 때만 묻지 않고 쓴다
    return own === (this.host.inch() ? 'inch' : 'mm') ? own : '';
  }
  /** 번호의 차례대로: 윤곽들, 그다음 닫히지 않은 선들 */
  private get all(): (Outline | Strand)[] {
    return this.lines ? [...this.lines.loops, ...this.lines.open] : [];
  }
  /** 그 이름들의 번호(1부터. 없으면 0) */
  at(ids: readonly string[]): number[] {
    const no = new Map(this.all.map((l, k) => [l.id, k + 1]));
    return ids.map((id) => no.get(id) ?? 0);
  }
  /** 적은 번호들의 이름. 닫히지 않은 선은 open일 때만, 구멍이면 온 원만 */
  named(t: string, want: 'loop' | 'circle' | 'any'): string[] {
    const { all } = this;
    return numbersIn(t, want === 'any' ? all.length : (this.lines?.loops.length ?? 0)).flatMap((n) => (want !== 'circle' || (all[n - 1] as Outline).circle ? [all[n - 1]!.id] : []));
  }
  /** 이 도면에 없는 것의 수 */
  gone(ids: readonly string[]): number {
    return this.at(ids).filter((n) => !n).length;
  }
  loop(id: string): Outline | undefined {
    return this.lines?.loops.find((l) => l.id === id);
  }
  /** 고른 윤곽들을 작업 좌표로 */
  edges(ids: readonly string[]): Edge[][] {
    const s = this.host.sheet();
    return ids.flatMap((id) => {
      const l = this.loop(id);
      return l ? [placed(l.edges, s.bx ?? 0, s.by ?? 0, ((s.tilt ?? 0) * Math.PI) / 180)] : [];
    });
  }
  /** 고른 선과 윤곽들을 작업 좌표로(따라 깎을 것) */
  lanes(ids: readonly string[]): { edges: Edge[]; closed: boolean }[] {
    const s = this.host.sheet();
    const own = new Map(this.all.map((l) => [l.id, l]));
    return ids.flatMap((id) => {
      const l = own.get(id);
      return l ? [{ edges: placed(l.edges, s.bx ?? 0, s.by ?? 0, ((s.tilt ?? 0) * Math.PI) / 180), closed: 'closed' in l ? l.closed : true }] : [];
    });
  }
  /** 그 이름의 원들의 가운데를 작업 좌표로 */
  centers(ids: readonly string[]): [number, number][] {
    return this.edges(ids).map((l): [number, number] => ((b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])(boxOf(l)));
  }
  /** 그 물림에서 보이는 면의 윤곽과 그 겹. 둘째 물림에는 숨은선의 것과 부품의 둘레 */
  private seen(rear: boolean): { l: Outline; depth: number }[] {
    return (this.lines?.loops ?? []).flatMap((l, k) => ((q) => (l.dash !== 'center' && (rear ? q.back || !q.depth : !q.back) ? [{ l, depth: q.depth }] : []))(this.sides[k]!));
  }
  /** 모따기를 권할 윤곽: 공구가 안으로 다니는 것(포켓 · 구멍)과 밖으로 다니는 것(부품 · 섬) */
  brims(rear = false): { loops: string[]; islands: string[] } {
    const of = (odd: number): string[] => this.seen(rear).flatMap((x) => (x.depth % 2 === odd ? [x.l.id] : []));
    return { loops: of(1), islands: of(0) };
  }
  /** 고르지 않은 윤곽들. 앞면의 모따기에 숨은선의 것은 닿지 않는다 */
  others(ids: readonly string[], rear = false): string[] {
    const own = new Set(ids);
    return (this.lines?.loops ?? []).flatMap((x, k) => (own.has(x.id) || (!rear && (x.dash === 'center' || this.sides[k]!.back)) ? [] : [x.id]));
  }
  /** 권하는 것: 바깥 윤곽 · 포켓 · 섬 · 가장 많은 같은 구멍 · 닫히지 않은 선. 둘째 물림의 포켓은 권하지 않고 따로 모아 보인다(craft-back-ui.ts) */
  suggest(kind: 'outline' | 'cavity' | 'marks' | 'line', rear = false): string[] {
    if (kind === 'line') {
      const drawn = this.all.some((x) => !x.dash);
      return (this.lines?.open ?? []).flatMap((x) => ((rear ? x.dash === 'hidden' : !drawn || !x.dash) ? [x.id] : []));
    }
    const l = this.seen(rear);
    if (kind === 'outline') return l.flatMap((x) => (x.depth ? [] : [x.l.id]));
    if (kind === 'cavity') return rear ? [] : l.flatMap((x) => (x.depth === 1 && !x.l.circle ? [x.l.id] : []));
    const groups: Outline[][] = [];
    for (const { l: x } of l) if (x.circle && (!rear || x.dash === 'hidden')) (groups.find((g) => Math.abs(g[0]!.circle!.r - x.circle!.r) <= 1e-3 * x.circle!.r) ?? groups[groups.push([]) - 1]!).push(x);
    return groups.reduce<Outline[]>((q, g) => (g.length > q.length ? g : q), []).map((x) => x.id);
  }
  /** 고른 포켓 바로 안의, 같은 면의 윤곽들 */
  isles(ids: readonly string[]): string[] {
    const own = new Set(this.at(ids).map((n) => n - 1));
    return (this.lines?.loops ?? []).filter((x, k) => ((q) => x.dash !== 'center' && own.has(q.parent) && q.back === this.sides[q.parent]!.back)(this.sides[k]!)).map((x) => x.id);
  }

  // ───────────────────────── 읽기 ─────────────────────────

  private pick(): void {
    const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: matchMedia('(pointer: coarse)').matches ? null : '.dxf' });
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.remove();
      if (f) void this.read(f);
    });
    // iOS는 문서에 붙지 않은 칸의 고르기 결과를 놓칠 수 있다
    document.body.append(input);
    input.click();
  }
  async read(file: File): Promise<void> {
    const turn = ++this.busy;
    const alive = (): boolean => this.live && turn === this.busy;
    this.why = null;
    this.pending = true;
    this.told.textContent = '도면을 읽는 중입니다.';
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!alive()) return;
      const got = await drawingIn(bytes, alive);
      if (!got || !alive()) return;
      if (!got.ok) this.why = h('p', { class: 'ud-error' }, h('b', {}, FAULT[got.fault](got.line)));
      else {
        const key = keyOf(file.name, bytes);
        held = { name: file.name, key, drawing: got.drawing, bytes };
        // 다른 도면이면 원점과 단위와 레이어를 새로 정한다
        if (this.host.sheet().key !== key) this.host.put({ key, unit: '', off: got.drawing.layers.filter((l) => !l.shown).map((l) => l.name), bx: 0, by: 0, tilt: 0 });
      }
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      this.why = h('p', { class: 'ud-error' }, mixSpan(mix`${fileText(file.name)}: 파일을 읽지 못했습니다(${errorParts(e, false)}).`));
    }
    this.join();
  }
  /** 단위 · 레이어 · 잇는 거리가 바뀔 때마다 다시 잇는다 */
  join(): void {
    const turn = ++this.busy;
    const alive = (): boolean => this.live && turn === this.busy;
    this.lines = this.holes = null;
    this.back = [];
    this.pending = false;
    this.told.textContent = '';
    const unit = this.unit();
    const s = this.host.sheet();
    if (!held || !unit || !s.join || !s.bend) {
      this.draw();
      return this.host.changed();
    }
    const { drawing } = held;
    this.scale = UNIT_MM[unit] / (this.host.inch() ? 25.4 : 1);
    const twin = this.host.like;
    this.from = JSON.stringify([held.key, unit, s.off, s.join, s.bend, this.host.inch()]);
    if (twin?.lines && twin.from === this.from) {
      [this.lines, this.holes, this.back, this.sides] = [twin.lines, twin.holes, twin.back, twin.sides];
      this.draw();
      return this.host.changed();
    }
    const on = new Set(drawing.layers.flatMap((l) => (s.off.includes(l.name) ? [] : [l.name])));
    this.pending = true;
    this.told.textContent = '선을 잇는 중입니다.';
    this.draw();
    void (async () => {
      try {
        const runs = await sliced(runsOf(drawing, on, this.scale, s.bend!), alive);
        const got = runs && (await sliced(outlinesOf(runs, s.join!), alive));
        const sets = got && !this.host.lathe ? await sliced(holeSets({ lines: got, runs, drawing, scale: this.scale, mm: this.host.inch() ? 25.4 : 1, off: new Set(s.off), known: new Set(drawing.layers.map((l) => l.name)) }), alive) : { sets: [], lost: [] };
        const back = got && !this.host.lathe ? await sliced(backLines(got, s.join!), alive) : [];
        if (!got || !sets || !back || !alive()) return;
        [this.lines, this.holes, this.back, this.sides] = [got, sets, back, sidesOf(got.loops)];
        this.told.textContent = '';
      } catch (e) {
        if (!alive()) return;
        console.error(e);
        this.told.replaceChildren(mixSpan(mix`선을 잇지 못했습니다: ${errorParts(e)}`));
      }
      this.pending = false;
      this.draw();
      this.host.changed();
    })();
  }

  // ───────────────────────── 칸 ─────────────────────────

  /** 칸을 다시 그리고 고르던 칸으로 초점을 돌린다 */
  draw(): void {
    // 도면을 열면 그 단추의 글이 바뀐다
    const named = (e: Element): string => (e.matches('.cr-open') ? 'open' : (e.getAttribute('aria-label') ?? e.textContent!));
    const kept = this.el.contains(document.activeElement) ? named(document.activeElement!) : null;
    const u = this.host.inch() ? 'inch' : 'mm';
    const s = this.host.sheet();
    const f = formOf(() => {});
    const open = h('button', { class: 'btn small cr-open', type: 'button' }, held ? '다른 도면 열기' : '도면(DXF) 열기');
    open.addEventListener('click', () => this.pick());
    const num = (key: 'join' | 'bend' | 'bx' | 'by' | 'tilt', label: string, shown: string, range: typeof ANY | typeof SIZE): HTMLElement =>
      f.num(label, shown, s[key], range, (x) => {
        this.host.put({ [key]: x });
        if (key === 'join' || key === 'bend') this.join();
        else {
          this.draw();
          this.host.changed();
        }
      }, '', key === 'join' || key === 'bend' ? '' : key);
    const rows: (Node | null)[] = [h('div', { class: 'share-actions' }, open, ...(held ? [h('span', { class: 'ce-note', translate: 'no' }, held.name)] : [])), this.why, this.told];
    if (!held) rows.push(h('p', { class: 'hint' }, this.host.lathe ? '도면의 반쪽 단면이나 온 단면에서 바깥과 구멍의 모양을 읽습니다. 테이퍼와 원호도 읽습니다. 파일은 기기 밖으로 보내지 않습니다.' : '도면의 선과 원호를 읽어, 윤곽의 바깥 둘레와 포켓과 구멍과 모따기, 닫히지 않은 선을 따라가는 홈을 깎는 프로그램을 짓습니다. 파일은 기기 밖으로 보내지 않습니다.'));
    else {
      const { drawing } = held;
      const own = drawing.unit;
      const said = own === null ? '도면에 단위가 적혀 있지 않습니다.' : typeof own === 'number' ? '도면에 적힌 단위를 모릅니다.' : own === u ? null : `도면에는 단위가 ${own}(으)로 적혀 있고, 새 프로그램은 ${u}입니다.`;
      rows.push(
        f.row(
          '도면의 단위',
          h('span', {}, '도면의 단위'),
          f.pick('도면의 1은 얼마인가', this.unit(), [['', '고르십시오'], ...UNITS.map((x) => [x, x === 'mm' ? '1 mm' : x === 'inch' ? '1 inch (25.4 mm)' : x === 'cm' ? '1 cm (10 mm)' : x === 'm' ? '1 m (1000 mm)' : '1 ft (304.8 mm)'] as const)], (x) => {
            this.host.put({ unit: x as DxfUnit | '' });
            this.join();
          }),
          said ? h('span', { class: 'ce-note' }, said) : null,
        ),
        drawing.layers.length > 1
          ? f.row(
              '읽을 레이어',
              h('span', {}, '읽을 레이어'),
              ...drawing.layers.map((l) =>
                f.check(h('span', { translate: 'no' }, `${l.name} (${fmtInt(l.count)})`), !s.off.includes(l.name), (x) => {
                  this.host.put({ off: x ? s.off.filter((q) => q !== l.name) : [...s.off, l.name] });
                  this.join();
                }),
              ),
            )
          : null,
        f.row('잇기', h('span', {}, '잇기'), num('join', '이 거리 안의 끝을 이음', `이 거리 안의 끝을 이음(${u})`, SIZE), num('bend', '곡선을 원호로 바꿀 때의 오차', `곡선을 원호로 바꿀 때의 오차(${u})`, SIZE)),
        this.host.lathe ? null : f.row('작업 원점', h('span', {}, '작업 원점'), num('bx', '원점이 될 도면의 X', `원점이 될 도면의 X(${u})`, ANY), num('by', '원점이 될 도면의 Y', `원점이 될 도면의 Y(${u})`, ANY), num('tilt', '도면을 돌릴 각', '도면을 돌릴 각(도)', ANY), this.places()),
      );
      const skipped = Object.entries(drawing.skipped).map(([k, n]) => SKIPS[k as DxfSkip](fmtInt(n)));
      if (skipped.length) rows.push(h('p', { class: 'hint' }, h('span', {}, '윤곽으로 읽지 않은 것'), ': ', ...skipped.flatMap((t, i) => [...(i ? [', '] : []), h('span', {}, t)])));
      if (this.lines) for (const x of this.found(this.lines)) rows.push(x);
    }
    this.el.replaceChildren(...rows.filter((x) => x !== null));
    if (kept) [...this.el.querySelectorAll<HTMLElement>('button, input, select')].find((e) => named(e) === kept)?.focus({ preventScroll: true });
  }
  /** 원점을 자주 두는 데 */
  private places(): HTMLElement {
    const put = (label: string, to: () => [number, number] | null): HTMLButtonElement => {
      const b = h('button', { class: 'btn small', type: 'button' }, label);
      b.disabled = !to();
      b.addEventListener('click', () => {
        const p = to();
        if (!p) return;
        const round = (v: number): number => Number(v.toFixed(this.host.inch() ? 5 : 4)) + 0;
        this.host.put({ bx: round(p[0]), by: round(p[1]) });
        this.draw();
        this.host.changed();
      });
      return b;
    };
    /** 돌린 뒤의 네모와, 돌린 자리에서 도면의 자리로 */
    const box = (): { b: readonly number[]; back(x: number, y: number): [number, number] } | null => {
      const l = this.lines?.loops.filter((x) => !x.depth);
      if (!l?.length) return null;
      const a = ((this.host.sheet().tilt ?? 0) * Math.PI) / 180;
      return { b: boxOf(l.flatMap((x) => placed(x.edges, 0, 0, a))), back: (x, y) => [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a)] };
    };
    return h(
      'div',
      { class: 'share-actions' },
      put('도면의 원점', () => [0, 0]),
      put('모양의 왼쪽 앞 귀', () => ((q) => q && q.back(q.b[0]!, q.b[1]!))(box())),
      put('모양을 소재의 가운데에', () => {
        const q = box();
        const s = this.host.stock();
        const c = s.origin === 'corner' ? 0.5 : 0;
        if (!q || (c && (s.x === null || s.y === null))) return null;
        return q.back((q.b[0]! + q.b[2]!) / 2 - (s.x ?? 0) * c, (q.b[1]! + q.b[3]!) / 2 - (s.y ?? 0) * c);
      }),
    );
  }
  /** 이은 윤곽의 표와 그림, 이으며 본 것 */
  private found({ loops, open, notes }: Outlines): Node[] {
    const len = (v: number): string => fmtNum(v, this.host.inch() ? 4 : 3);
    const out: Node[] = [];
    if (!loops.length && !(this.host.lathe && open.length)) out.push(h('p', { class: 'ce-note' }, this.host.lathe ? '읽을 선이 없습니다. 레이어를 확인하십시오.' : '닫힌 윤곽이 없습니다. 레이어와 잇는 거리를 확인하십시오.'));
    if (loops.length || open.length) {
      /** 이어진 번호의 같은 원은 한 줄로 */
      const rows: { from: number; to: number; l: Outline }[] = [];
      for (const [k, l] of loops.entries()) {
        const was = rows[rows.length - 1];
        if (was && l.circle && was.l.circle && this.sides[k]!.depth === this.sides[k - 1]!.depth && l.dash === was.l.dash && l.layer === was.l.layer && Math.abs(l.circle.r - was.l.circle.r) <= 1e-3 * l.circle.r) was.to = k;
        else rows.push({ from: k, to: k, l });
      }
      /** 한 레이어에 선이 많으면(글자를 선으로 푼 것) 한 줄에 */
      const lines: { from: number; to: number }[] = [];
      for (let k = 0; k < open.length; ) {
        let n = k + 1;
        while (n < open.length && open[n]!.layer === open[k]!.layer && open[n]!.closed === open[k]!.closed) n++;
        if (n - k > MANY) lines.push({ from: k, to: n - 1 });
        else for (let i = k; i < n; i++) lines.push({ from: i, to: i });
        k = n;
      }
      const cell = (t: string): HTMLElement => h('td', { class: 'num', translate: 'no' }, t);
      const span = (a: number, z: number): string => (a === z ? fmtInt(a + 1) : `${fmtInt(a + 1)}-${fmtInt(z + 1)}`);
      out.push(
        h(
          'div',
          { class: 'table-wrap cr-loops' },
          h(
            'table',
            { class: 'grid ce-table', 'aria-label': '도면에서 이은 윤곽' },
            h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '번호'), h('th', { class: 'num' }, `크기(${this.host.inch() ? 'inch' : 'mm'})`), h('th', {}, '레이어'), h('th', {}, '놓인 데'), this.host.lathe ? null : h('th', {}, '권하는 가공'))),
            h('tbody', {}, ...rows.map(({ from, to, l }) => h('tr', {}, cell(span(from, to)), cell(l.circle ? `⌀${len(l.circle.r * 2)}` : `${len(l.box[2] - l.box[0])} × ${len(l.box[3] - l.box[1])}`), h('td', { translate: 'no' }, l.layer), h('td', {}, this.host.lathe ? (l.depth ? `${fmtInt(l.depth)}겹 안` : '가장 바깥') : this.sides[from]!.back ? '뒷면(숨은선)' : this.sides[from]!.depth ? `${fmtInt(this.sides[from]!.depth)}겹 안` : '가장 바깥'), this.host.lathe ? null : h('td', {}, this.advice(l, this.sides[from]!)))), ...lines.map(({ from, to }) => ((a, z) => h('tr', {}, cell(span(loops.length + from, loops.length + to)), cell(from === to ? len(a.length) : `${len(z.length)} ~ ${len(a.length)}`), h('td', { translate: 'no' }, a.layer), h('td', {}, a.closed ? '스스로 가로지르는 선(길이)' : '닫히지 않은 선(길이)'), this.host.lathe ? null : h('td', {}, '따라 깎기')))(open[from]!, open[to]!))),
          ),
        ),
      );
    }
    if (loops.length || open.length) out.push(this.plan(loops, open, notes));
    if (notes.length) {
      const at = (v: number): string => fmtNum(v / this.scale, 4);
      const kinds = (Object.keys(NOTES) as OutlineFault[]).flatMap((k) => ((l) => (l.length ? [[k, l] as const] : []))(notes.filter((n) => n.text === k)));
      out.push(
        h('p', { class: 'ce-note' }, '이으며 본 것(자리는 도면의 좌표)'),
        h(
          'ul',
          { class: 'rs-why' },
          ...kinds.map(([k, l]) =>
            h('li', {}, h('span', {}, NOTES[k]), ': ', ...l.slice(0, SHOWN).flatMap((n, i) => [...(i ? [', '] : []), h('span', { translate: 'no' }, `X${at(n.x)} Y${at(n.y)}`), ...(k === 'open' && Number.isFinite(n.gap) ? [' ', h('span', {}, `(가장 가까운 다른 끝까지 ${at(n.gap)})`)] : [])]), ...(l.length > SHOWN ? [', ', h('span', {}, `그 밖에 ${fmtInt(l.length - SHOWN)}곳`)] : [])),
          ),
        ),
      );
    }
    return out;
  }
  /** 그 윤곽에 권하는 가공 */
  private advice(l: Outline, { depth, back }: Sided): string {
    if (l.dash === 'center') return '중심선';
    if (back) return depth % 2 ? (l.circle ? '둘째 물림의 구멍이나 포켓' : '둘째 물림의 포켓') : '둘째 물림의 남길 섬';
    return depth % 2 ? (l.circle ? '구멍이나 포켓' : '포켓') : depth ? '남길 섬' : l.circle ? '바깥 둘레나 구멍' : '바깥 둘레';
  }
  private plan(loops: readonly Outline[], open: readonly Strand[], notes: Outlines['notes']): HTMLElement {
    const a = ((this.host.sheet().tilt ?? 0) * Math.PI) / 180;
    const [all, loose] = [loops.map((l) => placed(l.edges, 0, 0, a)), open.map((l) => placed(l.edges, 0, 0, a))];
    const box = [...all, ...loose].map(boxOf).reduce((q, b) => [Math.min(q[0], b[0]), Math.min(q[1], b[1]), Math.max(q[2], b[2]), Math.max(q[3], b[3])]);
    const size = Math.max(box[2] - box[0], box[3] - box[1], 1e-6);
    const pad = size * 0.05;
    const p = (x: number, y: number): string => `${x.toFixed(4)} ${(-y).toFixed(4)}`;
    const road = (l: readonly Edge[]): string => `M${p(l[0]!.ax, l[0]!.ay)}${l.map((e) => (e.r ? Array.from({ length: Math.max(1, Math.ceil(Math.abs(e.sweep) * 4)) }, (_, k, q = Math.max(1, Math.ceil(Math.abs(e.sweep) * 4))) => `L${p(...(pointAt(e, (k + 1) / q) as [number, number]))}`).join('') : `L${p(e.bx, e.by)}`)).join('')}`;
    const svg = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, q] of Object.entries(at)) el.setAttribute(k, String(q));
      el.append(...c);
      return el;
    };
    // 작은 것이 많으면 번호가 서로 덮는다: 그림에서 글자보다 큰 것만
    const text = size * 0.035;
    const marks = loops.flatMap((_, k) => {
      const b = boxOf(all[k]!);
      if (loops.length > 40 && Math.max(b[2] - b[0], b[3] - b[1]) < text) return [];
      // 안에 다른 윤곽이 든 것은 위쪽 테두리 곁에
      const inner = loops.some((q) => q.parent === k);
      return [svg('text', { x: (b[0] + b[2]) / 2, y: (-(inner ? b[3] : (b[1] + b[3]) / 2) + (inner ? text * 1.1 : text * 0.35)).toFixed(4), 'font-size': text, 'text-anchor': 'middle', class: 'rm-no' }, fmtInt(k + 1))];
    });
    // 닫히지 않은 선: 처음에 ○, 첫 토막의 곁에 번호
    const spot = size * 0.01;
    const starts = loose.flatMap((l, k) => (open[k]!.closed ? [] : [`M${p(l[0]!.ax - spot, l[0]!.ay)}a${spot} ${spot} 0 1 0 ${2 * spot} 0a${spot} ${spot} 0 1 0 ${-2 * spot} 0`]));
    for (const [k, l] of loose.entries()) {
      const b = boxOf(l);
      if (loops.length + open.length > 40 && Math.max(b[2] - b[0], b[3] - b[1]) < text) continue;
      const [x, y] = pointAt(l[0]!, 0.5);
      marks.push(svg('text', { x: x + text * 0.5, y: (-y - text * 0.35).toFixed(4), 'font-size': text, 'text-anchor': 'middle', class: 'rm-no' }, fmtInt(loops.length + k + 1)));
    }
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const cross = notes.filter((n) => n.text !== 'same').map((n) => ((x, y, r) => `M${p(x - r, y - r)}L${p(x + r, y + r)}M${p(x - r, y + r)}L${p(x + r, y - r)}`)(n.x * c - n.y * s, n.x * s + n.y * c, size * 0.012));
    return h(
      'figure',
      { class: 'rm-plan', 'aria-label': '도면에서 이은 윤곽의 그림' },
      svg('svg', { viewBox: [box[0] - pad, -box[3] - pad, box[2] - box[0] + 2 * pad, box[3] - box[1] + 2 * pad].map((q) => q.toFixed(4)).join(' '), 'aria-hidden': 'true' }, svg('path', { d: all.map((l) => `${road(l)}Z`).join(''), class: 'cr-line' }), svg('path', { d: loose.map(road).join(''), class: 'cr-loose' }), svg('path', { d: starts.join(''), class: 'cr-line' }), svg('path', { d: cross.join(''), class: 'cr-bad' }), svg('g', { translate: 'no' }, ...marks)) as unknown as HTMLElement,
      h('figcaption', { class: 'ce-note' }, open.length ? '수는 윤곽과 선의 번호입니다. 점선은 닫히지 않은 선이고 ○가 그 처음입니다. ×는 확인할 자리입니다.' : '수는 윤곽의 번호입니다.'),
    );
  }
}
