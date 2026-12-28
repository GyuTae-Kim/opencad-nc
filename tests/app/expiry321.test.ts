// @vitest-environment jsdom
/**
 * 321차 (A) 시간 지나 잃는 자료 감사(WCAG 2.2.6 시간 초과 — AAA라 판단 거리; 사용자가 모르게 사라지는 것만 작게 고침) + (B) CI 실패 진단 요약 감사.
 * 감사 표는 .runtime/r321/expiry-table.md·ci-summary-table.md(커밋 밖)와 같은 번호.
 * (A) 앱 자료는 이 브라우저의 IndexedDB(최근 문서)·localStorage(기억한 설정·공구 값·테마·단축키 켬·패널 폭)·Cache Storage(앱 파일)에만 있고 모두 best-effort라
 *   브라우저가 사이트 자료를 지우면(Safari 7일·저장 공간 압박·비공개 창 닫음) 말없이 사라진다. 최근 문서 카드에는 「이 브라우저에만 저장」뿐이고 비면 카드가 숨어
 *   까닭도 없었다(D1·D2 모르게 사라짐) → 카드 안내 아래 문단 하나(새 원문 1). persist()는 Firefox 권한 물음(끼어듦 2.2.4)이라 저절로 부르지 않는다(누를 칸 없음 — 결정 거리).
 *   - 소스 글: 자료 자리 표(localStorage 열쇠 일곱·IndexedDB 이름·저장소·열쇠 앞머리 셋·한도 8개·60 MB·캐시 이름 앞머리), src·tools의 persist 부름 0, 앱 시간 제한(되돌리기 10초 — 512차부터 최근 문서는 24시간·새 버전 60초)
 *   - 실제 앱(jsdom — 가짜 뷰어·메모리 최근 문서·가짜 navigator.storage): 안내 두 문단이 보이고 보조 기술에 닿으며(숨김·aria-hidden·inert 0) 네 사전에 있고,
 *     ✕ 지우기·되돌리기 알림·최근 문서 열기 동안 persist 부름 0, 되돌리기 알림은 남은 시간 글이 없고(T1 판단 거리) 맴돌면 그 시간이 지나도 남고 떠나면 그 시간(512차부터 24시간) 뒤 닫힌다
 * (B) ci.yml 시험 조각이 작업 시간 제한(cancelled)으로 끊기면 요약 0줄·GitHub 주석에 단계 이름 없음 → 끝에 `if: cancelled()` 단계 하나가 작업 목록 한 번(gh api)으로
 *   걸린 초·제한·끊긴 단계를 요약 한 줄. 단계 셸을 가짜 gh(받은 --jq를 진짜 jq로)로 돌린다 — GITHUB_STEP_SUMMARY는 이 파일이 만든 임시 폴더 안 파일(ci-guard 26번, 파일 끝에 지움).
 * 어긴 것은 목록 전체를 메시지로. 파일 끝: 가짜 시계·전역 가짜·navigator.storage·임시 폴더를 되돌린다(ci-guard 18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
    groups(): unknown[] {
      return [];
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
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { CHAR_KEYS_KEY } from '../../src/app/keys';
import { RECENT_DB, RECENT_MAX, RECENT_MAX_SIZE, RECENT_STORE, RecentStore, recentId, type RecentEntry } from '../../src/app/recent';
import { SETTINGS_KEY } from '../../src/app/settings';
import { THEME_KEY } from '../../src/app/theme';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱이 기다리는 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

/** 앱 원문(사전 열쇠 — 시험이 짓는 글 없음) */
const NOTE = '최근 문서는 이 기기의 이 브라우저에만 저장하며 서버로 보내지 않습니다.';
const CLEARS = '브라우저가 사이트 자료를 지우면 사라집니다(비공개 창을 닫을 때, Safari에서 7일 동안 열지 않을 때).';
const REMOVED = '{0}: 최근 문서에서 지웠습니다.';
const UNDO = '되돌리기';

