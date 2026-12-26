// @vitest-environment jsdom
/**
 * 300차: 가만히 있을 때 일(배터리·발열) — 휴대폰 사용자는 공작 기계 옆에 휴대폰을 세워 두고 문서를 연 채 몇 분씩 둔다. 그동안 입력이 없는데도 앱이
 * 화면을 다시 그리거나 시계를 돌리면 배터리가 닳고 기기가 뜨거워진다. 감사 표는 .runtime/r300/progress.md 1A(자리 S·W·O·C·K 번호).
 * - (가)(나)(다)(라) 지킴: 문서를 열고 측정·단축키 창·깎기·재생·찾기·알림을 한 번씩 한 뒤 끝내면 가만히 10분 동안 새로 거는 rAF·시계·워커 메시지·코어 부름이 0.
 * - (다) 고친 것(X1 app.ts notifyPlayback): 패널이 닫힌(휴대폰 시트 — hidden) 채 재생하면 프레임마다 숨은 패널의 재생 막대(단추 아이콘 HTML·줄·상태 글 —
 *   번역층 마디)를 다시 그렸다 — 재생 프레임에서는 숨은 패널을 건너뛰고, 멈춤·끝·찾아가기는 전처럼 맞추며, 연 패널은 다음 프레임부터 그린다(바 — 재생 띠·속도 그대로).
 * - 소스 글: 시계·rAF 자리(파일마다 수 — late-callback239 표와 같은 셈)와 판정, setInterval·requestIdleCallback·무한 CSS 움직임 0, X1 줄.
 * - (B) 배포 뒤 실제 사이트 확인: deploy 작업 끝 단계가 실제 주소 sw.js의 판(CACHE 지문)을 받는다 — 간격·끝 시간은 실측(progress 1B)으로.
 * 뷰어 코어(WebGL)는 가짜(부름을 센다), 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 시간은 가짜 시계(ci-guard 13번), 깎기 탭 시계는 useSimTimers(18번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 가만히 재는 동안 앱이 부른 코어 메서드 이름 */
  const state = { counting: false, calls: [] as string[] };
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
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      // 모르는 메서드는 아무것도 하지 않는다 — 메서드 부름은 재는 동안 이름을 적는다(나: 앱이 코어에 다시 그리기를 거듭 요청하는지)
      return new Proxy(this, {
        get: (t, p, r) => {
          const v: unknown = p in t ? Reflect.get(t, p, r) : () => null;
          if (typeof v !== 'function' || typeof p !== 'string') return v;
          return (...a: unknown[]) => {
            if (state.counting) state.calls.push(p);
            return (v as (...x: unknown[]) => unknown).apply(t, a);
          };
        },
      });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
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
  return { FakeViewer, state };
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
import { toast } from '../../src/app/dom';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

/** 부른 자리(스택에서 첫 src 줄 — 앱 src면 src/…:줄, 코어면 node_modules/…/src/…:줄) */
function where(): string {
  const at = (new Error().stack ?? '').split('\n').find((l) => /\/src\//.test(l) && !/idle300/.test(l)) ?? '';
  return /((?:node_modules\/[\w-]+\/)?src\/[^:)\s]+:\d+)/.exec(at)?.[1] ?? (at.trim() || '(src 밖)');
}

// ───────────────────────── 손으로 돌리는 rAF(재는 동안 건 자리를 적는다) ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
const watch = { on: false, rafs: [] as string[], timers: [] as string[], posts: [] as string[] };
/** 지금 걸린 프레임을 시각 t로 한 번 돌린다(그 안에서 건 것은 다음 번) */
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}
/** 걸린 프레임이 없을 때까지(브라우저처럼 — 열 번 한도) */
function runFrames(t: number): void {
  for (let k = 0; k < 10 && frames.size; k++) frame(t + k * 16);
}

/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 진짜 시계에서만 부른다) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}

