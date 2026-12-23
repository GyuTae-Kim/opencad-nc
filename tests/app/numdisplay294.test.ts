// @vitest-environment jsdom
/**
 * 294차: 치수·숫자 표시 일관성 견딤 — 같은 값(측정 거리·dx·dy·dz·고른 점 좌표·주축·시간)이 측정 띠·상태 막대·패널 아래 띠·정보 탭·재생 띠·
 * 캔버스 측정 글상자(그림 저장 PNG도 같은 글 — 코어 toBlob)·키보드 알림(화면 낭독기 aria-live)에서 같은 자릿수·반올림으로 보이는지. 번호는 .runtime/r294/progress.md (A) 표와 같다.
 * N1 순수(서식 함수 — fmtNum·keySnapNumber·measureLabelFormat·formatDuration·formatMs): 표본 값(12.34549·-0.0004·0·1e21·-1e-9)의 글에
 *    「-0」·지수 꼴(1e+21)·NaN·Infinity가 없고(나), 시간 글이 「0:60.0」·「1분 60초」처럼 올림을 넘기지 않는다(G4)
 * N2 실제 앱(jsdom·가짜 뷰어 — 해석은 워커와 같은 길 parseForView): 큰 mm 장면(대각선 2 m — 코어 글상자 자릿수 2)·인치 장면(G20 — 코어 자릿수 5, 키보드 알림 4)에서
 *    같은 측정 결과·고른 점을 넣고 자리마다 글을 모아 수 값을 견준다(가)(다)(마). 캔버스 글상자는 앱이 코어에 넘긴 글 꼴(setMeasureFormat)을
 *    코어와 같은 둘째 인자(코어 셈 measureDigits·measureNumber — 코어 README 0.31.0 절의 기본 줄 꼴)로 불러 얻는다.
 *    1e21 거리·고른 점·S1e21 주축(나), 59.97초 프로그램의 정보 탭·재생 띠 시간(G4)
 * N3(546차 — IFC 6차 꼴): 큰 좌표(1234567·25억)·이송 F12345.6·3천 시간 넘는 예상 시간이 자리마다 같은 수인지(유효 자릿수로 줄인 1234570·지수 꼴 2.5e+9 없음) — 첫 셈 0(가드)
 * 어긴 것은 목록 전체를 메시지로 낸다. 전역 가짜(matchMedia·ResizeObserver·rAF)는 시험마다, 오류 듣개는 파일 끝에 되돌린다(파일 끝 시계는 setupFiles — 19번).
 * 깎기 탭은 켜지 않는다(18번). 기다림은 조건과 마감 시간으로(13번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    current: unknown = null;
    picks: ((p: unknown, e: object) => void)[] = [];
    measures: ((m: unknown) => void)[] = [];
    /** 앱이 넘긴 측정 글상자 글 꼴(setMeasureFormat)과 키보드 붙잡기 선택(setKeyboardSnap) */
    labelFormat: ((m: unknown, c: unknown) => string[]) | null = null;
    keySnap: { formatNumber?: (v: number, c: object) => string; announce?: (a: object) => void } | null = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: unknown): void {
      this.current = s;
    }
    onPick(cb: (p: unknown, e: object) => void): () => void {
      this.picks.push(cb);
      return () => {};
    }
    onMeasure(cb: (m: unknown) => void): () => void {
      this.measures.push(cb);
      return () => {};
    }
    setMeasureFormat(f: (m: unknown, c: unknown) => string[]): void {
      this.labelFormat = f;
    }
    setKeyboardSnap(o: FakeViewer['keySnap']): void {
      this.keySnap = o;
    }
    getProjection(): string {
      return 'perspective';
    }
    getRenderMode(): string {
      return 'shadedEdges';
    }
    groups(): unknown[] {
      return [];
    }
  }
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { measureDigits, measureNumber, type MeasureFormatCore } from 'opencad-viewer3d';
import type { Scene3d } from 'opencad-viewer3d/types';
import { NcViewerApp } from '../../src/app/app';
import { fmtNum, formatMs } from '../../src/app/format';
import { keySnapNumber } from '../../src/app/keysnap';
import { measureLabelFormat } from '../../src/app/measure-label';
import { RecentStore } from '../../src/app/recent';
import { formatDuration } from '../../src/view/playback';
import { memoryBackend } from './recent-memory';

