// @vitest-environment jsdom
/**
 * 607차: 작업 시트와 CSV에 싣는 깎는 양(sim.ts printedLoad · load-ui.ts · export-data.ts loadCsv)과, 기계의 가속도를 넣는 칸(panel-info.ts).
 * 깎기 탭에 보이는 수 · 종이의 수 · CSV의 수가 같은지, 재는 사이에 바뀐 것(그만두기 · 다른 문서 · 소재)을 어떻게 하는지 본다. 워커는 실행기를 바로 부르는 대역이라 셈은 앱과 같다.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePointCount = 0;
    scene: unknown = null;
    constructor(host: HTMLElement) {
      this.canvas = document.createElement('canvas');
      host.append(this.canvas);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setScene(s: unknown): void {
      this.scene = s;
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
    dispose(): void {}
  }
  return { ParseWorkerClient };
});

import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { fmtNum } from '../../src/app/format';
import { installLocalization } from '../../src/app/i18n';
import type { NcDoc } from '../../src/app/doc';
import type { SimView } from '../../src/app/sim';
import type { SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { useSimTimers } from './sim-timers';

useSimTimers();

async function until(ok: () => unknown, ms = 4000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

/** 살아 있는 워커마다의 할 일. 한 번에 조금씩 깎아 진행을 여러 번 알린다 */
const workers = new Set<InlineWorker>();
let made = 0;
class InlineWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  readonly steps: (() => void)[] = [];
  quiet = false;
  meshes = 0;
  private readonly runner = new SimRunner(
    (data) => {
      if (data.type === 'update') this.meshes += data.tiles.length + (data.walls ? 1 : 0) + (data.bottom ? 1 : 0);
      this.onmessage?.({ data });
    },
    (run) => this.steps.push(run),
    0,
  );
  constructor() {
    workers.add(this);
    made++;
  }
  postMessage(m: Parameters<SimRunner['handle']>[0]): void {
    if (m.type === 'init') this.quiet = !!m.quiet;
    this.runner.handle(m);
  }
  terminate(): void {
    workers.delete(this);
  }
}
const work = (most = 1e6): void => {
  for (let k = 0; k < most; k++) {
    const w = [...workers].find((x) => x.steps.length);
    if (!w) return;
    w.steps.shift()!();
  }
};

