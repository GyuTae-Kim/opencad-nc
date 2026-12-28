// @vitest-environment jsdom
/**
 * 614차: 선반 프로그램의 깎기 탭(src/app/turn-ui.ts · sim.ts). 셈의 답은 tests/turn614.test.ts가 본다.
 * 워커는 실행기(SimRunner)를 바로 부르는 대역이라 셈은 앱과 같다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/doc-late';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

const steps: (() => void)[] = [];
/** 실행기가 한 번에 셈하는 시간(ms) */
let slice = 1e9;
let asked: string[] = [];
class InlineWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  private over = false;
  private readonly runner = new SimRunner((data) => this.over || this.onmessage?.({ data }), (run) => steps.push(run), slice);
  postMessage(m: SimRequest): void {
    asked.push(m.type);
    this.runner.handle(m);
  }
  terminate(): void {
    this.over = true;
  }
}
const work = (): void => {
  while (steps.length) steps.shift()!();
};
async function finish<T>(p: Promise<T>): Promise<T> {
  let done = false;
  void p.finally(() => (done = true));
  for (let k = 0; k < 200 && !done; k++) {
    work();
    await Promise.resolve();
  }
  return p;
}

/** 지름 50 봉: 앞면 · 층 둘 · 폭을 모르는 홈 · 드릴 · 안지름 · 나사, 그리고 9번 줄의 급속이 지름 44까지 들어감 */
const TEXT = `(T0101 CNMG120408 OD)
(T0303 GROOVE)
(T0505 D16 DRILL)
(T0606 BORING BAR)
(T0404 THREAD)
G21 G99 G97 S1000 M3
T0101
G0 X50 Z2
G0 Z-60
G0 X44
G0 X52
G0 Z2
G90 X46 Z-40 F0.2
X42
G0 X100 Z50
T0303
G0 X52 Z-30
G1 X36 F0.1
G0 X52
G0 X100 Z50
T0505
G0 X0 Z5
G1 Z-35 F0.1
G0 Z50
T0606
G0 X20 Z2
G1 Z-20 F0.1
G0 X15
G0 Z50
T0404
G0 X50 Z5
G92 X41 Z-10 F1.5
G0 X100 Z50
M30
`;
interface Tab {
  sim: SimView;
  d: NcDoc;
  went: unknown[][];
  draw(): HTMLElement;
  part(title: string): HTMLElement | undefined;
}
const open: SimView[] = [];
function tab(text = TEXT, name = 'a.nc', on = true): Tab {
  const d = createDoc(name, text.length, parseForView(name, new TextEncoder().encode(text)));
  const went: unknown[][] = [];
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: () => {}, holdScene: () => false, selectLine: (...a) => void went.push(a), selectMprOp: () => {}, refreshPanel: () => void draw(), renderToolbar: () => {} };
  const sim = new SimView(host);
  open.push(sim);
  let body = document.createElement('div');
  const draw = (): HTMLElement => {
    body.remove();
    document.body.append((body = document.createElement('div')));
    sim.renderTab(body, d);
    return body;
  };
  if (on) sim.setOn(true);
  work();
  return { sim, d, went, draw, part: (title) => [...draw().querySelectorAll<HTMLElement>('section')].find((s) => s.querySelector('h3')!.textContent!.startsWith(title)) };
}
const put = (t: Tab, label: string, v: string): void => {
  const el = t.draw().querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  work();
};
const items = (el: HTMLElement | undefined): string[] => [...(el?.querySelectorAll('.warn-item') ?? [])].map((x) => x.textContent!);
const cells = (el: Element | undefined): string[][] => [...(el?.querySelectorAll('tbody tr') ?? [])].map((r) => [...r.children].map((c) => c.textContent!));
const says = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of el.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return out.filter((x) => /[가-힣]/.test(x));
};
const left = (texts: string[]): string[] => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => [...new Set(texts)].filter((x) => /[가-힣]/.test(translate(x, l, true))).map((x) => `${l}: ${x}`));

