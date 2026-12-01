// @vitest-environment jsdom
/**
 * 265차: WCAG 2.2 새 기준 셋 — 3.3.7 중복 입력(A)·3.2.6 일관된 도움말(A)·1.3.4 화면 방향(AA). 감사 표는 .runtime/r265/progress.md와 같은 번호(R·H·O).
 * - 고친 것: R1 깎기 탭에서 소재 범위를 직접 넣은 뒤 같은 문서의 정보 탭 「G-code 형식」·기계·읽기 설정(급속 속도 등)을 바꿔 다시 읽으면 소재가 「자동」으로
 *   돌아가 넣은 범위를 다시 넣어야 했다(sim.ts docChanged가 다시 읽은 결과에도 소재를 지움). 좌표 꼴이 그대로인 다시 읽기는 넣은 범위를 둔다 —
 *   단위를 바꾼 다시 읽기는 앞 범위가 더는 맞지 않아(예외) 전처럼 자동으로.
 * - 지킴: R2 공구 지름·R7 기계 설정·R12 찾을 글·R15 한 글자 단축키 켬(메뉴를 닫았다 다시 엶)이 그대로, H1~H3 제목 막대 도움 길(설정 메뉴 「키보드 단축키」·GitHub)의
 *   차례가 화면 상태마다 같음, O1~O4 매니페스트·CSS·코드에 화면 방향을 막는 것이 없음(정적 글).
 * 실제 앱(jsdom·가짜 뷰어)에 진짜 해석 손님(client.ts)과 가짜 Worker(받은 요청을 적고, 해석 응답은 시험이 워커처럼 parseForView로 보냄 — cancel257 꼴).
 * 기다림은 조건과 마감(vi.waitFor — ci-guard 13번). 깎기 탭을 켜므로 맨 위에서 useSimTimers()(ci-guard 18번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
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

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름, cancel257 꼴) ─────────────────────────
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
function openDoc(app: NcViewerApp, name: string, text = SAMPLE): Promise<boolean> {
  const p = app.openBuffer(name, bytes(text));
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
const bodyText = (): string => q('.panel-body')?.textContent ?? '';
const findInput = (): HTMLInputElement | null => q<HTMLInputElement>('input[aria-label="코드에서 찾기"]');

/** true면 matchMedia가 휴대폰 폭(PHONE_QUERY — 760px 밑)을 참으로 */
let phone = false;
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — cancel257 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await (await import('../../src/app/panel')).loadPanelInfo();
  await (await import('../../src/app/core')).loadViewerCore();
});
beforeEach(() => {
  phone = false;
  vi.stubGlobal('matchMedia', (m: string) => ({ media: m, matches: phone && m.includes('759.98px'), addEventListener: () => {}, removeEventListener: () => {} }));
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

describe('3.3.7 중복 입력 — 같은 문서 안에서 넣은 값', () => {
  it('R1(고침)·R2·R7·R12·R15: 소재 범위·공구 지름·급속 속도·찾을 글·한 글자 단축키 켬이 다시 읽기·탭 바꿈·메뉴를 다시 열어도 그대로 — 단위를 바꾼 다시 읽기만 소재를 자동으로(예외)', async () => {
    const app = makeApp();
    const api = window.opencadApp!;
    expect(await openDoc(app, 'a.nc')).toBe(true);
    await app.setSim(true);
    api.togglePanel(true);
    api.setPanelTab('sim');
    await vi.waitFor(() => expect(ctl('X 범위 — 최대')).toBeTruthy(), { timeout: 2000, interval: 5 });
    // 넣기: 소재 X 최대(자동 값과 다른 값)·T1 지름
    expect([ctl('X 범위 — 최대')!.value === '123.5', bodyText().includes('직접 정함')]).toEqual([false, false]);
    put('X 범위 — 최대', '123.5');
    put('T1 지름', '12');
    expect([ctl('X 범위 — 최대')!.value, bodyText().includes('직접 정함'), ctl('T1 지름')!.value]).toEqual(['123.5', true, '12']);
    // 찾을 글(코드 탭 — 한 번 만든 칸)
    api.setPanelTab('code');
    findInput()!.value = 'G1';
    // R15: 설정 메뉴의 켜고 끄기 항목 — 끄고 메뉴를 닫았다 다시 열면 그대로
    const menuBtn = q<HTMLButtonElement>('.title-actions [aria-haspopup="menu"]')!;
    const list = menuBtn.closest('.menu-wrap')!.querySelector<HTMLElement>('.menu')!;
    menuBtn.click();
    const charKeys = list.querySelector<HTMLButtonElement>('[role="menuitemcheckbox"]')!;
    expect(charKeys.getAttribute('aria-checked')).toBe('true');
    charKeys.click();
    if (!list.hidden) menuBtn.click();
    expect(list.hidden).toBe(true);
    menuBtn.click();
    expect([list.hidden, list.querySelector('[role="menuitemcheckbox"]')!.getAttribute('aria-checked')]).toEqual([false, 'false']);
    menuBtn.click();

    // 같은 문서에서 좌표 꼴을 바꾸지 않는 다시 읽기 둘 — 넣은 값이 모두 그대로여야 한다(어긴 것을 모두 모아 낸다)
    const lost: string[] = [];
    let rapid = '';
    const look = (when: string): void => {
      api.setPanelTab('sim');
      const x = ctl('X 범위 — 최대')?.value;
      const mine = bodyText().includes('직접 정함');
      if (x !== '123.5' || !mine) lost.push(`R1 ${when}: 소재 X 범위 최대 ${x}(넣은 값 123.5) · 정한 곳 ${mine ? '직접 정함' : '자동'}`);
      if (ctl('T1 지름')?.value !== '12') lost.push(`R2 ${when}: T1 지름 ${ctl('T1 지름')?.value}(넣은 값 12)`);
      api.setPanelTab('info');
      if (ctl('급속 속도(mm/분)')?.value !== rapid) lost.push(`R7 ${when}: 급속 속도 ${ctl('급속 속도(mm/분)')?.value}(넣은 값 ${rapid})`);
      api.setPanelTab('code');
      if (findInput()?.value !== 'G1') lost.push(`R12 ${when}: 찾을 글 ${findInput()?.value}(넣은 글 G1)`);
    };
    api.setPanelTab('info');
    await vi.waitFor(() => expect(ctl('G-code 형식')).toBeTruthy(), { timeout: 2000, interval: 5 });
    put('G-code 형식', 'iso');
    await reread(app);
    look('「G-code 형식」을 바꿔 다시 읽은 뒤');
    api.setPanelTab('info');
    put('급속 속도(mm/분)', (rapid = '5000'));
    await reread(app);
    look('기계·읽기 설정 「급속 속도」를 바꿔 다시 읽은 뒤');
    expect(lost).toEqual([]);

    // 예외: 기본 단위(G20/G21이 없을 때 쓰는 단위 — 없는 프로그램이면 좌표 크기가 바뀐다)를 바꾼 다시 읽기는 카메라를 새로 맞추는 셈(unitsChanged)과 같이
    // 앞 범위가 더는 맞지 않을 수 있어 전처럼 자동으로(예제는 G21이 있어 문서 단위는 mm 그대로)
    api.setPanelTab('info');
    put('기본 단위', 'inch');
    await reread(app);
    api.setPanelTab('sim');
    expect([bodyText().includes('직접 정함'), ctl('X 범위 — 최대')?.value === '123.5']).toEqual([false, false]);
  });
});

describe('3.2.6 일관된 도움말 — 화면 상태마다 같은 차례', () => {
  /** 제목 막대의 버튼·링크 이름 차례(메뉴는 그 항목 차례까지)와 닿는지 */
  const helpOrder = (): string => {
    const bar = q('.titlebar')!;
    const name = (el: Element | null): string => (el?.getAttribute('aria-label') ?? el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const parts = [...bar.querySelectorAll<HTMLElement>('.title-actions > *')].map((el) => {
      const menu = el.querySelector('[role="menu"]');
      return menu ? `${name(el.querySelector('button'))}[${[...menu.querySelectorAll('[role^="menuitem"]')].map(name).join(' | ')}]` : name(el);
    });
    return `${parts.join(' · ')}${bar.closest('[inert]') || bar.hidden ? ' — 닿지 않음' : ''}`;
  };

  it('H1~H3: 설정 메뉴 「키보드 단축키」·GitHub 링크는 시작 화면·읽는 중·문서·깎기 탭·재생 띠·휴대폰(시작·문서)에서 같은 자리·같은 차례', async () => {
    const seen: [string, string][] = [];
    const app = makeApp();
    const api = window.opencadApp!;
    seen.push(['시작 화면', helpOrder()]);
    const p = app.openBuffer('a.nc', bytes(SAMPLE));
    expect(app.state().busy).toBe(true);
    seen.push(['읽는 중 덮개', helpOrder()]);
    reply(parseWorkers().at(-1)!);
    expect(await p).toBe(true);
    seen.push(['문서 화면', helpOrder()]);
    await app.setSim(true);
    api.togglePanel(true);
    api.setPanelTab('sim');
    seen.push(['깎기 탭', helpOrder()]);
    api.togglePanel(false);
    api.seek(0);
    expect(q('.play-strip')!.hidden).toBe(false);
    seen.push(['재생 띠', helpOrder()]);
    // 휴대폰(PHONE_QUERY 참 — 시트·좁은 막대): 새 앱
    phone = true;
    const small = makeApp();
    seen.push(['휴대폰 시작 화면', helpOrder()]);
    expect(await openDoc(small, 'b.nc')).toBe(true);
    seen.push(['휴대폰 문서 화면', helpOrder()]);
    const first = seen[0]![1];
    expect([first.includes('키보드 단축키'), first.includes('GitHub'), first.includes('닿지 않음')]).toEqual([true, true, false]);
    // 처음(시작 화면)과 다른 상태 모두
    expect(seen.filter(([, s]) => s !== first)).toEqual([]);
  });
});

describe('1.3.4 화면 방향 — 정적 글', () => {
  const ROOT = resolve(__dirname, '../..');
  const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
  const files = (dir: string, ext: RegExp): string[] =>
    readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? files(`${dir}/${n}`, ext) : ext.test(n) ? [`${dir}/${n}`] : []));
  /** CSS 글의 @media 묶음(조건·몸통 — 괄호 짝으로 자름) */
  const mediaBlocks = (css: string): { cond: string; body: string }[] => {
    const out: { cond: string; body: string }[] = [];
    for (let at = css.indexOf('@media'); at >= 0; at = css.indexOf('@media', at + 6)) {
      const open = css.indexOf('{', at);
      let depth = 0;
      let end = open;
      for (; end < css.length; end++) {
        if (css[end] === '{') depth++;
        else if (css[end] === '}' && --depth === 0) break;
      }
      out.push({ cond: css.slice(at + 6, open).trim(), body: css.slice(open + 1, end) });
    }
    return out;
  };
  /** 묶음 몸통의 규칙(고르개의 맨 끝 대상들·선언) */
  const rules = (body: string): { subjects: string[]; decl: string }[] =>
    body
      .split('}')
      .filter((r) => r.includes('{'))
      .map((r) => {
        const [sel, decl] = r.split('{') as [string, string];
        const subjects = sel
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .split(',')
          .map((s) => s.trim().split(/\s+/).at(-1) ?? '');
        return { subjects, decl };
      });
  /** 낮은 창(휴대폰 가로)에서 숨기면 내용을 못 쓰게 되는 큰 자리 */
  const MAIN = ['#app', '.titlebar', '.workspace', '.view', '.panel', '.panel-body', '.play-strip', '.statusbar'];

  it('O1~O4: 매니페스트·HTML에 화면 방향 고정이 없고, CSS에 orientation 조건·낮은 창에서 큰 자리를 숨기는 규칙이 없고, 코드에 화면 방향 잠금이 없다', () => {
    const bad: string[] = [];
    const manifest = JSON.parse(read('site/manifest.webmanifest')) as Record<string, unknown>;
    if ('orientation' in manifest) bad.push(`O1 site/manifest.webmanifest: orientation ${String(manifest.orientation)}`);
    if (/orientation/i.test(read('index.html'))) bad.push('O1 index.html: orientation');
    const low: { cond: string; body: string }[] = [];
    for (const f of files('src', /\.css$/)) {
      for (const m of mediaBlocks(read(f))) {
        if (/orientation/.test(m.cond)) bad.push(`O2 ${f}: @media ${m.cond}`);
        if (/print/.test(m.cond) || !/max-height/.test(m.cond)) continue;
        low.push(m);
        for (const r of rules(m.body))
          if (/display:\s*none|visibility:\s*hidden/.test(r.decl)) for (const s of r.subjects) if (MAIN.includes(s)) bad.push(`O4 ${f}: @media ${m.cond} — ${s} 숨김`);
      }
    }
    for (const f of files('src', /\.ts$/)) if (/screen\.orientation|lockOrientation|orientation\.lock/.test(read(f))) bad.push(`O3 ${f}: 화면 방향 잠금`);
    expect(bad).toEqual([]);
    // O4 근거: 낮은 창(높이 500 밑) 규칙이 있고 그 가운데 시트째 굴리는 규칙(186차 — 패널 몸통을 0으로 만들지 않음)이 있다
    expect(low.length).toBeGreaterThan(0);
    expect(low.some((m) => rules(m.body).some((r) => r.subjects.includes('.panel') && /overflow-y:\s*auto/.test(r.decl)))).toBe(true);
  });
});
