/**
 * 파일 여러 개를 견주는 「견주기」 탭: 바꾸기 전 묶음과 바뀐 뒤 묶음에서 이름이 같은 짝끼리 하나씩 읽어 견주고(글이 같으면 읽지 않는다) 다른 것만 적는다.
 * 줄을 누르면 그 짝을 열어 하나씩 본다. 결과는 짝마다 글 하나뿐이라 파일이 많아도 메모리가 늘지 않는다.
 *
 * 578차 판재 여러 장(compare-panel.ts) · 580차 프로그램 여러 개(compare-ui.ts — 부르는 파일까지가 한 줄, src/programs.ts). 다른 것은 SetKind뿐이다.
 * 583차 폴더째(folder.ts가 모은 파일 — 상대 경로로 짝짓고, 남은 것은 옮긴 파일·이름을 바꾼 파일을 src/pairing.ts로): 프로그램과 판이 섞인 폴더는 줄마다 갈래가 다르다
 * 585차 나눈 것과 합친 것: 공정마다 나눈 프로그램 여럿을 차례로 이어(src/chain.ts) 하나로 합친 프로그램과 한 짝으로 견준다. 분명하면 저절로, 아니면 「짝 고치기」에서 차례를 골라
 * 586차 다르게 나눈 것끼리: 공정 셋을 둘로 다시 나눈 것처럼 양쪽 다 여럿이면 양쪽을 저마다 이어 견준다. 고친 짝은 결과 CSV에 적고, 그 CSV를 고르면 되살린다(fix-csv.ts)
 * 587차 옮겨 간 가공: 한 짝에서 빠지고 다른 짝에서 더해진 같은 가공을 다 견준 뒤 이어 적는다(src/moved.ts · moved-ui.ts). 차이의 수는 그대로다
 * 593차 판재의 옮겨 간 가공: 판끼리의 줄은 src/panel-moved.ts로 잇는다(SetKind.moved). 섞인 폴더면 두 갈래를 저마다 잇고 한 목록에 적는다
 *   기다리는 동안 바뀔 수 있는 것 — 그만두기·견주기 끄기: 늦게 온 답을 버림 / 다른 폴더나 문서를 엶: 버리고 새 것만 / 앞뒤·짝·설정: 끝날 때까지 단추가 없음(모두 alive로 가림)
 * 584차 짝 고치기: 짝이 없는 파일을 직접 잇거나 짝을 끊는다(Fixes). 자동으로 다 짝지은 뒤에 고치므로 다른 짝은 그대로이고, 바뀐 줄만 다시 견준다
 */
import type { Scene3d } from 'opencad-viewer3d';
import { ParseWorkerClient } from './client';
import { begin } from './compare-frame';
import { MISMATCH, PROGRAMS, change, names, sliced, type CompareBase } from './compare-ui';
import { docLate } from './core';
import type { NcDoc } from './doc';
import { fileSpan, h, loadDone, loadFailed, mixSpan, toast } from './dom';
import { fileList, fileText, joinMixed, mix, type Mixed } from './filetext';
import { PLUS, readFixes } from './fix-csv';
import { clashes, pathOf, samePath, sayUnread } from './folder';
import { fmtCount, fmtInt } from './format';
import { canPickFolder, group, pickFiles, pickFolder, row, type InfoPanel } from './panel-info';
import type { MovedLine, MovedResult } from './moved-ui';
import { errorParts, type NcJobInfo, type NcOpenOptions, type ParseResult } from './protocol';
import { settingsOpenOptions } from './settings';
import { chainNcFiles } from '../index';
import { Ways, thin, type Loose, type LoosePair } from '../moved';
import { chainOrder, cutMarks, guessChains, hardlyShared, isPanelName, nameKey, pairContents, pairMoved, pairNames, partsOf, pickChains, regroup, sketchOf, strangers, type Block, type Chain, type Doubt, type Parts, type Sketch } from '../pairing';
import type { PanelLoose, PanelLoosePair } from '../panel-moved';
import { readLinks, splitPrograms, type ProgramSplit } from '../programs';
import { fromUtf16 } from '../text';

/** 묶음의 파일(연 문서는 다시 읽기와 같은 글로 지은 것) */
export interface SetFile extends Pick<File, 'name' | 'arrayBuffer'> {
  /** 583차: 폴더째 고른 파일의 상대 경로(맨 위 폴더 이름은 뺌)와 그 파일 */
  path?: string;
  file?: File;
  /** 585차: 차례로 이은 프로그램들이면 그 주 프로그램들(joined) */
  parts?: readonly SetFile[];
}
/** 한쪽 묶음 */
export interface SetSide {
  files: readonly SetFile[];
  /** 폴더째 골랐으면 그 이름, NC 파일이 아니라 읽지 않은 수, 읽지 못한 폴더·파일 */
  folder?: readonly string[];
  other?: number;
  unread?: readonly string[];
  /** 읽어 둔 것(한쪽만 다시 고르면 그대로 쓴다): 부르는 관계, 파일마다의 손자국 */
  split?: ProgramSplit;
  sketches?: readonly Sketch[];
}
/** 이름이 다른 짝의 까닭 */
interface Renamed {
  a: SetFile;
  b: SetFile;
  text: string;
}
/**
 * 584차: 사용자가 고친 짝 — [바꾸기 전 파일, 바뀐 뒤 파일]의 열쇠(fileKeys). 파일이 아니라 경로로 적어 한쪽을 다시 골라도 남는다(그 파일이 없는 동안은 쉰다).
 * 585차: 차례로 이은 쪽은 파일마다의 열쇠를 줄바꿈으로 이은 글이다
 */
export interface Fixes {
  link: readonly (readonly [string, string])[];
  cut: readonly (readonly [string, string])[];
}
/** 589차: 짝이 없는 파일도 한 줄로 본다(FileSet.strays) — 저쪽 목록이 비고, 절삭 모두가 loose에 있다 */
export interface SetRow {
  kind: SetKind;
  /** 짝의 두 쪽(먼저 것이 주 프로그램이거나 판, 나머지는 그것이 부르는 파일) */
  a: readonly SetFile[];
  b: readonly SetFile[];
  /** 다른 점(같으면 null) */
  text: Mixed | null;
  /** 차이 수(581차 — 결과 CSV) */
  count: number;
  /** 견주지 못함(text는 까닭) */
  failed?: boolean;
  /** 585차: 이은 자리에서 다르지만 세지 않은 곳(compare.ts seamsOf) */
  seams?: number;
  /** 587차: 짝이 없는 절삭(빠진 것·더해진 것)과, 그 줄이 어느 파일의 것인지 아는 작업 정보 — 다른 줄의 것과 이어 본다 */
  loose?: LoosePair;
  /** 593차: 판끼리의 줄이면 짝이 없는 가공 */
  panels?: PanelLoosePair;
  jobs?: readonly [NcJobInfo | null, NcJobInfo | null];
  /** 589차: 두 파일의 작업 시트가 쓰는 줄 수의 어림(글이 같아 읽지 않았으면 없음 — 인쇄할 쪽 수) */
  lines?: readonly [number, number];
  /** a의 파일마다 b에서 짝의 차례(없으면 -1) — 짝을 고쳤을 때 그대로인 줄을 안다 */
  mates: readonly number[];
}

/** 묶음의 갈래: 글과 견주는 길 */
export interface SetKind {
  title: string;
  hint: string;
  /** 다른 것의 묶음 이름과 줄의 풍선 글 */
  heading: string;
  tip: string;
  /** 하나를 보는 동안의 버튼 */
  back: string;
  next: string;
  differ(n: number): string;
  same(n: number): string;
  extra: NcOpenOptions;
  /** 부르는 파일까지 한 줄로 묶는가 */
  programs: boolean;
  /** 견줄 수 있는 꼴인가 */
  has(r: ParseResult): boolean;
  /** 다른 점의 글(같으면 null)과 차이 수, 세지 않은 이은 자리의 수, 짝이 없는 절삭이나 가공(다른 짝의 것과 이어 본다). 그만두었으면 undefined */
  compare(a: ParseResult, b: ParseResult, alive: () => boolean): Promise<readonly [Mixed | null, number, number?, Pick<SetRow, 'loose' | 'panels'>?] | undefined>;
  /** 589차: 짝이 없는 파일(s = 0 없어진 파일, 1 새 파일)의 절삭이나 가공 모두. 메모리가 모자라면 'lost', 그만두었으면 undefined */
  stray(r: ParseResult, s: 0 | 1, alive: () => boolean): Promise<Pick<SetRow, 'loose' | 'panels'> | undefined>;
  /** 587차: 다 견준 뒤 다른 파일로 옮겨 간 것을 잇는다(moved-ui.ts movedOf) */
  moved(rows: readonly SetRow[], apart: ReadonlyMap<SetRow, readonly SetRow[]>): Generator<void, MovedResult<SetRow> | null>;
  /** 옮긴 것을 뺀 나머지의 수와 옮겼다고 보는 규칙 */
  rules(left: readonly [string, string]): readonly string[];
  /** 짝이 없는 파일에 덧붙일 글: 옮긴 수와 나머지 */
  went(s: 0 | 1, n: string, rest: string): string;
  /** 한 짝의 견주기 */
  view(p: InfoPanel, d: NcDoc, files: readonly SetFile[], set: FileSet | null): CompareBase;
}

/** 고른 두 묶음과 결과. 하나씩 여는 동안 문서를 갈아타며 넘겨진다 */
export interface FileSet {
  kind: SetKind;
  before: SetSide;
  after: SetSide;
  /** before가 연 문서 그대로인가 */
  own: boolean;
  /** 583차: 두 폴더를 함께 놓아 앞뒤를 앱이 정했는가(「앞뒤 바꾸기」) */
  swap?: boolean;
  /** 처음 연 문서의 읽기 설정(형식·단위 등 — 두 묶음과 눌러 연 짝도 이것으로 읽는다) */
  options: NcOpenOptions;
  rows: SetRow[];
  /** 옮기거나 이름을 바꾼 파일(부프로그램까지) */
  renamed: Renamed[];
  /** 짝이 없는 파일 이름(바꾸기 전에만·바뀐 뒤에만) */
  only: [string[], string[]];
  /** 587차: 다른 파일로 옮겨 간 가공(없으면 null)과 갈래마다의 규칙(rules). 'lost' = 메모리가 모자라 찾지 못함 */
  moved?: (Omit<MovedResult<SetRow>, 'left'> & { notes: readonly string[] }) | 'lost' | null;
  /** 589차: 짝이 없는 주 프로그램들(다른 파일로 옮긴 가공을 여기서도 찾는다)과, only의 차례마다 덧붙일 글(옮겨 간 수 · 읽지 못한 까닭) */
  strays?: SetRow[];
  about?: readonly [ReadonlyMap<number, Mixed>, ReadonlyMap<number, Mixed>];
  /** 598차: 정하지 못한 짝 — 한 줄에 하나(두 쪽의 파일이 서로 가리키면 한 번). about에는 파일마다 들어 있고, 화면의 목록은 went(옮겨 간 수만)를 쓴다 */
  unsure?: readonly Unsure[];
  went?: FileSet['about'];
  /** 옮긴 가공의 줄을 눌러 연 짝에서 처음 보일 줄(이은 글의 줄)과 그 쪽 — 보인 뒤 지운다 */
  seek?: readonly [line: number, side: 0 | 1];
  done: boolean;
  /** 584차: 고친 짝. auto = 고치기 전의 자동 짝(두 쪽이 그대로인 동안), pairs = 고친 뒤의 짝, how = 줄을 읽은 설정 */
  fix: Fixes;
  auto?: Paired;
  pairs: [number, number][];
  many?: Tie[];
  how?: string;
  /** 588차: 한꺼번에 인쇄·저장할 것 */
  batch?: Batch;
}
/** 정하지 못한 짝 한 줄: 누르면 골라 둘 두 파일(차례 번호)과 화면의 글. byName = 이름이 맞아 「모두 잇기」에 드는가 */
interface Unsure {
  pick: readonly [number, number];
  who: Mixed;
  text: Mixed;
  byName: boolean;
}
/** 어느 짝(바뀐 것 · 고른 것 · 모두)의 어느 쪽 작업 시트를 담는가 */
export interface Batch {
  which: 'changed' | 'picked' | 'all';
  sheet: 'after' | 'both' | 'none';
  /** 633차: 인쇄하는 작업 시트에 깎는 양과 닿은 줄도 싣는가(프로그램마다 끝까지 한 번 깎는다) */
  cut: boolean;
  picked: Set<SetRow>;
  /** 589차: 다시 견주니 그 짝이 없어 고른 것에서 뺀 수(고르기를 바꾸면 지운다) */
  dropped?: number;
}
/** 하나와 여럿의 짝(585차)·여럿과 여럿의 짝(586차): [바꾸기 전 파일들, 바뀐 뒤 파일들] — 저마다 돌리는 차례 */
type Tie = Block;