type Box = { min: readonly number[]; max: readonly number[] };
type M = { distance: number; dx: number; dy: number; dz: number };
/** (나) 화면 글에 나오면 안 되는 꼴: 음의 0(「-0」·「-0.000」), 지수 꼴(「1e+21」), NaN·Infinity */
const BAD = /(^|[^\d.])-0(?:\.0+)?(?![\d.])|\de[+-]\d|NaN|Infinity|∞/;
/** 글 안의 수(천 단위 쉼표를 뺀 값) */
const nums = (s: string): number[] => (s.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []).map((t) => Number(t.replace(/,/g, '')));
const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** 코어가 글 꼴에 넘기는 둘째 인자(코어 셈 그대로 — 장면 대각선 자릿수, 기본 줄 꼴은 코어 README 0.31.0 절) */
function coreArg(m: M, box: Box, unit: string): MeasureFormatCore {
  const digits = measureDigits(box);
  const num = (v: number): string => measureNumber(v, digits);
  const lines = [`거리 ${num(m.distance)}${unit ? ` ${unit}` : ''}`, `ΔX ${num(m.dx)}  ΔY ${num(m.dy)}  ΔZ ${num(m.dz)}`];
  return { lines, num, digits, unit, source: 'measure' };
}
const ksCore = (kind: string, unit: string): object => ({ kind, text: '코어 글', digits: 2, unit });

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const viewer = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 정보 탭의 이름 → 값 */
const props = (): Record<string, string> =>
  Object.fromEntries([...document.querySelectorAll('.panel-body .prop-row')].map((r) => [r.querySelector('.k')?.textContent ?? '', r.querySelector('.v')?.textContent ?? '']));

/** 큰 mm 장면(대각선 약 2 m — 코어 글상자 자릿수 2), 인치 장면(G20 — 코어 자릿수 5), 주축 1e21, 59.97초(이송 999.5 mm · F1000) */
const BIG = 'G21 G90 G17\nG0 X0 Y0 Z5\nG1 Z-1 F1000\nG1 X2000 Y0\nG1 X2000 Y12.34549\nG0 Z5\nM30\n';
const INCH = 'G20 G90 G17\nG0 X0 Y0 Z0.1\nG1 Z0 F10\nG1 X1.23456 Y0\nG1 X1.23456 Y0.5\nM30\n';
const HUGE_S = 'G21 G90 G17\nS1000000000000000000000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X10\nM30\n';
const TIME = 'G21 G90 G94\nG0 X0 Y0 Z0\nG1 X999.5 F1000\nM30\n';
/** 546차(IFC 6차 꼴 — 속성 칸 toPrecision(6)이 1234567을 1234570·25억을 2.500e+9로): 큰 좌표 X1234567·Y25억, 이송 F12345.6, 3천 시간 넘는 예상 시간 */
const FAR546 = 'G21 G90 G17\nG0 X0 Y0 Z5\nG1 Z-1 F12345.6\nG1 X1234567 Y2500000000\nM30\n';

/**
 * 측정 결과 m을 넣고 자리마다 [거리, dx, dy, dz] 글을 모은다: 측정 띠(aria-live 칸)·상태 막대·패널 아래 띠·캔버스 글상자(앱 글 꼴 + 코어 둘째 인자)·
 * 키보드 알림 수 꼴(앱이 코어에 넘긴 formatNumber — 화면 낭독기가 읽는 글)
 */
async function measureTexts(app: NcViewerApp, m: M, unit: string): Promise<Record<string, string>> {
  app.toggleMeasure(true);
  expect(await until(() => viewer().measureMode && !!viewer().labelFormat && !!viewer().keySnap?.formatNumber)).toBe(true);
  viewer().measures[0]!({ a: [0, 0, 0], b: [m.distance, 0, 0], ...m });
  expect(await until(() => !!text('.mb-value'))).toBe(true);
  const box = app.doc!.scene.bounds as Box;
  const k = viewer().keySnap!.formatNumber!;
  const foot = [...document.querySelectorAll<HTMLElement>('.panel-foot div')].find((d) => d.textContent?.startsWith('거리 '))?.textContent ?? '(패널 아래 띠 없음)';
  return {
    '측정 띠': `${text('.mb-value')} ${text('.mb-value + .mb-sub')}`,
    '상태 막대': text('.st-sel'),
    '패널 아래 띠': foot,
    '캔버스 글상자·PNG': viewer().labelFormat!({ ...m, units: unit === 'in' ? 'inch' : 'mm' }, coreArg(m, box, unit)).join(' / '),
    '키보드 알림': ['distance', 'dx', 'dy', 'dz'].map((kind) => k(m[kind === 'distance' ? 'distance' : (kind as 'dx' | 'dy' | 'dz')], ksCore(kind, unit))).join(' · '),
  };
}

