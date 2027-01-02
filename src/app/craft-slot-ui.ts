/**
 * 658차: 가공 짓기 상자의 홈 깎기 — 키 홈 · 긴 구멍 · T홈의 칸. 셈은 src/craft-slot.ts, 지은 글을 다시 재는 것은 src/craft-slot-check.ts다.
 *
 * - 폭과 공차 · 공구의 꼴 · 회전수 · 이송은 앱이 넣지 않는다. 셈으로 나오는 것(깎는 폭 · 쓸 수 있는 가장 굵은 공구 · 벽과의 틈)은 보이기만 한다.
 * - T홈은 칸 하나가 가공 둘(목의 홈, 머리)로 펴진다. 도면의 선을 여럿 고르면 선마다 홈 하나다: 목을 모두 깎은 뒤 머리를 깎아 공구를 한 번만 간다.
 * - 659차: O링 홈은 닫힌 줄이다. 원의 지름이나 도면의 닫힌 선을 넣고, 그것이 가운데 줄 · 안쪽 벽 · 바깥쪽 벽 가운데 무엇인지 꼭 고른다: 잘못 알면 고리의 지름이 폭만큼 달라진다.
 * - 660차: 더브테일. 바닥의 폭(옆면과 바닥을 늘여 만나는 귀에서)과 각, 커터의 지름 · 날의 높이 · 끝의 둥근 반지름을 넣는다. 윗면의 폭과, 핀 둘을 대고 잴 값을 셈해 보인다.
 * - 밑이 넓은 O링 홈은 아직 짓지 않고, 화면이 그렇게 말한다.
 */
import type { CraftCut, CraftPart, CraftTool } from '../craft';
import type { CraftFact } from '../craft-check';
import { stretched } from '../craft-line';
import { SLOT_GAP, doveAt, doveDia, pinsOf, ringLine, slotWidth, type SlotDraw, type SlotReason } from '../craft-slot';
import type { SlotFault } from '../craft-slot-check';
import { apart, arcEdge, lengthOf, lineEdge, type Edge } from '../rest-curve';
import { h } from './dom';
import { ANY, COUNT, MONEY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
const NUMS = ['x0', 'y0', 'x1', 'y1', 'holeA', 'holeB', 'wide', 'high', 'low', 'floor', 'top', 'down', 'side', 'skin', 'angle', 'h', 'dia', 'flute', 'spin', 'feed', 'plunge', 'headWide', 'headHigh', 'under', 'th', 'tdia', 'tall', 'shank', 'reach', 'tspin', 'tfeed', 'tplunge', 'tside', 'cx', 'cy', 'round', 'slant', 'tipr', 'pin', 'tskin'] as const;
type Key = (typeof NUMS)[number];
type End = '' | 'open' | 'shut' | 'hole';
export type SlotPick = Record<Key, Num> & { shape: '' | 'key' | 'long' | 'tee' | 'ring' | 'dove'; rim: '' | 'mid' | 'in' | 'out'; by: 'ends' | 'line'; lines: string[]; mean: '' | 'mid' | 'tip'; a: End; b: End; finish: '' | 'two' | 'one'; enter: 'ramp' | 'plunge'; way: 'climb' | 'up'; call: string; tcall: string };
const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '');
export function slotPickIn(v: unknown): SlotPick {
  const o = plain(v) ? v : {};
  const end = (x: unknown): End => oneOf(x, ['', 'open', 'shut', 'hole'], '');
  return { ...(Object.fromEntries(NUMS.map((k) => [k, finiteIn(o[k])])) as Record<Key, Num>), shape: oneOf(o.shape, ['', 'key', 'long', 'tee', 'ring', 'dove'], ''), rim: oneOf(o.rim, ['', 'mid', 'in', 'out'], ''), by: oneOf(o.by, ['ends', 'line'], 'ends'), lines: Array.isArray(o.lines) ? o.lines.filter((x): x is string => typeof x === 'string').slice(0, 1000) : [], mean: oneOf(o.mean, ['', 'mid', 'tip'], ''), a: end(o.a), b: end(o.b), finish: oneOf(o.finish, ['', 'two', 'one'], ''), enter: oneOf(o.enter, ['ramp', 'plunge'], 'ramp'), way: oneOf(o.way, ['climb', 'up'], 'climb'), call: words(o.call, 32), tcall: words(o.tcall, 32) };
}
const LABEL: Record<Key, string> = { x0: '처음 끝 X', y0: '처음 끝 Y', x1: '나중 끝 X', y1: '나중 끝 Y', holeA: '처음 끝의 구멍의 지름', holeB: '나중 끝의 구멍의 지름', wide: '벽에서 벽까지의 폭', high: '폭의 위 공차', low: '폭의 아래 공차', floor: '홈의 바닥 Z', top: '깎기 시작하는 윗면 Z', down: '한 번에 내려가는 깊이', side: '옆으로 먹는 폭', skin: '벽마다 다듬질로 걷을 살', angle: '내려가는 각', h: '길이 보정 번호(H)', dia: '공구의 지름', flute: '날의 길이', spin: '회전수', feed: '깎는 이송', plunge: '내려가는 이송', headWide: '머리의 폭', headHigh: '머리의 높이', under: '목의 홈을 머리의 바닥에서 위로 남길 높이', th: 'T홈 커터의 길이 보정 번호(H)', tdia: 'T홈 커터의 머리의 지름', tall: 'T홈 커터의 날의 높이', shank: 'T홈 커터의 목의 지름', reach: 'T홈 커터의 끝에서 굵은 자루까지', tspin: 'T홈 커터의 회전수', tfeed: 'T홈 커터의 깎는 이송', tplunge: 'T홈 커터의 내려가는 이송', tside: 'T홈 커터가 옆으로 먹는 폭', cx: '고리의 가운데 X', cy: '고리의 가운데 Y', round: '고리의 지름', slant: '바닥과 옆면 사이의 각', tipr: '더브테일 커터의 끝의 둥근 반지름', pin: '바닥의 두 귀에 댈 핀의 지름', tskin: '옆면마다 다듬질로 걷을 살' };
/** 660차: 더브테일에서는 같은 칸이 다른 것을 뜻한다 */
const DOVE: Partial<Record<Key, string>> = { wide: '곧은 홈의 폭', headWide: '바닥의 폭', under: '곧은 홈을 바닥에서 위로 남길 높이', th: '더브테일 커터의 길이 보정 번호(H)', tdia: '더브테일 커터의 지름', tall: '더브테일 커터의 날의 높이', tspin: '더브테일 커터의 회전수', tfeed: '더브테일 커터의 깎는 이송', tplunge: '더브테일 커터의 내려가는 이송', tside: '더브테일 커터가 옆으로 먹는 폭' };
const labelOf = (p: SlotPick, k: Key): string => (p.shape === 'dove' && DOVE[k]) || LABEL[k];
const ENDS = ['처음 끝', '나중 끝'] as const;

