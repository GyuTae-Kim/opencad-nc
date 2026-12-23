/**
 * 파일 여러 개를 견주는 「견주기」 탭: 바꾸기 전 묶음과 바뀐 뒤 묶음에서 이름이 같은 짝끼리 하나씩 읽어 견주고(글이 같으면 읽지 않는다) 다른 것만 적는다.
 * 줄을 누르면 그 짝을 열어 하나씩 본다. 결과는 짝마다 글 하나뿐이라 파일이 많아도 메모리가 늘지 않는다.
 *
 * 578차 판재 여러 장(compare-panel.ts) · 580차 프로그램 여러 개(compare-ui.ts — 부르는 파일까지가 한 줄, src/programs.ts). 다른 것은 SetKind뿐이다.
 * 583차 폴더째(folder.ts가 모은 파일 — 상대 경로로 짝짓고, 남은 것은 옮긴 파일·이름을 바꾼 파일을 src/pairing.ts로): 프로그램과 판이 섞인 폴더는 줄마다 갈래가 다르다
 * 584차 짝 고치기: 짝이 없는 파일을 직접 잇거나 짝을 끊는다(Fixes). 자동으로 다 짝지은 뒤에 고치므로 다른 짝은 그대로이고, 바뀐 줄만 다시 견준다
 */
import type { Scene3d } from 'opencad-viewer3d';
import { ParseWorkerClient } from './client';
import { MISMATCH, PROGRAMS, begin, change, names, sliced } from './compare-ui';
import { docLate } from './core';
import type { NcDoc } from './doc';
import { h, mixSpan, toast } from './dom';
import { fileList, fileText, joinMixed, mix, type Mixed } from './filetext';
import { clashes, pathOf, samePath, sayUnread } from './folder';
import { fmtCount, fmtInt } from './format';
import { canPickFolder, group, pickFiles, pickFolder, row, type InfoPanel } from './panel-info';
import { errorParts, type NcOpenOptions, type ParseResult } from './protocol';
import { settingsOpenOptions } from './settings';
import { hardlyShared, isPanelName, nameKey, pairContents, pairMoved, pairNames, sketchOf, type Sketch } from '../pairing';
import { readLinks, splitPrograms, type ProgramSplit } from '../programs';
import { fromUtf16 } from '../text';

/** 묶음의 파일(연 문서는 다시 읽기와 같은 글로 지은 것) */
export interface SetFile extends Pick<File, 'name' | 'arrayBuffer'> {
  /** 583차: 폴더째 고른 파일의 상대 경로(맨 위 폴더 이름은 뺌)와 그 파일 */
  path?: string;
  file?: File;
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
 * 584차: 사용자가 고친 짝 — [바꾸기 전 파일, 바뀐 뒤 파일]의 열쇠(fileKeys). 파일이 아니라 경로로 적어 한쪽을 다시 골라도 남는다(그 파일이 없는 동안은 쉰다)
 */
export interface Fixes {
  link: readonly (readonly [string, string])[];
  cut: readonly (readonly [string, string])[];
}
interface SetRow {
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
  /** 다른 점의 글과 차이 수(같으면 null, 그만두었으면 undefined) */
  compare(a: ParseResult, b: ParseResult, alive: () => boolean): Promise<readonly [Mixed, number] | null | undefined>;
  /** 한 짝의 견주기 */
  view(p: InfoPanel, d: NcDoc, files: readonly SetFile[], set: FileSet | null): NonNullable<NcDoc['compare']>;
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
  done: boolean;
  /** 584차: 고친 짝. auto = 고치기 전의 자동 짝(두 쪽이 그대로인 동안), pairs = 고친 뒤의 짝, how = 줄을 읽은 설정 */
  fix: Fixes;
  auto?: Paired;
  pairs: [number, number][];
  how?: string;
}

/** 짝의 이름: 옮기거나 이름을 바꿨으면 「앞 → 뒤」 */
const pairName = (x: SetFile, y: SetFile): Mixed => (samePath(x, y) ? [fileText(pathOf(x))] : mix`${fileText(pathOf(x))} → ${fileText(pathOf(y))}`);
const rowName = (r: SetRow): Mixed => pairName(r.a[0]!, r.b[0]!);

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
}

/**
 * 파일을 짝짓는다(그만두었으면 null): 경로가 같은 것, 폴더만 다른 것, 이름이 다른 것의 차례로(src/pairing.ts). 뒤의 둘이 있을 때만 파일의 손자국을 뜬다.
 * links = 부르는 관계도 읽는가. 파일을 읽어야 하면 reading을 먼저 부른다
 */