// ───────────────────────── (A) 감사 표 ─────────────────────────
type Verdict = '고침' | '판단 거리' | '지킴';
interface Place {
  readonly id: string;
  readonly what: string;
  readonly store: 'IndexedDB' | 'localStorage' | 'Cache Storage';
  /** 열쇠(IndexedDB는 열쇠 앞머리, 캐시는 이름 앞머리) — 그 파일 소스에 따옴표 글로 있다 */
  readonly key: string;
  readonly file: string;
  readonly verdict: Verdict;
}
/** (가) 자료 자리(앱 몫 — site-kit 방문 통계 동의는 셈 밖). 고침 = 브라우저가 지우면 모르게 사라짐(안내 한 문장), 판단 거리 = 기본값으로 돌아감(칸에 보임) */
const PLACES: readonly Place[] = [
  { id: 'D1', what: '최근 문서 목록', store: 'IndexedDB', key: 'meta:', file: 'src/app/recent.ts', verdict: '고침' },
  { id: 'D2', what: '최근 문서 바이트', store: 'IndexedDB', key: 'data:', file: 'src/app/recent.ts', verdict: '고침' },
  { id: 'D3', what: '공유 받은 한 번 쓸 자리(열면 지움)', store: 'IndexedDB', key: 'share:', file: 'src/app/recent.ts', verdict: '지킴' },
  { id: 'L1', what: '기계·읽기 설정', store: 'localStorage', key: 'opencad-nc.settings', file: 'src/app/settings.ts', verdict: '판단 거리' },
  { id: 'L2', what: '깎기 보기 설정', store: 'localStorage', key: 'opencad-nc.sim', file: 'src/app/sim.ts', verdict: '판단 거리' },
  { id: 'L3', what: '깎기 공구 값', store: 'localStorage', key: 'opencad-nc.sim.tools', file: 'src/app/faces.ts', verdict: '판단 거리' },
  { id: 'L4', what: '테마', store: 'localStorage', key: 'opencad-nc.theme', file: 'src/app/theme.ts', verdict: '지킴' },
  { id: 'L5', what: '한 글자 단축키 켬', store: 'localStorage', key: 'opencad-nc.charKeys', file: 'src/app/keys.ts', verdict: '판단 거리' },
  { id: 'L6', what: '패널 폭', store: 'localStorage', key: 'opencad-nc.panel.width', file: 'src/app/panel.ts', verdict: '지킴' },
  { id: 'L7', what: '휴대폰 시트 높이', store: 'localStorage', key: 'opencad-nc.panel.sheet', file: 'src/app/panel.ts', verdict: '지킴' },
  // 617차: 지워지면 다시 묻는다(지은 상자에 늘 보이고 거기서 끌 수 있음)
  { id: 'L8', what: '바꾸지 않는다고 표시한 M 코드', store: 'localStorage', key: 'opencad-nc.restart', file: 'src/app/restart-ui.ts', verdict: '판단 거리' },
  // 618차: 지워지면 다시 넣는다(기계마다 파일로 저장해 둘 수 있음)
  { id: 'L9', what: '기계마다의 이동 범위 · 원점 · 공구 길이', store: 'localStorage', key: 'opencad-nc.machines', file: 'src/app/machine.ts', verdict: '판단 거리' },
  // 619차: 지워지면 다시 넣는다(기준마다 파일로 저장해 둘 수 있음)
  { id: 'L10', what: '절삭 조건의 한계', store: 'localStorage', key: 'opencad-nc.cutlimits', file: 'src/app/cond-ui.ts', verdict: '판단 거리' },
  // 620차: 지워지면 다시 고른다(그런 줄이 있을 때마다 화면이 묻고, 고르기 전에는 「모름」으로 적음)
  { id: 'L11', what: '받는 컨트롤러와 그 기계의 설정', store: 'localStorage', key: 'opencad-nc.port', file: 'src/app/port-ui.ts', verdict: '판단 거리' },
  // 634차: 지워지면 다시 넣는다(재료와 기계마다 파일로 저장해 둘 수 있음). 같은 앞머리의 열쇠 둘(-stuff · -spindle)에 재료와 기계의 값
  { id: 'L12', what: '깎는 힘과 동력 — 문서마다 고른 재료와 기계, 공구가 견딜 힘', store: 'localStorage', key: 'opencad-nc.power', file: 'src/app/faces.ts', verdict: '판단 거리' },
  // 636차: 지워지면 다시 넣는다(측정표는 CSV와 작업 시트로 남길 수 있음). 넣는 법(반지름 · 지름)도 함께
  // 638차: 기계의 값 몇 칸이라 다시 넣으면 된다(차례는 종이와 CSV로 남김). 날짜는 두지 않는다
  { id: 'L16', what: '걸 차례의 기계(자리 수 · 하루에 도는 시간 · 늘 꽂아 두는 공구)와 드는 시간', store: 'localStorage', key: 'opencad-nc.queue', file: 'src/app/queue-ui.ts', verdict: '판단 거리' },
  // 639차: 견적의 값은 여럿이라 지워지면 다시 넣어야 한다. 안에서 볼 CSV와 엑셀에 넣은 값이 모두 담긴다
  { id: 'L17', what: '가공비 견적 — 시간당 값 · 이익, 공구의 값, 재질의 비중과 단가, 문서마다의 준비 · 소재 · 개수', store: 'localStorage', key: 'opencad-nc.cost', file: 'src/app/cost-ui.ts', verdict: '판단 거리' },
  // 640차: 가진 공구는 공구함마다 파일로 저장해 둘 수 있다. 바꿔 보는 값(주축의 한도 · 허용할 차이 · 파일에 없는 값)은 몇 칸이라 다시 넣으면 된다
  { id: 'L18', what: '가진 공구(공구함마다)', store: 'localStorage', key: 'opencad-nc.toolbox', file: 'src/app/swap-ui.ts', verdict: '판단 거리' },
  { id: 'L19', what: '공구 바꿔 보기 — 주축의 한도 · 허용할 차이, 문서와 공구마다 파일에 없는 값', store: 'localStorage', key: 'opencad-nc.swap', file: 'src/app/swap-ui.ts', verdict: '판단 거리' },
  // 641차: 문서마다의 작은 공구와 깎는 값. 지은 파일과 종이로 남길 수 있다
  // 642차: 재질마다의 살 수 있는 소재와 가진 토막 · 톱의 값 · 문서마다의 부품 크기. 붙여 넣은 표에서 다시 만들 수 있고 종이와 엑셀로 남길 수 있다
  { id: 'L21', what: '소재 고르기 — 재질마다의 소재 표와 가진 토막, 문서마다의 부품 크기', store: 'localStorage', key: 'opencad-nc.stock', file: 'src/app/buy-ui.ts', verdict: '판단 거리' },
  // 646차: 소재와 가공마다의 치수 · 공구 · 이송. 지은 파일로 남길 수 있다
  { id: 'L22', what: '가공 짓기 — 단위마다의 소재 · 높이 · 가공들의 치수와 공구', store: 'localStorage', key: 'opencad-nc.craft', file: 'src/app/craft-ui.ts', verdict: '판단 거리' },
  // 647차: 선반의 봉과 계단, 가공마다의 치수 · 공구 · 이송
  { id: 'L23', what: '선반의 가공 짓기 — 단위마다의 봉 · 다 깎은 모양 · 가공들의 치수와 공구', store: 'localStorage', key: 'opencad-nc.craft.turn', file: 'src/app/craft-turn-ui.ts', verdict: '판단 거리' },
  { id: 'L20', what: '남은 살 깎기 — 문서마다의 작은 공구 · 이송 · 높이', store: 'localStorage', key: 'opencad-nc.rest', file: 'src/app/rest-ui.ts', verdict: '판단 거리' },
  // 637차: 값 하나라 다시 넣으면 된다(고친 파일과 CSV · 작업 시트로 남길 수 있음)
  { id: 'L15', what: '문서마다 넣은 도면의 거칠기', store: 'localStorage', key: 'opencad-nc.finish', file: 'src/app/faces.ts', verdict: '판단 거리' },
  { id: 'L14', what: '첫 제품에서 잰 치수와 보정을 넣는 법', store: 'localStorage', key: 'opencad-nc.gauge', file: 'src/app/faces.ts', verdict: '판단 거리' },
  // 623차: 지워지면 다시 넣는다(재질마다 파일로 저장해 둘 수 있음)
  { id: 'L12', what: '재질마다의 공구 수명과 기계의 공구 자리 수', store: 'localStorage', key: 'opencad-nc.toollife', file: 'src/app/kit-ui.ts', verdict: '판단 거리' },
  // 626차: 지워지면 다시 고른다(이름과 사이클에서 알아본 갈래로 돌아가고, 짐작한 것은 짐작이라고 적음)
  { id: 'L13', what: '공구마다 고른 갈래와 구멍 점검의 값', store: 'localStorage', key: 'opencad-nc.holes', file: 'src/app/hole-ui.ts', verdict: '판단 거리' },
  { id: 'C1', what: '앱 파일(서비스 워커 캐시)', store: 'Cache Storage', key: 'opencad-nc-', file: 'tools/sw-source.mjs', verdict: '지킴' },
];
/** (다) 앱의 시간 제한: 소스 글 조각·시간(ms)·남은 시간이 보이는지(T1은 판단 거리 — 지우기는 사용자가 한 일, 맴돌기·초점·숨은 탭에 멈춤) */
const TIMERS = [
  // 512차: 최근 문서 되돌리기 알림은 24시간(2.2.1 20 Hour Exception, 되살릴 다른 길 없음). 전에는 dom.ts undoToast 10초
  // 513차: 상수가 app.ts RECENT_UNDO_MS에서 dom.ts UNDO_MS로 옮김(설정 「기본값으로」·공구 「기억 지우기」 되돌리기도 같은 24시간 — 같은 셈 한 곳)
  { id: 'T1', what: '되돌리기 알림', file: 'src/app/dom.ts', has: 'export const UNDO_MS = 24 * 60 * 60 * 1000;', ms: 24 * 60 * 60 * 1000, visible: false },
  { id: 'T2', what: '새 버전 알림', file: 'src/app/app.ts', has: "toast('새 버전이 있습니다.', 'info', 60_000,", ms: 60_000, visible: false },
] as const;