/** 재는 동안 setTimeout·setInterval을 건 자리를 적는다(가짜 시계 위에 얹고 stop이 되돌린다 — ci-guard 19번) */
function watchTimers(): () => void {
  const g = globalThis as unknown as Record<string, unknown>;
  const was = { setTimeout: g.setTimeout, setInterval: g.setInterval };
  for (const k of ['setTimeout', 'setInterval'] as const) {
    const real = was[k] as (...a: unknown[]) => unknown;
    g[k] = (...a: unknown[]) => {
      watch.timers.push(`${k} ${where()}`);
      return real(...a);
    };
  }
  return () => Object.assign(g, was);
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 듣개를 떼고 재기 상태를 비운다(ci-guard 19번 — 시계는 setupFiles가 비운다)
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  fake.state.counting = false;
  watch.on = false;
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    if (watch.on) watch.rafs.push(where());
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  // 깎기 워커는 계산하지 않는다(켜는 길만) — 재는 동안 보낸 메시지를 적는다(라)
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(m: unknown): void {
        if (watch.on) watch.posts.push(`${(m as { type?: string } | null)?.type ?? '?'} ${where()}`);
      }
      terminate(): void {}
    },
  );
  frames.clear();
  uncaught.length = 0;
  localStorage.clear();
  fake.state.counting = false;
  fake.state.calls.length = 0;
  Object.assign(watch, { on: false, rafs: [], timers: [], posts: [] });
});
afterEach(() => {
  fake.state.counting = false;
  watch.on = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('(가)(나)(다)(라) 가만히 있을 때', () => {
  it('지킴: 문서를 열고 측정·단축키 창·깎기·재생(끝까지)·찾기·알림을 한 번씩 한 뒤 끝내면, 가만히 10분 동안 새로 거는 rAF·시계·워커 메시지·코어 부름이 0이고 걸린 시계·프레임도 0', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('i300.nc', bytes(PROGRAM))).toBe(true);
    // 측정 켜고 끄기(측정 도구 조각 — 툴팁 맞춤 rAF S20)
    app.toggleMeasure(true);
    expect(await until(() => !!app.state().measureTools)).toBe(true);
    app.toggleMeasure(false);
    // 단축키 창 열고 닫기(닫은 뒤 알림 S18)
    (app as unknown as { openShortcuts(): void }).openShortcuts();
    expect(await until(() => !!document.querySelector('.sc-box'))).toBe(true);
    document.querySelector<HTMLButtonElement>('.sc-close')!.click();
    // 깎기 켜기(워커는 가짜 — W2)
    await app.setSim(true);
    expect(app.state().sim?.on).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    // 재생 끝까지(S13 — ×1000이면 한두 프레임)
    app.setSpeed(1000);
    app.togglePlay();
    let t = performance.now();
    for (let i = 0; i < 200 && app.state().playing; i++) frame((t += 16));
    const ended = !app.state().playing;
    // 찾기 칸 입력(250 ms 미룸 S5)·알림(4초 S2)
    app.panel.focusFind();
    const input = document.querySelector<HTMLInputElement>('.code-search input')!;
    input.value = 'G1';
    input.dispatchEvent(new Event('input'));
    toast('가만히 300 알림', 'info', 4000);
    // 끝난 일의 한 번짜리 시계·프레임이 모두 돌게(알림 닫기 4초·단축키 알림 비우기 5초·찾기 250 ms) — 20초
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(500);
      runFrames((t += 500));
    }
    // 가만히 10분: 1초마다 시계를 돌리고 걸린 프레임도 돌린다(브라우저처럼)
    const stop = watchTimers();
    watch.on = true;
    fake.state.counting = true;
    try {
      for (let s = 0; s < 600; s++) {
        vi.advanceTimersByTime(1000);
        runFrames((t += 1000));
      }
    } finally {
      watch.on = false;
      fake.state.counting = false;
      stop();
    }
    expect({ ended, rafs: watch.rafs, timers: watch.timers, posts: watch.posts, core: fake.state.calls, pending: vi.getTimerCount(), frames: frames.size, uncaught }).toEqual({
      ended: true,
      rafs: [],
      timers: [],
      posts: [],
      core: [],
      pending: 0,
      frames: 0,
      uncaught: [],
    });
  });

  it('(다) 고침 X1: 패널이 닫힌(hidden) 채 재생하면 프레임마다 숨은 패널을 다시 그리지 않고, 재생 중 열면 다음 프레임부터·닫고 멈추면 끝값으로 맞춘다 — 재생 띠·재생 속도·열린 패널은 그대로(바)', async () => {
    const { app, root } = makeApp();
    expect(await app.openBuffer('p300.nc', bytes(PROGRAM))).toBe(true);
    let t = performance.now();
    runFrames(t);
    app.togglePanel(false);
    const panel = app.panel.el;
    const mo = new MutationObserver(() => {});
    mo.observe(panel, { subtree: true, childList: true, characterData: true, attributes: true });
    const writes = new Set<string>();
    const take = (when: string): void => {
      for (const r of mo.takeRecords()) {
        const el = (r.target.nodeType === 1 ? r.target : r.target.parentElement) as Element | null;
        writes.add(`${when}: ${el?.className || el?.tagName || '?'} ${r.type}${r.attributeName ? ` ${r.attributeName}` : ''}`);
      }
    };
    const strip = root.querySelector<HTMLElement>('.play-strip:not(.sim-steps)')!;
    const stripTime = (): string => strip.querySelector('.ps-time')?.textContent ?? '';
    const range = panel.querySelector<HTMLInputElement>('.play input[type="range"]')!;
    const time = (): string => panel.querySelector('.play .play-info > .mono-dim')?.textContent ?? '';
    const want = (): string => {
      const i = app.playbackInfo()!;
      return String(i.total > 0 ? Math.round((i.sec / i.total) * 1000) : 1000);
    };
    app.setSpeed(1);
    // 첫 프레임 시각은 누른 때부터(재생 고리의 앞 시각 lastT = 누를 때 performance.now()). 326차: 누른 뒤에 시각을 따로 잡으면 느린 러너에서
    // togglePlay 일이 그 사이에 끼어(12-04 CI test (1/5) — 재생한 초가 허용 20 ms를 넘어 speed false) 시험 시계와 앱 시계가 어긋났다 — 누르는 동안 시계를 t에 멈춘다
    t = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(t);
    app.togglePlay();
    clock.mockRestore();
    // 누른 차례의 한 번(멈춤 단추로 — 프레임 아님)은 셈 밖
    mo.takeRecords();
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      frame((t += 16));
      take('숨은 패널 재생 프레임');
      seen.add(stripTime());
    }
    const sec = app.state().playSec ?? -1;
    // 재생 중 패널을 열면 다음 프레임(그리기 전 rAF)이 그린다
    app.togglePanel(true);
    frame((t += 16));
    const openOk = !panel.hidden && range.value === want();
    // 열린 동안은 전처럼 프레임마다(10 프레임 — 막대 값이 바뀐다)
    const v0 = range.value;
    for (let i = 0; i < 10; i++) frame((t += 16));
    const openMoves = range.value !== v0 && range.value === want();
    // 다시 닫고 재생 — 숨은 동안 다시 그리지 않고, 멈추면 끝값(띠와 같은 시각)
    app.togglePanel(false);
    mo.takeRecords();
    for (let i = 0; i < 5; i++) {
      frame((t += 16));
      take('다시 닫은 뒤 재생 프레임');
    }
    app.togglePlay();
    const stopOk = !app.state().playing && range.value === want() && time() === stripTime() && time() !== '';
    mo.disconnect();
    expect({
      hiddenWrites: [...writes],
      stripMoves: seen.size > 1,
      speed: Math.abs(sec - 30 * 0.016) < 0.02,
      openOk,
      openMoves,
      stopOk,
      uncaught,
    }).toEqual({ hiddenWrites: [], stripMoves: true, speed: true, openOk: true, openMoves: true, stopOk: true, uncaught: [] });
  });
});

