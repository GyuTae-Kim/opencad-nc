// @vitest-environment jsdom
/**
 * 623차: 공구 탭의 「공구 준비표와 수명」(src/app/kit-ui.ts). 셈의 답은 tests/kit623.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부르고, 깎기 조각은 잰 길이를 돌려주는 대역이다.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { kitPaper, printKit } from '../../src/app/kit-ui';
import type { LoadCell } from '../../src/app/load-ui';
import { NcPanel, loadPanelInfo, type PanelHost } from '../../src/app/panel';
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

// T1: 1분짜리 홈 둘(100 mm를 F100으로)을 두 번에 나눠, T2: 구멍 셋, T3은 T1과 같은 공구
const slot = (y: number): string => `G0 X0 Y${y}.\nZ0\nG1 X100. F100\nG0 Z5.\n`;
const TEXT = `G21 G90\nT1 M6 (T1 D10 END MILL)\nG43 H1 Z50.\n${slot(0)}${slot(20)}G0 Z50.\nT2 M6 (T2 D5 DRILL)\nG0 X0 Y50. Z50.\nG81 Z-10. R0 F100\nX20.\nX40.\nG80\nT3 M6 (T3 D10 END MILL)\n${slot(70)}T1 M6\n${slot(90)}M30\n`;
const OTHER = `G21 G90\nT1 M6 (T1 D5 DRILL)\nG0 X0 Y0 Z5.\nG81 Z-10. R0 F100\nG80\nM30\n`;
interface Tab {
  d: NcDoc;
  p: NcPanel;
  went: number[];
}
async function tab(text = TEXT, dialect: 'fanuc' | 'haas' = 'fanuc', more: object = {}): Promise<Tab> {
  await loadPanelInfo();
  const bytes = new TextEncoder().encode(text);
  const d = createDoc('a.nc', bytes.length, parseForView('a.nc', bytes.slice(), { dialect }));
  d.panelTab = dialect === 'haas' ? 'info' : 'tools';
  const went: number[] = [];
  const quiet = (): void => {};
  const needs = async (): Promise<unknown> => ({ needs: new Map([[1, { flute: 12, reach: null }]]), top: 3, from: '직접 정함', left: false });
  // 624차: 더한 프로그램은 그 파일을 다시 읽은 문서로 잰다
  const needsApart = async (x: NcDoc): Promise<unknown> => ({ needs: new Map([[1, { flute: x.name === 'b.nc' ? 21.5 : null, reach: null }]]), top: 0, from: '절삭 범위에서 추정', left: false });
  const host = {
    doc: d, viewer: null, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => null, groups: () => [], simLoader: async () => ({ needs, needsApart }),
    stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet, applyDoc: quiet,
    selectLine: (line: number) => void went.push(line + 1),
    ...more,
  };
  const p = new NcPanel(host as unknown as PanelHost, document.body.appendChild(document.createElement('main')));
  p.show(d);
  return { d, p, went };
}
const box = (t: Tab): HTMLElement => t.p.el.querySelector<HTMLElement>('.reach-box')!;
const press = (t: Tab, label: string): void => [...box(t).querySelectorAll('button')].find((b) => b.textContent === label)!.click();
const put = (t: Tab, label: string, v: string): HTMLInputElement => {
  const el = box(t).querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('change'));
  return el;
};
const grid = (t: Tab, name: string): string[] => [...box(t).querySelectorAll(`table[aria-label="${name}"] tbody tr`)].map((r) => [...r.children].map((c) => c.textContent).join('|'));
const items = (t: Tab): string[] => [...box(t).querySelectorAll('.kit-item')].map((e) => e.textContent!);

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
  localStorage.setItem('opencad-nc.sim.tools', '{"1":{"fluteLen":10}}');
});
afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  // 다른 탭이 지운 것처럼: 기억한 수명을 다시 읽는다
  window.dispatchEvent(new StorageEvent('storage'));
});
afterAll(() => vi.unstubAllGlobals());

describe('공구 준비표와 수명', () => {
  it('637차: M30 뒤의 부프로그램에서 깎기 시작하는 공구는 주 프로그램에서 부른 줄을 적는다', async () => {
    const t = await tab('G21 G90\nT1 M6 (T1 D10 END MILL)\nM98 P2\nT3 M6 (T3 D8 END MILL)\nM98 P2\nT5 M6 (T5 D6 END MILL)\nG0 X0 Y0\nG1 X9. F100\nM30\nO2\nG0 X0 Y0\nZ0\nG1 X100. F100\nG0 Z5.\nM99\n');
    press(t, '공구 준비표 만들기');
    await vi.waitFor(() => expect(grid(t, '공구 준비표')).toHaveLength(3));
    expect(grid(t, '공구 준비표').map((r) => /(\d+)번 줄/.exec(r)![1])).toEqual(['2', '4', '6']);
  });

  it('공구마다 쓰는 데와 시간을 적고, 재면 모자란 길이를, 수명을 넣으면 갈 줄을 적는다. 종이와 CSV도 같은 답이다', async () => {
    const t = await tab();
    press(t, '공구 준비표 만들기');
    await vi.waitFor(() => expect(grid(t, '공구 준비표')).toHaveLength(3));
    expect(grid(t, '공구 준비표')[0]).toBe('T1|D10 END MILL|Ø10|—있음 10|—|1 · —|2번 줄모두 2번 부름|3:00.0|0.3|—');
    press(t, '필요한 길이 재기');
    await vi.waitFor(() => expect(grid(t, '공구 준비표')[0]).toContain('|12있음 102 모자람|≤ 3|'));
    // 이름과 지름이 같은 T1과 T3은 칸 하나를 나눠 쓴다. 한 분 반이면 홈 하나마다 간다
    const el = put(t, 'D10 END MILL', '1.5');
    expect(document.activeElement).toBe(el);
    expect(items(t)).toEqual(['T1 D10 END MILL · 부품 하나에 3분 (200%) · 부품 하나에 공구 3개', 'T3 D10 END MILL · 부품 하나에 1분 (67%) · 부품 1개마다 교체']);
    const cuts = [...box(t).querySelectorAll<HTMLElement>('.warn-item')];
    expect(cuts.map((b) => b.textContent)).toEqual(['8번 줄이 줄 앞에서 교체', '24번 줄이 줄 앞에서 교체 · 프로그램이 이 공구를 부르는 자리']);
    cuts[1]!.click();
    expect(t.went).toEqual([24]);
    // 627차: 줄을 고르면 앱이 탭을 다시 그린다 — 재고 값을 넣은 뒤에 그린 단추도 처음 누를 때부터 초점을 지킨다
    const holds = (find: () => HTMLElement): boolean => {
      const was = find();
      was.focus();
      t.p.render();
      return was !== find() && document.activeElement === find();
    };
    expect([holds(() => box(t).querySelectorAll<HTMLElement>('.warn-item')[1]!), holds(() => box(t).querySelectorAll<HTMLElement>('table[aria-label="공구 준비표"] button')[2]!)]).toEqual([true, true]);
    expect(box(t).textContent).toContain('T1, T3 · 이름과 지름이 같은 공구를 번호 여럿으로 부름');
    put(t, 'D5 DRILL', '7');
    put(t, '만들 개수', '10');
    // T1 30개, 구멍 7개짜리 드릴은 부품 둘마다라 5개, T3 10개
    expect(box(t).querySelector('.reach-state')!.textContent).toBe('만들 개수에 드는 공구 45개');
    // 구멍만 뚫는 공구는 구멍 수로 센다
    expect(JSON.parse(localStorage.getItem('opencad-nc.toollife')!).list['재질 1']).toEqual({ 'D10 END MILL|10': { by: 'min', value: 1.5 }, 'D5 DRILL|5': { by: 'holes', value: 7 } });
    box(t).querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    expect(kitPaper(t.d)).toBe(true);
    const paper = printKit(t.d).map((e) => e.textContent).join('\n');
    expect(paper).toContain('T1 · 24번 줄 · 이 줄 앞에서 교체 · 프로그램이 이 공구를 부르는 자리');
    expect(paper).toContain('넣은 수명 재질 1: T1 1.5분 · T2 구멍 7개 · T3 1.5분');
    let kept: readonly LoadCell[][][] = [];
    vi.spyOn(files, 'saveKit').mockImplementation((_, tables) => void (kept = tables));
    press(t, '공구 준비표 CSV로 저장');
    await vi.waitFor(() => expect(kept).toHaveLength(3));
    expect(kept.map((x) => x.map((r) => r.length))).toEqual([[27, 27, 27, 27], [5, 5, 5], [12, 12, 12, 12]]);
    expect(kept[1]!.slice(1).map((r) => r[2])).toEqual([{ line: 7 }, { line: 23 }]);
  });

  it('다른 프로그램을 더하면 같은 공구는 하나로 세고, 번호가 갈리는 것과 넘치는 자리를 말한다', async () => {
    const t = await tab();
    press(t, '공구 준비표 만들기');
    await vi.waitFor(() => expect(grid(t, '공구 준비표')).toHaveLength(3));
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      const file = (name: string, text: string): object => ({ name, arrayBuffer: async () => new TextEncoder().encode(text).buffer });
      Object.defineProperty(this, 'files', { value: [file('b.nc', OTHER), file('c.mpr', '[H\nVERSION="4.0"\n')] });
      this.dispatchEvent(new Event('change'));
    });
    press(t, '다른 프로그램 더하기…');
    await vi.waitFor(() => expect(grid(t, '모든 프로그램의 공구')).toHaveLength(3));
    pick.mockRestore();
    put(t, 'D5 DRILL', '4');
    put(t, 'a.nc', '3');
    put(t, 'b.nc', '2');
    // 부품 셋이 셋씩(공구마다 하나), 남은 하나씩을 b의 부품 둘이 쓰지 못하고(셋째 공구의 남은 하나만) 하나를 더 쓴다
    expect(grid(t, '모든 프로그램의 공구')[1]).toBe('D5 DRILL이름과 지름|5|a.nc · T2b.nc · T1|0:18.00:06.0|4');
    // 수명을 넣지 않은 엔드밀 둘은 빠졌다고 말한다
    expect(box(t).querySelector('.reach-state')!.textContent).toBe('만들 개수에 드는 공구 4개 · 수명이나 개수를 넣지 않은 공구 2개는 세지 않음');
    put(t, '기계의 공구 자리', '2');
    const said = box(t).textContent!;
    expect(said).toContain('T1 · 프로그램마다 다른 공구임 · a.nc: D10 END MILL · b.nc: D5 DRILL');
    expect(said).toContain('공구 자리 3개가 듦 · 기계의 자리 2개를 1개 넘음');
    // 624차: 재면 공구마다 모든 프로그램에서 가장 긴 길이를 적는다. 깎기 탭에 넣은 T1의 날 길이 10에는 모자란다. 홀더 길이는 재지 못해 넉넉한 값이다
    press(t, '필요한 길이 재기');
    await vi.waitFor(() => expect(grid(t, '모든 프로그램의 공구')[1]).toBe('D5 DRILL이름과 지름|5|a.nc · T2b.nc · T1|21.5b.nc11.5 모자람|≤ 13a.nc|0:18.00:06.0|4'));
    expect(box(t).textContent).toContain('한 공구에 프로그램이 여럿이면 가장 긴 길이입니다.');
    // 깎기 탭의 공구 표를 바꾸면 앞의 치수로 잰 길이는 더한 프로그램의 것도 버린다
    localStorage.setItem('opencad-nc.sim.tools', '{"1":{"fluteLen":10,"shankDia":20}}');
    t.p.show(t.d);
    await vi.waitFor(() => expect(grid(t, '모든 프로그램의 공구')[1]).toBe('D5 DRILL이름과 지름|5|a.nc · T2b.nc · T1|0:18.00:06.0|4'));
    press(t, '빼기');
    expect(grid(t, '모든 프로그램의 공구')).toHaveLength(3);
    expect(box(t).textContent).not.toContain('b.nc');
  });

  it('Haas의 다섯 자리 M98 P는 띠와 정보 탭에서 고르고 기계·읽기 설정에 기억한다', async () => {
    const set: string[] = [];
    const t = await tab('G21 G90\nT1 M6\nG0 X0 Y0 Z0\nM98 P31001\nM30\nO1001\nG91 G1 X10. F100\nM99\n', 'haas', { setSettings: (s: { haasCalls: string }) => void set.push(s.haasCalls) });
    const row = [...t.p.el.querySelectorAll('label')].find((l) => l.textContent!.startsWith('M98 P31001'))!.querySelector('select')!;
    expect(row.value).toBe('front');
    row.value = 'whole';
    row.dispatchEvent(new Event('change'));
    const bar = document.body.appendChild(document.createElement('div'));
    Object.assign(t.p.host, { panel: t.p, noticeBar: bar, said: document.createElement('div'), saidKeys: [] });
    late.renderNotices(t.p.host as never, t.d, true);
    const picks = [...bar.querySelectorAll<HTMLButtonElement>('[data-notice="haas-calls"] .mb-btn:not(.icon)')];
    expect(picks.map((b) => b.textContent)).toEqual(['O31001 한 번', 'O1001 3번']);
    for (const b of picks) b.click();
    expect(set).toEqual(['whole', 'whole', 'front']);
  });
});
