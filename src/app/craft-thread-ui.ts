/**
 * 655차: 가공 짓기 상자의 나사 밀링 — 나사 밀의 칸(도면의 구멍 묶음 craft-holes-ui.ts와 함께 씀)과, 나사 하나를 손으로 넣는 칸(안 나사 · 바깥 나사). 셈은 src/craft-thread.ts, 지은 글을 다시 재는 것은 src/craft-thread-check.ts다.
 *
 * - 공구의 치수 · 회전수 · 날당 이송 · 밑구멍 · 나눠 깎는 몫은 앱이 넣지 않는다. 셈으로 나오는 것(골의 지름 · 도는 쪽 · 공구 가운데의 이송 · 더 파이는 양)은 보이기만 한다.
 * - 관용 나사(656차)의 규격 값과 공구의 산의 각은 craft-pipe-ui.ts의 칸에서 사람이 확인한다. 바깥 테이퍼 나사와 NPTF는 짓지 않는다.
 */
import { readCallout } from '../callout';
import type { CraftCut, CraftPart } from '../craft';
import type { ThreadFact, ThreadFault } from '../craft-thread-check';
import { formOf as shapeOf, overOf, pitchDia, rootFor, type ThreadMill, type ThreadReason } from '../craft-thread';
import { PIPE, type PipeText } from '../pipe-thread';
import { PIPE_NUMS, pipeBareNote, pipeLacks, pipeNotes, pipeOf, pipeRootNote, pipeRows, pipeSize, pipeToolCells, pipeToolLacks, pipeToolOf, type PipePick, type PipeTool } from './craft-pipe-ui';
import { h } from './dom';
import { ANY, COUNT, MONEY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
type Form = ReturnType<typeof formOf>;
const nums = <K extends string>(o: Record<string, unknown>, keys: readonly K[]): Record<K, Num> => Object.fromEntries(keys.map((k) => [k, finiteIn(o[k])])) as Record<K, Num>;
const text = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '');

// ───────────────────────── 나사의 글 ─────────────────────────

interface ThreadText {
  dia: number;
  pitch: number | null;
  coarse: number | null;
  name: string;
  left: boolean;
  /** 656차: 관용 나사면 호칭(그러면 지름과 피치는 규격의 칸에서 온다) */
  pipe: PipeText | null;
}
/** 칸에 적은 나사(프로그램의 단위). 피치를 적지 않았으면 pitch가 null. 왼나사는 끝에 LH */
export function threadIn(t: string, inch: boolean): ThreadText | null {
  const q = readCallout(t);
  const left = !!q?.stop.includes('left');
  if (q?.pipe?.kind && !q.thread && q.stop.every((s) => s === 'left' || s === 'pipe') && !q.odd.length) return { dia: 0, pitch: null, coarse: null, name: `${q.pipe.name}${left ? ' LH' : ''}`, left, pipe: q.pipe };
  if (!q?.thread || q.stop.some((s) => s !== 'left') || q.odd.length) return null;
  const k = (q.thread.unit === 'mm' ? 1 : 25.4) / (inch ? 25.4 : 1);
  const f = (v: Num): Num => (v === null ? null : v * k);
  return { dia: q.thread.dia * k, pitch: f(q.thread.pitch), coarse: f(q.thread.coarse), name: `${q.thread.name}${left ? ' LH' : ''}`, left, pipe: null };
}
/** 낼 나사의 지름과 피치. 관용 나사면 규격의 칸에서(아직 모르면 null) */
export const threadSize = (t: ThreadText | null, p: PipePick, inch: boolean): { dia: number; pitch: number } | null => (!t ? null : t.pipe ? pipeSize(t.pipe, p, inch) : t.pitch === null ? null : { dia: t.dia, pitch: t.pitch });
/** 나사의 글을 읽지 못한 까닭 */
export const threadWhy = (t: string): string => (readCallout(t)?.stop.includes('pipe') ? '관용 나사인데 곧은지 테이퍼인지나 크기를 글에서 정하지 못했습니다. Rc1/4(PT1/4) · G1/4(PF1/4) · NPT1/4-18처럼 적으십시오. NPTF는 산의 꼭대기와 골이 달라 짓지 않습니다.' : '나사로 읽지 못했습니다. M8X1.25나 1/4-20 UNC처럼 적으십시오.');

