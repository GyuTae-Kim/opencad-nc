// @vitest-environment jsdom
/**
 * 591차: 다른 언어 쪽에서 사전을 받기 전에 문서를 연 화면(src/app/i18n.ts installLocalization). 사전을 받으면 앱은 languagechange에서 패널을 한국어 원문으로 다시 그리고 번역층의 감시가 옮긴다 —
 * 감시가 그 뒤에 켜지면 다시 그린 글이 한국어로 남는다.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => {
  let open!: () => void;
  return { gate: new Promise<void>((r) => (open = r)), open: () => open(), asked: 0 };
});
vi.mock('../../site/locales/en.json', async (importOriginal) => {
  ctl.asked++;
  await ctl.gate;
  return importOriginal();
});
vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    const canvas = document.createElement('canvas');
    host.append(canvas);
    return new Proxy({ canvas, measureMode: false, measurePoints: [], measureTrackPoints: [], scene: null, getProjection: () => 'perspective', getRenderMode: () => 'shadedEdges', groups: () => [] }, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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
    dispose(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const PROGRAM = '%\nO1 (PART)\n(T1 D=10. CR=0. - FLAT END MILL)\nG21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n%\n';

beforeAll(async () => {
  await import('../../src/app/panel-info');
  await import('../../src/app/notices');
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
  history.replaceState(null, '', '/opencad-nc/en/');
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

it('사전을 받기 전에 문서를 열어도, 받은 뒤 패널에 한국어가 남지 않는다', async () => {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
  const installed = installLocalization(root);
  const words = (): string[] => {
    const out: string[] = [];
    for (const el of document.querySelectorAll('.panel-body, .panel-body *')) {
      for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) out.push(n.textContent!);
      for (const a of ['aria-label', 'title', 'placeholder']) if (el.hasAttribute(a)) out.push(el.getAttribute(a)!);
    }
    return out.filter((t) => t.trim());
  };
  const korean = (): string[] => words().filter((t) => /[가-힣]/.test(t));
  expect(await app.openBuffer('a.nc', new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer)).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  await vi.waitFor(() => expect(document.querySelector('.panel-body .prop-group')).not.toBeNull());
  // 사전은 아직 오지 않았다: 한국어 화면
  expect([ctl.asked, korean().length > 10, document.documentElement.lang]).toEqual([1, true, '']);
  ctl.open();
  const dispose = await installed;
  try {
    await vi.waitFor(() => expect(korean()).toEqual([]));
    expect([words().length > 10, document.documentElement.lang]).toEqual([true, 'en']);
  } finally {
    dispose();
  }
});
