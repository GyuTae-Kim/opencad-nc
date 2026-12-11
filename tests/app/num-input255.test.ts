// @vitest-environment jsdom
/**
 * 255차: 숫자 입력 견딤 — 사용자가 치거나 붙여 넣는 숫자(정보 탭 기계·읽기 설정·선반 노즈 R, 깎기 탭 소재 범위·공구 지름)를 브라우저 꼴로 넣어 본다
 * (감사 표는 .runtime/r255/progress.md — I·S·R·W·Q 번호).
 * - type="number"는 브라우저가 먼저 거른다: 읽지 못한 글(쓰레기·쉼표 소수·U+2212 빼기·전각·앞 +·「5.」·앞뒤 빈칸·1e400)이면 value가 빈 글이고 validity.badInput.
 *   jsdom 22의 값 정리는 사양과 같지만 badInput은 늘 false라(첫 it) 229차 꼴로 validity를 덮어 「빈 글 + badInput」을 흉내 낸다.
 * - (가) 엉뚱한 값으로 계산·저장하지 않음, (나) 거절하면 앞 값·깎기 결과 그대로·칸에 aria-invalid와 받는 꼴 글·다시 칠 수 있음,
 *   (다) 두 readNum(정보 탭·깎기 탭)이 같은 글에 같은 판정(빈 칸만 다름 — 정보 탭은 기본값), (라) 앱이 칸에 넣는 value가 점 소수 글이고 그대로 다시 읽으면 같은 수(화면 언어 다섯).
 * - 고친 것: F1 깎기 탭 소재 칸 value가 |v| ≥ 약 1.8e302면 반올림 셈이 무한대라 「-Infinity」를 넣어 칸이 빈 채였다 →
 *   F2 소재 축 차가 무한대(±1e308)면 격자 칸 수가 NaN이라 배열을 만들다 RangeError — 「메모리가 모자랍니다」로 알렸고, float32 밖(> 3.4e38)이면 높이 격자가 무한대였다 →
 *   이미 있는 소재 상자 오류 글과 그 축 칸 틀림.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(229차 꼴). 깎기 격자는 긴 변 256칸.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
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

import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { SETTINGS_KEY, loadSettings } from '../../src/app/settings';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useFastClosest } from './fast-closest';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();
// 355차(CI 시간): 번역층이 마디마다 부르는 closest를 이 파일 동안 기억하는 matches 오르기로(fast-closest.ts — CPU 표본의 28%가 jsdom closest). 단언은 그대로
useFastClosest();

/** 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

/** Fanuc 선반(T0101 — 보정 구간이 쓰는 공구 T1의 노즈 R 칸이 정보 탭에 생김) */
const LATHE = `O1000\nG18 G21 G40 G99\nT0101\nG0 X80. Z5.\nG42 G1 X40. Z2. F0.2\nG1 Z-20.\nX60.\nG40 G0 X80.\nM30\n`;
const POS = '0보다 큰 수를 넣으십시오.';
const ANY = '-12.5처럼 수를 넣으십시오.';
const STOCK = '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
const LANGS = ['ko', 'en', 'ja', 'zh-CN', 'de'] as const;

/**
 * 브라우저 꼴 글(칸에 친 글 → 브라우저가 준 value · badInput). G = 읽지 못한 글(빈 글 + badInput — 쓰레기·쉼표·U+2212·전각·1e400 모두 이 꼴), C = 지움.
 * 기대: 0보다 큰 수만 받는 두 칸(정보 탭 급속 속도 · 깎기 탭 공구 지름)
 */
const CASES: readonly (readonly [string, string, boolean])[] = [
  ['G', '', true],
  ['C', '', false],
  ['0', '0', false],
  ['-0', '-0', false],
  ['-3', '-3', false],
  ['1e1', '1e1', false],
  ['.5', '.5', false],
];
// 502차: 급속 속도에 뜻 있는 범위 1~1,000,000(tests/app/evidence502) — .5(0.5 mm/분)는 범위 밖(범위 글), 앞 점 소수 꼴 읽기는 깎기 공구 지름 줄이 그대로 셈
const INFO_RAPID = ['거절', '받음', '거절', '거절', '거절', '받음', '범위 밖'];
const RAPID_RANGE = '1~1,000,000 사이의 수를 넣으십시오.';
const SIM_DIA = ['거절', '거절', '거절', '거절', '거절', '받음', '받음'];

