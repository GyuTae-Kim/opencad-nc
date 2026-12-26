// @vitest-environment jsdom
/**
 * 613차: 깎기 탭의 「고정구」(src/app/fixture-ui.ts · sim.ts) — 바이스 · 클램프 · 파일을 놓으면 3D에 서고 닿는 줄이 나온다. 놓지 않으면 아무것도 셈하지 않는다.
 * 문서의 이름마다 기억하고, 여러 면에서 깎는 프로그램에서는 어느 면의 것인지 가린다. 셈의 답은 tests/fixture613.test.ts가 본다.
 * 워커는 실행기(SimRunner)를 바로 부르는 대역이라 셈은 앱과 같다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/doc-late';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import { SimView, type SimHost } from '../../src/app/sim';
import { boxMesh } from '../../src/sim/fixture';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

const steps: (() => void)[] = [];
const work = (): void => {
  for (let k = 0; k < 500 && steps.length; k++) steps.shift()!();
  if (steps.length) throw new Error('워커의 일이 끝나지 않음');
};
/** 워커가 받은 요청의 갈래 */
let asked: string[] = [];
/** 마지막 워커와, 고정구를 보라는 요청을 붙잡아 둘지 */
let last: InlineWorker | null = null;
let held = false;
class InlineWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  private over = false;
  private readonly runner = new SimRunner((data) => this.over || this.onmessage?.({ data }), (run) => steps.push(run), 1e9);
  postMessage(m: SimRequest): void {
    asked.push(m.type);
    last = this;
    if (held && m.type === 'fixture') return;
    this.runner.handle(m);
  }
  terminate(): void {
    this.over = true;
  }
}

/** 100 × 60 × 20의 앞쪽 옆면을 깊이 15로 0.3 파고들며 지나고, 왼쪽 위를 Z 5로 건넌다 */
const TEXT = 'G21 G90 G17 G54\nT1 M6 (D10)\nG0 X-40 Y4.7 Z5\nG1 Z-15 F500\nX140\nG0 Z5\nX-10 Y30\nZ50\nM30\n';
const STOCK = { min: [0, 0, -20], max: [100, 60, 0] } as { min: [number, number, number]; max: [number, number, number] };
interface Tab {
  sim: SimView;
  d: NcDoc;
  went: unknown[][];
  draw(): HTMLElement;
  /** 그 제목의 묶음(없으면 undefined) */
  part(title: string): HTMLElement | undefined;
}
const open: SimView[] = [];
function tab(text = TEXT, name = 'a.nc', stock: typeof STOCK | null = STOCK): Tab {
  const d = createDoc(name, text.length, parseForView(name, new TextEncoder().encode(text)));
  const went: unknown[][] = [];
  let body = document.createElement('div');
  const host: SimHost = { viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: () => {}, holdScene: () => false, selectLine: (...a) => void went.push(a), selectMprOp: () => {}, refreshPanel: () => void draw(), renderToolbar: () => {} };
  const sim = new SimView(host);
  open.push(sim);
  const draw = (): HTMLElement => {
    body.remove();
    document.body.append((body = document.createElement('div')));
    sim.renderTab(body, d);
    return body;
  };
  sim.setOptions({ res: 256, stock });
  sim.setOn(true);
  work();
  return { sim, d, went, draw, part: (title) => [...draw().querySelectorAll<HTMLElement>('section')].find((s) => (title === '고정구' ? s.querySelector('h3')!.textContent === title : s.querySelector('h3')!.textContent!.startsWith(title))) };
}
const press = (el: HTMLElement, text: string): void => {
  const b = [...el.querySelectorAll('button')].find((x) => x.textContent === text);
  if (!b) throw new Error(`단추 없음: ${text}`);
  b.focus();
  b.click();
  work();
};
const put = (t: Tab, label: string, v: string): void => {
  const el = t.part('고정구')!.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  work();
};
const items = (el: HTMLElement | undefined): string[] => [...(el?.querySelectorAll('.warn-item') ?? [])].map((x) => x.textContent!);
const hints = (el: HTMLElement | undefined): string => [...(el?.querySelectorAll('.hint') ?? [])].map((x) => x.textContent).join('\n');
const TOUCH = '공구가 고정구에 닿음';