// ───────────────────────── 나사 밀의 칸 ─────────────────────────

/** size = 공구의 지름, rows = 축을 따라 놓인 산의 수, tip = 앞 끝에서 첫 산의 가운데까지, load = 날당 이송, neck · reach = 목의 지름과 날 끝에서 굵은 자루까지, root = 골의 지름 */
const MILL_NUMS = ['size', 'rows', 'tip', 'teeth', 'spin', 'load', 'plunge', 'neck', 'reach', 'root'] as const;
type MillNum = (typeof MILL_NUMS)[number];
export type MillPick = Record<MillNum, Num> & { shares: string; up: boolean } & PipeTool;
export const millIn = (o: Record<string, unknown>): MillPick => ({ ...nums(o, MILL_NUMS), shares: text(o.shares, 80), up: o.up !== false, angle: oneOf(o.angle, ['', '55', '60'], ''), profile: oneOf(o.profile, ['', 'tip', 'full'], ''), set: oneOf(o.set, ['', 'straight', 'slant'], '') });
const MILL_LABEL = { size: '공구의 지름', rows: '축을 따라 놓인 산의 수', tip: '앞 끝에서 첫 산의 가운데까지', teeth: '날의 수', spin: '회전수', load: '날당 이송', plunge: '내려가는 이송', neck: '목의 지름', reach: '날 끝에서 굵은 자루까지의 길이', root: '골의 지름', shares: '나눠 깎는 몫' } as const;
/** 「60 30 10」 → 몫들. 합이 100이 아니거나 읽지 못하면 null */
function sharesIn(t: string): number[] | null {
  const l = t.split(/[\s,;/]+/).filter(Boolean).map((w) => (/^\d+(?:\.\d+)?%?$/.test(w) ? parseFloat(w) : NaN));
  return l.length && l.length <= 20 && l.every((v) => v > 0) && Math.abs(l.reduce((a, b) => a + b, 0) - 100) < 1e-6 ? l.map((v) => v / 100) : null;
}
/** 공구의 칸들. t = 낼 나사(아직 모르면 null) */
export function millCells(f: Form, u: string, len: (v: number) => string, p: MillPick, t: { dia: number; pitch: number; left: boolean; pipe: PipeText | null } | null, side: 'in' | 'out', put: (patch: Partial<MillPick>) => void): (HTMLElement | null)[] {
  const l = (x: string): string => `${x}(${u})`;
  const num = (key: MillNum, shown: string, range: typeof SIZE | typeof MONEY | typeof COUNT, holder = ''): HTMLElement => f.num(MILL_LABEL[key], shown, p[key], range, (x) => put({ [key]: x }), holder, key);
  const shares = f.text(MILL_LABEL.shares, '나눠 깎는 몫(%. 한 번이면 100, 세 번이면 60 30 10처럼)', p.shares, (v) => put({ shares: v }), '', 'shares');
  const g3 = t && p.up !== t.left;
  // 주축은 늘 M3이다. 안에서는 반시계로, 밖에서는 시계로 돌 때 하향이다
  const climb = g3 === (side === 'in');
  const edge = p.load !== null && p.teeth !== null && p.spin !== null ? p.load * p.teeth * p.spin : null;
  const pipe = t?.pipe ?? null;
  return [
    ...(pipe ? pipeToolCells(f, p, put) : t ? [h('span', { class: 'ce-note' }, '이 나사의 산은 60도입니다. 관용 나사의 55도 날을 쓰지 마십시오.')] : []),
    num('size', l(pipe && p.rows !== null && p.rows > 1 ? '공구의 지름(맨 앞 산의 끝에서)' : '공구의 지름(산의 끝에서)'), SIZE),
    num('rows', '축을 따라 놓인 산의 수(한 산짜리면 1)', COUNT),
    num('tip', l('앞 끝에서 첫 산의 가운데까지'), MONEY),
    num('teeth', '날의 수', COUNT),
    num('spin', '회전수', COUNT),
    num('load', l('날당 이송'), SIZE),
    num('plunge', `내려가는 이송(${u}/min)`, SIZE),
    num('neck', l('목의 지름(날 길이 안이면 비움)'), SIZE),
    num('reach', l('날 끝에서 굵은 자루까지의 길이(날 길이 안이면 비움)'), SIZE),
    num('root', l(side === 'in' ? '골의 지름(비우면 나사의 바깥지름)' : '골의 지름'), SIZE, side === 'in' && t?.dia ? len(t.dia) : ''),
    shares,
    f.field('깎는 차례', f.pick('깎는 차례', p.up ? 'up' : 'down', [['up', '아래에서 위로'], ['down', '위에서 아래로']], (v) => put({ up: v === 'up' }))),
    t ? h('span', { class: 'ce-note' }, climb ? (g3 ? 'G3으로 돕니다(하향).' : 'G2로 돕니다(하향).') : g3 ? 'G3으로 돕니다(상향).' : 'G2로 돕니다(상향).') : null,
    edge === null ? null : h('span', { class: 'ce-note' }, `날 끝의 빠르기는 날당 이송 × 날의 수 × 회전수 = ${len(edge)}(${u}/min)입니다. 글에는 공구 가운데의 빠르기로 바꿔 적습니다.`),
    !t?.dia ? null : pipe && side === 'in' ? h('span', { class: 'ce-note' }, pipeRootNote(pipe, t, len)) : pipe ? h('span', { class: 'ce-note' }, `골의 지름은 날 끝이 규격대로 둥글면 ${len(t.dia - shapeOf({ pipe: { kind: 'g' } }).low * t.pitch)}입니다.`) : h('span', { class: 'ce-note' }, side === 'in' ? `골의 지름은 날 끝의 평평한 폭이 피치의 1/8이면 ${len(t.dia)}, 1/16이면 ${len(rootFor('in', t.dia, t.pitch, t.pitch / 16))}입니다.` : `골의 지름은 날 끝의 평평한 폭이 피치의 1/4이면 ${len(rootFor('out', t.dia, t.pitch, t.pitch / 4))}, 1/8이면 ${len(rootFor('out', t.dia, t.pitch, t.pitch / 8))}입니다.`),
  ];
}
/** 나사 밀의 빈 칸들 */
export const millLacks = (p: MillPick | undefined, side: 'in' | 'out', pipe = false): string[] => [...(pipe ? pipeToolLacks(p ?? { angle: '', profile: '', set: '', rows: null }) : []), ...(['size', 'rows', 'tip', 'teeth', 'spin', 'load', 'plunge', ...(side === 'out' ? (['root'] as const) : [])] as const).flatMap((k) => (p?.[k] == null ? [MILL_LABEL[k]] : [])), ...(p && sharesIn(p.shares) ? [] : ['나눠 깎는 몫(합이 100)'])];
/** 셈에 넘기는 몫(빈 칸이 없을 때만) */
export const millOf = (p: MillPick, dia: number): Pick<ThreadMill, 'rows' | 'tip' | 'teeth' | 'load' | 'neck' | 'reach' | 'root' | 'shares' | 'up'> => ({ rows: p.rows!, tip: p.tip!, teeth: p.teeth!, load: p.load!, neck: p.neck, reach: p.reach, root: p.root ?? dia, shares: sharesIn(p.shares)!, up: p.up });

