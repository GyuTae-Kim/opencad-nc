// @vitest-environment jsdom
/**
 * 338차: 큰 목록 DOM 크기 감사 — 파일이 커서 항목이 수만 개가 되는 목록(코드 탭 프로그램 줄·찾기 결과·해석 경고·공구 표·가공 표·보정 구간)이
 * ① DOM 마디를 한꺼번에 몇 개 만드는지(줄 수 N에 비례하는지 — 1천·1만 줄 두 크기로 견줌), ② 잘라 보이거나 가상화한 목록이면 화면 낭독기가 전체 수와 지금 자리를
 * 아는지(aria-setsize·aria-posinset·머리 글의 전체 수), ③ 키보드로 끝·찾은 줄까지 가는지, ④ 「처리는 로컬이니 파일 크기로 거절하거나 자르지 말 것」(2026-11-02 사용자)과
 * 맞는지 — 해석·자료는 자르지 않고 보이는 DOM만 나눠 그린다. 감사 표는 .runtime/r338/progress.md 1절(L1~L16).
 * 실제 앱(jsdom·가짜 뷰어·해석은 진짜 parseForView — structure306·inp288 꼴), 시험 글은 시험 안에서 만든다(파일 픽스처 0). 어긴 것은 목록 전체를 메시지로
 * (잰 마디 수도 메시지에 — 통과하면 찍지 않아 CI 로그 잡음 0).
 * 520차(④ — 「자르지 말 것」): 해석 경고(모으기 300·목록 300·글마다 줄 200)·보정 구간 20·선반 공구 칸 12·찾지 못한 프로그램 20·한 줄의 이동 5,000 한도를 거둔 것과,
 * 판재 문서의 코드 줄을 어느 길로 골라도 같은 가공이 골라지는 것(누름·찾기·↑↓·경고·자동화 API)을 맨 아래 묶음에서 본다.
 * 기다림은 vi.waitFor(마감 시간 안 조건 — ci-guard 13번), 받는 조각은 미리(5번), 깎기 시계는 useSimTimers(18번), 전역 가짜·듣개는 파일 끝에 되돌린다(19번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    private sc: { lines?: { group?: string }[] } | null = null;
    /** 520차: 지금 선분 강조의 선분 수·항목 강조 id */
    segs = 0;
    lit: string[] = [];
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setScene(s: { lines?: { group?: string }[] }): void {
      this.sc = s;
    }
    setHighlightSegments(p: Float32Array | null): void {
      this.segs = (p?.length ?? 0) / 6;
    }
    highlight(ids: string[] | null): void {
      this.lit = ids ?? [];
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.sc;
    }
    getProjection(): string {
      return 'perspective';
    }
    getRenderMode(): string {
      return 'shadedEdges';
    }
    /** 묶음 켜고 끄기 목록(정보 탭 L10) — 장면 선분 묶음마다 하나(코어 groups 꼴) */
    groups(): { name: string; visible: boolean; count: number }[] {
      const m = new Map<string, number>();
      for (const l of this.sc?.lines ?? []) if (l.group) m.set(l.group, (m.get(l.group) ?? 0) + 1);
      return [...m].map(([name, count]) => ({ name, visible: true, count }));
    }
  }
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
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

import type { SceneIssue } from 'opencad-viewer3d';
import { NcViewerApp } from '../../src/app/app';
import { loadViewerCore } from '../../src/app/core';
import { sceneIssueGroup } from '../../src/app/panel-info';
import { RecentStore } from '../../src/app/recent';
import { NcWarnings } from '../../src/model';
import { VirtualList } from '../../src/view/vlist';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 실제 앱 시험 — 공용 정리 도우미를 맨 위에서 부른다(ci-guard 18번)
useSimTimers();

const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;

/**
 * 큰 합성 G-code: 줄 lines개 안팎, 공구 lines/100개(공구 표·묶음이 줄 수에 비례하게), 셋째 줄마다 해석기가 무시하는 G10 L 꼴(경고 — 서로 다른 글 500가지,
 * 1만 줄이면 경고 약 3,300번)
 */
