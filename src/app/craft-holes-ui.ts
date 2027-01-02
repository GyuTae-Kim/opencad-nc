/**
 * 653차: 가공 짓기 상자의 「도면의 구멍 묶음」 — 도면에서 읽은 묶음(src/hole-sets.ts)을 보이고, 사람이 종류와 값을 확인하면 센터 · 드릴 · 카운터보어 · 탭의 차례와 깊이를 셈한다(src/craft-holes.ts).
 * 지은 글을 구멍마다 다시 재는 것은 src/craft-holes-check.ts, 상자와 글은 craft-ui.ts다.
 *
 * - 글과 그림에서 읽은 값은 칸에 넣어 두되, 묶음마다 도면과 같다고 표시해야 짓는다. 값을 고치면 표시가 풀린다.
 * - 밑구멍의 지름 · 회전수 · 이송 · 여유 · 거친 나사의 피치는 앱이 넣지 않는다. 셈으로 나오는 것은 보이기만 한다.
 * - 공구의 칸은 묶음에 넣은 지름과 나사마다 하나다: 여러 묶음이 같은 공구를 함께 쓴다.
 * - 655차: 나사를 탭 대신 나사 밀로 낼 수 있다(왼나사는 나사 밀로만). 나사 밀의 칸은 craft-thread-ui.ts다.
 * - 656차: 관용 나사는 나사 밀로만 짓는다. 규격의 값은 묶음마다 확인한다(craft-pipe-ui.ts). 둘째 물림에서는 첫 물림에서 뚫은 구멍에 나사도 낸다(나사 밀로만).
 * - 654차: 접시와 리머. 밀링의 둘째 물림(craft-flip-ui.ts)에서는 도면에서 뒷면의 것만 읽고, 앞 물림에서 뚫은 구멍에 자리만 팔 수 있다.
 */
import { MINOR, drillFor, millFor, reamFor, sinkFor, tapFor, tmillFor, type HoleJob, type HoleOp, type HoleReason, type HoleRole, type HoleSpec, type HoleTools, type HoleWhyNot } from '../craft-holes';
import type { HoleFault, HoleSeen } from '../craft-holes-check';
import { tapFault, type CraftDialect, type TapFault } from '../craft-write';
import type { HoleSet, HoleSheet, HoleWhy, HoleWork } from '../hole-sets';
import type { PipeText } from '../pipe-thread';
import { PIPE_NUMS, pipeBareNote, pipeLacks, pipeOf, pipeRows, pipeToolOf, type PipePick } from './craft-pipe-ui';
import { millCells, millIn, millLacks, millOf, threadIn, threadSize, threadWhy, type MillPick } from './craft-thread-ui';
import { h } from './dom';
import { ANY, COUNT, MONEY, SIZE, finiteIn, formOf, oneOf, sureOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
const SET_NUMS = ['dia', 'depth', 'tdepth', 'bdia', 'bdepth', 'mark', 'sdia', 'sangle', 'rdia', 'rdepth'] as const;
const TOOL_NUMS = ['h', 'spin', 'plunge', 'feed', 'side', 'down', 'angle', 'q', 'lead', 'point', 'tip', 'size', 'leave'] as const;
type SetNum = (typeof SET_NUMS)[number];
type ToolNum = (typeof TOOL_NUMS)[number];
/** 묶음 하나의 칸들. ids = 안쪽 원의 이름, sure = 확인했을 때의 값들, made = 앞 물림에서 뚫은 구멍에 자리나 나사만(654차 · 656차) */
type SetPick = Record<SetNum, Num> & PipePick & { ids: string[]; kind: '' | 'drill' | 'tap' | 'ream' | 'skip'; end: '' | 'thru' | 'blind'; thread: string; bore: 'none' | 'here' | 'far'; sink: 'none' | 'here' | 'far'; made: boolean; /** 655차: 탭 대신 나사 밀로 */ mill: boolean; sure: string };
/** 공구 하나의 칸들. dia = 낼 지름(카운터보어면 팔 지름, 탭이면 나사의 바깥지름, 접시면 온 각), size = 공구의 지름(센터 · 접시 · 카운터보어) */
type ToolPick = Record<ToolNum, Num> & { role: HoleRole; dia: number; pitch: number; call: string; /** 655차: 나사 밀의 칸들 */ mill?: MillPick; left?: boolean; /** 656차: 관용 나사의 갈래(같은 지름과 피치라도 Rc와 G는 다른 줄이다) */ pipe?: string };
const HOLE_NUMS = ['top', 'over', 'spare', 'under'] as const;
export type HolesPick = Record<(typeof HOLE_NUMS)[number], Num> & { sets: SetPick[]; tools: ToolPick[] };

const nums = <K extends string>(o: Record<string, unknown>, keys: readonly K[]): Record<K, Num> => Object.fromEntries(keys.map((k) => [k, finiteIn(o[k])])) as Record<K, Num>;
const text = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '');
export function holesIn(v: unknown): HolesPick {
  const o = plain(v) ? v : {};
  const list = (l: unknown): Record<string, unknown>[] => (Array.isArray(l) ? l.slice(0, 200).filter((x): x is Record<string, unknown> => plain(x)) : []);
  return {
    ...nums(o, HOLE_NUMS),
    sets: list(o.sets).map((s) => ({ ...nums(s, SET_NUMS), ...nums(s, PIPE_NUMS), ids: Array.isArray(s.ids) ? s.ids.filter((x): x is string => typeof x === 'string').slice(0, 1e5) : [], kind: oneOf(s.kind, ['', 'drill', 'tap', 'ream', 'skip'], ''), end: oneOf(s.end, ['', 'thru', 'blind'], ''), thread: text(s.thread, 40), bore: oneOf(s.bore, ['none', 'here', 'far'], 'none'), sink: oneOf(s.sink, ['none', 'here', 'far'], 'none'), made: s.made === true, mill: s.mill === true, sure: text(s.sure, 1e6) })),
    tools: list(o.tools).map((t) => ({ ...nums(t, TOOL_NUMS), ...(t.role === 'tmill' ? { mill: millIn(plain(t.mill) ? t.mill : {}), left: t.left === true, ...(typeof t.pipe === 'string' && t.pipe ? { pipe: t.pipe.slice(0, 8) } : {}) } : {}), role: oneOf(t.role, ['center', 'drill', 'bore', 'sink', 'ream', 'tap', 'tmill'], 'drill'), dia: finiteIn(t.dia) ?? 0, pitch: finiteIn(t.pitch) ?? 0, call: text(t.call, 32) })),
  };
}
/** 확인한 값들. 간직했다 다시 읽은 것과도 같아야 하므로 칸의 차례를 정해 적는다 */
const facts = (s: SetPick): string => JSON.stringify([s.ids, s.kind, s.end, s.thread, s.bore, s.sink, s.made, ...SET_NUMS.map((k) => s[k]), ...(s.mill ? ['mill'] : []), ...(PIPE_NUMS.some((k) => s[k] !== null) ? [PIPE_NUMS.map((k) => s[k])] : [])]);
const isSure = (s: SetPick): boolean => s.sure === facts(s);
/** 654차: 어느 물림의 칸인가. one = 한 번만 물림, front · rear = 두 번 물릴 때의 첫 물림과 둘째 물림 */
export type HoleSide = 'one' | 'front' | 'rear';
/** 도면에서 읽은 묶음들을 칸으로. 두 번 물리면 구멍째 뒷면의 것은 둘째 물림에만 둔다 */
export function picksOf(sets: readonly HoleSet[], inch: boolean, side: HoleSide = 'one'): SetPick[] {
  const rear = side === 'rear';
  const r = (v: Num): Num => (v === null ? null : Number(v.toFixed(inch ? 4 : 3)));
  return sets.flatMap((s): SetPick[] => {
    const w: HoleWork | null = rear ? s.rear : s;
    if (!w || (side === 'front' && s.rear && !s.rear.made)) return [];
    return [{
      ids: s.spots.map((q) => q.id),
      kind: w.kind ?? '',
      end: w.end ?? '',
      dia: r(w.dia),
      depth: r(w.depth),
      thread: w.thread?.name ?? '',
      tdepth: r(w.thread?.depth ?? null),
      bore: !w.bore ? 'none' : w.bore.far ? 'far' : 'here',
      bdia: r(w.bore?.dia ?? null),
      bdepth: r(w.bore?.depth ?? null),
      sink: !w.sink ? 'none' : w.sink.far ? 'far' : 'here',
      sdia: r(w.sink?.dia ?? null),
      sangle: w.sink?.angle ?? null,
      rdia: r(w.ream?.dia ?? null),
      rdepth: r(w.ream?.depth ?? null),
      made: rear && s.rear!.made,
      mill: !!w.thread?.pipe,
      tpi: null,
      base: null,
      gauge: null,
      more: null,
      mark: null,
      sure: '',
    }];
  });
}
export interface HolesHost {
  inch(): boolean;
  dialect(): CraftDialect | '';
  rigid(): '' | 'm29' | 'set';
  setRigid(v: '' | 'm29' | 'set'): void;
  pick(): HolesPick;
  put(patch: Partial<HolesPick>): void;
  /** 도면에서 읽은 묶음들(도면이 없거나 단위를 고르지 않았으면 null) */
  read(): HoleSheet | null;
  /** 이름들의 번호의 글과, 적은 번호의 이름들, 이 도면에 없는 것의 수 */
  numbers(ids: readonly string[]): string;
  named(t: string): string[];
  gone(ids: readonly string[]): number;
  side: HoleSide;
  /** 654차: 두 물림으로 지으면 받침까지의 거리는 물림의 칸에서 온다(그 칸이 비었으면 null) */
  under?(): Num;
  /** 이름들의 작업 좌표의 자리 */
  spots(ids: readonly string[]): [number, number][];
  changed(): void;
}
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
const LABEL = { top: '구멍의 윗면 Z', over: '관통이면 온 지름이 바닥을 지나 더 나갈 거리', spare: '탭이나 리머의 끝에서 드릴 바닥까지의 여유', under: '소재의 바닥에서 받침까지의 거리', dia: '드릴의 지름', depth: '온 지름의 깊이', pilot: '드릴의 깊이', thread: '나사', tdepth: '나사의 깊이', bdia: '카운터보어의 지름', bdepth: '카운터보어의 깊이', mark: '센터 자국의 지름', sdia: '접시의 지름', sangle: '접시의 각', rdia: '리머의 지름', rdepth: '리머의 깊이', call: '공구 번호', h: '길이 보정 번호(H)', spin: '회전수', plunge: '내려가는 이송', feed: '깎는 이송', side: '옆으로 먹는 폭', down: '한 번에 내려가는 깊이', angle: '내려가는 각', q: '한 번에 들어가는 깊이', lead: '앞 끝의 온전하지 않은 산의 수', point: '끝의 각', blade: '날의 각', tip: '끝 지름', size: '공구의 지름', widest: '가장 굵은 데의 지름', slant: '앞 끝의 기운 길이', leave: '지름으로 남길 살' } as const;

