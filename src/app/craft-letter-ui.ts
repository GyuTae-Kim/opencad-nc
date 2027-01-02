/**
 * 657차: 가공 짓기 상자의 글자 새기기 — 글 · 글자의 크기 · 자리 · 부품마다의 번호 · 새기는 공구의 칸. 셈은 src/craft-letter.ts, 글꼴은 src/stroke-font.ts, 지은 글을 다시 읽는 것은 src/craft-letter-check.ts다.
 *
 * - 높이 · 사이 · 깊이 · 공구의 각과 끝의 폭 · 회전수 · 이송은 앱이 넣지 않는다. 셈으로 나오는 홈의 폭과 번호의 처음과 끝은 보이기만 한다.
 * - 번호는 프로그램에 적힌 수다. 한 개를 깎을 때마다 컨트롤러의 변수로 번호를 올리는 글은 짓지 않고, 화면이 그렇게 말한다.
 */
import type { CraftCut, CraftPart } from '../craft';
import type { CraftFact } from '../craft-check';
import { MARK, grooveAt, numberAt, spotsFor, type LetterReason } from '../craft-letter';
import type { LetterFault } from '../craft-letter-check';
import { THICK, strangers, upside } from '../stroke-font';
import { h } from './dom';
import { ANY, COUNT, MONEY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
const NUMS = ['high', 'gap', 'x', 'y', 'turn', 'radius', 'nx', 'ny', 'px', 'py', 'h', 'dia', 'point', 'tip', 'spin', 'feed', 'plunge', 'deep', 'down', 'top'] as const;
type Key = (typeof NUMS)[number];
export type LetterPick = Record<Key, Num> & { text: string; lay: 'line' | 'out' | 'in'; align: '-1' | '0' | '1'; first: string; by: 'x' | 'y'; end: '' | 'cone' | 'ball'; call: string };
const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '');
export function letterPickIn(v: unknown): LetterPick {
  const o = plain(v) ? v : {};
  return { ...(Object.fromEntries(NUMS.map((k) => [k, finiteIn(o[k])])) as Record<Key, Num>), text: words(o.text, 200), lay: oneOf(o.lay, ['line', 'out', 'in'], 'line'), align: oneOf(o.align, ['-1', '0', '1'], '-1'), first: words(o.first, 15), by: oneOf(o.by, ['x', 'y'], 'x'), end: oneOf(o.end, ['', 'cone', 'ball'], ''), call: words(o.call, 32) };
}
const LABEL: Record<Key, string> = { high: '글자의 높이', gap: '글자 사이', x: '글의 자리 X', y: '글의 자리 Y', turn: '글의 각', radius: '밑줄의 반지름', nx: 'X 쪽 부품의 수', ny: 'Y 쪽 부품의 수', px: 'X 쪽 부품의 사이', py: 'Y 쪽 부품의 사이', h: '길이 보정 번호(H)', dia: '공구의 지름', point: '날의 각', tip: '끝의 폭', spin: '회전수', feed: '깎는 이송', plunge: '내려가는 이송', deep: '새기는 깊이', down: '한 번에 내려가는 깊이', top: '새길 면의 Z' };
const FIRST = '첫 번호';
/** 자리가 이보다 많으면 글자가 하나씩이어도 지을 이동의 한도(craft.ts MANY)를 넘는다: 그만큼만 만들어 거기서 말하게 한다 */
const MOST = 400_000;

const whole = (v: Num): boolean => v === null || Number.isInteger(v);
const parts = (p: LetterPick): number => (p.nx ?? 1) * (p.ny ?? 1);
const numbered = (p: LetterPick): boolean => p.text.includes(MARK);
/** 처음과 끝의 번호(번호가 없거나 아직 모르면 null). 자릿수를 넘으면 끝이 null */
function numbers(p: LetterPick): readonly [string, string | null] | null {
  return numbered(p) && /^\d{1,15}$/.test(p.first) && whole(p.nx) && whole(p.ny) ? [numberAt(p.first, 0)!, numberAt(p.first, parts(p) - 1)] : null;
}
/** 지금 칸의 값에서 홈의 폭(모르면 null) */
function wideOf(p: LetterPick): number | null {
  if (!p.end || p.deep === null || p.dia === null || (p.end === 'cone' && (p.point === null || p.tip === null || p.point >= 180))) return null;
  return grooveAt({ dia: p.dia, cone: p.end === 'cone' ? { point: p.point!, tip: p.tip! } : null }, p.deep);
}

