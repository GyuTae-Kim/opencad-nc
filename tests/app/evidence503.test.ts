// @vitest-environment jsdom
/**
 * 503차(502차가 남긴 둘 + 다른 앱과 맞춤 하나 — 근거로 풂):
 * - A ① 배포 워크플로의 제3자 액션은 커밋 SHA로 고정(STEP 494차와 같은 꼴 — GitHub 문서 「Secure use reference」:
 *   「Pin references to actions to a commit SHA」). 태그는 옮길 수 있어 같은 판 이름이 다른 코드를 가리킬 수 있다. `actions/*`는 범위 밖.
 * - B ② 보통 화면 글 쌍(WCAG 2.2 Understanding 1.4.3 — 글 4.5:1, 「applies to text in the page, including placeholder text」;
 *   예외는 누를 수 없는 구성 요소뿐)과 휴대폰 시트 손잡이 막대(1.4.11 — 끌고 누르는 구성 요소를 알리는 유일한 표시 3:1).
 *   301차 표(tests/app/a11yprefs301)의 「고침」 쌍이 대비 높이기에서만 기준 위였다 → 보통 화면도 네 꼴 모두 기준 위.
 * - C ③ 칸의 뜻 있는 범위(502차 꼴 — HTML number min·max, WCAG 3.3.1·3.3.3): 정보 탭 좌표(G54 원점·G28 기준점·허용 범위) ±100,000 mm,
 *   선반 노즈 R 0~100 mm, 깎기 탭 공구 지름 0~1,000(문서 단위) 밖은 틀림 표시와 범위 글(0 이하는 받는 꼴 글 그대로)·앞 값 지킴.
 * 소스 글은 파일 머리에서 한 번씩 읽고, 앱은 describe마다 beforeAll에서 하나(가짜 코어·parseForView·깎기 워커는 같은 실행기 — num-input255 틀).
 */
import { readFileSync, readdirSync } from 'node:fs';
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
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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
  return { FakeViewer, opens: [] as string[] };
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
      fake.opens.push(name);
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { loadPanelInfo } from '../../src/app/panel';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비운다(262차 — sim-timers.ts)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (f: string): string => readFileSync(join(ROOT, f), 'utf8');
const WORKFLOWS = readdirSync(join(ROOT, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n));
const FLOWS = new Map(WORKFLOWS.map((f) => [f, read(`.github/workflows/${f}`)]));
const CSS = read('src/app/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
const CODES = ['en', 'de', 'ja', 'zh-CN'] as const;
const DICTS = new Map(CODES.map((c) => [c, JSON.parse(read(`site/locales/${c}.json`)) as Record<string, string>]));

// ───────────────────────── A ① 제3자 액션 SHA 고정 — 워크플로 소스 글 ─────────────────────────

/** [워크플로, uses 값, 그 뒤 글(덧말)] */
const USES = [...FLOWS].flatMap(([f, y]) => [...y.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm)].map((m) => [f, m[1]!, m[2]!.trim()] as const));
const THIRD = USES.filter(([, ref]) => !ref.startsWith('actions/'));