/** 묶음들이 쓰는 공구: 낼 지름과 나사마다 하나 */
interface Want {
  role: HoleRole;
  dia: number;
  pitch: number;
  name: string;
  left: boolean;
  pipe: PipeText | null;
}
function wanted(p: HolesPick, inch: boolean): Want[] {
  const out: ReturnType<typeof wanted> = [];
  const add = (role: HoleRole, dia: number, pitch = 0, name = '', left = false, pipe: PipeText | null = null): void => {
    if (!out.some((t) => t.role === role && same(t.dia, dia) && same(t.pitch, pitch) && t.left === left && t.pipe?.kind === pipe?.kind)) out.push({ role, dia, pitch, name, left, pipe });
  };
  const all = p.sets.filter((s) => s.kind && s.kind !== 'skip');
  const on = all.filter((s) => !s.made);
  if (on.some((s) => s.mark !== null)) add('center', 0);
  for (const s of on) if (s.dia !== null) add('drill', s.dia);
  for (const s of all) if (s.bore === 'here' && s.bdia !== null) add('bore', s.bdia);
  for (const s of all) if (s.sink === 'here' && s.sangle !== null) add('sink', s.sangle);
  for (const s of on) if (s.kind === 'ream' && s.rdia !== null) add('ream', s.rdia);
  for (const s of all) {
    const t = s.kind === 'tap' ? threadIn(s.thread, inch) : null;
    const size = threadSize(t, s, inch);
    if (size && (s.mill || (!s.made && !t!.pipe))) add(s.mill ? 'tmill' : 'tap', size.dia, size.pitch, t!.name, s.mill && t!.left, t!.pipe);
  }
  const rank = { center: 0, drill: 1, bore: 2, sink: 3, ream: 4, tap: 5, tmill: 6 };
  return out.sort((a, b) => rank[a.role] - rank[b.role] || a.dia - b.dia || a.pitch - b.pitch);
}
const toolOf = (p: HolesPick, w: Want): ToolPick | undefined => p.tools.find((t) => t.role === w.role && same(t.dia, w.dia) && same(t.pitch, w.pitch) && !!t.left === w.left && (t.pipe ?? '') === (w.pipe?.kind ?? ''));

const WHY: Record<Exclude<HoleWhy['text'], 'odd' | 'stop'>, (v: readonly string[]) => string> = {
  none: () => '이 구멍에 이어진 글이 없습니다. 도면을 보고 종류를 고르십시오.',
  count: ([a, b]) => `글의 개수는 ${a}인데 모양이 같은 구멍은 ${b}곳입니다. 번호를 확인하십시오.`,
  spread: ([a]) => `글에 개수가 없어, 모양이 같은 ${a}곳을 모두 이 글의 구멍으로 보았습니다.`,
  differs: ([a]) => `글의 지름 ${a}이(가) 그림의 원과 다릅니다. 종류를 정하지 않았습니다.`,
  mixed: () => '모양이 같은 구멍에 서로 다른 글이 붙어 있습니다. 글이 가리킨 것 말고는 어느 것인지 몰라 따로 두었습니다. 번호를 맞는 묶음으로 옮기십시오.',
  far: () => '뒷면의 것으로 보입니다(숨은선의 원이나 뒷면이라는 글). 이 면에서 팔 것인지 확인하십시오.',
  both: () => '양면에 파라는 글입니다. 이 면의 것만 팝니다.',
  twice: () => '한 글에 구멍의 지름이 둘 적혀 있어 종류를 정하지 않았습니다.',
};
const STOP: Record<Extract<HoleWhy, { text: 'stop' }>['stop'], string> = {
  pipe: '관용 나사입니다. 탭으로는 짓지 않습니다. 종류를 「나사」로 고르면 나사 밀로 짓습니다. 글에 적힌 호칭과 깊이는 나사의 칸에 넣어 두었습니다.',
  left: '왼나사입니다. 탭으로는 짓지 않습니다. 종류를 「나사」로, 나사를 내는 법을 「나사 밀」로 고르고 나사 칸에 M8X1.25 LH처럼 적으십시오.',
  insert: '인서트를 넣을 나사입니다. 밑구멍과 탭의 크기가 적힌 나사와 다르므로 정하지 않았습니다.',
  ream: '리머를 쓰라는 글인데 어느 지름이 리머의 것인지 읽지 못했습니다.',
};
const BY: Record<'size' | 'lead' | 'dim', string> = { size: '크기가 이 구멍에만 맞아 이은 글', lead: '지시선이 가리킨 글', dim: '지름 치수의 글' };

