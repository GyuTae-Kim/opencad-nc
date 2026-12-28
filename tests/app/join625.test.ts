// @vitest-environment jsdom
/**
 * 625차: 「여러 프로그램을 한 파일로 합치기」 상자(src/app/join-ui.ts). 짓는 셈의 답은 tests/join625.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부른다.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { NcPanel, type PanelHost } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';

class FakeWorker {
  onmessage: ((e: { data: ParseResponse }) => void) | null = null;
  postMessage(m: ParseRequest): void {
    queueMicrotask(() => this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {}
}
const cut = (t: number, name: string, d: number, x: number): string => `(T${t} D=${d}. ${name})\nT${t} M6\nG0 G54 X${x}. Y0 S900 M3\nG43 H${t} Z50.\nG1 Z-1. F300\nX${x + 20}.\nG0 Z50.\n`;
const HEAD = '%\nO1\nG21 G90 G17\n';
const A = `${HEAD}${cut(1, 'FACE MILL', 50, 0)}${cut(2, 'END MILL', 10, 0)}M30\n%\n`;
const B = `${HEAD}${cut(1, 'END MILL', 10, 5)}${cut(3, 'FACE MILL', 50, 5)}M30\n%\n`;
const enc = new TextEncoder();
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const button = (label: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!;
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement | HTMLSelectElement>(`:is(input, select)[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const give = async (name: string, text: string): Promise<void> => {
  const n = box().querySelectorAll('.jn-row').length;
  button('다른 프로그램 더하기…').click();
  const input = box().querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [{ name, size: text.length, arrayBuffer: async () => enc.encode(text).buffer }] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect([box().querySelectorAll('.jn-row').length, document.querySelector('.toast')?.textContent ?? '']).toEqual([n + 1, '']));
};
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of el.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return out.filter((x) => /[가-힣]/.test(x)).flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

it('프로그램을 더하면 이름과 지름이 같은 공구를 묻고, 고른 뒤에만 지어 저장한다. 값을 고치거나 빼면 지은 것을 버린다', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  const nc = { dialect: 'fanuc' };
  const d = createDoc('a.nc', A.length, parseForView('a.nc', enc.encode(A), nc as never), nc as never);
  const app = document.createElement('div');
  app.id = 'app';
  const space = app.appendChild(document.createElement('main'));
  document.body.replaceChildren(app);
  const quiet = (): void => {};
  const host = {
    doc: d, viewer: null, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => null, stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet, applyDoc: quiet, selectLine: quiet,
  };
  const p = new NcPanel(host as unknown as PanelHost, space);
  p.show(d);
  p.el.querySelector<HTMLButtonElement>('.place-btn')!.click();
  await vi.waitFor(() => expect(box()).toBeTruthy());
  button('여러 프로그램을 한 파일로 합치기…').click();
  await vi.waitFor(() => expect(box()?.querySelector('h2')?.textContent).toBe('여러 프로그램을 한 파일로 합치기'));
  expect([document.activeElement?.textContent, button('짓고 견주기').disabled]).toEqual(['다른 프로그램 더하기…', true]);

  await give('b.nc', B);
  expect([...box().querySelectorAll('.jn-tool')].map((r) => `${r.querySelector('.k')!.textContent} ${r.querySelector<HTMLSelectElement>('select')!.value}`)).toEqual(['2 · T1 END MILL ø10 ?', '2 · T3 FACE MILL ø50 ?']);
  expect(left(box())).toEqual([]);
  // 고르기 전에는 짓지 않고 그 칸으로 간다
  button('짓고 견주기').click();
  expect([box().querySelector('.rs-why')!.textContent, document.activeElement?.getAttribute('aria-label')]).toEqual(['이름과 지름이 같은 공구가 있습니다. 같은 공구인지 고르십시오.', '2 · T1 END MILL ø10']);
  button('이름과 지름이 같은 것은 모두 같은 공구로').click();
  expect([...box().querySelectorAll<HTMLSelectElement>('.jn-tool select')].map((s) => s.value)).toEqual(['0:2', '0:1']);
  put('2번째 프로그램 놓는 자리 X', '200');
  put('2번째 프로그램 놓는 자리 Y', '0');
  button('짓고 견주기').click();
  const save = button('새 파일로 저장');
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(document.activeElement).toBe(save);
  expect(box().querySelector('.rs-body')!.textContent).toMatch(/공구 교환 4번 → 3번.*낮은 급속이 다른 부품을 지나지 않습니다\./);
  expect([...box().querySelectorAll('table[aria-label="공구와 보정 번호"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' | '))).toEqual(['1 | FACE MILL | T1 | H1 | ', '1 | END MILL | T2 | H2 | ', '2 | END MILL | T1 → T2 | H1 → H2 | ', '2 | FACE MILL | T3 → T1 | H3 → H1 | ']);
  expect([...box().querySelectorAll('.jn-order li')].map((x) => x.textContent)).toEqual(['T1 1 a.nc', 'T2 1 a.nc 2 b.nc', 'T1 2 b.nc']);
  expect([box().querySelectorAll('.pl-fig .jn-box').length, left(box())]).toEqual([2, []]);

  // 도는 각을 넣으면 지은 것을 버린다. 좌표를 옮겨 적어 겹치게 놓으면 말한다
  put('2번째 프로그램 작업 좌표계', 'move');
  expect([save.disabled, box().querySelector('.rs-body')!.textContent]).toEqual([true, '값이 바뀌었습니다. 다시 지으십시오.']);
  put('2번째 프로그램 놓는 자리 X', '10');
  put('2번째 프로그램 도는 각(°)', '90');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(box().querySelector('.rs-body')!.textContent).toMatch(/깎는 자리가 겹칩니다\..*깎는 자리가 겹치는 프로그램이 있어/);
  save.click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  // B의 (5, 0) → (25, 0)은 90도 돌아 (10, 5) → (10, 25)
  expect(new TextDecoder().decode(kept.mock.calls[0]![2])).toMatch(/\(PROGRAM 2 T2\)\r?\nG91 G28 Z0\.\nG90 G17 G21 G40 G49 G80\nG94\nG54\nG21 G90 G17\n(?:\(.*\)\n)?G0 G54 X10\. Y5\. S900 M3/);
  expect([kept.mock.calls[0]![1], box()]).toEqual(['-joined.nc', null]);
});

it('다른 컨트롤러 · 선반은 더할 수 있어도 까닭을 말하고 짓지 않고, 빼면 처음 상태로 돌아간다. Grbl에는 들어가는 단추가 없고 Sinumerik에는 있다(628차)', async () => {
  const { startJoin } = await import('../../src/app/join-ui');
  const { startPlace } = await import('../../src/app/place-ui');
  const open = (text: string, dialect: string): Parameters<typeof startJoin> => {
    const nc = { dialect };
    const d = createDoc('a.nc', text.length, parseForView('a.nc', enc.encode(text), nc as never), nc as never);
    const app = document.createElement('div');
    app.id = 'app';
    document.body.replaceChildren(app);
    return [{ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d];
  };
  startJoin(...open(A, 'haas'));
  await give('lathe.nc', '%\nO7\nG21 G18 G99\nT0101\nG96 S200 M3\nG0 X50. Z2.\nG71 U2. R1.\nG71 P10 Q20 U0.5 W0.1 F0.2\nN10 G0 X20.\nG1 Z-10.\nN20 X50.\nG70 P10 Q20\nM30\n%\n');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.ud-error')?.textContent).toBe('새 파일은 짓지 않았습니다.'));
  expect(box().querySelector('.rs-why')!.textContent).toBe('2 lathe.nc 선반 프로그램입니다. 선반 프로그램끼리만 합칩니다.');
  button('빼기').click();
  expect([box().querySelectorAll('.jn-row').length, button('짓고 견주기').disabled, document.activeElement?.textContent]).toEqual([1, true, '다른 프로그램 더하기…']);
  button('닫기').click();
  for (const [text, dialect, there] of [[A, 'fanuc', true], ['G21 G90\nG1 X9. F90\n', 'grbl', false], ['G54 G71\nT1 M6\nG0 X0 Y0\nG1 X9 F90\nM30\n', 'siemens', true]] as const) {
    startPlace(...open(text, dialect));
    expect(!!box().querySelector('.jn-open')).toBe(there);
  }
});

it('644차: 연 프로그램을 여러 자리에 놓으면 공구를 묻지 않고 한 파일로 짓는다. 건너가는 높이와 자리마다의 원점을 말하고 머리에 적는다', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  const { startJoin } = await import('../../src/app/join-ui');
  const text = A.replaceAll('G0 Z50.\n', 'G0 Z50.\nM9\nM5\nG91 G28 Z0.\nM1\nG90\n');
  const nc = { dialect: 'fanuc' };
  const d = createDoc('a.nc', 1, parseForView('a.nc', enc.encode(text), nc as never), nc as never);
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  startJoin({ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d);
  const told = (): string => box().querySelector('.jn-seats .ce-note')!.textContent!;
  button('자리 놓기').click();
  expect(told()).toBe('넣지 않은 값: 자리의 수(둘부터)');
  put('자리의 수(처음 것까지)', '8');
  put('한 줄에 놓는 수', '4');
  button('자리 놓기').click();
  expect(told()).toBe('넣지 않은 값: X 간격, Y 간격');
  put('자리의 X 간격', '100');
  put('자리의 Y 간격', '80');
  // G59까지 여섯이다: 더 있는지는 묻는다
  button('자리 놓기').click();
  expect([told(), left(box())]).toEqual(['작업 좌표계가 2개 모자랍니다. 기계에 있는 좌표계를 고르거나, 한 좌표계로 옮겨 적으십시오.', []]);
  put('자리의 수(처음 것까지)', '3');
  put('한 줄에 놓는 수', '2');
  button('자리 놓기').click();
  expect([...box().querySelectorAll('.jn-row')].slice(1).map((r) => [...r.querySelectorAll<HTMLInputElement>('input, select')].map((x) => x.value).join(' '))).toEqual(['G55 100 0  0', 'G56 0 80  0']);
  expect(box().querySelectorAll('.jn-tool').length).toBe(0);
  put('3번째 프로그램 원점의 높이 Z', '20');
  put('공구를 바꾸지 않고 자리를 건너가는 높이 Z', '15');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.rs-why')?.textContent).toMatch(/^3 a\.nc 건너가는 높이 Z15이\(가\) 이 자리의 윗면\(Z\d+\)보다 높지 않습니다\.$/));
  // 프로그램이 스스로 올리는 높이 Z50에, 원점이 20 높은 자리까지
  button('프로그램의 안전 높이로').click();
  expect(box().querySelector<HTMLInputElement>('.jn-height input')!.value).toBe('70');
  put('공구를 바꾸지 않고 자리를 건너가는 높이 Z', '40');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  const said = box().querySelector('.rs-body')!.textContent!;
  expect([/공구 교환 6번 → 2번/.test(said), /Z40\(으\)로 자리를 건너간 데 4곳/.test(said), /M1 4개는 뺐습니다/.test(said), /낮은 급속이 다른 부품을 지나지 않습니다/.test(said), /보지 못했습니다: a\.nc/.test(said), left(box())]).toEqual([true, true, true, true, true, []]);
  expect([...box().querySelectorAll('table[aria-label="자리마다의 원점"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' | '))).toEqual(['1 a.nc | G54 | 0 | 0 | 0', '2 a.nc | G55 | 100 | 0 | 0', '3 a.nc | G56 | 0 | 80 | 20']);
  button('새 파일로 저장').click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  const made = new TextDecoder().decode(kept.mock.calls[0]![2]);
  expect(made).toMatch(/^%\r?\nO1\n\(SEAT 1 G54\)\n\(SEAT 2 G55 X100\. Y0\. Z0\.\)\n\(SEAT 3 G56 X0\. Y80\. Z20\.\)\n/);
  // 첫 자리에서 물러나는 줄은 기계 끝이 아니라 정한 높이이고, 길이 보정을 끄지 않는다. 높은 자리에서는 그만큼 낮게 적는다
  expect(made).toContain('G0 Z50.\n(PROGRAM 2 T1)\nG90 G0 Z50.\nG90 G0 G17 G21 G40\nG94\nG55\n');
  expect([made.match(/G28/g)!.length, made.match(/M6/g)!.length, made.match(/^M1$/gm)!.length]).toEqual([2, 2, 2]);
  // 시트와 확인 화면이 머리의 주석을 읽는다
  const { seatNotesIn } = await import('../../src/seat-note');
  const again = parseForView('b.nc', enc.encode(made), nc as never).nc!;
  expect([seatNotesIn(again.source).map((s) => [s.n, s.wcs, ...(s.at ?? [])]), seatNotesIn(d.nc!.source)]).toEqual([[[1, 'G54', 0, 0, 0], [2, 'G55', 100, 0, 0], [3, 'G56', 0, 80, 20]], []]);
});

it('628차: Heidenhain은 프리셋을 나누고, 이름으로 부르는 공구와 DR을 그대로 두고 합친다. 좌표를 옮기는 칸은 없다', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  const { startJoin } = await import('../../src/app/join-ui');
  const part = (x: number, dr: string): string => `BEGIN PGM P MM\nBLK FORM 0.1 Z X+0 Y+0 Z-9\nBLK FORM 0.2 X+60 Y+9 Z+0\nCYCL DEF 247 DATUM SETTING Q339=+1\nTOOL CALL "MILL_10" Z S900 ${dr}\nL X+${x} Y+0 R0 FMAX M3\nL Z+50 R0 FMAX\nL Z-1 F300\nL X+${x + 9}\nL Z-1 R0 FMAX M91\nM30\nEND PGM P MM\n`;
  const d = createDoc('a.h', 1, parseForView('a.h', enc.encode(part(0, 'DR+0.1')), {} as never), {} as never);
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  startJoin({ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d);
  await give('b.h', part(20, 'DR-0.2'));
  const labels = [...box().querySelectorAll('.jn-row [aria-label]')].map((x) => x.getAttribute('aria-label'));
  expect([labels.includes('2번째 프로그램 작업 좌표계'), labels.some((x) => /도는 각/.test(x!)), !!box().querySelector('[aria-label="줄 번호"]')]).toEqual([true, false, false]);
  button('이름과 지름이 같은 것은 모두 같은 공구로')?.click();
  put('2번째 프로그램 작업 좌표계', 'move');
  put('2번째 프로그램 놓는 자리 X', '10');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.rs-why')?.textContent).toMatch(/좌표를 옮기거나 돌려 적지 않습니다/));
  put('2번째 프로그램 작업 좌표계', 'PRESET 2');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  const said = box().querySelector('.rs-body')!.textContent!;
  expect([/공구 교환 2번 → 1번/.test(said), /PRESET 1 → PRESET 2/.test(said), [...box().querySelectorAll('.jn-order li')].map((x) => x.textContent), left(box())]).toEqual([true, true, ['MILL_10 1 a.h 2 b.h'], []]);
  button('새 파일로 저장').click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  const text = new TextDecoder().decode(kept.mock.calls[0]![2]);
  expect(text.match(/BLK FORM|END PGM|DR[-+][\d.]+|Q339=\+\d+/g)).toEqual(['BLK FORM', 'BLK FORM', 'Q339=+1', 'DR+0.1', 'Q339=+2', 'Q339=+2', 'DR-0.2', 'END PGM']);
});

it('628차: 번호를 옮긴 공구도 제 반지름으로 다른 부품을 지나는지 본다', async () => {
  const { startJoin } = await import('../../src/app/join-ui');
  const one = (name: string, more: string): string => `${HEAD}(T1 D=10. ${name})\nT1 M6\nG0 G54 X0. Y0 S900 M3\nG43 H1 Z50.\nG1 Z-3. F300\nX20.\n${more}G0 Z50.\nM30\n%\n`;
  const nc = { dialect: 'fanuc' };
  const a = one('END MILL', '');
  const d = createDoc('a.nc', a.length, parseForView('a.nc', enc.encode(a), nc as never), nc as never);
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  startJoin({ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d);
  // 앞 부품의 깎는 자리는 Y 5까지다. 그보다 낮은 높이에서 급속으로 Y 8(40 − 32)까지 오면 반지름 5의 공구가 닿는다
  await give('b.nc', one('BALL MILL', 'G1 Z-4.\nG0 Y-32.\n'));
  put('2번째 프로그램 작업 좌표계', 'G55');
  put('2번째 프로그램 놓는 자리 X', '0');
  put('2번째 프로그램 놓는 자리 Y', '40');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  expect(box().querySelector('.rs-body')!.textContent).toMatch(/급속이 다른 부품을 지나는 줄 1개.*G0 Y-32\. 2 → 1/);
});

it('630차: 변수 때문에 공구마다 모으지 못하면 까닭과 함께 펼치는 단추를 보이고, 누르면 풀어 적은 것으로 짓는다', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  const { startJoin } = await import('../../src/app/join-ui');
  // 드릴(T2)이 되풀이로 세 구멍을 내고, 밀(T1)이 뒤를 잇는다. 두 프로그램이 같은 변수를 쓴다
  const part = (x: number): string => `G17 G90 G54 G71\nT1 M6 ;MILL D10\nS900 M3\nG0 X${x} Y0\nZ20\nG1 Z-1 F200\nX${x + 20}\nG0 Z50\nSUPA G0 Z0 D0\nT2 M6 ;DRILL D5\nS800 M3\nR1=0\nLOOP:\nG0 X=R1*10+${x} Y5\nZ2\nG1 Z-3 F80\nG0 Z20\nR1=R1+1\nIF R1<3 GOTOB LOOP\nSUPA G0 Z0 D0\nM30\n`;
  const nc = { dialect: 'siemens' };
  const d = createDoc('a.mpf', 1, parseForView('a.mpf', enc.encode(part(0)), nc as never), nc as never);
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  startJoin({ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d);
  await give('b.mpf', part(100));
  button('이름과 지름이 같은 것은 모두 같은 공구로')?.click();
  for (const el of box().querySelectorAll<HTMLSelectElement>('.jn-tool select')) if (el.value === '?' || !el.value) [el.value] = [`0:${/T(\d)/.exec(el.getAttribute('aria-label')!)![1]}`, el.dispatchEvent(new Event('change'))];
  const flat = '이 프로그램을 펼쳐서 다시 짓기';
  button('짓고 견주기').click();
  for (const k of [1, 2]) {
    await vi.waitFor(() => expect([box().querySelector('.rs-why b')?.textContent, !!button(flat)]).toEqual([`${k} ${'ab'[k - 1]}.mpf`, true]));
    expect(left(box())).toEqual([]);
    button(flat).click();
  }
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  const said = box().querySelector('.rs-body')!.textContent!;
  expect([/공구 교환 4번 → 2번/.test(said), said.match(/부프로그램과 변수를 풀어 적은 것을 합쳤습니다/g)?.length, left(box())]).toEqual([true, 2, []]);
  button('새 파일로 저장').click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  const text = new TextDecoder().decode(kept.mock.calls[0]![2]);
  expect([/R1|GOTOB/.test(text.replace(/;.*/g, '')), text.match(/X=?12\d/g)]).toEqual([false, ['X120', 'X=120']]);
});

