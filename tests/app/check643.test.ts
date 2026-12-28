// @vitest-environment jsdom
/**
 * 643차: 「돌리기 전 확인」 상자(src/app/check-ui.ts) — 갈래마다의 답이 저마다의 화면과 같은지, 보지 않은 것을 걸린 것 없음이라 하지 않는지, 값을 고치면 닿는 줄만 다시 「보지 않았음」이 되는지, 여러 프로그램, 종이와 CSV.
 * 표에서 지은 프로그램 100개의 답을 손셈과 저마다의 화면이 낸 답에 견준 것은 README 643차 문단에 있다. 해석 워커와 깎기 워커는 같은 셈을 바로 부른다.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCheck } from '../../src/app/check-ui';
import { forgetLimits } from '../../src/app/cond-ui';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { shop } from '../../src/app/machine';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import * as sheet from '../../src/app/sheet';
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
// 홈(깊이 4) → 깎지 않은 살을 급속으로 지남 → 드릴 ø8.5 → 피치와 다른 이송의 탭
const MILL = '%\nO1\n(T1 D=10. - FLAT END MILL)\n(T2 D=8.5 - DRILL)\n(T3 M10X1.5 TAP)\nG21 G90 G17\nT1 M6\nS2000 M3\nG54 G0 X-20. Y15.\nG43 H1 Z50.\nG0 Z-4.\nG1 X115. F300.\nG0 Y45.\nG0 X70.\nG0 Z50.\nM1\nT2 M6\nS1000 M3\nG0 X20. Y45.\nG43 H2 Z50.\nG98 G81 Z-16. R2. F100.\nG80\nT3 M6\nS500 M3\nG0 X20. Y45.\nG43 H3 Z50.\nG98 G84 Z-10. R5. F700.\nG80\nM30\n%\n';
const TURN = '(T0101 CNMG120408 OD)\nG21 G99 G97 S1000 M3\nT0101\nG0 X46 Z2\nG1 Z-41 F0.2\nG0 X200\nG0 Z10\nM30\n';
const TILT = '0 BEGIN PGM A MM\n1 BLK FORM 0.1 Z X+0 Y+0 Z-20\n2 BLK FORM 0.2 X+50 Y+50 Z+0\n3 TOOL CALL 1 Z S2000 ; D10 END MILL\n4 L X-10 Y+25 Z+50 R0 FMAX M3\n5 L Z-2 FMAX\n6 L X+60 F300\n7 L Z+50 R0 FMAX M30\n8 END PGM A MM\n';
let doc: NcDoc;
const show = (name: string, text: string, stock: object | null = { min: [0, 0, -30], max: [100, 60, 0] }): { sim: SimView; lines: number[]; p: InfoPanel } => {
  shop.book = null;
  forgetLimits();
  document.body.innerHTML = '<div id="app"><main></main></div>';
  const bytes = new TextEncoder().encode(text);
  doc = createDoc(name, bytes.length, parseForView(name, bytes));
  const quiet = (): void => {};
  const settings = defaultSettings();
  const sim = new SimView({ viewer: null, doc, settings, viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet } as unknown as SimHost);
  sim.setOptions({ res: 256, ...(stock ? { stock } : {}) } as never);
  const lines: number[] = [];
  const p = { host: { settings, simLoader: async () => sim, selectLine: (l: number) => lines.push(l + 1), togglePanel: quiet, touch: false }, body: document.querySelector('main')!, doc, render: quiet, gotoWarning: quiet } as unknown as InfoPanel;
  startCheck(p, doc);
  return { sim, lines, p };
};
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const row = (name: string): HTMLElement => [...box().querySelectorAll<HTMLElement>('.ck-table[aria-label="점검 항목마다의 답"] tbody tr')].find((r) => r.children[0]!.textContent === name)!;
const answers = (): Record<string, string> => Object.fromEntries([...box().querySelectorAll('.ck-table[aria-label="점검 항목마다의 답"] tbody tr')].slice(0, 12).map((r) => [r.children[0]!.textContent!, r.children[1]!.textContent!]));
const light = (): Promise<void> => vi.waitFor(() => expect(Object.keys(answers()).length).toBe(12));
const cut = async (): Promise<void> => {
  button('끝까지 깎아서 보기').click();
  await vi.waitFor(() => expect([button('다시 깎아서 보기') !== undefined, box().querySelector('[role="status"]')!.textContent]).toEqual([true, '']), 5000);
};
/** 네 언어에서 한국어가 남는 글. 섞은 글(data-i18n-skip)은 한국어 화면의 것이라 뺀다 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"], [data-i18n-skip]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  // 섞은 글은 파일 글 자리를 비우고 조각을 이은 것이 옮겨져야 한다
  for (const x of root.querySelectorAll('[data-i18n-skip]')) out.push([...x.childNodes].map((n) => (n instanceof Element ? '\ue000' : n.textContent)).join(''));
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeAll(() => {
  vi.stubGlobal('Worker', AnyWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
beforeEach(() => localStorage.clear());
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('넣은 것이 없으면 거의 모두 「보지 않았음」이고, 무엇을 넣으면 되는지 적는다. 깎아 보면 걸린 것이 나온다', async () => {
  const t = show('part.nc', MILL);
  await light();
  expect(answers()).toEqual({ '해석 경고': '걸린 것 없음', '자리마다의 원점': '이 프로그램에는 없음', '기계의 이동 범위': '보지 않았음', '공구가 소재에 닿음': '보지 않았음', '고정구에 닿음': '보지 않았음', '날 길이와 나온 길이': '보지 않았음', '구멍마다의 공정': '일부는 보지 않았음', '탭의 이송과 피치': '걸림 1곳', '반경 보정 값': '이 프로그램에는 없음', '절삭 조건의 한계': '보지 않았음', '깎는 힘과 동력': '보지 않았음', '다른 컨트롤러로 옮길 때': '보지 않았음' });
  expect([row('공구가 소재에 닿음').textContent!.includes('아직 깎아 보지 않았습니다.'), row('탭의 이송과 피치').textContent!.includes('T3 한 바퀴에 1.4 mm, 피치 1.5 mm')]).toEqual([true, true]);
  await cut();
  // 급속이 살을 지난 것 하나. 고정구 · 날 길이 · 한계 · 재료는 넣지 않아 그대로 보지 않은 것이다
  expect([answers()['공구가 소재에 닿음'], answers()['고정구에 닿음'], answers()['날 길이와 나온 길이'], answers()['절삭 조건의 한계'], answers()['깎는 힘과 동력']]).toEqual(['걸림 1곳', '보지 않았음', '보지 않았음', '보지 않았음', '보지 않았음']);
  expect([row('공구가 소재에 닿음').textContent!.includes('자루 치수를 적지 않은 공구 3개는'), box().textContent!.includes('안전하다는 뜻이 아닙니다'), left(box())]).toEqual([true, true, []]);
  // 가장 나쁜 줄을 누르면 상자를 닫고 그 줄로 간다
  row('공구가 소재에 닿음').querySelector<HTMLButtonElement>('td:last-child button')!.click();
  expect([t.lines, box()]).toEqual([[14], null]);
});

it('값을 모두 넣으면 답이 저마다의 화면과 같고, 공구 표를 고치면 깎아 본 줄만 다시 보지 않은 것이 된다', async () => {
  const dims = (d: number, flute: number): object => ({ fluteLen: flute, shankDia: d, holderAt: 45, holderDia: 30 });
  localStorage.setItem('opencad-nc.sim.tools', JSON.stringify({ 1: dims(10, 2), 2: dims(8.5, 30), 3: dims(10, 30) }));
  localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify({ 'part.nc': { units: 'mm', clear: 1, faces: { up: { vise: null, clamps: [[50, 5, -30, 60, 25, 12]], files: [], stays: true } } } }));
  localStorage.setItem('opencad-nc.machines', JSON.stringify({ use: 'M', list: { M: { min: [-500, -400, -170], max: [0, 0, 0], origins: { G54: [-300, -200, -250] }, lengths: { H1: [null, null, 90], H2: [null, null, 100] } } } }));
  localStorage.setItem('opencad-nc.cutlimits', JSON.stringify({ use: 'A', list: { A: { vc: [null, 50] } } }));
  localStorage.setItem('opencad-nc.power-stuff', JSON.stringify({ use: 'S', list: { S: { kc: 2000 } } }));
  localStorage.setItem('opencad-nc.power-spindle', JSON.stringify({ use: 'P', list: { P: { kw: 0.2, eff: 100 } } }));
  localStorage.setItem('opencad-nc.power', JSON.stringify({ docs: { 'part.nc': { stuff: 'S', spindle: 'P', tools: {} } } }));
  localStorage.setItem('opencad-nc.port', JSON.stringify({ to: 'fanuc' }));
  const { sim, p } = show('part.nc', MILL);
  await light();
  // H1 90 + Z-4 − 250 = −164(안), H3은 길이를 몰라 보지 않는다
  expect([answers()['기계의 이동 범위'], row('기계의 이동 범위').textContent!.includes('넣지 않은 값이 든 자리는 보지 않았습니다: H3'), answers()['다른 컨트롤러로 옮길 때']]).toEqual(['일부는 보지 않았음', true, '걸린 것 없음']);
  await cut();
  const paper = (await sim.printedLoad(doc, () => {}, new AbortController().signal))!.map((x) => x.textContent).join('\n');
  const got = answers();
  expect([got['고정구에 닿음'], got['날 길이와 나온 길이'], got['절삭 조건의 한계'], got['깎는 힘과 동력']]).toEqual([expect.stringMatching(/^걸림 \d+곳$/), '걸림 1곳', '걸림 1곳', '걸림 1곳']);
  const sum = [...box().textContent!.matchAll(/닿음 (\d+)곳/g)].reduce((n, m) => n + Number(m[1]), 0);
  expect([`공구가 닿는 줄 ${sum}곳`, '한계를 벗어난 곳 1곳', '한도를 넘는 줄 1개'].filter((x) => !paper.includes(x))).toEqual([]);
  expect([row('날 길이와 나온 길이').textContent!.includes('T1 날 길이 2 mm 모자람'), row('깎는 힘과 동력').textContent!.includes('기계의 토크를 넣지 않아 동력으로만 견줬습니다.'), left(box())]).toEqual([true, true, []]);
  button('닫기').click();
  // 재료만 고치면 다시 깎지 않는다. 공구 표를 고치면 깎아 본 다섯이 「보지 않았음」이다
  localStorage.setItem('opencad-nc.power-spindle', JSON.stringify({ use: 'P', list: { P: { kw: 5, eff: 100 } } }));
  startCheck(p, doc);
  await vi.waitFor(() => expect([Object.keys(answers()).length, answers()['깎는 힘과 동력'], answers()['날 길이와 나온 길이']]).toEqual([12, '일부는 보지 않았음', '걸림 1곳']));
  button('닫기').click();
  localStorage.setItem('opencad-nc.sim.tools', JSON.stringify({ 1: dims(10, 20) }));
  sim.reread('opencad-nc.sim.tools');
  startCheck(p, doc);
  await vi.waitFor(() => expect([answers()['날 길이와 나온 길이'], row('날 길이와 나온 길이')?.textContent!.includes('값이 바뀌었습니다. 다시 보십시오.'), answers()['기계의 이동 범위']]).toEqual(['보지 않았음', true, '일부는 보지 않았음']));
});

it('사람이 확인할 것을 뽑아 빈칸으로 둔다. 표시한 것은 종이와 CSV에 나가고, 작업 시트에도 싣는다', async () => {
  show('part.nc', MILL);
  await light();
  const groups = [...box().querySelectorAll('.ck-group')].map((g) => [g.querySelector('h4')!.textContent, [...g.querySelectorAll('li')].map((l) => l.textContent!)]);
  expect(groups[2]).toEqual(['T1 FLAT END MILL', ['길이 보정 H1 10번 줄', '처음 급속으로 가는 높이 Z50 10번 줄']]);
  // T2의 자리 잡기 급속에는 아직 H1이 켜져 있다: 작업 시트의 표도 T2의 H를 2로만 적는다
  expect([[...sheet.usedValues(doc.nc!).tools.get(2)!.h], JSON.stringify(groups).includes('옵션 스톱(M1) 1곳에서 멈출지')]).toEqual([[2], true]);
  box().querySelector<HTMLInputElement>('.ck-group input')!.click();
  const [table, printed] = [vi.spyOn(files, 'saveCheck').mockImplementation(() => {}), vi.spyOn(sheet, 'printNow').mockResolvedValue()];
  button('CSV로 저장').click();
  button('인쇄').click();
  await vi.waitFor(() => expect([table.mock.calls.length, printed.mock.calls.length]).toEqual([1, 1]));
  const page = printed.mock.calls[0]![0] as HTMLElement;
  expect([page.querySelectorAll('.ck-table tbody tr').length, page.textContent!.match(/☑/g)!.length, page.querySelectorAll('.ck-blank').length > 6, left(page)]).toEqual([12, 1, true, []]);
  const [a, b] = table.mock.calls[0]![1];
  expect([a!.length, b!.filter((r) => JSON.stringify(r[5]) === '{"file":"☑"}').length]).toEqual([13, 1]);
  const paper = [...box().querySelectorAll<HTMLInputElement>('label.opt input')].at(-1)!;
  paper.click();
  // 상자를 닫은 뒤에 기계의 범위를 넣으면 시트는 그 값으로 다시 본다. 줄을 고쳤으면 옛 답을 싣지 않는다
  const sheetText = async (): Promise<string> => (await doc.check!()).map((x) => x.textContent).join('\n');
  expect(await sheetText()).toContain('기계가 움직이는 범위를 넣지 않았습니다.');
  localStorage.setItem('opencad-nc.machines', JSON.stringify({ use: 'M', list: { M: { min: [-1, -1, -1], max: [0, 0, 0], origins: { G54: [0, 0, 0] } } } }));
  shop.book = null;
  expect(await sheetText()).toMatch(/기계의 이동 범위걸림 \d+곳/);
  const was = doc.nc;
  doc.nc = { ...was! };
  expect(await sheetText()).toBe('돌리기 전 확인\n이 프로그램을 확인한 뒤에 글이 바뀌었습니다. 「돌리기 전 확인」을 다시 여십시오.');
  doc.nc = was;
  expect([(paper.click(), doc.check)]).toEqual([undefined]);
});

it('선반과 하이덴하인: 앱이 보지 않는 것은 「이 프로그램에는 없음」이 아니다. 프로그램을 더하면 나란히 본다', async () => {
  show('turn.nc', TURN, null);
  await light();
  await cut();
  expect([answers()['날 길이와 나온 길이'], answers()['고정구에 닿음'], answers()['구멍마다의 공정'], answers()['공구가 소재에 닿음'], left(box())]).toEqual(['보지 않았음', '보지 않았음', '이 프로그램에는 없음', '일부는 보지 않았음', []]);
  show('tilt.h', TILT, null);
  await light();
  expect([answers()['다른 컨트롤러로 옮길 때'], box().textContent!.includes('파일이 적은 소재 50 × 50 × 20 mm'), box().textContent!.includes('작업 원점(프리셋)이')]).toEqual(['보지 않았음', true, true]);
  // 파일 고르기 창 대신 고른 것으로
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    const f = Object.assign(new File([MILL], 'part.nc'), { arrayBuffer: async () => new TextEncoder().encode(MILL).buffer });
    Object.defineProperty(this, 'files', { value: [f] });
    this.dispatchEvent(new Event('change'));
  });
  button('다른 프로그램 더하기…').click();
  click.mockRestore();
  const cells = (): string[][] => [...box().querySelectorAll('[aria-label="프로그램마다의 답"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));
  await vi.waitFor(() => expect(cells().find((r) => r[0] === '탭의 이송과 피치')).toEqual(['탭의 이송과 피치', '이 프로그램에는 없음', '걸림 1곳']));
  await cut();
  // 더한 프로그램의 소재는 절삭 범위에서 어림한 것이라 급속이 지나는 것이 없다고 하지 않는다
  await vi.waitFor(() => expect(cells().find((r) => r[0] === '공구가 소재에 닿음')![2]).not.toBe('걸린 것 없음'));
  expect(left(box())).toEqual([]);
});