/** 디렉터리 아래 파일(확장자 거르개) */
const filesOf = (dir: string, ext: RegExp): string[] =>
  (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).map((r) => `${dir}/${r.split('\\').join('/')}`).filter((p) => ext.test(p));

describe('321차 (A) 자료 자리·시간 제한 — 소스 글', () => {
  it(`자료 자리 표 ${PLACES.length}줄이 소스와 같고(localStorage 열쇠 전체·IndexedDB 이름·한도·캐시 앞머리) src·tools에 persist 부름 0, 앱 시간 제한 둘이 그 시간`, () => {
    const bad: string[] = [];
    for (const p of PLACES) if (!read(p.file).includes(`'${p.key}'`)) bad.push(`${p.id} ${p.what}: ${p.file}에 '${p.key}' 없음(열쇠가 바뀌면 표도)`);
    // localStorage 열쇠: src의 'opencad-nc.…' 글 모두가 표에, 표의 것이 모두 src에
    const lit = new Set(filesOf('src', /\.ts$/).flatMap((f) => [...read(f).matchAll(/'(opencad-nc\.[\w.]+)'/g)].map((m) => m[1]!)));
    const table = new Set(PLACES.filter((p) => p.store === 'localStorage').map((p) => p.key));
    for (const k of lit) if (!table.has(k)) bad.push(`표 밖 localStorage 열쇠 ${k} — 지우는 조건·사용자가 아는 길과 함께 표에`);
    for (const k of table) if (!lit.has(k)) bad.push(`표의 ${k}가 src에 없음`);
    const got = { SETTINGS_KEY, THEME_KEY, CHAR_KEYS_KEY, RECENT_DB, RECENT_STORE, RECENT_MAX, RECENT_MAX_SIZE };
    const want = { SETTINGS_KEY: 'opencad-nc.settings', THEME_KEY: 'opencad-nc.theme', CHAR_KEYS_KEY: 'opencad-nc.charKeys', RECENT_DB: 'opencad-nc', RECENT_STORE: 'recent', RECENT_MAX: 8, RECENT_MAX_SIZE: 60 * 1024 * 1024 };
    if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`상수 ${JSON.stringify(got)}(표 ${JSON.stringify(want)})`);
    // (나) persist()·persisted(): 저절로 부르면 Firefox가 권한 물음 창(끼어듦 2.2.4) — 누른 일 안에서만, 지금은 부르는 곳 0
    const calls = [...filesOf('src', /\.ts$/), ...filesOf('tools', /\.(?:mjs|js)$/)].filter((f) => /\bstorage\s*\??\.\s*persist(?:ed)?\b|\.persist\s*\(\s*\)/.test(read(f)));
    if (calls.length) bad.push(`persist 부름 ${calls.join(', ')} — 저절로 부르지 않는다(누른 일 안에서만, 결정 거리)`);
    for (const t of TIMERS) if (!read(t.file).includes(t.has)) bad.push(`${t.id} ${t.what}: ${t.file}에 「${t.has}」 없음(시간이 바뀌면 표도)`);
    const count = (v: Verdict): number => PLACES.filter((p) => p.verdict === v).length;
    expect([bad, count('고침'), count('판단 거리'), count('지킴')], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], 2, 21, 5]);
  });
});

