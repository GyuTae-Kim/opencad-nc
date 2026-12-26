// @vitest-environment jsdom
/**
 * 627차: 「프로그램 펼치기와 나누기」 상자(src/app/unfold-ui.ts). 짓는 셈의 답은 tests/unfold627.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부른다.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

function tab(text: string, name: string, nc: object, extra: { name: string; bytes: Uint8Array }[] = []): HTMLButtonElement {
  const bytes = new TextEncoder().encode(text);
  const d = createDoc(name, bytes.length, parseForView(name, bytes.slice(), nc as never, undefined, extra), nc as never);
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
  return p.el.querySelector<HTMLButtonElement>('.place-btn')!;
}
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const find = (label: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!;
const field = (label: string): HTMLInputElement | HTMLSelectElement => box().querySelector<HTMLInputElement | HTMLSelectElement>(`:is(input, select)[aria-label="${label}"]`)!;
const put = (label: string, v: string): void => {
  field(label).value = v;
  field(label).dispatchEvent(new Event('change'));
};
const box2 = (label: string): HTMLInputElement => [...box().querySelectorAll<HTMLElement>('.re-check')].find((x) => x.textContent === label)!.querySelector('input')!;
const why = (): string[] => [...box().querySelectorAll('.rs-why li')].map((x) => x.textContent!);
const rows = (): string[] => [...box().querySelectorAll('.uf-text li')].map((x) => [...x.children].map((c) => c.textContent).join(' | '));
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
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

const MILL = '%\nO1 (PART)\nG21 G90 G54\nT1 M6\nS900 M3\n#1=2\nG0 X0 Y0\nG43 H1 Z20.\nM98 P2 L#1\nG0 Z20.\nT2 M6\nS800 M3\nG0 X5. Y5.\nG43 H2 Z20.\nM77\nG1 Z-1. F80\nG0 Z20.\nM30\nO2\nG91 G1 Z-9. F100\nG90 G0 Z20.\nM99\n%\n';

describe('펼치고 나누는 상자', () => {
  it('고른 것만 펼치고 새 글과 처음 줄을 보인다. 공구마다 나누면 뜻 모르는 M을 묻고, 차례를 적어 zip으로 저장한다', async () => {
    tab(MILL, 'a.nc', { dialect: 'fanuc' }).click();
    await vi.waitFor(() => expect(find('펼치기와 나누기…')).toBeTruthy());
    find('펼치기와 나누기…').click();
    await vi.waitFor(() => expect(box()?.querySelector('h2, h3')?.textContent ?? box()?.textContent).toContain('프로그램 펼치기와 나누기'));
    // 변수를 펼치면 부르기도 함께다. 끄면 부르기만으로는 변수를 쓰는 줄을 말한다
    expect([box2('부프로그램 부르기').disabled, field(`원호에서 벗어나는 폭(mm)`).closest<HTMLElement>('.pl-num')!.hidden]).toEqual([true, true]);
    box2('변수와 셈과 갈래(부프로그램도 함께)').click();
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(why()).toEqual(['6번 줄 #1=2 이 줄은 변수를 씁니다. 「변수와 셈과 갈래」도 함께 고르십시오.']));
    expect(document.activeElement).toBe(box().querySelector('.rs-body'));
    box2('변수와 셈과 갈래(부프로그램도 함께)').click();
    expect(box().querySelector('.rs-body')!.textContent).toBe('값이 바뀌었습니다. 다시 지으십시오.');
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    expect(document.activeElement).toBe(find('새 파일로 저장'));
    expect(rows().slice(6, 12)).toEqual(['새 파일 7번 줄 ← 8번 줄 | G43 H1 Z20.', '새 파일 8번 줄 ← 9번 줄 | (M98 O2)', '새 파일 9번 줄 ← 20번 줄 | G91 G1 Z-9. F100', '새 파일 10번 줄 ← 21번 줄 | G90 G0 Z20.', '새 파일 11번 줄 ← 20번 줄 | G91 G1 Z-9. F100', '새 파일 12번 줄 ← 21번 줄 | G90 G0 Z20.']);
    expect(box().textContent).toContain('줄 수 23 → 22');
    expect(left()).toEqual([]);
    // ── 나누기 ──
    put('나누기', 'tool');
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(box().querySelectorAll('.rs-codes li')).toHaveLength(1));
    expect([box().querySelector('.rs-codes li')!.textContent, left()]).toEqual([' M77 위치와 상태를 바꾸지 않음15번 줄 M77', []]);
    box().querySelector<HTMLInputElement>('.rs-codes input')!.click();
    find('표시한 것으로 다시 짓기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    expect([...box().querySelectorAll('table tbody tr')].map((r) => [...r.children].slice(0, 4).map((c) => c.textContent).join('|'))).toEqual(['1|a-1.nc|T1|19', '2|a-2.nc|T2|19']);
    expect(left()).toEqual([]);
    const zip = vi.spyOn(files, 'saveZip').mockImplementation(() => {});
    find('새 파일로 저장').click();
    await vi.waitFor(() => expect(zip).toHaveBeenCalled());
    const all = new TextDecoder().decode(zip.mock.calls[0]![2]);
    expect([zip.mock.calls[0]![1], box(), all.includes('1. a-1.nc  T1\r\n2. a-2.nc  T2\r\n'), all.includes('O3 (PART)')]).toEqual(['-parts.zip', null, true, true]);
  });

  it('629차: 선반은 줄 번호 상자에서 열고, 사이클 · 부르기 · 변수만 고른다. 나사는 주축과 맞물리는 코드라고 말한다', async () => {
    const saved = vi.spyOn(files, 'saveText').mockImplementation(() => {});
    // B 체계: 펼치면 체계를 알려 주던 G78이 사라지므로, 다시 읽을 때 체계를 넘겨야 한다
    const turn = tab('G21 G90 G95\nT0101\nG97 S800 M3\nG0 X22. Z4.\nG78 X19. Z-8. F1.5\nG0 X50.\nM30\n', 'a.nc', { dialect: 'fanuc', lathe: true, latheSystem: 'B' });
    expect([turn.hidden, turn.title]).toEqual([false, '줄 번호 다시 매기기 · 펼치기 · 합치기']);
    turn.click();
    await vi.waitFor(() => expect(find('프로그램 펼치기…')).toBeTruthy());
    expect(left()).toEqual([]);
    find('프로그램 펼치기…').click();
    await vi.waitFor(() => expect(box()?.querySelector('h2')?.textContent).toBe('프로그램 펼치기'));
    expect([[...box().querySelectorAll('.re-check')].map((x) => x.textContent), field('나누기')]).toEqual([['부프로그램 부르기', '변수와 셈과 갈래(부프로그램도 함께)', '선반 사이클(부프로그램도 함께)'], null]);
    box2('변수와 셈과 갈래(부프로그램도 함께)').click();
    expect(box2('부프로그램 부르기').disabled).toBe(true);
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    expect(rows().slice(4, 9)).toEqual(['새 파일 5번 줄 ← 5번 줄 | G0 X19.', '새 파일 6번 줄 ← 5번 줄 | G33 Z-8. F1.5', '새 파일 7번 줄 ← 5번 줄 | G0 X22.', '새 파일 8번 줄 ← 5번 줄 | Z4.', '새 파일 9번 줄 ← 6번 줄 | G0 X50.']);
    expect([why().some((x) => x.includes('G32 · G33')), box().textContent!.includes('사이클을 풀어 적은 줄 1개'), left()]).toEqual([true, true, []]);
    // 고른 것은 이 창에서 기억한다: 뒤 시험을 위해 되돌린다
    box2('변수와 셈과 갈래(부프로그램도 함께)').click();
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    find('새 파일로 저장').click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    expect(saved.mock.calls[0]![1]).toBe('-flat.nc');
  });

  it('631차: Sinumerik의 선반은 코드 탭의 단추가 바로 연다. 윤곽을 다른 파일에서 부르는 황삭과 여러 줄 나사를 풀고, 홈 사이클은 그대로 둔다고 말한다', async () => {
    const main = '%_N_A_MPF\nG18 G90 G54 G71 DIAMON\nT1 D1\nG97 S800 M3 F0.3\nG0 X40 Z5\nCYCLE95("KONT",20,,,,0.25,0.2,0.1,9)\nCYCLE97(2,,0,-20,30,30,2,2,1,,,90,1,,1,2)\nCYCLE93(30,-10,8,5,0,0,0,0,0,0,0,0,0,3,1,5,1)\nG0 X100 Z50\nM30\n';
    // 파일 하나면 이 상자에서 합치는 상자로도 들어간다(633차)
    expect(tab('G18 G90 G54 DIAMON\nT1 D1\nG97 S800 M3 F0.3\nG0 X40 Z5\nG1 Z-5\nM30\n', 'b.mpf', { dialect: 'siemens', lathe: true }).title).toBe('프로그램 펼치기 · 합치기');
    const b = tab(main, 'a.mpf', { dialect: 'siemens', lathe: true }, [{ name: 'KONT.SPF', bytes: new TextEncoder().encode('G1 X20 Z0\nZ-10\nX30 Z-15\nX38\nM17\n') }]);
    expect([b.hidden, b.title, b.getAttribute('aria-label')]).toEqual([false, '프로그램 펼치기', '프로그램 펼치기']);
    b.click();
    await vi.waitFor(() => expect(box()?.querySelector('h2')?.textContent).toBe('프로그램 펼치기'));
    expect([...box().querySelectorAll('.re-check')].map((x) => x.textContent)).toEqual(['부프로그램 부르기와 구간 되풀이', '변수와 셈과 갈래(부프로그램도 함께)', '선반 사이클(부프로그램도 함께)']);
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    const all = rows().map((x) => x.split(' | ').at(-1));
    expect(['G1 G42 Z0 F0.1', 'G0 G40 X40 Z1', 'G33 Z-22 K2 SF=90', 'G33 Z-22 K2 SF=270', 'CYCLE93(30,-10,8,5,0,0,0,0,0,0,0,0,0,3,1,5,1)'].filter((x) => !all.includes(x))).toEqual([]);
    expect([['시작 각(SF)', '노즈 보정(G41 · G42)', 'CYCLE93은(는) 그대로'].filter((x) => !why().some((w) => w.includes(x))), left()]).toEqual([[], []]);
    // 632차: 날의 폭을 넣으면 날 하나로 적는다
    put('날의 폭 T1', '3');
    expect(find('새 파일로 저장').disabled).toBe(true);
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    expect(box().querySelector('.rs-body b')!.textContent).toMatch(/^이동 \d+개가 홈을 날의 폭만큼 옮긴 것 말고는 처음 파일과 같습니다\.$/);
    expect([rows().some((x) => x.includes('CYCLE93')), why().some((w) => w.startsWith('CYCLE93은 두 날')), left()]).toEqual([false, true, []]);
    find('닫기').click();
  });

  it('함께 연 부프로그램은 늘 펼치고, 크게 늘면 먼저 몇 줄이 될지 묻는다. Heidenhain은 이 상자에서 합치는 상자로도 간다(628차)', async () => {
    const saved = vi.spyOn(files, 'saveText').mockImplementation(() => {});
    const job = tab(`O1\nG21 G90 G54\nT1 M6\nS900 M3\nG0 X0 Y0\nG43 H1 Z5.\nM98 P7 L20001\nM30\n`, 'a.nc', { dialect: 'fanuc' }, [{ name: 'b.nc', bytes: new TextEncoder().encode('O7\nG4 P1\nM99\n') }]);
    expect([job.hidden, job.title]).toEqual([false, '프로그램 펼치기와 나누기']);
    job.click();
    await vi.waitFor(() => expect(box()).toBeTruthy());
    put('나누기', '');
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('이어서 짓기')).toBeTruthy());
    expect([box().querySelector('.rs-body b')!.textContent, document.activeElement === find('이어서 짓기'), left()]).toEqual(['새 파일은 20,009줄이 됩니다(처음은 12줄).', true, []]);
    find('이어서 짓기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    find('새 파일로 저장').click();
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    expect([saved.mock.calls[0]![1], new TextDecoder().decode(saved.mock.calls[0]![2]).split('\n').length]).toEqual(['-flat.nc', 20010]);

    // 628차: Sinumerik도 함께 연 부프로그램까지 한 파일로 펼친다
    const sie = tab('G17 G90 G54 G71\nT1 M6\nS900 M3\nG0 X0 Y0\nZ5\nR1=3\nL7 P2\nM30\n', 'a.mpf', { dialect: 'siemens' }, [{ name: 'L7.SPF', bytes: new TextEncoder().encode('G1 X=IC(R1) F90\nM17\n') }]);
    expect([sie.hidden, sie.title]).toEqual([false, '프로그램 펼치기와 나누기']);
    sie.click();
    await vi.waitFor(() => expect(box()).toBeTruthy());
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(find('새 파일로 저장').disabled).toBe(false));
    expect([rows().slice(-4).map((x) => x.split(' | ').at(-1)), left()]).toEqual([['; L7', 'G1 X=IC(3) F90', 'G1 X=IC(3) F90', 'M30'], []]);
    find('닫기').click();

    const hei = tab('0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S1000\n2 L X+0 Y+0 R0 FMAX M3\n3 L Z+2 R0 FMAX\n4 L Z-1 F100\n5 END PGM A MM\n', 'a.h', {});
    hei.click();
    await vi.waitFor(() => expect(box()).toBeTruthy());
    expect([hei.title, box().querySelectorAll('.re-check').length, !!find('여러 프로그램을 한 파일로 합치기…')]).toEqual(['프로그램 펼치기와 나누기', 5, true]);
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(why()).toEqual(['펼칠 것이 이 프로그램에 없습니다.']));
    put('나누기', 'lines');
    put('파일 하나의 가장 많은 줄 수', '3');
    find('짓고 견주기').click();
    expect(document.activeElement).toBe(field('파일 하나의 가장 많은 줄 수'));
    put('파일 하나의 가장 많은 줄 수', '30');
    find('짓고 견주기').click();
    await vi.waitFor(() => expect(why()).toEqual(['나눌 자리가 없습니다. 이미 한도 안이거나 공구를 하나만 씁니다.']));
    expect(left()).toEqual([]);
  });
});