export interface LetterHost {
  inch(): boolean;
  dialect(): string;
  pick(): LetterPick;
  put(patch: Partial<LetterPick>): void;
  /** 둘째 물림의 글인가 */
  rear: boolean;
  changed(): void;
}
/** 칸들. 값이 바뀌면 다시 그리고, 고르던 칸으로 초점을 돌린다 */
export class LetterCard {
  readonly el = h('div', { class: 'cr-holes' });
  constructor(private readonly host: LetterHost) {
    this.draw();
  }
  private draw(): void {
    const active = this.el.contains(document.activeElement) ? document.activeElement!.getAttribute('aria-label') : null;
    const p = this.host.pick();
    const inch = this.host.inch();
    const u = inch ? 'inch' : 'mm';
    const len = (v: number): string => fmtNum(v, inch ? 4 : 3);
    const l = (t: string): string => `${t}(${u})`;
    const f = formOf(() => {});
    const put = (patch: Partial<LetterPick>): void => {
      this.host.put(patch);
      this.draw();
      this.host.changed();
    };
    const num = (key: Key, shown: string, range: typeof ANY | typeof SIZE | typeof MONEY | typeof COUNT, holder = ''): HTMLElement => f.num(LABEL[key], shown, p[key], range, (x) => put({ [key]: x }), holder, key);
    const note = (t: string): HTMLElement => h('span', { class: 'ce-note' }, t);
    const byNumber = !['siemens', 'heidenhain', 'grbl'].includes(this.host.dialect());
    const arc = p.lay !== 'line';
    const wide = wideOf(p);
    const nos = numbers(p);
    const odd = strangers(p.text.replaceAll(MARK, ''));
    const mark = h('button', { class: 'btn small', type: 'button', disabled: numbered(p) }, '번호 자리 넣기');
    mark.addEventListener('click', () => {
      // 누르면 꺼지는 단추라 초점을 글의 칸으로
      this.el.querySelector<HTMLElement>('input[aria-label="새길 글"]')?.focus({ preventScroll: true });
      put({ text: p.text + MARK });
    });
    const next = h('button', { class: 'btn small', type: 'button', disabled: !nos?.[1], 'aria-label': '다음 번호로' }, '다음 번호로');
    next.addEventListener('click', () => put({ first: numberAt(p.first, parts(p)) ?? p.first }));
    const tip = nos?.[1] ? upside(p.text.replaceAll(MARK, nos[0])) ?? upside(p.text.replaceAll(MARK, nos[1])) : upside(p.text);
    const rows: (HTMLElement | null)[] = [
      h('p', { class: 'ce-note' }, '영문과 숫자와 기호를 한 줄 글꼴로 새깁니다. 공구의 가운데가 획을 한 번 지나갑니다. 한글이나 다른 글꼴은 도면에 선으로 그려 「도면의 선」으로 새기십시오.'),
      f.row(
        '글과 크기',
        h('span', {}, '글과 크기'),
        f.text('새길 글', `새길 글(번호의 자리는 ${MARK})`, p.text, (v) => put({ text: v }), '', 'text'),
        mark,
        num('high', l('글자의 높이'), SIZE),
        num('gap', l('글자 사이(홈과 홈 사이에 남는 폭)'), MONEY),
        odd.length ? h('span', { class: 'ce-note num-err' }, h('span', {}, '글꼴에 없는 글자'), ': ', h('span', { translate: 'no' }, odd.join(' '))) : null,
        p.high === null ? null : note(`ISO 3098의 B형이면 글자 사이는 높이의 2/10(${len(p.high * 0.2)}), 획의 폭은 1/10(${len(p.high * 0.1)})입니다.`),
      ),
      f.row(
        '자리',
        h('span', {}, '자리'),
        f.pick('글을 놓는 법', p.lay, [['line', '곧은 줄로'], ['out', '원을 따라(글자의 위가 바깥)'], ['in', '원을 따라(글자의 위가 가운데)']], (v) => put({ lay: v as LetterPick['lay'] })),
        f.field('맞춤', f.pick('맞춤', p.align, [['-1', '글의 처음'], ['0', '글의 가운데'], ['1', '글의 끝']], (v) => put({ align: v as LetterPick['align'] }))),
        num('x', arc ? '원의 가운데 X' : '맞춤점 X', ANY),
        num('y', arc ? '원의 가운데 Y' : '맞춤점 Y(밑줄)', ANY),
        arc ? num('radius', l('밑줄의 반지름'), SIZE) : null,
        num('turn', arc ? '맞춤점이 놓일 각(도, X+에서 반시계)' : '돌린 각(도, 반시계)', ANY, '0'),
        this.host.rear ? note('둘째 물림에서는 자리만 앞에서 본 좌표로 넣습니다. 각과 맞춤과 글이 도는 쪽은 뒤집어 물린 부품을 위에서 본 것입니다. 글자는 거울로 뒤집히지 않습니다.') : null,
      ),
      f.row(
        '부품마다',
        h('span', {}, '부품마다'),
        num('nx', 'X 쪽 부품의 수', COUNT, '1'),
        num('ny', 'Y 쪽 부품의 수', COUNT, '1'),
        (p.nx ?? 1) > 1 ? num('px', l('X 쪽 사이'), ANY) : null,
        (p.ny ?? 1) > 1 ? num('py', l('Y 쪽 사이'), ANY) : null,
        ...(numbered(p)
          ? [
              f.text(FIRST, '첫 번호(0001처럼 적으면 네 자리를 지킴)', p.first, (v) => put({ first: v.trim() }), '', 'first'),
              (p.nx ?? 1) > 1 && (p.ny ?? 1) > 1 ? f.field('번호가 먼저 느는 쪽', f.pick('번호가 먼저 느는 쪽', p.by, [['x', 'X 쪽'], ['y', 'Y 쪽']], (v) => put({ by: v as LetterPick['by'] }))) : null,
              next,
              nos ? note(nos[1] ? `번호는 ${nos[0]}에서 ${nos[1]}까지 ${fmtInt(parts(p))}개입니다. 다 새긴 뒤에는 「다음 번호로」를 눌러 프로그램을 다시 지으십시오.` : `번호가 ${fmtInt(p.first.length)}자리를 넘습니다. 첫 번호의 자릿수를 늘리십시오.`) : null,
              note('번호는 프로그램에 적힌 수입니다. 한 개를 깎을 때마다 번호를 올리는 프로그램(컨트롤러의 변수)은 아직 짓지 않습니다. 같은 프로그램을 다시 돌리면 같은 번호가 또 새겨집니다.'),
            ]
          : []),
        tip ? h('span', { class: 'ce-note' }, h('span', {}, '거꾸로 보면 다른 번호로 읽힙니다'), ': ', h('span', { translate: 'no' }, tip), '. ', h('span', {}, '아래를 알 수 있게 글자를 함께 새기십시오.')) : null,
      ),
      f.row(
        '공구',
        h('span', {}, '공구'),
        this.host.dialect() === 'grbl' ? null : f.text('공구 번호', byNumber ? '공구 번호' : '공구 번호나 이름', p.call, (call) => put({ call }), '', 'call'),
        byNumber ? num('h', '길이 보정 번호(H)', COUNT, '공구 번호') : null,
        f.field('끝의 꼴', f.pick('끝의 꼴', p.end, [['', '고르십시오'], ['cone', '뾰족한 끝(V날)'], ['ball', '볼 엔드밀']], (v) => put({ end: v as LetterPick['end'] }))),
        p.end ? num('dia', l(p.end === 'ball' ? '볼의 지름' : '가장 굵은 데의 지름'), SIZE) : null,
        ...(p.end === 'cone' ? [num('point', '날의 온 각(양쪽을 더한 것, 도)', SIZE), num('tip', l('끝의 평평한 폭(뾰족하면 0)'), MONEY)] : []),
        num('spin', '회전수', COUNT),
        num('feed', `깎는 이송(${u}/min)`, SIZE),
        num('plunge', `내려가는 이송(${u}/min)`, SIZE),
        p.end === 'cone' ? note('한쪽의 각으로 적힌 공구면 두 배를 넣으십시오.') : null,
      ),
      f.row(
        '깊이',
        h('span', {}, '깊이'),
        num('deep', l('새기는 깊이(새길 면에서)'), SIZE),
        num('down', l('한 번에 내려가는 깊이'), SIZE),
        num('top', '새길 면의 Z', ANY, '지금 높이'),
        wide === null || p.high === null ? null : note(wide > THICK * p.high + 1e-9 ? `획의 폭(${len(wide)})이 굵어 글자의 안이 메워집니다. ${len(THICK * p.high)}보다 가늘게 하십시오.` : `이 깊이에서 획의 폭은 ${len(wide)}입니다(글자 높이의 ${fmtNum(wide / p.high, 2)}배).`),
      ),
    ];
    this.el.replaceChildren(...rows.filter((x) => x !== null));
    if (active) this.el.querySelector<HTMLElement>(`[aria-label="${active}"]:is(input, select, button)`)?.focus({ preventScroll: true });
  }
}
/** 넣지 않은 값들 */
export function letterLacks(host: LetterHost): string[] {
  const p = host.pick();
  const nos = numbers(p);
  return [
    ...(p.text.trim() ? [] : ['새길 글']),
    ...(strangers(p.text.replaceAll(MARK, '')).length ? ['글꼴에 있는 글자(한글은 도면의 선으로)'] : []),
    ...(['high', 'gap', 'x', 'y', ...(p.lay === 'line' ? [] : (['radius'] as const)), ...((p.nx ?? 1) > 1 ? (['px'] as const) : []), ...((p.ny ?? 1) > 1 ? (['py'] as const) : [])] as const).flatMap((k) => (p[k] === null ? [LABEL[k]] : [])),
    ...(whole(p.nx) && whole(p.ny) ? [] : ['부품의 수(정수)']),
    ...(numbered(p) && !nos ? ['첫 번호(숫자만)'] : []),
    ...(nos && nos[1] === null ? ['자릿수가 넉넉한 첫 번호'] : []),
    ...(host.dialect() === 'grbl' || p.call.trim() ? [] : ['공구 번호']),
    ...(p.end ? [] : ['끝의 꼴']),
    ...([...(p.end ? (['dia'] as const) : []), ...(p.end === 'cone' ? (['point', 'tip'] as const) : []), 'spin', 'feed', 'plunge', 'deep', 'down'] as const).flatMap((k) => (p[k] === null ? [LABEL[k]] : [])),
  ];
}
/** 셈에 넘길 가공(빈 칸이 없을 때만) */
export function letterPart(host: LetterHost, callOf: (t: string) => string): CraftPart {
  const p = host.pick();
  const nos = numbers(p);
  const zero = { side: 0, leave: 0, under: 0, angle: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0 } as const;
  return {
    ...zero,
    kind: 'letter',
    way: 'zig',
    enter: 'plunge',
    cycle: 'drill',
    tool: { call: callOf(p.call), h: ['siemens', 'heidenhain', 'grbl'].includes(host.dialect()) ? null : p.h, dia: p.dia!, spin: p.spin!, feed: p.feed!, plunge: p.plunge!, ...(p.end === 'ball' ? { ball: true } : { cone: { point: p.point!, tip: p.tip! } }) },
    top: p.top,
    floor: 0,
    down: p.down!,
    x: p.x!,
    y: p.y!,
    letter: {
      high: p.high!,
      gap: p.gap!,
      align: Number(p.align) as -1 | 0 | 1,
      turn: p.turn ?? 0,
      arc: p.lay === 'line' ? null : { r: p.radius!, out: p.lay === 'out' },
      deep: p.deep!,
      spots: spotsFor({ text: p.text, first: p.first, x: p.x!, y: p.y!, nx: p.nx ?? 1, ny: p.ny ?? 1, px: p.px ?? 0, py: p.py ?? 0, by: p.by }, MOST)!,
      ...(nos ? { nos: nos as [string, string] } : {}),
    },
  };
}

