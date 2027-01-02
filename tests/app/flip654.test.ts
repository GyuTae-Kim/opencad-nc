// @vitest-environment jsdom
/**
 * 654차: 가공 짓기 상자의 「뒤집어 두 번 물려」(밀링) — 뒤집는 쪽과 영점과 바이스를 사람이 넣고, 앞에서 본 도면 그대로 고른 뒷면의 것을 앱이 뒤집어 둘째 글을 짓는 것. 물림마다의 세팅, 맞지 않을 때의 까닭, 저장하고 여는 글.
 * 셈은 tests/flip654.test.ts에 있다.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { flipAlarms, flipFigure, flipHead, flipLines, flipNotes } from '../../src/app/craft-flip-ui';
import { startCraft } from '../../src/app/craft-ui';
import { createDoc } from '../../src/app/doc';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import { planFlip } from '../../src/craft-flip';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: [string, string][] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const group = (name: string, root: HTMLElement = box()): HTMLElement => [...root.querySelectorAll<HTMLElement>('[role="group"]')].find((e) => e.getAttribute('aria-label') === name)!;
const field = (label: string, root: HTMLElement): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, root: HTMLElement = box()): void => {
  const el = field(label, root);
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string, root: HTMLElement = box()): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const SOON = { interval: 5, timeout: 10_000 };
const says = (t: string): Promise<void> => vi.waitFor(() => expect(body()).toContain(t), SOON);
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
type Pair = (string | number)[];
const rect = (x: number, y: number, w: number, h: number, type = ''): Pair => [0, 'LWPOLYLINE', 8, 'CUT', ...(type ? [6, type] : []), 90, 4, 70, 1, 10, x, 20, y, 10, x + w, 20, y, 10, x + w, 20, y + h, 10, x, 20, y + h];
const ring = (x: number, y: number, d: number, type = ''): Pair => [0, 'CIRCLE', 8, 'CUT', ...(type ? [6, type] : []), 10, x, 20, y, 40, d / 2];
/** 100 × 60의 판. 왼쪽 앞에 ⌀9 관통과 뒷면의 ⌀15 자리, 오른쪽 뒤에 뒷면의 포켓 30 × 20(숨은선) */
const DXF = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', ...rect(0, 0, 100, 60), ...ring(20, 15, 9), ...ring(20, 15, 15, 'HIDDEN'), ...rect(60, 30, 30, 20, 'HIDDEN'), 0, 'TEXT', 8, 'DIM', 10, 110, 20, 40, 40, 3, 1, "%%c9 THRU C'BORE %%c15 DP 5 FAR SIDE", 0, 'LINE', 8, 'DIM', 10, 108, 20, 41.5, 11, 26.5, 21, 18.75, 0, 'ENDSEC', 0, 'EOF'].join('\n');
const tool = (call: string, dia: number) => ({ call, dia, spin: 2000, feed: 600, plunge: 200 });
const face = (floor: number) => ({ kind: 'face', ...tool('1', 40), floor, down: 2, side: 30, under: 0, way: 'zig' });
const flip = { axis: 'y', zx: '1', zy: '-1', on: 'stock', level: 'rest', thick: 18, safe: 60, way1: 'y', grip1: 8, under1: 20, way2: 'y', grip2: 8, under2: 20 };

