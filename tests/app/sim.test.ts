// @vitest-environment jsdom
/**
 * 깎기 시뮬레이션 화면(app.ts·sim.ts): 켜고 끄기, 문서 장면 + 소재 그물, 재생 막대 따라가기, 깎기 탭(소재·공구 표·급속 경고),
 * 시뮬레이션하지 않는 프로그램 알림. 뷰어 코어(WebGL)는 가짜, 워커는 같은 실행기(SimRunner)를 같은 스레드에서 돌리는 가짜.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    scenes: { meshes: { id: string }[]; lines: unknown[]; bounds?: unknown }[] = [];
    keepView: boolean[] = [];
    /** 코어 0.11.0 setMesh처럼: 같은 id 자리에서 바꾼 새 장면 객체(장면 전체를 다시 주지 않았다) */
    current: FakeViewer['scenes'][number] | null = null;
    meshEdits: { id: string }[] = [];
    points = 0;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      this.canvas = document.createElement('canvas');
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return this.points;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: FakeViewer['scenes'][number], o: { keepView?: boolean } = {}): void {
      this.scenes.push(s);
      this.current = s;
      this.keepView.push(!!o.keepView);
      // 코어처럼 장면을 바꾸면 겉모습(고르기 불투명·지나갈 삼각형 포함)을 비운다
      this.pickOpaque = new Set();
      this.pickThrough = new Map();
    }
    /** 코어 0.24.0 setItemPickOpaque로 켠 그물(지금 장면에서) */
    pickOpaque = new Set<string>();
    /** 코어 0.27.0 setItemPickThrough로 준 그물별 삼각형 구간(지금 장면에서) */
    pickThrough = new Map<string, unknown>();
    /** 누르기 알림(단 차례대로) */
    picks: { cb: (p: unknown, e: object) => void; through: boolean; front: boolean }[] = [];
    onPick(cb: (p: unknown, e: object) => void, o?: { throughTranslucent?: boolean; front?: boolean }): () => void {
      this.picks.push({ cb, through: !!o?.throughTranslucent, front: !!o?.front });
      return () => {};
    }
    /** 누르기 한 번: 판 너머 알림에는 through(코어 0.26.0 front를 준 알림이면 사건의 front에 가장 앞 고르기), 나머지에는 front */
    click(front: unknown, through: unknown): void {
      const e = { clicks: 1, button: 0, pointerType: 'mouse' };
      for (const k of this.picks) k.cb(k.through ? through : front, k.front ? { ...e, front } : e);
    }
    setItemPickOpaque(id: string, on: boolean): void {
      if (on) this.pickOpaque.add(id);
      else this.pickOpaque.delete(id);
    }
    setItemPickThrough(id: string, ranges: unknown): void {
      if (ranges) this.pickThrough.set(id, ranges);
      else this.pickThrough.delete(id);
    }
    setMesh(m: { id: string }): boolean {
      const s = this.current;
      if (!s) return false;
      const meshes = s.meshes.slice();
      const k = meshes.findIndex((x) => x.id === m.id);
      if (k >= 0) meshes[k] = m;
      else meshes.push(m);
      this.current = { ...s, meshes };
      this.meshEdits.push(m);
      return true;
    }
    /** 코어 removeMesh처럼: 그 그물만 뺀 새 장면 객체 */
    removeMesh(id: string): boolean {
      const s = this.current;
      if (!s?.meshes.some((m) => m.id === id)) return false;
      this.current = { ...s, meshes: s.meshes.filter((m) => m.id !== id) };
      return true;
    }
    getCamera(): object {
      return { cam: 1 };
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

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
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
// 144차: 알림 상자(toast)는 그대로 띄우되 부른 글을 볼 수 있게 감싼다(mobile.test와 같은 꼴)
vi.mock('../../src/app/dom', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/app/dom')>();
  return { ...m, toast: vi.fn(m.toast) };
});

import { fitCamera, type CameraState } from 'opencad-viewer3d/camera';
import type { Box3 } from 'opencad-viewer3d/types';
import { catalogs, translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { mprOps } from '../../src/app/doc';
import { toast } from '../../src/app/dom';
import { installLocalization } from '../../src/app/i18n';
import { SIM_GROUP, composeSimScene, fullSceneCheaper, panelToolLabel, sumBytes } from '../../src/app/sim';
import { PANEL_SKIP_TEXT, panelOpSteps, panelStepTarget } from '../../src/sim/panel';
import type { SimRequest } from '../../src/sim/protocol';
import { SIM_BLOCK_TEXT } from '../../src/sim/setup';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useSimTimers } from './sim-timers';

// 254차·262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계(SimView refreshTimer)를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다 —
// 전에는 파일이 끝나 window가 사라진 뒤 남은 16 ms 시계가 돌아 「window is not defined」(254차 — 이 파일에 둔 정리를 262차에 공용 도우미 sim-timers.ts로 옮김)
useSimTimers();

/** 202차: 알림 상자에 부른 글 — 까닭까지 옮긴 오류는 원문을 든 조각 목록(mixSpan — 언어를 바꾸면 새 언어로 다시 옮김, dom.ts relangToasts)으로 온다 */
const toastText = (m: unknown): unknown => (Array.isArray(m) ? m.map((n) => (n instanceof Node ? n.textContent : n)).join('') : m);

/** 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에) */
class FakeWorker {
  static made = 0;
  /** 144차: 마지막에 만든 워커(onerror로 멈춤을 흉내 낸다) */
  static last: FakeWorker | null = null;
  /** 받은 처음 요청(벽 문턱 등) */
  static inits: Extract<SimRequest, { type: 'init' }>[] = [];
  /** 610차: 모든 면을 합치라는 요청 */
  static joins: Extract<SimRequest, { type: 'whole' }>[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  // 617차 검토: 끝낸 워커는 셈도 멈춘다. 답만 버리면 앞 시험의 셈이 같은 스레드에서 끝까지 돌아 뒤 시험의 시간을 먹는다(CI에서 8초를 넘김)
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  /** 254차: 만든 워커 모두(시험 끝에 끝낸다 — afterEach) */
  static all: FakeWorker[] = [];
  constructor() {
    FakeWorker.made++;
    FakeWorker.last = this;
    FakeWorker.all.push(this);
  }
  postMessage(msg: SimRequest): void {
    if (msg.type === 'init') FakeWorker.inits.push(msg);
    if (msg.type === 'whole') FakeWorker.joins.push(msg);
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root), root };
}
const open = (app: NcViewerApp, name: string, text: string): Promise<boolean> => app.openBuffer(name, new TextEncoder().encode(text).buffer as ArrayBuffer);
/** 658차: 시계를 세운다. 깎기는 시간을 보고 쉬며 그때마다 지금까지의 모양을 보내므로, 몇 번 보내는지가 기계의 빠르기에 달린다. 세우면 한 번에 끝까지 간다 */
const stopClock = (): void => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1);
  onTestFinished(() => clock.mockRestore());
};
/** 658차: 기다리는 한도는 넉넉히(참이 되면 바로 끝난다). 8초는 느린 기계에서 여러 면을 합치는 셈에 모자랐다 */
const until = async (ok: () => boolean, ms = 60_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
const settled = (): boolean => {
  const s = window.opencadApp!.state.sim;
  return !!s && s.on && s.shown && !s.computing && FakeViewer().scenes.length > 0 && FakeViewer().scene !== null && simMeshes().length > 0;
};
const FakeViewer = () => fake.FakeViewer.last!;
/** 판 600 × 400 × 19: 윗면 구멍·포켓, 옆면 구멍, 아랫면 구멍(UfluBohr) */
const PANEL_MPR = [
  '[H',
  'VERSION="4.0 Alpha"',
  '_BSX=600',
  '_BSY=400',
  '_BSZ=19',
  '',
  '<100 \\WerkStck\\',
  'LA="600"',
  'BR="400"',
  'DI="19"',
  '',
  '<102 \\BohrVert\\',
  'XA="100"',
  'YA="100"',
  'TI="10"',
  'DU="8"',
  '',
  '<112 \\Tasche\\',
  'XA="300"',
  'YA="200"',
  'LA="100"',
  'BR="50"',
  'TI="10"',
  '',
  '<103 \\BohrHoriz\\',
  'XA="0"',
  'YA="100"',
  'ZA="9.5"',
  'DU="8"',
  'TI="30"',
  'BM="XP"',
  '',
  '<131 \\UfluBohr\\',
  'XA="500"',
  'YA="300"',
  'TI="10"',
  'DU="15"',
  '!',
  '',
].join('\n');
/** "소재 깎기" 메뉴 항목(휴대폰 보기 설정, 넓은 화면 그리기 차례) */
const simItems = (root: HTMLElement): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>('.toolbar .menu button')].filter((b) => b.textContent === '소재 깎기');
const simMeshes = (): string[] => (FakeViewer().scenes[FakeViewer().scenes.length - 1]?.meshes ?? []).map((m) => m.id).filter((id) => id.startsWith('sim-'));
/**
 * 127차: 손가락 기기 안내 줄(coarse-only — 마우스 기기는 CSS가 감춘다)마다 [태그, 클래스, 바로 앞 칸의 풍선 글(title), 줄 글].
 * 상자 풀이가 title(마우스를 올려야 뜨는 풍선 글)뿐이라 휴대폰·태블릿에서 볼 수 없던 것을 그 상자 바로 밑 줄로도 둔다
 */
const coarseTips = (body: Element): (string | null)[][] =>
  [...body.querySelectorAll('.coarse-only')].map((e) => [e.tagName, e.className, e.previousElementSibling?.getAttribute('title') ?? null, e.textContent]);
/**
 * 128차: 공구 표 줄마다 출처 칸 [보이는 글(첫 글 마디), 풍선 글(title), 칸 안 손가락 기기 안내 줄 [태그, 클래스, 글] 또는 null].
 * 바꾼 공구의 원래 파일 지름(「파일 값 Ø…」)이 풍선 글뿐이라 휴대폰·태블릿에서 볼 수 없던 것을 칸 안 작은 줄로도 둔다(표라 칸 밑 줄 대신)
 */
const sourceCells = (root: HTMLElement): unknown[][] =>
  [...root.querySelectorAll<HTMLTableRowElement>('.panel-body table.sim-tools tbody tr')].map((tr) => {
    const td = tr.cells[tr.cells.length - 1]!;
    const n = td.querySelector('.coarse-only');
    return [td.firstChild?.textContent ?? null, td.getAttribute('title'), n ? [n.tagName, n.className, n.textContent] : null];
  });

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
});
afterEach(() => {
  // 254차: 시험이 끝난 뒤 시계를 남기지 않는다 — 깎기 워커(같은 스레드 실행기)의 알림을 끊는다(기다리는 장면 올리기 시계는 맨 위 useSimTimers — 262차 공용 도우미).
  // 전에는 파일이 끝나 window가 사라진 뒤 남은 16 ms 시계가 돌아 「window is not defined」(PR CI 시험 조각 — 시계 차례에 따라)
  for (const w of FakeWorker.all.splice(0)) w.terminate();
  vi.unstubAllGlobals();
});

describe('깎기 시뮬레이션 켜고 끄기', () => {
  it('켜면 문서 장면 + 소재 메시(조각·옆면·바닥)을 카메라를 지킨 채 올리고, 끄면 문서 장면으로', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    expect(api.state.sim).toBeNull();
    // 넓은 화면 "그리기" 메뉴와 휴대폰 "보기 설정" 메뉴의 "소재 깎기"(도구 막대는 넓히지 않는다)
    const items = simItems(root);
    expect(items.map((b) => b.closest('.menu-wrap')!.classList.contains('wide-only'))).toEqual([false, true]);
    expect(items.every((b) => !b.hidden && b.getAttribute('aria-checked') === 'false')).toBe(true);
    const btn = items[1]!;
    btn.click();
    await until(settled);
    const sc = FakeViewer().scenes[FakeViewer().scenes.length - 1]!;
    expect(FakeViewer().keepView[FakeViewer().keepView.length - 1]).toBe(true);
    expect(simMeshes()).toContain('sim-walls');
    expect(simMeshes()).toContain('sim-bottom');
    expect(simMeshes().filter((id) => id.startsWith('sim-tile-')).length).toBe(api.state.sim!.grid![0] > 1 ? Math.ceil((api.state.sim!.grid![0] - 1) / 64) * Math.ceil((api.state.sim!.grid![1] - 1) / 64) : 0);
    // 공구 경로는 그대로 함께
    expect(sc.lines.length).toBe(app.doc!.scene.lines.length);
    expect(items.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'true']);
    // 전체 경로 = 프로그램 끝까지
    expect(api.state.sim!.at).toEqual({ move: app.doc!.nc!.moves.count, frac: 0 });
    // 공구 경로 빼기
    await api.setSim(true, { paths: false });
    await until(() => FakeViewer().scenes[FakeViewer().scenes.length - 1]!.lines.length === 0);
    // 끄기
    await api.setSim(false);
    await until(() => simMeshes().length === 0);
    expect(FakeViewer().scenes[FakeViewer().scenes.length - 1]).toBe(app.doc!.scene);
    expect(btn.getAttribute('aria-checked')).toBe('false');
  });

  it('559차: 깎인 소재를 누른 뒤 깎기를 끄면 고른 것도 지운다(사라진 소재의 좌표가 상태 막대에 남지 않게) — 누른 것이 공구 경로면 그대로', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    const sel = (): string => root.querySelector('.st-sel')!.textContent!;
    const mesh = { kind: 'mesh', id: 'sim-top', index: -1, point: [1, 2, 0] };
    const move = { kind: 'line', id: 'nc-feed-1', index: 12, point: [1, 2, 0] };
    for (const [pick, on, off] of [
      [mesh, /^깎인 소재 · 1, 2, 0$/, /^$/],
      [move, /^줄 \d+ · .+ · 1, 2, 0$/, /^줄 \d+ · .+ · 1, 2, 0$/],
    ] as const) {
      await api.setSim(true);
      await until(settled);
      FakeViewer().click(pick, pick);
      expect(sel()).toMatch(on);
      await api.setSim(false);
      expect(sel()).toMatch(off);
      expect(app.doc!.pick?.id ?? null).toBe(pick === move ? move.id : null);
    }
  });

  it('재생 자리를 따라 깎고(되감으면 다시), 새 문서를 열면 그 문서로 다시 계산', async () => {
    const { app } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    await api.setSim(true);
    await until(settled);
    api.seek(9);
    await until(() => settled() && api.state.sim!.at!.move < app.doc!.nc!.moves.count);
    const at = api.state.sim!.at!;
    expect(at.move).toBeGreaterThan(0);
    // G-code는 벽 문턱을 주지 않는다(워커 기본 WALL_SLOPE)
    expect(FakeWorker.inits.at(-1)!.wallSlope).toBeUndefined();
    expect(api.state.sim!.stats!.rewinds).toBe(1);
    api.seek(null);
    await until(() => settled() && api.state.sim!.at!.move === app.doc!.nc!.moves.count);
    // 다른 문서
    await open(app, 'b.nc', 'G21 G90\nT1 M6 (T1 D=4. FLAT END MILL)\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG0 Z5\n');
    await until(() => settled() && api.state.sim!.at!.move === app.doc!.nc!.moves.count);
    expect(api.state.sim!.grid).not.toBeNull();
  });

  it('소재가 처음 다 모였을 때만 장면 전체를 올리고, 그 뒤 바뀐 조각은 메시 하나 바꾸기(setMesh)로 — 측정 중에도 기다리지 않는다', async () => {
    stopClock();
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    const v = FakeViewer();
    const before = v.scenes.length;
    await api.setSim(true);
    await until(settled);
    // 켜서 다 모인 뒤 장면 전체는 한 번(문서 장면 + 공구 경로 + 소재)
    expect(v.scenes.length).toBe(before + 1);
    expect(api.state.sim!.uploads.scenes).toBe(1);
    const edits0 = v.meshEdits.length;
    // 측정 점을 찍었어도(장면 전체를 바꾸면 지워진다) 되감기 결과는 바로 그물 하나씩
    v.points = 1;
    api.seek(9);
    await until(() => settled() && api.state.sim!.at!.move < app.doc!.nc!.moves.count && v.meshEdits.length > edits0);
    expect(v.scenes.length).toBe(before + 1);
    const edited = v.meshEdits.slice(edits0).map((m) => m.id);
    expect(edited.every((id) => /^sim-(tile-\d+-\d+|walls)$/.test(id))).toBe(true);
    expect(api.state.sim!.uploads.meshes).toBe(v.meshEdits.length);
    // 뷰어의 장면에는 워커가 마지막으로 보낸 그물이 있고, 공구 경로·다른 그물 차례는 그대로
    const cur = v.scene as { meshes: { id: string }[]; lines: unknown[] };
    const last = v.scenes[v.scenes.length - 1]!;
    expect(cur.meshes.map((m) => m.id)).toEqual(last.meshes.map((m) => m.id));
    expect(cur.lines).toBe(last.lines);
    const lastEdit = v.meshEdits[v.meshEdits.length - 1]!;
    expect(cur.meshes.find((m) => m.id === lastEdit.id)).toBe(lastEdit);
    // 측정 중에 색을 바꾸면(조각이 모두 바뀐다) 측정을 지키려고 그물만
    api.seek(null);
    await until(() => settled() && api.state.sim!.at!.move === app.doc!.nc!.moves.count);
    const e1 = v.meshEdits.length;
    await api.setSim(true, { color: 'stock' });
    await until(() => settled() && v.meshEdits.length > e1);
    expect(v.scenes.length).toBe(before + 1);
    v.points = 0;
    // 측정 중이 아니고 조각이 모두 바뀌면(같은 격자로 다시 계산 — 공구 바꾸기) 공구 경로가 작은 이 예제는 장면 전체가 싸다
    // (계산이 여러 번에 나뉘어 오면 그 뒤 조각은 그물만이거나, 많이 바뀌었으면 다시 장면 전체 — 기계 부하에 따라 횟수가 다르다)
    const count = app.doc!.nc!.moves.count;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('select[aria-label="T2 종류"]'));
    const t2 = root.querySelector<HTMLSelectElement>('select[aria-label="T2 종류"]')!;
    const n0 = v.scenes.length;
    t2.value = 'ball';
    t2.dispatchEvent(new Event('change'));
    await until(() => settled() && v.scenes.length > n0 && api.state.sim!.at!.move === count);
    expect(api.state.sim!.uploads.scenes).toBeGreaterThanOrEqual(1);
    // 해상도를 바꾸면 격자가 달라져(조각 id·크기가 다르다) 장면 전체
    const n1 = v.scenes.length;
    await api.setSim(true, { res: 256 });
    await until(() => settled() && v.scenes.length > n1 && api.state.sim!.at!.move === count);
    expect(api.state.sim!.uploads.scenes).toBeGreaterThanOrEqual(1);
    // 공구 경로 보이기를 바꾸면 장면 전체(선분 묶음이 빠진다)
    const n2 = v.scenes.length;
    await api.setSim(true, { paths: false });
    await until(() => v.scenes.length > n2);
    expect(v.scenes[v.scenes.length - 1]!.lines).toEqual([]);
    // 누가 장면을 바꿔 놓았으면(소재 그물이 없는 장면) 그물 하나 바꾸기 대신 장면 전체를 다시
    v.setScene(app.doc!.scene as unknown as InstanceType<typeof fake.FakeViewer>['scenes'][number], { keepView: true });
    const n = v.scenes.length;
    api.seek(3);
    await until(() => settled() && v.scenes.length > n && simMeshes().length > 0);
    expect(simMeshes()).toContain('sim-bottom');
  });
});