it('630차: 첫 프로그램이 좌표계를 적지 않았으면 G54를 적었다고 말하고, 다시 돌리면 달라지는 줄은 까닭을 말하고 저장하지 않는다', async () => {
  const { startJoin } = await import('../../src/app/join-ui');
  const part = (x: string, head = ''): string => `${head}G21 G90\nT1 M6\nG0 X0. Y0. S900 M3\nG43 H1 Z50.\nG1 Z-1. F90\nX${x}\nG0 Z50.\nM30\n`;
  const nc = { dialect: 'fanuc' };
  const start = (t: string): void => {
    const app = document.createElement('div');
    app.id = 'app';
    document.body.replaceChildren(app);
    const d = createDoc('a.nc', 1, parseForView('a.nc', enc.encode(t), nc as never), nc as never);
    startJoin({ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d);
  };
  start(part('9.'));
  await give('b.nc', part('8.'));
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  expect([/앱이 읽은 대로 파일의 맨 앞에 적었습니다: G54\./.test(box().querySelector('.rs-body')!.textContent!), left(box())]).toEqual([true, []]);
  start(part('#500'));
  await give('b.nc', part('8.', '#500=20.\n'));
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.rs-why')?.textContent).toMatch(/^1 a\.nc 6번 줄 X#500 지은 파일을 이어서 다시 돌리면 이 줄이 처음과 다르게 움직입니다/));
  expect([button('새 파일로 저장').disabled, left(box())]).toEqual([true, []]);
});