beforeAll(async () => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'fanuc', wcs: 'G54', mm: { x: 100, y: 60, top: 0, bottom: -20, safe: 50, gap: 2, clear: 5, origin: 'corner', parts: [face(-1)] } }));
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (name, data) => void opened.push([name, new TextDecoder().decode(data)]) });
  button('도면(DXF) 열기').click();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bytes = new TextEncoder().encode(DXF);
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'plate.dxf'), { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(box().querySelectorAll('.cr-loops tbody tr').length).toBeGreaterThan(0), SOON);
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('두 번 물리기를 고르면 뒤집는 쪽 · 영점 · 완성 두께 · 바이스가 비었다고 말한다. 도면에서는 뒷면의 구멍만 둘째 물림에 권한다', () => {
  put('물리는 횟수', 'two');
  expect(document.activeElement).toBe(field('물리는 횟수', box()));
  expect(body()).toContain('뒤집기와 둘째 물림: 뒤집는 쪽, X0의 자리, Y0의 자리, Z0의 자리, 완성 두께, 둘째 물림의 안전 높이, 첫 물림에서 무는 데, 첫 물림에서 받침부터 조의 윗면까지');
  expect([button('새 문서로 열기').hidden, group('둘째 물림').querySelectorAll('.cr-card').length]).toEqual([true, 0]);
  button('도면의 구멍 묶음', group('첫 물림')).click();
  button('도면의 구멍 묶음', group('둘째 물림')).click();
  const of = (deck: string, ...l: string[]): string[] => l.map((t) => field(t, group('1번 묶음', group(deck)))?.value);
  // 앞: ⌀9를 뚫고 자리는 파지 않는다. 뒤: 뚫려 있는 ⌀9에 ⌀15의 자리만
  expect([of('첫 물림', '종류', '구멍의 끝', '드릴의 지름', '카운터보어'), of('둘째 물림', '구멍을 내는 물림', '나 있는 구멍의 지름', '카운터보어', '카운터보어의 지름', '카운터보어의 깊이')]).toEqual([['drill', 'thru', '9', 'far'], ['made', '9', 'here', '15', '5']]);
  expect(untold()).toEqual([]);
});
it('656차: 숨은선의 닫힌 윤곽은 모아 보이기만 하고, 골라야 둘째 물림의 포켓이 된다. 앞면의 가공에는 권하지 않는다', () => {
  const lined = group('도면의 숨은선');
  const tick = (k: number): HTMLInputElement => lined.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[k]!;
  const give = (): HTMLButtonElement => button('고른 윤곽을 둘째 물림의 포켓으로', lined);
  // 큰 것부터: 포켓 30 × 20과 자리 ⌀15
  expect([[...lined.querySelectorAll('li b')].map((b) => b.textContent), give().disabled, group('둘째 물림').querySelectorAll('.cr-card').length]).toEqual([['2: 30 × 20', '3: ⌀15'], true, 1]);
  tick(0).click();
  expect(give().disabled).toBe(false);
  give().click();
  const made = group('2번 가공: 도면의 포켓', group('둘째 물림'));
  expect([field('윤곽의 번호', made).value, field('남길 섬의 번호', made).value, made.contains(document.activeElement), tick(0).disabled, lined.textContent!.includes('이미 둘째 물림의 포켓에 넣었습니다.'), untold()]).toEqual(['2', '', true, true, true, []]);
  button('빼기', made).click();
  // 손으로 더한 둘째 물림의 포켓과 앞면의 포켓에는 저절로 들어가지 않는다
  for (const deck of ['둘째 물림', '첫 물림']) {
    button('도면의 포켓', group(deck)).click();
    const card = [...group(deck).querySelectorAll<HTMLElement>('[role="group"]')].find((e) => e.getAttribute('aria-label')!.endsWith('도면의 포켓'))!;
    expect(field('윤곽의 번호', card).value).toBe('');
    button('빼기', card).click();
  }
});

