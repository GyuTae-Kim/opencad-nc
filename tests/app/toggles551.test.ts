// @vitest-environment jsdom
/**
 * 551차: 550차가 남긴 셈 둘을 실제 앱(jsdom·가짜 WebGL 위 실제 3D 코어, 해석 워커만 같은 스레드)으로 셈.
 * - T 꺼진 도구 막대 토글의 눌림: 근거 WAI-ARIA 1.2(읽은 것 — 인용만) aria-disabled true 「its value cannot be changed by the user」(꺼져도 값은 그대로 — 바꿀 수 없을 뿐),
 *   aria-pressed 「If the attribute is not present, the button is not a toggle button.」(빼면 토글이 아님). 그래서 문서가 없어 꺼진 토글(시작 화면·WebGL2 없음)도
 *   aria-pressed를 두고 제 값 — 문서를 열면 쓰일 켜짐 — 을 알린다. 격자·뷰 큐브·좌표축·측정은 이미 그랬고(코어 기본 켜짐 — 열어도 그대로),
 *   패널만 문서가 없으면 「안 눌림」이라 넓은 화면(패널 열림이 기본)에서 열면 누르지 않아도 「눌림」으로 바뀌었다 — 이제 panelOpen 그대로.
 * - V 다른 파일을 읽는 동안 누른 표준 뷰·확대·모형 옮기기(눌림 없는 보기 명령)는 덮개 밑에 비치는 열린 문서(읽기를 멈추면 남는 문서)에 바로 든다.
 *   새 문서는 언제 눌렀든 코어 새 장면 규칙(남동 등각 + 전체 보기 — setScene keepView 없음)으로 시작하고, 투영(뷰어 설정)만 이어진다 — 결정(551차): 그대로
 *   (읽는 동안 누른 것만 새 문서로 옮기면 읽기 시작 바로 앞에 누른 것과 결과가 갈린다). 같은 좌표로 다시 읽기는 읽은 뒤 카메라를 잡아 읽는 동안 누른 보기가 남고,
 *   단위·선반·회전축 등을 바꾼 다시 읽기는 모양이 바뀌어 새로 맞춘다(앱 reparse 설계 그대로).
 * 움직임 줄이기(코어 animate 'auto' — 카메라를 곧바로)라 카메라 기다림 0, 읽기는 손으로 푸는 문(gate). 파일 끝: 가짜 GL·전역·창 크기를 되돌린다(ci-guard 18·19번).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CameraState } from 'opencad-viewer3d';
import { VIEW_LABELS } from 'opencad-viewer3d/camera';
import { installCanvasFakes } from './fake-webgl';

const gate = vi.hoisted(() => ({ hold: null as null | Promise<void> }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      const res = parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
      if (gate.hold) await gate.hold;
      return res;
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 실제 앱을 만드는 시험 파일 — 공용 정리 도우미를 맨 위에서 부른다
useSimTimers();

const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const NC_A = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG2 X20 Y0 I10 J0\nG1 X30 Y10\nG1 X0 Y10\nM30\n';
const NC_B = 'G21 G90\nG0 X100 Y50 Z5\nG1 Z-3 F100\nG1 X180 Y50\nG1 X180 Y90\nG1 X100 Y90\nM30\n';
const SE_YAW = Math.PI / 4;

let restoreGl: (() => void) | null = null;
const size0 = { w: window.innerWidth, h: window.innerHeight };
let phone = false;

function makeApp(asPhone: boolean): NcViewerApp {
  phone = asPhone;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: asPhone ? 390 : 1280 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: asPhone ? 844 : 800 });
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const toolbar = (): HTMLElement => document.querySelector<HTMLElement>('.toolbar')!;
const tool = (label: string): HTMLButtonElement => toolbar().querySelector<HTMLButtonElement>(`.tbtn[aria-label="${label}"]`)!;
/** 켜고 끄는 도구 막대 단추 다섯의 「꺼짐/눌림」 */
const TOGGLES = ['격자', '뷰 큐브', '좌표축', '측정', '패널'];
const look = (): string[] => TOGGLES.map((l) => `${l} ${tool(l).disabled ? '꺼짐' : '켜짐'}/${tool(l).getAttribute('aria-pressed')}`);
const viewsBtn = (): HTMLButtonElement => tool('표준 뷰');
/** 「표준 뷰」 메뉴를 열고 첫 글 조각이 text인 항목을 누른다 */
function press(text: string): void {
  viewsBtn().click();
  const b = [...viewsBtn().closest('.menu-wrap')!.querySelectorAll<HTMLButtonElement>('.menu button')].find((x) => x.firstElementChild?.textContent === text);
  expect(b, `「${text}」 항목`).toBeTruthy();
  b!.click();
}
const camOf = (app: NcViewerApp): CameraState => app.viewer!.getCamera();
const round = (c: CameraState): unknown[] => [c.yaw, c.pitch, c.distance, ...c.target, c.projection].map((x) => (typeof x === 'number' ? Math.round(x * 1e6) / 1e6 : x));

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  restoreGl = installCanvasFakes(800, 600);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  // 움직임 줄이기(코어 animate 'auto' — 카메라를 곧바로), 휴대폰이면 폭 760 미만·손가락도
  const one = (c: string): boolean => /prefers-reduced-motion/.test(c) || (phone && /max-width|pointer: coarse/.test(c));
  vi.stubGlobal('matchMedia', (q: string) => ({
    media: q,
    matches: q.split(',').some((part) => part.split(' and ').every(one)),
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
});
afterAll(() => {
  restoreGl?.();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: size0.w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: size0.h });
  document.body.innerHTML = '';
});

