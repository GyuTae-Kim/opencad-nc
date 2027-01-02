/**
 * 656차: 가공 짓기 상자의 관용 나사(Rc · Rp · G · NPT) — 규격의 값(1인치의 산 수 · 기준 지름 · 기준 길이)을 보이고 사람이 확인해 넣는 칸과, 나사 밀의 산의 각과 꼴. 나사의 칸은 craft-thread-ui.ts와 craft-holes-ui.ts, 표와 호칭은 src/pipe-thread.ts, 셈은 src/craft-thread.ts다.
 *
 * - 표의 값은 저절로 넣지 않는다: 단추를 누르거나 손으로 적는다. 표의 근거를 확인하지 못한 호칭(NPT)은 비워 둔다.
 * - 새지 않는다고 하지 않는다. 게이지로 재는 법과, 모자란 바퀴를 지름으로 바꾸는 수를 말한다.
 */
import type { CraftPart } from '../craft';
import { formOf as shapeOf, pitchDia, roundRoot, rootFor, type PipeMill } from '../craft-thread';
import type { ThreadFact } from '../craft-thread-check';
import { PIPE, pipeRow, type PipeText } from '../pipe-thread';
import { h } from './dom';
import { MONEY, SIZE, type formOf } from './form-rows';

type Num = number | null;
type Form = ReturnType<typeof formOf>;
/** 나사마다: 1인치의 산 수, 기준 지름(NPT는 유효지름 E1), 기준 길이, 그 뒤로 더 조일 길이 */
export const PIPE_NUMS = ['tpi', 'base', 'gauge', 'more'] as const;
export type PipePick = Record<(typeof PIPE_NUMS)[number], Num>;
/** 공구마다: 산의 각, 날의 꼴, 여러 산이 놓인 꼴 */
export interface PipeTool {
  angle: '' | '55' | '60';
  profile: '' | 'tip' | 'full';
  set: '' | 'straight' | 'slant';
}
const LABEL = { tpi: '1인치의 산 수', base: '기준 지름', e1: '기준면의 유효지름 E1', gauge: '기준 길이', more: '그 뒤로 더 조일 길이', angle: '산의 각', profile: '날의 꼴', set: '여러 산이 놓인 꼴' } as const;
const tapered = (t: PipeText): boolean => !!t.kind && PIPE[t.kind].taper > 0;
const grid = (v: number, inch: boolean): number => Number(v.toFixed(inch ? 4 : 3));
/** 표의 값을 프로그램의 단위로(표에 없으면 글에 적힌 산 수만) */
function tabled(t: PipeText, inch: boolean): Partial<PipePick> {
  const r = pipeRow(t);
  const k = inch ? 25.4 : 1;
  return r ? { tpi: r.tpi, base: grid(r.dia / k, inch), ...(tapered(t) ? { gauge: grid(r.gauge / k, inch) } : {}) } : t.tpi === null ? {} : { tpi: t.tpi };
}
/** 셈에 쓸 바깥지름과 피치(아직 모르면 null). NPT는 E1에 산의 높이 0.8 P를 더한 것이다 */
export const pipeSize = (t: PipeText, p: PipePick, inch: boolean): { dia: number; pitch: number } | null => (p.tpi === null || p.base === null || (t.tpi !== null && t.tpi !== p.tpi) ? null : ((pitch) => ({ dia: p.base! + (t.kind === 'npt' ? 0.8 * pitch : 0), pitch }))((inch ? 1 : 25.4) / p.tpi));
/** 빈 칸들 */
export const pipeLacks = (t: PipeText, p: PipePick): string[] => [
  ...(p.tpi === null ? [LABEL.tpi] : t.tpi !== null && t.tpi !== p.tpi ? [`글에 적힌 것과 같은 산 수(${t.tpi})`] : []),
  ...(p.base === null ? [t.kind === 'npt' ? LABEL.e1 : LABEL.base] : []),
  ...(tapered(t) ? [...(p.gauge === null ? [LABEL.gauge] : []), ...(p.more === null ? [LABEL.more] : [])] : []),
];
export const pipeToolLacks = (p: PipeTool & { rows: Num }): string[] => [...(p.angle ? [] : [LABEL.angle]), ...(p.profile ? [] : [LABEL.profile]), ...(p.rows !== null && p.rows > 1 && !p.set ? [LABEL.set] : [])];
/** 셈에 넘길 것(빈 칸이 없을 때만) */
export const pipeOf = (t: PipeText, p: PipePick): Pick<PipeMill, 'kind' | 'gauge' | 'more'> => ({ kind: t.kind!, gauge: tapered(t) ? p.gauge! : 0, more: tapered(t) ? p.more! : 0 });
export const pipeToolOf = (p: PipeTool): Pick<PipeMill, 'angle' | 'full' | 'slant'> => ({ angle: Number(p.angle), full: p.profile === 'full', slant: p.set === 'slant' });

