// @vitest-environment jsdom
/**
 * 605차: 깎기 탭의 「한꺼번에 깎는 양」(src/app/load-ui.ts · sim.ts) — 공구 표와 많이 깎는 곳의 글, 누르면 그 줄과 3D의 자리, 재생 자리 선, 네 언어.
 * 613차: 합친 표와 CSV의 줄마다 어느 면의 가공인지.
 * 617차: 이송으로 허공을 지난 시간(src/app/air-ui.ts)의 표와 목록, 종이와 CSV.
 * 612차: 여러 면에서 깎는 프로그램 — 합친 모양의 표와 종이, 면 하나의 표, 자리를 모르는 면.
 * 워커는 실행기(SimRunner)를 바로 부르는 대역이라 셈은 앱과 같다.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/doc-late';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import { loadTables, type LoadHost } from '../../src/app/load-ui';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import type { SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

const steps: (() => void)[] = [];
/** 워커가 할 일을 끝까지 */
const work = (): void => {
  for (let k = 0; k < 500 && steps.length; k++) steps.shift()!();
  if (steps.length) throw new Error('워커의 일이 끝나지 않음');
};
class InlineWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  private readonly runner = new SimRunner((data) => this.onmessage?.({ data }), (run) => steps.push(run), 1e9);
  postMessage(m: Parameters<SimRunner['handle']>[0]): void {
    this.runner.handle(m);
  }
  terminate(): void {
    steps.length = 0;
  }
}

const TEXT = `%
O1
(T1 D=10. CR=0. - FLAT END MILL)
(T2 D=8. - DRILL)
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
G0 X5. Y20. Z-0.5
G0 Z5.
M30
%
`;
interface Tab {
  sim: SimView;
  d: NcDoc;
  went: unknown[][];
  draw(): HTMLElement;
}
function tab(text: string, playSec: number | null = null): Tab {
  const d = createDoc('a.nc', text.length, parseForView('a.nc', new TextEncoder().encode(text)));
  d.playSec = playSec;
  const went: unknown[][] = [];
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: () => {}, holdScene: () => false, selectLine: (...a) => void went.push(a), selectMprOp: () => {}, refreshPanel: () => {}, renderToolbar: () => {} };
  const sim = new SimView(host);
  sim.setOptions({ res: 256, stock: { min: [0, -20, -20], max: [100, 30, 0] } });
  sim.setOn(true);
  work();
  return {
    sim,
    d,
    went,
    draw: () => {
      const body = document.createElement('div');
      sim.renderTab(body, d);
      return body;
    },
  };
}
const section = (body: HTMLElement, title = '한꺼번에 깎는 양'): HTMLElement => [...body.querySelectorAll('section')].find((s) => s.querySelector('h3')!.textContent === title)!;
const cells = (s: HTMLElement): string[][] => [...s.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));

