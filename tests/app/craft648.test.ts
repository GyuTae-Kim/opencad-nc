// @vitest-environment jsdom
/**
 * 648차: 가공 프로그램 짓기 상자의 도면 — DXF를 고르고, 단위를 묻고, 이은 윤곽을 권하고, 고른 윤곽으로 지은 글을 여는 것. 다른 도면을 열면 앞의 고른 것을 쓰지 않는 것, 네 언어.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { numbersIn, numbersText } from '../../src/app/craft-draw-ui';
import { startCraft } from '../../src/app/craft-ui';
import type { NcDoc } from '../../src/app/doc';
import * as kit from '../../src/app/kit-ui';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: { name: string; text: string; opts: NcOpenOptions }[] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const field = (label: string, k = -1): HTMLInputElement => (k < 0 ? box() : box().querySelectorAll<HTMLElement>('.cr-card')[k]!).querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, k = -1): void => {
  const el = field(label, k);
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const ready = (): Promise<unknown> => vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), { interval: 5 });
function start(): void {
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (name, data, opts) => void opened.push({ name, text: new TextDecoder().decode(data), opts }) });
}
const STOCK: [string, string][] = [['소재의 가로(X)', '100'], ['소재의 세로(Y)', '80'], ['소재 윗면의 높이', '0'], ['소재 바닥의 높이', '-20'], ['안전 높이', '50'], ['윗면에서 이만큼 위부터 이송으로', '2'], ['소재의 옆에서 뗄 거리', '3']];
/** 공구와 깊이의 칸들 */
const TOOL: [string, string][] = [['공구 번호', '1'], ['지름', '6'], ['회전수', '3000'], ['깎는 이송', '600'], ['내려가는 이송', '200'], ['옆에 남길 살', '0'], ['바닥에 남길 살', '0'], ['한 번에 내려가는 깊이', '4'], ['내려가는 각', '5']];
type Pair = (string | number)[];
const dxf = (ents: Pair, unit: number | null): string => [...(unit === null ? [] : [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, unit, 0, 'ENDSEC']), 0, 'SECTION', 2, 'ENTITIES', ...ents, 0, 'ENDSEC', 0, 'EOF'].join('\n');
const box4 = (layer: string, x: number, y: number, w: number, h: number): Pair => [0, 'LWPOLYLINE', 8, layer, 90, 4, 70, 1, 10, x, 20, y, 10, x + w, 20, y, 10, x + w, 20, y + h, 10, x, 20, y + h];
const ring = (x: number, y: number, r: number): Pair => [0, 'CIRCLE', 8, 'CUT', 10, x, 20, y, 40, r];
/** 80 × 60의 판, 안에 30 × 30의 포켓과 그 안의 섬, ⌀6의 구멍 둘 */
const PLATE: Pair = [...box4('CUT', 0, 0, 80, 60), ...box4('CUT', 10, 15, 30, 30), ...ring(25, 30, 4), ...ring(60, 15, 3), ...ring(60, 45, 3), ...box4('FRAME', -20, -20, 200, 150), 0, 'TEXT', 8, 'NOTE', 1, 'A'];
async function drop(text: string | Uint8Array, name = 'plate.dxf'): Promise<void> {
  [...box().querySelectorAll('button')].find((b) => /도면(\(DXF\))? 열기$/.test(b.textContent!))!.click();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes as BlobPart], name), { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(box().querySelector('.cr-sheet [aria-live]')!.textContent).toBe(''), { interval: 5 });
}
const rows = (): string[] => [...box().querySelectorAll('.cr-loops tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'));
/** 네 언어에서 한국어가 남는 글 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
beforeEach(() => {
  localStorage.clear();
  opened.length = 0;
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('도면을 고르면 윤곽을 번호와 권하는 가공으로 보이고, 읽지 않은 것을 센다. 레이어를 끄면 번호가 바뀌어도 고른 윤곽은 그대로다', async () => {
  start();
  put('컨트롤러', 'haas');
  for (const [k, v] of STOCK) put(k, v);
  await drop(dxf(PLATE, 4));
  expect([rows(), left(box())]).toEqual([['1|200 × 150|FRAME|가장 바깥|바깥 둘레', '2|80 × 60|CUT|1겹 안|포켓', '3|30 × 30|CUT|2겹 안|남길 섬', '4|⌀8|CUT|3겹 안|구멍이나 포켓', '5-6|⌀6|CUT|2겹 안|남길 섬'], []]);
  expect(box().querySelector('.cr-sheet')!.textContent).toContain('윤곽으로 읽지 않은 것: 글 1개');
  button('도면의 바깥 둘레').click();
  put('윤곽의 번호', '2', 0);
  // 도면의 틀을 그린 레이어를 끈다
  const frame = [...box().querySelectorAll<HTMLInputElement>('.cr-sheet input[type="checkbox"]')].find((x) => x.closest('label')!.textContent!.startsWith('FRAME'))!;
  frame.checked = false;
  frame.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(rows()).toEqual(['1|80 × 60|CUT|가장 바깥|바깥 둘레', '2|30 × 30|CUT|1겹 안|포켓', '3|⌀8|CUT|2겹 안|남길 섬', '4-5|⌀6|CUT|1겹 안|구멍이나 포켓']), { interval: 5 });
  expect(field('윤곽의 번호', 0).value).toBe('1');
  // 권하는 것: 포켓은 원이 아닌 안쪽 윤곽과 그 안의 섬, 구멍은 가장 많은 같은 원
  button('도면의 포켓').click();
  button('도면의 구멍').click();
  expect([field('윤곽의 번호', 1).value, field('남길 섬의 번호', 1).value, field('구멍의 번호', 2).value]).toEqual(['2', '3', '4 5']);
  for (const [k, v] of [...TOOL, ['바닥', '-20'], ['붙임살의 자리', '12.5 62.5']] as const) put(k, v, 0);
  put('붙임살의 폭', '4', 0);
  put('붙임살의 두께', '2', 0);
  for (const [k, v] of [...TOOL, ['바닥', '-6'], ['옆으로 먹는 폭', '3']] as const) put(k, v, 1);
  put('공구 번호', '2', 2);
  for (const [k, v] of [['지름', '5'], ['회전수', '2000'], ['내려가는 이송', '100'], ['구멍의 깊이(공구 끝)', '-22']] as const) put(k, v, 2);
  await vi.waitFor(() => expect(body()).toContain('바깥 둘레의 모양이'), { interval: 5 }).catch(() => {});
  // 80 × 60을 100 × 80의 가운데에
  button('모양을 소재의 가운데에').click();
  await vi.waitFor(() => expect(body()).toContain('공구가 들어가지 못해 살이 남는 데가 4곳 있습니다.'), { interval: 5 });
  expect([field('원점이 될 도면의 X').value, field('원점이 될 도면의 Y').value, left(box())]).toEqual(['-10', '-10', []]);
  put('공구가 들어가지 못하는 데가 있으면', 'go', 1);
  await ready();
  expect([[...box().querySelectorAll('.rs-body tbody tr')].map((r) => [...r.children].slice(1, 5).map((c) => c.textContent).join('|')), left(box())]).toEqual([['도면의 바깥 둘레|80 × 60|80 × 60|Z-20', '도면의 포켓|30 × 30|30 × 30|Z-6', '도면의 구멍|2 × ⌀5|2 × ⌀5|Z-22'], []]);
  expect(body()).toContain('3번 가공의 공구는 ⌀5인데 도면의 지름이 다른 구멍이 있습니다: 4(⌀6), 5(⌀6)');
  expect(body()).toContain('1번 가공은 붙임살 2곳을 두께 2(Z-20 ~ Z-18)로 남깁니다.');
  button('새 문서로 열기').click();
  const t = opened[0]!.text;
  expect([t.includes('X70. Y25.') || t.includes('X70. Y55.'), t.includes('(2 POCKET FROM DRAWING Z-6)')]).toEqual([true, true]);
  // 상자를 다시 열면 도면과 고른 것이 남아 있다
  start();
  await ready();
  expect([field('윤곽의 번호', 1).value, rows().length]).toEqual(['2', 4]);
  // 다른 도면이면 앞의 고른 것을 쓰지 않는다
  await drop(dxf(box4('CUT', 0, 0, 70, 50), 4), 'other.dxf');
  expect([body().includes('1번 가공: 이 도면에 없는 윤곽 1개'), button('새 문서로 열기').disabled, field('원점이 될 도면의 X').value, left(box())]).toEqual([true, true, '0', []]);
});

it('부품을 잘라 낸 뒤에 더 깎는 차례는 붉게 가장 먼저 말하고 짓기는 막지 않는다. 자르지 않는 것 · 끝에 자르는 것 · 붙임살을 둔 것에서는 말하지 않는다', async () => {
  start();
  put('컨트롤러', 'haas');
  for (const [k, v] of STOCK) put(k, v);
  await drop(dxf([...box4('CUT', 10, 10, 80, 60), ...box4('CUT', 20, 25, 30, 30), ...ring(70, 25, 3)], 4), 'order.dxf');
  button('도면의 바깥 둘레').click();
  button('도면의 포켓').click();
  button('도면의 구멍').click();
  for (const [k, v] of [...TOOL, ['바닥', '-20.5']] as const) put(k, v, 0);
  for (const [k, v] of [...TOOL, ['바닥', '-6'], ['옆으로 먹는 폭', '3'], ['공구가 들어가지 못하는 데가 있으면', 'go']] as const) put(k, v, 1);
  for (const [k, v] of [['공구 번호', '2'], ['지름', '6'], ['회전수', '2000'], ['내려가는 이송', '100'], ['구멍의 깊이(공구 끝)', '-22']] as const) put(k, v, 2);
  const names = (): string[] => [...box().querySelectorAll('.rs-body tbody tr')].map((r) => r.children[1]!.textContent!);
  /** 지은 것이 바뀐 뒤의 맨 앞 줄과 붉은 말들 */
  const told = async (sure: () => void): Promise<string[]> => {
    await vi.waitFor(() => { expect(button('새 문서로 열기').disabled).toBe(false); sure(); }, { interval: 5 });
    const red = [...box().querySelectorAll('.rs-body .ud-error')].map((x) => x.textContent!);
    if (red.length) expect(box().querySelector('.ud-error')!.nextElementSibling!.textContent).toBe('새 프로그램');
    return [...red, ...left(box())];
  };
  const says = (a: number, b: string, tab: boolean): string => `${a}번 가공이 부품을 잘라 낸 뒤에 ${b}번 가공이 더 깎습니다. 떨어진 부품은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기${tab ? '거나 붙임살을 두' : ''}십시오.`;
  // 둘레를 먼저 자르고 포켓과 구멍
  expect(await told(() => expect(names()).toEqual(['도면의 바깥 둘레', '도면의 포켓', '도면의 구멍']))).toEqual([says(1, '2 · 3', true)]);
  // 붙임살을 두면 말하지 않고, 남는 살의 두께를 소재의 바닥에서 잰다
  put('붙임살의 자리', '12.5 62.5', 0);
  put('붙임살의 폭', '4', 0);
  put('붙임살의 두께', '0.5', 0);
  expect(await told(() => expect(body()).toContain('1번 가공은 붙임살 2곳을 두께 0.5(Z-20 ~ Z-19.5)로 남깁니다.'))).toEqual([]);
  // 소재 안에서 멈추는 둘레
  put('붙임살의 자리', '', 0);
  put('바닥', '-19', 0);
  expect(await told(() => expect(body()).toContain('Z-19'))).toEqual([]);
  // 바깥을 모두 걷어 내며 끝까지: 붙임살은 권하지 않는다
  put('바닥', '-20', 0);
  put('걷어 내는 폭', 'whole', 0);
  put('옆으로 먹는 폭', '3', 0);
  expect(await told(() => expect(body()).toContain('1번 가공은 부품을 소재에서 잘라 냅니다.'))).toEqual([says(1, '2 · 3', false)]);
  // 구멍과 포켓 뒤로 옮기면 잘라 낸다고만 말한다
  for (const at of [0, 1]) box().querySelectorAll<HTMLElement>('.cr-card')[at]!.querySelector<HTMLElement>('.cr-down')!.click();
  expect(await told(() => expect(body()).toContain('3번 가공은 부품을 소재에서 잘라 냅니다.'))).toEqual([]);
});