describe('551차 T 꺼진 도구 막대 토글 — aria-pressed를 두고 제 값(WAI-ARIA 1.2 aria-disabled·aria-pressed)', () => {
  it('T1 넓은 화면: 시작 화면·WebGL2 없이 연 뒤·연 뒤 모두 격자·뷰 큐브·좌표축·패널 눌림, 측정 안 눌림 — 문서를 열어도 누르지 않은 단추의 눌림이 바뀌지 않음', async () => {
    const app = makeApp(false);
    const want = (on: string): string[] => ['격자', '뷰 큐브', '좌표축'].map((l) => `${l} ${on}/true`).concat([`측정 ${on}/false`, `패널 ${on}/true`]);
    const start = look();
    // WebGL2를 만들지 못하는 브라우저(550차 셈과 같은 길 — 첫 열기가 시작 화면 오류 칸으로 끝남)
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: (this: HTMLCanvasElement, type: string) => unknown };
    const saved = proto.getContext;
    proto.getContext = function (this: HTMLCanvasElement, type: string) {
      return type === 'webgl2' ? null : saved.call(this, type);
    };
    let failed: boolean;
    try {
      failed = !(await app.openBuffer('a.nc', enc(NC_A)));
    } finally {
      proto.getContext = saved;
    }
    const noGl = look();
    expect(await app.openBuffer('a.nc', enc(NC_A))).toBe(true);
    const opened = look();
    expect([failed, app.viewer !== null, (app as unknown as { panelOpen: boolean }).panelOpen]).toEqual([true, true, true]);
    expect({ start, noGl, opened }).toEqual({ start: want('꺼짐'), noGl: want('꺼짐'), opened: want('켜짐') });
  });

  it('T2 휴대폰(패널을 닫고 시작): 패널은 시작 화면·연 뒤 모두 안 눌림, 연 뒤 패널 숨음', async () => {
    const app = makeApp(true);
    const start = tool('패널').getAttribute('aria-pressed');
    expect(await app.openBuffer('a.nc', enc(NC_A))).toBe(true);
    expect([start, tool('패널').getAttribute('aria-pressed'), app.state().panelOpen]).toEqual(['false', 'false', false]);
  });
});

