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
 *   단위·선반·회전축 등을 바꾼 다시 읽기는 모양이 바뀌어 새로 맞춘다(앱 reparse 설계 그대로 — 552차: 선반 모드가 그대로면 보던 방향으로, 아래 R).
 * - R(552차) 모양이 바뀐 다시 읽기(단위·회전축·정수 단위·선반 체계·주 프로그램)는 남동 등각(선반은 앞)으로 돌아갔다 — 위·옆에서 보다가 단위를 바꾸면 보던 방향을 잃었다.
 *   결정(552차 — 원칙: 다시 읽기는 같은 문서라 사용자가 맞춘 보기(투영·방향)는 지키고 좌표에 매인 것(거리·대상점·단면 자리)만 새로 맞춘다 — 같은 좌표 다시 읽기가
 *   카메라를 통째로 두고 투영은 늘 이어지는 지금 설계와 같은 쪽): 선반 모드가 그대로면 보던 방위각·앙각으로 전체 보기, 선반 모드가 바뀌면(보는 평면이 다른 모드)
 *   그 모드의 처음 보기(선반 앞·밀링 남동 등각 — 연 때와 같음). 다른 NC 뷰어의 다시 읽기 카메라 규칙은 찾지 못함(검색 둘·읽기 하나).
 * - F(553차) 형식(방언)·기계·읽기 설정을 바꾼 다시 읽기는 같은 좌표 길이라 카메라를 통째로 두었다 — 그 바꿈이 경로 범위를 바꾸면(Haas 볼트 구멍·LinuxCNC 선반 반지름·
 *   작업 원점으로 G28·G53·읽지 않는 Siemens 낱말·블록 건너뛰기) 모형이 화면 밖으로 나가거나 한 점만큼 작게 남았다(선반 자동 판별은 형식과 무관 — 바뀌지 않음).
 *   이제 범위가 바뀌면 552차 결정대로 보던 투영·방향 그대로 전체 보기, 범위가 그대로거나 「보기 선택」(반경 보정 경로·꺼진 가공 — 묶음 켜고 끄기처럼)이면 카메라 그대로.
 * 움직임 줄이기(코어 animate 'auto' — 카메라를 곧바로)라 카메라 기다림 0, 읽기는 손으로 푸는 문(gate). 파일 끝: 가짜 GL·전역·창 크기를 되돌린다(ci-guard 18·19번).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CameraState, Scene3d } from 'opencad-viewer3d';
import { VIEW_LABELS } from 'opencad-viewer3d/camera';
import { installCanvasFakes } from './fake-webgl';

const gate = vi.hoisted(() => ({ hold: null as null | Promise<void> }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    // 552차: 여러 파일 작업(함께 여는 파일 — 다섯째 인자)도 워커와 같은 길로
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress?: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      const res = parseForView(name, new Uint8Array(data), (opts ?? {}) as object, () => {}, extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })));
      if (gate.hold) await gate.hold;
      return res;
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { sceneFeatures } from '../../src/app/doc';
import { composeSimScene } from '../../src/app/sim';
import { RecentStore } from '../../src/app/recent';
import { defaultSettings, type NcSettings } from '../../src/app/settings';
import type { NcDialect } from '../../src/model';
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

  it('V3 같은 좌표로 다시 읽기는 읽는 동안 누른 「위」가 남고, 단위를 바꾼 다시 읽기는 그 「위」 방향으로 새로 맞춤(552차 — 전에는 남동 등각)', async () => {
    const same = await during((app) => app.reparse({ ...app.doc!.ncOptions }), () => press(VIEW_LABELS.top));
    const inch = await during((app) => app.reparse({ ...app.doc!.ncOptions, units: 'inch' }), () => press(VIEW_LABELS.top));
    const r = (x: number): number => Math.round(x * 1e6) / 1e6;
    expect([same.busy, r(same.end.pitch), JSON.stringify(round(same.end)) === JSON.stringify(round(same.mid))]).toEqual([true, r(Math.PI / 2), true]);
    // G21이 있는 글이라 단위 고르기는 모양을 바꾸지 않지만 다시 읽기는 「단위를 바꿈」 길(앱 reparse unitsChanged) — 방향은 그대로, 맞춤은 새로
    expect([inch.busy, r(inch.mid.pitch), r(inch.end.pitch), r(inch.end.yaw), fitted(inch.app)]).toEqual([true, r(Math.PI / 2), r(Math.PI / 2), r(inch.mid.yaw), true]);
  });
});