describe('503차 ① 제3자 액션은 커밋 SHA로 고정(판 덧말과 함께)', () => {
  it('A1 제3자 uses는 배포의 gh-pages 밀기 하나', () => {
    expect(THIRD.map(([f, ref]) => `${f} ${ref.split('@')[0]}`)).toEqual(['deploy.yml peaceiris/actions-gh-pages']);
  });

  it.each(THIRD)('A2 %s %s — 40자 커밋 SHA와 「# vN」 덧말', (_f, ref, rest) => {
    expect([/@[0-9a-f]{40}$/.test(ref), /^# v\d+(?:\.\d+){0,2}$/.test(rest)]).toEqual([true, true]);
  });

  it('A3 gh-pages 밀기는 v4.1.0 커밋 84c30a85…(태그 객체를 풀어 확인한 값)', () => {
    expect(THIRD.find(([, ref]) => ref.startsWith('peaceiris/'))?.slice(1)).toEqual(['peaceiris/actions-gh-pages@84c30a85c19949d7eee79c4ff27748b70285e453', '# v4.1.0']);
  });

  it('A4 actions/* 는 판 태그 그대로(범위 밖)', () => {
    const bad = USES.filter(([, ref, rest]) => ref.startsWith('actions/') && !(/@v\d+$/.test(ref) && rest === ''));
    expect(bad).toEqual([]);
  });
});

// ───────────────────────── B ② 글 쌍·손잡이 막대 대비 — 소스 CSS 네 꼴 ─────────────────────────

interface Block {
  readonly sel: string;
  readonly media: string;
  readonly d: readonly (readonly [string, string])[];
}
/** 맨 바깥 규칙과 @media 한 깊이 안 규칙(다른 @규칙 몸은 건너뜀) — evidence502 꼴 */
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
const sels = (b: Block): string[] => b.sel.split(',').map((s) => s.trim());
/** 테마·대비 높이기 꼴의 사용자 변수(:root 다음 밝은 테마 — 밝은 선택자가 더 구체적, 같은 구체성은 소스 차례) */
function tokens(light: boolean, more: boolean): Map<string, string> {
  const m = new Map<string, string>();
  const pick = (sel: string): Block[] => BLOCKS.filter((b) => (b.media === '' || (more && b.media === MORE)) && sels(b).includes(sel));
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
/** 브라우저 기본 자리 글 어림(301차 C10 — WebKit·Chromium UA darkGray) */
const NAMED: Readonly<Record<string, string>> = { darkgray: '#a9a9a9' };
type Rgba = readonly [number, number, number, number];
function paint(v: string, m: Map<string, string>): Rgba {
  const s = color(v, m);
  const mix = /^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*transparent\)$/.exec(s);
  if (mix) {
    const c = paint(mix[1]!, m);
    return [c[0], c[1], c[2], (Number(mix[2]) / 100) * c[3]];
  }
  const rgba = /^rgba\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)\s*\)$/.exec(s);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])];
  const h = (NAMED[s] ?? s).replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`색 아님 ${s}`);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return [r!, g!, b!, 1];
}
/** 바탕 층(아래 → 위)을 겹친 색 */
function over(layers: readonly string[], m: Map<string, string>): [number, number, number] {
  let out: [number, number, number] = [0, 0, 0];
  for (const l of layers) {
    const [r, g, b, a] = paint(l, m);
    out = [r * a + out[0] * (1 - a), g * a + out[1] * (1 - a), b * a + out[2] * (1 - a)];
  }
  return out;
}
function lum(c: readonly number[]): number {
  const ch = c.slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
const ratio = (a: readonly number[], b: readonly number[]): number => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const r2 = (n: number): number => Math.round(n * 100) / 100;
/** 그 선택자 규칙의 마지막 값(맨 바깥 — 대비 높이기 꼴이면 그 덩이도 뒤에) */
function ruleValue(sel: string, prop: string, more: boolean, media = ''): string | undefined {
  return BLOCKS.filter((b) => (b.media === media || (more && b.media === MORE)) && sels(b).includes(sel))
    .flatMap((b) => b.d.filter(([k]) => k === prop).map(([, v]) => v))
    .at(-1);
}
const MODES = [
  ['어두움', false, false],
  ['밝음', true, false],
  ['어두움 대비 높이기', false, true],
  ['밝음 대비 높이기', true, true],
] as const;
const P = 'var(--bg-panel)';
/** 강조한 표 줄·고른 코드 줄 바탕 */
const SOFT = 'var(--accent-soft)';
/** 재생 중인 코드 줄 바탕(vlist .vlist-row.cur) */
const PLAYING = 'rgba(255, 180, 76, 0.16)';
const CHIP = 'var(--chip-bg)';
const FAINT = (): string => 'var(--text-faint)';
const DIM = (): string => 'var(--text-dim)';
const WARN_LN = (more: boolean): string => ruleValue('.vlist-row.warn .ln', 'color', more) ?? 'inherit';
const PH = (more: boolean): string => ruleValue('::placeholder', 'color', more) ?? 'darkgray';
/** 301차 표의 「고침」 쌍(글 4.5:1) — [이름, 글 색, 바탕 층] */
const PAIRS: readonly (readonly [string, (more: boolean) => string, readonly string[]])[] = [
  ['흐린 글 ↔ 시작 화면', FAINT, ['var(--bg-app)']],
  ['흐린 글 ↔ 제목 막대', FAINT, ['var(--bg-title)']],
  ['흐린 글 ↔ 도구 막대', FAINT, ['var(--bg-toolbar)']],
  ['흐린 글 ↔ 패널', FAINT, [P]],
  ['흐린 글 ↔ 칸 바탕', FAINT, ['var(--bg-input)']],
  ['흐린 글 ↔ 알림', FAINT, ['var(--toast-bg)']],
  ['흐린 글 ↔ 강조한 줄', FAINT, [P, SOFT]],
  ['흐린 글 ↔ 재생 중인 줄', FAINT, [P, PLAYING]],
  ['dim 글 ↔ 칩', DIM, [P, CHIP]],
  ['dim 글 ↔ 강조한 줄', DIM, [P, SOFT]],
  ['dim 글 ↔ 강조한 줄의 칩', DIM, [P, SOFT, CHIP]],
  ['경고 줄 번호 ↔ 패널', WARN_LN, [P]],
  ['경고 줄 번호 ↔ 고른 줄', WARN_LN, [P, SOFT]],
  ['경고 줄 번호 ↔ 재생 중인 줄', WARN_LN, [P, PLAYING]],
  ['끈 가공 칩 「꺼짐」', () => 'var(--warn)', [P, 'color-mix(in srgb, var(--warn) 20%, transparent)']],
  ['자리 글 ↔ 칸 바탕', PH, ['var(--bg-input)']],
];

describe('503차 ② 글 쌍 1.4.3(4.5:1)·손잡이 막대 1.4.11(3:1) — 두 테마 × 보통·대비 높이기', () => {
  it.each(PAIRS.flatMap(([name, fg, bg]) => MODES.map(([mode, light, more]) => [name, mode, fg, bg, light, more] as const)))('B1 %s · %s: 4.5 이상', (_name, _mode, fg, bg, light, more) => {
    const m = tokens(light, more);
    const f = fg(more);
    const got = r2(ratio(paint(f, m), over(bg, m)));
    expect(got >= 4.5, `${f} → ${color(f, m)}: ${got}`).toBe(true);
  });

  it.each([
    ['어두움', false],
    ['밝음', true],
  ] as const)('B3 %s 보통: 글 > dim > 흐린 글 > 패널 차례(밝기 — 밝은 테마는 거꾸로) 그대로', (_mode, light) => {
    const m = tokens(light, false);
    const l = ['var(--text)', 'var(--text-dim)', 'var(--text-faint)', P].map((v) => lum(paint(v, m)));
    const order = l.slice(1).every((x, i) => (light ? x > l[i]! : x < l[i]!));
    expect(order, l.map((x) => x.toFixed(4)).join(' · ')).toBe(true);
  });

  it.each(MODES)('B4 손잡이 막대 %s: 막대 ↔ 패널 머리·패널 3:1 이상', (_mode, light, more) => {
    const m = tokens(light, more);
    const v = BLOCKS.filter((b) => sels(b).includes('.panel-grip::after') && !/forced-colors|print/.test(b.media) && (b.media !== MORE || more))
      .flatMap((b) => b.d.filter(([k]) => k === 'background').map(([, x]) => x))
      .at(-1)!;
    const got = [ratio(paint(v, m), over(['var(--bg-toolbar)'], m)), ratio(paint(v, m), over([P], m))].map(r2);
    expect(got.every((x) => x >= 3), `${v}: ${got.join(' · ')}`).toBe(true);
  });

  it('B5 맨 바깥 자리 글 규칙은 불투명도 1(Firefox 기본 0.54면 색이 흐려짐)', () => {
    expect(ruleValue('::placeholder', 'opacity', false)).toBe('1');
  });
});

// ───────────────────────── C ③ 칸의 뜻 있는 범위 — 진짜 앱 ─────────────────────────

const COORD = '-100,000~100,000 사이의 수를 넣으십시오.';
const NOSE = '0~100 사이의 수를 넣으십시오.';
const DIA = '0~1,000 사이의 수를 넣으십시오.';
const POS = '0보다 큰 수를 넣으십시오.';
/** Fanuc 선반(T0101 — 보정 구간이 쓰는 공구 T1의 노즈 R 칸이 정보 탭에 생김 — num-input255) */
const LATHE = `O1000\nG18 G21 G40 G99\nT0101\nG0 X80. Z5.\nG42 G1 X40. Z2. F0.2\nG1 Z-20.\nX60.\nG40 G0 X80.\nM30\n`;
const GX = 'G54 원점의 기계 좌표(mm) — X';
const NOSE_R = 'T1 노즈 R(mm)';
const DIA_T1 = 'T1 지름';
const enc = new TextEncoder();

/** 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

type Api = NonNullable<typeof window.opencadApp>;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const until = async (ok: () => boolean): Promise<boolean> => {
  const end = Date.now() + 8000;
  while (!ok() && Date.now() < end) await tick();
  return ok();
};
const input = (label: string): HTMLInputElement | null => document.querySelector<HTMLInputElement>(`#app input[aria-label="${label}"]`);
const put = (label: string, v: string): HTMLInputElement => {
  const el = input(label)!;
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el;
};
const look = (el: HTMLInputElement): [string | null, string | null] => {
  const id = el.getAttribute('aria-describedby');
  return [el.getAttribute('aria-invalid'), id ? (document.getElementById(id)?.textContent ?? null) : null];
};
const simDone = (api: Api): boolean => {
  const s = api.state.sim;
  return !!s && s.on && !s.computing && !!s.stats;
};
const simFailed = (): boolean => !!document.getElementById('sim-status')?.hasAttribute('data-fail');
const storedDia = (): number | undefined => (JSON.parse(localStorage.getItem('opencad-nc.sim.tools') ?? '{}') as Record<string, { diameter?: number }>)['1']?.diameter;
/** 504차: 설정 저장 글의 G54 원점 X(저장값 조건 — C2 받는 단계) */
const storedOffX = (): number | null | undefined => (JSON.parse(localStorage.getItem('opencad-nc.settings') ?? '{}') as { offsetMm?: (number | null)[] }).offsetMm?.[0];

async function start(lathe: boolean): Promise<{ app: NcViewerApp; api: Api }> {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!);
  const api = window.opencadApp!;
  if (lathe) expect(await api.open('l.nc', LATHE, { lathe: true, comp: true })).toBe(true);
  else expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
  expect(await until(() => !!api.state.parsed)).toBe(true);
  api.togglePanel(true);
  return { app, api };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  localStorage.setItem('opencad-nc.sim', JSON.stringify({ res: 256, color: 'depth', paths: true }));
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
});

