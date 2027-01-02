// @vitest-environment jsdom
/**
 * 659차: 가공 짓기 상자의 「고정구와 홀더」 — 넣지 않은 것을 보지 않았다고 하는 것, 안전 높이와 닿는 데의 까닭, 여유, 두 번 물릴 때의 클램프, 글의 머리. 그리고 O링 홈의 칸. 셈은 tests/hold659.test.ts에 있다.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCraft } from '../../src/app/craft-ui';
import { parseForView } from '../../src/app/payload';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: string[] = [];
const box = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('.ud-box')].at(-1)!;
const group = (name: string): HTMLElement => box().querySelector<HTMLElement>(`[role="group"][aria-label="${name}"]`)!;
const field = (label: string, root: HTMLElement): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, name: string): void => {
  const el = field(label, group(name));
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string, root: HTMLElement = box()): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const SOON = { interval: 5, timeout: 10_000 };
const says = (...l: string[]): Promise<void> => vi.waitFor(() => expect(l.filter((t) => !body().includes(t))).toEqual([]), SOON);
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
const tool = (call: string, dia: number) => ({ call, dia, spin: 2000, feed: 600, plunge: 200 });
/** X20 Y30에 지름 10, 깊이 15의 구멍 */
const hole = { kind: 'bolt', ...tool('3', 10), x: 20, y: 30, w: 1, n: 1, start: 180, floor: -15, cycle: 'drill' };
const begin = (mm: object, dialect = 'fanuc'): void => {
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect, wcs: 'G54', mm: { x: 100, y: 60, top: 0, bottom: -20, safe: 30, gap: 1, clear: 2, origin: 'corner', ...mm } }));
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
};

beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"><main></main></div>';
  begin({ parts: [hole] });
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('비운 채로도 짓고, 무엇을 보지 않았는지를 답과 글의 머리에 적는다. 클램프를 넣으면 안전 높이 · 닿는 데 · 가장 가까운 거리를 차례로 말한다', async () => {
  await says('바이스와 클램프를 넣지 않아 공구가 거기에 닿는지 보지 않았습니다.', '자루가 닿는지 보지 않은 공구: T3.', '홀더가 닿는지 보지 않은 공구: T3.');
  const own = (): HTMLElement => group('고정구와 홀더');
  button('클램프 더하기', own()).click();
  expect(document.activeElement).toBe(field('왼쪽 끝 X', group('클램프 1')));
  await says('클램프 1의 자리를 넣지 않아 공구가 거기에 닿는지 보지 않았습니다.');
  // 구멍의 왼쪽 벽은 X14.5. 클램프를 X16까지 걸친다. 두 귀는 거꾸로 넣는다
  for (const [k, v] of [['왼쪽 끝 X', '16'], ['오른쪽 끝 X', '0'], ['앞쪽 끝 Y', '20'], ['뒤쪽 끝 Y', '40']] as const) put(k, v, '클램프 1');
  await says('클램프 1의 높이를 넣지 않아 공구가 거기에 닿는지 보지 않았습니다.');
  expect([button('새 문서로 열기').disabled, body().includes('가장 가까운 자리')]).toEqual([false, false]);
  const high = '가장 높은 데의 Z(볼트의 머리까지)';
  put(high, '30', '클램프 1');
  await says('안전 높이(Z30)가 클램프 1의 윗면(Z30)보다 높지 않습니다.', '안전 높이를 Z31 이상으로 올리십시오.');
  put(high, '8', '클램프 1');
  await says('공구가 물린 것에 닿아 내지 않습니다.', '1번 가공', '에서 공구의 날이 클램프 1에 23 깊이로 닿습니다. 이송으로 깎는 중입니다. 옆으로 겹친 폭은 1.5입니다.', '안전 높이를 올려도 깎는 높이에서 닿는 것은 그대로입니다.');
  expect([button('새 문서로 열기').disabled, box().querySelectorAll('.cr-jaw').length]).toEqual([true, 1]);
  expect(untold()).toEqual([]);
  // 날이 치는 동안에는 자루와 홀더를 길게 하라고 하지 않는다
  for (const [k, v] of [['날의 길이', '18'], ['자루의 지름', '10'], ['공구 끝에서 홀더까지', '20'], ['홀더의 지름', '40']] as const) put(k, v, 'T3의 자루와 홀더');
  await vi.waitFor(() => expect([body().includes('공구의 날이 클램프 1에 23 깊이로'), body().includes('홀더')]).toEqual([true, false]), SOON);
  // 날은 비켜 가고(X12까지) 홀더가 닿는다: 바닥에서 홀더의 아랫면은 −15 + 20 = 5
  put('왼쪽 끝 X', '12', '클램프 1');
  await says('에서 공구의 홀더가 클램프 1에 3 깊이로 닿습니다.', '공구 T3을(를) 3보다 더 길게 빼면 홀더가 닿지 않습니다.');
  put('공구 끝에서 홀더까지', '40', 'T3의 자루와 홀더');
  expect(document.activeElement).toBe(field('공구 끝에서 홀더까지', group('T3의 자루와 홀더')));
  await says('고정구에 가장 가까운 자리는 1번 가공의 공구의 날과 클램프 1 사이 2.5입니다(X12 Y30).', '바이스의 몸통과 평행대, 테이블, 주축은 보지 않았습니다.');
  put('고정구에서 떼어 둘 여유', '3', '여유');
  await says('고정구에서 떼어 둘 여유(3)보다 가까이 지나는 데가 있습니다. 가장 가까운 거리는 2.5입니다.');
  put('무는 데', 'y', '바이스');
  await says('조의 윗면의 높이를 넣지 않아 공구가 바이스에 닿는지 보지 않았습니다.');
  put('받침부터 조의 윗면까지', '8', '바이스');
  await says('조의 크기를 넣지 않은 쪽은 끝없이 이어진 것으로 봤습니다.');
  for (const [k, v] of [['조의 폭', '80'], ['조의 가운데 X', '150'], ['조의 두께', '15']] as const) put(k, v, '바이스');
  await says('조의 폭과 가운데가 소재의 옆을 비켜나 있어 물 수 없습니다.');
  put('조의 가운데 X', '50', '바이스');
  await vi.waitFor(() => expect([body().includes('끝없이 이어진'), body().includes('가장 가까운 자리'), button('새 문서로 열기').disabled]).toEqual([false, true, false]), SOON);
  expect(untold()).toEqual([]);
  button('새 문서로 열기').click();
  expect(opened[0]!.split('\r\n').filter((l) => l.includes('CHECKED'))).toEqual(['(CHECKED - VISE JAWS ON Y SIDES TOP Z-12)', '(CHECKED - CLAMP 1 X0 Y20 TO X12 Y40 TOP Z8)']);
});