describe('깎기 탭', () => {
  it('소재 상자·해상도·공구 표(파일 값 → 바꾸면 기억), 바꾸면 다시 계산', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    let body = root.querySelector('.panel-body')!;
    // 165차: 맨 위 상자(소재 깎기 켜고 끄기)는 메뉴와 같은 이름
    expect(body.querySelector('label.group-item.opt .name')!.textContent).toBe('소재 깎기');
    // 129차: G-code는 재생 막대를 따라 깎으므로 끈 상태 줄은 그대로(판재만 판재 글)
    expect(body.querySelector('.sim-status')!.textContent).toBe('꺼져 있습니다 — 켜면 재생 막대를 따라 소재를 깎아 보입니다.');
    // 127차: 상자 풀이는 그 상자 바로 밑에 같은 글의 손가락 기기 안내 줄로도(풍선 글은 그대로). 풀이가 없는 「공구 경로도 보이기」는 줄 없음
    const simHint = '재생 막대를 따라 공구가 소재를 깎은 모양을 그립니다(앞으로 감기는 이어서, 되감기는 저장점에서 다시 계산).';
    // 322차(WCAG 3.3.5): T3 드릴의 끝 각 칸 풀이(칸 title — 단위·받는 범위)도 표 밑 손가락 기기 안내 줄로(표라 칸 밑 대신 표 밑 — 바로 앞은 표 칸이라 title 없음)
    const angleTip = '끝 꼭지각(도)입니다. 1~179 사이로, 드릴은 보통 118입니다.';
    expect(coarseTips(body)).toEqual([
      ['P', 'hint coarse-only', simHint, simHint],
      ['P', 'hint coarse-only', null, angleTip],
      ['P', 'hint coarse-only', null, '평평한 끝의 지름입니다. 지름과 같은 단위로, 빈칸이나 0이면 뾰족한 날입니다.'],
    ]);
    expect(body.querySelector<HTMLInputElement>('input[aria-label="T3 끝 각(도)"]')!.title).toBe(angleTip);
    // 공구 표: 주석의 지름·이름(T3 DRILL은 드릴)
    const kinds = [...body.querySelectorAll<HTMLSelectElement>('table.sim-tools select')].map((s) => s.value);
    expect(kinds).toEqual(['flat', 'flat', 'drill']);
    const dias = [...body.querySelectorAll<HTMLInputElement>('table.sim-tools input[aria-label$=" 지름"]:not([aria-label$="끝 지름"])')].map((i) => Number(i.value));
    expect(dias).toEqual([10, 6, 8]);
    // 켜기(탭의 상자)
    const on = [...body.querySelectorAll<HTMLInputElement>('input[type=checkbox]')][0]!;
    on.click();
    await until(settled);
    body = root.querySelector('.panel-body')!;
    expect(body.querySelector('.sim-status')!.textContent).toContain('전체 프로그램을 깎았습니다');
    // 119차: 소재 범위 칸은 음수(원점 아래·왼쪽)를 쳐 넣으므로 소수 자판(inputmode="decimal" — 음수 기호를 약속하지 않음)을 두지 않는다.
    // 0보다 큰 값만 쓰는 공구 표 칸(지름·끝 각)은 소수 자판 그대로
    const stock = ['X 범위', 'Y 범위', 'Z 범위(바닥 ~ 윗면)'].flatMap((k) => [`${k} — 최소`, `${k} — 최대`]);
    // (이름의 「~」는 jsdom 선택자가 따옴표 안에서도 잇는 기호로 읽어 속성 선택자 대신 이름으로 찾는다)
    const byLabel = (l: string): HTMLInputElement | undefined => [...body.querySelectorAll<HTMLInputElement>('input')].find((i) => i.getAttribute('aria-label') === l);
    expect(stock.map((l) => byLabel(l)).map((i) => [i?.type, i?.getAttribute('inputmode')])).toEqual(stock.map(() => ['number', null]));
    expect([...body.querySelectorAll<HTMLInputElement>('table.sim-tools input')].map((i) => [i.getAttribute('aria-label'), i.getAttribute('inputmode')])).toEqual([
      ['T1 지름', 'decimal'],
      ['T1 날 수', 'numeric'],
      ['T2 지름', 'decimal'],
      ['T2 날 수', 'numeric'],
      ['T3 지름', 'decimal'],
      ['T3 끝 각(도)', 'decimal'],
      ['T3 끝 지름', 'decimal'],
      ['T3 날 수', 'numeric'],
    ]);
    // 소재 X 최대 바꾸기 → 다시 계산, "직접 정함"
    const xmax = body.querySelector<HTMLInputElement>('input[aria-label="X 범위 — 최대"]')!;
    xmax.value = '90';
    xmax.dispatchEvent(new Event('change'));
    await until(settled);
    expect(root.querySelector('.panel-body')!.textContent).toContain('직접 정함');
    // T2를 볼 엔드밀로 → 기억, 출처 "사용자 값"
    const t2 = root.querySelector<HTMLSelectElement>('select[aria-label="T2 종류"]')!;
    t2.value = 'ball';
    t2.dispatchEvent(new Event('change'));
    await until(settled);
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 2: { kind: 'ball' } });
    expect(root.querySelector('table.sim-tools tbody tr:nth-child(2)')!.textContent).toContain('사용자 값');
    // 128차: 바꾼 공구(T2 — 주석 D=6)의 원래 파일 지름은 풍선 글과 같은 글의 손가락 기기 안내 줄로 출처 칸 안에도. 파일 값 그대로인 T1·T3은 풍선 글·줄 없음
    expect(sourceCells(root)).toEqual([
      ['파일 값', null, null],
      ['사용자 값', '파일 값 Ø6', ['P', 'hint coarse-only', '파일 값 Ø6']],
      ['파일 값', null, null],
    ]);
  });

  it('650차: 모따기 공구의 끝 각과 끝 지름을 주석에서 읽고, 넣은 끝 지름이 파일과 다르면 넣은 것을 쓴다고 말한다. 지우면 파일의 것으로 돌아간다. 657차: 나사 밀이 있으면 산이 보이지 않는다고 말한다. 658차: T홈 커터의 머리도', async () => {
    const { app, root } = makeApp();
    await open(app, 'vee.nc', ['G21 G90 G17', 'T5 M6 (T5 D10 CHAMFER MILL TIP=60 FLAT=2)', 'G0 X0 Y0 Z5', 'G1 Z-1 F300', 'G1 X40', 'G0 Z5', 'T8 M6 (T8 D8 THREAD MILL M10X1.5)', 'G0 X20 Y20', 'G1 Z-1 F300', 'G0 Z5', 'T9 M6 (T9 D21 T SLOT CUTTER)', 'G0 X60 Y20', 'G1 Z-1 F300', 'G0 Z5', 'M30'].join('\n'));
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body table.sim-tools'));
    expect([...root.querySelectorAll('.panel-body .sim-block')].map((e) => e.textContent!.slice(0, 25))).toEqual(['나사 밀 T8: 나사의 산은 보이지 않습니다.', expect.stringMatching(/^밑이 넓은 홈의 커터 T9: T홈의 머리와/)]);
    const tip = (): HTMLInputElement => root.querySelector<HTMLInputElement>('input[aria-label="T5 끝 지름"]')!;
    const put = (v: string): [string, string | null, string] => {
      const el = tip();
      el.value = v;
      el.dispatchEvent(new Event('change'));
      return [tip().value, tip().getAttribute('aria-invalid'), root.querySelector('table.sim-tools tbody tr')!.lastElementChild!.textContent!];
    };
    expect([root.querySelector<HTMLInputElement>('input[aria-label="T5 끝 각(도)"]')!.value, tip().value]).toEqual(['60', '2']);
    expect([put('0.5'), JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!), put('0'), put('11').slice(0, 2), put('')]).toEqual([
      ['0.5', null, '사용자 값파일 값 Ø10파일에 적힌 끝 지름 2 대신 넣은 0.5(으)로 깎습니다.'],
      { 5: { tip: 0.5 } },
      ['0', null, '사용자 값파일 값 Ø10파일에 적힌 끝 지름 2 대신 넣은 0(으)로 깎습니다.'],
      ['11', 'true'],
      ['2', null, '파일 값'],
    ]);
  });

  it('563차: 인치 문서의 격자 칸은 다른 인치 길이처럼 소수 넷째 자리(고치기 전 셋째 자리로 뭉개 「0.002 in」)', async () => {
    const { app, root } = makeApp();
    await open(app, 'inch.nc', ['G20 G90 G17', 'T1 M6 (D=0.25)', 'G0 X0 Y0 Z0.2', 'G1 Z-0.04 F12', 'G1 X2', 'G1 Y1', 'G0 Z0.2', 'M30'].join('\n'));
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    await api.setSim(true);
    await until(settled);
    const row = [...root.querySelectorAll('.panel-body .prop-row')].find((r) => r.querySelector('.k')?.textContent === '격자')!;
    expect(row.querySelector('.v')!.textContent).toMatch(/칸 0\.\d{4} in$/);
  });

  it('547차: 고른 해상도가 격자 마디 한도(220만)를 넘어 칸을 줄이면 「격자」 줄 밑에 까닭과 실제 긴 변 칸 수 — 줄이지 않은 해상도·자동은 글 없음', async () => {
    const { app, root } = makeApp();
    // 정사각에 가까운 소재(절삭 범위 0~40 + 공구 반지름·여유)
    await open(app, 'square.nc', ['G21 G90 G17', 'T1 M6 (D=6)', 'G0 X0 Y0 Z5', 'G1 Z-1 F300', 'G1 X40', 'G1 Y40', 'G1 X0', 'G1 Y0', 'G0 Z5', 'M30'].join('\n'));
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    const cutHint = (): string[] => [...root.querySelectorAll('.panel-body p.hint')].map((p) => p.textContent!).filter((t) => t.includes('격자 마디 한도'));
    const res = (): HTMLSelectElement => root.querySelector<HTMLSelectElement>('select[aria-label="해상도(긴 변 칸)"]')!;
    // 자동(넓은 화면 1024칸 이하): 줄이지 않음
    await api.setSim(true);
    await until(settled);
    expect(cutHint()).toEqual([]);
    // 2048칸을 고르면 마디가 한도를 넘어 칸을 키운다(정사각 소재 1,482 × 1,482칸 — 548차: 한도 안 가장 큰 칸 수, 전에는 1.1배씩 키워 1,399칸) — 고른 값은 그대로 2048
    const longSide = (): number => Math.max(...api.state.sim!.grid!) - 1;
    const auto = longSide();
    res().value = '2048';
    res().dispatchEvent(new Event('change'));
    await until(() => settled() && longSide() !== auto, 60_000);
    const [nx, ny] = api.state.sim!.grid!;
    expect(nx * ny).toBeLessThanOrEqual(2_200_000);
    const long = Math.max(nx, ny) - 1;
    expect(long).toBe(1482);
    expect(res().value).toBe('2048');
    const text = '해상도 2,048칸은 격자 마디 한도(2,200,000개 — 메모리)를 넘어 긴 변을 1,482칸으로 계산합니다.';
    expect(cutHint()).toEqual([text]);
    // 그 힌트는 「격자」 줄 바로 밑
    const hint = [...root.querySelectorAll('.panel-body p.hint')].find((p) => p.textContent === text)!;
    expect(hint.previousElementSibling!.querySelector('.k')!.textContent).toBe('격자');
    expect(hint.previousElementSibling!.textContent).toContain('1,482 × 1,482칸');
    // 1024칸: 한도 안 — 글 없음
    res().value = '1024';
    res().dispatchEvent(new Event('change'));
    await until(() => settled() && longSide() === 1024);
    expect(cutHint()).toEqual([]);
    // 네 언어
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) expect(translate(text, lang), lang).not.toMatch(/[가-힣]/);
    expect(translate(text, 'en')).toBe('Resolution 2,048 cells exceeds the grid node limit (2,200,000 — memory); the long side is computed with 1,482 cells.');
  }, 90_000);

  it('121차: 키보드로 바꾼 상자·숫자 칸·고르기·버튼 때문에 깎기 탭을 다시 그려도 초점은 새로 그린 같은 칸에(막혔으면 같은 묶음의 앞 칸, 탭 밖 초점은 그대로)', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    const body = (): Element => root.querySelector('.panel-body')!;
    // (이름의 「~」는 jsdom 선택자가 따옴표 안에서도 잇는 기호로 읽어 속성 선택자 대신 이름으로 찾는다)
    const ctl = <T extends HTMLElement>(label: string): T => [...body().querySelectorAll<T>('input, select')].find((el) => el.getAttribute('aria-label') === label)!;
    const button = (text: string): HTMLButtonElement => [...body().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)!;
    // 상자(Space — click·change): 켜면 그 자리에서 탭을 다시 그린다 — 떼어진 상자에 있던 초점은 새 상자로(남기면 HTML focus fixup이 문서로 옮긴다)
    const on = body().querySelector<HTMLInputElement>('input[type=checkbox]')!;
    on.focus();
    on.click();
    const on2 = body().querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(on2).not.toBe(on);
    expect(on2.checked).toBe(true);
    expect(document.activeElement).toBe(on2);
    await until(settled);
    // 숫자 칸(화살표·Enter — change)
    const xmax = ctl<HTMLInputElement>('X 범위 — 최대');
    xmax.focus();
    xmax.value = '90';
    xmax.dispatchEvent(new Event('change'));
    expect(ctl('X 범위 — 최대')).not.toBe(xmax);
    expect(document.activeElement).toBe(ctl('X 범위 — 최대'));
    expect(ctl<HTMLInputElement>('X 범위 — 최대').value).toBe('90');
    expect(button('자동으로').disabled).toBe(false);
    await until(settled);
    // 자동으로: 다시 그린 버튼이 막힌다 → 같은 묶음(소재)의 앞 칸
    const reset = button('자동으로');
    reset.focus();
    reset.click();
    expect(button('자동으로').disabled).toBe(true);
    expect(document.activeElement).toBe(ctl('Z 범위(바닥 ~ 윗면) — 최대'));
    await until(settled);
    // 고르기(화살표 — change)
    const color = ctl<HTMLSelectElement>('색');
    color.focus();
    color.value = 'stock';
    color.dispatchEvent(new Event('change'));
    expect(ctl('색')).not.toBe(color);
    expect(ctl<HTMLSelectElement>('색').value).toBe('stock');
    expect(document.activeElement).toBe(ctl('색'));
    // 공구 표 고르기 → 기억(다시 계산) — 기억 지우기가 열린다
    const t2 = ctl<HTMLSelectElement>('T2 종류');
    t2.focus();
    t2.value = 'ball';
    t2.dispatchEvent(new Event('change'));
    expect(document.activeElement).toBe(ctl('T2 종류'));
    expect(ctl<HTMLSelectElement>('T2 종류').value).toBe('ball');
    expect(button('기억 지우기').disabled).toBe(false);
    await until(settled);
    // 기억 지우기: 다시 그린 버튼이 막힌다 → 같은 묶음(공구)의 앞 칸 — 표의 마지막 칸(619차부터 T3의 날 수)
    const forget = button('기억 지우기');
    forget.focus();
    forget.click();
    expect(button('기억 지우기').disabled).toBe(true);
    expect(ctl<HTMLSelectElement>('T2 종류').value).toBe('flat');
    expect(document.activeElement).toBe(ctl('T3 날 수'));
    await until(settled);
    // 초점이 탭 밖이면 다시 그려도 그대로
    const out = document.body.appendChild(document.createElement('button'));
    out.focus();
    await api.setSim(true, { color: 'depth' });
    expect(ctl<HTMLSelectElement>('색').value).toBe('depth');
    expect(document.activeElement).toBe(out);
    await until(settled);
  });

  it('196차: 계산 결과(급속 목록)·계산 오류로 깎기 탭을 다시 그려도 숫자 칸에 쳐 넣고 아직 바꾸지 않은 글은 새로 그린 같은 칸에 남고(모델에 넣지 않음), Enter·다른 칸으로 옮길 때 한 번 건다', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    const body = (): Element => root.querySelector('.panel-body')!;
    // (이름의 「~」는 jsdom 선택자가 따옴표 안에서도 잇는 기호로 읽어 속성 선택자 대신 이름으로 찾는다)
    const ctl = (label: string): HTMLInputElement => [...body().querySelectorAll<HTMLInputElement>('input')].find((el) => el.getAttribute('aria-label') === label)!;
    const auto = (): boolean => [...body().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '자동으로')!.disabled;
    /** 칸에 초점을 두고 글을 친다(change 없음 — 아직 바꾸지 않은 글) */
    const type = (label: string, v: string): HTMLInputElement => {
      const el = ctl(label);
      el.focus();
      el.value = v;
      return el;
    };
    /** [친 칸이 아닌 새 칸인지, 초점이 그 새 칸인지, 글, aria-invalid, 새 계산 요청 수, 자동으로 막힘] */
    const look = (label: string, typed: HTMLInputElement, inits: number): unknown[] => [
      ctl(label) !== typed,
      document.activeElement === ctl(label),
      ctl(label).value,
      ctl(label).getAttribute('aria-invalid'),
      FakeWorker.inits.length - inits,
      auto(),
    ];
    /** 계산 워커가 멈춤(앱 쪽 까닭 — 144차 꼴) */
    const stop = (): void => (FakeWorker.last!.onerror as (e: object) => void)({ message: '', preventDefault: () => {} });
    const enter = (el: HTMLInputElement): boolean => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    // (1) 켜면(상자 — 사용자 change, 그 자리에서 다시 그림) 계산을 시작하고, 첫 결과가 오면(급속 목록 열쇠가 비었다 채워짐) 탭을 다시 그린다 — 그 사이 X 최대에 친 글
    body().querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    let inits = FakeWorker.inits.length;
    expect(ctl('X 범위 — 최대').value).not.toBe('123.25');
    let typed = type('X 범위 — 최대', '123.25');
    await until(settled);
    expect(look('X 범위 — 최대', typed, inits)).toEqual([true, true, '123.25', null, 0, true]);
    // Enter로 끝내면(스크립트가 넣은 글이라 브라우저 change가 없다 — jsdom도 내지 않음) 한 번 건다: 다시 계산, 직접 정함, 초점은 새 칸
    enter(ctl('X 범위 — 최대'));
    await until(() => FakeWorker.inits.length > inits);
    await until(settled);
    expect([FakeWorker.inits.length - inits, ctl('X 범위 — 최대').value, document.activeElement === ctl('X 범위 — 최대'), auto(), body().textContent!.includes('직접 정함')]).toEqual([1, '123.25', true, false, true]);

    // (2) 계산 오류(워커가 멈춤)로 다시 그려도 Y 최소에 친 글은 남고, 다른 칸으로 옮기면(blur) 한 번 건다 — 초점은 옮겨 간 칸(새로 그린 Y 최대)
    inits = FakeWorker.inits.length;
    expect(ctl('Y 범위 — 최소').value).not.toBe('-33.5');
    typed = type('Y 범위 — 최소', '-33.5');
    stop();
    expect(look('Y 범위 — 최소', typed, inits)).toEqual([true, true, '-33.5', null, 0, false]);
    ctl('Y 범위 — 최대').focus();
    await until(() => FakeWorker.inits.length > inits);
    expect([FakeWorker.inits.length - inits, ctl('Y 범위 — 최소').value, document.activeElement === ctl('Y 범위 — 최대')]).toEqual([1, '-33.5', true]);
    await until(settled);

    // (3) 받지 않은 값(169차 — 걸지 않고 aria-invalid)도 표시와 함께 남고, 같은 칸에서 더 고친 글도 남으며, 끝낼 때 브라우저 change도 오면(사용자가 고친 글) 한 번만 건다
    inits = FakeWorker.inits.length;
    typed = type('T1 지름', '0');
    typed.dispatchEvent(new Event('change'));
    expect([typed.getAttribute('aria-invalid'), ctl('T1 지름') === typed]).toEqual(['true', true]);
    stop();
    expect(look('T1 지름', typed, inits)).toEqual([true, true, '0', 'true', 0, false]);
    typed = ctl('T1 지름');
    typed.value = '12';
    // 327차: 앞 stop()이 끝낸 워커의 둘째 오류 사건은 버린다(sim.ts onerror — client.ts 꼴, race327 ⑦) — 다시 그리지 않아 친 글은 같은 칸에 그대로
    stop();
    expect(look('T1 지름', typed, inits)).toEqual([false, true, '12', 'true', 0, false]);
    enter(ctl('T1 지름'));
    ctl('T1 지름').dispatchEvent(new Event('change'));
    await until(settled);
    expect([
      FakeWorker.inits.length - inits,
      ctl('T1 지름').value,
      ctl('T1 지름').hasAttribute('aria-invalid'),
      document.activeElement === ctl('T1 지름'),
      JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!),
    ]).toEqual([1, '12', false, true, { 1: { diameter: 12 } }]);

    // (4) 브라우저가 읽지 못한 글(badInput — 값이 빈 글)은 되살릴 수 없어 121차 그대로(새 칸은 모델 값, 초점만)
    inits = FakeWorker.inits.length;
    const z0 = ctl('Z 범위(바닥 ~ 윗면) — 최소').value;
    typed = type('Z 범위(바닥 ~ 윗면) — 최소', '');
    Object.defineProperty(typed, 'validity', { configurable: true, value: { badInput: true } });
    stop();
    expect(look('Z 범위(바닥 ~ 윗면) — 최소', typed, inits)).toEqual([true, true, z0, null, 0, false]);
  });

  // 231차(WCAG 4.1.3): 꺼짐·진행·끝 글은 aria-live=off — polite였을 때 진행 글은 워커 결과·재생 따라가기마다 바뀌어 잦게 읽혔고 끝 글은 .sim-live(197차)와 같은 글로 두 칸이 함께 읽혔다
  it('135차:계산하지 못한 오류(소재 상자가 올바르지 않음)는 다시 그린 깎기 탭 상태 글이 role=alert(새로 붙어도 화면 읽기가 읽음), 꺼짐·진행·끝 글은 aria-live=off(231차 — 끝 글은 .sim-live 한 칸에만)', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    // 상태 글 칸 [글, role, aria-live](탭을 다시 그리면 새 칸이라 그때마다 다시 찾는다)
    const status = (): (string | null)[] => {
      const el = root.querySelector('.panel-body .sim-status')!;
      return [el.textContent, el.getAttribute('role'), el.getAttribute('aria-live')];
    };
    const ctl = <T extends HTMLElement>(label: string): T => [...root.querySelectorAll<T>('.panel-body input, .panel-body select')].find((el) => el.getAttribute('aria-label') === label)!;
    const off = '꺼져 있습니다 — 켜면 재생 막대를 따라 소재를 깎아 보입니다.';
    const bad = '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
    expect(status()).toEqual([off, null, 'off']);
    await api.setSim(true);
    await until(settled);
    expect(status()).toEqual([expect.stringContaining('전체 프로그램을 깎았습니다'), null, 'off']);
    // 231차: 끝 글이 든 알림 칸(shortcuts.ts LIVE 꼴 — off는 뺌)은 깎기 계산 알림 하나뿐(전에는 탭 상태 글 칸도)
    const heard = (t: string): string[] => [...root.querySelectorAll('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"]')].filter((r) => r.textContent?.includes(t)).map((r) => r.className);
    expect(heard('전체 프로그램을 깎았습니다')).toEqual(['sim-live']);
    // 소재 X 최대를 최소보다 작게: 계산하지 않고 오류 — 탭을 다시 그린 새 칸의 처음 글이라 polite면 읽지 않는다
    const xmax = ctl<HTMLInputElement>('X 범위 — 최대');
    xmax.value = '-1000';
    xmax.dispatchEvent(new Event('change'));
    expect(status()).toEqual([bad, 'alert', null]);
    // 오류인 채 다른 칸을 바꿔 다시 그려도(다시 계산 없음) 오류 글은 alert — 221차: 오류를 낸 동작과 같은 차례(기다림 없이 이어 바꿈)라 새로 난 오류의 alert 그대로.
    // 다음 차례부터 앱이 같은 탭을 다시 그린 같은 글은 role 없이(아래 221차 시험)
    const color = ctl<HTMLSelectElement>('색');
    color.value = 'stock';
    color.dispatchEvent(new Event('change'));
    expect(status()).toEqual([bad, 'alert', null]);
    // 끄면 꺼짐 글(231차 off — 누른 상자의 상태), 다시 켜면 소재 상자가 그대로라 또 오류(alert)
    const on = (): HTMLInputElement => root.querySelector<HTMLInputElement>('.panel-body input[type=checkbox]')!;
    on().click();
    expect(status()).toEqual([off, null, 'off']);
    on().click();
    expect(status()).toEqual([bad, 'alert', null]);
    // 자동으로: 다시 계산 — 진행 글과 끝 글은 aria-live=off(231차 — 시작·끝은 .sim-live)
    [...root.querySelectorAll<HTMLButtonElement>('.panel-body button')].find((b) => b.textContent === '자동으로')!.click();
    expect(status().slice(1)).toEqual([null, 'off']);
    await until(settled);
    expect(status()).toEqual([expect.stringContaining('전체 프로그램을 깎았습니다'), null, 'off']);
  });

  /**
   * 221차(WCAG 4.1.3 — 220차 탭 몸통 실패 글과 같은 꼴): 135차 오류 글 칸(role=alert)은 탭을 그릴 때마다 새로 만들어져, 오류가 남은 채 앱이 같은 탭을 다시 그리면
   * (같은 탭 다시 보이기·언어 바꿈·패널 refresh·오류와 상관없는 칸 바꿈 — panel.ts render) 같은 글이 새 alert 마디로 붙어 사용자가 아무것도 누르지 않았는데 거듭 읽혔다.
   * 새로 난 오류(그 동작 안의 그리기까지)·같은 오류를 또 낸 사용자 동작·탭을 바꿔 처음 보인 오류는 alert, 같은 탭의 같은 글을 앱이 다시 그린 것은 role 없이(aria-live=polite) 같은 글
   * 231차: role 없는 칸은 aria-live=off(진행 %·재생 따라가기마다 바뀌는 글·.sim-live와 같은 끝 글 — sim.ts statusLive)
   */
  it('221차: 깎기 탭 오류 글은 새로 난 오류·또 틀린 소재 상자·탭을 바꿔 처음 보인 오류만 alert, 앱이 같은 탭을 다시 그린 같은 글은 새 alert 마디 0', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    const body = root.querySelector<HTMLElement>('.panel-body')!;
    // 몸통에 새로 붙은 alert 마디(붙은 마디와 그 안 — 220차 loadfail211 꼴). 셈은 그 자리에서 쌓인 기록까지(takeRecords)
    let alerts = 0;
    const add = (rs: MutationRecord[]): void => {
      for (const r of rs) for (const n of r.addedNodes) if (n instanceof Element) alerts += Number(n.matches('[role="alert"]')) + n.querySelectorAll('[role="alert"]').length;
    };
    const mo = new MutationObserver(add);
    mo.observe(body, { childList: true, subtree: true });
    const seen = (): number => (add(mo.takeRecords()), alerts);
    // 상태 글 칸 [글, role, aria-live]과 오류 원문 열쇠(data-fail — panel.ts render가 같은 탭일 때 적어 넘긴다)
    const status = (): (string | null)[] => {
      const el = body.querySelector('.sim-status')!;
      return [el.textContent, el.getAttribute('role'), el.getAttribute('aria-live')];
    };
    const failKey = (): string | null => body.querySelector('.sim-status')!.getAttribute('data-fail');
    const ctl = <T extends HTMLElement>(label: string): T => [...body.querySelectorAll<T>('input, select')].find((el) => el.getAttribute('aria-label') === label)!;
    const bad = '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
    try {
      await api.setSim(true);
      await until(settled);
      const base = seen();
      // 새로 난 오류(소재 X 최대 < 최소): 같은 동작 안의 두 그리기(start 오류 → setOptions 끝) 모두 alert — 마지막 마디가 alert
      const x1 = ctl<HTMLInputElement>('X 범위 — 최대');
      x1.value = '-1000';
      x1.dispatchEvent(new Event('change'));
      expect([seen() - base, ...status()]).toEqual([2, bad, 'alert', null]);
      // 다음 차례(마이크로태스크만 비움 — 이벤트 고리를 넘기지 않는다): 앱이 같은 탭을 다시 그림 — 같은 탭 다시 보이기·언어 바꿈·패널 refresh·다른 칸(색 — 다시 계산 없음)
      await Promise.resolve();
      api.setPanelTab('sim');
      root.dispatchEvent(new CustomEvent('languagechange', { detail: 'ko' }));
      app.panel.refresh();
      ctl<HTMLSelectElement>('색').value = 'stock';
      ctl<HTMLSelectElement>('색').dispatchEvent(new Event('change'));
      expect([seen() - base, ...status(), failKey()]).toEqual([2, bad, null, 'off', bad]);
      // 같은 오류를 또 낸 사용자 동작(소재 상자를 또 틀리게 — start가 같은 글을 다시 냄): alert
      await Promise.resolve();
      const x2 = ctl<HTMLInputElement>('X 범위 — 최대');
      x2.value = '-2000';
      x2.dispatchEvent(new Event('change'));
      expect([seen() - base, ...status()]).toEqual([4, bad, 'alert', null]);
      // 다른 탭(코드)에 갔다 돌아오면(탭을 바꿔 처음 보인 오류) alert 하나, 다음 차례에 같은 탭을 다시 보이면 role 없음
      await Promise.resolve();
      api.setPanelTab('code');
      api.setPanelTab('sim');
      expect([seen() - base, ...status()]).toEqual([5, bad, 'alert', null]);
      await Promise.resolve();
      api.setPanelTab('sim');
      expect([seen() - base, ...status(), failKey()]).toEqual([5, bad, null, 'off', bad]);
      // 자동으로: 다시 계산 — 진행·끝 글은 aria-live=off(231차), 오류 원문 열쇠 없음
      [...body.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '자동으로')!.click();
      await until(settled);
      expect([...status(), failKey()]).toEqual([expect.stringContaining('전체 프로그램을 깎았습니다'), null, 'off', null]);
      expect(seen() - base).toBe(5);
    } finally {
      mo.disconnect();
    }
  });

  /**
   * 144차: 계산하지 못한 오류(워커 멈춤 등)는 깎기 탭 상태 글 칸에만 쓰여, 패널을 닫았거나(휴대폰은 처음부터 — 메뉴 「소재 깎기」로 켜고 재생 띠로 재생)
   * 다른 탭을 보고 있으면 닫힌 패널 안 칸·그리지 않은 탭으로 가 보이지도 읽히지도 않았다(진행 칩은 멈추며 거두고 장면은 문서 장면으로).
   * 그때는 시뮬레이션을 불러오지 못한 오류(app.ts setSim)와 같은 알림 상자(오류 — role=alert)로 같은 글을, 깎기 탭이 보이면 탭 글(135차 alert)만
   */
  it('144차: 계산하지 못한 오류는 깎기 탭 상태 글이 보이지 않으면(패널 닫힘·다른 탭) 알림 상자(오류)로도, 탭이 보이면 탭 글만', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    const ERR = '시뮬레이션을 계산하지 못했습니다: 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
    // 그 오류 글로 부른 알림 상자 [글, 종류]
    const said = (): unknown[][] => vi.mocked(toast).mock.calls.filter(([m]) => toastText(m) === ERR).map(([m, k]) => [toastText(m), k]);
    // 깎기 탭 상태 글 칸 [글, role, 숨은 조상(닫힌 패널) 안인지] — 칸이 없으면 null
    const status = (): unknown[] | null => {
      const el = root.querySelector('.panel-body .sim-status');
      return el ? [el.textContent, el.getAttribute('role'), !!el.closest('[hidden]')] : null;
    };
    // 다 깎은 뒤 워커가 멈춤(글 없는 ErrorEvent — 메모리가 모자람 등)
    const crash = async (): Promise<void> => {
      await until(settled);
      (FakeWorker.last!.onerror as (e: object) => void)({ message: '', preventDefault: () => {} });
    };
    vi.mocked(toast).mockClear();
    // ① 깎기 탭을 지금 탭으로 두고 패널을 닫은 채 켬: 칸은 닫힌 패널 안 — 알림 상자로
    api.setPanelTab('sim');
    api.togglePanel(false);
    await api.setSim(true);
    await crash();
    expect(status()).toEqual([ERR, 'alert', true]);
    expect(said()).toEqual([[ERR, 'error']]);
    // ② 패널을 열고 코드 탭: 칸을 그리지 않음 — 알림 상자로
    api.togglePanel(true);
    api.setPanelTab('code');
    await api.setSim(false);
    await api.setSim(true);
    await crash();
    expect(status()).toBeNull();
    expect(said()).toEqual([
      [ERR, 'error'],
      [ERR, 'error'],
    ]);
    // ③ 깎기 탭이 보이면 탭 글(alert)만 — 알림 상자는 더 부르지 않는다
    api.setPanelTab('sim');
    await api.setSim(false);
    await api.setSim(true);
    await crash();
    expect(status()).toEqual([ERR, 'alert', false]);
    expect(said()).toHaveLength(2);
  });

  /**
   * 146차: 깎기 워커를 만들지 못하면(`new Worker`가 던짐 — 해석 워커는 이미 있는데 깎기 워커 만들기만 던질 때) start가 브라우저 글만 오류로 넣고 돌아가
   * 앞머리 「시뮬레이션을 계산하지 못했습니다: 」가 없고, 탭이 보이지 않으면(패널 닫힘·다른 탭) 알림 상자도 없어 켜도 아무 일 없는 것처럼 보였다(격자는 반쯤 정한 채).
   * 다른 계산 오류처럼 fail로 — 앞머리 붙은 글, 계산 상태 비움, 탭이 보이지 않으면 알림 상자(144차 showError)
   */
  it('146차: 깎기 워커를 만들지 못하면 다른 계산 오류처럼 앞머리 붙은 글로 탭에 그리고, 탭이 보이지 않으면 알림 상자(오류)로도 — 계산 상태는 비움', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    // 브라우저가 던지는 글(흉내 — 사전 밖이라 다른 언어 화면에서도 원문 그대로)
    const WHY = 'Module scripts are not supported on DedicatedWorker yet.';
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new TypeError(WHY);
        }
      },
    );
    const ERR = `시뮬레이션을 계산하지 못했습니다: ${WHY}`;
    // 그 오류 글로 부른 알림 상자 [글, 종류]
    const said = (): unknown[][] => vi.mocked(toast).mock.calls.filter(([m]) => toastText(m) === ERR).map(([m, k]) => [toastText(m), k]);
    // 깎기 탭 상태 글 칸 [글, role, 숨은 조상(닫힌 패널) 안인지] — 칸이 없으면 null
    const status = (): unknown[] | null => {
      const el = root.querySelector('.panel-body .sim-status');
      return el ? [el.textContent, el.getAttribute('role'), !!el.closest('[hidden]')] : null;
    };
    vi.mocked(toast).mockClear();
    // ① 깎기 탭을 지금 탭으로 두고 패널을 닫은 채 켬(휴대폰 메뉴 「소재 깎기」 꼴): 칸은 닫힌 패널 안 — 알림 상자로
    api.setPanelTab('sim');
    api.togglePanel(false);
    await api.setSim(true);
    expect(status()).toEqual([ERR, 'alert', true]);
    expect(said()).toEqual([[ERR, 'error']]);
    // 계산하지 않음: 진행 칩·격자 없음, 소재 장면 아님
    expect(root.querySelector('.sim-chip')).toBeNull();
    expect(api.state.sim).toMatchObject({ on: true, computing: false, grid: null, shown: false });
    // ② 패널을 열어 깎기 탭이 보이면 탭 글(alert)만 — 알림 상자는 더 부르지 않는다
    api.togglePanel(true);
    await api.setSim(false);
    await api.setSim(true);
    expect(status()).toEqual([ERR, 'alert', false]);
    expect(said()).toHaveLength(1);
    // 다른 언어 화면: 앞머리 틀만 옮기고 브라우저 글은 원문
    expect(translate(ERR, 'en', true)).toBe(`Could not compute the simulation: ${WHY}`);
  });

  it('561차: 전체 보기 그대로인 문서에 소재가 처음 올라오면 한 번만 소재까지 다시 맞추고(고치기 전 경로만 맞춰 소재 모서리가 화면 밖), 돌리거나 당겨 본 화면은 그대로 둔다', async () => {
    const { app } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    // 가짜 뷰어에 코어와 같은 맞춤 셈(fitCamera — 폭 900 × 높이 689)
    const v = FakeViewer();
    const fitted = (): CameraState => fitCamera(cam, v.current!.bounds as Box3, 900 / 689);
    let cam: CameraState = { target: [0, 0, 0], distance: 1, yaw: Math.PI / 4, pitch: 0.6, projection: 'perspective', fovY: 0.6 };
    let fits = 0;
    Object.assign(v, { getCamera: () => ({ ...cam }), setCamera: (c: CameraState) => void (cam = { ...c }), fit: () => ((cam = fitted()), fits++, Promise.resolve(true)) });
    // 562차: 전체 보기 판정은 코어 fit을 부르지 않고 맞춤 범위·캔버스 크기로 센다(doc-late.ts atFit)
    Object.defineProperty(v, 'fitBounds', { get: () => v.current!.bounds });
    Object.assign(v.canvas, { width: 900, height: 689 });
    cam = fitted();
    const paths = cam.distance;
    await api.setSim(true);
    await until(settled);
    expect([JSON.stringify(cam) === JSON.stringify(fitted()), cam.distance > paths]).toEqual([true, true]);
    // 끄고 다시 켜면 이 문서의 소재는 이미 본 것 — 전체 보기여도 맞추지 않는다
    await api.setSim(false);
    await until(() => !api.state.sim!.shown);
    cam = fitted();
    fits = 0;
    const alone = JSON.stringify(cam);
    await api.setSim(true);
    await until(settled);
    expect([fits, JSON.stringify(cam)]).toEqual([0, alone]);
    // 새 문서: 소재가 올라오기 앞에 돌린 화면·당긴 화면은 그대로
    for (const move of [{ yaw: 1.2 }, { distance: 20 }]) {
      await api.setSim(false);
      fits = 0;
      await open(app, 'opencad-sample.nc', ncSampleProgram());
      // 새 문서의 전체 보기(두 그림 뒤)가 끝난 다음에 사용자가 움직인다
      await until(() => fits > 0);
      cam = { ...fitted(), ...move };
      const seen = JSON.stringify(cam);
      await api.setSim(true);
      await until(settled);
      expect(JSON.stringify(cam), JSON.stringify(move)).toBe(seen);
    }
  });

  /**
   * 254차: 소재 장면을 올리다 멈추면 계산 오류로 끝내고 문서 장면으로 되살리는데(253차), 되살리는 올리기도 멈추면(장면을 고르기 앞에서 던짐 — shown이 켜진 채)
   * fail → stop → 0 ms 다시 올리기 → 또 fail을 끝없이 되풀이했다(PR CI: 시험 파일이 끝난 뒤 남은 시계가 돌아 「window is not defined」). 되살리기는 한 번만
   */
  it('254차: 장면 올리기가 늘 멈추면 문서 장면 되살리기는 한 번만 — 올리기 2번·오류 알림 한 번, 0 ms 시계가 끝없이 돌지 않는다', async () => {
    const { app } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(false);
    await api.setSim(true);
    const sim = (app as unknown as { sim: { host: { refreshScene(): void }; scheduleRefresh(soon?: boolean): void; refreshTimer: number } }).sim;
    // 269차: 장면을 보인 뒤 남은 올리기 시계(진짜 시계)까지 끝나기를 기다린다 — 걸려 있으면 아래 scheduleRefresh가 새로 걸지 않아(가짜 시계 0개)
    // 부하가 큰 묶음(42파일 한 워커)에서 [0, 0, '', 0, false]로 갈렸다(ci-guard 13번 — 조건으로 기다림)
    await until(() => settled() && !sim.refreshTimer);
    const keep = sim.host.refreshScene;
    let calls = 0;
    sim.host.refreshScene = () => {
      calls++;
      throw new RangeError('Array buffer allocation failed');
    };
    vi.mocked(toast).mockClear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let pending = -1;
    let aborted = '';
    try {
      sim.scheduleRefresh();
      // 앱 시계(window.setTimeout)가 가짜 시계에 잡혔는지
      pending = vi.getTimerCount();
      vi.advanceTimersByTime(2000);
    } catch (e) {
      // 고치기 전: 가짜 시계가 끝없는 고리로 보고 멈춘다(Aborting after running … timers)
      aborted = (e as Error).message.slice(0, 40);
    } finally {
      vi.useRealTimers();
      sim.host.refreshScene = keep;
    }
    const errs = vi.mocked(toast).mock.calls.filter(([m]) => String(toastText(m)).startsWith('시뮬레이션을 계산하지 못했습니다')).length;
    expect([pending, calls, aborted, errs, api.state.sim?.computing]).toEqual([1, 2, '', 1, false]);
  });

  /**
   * 197차: 깎기 진행 칩(`.sim-chip`)이 role=status라 계산마다 첫 진행 글과 함께 새로 붙어(알림 영역은 글이 바뀌기 전에 있어야 읽음 — 117·156차 꼴, WCAG 4.1.3)
   * 첫 진행 글을 읽지 않을 수 있었고, 붙은 동안은 퍼센트가 바뀔 때마다 알렸다(120차가 칩을 늘 두지 않은 까닭 — 재생으로 목표가 바뀔 때마다 새 계산의 첫 글까지 알림).
   * 알림 영역은 칩과 떼어 조각을 처음 쓸 때 빈 채로 붙여 두고(화면에서만 1화소로 자름) 새 계산의 시작(첫 결과)·끝(상태 글 한 줄)만 넣는다. 칩은 보이는 글만(aria-hidden)
   */
  it('197차: 깎기 계산 알림 영역은 진행 칩과 떼어 빈 채로 먼저 붙여 두고 새 계산의 시작·끝만 넣는다 — 퍼센트 진행·목표만 바뀐 계산·끝나기 전 다시 시작은 알리지 않고, 오류·끄기는 비운다', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    // 워커 대신: 받은 요청을 적고 시험이 결과를 보낸다(같은 스레드 실행기는 작은 프로그램을 한 결과에 깎아 진행 결과가 없다)
    class Scripted {
      static last: Scripted | null = null;
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      onerror: unknown = null;
      readonly got: SimRequest[] = [];
      constructor() {
        Scripted.last = this;
      }
      postMessage(m: SimRequest): void {
        this.got.push(m);
      }
      terminate(): void {}
    }
    vi.stubGlobal('Worker', Scripted);
    const count = app.doc!.nc!.moves.count;
    expect(count).toBeGreaterThan(8);
    const stats = { computeMs: 1500, meshMs: 0, work: 0, checkpoints: 0, checkpointBytes: 0, rewinds: 0 };
    // 워커 결과 하나: 지금 목표(state.sim.target)의 f만큼 깎음(null = 목표에 닿음). 보낸 진행의 칩 글을 돌려준다
    const reply = (f: number | null): string => {
      const w = Scripted.last!;
      const gen = w.got.filter((m) => m.type === 'init').at(-1)!.gen;
      const t = api.state.sim!.target!;
      const at = f === null ? t : { move: Math.floor((t.move + t.frac) * f), frac: 0 };
      w.onmessage!({ data: { type: 'update', gen, at, target: t, reached: f === null, tiles: [], events: [], stats } });
      return `소재 계산 중 ${Math.min(99, Math.floor(((at.move + at.frac) / (t.move + t.frac)) * 100))}%`;
    };
    const view = root.querySelector<HTMLElement>('.view')!;
    // 진행 칩 [글, role, aria-live, aria-hidden] — 없으면 null
    const chip = (): (string | null)[] | null => {
      const c = view.querySelector('.sim-chip');
      return c ? [c.textContent, c.getAttribute('role'), c.getAttribute('aria-live'), c.getAttribute('aria-hidden')] : null;
    };
    // 이동 k까지 깎은 끝 글(재생 자리 — 상태 글 한 줄)
    const upTo = (t: { move: number; frac: number }): string => `이동 ${(t.move + (t.frac > 0 ? 1 : 0)).toLocaleString('ko-KR')} / ${count.toLocaleString('ko-KR')}까지 깎았습니다 · 1.5초`;
    await api.setSim(true);
    // ① 켠 차례: 알림 영역이 이미 붙어 비어 있고(시작 글은 첫 결과에), 칩은 보이는 글만
    const live = view.querySelector<HTMLElement>(':scope > .sim-live');
    expect([live?.isConnected, live?.getAttribute('role'), live?.getAttribute('aria-live'), live?.textContent, live?.hidden]).toEqual([true, 'status', 'polite', '', false]);
    expect([live!.style.position, live!.style.width, live!.style.height, live!.style.overflow]).toEqual(['absolute', '1px', '1px', 'hidden']);
    expect(chip()).toEqual(['소재 계산 중 0%', null, null, 'true']);
    expect(live!.contains(view.querySelector('.sim-chip'))).toBe(false);
    // 알림 영역에 글을 넣을 때마다 넣은 글(비우면 빈 글 — 같은 글을 다시 넣어도 하나로 센다). await 사이에 관찰 함수로 넘어간 기록도 센다
    const said: string[] = [];
    const push = (rs: MutationRecord[]): void => {
      for (const r of rs) said.push(r.type === 'characterData' ? (r.target.textContent ?? '') : [...r.addedNodes].map((n) => n.textContent).join(''));
    };
    const obs = new MutationObserver(push);
    obs.observe(live!, { childList: true, characterData: true, subtree: true });
    const take = (): string[] => {
      push(obs.takeRecords());
      return said;
    };
    // ② 첫 결과(진행 중)에 시작 한 번, 그 뒤 퍼센트 진행은 칩만
    const s1 = reply(0.25);
    expect(take()).toEqual([s1]);
    const p2 = reply(0.5);
    expect([take(), chip()]).toEqual([[s1], [p2, null, null, 'true']]);
    // ③ 시작을 알린 계산 중 재생 자리를 옮김(목표만 바뀜): 시작을 다시 내지 않고 닿으면 끝 한 줄
    app.seekMove(2);
    reply(0.5);
    expect(take()).toEqual([s1]);
    const t1 = api.state.sim!.target!;
    reply(null);
    expect([take(), chip()]).toEqual([[s1, upTo(t1)], null]);
    // ④ 닿은 뒤 목표만 바뀐 계산(재생·한 이동씩): 알림은 없음. 559차: 칩도 소재가 목표마다 바로 닿는 동안은 없고(전에는 재생 내내 「소재 계산 중 99%」),
    // 밀려서 닿지 못한 결과(워커가 0.25초마다)가 오면 그때 보였다가 닿으면 걷는다
    for (const k of [3, 4, 5]) {
      app.seekMove(k);
      expect([api.state.sim!.computing, chip()]).toEqual([true, null]);
      if (k < 5) reply(null);
    }
    const p5 = reply(0.5);
    expect(chip()).toEqual([p5, null, null, 'true']);
    reply(null);
    expect([take(), chip()]).toEqual([[s1, upTo(t1)], null]);
    // ⑤ 새 계산(해상도 바꿈): 시작·끝 — 끝나기 전 다시 시작(또 바꿈)은 시작을 다시 내지 않는다
    await api.setSim(true, { res: 256 });
    const s2 = reply(0.5);
    await api.setSim(true, { res: 512 });
    reply(0.25);
    const t2 = api.state.sim!.target!;
    reply(null);
    expect(take()).toEqual([s1, upTo(t1), s2, upTo(t2)]);
    // ⑥ 오류(워커 멈춤 — 144차 알림 상자 alert가 읽음)·끄기는 영역을 비우고, 끈 뒤 켜면 새 시작
    await api.setSim(true, { res: 1024 });
    const s3 = reply(0.5);
    (Scripted.last!.onerror as (e: object) => void)({ message: '', preventDefault: () => {} });
    await api.setSim(false);
    await api.setSim(true);
    const s4 = reply(0.5);
    await api.setSim(false);
    await api.setSim(true);
    const s5 = reply(0.5);
    expect(take()).toEqual([s1, upTo(t1), s2, upTo(t2), s3, '', s4, '', s5]);
    // 알림 글은 모두 이미 있는 원문(칩 글·상태 글 틀) — 영역은 하나 그대로
    expect(view.querySelectorAll('.sim-live')).toHaveLength(1);
    obs.disconnect();
  });

  /**
   * 142차: 상자 풀이(title)가 감싼 label에만 있으면 상자에 초점을 둔 화면 읽기 프로그램이 풀이를 상자의 설명으로 듣지 못한다(HTML-AAM 설명 차례는
   * aria-describedby → 상자 자신의 title — 감싼 label의 title은 쓰지 않는다). 상자 자신에도 같은 title(이름은 감싼 label 글이라 title은 설명), 풀이 없는 상자는 없음
   */
  it('142차: 깎기 탭 상자의 풀이(title)는 감싼 label과 상자 자신에 함께(G-code·판재), 풀이 없는 상자는 둘 다 없음', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    /** 깎기 탭 상자마다 [이름(감싼 label 글), 감싼 label의 title, 상자 자신의 title] */
    const boxes = (): (string | null)[][] =>
      [...root.querySelectorAll<HTMLElement>('.panel-body label.group-item.opt')].map((l) => [l.querySelector('.name')!.textContent, l.getAttribute('title'), l.querySelector('input[type=checkbox]')!.getAttribute('title')]);
    const simHint = '재생 막대를 따라 공구가 소재를 깎은 모양을 그립니다(앞으로 감기는 이어서, 되감기는 저장점에서 다시 계산).';
    expect(boxes()).toEqual([
      ['소재 깎기', simHint, simHint],
      ['공구 경로도 보이기', null, null],
    ]);
    await open(app, 'p.mpr', PANEL_MPR);
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status') && root.querySelector('.panel-body')!.textContent!.includes('가공 그림도 보이기'));
    expect(boxes()).toEqual(
      [
        ['소재 깎기', '판 윗면 가공으로 판을 깎은 모양을 그립니다.'],
        ['가공 그림도 보이기', '해석한 구멍·홈·포켓·윤곽 그림을 함께 그립니다.'],
      ].map(([n, t]) => [n, t, t]),
    );
  });

  /**
   * 165차: 소재 깎기를 켜고 끄는 일(sim.on — 앱 setSim·깎기 setOn)은 도구 막대 메뉴 둘(넓은 화면 「그리기」·휴대폰 「보기 설정」)과 깎기 탭 맨 위 상자가 함께 하는데
   * 메뉴는 「소재 깎기」, 상자는 「깎인 소재 보이기」로 불렀다(WCAG 3.2.4 — 같은 일은 같은 이름). 상자 이름은 정보 탭 「묶음(켜고 끄기)」의
   * 「깎인 소재」 묶음 상자(SIM_GROUP — 소재 메시 보이기·숨기기, 다른 일)와도 거의 같았다. 상자 이름을 메뉴가 이미 쓰는 글로(사전 그대로)
   */
  it('165차: 소재 깎기를 켜고 끄는 메뉴 둘과 깎기 탭 맨 위 상자는 같은 이름 「소재 깎기」(G-code·판재), 「깎인 소재」 묶음 이름과는 다름', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    const box = (): HTMLLabelElement => root.querySelector<HTMLLabelElement>('.panel-body label.group-item.opt')!;
    const menu = simItems(root);
    expect(menu).toHaveLength(2);
    expect([...menu.map((b) => b.textContent), box().querySelector('.name')!.textContent]).toEqual(['소재 깎기', '소재 깎기', '소재 깎기']);
    expect(box().textContent!.startsWith(SIM_GROUP)).toBe(false);
    // 같은 일: 상자로 켜면 메뉴 둘도 켜짐
    box().querySelector('input')!.click();
    await until(settled);
    expect(menu.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'true']);
    expect(box().querySelector('input')!.checked).toBe(true);
    await api.setSim(false);
    await until(() => simMeshes().length === 0);
    await open(app, 'p.mpr', PANEL_MPR);
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status') && root.querySelector('.panel-body')!.textContent!.includes('가공 그림도 보이기'));
    expect([...simItems(root).map((b) => b.textContent), box().querySelector('.name')!.textContent]).toEqual(['소재 깎기', '소재 깎기', '소재 깎기']);
  });

  /** 123차: 이름으로 부른 공구(Heidenhain TOOL CALL "이름" — 해석기가 번호 100000부터 붙인다) 셋 — 불 노즈(모서리 R 칸), 이름에 사전 낱말·나눔 글이 든 드릴(끝 각 칸), 빈 이름 */
  const NAMED_H = [
    '0 BEGIN PGM NAMED MM',
    '1 BLK FORM 0.1 Z X+0 Y+0 Z-10',
    '2 BLK FORM 0.2 X+100 Y+100 Z+0',
    '3 TOOL CALL "BULL_D10" Z S3000',
    '4 L X+10 Y+10 Z+5 R0 FMAX',
    '5 L Z-1 F200',
    '6 L X+40',
    '7 L Z+5 R0 FMAX',
    '8 TOOL CALL "드릴 · 무늬" Z S2000',
    '9 L X+50 Y+50 R0 FMAX',
    '10 L Z-3 F100',
    '11 L Z+5 R0 FMAX',
    '12 TOOL CALL "" Z S1000',
    '13 L X+60 Y+20 R0 FMAX',
    '14 L Z-1 F200',
    '15 L X+80',
    '16 L Z+5 R0 FMAX',
    '17 END PGM NAMED MM',
  ].join('\n');
  /** 깎기 탭 공구 표: 줄마다 이름 칸 [글, translate], 칸마다 [aria-label, data-i18n-keep] */
  const toolTable = (root: HTMLElement): { names: (string | null)[][]; labels: (string | null)[][] } => {
    const table = root.querySelector('.panel-body table.sim-tools')!;
    return {
      names: [...table.querySelectorAll<HTMLTableRowElement>('tbody tr')].map((tr) => [tr.cells[0]!.textContent, tr.cells[0]!.getAttribute('translate')]),
      labels: [...table.querySelectorAll('select, input')].map((el) => [el.getAttribute('aria-label'), el.getAttribute('data-i18n-keep')]),
    };
  };

  it('123차: 이름으로 부른 공구는 공구 표 이름 칸·칸 이름에 「—」 대신 그 이름(파일 글 — 정보 탭·재생 띠와 같게), 빈 이름은 「—」 그대로, 다시 그린 초점도 그 공구 칸에', async () => {
    const { app, root } = makeApp();
    await open(app, 'named.h', NAMED_H);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body table.sim-tools'));
    const t = toolTable(root);
    expect(t.names).toEqual([
      ['BULL_D10', 'no'],
      ['드릴 · 무늬', 'no'],
      ['—', null],
    ]);
    // 화면 읽기 칸 이름: 이름이 든 것은 앱이 옮겨 넣어 번역층이 건너뛴다(data-i18n-keep — 54차 파일 글 꼴), 「—」 줄은 전과 같이 날 글
    expect(t.labels).toEqual([
      ['BULL_D10 종류', 'aria-label'],
      ['BULL_D10 지름', 'aria-label'],
      ['BULL_D10 모서리 R', 'aria-label'],
      ['BULL_D10 날 수', 'aria-label'],
      ['드릴 · 무늬 종류', 'aria-label'],
      ['드릴 · 무늬 지름', 'aria-label'],
      ['드릴 · 무늬 끝 각(도)', 'aria-label'],
      ['드릴 · 무늬 끝 지름', 'aria-label'],
      ['드릴 · 무늬 날 수', 'aria-label'],
      ['— 종류', null],
      ['— 지름', null],
      ['— 날 수', null],
    ]);
    // 둘째 이름 공구의 지름 칸을 키보드로 바꿔 탭을 다시 그려도 초점은 그 공구의 새 칸에(121차 열쇠 — 전에는 이름 공구 칸이 모두 「— 지름」이라 첫 줄 칸으로 갔다)
    const ctl = (label: string): HTMLInputElement => [...root.querySelectorAll<HTMLInputElement>('.panel-body table.sim-tools input')].find((el) => el.getAttribute('aria-label') === label)!;
    const dia = ctl('드릴 · 무늬 지름');
    dia.focus();
    dia.value = '8';
    dia.dispatchEvent(new Event('change'));
    expect(ctl('드릴 · 무늬 지름')).not.toBe(dia);
    expect(document.activeElement).toBe(ctl('드릴 · 무늬 지름'));
    expect(ctl('드릴 · 무늬 지름').value).toBe('8');
    expect(ctl('BULL_D10 지름').value).toBe('6');
  });

  it('123차: 다른 언어 화면에서도 공구 표의 이름은 그대로(사전 낱말·나눔 글이어도), 칸 이름은 그 언어 틀에 이름을 끼운다', async () => {
    history.replaceState(null, '', '/opencad-nc/en/');
    const { app, root } = makeApp();
    const dispose = await installLocalization(root);
    onTestFinished(() => {
      dispose();
      history.replaceState(null, '', '/');
    });
    await open(app, 'named.h', NAMED_H);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body table.sim-tools'));
    // 번역층(MutationObserver)이 새 탭을 다 본 뒤
    await new Promise((r) => setTimeout(r, 0));
    const en = (key: string, name: string): string => catalogs['en']![key]!.replace('{0}', name);
    const t = toolTable(root);
    expect(t.names).toEqual([
      ['BULL_D10', 'no'],
      ['드릴 · 무늬', 'no'],
      ['—', null],
    ]);
    expect(t.labels).toEqual([
      [en('{0} 종류', 'BULL_D10'), 'aria-label'],
      [en('{0} 지름', 'BULL_D10'), 'aria-label'],
      [en('{0} 모서리 R', 'BULL_D10'), 'aria-label'],
      [en('{0} 날 수', 'BULL_D10'), 'aria-label'],
      [en('{0} 종류', '드릴 · 무늬'), 'aria-label'],
      [en('{0} 지름', '드릴 · 무늬'), 'aria-label'],
      [en('{0} 끝 각(도)', '드릴 · 무늬'), 'aria-label'],
      [en('{0} 끝 지름', '드릴 · 무늬'), 'aria-label'],
      [en('{0} 날 수', '드릴 · 무늬'), 'aria-label'],
      [translate('— 종류', 'en'), null],
      [translate('— 지름', 'en'), null],
      [translate('— 날 수', 'en'), null],
    ]);
    expect(t.labels.slice(9).join('\n')).not.toMatch(/[가-힣]/);
  });

  it('124차: 이름으로 부른 공구의 공구 표 값은 이름으로 기억 — 다른 파일의 같은 차례 다른 이름 공구는 이어받지 않고 같은 이름 공구는 이어받는다(옛 차례 번호 열쇠 값은 이름 공구에 쓰지 않음)', async () => {
    // 고치기 전에 기억한 꼴: 이름 공구도 그 파일에서 처음 나온 차례 번호 글(100000…)이 열쇠였다
    localStorage.setItem('opencad-nc.sim.tools', JSON.stringify({ 100000: { diameter: 3 }, 100002: { diameter: 4 } }));
    const OTHER_H = [
      '0 BEGIN PGM OTHER MM',
      '1 BLK FORM 0.1 Z X+0 Y+0 Z-10',
      '2 BLK FORM 0.2 X+100 Y+100 Z+0',
      '3 TOOL CALL "FLAT_D4" Z S3000',
      '4 L X+10 Y+10 Z+5 R0 FMAX',
      '5 L Z-1 F200',
      '6 L X+40',
      '7 L Z+5 R0 FMAX',
      '8 TOOL CALL "BULL_D10" Z S3000',
      '9 L X+50 Y+50 R0 FMAX',
      '10 L Z-1 F200',
      '11 L Z+5 R0 FMAX',
      '12 END PGM OTHER MM',
    ].join('\n');
    const { app, root } = makeApp();
    await open(app, 'named.h', NAMED_H);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body table.sim-tools'));
    /** 공구 표 줄마다 [이름, 지름 칸 값, 출처] */
    const rows = (): (string | null)[][] =>
      [...root.querySelectorAll<HTMLTableRowElement>('.panel-body table.sim-tools tbody tr')].map((tr) => [
        tr.cells[0]!.textContent,
        tr.querySelector<HTMLInputElement>('input[aria-label$="지름"]')!.value,
        tr.cells[tr.cells.length - 1]!.textContent,
      ]);
    // 옛 차례 번호 열쇠 값은 이름 공구(BULL_D10 = 100000)에 쓰지 않는다(어느 파일의 어느 이름 공구 값인지 모름). 빈 이름 공구(100002)는 번호 글 열쇠 그대로
    expect(rows()).toEqual([
      ['BULL_D10', '6', '파일 값'],
      ['드릴 · 무늬', '6', '파일 값'],
      ['—', '4', '사용자 값'],
    ]);
    const dia = [...root.querySelectorAll<HTMLInputElement>('.panel-body table.sim-tools input')].find((el) => el.getAttribute('aria-label') === 'BULL_D10 지름')!;
    dia.value = '12';
    dia.dispatchEvent(new Event('change'));
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 100000: { diameter: 3 }, 100002: { diameter: 4 }, 'name:BULL_D10': { diameter: 12 } });
    expect(rows()[0]).toEqual(['BULL_D10', '12', '사용자 값']);
    // 128차: 파일 지름이 없는 공구(이름 공구 셋 — 지름 칸 기본값)는 바꿔도 출처 칸에 풍선 글·손가락 기기 안내 줄이 없다(위 출처 칸 글 전체 견줌도 그대로)
    expect(sourceCells(root)).toEqual([
      ['사용자 값', null, null],
      ['파일 값', null, null],
      ['사용자 값', null, null],
    ]);
    // 다른 파일: 처음 이름 공구(FLAT_D4)가 같은 차례 100000이어도 BULL_D10 값을 이어받지 않고, 둘째 차례(100001)의 BULL_D10은 이름으로 이어받는다
    await open(app, 'other.h', OTHER_H);
    api.setPanelTab('sim');
    await until(() => rows()[0]?.[0] === 'FLAT_D4');
    expect(rows()).toEqual([
      ['FLAT_D4', '6', '기본값'],
      ['BULL_D10', '12', '사용자 값'],
    ]);
  });

  it('급속이 소재를 지난 줄을 보이고(누르면 그 줄로), 해석 경고에 이미 있는 줄은 뺀다', async () => {
    const { app, root } = makeApp();
    const text = ['G21 G90 G17', 'T1 M6 (T1 D=4. FLAT END MILL)', 'G0 X-30 Y0 Z5', 'G1 Z-5 F100', 'G1 X30', 'G0 Z5', 'G0 X-30 Y10', 'G0 Z-1', 'G0 X30', 'G0 Z-8', 'G0 Z5', 'M30'].join('\n');
    await open(app, 'r.nc', text);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true, { stock: { min: [-40, -20, -20], max: [40, 20, 0] } });
    await until(() => settled() && api.state.sim!.rapidEvents > 0 && !!root.querySelector('.panel-body .warn-item'));
    const items = [...root.querySelectorAll<HTMLButtonElement>('.panel-body .warn-item')];
    // 8번 줄(G0 Z−1)·9번 줄(G0 X30, Z−1 높이) — 10번 줄(G0 Z−8)은 해석 경고("가장 깊은 절삭보다 아래")에 있어 뺀다
    expect(items.map((b) => b.querySelector('.ln')!.textContent)).toEqual(['8번 줄', '9번 줄']);
    expect(root.querySelector('.panel-body')!.textContent).toContain('해석 경고에 이미 있는 줄 1곳은 뺐습니다.');
    // 200줄 안쪽이면 「… n개 더 보기」가 없다(520차)
    expect(root.querySelector('.panel-body')!.textContent).not.toContain('더 보기');
    items[1]!.click();
    expect(api.state.selLine).toBe(8);
  });

  it('130·520차: 급속 줄이 200개를 넘으면 묶음 제목은 온 수이고, 목록은 200개 뒤 「… 5개 더 보기」로 끝까지(키보드로 누르면 초점은 새로 보인 첫 줄)', async () => {
    const { app, root } = makeApp();
    const lines = ['G21 G90 G17', 'T1 M6 (T1 D=1. FLAT END MILL)', 'G0 X-30 Y0 Z5', 'G1 Z-5 F100', 'G1 X30', 'G0 Z5'];
    // 205자리에 급속으로 꽂기(Z−1 — 가장 깊은 절삭 Z−5 위라 해석 경고 없음). 자리마다 XY 이동·꽂기·올리기 세 줄이고 꽂기 줄만 소재를 지난다
    for (let i = 0; i < 205; i++) lines.push(`G0 X${-38 + 2 * (i % 39)} Y${-18 + 2 * Math.floor(i / 39)}`, 'G0 Z-1', 'G0 Z5');
    lines.push('M30');
    await open(app, 'many.nc', lines.join('\n'));
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true, { stock: { min: [-40, -20, -20], max: [40, 20, 0] } });
    await until(() => settled() && api.state.sim!.rapidEvents >= 205 && !!root.querySelector('.panel-body .warn-item'));
    const items = [...root.querySelectorAll<HTMLButtonElement>('.panel-body .warn-item')];
    expect(items.length).toBe(200);
    // 꽂기 줄 = 8 + 3i번 줄
    expect(items[0]!.querySelector('.ln')!.textContent).toBe('8번 줄');
    expect(items[199]!.querySelector('.ln')!.textContent).toBe('605번 줄');
    const heads = [...root.querySelectorAll('.panel-body h3')].map((el) => el.textContent);
    expect(heads).toContain('급속 이동이 소재를 지남 205곳');
    const body = root.querySelector('.panel-body')!.textContent!;
    expect(body).not.toContain('해석 경고에 이미 있는 줄');
    const more = [...root.querySelectorAll<HTMLButtonElement>('.panel-body button')].find((b) => b.textContent === '… 5개 더 보기')!;
    more.focus();
    more.click();
    const lns = [...root.querySelectorAll('.panel-body .warn-item .ln')].map((el) => el.textContent);
    expect([lns.length, lns.at(-1), more.isConnected, document.activeElement?.querySelector('.ln')?.textContent]).toEqual([205, '620번 줄', false, '608번 줄']);
    // 521차: 깎기 계산 사건이 더 와 탭을 다시 그려도 초점은 이은 줄 그대로(전에는 그 줄을 잃고 탭 버튼으로) — 처음부터 있던 줄은 121차부터 그대로
    const sim = (app as unknown as { sim: { last: { events: { move: number }[] }; eventsKey: string; onMessage(m: object): void } }).sim;
    const at = (): string | null | undefined => (document.activeElement?.closest('.warn-item') ?? document.activeElement)?.querySelector('.ln')?.textContent ?? document.activeElement?.textContent;
    /** 워커가 사건을 하나 덜·더 보낸 결과(탭 다시 그리기 — onMessage의 사건 열쇠가 바뀜) 뒤의 초점 */
    const redraw = (): string | null | undefined => {
      const was = document.activeElement;
      const { last } = sim;
      sim.onMessage({ ...last, tiles: [], walls: undefined, bottom: undefined, events: last.events.slice(0, -1) });
      expect(was!.isConnected).toBe(false);
      const now = at();
      sim.onMessage({ ...last, tiles: [], walls: undefined, bottom: undefined });
      return now;
    };
    expect([at(), redraw(), at()]).toEqual(['608번 줄', '608번 줄', '608번 줄']);
    [...root.querySelectorAll<HTMLButtonElement>('.panel-body .warn-item')][3]!.focus();
    expect([at(), redraw(), at()]).toEqual(['17번 줄', '17번 줄', '17번 줄']);
    // 깎기 결과가 탭을 다시 그려도 이은 만큼 그대로
    app.panel.refresh();
    expect(root.querySelectorAll('.panel-body .warn-item').length).toBe(205);
  });

  it('131차: 급속이 소재를 지난 이동이 2,000개를 넘어도 묶음 제목·「… N개 더 보기」는 온 수(워커가 2,000개 뒤 사건도 보냄)', async () => {
    stopClock();
    const { app, root } = makeApp();
    const lines = ['G21 G90 G17', 'T1 M6 (T1 D=1. FLAT END MILL)', 'G0 X-30 Y19 Z5', 'G1 Z-5 F100', 'G1 X30', 'G0 Z5'];
    // 2,005자리에 급속으로 꽂기(Z−1 — 가장 깊은 절삭 Z−5 위라 해석 경고 없음). 1 mm 간격, Y −19~6(홈 Y19와 떨어짐). 자리마다 XY 이동·꽂기·올리기 세 줄이고 꽂기 줄만 소재를 지난다
    for (let i = 0; i < 2005; i++) lines.push(`G0 X${-39 + (i % 79)} Y${-19 + Math.floor(i / 79)}`, 'G0 Z-1', 'G0 Z5');
    lines.push('M30');
    await open(app, 'more.nc', lines.join('\n'));
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true, { stock: { min: [-40, -20, -20], max: [40, 20, 0] } });
    await until(() => settled() && !!root.querySelector('.panel-body .warn-item'));
    expect(api.state.sim!.rapidEvents).toBe(2005);
    const items = [...root.querySelectorAll<HTMLButtonElement>('.panel-body .warn-item')];
    expect(items.length).toBe(200);
    // 꽂기 줄 = 8 + 3i번 줄
    expect(items[0]!.querySelector('.ln')!.textContent).toBe('8번 줄');
    expect(items[199]!.querySelector('.ln')!.textContent).toBe('605번 줄');
    const heads = [...root.querySelectorAll('.panel-body h3')].map((el) => el.textContent);
    expect(heads).toContain('급속 이동이 소재를 지남 2,005곳');
    expect(root.querySelector('.panel-body')!.textContent).toContain('… 1,805개 더 보기');
  });

  it('576차: 자루·홀더 치수를 적은 공구만 닿는 줄을 알리고(누르면 그 줄로) 3D에 뿔을 세운다 — 지우면 줄·뿔이 사라지고, 기억은 mm라 인치 문서에서 환산', async () => {
    const { app, root } = makeApp();
    const text = ['G21 G90 G17', 'T1 M6 (T1 D=10. FLAT END MILL)', 'G0 X-20 Y0 Z5', 'G1 Z-8 F100', 'G1 X20', 'G1 Z-16', 'G1 X-20', 'G0 Z5', 'T2 M6 (T2 D=6. FLAT END MILL)', 'G0 X0 Y12', 'G1 Z-2', 'G0 Z5', 'M30'].join('\n');
    await open(app, 'deep.nc', text);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true, { stock: { min: [-40, -30, -30], max: [40, 30, 0] } });
    await until(settled);
    const panel = (): HTMLElement => root.querySelector('.panel-body')!;
    const cell = (l: string): HTMLInputElement => panel().querySelector(`table.sim-bodies input[aria-label="${l}"]`)!;
    const put = async (l: string, v: string): Promise<void> => {
      const el = cell(l);
      el.value = v;
      el.dispatchEvent(new Event('change'));
      await until(settled);
    };
    const heads = (): (string | null)[] => [...panel().querySelectorAll('h3')].map((e) => e.textContent).filter((t) => t!.startsWith('자루·홀더가'));
    const items = (): string[] => [...panel().querySelectorAll('.warn-item')].map((e) => e.textContent!);
    const pins = (): boolean => (FakeViewer().current?.meshes ?? []).some((m) => m.id === 'sim-hits');
    // 치수가 없으면 칸은 모두 비고(짐작한 값 없음) 묶음도 뿔도 없다
    expect([...panel().querySelectorAll('table.sim-bodies thead th')].map((e) => e.textContent)).toEqual(['번호', '날 길이(mm)', '자루 지름(mm)', '홀더까지(mm)', '홀더 지름(mm)']);
    expect([...panel().querySelectorAll<HTMLInputElement>('table.sim-bodies input')].map((e) => e.value)).toEqual(Array(8).fill(''));
    expect([heads(), pins(), api.state.sim!.bodyHits]).toEqual([[], false, 0]);
    // 짝의 하나만으로는 보지 않는다
    await put('T1 날 길이', '12');
    expect(heads()).toEqual([]);
    await put('T1 자루 지름', '14');
    await until(() => pins() && items().length === 2);
    expect(heads()).toEqual(['자루·홀더가 소재에 닿음 2곳']);
    expect(items()).toEqual(['6번 줄T1 자루 · 깊이 4 mm', '7번 줄T1 자루 · 깊이 4 mm']);
    expect(panel().textContent).toContain('자루 치수를 적지 않은 공구 1개는 자루를 보지 않았습니다.');
    expect(panel().textContent).toContain('홀더 치수를 적지 않은 공구 2개는 홀더를 보지 않았습니다.');
    expect(api.state.sim!.bodyHits).toBe(2);
    panel().querySelectorAll<HTMLButtonElement>('.warn-item')[1]!.click();
    expect(api.state.selLine).toBe(6);
    api.setPanelTab('sim');
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 1: { fluteLen: 12, shankDia: 14 } });
    // 받지 않는 값은 걸지 않고 그 칸에 알리고, 빈칸은 받는 값(지움)
    await put('T1 자루 지름', '-1');
    expect([cell('T1 자루 지름').getAttribute('aria-invalid'), items().length]).toEqual(['true', 2]);
    await put('T1 자루 지름', '');
    expect(cell('T1 자루 지름').getAttribute('aria-invalid')).toBeNull();
    await until(() => !pins());
    expect([heads(), items(), api.state.sim!.bodyHits]).toEqual([[], [], 0]);
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 1: { fluteLen: 12 } });
    // 닿지 않으면 「찾지 못했습니다」와 보지 않은 것
    await put('T1 자루 지름', '10');
    expect([heads(), pins()]).toEqual([['자루·홀더가 소재에 닿음 0곳'], false]);
    expect(panel().textContent).toContain('지금 재생 자리까지 닿는 곳을 찾지 못했습니다.');
    // 인치 문서: 같은 T1의 12 mm = 0.472441 inch, 넣은 1 inch = 25.4 mm
    await open(app, 'inch.nc', 'G20 G90 G17\nT1 M6 (T1 D=.5 FLAT END MILL)\nG0 X-1 Y0 Z.2\nG1 Z-.3 F10\nX1\nG0 Z.2\nM30');
    await until(settled);
    api.setPanelTab('sim');
    expect([cell('T1 날 길이').value, cell('T1 자루 지름').value]).toEqual(['0.472441', '0.393701']);
    await put('T1 홀더까지', '1');
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 1: { fluteLen: 12, shankDia: 10, holderAt: 25.4 } });
  });

  it('576차: 숫자 칸에 값을 치고 Tab·다른 칸 누름으로 나가면 탭을 새로 그려도 초점은 옮겨 간 칸(고치기 전 옮겨 가려던 칸이 떼어져 문서로 빠짐), 누른 버튼도 그대로 눌린다', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    const cell = (l: string): HTMLInputElement => [...root.querySelectorAll<HTMLInputElement>('.panel-body input')].find((i) => i.getAttribute('aria-label') === l)!;
    await until(() => !!cell('T1 날 길이'));
    const name = (): string | null | undefined => document.activeElement?.getAttribute('aria-label');
    const ev = (el: EventTarget, type: string, C: typeof Event = Event, o: object = {}): boolean => el.dispatchEvent(new C(type, { bubbles: true, ...o }));
    // Tab: keydown → (브라우저) change·초점 옮김 → 다음 차례에 다시 그림
    let from = cell('T1 날 길이');
    from.focus();
    from.value = '12';
    ev(from, 'keydown', KeyboardEvent as never, { key: 'Tab' });
    ev(from, 'change');
    expect(from.isConnected).toBe(true);
    cell('T1 자루 지름').focus();
    await until(() => !from.isConnected);
    expect([name(), document.activeElement!.isConnected, cell('T1 날 길이').value]).toEqual(['T1 자루 지름', true, '12']);
    // 누름: 떼고 click까지 난 뒤에
    from = cell('T1 자루 지름');
    from.value = '14';
    const to = cell('T2 지름');
    ev(to, 'pointerdown', MouseEvent as never, { button: 0 });
    ev(from, 'change');
    to.focus();
    await new Promise((r) => setTimeout(r));
    expect(from.isConnected).toBe(true);
    ev(to, 'pointerup', MouseEvent as never);
    await until(() => !from.isConnected);
    expect([name(), cell('T1 자루 지름').value]).toEqual(['T2 지름', '14']);
    // 손가락: 뗀 뒤에야 change가 오고 초점이 옮겨진다 — 그 차례가 끝난 뒤에
    from = cell('T2 지름');
    from.value = '8';
    const next = cell('T3 지름');
    ev(next, 'pointerdown', MouseEvent as never, { button: 0 });
    ev(next, 'pointerup', MouseEvent as never);
    await new Promise((r) => setTimeout(r));
    ev(from, 'change');
    expect(from.isConnected).toBe(true);
    next.focus();
    await until(() => !from.isConnected);
    expect([name(), cell('T2 지름').value]).toEqual(['T3 지름', '8']);
    // 나가는 중이 아니면(Enter) 전처럼 곧바로 다시 그리고 같은 칸 — 앞서 칸 밖을 눌렀다 떼기만 했어도(나가지 않음)
    from = cell('T3 지름');
    ev(document.body, 'pointerdown', MouseEvent as never, { button: 0 });
    ev(document.body, 'pointercancel', MouseEvent as never);
    from.value = '7';
    ev(from, 'keydown', KeyboardEvent as never, { key: 'Enter' });
    ev(from, 'change');
    expect([from.isConnected, name(), cell('T3 지름').value]).toEqual([false, 'T3 지름', '7']);
  });

  it('577차: 정보 탭 기계·읽기 설정의 숫자 칸도 — 값을 치고 Tab·다른 칸 누름으로 나가면 초점은 옮겨 간 칸이고, 누른 상자의 click과 친 값이 함께 걸린다(고치기 전 문서로 빠지고 click이 사라짐)', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('info');
    const cell = (l: string): HTMLInputElement => [...root.querySelectorAll<HTMLInputElement>('.panel-body input')].find((i) => i.getAttribute('aria-label') === l || i.closest('label')?.querySelector('.name')?.textContent === l)!;
    const [MIN_X, MIN_Y, TIME, BOX] = ['허용 범위 최소(mm) — X', '허용 범위 최소(mm) — Y', '공구 교환 시간(초)', '블록 건너뛰기(/) 켬'];
    await until(() => !!cell(MIN_X));
    const ev = (el: EventTarget, type: string, C: typeof Event = Event, o: object = {}): boolean => el.dispatchEvent(new C(type, { bubbles: true, ...o }));
    const kept = (): { limitMin: unknown; toolChangeSec: unknown; blockDelete: unknown } => JSON.parse(localStorage.getItem('opencad-nc.settings') ?? '{}');
    let from = cell(MIN_X);
    from.focus();
    from.value = '-12.5';
    ev(from, 'keydown', KeyboardEvent as never, { key: 'Tab' });
    ev(from, 'change');
    expect(from.isConnected).toBe(true);
    cell(MIN_Y).focus();
    await until(() => !from.isConnected);
    expect([document.activeElement === cell(MIN_Y), cell(MIN_X).value, kept().limitMin]).toEqual([true, '-12.5', [-12.5, null, null]]);
    // 다시 읽는 상자를 누름: 떼고 click까지 난 뒤에 친 값과 상자가 한 번에
    from = cell(TIME);
    from.focus();
    from.value = '9';
    const box = cell(BOX);
    ev(box, 'pointerdown', MouseEvent as never, { button: 0 });
    ev(from, 'change');
    box.focus();
    await new Promise((r) => setTimeout(r));
    expect([from.isConnected, kept().toolChangeSec]).toEqual([true, null]);
    ev(box, 'pointerup', MouseEvent as never);
    box.click();
    await until(() => !from.isConnected);
    await until(() => !app.state().busy);
    expect([cell(TIME).value, cell(BOX).checked, kept().toolChangeSec, kept().blockDelete]).toEqual(['9', true, 9, true]);
    expect(document.activeElement).toBe(cell(BOX));
    // 칸에 머무는 change(Enter)는 전처럼 바로
    from = cell(TIME);
    from.focus();
    from.value = '4';
    ev(from, 'keydown', KeyboardEvent as never, { key: 'Enter' });
    ev(from, 'change');
    expect(kept().toolChangeSec).toBe(4);
    localStorage.removeItem('opencad-nc.settings');
  });

  it('576차: 파일이 적은 날 길이·자루 지름·홀더까지(`TOOL T1 … D= FL= SD= SO=` 꼴)는 칸에 미리 들고, 사용자가 적은 값이 먼저다. 다른 주석의 FL=은 읽지 않는다', async () => {
    const { app, root } = makeApp();
    const text = ['(TOOL T1 TYPE=FLAT D=6.35 CR=0 FL=19. SD=8. SO=32.)', '(TOOL T2 TYPE=BALL D=6 FL=12)', '(T3 D=8. FL=4 END MILL)', 'G21 G90 G17', ...[1, 2, 3].flatMap((t) => [`T${t} M6`, `G0 X${t * 10} Y0 Z5`, 'G1 Z-3 F100', 'Y20', 'G0 Z5']), 'M30'].join('\n');
    await open(app, 'fl.nc', text);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('table.sim-bodies'));
    const rows = (): string[][] => [...root.querySelectorAll('table.sim-bodies tbody tr')].map((r) => [...r.querySelectorAll('input')].map((e) => e.value));
    expect(rows()).toEqual([
      ['19', '8', '32', ''],
      ['12', '6', '', ''],
      ['', '', '', ''],
    ]);
    const el = root.querySelector<HTMLInputElement>('table.sim-bodies input[aria-label="T1 날 길이"]')!;
    expect(el.title).toBe('파일 값');
    el.value = '25';
    el.dispatchEvent(new Event('change'));
    expect(rows()[0]).toEqual(['25', '8', '32', '']);
    const now = root.querySelector<HTMLInputElement>('table.sim-bodies input[aria-label="T1 날 길이"]')!;
    expect(now.title).toBe('');
    now.value = '';
    now.dispatchEvent(new Event('change'));
    expect(rows()[0]).toEqual(['19', '8', '32', '']);
  });

  it('판재 파일: 깎기 메뉴·탭이 있고 판 윗면 가공만 깎으며, 시뮬레이션하지 않은 가공은 까닭별로(누르면 그 가공)', async () => {
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    expect(simItems(root).every((b) => !b.hidden)).toBe(true);
    api.togglePanel(true);
    expect([...root.querySelectorAll('.panel-tabs [role=tab]')].map((b) => b.textContent)).toContain('깎기');
    api.setPanelTab('sim');
    // 129차: 끈 깎기 탭 상태 줄은 판재에 없는 재생 막대 대신 판 윗면 가공으로 끝까지 깎는다고 알린다(README — 판재는 재생 막대가 없어 기본은 끝까지)
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    expect(root.querySelector('.panel-body .sim-status')!.textContent).toBe('꺼져 있습니다 — 켜면 판 윗면 가공으로 판을 끝까지 깎아 보입니다.');
    await api.setSim(true);
    await until(settled);
    const s = api.state.sim!;
    expect(s.blocked).toBeNull();
    expect(s.panel).toEqual({ items: 2, skipped: { side: 1, bottom: 1 }, disabled: 0 });
    // 판재 구멍은 평 끝 공구라 기울어진 면이 없다 — 벽 문턱 0(칸이 굵어도 얕은 구멍이 매끈한 오목이 되지 않게)
    expect(FakeWorker.inits.at(-1)!.wallSlope).toBe(0);
    expect(s.at).toEqual({ move: s.target!.move, frac: 0 });
    // 판 그물은 빼고(소재가 대신), 가공 그림(구멍 기둥·포켓 상자)은 함께
    let ids = FakeViewer().scenes[FakeViewer().scenes.length - 1]!.meshes.map((m) => m.id);
    expect(ids).not.toContain('mpr-board');
    expect(ids.filter((id) => id.startsWith('mpr-op-')).length).toBeGreaterThan(0);
    await until(() => root.querySelector('.panel-body')!.textContent!.includes('시뮬레이션하지 않은 가공 2개'));
    const body = root.querySelector('.panel-body')!;
    // 127차: 판재 상자 풀이 둘도 그 상자 바로 밑에 손가락 기기 안내 줄로
    expect(coarseTips(body)).toEqual(['판 윗면 가공으로 판을 깎은 모양을 그립니다.', '해석한 구멍·홈·포켓·윤곽 그림을 함께 그립니다.'].map((t) => ['P', 'hint coarse-only', t, t]));
    expect(body.textContent).toContain('옆면 가공(수평 구멍·옆면 홈·경로) — 위에서 내려오지 않음');
    expect(body.textContent).toContain('아랫면 가공 — 위에서 내려오지 않음');
    expect(body.textContent).toContain('판 크기(LA·BR·DI)');
    expect([...body.querySelectorAll('table.sim-tools tbody tr td:first-child')].map((td) => td.textContent)).toEqual(['구멍 Ø8']);
    expect(body.querySelector<HTMLInputElement>('input[aria-label="X 범위 — 최대"]')!.value).toBe('600');
    // 옆면 구멍(가공 3)을 누르면 그 가공을 고른다
    const items = [...body.querySelectorAll<HTMLButtonElement>('.warn-item')];
    expect(items.map((b) => b.querySelector('.ln')!.textContent)).toEqual(['가공 3', '가공 4']);
    items[0]!.click();
    expect(app.doc!.selKey).toBe('2');
    expect(api.state.selLine).toBe(mprOps(app.doc!.scene)[2]!.line);
    // 공구 지름 바꾸기 → 'panel:' 열쇠로 기억
    const dia = body.querySelector<HTMLInputElement>('input[aria-label="구멍 Ø8 지름"]')!;
    dia.value = '10';
    dia.dispatchEvent(new Event('change'));
    await until(settled);
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 'panel:D8': { diameter: 10 } });
    // 128차: 바꾼 판재 공구도 원래 파일 지름(구멍 지름 8)을 출처 칸 안 손가락 기기 안내 줄로
    expect(sourceCells(root)).toEqual([['사용자 값', '파일 값 Ø8', ['P', 'hint coarse-only', '파일 값 Ø8']]]);
    // 가공 그림을 빼면 가공 그물도 뺀다
    await api.setSim(true, { paths: false });
    await until(() => FakeViewer().scenes[FakeViewer().scenes.length - 1]!.meshes.every((m) => !m.id.startsWith('mpr-op-')) && settled());
    ids = FakeViewer().scenes[FakeViewer().scenes.length - 1]!.meshes.map((m) => m.id);
    expect(ids.every((id) => id.startsWith('sim-'))).toBe(true);
  });

  it('574차: 표 밑·깎기 상태 밑의 저장 단추 — 가공·구멍 표 CSV, 깎은 모양 STL(계산 중이면 받지 않고 알린다, 끄면 없음)', async () => {
    const start = (['createObjectURL', 'revokeObjectURL'] as const).map((k) => [k, Object.getOwnPropertyDescriptor(URL, k)] as const);
    const made: Blob[] = [];
    const saved: [string, number][] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (b: Blob) => `blob:x/${made.push(b)}` });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: () => {} });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push([this.download, made.at(-1)!.size]);
    });
    onTestFinished(() => {
      click.mockRestore();
      for (const [k, d] of start) d ? Object.defineProperty(URL, k, d) : delete (URL as unknown as Record<string, unknown>)[k];
    });
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    api.togglePanel(true);
    const btn = (label: string): HTMLButtonElement | undefined => [...root.querySelectorAll<HTMLButtonElement>('.panel-body .share-actions button')].find((b) => b.textContent === label);
    api.setPanelTab('ops');
    await until(() => !!btn('가공 표 CSV로 저장'));
    btn('가공 표 CSV로 저장')!.click();
    await until(() => saved.length === 1);
    btn('구멍 표 CSV로 저장')!.click();
    await until(() => saved.length === 2);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    expect(btn('깎은 모양 STL로 저장')).toBeUndefined();
    const on = api.setSim(true);
    await until(() => !!btn('깎은 모양 STL로 저장'));
    if (!settled()) {
      btn('깎은 모양 STL로 저장')!.click();
      expect(vi.mocked(toast).mock.calls.map((c) => toastText(c[0]))).toContain('소재를 깎는 중입니다. 계산이 끝난 뒤 저장하십시오.');
    }
    await on;
    await until(settled);
    btn('깎은 모양 STL로 저장')!.click();
    await until(() => saved.length === 3);
    expect(saved.map((x) => x[0])).toEqual(['p-operations.csv', 'p-holes.csv', 'p-stock.stl']);
    // 판 600 × 400 × 19에서 구멍 Ø8 × 10과 포켓 100 × 50 × 10을 뺀 부피(칸 크기만큼의 차 안)
    const said = vi.mocked(toast).mock.calls.map((c) => String(toastText(c[0]))).find((t) => t.startsWith('깎은 모양을 STL로'))!;
    const volume = Number(/부피 ([\d,.]+) mm³/.exec(said)![1]!.replaceAll(',', ''));
    expect(Math.abs(volume - (600 * 400 * 19 - Math.PI * 160 - 50_000))).toBeLessThan(4000);
    expect(saved[2]![1]).toBe(84 + 50 * Number(/삼각형 ([\d,]+)개/.exec(said)![1]!.replaceAll(',', '')));
  });

  it('555차: 공구 번호(TNO)로 뚫는 드릴뿐인 MPR도 깎고, 깎기 탭 공구 행 T11에 넣은 지름으로 다시 깎는다(기억) — 가공 탭·따라가기는 구멍 축 선을 강조', async () => {
    const { app, root } = makeApp();
    await open(app, 't.mpr', PANEL_MPR.replace(/<112[^]*$/, '!\n').replace('DU="8"', 'TNO="11"'));
    const api = window.opencadApp!;
    api.togglePanel(true);
    // 가공 탭 줄을 누르면 554차 구멍 축 선(원기둥 그물 없음)을 강조한다
    api.setPanelTab('ops');
    const row = root.querySelector<HTMLTableRowElement>('.panel-body table tbody tr')!;
    row.click();
    expect(app.doc!.scene.meshes.some((m) => m.id === 'mpr-op-0')).toBe(false);
    expect(app.doc!.selKey).toBe('0');
    expect(app.doc!.highlight).toEqual(['mpr-op-0']);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    expect(api.state.sim!.blocked).toBeNull();
    expect(api.state.sim!.panel).toEqual({ items: 1, skipped: {}, disabled: 0 });
    await until(() => !!root.querySelector('.panel-body table.sim-tools tbody tr'));
    expect(root.querySelector('.panel-body table.sim-tools tbody td')!.textContent).toBe('T11');
    expect(sourceCells(root)).toEqual([['기본값', null, null]]);
    const inits = FakeWorker.inits.length;
    const dia = root.querySelector<HTMLInputElement>('.panel-body input[aria-label="T11 지름"]')!;
    expect(dia.value).toBe('6');
    dia.value = '10';
    dia.dispatchEvent(new Event('change'));
    await until(settled);
    expect(FakeWorker.inits.length).toBe(inits + 1);
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 'panel:T11': { diameter: 10 } });
    expect(sourceCells(root)).toEqual([['사용자 값', null, null]]);
  });

  it('163차: 시뮬레이션하지 않은 가공의 까닭 머리(굵은 까닭 글 — 바로 밑 그 까닭의 가공 목록 머리)는 글 모양만이 아니라 제목 요소 — 묶음 제목(h3) 밑 단계 4(h4), 모양(여백·굵은 까닭 글·흐린 수)은 그대로', async () => {
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    await until(() => root.querySelector('.panel-body')!.textContent!.includes('시뮬레이션하지 않은 가공 2개'));
    const sec = [...root.querySelectorAll<HTMLElement>('.panel-body .prop-group')].find((g) => g.querySelector('h3')?.textContent === '시뮬레이션하지 않은 가공 2개')!;
    // 까닭마다 머리 하나(PANEL_SKIP_TEXT 열쇠 차례): 제목 요소 h4, 글은 그대로(굵은 까닭 b + 흐린 수)
    const heads = [...sec.querySelectorAll<HTMLElement>('.sim-skip-head')];
    expect(heads.map((e) => [e.tagName, e.querySelector('b')?.textContent, e.querySelector('.dim')?.textContent])).toEqual([
      ['H4', PANEL_SKIP_TEXT.side, '1개'],
      ['H4', PANEL_SKIP_TEXT.bottom, '1개'],
    ]);
    // 머리 바로 다음이 그 까닭의 가공 목록(옆면 구멍 = 가공 3, 아랫면 = 가공 4)
    expect(heads.map((e) => [e.nextElementSibling?.tagName, [...(e.nextElementSibling?.querySelectorAll('.ln') ?? [])].map((x) => x.textContent)])).toEqual([
      ['UL', ['가공 3']],
      ['UL', ['가공 4']],
    ]);
    // 묶음 안 그 밖의 제목은 묶음 제목 h3 하나(까닭 머리는 그 밑 단계 — 다른 시험의 `.panel-body h3` 목록에 끼지 않음)
    expect([...sec.querySelectorAll('h1, h2, h3, h5, h6')].map((e) => e.textContent)).toEqual(['시뮬레이션하지 않은 가공 2개']);
    // 모양: jsdom은 CSS를 그리지 않아 styles.css 글로 본다(view-tools 160~162차 꼴 — 주석과 @media 덩어리를 뺀 맨 바깥 규칙).
    // 브라우저 기본 h4는 굵게·위아래 여백 1.33em(글자 크기는 정하지 않아 감싼 글 그대로) — 여백은 이 클래스가 덮고, 굵기는 감싼 글을 이어받아 흐린 수는 보통·까닭 글(b)만 굵게(p 때와 같음)
    const css = readFileSync(join(__dirname, '../../src/app/styles.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    const decl = (body: string): Record<string, string> =>
      Object.fromEntries(body.split(';').map((d) => d.split(':')).filter((p) => p.length > 1).map(([k, ...v]) => [k!.trim(), v.join(':').trim()]));
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sels: m[1]!.split(',').map((s) => s.trim()), body: decl(m[2]!) }));
    expect(rules.filter((r) => r.sels.includes('.sim-skip-head')).map((r) => r.body)).toEqual([{ margin: '8px 0 2px', 'overflow-wrap': 'anywhere', 'font-weight': 'inherit' }]);
    // h4를 따로 꾸미는 규칙은 없다(묶음 제목 `.prop-group h3` 꼴이 까닭 머리에 걸리지 않음)
    expect(rules.filter((r) => r.sels.some((s) => /(^|[\s>+~(])h4(?![\w-])/.test(s)))).toEqual([]);
  });

  it('판 윗면 가공이 없는 판재 파일은 까닭과 목록만', async () => {
    const { app, root } = makeApp();
    await open(app, 's.mpr', '[H\nVERSION="4.0 Alpha"\n_BSX=600\n_BSY=400\n_BSZ=19\n\n<103 \\BohrHoriz\\\nXA="0"\nYA="100"\nZA="9.5"\nDU="8"\nTI="30"\nBM="XP"\n!\n');
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => root.querySelector('.panel-body')!.textContent!.includes('시뮬레이션하지 않음'));
    expect(api.state.sim!.blocked).toBe(SIM_BLOCK_TEXT['panel-none']);
    expect(root.querySelector('.panel-body')!.textContent).toContain('시뮬레이션하지 않은 가공 1개');
    expect(simMeshes()).toEqual([]);
    expect(app.doc!.kind).toBe('mpr');
  });

  it('선반·기울인 평면 프로그램은 시뮬레이션하지 않고 까닭을 보인다', async () => {
    const { app, root } = makeApp();
    await open(app, 't.nc', 'G21 G90\nG0 X0 Y0 Z5\nG68.2 X0 Y0 Z0 I0 J30 K0\nG53.1\nG1 X10 F100\nM30\n');
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => root.querySelector('.panel-body')!.textContent!.includes('시뮬레이션하지 않음'));
    const body = root.querySelector('.panel-body')!;
    expect(body.textContent).toContain(SIM_BLOCK_TEXT.tilt);
    expect(body.querySelector('.sim-block button')!.textContent).toBe('3번 줄');
    expect(api.state.sim!.blocked).toBe(SIM_BLOCK_TEXT.tilt);
    expect(simMeshes()).toEqual([]);
    expect(FakeWorker.made).toBeGreaterThanOrEqual(0);
  });

  it('581차: 기운 구간이 섞인 프로그램은 똑바로 선 이동만 깎고, 깎지 않은 이동 수와 첫 줄을 켤 때와 깎기 탭에 늘 보인다. 그 뒤의 닿음은 따로 적는다', async () => {
    const { app, root } = makeApp();
    const crash = (y: number): string => `G0 X10 Y${y} Z50\nG0 Z-2\nG0 X25\nG0 Z50\n`;
    // 611차: 자리를 아는 기울인 평면 뒤의 닿음은 그 면이 깎은 것까지 빼고 보아 확실하다. 회전축만 돌린 면은 부품의 어디인지 모른다
    // 647차: 소재를 어림한 문서라, 한 바퀴를 돌아 그 안이 틀림없는 소재여야 급속이 지난다고 한다
    const tilted = (on: string, off: string): string => `G21 G90\nT1 M6 (D10)\nG0 X0 Y0 Z50\nG1 Z-3 F100\nG1 X40\nG1 Y30\nG1 X0\nG1 Y0\nG0 Z50\n${crash(12)}${on}G0 X5 Y5 Z20\nG1 Z-2 F100\nG1 X10\nG0 Z60\n${off}${crash(24)}M30\n`;
    const text = tilted('G0 B30\nM8\n', 'G0 B0\nM9\n');
    await open(app, 't.nc', text);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    vi.mocked(toast).mockClear();
    await api.setSim(true);
    await until(settled);
    // 582차: 기운 구간도 한 면이라 고른 면(똑바로 선 면)을 말하고, 다른 면의 이동 수는 깎기 탭에
    const line = '고른 면 하나만 깎은 모양입니다.';
    expect(vi.mocked(toast).mock.calls.map(([m]) => toastText(m))).toEqual(['고른 면 하나만 깎은 모양입니다: 똑바로 선 면']);
    expect([api.state.sim!.blocked, api.state.sim!.skipped, api.state.sim!.rapidEvents > 0, simMeshes().length > 0]).toEqual([null, 2, true, true]);
    const body = root.querySelector('.panel-body')!;
    await until(() => body.textContent!.includes('확실하지 않은 닿음'));
    const p = body.querySelector('.sim-block')!;
    expect(p.textContent).toBe(`${line} 4번 줄 다른 면의 절삭 이동 2개는 깎지 않았습니다.`);
    expect(body.textContent).not.toContain('시뮬레이션하지 않음');
    const list = (title: string): string[] => [...[...body.querySelectorAll('.prop-group')].find((g) => g.querySelector('h3')!.textContent!.startsWith(title))!.querySelectorAll('.warn-item')].map((b) => `${b.querySelector('.ln')!.textContent} ${b.querySelector('.msg')!.textContent!.split(' ')[0]}`);
    // 앞의 급속은 확실하고(11·12번 줄), 기운 구간 뒤의 급속은 확실하지 않다(23·24번 줄)
    expect([list('급속 이동이 소재를 지남 2곳'), list('확실하지 않은 닿음 2곳')]).toEqual([['11번 줄 깊이', '12번 줄 깊이'], ['23번 줄 급속', '24번 줄 급속']]);
    p.querySelector('button')!.click();
    expect(api.state.selLine).toBe(3);
    await open(app, 'p.nc', tilted('G68.2 X0 Y0 Z0 I0 J30 K0\nG53.1\n', 'G69\nG0 A0 B0 C0\n'));
    api.setPanelTab('sim');
    await until(() => settled() && body.textContent!.includes('급속 이동이 소재를 지남 4곳'));
    expect([list('급속 이동이 소재를 지남 4곳').length, body.textContent!.includes('확실하지 않은 닿음')]).toEqual([4, false]);
    await open(app, 't.nc', text);
    api.setPanelTab('sim');
    await until(() => settled() && body.textContent!.includes('확실하지 않은 닿음'));
    // 깎기를 끄면 줄은 남고 목록은 없다. 기운 구간이 없는 문서에서는 둘 다 없다
    await api.setSim(false);
    await until(() => !body.textContent!.includes('확실하지 않은 닿음'));
    expect(body.querySelector('.sim-block')!.textContent).toContain(line);
    vi.mocked(toast).mockClear();
    await open(app, 'a.nc', ncSampleProgram());
    await api.setSim(true);
    await until(settled);
    expect([api.state.sim!.skipped, body.querySelector('.sim-block'), vi.mocked(toast).mock.calls.length]).toEqual([0, null, 0]);
  });

  /**
   * 582차: 면(공구 방향)을 골라 그 면만 깎는다. 같은 포켓을 똑바로 선 면·30° 평면·B90에 적은 프로그램이라 어느 면을 골라도 소재 상자(면의 좌표)는 같고,
   * 그물과 자루 핀에는 그 면을 공작물 자리로 돌려 놓는 행렬이 붙는다(회전축만 돌린 면은 적힌 X·Y·Z 그대로라 없다)
   */
  it('582차: 깎을 면을 고르면 그 면의 이동만 처음부터 다시 깎고, 고른 면 하나라는 말과 다른 면의 이동 수를 늘 보인다. 소재 상자는 면마다 따로다', async () => {
    const { app, root } = makeApp();
    const pocket = 'G0 X0 Y0 Z50\nG0 Z2\nG1 Z-3 F100\nG1 X40\nG1 Y20\nG0 Z50\n';
    const text = `G21 G90\nT1 M6 (D10)\n${pocket}G68.2 X100 Y0 Z0 I0 J30 K0\nG53.1\n${pocket}G1 X10 F100\nG69\nG0 A0 B0 C0\nG0 Z50\nG0 B90\n${pocket}G1 X50 B80\nM30\n`;
    await open(app, 't.nc', text);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    const body = root.querySelector('.panel-body')!;
    const pick = (): HTMLSelectElement => body.querySelector('select[aria-label="깎을 면"]')!;
    const stock = (): string[] => ['X 범위 — 최소', 'X 범위 — 최대', 'Y 범위 — 최소', 'Y 범위 — 최대', 'Z 범위(바닥 ~ 윗면) — 최대'].map((l) => [...body.querySelectorAll('input')].find((i) => i.getAttribute('aria-label') === l)!.value);
    const matrices = (): (number[] | null)[] =>
      (FakeViewer().scene as unknown as { meshes: { id: string }[] }).meshes
        .filter((m) => m.id.startsWith('sim-'))
        .map((m) => (m as { matrix?: Float64Array }).matrix ?? null)
        .map((m) => m && Array.from(m, (v) => Math.round(v * 1e6) / 1e6 + 0));
    expect([...pick().options].map((o) => o.textContent)).toEqual(['모든 면을 합친 모양 · 면 2개', '똑바로 선 면 · 절삭 이동 3개 · 5번 줄', '공구 기움 30° (0, -0.5, 0.866) · 절삭 이동 4개 · 13번 줄', '회전축 B90° · 절삭 이동 3개 · 24번 줄']);
    expect(body.querySelector('.sim-block')!.textContent).toBe('고른 면 하나만 깎은 모양입니다. 5번 줄 다른 면의 절삭 이동 7개는 깎지 않았습니다.');
    expect(body.textContent).toContain('어느 면에도 넣지 못한 절삭 이동 1개도 깎지 않았습니다.');
    expect([api.state.sim!.faces!.at, api.state.sim!.skipped, new Set(matrices())]).toEqual(['up', 8, new Set([null])]);
    const own = stock().slice(4);

    // 30° 평면(목록의 첫째는 610차의 합친 모양): 소재 상자는 그 면의 좌표, 그물은 손셈한 자리(원점 100, 0, 0 · X 둘레 30°)
    const go = async (k: number): Promise<void> => {
      const inits = FakeWorker.inits.length;
      pick().value = pick().options[k + 1]!.value;
      pick().dispatchEvent(new Event('change'));
      expect(FakeWorker.inits.length).toBe(inits + 1);
      await until(() => settled() && matrices().every((x) => (k === 1) === !!x));
    };
    await go(1);
    const [c, s] = [Math.sqrt(3) / 2, 0.5];
    const m = [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 100, 0, 0, 1].map((v) => Math.round(v * 1e6) / 1e6 + 0);
    expect(matrices().length).toBeGreaterThan(1);
    for (const x of matrices()) expect(x).toEqual(m);
    const box = stock();
    expect([box[4], Number(box[0]) < 0 && Number(box[1]) > 40 && Number(box[1]) < 60]).toEqual([own[0], true]);
    expect(FakeWorker.inits.at(-1)!.moves.back).toHaveLength(12);
    expect([api.state.sim!.skipped, pick().selectedIndex, body.textContent!.includes('소재 상자의 X·Y·Z는 고른 면의 좌표입니다')]).toEqual([7, 2, true]);
    expect(body.querySelector('.sim-block')!.textContent).toBe('고른 면 하나만 깎은 모양입니다. 13번 줄 다른 면의 절삭 이동 6개는 깎지 않았습니다.');

    // 이 면에 직접 넣은 상자는 이 면의 것이다
    const x0 = body.querySelector<HTMLInputElement>('input[aria-label="X 범위 — 최소"]')!;
    x0.value = '-33.5';
    x0.dispatchEvent(new Event('change'));
    await until(settled);
    await go(2);
    // B90의 상자는 30° 면과 같은 이동(뒤의 X10 말고)이라 같다. 그물은 적힌 X·Y·Z 그대로
    expect([stock(), new Set(matrices())]).toEqual([box, new Set([null])]);
    expect(body.textContent).toContain('회전축을 돌린 면은 적힌 X·Y·Z 그대로 그립니다');
    await go(1);
    expect(stock()).toEqual(['-33.5', ...box.slice(1)]);

    // 저장할 때도 고른 면 하나라고 말한다
    vi.mocked(toast).mockClear();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const made = [URL.createObjectURL, URL.revokeObjectURL];
    Object.assign(URL, { createObjectURL: () => 'blob:x/1', revokeObjectURL: () => {} });
    try {
      [...body.querySelectorAll('button')].find((b) => b.textContent === '깎은 모양 STL로 저장')!.click();
      await until(() => vi.mocked(toast).mock.calls.some(([t]) => String(toastText(t)).startsWith('저장한 STL은 고른 면 하나만 깎은 모양입니다.')));
    } finally {
      click.mockRestore();
      Object.assign(URL, { createObjectURL: made[0], revokeObjectURL: made[1] });
    }

    // 다른 문서를 열면 처음 고르는 면으로 돌아온다
    await open(app, 'b.nc', text);
    await until(settled);
    expect([api.state.sim!.faces!.at, FakeWorker.inits.at(-1)!.moves.back]).toEqual(['up', undefined]);
  });

  /**
   * 610차: 다 깎은 부품의 모양. 정육면체의 윗면과 +X면(원점 X20, Z-20)에 같은 홈을 파고, 회전축만 돌린 면이 하나 더 있다 — 그 면은 부품의 어디인지 글에 없어 빼고 말한다.
   * 저장한 부피의 답은 손셈이다: 직접 넣은 40 × 40 × 40에서 폭 9 · 깊이 8인 홈 둘을 뺀 것
   */
  it('610차: 「모든 면을 합친 모양」을 고르면 자리를 아는 면을 한 소재에서 모두 깎아 보이고 STL로 저장한다. 뺀 면과 어림의 크기를 말하고, 면 하나로 돌아올 수 있다', async () => {
    stopClock();
    const { app, root } = makeApp();
    const slot = 'G0 X0 Y-40 Z50\nZ2\nG1 Z-8 F100\nY40\nG0 Z50\n';
    const text = `G21 G90\nT1 M6 (D9)\n${slot}G68.2 X20 Y0 Z-20 I90 J90 K0\nG53.1\nG0 X-40 Y0 Z50\nZ2\nG1 Z-8 F100\nX40\nG0 Z50\nG69\nG0 A0 B0 C0\nG0 Z50\nG0 B90\n${slot}M30\n`;
    await open(app, 'w.nc', text);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    const body = root.querySelector('.panel-body')!;
    const pick = (): HTMLSelectElement => body.querySelector('select[aria-label="깎을 면"]')!;
    const choose = (value: string): void => {
      pick().value = value;
      pick().dispatchEvent(new Event('change'));
    };
    const words = (): string[] => [...body.querySelectorAll('.sim-block')].map((p) => p.textContent!);
    expect(body.textContent).toContain('다 깎은 부품의 모양은 「깎을 면」에서 「모든 면을 합친 모양」을 고르면 보입니다.');
    FakeWorker.joins.length = 0;
    choose('whole');
    await until(() => settled() && simMeshes()[0] === 'sim-whole-0');
    // 옆에서 깎는 쪽(+X)의 겉은 그 면의 원점, 나머지는 반지름 4.5 + 여유(긴 쪽 80의 4%)
    expect([FakeWorker.joins.map((j) => [j.ids, j.box.max]), simMeshes(), api.state.sim!.faces!.at]).toEqual([[[[0, 1], [20, 47.7, 0]]], ['sim-whole-0', 'sim-whole-1', 'sim-whole-2'], 'whole']);
    expect(words()).toEqual(['면 2개에서 깎은 것을 한 소재에서 모두 걷어 낸 모양입니다.', expect.stringContaining('회전축만 돌린 면 1개(절삭 이동 2개)는 뺐습니다.')]);
    expect([...body.querySelectorAll('.sim-block + ul li')].map((l) => l.textContent!.trim())).toEqual(['똑바로 선 면 · 절삭 이동 2개', '공구 기움 90° (1, 0, 0) · 절삭 이동 2개']);
    expect([body.querySelector('.sim-status')!.textContent!.split(' · ')[0], /어림의 크기: 칸이 [\d.]+ mm라/.test(body.textContent!), body.textContent!.includes('급속 이동이 소재를 지남')]).toEqual(['면 2개에서 깎은 모양을 합쳤습니다', true, false]);

    // 소재 상자를 직접 넣으면 다시 합친다. 저장한 STL의 부피는 40 × 40 × 40에서 9 × 8 × 40 홈 둘을 뺀 것
    await api.setSim(true, { stock: { min: [-20, -20, -40], max: [20, 20, 0] }, res: 256 });
    await until(() => settled() && FakeWorker.joins.length > 1 && api.state.sim!.shown);
    vi.mocked(toast).mockClear();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const made = [URL.createObjectURL, URL.revokeObjectURL];
    let blob: Blob | null = null;
    Object.assign(URL, { createObjectURL: (b: Blob) => ((blob = b), 'blob:x/1'), revokeObjectURL: () => {} });
    const toasts = (): string[] => vi.mocked(toast).mock.calls.map(([t]) => String(toastText(t)));
    try {
      [...body.querySelectorAll('button')].find((b) => b.textContent === '깎은 모양 STL로 저장')!.click();
      await until(() => toasts().some((t) => t.startsWith('깎은 모양을 STL로')));
    } finally {
      click.mockRestore();
      Object.assign(URL, { createObjectURL: made[0], revokeObjectURL: made[1] });
    }
    const said = toasts().find((t) => t.startsWith('깎은 모양을 STL로'))!;
    const volume = Number(/부피 ([\d,.]+)/.exec(said)![1]!.replaceAll(',', ''));
    expect([Math.abs(volume / (40 ** 3 - 2 * 9 * 8 * 40) - 1) < 0.003, toasts().some((t) => t.startsWith('회전축만 돌린 면 1개'))], said).toEqual([true, true]);
    expect(blob!.size).toBeGreaterThan(84);

    // 색을 바꾸면 다시 합치지 않는다. 면 하나로 돌아오면 그 면만 깎는다
    const joins = FakeWorker.joins.length;
    await api.setSim(true, { color: 'stock' });
    await until(() => new Set((FakeViewer().scene as unknown as { meshes: { id: string; color: number[] }[] }).meshes.filter((m) => /^sim-whole-[12]$/.test(m.id)).map((m) => m.color.join())).size === 1);
    choose('up');
    await until(() => settled() && simMeshes().every((id) => !id.startsWith('sim-whole')));
    expect([FakeWorker.joins.length, api.state.sim!.faces!.at, words()[0]!.startsWith('고른 면 하나만 깎은 모양입니다.')]).toEqual([joins, 'up', true]);
    await api.setSim(true, { color: 'depth', res: 'auto' });
  });

  /**
   * 611차: 급속과 홀더가 닿는지를 다른 면에서도 깎인 소재로 본다. 윗면의 홈(Z −24까지, X를 따라 온 길이) 앞뒤에 +X면에서 급속으로 들어간다: 홈 앞의 것과 홈 아래로 걸친 것만 닿고,
   * 회전축만 돌린 면(부품의 어디인지 모름) 뒤의 것은 따로 적는다. 구멍을 뚫는 공구의 홀더(날 끝에서 20, 지름 14)도 홈 안에서는 닿지 않고 홈 밖에서만 닿는다
   */
  it('611차: 다른 면이 이미 깎은 자리를 지나는 급속과 홀더는 목록에 없고, 아직 깎지 않은 자리와 합친 모양에서는 목록과 3D에 나온다', async () => {
    stopClock();
    localStorage.setItem('opencad-nc.sim.tools', JSON.stringify({ 2: { holderAt: 20, holderDia: 14 } }));
    const { app, root } = makeApp();
    const side = (body: string): string => `G68.2 X20 Y0 Z-20 I90 J90 K0\nG53.1\n${body}G69\nG0 A0 B0 C0\n`;
    const poke = (y: number, tag: string): string => `G0 X0 Y${y} Z50\nG0 Z-30 (${tag})\nG0 Z50\n`;
    const trench = 'T1 M6 (D16)\nG0 X-40 Y0 Z50\nG1 Z-24 F100\nX40\nG0 Z50\n';
    const drill = (y: number, tag: string): string => `G0 X0 Y${y} Z50\nG1 Z-30 F100 (${tag})\nG0 Z50\n`;
    const text = `G21 G90\nT2 M6 (D6)\n${side(poke(8, 'A'))}${trench}T2 M6\n${side(poke(8, 'B') + poke(-4, 'C') + drill(8, 'D') + drill(-12, 'E'))}G0 B90\n${trench}G0 B0\nT2 M6\n${side(poke(-14, 'F'))}M30\n`;
    await open(app, 'w.nc', text);
    const line = (tag: string): string => `${text.split('\n').findIndex((l) => l.includes(`(${tag})`)) + 1}번 줄`;
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    // 소재는 40 × 40 × 40(똑바로 선 면의 상자가 합친 모양의 것이다). 닿는 줄은 칸의 크기와 상관없으므로 성긴 해상도로 본다: 자동이면 CI의 느린 기계에서 한 번의 셈이 8초를 넘는다
    await api.setSim(true, { res: 256, stock: { min: [-20, -20, -40], max: [20, 20, 0] } });
    await until(settled);
    const body = root.querySelector('.panel-body')!;
    const choose = (at: number): void => {
      const pick: HTMLSelectElement = body.querySelector('select[aria-label="깎을 면"]')!;
      pick.selectedIndex = at;
      pick.dispatchEvent(new Event('change'));
    };
    const list = (title: string): string[] => [...([...body.querySelectorAll('.prop-group')].find((g) => g.querySelector('h3')?.textContent!.startsWith(title))?.querySelectorAll('.warn-item') ?? [])].map((b) => b.querySelector('.ln')!.textContent!);
    const all = (): string[][] => ['급속 이동이 소재를 지남', '자루·홀더가 소재에 닿음', '확실하지 않은 닿음'].map(list);
    const pins = (): string[] => (FakeViewer().current?.meshes ?? []).map((m) => m.id).filter((id) => id.startsWith('sim-hits'));
    // 급속으로 들어간 데는 홀더도 함께 닿는다
    const want = [['A', 'C'], ['A', 'C', 'E'], ['F', 'F']].map((l) => l.map(line));
    // 목록의 첫째는 합친 모양, 다음은 처음 나온 차례(+X면은 구멍이 처음 깎는 이동이라 홈 다음)
    choose(2);
    await until(() => settled() && list('급속').length > 0);
    expect(all()).toEqual(want);
    expect(body.textContent).toContain('이 면의 소재 상자 밖에서 닿는 곳은 「모든 면을 합친 모양」에 나옵니다.');
    choose(0);
    await until(() => settled() && simMeshes()[0] === 'sim-whole-0' && list('급속').length > 0);
    expect(all()).toEqual(want);
    expect([pins(), api.state.sim!.bodyHits, body.textContent!.includes('지금 재생 자리까지')]).toEqual([['sim-hits-1'], 3, false]);
    [...body.querySelectorAll<HTMLElement>('.warn-item')].find((b) => b.querySelector('.ln')!.textContent === line('C'))!.click();
    expect(`${api.state.selLine + 1}번 줄`).toBe(line('C'));
    await api.setSim(false, { res: 'auto' });
    localStorage.removeItem('opencad-nc.sim.tools');
  });

  /**
   * 550차: 깎기를 켠 채 시뮬레이션하지 않는 문서(기울인 평면·판 윗면 가공 없음)를 열거나 선반으로 다시 읽으면 「소재 깎기」 메뉴는 체크된 채 깎은 모양이 없고
   * 알림도 없었다(까닭은 패널을 열어 깎기 탭으로 가야 보임) — 켤 때(setOn)와 같은 알림 「시뮬레이션하지 않음 — 까닭」. 깎는 문서·꺼진 깎기는 알림 없음
   */
  it('550차: 깎기를 켠 채 시뮬레이션하지 않는 문서를 열거나 다시 읽으면 켤 때와 같은 까닭 알림 — 메뉴 체크는 그대로(켜짐), 깎는 문서·꺼진 깎기는 알림 없음', async () => {
    const { app, root } = makeApp();
    await open(app, 'a.nc', ncSampleProgram());
    const api = window.opencadApp!;
    await api.setSim(true);
    await until(settled);
    const said = (): unknown[] =>
      vi
        .mocked(toast)
        .mock.calls.map(([m]) => toastText(m))
        .filter((m) => typeof m === 'string' && m.startsWith('시뮬레이션하지 않음'));
    const checked = (): (string | null)[] => simItems(root).map((b) => b.getAttribute('aria-checked'));
    vi.mocked(toast).mockClear();
    // 기울인 평면(G68.2) — 연 문서
    expect(await open(app, 't.nc', 'G21 G90\nG0 X0 Y0 Z5\nG68.2 X0 Y0 Z0 I0 J30 K0\nG53.1\nG1 X10 F100\nM30\n')).toBe(true);
    expect([said(), api.state.sim!.on, api.state.sim!.blocked, checked()]).toEqual([[`시뮬레이션하지 않음 — ${SIM_BLOCK_TEXT.tilt}`], true, SIM_BLOCK_TEXT.tilt, ['true', 'true']]);
    // 판 윗면 가공이 없는 판재
    expect(await open(app, 's.mpr', '[H\nVERSION="4.0 Alpha"\n_BSX=600\n_BSY=400\n_BSZ=19\n\n<103 \\BohrHoriz\\\nXA="0"\nYA="100"\nZA="9.5"\nDU="8"\nTI="30"\nBM="XP"\n!\n')).toBe(true);
    expect(said()).toEqual([`시뮬레이션하지 않음 — ${SIM_BLOCK_TEXT.tilt}`, `시뮬레이션하지 않음 — ${SIM_BLOCK_TEXT['panel-none']}`]);
    // 깎는 문서로 돌아오면 알림 없이 다시 깎음
    vi.mocked(toast).mockClear();
    await open(app, 'a.nc', ncSampleProgram());
    await until(settled);
    expect(said()).toEqual([]);
    // 같은 문서를 선반으로 다시 읽음(정보 탭 기계 설정·판단 띠 — reparse)
    await app.reparse({ lathe: true });
    // 614차: 선반이면 막지 않고 회전체로 깎는다(tests/app/turn614.test.ts)
    expect([said(), api.state.sim!.blocked, api.state.sim!.turn !== null, checked()]).toEqual([[], null, true, ['true', 'true']]);
    // 꺼진 깎기는 알리지 않음
    await api.setSim(false);
    vi.mocked(toast).mockClear();
    await open(app, 't2.nc', 'G21 G90\nG0 X0 Y0 Z5\nG0 X20 Y10\nM30\n');
    expect([said(), api.state.sim!.on]).toEqual([[], false]);
  });
});