/** 상자의 칸들. 값이 바뀌면 다시 그리고, 고르던 칸으로 초점을 돌린다 */
export class HolesCard {
  readonly el = h('div', { class: 'cr-holes' });
  constructor(private readonly host: HolesHost) {
    this.draw();
  }
  private len(v: number): string {
    return fmtNum(v, this.host.inch() ? 4 : 3);
  }
  draw(): void {
    const active = this.el.contains(document.activeElement) ? document.activeElement! : null;
    const named = (e: Element): string => e.getAttribute('aria-label') ?? e.textContent!;
    const groups = (): Element[] => [...this.el.querySelectorAll('[data-at]')];
    const at = active?.closest('[data-at]')?.getAttribute('data-at') ?? '';
    const kept = active && named(active);
    const p = this.host.pick();
    const inch = this.host.inch();
    const f = formOf(() => {});
    const u = inch ? 'inch' : 'mm';
    const l = (t: string): string => `${t}(${u})`;
    const put = (patch: Partial<HolesPick>): void => {
      this.host.put(patch);
      this.draw();
      this.host.changed();
    };
    const read = this.host.read();
    const rear = this.host.side === 'rear';
    const found = read ? picksOf(read.sets, inch, this.host.side) : [];
    const again = h('button', { class: 'btn small', type: 'button', disabled: !found.length }, p.sets.length ? '도면에서 다시 읽기' : '도면에서 구멍 읽기');
    again.addEventListener('click', () => put({ sets: found }));
    const all = (key: (typeof HOLE_NUMS)[number], shown: string, range: typeof ANY | typeof MONEY): HTMLElement => f.num(LABEL[key], shown, p[key], range, (x) => put({ [key]: x }), '', key);
    const rows: (HTMLElement | null)[] = [
      h('p', { class: 'ce-note' }, rear ? '도면에서 뒷면의 것으로 읽은 구멍입니다(숨은선의 원, 뒷면이나 아랫면이라는 글). 번호와 자리는 앞에서 본 도면의 것이고, 앱이 뒤집어 씁니다.' : '가운데가 같은 원을 한 구멍으로 묶고, 곁의 글에서 종류를 읽었습니다. 묶음마다 도면과 견주어 보고 맞다고 표시하십시오.'),
      h('div', { class: 'share-actions' }, again, !read ? h('span', { class: 'ce-note' }, '위에서 도면을 열고 단위를 고르십시오.') : found.length ? null : h('span', { class: 'ce-note' }, rear ? '도면에서 뒷면의 구멍으로 읽은 것이 없습니다.' : '도면에 구멍으로 볼 원이 없습니다.')),
      read?.lost.length ? h('p', { class: 'ce-note' }, h('span', {}, '어느 구멍의 것인지 몰라 잇지 않은 글'), ': ', h('b', { translate: 'no' }, read.lost.slice(0, 20).map((n) => n.replace(/\n/g, ' ')).join(' | ') + (read.lost.length > 20 ? ' …' : ''))) : null,
      f.row('높이와 여유', h('span', {}, '높이와 여유'), all('top', LABEL.top, ANY), all('over', l(LABEL.over), MONEY), p.sets.some((s) => s.kind === 'tap' || s.kind === 'ream') ? all('spare', l(LABEL.spare), MONEY) : null, this.host.under ? null : all('under', l(LABEL.under), MONEY)),
      ...p.sets.map((_, k) => this.set(k, f, u, put)),
    ];
    const need = wanted(p, inch);
    if (need.length) rows.push(h('h5', {}, '공구'));
    for (const w of need) rows.push(this.tool(w, f, u, put));
    const tap = need.some((w) => w.role === 'tap');
    if (tap && this.host.dialect() === 'fanuc')
      rows.push(
        f.row(
          '강성 탭',
          h('span', {}, '강성 탭'),
          f.field('강성 탭을 켜는 법', f.pick('강성 탭을 켜는 법', this.host.rigid(), [['', '고르십시오'], ['m29', '앞줄에 M29 S를 적음'], ['set', '기계의 설정이 강성이라 G84만']], (v) => {
            this.host.setRigid(v as '' | 'm29' | 'set');
            this.draw();
            this.host.changed();
          })),
          h('span', { class: 'ce-note' }, '기계의 설명서에서 강성 탭(Rigid Tapping)을 켜는 법을 확인하십시오. 강성이 아닌 기계에서 이 글을 돌리면 탭이 부러집니다.'),
        ),
      );
    this.el.replaceChildren(...rows.filter((x) => x !== null));
    if (kept === null) return;
    const root = at ? groups().find((g) => g.getAttribute('data-at') === at) : this.el;
    [...(root?.querySelectorAll<HTMLElement>('button, input, select') ?? [])].find((e) => named(e) === kept)?.focus({ preventScroll: true });
  }
  /** 묶음 하나 */
  private set(k: number, f: ReturnType<typeof formOf>, u: string, put: (patch: Partial<HolesPick>) => void): HTMLElement {
    const p = this.host.pick();
    const s = p.sets[k]!;
    const inch = this.host.inch();
    const l = (t: string): string => `${t}(${u})`;
    const change = (patch: Partial<SetPick>): void => {
      // 다른 묶음에 적은 번호를 여기에 적으면 거기서 빠진다
      const own = new Set(patch.ids ?? []);
      put({ sets: p.sets.map((q, i) => (i === k ? { ...q, ...patch } : patch.ids && q.ids.some((id) => own.has(id)) ? { ...q, ids: q.ids.filter((id) => !own.has(id)) } : q)) });
    };
    const num = (key: SetNum, label: string, shown: string, range: typeof SIZE | typeof MONEY, holder = ''): HTMLElement => f.num(label, shown, s[key], range, (x) => change({ [key]: x }), holder, key);
    const of = this.host.read()?.sets.find((q) => q.spots.some((o) => s.ids.includes(o.id)));
    const spot = of?.spots.find((o) => s.ids.includes(o.id));
    const dias = spot ? [...spot.solid.map((v) => `⌀${this.len(v)}`), ...spot.hidden.map((v) => `⌀${this.len(v)}`), ...(spot.arc === null ? [] : [`⌀${this.len(spot.arc)}`])] : [];
    const t = s.kind === 'tap' ? threadIn(s.thread, inch) : null;
    const size = threadSize(t, s, inch);
    const on = s.kind !== '' && s.kind !== 'skip';
    const cut = on && !s.made;
    const rear = this.host.side === 'rear';
    // 뒷면의 칸에서는 뒷면의 것이라는 말이 경고가 아니다
    const whys = (of?.why ?? []).filter((w) => !rear || (w.text !== 'far' && w.text !== 'both'));
    const seats = [['none', '없음'], ['here', '이 면에서 팜'], ['far', rear ? '앞면의 것이라 파지 않음' : '뒷면의 것이라 파지 않음']] as const;
    const nos = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 2000, 'aria-label': '구멍의 번호', value: this.host.numbers(s.ids), disabled: !this.host.read() });
    nos.addEventListener('change', () => change({ ids: this.host.named(nos.value) }));
    const coarse = t && !t.pipe && t.pitch === null && t.coarse !== null ? t.coarse : null;
    const take = h('button', { class: 'btn small', type: 'button' }, '이 피치로 넣기');
    take.addEventListener('click', () => change({ thread: `${t!.name}X${Number((coarse! * (inch ? 25.4 : 1)).toFixed(3))}` }));
    const why = (w: HoleWhy): HTMLElement => h('li', {}, w.text === 'odd' ? h('span', {}, h('span', {}, '읽지 못한 낱말'), ': ', h('span', { translate: 'no' }, w.words.join(' '))) : h('span', {}, w.text === 'stop' ? (w.stop === 'pipe' && !(of?.thread ?? of?.rear?.thread)?.pipe ? threadWhy(of?.notes[0] ?? 'NPTF 1/4') : STOP[w.stop]) : WHY[w.text](w.at.map((v) => (w.text === 'differs' ? `⌀${this.len(v)}` : fmtInt(v))))));
    return h(
      'section',
      { class: 'cr-set', role: 'group', 'aria-label': `${fmtInt(k + 1)}번 묶음`, 'data-at': `s${k}`, 'data-in': `s${s.ids[0] ?? k}`, 'data-title': `${fmtInt(k + 1)}번 묶음` },
      h('h5', {}, h('span', {}, `${fmtInt(k + 1)}번 묶음`), ' — ', h('span', {}, `구멍 ${fmtInt(s.ids.length)}곳`), ...(dias.length ? [', ', h('span', { translate: 'no' }, dias.join(' · '))] : [])),
      of?.notes.length ? h('p', { class: 'ce-note' }, h('span', {}, of.by ? BY[of.by] : '이 모양의 구멍에 붙은 글'), ': ', h('b', { translate: 'no' }, of.notes.map((n) => n.replace(/\n/g, ' ')).join(' | '))) : null,
      whys.length ? h('ul', { class: 'rs-why' }, ...whys.map(why)) : null,
      f.row(
        '구멍',
        h('span', {}, '구멍'),
        f.field('구멍의 번호', nos),
        f.pick('종류', s.kind, [['', '종류를 고르십시오'], ['drill', '구멍'], ['tap', '나사'], ['ream', '리머'], ['skip', '이 상자에서 뚫지 않음']], (v) => change({ kind: v as SetPick['kind'] })),
        on && rear ? f.field('구멍을 내는 물림', f.pick('구멍을 내는 물림', s.made ? 'made' : 'here', [['here', '이 물림에서 뚫음'], ['made', '첫 물림에서 뚫은 구멍에 자리나 나사만']], (v) => change({ made: v === 'made' }))) : null,
        on && s.made ? num('dia', '나 있는 구멍의 지름', l('나 있는 구멍의 지름'), SIZE) : null,
        ...(cut
          ? [
              f.pick('구멍의 끝', s.end, [['', '관통인지 고르십시오'], ['thru', '관통'], ['blind', '막힘']], (v) => change({ end: v as SetPick['end'] })),
              num('dia', LABEL.dia, l('드릴의 지름'), SIZE),
              s.end === 'blind' ? (s.kind === 'tap' || s.kind === 'ream' ? num('depth', LABEL.pilot, l('드릴의 깊이(도면에 적혔을 때만. 온 지름)'), SIZE, '셈으로') : num('depth', LABEL.depth, l('온 지름의 깊이'), SIZE)) : null,
            ].filter((x) => x !== null)
          : []),
      ),
      s.kind === 'ream' && cut ? f.row('리머', h('span', {}, '리머'), num('rdia', LABEL.rdia, l('리머의 지름'), SIZE), num('rdepth', LABEL.rdepth, l('리머의 깊이(온전히 넓힐 데까지)'), SIZE, s.end === 'thru' ? '바닥까지' : ''), h('span', { class: 'ce-note' }, '끼워 맞춤의 공차는 리머가 냅니다. 도면의 공차에 맞는 리머인지 확인하십시오.')) : null,
      s.kind === 'tap' && on
        ? f.row(
            '나사',
            h('span', {}, '나사'),
            f.text('나사', '나사(M8X1.25 · 1/4-20 UNC · Rc1/4 · NPT1/4-18)', s.thread, (v) => change({ thread: threadIn(v, inch)?.name ?? v }), '', 'thread'),
            f.field('나사를 내는 법', f.pick('나사를 내는 법', s.mill ? 'mill' : 'tap', [['tap', '탭'], ['mill', '나사 밀']], (v) => change({ mill: v === 'mill' }))),
            num('tdepth', LABEL.tdepth, l('나사의 깊이(온전한 산)'), SIZE, s.end === 'thru' || (s.made && s.end !== 'blind') ? '바닥까지' : ''),
            s.thread && !t ? h('span', { class: 'ce-note' }, threadWhy(s.thread)) : null,
            coarse === null ? null : h('span', { class: 'ce-note' }, h('span', {}, `피치가 적혀 있지 않습니다. 이 크기의 거친 나사는 피치가 ${Number((coarse * (inch ? 25.4 : 1)).toFixed(3))} mm입니다.`), ' ', take),
            t?.pitch ? h('span', { class: 'ce-note' }, `바깥지름 − 피치 = ${this.len(t.dia - t.pitch)}, 나사의 안지름 = ${this.len(t.dia - MINOR * t.pitch)}. 드릴의 지름은 탭 회사의 표에서 고르십시오.`) : null,
            t?.pipe && size ? h('span', { class: 'ce-note' }, pipeBareNote(t.pipe, size, s.tdepth, (v) => this.len(v))) : null,
            t?.pipe && !s.mill ? h('span', { class: 'ce-note' }, '관용 나사는 나사 밀로만 짓습니다.') : t?.left && !s.mill ? h('span', { class: 'ce-note' }, '왼나사는 나사 밀로만 짓습니다.') : s.made && !s.mill ? h('span', { class: 'ce-note' }, '첫 물림에서 뚫은 구멍의 나사는 나사 밀로만 짓습니다.') : null,
          )
        : null,
      t?.pipe ? pipeRows(f, u, (v) => this.len(v), t.pipe, s, inch, change) : null,
      on
        ? f.row(
            '카운터보어와 센터',
            h('span', {}, '카운터보어와 센터'),
            f.field('카운터보어', f.pick('카운터보어', s.bore, seats, (v) => change({ bore: v as SetPick['bore'] }))),
            ...(s.bore === 'here' ? [num('bdia', LABEL.bdia, l('카운터보어의 지름'), SIZE), num('bdepth', LABEL.bdepth, l('카운터보어의 깊이'), SIZE)] : []),
            f.field('접시', f.pick('접시', s.sink, seats, (v) => change({ sink: v as SetPick['sink'] }))),
            ...(s.sink === 'here' ? [num('sdia', LABEL.sdia, l('접시의 지름'), SIZE), num('sangle', LABEL.sangle, '접시의 각(온 각, 도)', SIZE)] : []),
            cut ? num('mark', LABEL.mark, l('센터 자국의 지름(모따기를 겸하면 그 지름)'), SIZE, '없음') : null,
          )
        : null,
      on ? sureOf(f.check('이 묶음의 번호와 종류와 값이 도면과 같습니다', isSure(s), (x) => put({ sets: p.sets.map((q, i) => (i === k ? { ...q, sure: x ? facts(q) : '' } : q)) }))) : null,
    );
  }
  private title(w: Want): HTMLElement {
    return toolTitle(w, this.len(w.dia));
  }
  /** 공구 하나의 줄 */
  private tool(w: Want, f: ReturnType<typeof formOf>, u: string, put: (patch: Partial<HolesPick>) => void): HTMLElement {
    const p = this.host.pick();
    const t = toolOf(p, w) ?? { ...nums({}, TOOL_NUMS), role: w.role, dia: w.dia, pitch: w.pitch, call: '', ...(w.role === 'tmill' ? { left: w.left, mill: millIn({}), ...(w.pipe ? { pipe: w.pipe.kind! } : {}) } : {}) };
    const change = (patch: Partial<ToolPick>): void => put({ tools: [...p.tools.filter((q) => q !== toolOf(p, w)), { ...t, ...patch }] });
    const num = (key: ToolNum, label: string, shown: string, range: typeof SIZE | typeof MONEY | typeof COUNT, holder = ''): HTMLElement => f.num(label, shown, t[key], range, (x) => change({ [key]: x }), holder, key);
    const l = (x: string): string => `${x}(${u})`;
    const byNumber = this.host.dialect() !== 'siemens' && this.host.dialect() !== 'heidenhain';
    const thin = w.role === 'bore' && t.size !== null && t.size < w.dia - 1e-6;
    const row = f.row(
      w.role === 'center' ? '센터' : w.role === 'tap' || w.role === 'tmill' ? `${w.name}` : w.role === 'sink' ? '접시' : `⌀${this.len(w.dia)}`,
      this.title(w),
      f.text(LABEL.call, byNumber ? '공구 번호' : '공구 번호나 이름', t.call, (call) => change({ call }), '', 'call'),
      byNumber ? num('h', LABEL.h, '길이 보정 번호(H)', COUNT, '공구 번호') : null,
      ...(w.role === 'center' ? [num('size', LABEL.widest, l('가장 굵은 데의 지름'), SIZE), num('point', LABEL.blade, '날의 각(온 각, 도)', SIZE), num('tip', LABEL.tip, l('끝 지름(뾰족하면 0)'), MONEY)] : []),
      ...(w.role === 'sink' ? [num('size', LABEL.widest, l('가장 굵은 데의 지름'), SIZE), num('tip', LABEL.tip, l('끝 지름(뾰족하면 0)'), MONEY)] : []),
      ...(w.role === 'ream' ? [num('lead', LABEL.slant, l('앞 끝의 기운 길이'), MONEY), num('leave', LABEL.leave, l('앞 드릴 뒤에 지름으로 남길 살'), SIZE)] : []),
      w.role === 'drill' ? num('point', LABEL.point, '끝의 각(온 각, 도)', SIZE) : null,
      w.role === 'bore' ? num('size', LABEL.size, l('공구의 지름(평 엔드밀)'), SIZE) : null,
      w.role === 'tap' ? num('lead', LABEL.lead, '앞 끝의 온전하지 않은 산의 수', SIZE) : null,
      ...(w.role === 'tmill' ? millCells(f, u, (v) => this.len(v), t.mill!, w, 'in', (patch) => change({ mill: { ...t.mill!, ...patch } })) : [num('spin', LABEL.spin, '회전수', COUNT)]),
      w.role === 'tmill' ? null : w.role === 'tap' ? h('span', { class: 'ce-note' }, t.spin === null ? '이송은 피치 × 회전수로 셈합니다.' : `이송은 피치 × 회전수 = ${this.len(w.pitch * t.spin)}(${u}/min)입니다.`) : num('plunge', LABEL.plunge, w.role === 'ream' ? `들어가고 나오는 이송(${u}/min)` : `내려가는 이송(${u}/min)`, SIZE),
      w.role === 'drill' ? num('q', LABEL.q, l('한 번에 들어가는 깊이'), SIZE, '나누지 않음') : null,
      ...(thin ? [num('feed', LABEL.feed, `깎는 이송(${u}/min)`, SIZE), num('side', LABEL.side, l('옆으로 먹는 폭'), SIZE), num('down', LABEL.down, l('한 번에 내려가는 깊이'), SIZE), num('angle', LABEL.angle, '내려가는 각(도)', SIZE)] : []),
    );
    const at = `t${w.role}${w.dia}x${w.pitch}${w.left ? 'L' : ''}${w.pipe?.kind ?? ''}`;
    row.setAttribute('data-at', at);
    row.setAttribute('data-in', at);
    row.setAttribute('data-title', [...this.title(w).childNodes].map((n) => n.textContent!.trim()).filter(Boolean).join(' · '));
    return row;
  }
}
export const ROLE: Record<HoleRole, string> = { center: '센터', drill: '드릴', bore: '카운터보어', sink: '접시', ream: '리머', tap: '탭 가공', tmill: '나사 밀' };
/** 공구의 이름. size = 낼 지름(접시면 온 각) */
const toolTitle = (w: { role: HoleRole; name: string }, size: string): HTMLElement => (w.role === 'center' ? h('span', {}, '센터') : h('span', {}, h('span', {}, ROLE[w.role]), ' ', h('span', { translate: 'no' }, w.role === 'tap' || w.role === 'tmill' ? w.name : w.role === 'sink' ? `${size}°` : `⌀${size}`)));

