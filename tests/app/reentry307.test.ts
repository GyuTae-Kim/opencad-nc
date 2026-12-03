// @vitest-environment jsdom
/**
 * 307차: 중복 입력 감사(WCAG 3.3.7 — 같은 흐름 안에서 앞서 넣거나 고른 값을 다시 넣게 하지 않음). 감사 표는 .runtime/r307/progress.md(R·V 번호).
 * - 고친 것: V1 정보 탭 「묶음(켜고 끄기)」 상자·공구 탭 눈 단추로 숨긴 묶음이 같은 문서를 다시 읽으면(해석 설정·기계·읽기 설정을 바꿈) 모두 다시 보여
 *   다시 골라야 했다(doc-late.ts replaceResult가 비움 — 265차 감사 밖). V2 숫자 칸에 받지 않는 값을 치면(168·229차 — 친 글을 두고 오류 글만) 그 자리에서는 남지만,
 *   다른 칸을 바꿔 다시 읽거나·탭을 바꿨다 오거나·언어를 바꿔 패널을 다시 그리면 칸이 기억한 값으로 돌아가고 오류 글도 사라져(넣으려던 값이 들어간 것처럼 보임) 다시 쳐야 했다.
 * - 지킴: 소재 범위(265차)·공구 지름·급속 속도·찾을 글·재생 속도는 탭 오감·패널 접기·언어 바꿈·다시 읽기 뒤 그대로.
 *   일부러 비움: 새 문서(소재 범위·숨긴 묶음·받지 않은 글), 「자동으로」·「기억 지우기」·「기본값으로」(그 묶음의 받지 않은 글).
 * - (B) 휴대폰 검사·배포 기준 보고서가 뒤에서 까는 도구(lighthouse·playwright-cli)는 한 번 60초로 끊고 한 번 다시 깐다(306차 #351 — 멈춘 설치가 기다림 10분을 다 먹음).
 * 실제 앱(jsdom·가짜 뷰어 — 묶음은 올린 장면에서)에 진짜 해석 손님과 가짜 Worker(wcag22-new265 꼴). 기다림은 조건과 마감(vi.waitFor — ci-guard 13번).
 * 깎기 탭을 켜므로 맨 위에서 useSimTimers()(ci-guard 18번).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  interface Item {
    group?: string;
  }
  class FakeViewer {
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
    /** 올린 장면(묶음 목록을 그 장면의 선분·그물·점 묶음 이름으로 — 코어처럼 장면을 올리면 숨김을 비운다) */
    shown: { lines?: Item[]; meshes?: Item[]; points?: Item[] } | null = null;
    readonly hid = new Set<string>();
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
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
    setScene(s: { lines?: Item[]; meshes?: Item[]; points?: Item[] }): void {
      this.shown = s;
      this.hid.clear();
    }
    setGroupVisible(g: string, on: boolean): void {
      if (on) this.hid.delete(g);
      else this.hid.add(g);
    }
    groups(): { name: string; visible: boolean; count: number }[] {
      const n = new Map<string, number>();
      for (const it of [...(this.shown?.lines ?? []), ...(this.shown?.meshes ?? []), ...(this.shown?.points ?? [])]) if (it.group) n.set(it.group, (n.get(it.group) ?? 0) + 1);
      return [...n].map(([name, count]) => ({ name, visible: !this.hid.has(name), count }));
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

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts)
useSimTimers();

const SAMPLE = ncSampleProgram();
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 받는 꼴 글(229차 사전 원문 — panel-info.ts·sim.ts NUM_POS·NUM_NONNEG) */
const POS = '0보다 큰 수를 넣으십시오.';
const NONNEG = '0 이상의 수를 넣으십시오.';

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름, wcag22-new265 꼴) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {}
}
const parseWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse');
/** 해석 워커처럼 마지막 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker): void {
  const req = w.posted.at(-1)!;
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
/** 파일을 열고 해석 워커가 바로 답한다 */
function openDoc(app: NcViewerApp, name: string): Promise<boolean> {
  const p = app.openBuffer(name, bytes(SAMPLE));
  reply(parseWorkers().at(-1)!);
  return p;
}
/** 다시 읽기를 마친다: 해석 워커가 마지막 요청에 답하고 덮개가 걷힐 때까지(조건과 마감) */
async function reread(app: NcViewerApp): Promise<void> {
  expect(app.state().busy).toBe(true);
  reply(parseWorkers().at(-1)!);
  await vi.waitFor(() => expect(app.state().busy).toBe(false), { timeout: 2000, interval: 5 });
}

