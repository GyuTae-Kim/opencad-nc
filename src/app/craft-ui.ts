/**
 * 646차: 가공 프로그램 짓기 — 시작 화면과 코드 탭의 단추를 누를 때 받는 조각. 길은 src/craft.ts, 글은 src/craft-write.ts, 다시 읽은 것과 견주기는 src/craft-check.ts.
 *
 * - 앱이 짐작하는 값은 없다. 빈 칸이 있으면 짓지 않고 무엇이 비었는지 말한다. 가공을 더하면 바로 앞 가공의 공구 칸만 옮겨 적는다(사용자가 넣은 값이다).
 * - 값을 고칠 때마다 다시 짓고, 지은 글을 다시 읽어 넣은 치수 그대로일 때만 열거나 저장할 수 있다.
 * - 648차: 도면(DXF)을 고르면 그 윤곽의 바깥 둘레와 포켓과 구멍도 짓는다. 도면의 칸은 craft-draw-ui.ts, 길은 src/craft-draw.ts.
 * - 649차: 도면의 닫히지 않은 선을 따라 깎는 것(src/craft-line.ts)과 모서리의 모따기(src/craft-edge.ts). 떨어진 조각에 닿는 차례는 src/craft-loose.ts.
 * - 655차: 나사 밀링(craft-thread-ui.ts · src/craft-thread.ts). 칸 하나가 나사 하나다. 구멍 묶음의 나사를 나사 밀로 내는 것은 그 칸에서 고른다.
 * - 653차: 도면의 구멍을 종류마다 한 묶음으로(craft-holes-ui.ts · src/craft-holes.ts). 칸 하나가 여러 가공으로 펴지므로, 말에 쓰는 번호는 가공의 번호가 아니라 칸의 번호(card)다.
 * - 657차: 글자와 번호 새기기(craft-letter-ui.ts · src/craft-letter.ts). 칸 하나가 글 하나이고, 부품마다 번호를 하나씩 올려 여러 자리에 놓을 수 있다.
 * - 658차: 홈 깎기(craft-slot-ui.ts · src/craft-slot.ts). 칸 하나가 홈 하나이고, T홈이면 목과 머리의 가공 둘로, 도면의 선을 여럿 고르면 선마다 펴진다.
 * - 659차: 고정구와 공구의 자루 · 홀더(craft-hold-ui.ts · src/craft-hold.ts). 다시 읽은 글이 물린 것에 닿으면 내지 않고, 넣지 않은 것은 보지 않았다고 답과 글의 머리에 적는다.
 * - 662차: 3D 모형의 다듬기(craft-scan-ui.ts · src/craft-scan.ts). 앞의 가공들을 먼저 지어 그 길을 워커에 넘기고, 워커가 거기서 남은 소재를 보고 다듬는 길을 셈한다.
 * - 661차: 3D 모형의 황삭(craft-solid-ui.ts · src/craft-solid.ts). 길과 모형에 견주는 일은 워커가 하고, 짓는 차례에 그 둘만 끼운다: 길을 셈해 가공에 담고 → 짓고 다시 읽고 → 읽은 글을 모형과 견준다. 모형을 파먹으면 내지 않는다.
 * - 654차: 뒤집어 두 번 물려(craft-flip-ui.ts · src/craft-flip.ts). 가공의 칸이 두 벌(첫 물림 · 둘째 물림)이고, 두 글을 이어 깎은 것이 넣은 모양과 같을 때만 낸다.
 * - 660차: 일감을 파일로 저장하고 다시 열고(craft-job-ui.ts), 치수표로 규격마다 짓는다(craft-sizes-ui.ts). 치수표는 이 상자를 화면에 내지 않고 하나 더 지어(Ghost) 같은 칸에 값을 적고 같은 길로 짓는다.
 * - 넣은 값은 단위마다 따로 이 브라우저에 기억한다: 단위를 바꾸면 그 단위로 넣었던 값이 나온다. mm로 넣은 수를 인치로 읽는 일이 없다.
 */
import './edit.css';
import { drawn, drills, follows, inside, lowOf, makeCraft, rim, ring, shapeOf, scanAsk, solidAsk, stockShape, threadSpots, type CraftCut, type CraftJob, type CraftKind, type CraftPart, type CraftText as Reason, type CraftTool, type CraftWhy } from '../craft';
import { coneAt } from '../craft-edge';
import { slotRims, slotWidth } from '../craft-slot';
import { planHoles, type HoleJob, type HoleOp } from '../craft-holes';
import { seeHoles, type HoleDoc, type HoleSeen, type HolesSeen } from '../craft-holes-check';
import { flipped, goneOf, leftOver, planFlip, seeFlip, seeHold, turnJob, type FlipFacts, type FlipPlan, type FlipWhy, type HoldFacts } from '../craft-flip';
import { holdHead, seeFixtures, type HoldAsk, type HoldSeen } from '../craft-hold';
import { partedBy, type Parted } from '../craft-loose';
import { restParts, restRims } from '../craft-rest';
import type { SolidSeen } from '../craft-solid-job';
import { checkCraft, type CraftDoc, type CraftFact, type CraftFault, type CraftSeen } from '../craft-check';
import { CRAFT_DIALECTS, writeCraft, type CraftDialect, type CraftHead, type CraftText } from '../craft-write';
import { strangers } from '../craft-job';
import { numbered, tableIn, type SizeTable } from '../craft-sizes';
import { NC_DIALECT_NAMES } from '../model';
import { boxOf } from '../outline';
import { arcEdge, lengthOf, pointAt, type Edge } from '../rest-curve';
import { formatDuration } from '../view/playback';
import { ParseWorkerClient } from './client';
import { BackCard } from './craft-back-ui';
import { SheetPanel, numbersText, sheetIn, type Sheet } from './craft-draw-ui';
import { MILL_FAULT, MILL_REASON, ThreadCard, threadLacks, threadNotes, threadPart, threadPickIn, type ThreadHost, type ThreadPick } from './craft-thread-ui';
import { HOLE_FAULT, HolesCard, TAP_FAULT, holeJob, holeLacks, holeNotes, holeTable, holeWhyRows, holesIn, picksOf, ROLE, tapWhy, type HoleSide, type HolesHost, type HolesPick } from './craft-holes-ui';
import { FlipCard, flipAlarms, flipFigure, flipHead, flipIn, flipLines, flipNotes, flipText, flipWhyRows, type FlipPick } from './craft-flip-ui';
import { HoldCard, holdAlarms, holdFrames, holdIn, holdNotes, holdWhyRows, type HoldPick } from './craft-hold-ui';
import { LETTER_FAULT, LETTER_REASON, LetterCard, letterLacks, letterNotes, letterPart, letterPickIn, letterSaid, letterShown, type LetterHost, type LetterPick } from './craft-letter-ui';
import { SLOT_FAULT, SLOT_REASON, SlotCard, slotGaps, slotLacks, slotNotes, slotParts, slotPickIn, type SlotHost, type SlotPick } from './craft-slot-ui';
import { SCAN_REASON, ScanCard, scanAnswer, scanLacks, scanNotes, scanPart, scanPickIn, type ScanHost, type ScanPick } from './craft-scan-ui';
import { ModelPanel, SOLID_REASON, SolidCard, modelIn, modelNotes, solidAnswer, solidFault, solidLacks, solidNotes, solidPart, solidPickIn, type ModelPick, type SolidHost, type SolidPick } from './craft-solid-ui';
import { JobCard, type Opened, type TakeJob } from './craft-job-ui';
import { SizesCard, marked, type Built, type Ghost } from './craft-sizes-ui';
import { startTurnCraft, takeTurn } from './craft-turn-ui';
import { SETUP } from './craft-two-ui';
import type { NcDoc } from './doc';
import type { PanelHost } from './panel';
import { sliced } from './compare-ui';
import { withExport } from './doc-late';
import { CRAFT, h, mixSpan } from './dom';
import { readJson } from './faces';
import { mix, type Mixed } from './filetext';
import { ANY, COUNT, MONEY, SIZE, finiteIn, formOf, oneOf, wrongIn } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { errorParts, type NcOpenOptions, type NcPayload } from './protocol';
import { plain, saveValue } from './settings';
import { openModal } from './url-dialog';

const KEY = 'opencad-nc.craft';
const MOST = 200;
type Num = number | null;
/** 가공 하나의 칸들. 수는 비어 있을 수 있다 */
const TOOL_KEYS = ['h', 'dia', 'spin', 'feed', 'plunge'] as const;
const PART_KEYS = ['top', 'floor', 'down', 'side', 'leave', 'under', 'angle', 'x', 'y', 'w', 'l', 'r', 'turn', 'n', 'start', 'nx', 'ny', 'px', 'py', 'q', 'tabW', 'tabH', 'more', 'point', 'tip', 'lift', 'last', 'bed', 'prior'] as const;
type ToolKey = (typeof TOOL_KEYS)[number];
type PartKey = (typeof PART_KEYS)[number];
/** 653차: holes = 도면의 구멍 묶음. 칸 하나가 여러 가공으로 펴진다 */
type Kind = Exclude<CraftKind, 'tee'> | 'holes';
type Part = Record<ToolKey | PartKey, Num> & { /** 660차: 옮겨도 바뀌지 않는 번호 */ id: number; kind: Kind; call: string; way: CraftPart['way']; enter: CraftPart['enter']; cycle: CraftPart['cycle'] } & {
  /** 648차: 고른 윤곽과 섬의 이름, 모두 걷어 내는가, 붙임살의 자리(둘레의 %), 공구가 들어가지 못하면 멈추는가 */
  loops: string[];
  islands: string[];
  whole: boolean;
  tabs: string;
  stop: boolean;
  /** 649차: 닿으면 안 되는 윤곽, 선의 어느 쪽으로 가는가, 모따기할 벽을 앞의 가공이 깎는가 이미 깎여 있는가 */
  avoid: string[];
  follow: 'mid' | 'left' | 'right';
  wall: 'cuts' | 'done';
  holes: HolesPick | null;
  /** 655차: 나사 하나 */
  thread: ThreadPick | null;
  /** 657차: 새길 글 하나 */
  letter: LetterPick | null;
  /** 658차: 홈 하나 */
  slot: SlotPick | null;
  /** 661차: 3D 모형의 황삭 */
  solid: SolidPick | null;
  /** 662차: 3D 모형의 다듬기 */
  scan: ScanPick | null;
};
const JOB_KEYS = ['x', 'y', 'top', 'bottom', 'safe', 'gap', 'clear'] as const;
type JobKey = (typeof JOB_KEYS)[number];
type Values = Record<JobKey, Num> & { origin: CraftJob['origin']; parts: Part[]; sheet: Sheet; /** 661차: 3D 모형의 단위와 놓은 자리 */ model: ModelPick; /** 654차: 두 번 물려 깎는가, 그 값들과 둘째 물림의 가공 */ twice: boolean; flip: FlipPick; next: Part[]; /** 659차: 바이스의 조의 크기 · 클램프 · 공구의 자루와 홀더 */ hold: HoldPick; /** 660차: 일감의 이름, 가공에 단 마지막 번호, 치수표 */ name: string; seq: number; table: SizeTable };
/** 가공의 칸 두 벌: 첫 물림과 둘째 물림 */
type Deck = 'parts' | 'next';
interface Store {
  /** 647차: 상자가 마지막에 짓던 기계(선반이면 craft-turn-ui.ts) */
  lathe: boolean;
  dialect: CraftDialect | '';
  inch: boolean;
  wcs: string;
  cool: boolean;
  /** 653차: Fanuc의 강성 탭을 켜는 법 */
  rigid: '' | 'm29' | 'set';
  mm: Values;
  in: Values;
}
const KINDS: Record<Kind, string> = { face: '윗면 깎기', pocket: '네모 포켓', round: '둥근 포켓', boss: '네모 바깥 둘레', disc: '둥근 바깥 둘레', bolt: '볼트 원의 구멍', grid: '격자의 구멍', outline: '도면의 바깥 둘레', cavity: '도면의 포켓', marks: '도면의 구멍', holes: '도면의 구멍 묶음', line: '도면의 선', edge: '도면의 모따기', thread: '나사 밀링', letter: '글자와 번호 새기기', slot: '홈 깎기', solid: '3D 모형의 황삭', scan: '3D 모형의 다듬기' };
/** 가공의 이름. T홈과 더브테일의 칸 하나는 먼저 파는 홈과 머리(옆면)로 펴진다 */
const kindName = ({ kind: k, tool }: CraftPart): string => (k === 'tee' ? (tool.dove ? '더브테일의 옆면' : 'T홈의 머리') : KINDS[k]);
const WCS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'];
/** 도면에서 고르는 가공인가 */
const sheets = (k: Kind): k is 'outline' | 'cavity' | 'marks' | 'line' | 'edge' => k !== 'holes' && (drawn(k) || k === 'marks' || follows(k));
/** 공구를 함께 쓰는 갈래: 깎기 · 구멍 · 모따기 */
const family = (k: Kind): number => (k === 'scan' ? 8 : k === 'solid' ? 7 : k === 'slot' ? 6 : k === 'letter' ? 5 : k === 'thread' ? 4 : k === 'holes' ? 3 : k === 'edge' ? 2 : drills(k) ? 1 : 0);
const opens = (k: Kind | CraftKind): boolean => k === 'pocket' || k === 'round';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 1e5) : []);
const partIn = (v: Record<string, unknown>): Part => {
  const kind = oneOf(v.kind, Object.keys(KINDS) as Kind[], 'face');
  return {
    ...(Object.fromEntries([...TOOL_KEYS, ...PART_KEYS].map((k) => [k, finiteIn(v[k])])) as Record<ToolKey | PartKey, Num>),
    id: finiteIn(v.id) ?? 0,
    kind,
    call: typeof v.call === 'string' ? v.call.slice(0, 32) : '',
    way: oneOf(v.way, kind === 'face' || kind === 'line' ? ['climb', 'up', 'zig'] : ['climb', 'up'], 'climb'),
    enter: oneOf(v.enter, ['ramp', 'helix', 'plunge'], 'ramp'),
    cycle: oneOf(v.cycle, ['spot', 'drill', 'peck'], 'drill'),
    loops: strings(v.loops),
    islands: strings(v.islands),
    whole: v.whole === undefined ? kind !== 'outline' : v.whole === true,
    tabs: typeof v.tabs === 'string' ? v.tabs.slice(0, 200) : '',
    stop: v.stop !== false,
    avoid: strings(v.avoid),
    follow: oneOf(v.follow, ['mid', 'left', 'right'], 'mid'),
    wall: oneOf(v.wall, ['cuts', 'done'], 'cuts'),
    holes: kind === 'holes' ? holesIn(v.holes) : null,
    thread: kind === 'thread' ? threadPickIn(v.thread) : null,
    letter: kind === 'letter' ? letterPickIn(v.letter) : null,
    slot: kind === 'slot' ? slotPickIn(v.slot) : null,
    solid: kind === 'solid' ? solidPickIn(v.solid) : null,
    scan: kind === 'scan' ? scanPickIn(v.scan) : null,
  };
};
const valuesIn = (v: unknown, inch: boolean): Values => {
  const o = plain(v) ? v : {};
  const list = (l: unknown): Part[] => (Array.isArray(l) ? l.slice(0, MOST).flatMap((x) => (plain(x) ? [partIn(x)] : [])) : []);
  const [parts, next] = [list(o.parts), list(o.next)];
  const seq = numbered([parts, next], o.seq);
  return { ...(Object.fromEntries(JOB_KEYS.map((k) => [k, finiteIn(o[k])])) as Record<JobKey, Num>), origin: oneOf(o.origin, ['corner', 'center'], 'corner'), parts, sheet: sheetIn(o.sheet, inch), model: modelIn(o.model), twice: o.twice === true, flip: flipIn(o.flip), next, hold: holdIn(o.hold), name: typeof o.name === 'string' ? o.name : '', seq, table: tableIn(o.table) };
};
const headIn = (o: Record<string, unknown>): Pick<Store, 'dialect' | 'wcs' | 'cool' | 'rigid'> => ({ dialect: oneOf(o.dialect, ['', ...CRAFT_DIALECTS], ''), wcs: oneOf(o.wcs, ['', ...WCS], 'G54'), cool: o.cool === true, rigid: oneOf(o.rigid, ['', 'm29', 'set'], '') });
const read = (): Store => {
  const v = readJson<unknown>(KEY, {});
  const o = plain(v) ? v : {};
  return { lathe: o.lathe === true, ...headIn(o), inch: o.inch === true, mm: valuesIn(o.mm, false), in: valuesIn(o.in, true) };
};
/** 660차: 일감의 값을 이 앱의 것으로 읽는다. 간직하면 그 단위의 값이 통째로 바뀐다 */
const takeJob: TakeJob = (j) => {
  const turn = j.lathe ? takeTurn(j) : null;
  const [head, values] = [headIn(j.head), valuesIn(j.values, j.inch)];
  return {
    odd: turn ? turn.odd : [...strangers(j.head, head), ...strangers(j.values, values)],
    keep: () => {
      const was = read();
      const back = turn?.keep();
      const now: Store = turn ? { ...was, lathe: true } : { ...was, lathe: false, ...head, inch: j.inch, [j.inch ? 'in' : 'mm']: values };
      saveValue(KEY, now, was, read);
      return () => {
        back?.();
        saveValue(KEY, was, now, read);
      };
    },
  };
};

