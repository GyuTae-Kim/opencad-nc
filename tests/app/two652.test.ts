// @vitest-environment jsdom
/**
 * 652차: 선반 상자의 「뒤집어 두 번 물려」 — 빈 칸을 모두 말하는 것, 물릴 원통을 보이고 사람이 고르는 것, 셈한 남은 살을 단추로만 넣는 것, 물림마다의 세팅 글, 둘째 글을 첫 글이 남긴 모양과 함께 여는 것, 네 언어.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCraft } from '../../src/app/craft-ui';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: [string, string, NcOpenOptions][] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const field = (label: string, root: HTMLElement = box()): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, root: HTMLElement = box()): void => {
  const el = field(label, root);
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const next = (): HTMLElement => box().querySelector<HTMLElement>('[aria-label="둘째 물림에서 깎을 것"]')!;
const card = (name: string, root: HTMLElement = box()): HTMLElement => [...root.querySelectorAll<HTMLElement>('.cr-card')].find((c) => c.getAttribute('aria-label') === name)!;
const button = (t: string, root: HTMLElement = box()): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const told = (): string => box().querySelector('p[role="status"]')!.textContent!;
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
/** 반쪽 단면(척이 왼쪽, 축은 Y0): 앞에서부터 ⌀20 × 20, ⌀30 × 30, ⌀16 × 30 */
const PTS = [[0, 0], [80, 0], [80, 10], [60, 10], [60, 15], [30, 15], [30, 8], [0, 8]];
const SHAFT = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', 0, 'LWPOLYLINE', 8, 'CUT', 90, PTS.length, 70, 1, ...PTS.flatMap(([x, y]) => [10, x, 20, y]), 0, 'ENDSEC', 0, 'EOF'].join('\n');
const tool = (call: number, r: number): object => ({ call, r, way: 'chuck', css: false, speed: 1000, feed: 0.2 });
const PARTS = [{ kind: 'face', ...tool(1, 0.8), z: 0, down: 1 }, { kind: 'rough-out', ...tool(1, 0.8), down: 2, leave: 0.2 }, { kind: 'finish-out', ...tool(2, 0.4), down: 1 }, { kind: 'part', ...tool(8, 0), width: 3, z: -81.5, q: 0 }];
/** 느린 기계에서도 셈이 끝날 만큼 */
const SOON = { interval: 5, timeout: 10_000 };
const WANT = '두 글을 다시 읽어 이어 깎아 보니 다 깎은 모양이 도면과 같습니다.';

