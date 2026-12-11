// @vitest-environment jsdom
/**
 * 506차 두 꼴.
 * ① 화면 위 단면 손잡이(.sec-handle — 끌어서 단면 평면을 옮김) 대비: 분홍 테두리(#ff5ea3 — 코어 단면 색과 짝)는 밝은 3D 바탕(2.60)·흰 화소(2.85)에서 3:1 밑이었다.
 *   WCAG 2.2 1.4.11 이해 문서(가장 덜 대비되는 곳으로 셈, 그 색이어야 하면 충분한 대비의 덧 시각 요소 — 505차가 읽은 글)대로 분홍은 그대로 두고 바깥 1px 어두운
 *   고리(box-shadow 퍼짐)를 더한다: 어느 바탕이든 「고리 ↔ 바탕」 또는 「분홍 ↔ 바탕이고 분홍 ↔ 고리」가 3:1. 두 테마 × 3D 보기·흰 화소·검은 화소를 세고,
 *   대비 높이기 덩이는 손잡이·3D 바탕을 바꾸지 않아 보통과 같으며(R0), 강제 색은 손잡이째 색 그대로(forced-color-adjust: none — R8)라 같은 셈이다.
 * ② 279차 누르고 있기 판정(app.ts onKey — 되풀이 keydown이면 알림 칸·저장을 1초에 한 번으로 묶음)이 빼는 수정 키에 AltGraph — W3C UI Events KeyboardEvent key 값
 *   §3.2 수정 키(AltGraph — 윈도 AltGr). 윈도는 수정 키도 되풀이하므로 AltGr를 누르고 있으면 알림이 묶였다. 진짜 앱의 창 keydown 캡처가 holdLive에 넘기는 값을 센다
 *   (dom.ts holdLive를 원래 함수로 넘기는 감싸개 — 키 하나 보내고 첫 값).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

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
    gridVisible = true;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      // 앱이 부르는 나머지(setScene·setMarker…)는 아무것도 하지 않는다
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : typeof p === 'string' ? () => null : undefined) });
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
  /** 앱이 holdLive에 넘긴 값(차례대로) */
  const held: boolean[] = [];
  return { FakeViewer, held };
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
vi.mock('../../src/app/dom', async (importOriginal) => {
  const dom = await importOriginal<typeof import('../../src/app/dom')>();
  return {
    ...dom,
    holdLive: (on: boolean): void => {
      fake.held.push(on);
      dom.holdLive(on);
    },
  };
});

import { NcViewerApp } from '../../src/app/app';

const ROOT = resolve(__dirname, '../..');

// ───────────────────────── ① 단면 손잡이 고리(소스 CSS 정적 셈) ─────────────────────────

