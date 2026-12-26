// @vitest-environment jsdom
/**
 * 502차(README 결정 거리 셋을 근거로 풂):
 * - A ① 칸 테두리 대비(301차 「보통 색을 올릴지」): WCAG 2.2 Understanding 1.4.11 — 칸을 알아보게 하는 온 테두리는 3:1(Figure 32·45),
 *   바탕만으로 다른 칸도 3:1(Figure 34). 이 앱 칸 바탕은 패널과 1.03~1.28이라 테두리가 칸을 알린다 → 숫자·찾기·고르기 칸 테두리를
 *   네 꼴(어두움·밝음 × 보통·대비 높이기) 모두 패널·칸 바탕과 3:1 이상. 다른 꾸밈 테두리(--border-soft)는 보통 화면 그대로.
 * - B ② 휴대폰 기본 시트 46%(311차): Apple HIG 「Sheets」 중간 멈춤은 「about half」, 손잡이로 키움(끌기·누르면 멈춤 돌기·화면 읽기) —
 *   기본 46%·돌기 22·46·85%를 가드로 굳힘(앱 코드 0 — 어김 아님). 560차: 작업 영역이 낮은 휴대폰 세로(주소 막대가 보이는 390×664)만 300px까지(60% 안 — 390×664에서 55%)
 * - C ③ 칸의 뜻 있는 범위(280차): HTML number min·max(rangeUnderflow·rangeOverflow)·WCAG 3.3.1 이해 문서(범위에 묶어도 오류는 알림)·3.3.3 —
 *   급속 속도 1~1,000,000 mm/분·공구 교환 시간 0~3,600초 밖은 틀림 표시와 범위 글(0 이하·음수는 지금 글 그대로).
 * 소스 글은 파일 머리에서 한 번씩 읽고, 앱은 beforeAll에서 한 번 띄운다(가짜 코어·해석은 parseForView — lathe-tools 틀).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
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
  return { FakeViewer, opens: [] as { name: string; opts: unknown }[] };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      fake.opens.push({ name, opts });
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { SETTINGS_KEY } from '../../src/app/settings';

const ROOT = resolve(__dirname, '../..');
const CSS = readFileSync(join(ROOT, 'src/app/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const PANEL = readFileSync(join(ROOT, 'src/app/panel-late.ts'), 'utf8');
const CODES = ['en', 'de', 'ja', 'zh-CN'] as const;
const DICTS = new Map(CODES.map((c) => [c, JSON.parse(readFileSync(join(ROOT, `site/locales/${c}.json`), 'utf8')) as Record<string, string>]));

// ───────────────────────── A ① 칸 테두리 대비 — 소스 CSS 네 꼴 ─────────────────────────

interface Block {
  readonly sel: string;
  readonly media: string;
  readonly d: readonly (readonly [string, string])[];
}
/** 맨 바깥 규칙과 @media 한 깊이 안 규칙(다른 @규칙 몸은 건너뜀) */
function blocks(css: string): Block[] {
  const out: Block[] = [];
  const walk = (src: string, media: string): void => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf('{', i);
      if (open < 0) break;
      const head = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') depth--;
        j++;
      }
      const body = src.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(body, head.slice(6).trim());
      else if (!head.startsWith('@')) {
        const d = body
          .split(';')
          .map((x) => x.trim())
          .filter(Boolean)
          .map((x) => [x.slice(0, x.indexOf(':')).trim(), x.slice(x.indexOf(':') + 1).trim()] as const);
        out.push({ sel: head.replace(/\s+/g, ' '), media, d });
      }
      i = j;
    }
  };
  walk(css, '');
  return out;
}
const BLOCKS = blocks(CSS);
const MORE = '(prefers-contrast: more)';
const LIGHT = ":root[data-theme='light']";
/** 테마·대비 높이기 꼴의 사용자 변수(:root 다음 밝은 테마 — 밝은 선택자가 더 구체적, 같은 구체성은 소스 차례) */
function tokens(light: boolean, more: boolean): Map<string, string> {
  const m = new Map<string, string>();
  const pick = (sel: string): Block[] => BLOCKS.filter((b) => (b.media === '' || (more && b.media === MORE)) && b.sel.split(',').map((s) => s.trim()).includes(sel));
  const apply = (bs: Block[]): void => {
    for (const b of bs) for (const [k, v] of b.d) if (k.startsWith('--')) m.set(k, v);
  };
  apply(pick(':root'));
  if (light) apply(pick(LIGHT));
  return m;
}
function color(v: string, m: Map<string, string>, depth = 0): string {
  const r = v.trim();
  const mm = /^var\((--[\w-]+)(?:\s*,\s*(.+))?\)$/.exec(r);
  if (!mm) return r;
  const got = m.get(mm[1]!);
  if (got !== undefined && depth < 10) return color(got, m, depth + 1);
  if (mm[2] !== undefined) return color(mm[2], m, depth + 1);
  throw new Error(`변수 없음 ${mm[1]}`);
}
function lum(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`hex 아님 ${hex}`);
  const ch = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