it('도면의 단위가 없거나 새 프로그램과 다르면 묻고, 고르기 전에는 짓지 않는다', async () => {
  start();
  put('컨트롤러', 'fanuc');
  for (const [k, v] of STOCK) put(k, v);
  await drop(dxf(box4('0', 0, 0, 2, 1), 1), 'inch.dxf');
  const sheet = (): string => box().querySelector('.cr-sheet')!.textContent!;
  expect([sheet().includes('도면에는 단위가 inch(으)로 적혀 있고, 새 프로그램은 mm입니다.'), rows()]).toEqual([true, []]);
  button('도면의 바깥 둘레').click();
  expect([/1번 가공: 도면의 단위/.test(body()), left(box())]).toEqual([true, []]);
  put('도면의 1은 얼마인가', 'inch');
  await vi.waitFor(() => expect(rows()).toEqual(['1|50.8 × 25.4|0|가장 바깥|바깥 둘레']), { interval: 5 });
  // 수를 그대로 mm로 볼 수도 있다
  put('도면의 1은 얼마인가', 'mm');
  await vi.waitFor(() => expect(rows()).toEqual(['1|2 × 1|0|가장 바깥|바깥 둘레']), { interval: 5 });
  await drop(dxf(box4('0', 0, 0, 50, 30), null), 'bare.dxf');
  expect([sheet().includes('도면에 단위가 적혀 있지 않습니다.'), field('도면의 1은 얼마인가').value, left(box())]).toEqual([true, '', []]);
});