function bigNc(lines: number): string {
  const out = ['%', 'O1000', 'G21 G90 G17 G54'];
  const tools = Math.max(1, Math.round(lines / 100));
  const per = Math.floor((lines - 5) / tools);
  for (let t = 1; t <= tools; t++) {
    out.push(`T${t} M6`, 'G0 X0 Y0 Z5');
    for (let i = 0; i < per - 2 && out.length < lines - 1; i++) out.push(i % 3 === 2 ? `G10 L${100 + ((t * per + i) % 500)} P1` : `G1 X${(i % 40) * 0.5} Y${t} Z-1 F1200`);
  }
  out.push('M30');
  return `${out.join('\n')}\n`;
}

/** 판재(woodWOP MPR): 판 하나에 윗면 구멍 가공 ops개(가공 표가 가공 수에 비례 — structure306 MPR 꼴) */
function bigMpr(ops: number): string {
  const head = ['[H', 'VERSION="4.0 Alpha"', '_BSX=600', '_BSY=400', '_BSZ=19', '', '[001', 'DM="12"', 'KM="DEPTH"', '', '<100 \\WerkStck\\', 'LA="600"', 'BR="400"', 'DI="19"', ''];
  const body = Array.from({ length: ops }, (_, i) => ['<102 \\BohrVert\\', `XA="${10 + (i % 58) * 10}"`, `YA="${10 + (Math.floor(i / 58) % 38) * 10}"`, 'TI="DM"', 'DU="8"', `MNM="drill ${i + 1}"`, '']).flat();
  return [...head, ...body].join('\n');
}

/** 반경 보정 구간 runs개(보정 경로로 읽으면 정보 탭 보기 선택에 구간 목록 — structure306 MILL 꼴을 되풀이) */
function compNc(runs: number): string {
  const out = ['G21 G90 G17', '(T1 D=10.)', 'T1 M6', 'G0 X-20 Y-20 Z5', 'G1 Z-2 F100'];
  for (let k = 0; k < runs; k++) out.push(`G41 D1 X${k * 100} Y0 F500`, 'Y50', `G40 X${k * 100 + 20} Y70`);
  out.push('M30');
  return `${out.join('\n')}\n`;
}

interface PanelPeek {
  doc: unknown;
  code: VirtualList | null;
  findScan(): Int32Array;
}
const panelOf = (app: NcViewerApp): PanelPeek => app.panel as unknown as PanelPeek;

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const nodes = (): number => document.querySelectorAll('*').length;
const inBody = (sel: string): number => document.querySelectorAll(`.panel-body ${sel}`).length;
const codeRows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.code-list .vlist-row')];
const tab = async (k: string, ready: string): Promise<void> => {
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab(k);
  await vi.waitFor(() => expect(document.querySelector(`.panel-body ${ready}`), `${k} 탭 「${ready}」`).not.toBeNull(), { timeout: 5000, interval: 5 });
};
const groupBy = (title: RegExp): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.panel-body .prop-group')].find((g) => title.test(g.querySelector('h3')?.textContent ?? ''));