/** 짝의 이름: 옮기거나 이름을 바꿨으면 「앞 → 뒤」 */
const pairName = (x: SetFile, y: SetFile): Mixed => (samePath(x, y) ? [fileText(pathOf(x))] : mix`${fileText(pathOf(x))} → ${fileText(pathOf(y))}`);
export const rowName = (r: SetRow): Mixed => pairName(r.a[0]!, r.b[0]!);

/**
 * 묶음의 파일을 하나씩 한 번 읽어 부르는 관계(links)와 손자국(sketches)을 side에 둔다. 읽은 글은 바로 놓는다. 그만두었으면 거짓.
 * 읽지 못한 파일은 아무것도 부르지 않는 것으로 두고, 견줄 때 까닭을 적는다
 */
export async function readSide(side: SetSide, links: boolean, sketches: boolean, alive: () => boolean): Promise<boolean> {
  const [wantLinks, wantSketches] = [links && !side.split, sketches && !side.sketches];
  if (!wantLinks && !wantSketches) return true;
  const got: Parameters<typeof splitPrograms>[0][number][] = [];
  const marks: Sketch[] = [];
  for (const f of side.files) {
    let bytes = new Uint8Array(0);
    try {
      bytes = fromUtf16(new Uint8Array(await f.arrayBuffer())) as typeof bytes;
    } catch {
      // 위 설명
    }
    if (!alive()) return false;
    const l = await sliced(readLinks(f.name, bytes), alive);
    if (!l) return false;
    got.push(l);
    if (!wantSketches) continue;
    const m = await sliced(sketchOf(f.name, bytes, l.kind !== 'siemens'), alive);
    if (!m) return false;
    marks.push(m);
  }
  side.split ??= splitPrograms(got, side.files.map((f) => f.path ?? ''));
  if (wantSketches) side.sketches = marks;
  return true;
}

/** 두 묶음의 짝(차례 번호)과 짝이 없는 파일, 옮기거나 이름을 바꾼 파일 */
interface Paired {
  pairs: [number, number][];
  a: number[];
  b: number[];
  renamed: Renamed[];
  /** 여럿이 든 짝(pairs에 들지 않는다) */
  many?: Tie[];
  /** 598차: 짝이 없는 파일 가운데 어느 것인지 정하지 못한 것과 그 까닭(쪽마다 — 저쪽 파일의 차례 번호로) */
  doubt?: readonly [ReadonlyMap<number, Doubt>, ReadonlyMap<number, Doubt>];
}

const collator = new Intl.Collator('en', { numeric: true });

/** 짝이 없는 주 프로그램 가운데 나눈 것과 합친 것(585차 — src/pairing.ts guessChains), 다르게 나눈 것끼리(586차 — regroup). 후보만 글을 다시 읽는다 */
async function findChains(sides: readonly [SetSide, SetSide], parts: Parts, pairs: readonly [number, number][], a: readonly number[], b: readonly number[], alive: () => boolean): Promise<Tie[] | null> {
  const main = sides.map((s) => new Set(s.split!.mains));
  const free = [a.filter((i) => main[0]!.has(i)), b.filter((j) => main[1]!.has(j))] as const;
  const known = pairs.filter(([i, j]) => main[0]!.has(i) && main[1]!.has(j));
  const mates = [new Map(pairs), new Map(pairs.map(([i, j]) => [j, i]))] as const;
  const got: (Chain & { score: number })[] = [];
  /** 파일마다 한 번만 더 읽는다(한 파일이 여러 후보에 든다) */
  const read = [new Map<number, Float64Array>(), new Map<number, Float64Array>()] as const;
  const load = async (s: 0 | 1, i: number): Promise<Float64Array | null> => {
    let c: Float64Array | null | undefined = read[s].get(i);
    if (c) return c;
    const bytes = await sides[s].files[i]!.arrayBuffer().catch(() => new ArrayBuffer(0));
    const lines = alive() ? await sliced(cutMarks(fromUtf16(new Uint8Array(bytes)), sides[s].sketches![i]!.parens), alive) : null;
    c = lines && parts.mark(s, i, lines);
    if (c) read[s].set(i, c);
    return c;
  };
  const named = (s: 0 | 1, l: readonly number[]): number[] => l.slice().sort((x, y) => collator.compare(pathOf(sides[s].files[x]!), pathOf(sides[s].files[y]!)));
  for (const g of guessChains(parts.sketches, free, known)) {
    const other = g.side ? 0 : 1;
    const list = named(other, g.parts);
    const cuts: Float64Array[] = [];
    for (const [s, i] of [[g.side, g.whole], ...list.map((j) => [other, j])] as [0 | 1, number][]) {
      const c = await load(s, i);
      if (!c) return null;
      cuts.push(c);
    }
    const r = chainOrder(cuts[0]!, cuts.slice(1));
    // 지은 짝을 두고 다른 것들로 잇지는 않는다
    const mate = mates[g.side].get(g.whole);
    if (r && (mate === undefined || r.order.some((k) => list[k] === mate))) got.push({ ...g, parts: r.order.map((k) => list[k]!), score: r.score });
  }
  const ties = pickChains(got).map((c): Tie => (c.side ? [c.parts, [c.whole]] : [[c.whole], c.parts]));
  const used = [0, 1].map((s) => new Set(ties.flatMap((t) => t[s as 0 | 1])));
  const all = await regroup(
    [
      ...ties,
      ...known.filter(([i, j]) => !used[0]!.has(i) && !used[1]!.has(j)).map(([i, j]): Tie => [[i], [j]]),
      ...free[0].filter((i) => !used[0]!.has(i)).map((i): Tie => [[i], []]),
      ...free[1].filter((j) => !used[1]!.has(j)).map((j): Tie => [[], [j]]),
    ],
    (s, i) => parts.sketches[s][i]!,
    load,
    named,
  );
  return all && all.filter((t) => t[0].length && t[1].length && t[0].length + t[1].length > 2);
}

/** 차례로 이은 파일(chain.ts). 같은 파일들이면 같은 것을 준다 — 연 문서의 파일인지를 그것으로 안다(ownFiles) */
const joins = new WeakMap<SetSide, Map<string, SetFile>>();
function joined(side: SetSide, programs: readonly (readonly number[])[]): SetFile {
  let all = joins.get(side);
  if (!all) joins.set(side, (all = new Map()));
  const key = programs.map((p) => p.join()).join(';');
  let f = all.get(key);
  if (!f) {
    const list = programs.map((p) => p.map((i) => side.files[i]!));
    const mains = list.map((l) => l[0]!);
    const read = async (x: SetFile): Promise<{ name: string; bytes: Uint8Array }> => ({ name: x.name, bytes: fromUtf16(new Uint8Array(await x.arrayBuffer())) });
    f = {
      name: mains.map((x) => x.name).join(' + '),
      path: mains.map(pathOf).join(' + '),
      parts: mains,
      arrayBuffer: async () => chainNcFiles(await Promise.all(list.map((l) => Promise.all(l.map(read))))).buffer as ArrayBuffer,
    };
    all.set(key, f);
  }
  return f;
}

/**
 * 파일을 짝짓는다(그만두었으면 null): 경로가 같은 것, 폴더만 다른 것, 이름이 다른 것의 차례로(src/pairing.ts). 뒤의 둘이 있을 때만 파일의 손자국을 뜬다.
 * links = 부르는 관계도 읽는가. 파일을 읽어야 하면 reading을 먼저 부른다
 */