it('읽지 못하는 파일과 벌어진 선은 무엇이 어디서 그런지 말한다', async () => {
  start();
  await drop('AutoCAD Binary DXF\r\n', 'b.dxf');
  expect([box().querySelector('.cr-sheet .ud-error')!.textContent, left(box())]).toEqual(['이진 DXF는 읽지 않습니다. CAD에서 글로 된 DXF(ASCII)로 저장해 고르십시오.', []]);
  const line = (a: number, b: number, c: number, d: number): Pair => [0, 'LINE', 8, '0', 10, a, 20, b, 11, c, 21, d];
  await drop(dxf([...line(0, 0, 10, 0), ...line(10, 0, 10, 5), ...line(10, 5, 0, 0.5)], 4), 'gap.dxf');
  const text = box().querySelector('.cr-sheet')!.textContent!;
  expect([text.includes('닫힌 윤곽이 없습니다.'), text.includes('끝이 벌어져 닫히지 않은 선은 윤곽으로 쓰지 않습니다: X0 Y0 (가장 가까운 다른 끝까지 0.5)'), left(box())]).toEqual([true, true, []]);
});

it('번호의 글: 이어진 것은 줄이고, 사람이 적은 것은 넘치거나 뜻이 없는 것을 버린다', () => {
  expect([numbersText([5, 1, 3, 4, 9, 8]), numbersIn('1, 3-5 8~9;12 x', 10), numbersText([]), numbersIn('', 5)]).toEqual(['1 3-5 8 9', [1, 3, 4, 5, 8, 9], '', []]);
});