describe('판 너머 고르기에서 멈출 포켓·홈 메시(27차 — 코어 0.24.0 setItemPickOpaque)', () => {
  it('판재 문서 장면을 올릴 때마다 반투명 포켓 메시만 켜고(판·구멍은 아님), 판을 뺀 소재 장면에서는 켜지 않는다', async () => {
    const { app } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    const pocket = app.doc!.scene.meshes.filter((m) => m.id.startsWith('mpr-op-') && m.color[3] < 1).map((m) => m.id);
    expect(pocket).toEqual(['mpr-op-1']);
    expect(app.doc!.scene.meshes.find((m) => m.id === 'mpr-board')!.color[3]).toBeLessThan(1);
    expect([...FakeViewer().pickOpaque]).toEqual(pocket);
    // 29차(코어 0.27.0): 포켓(MPR 사각 포켓 — 상자)의 뚜껑(윗면 높이 19의 +w 면 두 삼각형)만 판 너머 고르기에서 지나간다
    const lid = [...FakeViewer().pickThrough];
    expect(lid).toEqual([['mpr-op-1', [{ start: 2, count: 2 }]]]);
    const n = FakeViewer().scenes.length;
    await api.setSim(true);
    await until(settled);
    expect(FakeViewer().scenes.length).toBeGreaterThan(n);
    // 소재 장면: 판을 빼고 소재(불투명) 위에 가공 그물을 겹친다 — 측정은 예전처럼 겹친 그물을 지나 소재를 고른다
    expect(FakeViewer().scenes.at(-1)!.meshes.map((m) => m.id)).toContain('mpr-op-1');
    expect([...FakeViewer().pickOpaque]).toEqual([]);
    expect([...FakeViewer().pickThrough]).toEqual([]);
    await api.setSim(false);
    await until(() => simMeshes().length === 0);
    // 문서 장면을 다시 올리면(setScene이 겉모습을 비운다) 다시 켠다
    expect(FakeViewer().scenes.at(-1)).toBe(app.doc!.scene);
    expect([...FakeViewer().pickOpaque]).toEqual(pocket);
    expect([...FakeViewer().pickThrough]).toEqual(lid);
    // G-code 문서(공작물 상자 — 반투명)는 켜지 않는다
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    expect(FakeViewer().scenes.at(-1)).toBe(app.doc!.scene);
    expect([...FakeViewer().pickOpaque]).toEqual([]);
    expect([...FakeViewer().pickThrough]).toEqual([]);
  });

  it('보기에서 누르기: 판이 있는 문서 장면은 판 너머 고르기(구멍을 누르면 그 가공), 소재 장면은 예전처럼 가장 앞 면(겹친 포켓 메시를 누르면 그 가공)', async () => {
    // jsdom에는 없다(가공 탭에서 고른 줄을 보이게 할 때 부른다)
    const proto = Element.prototype as { scrollIntoView?: unknown };
    const had = proto.scrollIntoView;
    proto.scrollIntoView = () => {};
    onTestFinished(() => {
      proto.scrollIntoView = had;
    });
    const { app } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    const v = FakeViewer();
    // 29차(코어 0.26.0): 앱은 판 너머 알림 하나에 가장 앞 고르기(e.front)를 함께 받는다
    expect(v.picks.map((k) => [k.through, k.front])).toEqual([[true, true]]);
    const mesh = (id: string) => ({ kind: 'mesh', id, index: 0, point: [0, 0, 0] });
    v.click(mesh('mpr-board'), mesh('mpr-op-0'));
    expect(app.doc!.selKey).toBe('0');
    expect(app.doc!.highlight).toEqual(['mpr-op-0']);
    // 뒤에 아무것도 없으면 두 고르기가 같다(판)
    v.click(mesh('mpr-board'), mesh('mpr-board'));
    expect(app.doc!.selKey).toBeNull();
    expect(app.doc!.highlight).toEqual(['mpr-board']);
    await api.setSim(true);
    await until(settled);
    v.click(mesh('mpr-op-1'), mesh('sim-tile-0-0'));
    expect(app.doc!.selKey).toBe('1');
    await api.setSim(false);
    await until(() => simMeshes().length === 0);
    v.click(mesh('mpr-board'), mesh('mpr-op-1'));
    expect(app.doc!.selKey).toBe('1');
    v.click(mesh('mpr-board'), mesh('mpr-op-0'));
    expect(app.doc!.selKey).toBe('0');
  });
});