const ratio = (a: string, b: string): number => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** 칸 규칙(맨 바깥)의 마지막 border 값이 쓰는 변수 */
function borderVar(sel: string): string {
  const vals = BLOCKS.filter((b) => b.media === '' && b.sel === sel).flatMap((b) => b.d.filter(([k]) => k === 'border').map(([, v]) => v));
  const v = vals.at(-1) ?? '';
  const mm = /var\(--[\w-]+\)/.exec(v);
  if (!mm) throw new Error(`${sel}: border 변수 없음(${v})`);
  return mm[0];
}
const FIELDS = ['.num-input', '.code-search input', '.select'] as const;
const MODES = [
  ['어두움', false, false],
  ['밝음', true, false],
  ['어두움 대비 높이기', false, true],
  ['밝음 대비 높이기', true, true],
] as const;
const r2 = (n: number): number => Math.round(n * 100) / 100;

describe('502차 ① 칸 테두리 — 1.4.11(칸을 알리는 온 테두리 3:1)', () => {
  it.each(FIELDS.flatMap((f) => MODES.map(([name, light, more]) => [f, name, light, more] as const)))('A %s %s: 테두리 ↔ 패널·칸 바탕 3:1 이상', (sel, _name, light, more) => {
    const m = tokens(light, more);
    const border = color(borderVar(sel), m);
    const got = [ratio(border, color('var(--bg-panel)', m)), ratio(border, color('var(--bg-input)', m))].map(r2);
    expect(got.every((r) => r >= 3), `${sel} ${border}: 패널 ${got[0]}·칸 바탕 ${got[1]}`).toBe(true);
  });

  it('A2 다른 꾸밈 테두리(--border-soft)는 보통 화면 그대로 — 어두움 #46505d·밝음 #c9d0da', () => {
    expect([tokens(false, false).get('--border-soft'), tokens(true, false).get('--border-soft')]).toEqual(['#46505d', '#c9d0da']);
  });
});

// ───────────────────────── B ② 휴대폰 기본 시트 — 가드 ─────────────────────────

describe('502차 ② 휴대폰 기본 시트 — HIG 중간 멈춤(about half)·손잡이로 키움', () => {
  it('B CSS 기본 46% 하나(40~55% 안)·panel-late.ts 돌기 단계 22·46·85%·없을 때 0.46', () => {
    const sheet = [...CSS.matchAll(/height:\s*var\(--sheet-h,\s*([\d.]+)%\)/g)].map((m) => Number(m[1]) / 100);
    expect([sheet, sheet.every((p) => p >= 0.4 && p <= 0.55), PANEL.includes('[0.22, 0.46, 0.85]'), /: 0\.46\)/.test(PANEL)]).toEqual([[0.46], true, true, true]);
    // 560차: 낮은 작업 영역의 기본 시트 — 390×664(작업 영역 547)에서 300px = 55%, 652px 이상은 46% 그대로
    expect([...CSS.matchAll(/height:\s*var\(--sheet-h,\s*max\(([^;]*)\)\);/g)].map((m) => m[1])).toEqual(['46%, min(300px, 60%)']);
    const h = (area: number): number => Math.max(area * 0.46, Math.min(300, area * 0.6));
    expect([h(547) / 547 <= 0.55, h(652) === 300, h(727) === 727 * 0.46]).toEqual([true, true, true]);
  });
});