it('포켓의 귀에 살이 남으면 이어 깎는 단추가 나오고, 누르면 새 문서에 도면의 윤곽과 높이를 적어 「남은 살 깎기」를 연다(650차). 열지 못했으면 적지 않는다', async () => {
  const rest = vi.spyOn(kit, 'openRest').mockImplementation(() => {});
  let now: NcDoc | null = null;
  let opens = false;
  const begin = async (): Promise<void> => {
    document.body.innerHTML = '<div id="app"><main></main></div>';
    startCraft({ get doc() { return now; }, openBuffer: async (name, data, opts) => {
      if (opens) now = { name, nc: parseForView(name, new Uint8Array(data), opts as never).nc } as NcDoc;
      return opens;
    } });
    put('컨트롤러', 'haas');
    for (const [k, v] of STOCK) put(k, v);
    await drop(dxf(box4('CUT', 10, 15, 30, 30), 4));
    button('도면의 포켓').click();
    put('윤곽의 번호', '1', 0);
    for (const [k, v] of [...TOOL, ['바닥', '-5'], ['옆으로 먹는 폭', '3'], ['공구가 들어가지 못하는 데가 있으면', 'go']] as const) put(k, v, 0);
    await ready();
  };
  await begin();
  expect([body().includes('공구가 들어가지 못한 귀와 좁은 목이 남은 가공의 번호: 1. 새 문서를 열고'), left(box())]).toEqual([true, []]);
  button('남은 귀를 작은 공구로 이어 깎기').click();
  await new Promise((r) => setTimeout(r, 0));
  expect([now, rest.mock.calls.length]).toEqual([null, 0]);
  opens = true;
  localStorage.clear();
  await begin();
  button('남은 귀를 작은 공구로 이어 깎기').click();
  await vi.waitFor(() => expect(rest).toHaveBeenCalledTimes(1), { interval: 5 });
  const d = rest.mock.calls[0]![1];
  const by = d.drawnBy!;
  expect([d === now, by.nc === d.nc, by.top, by.safe, by.rims.length, by.rims.map((q) => [q.e.ax, q.e.ay].join(' ')).sort(), new Set(by.rims.map((q) => `${q.side} ${q.floor} ${q.r} ${q.leave}`)).size, by.rims[0]!.floor]).toEqual([true, true, 0, 50, 4, ['10 15', '10 45', '40 15', '40 45'], 1, -5]);
  rest.mockRestore();
});
