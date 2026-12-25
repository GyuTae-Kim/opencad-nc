// @vitest-environment jsdom
/**
 * 306차: 표·묶음·목록 구조 감사(WCAG 1.3.1 정보와 관계) — 눈으로는 줄·열·띠·들여쓰기로 「이 숫자는 이 머리의 값」·「이 칸들은 한 묶음」·「목록의 셋째 줄」을 안다.
 * 화면 낭독기는 그 관계를 표 머리·표 이름, 묶음 역할·이름, 목록 역할, 이름-값 짝(dt·dd = term·definition)으로만 듣는다. 감사 표는 .runtime/r306/progress.md 표 1A(S1~S36).
 * 실제 앱(jsdom·가짜 WebGL 위 실제 코어)의 화면 상태마다(시작 화면·단축키 창·밀링 문서 공구/정보/깎기 탭·작업 파일·판단 띠·판재 가공/변수/정보/깎기 탭) 보이는 DOM을 훑는다:
 * - (가) 표(table·role=table·grid): 이름(aria-labelledby가 가리킨 글·aria-label·caption)이 있고, 머리 줄(thead th) 칸 수 = 몸통 줄 칸 수
 * - (나) 칸 묶음: 묶음(section.prop-group)에 보이는 칸(input·select)이 둘 이상이면(안쪽 이름 있는 묶음·표 안 칸은 빼고) role=group이고 이름 = 묶음 제목.
 *   이름 없는 묶음 역할 0, 라디오는 radiogroup·fieldset 안
 * - (다) 목록: ul·ol의 자식은 li뿐, CSS가 글머리표를 지운 목록(list-style: none — WebKit(Safari·VoiceOver)은 그런 목록의 목록 뜻을 뺀다)은 role=list, role=list의 자식은 listitem
 * - (라) 이름-값 짝: 칸 없는 이름·값 줄(.prop-row — 눈에는 두 열)은 이름 칸 role=term·값 칸 role=definition(이름 = 이름 칸 글 — dt·dd와 같은 짝, HTML-AAM),
 *   칸이 있는 줄은 칸마다 이름(감싼 label·aria-label), dl의 자식은 dt·dd(또는 그 둘만 담은 div)
 * - (마) ARIA 부모-자식 꼴(axe aria-required-children·aria-required-parent와 같은 뜻 — list·menu·tablist·table·row·radiogroup·listbox의 자식, listitem·menuitem·tab·option·row·cell의 부모)
 * - (바) 영어 화면에서 표·묶음·값 칸 이름에 한글이 없고, 이름이 가리키는 묶음 제목·탭 글이 네 사전에 한글 없이(새 원문 0)
 * 셈 밖: 코어(.v3d — 3D 보기)·site-kit(언어 메뉴). 어긴 것은 목록 전체를 메시지로. 기다림은 마감 시간 안 조건(ci-guard 13번), 받는 조각은 미리(5번).
 * 파일 끝: 가짜 GL·rAF·matchMedia·ResizeObserver·scrollIntoView·번역층을 되돌린다(18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 * 워크플로 describe(B — CI 작업·단계 시간 한도 감사): 세 워크플로의 작업마다 작업 단위 timeout-minutes가 있고(기본 360분 0), 한도가 306차 최근 다섯 성공 실행의 가장 긴 시간 × 2 이상
 * (progress 표 B1·B2 — 줄이다 흔들림으로 끊기게 되면 실패), 단계 한도도 같다. 워크플로 글을 읽기만 한다(셸·임시 파일 0).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { installCanvasFakes } from './fake-webgl';

vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(
        name,
        new Uint8Array(data),
        (opts ?? {}) as object,
        () => {},
        extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      );
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { catalogs } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 그리는 실제 앱 시험 — 공용 정리 도우미를 맨 위에서 부른다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
/** 밀링 반경 보정 구간 둘(보정 경로로 읽으면 보기 선택에 구간 목록이 생긴다 — context305·lathe-tools 시험과 같은 글) */
const MILL = `G21 G90 G17\n(T1 D=10.)\nT1 M6\nG0 X-20 Y-20 Z5\nG1 Z-2 F100\nG41 D1 X0 Y0 F500\nY50\nG40 X-20 Y70\nG42 D1 X0 Y100\nX50\nG40 X70 Y120\nM30\n`;
const MAIN = `%\nO1000 (MAIN)\nG21 G17 G90 G54\nT1 M6\nG0 X0 Y0 Z5\nM98 P1001\nG0 X100 Y0\nM30\n%\n`;
const SUB = `%\nO1001 (SUB)\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM99\n%\n`;
/** Siemens: 다른 파일의 부프로그램(L9001 — 해석 판단 띠 줄 둘, names302와 같은 글) */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');
/** woodWOP MPR: 판 600 × 400 × 19, 윗면 구멍 둘, 변수 하나(가공·변수 탭 — target-size222와 같은 꼴) */
const MPR = [
  '[H',
  'VERSION="4.0 Alpha"',
  '_BSX=600',
  '_BSY=400',
  '_BSZ=19',
  '',
  '[001',
  'DM="12"',
  'KM="DEPTH"',
  '',
  '<100 \\WerkStck\\',
  'LA="600"',
  'BR="400"',
  'DI="19"',
  '',
  ...[100, 300].flatMap((x, i) => ['<102 \\BohrVert\\', `XA="${x}"`, 'YA="100"', 'TI="DM"', 'DU="8"', `MNM="drill ${i + 1}"`, '']),
].join('\n');
/** 이름이 가리키는 묶음 제목·탭 글(있는 원문 — 306차 새 글 0) */
const NAME_TEXTS = ['해석 설정', '보기 선택', '기계·읽기 설정', '소재 깎기 시뮬레이션', '소재', '고정구', '격자·색', '공구', '가공', '변수'];