// ───────────────────────── 소스 글 ─────────────────────────
function srcFiles(dir: string, ext = '.ts'): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p, ext));
    else if (name.endsWith(ext)) out.push(p);
  }
  return out;
}
/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));

/** progress.md 1A 표: 파일마다 rAF·setTimeout을 거는 수(late-callback239와 같은 셈 — 한 줄에 둘이면 둘)와 멈춤 길 */
const ARMS: Readonly<Record<string, { readonly raf: number; readonly timeout: number; readonly row: string }>> = {
  'src/app/aim.ts': { raf: 0, timeout: 1, row: 'S6 — 손가락 누름 한 번, 움직임·뗌·둘째 손가락·숨김이 거둠' },
  // 498차: 문맥 잃음 할 일 안내 시계(잃음마다 한 번 — 되찾음이 거두고 다시 걸지 않음) timeout 3 → 4
  'src/app/app.ts': { raf: 8, timeout: 4, row: 'S7~S13 — 한 번짜리 + 재생 고리(끝·멈춤·문서 없음에 다시 걸지 않음) · 498차 잃음 할 일 안내 한 번' },
  'src/app/compare-ui.ts': { raf: 0, timeout: 1, row: '575차 — 견주기를 12 ms씩 나눠 돌림(끝나거나 끄면·다른 문서면 다시 걸지 않음)' },
  'src/app/edit-ui.ts': { raf: 2, timeout: 3, row: '615차 — 줄 고치기: 치기를 멈춘 뒤 한 번씩(다시 읽기 · 읽는 중 · 남겨 두기), 굴리거나 자판이 뜬 뒤 한 프레임(다시 걸지 않음)' },
  'src/app/dom.ts': { raf: 0, timeout: 2, row: 'S1·S2 — 알림 칸 묶기·알림 닫기 한 번(포인터·초점 위면 걸지 않음)' },
  'src/app/export-data.ts': { raf: 0, timeout: 1, row: '574차 — 표 CSV·STL 내려받기 주소 거두기 한 번(4초 — 그림 저장 꼴)' },
  'src/app/measure-lock.ts': { raf: 3, timeout: 0, row: 'S20·S21 — 입력마다 한 번(그새 입력이 또 오면 한 번 더)' },
  'src/app/panel-info.ts': { raf: 0, timeout: 1, row: '577차 — 숫자 칸을 나간 다음 차례 값 걸기 한 번(기다리는 값이 없으면 걸지 않음)' },
  'src/app/panel.ts': { raf: 2, timeout: 0, row: 'S3·S4 — 한 번짜리' },
  'src/app/panel-late.ts': { raf: 0, timeout: 1, row: 'S5 — 찾기 미룸(다음 입력이 거둠, 627차에 panel.ts에서 옮김)' },
  'src/app/replace-ui.ts': { raf: 0, timeout: 1, row: '621차 — 찾아 바꾸기: 치기를 멈춘 뒤 한 번(상자를 닫으면 거둠)' },
  'src/app/restart-ui.ts': { raf: 0, timeout: 1, row: '616차 — 앞줄을 읽는 동안 4,000줄마다 한 번 쉼(화면이 멈추지 않게, 다 읽거나 상자를 닫으면 끝남)' },
  'src/app/shape-ui.ts': { raf: 0, timeout: 1, row: '590차 — 깎은 모양을 견줄 준비 앞에서 탭을 먼저 그리는 쉼 한 번(셈은 워커)' },
  'src/app/sheet.ts': { raf: 0, timeout: 2, row: '577차 — 작업 시트: 번역층이 옮길 한 차례·iframe이 막은 인쇄 알림 한 번' },
  'src/app/shortcuts.ts': { raf: 1, timeout: 2, row: 'S18 — 닫은 뒤 알림 한 번(5초 뒤 비움)' },
  'src/app/share-file.ts': { raf: 0, timeout: 1, row: '유입 ④-2 — 공유용 HTML 내려받기 주소 거두기 한 번(4초 — 그림 저장 꼴)' },
  'src/app/sim.ts': { raf: 0, timeout: 4, row: 'S14~S16 — 한 번짜리(576차: 숫자 칸을 나간 다음 차례 다시 그리기 하나 더) + 장면 올리기 기다림(측정 점이 있는 동안 0.4초 — 둠·사용자 결정 거리, 숨으면 271차 once)' },
  'src/sim/runner.ts': { raf: 0, timeout: 1, row: 'S17 — 워커 안 나눠 계산, 목표에 닿으면 다시 걸지 않음' },
  'src/view/vlist.ts': { raf: 1, timeout: 0, row: 'S19 — 굴림·크기 바뀜마다 한 번(모음)' },
};