export async function pairSides(before: SetSide, after: SetSide, links: boolean, alive: () => boolean, reading?: () => void): Promise<Paired | null> {
  const paths = [before.files.map(pathOf), after.files.map(pathOf)] as const;
  const first = pairNames(...paths);
  let moved = pairMoved(paths, first.a, first.b);
  let gone = [new Set(moved.map(([i]) => i)), new Set(moved.map(([, j]) => j))];
  let a = first.a.filter((i) => !gone[0]!.has(i));
  let b = first.b.filter((j) => !gone[1]!.has(j));
  // 한쪽이라도 폴더째 고른 것이 아니면 경로를 모르니 옮겼다고 하지 않는다
  const known = before.folder !== undefined && after.folder !== undefined;
  // 585차: 한쪽에만 남아도 저쪽의 짝지은 프로그램이 그것까지 합친 것일 수 있다
  const look = (known && moved.length > 0) || (a.length > 0 && b.length > 0) || (links && a.length + b.length > 0 && after.files.length > 0 && before.files.length > 0);
  if (links || look) {
    reading?.();
    for (const side of [before, after]) if (!(await readSide(side, links, look, alive))) return null;
  }
  const [x, y] = [before.sketches, after.sketches];
  const parts = look ? partsOf(paths, [x!, y!]) : null;
  /** 파일 이름은 같은데 내용이 거의 다른 것(598차 — pairing.ts Names) */
  const weak = new Map<number, readonly [number, boolean]>();
  if (parts && moved.length) {
    // 589차: 폴더만 바뀐 것으로 보이지만 두 폴더의 부품이 저마다 양쪽에 다 있고 내용도 거의 다르면 이름만 같은 다른 부품의 파일이다
    const far = strangers(parts.sketches, moved);
    moved = moved.filter(([i, j], k) => {
      const tie = parts.tie(i, j);
      if (tie === 'clash') return false;
      // 598차: 파일 이름이 공정뿐이거나 폴더마다 되풀이되면(OP10.nc) 이름이 같다고 같은 파일이 아니다. 폴더가 말하는 부품과 내용을 함께 본다
      const plain = parts.told.plain(0, i) && parts.told.plain(1, j) && tie !== '';
      if (x![i]!.same === y![j]!.same) return !plain || tie === 'same';
      if (far[k]) weak.set(i, [j, !plain && !parts.apart(i, j)]);
      return !far[k] && !plain;
    });
    gone = [new Set(moved.map(([i]) => i)), new Set(moved.map(([, j]) => j))];
    a = first.a.filter((i) => !gone[0]!.has(i));
    b = first.b.filter((j) => !gone[1]!.has(j));
  }
  const told: [number, Renamed][] = [];
  const say = (i: number, j: number, text: string): void => {
    told.push([i, { a: before.files[i]!, b: after.files[j]!, text }]);
  };
  if (known && moved.length) {
    const other = hardlyShared([x!, y!], moved);
    moved.forEach(([i, j], k) => say(i, j, other[k] ? '이름만 같음(같은 좌표 줄이 거의 없음)' : '폴더가 바뀜'));
  }
  const doubt = [new Map<number, Doubt>(), new Map<number, Doubt>()] as const;
  const found = parts ? pairContents(parts.sketches, a, b, { parts, known: [...first.pairs, ...moved], weak, doubt }) : [];
  for (const [i, j, part] of found) {
    if (part === 'name') {
      say(i, j, '이름만 같음(같은 좌표 줄이 거의 없음)');
      continue;
    }
    // 같은 이름이 여러 폴더에 있어 내용으로 가린 것은 폴더만 바뀌었다
    const only = nameKey(before.files[i]!.name) === nameKey(after.files[j]!.name);
    const share = part === null ? '' : fmtInt(Math.floor(part * 100));
    say(i, j, only ? (share ? `폴더가 바뀜 — 좌표 줄 ${share}% 같음` : '폴더가 바뀜 — 내용이 같음') : share ? `이름이 바뀜 — 좌표 줄 ${share}% 같음` : '이름이 바뀜 — 내용이 같음');
  }
  const [p, q] = [new Set(found.map(([i]) => i)), new Set(found.map(([, j]) => j))];
  a = a.filter((i) => !p.has(i));
  b = b.filter((j) => !q.has(j));
  let pairs = [...first.pairs, ...moved, ...found.map(([i, j]): [number, number] => [i, j])].sort((u, v) => u[0] - v[0]);
  // 586차: 폴더만 바뀐 짝이 이름만 같으면 이을 때는 짝이 없는 파일로 본다. 이어지지 않으면 그 짝 그대로다
  const far = links && x && y ? strangers([x, y], moved) : [];
  const loose = moved.filter((_, k) => far[k]);
  const c = new Set(loose.map(([i]) => i));
  const many = links && parts && a.length + b.length + loose.length ? await findChains([before, after], parts, pairs.filter(([i]) => !c.has(i)), [...a, ...c], [...b, ...loose.map(([, j]) => j)], alive) : [];
  if (!many) return null;
  const used = [new Set(many.flatMap((t) => t[0])), new Set(many.flatMap((t) => t[1]))] as const;
  pairs = pairs.filter(([i, j]) => !used[0].has(i) && !used[1].has(j));
  const kept = [new Set(pairs.map(([i]) => i)), new Set(pairs.map(([, j]) => j))] as const;
  const alone = (files: readonly SetFile[], s: 0 | 1): number[] => files.flatMap((_, i) => (used[s].has(i) || kept[s].has(i) ? [] : [i]));
  const renamed = told.filter(([i]) => kept[0].has(i)).sort((u, v) => u[0] - v[0]).map((r) => r[1]);
  const rest = [alone(before.files, 0), alone(after.files, 1)] as const;
  return { pairs, a: rest[0], b: rest[1], renamed, ...(many.length ? { many } : {}), ...trimAll(doubt, rest) };
}

/** 파일마다의 열쇠: 경로(같은 경로가 또 있으면 몇 번째인지까지) */
function fileKeys(files: readonly SetFile[]): string[] {
  const seen = new Map<string, number>();
  return files.map((f) => {
    const p = pathOf(f);
    const n = seen.get(p) ?? 0;
    seen.set(p, n + 1);
    return n ? `${p}\0${n}` : p;
  });
}
/** 결과 CSV에 적는 고친 짝: 이름 둘(이은 것은 「 + 」로)과 끊은 것인가 */
export type Mended = readonly [string, string, boolean];
/** 지금 두 쪽에 있는 파일로 고친 것만 — 이은 것은 지금 짝인 것(나중에 이은 것에 밀리지 않은 것), 끊은 것은 파일이 있는 것 */
export function mended({ before, after, fix, pairs, many = [] }: FileSet): Mended[] {
  const keys = [fileKeys(before.files), fileKeys(after.files)] as const;
  const now = new Set([...pairs.map(([i, j]): Tie => [[i], [j]]), ...many].map((t) => t.map((l, s) => l.map((i) => keys[s as 0 | 1][i]!).join('\n')).join('\t')));
  const has = keys.map((l) => new Set(l));
  const name = (k: string): string => k.split('\n').map((n) => n.split('\0')[0]!).join(PLUS);
  return [
    ...fix.link.filter((k) => now.has(k.join('\t'))).map(([a, b]): Mended => [name(a), name(b), false]),
    ...fix.cut.filter((k) => k.every((l, s) => l.split('\n').every((n) => has[s]!.has(n)))).map(([a, b]): Mended => [name(a), name(b), true]),
  ];
}
const sameKey = (x: readonly [string, string], y: readonly [string, string]): boolean => x[0] === y[0] && x[1] === y[1];

/** 정하지 못한 까닭의 글. 파일 이름은 이름과 내용이 두 파일로 갈릴 때와 비슷한 것이 둘일 때만 든다 */
export function whyText({ why, to, shares }: Doubt, name: (i: number) => Mixed): Mixed {
  // 같은 좌표 줄의 몫(%). 글이 같으면 -1
  const share = shares[shares.length - 1]!;
  const n = share === null ? -1 : Math.floor(share * 100);
  const same = n < 0 ? '내용이 같음' : `좌표 줄 ${fmtInt(n)}% 같음`;
  if (why === 'split') return joinMixed([mix`이름은 ${name(to[0]!)}에 맞지만 내용은 ${name(to[1]!)}에 더 가까움`, [same]]);
  if (why === 'twin') return joinMixed([mix`${name(to[0]!)}, ${name(to[1]!)} 가운데 어느 것인지 알 수 없음`, [same]]);
  if (why === 'near') return ['이름은 맞지만 이미 짝지은 다른 파일과 더 비슷함'];
  if (why === 'number') return ['이름은 맞지만 머리글의 부품 번호가 다름'];
  if (why === 'content') return [n < 0 ? '내용은 같지만 이름이 다른 부품임' : `좌표 줄은 ${fmtInt(n)}% 같지만 이름이 다른 부품임`];
  if (why === 'rival' && n >= 0 && n < 50) return [`좌표 줄이 ${fmtInt(n)}%만 같음`];
  if (why === 'rival') return [n < 0 ? '내용은 같지만 그만큼 비슷한 파일이 또 있음' : `좌표 줄은 ${fmtInt(n)}% 같지만 그만큼 비슷한 파일이 또 있음`];
  if (n >= 0 && n < 10) return ['이름은 맞지만 같은 좌표 줄이 거의 없음'];
  return [n >= 0 && n < 50 ? `이름은 맞지만 좌표 줄이 ${fmtInt(n)}%만 같음` : '이름은 맞지만 같은 좌표 줄이 다른 부품에도 있는 것뿐임'];
}
/** 저쪽 파일이 다른 짝에 들어(gone) 없어진 까닭을 뺀 것(남은 것이 없으면 null) */
function trim(d: Doubt, gone: (i: number) => boolean): Doubt | null {
  const left = d.to.flatMap((i, k) => (gone(i) ? [] : [k]));
  if (left.length === d.to.length || !left.length) return left.length ? d : null;
  const why = d.why === 'split' ? (left[0] ? 'content' : 'name') : 'rival';
  return { why, to: left.map((k) => d.to[k]!), shares: left.map((k) => d.shares[k]!) };
}
/** 짝이 없는 파일(alone)끼리만 남긴 까닭. no = 사용자가 끊은 짝인가 */
function trimAll(doubt: NonNullable<Paired['doubt']>, alone: readonly [readonly number[], readonly number[]], no: (i: number, j: number) => boolean = () => false): Pick<Paired, 'doubt'> {
  const free = alone.map((l) => new Set(l));
  const out = ([0, 1] as const).map((s) => {
    const m = new Map<number, Doubt>();
    // 파일의 차례대로
    for (const i of alone[s]!) {
      const d = doubt[s].get(i);
      const left = d && trim(d, (k) => !free[s ? 0 : 1]!.has(k) || (s ? no(k, i) : no(i, k)));
      if (left) m.set(i, left);
    }
    return m;
  }) as [Map<number, Doubt>, Map<number, Doubt>];
  return out[0].size + out[1].size ? { doubt: out } : {};
}
/** 화면의 줄들: 바꾸기 전 파일의 것부터, 이미 나온 두 파일은 다시 적지 않는다 */
function unsureRows(doubt: Paired['doubt'], sides: readonly [readonly SetFile[], readonly SetFile[]]): Unsure[] {
  const seen = new Set<string>();
  return ([0, 1] as const).flatMap((s) =>
    [...(doubt?.[s] ?? [])].flatMap(([i, d]): Unsure[] => {
      const ties = d.to.map((k): [number, number] => (s ? [k, i] : [i, k]));
      if (s && ties.every((t) => seen.has(t.join()))) return [];
      for (const t of ties) seen.add(t.join());
      const [a, b] = ties[0]!;
      const name = (k: number): Mixed => [fileText(pathOf(sides[s ? 0 : 1][k]!))];
      const own = fileText(pathOf(sides[s][i]!));
      return [{ pick: [a, b], who: d.to.length < 2 ? pairName(sides[0][a]!, sides[1][b]!) : s ? ['? → ', own] : [own, ' → ?'], text: whyText(d, name), byName: d.why === 'name' }];
    }),
  );
}

/**
 * 584차: 자동 짝에 사용자가 고친 것을 얹는다. 끊은 짝의 두 파일은 다른 짝을 찾지 않고 짝이 없는 파일로 두고, 이은 짝은 자동 짝보다 앞선다(나중에 이은 것부터).
 * 585차: 하나와 여럿의 짝도 한 덩이로 — 그 가운데 한 파일을 다른 것과 이으면 나머지는 모두 짝이 없는 파일이 된다
 */
export function mendPairs(auto: Paired, before: SetSide, after: SetSide, fix: Fixes): Paired {
  if (!fix.link.length && !fix.cut.length) return auto;
  const keys = [fileKeys(before.files), fileKeys(after.files)] as const;
  const at = keys.map((l) => new Map(l.map((k, i) => [k, i])));
  /** 파일마다 그것이 든 짝 */
  const of = [new Map<number, Tie>(), new Map<number, Tie>()] as const;
  const each = (t: Tie, f: (m: Map<number, Tie>, i: number) => unknown): void => of.forEach((m, k) => t[k]!.forEach((i) => f(m, i)));
  const put = (t: Tie): void => each(t, (m, i) => m.set(i, t));
  const drop = (t: Tie | undefined): void => {
    if (t) each(t, (m, i) => m.delete(i));
  };
  for (const [i, j] of auto.pairs) put([[i], [j]]);
  for (const t of auto.many ?? []) put(t);
  /** 열쇠의 짝 → 차례 번호(없는 파일이 있으면 null)와, 그대로 있는 짝 */
  const find = ([x, y]: readonly [string, string]): [Tie, Tie | undefined] | null => {
    const t = [x, y].map((k, s) => k.split('\n').map((n) => at[s]!.get(n)));
    if (t.flat().some((i) => i === undefined)) return null;
    const tie = t as unknown as Tie;
    const was = of[0].get(tie[0][0]!);
    return [tie, was && same(was[0], tie[0]) && same(was[1], tie[1]) ? was : undefined];
  };
  for (const c of fix.cut) drop(find(c)?.[1]);
  const mine = [new Set<number>(), new Set<number>()] as const;
  const told: [number, Renamed][] = [];
  for (const l of [...fix.link].reverse()) {
    const [t, was] = find(l) ?? [];
    if (!t || t.some((list, s) => list.some((i) => mine[s]!.has(i)))) continue;
    t.forEach((list, s) => list.forEach((i) => mine[s]!.add(i)));
    if (was) continue;
    each(t, (m, i) => drop(m.get(i)));
    put(t);
    if (t[0].length + t[1].length === 2) told.push([t[0][0]!, { a: before.files[t[0][0]!]!, b: after.files[t[1][0]!]!, text: '직접 이은 짝' }]);
  }
  const index = [new Map(before.files.map((f, i) => [f, i])), new Map(after.files.map((f, j) => [f, j]))] as const;
  for (const r of auto.renamed) {
    const i = index[0].get(r.a)!;
    const t = of[0].get(i);
    if (t && t[0].length + t[1].length === 2 && t[1][0] === index[1].get(r.b)) told.push([i, r]);
  }
  const ties = [...new Set(of[0].values())];
  const many = ties.filter((t) => t[0].length + t[1].length > 2);
  const alone = [before.files.flatMap((_, i) => (of[0].has(i) ? [] : [i])), after.files.flatMap((_, j) => (of[1].has(j) ? [] : [j]))] as const;
  const cut = new Set(fix.cut.map((k) => k.join('\t')));
  return {
    pairs: ties.flatMap((t): [number, number][] => (t[0].length + t[1].length > 2 ? [] : [[t[0][0]!, t[1][0]!]])).sort((u, v) => u[0] - v[0]),
    a: alone[0],
    b: alone[1],
    renamed: told.sort((u, v) => u[0] - v[0]).map((r) => r[1]),
    ...(many.length ? { many } : {}),
    ...(auto.doubt ? trimAll(auto.doubt, alone, (i, j) => cut.has(`${keys[0][i]!}\t${keys[1][j]!}`)) : {}),
  };
}