// ───────────────────────── 나사 하나의 칸 ─────────────────────────

const CARD_NUMS = ['h', 'x', 'y', 'top', 'depth', 'bare', 'floor', 'spare', 'under'] as const;
type CardNum = (typeof CARD_NUMS)[number];
export type ThreadPick = MillPick & PipePick & Record<CardNum, Num> & { /** 656차: 밑구멍의 꼴 */ hole: '' | 'flat' | 'cone'; call: string; side: '' | 'in' | 'out'; name: string; end: '' | 'thru' | 'blind'; made: boolean; from: '0' | '1' | '2' | '3' };
export function threadPickIn(v: unknown): ThreadPick {
  const o = plain(v) ? v : {};
  return { ...millIn(o), ...nums(o, PIPE_NUMS), ...nums(o, CARD_NUMS), hole: oneOf(o.hole, ['', 'flat', 'cone'], ''), call: text(o.call, 32), side: oneOf(o.side, ['', 'in', 'out'], ''), name: text(o.name, 40), end: oneOf(o.end, ['', 'thru', 'blind'], ''), made: o.made === true, from: oneOf(o.from, ['0', '1', '2', '3'], '0') };
}
const LABEL: Record<CardNum, string> = { h: '길이 보정 번호(H)', x: '나사의 가운데 X', y: '나사의 가운데 Y', top: '나사의 윗면 Z', depth: '나사의 깊이', bare: '밑구멍의 지름', floor: '기둥 밑의 바닥 Z', spare: '바닥에서 뗄 거리', under: '소재의 바닥에서 받침까지의 거리' };

