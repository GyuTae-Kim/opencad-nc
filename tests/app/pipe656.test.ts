// @vitest-environment jsdom
/**
 * 656차: 가공 짓기 상자의 관용 나사 — 규격의 값은 사람이 눌러야 들어가고, 산의 각과 꼴과 밑구멍이 비면 말하고, 테이퍼 나사의 글과 알아 둘 것이 나오는 것. 근거를 확인하지 못한 호칭(NPT)은 비워 두는 것. 둘째 물림에서 첫 물림의 구멍에 나사를 내는 것.
 * 셈은 tests/thread656.test.ts에 있다.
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
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const field = (label: string): HTMLInputElement => box().querySelector<HTMLInputElement>(`.cr-card input[aria-label="${label}"], .cr-card select[aria-label="${label}"]`)!;
const put = (label: string, v: string): void => {
  const el = field(label);
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const card = (): string => box().querySelector('.cr-card')!.textContent!;
const SOON = { interval: 5, timeout: 10_000 };
const ready = (): Promise<unknown> => vi.waitFor(() => expect([button('새 문서로 열기').disabled, button('새 문서로 열기').disabled && body()]).toEqual([false, false]), SOON);
const says = (t: string): Promise<unknown> => vi.waitFor(() => expect(body()).toContain(t), SOON);
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'haas', wcs: 'G54', mm: { x: 80, y: 60, top: 0, bottom: -24, safe: 50, gap: 2, clear: 3, origin: 'center', parts: [] } }));
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

const fill = (l: readonly (readonly [string, string])[]): void => l.forEach(([k, v]) => put(k, v));
const TOOL = [['공구 번호', '7'], ['산의 각', '55'], ['날의 꼴', 'full'], ['공구의 지름', '9'], ['축을 따라 놓인 산의 수', '1'], ['앞 끝에서 첫 산의 가운데까지', '1'], ['날의 수', '3'], ['회전수', '4000'], ['날당 이송', '0.03'], ['내려가는 이송', '300'], ['목의 지름', '6'], ['날 끝에서 굵은 자루까지의 길이', '25'], ['나눠 깎는 몫', '100']] as const;

it('테이퍼 관용 나사: 규격의 값은 눌러야 들어간다. 산의 각이 다르면 짓지 않고, 넓은 쪽이 위인 나선을 짓는다', async () => {
  button('나사 밀링').click();
  fill([['안 나사인지 바깥 나사인지', 'in'], ['나사의 글', 'PT1/4']]);
  expect(field('나사의 글').value).toBe('Rc1/4');
  expect(body()).toContain('1번 가공: 1인치의 산 수, 기준 지름, 기준 길이, 그 뒤로 더 조일 길이, 밑구멍의 꼴, 관통인지 막힘인지');
  expect(card()).toContain('ISO 7-1의 값(공개된 표에서 옮김): 1인치에 19산, 기준 지름 13.157, 기준 길이 6.');
  button('이 값으로 넣기').click();
  expect([field('1인치의 산 수').value, field('기준 지름').value, field('기준 길이').value, card().includes('칸의 값이 이것과 같습니다.')]).toEqual(['19', '13.157', '6', true]);
  put('기준 지름', '13.5');
  expect(card()).toContain('칸의 값이 표의 것과 다릅니다.');
  button('이 값으로 넣기').click();
  fill([['그 뒤로 더 조일 길이', '4'], ['나사의 깊이', '13'], ['나사의 가운데 X', '0'], ['나사의 가운데 Y', '0'], ['나사의 윗면 Z', '0'], ['밑구멍의 꼴', 'flat'], ['밑구멍의 지름', '11'], ['밑구멍을 내는 것', 'made'], ['구멍의 끝', 'blind'], ['드릴의 온 지름이 끝나는 Z', '-20'], ['바닥에서 뗄 거리', '1']]);
  expect(body()).toContain('1번 가공: 공구 번호, 산의 각, 날의 꼴, 공구의 지름');
  expect(card()).toContain('기준면의 안지름 = 11.445, 가장 깊은 산의 안지름 = 10.632.');
  fill(TOOL);
  fill([['산의 각', '60'], ['날의 꼴', 'tip']]);
  await says('공구의 산은 60도인데 이 나사의 산은 55도입니다.');
  expect(body()).toContain('곧은 밑구멍(11)이 기준면의 안지름(11.445)보다 가늡니다.');
  expect(untold()).toEqual([]);
  fill([['산의 각', '55'], ['날의 꼴', 'full']]);
  await ready();
  for (const t of ['기준면에서 13.158, 거기서 기준 길이 6만큼 내려간 데에서 12.78', '한 바퀴 덜 들어가면 지름이 0.084 모자란 것입니다.', '새지 않는지는 앱이 말하지 않습니다.', '나선의 반지름은 가장 깊은 데에서 1.651, 기준면에서 2.079입니다.']) expect(body()).toContain(t);
  expect(untold()).toEqual([]);
  button('새 문서로 열기').click();
  const text = opened[0]!.split('\r\n');
  const from = text.indexOf('(55 DEG PIPE THREAD - TAPER 1 IN 16, WIDE END AT Z0)');
  // 90도마다 한 줄, 아래에서 위로 가며 X와 Y의 끝이 조금씩 벌어진다
  expect(text.slice(from + 1, from + 7)).toEqual(['G0 Z2.', 'G1 Z-15.003 F300.', 'G3 X0.826 Y-0.826 Z-14.835 I0.826 J0. F55.8', 'G3 X1.651 Y0. Z-14.668 I-0.001 J0.826 F55.8', 'G3 X0. Y1.662 Z-14.334 I-1.657 J0.005 F96.6', 'G3 X-1.672 Y0. Z-14. I-0.005 J-1.667 F97.']);
});
it('근거를 확인하지 못한 NPT의 표는 비워 두고, 넣은 값을 되짚어 보인다. 바깥 테이퍼 나사는 짓지 않는다', async () => {
  startCraft({ openBuffer: () => undefined });
  await ready();
  put('나사의 글', 'NPT 1/4');
  expect(card()).toContain('이 호칭의 표는 근거를 확인하지 못해 비워 두었습니다. ASME B1.20.1의 표에서 옮겨 적으십시오.');
  fill([['나사의 글', '1/4-18 NPT'], ['1인치의 산 수', '19']]);
  expect(body()).toContain('글에 적힌 것과 같은 산 수(18)');
  fill([['1인치의 산 수', '18'], ['기준면의 유효지름 E1', '12.487'], ['기준 길이', '5.786'], ['산의 각', '60']]);
  expect([card().includes('관 끝의 유효지름 E0은 12.125, 관의 바깥지름은 13.716입니다.'), field('골의 지름').placeholder, untold()]).toEqual([true, '13.616', []]);
  await ready();
  put('안 나사인지 바깥 나사인지', 'out');
  expect([body().includes('안 나사(바깥 테이퍼 나사는 짓지 않음)'), untold()]).toEqual([true, []]);
  put('나사의 글', 'NPTF 1/4');
  expect([card().includes('NPTF는 산의 꼭대기와 골이 달라 짓지 않습니다.'), untold()]).toEqual([true, []]);
  button('닫기').click();
});
it('둘째 물림에서 첫 물림에 뚫은 구멍에 나사를 낸다. 그 자리에 구멍이 없으면 까닭을 말한다', async () => {
  const tool = { call: '2', dia: 11, spin: 1000, feed: 100, plunge: 100 };
  const store = JSON.parse(localStorage.getItem('opencad-nc.craft')!) as { mm: { parts: { thread: object }[] } };
  const thread = { ...store.mm.parts[0]!.thread, side: 'in', name: 'Rc1/4 LH', angle: '55', tpi: 19, base: 13.157, gauge: 6, x: 10, y: 5, top: 24, end: 'thru', depth: 13, made: true };
  const flip = { axis: 'x', zx: '-1', zy: '-1', on: 'stock', level: 'rest', thick: 24, safe: 60, way1: 'none', way2: 'none', under1: 20, under2: 20 };
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ ...store, mm: { ...store.mm, twice: true, flip, parts: [{ kind: 'grid', ...tool, x: 10, y: 5, nx: 1, ny: 1, turn: 0, floor: -30 }], next: [{ kind: 'thread', thread }] } }));
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
  await says('두 글로 깎은 앞뒤의 높이를');
  const rear = [...box().querySelectorAll<HTMLElement>('[role="group"]')].find((e) => e.getAttribute('aria-label') === '둘째 물림')!;
  expect([rear.querySelector<HTMLSelectElement>('select[aria-label="밑구멍을 내는 것"]')!.selectedOptions[0]!.textContent, rear.querySelector('input[aria-label="소재의 바닥에서 받침까지의 거리"]'), untold()]).toEqual(['첫 물림에서 뚫은 구멍', null, []]);
  button('둘째 물림의 글을 새 문서로 열기').click();
  const text = opened.at(-1)!.split('\r\n');
  // X 둘레로 넘기면 (10, 5)는 왼쪽 앞 귀에서 50, 60 − 35. 왼나사는 뒤집어도 왼나사다: 아래에서 위로 G2
  expect([text.includes('G0 X50. Y25.'), text.includes('(LEFT HAND INSIDE - PATH OF TOOL CENTER, NO G41 G42)'), text.some((l) => l.startsWith('G3 '))]).toEqual([true, true, false]);
  startCraft({ openBuffer: () => undefined });
  await says('두 글로 깎은 앞뒤의 높이를');
  const at = box().querySelector<HTMLInputElement>('.cr-card input[aria-label="첫 구멍 X"]')!;
  at.value = '12';
  at.dispatchEvent(new Event('change', { bubbles: true }));
  await says('첫 물림의 X10 Y5에 파는 자리의 축에 첫 물림에서 뚫은 구멍이 없습니다. 가장 가까운 구멍까지 2입니다.');
});
it('도면의 글에서 읽은 관용 나사는 나사의 칸에 들어 있고, 종류는 사람이 고른다. 카운터보어가 있으면 기준면은 그 바닥이다', async () => {
  button('닫기').click();
  const DXF = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', 0, 'LWPOLYLINE', 8, 'CUT', 90, 4, 70, 1, 10, -40, 20, -30, 10, 40, 20, -30, 10, 40, 20, 30, 10, -40, 20, 30, 0, 'CIRCLE', 8, 'CUT', 10, 10, 20, 5, 40, 5.75, 0, 'CIRCLE', 8, 'CUT', 10, 10, 20, 5, 40, 10, 0, 'TEXT', 8, 'DIM', 10, 60, 20, 20, 40, 3, 1, "4-PT1/4 DP 15, %%c20 C'BORE DP 2", 0, 'LINE', 8, 'DIM', 10, 58, 20, 21, 11, 20, 21, 5, 0, 'ENDSEC', 0, 'EOF'].join('\n');
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'haas', wcs: 'G54', mm: { x: 80, y: 60, top: 0, bottom: -30, safe: 50, gap: 2, clear: 3, origin: 'center', parts: [] } }));
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
  button('도면(DXF) 열기').click();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bytes = new TextEncoder().encode(DXF);
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'port.dxf'), { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(box().querySelectorAll('.cr-loops tbody tr').length).toBeGreaterThan(0), SOON);
  button('도면의 구멍 묶음').click();
  const set = (k: string, v: string, at = '[role="group"][aria-label="1번 묶음"]'): void => {
    const el = box().querySelector<HTMLInputElement>(`${at} [aria-label="${k}"]`)!;
    el.value = v;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  expect([field('종류').value, card().includes('종류를 「나사」로 고르면 나사 밀로 짓습니다.')]).toEqual(['', true]);
  set('종류', 'tap');
  expect(['나사', '나사를 내는 법', '나사의 깊이', '구멍의 끝', '카운터보어의 지름'].map((k) => box().querySelector<HTMLInputElement>(`.cr-set :is(input, select)[aria-label="${k}"]`)!.value)).toEqual(['Rc1/4', 'mill', '15', 'blind', '20']);
  button('이 값으로 넣기').click();
  for (const [k, v] of [['그 뒤로 더 조일 길이', '4'], ['드릴의 지름', '11.5']] as const) set(k, v);
  set('구멍의 윗면 Z', '0', '.cr-card');
  set('탭이나 리머의 끝에서 드릴 바닥까지의 여유', '1', '.cr-card');
  const row = (name: string): string => `[role="group"][aria-label="${name}"]`;
  for (const [k, v] of TOOL) set(k, v, row('Rc1/4'));
  for (const [k, v] of [['공구 번호', '1'], ['끝의 각', '118'], ['회전수', '1000'], ['내려가는 이송', '100']] as const) set(k, v, row('⌀11.5'));
  for (const [k, v] of [['공구 번호', '3'], ['공구의 지름', '20'], ['회전수', '800'], ['내려가는 이송', '60']] as const) set(k, v, row('⌀20'));
  box().querySelector<HTMLInputElement>('.cr-set input[type="checkbox"]')!.click();
  await ready();
  expect([body().includes('넓은 쪽이 위입니다.'), untold()]).toEqual([true, []]);
  button('새 문서로 열기').click();
  expect(opened.at(-1)).toContain('(55 DEG PIPE THREAD - TAPER 1 IN 16, WIDE END AT Z-2)');
});
