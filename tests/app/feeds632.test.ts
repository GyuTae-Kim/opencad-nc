// @vitest-environment jsdom
/**
 * 632차: 깎기 탭의 「깎는 양에 맞춰 이송 고치기」 상자(src/app/feeds-ui.ts). 재고 짓는 셈의 답은 tests/feeds632.test.ts가 본다.
 * 해석 워커와 깎기 워커는 같은 셈을 바로 부른다.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import { SimRunner } from '../../src/sim/runner';

class AnyWorker {
  onmessage: ((e: { data: never }) => void) | null = null;
  private readonly runner = new SimRunner((data) => this.onmessage?.({ data: data as never }), (run) => queueMicrotask(run), 1e9);
  constructor(private readonly url: URL) {}
  postMessage(m: never): void {
    if (String(this.url).includes('sim.worker')) return this.runner.handle(m);
    const { id, name, bytes, nc } = m as { id: number; name: string; bytes: ArrayBuffer; nc: never };
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } as never }));
  }
  terminate(): void {}
}
const TEXT = '%\nO1\n(T1 D=10. - FLAT END MILL)\nG21 G90 G17 G94 G54\nT1 M6\nS3000 M3\nG0 X-30. Y-2. Z5.\nZ-4.\nG1 X50. F600.\nY30.\nG0 Z5.\nG81 X70. Y20. Z-6. R2.\nG80\nG0 Z50.\nM30\n%\n';
let sim: SimView;
let d: NcDoc;
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const find = (label: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!;
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const group = (): HTMLElement => {
  const body = document.createElement('div');
  sim.renderTab(body, d);
  return [...body.querySelectorAll('section')].find((s) => s.querySelector('h3')!.textContent === '깎는 양에 맞춘 이송')!;
};
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return out.filter((x) => /[가-힣]/.test(x)).flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
const open = async (): Promise<void> => {
  group().querySelector('button')!.click();
  await vi.waitFor(() => expect(find('짓고 견주기')?.disabled).toBe(false));
};

describe('깎는 양에 맞춰 이송 고치기 상자', () => {
  beforeAll(async () => {
    vi.stubGlobal('Worker', AnyWorker);
    const app = document.createElement('div');
    app.id = 'app';
    document.body.replaceChildren(app);
    d = createDoc('part.nc', TEXT.length, parseForView('part.nc', new TextEncoder().encode(TEXT)));
    const quiet = (): void => {};
    const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet };
    sim = new SimView(host);
    sim.setOptions({ res: 256 });
    sim.setOn(true);
    await vi.waitFor(() => expect(group()).toBeTruthy());
  });
  afterAll(() => {
    sim.setOn(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('소재를 어림했으면 올리지 않는다고 말하고, 한도를 비우면 바꾸지 않은 까닭을 말한다', async () => {
    await open();
    expect([...box().querySelectorAll('thead th')].map((x) => x.textContent)).toEqual(['공구', 'F(mm/min)', '가장 힘든 자리(cm³/min)', '가장 적게 깎는 자리(cm³/min)', '허공']);
    expect(box().textContent).toContain('소재의 크기를 정하지 않아 F를 올리지 않습니다.');
    find('짓고 견주기').click();
    await vi.waitFor(() => expect([...box().querySelectorAll('.rs-why li')].map((x) => x.textContent)).toEqual(['넣은 한도 안에서 바꿀 F가 없습니다.', '가장 작은 F를 넣지 않아 줄이지 않았습니다.', '소재의 크기를 정하지 않아 올리지 않았습니다.']));
    expect([find('새 파일로 저장').disabled, left()]).toEqual([true, []]);
    find('닫기').click();
  });

  it('소재를 정하고 한도를 넣으면 짓고, 고치기 전과 뒤 · 바뀐 줄 · 손대지 않은 것을 보인다. 값을 고치면 버린다. 저장한 글은 F만 다르다', async () => {
    const saved = vi.spyOn(files, 'saveText').mockImplementation(() => {});
    sim.setOptions({ stock: { min: [0, 0, -20], max: [80, 40, 0] } });
    await vi.waitFor(() => expect(group()).toBeTruthy());
    await open();
    put('가장 작은 F T1', '200');
    put('허공의 F T1', '3000');
    const over = [...box().querySelectorAll('label')].find((x) => x.textContent === '처음 F를 넘겨도 됨')!.querySelector('input')!;
    over.click();
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    const text = [...box().querySelectorAll('.uf-text code')].map((x) => x.textContent!);
    expect([text[0], text.some((x) => /^G1 X50\. F2\d\d\.$/.test(x)), text.includes('F600.')]).toEqual([expect.stringMatching(/^G1 X-\d+\.?\d* F[23]\d{3}\.$/), true, true]);
    expect([...box().querySelectorAll('.rs-why li')].map((x) => x.textContent).filter((x) => x!.startsWith('사이클'))).toEqual(['사이클(구멍 · 탭 · 보링 · 포켓) — 1줄, 12번 줄']);
    expect(left()).toEqual([]);
    put('한 번에 바꾸는 몫(%)', '3');
    expect([find('새 파일로 저장').disabled, box().querySelector('[aria-invalid="true"]') !== null]).toEqual([true, true]);
    put('한 번에 바꾸는 몫(%)', '50');
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    find('새 파일로 저장').click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    const [name, tail, bytes] = saved.mock.calls[0]!;
    const plain = (t: string): string[] => t.split('\n').map((x) => x.replace(/ F[\d.]+$/, '')).filter((x) => !/^G1 X-?\d+\.?\d*$/.test(x) || x === 'G1 X50.');
    expect([name, tail, plain(new TextDecoder().decode(bytes)).filter((x) => !/^F\d+\.$/.test(x))]).toEqual(['part.nc', '-feed.nc', plain(TEXT)]);
  });

  it('길을 색으로 칠하면 그 뜻과 지우는 단추가 나온다', async () => {
    await open();
    find('3D의 길에 색으로 보기').click();
    await vi.waitFor(() => expect(group().textContent).toMatch(/길의 색은 부피율입니다\. 0[\d.]+ cm³\/min허공/));
    const mesh = sim.sceneFor(d).meshes.find((x) => x.id === 'sim-feed')!;
    // 허공은 회색, 토막마다 네모 하나
    expect([mesh.positions.length / 12, mesh.indices!.length / 6, Math.max(...mesh.indices!) < mesh.positions.length / 3, [...mesh.colors!.slice(0, 3)].map((v) => Math.round(v * 100))]).toEqual([mesh.colors!.length / 16, mesh.colors!.length / 16, true, [60, 60, 65]]);
    [...group().querySelectorAll('button')].find((b) => b.textContent === '길의 색 지우기')!.click();
    expect([group().querySelectorAll('button').length, sim.sceneFor(d).meshes.some((x) => x.id === 'sim-feed')]).toEqual([1, false]);
  });
});
