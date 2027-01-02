// @vitest-environment jsdom
/**
 * 662차: 가공 짓기 상자의 3D 모형의 다듬기 — 비운 값과 함께 넣을 수 없는 값의 말, 황삭과 한 글로 지어 확인까지, 황삭을 따로 한 글, 방향을 바꿔 더한 다듬기, 네 언어.
 * 셈은 tests/scan662.test.ts에, 무작위 모형의 견줌은 README의 662차 문단에 있다.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { holdModel } from '../../src/app/craft-solid-held';
import { startCraft } from '../../src/app/craft-ui';
import { parseForView } from '../../src/app/payload';
import { solidJob, type SolidReply, type SolidRequest } from '../../src/craft-solid-job';
import { block, prism, stl } from '../solids';

/** 20 × 8 × 8의 판 위에 기운 윗면(높이 5 → 7) */
const part = [...block(0, 0, 0, 20, 8, 3), ...prism([[5, 2], [16, 2], [16, 7], [5, 5]], 2, 6)];
const file = stl(part);
/** 길을 셈한 수: 같은 물음이면 다시 셈하지 않는다 */
const asked: string[] = [];
class Here {
  onmessage: ((e: MessageEvent) => void) | null = null;
  private readonly job = solidJob((m: SolidReply) => void queueMicrotask(() => this.onmessage?.({ data: m } as never)));
  constructor(_: URL, private readonly o?: { name?: string }) {}
  postMessage(m: never): void {
    if (this.o?.name === 'opencad-nc-solid') {
      const q = m as SolidRequest | null;
      if (q) asked.push(q.what);
      return void this.job(q && ({ ...q, ...('file' in q ? { file: file.slice(0) } : {}) } as SolidRequest));
    }
    const { id, name, bytes, nc } = m as { id: number; name: string; bytes: ArrayBuffer; nc: never };
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: string[] = [];
const host = { openBuffer: (_: string, data: ArrayBuffer) => void opened.push(new TextDecoder().decode(data)) };
const box = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('.ud-box')].at(-1)!;
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const put = (el: Element, v: string): void => {
  (el as HTMLInputElement).value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const at = (id: string): HTMLElement => box().querySelector<HTMLElement>(`[data-in="${id}"]`)!;
const key = (id: string, k: string): HTMLInputElement => at(id).querySelector<HTMLInputElement>(`input[data-key="${k}"]`)!;
const pick = (id: string, label: string, v: string): void => put(at(id).querySelector(`select[aria-label="${label}"]`)!, v);
const SOON = { interval: 5, timeout: 10_000 };
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const ready = (): Promise<unknown> => vi.waitFor(() => expect([button('새 문서로 열기').disabled, button('새 문서로 열기').disabled && body()]).toEqual([false, false]), SOON);
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) for (const a of ['aria-label', 'placeholder']) out.push(x.getAttribute(a) ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((c) => (/[가-힣]/.test(translate(x, c, true)) ? [`${c}: ${x}`] : [])));
};
const key3 = `part.stl ${84 + 50 * part.length}`;
const model = { key: key3, unit: 'mm', up: 0, spin: 0, part: null, x: 2, y: 1, z: 0 };
const rough = { id: 3, kind: 'solid', solid: { call: '4', dia: 6, nose: 0, spin: 3000, feed: 800, plunge: 200, floor: -8, down: 3, side: 4, leave: 0.3, under: 0.2, angle: 5 } };
const fine = { id: 5, kind: 'scan', scan: { call: '7', shape: 'ball', dia: 4, spin: 8000, feed: 1200, plunge: 400, floor: -5, step: 1, leave: 0, tol: 0.02, most: 2, angle: 45 } };
const begin = (parts: object[], more: object = {}): void => {
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'fanuc', wcs: 'G54', mm: { x: 24, y: 10, top: 0, bottom: -10, safe: 20, gap: 1, clear: 2, origin: 'corner', model, parts, ...more } }));
  startCraft(host as never);
};

