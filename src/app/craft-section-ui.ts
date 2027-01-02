/**
 * 650차: 선반 짓기 상자의 「도면에서 읽기」 칸 — 도면의 선을 골라 바깥과 안의 단면을 읽는다. 도면 열기와 선 잇기는 craft-draw-ui.ts, 읽는 셈은 src/section.ts다.
 *
 * - 척이 있는 쪽, 반쪽인지 온 단면인지, 축의 자리, 세로를 지름으로 늘여 그렸는지는 모두 사람이 고른다. 고르지 않은 것이 있으면 읽지 않는다.
 * - 읽은 가장 굵은 지름 · 길이 · 구멍을 그림과 함께 보이고, 도면에 적힌 치수와 같다고 표시해야 짓는다. 읽은 값이 하나라도 달라지면 그 표시는 풀린다.
 * - 고른 선은 번호가 아니라 이름으로 기억한다(craft-draw-ui.ts와 같다).
 */
import type { Edge } from '../rest-curve';
import { pointAt } from '../rest-curve';
import { readSection, type Section, type SectionAsk, type SectionFault } from '../section';
import { SheetPanel, numbersText, type Sheet } from './craft-draw-ui';
import { h } from './dom';
import { ANY, finiteIn, formOf, oneOf, sureOf } from './form-rows';
import { fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
type Side = 'out' | 'in';
const CHUCK = ['left', 'right', 'down', 'up'] as const;
/** 고른 것들. 빈 글은 아직 고르지 않은 것 */
export interface SectionPick {
  out: string[];
  in: string[];
  chuck: '' | (typeof CHUCK)[number];
  drawn: '' | 'half' | 'whole';
  at: '' | 'low' | 'high' | 'mid' | 'own';
  own: Num;
  size: '' | 'rad' | 'dia';
  stopOut: Num;
  stopIn: Num;
  /** 도면과 같다고 표시한 것의 값들 */
  sure: string;
}
export const sectionIn = (v: unknown): SectionPick => {
  const o = plain(v) ? v : {};
  const ids = (x: unknown): string[] => (Array.isArray(x) ? x.filter((q): q is string => typeof q === 'string').slice(0, 2000) : []);
  return { out: ids(o.out), in: ids(o.in), chuck: oneOf(o.chuck, ['', ...CHUCK], ''), drawn: oneOf(o.drawn, ['', 'half', 'whole'], ''), at: oneOf(o.at, ['', 'low', 'high', 'mid', 'own'], ''), own: finiteIn(o.own), size: oneOf(o.size, ['', 'rad', 'dia'], ''), stopOut: finiteIn(o.stopOut), stopIn: finiteIn(o.stopIn), sure: typeof o.sure === 'string' ? o.sure : '' };
};
interface SectionHost {
  inch(): boolean;
  sheet(): Sheet;
  putSheet(patch: Partial<Sheet>): void;
  pick(): SectionPick;
  put(patch: Partial<SectionPick>): void;
  /** 다 깎은 앞면의 Z(넣지 않았으면 null) */
  face(): Num;
  /** 652차: 두 물림으로 깎는가. 그러면 바깥을 깎을 끝은 나누는 자리가 정한다 */
  two(): boolean;
  /** 안(구멍)을 내는 물림. 둘째면 척이 반대쪽에 있는 것으로 읽고, 아직 고르지 않았으면(null) 읽지 않는다 */
  hole(): 1 | 2 | 'both' | null;
  /** 읽은 것이 바뀌었다: 다시 짓는다 */
  changed(): void;
  /** 660차: 이미 선을 이은 같은 도면의 칸(craft-draw-ui.ts) */
  like?: SheetPanel | null;
}
const SIDES: Record<Side, string> = { out: '바깥 모양', in: '안 모양' };
export const SECTION_FAULT: Record<SectionFault, (v: readonly string[]) => string> = {
  none: () => '도면에서 읽을 선을 고르십시오.',
  both: ([a, b]) => `축의 양쪽에 선이 있습니다(한쪽은 ⌀${a}, 다른 쪽은 ⌀${b}까지). 온 단면이면 「온 단면」을 고르고, 아니면 축의 자리를 확인하십시오.`,
  half: () => '온 단면으로 골랐는데 축의 한쪽에만 선이 있습니다. 축의 자리를 확인하거나 「반쪽 단면」을 고르십시오.',
  uneven: ([a, b, c]) => `축의 두 쪽이 Z${a}에서 다르게 그려져 있습니다(⌀${b}과(와) ⌀${c}). 도면을 고치거나, 깎을 쪽의 선만 남겨 「반쪽 단면」으로 읽으십시오.`,
  gap: ([a, b]) => `선이 Z${a}에서 Z${b}까지 끊겨 있습니다. 빠진 선을 함께 고르십시오.`,
  arc: ([, b]) => `지름으로 늘여 그린 도면에 원호(⌀${b})가 있습니다. 늘인 원호는 본래의 반지름을 알 수 없어 읽지 않습니다. 실제 모양대로 그린 도면을 쓰십시오.`,
  flat: () => '고른 선에 축을 따라 잰 길이가 없습니다. 척이 있는 쪽을 확인하십시오.',
  mouth: ([a, b]) => `고른 선이 앞면(Z${b})이 아니라 Z${a}에서 시작합니다. 앞면까지 이어진 선을 함께 고르십시오.`,
  solid: () => '안으로 고른 선에는 앞면에서 열린 구멍이 없습니다.',
  past: ([a, b]) => `깎을 끝의 Z(${a})가 앞면(Z${b})보다 척 쪽이 아닙니다.`,
};

export class SectionCard {
  readonly el = h('div', { class: 'cr-cards' });
  readonly panel: SheetPanel;
  private readonly card = h('section', { class: 'cr-card pl-form', role: 'group', 'aria-label': '도면의 단면' });
  /** 읽은 것(고르지 않은 것이 있으면 null) */
  got: Section | null = null;
  /** 652차: 둘째 물림에서 내는 구멍이면 그쪽에서 읽은 것 */
  private far: Section | null = null;

  constructor(private readonly host: SectionHost) {
    this.panel = new SheetPanel({
      lathe: true,
      inch: host.inch,
      sheet: host.sheet,
      put: host.putSheet,
      stock: () => ({ x: null, y: null, origin: 'center' }),
      changed: () => this.again(),
      like: host.like ?? null,
    });
    this.el.append(this.panel.el, this.card);
    this.read();
    this.draw();
  }
  stop(): void {
    this.panel.stop();
  }
  /** 단위가 바뀌면 도면부터 다시 잇는다 */
  join(): void {
    this.panel.join();
  }
  /** 도면을 아직 잇는 중인가 */
  get joining(): boolean {
    return this.panel.joining;
  }
  /** 읽은 것이 바뀌었다 */
  private again(): void {
    // 짓는 동안(SheetPanel의 첫 셈)에는 아직 칸이 없다
    if (!this.panel) return;
    this.read();
    this.draw();
    this.host.changed();
  }
  /** 앞면의 Z처럼 이 칸 밖의 값이 바뀌었을 때 */
  refresh(): void {
    this.read();
    this.draw();
  }
  private len(v: number): string {
    return fmtNum(v, this.host.inch() ? 4 : 3);
  }
  /** 읽은 값들: 도면과 같다는 표시는 이것에 묶인다 */
  private get facts(): string {
    const { got } = this;
    if (!got?.ok) return '';
    // 척 쪽을 뒤집으면 지름과 길이는 같고 모양만 다르다: 깎을 겉의 모든 점까지 묶는다
    let mark = 7;
    for (const l of [got.form.out?.bare, got.form.in?.bare, this.far?.ok ? this.far.form.in?.bare : []]) for (const e of l ?? []) for (const v of [e.ax, e.ay, e.bx, e.by, e.sweep]) mark = (Math.imul(mark, 31) + Math.round(v * 1e4)) >>> 0;
    return [got.most, got.length, got.bore ?? 0].map((v) => v.toFixed(4)).concat(this.host.inch() ? 'inch' : 'mm', String(mark)).join(' ');
  }
  get sure(): boolean {
    return !!this.facts && this.host.pick().sure === this.facts;
  }
  /** 아직 넣거나 고르지 않은 것 */
  lacks(): string[] {
    const p = this.host.pick();
    if (!this.panel.name) return ['도면'];
    if (this.panel.asks) return ['도면의 단위'];
    const out = [...(p.out.length + p.in.length ? [] : ['읽을 선']), ...(p.chuck ? [] : ['척이 있는 쪽']), ...(p.drawn ? [] : ['그린 단면']), ...(!p.at || (p.at === 'own' && p.own === null) ? ['축의 자리'] : []), ...(p.size ? [] : ['세로 치수'])];
    return out.length || !this.got?.ok || this.sure ? out : ['읽은 치수가 도면과 같다는 표시'];
  }
  /** 읽지 못한 까닭 */
  fault(): HTMLElement[] | null {
    const gone = (['out', 'in'] as const).filter((s) => this.panel.lines && this.panel.gone(this.host.pick()[s]));
    if (gone.length) return gone.map((s) => h('span', {}, h('b', {}, SIDES[s]), ': ', h('span', {}, '고른 선이 이 도면에 없습니다. 선을 다시 고르십시오.')));
    const got = this.got?.ok === false ? this.got : this.far;
    if (!got || got.ok) return null;
    return [h('span', {}, h('b', {}, SIDES[got.side]), ': ', h('span', {}, SECTION_FAULT[got.fault](got.at.map((v) => this.len(v)))))];
  }
  private read(): void {
    const ask = this.ask();
    const hole = this.host.hole();
    // 653차: 두 물림에서 저마다 내면 두 쪽에서 읽는다. 어디까지인지는 만나는 자리가 정한다
    const both = hole === 'both';
    const own = ask && (both ? { ...ask, far: true, stop: { ...ask.stop, in: null } } : ask);
    this.got = own && readSection(hole === 1 || both ? own : { ...own, hole: false, stop: { ...own.stop, in: null } });
    this.far = own?.in.length && (hole === 2 || both) ? readSection({ ...own, chuck: own.chuck === 'low' ? 'high' : 'low' }) : null;
  }
  /** 도면을 읽는 물음(고르지 않은 것이 있으면 null) */
  ask(): SectionAsk | null {
    const p = this.host.pick();
    const face = this.host.face();
    const { lines } = this.panel;
    if (!lines || !(p.out.length + p.in.length) || !p.chuck || !p.drawn || !p.at || !p.size || face === null || (p.at === 'own' && p.own === null)) return null;
    const own = new Map<string, Edge[]>([...lines.loops, ...lines.open].map((l) => [l.id, l.edges]));
    const of = (ids: readonly string[]): Edge[][] => ids.flatMap((id) => ((e) => (e ? [e] : []))(own.get(id)));
    return {
      out: of(p.out),
      in: of(p.in),
      axis: p.chuck === 'left' || p.chuck === 'right' ? 'x' : 'y',
      chuck: p.chuck === 'left' || p.chuck === 'down' ? 'low' : 'high',
      whole: p.drawn === 'whole',
      at: p.at === 'own' ? p.own! : p.at,
      dia: p.size === 'dia',
      face,
      stop: { out: this.host.two() ? null : p.stopOut, in: p.stopIn },
      tol: this.host.sheet().join ?? 0,
      mm: this.host.inch() ? 25.4 : 1,
    };
  }

  // ───────────────────────── 칸 ─────────────────────────

  private draw(): void {
    const named = (e: Element): string => e.getAttribute('aria-label') ?? e.textContent!;
    const kept = this.card.contains(document.activeElement) ? named(document.activeElement!) : null;
    const p = this.host.pick();
    const f = formOf(() => {});
    const u = this.host.inch() ? 'inch' : 'mm';
    const put = (patch: Partial<SectionPick>): void => {
      this.host.put(patch);
      this.again();
    };
    const { lines } = this.panel;
    const lie = p.chuck === 'down' || p.chuck === 'up';
    const pick = (side: Side): HTMLElement => {
      const label = side === 'out' ? '바깥으로 읽을 선의 번호' : '안(구멍)으로 읽을 선의 번호';
      const el = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 2000, 'aria-label': label, value: numbersText(this.panel.at(p[side]).filter((n) => n)), disabled: !lines });
      el.addEventListener('change', () => put({ [side]: this.panel.named(el.value, 'any') }));
      const all = h('button', { class: 'btn small', type: 'button', disabled: !lines, 'aria-label': side === 'out' ? '모두 바깥으로' : '모두 안으로' }, '모두');
      all.addEventListener('click', () => put({ [side]: [...lines!.loops, ...lines!.open].map((l) => l.id) }));
      return h('div', { class: 'pl-cells' }, f.field(label, el), all);
    };
    const choose = <K extends 'chuck' | 'drawn' | 'at' | 'size'>(key: K, label: string, l: readonly (readonly [string, string])[]): HTMLElement => f.field(label, f.pick(label, p[key], [['', '고르십시오'], ...l], (x) => put({ [key]: x })));
    const num = (key: 'own' | 'stopOut' | 'stopIn', label: string, shown: string): HTMLElement => f.num(label, shown, p[key], ANY, (x) => put({ [key]: x }), '', key);
    const why = this.fault();
    this.card.hidden = !this.panel.name;
    this.card.replaceChildren(
      h('div', { class: 'cr-title' }, h('h4', {}, '단면 읽기')),
      h('p', { class: 'ce-note' }, '닫힌 단면 하나로 그렸으면 같은 번호를 바깥과 안에 함께 넣으십시오. 선을 그린 차례와 방향은 상관없습니다.'),
      f.row('읽을 선', h('span', {}, '읽을 선'), pick('out'), pick('in')),
      f.row(
        '축과 척',
        h('span', {}, '축과 척'),
        choose('chuck', '척이 있는 쪽', [['left', '도면의 왼쪽'], ['right', '도면의 오른쪽'], ['down', '도면의 아래'], ['up', '도면의 위']]),
        choose('drawn', '그린 단면', [['half', '반쪽 단면'], ['whole', '온 단면(축의 양쪽)']]),
        choose('at', '축의 자리', [['low', lie ? '고른 선의 왼쪽 끝' : '고른 선의 아래 끝'], ['high', lie ? '고른 선의 오른쪽 끝' : '고른 선의 위 끝'], ['mid', '고른 선의 한가운데'], ['own', '도면의 좌표로 넣기']]),
        p.at === 'own' ? num('own', lie ? '축이 놓인 도면의 X' : '축이 놓인 도면의 Y', `${lie ? '축이 놓인 도면의 X' : '축이 놓인 도면의 Y'}(${u})`) : null,
        choose('size', '세로 치수', [['rad', '실제 모양대로(축에서 겉까지가 반지름)'], ['dia', '늘여 그림(축에서 겉까지가 지름)']]),
      ),
      f.row('깎을 끝', h('span', {}, '깎을 끝'), this.host.two() ? null : num('stopOut', '바깥을 깎을 끝의 Z(비우면 모양의 끝)', '바깥 끝의 Z(비우면 모양의 끝)'), this.host.hole() === 'both' ? null : num('stopIn', '안을 깎을 끝의 Z(비우면 모양의 끝)', '안 끝의 Z(비우면 모양의 끝)')),
      h('p', { class: 'ce-note' }, this.host.hole() === 'both' ? '바깥은 나누는 자리까지, 구멍은 저마다의 바닥이나 구멍이 만나는 자리까지 깎습니다.' : this.host.two() ? '바깥은 나누는 자리까지 깎습니다. 안을 깎을 끝은 구멍을 내는 물림의 Z로 넣으십시오. 뚫린 구멍이면 모양의 끝보다 척 쪽으로 넣습니다.' : '끝의 Z를 모양의 끝보다 척 쪽으로 넣으면 끝의 지름 그대로 더 깎습니다. 부품을 잘라 낼 자리나 뚫린 구멍에 쓰십시오.'),
      ...(why ? [h('p', { class: 'ud-error' }, h('b', {}, '단면을 읽지 못했습니다.')), h('ul', { class: 'rs-why' }, ...why.map((x) => h('li', {}, x)))] : []),
      ...(this.got?.ok && !why ? this.found(this.got) : []),
    );
    if (kept) [...this.card.querySelectorAll<HTMLElement>('button, input, select')].find((e) => named(e) === kept)?.focus({ preventScroll: true });
  }
  /** 읽은 것: 그림 · 치수 · 깎지 않는 데 · 도면과 같다는 표시 */
  private found(s: Extract<Section, { ok: true }>): HTMLElement[] {
    const u = this.host.inch() ? 'inch' : 'mm';
    const size = s.bore === null ? `가장 굵은 지름 ⌀${this.len(s.most)}, 길이 ${this.len(s.length)}(${u})` : `가장 굵은 지름 ⌀${this.len(s.most)}, 길이 ${this.len(s.length)}, 앞면의 구멍 ⌀${this.len(s.bore)}(${u})`;
    const facts = this.facts;
    return [
      this.sketch(s),
      h('p', {}, h('span', {}, '읽은 단면'), ': ', h('b', {}, size)),
      ...(this.far?.ok && this.far.bore !== null ? [h('p', {}, h('span', {}, `둘째 물림의 앞면에서 열린 구멍 ⌀${this.len(this.far.bore)}(${u})`))] : []),
      ...this.sunk(s),
      sureOf(formOf(() => {}).check('이 치수와 그림이 도면과 같습니다', this.sure, (on) => {
        this.host.put({ sure: on ? facts : '' });
        this.host.changed();
      })),
    ];
  }
  /** 들어갔다 나오는 데 */
  private sunk(s: Extract<Section, { ok: true }>): HTMLElement[] {
    return (['out', 'in'] as const).flatMap((side) => {
      const l = s.form[side]?.dips ?? [];
      // 두 쪽에서 내는 구멍이면 반대쪽의 것일 수 있다
      if (!l.length || (side === 'in' && this.host.hole() === 'both')) return [];
      const some = [...l].sort((a, b) => b.t - a.t);
      const text = some.slice(0, 6).map((d) => `Z${this.len(d.from)} ~ Z${this.len(d.to)} (${this.len(d.t)})`).join(', ') + (l.length > 6 ? ' …' : '');
      return [h('p', {}, h('b', {}, side === 'out' ? '바깥에 들어갔다 나오는 데가 있습니다.' : '안에 들어갔다 나오는 데가 있습니다.'), ' ', h('span', {}, '깎는 가공에 날의 꼴(두 변의 각과 길이)을 넣으면 날이 닿지 않는 데까지 깎고, 비우면 그 위를 곧게 지납니다.'), ' ', h('span', {}, `자리와 깊이(반지름으로): ${text}`))];
    });
  }
  /** 읽은 선과, 그 가운데 깎을 모양. 앞면이 오른쪽이다 */
  private sketch(s: Extract<Section, { ok: true }>): HTMLElement {
    const svg = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, q] of Object.entries(at)) el.setAttribute(k, String(q));
      el.append(...c);
      return el;
    };
    const face = this.host.face()!;
    const [left, top] = [face - s.length, s.most / 2];
    const at = (z: number, r: number): string => `${z.toFixed(4)} ${(-r).toFixed(4)}`;
    const road = (l: readonly Edge[], up: 1 | -1): string => l.map((e) => `M${at(e.ax, up * e.ay)}${(e.r ? Array.from({ length: Math.max(2, Math.ceil(Math.abs(e.sweep) * 6)) }, (_, k, n = Math.max(2, Math.ceil(Math.abs(e.sweep) * 6))) => pointAt(e, (k + 1) / n)) : [[e.bx, e.by] as const]).map(([z, w]) => `L${at(z, up * w)}`).join('')}`).join('');
    const pad = Math.max(s.length, s.most) * 0.06;
    return h(
      'figure',
      { class: 'rm-plan', 'aria-label': '도면에서 읽은 단면' },
      svg(
        'svg',
        // 반쪽으로 읽은 것은 늘 축의 위쪽에 있다
        { viewBox: [left - pad, -top - pad, s.length + 2 * pad, (this.host.pick().drawn === 'whole' ? s.most : top) + 2 * pad].map((q) => q.toFixed(4)).join(' '), 'aria-hidden': 'true' },
        svg('path', { d: `M${at(left - pad, 0)}L${at(face + pad, 0)}`, class: 'rm-wall' }),
        svg('path', { d: road(s.lines, 1), class: 'cr-loose' }),
        svg('path', { d: `${road(s.form.out?.bare ?? [], 1)}${road(s.form.in?.bare ?? [], -1)}`, class: 'rm-wall cr-goal' }),
      ) as unknown as HTMLElement,
      h('figcaption', { class: 'ce-note' }, '왼쪽이 척, 오른쪽이 앞면입니다. 점선이 고른 선이고, 굵은 선이 읽은 겉입니다. 안의 모양도 축의 위쪽에 그렸습니다.'),
    );
  }
}