const TEXT = `%
O1
(T1 D=10. CR=0. - FLAT END MILL)
G21 G90 G17 G54
T1 M6
S3000 M3
G0 X-10. Y0. Z5.
G1 Z-1. F600
X40.
Z-6.
X60.
Z-1.
X110.
G0 Z5.
T2 M6
G0 X20. Y20.
G81 X20. Y20. Z-9. R2. F100
X40.
G80
M30
%
`;
let blob: Blob | null = null;
let root: HTMLElement;
let app: NcViewerApp;
let printed: Element[] = [];
/** 내려받은 것: 이름과 글 */
const files: [string, string][] = [];
const api = () => window.opencadApp!;
const group = (t: string): HTMLElement => [...root.querySelectorAll<HTMLElement>('.prop-group')].find((g) => g.querySelector('h3')?.textContent === t)!;
const button = (t: string, inside: Element = root): HTMLButtonElement => [...inside.querySelectorAll('button')].find((b) => b.textContent === t)!;
const open = async (name: string, text: string): Promise<NcDoc> => {
  await api().open(name, text);
  expect(await until(() => api().state.docName === name && api().state.parsed)).toBe(true);
  api().setPanelTab('info');
  expect(await until(() => !!group('작업 시트'))).toBe(true);
  return (app as unknown as { doc: NcDoc }).doc;
};
const sheet = (): HTMLElement => group('작업 시트');
const asking = (on: boolean): void => {
  const cb = sheet().querySelector<HTMLInputElement>('input[type=checkbox]')!;
  if (cb.checked !== on) cb.click();
};
const measuring = (): boolean => [...workers].some((w) => w.quiet);
/** 표의 줄마다 칸 글(누르는 줄 이름도 글로) */
const cells = (s: Element): string[][] => [...s.querySelectorAll('table[aria-label="공구마다 한꺼번에 깎는 양"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));
const says = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (/[가-힣]/.test(walk.currentNode.textContent!)) out.push(walk.currentNode.textContent!);
  return out;
};

beforeAll(async () => {
  vi.stubGlobal('Worker', InlineWorker);
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(window, 'print').mockImplementation(() => {
    window.dispatchEvent(new Event('beforeprint'));
    printed.push(document.querySelector('body > .sheet')!);
  });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => ((blob = b), 'blob:a.test/1'), revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const r = new FileReader();
    r.onload = () => files.push([this.download, r.result as string]);
    r.readAsText(blob!);
  });
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  app = new NcViewerApp(root);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
beforeEach(() => {
  printed = [];
  localStorage.clear();
});

describe('작업 시트의 깎는 양', () => {
  it('고르지 않으면 깎지 않는다. 고르면 깎기를 켜지 않고 한 번 깎아 싣고, 깎기 탭 · 종이 · CSV의 수가 같다', async () => {
    await open('a.nc', TEXT);
    asking(false);
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(() => printed.length)).toBe(true);
    expect([made, cells(printed[0]!)]).toEqual([0, []]);
    asking(true);
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(measuring)).toBe(true);
    const quiet = [...workers].find((w) => w.quiet)!;
    // 다시 그린 패널에서도 이어서 보인다
    work(1);
    api().setPanelTab('code');
    api().setPanelTab('info');
    expect(await until(() => !!group('작업 시트')?.querySelector('[role=status]'))).toBe(true);
    const status = sheet().querySelector<HTMLElement>('[role=status]')!;
    expect([status.hidden, /^깎는 양을 재는 중입니다\. \d+%$/.test(status.textContent!), button('그만두기', sheet()).hidden, button('작업 시트 인쇄…', sheet()).getAttribute('aria-disabled')]).toEqual([false, true, false, 'true']);
    work();
    expect(await until(() => printed.length > 1)).toBe(true);
    expect([quiet.meshes, workers.size, sheet().querySelector<HTMLElement>('[role=status]')!.hidden, api().state.sim!.on]).toEqual([0, 0, true, false]);
    const paper = printed[1]!;
    const rows = cells(paper);
    expect(rows.map((r) => r[0])).toEqual(['T1', 'T1 곧장 내려감', 'T2 곧장 내려감']);
    expect(rows[0]![2]).toBe('611번 줄');
    // 추정한 소재, 지름을 모르는 공구, 가속을 셈하지 않은 부피율을 말한다
    const text = paper.textContent!;
    for (const w of ['소재 상자를 절삭 범위에서 추정했습니다', '깎은 소재 상자: ', '이 값으로 깎았습니다: T2 평 엔드밀 Ø6 기본값', '적힌 이송으로 걸리는 시간', '시간에 가속과 감속은 넣지 않았습니다.']) expect(text.includes(w), w).toBe(true);
    // 깎기를 켜면 같은 값이고, 이미 쟀으면 다시 깎지 않는다
    const n = made;
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(() => printed.length > 2)).toBe(true);
    expect([made, cells(printed[2]!)]).toEqual([n, rows]);
    await api().setSim(true);
    work();
    api().setPanelTab('sim');
    const tab = group('한꺼번에 깎는 양');
    expect(cells(tab)).toEqual(rows);
    const spots = [...tab.querySelectorAll('.warn-item .msg')].map((e) => e.textContent!);
    expect([...paper.querySelectorAll('ul')][0]!.querySelectorAll('li')).toHaveLength(spots.length);
    expect([...paper.querySelectorAll('ul')][0]!.textContent).toContain(spots[0]!);
    button('깎는 양 CSV로 저장', tab).click();
    expect(await until(() => files.length)).toBe(true);
    expect(files[0]![0]).toBe('a-load.csv');
    const [head, first, , third, blank, more, spot] = files[0]![1].replace(/^\ufeff/, '').split('\r\n').map((l) => l.split(',').map((x) => x.replaceAll('"', '')));
    expect(head).toEqual(['번호', '이름', '가공', '이송 최소(mm/min)', '이송 최대(mm/min)', '시작 줄', '부피(cm³)', '가장 깊은 절입(mm)', '절입 줄', '보통 부피율(cm³/min)', '가장 큰 부피율(cm³/min)', '부피율 줄', '소재 상자']);
    // 화면은 「값 + 줄」이 한 칸이다
    const same = (r: string[]): string[] => [r[6]!, `${r[7]}${r[8]}번 줄`, r[9]!, `${r[10]}${r[11]}번 줄`];
    expect([same(first!), same(third!)]).toEqual([rows[0]!.slice(1), rows[2]!.slice(1)]);
    expect([first![0], first![12], third![2], blank]).toEqual(['T1', '절삭 범위에서 추정', '곧장 내려감', ['']]);
    expect([more!.length, spot!.length, spots[0]!.startsWith(`T1 · 보통의 ${spot![4]}배`), spots[0]!.includes(`깊이 ${spot![9]} mm`)]).toEqual([15, 15, true, true]);
    // 독일어 표: 칸은 ;, 소수점은 쉼표
    document.documentElement.lang = 'de';
    button('깎는 양 CSV로 저장', tab).click();
    expect(await until(() => files.length > 1)).toBe(true);
    document.documentElement.lang = 'ko';
    expect(files[1]![1].split('\r\n')[1]).toContain(`;${first![9]!.replace('.', ',')};`);
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => [...says(paper), ...says(sheet() ?? tab), ...head!, ...more!].filter((x) => /[가-힣]/.test(translate(x, lang, true))).map((x) => `${lang}: ${x}`));
    expect(left).toEqual([]);
    await api().setSim(false);
  });

  it('재는 사이: 그만두거나 다른 문서를 열면 인쇄하지 않고, 소재를 바꾸면 새 소재로 다시 잰다', async () => {
    const d = await open('b.nc', TEXT.replace('X110.', 'X120.'));
    asking(true);
    const start = async (): Promise<void> => {
      button('작업 시트 인쇄…', sheet()).click();
      expect(await until(measuring)).toBe(true);
      work(1);
    };
    await start();
    button('그만두기', sheet()).focus();
    button('그만두기', sheet()).click();
    expect(await until(() => sheet().querySelector<HTMLElement>('[role=status]')!.hidden)).toBe(true);
    // 숨은 버튼에 있던 초점은 인쇄 버튼으로
    expect([workers.size, printed.length, document.activeElement?.textContent]).toEqual([0, 0, '작업 시트 인쇄…']);
    await start();
    const sim = app.simPick() as SimView;
    sim.setOptions({ stock: { min: [-20, -20, -30], max: [130, 40, 2] } });
    work();
    // 옛 소재로 잰 것은 싣지 않는다
    expect(await until(measuring)).toBe(true);
    work();
    expect(await until(() => printed.length)).toBe(true);
    expect([printed[0]!.textContent!.includes('150 × 60 × 32 mm, 최소 / 최대 -20, -20, -30 / 130, 40, 2 (직접 정함)'), printed[0]!.textContent!.includes('추정했습니다')]).toEqual([true, false]);
    sim.setOptions({ stock: null });
    await start();
    await open('c.nc', 'G21 G90\nG0 X0 Y0 Z5\nX10\nM30\n');
    work();
    expect(await until(() => workers.size === 0)).toBe(true);
    expect([printed.length, d.nc === null]).toEqual([1, false]);
    // 깎는 이동이 없는 프로그램: 까닭을 적고 나머지는 그대로 인쇄한다
    expect(await until(() => button('작업 시트 인쇄…', sheet()).getAttribute('aria-disabled') === 'false')).toBe(true);
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(() => printed.length > 1)).toBe(true);
    expect(printed[1]!.textContent).toContain('시뮬레이션하지 않음');
  });
});