describe('판재 가공 하나씩 따라가기', () => {
  it('가공 차례: 이동 차례로 처음 나온 가공마다 한 걸음(판 밖 영역은 빼고), k걸음 = k번째 걸음의 첫 이동 앞', () => {
    const op = Int32Array.of(-1, 3, 3, 3, 5, 5, 3, 7);
    const steps = panelOpSteps({ count: op.length, op });
    expect(steps).toEqual([
      { op: 3, move: 1 },
      { op: 5, move: 4 },
      { op: 7, move: 7 },
    ]);
    expect(panelStepTarget(steps, 0, 8)).toEqual({ move: 1, frac: 0 });
    expect(panelStepTarget(steps, 2, 8)).toEqual({ move: 7, frac: 0 });
    expect(panelStepTarget(steps, 3, 8)).toEqual({ move: 8, frac: 0 });
  });

  it('깎기 탭의 처음·다음·이전·막대·끝까지로 가공 k개까지 깎고 지금 가공을 고르며, 패널을 닫으면 3D 보기 아래 띠(측정 중엔 숨김)', async () => {
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    const end = api.state.sim!.at!.move;
    expect(api.state.sim!.step).toBeNull();
    await until(() => !!root.querySelector('.panel-body .sim-steps'));
    const box = (): Element => root.querySelector('.panel-body .sim-steps')!;
    const btn = (label: string, scope: Element = box()): HTMLButtonElement => scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    const text = (sel: string, scope: Element = box()): string => scope.querySelector(sel)!.textContent!;
    expect(text('.ss-count')).toBe('2 / 2');
    expect(text('.ss-name')).toBe('모든 가공');
    // 모든 가공에서도 다음 가공은 누를 수 있다(첫 가공부터 — 아래에서 확인)
    expect(btn('다음 가공').disabled).toBe(false);
    expect(btn('모든 가공 깎기(끝까지)').disabled).toBe(true);
    // 단추는 측정 띠와 같은 38px 꼴(mb-btn)
    expect([...box().querySelectorAll('button')].every((b) => b.classList.contains('mb-btn'))).toBe(true);
    // 처음: 깎기 전(판 그대로) — 고른 것 지움
    api.selectLine(0);
    btn('처음으로(깎기 전)').click();
    await until(() => settled() && api.state.sim!.at!.move < end);
    expect(api.state.sim!.step).toEqual({ at: 0, count: 2, op: null, strip: false });
    expect(app.doc!.selKey).toBeNull();
    const t0 = api.state.sim!.at!.move;
    expect(text('.ss-name')).toBe('깎기 전');
    expect(btn('이전 가공').disabled).toBe(true);
    expect(root.querySelector('.sim-status')!.textContent).toMatch(/^가공 0 \/ 2개까지 깎았습니다 · /);
    // 다음: 첫 가공(수직 구멍)까지 — 그 가공을 고른다
    btn('다음 가공').click();
    await until(() => settled() && api.state.sim!.at!.move > t0);
    expect(api.state.sim!.step).toMatchObject({ at: 1, count: 2, op: 0 });
    expect(app.doc!.selKey).toBe('0');
    expect(text('.ss-count')).toBe('1 / 2');
    expect(text('.ss-name')).toMatch(/^가공 1 · /);
    const t1 = api.state.sim!.at!.move;
    expect(t1).toBeLessThan(end);
    // 막대 끝(2): 두 가공 모두 — 지금 가공은 포켓
    const range = box().querySelector<HTMLInputElement>('input[type=range]')!;
    expect(range.max).toBe('2');
    range.value = '2';
    range.dispatchEvent(new Event('input'));
    await until(() => settled() && api.state.sim!.at!.move === end);
    expect(api.state.sim!.step).toMatchObject({ at: 2, op: 1 });
    expect(app.doc!.selKey).toBe('1');
    expect(btn('다음 가공').disabled).toBe(true);
    btn('이전 가공').click();
    await until(() => settled() && api.state.sim!.at!.move === t1);
    // 패널을 닫으면 3D 보기 아래 띠(같은 단추), 측정 중에는 숨김
    api.togglePanel(false);
    const strip = root.querySelector<HTMLElement>('.play-strip.sim-steps')!;
    expect(strip.hidden).toBe(false);
    expect(api.state.sim!.step!.strip).toBe(true);
    expect(text('.ss-count', strip)).toBe('1 / 2');
    btn('다음 가공', strip).click();
    await until(() => settled() && api.state.sim!.at!.move === end);
    expect(text('.ss-count', strip)).toBe('2 / 2');
    // (가짜 뷰어는 측정 모드를 스스로 바꾸지 않는다 — 코어처럼 켜고 끈다)
    FakeViewer().measureMode = true;
    app.toggleMeasure(true);
    expect(strip.hidden).toBe(true);
    FakeViewer().measureMode = false;
    app.toggleMeasure(false);
    expect(strip.hidden).toBe(false);
    // ✕: 따라가기를 끝내고(끝까지) 띠를 거둔다
    btn('하나씩 따라가기 끝내기(모든 가공)', strip).click();
    expect(api.state.sim!.step).toBeNull();
    expect(strip.hidden).toBe(true);
    // ← →: 끝까지 보고 있으면 뒤로는 마지막 가공 앞(1), 앞으로는 하나씩(재생 막대의 한 이동씩과 같은 차례)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(api.state.sim!.step).toMatchObject({ at: 1, count: 2 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(api.state.sim!.step).toMatchObject({ at: 2 });
    btn('하나씩 따라가기 끝내기(모든 가공)', strip).click();
    // 모든 가공에서 깎기 탭의 다음 가공: 첫 가공부터(→ 키, G-code 재생 띠의 다음 이동과 같은 차례)
    api.togglePanel(true);
    await until(() => !!root.querySelector('.panel-body .sim-steps'));
    expect(text('.ss-name')).toBe('모든 가공');
    expect(btn('다음 가공').disabled).toBe(false);
    btn('다음 가공').click();
    expect(api.state.sim!.step).toMatchObject({ at: 1, count: 2, op: 0 });
    expect(text('.ss-count')).toBe('1 / 2');
    await until(() => settled() && api.state.sim!.at!.move === t1);
    // 자동 확인: setSim(true, { step })
    await api.setSim(true, { step: 1 });
    await until(() => settled() && api.state.sim!.at!.move === t1);
    // 끄면 따라가기도 끝
    await api.setSim(false);
    expect(api.state.sim!.step).toBeNull();
    expect(strip.hidden).toBe(true);
  });

  it('120차: 키보드로 누른 따라가기 단추가 막히면 초점을 반대쪽으로 가는 단추로 옮긴다(깎기 탭·3D 보기 아래 띠 — 막히지 않거나 초점이 단추 밖이면 그대로)', async () => {
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    const end = api.state.sim!.at!.move;
    await until(() => !!root.querySelector('.panel-body .sim-steps'));
    const box = (): Element => root.querySelector('.panel-body .sim-steps')!;
    const btn = (label: string, scope: Element = box()): HTMLButtonElement => scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    /** 키보드 누름: 초점을 두고 Enter(단추는 click 사건) */
    const press = (b: HTMLButtonElement): void => {
      b.focus();
      b.click();
    };
    // 처음으로: 누르면 처음·이전이 막힌다 → 다음 가공으로(막힌 단추에 남으면 HTML focus fixup이 초점을 문서로 옮긴다)
    press(btn('처음으로(깎기 전)'));
    expect(btn('처음으로(깎기 전)').disabled).toBe(true);
    expect(btn('이전 가공').disabled).toBe(true);
    expect(document.activeElement).toBe(btn('다음 가공'));
    await until(() => settled() && api.state.sim!.at!.move < end);
    // 막히지 않으면 그대로, 끝에 닿아 다음이 막히면 이전 가공으로
    btn('다음 가공').click();
    expect(api.state.sim!.step).toMatchObject({ at: 1 });
    expect(document.activeElement).toBe(btn('다음 가공'));
    await until(settled);
    btn('다음 가공').click();
    expect(api.state.sim!.step).toMatchObject({ at: 2 });
    expect(btn('다음 가공').disabled).toBe(true);
    expect(document.activeElement).toBe(btn('이전 가공'));
    await until(() => settled() && api.state.sim!.at!.move === end);
    // 끝까지: 누르면 그 단추가 막힌다 → 이전 가공으로
    press(btn('모든 가공 깎기(끝까지)'));
    expect(api.state.sim!.step).toBeNull();
    expect(btn('모든 가공 깎기(끝까지)').disabled).toBe(true);
    expect(document.activeElement).toBe(btn('이전 가공'));
    // 막대(초점이 단추 밖)는 그대로
    const range = box().querySelector<HTMLInputElement>('input[type=range]')!;
    range.focus();
    range.value = '0';
    range.dispatchEvent(new Event('input'));
    expect(api.state.sim!.step).toMatchObject({ at: 0 });
    expect(btn('처음으로(깎기 전)').disabled).toBe(true);
    expect(document.activeElement).toBe(range);
    await until(() => settled() && api.state.sim!.at!.move < end);
    // 3D 보기 아래 띠도 같다(✕는 띠에서 막히지 않는다)
    api.togglePanel(false);
    const strip = root.querySelector<HTMLElement>('.play-strip.sim-steps')!;
    expect(strip.hidden).toBe(false);
    press(btn('다음 가공', strip));
    expect(document.activeElement).toBe(btn('다음 가공', strip));
    await until(settled);
    btn('다음 가공', strip).click();
    expect(api.state.sim!.step).toMatchObject({ at: 2 });
    expect(document.activeElement).toBe(btn('이전 가공', strip));
    await until(() => settled() && api.state.sim!.at!.move === end);
    btn('이전 가공', strip).click();
    expect(document.activeElement).toBe(btn('이전 가공', strip));
    await until(settled);
    btn('이전 가공', strip).click();
    expect(api.state.sim!.step).toMatchObject({ at: 0 });
    expect(btn('이전 가공', strip).disabled).toBe(true);
    expect(document.activeElement).toBe(btn('다음 가공', strip));
    await until(() => settled() && api.state.sim!.at!.move < end);
  });

  it('178차: 3D 보기 아래 띠의 ✕(하나씩 따라가기 끝내기)를 키보드로 눌러 띠가 숨으면 초점을 3D 보기로(연 버튼이 도구 막대에 없다 — ←→가 다시 여는 곳) — 초점이 띠 밖이면 그대로', async () => {
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    // 코어 캔버스는 키보드 초점을 받는다(tabIndex 0 — 가짜 뷰어는 캔버스만 만든다)
    const canvas = FakeViewer().canvas;
    canvas.tabIndex = 0;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    await api.setSim(true, { step: 1 });
    await until(settled);
    api.togglePanel(false);
    const strip = root.querySelector<HTMLElement>('.play-strip.sim-steps')!;
    expect(strip.hidden).toBe(false);
    const close = strip.querySelector<HTMLButtonElement>('button[aria-label="하나씩 따라가기 끝내기(모든 가공)"]')!;
    // 키보드로 누른 ✕: 따라가기를 끝내 띠가 숨으면(jsdom은 focus fixup이 없어 숨은 ✕에 초점이 남는다 — 브라우저는 문서로 보낸다) 3D 보기로
    close.focus();
    close.click();
    expect(api.state.sim!.step).toBeNull();
    expect(strip.hidden).toBe(true);
    expect(document.activeElement).toBe(canvas);
    // 3D 보기에서 →: 첫 가공부터 다시 따라가 띠가 다시 열린다
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(api.state.sim!.step).toMatchObject({ at: 1 });
    expect(strip.hidden).toBe(false);
    await until(settled);
    // 초점이 띠 밖(도구 막대 「패널」)이면 ✕로 띠가 숨어도 그대로
    const out = root.querySelector<HTMLButtonElement>('.toolbar .tbtn[aria-label="패널"]')!;
    out.focus();
    expect(document.activeElement).toBe(out);
    close.click();
    expect(api.state.sim!.step).toBeNull();
    expect(strip.hidden).toBe(true);
    expect(document.activeElement).toBe(out);
  });

  it('181차: 읽는 동안 덮개가 뜨면 3D 보기 아래 따라가기 띠도 숨기고(덮개 동안 다시 맞춰도 숨은 채 — 덮개 상태는 host로) 걷히면 다시 보인다 — 띠가 덮개 밑에 비쳐 Tab으로 닿고 눌렸다', async () => {
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    await api.setSim(true, { step: 1 });
    await until(settled);
    api.togglePanel(false);
    const strip = root.querySelector<HTMLElement>('.play-strip.sim-steps')!;
    const busy = root.querySelector<HTMLElement>('.busy')!;
    expect(strip.hidden).toBe(false);
    expect(api.state.sim!.step).toMatchObject({ at: 1, strip: true });
    // 해석을 풀 때까지 쥔다(덮개가 남는다 — 가짜 해석기 인스턴스의 open만 이 시험 동안 바꾼다)
    const client = (app as unknown as { client: { open: (...a: unknown[]) => Promise<unknown> } }).client;
    const real = client.open;
    let release = (): void => {};
    client.open = (...a) => new Promise((r) => (release = () => r(real.apply(client, a))));
    try {
      // 다른 파일 열기: 덮개가 뜨면 따라가기 띠도 숨는다(따라가는 자리는 그대로)
      const next = open(app, 'q.mpr', PANEL_MPR);
      expect(busy.hidden).toBe(false);
      expect(strip.hidden).toBe(true);
      expect(api.state.sim!.step).toMatchObject({ at: 1, strip: false });
      // 덮개 동안 띠를 다시 맞추는 길(패널 닫기 — 재생 띠와 함께 따라가기 띠도 맞춘다)이 와도 숨은 채
      api.togglePanel(false);
      expect(strip.hidden).toBe(true);
      // 「취소」: 덮개가 걷히면 그 자리 그대로 다시 보인다
      busy.querySelector<HTMLButtonElement>('.busy-cancel')!.click();
      expect(busy.hidden).toBe(true);
      expect(strip.hidden).toBe(false);
      expect(strip.querySelector('.ss-count')!.textContent).toBe('1 / 2');
      release();
      expect(await next).toBe(false);
    } finally {
      client.open = real;
    }
  });

  it('189차: 좁은 화면 3D 보기 아래 따라가기 띠(깎기 조각이 나중에 붙임 — play-strip sim-steps)는 앱이 재는 띠(liftToasts·ResizeObserver) 밖이라 이름이 감겨 높아지면(두 줄 122px·세 줄 140px) 해석 판단 띠(바닥 140px)·알림(바닥 160px)이 띠 맨 위를 덮던 것을 — 붙일 때 host로 알려 재생·측정 띠와 같이 관찰하고 잰다(WCAG 1.4.10·2.4.11, 관찰은 한 번 — 띠는 떼지 않고 숨기기만)', async () => {
    // 앱 ResizeObserver(3D 보기 아래 띠를 보는 것)를 가려낸다: 만든 관찰자마다 콜백과 관찰한 칸
    const ros: { cb: () => void; els: Element[] }[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly r: { cb: () => void; els: Element[] };
        constructor(cb: () => void) {
          this.r = { cb, els: [] };
          ros.push(this.r);
        }
        observe(el: Element): void {
          this.r.els.push(el);
        }
        disconnect(): void {}
      },
    );
    const { app, root } = makeApp();
    await open(app, 'p.mpr', PANEL_MPR);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    // 패널을 닫고 →: 앱 refreshPlayStrip을 지나지 않고 깎기 조각(← → 키 → stepBy → setStep)이 띠를 처음 붙이는 길
    api.togglePanel(false);
    expect(root.querySelector('.play-strip.sim-steps')).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(api.state.sim!.step).toMatchObject({ at: 1, strip: true });
    const view = root.querySelector<HTMLElement>('.view')!;
    const strip = view.querySelector<HTMLElement>(':scope > .play-strip.sim-steps')!;
    const notice = view.querySelector<HTMLElement>(':scope > .notice-bar')!;
    // 판재 문서라 G-code 재생 띠는 없고, 측정 중이 아니라 측정 띠도 없다 — 아래 띠는 따라가기 띠 하나
    const others = [':scope > .play-strip:not(.sim-steps)', ':scope > .measure-bar'].map((s) => view.querySelector<HTMLElement>(s)!.hidden);
    expect([strip.hidden, others]).toEqual([false, [true, true]]);
    const band = ros.find((r) => r.els.includes(view))!;
    expect(band.els.filter((e) => e === view || e === notice)).toHaveLength(2);
    // jsdom은 CSS를 그리지 않아 styles.css 글로 본다(view-tools 188차 꼴): 주석을 뺀 글의 맨 바깥 규칙과 좁은 화면 덩어리(@media (max-width: 759.98px))
    const raw = readFileSync(join(__dirname, '../../src/app/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const media = /@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g;
    const decl = (b: string): Record<string, string> =>
      Object.fromEntries(b.split(';').map((d) => d.split(':')).filter((p) => p.length > 1).map(([k, ...v]) => [k!.trim(), v.join(':').trim()]));
    const parse = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sels: m[1]!.split(',').map((s) => s.trim()), body: decl(m[2]!) }));
    const pick = (rules: ReturnType<typeof parse>, sel: string): Record<string, string> => Object.assign({}, ...rules.filter((r) => r.sels.includes(sel)).map((r) => r.body));
    const wide = parse(raw.replace(media, ''));
    const narrow = [...raw.matchAll(media)].filter((m) => m[1]!.trim() === '(max-width: 759.98px)').flatMap((m) => parse(m[2]!));
    const o = (sel: string): Record<string, string> => pick(wide, sel);
    const px = (v?: string | null): number => parseFloat(v ?? '0') || 0;
    const nums = (v: string): number[] => v.split(' ').map(px);
    // 띠 칸(sim.ts buildSteps): 정보 줄(걸음 수·이름)·버튼 줄·위치 막대 — .play-strip 뒤에 오는 .sim-steps가 같은 세기라 사이(gap)는 6px
    expect([...strip.children].map((e) => e.className || e.tagName)).toEqual(['ps-info', 'ps-acts', 'INPUT']);
    const ss = { ...o('.play-strip'), ...o('.sim-steps') };
    const info = o('.sim-steps .ps-info');
    const bodyLh = Number(/\/([\d.]+)/.exec(o('body').font!)![1]);
    const btnH = px(o('.mb-btn').height);
    expect([raw.indexOf('\n.play-strip {') < raw.indexOf('\n.sim-steps {'), ss.padding, ss.border, ss.gap, info.gap, info['font-size'], info['flex-wrap'], bodyLh, btnH]).toEqual([
      true,
      '6px 8px',
      '1px solid var(--border-soft)',
      '6px',
      '2px 10px',
      '12.5px',
      'wrap',
      1.45,
      38,
    ]);
    // 판단 띠·알림 규칙은 이 띠에도 걸린다(클래스 play-strip) — 바닥 140·160px과 앱이 넣는 값 가운데 큰 쪽
    const rule = pick(narrow, '.view:has(.play-strip:not([hidden])) .notice-bar').bottom!;
    const toastRule = o('body:has(.play-strip:not([hidden])) .toasts').bottom!;
    expect([strip.matches('.play-strip:not([hidden])'), rule, toastRule]).toEqual([true, 'max(140px, var(--notice-clear, 0px))', 'max(calc(160px + env(safe-area-inset-bottom, 0px)), var(--toast-clear, 0px))']);
    const floor = Number(/^max\((\d+)px, var\(--notice-clear, 0px\)\)$/.exec(rule)![1]);
    const toastFloor = Number(/^max\(calc\((\d+)px/.exec(toastRule)![1]);
    // 띠 높이: 여백·테두리 + 정보 줄(이름 줄 k: 1 = 걸음 수와 한 줄, 2 = 이름이 다음 줄, 3 = 이름이 두 줄 …, 줄 사이 2) + 사이 둘 + 버튼 + 위치 막대(Chrome 기본 어림 16 + margin 2·2 — 188차 재생 띠와 같은 어림)
    const RANGE = 16 + 2 * 2;
    const stripH = (k: number): number =>
      2 * nums(ss.padding!)[0]! + 2 * px(ss.border) + k * px(info['font-size']) * bodyLh + (k > 1 ? nums(info.gap!)[0]! : 0) + 2 * px(ss.gap) + btnH + RANGE;
    // 띠 자리 흉내(188차 꼴): 3D 보기 아래끝 VB(상태 막대 26px 위), 띠는 3D 보기 아래 10px. jsdom은 CSS 사용자 속성을 담지 않으므로 넣는 값을 본다
    const VB = innerHeight - 26;
    const box = (top: number, h: number): DOMRect => ({ top, bottom: top + h, height: h, left: 8, right: 312, width: 304, x: 8, y: top, toJSON: () => ({}) }) as DOMRect;
    view.getBoundingClientRect = () => box(VB - 400, 400);
    const setView = vi.spyOn(view.style, 'setProperty');
    const setBody = vi.spyOn(document.body.style, 'setProperty');
    onTestFinished(() => {
      setView.mockRestore();
      setBody.mockRestore();
    });
    const last = (spy: typeof setView, name: string): string | undefined => spy.mock.calls.filter((c) => c[0] === name).at(-1)?.[1] as string | undefined;
    // 판단 띠(한 줄 — 띠가 보이면 글을 한 줄로 접음: 버튼 32 + 여백 10 + 테두리 2)는 그때까지 넣은 --notice-clear로 놓인 자리를 잰다
    const NH = 44;
    notice.getBoundingClientRect = () => box(VB - Math.max(floor, px(last(setView, '--notice-clear'))) - NH, NH);
    /** 따라가기 띠(높이 h)를 3D 보기 아래 10px에 두고 크기 알림 → [판단 띠 아래끝 − 띠 위끝, 알림 바닥 − 창 아래에서 잰 위끝(판단 띠가 보이면 판단 띠, 아니면 따라가기 띠)] */
    const place = (h: number): [number, number] => {
      strip.getBoundingClientRect = () => box(VB - 10 - h, h);
      band.cb();
      const b = Math.max(floor, px(last(setView, '--notice-clear')));
      const top = notice.hidden ? VB - 10 - h : VB - b - NH;
      return [b - 10 - h, Math.max(toastFloor, px(last(setBody, '--toast-clear'))) - (innerHeight - top)];
    };
    const bad: string[] = [];
    const seen: number[][] = [];
    for (const hide of [false, true]) {
      notice.hidden = hide;
      for (const k of [1, 2, 3, 4]) {
        const h = stripH(k);
        const [gap, toast] = place(h);
        if (gap < 8 || toast < 7.5) bad.push(`이름 ${k}줄${hide ? '(판단 띠 숨김)' : ''}: 띠 ${h} 판단 띠 틈 ${gap.toFixed(3)} 알림 틈 ${toast.toFixed(3)}`);
        seen.push([h, gap, toast]);
      }
    }
    // 이름 줄 수 모두에서 판단 띠 아래끝이 띠 위끝보다 8px 넘게 위, 알림은 판단 띠(숨으면 띠) 위끝 위(반올림 — 7.5 넘게)
    expect(bad).toEqual([]);
    // 손셈 자리값 [띠 높이, 판단 띠 틈, 알림 틈]: 이름 한 줄은 바닥 140·160 그대로, 두 줄부터 판단 띠는 띠 맨 위 10px 위(반올림), 알림은 판단 띠 위 8px(판단 띠가 숨으면 띠 위 8px — 반올림)
    expect(seen).toEqual(
      [
        [102.125, 27.875, 8],
        [122.25, 9.75, 8],
        [140.375, 9.625, 8],
        [158.5, 10.5, 8],
        [102.125, 27.875, 21.875],
        [122.25, 9.75, 7.75],
        [140.375, 9.625, 7.625],
        [158.5, 10.5, 8.5],
      ].map((r) => r.map((v) => expect.closeTo(v, 6))),
    );
    // 관찰은 붙일 때 한 번: ✕로 숨으면 크기 알림에서 건너뛰어(다른 띠가 없으면) 두 값 0px, →로 다시 따라가도 같은 띠라 관찰이 늘지 않는다(떼지 않고 숨기기만 — 새는 관찰 없음)
    expect(ros.filter((r) => r.els.includes(strip)).map((r) => r.els.filter((e) => e === strip).length)).toEqual([1]);
    strip.querySelector<HTMLButtonElement>('button[aria-label="하나씩 따라가기 끝내기(모든 가공)"]')!.click();
    expect(strip.hidden).toBe(true);
    band.cb();
    expect([last(setView, '--notice-clear'), last(setBody, '--toast-clear')]).toEqual(['0px', '0px']);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect([strip.hidden, view.querySelectorAll('.sim-steps').length, ros.filter((r) => r.els.includes(strip)).map((r) => r.els.filter((e) => e === strip).length)]).toEqual([false, 1, [1]]);
    await until(settled);
  });
});