// ───────────────────────── DOM 도우미(229차 꼴) ─────────────────────────
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번) */
const quiet = (quietMs = 30): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });
/** 패널 몸통에서 이름(그 언어로 옮긴 글)으로 찾은 숫자 칸 */
const ctl = (label: string, lang = 'ko'): HTMLInputElement => {
  const name = translate(label, lang);
  const el = [...document.querySelectorAll<HTMLInputElement>('.panel-body input')].find((x) => x.getAttribute('aria-label') === name);
  if (!el) throw new Error(`칸 없음: ${label} (${lang})`);
  return el;
};
const has = (label: string, lang = 'ko'): boolean => [...document.querySelectorAll('.panel-body input')].some((x) => x.getAttribute('aria-label') === translate(label, lang));
/** 칸에 글을 치고 change — bad면 브라우저가 읽지 못한 글(빈 값 + validity.badInput) */
function put(el: HTMLInputElement, v: string, bad = false): void {
  Object.defineProperty(el, 'validity', { configurable: true, value: { badInput: bad } });
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
/** [aria-invalid, 설명 칸 글, 그 칸 자리] */
function look(el: HTMLInputElement): [string | null, string | null, string] {
  const id = el.getAttribute('aria-describedby');
  const p = id ? (el.ownerDocument.getElementById(id) ?? el.closest('table, section')?.querySelector(`#${id}`) ?? null) : null;
  if (!p) return [el.getAttribute('aria-invalid'), null, '없음'];
  const at = p.id === 'sim-status' ? '상태 글' : p === el.closest('.prop-row')?.nextElementSibling ? '줄 밑' : p.parentElement === el.closest('td') ? '칸 안' : '딴 자리';
  return [el.getAttribute('aria-invalid'), p.textContent, at];
}
/** 넣은 value를 그대로 다시 읽은 수 */
const back = (el: HTMLInputElement): [string, number] => [el.value, Number(el.value)];
const enc = new TextEncoder();

type Api = NonNullable<typeof window.opencadApp>;
let dispose: (() => void) | undefined;
/** 앱 하나를 세우고 문서를 연다(lathe면 선반 프로그램) */
async function start(o: { lathe?: boolean; i18n?: boolean } = {}): Promise<{ app: NcViewerApp; api: Api }> {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root);
  if (o.i18n) dispose = await installLocalization(root);
  const api = window.opencadApp!;
  if (o.lathe) expect(await api.open('l.nc', LATHE, { lathe: true, comp: true })).toBe(true);
  else expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
  await until(() => !!api.state.parsed);
  api.togglePanel(true);
  return { app, api };
}
/** 다시 읽기(설정을 바꾸면)가 끝나고 패널을 다시 그릴 때까지 */
async function settle(api: Api): Promise<void> {
  await until(() => !!api.state.parsed);
  await quiet();
}
const simDone = (api: Api): boolean => {
  const s = api.state.sim;
  return !!s && s.on && !s.computing && !!s.stats;
};
const simFailed = (): boolean => !!document.getElementById('sim-status')?.hasAttribute('data-fail');

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 229차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  localStorage.setItem('opencad-nc.sim', JSON.stringify({ res: 256, color: 'depth', paths: true }));
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
});