// ───────────────────────── (A) 실제 앱 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 가짜 navigator.storage(부름 수) — 파일 끝에 되돌린다 */
const storageCalls = { persist: 0, persisted: 0, estimate: 0 };
const fakeStorage = {
  persist: async (): Promise<boolean> => (storageCalls.persist++, false),
  persisted: async (): Promise<boolean> => (storageCalls.persisted++, false),
  estimate: async (): Promise<{ usage: number; quota: number }> => (storageCalls.estimate++, { usage: 0, quota: 1e9 }),
};
const hadStorage = Object.getOwnPropertyDescriptor(navigator, 'storage');

class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}
const PROGRAM = 'G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM30\n';
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const A = enc(PROGRAM);
const B = enc(`${PROGRAM}(b)\n`);
const entry = (name: string, data: ArrayBuffer, time: number): RecentEntry => ({ id: recentId(name, data.byteLength), name, size: data.byteLength, time });
function seeded(): MemoryBackend {
  const b = memoryBackend();
  for (const [e, d] of [
    [entry('a.nc', A, 3000), A],
    [entry('b.nc', B, 2000), B],
  ] as const)
    b.entries.set(e.id, { entry: { ...e }, data: d });
  return b;
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 가짜 시계 동안 앱의 약속 고리만 비운다(마이크로태스크만 — ci-guard 13번 예외) */
async function flush(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const rowOf = (name: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name) ?? null;
const toastOf = (text: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')].find((t) => t.firstChild?.textContent === text) ?? null;
/** 보조 기술에 닿는 칸인지(숨김·aria-hidden·inert 조상 0) */
const reachable = (el: Element): boolean => !el.closest('[hidden], [aria-hidden="true"], [inert]');

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  Object.defineProperty(navigator, 'storage', { configurable: true, get: () => fakeStorage });
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  if (hadStorage) Object.defineProperty(navigator, 'storage', hadStorage);
  else delete (navigator as { storage?: unknown }).storage;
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
  vi.stubGlobal('Worker', IdleWorker);
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('321차 (A) 실제 앱 — 최근 문서가 사라질 수 있음을 알리고 persist를 저절로 부르지 않는다', () => {
  it('D1·D2 카드 안내 두 문단(이 브라우저에만 저장 · 브라우저가 지우는 때)이 보조 기술에 닿고, ✕·되돌리기 알림·다시 열기 동안 persist 0, T1 되돌리기 알림은 남은 시간 글 없이 맴돌면 남고 떠나면 표 시간(512차부터 24시간) 뒤 닫힌다', async () => {
    const bad: string[] = [];
    const before = { ...storageCalls };
    const b = seeded();
    document.body.innerHTML = '<div id="app"></div>';
    const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(b) });
    expect(await until(() => rows().length === 2)).toBe(true);
    const card = document.querySelector<HTMLElement>('.recent')!;
    const notes = [...card.querySelectorAll<HTMLElement>('.recent-note')];
    const texts = notes.map((n) => n.textContent);
    if (JSON.stringify(texts) !== JSON.stringify([NOTE, CLEARS])) bad.push(`D1 안내 문단 ${JSON.stringify(texts)} — 「이 브라우저에만 저장」 뒤에 브라우저가 지우는 때 한 문단이어야(고치기 전: 모르게 사라짐)`);
    for (const n of notes) if (n.tagName !== 'P' || !reachable(n)) bad.push(`D1 안내 「${n.textContent}」이 숨음·보조 기술 밖(${n.tagName})`);
    if (card.getAttribute('aria-labelledby') !== 'recent-title' || !reachable(card)) bad.push('D1 최근 문서 카드가 이름 붙은 구역이 아니거나 숨음');

    // T1: ✕ 한 번 → 「…지웠습니다.」 알림의 되돌리기(512차부터 24시간 — 가짜 시계, 표 TIMERS[0].ms)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rowOf('b.nc')!.querySelector<HTMLButtonElement>('.recent-del')!.click();
    await flush();
    const t = toastOf(REMOVED.replace('{0}', 'b.nc'));
    const undo = [...(t?.querySelectorAll<HTMLButtonElement>('.toast-act') ?? [])].find((x) => x.textContent === UNDO);
    if (!t || !undo) bad.push(`T1 지운 알림·되돌리기 없음(알림 ${JSON.stringify([...document.querySelectorAll('.toast')].map((x) => x.textContent))})`);
    else {
      const shown = /\d\s*(?:초|s\b|sec)/.test(t.textContent ?? '') || !!t.querySelector('progress, [role="progressbar"], time');
      if (shown !== TIMERS[0].visible) bad.push(`T1 남은 시간 보임 ${shown}(표 ${TIMERS[0].visible} — 바뀌면 표·판단도)`);
      t.dispatchEvent(new Event('pointerenter'));
      await vi.advanceTimersByTimeAsync(TIMERS[0].ms + 5000);
      await flush();
      if (!t.isConnected) bad.push('T1 맴도는 동안 표 시간이 지나 닫힘(멈춤 없음)');
      t.dispatchEvent(new Event('pointerleave'));
      await vi.advanceTimersByTimeAsync(TIMERS[0].ms - 1000);
      await flush();
      if (!t.isConnected) bad.push('T1 떠난 뒤 표 시간 − 1초에 이미 닫힘');
      await vi.advanceTimersByTimeAsync(1100);
      await flush();
      if (t.isConnected) bad.push('T1 떠난 뒤 표 시간이 지나도 남음');
    }
    vi.useRealTimers();

    // 최근 문서 다시 열기(사용자가 누른 일) — 그 안에서도 persist는 지금 부르지 않는다
    rowOf('a.nc')?.querySelector<HTMLButtonElement>('.recent-open')?.click();
    if (!(await until(() => app.state().docName === 'a.nc' && !app.state().busy))) bad.push(`최근 문서 다시 열기가 끝나지 않음(문서 ${app.state().docName})`);
    const used = { persist: storageCalls.persist - before.persist, persisted: storageCalls.persisted - before.persisted };
    if (used.persist !== 0) bad.push(`persist 부름 ${used.persist} — 저절로 부르면 Firefox 권한 물음(끼어듦 2.2.4)`);
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('(마) 새 원문 하나가 en·ja·zh-CN·de 사전에 한글 없이 있고 Safari·7을 품는다(다섯 언어 — 시험이 짓는 글 없음)', () => {
    const bad: string[] = [];
    for (const l of ['en', 'ja', 'zh-CN', 'de']) {
      const v = (JSON.parse(read(`site/locales/${l}.json`)) as Record<string, string>)[CLEARS];
      if (typeof v !== 'string') bad.push(`${l} 「${CLEARS}」 없음 — 한국어로 남음`);
      else if (/[가-힣]/.test(v) || !v.includes('Safari') || !v.includes('7')) bad.push(`${l} 값 「${v}」(한글 없이 Safari·7을 품어야)`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (B) 워크플로 ─────────────────────────
/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — inp288 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses|run):)/).slice(1);
/** 그 단계의 `run: |` 셸 글(들여쓰기 뺌 — readable319 꼴) */
function runScript(step: string): string {
  const lines = step.split('\n');
  const i = lines.findIndex((l) => /^\s+run: \|\s*$/.test(l));
  if (i < 0) return '';
  const key = /^(\s*)/.exec(lines[i]!)![1]!.length;
  const body: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (l.trim() && /^(\s*)/.exec(l)![1]!.length <= key) break;
    body.push(l);
  }
  const ind = Math.min(...body.filter((l) => l.trim()).map((l) => /^(\s*)/.exec(l)![1]!.length));
  return `${body.map((l) => l.slice(ind)).join('\n').trimEnd()}\n`;
}
const STEP = 'Note where a cancelled shard stopped';
const ciTest = (): string => jobsOf(read('.github/workflows/ci.yml')).test ?? '';
const cancelStep = (): string => stepsOf(ciTest()).find((s) => s.includes(`- name: ${STEP}`)) ?? '';
/** 주석을 뺀 워크플로 글 */
const plain = (f: string): string => read(`.github/workflows/${f}`).replace(/^\s*#.*\n/gm, '');

// 가짜 gh: 부른 갈래를 적고, 시험이 준 작업 목록 JSON을 받은 --jq 식 그대로 진짜 jq로 거른다. 이 파일이 만든 임시 폴더 안(파일 끝에 지움)
const TMP = mkdtempSync(join(tmpdir(), 'expiry321-'));
const BIN = join(TMP, 'bin');
mkdirSync(BIN);
writeFileSync(
  join(BIN, 'gh'),
  [
    '#!/bin/sh',
    'echo "$1 $2" >> "$F_LOG"',
    'q=""',
    'prev=""',
    'for a in "$@"; do',
    '  if [ "$prev" = "--jq" ]; then q="$a"; fi',
    '  prev="$a"',
    'done',
    'case "$1" in',
    '  api) [ "${F_FAIL:-}" = 1 ] && exit 1; printf \'%s\' "${F_JOBS:-}" | jq -r "$q" ;;',
    '  *) exit 3 ;;',
    'esac',
    '',
  ].join('\n'),
);
chmodSync(join(BIN, 'gh'), 0o755);
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

let runs = 0;
/** GitHub 기본 셸(셸을 적지 않은 run — bash -e)로 단계를 돌린다 */
function note(script: string, env: Readonly<Record<string, string>>): { code: number | null; out: string; summary: string; calls: string[]; err: string } {
  const dir = join(TMP, `run-${++runs}`);
  mkdirSync(dir);
  const files = { summary: join(dir, 'summary'), log: join(dir, 'calls') };
  for (const f of [files.summary, files.log]) writeFileSync(f, '');
  const r = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', script], {
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      PATH: `${BIN}:${process.env.PATH ?? ''}`,
      HOME: dir,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_RUN_ID: '77',
      GITHUB_RUN_ATTEMPT: '2',
      GITHUB_STEP_SUMMARY: files.summary,
      GH_TOKEN: 'x',
      F_LOG: files.log,
      ...env,
    },
  });
  const rd = (p: string): string => readFileSync(p, 'utf8');
  return { code: r.status, out: r.stdout ?? '', summary: rd(files.summary), calls: rd(files.log).split('\n').filter(Boolean), err: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
}

describe('321차 (B) 실패 진단 요약 — 시간 제한으로 끊긴 시험 조각이 요약에 남는다', () => {
  it('ci.yml test 조각 맨 끝 「Note where a cancelled shard stopped」: if cancelled()·알리기만·gh api 한 번(actions: read는 그 작업만)·JOB_NAME·LIMIT_MIN이 작업 이름·제한과 같음 — 요약 쓰는 줄 ci 3(326차 triage 작업 하나 더)·deploy 5·mobile 10', () => {
    const bad: string[] = [];
    const job = ciTest();
    const steps = stepsOf(job);
    const s = cancelStep();
    if (!s) bad.push(`ci.yml test에 「${STEP}」 단계 없음 — 시간 제한으로 끊기면 작업 요약 0줄·주석에 단계 이름 없음`);
    else if (steps.at(-1) !== s) bad.push('그 단계가 맨 끝이 아님(앞 단계가 끊긴 뒤 돌아야)');
    if (!/^\s+if: cancelled\(\)\s*$/m.test(s)) bad.push('그 단계 조건이 if: cancelled()가 아님(성공·실패 실행은 건너뜀 — 0초·0줄)');
    for (const need of ['continue-on-error: true', 'GH_TOKEN: ${{ github.token }}', '/attempts/$GITHUB_RUN_ATTEMPT/jobs', 'tee -a "$GITHUB_STEP_SUMMARY"', '|| true'])
      if (!s.includes(need)) bad.push(`그 단계에 「${need}」 없음`);
    // 단계 키만 본다(요약 글 「(timeout-minutes)」는 그 설정 이름을 알리는 글 — 321차 끝 묶음 첫 번이 글까지 잡아 실패)
    if (/^\s+timeout-minutes:|\bexit 1\b|^\s+-?\s*uses:|gh run |if: failure\(\)/m.test(s)) bad.push('그 단계에 알리기 밖 일(시간 제한·끝내기·액션·main 배포 보기·실패 때)');
    const sh = runScript(s);
    if ((sh.match(/\bgh api\b/g) ?? []).length !== 1) bad.push(`gh api ${(sh.match(/\bgh api\b/g) ?? []).length}번(한 번이어야)`);
    const jobName = /^ {4}name: (.+)$/m.exec(job)?.[1]?.trim();
    const limit = /^ {4}timeout-minutes:\s*(\d+)\s*$/m.exec(job)?.[1];
    const envName = /^\s+JOB_NAME: (.+)$/m.exec(s)?.[1]?.trim();
    const envLimit = /^\s+LIMIT_MIN: (\d+)\s*$/m.exec(s)?.[1];
    if (!jobName || envName !== jobName) bad.push(`JOB_NAME 「${envName}」 ≠ 작업 이름 「${jobName}」(작업 목록에서 제 작업을 찾는다)`);
    if (!limit || envLimit !== limit) bad.push(`LIMIT_MIN ${envLimit} ≠ 작업 timeout-minutes ${limit}(제한을 바꾸면 여기도)`);
    if (!/^ {4}permissions:\n {6}contents: read\n {6}actions: read$/m.test(job)) bad.push('ci.yml test 작업 권한이 contents: read · actions: read가 아님');
    // (ㄱ) 요약 쓰는 줄 수(주석 뺌)·cancelled 단계 수
    const lines = (f: string): number => plain(f).split('\n').filter((l) => l.includes('GITHUB_STEP_SUMMARY')).length;
    const cancels = (f: string): number => (plain(f).match(/^\s+if: cancelled\(\)\s*$/gm) ?? []).length;
    const got = { summary: [lines('ci.yml'), lines('deploy.yml'), lines('mobile-validation.yml')], cancelled: [cancels('ci.yml'), cancels('deploy.yml'), cancels('mobile-validation.yml')] };
    // 326차: ci.yml triage 작업(러너 잃음·배정 없음 가르기 — tests/triage326.test.ts)이 요약 쓰는 줄 하나를 더한다(ci 2 → 3)
    if (JSON.stringify(got) !== JSON.stringify({ summary: [3, 5, 10], cancelled: [1, 0, 0] })) bad.push(`요약 쓰는 줄·cancelled 단계 ${JSON.stringify(got)}(ci 3·deploy 5·mobile 10 · 1·0·0 — 표와 같이)`);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('단계 셸(bash -e, 가짜 gh — 진짜 jq): 제한에 닿아 끊긴 조각은 초·제한·끊긴 단계, 그 앞 취소는 새 실행·사람, 목록을 못 읽으면 그 말 — 늘 요약 한 줄·0으로 끝남', () => {
    const sh = runScript(cancelStep());
    expect(sh, '단계 셸이 없음').not.toBe('');
    const ago = (s: number): string => new Date(Date.now() - s * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const step = (name: string, status: string, conclusion: string | null): object => ({ name, status, conclusion });
    const job = (name: string, s: number, steps: object[]): object => ({ name, status: 'in_progress', started_at: ago(s), steps });
    const jobs = (...js: object[]): string => JSON.stringify({ total_count: js.length, jobs: js });
    const OWN = step(STEP, 'in_progress', null);
    const VITEST = 'Run npx vitest run --shard=2/5';
    const other = job('test (1/5)', 700, [step('Run npx vitest run --shard=1/5', 'completed', 'success')]);
    const WHY = 'before its 10 min time limit - a newer run of this pull request or a person cancelled it';
    // 483차: 꼴마다 env를 그 꼴 note 바로 앞에 짓는다(started_at = ago(s)를 그때 셈). 표를 한꺼번에 지으면 앞 꼴들의 셸 시간만큼
    // 뒤 꼴의 지난 초가 늘어 부하 때 흔들렸다(482차 끝 묶음 「새 커밋의 그룹 취소(40초)」가 after 47 s). 허용 폭은 그대로.
    const CASES: readonly { name: string; env: () => Record<string, string>; want: RegExp }[] = [
      {
        name: '10분 제한에 닿음(시험 단계 cancelled)',
        env: () => ({ F_JOBS: jobs(other, job('test (2/5)', 605, [step('Set up job', 'completed', 'success'), step('Run npm ci', 'completed', 'success'), step(VITEST, 'completed', 'cancelled'), OWN])) }),
        want: /^test \(2\/5\) was cancelled after 60[5-9] s at its 10 min time limit \(timeout-minutes\), during: Run npx vitest run --shard=2\/5$/,
      },
      {
        name: '제한에 닿음 — 작업 목록이 아직 in_progress(갱신 늦음)',
        env: () => ({ F_JOBS: jobs(job('test (2/5)', 610, [step('Run npm ci', 'completed', 'success'), step(VITEST, 'in_progress', null), OWN])) }),
        want: /^test \(2\/5\) was cancelled after 61\d s at its 10 min time limit \(timeout-minutes\), during: Run npx vitest run --shard=2\/5$/,
      },
      { name: '새 커밋의 그룹 취소(40초)', env: () => ({ F_JOBS: jobs(job('test (2/5)', 40, [step('Run npm ci', 'completed', 'cancelled'), OWN])) }), want: new RegExp(`^test \\(2/5\\) was cancelled after 4[0-4] s ${WHY}, during: Run npm ci$`) },
      { name: '끊긴 단계를 못 찾음', env: () => ({ F_JOBS: jobs(job('test (2/5)', 300, [OWN])) }), want: new RegExp(`^test \\(2/5\\) was cancelled after 30\\d s ${WHY}, during: an unknown step$`) },
      { name: '제 작업이 목록에 없음', env: () => ({ F_JOBS: jobs(other) }), want: /^test \(2\/5\) was cancelled - its step list could not be read \(see the job's steps\)$/ },
      { name: '작업 목록 받기 실패', env: () => ({ F_FAIL: '1' }), want: /^test \(2\/5\) was cancelled - its step list could not be read \(see the job's steps\)$/ },
    ];
    const bad: string[] = [];
    for (const c of CASES) {
      const r = note(sh, { JOB_NAME: 'test (2/5)', LIMIT_MIN: '10', ...c.env() });
      const lines = r.summary.split('\n').filter(Boolean);
      if (r.code !== 0) bad.push(`${c.name}: 끝 코드 ${r.code} ${r.err.trim()}`);
      if (r.calls.join() !== 'api repos/o/r/actions/runs/77/attempts/2/jobs?per_page=100') bad.push(`${c.name}: gh ${r.calls.join(' · ') || '0번'}(이 실행 시도의 작업 목록 한 번이어야)`);
      if (lines.length !== 1 || !c.want.test(lines[0]!)) bad.push(`${c.name}: 요약 「${lines.join(' | ')}」`);
      if (!lines[0] || !r.out.includes(lines[0])) bad.push(`${c.name}: 단계 기록에 같은 줄 없음`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
