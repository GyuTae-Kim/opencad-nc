// @vitest-environment jsdom
/**
 * 661차: 가공 짓기 상자의 3D 모형 — 모형을 열어 단위와 자리를 정하고 황삭을 지어 확인까지, 비운 값과 지을 수 없는 모형의 말, 일감에 담기는 모형.
 * 셈은 tests/solid661.test.ts에, 무작위 모형의 견줌은 README의 661차 문단에 있다.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCraft } from '../../src/app/craft-ui';
import { parseForView } from '../../src/app/payload';
import { solidJob, type SolidReply, type SolidRequest } from '../../src/craft-solid-job';
import { block, prism, stl } from '../solids';

/** 읽기 워커와 모형 워커를 그 자리에서 돌린다 */
class Here {
  onmessage: ((e: MessageEvent) => void) | null = null;
  private readonly job = solidJob((m: SolidReply) => void queueMicrotask(() => this.onmessage?.({ data: m } as never)));
  constructor(_: URL, private readonly o?: { name?: string }) {}
  postMessage(m: never): void {
    if (this.o?.name === 'opencad-nc-solid') return void this.job((m as SolidRequest | null) && { ...(m as SolidRequest), ...((m as { file?: unknown }).file ? { file: file.slice(0) } : {}) } as SolidRequest);
    const { id, name, bytes, nc } = m as { id: number; name: string; bytes: ArrayBuffer; nc: never };
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
/** 지금 열 파일(jsdom의 Blob은 바이트를 돌려주지 않는다) */
let file = new ArrayBuffer(0);
const opened: string[] = [];
const host = { openBuffer: (_: string, data: ArrayBuffer) => void opened.push(new TextDecoder().decode(data)) };
const box = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('.ud-box')].at(-1)!;
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const put = (el: Element, v: string): void => {
  (el as HTMLInputElement).value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const pick = (label: string, v: string): void => put(box().querySelector(`select[aria-label="${label}"]`)!, v);
const key = (id: string, k: string): HTMLInputElement => box().querySelector<HTMLInputElement>(`[data-in="${id}"] input[data-key="${k}"]`)!;
const SOON = { interval: 5, timeout: 10_000 };
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const ready = (): Promise<unknown> => vi.waitFor(() => expect([button('새 문서로 열기').disabled, button('새 문서로 열기').disabled && [...box().querySelectorAll('p.hint')].map((e) => e.textContent).join('|') + body()]).toEqual([false, false]), SOON);
const give = (name: string, bytes: ArrayBuffer): void => {
  file = bytes;
  [...box().querySelectorAll('button')].find((b) => b.matches('.cr-open') && /모형/.test(b.textContent!))!.click();
  const input = [...document.querySelectorAll<HTMLInputElement>('input[type=file]')].at(-1)!;
  Object.defineProperty(input, 'files', { value: [{ name, size: bytes.byteLength, arrayBuffer: () => Promise.resolve(bytes.slice(0)) }] });
  input.dispatchEvent(new Event('change'));
};
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) for (const a of ['aria-label', 'placeholder']) out.push(x.getAttribute(a) ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((c) => (/[가-힣]/.test(translate(x, c, true)) ? [`${c}: ${x}`] : [])));
};
/** 40 × 8 × 12의 가는 판 위에 기운 윗면(높이 8 → 12). 깎아 보는 격자의 칸 수를 줄이려고 가늘다 */
const part = [...block(0, 0, 0, 40, 8, 4), ...prism([[10, 3], [34, 3], [34, 12], [10, 8]], 2, 6)];
const solid = { id: 3, kind: 'solid', solid: { call: '4', dia: 8, nose: 0, spin: 3000, feed: 800, plunge: 200, floor: -12, down: 4, side: 5, leave: 0.3, under: 0.2 } };
const rough = { ...solid, solid: { ...solid.solid, angle: 5 } };
const begin = (parts: object[], more: object = {}): void => {
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'fanuc', wcs: 'G54', mm: { x: 44, y: 10, top: 0, bottom: -14, safe: 20, gap: 1, clear: 2, origin: 'corner', parts, ...more } }));
  startCraft(host as never);
};