describe('255차 숫자 입력 견딤 — 브라우저 꼴 글·아주 큰 수·언어 꼴·저장 뒤 돌려 읽기', () => {
  it('확인: jsdom의 type=number 값 정리는 사양 꼴(유효한 실수 글 + 유한)이고 badInput은 늘 false다(그래서 시험이 흉내 낸다)', () => {
    const el = document.createElement('input');
    el.type = 'number';
    const minus = String.fromCharCode(0x2212);
    const wide5 = String.fromCharCode(0xff15);
    const cases: [string, string][] = [
      ['2.5', '2.5'],
      ['2,5', ''],
      ['abc', ''],
      ['1e3', '1e3'],
      ['1E-3', '1E-3'],
      ['1e400', ''],
      ['.5', '.5'],
      ['5.', ''],
      ['+5', ''],
      [' 5', ''],
      ['5\n', ''],
      [`${minus}5`, ''],
      [wide5, ''],
      ['-0', '-0'],
      ['1.7976931348623157e+308', '1.7976931348623157e+308'],
      ['Infinity', ''],
      ['NaN', ''],
      ['0x10', ''],
      [`1${'0'.repeat(400)}`, ''],
      [`0.${'3'.repeat(40)}`, `0.${'3'.repeat(40)}`],
    ];
    expect(cases.map(([t]) => ((el.value = t), el.value))).toEqual(cases.map(([, v]) => v));
    el.value = '';
    expect(el.validity.badInput).toBe(false);
  });

  it('(가)(나)(다)(라) 정보 탭(I1·I3·I4): 읽지 못한 글·0·-0·음수는 거절하고 앞 값 그대로, 지운 칸은 기본값, 지수·.5는 그 수로 기억 — 다시 그린 칸·다시 읽은 설정이 같은 수', async () => {
    const t0 = Date.now();
    const { app, api } = await start({ lathe: true });
    api.setPanelTab('info');
    await until(() => has('T1 노즈 R(mm)'));
    await quiet();
    // ① 급속 속도(> 0): 브라우저 꼴 글마다 판정·받는 꼴 글·기억한 값
    const RAPID = '급속 속도(mm/분)';
    const seen: string[] = [];
    const saved: (number | null)[] = [];
    for (const [, v, bad] of CASES) {
      const el = ctl(RAPID);
      put(el, v, bad);
      const [inv, msg] = look(el);
      seen.push(inv === 'true' && msg === POS ? '거절' : inv === 'true' && msg === RAPID_RANGE ? '범위 밖' : inv === null && msg === null ? '받음' : `? ${inv} ${msg}`);
      await settle(api);
      saved.push(app.settings.rapidFeedMm);
    }
    expect(seen).toEqual(INFO_RAPID);
    // 502차: 범위 밖 .5는 기억하지 않음 — 앞 값 10 그대로(전에는 0.5)
    expect(saved).toEqual([null, null, null, null, null, 10, 10]);
    // 저장·다시 읽기·칸(502차: 기억은 앞 값 10, 칸 글은 친 그대로 — 168차 「칸 글은 친 그대로 둔다」)
    expect([loadSettings().rapidFeedMm, JSON.parse(localStorage.getItem(SETTINGS_KEY)!).rapidFeedMm, back(ctl(RAPID))]).toEqual([10, 10, ['.5', 0.5]]);

    // ② T1 노즈 R(> 0): .5는 받고, 읽지 못한 글·음수는 기억한 반지름을 지우지 않는다
    put(ctl('T1 노즈 R(mm)'), '.5');
    await settle(api);
    expect([app.settings.latheTools[1]?.radiusMm, back(ctl('T1 노즈 R(mm)'))]).toEqual([0.5, ['0.5', 0.5]]);
    for (const [v, bad] of [['', true], ['-3', false]] as const) {
      const el = ctl('T1 노즈 R(mm)');
      put(el, v, bad);
      expect(look(el).slice(0, 2), `노즈 R ${v} ${bad}`).toEqual(['true', POS]);
      await settle(api);
      expect(app.settings.latheTools[1]?.radiusMm).toBe(0.5);
    }
    // 다시 칠 수 있다: 받는 값이면 거두고 그 값으로
    put(ctl('T1 노즈 R(mm)'), '0.8');
    await settle(api);
    expect([app.settings.latheTools[1]?.radiusMm, look(ctl('T1 노즈 R(mm)'))]).toEqual([0.8, [null, null, '없음']]);

    // ③ G54 원점 X(signed): 범위 끝(±100,000 mm — 503차 tests/app/evidence503)의 큰 수는 받고 저장·다시 읽은 값·칸 value가 같은 수,
    // 그 밖의 아주 큰 유한 수(전에는 크기 한도 없이 받음 — L1)는 틀림 표시와 범위 글·앞 값 그대로
    const GX = 'G54 원점의 기계 좌표(mm) — X';
    put(ctl(GX), '-100000');
    await settle(api);
    expect([app.settings.offsetMm[0], loadSettings().offsetMm[0], back(ctl(GX))]).toEqual([-100000, -100000, ['-100000', -100000]]);
    put(ctl(GX), String(Number.MAX_VALUE));
    await settle(api);
    expect([look(ctl(GX)).slice(0, 2), app.settings.offsetMm[0], loadSettings().offsetMm[0]]).toEqual([['true', '-100,000~100,000 사이의 수를 넣으십시오.'], -100000, -100000]);
    console.info(`255차 정보 탭: ${Date.now() - t0} ms`);
  });

  it('(가)(나)(다) 깎기 탭 공구 지름(S3): 정보 탭과 같은 판정(지운 칸만 거절) — 거절하면 깎기 결과 그대로, 받은 지름은 기억되어 다시 연 문서에서 같은 수', async () => {
    const t0 = Date.now();
    const { app, api } = await start();
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api));
    await quiet();
    const DIA = 'T1 지름';
    const seen: string[] = [];
    for (const [, v, bad] of CASES) {
      const el = ctl(DIA);
      const stats = JSON.stringify(api.state.sim!.stats);
      put(el, v, bad);
      const [inv, msg, at] = look(el);
      const rejected = inv === 'true' && msg === POS && at === '칸 안';
      seen.push(rejected ? '거절' : inv === null && msg === null ? '받음' : `? ${inv} ${msg} ${at}`);
      if (rejected) {
        // (나) 다시 계산하지 않고 같은 칸·같은 결과
        await quiet();
        expect([api.state.sim!.computing, ctl(DIA) === el, JSON.stringify(api.state.sim!.stats)], `${v} ${bad}`).toEqual([false, true, stats]);
      } else {
        await until(() => simDone(api));
        await quiet();
      }
    }
    expect(seen).toEqual(SIM_DIA);
    // (다) 두 readNum: 지운 칸(C)만 다르다(정보 탭은 기본값 — 뜻대로), 나머지 글 꼴은 같은 판정
    // 502차: 정보 탭 급속 속도의 범위 밖(.5 — 1~1,000,000 밖)은 꼴 판정이 아니라 범위 판정이라 견줌에서 뺌(글 꼴 .5 읽기는 깎기 지름이 받음으로 셈)
    const form = (i: number): boolean => CASES[i]![0] !== 'C' && INFO_RAPID[i] !== '범위 밖';
    expect(SIM_DIA.filter((_, i) => form(i))).toEqual(INFO_RAPID.filter((_, i) => form(i)));
    expect([JSON.parse(localStorage.getItem('opencad-nc.sim.tools')!)['1']?.diameter, back(ctl(DIA))]).toEqual([0.5, ['0.5', 0.5]]);
    // 다시 열기: 기억한 지름이 같은 수로 돌아온다
    expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
    await until(() => !!api.state.parsed && simDone(api));
    // 패널 탭은 문서마다(새 문서는 코드 탭 — doc.ts createDoc) — 깎기 탭을 다시 고른다
    api.setPanelTab('sim');
    await until(() => has(DIA));
    await quiet();
    expect(back(ctl(DIA))).toEqual(['0.5', 0.5]);
    console.info(`255차 깎기 탭 지름: ${Date.now() - t0} ms`);
  });

  it('F1(라) 깎기 탭 소재 범위 칸(S2): 아주 큰 수(-1e303)를 받아 다시 그린 칸의 value가 그 수의 실수 글이다(전에는 반올림 셈이 무한대라 칸이 빈 채)', async () => {
    const { api } = await start();
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api));
    await quiet();
    const XMIN = 'X 범위 — 최소';
    const before = ctl(XMIN);
    put(before, '-1e303');
    await until(() => !before.isConnected && has(XMIN));
    await until(() => simDone(api) || simFailed());
    await quiet();
    expect(back(ctl(XMIN))).toEqual(['-1e+303', -1e303]);
  });

  it('F2(가)(나) 깎기 탭 소재 범위(S1): 축 차가 무한대(±1e308)·float32 밖(Z 1e39)이면 이미 있는 소재 상자 오류 글과 그 축 칸 틀림 — 메모리 탓으로 알리지 않고, 고치면 다시 계산', async () => {
    const t0 = Date.now();
    const { api } = await start();
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api));
    await quiet();
    const X0 = 'X 범위 — 최소';
    const X1 = 'X 범위 — 최대';
    const Z1 = 'Z 범위(바닥 ~ 윗면) — 최대';
    const keep = { x0: ctl(X0).value, x1: ctl(X1).value, z1: ctl(Z1).value };
    const status = (): string => document.getElementById('sim-status')?.textContent ?? '';
    // ① X 최소 -1e308 · 최대 1e308(받는 수 둘 — 차가 무한대)
    put(ctl(X0), '-1e308');
    await quiet();
    await until(() => simDone(api) || simFailed());
    put(ctl(X1), '1e308');
    await quiet();
    await until(() => simFailed());
    await quiet();
    expect([status(), look(ctl(X0)), look(ctl(X1)), ctl('Y 범위 — 최소').hasAttribute('aria-invalid')], 'X 차 무한대').toEqual([
      STOCK,
      ['true', STOCK, '상태 글'],
      ['true', STOCK, '상태 글'],
      false,
    ]);
    expect(status()).not.toContain('메모리');
    // 다시 칠 수 있다: 되돌리면 다시 계산하고 틀림을 거둔다
    put(ctl(X0), keep.x0);
    await quiet();
    put(ctl(X1), keep.x1);
    await until(() => simDone(api) && !simFailed());
    await quiet();
    expect([look(ctl(X0)), look(ctl(X1))]).toEqual([
      [null, null, '없음'],
      [null, null, '없음'],
    ]);
    // ② Z 최대 1e39(차는 유한 — float32 높이 격자에 들지 않음)
    put(ctl(Z1), '1e39');
    await quiet();
    await until(() => simDone(api) || simFailed());
    await quiet();
    expect([status(), look(ctl(Z1)), ctl(X0).hasAttribute('aria-invalid')], 'Z float32 밖').toEqual([STOCK, ['true', STOCK, '상태 글'], false]);
    put(ctl(Z1), keep.z1);
    await until(() => simDone(api) && !simFailed());
    await quiet();
    expect(look(ctl(Z1))).toEqual([null, null, '없음']);
    console.info(`255차 소재 범위: ${Date.now() - t0} ms`);
  });

  it('(라) 화면 언어 다섯: 앱이 넣는 숫자 칸 value는 점 소수·지수 꼴 실수 글이고 그대로 다시 읽으면 같은 수, 받는 꼴 글은 그 언어로 「-12.5」를 품는다', async () => {
    const t0 = Date.now();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ rapidFeedMm: 1234.5, toolChangeSec: 2.25, offsetMm: [1e-7, -12.5, 1e21] }));
    const { api } = await start({ i18n: true });
    api.setPanelTab('info');
    let lang = 'ko';
    const LABELS = ['급속 속도(mm/분)', '공구 교환 시간(초)', 'G54 원점의 기계 좌표(mm) — X', 'G54 원점의 기계 좌표(mm) — Y', 'G54 원점의 기계 좌표(mm) — Z'];
    const WANT: [string, number][] = [
      ['1234.5', 1234.5],
      ['2.25', 2.25],
      ['1e-7', 1e-7],
      ['-12.5', -12.5],
      ['1e+21', 1e21],
    ];
    for (const l of LANGS) {
      if (l !== lang) {
        document.querySelector<HTMLButtonElement>(`.language-list [data-language="${l}"]`)!.click();
        await until(() => document.documentElement.lang === l);
        lang = l;
      }
      await until(() => has(LABELS[0]!, l));
      await quiet();
      expect(LABELS.map((k) => back(ctl(k, l))), l).toEqual(WANT);
      const gy = ctl(LABELS[3]!, l);
      put(gy, '', true);
      await quiet();
      const [inv, msg] = look(gy);
      expect([inv, msg, msg?.includes('-12.5')], l).toEqual(['true', translate(ANY, l), true]);
      // 다시 친 받는 값이면 거두고 칸 글도 그 수(다음 언어에서 다시 본다)
      put(gy, '-12.5');
      await settle(api);
      expect(look(ctl(LABELS[3]!, l)), l).toEqual([null, null, '없음']);
    }
    // 독일어 화면(소수점 「,」)의 깎기 탭: 소재·공구 칸 value도 점 소수 글
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api) && has('T1 지름', 'de'));
    await quiet();
    for (const k of ['X 범위 — 최소', 'Z 범위(바닥 ~ 윗면) — 최대', 'T1 지름']) {
      const [v, n] = back(ctl(k, 'de'));
      expect([v.includes(','), Number.isFinite(n), v === String(n)], `de ${k} ${v}`).toEqual([false, true, true]);
    }
    console.info(`255차 언어 다섯: ${Date.now() - t0} ms`);
  });
});