describe('폴더째 견준 짝의 시트에 싣는 깎는 양', () => {
  it('다른 문서를 화면에 손대지 않고 깎아, 그 문서를 열고 인쇄한 것과 같은 표를 준다. 인치 문서의 자리는 넷째까지이고, 그만두면 없다(633차)', async () => {
    const other = await open('p.nc', TEXT.replace('G21', 'G20').replaceAll('Z-6.', 'Z-3.'));
    // 곁에서 깎는 것도 같은 칸 수로(useSimTimers는 화면의 깎기만 줄인다)
    (app.simPick() as SimView).setOptions({ res: 256 });
    asking(true);
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(measuring)).toBe(true);
    work();
    expect(await until(() => printed.length)).toBe(true);
    const own = printed[0]!.textContent!;
    const now = await open('q.nc', TEXT);
    const sim = app.simPick() as SimView;
    const stop = new AbortController();
    const percents: number[] = [];
    const asked = sim.loadApart(other, (n) => percents.push(n), stop.signal);
    expect(await until(measuring)).toBe(true);
    work();
    const got = document.createElement('div');
    got.append(...(await asked)!);
    // 표와 목록의 글이 모두 같다(인치의 넷째 자리까지)
    expect([got.textContent!.length > 500, own.includes(got.textContent!), /\d\.\d{4}(?!\d)/.test(got.textContent!)]).toEqual([true, true, true]);
    expect([percents.length > 0, (app as unknown as { doc: NcDoc }).doc === now, fmtNum(1.23456)]).toEqual([true, true, '1.235']);
    const again = sim.loadApart({ ...other, nc: { ...other.nc! } } as NcDoc, () => {}, stop.signal);
    expect(await until(measuring)).toBe(true);
    stop.abort();
    work();
    expect(await again).toBeNull();
    sim.setOptions({ res: 'auto' });
  });
});