const CSS = readFileSync(join(ROOT, 'src/app/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
interface Rule {
  /** 감싼 @media 머리(맨 바깥은 빈 글) */
  readonly media: string;
  readonly sels: readonly string[];
  readonly decl: ReadonlyMap<string, string>;
}
/** 규칙 목록(@media·@supports 안까지 — 다른 @ 덩이는 뺌) */
function rulesOf(text: string, media = '', out: Rule[] = []): Rule[] {
  let i = 0;
  for (;;) {
    const open = text.indexOf('{', i);
    if (open < 0) return out;
    let depth = 1;
    let j = open + 1;
    for (; j < text.length && depth > 0; j++) depth += text[j] === '{' ? 1 : text[j] === '}' ? -1 : 0;
    const raw = text.slice(i, open);
    const head = raw.slice(raw.lastIndexOf(';') + 1).trim().replace(/\s+/g, ' ');
    const body = text.slice(open + 1, j - 1);
    if (/^@(?:media|supports)\b/.test(head)) rulesOf(body, head, out);
    else if (!head.startsWith('@'))
      out.push({
        media,
        sels: head.split(',').map((s) => s.trim()),
        decl: new Map([...body.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map((m) => [m[1]!, m[2]!.trim()] as const)),
      });
    i = j;
  }
}
const RULES = rulesOf(CSS);
const where = (r: Rule): string => `${r.media || '맨 바깥'} ${r.sels.join(', ')}`;
const tokenOf = (sel: string, name: string): string =>
  RULES.filter((r) => r.media === '' && r.sels.includes(sel) && r.decl.has(name))
    .map((r) => r.decl.get(name)!)
    .at(-1) ?? '';
const VIEW = { dark: tokenOf(':root', '--view-bg'), light: tokenOf(":root[data-theme='light']", '--view-bg') } as const;
/** 맨 바깥 .sec-handle 규칙들의 그 속성 마지막 값 */
const handle = (prop: string): string | undefined =>
  RULES.filter((r) => r.media === '' && r.sels.includes('.sec-handle') && r.decl.has(prop))
    .map((r) => r.decl.get(prop)!)
    .at(-1);
const PINK = /^\d+px solid (#[0-9a-f]{6})$/i.exec(handle('border') ?? '')?.[1] ?? '';
/** 바깥 고리: 그림자 목록 가운데 inset 아님·어긋남 0·흐림 0·퍼짐 1px 이상인 것의 색 */
function ringOf(shadow: string | undefined): string | null {
  for (const part of (shadow ?? '').split(/,(?![^(]*\))/)) {
    const m = /^0(?:px)? 0(?:px)? 0(?:px)? ([\d.]+)px (#[0-9a-f]{6})$/i.exec(part.trim());
    if (m && +m[1]! >= 1) return m[2]!;
  }
  return null;
}
const RING = ringOf(handle('box-shadow'));

// WCAG 2 상대 휘도·대비
const lin = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) as [number, number, number];
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: string, b: string): number => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

/** 테마 × 손잡이 밑 바탕(3D 보기 바탕·가장 나쁜 장면 화소 흰색·검은색 — 315차 띠 꼴) */
const BGS: readonly (readonly ['dark' | 'light', '3D 보기' | '흰 화소' | '검은 화소'])[] = [
  ['dark', '3D 보기'],
  ['dark', '흰 화소'],
  ['dark', '검은 화소'],
  ['light', '3D 보기'],
  ['light', '흰 화소'],
  ['light', '검은 화소'],
];

describe('506차 ① 단면 손잡이 바깥 고리 — 어느 바탕이든 3:1(WCAG 1.4.11)', () => {
  it('R0 3D 바탕 토큰은 두 테마 규칙에만 있고, 대비 높이기 덩이는 손잡이·3D 바탕을 바꾸지 않는다(보통과 같은 셈)', () => {
    const views = RULES.filter((r) => r.decl.has('--view-bg')).map(where);
    const more = RULES.filter((r) => r.media.includes('prefers-contrast') && (r.sels.some((s) => s.includes('.sec-handle')) || r.decl.has('--view-bg'))).map(where);
    expect([views, more, /^#[0-9a-f]{6}$/i.test(VIEW.dark), /^#[0-9a-f]{6}$/i.test(VIEW.light), PINK]).toEqual([
      ['맨 바깥 :root', "맨 바깥 :root[data-theme='light']"],
      [],
      true,
      true,
      '#ff5ea3',
    ]);
  });

  it.each(BGS)('R %s 테마 · %s: 고리 ↔ 바탕 3:1, 아니면 분홍 ↔ 바탕·분홍 ↔ 고리 3:1', (theme, at) => {
    const bg = at === '3D 보기' ? VIEW[theme] : at === '흰 화소' ? '#ffffff' : '#000000';
    const pink = ratio(PINK, bg);
    const ring = RING ? ratio(RING, bg) : 0;
    const pinkRing = RING ? ratio(PINK, RING) : 0;
    const ok = ring >= 3 || (pink >= 3 && (RING === null || pinkRing >= 3));
    expect(ok, `분홍 ↔ 바탕 ${pink.toFixed(2)} · 고리 ↔ 바탕 ${RING ? ring.toFixed(2) : '고리 없음'} · 분홍 ↔ 고리 ${RING ? pinkRing.toFixed(2) : '-'} / 기준 3`).toBe(true);
  });

  it('R7 고리는 바깥·흐림 0·퍼짐 1px 이상이고, 손잡이 그림자는 맨 바깥 .sec-handle 한 규칙만 정한다(끄는 중·굵은 손가락 덩이가 덮지 않음)', () => {
    const shadows = RULES.filter((r) => r.sels.some((s) => s.startsWith('.sec-handle') && !s.includes('::')) && r.decl.has('box-shadow')).map(where);
    expect([RING !== null, shadows]).toEqual([true, ['맨 바깥 .sec-handle']]);
  });

  it('R8 강제 색 덩이는 손잡이를 forced-color-adjust: none으로 두고(고리·분홍 그대로) 그 덩이에 손잡이 그림자·테두리 0, 인쇄 덩이는 손잡이를 숨긴다', () => {
    const forced = RULES.filter((r) => r.media.includes('forced-colors') && r.sels.some((s) => s.startsWith('.sec-handle')));
    const print = RULES.filter((r) => r.media === '@media print' && r.sels.includes('.sec-handle'));
    expect([
      forced.map((r) => r.decl.get('forced-color-adjust')),
      forced.some((r) => r.decl.has('box-shadow') || r.decl.has('border') || r.decl.has('border-color')),
      print.map((r) => r.decl.get('display')),
    ]).toEqual([['none'], false, ['none !important']]);
  });
});

// ───────────────────────── ② 누르고 있기 판정의 수정 키(진짜 앱) ─────────────────────────

class FakeWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
}

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  new NcViewerApp(document.getElementById('app')!);
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

/** 이름 · key · 사건 꼴 · 누르고 있기로 셈하는지 */
const KEYS: readonly (readonly [string, string, KeyboardEventInit, boolean])[] = [
  ['K1 되풀이 Shift', 'Shift', { code: 'ShiftLeft', shiftKey: true, repeat: true }, false],
  ['K2 되풀이 Control', 'Control', { code: 'ControlLeft', ctrlKey: true, repeat: true }, false],
  ['K3 되풀이 Alt', 'Alt', { code: 'AltLeft', altKey: true, repeat: true }, false],
  ['K4 되풀이 Meta', 'Meta', { code: 'MetaLeft', metaKey: true, repeat: true }, false],
  ['K5 되풀이 AltGraph(윈도 AltGr — ctrlKey·altKey)', 'AltGraph', { code: 'AltRight', ctrlKey: true, altKey: true, modifierAltGraph: true, repeat: true }, false],
  ['K6 첫 누름 AltGraph', 'AltGraph', { code: 'AltRight', ctrlKey: true, altKey: true, modifierAltGraph: true }, false],
  ['K7 되풀이 ArrowRight', 'ArrowRight', { code: 'ArrowRight', repeat: true }, true],
  ['K8 되풀이 x', 'x', { code: 'KeyX', repeat: true }, true],
];

describe('506차 ② 누르고 있기 판정은 수정 키(Shift·Control·Alt·AltGraph·Meta)의 되풀이를 세지 않는다(UI Events §3.2)', () => {
  it.each(KEYS)('%s', (_name, key, init, want) => {
    fake.held.length = 0;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    const got = fake.held[0];
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key, code: init.code, bubbles: true }));
    expect(got, `${key}${init.repeat ? ' 되풀이' : ''} keydown이 holdLive에 넘긴 첫 값`).toBe(want);
  });
});
