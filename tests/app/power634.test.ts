// @vitest-environment jsdom
/**
 * 634차: 깎기 탭의 「깎는 힘과 동력」 상자(src/app/power-ui.ts)와 작업 시트의 표, 이송 고치기에 거는 한도(feeds-ui.ts), 선반의 「척과 심압대」(turn-ui.ts). 셈의 답은 tests/power634.test.ts가 본다.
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
const MILL = '%\nO1\n(T1 D=10. - FLAT END MILL)\n(T2 D=8. - DRILL)\nG21 G90 G17 G94 G54\nT1 M6\nS2000 M3\nG0 X-30. Y0. Z5.\nZ-4.\nG1 X50. F800.\nY30.\nG0 Z5.\nT2 M6\nS1000 M3\nG0 X70. Y20. Z5.\nG1 Z-10. F200.\nG0 Z50.\nM30\n%\n';
const TURN = '(T0101 CNMG120408 OD)\nG21 G99 G97 S1000 M3\nT0101\nG0 X46 Z2\nG1 Z-41 F0.2\nG0 X200\nG0 Z10\nM30\n';
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const find = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!;
const put = (root: ParentNode, label: string, v: string): void => {
  const el = root.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
const show = async (name: string, text: string): Promise<{ sim: SimView; d: NcDoc; tab: () => HTMLElement }> => {
  const d = createDoc(name, text.length, parseForView(name, new TextEncoder().encode(text)));
  const quiet = (): void => {};
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet };
  const sim = new SimView(host);
  sim.setOptions({ res: 256 });
  sim.setOn(true);
  const tab = (): HTMLElement => {
    const body = document.createElement('div');
    sim.renderTab(body, d);
    return body;
  };
  await vi.waitFor(() => expect(find(tab(), '깎는 힘과 동력 보기…')).toBeTruthy());
  return { sim, d, tab };
};

beforeAll(() => {
  vi.stubGlobal('Worker', AnyWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('깎는 힘과 동력 상자', () => {
  let at: Awaited<ReturnType<typeof show>>;
  beforeAll(async () => {
    at = await show('part.nc', MILL);
    at.sim.setOptions({});
  });
  afterAll(() => at.sim.setOn(false));

  it('재료와 기계를 넣으면 드릴의 토크와 한도의 몫이 나온다. 값은 이 문서에 기억하고 시트에도 실린다', async () => {
    const saved = vi.spyOn(files, 'savePower').mockImplementation(() => {});
    expect((await at.sim.printedLoad(at.d, () => {}, new AbortController().signal))!.some((x) => x.textContent === '깎는 힘과 동력')).toBe(false);
    find(at.tab(), '깎는 힘과 동력 보기…').click();
    await vi.waitFor(() => expect(box()?.querySelector('[role="status"]')?.textContent).toBe('재료의 비절삭 저항 kc1을 넣으면 셈합니다.'));
    put(box(), '비절삭 저항 kc1(N/mm²)', '2000');
    expect(box().querySelector('[role="status"]')!.textContent).toBe('한도를 넣지 않아 견주지 않았습니다.');
    // 드릴 지름 8 · fn 0.2 · kc 2000: kW = π/4 · 64 · 200 · 2000 ÷ 6e7 = 0.3351, N·m = 3.20, 미는 힘 = 0.5 · 2000 · 4 · 0.2 · sin 59° = 685.7
    const drill = (): string[] => [...[...box().querySelectorAll('tbody tr')].find((r) => r.textContent!.startsWith('T2'))!.querySelectorAll('td')].map((c) => c.firstElementChild?.textContent ?? c.textContent!);
    expect(drill()).toEqual(['T2', '0.335', '3.2', '686', '—']);
    const area = box().querySelector('textarea')!;
    area.value = '1000 2.5\nx 3';
    area.dispatchEvent(new Event('change'));
    expect([area.getAttribute('aria-invalid'), box().querySelector('#pw-table-err')!.textContent]).toEqual(['true', '2번째 줄을 읽지 못했습니다. 「1000 95」처럼 회전수와 토크를 적으십시오.']);
    area.value = '1000 2.5\n4000 10';
    area.dispatchEvent(new Event('change'));
    expect([area.getAttribute('aria-invalid'), drill()[4]]).toEqual([null, '128%']);
    // 날 수를 모르는 공구는 지수를 넣으면 셈하지 못한다고 말한다
    put(box(), '칩이 얇아질 때의 지수 mc', '0.25');
    expect([...box().querySelectorAll('.rs-why li')].map((x) => x.textContent).filter((x) => x!.startsWith('날 수'))).toHaveLength(1);
    put(box(), '칩이 얇아질 때의 지수 mc', '');
    expect(left(box())).toEqual([]);
    find(box(), '동력과 토크 CSV로 저장').click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    expect(saved.mock.calls[0]![1].map((t) => t.length)).toEqual([3, 4, 1]);
    find(box(), '닫기').click();
    const sheet = document.createElement('div');
    sheet.append(...(await at.sim.printedLoad(at.d, () => {}, new AbortController().signal))!);
    expect(sheet.textContent).toContain('한도를 넘는 줄 ');
    expect(sheet.textContent).toContain('재료 재료 1 (kc1 2,000 N/mm²) · 기계 기계 1 (S1000 2.5 N·m, S4000 10 N·m)');
    expect(left(sheet)).toEqual([]);
  });

  it('앞 판과 견주고, 이송 고치기에 한도를 걸면 넘던 줄을 줄였다고 말한다', async () => {
    find(at.tab(), '깎는 힘과 동력 보기…').click();
    await vi.waitFor(() => expect(find(box(), '앞 판과 견주기…')).toBeTruthy());
    find(box(), '앞 판과 견주기…').click();
    const pick = document.querySelector<HTMLInputElement>('body > input[type="file"]')!;
    const old = new TextEncoder().encode(MILL.replace('F200.', 'F400.'));
    Object.defineProperty(pick, 'files', { value: [{ name: 'part-old.nc', size: old.length, arrayBuffer: () => Promise.resolve(old.slice().buffer) }] });
    pick.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(box().querySelectorAll('table')).toHaveLength(2));
    expect([...[...box().querySelectorAll('table')[1]!.querySelectorAll<HTMLTableRowElement>('tbody tr')].find((r) => r.textContent!.startsWith('T2'))!.cells].map((c) => c.textContent)).toEqual(['T2', '0.67', '0.335', '6.4', '3.2']);
    expect(left(box())).toEqual([]);
    find(box(), '닫기').click();
    // 날의 힘: Q 16 000 · 2000이면 0.533 kW · 2.55 N·m, 표의 2000 rpm에서는 5 N·m쯤이라 넉넉하다. 공구가 견딜 힘을 300 N으로 두면 넘는다(510 N)
    localStorage.setItem('opencad-nc.power', JSON.stringify({ docs: { 'part.nc': { stuff: '재료 1', spindle: '기계 1', tools: { 1: { force: 300 } } } } }));
    find(at.tab(), '깎는 양에 맞춰 이송 고치기…').click();
    await vi.waitFor(() => expect(find(box(), '짓고 견주기')?.disabled).toBe(false));
    put(box(), '가장 작은 F T1', '100');
    const force = [...box().querySelectorAll('label')].find((l) => l.textContent!.startsWith('주축의 동력'))!.querySelector('input')!;
    force.click();
    find(box(), '짓고 견주기').click();
    await vi.waitFor(() => expect(box().textContent).toContain('힘과 동력의 한도를 넘던 줄 '));
    const said = [...box().querySelectorAll('p')].find((p) => p.textContent!.startsWith('힘과 동력의 한도를'))!.textContent!;
    // 드릴의 줄은 손대지 않으므로 넘던 채로 남는다
    expect(said).toMatch(/^힘과 동력의 한도를 넘던 줄 3개 가운데 2개를/);
    expect(box().textContent).toContain('아직 한도를 넘는 줄이 1개 있습니다.');
    expect(left(box())).toEqual([]);
    force.click();
    find(box(), '닫기').click();
  });
});

describe('선반의 척과 심압대', () => {
  it('지름과 Z를 함께 넣으면 닿는 줄을 적고 시트에도 싣는다. 비우면 보지 않는다. 이 문서에 기억한다', async () => {
    const { sim, d, tab } = await show('turn.nc', TURN);
    const heads = (): string[] => [...tab().querySelectorAll('h3')].map((x) => x.textContent!).filter((x) => x.startsWith('척'));
    expect(heads()).toEqual(['척과 심압대']);
    put(tab(), '척의 바깥지름', '160');
    expect(heads()).toEqual(['척과 심압대']);
    put(tab(), '조의 앞면 Z', '-40');
    await vi.waitFor(() => expect(heads()).toEqual(['척 · 심압대에 닿음 2곳', '척과 심압대']));
    const body = tab();
    const group = [...body.querySelectorAll('section')].find((s) => s.querySelector('h3')!.textContent!.startsWith('척 · 심압대에'))!;
    expect([...group.querySelectorAll('li')].map((x) => x.textContent)).toEqual(['5번 줄T1 · 날 → 척 · 이송 · 깊이 1 mm', '6번 줄T1 · 날 → 척 · 급속 · 깊이 1 mm']);
    expect(left(body)).toEqual([]);
    const sheet = document.createElement('div');
    sheet.append(...(await sim.printedLoad(d, () => {}, new AbortController().signal))!);
    expect([sheet.textContent!.includes('공구가 닿는 줄 2곳'), sheet.textContent!.includes('심압대는 넣지 않아'), left(sheet)]).toEqual([true, true, []]);
    expect(Object.values(JSON.parse(localStorage.getItem('opencad-nc.sim.turn')!) as object)[0]).toEqual({ hold: { dia: 160, jaw: -40 } });
    // 선반의 동력: 지름 50인 봉에서 kc 2000 · 절입 2 · 이송 0.2면 힘 800 N
    put(tab(), '소재의 바깥지름', '50');
    await vi.waitFor(() => expect(find(tab(), '깎는 힘과 동력 보기…')).toBeTruthy());
    find(tab(), '깎는 힘과 동력 보기…').click();
    await vi.waitFor(() => expect(box()?.querySelector('tbody tr')).toBeTruthy());
    expect(box().querySelector('tbody tr td:nth-child(4)')!.firstElementChild!.textContent).toBe('800');
    find(box(), '닫기').click();
    put(tab(), '조의 앞면 Z', '');
    await vi.waitFor(() => expect(heads()).toEqual(['척과 심압대']));
    sim.setOn(false);
  });
});