beforeAll(() => {
  vi.stubGlobal('Worker', Here);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"><main></main></div>';
  begin([solid]);
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('모형과 단위와 자리를 비우면 무엇이 비었는지 말하고, 다 넣으면 모형을 피해 지은 글을 낸다. 모형보다 작은 소재와 두 번 물리는 일감에는 짓지 않는다', async () => {
  expect(body()).toContain('1번 가공: 3D 모형, 내려가는 각');
  expect(box().querySelector('.cr-card')!.textContent).toContain('둥근 면과 기운 벽에 남는 계단은 「3D 모형의 다듬기」를 뒤에 더해 깎습니다.');
  put(key('#3', 'angle'), '5');
  give('part.stl', stl(part));
  await vi.waitFor(() => expect(body()).toContain('1번 가공: 모형의 단위, 모형의 왼쪽 앞 귀의 X, 모형의 왼쪽 앞 귀의 Y, 모형의 가장 높은 데의 Z'), SOON);
  expect(box().textContent).toContain('모형의 크기(파일의 수): 40 × 8 × 12');
  pick('모형의 1은 얼마인가', 'mm');
  put(key('model', 'z'), '0');
  button('모형을 소재의 가운데에').click();
  await ready();
  expect([key('model', 'x').value, key('model', 'y').value, box().textContent!.includes('모형의 크기: 40 × 8 × 12 mm')]).toEqual(['2', '1', true]);
  const said = body();
  expect(['3D 모형의 황삭40 × 8 × 12', '1번 가공은 모형의 벽에 0.3, 바닥에 0.2을(를) 남깁니다.', '공구가 들어가지 못해 층의 계단보다 두껍게 남는 데는 없습니다.'].filter((t) => !said.includes(t))).toEqual([]);
  expect(untold()).toEqual([]);
  // 판은 평평한 높이(−8 + 0.2)에 층이 하나 있다
  button('새 문서로 열기').click();
  await vi.waitFor(() => expect(opened.length).toBe(1), SOON);
  expect([opened[0]!.includes('(LEAVES 0.3 ON WALLS AND 0.2 ON FLOORS - FINISH WITH ANOTHER PROGRAM)'), opened[0]!.includes('Z-7.8 '), /Z-1[2-9]\./.test(opened[0]!)]).toEqual([true, true, true]);
  // 간직한 값으로 다시 연 상자: 모형은 창이 열려 있는 동안 남는다. 인치로 읽으면 25.4배라 소재 밖으로 나가고, 다른 가공은 윗면 깎기만 함께 넣는다
  const placed = { key: `part.stl ${84 + 50 * part.length}`, unit: 'inch', up: 0, spin: 0, part: null, x: 2, y: 1, z: 0 };
  begin([rough, { id: 4, kind: 'bolt', call: '5', dia: 3, spin: 1000, plunge: 100, x: 20, y: 5, w: 4, n: 2, start: 0, floor: -5, cycle: 'drill' }], { model: placed });
  await vi.waitFor(() => expect(body()).toContain('모형이 소재의 오른쪽으로 974 나갑니다.'), SOON);
  expect([button('새 문서로 열기').disabled, ...['모형이 소재의 바닥 아래로 290.8 나갑니다.', '2번 가공: 3D 모형을 깎는 글에는 황삭 하나와 다듬기, 윗면 깎기만 함께 넣을 수 있습니다.'].map((t) => body().includes(t)), untold()]).toEqual([true, true, true, []]);
  button('닫기').click();
  begin([rough], { model: { ...placed, unit: 'mm' }, twice: true });
  await vi.waitFor(() => expect(body()).toContain('두 번 물리는 일감에서는 3D 모형으로 아직 짓지 않습니다'), SOON);
});

it('면이 하나 빠진 모형과 깨진 세모가 있는 모형으로는 짓지 않고, 다른 모형을 열면 앞의 단위와 자리를 비운다', async () => {
  button('닫기').click();
  begin([rough]);
  give('open.stl', stl(part.slice(1)));
  await vi.waitFor(() => expect(body()).toContain('모형의 단위'), SOON);
  expect([key('model', 'x').value, box().querySelector<HTMLSelectElement>('select[aria-label="모형의 1은 얼마인가"]')!.value]).toEqual(['', '']);
  pick('모형의 1은 얼마인가', 'mm');
  for (const [k, v] of Object.entries({ x: '2', y: '2', z: '0' })) put(key('model', k), v);
  await vi.waitFor(() => expect(body()).toContain('모형의 면이 닫혀 있지 않아 짓지 않습니다.'), SOON);
  expect([button('새 문서로 열기').disabled, untold()]).toEqual([true, []]);
  give('bad.stl', stl([...part, [[NaN, 0, 0], [1, 0, 0], [0, 1, 0]]]));
  await vi.waitFor(() => expect(box().textContent).toContain('모형에 읽지 못한 삼각형이 1개 있어 짓지 않습니다.'), SOON);
});
