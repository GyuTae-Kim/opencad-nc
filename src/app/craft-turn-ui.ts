/**
 * 647차: 선반의 가공 프로그램 짓기 — 밀링의 것(craft-ui.ts)과 같은 상자에서 「선반」을 고르면 연다. 길은 src/craft-turn.ts, 글은 src/craft-turn-write.ts, 다시 읽은 것과 견주기는 src/craft-turn-check.ts.
 *
 * - 앱이 짐작하는 값은 없다. 빈 칸이 있으면 짓지 않고 무엇이 비었는지 말한다. 가공을 더하면 같은 갈래의 바로 앞 가공에서 공구 칸만 옮겨 적는다.
 * - 값을 고칠 때마다 다시 짓고, 지은 글을 다시 읽어 깎아 본 단면이 표의 치수 그대로일 때만 열거나 저장할 수 있다.
 * - 650차: 모양을 표 대신 도면(DXF)의 단면에서 읽을 수 있다(craft-section-ui.ts). 노즈가 들어가지 못해 남는 귀와 깎지 않고 두는 데를 말한다.
 * - 651차: 도면의 단면을 깎는 날에 두 변의 각과 길이(날의 꼴)를 넣으면 들어갔다 나오는 데까지 깎는다(craft-flank.ts). 비우면 메워 두고 무엇이 비었는지 말한다. 뒷날의 각은 꼭지각에서 셈해 보이기만 하고 사람이 넣는다.
 * - 652차: 도면의 단면이면 뒤집어 두 번 물려 깎는 글 둘을 지을 수 있다(craft-two-ui.ts · src/craft-two.ts). 둘을 이어 깎은 모양이 도면과 같을 때만 낸다.
 * - 660차: 일감과 치수표(craft-job-ui.ts · craft-sizes-ui.ts)는 밀링의 상자와 같다.
 * - 넣은 값은 단위마다 따로 이 브라우저에 기억한다.
 */
import './edit.css';
import { makeTurn, shapeAt, sortOf, stairsOf, type TurnCraftJob, type TurnCraftPart, type TurnCraftTool, type TurnCut, type TurnReason, type TurnSide, type TurnStep, type TurnWhy } from '../craft-turn';
import { checkTurn, type TurnCraftDoc, type TurnFacts2, type TurnFault, type TurnSeen } from '../craft-turn-check';
import { TURN_CRAFT_DIALECTS, writeTurn, type TurnCraftDialect, type TurnCraftHead, type TurnCraftText } from '../craft-turn-write';
import { strangers, type Strange, type CraftJobFile } from '../craft-job';
import { numbered, tableIn, type SizeTable } from '../craft-sizes';
import { NC_DIALECT_NAMES } from '../model';
import { formatDuration } from '../view/playback';
import type { FormFact } from '../craft-form-check';
import { pointAt, type Edge } from '../rest-curve';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { sheetIn, type Sheet, type SheetPanel } from './craft-draw-ui';
import { JobCard, type JobHost, type Opened } from './craft-job-ui';
import { SizesCard, marked, type Built, type Ghost } from './craft-sizes-ui';
import { SectionCard, sectionIn, type SectionPick } from './craft-section-ui';
import type { CraftHost } from './craft-ui';
import { withExport } from './doc-late';
import { CRAFT, h, mixSpan } from './dom';
import { readJson } from './faces';
import { mix, type Mixed } from './filetext';
import { backOf, restOf, type Lean } from '../craft-flank';
import { nooksOf, outlineOf, planTwo, secondJob, seeTwo, type Held, type TwoFacts } from '../craft-two';
import { FlipCard, SETUP, flipIn, flipNotes, leftRows, sheetOf, sheetText, whyRows, type FlipPick } from './craft-two-ui';
import { ANY, COUNT, MONEY, SIZE, formOf, finiteIn, oneOf, wrongIn } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { errorParts, type NcOpenOptions, type NcPayload } from './protocol';
import { plain, saveValue } from './settings';
import { openModal } from './url-dialog';

const KEY = 'opencad-nc.craft.turn';
const MOST = 200;
type Num = number | null;
type Kind = 'face' | 'rough-out' | 'finish-out' | 'drill' | 'rough-in' | 'finish-in' | 'groove' | 'thread-out' | 'thread-in' | 'part';
const KINDS: Record<Kind, string> = { face: '앞면 깎기', 'rough-out': '바깥 황삭', 'finish-out': '바깥 정삭', drill: '축 위 드릴', 'rough-in': '안지름 황삭', 'finish-in': '안지름 정삭', groove: '바깥 홈', 'thread-out': '바깥 나사', 'thread-in': '안 나사', part: '절단' };
const LEAN_KEYS = ['lead', 'trail', 'spare', 'long', 'hold', 'out'] as const;
const TOOL_KEYS = ['call', 'offset', 'r', 'width', 'dia', 'angle', 'bar', 'speed', 'max', 'feed', ...LEAN_KEYS, 'nose'] as const;
const PART_KEYS = ['down', 'leave', 'z', 'q', 'wide', 'floor', 'start', 'pitch', 'depth', 'times', 'run', 'over'] as const;
type ToolKey = (typeof TOOL_KEYS)[number];
type PartKey = (typeof PART_KEYS)[number];
type Part = Record<ToolKey | PartKey, Num> & { /** 660차: 옮겨도 바뀌지 않는 번호(계단도) */ id: number; kind: Kind; way: TurnCraftTool['way']; css: boolean };
type Step = Record<'dia' | 'z' | 'size' | 'root', Num> & { id: number; edge: TurnStep['edge'] };
const JOB_KEYS = ['outer', 'inner', 'front', 'length', 'grip', 'gap', 'clear', 'safeX', 'safeZ', 'face'] as const;
type JobKey = (typeof JOB_KEYS)[number];
type Values = Record<JobKey, Num> & { out: Step[]; in: Step[]; parts: Part[]; /** 650차: 모양을 도면에서 읽는가 */ drawn: boolean; sheet: Sheet; cut: SectionPick; /** 652차: 두 번 물려 깎는가, 그 값들과 둘째 물림의 가공 */ twice: boolean; flip: FlipPick; next: Part[]; /** 660차: 일감의 이름, 가공과 계단에 단 마지막 번호, 치수표 */ name: string; seq: number; table: SizeTable };
interface Store {
  dialect: TurnCraftDialect | '';
  inch: boolean;
  diameter: boolean;
  wcs: string;
  cool: boolean;
  mm: Values;
  in: Values;
}
const WCS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'];
const numbers = <K extends string>(v: Record<string, unknown>, keys: readonly K[]): Record<K, Num> => Object.fromEntries(keys.map((k) => [k, finiteIn(v[k])])) as Record<K, Num>;
const list = <T>(v: unknown, one: (x: Record<string, unknown>) => T): T[] => (Array.isArray(v) ? v.slice(0, MOST).flatMap((x) => (plain(x) ? [one(x)] : [])) : []);
const partIn = (v: Record<string, unknown>): Part => ({ ...numbers(v, [...TOOL_KEYS, ...PART_KEYS]), id: finiteIn(v.id) ?? 0, kind: oneOf(v.kind, Object.keys(KINDS) as Kind[], 'face'), way: oneOf(v.way, ['chuck', 'front'], 'chuck'), css: v.css === true });
const stepIn = (v: Record<string, unknown>): Step => ({ ...numbers(v, ['dia', 'z', 'size', 'root']), id: finiteIn(v.id) ?? 0, edge: oneOf(v.edge, ['sharp', 'chamfer', 'round'], 'sharp') });
const valuesIn = (v: unknown, inch: boolean): Values => {
  const o = plain(v) ? v : {};
  const [out, within, parts, next] = [list(o.out, stepIn), list(o.in, stepIn), list(o.parts, partIn), list(o.next, partIn)];
  const seq = numbered([out, within, parts, next], o.seq);
  return { ...numbers(o, JOB_KEYS), out, in: within, parts, drawn: o.drawn === true, sheet: sheetIn(o.sheet, inch), cut: sectionIn(o.cut), twice: o.twice === true, flip: flipIn(o.flip), next, name: typeof o.name === 'string' ? o.name : '', seq, table: tableIn(o.table) };
};
const headIn = (o: Record<string, unknown>): Pick<Store, 'dialect' | 'diameter' | 'wcs' | 'cool'> => ({ dialect: oneOf(o.dialect, ['', ...TURN_CRAFT_DIALECTS], ''), diameter: o.diameter !== false, wcs: oneOf(o.wcs, ['', ...WCS], ''), cool: o.cool === true });
/** 660차: 선반의 일감을 읽는다(craft-ui.ts takeJob이 부른다) */
export function takeTurn(j: CraftJobFile): { odd: Strange[]; keep(): () => void } {
  const [head, values] = [headIn(j.head), valuesIn(j.values, j.inch)];
  return {
    odd: [...strangers(j.head, head), ...strangers(j.values, values)],
    keep: () => {
      const was = read();
      const now: Store = { ...was, ...head, inch: j.inch, [j.inch ? 'in' : 'mm']: values };
      saveValue(KEY, now, was, read);
      return () => saveValue(KEY, was, now, read);
    },
  };
}
const read = (): Store => {
  const v = readJson<unknown>(KEY, {});
  const o = plain(v) ? v : {};
  return { ...headIn(o), inch: o.inch === true, mm: valuesIn(o.mm, false), in: valuesIn(o.in, true) };
};