/** 차례로 이은 프로그램이 든 줄인가 */
export const isChain = (r: Pick<SetRow, 'a' | 'b'>): boolean => !!(r.a[0]!.parts ?? r.b[0]!.parts);
const CHAINS = '차례로 이어 견준 프로그램';
export const MOVED_CUTS = '다른 파일로 옮긴 가공';
export const MAYBE_CUTS = '옮겼는지 살필 가공';
export const MOVED_LOST = '메모리가 모자라 다른 파일로 옮긴 가공은 찾지 못했습니다. 짝마다의 차이는 그대로입니다.';
/** 모아 둔 절삭이 이보다 많으면 짝이 없는 파일에서는 저쪽에 있는 길만 남긴다(걸음마다 35바이트쯤 — 150 MB) */
const THIN = 4e6;
export const UNSURE = '정하지 못한 짝';
const PRINT_PAIRS = '짝마다 인쇄';
const SAVE_PAIRS = '짝마다 CSV로 저장';
/** 이어 견줄 때 정한 것과 보지 않는 것(견주기 하나의 탭에도 — compare-ui.ts) */
export const CHAIN_NOTE =
  '나눈 프로그램은 앞 프로그램이 끝난 자리와 공구, 작업 원점, 변수를 이어받아 차례로 읽고, G90·평면·이송·보정은 프로그램마다 새로 시작합니다. 프로그램이 바뀌는 곳에서 물러났다가 다시 다가가는 급속은 다른 쪽이 더 낮게 지나가지 않으면 차이로 세지 않습니다. 회전축을 돌린 곳과 기울인 평면에서는 같은 각에서 공구 방향으로 높이를 보고, 선반에서는 다른 쪽이 새 길로 지나가면 셉니다. 각이 분명하지 않으면 모두 셉니다.';

/** 다른 짝(견주지 못한 것은 뺀다) */
const differing = (set: FileSet): SetRow[] => set.rows.filter((r) => r.text && !r.failed);
/** 줄의 결과 글(이은 줄은 세지 않은 자리까지) */
export const rowText = (r: SetRow): Mixed => joinMixed([r.text ?? ['같음'], ...(r.seams ? [[`세지 않은 이은 자리 ${fmtInt(r.seams)}곳`]] : [])]);
/** 종이에 적는 짝마다의 차이 수(견주기 탭이 처음 보이는 수와 같다). 나머지는 몇 곳인지 적고 표에 모두 담는다 */
export const PLACES = 100;
/** 한꺼번에 담을 짝. 견주지 못한 것은 바뀐 짝에도 든다(말없이 빠지지 않게) */
export const chosen = ({ rows, batch }: FileSet): SetRow[] => (batch?.which === 'all' ? [...rows] : rows.filter((r) => (batch?.which === 'picked' ? batch.picked.has(r) : r.text)));

/** 새로 지은 줄 가운데 앞의 줄과 같은 짝: 두 쪽의 주 프로그램이 같은 파일이거나, 파일을 다시 골랐으면 경로가 같은 것(같은 경로가 둘이면 어느 것인지 몰라 뺀다) */
function stillThere(old: Iterable<SetRow>, rows: readonly SetRow[]): SetRow[] {
  const key = (r: SetRow): string => `${pathOf(r.a[0]!)}\n${pathOf(r.b[0]!)}`;
  const own = new Map(rows.map((r) => [r.a[0]!, r]));
  const named = new Map<string, SetRow | null>();
  for (const r of rows) named.set(key(r), named.has(key(r)) ? null : r);
  return [...old].flatMap((r) => {
    const x = own.get(r.a[0]!);
    return (x?.b[0] === r.b[0] ? x : named.get(key(r))) ?? [];
  });
}

/** 작업 시트의 표와 목록이 쓰는 줄 수(어림) — 견줄 때 읽은 것에서 바로 */
function sheetLines({ nc, mpr }: ParseResult): number {
  const faces = nc?.faces ? new Set(nc.faces.face).size : 0;
  return (nc ? nc.tools.length : 4) + (faces > 1 ? faces * 2 + 6 : 0) + Math.min((nc ?? mpr)?.warnItems?.length ?? 0, 20);
}
/** 첫 쪽에 들어가는 줄 수와 다음 쪽부터의 줄 수로 센 쪽 수 */
const sheetsOf = (lines: number, first: number, rest: number): number => 1 + Math.max(0, Math.ceil((lines - first) / rest));
/**
 * 589차: 짝마다 인쇄할 때의 쪽 수 어림. 이미 아는 차이 수·공구 수·면 수로만 센다(쪽 수를 세느라 다시 읽지 않는다). 줄 수는 A4에 찍어 잰 것이고(README 589차), 글이 두 줄로
 * 넘어가거나 종이·여백이 다르면 달라진다
 */
function pagesOf(set: FileSet): number {
  const rows = chosen(set);
  const { sheet } = set.batch!;
  const moved = set.moved && set.moved !== 'lost' ? set.moved.lines : [];
  const lines = new Map<SetRow, number>();
  for (const l of moved) for (const r of l.rows) lines.set(r, (lines.get(r) ?? 0) + 1);
  let n = sheetsOf(rows.length + set.only.flat().length / 4 + strayLines(set).length, 32, 43);
  for (const r of rows) {
    if (r.text && !r.failed) n += sheetsOf(Math.min(r.count, PLACES) + (lines.get(r) ?? 0), 40, 52);
    if (r.failed) continue;
    for (const s of sheet === 'both' ? ([0, 1] as const) : sheet === 'after' ? ([1] as const) : []) n += sheetsOf(r.lines?.[s] ?? 0, 18, 43);
  }
  return n;
}

const same = (x: readonly unknown[], y: readonly unknown[]): boolean => x.length === y.length && x.every((v, i) => v === y[i]);

/** 글이 같은가. 맨 끝 줄바꿈은 보지 않는다(이은 작업에서 나눈 파일에는 붙어 있다 — job.ts) */
function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  const [x, y] = [a, b].map((q) => {
    const v = new Uint8Array(q);
    let n = v.length;
    while (n && (v[n - 1] === 10 || v[n - 1] === 13)) n--;
    return v.subarray(0, n);
  }) as [Uint8Array, Uint8Array];
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** 짝 한쪽을 읽는 함수(첫 파일이 주 프로그램) */
export type OpenSide = (k: SetKind, files: readonly SetFile[], bytes: readonly ArrayBuffer[]) => Promise<ParseResult>;
export const loadSide = (files: readonly SetFile[]): Promise<ArrayBuffer[]> => Promise.all(files.map((f) => f.arrayBuffer()));

/** 문서 → 그 문서로 연 묶음의 파일들 */
const ownFiles = new WeakMap<NcDoc, readonly SetFile[]>();

/** 짝 하나를 연다: 바꾸기 전 파일이 문서, 바뀐 뒤 파일이 견준 파일. 이미 연 문서면 다시 열지 않는다. seek = 견준 뒤 바로 보일 자리 */
async function openPair(p: InfoPanel, d: NcDoc, set: FileSet, r: SetRow, seek?: FileSet['seek']): Promise<void> {
  set.seek = seek;
  const own = ownFiles.get(d);
  if (own?.length !== r.a.length || r.a.some((f, i) => f !== own[i])) {
    const files = await Promise.all(r.a.map(async (f) => f.file ?? (f instanceof File ? f : new File([await f.arrayBuffer()], f.name))));
    if (!(await p.host.openFiles?.(files))) return;
    const got = p.doc;
    if (!got) return;
    // 서로 부르는 고리면 열기가 다른 파일을 주 프로그램으로 고를 수 있다
    const main = files[0]!.name;
    const turn = got.job && got.name !== main && got.job.files.includes(main) ? { jobMain: main } : {};
    if (Object.keys({ ...set.options, ...turn }).length) await p.host.reparse({ ...got.ncOptions, ...set.options, ...turn });
  }
  const now = p.doc;
  if (!now) return;
  ownFiles.set(now, r.a);
  p.host.togglePanel(true);
  begin(p, now, () => r.kind.view(p, now, r.b, set));
}

/** 묶음 가운데 하나를 보는 동안의 버튼: 다음 다른 것, 목록으로 */
export function setActions(p: InfoPanel, d: NcDoc, set: FileSet, now: SetFile): HTMLElement[] {
  const list = differing(set);
  const at = list.findIndex((r) => r.b[0] === now);
  const back = h('button', { class: 'btn small', type: 'button' }, set.kind.back);
  back.addEventListener('click', () => begin(p, d, () => new SetView(p, d, set)));
  if (list.length < 2) return [back];
  const next = h('button', { class: 'btn small', type: 'button' }, set.kind.next);
  next.addEventListener('click', () => void openPair(p, d, set, list[(at + 1) % list.length]!));
  return [next, back];
}

/** 두 묶음 견주기. before는 연 문서(폴더째 열었으면 그 폴더). swap = 문서와 상관없이 고른 두 폴더 */
export function openSet(p: InfoPanel, d: NcDoc, kind: SetKind, before: SetSide, after: SetSide, swap = false): SetView {
  const { comp: _c, jobMain: _j, ...options } = d.ncOptions;
  ownFiles.set(d, before === d.folder?.side ? d.folder.opened : before.files);
  return new SetView(p, d, { kind, before, after, own: !swap, swap, options, rows: [], renamed: [], only: [[], []], done: false, fix: { link: [], cut: [] }, pairs: [] });
}