/** 비어 있거나 도면과 맞지 않는 것들: 묶음마다 · 공구마다 */
export function holeLacks(host: HolesHost): (string | Node)[] {
  const p = host.pick();
  const read = host.read();
  if (!read) return ['도면'];
  const inch = host.inch();
  const on = p.sets.map((s, k) => [s, k] as const);
  const works = (s: SetPick): boolean => s.kind !== '' && s.kind !== 'skip';
  if (!on.some(([s]) => works(s) || !s.kind)) return ['뚫을 묶음'];
  const line = (name: Node, l: readonly string[]): void => {
    if (l.length) out.push(h('span', {}, h('b', {}, name), ': ', ...l.flatMap((t, i) => [...(i ? [', '] : []), h('span', {}, t)])));
  };
  const out: (string | Node)[] = [LABEL.top, ...(on.some(([s]) => s.end === 'thru' && s.kind !== 'skip' && !s.made) ? [LABEL.over, ...(host.under ? [] : [LABEL.under])] : []), ...(on.some(([s]) => (s.kind === 'tap' || s.kind === 'ream') && !s.made) ? [LABEL.spare] : [])].filter((t) => p[t === LABEL.top ? 'top' : t === LABEL.over ? 'over' : t === LABEL.under ? 'under' : 'spare'] === null);
  for (const [s, k] of on) {
    if (s.kind === 'skip') continue;
    const t = s.kind === 'tap' ? threadIn(s.thread, inch) : null;
    const gone = host.gone(s.ids);
    const miss = [
      ...(s.ids.length ? (gone ? [`이 도면에 없는 구멍 ${fmtInt(gone)}개`] : []) : ['구멍의 번호']),
      ...(s.kind ? [] : ['종류']),
      ...(s.kind
        ? [
            ...(s.end || s.made ? [] : ['관통인지 막힘인지']),
            ...(s.dia === null ? [s.made ? '나 있는 구멍의 지름' : LABEL.dia] : []),
            ...(s.kind === 'drill' && s.end === 'blind' && s.depth === null && !s.made ? [LABEL.depth] : []),
            ...(s.kind === 'ream' && !s.made ? [...(s.rdia === null ? [LABEL.rdia] : []), ...(s.end === 'blind' && s.rdepth === null ? [LABEL.rdepth] : [])] : []),
            ...(s.sink === 'here' ? [...(s.sdia === null ? [LABEL.sdia] : []), ...(s.sangle === null ? [LABEL.sangle] : [])] : []),
            ...(s.kind === 'tap' ? [...(t ? (t.pipe ? pipeLacks(t.pipe, s) : t.pitch === null ? ['나사의 피치'] : []) : [LABEL.thread]), ...(s.end === 'blind' && s.tdepth === null ? [LABEL.tdepth] : [])] : []),
            ...(s.bore === 'here' ? [...(s.bdia === null ? [LABEL.bdia] : []), ...(s.bdepth === null ? [LABEL.bdepth] : [])] : []),
          ]
        : []),
    ];
    line(h('span', {}, `${fmtInt(k + 1)}번 묶음`), miss.length || isSure(s) ? miss : ['도면과 같다는 표시']);
  }
  const grbl = host.dialect() === 'grbl';
  for (const w of wanted(p, inch)) {
    const t = toolOf(p, w);
    const thin = w.role === 'bore' && t?.size != null && t.size < w.dia - 1e-6;
    if (w.role === 'tmill') {
      line(toolTitle(w, ''), [...(grbl || t?.call.trim() ? [] : [LABEL.call]), ...millLacks(t?.mill, 'in', !!w.pipe)]);
      continue;
    }
    const keys: [ToolNum, string][] = [...(w.role === 'center' ? ([['size', LABEL.widest], ['point', LABEL.blade], ['tip', LABEL.tip]] as const) : []), ...(w.role === 'drill' ? ([['point', LABEL.point]] as const) : []), ...(w.role === 'bore' ? ([['size', LABEL.size]] as const) : []), ...(w.role === 'sink' ? ([['size', LABEL.widest], ['tip', LABEL.tip]] as const) : []), ...(w.role === 'ream' ? ([['lead', LABEL.slant], ['leave', LABEL.leave]] as const) : []), ...(w.role === 'tap' ? ([['lead', LABEL.lead]] as const) : ([['plunge', LABEL.plunge]] as const)), ['spin', LABEL.spin], ...(thin ? ([['feed', LABEL.feed], ['side', LABEL.side], ['down', LABEL.down], ['angle', LABEL.angle]] as const) : [])] as [ToolNum, string][];
    line(toolTitle(w, fmtNum(w.dia, inch ? 4 : 3)), [...(grbl || t?.call.trim() ? [] : [LABEL.call]), ...keys.flatMap(([k, n]) => (t?.[k] == null ? [n] : []))]);
  }
  return out;
}
/** 셈에 넘길 것(빈 칸이 없을 때만). no = 셈의 몇째 묶음이 화면의 몇째 묶음인가 */
export function holeJob(host: HolesHost, bottom: number, callOf: (t: string) => string): { job: HoleJob; no: number[] } {
  const p = host.pick();
  const inch = host.inch();
  const no = p.sets.flatMap((s, k) => (s.kind && s.kind !== 'skip' ? [k] : []));
  const sets = no.map((k): HoleSpec => {
    const s = p.sets[k]!;
    const t = s.kind === 'tap' ? threadIn(s.thread, inch)! : null;
    const size = threadSize(t, s, inch);
    return { spots: host.spots(s.ids), kind: s.kind as HoleSpec['kind'], ...(s.made ? { made: true } : {}), end: s.made ? 'thru' : (s.end as HoleSpec['end']), dia: s.dia!, depth: s.end === 'blind' ? s.depth : null, thread: t && { ...size!, depth: s.tdepth, ...(s.mill ? { mill: true } : {}), ...(t.left ? { left: true } : {}), ...(t.pipe ? { pipe: pipeOf(t.pipe, s) } : {}) }, bore: s.bore === 'here' ? { dia: s.bdia!, depth: s.bdepth! } : null, sink: s.sink === 'here' ? { dia: s.sdia!, angle: s.sangle! } : null, ream: s.kind === 'ream' && !s.made ? { dia: s.rdia!, depth: s.rdepth } : null, mark: s.made ? null : s.mark };
  });
  const tools: Required<HoleTools> = { center: null, drills: [], mills: [], taps: [], sinks: [], reams: [], tmills: [] };
  const bare = host.dialect() === 'siemens' || host.dialect() === 'heidenhain' || host.dialect() === 'grbl';
  for (const w of wanted(p, inch)) {
    const t = toolOf(p, w)!;
    const bit = { call: callOf(t.call), h: bare ? null : t.h, spin: t.spin!, plunge: t.plunge ?? 0 };
    if (w.role === 'center') tools.center = { ...bit, dia: t.size!, cone: { point: t.point!, tip: t.tip! } };
    else if (w.role === 'drill') tools.drills.push({ ...bit, dia: w.dia, point: t.point!, q: t.q });
    else if (w.role === 'bore') tools.mills.push({ ...bit, dia: same(t.size!, w.dia) ? w.dia : t.size!, bore: w.dia, feed: t.feed ?? 0, side: t.side ?? 0, down: t.down ?? 0, angle: Math.min(80, t.angle ?? 0) });
    else if (w.role === 'sink') tools.sinks.push({ ...bit, dia: t.size!, cone: { point: w.dia, tip: t.tip! } });
    else if (w.role === 'ream') tools.reams.push({ ...bit, dia: w.dia, lead: t.lead!, leave: t.leave! });
    else if (w.role === 'tmill') tools.tmills.push({ ...bit, spin: t.mill!.spin!, plunge: t.mill!.plunge!, dia: w.dia, pitch: w.pitch, left: w.left, size: t.mill!.size!, name: w.name, ...millOf(t.mill!, w.dia), ...(w.pipe ? { pipe: { kind: w.pipe.kind!, ...pipeToolOf(t.mill!) } } : {}) });
    else tools.taps.push({ ...bit, dia: w.dia, pitch: w.pitch, lead: t.lead!, name: w.name });
  }
  return { job: { top: p.top!, bottom, over: p.over ?? 0, spare: p.spare ?? 0, under: host.under ? host.under() : p.under, sets, tools, mm: inch ? 25.4 : 1 }, no };
}