/** 규격의 값을 넣는 줄 */
export function pipeRows(f: Form, u: string, len: (v: number) => string, t: PipeText, p: PipePick, inch: boolean, put: (patch: Partial<PipePick>) => void): HTMLElement {
  const l = (x: string): string => `${x}(${u})`;
  const own = tabled(t, inch);
  const row = pipeRow(t);
  const npt = t.kind === 'npt';
  const taper = tapered(t);
  const take = h('button', { class: 'btn small', type: 'button' }, '이 값으로 넣기');
  take.addEventListener('click', () => put(own));
  const same = (Object.keys(own) as (keyof PipePick)[]).every((k) => p[k] !== null && Math.abs(p[k]! - own[k]!) < (k === 'tpi' ? 1e-9 : inch ? 2e-4 : 2e-3));
  const typed = (Object.keys(own) as (keyof PipePick)[]).some((k) => p[k] !== null && Math.abs(p[k]! - own[k]!) >= (k === 'tpi' ? 1e-9 : inch ? 2e-4 : 2e-3));
  const note = (...c: (Node | string)[]): HTMLElement => h('span', { class: 'ce-note' }, ...c);
  const { standard } = PIPE[t.kind!];
  /** E1에서 되짚은 관의 바깥지름: E0 = E1 − L1 ÷ 16 = D − (0.05 D + 1.1) P */
  const pitch = p.tpi === null ? null : (inch ? 1 : 25.4) / p.tpi;
  const e0 = npt && p.base !== null && p.gauge !== null ? p.base - p.gauge / 16 : null;
  return f.row(
    '관용 나사의 규격',
    h('span', {}, '관용 나사의 규격'),
    f.num(LABEL.tpi, LABEL.tpi, p.tpi, SIZE, (tpi) => put({ tpi }), '', 'tpi'),
    npt ? f.num(LABEL.e1, l('기준면의 유효지름 E1'), p.base, SIZE, (base) => put({ base }), '', 'base') : f.num(LABEL.base, l('기준 지름(기준면의 바깥지름)'), p.base, SIZE, (base) => put({ base }), '', 'base'),
    taper ? f.num(LABEL.gauge, l(npt ? '기준 길이 L1(손으로 조이는 길이)' : '기준 길이(손으로 조이는 길이)'), p.gauge, SIZE, (gauge) => put({ gauge }), '', 'gauge') : null,
    taper ? f.num(LABEL.more, l('그 뒤로 공구로 더 조일 길이'), p.more, MONEY, (more) => put({ more }), '', 'more') : null,
    row
      ? note(h('span', {}, taper ? `${standard}의 값(공개된 표에서 옮김): 1인치에 ${row.tpi}산, 기준 지름 ${len(own.base!)}, 기준 길이 ${len(own.gauge!)}.` : `${standard}의 값(공개된 표에서 옮김): 1인치에 ${row.tpi}산, 기준 지름 ${len(own.base!)}.`), ' ', ...(same ? [h('span', {}, '칸의 값이 이것과 같습니다.')] : [take]))
      : note(h('span', {}, `이 호칭의 표는 근거를 확인하지 못해 비워 두었습니다. ${standard}의 표에서 옮겨 적으십시오.`), ...(t.tpi !== null && p.tpi === null ? [' ', take] : [])),
    row && typed ? note(h('b', {}, '칸의 값이 표의 것과 다릅니다. 가진 규격을 다시 확인하십시오.')) : null,
    e0 !== null && pitch !== null ? note(`이 값이면 관 끝의 유효지름 E0은 ${len(e0)}, 관의 바깥지름은 ${len((e0 + 1.1 * pitch) / (1 - 0.05 * pitch * (inch ? 1 : 1 / 25.4)))}입니다. 규격의 표와 다르면 잘못 옮긴 것입니다.`) : null,
    taper ? note('지름은 부품의 면(카운터보어가 있으면 그 바닥)에서 잰 것입니다. 모따기의 밑이 아닙니다. 거기서 깊어질수록 16에 1씩 가늘어집니다.') : null,
  );
}
/** 나사 밀의 산의 각과 꼴 */
export const pipeToolCells = (f: Form, p: PipeTool & { rows: Num }, put: (patch: Partial<PipeTool>) => void): HTMLElement[] => [
  f.field(LABEL.angle, f.pick(LABEL.angle, p.angle, [['', '고르십시오'], ['55', '55도(Rc · Rp · G)'], ['60', '60도(NPT)']], (v) => put({ angle: v as PipeTool['angle'] }))),
  f.field(LABEL.profile, f.pick(LABEL.profile, p.profile, [['', '고르십시오'], ['tip', '끝만 깎는 날(산의 꼭대기는 밑구멍 그대로)'], ['full', '온 산형의 날(산의 꼭대기까지 깎음)']], (v) => put({ profile: v as PipeTool['profile'] }))),
  ...(p.rows !== null && p.rows > 1 ? [f.field(LABEL.set, f.pick(LABEL.set, p.set, [['', '고르십시오'], ['straight', '곧게'], ['slant', '1/16 테이퍼로']], (v) => put({ set: v as PipeTool['set'] })))] : []),
];
/** 골의 지름을 정할 때 볼 것 */
export const pipeRootNote = (t: PipeText, size: { dia: number; pitch: number }, len: (v: number) => string): string =>
  t.kind === 'npt'
    ? `골의 지름은 기준면에서 잰 것입니다. 비우면 규격의 산 높이(0.8 × 피치)대로 ${len(size.dia)}입니다. 날 끝의 평평한 폭이 피치의 1/8이면 ${len(size.dia - 0.8 * size.pitch + (rootFor('in', 0, size.pitch, size.pitch / 8) - pitchDia(0, size.pitch)))}입니다.`
    : `골의 지름은 날 끝의 둥근 반지름이 규격의 것(${len(0.137329 * size.pitch)})이면 ${len(size.dia)}, 그 반이면 ${len(roundRoot(size.dia, size.pitch, 0.0686645 * size.pitch))}입니다.`;