/** 묶음 한 줄의 결과 */
export function summaryOf(set: FileSet): Mixed {
  const { rows, only, kind, renamed, moved } = set;
  const failed = rows.filter((r) => r.failed).length;
  const other = differing(set).length;
  const alone = only[0].length + only[1].length;
  const out: Mixed[] = [[kind.differ(other)], [kind.same(rows.length - other - failed)]];
  if (failed) out.push([`견주지 못한 파일 ${fmtInt(failed)}개`]);
  if (renamed.length) out.push([`옮기거나 이름이 바뀐 파일 ${fmtInt(renamed.length)}개`]);
  if (alone) out.push([`짝이 없는 파일 ${fmtInt(alone)}개`]);
  if (set.unsure?.length) out.push([`정하지 못한 짝 ${fmtInt(set.unsure.length)}개`]);
  if (moved && moved !== 'lost') {
    const doubt = moved.lines.length - moved.sure;
    if (moved.sure) out.push([`다른 파일로 옮긴 가공 ${fmtInt(moved.sure)}곳`]);
    if (doubt) out.push([`옮겼는지 살필 가공 ${fmtInt(doubt)}곳`]);
  }
  return joinMixed(out);
}

/** 쪽마다 고른 파일의 수(폴더째면 폴더 이름도)와 폴더에서 읽지 못한 것 */
export function sideRows({ before, after }: FileSet): HTMLElement[] {
  const size = (label: string, side: SetSide): HTMLElement => (side.folder ? change(label, mix`${fmtCount(side.files.length)} · ${fileList(side.folder)}`) : row(label, fmtCount(side.files.length)));
  return [size('바꾸기 전 파일', before), size('바뀐 뒤 파일', after)];
}
/** 짝이 없는 파일의 줄들(다른 파일로 옮긴 가공이 있거나 읽지 못한 것은 한 줄씩 더) */
export const onlyRows = ({ only, about }: FileSet): HTMLElement[] =>
  only.flatMap((l, k) => {
    if (!l.length) return [];
    const more = [...(about?.[k as 0 | 1] ?? [])].map(([i, t]) => h('li', {}, fileSpan(l[i]!, 'ln'), ' ', mixSpan(t, 'msg')));
    return [names(k ? '바뀐 뒤에만' : '바꾸기 전에만', l), ...(more.length ? [h('ul', { class: 'warn-list' }, ...more)] : [])];
  });
/** 절삭을 빼지 않고 모두 들고 있는가(thin) */
const isWhole = (r: SetRow): boolean => !isLost(r) && !(r.loose as Exclude<LoosePair, 'lost'> | undefined)?.some((l) => l?.gone);
/** 메모리가 모자라 짝이 없는 절삭이나 가공을 모으지 못했는가 */
const isLost = (r: SetRow): boolean => r.loose === 'lost' || r.panels === 'lost';
/** 한쪽의 짝이 없는 것(절삭이나 가공) */
const looseIn = (r: SetRow, s: 0 | 1): Loose | PanelLoose | null => (isLost(r) ? null : (r.loose as Exclude<LoosePair, 'lost'>)?.[s] ?? (r.panels as Exclude<PanelLoosePair, 'lost'>)?.[s] ?? null);
/** 짝이 없는 파일의 줄인가 */
const isStray = (r: SetRow): boolean => !r.a.length || !r.b.length;
/** 589차: 없어진 파일에서 새 파일로 옮긴 가공의 줄들(어느 짝에도 들지 않는다 — 인쇄의 첫 쪽과 표의 끝에) */
export const strayLines = ({ moved }: FileSet): MovedLine<SetRow>[] => (moved && moved !== 'lost' ? moved.lines.filter((l) => [...l.rows].every(isStray)) : []);

class SetView {
  private client: ParseWorkerClient | null = null;
  private run = 0;
  private busy: string | null = null;
  private error: Mixed | null = null;

  constructor(
    private readonly p: InfoPanel,
    private readonly d: NcDoc,
    private readonly set: FileSet,
  ) {}

  overlay(s: Scene3d): Scene3d {
    return s;
  }
  pick(): boolean {
    return false;
  }
  drop(): void {
    this.run++;
    this.client?.dispose();
    this.client = null;
    this.busy = this.error = this.batch = null;
  }

  private stage(text: string): void {
    this.busy = text;
    const el = this.d.panelTab === 'cmp' && this.p.body.querySelector('#cmp-status');
    if (el) el.textContent = text;
  }

  /** 짝마다 읽을 파일들: [바꾸기 전, 바뀐 뒤] — 쪽마다 돌리는 프로그램들의 [주 프로그램, 그것이 부르는 파일 …]. 프로그램은 한쪽에서라도 주 프로그램인 짝이 한 줄이고, 주 프로그램의 짝이 없어 아무 줄에도 들지 못한 부프로그램의 짝도 제 줄로 */
  private units(pairs: [number, number][], many: readonly Tie[], a: ProgramSplit | undefined, b: ProgramSplit | undefined): [number[][], number[][]][] {
    if (!a || !b) return pairs.map(([i, j]) => [[[i]], [[j]]]);
    const out = new Map<number, [number[][], number[][]]>();
    const seen = new Set<number>();
    for (const t of many) {
      const u: [number[][], number[][]] = [t[0].map((i) => a.files(i)), t[1].map((j) => b.files(j))];
      for (const f of u[0].flat()) seen.add(f);
      out.set(t[0][0]!, u);
    }
    const mains = [new Set(a.mains), new Set(b.mains)] as const;
    for (const all of [false, true])
      for (const [i, j] of pairs) {
        if (all ? seen.has(i) : !mains[0].has(i) && !mains[1].has(j)) continue;
        const u = a.files(i);
        for (const f of u) seen.add(f);
        out.set(i, [[u], [b.files(j)]]);
      }
    return [...out].sort((p, q) => p[0] - q[0]).map((r) => r[1]);
  }

  /** 줄을 읽는 설정 */
  private how(): string {
    return JSON.stringify([this.set.options, settingsOpenOptions(this.p.host.settings)]);
  }

  async start(): Promise<void> {
    // 588차: 기계·읽기 설정을 바꿨으면 다시 견준다(전에는 앞 설정으로 견준 목록이 남아, 짝을 연 값과 어긋났다)
    if (this.set.done && this.set.how === this.how()) return;
    this.set.done = false;
    this.drop();
    const run = this.run;
    const alive = (): boolean => this.run === run && this.d.compare === this && this.p.doc === this.d;
    // 첫 기다림 앞에서 — 탭이 「그만두기」로 그려진다
    this.stage('파일을 짝짓는 중');
    try {
      await this.compare(alive);
    } catch (e) {
      // 짝짓는 동안 메모리가 모자라거나 조각을 받지 못함(한 짝의 까닭은 그 줄에 적는다)
      if (!alive()) return;
      this.drop();
      console.error(e);
      this.error = errorParts(e, true, true);
      if (this.d.panelTab === 'cmp') this.p.render();
      else toast([mixSpan(this.error, undefined, true)], 'error', 8000, undefined, true);
    }
  }

  private opener(client: ParseWorkerClient): OpenSide {
    const base = { ...this.set.options, ...settingsOpenOptions(this.p.host.settings) };
    return async (k, files, bytes) => {
      const options = { ...base, ...k.extra };
      const rest = files.slice(1).map((f, i) => ({ name: f.name, bytes: bytes[i + 1]! }));
      const res = await client.open(files[0]!.name, bytes[0]!, { ...options, ...(rest.length ? { jobMain: files[0]!.name } : {}) }, undefined, rest);
      if (!k.has(res)) throw new Error(MISMATCH);
      return res;
    };
  }

  private async compare(alive: () => boolean): Promise<void> {
    const { p, d, set } = this;
    const { before, after } = set;
    // 583차: 두 쪽에 프로그램과 판이 섞여 있으면(문서의 갈래가 아닌 파일이 두 쪽에 다 있으면) 프로그램 묶음으로 보고, 판끼리의 줄만 판으로 견준다
    const mixed = [before, after].every((s) => s.files.some((f) => isPanelName(f.name) === set.kind.programs));
    if (mixed) set.kind = PROGRAMS;
    const { kind } = set;
    const panels = mixed ? (await import('./compare-panel')).PANELS : kind;
    if (!alive()) return;
    const auto = set.auto ?? (await pairSides(before, after, kind.programs, alive, () => this.stage('파일을 프로그램마다 가르는 중')));
    if (!auto) return;
    set.auto = auto;
    const { pairs, a, b, renamed, many = [], doubt } = mendPairs(auto, before, after, set.fix);
    set.renamed = renamed;
    set.pairs = pairs;
    set.many = many;
    const [x, y] = kind.programs ? [before.split, after.split] : [];
    // 두 쪽 다 프로그램 하나이거나, 연 작업의 부프로그램만 고쳐 다시 뽑은 것이면 그 작업끼리 견준다(578차 — 폴더마다 같은 이름이 있으면 이을 수 없어 묶음으로)
    // 585차: 프로그램 여럿을 함께 연 작업에 다른 프로그램 하나를 골랐으면 그것들을 합친 것일 때만 묶음이다(startCompare)
    const direct = after.files.length < 2 && after.folder === undefined;
    if (kind.programs && set.own && !mixed && !many.length && (direct || (!clashes(after.files) && x!.programs < 2 && (y!.programs < 2 || (!b.length && !pairs.some(([i]) => i === x!.mains[0])))))) {
      sayUnread(after);
      return begin(p, d, () => kind.view(p, d, after.files, null));
    }
    // 584차: 짝을 고치면 바뀐 줄만 다시 견준다(파일·짝·읽기 설정이 모두 그대로인 줄은 둔다)
    const how = this.how();
    const kept = new Map(set.how === how ? set.rows.map((r): [SetFile, SetRow] => [r.a[0]!, r]) : []);
    const known = new Map(set.how === how ? (set.strays ?? []).flatMap((r): [SetFile, SetRow][] => (isWhole(r) ? [[(r.a[0] ?? r.b[0])!, r]] : [])) : []);
    set.how = how;
    set.rows = [];
    set.strays = [];
    set.about = set.went = undefined;
    set.unsure = unsureRows(doubt, [before.files, after.files]);
    set.only = [a.map((i) => pathOf(before.files[i]!)), b.map((i) => pathOf(after.files[i]!))];
    const client = (this.client = new ParseWorkerClient());
    const partner = new Map(pairs);
    const units = this.units(pairs, many, x, y);
    const files = (side: SetSide, u: number[][]): readonly SetFile[] => (u.length > 1 ? [joined(side, u)] : u[0]!.map((i) => side.files[i]!));
    const open = this.opener(client);
    for (const [u, v] of units) {
      this.stage(`견주는 중 ${fmtInt(set.rows.length + 1)} / ${fmtInt(units.length)}`);
      const [a, b] = [files(before, u), files(after, v)];
      const mates = u.length + v.length > 2 ? [-1] : u[0]!.map((i) => v[0]!.indexOf(partner.get(i) ?? -1));
      const old = kept.get(a[0]!);
      if (old && same(old.a, a) && same(old.b, b) && same(old.mates, mates)) {
        set.rows.push(old);
        continue;
      }
      const r: SetRow = { kind: [a, b].every((l) => isPanelName(l[0]!.name)) ? panels : kind, a, b, text: null, count: 0, mates };
      try {
        const [x, y] = [await loadSide(r.a), await loadSide(r.b)];
        if (a.length !== b.length || mates.some((m, k) => m < 0 || !sameBytes(x[k]!, y[m]!))) {
          // 그만두었으면 끝낸 워커를 다시 만들지 않는다
          const own = alive() ? await open(r.kind, r.a, x) : null;
          const other = own && alive() ? await open(r.kind, r.b, y) : null;
          const got = other && (await r.kind.compare(own!, other, alive));
          if (got) {
            [r.text, r.count, r.seams] = got;
            Object.assign(r, got[3]);
            r.jobs = [own!.job ?? null, other.job ?? null];
            r.lines = [sheetLines(own!), sheetLines(other)];
          }
        }
      } catch (e) {
        r.text = errorParts(e, true, true);
        r.failed = true;
      }
      // 워커를 끝내면 기다리던 읽기가 실패로 온다 — 그만둔 것이라 적지 않는다
      if (!alive()) return client.dispose();
      set.rows.push(r);
    }
    if (!set.rows.some(isLost)) await this.stray([a, b], panels, open, known, alive);
    client.dispose();
    this.client = null;
    if (!alive()) return;
    set.moved = null;
    try {
      // 한 짝이라도 모으지 못했으면 하나뿐이라고 말할 수 없다
      const all = [...set.rows, ...set.strays];
      const got: [SetKind, MovedResult<SetRow>][] = [];
      if (!all.some(isLost))
        for (const k of new Set([kind, panels])) {
          const found = await sliced(k.moved(all, this.parted(set.strays)), alive);
          if (!alive()) return;
          if (found) got.push([k, found]);
        }
      set.moved = all.some(isLost)
        ? 'lost'
        : got.length
          ? {
              lines: got.flatMap(([, m]) => m.lines),
              sure: got.reduce((n, [, m]) => n + m.sure, 0),
              counts: new Map(got.flatMap(([, m]) => [...m.counts])),
              notes: got.flatMap(([k, m]) => k.rules([fmtInt(m.left[0]), fmtInt(m.left[1])])),
            }
          : null;
      if (!alive()) return;
    } catch (e) {
      // 메모리가 모자라면 짝마다의 결과만 적는다
      if (!alive()) return;
      console.error(e);
      set.moved = 'lost';
    }
    set.went = this.told([a, b]);
    set.about = this.doubted([a, b], doubt);
    this.busy = null;
    set.done = true;
    // 589차: 설정이나 파일을 바꿔 줄을 새로 지었어도 두 파일이 그대로인 짝은 고른 채로 둔다. 짝이 달라진 것만 풀고 몇 개인지 적는다
    if (set.batch) {
      const { picked, dropped = 0 } = set.batch;
      const kept = stillThere(picked, set.rows);
      set.batch = { ...set.batch, picked: new Set(kept), dropped: dropped + picked.size - kept.length };
    }
    if (d.panelTab === 'cmp') p.render();
    else
      toast([mixSpan(summaryOf(set))], 'info', 6000, {
        label: '견주기',
        run: () => {
          d.panelTab = 'cmp';
          p.host.togglePanel(true);
          p.render();
        },
      }, true);
  }