const REASON: Record<HoleReason, (v: readonly string[]) => string> = {
  'pilot-big': ([a, b]) => `드릴의 지름(${a})이 나사의 바깥지름(${b})보다 가늘지 않습니다. 산이 남지 않습니다.`,
  'pilot-thin': ([a, b]) => `드릴의 지름(${a})이 나사의 안지름(${b})보다 가늡니다. 탭의 골까지 살에 닿아 탭이 부러질 수 있습니다.`,
  'bore-small': ([a, b]) => `카운터보어의 지름(${a})이 드릴의 지름(${b})보다 굵지 않습니다.`,
  'bore-thread': ([a, b]) => `카운터보어의 지름(${a})이 나사의 바깥지름(${b})보다 굵지 않습니다.`,
  'bore-deep': ([a, b]) => `카운터보어의 깊이(${a})가 구멍의 깊이(${b})보다 얕지 않습니다.`,
  'pilot-short': ([a, b]) => `드릴의 온 지름이 깊이 ${a}까지인데, 탭의 끝과 여유까지 ${b} 이상이어야 합니다. 그대로면 탭이 구멍의 바닥을 칩니다.`,
  'mill-short': ([a, b]) => `드릴의 온 지름이 깊이 ${a}까지인데, 나사 밀의 끝과 여유까지 ${b} 이상이어야 합니다. 그대로면 나사 밀이 구멍의 바닥을 칩니다.`,
  'pipe-tap': () => '관용 나사는 탭으로 짓지 않습니다. 「나사를 내는 법」에서 나사 밀을 고르십시오.',
  'made-tap': () => '첫 물림에서 뚫은 구멍에는 탭을 짓지 않습니다. 구멍의 바닥과 칩을 앱이 모릅니다. 「나사를 내는 법」에서 나사 밀을 고르십시오.',
  'left-tap': () => '왼나사는 탭으로 짓지 않습니다. 「나사를 내는 법」에서 나사 밀을 고르십시오.',
  'thread-deep': ([a, b]) => `나사의 깊이(${a})가 소재의 두께(${b})보다 깊습니다. 바닥까지 내려면 비우십시오.`,
  depth: ([a]) => `깊이(${a})가 0보다 깊지 않습니다. 구멍의 윗면 Z와 소재의 바닥을 확인하십시오.`,
  break: ([a, b]) => `막힌 구멍인데 드릴의 끝(Z${a})이 소재의 바닥(Z${b})을 뚫습니다.`,
  rest: ([a, b]) => `공구의 끝이 소재의 바닥보다 ${a} 아래로 나가 받침(${b} 아래)에 닿습니다.`,
  under: ([a]) => `공구의 끝이 소재의 바닥보다 ${a} 아래로 나갑니다. 소재의 바닥에서 받침까지의 거리를 넣으십시오.`,
  mark: ([a, b, c]) => `지름 ${a}의 자국은 이 센터 공구(끝 지름 ${b}, 가장 굵은 데 ${c})로 이 깊이 안에서 낼 수 없습니다.`,
  'mark-bore': ([a, b]) => `센터 자국의 지름(${a})이 카운터보어의 지름(${b})보다 넓어 그 모서리를 깎습니다.`,
  mill: ([a, b]) => `공구의 지름(${a})이 카운터보어의 지름(${b})보다 굵습니다.`,
  lap: ([a, b, c, d]) => `X${a} Y${b}의 구멍과 X${c} Y${d}의 구멍이 서로 겹칩니다.`,
  point: ([a]) => `드릴 끝의 각(${a}도)은 0과 180 사이여야 합니다.`,
  'sink-angle': ([a, b]) => `도면의 접시는 ${a}도인데 공구의 각은 ${b}도입니다. 각이 다르면 지름이 맞아도 나사 머리가 뜨거나 묻힙니다.`,
  'sink-small': ([a, b]) => `접시의 지름(${a})이 구멍의 지름(${b})보다 굵지 않습니다.`,
  'sink-tool': ([a, b, c]) => `접시의 지름(${a})을 이 공구(끝 지름 ${b}, 가장 굵은 데 ${c})로 낼 수 없습니다.`,
  'sink-tip': ([a, b]) => `접시 공구의 끝 지름(${a})이 나 있는 구멍(${b})보다 넓어 접시의 밑에 턱이 집니다.`,
  'sink-deep': ([a, b]) => `접시 공구의 끝이 깊이 ${a}까지 들어가 구멍의 끝(${b})을 지납니다.`,
  'sink-bore': () => '한 구멍에 카운터보어와 접시를 함께 넣었습니다. 접시가 어느 높이에서 시작하는지 알 수 없어 짓지 않습니다.',
  'mark-sink': ([a, b]) => `센터 자국의 지름(${a})이 ${b}보다 넓어 접시의 비탈에 턱이 남습니다.`,
  'ream-thin': ([a, b]) => `드릴의 지름(${a})이 리머의 지름(${b})보다 가늘지 않습니다.`,
  'ream-leave': ([a, b, c]) => `지름 ${a}의 드릴로 뚫으면 리머가 깎을 살이 지름으로 ${b} 남는데, 넣은 값은 ${c}입니다.`,
  'ream-short': ([a, b]) => `드릴의 온 지름이 깊이 ${a}까지인데, 리머의 끝과 여유까지 ${b} 이상이어야 합니다. 그대로면 리머가 구멍의 바닥을 칩니다.`,
  'ream-deep': ([a, b]) => `리머의 깊이(${a})가 소재의 두께(${b})보다 깊습니다. 바닥까지 넓히려면 비우십시오.`,
  made: () => '첫 물림에서 뚫은 구멍에 더 팔 자리가 없습니다. 카운터보어나 접시나 나사를 넣으십시오.',
};
/** no = 셈의 묶음이 화면의 몇째인가 */
export const holeWhyRows = (whys: readonly HoleWhyNot[], no: readonly number[], len: (v: number) => string): (Node | string)[][] => whys.map((w) => [...(w.set < 0 ? [] : [h('b', {}, `${fmtInt(no[w.set]! + 1)}번 묶음`), ': ']), h('span', {}, REASON[w.text](w.at.map(len)))]);
export const TAP_FAULT: Record<TapFault, string> = {
  unread: '이 컨트롤러의 탭 사이클을 제조사의 설명서에서 확인하지 못해 짓지 않습니다. 나사 묶음은 「이 상자에서 뚫지 않음」으로 두거나, 밑구멍까지만 「구멍」으로 지으십시오.',
  loose: '이 컨트롤러의 G84는 이송이 주축과 맞물리지 않아 늘어나는 홀더가 있어야 합니다. 그런 탭은 짓지 않습니다.',
  none: '이 컨트롤러에는 탭 사이클이 없습니다.',
  inch: 'CYCLE84의 피치는 mm로만 확인했습니다. mm 프로그램으로 지으십시오.',
  rigid: '강성 탭을 켜는 법을 고르십시오.',
  digits: '이 피치는 프로그램에 적을 수 있는 자리로는 나사의 끝에서 0.01 mm 넘게 어긋납니다. mm 프로그램으로 지으십시오.',
};
/** 지은 가공들 가운데 탭을 이 컨트롤러에 지을 수 있는가 */
export function tapWhy(ops: readonly HoleOp[], host: Pick<HolesHost, 'dialect' | 'inch' | 'rigid'>, gap: number): TapFault | null {
  for (const o of ops) if (o.role === 'tap') return tapFault({ dialect: host.dialect() as CraftDialect, inch: host.inch(), rigid: host.rigid() || null }, o.part.pitch, o.part.top! + gap - o.part.floor);
  return null;
}
export const HOLE_FAULT: Record<HoleFault, string> = {
  order: '구멍에 드는 공구의 차례가 센터, 드릴, 카운터보어, 접시, 리머, 탭이 아니거나 빠진 공구가 있습니다.',
  stray: '묶음에 없는 자리에 공구가 듭니다.',
  size: '구멍에 든 공구의 지름이 넣은 값과 다릅니다.',
  deep: '구멍에 든 공구의 깊이가 넣은 값과 다릅니다.',
  bottom: '탭이나 리머의 끝이 드릴의 바닥에 닿습니다.',
  lead: '탭이 한 바퀴에 나아가는 거리가 피치와 다르거나, 리머가 급속으로 나옵니다.',
  rest: '공구의 끝이 소재의 바닥이나 받침을 칩니다.',
  hop: '다음 구멍으로 안전 높이보다 낮게 건너갑니다.',
};

