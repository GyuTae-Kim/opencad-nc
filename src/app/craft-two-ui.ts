/**
 * 652차: 선반 짓기 상자의 「뒤집어 두 번 물려」 칸과 답 — 나누는 자리 · 무는 원통 · 조 · 둘째 앞면의 살을 사람이 넣고, 물림마다의 세팅을 말한다. 셈은 src/craft-two.ts, 가공 칸과 짓는 차례는 craft-turn-ui.ts다.
 *
 * - 앱이 짐작하는 값은 없다. 물릴 수 있는 원통과 셈한 남은 살은 보이기만 하고, 고르고 넣는 것은 사람이다.
 * - 무는 힘과 흔들림(동심)은 말하지 않는다.
 */
import type { TurnCraftJob, TurnSide } from '../craft-turn';
import { barrelsOf, type Barrel, type Held, type TwoAsk, type TwoFacts, type TwoLeft, type TwoReason, type TwoWhy } from '../craft-two';
import type { TurnForm } from '../craft-form';
import { SECTION_FAULT } from './craft-section-ui';
import { h } from './dom';
import { ANY, MONEY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
const KEYS = ['split', 'lap', 'face', 'rest', 'safe', 'deep', 'least', 'wide', 'high'] as const;
type Key = (typeof KEYS)[number];
export type FlipPick = Record<Key, Num> & { barrel: string; hole: '' | '1' | '2' | 'both'; /** 653차: 구멍이 만나는 자리(첫 물림의 Z) */ meet: Num; soft: '' | 'soft' | 'hard' };
export const flipIn = (v: unknown): FlipPick => {
  const o = plain(v) ? v : {};
  return { ...(Object.fromEntries(KEYS.map((k) => [k, finiteIn(o[k])])) as Record<Key, Num>), barrel: typeof o.barrel === 'string' ? o.barrel : '', hole: oneOf(o.hole, ['', '1', '2', 'both'], ''), meet: finiteIn(o.meet), soft: oneOf(o.soft, ['', 'soft', 'hard'], '') };
};
const NAMES: Record<Key, string> = { split: '나누는 자리의 Z(첫 물림)', lap: '첫 물림이 겹쳐 더 깎을 거리', face: '둘째 물림의 다 깎은 앞면 Z', rest: '둘째 앞면에 남은 살', safe: '둘째 물림에서 공구를 바꾸는 자리의 Z', deep: '멈춤쇠에서 조의 앞면까지', least: '무는 길이 ÷ 지름의 가장 작은 값', wide: '조의 너비', high: '조의 높이' };
export const SETUP = { 1: '첫 물림', 2: '둘째 물림' } as const;
const idOf = (b: Barrel): string => `${b.dia.toFixed(4)} ${b.from.toFixed(4)}`;

interface FlipHost {
  inch(): boolean;
  pick(): FlipPick;
  put(patch: Partial<FlipPick>): void;
  /** 도면에서 읽은 바깥(첫 물림의 Z)과, 안의 선을 골랐는가 */
  form(): TurnForm | null;
  bored(): boolean;
  /** 첫 물림의 글에서 셈한, 둘째 앞면에 남을 살(셈할 수 없으면 null). cut = 절단 자리에서 셈한 것(아니면 소재의 길이까지) */
  spare(): { rest: number; cut: boolean } | null;
  changed(): void;
}
export class FlipCard {
  readonly el = h('section', { class: 'cr-card pl-form', role: 'group', 'aria-label': '둘째 물림' });
  constructor(private readonly host: FlipHost) {
    this.draw();
  }
  private len(v: number): string {
    return fmtNum(v, this.host.inch() ? 4 : 3);
  }
  private barrels(): Barrel[] {
    const { split } = this.host.pick();
    return split === null ? [] : barrelsOf(this.host.form(), split);
  }
  /** 고른 원통(아직이거나 도면이 바뀌어 없으면 null) */
  barrel(): Barrel | null {
    const { barrel } = this.host.pick();
    return this.barrels().find((b) => idOf(b) === barrel) ?? null;
  }
  lacks(): string[] {
    const p = this.host.pick();
    return [...KEYS.flatMap((k) => (p[k] === null ? [NAMES[k]] : [])), ...(this.barrel() ? [] : ['무는 원통']), ...(p.soft ? [] : ['조의 종류']), ...(this.host.bored() && !p.hole ? ['구멍을 내는 물림'] : [])];
  }
  /** 셈에 넘길 것(빈 칸이 없을 때만) */
  ask(): Pick<TwoAsk, 'split' | 'lap' | 'hole' | 'meet' | 'grip'> & { face: number; rest: number; safe: number } {
    const p = this.host.pick();
    const n = (k: Key): number => p[k]!;
    return { split: n('split'), lap: n('lap'), hole: this.host.bored() ? (p.hole === 'both' ? 'both' : p.hole === '1' ? 1 : 2) : null, meet: p.hole === 'both' ? p.meet : null, grip: { ...this.barrel()!, deep: n('deep'), wide: n('wide'), high: n('high'), least: n('least') }, face: n('face'), rest: n('rest'), safe: n('safe') };
  }
  draw(): void {
    const named = (e: Element): string => e.getAttribute('aria-label') ?? e.textContent!;
    const kept = this.el.contains(document.activeElement) ? named(document.activeElement!) : null;
    const p = this.host.pick();
    const f = formOf(() => {});
    const u = this.host.inch() ? 'inch' : 'mm';
    const put = (patch: Partial<FlipPick>): void => {
      this.host.put(patch);
      this.draw();
      this.host.changed();
    };
    const num = (key: Key, shown: string, range: Parameters<typeof f.num>[3]): HTMLElement => f.num(NAMES[key], shown, p[key], range, (x) => put({ [key]: x }), '', key);
    const all = this.barrels();
    const spare = this.host.spare();
    const take = h('button', { class: 'btn small', type: 'button' }, '이 값으로 넣기');
    take.addEventListener('click', () => put({ rest: spare!.rest }));
    const where = (b: Barrel): string => `⌀${this.len(b.dia)}, Z${this.len(b.from)} ~ Z${this.len(b.to)}`;
    const form = this.host.form();
    const rows: (HTMLElement | null)[] = [
      h('div', { class: 'cr-title' }, h('h4', {}, '나누는 자리와 둘째 물림')),
      h('p', { class: 'ce-note' }, '첫 물림에서 나누는 자리까지 깎고, 부품을 돌려 다 깎은 원통을 물려 나머지를 깎습니다. 첫 앞면이 척 안의 멈춤쇠에 닿게 놓는 것으로 셈합니다.'),
      f.row('나누는 자리', h('span', {}, '나누는 자리'), num('split', '나누는 자리의 Z(첫 물림의 Z)', ANY), num('lap', `첫 물림이 겹쳐 더 깎을 거리(${u})`, MONEY)),
      form && p.split === null ? h('p', { class: 'ce-note' }, h('span', {}, '도면에 있는 곧은 원통'), ': ', h('span', { translate: 'no' }, barrelsOf(form, -Infinity).map(where).join(' · ') || '—')) : null,
      f.row(
        '무는 데',
        h('span', {}, '무는 데'),
        f.field('무는 원통', f.pick('무는 원통', all.some((b) => idOf(b) === p.barrel) ? p.barrel : '', [['', p.split === null ? '나누는 자리를 먼저 넣으십시오' : all.length ? '고르십시오' : '물릴 수 있는 곧은 원통이 없습니다'], ...all.map((b) => [idOf(b), where(b)] as const)], (barrel) => put({ barrel }))),
        num('deep', `멈춤쇠에서 조의 앞면까지(${u})`, SIZE),
        num('least', '무는 길이 ÷ 지름, 적어도', MONEY),
      ),
      f.row('조', h('span', {}, '조'), num('wide', `조의 너비(${u}, 축을 따라)`, SIZE), num('high', `조의 높이(${u}, 무는 면에서 바깥으로)`, SIZE), f.field('조의 종류', f.pick('조의 종류', p.soft, [['', '고르십시오'], ['soft', '부드러운 조'], ['hard', '굳은 조']], (soft) => put({ soft: soft as FlipPick['soft'] })))),
      f.row('둘째 앞면', h('span', {}, '둘째 앞면'), num('face', '다 깎은 앞면 Z(둘째 물림의 Z)', ANY), num('rest', `앞면에 남은 살(${u})`, MONEY), num('safe', '공구를 바꾸는 자리 Z(둘째 물림의 Z)', ANY)),
      spare && spare.rest !== p.rest && (spare.cut || p.rest === null || p.rest > spare.rest) ? h('p', { class: 'ce-note' }, h('span', {}, spare.cut ? `첫 물림의 절단 자리에서 셈한 남은 살은 ${this.len(spare.rest)}입니다.` : `소재의 길이에서 셈하면 ${this.len(spare.rest)}까지 남길 수 있습니다.`), ' ', take) : null,
      this.host.bored() ? f.row('구멍', h('span', {}, '구멍'), f.field('구멍을 내는 물림', f.pick('구멍을 내는 물림', p.hole, [['', '고르십시오'], ['1', '첫 물림에서'], ['2', '둘째 물림에서'], ['both', '두 물림에서 저마다']], (hole) => put({ hole: hole as FlipPick['hole'] }))), ...(p.hole === 'both' ? [f.num('구멍이 만나는 자리의 Z(첫 물림)', '구멍이 만나는 자리 Z(첫 물림의 Z. 막힌 두 구멍이면 비움)', p.meet, ANY, (x) => put({ meet: x }))] : [])) : null,
    ];
    this.el.replaceChildren(...rows.filter((e) => e !== null));
    if (kept) [...this.el.querySelectorAll<HTMLElement>('button, input, select')].find((e) => named(e) === kept)?.focus({ preventScroll: true });
  }
}

const REASON: Record<Exclude<TwoReason, 'section' | 'finish'>, (v: readonly string[]) => string> = {
  split: ([a, b, c]) => `나누는 자리(Z${a})가 부품의 안(Z${b} ~ Z${c})에 있지 않습니다.`,
  slope: ([a]) => `나누는 자리(Z${a})가 테이퍼나 원호의 한가운데입니다. 물릴 때 Z가 조금만 어긋나도 지름에 턱이 집니다. 곧은 원통이나 턱으로 옮기십시오.`,
  lap: ([a, b]) => `첫 물림이 겹쳐 더 깎을 거리(${a})가 정삭 날 끝의 반지름(${b})보다 짧습니다. 첫 글의 끝에 남는 둥근 살이 이음매의 턱이 됩니다.`,
  'bore-split': () => '두 물림에서 저마다 내는 구멍이 가운데에서 만납니다. 구멍이 만나는 자리의 Z를 넣으십시오.',
  'bore-blind': ([a, b, c]) => `두 구멍이 첫 물림의 Z${b}와(과) Z${c}에서 막혀 있습니다. 구멍이 만나는 자리(Z${a})를 비우십시오.`,
  'bore-at': ([a, b, c]) => `구멍이 만나는 자리(Z${a})가 부품의 안(Z${b} ~ Z${c})에 있지 않습니다.`,
  'bore-slope': ([a]) => `구멍이 만나는 자리(Z${a})가 테이퍼나 원호의 한가운데입니다. 물릴 때 Z가 조금만 어긋나도 구멍에 턱이 집니다. 곧은 데나 턱으로 옮기십시오.`,
  'bore-lap': ([a, b]) => `첫 물림이 겹쳐 더 깎을 거리(${a})가 안지름 정삭 날 끝의 반지름(${b})보다 짧습니다. 구멍이 만나는 데에 둥근 살이 남습니다.`,
  deep: ([a, b]) => `멈춤쇠에서 조의 앞면까지(${a})가 부품의 길이(${b})보다 깁니다.`,
  'rest-part': ([a, b]) => `앞면에 남은 살(${a})이 첫 물림의 절단 자리에서 셈한 것(${b})과 다릅니다. 둘째의 첫 앞면 깎기가 허공을 지나거나 한 번에 깊이 들어갑니다.`,
  'rest-long': ([a, b]) => `앞면에 살을 ${a} 남기기에는 소재가 짧습니다. ${b}까지 남길 수 있습니다.`,
  'hold-none': ([a, b, c, d]) => `조가 무는 원통에 닿지 않습니다. 조가 덮는 데는 첫 물림의 Z${a} ~ Z${b}, 고른 원통은 Z${c} ~ Z${d}입니다.`,
  'hold-big': ([a, b, c]) => `조가 덮는 데에 더 굵은 데가 있어 물리지 않습니다: 첫 물림의 Z${a}에서 ⌀${b}, 무는 원통은 ⌀${c}입니다.`,
  'hold-thread': ([a, b, c, d]) => `조가 나사(Z${a} ~ Z${b})를 물게 됩니다. 조가 덮는 데는 첫 물림의 Z${c} ~ Z${d}입니다.`,
  'hold-short': ([a, b, c, d]) => `무는 길이(${a})가 지름(${b})의 ${c}배라 넣은 값(${d}배)보다 짧습니다.`,
};
const SIDES: Record<TurnSide, string> = { out: '바깥 모양', in: '안 모양' };
const WAYS: Record<TwoLeft['way'], string> = { front: '같은 각의 날이 앞을 향하면 깎을 수 있는 데(홀더가 척 쪽의 턱에 닿는지는 그 날로 지어 봐야 압니다)', other: '나누는 자리를 옮겨 다른 물림에서 깎을 데', more: '뒷날의 각이 더 크거나 더 긴 날, 또는 「바깥 홈」으로 깎을 데', shape: '날의 꼴을 넣거나 「바깥 홈」으로 깎을 데', hole: '안에 덜 깎인 데. 드릴과 안을 깎을 끝의 깊이를 확인하십시오' };
type Len = (x: number) => string;
export function whyRows(whys: readonly TwoWhy[], len: Len): (Node | string)[][] {
  return whys.map((w) => {
    const at = w.at.map(len);
    const text = w.text === 'section' ? SECTION_FAULT[w.fault!](at) : w.text === 'finish' ? (w.side === 'in' ? '안지름 정삭이 없어 다 깎은 부품이 되지 않습니다.' : '바깥 정삭이 없어 다 깎은 부품이 되지 않습니다.') : REASON[w.text](at);
    return [...(w.setup ? [h('b', {}, SETUP[w.setup]), ': '] : []), ...(w.text === 'section' ? [h('b', {}, SIDES[w.side!]), ': '] : []), h('span', {}, text)];
  });
}
/** 다 깎이지 않는 데: 자리와 두께, 어느 물림의 어느 쪽 날이면 되는가 */
export const leftRows = (l: readonly TwoLeft[], len: Len): (Node | string)[][] => l.slice(0, 12).map((q) => [h('b', {}, SETUP[q.setup]), ': ', h('span', { translate: 'no' }, `Z${len(q.from)} ~ Z${len(q.to)} (${len(q.t)})`), ' — ', h('span', {}, q.way === 'other' && q.move !== null ? `나누는 자리를 첫 물림의 Z${len(q.move)}(으)로 옮기면 다른 물림에서 깎입니다.` : WAYS[q.way])]);

interface Sheet2 {
  one: TurnCraftJob;
  two: TurnCraftJob;
  held: Held;
  facts: TwoFacts;
  soft: boolean;
  len: Len;
}
/** 물림마다의 세팅: 무엇을 어디에 물리고 원점을 어디에 잡는가 */
export function sheetOf({ one, two, held, soft, len }: Sheet2): Record<1 | 2, string[]> {
  const { stock: s, face } = one;
  const jaw = s.front - s.length + s.grip;
  const through = two.parts.reduce((z, p) => (p.kind === 'drill' ? Math.min(z, p.z) : z), Infinity);
  return {
    1: [
      `소재 ⌀${len(s.outer)}, 길이 ${len(s.length)}. 조에 ${len(s.grip)} 물려 ${len(s.length - s.grip)} 나오게 놓습니다.`,
      `원점(Z0)은 조의 앞면에서 ${len(-jaw)} 앞, 소재의 앞면에서 ${len(s.front)} 안쪽입니다. 다 깎은 앞면은 Z${len(face)}입니다.`,
      ...(held.saw === null ? [] : [`깎은 뒤 Z${len(held.saw)}에서 잘라, 둘째 물림의 소재를 온 길이 ${len(two.stock.length)}(으)로 만드십시오.`]),
    ],
    2: [
      `부품을 돌려 ⌀${len(held.dia)}의 원통을 뭅니다. 조에 닿는 길이 ${len(held.long)}(지름의 ${fmtNum(held.long / held.dia, 2)}배).`,
      soft ? `부드러운 조를 ⌀${len(held.dia)}, 깊이 ${len(Math.min(two.stock.grip, held.wide))}(으)로 깎아 쓰십시오.` : '굳은 조는 다 깎은 면에 자국을 남깁니다. 자국이 나도 되는 면인지 확인하십시오.',
      `다 깎은 첫 앞면을 조의 앞면에서 ${len(two.stock.grip)} 안쪽의 멈춤쇠에 대십시오. 조에서 나온 길이는 ${len(two.stock.length - two.stock.grip)}입니다.`,
      `원점(Z0)은 멈춤쇠에서 ${len(-held.stop)}, 조의 앞면에서 ${len(-held.jaw)} 앞입니다. 봉의 길이가 아니라 다 깎은 길이에서 잰 자리입니다.`,
      `앞면에 남은 살 ${len(two.stock.front - two.face)}, 다 깎은 앞면은 Z${len(two.face)}입니다.`,
      ...(held.behind > held.dia + 1e-6 ? [`조보다 안쪽에 ⌀${len(held.behind)}인 데가 들어갑니다. 척의 안에 그만한 자리가 있는지 확인하십시오.`] : []),
      ...(through < held.stop ? [`드릴이 부품의 저쪽 끝을 ${len(held.stop - through)} 지나갑니다. 멈춤쇠와 척의 안이 거기까지 비어 있는지 확인하십시오.`] : []),
    ],
  };
}
/** 두 글에 함께 드는 알아 둘 것 */
export function flipNotes({ one, two, held, facts, len }: Sheet2): string[] {
  const cut = one.parts.some((p) => p.kind === 'part');
  return [
    `이음매의 곁에서 도면과 가장 크게 다른 것은 반지름으로 ${len(facts.seam)}입니다. 두 글의 길만 견준 것이고, 물릴 때의 어긋남과 공구 보정의 차이는 들어 있지 않습니다.`,
    '무는 힘과 흔들림(동심)은 셈하지 않았습니다. 둘째 물림 뒤에 두 쪽의 흔들림을 재십시오.',
    ...(cut ? [two.parts[0]?.kind === 'face' ? '절단한 면의 가운데에 꼭지가 남을 수 있습니다. 둘째 물림의 첫 앞면 깎기가 걷지만, 남은 살보다 높으면 먼저 떼어 내십시오.' : '절단한 면의 가운데에 꼭지가 남을 수 있습니다. 둘째 물림의 첫 급속이 지나는 자리에 꼭지가 없는지 먼저 확인하십시오.'] : []),
    ...(facts.wall ? [`가장 얇은 벽은 둘째 물림의 Z${len(facts.wall.z)}에서 ${len(facts.wall.t)}입니다.`] : []),
    ...(facts.held === null ? [] : [held.wall === null ? `물릴 때는 구멍이 없지만, 둘째 물림 뒤에는 조가 무는 데의 벽이 ${len(facts.held)}입니다.` : `조가 무는 데의 벽은 물릴 때 ${len(held.wall)}, 둘째 물림 뒤에 ${len(facts.held)}입니다.`]),
    ...(facts.mate === null ? [] : [`구멍이 만나는 데의 곁에서 도면과 가장 크게 다른 것은 반지름으로 ${len(facts.mate)}입니다. 두 구멍은 물릴 때의 흔들림만큼 더 어긋납니다.`]),
    ...(facts.web === null ? [] : [`막힌 두 구멍의 바닥과 바닥 사이에 남는 살은 축 위에서 ${len(facts.web)}입니다.`]),
    ...(facts.tip ? ['구멍의 바닥에서 드릴이 지난 데는 드릴의 끝 모양 그대로라 도면과 견주지 않았습니다.'] : []),
    ...(one.form?.in || two.form?.in || ![...one.parts, ...two.parts].some((p) => p.kind === 'drill' || p.side === 'in') ? [] : ['안(구멍)의 선을 고르지 않아 구멍은 도면과 견주지 않았습니다.']),
  ];
}
/** 세팅 글(저장할 것) */
export const sheetText = (lines: Record<1 | 2, string[]>, notes: readonly string[], tr: (t: string) => string): string => [...([1, 2] as const).flatMap((k) => [tr(SETUP[k]), ...lines[k].map((t) => `- ${tr(t)}`), '']), ...notes.map((t) => `- ${tr(t)}`), ''].join('\r\n');