  /**
   * 589차: 짝이 없는 주 프로그램의 절삭을 모은다. 저쪽에 빠지거나 더해진 절삭이 없으면 읽지 않는다. 파일마다 한 번만 읽으므로 파일 수만큼이고, 모은 것이 많아지면
   * 저쪽에 같은 길이 없는 절삭은 바로 버린다(thin — 그런 것은 짝을 고쳐 다시 견줄 때 다시 읽는다).
   * 593차: 짝이 없는 판의 가공도(panels = 판끼리의 갈래). 가공은 판 하나에 많아야 수천 개라 버리지 않는다
   */
  private async stray(alone: readonly [readonly number[], readonly number[]], panels: SetKind, open: OpenSide, known: ReadonlyMap<SetFile, SetRow>, alive: () => boolean): Promise<void> {
    const { set } = this;
    const { kind } = set;
    const ways = [new Ways(), new Ways()] as const;
    /** 쪽마다 빠지거나 더해진 가공이 있는가 */
    const holes = [false, false];
    let size = 0;
    const note = (r: SetRow): void => {
      if (r.loose && r.loose !== 'lost')
        r.loose.forEach((l, s) => {
          if (l) ways[s]!.add(l), (size += l.n);
        });
      if (r.panels && r.panels !== 'lost') r.panels.forEach((l, s) => (holes[s] ||= !!l?.n));
    };
    set.rows.forEach(note);
    const list = ([set.before, set.after] as const).map((side, s) => {
      const mains = new Set(side.split?.mains);
      return alone[s]!.flatMap((i): [SetKind, readonly SetFile[]][] => {
        const f = side.files[i]!;
        if (isPanelName(f.name)) return panels.programs ? [] : [[panels, [f]]];
        return mains.has(i) ? [[kind, side.split!.files(i).map((k) => side.files[k]!)]] : [];
      });
    });
    let n = 0;
    // 적은 쪽부터: 많은 쪽을 읽을 때는 저쪽의 길을 모두 안다
    for (const [turn, s] of (list[0]!.length <= list[1]!.length ? ([0, 1] as const) : ([1, 0] as const)).entries()) {
      const o = s ? 0 : 1;
      const far = ways[o];
      for (const [kind, files] of list[s]!) {
        n++;
        const all = turn > 0 || !list[o]!.some((l) => l[0] === kind);
        if (all && !(kind.programs ? far.any : holes[o])) continue;
        this.stage(`짝이 없는 파일 보는 중 ${fmtInt(n)} / ${fmtInt(list[0]!.length + list[1]!.length)}`);
        const old = known.get(files[0]!);
        const r: SetRow = old && same(s ? old.b : old.a, files) ? old : { kind, a: s ? [] : files, b: s ? files : [], text: null, count: 0, mates: [] };
        if (r !== old) {
          try {
            const res = await open(kind, files, await loadSide(files));
            if (alive()) Object.assign(r, await kind.stray(res, s, alive));
            r.jobs = s ? [null, res.job ?? null] : [res.job ?? null, null];
          } catch (e) {
            r.text = errorParts(e, true, true);
            r.failed = true;
          }
          if (!alive()) return;
        }
        if (all && size > THIN && r.loose && r.loose !== 'lost') r.loose = r.loose.map((l) => l && thin(l, far)) as [Loose | null, Loose | null];
        note(r);
        set.strays!.push(r);
      }
    }
  }

  /** 사용자가 짝을 끊어 지금 둘 다 짝이 없는 파일들: 서로 옮긴 가공으로 잇지 않는다 */
  private parted(strays: readonly SetRow[]): Map<SetRow, SetRow[]> {
    const { before, after, fix } = this.set;
    const at = [before, after].map((side, s) => {
      const keys = new Map(fileKeys(side.files).map((k, i) => [side.files[i]!, k]));
      return new Map(strays.flatMap((r) => ((s ? r.b : r.a).length ? [[keys.get((s ? r.b : r.a)[0]!)!, r] as const] : [])));
    });
    const out = new Map<SetRow, SetRow[]>();
    for (const [x, y] of fix.cut)
      for (const k of x.split('\n')) {
        const r = at[0]!.get(k);
        if (r) out.set(r, [...(out.get(r) ?? []), ...y.split('\n').flatMap((q) => at[1]!.get(q) ?? [])]);
      }
    return out;
  }

  /** 짝이 없는 파일마다 덧붙일 글: 다른 파일로 옮긴 가공이 있으면 그 수와 나머지, 읽지 못했으면 까닭 */
  private told(alone: readonly [readonly number[], readonly number[]]): FileSet['about'] {
    const { before, after, strays = [], moved } = this.set;
    const counts = moved && moved !== 'lost' ? moved.counts : new Map<SetRow, number>();
    return ([before, after] as const).map((side, s) => {
      const at = new Map(alone[s]!.map((i, k) => [side.files[i]!, k]));
      return new Map(
        strays.flatMap((r): [number, Mixed][] => {
          const file = (s ? r.b : r.a)[0];
          if (!file) return [];
          // 까닭을 틀에 끼우지 않고 잇는다(표의 칸에서도 까닭까지 옮겨지게)
          if (r.failed) return [[at.get(file)!, joinMixed([['견주지 못함'], r.text!])]];
          const n = counts.get(r);
          const l = looseIn(r, s as 0 | 1);
          if (!n || !l) return [];
          return [[at.get(file)!, [r.kind.went(s as 0 | 1, fmtInt(n), fmtInt(l.n + ((l as Loose).gone ?? 0) - n))]]];
        }),
      );
    }) as unknown as FileSet['about'];
  }

  /** 거기에 정하지 못한 짝의 까닭까지(표와 인쇄 — 화면에는 따로 적는다) */
  private doubted(alone: readonly [readonly number[], readonly number[]], doubt: Paired['doubt']): FileSet['about'] {
    const { before, after, went } = this.set;
    return ([before, after] as const).map((_, s) => {
      const name = (k: number): Mixed => [fileText(pathOf((s ? before : after).files[k]!))];
      return new Map(
        alone[s]!.flatMap((i, k): [number, Mixed][] => {
          const d = doubt?.[s as 0 | 1].get(i);
          const l = [...(d ? [d.to.length < 2 ? joinMixed([name(d.to[0]!), whyText(d, name)], ' — ') : whyText(d, name)] : []), ...(went?.[s as 0 | 1].has(k) ? [went[s as 0 | 1].get(k)!] : [])];
          return l.length ? [[k, joinMixed(l)]] : [];
        }),
      );
    }) as unknown as FileSet['about'];
  }