describe('깎기 탭의 한꺼번에 깎는 양', () => {
  let t: Tab;
  beforeAll(() => {
    vi.stubGlobal('Worker', InlineWorker);
    vi.useFakeTimers();
    t = tab(TEXT);
  });
  afterAll(() => {
    t.sim.setOn(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('공구마다 부피 · 절입 · 부피율과 그 줄, 곧장 내려간 것은 따로', () => {
    const s = section(t.draw());
    expect([...s.querySelectorAll('thead th')].map((e) => e.textContent)).toEqual(['번호', '부피(cm³)', '가장 깊은 절입(mm)', '보통 부피율(cm³/min)', '가장 큰 부피율(cm³/min)']);
    const rows = cells(s);
    expect(rows.map((r) => r[0])).toEqual(['T1', 'T1 곧장 내려감', 'T2 곧장 내려감']);
    // T1: 깊이 1의 홈(6 cm³/min)에서 X40 ~ X60만 깊이 6. 드릴 8은 50.3 mm² × 100
    expect(rows[0]![2]).toBe('612번 줄');
    expect(Number(rows[0]![3])).toBeGreaterThan(5.7);
    expect(Number(rows[0]![3])).toBeLessThan(6.5);
    expect(rows[0]![4]).toMatch(/^3[5-9][\d.]*12번 줄$/);
    expect(Math.abs(Number(rows[2]![3]) - 5.03)).toBeLessThan(0.3);
    expect(rows[2]![2]).toMatch(/^918번 줄$/);
  });

  it('보통의 1.8배가 넘는 곳: 누르면 그 줄로 가고 3D의 그 자리에 뿔이 선다. 끄면 사라진다', () => {
    const s = section(t.draw());
    expect(s.querySelector('h4')!.textContent).toBe('보통보다 뚜렷이 많이 깎는 곳 1곳');
    const [spot] = s.querySelectorAll<HTMLButtonElement>('.warn-item');
    expect(spot!.textContent).toMatch(/^12번 줄T1 · 보통의 (5\.9|6|6\.1)배 · 깊이 6 mm · 폭 (9\.[6-9]\d*|10[.\d]*) mm · X[45]\d(\.\d+)? Y0 Z-6$/);
    expect(t.sim.state().load!.spots).toBe(1);
    const ids = (): string[] => t.sim.sceneFor(t.d).meshes.map((m) => m.id);
    expect(ids()).not.toContain('sim-spot');
    spot!.click();
    const move = t.d.nc!.moves.line.indexOf(11);
    expect(t.went.at(-1)).toEqual([11, [move], true]);
    const pin = t.sim.sceneFor(t.d).meshes.find((m) => m.id === 'sim-spot')!;
    const tip = [0, 1, 2].map((k) => pin.positions[k]! + pin.origin![k]!);
    expect([tip[0]! > 40 && tip[0]! < 60, Math.abs(tip[1]!) < 1e-6, Math.abs(tip[2]! + 6) < 1e-6]).toEqual([true, true, true]);
    // 표의 줄 단추는 줄로만 간다
    s.querySelector<HTMLButtonElement>('tbody .linkish')!.click();
    expect(t.went.at(-1)).toEqual([11, [move], true]);
    // 다시 계산하면 앞의 표시를 거둔다
    t.sim.setOptions({ color: 'stock', stock: { min: [0, -20, -21], max: [100, 30, 0] } });
    work();
    expect(ids()).not.toContain('sim-spot');
    t.sim.setOptions({ stock: { min: [0, -20, -20], max: [100, 30, 0] } });
    work();
  });

  it('재생 시간 그림: 가장 큰 값을 말하고, 재생하면 지금 자리에 선이 서며, 누르면 그 때의 줄로', () => {
    const s = section(t.draw());
    const svg = s.querySelector('svg')!;
    const img = svg.closest('[role=img]')!;
    expect(img.getAttribute('aria-label')).toMatch(/^재생 시간에 따른 부피율\(가장 큰 값 4[5-9][\d.]* cm³\/min\)$/);
    const now = [...svg.querySelectorAll('line')].at(-1)!;
    expect(now.getAttribute('visibility')).toBe('hidden');
    const { timeline } = t.d.nc!;
    t.d.playSec = timeline.at(-1)! / 2;
    t.sim.follow(t.d);
    expect([now.getAttribute('visibility'), Number(now.getAttribute('x1'))]).toEqual(['visible', 120]);
    svg.getBoundingClientRect = () => ({ left: 0, width: 240 }) as DOMRect;
    const at = (type: string, sec: number): boolean => svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: (sec / timeline.at(-1)!) * 240 }));
    const deep = t.d.nc!.moves.line.indexOf(11);
    const sec = (timeline[deep]! + timeline[deep - 1]!) / 2;
    at('pointermove', sec);
    expect(img.nextElementSibling!.textContent).toMatch(/^0:\d\d\.\d \/ 0:\d\d\.\d · 3[5-9][\d.]* cm³\/min$/);
    at('pointerleave', 0);
    expect(img.nextElementSibling!.textContent).toBe(img.getAttribute('aria-label'));
    at('click', sec);
    expect(t.went.at(-1)).toEqual([11, [deep], true]);
    // 되감아 다시 깎아도 답은 그대로 남는다
    work();
    const again = section(t.draw());
    expect(again.querySelector('h4')!.textContent).toBe('보통보다 뚜렷이 많이 깎는 곳 1곳');
    t.d.playSec = null;
    t.sim.follow(t.d);
    expect([...again.querySelectorAll('svg line')].at(-1)!.getAttribute('visibility')).toBe('hidden');
    work();
  });

  it('617차: 이송으로 허공을 지난 시간 — 공구마다의 표, 되풀이되는 길은 한 줄, 누르면 그 줄과 3D의 자리. 적은 말과 CSV에 한국어가 남지 않는다', () => {
    const t = tab(TEXT.replace('G0 X-10. Y0. Z5.', 'G0 X-10. Y0. Z40.').replace('G81 X20. Y20. Z-9. R2. F100\nX40.', 'G81 X20. Y20. Z-9. R30. F100\nX40.\nX60.'));
    const s = section(t.draw(), '이송으로 허공을 지난 시간');
    // T1: Z40 ~ Z5(비스듬하지 않은 35 = 3.5초). T2: 구멍마다 25(15초) × 3
    const rows = cells(s);
    expect([rows.map((r) => [r[0], r[2], r[4]]), /^모두 0:(?:49|50)\.\d\(프로그램 전체 시간 1:/.test(s.querySelector('b')!.textContent!)]).toEqual([[['T1', expect.stringMatching(/^0:0[45]\.\d$/), '0:00.3'], ['T2', '0:45.0', '0:00.5']], true]);
    const items = (): HTMLButtonElement[] => [...s.querySelectorAll<HTMLButtonElement>('.warn-item')];
    expect(items().map((e) => e.textContent)).toEqual([expect.stringMatching(/^18번 줄T2 · 합쳐 0:45\.0 · 비슷한 곳 3번, 한 번에 0:15\.0 · 내려감 25 mm · 급속이면 0:00\.5 · 소재까지 적어도 5 mm · X20 Y20 Z30$/), expect.stringMatching(/^9번 줄T1 · 0:04\.\d · /), expect.stringMatching(/^14번 줄T1 · 0:00\.\d · 옆으로 /)]);
    [...s.querySelectorAll('button')].find((b) => b.textContent === '… 2개 더 보기')!.click();
    items()[1]!.click();
    expect(t.went.at(-1)![0]).toBe(18);
    expect(t.sim.sceneFor(t.d).meshes.some((m) => m.id === 'sim-spot')).toBe(true);
    const tables = loadTables({ d: t.d, load: (t.sim as unknown as { load: LoadHost['load'] }).load, stock: 1, guessed: true, from: '직접 정함', skipped: false, across: 'others', face: null, name: (n) => [`T${n}`], go: () => {} });
    expect([tables.length, tables[2]!.length, tables[3]!.length, tables[3]![1]!.slice(2, 4)]).toEqual([4, 3, 6, [{ line: 17 }, { line: 17 }]]);
    const said = [...s.querySelectorAll('*')].flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!)).concat(tables.slice(2).flat(2).filter((c) => typeof c === 'string'), ['이송을 모르는 이동은 시간을 셈하지 못해 넣지 않았습니다.', '깎는지 알 수 없는 0:03.1도 넣지 않았습니다. 벽이나 바닥에 칸 하나보다 가까이 지나는 데, 칸보다 얇은 벽이 남았을 수 있는 데, 소재의 옆면에 두께 0으로 닿아 지나는 데입니다. 해상도를 높이면 더 가려집니다.', '올라감 25 mm', '이미 지나간 길을 그대로 다시 지남', '소재에 닿은 채 지남', '소재까지 25 mm(1 inch) 넘게 떨어짐', '옆으로 깎음', '소재 상자를 절삭 범위에서 추정했습니다. 실제 소재가 더 크면 허공이라고 적은 데서 깎고, 더 작으면 소재 밖을 도는 시간이 빠져 있습니다. 「소재」에서 크기를 정하고 다시 보십시오.', '소재의 크기를 어림했습니다. 실제 소재가 더 크면 허공이라고 적은 데서 깎고, 더 작으면 소재 밖을 도는 시간이 빠져 있습니다. 「소재」에서 크기를 정하고 다시 보십시오.', '이 면에서 깎는 이동만 봤습니다.', '소재까지의 거리는 노즈에서 잰 것이고, 공구의 몸은 보지 않습니다.', '나사, 도는 공구, 치수를 모르는 공구의 이동은 보지 않았습니다.', '이송으로 허공을 지난 곳을 찾지 못했습니다.', '고른 자리', '올라감']);
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((l) => said.filter((x) => /[가-힣]/.test(translate(x, l, true))).map((x) => `${l}: ${x}`))).toEqual([]);
    t.sim.setOn(false);
  });

  it('되풀이되는 곳은 한 줄로 묶고 나머지를 펼쳐 저마다 누를 수 있다. 인치 프로그램은 인치로', () => {
    const ribs = [0.3, 2.2, 4.1, 6, 7.9].map((x) => `X${x}\nZ-.2\nX${(x + 0.6).toFixed(1)}\nZ-.05`).join('\n');
    const t = tab(`%\nO2\n(T1 D=.4 CR=0. - FLAT END MILL)\nG20 G90 G17 G54\nT1 M6\nG0 X-.5 Y0. Z.2\nG1 Z-.05 F20.\n${ribs}\nX10.5\nG0 Z.2\nM30\n%\n`);
    t.sim.setOptions({ res: 512, stock: { min: [0, -0.3, -0.5], max: [10, 0.3, 0] } });
    work();
    const s = section(t.draw());
    expect([...s.querySelectorAll('thead th')].slice(1, 4).map((e) => e.textContent)).toEqual(['부피(in³)', '가장 깊은 절입(in)', '보통 부피율(in³/min)']);
    // 폭 0.4 × 깊이 0.05 × 20 = 0.4 in³/min, 갈비마다 0.2 깊이 = 4배
    expect(Math.abs(Number(cells(s)[0]![3]) - 0.4)).toBeLessThan(0.03);
    expect(s.querySelector('h4')!.textContent).toBe('보통보다 뚜렷이 많이 깎는 곳 5곳');
    const rows = (): string[] => [...s.querySelectorAll('.warn-item')].map((e) => e.textContent!);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatch(/보통의 (3\.[89]|4|4\.[12])배 · 깊이 0\.2 in · 폭 0\.(39|4)\d* in · .* · 비슷한 곳이 4번 더 되풀이됨$/);
    [...s.querySelectorAll('button')].find((b) => b.textContent === '… 4개 더 보기')!.click();
    expect(rows()).toHaveLength(5);
    s.querySelectorAll<HTMLButtonElement>('.warn-item')[4]!.click();
    expect(String(t.went.at(-1)![0])).toBe(String(Number(/^(\d+)번 줄/.exec(rows()[4]!)![1]) - 1));
    t.sim.setOn(false);
  });

  it('황삭과 다듬기를 한 공구로 하면 줄을 나누고 저마다 이송과 시작하는 줄을 적는다(606차). 칸이 커서 모르는 곳은 센다', () => {
    const rows = [6, 11, 16, 21].map((y, k) => `Y${y}.\nX${k % 2 ? 84 : 10}.`).join('\n');
    const text = `%\nO3\n(T1 D=10. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\nT1 M6\nS3000 M3\nG0 X10. Y1. Z5.\nG1 Z-2. F200\nX84. F800\n${rows}\nG0 Z5.\nX50. Y10.\nG1 Z-2. F200\nY0. F1200\nX85.\nY22.\nX9.\nY0.\nX50.\nG0 Z5.\nM30\n%\n`;
    const t = tab(text);
    const s = section(t.draw());
    const first = cells(s).filter((r) => !r[0]!.includes('곧장')).map((r) => r[0]);
    expect(first).toEqual(['T1이송 800 mm/min9번 줄', 'T1이송 1,200 mm/min21번 줄']);
    [...s.querySelectorAll<HTMLButtonElement>('tbody .linkish')].find((b) => b.textContent === '21번 줄')!.click();
    expect(t.went.at(-1)![0]).toBe(20);
    // 온 폭의 첫 줄(9번)만: 그 가공의 보통 값을 함께 적는다
    expect([...s.querySelectorAll('.warn-item')].map((e) => e.textContent!.split(' · ').slice(0, 3).join())).toEqual([expect.stringMatching(/^9번 줄T1,보통의 2(\.\d)?배,보통 부피율 8(\.\d)? cm³\/min$/)]);
    expect(s.textContent).toContain('가공마다 냅니다');
    t.sim.setOptions({ res: 256, stock: { min: [0, -20, -20], max: [600, 30, 0] } });
    work();
    expect(section(t.draw()).textContent).toMatch(/1\.8배가 넘는지는 칸이 커서 알 수 없는 곳이 \d곳 있습니다/);
    t.sim.setOn(false);
    // 이송을 잘못 적은 구멍: 까닭이 이송이라고 적는다
    const typo = tab(TEXT.replace('F100\nX40.', 'F100\nX40. F1000'));
    expect([...section(typo.draw()).querySelectorAll('.warn-item')].map((e) => e.textContent!).filter((x) => x.startsWith('19번 줄'))).toEqual([expect.stringMatching(/^19번 줄T2 · 보통의 (?:9\.9|10)배 · 이송 1,000 mm\/min\(보통은 100\) · 깊이 /)]);
    typo.sim.setOn(false);
  });

  it('끝까지 깎기 전 · 이송을 모름 · 소재를 추정함 · 급속이 걷어 냄은 그렇다고 적고, 네 언어에서 한국어가 남지 않는다', () => {
    const first = tab(TEXT, 3);
    const early = section(first.draw()).textContent!;
    expect([early.includes('끝까지 한 번 깎으면'), first.sim.state().load]).toEqual([true, null]);
    first.d.playSec = null;
    first.sim.follow(first.d);
    work();
    expect(section(first.draw()).querySelector('table')).not.toBeNull();
    const blind = tab(TEXT.replaceAll(/ ?F\d+/g, ''));
    blind.sim.setOptions({ stock: null });
    work();
    const none = section(blind.draw());
    expect([none.querySelector('svg'), none.querySelector('h4'), cells(none)[0]!.slice(3)]).toEqual([null, null, ['—', '—']]);
    const said = [section(t.draw()), none].flatMap((s) => {
      const walk = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
      const out: string[] = [];
      while (walk.nextNode()) if (/[가-힣]/.test(walk.currentNode.textContent!)) out.push(walk.currentNode.textContent!);
      return out;
    });
    for (const w of ['이송을 알 수 없어', '절삭 범위에서 추정', '급속 이동이 걷어 낸']) expect(said.some((x) => x.includes(w)), w).toBe(true);
    const rare = ['비슷한 곳이 12번 더 되풀이됨', '이송을 모르는 이동이 걷어 낸 부피(1.2 cm³)는 부피율에 넣지 않았습니다.', '칸에 견주어 가는 공구는 지름 대신 칸 여덟 개만큼 나아가는 동안의 평균으로 쟀습니다.', '깎지 않은 이동이 없앴을 살까지 세어, 그 뒤의 값은 실제보다 클 수 있습니다.', '이 프로그램은 소재를 걷어 내지 않았습니다.', '부피율이 보통의 1.8배를 넘는 곳을 찾지 못했습니다.', '많이 깎는 곳', '공구마다 한꺼번에 깎는 양', '이송 800 ~ 1,200 mm/min', '이송 8,000 mm/min(보통은 800)', '얇게 깎음', '보통 부피율 4.2 cm³/min', '보통보다 많이 깎지만 1.8배가 넘는지는 칸이 커서 알 수 없는 곳이 3곳 있습니다. 해상도를 높이면 더 가려집니다.', '한 공구가 황삭과 다듬기처럼 깎는 양이 뚜렷이 다른 가공을 하면 나눠 적고, 보통 값도 가공마다 냅니다. 이송이나 회전수가 바뀌거나 멈춘 데, 굵게 깎은 데를 얇게 다시 따라가는 데서 나눕니다. 공구와 함께 적은 줄에서 그 가공이 깎기 시작합니다.', early.slice(early.indexOf('프로그램을'))];
    const left: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) for (const x of [...said, ...rare]) if (/[가-힣]/.test(translate(x, lang, true))) left.push(`${lang}: ${x}`);
    expect(left).toEqual([]);
    for (const x of [first, blind]) x.sim.setOn(false);
  });

  /**
   * 612차: 40 × 40 × 40 정육면체의 윗면에서 X 8 ~ 24를 Z −11까지 걷어 내고(Y 8에서 멈춤), +X면에서 Z −12.5 ~ −3.5를 깊이 8로 지난다: 앞서 걷어 낸 데에서는 두께 1.5만 남아 있어 Y 8을 지난 뒤가 온 폭이다.
   * 마지막 면은 회전축만 돌려 부품의 어디인지 모른다
   */
  it('여러 면이면 다른 면이 걷어 낸 살을 빼고 잰다: 합친 모양은 모든 면을 한 표에, 면 하나는 그 면의 줄을, 자리를 모르는 면은 그 면의 소재로만. 종이의 수도 같다', async () => {
    const m = tab(`G21 G90\nT1 M6 (D16)\nG0 X16 Y-40 Z50\nG1 Z-11 F500\nY0\nG0 Z50\nT2 M6 (D9)\nG68.2 X20 Y0 Z-20 I90 J90 K0\nG53.1\nG0 X-40 Y12 Z50\nG1 Z-8 F500\nX40\nG0 Z50\nG69\nG0 A0 B0 C0\nG0 B90\nG0 X0 Y0 Z50\nG1 Z-3 F500\nX20\nG0 Z50\nM30\n`);
    m.sim.setOptions({ stock: { min: [-20, -20, -40], max: [20, 20, 0] } });
    const [up, side, turned] = m.sim.state().faces!.list.map(([key]) => key) as [string, string, string];
    const look = (face: string): { tools: string[]; says: string[]; el: HTMLElement } => {
      m.sim.setOptions({ face });
      work();
      const el = section(m.draw());
      return { el, tools: cells(el).map((r) => r[0]!), says: [...el.querySelectorAll('.hint')].map((p) => p.textContent!) };
    };
    const notes = ['합친 면의 가공을 한 표에 모았고', '다른 면에서 그때까지 깎아 낸 살은 빼고', '이 면의 소재로만 쟀습니다.', '칸 하나보다 얇게 다시 깎는 곳은', '깎지 않은 이동이 없앴을 살까지'];
    const told = (l: string[]): number[] => notes.flatMap((n, k) => (l.some((x) => x.includes(n)) ? [k] : []));
    const spotOf = (el: HTMLElement): RegExpExecArray => /보통의 ([\d.]+)배.*깊이 ([\d.]+) mm.*X([\d.-]+) Y([\d.-]+) Z([\d.-]+)/.exec(el.querySelector('.warn-item')!.textContent!)!;

    const all = look('whole');
    expect([all.tools, told(all.says)]).toEqual([['T1똑바로 선 면5번 줄', 'T2공구 기움 90° (1, 0, 0)12번 줄'], [0, 3, 4]]);
    const [, times, depth, x, y, z] = spotOf(all.el).map(Number) as [number, number, number, number, number, number];
    expect([times > 4.5 && times < 7, Math.abs(depth - 8) < 0.2, Math.abs(x - 12) < 1e-6, y > 8, Math.abs(z + 8) < 1e-6]).toEqual([true, true, true, true, true]);
    // 누르면 +X면에 수직인 뿔이 그 자리에 선다
    all.el.querySelector<HTMLButtonElement>('.warn-item')!.click();
    const pin = m.sim.sceneFor(m.d).meshes.find((o) => o.id === 'sim-spot')!;
    const at = [0, 1, 2].map((k) => pin.positions[k]! + pin.origin![k]!);
    const seen = [0, 1, 2].map((k) => pin.matrix![k]! * at[0]! + pin.matrix![4 + k]! * at[1]! + pin.matrix![8 + k]! * at[2]! + pin.matrix![12 + k]!);
    expect(seen.map((v, k) => Math.abs(v - [x, y, z][k]!) < 0.01)).toEqual([true, true, true]);
    const paper = await m.sim.printedLoad(m.d, () => {}, new AbortController().signal);
    const sheet = document.createElement('div');
    sheet.append(...paper!);
    expect([cells(sheet).slice(0, 2), ['면 2개에서 깎은 것을', notes[0]!, '회전축만 돌린 면 1개'].every((w) => sheet.textContent!.includes(w))]).toEqual([cells(all.el), true]);

    const one = look(side);
    expect([one.tools, told(one.says), Number(spotOf(one.el)[4]) > 8]).toEqual([['T2'], [1, 3, 4], true]);
    const top = look(up);
    expect([top.tools, told(top.says)]).toEqual([['T1'], [1, 3, 4]]);
    const lone = look(turned);
    expect([lone.tools, told(lone.says), lone.el.querySelector('.warn-item')]).toEqual([['T2', 'T2 곧장 내려감'], [2], null]);
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => [...all.says, ...one.says, ...lone.says].filter((t) => /[가-힣]/.test(translate(t, lang, true))));
    expect(left).toEqual([]);
    m.sim.setOn(false);
  });

  it('613차: 한 공구를 두 면에서 쓰면 표 · 목록 · CSV가 면마다 나뉘고, 누르면 그 면에서 깎기 시작한 줄로 간다. 면이 하나인 프로그램에는 면의 칸이 없다', () => {
    const m = tab(`G21 G90 G54\nT1 M6 (D9)\nG0 X-40 Y10 Z50\nG1 Z-1 F500\nX40\nG0 Z50\nG68.2 X20 Y0 Z-20 I90 J90 K0\nG53.1\nG0 X-40 Y-8 Z50\nG1 Z-12 F500\nX40\nG0 Z50\nG69\nG0 A0 B0 C0\nG0 X0 Y-10 Z5\nG1 Z-1 F100\nG0 Z50\nM30\n`);
    m.sim.setOptions({ res: 256, stock: { min: [-20, -20, -40], max: [20, 20, 0] }, face: 'whole' });
    work();
    const host = (): LoadHost => (m.sim as unknown as { loadHost(d: NcDoc, l: unknown): LoadHost; load: unknown }).loadHost(m.d, (m.sim as unknown as { load: unknown }).load);
    const [up, side] = ['똑바로 선 면', '공구 기움 90° (1, 0, 0)'];
    const s = section(m.draw());
    const rows = cells(s);
    expect(rows.map((r) => r[0])).toEqual([`T1${up}5번 줄`, `T1${side}11번 줄`, `T1 곧장 내려감${up}16번 줄`]);
    // 40 × 9에 깊이 1과 12
    expect(rows.slice(0, 2).map((r, k) => [Math.abs(Number(r[1]) - [0.36, 4.32][k]!) < 0.05, r[2]])).toEqual([[true, '15번 줄'], [true, '1211번 줄']]);
    [...s.querySelectorAll<HTMLButtonElement>('tbody .linkish')].find((b) => b.textContent === '11번 줄')!.click();
    expect(m.went.at(-1)![0]).toBe(10);
    // 많이 깎는 곳은 모든 면의 보통 값에 견준 것이라, 그 값을 함께 적는다
    const spots = [...s.querySelectorAll('.warn-item .msg')].map((e) => e.textContent!);
    expect(spots).toEqual([expect.stringMatching(/^T1 · 공구 기움 90° \(1, 0, 0\) · 보통의 [\d.]+배 · 보통 부피율 [\d.]+ cm³\/min · /)]);
    expect(s.textContent).toContain('그 공구가 모든 면에서 깎는 보통 값에 견준');
    const [tools, list] = loadTables(host());
    expect([tools![0]!.slice(0, 4), tools!.slice(1).map((r) => r[2]), tools!.slice(1).map((r) => r[6]), list!.map((r) => r[2])]).toEqual([['번호', '이름', '면', '가공'], [up, side, up], [{ line: 4 }, { line: 10 }, { line: 15 }], ['면', side]]);
    expect(new Set([...tools!, ...list!.map((r) => r.slice(0, 14))].map((r) => r.length))).toEqual(new Set([14]));
    // 면 하나만 볼 때는 화면의 표가 전과 같고 CSV에는 고른 면이 적힌다
    m.sim.setOptions({ face: 'up' });
    work();
    expect([cells(section(m.draw())).map((r) => r[0]), loadTables(host())[0]!.map((r) => r[2])]).toEqual([['T1', 'T1 곧장 내려감'], ['면', up, up]]);
    expect(loadTables({ ...host(), face: null }).map((r) => r[0]![2])).toEqual(['가공', '가공', '이송 시간(초)', '줄']);
    const said = [...s.querySelectorAll('.hint')].map((p) => p.textContent!).concat(rows.flat(), spots.join(' · ').split(' · '), '면');
    const walk = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) said.push(walk.currentNode.textContent!);
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => said.filter((t) => /[가-힣]/.test(translate(t, lang, true)) && !rows.flat().includes(t)).map((t) => `${lang}: ${t}`))).toEqual([]);
    m.sim.setOn(false);
  });
});
