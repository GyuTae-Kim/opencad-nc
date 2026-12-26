// @vitest-environment jsdom
/**
 * 616차: 코드 탭의 「이 줄부터 다시 시작」 상자(src/app/restart-ui.ts). 짓는 셈의 답은 tests/restart616.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커와 깎기 워커는 같은 셈을 바로 부르는 대역이다.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { NcPanel, type PanelHost } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';
import { SimView } from '../../src/app/sim';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

let hold = false;
class FakeWorker {
  onmessage: ((e: { data: ParseResponse | SimResponse }) => void) | null = null;
  over = false;
  private readonly runner = new SimRunner((data) => this.over || this.onmessage?.({ data }), (run) => queueMicrotask(run), 1e9);
  postMessage(m: ParseRequest | SimRequest): void {
    if (m.type !== 'open') return this.runner.handle(m);
    if (!hold) queueMicrotask(() => this.over || this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {
    this.over = true;
  }
}

const TEXT = '%\r\nO1 (POCKET)\r\n(T1 D10 END MILL)\r\nG21 G90 G17\r\nT1 M6\r\nG54\r\nS3000 M3\r\nG0 X-10. Y0.\r\nG43 H1 Z30.\r\nZ2.\r\nG1 Z-2. F300.\r\nX30. F600.\r\nG41 D1 Y20.\r\nX0.\r\nG40 Y0.\r\nG0 Z30.\r\nM30\r\n%\r\n';
const enc = new TextEncoder();
interface Tab {
  d: NcDoc;
  p: NcPanel;
  went: number[];
}
function tab(text = TEXT, name = 'a.nc'): Tab {
  const bytes = enc.encode(text);
  const d = createDoc(name, bytes.length, parseForView(name, bytes.slice(), { lathe: 'auto' } as never));
  d.original = new Blob([bytes]);
  d.original.arrayBuffer = () => Promise.resolve(bytes.slice().buffer);
  const app = document.createElement('div');
  app.id = 'app';
  const space = app.appendChild(document.createElement('main'));
  document.body.replaceChildren(app);
  const went: number[] = [];
  let sim: SimView | null = null;
  const quiet = (): void => {};
  const host = {
    doc: d, viewer: null, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => ({ sec: 0, total: 0, line: -1, move: -1, frac: 1 }),
    stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet, applyDoc: quiet,
    selectLine: (line: number) => {
      d.selLine = line;
      went.push(line + 1);
      p.onSelectLine(false);
    },
    simPick: () => sim,
    simLoader: () => Promise.resolve((sim ??= new SimView({ viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet }))),
  };
  const p: NcPanel = new NcPanel(host as unknown as PanelHost, space);
  p.show(d);
  return { d, p, went };
}
const button = (t: Tab): HTMLButtonElement => t.p.el.querySelector<HTMLButtonElement>('.restart-btn')!;
const box = (): HTMLElement | null => document.querySelector('.sc-box');
const press = (label: string): void => [...box()!.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
async function start(t: Tab, line: number, done = '.rs-near button, .rs-rows'): Promise<HTMLElement> {
  t.d.selLine = line - 1;
  button(t).click();
  await vi.waitFor(() => expect(box()?.querySelector(done)).toBeTruthy());
  return box()!;
}
const table = (label: string): string[] => [...box()!.querySelectorAll(`table[aria-label="${label}"] tbody tr`)].map((r) => [...r.children].map((c) => c.textContent).join(' | '));
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of el.querySelectorAll('*')) for (const a of ['aria-label', 'title']) if (x.hasAttribute(a)) out.push(x.getAttribute(a)!);
  return out.filter((x) => /[가-힣]/.test(x)).flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeEach(() => {
  hold = false;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

describe('고른 줄부터 다시 시작하는 상자', () => {
  it('더한 줄과 까닭, 되살린 상태, 그림 둘, 닿은 줄을 보이고 새 파일로 저장한다', async () => {
    const save = vi.spyOn(files, 'saveText').mockImplementation(() => {});
    const t = tab();
    const el = await start(t, 12);
    expect([el.querySelector('h2')!.textContent, table('더한 줄과 까닭').slice(3, 11).map((x) => x.split(' | ')[0]), table('되살린 상태').slice(0, 4), el.querySelectorAll('.rs-fig svg').length]).toEqual([
      '12번 줄부터 다시 시작',
      ['T1 M6', 'G54', 'S3000 M3', 'G0 X-10. Y0.', 'G0 G43 H1 Z30.', 'G0 Z2.', 'G1 Z-2. F300.'],
      ['공구 | T1 | 5번 줄', '작업 좌표계 | G54 | 6번 줄', '공구 길이 보정 | G43 H1 | 9번 줄', '주축 | S3000 M3 | 7번 줄'],
      2,
    ]);
    expect(el.textContent).toContain('깎던 길의 가운데로 곧장 내려갑니다.');
    // 닿은 줄은 앞줄까지 깎은 소재에서 이어서 센다: 내려가는 길이 닿은 것으로 나오지 않는다
    await vi.waitFor(() => expect(el.textContent).toContain('처음 파일에서 닿은 줄 0개'));
    expect([el.textContent!.includes('닿는 줄: 없음'), left(el)]).toEqual([true, []]);
    press('새 파일로 저장');
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    const [name, tail, bytes, says] = save.mock.calls[0]!;
    expect(['en', 'de', 'ja', 'zh-CN'].filter((l) => /[가-힣]/.test(translate(says!, l, true)))).toEqual([]);
    const text = new TextDecoder().decode(bytes);
    expect([name, tail, text.split('(ORIGINAL PROGRAM)\r\n')[1], box()]).toEqual(['a.nc', '-line12.nc', TEXT.split('\r\n').slice(11).join('\r\n'), null]);
  });

  it('나쁜 자리면 까닭과 좋은 줄만 보이고 저장은 막는다. 좋은 줄을 누르면 그 줄로 다시 짓는다', async () => {
    const t = tab();
    const el = await start(t, 14);
    const saves = [...el.querySelectorAll('button')].find((b) => b.textContent === '새 파일로 저장')!;
    expect([el.querySelector('.rs-why')!.textContent!.startsWith('13번 줄 반경 보정을 켠 동안입니다.'), saves.disabled, [...el.querySelectorAll('.rs-near button')].map((b) => b.textContent), left(el)]).toEqual([true, true, ['11번 줄'], []]);
    press('11번 줄');
    await vi.waitFor(() => expect(box()?.querySelector('.rs-rows')).toBeTruthy());
    expect([box()!.querySelector('h2')!.textContent, t.went]).toEqual(['11번 줄부터 다시 시작', [11]]);
  });

  it('좋아 보여도 지어지지 않는 줄은 권하지 않고 그다음 줄을 권한다. 하나도 없으면 없다고 말한다', async () => {
    // 올리는 줄이 없고 다음 공구가 X를 적지 않는다: 공구를 바꾸는 줄(9 · 10번)에서는 앞 공구의 자리로 갈 수 없다
    const text = '0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S4500 F900\n2 L Z+50 R0 FMAX M3\n3 L X-10 Y+5 R0 FMAX\n4 L Z-3 R0 F300\n5 L X+60 RL F900\n6 L Y+20\n7 L Z+50 R0 FMAX\n8 TOOL CALL 2 Z S1800 F500\n9 L Z+50 R0 FMAX M3\n10 L Y+9 R0 FMAX\n11 L Z-4 R0 F150\n12 L X+40 R0 F700\n13 L Z+50 R0 FMAX M30\n14 END PGM A MM\n';
    const el = await start(tab(text, 'a.h'), 7);
    expect([...el.querySelectorAll('.rs-near button')].map((b) => b.textContent)).toEqual(['5번 줄', '11번 줄']);
    press('닫기');
    const bad = await start(tab(TEXT.replace('T1 M6', 'M198 P7\r\nT1 M6')), 13, '.rs-why');
    await vi.waitFor(() => expect(bad.querySelector('.rs-near')?.textContent ?? '없음').not.toContain('지어 보는'));
    expect([bad.querySelectorAll('.rs-near button').length, left(bad)]).toEqual([0, []]);
  });

  it('617차: 뜻을 모르는 M 코드를 묻는다. 모두 표시하면 짓고, 표시는 기억해 상자에 보이며 끄면 다시 묻는다', async () => {
    const text = TEXT.replace('S3000 M3', 'S3000 M3\r\nM31 (CHIP CONVEYOR)\r\nM83');
    const el = await start(tab(text), 14, '.rs-codes');
    const ticks = (): HTMLInputElement[] => [...box()!.querySelectorAll<HTMLInputElement>('.rs-codes input')];
    const go = (): HTMLButtonElement | undefined => [...box()!.querySelectorAll('button')].find((b) => b.textContent === '표시한 것으로 다시 짓기');
    const tick = (k: number, on: boolean): void => {
      ticks()[k]!.checked = on;
      ticks()[k]!.dispatchEvent(new Event('change'));
    };
    expect([[...el.querySelectorAll('.rs-codes li')].map((x) => x.textContent!.trim()), go()!.disabled, left(el)]).toEqual([['M31 위치와 상태를 바꾸지 않음8번 줄 M31 (CHIP CONVEYOR)', 'M83 위치와 상태를 바꾸지 않음9번 줄 M83'], true, []]);
    tick(0, true);
    expect(go()!.disabled).toBe(true);
    tick(1, true);
    go()!.click();
    await vi.waitFor(() => expect(box()?.querySelector('.rs-rows')).toBeTruthy());
    expect([JSON.parse(localStorage.getItem('opencad-nc.restart')!), ticks().map((x) => x.checked), left(box()!)]).toEqual([{ fanuc: { M31: true, M83: true } }, [true, true], []]);
    tick(1, false);
    await vi.waitFor(() => expect(go()).toBeTruthy());
    expect([[...box()!.querySelectorAll('.rs-codes b')].map((x) => x.textContent), JSON.parse(localStorage.getItem('opencad-nc.restart')!)]).toEqual([['M83'], { fanuc: { M31: true } }]);
    press('닫기');
  });

  it('줄을 고르지 않았으면 고르라고 하고, 선반과 이은 작업에서는 단추가 없다. 읽는 사이 닫으면 그 뒤의 답은 버린다', async () => {
    const t = tab();
    button(t).click();
    await vi.waitFor(() => expect(document.querySelector('.toast')?.textContent).toContain('다시 시작할 줄을 코드에서 먼저 누르십시오.'));
    expect([button(t).hidden, box()]).toEqual([false, null]);
    hold = true;
    t.d.selLine = 11;
    button(t).click();
    await vi.waitFor(() => expect(box()).toBeTruthy());
    const el = box()!;
    press('닫기');
    expect([box(), el.querySelector('.rs-rows')]).toEqual([null, null]);
    expect(button(tab('(T0101 OD)\nG21 G99 G97 S1000 M3\nT0101\nG0 X50 Z2\nG71 U2 R1\nG71 P1 Q2 U.2 W.1 F.2\nN1 G0 X20\nN2 G1 Z-20 F0.2\nG0 X60\nM30\n')).hidden).toBe(true);
  });
});