/** 다시 읽은 뒤 카메라가 그 방향의 전체 보기인가(맞춤을 한 번 더 해도 거리·대상점이 그대로 — 되돌려 둔다) */
function fitted(app: NcViewerApp): boolean {
  const v = app.viewer!;
  const a = v.getCamera();
  void v.fit(false);
  const b = v.getCamera();
  v.setCamera(a);
  return Math.abs(a.distance - b.distance) <= 1e-6 * b.distance && a.target.every((t, i) => Math.abs(t - b.target[i]!) <= 1e-6 * b.distance);
}

describe('552차 R 모양이 바뀐 다시 읽기 — 선반 모드가 그대로면 보던 방향으로 전체 보기(결정 552차)', () => {
  const NOUNIT = 'G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X30 Y10\nG1 X0 Y10\nM30\n';
  const LATHE = 'G18 G21 G90 G40\nT0101\nG96 S200 M3\nG0 X50 Z2\nG1 X20 F0.2\nG1 Z-20\nX30 Z-30\nX50\nG0 X100 Z100\nM30\n';
  const ROT = 'G21 G90\nG0 X0 Y0 Z25 A0\nG1 Z20 F100\nG1 X40 A90\nG1 X80 A180\nM30\n';
  const INT = 'G21 G90\nG0 X0 Y0 Z5000\nG1 Z-1000 F100\nG1 X30000 Y10000\nG1 X0 Y10000\nM30\n';
  const MAIN1 = 'O0001\nG21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X10 Y10\nM30\n';
  const MAIN2 = 'O0002\nG21 G90\nG0 X100 Y0 Z5\nG1 Z-1 F100\nG1 X400 Y200\nM30\n';
  /** 바이트만 쥔 파일(filenames.test 꼴 — jsdom File에는 arrayBuffer가 없을 수 있다) */
  const file = (name: string, text: string): File => {
    const bytes = new TextEncoder().encode(text);
    return { name, size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
  };
  type Open = (app: NcViewerApp) => Promise<boolean>;
  type Re = (app: NcViewerApp) => Promise<unknown>;
  const openText = (name: string, text: string): Open => (app) => app.openBuffer(name, enc(text));
  /** 연 뒤 「위」(view 'top') 또는 돌린 방향(방위각 2·앙각 0.3), 평행 투영으로 두고 다시 읽는다 — 앞·뒤 카메라와 뒤가 전체 보기인가 */
  async function reread(open: Open, re: Re, view: 'top' | 'orbit'): Promise<{ before: CameraState; end: CameraState; fit: boolean }> {
    const app = makeApp(false);
    expect(await open(app)).toBe(true);
    const v = app.viewer!;
    if (view === 'top') await v.setView('top', false);
    else v.setCamera({ ...v.getCamera(), yaw: 2, pitch: 0.3 });
    app.setProjection('orthographic');
    const before = camOf(app);
    await re(app);
    return { before, end: camOf(app), fit: fitted(app) };
  }
  const r = (x: number): number => Math.round(x * 1e6) / 1e6;

  it('R1 단위·회전축·정수 단위·선반 체계·주 프로그램: 위·돌린 방향 모두 보던 방위각·앙각·투영 그대로, 그 방향의 전체 보기(고치기 전 열 모두 남동 등각·앞)', async () => {
    const cases: [string, Open, Re][] = [
      ['단위 inch', openText('u.nc', NOUNIT), (a) => a.reparse({ ...a.doc!.ncOptions, units: 'inch' })],
      ['회전축 감기', openText('r.nc', ROT), (a) => a.reparse({ ...a.doc!.ncOptions, rotary: true })],
      ['정수 단위', openText('i.nc', INT), (a) => a.reparse({ ...a.doc!.ncOptions, integerUnits: true })],
      ['선반 체계 B(선반 그대로)', openText('l.nc', LATHE), (a) => a.reparse({ ...a.doc!.ncOptions, latheSystem: 'B' })],
      ['주 프로그램', (a) => a.openFiles([file('a.nc', MAIN1), file('b.nc', MAIN2)]), (a) => a.reparse({ ...a.doc!.ncOptions, jobMain: a.doc!.job!.main === 'a.nc' ? 'b.nc' : 'a.nc' })],
    ];
    const bad: string[] = [];
    for (const [name, open, re] of cases)
      for (const view of ['top', 'orbit'] as const) {
        const { before, end, fit } = await reread(open, re, view);
        if (r(end.yaw) !== r(before.yaw) || r(end.pitch) !== r(before.pitch)) bad.push(`${name} · ${view}: 방향 ${r(end.yaw)}/${r(end.pitch)}(보던 ${r(before.yaw)}/${r(before.pitch)}여야)`);
        if (end.projection !== 'orthographic') bad.push(`${name} · ${view}: 투영 ${end.projection}`);
        if (!fit) bad.push(`${name} · ${view}: 전체 보기가 아님`);
      }
    expect(bad, `어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('R2 선반 모드가 바뀌면 그 모드의 처음 보기(연 때와 같음): 선반 켬 → 앞, 밀링으로 읽기 → 남동 등각 — 모두 전체 보기', async () => {
    const on = await reread(openText('m.nc', NC_A), (a) => a.reparse({ ...a.doc!.ncOptions, lathe: true }), 'top');
    const off = await reread(openText('l.nc', LATHE), (a) => a.reparse({ ...a.doc!.ncOptions, lathe: false }), 'top');
    expect([r(on.end.yaw), r(on.end.pitch), on.fit]).toEqual([0, 0, true]);
    expect([r(off.end.yaw), r(off.end.pitch), off.fit]).toEqual([r(SE_YAW), r(Math.atan(1 / Math.SQRT2)), true]);
  });
});

describe('553차 F 형식(방언)·기계 설정을 바꾼 다시 읽기 — 경로 범위가 바뀌면 보던 투영·방향 그대로 전체 보기(552차 결정과 같게)', () => {
  const LATHE = 'G18 G21 G90 G40\nT0101\nG96 S200 M3\nG0 X50 Z2\nG1 X20 F0.2\nG1 Z-20\nX30 Z-30\nX50\nG0 X100 Z100\nM30\n';
  const HAAS = 'G21 G90 G17\nG0 X0 Y0 Z5\nG81 Z-5 R2 F100\nG70 I100 J0 L6\nG80\nG0 Z5\nM30\n';
  const SIEM = '; siemens\nG71 G90 G17\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X=IC(80) Y20\nG1 X=AC(0) Y=AC(90)\nM30\n';
  const MILL28 = 'G21 G90 G54\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X30 Y10\nG1 X0 Y10\nG0 Z5\nG91 G28 Z0\nG90\nM30\n';
  const MILL53 = 'G21 G90 G54\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X30 Y10\nG1 X0 Y10\nG53 G0 Z0\nG53 G0 X0 Y0\nM30\n';
  const SKIP = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X30 Y10\n/G1 X300 Y200\n/G1 X300 Y-200\nG1 X0 Y10\nM30\n';
  const DOGLEG = 'G21 G90\nG0 X0 Y0 Z50\nG1 Z-1 F100\nG1 X30 Y10\nG0 Z50\nG0 X200 Y20\nG1 Z-1\nM30\n';
  const COMP = 'G21 G90 G17\nT1 M6 (D=20)\nG0 X0 Y-20 Z5\nG1 Z-1 F100\nG42 D1 G1 X0 Y0 F300\nG1 X50\nG1 Y30\nG1 X0\nG1 Y0\nG40 G1 X0 Y-20\nM30\n';
  const MPR = '[H\nVERSION="4.0 Alpha"\n_BSX=600\n_BSY=400\n_BSZ=19\n\n<102 \\BohrVert\\\nXA="100"\nYA="100"\nTI="5"\nDU="8"\n<102 \\BohrVert\\\nXA="900"\nYA="700"\nTI="5"\nDU="8"\nEN="0"\n!\n';
  type Re = (app: NcViewerApp) => Promise<unknown>;
  const dialect = (x: NcDialect): Re => (a) => a.reparse({ ...a.doc!.ncOptions, dialect: x });
  /**
   * 기계·읽기 설정을 바꾼다 — 앱이 기다리지 않고 지금 프로그램을 다시 읽는다(가짜 워커는 마이크로태스크로 끝남). 장면이 바뀔 때까지(횟수 마감 안) 마이크로태스크만 비운다 —
   * 시계를 돌리면 연 때 걸린 맞춤(두 프레임 뒤)이 다시 읽은 뒤에 울려 고친 것처럼 보인다
   */
  const settings = (f: (s: NcSettings) => void): Re => async (a) => {
    const s = defaultSettings();
    f(s);
    const old = a.doc!.scene;
    a.setSettings(s);
    for (let n = 0; a.doc!.scene === old && n < 1000; n++) await Promise.resolve();
    expect(a.doc!.scene, '설정을 바꾼 다시 읽기').not.toBe(old);
  };
  const origin = settings((s) => ((s.offsetMm = [-400, -250, -500]), (s.referenceMm = [0, 0, 0])));
  /**
   * 열고 「위」·돌린 방향(방위각 2·앙각 0.3)·당겨 본 것(거리 0.4배)으로, 평행 투영으로 두고 다시 읽는다(그 사이 시계를 돌리지 않음 — 위 settings) —
   * 앞·뒤 카메라, 뒤가 전체 보기인가, 맞춤 범위가 바뀌었나, 선반 모드 앞·뒤. 설정은 경우마다 비운다
   */
  async function reread(name: string, text: string, re: Re, view: 'top' | 'orbit' | 'zoom') {
    localStorage.clear();
    const app = makeApp(false);
    try {
      expect(await app.openBuffer(name, enc(text))).toBe(true);
      const v = app.viewer!;
      if (view === 'top') await v.setView('top', false);
      else if (view === 'orbit') v.setCamera({ ...v.getCamera(), yaw: 2, pitch: 0.3 });
      else v.setCamera({ ...v.getCamera(), distance: v.getCamera().distance * 0.4 });
      app.setProjection('orthographic');
      const before = camOf(app);
      const box = JSON.stringify(v.fitBounds);
      const lathe = sceneFeatures(app.doc!.scene).lathe;
      await re(app);
      return { before, end: camOf(app), fit: fitted(app), moved: JSON.stringify(v.fitBounds) !== box, lathe: [lathe, sceneFeatures(app.doc!.scene).lathe] };
    } finally {
      localStorage.clear();
    }
  }
  const r = (x: number): number => Math.round(x * 1e6) / 1e6;

  it('F1 경로 범위를 바꾸는 형식·기계 설정: 위·돌린 방향 모두 선반 모드·방위각·앙각·투영 그대로, 그 방향의 전체 보기(고치기 전 카메라를 통째로 두어 화면 밖·아주 작게)', async () => {
    const cases: [string, string, string, Re][] = [
      ['선반 → LinuxCNC(X 반지름 — 두 배)', 'l.nc', LATHE, dialect('linuxcnc')],
      ['밀링 → Haas(G70 볼트 구멍)', 'h.nc', HAAS, dialect('haas')],
      ['Siemens → Fanuc(=IC·=AC를 읽지 않아 작아짐)', 's.mpf', SIEM, dialect('fanuc')],
      ['G28 + 작업 원점·기준점', 'g.nc', MILL28, origin],
      ['G53 + 작업 원점', 'k.nc', MILL53, origin],
      ['블록 건너뛰기(작아짐)', 'b.nc', SKIP, settings((s) => (s.blockDelete = true))],
    ];
    const bad: string[] = [];
    for (const [name, file, text, re] of cases)
      for (const view of ['top', 'orbit'] as const) {
        const { before, end, fit, moved, lathe } = await reread(file, text, re, view);
        if (!moved) bad.push(`${name} · ${view}: 맞춤 범위가 그대로(셈 입력이 틀림)`);
        if (lathe[0] !== lathe[1]) bad.push(`${name} · ${view}: 선반 모드 ${lathe[0]} → ${lathe[1]}`);
        if (r(end.yaw) !== r(before.yaw) || r(end.pitch) !== r(before.pitch)) bad.push(`${name} · ${view}: 방향 ${r(end.yaw)}/${r(end.pitch)}(보던 ${r(before.yaw)}/${r(before.pitch)}여야)`);
        if (end.projection !== 'orthographic') bad.push(`${name} · ${view}: 투영 ${end.projection}`);
        if (!fit) bad.push(`${name} · ${view}: 전체 보기가 아님`);
      }
    expect(bad, `어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('F2 범위가 그대로인 형식·설정과 「보기 선택」(반경 보정 경로·꺼진 가공 — 같은 좌표에 더 그림, 묶음 켜고 끄기처럼)은 당겨 본 카메라를 통째로 둠', async () => {
    const cases: [string, string, string, Re, boolean][] = [
      ['밀링 → Fanuc(범위 그대로)', 'm.nc', MILL28, dialect('fanuc'), false],
      ['도그레그(범위 그대로)', 'd.nc', DOGLEG, settings((s) => (s.dogleg = true)), false],
      ['반경 보정 경로', 'p.nc', COMP, (a) => a.reparse({ ...a.doc!.ncOptions, comp: true }), true],
      ['꺼진 가공 그리기', 'w.mpr', MPR, (a) => a.reparse({ ...a.doc!.ncOptions, mprDisabled: true }), true],
    ];
    const bad: string[] = [];
    for (const [name, file, text, re, grows] of cases) {
      const { before, end, moved } = await reread(file, text, re, 'zoom');
      if (moved !== grows) bad.push(`${name}: 맞춤 범위 바뀜 ${moved}(${grows}여야 — 셈 입력이 틀림)`);
      if (JSON.stringify(round(end)) !== JSON.stringify(round(before))) bad.push(`${name}: 카메라 ${JSON.stringify(round(end))}(보던 ${JSON.stringify(round(before))}여야)`);
    }
    expect(bad, `어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('F3(560차) 깎은 소재가 보이는 동안: 범위가 그대로인 형식 바꿈은 당겨 본 카메라를 통째로 둠, 경로 범위가 바뀌면 전체 보기(고치기 전 늘 소재 없는 전체 보기로 뜀)', async () => {
    const cam = (a: NcViewerApp): string => JSON.stringify(round(camOf(a)));
    for (const [text, to, jumps] of [[MILL28, 'fanuc', false], [HAAS, 'haas', true]] as const) {
      const app = makeApp(false);
      expect(await app.openBuffer('s.nc', enc(text))).toBe(true);
      const v = app.viewer!;
      // 깎기 조각 자리: 경로보다 큰 소재 상자가 보이고, 다시 읽으면(docChanged) 새 계산이 닿기 전까지 문서 장면뿐
      let on = true;
      const b = app.doc!.scene.bounds!;
      const box = { min: b.min.map((x) => x - 5), max: b.max.map((x) => x + 5) } as never;
      const sim = { state: () => ({ shown: on }), docChanged: () => void (on = false), sceneFor: (d: { scene: Scene3d }) => (on ? composeSimScene(d.scene, [], true, box) : d.scene) };
      Object.assign(app, { sim: new Proxy(sim, { get: (t, p) => (p in t ? t[p as keyof typeof t] : () => undefined) }) });
      v.setScene(sim.sceneFor(app.doc!), { keepView: true });
      v.setCamera({ ...v.getCamera(), distance: v.getCamera().distance * 0.4 });
      const before = cam(app);
      await dialect(to)(app);
      expect(on).toBe(false);
      expect([cam(app) !== before, fitted(app)], to).toEqual([jumps, jumps]);
    }
  });
});