export interface ThreadHost {
  inch(): boolean;
  dialect(): string;
  pick(): ThreadPick;
  put(patch: Partial<ThreadPick>): void;
  /** 656차: 둘째 물림의 나사인가. 두 물림으로 지으면 받침까지의 거리는 물림의 칸에서 온다(그 칸이 비었으면 null) */
  rear: boolean;
  under?(): Num;
  changed(): void;
}
/** 칸들. 값이 바뀌면 다시 그리고, 고르던 칸으로 초점을 돌린다 */
export class ThreadCard {
  readonly el = h('div', { class: 'cr-holes' });
  constructor(private readonly host: ThreadHost) {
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
    const put = (patch: Partial<ThreadPick>): void => {
      this.host.put(patch);
      this.draw();
      this.host.changed();
    };
    const num = (key: CardNum, shown: string, range: typeof ANY | typeof SIZE | typeof MONEY | typeof COUNT, holder = '', label: string = LABEL[key]): HTMLElement => f.num(label, shown, p[key], range, (x) => put({ [key]: x }), holder, key);
    const t = threadIn(p.name, inch);
    const [inside, outside] = [p.side === 'in', p.side === 'out'];
    const byNumber = !['siemens', 'heidenhain', 'grbl'].includes(this.host.dialect());
    const size = threadSize(t, p, inch);
    const known = t && (size || t.pipe) ? { dia: size?.dia ?? 0, pitch: size?.pitch ?? 0, left: t.left, pipe: t.pipe } : null;
    const taper = !!t?.pipe && PIPE[t.pipe.kind!].taper > 0;
    const coarse = t && !t.pipe && t.pitch === null && t.coarse !== null ? t.coarse : null;
    const take = h('button', { class: 'btn small', type: 'button' }, '이 피치로 넣기');
    take.addEventListener('click', () => put({ name: t!.name.replace(/( LH)?$/, `X${Number((coarse! * (inch ? 25.4 : 1)).toFixed(3))}$1`) }));
    const rows: (HTMLElement | null)[] = [
      h('p', { class: 'ce-note' }, '헬리컬 이동(G2 · G3와 Z)만 되면 어느 컨트롤러에서나 됩니다. 곧은 나사(M · UN · G)와 테이퍼 관용 나사(Rc · NPT)를 짓습니다. 바깥 테이퍼 나사와 여러 줄 나사는 짓지 않습니다.'),
      f.row(
        '나사',
        h('span', {}, '나사'),
        f.pick('안 나사인지 바깥 나사인지', p.side, [['', '안인지 바깥인지 고르십시오'], ['in', '안 나사(구멍)'], ['out', '바깥 나사(기둥)']], (v) => put({ side: v as ThreadPick['side'] })),
        f.text('나사의 글', '나사(M36X4 · 1-1/2-12 UNF · Rc1/4 · NPT1/4-18. 왼나사는 끝에 LH)', p.name, (v) => put({ name: threadIn(v, inch)?.name ?? v }), '', 'name'),
        num('depth', l('나사의 깊이(온전한 산)'), SIZE, inside && p.end === 'thru' ? '바닥까지' : ''),
        p.name && !t ? h('span', { class: 'ce-note' }, threadWhy(p.name)) : null,
        coarse === null ? null : h('span', { class: 'ce-note' }, h('span', {}, `피치가 적혀 있지 않습니다. 이 크기의 거친 나사는 피치가 ${Number((coarse * (inch ? 25.4 : 1)).toFixed(3))} mm입니다.`), ' ', take),
      ),
      t?.pipe ? pipeRows(f, u, len, t.pipe, p, inch, put) : null,
      f.row('자리', h('span', {}, '자리'), num('x', '가운데 X', ANY), num('y', '가운데 Y', ANY), num('top', '나사의 윗면 Z', ANY)),
      p.side
        ? f.row(
            inside ? '밑구멍' : '기둥',
            h('span', {}, inside ? '밑구멍' : '기둥'),
            inside && taper ? f.field('밑구멍의 꼴', f.pick('밑구멍의 꼴', p.hole, [['', '고르십시오'], ['flat', '곧음(드릴)'], ['cone', '1/16 테이퍼(테이퍼 리머)']], (v) => put({ hole: v as ThreadPick['hole'] }))) : null,
            num('bare', l(inside ? (taper && p.hole === 'cone' ? '밑구멍의 지름(기준면에서)' : '밑구멍의 지름') : '기둥의 지름'), SIZE, '', inside ? '밑구멍의 지름' : '기둥의 지름'),
            f.pick(inside ? '밑구멍을 내는 것' : '기둥을 내는 것', p.made ? 'made' : 'cuts', [['cuts', '앞의 가공이 깎음'], ['made', this.host.rear && inside ? '첫 물림에서 뚫은 구멍' : '이미 깎아 둔 부품']], (v) => put({ made: v === 'made' })),
            ...(inside ? [f.pick('구멍의 끝', p.end, [['', '관통인지 고르십시오'], ['thru', '관통'], ['blind', '막힘']], (v) => put({ end: v as ThreadPick['end'] }))] : []),
            inside && p.end === 'thru' && !this.host.under ? num('under', l('소재의 바닥에서 받침까지의 거리'), MONEY) : null,
            (inside && p.end === 'blind') || outside ? num('floor', inside ? '드릴의 온 지름이 끝나는 Z' : LABEL.floor, ANY, '', inside ? '드릴의 온 지름이 끝나는 Z' : LABEL.floor) : null,
            (inside && p.end === 'blind') || outside ? num('spare', l('바닥에서 뗄 거리'), MONEY) : null,
            outside ? f.field('들어가는 쪽', f.pick('들어가는 쪽', p.from, [['0', 'X+ 쪽'], ['1', 'Y+ 쪽'], ['2', 'X− 쪽'], ['3', 'Y− 쪽']], (v) => put({ from: v as ThreadPick['from'] }))) : null,
            size ? h('span', { class: 'ce-note' }, inside && t!.pipe ? pipeBareNote(t!.pipe, size, p.depth, len) : inside ? `바깥지름 − 피치 = ${len(size.dia - size.pitch)}, 나사의 안지름 = ${len(size.dia - shapeOf({}).low * size.pitch)}.` : `기둥의 지름은 나사의 바깥지름(${len(size.dia)})을 넘지 않아야 합니다.`) : null,
          )
        : null,
      p.side
        ? f.row(
            '나사 밀',
            h('span', {}, '나사 밀'),
            this.host.dialect() === 'grbl' ? null : f.text('공구 번호', byNumber ? '공구 번호' : '공구 번호나 이름', p.call, (call) => put({ call }), '', 'call'),
            byNumber ? num('h', '길이 보정 번호(H)', COUNT, '공구 번호') : null,
            ...millCells(f, u, len, p, known, p.side, (patch) => put(patch)),
          )
        : null,
    ];
    this.el.replaceChildren(...rows.filter((x) => x !== null));
    if (active) this.el.querySelector<HTMLElement>(`[aria-label="${active}"]:is(input, select, button)`)?.focus({ preventScroll: true });
  }
}
/** 넣지 않은 값들 */
export function threadLacks(host: ThreadHost): string[] {
  const p = host.pick();
  const t = threadIn(p.name, host.inch());
  const inside = p.side === 'in';
  const bed = (inside && p.end === 'blind') || p.side === 'out';
  return [
    ...(p.side ? [] : ['안 나사인지 바깥 나사인지']),
    ...(t ? (t.pipe ? pipeLacks(t.pipe, p) : t.pitch === null ? ['나사의 피치'] : []) : ['나사의 글']),
    ...(inside && t?.pipe && PIPE[t.pipe.kind!].taper && !p.hole ? ['밑구멍의 꼴'] : []),
    ...(p.side === 'out' && t?.pipe && PIPE[t.pipe.kind!].taper ? ['안 나사(바깥 테이퍼 나사는 짓지 않음)'] : []),
    ...(inside && !p.end ? ['관통인지 막힘인지'] : []),
    ...(p.depth === null && !(inside && p.end === 'thru') ? [LABEL.depth] : []),
    ...(['x', 'y', 'top'] as const).flatMap((k) => (p[k] === null ? [LABEL[k]] : [])),
    ...(p.side && p.bare === null ? [inside ? '밑구멍의 지름' : '기둥의 지름'] : []),
    ...(inside && p.end === 'thru' && !host.under && p.under === null ? [LABEL.under] : []),
    ...(bed && p.floor === null ? [inside ? '드릴의 온 지름이 끝나는 Z' : LABEL.floor] : []),
    ...(bed && p.spare === null ? [LABEL.spare] : []),
    ...(host.dialect() === 'grbl' || p.call.trim() ? [] : ['공구 번호']),
    ...millLacks(p, p.side || 'in', !!t?.pipe),
  ];
}
/** 셈에 넘길 가공(빈 칸이 없을 때만). bottom = 소재의 바닥 */
export function threadPart(host: ThreadHost, bottom: number, callOf: (t: string) => string): CraftPart {
  const p = host.pick();
  const t = threadIn(p.name, host.inch())!;
  const { dia, pitch } = threadSize(t, p, host.inch())!;
  const pipe = t.pipe && { ...pipeOf(t.pipe, p), ...pipeToolOf(p), cone: p.hole === 'cone' && PIPE[t.pipe.kind!].taper > 0, drop: 0 };
  const thru = p.side === 'in' && p.end === 'thru';
  const depth = p.depth ?? p.top! - bottom;
  const bare = ['siemens', 'heidenhain', 'grbl'].includes(host.dialect());
  const zero = { down: 0, side: 0, leave: 0, under: 0, angle: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0 } as const;
  return {
    ...zero,
    kind: 'thread',
    way: 'climb',
    enter: 'plunge',
    cycle: 'drill',
    tool: { call: callOf(p.call), h: bare ? null : p.h, dia: p.size!, spin: p.spin!, feed: p.load! * p.teeth! * p.spin!, plunge: p.plunge!, name: t.name },
    top: p.top,
    floor: p.top! - depth,
    x: p.x!,
    y: p.y!,
    ...(host.rear && p.made ? { hole: 'seat' as const } : p.side === 'in' && p.end === 'blind' ? { hole: 'blind' as const } : {}),
    thread: { side: p.side as 'in' | 'out', dia, pitch, left: t.left, depth, bare: p.bare!, floor: thru ? bottom - (host.under ? host.under()! : p.under!) : p.floor!, spare: thru ? 0 : p.spare!, made: p.made, from: Number(p.from) as 0 | 1 | 2 | 3, ...millOf(p, dia), ...(pipe ? { pipe } : {}) },
  };
}