beforeEach(() => {
  asked = [];
  vi.stubGlobal('Worker', InlineWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.useFakeTimers();
});
afterEach(() => {
  for (const s of open.splice(0)) s.setOn(false);
  steps.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

describe('깎기 탭의 고정구', () => {
  it('바이스를 놓으면 조가 소재 옆에 서고 닿는 줄이 나온다. 값을 고치면 답이 바뀌고, 다시 깎지 않는다. 빼면 처음으로', () => {
    const t = tab();
    expect([asked, t.sim.state().fixtures, t.part(TOUCH)]).toEqual([['init'], null, undefined]);
    press(t.part('고정구')!, '바이스 놓기');
    // 누른 단추가 사라지면 초점은 새로 생긴 첫 칸으로
    expect([asked, document.activeElement!.getAttribute('aria-label')]).toEqual([['init', 'fixture'], '바이스 — 무는 쪽']);
    // 조의 윗면은 소재의 바닥 −20에서 물린 깊이 5만큼 위(−15)라, Z −15로 지나는 날은 맞닿기만 한다
    expect([t.sim.state().fixtures, items(t.part(TOUCH)), items(t.part('고정구에 1 mm보다'))]).toEqual([{ pieces: 2, touches: 0, near: 1 }, [], ['5번 줄T1 날 · 바이스 · 틈 0 mm']]);
    expect(hints(t.part(TOUCH))).toContain('본 것 가운데 닿는 곳을 찾지 못했습니다.');
    put(t, '바이스 — 물린 깊이', '8');
    expect(items(t.part(TOUCH))).toEqual(['5번 줄T1 날 · 바이스 · 깊이 3 mm · 옆으로 0.3 mm']);
    expect(asked).toEqual(['init', 'fixture', 'fixture']);
    const scene = t.sim.sceneFor(t.d);
    const at = (id: string): number[][] => {
      const m = scene.meshes.find((x) => x.id === id)!;
      const p = Array.from(m.positions, (v, i) => v + m.origin![i % 3]!);
      return [0, 1, 2].map((k) => [Math.min(...p.filter((_, i) => i % 3 === k)), Math.max(...p.filter((_, i) => i % 3 === k))]);
    };
    // 폭 152는 소재의 가운데(X 50)에, 두께 18은 바깥으로, 높이 44는 윗면(−12)에서 아래로
    expect([at('sim-fixture-0'), at('sim-fixture-1')]).toEqual([[[-26, 126], [-18, 0], [-56, -12]], [[-26, 126], [60, 78], [-56, -12]]]);
    expect(scene.meshes.some((m) => m.id.startsWith('sim-fixture-pins'))).toBe(true);
    expect(scene.bounds!.min[2]).toBe(-56);
    t.part(TOUCH)!.querySelector<HTMLButtonElement>('.warn-item')!.click();
    expect(t.went.at(-1)).toEqual([4, [t.d.nc!.moves.line.indexOf(4)], true]);
    // 받지 않는 값은 걸지 않는다
    put(t, '바이스 — 조의 폭', '0');
    expect([t.sim.state().fixtures!.touches, asked.length]).toEqual([1, 3]);
    const side = t.part('고정구')!.querySelector<HTMLSelectElement>('[aria-label="바이스 — 무는 쪽"]')!;
    side.value = '0';
    side.dispatchEvent(new Event('change'));
    work();
    // X 옆면을 무는 조는 폭이 152라 Y −46 ~ 106을 차지해, 앞쪽을 지나는 날이 조를 가로지른다
    expect(items(t.part(TOUCH))).toEqual(['5번 줄T1 날 · 바이스 · 깊이 3 mm']);
    press(t.part('고정구')!, '바이스 빼기');
    expect(document.activeElement!.textContent).toBe('바이스 놓기');
    expect([t.sim.state().fixtures, t.part(TOUCH), t.sim.sceneFor(t.d).meshes.filter((m) => m.id.startsWith('sim-fixture')), localStorage.getItem('opencad-nc.sim.fixtures')]).toEqual([null, undefined, [], '{}']);
  });

  it('클램프를 여럿 놓고 여유를 고친다. 자루 · 홀더의 치수와 지름을 모르는 공구는 보지 못했다고 적는다. 이름마다 기억한다', () => {
    const t = tab();
    press(t.part('고정구')!, '클램프 더하기');
    press(t.part('고정구')!, '클램프 더하기');
    // 왼쪽 윗모서리에 걸친 클램프(X −20 ~ 20, Y 20 ~ 40, Z 0 ~ 12)를 Z 5로 건넌다
    expect(items(t.part(TOUCH))).toEqual(['7번 줄T1 날 · 클램프 1 · 급속 · 깊이 7 mm']);
    // 오른쪽 클램프(X 80 ~ 120)의 귀(80, 20)와 (140, 4.7) → (−10, 30)인 길의 거리는 5.108
    put(t, '클램프 1 — Z 범위 — 최대', '4.5');
    expect([items(t.part(TOUCH)), items(t.part('고정구에 1 mm보다'))]).toEqual([[], ['7번 줄T1 날 · 클램프 1 · 급속 · 틈 0.5 mm', '7번 줄T1 날 · 클램프 2 · 급속 · 틈 0.108 mm']]);
    put(t, '고정구에서 띄울 여유', '0.1');
    expect(t.part('고정구에 0.1 mm보다')).toBeUndefined();
    expect(hints(t.part(TOUCH))).toMatch(/자루 치수를 적지 않은 공구 1개[^]*홀더 치수를 적지 않은 공구 1개/);
    // 셈하는 동안에는 얼마나 왔는지 보인다(탭을 다시 그리지 않고 그 칸만)
    held = true;
    put(t, '고정구에서 띄울 여유', '0.3');
    const wait = [...document.body.querySelectorAll('section')].find((x) => x.querySelector('h3')!.textContent === TOUCH)!;
    const said = wait.querySelector('.hint')!.textContent;
    last!.onmessage!({ data: { type: 'fixture', gen: 0, at: 0.42 } });
    expect([said, wait.isConnected, wait.querySelector('.hint')!.textContent, t.sim.state().fixtures!.touches]).toEqual(['계산하는 중… 0%', true, '계산하는 중… 42%', -1]);
    held = false;
    put(t, '고정구에서 띄울 여유', '0.1');
    // 같은 이름을 새로 열면 그대로 있고, 다른 이름에는 없다
    const again = tab();
    expect([again.sim.state().fixtures!.pieces, again.part('고정구')!.querySelector<HTMLInputElement>('[aria-label="클램프 1 — Z 범위 — 최대"]')!.value]).toEqual([2, '4.5']);
    expect(tab(TEXT, 'b.nc').sim.state().fixtures).toBeNull();
    // 단위가 바뀐 같은 이름의 프로그램에서는 값을 옮긴다
    const inch = tab(TEXT.replace('G21', 'G20'), 'a.nc', { min: [0, 0, -1], max: [4, 2, 0] });
    expect(inch.part('고정구')!.querySelector<HTMLInputElement>('[aria-label="클램프 1 — X 범위 — 최소"]')!.value).toBe('-0.787402');
    // 망가진 저장값은 버린다
    localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify({ 'c.nc': { units: 'mm', clear: 'x', faces: { up: { vise: { size: [1, 2] }, clamps: [[1, 2, 3], [0, 0, 0, 1, 1, null], [0, 0, 0, 9, 9, 9]], files: [{ name: 3 }] } } }, 'd.nc': 7 }));
    expect([tab(TEXT, 'c.nc').sim.state().fixtures!.pieces, tab(TEXT, 'd.nc').sim.state().fixtures]).toEqual([1, null]);
  });

  it('파일을 놓는다: 단위와 자리를 고치고, 새로 연 창에서는 다시 고르라고 한다', async () => {
    const t = tab();
    // 클램프와 같은 상자를 인치로 적은 STL
    const m = boxMesh({ min: [-20, 20, 0], max: [15, 40, 12] });
    const stl = new DataView(new ArrayBuffer(84 + 50 * 12));
    stl.setUint32(80, 12, true);
    m.forEach((v, i) => stl.setFloat32(84 + 50 * Math.floor(i / 9) + 12 + 4 * (i % 9), v / 25.4, true));
    const choose = async (data: ArrayBuffer, name: string, press1: () => void): Promise<void> => {
      let input: HTMLInputElement | null = null;
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
        input = this;
      });
      press1();
      const file = new File([data], name);
      Object.defineProperty(file, 'arrayBuffer', { value: async () => data });
      Object.defineProperty(input!, 'files', { value: [file] });
      input!.dispatchEvent(new Event('change'));
      expect(t.part('고정구')!.textContent).toContain('파일을 읽는 중입니다…');
      await vi.waitFor(() => expect(t.part('고정구')!.textContent).not.toContain('파일을 읽는 중입니다…'));
      work();
    };
    await choose(stl.buffer, 'clamp.stl', () => press(t.part('고정구')!, '파일에서 더하기…'));
    // 문서의 단위(mm)로 읽어 아주 작다: 원점 곁의 부스러기를 5번 줄이 지난다
    expect([t.sim.state().fixtures, items(t.part(TOUCH)).map((x) => x.slice(0, 4))]).toEqual([{ pieces: 1, touches: 1, near: 0 }, ['5번 줄']]);
    const unit = t.part('고정구')!.querySelector<HTMLSelectElement>('[aria-label="clamp.stl 단위"]')!;
    unit.value = 'inch';
    unit.dispatchEvent(new Event('change'));
    work();
    expect(items(t.part(TOUCH))).toEqual([expect.stringMatching(/^7번 줄T1 날 · clamp\.stl · 급속 · 깊이 (7|6\.9\d*|7\.0\d*) mm$/)]);
    expect(hints(t.part(TOUCH))).toContain('칸마다의 가장 높은 데로');
    put(t, 'clamp.stl Z 옮길 거리', '-8');
    expect(items(t.part(TOUCH))).toEqual([]);
    // 읽지 못하는 파일은 알리고 그대로 둔다
    await choose(new TextEncoder().encode('G0 X0').buffer as ArrayBuffer, 'b.stl', () => press(t.part('고정구')!, '파일에서 더하기…'));
    expect([document.body.textContent!.includes('b.stl: 파일을 읽지 못했습니다(STL·3MF·OBJ 파일이 아니거나 삼각형이 없습니다).'), t.sim.state().fixtures!.pieces]).toEqual([true, 1]);
    // 새 창: 값은 있고 모양은 없다
    const next = tab();
    expect([next.sim.state().fixtures, hints(next.part(TOUCH)), next.part('고정구')!.textContent!.includes('파일을 다시 고르면 같은 자리에 놓습니다')]).toEqual([null, expect.stringContaining('파일을 다시 골라야 하는 고정구 1개'), true]);
    expect(next.part('고정구')!.querySelector<HTMLInputElement>('[aria-label="clamp.stl Z 옮길 거리"]')!.value).toBe('-8');
  });

  it('여러 면: 자리를 아는 면에서는 그대로 물려 있고, 상자를 끄면 그 면만. 놓이지 않은 면은 보지 않았다고 적는다. 네 언어에 한국어가 남지 않는다', () => {
    // 윗면, +X면(조가 있는 앞쪽 아래를 지난다), 회전축만 돌린 면
    const t = tab('G21 G90 G54\nT1 M6 (D10)\nG0 X50 Y30 Z50\nG1 Z-2 F500\nX80\nG0 Z50\nG68.2 X100 Y0 Z-10 I90 J90 K0\nG53.1\nG0 X30 Y-5 Z50\nG1 Z-10 F500\nX3\nG0 Z50\nG69\nG0 A0 B0 C0\nG0 B90\nG0 X0 Y0 Z50\nG1 Z-3 F500\nX20\nG0 Z50\nM30\n');
    const [up, side, turned] = t.sim.state().faces!.list.map(([k]) => k) as [string, string, string];
    const look = (face: string): string[] => {
      t.sim.setOptions({ face });
      work();
      return items(t.part(TOUCH));
    };
    look('whole');
    press(t.part('고정구')!, '바이스 놓기');
    put(t, '바이스 — 물린 깊이', '10');
    const hit = '11번 줄T1 날 · 바이스 · 깊이 36 mm';
    expect(look('whole')).toEqual([expect.stringMatching(/^11번 줄T1 날 · 바이스 · 깊이 36 mm · 옆으로 2 mm$/)]);
    expect([look(side), hints(t.part('고정구')).includes('다른 면 1개에 놓은 고정구도 함께')]).toEqual([[expect.stringContaining(hit)], true]);
    // 자리를 모르는 면에는 물려 있지 않다: 보지 않았다고 한다
    const blind = [TOUCH, '고정구를 정하지 않은 면 1개는 보지 않았습니다.'];
    const only = (): string[] => [t.part(TOUCH)!.querySelector('h3')!.textContent!, hints(t.part(TOUCH))];
    expect([look(turned), only(), hints(t.part('고정구')).includes('이 면에서 깎을 때만')]).toEqual([[], blind, true]);
    look(up);
    t.part('고정구')!.querySelector<HTMLInputElement>('.opt input')!.click();
    work();
    expect([look(side), only()]).toEqual([[], blind]);
    look('whole');
    expect(hints(t.part(TOUCH))).toContain('고정구를 정하지 않은 면 1개는 보지 않았습니다.');
    press(t.part('고정구')!, '클램프 더하기');
    const texts: string[] = [];
    for (const s of [t.part('고정구')!, t.part(TOUCH)!]) {
      const walk = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) texts.push(walk.currentNode.textContent!);
      for (const el of s.querySelectorAll('[aria-label]')) texts.push(el.getAttribute('aria-label')!);
    }
    const rare = ['고정구에 닿을 수 있음 2곳', '틈 0 ~ 0.3 mm', '클램프 2 빼기', '파일을 다시 골라야 하는 고정구 1개는 보지 않았습니다.', '지름을 모르는 공구 2개는 기본값으로 봤습니다.', '고정구에 닿는지 셈하지 못했습니다: 메모리가 모자랍니다.', '이 창을 새로 열어 파일의 모양이 없습니다. 파일을 다시 고르면 같은 자리에 놓습니다.', '파일에 읽지 못한 부분이 있습니다. 빠진 곳에 닿는 것은 알 수 없습니다.', '파일 다시 고르기…', '「소재 깎기」를 켜면 3D에 보이고 닿는 줄을 찾습니다.', '소재 상자를 절삭 범위에서 추정해 바이스의 자리도 추정입니다. 소재의 바닥과 옆면을 실제와 맞추십시오.', '닿지는 않지만 물린 자리나 공구 길이가 조금만 달라도 닿을 수 있는 줄입니다.', '고정구에 닿은 곳'];
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => [...texts, ...rare].filter((x) => /[가-힣]/.test(translate(x, lang, true))).map((x) => `${lang}: ${x}`))).toEqual([]);
  });
});