describe('503차 ③ 정보 탭 좌표·노즈 R 칸의 뜻 있는 범위 — min·max·3.3.1·3.3.3(선반 프로그램)', () => {
  let app: NcViewerApp;
  let api: Api;
  beforeAll(async () => {
    ({ app, api } = await start(true));
    api.setPanelTab('info');
    expect(await until(() => !!input(NOSE_R) && !!input(GX))).toBe(true);
  });

  it.each([
    [GX, '-100000', '100000'],
    ['G28 기준점 기계 좌표(mm) — Z', '-100000', '100000'],
    ['허용 범위 최소(mm) — X', '-100000', '100000'],
    ['허용 범위 최대(mm) — Y', '-100000', '100000'],
    [NOSE_R, '0', '100'],
  ])('C1 %s 칸 min·max 속성 %s~%s', (label, lo, hi) => {
    const el = input(label)!;
    expect([el.getAttribute('min'), el.getAttribute('max')]).toEqual([lo, hi]);
  });

  it.each([
    ['100000', [null, null, 100000]],
    ['-100000', [null, null, -100000]],
    ['100001', ['true', COORD, -100000]],
    ['1e39', ['true', COORD, -100000]],
    ['-1e6', ['true', COORD, -100000]],
  ] as const)('C2 G54 원점 X %s → %j(차례대로 — 범위 밖은 앞 값)', async (v, want) => {
    const n = fake.opens.length;
    const got = look(put(GX, v));
    // 504차: X 한 축만 바꾸면 세 축이 다 차지 않아 기계 원점이 그대로 — 다시 읽기가 없다(503차 가정 틀림 — 8초 마감을 다 씀).
    // 다시 읽기가 있으면 그것을, 없으면 설정 저장 글의 X가 넣은 값이 될 때를 기다린다(판정은 같은 단언 — 시간만 줄임)
    if (got[0] === null) expect(await until(() => !!input(GX) && ((fake.opens.length > n && !!api.state.parsed) || storedOffX() === Number(v)))).toBe(true);
    expect([...got, app.settings.offsetMm[0]]).toEqual(want);
  });

  it.each([
    ['100', [null, null, 100]],
    ['150', ['true', NOSE, 100]],
    ['1e39', ['true', NOSE, 100]],
    ['0', ['true', POS]],
    ['-1', ['true', POS]],
    ['0.4', [null, null, 0.4]],
  ] as const)('C3 T1 노즈 R %s → %j(차례대로 — 0 이하는 받는 꼴 글 그대로)', async (v, want) => {
    const n = fake.opens.length;
    const got = look(put(NOSE_R, v));
    if (got[0] === null) expect(await until(() => fake.opens.length > n && !!api.state.parsed && !!input(NOSE_R))).toBe(true);
    expect(want.length === 3 ? [...got, app.settings.latheTools[1]?.radiusMm] : got).toEqual(want);
  });
});