it('두 번 물리면 클램프를 물림마다 넣고, 둘째 물림의 것은 그 물림의 좌표로 본다', async () => {
  const face = (floor: number) => ({ kind: 'face', ...tool('1', 40), floor, down: 2, side: 30, under: 0, way: 'zig' });
  const flip = { axis: 'y', zx: '1', zy: '-1', on: 'stock', level: 'rest', thick: 18, safe: 60, way1: 'y', grip1: 8, under1: 20, way2: 'none', grip2: null, under2: 20 };
  // 앞에서 본 X20 Y30은 넘긴 뒤 X−20 Y30
  begin({ twice: true, parts: [face(-1), hole], next: [face(18), { ...hole, floor: 10 }], flip });
  await says('자루가 닿는지 보지 않은 공구: T1, T3.');
  expect([...group('고정구와 홀더').querySelectorAll('[role="group"]')].map((e) => e.getAttribute('aria-label'))).toEqual(['여유', '바이스', 'T1의 자루와 홀더', 'T3의 자루와 홀더']);
  button('둘째 물림에 클램프 더하기').click();
  const at = (x0: string, x1: string): void => [['왼쪽 끝 X', x0], ['오른쪽 끝 X', x1], ['앞쪽 끝 Y', '25'], ['뒤쪽 끝 Y', '35'], ['가장 높은 데의 Z(볼트의 머리까지)', '40']].forEach(([k, v]) => put(k!, v!, '둘째 물림의 클램프 1'));
  at('-24', '-16');
  await says('둘째 물림 2번 가공', '에서 공구의 날이 클램프 1에 30 깊이로 닿습니다.');
  expect(untold()).toEqual([]);
  at('120', '130');
  await says('공구가 넣은 클램프에 닿는지 봤고, 밑판에 닿는지는 보지 않았습니다.', '첫 물림에서 잘라 낸 데도 소재로 보고 길을 지었으므로');
  expect(untold()).toEqual([]);
  button('둘째 물림의 글을 새 문서로 열기').click();
  expect(opened.at(-1)!.split('\r\n').filter((l) => l.includes('CHECKED'))).toEqual(['(CHECKED - CLAMP 1 X120 Y25 TO X130 Y35 TOP Z40)', '(NOT CHECKED - SHANK OF TOOL 1 3)', '(NOT CHECKED - HOLDER OF TOOL 1 3)']);
});

it('O링 홈: 지름이 무엇의 것인지 꼭 묻고, 안지름과 바깥지름을 보이고 짓는다', async () => {
  begin({ parts: [] }, 'grbl');
  button('홈 깎기').click();
  const name = '1번 가공: 홈 깎기';
  put('홈의 꼴', 'ring', name);
  expect(body()).toContain('고리의 가운데 X, 고리의 가운데 Y, 고리의 지름, 지름이나 선이 가리키는 데, 홈의 바닥 Z');
  for (const [k, v] of [['벽에서 벽까지의 폭', '4'], ['고리의 가운데 X', '50'], ['고리의 가운데 Y', '30'], ['고리의 지름', '32'], ['지름이나 선이 가리키는 데', 'in'], ['홈의 바닥 Z', '-2'], ['한 번에 내려가는 깊이', '1'], ['공구의 지름', '3'], ['날의 길이', '10'], ['회전수', '9000'], ['깎는 이송', '300'], ['내려가는 이송', '80'], ['벽을 내는 법', 'two'], ['벽마다 다듬질로 걷을 살', '0.1'], ['옆으로 먹는 폭', '1'], ['내려가는 각', '3']] as const) put(k, v, name);
  expect(group(name).textContent).toContain('안쪽 벽의 지름은 32, 바깥쪽 벽의 지름은 40입니다.');
  await says('1번 가공은 두 벽을 모두 하향으로 깎습니다. 깎는 폭은 4,', '홀더가 닿는지 보지 않은 공구: ⌀3.');
  expect([box().querySelector('.rm-wall')!.getAttribute('d')!.split('M').length, untold()]).toEqual([4, []]);
  put('고리의 지름', '4', name);
  put('지름이나 선이 가리키는 데', 'out', name);
  await says('고리의 안쪽 벽이 없어집니다.');
  expect(untold()).toEqual([]);
});
