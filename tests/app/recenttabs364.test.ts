// @vitest-environment jsdom
/**
 * 364차(여러 탭): 같은 앱을 두 탭에 열면 최근 문서 저장(IndexedDB)을 함께 쓰는데, 시작 화면 목록은 그릴 때(시작·열기·지우기)만 읽혔다.
 * 다른 탭에서 「모두 지우기」·✕로 지우거나 파일을 열어 더한 뒤 이 탭에 돌아와도 새로 고칠 때까지 옛 목록 — 지운 파일 이름이 남아 누르면 붉은
 * 「…찾지 못해 최근 문서에서 지웠습니다.」(사용자가 지운 것인데 오류)였고 더한 기록은 보이지 않았다(362차는 탭 복귀에 시각 글만 고쳐 씀).
 * 고침: 탭이 보이게 되면 목록을 다시 읽어 달라졌으면(id·시각·파일 수) 다시 그린다 — 초점은 그 줄의 기록을 따라 같은 단추(지워졌으면 같은 자리 — redrawRecent), 같으면 362차대로
 * 줄을 다시 만들지 않고, 저장소를 못 읽으면(잠깐의 실패) 보이던 목록을 그대로 둔다.
 * 다른 탭은 같은 메모리 저장을 함께 쓰는 RecentStore 하나(twotabs273 꼴). 숨김·보임은 document.visibilityState·hidden을 바꾸고 visibilitychange(recenttime362 꼴 —
 * 파일 끝에 되돌림). 기다림은 마감 시간 안 조건(ci-guard 13번) — 목록 다시 읽기는 저장 읽기 셈이 늘 때까지.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend, type MemoryBackend } from './recent-memory';

/** 기록 시각(시험이 정함 — 차례만 본다) */
const T = new Date(2026, 11, 7, 9, 0).getTime();
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (extra: number): ArrayBuffer => new TextEncoder().encode(PROGRAM + ' '.repeat(extra)).buffer as ArrayBuffer;

// ───────────────────────── 탭 숨김·보임 ─────────────────────────
let visible = true;
const docProps = document as unknown as Record<string, unknown>;
function setVisible(on: boolean): void {
  visible = on;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

/** 마감 시간 안에서 조건을 기다린다(되면 true) */
async function until(cond: () => boolean, ms = 1000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 0));
  return cond();
}
/** 마이크로태스크만 비운다(다시 읽은 뒤 그리기까지 — ci-guard 13번 예외 꼴) */
async function drain(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((e) => e.textContent ?? '');
const cardHidden = (): boolean => document.querySelector<HTMLElement>('section.recent')!.hidden === true;
const rowButton = (name: string, sel: '.recent-open' | '.recent-del'): HTMLButtonElement | null =>
  [...document.querySelectorAll('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name)?.querySelector<HTMLButtonElement>(sel) ?? null;

interface Tabs {
  app: NcViewerApp;
  shared: MemoryBackend;
  other: RecentStore;
  /** 저장 목록 읽기 수(실패 포함) */
  reads: () => number;
}

/** 다른 탭이 x·y를 남긴 저장을 이 탭(앱)이 그린 상태 */
async function makeTabs(): Promise<Tabs> {
  const shared = memoryBackend();
  let n = 0;
  const list = shared.list.bind(shared);
  shared.list = () => {
    n++;
    return list();
  };
  const other = new RecentStore(shared);
  expect(await other.add('x.nc', bytes(1), T - 2000)).toBe(true);
  expect(await other.add('y.nc', bytes(2), T - 1000)).toBe(true);
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(shared) });
  await app.renderRecent();
  return { app, shared, other, reads: () => n };
}

/** 탭을 숨긴 사이 다른 탭이 일하고 돌아온다 — 목록을 다시 읽을 때까지(고치기 전에는 읽지 않아 마감 시간에 끝남) */
async function away(tabs: Tabs, work: () => Promise<unknown>): Promise<void> {
  setVisible(false);
  await work();
  const before = tabs.reads();
  setVisible(true);
  expect(await until(() => tabs.reads() > before)).toBe(true);
  await drain();
}

beforeAll(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => !visible });
});
afterAll(() => {
  // 파일 끝: 숨김·보임을 jsdom 것으로 되돌린다
  visible = true;
  delete docProps.visibilityState;
  delete docProps.hidden;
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
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  visible = true;
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('364차 최근 문서 — 다른 탭이 바꾼 목록을 탭 복귀에 따라감', () => {
  it('다른 탭이 모두 지우면 돌아온 탭의 목록도 비고 카드가 숨는다, 지우고 더하면 그 목록(새것이 먼저)이다', async () => {
    const a = await makeTabs();
    const start = rows();
    await away(a, () => a.other.clear());
    const cleared = { rows: rows(), hidden: cardHidden() };
    document.body.innerHTML = '';
    const b = await makeTabs();
    await away(b, async () => {
      await b.other.remove('x.nc:' + bytes(1).byteLength);
      await b.other.add('z.nc', bytes(3), T);
    });
    expect({ start, cleared, changed: rows() }).toEqual({ start: ['y.nc', 'x.nc'], cleared: { rows: [], hidden: true }, changed: ['z.nc', 'y.nc'] });
  });

  it('다른 탭이 오래된 기록을 다시 열면(시각 새로) 차례가 따라오고, 초점은 그 줄의 기록을 따라 같은 단추에 남는다', async () => {
    const tabs = await makeTabs();
    rowButton('y.nc', '.recent-del')!.focus();
    await away(tabs, () => tabs.other.touch('x.nc:' + bytes(1).byteLength, T));
    const moved = { rows: rows(), focus: document.activeElement === rowButton('y.nc', '.recent-del') };
    // 다른 탭이 맨 앞(x)을 지우면 초점 줄(y)이 한 칸 위로 — 초점 줄의 기록이 남았으면 그 줄을 따라간다
    await away(tabs, () => tabs.other.remove('x.nc:' + bytes(1).byteLength));
    expect({ moved, gone: { rows: rows(), focus: document.activeElement === rowButton('y.nc', '.recent-del') } }).toEqual({
      moved: { rows: ['x.nc', 'y.nc'], focus: true },
      gone: { rows: ['y.nc'], focus: true },
    });
  });

  it('바뀐 것이 없으면 줄을 다시 만들지 않아 초점이 그대로(362차), 저장소를 못 읽으면 보이던 목록을 그대로 둔다', async () => {
    const tabs = await makeTabs();
    const open = rowButton('y.nc', '.recent-open')!;
    open.focus();
    await away(tabs, async () => {});
    const same = { row: rowButton('y.nc', '.recent-open') === open, focus: document.activeElement === open };
    await away(tabs, async () => {
      tabs.shared.fail = true;
    });
    const failed = { rows: rows(), hidden: cardHidden(), focus: document.activeElement === open };
    tabs.shared.fail = false;
    expect({ same, failed }).toEqual({ same: { row: true, focus: true }, failed: { rows: ['y.nc', 'x.nc'], hidden: false, focus: true } });
  });
});