describe('소스 글(300차)', () => {
  it('시계·rAF를 거는 자리는 표 그대로(파일마다 수)이고, setInterval·requestIdleCallback·무한 CSS 움직임은 읽기 덮개의 모름 꼴 막대 하나(519차)', () => {
    const seen: Record<string, { raf: number; timeout: number }> = {};
    let intervals = 0;
    let idle = 0;
    for (const f of srcFiles('src')) {
      for (const l of codeLines(f)) {
        const raf = l.match(/requestAnimationFrame\(/g)?.length ?? 0;
        const timeout = l.match(/\bsetTimeout\(/g)?.length ?? 0;
        if (raf || timeout) {
          const s = (seen[f] ??= { raf: 0, timeout: 0 });
          s.raf += raf;
          s.timeout += timeout;
        }
        if (/\bsetInterval\(/.test(l)) intervals++;
        if (/requestIdleCallback\(/.test(l)) idle++;
      }
    }
    const want = Object.fromEntries(Object.entries(ARMS).map(([f, v]) => [f, { raf: v.raf, timeout: v.timeout }]));
    // 519차: 읽기 덮개의 모름 꼴 막대 하나만(덮개는 읽는 동안만 보이고 숨으면 display: none이라 쉴 때 돌지 않음)
    const infinite = srcFiles('src', '.css').flatMap((f) => [...read(f).matchAll(/([^{}]+)\{[^{}]*\binfinite\b[^{}]*\}/g)].map((m) => `${f} ${m[1]!.trim()}`));
    expect({ seen, intervals, idle, infinite }).toEqual({ seen: want, intervals: 0, idle: 0, infinite: ['src/app/styles.css .progress .bar.unknown'] });
  });

  it('X1 줄: 재생 고리 프레임은 notifyPlayback(true) 하나, 그때 숨은 패널은 건너뛴다(끝·멈춤·찾아가기는 frame 아닌 부름 그대로)', () => {
    const app = read('src/app/app.ts');
    const tick = app.slice(app.indexOf('    const tick = (t: number) => {'), app.indexOf('    this.raf = requestAnimationFrame(tick);\n    this.notifyPlayback();'));
    expect({
      frameCalls: app.match(/this\.notifyPlayback\(true\);/g)?.length ?? 0,
      inTick: /this\.applyPlayback\(doc\);\n\s+this\.notifyPlayback\(true\);/.test(tick),
      doneCall: /if \(r\.done\) \{\n\s+this\.playing = false;\n\s+this\.notifyPlayback\(\);/.test(tick),
      skip: app.includes('  private notifyPlayback(frame = false): void {\n    if (!frame || !this.panel.el.hidden) this.panel.onPlayback();\n    this.refreshPlayStrip();\n  }'),
    }).toEqual({ frameCalls: 1, inTick: true, doneCall: true, skip: true });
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
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses):)/).slice(1);

/** progress.md 1B 실측(최근 Pages 빌드 40번): 가장 긴 빌드 68 s · 가운데 28 s · CDN 수명(cache-control max-age) 600 s — 질의 글로 피하지 못함 */
const PAGES_MAX_S = 68;
const PAGES_MEDIAN_S = 28;
const CDN_MAX_AGE_S = 600;

describe('300차 (B) 배포 뒤 실제 사이트 확인 — 워크플로 소스 글', () => {
  it('deploy 작업 맨 끝에 실제 주소 sw.js가 이 빌드의 판(CACHE 지문)을 내놓을 때까지 받는 단계 하나 — 간격·끝 시간은 실측으로, 끝내 안 보이면 요약 줄·::error로 실패, PR 워크플로 0', () => {
    const bad: string[] = [];
    const steps = stepsOf(jobsOf(read('.github/workflows/deploy.yml')).deploy ?? '');
    const live = steps.filter((s) => /\bcurl\b/.test(s));
    if (live.length !== 1) bad.push(`deploy 작업의 실제 사이트 받기 단계 ${live.length}개(하나여야)`);
    const s = live[0] ?? '';
    // 올리기·글꼴 남기기 뒤 맨 끝(실패해도 글꼴 캐시는 남는다)
    if (s && steps.indexOf(s) !== steps.length - 1) bad.push(`단계 자리 ${steps.indexOf(s)}/${steps.length - 1}(맨 끝이어야)`);
    for (const need of ['- name: Confirm the live site serves this build', 'dist/sw.js', 'site/metadata.json', "const CACHE = '$want';", '"$GITHUB_STEP_SUMMARY"', '::error', 'exit 1', '--max-time'])
      if (!s.includes(need)) bad.push(`그 단계에 「${need}」 없음`);
    // 찾는 판 이름은 빌드가 sw.js에 쓰는 그 줄(tools/sw-source.mjs — 미리 담는 파일 내용 지문)
    if (!read('tools/sw-source.mjs').includes("const CACHE = 'opencad-nc-${version}';")) bad.push('sw-source.mjs CACHE 줄이 바뀜');
    if (!s.includes('opencad-nc-[0-9a-f]')) bad.push('dist/sw.js에서 판 이름(opencad-nc-지문)을 읽어야');
    const every = Number(/\bsleep (\d+)\b/.exec(s)?.[1] ?? NaN);
    const limit = Number(/-ge (\d+)\b/.exec(s)?.[1] ?? NaN);
    const stepMin = Number(/^\s+timeout-minutes: (\d+)\s*$/m.exec(s)?.[1] ?? NaN);
    if (!(every >= 1 && every <= PAGES_MEDIAN_S / 5)) bad.push(`간격 ${every} s — 가운데 Pages 빌드(${PAGES_MEDIAN_S} s)의 1/5 이하여야(넘침이 작게)`);
    if (!(limit >= 2 * PAGES_MAX_S && limit >= CDN_MAX_AGE_S)) bad.push(`끝 ${limit} s — 실측 최대 × 2(${2 * PAGES_MAX_S} s)와 CDN 수명(${CDN_MAX_AGE_S} s) 이상이어야(옛 판 흔들림을 실패로 잡지 않게)`);
    if (!(stepMin * 60 > limit && stepMin <= 15)) bad.push(`단계 timeout-minutes ${stepMin} — 끝 시간보다 길고 작업 20분 안이어야`);
    // 확인만: 다른 동작(uses)·실패 때 단계·gh·권한·바깥 알림 0
    if (/\buses:|if: failure\(\)|\bgh |actions: read|permissions:|\bmail\b|\bissue\b/.test(s)) bad.push(`그 단계에 확인 밖 일: ${s.trim().split('\n')[0]}`);
    // PR 검사 시간 그대로: PR 워크플로에는 실제 사이트 받기 0
    for (const f of ['ci.yml', 'mobile-validation.yml']) if (/github\.io|metadata\.json|Confirm the live site/.test(read(`.github/workflows/${f}`))) bad.push(`${f}에 실제 사이트 받기(main 배포에만)`);
    expect(bad, `배포 뒤 실제 사이트 확인 어김 ${bad.length}`).toEqual([]);
  });
});