describe('기계의 가속도를 넣는 칸', () => {
  it('하나만 넣으면 시간은 그대로이고 무엇이 모자란지 말한다. 둘 다 넣으면 정보 탭 · 공구 · 재생 · 시트의 시간이 함께 늘고, 값은 기억한다', async () => {
    const d = await open('e.nc', TEXT);
    const was = d.nc!;
    const value = (k: string): string => [...group('공구 경로').querySelectorAll('.prop-row')].find((r) => r.querySelector('.k')?.textContent === k)?.querySelector('.v')?.textContent ?? '없음';
    expect([value('가속과 감속'), was.pace]).toEqual(['셈에 넣지 않음', undefined]);
    const put = (label: string, v: string): void => {
      const el = group('기계·읽기 설정').querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    put('축 가속도(mm/s²) — X', '500');
    expect([group('기계·읽기 설정').textContent!.includes('모서리를 둥글리는 폭도 넣어야'), d.nc === was]).toEqual([true, true]);
    put('모서리를 둥글리는 폭(mm)', '-1');
    expect(d.nc).toBe(was);
    put('모서리를 둥글리는 폭(mm)', '0.05');
    expect(await until(() => d.nc !== was && value('가속과 감속') === '셈에 넣음')).toBe(true);
    const now = d.nc!;
    expect([now.pace!.accel, now.pace!.corner, group('공구 경로').textContent!.includes('축 가속도 X 500 · Y 500 · Z 500 mm/s², 모서리를 둥글리는 폭 0.05 mm')]).toEqual([[500, 500, 500], 0.05, true]);
    const added = now.stats.time - was.stats.time;
    expect([added > 0.1, Math.abs(now.timeline.at(-1)! - was.timeline.at(-1)! - added) < 1e-3, Math.abs(now.tools.reduce((s, t) => s + t.time, 0) - now.stats.time) < 1e-3]).toEqual([true, true, true]);
    asking(false);
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(() => printed.length)).toBe(true);
    expect(printed[0]!.textContent).toContain('시간에 기계의 가속과 감속을 넣었습니다: 축 가속도 X 500');
    expect(JSON.parse(localStorage.getItem('opencad-nc.settings')!)).toMatchObject({ accelMm: [500, null, null], cornerMm: 0.05 });
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => [...says(group('공구 경로')), ...says(group('기계·읽기 설정')), ...says(printed[0]!)].filter((x) => /[가-힣]/.test(translate(x, lang, true))).map((x) => `${lang}: ${x}`));
    expect(left).toEqual([]);
  });

  it('608차: 도는 시간을 뺀 블록과 프로그램이 적은 폭을 정보 탭과 시트가 말하고, 회전축 급속을 넣으면 그 시간이 든다', async () => {
    const d = await open('f.nc', '%\nO7 (HAAS)\nG21 G90 G17\nT1 M6\nG187 E0.2\nG0 X0 Y0 Z5\nG1 Z0 F600\nX50\nY50\nG0 A90\nG187 P3\nG187 E0.01\nG1 X0\nG1 A0\nG0 Z50\nM30\n%');
    const said = (): string[] => [...group('공구 경로').querySelectorAll('.prop-row, .hint')].map((e) => e.textContent!);
    const put = (label: string, v: string): void => {
      const el = group('기계·읽기 설정').querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const pick = (re: RegExp): string[] => said().filter((x) => re.test(x));
    expect(pick(/도는 시간/)).toEqual(['급속으로 도는 블록 1개는 도는 시간을 뺐습니다. 기계·읽기 설정에 회전축 급속을 넣으면 셈합니다.', '도는 각이나 이송의 뜻을 모르는 블록 1개는 도는 시간을 다 넣지 못했습니다.']);
    expect(await until(() => (put('축 가속도(mm/s²) — X', '500'), put('모서리를 둥글리는 폭(mm)', '0.05'), !!d.nc!.pace))).toBe(true);
    const was = d.nc!;
    put('회전축 급속(도/분)', '3600');
    expect(await until(() => d.nc !== was)).toBe(true);
    expect(d.nc!.stats.time - was.stats.time).toBeCloseTo(3, 3);
    expect(pick(/도는 시간/)).toEqual(['회전축이 더 오래 도는 시간0:03.0', '도는 각이나 이송의 뜻을 모르는 블록 1개는 도는 시간을 다 넣지 못했습니다.']);
    expect(pick(/폭 0|쓰지 않은|번 줄: /).map((x) => x.replace(/\d+:\d\d\.\d$/, ''))).toEqual([expect.stringContaining('축 가속도'), '폭 0.2 mm · 5번 줄', '폭 0.01 mm · 12번 줄', '쓰지 않은 폭 · 정밀도의 줄 수1', expect.stringMatching(/^11번 줄: 이 프로그램이 적은 폭이나 정밀도/)]);
    asking(false);
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(() => printed.length)).toBe(true);
    for (const w of [/프로그램이 적은 폭으로 셈한 시간:폭 0\.2 mm · 5번 줄 \d:\d\d\.\d폭 0\.01 mm · 12번 줄 \d/, /11번 줄: 이 프로그램이 적은 폭이나/, /블록 1개는 도는 시간을 다 넣지/]) expect(printed[0]!.textContent).toMatch(w);
    expect(JSON.parse(localStorage.getItem('opencad-nc.settings')!)).toMatchObject({ rotaryRapid: 3600 });
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => [...says(group('공구 경로')), ...says(group('기계·읽기 설정')), ...says(printed[0]!)].filter((x) => /[가-힣]/.test(translate(x, lang, true))).map((x) => `${lang}: ${x}`));
    expect(left).toEqual([]);
    // 줄 번호와 섞은 글(번역층이 건너뛰는 칸)도 그 언어로 그린다
    history.replaceState(null, '', '/opencad-nc/en/');
    const stop = await installLocalization(document.body);
    api().setPanelTab('tools');
    api().setPanelTab('info');
    const mixed = [...document.querySelectorAll('.prop-row .k[data-i18n-skip], .hint > [data-i18n-skip]')];
    stop();
    history.replaceState(null, '', '/');
    expect([mixed.length, mixed.flatMap(says)]).toEqual([3, []]);
  });

  it('609차: 회전축이 이송을 묶는 줄을 정보 탭의 목록과 시트가 말하고, 누르면 그 줄로 다시 누르면 가장 느린 줄로 간다. Haas에서만 지름을 넣는 칸이 있다', async () => {
    const body = 'G21 G90 G17\nT1 M6\nG0 X0 Y0 Z5\nG234 H1\nG1 Z0 F1000\nX100 B9\nX110 B99\nX120 B-81\nX220 B0\nX221 B90\nG49\nG1 B0\nG0 Z50\nM30\n%';
    const d = await open('f.nc', `%\nO7 (HAAS)\n${body}`);
    const put = (label: string, v: string): void => {
      const el = group('기계·읽기 설정').querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const heads = (): string[] => [...root.querySelectorAll('h3')].map((x) => x.textContent!).filter((x) => x.startsWith('회전축이'));
    // 급속을 모르면 드는 회전만(앞 시험이 넣은 값은 지운다)
    if (d.nc!.turning!.rapid) {
      const old = d.nc!;
      put('회전축 급속(도/분)', '');
      expect(await until(() => d.nc !== old)).toBe(true);
    }
    expect([heads(), group('공구 경로').textContent!.includes('이송에 드는 가장 빠른 회전 · 12번 줄90,000도/분')]).toEqual([[], true]);
    let was = d.nc!;
    put('회전축 급속(도/분)', '6000');
    expect(await until(() => d.nc !== was)).toBe(true);
    expect(heads()).toEqual(['회전축이 이송을 묶는 블록 3개']);
    const list = (): HTMLButtonElement[] => [...group('회전축이 이송을 묶는 블록 3개').querySelectorAll<HTMLButtonElement>('li button')];
    expect(list().map((b) => b.textContent)).toEqual(['9번 줄이어진 2줄, 가장 느린 곳은 적힌 이송의 33.3%', '12번 줄적힌 이송의 6.7%']);
    const at: number[] = [];
    for (let k = 0; k < 2; k++) {
      list()[0]!.click();
      at.push(d.selLine);
      api().setPanelTab('info');
    }
    expect(at).toEqual([8, 9]);
    // 회전축만 도는 블록은 지름을 넣으면 셈한다: 지름 100의 둘레 90도 ÷ 1,000
    expect(d.nc!.turning!.dim).toBe(1);
    was = d.nc!;
    put('회전축 지름(mm) — B', '100');
    expect(await until(() => d.nc !== was)).toBe(true);
    expect([d.nc!.turning!.dim, Math.round((d.nc!.stats.time - was.stats.time) * 1e3) / 1e3]).toEqual([0, Math.round((25 * Math.PI * 0.06 - 0.9) * 1e3) / 1e3]);
    asking(false);
    button('작업 시트 인쇄…', sheet()).click();
    expect(await until(() => printed.length)).toBe(true);
    expect(printed[0]!.textContent).toMatch(/9번 줄: 회전축 급속에 묶여 적힌 이송으로 가지 못하는 블록 3개의 처음입니다\.12번 줄: 그 가운데 가장 느린 곳으로, 적힌 이송의 6\.7%로 갑니다\./);
    const texts = [...says(group('공구 경로')), ...says(group('회전축이 이송을 묶는 블록 3개')), ...says(group('기계·읽기 설정')), ...says(printed[0]!)];
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => texts.filter((x) => /[가-힣]/.test(translate(x, lang, true))).map((x) => `${lang}: ${x}`))).toEqual([]);
    await open('g.nc', `%\nO7 (FANUC)\n${body.replace('G234', 'G43.4')}`);
    expect(group('기계·읽기 설정').querySelector('input[aria-label^="회전축 지름"]')).toBeNull();
  });
});
