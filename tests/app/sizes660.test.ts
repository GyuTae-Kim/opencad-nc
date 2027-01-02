// @vitest-environment jsdom
/**
 * 660차: 가공 짓기 상자의 치수표와 일감 — 표에서 지은 글이 손으로 넣은 글과 글자까지 같은지, 짓지 않는 규격의 까닭, 값이 바뀌면 지우는 것, 저장했다 다시 연 일감, 모르는 칸. 그리고 더브테일의 칸.
 * 셈은 tests/sizes660.test.ts에 있고, 무작위 일감의 견줌은 README의 660차 문단에 있다.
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
const saved: { name: string; blob: Blob }[] = [];
const blobs = new Map<string, Blob>();
const host = { openBuffer: (_: string, data: ArrayBuffer) => void opened.push(new TextDecoder().decode(data)) };
const box = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('.ud-box')].at(-1)!;
const sizes = (): HTMLElement => box().querySelector<HTMLElement>('.cr-sizes')!;
const button = (t: string, root: HTMLElement = box()): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === t)!;
const put = (el: Element, v: string): void => {
  (el as HTMLInputElement).value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const pick = (label: string, v: string): void => put(box().querySelector(`select[aria-label="${label}"]`)!, v);
const key = (id: string, k: string): HTMLInputElement => box().querySelector<HTMLInputElement>(`[data-in="${id}"] input[data-key="${k}"]`)!;
const SOON = { interval: 5, timeout: 10_000 };
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const ready = (): Promise<unknown> => vi.waitFor(() => expect([button('새 문서로 열기').disabled, button('새 문서로 열기').disabled && body()]).toEqual([false, false]), SOON);
const column = (path: string, into = ''): void => {
  button('규격마다 달라질 칸 고르기')?.click();
  pick('규격마다 달라질 칸', path);
  if (into) pick('넣을 열', into);
  button('치수표에 더하기').click();
};
const paste = (el: HTMLElement, text: string): void => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: () => text } });
  el.dispatchEvent(e);
};
const give = (name: string, text: string): void => {
  const input = [...document.querySelectorAll<HTMLInputElement>('input[type=file]')].at(-1)!;
  const bytes = new TextEncoder().encode(text);
  Object.defineProperty(input, 'files', { value: [{ name, size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer) }] });
  input.dispatchEvent(new Event('change'));
};
const textOf = (b: Blob): Promise<string> => new Promise((ok) => {
  const r = new FileReader();
  r.onload = () => ok(new TextDecoder('utf-8', { ignoreBOM: true }).decode(r.result as ArrayBuffer));
  r.readAsArrayBuffer(b);
});
const keep = async (t: string): Promise<{ name: string; text: string }> => {
  const n = saved.length;
  button(t).click();
  await vi.waitFor(() => expect(saved.length).toBe(n + 1), SOON);
  return { name: saved[n]!.name, text: await textOf(saved[n]!.blob) };
};
const rows = (): string[][] => [...sizes().querySelectorAll('table[aria-label="규격마다 지은 것"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));
/** 네 언어로 옮겨지지 않는 글. 번역층은 마디를 통째로 옮기고 틀이 잡은 값은 그대로 두므로, 치수표와 일감의 글은 그 꼴로 본다 */
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const [own, out]: [string[], string[]] = [[], []];
  while (walk.nextNode()) {
    const at = walk.currentNode.parentElement!;
    if (!at.closest('[translate="no"]')) (at.closest('.cr-sizes, .cr-job') && !at.closest('.rs-body') ? own : out).push(walk.currentNode.textContent!);
  }
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) for (const a of ['aria-label', 'placeholder']) out.push(x.getAttribute(a) ?? '');
  const left = (l: string[], ui: boolean): string[] => [...new Set(l.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((c) => (/[가-힣]/.test(translate(x, c, ui)) ? [`${c}: ${x}`] : [])));
  return [...left(own, false), ...left(out, true)];
};
const tool = (call: string, dia: number) => ({ call, dia, spin: 2000, feed: 600, plunge: 200 });
const pocket = { id: 4, kind: 'pocket', ...tool('1', 10), x: 50, y: 30, w: 40, l: 30, r: 6, turn: 0, floor: -5, down: 2.5, side: 5, leave: 0, under: 0, angle: 5 };
const bolt = { id: 9, kind: 'bolt', ...tool('3', 6), x: 50, y: 30, w: 52, n: 4, start: 45, floor: -14, cycle: 'drill' };
const stock = { x: 100, y: 60, top: 0, bottom: -12, safe: 30, gap: 1, clear: 2, origin: 'corner' };
const begin = (mm: object): void => {
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'fanuc', wcs: 'G54', mm: { ...stock, ...mm } }));
  startCraft(host as never);
};

beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    blobs.set(`blob:${blobs.size}`, b as Blob);
    return `blob:${blobs.size - 1}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: blobs.get(this.href)! });
  });
  localStorage.clear();
  document.body.innerHTML = '<div id="app"><main></main></div>';
  begin({ parts: [pocket, bolt] });
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

let zip = '';
it('표에서 지은 글은 그 치수를 손으로 넣어 지은 글과 머리의 규격의 줄만 다르고, 빈 칸 · 같은 이름 · 받지 않는 값의 규격은 까닭을 말하고 짓지 않는다', async () => {
  await ready();
  expect(sizes().textContent).toContain('컨트롤러와 홈의 꼴처럼 다른 칸까지 바꾸는 것은 열로 두지 못합니다.');
  column('#4/w');
  column('job/bottom');
  expect([...sizes().querySelectorAll('thead input')].map((e) => (e as HTMLInputElement).value)).toEqual(['가로', '바닥 Z']);
  put(sizes().querySelector('thead input')!, 'W');
  button('규격 더하기').click();
  // 표보다 넓으면 하나도 넣지 않는다
  paste(sizes().querySelector<HTMLElement>('.cr-size-name')!, 'A\t1\t2\t3\r\n');
  expect([sizes().textContent!.includes('넘치는 열: 1개'), sizes().querySelector<HTMLInputElement>('.cr-size-name')!.value]).toEqual([true, '']);
  paste(sizes().querySelector<HTMLElement>('.cr-size-name')!, 'A44\t44\t-12\r\nb50\t50,5\t-20\r\nC\t\t-12\r\nD\t-44\t-12\r\na44\t46\t-12\r\nE\t450\t-12\r\n대형\t44\t-12\r\n');
  button('규격마다 짓기').click();
  await vi.waitFor(() => expect(sizes().textContent).toContain('짓고 다시 읽어 확인한 규격은 2 / 7입니다.'), SOON);
  const got = rows();
  expect(got.map((r) => [r[0], r[2], r[3], r[1]!.startsWith('지었습니다')])).toEqual([['기준의 값', '40', '-12', true], ['A44', '44', '-12', false], ['B50', '50.5', '-20', true], ['C', '—', '-12', false], ['D', '-44', '-12', false], ['A44', '46', '-12', false], ['E', '450', '-12', true], ['대형', '44', '-12', false]]);
  expect([got[1]![1], got[3]![1], got[4]![1], got[7]![1]].map((t, k) => t!.includes(['같은 이름의 규격이 또 있습니다.', 'W: 빈 칸입니다. 기준의 값으로 채우지 않습니다.', 'W: 상자의 칸이 이 값을 받지 않습니다.', '영문자와 숫자, - _ . + 만'][k]!))).toEqual([true, true, true, true]);
  // 소재만 두꺼워져 구멍이 막힘(−14까지), 열 배의 폭, 소재 밖으로 나간 포켓
  expect([got[2]![1], got[6]![1]].map((t, k) => [['2번 가공은 기준에서는 바닥을 뚫었는데 이 규격에서는 6 남습니다.'], ['W: 450은(는) 기준(40)의 11.3배입니다.', '1번 가공의 포켓은 기준에서는 소재 안이었는데 이 규격에서는 소재의 옆으로 175 나갑니다.']][k]!.filter((w) => !t!.includes(w)))).toEqual([[], []]);
  // 기준과 다른 값만 굵다
  expect([...sizes().querySelectorAll('table[aria-label="규격마다 지은 것"] tbody td.num b')].map((e) => e.textContent)).toEqual(['44', '50.5', '-20', '—', '-44', '46', '450', '44']);
  expect(untold()).toEqual([]);
  const file = await keep('모두 압축 파일 하나로 저장');
  zip = file.text;
  expect([file.name, ...zip.matchAll(/craft-[A-Z0-9]+\.nc(?=%)/g)].map(String)).toEqual(['craft-sizes.zip', 'craft-B50.nc', 'craft-E.nc']);
  // 손으로: 폭과 소재의 바닥만 고친다
  put(key('#4', 'w'), '50.5');
  expect([rows().length, sizes().textContent!.includes('값이 바뀌어 규격마다 지은 것을 지웠습니다.')]).toEqual([0, true]);
  put(key('job', 'bottom'), '-20');
  await ready();
  button('새 문서로 열기').click();
  await vi.waitFor(() => expect(opened.length).toBe(1), SOON);
  const from = zip.indexOf('craft-B50.nc%') + 'craft-B50.nc'.length;
  const own = zip.slice(from, zip.indexOf('M30\r\n%\r\n', from) + 8);
  expect(own.replace('(SIZE B50)\r\n(W = 50.5)\r\n(DIM 2 = -20)\r\n', '')).toBe(opened[0]);
});

it('가공을 옮겨도 열이 따라가고, 빼면 없어졌다고 말한다. 잘못 적은 칸이 있으면 앞의 값으로 지은 글을 내지 않는다', async () => {
  begin({ parts: [pocket, bolt], table: { cols: [{ name: 'W', to: ['#4/w'] }, { name: 'D', to: ['#9/floor'] }], rows: [{ name: 'A', cells: ['44', '-13'] }] } });
  await ready();
  box().querySelector<HTMLButtonElement>('[data-in="#4"] .cr-down')!.click();
  expect([...sizes().querySelectorAll('.cr-size-to')].map((e) => e.textContent)).toEqual(['2번 가공 · 네모 포켓 · 가로(mm)', '1번 가공 · 볼트 원의 구멍 · 구멍의 깊이 Z(공구 끝)']);
  const w = key('#4', 'w');
  put(w, '-5');
  await vi.waitFor(() => expect([body(), button('새 문서로 열기').disabled]).toEqual(['잘못 적은 칸이 있어 짓지 않았습니다.가로', true]), SOON);
  button('규격마다 짓기').click();
  expect(sizes().textContent).toContain('상자에 잘못 적은 칸이 있어 짓지 않았습니다.');
  button('일감 저장').click();
  expect(box().querySelector('.cr-job-told')!.textContent).toContain('상자에 잘못 적은 칸이 있어 저장하지 않았습니다.');
  put(w, '40');
  await ready();
  box().querySelector<HTMLButtonElement>('[data-in="#9"] .cr-out')!.click();
  expect(sizes().querySelectorAll('.cr-size-to')[1]!.textContent).toBe('없어진 칸');
  // 새로 더한 가공은 뺀 가공의 번호를 받지 않는다
  button('볼트 원의 구멍').click();
  expect([box().querySelector('[data-in="#10"]') !== null, sizes().querySelectorAll('.cr-size-to')[1]!.textContent]).toEqual([true, '없어진 칸']);
  button('규격마다 짓기').click();
  expect(sizes().textContent).toContain('가리키던 칸이 없어진 열이 있어 짓지 않았습니다.');
});

it('661차: 칸에 적은 식은 나온 값으로 짓고, 적은 식과 값을 함께 보인다. 읽히지 않는 식의 규격은 까닭을 말하고 짓지 않으며, 열의 이름을 바꾸면 식도 따라간다', async () => {
  button('닫기').click();
  begin({ parts: [pocket, bolt], table: { cols: [{ name: 'W', to: ['#4/w'] }, { name: 'D', to: ['job/bottom'] }], rows: [{ name: 'A', cells: ['101 / 2', '-(W × 2 - 1) ÷ 5'] }, { name: 'B', cells: ['D', 'W'] }, { name: 'C', cells: ['44', '-Q'] }, { name: 'D', cells: ['', '-W'] }] } });
  await ready();
  const shown = (): string[] => [...sizes().querySelectorAll('.cr-size-eq')].map((e) => e.textContent!);
  expect([shown(), ...sizes().querySelectorAll<HTMLInputElement>('tr[data-row] input')].map((e) => (Array.isArray(e) ? e : e.getAttribute('aria-invalid')))).toEqual([['= 50.5', '= -20', '', '', '', '', '', ''], null, null, null, null, 'true', 'true', null, null, 'true', null, null, 'true']);
  expect(['C · D: 이 표에 없는 이름입니다: Q', 'B · W: 식들이 서로를 불러 값이 정해지지 않습니다.', 'D · D: 식이 부른 열의 칸이 비어 있습니다: W'].filter((w) => !sizes().querySelector('.cr-size-said')!.textContent!.includes(w))).toEqual([]);
  put(sizes().querySelector('thead input')!, 'WIDE');
  expect([...sizes().querySelectorAll<HTMLInputElement>('tr[data-row="0"] input')].map((e) => e.value)).toEqual(['A', '101 / 2', '-(WIDE × 2 - 1) ÷ 5']);
  button('규격마다 짓기').click();
  await vi.waitFor(() => expect(sizes().textContent).toContain('짓고 다시 읽어 확인한 규격은 1 / 4입니다.'), SOON);
  expect(rows().slice(1).map((r) => [r[0], r[2], r[3], r[1]!.startsWith('지었습니다')])).toEqual([['A', '50.5101 / 2', '-20-(WIDE × 2 - 1) ÷ 5', true], ['B', 'D', 'WIDE', false], ['C', '44', '-Q', false], ['D', '—', '-WIDE', false]]);
  expect(untold()).toEqual([]);
  // 손으로 넣어 지은 것(첫 시험의 B50)과 같은 글이고, 목록에는 값을 칸에, 식을 끝에 적는다
  const { text } = await keep('모두 압축 파일 하나로 저장');
  const own = text.slice(text.indexOf('craft-A.nc%') + 10, text.indexOf('M30\r\n%\r\n') + 8);
  expect(own.replace('(SIZE A)\r\n(WIDE = 50.5)\r\n(D = -20)\r\n', '')).toBe(opened[0]);
  expect(/\r\nA,50\.5,-20,craft-A\.nc,[^\r]*WIDE: 101 \/ 2 = 50\.5 \/ D: -\(WIDE × 2 - 1\) ÷ 5 = -20/.exec(text)).not.toBeNull();
});

it('662차: 클램프의 자리와 고르는 칸도 열이 된다. 번호 없는 옛 일감에는 번호를 달고, 앞의 클램프를 빼도 열이 제 클램프를 가리키며, 뺀 번호는 다시 쓰지 않는다. 고르는 칸은 상자에 나오는 이름만 받는다', async () => {
  button('닫기').click();
  const clamp = (x0: number, x1: number) => ({ x0, x1, y0: 25, y1: 35, top: 8 });
  begin({ parts: [pocket, bolt], hold: { one: { clamps: [clamp(-20, 2), clamp(96, 120)] } } });
  await ready();
  const told = (): (string | null)[] => [...sizes().querySelectorAll('.cr-size-to')].map((e) => e.textContent);
  column('hold/clamp#2/x0');
  column('#4/way');
  column('#9/cycle');
  expect(told()).toEqual(['고정구와 홀더 · 클램프 2 · 왼쪽 X', '1번 가공 · 네모 포켓 · 도는 쪽적을 수 있는 이름: 하향 / 상향', '2번 가공 · 볼트 원의 구멍 · 구멍을 내는 법적을 수 있는 이름: 자리파기 / 드릴 / 깊은 구멍(나눠 들어감)']);
  const clamps = (): string[] => [...box().querySelectorAll('[data-in^="clamp#"]')].map((e) => e.getAttribute('data-in')!);
  const held = (t: string): HTMLButtonElement => [...box().querySelector('[aria-label="고정구와 홀더"]')!.querySelectorAll('button')].find((b) => b.textContent === t)!;
  held('빼기').click();
  held('클램프 더하기').click();
  expect([clamps(), told()[0]]).toEqual([['clamp#2', 'clamp#3'], '고정구와 홀더 · 클램프 1 · 왼쪽 X']);
  [...box().querySelectorAll<HTMLElement>('[data-in="clamp#3"] button')][0]!.click();
  held('클램프 더하기').click();
  expect(clamps()).toEqual(['clamp#2', 'clamp#4']);
  [...box().querySelectorAll<HTMLElement>('[data-in="clamp#4"] button')][0]!.click();
  // 깊은 구멍으로 바꾸면 한 번에 들어가는 깊이가 비어 있다
  put(box().querySelector('[data-in="#9"] select')!, 'peck');
  put(key('#9', 'q'), '3');
  put(box().querySelector('[data-in="#9"] select')!, 'drill');
  button('규격 더하기').click();
  paste(sizes().querySelector<HTMLElement>('.cr-size-name')!, 'A\t97\t상향\t깊은 구멍(나눠 들어감)\r\nB\t96\t하향\t드릴\r\nC\t96\tclimb\t드릴\r\nD\t40\t하향\t드릴\r\n');
  expect([...sizes().querySelectorAll<HTMLInputElement>('tr[data-row] input')].map((e) => e.getAttribute('aria-invalid')).flatMap((v, k) => (v ? [k] : []))).toEqual([10]);
  button('규격마다 짓기').click();
  await vi.waitFor(() => expect(sizes().textContent).toContain('짓고 다시 읽어 확인한 규격은 2 / 4입니다.'), SOON);
  expect(rows().slice(3).map((r) => r[1]!.slice(0, 90))).toEqual([expect.stringContaining('고를 수 있는 이름이 아닙니다. 이 가운데 하나를 글자 그대로 적으십시오: 하향 / 상향'), expect.stringContaining('클램프 1')]);
  // 이름들은 이미 화면의 말로 나온다
  expect(untold().filter((t) => !t.endsWith(': 하향 / 상향'))).toEqual([]);
  const { text } = await keep('모두 압축 파일 하나로 저장');
  const own = (n: string): string => text.slice(text.indexOf(`craft-${n}.nc%`), text.indexOf('M30\r\n%\r\n', text.indexOf(`craft-${n}.nc%`)));
  expect([own('A'), own('B')].map((t) => [/\((DIM 2 = [^)]*)\)/.exec(t)![1], /\((DIM 3 = [^)]*)\)/.exec(t)![1], /\(CHECKED - CLAMP 1 (X[\d.]+)/.exec(t)![1], /G8[13]/.exec(t)![0]])).toEqual([['DIM 2 = UP', 'DIM 3 = PECK', 'X97', 'G83'], ['DIM 2 = CLIMB', 'DIM 3 = DRILL', 'X96', 'G81']]);
});

it('일감을 저장했다 다시 열면 상자와 표가 그대로이고, 모르는 칸이 있으면 열지 않고 모두 보인다. 빼고 연 것은 되돌릴 수 있다', async () => {
  button('닫기').click();
  begin({ name: '브래킷', parts: [pocket, bolt], table: { cols: [{ name: 'W', to: ['#4/w'] }, { name: '바닥 Z', to: ['job/bottom'] }], rows: [{ name: 'B50', cells: ['50,5', '-20'] }] } });
  await ready();
  const file = await keep('일감 저장');
  expect(file.name).toBe('브래킷.ncjob.json');
  button('닫기').click();
  begin({ parts: [bolt] });
  await ready();
  button('일감 열기').click();
  give('a.json', file.text);
  await vi.waitFor(() => expect(box().querySelector('.cr-job-told')!.textContent).toContain('연 일감: 브래킷'), SOON);
  await ready();
  expect((JSON.parse(localStorage.getItem('opencad-nc.craft')!) as { mm: object }).mm).toEqual((JSON.parse(file.text) as { values: object }).values);
  button('규격마다 짓기').click();
  await vi.waitFor(() => expect(rows().length).toBe(2), SOON);
  const again = (await keep('모두 압축 파일 하나로 저장')).text;
  const nc = (t: string): string => t.slice(t.indexOf('craft-B50.nc%'), t.indexOf('M30\r\n%\r\n', t.indexOf('craft-B50.nc%')));
  expect(nc(again).replace('(DIM 2', '')).toBe(nc(zip).replace('(DIM 2', ''));
  // 새 앱의 일감: 모르는 가공과 모르는 칸
  const odd = JSON.parse(file.text) as { values: { parts: Record<string, unknown>[] } };
  Object.assign(odd.values.parts[1]!, { kind: 'wave', teeth: 4 });
  button('일감 열기').click();
  give('b.json', JSON.stringify(odd));
  const told = (): string => box().querySelector('.cr-job-told')!.textContent!;
  await vi.waitFor(() => expect(told()).toContain('이 일감에는 이 앱이 모르는 칸이 있어 열지 않았습니다.'), SOON);
  expect([told().includes('parts[2].kind: wave → face'), told().includes('parts[2].teeth: 4'), box().querySelector('[data-in="#9"]') !== null]).toEqual([true, true, true]);
  button('모르는 칸을 빼고 열기').click();
  await vi.waitFor(() => expect(told()).toContain('이 앱이 모르는 칸을 빼고 열었습니다.'), SOON);
  expect(box().querySelector('[data-in="#9"]')!.textContent).toContain('윗면 깎기');
  button('열기 전의 값으로 되돌리기').click();
  await vi.waitFor(() => expect(box().querySelector('[data-in="#9"]')!.textContent).toContain('볼트 원의 구멍'), SOON);
  button('일감 열기').click();
  give('c.json', '{"a":1}');
  await vi.waitFor(() => expect(told()).toBe('이 앱이 저장한 일감 파일이 아닙니다.'), SOON);
  // 662차: 3D 모형의 다듬기를 모두 채운 일감은 모르는 칸 없이 그대로 열린다
  const scan = { h: 7, dia: 6, nose: 1, spin: 9000, feed: 1500, plunge: 400, top: 0, floor: -9, step: 0.5, high: null, leave: 0.1, tol: 0.02, most: 2, rough: 0.5, angle: 45, x0: 1, y0: 2, x1: 30, y1: 20, call: '7', shape: 'bull', along: 'y', way: 'climb', link: 'lift', area: 'box' };
  const fine = JSON.parse(file.text) as { values: { parts: object[] } };
  fine.values.parts.push({ ...fine.values.parts[0], id: 8, kind: 'scan', scan });
  button('일감 열기').click();
  give('fine.json', JSON.stringify(fine));
  await vi.waitFor(() => expect(told()).toContain('연 일감: 브래킷'), SOON);
  expect((JSON.parse(localStorage.getItem('opencad-nc.craft')!) as { mm: { parts: { scan: object }[] } }).mm.parts.at(-1)!.scan).toEqual(scan);
  // 칸이 받지 않는 값이 든 일감: 쳐 넣은 것과 같이 그 칸을 짚고 짓지 않는다
  const wide = JSON.parse(file.text) as { values: Record<string, unknown> };
  wide.values.x = -4;
  button('일감 열기').click();
  give('d.json', JSON.stringify(wide));
  await vi.waitFor(() => expect(body()).toBe(`잘못 적은 칸이 있어 짓지 않았습니다.${key('job', 'x').getAttribute('aria-label')}`), SOON);
  expect([key('job', 'x').value, key('job', 'x').getAttribute('aria-invalid'), button('새 문서로 열기').disabled, untold()]).toEqual(['-4', 'true', true, []]);
});

it('더브테일: 빈 것을 말하고, 윗면의 폭과 핀 사이를 보이고, 가공 둘로 지은 글을 낸다', async () => {
  button('닫기').click();
  begin({ parts: [{ id: 1, kind: 'slot', slot: { shape: 'dove', by: 'ends', mean: 'mid', a: 'open', b: 'open', x0: 0, y0: 30, x1: 100, y1: 30, headWide: 30, slant: 60, floor: -5, top: 0, down: 3, under: 0, wide: 18, ...tool('6', 12), flute: 20, side: 5, enter: 'plunge', tcall: '7', tdia: 16, tipr: 0.4, tall: 8, tspin: 800, tfeed: 120, tplunge: 60, tside: 2 } }] });
  await vi.waitFor(() => expect(body()).toContain('1번 가공: 옆면마다 다듬질로 걷을 살'), SOON);
  const card = (): string => box().querySelector('.cr-card')!.textContent!;
  put(key('#1', 'tskin'), '0.1');
  put(key('#1', 'pin'), '8');
  expect(card()).toContain('지름 8의 핀은 굵어서 옆면이 아니라 윗면의 귀에 닿습니다. 지름 6.667 이하여야 합니다.');
  put(key('#1', 'pin'), '0.7');
  expect(card()).toContain('지름 0.8보다 굵어야 합니다.');
  put(key('#1', 'pin'), '6');
  put(key('#1', 'high'), '0.05');
  put(key('#1', 'low'), '-0.05');
  expect(['더브테일의 윗면의 폭은 24.226입니다.', '핀과 핀 사이는 13.608입니다(공차 안은 13.558 ~ 13.658).', '커터의 날은 자루 쪽 끝에서 지름 7.348입니다.'].filter((t) => !card().includes(t))).toEqual([]);
  await ready();
  expect(['바닥의 폭 30, 윗면의 폭 24.226, 각 60도입니다.', '뾰족한 귀의 지름을 16.586(으)로 셈했습니다(재어 본 지름 16, 끝의 둥근 반지름 0.4).', '더브테일의 옆면'].filter((t) => !body().includes(t))).toEqual([]);
  // 커터(16.586)가 곧은 홈(18)보다 가늘면 가운데에서는 살에 닿지 않는다
  expect(body()).not.toContain('가운데를 지날 때');
  put(key('#1', 'wide'), '14');
  await vi.waitFor(() => expect(body()).toContain('가운데를 지날 때 한쪽에서 1.293까지 먹습니다.'), SOON);
  put(key('#1', 'wide'), '18');
  await vi.waitFor(() => expect(body()).not.toContain('가운데를 지날 때'), SOON);
  await ready();
  expect(untold()).toEqual([]);
  // 두 번 물리는 일감에서는 짓지 않는다고 말한다
  pick('물리는 횟수', 'two');
  await vi.waitFor(() => expect(body()).toContain('더브테일은 두 번 물리는 일감에서 아직 짓지 않습니다'), SOON);
});

it('선반: 계단의 지름과 길이로 규격마다 짓고, 지을 수 없는 규격은 상자가 하던 말을 그대로 적는다', async () => {
  button('닫기').click();
  const t = (call: number, r: number) => ({ call, r, speed: 1200, feed: 0.2 });
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ lathe: true }));
  localStorage.setItem('opencad-nc.craft.turn', JSON.stringify({ dialect: 'haas', wcs: 'G54', mm: { outer: 36, inner: 0, front: 0, length: 90, grip: 25, gap: 1, clear: 2, safeX: 100, safeZ: 50, face: 0, out: [{ id: 1, dia: 20, z: -15, root: 0.8 }, { id: 2, dia: 30, z: -30, root: 0.8 }], parts: [{ id: 3, kind: 'rough-out', ...t(1, 0.8), down: 2, leave: 0.2 }, { id: 4, kind: 'finish-out', ...t(2, 0.4), down: 1 }], table: { cols: [{ name: 'D1', to: ['shape/#1/dia'] }, { name: 'L', to: ['shape/#2/z'] }], rows: [{ name: 'S22', cells: ['22', '-40'] }, { name: 'S32', cells: ['32', '-30'] }] } } }));
  startCraft(host as never);
  await ready();
  expect([...sizes().querySelectorAll('.cr-size-to')].map((e) => e.textContent)).toEqual(['다 깎은 모양 · 바깥 모양 · 1번째 계단 · 지름(mm)', '다 깎은 모양 · 바깥 모양 · 2번째 계단 · 끝의 Z']);
  button('규격마다 짓기').click();
  await vi.waitFor(() => expect(rows().length).toBe(3), SOON);
  expect([rows()[1]![1]!.startsWith('지었습니다'), rows()[2]![1]!.includes('척 쪽으로 가며 들어가는 모양입니다')]).toEqual([true, true]);
  const { text } = await keep('모두 압축 파일 하나로 저장');
  expect([text.includes('(SIZE S22)\r\n(D1 = 22)\r\n(L = -40)\r\n(STOCK D36'), text.includes('craft-S32')]).toEqual([true, false]);
  expect(untold()).toEqual([]);
});