/** 코드 목록 줄마다 목록 역할·전체 수·자리(L1 — 338차): 부모 줄 묶음 role=list, 줄 role=listitem, aria-setsize = 줄 수, aria-posinset = 줄 번호(data-row) + 1 */
function codeRowFaults(count: number): string[] {
  const rows = codeRows();
  const checks: [string, (r: HTMLElement) => boolean][] = [
    ['role listitem', (r) => r.getAttribute('role') === 'listitem'],
    [`aria-setsize ${count}`, (r) => r.getAttribute('aria-setsize') === String(count)],
    ['aria-posinset 줄+1', (r) => r.getAttribute('aria-posinset') === String(Number(r.dataset.row) + 1)],
    ['부모 role list', (r) => r.parentElement?.getAttribute('role') === 'list'],
  ];
  // 어긴 줄은 꼴마다 수와 첫 줄 하나(메시지를 짧게)
  const bad = checks.flatMap(([name, ok]) => {
    const off = rows.filter((r) => !ok(r));
    return off.length ? [`코드 줄 ${off.length}/${rows.length}이 ${name} 아님(줄 ${off[0]!.dataset.row}: role ${off[0]!.getAttribute('role')} · ${off[0]!.getAttribute('aria-posinset')}/${off[0]!.getAttribute('aria-setsize')})`] : [];
  });
  return rows.length ? bad : ['코드 줄 0'];
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/doc-late');
  await import('../../src/app/sim');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 듣개를 되돌리고 저장소를 비운다(ci-guard 19번)
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  localStorage.clear();
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

/** 크기마다 잰 마디 수(표 4절 — 두 크기를 견주는 it이 읽는다). all = 문서 전체 요소, 나머지는 그 목록의 항목·요소 */
interface Seen {
  lineCount: number;
  tools: number;
  code: { all: number; rows: number; rowEls: number };
  info: { all: number; warnLis: number; warnEls: number; warnHead: string; groups: number };
  toolTab: { all: number; rows: number; els: number };
  ops: { all: number; rows: number; els: number };
}
const seen = new Map<number, Seen>();
const SIZES = [1_000, 10_000] as const;

describe('338차 ①② G-code 1천·1만 줄(+ 판재 가공 100·1,000개) — 목록마다 마디 수와 화면 낭독기 전체 수·자리', () => {
  it.each(SIZES)('%i줄: 코드 탭(가상 목록 — 줄마다 listitem·setsize·posinset)·정보 탭 경고·공구 탭 표·판재 가공 표', async (n) => {
    const app = makeApp();
    expect(await app.openBuffer(`big-${n}.nc`, enc(bigNc(n)))).toBe(true);
    const bad: string[] = [];
    await tab('code', '.code-list .vlist-row');
    const lineCount = app.doc!.nc!.source.lineCount;
    const tools = app.doc!.nc!.tools.length;
    const code = { all: nodes(), rows: codeRows().length, rowEls: document.querySelectorAll('.code-list .vlist-row, .code-list .vlist-row *').length };
    bad.push(...codeRowFaults(lineCount));
    await tab('info', '.warn-list li');
    const warn = groupBy(/^해석 경고/)!;
    const info = {
      all: nodes(),
      warnLis: warn.querySelectorAll('li').length,
      warnEls: warn.querySelectorAll('ul *').length,
      warnHead: warn.querySelector('h3')!.textContent ?? '',
      groups: inBody('.groups .group-item'),
    };
    // L3: 머리 글이 전체 수 — 목록이 그보다 짧으면(한 번에 300개까지 그림) 끝에 나머지를 잇는 「… n개 더 보기」(520차 — 전에는 「처음 300개만 보입니다.」)
    const total = Number(/([\d,]+)개/.exec(info.warnHead)?.[1]?.replace(/,/g, '') ?? NaN);
    if (!(info.warnLis <= 300)) bad.push(`경고 목록 li ${info.warnLis}(한 번에 300)`);
    if (total !== info.warnLis && !warn.textContent?.endsWith(`… ${total - info.warnLis}개 더 보기`)) bad.push(`경고 머리 「${info.warnHead}」인데 목록 ${info.warnLis}개 — 나머지를 볼 길 없음`);
    await tab('tools', 'table.tools tbody tr');
    const toolTab = { all: nodes(), rows: inBody('table.tools tbody tr'), els: inBody('table.tools tbody *') };
    // L8: 판재 가공 표(가공 n/10개)
    const k = n / 10;
    expect(await app.openBuffer(`p${k}.mpr`, enc(bigMpr(k)))).toBe(true);
    await tab('ops', 'table tbody tr');
    const ops = { all: nodes(), rows: inBody('table tbody tr'), els: inBody('table tbody *') };
    if (ops.rows !== k) bad.push(`판재 가공 ${k}개인데 표 줄 ${ops.rows}`);
    const entry: Seen = { lineCount, tools, code, info, toolTab, ops };
    seen.set(n, entry);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}\n잰 것(${n}줄): ${JSON.stringify(entry)}`).toEqual([]);
  });

  it('두 크기 견줌: 코드 줄 마디는 줄 수와 무관(가상 목록), 경고 목록은 300 밑, 공구 표·가공 표 줄은 항목 수만큼(전부 그림 — 가상화는 결정 거리)', () => {
    const a = seen.get(SIZES[0])!;
    const b = seen.get(SIZES[1])!;
    expect(
      {
        codeRowsSame: a.code.rows === b.code.rows,
        codeRowsSmall: b.code.rows <= 40,
        lineRatio: Math.round(b.lineCount / a.lineCount),
        warnBounded: a.info.warnLis <= 300 && b.info.warnLis <= 300,
        toolRowsEqualTools: a.toolTab.rows === a.tools && b.toolTab.rows === b.tools,
        toolRatio: Math.round(b.toolTab.rows / a.toolTab.rows),
        opsRatio: Math.round(b.ops.rows / a.ops.rows),
      },
      SIZES.map((n) => `${n}줄: ${JSON.stringify(seen.get(n))}`).join('\n'),
    ).toEqual({ codeRowsSame: true, codeRowsSmall: true, lineRatio: 10, warnBounded: true, toolRowsEqualTools: true, toolRatio: 10, opsRatio: 10 });
  });
});

describe('338차 ③ 키보드로 끝·찾은 줄까지 — 가상 목록·찾기 결과', () => {
  it('코드 목록 맨 끝(굴림)·「:마지막 줄」·↓ 걸음: 끝 줄이 DOM에 들고 그 자리 = 전체 수', async () => {
    const app = makeApp();
    expect(await app.openBuffer('end.nc', enc(bigNc(10_000)))).toBe(true);
    await tab('code', '.code-list .vlist-row');
    const list = document.querySelector<HTMLElement>('.code-list')!;
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 300 });
    const count = app.doc!.nc!.source.lineCount;
    const bad: string[] = [];
    const last = (): HTMLElement | undefined => codeRows().find((r) => r.getAttribute('aria-posinset') === String(count));
    // End·Ctrl+End(브라우저가 초점 굴림 상자를 맨 끝으로 — jsdom에는 굴림이 없어 같은 자리로 굴린다)
    panelOf(app).code!.scrollTop = count * 18;
    if (!last()) bad.push(`맨 끝으로 굴린 뒤 끝 줄(자리 ${count}) 없음 — 보이는 자리 ${codeRows().map((r) => r.getAttribute('aria-posinset')).join(',')}`);
    bad.push(...codeRowFaults(count));
    // 「:줄 번호」로 끝 줄 고르기(찾기 칸 Enter)
    panelOf(app).code!.scrollTop = 0;
    const input = document.querySelector<HTMLInputElement>('input[aria-label="코드에서 찾기"]')!;
    input.value = `:${count}`;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    if (app.doc!.selLine !== count - 1) bad.push(`「:${count}」 Enter 뒤 고른 줄 ${app.doc!.selLine}(${count - 1}이어야)`);
    if (last()?.getAttribute('aria-current') !== 'true') bad.push(`「:${count}」 뒤 끝 줄이 DOM에 없거나 지금 줄이 아님(aria-current ${last()?.getAttribute('aria-current')})`);
    // ↓ 걸음은 끝에서 멈춘다
    app.stepLine(1);
    if (app.doc!.selLine !== count - 1) bad.push(`끝에서 ↓ 뒤 고른 줄 ${app.doc!.selLine}`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('가상 목록만(400만 줄): 줄 마디 60 밑, 줄 수가 바뀌면 남은 줄의 setsize도 새 수', () => {
    const list = new VirtualList({ rowHeight: 18, render: () => {} });
    document.body.append(list.el);
    Object.defineProperty(list.el, 'clientHeight', { configurable: true, get: () => 600 });
    list.setCount(4_000_000);
    list.scrollTop = 8_000_000;
    const rows = (): HTMLElement[] => [...list.el.querySelectorAll<HTMLElement>('.vlist-row')];
    const look = (): string[] => rows().map((r) => `${r.getAttribute('role')}:${r.getAttribute('aria-posinset')}/${r.getAttribute('aria-setsize')}`);
    const end = look();
    list.scrollTop = 0;
    list.setCount(50);
    expect({ n: end.length <= 60, last: end.at(-1), small: look().slice(0, 2), parent: rows()[0]?.parentElement?.getAttribute('role') }).toEqual({
      n: true,
      last: 'listitem:4000000/4000000',
      small: ['listitem:1/50', 'listitem:2/50'],
      parent: 'list',
    });
  });

  it('찾기 결과는 자르지 않는다(L2 — ④): 20만 넘는 찾은 줄도 셈 글이 전체 수이고 마지막 찾은 줄까지 든다(Enter·Ctrl+G가 가는 배열)', async () => {
    const app = makeApp();
    expect(await app.openBuffer('find.nc', enc(bigNc(1_000)))).toBe(true);
    await tab('code', '.code-search input');
    const p = panelOf(app);
    const real = p.doc;
    const N = 200_005;
    // 해석은 그대로 두고 찾기만 큰 글 줄로(찾기 훑기는 문서의 줄 글만 읽는다 — 20만 줄 해석은 무거워 저부하로 줄 글만 바꿔 끼움)
    p.doc = { ...(real as object), nc: null, mpr: { lines: new Array<string>(N).fill('G1 X1'), warnItems: [] } };
    const input = document.querySelector<HTMLInputElement>('input[aria-label="코드에서 찾기"]')!;
    input.value = 'g1';
    let hits: Int32Array = new Int32Array(0);
    let shown = '';
    try {
      hits = p.findScan();
      shown = document.querySelector('.find-count')?.textContent ?? '';
    } finally {
      p.doc = real;
      input.value = '';
      p.findScan();
    }
    expect({ length: hits.length, last: hits.at(-1), shown, uncaught }).toEqual({ length: N, last: N - 1, shown: '200,005개', uncaught: [] });
  });
});

describe('338차 ② 나눠 보이는 보정 구간 목록(L5)', () => {
  it('구간 25 가운데 20을 그린 목록: 항목마다 aria-setsize 25·aria-posinset 1~20, 「… 5개 더 보기」로 25까지(520차)', async () => {
    const app = makeApp();
    expect(await app.openBuffer('comp.nc', enc(compNc(25)), { comp: true })).toBe(true);
    await tab('info', '[role="list"] [role="listitem"]');
    const items = [...document.querySelectorAll<HTMLElement>('.panel-body [role="list"] > [role="listitem"]')];
    expect({
      n: items.length,
      sizes: [...new Set(items.map((i) => i.getAttribute('aria-setsize')))],
      pos: items.map((i) => i.getAttribute('aria-posinset')).join(','),
      uncaught,
    }).toEqual({ n: 20, sizes: ['25'], pos: Array.from({ length: 20 }, (_, i) => i + 1).join(','), uncaught: [] });
    const more = moreButton();
    expect(more?.textContent).toBe('… 5개 더 보기');
    more!.focus();
    more!.click();
    const all = [...document.querySelectorAll<HTMLElement>('.panel-body [role="list"] > [role="listitem"]')];
    // 버튼이 없는 항목이라 초점은 새로 보인 첫 항목(21번째)
    expect([all.map((i) => i.getAttribute('aria-posinset')).join(','), moreButton(), document.activeElement === all[20]]).toEqual([Array.from({ length: 25 }, (_, i) => i + 1).join(','), undefined, true]);
  });
});

// ───────────────────────── 520차 ─────────────────────────
const moreButton = (): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('.panel-body button')].find((b) => /더 보기$/.test(b.textContent ?? ''));
const fakeViewer = (app: NcViewerApp): { segs: number; lit: string[] } => app.viewer as unknown as { segs: number; lit: string[] };

describe('520차 ④ 자르지 않음 — 나머지를 끝까지 볼 길', () => {
  it('해석 경고 2,500가지: 머리 수 = 상태 = 모은 글 모두, 「… n개 더 보기」로 끝 글(맨 끝 줄의 경고)까지, 탭을 다시 열어도 이은 만큼, 초점은 새로 보인 첫 줄', async () => {
    const app = makeApp();
    const N = 2500;
    const text = `G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\n${Array.from({ length: N }, (_, i) => `G10 L${1000 + i} P1\n`).join('')}G1 X10\nM30\n`;
    expect(await app.openBuffer('warn.nc', enc(text))).toBe(true);
    const n = app.doc!.nc!.warnItems.length;
    expect(app.doc!.nc!.warnItems.filter((w) => /^G10 L\d+은\(는\) 무시함/.test(w.text)).length).toBe(N);
    expect(window.opencadApp!.state.warnings).toBe(n);
    await tab('info', '.warn-list li');
    const lis = (): HTMLElement[] => [...groupBy(/^해석 경고/)!.querySelectorAll('li')];
    expect([groupBy(/^해석 경고/)!.querySelector('h3')!.textContent, lis().length, moreButton()?.textContent]).toEqual([`해석 경고 ${n.toLocaleString('ko-KR')}개`, 300, `… ${(n - 300).toLocaleString('ko-KR')}개 더 보기`]);
    moreButton()!.focus();
    moreButton()!.click();
    expect([lis().length, document.activeElement === lis()[300]!.querySelector('button'), moreButton()?.textContent]).toEqual([1300, true, `… ${(n - 1300).toLocaleString('ko-KR')}개 더 보기`]);
    await tab('code', '.code-list .vlist-row');
    await tab('info', '.warn-list li');
    expect(lis().length).toBe(1300);
    while (moreButton()) moreButton()!.click();
    expect(lis().length).toBe(n);
    // 끝 글을 누르면 그 줄로(글이 난 줄)
    const last = lis().find((li) => li.textContent!.includes(`G10 L${999 + N}`))!;
    last.querySelector('button')!.click();
    expect([window.opencadApp!.state.selLine, uncaught]).toEqual([2 + N, []]);
  });

  it('같은 경고가 450줄에서 나면 줄을 모두 쥔다: 누를 때마다 다음 줄로 끝 줄까지 가고, 코드 줄 앞 표시도 450줄 모두', async () => {
    const app = makeApp();
    const N = 450;
    expect(await app.openBuffer('same.nc', enc(`G21 G90\nG0 X0 Y0 Z5\n${'G10 L777 P1\n'.repeat(N)}G1 X10 F100\nM30\n`))).toBe(true);
    const it = app.doc!.nc!.warnItems.find((w) => w.text.includes('L777'))!;
    expect([it.count, it.lines.length, it.lines.at(-1)]).toEqual([N, N, 1 + N]);
    const panel = app.panel as unknown as { gotoWarning(w: typeof it): void; warnAt(i: number): string | undefined };
    const went: number[] = [];
    for (let k = 0; k <= N; k++) {
      panel.gotoWarning(it);
      went.push(app.doc!.selLine);
    }
    expect([went.slice(0, N).every((l, k) => l === 2 + k), went[N]]).toEqual([true, 2]);
    expect(Array.from({ length: N }, (_, k) => panel.warnAt(2 + k)).filter((t) => t?.includes('L777')).length).toBe(N);
  });

  it('경고 모음 안전장치: 서로 다른 글이 한도를 넘으면 버린 사실·횟수가 경고 하나로 남는다(한도 안 글은 계속 셈)', () => {
    const w = new NcWarnings(3);
    for (let i = 0; i < 5; i++) w.add(`글 ${i}`, i);
    w.add('글 0', 9);
    expect(w.items()).toEqual([
      { text: '글 0', line: 0, count: 2, lines: [0, 9] },
      { text: '글 1', line: 1, count: 1, lines: [1] },
      { text: '글 2', line: 2, count: 1, lines: [2] },
      { text: '서로 다른 경고가 3개를 넘어 그 뒤 경고는 싣지 않음', line: 3, count: 2, lines: [3, 4] },
    ]);
  });

  it('선반 공구 15개: 공구마다 노즈 R 칸(전에는 12개까지)', async () => {
    const app = makeApp();
    const T = Array.from({ length: 15 }, (_, i) => i + 1);
    const text = `G21 G18 G90 G99\n${T.map((t) => `T${String(t).padStart(2, '0')}${String(t).padStart(2, '0')}\nG0 X50 Z5\nG42 G1 X40 Z0 F0.2\nZ-20\nG40 X60\n`).join('')}M30\n`;
    expect(await app.openBuffer('lathe.nc', enc(text), { comp: true, lathe: true })).toBe(true);
    await tab('info', 'input[aria-label="T1 노즈 R(mm)"]');
    expect(T.filter((t) => !document.querySelector(`.panel-body input[aria-label="T${t} 노즈 R(mm)"]`))).toEqual([]);
  });

  it('찾지 못한 프로그램 45개: 작업 파일 묶음이 이름을 모두 보인다(전에는 20개에서 말없이 멈춤)', async () => {
    const app = makeApp();
    const P = Array.from({ length: 45 }, (_, i) => 2001 + i);
    const file = (name: string, text: string): File => ({ name, size: text.length, slice: () => ({ arrayBuffer: async () => enc(text) }), arrayBuffer: async () => enc(text) }) as unknown as File;
    expect(await app.openFiles([file('main.nc', `O1000\nG21 G90\nG0 X0 Y0 Z5\nM98 P1001\n${P.map((p) => `M98 P${p}\n`).join('')}M30\n`), file('O1001.nc', 'O1001\nG1 X10 F100\nM99\n')])).toBe(true);
    await tab('info', '.job-files li');
    const text = groupBy(/^작업 파일/)!.textContent ?? '';
    expect(P.filter((p) => !text.includes(`O${p}`))).toEqual([]);
  });

  it('되풀이 속 한 줄이 만든 이동 12,000개: 강조 선분·상태 막대·아래 띠가 모두 12,000(전에는 5,000)', async () => {
    const app = makeApp();
    const N = 12_000;
    expect(await app.openBuffer('loop.nc', enc(`G21 G90\nG0 X-1 Y0 Z5\n#1=0\nWHILE [#1 LT ${N}] DO1\nG1 X[#1*0.01] Y[#1-FIX[#1/2]*2] F500\n#1=#1+1\nEND1\nM30\n`))).toBe(true);
    await tab('code', '.code-list .vlist-row');
    window.opencadApp!.selectLine(4);
    expect([app.doc!.selMoves.length, fakeViewer(app).segs]).toEqual([N, N]);
    expect(document.querySelector('.panel-foot')!.textContent).toContain('이 줄의 이동 12,000개를 강조했습니다');
  });

  it('3D 보기 경고 1,500개: 처음 300 + 「더 보기」로 끝까지', async () => {
    await loadViewerCore();
    const list = Array.from({ length: 1500 }, (_, i) => ({ code: 'indices', kind: 'mesh', count: i + 1 }) as unknown as SceneIssue);
    const g = sceneIssueGroup(list);
    document.body.append(g);
    const look = (): [number, string | undefined] => [g.querySelectorAll('li').length, g.querySelector('button')?.textContent ?? undefined];
    const seen = [look()];
    while (g.querySelector('button')) {
      g.querySelector('button')!.click();
      seen.push(look());
    }
    expect(seen).toEqual([[300, '… 1,200개 더 보기'], [1300, '… 200개 더 보기'], [1500, undefined]]);
  });
});