  render(body: HTMLElement): void {
    const { p, d, set } = this;
    const { kind } = set;
    const again = (to: Partial<FileSet>): void => begin(p, d, () => new SetView(p, d, { ...set, own: false, rows: [], renamed: [], many: [], auto: undefined, done: false, ...to }));
    const button = (label: string, run: () => void): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const pick = (label: string, side: 'before' | 'after'): HTMLElement => button(label, () => pickFiles(p, (files) => again({ [side]: { files }, swap: false })));
    const folder = (label: string, side: 'before' | 'after'): HTMLElement | null => (canPickFolder(p) ? button(label, () => pickFolder(p, (to) => again({ [side]: to, swap: false }))) : null);
    const [m, n] = [set.before.other ?? 0, set.after.other ?? 0];
    const unread = [...(set.before.unread ?? []), ...(set.after.unread ?? [])];
    const off = h('button', { class: 'btn small', type: 'button' }, this.busy ? '그만두기' : '견주기 끄기');
    off.addEventListener('click', () => {
      this.drop();
      delete d.compare;
      d.panelTab = 'info';
      p.render();
    });
    // 581차: 결과를 표로(다른 짝만 보이는 화면과 달리 같은 짝·짝이 없는 파일까지 한 줄씩)
    const label = '결과 CSV로 저장';
    const save = set.done && h('button', { class: 'btn small', type: 'button' }, label);
    if (save) save.addEventListener('click', () => docLate().withExport(label, (m) => m.saveSet(d, set, mended(set), set.moved && set.moved !== 'lost' ? set.moved.lines : [])));
    body.append(
      group(
        kind.title,
        ...sideRows(set),
        h('p', { class: 'hint', id: 'cmp-status', role: 'status' }, this.busy ?? mixSpan(this.error ?? summaryOf(set))),
        m + n ? h('p', { class: 'hint' }, `NC 파일이 아니라 읽지 않은 파일: 바꾸기 전 ${fmtInt(m)}개, 바뀐 뒤 ${fmtInt(n)}개`) : null,
        unread.length ? names('폴더에서 읽지 못한 것', unread) : null,
        h('p', { class: 'hint' }, kind.hint),
        h(
          'div',
          { class: 'share-actions' },
          pick('바꾸기 전 파일 고르기', 'before'),
          pick('바뀐 뒤 파일 고르기', 'after'),
          folder('바꾸기 전 폴더 고르기', 'before'),
          folder('바뀐 뒤 폴더 고르기', 'after'),
          set.swap && set.done ? button('앞뒤 바꾸기', () => again({ before: set.after, after: set.before, ...(set.batch ? { batch: { ...set.batch, picked: new Set([...set.batch.picked].map((r) => ({ ...r, a: r.b, b: r.a }))) } } : {}), fix: { link: set.fix.link.map(turned), cut: set.fix.cut.map(turned) } })) : null,
          save,
          off,
        ),
      ),
    );
    if (!set.done) return;
    const list = <T>(title: string, key: string, of: readonly T[], item: (r: T) => HTMLElement): void => {
      if (of.length) body.append(group(title, ...docLate().moreList(d, key, h('ul', { class: 'warn-list' }), of.length, 100, (i) => h('li', {}, item(of[i]!)))));
    };
    const open = (r: SetRow, text: Mixed): HTMLElement => {
      const b = h('button', { class: 'warn-item', type: 'button', title: kind.tip }, mixSpan(rowName(r), 'ln'), mixSpan(text, 'msg'));
      b.addEventListener('click', () => void openPair(p, d, set, r));
      return b;
    };
    // 585차: 나눈 프로그램을 이은 줄은 같아도 적는다(무엇을 이었고 무엇을 세지 않았는지)
    const chains = set.rows.filter((r) => !r.failed && isChain(r));
    list(CHAINS, 'cmpchain', chains, (r) => open(r, rowText(r)));
    if (chains.length) body.lastElementChild!.append(h('p', { class: 'hint' }, CHAIN_NOTE));
    list(kind.heading, 'cmpset', differing(set).filter((r) => !isChain(r)), (r) => open(r, r.text!));
    const { moved } = set;
    if (moved === 'lost') body.append(group(MOVED_CUTS, h('p', { class: 'hint' }, MOVED_LOST)));
    else if (moved) {
      for (const sure of [true, false])
        list(sure ? MOVED_CUTS : MAYBE_CUTS, sure ? 'cmpmoved' : 'cmpmaybe', moved.lines.filter((l) => l.sure === sure), (l) => {
          // 빠진 자리의 짝을 연다. 없어진 파일에서 옮긴 것은 더해진 자리의 짝을, 둘 다 짝이 없으면 그 두 파일을
          const [[from, line], [to, other]] = [l.from, l.to];
          const [r, seek, tip]: [SetRow, FileSet['seek'], string] = from.b.length
            ? [from, [line, 0], '누르면 빠진 자리를 열어 보입니다']
            : to.a.length
              ? [to, [other, 1], '누르면 더해진 자리를 열어 보입니다']
              : [{ ...from, b: to.b }, undefined, '누르면 두 파일을 열어 견줍니다'];
          const b = h('button', { class: 'warn-item', type: 'button', title: tip }, mixSpan(l.where, 'ln'), mixSpan(l.text, 'msg'));
          b.addEventListener('click', () => void openPair(p, d, set, r, seek));
          return b;
        });
      body.lastElementChild!.append(...moved.notes.map((t) => h('p', { class: 'hint' }, t)));
    }
    list('견주지 못한 파일', 'cmpbad', set.rows.filter((r) => r.failed), (r) => mixSpan(mix`${rowName(r)}: ${r.text!}`, undefined, true));
    list('옮기거나 이름이 바뀐 파일', 'cmpname', set.renamed, (r) => h('span', {}, mixSpan(pairName(r.a, r.b)), ': ', h('span', {}, r.text)));
    // 598차: 이름과 내용이 어긋나 짓지 않은 짝. 누르면 「짝 고치기」에 그 두 파일을 골라 둔다
    const unsure = set.unsure ?? [];
    list(UNSURE, 'cmpunsure', unsure, (u) => {
      const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 「짝 고치기」에 두 파일을 골라 둡니다' }, mixSpan(u.who, 'ln'), mixSpan(u.text, 'msg'));
      b.addEventListener('click', () => this.aim(u.pick));
      return b;
    });
    if (unsure.length) {
      const once = [new Set<number>(), new Set<number>()] as const;
      const named = unsure.filter(({ byName, pick: [i, j] }) => byName && !once[0].has(i) && !once[1].has(j) && once[0].add(i) && once[1].add(j));
      const all = named.length > 1 && button(`이름이 맞는 ${fmtInt(named.length)}쌍 모두 잇기`, () => this.linkAll(named));
      body.lastElementChild!.append(
        ...(all ? [h('div', { class: 'share-actions' }, all)] : []),
        h('p', { class: 'hint' }, '이름과 내용이 서로 다르게 말하거나 근거가 모자라 짓지 않은 짝입니다. 맞는 짝이면 눌러서 「짝 고치기」에서 이으십시오.'),
      );
    }
    const only = onlyRows({ ...set, about: set.went });
    if (only.length) body.append(group('짝이 없는 파일', ...only));
    if (set.rows.length) body.append(this.batching());
    this.mending(body);
  }

  /** 588차: 한꺼번에 담는 일의 진행 글(하고 있지 않으면 null)과, 마지막에 그린 그 칸을 맞추는 함수 */
  private batch: string | null = null;
  private paint: () => void = () => {};

