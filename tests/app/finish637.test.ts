// @vitest-environment jsdom
/**
 * 637차: 깎기 탭의 「깎은 면의 거칠기」 상자(src/app/finish-ui.ts). 셈의 답은 tests/finish637.test.ts가 본다. 해석 워커와 깎기 워커는 같은 셈을 바로 부른다.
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
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const find = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!;
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]:is(input, select)`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"], [data-i18n-skip]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
const show = (name: string, text: string, stock?: { min: [number, number, number]; max: [number, number, number] }): { sim: SimView; d: NcDoc; tab: () => HTMLElement } => {
  const bytes = new TextEncoder().encode(text);
  const d = createDoc(name, bytes.length, parseForView(name, bytes));
  const quiet = (): void => {};
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet };
  const sim = new SimView(host);
  sim.setOptions({ res: 256, ...(stock ? { stock } : {}) });
  sim.setOn(true);
  const tab = (): HTMLElement => {
    const body = document.createElement('div');
    sim.renderTab(body, d);
    return body;
  };
  return { sim, d, tab };
};
const NAME = '깎은 면의 거칠기 보기…';
const open = async (tab: () => HTMLElement): Promise<void> => {
  await vi.waitFor(() => expect(find(tab(), NAME)).toBeTruthy());
  find(tab(), NAME).click();
  await vi.waitFor(() => expect(box().querySelector('table[aria-label="공구마다의 이론 거칠기"]')).toBeTruthy());
};
beforeAll(() => {
  vi.stubGlobal('Worker', AnyWorker);
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  localStorage.clear();
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('깎은 면의 거칠기 상자', () => {
  it('선반: 도면의 값을 넣으면 거친 줄과 되는 F를 말하고, F만 낮춘 새 파일을 짓는다. 시트 · CSV · 3D의 색 · 기억', async () => {
    const { sim, d, tab } = show('shaft.nc', '%\nO2\nG21 G40 G18 G99\nT0101 (CNMG120408 OD)\nG97 S800 M3\nG0 X44. Z0.\nG1 X0. F0.1\nG0 X30. Z2.\nG1 Z-20. F0.2\nX36. Z-30. F0.1\nX44.\nG0 X100. Z100.\nM30\n%\n');
    await open(tab);
    const rows = (): string[] => [...box().querySelectorAll('.rs-body > .rs-why')][0]!.textContent!.split('\n');
    expect(rows()[0]).toContain('9번 줄');
    expect(left(box())).toEqual([]);
    put('도면의 거칠기(µm)', '3.2');
    expect(rows()).toEqual(['9번 줄 T1 · 바깥지름 · Rz 6.27 µm (Ra 약 1.61) · 한 바퀴에 0.2 · F0.2 → F0.142']);
    expect(box().querySelector('[role=status]')!.textContent).toBe('넣은 값보다 거친 줄 1개');
    // Ra 3.2는 이론 Rz 12.5쯤이다: 넘는 줄이 없다
    put('거칠기의 종류', 'ra');
    expect(box().querySelector('[role=status]')!.textContent).toBe('셈한 줄에서는 넣은 값보다 거친 데를 찾지 못했습니다.');
    put('거칠기의 종류', 'rz');
    put('도면의 거칠기(µm)', '-1');
    expect(box().querySelector('[aria-label="도면의 거칠기(µm)"]')!.getAttribute('aria-invalid')).toBe('true');
    put('도면의 거칠기(µm)', '3.2');
    [...box().querySelectorAll('label')].find((l) => l.textContent === '이 표를 작업 시트에도 싣기')!.querySelector('input')!.click();
    const sheet = document.createElement('div');
    sheet.append(...d.finish!());
    expect([sheet.querySelectorAll('button').length, sheet.textContent!.includes('Rz 3.2 µm'), left(sheet)]).toEqual([0, true, []]);
    const saved = vi.spyOn(files, 'saveFinish').mockImplementation(() => {});
    find(box(), '거칠기 CSV로 저장').click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    expect(saved.mock.calls[0]![1][0]!.map((r) => r.length)).toEqual([11, 11, 11, 11, 11]);
    find(box(), 'F만 낮춘 새 파일 짓기').click();
    await vi.waitFor(() => expect(find(box(), '새 파일로 저장').disabled).toBe(false));
    expect(box().querySelector('.uf-text')!.textContent).toBe('9번 줄 G1 Z-20. F0.2 → G1 Z-20. F0.142');
    expect(box().textContent).toContain('넣은 값보다 거친 줄 1개 → 0개');
    expect(left(box())).toEqual([]);
    const text = vi.spyOn(files, 'saveText').mockImplementation(() => {});
    find(box(), '새 파일로 저장').click();
    await vi.waitFor(() => expect(text).toHaveBeenCalled());
    expect([text.mock.calls[0]![1], new TextDecoder().decode(text.mock.calls[0]![2] as Uint8Array).split('\n')[8]]).toEqual(['-finish.nc', 'G1 Z-20. F0.142']);
    // 다시 열면 넣은 값이 그대로고, 3D의 색은 탭에 뜻을 적는다
    await open(tab);
    expect(box().querySelector<HTMLInputElement>('[aria-label="도면의 거칠기(µm)"]')!.value).toBe('3.2');
    find(box(), '3D의 길에 색으로 보기').click();
    const key = [...tab().querySelectorAll('.hint')].find((x) => x.textContent!.startsWith('길의 색은'))!;
    expect([key.textContent, left(key as HTMLElement)]).toEqual(['길의 색은 이론 거칠기입니다. 0Rz 6.4 µm셈하지 않음', []]);
    // 인쇄한 그림 밑에도 같은 뜻이 간다. 색을 지우면 없다
    expect(d.hue!()!.textContent).toBe(key.textContent);
    find(tab(), '길의 색 지우기').click();
    expect(d.hue!()).toBeNull();
    sim.setOn(false);
  });

  it('밀링: 옆 폭이 넓어 이송으로 되지 않는 줄은 폭을 말하고, 셈하지 못한 까닭을 적는다', async () => {
    const pass = (y: number, f: number): string => `G0 X-15. Y${y}\nG1 Z-2. F${f}\nX15.\nG0 Z2.\n`;
    const { sim, tab } = show('ball.nc', `%\nO1\n(T1 D=10. CR=5. 2 FLUTE - BALL END MILL)\n(T2 D=8. CR=0. - FLAT END MILL)\nG21 G90 G17 G54 G40\nT1 M6\nS1000 M3\nG0 X-15. Y0. Z2.\n${pass(0, 200)}${pass(0.5, 200)}${pass(1.5, 200)}G0 Z50.\nT2 M6\nS1000 M3\nG0 X-15. Y-12. Z2.\nG1 Z-3. F300\nX15.\nG0 Z50.\nM30\n%\n`, { min: [-20, -20, -10], max: [20, 20, 0] });
    await open(tab);
    put('도면의 거칠기(µm)', '8');
    const says = box().querySelector('.rs-body')!.textContent!;
    // 폭 1: 5 − √(25 − 1.01/4) = 25.3 µm. 8 µm가 되는 폭은 √(4(25 − 4.992²) − 0.01) = 0.556
    expect([says.includes('Rz 25.3 µm'), says.includes('이송으로는 되지 않습니다. 옆 폭 0.556 아래로 CAM에서 다시 내십시오'), says.includes('이송을 낮춰도 되지 않는 줄이 2개 있습니다.'), says.includes('날 수를 모르는 공구'), says.includes('평 엔드밀의 바닥'), !!find(box(), 'F만 낮춘 새 파일 짓기')]).toEqual([true, true, true, true, true, false]);
    expect(left(box())).toEqual([]);
    find(box(), '닫기').click();
    sim.setOn(false);
  });

  it('셈하는 동안 얼마나 했는지 보이고, 그만두면 상자를 둔 채 멈추고, 다시 셈할 수 있다(639차 검토)', async () => {
    const pass = (k: number): string => `G0 X-15. Y${(k * 0.5).toFixed(1)}\nG1 Z-2. F200\nX15.\nG0 Z2.\n`;
    const { sim, tab } = show('rows.nc', `%\nO1\n(T1 D=10. CR=5. 2 FLUTE - BALL END MILL)\nG21 G90 G17 G54 G40\nT1 M6\nS1000 M3\nG0 X-15. Y0. Z2.\n${Array.from({ length: 12 }, (_, k) => pass(k)).join('')}G0 Z50.\nM30\n%\n`, { min: [-20, -20, -10], max: [20, 20, 0] });
    await vi.waitFor(() => expect(find(tab(), NAME)).toBeTruthy());
    // 시계를 쥐어 한 걸음마다 쉬게 한다: 상자가 뜨자마자 누른다
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 100));
    const first = new MutationObserver(() => {
      const stop = box() && find(box(), '그만두기');
      if (!stop) return;
      first.disconnect();
      stop.click();
    });
    first.observe(document.body, { subtree: true, childList: true });
    find(tab(), NAME).click();
    await vi.waitFor(() => expect(box() && find(box(), '다시 셈하기')).toBeTruthy());
    const said = (): string => box().querySelector('[role=status]')!.textContent!;
    expect([said(), document.activeElement!.textContent, left(box())]).toEqual(['거칠기 셈을 그만뒀습니다.', '다시 셈하기', []]);
    // 진행은 줄지 않고 다 하면 사라진다
    const seen: number[] = [];
    const watch = new MutationObserver(() => {
      const at = /(\d+)%$/.exec(said());
      if (at) seen.push(Number(at[1]));
    });
    watch.observe(box(), { subtree: true, childList: true, characterData: true });
    find(box(), '다시 셈하기').click();
    await vi.waitFor(() => expect(box().querySelector('table[aria-label="공구마다의 이론 거칠기"]')).toBeTruthy());
    watch.disconnect();
    now.mockRestore();
    expect([seen.length > 0, seen.every((v, k) => !k || v >= seen[k - 1]!), document.activeElement!.getAttribute('aria-label'), !!find(box(), '그만두기')]).toEqual([true, true, '도면의 거칠기(µm)', false]);
    find(box(), '닫기').click();
    sim.setOn(false);
  });

  it('기울인 평면에서만 깎는 프로그램도 셈하고, 그 줄의 F를 낮춘 새 파일을 짓는다(639차)', async () => {
    const { sim, tab } = show('side.nc', '%\nO1\n(T1 D=10. CR=0. 4 FLUTE - FLAT END MILL)\nG21 G90 G17 G54 G40\nT1 M6\nS1000 M3\nG68.2 X0. Y0. Z0. I0. J30. K0.\nG53.1\nG0 X-30. Y0. Z20.\nG1 Z-5. F1600\nX30.\nG0 Z50.\nG69\nM30\n%\n');
    await open(tab);
    // 날 하나에 0.4: 5 − √(25 − 0.04) = 4 µm
    put('도면의 거칠기(µm)', '1');
    expect(box().querySelector('.rs-why')!.textContent).toContain('11번 줄 T1 · 벽 · Rz 4 µm (Ra 약 1.03) · 날 하나에 0.4 · F1600 → F799');
    find(box(), 'F만 낮춘 새 파일 짓기').click();
    await vi.waitFor(() => expect(find(box(), '새 파일로 저장').disabled).toBe(false));
    expect(box().querySelector('.uf-text')!.textContent).toBe('11번 줄 X30. → X30. F799');
    expect(left(box())).toEqual([]);
    find(box(), '닫기').click();
    sim.setOn(false);
  });
});