beforeAll(() => {
  vi.stubGlobal('Worker', Here);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"><main></main></div>';
  holdModel({ name: 'part.stl', bytes: new Uint8Array(file) });
});
afterAll(() => {
  holdModel(null);
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('비운 것을 하나하나 말하고 줄의 사이와 골의 높이는 하나만 받는다. 황삭이 없으면 거기서 남긴 살을 묻고, 그보다 두꺼운 데는 볼 수 없다고 말한다', async () => {
  begin([{ id: 5, kind: 'scan', scan: {} }]);
  await vi.waitFor(() => expect(body()).toContain('1번 가공: 공구 번호, 공구의 꼴, 줄의 사이나 남길 골의 높이, 지름, 회전수, 깎는 이송, 내려가는 이송, 바닥, 면에 남길 살, 길이 벗어나도 되는 거리, 한 번에 깎을 가장 두꺼운 살, 앞의 황삭이 모형에 남긴 살, 내려가는 이송으로 바꿀 각'), SOON);
  expect(at('#5').textContent).toContain('높이마다 도는 길(등고선)과 기운 각으로 범위를 고르는 것은 아직 짓지 않습니다.');
  pick('#5', '공구의 꼴', 'bull');
  pick('#5', '다듬을 범위', 'box');
  expect([!!key('#5', 'nose'), !!key('#5', 'x1'), body().includes('귀의 둥근 반지름'), body().includes('네모의 왼쪽 X, 네모의 앞쪽 Y, 네모의 오른쪽 X, 네모의 뒤쪽 Y'), untold()]).toEqual([true, true, true, true, []]);
  button('닫기').click();
  begin([{ ...fine, scan: { ...fine.scan, high: 0.05 } }]);
  await vi.waitFor(() => expect(body()).toContain('줄의 사이와 남길 골의 높이 가운데 하나만(둘 다 넣었습니다), 앞의 황삭이 모형에 남긴 살'), SOON);
  // 골 0.05: 사이 2√(4 − 1.95²) = 0.889
  put(key('#5', 'step'), '');
  put(key('#5', 'rough'), '0.5');
  await ready();
  const said = body();
  expect(['3D 모형의 다듬기20 × 8 × 7', '1번 가공은 앞의 황삭이 모형에 남긴 살이 어디서나 0.5 안이라고 보고 지었습니다.', '모형의 Z-4에 평평한 데가 있습니다'].filter((t) => !said.includes(t))).toEqual([]);
  expect(Number(box().querySelector('[aria-label="다듬은 줄"] tbody td:nth-child(5)')!.textContent)).toBeLessThanOrEqual(0.05);
  expect(untold()).toEqual([]);
  button('새 문서로 열기').click();
  await vi.waitFor(() => expect(opened.length).toBe(1), SOON);
  expect(['(ROUGH THE PART FIRST - AT MOST 0.5 MAY BE LEFT ON IT)', 'T7 M6 (T7 D4 BALL END MILL)'].filter((t) => !opened[0]!.includes(t))).toEqual([]);
});

it('황삭 뒤에 이어 지으면 남은 골을 표와 그림으로 보이고, 방향을 바꾼 다듬기를 더하면 벽 곁의 살이 준다. 앞의 길은 다시 셈하지 않는다', async () => {
  // 바닥을 판의 윗면(−4)에 두면 남는 벽은 기운 덩어리의 것뿐이다
  begin([rough, { ...fine, scan: { ...fine.scan, floor: -4 } }]);
  await ready();
  const high = (): number => Number(/가장 높은 골은 ([\d.]+)입니다/.exec(body())![1]);
  const one = high();
  // 벽에 꼭 닿는 줄이 없으면 줄의 사이(1)의 몫만큼 남는다
  expect([one > 0.1, body().includes('방향을 바꾼 다듬기를 더하거나'), body().includes('2번 가공은 면에 0을(를) 남기고, 길은 거기서 0.02까지 떨어질 수 있습니다.'), !!box().querySelector('.cs-plan path'), key('#5', 'rough')]).toEqual([true, true, true, true, null]);
  button('3D 모형의 다듬기').click();
  const next = [...box().querySelectorAll<HTMLElement>('.cr-card[data-in^="#"]')].at(-1)!.getAttribute('data-in')!;
  // 앞 다듬기의 값을 옮겨 적고 방향만 바꾼다
  expect([key(next, 'step').value, at(next).querySelector<HTMLSelectElement>('select[aria-label="줄의 방향"]')!.value]).toEqual(['1', 'y']);
  await vi.waitFor(() => expect(box().querySelectorAll('[aria-label="다듬은 줄"] tbody tr').length).toBe(2), SOON);
  expect([high() < one / 2, asked.filter((w) => w === 'rough').length, asked.filter((w) => w === 'scan').length >= 2, untold()]).toEqual([true, 1, true, []]);
  // 다듬기를 황삭의 앞에 두면 짓지 않는다
  at('#3').querySelector<HTMLButtonElement>('.cr-down')!.click();
  await vi.waitFor(() => expect(body()).toContain('1번 가공: 다듬기는 3D 모형의 황삭보다 뒤에 두십시오.'), SOON);
  at('#3').querySelector<HTMLButtonElement>('.cr-up')!.click();
  await ready();
  button('새 문서로 열기').click();
  await vi.waitFor(() => expect(opened.length).toBe(2), SOON);
  expect(['ON FLOORS - FINISHED BELOW)', '(2 FINISHING FROM 3D MODEL', '(3 FINISHING FROM 3D MODEL', '(LINES ALONG Y EVERY '].filter((t) => !opened[1]!.includes(t))).toEqual([]);
});