/** 가공마다 꼭 넣는 칸의 이름(윗면 Z와 H는 비워도 된다) */
const NAMES: Partial<Record<ToolKey | PartKey, string>> = { h: '길이 보정 번호(H)', top: '깎기 시작하는 윗면 Z', dia: '지름', spin: '회전수', feed: '깎는 이송', plunge: '내려가는 이송', floor: '바닥', down: '한 번에 내려가는 깊이', side: '옆으로 먹는 폭', leave: '옆에 남길 살', under: '바닥에 남길 살', angle: '내려가는 각', x: '가운데 X', y: '가운데 Y', w: '가로', l: '세로', r: '귀의 반지름', turn: '돌린 각', n: '구멍 수', start: '첫 구멍의 각', nx: 'X 쪽 구멍 수', ny: 'Y 쪽 구멍 수', px: 'X 쪽 사이', py: 'Y 쪽 사이', q: '한 번에 들어가는 깊이', tabW: '붙임살의 폭', tabH: '붙임살의 두께', more: '끝에서 더 나갈 거리', point: '날의 각', tip: '끝 지름', lift: '모따기 아래로 공구 끝을 더 내릴 깊이', last: '마지막 층의 깊이', bed: '벽의 바닥', prior: '벽을 깎은 공구의 지름' };
const own = (kind: Kind, key: ToolKey | PartKey): string => (key === 'floor' ? (kind === 'face' ? '남길 높이' : kind !== 'holes' && drills(kind) ? '구멍의 깊이(공구 끝)' : '바닥') : key === 'w' && (kind === 'round' || kind === 'disc') ? '지름(둥근 모양)' : key === 'w' && kind === 'bolt' ? '볼트 원의 지름' : key === 'w' && kind === 'edge' ? '모따기의 폭' : key === 'dia' && kind === 'edge' ? '가장 굵은 데의 지름' : key === 'x' && kind === 'grid' ? '첫 구멍 X' : key === 'y' && kind === 'grid' ? '첫 구멍 Y' : NAMES[key]!);
/** 붙임살의 자리(둘레의 몫). 0 ~ 100 밖의 수는 버린다 */
const tabsIn = (t: string): number[] => t.split(/[\s,;]+/).flatMap((w) => (/^\d+(?:\.\d+)?$/.test(w) && Number(w) <= 100 ? [Number(w) / 100] : []));
/** 제 칸을 따로 그리는 가공인가 */
const own3 = (k: Kind): k is 'holes' | 'thread' | 'letter' | 'slot' | 'solid' | 'scan' => k === 'holes' || k === 'thread' || k === 'letter' || k === 'slot' || k === 'solid' || k === 'scan';
/** 그 가공이 쓰는 칸들(차례대로) */
function needs(p: Part): (ToolKey | PartKey)[] {
  if (own3(p.kind)) return [];
  const at: PartKey[] = { face: [], pocket: ['x', 'y', 'w', 'l', 'r', 'turn'], round: ['x', 'y', 'w'], boss: ['x', 'y', 'w', 'l', 'r', 'turn'], disc: ['x', 'y', 'w'], bolt: ['x', 'y', 'w', 'n', 'start'], grid: ['x', 'y', 'nx', 'ny', ...(p.nx === 1 ? [] : ['px']), ...(p.ny === 1 ? [] : ['py']), 'turn'], outline: [], cavity: [], marks: [], line: [], edge: [] }[p.kind] as PartKey[];
  if (p.kind === 'line') return ['dia', 'spin', 'feed', 'plunge', 'more', 'floor', 'down', ...(p.follow === 'mid' ? [] : (['leave'] as const)), ...(p.enter === 'plunge' ? [] : (['angle'] as const))];
  if (p.kind === 'edge') return ['dia', 'point', 'tip', 'spin', 'feed', 'plunge', 'w', 'lift', ...(p.wall === 'done' ? (['bed', 'prior'] as const) : [])];
  if (drawn(p.kind)) return ['dia', 'spin', 'feed', 'plunge', 'floor', 'down', ...(p.whole ? (['side'] as const) : []), 'leave', 'under', ...(p.enter === 'plunge' ? [] : (['angle'] as const)), ...(!p.whole && tabsIn(p.tabs).length ? (['tabW', 'tabH'] as const) : [])];
  if (drills(p.kind)) return ['dia', 'spin', 'plunge', ...at, 'floor', ...(p.cycle === 'peck' ? (['q'] as const) : [])];
  return ['dia', 'spin', 'feed', 'plunge', ...at, 'floor', 'down', 'side', ...(p.kind === 'face' ? [] : (['leave'] as const)), 'under', ...(opens(p.kind) && p.enter !== 'plunge' ? (['angle'] as const) : [])];
}

const ONE = 'GRBL은 공구를 부르지 않습니다. 공구 하나로 깎는 가공만 한 파일에 넣으십시오.';
const REASON: Record<Reason, (v: readonly string[], grbl: boolean) => string> = {
  stock: () => '소재의 윗면이 바닥보다 높지 않습니다.',
  safe: ([a, b]) => `안전 높이(Z${a})가 소재의 윗면(Z${b})보다 높지 않습니다.`,
  near: ([a, b]) => `이송으로 내려가기 시작하는 높이(Z${a})가 안전 높이(Z${b})보다 높습니다.`,
  nothing: ([a, b]) => `깎을 것이 없습니다: 바닥(Z${a})이 그 자리의 윗면(Z${b})보다 낮지 않습니다.`,
  buried: ([a, b]) => `그 자리에는 아직 Z${b}까지 소재가 있습니다. 윗면(Z${a})을 비우거나 먼저 윗면을 깎으십시오.`,
  thick: ([a, b]) => `포켓의 폭(${a})이 공구의 지름(${b})보다 좁습니다. 더 가는 공구를 쓰십시오.`,
  corner: ([a, b, c]) => `공구의 반지름(${b})이 귀의 반지름(${a})보다 커서 귀에 살이 ${c} 남습니다. 더 가는 공구를 쓰거나 귀의 반지름을 고치십시오.`,
  helix: ([a, b]) => `나선으로 내려갈 자리가 없습니다: 폭이 ${b} 이상이어야 하는데 ${a}입니다.`,
  ramp: ([a, b]) => `비스듬히 내려갈 자리가 없습니다: 길이가 ${b} 이상이어야 하는데 ${a}입니다.`,
  out: () => '바깥 둘레의 모양이 소재 밖으로 나갑니다.',
  'hole-out': ([a, b, c]) => `${a}번째 구멍(X${b} Y${c})이 소재 밖으로 나갑니다.`,
  'hole-lap': ([a, b]) => `구멍끼리 겹칩니다: 가운데 사이(${a})가 지름(${b})보다 좁습니다.`,
  side: ([a, b]) => `옆으로 먹는 폭(${a})이 공구의 지름(${b})보다 넓습니다.`,
  radius: ([a, b]) => `귀의 반지름(${a})이 짧은 변의 반(${b})보다 큽니다.`,
  many: () => '이동이 너무 많아집니다. 한 번에 내려가는 깊이와 옆으로 먹는 폭을 확인하십시오.',
  tool: ([a, b], grbl) => (grbl ? ONE : `같은 번호의 공구인데 지름이 다릅니다: ${a}, ${b}`),
  length: ([a]) => `길이 보정 번호 H${a}을(를) 다른 공구도 씁니다.`,
  none: () => '고른 윤곽이 없습니다.',
  tight: ([a, b, c]) => `지름 ${c}의 공구가 들어갈 데가 없는 윤곽이 있습니다(X${a} Y${b}의 것).`,
  left: ([a, b, c, d]) => `공구가 들어가지 못해 살이 남는 데가 ${a}곳 있습니다. 가장 두꺼운 데는 X${c} Y${d}의 ${b}입니다. 더 가는 공구를 쓰거나, 남는 것을 알고 그대로 지으려면 「그대로 짓기」를 고르십시오.`,
  nest: ([a, b]) => `고른 윤곽 가운데 하나가 다른 것 안에 들었습니다(X${a} Y${b}의 것). 바깥 둘레에는 안의 구멍을, 포켓에는 섬을 함께 고르지 마십시오.`,
  'cross-loops': ([a, b]) => `고른 윤곽 둘이 X${a} Y${b}에서 서로 가로지릅니다.`,
  stray: ([a, b]) => `남길 섬이 고른 포켓 안에 있지 않습니다(X${a} Y${b}의 것).`,
  shape: () => '이 모양에서는 길을 잇지 못했습니다. 옆에 남길 살이나 공구를 조금 바꿔 보십시오.',
  'deep-helix': ([a, b, c, d]) => `X${a} Y${b}에 나선으로 내려갈 자리가 없습니다: 폭이 ${d} 이상이어야 하는데 ${c}입니다.`,
  'deep-ramp': ([a, b, c, d]) => `X${a} Y${b}에 비스듬히 내려갈 자리가 없습니다: 길이가 ${d} 이상이어야 하는데 ${c}입니다.`,
  'tab-high': ([a, b]) => `붙임살의 두께(${a})가 그 자리에서 깎는 살의 두께(${b})보다 얇지 않습니다.`,
  'shape-tool': (_, grbl) => (grbl ? ONE : '같은 번호의 공구인데 날의 꼴(평 · 볼 · 원뿔)이나 날의 각, 끝 지름이 다릅니다.'),
  'line-short': ([a, b, c, d]) => `X${a} Y${b}에서 시작하는 선은 짧습니다: 길이 ${c}에서 두 끝을 모두 ${d} 줄이면 남는 길이 없습니다.`,
  'line-closed': ([a, b]) => `X${a} Y${b}의 선은 닫혀 있어 어느 쪽으로 갈지 고를 수 없습니다. 가운데로 깎거나 「도면의 포켓」이나 「도면의 바깥 둘레」를 쓰십시오.`,
  'line-more': ([a, b]) => `X${a} Y${b}까지 더 나가면 고른 선을 넘어 깎습니다. 더 나갈 거리를 줄이십시오.`,
  'edge-cone': ([a, b, c]) => `모따기 공구의 날의 각(${a}도)은 0과 180 사이여야 하고, 끝 지름(${b})은 가장 굵은 데의 지름(${c})보다 작아야 합니다.`,
  'edge-point': () => '끝이 뾰족한 공구는 그 끝으로 깎지 못합니다. 모따기 아래로 공구 끝을 더 내릴 깊이를 0보다 크게 넣으십시오.',
  'edge-dia': ([a, b]) => `날이 모자랍니다: 이 폭과 더 내릴 깊이에는 가장 굵은 데의 지름이 ${a} 이상이어야 하는데 ${b}입니다.`,
  'edge-floor': ([a, b]) => `공구의 끝(Z${a})이 벽의 바닥(Z${b})에 닿습니다. 폭이나 더 내릴 깊이를 줄이십시오.`,
  'edge-tight': ([a, b, c]) => `모따기 공구가 들어갈 데가 없는 윤곽이 있습니다(X${a} Y${b}의 것): 폭이 ${c}보다 넓어야 합니다. 끝 지름이 작은 공구를 쓰거나 더 내릴 깊이를 줄이십시오.`,
  'edge-left': ([a, b, c, d]) => `모따기가 넣은 폭보다 좁아지거나 끊기는 안쪽 귀나 좁은 목이 ${a}곳 있습니다. 가장 많이 모자라는 데는 X${c} Y${d}의 ${b}입니다. 끝 지름이 작은 공구를 쓰거나, 그대로 지으려면 「그대로 짓기」를 고르십시오.`,
  'edge-hit': ([a, b]) => `X${a} Y${b}에서 공구의 옆이 닿으면 안 되는 윤곽에 닿습니다. 폭이나 더 내릴 깊이를 줄이십시오.`,
  'edge-solid': ([a, b]) => `X${a} Y${b}에 앞의 가공이 깎지 않은 살이 있어 공구가 박힙니다. 벽을 깎는 가공을 이 가공보다 앞에 두고 옆에 살을 남기지 마십시오. 이미 깎아 둔 부품이면 「모따기할 벽」에서 그렇게 고르십시오.`,
  'edge-last': ([a, b]) => `마지막 층의 깊이(${a})가 한 번에 내려가는 깊이(${b})보다 깊습니다.`,
  'edge-gone': ([a, b, c, d]) => `X${a} Y${b}의 모서리는 앞의 가공이 Z${c}까지 깎았는데, 이 가공은 Z${d}의 윗면에서 잽니다. 윗면의 높이가 다른 모서리는 가공을 나누십시오.`,
  ...MILL_REASON,
  ...LETTER_REASON,
  ...SLOT_REASON,
  ...SOLID_REASON,
  ...SCAN_REASON,
  'tab-fit': ([a, b]) => `X${a} Y${b}에는 붙임살을 남길 자리가 없습니다. 자리를 옮기거나 폭을 줄이십시오.`,
};
const FAULT: Record<CraftFault, string> = {
  read: '지은 글을 읽지 못했습니다.',
  path: '지은 글을 다시 읽으니 적으려던 길과 다릅니다.',
  state: '지은 글을 다시 읽으니 공구 · 원점 · 회전수 · 이송이 정한 것과 다릅니다.',
  warn: '지은 글을 읽으니 경고가 나옵니다.',
  over: '넣은 테두리를 넘어 깎습니다.',
  left: '테두리에 살이 남습니다.',
  island: '안에 깎이지 않은 데가 남습니다.',
  deep: '바닥의 높이가 넣은 값과 다릅니다.',
  step: '한 번에 넣은 깊이보다 깊이 내려갑니다.',
  hole: '구멍의 자리나 깊이가 넣은 값과 다릅니다.',
  rapid: '급속이 소재를 지납니다.',
  press: '날이 없는 가운데로 살을 누르며 곧게 내려갑니다.',
  tab: '붙임살의 자리나 두께가 넣은 값과 다릅니다.',
  line: '고른 선을 벗어나 깎습니다.',
  edge: '모따기의 폭이나 깊이가 넣은 값과 다릅니다.',
  ...MILL_FAULT,
  ...LETTER_FAULT,
  ...SLOT_FAULT,
};

/** 660차: 포켓이 소재의 옆으로 얼마나 나가나(다른 가공은 0. 구멍과 바깥 둘레는 나가면 짓지 않는다) */
function overhang(job: CraftJob, p: CraftPart): number {
  const s = stockShape(job);
  const l = opens(p.kind) ? [...rim(shapeOf(p), 1e9)] : p.kind === 'cavity' ? p.draw!.loops.map(boxOf).flatMap((b): [number, number][] => [[b[0], b[1]], [b[2], b[3]]]) : [];
  return l.reduce((q, [x, y]) => Math.max(q, -inside(s, x, y)), 0);
}

/** 붙임살 넷을 고르게 둘 자리(%): 넷으로 나눈 자리마다 가까운 곧은 변의 가운데로. need보다 짧은 변에는 두지 않는다 */
function evenTabs(l: readonly Edge[], need: number): string {
  const all = l.reduce((q, e) => q + lengthOf(e), 0);
  let at = 0;
  const mids = l.flatMap((e) => {
    const len = lengthOf(e);
    at += len;
    return e.r || len <= need ? [] : [[at - len, at] as const];
  });
  return [0.125, 0.375, 0.625, 0.875]
    .map((s) => {
      const want = s * all;
      let best = want;
      let far = all / 8;
      for (const [a, b] of mids) {
        const x = Math.min(b - need / 2, Math.max(a + need / 2, want));
        if (Math.abs(x - want) < far) [best, far] = [x, Math.abs(x - want)];
      }
      return Number(((best / all) * 100).toFixed(2));
    })
    .join(' ');
}

export interface CraftHost {
  readonly doc?: NcDoc | null;
  /** 지은 글을 새 문서로 연다(앱의 것) */
  openBuffer(name: string, data: ArrayBuffer, opts: NcOpenOptions): unknown;
}
interface Done {
  job: CraftJob;
  head: CraftHead;
  cuts: CraftCut[] | null;
  whys: CraftWhy[];
  made: CraftText | null;
  now: NcPayload | null;
  seen: CraftSeen | null;
  parted: Parted[];
  /** 653차: 구멍 묶음의 칸마다: 셈한 것과 그 가공들, 다시 읽어 잰 것 */
  holes: Holes[];
  /** 654차: 두 번 물리면 몇째 물림인가 */
  setup?: 1 | 2;
  /** 659차: 물린 것에 닿는지 본 것과, 무엇을 넣고 봤는지 */
  hold: { ask: HoldAsk; seen: HoldSeen } | null;
  /** 661차: 3D 모형의 황삭이 있으면 그 가공의 번호와, 다시 읽은 글을 모형과 견준 것 */
  solid: { part: number; seen: SolidSeen | null } | null;
}
/** 660차: 화면에 내지 않는 상자의 처음 값: 지금 상자의 것과, 선을 이은 도면, 지금 상자를 닫는 일 */
interface Seed {
  store: Store;
  like: SheetPanel;
  model: ModelPanel;
  /** 자루와 홀더의 칸을 낼 공구들(지은 뒤에야 안다) */
  tools: HoldCard['tools'];
  leave(): void;
}
interface Holes {
  card: number;
  job: HoleJob;
  /** 셈의 몇째 묶음이 화면의 몇째 묶음인가 */
  no: number[];
  ops: HoleOp[];
  seen: HoleSeen[];
  fault: Extract<HolesSeen, { ok: false }> | null;
}