  /** 588차: 고른 짝마다의 차이표와 작업 시트를 한 문서로 인쇄하거나 표 하나로 저장한다(만들기는 누를 때 받는 set-sheet.ts) */
  private batching(): HTMLElement {
    const { p, d, set } = this;
    const b = (set.batch ??= { which: 'changed', sheet: 'after', cut: false, picked: new Set() });
    const status = h('p', { class: 'hint', id: 'cmp-batch', role: 'status' });
    const picks = h('div', { role: 'group', 'aria-label': '담을 짝 고르기' }, ...docLate().moreList(d, 'cmppick', h('ul', { class: 'warn-list job-files', role: 'list' }), set.rows.length, 100, (i) => {
      const r = set.rows[i]!;
      const cb = h('input', { type: 'checkbox' });
      cb.checked = b.picked.has(r);
      cb.addEventListener('change', () => {
        b.picked[cb.checked ? 'add' : 'delete'](r);
        delete b.dropped;
        this.paint();
      });
      return h('li', {}, h('label', { class: 'group-item' }, cb, h('span', { class: 'name' }, mixSpan(rowName(r)), ' · ', mixSpan(rowText(r), undefined, r.failed))));
    }));
    const print = h('button', { class: 'btn small', type: 'button' }, `${PRINT_PAIRS}…`);
    const save = h('button', { class: 'btn small', type: 'button' }, SAVE_PAIRS);
    const stop = h('button', { class: 'btn small', type: 'button' }, '그만두기');
    this.paint = () => {
      const n = chosen(set).length;
      const lost = b.which === 'picked' && b.dropped;
      status.textContent = this.batch ?? [`담을 짝 ${fmtInt(n)}개`, ...(lost ? [`짝이 달라져 고른 것에서 뺀 짝 ${fmtInt(lost)}개`] : []), ...(n ? [`인쇄하면 약 ${fmtInt(pagesOf(set))}쪽`] : [])].join(' · ');
      picks.hidden = b.which !== 'picked';
      print.disabled = save.disabled = !n;
      // 만드는 동안에도 누른 버튼에 초점이 남게 막지 않고 흐리게만
      for (const el of [print, save]) el.setAttribute('aria-disabled', String(!!this.batch));
      withCut.disabled = b.sheet === 'none';
      if (!this.batch && document.activeElement === stop) print.focus({ preventScroll: true });
      stop.hidden = !this.batch;
    };
    const choose = <K extends 'which' | 'sheet'>(label: string, key: K, of: readonly (readonly [Batch[K], string])[]): HTMLElement => {
      const s = h('select', { class: 'select', 'aria-label': label }, ...of.map(([v, t]) => h('option', { value: v }, t)));
      s.value = b[key];
      s.addEventListener('change', () => {
        b[key] = s.value as Batch[K];
        this.paint();
      });
      return h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), s);
    };
    const withCut = h('input', { type: 'checkbox' });
    withCut.checked = b.cut;
    withCut.addEventListener('change', () => (b.cut = withCut.checked));
    const cut = set.kind.programs && p.host.simLoader ? [h('label', { class: 'group-item opt' }, withCut, h('span', { class: 'name' }, '깎는 양과 닿은 줄도 싣기')), h('p', { class: 'hint' }, '인쇄할 때 작업 시트마다 그 프로그램을 끝까지 한 번 깎아 봅니다. 소재는 그 파일에 적힌 것이고, 없으면 절삭 범위로 어림합니다. 공구는 깎기 탭에서 정한 것입니다.')] : [];
    print.addEventListener('click', () => void this.gather(false));
    save.addEventListener('click', () => void this.gather(true));
    stop.addEventListener('click', () => {
      this.drop();
      this.paint();
    });
    this.paint();
    return group(
      '한꺼번에 인쇄·저장',
      h('p', { class: 'hint' }, '첫 쪽에 짝 목록을, 그 뒤에 짝마다 차이표와 작업 시트를 새 쪽에 담습니다. 바뀐 짝에는 견주지 못한 짝도 들어갑니다. CSV에는 차이마다 한 줄과 공구 표(판재는 가공 표)를 표 하나에 담습니다.'),
      choose('담을 짝', 'which', [['changed', '바뀐 짝만'], ['picked', '고른 짝'], ['all', '모두']]),
      picks,
      choose('작업 시트', 'sheet', [['after', '바뀐 뒤 파일'], ['both', '두 파일 모두'], ['none', '넣지 않음']]),
      ...cut,
      status,
      h('div', { class: 'share-actions' }, print, save, stop),
    );
  }

  private async gather(csv: boolean): Promise<void> {
    const { p, d, set, run } = this;
    const alive = (): boolean => this.run === run && d.compare === this && p.doc === d;
    if (this.batch !== null || !alive()) return;
    const rows = chosen(set);
    const { sheet, cut } = set.batch!;
    const say = (n: number, percent?: number): void => {
      this.batch = `견주는 중 ${fmtInt(n)} / ${fmtInt(rows.length)}`;
      if (percent !== undefined) this.batch += ` · 깎는 양을 재는 중 ${percent}%`;
      this.paint();
    };
    say(1);
    const name = csv ? SAVE_PAIRS : PRINT_PAIRS;
    try {
      const m = await import('./set-sheet').catch((e: unknown) => {
        console.error(e);
        if (alive()) loadFailed(name, () => void this.gather(csv));
      });
      if (!m || !alive()) return;
      loadDone(name);
      const client = (this.client = new ParseWorkerClient());
      try {
        await (csv ? m.savePairs : m.printPairs)({ p, d, set, rows, sheet, cut, open: this.opener(client), alive, say });
      } finally {
        client.dispose();
      }
    } catch (e) {
      // 워커를 끝내면 기다리던 읽기가 실패로 온다 — 그만둔 것이라 말하지 않는다
      if (!alive()) return;
      console.error(e);
      const why = errorParts(e, true, true);
      toast([mixSpan(csv ? mix`파일을 저장하지 못했습니다: ${why}` : mix`작업 시트를 만들지 못했습니다: ${why}`, undefined, true)], 'error', 8000);
    } finally {
      if (this.run === run) {
        this.batch = this.client = null;
        this.paint();
      }
    }
  }

  /** 598차: 「짝 고치기」의 두 고르개에 그 파일들을 골라 두고 「짝으로 잇기」로 데려간다(고르개를 그릴 때 채운다) */
  private aim: (pick: Unsure['pick']) => void = () => {};
  /** 이름이 맞는 쌍을 한꺼번에 잇는다(다 견줄 때까지 버튼이 남아 있어 두 번 눌러도 한 번만) */
  private linkAll(list: readonly Unsure[]): void {
    const { before, after, fix } = this.set;
    const [x, y] = [fileKeys(before.files), fileKeys(after.files)];
    const link = list.map(({ pick: [i, j] }) => [x[i]!, y[j]!] as const).filter((k) => !fix.link.some((l) => sameKey(l, k)));
    if (link.length) this.mend({ link: [...fix.link, ...link], cut: fix.cut });
  }

  /** 585차: 「차례에 더하기」로 고른 파일(열쇠) — 쪽마다. 잇거나 짝을 고치면 비운다 */
  private readonly queue: [string[], string[]] = [[], []];
  /** 586차: 불러온 CSV에서 얹지 못한 짝(짝을 또 고치면 지운다) */
  private left: readonly (readonly [string, string])[] = [];

  /**
   * 584차: 짝 고치기 — 짝이 없는 파일 둘을 골라 잇고, 이은 짝을 골라 끊는다.
   * 585차: 한쪽에 짝이 없는 프로그램이 둘 이상이면 돌리는 차례대로 더해 다른 쪽의 하나와, 586차부터 다른 쪽에서 같은 방법으로 고른 여럿과 잇는다
   */
  private mending(body: HTMLElement): void {
    const { set, queue } = this;
    const { pairs, fix, many = [] } = set;
    const sides = [set.before, set.after] as const;
    const [x, y] = [fileKeys(set.before.files), fileKeys(set.after.files)];
    const keys = [x, y] as const;
    const paired = [new Set([...pairs.map(([i]) => i), ...many.flatMap((t) => t[0])]), new Set([...pairs.map(([, j]) => j), ...many.flatMap((t) => t[1])])] as const;
    const alone = [x.flatMap((_, i) => (paired[0].has(i) ? [] : [i])), y.flatMap((_, j) => (paired[1].has(j) ? [] : [j]))] as const;
    const parts: (HTMLElement | null)[] = [];
    // 파일 이름은 옮기지 않는다
    const choose = (label: string, of: readonly (readonly [number, string])[]): [HTMLSelectElement, HTMLElement] => {
      const s = h('select', { class: 'select', 'aria-label': label });
      for (const [v, t] of of) s.append(h('option', { value: String(v), translate: 'no' }, t));
      return [s, h('label', { class: 'prop-row edit', style: 'grid-template-columns: minmax(0, 1fr); gap: 2px; margin-top: 8px' }, h('span', { class: 'k' }, label), s)];
    };
    const act = (label: string, run: () => void, off = false): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button', disabled: off }, label);
      b.addEventListener('click', run);
      return h('div', { class: 'share-actions' }, b);
    };
    if (alone[0].length && alone[1].length) {
      const at = keys.map((l) => new Map(l.map((k, i) => [k, i])));
      const pick = sides.map((side, s) => {
        const label = s ? '바뀐 뒤 파일' : '바꾸기 전 파일';
        const [el, row] = choose(label, alone[s]!.filter((i) => !queue[s]!.includes(keys[s]![i]!)).map((i) => [i, pathOf(side.files[i]!)]));
        const box = h('div', {});
        const join = h('button', { class: 'btn small', type: 'button' }, '차례에 더하기');
        // 판재 파일은 잇지 못한다
        const programs = set.kind.programs && alone[s]!.filter((i) => !isPanelName(side.files[i]!.name)).length > 1;
        const list = h('ol', { class: 'warn-list job-files', role: 'list', 'aria-label': s ? '바뀐 뒤 프로그램을 돌리는 차례' : '바꾸기 전 프로그램을 돌리는 차례' });
        const redraw = (): void => {
          join.disabled = !el.options.length || isPanelName(side.files[Number(el.value)]?.name ?? '');
          list.hidden = !queue[s]!.length;
          list.replaceChildren(
            ...queue[s]!.map((k, n) => {
              const name = pathOf(side.files[at[s]!.get(k)!]!);
              const off = h('button', { class: 'btn small', type: 'button' }, '빼기');
              off.setAttribute('aria-label', `${fmtInt(n + 1)}번째 빼기`);
              off.addEventListener('click', () => {
                queue[s]!.splice(n, 1);
                const o = h('option', { value: String(at[s]!.get(k)!), translate: 'no' }, name);
                el.append(o);
                both();
                ((list.querySelectorAll('button')[Math.min(n, queue[s]!.length - 1)] as HTMLElement | undefined) ?? join).focus({ preventScroll: true });
              });
              return h('li', {}, h('span', { class: 'ln' }, fmtInt(n + 1)), ' ', fileSpan(name, 'msg'), ' ', off);
            }),
          );
        };
        el.addEventListener('change', () => both());
        join.addEventListener('click', () => {
          const o = el.selectedOptions[0];
          if (!o) return;
          queue[s]!.push(keys[s]![Number(o.value)]!);
          const next = o.nextElementSibling ?? o.previousElementSibling;
          o.remove();
          if (next) (next as HTMLOptionElement).selected = true;
          both();
          if (join.disabled) (list.querySelector('button:last-of-type') as HTMLElement | null)?.focus({ preventScroll: true });
        });
        box.append(row, ...(programs ? [h('div', { class: 'share-actions' }, join), list] : []));
        return { el, box, redraw };
      });
      const link = act('짝으로 잇기', () => {
        // 차례에 더한 것이 있으면 그것들, 없으면 고른 하나
        const k = [0, 1].map((s) => (queue[s]!.length ? queue[s]!.join('\n') : keys[s]![Number(pick[s]!.el.value)]!)) as [string, string];
        // 598차: 다시 견주는 동안에도 누를 수 있으므로, 그릴 때가 아니라 지금의 고친 짝에 더한다(앞에 이은 것을 잃었다)
        this.mend({ link: [...set.fix.link.filter((c) => !sameKey(c, k)), k], cut: set.fix.cut.filter((c) => !sameKey(c, k)) });
      });
      const both = (): void => {
        for (const q of pick) q.redraw();
        (link.firstElementChild as HTMLButtonElement).disabled = pick.some((q, s) => !queue[s]!.length && !q.el.value);
      };
      both();
      for (const q of pick) parts.push(q.box);
      parts.push(link);
      this.aim = (to) => {
        // 차례에 더해 둔 것이 고른 것보다 앞서므로 되돌린다
        pick.forEach(({ el }, s) => {
          for (const k of queue[s]!.splice(0)) el.append(h('option', { value: String(at[s]!.get(k)!), translate: 'no' }, pathOf(sides[s]!.files[at[s]!.get(k)!]!)));
          el.value = String(to[s]);
        });
        both();
        const b = link.firstElementChild as HTMLElement;
        // 버튼을 아래에 두어 고른 두 파일이 그 위로 보이게
        b.scrollIntoView({ block: 'end' });
        b.focus({ preventScroll: true });
      };
    }
    if (pairs.length + many.length) {
      const sure = new Set(set.renamed.map((r) => r.a));
      // 이은 것, 짐작한 짝과 직접 이은 짝을 앞에
      const order: Tie[] = [...many, ...pairs.filter(([i]) => sure.has(set.before.files[i]!)).map(([i, j]): Tie => [[i], [j]]), ...pairs.filter(([i]) => !sure.has(set.before.files[i]!)).map(([i, j]): Tie => [[i], [j]])];
      const [s, el] = choose('지은 짝', order.map((t, n) => {
        const [a, b] = t.map((l, k) => l.map((i) => pathOf(sides[k]!.files[i]!)).join(' + '));
        return [n, t[0].length + t[1].length === 2 && samePath(set.before.files[t[0][0]!]!, set.after.files[t[1][0]!]!) ? a! : `${a} → ${b}`];
      }));
      parts.push(el, act('짝 끊기', () => {
        const t = order[Number(s.value)]!;
        const k = t.map((l, n) => l.map((i) => keys[n]![i]!).join('\n')) as [string, string];
        this.mend({ link: set.fix.link.filter((c) => !sameKey(c, k)), cut: [...set.fix.cut.filter((c) => !sameKey(c, k)), k] });
      }));
    }
    if (!parts.length) return;
    if (fix.link.length + fix.cut.length) parts.push(act('고친 짝 모두 되돌리기', () => this.mend({ link: [], cut: [] })));
    body.append(
      group(
        '짝 고치기',
        h('p', { class: 'hint' }, '짝이 없는 파일 둘을 직접 잇거나 잘못 지은 짝을 끊습니다. 다른 짝은 그대로이고, 파일을 다시 고르거나 앞뒤를 바꿔도 고친 짝은 남습니다.'),
        set.kind.programs && alone[0].length && alone[1].length && alone[0].length + alone[1].length > 2
          ? h('p', { class: 'hint' }, '한 부품을 공정마다 나눈 프로그램은 돌리는 차례대로 「차례에 더하기」로 고른 뒤, 다른 쪽의 프로그램 하나나 같은 방법으로 고른 여럿과 이으십시오.')
          : null,
        ...parts,
        act('저장한 CSV에서 고친 짝 불러오기', () => pickFiles(this.p, (files) => void this.restore(files), false, '.csv')),
        this.left.length ? change('얹지 않은 고친 짝', joinMixed(this.left.map(([a, b]) => mix`${fileText(a)} → ${fileText(b)}`))) : null,
        h('p', { class: 'hint' }, '고친 짝은 이 기기에 저장하지 않고 「결과 CSV로 저장」한 표에 적습니다. 같은 폴더를 다시 고른 뒤 그 표를 고르면 고친 짝만 되살립니다.'),
      ),
    );
  }

  /** 586차: 저장한 결과 CSV의 고친 짝을 지금 고친 것 위에 얹는다. 파일이 없어졌거나 이름이 바뀐 짝은 얹지 않고 몇 개인지와 이름을 말한다 */
  private async restore(files: readonly File[]): Promise<void> {
    const { set, run } = this;
    const keys = [fileKeys(set.before.files), fileKeys(set.after.files)] as const;
    const got: NonNullable<ReturnType<typeof readFixes>>[] = [];
    try {
      for (const f of files) {
        const r = readFixes(new Uint8Array(await f.arrayBuffer()), keys);
        if (r) got.push(r);
      }
    } catch (e) {
      console.error(e);
      return toast([mixSpan(errorParts(e, true, true), undefined, true)], 'error', 8000);
    }
    // 읽는 사이에 다시 고르거나 다른 문서를 열었으면 버린다
    if (this.run !== run || this.d.compare !== this || this.p.doc !== this.d) return;
    if (!got.length) return toast('고친 짝이 적혀 있지 않은 파일입니다. 짝을 고친 뒤 「결과 CSV로 저장」한 파일을 고르십시오.', 'info', 8000);
    const fix = { link: [...set.fix.link], cut: [...set.fix.cut] };
    let n = 0;
    for (const r of got)
      for (const [to, from, list] of [['cut', 'link', r.cut], ['link', 'cut', r.link]] as const)
        for (const k of list) {
          for (const w of [to, from]) fix[w] = fix[w].filter((c) => !sameKey(c, k));
          fix[to].push(k);
          n++;
        }
    const left = got.flatMap((r) => r.left);
    if (n) this.mend(fix);
    this.left = left;
    if (!n) this.p.render();
    const told: Mixed[] = n ? [[`되살린 짝 ${fmtInt(n)}개`]] : [];
    if (left.length) told.push([`파일이 없거나 이름이 바뀌어 얹지 않은 짝 ${fmtInt(left.length)}개`]);
    toast([mixSpan(joinMixed(told))], 'info', 8000);
  }

  /** 짝을 고치고 바뀐 줄만 다시 견준다. 다 견줄 때까지 앞 결과를 그대로 보여 초점이 버튼에 남는다(과정은 상태 줄에) */
  private mend(fix: Fixes): void {
    this.queue[0].length = this.queue[1].length = 0;
    this.left = [];
    Object.assign(this.set, { fix, own: false, done: false });
    void this.start();
  }
}
const turned = ([x, y]: readonly [string, string]): readonly [string, string] => [y, x];