const isThread = (k: Kind): boolean => k === 'thread-out' || k === 'thread-in';
/** 회전수로만 도는 것: 축 위의 드릴은 지름이 없고, 나사는 회전수가 바뀌면 피치가 어긋난다 */
const steady = (k: Kind): boolean => k === 'drill' || isThread(k);
const inside = (k: Kind): boolean => k === 'rough-in' || k === 'finish-in' || k === 'thread-in';
const turns = (k: Kind): boolean => k === 'face' || k.startsWith('rough') || k.startsWith('finish');
const blade = (k: Kind): boolean => k === 'groove' || k === 'part';
const NAMES: Record<ToolKey | PartKey, string> = { call: '공구 번호', offset: '보정 번호', r: '날 끝 반지름', width: '날의 폭', dia: '지름', angle: '드릴의 끝 각', bar: '바의 지름', speed: '회전수', max: '가장 빠른 회전수', feed: '이송', lead: '앞날의 각', trail: '뒷날의 각', spare: '뒷날과 살 사이에 둘 각', long: '날의 쓸 수 있는 길이', hold: '홀더의 폭', out: '바에서 날 끝이 나온 길이', nose: '인서트의 꼭지각', down: '한 번에 깎는 깊이', leave: '정삭으로 남길 살', z: '끝의 Z', q: '한 번에 들어가는 깊이', wide: '홈의 폭', floor: '홈 바닥의 지름', start: '나사가 시작하는 Z', pitch: '피치', depth: '골의 깊이', times: '깎는 횟수', run: '앞에서 달려 들어갈 거리', over: '끝에서 더 갈 거리' };
const Z_NAMES: Record<Kind, string> = { face: '깎을 앞면 Z', drill: '날 끝의 깊이 Z', groove: '척 쪽 벽의 Z', part: '부품의 뒷면 Z', 'thread-out': '나사가 끝나는 Z', 'thread-in': '나사가 끝나는 Z', 'rough-out': '', 'finish-out': '', 'rough-in': '', 'finish-in': '' };
const own = (p: Pick<Part, 'kind' | 'css'>, key: ToolKey | PartKey): string => (key === 'z' ? Z_NAMES[p.kind] : key === 'speed' && p.css && !steady(p.kind) ? '절삭 속도' : key === 'down' && p.kind.startsWith('finish') ? '한 번에 깎아도 되는 두께' : key === 'floor' && isThread(p.kind) ? '호칭 지름' : key === 'r' && blade(p.kind) ? '날 귀의 반지름' : NAMES[key]);
/** 날의 꼴에서 이 가공이 쓰는 칸들 가운데 빈 것 */
const unshaped = (p: Part): (typeof LEAN_KEYS)[number][] => LEAN_KEYS.filter((k) => p[k] === null && (k !== 'hold' || p.way === 'front') && (k !== 'out' || inside(p.kind)));
const shaped = (k: Kind): boolean => k.startsWith('rough') || k.startsWith('finish');
const leanOf = (p: Part): (Lean & { out: number }) | null => (unshaped(p).length ? null : (Object.fromEntries(LEAN_KEYS.map((k) => [k, p[k] ?? 0])) as unknown as Lean & { out: number }));
/** 그 가공이 쓰는 칸들(보정 번호는 비워도 된다) */
function needs(p: Part): (ToolKey | PartKey)[] {
  const { kind: k } = p;
  const tool: ToolKey[] = ['call', ...(k === 'drill' ? (['dia', 'angle'] as const) : isThread(k) ? [] : (['r'] as const)), ...(blade(k) ? (['width'] as const) : []), ...(inside(k) ? (['bar'] as const) : []), 'speed', ...(p.css && !steady(k) ? (['max'] as const) : []), ...(isThread(k) ? [] : (['feed'] as const))];
  const cut: Record<Kind, PartKey[]> = { face: ['z', 'down'], 'rough-out': ['down', 'leave'], 'finish-out': ['down'], 'rough-in': ['down', 'leave'], 'finish-in': ['down'], drill: ['z', 'q'], groove: ['z', 'wide', 'floor', 'q'], part: ['z', 'q'], 'thread-out': ['floor', 'pitch', 'depth', 'start', 'z', 'times', 'run', 'over'], 'thread-in': ['floor', 'pitch', 'depth', 'start', 'z', 'times', 'run', 'over'] };
  return [...tool, ...cut[k]];
}
const JOB_NAMES: Record<JobKey, string> = { outer: '소재의 바깥지름', inner: '소재의 안지름(봉이면 0)', front: '지금 앞면의 Z', length: '소재의 길이', grip: '척이 무는 길이', gap: '소재에서 뗄 거리', clear: '척의 조에서 뗄 거리', safeX: '공구를 바꾸는 자리의 지름 X', safeZ: '공구를 바꾸는 자리의 Z', face: '다 깎은 앞면의 Z' };

const REASON: Record<TurnReason, (v: readonly string[]) => string> = {
  stock: ([a, b]) => `소재의 바깥지름(${a})이 안지름(${b})보다 크지 않습니다.`,
  safe: ([a, b, c, d]) => `공구를 바꾸는 자리(⌀${a}, Z${b})가 소재에 너무 가깝습니다. 지름은 ${c} 이상, Z는 ${d} 이상이어야 합니다.`,
  shape: () => '깎을 모양이 없습니다. 다 깎은 모양에 계단을 넣으십시오.',
  order: ([a, b]) => `끝의 Z(${a})가 시작하는 Z(${b})보다 척 쪽이 아닙니다.`,
  back: ([a, b]) => `척 쪽으로 가며 들어가는 모양입니다(⌀${b} 뒤에 ⌀${a}). 날의 뒤쪽 각을 몰라 짓지 않습니다. 홈으로 깎으십시오.`,
  corner: ([a, b]) => `귀의 모따기와 둥글림(${a})이 그 자리의 크기(${b})보다 큽니다.`,
  big: ([a, b]) => `지름(${a})이 소재(${b})와 맞지 않습니다.`,
  front: ([a, b]) => `소재의 앞면(Z${a})이 모양의 앞면(Z${b})과 다릅니다. 먼저 앞면을 거기까지 깎으십시오.`,
  grip: ([a, b]) => `날이 척의 조에 너무 가깝습니다: Z${a}까지 가는데 Z${b}보다 척 쪽으로 가지 않아야 합니다.`,
  length: ([a, b]) => `소재의 끝(Z${b})보다 깊이 들어갑니다(Z${a}).`,
  nose: ([a, b, c]) => `날 끝의 반지름(${a})이 귀의 둥글림(${b})보다 커서 귀에 살이 ${c} 남습니다. 둥글림을 키우거나 날 끝이 더 뾰족한 공구를 쓰십시오.`,
  hand: () => '앞을 향한 날로는 이 턱을 깎을 수 없습니다. 척 쪽을 향한 날을 쓰십시오.',
  bar: ([a, b, c]) => `바(⌀${a})가 구멍(⌀${b})에 비해 굵습니다. 물러날 자리까지 ${c} 이하여야 합니다.`,
  hole: ([a]) => `Z${a}까지 구멍이 없습니다. 먼저 드릴로 뚫으십시오. 드릴의 끝은 뾰족하므로 그보다 깊어야 합니다.`,
  thick: ([a, b]) => `깎을 살(${a})이 넣은 값(${b})보다 두껍습니다. 먼저 황삭하십시오.`,
  nothing: ([a, b]) => `깎을 것이 없습니다: ${a}, 지금은 ${b}`,
  cap: () => '절삭 속도로 돌리려면 가장 빠른 회전수를 넣어야 합니다. 축에 가까워지면 회전수가 끝없이 올라갑니다.',
  narrow: ([a, b]) => `홈의 폭(${a})이 날의 폭(${b})보다 좁습니다.`,
  runout: ([a]) => `나사의 끝(Z${a})에 날이 빠져나올 자리가 없습니다. 바로 뒤에 턱이 있습니다.`,
  lead: ([a, b]) => `나사 날이 소재 안에서 시작합니다(Z${a}). Z${b}보다 앞에서 시작해야 합니다.`,
  edge: ([a, b]) => `홈이 앞면 밖으로 나갑니다(Z${a}, 앞면은 Z${b}).`,
  gone: ([a]) => `${a}번 가공에서 부품을 잘라 낸 뒤입니다. 절단은 맨 끝에 두십시오.`,
  wall: ([a, b, c]) => `Z${a}에서 바깥(⌀${b})과 안(⌀${c}) 사이에 벽이 남지 않습니다.`,
  tool: ([a]) => `T${a}을(를) 서로 다른 날로 넣었습니다.`,
  offset: ([a]) => `보정 번호 ${a}을(를) 다른 공구도 씁니다.`,
  many: () => '이동이 너무 많아집니다. 한 번에 깎는 깊이를 확인하십시오.',
  lean: ([a, b, c]) => `날의 각이 서로 맞지 않습니다(앞날 ${a}도, 뒷날 ${b}도, 띄울 각 ${c}도). 앞날과 뒷날의 각을 더한 것은 180도보다, 띄울 각은 뒷날의 각보다 작아야 합니다.`,
  dip: ([a, b, c, d]) => `Z${a} ~ Z${b}의 들어간 데에 깎을 살(${c})이 넣은 값(${d})보다 두껍습니다. 황삭하는 공구에도 날의 각을 넣어 먼저 층으로 깎으십시오.`,
  'no-dip': () => '이 날로 더 깎을 들어간 데가 없습니다.',
  'back-first': () => '앞을 향한 날은 들어갔다 나오는 데만 깎습니다. 먼저 척 쪽을 향한 날로 겉을 깎으십시오.',
  'back-skin': ([a]) => `앞을 향한 날이 들어가는 쪽의 겉에 살이 ${a} 남아 있어 뒷날이 닿습니다. 먼저 척 쪽을 향한 날로 그 살을 깎으십시오.`,
  hold: ([a, b]) => `앞을 향한 날의 홀더가 척의 조에 닿습니다: Z${a}까지 뻗는데 Z${b}보다 척 쪽으로 가지 않아야 합니다.`,
};
/** 수가 길이가 아니라 번호인 까닭 */
const COUNTS = new Set<TurnReason>(['gone', 'tool', 'offset']);
const FAULT: Record<TurnFault, string> = {
  read: '지은 글을 읽지 못했습니다.',
  path: '지은 글을 다시 읽으니 적으려던 길과 다릅니다.',
  state: '지은 글을 다시 읽으니 공구 · 원점 · 회전수 · 이송이 정한 것과 다릅니다.',
  warn: '지은 글을 읽으니 경고가 나옵니다.',
  rapid: '급속이 소재를 지납니다.',
  grip: '날이 척의 조에 닿습니다.',
  bar: '바가 구멍의 반대편 벽에 닿습니다.',
  deep: '한 번에 넣은 깊이보다 깊이 깎습니다.',
  over: '넣은 모양보다 더 깎습니다.',
  left: '넣은 모양에 살이 남습니다.',
  hole: '구멍의 자리나 깊이가 넣은 값과 다릅니다.',
  groove: '홈이 넣은 값과 다릅니다.',
  thread: '나사의 길이 넣은 값과 다릅니다.',
  part: '부품이 잘려 나가지 않습니다.',
  face: '앞면의 자리가 넣은 값과 다릅니다.',
  flank: '날의 등이나 홀더가 깎지 않을 살에 닿습니다.',
};
interface Done {
  job: TurnCraftJob;
  head: TurnCraftHead;
  cuts: TurnCut[] | null;
  whys: TurnWhy[];
  made: TurnCraftText | null;
  now: NcPayload | null;
  seen: TurnSeen | null;
  /** 652차: 몇째 물림인가(한 번만 물리면 없다)와 나누는 자리(그 물림의 Z), 둘째의 물리는 데 */
  setup?: 1 | 2;
  split?: number;
  /** 653차: 두 물림에서 저마다 낸 구멍이 만나는 자리(그 물림의 Z) */
  meet?: number;
  held?: Held;
}
/** 660차: 화면에 내지 않는 상자의 처음 값(craft-ui.ts Seed와 같다) */
interface Seed {
  store: Store;
  like: SheetPanel | null;
  leave(): void;
}
/** 가공의 목록: 첫 물림(한 번만 물릴 때도)과 둘째 물림 */
type Parts = 'parts' | 'next';

