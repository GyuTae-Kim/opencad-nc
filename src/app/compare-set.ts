/**
 * 파일 여러 개를 견주는 「견주기」 탭: 바꾸기 전 묶음과 바뀐 뒤 묶음에서 이름이 같은 짝끼리 하나씩 읽어 견주고(글이 같으면 읽지 않는다) 다른 것만 적는다.
 * 줄을 누르면 그 짝을 열어 하나씩 본다. 결과는 짝마다 글 하나뿐이라 파일이 많아도 메모리가 늘지 않는다.
 *
 * 578차 판재 여러 장(compare-panel.ts) · 580차 프로그램 여러 개(compare-ui.ts — 부르는 파일까지가 한 줄, src/programs.ts). 다른 것은 SetKind뿐이다.
 */
import type { Scene3d } from 'opencad-viewer3d';
import { ParseWorkerClient } from './client';
import { MISMATCH, begin, names, pairNames, sliced } from './compare-ui';
import { docLate } from './core';
import type { NcDoc } from './doc';
import { h, mixSpan, toast } from './dom';
import { fileText, joinMixed, mix, type Mixed } from './filetext';
import { fmtCount, fmtInt } from './format';
import { group, pickFiles, row, type InfoPanel } from './panel-info';
import { errorParts, type NcOpenOptions, type ParseResult } from './protocol';
import { settingsOpenOptions } from './settings';
import { readLinks, splitPrograms, type ProgramSplit } from '../programs';

/** 묶음의 파일(연 문서는 다시 읽기와 같은 글로 지은 것) */
export type SetFile = Pick<File, 'name' | 'arrayBuffer'>;
interface SetRow {
  /** 짝의 두 쪽(먼저 것이 주 프로그램이거나 판, 나머지는 그것이 부르는 파일) */
  a: readonly SetFile[];
  b: readonly SetFile[];
  /** 다른 점(같으면 null) */
  text: Mixed | null;
  /** 차이 수(581차 — 결과 CSV) */
  count: number;
  /** 견주지 못함(text는 까닭) */
  failed?: boolean;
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
  before: readonly SetFile[];
  after: readonly SetFile[];
  /** before가 연 문서 그대로인가 */
  own: boolean;
  /** 처음 연 문서의 읽기 설정(형식·단위 등 — 두 묶음과 눌러 연 짝도 이것으로 읽는다) */
  options: NcOpenOptions;
  rows: SetRow[];
  /** 짝이 없는 파일 이름(바꾸기 전에만·바뀐 뒤에만) */
  only: [string[], string[]];
  done: boolean;
}

/** 다른 짝(견주지 못한 것은 뺀다) */
const differing = (set: FileSet): SetRow[] => set.rows.filter((r) => r.text && !r.failed);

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
    const files = await Promise.all(r.a.map(async (f) => (f instanceof File ? f : new File([await f.arrayBuffer()], f.name))));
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
  begin(p, now, () => set.kind.view(p, now, r.b, set));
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

/** 연 문서(own = 그 파일들)와 고른 파일들의 묶음 견주기 */
export function openSet(p: InfoPanel, d: NcDoc, kind: SetKind, own: readonly SetFile[], after: readonly SetFile[]): SetView {
  const { comp: _c, jobMain: _j, ...options } = d.ncOptions;
  ownFiles.set(d, own);
  return new SetView(p, d, { kind, before: own, after, own: true, options, rows: [], only: [[], []], done: false });
}

