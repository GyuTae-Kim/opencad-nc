// @vitest-environment jsdom
/**
 * 621차: 깎기 탭의 「반경 보정」 묶음(src/app/comp-ui.ts)과, 고른 것 · 기계에 넣은 값 · 공구 표를 바꾸면 다시 깎는 것. 옮긴 길의 답은 tests/comp621.test.ts가 본다.
 * 워커는 실행기(SimRunner)를 바로 부르는 대역이라 셈은 앱과 같다.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/doc-late';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { centered } from '../../src/app/comp-ui';
import { createDoc, type NcDoc } from '../../src/app/doc';
import { shop } from '../../src/app/machine';
import { parseForView } from '../../src/app/payload';
import { shapeSetup, type ShapeReady } from '../../src/app/shape-setup';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import type { SimInitRequest, SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

const steps: (() => void)[] = [];
const asked: SimInitRequest[] = [];
class InlineWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  private readonly runner = new SimRunner((data) => this.onmessage?.({ data }), (run) => steps.push(run), 1e9);
  postMessage(m: SimRequest): void {
    if (m.type === 'init') asked.push(m);
    this.runner.handle(m);
  }
  terminate(): void {
    steps.length = 0;
  }
}
const OUTLINE = 'G21 G90 G17 G54\n(T1 D10 FLAT END MILL)\nT1 M6\nS3000 M3\nG0 X-20. Y-20. Z5.\nG1 Z-3. F300.\nG41 D1 X0. Y-10. F500.\nY20.\nX40.\nY0.\nX-10.\nG40 X-20. Y-20.\nG0 Z5.\nM30\n';
interface Tab {
  sim: SimView;
  d: NcDoc;
  went: number[];
  section(): HTMLElement | undefined;
  pick(value: string): void;
}
const docOf = (text: string): NcDoc => createDoc('a.nc', text.length, parseForView('a.nc', new TextEncoder().encode(text), { dialect: 'fanuc' } as never));
function tab(text: string): Tab {
  const d = docOf(text);
  const went: number[] = [];
  let body = document.createElement('div');
  const draw = (): void => {
    body.remove();
    document.body.append((body = document.createElement('div')));
    sim.renderTab(body, d);
  };
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: () => {}, holdScene: () => false, selectLine: (line: number) => void went.push(line + 1), selectMprOp: () => {}, refreshPanel: draw, renderToolbar: () => {} };
  const sim = new SimView(host);
  sim.setOptions({ res: 256 });
  sim.setOn(true);
  while (steps.length) steps.shift()!();
  draw();
  const section = (): HTMLElement | undefined => [...body.querySelectorAll('section')].find((s) => s.querySelector('h3')!.textContent!.startsWith('반경 보정'));
  const pick = (value: string): void => {
    const s = section()!.querySelector('select')!;
    s.value = value;
    s.dispatchEvent(new Event('change'));
    while (steps.length) steps.shift()!();
  };
  return { sim, d, went, section, pick };
}
const said = (t: Tab): string => t.section()!.querySelector('li')!.textContent!;
/** 마지막으로 깎은 소재 상자의 Y 끝: 자동 소재는 깎는 길에서 어림한다 */
const far = (): number => ((g) => g.y0 + (g.ny - 1) * g.dy)(asked.at(-1)!.grid);