export interface SlotHost {
  inch(): boolean;
  dialect(): string;
  pick(): SlotPick;
  put(patch: Partial<SlotPick>): void;
  /** 두 번 물리는 일감인가 */
  twice?(): boolean;
  /** 도면의 선: 읽은 도면이 있는가, 번호의 글, 글에서 이름, 사라진 수, 작업 좌표의 선들 */
  sheet(): boolean;
  numbers(ids: readonly string[]): string;
  named(t: string): string[];
  gone(ids: readonly string[]): number;
  lanes(ids: readonly string[]): { edges: Edge[]; closed: boolean }[];
  changed(): void;
}
/** 두 벽을 따로 다듬는가. 키 홈은 늘 그렇다: 공구의 폭 그대로 한 번에 깎으면 두 벽이 다르게 나와 공차에 들지 않는다 */
const two = (p: SlotPick): boolean => p.shape === 'key' || (p.finish === 'two' && p.shape !== 'dove');
/** 커터가 둘이고 트인 끝에서만 넣는 꼴인가 */
const under = (p: SlotPick): boolean => p.shape === 'tee' || p.shape === 'dove';
/** 공차(넣지 않았으면 null) */
const fitOf = (p: SlotPick): readonly [number, number] | null => (p.high === null || p.low === null ? null : [p.high, p.low]);
/** 공차의 가운데로 깎을 폭 */
const wideOf = (p: SlotPick): number | null => ((w) => (w === null ? null : w + ((f) => (f ? (f[0] + f[1]) / 2 : 0))(fitOf(p))))(p.shape === 'dove' ? p.headWide : p.wide);
/** 660차: 날의 끝이 뾰족할 때의 더브테일 커터의 지름 */
const sharpOf = (p: SlotPick): number | null => (p.tdia === null || p.tipr === null || p.slant === null || !(p.slant > 0 && p.slant < 90) ? null : doveDia(p.tdia, p.tipr, p.slant));