/** 모은 글을 측정 띠 값과 견준다(수 값 — 쉼표 뺌), (나) 꼴도 본다 */
function compare(name: string, texts: Record<string, string>, bad: string[]): void {
  const ref = nums(texts['측정 띠']!);
  for (const [where, t] of Object.entries(texts)) {
    if (BAD.test(t)) bad.push(`${name} ${where}: (나) 「${t}」`);
    if (!same(nums(t), ref)) bad.push(`${name} ${where}: 「${t}」 → [${nums(t).join(', ')}] ≠ 측정 띠 [${ref.join(', ')}]`);
  }
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  localStorage.clear();
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('294차 치수·숫자 표시 일관성', () => {
  it('N1 서식 함수 — 표본 값(12.34549·-0.0004·0·1e21·-1e-9)의 글에 -0·지수 꼴·NaN·Infinity가 없고(나), 시간 올림이 다음 분·시로 넘어간다(G4)', () => {
    const bad: string[] = [];
    const mm = keySnapNumber('mm');
    const inch = keySnapNumber('inch');
    const label = measureLabelFormat(() => 'ko');
    const box: Box = { min: [0, 0, 0], max: [2000, 12, 6] };
    for (const v of [12.34549, -0.0004, 0, 1e21, -1e-9]) {
      const m: M = { distance: Math.abs(v), dx: v, dy: -v, dz: 0 };
      const rows: [string, string][] = [
        ['fmtNum', fmtNum(v)],
        ['keySnapNumber mm 거리', mm(Math.abs(v), ksCore('distance', 'mm') as never) ?? ''],
        ['keySnapNumber inch x', inch(v, ksCore('x', 'in') as never) ?? ''],
        ['캔버스 글상자', label({ ...m, units: 'mm' } as never, coreArg(m, box, 'mm')).join(' / ')],
        ['formatDuration', formatDuration(v)],
        ['formatMs', formatMs(v)],
      ];
      for (const [where, t] of rows) if (BAD.test(t)) bad.push(`${where}(${v}): 「${t}」`);
    }
    const times: [string, string, string][] = [
      ['formatDuration(59.97)', formatDuration(59.97), '1:00.0'],
      ['formatDuration(119.96)', formatDuration(119.96), '2:00.0'],
      ['formatDuration(3599.97)', formatDuration(3599.97), '1:00:00'],
      ['formatDuration(59.94)', formatDuration(59.94), '0:59.9'],
      ['formatDuration(5)', formatDuration(5), '0:05.0'],
      ['formatDuration(3725.5)', formatDuration(3725.5), '1:02:05'],
      ['formatMs(59600)', formatMs(59600), '1분 0초'],
      ['formatMs(119600)', formatMs(119600), '2분 0초'],
      ['formatMs(59400)', formatMs(59400), '59초'],
      ['formatMs(9960)', formatMs(9960), '10초'],
      ['formatMs(125000)', formatMs(125000), '2분 5초'],
    ];
    for (const [where, got, want] of times) if (got !== want) bad.push(`${where}: 「${got}」 ≠ 「${want}」`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('N2 실제 앱 — 같은 측정 결과·고른 점·주축·시간을 자리마다 모아 견준다(가)(나)(다)(마)·G4', async () => {
    const t0 = performance.now();
    const bad: string[] = [];

    // ① 큰 mm 장면: 측정 띠·상태 막대·패널 아래 띠·캔버스 글상자·키보드 알림의 거리·dx·dy·dz
    let app = makeApp();
    expect(await app.openBuffer('big.nc', bytes(BIG))).toBe(true);
    app.togglePanel(true);
    compare('① 큰 mm 장면', await measureTexts(app, { distance: 12.34549, dx: -0.0004, dy: 12.3454, dz: -1e-9 }, 'mm'), bad);

    // ② 인치 장면: 고른 점(상태 막대 ↔ 고르기 알림 ↔ 측정 알림 x 꼴 ↔ 정보 탭 최대 X), 측정 거리(①과 같은 자리)
    app = makeApp();
    expect(await app.openBuffer('inch.nc', bytes(INCH))).toBe(true);
    app.togglePanel(true);
    const cut = (viewer().current as Scene3d).lines.find((l) => l.id.startsWith('nc-'))!;
    // 절삭 범위 최대(정보 탭)와 같은 점 — X 1.23456 · Y 0.5 · Z 0.1(G1 Z0의 출발 높이)
    const P: [number, number, number] = [1.23456, 0.5, 0.1];
    const pick = { kind: 'line', id: cut.id, index: 3, point: P };
    viewer().picks[0]!(pick, { front: pick, clicks: 1, button: 0, pointerType: 'mouse' });
    expect(await until(() => /1\.23/.test(text('.st-sel')))).toBe(true);
    viewer().keySnap!.announce!({ mode: 'pick', reason: 'move', pick, index: 0, count: 1, snap: null, text: '' });
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!document.querySelector('.panel-body .prop-row'))).toBe(true);
    const k = viewer().keySnap!.formatNumber!;
    const pts: Record<string, string> = {
      '상태 막대 고른 점': text('.st-sel'),
      '고르기 알림(aria-live)': text('.key-live'),
      '측정 알림 x·y·z 꼴': P.map((v, i) => k(v, ksCore('xyz'[i]!, 'in'))).join(', '),
      '정보 탭 절삭 범위 최대': props()['최대'] ?? '(없음)',
    };
    const want = nums(pts['측정 알림 x·y·z 꼴']!);
    for (const [where, t] of Object.entries(pts)) {
      const got = nums(t).slice(-3);
      if (BAD.test(t)) bad.push(`② 인치 ${where}: (나) 「${t}」`);
      if (!same(got, want)) bad.push(`② 인치 ${where}: 「${t}」 → 끝 세 수 [${got.join(', ')}] ≠ 측정 알림 [${want.join(', ')}]`);
    }
    window.opencadApp!.setPanelTab('code');
    compare('② 인치 장면', await measureTexts(app, { distance: 1.23456, dx: 1.23456, dy: 0, dz: -0.0004 }, 'in'), bad);

    // ③ 아주 큰 값: S1e21 주축(재생 띠의 이동 상태 — 마지막 이동, 패널을 닫고), 1e21 고른 점(상태 막대 ↔ 고르기 알림), 1e21 측정 거리(패널을 열고)
    app = makeApp();
    expect(await app.openBuffer('huge.nc', bytes(HUGE_S))).toBe(true);
    app.togglePanel(false);
    app.seek(app.playbackInfo()!.total);
    expect(await until(() => !!text('.ps-state'))).toBe(true);
    const line = (viewer().current as Scene3d).lines.find((l) => l.id.startsWith('nc-'))!;
    const far = { kind: 'line', id: line.id, index: 2, point: [1e21, 0, 0] };
    viewer().picks[0]!(far, { front: far, clicks: 1, button: 0, pointerType: 'mouse' });
    viewer().keySnap!.announce!({ mode: 'pick', reason: 'move', pick: far, index: 0, count: 1, snap: null, text: '' });
    const big: Record<string, string> = { '재생 띠 이동 상태(주축)': text('.ps-state'), '상태 막대 고른 점': text('.st-sel'), '고르기 알림(aria-live)': text('.key-live') };
    if (!/ S\d/.test(big['재생 띠 이동 상태(주축)']!)) bad.push(`③ 재생 띠 이동 상태에 주축 글이 없음: 「${big['재생 띠 이동 상태(주축)']}」`);
    for (const [where, t] of Object.entries(big)) if (BAD.test(t)) bad.push(`③ 1e21 ${where}: (나) 「${t}」`);
    app.togglePanel(true);
    if (!same(nums(big['상태 막대 고른 점']!).slice(-3), nums(big['고르기 알림(aria-live)']!).slice(-3))) bad.push(`③ 1e21 고른 점: 상태 막대 「${big['상태 막대 고른 점']}」 ≠ 고르기 알림 「${big['고르기 알림(aria-live)']}」`);
    compare('③ 1e21 거리', await measureTexts(app, { distance: 1e21, dx: 1e21, dy: 0, dz: 0 }, 'mm'), bad);

    // ④ 59.97초 프로그램: 정보 탭 예상 시간·이송/급속/휴지, 재생 띠 끝 시각(같은 formatDuration)
    app = makeApp();
    expect(await app.openBuffer('time.nc', bytes(TIME))).toBe(true);
    const total = app.playbackInfo()!.total;
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!props()['예상 시간'])).toBe(true);
    const info = props();
    app.togglePanel(false);
    // 재생 띠: 59.97초 자리(앞 급속 시간과 상관없이 그 시각의 글)
    app.seek(59.97);
    expect(await until(() => !!text('.ps-time'))).toBe(true);
    // 이송 시간 = 999.5 mm ÷ 1000 mm/분 = 59.97초(정보 탭 「이송 · 급속 · 휴지」의 첫 칸), 예상 시간은 앞 급속까지(출발 자리에 따라 — 60초 꼴 넘김만 본다)
    const times: Record<string, string> = {
      '정보 탭 이송(이송 · 급속 · 휴지 첫 칸)': (info['이송 · 급속 · 휴지'] ?? '').split(' · ')[0]!,
      '재생 띠 59.97초 자리': text('.ps-time').split(' / ')[0]!,
    };
    for (const [where, t] of Object.entries(times)) if (t !== '1:00.0') bad.push(`④ 59.97초 ${where}: 「${t}」(「1:00.0」이어야)`);
    for (const [where, t] of Object.entries({ '정보 탭 예상 시간': info['예상 시간'] ?? '', '재생 띠 전체': text('.ps-time') })) if (!t || /:60(\.\d)?(?!\d)/.test(t)) bad.push(`④ 전체 ${total}초 ${where}: 「${t}」`);

    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  it('N3 실제 앱(546차) — 큰 좌표 1234567·2500000000·이송 F12345.6·긴 시간이 정보 탭·상태 막대·패널 아래 띠·고르기 알림·재생 띠에서 같은 수(유효 자릿수로 줄이거나 지수 꼴 없음)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await app.openBuffer('far.nc', bytes(FAR546))).toBe(true);
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!props()['예상 시간'])).toBe(true);
    const info = props();
    window.opencadApp!.setPanelTab('code');
    const line = (viewer().current as Scene3d).lines.find((l) => l.id.startsWith('nc-'))!;
    const pick = { kind: 'line', id: line.id, index: 1, point: [1234567, 2500000000, -1] };
    viewer().picks[0]!(pick, { front: pick, clicks: 1, button: 0, pointerType: 'mouse' });
    expect(await until(() => /2,500,000,000/.test(text('.st-sel')))).toBe(true);
    viewer().keySnap!.announce!({ mode: 'pick', reason: 'move', pick, index: 0, count: 1, snap: null, text: '' });
    const foot = [...document.querySelectorAll<HTMLElement>('.panel-foot div')].map((d) => d.textContent ?? '').find((t) => t.includes('2,500,000,000')) ?? '(패널 아래 띠 없음)';
    const pts: Record<string, string> = { '정보 탭 최대': info['최대'] ?? '(없음)', '상태 막대 고른 점': text('.st-sel'), '패널 아래 띠': foot, '고르기 알림(aria-live)': text('.key-live') };
    for (const [where, t] of Object.entries(pts)) {
      const n = nums(t);
      if (BAD.test(t) || /1234570|1\.23457|2\.5e|2\.500e/.test(t)) bad.push(`좌표 ${where}: 꼴 「${t}」`);
      if (!n.includes(1234567) || !n.includes(2500000000)) bad.push(`좌표 ${where}: 「${t}」 → [${n.join(', ')}]에 1234567·2500000000이 없음`);
    }
    app.togglePanel(false);
    app.seek(app.playbackInfo()!.total);
    expect(await until(() => !!text('.ps-state'))).toBe(true);
    const feeds: Record<string, string> = { '상태 막대': text('.st-sel'), '재생 띠 이동 상태': text('.ps-state') };
    for (const [where, t] of Object.entries(feeds)) if (!/F12,345\.6(?![\d])/.test(t)) bad.push(`이송 ${where}: 「${t}」(F12,345.6이어야)`);
    // 예상 시간(3천 시간 넘음): 정보 탭과 재생 띠 전체 시간이 같은 글(formatDuration — 시:분:초)
    const total = text('.ps-time').split(' / ')[1] ?? '';
    if (!/^\d{4,}:\d\d:\d\d$/.test(total) || total !== info['예상 시간']) bad.push(`예상 시간: 정보 탭 「${info['예상 시간']}」 · 재생 띠 「${total}」`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});