beforeAll(() => vi.stubGlobal('Worker', InlineWorker));
afterEach(() => {
  asked.length = 0;
  shop.book = null;
  localStorage.clear();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

describe('깎기 탭의 보정', () => {
  it('보정 값을 모르면 적힌 길로 깎고 그렇다고 말한다. 고르면 옮긴 길로 다시 깎고, 재생의 공구도 작업 시트도 그 길이다', async () => {
    const t = tab(OUTLINE);
    const on = [...t.d.nc!.moves.line].indexOf(7);
    const told = (): boolean => /적힌 길로 깎았습니다/.test(document.querySelector('.toasts')?.textContent ?? '');
    expect(told()).toBe(true);
    expect([t.section()!.querySelector('.sim-block')?.textContent, said(t), !!asked[0]!.via, t.sim.tipAt(t.d, on, 0)]).toEqual(['반경 보정을 켠 이동을 적힌 길로 깎았습니다. 보정 값을 몰라, 깎은 모양이 공구 반지름만큼 다를 수 있습니다.', 'T1: 적힌 길 그대로 (보정 값을 모름)', false, null]);
    t.pick('outline');
    expect([t.section()!.querySelector('.sim-block'), said(t), !!asked[1]!.via, t.sim.tipAt(t.d, on, 0)!.map((v) => Math.round(v * 100) / 100), t.d.compAs]).toEqual([null, 'T1: 반지름 5 mm만큼 옮긴 길 (직접 고름)', true, [-5, -10, -3], 'outline']);
    // 옮긴 길로 다시 깎았으면 앞의 알림은 거짓이다
    expect(told()).toBe(false);
    const sheet = await t.sim.printedLoad(t.d, () => {}, new AbortController().signal);
    expect(sheet!.map((x) => x.textContent).join(' ')).toContain('반경 보정을 켠 이동: T1: 반지름 5 mm만큼 옮긴 길 (직접 고름)');
    t.pick('center');
    expect([said(t), !!asked[2]!.via, centered(t.d)]).toEqual(['T1: 적힌 길 그대로 (직접 고름)', false, true]);
    t.pick('');
    expect([said(t), t.d.compAs, centered(t.d)]).toEqual(['T1: 적힌 길 그대로 (보정 값을 모름)', undefined, false]);
  });

  it('기계에 넣은 D 값이 바뀌면 다시 깎고, 바뀌지 않았으면 그대로 둔다', () => {
    const t = tab(OUTLINE);
    const none = [null, null, null] as [null, null, null];
    const put = (d: number): void => {
      shop.book = { use: 'A', list: { A: { min: none, max: none, home: none, origins: {}, lengths: {}, radii: { D1: [null, null, d] } } } };
      t.sim.compChanged();
      while (steps.length) steps.shift()!();
    };
    const was = far();
    put(4);
    expect([said(t), asked.length, far() - was > 4]).toEqual(['T1: 반지름 4 mm만큼 옮긴 길 (기계에 넣은 D1)', 2, true]);
    put(4);
    expect(asked.length).toBe(2);
    put(0);
    expect([said(t), asked.length]).toEqual(['T1: 적힌 길 그대로 (기계에 넣은 D1)', 3]);
  });

  it('길의 꼴로 가른 것은 그 줄을 짚고, 네 언어에 한국어가 남지 않는다. 보정이 없는 프로그램에는 묶음이 없다', () => {
    const t = tab(OUTLINE.replace('Y20.\nX40.', 'Y18.\nG2 X2. Y20. R2.\nG1 X40.'));
    expect(said(t)).toBe('T1: 반지름 5 mm만큼 옮긴 길 (바깥 원호가 공구 반지름보다 작아 도면의 윤곽으로 봄) 9번 줄');
    t.section()!.querySelector('button')!.click();
    expect(t.went).toEqual([9]);
    const walk = document.createTreeWalker(t.section()!, NodeFilter.SHOW_TEXT);
    const texts: string[] = [];
    while (walk.nextNode()) texts.push(walk.currentNode.textContent!);
    const korean = (x: string): boolean => /[가-힣]/.test(x);
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((l) => texts.filter(korean).filter((x) => korean(translate(l, x))))).toEqual([]);
    expect(tab(OUTLINE.replace('G41 D1 ', '')).section()).toBeUndefined();
  });

  it('깎은 모양 견주기도 같은 길을 깎고, 옮길 값을 모를 때만 그렇다고 적는다', () => {
    const [a, b] = [docOf(OUTLINE), docOf(OUTLINE.replace('Y20.\nX40.', 'Y22.\nX40.'))];
    const of = (as: 'outline' | null): ShapeReady => shapeSetup(a, b, { tools: {}, stock: () => null, wcs: String, phone: false, cells: 64, as }) as ShapeReady;
    const doubts = (r: ShapeReady): number => r.doubts.filter((x) => JSON.stringify(x.text).includes('반지름 보정(G41/G42)')).length;
    const [blind, moved] = [of(null), of('outline')];
    expect([doubts(blind) > 0, doubts(moved), blind.input.sides[0]!.moves.count, moved.input.sides[0]!.moves.count > a.nc!.moves.count]).toEqual([true, 0, a.nc!.moves.count, true]);
  });
});