// ───────────────────────── 말 ─────────────────────────

export const MILL_REASON: Record<ThreadReason, (v: readonly string[]) => string> = {
  'mill-thin': ([a, b]) => `밑구멍의 지름(${a})이 나사의 안지름(${b})보다 가늡니다. 날의 골까지 살에 닿아 나사 밀이 부러질 수 있습니다.`,
  'mill-big': ([a, b]) => `밑구멍의 지름(${a})이 나사의 바깥지름(${b})에 너무 가깝습니다. 산이 거의 남지 않습니다.`,
  'mill-boss': ([a, b, c]) => `기둥의 지름(${a})은 ${b} ~ ${c}여야 합니다. 굵으면 너트가 들지 않고, 가늘면 산이 모자랍니다.`,
  'mill-root': ([a, b, c]) => `골의 지름(${a})은 이 나사의 산에서 ${b} ~ ${c}입니다. 나사와 날 끝의 폭을 확인하십시오.`,
  'mill-fit': ([a, b]) => `공구의 지름(${a})이 밑구멍(${b})에 들어가지 못하거나 한쪽 틈이 0.1 mm보다 좁습니다. 더 가는 나사 밀을 쓰십시오.`,
  'mill-floor': ([a, b, c]) => `공구의 끝이 Z${a}까지 내려가 바닥(Z${b})에서 ${c}만큼 떨어지지 못합니다. 나사를 얕게 하거나, 밑구멍을 깊게 하거나, 앞 끝이 짧은 나사 밀을 쓰십시오.`,
  'mill-neck': ([a, b]) => `목의 지름(${a})이 ${b}보다 가늘어야 합니다. 그대로면 목이 산의 꼭대기를 긁습니다.`,
  'mill-neck-none': ([a, b]) => `공구의 끝이 윗면에서 ${a} 내려가 날이 있는 길이(${b})보다 깊습니다. 목의 지름과 날 끝에서 굵은 자루까지의 길이를 넣으십시오.`,
  'mill-reach': ([a, b]) => `공구의 끝이 윗면에서 ${a} 내려가야 하는데 굵은 자루까지의 길이가 ${b}입니다. 자루가 부품에 닿습니다.`,
  'mill-share': ([a]) => `나눠 깎는 몫의 합이 100이 아닙니다(${a}).`,
  'mill-deep': ([a]) => `나사의 깊이(${a})가 0보다 깊지 않습니다.`,
  'mill-angle': ([a, b]) => `공구의 산은 ${a}도인데 이 나사의 산은 ${b}도입니다. 피치가 맞아도 산의 옆면이 닿지 않습니다. 각이 같은 나사 밀을 쓰십시오.`,
  'mill-upright': ([a]) => `곧게 놓인 산 ${a}개로 테이퍼 나사를 내면 산마다 지름이 같아 계단이 집니다. 한 산짜리나 1/16 테이퍼로 놓인 나사 밀을 쓰십시오.`,
  'mill-slant': ([a]) => `테이퍼로 놓인 산 ${a}개로 곧은 나사를 내면 위로 갈수록 굵게 팝니다. 한 산짜리나 곧은 나사 밀을 쓰십시오.`,
  'mill-male': () => '바깥 테이퍼 나사는 짓지 않습니다.',
  'mill-hand': ([a, b]) => `나사의 깊이(${a})가 손으로 조이는 길이와 더 조일 길이를 더한 것(${b})보다 얕습니다. 수나사가 끝에 걸려 조여지지 않습니다.`,
  'mill-cone': () => '테이퍼로 넓힌 밑구멍은 이 상자의 앞 가공으로 내지 못합니다. 「이미 깎아 둔 부품」으로 고르거나, 곧은 밑구멍으로 지으십시오.',
  'mill-shallow': ([a, b]) => `곧은 밑구멍(${a})이 가장 깊은 데의 골의 지름(${b})에 너무 가깝습니다. 거기서는 산이 거의 남지 않습니다. 나사를 얕게 하거나 밑구멍을 가늘게 하십시오.`,
  'mill-crest': ([a, b]) => `곧은 밑구멍(${a})이 기준면의 안지름(${b})보다 가늡니다. 끝만 깎는 날은 산의 꼭대기를 그대로 두므로, 입구의 산이 수나사의 골에 걸려 덜 들어갑니다. 밑구멍을 굵게 하거나 테이퍼로 넓히거나, 온 산형의 날을 쓰십시오.`,
};
export const MILL_FAULT: Record<Exclude<ThreadFault, 'over' | 'deep' | 'rapid'> | 'solid', string> = {
  helix: '다시 읽은 나선의 피치나 도는 쪽이나 시작하는 높이가 넣은 나사와 다릅니다.',
  turns: '산이 온전하지 않은 데가 있습니다.',
  pace: '날 끝의 빠르기가 넣은 이송과 다릅니다.',
  gauge: '기준면이나 기준 길이에서 잰 골의 지름이 규격의 테이퍼와 다릅니다.',
  solid: '나사 밀이 앞의 가공이 걷지 않은 살에 듭니다. 밑구멍을 먼저 뚫거나 기둥의 둘레를 먼저 깎으십시오. 이미 깎아 둔 부품이면 그렇게 고르십시오.',
};
/** 나사 밀링 하나에서 알아 둘 것. n = 화면의 가공 번호 */
export function threadNotes(n: string, p: CraftPart, c: CraftCut, fact: ThreadFact, len: (v: number) => string): string[] {
  const t = p.thread!;
  const m = c.thread!;
  const last = m.passes[m.passes.length - 1]!;
  // 테이퍼면 가장 깊은 산에서 가장 크다
  const over = overOf(t, p.tool.dia, t.depth - (t.pipe?.drop ?? 0));
  const { slope } = shapeOf(t);
  const inside = t.side === 'in';
  return [
    last.low === undefined
      ? `${n}번 가공의 나사 밀은 공구 가운데의 길이고 G41 · G42가 없습니다. 나선의 반지름은 ${len(last.r)}, 공구 가운데의 이송은 ${len(last.feed)}, 들어가고 나올 때는 ${len(last.slow)}입니다.`
      : `${n}번 가공의 나사 밀은 공구 가운데의 길이고 G41 · G42가 없습니다. 나선의 반지름은 가장 깊은 데에서 ${len(last.low)}, 기준면에서 ${len(last.r)}입니다. 이송도 그 반지름을 따라 ${len(last.feed)}에서 시작해 90도마다 바뀝니다.`,
    `${n}번 가공에서 공구의 끝은 Z${len(m.low)}까지 갑니다. 산은 깊이 ${len(fact.depth)}까지 모든 각에서 온전합니다.`,
    ...(m.passes.length > 1 ? [`${n}번 가공은 ${fmtInt(m.passes.length)}번에 나눠 깎습니다(골의 지름): ${m.passes.map((q) => len(q.dia)).join(', ')}`] : []),
    ...(t.rows > 1 && m.blocks > 1 ? [`${n}번 가공은 산 ${fmtInt(t.rows)}개를 함께 내며 ${len(t.rows * t.pitch)}씩 건너뛰어 ${fmtInt(m.blocks)}번 되풀이합니다.`] : []),
    inside
      ? `${n}번 가공에서 날은 나선을 따라 기울지 않으므로 골의 옆면을 한쪽에서 ${len(over)} 더 팝니다. 유효지름(${len(pitchDia(t.dia, t.pitch, shapeOf(t)))})이 ${len((2 * over) / slope)}쯤 커진 것과 같습니다. 가는 나사 밀일수록 작아집니다.`
      : `${n}번 가공에서 날은 나선을 따라 기울지 않으므로 골의 옆면을 한쪽에서 ${len(over)} 더 팝니다. 유효지름(${len(pitchDia(t.dia, t.pitch, shapeOf(t)))})이 ${len((2 * over) / slope)}쯤 작아진 것과 같습니다.`,
    ...(t.pipe && inside ? pipeNotes(n, p, fact, len) : [inside ? `${n}번 가공의 나사는 게이지로 재십시오. 빡빡하면 그만큼 「공구의 지름」을 줄이거나 「골의 지름」을 키워 다시 지으십시오. 앱은 나사의 등급에 맞는지 말하지 않습니다.` : `${n}번 가공의 나사는 게이지로 재십시오. 빡빡하면 그만큼 「공구의 지름」이나 「골의 지름」을 줄여 다시 지으십시오. 앱은 나사의 등급에 맞는지 말하지 않습니다.`]),
  ];
}