describe('503차 ③ 깎기 탭 공구 지름 칸의 뜻 있는 범위(예제 프로그램)', () => {
  let api: Api;
  beforeAll(async () => {
    ({ api } = await start(false));
    api.setPanelTab('sim');
    await api.setSim(true);
    expect(await until(() => simDone(api) && !!input(DIA_T1))).toBe(true);
  });

  it('C5 T1 지름 칸 min·max 속성 0~1000', () => {
    const el = input(DIA_T1)!;
    expect([el.getAttribute('min'), el.getAttribute('max')]).toEqual(['0', '1000']);
  });

  it.each([
    ['0', ['true', POS]],
    ['1001', ['true', DIA]],
    ['1e39', ['true', DIA]],
    ['1000', [null, null, 1000]],
  ] as const)('C4 T1 지름 %s → %j(차례대로 한 칸 — 풀이 줄 글이 받는 꼴 → 범위로 바뀜)', async (v, want) => {
    const got = look(put(DIA_T1, v));
    if (got[0] === null) expect(await until(() => storedDia() === Number(v) && (simDone(api) || simFailed()) && !!input(DIA_T1))).toBe(true);
    expect(want.length === 3 ? [...got, storedDia()] : got).toEqual(want);
  });
});

describe('503차 ③ 사전 — 새 범위 글 셋', () => {
  it.each(CODES)('C6 %s 사전에 범위 글 셋(값 있음·한글 0)', (code) => {
    const d = DICTS.get(code)!;
    expect([COORD, NOSE, DIA].map((k) => typeof d[k] === 'string' && d[k].length > 0 && !/[가-힣]/.test(d[k]))).toEqual([true, true, true]);
  });
});