beforeAll(async () => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  localStorage.setItem('opencad-nc.craft.turn', JSON.stringify({ dialect: 'fanuc', inch: false, diameter: true, wcs: 'G54', cool: false, mm: { outer: 32, inner: 0, front: 1, length: 130, grip: 25, gap: 1, clear: 2, safeX: 100, safeZ: 50, face: 0, drawn: true, parts: PARTS, cut: { chuck: 'left', drawn: 'half', at: 'low', size: 'rad' } } }));
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (name, data, opts) => void opened.push([name, new TextDecoder().decode(data), opts]) });
  put('기계', 'lathe');
  button('도면(DXF) 열기').click();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bytes = new TextEncoder().encode(SHAFT);
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'shaft.dxf'), { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(field('바깥으로 읽을 선의 번호').disabled).toBe(false), SOON);
  put('바깥으로 읽을 선의 번호', '1');
  card('도면의 단면').querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  await vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), SOON);
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('두 번 물리기로 바꾸면 둘째 물림의 칸이 열리고, 비었으면 무엇이 비었는지 모두 말한다. 앱이 채우는 칸은 없다', () => {
  put('물리는 횟수', 'two');
  const flip = card('둘째 물림');
  expect([[...flip.querySelectorAll('input, select')].map((e) => (e as HTMLInputElement).value), button('새 문서로 열기').hidden, field('바깥을 깎을 끝의 Z(비우면 모양의 끝)'), document.activeElement?.getAttribute('aria-label'), untold()]).toEqual([Array(11).fill(''), true, null, '물리는 횟수', []]);
  expect(body()).toBe('넣지 않은 값이 있어 짓지 않았습니다.둘째 물림: 나누는 자리의 Z(첫 물림), 첫 물림이 겹쳐 더 깎을 거리, 둘째 물림의 다 깎은 앞면 Z, 둘째 앞면에 남은 살, 둘째 물림에서 공구를 바꾸는 자리의 Z, 멈춤쇠에서 조의 앞면까지, 무는 길이 ÷ 지름의 가장 작은 값, 조의 너비, 조의 높이, 무는 원통, 조의 종류, 깎을 것');
  expect(flip.textContent).toContain('도면에 있는 곧은 원통: ⌀20, Z0 ~ Z-20 · ⌀30, Z-20 ~ Z-50 · ⌀16, Z-50 ~ Z-80');
});
it('나누는 자리를 넣으면 거기까지의 원통만 고를 수 있고, 절단 자리에서 셈한 남은 살은 단추를 눌러야 들어간다', () => {
  const flip = card('둘째 물림');
  put('나누는 자리의 Z(첫 물림)', '-50');
  expect([...field('무는 원통').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['고르십시오', '⌀20, Z0 ~ Z-20', '⌀30, Z-20 ~ Z-50']);
  expect([flip.textContent!.includes('첫 물림의 절단 자리에서 셈한 남은 살은 1.5입니다.'), field('둘째 앞면에 남은 살').value]).toEqual([true, '']);
  button('이 값으로 넣기', flip).click();
  expect([field('둘째 앞면에 남은 살').value, !!button('이 값으로 넣기', flip), untold()]).toEqual(['1.5', false, []]);
  field('무는 원통').value = [...field('무는 원통').querySelectorAll('option')][2]!.value;
  field('무는 원통').dispatchEvent(new Event('change'));
  for (const [k, v] of [['첫 물림이 겹쳐 더 깎을 거리', '1'], ['멈춤쇠에서 조의 앞면까지', '40'], ['무는 길이 ÷ 지름의 가장 작은 값', '0.5'], ['조의 너비', '20'], ['조의 높이', '15'], ['조의 종류', 'soft'], ['둘째 물림의 다 깎은 앞면 Z', '0'], ['둘째 물림에서 공구를 바꾸는 자리의 Z', '50']] as const) put(k, v);
  // 첫 물림의 가공을 옮겨 적으면 절단은 빠지고 Z는 빈다
  button('첫 물림의 가공을 옮겨 적기').click();
  expect([[...next().querySelectorAll('.cr-card')].map((c) => c.getAttribute('aria-label')), body()]).toEqual([['1번 가공: 앞면 깎기', '2번 가공: 바깥 황삭', '3번 가공: 바깥 정삭'], '넣지 않은 값이 있어 짓지 않았습니다.둘째 물림 1번 가공: 깎을 앞면 Z']);
});
it('두 글을 이어 깎은 모양이 도면과 같으면 물림마다의 세팅을 말한다: 원점은 다 깎은 길이에서 잰 자리다', async () => {
  put('깎을 앞면 Z', '0', card('1번 가공: 앞면 깎기', next()));
  await vi.waitFor(() => expect(told()).toBe(WANT), SOON);
  for (const t of ['소재 ⌀32, 길이 130. 조에 25 물려 105 나오게 놓습니다.', '부품을 돌려 ⌀30의 원통을 뭅니다. 조에 닿는 길이 20(지름의 0.67배).', '부드러운 조를 ⌀30, 깊이 20(으)로 깎아 쓰십시오.', '원점(Z0)은 멈춤쇠에서 80, 조의 앞면에서 40 앞입니다.', '이음매의 곁에서 도면과 가장 크게 다른 것은 반지름으로 0입니다.', '무는 힘과 흔들림(동심)은 셈하지 않았습니다.']) expect(body()).toContain(t);
  expect([box().querySelectorAll('.rs-body figure').length, box().querySelectorAll('.cr-jaw').length, untold()]).toEqual([2, 1, []]);
});
it('안의 선은 구멍을 내는 물림을 고른 뒤에 그쪽에서 읽는다: 고르기 앞에는 잘못이라고 하지 않는다', async () => {
  put('안(구멍)으로 읽을 선의 번호', '1');
  const fault = (): boolean => card('도면의 단면').textContent!.includes('안으로 고른 선에는 앞면에서 열린 구멍이 없습니다.');
  expect([fault(), body()]).toEqual([false, '넣지 않은 값이 있어 짓지 않았습니다.둘째 물림: 구멍을 내는 물림']);
  put('구멍을 내는 물림', '2');
  expect([fault(), body(), document.activeElement?.getAttribute('aria-label'), untold()]).toEqual([true, '도면의 단면을 읽지 못해 짓지 않았습니다.', '구멍을 내는 물림', []]);
  // 653차: 두 물림에서 저마다 내면 두 쪽에서 읽고, 안을 깎을 끝 대신 만나는 자리를 묻는다
  put('구멍을 내는 물림', 'both');
  expect([!!field('안을 깎을 끝의 Z(비우면 모양의 끝)'), !!field('구멍이 만나는 자리의 Z(첫 물림)'), fault(), document.activeElement?.getAttribute('aria-label'), untold()]).toEqual([false, true, true, '구멍을 내는 물림', []]);
  put('구멍을 내는 물림', '2');
  put('안(구멍)으로 읽을 선의 번호', '');
  await vi.waitFor(() => expect(told()).toBe(WANT), SOON);
});
it('맞지 않는 값은 어느 물림의 무엇이 얼마인지 말하고, 다시 맞추면 둘째 글을 첫 글이 남긴 모양과 함께 연다', async () => {
  const wait = (t: string): Promise<void> => vi.waitFor(() => expect(body()).toContain(t), SOON);
  put('첫 물림이 겹쳐 더 깎을 거리', '0.1');
  await wait('첫 물림이 겹쳐 더 깎을 거리(0.1)가 정삭 날 끝의 반지름(0.4)보다 짧습니다.');
  put('첫 물림이 겹쳐 더 깎을 거리', '1');
  put('무는 길이 ÷ 지름의 가장 작은 값', '0.8');
  await wait('둘째 물림: 무는 길이(20)가 지름(30)의 0.667배라 넣은 값(0.8배)보다 짧습니다.');
  expect(untold()).toEqual([]);
  put('무는 길이 ÷ 지름의 가장 작은 값', '0');
  // 나누는 자리를 가운데로 옮기면 둘째의 날이 조에 가까워진다
  put('멈춤쇠에서 조의 앞면까지', '49');
  await wait('둘째 물림 2번 가공: 날이 척의 조에 너무 가깝습니다: Z-30.8까지 가는데 Z-29보다 척 쪽으로 가지 않아야 합니다.');
  put('멈춤쇠에서 조의 앞면까지', '40');
  await vi.waitFor(() => expect(told()).toBe(WANT), SOON);
  button('둘째 물림의 글을 새 문서로 열기').click();
  const [name, text, opts] = opened[0]!;
  expect([name, text.split('\r\n').slice(1, 4), opts.stock!.min[2], opts.stock!.max[2], opts.stock!.left!.at(-1)!.iv, opts.stock!.left![0]!.iv]).toEqual(['craft-2.nc', ['(PART TURNED AROUND - MAX D32 Z-80 TO Z1.5)', '(PART STOP AT Z-80)', '(CHUCK JAWS AT Z-40)'], -80, 1.5, [0, 0, 16, 16], [0, 0, 10, 10]]);
});