// ───────────────────────── 말 ─────────────────────────

export const LETTER_REASON: Record<LetterReason, (v: readonly string[]) => string> = {
  'letter-none': () => '새길 글이 비어 있습니다.',
  'letter-odd': ([a]) => `${a}번째 글자가 글꼴에 없습니다.`,
  'letter-cone': ([a, b, c]) => `새기는 공구의 날의 각(${a}도)은 0과 180 사이여야 하고, 끝의 폭(${b})은 가장 굵은 데의 지름(${c})보다 작아야 합니다.`,
  'letter-dia': ([a, b]) => `날이 모자랍니다: 이 깊이에서 획의 폭은 ${a}인데 공구의 가장 굵은 데가 ${b}입니다. 얕게 새기거나 굵은 공구를 쓰십시오.`,
  'letter-small': ([a, b]) => `글자의 높이(${a})가 ${b}보다 작으면 적는 자리의 반올림에 글자가 뭉개집니다.`,
  'letter-fill': ([a, b]) => `획의 폭(${a})이 굵어 글자의 안이 메워집니다. 이 높이에서는 ${b}보다 가늘어야 합니다. 얕게 새기거나 글자를 키우거나 끝이 가는 공구를 쓰십시오.`,
  'letter-lap': ([a, b]) => `X${a} Y${b}에서 이웃한 글자끼리 붙습니다. 글자 사이나 부품의 사이를 넓히거나, 원의 반지름을 키우거나, 글자를 줄이십시오.`,
  'letter-arc': ([a, b]) => `밑줄의 반지름(${a})이 글자의 높이(${b})에 견줘 너무 작습니다. 글자의 위가 원의 가운데에 닿습니다.`,
  'letter-out': ([a, b]) => `X${a} Y${b}의 글자가 소재 밖으로 나가거나 가장자리에 걸립니다.`,
  'letter-over': ([a, b, c, d]) => `X${a} Y${b}에서는 앞의 가공이 이미 Z${c}까지 깎았습니다. 새길 면(Z${d})보다 낮아 글자가 얕아지거나 끊깁니다. 자리를 옮기거나, 낮은 면에 새기는 것이면 그 면의 Z를 넣고 글을 나누십시오.`,
  'letter-later': ([a, b, c, d]) => `${a}번 가공이 새긴 글자를 나중에 깎습니다(X${b} Y${c}에서 Z${d}까지). 새기는 가공을 그 뒤로 옮기십시오.`,
  'letter-solid': ([a, b]) => `X${a} Y${b}에 새길 면보다 높은 살이 있어 공구의 옆이 닿습니다. 벽에서 떨어뜨리거나 가는 공구를 쓰십시오.`,
  'letter-through': ([a, b]) => `공구의 끝(Z${a})이 소재의 바닥(Z${b})을 뚫습니다. 얕게 새기십시오.`,
};
export const LETTER_FAULT: Record<Exclude<LetterFault, 'deep' | 'step' | 'state'>, string> = {
  letter: '지은 프로그램을 도로 읽으니 넣은 글과 다른 글자가 있습니다.',
  drag: '급속이 새길 면에 닿은 채 옆으로 갑니다.',
};
/** 글자 새기기 하나에서 알아 둘 것. n = 화면의 가공 번호, bottom = 소재의 바닥, inch = 프로그램의 단위 */
export function letterNotes(n: string, p: CraftPart, c: CraftCut, bottom: number, inch: boolean, len: (v: number) => string): string[] {
  const d = p.letter!;
  const m = c.letter!;
  /** 면의 높이가 이만큼 틀리면 폭이 얼마나 달라지나 */
  const off = inch ? 0.002 : 0.05;
  return [
    `${n}번 가공의 획은 폭 ${len(m.wide)}, 깊이 ${len(d.deep)}입니다. 새길 면이 ${len(off)} 낮거나 높으면 폭은 ${len(d.deep > off ? grooveAt(p.tool, d.deep - off) : 0)} ~ ${len(grooveAt(p.tool, d.deep + off))}입니다. 공구의 길이와 그 면의 Z를 재어 맞추십시오.`,
    m.lifted ? `${n}번 가공은 글자 ${fmtInt(m.count)}개를 ${fmtInt(m.dives)}번 내려가 새깁니다. 새길 면보다 높은 살이 있어 글자 사이도 안전 높이로 건너갑니다.` : `${n}번 가공은 글자 ${fmtInt(m.count)}개를 ${fmtInt(m.dives)}번 내려가 새깁니다. 이어진 글자 사이는 새길 면에서 ${len(c.near - c.top)} 위로 건너갑니다. 그 사이에 클램프가 없어야 합니다.`,
    ...(m.thin ? [`${n}번 가공에서 글자와 글자 사이에 남는 가장 얇은 살은 ${len(m.thin.t)}입니다(X${len(m.thin.x)} Y${len(m.thin.y)}).`] : []),
    `${n}번 가공의 글자 밑에는 소재의 바닥까지 살이 ${len(c.low! - bottom)} 남습니다.`,
    ...(d.nos ? [`${n}번 가공의 번호는 프로그램에 적힌 ${d.nos[0]}에서 ${d.nos[1]}까지입니다. 이 프로그램을 다시 돌리면 같은 번호가 또 새겨집니다.`] : []),
  ];
}
/** 표에 보일 글들: 하나거나, 처음과 끝 */
export const letterShown = (l: readonly string[]): string => (l.length > 1 ? `${l[0]} … ${l[l.length - 1]}` : (l[0] ?? ''));
export const letterSaid = (q: CraftFact): string => letterShown(q.said ?? []);
