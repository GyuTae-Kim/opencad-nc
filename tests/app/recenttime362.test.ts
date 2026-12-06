// @vitest-environment jsdom
/**
 * 362차: 시작 화면 최근 문서의 시각 글이 탭에 돌아와도 낡음 — 시각 글(formatRecentTime)은 오늘이면 시각만(「오후 3:00」), 그 앞이면 월·일까지 쓰는데
 * 글은 목록을 그릴 때(시작·언어 바꿈·열기·저장·지우기)만 정해졌다. 시작 화면을 띄운 탭을 두고 자정을 넘겨 돌아오면 어제 연 파일이 날짜 없이
 * 「오후 3:00」 — 오늘 연 것처럼 보였다(틀린 값). 고침: 탭이 보이게 되면(visibilitychange — bfcache 복귀도 보임으로 바뀜) 시각 글만 지금 기준으로 고쳐 쓴다.
 * 줄은 다시 만들지 않아(목록 안 초점 그대로) 다시 그린 글과 같은 글이어야 한다.
 * 숨김·보임은 document.visibilityState·hidden을 Object.defineProperty로 바꾸고 문서에 visibilitychange(bubbles)를 보낸다(hiddentab271 꼴 — 파일 끝에 되돌림).
 * 시계는 가짜 Date만(setSystemTime — 타이머·performance 그대로), 시각은 지역 시각으로 지어 같은 시간대로 셈. 기다림 없음(앱이 받는 조각 0 — 문서를 열지 않음).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

/** 연 시각(12월 6일 오후 3시)·같은 날 저녁·다음 날 아침·이듬해 — 지역 시각으로 지음 */
const OPENED = new Date(2026, 11, 6, 15, 0).getTime();
const EVENING = new Date(2026, 11, 6, 18, 0).getTime();
const NEXT_DAY = new Date(2026, 11, 7, 9, 0).getTime();
const NEXT_YEAR = new Date(2027, 0, 2, 9, 0).getTime();
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';

// ───────────────────────── 탭 숨김·보임 ─────────────────────────
let visible = true;
const docProps = document as unknown as Record<string, unknown>;
/** 탭을 숨기거나 보인다 — 브라우저처럼 상태를 바꾼 뒤 문서에 visibilitychange */
function setVisible(on: boolean): void {
  visible = on;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}
/** 최근 문서 첫 줄의 크기·시각 글 */
const meta = (): string => document.querySelector('.recent-list .recent-meta')?.textContent ?? '';

async function makeApp(): Promise<NcViewerApp> {
  const backend = memoryBackend();
  backend.entries.set('a', {
    entry: { id: 'a', name: 'part.nc', size: PROGRAM.length, time: OPENED, files: 0 },
    data: new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer,
  });
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(backend) });
  await app.renderRecent();
  return app;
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
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(EVENING);
  visible = true;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('362차 최근 문서 시각 글 — 탭에 돌아오면 지금 기준으로', () => {
  it('자정·해를 넘겨 돌아오면 시각 글이 다시 그린 글과 같고(날짜·연도를 품음), 줄은 그대로라 목록 안 초점이 남는다', async () => {
    const app = await makeApp();
    const evening = meta();
    const seen: Record<string, unknown>[] = [];
    for (const at of [NEXT_DAY, NEXT_YEAR]) {
      // 다시 그리면 줄이 새로 생긴다 — 걸음마다 지금 줄에 초점
      const open = document.querySelector<HTMLButtonElement>('.recent-open')!;
      open.focus();
      const before = meta();
      setVisible(false);
      vi.setSystemTime(at);
      setVisible(true);
      const back = meta();
      const kept = { sameRow: document.querySelector('.recent-open') === open, focused: document.activeElement === open };
      await app.renderRecent();
      const redrawn = meta();
      seen.push({ changed: back !== before, back: back === redrawn ? '다시 그린 글과 같음' : `「${back}」 — 다시 그린 글 「${redrawn}」`, ...kept });
    }
    expect({ evening: evening.startsWith(`${PROGRAM.length} B · `), seen }).toEqual({
      evening: true,
      seen: [
        { changed: true, back: '다시 그린 글과 같음', sameRow: true, focused: true },
        { changed: true, back: '다시 그린 글과 같음', sameRow: true, focused: true },
      ],
    });
  });

  it('같은 날 돌아오면 글은 그대로, 숨은 동안(보이지 않음 사건)에는 고쳐 쓰지 않는다', async () => {
    await makeApp();
    const evening = meta();
    setVisible(false);
    vi.setSystemTime(EVENING + 60 * 60_000);
    setVisible(true);
    const sameDay = meta();
    setVisible(false);
    vi.setSystemTime(NEXT_DAY);
    setVisible(false);
    const whileHidden = meta();
    expect({ sameDay: sameDay === evening, whileHidden: whileHidden === evening }).toEqual({ sameDay: true, whileHidden: true });
  });
});