describe('장면 합치기·번역', () => {
  it('공작물 상자(nc-stock)를 빼고 소재 메시를 더하며 범위를 넓힌다', () => {
    const base = { name: 'a', units: 'mm' as const, meshes: [{ id: 'nc-stock', positions: new Float32Array(9), color: [1, 1, 1, 1] as const }], lines: [{ id: 'nc-cut-1', positions: new Float32Array(6) }], points: [], bounds: { min: [0, 0, -1] as [number, number, number], max: [10, 10, 5] as [number, number, number] } };
    const m = { id: 'sim-walls', positions: new Float32Array(9), color: [1, 1, 1, 1] as const };
    const s = composeSimScene(base, [m], false, { min: [-5, 0, -20], max: [10, 12, 0] });
    expect(s.meshes.map((x) => x.id)).toEqual(['sim-walls']);
    expect(s.lines).toEqual([]);
    expect(s.bounds).toEqual({ min: [-5, 0, -20], max: [10, 12, 5] });
    expect(composeSimScene(base, [m], true, null).lines.length).toBe(1);
    // 판재: 판 그물은 늘 빼고, 가공 그물(mpr-op-*)은 가공 그림을 보일 때만
    const panel = { ...base, meshes: [{ id: 'mpr-board', positions: new Float32Array(9), color: [1, 1, 1, 1] as const }, { id: 'mpr-op-0', positions: new Float32Array(9), color: [1, 1, 1, 1] as const }] };
    expect(composeSimScene(panel, [m], true, null).meshes.map((x) => x.id)).toEqual(['mpr-op-0', 'sim-walls']);
    expect(composeSimScene(panel, [m], false, null).meshes.map((x) => x.id)).toEqual(['sim-walls']);
  });

  it('메시 하나씩 바꾸기와 장면 전체: 바뀐 바이트가 장면 전체의 반을 넘으면 장면 전체', () => {
    const tile = { id: 'sim-tile-0-0', positions: new Float32Array(30), colors: new Float32Array(30), indices: new Uint32Array(12), color: [1, 1, 1, 1] as const };
    expect(sumBytes([tile])).toBe(30 * 4 * 2 + 12 * 4);
    expect(sumBytes([{ id: 'nc-cut-1', positions: new Float32Array(6), name: 'x' }])).toBe(24);
    // 공구 경로가 작고 조각이 모두 바뀜 → 장면 전체. 큰 공구 경로(수십만 이동) 또는 조각 몇 개 → 그물만
    expect(fullSceneCheaper(100, 10, 100)).toBe(true);
    expect(fullSceneCheaper(100, 300, 100)).toBe(false);
    expect(fullSceneCheaper(10, 10, 100)).toBe(false);
  });

  it('판재 공구 이름: 구멍 지름, 공구 번호, 경로 폭', () => {
    expect(panelToolLabel({ key: 'D8', type: 'drill', diameter: 8 })).toBe('구멍 Ø8');
    expect(panelToolLabel({ key: 'T101', type: 'router', tno: 101 })).toBe('T101');
    // 555차: 지름 없이 공구 번호로 뚫는 구멍 — 전에는 「구멍 Ø」
    expect(panelToolLabel({ key: 'T11', type: 'drill', tno: 11 })).toBe('T11');
    expect(panelToolLabel({ key: 'T101', type: 'router', tno: 101, diameter: 12 })).toBe('T101 Ø12');
    expect(panelToolLabel({ key: 'R12', type: 'router', diameter: 12 })).toBe('경로 Ø12');
    expect(panelToolLabel({ key: 'R', type: 'router' })).toBe('경로(지름 모름)');
  });

  it('새 화면 글은 네 언어 사전에 있다', () => {
    const texts = [
      '깎기',
      '소재 깎기',
      SIM_GROUP,
      ...Object.values(SIM_BLOCK_TEXT),
      '소재 깎기 시뮬레이션',
      '깎인 소재 보이기',
      '공구 경로도 보이기',
      '재생 막대를 따라 공구가 소재를 깎은 모양을 그립니다(앞으로 감기는 이어서, 되감기는 저장점에서 다시 계산).',
      '꺼져 있습니다 — 켜면 재생 막대를 따라 소재를 깎아 보입니다.',
      '시뮬레이션하지 않음',
      '3축(공구 방향 Z) 높이 지도로 깎은 근사 결과입니다. 칸보다 작은 모양과 공구 아래로 파인 곳(언더컷)은 보지 않습니다. 공구 자루·홀더가 소재에 닿는지는 아래 「자루·홀더 치수」를 적은 공구만 봅니다.',
      '자루·홀더 치수',
      '자루',
      '홀더',
      '자루·홀더가 닿은 곳',
      '자루·홀더가 소재에 닿음 {0}곳',
      '{0} 날 길이',
      '{0} 자루 지름',
      '{0} 홀더까지',
      '{0} 홀더 지름',
      '공구 없음 날 길이',
      '공구 없음 자루 지름',
      '공구 없음 홀더까지',
      '공구 없음 홀더 지름',
      '날 길이({0})',
      '자루 지름({0})',
      '홀더까지({0})',
      '홀더 지름({0})',
      '적은 공구만 자루와 홀더가 남은 소재에 닿는지 봅니다(급속 포함). 자루는 날 길이와 자루 지름, 홀더는 공구 끝에서 홀더 아랫면까지의 길이와 홀더 지름을 둘 다 적어야 봅니다. 빈칸이면 보지 않습니다. 공구 번호별로 이 브라우저에 기억합니다.',
      '깊이는 그 순간의 소재에 파고든 길이로, 그만큼 길이가 모자랍니다. 닿은 자리는 3D에 자홍색 뿔로 표시합니다(지금 재생 자리까지).',
      '지금 재생 자리까지 닿는 곳을 찾지 못했습니다.',
      '자루 치수를 적지 않은 공구 {0}개는 자루를 보지 않았습니다.',
      '홀더 치수를 적지 않은 공구 {0}개는 홀더를 보지 않았습니다.',
      '공구 {0}개는 자루가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.',
      '공구 {0}개는 홀더가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.',
      '닿지 않는데 알리지 않도록 옆으로 {0} {1}(칸 두 개)보다 얕게 닿는 곳은 놓칠 수 있습니다. 소재 상자가 실제와 같아야 맞고, 바이스와 고정구는 아래 「고정구」에 놓은 것만 따로 봅니다.',
      '급속이 깎은 자리는 빨갛게 그립니다(지금 재생 자리까지).',
      '소재',
      'X 범위',
      'Y 범위',
      'Z 범위(바닥 ~ 윗면)',
      '정한 곳',
      '직접 정함',
      '프로그램의 공작물(BLK FORM)',
      '절삭 범위에서 추정',
      '자동은 절삭 범위(공구 중심)에 공구 반지름과 여유를 더하고, Z0 아래를 깎으면 Z0을 윗면으로 봅니다. 바꾸면 처음부터 다시 계산합니다.',
      '자동으로',
      '격자·색',
      '해상도(긴 변 칸)',
      '격자',
      '깊이로',
      '소재 색',
      '자동은 기기(휴대폰은 낮게)와 프로그램 크기로 정합니다. 칸이 많을수록 또렷하지만 계산과 메모리가 늘어납니다.',
      '평 엔드밀',
      '볼 엔드밀',
      '불 노즈',
      '드릴·V 날',
      '파일 값',
      '사용자 값',
      '기본값',
      '모서리 R · 끝 각',
      '출처',
      '파일(공구 주석·공구 정의)에서 알 수 없는 값은 기본값(평 엔드밀 Ø6 mm · 0.25 inch)입니다. 바꾼 값은 공구 번호별로 이 브라우저에 기억하고 파일 값보다 먼저 씁니다.',
      '기억 지우기',
      '불러오는 중…',
      '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).',
      // 판재
      ...Object.values(PANEL_SKIP_TEXT),
      '판 윗면 가공으로 판을 깎은 모양을 그립니다.',
      '꺼져 있습니다 — 켜면 판 윗면 가공으로 판을 끝까지 깎아 보입니다.',
      '가공 그림도 보이기',
      '해석한 구멍·홈·포켓·윤곽 그림을 함께 그립니다.',
      '판 윗면에서 위→아래로 하는 가공(수직 구멍·홈·포켓·자유 형상 포켓·윤곽)을 3축 높이 지도로 깎은 근사 결과입니다. 구멍은 구멍 지름의 평 끝 공구로, 홈·포켓은 파일이 정한 모양 그대로(공구 모서리 R 없이), 윤곽은 공구 보정(왼쪽·오른쪽)을 넣어 깎습니다. 칸보다 작은 모양은 보지 않습니다.',
      '판 크기(LA·BR·DI)',
      '판 정보(길이·폭·두께)',
      '가공 범위에서 추정',
      '자동은 판 크기(원점 = 판 왼쪽 앞 아래 모서리)입니다. 직사각형이 아닌 판은 외곽선 밖을 바닥 색으로 그립니다. 바꾸면 처음부터 다시 계산합니다.',
      '공구',
      '구멍은 파일의 구멍 지름, 경로는 파일의 공구 폭(PGI·XML)을 씁니다. 공구 번호만 있는 MPR 윤곽·드릴처럼 지름을 모르면 기본값(평 엔드밀 Ø6 mm · 0.25 inch)이니 지름을 넣으십시오. 홈·포켓은 공구 없이 파일의 모양 그대로 깎습니다. 바꾼 값은 이 브라우저에 기억합니다.',
      '누르면 그 가공을 고릅니다',
      '경로(지름 모름)',
      // 판재 가공 하나씩 따라가기(13차)
      '가공 하나씩 따라가기',
      '가공 목록 차례대로 한 가공씩 깎아 봅니다. 지금 가공은 가공 그림(가공 그림도 보이기)과 가공 탭에서 강조합니다. 패널을 닫으면 3D 보기 아래에 같은 버튼이 남습니다.',
      '처음으로(깎기 전)',
      '이전 가공',
      '다음 가공',
      '하나씩 따라가기 끝내기(모든 가공)',
      '모든 가공 깎기(끝까지)',
      '끝까지',
      '깎은 가공 수',
      '모든 가공',
      '깎기 전',
      // 582차 면 하나만 깎기
      '깎을 면',
      '똑바로 선 면',
      '고른 면 하나만 깎은 모양입니다.',
      '면마다 공구가 그 면에 수직이라고 보고 셈합니다. 여러 면에서 깎은 모양을 합치지 않아 다른 면에서 깎인 자리에도 소재가 남아 보입니다.',
      '회전축을 돌린 면은 적힌 X·Y·Z 그대로 그립니다(테이블이 도는 기계).',
      '소재 상자의 X·Y·Z는 고른 면의 좌표입니다(Z가 공구 쪽).',
      '저장한 STL은 고른 면 하나만 깎은 모양입니다. 깎지 않은 이동의 자리에는 소재가 남아 있습니다.',
    ];
    const samples = [
      '다른 면의 절삭 이동 1,203개는 깎지 않았습니다.',
      '어느 면에도 넣지 못한 절삭 이동 3개도 깎지 않았습니다. 회전축과 함께 도는 이동, 방향을 모르는 이동, 면이 바뀐 뒤 출발점을 모르는 이동입니다.',
      '절삭이 적은 면 12개는 목록에 넣지 않았습니다.',
      '고른 면의 이동을 끝까지 깎았습니다 · 0.07초',
      '소재 계산 중 45%',
      '계산하는 중… 12%',
      '전체 프로그램을 깎았습니다 · 0.07초',
      '이동 5 / 77까지 깎았습니다 · 0.08초',
      '급속 이동이 소재를 지남 3곳',
      '… 5개 더 보기',
      '해석 경고에 이미 있는 줄 2곳은 뺐습니다.',
      '깊이 1.2 mm',
      '1,024 × 752칸 · 칸 0.147 mm',
      '지름(mm)',
      '파일 값 Ø10',
      'X 범위 — 최소',
      'T2 종류',
      'T2 지름',
      'T3 끝 각(도)',
      'T3 모서리 R',
      '시뮬레이션하지 않음 — 선반 프로그램의 깎은 모양은 견주지 않습니다.',
      '시뮬레이션을 계산하지 못했습니다: out of memory',
      '시뮬레이션을 불러오지 못했습니다: x',
      '시뮬레이션하지 않은 가공 3개',
      '가공 12',
      '꺼진 가공 2개는 깎지 않습니다.',
      '구멍 Ø8',
      '경로 Ø12',
      '구멍 Ø8 종류',
      '구멍 Ø8 지름',
      '구멍 Ø8 끝 각(도)',
      '구멍 Ø8 모서리 R',
      '경로 Ø12 종류',
      '경로 Ø12 지름',
      '경로 Ø12 끝 각(도)',
      '경로 Ø12 모서리 R',
      '경로(지름 모름) 종류',
      '경로(지름 모름) 지름',
      '경로(지름 모름) 끝 각(도)',
      '경로(지름 모름) 모서리 R',
      'T101 Ø12 종류',
      '시뮬레이션하지 않음 — 판 윗면에서 위→아래로 깎는 가공이 없어 시뮬레이션할 것이 없습니다.',
      '가공 3 / 12개까지 깎았습니다 · 0.01초',
      '가공 0 / 2개까지 깎았습니다 · 0초',
    ];
    const faces = [
      '똑바로 선 면 · 절삭 이동 3개 · 5번 줄',
      '회전축 A30° B-90° · 절삭 이동 1,203개 · 1,008번 줄',
      '공구 기움 30° (0, -0.5, 0.866) · G55 · 절삭 이동 3개 · 5번 줄',
      '회전축 B90° · G54.1 P3 · 절삭 이동 3개 · 5번 줄',
      '고른 면 하나만 깎은 모양입니다: 똑바로 선 면',
      '고른 면 하나만 깎은 모양입니다: 회전축 B90° · G55',
      '고른 면 하나만 깎은 모양입니다: 공구 기움 30° (0, -0.5, 0.866) · G55',
      '모든 면을 합친 모양 · 면 12개',
      '면 3개에서 깎은 모양을 합쳤습니다 · 0.52초',
      '어림의 크기: 칸이 0.2 mm라 벽은 칸 하나 안에서 비스듬하고, 두 면이 만나는 모서리는 0.4 mm까지 무디거나 어긋날 수 있습니다. 그보다 얇은 턱은 남은 살이 아닐 수 있습니다.',
    ];
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) {
      for (const t of texts) {
        expect(catalogs[lang]?.[t], `${lang}: ${t}`).toBeTruthy();
        expect(translate(t, lang), `${lang}: ${t}`).not.toMatch(/[가-힣]/);
      }
      for (const t of samples) expect(translate(t, lang), `${lang}: ${t}`).not.toMatch(/[가-힣]/);
      // 틀이 잡은 면 이름까지(uiText)
      for (const t of faces) expect(translate(t, lang, true), `${lang}: ${t}`).not.toMatch(/[가-힣]/);
    }
  });
});