/** machine = 상자 맨 위의 「기계」 칸을 짓는 것(밀링으로 바꾸면 이 상자를 닫고 부른다), spare = 상자를 연 단추가 사라졌을 때 돌아갈 데 */
export function startTurnCraft(host: CraftHost, machine: (leave: () => void) => HTMLElement, jobs: Pick<JobHost, 'take' | 'again'>, spare?: () => (HTMLElement | null)[], opened?: Opened): void {
  turnBox(host, machine, jobs, spare, opened, null);
}
function turnBox(host: CraftHost, machine: (leave: () => void) => HTMLElement, jobs: Pick<JobHost, 'take' | 'again'>, spare: (() => (HTMLElement | null)[]) | undefined, opened: Opened | undefined, seed: Seed | null): Ghost | null {
  let store = seed ? structuredClone(seed.store) : read();
  let job: AbortController | null = null;
  let done: Done | null = null;
  let live = true;
  const v = (): Values => (store.inch ? store.in : store.mm);
  const put = (patch: Partial<Store>): void => {
    const was = store;
    store = { ...store, ...patch };
    if (!seed) saveValue(KEY, store, was, read);
  };
  const set = (patch: Partial<Values>): void => put(store.inch ? { in: { ...store.in, ...patch } } : { mm: { ...store.mm, ...patch } });
  const setPart = (of: Parts, k: number, patch: Partial<Part>): void => set({ [of]: v()[of].map((p, i) => (i === k ? { ...p, ...patch } : p)) });
  /** 652차: 도면의 단면을 두 번 물려 깎는가 */
  const twice = (): boolean => v().drawn && v().twice;
  const setStep = (side: TurnSide, k: number, patch: Partial<Step>): void => set({ [side]: v()[side].map((p, i) => (i === k ? { ...p, ...patch } : p)) });
  const u = (): string => (store.inch ? 'inch' : 'mm');
  const len = (x: number): string => fmtNum(x, store.inch ? 4 : 3);
  /** 반지름 지령은 G8 · DIAMOF가 있는 컨트롤러에서만 */
  const radii = (): boolean => store.dialect === 'linuxcnc' || store.dialect === 'siemens';

  // ── 상자 ──
  const about = h('p', {}, '다 깎은 지름과 길이를 표로 넣거나 도면(DXF)의 단면을 읽으면 날 끝의 반지름까지 셈한 길로 새 프로그램을 짓습니다. 회전수와 이송, 깊이, 나사의 골은 앱이 정하지 않습니다. 지은 글은 바로 다시 읽어 깎아 보고, 단면이 넣은 치수와 같은지 확인합니다.');
  const form = h('div', { class: 'pl-form cr-form' });
  const shapes = h('div', { class: 'cr-cards' });
  const way = h('div', { class: 'pl-form cr-form' });
  /** 도면에서 읽는 칸(그쪽을 고른 동안만) */
  let card0: SectionCard | null = null;
  const cards = h('div', { class: 'cr-cards' });
  /** 652차: 둘째 물림의 칸과 가공 */
  let flip: FlipCard | null = null;
  const turned = h('div', { class: 'cr-cards' });
  const cards2 = h('div', { class: 'cr-cards', role: 'group', 'aria-label': '둘째 물림에서 깎을 것' });
  const told = h('p', { class: 'hint', role: 'status' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const button = (label: string, look: string, off = false): HTMLButtonElement => h('button', { class: look, type: 'button', disabled: off }, label);
  const open = button('새 문서로 열기', 'tbtn primary', true);
  const save = button('새 파일로 저장', 'tbtn outline', true);
  const no = button('닫기', 'tbtn outline');
  const headLine = (t: string): HTMLElement => h('h3', { class: 'ce-head' }, t);
  /** 660차: 지금 지어 둔 글들과 세팅 글, 규격의 이름과 머리에 적을 줄, 도면의 선을 다 잇기를 기다리는 것들(craft-ui.ts와 같다) */
  let mades: Done[] = [];
  let setting = '';
  let stamp: { name: string; lines: string[] } | null = null;
  const waits: (() => void)[] = [];
  const build = (): void => {
    if (seed) return;
    void run();
    batch.stale();
  };
  const f = formOf(build);
  const l = (t: string): string => `${t}(${u()})`;
  const roots = (): HTMLElement[] => [form, shapes, cards, turned, cards2];
  const wrong = (): HTMLInputElement[] => wrongIn(roots());
  marked(form, 'job', '소재와 기계');
  marked(shapes, 'shape', '다 깎은 모양');
  marked(turned, 'flip', '둘째 물림');
  const batch = new SizesCard({ inch: () => store.inch, table: () => v().table, put: (table) => set({ table }), roots, ghost: () => turnBox(host, () => h('span', {}), jobs, undefined, undefined, { store, like: card0?.panel ?? null, leave })!, job: () => v().name });
  const jobCard = new JobCard({ ...jobs, again: (x) => {
    leave();
    jobs.again(x);
  }, name: () => v().name, rename: (name) => set({ name }), file: () => ({ lathe: true, inch: store.inch, head: { dialect: store.dialect, diameter: store.diameter, wcs: store.wcs, cool: store.cool }, values: { ...v() } }), drawn: () => v().drawn, wrong: () => wrong().length > 0 }, opened);

  function draw(): void {
    const j = (key: JobKey, shown: string, range: Parameters<typeof f.num>[3]): HTMLElement => f.num(JOB_NAMES[key], shown, v()[key], range, (x) => {
      set({ [key]: x });
      if (key === 'face') card0?.refresh();
      flip?.draw();
    }, '', key);
    form.replaceChildren(
      f.row('기계', h('span', {}, '기계'), machine(leave)),
      f.row(
        '컨트롤러',
        h('span', {}, '컨트롤러'),
        f.pick('컨트롤러', store.dialect, [['', '고르십시오'], ...TURN_CRAFT_DIALECTS.map((d) => [d, NC_DIALECT_NAMES[d]] as const)], (d) => {
          put({ dialect: d as Store['dialect'] });
          again(form, '컨트롤러');
        }),
        f.pick('단위', store.inch ? 'inch' : 'mm', [['mm', 'mm'], ['inch', 'inch']], (x) => {
          put({ inch: x === 'inch' });
          card0?.stop();
          card0 = null;
          again(form, '단위');
        }),
        ...(radii() ? [f.pick('X를 적는 법', store.diameter ? 'dia' : 'rad', [['dia', 'X는 지름'], ['rad', 'X는 반지름']], (x) => {
          put({ diameter: x === 'dia' });
          build();
        })] : []),
        f.pick('작업 좌표계', store.wcs, [['', '적지 않음'], ...WCS.map((w) => [w, w] as const)], (wcs) => {
          put({ wcs });
          build();
        }),
        f.check('절삭유(M8)', store.cool, (cool) => {
          put({ cool });
          build();
        }),
      ),
      f.row('소재', h('span', {}, '소재'), j('outer', l('바깥지름'), SIZE), j('inner', `안지름(${u()}, 봉이면 0)`, MONEY), j('front', '지금 앞면 Z', ANY), j('length', l('길이'), SIZE), j('grip', l('척이 무는 길이'), SIZE)),
      f.row('거리와 자리', h('span', {}, '거리와 자리'), j('gap', l('소재에서 뗄 거리'), SIZE), j('clear', l('척의 조에서 뗄 거리'), SIZE), j('safeX', '공구를 바꾸는 자리 X(지름)', SIZE), j('safeZ', '공구를 바꾸는 자리 Z', ANY)),
      f.row('다 깎은 앞면', h('span', {}, '다 깎은 앞면'), j('face', '다 깎은 앞면 Z', ANY)),
    );
    way.replaceChildren(
      f.row('모양을 넣는 법', h('span', {}, '모양을 넣는 법'), f.pick('모양을 넣는 법', v().drawn ? 'sheet' : 'table', [['table', '계단의 표로'], ['sheet', '도면(DXF)의 단면에서']], (x) => {
        set({ drawn: x === 'sheet' });
        again(way, '모양을 넣는 법');
      }), ...(v().drawn ? [f.pick('물리는 횟수', v().twice ? 'two' : 'one', [['one', '한 번 물려'], ['two', '뒤집어 두 번 물려']], (x) => {
        set({ twice: x === 'two' });
        card0?.refresh();
        again(way, '물리는 횟수');
      })] : [])),
    );
    if (!v().drawn) {
      card0?.stop();
      card0 = null;
      shapes.replaceChildren(shape('out'), shape('in'));
    } else if (!card0) {
      card0 = new SectionCard({
        inch: () => store.inch,
        sheet: () => v().sheet,
        putSheet: (patch) => set({ sheet: { ...v().sheet, ...patch } }),
        pick: () => v().cut,
        put: (patch) => set({ cut: { ...v().cut, ...patch } }),
        face: () => v().face,
        two: twice,
        hole: () => ((q) => (!twice() || q === '1' ? 1 : q === '2' ? 2 : q || null))(v().flip.hole),
        changed: () => {
          flip?.draw();
          build();
          for (const go of waits.splice(0)) go();
        },
        like: seed?.like ?? null,
      });
      shapes.replaceChildren(card0.el);
    }
    cards.replaceChildren(...(twice() ? [h('h4', { class: 'cr-setup' }, SETUP[1])] : []), ...v().parts.map((p, k) => card(p, k, 'parts')), adder('parts'));
    if (!twice()) {
      flip = null;
      turned.replaceChildren();
      return cards2.replaceChildren();
    }
    if (!flip) {
      flip = new FlipCard({ inch: () => store.inch, pick: () => v().flip, put: (patch) => {
        set({ flip: { ...v().flip, ...patch } });
        if ('hole' in patch) card0?.refresh();
      }, form: () => (card0?.got?.ok ? (card0.got.form.out ?? null) : null), bored: () => v().cut.in.length > 0, spare: meat, changed: build });
      turned.replaceChildren(flip.el);
    } else flip.draw();
    cards2.replaceChildren(h('h4', { class: 'cr-setup' }, SETUP[2]), ...v().next.map((p, k) => card(p, k, 'next')), adder('next'));
  }
  /** 첫 물림의 값에서 셈한, 둘째 앞면에 남을 살 */
  function meat(): { rest: number; cut: boolean } | null {
    const { face, front, length, parts } = v();
    const got = card0?.got;
    if (!got?.ok || face === null) return null;
    const back = face - got.length;
    const cut = parts.find((p) => p.kind === 'part');
    const end = cut ? cut.z : front === null || length === null ? null : front - length;
    return end === null || back - end < 0 ? null : { rest: Number((back - end).toFixed(store.inch ? 4 : 3)), cut: !!cut };
  }
  /** 칸을 다시 그리고, 고르던 칸으로 초점을 돌린다 */
  function again(root: HTMLElement, label: string, k = -1): void {
    draw();
    (k < 0 ? root : root.children[k])?.querySelector<HTMLElement>(`select[aria-label="${label}"]`)?.focus({ preventScroll: true });
    build();
  }
  /** 바깥이나 안의 계단 표 */
  function shape(side: TurnSide): HTMLElement {
    const rows = v()[side];
    const title = SIDES[side];
    const row = (s: Step, k: number): HTMLElement => {
      const at = `${fmtInt(k + 1)}번째 계단`;
      const drop = h('button', { class: 'btn small cr-drop', type: 'button', 'aria-label': `${at} 빼기` }, '빼기');
      drop.addEventListener('click', () => {
        set({ [side]: v()[side].filter((_, i) => i !== k) });
        draw();
        const now = shapes.children[side === 'out' ? 0 : 1]!;
        (now.querySelectorAll<HTMLElement>('.cr-drop')[Math.min(k, v()[side].length - 1)] ?? now.querySelector<HTMLElement>('.cr-more'))?.focus({ preventScroll: true });
        build();
      });
      const named = (name: string): string => `${at}: ${uiText(name)}`;
      const n = (key: 'dia' | 'z' | 'size' | 'root', name: string, shown: string, range: Parameters<typeof f.num>[3]): HTMLElement => f.num(named(name), shown, s[key], range, (x) => setStep(side, k, { [key]: x }), '', key);
      const pick = f.pick(named('앞쪽 귀'), s.edge, [['sharp', '뾰족한 귀'], ['chamfer', '모따기'], ['round', '둥글림']], (edge) => {
        setStep(side, k, { edge: edge as Step['edge'] });
        again(shapes, named('앞쪽 귀'), side === 'out' ? 0 : 1);
      });
      return marked(f.row(at, h('span', {}, at), n('dia', '지름', l('지름'), SIZE), n('z', '끝의 Z', '끝의 Z', ANY), pick, ...(s.edge === 'sharp' ? [] : [n('size', '앞쪽 귀의 크기', l('크기'), SIZE)]), n('root', '뒤쪽 귀의 둥글림', l('뒤쪽 귀의 둥글림'), MONEY), drop), `#${s.id}`, `${title} · ${at}`);
    };
    const more = h('button', { class: 'btn small cr-more', type: 'button' }, '계단 더하기');
    more.addEventListener('click', () => {
      set({ [side]: [...v()[side], stepIn({ id: v().seq + 1 })], seq: v().seq + 1 });
      draw();
      shapes.children[side === 'out' ? 0 : 1]!.querySelectorAll<HTMLElement>('.jn-row')[v()[side].length - 1]?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
      build();
    });
    return h(
      'section',
      { class: 'cr-card pl-form', role: 'group', 'aria-label': title },
      h('div', { class: 'cr-title' }, h('h4', {}, title), more),
      h('p', { class: 'ce-note' }, side === 'out' ? '앞면에서 척 쪽으로 차례대로 넣습니다. 척으로 갈수록 굵어져야 하고, 끝 계단 뒤는 소재의 지름 그대로 둡니다.' : '앞면에서 척 쪽으로 차례대로 넣습니다. 척으로 갈수록 가늘어져야 하고, 드릴로 뚫은 구멍보다 굵어야 합니다.'),
      ...rows.map(row),
    );
  }
  function card(p: Part, k: number, of: Parts): HTMLElement {
    const kind = p.kind;
    const root = of === 'parts' ? cards : cards2;
    /** 가공의 카드 앞에 놓인 것의 수(물림의 이름) */
    const lead = twice() ? 1 : 0;
    const n = (key: ToolKey | PartKey, shown: string, range: Parameters<typeof f.num>[3]): HTMLElement => f.num(own(p, key), shown, p[key], range, (x) => {
      setPart(of, k, { [key]: x });
      if (of === 'parts' && kind === 'part') flip?.draw();
    }, '', key);
    const move = (by: number): void => {
      const parts = [...v()[of]];
      const [x] = parts.splice(k, 1);
      if (by) parts.splice(k + by, 0, x!);
      set({ [of]: parts });
      draw();
      const next = by ? root.children[lead + k + by]?.querySelector<HTMLElement>(by < 0 ? '.cr-up:not(:disabled), .cr-down' : '.cr-down:not(:disabled), .cr-up') : (root.children[lead + Math.min(k, parts.length - 1)] ?? root).querySelector<HTMLElement>('.cr-out, button');
      next?.focus({ preventScroll: true });
      build();
    };
    const act = (label: string, cls: string, off: boolean, by: number): HTMLButtonElement => {
      const b = h('button', { class: `btn small ${cls}`, type: 'button', disabled: off }, label);
      b.addEventListener('click', () => move(by));
      return b;
    };
    const thread = isThread(kind);
    return h(
      'section',
      { class: 'cr-card pl-form', role: 'group', 'aria-label': `${fmtInt(k + 1)}번 가공: ${uiText(KINDS[kind])}`, 'data-in': `#${p.id}`, 'data-title': `${of === 'next' ? '둘째 물림 · ' : ''}${fmtInt(k + 1)}번 가공 · ${KINDS[kind]}` },
      h('div', { class: 'cr-title' }, h('h4', {}, h('span', {}, `${fmtInt(k + 1)}번 가공`), ' ', h('span', {}, KINDS[kind])), h('div', { class: 'share-actions' }, act('위로', 'cr-up', !k, -1), act('아래로', 'cr-down', k === v()[of].length - 1, 1), act('빼기', 'cr-out', false, 0))),
      f.row(
        '공구',
        h('span', {}, '공구'),
        n('call', '공구 번호', COUNT),
        n('offset', '보정 번호(비우면 공구 번호)', COUNT),
        ...(turns(kind) ? [f.pick('날이 향한 쪽', p.way, [['chuck', '척 쪽을 향한 날'], ['front', '앞을 향한 날']], (way) => {
          setPart(of, k, { way: way as Part['way'] });
          if (v().drawn) return again(root, '날이 향한 쪽', lead + k);
          build();
        })] : []),
        ...(kind === 'drill' ? [n('dia', l('지름'), SIZE), n('angle', '드릴의 끝 각(도)', SIZE)] : thread ? [] : [n('r', blade(kind) ? l('날 귀의 반지름') : l('날 끝 반지름'), MONEY)]),
        ...(blade(kind) ? [n('width', l('날의 폭'), SIZE)] : []),
        ...(inside(kind) ? [n('bar', l('바의 지름'), SIZE)] : []),
      ),
      v().drawn && shaped(kind) ? f.row('날의 꼴', h('span', {}, '날의 꼴'), ...edged(p, k, of)) : null,
      f.row(
        '속도',
        h('span', {}, '속도'),
        ...(steady(kind) ? [] : [f.pick('돌리는 법', p.css ? 'css' : 'rpm', [['rpm', '회전수로'], ['css', '절삭 속도로']], (x) => {
          setPart(of, k, { css: x === 'css' });
          again(root, '돌리는 법', lead + k);
        })]),
        n('speed', p.css && !steady(kind) ? `절삭 속도(${store.inch ? 'ft/min' : 'm/min'})` : '회전수', SIZE),
        ...(p.css && !steady(kind) ? [n('max', '가장 빠른 회전수', COUNT)] : []),
        ...(thread ? [] : [n('feed', `한 바퀴에 나아가는 이송(${u()})`, SIZE)]),
      ),
      f.row(
        '깎는 법',
        h('span', {}, '깎는 법'),
        ...(thread ? [n('floor', l('호칭 지름'), SIZE), n('pitch', l('피치'), SIZE), n('depth', `골의 깊이(${u()}, 반지름으로)`, SIZE), n('start', '시작하는 Z', ANY), n('z', '끝나는 Z', ANY), n('times', '깎는 횟수', COUNT), n('run', l('앞에서 달려 들어갈 거리'), SIZE), n('over', l('끝에서 더 갈 거리'), SIZE)] : []),
        ...(!thread && Z_NAMES[kind] ? [n('z', Z_NAMES[kind], ANY)] : []),
        ...(kind === 'groove' ? [n('wide', l('홈의 폭'), SIZE), n('floor', l('홈 바닥의 지름'), SIZE)] : []),
        ...(kind === 'drill' || blade(kind) ? [n('q', `한 번에 들어가는 깊이(${u()}, 0이면 한 번에)`, MONEY)] : []),
        ...(turns(kind) ? [n('down', kind.startsWith('finish') ? l('한 번에 깎아도 되는 두께') : kind === 'face' ? l('한 번에 깎는 깊이') : `한 번에 깎는 깊이(${u()}, 반지름으로)`, SIZE)] : []),
        ...(kind.startsWith('rough') ? [n('leave', l('정삭으로 남길 살'), MONEY)] : []),
      ),
    );
  }
  /** 날의 꼴: 두 변의 각과 길이. 뒷날의 각은 꼭지각에서 셈해 보이고, 넣는 것은 사람이 한다 */
  function edged(p: Part, k: number, of: Parts): HTMLElement[] {
    const at = (): Element | undefined => (of === 'parts' ? cards : cards2).children[k + (twice() ? 1 : 0)];
    const n = (key: ToolKey, shown: string, holder = ''): HTMLElement => f.num(NAMES[key], shown, p[key], SIZE, (x) => {
      setPart(of, k, { [key]: x });
      if (key !== 'lead' && key !== 'nose') return;
      draw();
      turnTo(key === 'lead' ? 'nose' : 'trail');
    }, holder, key);
    /** 다시 그린 칸에서 다음에 넣을 것으로 */
    const turnTo = (key: ToolKey): void => void [...(at()?.querySelectorAll('input') ?? [])].find((e) => e.getAttribute('aria-label') === NAMES[key])?.focus({ preventScroll: true });
    const back = p.lead === null || p.nose === null ? null : backOf(p.lead, p.nose);
    const take = h('button', { class: 'btn small', type: 'button' }, '이 각으로 넣기');
    take.addEventListener('click', () => {
      setPart(of, k, { trail: back });
      draw();
      turnTo('trail');
      build();
    });
    return [
      n('lead', '앞날의 각(도, 나아가는 쪽에서)'),
      n('nose', '인서트의 꼭지각(도, 셈에만)', '비워도 됨'),
      n('trail', '뒷날의 각(도, 깎은 겉에서)'),
      n('spare', '뒷날과 살 사이에 둘 각(도)'),
      n('long', l('날의 쓸 수 있는 길이')),
      ...(p.way === 'front' ? [n('hold', l('홀더의 폭'))] : []),
      ...(inside(p.kind) ? [n('out', l('바에서 날 끝이 나온 길이'))] : []),
      h('div', { class: 'ce-note' }, back === null ? h('span', {}, '도면에서 들어갔다 나오는 데를 이 각이 허락하는 데까지 깎습니다. 비우면 메워 둡니다.') : back > 0 ? h('span', {}, `꼭지각에서 셈한 뒷날의 각은 ${fmtNum(back, 2)}도입니다. 공구 목록의 값과 맞는지 보고 넣으십시오.`) : h('span', {}, '앞날의 각과 꼭지각을 더한 것이 180도보다 작아야 합니다.'), ...(back !== null && back > 0 && back !== p.trail ? [' ', take] : [])),
    ];
  }
  function adder(of: Parts): HTMLElement {
    const root = of === 'parts' ? cards : cards2;
    const copy = h('button', { class: 'btn small', type: 'button', disabled: !v().parts.length }, '첫 물림의 가공을 옮겨 적기');
    copy.addEventListener('click', () => {
      // 절단은 첫 물림의 것이고, Z는 물림마다 다르므로 비운다
      const { seq } = v();
      set({ next: [...v().next, ...v().parts.flatMap((p, k) => (p.kind === 'part' ? [] : [{ ...p, id: seq + 1 + k, z: null, start: null }]))].slice(0, MOST), seq: seq + v().parts.length });
      draw();
      cards2.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
      build();
    });
    const all = (Object.keys(KINDS) as Kind[]).map((kind) => {
      const b = h('button', { class: 'btn small', type: 'button', 'data-kind': kind }, KINDS[kind]);
      b.addEventListener('click', () => {
        const parts = v()[of];
        const sort = (p: { kind: Kind }): string => sortOf(shapeOfKind(p.kind));
        // 공구와 속도의 칸은 같은 날을 쓰는 바로 앞 가공 것을 옮겨 적는다
        const was = [...(of === 'next' ? v().parts : []), ...parts].reverse().find((p) => sort(p) === sort({ kind }));
        const next = partIn({ ...(was ? Object.fromEntries((['way', 'css', ...TOOL_KEYS] as const).map((x) => [x, was[x]])) : {}), id: v().seq + 1, kind });
        set({ [of]: [...parts, next], seq: next.id });
        draw();
        root.children[parts.length + (twice() ? 1 : 0)]?.querySelector<HTMLElement>('input')?.focus();
        build();
      });
      return b;
    });
    return h('div', { class: 'cr-add', role: 'group', 'aria-label': '가공 더하기' }, h('span', { class: 'ce-note' }, '가공 더하기'), h('div', { class: 'share-actions' }, ...all, ...(of === 'next' ? [copy] : [])));
  }

  // ───────────────────────── 셈 ─────────────────────────

  /** 가공의 이름. 두 번 물리면 물림도 함께 */
  const opName = (k: number, setup?: 1 | 2): HTMLElement => (setup && twice() ? h('b', {}, h('span', {}, SETUP[setup]), ' ', h('span', {}, `${fmtInt(k + 1)}번 가공`)) : h('b', {}, `${fmtInt(k + 1)}번 가공`));
  const needed = (l: readonly Part[], one: (name: Node, list: string[]) => (Node | string)[][], setup: 1 | 2): (Node | string)[][] => l.flatMap((p, k) => one(opName(k, setup), [...needs(p), ...(card0 && shaped(p.kind) && p.way === 'front' ? unshaped(p) : [])].flatMap((key) => (p[key] === null ? [own(p, key)] : []))));
  function lacks(): (Node | string)[][] {
    const x = v();
    const words = (list: string[]): (Node | string)[] => list.flatMap((t, i) => [...(i ? [', '] : []), h('span', {}, t)]);
    const one = (name: Node | null, list: string[]): (Node | string)[][] => (list.length ? [[...(name ? [name, ': '] : []), ...words(list)]] : []);
    const steps = (side: TurnSide): (Node | string)[][] => x[side].flatMap((s, k) => one(stepName(side, k), [...(s.dia === null ? ['지름'] : []), ...(s.z === null ? ['끝의 Z'] : []), ...(s.edge !== 'sharp' && s.size === null ? ['앞쪽 귀의 크기'] : []), ...(s.root === null ? ['뒤쪽 귀의 둥글림'] : [])]));
    return [...one(null, [...(store.dialect ? [] : ['컨트롤러']), ...JOB_KEYS.flatMap((k) => (x[k] === null ? [JOB_NAMES[k]] : []))]), ...(card0 ? one(h('b', {}, '도면의 단면'), card0.lacks()) : [...steps('out'), ...steps('in')]), ...needed(x.parts, one, 1), ...(flip ? [...one(h('b', {}, SETUP[2]), [...flip.lacks(), ...(x.next.length ? [] : ['깎을 것'])]), ...needed(x.next, one, 2)] : [])];
  }
  function jobOf(): TurnCraftJob {
    const x = v();
    const n = (q: Num): number => q ?? 0;
    const step = (s: Step): TurnStep => ({ dia: n(s.dia), z: n(s.z), edge: s.edge, size: s.edge === 'sharp' ? 0 : n(s.size), root: n(s.root) });
    return {
      stock: { outer: n(x.outer), inner: n(x.inner), front: n(x.front), length: n(x.length), grip: n(x.grip) },
      clear: n(x.clear),
      gap: n(x.gap),
      safe: { dia: n(x.safeX), z: n(x.safeZ) },
      face: n(x.face),
      out: card0 ? [] : x.out.map(step),
      in: card0 ? [] : x.in.map(step),
      ...(card0?.got?.ok ? { form: card0.got.form, mm: store.inch ? 25.4 : 1 } : {}),
      parts: partsOf(x.parts),
    };
  }
  function partsOf(l: readonly Part[]): TurnCraftPart[] {
    const n = (q: Num): number => q ?? 0;
    return l.map((p): TurnCraftPart => {
      const css = p.css && !steady(p.kind);
      const tool: TurnCraftTool = { call: n(p.call), offset: p.offset, way: turns(p.kind) ? p.way : 'chuck', r: isThread(p.kind) || p.kind === 'drill' ? 0 : n(p.r), width: blade(p.kind) ? n(p.width) : 0, dia: p.kind === 'drill' ? n(p.dia) : 0, angle: Math.min(180, n(p.angle)), bar: inside(p.kind) ? n(p.bar) : 0, css, speed: n(p.speed), max: css ? p.max : null, feed: n(p.feed), ...(card0 && shaped(p.kind) ? { lean: leanOf(p) } : {}) };
      return { ...shapeOfKind(p.kind), tool, down: n(p.down), leave: n(p.leave), z: n(p.z), q: n(p.q), width: n(p.wide), dia: n(p.floor), start: n(p.start), pitch: n(p.pitch), depth: n(p.depth), times: n(p.times), run: n(p.run), over: n(p.over) };
    });
  }
  const nameOf = (head: TurnCraftHead, setup?: 1 | 2): string => `craft${stamp ? `-${stamp.name}` : ''}${setup ? `-${setup}` : ''}.${head.dialect === 'siemens' ? 'mpf' : 'nc'}`;
  const optsOf = (x: Done): NcOpenOptions => {
    const { outer, inner, front, length, left } = x.job.stock;
    return { dialect: x.head.dialect, lathe: true, stock: { min: [-outer / 2, -outer / 2, front - length], max: [outer / 2, outer / 2, front], bore: inner / 2, ...(left ? { left } : {}) } };
  };
  async function run(): Promise<void> {
    job?.abort();
    const { signal } = (job = new AbortController());
    const alive = (): boolean => !signal.aborted && live;
    done = null;
    mades = [];
    setting = '';
    open.disabled = save.disabled = true;
    // 두 번 물리면 글마다의 단추를 답 안에 둔다
    open.hidden = save.hidden = twice();
    const odd = wrong();
    if (odd.length) {
      told.textContent = '';
      return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '잘못 적은 칸이 있어 짓지 않았습니다.')), h('ul', { class: 'rs-why' }, ...odd.map((e) => h('li', {}, e.getAttribute('aria-label')!))));
    }
    if (card0?.joining) {
      out.replaceChildren();
      told.textContent = '도면의 선을 잇는 중입니다.';
      return;
    }
    const empty = lacks();
    if (!v().parts.length || empty.length) {
      out.replaceChildren(...(empty.length && v().parts.length ? [h('p', { class: 'ce-note' }, '넣지 않은 값이 있어 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...empty.map((c) => h('li', {}, ...c)))] : []));
      told.textContent = v().parts.length ? '' : '깎을 것을 더하십시오.';
      return;
    }
    if (card0?.fault()) {
      told.textContent = '';
      return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '도면의 단면을 읽지 못해 짓지 않았습니다.')));
    }
    // 꼭지각에서 셈한 것보다 큰 뒷날의 각은 있을 수 없다
    const over = ([1, 2] as const).flatMap((setup) => (setup === 1 ? v().parts : twice() ? v().next : []).flatMap((p, k) => (card0 && shaped(p.kind) && p.lead !== null && p.nose !== null && p.trail !== null && p.trail > backOf(p.lead, p.nose) + 0.005 ? [[opName(k, setup), ': ', h('span', {}, `뒷날의 각(${fmtNum(p.trail, 2)}도)이 앞날의 각과 인서트의 꼭지각에서 셈한 것(${fmtNum(backOf(p.lead, p.nose), 2)}도)보다 큽니다. 그대로 지으면 날의 등이 살에 닿습니다.`)]] : [])));
    if (over.length) {
      told.textContent = '';
      return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '이 값으로는 짓지 않습니다.')), h('ul', { class: 'rs-why' }, ...over.map((c) => h('li', {}, ...c))));
    }
    const head: TurnCraftHead = { dialect: store.dialect as TurnCraftDialect, inch: store.inch, diameter: !radii() || store.diameter, wcs: store.wcs, cool: store.cool, ...(stamp ? { size: stamp.lines } : {}) };
    told.textContent = '짓는 중입니다.';
    try {
      if (twice()) return await runTwo(head, signal, alive);
      const x = await make(jobOf(), head, signal, alive);
      if (x) paint(x);
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      told.replaceChildren(mixSpan(mix`짓지 못했습니다: ${errorParts(e)}`));
    }
  }
  /** 글 하나를 짓고 다시 읽어 깎아 본다. 그 사이에 값이 바뀌었으면 null */
  async function make(spec: TurnCraftJob, head: TurnCraftHead, signal: AbortSignal, alive: () => boolean, more: Pick<Done, 'setup' | 'split' | 'held' | 'meet'> = {}): Promise<Done | null> {
    const x: Done = { job: spec, head, cuts: null, whys: [], made: null, now: null, seen: null, ...more };
    const got = await sliced(makeTurn(spec), alive);
    if (!got || !alive()) return null;
    if (!got.ok) return { ...x, whys: got.whys };
    x.cuts = got.cuts;
    const made = writeTurn(spec, got.cuts, head);
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const now = (await client.open(nameOf(head), new TextEncoder().encode(made.text).buffer as ArrayBuffer, optsOf(x)).finally(() => client.dispose())).nc ?? null;
    if (!alive()) return null;
    x.now = now;
    x.seen = now ? await sliced(checkTurn(spec, got.cuts, made, head, now as unknown as TurnCraftDoc), alive) : { ok: false, fault: 'read', part: -1, line: -1 };
    if (!x.seen || !alive()) return null;
    if (x.seen.ok) x.made = made;
    return x;
  }
  /** 652차: 두 물림. 첫 글로 깎은 모양을 뒤집어 둘째 글의 소재로 쓰고, 둘을 이어 깎은 모양이 도면과 같아야 낸다 */
  async function runTwo(head: TurnCraftHead, signal: AbortSignal, alive: () => boolean): Promise<void> {
    const refuse = (title: string, l: (Node | string)[][]): void => {
      told.textContent = '';
      out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, title)), rowsOf(l));
    };
    const { face, rest, safe, ...a } = flip!.ask();
    const { form: _, ...first } = jobOf();
    const got = planTwo({ ...a, section: card0!.ask()!, first: { ...first, mm: store.inch ? 25.4 : 1 }, second: { face, rest, safe, parts: partsOf(v().next) } });
    if (!got.ok) return refuse('이 값으로는 짓지 않습니다.', whyRows(got.whys, len));
    const { plan } = got;
    const tol = store.inch ? 0.0005 : 0.01;
    const one = await make(plan.first, head, signal, alive, { setup: 1, split: a.split, ...(a.meet == null ? {} : { meet: a.meet }) });
    if (!one) return;
    if (!one.made || !one.seen?.ok) return paint(one);
    const next = secondJob(plan, one.seen.solid, tol);
    if (!next.ok) return refuse('이 값으로는 짓지 않습니다.', whyRows(next.whys, len));
    const two = await make(next.job, head, signal, alive, { setup: 2, split: plan.split, held: next.held, ...(a.meet == null ? {} : { meet: plan.bore!.at }) });
    if (!two) return;
    if (!two.made || !two.seen?.ok) return paint(two);
    const seen = await sliced(seeTwo({ plan, held: next.held, solid: two.seen.solid, one: { job: one.job, cuts: one.cuts! }, two: { job: two.job, cuts: two.cuts! }, tol }), alive);
    if (!seen || !alive()) return;
    if (seen.ok) return paintTwo(one, two, seen.facts);
    if ('broke' in seen) return refuse('두 글을 이어 깎아 보니 도면에서는 막힌 두 구멍이 만나 뚫려 내지 않습니다.', [[h('b', {}, SETUP[2]), ': ', h('span', { translate: 'no' }, `Z${len(seen.broke)}`), ' — ', h('span', {}, '드릴의 끝은 온 지름보다 깊이 들어갑니다. 드릴의 깊이를 줄이십시오.')]]);
    if ('over' in seen) return refuse('두 글을 이어 깎아 보니 도면보다 더 깎는 데가 있어 내지 않습니다.', [[h('b', {}, SETUP[2]), ': ', h('span', { translate: 'no' }, `Z${len(seen.over[0])} ⌀${len(seen.over[1])}`)]]);
    refuse('두 글을 이어 깎아도 도면보다 살이 남는 데가 있어 내지 않습니다. 자리와 두께(반지름으로)', [...leftRows(seen.left, len), ...([1, 2] as const).flatMap((k) => (seen.left.some((q) => q.setup === k && (q.way === 'shape' || q.way === 'more')) ? blindRows(k === 1 ? v().parts : v().next, 'out', k) : []))]);
  }

  // ───────────────────────── 답 ─────────────────────────

  const rowsOf = (l: (Node | string)[][]): HTMLElement => h('ul', { class: 'rs-why' }, ...l.map((q) => h('li', {}, ...q)));
  /** 그 글의 가공 칸들 */
  const partsFor = (x: Done): Part[] => (x.setup === 2 ? v().next : v().parts);
  /** 날의 꼴을 넣지 않아 들어간 데를 메워 둔 가공들 */
  const blindRows = (l: readonly Part[], side: TurnSide, setup?: 1 | 2): (Node | string)[][] => l.flatMap((p, k) => (shaped(p.kind) && inside(p.kind) === (side === 'in') && unshaped(p).length ? [[opName(k, setup), ': ', h('span', {}, '날의 꼴이 비어 있어 들어갔다 나오는 데를 메워 두고 깎았습니다. 빈 칸'), ': ', ...unshaped(p).flatMap((key, i) => [...(i ? [', '] : []), h('span', {}, NAMES[key])])]] : []));
  const note = (t: string | Mixed): (Node | string)[] => (typeof t === 'string' ? [h('span', {}, t)] : [mixSpan(t)]);
  /** 652차: 두 글과 물림마다의 세팅 */
  function paintTwo(one: Done, two: Done, facts: TwoFacts): void {
    told.textContent = '두 글을 다시 읽어 이어 깎아 보니 다 깎은 모양이 도면과 같습니다.';
    const sheet = { one: one.job, two: two.job, held: two.held!, facts, soft: v().flip.soft === 'soft', len };
    const lines = sheetOf(sheet);
    const own = flipNotes(sheet);
    mades = [one, two];
    setting = sheetText(lines, own, uiText);
    const acts = (x: Done, setup: 1 | 2): HTMLElement => {
      const go = button(setup === 1 ? '첫 물림의 글을 새 문서로 열기' : '둘째 물림의 글을 새 문서로 열기', 'btn small');
      const keep = button(setup === 1 ? '첫 물림의 글 저장' : '둘째 물림의 글 저장', 'btn small');
      go.addEventListener('click', () => openDoc(x));
      keep.addEventListener('click', () => saveDoc(x));
      return h('div', { class: 'share-actions' }, go, keep);
    };
    // 두 글에 함께 드는 말은 끝에 한 번, 나머지는 그 물림에
    const key = (t: string | Mixed): string => (typeof t === 'string' ? t : JSON.stringify(t));
    const [a, b] = [notes(one), notes(two)];
    const both = a.filter((t) => b.some((q) => key(q) === key(t)));
    const mine = (l: typeof a): typeof a => l.filter((t) => !both.some((q) => key(q) === key(t)));
    const keepSheet = button('세팅 글 저장', 'btn small');
    keepSheet.addEventListener('click', () => withExport('세팅 글 저장', (x) => x.saveText(`craft${stamp ? `-${stamp.name}` : ''}-setup.txt`, '.txt', new TextEncoder().encode(setting), '두 물림의 세팅 글을 저장했습니다.')));
    const part = (x: Done, setup: 1 | 2): (Node | string)[] => [headLine(SETUP[setup]), acts(x, setup), rowsOf([...lines[setup], ...mine(setup === 1 ? a : b)].map(note)), section(x), pieces((x.seen as Extract<TurnSeen, { ok: true }>).facts) ?? '', table(x, (x.seen as Extract<TurnSeen, { ok: true }>).facts)];
    out.replaceChildren(...part(one, 1), ...part(two, 2), headLine('알아 둘 것'), h('div', { class: 'share-actions' }, keepSheet), rowsOf([...own, ...both].map(note)));
  }
  function paint(x: Done): void {
    done = x.made ? x : null;
    mades = x.made ? [x] : [];
    open.disabled = save.disabled = !x.made;
    told.textContent = x.made ? '다시 읽어 깎아 보니 단면이 넣은 치수와 같습니다.' : '';
    const rows = (...c: (Node | string)[][]): HTMLElement => rowsOf(c);
    const of = (k: number, w?: TurnWhy): (Node | string)[] => (w?.side ? [...(x.setup ? [h('b', {}, SETUP[x.setup]), ' '] : []), w.step === undefined ? h('b', {}, SIDES[w.side]) : stepName(w.side, w.step), ': '] : k < 0 ? (x.setup ? [h('b', {}, SETUP[x.setup]), ': '] : []) : [opName(k, x.setup), ': ']);
    if (x.whys.length) return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '이 값으로는 짓지 않습니다.')), rows(...x.whys.map((w) => [...of(w.part, w), h('span', {}, REASON[w.text](w.at.map((q) => (COUNTS.has(w.text) ? fmtInt(q) : len(q)))))])));
    if (x.seen && !x.seen.ok) return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '새 프로그램을 내지 않습니다.')), rows([...of(x.seen.part), h('span', {}, FAULT[x.seen.fault]), ...(x.seen.at ? [' ', h('span', { translate: 'no' }, `Z${len(x.seen.at[0])} ⌀${len(x.seen.at[1])}`)] : []), ...(x.seen.text ? [' ', h('span', {}, x.seen.text)] : [])]));
    if (!x.made || !x.seen?.ok) return;
    out.replaceChildren(...remains(x), headLine('새 프로그램'), section(x), sizes(x, x.seen.facts) ?? pieces(x.seen.facts) ?? '', table(x, x.seen.facts), headLine('알아 둘 것'), rows(...notes(x).map((t) => (typeof t === 'string' ? [h('span', {}, t)] : [mixSpan(t)]))));
  }
  /** 도면의 모양에서 깎지 못하고 남은 데: 무엇보다 먼저 말한다 */
  function remains(x: Done): HTMLElement[] {
    const { job: j } = x;
    const near = 0.01 / (store.inch ? 25.4 : 1);
    const some = (q: readonly string[]): string => q.slice(0, 6).join(', ') + (q.length > 6 ? ' …' : '');
    const spot = (q: { from: number; to: number; t: number }): string => `Z${len(q.from)} ~ Z${len(q.to)} (${len(q.t)})`;
    return (['out', 'in'] as const).flatMap((side) => {
      const last = x.cuts!.filter((c) => c.after && j.parts[c.part]!.side === side).pop();
      const form = j.form?.[side];
      if (!last || !form?.bare) return [];
      // 「바깥 홈」을 그 자리에 더해 바닥까지 깎았으면 남지 않는다
      const dug = (d: { from: number; to: number; w: number }): boolean => side === 'out' && j.parts.some((p) => p.kind === 'groove' && p.z <= d.to + near && p.z + p.width >= d.from - near && p.dia / 2 <= d.w + near);
      const mine = j.parts.flatMap((p, k) => (p.side === side && (p.kind === 'rough' || p.kind === 'finish') ? [[p, k] as const] : []));
      const lean = [...mine].reverse().find(([p]) => p.tool.lean)?.[0].tool.lean ?? null;
      const left = restOf(form.bare, last.after!, last.surface!, lean, near / 2).filter((d) => !dug(d));
      const thin = last.skins ?? [];
      const bare = left.length ? blindRows(partsFor(x), side).map((q) => h('li', {}, ...q)) : [];
      const line = (t: string, q: readonly string[]): HTMLElement[] => (q.length ? [h('li', {}, h('span', {}, t), ': ', h('span', { translate: 'no' }, some(q)))] : []);
      const ways = side === 'out' ? [line('같은 각의 날이 앞을 향하면 깎을 수 있는 데(홀더가 척 쪽의 턱에 닿는지는 그 날로 지어 봐야 압니다)', left.filter((d) => d.front).map(spot)), line('부품을 돌려 물리면 뒤에서 깎을 수 있는 데', left.filter((d) => !d.front && d.flip).map(spot)), line(lean ? '뒷날의 각이 더 크거나 더 긴 날, 또는 「바깥 홈」으로 깎을 데' : '날의 꼴을 넣거나 「바깥 홈」으로 깎을 데', left.filter((d) => !d.front && !d.flip).map(spot))].flat() : [];
      return [
        ...(left.length ? [h('p', { class: 'ud-error' }, h('b', {}, side === 'out' ? '바깥에 깎지 못하고 남는 데가 있습니다.' : '안에 깎지 못하고 남는 데가 있습니다.'), ' ', h('span', {}, '자리와 두께(반지름으로)'), ': ', h('span', { translate: 'no' }, some(left.map(spot)))), ...(ways.length + bare.length ? [h('ul', { class: 'rs-why' }, ...ways, ...bare)] : [])] : []),
        ...(thin.length ? [h('p', { class: 'ud-error' }, h('b', {}, side === 'out' ? '바깥에 황삭의 날만 들어간 데가 있습니다.' : '안에 황삭의 날만 들어간 데가 있습니다.'), ' ', h('span', {}, '정삭으로 남긴 살이 그대로 있습니다'), ': ', h('span', { translate: 'no' }, some(thin.map(spot))))] : []),
      ];
    });
  }
  function notes(x: Done): (string | Mixed)[] {
    const { job: j, head: hd, made, now } = x;
    const time = now ? now.stats.time - now.stats.toolChangeTime : 0;
    const has = (...k: TurnCraftPart['kind'][]): boolean => j.parts.some((p) => k.includes(p.kind));
    const rough = (['out', 'in'] as const).flatMap((side) => { const l = j.parts.filter((p) => p.side === side && (p.kind === 'rough' || p.kind === 'finish')); return l.length && l[l.length - 1]!.kind === 'rough' ? [side === 'out' ? '바깥은 황삭까지만 합니다. 정삭으로 남긴 살이 그대로 있습니다.' : '안지름은 황삭까지만 합니다. 정삭으로 남긴 살이 그대로 있습니다.'] : []; });
    const offsets = new Map(j.parts.map((p) => [p.tool.call, p.tool.offset ?? p.tool.call] as const));
    // 도면의 모양: 쪽마다 마지막 가공이 귀에 남긴 살
    const nooks = (['out', 'in'] as const).flatMap((side) => {
      const l = nooksOf(j, x.cuts!, x.split ?? -Infinity, x.meet).filter((q) => q.side === side).sort((a, b) => b.t - a.t);
      if (!l.length) return [];
      const text = l.slice(0, 6).map((q) => `Z${len(q.z)} ⌀${len(2 * Math.abs(q.w))} (${len(q.t)})`).join(', ') + (l.length > 6 ? ' …' : '');
      return [side === 'out' ? `바깥의 오목한 귀에서 날 끝의 반지름이 들어가지 못해 더 남는 살(두께): ${text}` : `안의 오목한 귀에서 날 끝의 반지름이 들어가지 못해 더 남는 살(두께): ${text}`];
    });
    const cutting = j.parts.filter((p) => j.form?.[p.side] && (p.kind === 'rough' || p.kind === 'finish'));
    const [edged, blind] = [cutting.some((p) => p.tool.lean), cutting.some((p) => !p.tool.lean)];
    return [
      '걸린 것이 없다는 것은 넣은 값으로 본 데까지의 답이고, 안전하다는 뜻이 아닙니다. 처음 돌릴 때는 급속을 낮추고 한 블록씩 확인하십시오.',
      ...(edged ? ['날의 꼴을 넣은 가공은 두 변과 홀더가 그때 남은 살에 닿지 않는지 다시 읽어 봤습니다. 공구대와 심압대는 보지 않았습니다. 척은 조의 앞면만 봤습니다.'] : []),
      ...(!edged ? ['공구대와 홀더, 날의 뒤쪽이 닿는지는 보지 않았습니다. 척은 조의 앞면만 봤습니다.'] : blind ? ['날의 꼴을 넣지 않은 가공은 홀더와 날의 뒤쪽이 닿는지 보지 않았습니다.'] : []),
      hd.diameter ? 'X는 지름으로 적었습니다. 기계가 반지름으로 읽게 되어 있지 않은지 확인하십시오.' : 'X는 반지름으로 적었습니다. 기계가 지름으로 읽게 되어 있지 않은지 확인하십시오.',
      ...(has('face', 'rough', 'finish') ? ['날 끝의 반지름은 길에 이미 들어 있습니다. G41 · G42를 켜거나 컨트롤러의 노즈 반지름으로 한 번 더 보정하지 마십시오. 공구의 X와 Z는 날이 닿는 두 면(가상의 날 끝)에서 재십시오.'] : []),
      ...(has('groove', 'part') ? ['홈과 절단의 날은 척 쪽 귀에서 Z를 재십시오.'] : []),
      ...(has('groove') && j.parts.some((p) => p.kind === 'groove' && p.tool.r > 0) ? ['홈 바닥의 두 귀에는 날 귀의 반지름이 남습니다.'] : []),
      ...(has('thread') ? ['나사의 날은 가운데의 끝에서 Z를 재십시오. 회전수와 피치에서 앞에서 달려 들어갈 거리가 넉넉한지 확인하십시오. 끝에서 더 간 자리에도 나사가 조금 파입니다.'] : []),
      ...(has('part') ? ['맨 끝에 부품을 잘라 냅니다. 떨어지는 부품을 받을 준비가 되었는지 확인하십시오.'] : []),
      ...rough,
      ...nooks,
      ...(time > 0 ? [[`예상 시간 ${formatDuration(time)}(공구를 바꾸는 시간은 빼고)`] as Mixed] : []),
      ...[...offsets].flatMap(([t, o]) => (o !== t ? [`T${fmtInt(t)}은(는) 보정 ${fmtInt(o)}번을 씁니다. 그 번호에 이 공구의 값을 넣으십시오.`] : [])),
      ...(hd.wcs ? [] : ['작업 좌표계를 적지 않았습니다. 기계에 켜져 있는 원점으로 깎습니다.']),
      ...(hd.dialect === 'fanuc' || hd.dialect === 'haas' ? ['프로그램 번호(O)는 넣지 않았습니다. 기계에 넣을 때 쓰지 않는 번호를 붙이십시오.'] : []),
      ...(made!.changes > 1 ? [`공구를 ${fmtInt(made!.changes)}번 부릅니다. 이어지는 가공의 공구가 같으면 갈지 않습니다.`] : []),
    ];
  }
  const cell = (t: string): HTMLElement => h('td', { class: 'num', translate: 'no' }, t);
  const grid = (label: string, head: [string, boolean][], body: HTMLElement[]): HTMLElement => h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': label }, h('thead', {}, h('tr', {}, ...head.map(([t, num]) => h('th', { class: num ? 'num' : null }, t)))), h('tbody', {}, ...body)));
  /** 도면의 토막마다: 도면의 치수와 잰 치수 */
  function pieces(facts: TurnFacts2): HTMLElement | null {
    const all = (['out', 'in'] as const).flatMap((side) => facts.form[side].map((q) => [side, q] as const));
    if (!all.length) return null;
    const pair = ([a, b]: readonly [number, number]): string => (!Number.isFinite(a) || !Number.isFinite(b) ? '—' : len(a) === len(b) ? `⌀${len(a)}` : `⌀${len(a)} → ⌀${len(b)}`);
    const rows = all.slice(0, MOST_ROWS).map(([side, q]) => h('tr', {}, h('td', {}, SIDES[side]), h('td', {}, FORM[q.kind]), cell(`Z${len(q.z[0])} ~ Z${len(q.z[1])}`), cell(pair(q.want)), cell(pair(q.have))));
    const t = grid('도면의 치수와 다시 읽어 잰 치수', [['안팎', false], ['꼴', false], ['자리', true], [`도면의 지름(${u()})`, true], [`잰 지름(${u()})`, true]], rows);
    return h('div', {}, t, h('p', { class: 'ce-note' }, '테이퍼와 원호는 토막의 처음에서 10%와 90%인 자리의 지름입니다.'), ...(all.length > rows.length ? [h('p', { class: 'ce-note' }, `… ${fmtInt(all.length - rows.length)}개 더`)] : []));
  }
  /** 계단마다: 넣은 치수와, 지은 글을 다시 읽어 깎은 단면에서 잰 치수 */
  function sizes(x: Done, facts: TurnFacts2): HTMLElement | null {
    const rows = (['out', 'in'] as const).flatMap((side) => facts[side].map(([dia, z], k) => {
      const s = x.job[side][k]!;
      const show = (q: number): string => (Number.isFinite(q) ? len(q) : '—');
      return h('tr', {}, h('td', {}, stepName(side, k)), cell(`⌀${len(s.dia)}`), cell(Number.isFinite(dia) ? `⌀${show(dia)}` : '—'), cell(`Z${len(s.z)}`), cell(Number.isFinite(z) ? `Z${show(z)}` : '—'));
    }));
    return rows.length ? grid('계단마다 넣은 치수와 다시 읽어 잰 치수', [['계단', false], [`넣은 지름(${u()})`, true], [`잰 지름(${u()})`, true], ['넣은 끝', true], ['잰 끝', true]], rows) : null;
  }
  function table(x: Done, facts: TurnFacts2): HTMLElement {
    return grid('가공마다 층과 깊이', [['번호', true], ['가공', false], ['공구', true], ['횟수 × 깊이', true], ['다시 읽어 잰 가장 깊은 절입', true], ['남는 살(가장 두꺼운 데)', true]], x.cuts!.map((c, i) => {
      const p = x.job.parts[c.part]!;
      const kind = partsFor(x)[c.part]?.kind ?? 'face';
      const cutting = p.kind === 'face' || p.kind === 'rough' || p.kind === 'finish';
      return h('tr', {}, cell(fmtInt(c.part + 1)), h('td', {}, KINDS[kind]), cell(`T${fmtInt(p.tool.call)}`), cell(`${fmtInt(c.passes)} × ${len(c.deep)}`), cell(cutting && facts.deep[i]! > 0 ? len(facts.deep[i]!) : '—'), cell(c.left ? len(c.skin + c.left.reduce((q, o) => Math.max(q, o.t), 0)) : p.kind === 'rough' ? len(c.skin) : '—'));
    }));
  }
  /** 축의 위쪽 반 단면: 소재 · 다 깎은 모양 · 척 · 날 끝의 길 · 가공의 번호 */
  function section(x: Done): HTMLElement {
    const svg = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, q] of Object.entries(at)) el.setAttribute(k, String(q));
      el.append(...c);
      return el;
    };
    const { stock, face, gap } = x.job;
    const R = stock.outer / 2;
    const back = stock.front - stock.length;
    const jaw = back + stock.grip;
    const deep = [...x.job.out, ...x.job.in, ...(['out', 'in'] as const).flatMap((side) => (x.job.form?.[side]?.edges ?? []).map((e) => ({ z: e.bx }))), ...x.job.parts.flatMap((p) => (p.kind === 'rough' || p.kind === 'finish' ? [] : [{ z: p.z - (p.kind === 'part' ? p.tool.width : 0) }]))].reduce((low, s) => Math.min(low, s.z), face);
    const size = stock.front - deep;
    /** 그림의 왼쪽 끝: 깎는 데에서 조금 더 척 쪽까지 */
    const { held } = x;
    const left = held ? back - 0.06 * stock.length : Math.max(back, Math.min(jaw, deep) - 0.15 * size);
    const at = (z: number, r: number): string => `${z.toFixed(4)} ${(-r).toFixed(4)}`;
    const line = (side: TurnSide, drawn = false): string => {
      const own = x.job.form?.[side];
      if (own) {
        const form = drawn ? (own.bare ?? own.edges) : ([...x.cuts!].reverse().find((c) => c.after && x.job.parts[c.part]!.side === side)?.after ?? own.edges);
        const spots = (e: Edge): (readonly [number, number])[] => (e.r ? Array.from({ length: 12 }, (_, i) => pointAt(e, (i + 1) / 12)) : [[e.bx, e.by]]);
        return form.length ? `M${at(form[0]!.ax, Math.abs(form[0]!.ay))}${form.flatMap(spots).map(([z, w]) => `L${at(z, Math.min(R, Math.abs(w)))}`).join('')}` : '';
      }
      const stairs = stairsOf(x.job[side], side);
      if (!stairs.length) return '';
      // 계단마다: 앞쪽 귀와 뒤쪽 귀를 여덟 토막으로
      const pts = stairs.flatMap((q, k) => {
        const z0 = (k ? stairs[k - 1]!.z : face) - 1e-9;
        return [...Array.from({ length: 9 }, (_, i) => z0 - (q.size * i) / 8), ...Array.from({ length: 9 }, (_, i) => q.z + (q.root * (8 - i)) / 8)].map((z): [number, number] => [z, Math.abs(shapeAt(face, stairs, z))]);
      });
      return `M${pts.map(([z, r]) => at(z, r)).join('L')}L${at(stairs[stairs.length - 1]!.z, side === 'out' ? R : stock.inner / 2)}`;
    };
    let road = '';
    const marks: { z: number; r: number; k: number }[] = [];
    for (const c of x.cuts!) {
      const own = c.steps.filter((s) => s.x <= R + 2 * gap);
      let was: { x: number; z: number } | null = null;
      for (const s of c.steps) {
        if (s.how && was) {
          if (s.arc) {
            const [r, a0] = [Math.hypot(was.z - s.arc.cz, was.x - s.arc.cx), Math.atan2(was.x - s.arc.cx, was.z - s.arc.cz)];
            road += `M${at(was.z, was.x)}${Array.from({ length: 8 }, (_, q) => `L${at(s.arc!.cz + r * Math.cos(a0 + (s.arc!.sweep * (q + 1)) / 8), s.arc!.cx + r * Math.sin(a0 + (s.arc!.sweep * (q + 1)) / 8))}`).join('')}`;
          } else road += `M${at(was.z, was.x)}L${at(s.z, s.x)}`;
        }
        was = s;
      }
      const cut = own.filter((s) => s.how);
      const last = cut[Math.floor(cut.length / 2)];
      if (last) marks.push({ z: Math.max(left, Math.min(stock.front, last.z)), r: Math.max(0, last.x), k: c.part + 1 });
    }
    /** 앞 물림이 남긴 모양의 겉과 구멍 */
    const body = (): string => ((l) => [l.out, l.in].map((q) => (q.length ? `M${q.map(([z, r]) => at(z, r)).join('L')}` : '')).join('') + `M${at(stock.front, l.out.at(-1)![1])}L${at(stock.front, l.in.at(-1)![1])}M${at(back, l.out[0]![1])}L${at(back, l.in[0]![1])}`)(outlineOf(stock.left!));
    const right = stock.front + 3 * gap + 0.05 * size;
    /** 조의 바깥 반지름까지 */
    const [wide, high] = [right - left, Math.max(R + 2 * gap, held ? stock.jaw! : 0) + 0.06 * R];
    const text = 0.05 * Math.max(wide, high);
    // 번호가 겹치면 위로 비킨다
    marks.forEach((m, i) => { while (marks.slice(0, i).some((o) => Math.abs(o.z - m.z) < text && Math.abs(o.r - m.r) < text)) m.r += text; });
    const top = marks.reduce((most, m) => Math.max(most, m.r + 1.2 * text), high);
    return h(
      'figure',
      { class: 'rm-plan', 'aria-label': '반쪽 단면과 새 길' },
      svg(
        'svg',
        { viewBox: [left, -top, wide, top + 0.04 * high].map((q) => q.toFixed(3)).join(' '), 'aria-hidden': 'true' },
        svg('path', { d: `M${at(left, 0)}L${at(right, 0)}${held ? body() : `M${at(left, R)}L${at(stock.front, R)}L${at(stock.front, stock.inner / 2)}${stock.inner ? `L${at(left, stock.inner / 2)}` : ''}${jaw > left ? `M${at(jaw, R)}L${at(jaw, top)}M${at(left, R + 0.5 * gap)}L${at(jaw, R + 0.5 * gap)}` : ''}`}`, class: 'rm-wall' }),
        ...(held ? [svg('path', { d: `M${at(jaw, held.dia / 2)}L${at(jaw, stock.jaw!)}L${at(jaw - held.wide, stock.jaw!)}L${at(jaw - held.wide, held.dia / 2)}Z`, class: 'cr-jaw' }), svg('path', { d: `M${at(held.stop, 0)}L${at(held.stop, 0.6 * R)}`, class: 'rm-wall cr-goal' })] : []),
        ...(x.setup ? [svg('path', { d: `M${at(0, 0)}L${at(0, high)}M${at(-0.5 * text, 0)}L${at(0.5 * text, 0)}`, class: 'cr-origin' })] : []),
        svg('path', { d: road, class: 'rm-road' }),
        ...(x.job.form ? [svg('path', { d: `${x.job.form.out ? line('out', true) : ''}${x.job.form.in ? line('in', true) : ''}`, class: 'cr-loose' })] : []),
        svg('path', { d: `${line('out')}${line('in')}`, class: 'rm-wall cr-goal' }),
        svg('g', { translate: 'no' }, ...marks.map((m) => svg('text', { x: m.z, y: -m.r - 0.2 * text, 'font-size': text, 'text-anchor': 'middle', class: 'rm-no' }, fmtInt(m.k)))),
      ) as unknown as HTMLElement,
      h('figcaption', { class: 'ce-note' }, '축을 따라 자른 단면의 반쪽입니다. 가는 선이 소재와 척의 조, 굵은 선이 다 깎은 모양, 나머지가 이송으로 가는 날 끝의 길입니다. 수는 가공의 번호입니다.', ...(x.setup ? [' ', h('span', {}, held ? '칠한 데가 조, 그 안쪽의 굵은 세로선이 멈춤쇠, 점으로 이은 세로선이 원점(Z0)입니다. 가는 선은 첫 글이 깎고 남긴 모양입니다.' : '점으로 이은 세로선이 원점(Z0)입니다.')] : []), ...(x.job.form ? [' ', h('span', {}, '점선은 도면의 겉입니다.')] : [])),
    );
  }

  const leave = (): void => {
    if (seed) return seed.leave();
    live = false;
    card0?.stop();
    job?.abort();
    batch.close();
    jobCard.stop();
    close();
  };
  let close = (): void => {};
  draw();
  if (seed)
    return {
      roots,
      out,
      ready: async () => {
        while (card0?.joining) await new Promise<void>((go) => void waits.push(go));
      },
      go: async (s) => {
        stamp = s;
        await run();
        const got = mades.length ? builtOf(mades) : null;
        for (const x of mades) x.now = x.seen = null;
        return got;
      },
      open: () => openDoc(mades[0]!),
      stop: () => {
        live = false;
        card0?.stop();
        job?.abort();
      },
    };
  /** 660차: 규격마다 견줄 것들. 선반에는 뚫고 내려가는 바닥이 없다 */
  function builtOf(l: readonly Done[]): Built {
    const look = (t: TurnCraftTool): string => [...(t.dia ? [`⌀${len(t.dia)}`] : []), ...(t.angle && t.dia ? [`${len(t.angle)}°`] : []), ...(t.r ? [`R${len(t.r)}`] : []), ...(t.width ? [`W${len(t.width)}`] : []), ...(t.bar ? [`⌀${len(t.bar)}`] : []), ...(t.lean ? [`${len(t.lean.lead)}° ${len(t.lean.trail)}°`] : [])].join(' ');
    return {
      files: [...l.map((x) => ({ name: nameOf(x.head, x.setup), text: x.made!.text })), ...(setting ? [{ name: `craft-${stamp?.name ?? 'setup'}-setup.txt`, text: setting }] : [])],
      time: l.reduce((q, x) => q + x.now!.stats.time - x.now!.stats.toolChangeTime, 0),
      tools: [...new Map(l.flatMap((x) => x.job.parts.map(({ tool: t }) => [`${t.call} ${look(t)}`, { call: `T${t.call}`, look: look(t) }] as const))).values()],
      deep: [],
    };
  }
  for (const x of roots()) x.addEventListener('change', (e) => ((e.target as Element).getAttribute('aria-invalid') === 'true' ? build() : undefined));
  close = openModal({
    parent: document.getElementById('app')!,
    title: CRAFT,
    body: [about, jobCard.el, headLine('소재와 기계'), form, headLine('다 깎은 모양'), way, shapes, headLine('깎을 것'), cards, turned, cards2, told, out, headLine('치수표로 규격마다 짓기'), batch.el],
    buttons: [open, save, no],
    describe: about,
    first: form.querySelector<HTMLElement>('select')!,
    onCancel: () => {
      live = false;
      card0?.stop();
      job?.abort();
      batch.close();
      jobCard.stop();
    },
    ...(spare ? { spare } : {}),
  });
  no.addEventListener('click', leave);
  function openDoc(x: Done): void {
    const opts = optsOf(x);
    leave();
    void host.openBuffer(nameOf(x.head, x.setup), new TextEncoder().encode(x.made!.text).buffer as ArrayBuffer, opts);
  }
  function saveDoc(x: Done): void {
    const name = nameOf(x.head, x.setup);
    withExport('새 파일로 저장', (e) => e.saveText(name, /\.[^.]+$/.exec(name)![0], new TextEncoder().encode(x.made!.text), '지은 프로그램을 새 파일로 저장했습니다.'));
  }
  open.addEventListener('click', () => {
    if (done) openDoc(done);
  });
  save.addEventListener('click', () => {
    if (done) saveDoc(done);
  });
  build();
  return null;
}
const SIDES = { out: '바깥 모양', in: '안 모양' } as const;
const FORM: Record<FormFact['kind'], string> = { flat: '곧은 데', taper: '테이퍼', arc: '원호', left: '도면보다 높게 남긴 데' };
/** 도면의 토막이 많으면 이만큼만 */
const MOST_ROWS = 40;
/** 「바깥 모양 2번째 계단」 */
const stepName = (side: TurnSide, k: number): HTMLElement => h('b', {}, h('span', {}, SIDES[side]), ' ', h('span', {}, `${fmtInt(k + 1)}번째 계단`));
/** 고른 가공 → 셈의 갈래와 쪽 */
const shapeOfKind = (k: Kind): Pick<TurnCraftPart, 'kind' | 'side'> => ({ kind: (k.replace(/-(?:out|in)$/, '')) as TurnCraftPart['kind'], side: inside(k) ? 'in' : 'out' });
