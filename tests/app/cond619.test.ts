// @vitest-environment jsdom
/**
 * 619차: 깎기 탭 · 작업 시트 · CSV의 「절삭 조건」(src/app/cond-ui.ts). 셈의 답은 tests/cond619.test.ts가 본다.
 * 워커는 실행기(SimRunner)를 바로 부르는 대역이라 셈은 앱과 같다.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/doc-late';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import type { LoadCell } from '../../src/app/load-ui';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

const steps: (() => void)[] = [];
let asked = 0;
class InlineWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  private readonly runner = new SimRunner((data) => this.onmessage?.({ data }), (run) => steps.push(run), 1e9);
  postMessage(m: SimRequest): void {
    asked++;
    this.runner.handle(m);
  }
  terminate(): void {
    steps.length = 0;
  }
}
const work = (): void => {
  while (steps.length) steps.shift()!();
};

const MILL = `(T1 D=10. - 4 FLUTE END MILL)
(T2 D=8. - DRILL)
(T3 M6X1. TAP)
G21 G90 G17 G54 G94
T1 M6
S1000 M3
G0 X-10. Y0. Z5.
G1 Z-3. F600
X30.
X31.5 F6000
X70. F600
G0 Z5.
T2 M6
S800 M3
G81 X20. Y20. Z-9. R2. F160
G80
T3 M6
M29 S500
G84 X20. Y20. Z-8. R2. F480
G80
M30
`;
const TURN = `(T0101 CNMG120408 OD)
G21 G99 G50 S2000
G96 S200 M3
T0101
G0 X54 Z-1
G1 X4 F0.2
G0 Z5
X100
M30
`;
interface Tab {
  sim: SimView;
  d: NcDoc;
  went: number[];
  body(): HTMLElement;
}
function tab(text: string): Tab {
  const d = createDoc('a.nc', text.length, parseForView('a.nc', new TextEncoder().encode(text)));
  const went: number[] = [];
  let body = document.createElement('div');
  const draw = (): void => {
    body.remove();
    document.body.append((body = document.createElement('div')));
    sim.renderTab(body, d);
  };
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: () => {}, holdScene: () => false, selectLine: (line: number) => void went.push(line + 1), selectMprOp: () => {}, refreshPanel: draw, renderToolbar: () => {} };
  const sim = new SimView(host);
  if (!d.nc!.lathe) sim.setOptions({ res: 256, stock: { min: [0, -20, -20], max: [60, 30, 0] } });
  sim.setOn(true);
  work();
  draw();
  return { sim, d, went, body: () => body };
}
const section = (t: Tab, title: string): HTMLElement => [...t.body().querySelectorAll('section')].find((s) => s.querySelector('h3')!.textContent === title)!;
const cells = (s: HTMLElement): string[][] => [...s.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));
const items = (s: HTMLElement): string[] => [...s.querySelectorAll('.warn-item')].map((b) => b.textContent!);
const field = (t: Tab, label: string): HTMLInputElement => t.body().querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const put = (t: Tab, label: string, v: string): void => {
  const el = field(t, label);
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const press = (t: Tab, title: string, label: string): void => [...section(t, title).querySelectorAll('button')].find((b) => b.textContent === label)!.click();
const COND = '절삭 조건';
const LIMIT = '절삭 조건의 한계';

let t: Tab;
let lathe: Tab;
beforeAll(() => {
  vi.stubGlobal('Worker', InlineWorker);
  vi.useFakeTimers();
  lathe = tab(TURN);
  t = tab(MILL);
});
afterAll(() => {
  t.sim.setOn(false);
  lathe.sim.setOn(false);
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('절삭 조건', () => {
  it('공구마다의 표: 속도 · 날 하나의 이송 · 절입과 그 줄. 한 줄만 다른 이송과 피치가 다른 탭은 따로 적는다', () => {
    const s = section(t, COND);
    expect([...s.querySelectorAll('thead th')].map((e) => e.textContent)).toEqual(['번호', '절삭 속도(m/min)', '날 하나의 이송(mm)', '회전당 이송(mm)', '축 방향 절입(mm)', '옆 방향 절입(mm)', '부피율(cm³/min)']);
    const [mill, drill, ...rest] = cells(s);
    expect(mill!.slice(0, 5)).toEqual(['T1S1000 F600회전수와 이송의 조합 2개9번 줄', '31.4', '0.15최대 1.5 10번 줄', '0.6최대 6 10번 줄', '3']);
    expect([drill![0], drill!.slice(1, 6), rest]).toEqual(['T2곧장 내려감S800 F16015번 줄', ['20.1', '—날 수 넣기'.replace('—', '— '), '0.2', '9', '—'], []]);
    // 탭은 표에 넣지 않고 이름의 피치와 견준다: 480 ÷ 500 = 0.96
    expect(items(s)).toEqual(['19번 줄T3 · 한 바퀴에 0.96 mm · S500 · 공구 이름의 피치 1보다 4% 작음 · 구멍 1개', '10번 줄T1 · S1000 F6000 · 가장 오래 깎은 것은 S1000 F600 · 깎은 시간 0:00.015']);
    expect(s.textContent).toContain('한계를 넣으면 벗어난 줄을 찾습니다.');
    s.querySelectorAll<HTMLButtonElement>('.warn-item')[1]!.click();
    expect(t.went.at(-1)).toBe(10);
  });

  it('한계를 넣으면 벗어난 곳을 많이 벗어난 것부터 적고 표의 값을 굵게 한다. 날 수를 바꿔도 다시 깎지 않는다', () => {
    put(t, '날 하나의 이송 — 최대', '0.2');
    put(t, '드릴의 회전당 이송 — 최대', '0.15');
    put(t, '축 방향 절입의 최대(지름의 배수)', '0.5');
    const s = (): HTMLElement => section(t, COND);
    expect(s().querySelector('h4')!.textContent).toBe('한계를 벗어난 곳 2곳');
    expect(items(s()).slice(0, 2)).toEqual(['10번 줄T1 · 날 하나의 이송 1.5 mm · 최대 0.2 mm의 7.5배 · S1000 F6000 · 깎은 시간 0:00.015', '15번 줄T2 · 회전당 이송 0.2 mm · 최대 0.15 mm의 1.33배 · S800 F160 · 깎은 시간 0:03.4']);
    expect([...s().querySelectorAll('tbody b')].map((b) => b.textContent)).toEqual(['최대 1.5', '0.2']);
    const before = asked;
    press(t, COND, '날 수 넣기');
    expect(document.activeElement).toBe(field(t, 'T2 날 수'));
    put(t, 'T1 날 수', '2');
    expect([cells(s())[0]![2], items(s())[0]!.includes('15배'), asked - before]).toEqual(['0.3최대 3 10번 줄', true, 0]);
    // 비우면 파일의 값으로
    put(t, 'T1 날 수', '');
    expect(field(t, 'T1 날 수').value).toBe('4');
    put(t, 'T1 날 수', '2.5');
    expect([field(t, 'T1 날 수').getAttribute('aria-invalid'), cells(s())[0]![2]]).toEqual(['true', '0.15최대 1.5 10번 줄']);
  });

  it('기준을 여럿 두고 공구마다 고른다. 이름을 바꾸면 따라가고, 이 브라우저에 기억한다', () => {
    put(t, '기준의 이름', '알루미늄');
    press(t, LIMIT, '기준 더하기');
    const names = (): string[] => [...field(t, '기준').querySelectorAll('option')].map((o) => o.value);
    expect(names()).toEqual(['알루미늄', '기준 1']);
    // 빈 기준을 골랐으니 T1만 알루미늄으로
    expect(section(t, COND).textContent).toContain('한계를 넣으면 벗어난 줄을 찾습니다.');
    const mine = [...section(t, LIMIT).querySelectorAll('label')].find((l) => l.textContent!.startsWith('T1'))!.querySelector('select')!;
    mine.value = '알루미늄';
    mine.dispatchEvent(new Event('change'));
    expect(section(t, COND).querySelector('h4')!.textContent).toBe('한계를 벗어난 곳 1곳');
    put(t, '기준', '알루미늄');
    put(t, '기준의 이름', 'AL6061');
    expect(JSON.parse(localStorage.getItem('opencad-nc.cutlimits')!)).toMatchObject({ use: 'AL6061', tools: { 1: 'AL6061' }, list: { AL6061: { fz: [null, 0.2], ap: 0.5 }, '기준 1': { ap: null } } });
  });

  it('작업 시트와 CSV에도 같은 값과 한계가 실린다', async () => {
    const paper = document.createElement('div');
    const run = t.sim.printedLoad(t.d, () => {}, new AbortController().signal);
    for (let k = 0; k < 50; k++) {
      work();
      await Promise.resolve();
    }
    paper.append(...(await run)!);
    expect([...paper.querySelectorAll('h2')].map((e) => e.textContent).filter((v) => /조건|한계|탭/.test(v!))).toEqual(['절삭 조건', '한계를 벗어난 곳 2곳', '탭의 이송']);
    expect(paper.textContent).toContain('넣은 한계 AL6061 (T1, T2): 날 하나의 이송 ≤ 0.2 mm · 축 방향 절입 ≤ 0.5 D · 드릴의 회전당 이송 ≤ 0.15 mm');
    expect(paper.querySelectorAll('button')).toHaveLength(0);
    let kept: readonly LoadCell[][][] = [];
    const save = vi.spyOn(files, 'saveCond').mockImplementation((_, tables) => void (kept = tables));
    press(t, COND, '절삭 조건 CSV로 저장');
    await vi.waitFor(() => expect(kept).toHaveLength(3));
    save.mockRestore();
    const text = kept.map((x) => x.map((r) => r.map((c) => (typeof c === 'string' ? c : 'file' in c ? c.file : 'line' in c ? `${c.line + 1}번` : String(Number(Number(c[0]).toFixed(c[1]))))).join('|')));
    expect([text[0]!.length, text[0]![2], text[1]![1], text[2]![1]]).toEqual([4, 'T1|4 FLUTE END MILL||10번|0|1000|6000|6|4|1.5|10|31.4|31.4|10번|||||||||날 하나의 이송|AL6061', 'T1|4 FLUTE END MILL|10번|날 하나의 이송|1.5|0.2|mm|최대|AL6061', 'T3|M6X1. TAP|19번|500|0.96|1|1']);
    expect(text.every((x) => new Set(x.map((r) => r.split('|').length)).size === 1)).toBe(true);
  });

  it('선반은 같은 기준 안의 선삭 값으로 본다: 밀링에 넣은 한계는 듣지 않는다', () => {
    expect(field(lathe, '회전당 이송 — 최대').value).toBe('');
    put(lathe, '회전당 이송 — 최대', '0.15');
    expect(items(section(lathe, COND))[0]).toMatch(/^6번 줄T1 · 회전당 이송 0\.2 mm · 최대 0\.15 mm의 1\.33배 · G96 S200 F0\.2 · 깎은 시간 /);
    expect(field(t, '드릴의 회전당 이송 — 최대').value).toBe('0.15');
    put(lathe, '회전당 이송 — 최대', '');
  });

  it('선반: 지름으로 셈한 속도와, 주속 일정이 최고 회전수에 걸리는 데', () => {
    const s = section(lathe, COND);
    expect([...s.querySelectorAll('thead th')].map((e) => e.textContent)).toEqual(['번호', '절삭 속도(m/min)', '회전당 이송(mm)', '절입(mm)', '부피율(cm³/min)']);
    expect(cells(s)[0]!.slice(0, 3)).toEqual(['T1G96 S200 F0.26번 줄', expect.stringMatching(/^1\d\d최대 200 6번 줄$/), '0.2']);
    expect(items(s)).toEqual([expect.stringMatching(/^6번 줄T1 · G96 S200 · 지름 31\.8 mm보다 안쪽은 최고 회전수 2,000에 걸림 · 가장 느린 데 2\d\.\d m\/min$/)]);
    expect([...section(lathe, LIMIT).querySelectorAll('input[type=number]')].map((e) => e.getAttribute('aria-label'))).toEqual(['절삭 속도 — 최소', '절삭 속도 — 최대', '회전당 이송 — 최소', '회전당 이송 — 최대', '절입의 최대(mm)', '드릴의 절삭 속도 — 최소', '드릴의 절삭 속도 — 최대', '드릴의 회전당 이송 — 최소', '드릴의 회전당 이송 — 최대']);
  });

  it('이 묶음들의 글은 네 언어 사전에 모두 있다', () => {
    const from = [section(t, COND), section(t, LIMIT), section(lathe, COND), section(lathe, LIMIT)];
    const all = from.flatMap((b) => [...b.querySelectorAll('*')].flatMap((e) => (e.closest('[translate=no]') ? [] : [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!).concat(e.getAttribute('aria-label') ?? ''))));
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => all.filter((s) => /[가-힣]/.test(translate(s, l, true))).map((s) => `${l}: ${s}`));
    expect([...new Set(left)]).toEqual([]);
  });
});
