// @vitest-environment jsdom
/**
 * 635차: 깎기 탭의 「빈 이동 줄이기」 상자(src/app/tour-ui.ts)와 작업 시트의 표, 여러 면에서 깎는 프로그램의 동력(sim.ts sideBites). 고친 글의 답은 tests/tour635.test.ts가 본다.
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
/** 구멍 넷이 한 줄에 있고(10 · 90 · 20 · 80), 40 ~ 60에 높이 20인 클램프가 걸쳐 있다. 클램프를 높이 5로 지나지 않으려면 처음 높이로 물러나야 한다 */
const PLATE = '%\nO1\n(T1 D=6. - DRILL)\nG21 G90 G17 G54\nT1 M6\nS1000 M3\nG0 X10. Y20.\nG43 H1 Z50.\nG98 G81 X10. Y20. Z-5. R3. F100.\nX90.\nX20.\nX80.\nG80\nG0 Z50.\nX100. Y0.\nM30\n%\n';
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const find = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!;
const tick = (label: string): void => [...box().querySelectorAll('label')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!.click();
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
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

beforeAll(() => {
  vi.stubGlobal('Worker', AnyWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify({ 'plate.nc': { units: 'mm', clear: 0, faces: { up: { clamps: [[40, 10, 0, 60, 30, 20]] } } }, 'wall.nc': { units: 'mm', clear: 0, faces: { up: { clamps: [[40, -5, 0, 60, 30, 60]] } } } }));
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('빈 이동 줄이기 상자', () => {
  it('클램프를 지나는 데만 처음 높이로 물러나고, 구멍과 깎은 모양이 같은 파일을 저장한다. 시트와 CSV에도 싣는다', async () => {
    const { sim, d, tab } = show('plate.nc', PLATE, { min: [0, 0, -10], max: [100, 40, 0] });
    await vi.waitFor(() => expect(find(tab(), '빈 이동 줄이기…')).toBeTruthy());
    find(tab(), '빈 이동 줄이기…').click();
    await vi.waitFor(() => expect(find(box(), '짓고 견주기')?.disabled).toBe(false));
    expect(box().querySelector('.tr-groups')!.textContent).toBe('T1 · G81 · 구멍 4개 · 9번 줄');
    tick('다음 구멍까지 처음 높이');
    find(box(), '짓고 견주기').click();
    await vi.waitFor(() => expect(find(box(), '새 파일로 저장').disabled).toBe(false));
    const code = [...box().querySelectorAll('.uf-text li')].map((x) => [...x.querySelectorAll('code')].at(-1)!.textContent);
    expect(code).toEqual(['G99 G81 X10. Y20. Z-5. R3. F100.', 'G98 X20.', 'G99 X80.', 'G98 X90.']);
    // 급속: 10 → 90 → 20 → 80 → (100, 0)에서 10 → 20 → 80 → 90 → (100, 0)으로
    expect([...box().querySelectorAll('tbody td.num')].map((x) => x.textContent)).toEqual(['4', '238', '102', '2']);
    expect(box().textContent).toContain('새로 닿는 데는 없습니다.');
    expect([box().querySelectorAll('figure svg').length, left(box())]).toEqual([2, []]);
    const [saved, text] = [vi.spyOn(files, 'saveTour').mockImplementation(() => {}), vi.spyOn(files, 'saveText').mockImplementation(() => {})];
    find(box(), '바뀐 구멍을 CSV로 저장').click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    expect(saved.mock.calls[0]![1][2]!.slice(1).map((r) => [r[2], r[6], r[7]])).toEqual([[{ line: 8 }, { line: 8 }, 'R점'], [{ line: 9 }, { line: 10 }, '처음 높이'], [{ line: 10 }, { line: 11 }, 'R점'], [{ line: 11 }, { line: 9 }, '처음 높이']]);
    tick('이 표를 작업 시트에도');
    const sheet = document.createElement('div');
    sheet.append(...d.tour!());
    expect([sheet.querySelectorAll('tbody tr').length, left(sheet)]).toEqual([1, []]);
    find(box(), '새 파일로 저장').click();
    await vi.waitFor(() => expect(text).toHaveBeenCalled());
    expect([text.mock.calls[0]![1], new TextDecoder().decode(text.mock.calls[0]![2]).split('\n').length]).toEqual(['-tour.nc', PLATE.split('\n').length]);
    sim.setOn(false);
  });

  it('가장 짧은 차례가 클램프를 지나면 그 짝을 피해 다시 짓는다', async () => {
    // 처음 높이 50보다 높은(60) 클램프가 (30, 10)과 (70, 10) 사이에 있다. 그 사이를 지나는 차례가 253, 비켜 가는 것은 267, 처음은 282
    const { sim, tab } = show('wall.nc', PLATE.replace(/G0 X10\.[^]*M30/, 'G0 X0. Y0.\nG43 H1 Z50.\nG98 G81 X30. Y10. Z-5. R3. F100.\nY80.\nY60.\nX70.\nY10.\nG80\nG0 Z100.\nX0. Y0.\nM30'), { min: [0, 0, -10], max: [100, 100, 0] });
    await vi.waitFor(() => expect(find(tab(), '빈 이동 줄이기…')).toBeTruthy());
    find(tab(), '빈 이동 줄이기…').click();
    await vi.waitFor(() => expect(find(box(), '짓고 견주기')?.disabled).toBe(false));
    // 앞에서 켠 것을 이 창이 기억한다
    tick('다음 구멍까지 처음 높이');
    find(box(), '짓고 견주기').click();
    await vi.waitFor(() => expect(find(box(), '새 파일로 저장').disabled).toBe(false));
    expect([...box().querySelectorAll('.uf-text li')].map((x) => [...x.querySelectorAll('code')].at(-1)!.textContent)).toEqual(['Y60.', 'Y80.', 'X70. Y60.']);
    expect(box().textContent).toContain('공구가 닿는 줄: 처음 0개, 고친 뒤 0개.');
    find(box(), '닫기').click();
    sim.setOn(false);
  });

  it('소재를 어림했거나 고정구가 없으면 물러나는 높이를 낮추지 않고 까닭을 말한다. 묶음을 모두 끄면 바꿀 것이 없다', async () => {
    const { sim, tab } = show('loose.nc', PLATE);
    await vi.waitFor(() => expect(find(tab(), '빈 이동 줄이기…')).toBeTruthy());
    find(tab(), '빈 이동 줄이기…').click();
    await vi.waitFor(() => expect(find(box(), '짓고 견주기')?.disabled).toBe(false));
    const says = async (): Promise<string> => {
      find(box(), '짓고 견주기').click();
      return vi.waitFor(() => {
        const t = box().querySelector('.rs-body .rs-why li')?.textContent;
        expect(t).toBeTruthy();
        return t!;
      });
    };
    tick('다음 구멍까지 처음 높이');
    expect(await says()).toContain('소재의 크기를 정하지 않아 구멍 사이에');
    tick('다음 구멍까지 처음 높이');
    tick('T1 · G81');
    expect(await says()).toBe('더 짧아지는 차례가 없습니다.');
    expect(left(box())).toEqual([]);
    find(box(), '닫기').click();
    sim.setOn(false);
  });
});

describe('여러 면에서 깎는 프로그램의 동력', () => {
  it('다른 면에서 이미 걷어 낸 살은 물지 않는다', async () => {
    // 위에서 X −4.5 ~ 4.5를 깊이 20까지 파고, +X면에서 같은 Z를 지나 깊이 24.5(X −4.5까지)로 판다: 물린 깊이는 15.5
    const cut = (t: number, z: number, x: number, y: number, x1: number, y1: number): string => `T${t} M6\nS1000 M3\nG0 X${x} Y${y} Z100\nZ2\nG1 Z${z} F200\nX${x1} Y${y1}\nG0 Z100\n`;
    const { sim, tab } = show('two.nc', `%\nO1\n(T1 D=9. CR=0. - FLAT END MILL)\n(T2 D=9. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n${cut(1, -30, 0, -40, 0, 40)}G68.2 X20 Y0 Z-20 I90 J90 K0\nG53.1\n${cut(2, -24.5, -40, 0, 40, 0)}G69\nG0 A0 B0 C0\nM30\n%\n`);
    sim.setOptions({ stock: { min: [-20, -20, -40], max: [20, 20, 0] } });
    localStorage.setItem('opencad-nc.power-stuff', JSON.stringify({ use: 'M', list: { M: { kc: 1000 } } }));
    await vi.waitFor(() => expect(find(tab(), '깎는 힘과 동력 보기…')).toBeTruthy());
    find(tab(), '깎는 힘과 동력 보기…').click();
    const kw = (): number => Number([...box().querySelectorAll('tbody tr')].find((r) => r.textContent!.startsWith('T2'))!.querySelectorAll('td')[1]!.firstElementChild!.textContent);
    await vi.waitFor(() => expect(box()?.querySelector('tbody tr'), box()?.querySelector('[role=status]')?.textContent ?? '').toBeTruthy());
    // 부피율 = 9 × 15.5 × 200, kW = × 1000 ÷ 6e7 = 0.465(다 물면 0.735). 칸의 어림이 든다
    expect(Math.abs(kw() - 0.465)).toBeLessThan(0.03);
    expect(box().textContent).toContain('면 2개를 면마다 공구가 그 면에 수직이라고 보고 쟀습니다.');
    expect(box().textContent).toContain('다른 면에서 그때까지 걷어 낸 살은 빼고 쟀습니다.');
    expect(left(box())).toEqual([]);
    const painted = vi.spyOn(sim, 'paint');
    find(box(), '3D의 길에 색으로 보기').click();
    // 면 하나만 깎은 소재는 다른 면의 길을 가린다: 합친 모양에 칠한다
    expect(sim.state().faces!.at).toBe('whole');
    const { mesh } = painted.mock.calls[0]![0]!;
    // 옆면의 띠는 그 면(X = 일정)과 나란하고, 공구 쪽(+X)으로 떠 있다
    const at = (mesh.indices!.length / 6 - 1) * 12;
    const x = [0, 3, 6, 9].map((k) => mesh.positions[at + k]! + mesh.origin![0]!);
    expect(x.every((v) => Math.abs(v - x[0]!) < 1e-3 && v > -4.5)).toBe(true);
    sim.setOn(false);
  });
});
