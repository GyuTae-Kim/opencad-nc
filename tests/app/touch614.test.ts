// @vitest-environment jsdom
/**
 * 614차: 닿은 줄을 작업 시트와 CSV로(src/app/touch-ui.ts · sim.ts touches · fixture-ui.ts report).
 * 손으로 아는 답: 100 × 60 × 20 판을 급속으로 깊이 0.5로 건너고, 짧은 드릴의 홀더가 소재에 2 들어가고, 앞쪽 조를 옆에서 물고, 클램프를 급속으로 지난다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/doc-late';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

const steps: (() => void)[] = [];
let asked: string[] = [];
class InlineWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  private over = false;
  private readonly runner = new SimRunner((data) => this.over || this.onmessage?.({ data }), (run) => steps.push(run), 1e9);
  postMessage(m: SimRequest): void {
    asked.push(m.type === 'init' && m.quiet ? 'quiet' : m.type);
    this.runner.handle(m);
  }
  terminate(): void {
    this.over = true;
  }
}
const work = (): void => {
  while (steps.length) steps.shift()!();
};
/** 약속이 풀릴 때까지 워커의 일을 한다 */
async function finish<T>(p: Promise<T>): Promise<T> {
  let done = false;
  void p.finally(() => (done = true));
  for (let k = 0; k < 200 && !done; k++) {
    work();
    await Promise.resolve();
  }
  return p;
}

const TEXT = 'G21 G90 G17 G54\n(T1 D10 FLAT END MILL)\n(T2 D6 DRILL)\nT1 M6\nG0 X-40 Y4.7 Z5\nG1 Z-14 F500\nX140\nG0 Z5\nX-10 Y30\nX10\nZ-0.5\nX90\nZ50\nT2 M6\nX50 Y45\nZ5\nG1 Z-12 F100\nG0 Z50\nM30\n';
const STOCK = { min: [0, 0, -20], max: [100, 60, 0] } as { min: [number, number, number]; max: [number, number, number] };
interface Tab {
  sim: SimView;
  d: NcDoc;
  body(): HTMLElement;
}
const open: SimView[] = [];
function tab(text = TEXT, name = 'a.nc', on = true): Tab {
  const d = createDoc(name, text.length, parseForView(name, new TextEncoder().encode(text)));
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: () => {}, holdScene: () => false, selectLine: () => {}, selectMprOp: () => {}, refreshPanel: () => {}, renderToolbar: () => {} };
  const sim = new SimView(host);
  open.push(sim);
  sim.setOptions({ res: 256, stock: STOCK });
  if (on) sim.setOn(true);
  work();
  return { sim, d, body: () => (document.body.replaceChildren(document.createElement('div')), sim.renderTab(document.body.firstElementChild as HTMLElement, d), document.body.firstElementChild as HTMLElement) };
}
const rows = (el: HTMLElement[], head: string): string[][] => {
  const t = el.find((x) => x.tagName === 'TABLE' && x.querySelector('th')!.textContent === head);
  return [...(t?.querySelectorAll('tbody tr') ?? [])].map((r) => [...r.children].map((c) => c.textContent!));
};
const FIX = { 'a.nc': { units: 'mm', clear: 1, faces: { up: { vise: { axis: 1, size: [152, 44, 18, 9] }, clamps: [[80, 20, 0, 120, 40, 12]], files: [], stays: true } } } };
/** 드릴의 홀더: 끝에서 10 위, 지름 20 → Z −12면 소재에 2 들어간다 */
const TOOLS = { 2: { holderAt: 10, holderDia: 20 } };