// ───────────────────────── C ③ 칸의 뜻 있는 범위 — 진짜 앱 ─────────────────────────

const RAPID = '급속 속도(mm/분)';
const CHANGE = '공구 교환 시간(초)';
const R_MSG = '1~1,000,000 사이의 수를 넣으십시오.';
const C_MSG = '0~3,600 사이의 수를 넣으십시오.';
const POS = '0보다 큰 수를 넣으십시오.';
const NONNEG = '0 이상의 수를 넣으십시오.';
const MILL = `G21 G90 G17\nT1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n`;

let api: NonNullable<typeof window.opencadApp>;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const until = async (ok: () => boolean): Promise<boolean> => {
  const end = Date.now() + 5000;
  while (!ok() && Date.now() < end) await tick();
  return ok();
};
const input = (label: string): HTMLInputElement | null => document.querySelector<HTMLInputElement>(`#app input[aria-label="${label}"]`);
const saved = (): Record<string, unknown> => JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Record<string, unknown>;
const put = (label: string, v: string): HTMLInputElement => {
  const el = input(label)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
  return el;
};
const look = (el: HTMLInputElement): [string | null, string | null] => {
  const id = el.getAttribute('aria-describedby');
  return [el.getAttribute('aria-invalid'), id ? (document.getElementById(id)?.textContent ?? null) : null];
};

beforeAll(async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  new NcViewerApp(document.getElementById('app')!);
  api = window.opencadApp!;
  await api.open('m.nc', MILL);
  expect(await until(() => api.state.parsed)).toBe(true);
  api.setPanelTab('info');
  expect(await until(() => !!input(RAPID))).toBe(true);
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('502차 ③ 정보 탭 두 칸의 뜻 있는 범위 — min·max·3.3.1·3.3.3', () => {
  it('C1 범위 안 값은 받는다 — 급속 1000000·1, 공구 교환 3600(틀림 표시 없음·저장소 값)', async () => {
    const got: unknown[] = [];
    const steps = [
      [RAPID, '1000000', 'rapidFeedMm', 2],
      [RAPID, '1', 'rapidFeedMm', 3],
      [CHANGE, '3600', 'toolChangeSec', 4],
    ] as const;
    for (const [label, v, key, n] of steps) {
      got.push([label, v, put(label, v).getAttribute('aria-invalid')]);
      expect(await until(() => fake.opens.length === n && api.state.parsed && !!input(label))).toBe(true);
      got.push(saved()[key]);
    }
    expect(got).toEqual([[RAPID, '1000000', null], 1000000, [RAPID, '1', null], 1, [CHANGE, '3600', null], 3600]);
  });

  it.each([
    [RAPID, '1', '1000000'],
    [CHANGE, '0', '3600'],
  ])('C2 %s 칸 min·max 속성 %s~%s', (label, lo, hi) => {
    const el = input(label)!;
    expect([el.getAttribute('min'), el.getAttribute('max')]).toEqual([lo, hi]);
  });

  it.each([
    ['1e-39', R_MSG],
    ['1e39', R_MSG],
    ['2000000', R_MSG],
    ['0.5', R_MSG],
    ['-5', POS],
    ['0', POS],
  ])('C3 급속 속도 %s → 틀림 표시와 「%s」', (v, msg) => {
    expect(look(put(RAPID, v))).toEqual(['true', msg]);
  });

  it.each([
    ['1e39', C_MSG],
    ['3601', C_MSG],
    ['-2', NONNEG],
  ])('C4 공구 교환 시간 %s → 틀림 표시와 「%s」', (v, msg) => {
    expect(look(put(CHANGE, v))).toEqual(['true', msg]);
  });

  it.each(CODES)('C5 %s 사전에 범위 글 둘(값 있음·한글 0)', (code) => {
    const d = DICTS.get(code)!;
    expect([R_MSG, C_MSG].map((k) => typeof d[k] === 'string' && d[k].length > 0 && !/[가-힣]/.test(d[k]))).toEqual([true, true]);
  });
});
