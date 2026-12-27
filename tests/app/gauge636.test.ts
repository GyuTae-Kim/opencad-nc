// @vitest-environment jsdom
/**
 * 636차: 깎기 탭의 「첫 제품 재고 보정 고치기」 상자(src/app/gauge-ui.ts)와, 여러 면에서 깎는 프로그램의 이송 고치기 · Sinumerik의 물러나는 높이가 상자까지 이어지는지. 셈의 답은 tests/gauge636.test.ts · tests/tour635.test.ts가 본다.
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
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const find = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!;
/** 이름표로 찾은 칸에 넣는다 */
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement | HTMLSelectElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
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
const open = async (tab: () => HTMLElement, name: string): Promise<void> => {
  await vi.waitFor(() => expect(find(tab(), name)).toBeTruthy());
  find(tab(), name).click();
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

/** 40 × 30 포켓을 D11로(윤곽), 깊이 5는 H1 */
const POCKET = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\nG21 G90 G17 G54 G40\nT1 M6\nS3000 M3\nG0 X0. Y0.\nG43 H1 Z50.\nZ2.\nG1 Z-5. F200\nG41 D11 X10. Y-15.\nX20.\nY15.\nX-20.\nY-15.\nX12.\nG40 X0. Y0.\nG0 Z50.\nM30\n%\n';

describe('첫 제품 재고 보정 고치기 상자', () => {
  it('도면의 치수로 면을 찾아 고칠 보정을 말한다. 반지름과 지름으로 넣는 값, 어긋나는 치수, 시트와 CSV, 기억', async () => {
    const { sim, d, tab } = show('pocket.nc', POCKET, { min: [-57, -57, -20], max: [57, 57, 0] });
    d.compAs = 'outline';
    sim.compChanged();
    await open(tab, '첫 제품 재고 보정 고치기…');
    await vi.waitFor(() => expect(find(box(), '치수 더하기')).toBeTruthy());
    expect(left(box())).toEqual([]);
    find(box(), '치수 더하기').click();
    // 위 공차만 넣으면 ±로 본다. 맞는 면이 하나뿐이면 저절로 고른다
    for (const [k, v] of [['도면 치수 1', '40'], ['위 공차 1', '0.02'], ['잰 값 1', '39.97']] as const) put(k, v);
    const [low, where] = [box().querySelector<HTMLInputElement>('[aria-label="아래 공차 1"]')!, box().querySelector<HTMLSelectElement>('[aria-label="잰 곳 1"]')!];
    expect([low.value, where.selectedOptions[0]!.textContent]).toEqual(['-0.02', '안쪽 폭(포켓 · 홈) 40.000 · T1 15번 줄 – T1 13번 줄']);
    const reg = (): string[] => [...box().querySelectorAll('.ga-reg')].map((x) => x.textContent!);
    expect(reg()[0]).toContain('D11 반경 보정 · T1 — 더할 값 반지름으로 넣는 기계 −0.015 · 지름으로 넣는 기계 −0.030');
    put('반경 보정을 넣는 법', 'd');
    expect(reg()[0]).toContain('더할 값 −0.030 mm 지름으로 넣음');
    expect(box().querySelector('.ga-pic [role=img]')!.getAttribute('aria-label')).toBe('공구가 벽으로 더 갑니다: 포켓과 구멍은 커지고 섬은 작아집니다.');
    // 붙여 넣은 표: 30은 거꾸로 크다 → 서로 다른 말, 깊이는 H1
    const text = box().querySelector('textarea')!;
    text.value = '폭 Y,30,0.02,-0.02,30.04\n깊이,5,0.05,-0.05,4.96\n엉터리 9';
    find(box(), '표에서 읽기').click();
    expect(box().querySelector('.ga-more-table [role=status]')!.textContent).toBe('2줄을 읽었습니다. 읽지 못한 줄: 3');
    expect([reg()[0]!.includes('치수들이 서로 다른 말을 합니다'), reg()[1]]).toEqual([true, expect.stringContaining('H1 길이 보정 · T1 — 더할 값 −0.040 mm')]);
    const rows = (): (string | null)[][] => [...box().querySelectorAll('.rs-body tbody tr')].map((r) => [...r.querySelectorAll('td')].map((x) => x.textContent));
    expect(rows().map((r) => [r[1], r[3], r[5], r[6]])).toEqual([['40.000', '39.970 벗어남', '—', 'D11'], ['30.000', '30.040 벗어남', '—', 'D11'], ['5.000', '4.960', '5.000', 'H1']]);
    expect(left(box())).toEqual([]);
    const saved = vi.spyOn(files, 'saveGauge').mockImplementation(() => {});
    find(box(), '측정표를 CSV로 저장').click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    expect(saved.mock.calls[0]![1].map((t) => t.length)).toEqual([4, 3]);
    [...box().querySelectorAll('label')].find((l) => l.textContent!.startsWith('이 표를 작업 시트에도'))!.querySelector('input')!.click();
    const sheet = document.createElement('div');
    sheet.append(...d.gauge!());
    expect([sheet.querySelectorAll('tbody tr').length, sheet.querySelectorAll('button').length, left(sheet)]).toEqual([3, 0, []]);
    find(box(), '닫기').click();
    // 닫았다 열어도 넣은 값이 그대로다
    await open(tab, '첫 제품 재고 보정 고치기…');
    await vi.waitFor(() => expect(box().querySelectorAll('.ga-row')).toHaveLength(3));
    expect(box().querySelector<HTMLInputElement>('[aria-label="잰 값 2"]')!.value).toBe('30.04');
    find(box(), '닫기').click();
    sim.setOn(false);
  });

  it('선반: 고른 줄이 깎은 치수에서 골라 X 보정을 지름으로 말한다. 보정으로 바꿀 수 없는 치수는 까닭을 적는다', async () => {
    const { sim, d, tab } = show('shaft.nc', '%\nO2\nG21 G40 G18 G99\nT0101 (CNMG120404 OD)\nG97 S800 M3\nG0 X44. Z0.\nG1 X0. F0.2\nG0 X40. Z2.\nG1 Z-30. F0.1\nX44.\nG0 X100. Z100.\nM30\n%\n');
    d.selLine = 8;
    await open(tab, '첫 제품 재고 보정 고치기…');
    await vi.waitFor(() => expect(find(box(), '바깥지름 ⌀40.000 · T1 9번 줄')).toBeTruthy());
    find(box(), '바깥지름 ⌀40.000 · T1 9번 줄').click();
    for (const [k, v] of [['위 공차 1', '0'], ['아래 공차 1', '-0.02'], ['잰 값 1', '40.03']] as const) put(k, v);
    expect(box().querySelector('.ga-reg')!.textContent).toContain('T0101 X 공구 보정 — 더할 값 −0.040 mm 지름으로 넣음');
    find(box(), '치수 더하기').click();
    for (const [k, v] of [['도면 치수 2', '30'], ['위 공차 2', '0.1'], ['잰 값 2', '30.2']] as const) put(k, v);
    expect(box().querySelector('.rs-body')!.textContent).toContain('두 면을 같은 보정으로 깎아 보정을 고치면 함께 움직입니다.');
    put('잰 값 2', '-1');
    expect(box().querySelector('[aria-label="잰 값 2"]')!.getAttribute('aria-invalid')).toBe('true');
    expect(left(box())).toEqual([]);
    find(box(), '닫기').click();
    // 637차: 앞면(7번 줄)과 턱(10번 줄)을 잇달아 고르고 열면 그 사이의 길이가 맨 위다
    localStorage.clear();
    [d.selWas, d.selLine] = [6, 9];
    await open(tab, '첫 제품 재고 보정 고치기…');
    await vi.waitFor(() => expect(box().querySelector('.ga-more h4')?.textContent).toBe('잇달아 고른 두 줄(7번 줄과 10번 줄) 사이의 치수'));
    expect([box().querySelector<HTMLDetailsElement>('.ga-more')!.open, box().querySelector('.ga-more li')!.textContent, left(box())]).toEqual([true, '길이 30.000 · T1 10번 줄 – T1 7번 줄', []]);
    find(box(), '닫기').click();
    sim.setOn(false);
  });

  it('선반: M30 뒤의 부프로그램이 깎은 면은 부를 때의 공구를 고치라 하고, 찾지 못한 부프로그램이 있으면 말한다', async () => {
    const { sim, tab } = show('subs.nc', '%\nO1\nG21 G40 G18 G99\nT0101 (OD)\nG97 S800 M3\nM98 P2\nT0303 (GROOVE 3MM)\nM98 P9\nG0 X44. Z-20.\nG1 X34. F0.05\nX44.\nG0 X100. Z100.\nM30\nO2\nG0 X40. Z2.\nG1 Z-30. F0.1\nX44.\nG0 X100. Z100.\nM99\n%\n');
    await open(tab, '첫 제품 재고 보정 고치기…');
    await vi.waitFor(() => expect(find(box(), '치수 더하기')).toBeTruthy());
    find(box(), '치수 더하기').click();
    for (const [k, v] of [['도면 치수 1', '40'], ['위 공차 1', '0.02'], ['잰 값 1', '40.03']] as const) put(k, v);
    const says = box().querySelector('.rs-body')!.textContent!;
    expect([box().querySelector('.ga-reg')!.textContent!.includes('T0101 X 공구 보정 — 더할 값 −0.030 mm'), says.includes('T0303'), says.includes('찾지 못한 부프로그램이 있습니다. 거기서 공구나 보정을 바꾸면')]).toEqual([true, false, true]);
    expect(left(box())).toEqual([]);
    find(box(), '닫기').click();
    sim.setOn(false);
  });
});

describe('이어진 상자들', () => {
  it('여러 면에서 깎는 프로그램의 이송도 고친다: 다른 면이 비운 데에서만 올리고 기울인 면의 직선을 나눈다', async () => {
    const cut = (t: number, z: number, x: number, y: number, x1: number, y1: number): string => `T${t} M6\nS1000 M3\nG0 X${x}. Y${y}. Z100.\nZ2.\nG1 Z${z}. F200.\nX${x1}. Y${y1}.\nG0 Z100.\n`;
    // +X면에서 Z 방향 홈 셋을 깊이 16까지 → 위에서 X15에 Y 방향 홈을 깊이 6으로: Y −12.5 ~ 12.5는 이미 비어, 날이 모두 그 안에 드는 Y −7 ~ 7쯤은 허공이다
    const { sim, tab } = show('two.nc', `%\nO1\n(T1 D=9. CR=0. - FLAT END MILL)\n(T2 D=9. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\nG68.2 X20. Y0. Z-20. I90. J90. K0.\nG53.1\n${[-8, 0, 8].map((x) => cut(2, -16, x, -40, x, 40)).join('')}G69\nG0 A0 B0 C0\n${cut(1, -6, 15, -40, 15, 40)}M30\n%\n`, { min: [-20, -20, -40], max: [20, 20, 0] });
    await open(tab, '깎는 양에 맞춰 이송 고치기…');
    await vi.waitFor(() => expect(find(box(), '짓고 견주기')?.disabled).toBe(false));
    expect(box().textContent).toContain('면 2개를 면마다 공구가 그 면에 수직이라고 보고 쟀습니다.');
    [...box().querySelectorAll('label')].find((l) => l.textContent === '처음 F를 넘겨도 됨')!.querySelector('input')!.click();
    for (const t of ['T1', 'T2']) for (const k of ['가장 큰 F', '허공의 F']) put(`${k} ${t}`, '400');
    find(box(), '짓고 견주기').click();
    await vi.waitFor(() => expect(find(box(), '새 파일로 저장').disabled, box().querySelector('.rs-body')!.textContent!).toBe(false));
    const code = [...box().querySelectorAll('.uf-text code')].map((x) => x.textContent!);
    // 위의 홈에서 F400으로 가는 토막 하나가 그 안에서 끝나고, 앞뒤는 처음 F다
    const top = code.slice(code.findLastIndex((t) => t.startsWith('G1 Z-6'))).flatMap((t) => (/Y(-?[\d.]+)/.test(t) ? [[Number(/Y(-?[\d.]+)/.exec(t)![1]), Number(/F(\d+)/.exec(t)?.[1])]] : []));
    expect(top.filter(([y, f]) => f === 400 && Math.abs(y!) < 8)).toHaveLength(1);
    expect(top.filter(([, f]) => f === 200).length).toBe(2);
    expect(left(box())).toEqual([]);
    find(box(), '닫기').click();
    sim.setOn(false);
  });

  it('Sinumerik: RTP를 고친 줄 하나와, 닿는 짝이 있으면 낮추지 않은 까닭을 보인다', async () => {
    const text = (z: number): string => `G71 G90 G54\n; T1 D=6. - DRILL\nT1 D1 M6\nS1000 M3 F100\nG0 X0 Y0 Z50\nMCALL CYCLE81(50,0,3,-5)\nX10 Y20\nX20\nX${z}\nMCALL\nG0 Z100\nX0 Y0\nM30\n`;
    localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify({ 'wall.mpf': { units: 'mm', clear: 0, faces: { up: { clamps: [[40, 10, 0, 60, 30, 20]] } } }, 'free.mpf': { units: 'mm', clear: 0, faces: { up: { clamps: [[40, 10, 0, 60, 30, 20]] } } } }));
    const built = async (name: string, z: number): Promise<string> => {
      const { sim, tab } = show(name, text(z), { min: [0, 0, -10], max: [100, 40, 0] });
      await open(tab, '빈 이동 줄이기…');
      await vi.waitFor(() => expect(find(box(), '짓고 견주기')?.disabled).toBe(false));
      const low = [...box().querySelectorAll('label')].find((l) => l.textContent!.startsWith('구멍 사이에서 후퇴 면(RTP)'))!.querySelector('input')!;
      if (!low.checked) low.click();
      find(box(), '짓고 견주기').click();
      const says = await vi.waitFor(() => {
        const t = box().querySelector('.rs-body')!.textContent!;
        expect(t.length).toBeGreaterThan(20);
        return t;
      });
      expect(left(box())).toEqual([]);
      find(box(), '닫기').click();
      sim.setOn(false);
      return says;
    };
    expect(await built('free.mpf', 30)).toContain('MCALL CYCLE81(50,0,3,-5) → MCALL CYCLE81(3,0,3,-5)');
    // 20에서 90으로 가는 길에 높이 20인 클램프가 있다
    expect(await built('wall.mpf', 90)).toContain('낮추면 공구가 소재나 고정구에 닿습니다');
  });
});
