/**
 * 588차: 여러 짝의 차이표와 작업 시트를 한 문서로 인쇄하고 표 하나로 저장한다(「여러 프로그램 견주기」의 버튼을 누를 때 받는 조각 — compare-set.ts SetView.gather).
 *
 * 값은 여기서 셈하지 않는다. 짝마다 두 파일을 짝을 열 때와 같은 설정으로 읽어, 차이표는 견주기 탭(compare-ui.ts CompareBase.printed)의 것을, 작업 시트는 정보 탭의 인쇄(sheet.ts
 * buildSheet)를, 표는 공구·가공·결과 CSV(export-data.ts)의 줄을 그대로 쓴다.
 * 짝은 하나씩 차례로 읽고, 글로 지은 뒤 바로 놓는다. 한 짝을 읽지 못해도 나머지는 나오고 까닭을 첫 쪽(표는 그 짝의 줄)에 적는다
 */
import type { Viewer3d } from 'opencad-viewer3d';
import { MAYBE_CUTS, MOVED_CUTS, MOVED_LOST, PLACES, isChain, loadSide, onlyRows, rowName, rowText, sideRows, strayLines, summaryOf, type Batch, type FileSet, type OpenSide, type SetRow } from './compare-set';
import { sliced, type CompareBase } from './compare-ui';
import { docLate, loadViewerCore } from './core';
import { createDoc, emptyProgramParts, sceneFeatures, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { PairsCsv, calledBy, savePairs as saveTable } from './export-data';
import { fileList, joinMixed, mix, plainText, type Mixed } from './filetext';
import { fmtInt, screenLanguage, setLengthUnits } from './format';
import type { MovedLine } from './moved-ui';
import { group, type InfoPanel } from './panel-info';
import { errorParts, sceneHasGeometry, type ParseResult } from './protocol';
import { buildSheet, free, printNow, table, type Cell } from './sheet';

interface PairsJob {
  p: InfoPanel;
  d: NcDoc;
  set: FileSet;
  /** 담을 짝 */
  rows: readonly SetRow[];
  /** 어느 쪽의 작업 시트를 싣는가(만드는 동안 고르기를 바꿔도 그대로) */
  sheet: Batch['sheet'];
  /** 633차: 시트마다 깎는 양과 닿은 줄도 */
  cut: boolean;
  open: OpenSide;
  alive(): boolean;
  /** n번째 짝을 읽기 시작한다. percent = 그 짝의 깎는 양을 잰 만큼 */
  say(n: number, percent?: number): void;
}

/** 그림의 크기(CSS 화소) — 시트의 그림 칸과 비슷한 비율 */
const [WIDE, HIGH] = [1000, 420];

const SHEET_OF = ['바꾸기 전 파일의 작업 시트', '바뀐 뒤 파일의 작업 시트'] as const;
const NO_SHEET = ['바꾸기 전 파일의 작업 시트를 싣지 못함', '바뀐 뒤 파일의 작업 시트를 싣지 못함'] as const;

/** 읽고 견준 짝 하나 */
interface Pair {
  view: CompareBase | null;
  sheets: [0 | 1, NcDoc][];
  /** 싣지 못한 것과 까닭 */
  note: Mixed | null;
}

/** 짝을 열었을 때와 같은 두 문서로 견준다. 그만두었으면 null */
async function readPair({ p, set, sheet, open, alive }: PairsJob, r: SetRow): Promise<Pair | null> {
  const differs = !!r.text && !r.failed;
  const wants = [sheet === 'both', sheet !== 'none'];
  const got: (ParseResult | null)[] = [null, null];
  const docs: (NcDoc | null)[] = [null, null];
  const sheets: Pair['sheets'] = [];
  const lost: Mixed[] = [];
  let view: CompareBase | null = null;
  let why: Mixed | null = null;
  for (const s of [0, 1] as const) {
    if (!differs && !wants[s]) continue;
    const files = s ? r.b : r.a;
    try {
      const res = (got[s] = await open(r.kind, files, await loadSide(files)));
      const d = (docs[s] = createDoc(res.job?.main ?? files[0]!.name, 0, res, set.options));
      if (wants[s]) {
        // 앱이 열지 않는 파일은 시트도 없다
        if (sceneHasGeometry(res.scene)) {
          await docLate().timeAside(d);
          sheets.push([s, d]);
        }
        else why ??= emptyProgramParts(res);
      }
    } catch (e) {
      why ??= errorParts(e, true, true);
    }
    if (!alive()) return null;
  }
  if (differs) {
    try {
      const v = docs[0] && docs[1] && r.kind.view(p, docs[0], r.b, set);
      if (v && !(await v.settle(got[0]!, got[1]!, set.options, alive))) return null;
      view = v;
    } catch (e) {
      if (!alive()) return null;
      why = errorParts(e, true, true);
    }
    if (!view) lost.push(['차이표를 싣지 못함']);
  }
  for (const s of [0, 1] as const) if (wants[s] && !sheets.some((x) => x[0] === s)) lost.push([NO_SHEET[s]]);
  // 견주지 못한 까닭과 같으면 한 번만
  if (lost.length && why && !(r.failed && plainText(why) === plainText(r.text!))) lost.push(why);
  return { view, sheets, note: lost.length ? joinMixed(lost) : null };
}

/** 그 문서의 단위에 맞는 자리로 짓고(인치 넷째) 화면의 자리를 되돌린다 */
function inUnits<T>(p: InfoPanel, d: NcDoc, make: () => T): T {
  setLengthUnits(d.scene.units);
  try {
    return make();
  } finally {
    setLengthUnits(p.doc?.scene.units);
  }
}
function* stepsIn<T>(p: InfoPanel, d: NcDoc, g: Generator<void, T>): Generator<void, T> {
  for (;;) {
    const r = inUnits(p, d, () => g.next());
    if (r.done) return r.value;
    yield;
  }
}

/** 짝마다 그것이 든 옮긴 가공의 줄 */
function movedBy({ moved }: FileSet): Map<SetRow, MovedLine<SetRow>[]> {
  const out = new Map<SetRow, MovedLine<SetRow>[]>();
  if (moved && moved !== 'lost')
    for (const l of moved.lines)
      for (const r of l.rows) {
        const was = out.get(r);
        if (was) was.push(l);
        else out.set(r, [l]);
      }
  return out;
}

/** 화면 밖의 3D 보기: 짝마다 처음 연 문서와 같은 방향(선반은 앞)의 그림. 만들지 못하면 그림 없이 */
async function camera(): Promise<{ shot(d: NcDoc): Promise<string | null>; close(): void }> {
  const host = h('div', { inert: true, 'aria-hidden': 'true', style: `position:fixed;top:0;left:${-2 * WIDE}px;width:${WIDE}px;height:${HIGH}px` });
  document.body.append(host);
  let v: Viewer3d | null = null;
  try {
    v = new (await loadViewerCore()).Viewer3d(host, { theme: 'light', viewCube: false, keyboard: false, animate: false });
  } catch (e) {
    console.error(e);
  }
  return {
    async shot(d) {
      if (!v) return null;
      try {
        v.setScene(d.scene);
        if (sceneFeatures(d.scene).lathe) v.setView('front', false);
        return URL.createObjectURL(await v.toBlob({ type: 'image/png', transparent: true, scale: 1600 / WIDE / (window.devicePixelRatio || 1) }));
      } catch (e) {
        console.error(e);
        return null;
      } finally {
        v.clear();
      }
    },
    close() {
      v?.dispose();
      host.remove();
    },
  };
}

/** 짝의 첫 쪽의 이름 — PDF로 저장하면 첫 쪽의 목록에서 누를 수 있다(589차) */
const pageId = (i: number): string => `set-pair-${i + 1}`;
/** 첫 쪽: 무엇을 견줬고, 짝마다 무엇이 다르며, 무엇이 이 문서에 없는가 */
function cover({ set, rows }: PairsJob, notes: readonly (Mixed | null)[], pages: ReadonlySet<number>, moved: ReturnType<typeof movedBy>): HTMLElement {
  const why = new Map(set.renamed.map((r) => [r.a, r.text]));
  const inside = new Set(rows);
  const out = set.rows.filter((r) => !inside.has(r));
  const other = out.filter((r) => r.text).length;
  const span = (parts: readonly (HTMLElement | null)[]): HTMLElement => {
    const el = h('span');
    parts.filter((x) => x !== null).forEach((x, i) => el.append(i ? ' · ' : '', x));
    return el;
  };
  const list = rows.map((r, i): Cell[] => {
    const lines = moved.get(r) ?? [];
    const sure = lines.filter((l) => l.sure).length;
    const how = why.get(r.a[0]!);
    const called = calledBy(r);
    const name = mixSpan(rowName(r));
    const to = h('a', { href: `#${pageId(i)}` });
    if (pages.has(i)) to.append(name);
    return [
      fmtInt(i + 1),
      pages.has(i) ? to : name,
      span([isChain(r) ? h('span', {}, '차례로 이음') : null, how ? h('span', {}, how) : null, called.length ? mixSpan(mix`함께 읽은 파일: ${fileList(called)}`) : null]),
      span([r.failed ? mixSpan(mix`견주지 못함: ${r.text!}`, undefined, true) : mixSpan(rowText(r)), notes[i] ? mixSpan(notes[i]!, undefined, true) : null]),
      r.failed ? '' : fmtInt(r.count),
      span([sure ? h('span', {}, fmtInt(sure)) : null, lines.length > sure ? h('span', {}, `살필 것 ${fmtInt(lines.length - sure)}`) : null]),
    ];
  });
  const only = onlyRows(set);
  return h(
    'section',
    { class: 'set-list' },
    h('h1', {}, set.kind.title),
    group('견준 결과', ...sideRows(set), h('p', {}, mixSpan(summaryOf(set)))),
    group('짝 목록', h('p', {}, mixSpan(joinMixed([[`담은 짝 ${fmtInt(rows.length)}개`], ...(out.length ? [[other ? `담지 않은 짝 ${fmtInt(out.length)}개(그 가운데 다르거나 견주지 못한 짝 ${fmtInt(other)}개)` : `담지 않은 같은 짝 ${fmtInt(out.length)}개`]] : [])])))),
    table([['번호', 'num'], ['짝'], ['묶은 방법'], ['결과'], ['차이 수', 'num'], ['옮긴 가공', 'num']], list),
    set.moved === 'lost' ? h('p', { class: 'sheet-note' }, MOVED_LOST) : null,
    only.length ? group('짝이 없는 파일', ...only) : null,
    ...movedGroups(strayLines(set)),
    h('p', { class: 'sheet-note' }, '차이표에서 「연 문서」는 바꾸기 전 파일이고 「견준 파일」은 바뀐 뒤 파일입니다. 옮긴 가공은 짝마다의 차이 수에도 들어 있습니다.'),
  );
}

/** 짝 하나의 옮긴 가공(목록의 글 그대로) */
function movedGroups(lines: readonly MovedLine<SetRow>[]): HTMLElement[] {
  return [true, false].flatMap((sure) => {
    const ul = h('ul', { class: 'warn-list' });
    for (const l of lines) if (l.sure === sure) ul.append(h('li', {}, mixSpan(l.where, 'ln'), ' ', mixSpan(l.text, 'msg')));
    return ul.childNodes.length ? [group(sure ? MOVED_CUTS : MAYBE_CUTS, ul)] : [];
  });
}

/** 633차: 그 프로그램을 끝까지 한 번 깎아 잰 것(sim.ts loadApart). 화면의 깎기는 그대로다. 그만두었으면 null */
async function cutOf({ p, alive, say }: PairsJob, n: number, d: NcDoc): Promise<HTMLElement[] | null> {
  const sim = d.nc && (await p.host.simLoader?.());
  if (!sim?.loadApart) return [];
  const stop = new AbortController();
  return sim.loadApart(d, (percent) => (alive() ? say(n, percent) : stop.abort()), stop.signal);
}

export async function printPairs(job: PairsJob): Promise<void> {
  const { p, set, rows, alive } = job;
  const moved = movedBy(set);
  const all = h('div', { class: 'sheet sheet-set' });
  const notes: (Mixed | null)[] = [];
  const pages = new Set<number>();
  const cam = job.sheet === 'none' ? null : await camera();
  let ok = false;
  try {
    for (const [i, r] of rows.entries()) {
      if (!alive()) return;
      job.say(i + 1);
      const got = await readPair(job, r);
      if (!got) return;
      notes.push(got.note);
      const title = mix`${fmtInt(i + 1)} · ${rowName(r)}`;
      const lines = moved.get(r) ?? [];
      const { view } = got;
      /** 그 짝의 첫 쪽에만 이름을 붙인다 */
      const add = (page: HTMLElement): void => {
        if (!pages.has(i)) page.id = pageId(i);
        pages.add(i);
        all.append(page);
      };
      if (view) {
        const rest = (n: number): HTMLElement => h('p', { class: 'hint' }, `외 ${fmtInt(n)}곳은 「짝마다 CSV로 저장」한 표에 있습니다.`);
        add(h('section', { class: 'set-diff' }, h('h1', {}, mixSpan(title)), ...inUnits(p, view.doc, () => view.printed(PLACES, rest)), ...movedGroups(lines)));
      }
      for (const [s, d] of got.sheets) {
        const cut = job.cut ? await cutOf(job, i + 1, d) : [];
        if (!cut || !alive()) return;
        const src = await cam!.shot(d);
        add(h('section', { class: 'set-job' }, h('p', { class: 'set-of' }, mixSpan(title), ' · ', h('span', {}, SHEET_OF[s])), inUnits(p, d, () => buildSheet(d, src, cut))));
      }
    }
    if (!alive()) return;
    all.prepend(cover(job, notes, pages, moved));
    ok = true;
  } finally {
    cam?.close();
    if (!ok) free(all);
  }
  await printNow(all, alive);
}

export async function savePairs(job: PairsJob): Promise<void> {
  const { p, d, set, rows, alive } = job;
  const moved = movedBy(set);
  const csv = new PairsCsv(screenLanguage());
  for (const [i, r] of rows.entries()) {
    job.say(i + 1);
    const got = await readPair(job, r);
    if (!got) return;
    const { view, sheets, note } = got;
    const places = view ? await sliced(stepsIn(p, view.doc, view.each()), alive) : [];
    if (!places) return;
    // 두 쪽의 단위가 다르면 자리도 그 쪽 것으로
    const own = { name: rowName(r), row: r, note, places, moved: moved.get(r) ?? [] };
    if ((await sliced(csv.add(own), alive)) === null) return;
    for (const s of sheets) if ((await sliced(stepsIn(p, s[1], csv.sheet(rowName(r), s)), alive)) === null) return;
  }
  if (alive()) saveTable(d, csv, set, strayLines(set));
}