describe('551차 V 다른 파일·다시 읽기 동안 누른 보기 명령(결정 — 그대로)', () => {
  /** a를 연 뒤 다음 읽기(next)를 문에 세우고 act를 누른 다음 문을 연다 — 누른 뒤 앞 문서 카메라·끝 카메라 */
  async function during(next: (app: NcViewerApp) => Promise<unknown>, act: (() => void) | null): Promise<{ app: NcViewerApp; busy: boolean; mid: CameraState; end: CameraState }> {
    const app = makeApp(false);
    expect(await app.openBuffer('a.nc', enc(NC_A))).toBe(true);
    let release!: () => void;
    gate.hold = new Promise<void>((r) => (release = r));
    const p = next(app);
    act?.();
    const busy = app.state().busy;
    const mid = camOf(app);
    release();
    gate.hold = null;
    await p;
    return { app, busy, mid, end: camOf(app) };
  }
  const openB = (app: NcViewerApp): Promise<unknown> => app.openBuffer('b.nc', enc(NC_B));

  it('V1 다른 파일을 읽는 동안 「위」·「확대」·「모형을 왼쪽으로」: 열린 문서에 바로 들고(덮개 밖 막대), 새 문서는 누르지 않았을 때와 같은 남동 등각 + 전체 보기', async () => {
    const base = await during(openB, null);
    const top = await during(openB, () => press(VIEW_LABELS.top));
    const zoom = await during(openB, () => press('확대'));
    const pan = await during(openB, () => press('모형을 왼쪽으로'));
    const bad: string[] = [];
    for (const [name, r] of [
      ['위', top],
      ['확대', zoom],
      ['모형을 왼쪽으로', pan],
    ] as const) {
      if (!r.busy) bad.push(`${name}: 누른 때 읽는 중이 아님`);
      if (JSON.stringify(round(r.mid)) === JSON.stringify(round(base.mid))) bad.push(`${name}: 열린 문서 카메라가 그대로(명령이 들지 않음)`);
      if (JSON.stringify(round(r.end)) !== JSON.stringify(round(base.end))) bad.push(`${name}: 새 문서 카메라 ${JSON.stringify(round(r.end))}(누르지 않았을 때 ${JSON.stringify(round(base.end))}여야)`);
    }
    if (Math.abs(top.mid.pitch - Math.PI / 2) > 1e-6) bad.push(`「위」 뒤 열린 문서 앙각 ${top.mid.pitch}`);
    if (Math.abs(base.end.yaw - SE_YAW) > 1e-6) bad.push(`새 문서 방위각 ${base.end.yaw}(남동 등각 π/4여야)`);
    expect(bad, `어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('V2 투영(뷰어 설정)은 읽는 동안 바꿔도 새 문서에 이어짐', async () => {
    const r = await during(openB, () => tool('원근 투영(누르면 평행)').click());
    expect([r.busy, r.mid.projection, r.end.projection]).toEqual([true, 'orthographic', 'orthographic']);
  });

  it('V3 같은 좌표로 다시 읽기는 읽는 동안 누른 「위」가 남고, 단위를 바꾼 다시 읽기는 새로 맞춤(남동 등각)', async () => {
    const same = await during((app) => app.reparse({ ...app.doc!.ncOptions }), () => press(VIEW_LABELS.top));
    const inch = await during((app) => app.reparse({ ...app.doc!.ncOptions, units: 'inch' }), () => press(VIEW_LABELS.top));
    expect([same.busy, Math.round(same.end.pitch * 1e6) / 1e6, JSON.stringify(round(same.end)) === JSON.stringify(round(same.mid))]).toEqual([true, Math.round((Math.PI / 2) * 1e6) / 1e6, true]);
    expect([inch.busy, Math.round(inch.mid.pitch * 1e6) / 1e6, Math.round(inch.end.yaw * 1e6) / 1e6]).toEqual([true, Math.round((Math.PI / 2) * 1e6) / 1e6, Math.round(SE_YAW * 1e6) / 1e6]);
  });
});