/** 칸들. 값이 바뀌면 다시 그리고, 고르던 칸으로 초점을 돌린다 */
export class SlotCard {
  readonly el = h('div', { class: 'cr-holes' });
  constructor(private readonly host: SlotHost) {
    this.draw();
  }
  /** 660차: 곧은 홈의 곁에 적는 것: 윗면의 폭에서 곧은 홈의 폭이 어디까지인지 */
  private dove(p: SlotPick, len: (v: number) => string): (HTMLElement | null)[] {
    const wide = wideOf(p);
    if (wide === null || p.slant === null || p.top === null || p.floor === null || p.top <= p.floor || !(p.slant > 0 && p.slant < 90)) return [];
    const open = doveAt(wide, p.top - p.floor, p.slant);
    return [h('span', { class: 'ce-note' }, open > 0 ? `더브테일의 윗면의 폭은 ${len(open)}입니다. 곧은 홈은 이보다 좁아야 하고, 좁을수록 더브테일 커터가 많이 먹습니다.` : '이 폭과 각과 깊이로는 윗면이 트이지 않습니다.')];
  }
  private draw(): void {
    const active = this.el.contains(document.activeElement) ? document.activeElement!.getAttribute('aria-label') : null;
    const p = this.host.pick();
    const inch = this.host.inch();
    const u = inch ? 'inch' : 'mm';
    const mm = inch ? 25.4 : 1;
    const len = (v: number): string => fmtNum(v, inch ? 4 : 3);
    const l = (t: string): string => `${t}(${u})`;
    const f = formOf(() => {});
    const put = (patch: Partial<SlotPick>): void => {
      this.host.put(patch);
      this.draw();
      this.host.changed();
    };
    const num = (key: Key, shown: string, range: typeof ANY | typeof SIZE | typeof MONEY | typeof COUNT, holder = ''): HTMLElement => f.num(labelOf(p, key), shown, p[key], range, (x) => put({ [key]: x }), holder, key);
    const note = (t: string): HTMLElement => h('span', { class: 'ce-note' }, t);
    const byNumber = !['siemens', 'heidenhain', 'grbl'].includes(this.host.dialect());
    const dove = p.shape === 'dove';
    /** T홈의 칸만 */
    const head = p.shape === 'tee';
    const tee = under(p);
    const ring = p.shape === 'ring';
    const line = p.by === 'line';
    const want = wideOf(p);
    const fit = fitOf(p);
    const end = (key: 'a' | 'b'): HTMLElement =>
      f.field(ENDS[+(key === 'b')]!, f.pick(ENDS[+(key === 'b')]!, p[key], [['', '고르십시오'], ['open', '트임(소재의 밖이나 더 깊은 데로)'], ['shut', '막힘(둥근 끝)'], ...(tee ? [['hole', '이미 뚫린 넓은 구멍'] as const] : [])], (v) => put({ [key]: v })));
    const pick = (label: string): HTMLElement => {
      const el = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 2000, 'aria-label': label, value: this.host.numbers(p.lines), disabled: !this.host.sheet() });
      el.addEventListener('change', () => put({ lines: this.host.named(el.value) }));
      return f.field(label, el);
    };
    const thick = want === null ? null : two(p) ? (p.skin === null ? null : want - 2 * p.skin) : want;
    const spare = head && p.wide !== null && p.headWide !== null && p.tdia !== null && p.shank !== null ? (p.wide - (p.headWide - p.tdia) - p.shank) / 2 : null;
    const rows: (HTMLElement | null)[] = [
      h('p', { class: 'ce-note' }, '키 홈과 긴 구멍, T홈, 더브테일, O링 홈을 짓습니다. 밑이 넓은 O링 홈은 아직 짓지 않습니다. 축에 파는 키 홈이면 축의 맨 위를 윗면 Z로 넣으십시오.'),
      f.row(
        '꼴과 폭',
        h('span', {}, '꼴과 폭'),
        f.pick('홈의 꼴', p.shape, [['', '홈의 꼴을 고르십시오'], ['key', '키 홈'], ['long', '긴 구멍이나 곧은 홈'], ['tee', 'T홈'], ['dove', '더브테일'], ['ring', 'O링 홈(고리 모양)']], (v) => put({ shape: v as SlotPick['shape'], ...(v === 'tee' || v === 'dove' ? { mean: 'mid' } : { a: p.a === 'hole' ? '' : p.a, b: p.b === 'hole' ? '' : p.b }) })),
        ...(dove ? [num('headWide', l('바닥의 폭(옆면과 바닥을 늘여 만나는 귀에서)'), SIZE), num('slant', '바닥과 옆면 사이의 각(도)', SIZE)] : [num('wide', l(tee ? '목의 폭' : '벽에서 벽까지의 폭'), SIZE)]),
        num('high', l('폭의 위 공차'), ANY, p.shape === 'key' ? '' : '없음'),
        num('low', l('폭의 아래 공차'), ANY, p.shape === 'key' ? '' : '없음'),
        fit && want !== null && fit[0] >= fit[1] ? note(`공차의 가운데인 ${len(want)}의 폭으로 깎습니다(${len(want + (fit[1] - fit[0]) / 2)} ~ ${len(want + (fit[0] - fit[1]) / 2)}).`) : null,
      ),
      f.row(
        '자리',
        h('span', {}, '자리'),
        f.pick('홈의 자리를 정하는 법', p.by, [['ends', ring ? '원의 지름으로' : '가운데 줄의 두 끝으로'], ['line', ring ? '도면의 닫힌 선으로' : '도면의 선으로']], (v) => put({ by: v as SlotPick['by'] })),
        ...(ring
          ? [
              ...(line ? [pick('고리 홈이 될 닫힌 선의 번호')] : [num('cx', LABEL.cx, ANY), num('cy', LABEL.cy, ANY), num('round', l(LABEL.round), SIZE)]),
              f.field('지름이나 선이 가리키는 데', f.pick('지름이나 선이 가리키는 데', p.rim, [['', '고르십시오'], ['mid', '홈의 가운데 줄'], ['in', '안쪽 벽'], ['out', '바깥쪽 벽']], (v) => put({ rim: v as SlotPick['rim'] }))),
              p.round !== null && !line && p.rim && want !== null ? note(`안쪽 벽의 지름은 ${len(p.round + (p.rim === 'in' ? 0 : p.rim === 'mid' ? -want : -2 * want))}, 바깥쪽 벽의 지름은 ${len(p.round + (p.rim === 'out' ? 0 : p.rim === 'mid' ? want : 2 * want))}입니다.`) : null,
            ]
          : line ? [pick('홈의 가운데 줄이 될 선의 번호'), note('선마다 홈을 하나씩 팝니다. 처음 끝은 그림의 ○가 있는 쪽입니다.')] : [num('x0', LABEL.x0, ANY), num('y0', LABEL.y0, ANY), num('x1', LABEL.x1, ANY), num('y1', LABEL.y1, ANY)]),
        ring ? null : end('a'),
        !ring && p.a === 'hole' ? num('holeA', l(LABEL.holeA), SIZE) : null,
        ring ? null : end('b'),
        !ring && p.b === 'hole' ? num('holeB', l(LABEL.holeB), SIZE) : null,
        !tee && !ring && (p.a === 'shut' || p.b === 'shut') ? f.field('막힌 끝의 자리', f.pick('막힌 끝의 자리', p.mean, [['', '고르십시오'], ['mid', '둥근 끝의 가운데'], ['tip', '홈의 맨 끝(온 길이)']], (v) => put({ mean: v as SlotPick['mean'] }))) : null,
        tee ? note('막힌 끝은 커터의 가운데가 멈추는 자리입니다. 커터는 트인 끝이나 넓은 구멍에서만 내려가고 올라옵니다. 앞의 가공이 끝점에 판 구멍이면 「막힘」으로 두어도 알아봅니다.') : null,
      ),
      f.row('깊이', h('span', {}, '깊이'), num('floor', '홈의 바닥 Z', ANY), num('top', '깎기 시작하는 윗면 Z', ANY, dove ? '' : '지금 높이'), num('down', l('한 번에 내려가는 깊이'), SIZE), head ? num('headWide', l('머리의 폭'), SIZE) : null, head ? num('headHigh', l('머리의 높이'), SIZE) : null, tee ? num('under', l(dove ? '곧은 홈을 바닥에서 위로 남길 높이' : '목의 홈을 머리의 바닥에서 위로 남길 높이'), MONEY) : null),
      dove ? f.row('먼저 파는 곧은 홈', h('span', {}, '먼저 파는 곧은 홈'), num('wide', l('곧은 홈의 폭'), SIZE), ...this.dove(p, len)) : null,
      f.row(
        dove ? '곧은 홈을 깎는 엔드밀' : tee ? '목을 깎는 엔드밀' : '엔드밀',
        h('span', {}, dove ? '곧은 홈을 깎는 엔드밀' : tee ? '목을 깎는 엔드밀' : '엔드밀'),
        this.host.dialect() === 'grbl' ? null : f.text('공구 번호', byNumber ? '공구 번호' : '공구 번호나 이름', p.call, (call) => put({ call }), '', 'call'),
        byNumber ? num('h', '길이 보정 번호(H)', COUNT, '공구 번호') : null,
        num('dia', l('지름(재어 본 것)'), SIZE),
        num('flute', l('날의 길이'), SIZE),
        num('spin', '회전수', COUNT),
        num('feed', `깎는 이송(${u}/min)`, SIZE),
        num('plunge', `내려가는 이송(${u}/min)`, SIZE),
      ),
      f.row(
        '깎는 법',
        h('span', {}, '깎는 법'),
        p.shape === 'key' || dove ? null : f.field('벽을 내는 법', f.pick('벽을 내는 법', p.finish, [['', '고르십시오'], ['two', '가운데를 먼저 깎고 두 벽을 따로 다듬기'], ['one', '다듬지 않기']], (v) => put({ finish: v as SlotPick['finish'] }))),
        two(p) ? num('skin', l('벽마다 다듬질로 걷을 살'), SIZE) : null,
        num('side', l('옆으로 먹는 폭'), SIZE),
        f.pick('도는 쪽', p.way, [['climb', '하향'], ['up', '상향']], (v) => put({ way: v as SlotPick['way'] }), 'way'),
        f.pick('내려가는 법', p.enter, [['ramp', '비스듬히'], ['plunge', '곧게(가운데에 날이 있는 공구만)']], (v) => put({ enter: v as SlotPick['enter'] }), 'enter'),
        p.enter === 'ramp' ? num('angle', '내려가는 각(도)', SIZE) : null,
        p.shape === 'key' ? note('폭에 맞춘 키 홈용 엔드밀로 한 번에 깎으려면 꼴을 「긴 구멍이나 곧은 홈」으로 고르고 「다듬지 않기」를 쓰십시오.') : null,
        thick !== null && thick > 0 && p.shape && !dove ? note(two(p) ? `두 벽을 따로 다듬으려면 엔드밀의 지름이 ${len(thick)} 이하여야 합니다.` : `엔드밀의 지름은 ${len(thick)} 이하여야 합니다.`) : null,
      ),
      ...(dove
        ? [
            f.row(
              '더브테일 커터',
              h('span', {}, '더브테일 커터'),
              this.host.dialect() === 'grbl' ? null : f.text('더브테일 커터의 공구 번호', byNumber ? '공구 번호' : '공구 번호나 이름', p.tcall, (tcall) => put({ tcall }), '', 'tcall'),
              byNumber ? num('th', '길이 보정 번호(H)', COUNT, '공구 번호') : null,
              num('tdia', l('가장 굵은 데의 지름(재어 본 것)'), SIZE),
              num('tipr', l('끝의 둥근 반지름(뾰족하면 0)'), MONEY),
              num('tall', l('날의 높이'), SIZE),
              num('tspin', '회전수', COUNT),
              num('tfeed', `깎는 이송(${u}/min)`, SIZE),
              num('tplunge', `내려가는 이송(${u}/min)`, SIZE),
              num('tside', l('옆으로 먹는 폭'), SIZE),
              num('tskin', l('옆면마다 다듬질로 걷을 살'), MONEY),
              ...((d) => (d !== null && p.tall !== null && doveAt(d, p.tall, p.slant!) > 0 ? [note(`넣은 값대로면 커터의 날은 자루 쪽 끝에서 지름 ${len(doveAt(d, p.tall, p.slant!))}입니다. 손에 든 커터와 다르면 각을 확인하십시오. 온 각이나 세로에서 잰 각으로 적는 커터도 있습니다.`)] : []))(sharpOf(p)),
            ),
            f.row('재는 법', h('span', {}, '재는 법'), num('pin', l('바닥의 두 귀에 댈 핀의 지름'), SIZE, '재지 않음'), ...pinNote(p, len).map(note)),
          ]
        : head
        ? [
            f.row(
              'T홈 커터',
              h('span', {}, 'T홈 커터'),
              this.host.dialect() === 'grbl' ? null : f.text('T홈 커터의 공구 번호', byNumber ? '공구 번호' : '공구 번호나 이름', p.tcall, (tcall) => put({ tcall }), '', 'tcall'),
              byNumber ? num('th', '길이 보정 번호(H)', COUNT, '공구 번호') : null,
              num('tdia', l('머리의 지름'), SIZE),
              num('tall', l('날의 높이'), SIZE),
              num('shank', l('목의 지름'), SIZE),
              num('reach', l('끝에서 굵은 자루까지'), SIZE),
              num('tspin', '회전수', COUNT),
              num('tfeed', `깎는 이송(${u}/min)`, SIZE),
              num('tplunge', `내려가는 이송(${u}/min)`, SIZE),
              num('tside', l('옆으로 먹는 폭'), SIZE),
              spare === null ? null : note(spare * mm >= SLOT_GAP - 1e-9 ? `커터의 목과 홈의 벽 사이에는 ${len(spare)}의 틈이 남습니다.` : `커터의 목이 홈의 벽에 닿습니다. 목의 지름은 ${len(p.wide! - (p.headWide! - p.tdia!) - (2 * SLOT_GAP) / mm)} 이하여야 합니다.`),
            ),
          ]
        : []),
    ];
    this.el.replaceChildren(...rows.filter((x) => x !== null));
    if (active) this.el.querySelector<HTMLElement>(`[aria-label="${active}"]:is(input, select, button)`)?.focus({ preventScroll: true });
  }
}
/** 핀 둘을 대고 잴 값. 핀이 옆면의 곧은 데에 닿지 않으면 그렇다고 */
function pinNote(p: SlotPick, len: (v: number) => string): string[] {
  const wide = wideOf(p);
  if (wide === null || p.pin === null || p.slant === null || p.top === null || p.floor === null || p.tipr === null || !(p.slant > 0 && p.slant < 90)) return [];
  const deep = p.top - p.floor;
  const { gap, high } = pinsOf(wide, p.slant, p.pin);
  const most = (2 * deep) / (1 + Math.cos((p.slant * Math.PI) / 180));
  if (high > deep) return [`지름 ${len(p.pin)}의 핀은 굵어서 옆면이 아니라 윗면의 귀에 닿습니다. 지름 ${len(most)} 이하여야 합니다.`];
  if (p.pin / 2 < p.tipr) return [`지름 ${len(p.pin)}의 핀은 커터의 끝이 남기는 둥근 귀보다 가늘어 옆면에 닿지 않습니다. 지름 ${len(2 * p.tipr)}보다 굵어야 합니다.`];
  if (gap <= 0) return [`지름 ${len(p.pin)}의 핀 둘이 나란히 들어가지 않습니다.`];
  const fit = fitOf(p);
  return [
    fit ? `지름 ${len(p.pin)}의 핀 둘을 바닥의 두 귀에 대면 핀과 핀 사이는 ${len(gap)}입니다(공차 안은 ${len(gap + (fit[1] - fit[0]) / 2)} ~ ${len(gap + (fit[0] - fit[1]) / 2)}).` : `지름 ${len(p.pin)}의 핀 둘을 바닥의 두 귀에 대면 핀과 핀 사이는 ${len(gap)}입니다.`,
    '재어 본 값이 이보다 좁으면 그만큼 커터의 지름 칸을 줄이고, 넓으면 늘려 다시 지으십시오.',
  ];
}
/** 넣지 않은 값들 */
export function slotLacks(host: SlotHost): string[] {
  const p = host.pick();
  const dove = p.shape === 'dove';
  const tee = under(p);
  const ring = p.shape === 'ring';
  const grbl = host.dialect() === 'grbl';
  const miss = (...l: Key[]): string[] => l.flatMap((k) => (p[k] === null ? [labelOf(p, k)] : []));
  const gone = p.by === 'line' && host.sheet() ? host.gone(p.lines) : 0;
  const shut = p.a === 'shut' || p.b === 'shut';
  return [
    ...(p.shape ? [] : ['홈의 꼴']),
    ...(dove && host.twice?.() ? ['한 번 물려 깎는 일감(더브테일은 두 번 물리는 일감에서 아직 짓지 않습니다)'] : []),
    ...(dove ? miss('headWide', 'slant') : []),
    ...miss('wide'),
    ...(p.shape === 'key' || p.high !== null || p.low !== null ? miss('high', 'low') : []),
    ...(p.high !== null && p.low !== null && p.high < p.low ? ['아래보다 작지 않은 위 공차'] : []),
    ...(p.by === 'ends' ? (ring ? miss('cx', 'cy', 'round') : miss('x0', 'y0', 'x1', 'y1')) : !host.sheet() ? ['도면'] : !p.lines.length ? [ring ? '고리 홈이 될 닫힌 선의 번호' : '홈의 가운데 줄이 될 선의 번호'] : gone ? [`이 도면에 없는 윤곽 ${fmtInt(gone)}개`] : host.lanes(p.lines).some((q) => q.closed !== ring) ? [ring ? '닫힌 선(닫히지 않은 선은 긴 구멍이나 곧은 홈으로)' : '닫히지 않은 선(닫힌 선은 O링 홈으로)'] : []),
    ...(ring ? (p.rim ? [] : ['지름이나 선이 가리키는 데']) : []),
    ...(ring || p.a ? [] : [ENDS[0]]),
    ...(!ring && p.a === 'hole' ? miss('holeA') : []),
    ...(ring || p.b ? [] : [ENDS[1]]),
    ...(!ring && p.b === 'hole' ? miss('holeB') : []),
    ...(!tee && !ring && shut && !p.mean ? ['막힌 끝의 자리'] : []),
    ...miss('floor', 'down', ...(dove ? (['top', 'under'] as const) : tee ? (['headWide', 'headHigh', 'under'] as const) : [])),
    ...(grbl ? [] : p.call.trim() ? [] : ['공구 번호']),
    ...miss('dia', 'flute', 'spin', 'feed', 'plunge'),
    ...(p.shape && p.shape !== 'key' && !dove && !p.finish ? ['벽을 내는 법'] : []),
    ...(p.shape && two(p) ? miss('skin') : []),
    ...miss('side', ...(p.enter === 'ramp' ? (['angle'] as const) : [])),
    ...(dove ? [...(grbl ? ['공구를 갈 수 있는 컨트롤러(더브테일에는 공구가 둘)'] : p.tcall.trim() ? [] : ['더브테일 커터의 공구 번호']), ...miss('tdia', 'tipr', 'tall', 'tspin', 'tfeed', 'tplunge', 'tside', 'tskin')] : tee ? [...(grbl ? ['공구를 갈 수 있는 컨트롤러(T홈에는 공구가 둘)'] : p.tcall.trim() ? [] : ['T홈 커터의 공구 번호']), ...miss('tdia', 'tall', 'shank', 'reach', 'tspin', 'tfeed', 'tplunge', 'tside')] : []),
  ];
}
/** 셈에 넘길 가공들(빈 칸이 없을 때만). 선마다 목의 홈을 먼저, 머리는 그 뒤에 */
export function slotParts(host: SlotHost, callOf: (t: string) => string): CraftPart[] {
  const p = host.pick();
  const bare = ['siemens', 'heidenhain', 'grbl'].includes(host.dialect());
  const dove = p.shape === 'dove';
  const tee = under(p);
  const fit = fitOf(p);
  const zero = { leave: 0, under: 0, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill' } as const;
  const open = [p.a === 'open', p.b === 'open'] as const;
  const holes = [p.a === 'hole' ? p.holeA : null, p.b === 'hole' ? p.holeB : null] as const;
  const base = { ...zero, top: p.top, way: p.way, enter: p.enter, angle: Math.min(80, p.angle ?? 0) };
  const tool: CraftTool = { call: callOf(p.call), h: bare ? null : p.h, dia: p.dia!, spin: p.spin!, feed: p.feed!, plunge: p.plunge! };
  if (p.shape === 'ring') {
    const wide = wideOf(p)!;
    /** 가리키는 데에서 가운데 줄까지: 안쪽 벽이면 바깥으로, 바깥쪽 벽이면 안으로 폭의 반 */
    const by = p.rim === 'in' ? wide / 2 : p.rim === 'out' ? -wide / 2 : 0;
    const loops = p.by === 'ends' ? [[0, 1, 2, 3].map((k) => arcEdge(p.cx!, p.cy!, p.round! / 2, (k * Math.PI) / 2, Math.PI / 2))] : host.lanes(p.lines).map((q) => q.edges);
    return loops.map((l): CraftPart => ({ ...base, kind: 'slot', tool, floor: p.floor!, down: p.down!, side: p.side!, slot: { line: ringLine(l, by), ring: true, open: [false, false], holes: [null, null], wide, size: p.wide!, fit, skin: two(p) ? p.skin! : 0, flute: p.flute!, head: null } }));
  }
  const made = (p.by === 'ends' ? [[lineEdge(p.x0!, p.y0!, p.x1!, p.y1!)]] : host.lanes(p.lines).map((q) => q.edges)).map((line): SlotDraw => {
    const s: SlotDraw = { line, open, holes, wide: dove ? p.wide! : wideOf(p)!, size: p.wide!, fit: dove ? null : fit, skin: two(p) ? p.skin! : 0, flute: p.flute!, head: null };
    if (tee || p.mean !== 'tip') return s;
    // 맨 끝까지 적은 길이면 둥근 끝의 가운데는 폭의 반만큼 안이다. 남는 줄이 없으면 빈 줄로 두어 짧다고 말하게 한다
    const by = -slotWidth(s, p.dia!) / 2;
    const whole = line.reduce((q, e) => q + lengthOf(e), 0);
    return { ...s, line: whole + by * (+!open[0] + +!open[1]) > 0 ? stretched(line, open[0] ? 0 : by, open[1] ? 0 : by)! : [] };
  });
  return [
    ...made.map((slot): CraftPart => ({ ...base, kind: 'slot', tool, floor: p.floor! + (tee ? p.under! : 0), down: p.down!, side: p.side!, slot })),
    ...(dove
      ? made.map((slot): CraftPart => {
          // 각이 어긋나면 셈하지 않고 넘겨, 어느 칸이 틀렸는지 말하게 한다
          const fine = p.slant! > 0 && p.slant! < 90;
          const dia = fine ? sharpOf(p)! : p.tdia!;
          return { ...base, kind: 'tee', tool: { call: callOf(p.tcall), h: bare ? null : p.th, dia, spin: p.tspin!, feed: p.tfeed!, plunge: p.tplunge!, shank: fine ? Math.max(1e-6, doveAt(dia, p.top! - p.floor!, p.slant!)) : dia, dove: { angle: p.slant!, tip: p.tipr!, size: p.tdia! } }, floor: p.floor!, down: p.down!, side: p.tside!, slot: { ...slot, wide: wideOf(p)!, size: p.headWide!, fit, skin: p.tskin!, flute: p.tall!, head: { neck: p.wide!, high: p.tall!, shank: 0, reach: p.tall!, slant: p.slant! } } };
        })
      : tee ? made.map((slot): CraftPart => ({ ...base, kind: 'tee', tool: { call: callOf(p.tcall), h: bare ? null : p.th, dia: p.tdia!, spin: p.tspin!, feed: p.tfeed!, plunge: p.tplunge!, shank: p.shank! }, floor: p.floor!, down: p.down!, side: p.tside!, slot: { ...slot, wide: p.headWide!, size: p.headWide!, fit: null, skin: 0, flute: p.tall!, head: { neck: p.wide!, high: p.headHigh!, shank: p.shank!, reach: p.reach! } } })) : []),
  ];
}

// ───────────────────────── 말 ─────────────────────────

type Told = Exclude<SlotReason, 'deep-ramp' | 'many'>;
export const SLOT_REASON: Record<Told, (v: readonly string[]) => string> = {
  'slot-short': ([a, b]) => `홈의 길이가 모자랍니다(X${a} Y${b}). 온 길이가 폭보다 길어야 합니다. 길이와 폭이 같으면 「둥근 포켓」으로 깎으십시오.`,
  'slot-bend': ([a, b, c]) => `가운데 줄이 X${a} Y${b}에서 ${c}도 꺾입니다. 꺾인 데에는 안쪽 귀가 생깁니다. 원호로 잇거나 홈을 나누십시오.`,
  'slot-curve': ([a, b, c, d]) => `X${a} Y${b}에서 가운데 줄의 반지름(${c})이 홈의 폭의 반(${d})보다 크지 않아 안쪽 벽이 없어집니다.`,
  'slot-self': ([a, b]) => `홈이 X${a} Y${b}에서 저와 붙습니다.`,
  'slot-thin': ([a, b]) => `공구의 지름(${a})이 홈의 폭(${b})보다 굵습니다.`,
  'slot-tight': ([a, b, c]) => `공구의 지름(${a})이 굵어 벽마다 남길 살(${c})이 나오지 않습니다. 지름 ${b} 이하의 공구를 쓰거나 다듬질할 살을 줄이십시오.`,
  'slot-long': ([a, b]) => `홈의 깊이(${a})가 날의 길이(${b})보다 깊습니다. 자루가 벽을 문지릅니다.`,
  'slot-inside': ([a, b]) => `트인 끝이라고 했는데 X${a} Y${b}의 바로 밖에 그 깊이까지 살이 있습니다. 끝을 소재의 끝까지 옮기거나, 더 깊이 깎은 데에서 시작하십시오.`,
  'slot-mouth': ([a, b, c]) => `트인 끝(X${a} Y${b})의 밖에 공구가 빠져나갈 자리가 없습니다. 공구와 「소재의 옆에서 뗄 거리」를 더한 지름 ${c}의 자리가 비어 있어야 합니다.`,
  'slot-side': ([a, b]) => `홈의 벽이 X${a} Y${b}의 곁에서 소재 밖으로 나갑니다. 끝이 밖으로 나가는 홈이면 그 끝을 「트임」으로 고르십시오.`,
  'ring-small': ([a]) => `고리의 안쪽 벽이 없어집니다. 넣은 지름이나 선에서 안쪽으로 홈의 폭(${a})이 들어갈 자리가 없습니다.`,
  'ring-through': ([a, b]) => `고리 모양의 홈의 바닥(Z${a})이 소재의 바닥(Z${b})까지 내려갑니다. 가운데가 떨어집니다.`,
  'tee-none': ([a, b]) => `머리의 폭(${a})이 목의 폭(${b})보다 넓지 않습니다.`,
  'tee-wide': ([a, b]) => `커터의 가장 굵은 데(${a})가 넣은 폭(${b})보다 굵습니다.`,
  'tee-neck': ([a, b]) => `머리의 폭을 내려고 옆으로 비키면 커터의 목이 ${a}의 폭을 지납니다. 목의 홈(${b})에 한쪽 0.1 mm의 틈이 없어 벽에 닿습니다. 머리가 더 굵거나 목이 더 가는 커터를 쓰십시오.`,
  'tee-tall': ([a, b]) => `T홈 커터의 날의 높이(${a})가 머리의 높이(${b})보다 높습니다.`,
  'tee-reach': ([a, b]) => `홈의 깊이는 ${a}인데 커터의 끝에서 굵은 자루까지가 ${b}입니다. 자루가 윗면에 닿습니다.`,
  'tee-through': ([a, b]) => `머리의 바닥(Z${a})이 소재의 바닥(Z${b})까지 내려갑니다.`,
  'tee-flange': ([a, b]) => `머리의 윗면(Z${a})이 홈의 윗면(Z${b})까지 올라가 그 사이에 남는 살이 없습니다.`,
  'tee-shallow': ([a, b, c]) => `X${a} Y${b}에서 커터의 목이 지날 데가 Z${c}까지 깎여 있지 않습니다. 목의 홈을 먼저, 더 깊이 깎으십시오.`,
  'tee-hole': ([a, b]) => `끝의 구멍(지름 ${a})이 커터의 머리보다 좁습니다. 지름 ${b} 이상이어야 합니다.`,
  'dove-angle': ([a]) => `바닥과 옆면 사이의 각(${a}도)은 0과 90 사이여야 합니다.`,
  'dove-cone': ([a, b]) => `넣은 각과 날의 높이(${b})로는 커터(${a})의 날이 위에서 굵기가 없어집니다. 각과 날의 높이를 확인하십시오.`,
  'dove-tall': ([a, b]) => `더브테일의 깊이(${a})가 커터의 날의 높이(${b})보다 깊습니다. 옆면이 윗면까지 깎이지 않습니다.`,
  'dove-neck': ([a, b]) => `먼저 파는 곧은 홈의 폭(${a})이 더브테일의 윗면의 폭(${b})보다 넓습니다.`,
  'dove-through': ([a, b]) => `더브테일의 바닥(Z${a})이 소재의 바닥(Z${b})까지 내려갑니다.`,
  'tee-shut': ([a]) => `막힌 홈에는 커터를 넣을 데가 없습니다. 한 끝이 트여 있거나, 끝점에 홈의 바닥까지 판 지름 ${a} 이상의 구멍이 있어야 합니다.`,
};
export const SLOT_FAULT: Record<Exclude<SlotFault, 'over' | 'left' | 'island' | 'deep' | 'step' | 'rapid'>, string> = {
  hand: '홈의 두 벽이 같은 쪽(하향이나 상향)으로 깎이지 않습니다.',
  head: '커터가 살 속에서 위아래로 가거나 급속으로 갑니다.',
  neck: 'T홈 커터의 목이 홈의 벽에 닿습니다.',
  ramp: '넣은 각보다 가파르게 내려갑니다.',
};
/**
 * 서로 만나지 않는 홈과 홈 사이에 남는 가장 얇은 살(벽과 벽, T홈이면 머리와 머리). 폭보다 두꺼우면 말하지 않는다. 가로지르는 홈은 이어진 것이 맞다.
 * 일의 양: 홈의 수의 제곱 × 토막 수의 제곱
 */
export function slotGaps(parts: readonly CraftPart[], no: (k: number) => string, len: (v: number) => string): string[] {
  const own = parts.flatMap((p, k) => (p.slot && (p.kind === 'tee' || !parts.some((q) => q.kind === 'tee' && q.slot!.line === p.slot!.line)) ? [{ k, line: p.slot.line, half: slotWidth(p.slot, p.tool.dia) / 2 }] : []));
  let best: { a: number; b: number; t: number } | null = null;
  for (const [i, a] of own.entries())
    for (const b of own.slice(i + 1)) {
      const far = a.line.reduce((q, e) => b.line.reduce((v, f) => Math.min(v, apart(e, f)), q), Infinity);
      const t = far - a.half - b.half;
      if (far > 0 && t < 2 * Math.max(a.half, b.half) && (!best || t < best.t)) best = { a: a.k, b: b.k, t };
    }
  if (!best) return [];
  const [a, b] = [no(best.a), no(best.b)];
  return [best.t > 1e-9 ? `홈과 홈 사이에 남는 가장 얇은 살은 ${len(best.t)}입니다(${a}번 가공과 ${b}번 가공).` : `${a}번 가공의 홈과 ${b}번 가공의 홈이 나란히 붙어 그 사이에 살이 남지 않습니다.`];
}
/** 홈 하나에서 알아 둘 것. n = 화면의 가공 번호, neck = T홈의 목의 홈인가(옆의 살은 더 넓은 머리에서 말한다) */
export function slotNotes(n: string, p: CraftPart, c: CraftCut, q: CraftFact, neck: boolean, mm: number, len: (v: number) => string): string[] {
  const s = p.slot!;
  const m = c.slot!;
  const deep = c.top - p.floor;
  const wide = slotWidth(s, p.tool.dia);
  const [low, high] = q.slot!.wide;
  const side = m.side && !neck ? [`${n}번 가공에서 홈의 벽과 소재의 옆 사이에 남는 가장 얇은 살은 ${len(m.side.t)}입니다(X${len(m.side.x)} Y${len(m.side.y)}).`] : [];
  if (s.head?.slant) {
    const t = p.tool.dove!;
    const open = doveAt(s.wide, deep, s.head.slant);
    // 커터가 곧은 홈보다 가늘면 가운데에서는 살에 닿지 않는다
    const bite = (p.tool.dia - s.head.neck) / 2;
    return [
      `${n}번 가공의 더브테일 커터는 트인 끝의 밖이나 넓은 구멍에서만 오르내립니다. 중간에 멈췄으면 그 자리에서 들어 올리지 마십시오. 커터가 옆면에 걸립니다. 왔던 길로 되돌아 나온 뒤 올리십시오.`,
      `${n}번 가공의 더브테일은 바닥의 폭 ${len(s.wide)}, 윗면의 폭 ${len(open)}, 각 ${len(s.head.slant)}도입니다. 지은 글을 다시 읽어 잰 바닥의 폭은 ${len(low)} ~ ${len(high)}입니다. 각은 커터의 각 그대로이고, 앱은 커터의 각을 재지 못합니다.`,
      ...(bite * mm > 0.0005 ? [`${n}번 가공의 커터는 가운데를 지날 때 한쪽에서 ${len(bite)}까지 먹습니다. 더브테일 커터의 끝은 약합니다. 많으면 곧은 홈을 넓히십시오.`] : []),
      ...(t.tip ? [`${n}번 가공의 커터는 뾰족한 귀의 지름을 ${len(p.tool.dia)}(으)로 셈했습니다(재어 본 지름 ${len(t.size)}, 끝의 둥근 반지름 ${len(t.tip)}). 바닥의 두 귀에는 그 둥근 살이 남습니다.`] : []),
      ...side,
    ];
  }
  if (s.head) {
    return [
      `${n}번 가공의 T홈 커터는 트인 끝의 밖이나 넓은 구멍에서만 오르내립니다. 중간에 멈췄으면 그 자리에서 들어 올리지 마십시오. 머리가 살에 걸립니다. 왔던 길로 되돌아 나온 뒤 올리십시오.`,
      `${n}번 가공의 칩은 목의 홈으로만 나갑니다. 커터를 넣기 전에 목의 홈에 쌓인 칩을 비우십시오.`,
      `${n}번 가공에서 머리와 윗면 사이에 남는 살은 두께 ${len(deep - s.head.high)}, 커터의 목과 홈의 벽 사이의 틈은 ${len(s.head.neck / 2 - m.half - s.head.shank / 2)}입니다.`,
      ...(m.levels.length > 1 ? [`${n}번 가공은 머리의 높이를 ${fmtInt(m.levels.length)}번에 나눠 아래부터 깎습니다.`] : []),
      ...side,
    ];
  }
  return [
    m.half * mm < 0.0005
      ? `${n}번 가공은 공구의 폭(${len(p.tool.dia)}) 그대로 한 번에 깎습니다. 한 벽은 하향, 한 벽은 상향이라 두 벽이 다르게 나오고, 공구가 흔들리는 만큼 넓어집니다.`
      : p.way === 'up'
        ? `${n}번 가공은 두 벽을 모두 상향으로 깎습니다. 깎는 폭은 ${len(wide)}, 지은 글을 다시 읽어 잰 폭은 ${len(low)} ~ ${len(high)}입니다.`
        : `${n}번 가공은 두 벽을 모두 하향으로 깎습니다. 깎는 폭은 ${len(wide)}, 지은 글을 다시 읽어 잰 폭은 ${len(low)} ~ ${len(high)}입니다.`,
    ...(s.fit && m.half * mm >= 0.0005 ? [`${n}번 가공의 폭은 넣은 공구의 지름에서 나온 것입니다. 공구가 휘거나 흔들리면 달라집니다. 첫 홈을 재어 보고, 깎는 폭보다 좁으면 그만큼 「지름(재어 본 것)」을 줄이고 넓으면 늘려 다시 지으십시오.`] : []),
    ...(deep > wide ? [`${n}번 가공의 깊이는 폭의 ${fmtNum(deep / wide, 1)}배입니다. 칩이 나갈 데가 적으니 바람이나 절삭유로 비우며 깎으십시오.`] : []),
    ...side,
  ];
}