/** 묶음마다 다시 읽어 잰 차례와 깊이 */
export function holeTable(j: HoleJob, no: readonly number[], sets: readonly HoleSeen[], u: string, len: (v: number) => string): HTMLElement {
  const KIND = { center: 'center', drill: 'drill', cbore: 'bore', csink: 'sink', ream: 'ream', tap: 'tap', tmill: 'tmill' } as const;
  const cell = (t: string): HTMLElement => h('td', { class: 'num', translate: 'no' }, t);
  const head = (t: string, num = true): HTMLElement => h('th', num ? { class: 'num' } : {}, t);
  const rows = sets.flatMap((s, k) => {
    const spec = j.sets[k]!;
    const t = j.tools;
    return s.steps.map((q, i) => {
      const call = q.kind === 'center' ? t.center?.call : q.kind === 'drill' ? drillFor(t, spec)?.call : q.kind === 'cbore' ? millFor(t, spec.bore!.dia)?.call : q.kind === 'csink' ? sinkFor(t, spec.sink!.angle)?.call : q.kind === 'ream' ? reamFor(t, spec.ream!.dia)?.call : q.kind === 'tmill' ? tmillFor(t, spec.thread!)?.call : tapFor(t, spec.thread!)?.call;
      return h('tr', {}, cell(i ? '' : fmtInt(no[k]! + 1)), cell(i ? '' : fmtInt(spec.spots.length)), h('td', {}, ROLE[KIND[q.kind]]), cell(call ?? ''), cell(`⌀${len(q.dia)}`), cell(`Z${len(q.tip)}`), cell(q.kind === 'drill' ? `Z${len(q.full)}` : '—'), cell(q.kind === 'tap' || q.kind === 'tmill' ? len(q.lead) : '—'), cell((q.kind === 'tap' || q.kind === 'tmill' || q.kind === 'ream') && s.spare !== null ? len(s.spare) : '—'));
    });
  });
  return h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '묶음마다 다시 읽어 잰 공구의 차례와 깊이' }, h('thead', {}, h('tr', {}, head('묶음'), head('구멍 수'), head('공구', false), head('공구 번호'), head(`지름(${u})`), head('끝'), head('온 지름의 끝'), head(`한 바퀴에 나아간 거리(${u})`), head(`드릴 바닥까지의 여유(${u})`))), h('tbody', {}, ...rows)));
}
/** 알아 둘 것 */
export function holeNotes(j: HoleJob, no: readonly number[], p: HolesPick, seen: readonly HoleSeen[], dialect: string, len: (v: number) => string, setup?: 1 | 2): string[] {
  const list = (l: readonly number[]): string => l.map((k) => fmtInt(k + 1)).join(' · ');
  const of = (on: (s: SetPick) => boolean): number[] => p.sets.flatMap((s, k) => (no.includes(k) && on(s) ? [k] : []));
  const [bare, far, skip] = [of((s) => s.mark === null && !s.made), of((s) => s.bore === 'far' || s.sink === 'far'), p.sets.flatMap((s, k) => (s.kind === 'skip' ? [k] : []))];
  const below = seen.reduce((q, s) => Math.max(q, s.below), 0);
  const web = j.sets.reduce((q, s, k) => (s.end === 'blind' && !s.made ? Math.min(q, -seen[k]!.below) : q), Infinity);
  return [
    ...(far.length ? [setup === 2 ? `${list(far)}번 묶음의 카운터보어나 접시는 앞면의 것이라 이 물림에서 파지 않았습니다.` : setup ? `${list(far)}번 묶음의 카운터보어나 접시는 뒷면의 것이라 이 물림에서 파지 않았습니다.` : `${list(far)}번 묶음의 카운터보어나 접시는 뒷면의 것이라 파지 않았습니다. 뒤집어 물린 뒤 따로 파십시오.`] : []),
    ...(skip.length ? [`${list(skip)}번 묶음은 뚫지 않았습니다.`] : []),
    ...(bare.length ? [`${list(bare)}번 묶음에는 센터를 하지 않습니다. 긴 드릴은 미끄러져 자리가 어긋날 수 있습니다.`] : []),
    ...(below > 1e-9 ? [`관통 구멍의 공구 끝은 소재의 바닥보다 ${len(below)} 아래까지 나갑니다. 받침과 클램프가 그 밑에 없는지 확인하십시오.`] : []),
    ...(Number.isFinite(web) ? [`막힌 구멍의 드릴 끝과 소재의 바닥 사이에 남는 살은 가장 얇은 데가 ${len(web)}입니다.`] : []),
    '다음 구멍으로는 늘 안전 높이로 건너갑니다. 안전 높이가 클램프와 더 두꺼운 데보다 높은지 확인하십시오.',
    ...(j.sets.some((s) => s.ream) ? ['리머는 넣은 이송으로 들어갔다 같은 이송으로 나옵니다. 리머의 깊이는 온 지름이 지나는 깊이이고, 끝은 앞 끝의 기운 길이만큼 더 내려갑니다.'] : []),
    ...(j.sets.some((s) => s.sink) ? ['접시의 지름은 구멍의 윗면 Z에서 잰 것입니다. 90도 접시에서 Z가 0.1 어긋나면 지름은 0.2 달라집니다. 시험 구멍에서 머리를 대어 보십시오.'] : []),
    ...(j.sets.some((s) => s.thread && !s.thread.mill)
      ? ['나사의 깊이는 온전한 산이 있을 깊이입니다. 탭의 끝은 앞 끝의 산만큼 더 내려갑니다. 칩이 바닥에 쌓이는 탭이면 여유를 넉넉히 두십시오.', ...(dialect === 'heidenhain' ? ['사이클 207이 끝나면 주축이 섭니다. 이 글은 탭 뒤에 공구를 바꾸거나 끝납니다.'] : []), ...(dialect === 'linuxcnc' ? ['G33.1은 주축의 회전을 읽는 기계에서만 됩니다.'] : [])]
      : []),
  ];
}
