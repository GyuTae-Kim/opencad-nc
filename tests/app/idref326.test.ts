// @vitest-environment jsdom
/**
 * 326차: id 참조 무결성 감사(WCAG 4.1.2 이름·역할·값 · 1.3.1 정보와 관계). 감사 표는 .runtime/r326/idref-table.md.
 * 화면 낭독기·음성 입력 사용자는 접근 이름·설명으로 칸과 단추를 찾는다 — 가리키는 id가 없으면 이름·설명이 말없이 비고, 같은 id가 둘이면 다른 칸의 글이 읽힌다.
 * - 정적 표: src/app의 주석 밖 줄에서 id를 가리키는 속성(aria-labelledby·describedby·controls·owns·activedescendant·errormessage·details,
 *   label for·input list·headers·form·popovertarget)을 두는 자리와 DOM id를 만드는 자리를 파일마다 세어 고정한다 — 새 자리는 실제 앱 셈과 함께 표에.
 * - 실제 앱(jsdom)에서 상태를 돌며(시작 화면·최근 문서 → 최근 문서로 연 문서·알림 셋 → 패널 코드·공구·정보 탭·숫자 칸 오류 글·탭 오가기 → 깎기 탭 →
 *   펼침 메뉴·단면 상자·언어 목록(site-kit) → 단축키 창 두 번 → 영어 화면 → site-kit 방문 통계 상자 → 판단 띠 둘인 다른 문서·한 줄 닫기)
 *   ① 문서 안 같은 id 0, ② 가리키는 id마다 getElementById가 하나를 찾음, ③ aria-activedescendant는 그 위젯(또는 controls·owns 대상) 안,
 *   ④ label[for] 대상은 레이블 받는 요소, ⑤ 다시 그리기·다시 열기(최근 문서·같은 알림·탭 오가기·단축키 창 둘째·다시 연 문서)에도 ①②,
 *   ⑥ 가리켜진 요소가 숨은 것(hidden·기기 갈래 CSS)은 이름·설명 계산에 쓰여 어김이 아님 — 수만 적음. (다) site-kit id(language-menu·방문 통계 상자)와 앱 id 겹침 0.
 *   어긴 것 목록 전체(상태·속성·id)를 메시지로, 셈이 어김을 잡는지 스스로 확인.
 * - 셈 밖: 코어(3D 보기 캔버스 안 — 가짜 뷰어), site-kit 안(자리만), 시험 파일이 꾸민 DOM(스스로 확인 칸은 따로 셈).
 * 뷰어 코어(WebGL)는 가짜(묶음 하나 — 정보 탭 묶음 목록), 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄(302차 꼴),
 * 기다림은 마감 시간 안 조건(ci-guard 13번), 앱이 받는 조각은 미리(5번), 가짜·번역층은 시험 끝에 되돌린다(18·19번).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    handleKey(): boolean {
      return false;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
    }
    getProjection(): string {
      return 'perspective';
    }
    getRenderMode(): string {
      return 'shadedEdges';
    }
    /** 정보 탭 묶음 목록(panel-groups-title을 가리키는 묶음)이 그려지게 하나 */
    groups(): unknown[] {
      return [{ name: '급속 이송', visible: true, count: 2 }];
    }
  }
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  // new로 부르면 돌려준 객체가 그 값이 된다(가짜 뷰어의 Proxy와 같은 길)
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { toast, undoToast } from '../../src/app/dom';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭을 그린 앱의 장면 올리기 시계를 시험 끝에 비운다(깎기는 켜지 않는다 — 새 시험 파일은 맨 위에 둔다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const APP_DIR = join(ROOT, 'src/app');
const enc = new TextEncoder();
/** 최근 문서로 여는 프로그램: 공구 T1(절삭 — 공구 표 Z 최저 단추)·G53 경고 둘(nontext312 표본) */
const WARN = ['G21 G90 G17', 'T1 M6', 'G0 X0 Y0 Z10', 'G1 Z-1 F100', 'G53 G0 Z0', 'G0 X10', 'G1 Z-1', 'G53 G0 Z0', 'M30'].join('\n');
/** 판단 띠 둘(Siemens 판별·찾지 못한 프로그램 — 302·310·312차 표본) */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');

// ───────────────────────── 정적 표(주석 밖 줄 — 326차 grep 셈) ─────────────────────────

/** [파일 속성 수] — id를 가리키는 속성을 두는 자리(객체 열쇠·setAttribute). 표: .runtime/r326/idref-table.md */
const REF_SITES = [
  'app.ts aria-describedby 2',
  'app.ts aria-labelledby 2',
  'dom.ts aria-describedby 2',
  'notices.ts aria-describedby 1',
  'panel-info.ts aria-describedby 3',
  'panel-info.ts aria-labelledby 6',
  'panel.ts aria-controls 1',
  'panel.ts aria-labelledby 1',
  // 634차: 회전수마다의 토크 칸의 틀린 줄(같은 상자의 바로 밑)
  'power-ui.ts aria-describedby 1',
  'shortcuts.ts aria-labelledby 2',
  'sim.ts aria-describedby 2',
  'sim.ts aria-labelledby 1',
  // 유입 ④-1: 주소로 열기 상자 둘(url-dialog.ts — 상자 이름 = 제목 h2, 설명 = 본문 문단, 주소 칸 설명 = 안내 줄·받지 않는 주소 글 — 모두 같은 상자 안에 같이 만든다)
  'url-dialog.ts aria-describedby 3',
  'url-dialog.ts aria-labelledby 1',
];
/** [파일 수] — DOM id를 만드는 자리(`id: '…'`·`id: \`…\``·`id: who …`·`{ id }`·`x.id = …`) */
// 578차: 여러 장 견주기의 상태 글도 id가 cmp-status다(견주기 탭은 한 번에 하나만 그린다)
// 588차: 한꺼번에 인쇄·저장의 진행 글 cmp-batch(탭에 하나, 가리키는 곳 없음)
// 589차: 여러 짝을 담은 종이의 짝마다의 첫 쪽 set-pair-N(set-sheet.ts — 번호마다 하나라 겹치지 않고, 가리키는 곳은 첫 쪽 목록의 href, 인쇄가 끝나면 함께 뗀다)
// 590차: 깎은 모양 묶음(shape-ui.ts — 그 칸 cmp-shape, 상태 글 shape-status, 칠하기 상자 shape-paint. 나머지 둘은 3D 그물의 id라 DOM이 아니다. 견주기 탭에 묶음 하나, 가리키는 곳 없음)
// 591차: 목표 모양을 놓는 자리(target-ui.ts — 단위 stl-unit·허용치 stl-tol, 나머지 하나는 두 범위의 줄과 「가운데에 맞춤」에 다는 이름. 견주기 탭에 하나, 가리키는 곳 없음)
// 592차: 아래에서도 깎은 소재의 3D 그물(shape-under-… — DOM이 아님) 하나. 놓는 자리는 두 묶음(stl · stl2)이 같은 함수라 이름마다 갈래가 붙는다(up·turn·move·range·stock·fit), 읽는 중이거나 읽지 못한 까닭 stl2-why
// 595차: 견줄 부품 고르기 stl-part(목표 모양을 놓는 자리에 하나, 가리키는 곳 없음)
// 600차: 목표 모양의 옆면에 칠하기 상자 shape-paint-goal은 shape-paint와 한 줄에서 만들고(가리키는 곳 없음), 목표 모양의 3D 그물 하나(shape-goal — DOM이 아님)를 더함
// 596차: 두 물림을 나눌 자리의 목록 split-spots와 단추 split-go(그 밖에 줄 번호 split-line · 몇 번째 split-nth는 한 함수에 넘기는 이름. 견주기 탭에 묶음 하나, 가리키는 곳 없음)
// 601차: 물림이 바뀐 것으로 보이는 자리의 칸 shape-turns와 단추 shape-turns-go(깎은 모양 묶음에 하나, 가리키는 곳 없음). 더한 파일의 나눌 자리는 파일마다 번호가 붙은 이름이라 겹치지 않는다(split2-spots)
// 610차: 모든 면을 합친 모양의 3D 그물 sim-whole-N(whole.ts — DOM이 아님)
// 611차: 합친 모양에서 자루 · 홀더가 닿은 곳의 3D 그물 sim-hits-N(sim.ts — DOM이 아님)
// 613차: 고정구와 거기에 닿은 곳의 3D 그물 sim-fixture-N · sim-fixture-pins-N(fixture-ui.ts — DOM이 아님)
// 632차: 무는 양의 색으로 칠한 길의 3D 그물 sim-feed(feeds-ui.ts — DOM이 아님). 634차: 같은 그물과 토크 표의 틀린 줄(power-ui.ts). 636차: 색 띠를 짓는 셈을 power-ui.ts 하나로 모아 feeds-ui.ts의 것이 없어짐
// 660차: craft-ui.ts 1 — 더한 가공에 단 번호(DOM이 아님)
const ID_SITES = ['app.ts 4', 'compare-set.ts 2', 'compare-ui.ts 3', 'craft-ui.ts 1', 'dom.ts 1', 'fixture-ui.ts 2', 'notices.ts 1', 'panel-info.ts 8', 'panel.ts 2', 'power-ui.ts 2', 'set-sheet.ts 1', 'shape-ui.ts 7', 'shortcuts.ts 1', 'sim.ts 4', 'target-ui.ts 11', 'url-dialog.ts 5', 'whole.ts 1'];
const REF_RE = /'(aria-(?:labelledby|describedby|controls|owns|activedescendant|errormessage|details))'\s*[:,]|\b(for|list|headers|form|popovertarget):\s*['`]|setAttribute\('(for|list|headers|form|popovertarget)',|\.(htmlFor)\s*=/g;
const ID_RE = /\bid: (?:['`]|who\b)|\{ id \}|\.id = /g;

function staticTable(): { refs: string[]; ids: string[] } {
  const refs: string[] = [];
  const ids: string[] = [];
  for (const f of readdirSync(APP_DIR)
    .filter((n) => n.endsWith('.ts'))
    .sort()) {
    const lines = readFileSync(join(APP_DIR, f), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l));
    const per = new Map<string, number>();
    let made = 0;
    for (const l of lines) {
      for (const m of l.matchAll(REF_RE)) {
        const a = m[1] ?? m[2] ?? m[3] ?? m[4]!;
        per.set(a, (per.get(a) ?? 0) + 1);
      }
      made += [...l.matchAll(ID_RE)].length;
    }
    for (const [a, n] of [...per].sort()) refs.push(`${f} ${a} ${n}`);
    if (made) ids.push(`${f} ${made}`);
  }
  return { refs, ids };
}

// ───────────────────────── 실제 앱 셈 ─────────────────────────

const IDREF = ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant', 'aria-errormessage', 'aria-details'] as const;
/** 레이블 받는 요소(HTML labelable — input type=hidden 뺌) */
const LABELABLE = /^(input|select|textarea|button|meter|output|progress)$/;
/** site-kit 몫(언어 고르기·언어 목록·방문 통계 상자) — 안은 셈 밖, 앱 id와 겹침만 본다 */
const KIT = '.language-control, .language-list, #opencad-analytics-choice';
const KIT_IDS = ['language-menu', 'opencad-analytics-choice', 'opencad-ga4'];
/** 번호 꼴 id는 꼴로(toast-3 → toast-N) */
const shape = (id: string): string => id.replace(/\d+/g, 'N');
const where = (el: Element): string => `${el.localName}${el.id ? `#${el.id}` : ''}${el.classList.length ? `.${[...el.classList].join('.')}` : ''}`;
/** ⑥ 숨은 대상: hidden·aria-hidden 안이거나 기기 갈래 CSS(fine-only·coarse-only — 한 기기에서는 display:none) */
const hiddenEl = (el: Element): boolean => !!el.closest('[hidden], [aria-hidden="true"], .fine-only, .coarse-only');

interface Tally {
  refs: number;
  /** 본 「속성 → id 꼴」(site-kit 것은 앞에 site-kit) */
  readonly seen: Set<string>;
  /** ⑥ 숨은 대상 「속성 → id 꼴」 */
  readonly hidden: Set<string>;
  readonly states: string[];
  /** 빈 조각 링크(href="#" — 건너뛰기 링크: 누름 듣개가 초점을 옮김, 셈 밖) */
  emptyHash: number;
}
const tally = (): Tally => ({ refs: 0, seen: new Set(), hidden: new Set(), states: [], emptyHash: 0 });

/** el의 속성 a가 가리키는 ids를 본다(②·③·④·⑥) */
function check(state: string, el: Element, a: string, ids: string[], bad: string[], t: Tally): void {
  const kit = !!el.closest(KIT);
  for (const id of ids) {
    t.refs++;
    t.seen.add(`${kit ? 'site-kit ' : ''}${a} → ${shape(id)}`);
    const to = document.getElementById(id);
    if (!to) {
      bad.push(`${state} ② ${where(el)} ${a}="${el.getAttribute(a) ?? id}" — id 「${id}」 없음`);
      continue;
    }
    if (hiddenEl(to)) t.hidden.add(`${a} → ${shape(id)}`);
    if (a === 'aria-activedescendant') {
      const owners = [el, ...['aria-controls', 'aria-owns'].flatMap((k) => (el.getAttribute(k) ?? '').split(/\s+/).filter(Boolean).map((x) => document.getElementById(x)))];
      if (!owners.some((o) => !!o && o !== to && o.contains(to))) bad.push(`${state} ③ ${where(el)} aria-activedescendant 「${id}」가 그 위젯·controls·owns 밖`);
    }
    if (a === 'for' && (!LABELABLE.test(to.localName) || (to as HTMLInputElement).type === 'hidden')) bad.push(`${state} ④ ${where(el)} for 「${id}」 → ${where(to)}(레이블 받는 요소가 아님)`);
  }
}

/** 지금 문서 한 번: ① 같은 id · ②~④ · (다) site-kit id 겹침 · ⑥ 숨은 대상 */
function audit(state: string, bad: string[], t: Tally): void {
  const byId = new Map<string, Element[]>();
  for (const el of document.querySelectorAll('[id]')) byId.set(el.id, [...(byId.get(el.id) ?? []), el]);
  for (const [id, els] of byId) if (els.length > 1) bad.push(`${state} ① 같은 id 「${id}」 ${els.length}개 — ${els.map(where).join(' · ')}`);
  for (const id of KIT_IDS) for (const el of byId.get(id) ?? []) if (!el.closest(KIT) && el.localName !== 'script') bad.push(`${state} (다) site-kit id 「${id}」를 앱 요소가 씀 — ${where(el)}`);
  for (const a of IDREF)
    for (const el of document.querySelectorAll(`[${a}]`)) {
      if (el.closest('.v3d')) continue;
      const v = (el.getAttribute(a) ?? '').trim();
      if (!v) {
        bad.push(`${state} ② ${where(el)} ${a} 빈 값`);
        continue;
      }
      check(state, el, a, a === 'aria-activedescendant' ? [v] : v.split(/\s+/), bad, t);
    }
  for (const el of document.querySelectorAll('label[for]')) check(state, el, 'for', [el.getAttribute('for')!], bad, t);
  for (const [sel, a] of [
    ['input[list]', 'list'],
    ['[form]', 'form'],
    ['[popovertarget]', 'popovertarget'],
  ] as const)
    for (const el of document.querySelectorAll(sel)) check(state, el, a, [el.getAttribute(a)!], bad, t);
  for (const el of document.querySelectorAll('td[headers], th[headers]')) check(state, el, 'headers', el.getAttribute('headers')!.trim().split(/\s+/), bad, t);
  for (const el of document.querySelectorAll('a[href^="#"]')) {
    const id = decodeURIComponent(el.getAttribute('href')!.slice(1));
    if (id) check(state, el, 'href', [id], bad, t);
    else t.emptyHash++;
  }
}

/** 꼭 본 「속성 → id 꼴」(실제 앱이 이 상태들에서 그리는 자리 — 정적 표의 갈래마다 하나 이상) */
const REQUIRED = [
  'aria-labelledby → dz-name',
  'aria-describedby → dz-desc',
  'aria-labelledby → recent-title',
  'aria-describedby → recent-N',
  'aria-describedby → toast-N',
  'aria-describedby → nt-dialect-siemens',
  'aria-describedby → nt-missing-program',
  'aria-controls → panel-body',
  'aria-labelledby → panel-tab-code',
  'aria-labelledby → panel-tab-tools',
  'aria-labelledby → panel-tab-info',
  'aria-labelledby → panel-tab-sim',
  'aria-labelledby → ztwN',
  'aria-labelledby → twN',
  'aria-labelledby → info-by-N',
  'aria-labelledby → panel-groups-title',
  'aria-describedby → info-note-N',
  'aria-describedby → info-err-N',
  'aria-labelledby → sim-by-N',
  'aria-labelledby → sc-title-N',
  'site-kit aria-controls → language-menu',
];

// ───────────────────────── DOM 도우미 ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 걸린 프레임을 돌린다(그 안에서 건 것은 다음 번 — 열 번 한도: 재생 고리는 늘 하나 남음 — 302차 꼴) */
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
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
const settle = async (): Promise<void> => {
  runFrames();
  await quiet();
  runFrames();
};
/** 칸에 글을 치고 끝낸다(change) — bad면 브라우저가 읽지 못한 글(빈 값 + validity.badInput — 229차 input-error 꼴) */
function put(el: HTMLInputElement, v: string, bad = false): void {
  Object.defineProperty(el, 'validity', { configurable: true, value: { badInput: bad } });
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

let dispose: (() => void) | undefined;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
  await import('../../src/app/shortcuts');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  vi.unstubAllGlobals();
});

describe('326차 id 참조 무결성 — 정적 표·실제 앱 상태마다 ①~⑥', () => {
  it('id 참조 표(정적 grep 셈): 가리키는 자리 28·만드는 자리 55가 표와 같다 — 새 자리는 실제 앱 셈과 함께 표에', () => {
    const { refs, ids } = staticTable();
    expect({ refs, ids }).toEqual({ refs: REF_SITES, ids: ID_SITES });
    const sum = (rows: string[]): number => rows.reduce((s, r) => s + Number(r.split(' ').at(-1)), 0);
    expect([sum(refs), sum(ids)]).toEqual([28, 56]);
  });

  it('상태마다 ① 같은 id 0 · ② 가리키는 id 있음 · ③ activedescendant 안 · ④ label for 대상 · ⑤ 다시 그리기·다시 열기 · (다) site-kit 겹침 0 — 어긴 것 전체', async () => {
    const t0 = Date.now();
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const backend = memoryBackend();
    backend.entries.set('a', { entry: { id: 'a', name: 'part.nc', size: 2048, time: Date.now() - 3_600_000 }, data: enc.encode(WARN).buffer as ArrayBuffer });
    const app = new NcViewerApp(root, { recent: new RecentStore(backend) });
    dispose = await installLocalization(root);
    const api = window.opencadApp!;
    const bad: string[] = [];
    const t = tally();
    const look = async (state: string): Promise<void> => {
      await settle();
      audit(state, bad, t);
      t.states.push(state);
    };
    const tab = async (k: string, ready: string): Promise<void> => {
      root.querySelector<HTMLButtonElement>(`.panel-tabs [role="tab"][data-tab="${k}"]`)!.click();
      await until(() => !!root.querySelector(ready));
    };

    // S1 시작 화면 · 최근 문서 하나(dropzone 이름·설명, 최근 문서 묶음 이름, ✕ 설명) · ⑤ 목록 다시 그림
    await app.renderRecent();
    await until(() => !!root.querySelector('.recent-del'));
    await look('S1 시작 화면 · 최근 문서');
    await app.renderRecent();
    await look('S1b 최근 문서 다시 그림');

    // S2 최근 문서로 연 문서 · 알림 셋(안내·오류·되돌리기 단추 — 단추 설명이 알림 상자) · ⑤ 같은 글 알림 다시(앞 것을 떼고 새로)
    root.querySelector<HTMLButtonElement>('.recent-open')!.click();
    await until(() => api.state.parsed && api.state.docName === 'part.nc');
    toast('새 버전이 있습니다.', 'info', 60_000);
    toast('그림을 저장하지 못했습니다.', 'error', 60_000);
    undoToast('최근 문서에서 지웠습니다.', () => {});
    await look('S2 최근 문서로 연 문서 · 알림 셋');
    toast('새 버전이 있습니다.', 'info', 60_000);
    await look('S2b 같은 알림 다시');

    // S3~S5 패널 탭(몸통 이름 = 지금 탭 단추, 탭 단추 aria-controls = 몸통) — 공구 탭 Z 최저 단추, 정보 탭 이름-값 짝·묶음·다시 읽기 예고
    api.togglePanel(true);
    api.setPanelTab('code');
    await until(() => !!root.querySelector('.panel-body .code-list'));
    await look('S3 패널 · 코드 탭');
    await tab('tools', '.panel-body table.tools');
    await look('S4 패널 · 공구 탭');
    await tab('info', '.panel-body .groups');
    await look('S5 패널 · 정보 탭');
    // 숫자 칸 오류 글(info-err-N — 읽지 못한 글) · ⑤ 탭을 오가 다시 그림
    put(root.querySelector<HTMLInputElement>('.panel-body input.num-input')!, '', true);
    await until(() => !!root.querySelector('.panel-body .num-err'));
    await look('S5b 정보 탭 · 숫자 칸 오류 글');
    await tab('code', '.panel-body .code-list');
    await tab('info', '.panel-body .groups');
    await look('S5c 탭을 오가 다시 그린 정보 탭');

    // S6 깎기 탭(조각 받음 — 켜지 않음): 묶음 이름·상태 글
    await tab('sim', '.panel-body .sim-status');
    await look('S6 패널 · 깎기 탭');

    // S7 펼침 메뉴 · S8 단면 상자(비모달) · S9 언어 목록(site-kit — 단추 aria-controls)
    const menu = [...root.querySelectorAll<HTMLButtonElement>('.toolbar button[aria-haspopup="menu"]')].find((b) => !b.disabled)!;
    menu.click();
    await until(() => menu.getAttribute('aria-expanded') === 'true');
    await look('S7 펼침 메뉴');
    menu.click();
    const sec = root.querySelector<HTMLButtonElement>('.toolbar button[aria-haspopup="dialog"]')!;
    sec.click();
    await until(() => root.querySelector<HTMLElement>('.sec-pop')?.hidden === false);
    await look('S8 단면 상자');
    sec.click();
    const lang = document.querySelector<HTMLButtonElement>('.language-trigger')!;
    lang.click();
    await until(() => lang.getAttribute('aria-expanded') === 'true');
    await look('S9 언어 목록(site-kit)');
    lang.click();

    // S10 키보드 단축키 창(모달) — ⑤ 닫고 다시 열어도 창 하나·제목 id 하나
    for (const n of [1, 2]) {
      (document.activeElement as HTMLElement | null)?.blur();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
      await until(() => !!document.querySelector('[role="dialog"][aria-modal="true"]'));
      await look(`S10 단축키 창(${n}번째)`);
      if (document.querySelectorAll('.sc-box').length !== 1) bad.push(`S10 단축키 창(${n}번째) ⑤ 창 ${document.querySelectorAll('.sc-box').length}개(하나여야)`);
      document.querySelector<HTMLButtonElement>('.sc-close')!.click();
      await until(() => !document.querySelector('[role="dialog"][aria-modal="true"]'));
    }

    // S11 영어 화면 · 정보 탭(번역층이 칸 글을 옮겨도 id·참조 그대로)
    await tab('info', '.panel-body .groups');
    document.querySelector<HTMLButtonElement>('.language-list [data-language="en"]')!.click();
    await until(() => document.documentElement.lang === 'en');
    await look('S11 영어 화면 · 정보 탭');
    document.querySelector<HTMLButtonElement>('.language-list [data-language="ko"]')!.click();
    await until(() => document.documentElement.lang === 'ko');

    // S12 (다) site-kit 방문 통계 상자(게시 주소에서만 — analytics.ts가 body 끝에 붙이는 aside 꼴)가 떠도 겹침 0
    const consent = document.createElement('aside');
    consent.id = 'opencad-analytics-choice';
    consent.setAttribute('aria-label', '방문 통계 설정');
    consent.append(Object.assign(document.createElement('button'), { type: 'button', textContent: '허용' }));
    document.body.append(consent);
    await look('S12 site-kit 방문 통계 상자');
    consent.remove();

    // S13 ⑤ 다른 문서(판단 띠 둘 — ✕ 설명이 띠 줄 글) · 한 줄 닫기(띠 다시 그림)
    expect(await app.openBuffer('part.MPF', enc.encode(SIE).buffer as ArrayBuffer)).toBe(true);
    await until(() => root.querySelectorAll('.notice-bar [data-notice]').length === 2);
    await look('S13 판단 띠 둘인 문서');
    root.querySelector<HTMLButtonElement>('.notice-bar [data-notice] .mb-btn.icon')!.click();
    await until(() => root.querySelectorAll('.notice-bar [data-notice]').length === 1);
    await look('S13b 판단 띠 한 줄 닫음');

    const seen = [...t.seen].sort();
    const missed = REQUIRED.filter((k) => !t.seen.has(k));
    console.info(
      `326차 id 참조: 상태 ${t.states.length} · 본 참조 ${t.refs} · 갈래 ${seen.length} [${seen.join(' / ')}] · 숨은 대상 ${t.hidden.size} [${[...t.hidden].sort().join(' / ')}] · 빈 조각 링크 ${t.emptyHash} · ${Date.now() - t0} ms`,
    );
    expect(missed, `이 상태들에서 보지 못한 참조 갈래(상태를 넓히거나 표를 고친다): ${missed.join(' · ')}`).toEqual([]);
    expect(bad, `id 참조 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈이 어김을 잡는다(스스로 확인): 같은 id·없는 id·activedescendant 밖·레이블 못 받는 for·없는 list·site-kit id를 쓴 앱 요소', () => {
    document.body.innerHTML =
      '<p id="dup326">가</p><p id="dup326">나</p><button type="button" aria-labelledby="dup326 none326">x</button><label for="lab326">y</label><div id="lab326"></div>' +
      '<div role="listbox" tabindex="0" aria-activedescendant="opt326"></div><div role="option" id="opt326">o</div><input list="nolist326"><div id="language-menu"></div>' +
      '<a class="skip-link" href="#">건너뛰기</a><a href="#lab326">닿음</a><div hidden><p id="hid326">숨음</p></div><button type="button" aria-describedby="hid326">h</button>';
    const bad: string[] = [];
    const t = tally();
    audit('스스로', bad, t);
    const want = ['① 같은 id 「dup326」', 'id 「none326」 없음', '③ div aria-activedescendant 「opt326」', '④ label for 「lab326」', 'id 「nolist326」 없음', '(다) site-kit id 「language-menu」'];
    expect(want.filter((k) => !bad.some((b) => b.includes(k)))).toEqual([]);
    expect([bad.length, t.emptyHash, [...t.hidden]]).toEqual([6, 1, ['aria-describedby → hidN']]);
  });
});
