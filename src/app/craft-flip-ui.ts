/**
 * 654차: 밀링 짓기 상자의 「뒤집어 두 번 물려」 칸과 답 — 뒤집는 축 · 새 영점 · 완성 두께 · 물림마다의 바이스를 사람이 넣고, 물림마다의 세팅을 말한다. 셈은 src/craft-flip.ts, 가공 칸과 짓는 차례는 craft-ui.ts다.
 *
 * - 앱이 짐작하는 값은 없다. 셈으로 나오는 높이는 보이기만 한다.
 * - 세팅의 줄은 조각들의 이어 붙임이다: 조각마다 따로 옮겨야 다른 언어에서 한국어가 남지 않는다.
 * - 무는 힘 · 휨 · 뒤틀림은 말하지 않는다.
 */
import { drawn, drills, follows, holesOf, stockShape, threadSpots, type CraftJob, type CraftPart } from '../craft';
import { flipped, type FlipAsk, type FlipFacts, type FlipPlan, type FlipReason, type FlipWhy, type Hold, type HoldFacts, type Side3 } from '../craft-flip';
import { grooveAt, layLetters } from '../craft-letter';
import { slotRim, slotRims, slotWidth } from '../craft-slot';
import { shapeEdges } from '../craft-loose';
import { arcEdge, pointAt, type Edge } from '../rest-curve';
import { SETUP } from './craft-two-ui';
import { h } from './dom';
import { ANY, MONEY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
const NUMS = ['thick', 'safe', 'grip1', 'grip2', 'under1', 'under2'] as const;
type NumKey = (typeof NUMS)[number];
type Way = '' | Hold['way'];
export type FlipPick = Record<NumKey, Num> & { axis: '' | 'x' | 'y'; zx: '' | '-1' | '0' | '1'; zy: '' | '-1' | '0' | '1'; on: FlipAsk['on']; level: '' | FlipAsk['level']; way1: Way; way2: Way };
export const flipIn = (v: unknown): FlipPick => {
  const o = plain(v) ? v : {};
  const way = (x: unknown): Way => oneOf(x, ['', 'x', 'y', 'none'], '');
  return { ...(Object.fromEntries(NUMS.map((k) => [k, finiteIn(o[k])])) as Record<NumKey, Num>), axis: oneOf(o.axis, ['', 'x', 'y'], ''), zx: oneOf(o.zx, ['', '-1', '0', '1'], ''), zy: oneOf(o.zy, ['', '-1', '0', '1'], ''), on: oneOf(o.on, ['stock', 'outline'], 'stock'), level: oneOf(o.level, ['', 'rest', 'done', 'raw'], ''), way1: way(o.way1), way2: way(o.way2) };
};
const NAMES: Record<NumKey, string> = { thick: '완성 두께', safe: '둘째 물림의 안전 높이', grip1: '첫 물림에서 받침부터 조의 윗면까지', grip2: '둘째 물림에서 받침부터 조의 윗면까지', under1: '첫 물림에서 받침 밑에 비어 있는 높이', under2: '둘째 물림에서 받침 밑에 비어 있는 높이' };
const VISE = { 1: '첫 물림의 바이스', 2: '둘째 물림의 바이스' } as const;
const WAYS: readonly (readonly [Way, string])[] = [['', '고르십시오'], ['x', '왼쪽과 오른쪽 옆'], ['y', '앞과 뒤 옆'], ['none', '바이스로 물지 않음']];

interface FlipHost {
  inch(): boolean;
  pick(): FlipPick;
  put(patch: Partial<FlipPick>): void;
  /** 첫 물림에서 다 깎은 윗면에서 소재의 바닥까지(모르면 null) */
  deep(): Num;
  changed(): void;
}
export class FlipCard {
  readonly el = h('section', { class: 'cr-card pl-form', role: 'group', 'aria-label': '뒤집기와 둘째 물림' });
  constructor(private readonly host: FlipHost) {
    this.draw();
  }
  lacks(): string[] {
    const p = this.host.pick();
    return [...(p.axis ? [] : ['뒤집는 쪽']), ...(p.zx ? [] : ['X0의 자리']), ...(p.zy ? [] : ['Y0의 자리']), ...(p.level ? [] : ['Z0의 자리']), ...(['thick', 'safe'] as const).flatMap((k) => (p[k] === null ? [NAMES[k]] : [])), ...([1, 2] as const).flatMap((n) => [...(p[`way${n}`] ? [] : [n === 1 ? '첫 물림에서 무는 데' : '둘째 물림에서 무는 데']), ...(p[`way${n}`] !== 'none' && p[`grip${n}`] === null ? [NAMES[`grip${n}`]] : []), ...(p[`under${n}`] === null ? [NAMES[`under${n}`]] : [])])];
  }
  /** 셈에 넘길 것(빈 칸이 없을 때만) */
  ask(): Omit<FlipAsk, 'first'> {
    const p = this.host.pick();
    const hold = (n: 1 | 2): Hold => ({ way: p[`way${n}`] as Hold['way'], grip: p[`grip${n}`] ?? 0, under: p[`under${n}`]! });
    return { axis: p.axis as 'x' | 'y', zero: [Number(p.zx) as Side3, Number(p.zy) as Side3], on: p.on, level: p.level as FlipAsk['level'], thick: p.thick!, safe: p.safe!, hold: { 1: hold(1), 2: hold(2) } };
  }
  draw(): void {
    const named = (e: Element): string => e.getAttribute('aria-label') ?? e.textContent!;
    const kept = this.el.contains(document.activeElement) ? named(document.activeElement!) : null;
    const p = this.host.pick();
    const f = formOf(() => {});
    const u = this.host.inch() ? 'inch' : 'mm';
    const len = (v: number): string => fmtNum(v, this.host.inch() ? 4 : 3);
    const put = (patch: Partial<FlipPick>): void => {
      this.host.put(patch);
      this.draw();
      this.host.changed();
    };
    const num = (key: NumKey, shown: string, range: Parameters<typeof f.num>[3]): HTMLElement => f.num(NAMES[key], shown, p[key], range, (x) => put({ [key]: x }), '', key);
    const pick = <K extends 'axis' | 'zx' | 'zy' | 'on' | 'level' | 'way1' | 'way2'>(key: K, label: string, options: readonly (readonly [string, string])[]): HTMLElement => f.field(label, f.pick(label, p[key], options, (x) => put({ [key]: x } as Partial<FlipPick>)));
    const deep = this.host.deep();
    const low = p.thick === null || deep === null || !p.level ? null : p.level === 'rest' ? 0 : p.level === 'done' ? -p.thick : -deep;
    const hold = (n: 1 | 2): HTMLElement => f.row(VISE[n], h('span', {}, VISE[n]), pick(`way${n}`, n === 1 ? '첫 물림에서 무는 데' : '둘째 물림에서 무는 데', WAYS), p[`way${n}`] === 'none' ? null : num(`grip${n}`, `받침부터 조의 윗면까지(${u})`, SIZE), num(`under${n}`, `받침 밑에 비어 있는 높이(평행대의 높이, ${u})`, MONEY));
    const rows: (HTMLElement | null)[] = [
      h('div', { class: 'cr-title' }, h('h4', {}, '뒤집기와 둘째 물림')),
      h('p', { class: 'ce-note' }, '앞면을 깎은 부품을 넘겨 다 깎은 윗면을 받침에 붙이고 뒷면을 깎습니다. 왼쪽과 오른쪽, 앞과 뒤는 넘겨 물린 뒤에 본 것입니다.'),
      f.row('뒤집는 쪽', h('span', {}, '뒤집는 쪽'), pick('axis', '뒤집는 쪽', [['', '고르십시오'], ['x', 'X 둘레(앞뒤로 넘김: 왼쪽은 그대로)'], ['y', 'Y 둘레(옆으로 넘김: 앞은 그대로)']])),
      f.row('새 영점', h('span', {}, '새 영점'), pick('on', '영점을 댈 데', [['stock', '소재의 옆'], ['outline', '첫 물림에서 깎은 바깥 둘레']]), pick('zx', 'X0의 자리', [['', '고르십시오'], ['-1', '왼쪽 옆'], ['0', '가운데'], ['1', '오른쪽 옆']]), pick('zy', 'Y0의 자리', [['', '고르십시오'], ['-1', '앞쪽 옆'], ['0', '가운데'], ['1', '뒤쪽 옆']]), pick('level', 'Z0의 자리', [['', '고르십시오'], ['rest', '받침의 윗면'], ['done', '완성된 뒷면'], ['raw', '깎기 전의 뒷면']])),
      f.row('두께와 높이', h('span', {}, '두께와 높이'), num('thick', `완성 두께(${u})`, SIZE), num('safe', '안전 높이 Z(둘째 물림의 Z)', ANY)),
      low === null ? null : h('p', { class: 'ce-note' }, `둘째 물림의 Z로 받침의 윗면은 Z${len(low)}, 완성된 뒷면은 Z${len(low + p.thick!)}, 깎기 전의 뒷면은 Z${len(low + deep!)}입니다.`),
      hold(1),
      hold(2),
    ];
    this.el.replaceChildren(...rows.filter((e) => e !== null));
    if (kept) [...this.el.querySelectorAll<HTMLElement>('button, input, select')].find((e) => named(e) === kept)?.focus({ preventScroll: true });
  }
}

type Len = (x: number) => string;
const REASON: Record<FlipReason, (v: readonly string[]) => string> = {
  thin: ([a, b]) => `완성 두께(${a})가 첫 물림 뒤에 남는 두께(${b})보다 두껍습니다.`,
  face: ([a, b]) => `뒷면에 살이 ${b} 남아 있습니다. 둘째 물림에 「윗면 깎기」를 더하고 남길 높이를 Z${a}(으)로 넣으십시오.`,
  thick: ([a, b]) => `윗면 깎기의 높이(Z${a})가 완성 두께에서 셈한 뒷면(Z${b})과 다릅니다.`,
  'seat-none': () => '첫 물림에서 깎은 바깥 둘레가 없습니다. 영점을 소재의 옆에 대십시오.',
  'seat-hidden': ([a]) => `첫 물림에서 바깥 둘레를 소재의 바닥보다 ${a} 위까지만 깎아, 넘기면 남은 소재가 그 옆을 위에서 가립니다. 영점을 소재의 옆에 대십시오.`,
  pieces: ([a]) => `첫 물림에서 바깥 둘레 ${a}개를 끝까지 잘라 조각이 여럿입니다. 둘째 물림에서는 한 조각만 물 수 있습니다.`,
  step: ([a, b]) => `조의 윗면까지(${a})가 첫 물림에서 깎은 옆의 높이(${b})보다 높아, 그 위에 남은 소재의 턱을 물게 됩니다. 조를 낮추거나 첫 물림에서 더 깊이 깎으십시오.`,
  flat: () => '조가 무는 두 옆에 마주 보는 곧은 데가 없습니다. 다른 옆을 물거나, 바이스로 물지 않는 것으로 넣으십시오.',
  bare: () => '조가 무는 자리에 살이 없습니다. 첫 물림에서 깎아 낸 데이거나, 조의 폭과 가운데가 부품을 비켜나 있습니다. 조의 자리를 옮기거나 다른 옆을 무십시오.',
  grip: ([a, b]) => `조의 윗면까지(${a})가 물린 부품의 높이(${b})보다 높습니다.`,
  jaw: ([a, b, c, d]) => `X${a} Y${b}에서 공구의 끝(Z${c})이 조의 윗면(Z${d})보다 낮게 조의 쪽으로 나갑니다. 조를 낮추거나 다른 옆을 물거나, 그 가공을 다른 물림에서 하십시오.`,
  'jaw-safe': ([a, b]) => `안전 높이(Z${a})가 조의 윗면(Z${b})보다 높지 않습니다.`,
  under: ([a, b]) => `공구의 끝이 받침보다 ${a} 아래로 나가는데, 그 밑에는 ${b}만 비어 있습니다.`,
  axis: ([a, b, c]) => `첫 물림의 X${a} Y${b}에 파는 자리의 축에 첫 물림에서 뚫은 구멍이 없습니다. 가장 가까운 구멍까지 ${c}입니다.`,
  open: ([a, b]) => `막힌 구멍인데 반대쪽에서 깎은 데로 뚫립니다(첫 물림의 X${a} Y${b}).`,
  rest: ([a, b]) => `첫 글로 깎아 보니 가장 높은 면이 Z${a}입니다. 받침에 닿을 면은 Z${b}여야 합니다.`,
  over: ([a, b, c, d]) => `첫 물림의 X${a} Y${b}에서 넣은 모양보다 깊이 깎입니다: Z${c}, 넣은 모양은 Z${d}입니다.`,
  left: ([a, b, c, d]) => `첫 물림의 X${a} Y${b}에서 살이 남습니다: Z${c}, 넣은 모양은 Z${d}입니다.`,
  pilot: ([a, b, c, d]) => `첫 물림의 X${a} Y${b}에 내는 나사의 밑구멍은 지름이 ${d}여야 하는데, 첫 물림에서 뚫은 구멍은 ${c}입니다.`,
  'pilot-point': ([a, b, c, d]) => `첫 물림의 X${a} Y${b}에서 뚫은 구멍의 온 지름이 Z${c}에서 끝나 뒷면(Z${d})까지 가지 않습니다. 나사의 입구에 드릴의 뾰족한 데가 남습니다. 첫 물림에서 더 깊이 뚫으십시오.`,
  'thread-meet': ([a, b, c, d]) => `첫 물림의 X${a} Y${b}에서 앞면의 나사(Z${c}까지)와 뒷면의 나사(Z${d}까지)가 만납니다. 두 나사의 산은 이어지지 않아 서로 끊습니다. 나사를 얕게 하거나, 한쪽에서 끝까지 내십시오.`,
  'letter-off': ([x, y]) => `글자가 잘라 낸 부품의 밖으로 나갑니다(첫 물림의 X${x} Y${y}). 자리를 옮기십시오.`,
  'boss-made': () => '첫 물림에서 깎은 기둥에 둘째 물림에서 바깥 나사를 내는 것은 짓지 않습니다. 기둥을 깎는 물림에서 나사까지 내십시오.',
  done: ([a, b]) => `두 글을 다 깎은 두께가 ${a}(으)로, 완성 두께(${b})와 다릅니다.`,
};
/** name = 가공의 이름(몇째 물림의 몇 번) */
export const flipWhyRows = (whys: readonly FlipWhy[], len: Len, name: (setup: 1 | 2, part: number) => Node): (Node | string)[][] => whys.map((w) => [...(!w.setup ? [] : w.part < 0 ? [h('b', {}, SETUP[w.setup]), ': '] : [name(w.setup, w.part), ': ']), h('span', {}, REASON[w.text](w.at.map((v) => (w.text === 'pieces' ? fmtInt(v) : Number.isFinite(v) ? len(v) : '—'))))]);

/** 이어 붙일 조각들 */
type Line = readonly string[];
interface FlipSheet {
  plan: FlipPlan;
  one: CraftJob;
  two: CraftJob;
  hold: Record<1 | 2, HoldFacts>;
  /** 물림마다 넣은 클램프의 수 */
  clamps: Record<1 | 2, number>;
  len: Len;
}
/** 물림마다의 세팅: 어느 쪽으로 넘겨, 어디를 물고, 영점을 어디에 잡는가 */
export function flipLines({ plan, one, hold, clamps, len }: FlipSheet): Record<1 | 2, Line[]> {
  const { ask, seat, at, rest, deep } = plan;
  const { stock: s, origin } = one;
  const low = plan.stock.stock.bottom;
  const held = (n: 1 | 2): Line[] => {
    const { way, grip } = ask.hold[n];
    const q = hold[n];
    return [
      way === 'none' ? [clamps[n] ? '바이스로 물지 않는 것으로 넣었습니다. 공구가 넣은 클램프에 닿는지 봤고, 밑판에 닿는지는 보지 않았습니다.' : '바이스로 물지 않는 것으로 넣었습니다. 공구가 붙임쇠나 밑판에 닿는지는 보지 않았습니다.'] : [way === 'x' ? '바이스로 왼쪽과 오른쪽 옆을 뭅니다.' : '바이스로 앞과 뒤 옆을 뭅니다.', ' ', `조의 윗면은 받침에서 ${len(grip)} 위(Z${len(q.jaw)})입니다.`],
      ...(way === 'none' || n === 1 ? [] : [[q.cut ? '무는 옆은 첫 물림에서 깎은 면입니다. 굳은 조는 자국을 남깁니다.' : '무는 옆은 깎지 않은 소재의 옆입니다.', ' ', `조에 마주 닿는 곧은 길이는 ${len(q.long)}, 닿는 높이는 가장 낮은 데가 ${len(q.high)}입니다.`]]),
      ...(q.weak ? [[`조가 무는 벽의 뒤에 첫 물림에서 깎은 데가 있습니다. 조의 가운데 높이에서 가장 얇은 벽은 ${len(Math.floor(q.weak.t * 100) / 100)}쯤입니다(첫 물림의 X${len(q.weak.x)} Y${len(q.weak.y)}). 세게 물면 벽이 휘거나 눌립니다.`]] : []),
      ...(q.over === null ? [] : [[`조의 바깥 위를 지나는 공구의 끝은 가장 낮은 데가 조에서 ${len(q.over)} 위입니다.`]]),
      ...(q.below > 1e-9 ? [[`공구의 끝이 받침보다 ${len(q.below)} 아래까지 나갑니다. 그 자리의 밑에 평행대가 놓이지 않게 하십시오.`]] : []),
    ];
  };
  const mine = origin === 'corner' ? -1 : 0;
  /** 소재의 크기가 넣은 값과 다를 때 두 면이 어긋나는 몫: 첫 영점과 둘째 영점이 같은 옆이면 0 */
  const slip = ask.on === 'outline' ? [0, 0] : seat.map((v) => Math.abs(v - mine) / 2);
  const X: Record<Side3, string> = { [-1]: ask.on === 'stock' ? '넘긴 뒤 소재의 왼쪽 옆' : '넘긴 뒤 깎은 둘레의 왼쪽 옆', 0: ask.on === 'stock' ? '소재의 가로 가운데' : '깎은 둘레의 가로 가운데', 1: ask.on === 'stock' ? '넘긴 뒤 소재의 오른쪽 옆' : '넘긴 뒤 깎은 둘레의 오른쪽 옆' };
  const Y: Record<Side3, string> = { [-1]: ask.on === 'stock' ? '넘긴 뒤 소재의 앞쪽 옆' : '넘긴 뒤 깎은 둘레의 앞쪽 옆', 0: ask.on === 'stock' ? '소재의 세로 가운데' : '깎은 둘레의 세로 가운데', 1: ask.on === 'stock' ? '넘긴 뒤 소재의 뒤쪽 옆' : '넘긴 뒤 깎은 둘레의 뒤쪽 옆' };
  return {
    1: [
      [`소재 ${len(s.x)} × ${len(s.y)} × ${len(s.top - s.bottom)}.`, ' ', origin === 'corner' ? 'X0 Y0은 소재의 왼쪽 앞 귀입니다.' : 'X0 Y0은 소재의 가운데입니다.', ' ', `소재의 윗면은 Z${len(s.top)}, 다 깎은 윗면은 Z${len(rest)}입니다.`],
      ...held(1),
    ],
    2: [
      [ask.axis === 'x' ? '부품을 X 둘레로 넘깁니다. 왼쪽은 그대로 왼쪽이고, 앞에 있던 옆이 뒤로 갑니다.' : '부품을 Y 둘레로 넘깁니다. 앞은 그대로 앞이고, 왼쪽에 있던 옆이 오른쪽으로 갑니다.'],
      ['첫 물림에서 다 깎은 윗면을 받침에 붙입니다. 칩과 거스러미를 닦고, 들뜨지 않았는지 확인하십시오.'],
      ['X0', ': ', X[ask.zero[0]], ' — ', `첫 물림에서 X${len(at[0])} 자리`],
      ['Y0', ': ', Y[ask.zero[1]], ' — ', `첫 물림에서 Y${len(at[1])} 자리`],
      ['Z0', ': ', ask.level === 'rest' ? '받침의 윗면' : ask.level === 'done' ? '완성된 뒷면' : '깎기 전의 뒷면', ' — ', `받침의 윗면은 Z${len(low)}, 완성된 뒷면은 Z${len(low + ask.thick)}, 깎기 전의 뒷면은 Z${len(low + deep)}입니다.`],
      // 뒷면에 걷을 살이 없으면 완성된 뒷면이 곧 지금의 뒷면이다
      ...(ask.level === 'rest' ? [] : [[ask.level === 'done' && deep > ask.thick + 1e-9 ? '완성된 뒷면은 아직 살 속에 있습니다. 받침의 윗면에서 완성 두께만큼 위로 재어 Z0을 맞추십시오.' : `깎기 전의 뒷면에서 Z0을 맞추면 소재 두께의 오차가 그대로 완성 두께에 듭니다. 물린 부품의 높이가 ${len(deep)}인지 재십시오.`]]),
      ...(slip[0] ? [[slip[0] === 1 ? `첫 물림의 X0과 반대쪽 옆에서 X0을 잡습니다. 소재의 가로가 ${len(s.x)}와(과) 다르면 그 차이만큼 앞뒤가 어긋납니다.` : `첫 물림의 X0과 다른 데에서 X0을 잡습니다. 소재의 가로가 ${len(s.x)}와(과) 다르면 그 차이의 반만큼 앞뒤가 어긋납니다.`, ' ', '같은 옆에서 잡으면 이 오차가 들지 않습니다.']] : []),
      ...(slip[1] ? [[slip[1] === 1 ? `첫 물림의 Y0과 반대쪽 옆에서 Y0을 잡습니다. 소재의 세로가 ${len(s.y)}와(과) 다르면 그 차이만큼 앞뒤가 어긋납니다.` : `첫 물림의 Y0과 다른 데에서 Y0을 잡습니다. 소재의 세로가 ${len(s.y)}와(과) 다르면 그 차이의 반만큼 앞뒤가 어긋납니다.`, ' ', '같은 옆에서 잡으면 이 오차가 들지 않습니다.']] : []),
      ...held(2),
    ],
  };
}
/** 무엇보다 먼저 말할 것. no = 가공이 화면의 몇 번 칸인가 */
export const flipAlarms = (facts: FlipFacts, len: Len, no: (setup: 1 | 2, part: number) => string): string[] => [
  ...facts.meets.slice(0, 6).map((q) => (q.two < 0 ? `첫 물림 ${no(1, q.one)}번 가공이 깎은 데는 뒷면을 걷고 나면 뚫립니다(첫 물림의 X${len(q.x)} Y${len(q.y)}). 도면이 그런지 확인하십시오.` : `첫 물림 ${no(1, q.one)}번과 둘째 물림 ${no(2, q.two)}번 가공이 깎은 데가 이어져 뚫립니다(첫 물림의 X${len(q.x)} Y${len(q.y)}). 도면이 그런지 확인하십시오.`)),
  ...(facts.pieces > 1 ? [`두 번 깎고 나면 ${fmtInt(facts.pieces)}조각으로 나뉩니다. 조가 물지 않은 조각은 날에 걸려 튈 수 있습니다. 붙임살을 두거나 나누는 가공을 다른 물림으로 옮기십시오.`] : []),
];
/** 두 글에 함께 드는 알아 둘 것 */
export const flipNotes = (facts: FlipFacts, len: Len, no: (setup: 1 | 2, part: number) => string): string[] => [
  `두 글로 깎은 앞뒤의 높이를 부품을 돌려 놓은 자리에서 ${fmtInt(facts.spots)}곳 견줬고, 넣은 모양과 가장 크게 다른 것은 ${len(facts.off)}입니다.`,
  '영점을 댄 오차는 앞뒤가 어긋나는 만큼 그대로 듭니다. 무는 힘과 휨, 부품의 뒤틀림은 셈하지 않았습니다.',
  ...facts.thin.flatMap((q) => [
    q.two < 0
      ? `앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 ${len(q.t)}입니다. 첫 물림 ${no(1, q.one)}번 가공의 바닥에서 완성된 뒷면까지이고, 자리는 첫 물림의 X${len(q.x)} Y${len(q.y)}입니다.`
      : q.one < 0
        ? `앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 ${len(q.t)}입니다. 둘째 물림 ${no(2, q.two)}번 가공의 바닥에서 첫 물림의 다 깎은 윗면까지이고, 자리는 첫 물림의 X${len(q.x)} Y${len(q.y)}입니다.`
        : q.wall
          ? `앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 ${len(q.t)}입니다. 첫 물림 ${no(1, q.one)}번과 둘째 물림 ${no(2, q.two)}번 가공 사이의 벽이고, 자리는 첫 물림의 X${len(q.x)} Y${len(q.y)}입니다.`
          : `앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 ${len(q.t)}입니다. 첫 물림 ${no(1, q.one)}번과 둘째 물림 ${no(2, q.two)}번 가공의 바닥 사이이고, 자리는 첫 물림의 X${len(q.x)} Y${len(q.y)}입니다.`,
    '구멍은 뾰족한 끝까지, 벽은 비스듬한 것도 쟀습니다. 한 물림 안의 벽과 소재의 옆까지의 벽, 모따기한 모서리는 재지 않았습니다.',
  ]),
  `부품의 ${fmtInt(Math.round(facts.seat * 100))}%가 받침에 닿습니다.`,
];
/** 세팅 글(저장할 것) */
export const flipText = (lines: Record<1 | 2, Line[]>, notes: readonly string[], tr: (t: string) => string): string => [...([1, 2] as const).flatMap((k) => [tr(SETUP[k]), ...lines[k].map((l) => `- ${l.map(tr).join('')}`), '']), ...notes.map((t) => `- ${tr(t)}`), ''].join('\r\n');
/** 글의 머리에 적을 줄(컨트롤러 화면에 나오는 글자만) */
export function flipHead(ask: Omit<FlipAsk, 'first'>, origin: CraftJob['origin']): Record<1 | 2, string[]> {
  const [x, y] = [['LEFT', 'CENTER', 'RIGHT'][ask.zero[0] + 1], ['FRONT', 'CENTER', 'BACK'][ask.zero[1] + 1]];
  return { 1: ['SETUP 1 OF 2', `ORIGIN ${origin === 'corner' ? 'FRONT LEFT CORNER' : 'CENTER'} OF STOCK`], 2: [`SETUP 2 OF 2 TURNED OVER ABOUT ${ask.axis.toUpperCase()}`, `X0 ${x} Y0 ${y} OF ${ask.on === 'stock' ? 'STOCK' : 'MILLED OUTLINE'} AS TURNED`, ask.level === 'rest' ? 'Z0 ON THE SUPPORT' : ask.level === 'done' ? 'Z0 ON THE FINISHED BACK' : 'Z0 ON THE ROUGH BACK'] };
}

/** 뒤집는 쪽의 그림: 왼쪽은 첫 물림, 오른쪽은 넘긴 뒤. 같은 귀에 ●, 영점에 +, 넘기는 축은 점선 */
export function flipFigure(plan: FlipPlan, one: CraftJob, two: CraftJob): HTMLElement {
  const svg = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, q] of Object.entries(at)) el.setAttribute(k, String(q));
    el.append(...c);
    return el;
  };
  const [a, b] = [stockShape(one), stockShape(two)];
  const size = Math.max(2 * a.hx, 2 * a.hy, 1e-6);
  const gap = size * 0.18;
  /** 둘째의 그림을 오른쪽으로 옮기는 거리 */
  const [ox, oy] = [a.x + a.hx + gap + b.hx - b.x, a.y - b.y];
  const p = (x: number, y: number): string => `${x.toFixed(4)} ${(-y).toFixed(4)}`;
  const road = (l: readonly Edge[], dx: number, dy: number, shut: boolean): string => (l.length ? `M${p(l[0]!.ax + dx, l[0]!.ay + dy)}${l.map((e) => (e.r ? Array.from({ length: 12 }, (_, k) => pointAt(e, (k + 1) / 12)).map(([x, y]) => `L${p(x + dx, y + dy)}`).join('') : `L${p(e.bx + dx, e.by + dy)}`)).join('')}${shut ? 'Z' : ''}` : '');
  const shapes = (parts: readonly CraftPart[], dx: number, dy: number): string =>
    parts.map((q) => {
      if (q.kind === 'face' || q.kind === 'edge') return '';
      if (q.slot) return slotRims(q.slot, slotRim(q.slot, slotWidth(q.slot, q.tool.dia) / 2)).map((l) => road(l, dx, dy, true)).join('');
      if (q.letter) return layLetters(q.letter, grooveAt(q.tool, q.letter.deep)).flatMap((l) => l.strokes.map((s) => road(s, dx, dy, false))).join('');
      if (q.thread) return threadSpots(q).map(([x, y]) => road([arcEdge(x, y, q.thread!.root / 2, 0, 2 * Math.PI)], dx, dy, true)).join('');
      if (drills(q.kind)) return holesOf(q).map(([x, y]) => road([arcEdge(x, y, q.tool.dia / 2, 0, 2 * Math.PI)], dx, dy, true)).join('');
      if (follows(q.kind)) return q.draw!.line!.list.map((l) => road(l.edges, dx, dy, false)).join('');
      return (drawn(q.kind) ? [...q.draw!.loops, ...q.draw!.islands] : [shapeEdges(q)]).map((l) => road(l, dx, dy, true)).join('');
    }).join('');
  const box = (s: typeof a, dx: number, dy: number): string => `M${p(s.x - s.hx + dx, s.y - s.hy + dy)}H${(s.x + s.hx + dx).toFixed(4)}V${(-(s.y + s.hy + dy)).toFixed(4)}H${(s.x - s.hx + dx).toFixed(4)}Z`;
  const back = (q: readonly CraftPart[]): string => shapes(q, 0, 0);
  const cross = (x: number, y: number): string => `M${p(x - size * 0.04, y)}L${p(x + size * 0.04, y)}M${p(x, y - size * 0.04)}L${p(x, y + size * 0.04)}`;
  // 첫 물림의 왼쪽 앞 귀에서 조금 안쪽: 넘기면 어디로 가나
  const spot = [a.x - a.hx + size * 0.05, a.y - a.hy + size * 0.05] as const;
  const gone = flipped(plan, ...spot);
  const overX = plan.ask.axis === 'x';
  const axle = overX ? `M${p(a.x - a.hx - gap / 2, a.y)}L${p(a.x + a.hx + gap / 2, a.y)}` : `M${p(a.x, a.y - a.hy - gap / 2)}L${p(a.x, a.y + a.hy + gap / 2)}`;
  const text = size * 0.06;
  const word = (x: number, y: number, t: string): SVGElement => svg('text', { x: x.toFixed(4), y: (-y).toFixed(4), 'font-size': text.toFixed(4), 'text-anchor': 'middle', class: 'rm-no' }, t);
  const top = Math.max(a.hy, b.hy) + gap * 0.9;
  return h(
    'figure',
    { class: 'rm-plan', 'aria-label': '뒤집기 앞과 뒤를 위에서 본 그림' },
    svg(
      'svg',
      { viewBox: [a.x - a.hx - gap * 0.6, -a.y - top, 2 * a.hx + 2 * b.hx + gap * 2.2, 2 * top].map((q) => q.toFixed(4)).join(' '), 'aria-hidden': 'true' },
      svg('path', { d: box(a, 0, 0) + box(b, ox, oy), class: 'rm-wall' }),
      svg('path', { d: back(one.parts) + shapes(two.parts, ox, oy), class: 'cr-line' }),
      svg('path', { d: axle, class: 'cr-loose' }),
      svg('path', { d: cross(0, 0) + cross(ox, oy), class: 'cr-bad' }),
      svg('g', { translate: 'no' }, svg('circle', { cx: spot[0].toFixed(4), cy: (-spot[1]).toFixed(4), r: (size * 0.018).toFixed(4), class: 'cr-spot' }), svg('circle', { cx: (gone[0] + ox).toFixed(4), cy: (-gone[1] - oy).toFixed(4), r: (size * 0.018).toFixed(4), class: 'cr-spot' }), word(a.x, a.y + a.hy + gap * 0.3, '1'), word(b.x + ox, b.y + oy + b.hy + gap * 0.3, '2'), ...(overX ? [word(a.x + a.hx + gap * 0.3, a.y + text * 0.4, 'X')] : [word(a.x + text * 0.9, a.y - a.hy - gap * 0.5, 'Y')])),
    ) as unknown as HTMLElement,
    h('figcaption', { class: 'ce-note' }, '왼쪽(1)은 첫 물림, 오른쪽(2)은 넘긴 뒤를 위에서 본 것입니다. 점선이 넘기는 축, ●가 같은 귀, +가 영점입니다.'),
  );
}