/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 6000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — 번역층 다시 옮기기) */
const quiet = (quietMs = 30): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });

// ───────────────────────── 셈 ─────────────────────────
/** 셈 밖: site-kit 언어 메뉴·코어 3D 보기 */
const outside = (el: Element): boolean => !el.closest('.language-control, .language-list, .v3d');
const shown = (el: Element): boolean => !el.closest('[hidden], [inert], [aria-hidden="true"]') && outside(el);
const flat = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const text = (el: Element | null | undefined): string => flat(el?.textContent);
/** 접근 이름 어림: aria-labelledby가 가리킨 칸 글 → aria-label → caption·legend */
function nameOf(el: Element): string {
  const ids = el.getAttribute('aria-labelledby');
  if (ids) return flat(ids.split(/\s+/).map((id) => text(document.getElementById(id))).join(' '));
  return flat(el.getAttribute('aria-label')) || text(el.querySelector(':scope > caption, :scope > legend'));
}
const what = (el: Element): string => `${el.localName}${[...el.classList].map((c) => `.${c}`).join('')}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''}`;
/** 역할(명시 role → HTML 암묵 역할 — 이 셈이 쓰는 것만) */
function roleOf(el: Element): string {
  const r = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (r) return r;
  const t = el.localName;
  if (t === 'ul' || t === 'ol') return 'list';
  if (t === 'li') return /^(ul|ol)$/.test(el.parentElement?.localName ?? '') ? 'listitem' : '';
  if (t === 'table') return 'table';
  if (t === 'thead' || t === 'tbody' || t === 'tfoot') return 'rowgroup';
  if (t === 'tr') return 'row';
  if (t === 'td') return 'cell';
  if (t === 'th') return 'columnheader';
  if (t === 'caption') return 'caption';
  if (t === 'hr') return 'separator';
  return '';
}
const MENU_KIDS = /^(menuitem|menuitemradio|menuitemcheckbox|separator|group)$/;
/** 역할이 자식으로 가져야 하는 역할(aria-required-children) */
const OWNS: Readonly<Record<string, RegExp>> = {
  list: /^listitem$/,
  listbox: /^(option|group)$/,
  menu: MENU_KIDS,
  menubar: MENU_KIDS,
  tablist: /^tab$/,
  table: /^(row|rowgroup|caption)$/,
  grid: /^(row|rowgroup|caption)$/,
  rowgroup: /^row$/,
  row: /^(cell|columnheader|rowheader|gridcell)$/,
  radiogroup: /^radio$/,
};
const MENU_PARENT = /^(menu|menubar|group)$/;
/** 명시 역할이 가져야 하는 부모 역할(aria-required-parent — 사이 역할 없는 칸은 건너뜀) */
const PARENTS: Readonly<Record<string, RegExp>> = {
  listitem: /^list$/,
  option: /^(listbox|group)$/,
  menuitem: MENU_PARENT,
  menuitemradio: MENU_PARENT,
  menuitemcheckbox: MENU_PARENT,
  tab: /^tablist$/,
  row: /^(table|grid|rowgroup|treegrid)$/,
  cell: /^row$/,
  gridcell: /^row$/,
  rowheader: /^row$/,
  columnheader: /^row$/,
};
/** 글머리표를 지운 목록 선택자(styles.css의 list-style: none 규칙) */
function noBullet(): string[] {
  const css = read('src/app/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /list-style(?:-type)?\s*:\s*none/.test(m[2]!)).flatMap((m) => m[1]!.split(',').map((s) => s.trim()));
}
const NO_BULLET = noBullet();

interface Tally {
  tables: number;
  groups: number;
  lists: number;
  pairs: number;
  fields: number;
  aria: number;
}
const tally = (): Tally => ({ tables: 0, groups: 0, lists: 0, pairs: 0, fields: 0, aria: 0 });

/** 지금 화면 하나를 (가)~(마)로 훑는다 */
function audit(where: string, bad: string[], t: Tally): void {
  // (가) 표
  for (const tb of document.querySelectorAll('table, [role="table"], [role="grid"]')) {
    if (!shown(tb)) continue;
    t.tables++;
    if (!nameOf(tb)) bad.push(`${where} (가) 이름 없는 표 · ${what(tb)} 머리 「${[...tb.querySelectorAll('th')].map((x) => text(x) || flat(x.getAttribute('aria-label'))).join('·')}」`);
    if (tb.localName !== 'table') continue;
    const heads = tb.querySelectorAll(':scope > thead > tr > th').length;
    if (!heads) bad.push(`${where} (가) 머리 줄 없는 표 · ${what(tb)}`);
    for (const tr of tb.querySelectorAll(':scope > tbody > tr')) if (tr.children.length !== heads) bad.push(`${where} (가) 머리 ${heads}칸인데 줄 ${tr.children.length}칸 · ${what(tb)}`);
    if (tb.querySelector(':scope > tbody th:not([scope])')) bad.push(`${where} (가) 몸통 안 th에 scope 없음 · ${what(tb)}`);
  }
  // (나) 칸 묶음
  for (const sec of document.querySelectorAll('section.prop-group')) {
    if (!shown(sec)) continue;
    const fields = [...sec.querySelectorAll('input, select')].filter((f) => {
      if (!shown(f)) return false;
      const inner = f.parentElement?.closest('[role="group"], [role="radiogroup"], fieldset, table');
      return !inner || inner === sec || !sec.contains(inner);
    });
    if (fields.length < 2) continue;
    t.groups++;
    const title = text(sec.querySelector(':scope > h3'));
    if (sec.getAttribute('role') !== 'group' || !title || nameOf(sec) !== title)
      bad.push(`${where} (나) 칸 ${fields.length}개 묶음 「${title}」에 묶음 역할·이름 없음(역할 ${sec.getAttribute('role') ?? '-'} · 이름 「${nameOf(sec)}」)`);
  }
  for (const g of document.querySelectorAll('[role="group"], [role="radiogroup"], fieldset')) if (shown(g) && !nameOf(g)) bad.push(`${where} (나) 이름 없는 묶음 · ${what(g)}`);
  for (const r of document.querySelectorAll('input[type="radio"]')) if (shown(r) && !r.closest('[role="radiogroup"], fieldset')) bad.push(`${where} (나) 묶음 밖 라디오 · ${what(r)}`);
  // (다) 목록
  for (const l of document.querySelectorAll('ul, ol, [role="list"]')) {
    if (!shown(l)) continue;
    t.lists++;
    const odd = [...l.children].filter((c) => roleOf(c) !== 'listitem');
    if (odd.length) bad.push(`${where} (다) 목록 자식이 목록 항목이 아님 · ${what(l)} ← ${odd.map(what).join(', ')}`);
    const plain = NO_BULLET.filter((s) => l.matches(s));
    if (plain.length && l.getAttribute('role') !== 'list') bad.push(`${where} (다) 글머리표를 지운 목록(${plain.join(', ')} — list-style: none)에 role=list 없음 · ${what(l)} 줄 ${l.children.length}`);
  }
  // (라) 이름-값 짝
  for (const r of document.querySelectorAll('.prop-row')) {
    if (!shown(r)) continue;
    const fields = [...r.querySelectorAll('input, select')];
    if (fields.length) {
      t.fields += fields.length;
      for (const f of fields) if (!flat(f.getAttribute('aria-label')) && !text(f.closest('label'))) bad.push(`${where} (라) 이름 없는 칸 · ${what(f)} 줄 「${text(r)}」`);
      continue;
    }
    t.pairs++;
    const k = r.querySelector(':scope > .k');
    const v = r.querySelector(':scope > .v');
    if (!k || !v || k.getAttribute('role') !== 'term' || v.getAttribute('role') !== 'definition' || !text(k) || nameOf(v) !== text(k))
      bad.push(`${where} (라) 이름-값 짝 없음 「${text(k)}」 → 「${text(v).slice(0, 40)}」(이름 칸 ${k?.getAttribute('role') ?? '-'} · 값 칸 ${v?.getAttribute('role') ?? '-'} · 값 이름 「${v ? nameOf(v) : ''}」)`);
  }
  for (const dl of document.querySelectorAll('dl')) {
    if (!shown(dl)) continue;
    for (const c of dl.children) {
      const ok = c.localName === 'div' ? c.children.length > 0 && [...c.children].every((x) => /^(dt|dd)$/.test(x.localName)) : /^(dt|dd)$/.test(c.localName);
      if (!ok) bad.push(`${where} (라) dl의 자식 꼴 어김 · ${what(dl)} ← ${what(c)}`);
    }
  }
  // (마) ARIA 부모-자식 꼴
  for (const el of document.querySelectorAll('body *')) {
    if (!outside(el)) continue;
    const role = roleOf(el);
    const kids = OWNS[role];
    if (kids && (el.hasAttribute('role') || /^(ul|ol|tr)$/.test(el.localName))) {
      t.aria++;
      const wrong = [...el.children].filter((c) => !kids.test(roleOf(c)));
      if (wrong.length) bad.push(`${where} (마) ${role}의 자식 꼴 어김 · ${what(el)} ← ${wrong.map(what).join(', ')}`);
    }
    const want = el.hasAttribute('role') ? PARENTS[role] : undefined;
    if (want) {
      t.aria++;
      let p = el.parentElement;
      while (p && !roleOf(p)) p = p.parentElement;
      if (!p || !want.test(roleOf(p))) bad.push(`${where} (마) ${role}의 부모 꼴 어김 · ${what(el)} 부모 ${p ? what(p) : '없음'}`);
    }
  }
}

// ───────────────────────── 앱 ─────────────────────────
let restoreGl: (() => void) | null = null;
let dispose: (() => void) | undefined;
const scroll = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
let shared: { app: NcViewerApp; root: HTMLElement } | null = null;
const all = tally();

async function app306(): Promise<{ app: NcViewerApp; root: HTMLElement }> {
  if (shared) return shared;
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const store = new RecentStore(memoryBackend());
  expect(await store.add('r306-a.nc', enc(MILL))).toBe(true);
  expect(await store.add('r306-b.nc', enc(MAIN))).toBe(true);
  const app = new NcViewerApp(root, { recent: store });
  dispose = await installLocalization(root);
  shared = { app, root };
  return shared;
}
/** 패널 탭을 열고 그 탭 몸통이 그려질 때까지 */
async function tab(root: HTMLElement, k: string, ready: string): Promise<void> {
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab(k as never);
  expect(await until(() => !!root.querySelector(`.panel-body ${ready}`)), `${k} 탭 「${ready}」`).toBe(true);
  await quiet();
}
const add = (t: Tally): void => {
  for (const k of Object.keys(all) as (keyof Tally)[]) all[k] += t[k];
};

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/doc-late');
  await import('../../src/app/sim');
  await import('../../src/app/shortcuts');
  restoreGl = installCanvasFakes(800, 600);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  // 넓은 화면·마우스, 움직임 줄이기(코어 카메라를 곧바로)
  vi.stubGlobal('matchMedia', (q: string) => ({
    media: q,
    matches: /prefers-reduced-motion/.test(q),
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
  Element.prototype.scrollIntoView = () => {};
});
afterAll(() => {
  dispose?.();
  dispose = undefined;
  restoreGl?.();
  vi.unstubAllGlobals();
  (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = scroll;
  shared = null;
  document.body.innerHTML = '';
});

describe('306차 (가)~(마) 실제 앱 — 표 머리·이름, 칸 묶음 이름, 목록 역할, 이름-값 짝, ARIA 부모-자식 꼴', () => {
  it('S1~S8 시작 화면(최근 문서·지원 형식·메뉴·탭 줄 없음)과 단축키 창(dl 짝)', async () => {
    const { root } = await app306();
    const bad: string[] = [];
    const t = tally();
    expect(await until(() => root.querySelectorAll('.recent-list > li').length === 2)).toBe(true);
    audit('시작 화면', bad, t);
    // 단축키 창(앱 설정 메뉴 항목 — 창은 열 때 받는 조각)
    [...root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.firstElementChild?.textContent === '키보드 단축키')!.click();
    expect(await until(() => !!document.querySelector('[role="dialog"][aria-modal="true"] dl'))).toBe(true);
    audit('단축키 창', bad, t);
    const dts = document.querySelectorAll('[role="dialog"] dl dt').length;
    document.querySelector<HTMLButtonElement>('.sc-close')!.click();
    expect(await until(() => !document.querySelector('[role="dialog"][aria-modal="true"]'))).toBe(true);
    add(t);
    expect([dts > 10, t.lists >= 1, t.aria > 5], `단축키 dt ${dts} · ${JSON.stringify(t)}`).toEqual([true, true, true]);
    expect(bad, `구조 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);

  it('S9·S12~S19·S21·S24~S28 밀링 문서(보정 경로로 읽음): 공구 탭 표, 정보 탭 이름-값 줄·칸 묶음·구간 목록, 깎기 탭 묶음·공구 표', async () => {
    const { app, root } = await app306();
    const bad: string[] = [];
    const t = tally();
    expect(await app.openBuffer('m306.nc', enc(MILL), { comp: true })).toBe(true);
    await tab(root, 'tools', 'table.tools tbody tr');
    audit('밀링 공구 탭', bad, t);
    await tab(root, 'info', 'select[aria-label="G-code 형식"]');
    audit('밀링 정보 탭', bad, t);
    await tab(root, 'sim', 'select[aria-label="색"]');
    audit('밀링 깎기 탭', bad, t);
    add(t);
    expect([t.tables >= 2, t.groups >= 5, t.pairs >= 15, t.lists >= 1], JSON.stringify(t)).toEqual([true, true, true, true]);
    expect(bad, `구조 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);

  it('S20·S23 작업 파일(주 프로그램·파일 목록)과 Siemens 판단 띠(목록 줄)', async () => {
    const { app, root } = await app306();
    const bad: string[] = [];
    const t = tally();
    // job.test와 같은 꼴(jsdom 22 Blob에는 arrayBuffer가 없다)
    const file = (name: string, body: string): File => {
      const bytes = new TextEncoder().encode(body);
      return { name, size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
    };
    expect(await app.openFiles([file('main.nc', MAIN), file('O1001.nc', SUB)])).toBe(true);
    await tab(root, 'info', '.job-files li');
    audit('작업 파일 정보 탭', bad, t);
    expect(await app.openBuffer('s306.mpf', enc(SIE))).toBe(true);
    expect(await until(() => root.querySelectorAll('.notice-bar [data-notice]').length >= 1)).toBe(true);
    await quiet();
    audit('Siemens 판단 띠', bad, t);
    add(t);
    expect([t.lists >= 3, t.pairs >= 10], JSON.stringify(t)).toEqual([true, true]);
    expect(bad, `구조 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);

  it('S10·S11·S17·S24~S27 판재(MPR): 가공·변수 탭 표, 정보 탭 가공 요약, 깎기 탭(판재) 묶음·공구 표', async () => {
    const { app, root } = await app306();
    const bad: string[] = [];
    const t = tally();
    expect(await app.openBuffer('p306.mpr', enc(MPR))).toBe(true);
    await tab(root, 'ops', 'table tbody tr');
    audit('판재 가공 탭', bad, t);
    await tab(root, 'vars', 'table tbody tr');
    audit('판재 변수 탭', bad, t);
    await tab(root, 'info', '.prop-row');
    audit('판재 정보 탭', bad, t);
    await tab(root, 'sim', 'select[aria-label="색"]');
    audit('판재 깎기 탭', bad, t);
    add(t);
    expect([t.tables >= 3, t.groups >= 2, t.pairs >= 8], JSON.stringify(t)).toEqual([true, true, true]);
    expect(bad, `구조 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);

  it('(바) 영어 화면: 표·칸 묶음·값 칸 이름(가리킨 보이는 글)에 한글이 없다 — 판재 가공·변수, 밀링 공구·정보·깎기', async () => {
    const { app, root } = await app306();
    const bad: string[] = [];
    document.querySelector<HTMLButtonElement>('.language-list [data-language="en"]')!.click();
    expect(await until(() => document.documentElement.lang === 'en')).toBe(true);
    await quiet();
    const look = (where: string): number => {
      let n = 0;
      for (const el of document.querySelectorAll('.panel-body table, .panel-body [role="group"], .panel-body [role="definition"]')) {
        if (!shown(el)) continue;
        n++;
        const name = nameOf(el);
        if (!name || /[가-힣]/.test(name)) bad.push(`${where} (바) ${what(el)} 이름 「${name}」`);
      }
      return n;
    };
    let n = 0;
    await tab(root, 'ops', 'table tbody tr');
    n += look('en 판재 가공 탭');
    await tab(root, 'vars', 'table tbody tr');
    n += look('en 판재 변수 탭');
    expect(await app.openBuffer('m306.nc', enc(MILL), { comp: true })).toBe(true);
    await tab(root, 'tools', 'table.tools tbody tr');
    n += look('en 밀링 공구 탭');
    await tab(root, 'info', 'select');
    n += look('en 밀링 정보 탭');
    await tab(root, 'sim', 'select');
    n += look('en 밀링 깎기 탭');
    document.querySelector<HTMLButtonElement>('.language-list [data-language="ko"]')!.click();
    expect(await until(() => document.documentElement.lang === 'ko')).toBe(true);
    await quiet();
    expect([n >= 25, bad], `이름 본 칸 ${n} · 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([true, []]);
  }, 30_000);

  it('(바) 이름이 가리키는 묶음 제목·탭 글은 네 사전에 한글 없이(새 원문 0), 훑은 칸 합계', () => {
    const bad: string[] = [];
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) {
      const dict = catalogs[lang] as Record<string, string>;
      for (const key of NAME_TEXTS) {
        const value = dict[key];
        if (typeof value !== 'string' || !value.trim() || /[가-힣]/.test(value)) bad.push(`${lang} 「${key}」 → ${String(value)}`);
      }
    }
    expect(bad, `사전 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    expect([all.tables >= 5, all.groups >= 7, all.lists >= 5, all.pairs >= 30, all.fields >= 20], JSON.stringify(all)).toEqual([true, true, true, true, true]);
  });
});

// ───────────────────────── (B) 워크플로 시간 한도 ─────────────────────────
const WORKFLOWS = ['ci.yml', 'deploy.yml', 'mobile-validation.yml'] as const;
/** 306차 표 B1 — [워크플로, 작업 열쇠, 최근 다섯 성공 실행의 가장 긴 작업 시간(초)] */
const JOB_MAX: readonly (readonly [string, string, number])[] = [
  ['ci.yml', 'test', 57],
  // 326차 새 작업(실패·취소 조각 가르기 — 실패한 실행에서만 돎): 작업 준비 + gh api 한 번 약 15초, 단계가 늦게 채워진 조각이 있으면 15초 쉬고 두 번까지 더 받아
  // 어림 50초(#371 첫 실행이 그 꼴 — 돈 뒤 리드가 실측으로 갱신). 한도 5분 ≥ × 2
  ['ci.yml', 'triage', 50],
  ['deploy.yml', 'build', 34],
  // 다섯 모두 301차 「같은 트리 건너뜀」 길(4~15초) — 판정이 어긋나면 다 도는 길은 PR 조각과 같은 명령이라 그 가장 긴 값
  ['deploy.yml', 'test', 57],
  ['deploy.yml', 'deploy', 61],
  ['deploy.yml', 'baseline-reports', 52],
  ['mobile-validation.yml', 'validate-mobile', 53],
  ['mobile-validation.yml', 'browser-check', 40],
];
/** 표 B2 — 단계 한도가 있는 단계 [워크플로, 단계 이름 앞 조각, 최근 다섯 실행 가장 긴 단계 시간(초 — 2초 밑은 2)] */
const STEP_MAX: readonly (readonly [string, string, number])[] = [
  ['deploy.yml', 'Check whether a pull request already passed', 10],
  ['deploy.yml', 'Confirm the live site serves this build', 49],
  ['deploy.yml', 'Wait for mobile audit tools', 2],
  ['deploy.yml', 'Measure the baseline cold mobile loads', 21],
  ['mobile-validation.yml', 'Wait for mobile audit tools', 2],
  ['mobile-validation.yml', 'Compare cold mobile loads', 20],
  ['mobile-validation.yml', 'Wait for browser check tools', 2],
  ['mobile-validation.yml', 'Check the candidate build in a mobile browser', 14],
];
interface Job {
  readonly file: string;
  readonly key: string;
  readonly limit: number | null;
  readonly steps: readonly { readonly name: string; readonly limit: number }[];
}
/** 워크플로 글의 작업(jobs: 아래 두 칸 들여쓴 열쇠)마다 작업 단위 한도(네 칸)·단계 한도(여덟 칸) */
function jobsOf(file: string): Job[] {
  const src = read(`.github/workflows/${file}`);
  const body = src.slice(src.search(/^jobs:\s*$/m));
  return body
    .split(/^ {2}(?=[A-Za-z0-9_-]+:\s*$)/m)
    .slice(1)
    .map((part) => {
      const key = /^([A-Za-z0-9_-]+):/.exec(part)![1]!;
      const lim = /^ {4}timeout-minutes:\s*(\d+)\s*$/m.exec(part);
      const steps = part
        .split(/^ {6}- /m)
        .slice(1)
        .flatMap((s) => {
          const tm = /^ {8}timeout-minutes:\s*(\d+)\s*$/m.exec(s);
          return tm ? [{ name: (/^name:\s*(.+)$/m.exec(s)?.[1] ?? s.split('\n')[0]!).trim(), limit: Number(tm[1]) }] : [];
        });
      return { file, key, limit: lim ? Number(lim[1]) : null, steps };
    });
}

describe('306차 (B) CI 작업·단계 시간 한도 — 워크플로 글', () => {
  it('세 워크플로의 작업마다 작업 단위 timeout-minutes가 있고(기본 360분 0) 한도 ≥ 최근 가장 긴 시간 × 2 — 작업 표 B1과 워크플로가 같다', () => {
    const jobs = WORKFLOWS.flatMap(jobsOf);
    const bad: string[] = [];
    for (const j of jobs) {
      const row = JOB_MAX.find(([f, k]) => f === j.file && k === j.key);
      if (j.limit === null) bad.push(`${j.file} ${j.key}: 작업 단위 timeout-minutes 없음(GitHub 기본 360분 — 멈추면 러너 분을 먹는다)`);
      if (!row) bad.push(`${j.file} ${j.key}: 표 B1 밖 작업 — 최근 실행의 가장 긴 시간과 함께 표에`);
      else if (j.limit !== null && j.limit * 60 < row[2] * 2) bad.push(`${j.file} ${j.key}: 한도 ${j.limit}분 < 최근 가장 긴 ${row[2]}초 × 2(흔들림으로 끊길 수 있음)`);
    }
    for (const [f, k] of JOB_MAX) if (!jobs.some((j) => j.file === f && j.key === k)) bad.push(`${f} ${k}: 표 B1에 있는데 워크플로에 없음`);
    expect([jobs.length, bad], `작업 ${jobs.length} · 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([8, []]);
  });

  it('단계 한도가 있는 단계는 표 B2와 같고 한도 ≥ 최근 가장 긴 시간 × 2, 작업·단계 한도 줄 합은 16(ci 2 — 326차 triage·deploy 8·mobile 6)', () => {
    const jobs = WORKFLOWS.flatMap(jobsOf);
    const steps = jobs.flatMap((j) => j.steps.map((s) => ({ file: j.file, ...s })));
    const bad: string[] = [];
    for (const s of steps) {
      const row = STEP_MAX.find(([f, n]) => f === s.file && s.name.startsWith(n));
      if (!row) bad.push(`${s.file} 「${s.name}」: 표 B2 밖 단계 한도 — 최근 실행의 가장 긴 시간과 함께 표에`);
      else if (s.limit * 60 < row[2] * 2) bad.push(`${s.file} 「${s.name}」: 한도 ${s.limit}분 < 최근 가장 긴 ${row[2]}초 × 2`);
    }
    for (const [f, n] of STEP_MAX) if (!steps.some((s) => s.file === f && s.name.startsWith(n))) bad.push(`${f} 「${n}」: 표 B2에 있는데 워크플로에 한도 단계가 없음`);
    const lines = WORKFLOWS.map((f) => (read(`.github/workflows/${f}`).match(/^\s*timeout-minutes:/gm) ?? []).length);
    expect([steps.length, lines, bad], `단계 ${steps.length} · 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([8, [2, 8, 6], []]);
  });
});