it('뒤에서 깎을 것은 앞에서 본 도면 그대로 고르고, 둘째 글은 뒤집힌 자리로 나온다. 세팅은 어느 쪽으로 넘겨 어디에 영점을 잡는지 말한다', async () => {
  const a = group('첫 물림');
  const b = group('둘째 물림');
  for (const [k, x] of [['구멍의 윗면 Z', '-1'], ['관통이면 온 지름이 바닥을 지나 더 나갈 거리', '1']] as const) put(k, x, a);
  put('구멍의 윗면 Z', '18', b);
  for (const root of [a, b]) group('1번 묶음', root).querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  for (const [k, x] of [['공구 번호', '2'], ['끝의 각', '118'], ['회전수', '1000'], ['내려가는 이송', '100']] as const) put(k, x, group('⌀9', a));
  for (const [k, x] of [['공구 번호', '3'], ['공구의 지름', '15'], ['회전수', '800'], ['내려가는 이송', '60']] as const) put(k, x, group('⌀15', b));
  // 나머지는 간직한 값으로: 윗면 깎기와, 뒷면의 포켓(도면의 윤곽)
  const store = JSON.parse(localStorage.getItem('opencad-nc.craft')!);
  button('도면의 포켓', b).click();
  const pocket = group('2번 가공: 도면의 포켓', b);
  put('윤곽의 번호', '2', pocket);
  for (const [k, x] of [['공구 번호', '4'], ['지름', '8'], ['회전수', '3000'], ['깎는 이송', '500'], ['내려가는 이송', '150'], ['바닥', '12'], ['한 번에 내려가는 깊이', '3'], ['옆으로 먹는 폭', '4'], ['옆에 남길 살', '0'], ['바닥에 남길 살', '0'], ['내려가는 각', '5']] as const) put(k, x, group('2번 가공: 도면의 포켓', b));
  put('공구가 들어가지 못하는 데가 있으면', 'go', group('2번 가공: 도면의 포켓', b));
  const card = group('뒤집기와 둘째 물림');
  const labels: Record<string, string> = { axis: '뒤집는 쪽', zx: 'X0의 자리', zy: 'Y0의 자리', level: 'Z0의 자리', thick: '완성 두께', safe: '둘째 물림의 안전 높이', way1: '첫 물림에서 무는 데', way2: '둘째 물림에서 무는 데', grip1: '첫 물림에서 받침부터 조의 윗면까지', grip2: '둘째 물림에서 받침부터 조의 윗면까지', under1: '첫 물림에서 받침 밑에 비어 있는 높이', under2: '둘째 물림에서 받침 밑에 비어 있는 높이' };
  for (const [k, t] of Object.entries(labels)) put(t, String(flip[k as 'axis']), card);
  expect(store.mm.twice).toBe(true);
  // 뒷면에 아직 살이 1 남았다: 윗면 깎기가 없으면 어느 높이까지인지 말한다
  await says('둘째 물림: 뒷면에 살이 1 남아 있습니다. 둘째 물림에 「윗면 깎기」를 더하고 남길 높이를 Z18(으)로 넣으십시오.');
  button('윗면 깎기', b).click();
  for (const [k, x] of [['공구 번호', '1'], ['지름', '40'], ['회전수', '2000'], ['깎는 이송', '600'], ['내려가는 이송', '200'], ['남길 높이', '18'], ['한 번에 내려가는 깊이', '2'], ['옆으로 먹는 폭', '30'], ['바닥에 남길 살', '0']] as const) put(k, x, group('3번 가공: 윗면 깎기', b));
  for (const k of [3, 2]) button('위로', group(`${k}번 가공: 윗면 깎기`, b)).click();
  await vi.waitFor(() => expect(box().querySelector('[role="status"]')!.textContent).toBe('두 글을 다시 읽어 이어 깎아 보니 앞뒤가 모두 넣은 모양과 같습니다.'), SOON);
  for (const t of ['부품을 Y 둘레로 넘깁니다. 앞은 그대로 앞이고, 왼쪽에 있던 옆이 오른쪽으로 갑니다.', 'X0: 넘긴 뒤 소재의 오른쪽 옆 — 첫 물림에서 X0 자리', 'Z0: 받침의 윗면 — 받침의 윗면은 Z0, 완성된 뒷면은 Z18, 깎기 전의 뒷면은 Z19입니다.', '조에 마주 닿는 곧은 길이는 100, 닿는 높이는 가장 낮은 데가 8입니다.']) expect(body()).toContain(t);
  // 뒤 포켓의 바닥(둘째의 Z12)에서 받침에 닿은 윗면까지가 가장 얇다: 어느 가공의 어느 면까지인지와 재지 않은 것
  expect(/앞뒤 사이의 바닥과.*?입니다\. .*?입니다\./.exec(body())![0]).toBe('앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 12입니다. 둘째 물림 3번 가공의 바닥에서 첫 물림의 다 깎은 윗면까지이고, 자리는 첫 물림의 X75 Y40입니다.');
  expect(body()).toContain('한 물림 안의 벽과 소재의 옆까지의 벽, 모따기한 모서리는 재지 않았습니다.');
  expect(body()).toContain('둘째 물림의 글을 새 문서로 열면 깎기 탭은 깎지 않은 소재에서 시작합니다. 첫 물림에서 깎은 데도 살로 보입니다.');
  // 첫 물림의 X0과 같은 옆에서 잡았으니 소재 크기의 오차는 말하지 않는다
  expect(body()).not.toContain('앞뒤가 어긋납니다.');
  expect(untold()).toEqual([]);
  button('둘째 물림의 글을 새 문서로 열기').click();
  const [name, text] = opened[0]!;
  const lines = text.split('\r\n');
  // 앞에서 본 (20, 15)는 넘긴 뒤 (−20, 15), 포켓 60 ~ 90은 −90 ~ −60. 자리의 바닥은 18 − 5
  expect([name, lines.includes('G98 G81 X-20. Y15. Z13. R20. F60.'), lines.filter((l) => /^\((?:SETUP|X0|Z0|STOCK)/.test(l))]).toEqual(['craft-2.nc', true, ['(STOCK X-100 Y0 Z0 TO X0 Y60 Z19)', '(SETUP 2 OF 2 TURNED OVER ABOUT Y)', '(X0 RIGHT Y0 FRONT OF STOCK AS TURNED)', '(Z0 ON THE SUPPORT)']]);
  const xs = lines.slice(lines.findIndex((l) => l.includes('POCKET FROM DRAWING'))).flatMap((l) => (/^G1 .*X(-[\d.]+)/.exec(l) ? [Number(/X(-[\d.]+)/.exec(l)![1])] : []));
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([-86, -64]);
  // 그 글을 연 깎기 탭은 앞에서 깎은 데를 모른다고 말한다. 첫 물림의 글에는 없다
  const tab = (t: string): string => {
    const d = createDoc(name, t.length, parseForView(name, new TextEncoder().encode(t)));
    const quiet = (): void => {};
    const sim = new SimView({ viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet } as unknown as SimHost);
    const el = document.createElement('div');
    sim.renderTab(el, d);
    return el.textContent!;
  };
  const note = '이 탭은 깎지 않은 소재에서 시작하므로, 첫 물림에서 깎은 데도 살로 보입니다.';
  expect([tab(text).includes(note), tab(text.replace('SETUP 2 OF 2 TURNED OVER ABOUT Y', flipHead({ zero: [1, -1], axis: 'y', on: 'stock', level: 'rest' } as never, 'corner')[1][0]!)).includes(note)]).toEqual([true, false]);
});

it('영점을 반대쪽 옆에서 잡으면 소재 크기의 오차를, 조가 포켓을 막으면 까닭을 말한다', async () => {
  startCraft({ openBuffer: () => undefined });
  const card = (): HTMLElement => group('뒤집기와 둘째 물림');
  await says('부품의 100%가 받침에 닿습니다.');
  put('X0의 자리', '-1', card());
  await says('첫 물림의 X0과 반대쪽 옆에서 X0을 잡습니다. 소재의 가로가 100와(과) 다르면 그 차이만큼 앞뒤가 어긋납니다.');
  await says('X0: 넘긴 뒤 소재의 왼쪽 옆 — 첫 물림에서 X100 자리');
  put('첫 물림에서 받침 밑에 비어 있는 높이', '3', card());
  await says('첫 물림 2번 가공: 1번 묶음: 공구의 끝이 소재의 바닥보다 3.704 아래로 나가 받침(3 아래)에 닿습니다.');
  put('첫 물림에서 받침 밑에 비어 있는 높이', '20', card());
  put('완성 두께', '19.5', card());
  await says('둘째 물림: 완성 두께(19.5)가 첫 물림 뒤에 남는 두께(19)보다 두껍습니다.');
  expect(untold()).toEqual([]);
});

it('뒷면에 걷을 살이 없으면 「아직 살 속에 있다」고 하지 않고, 소재 두께의 오차를 말한다', () => {
  const first = { stock: { x: 100, y: 60, top: 0, bottom: -20 }, origin: 'corner' as const, safe: 50, gap: 2, clear: 5, parts: [] };
  const none = { way: 'none' as const, grip: 0, under: 0 };
  const of = (thick: number): string => {
    const g = planFlip({ first, axis: 'x', zero: [-1, 1], on: 'stock', level: 'done', thick, safe: 50, hold: { 1: none, 2: none } });
    if (!g.ok) throw new Error(JSON.stringify(g.whys));
    const facts = { jaw: 0, over: null, below: 0, cut: false, long: 0, high: 0 } as never;
    return flipLines({ plan: g.plan, one: first, two: first, hold: { 1: facts, 2: facts }, clamps: { 1: 0, 2: 0 }, len: String })[2].map((l) => l.join('')).join('\n');
  };
  // 그림에는 도면에서 고른 구멍만이 아니라 볼트 원의 구멍도 그린다
  const g = planFlip({ first, axis: 'x', zero: [-1, 1], on: 'stock', level: 'done', thick: 20, safe: 50, hold: { 1: none, 2: none } });
  const bolt = { kind: 'bolt', tool: { call: '1', h: null, dia: 5, spin: 1, feed: 1, plunge: 1 }, x: 50, y: 30, w: 30, n: 4, start: 0 } as never;
  const rings = (parts: never[]): number => (g.ok ? flipFigure(g.plan, { ...first, parts }, first).querySelector('.cr-line')!.getAttribute('d')!.split('M').length : 0);
  expect(rings([bolt]) - rings([])).toBe(4);
  expect([of(20), of(19)].map((t) => [t.includes('아직 살 속에 있습니다'), t.includes('물린 부품의 높이가 20인지 재십시오')])).toEqual([[false, true], [true, false]]);
});

it('가장 얇은 살은 어느 가공과 어느 면 사이인지 말하고, 뒷면을 걷으면 뚫리는 것도 말한다. 네 언어에 다 있다', () => {
  const no = (setup: 1 | 2, k: number): string => `${setup}${k}`;
  const of = (q: object): string => flipNotes({ spots: 9, off: 0, meets: [], pieces: 1, seat: 1, thin: [{ t: 7, one: 2, two: 3, wall: false, x: 30, y: 20, ...q }] }, String, no)[2]!.split('. ')[1]!;
  const all = [of({ two: -1 }), of({ one: -1 }), of({ wall: true }), of({})];
  expect(all).toEqual([
    '첫 물림 12번 가공의 바닥에서 완성된 뒷면까지이고, 자리는 첫 물림의 X30 Y20입니다.',
    '둘째 물림 23번 가공의 바닥에서 첫 물림의 다 깎은 윗면까지이고, 자리는 첫 물림의 X30 Y20입니다.',
    '첫 물림 12번과 둘째 물림 23번 가공 사이의 벽이고, 자리는 첫 물림의 X30 Y20입니다.',
    '첫 물림 12번과 둘째 물림 23번 가공의 바닥 사이이고, 자리는 첫 물림의 X30 Y20입니다.',
  ]);
  const red = flipAlarms({ spots: 9, off: 0, meets: [{ one: 1, two: -1, x: 5, y: 6 }], pieces: 1, seat: 1, thin: [] }, String, no);
  expect(red).toEqual(['첫 물림 11번 가공이 깎은 데는 뒷면을 걷고 나면 뚫립니다(첫 물림의 X5 Y6). 도면이 그런지 확인하십시오.']);
  const texts = [...red, ...flipNotes({ spots: 9, off: 0, meets: [], pieces: 1, seat: 1, thin: [{ t: 7, one: 2, two: -1, wall: false, x: 30, y: 20 }] }, String, no)];
  expect(texts.flatMap((t) => ['en', 'de', 'ja', 'zh-CN'].filter((l) => /[가-힣]/.test(translate(t, l, true))))).toEqual([]);
});