beforeEach(() => {
  asked = [];
  slice = 1e9;
  vi.stubGlobal('Worker', InlineWorker);
  localStorage.clear();
});
afterEach(() => {
  for (const s of open.splice(0)) s.setOn(false);
  steps.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('선반 프로그램의 깎기 탭', () => {
  it('회전체와 단면이 서고, 급속이 지난 줄 · 가공마다의 표 · 깎지 않은 것이 나온다. 모르는 홈 폭을 넣으면 깎고, 이 문서의 이름으로 기억한다', () => {
    const t = tab();
    const s = t.sim.state();
    expect([s.blocked, s.turn!.stock, s.turn!.skipped, s.turn!.hits, asked]).toEqual([null, { outer: 25, inner: 0, back: -45, front: 0 }, 2, 0, ['turn']]);
    const mesh = t.sim.sceneFor(t.d).meshes.find((m) => m.id === 'sim-turn')!;
    expect([mesh.positions.length > 1000, mesh.positions.length === mesh.normals!.length]).toEqual([true, true]);
    const body = t.draw();
    expect([body.querySelectorAll('[role=img] svg path')].length).toBe(1);
    expect(body.querySelector('.sim-status')!.textContent).toMatch(/^전체 프로그램을 깎았습니다/);
    // 소재는 −45까지라 Z −60에서 들어간 급속은 비켜 간다: 소재를 실제로 늘리면 나온다
    put(t, 'Z 범위 — 척 쪽', '-80');
    expect(items(t.part('급속 이동이 소재를 지남'))).toEqual(['10번 줄T1 · 깊이 3 mm']);
    t.part('급속 이동이 소재를 지남')!.querySelector<HTMLButtonElement>('.warn-item')!.click();
    expect(t.went.at(-1)).toEqual([9, [t.d.nc!.moves.line.indexOf(9)], true]);
    const jobs = (): string[][] => cells(t.part('한꺼번에 깎는 양')).map((r) => r.slice(0, 3));
    expect(jobs()).toEqual([
      ['T1 G9013번 줄', '23.1', expect.stringMatching(/^2(\.\d+)?1[34]번 줄$/)],
      ['T523번 줄', expect.any(String), '823번 줄'],
      ['T627번 줄', '2.26', '227번 줄'],
    ]);
    const text = body.textContent!;
    for (const w of ['폭이나 지름을 모르는 홈 공구와 드릴의 절삭 이동 1개', '나사를 깎는 이동 1개', '노즈 반지름을 모르는 공구 1개는 뾰족한 날로']) expect(text, w).toContain(w);
    put(t, 'T3 폭', '3');
    expect([t.sim.state().turn!.skipped, jobs().map((r) => r[0])]).toEqual([1, ['T1 G9013번 줄', 'T318번 줄', 'T523번 줄', 'T627번 줄']]);
    // 받지 않는 값은 걸지 않는다
    const n = asked.length;
    put(t, 'T3 폭', '0');
    expect(asked.length).toBe(n);
    // 바의 지름을 적으면 반대편 벽을 본다: 날 끝이 반지름 10이면 바 24는 반대편으로 14, 7.5까지 물러나면 16.5. 구멍은 10
    expect(t.part('안지름 바가')!.textContent).toContain('바의 지름을 적지 않은 안지름 공구 1개');
    put(t, 'T6 바 지름', '24');
    expect(items(t.part('안지름 바가'))).toEqual(['27번 줄T6 · 깊이 4 mm', '28번 줄T6 · 깊이 6.5 mm', '29번 줄T6 · 깊이 6.5 mm']);
    // 같은 이름을 새로 열면 그대로, 다른 이름에는 없다
    expect([tab().sim.state().turn!.tools.find(([k]) => k === 3)![1].size, tab(TEXT, 'b.nc').sim.state().turn!.tools.find(([k]) => k === 3)![1].size]).toEqual([3, 0]);
    [...t.part('공구')!.querySelectorAll('button')].find((b) => b.textContent === '기억 지우기')!.click();
    work();
    expect([t.sim.state().turn!.skipped, localStorage.getItem('opencad-nc.sim.turn')]).toEqual([2, '{}']);
  });

  it('615차: 고르던 층 가운데 깊은 층을 배수 · 절입과 함께 적고 누르면 그 줄로 간다. 어림한 소재의 겉은 세기만 하다가, 크기를 정하면 적는다', () => {
    const layers = (xs: number[], z: number): string => xs.map((x) => `G0 X${x}\nG1 Z${z} F0.25\nG0 U1\nZ2\n`).join('');
    const t = tab(`(T0101 OD R0.8)\n(T0202 OD R0.4)\nG21 G99 G97 S1000 M3\nT0101\nG0 X50 Z2\n${layers([48, 44, 40, 32, 30.4], -30)}G0 X100\nT0202\nG0 X30 Z2\nG1 Z-36 F0.1\nX52\nG0 Z2\nM30`);
    const heavy = (): string[] => items(t.part('한꺼번에 깎는 양'));
    expect([heavy(), t.part('한꺼번에 깎는 양')!.textContent!.includes('처음 소재의 겉을 깎는 1곳은')]).toEqual([['19번 줄T1 · 보통의 2배 · 절입 4 mm(보통은 2) · X32 Z-30'], true]);
    t.part('한꺼번에 깎는 양')!.querySelector<HTMLButtonElement>('.warn-item')!.click();
    expect(t.went.at(-1)).toEqual([18, [t.d.nc!.moves.line.indexOf(18)], true]);
    [...t.draw().querySelectorAll('button')].find((b) => b.textContent === '이 크기로 정함')!.click();
    work();
    expect([heavy()[1], t.sim.state().turn!.stock]).toEqual([expect.stringMatching(/^29번 줄T2 · 보통의 47\.5배 · 절입 9\.5 mm\(보통은 0\.2\) · X30 Z-3\d$/), expect.objectContaining({ outer: 24.5 })]);
  });

  it('재생 자리를 따라 3D와 단면이 바뀌고 목록은 그대로다. 올바르지 않은 소재는 말하고, 자동으로 되돌린다', () => {
    const t = tab();
    const path = (): string => t.draw().querySelector('[role=img] path')!.getAttribute('d')!;
    const all = path();
    const rows = cells(t.part('한꺼번에 깎는 양'));
    const move = t.d.nc!.moves.line.indexOf(13);
    t.d.playSec = t.d.nc!.timeline[move]!;
    t.sim.follow(t.d);
    work();
    expect([path() === all, t.sim.state().at!.move <= move + 1, t.draw().querySelector('.sim-status')!.textContent!.startsWith('이동 '), cells(t.part('한꺼번에 깎는 양'))]).toEqual([false, true, true, rows]);
    t.d.playSec = null;
    t.sim.follow(t.d);
    work();
    expect(path()).toBe(all);
    put(t, '소재의 안지름', '60');
    expect(t.draw().querySelector('.sim-status')!.textContent).toContain('소재의 크기가 올바르지 않습니다');
    [...t.part('소재')!.querySelectorAll('button')].find((b) => b.textContent === '자동으로')?.click();
    [...t.draw().querySelectorAll('button')].find((b) => b.textContent === '자동으로')!.click();
    work();
    expect(path()).toBe(all);
    put(t, '색', 'stock');
    const colors = t.sim.sceneFor(t.d).meshes.find((m) => m.id === 'sim-turn')!.colors!;
    expect(new Set(Array.from({ length: colors.length / 4 }, (_, k) => colors.slice(k * 4, k * 4 + 3).join())).size).toBe(2);
  });

  it('느린 기기에서 나눠 셈해도 답이 같다: 셈하는 동안 몇 %인지 말하고, 그 사이 옮긴 재생 자리는 끝까지 본 뒤에 따라간다', () => {
    const fast = tab();
    const [rows, all] = [cells(fast.part('한꺼번에 깎는 양')), fast.sim.state().turn!];
    slice = 0;
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 300));
    const t = tab(TEXT, 'a.nc', false);
    t.sim.setOn(true);
    steps.shift()!();
    const early = t.draw().querySelector('.sim-status')!.textContent!;
    expect([/^계산하는 중… [1-9]\d?%$/.test(early), t.sim.state().turn!.points, t.part('한꺼번에 깎는 양')]).toEqual([true, 0, undefined]);
    const move = t.d.nc!.moves.line.indexOf(13);
    t.d.playSec = t.d.nc!.timeline[move]!;
    t.sim.follow(t.d);
    work();
    expect([cells(t.part('한꺼번에 깎는 양')), t.sim.state().at!.move <= move + 1, t.sim.state().computing]).toEqual([rows, true, false]);
    t.d.playSec = null;
    t.sim.follow(t.d);
    work();
    expect(t.sim.state().turn).toEqual(all);
  });

  it('647차: 첫 급속이 온 줄이 목록에 나오고, 어림한 소재에서만 닿은 급속은 갈라 말한다. 크기를 넣으면 가려진다. 밀링도 같다', async () => {
    // 봉을 X60으로 어림한다(둘째 홈이 거기서 시작한다). 4번 줄로 온 X52는 봉이 X50이면 멀쩡하다
    const t = tab('G21 G18\nT0101 (GROOVE W3.0)\nG97 S800 M3\nG0 X52. Z-10.\nG1 X40. F0.1\nG0 X60.\nZ-20.\nG1 X40.\nG0 X60.\nM30\n');
    const [LOOSE, SURE] = ['소재를 어림해 확실하지 않은 급속 1곳', '급속 이동이 소재를 지남'];
    expect([items(t.part(LOOSE)), t.part(SURE)]).toEqual([['4번 줄T1 · 깊이 4 mm'], undefined]);
    const told = says(t.draw());
    t.part(LOOSE)!.querySelector<HTMLElement>('.warn-item')!.click();
    expect(t.went.map((x) => x.slice(0, 2))).toEqual([[3, [0]]]);
    const touch = async (x: Tab): Promise<string[][]> => ((r) => [r.touch.rows.map((q) => `${q.line + 1} ${q.state}`), r.touch.seen.filter((q) => q.includes('어림해'))])((await finish(x.sim.precheck(x.d, () => {}, new AbortController().signal))) as { touch: { rows: { line: number; state: string }[]; seen: string[] } });
    const [rows, seen] = await touch(t);
    expect([rows, seen!.length]).toEqual([['4 확실하지 않음'], 1]);
    put(t, '소재의 바깥지름', '56');
    expect([t.part(LOOSE), items(t.part(SURE))]).toEqual([undefined, ['4번 줄T1 · 깊이 2 mm']]);
    put(t, '소재의 바깥지름', '50');
    expect([t.part(LOOSE), t.part(SURE)]).toEqual([undefined, undefined]);
    // 밀링: 소재 옆으로 내려온 6번 줄은 확실하지 않고, 부품을 가로지르는 15번 줄은 확실하다
    const m = tab('G21 G17 G90 G54\nT1 M6 (D10 END MILL)\nS1000 M3\nG0 X-20. Y-5.\nG43 H1 Z5.\nG0 Z-3.\nG1 X-5. Y-5. F200.\nX105.\nY65.\nX-5.\nY-20.\nG0 Z50.\nX50. Y80.\nZ-3.\nY-20.\nG0 Z50.\nM30\n', 'm.nc');
    expect([items(m.part('소재를 어림해 확실하지 않은 급속')).map((x) => x.split('번')[0]), items(m.part(SURE)).map((x) => x.split('번')[0])]).toEqual([['6'], ['15']]);
    expect((await touch(m))[0]).toEqual(['15 닿음', '6 확실하지 않음']);
    expect(left([...told, ...seen!, ...says(m.draw())].filter((x) => x !== '기준 1'))).toEqual([]);
  });

  it('작업 시트와 CSV · DXF에도 싣는다. 깎기를 켜지 않아도 한 번 깎아 보고, 네 언어에 한국어가 남지 않는다', async () => {
    const t = tab(TEXT, 'a.nc', false);
    expect(asked).toEqual([]);
    const sheet = (await finish(t.sim.printedLoad(t.d, () => {}, new AbortController().signal)))!;
    expect(asked).toEqual(['turn']);
    expect(cells(sheet.find((x) => x.tagName === 'TABLE'))).toHaveLength(3);
    const text = sheet.map((x) => x.textContent).join('\n');
    for (const w of ['깎은 소재: 바깥지름 50, 안지름 0, Z -45 ~ 0 mm (프로그램에서 어림)', '깎은 날: T1 선삭 날 X− Z− R0.8 · T3 홈 · 절단 X− Z− R0 크기를 모름', '공구가 닿는 줄 0곳', '회전체 소재에 대고', '척과 조, 심압대']) expect(text, w).toContain(w);
    t.sim.setOn(true);
    work();
    let blob: Blob | null = null;
    const got: [string, Blob][] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => ((blob = b), 'blob:a.test/1'), revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      got.push([this.download, blob!]);
    });
    const press = async (label: string, name: string): Promise<string> => {
      [...t.draw().querySelectorAll('button')].find((b) => b.textContent === label)!.click();
      await vi.waitFor(() => expect(got.at(-1)?.[0]).toBe(name));
      const r = new FileReader();
      return new Promise((ok) => {
        r.onload = () => ok(r.result as string);
        r.readAsText(got.at(-1)![1]);
      });
    };
    expect(await press('단면의 윤곽 DXF로 저장', 'a-profile.dxf')).toContain('POLYLINE');
    expect(await press('깎은 모양 STL로 저장', 'a-stock.stl')).toContain('turned stock');
    const load = (await press('깎는 양 CSV로 저장', 'a-load.csv')).split('\r\n');
    expect([load[0]!.split(',').length, load[1]!.split(',').slice(0, 4)]).toEqual([11, ['"T1"', '"CNMG120408 OD"', '"G90"', '13']]);
    const touch = await press('닿은 줄 CSV로 저장', 'a-contacts.csv');
    expect(touch).toContain('척과 조, 심압대, 공구대, 홀더가 닿는 것은 보지 않았습니다.');
    put(t, 'Z 범위 — 척 쪽', '-80');
    const rare = [
      '보통의 5배', '절입 4 mm(보통은 2)', '적어도 보통의 5.5배', '절입은 적어도 6.1 mm(보통은 0.2)', '절입이 더 깊은 데가 있음', '적어도', '「적어도」는 거기에 절입이 더 깊은 데가 있다는 뜻입니다. 0.5 mm(0.02 inch)보다 짧게 더 깊어지거나, 어림한 소재의 겉이라 얼마나 깊은지 모르는 데입니다.', '한 바퀴에 2.5 mm(보통은 0.25)', '소재의 크기를 어림해, 처음 소재의 겉을 깎는 1곳은 많이 깎는지 확실하지 않아 적지 않았습니다. 「소재」에서 크기를 정하면 가려집니다.', '깎지 않은 이동보다 뒤라 확실하지 않은 2곳은 적지 않았습니다.',
      '급속 이동이 소재를 지남 3곳', '확실하지 않은 닿음 2곳', '깎지 않은 이동보다 뒤에서 급속이 소재에 닿은 줄입니다. 그 이동이 이미 깎아 낸 자리일 수 있어 따로 적습니다.', '절단한 뒤에 남은 절삭 2곳', '이미 잘려 나간 쪽을 깎는 줄입니다. 그 살은 깎지 않은 것으로 그립니다. 봉을 밀어 여러 개를 깎는 프로그램이면 다음 부품의 절삭입니다.', '31번 줄에서 절단했습니다(Z -33).', '절단한 뒤',
      '축에서 벗어난 구멍이나 옆을 파는 절삭 이동 4개는 깎지 않았습니다.', '보지 않게 둔 공구의 절삭 이동 4개는 깎지 않았습니다.', '날이 향한 쪽이 파일에 없는 공구 2개는 깎는 길에서 어림했습니다.', '보정을 켠 길에 살펴볼 데가 있습니다. 컨트롤러가 거기서 멈추거나 모양이 다를 수 있습니다.', '안지름 공구 2개의 바가 반대편 벽에 닿는지 봤습니다.', '안지름 바',
      '이송으로 깎는 이동이 없어 소재의 크기를 어림할 수 없습니다.', '소재의 크기가 올바르지 않습니다(바깥지름은 안지름보다 크고, 앞면은 척 쪽 끝보다 앞이어야 합니다).', '다 깎아 남은 소재가 없습니다.', '단면의 윤곽을 DXF로 저장했습니다(X = 프로그램의 Z, Y = 반지름).', '선반 프로그램의 깎은 모양은 견주지 않습니다.', 'T3 끝 각(도)', '사용자 값', '이 프로그램은 소재를 걷어 내지 않았습니다.', '깎지 않은 절삭 이동이 있어, 그 뒤에 급속이 닿은 줄은 「확실하지 않음」으로 적었습니다.',
    ];
    const csv = [load[0]!, ...touch.split('\r\n')].flatMap((l) => [...l.matchAll(/"([^"]*)"/g)].map((c) => c[1]!));
    // 619차: 「기준 1」은 처음 볼 때의 화면 언어로 지은 기준의 이름이다(고칠 수 있는 사용자 글 — 옮기지 않는 칸)
    const own = says(t.draw()).filter((x) => x !== '기준 1');
    expect(left([...own, ...sheet.flatMap(says), ...csv.filter((x) => /[가-힣]/.test(x)), ...rare])).toEqual([]);
  });
});