beforeEach(() => {
  asked = [];
  vi.stubGlobal('Worker', InlineWorker);
  localStorage.clear();
});
afterEach(() => {
  for (const s of open.splice(0)) s.setOn(false);
  steps.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('닿은 줄을 작업 시트와 CSV로', () => {
  it('재생 자리와 상관없이 프로그램 전체의 닿은 줄, 놓은 고정구의 자리, 보지 않은 것이 시트에 있고 CSV도 같다. 네 언어에 한국어가 남지 않는다', async () => {
    localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify(FIX));
    localStorage.setItem('opencad-nc.sim.tools', JSON.stringify(TOOLS));
    const t = tab();
    // 첫 이송 줄까지만 재생해 화면의 목록은 비어 있다
    t.d.playSec = t.d.nc!.timeline[1]!;
    t.sim.follow(t.d);
    work();
    expect(t.body().textContent).not.toContain('급속 이동이 소재를 지남');
    const sheet = (await finish(t.sim.printedLoad(t.d, () => {}, new AbortController().signal)))!;
    const hits = rows(sheet, '줄');
    expect(hits).toEqual([
      ['11번 줄', 'T1', '급속', '날', '소재', '닿음', '0.5', '', ''],
      ['12번 줄', 'T1', '급속', '날', '소재', '닿음', '0.5', '', ''],
      ['17번 줄', 'T2', '이송', '홀더', '소재', '닿음', '2', '', ''],
      ['7번 줄', 'T1', '이송', '날', '바이스', '닿음', '3', '0.3', ''],
      ['12번 줄', 'T1', '급속', '날', '클램프 1', '닿음', '12.5', '', ''],
      ['9번 줄', 'T1', '급속', '날', '클램프 1', '가까움', '', '', '0.108'],
    ]);
    expect(rows(sheet, '고정구')).toEqual([
      ['바이스 · 조 1', '-26, -18, -55', '126, 0, -11'],
      ['바이스 · 조 2', '-26, 60, -55', '126, 78, -11'],
      ['클램프 1', '80, 20, 0', '120, 40, 12'],
    ]);
    const text = sheet.map((x) => x.textContent).join('\n');
    for (const w of ['공구가 닿는 줄 5곳', '프로그램 전체를 소재 상자에 대고', '공구 1개의 홀더가', '자루 치수를 적지 않은 공구 2개', '홀더 치수를 적지 않은 공구 1개']) expect(text, w).toContain(w);
    // 이미 끝까지 본 것이라 다시 깎지 않는다
    expect(asked.filter((x) => x === 'quiet')).toEqual([]);
    let blob: Blob | null = null;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => ((blob = b), 'blob:a.test/1'), revokeObjectURL: () => {} }));
    let name = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    [...t.body().querySelectorAll('button')].find((b) => b.textContent === '닿은 줄 CSV로 저장')!.click();
    await vi.waitFor(() => expect(name).toBe('a-contacts.csv'));
    const read = new FileReader();
    const csv = await new Promise<string>((ok) => {
      read.onload = () => ok(read.result as string);
      read.readAsText(blob!);
    });
    const part = csv.replace(/^\ufeff/, '').split('\r\n\r\n').map((x) => x.trim().split('\r\n').map((l) => [...l.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map((c) => c[1] ?? c[2]!)));
    const [head, ...list] = part[0]!;
    expect(head).toEqual(['줄', '번호', '이름', '움직임', '무엇이', '어디에', '판정', '깊이(mm)', '옆으로(mm)', '틈 최소(mm)', '틈 최대(mm)', 'X', 'Y', 'Z']);
    expect(list.map((r) => [`${r[0]}번 줄`, r[1], r[3], r[4], r[5], r[6], r[7], r[8], r[9]])).toEqual(hits);
    expect([part[1]!.length, part[1]![1]!.slice(0, 5), part[2]![0]]).toEqual([4, ['바이스', '조 1', '-26', '-18', '-55'], ['본 것과 보지 않은 것']]);
    const words = [...sheet.flatMap((x) => [...x.querySelectorAll('*'), x]).flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!)), ...part.flat(2), '확실하지 않음', '가까움', '닿을 수 있음', '바이스 · 똑바로 선 면', '… 3개 더', '모든 줄은 깎기 탭의 「닿은 줄 CSV로 저장」에 있습니다.', '「확실하지 않음」은 부품의 어디를 깎는지 모르는 이동보다 뒤의 것이라, 이미 없는 살일 수 있습니다.', '프로그램 끝까지 깎아 보는 중입니다. 다 보면 저장합니다.', '닿은 줄을 저장하지 못했습니다: 메모리가 모자랍니다.', '닿은 줄을 표로', '소재와 고정구에 닿은 줄, 확실하지 않거나 가까운 줄을 무엇을 보고 무엇을 보지 않았는지와 함께 저장합니다. 재생 자리와 상관없이 프로그램 전체의 것입니다.', '깎는 양과 닿은 줄도 싣기'];
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((l) => [...new Set(words)].filter((x) => /[가-힣]/.test(translate(x, l, true))).map((x) => `${l}: ${x}`))).toEqual([]);
  });

  it('닿는 데가 없으면 무엇을 보고 없다고 했는지 적는다. 깎기를 켜지 않았어도 보고, 보는 사이에 고정구를 고치면 고친 것으로 다시 본다', async () => {
    const calm = 'G21 G90 G17 G54\n(T1 D10 FLAT END MILL)\nT1 M6\nG0 X-10 Y30 Z5\nG1 Z-1 F500\nX110\nG0 Z50\nM30\n';
    const none = (await finish(tab(calm, 'b.nc', false).sim.printedLoad(open.at(-1)!['host'].doc!, () => {}, new AbortController().signal)))!;
    const text = none.map((x) => x.textContent).join('\n');
    expect(rows(none, '줄')).toEqual([]);
    for (const w of ['공구가 닿는 줄 0곳', '본 것 가운데 닿는 곳을 찾지 못했습니다.', '프로그램 전체를 소재 상자에 대고', '자루 치수를 적지 않은 공구 1개는 자루를 보지 않았습니다.', '고정구를 놓지 않아 바이스와 클램프에 닿는지는 보지 않았습니다.']) expect(text, w).toContain(w);
    localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify(FIX));
    const t = tab(TEXT, 'a.nc', false);
    asked = [];
    const run = t.sim.printedLoad(t.d, () => {}, new AbortController().signal);
    for (let k = 0; k < 200 && !asked.includes('fixture'); k++) {
      steps.shift()?.();
      await Promise.resolve();
    }
    // 고정구를 보는 사이에 클램프를 뺀다
    [...t.body().querySelectorAll('button')].find((b) => b.textContent === '클램프 1 빼기')!.click();
    expect(rows((await finish(run))!, '줄').map((r) => r[4])).toEqual(['소재', '소재', '바이스']);
    expect(asked).toEqual(['quiet', 'fixture', 'fixture']);
    // 그만두면 아무것도 돌려주지 않는다
    const stop = new AbortController();
    const cut = t.sim.printedLoad(createDoc('c.nc', 1, parseForView('c.nc', new TextEncoder().encode(calm))), () => {}, stop.signal);
    stop.abort();
    expect(await finish(cut)).toBeNull();
  });
});