describe('520차 판재 문서의 코드 줄 고르기 — 누름·찾기·↑↓·경고·자동화 API가 같은 가공을 고른다', () => {
  it('어느 길이든 그 줄이 든 가공이 골라지고(강조·가공 열쇠·상태 막대), 가공 밖 줄이면 풀린다', async () => {
    const app = makeApp();
    expect(await app.openBuffer('p.mpr', enc(bigMpr(6)))).toBe(true);
    await tab('code', '.code-list .vlist-row');
    const list = document.querySelector<HTMLElement>('.code-list')!;
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 3000 });
    const lines = app.doc!.mpr!.lines;
    /** 가공 k(0부터)의 k번째 구멍 머리 줄 + off */
    const at = (k: number, off = 2): number => lines.flatMap((l, i) => (l.startsWith('<102') ? [i] : []))[k]! + off;
    const look = (): unknown[] => [app.doc!.selLine, app.doc!.selKey, fakeViewer(app).lit, document.querySelector('.statusbar')?.textContent?.includes(`drill ${Number(app.doc!.selKey) + 1}`)];
    const key = app.doc!.scene.meta as { operations?: { index: number; label?: string }[] };
    expect(key).toBeTruthy();
    const panel = app.panel as unknown as { clickLine(i: number): void; selectFound(i: number): void; gotoWarning(w: object): void };
    const ways: [string, (line: number) => void][] = [
      ['누름', (l) => panel.clickLine(l)],
      ['찾기', (l) => panel.selectFound(l)],
      ['↑↓', (l) => ((app.doc!.selLine = l - 1), app.stepLine(1))],
      ['경고', (l) => panel.gotoWarning({ text: `t${l}`, line: l, lines: [l] })],
      ['자동화 API', (l) => window.opencadApp!.selectLine(l)],
    ];
    const bad: string[] = [];
    let want: string | undefined;
    for (const [name, go] of ways)
      for (const k of [4, 1]) {
        // 앞 자국: 다른 가공(0)을 3D에서 고른 꼴
        app.selectMprOp(0);
        go(at(k));
        const got = JSON.stringify(look());
        if (k === 4) want ??= got;
        const ok = app.doc!.selLine === at(k) && app.doc!.selKey === String(Number(app.doc!.selKey)) && fakeViewer(app).lit.length === 1 && look()[3] === true && (k !== 4 || got === want);
        if (!ok) bad.push(`${name} 가공 ${k}: ${got}(누름 ${want})`);
      }
    for (const [name, go] of ways) {
      app.selectMprOp(3);
      go(2);
      const got = [app.doc!.selLine, app.doc!.selKey, fakeViewer(app).lit];
      if (JSON.stringify(got) !== JSON.stringify([2, null, []])) bad.push(`${name} 머리 줄: ${JSON.stringify(got)}`);
    }
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });
});