export async function pairSides(before: SetSide, after: SetSide, links: boolean, alive: () => boolean, reading?: () => void): Promise<Paired | null> {
  const paths = [before.files.map(pathOf), after.files.map(pathOf)] as const;
  const first = pairNames(...paths);
  const moved = pairMoved(paths, first.a, first.b);
  const gone = [new Set(moved.map(([i]) => i)), new Set(moved.map(([, j]) => j))] as const;
  let a = first.a.filter((i) => !gone[0].has(i));
  let b = first.b.filter((j) => !gone[1].has(j));
  // 한쪽이라도 폴더째 고른 것이 아니면 경로를 모르니 옮겼다고 하지 않는다
  const known = before.folder !== undefined && after.folder !== undefined;
  const look = (known && moved.length > 0) || (a.length > 0 && b.length > 0);
  if (links || look) {
    reading?.();
    for (const side of [before, after]) if (!(await readSide(side, links, look, alive))) return null;
  }
  const [x, y] = [before.sketches, after.sketches];
  const told: [number, Renamed][] = [];
  const say = (i: number, j: number, text: string): void => {
    told.push([i, { a: before.files[i]!, b: after.files[j]!, text }]);
  };
  if (known && moved.length) {
    const other = hardlyShared([x!, y!], moved);
    moved.forEach(([i, j], k) => say(i, j, other[k] ? '이름만 같음(같은 좌표 줄이 거의 없음)' : '폴더가 바뀜'));
  }
  const found = look ? pairContents([x!, y!], a, b) : [];
  for (const [i, j, part] of found) {
    // 같은 이름이 여러 폴더에 있어 내용으로 가린 것은 폴더만 바뀌었다
    const only = nameKey(before.files[i]!.name) === nameKey(after.files[j]!.name);
    const share = part === null ? '' : fmtInt(Math.floor(part * 100));
    say(i, j, only ? (share ? `폴더가 바뀜 — 좌표 줄 ${share}% 같음` : '폴더가 바뀜 — 내용이 같음') : share ? `이름이 바뀜 — 좌표 줄 ${share}% 같음` : '이름이 바뀜 — 내용이 같음');
  }
  const [p, q] = [new Set(found.map(([i]) => i)), new Set(found.map(([, j]) => j))];
  a = a.filter((i) => !p.has(i));
  b = b.filter((j) => !q.has(j));
  const renamed = told.sort((u, v) => u[0] - v[0]).map((r) => r[1]);
  return { pairs: [...first.pairs, ...moved, ...found.map(([i, j]): [number, number] => [i, j])].sort((u, v) => u[0] - v[0]), a, b, renamed };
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
const sameKey = (x: readonly [string, string], y: readonly [string, string]): boolean => x[0] === y[0] && x[1] === y[1];

/** 584차: 자동 짝에 사용자가 고친 것을 얹는다. 끊은 짝의 두 파일은 다른 짝을 찾지 않고 짝이 없는 파일로 두고, 이은 짝은 자동 짝보다 앞선다(나중에 이은 것부터) */
export function mendPairs(auto: Paired, before: SetSide, after: SetSide, fix: Fixes): Paired {
  if (!fix.link.length && !fix.cut.length) return auto;
  const keys = [fileKeys(before.files), fileKeys(after.files)] as const;
  const at = keys.map((l) => new Map(l.map((k, i) => [k, i])));
  const to = new Map(auto.pairs);
  const from = new Map(auto.pairs.map(([i, j]) => [j, i]));
  const drop = (i: number | undefined, j: number | undefined): void => {
    if (i === undefined || j === undefined || to.get(i) !== j) return;
    to.delete(i);
    from.delete(j);
  };
  for (const [x, y] of fix.cut) drop(at[0]!.get(x), at[1]!.get(y));
  const mine = [new Set<number>(), new Set<number>()] as const;
  const told: [number, Renamed][] = [];
  for (const [x, y] of [...fix.link].reverse()) {
    const [i, j] = [at[0]!.get(x), at[1]!.get(y)];
    if (i === undefined || j === undefined || mine[0].has(i) || mine[1].has(j)) continue;
    mine[0].add(i);
    mine[1].add(j);
    if (to.get(i) === j) continue;
    drop(i, to.get(i));
    drop(from.get(j), j);
    to.set(i, j);
    from.set(j, i);
    told.push([i, { a: before.files[i]!, b: after.files[j]!, text: '직접 이은 짝' }]);
  }
  const index = [new Map(before.files.map((f, i) => [f, i])), new Map(after.files.map((f, j) => [f, j]))] as const;
  for (const r of auto.renamed) {
    const i = index[0].get(r.a)!;
    if (to.get(i) === index[1].get(r.b)) told.push([i, r]);
  }
  return {
    pairs: [...to].sort((u, v) => u[0] - v[0]),
    a: before.files.flatMap((_, i) => (to.has(i) ? [] : [i])),
    b: after.files.flatMap((_, j) => (from.has(j) ? [] : [j])),
    renamed: told.sort((u, v) => u[0] - v[0]).map((r) => r[1]),
  };
}

/** 다른 짝(견주지 못한 것은 뺀다) */
const differing = (set: FileSet): SetRow[] => set.rows.filter((r) => r.text && !r.failed);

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

/** 문서 → 그 문서로 연 묶음의 파일들 */
const ownFiles = new WeakMap<NcDoc, readonly SetFile[]>();

/** 짝 하나를 연다: 바꾸기 전 파일이 문서, 바뀐 뒤 파일이 견준 파일. 이미 연 문서면 다시 열지 않는다 */
async function openPair(p: InfoPanel, d: NcDoc, set: FileSet, r: SetRow): Promise<void> {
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
    this.busy = this.error = null;
  }

  private stage(text: string): void {
    this.busy = text;
    const el = this.d.panelTab === 'cmp' && this.p.body.querySelector('#cmp-status');
    if (el) el.textContent = text;
  }

  /** 짝마다 읽을 파일들. 프로그램은 한쪽에서라도 주 프로그램인 짝이 한 줄이고, 주 프로그램의 짝이 없어 아무 줄에도 들지 못한 부프로그램의 짝도 제 줄로 */
  private units(pairs: [number, number][], a: ProgramSplit | undefined, b: ProgramSplit | undefined): [number[], number[]][] {
    if (!a || !b) return pairs.map(([i, j]) => [[i], [j]]);
    const out = new Map<number, [number[], number[]]>();
    const seen = new Set<number>();
    const mains = [new Set(a.mains), new Set(b.mains)] as const;
    for (const all of [false, true])
      for (const [i, j] of pairs) {
        if (all ? seen.has(i) : !mains[0].has(i) && !mains[1].has(j)) continue;
        const u: [number[], number[]] = [a.files(i), b.files(j)];
        for (const f of u[0]) seen.add(f);
        out.set(i, u);
      }
    return pairs.flatMap(([i]) => (out.has(i) ? [out.get(i)!] : []));
  }

  async start(): Promise<void> {
    if (this.set.done) return;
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
    const { pairs, a, b, renamed } = mendPairs(auto, before, after, set.fix);
    set.renamed = renamed;
    set.pairs = pairs;
    const [x, y] = kind.programs ? [before.split, after.split] : [];
    // 두 쪽 다 프로그램 하나이거나, 연 작업의 부프로그램만 고쳐 다시 뽑은 것이면 그 작업끼리 견준다(578차 — 폴더마다 같은 이름이 있으면 이을 수 없어 묶음으로)
    if (kind.programs && set.own && !mixed && !clashes(after.files) && x!.programs < 2 && (y!.programs < 2 || (!b.length && !pairs.some(([i]) => i === x!.mains[0])))) {
      sayUnread(after);
      return begin(p, d, () => kind.view(p, d, after.files, null));
    }
    // 584차: 짝을 고치면 바뀐 줄만 다시 견준다(파일·짝·읽기 설정이 모두 그대로인 줄은 둔다)
    const how = JSON.stringify([set.options, settingsOpenOptions(p.host.settings)]);
    const kept = new Map(set.how === how ? set.rows.map((r): [SetFile, SetRow] => [r.a[0]!, r]) : []);
    set.how = how;
    set.rows = [];
    set.only = [a.map((i) => pathOf(before.files[i]!)), b.map((i) => pathOf(after.files[i]!))];
    const client = (this.client = new ParseWorkerClient());
    const partner = new Map(pairs);
    const units = this.units(pairs, x, y);
    const open = async (k: SetKind, files: readonly SetFile[], bytes: ArrayBuffer[]): Promise<ParseResult> => {
      const options = { ...set.options, ...settingsOpenOptions(p.host.settings), ...k.extra };
      const rest = files.slice(1).map((f, i) => ({ name: f.name, bytes: bytes[i + 1]! }));
      const res = await client.open(files[0]!.name, bytes[0]!, { ...options, ...(rest.length ? { jobMain: files[0]!.name } : {}) }, undefined, rest);
      if (!k.has(res)) throw new Error(MISMATCH);
      return res;
    };
    for (const [u, v] of units) {
      this.stage(`견주는 중 ${fmtInt(set.rows.length + 1)} / ${fmtInt(units.length)}`);
      const [a, b] = [u.map((i) => before.files[i]!), v.map((j) => after.files[j]!)];
      const mates = u.map((i) => v.indexOf(partner.get(i) ?? -1));
      const old = kept.get(a[0]!);
      if (old && same(old.a, a) && same(old.b, b) && same(old.mates, mates)) {
        set.rows.push(old);
        continue;
      }
      const r: SetRow = { kind: [a, b].every((l) => isPanelName(l[0]!.name)) ? panels : kind, a, b, text: null, count: 0, mates };
      try {
        const [x, y] = [await Promise.all(r.a.map((f) => f.arrayBuffer())), await Promise.all(r.b.map((f) => f.arrayBuffer()))];
        if (u.length !== v.length || mates.some((m, k) => m < 0 || !sameBytes(x[k]!, y[m]!))) {
          // 그만두었으면 끝낸 워커를 다시 만들지 않는다
          const own = alive() ? await open(r.kind, r.a, x) : null;
          const other = own && alive() ? await open(r.kind, r.b, y) : null;
          const got = other && (await r.kind.compare(own!, other, alive));
          if (got) [r.text, r.count] = got;
        }
      } catch (e) {
        r.text = errorParts(e, true, true);
        r.failed = true;
      }
      // 워커를 끝내면 기다리던 읽기가 실패로 온다 — 그만둔 것이라 적지 않는다
      if (!alive()) return client.dispose();
      set.rows.push(r);
    }
    client.dispose();
    this.client = this.busy = null;
    set.done = true;
    if (d.panelTab === 'cmp') p.render();
    else
      toast([mixSpan(this.summary())], 'info', 6000, {
        label: '견주기',
        run: () => {
          d.panelTab = 'cmp';
          p.host.togglePanel(true);
          p.render();
        },
      }, true);
  }

  private summary(): Mixed {
    const { rows, only, kind, renamed } = this.set;
    const failed = rows.filter((r) => r.failed).length;
    const other = differing(this.set).length;
    const alone = only[0].length + only[1].length;
    const out: Mixed[] = [[kind.differ(other)], [kind.same(rows.length - other - failed)]];
    if (failed) out.push([`견주지 못한 파일 ${fmtInt(failed)}개`]);
    if (renamed.length) out.push([`옮기거나 이름이 바뀐 파일 ${fmtInt(renamed.length)}개`]);
    if (alone) out.push([`짝이 없는 파일 ${fmtInt(alone)}개`]);
    return joinMixed(out);
  }

  render(body: HTMLElement): void {
    const { p, d, set } = this;
    const { kind } = set;
    const again = (to: Partial<FileSet>): void => begin(p, d, () => new SetView(p, d, { ...set, own: false, rows: [], renamed: [], auto: undefined, done: false, ...to }));
    const button = (label: string, run: () => void): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const pick = (label: string, side: 'before' | 'after'): HTMLElement => button(label, () => pickFiles(p, (files) => again({ [side]: { files }, swap: false })));
    const folder = (label: string, side: 'before' | 'after'): HTMLElement | null => (canPickFolder(p) ? button(label, () => pickFolder(p, (to) => again({ [side]: to, swap: false }))) : null);
    // 폴더째 고른 쪽은 폴더 이름도
    const size = (label: string, side: SetSide): HTMLElement => (side.folder ? change(label, mix`${fmtCount(side.files.length)} · ${fileList(side.folder)}`) : row(label, fmtCount(side.files.length)));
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
    if (save) save.addEventListener('click', () => docLate().withExport(label, (m) => m.saveSet(d, set)));
    body.append(
      group(
        kind.title,
        size('바꾸기 전 파일', set.before),
        size('바뀐 뒤 파일', set.after),
        h('p', { class: 'hint', id: 'cmp-status', role: 'status' }, this.busy ?? mixSpan(this.error ?? this.summary())),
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
          set.swap && set.done ? button('앞뒤 바꾸기', () => again({ before: set.after, after: set.before, fix: { link: set.fix.link.map(turned), cut: set.fix.cut.map(turned) } })) : null,
          save,
          off,
        ),
      ),
    );
    if (!set.done) return;
    const list = <T>(title: string, key: string, of: readonly T[], item: (r: T) => HTMLElement): void => {
      if (of.length) body.append(group(title, ...docLate().moreList(d, key, h('ul', { class: 'warn-list' }), of.length, 100, (i) => h('li', {}, item(of[i]!)))));
    };
    list(kind.heading, 'cmpset', differing(set), (r) => {
      const b = h('button', { class: 'warn-item', type: 'button', title: kind.tip }, mixSpan(rowName(r), 'ln'), mixSpan(r.text!, 'msg'));
      b.addEventListener('click', () => void openPair(p, d, set, r));
      return b;
    });
    list('견주지 못한 파일', 'cmpbad', set.rows.filter((r) => r.failed), (r) => mixSpan(mix`${rowName(r)}: ${r.text!}`));
    list('옮기거나 이름이 바뀐 파일', 'cmpname', set.renamed, (r) => h('span', {}, mixSpan(pairName(r.a, r.b)), ': ', h('span', {}, r.text)));
    if (set.only[0].length + set.only[1].length)
      body.append(group('짝이 없는 파일', set.only[0].length ? names('바꾸기 전에만', set.only[0]) : null, set.only[1].length ? names('바뀐 뒤에만', set.only[1]) : null));
    this.mending(body);
  }

  /** 584차: 짝 고치기 — 짝이 없는 파일 둘을 골라 잇고, 이은 짝을 골라 끊는다 */
  private mending(body: HTMLElement): void {
    const { set } = this;
    const { pairs, fix } = set;
    const [x, y] = [fileKeys(set.before.files), fileKeys(set.after.files)];
    const paired = [new Set(pairs.map(([i]) => i)), new Set(pairs.map(([, j]) => j))] as const;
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
      const [a, one] = choose('바꾸기 전 파일', alone[0].map((i) => [i, pathOf(set.before.files[i]!)]));
      const [b, two] = choose('바뀐 뒤 파일', alone[1].map((j) => [j, pathOf(set.after.files[j]!)]));
      parts.push(one, two, act('짝으로 잇기', () => {
        const k = [x[Number(a.value)]!, y[Number(b.value)]!] as const;
        this.mend({ link: [...fix.link, k], cut: fix.cut.filter((c) => !sameKey(c, k)) });
      }));
    }
    if (pairs.length) {
      const sure = new Set(set.renamed.map((r) => r.a));
      // 짐작한 짝과 직접 이은 짝을 앞에
      const order = [...pairs.filter(([i]) => sure.has(set.before.files[i]!)), ...pairs.filter(([i]) => !sure.has(set.before.files[i]!))];
      const [s, el] = choose('지은 짝', order.map(([i, j]) => {
        const [a, b] = [set.before.files[i]!, set.after.files[j]!];
        return [i, samePath(a, b) ? pathOf(a) : `${pathOf(a)} → ${pathOf(b)}`];
      }));
      const to = new Map(pairs);
      parts.push(el, act('짝 끊기', () => {
        const i = Number(s.value);
        const k = [x[i]!, y[to.get(i)!]!] as const;
        this.mend({ link: fix.link.filter((c) => !sameKey(c, k)), cut: [...fix.cut.filter((c) => !sameKey(c, k)), k] });
      }));
    }
    if (!parts.length) return;
    if (fix.link.length + fix.cut.length) parts.push(act('고친 짝 모두 되돌리기', () => this.mend({ link: [], cut: [] })));
    body.append(group('짝 고치기', h('p', { class: 'hint' }, '짝이 없는 파일 둘을 직접 잇거나 잘못 지은 짝을 끊습니다. 다른 짝은 그대로이고, 파일을 다시 고르거나 앞뒤를 바꿔도 고친 짝은 남습니다.'), ...parts));
  }

  /** 짝을 고치고 바뀐 줄만 다시 견준다. 다 견줄 때까지 앞 결과를 그대로 보여 초점이 버튼에 남는다(과정은 상태 줄에) */
  private mend(fix: Fixes): void {
    Object.assign(this.set, { fix, own: false, done: false });
    void this.start();
  }
}
const turned = ([x, y]: readonly [string, string]): readonly [string, string] => [y, x];