/** 밑구멍의 지름을 정할 때 볼 것. depth = 나사의 깊이(모르면 null) */
export function pipeBareNote(t: PipeText, size: { dia: number; pitch: number }, depth: Num, len: (v: number) => string): string {
  const minor = size.dia - shapeOf({ pipe: { kind: t.kind! } }).low * size.pitch;
  return !tapered(t) ? `나사의 안지름 = ${len(minor)}.` : depth === null ? `기준면의 안지름 = ${len(minor)}.` : `기준면의 안지름 = ${len(minor)}, 가장 깊은 산의 안지름 = ${len(minor - depth / 16)}. 곧은 밑구멍에 끝만 깎는 날을 쓰면 앞의 것보다 가늘면 안 됩니다.`;
}
/** 지은 관용 나사에서 알아 둘 것. n = 화면의 가공 번호 */
export function pipeNotes(n: string, p: CraftPart, fact: ThreadFact, len: (v: number) => string): string[] {
  const t = p.thread!;
  const q = t.pipe!;
  const taper = PIPE[q.kind].taper;
  const long = t.depth - q.drop;
  const low = shapeOf(t).low * t.pitch;
  /** 산의 높이: 기준면과 가장 깊은 데 */
  const high = (down: number): number => (t.root - taper * down - Math.max(t.bare - (q.cone ? taper * down : 0), q.full ? t.root - low - taper * down : 0)) / 2;
  return [
    ...(taper
      ? [
          `${n}번 가공의 골의 지름은 다시 읽어 재니 기준면에서 ${len(fact.root)}, 거기서 기준 길이 ${len(q.gauge)}만큼 내려간 데에서 ${len(fact.gauge!)}입니다(식의 것은 ${len(t.root - taper * q.gauge)}). 넓은 쪽이 위입니다.`,
          `${n}번 가공의 산의 높이는 기준면에서 ${len(high(0))}, 가장 깊은 산에서 ${len(high(long))}입니다.`,
        ]
      : []),
    taper
      ? `${n}번 가공의 나사는 테이퍼 게이지로 몇 바퀴 들어가는지 재십시오. 한 바퀴 덜 들어가면 지름이 ${len(taper * t.pitch)} 모자란 것입니다. 그만큼 「골의 지름」을 키우거나 「공구의 지름」을 줄여 다시 지으십시오. 더 들어가면 반대로 하십시오.`
      : `${n}번 가공의 나사는 게이지로 재십시오. 빡빡하면 그만큼 「공구의 지름」을 줄이거나 「골의 지름」을 키워 다시 지으십시오.`,
    `${n}번 가공의 나사가 새지 않는지는 앱이 말하지 않습니다. 밀봉재와 조이는 힘은 규격과 부품의 설명서를 따르십시오.`,
  ];
}