/**
 * 169차: 깎기 탭 소재 범위·공구 지름·모서리 R·끝 각 칸은 빈 칸·0 이하(공구 칸)·읽지 못한 글(브라우저가 빈 값으로 돌리고 validity.badInput — 쉼표 소수 등)을
 * 말없이 무시해(계산은 앞 값) 칸 글이 쓰는 값과 달라도 알 길이 없었다(WCAG 3.3.1). 정보 탭 168차 readNum과 같은 꼴로 칸에 aria-invalid="true"를 둔다 —
 * 계산·기억·탭 다시 그리기는 그대로(바뀌는 것은 칸 표시뿐), 받는 값을 넣으면 거두고 전처럼 건다
 */
describe('깎기 탭: 받지 않는 숫자 값(169차)', () => {
  it('소재 범위의 빈 칸·읽지 못한 글과 공구 지름·끝 각의 빈 칸·0 이하·읽지 못한 글은 걸지 않고 같은 칸에 aria-invalid, 받는 값이면 거두고 건다', async () => {
    const { app, root } = makeApp();
    await open(app, 'opencad-sample.nc', ncSampleProgram());
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(settled);
    // (이름의 「~」는 jsdom 선택자가 따옴표 안에서도 잇는 기호로 읽어 속성 선택자 대신 이름으로 찾는다)
    const ctl = (label: string): HTMLInputElement => [...root.querySelectorAll<HTMLInputElement>('.panel-body input')].find((el) => el.getAttribute('aria-label') === label)!;
    /** 칸에 글을 넣고 change — bad면 브라우저가 읽지 못한 글(빈 값 + validity.badInput) */
    const put = (label: string, v: string, bad = false): HTMLInputElement => {
      const el = ctl(label);
      Object.defineProperty(el, 'validity', { configurable: true, value: { badInput: bad } });
      el.value = v;
      el.dispatchEvent(new Event('change'));
      return el;
    };
    const bad: [string, string, boolean][] = [
      ['X 범위 — 최대', '', false],
      ['X 범위 — 최대', '', true],
      ['T1 지름', '0', false],
      ['T1 지름', '-3', false],
      ['T1 지름', '', false],
      ['T1 지름', '', true],
      ['T3 끝 각(도)', '0', false],
      ['T3 끝 각(도)', '-1', false],
      ['T3 끝 각(도)', '', true],
    ];
    // 걸지 않아 탭을 다시 그리지 않고(같은 칸이 남음) 그 칸에 aria-invalid
    const marks = bad.map(([l, v, b]) => {
      const el = put(l, v, b);
      return [l, v, el.getAttribute('aria-invalid'), el === ctl(l)];
    });
    expect(marks).toEqual(bad.map(([l, v]) => [l, v, 'true', true]));
    // 계산·기억은 앞 값 그대로: 다시 계산하지 않고, 공구 기억 없음, 소재는 자동(절삭 범위에서 추정) 그대로
    expect(api.state.sim!.computing).toBe(false);
    expect(localStorage.getItem('opencad-nc.sim.tools')).toBe(null);
    expect(root.querySelector('.panel-body')!.textContent).not.toContain('직접 정함');
    // 받는 값을 넣으면 그 칸의 aria-invalid를 거두고 전처럼 건다(다시 그린 탭의 새 칸도 표시 없음)
    const x = put('X 범위 — 최대', '90');
    expect([x.hasAttribute('aria-invalid'), ctl('X 범위 — 최대') === x, ctl('X 범위 — 최대').value, ctl('X 범위 — 최대').hasAttribute('aria-invalid')]).toEqual([false, false, '90', false]);
    expect(root.querySelector('.panel-body')!.textContent).toContain('직접 정함');
    await until(settled);
    const d = put('T1 지름', '12');
    expect(d.hasAttribute('aria-invalid')).toBe(false);
    await until(settled);
    const a = put('T3 끝 각(도)', '130');
    expect(a.hasAttribute('aria-invalid')).toBe(false);
    await until(settled);
    expect(JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)).toEqual({ 1: { diameter: 12 }, 3: { angle: 130 } });
    expect([ctl('T1 지름').value, ctl('T1 지름').hasAttribute('aria-invalid'), ctl('T3 끝 각(도)').value, ctl('T3 끝 각(도)').hasAttribute('aria-invalid')]).toEqual(['12', false, '130', false]);
  });
});