class SetView {
  private client: ParseWorkerClient | null = null;
  private run = 0;
  private busy: string | null = null;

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
    this.busy = null;
  }

  private stage(text: string): void {
    this.busy = text;
    const el = this.d.panelTab === 'cmp' && this.p.body.querySelector('#cmp-status');
    if (el) el.textContent = text;
  }

  /** 부르는 관계(그만두었으면 null). 파일은 하나씩 읽고 놓는다 */
  private async split(files: readonly SetFile[], alive: () => boolean): Promise<ProgramSplit | null> {
    const links = [];
    for (const f of files) {
      let bytes = new Uint8Array(0);
      try {
        bytes = new Uint8Array(await f.arrayBuffer());
      } catch {
        // 읽지 못한 파일은 아무것도 부르지 않는 것으로 두고, 견줄 때 까닭을 적는다
      }
      if (!alive()) return null;
      const l = await sliced(readLinks(f.name, bytes), alive);
      if (!l) return null;
      links.push(l);
    }
    return splitPrograms(links);
  }

  /** 이름이 같은 짝마다 읽을 파일들. 프로그램은 한쪽에서라도 주 프로그램인 짝이 한 줄이고, 주 프로그램의 짝이 없어 아무 줄에도 들지 못한 부프로그램의 짝도 제 줄로 */
  private units(pairs: [number, number][], a: ProgramSplit | null, b: ProgramSplit | null): [number[], number[]][] {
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
    const { p, d, set } = this;
    const { kind } = set;
    if (set.done) return;
    this.drop();
    const run = this.run;
    const alive = (): boolean => this.run === run && d.compare === this && p.doc === d;
    const name = (f: SetFile): string => f.name;
    const { pairs, a, b } = pairNames(set.before.map(name), set.after.map(name));
    let calls: [ProgramSplit, ProgramSplit] | null = null;
    if (kind.programs) {
      this.stage('파일을 프로그램마다 가르는 중');
      const x = await this.split(set.before, alive);
      const y = x && (await this.split(set.after, alive));
      if (!y) return;
      calls = [x!, y];
      // 두 쪽 다 프로그램 하나이거나, 연 작업의 부프로그램만 고쳐 다시 뽑은 것이면 그 작업끼리 견준다(578차)
      if (set.own && x!.programs < 2 && (y.programs < 2 || (!b.length && !pairs.some(([i]) => i === x!.mains[0])))) return begin(p, d, () => kind.view(p, d, set.after, null));
    }
    set.rows = [];
    set.only = [a.map((i) => set.before[i]!.name), b.map((i) => set.after[i]!.name)];
    const client = (this.client = new ParseWorkerClient());
    const options = { ...set.options, ...settingsOpenOptions(p.host.settings), ...kind.extra };
    const units = this.units(pairs, calls?.[0] ?? null, calls?.[1] ?? null);
    const open = async (files: readonly SetFile[], bytes: ArrayBuffer[]): Promise<ParseResult> => {
      const rest = files.slice(1).map((f, k) => ({ name: f.name, bytes: bytes[k + 1]! }));
      const res = await client.open(files[0]!.name, bytes[0]!, { ...options, ...(rest.length ? { jobMain: files[0]!.name } : {}) }, undefined, rest);
      if (!kind.has(res)) throw new Error(MISMATCH);
      return res;
    };
    for (const [u, v] of units) {
      this.stage(`견주는 중 ${fmtInt(set.rows.length + 1)} / ${fmtInt(units.length)}`);
      const r: SetRow = { a: u.map((i) => set.before[i]!), b: v.map((j) => set.after[j]!), text: null, count: 0 };
      try {
        const [x, y] = [await Promise.all(r.a.map((f) => f.arrayBuffer())), await Promise.all(r.b.map((f) => f.arrayBuffer()))];
        const two = pairNames(r.a.map(name), r.b.map(name));
        if (two.a.length || two.b.length || two.pairs.some(([i, j]) => !sameBytes(x[i]!, y[j]!))) {
          // 그만두었으면 끝낸 워커를 다시 만들지 않는다
          const own = alive() ? await open(r.a, x) : null;
          const other = own && alive() ? await open(r.b, y) : null;
          const got = other && (await kind.compare(own!, other, alive));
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
    const { rows, only, kind } = this.set;
    const failed = rows.filter((r) => r.failed).length;
    const other = differing(this.set).length;
    const alone = only[0].length + only[1].length;
    const out: Mixed[] = [[kind.differ(other)], [kind.same(rows.length - other - failed)]];
    if (failed) out.push([`견주지 못한 파일 ${fmtInt(failed)}개`]);
    if (alone) out.push([`짝이 없는 파일 ${fmtInt(alone)}개`]);
    return joinMixed(out);
  }

  render(body: HTMLElement): void {
    const { p, d, set } = this;
    const { kind } = set;
    const pick = (label: string, side: 'before' | 'after'): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button' }, label);
      b.addEventListener('click', () => pickFiles(p, (files) => begin(p, d, () => new SetView(p, d, { ...set, [side]: files, own: false, done: false }))));
      return b;
    };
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
        row('바꾸기 전 파일', fmtCount(set.before.length)),
        row('바뀐 뒤 파일', fmtCount(set.after.length)),
        h('p', { class: 'hint', id: 'cmp-status', role: 'status' }, this.busy ?? mixSpan(this.summary())),
        h('p', { class: 'hint' }, kind.hint),
        h('div', { class: 'share-actions' }, pick('바꾸기 전 파일 고르기', 'before'), pick('바뀐 뒤 파일 고르기', 'after'), save, off),
      ),
    );
    if (!set.done) return;
    const list = (title: string, key: string, of: SetRow[], item: (r: SetRow) => HTMLElement): void => {
      if (of.length) body.append(group(title, ...docLate().moreList(d, key, h('ul', { class: 'warn-list' }), of.length, 100, (i) => h('li', {}, item(of[i]!)))));
    };
    list(kind.heading, 'cmpset', differing(set), (r) => {
      const b = h('button', { class: 'warn-item', type: 'button', title: kind.tip }, mixSpan([fileText(r.a[0]!.name)], 'ln'), mixSpan(r.text!, 'msg'));
      b.addEventListener('click', () => void openPair(p, d, set, r));
      return b;
    });
    list('견주지 못한 파일', 'cmpbad', set.rows.filter((r) => r.failed), (r) => mixSpan(mix`${fileText(r.a[0]!.name)}: ${r.text!}`));
    if (set.only[0].length + set.only[1].length)
      body.append(group('짝이 없는 파일', set.only[0].length ? names('바꾸기 전에만', set.only[0]) : null, set.only[1].length ? names('바뀐 뒤에만', set.only[1]) : null));
  }
}