const q = <T extends HTMLElement>(sel: string): T | null => document.querySelector<T>(sel);
/** 패널 몸통에서 이름(aria-label)이 그 글인 칸 — 이름의 「~」 등은 선택자 대신 이름으로 찾는다(sim.test 꼴) */
const ctl = (label: string): HTMLInputElement | HTMLSelectElement | undefined =>
  [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.panel-body input, .panel-body select')].find((el) => el.getAttribute('aria-label') === label);
/** 칸에 값을 넣고 바꿈(change)을 보낸다 */
const put = (label: string, v: string): void => {
  const el = ctl(label)!;
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
/** 패널 몸통에서 글이 그것인 단추를 누른다 */
const press = (text: string): void => [...document.querySelectorAll<HTMLButtonElement>('.panel-body button')].find((b) => b.textContent === text)!.click();
const bodyText = (): string => q('.panel-body')?.textContent ?? '';
const findInput = (): HTMLInputElement | null => q<HTMLInputElement>('input[aria-label="코드에서 찾기"]');
const speedSel = (): HTMLSelectElement | null => q<HTMLSelectElement>('.panel .play select');
/** 칸의 [값 · 틀림이면 그 설명 칸 글] 한 줄 */
const shown = (label: string): string => {
  const el = ctl(label);
  if (!el) return '칸 없음';
  const id = el.getAttribute('aria-describedby');
  const msg = id ? (document.getElementById(id)?.textContent ?? '?') : '없음';
  return el.getAttribute('aria-invalid') === 'true' ? `${el.value} 틀림 「${msg}」` : el.value;
};
/** 묶음(켜고 끄기) 상자 이름 → 켜짐 */
const groupBoxes = (): Map<string, boolean> =>
  new Map([...document.querySelectorAll<HTMLLabelElement>('.panel-body .groups label')].map((l) => [l.querySelector('.name')?.textContent ?? '', l.querySelector('input')!.checked]));

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 문서를 열고 깎기를 켜 패널 깎기 탭을 보인다(공구 T2 지름 칸까지) */
async function start(): Promise<NcViewerApp> {
  const app = makeApp();
  expect(await openDoc(app, 'a.nc')).toBe(true);
  await app.setSim(true);
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab('sim');
  await vi.waitFor(() => expect(ctl('T2 지름')).toBeTruthy(), { timeout: 2000, interval: 5 });
  return app;
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — wcag22-new265 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await (await import('../../src/app/panel')).loadPanelInfo();
  await (await import('../../src/app/core')).loadViewerCore();
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (m: string) => ({ media: m, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  // 프레임은 돌리지 않는다(이 시험이 보는 길은 프레임 없이 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('307차 3.3.7 중복 입력 — 한 문서를 보는 동안 넣거나 고른 값', () => {
  it('V1·V2(고침)·R 지킴: 탭을 바꿨다 옴·패널 접기·언어 바꿈·다시 읽기(다른 칸·G-code 형식) 뒤 넣은 값·숨긴 묶음·받지 않은 글(오류 글과 함께)이 그대로', async () => {
    const app = await start();
    const api = window.opencadApp!;
    const root = document.getElementById('app')!;
    // 넣기 — 깎기 탭: 소재 X 최대(자동 값과 다름)·T1 지름 12 · 코드 탭: 찾을 글·재생 속도 · 정보 탭: 묶음 하나 숨김
    expect(ctl('X 범위 — 최대')!.value).not.toBe('123.5');
    put('X 범위 — 최대', '123.5');
    put('T1 지름', '12');
    api.setPanelTab('code');
    findInput()!.value = 'G1';
    speedSel()!.value = '100';
    speedSel()!.dispatchEvent(new Event('change'));
    api.setPanelTab('info');
    await vi.waitFor(() => expect(groupBoxes().size).toBeGreaterThan(1), { timeout: 2000, interval: 5 });
    const group = [...groupBoxes().keys()][0]!;
    const box = [...document.querySelectorAll<HTMLLabelElement>('.panel-body .groups label')].find((l) => l.querySelector('.name')?.textContent === group)!.querySelector('input')!;
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(app.doc!.hiddenGroups.has(group)).toBe(true);

    /** 받지 않는 값 둘(깎기 T2 지름 0 · 정보 탭 공구 교환 시간 -2)을 친다 — 끝에 정보 탭이 보임 */
    const typeBad = (): void => {
      api.setPanelTab('sim');
      put('T2 지름', '0');
      api.setPanelTab('info');
      put('공구 교환 시간(초)', '-2');
    };
    // 친 그 자리에서는 남는다(168·229차 그대로)
    typeBad();
    expect(shown('공구 교환 시간(초)')).toBe(`-2 틀림 「${NONNEG}」`);

    const lost: string[] = [];
    let rapid = '';
    const NAMES = { sim: '깎기', info: '정보', code: '코드' } as const;
    /** 탭 하나의 넣은 값(지금 탭은 다시 그리지 않고 먼저 — 그 뒤 탭을 바꿔 나머지) */
    const lookTab = (t: keyof typeof NAMES, when: string): void => {
      const want = (label: string, v: string): void => {
        if (shown(label) !== v) lost.push(`${when}: ${label} 「${shown(label)}」(넣은 값 「${v}」)`);
      };
      if (t === 'sim') {
        want('X 범위 — 최대', '123.5');
        want('T1 지름', '12');
        want('T2 지름', `0 틀림 「${POS}」`);
        if (!bodyText().includes('직접 정함')) lost.push(`${when}: 소재 정한 곳이 「직접 정함」이 아님`);
      } else if (t === 'info') {
        want('급속 속도(mm/분)', rapid);
        want('공구 교환 시간(초)', `-2 틀림 「${NONNEG}」`);
        const on = groupBoxes().get(group);
        if (on !== false || !app.doc!.hiddenGroups.has(group)) lost.push(`${when}: 묶음 「${group}」 상자 ${on === undefined ? '없음' : on ? '켜짐' : '꺼짐'} · 문서 숨김 ${app.doc!.hiddenGroups.has(group)}(숨긴 것)`);
      } else {
        if (findInput()?.value !== 'G1') lost.push(`${when}: 찾을 글 「${findInput()?.value}」(넣은 글 「G1」)`);
        if (speedSel()?.value !== '100' || app.speed !== 100) lost.push(`${when}: 재생 속도 ${speedSel()?.value}·${app.speed}(고른 ×100)`);
      }
    };
    const look = (when: string): void => {
      const now = app.doc!.panelTab as keyof typeof NAMES;
      for (const t of [now, ...(['sim', 'info', 'code'] as const).filter((x) => x !== now)]) {
        if (app.doc!.panelTab !== t) api.setPanelTab(t);
        lookTab(t, `${when} — ${t === now ? '그 자리' : '탭을 바꿔'} ${NAMES[t]} 탭`);
      }
    };
    const steps: [string, () => void | Promise<void>][] = [
      ['탭을 바꿨다 돌아옴', () => api.setPanelTab('code')],
      ['패널을 접었다 폄', () => {
        api.togglePanel(false);
        api.togglePanel(true);
      }],
      // 언어를 바꾸면 앱이 패널을 그 언어로 다시 그린다(app.ts languagechange — 번역층 없이 그 길만)
      ['언어 바꿈(패널 다시 그림)', () => void root.dispatchEvent(new CustomEvent('languagechange', { detail: 'ko' }))],
      ['다른 칸(급속 속도)을 바꿔 다시 읽음', async () => {
        put('급속 속도(mm/분)', (rapid = '5000'));
        await reread(app);
      }],
      ['「G-code 형식」을 바꿔 다시 읽음', async () => {
        put('G-code 형식', 'iso');
        await reread(app);
      }],
    ];
    for (const [i, [when, act]] of steps.entries()) {
      if (i) typeBad();
      await act();
      look(when);
    }
    expect(lost, `어긴 것 ${lost.length}건:\n${lost.join('\n')}`).toEqual([]);
  });

  it('일부러 비움: 「자동으로」·「기억 지우기」·「기본값으로」는 그 묶음의 받지 않은 글을, 새 문서는 소재 범위·숨긴 묶음·받지 않은 글을 비운다 — 앱 전체 값(설정·공구 기억·찾을 글·재생 속도)은 남는다', async () => {
    const app = await start();
    const api = window.opencadApp!;
    const left: string[] = [];
    const want = (when: string, label: string, v: string): void => {
      if (shown(label) !== v) left.push(`${when}: ${label} 「${shown(label)}」(바란 값 「${v}」)`);
    };
    // 깎기 탭 「자동으로」: 소재를 직접 정한 뒤 X 최소에 받지 않는 값(빈 칸) → 자동 값·틀림 없음
    const auto = [ctl('X 범위 — 최소')!.value, ctl('X 범위 — 최대')!.value];
    put('X 범위 — 최대', '123.5');
    put('X 범위 — 최소', '');
    press('자동으로');
    want('「자동으로」', 'X 범위 — 최소', auto[0]!);
    want('「자동으로」', 'X 범위 — 최대', auto[1]!);
    // 「기억 지우기」: 공구 하나를 기억(T1 12)한 뒤 T2에 받지 않는 값 → 파일 값·틀림 없음
    put('T1 지름', '12');
    put('T2 지름', '0');
    press('기억 지우기');
    want('「기억 지우기」', 'T1 지름', '10');
    want('「기억 지우기」', 'T2 지름', '6');
    // 정보 탭 「기본값으로」: 급속 속도를 바꾼 뒤(다시 읽음) 공구 교환 시간에 받지 않는 값 → 기본값(빈 칸)·틀림 없음
    api.setPanelTab('info');
    put('급속 속도(mm/분)', '5000');
    await reread(app);
    put('공구 교환 시간(초)', '-2');
    press('기본값으로');
    await reread(app);
    want('「기본값으로」', '급속 속도(mm/분)', '');
    want('「기본값으로」', '공구 교환 시간(초)', '');

    // 새 문서: 앱 전체 값(급속 속도·T1 기억·찾을 글·재생 속도)은 남고 문서 값(소재·숨긴 묶음)·받지 않은 글은 빈다
    put('급속 속도(mm/분)', '5000');
    await reread(app);
    put('공구 교환 시간(초)', '-2');
    await vi.waitFor(() => expect(groupBoxes().size).toBeGreaterThan(1), { timeout: 2000, interval: 5 });
    const box = document.querySelector<HTMLInputElement>('.panel-body .groups input')!;
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    api.setPanelTab('sim');
    put('X 범위 — 최대', '123.5');
    put('T1 지름', '12');
    put('T2 지름', '0');
    api.setPanelTab('code');
    findInput()!.value = 'G1';
    speedSel()!.value = '100';
    speedSel()!.dispatchEvent(new Event('change'));
    expect(await openDoc(app, 'b.nc')).toBe(true);
    if (findInput()?.value !== 'G1' || speedSel()?.value !== '100') left.push(`새 문서: 찾을 글 「${findInput()?.value}」·재생 속도 ${speedSel()?.value}(앱 전체 — 남아야)`);
    api.setPanelTab('info');
    want('새 문서', '급속 속도(mm/분)', '5000');
    want('새 문서', '공구 교환 시간(초)', '');
    if ([...groupBoxes().values()].some((on) => !on) || app.doc!.hiddenGroups.size) left.push(`새 문서: 숨긴 묶음이 남음(${[...app.doc!.hiddenGroups].join(', ')})`);
    api.setPanelTab('sim');
    // 소재는 자동(그 값은 기억한 T1 지름 12로 다시 셈 — 넣은 123.5가 아니면 됨)
    if (shown('X 범위 — 최대') === '123.5' || bodyText().includes('직접 정함')) left.push(`새 문서: 소재 X 최대 「${shown('X 범위 — 최대')}」가 앞 문서에 넣은 값·「직접 정함」으로 남음`);
    want('새 문서', 'T1 지름', '12');
    want('새 문서', 'T2 지름', '6');
    expect(left, `어긴 것 ${left.length}건:\n${left.join('\n')}`).toEqual([]);
  });
});

describe('307차 (B) 뒤에서 까는 도구 — 멈춰도 기다림 단계 10분을 다 먹지 않음(워크플로 글)', () => {
  const ROOT = resolve(__dirname, '../..');
  const wf = (f: string): string => readFileSync(join(ROOT, '.github/workflows', f), 'utf8');

  it('mobile-audit에 까는 줄(휴대폰 검사 lighthouse·playwright-cli, 배포 기준 보고서 lighthouse)마다 한 번 60~90초로 끊고 두 번까지, 마지막 종료 코드를 audit.rc에 — 가장 나쁜 때도 약 2분', () => {
    const lines = (['mobile-validation.yml', 'deploy.yml'] as const).flatMap((f) =>
      wf(f)
        .split('\n')
        .filter((l) => l.includes('npm install --prefix "$RUNNER_TEMP/mobile-audit"'))
        .map((l) => ({ f, l, pkg: /(lighthouse|@playwright\/cli)@/.exec(l)?.[1] ?? '?' })),
    );
    const bad: string[] = [];
    for (const { f, l, pkg } of lines) {
      const t = /\btimeout -k (\d+) (\d+) npm install\b/.exec(l);
      const tries = /\bfor n in ([\d ]+); do\b/.exec(l)?.[1]?.trim().split(/\s+/).length ?? 1;
      if (!t) bad.push(`${f} ${pkg}: 시간 한도(timeout) 없이 설치 — 네트워크에서 멈추면 기다림 단계 10분 끊기까지 간다(306차 #351)`);
      else {
        const [k, s] = [Number(t[1]), Number(t[2])];
        // 307차 표: 최근 다섯 실행의 설치 lighthouse 8·8·8·8·10초 · 배포 9초 · playwright-cli 1초 — 가장 긴 10초 × 6(리드 보완: 레지스트리가 느린 날의 정상 설치 30~60초도 끊지 않게)
        if (s < 60 || s > 90) bad.push(`${f} ${pkg}: 한 번 ${s}초(가장 긴 설치 10초 × 6 — 느린 날 정상 설치 60초까지, 90초 넘으면 기다림이 길어짐)`);
        if (tries * (s + k) > 150) bad.push(`${f} ${pkg}: 가장 나쁜 때 ${tries} × (${s} + ${k})초 > 2분 30초(기다림 단계 10분보다 훨씬 짧게)`);
      }
      if (tries !== 2) bad.push(`${f} ${pkg}: 설치 ${tries}번(한 번 다시 — 두 번이어야)`);
      if (!/rc=\$\?; \[ "\$rc" = 0 \] && break;/.test(l) || !/echo \$rc > "\$RUNNER_TEMP\/bg\/audit\.rc"/.test(l)) bad.push(`${f} ${pkg}: 마지막 설치의 종료 코드를 audit.rc에(실패면 기다림 단계가 실패로 알림)`);
    }
    expect([lines.map(({ f, pkg }) => `${f} ${pkg}`).sort(), bad], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([
      ['deploy.yml lighthouse', 'mobile-validation.yml @playwright/cli', 'mobile-validation.yml lighthouse'],
      [],
    ]);
  });
});