/** spare = 상자를 연 단추가 사라졌을 때 돌아갈 데, opened = 방금 연 일감 */
export function startCraft(host: CraftHost, spare?: () => (HTMLElement | null)[], opened?: Opened): void {
  craftBox(host, spare, opened, null);
}
function craftBox(host: CraftHost, spare: (() => (HTMLElement | null)[]) | undefined, opened: Opened | undefined, seed: Seed | null): Ghost | null {
  /** 상자 맨 위의 칸: 다른 기계를 고르면 이 상자를 닫고 그 기계의 상자를 연다 */
  const machine = (lathe: boolean) => (leave: () => void): HTMLElement =>
    formOf(() => {}).pick('기계', lathe ? 'lathe' : 'mill', [['mill', '밀링'], ['lathe', '선반']], (m) => {
      const was = read();
      saveValue(KEY, { ...was, lathe: m === 'lathe' }, was, read);
      leave();
      startCraft(host, spare);
    });
  const jobs = { take: takeJob, again: (x: Opened | undefined): void => startCraft(host, spare, x) };
  if (!seed && read().lathe) {
    startTurnCraft(host, machine(true), jobs, spare, opened);
    return null;
  }
  let store = seed ? structuredClone(seed.store) : read();
  let job: AbortController | null = null;
  let done: Done | null = null;
  let live = true;
  /** 상자를 다 지었나(도면의 칸은 지어지며 바로 셈을 시작한다) */
  let begun = false;
  const v = (): Values => (store.inch ? store.in : store.mm);
  const put = (patch: Partial<Store>): void => {
    const was = store;
    store = { ...store, ...patch };
    if (!seed) saveValue(KEY, store, was, read);
  };
  const set = (patch: Partial<Values>): void => put(store.inch ? { in: { ...store.in, ...patch } } : { mm: { ...store.mm, ...patch } });
  const setPart = (of: Deck, k: number, patch: Partial<Part>): void => set({ [of]: v()[of].map((p, i) => (i === k ? { ...p, ...patch } : p)) });
  const twice = (): boolean => v().twice;
  const sideOf = (of: Deck): HoleSide => (of === 'next' ? 'rear' : twice() ? 'front' : 'one');
  /** 그 글의 가공 칸들 */
  const deckOf = (x: Done): Part[] => v()[x.setup === 2 ? 'next' : 'parts'];
  const u = (): string => (store.inch ? 'inch' : 'mm');
  const digits = (): number => (store.inch ? 4 : 3);
  const len = (x: number): string => fmtNum(x, digits());

  // ── 상자 ──
  const about = h('p', {}, '윗면, 포켓, 바깥 둘레, 구멍, 홈, 모따기의 치수나 3D 모형을 넣으면 공구의 반지름만큼 옮긴 길로 새 프로그램을 짓습니다. 회전수와 이송, 깊이는 앱이 정하지 않습니다. 지은 글은 바로 다시 읽어 넣은 치수대로 깎이는지 확인합니다.');
  const form = h('div', { class: 'pl-form cr-form' });
  const cards = h('div', { class: 'cr-cards' });
  /** 654차: 뒤집는 칸과 둘째 물림의 가공 */
  const turned = h('div', { class: 'cr-cards' });
  const rear = h('div', { class: 'cr-cards' });
  /** 656차: 도면의 숨은선에서 둘째 물림의 포켓을 고르는 칸 */
  const lined = h('div', { class: 'cr-cards' });
  const boxes: Record<Deck, HTMLElement> = { parts: cards, next: rear };
  let flip: FlipCard | null = null;
  /** 659차: 고정구와 공구의 자루 · 홀더 */
  const held = h('div', { class: 'cr-cards' });
  let back: BackCard | null = null;
  const told = h('p', { class: 'hint', role: 'status' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const button = (label: string, look: string, off = false): HTMLButtonElement => h('button', { class: look, type: 'button', disabled: off }, label);
  const open = button('새 문서로 열기', 'tbtn primary', true);
  const save = button('새 파일로 저장', 'tbtn outline', true);
  const no = button('닫기', 'tbtn outline');
  const headLine = (t: string): HTMLElement => h('h3', { class: 'ce-head' }, t);
  const frontHead = headLine('깎을 것');
  const rearHead = headLine('둘째 물림에서 깎을 것');
  /** 660차: 지금 지어 둔 글들(두 번 물리면 둘), 함께 저장할 세팅 글, 규격의 이름과 머리에 적을 줄 */
  let mades: Done[] = [];
  let setting = '';
  let stamp: { name: string; lines: string[] } | null = null;
  /** 도면의 선을 다 잇기를 기다리는 것들 */
  const waits: (() => void)[] = [];
  /** 값을 고친 뒤마다 다시 짓는다(앞의 것은 그만둔다). 화면에 내지 않는 상자는 시킬 때만 짓는다 */
  const build = (): void => {
    if (seed) return;
    void run();
    sizes.stale();
  };
  const f = formOf(build);
  const panel = new SheetPanel({
    inch: () => store.inch,
    sheet: () => v().sheet,
    put: (patch) => set({ sheet: { ...v().sheet, ...patch } }),
    stock: () => ({ x: v().x, y: v().y, origin: v().origin }),
    changed: () => {
      if (!begun) return;
      draw();
      build();
      for (const go of waits.splice(0)) go();
    },
    like: seed?.like ?? null,
  });

  const hold = new HoldCard({ inch: () => store.inch, twice, pick: () => v().hold, put: (patch) => set({ hold: { ...v().hold, ...patch } }), flip: () => v().flip, putFlip: (patch) => set({ flip: { ...v().flip, ...patch } }), changed: build });
  held.append(hold.el);

  /** 661차: 3D 모형 */
  const model = new ModelPanel({
    inch: () => store.inch,
    pick: () => v().model,
    put: (patch) => set({ model: { ...v().model, ...patch } }),
    stock: () => ({ x: v().x, y: v().y, top: v().top, origin: v().origin }),
    changed: () => {
      if (!begun) return;
      build();
      for (const go of waits.splice(0)) go();
    },
    like: seed?.model ?? null,
  });
  const roughs = (): boolean => v().parts.some((p) => p.kind === 'solid' || p.kind === 'scan');
  const roots = (): HTMLElement[] => [form, cards, turned, rear, held, panel.el, model.el];
  /** 660차: 잘못 적은 칸. 그 칸의 값은 앞의 것 그대로이므로, 그것으로 지은 글을 내지 않는다 */
  const wrong = (): HTMLInputElement[] => wrongIn(roots());
  marked(form, 'job', '소재와 기계');
  marked(panel.el, 'sheet', '도면');
  marked(model.el, 'model', '3D 모형');
  marked(held, 'hold', '고정구와 홀더');
  marked(turned, 'flip', '뒤집기와 둘째 물림');
  const sizes = new SizesCard({ inch: () => store.inch, table: () => v().table, put: (table) => set({ table }), roots, ghost: () => craftBox(host, undefined, undefined, { store, like: panel, model, tools: hold.tools, leave })!, job: () => v().name });
  const jobCard = new JobCard({ ...jobs, again: (x) => {
    leave();
    jobs.again(x);
  }, name: () => v().name, rename: (name) => set({ name }), file: () => ({ lathe: false, inch: store.inch, head: { dialect: store.dialect, wcs: store.wcs, cool: store.cool, rigid: store.rigid }, values: { ...v() } }), drawn: () => [...v().parts, ...v().next].some((p) => sheets(p.kind) || p.kind === 'holes' || p.slot?.by === 'line'), solid: roughs, wrong: () => wrong().length > 0 }, opened);
  const field = (label: string, shown: string, value: Num, range: Parameters<typeof f.num>[3], put: (x: Num) => void, holder = '', key = ''): HTMLElement => f.num(label, shown, value, range, put, holder, key);
  function draw(): void {
    const hei = store.dialect === 'heidenhain';
    const l = (t: string): string => `${t}(${u()})`;
    const j = (key: JobKey, label: string, shown: string, range: Parameters<typeof f.num>[3]): HTMLElement => field(label, shown, v()[key], range, (x) => {
      set({ [key]: x });
      // 모형을 소재의 가운데에 놓는 단추는 소재의 크기를 넣어야 켜진다
      if (key === 'x' || key === 'y') model.draw();
    }, '', key);
    form.replaceChildren(
      f.row('기계', h('span', {}, '기계'), machine(false)(leave)),
      f.row(
        '컨트롤러',
        h('span', {}, '컨트롤러'),
        f.pick('컨트롤러', store.dialect, [['', '고르십시오'], ...CRAFT_DIALECTS.map((d) => [d, NC_DIALECT_NAMES[d]] as const)], (d) => {
          put({ dialect: d as Store['dialect'] });
          again('컨트롤러');
        }),
        f.pick('단위', store.inch ? 'inch' : 'mm', [['mm', 'mm'], ['inch', 'inch']], (x) => {
          put({ inch: x === 'inch' });
          panel.join();
          model.look();
          again('단위');
        }),
        f.pick('물리는 횟수', v().twice ? 'two' : 'one', [['one', '한 번 물려'], ['two', '뒤집어 두 번 물려']], (x) => {
          set({ twice: x === 'two' });
          again('물리는 횟수');
        }),
        ...(hei ? [] : [f.pick('작업 좌표계', store.wcs, [['', '적지 않음'], ...WCS.map((w) => [w, w] as const)], (wcs) => {
          put({ wcs });
          build();
        })]),
        f.check('절삭유(M8)', store.cool, (cool) => {
          put({ cool });
          build();
        }),
      ),
      f.row('소재', h('span', {}, '소재'), j('x', '소재의 가로(X)', l('가로 X'), SIZE), j('y', '소재의 세로(Y)', l('세로 Y'), SIZE), j('top', '소재 윗면의 높이', '윗면 Z', ANY), j('bottom', '소재 바닥의 높이', '바닥 Z', ANY)),
      f.row('작업 원점의 자리', h('span', {}, '작업 원점의 자리'), f.pick('작업 원점의 자리', v().origin, [['corner', '소재의 왼쪽 앞 귀'], ['center', '소재의 가운데']], (o) => {
        set({ origin: o as Values['origin'] });
        panel.draw();
        model.draw();
        build();
      })),
      f.row('높이와 거리', h('span', {}, '높이와 거리'), j('safe', '안전 높이', '안전 높이 Z', ANY), j('gap', '윗면에서 이만큼 위부터 이송으로', l('윗면에서 이만큼 위부터 이송으로'), SIZE), j('clear', '소재의 옆에서 뗄 거리', l('소재의 옆에서 뗄 거리'), SIZE)),
    );
    const two = twice();
    hold.draw();
    frontHead.textContent = two ? '첫 물림에서 깎을 것' : '깎을 것';
    if (two) cards.setAttribute('role', 'group');
    else cards.removeAttribute('role');
    if (two) cards.setAttribute('aria-label', SETUP[1]);
    else cards.removeAttribute('aria-label');
    cards.replaceChildren(...v().parts.map((p, k) => card('parts', p, k)), adder('parts'));
    for (const e of [turned, lined, rear, rearHead]) e.hidden = !two;
    if (!two) {
      flip = back = null;
      turned.replaceChildren();
      lined.replaceChildren();
      return rear.replaceChildren();
    }
    rear.setAttribute('role', 'group');
    rear.setAttribute('aria-label', SETUP[2]);
    rear.replaceChildren(h('p', { class: 'ce-note' }, '가로세로는 앞에서 본 좌표(도면 그대로)로, 높이는 둘째 물림의 Z로 넣으십시오. 앱이 뒤집어 씁니다.'), ...v().next.map((p, k) => card('next', p, k)), adder('next'));
    if (flip) {
      back!.draw();
      return flip.draw();
    }
    flip = new FlipCard({
      inch: () => store.inch,
      pick: () => v().flip,
      put: (patch) => {
        set({ flip: { ...v().flip, ...patch } });
        // 무는 데를 고르면 조의 크기의 칸이 나온다
        if ('way1' in patch || 'way2' in patch) hold.draw();
      },
      deep: () => ((x) => (x.top === null || x.bottom === null ? null : x.parts.reduce((z, p) => (p.kind === 'face' && p.floor !== null ? Math.min(z, p.floor + (p.under ?? 0)) : z), x.top) - x.bottom))(v()),
      changed: build,
    });
    turned.replaceChildren(flip.el);
    back = new BackCard({ inch: () => store.inch, rows: () => panel.back, used: (id) => v().next.some((p) => p.kind === 'cavity' && p.loops.includes(id)), add: (l) => add('next', 'cavity', { loops: l.map((r) => r.id), islands: l.flatMap((r) => r.isles.filter((id) => !l.some((q) => q.id === id))) }) });
    lined.replaceChildren(back.el);
  }
  /** 칸을 다시 그리고, 고르던 칸으로 초점을 돌린다 */
  function again(label: string, of: Deck = 'parts', k = -1): void {
    draw();
    (k < 0 ? form : cardAt(of, k))?.querySelector<HTMLElement>(`select[aria-label="${label}"]`)?.focus({ preventScroll: true });
    build();
  }
  /** 그 벌의 k번 칸 */
  const cardAt = (of: Deck, k: number): Element | undefined => boxes[of].querySelectorAll(':scope > .cr-card')[k];
  function card(of: Deck, p: Part, k: number): HTMLElement {
    const l = (t: string): string => `${t}(${u()})`;
    const n = (key: ToolKey | PartKey, shown: string, range: Parameters<typeof f.num>[3], holder = ''): HTMLElement => field(own(p.kind, key), shown, p[key], range, (x) => setPart(of, k, { [key]: x }), holder, key);
    const drill = p.kind !== 'holes' && drills(p.kind);
    const byNumber = store.dialect !== 'siemens' && store.dialect !== 'heidenhain';
    const move = (by: number): void => {
      const parts = [...v()[of]];
      const [x] = parts.splice(k, 1);
      if (by) parts.splice(k + by, 0, x!);
      set({ [of]: parts });
      draw();
      const next = by ? cardAt(of, k + by)?.querySelector<HTMLElement>(by < 0 ? '.cr-up:not(:disabled), .cr-down' : '.cr-down:not(:disabled), .cr-up') : (cardAt(of, Math.min(k, parts.length - 1)) ?? boxes[of]).querySelector<HTMLElement>('.cr-out, button');
      next?.focus({ preventScroll: true });
      build();
    };
    const act = (label: string, cls: string, off: boolean, by: number): HTMLButtonElement => {
      const b = h('button', { class: `btn small ${cls}`, type: 'button', disabled: off }, label);
      b.addEventListener('click', () => move(by));
      return b;
    };
    const title = h('h4', {}, h('span', {}, `${fmtInt(k + 1)}번 가공`), ' ', h('span', {}, KINDS[p.kind]));
    const named = { 'data-in': `#${p.id}`, 'data-title': `${of === 'next' ? '둘째 물림 · ' : ''}${fmtInt(k + 1)}번 가공 · ${KINDS[p.kind]}` };
    if (own3(p.kind)) return h('section', { class: 'cr-card pl-form', role: 'group', 'aria-label': `${fmtInt(k + 1)}번 가공: ${uiText(KINDS[p.kind])}`, ...named }, h('div', { class: 'cr-title' }, title, h('div', { class: 'share-actions' }, act('위로', 'cr-up', !k, -1), act('아래로', 'cr-down', k === v()[of].length - 1, 1), act('빼기', 'cr-out', false, 0))), p.kind === 'solid' ? new SolidCard(solidHost(of, k)).el : p.kind === 'scan' ? new ScanCard(scanHost(of, k)).el : p.kind === 'slot' ? new SlotCard(slotHost(of, k)).el : p.kind === 'letter' ? new LetterCard(letterHost(of, k)).el : p.kind === 'thread' ? new ThreadCard(threadHost(of, k)).el : new HolesCard(holesHost(of, k)).el);
    const at = ((): (HTMLElement | null)[] => {
      const xy = [n('x', p.kind === 'grid' ? '첫 구멍 X' : '가운데 X', ANY), n('y', p.kind === 'grid' ? '첫 구멍 Y' : '가운데 Y', ANY)];
      if (p.kind === 'pocket' || p.kind === 'boss') return [...xy, n('w', l('가로'), SIZE), n('l', l('세로'), SIZE), n('r', l('귀의 반지름'), MONEY), n('turn', '돌린 각(도)', ANY)];
      if (p.kind === 'round' || p.kind === 'disc') return [...xy, n('w', l('지름'), SIZE)];
      if (p.kind === 'bolt') return [...xy, n('w', l('볼트 원의 지름'), SIZE), n('n', '구멍 수', COUNT), n('start', '첫 구멍의 각(도)', ANY)];
      if (sheets(p.kind)) return traced(of, p, k);
      return p.kind === 'grid' ? [...xy, n('nx', 'X 쪽 구멍 수', COUNT), n('ny', 'Y 쪽 구멍 수', COUNT), n('px', l('X 쪽 사이'), SIZE), n('py', l('Y 쪽 사이'), SIZE), n('turn', '돌린 각(도)', ANY)] : [];
    })();
    return h(
      'section',
      { class: 'cr-card pl-form', role: 'group', 'aria-label': `${fmtInt(k + 1)}번 가공: ${uiText(KINDS[p.kind])}`, ...named },
      h('div', { class: 'cr-title' }, title, h('div', { class: 'share-actions' }, act('위로', 'cr-up', !k, -1), act('아래로', 'cr-down', k === v()[of].length - 1, 1), act('빼기', 'cr-out', false, 0))),
      f.row('공구', h('span', {}, '공구'), ...(store.dialect === 'grbl' ? [] : [f.text(byNumber ? '공구 번호' : '공구 번호나 이름', byNumber ? '공구 번호' : '공구 번호나 이름', p.call, (call) => setPart(of, k, { call }), '', 'call')]), ...(byNumber && store.dialect !== 'grbl' ? [n('h', '길이 보정 번호(H)', COUNT, '공구 번호')] : []), n('dia', l(p.kind === 'edge' ? '가장 굵은 데의 지름' : '지름'), SIZE), ...(p.kind === 'edge' ? [n('point', '날의 각(온 각, 도)', SIZE), n('tip', l('끝 지름(뾰족하면 0)'), MONEY)] : []), n('spin', '회전수', COUNT), ...(drill ? [] : [n('feed', `깎는 이송(${u()}/min)`, SIZE)]), n('plunge', `내려가는 이송(${u()}/min)`, SIZE)),
      at.length ? f.row('자리와 치수', h('span', {}, '자리와 치수'), ...at) : null,
      p.kind === 'edge' ? f.row('깊이', h('span', {}, '깊이'), n('top', '모서리가 있는 윗면 Z', ANY, '지금 높이'), n('down', l('한 번에 내려가는 깊이'), SIZE, '나누지 않음'), n('last', l('마지막 층의 깊이'), SIZE, '고르게'), ...walled(of, p, k)) : f.row(
        '깊이',
        h('span', {}, '깊이'),
        n('floor', p.kind === 'face' ? '남길 높이 Z' : drill ? '구멍의 깊이 Z(공구 끝)' : '바닥 Z', ANY),
        n('top', '깎기 시작하는 윗면 Z', ANY, '지금 높이'),
        ...(drill ? (p.cycle === 'peck' ? [n('q', l('한 번에 들어가는 깊이'), SIZE)] : []) : [n('down', l('한 번에 내려가는 깊이'), SIZE), ...(p.kind === 'line' || (drawn(p.kind) && !p.whole) ? [] : [n('side', l('옆으로 먹는 폭'), SIZE)]), ...(p.kind === 'face' || (p.kind === 'line' && p.follow === 'mid') ? [] : [n('leave', l('옆에 남길 살'), MONEY)]), ...(p.kind === 'line' ? [] : [n('under', l('바닥에 남길 살'), MONEY)])]),
      ),
      f.row(
        '깎는 법',
        h('span', {}, '깎는 법'),
        ...(drill
          ? [f.pick('구멍을 내는 법', p.cycle, [['spot', '자리파기'], ['drill', '드릴'], ['peck', '깊은 구멍(나눠 들어감)']], (cycle) => {
              setPart(of, k, { cycle: cycle as Part['cycle'] });
              again('구멍을 내는 법', of, k);
            }, 'cycle')]
          : [
              f.pick('도는 쪽', p.kind === 'line' && p.follow === 'mid' && p.way === 'up' ? 'climb' : p.way, [...(p.kind === 'line' && p.follow === 'mid' ? [['climb', '층마다 처음 끝에서'] as const] : [['climb', '하향'], ['up', '상향']] as const), ...(p.kind === 'face' || p.kind === 'line' ? [['zig', '오가며'] as const] : [])], (way) => {
                setPart(of, k, { way: way as Part['way'] });
                build();
              }, 'way'),
              ...(opens(p.kind) || drawn(p.kind) || p.kind === 'line'
                ? [f.pick('내려가는 법', p.enter, [['ramp', '비스듬히'], ...(p.kind === 'line' || (drawn(p.kind) && !p.whole) ? [] : [['helix', '나선'] as const]), ['plunge', '곧게(가운데에 날이 있는 공구만)']], (enter) => {
                    setPart(of, k, { enter: enter as Part['enter'] });
                    again('내려가는 법', of, k);
                  }, 'enter'), ...(p.enter === 'plunge' ? [] : [n('angle', '내려가는 각(도)', SIZE)])]
                : []),
              ...(drawn(p.kind) || p.kind === 'edge' || (p.kind === 'line' && p.follow !== 'mid')
                ? [f.field('공구가 들어가지 못하는 데가 있으면', f.pick('공구가 들어가지 못하는 데가 있으면', p.stop ? 'stop' : 'go', [['stop', '멈추기'], ['go', '그대로 짓기']], (x) => {
                    setPart(of, k, { stop: x === 'stop' });
                    build();
                  }))]
                : []),
            ]),
      ),
    );
  }
  /** 655차: 나사 밀링의 칸이 부르는 것들 */
  function threadHost(of: Deck, k: number): ThreadHost {
    return { inch: () => store.inch, dialect: () => store.dialect, pick: () => v()[of][k]!.thread!, put: (patch) => setPart(of, k, { thread: { ...v()[of][k]!.thread!, ...patch } }), rear: of === 'next', ...(twice() ? { under: () => v().flip[of === 'next' ? 'under2' : 'under1'] } : {}), changed: build };
  }
  /** 657차: 글자 새기기의 칸이 부르는 것들 */
  function letterHost(of: Deck, k: number): LetterHost {
    return { inch: () => store.inch, dialect: () => store.dialect, pick: () => v()[of][k]!.letter!, put: (patch) => setPart(of, k, { letter: { ...v()[of][k]!.letter!, ...patch } }), rear: of === 'next', changed: build };
  }
  /** 658차: 홈 깎기의 칸이 부르는 것들 */
  function slotHost(of: Deck, k: number): SlotHost {
    return {
      inch: () => store.inch,
      dialect: () => store.dialect,
      twice,
      pick: () => v()[of][k]!.slot!,
      put: (patch) => setPart(of, k, { slot: { ...v()[of][k]!.slot!, ...patch } }),
      sheet: () => !!panel.lines,
      numbers: (ids) => numbersText(panel.at(ids).filter((n) => n)),
      named: (t) => panel.named(t, 'any'),
      gone: (ids) => panel.gone(ids),
      lanes: (ids) => panel.lanes(ids),
      changed: build,
    };
  }
  /** 661차: 3D 모형의 황삭의 칸이 부르는 것들 */
  function scanHost(of: Deck, k: number): ScanHost {
    return { inch: () => store.inch, dialect: () => store.dialect, pick: () => v()[of][k]!.scan!, put: (patch) => setPart(of, k, { scan: { ...v()[of][k]!.scan!, ...patch } }), rough: () => v()[of].some((p) => p.kind === 'solid'), changed: build, again: (label) => again(label, of, k) };
  }
  function solidHost(of: Deck, k: number): SolidHost {
    return { inch: () => store.inch, dialect: () => store.dialect, pick: () => v()[of][k]!.solid!, put: (patch) => setPart(of, k, { solid: { ...v()[of][k]!.solid!, ...patch } }), changed: build };
  }
  /** 653차: 구멍 묶음의 칸이 부르는 것들 */
  function holesHost(of: Deck, k: number): HolesHost {
    return {
      inch: () => store.inch,
      dialect: () => store.dialect,
      rigid: () => store.rigid,
      setRigid: (rigid) => put({ rigid }),
      pick: () => v()[of][k]!.holes!,
      put: (patch) => setPart(of, k, { holes: { ...v()[of][k]!.holes!, ...patch } }),
      read: () => panel.holes,
      numbers: (ids) => numbersText(panel.at(ids).filter((n) => n)),
      named: (t) => panel.named(t, 'circle'),
      gone: (ids) => panel.gone(ids),
      spots: (ids) => panel.centers(ids),
      side: sideOf(of),
      ...(twice() ? { under: () => v().flip[of === 'next' ? 'under2' : 'under1'] } : {}),
      changed: build,
    };
  }
  /** 모따기할 벽이 어떻게 깎였나 */
  function walled(of: Deck, p: Part, k: number): HTMLElement[] {
    const pick = f.field('모따기할 벽', f.pick('모따기할 벽', p.wall, [['cuts', '앞의 가공들이 깎음'], ['done', '이미 깎아 둔 부품']], (x) => {
      setPart(of, k, { wall: x as Part['wall'] });
      again('모따기할 벽', of, k);
    }));
    return [pick, ...(p.wall === 'done' ? [f.num('벽의 바닥', '벽의 바닥 Z', p.bed, ANY, (x) => setPart(of, k, { bed: x }), '', 'bed'), f.num('벽을 깎은 공구의 지름', `벽을 깎은 공구의 지름(${u()})`, p.prior, SIZE, (x) => setPart(of, k, { prior: x }), '', 'prior')] : [])];
  }
  /** 도면에서 고르는 칸들 */
  function traced(of: Deck, p: Part, k: number): (HTMLElement | null)[] {
    const l = (t: string): string => `${t}(${u()})`;
    /** 윤곽의 번호를 적는 칸. 원만 받는 것은 원이 아닌 번호를, 윤곽만 받는 것은 닫히지 않은 선의 번호를 버린다 */
    const pick = (label: string, ids: readonly string[], put: (ids: string[]) => void): HTMLElement => {
      const el = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 2000, 'aria-label': label, value: numbersText(panel.at(ids).filter((n) => n)), disabled: !panel.lines });
      el.addEventListener('change', () => {
        put(panel.named(el.value, p.kind === 'marks' ? 'circle' : p.kind === 'line' ? 'any' : 'loop'));
        draw();
        cardAt(of, k)?.querySelector<HTMLElement>(`input[aria-label="${label}"]`)?.focus({ preventScroll: true });
        build();
      });
      return f.field(label, el);
    };
    if (p.kind === 'marks') return [pick('구멍의 번호', p.loops, (loops) => setPart(of, k, { loops }))];
    if (p.kind === 'line')
      return [
        pick('선의 번호', p.loops, (loops) => setPart(of, k, { loops })),
        f.pick('공구가 가는 데', p.follow, [['mid', '선의 가운데로'], ['left', '선의 왼쪽으로(○에서 볼 때)'], ['right', '선의 오른쪽으로(○에서 볼 때)']], (x) => {
          setPart(of, k, { follow: x as Part['follow'] });
          again('공구가 가는 데', of, k);
        }),
        f.num('끝에서 더 나갈 거리', l('끝에서 더 나갈 거리(못 미치면 −)'), p.more, ANY, (x) => setPart(of, k, { more: x }), '', 'more'),
        h('span', { class: 'ce-note' }, 'V날로 새기면 지름 칸에 그 깊이에서 깎이는 폭을 넣으십시오.'),
      ];
    if (p.kind === 'edge') {
      /** 고른 것이 바뀌면 나머지를 닿으면 안 되는 것으로 권한다 */
      const choose = (loops: string[], islands: string[]): void => setPart(of, k, { loops, islands, avoid: panel.others([...loops, ...islands], of === 'next') });
      return [
        pick('공구가 안쪽으로 다닐 윤곽(포켓 · 구멍)', p.loops, (loops) => choose(loops, p.islands.filter((id) => !loops.includes(id)))),
        pick('공구가 바깥쪽으로 다닐 윤곽(부품 · 섬)', p.islands, (islands) => choose(p.loops.filter((id) => !islands.includes(id)), islands)),
        pick('닿으면 안 되는 윤곽', p.avoid, (avoid) => setPart(of, k, { avoid: avoid.filter((id) => !p.loops.includes(id) && !p.islands.includes(id)) })),
        f.num('모따기의 폭', l('모따기의 폭(윗면에서 잰 것)'), p.w, SIZE, (x) => setPart(of, k, { w: x }), '', 'w'),
        f.num('모따기 아래로 공구 끝을 더 내릴 깊이', l('모따기 아래로 공구 끝을 더 내릴 깊이'), p.lift, MONEY, (x) => setPart(of, k, { lift: x }), '', 'lift'),
      ];
    }
    const cavity = p.kind === 'cavity';
    const even = h('button', { class: 'btn small', type: 'button', disabled: !panel.lines || !p.loops.length }, '고르게 넷');
    even.addEventListener('click', () => {
      setPart(of, k, { tabs: evenTabs(panel.loop(p.loops[0]!)?.edges ?? [], (p.tabW ?? 0) + (p.dia ?? 0)) });
      draw();
      cardAt(of, k)?.querySelector<HTMLElement>('input[aria-label="붙임살의 자리"]')?.focus({ preventScroll: true });
      build();
    });
    const tabs = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 200, 'aria-label': '붙임살의 자리', value: p.tabs, placeholder: '없음' });
    tabs.addEventListener('change', () => {
      setPart(of, k, { tabs: tabsIn(tabs.value).map((x) => Number((x * 100).toFixed(4))).join(' ') });
      draw();
      cardAt(of, k)?.querySelector<HTMLElement>('input[aria-label="붙임살의 자리"]')?.focus({ preventScroll: true });
      build();
    });
    return [
      // 포켓을 고르면 바로 안의 윤곽들을 섬으로 권한다
      pick('윤곽의 번호', p.loops, (loops) => setPart(of, k, { loops, ...(cavity ? { islands: panel.isles(loops) } : {}) })),
      cavity ? pick('남길 섬의 번호', p.islands, (islands) => setPart(of, k, { islands })) : null,
      f.pick('걷어 내는 폭', p.whole ? 'whole' : 'ring', cavity ? [['whole', '안을 모두'], ['ring', '벽을 따라 한 줄']] : [['ring', '둘레만 한 줄'], ['whole', '소재 끝까지']], (x) => {
        setPart(of, k, { whole: x === 'whole', ...(x === 'ring' && p.enter === 'helix' ? { enter: 'ramp' } : {}) });
        again('걷어 내는 폭', of, k);
      }),
      ...(p.whole ? [] : [f.field('붙임살의 자리(둘레의 %)', tabs), even, ...(tabsIn(p.tabs).length ? [f.num('붙임살의 폭', l('붙임살의 폭'), p.tabW, SIZE, (x) => setPart(of, k, { tabW: x }), '', 'tabW'), f.num('붙임살의 두께', l('붙임살의 두께'), p.tabH, SIZE, (x) => setPart(of, k, { tabH: x }), '', 'tabH')] : [])]),
    ];
  }
  /** 가공 하나를 더하고 그 칸으로 간다. more = 도면에서 고른 것 */
  function add(of: Deck, kind: Kind, more?: Partial<Part>): void {
    const behind = of === 'next';
    const parts = v()[of];
    // 공구의 칸은 같은 갈래(깎기 · 구멍)의 바로 앞 가공 것을 옮겨 적는다
    const was = [...parts].reverse().find((p) => family(p.kind) === family(kind));
    const next = partIn({ ...(was ? Object.fromEntries((['call', ...TOOL_KEYS, ...(kind === 'edge' ? (['point', 'tip'] as const) : [])] as const).map((x) => [x, was[x]])) : {}), kind });
    if (more) Object.assign(next, more);
    else if (kind === 'edge') {
      // 앞에서 깎은 윤곽들을 권한다. 없으면 몇 겹 안에 들었는지로
      const from = (...l: [CraftKind, 'loops' | 'islands'][]): string[] => [...new Set(parts.flatMap((p) => l.flatMap(([x, key]) => (p.kind === x ? p[key] : []))))];
      const cut = { loops: from(['cavity', 'loops'], ['marks', 'loops']), islands: from(['cavity', 'islands'], ['outline', 'loops']) };
      Object.assign(next, cut.loops.length + cut.islands.length ? cut : panel.brims(behind));
      next.avoid = panel.others([...next.loops, ...next.islands], behind);
    } else if (kind === 'thread') next.thread = threadPickIn(was ? { ...was.thread!, x: null, y: null } : {});
    else if (kind === 'letter') next.letter = letterPickIn(was ? { ...was.letter!, text: '', x: null, y: null } : {});
    else if (kind === 'slot') next.slot = slotPickIn(was ? { ...was.slot!, x0: null, y0: null, x1: null, y1: null, lines: [] } : {});
    else if (kind === 'solid') next.solid = solidPickIn(was ? was.solid! : {});
    else if (kind === 'scan') next.scan = scanPickIn(was ? { ...was.scan!, along: was.scan!.along === 'x' ? 'y' : 'x' } : {});
    else if (kind === 'holes') next.holes = { ...holesIn({}), sets: picksOf(panel.holes?.sets ?? [], store.inch, sideOf(of)) };
    else if (sheets(kind)) {
      next.loops = panel.suggest(kind, behind);
      if (kind === 'cavity') next.islands = panel.isles(next.loops);
    }
    next.id = v().seq + 1;
    set({ [of]: [...parts, next], seq: next.id });
    draw();
    cardAt(of, parts.length)?.querySelector<HTMLElement>('input')?.focus();
    build();
  }
  function adder(of: Deck): HTMLElement {
    const list = (Object.keys(KINDS) as Kind[]).map((kind) => {
      const b = h('button', { class: 'btn small', type: 'button', 'data-kind': kind }, KINDS[kind]);
      b.addEventListener('click', () => add(of, kind));
      return b;
    });
    return h('div', { class: 'cr-add', role: 'group', 'aria-label': '가공 더하기' }, h('span', { class: 'ce-note' }, '가공 더하기'), h('div', { class: 'share-actions' }, ...list));
  }

  // ───────────────────────── 셈 ─────────────────────────

  /** 가공의 이름: 두 번 물리면 몇째 물림인지까지 */
  const partName = (k: number, setup?: 1 | 2): HTMLElement => (setup && twice() ? h('b', {}, h('span', {}, SETUP[setup]), ' ', h('span', {}, `${fmtInt(k + 1)}번 가공`)) : h('b', {}, `${fmtInt(k + 1)}번 가공`));
  /** 넣지 않은 값들: [이름(모두의 값이면 null), 이름들] */
  function lacks(): [Node | null, (string | Node)[]][] {
    const x = v();
    const all: string[] = [...(store.dialect ? [] : ['컨트롤러']), ...(['x', 'y', 'top', 'bottom', 'safe', 'gap', 'clear'] as const).flatMap((k) => (x[k] === null ? [{ x: '소재의 가로(X)', y: '소재의 세로(Y)', top: '소재 윗면의 높이', bottom: '소재 바닥의 높이', safe: '안전 높이', gap: '윗면에서 이만큼 위부터 이송으로', clear: '소재의 옆에서 뗄 거리' }[k]] : []))];
    const missing = (p: Part): string[] => {
      if (!sheets(p.kind)) return [];
      if (!panel.lines) return [panel.asks ? '도면의 단위' : '도면'];
      if (!p.loops.length && !(p.kind === 'edge' && p.islands.length)) return [p.kind === 'marks' ? '구멍의 번호' : p.kind === 'line' ? '선의 번호' : '윤곽의 번호'];
      const n = panel.gone([...p.loops, ...(p.kind === 'cavity' || p.kind === 'edge' ? p.islands : []), ...(p.kind === 'edge' ? p.avoid : [])]);
      return n ? [`이 도면에 없는 윤곽 ${fmtInt(n)}개`] : [];
    };
    const parts = (of: Deck): [Node | null, (string | Node)[]][] => x[of].map((p, k) => p.kind === 'solid' || p.kind === 'scan' ? [partName(k, of === 'next' ? 2 : 1), twice() ? ['한 번 물리는 일감(두 번 물리는 일감에서는 3D 모형으로 아직 짓지 않습니다)'] : [...model.lacks(), ...(p.kind === 'scan' ? scanLacks(scanHost(of, k)) : solidLacks(solidHost(of, k)))]] : p.kind === 'holes' ? [partName(k, of === 'next' ? 2 : 1), panel.asks ? ['도면의 단위'] : holeLacks(holesHost(of, k))] : p.kind === 'slot' ? [partName(k, of === 'next' ? 2 : 1), panel.asks && p.slot!.by === 'line' ? ['도면의 단위'] : slotLacks(slotHost(of, k))] : p.kind === 'letter' ? [partName(k, of === 'next' ? 2 : 1), letterLacks(letterHost(of, k))] : p.kind === 'thread' ? [partName(k, of === 'next' ? 2 : 1), threadLacks(threadHost(of, k))] : [partName(k, of === 'next' ? 2 : 1), [...missing(p), ...(store.dialect === 'grbl' || p.call.trim() ? [] : ['공구 번호']), ...needs(p).flatMap((key) => (p[key] === null ? [own(p.kind, key)] : []))]]);
    return [[null, all] as [Node | null, (string | Node)[]], ...parts('parts'), ...(twice() ? [[h('b', {}, '뒤집기와 둘째 물림'), [...flip!.lacks(), ...(x.next.length ? [] : ['둘째 물림에서 깎을 것'])]] as [Node, string[]], ...parts('next')] : [])].filter(([, l]) => l.length);
  }
  const callOf = (t: string): string => (store.dialect === 'grbl' ? '0' : /^\d+$/.test(t.trim()) ? String(Number(t)) : t.trim().replace(/"/g, ''));
  function jobOf(holes: Holes[]): CraftJob {
    const x = v();
    return {
      stock: { x: x.x!, y: x.y!, top: x.top!, bottom: x.bottom! },
      origin: x.origin,
      safe: x.safe!,
      gap: x.gap!,
      clear: x.clear!,
      mm: store.inch ? 25.4 : 1,
      parts: partsOf('parts', holes, x.bottom!),
    };
  }
  /** bottom = 그 물림의 소재의 바닥 */
  function partsOf(of: Deck, holes: Holes[], bottom: number): CraftPart[] {
    const n = (q: Num): number => q ?? 0;
    return v()[of].flatMap((p, card): CraftPart[] => {
        if (p.kind === 'holes') return holes.find((q) => q.card === card)!.ops.map((o) => ((o.part = { ...o.part, card }), o.part));
        if (p.kind === 'solid') return [{ ...solidPart(solidHost(of, card), model.seat()!, callOf), card }];
        if (p.kind === 'scan') return [{ ...scanPart(scanHost(of, card), model.seat()!, callOf), card }];
        if (p.kind === 'slot') return slotParts(slotHost(of, card), callOf).map((q) => ({ ...q, card }));
        if (p.kind === 'letter') return [{ ...letterPart(letterHost(of, card), callOf), card }];
        if (p.kind === 'thread') return [{ ...threadPart(threadHost(of, card), bottom, callOf), card }];
        const tool: CraftTool = { call: callOf(p.call), h: store.dialect === 'grbl' || store.dialect === 'siemens' || store.dialect === 'heidenhain' ? null : p.h, dia: n(p.dia), spin: n(p.spin), feed: n(p.feed), plunge: n(p.plunge), ...(p.kind === 'edge' ? { cone: { point: n(p.point), tip: n(p.tip) } } : {}) };
        return [{ card, kind: p.kind, tool, top: p.top, floor: n(p.floor), down: n(p.down), side: n(p.side), leave: n(p.leave), under: n(p.under), way: p.way, enter: p.enter, angle: Math.min(80, n(p.angle)), x: n(p.x), y: n(p.y), w: n(p.w), l: n(p.l), r: n(p.r), turn: n(p.turn), n: n(p.n), start: n(p.start), nx: n(p.nx), ny: n(p.ny), px: n(p.px), py: n(p.py), cycle: p.cycle, q: n(p.q), ...(sheets(p.kind) ? { draw: { loops: p.kind === 'marks' || p.kind === 'line' ? [] : panel.edges(p.loops), islands: p.kind === 'cavity' || p.kind === 'edge' ? panel.edges(p.islands) : [], ...(p.kind === 'line' ? { line: { list: panel.lanes(p.loops), side: p.follow === 'mid' ? 0 : p.follow === 'left' ? 1 : -1, more: n(p.more) } as const } : {}), ...(p.kind === 'edge' ? { edge: { wide: n(p.w), lift: n(p.lift), down: n(p.down), last: n(p.last), avoid: panel.edges(p.avoid), done: p.wall === 'done' ? { floor: n(p.bed), prior: n(p.prior) } : null } } : {}), whole: p.whole, tabs: drawn(p.kind) && !p.whole && tabsIn(p.tabs).length ? { at: tabsIn(p.tabs), width: n(p.tabW), height: n(p.tabH) } : null, stop: p.stop, spots: p.kind === 'marks' ? panel.centers(p.loops) : [] } } : {}) }];
      });
  }
  const nameOf = (head: CraftHead, setup?: 1 | 2): string => `craft${stamp ? `-${stamp.name}` : ''}${setup ? `-${setup}` : ''}.${head.dialect === 'heidenhain' ? 'h' : head.dialect === 'siemens' ? 'mpf' : 'nc'}`;
  const optsOf = (x: Done): NcOpenOptions => {
    const s = stockShape(x.job);
    return { ...(x.head.dialect === 'heidenhain' ? {} : { dialect: x.head.dialect, lathe: false }), stock: { min: [s.x - s.hx, s.y - s.hy, x.job.stock.bottom], max: [s.x + s.hx, s.y + s.hy, x.job.stock.top] } };
  };
  async function run(): Promise<void> {
    job?.abort();
    const { signal } = (job = new AbortController());
    if (!seed) model.halt();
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
    // 도면의 선을 잇는 동안에는 무엇이 비었는지 모른다. 다 이으면 다시 부른다
    if (panel.joining && [...v().parts, ...(twice() ? v().next : [])].some((p) => sheets(p.kind) || p.kind === 'holes' || p.slot?.by === 'line')) {
      out.replaceChildren();
      told.textContent = '';
      return;
    }
    if (model.joining && roughs()) {
      out.replaceChildren();
      told.textContent = '';
      return;
    }
    const empty = lacks();
    if (!v().parts.length || empty.length) {
      out.replaceChildren(
        ...(empty.length && v().parts.length
          ? [h('p', { class: 'ce-note' }, '넣지 않은 값이 있어 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...empty.map(([name, l]) => h('li', {}, ...(name ? [name, ': '] : []), ...l.flatMap((t, i) => [...(i ? [', '] : []), typeof t === 'string' ? h('span', {}, t) : t]))))]
          : []),
      );
      told.textContent = v().parts.length ? '' : '깎을 것을 더하십시오.';
      return;
    }
    const broken = roughs() ? model.fault() : null;
    if (broken) {
      told.textContent = '';
      return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, broken)));
    }
    const head: CraftHead = { dialect: store.dialect as CraftDialect, inch: store.inch, wcs: store.dialect === 'heidenhain' ? '' : store.wcs, cool: store.cool, rigid: store.rigid || null, ...(stamp ? { size: stamp.lines } : {}) };
    told.textContent = '짓는 중입니다.';
    try {
      if (twice()) return await runFlip(head, signal, alive);
      const holes = spread('parts', v().bottom!);
      if (!holes) return;
      const spec = jobOf(holes);
      showTools(spec);
      const ask = hold.ask(1, hold.jaws(spec));
      const x = await make(spec, { ...head, note: holdHead(spec, ask) }, holes, signal, alive);
      // 황삭을 따로 한 글이면 자루와 홀더는 온 소재가 아니라 황삭한 소재에서 본다
      if (x && (await held1(x, ask, x.solid?.seen?.ok ? (x.solid.seen.scan?.before ?? null) : null, alive))) paint(x);
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      told.replaceChildren(mixSpan(mix`짓지 못했습니다: ${errorParts(e)}`));
    }
  }
  const refuse = (title: string, l: (Node | string)[][]): null => {
    told.textContent = '';
    out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, title)), rowsOf(l));
    return null;
  };
  /** 구멍 묶음을 가공들로 편다. 지을 수 없으면 까닭을 말하고 null */
  function spread(of: Deck, bottom: number): Holes[] | null {
    const holes: Holes[] = [];
    for (const [card, p] of v()[of].entries()) {
      if (p.kind !== 'holes') continue;
      const name = (l: (Node | string)[][]): (Node | string)[][] => l.map((c) => [partName(card, of === 'next' ? 2 : 1), ': ', ...c]);
      const { job: j, no } = holeJob(holesHost(of, card), bottom, callOf);
      const got = planHoles(j);
      if (!got.ok) return refuse('이 값으로는 짓지 않습니다.', name(holeWhyRows(got.whys, no, len)));
      const tap = tapWhy(got.ops, holesHost(of, card), v().gap!);
      if (tap) return refuse('이 값으로는 짓지 않습니다.', name([[h('span', {}, TAP_FAULT[tap]), ' ', h('span', {}, '「나사를 내는 법」에서 나사 밀을 고르면 탭 없이 지을 수 있습니다.')]]));
      holes.push({ card, job: j, no, ops: got.ops, seen: [], fault: null });
    }
    return holes;
  }
  /** 공구의 이름: 부르지 않는 컨트롤러에서는 지름으로 */
  const toolName = (x: CraftJob) => (call: string): string => (store.dialect === 'grbl' ? `⌀${len(x.parts[0]!.tool.dia)}` : `T${call}`);
  /** 자루와 홀더의 칸은 부르는 공구마다 하나다(두 번 물리면 두 글의 것) */
  const showTools = (...l: readonly CraftJob[]): void => hold.show([...new Set(l.flatMap((j) => j.parts.map((p) => p.tool.call)))].map((call) => ({ call, name: toolName(l[0]!)(call) })));
  /** 659차: 물린 것에 닿는지 본다. 닿으면 내지 않는다. 그 사이에 값이 바뀌었으면 false */
  async function held1(x: Done, ask: HoldAsk, from: Float32Array | null, alive: () => boolean): Promise<boolean> {
    if (!x.made || !x.now) return true;
    const seen = await sliced(seeFixtures(x.job, x.made, x.now as unknown as CraftDoc, ask, from), alive);
    if (!seen || !alive()) return false;
    x.hold = { ask, seen };
    if (seen.loose || seen.low || seen.hits.length || seen.rubs.length) x.made = null;
    return true;
  }
  /** 글 하나를 짓고 다시 읽어 잰다. 그 사이에 값이 바뀌었으면 null */
  async function make(spec: CraftJob, head: CraftHead, holes: Holes[], signal: AbortSignal, alive: () => boolean, setup?: 1 | 2, from: Float32Array | null = null): Promise<Done | null> {
    const x: Done = { job: spec, head, cuts: null, whys: [], made: null, now: null, seen: null, parted: [], holes, hold: null, solid: null, ...(setup ? { setup } : {}) };
    // 661차: 3D 모형의 길은 워커가 먼저 셈한다. 그동안 그만둘 수 있다
    const k3 = spec.parts.findIndex((p) => p.solid || p.scan);
    /** 몇 %인지는 화면 읽기가 되풀이해 읽지 않게 감춘다 */
    const step = (t: string): ((done: number) => void) => {
      const part = h('span', { 'aria-hidden': 'true', translate: 'no' });
      return (done) => {
        if (!alive()) return;
        part.textContent = `${fmtInt(Math.floor(done * 100))}%`;
        if (!part.isConnected) told.replaceChildren(h('span', {}, t), ' ', part, ' ', quit);
      };
    };
    const pathing = step('3D 모형을 피해 갈 길을 셈하는 중입니다.');
    const quit = button('그만두기', 'btn small');
    quit.addEventListener('click', () => {
      job?.abort();
      model.halt();
      told.textContent = '그만두었습니다. 값을 고치면 다시 짓습니다.';
    });
    for (const [k, p] of spec.parts.entries()) {
      if (p.solid) {
        const ask = solidAsk(spec, k);
        if (!ask) continue;
        pathing(0);
        const made = await model.rough(ask, pathing);
        if (!made || !alive()) return null;
        p.solid.made = made;
      } else if (p.scan) {
        // 662차: 다듬는 길은 앞의 가공들이 깎은 데를 본다. 그것들을 지을 수 없으면 까닭은 아래에서 함께 나온다
        const before = k ? await sliced(makeCraft({ ...spec, parts: spec.parts.slice(0, k) }), alive) : ({ ok: true, cuts: [] } as const);
        if (!before || !alive()) return null;
        const ask = before.ok ? scanAsk(spec, k, before.cuts) : null;
        if (!ask) continue;
        pathing(0);
        const made = await model.scan(ask, JSON.stringify([spec.stock, spec.origin, spec.parts.slice(0, k)], (key, q: unknown) => (key === 'made' ? undefined : q)), pathing);
        if (!made || !alive()) return null;
        p.scan.made = made;
      }
    }
    if (k3 >= 0) told.textContent = '짓는 중입니다.';
    const got = await sliced(makeCraft(spec), alive);
    if (!got || !alive()) return null;
    if (!got.ok) return { ...x, whys: got.whys };
    x.cuts = got.cuts;
    if (head.dialect !== 'siemens' && head.dialect !== 'heidenhain' && spec.parts.some((p) => !/^\d+$/.test(p.tool.call))) {
      told.replaceChildren();
      out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '이 컨트롤러에서는 공구를 번호로 부릅니다. 공구 번호를 넣으십시오.')));
      return null;
    }
    const made = writeCraft(spec, got.cuts, head);
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const now = (await client.open(nameOf(head), new TextEncoder().encode(made.text).buffer as ArrayBuffer, optsOf(x)).finally(() => client.dispose())).nc ?? null;
    if (!alive()) return null;
    x.now = now;
    x.seen = now ? await sliced(checkCraft(spec, got.cuts, made, head, now as unknown as CraftDoc, from), alive) : { ok: false, fault: 'read', part: -1, line: -1 };
    if (!x.seen || !alive()) return null;
    for (const q of x.seen.ok ? holes : []) {
      const at = q.ops.map((o) => made.blocks.find((b) => spec.parts[b.part] === o.part)!);
      const seen = await sliced(seeHoles(q.job, q.ops, at.map((b) => [b.from, b.to] as const), spec.safe, now as unknown as HoleDoc), alive);
      if (!seen || !alive()) return null;
      if (seen.ok) q.seen = seen.sets;
      else q.fault = seen;
    }
    if (x.seen.ok && k3 >= 0) {
      const seen = await model.see(spec, got.cuts, made, now as unknown as CraftDoc, x.seen.grid, step('지은 글을 3D 모형과 견주는 중입니다.'));
      if (!seen || !alive()) return null;
      const at = seen.ok || seen.move < 0 ? undefined : made.blocks.find((b) => now!.moves.line[seen.move]! < b.to);
      x.solid = { part: at?.part ?? k3, seen };
      told.textContent = '짓는 중입니다.';
    }
    if (x.seen.ok && holes.every((q) => !q.fault) && (k3 < 0 || x.solid?.seen?.ok)) x.made = made;
    const parted = await sliced(partedBy(spec, got.cuts), alive);
    if (!parted || !alive()) return null;
    x.parted = parted;
    return x;
  }
  /** 654차: 두 물림. 앞면의 글을 지어 깎고, 부품을 뒤집은 자리에서 뒷면의 글을 지어, 둘을 이어 깎은 것이 넣은 모양과 같아야 낸다 */
  async function runFlip(head: CraftHead, signal: AbortSignal, alive: () => boolean): Promise<void> {
    const no = (whys: readonly FlipWhy[], seen = false): null => refuse(seen ? '두 글을 이어 보니 맞지 않아 내지 않습니다.' : '이 값으로는 짓지 않습니다.', flipWhyRows(whys, len, (setup, k) => partName(Number(cardNo(setup === 2 ? { job: { parts: asked } } : { job: spec }, k)) - 1, setup)));
    let asked: CraftPart[] = [];
    const front = spread('parts', v().bottom!);
    if (!front) return;
    const spec = jobOf(front);
    const ask = flip!.ask();
    const got = planFlip({ ...ask, first: spec });
    if (!got.ok) {
      no(got.whys);
      return;
    }
    const { plan } = got;
    const behind = spread('next', plan.stock.stock.bottom);
    if (!behind) return;
    asked = partsOf('next', behind, plan.stock.stock.bottom);
    const next = turnJob(plan, asked);
    if (!next.ok) {
      no(next.whys);
      return;
    }
    showTools(spec, next.job);
    // 구멍 묶음도 뒤집힌 자리의 것으로: 다시 읽은 글을 그 자리에서 잰다
    for (const q of behind) {
      q.job = { ...q.job, sets: q.job.sets.map((s) => ({ ...s, spots: s.spots.map(([x, y]) => flipped(plan, x, y)) })) };
      q.ops = q.ops.map((o) => ({ ...o, part: next.job.parts[asked.indexOf(o.part)]! }));
    }
    const say = flipHead(ask, v().origin);
    /** 그 물림의 조: 무는 두 옆의 자리는 seeHold가 본 것이다 */
    const jaws = (n: 1 | 2, low: number, sides: HoldFacts['sides']) => (ask.hold[n].way === 'none' ? null : ({ axis: ask.hold[n].way === 'x' ? 0 : 1, sides: sides ?? [0, 0], top: low + ask.hold[n].grip } as const));
    const note = (n: 1 | 2, j: CraftJob): string[] => holdHead(j, hold.ask(n, jaws(n, j.stock.bottom, null)));
    const one = await make(spec, { ...head, say: say[1], note: note(1, spec) }, front, signal, alive, 1);
    if (!one) return;
    if (!one.made || !one.seen?.ok) return paint(one);
    // 첫 물림에서 바닥까지 잘라 낸 데는 둘째 물림에 없다: 트인 끝이 빠져나갈 자리를 거기서 본다
    next.job.gone = goneOf(plan, { job: one.job, cuts: one.cuts! });
    const from = leftOver(plan, one.seen.grid, next.job);
    const two = await make(next.job, { ...head, say: say[2], note: note(2, next.job) }, behind, signal, alive, 2, from);
    if (!two) return;
    if (!two.made || !two.seen?.ok) return paint(two);
    const hold1 = await sliced(seeHold(plan, 1, one.job, one.cuts!, null), alive);
    const hold2 = hold1 && (await sliced(seeHold(plan, 2, two.job, two.cuts!, one.seen.grid), alive));
    const seen = hold2 && (await sliced(seeFlip(plan, { job: one.job, cuts: one.cuts!, grid: one.seen.grid }, asked, { job: two.job, cuts: two.cuts!, grid: two.seen.grid }), alive));
    if (!hold1 || !hold2 || !seen || !alive()) return;
    if (!hold1.ok || !hold2.ok || !seen.ok) {
      no([hold1, hold2, seen].flatMap((q) => (q.ok ? [] : q.whys)), hold1.ok && hold2.ok);
      return;
    }
    if (!(await held1(one, hold.ask(1, jaws(1, one.job.stock.bottom, hold1.facts.sides)), null, alive)) || !(await held1(two, hold.ask(2, jaws(2, two.job.stock.bottom, hold2.facts.sides)), from, alive))) return;
    if (!one.made || !two.made) return paint(one.made ? two : one);
    paintFlip(one, two, plan, { 1: hold1.facts, 2: hold2.facts }, seen.facts);
  }

  // ───────────────────────── 답 ─────────────────────────

  const rowsOf = (l: (Node | string)[][]): HTMLElement => h('ul', { class: 'rs-why' }, ...l.map((c) => h('li', {}, ...c)));
  const noteRow = (t: string | Mixed): (Node | string)[] => (typeof t === 'string' ? [h('span', {}, t)] : [mixSpan(t)]);
  /** 654차: 두 글과 물림마다의 세팅 */
  function paintFlip(one: Done, two: Done, plan: FlipPlan, hold: Record<1 | 2, HoldFacts>, facts: FlipFacts): void {
    told.textContent = '두 글을 다시 읽어 이어 깎아 보니 앞뒤가 모두 넣은 모양과 같습니다.';
    mades = [one, two];
    const no = (setup: 1 | 2, k: number): string => cardNo(setup === 1 ? one : two, k);
    const lines = flipLines({ plan, one: one.job, two: two.job, hold, clamps: { 1: one.hold!.ask.clamps.length, 2: two.hold!.ask.clamps.length }, len });
    const own = flipNotes(facts, len, no);
    const acts = (x: Done, setup: 1 | 2): HTMLElement => {
      const go = button(setup === 1 ? '첫 물림의 글을 새 문서로 열기' : '둘째 물림의 글을 새 문서로 열기', 'btn small');
      const keep = button(setup === 1 ? '첫 물림의 글 저장' : '둘째 물림의 글 저장', 'btn small');
      go.addEventListener('click', () => void enter(x));
      keep.addEventListener('click', () => saveDoc(x));
      return h('div', { class: 'share-actions' }, go, keep);
    };
    // 두 글에 함께 드는 말은 끝에 한 번, 나머지는 그 물림에
    const key = (t: string | Mixed): string => (typeof t === 'string' ? t : JSON.stringify(t));
    const [a, b] = [notes(one), notes(two)];
    const both = a.filter((t) => b.some((q) => key(q) === key(t)));
    const mine = (l: typeof a): typeof a => l.filter((t) => !both.some((q) => key(q) === key(t)));
    const alarms = flipAlarms(facts, len, no);
    setting = flipText(lines, [...alarms, ...own], uiText);
    const keepSheet = button('세팅 글 저장', 'btn small');
    keepSheet.addEventListener('click', () => withExport('세팅 글 저장', (x) => x.saveText(`craft${stamp ? `-${stamp.name}` : ''}-setup.txt`, '.txt', new TextEncoder().encode(setting), '두 물림의 세팅 글을 저장했습니다.')));
    const part = (x: Done, setup: 1 | 2): (Node | string)[] => [headLine(SETUP[setup]), acts(x, setup), ...order(x), rowsOf([...lines[setup].map((l) => l.map((t) => h('span', {}, t))), ...mine(setup === 1 ? a : b).map(noteRow)]), ...answers(x), ...more(x)];
    out.replaceChildren(...alarms.map((t) => h('p', { class: 'ud-error' }, h('b', {}, t))), flipFigure(plan, one.job, two.job), ...part(one, 1), ...part(two, 2), headLine('알아 둘 것'), h('div', { class: 'share-actions' }, keepSheet), rowsOf([...own, ...both].map(noteRow)));
  }
  /** 지은 길의 그림과 표들 */
  const answers = (x: Done): (Node | string)[] => [plan(x), table(x, (x.seen as Extract<CraftSeen, { ok: true }>).facts) ?? '', ...x.holes.flatMap((q) => [h('p', {}, h('b', {}, `${fmtInt(q.card + 1)}번 가공`), ' ', h('span', {}, '구멍마다 들어가는 공구의 차례와, 지은 글을 다시 읽어 잰 깊이입니다.')), holeTable(q.job, q.no, q.seen, u(), len)])];
  function paint(x: Done): void {
    done = x.made ? x : null;
    mades = x.made ? [x] : [];
    open.disabled = save.disabled = !x.made;
    told.textContent = x.made ? '다시 읽어 넣은 치수대로 깎이는 것을 확인했습니다.' : '';
    const list = (...l: (Node | string)[][]): HTMLElement => rowsOf(l);
    const of = (k: number): (Node | string)[] => (k < 0 ? (x.setup ? [h('b', {}, SETUP[x.setup]), ': '] : []) : [partName(Number(x.job.parts[k]?.card ?? k), x.setup), ...opName(x, k), ': ']);
    if (x.whys.length) {
      const whole = new Set<Reason>(['solid-out', 'length', 'hole-out', 'many', 'left', 'edge-left', 'letter-odd', 'letter-later']);
      return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '이 값으로는 짓지 않습니다.')), list(...x.whys.map((w) => [...of(w.part), h('span', {}, REASON[w.text](w.at.map((q, i) => (whole.has(w.text) && !i ? fmtInt(q) : len(q))), x.head.dialect === 'grbl'))])));
    }
    if (x.seen && !x.seen.ok) return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '새 프로그램을 내지 않습니다.')), list([...of(x.seen.part), h('span', {}, FAULT[x.seen.fault]), ...(x.seen.text ? [' ', h('span', {}, x.seen.text)] : [])]));
    if (x.solid?.seen && !x.solid.seen.ok) return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '새 프로그램을 내지 않습니다.')), list([...of(x.solid.part), h('span', {}, solidFault(x.solid.seen, len))]));
    for (const { fault: q, card, no } of x.holes) if (q) return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, '새 프로그램을 내지 않습니다.')), list([partName(card, x.setup), ': ', ...(q.set < 0 ? [] : [h('span', {}, `${fmtInt(no[q.set]! + 1)}번 묶음`), ', ']), h('span', { translate: 'no' }, `X${len(q.at[0]!)} Y${len(q.at[1]!)}`), ' — ', h('span', {}, HOLE_FAULT[q.fault])]));
    if (x.hold && !x.made && x.seen?.ok) {
      const { ask, seen: q } = x.hold;
      return out.replaceChildren(h('p', { class: 'ud-error' }, h('b', {}, q.loose ? '이 값으로는 짓지 않습니다.' : q.hits.length || q.low ? '공구가 물린 것에 닿아 내지 않습니다.' : '공구의 자루나 홀더가 소재에 닿아 내지 않습니다.')), list(...holdWhyRows(q, x.job, ask, of, toolName(x.job), len).map((r) => [...((q.low || q.loose) && x.setup ? of(-1) : []), ...r])), plan(x));
    }
    if (!x.made || !x.seen?.ok) return;
    out.replaceChildren(...order(x), headLine('새 프로그램'), ...answers(x), ...(x.solid?.seen?.ok ? [headLine('3D 모형에 견줘 남은 살'), ...(x.solid.seen.rest ? solidAnswer(x.job, x.job.parts[x.solid.part]!, x.solid.seen.rest, u(), len) : scanAnswer(x.job, x.solid.seen.scan!, (k) => cardNo(x, k), u(), len))] : []), headLine('알아 둘 것'), rowsOf(notes(x).map(noteRow)), ...more(x));
  }
  /** 가공이 화면의 몇째 칸에서 나왔나 */
  const cardNo = (x: { job: { parts: readonly CraftPart[] } }, k: number): string => fmtInt((x.job.parts[k]?.card ?? k) + 1);
  /** 구멍 묶음에서 나온 가공이면 어느 공구의 것인지 */
  const opName = (x: Done, k: number): (Node | string)[] => ((o) => (o ? [' (', h('span', {}, ROLE[o.role]), ' ', h('span', { translate: 'no' }, `⌀${len(o.part.tool.dia)}`), ')'] : []))(x.holes.flatMap((q) => q.ops).find((o) => o.part === x.job.parts[k]));
  /** 떨어진 것에 닿는 차례와 없어지는 윗면: 짓기를 막지는 않지만 무엇보다 먼저 말한다 */
  function order(x: Done): HTMLElement[] {
    const red = (t: string): HTMLElement => h('p', { class: 'ud-error' }, h('b', {}, t));
    return [
      ...(x.hold ? holdAlarms(x.hold.seen, x.hold.ask, len).map(red) : []),
      ...x.parted.flatMap(({ part, what, after, tab }) => {
        if (!after.length) return [];
        const [a, b] = [cardNo(x, part), [...new Set(after.map((k) => cardNo(x, k)))].join(' · ')];
        if (what === 'isle') return [red(`${a}번 가공이 남긴 섬을 떼어 낸 뒤에 ${b}번 가공이 그 섬에 닿습니다. 떨어진 섬은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기십시오.`)];
        if (what === 'slug') return [red(`${a}번 가공이 가운데의 조각을 잘라 낸 뒤에 ${b}번 가공이 그 조각에 닿습니다. 떨어진 조각은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기거나 붙임살을 두십시오.`)];
        if (what === 'piece') return [red(`${a}번 가공이 소재를 갈라 조각을 떼어 낸 뒤에 ${b}번 가공이 더 깎습니다. 어느 쪽이 떨어지는지 앱은 모릅니다. 떨어진 조각은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기십시오.`)];
        return [red(tab ? `${a}번 가공이 부품을 잘라 낸 뒤에 ${b}번 가공이 더 깎습니다. 떨어진 부품은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기거나 붙임살을 두십시오.` : `${a}번 가공이 부품을 잘라 낸 뒤에 ${b}번 가공이 더 깎습니다. 떨어진 부품은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기십시오.`)];
      }),
      // 구멍의 깊이는 넣은 윗면에서 잰다: 앞의 가공이 그보다 낮게 깎았으면 그만큼 얕다
      ...x.holes.flatMap((q) => {
        const low = x.cuts!.reduce((z, c) => (x.job.parts[c.part]!.card === q.card ? Math.min(z, c.level!) : z), Infinity);
        return low < q.job.top - 1e-9 ? [red(`${fmtInt(q.card + 1)}번 가공에 넣은 구멍의 윗면(Z${len(q.job.top)})이 앞의 가공이 깎은 높이(Z${len(low)})보다 높습니다. 구멍이 도면보다 ${len(q.job.top - low)} 얕아집니다. 다 깎은 윗면의 Z를 넣으십시오.`)] : [];
      }),
      ...x.cuts!.flatMap((c) => (x.job.parts[c.part]!.kind === 'edge' && c.draw!.thin!.length ? [red(`${cardNo(x, c.part)}번 가공에서 모따기의 폭에 견줘 벽이 얇아 윗면이 남지 않고 낮아지는 데가 있습니다(벽의 두께): ${spots(c.draw!.thin!.map((q) => [q, q.t]))}`)] : [])),
    ];
  }
  /** 650차: 도면의 귀에 살이 남았으면 그것을 마저 깎는 프로그램으로 잇는다 */
  function more(x: Done): HTMLElement[] {
    const parts = restParts(x.job, x.cuts!);
    const held = x.cuts!.some((c) => c.draw?.left.length && x.job.parts[c.part]!.draw!.tabs);
    if (!parts.length) return held ? [h('p', { class: 'ce-note' }, '붙임살을 둔 가공에 남은 귀는 이어 깎지 않습니다. 붙임살까지 깎기 때문입니다.')] : [];
    const b = button('남은 귀를 작은 공구로 이어 깎기', 'btn small');
    b.addEventListener('click', () => void enter(x, true));
    return [h('p', {}, h('span', {}, '공구가 들어가지 못한 귀와 좁은 목이 남은 가공의 번호'), ': ', numbersText(parts.map((k) => (x.job.parts[k]!.card ?? k) + 1)), '. ', h('span', {}, '새 문서를 열고 그 살만 깎는 프로그램을 짓습니다. 도면의 선을 윤곽으로 쓰므로 귀의 모양을 묻지 않습니다.')), h('div', { class: 'share-actions' }, b)];
  }
  const some = (l: readonly string[]): string => l.slice(0, 6).join(', ') + (l.length > 6 ? ' …' : '');
  const spot = (q: { x: number; y: number }): string => `X${len(q.x)} Y${len(q.y)}`;
  /** 자리와 잰 값을 차례로 */
  const spots = (l: readonly (readonly [{ x: number; y: number }, number])[]): string => some(l.map(([q, v]) => `${spot(q)} (${len(v)})`));
  function notes(x: Done): (string | Mixed)[] {
    const { job: j, head: hd, made, now } = x;
    const time = now ? now.stats.time - now.stats.toolChangeTime : 0;
    const lift = hd.dialect === 'heidenhain' ? 'L Z+0 R0 FMAX M91' : hd.dialect === 'siemens' ? 'SUPA G0 Z0 D0' : hd.dialect === 'linuxcnc' ? 'G53 G0 Z0.' : 'G91 G28 Z0.';
    const deep = j.parts.flatMap((p, k) => { if (x.holes.some((q) => q.card === p.card)) return []; const z = lowOf(p, x.cuts!.find((c) => c.part === k)); return z < j.stock.bottom - 1e-9 ? [`${cardNo(x, k)}번 가공은 소재의 바닥보다 ${len(j.stock.bottom - z)} 아래로 내려갑니다. 밑에 버릴 판이나 빈 자리가 있는지 확인하십시오.`] : []; });
    // 바깥 둘레를 끝까지 자르면 부품이 떨어진다
    const loose = x.parted.flatMap((q) => {
      const n = cardNo(x, q.part);
      return q.what === 'part' ? [`${n}번 가공은 부품을 소재에서 잘라 냅니다. 부품을 따로 잡아 두었는지 확인하십시오.`] : q.what === 'isle' ? [`${n}번 가공은 남긴 섬을 소재에서 떼어 냅니다. 섬을 따로 잡아 두었는지 확인하십시오.`] : q.what === 'piece' ? [`${n}번 가공은 선을 따라 소재를 끝까지 가릅니다. 떨어지는 조각을 잡아 두었는지 확인하십시오.`] : [];
    });
    const lengths = new Map(j.parts.flatMap((p) => (/^\d+$/.test(p.tool.call) ? [[p.tool.h ?? Number(p.tool.call), Number(p.tool.call)] as const] : [])));
    /** 도면의 윤곽을 따라간 가공에서 알아 둘 것 */
    const traces = x.cuts!.flatMap((c): string[] => {
      const p = j.parts[c.part]!;
      if (x.holes.some((q) => q.card === p.card)) return [];
      const [n, d] = [cardNo(x, c.part), c.draw];
      if (p.kind === 'marks' && p.cycle !== 'spot') {
        const off = deckOf(x)[p.card!]!.loops.flatMap((id) => ((q) => (q?.circle && Math.abs(q.circle.r * 2 - p.tool.dia) > 0.005 / (j.mm ?? 1) ? [`${fmtInt(panel.at([id])[0]!)}(⌀${len(q.circle.r * 2)})`] : []))(panel.loop(id)));
        return off.length ? [`${n}번 가공의 공구는 ⌀${len(p.tool.dia)}인데 도면의 지름이 다른 구멍이 있습니다: ${some(off)}`] : [];
      }
      if (!d) return [];
      if (p.kind === 'line') {
        const { list, more } = p.draw!.line!;
        const end = more + p.tool.dia / 2;
        return [
          `${n}번 가공은 선을 따라 공구의 온 폭을 먹습니다.`,
          ...(list.every((q) => q.closed) ? [] : [end >= 0 ? `${n}번 가공의 홈은 선의 끝에서 공구의 반지름까지 ${len(end)} 더 나갑니다.` : `${n}번 가공의 홈은 선의 끝에서 공구의 반지름까지 ${len(-end)} 못 미쳐 멈춥니다.`]),
          ...(d.left.length ? [`${n}번 가공에서 공구가 들어가지 못해 살이 남는 데(두께): ${spots(d.left.map((q) => [q, q.t]))}`] : []),
          ...(d.thin!.length ? [`${n}번 가공의 홈과 홈 사이나 소재의 옆에 얇게 남는 살(두께): ${spots(d.thin!.map((q) => [q, q.t]))}`] : []),
        ];
      }
      if (p.kind === 'edge') {
        const e = p.draw!.edge!;
        const { deep: down } = coneAt(p.tool.cone!, e);
        return [
          `${n}번 가공의 모따기는 Z${len(c.top)}의 윗면에서 폭 ${len(e.wide)}, 깊이 ${len(down)}입니다. 공구의 끝은 Z${len(c.low!)}까지 내려갑니다.`,
          ...(c.layers > 1 ? [`${n}번 가공은 모따기를 ${fmtInt(c.layers)}층으로 나눠 깎습니다. 층마다 날에 수직으로 먹는 두께(다시 읽어 잰 것): ${some((x.seen as Extract<CraftSeen, { ok: true }>).facts.find((q) => q.part === c.part)!.bites!.map(len))}`] : []),
          ...((alone) => (alone.length ? [`${n}번 가공에서 앞 공구가 한 번도 닿지 못해 모따기할 모서리가 없는 윤곽의 자리: ${some(alone.map((q) => `X${len(q.x)} Y${len(q.y)}`))}. 작은 공구로 둘레를 먼저 깎으면 낼 수 있습니다.`] : []))(d.left.filter((q) => q.alone)),
          ...((l) => (l.length ? [`${n}번 가공의 모따기가 좁아지거나 끊기는 안쪽 귀와 좁은 목(모자란 폭): ${spots(l.map((q) => [q, q.t]))}`] : []))(d.left.filter((q) => !q.alone)),
          ...(e.done ? [`${n}번 가공은 공구가 다니는 데가 Z${len(e.done.floor)}까지 비어 있고, 안쪽 귀가 지름 ${len(e.done.prior)}의 공구로 깎여 있다고 보고 지었습니다. 살이 남아 있으면 공구의 끝이 박힙니다.`] : []),
        ];
      }
      const cut = p.floor + p.under <= j.stock.bottom + 1e-9;
      // 지은 글을 다시 읽어 잰 것
      const ridge = (x.seen as Extract<CraftSeen, { ok: true }>).facts.find((q) => q.part === c.part)?.tab;
      const s = stockShape(j);
      const out = p.kind === 'cavity' ? p.draw!.loops.map(boxOf).reduce((q, b) => Math.max(q, s.x - s.hx - b[0], s.y - s.hy - b[1], b[2] - s.x - s.hx, b[3] - s.y - s.hy), 0) : 0;
      return [
        ...(d.left.length ? [`${n}번 가공에서 공구가 들어가지 못해 살이 남는 데(두께): ${spots(d.left.map((q) => [q, q.t]))}`] : []),
        ...(d.wide.length ? [`${n}번 가공은 뾰족한 귀나 좁아지는 데에서 넣은 폭보다 넓게 먹습니다(폭): ${spots(d.wide.map((q) => [q, q.w]))}`] : []),
        ...(p.draw!.whole ? [] : [`${n}번 가공은 둘레를 따라 공구의 온 폭을 먹습니다.`]),
        ...(d.dives > 1 ? [`${n}번 가공은 층마다 ${fmtInt(d.dives)}곳에서 따로 내려갑니다.`] : []),
        ...(ridge ? [`${n}번 가공은 붙임살 ${fmtInt(d.tabs.length)}곳을 두께 ${len(ridge[1] - ridge[0])}(Z${len(ridge[0])} ~ Z${len(ridge[1])})로 남깁니다. 떼어 낸 자리를 다듬으십시오.`] : p.kind === 'cavity' && !p.draw!.whole && cut ? [`${n}번 가공은 가운데의 조각을 잘라 냅니다. 조각이 날에 걸려 튀지 않게 잡아 두었는지 확인하십시오.`] : []),
        ...(out > 1e-6 ? [`${n}번 가공의 윤곽이 소재 밖으로 ${len(out)} 나갑니다. 도면의 원점을 확인하십시오.`] : []),
      ];
    });
    return [
      ...(x.setup === 2 ? ['둘째 물림의 글을 새 문서로 열면 깎기 탭은 깎지 않은 소재에서 시작합니다. 첫 물림에서 깎은 데도 살로 보입니다.'] : []),
      '걸린 것이 없다는 것은 넣은 값으로 본 데까지의 답이고, 안전하다는 뜻이 아닙니다. 처음 돌릴 때는 급속을 낮추고 한 블록씩 확인하십시오.',
      ...(x.setup === 2 ? ['첫 물림에서 잘라 낸 데도 소재로 보고 길을 지었으므로, 빈 데를 지나는 길이 있을 수 있습니다. 홈의 트인 끝이 빠져나갈 자리와 조가 무는 자리, 자루와 홀더가 닿는 살은 첫 물림이 남긴 모양에서 봤습니다.'] : []),
      ...(x.hold ? holdNotes(x.hold.seen, x.hold.ask, (k) => cardNo(x, k), toolName(j), len) : []),
      ...(j.parts.some((p) => (opens(p.kind) && !x.holes.some((q) => q.card === p.card)) || (p.kind === 'cavity' && p.draw!.whole)) ? [x.cuts!.some((c) => c.draw?.wide.length) ? '포켓을 여는 첫 바퀴는 공구의 온 폭을 먹습니다.' : '포켓을 여는 가운데의 첫 바퀴는 공구의 온 폭을 먹습니다. 그 뒤로는 귀에서도 넣은 폭을 넘지 않습니다.'] : []),
      ...(j.parts.some((p) => (opens(p.kind) || drawn(p.kind) || p.kind === 'line' || (p.kind === 'slot' && !p.slot!.open.some((q) => q))) && p.enter === 'plunge') ? ['곧게 내려가는 가공이 있습니다. 가운데에 날이 있는 공구만 이렇게 내려갈 수 있습니다.'] : []),
      ...traces,
      ...x.cuts!.flatMap((c) => (c.thread ? threadNotes(cardNo(x, c.part), j.parts[c.part]!, c, (x.seen as Extract<CraftSeen, { ok: true }>).facts.find((q) => q.part === c.part)!.thread!, len) : [])),
      ...x.cuts!.flatMap((c) => (c.slot ? slotNotes(cardNo(x, c.part), j.parts[c.part]!, c, (x.seen as Extract<CraftSeen, { ok: true }>).facts.find((q) => q.part === c.part)!, j.parts[c.part]!.kind === 'slot' && j.parts.some((q) => q.kind === 'tee' && q.card === j.parts[c.part]!.card), j.mm ?? 1, len) : [])),
      ...slotGaps(j.parts, (k) => cardNo(x, k), len),
      ...(x.solid?.seen?.ok
        ? [
            ...(j.parts[x.solid.part]!.solid ? solidNotes(cardNo(x, x.solid.part), j, j.parts[x.solid.part]!, x.solid.seen.rest, len) : []),
            ...(x.solid.seen.scan ? scanNotes(j, x.solid.seen.scan, (k) => cardNo(x, k), len) : []),
            ...modelNotes(j.parts[x.solid.part]!, model.facts, model.seat()!.scale, len),
          ]
        : []),
      ...x.cuts!.flatMap((c) => (c.letter ? letterNotes(cardNo(x, c.part), j.parts[c.part]!, c, j.stock.bottom, hd.inch, len) : [])),
      ...x.holes.flatMap((q) => holeNotes(q.job, q.no, deckOf(x)[q.card]!.holes!, q.seen, hd.dialect, len, x.setup)),
      ...deep,
      ...loose,
      ...(time > 0 ? [[`예상 시간 ${formatDuration(time)}(공구를 바꾸는 시간은 빼고)`] as Mixed] : []),
      ...(hd.dialect === 'grbl' ? ['GRBL은 공구를 부르지 않습니다. 공구를 꽂고 그 끝으로 Z 원점을 맞춘 뒤 돌리십시오.'] : [`공구를 기계 끝까지 올리는 줄로 「${lift}」을(를) 넣었습니다. 이 기계에서 그대로 올라가는지 확인하십시오.`]),
      ...(['fanuc', 'haas', 'linuxcnc', 'mach3'].includes(hd.dialect) ? [...lengths].map(([a, t]) => `공구 길이 보정 H${fmtInt(a)}에 T${fmtInt(t)}의 길이를 재서 넣으십시오.`) : []),
      ...(hd.dialect === 'heidenhain' ? ['작업 원점은 기계에 켜져 있는 프리셋을 씁니다.'] : hd.wcs ? [] : ['작업 좌표계를 적지 않았습니다. 기계에 켜져 있는 원점으로 깎습니다.']),
      ...(['fanuc', 'haas', 'mach3'].includes(hd.dialect) ? ['프로그램 번호(O)는 넣지 않았습니다. 기계에 넣을 때 쓰지 않는 번호를 붙이십시오.'] : []),
      ...(made!.changes > 1 ? [`공구를 ${fmtInt(made!.changes)}번 부릅니다. 이어지는 가공의 공구가 같으면 갈지 않습니다.`] : []),
    ];
  }
  /** 가공마다: 넣은 것과, 지은 글을 다시 읽어 잰 것 */
  function table(x: Done, facts: readonly CraftFact[]): HTMLElement | null {
    const cell = (t: string): HTMLElement => h('td', { class: 'num', translate: 'no' }, t);
    const size = (p: CraftPart): string => (p.solid || p.scan ? ((d) => [0, 1, 2].map((k) => len(d.max[k]! - d.min[k]!)).join(' × '))((p.solid ?? p.scan)!) : p.slot ? `${len(p.slot.line.reduce((q, e) => q + lengthOf(e), 0))} × ${len(slotWidth(p.slot, p.tool.dia))}` : p.letter ? letterShown(p.letter.spots.map((q) => q.text)) : p.kind === 'thread' ? `${p.tool.name} ⌀${len(p.thread!.root)}` : p.kind === 'face' ? `${len(x.job.stock.x)} × ${len(x.job.stock.y)}` : p.kind === 'round' || p.kind === 'disc' ? `⌀${len(p.w)}` : p.kind === 'line' ? len(p.draw!.line!.list.reduce((s, l) => l.edges.reduce((q, e) => q + lengthOf(e), s), 0)) : p.kind === 'edge' ? `${len(p.draw!.edge!.wide)} × ${len(coneAt(p.tool.cone!, p.draw!.edge!).deep)}` : drawn(p.kind) ? ((b) => `${len(b[2] - b[0])} × ${len(b[3] - b[1])}`)(boxOf(p.draw!.loops.flat())) : p.kind === 'pocket' || p.kind === 'boss' ? `${len(p.w)} × ${len(p.l)}` : `${fmtInt(x.cuts!.find((c) => x.job.parts[c.part] === p)!.holes.length)} × ⌀${len(p.tool.dia)}`);
    const seen = (p: CraftPart, q: CraftFact): string => (p.solid || p.scan ? '—' : p.slot ? `${len(q.size[0])} × ${len(q.size[1])}` : p.letter ? letterSaid(q) : p.kind === 'thread' ? `⌀${len(q.size[0])}${q.thread!.gauge === undefined ? '' : ` → ⌀${len(q.thread!.gauge)}`} P${len(q.size[1])}` : drills(p.kind) ? `${fmtInt(q.size[0])} × ⌀${len(q.size[1])}` : p.kind === 'round' || p.kind === 'disc' ? `⌀${len(q.size[0])}` : p.kind === 'line' ? len(q.size[0]) : `${len(q.size[0])} × ${len(q.size[1])}`);
    const rows = facts.flatMap((q, i) => {
      const p = x.job.parts[q.part]!;
      const c = x.cuts![i]!;
      // 구멍 묶음은 묶음마다의 표로 따로 보인다
      return x.holes.some((o) => o.card === p.card) ? [] : h('tr', {}, cell(cardNo(x, q.part)), h('td', {}, kindName(p)), cell(size(p)), cell(seen(p, q)), cell(`Z${len(q.floor)}`), cell(p.scan ? '—' : drills(p.kind) ? (p.cycle === 'peck' ? len(p.q) : '—') : `${fmtInt(c.layers)} × ${len(c.deep)}`), cell(drills(p.kind) ? '—' : len(c.over)), cell(drills(p.kind) || p.kind === 'face' || p.kind === 'thread' || p.letter || p.solid || p.scan || (p.kind === 'line' && !p.draw!.line!.side) ? '—' : len(Math.max(0, q.thick))));
    });
    if (!rows.length) return null;
    return h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '가공마다 넣은 치수와 다시 읽어 잰 치수' }, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '번호'), h('th', {}, '가공'), h('th', { class: 'num' }, `넣은 치수(${u()})`), h('th', { class: 'num' }, `다시 읽어 잰 치수(${u()})`), h('th', { class: 'num' }, '바닥'), h('th', { class: 'num' }, '층 × 깊이'), h('th', { class: 'num' }, '옆으로 가장 많이 먹는 폭'), h('th', { class: 'num' }, '옆에 남은 살(가장 두꺼운 데)'))), h('tbody', {}, ...rows)));
  }
  /** 위에서 본 그림: 소재 · 넣은 모양 · 지은 길 · 가공의 번호 */
  function plan(x: Done): HTMLElement {
    const svg = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, q] of Object.entries(at)) el.setAttribute(k, String(q));
      el.append(...c);
      return el;
    };
    const s = stockShape(x.job);
    const box = [s.x - s.hx, -s.y - s.hy, s.x + s.hx, -s.y + s.hy];
    const at = (a: number, b: number): string => {
      [box[0], box[1], box[2], box[3]] = [Math.min(box[0]!, a), Math.min(box[1]!, -b), Math.max(box[2]!, a), Math.max(box[3]!, -b)];
      return `${a.toFixed(4)} ${(-b).toFixed(4)}`;
    };
    const along = (e: Edge): string => (e.r ? Array.from({ length: 12 }, (_, k) => `L${at(...(pointAt(e, (k + 1) / 12) as [number, number]))}`).join('') : `L${at(e.bx, e.by)}`);
    const shape = (p: CraftPart): string => {
      const q = shapeOf(p);
      const [c, w] = [Math.cos(q.turn), Math.sin(q.turn)];
      const l = ring(q.hx, q.hy, q.r, 0).map((e): Edge => {
        const [ax, ay, bx, by, cx, cy] = [e.ax, e.ay, e.bx, e.by, e.cx, e.cy];
        const m = (a: number, b: number): [number, number] => [q.x + a * c - b * w, q.y + a * w + b * c];
        const [[a0, a1], [b0, b1], [c0, c1]] = [m(ax, ay), m(bx, by), m(cx, cy)];
        return e.r ? arcEdge(c0, c1, e.r, e.a0 + q.turn, e.sweep) : { ...e, ax: a0, ay: a1, bx: b0, by: b1 };
      });
      return `M${at(l[0]!.ax, l[0]!.ay)}${l.map(along).join('')}Z`;
    };
    let [walls, road] = [`M${at(s.x - s.hx, s.y - s.hy)}L${at(s.x + s.hx, s.y - s.hy)}L${at(s.x + s.hx, s.y + s.hy)}L${at(s.x - s.hx, s.y + s.hy)}Z`, ''];
    const marks: { x: number; y: number; k: number }[] = [];
    const dot = (a: number, b: number, r: number): string => `M${at(a - r, b)}A${r} ${r} 0 1 0 ${(a + r).toFixed(4)} ${(-b).toFixed(4)}A${r} ${r} 0 1 0 ${(a - r).toFixed(4)} ${(-b).toFixed(4)}`;
    const named = new Set<number>();
    for (const c of x.cuts!) {
      const p = x.job.parts[c.part]!;
      const set = x.holes.some((q) => q.card === p.card);
      // 센터의 지름은 자국의 지름이 아니다
      if (set && p.cycle === 'spot') continue;
      if (p.thread) {
        // 밑구멍이나 기둥, 골의 지름과 첫 자리에서 공구의 가운데가 가는 길
        for (const [a, b] of threadSpots(p)) walls += dot(a, b, p.thread.bare / 2) + dot(a, b, p.thread.root / 2);
        let [u, w, on] = [c.x, c.y, false];
        for (const q of c.steps) {
          if (!q.arc && on) break;
          if (q.arc) {
            if (!on) road += `M${at(u, w)}`;
            road += along(arcEdge(q.arc.cx, q.arc.cy, Math.hypot(u - q.arc.cx, w - q.arc.cy), Math.atan2(w - q.arc.cy, u - q.arc.cx), q.arc.sweep));
            on = true;
          }
          [u, w] = [q.x, q.y];
        }
        const [a, b] = threadSpots(p)[0]!;
        // 밑구멍을 판 가공의 번호는 가운데에 있다
        if (!named.has(p.card!)) marks.push({ x: a + (p.thread.side === 'in' ? p.thread.root * 0.3 : 0), y: b, k: p.card! + 1 });
        named.add(p.card!);
        continue;
      }
      if (c.letter) {
        // 글자는 획만 그리고, 번호는 글로 읽히지 않게 글의 왼쪽 위에 떼어 둔다
        let end: Edge | null = null;
        for (const e of c.letter.lines) {
          // 점은 작은 십자로
          const d = p.letter!.high * 0.05;
          if (!lengthOf(e)) road += `M${at(e.ax - d, e.ay)}L${at(e.ax + d, e.ay)}M${at(e.ax, e.ay - d)}L${at(e.ax, e.ay + d)}`;
          else road += (!end || end.bx !== e.ax || end.by !== e.ay ? `M${at(e.ax, e.ay)}` : '') + along(e);
          end = e;
        }
        const b = boxOf(c.letter.lines);
        marks.push({ x: b[0], y: b[3] + p.letter!.high * 0.3 + Math.max(s.hx, s.hy) * 0.06, k: p.card! + 1 });
        continue;
      }
      if (p.scan) {
        // 662차: 다듬는 줄들. 높이는 위에서 보이지 않으므로 꺾이는 데만 잇는다
        const [a, b] = [p.scan.min, p.scan.max];
        walls += `M${at(a[0]!, a[1]!)}L${at(b[0]!, a[1]!)}L${at(b[0]!, b[1]!)}L${at(a[0]!, b[1]!)}Z`;
        let was: { x: number; y: number } | null = null;
        for (const [n, q] of c.steps.entries()) {
          const next = c.steps[n + 1];
          const straight = was && next?.how && Math.abs((q.x - was.x) * (next.y - was.y) - (q.y - was.y) * (next.x - was.x)) < 1e-9 * (1 + Math.abs(q.x) + Math.abs(q.y));
          if (q.how && straight) continue;
          road += `${was && q.how ? 'L' : 'M'}${at(q.x, q.y)}`;
          was = q;
        }
        if (!named.has(p.card!)) marks.push({ x: a[0]! + (b[0]! - a[0]!) * 0.25, y: a[1]! + (b[1]! - a[1]!) * 0.25, k: p.card! + 1 });
        named.add(p.card!);
        continue;
      }
      if (p.solid) {
        // 661차: 모형을 담는 네모와 첫 층의 길만. 남은 살의 그림은 따로 있다
        const [a, b] = [p.solid.min, p.solid.max];
        walls += `M${at(a[0]!, a[1]!)}L${at(b[0]!, a[1]!)}L${at(b[0]!, b[1]!)}L${at(a[0]!, b[1]!)}Z`;
        let on = false;
        for (const q of c.steps) {
          if (q.z < c.solid!.levels[0]! - 1e-9) break;
          road += `${on && q.how ? 'L' : 'M'}${at(q.x, q.y)}`;
          on = true;
        }
        marks.push({ x: (a[0]! + b[0]!) / 2, y: (a[1]! + b[1]!) / 2, k: p.card! + 1 });
        continue;
      }
      if (c.slot) for (const l of slotRims(p.slot!, c.slot.rim)) walls += `M${at(l[0]!.ax, l[0]!.ay)}${l.map(along).join('')}Z`;
      else if (c.holes.length) for (const [a, b] of c.holes) walls += dot(a, b, p.tool.dia / 2);
      else if (p.kind === 'line') for (const { edges: l } of p.draw!.line!.list) walls += `M${at(l[0]!.ax, l[0]!.ay)}${l.map(along).join('')}`;
      else if (drawn(p.kind) || p.kind === 'edge') for (const l of [...p.draw!.loops, ...p.draw!.islands]) walls += `M${at(l[0]!.ax, l[0]!.ay)}${l.map(along).join('')}Z`;
      else if (p.kind !== 'face') walls += shape(p);
      let [px, py] = [c.x, c.y];
      if (c.draw || c.slot) {
        // 도면의 윤곽은 마지막 층의 것만: 붙임살에서 끊긴 데가 보인다
        let on = false;
        for (const q of c.steps) {
          const low = q.how === 2 && q.z <= lowOf(p, c) + 1e-9;
          if (low && !on) road += `M${at(px, py)}`;
          if (low) road += q.arc ? along(arcEdge(q.arc.cx, q.arc.cy, Math.hypot(px - q.arc.cx, py - q.arc.cy), Math.atan2(py - q.arc.cy, px - q.arc.cx), q.arc.sweep)) : `L${at(q.x, q.y)}`;
          on = low;
          [px, py] = [q.x, q.y];
        }
        if (c.slot) {
          // T홈의 목과 머리는 한 번만
          const { line } = p.slot!;
          const [u, w] = pointAt(line[Math.floor(line.length / 2)]!, 0.5);
          if (p.kind === 'slot') marks.push({ x: u, y: w, k: p.card! + 1 });
          continue;
        }
        if (p.kind === 'line') {
          const [u, w] = pointAt(c.draw!.wall[0]!, 0.5);
          marks.push({ x: u, y: w, k: p.card! + 1 });
          continue;
        }
        const b = boxOf([...p.draw!.loops, ...p.draw!.islands][0]!);
        // 모따기의 번호는 그 윤곽을 깎은 가공의 번호와 겹치지 않게 왼쪽 위에
        marks.push(p.kind === 'edge' ? { x: b[0] + (b[2] - b[0]) * 0.1, y: b[3] - (b[3] - b[1]) * 0.1, k: p.card! + 1 } : { x: (b[0] + b[2]) / 2, y: p.kind === 'outline' ? b[3] - (b[3] - b[1]) * 0.06 : c.y, k: p.card! + 1 });
        continue;
      }
      // 층마다 같은 길이라 첫 층의 것만
      road += c.steps.length ? `M${at(px, py)}` : '';
      const last = c.layers > 1 ? Math.ceil(c.steps.length / c.layers) + 1 : c.steps.length;
      for (const q of c.steps.slice(0, last)) {
        if (!q.how) road += `M${at(q.x, q.y)}`;
        else if (q.arc) road += along(arcEdge(q.arc.cx, q.arc.cy, Math.hypot(px - q.arc.cx, py - q.arc.cy), Math.atan2(py - q.arc.cy, px - q.arc.cx), q.arc.sweep));
        else road += `L${at(q.x, q.y)}`;
        [px, py] = [q.x, q.y];
      }
      if (set && named.has(p.card!)) continue;
      named.add(p.card!);
      // 바깥 둘레의 번호는 안에 든 다른 가공과 겹치지 않게 위쪽 테두리 안에
      const [mx, my] = c.holes[0] ?? (p.kind === 'face' ? [s.x - s.hx, s.y + s.hy] : [p.x, p.y + (p.kind === 'boss' ? p.l * 0.44 : p.kind === 'disc' ? p.w * 0.42 : 0)]);
      marks.push({ x: mx, y: my, k: p.card! + 1 });
    }
    // 659차: 물린 것. 크기를 넣지 않은 쪽은 그림의 끝까지
    const frames = x.hold ? holdFrames(x.hold.ask, x.job, Math.max(s.hx, s.hy) * 0.16) : [];
    const jaw = frames.map(({ box: [a, b, c, d] }) => `M${at(a, b)}L${at(c, b)}L${at(c, d)}L${at(a, d)}Z`).join('');
    const size = Math.max(box[2]! - box[0]!, box[3]! - box[1]!, 1e-6);
    const gap = size * 0.05;
    const [wide, high] = [size + 2 * gap, box[3]! - box[1]! + 2 * gap];
    return h(
      'figure',
      { class: 'rm-plan', 'aria-label': '위에서 본 소재와 새 길' },
      svg('svg', { viewBox: [(box[0]! + box[2]! - wide) / 2, box[1]! - gap, wide, high].map((q) => q.toFixed(3)).join(' '), 'aria-hidden': 'true' }, svg('path', { d: walls, class: 'rm-wall' }), ...(jaw ? [svg('path', { d: jaw, class: 'cr-jaw' })] : []), svg('path', { d: road, class: 'rm-road' }), svg('g', { translate: 'no' }, ...frames.flatMap(({ box: [a, b, c, d], name }) => (name ? [svg('text', { x: (a + c) / 2, y: -(b + d) / 2 + size * 0.014, 'font-size': size * 0.04, 'text-anchor': 'middle', class: 'rm-no' }, name)] : [])), ...marks.map((m) => svg('text', { x: m.x, y: -m.y + size * 0.014, 'font-size': size * 0.045, 'text-anchor': 'middle', class: 'rm-no' }, fmtInt(m.k))))) as unknown as HTMLElement,
      h('figcaption', { class: 'ce-note' }, '위에서 본 그림입니다. 가는 선이 소재와 넣은 모양, 굵은 선이 한 층의 길이고, 수는 가공의 번호입니다.', ...(jaw ? [' ', h('span', {}, '칠한 네모는 바이스의 조와 클램프입니다.')] : [])),
    );
  }

  /** 새 문서로 열고, 그 문서에 도면의 윤곽을 적어 둔다. rest = 이어서 남은 귀를 마저 깎는 상자를 연다 */
  async function enter(x: Done, rest = false): Promise<void> {
    const { job: j, made, head } = x;
    leave();
    if (!(await host.openBuffer(nameOf(head, x.setup), new TextEncoder().encode(made!.text).buffer as ArrayBuffer, optsOf(x)))) return;
    const { doc: d } = host;
    const rims = restRims(j, x.cuts!, made!);
    if (!d?.nc || !rims.length) return;
    d.drawnBy = { nc: d.nc, rims, safe: j.safe, near: j.stock.top + j.gap, top: j.stock.top };
    if (rest) (await import('./kit-ui')).openRest({ host: host as unknown as PanelHost, get doc() { return host.doc ?? null; } }, d);
  }
  const leave = (): void => {
    if (seed) return seed.leave();
    live = false;
    panel.stop();
    model.stop();
    job?.abort();
    sizes.close();
    jobCard.stop();
    close();
  };
  let close = (): void => {};
  draw();
  begun = true;
  if (seed) hold.show(seed.tools);
  if (seed)
    return {
      roots,
      out,
      ready: async () => {
        while (panel.joining || model.joining) await new Promise<void>((go) => void waits.push(go));
      },
      go: async (s) => {
        stamp = s;
        await run();
        const got = mades.length ? builtOf(mades) : null;
        // 읽은 이동과 깎은 높이는 크다: 규격이 많아도 쌓이지 않게, 글과 답만 들고 있는다
        for (const x of mades) x.now = x.seen = null;
        for (const p of mades.flatMap((x) => x.job.parts)) for (const d of [p.solid, p.scan]) delete d?.made;
        return got;
      },
      open: () => void enter(mades[0]!),
      stop: () => {
        live = false;
        panel.stop();
        model.stop();
        job?.abort();
      },
    };
  /** 660차: 규격마다 견줄 것들 */
  function builtOf(l: readonly Done[]): Built {
    const tools = new Map(l.flatMap((x) => x.job.parts.map(({ tool: t }) => [`${t.call} ${toolLook(t)}`, { call: x.head.dialect === 'grbl' ? '' : `T${t.call}`, look: toolLook(t) }] as const)));
    return {
      files: [...l.map((x) => ({ name: nameOf(x.head, x.setup), text: x.made!.text })), ...(setting ? [{ name: `craft-${stamp?.name ?? 'setup'}-setup.txt`, text: setting }] : [])],
      time: l.reduce((q, x) => q + x.now!.stats.time - x.now!.stats.toolChangeTime, 0),
      tools: [...tools.values()],
      deep: l.flatMap((x) => {
        const seen = new Map<number, number>();
        return x.job.parts.map((p, k) => {
          const n = seen.get(p.card!) ?? 0;
          seen.set(p.card!, n + 1);
          return { key: `${x.setup ?? 1} ${p.card} ${n}`, no: `${x.setup === 2 ? `${uiText(SETUP[2])} ` : ''}${cardNo(x, k)}`, past: x.job.stock.bottom - lowOf(p, x.cuts!.find((c) => c.part === k)), out: overhang(x.job, p) };
        });
      }),
    };
  }
  /** 같은 공구인지 가릴 꼴 */
  function toolLook(t: CraftTool): string {
    return [`⌀${len(t.dove?.size ?? t.dia)}`, ...(t.cone ? [`${len(t.cone.point)}°`] : []), ...(t.ball ? ['R'] : []), ...(t.dove ? [`${len(t.dove.angle)}°`] : t.shank ? [`⌀${len(t.shank)}`] : []), ...(t.name ? [t.name] : [])].join(' ');
  }
  // 칸이 받지 않은 값은 간직되지 않는다: 그 칸을 고칠 때까지 지은 것을 거둔다
  for (const x of roots()) x.addEventListener('change', (e) => ((e.target as Element).getAttribute('aria-invalid') === 'true' ? build() : undefined));
  close = openModal({
    parent: document.getElementById('app')!,
    title: CRAFT,
    body: [about, jobCard.el, headLine('소재와 기계'), form, headLine('도면'), panel.el, headLine('3D 모형'), model.el, frontHead, cards, turned, rearHead, lined, rear, held, told, out, headLine('치수표로 규격마다 짓기'), sizes.el],
    buttons: [open, save, no],
    describe: about,
    first: form.querySelector<HTMLElement>('select')!,
    onCancel: () => {
      live = false;
      panel.stop();
      model.stop();
      job?.abort();
      sizes.close();
      jobCard.stop();
    },
    ...(spare ? { spare } : {}),
  });
  no.addEventListener('click', leave);
  open.addEventListener('click', () => {
    if (done) void enter(done);
  });
  function saveDoc(x: Done): void {
    const name = nameOf(x.head, x.setup);
    withExport('새 파일로 저장', (q) => q.saveText(name, /\.[^.]+$/.exec(name)![0], new TextEncoder().encode(x.made!.text), '지은 프로그램을 새 파일로 저장했습니다.'));
  }
  save.addEventListener('click', () => {
    if (done) saveDoc(done);
  });
  build();
  return null;
}
