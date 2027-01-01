// @vitest-environment jsdom
/**
 * 331차(WCAG 4.1.2 이름·역할·값 — 1.3.1·2.1.1·4.1.3·2.2.2와 맞물림): 값 위젯 감사 — 막대(input range)는 aria-valuetext가 없으면 화면 낭독기가
 * 날 수(0~1000 가운데 500)를 읽는다. 표는 .runtime/r331/valuewidgets-table.md(V1~V5·W1~W3·N1~N5)와 같은 번호.
 * - 정적: 값 위젯 자리 표(파일마다 range·number·초점 받는 separator·aria-valuetext·aria-valuenow 줄 수, slider·progressbar·spinbutton·meter·scrollbar role과
 *   progress·meter 요소 0), 막대 수 = aria-valuetext를 넣는 줄 수, 막대 값을 넣는 줄 뒤 열 줄 안에 aria-valuetext(값과 글을 함께 — ③),
 *   코어 걷기 탐색(setNavigation — PageUp·PageDown을 먹음)을 켜지 않음(⑤).
 * - 실제 앱(jsdom — 예제 프로그램): ① 재생 막대 둘(패널 V1·재생 띠 V2)·단면 막대(V3)의 값 글이 사람이 읽는 꼴이고 옆에 보이는 글과 같다(재생 속도 고르기 상자 W1은 고른 옵션 글),
 *   ② 값 글에 한글 0(번역층은 이 속성을 옮기지 않음 — 언어 중립)이고 수 꼴(en·de)을 바꿔 다시 그려도 보이는 글과 같다,
 *   ③ 재생 프레임마다 값 글이 그 프레임의 재생 시각과 같다(띠·패널 — 낡은 글 0, 숨은 패널 막대는 멈추면 맞춤),
 *   ④ 재생 프레임 동안 알림 칸(aria-live·role=status·alert·log)에 바뀜 0,
 *   ⑤ 막대에서 ←→↑↓·PageUp/Down·Home·End를 앱이 막거나 다른 일(한 이동 걷기)로 먹지 않고, 브라우저가 옮긴 값(input)으로 앱이 옮겨 값 글도 따라간다.
 * 고친 것 0(감사 — 어김 0). 뷰어 코어는 가짜(단면 상태·알림을 흉내), 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 깎기는 켜지 않음(V4는 정적).
 * 저부하: 앱 하나, 프레임 수십.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  type Axis = 'x' | 'y' | 'z';
  interface Sec {
    axis: Axis | null;
    t: number;
    flip: boolean;
    min: number;
    max: number;
    position: number;
  }
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    sec: Sec | null = null;
    readonly secCbs: ((s: Sec | null) => void)[] = [];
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
    handleKey(): boolean {
      return false;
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
    // 단면(코어 0.x section·onSectionChange 흉내 — 장면 범위 0~4000 mm, 위치 = t × 4000)
    get section(): Sec | null {
      return this.sec;
    }
    onSectionChange(cb: (s: Sec | null) => void): () => void {
      this.secCbs.push(cb);
      return () => {};
    }
    setSection(): void {
      this.put(null);
    }
    setSectionAxis(axis: Axis, t: number, o: { flip?: boolean } = {}): void {
      this.put({ axis, t, flip: o.flip ?? this.sec?.flip ?? false });
    }
    setSectionPosition(t: number): void {
      if (this.sec) this.put({ axis: this.sec.axis, t, flip: this.sec.flip });
    }
    flipSection(): void {
      if (this.sec) this.put({ axis: this.sec.axis, t: this.sec.t, flip: !this.sec.flip });
    }
    sectionHandle(): null {
      return null;
    }
    put(s: { axis: Axis | null; t: number; flip: boolean } | null): void {
      const t = s ? Math.max(0, Math.min(1, s.t)) : 0;
      this.sec = s ? { axis: s.axis, t, flip: s.flip, min: 0, max: 4000, position: t * 4000 } : null;
      for (const cb of this.secCbs) cb(this.sec ? { ...this.sec } : null);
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

import { NcViewerApp } from '../../src/app/app';
import { setNumberLanguage } from '../../src/app/format';
import { loadPanelInfo } from '../../src/app/panel';
import { formatDuration, totalTime } from '../../src/view/playback';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱이 기다리는 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts — ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const code = (p: string): string[] => readFileSync(join(ROOT, p), 'utf8').split('\n').filter((l) => !COMMENT.test(l));
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

/** 값 위젯 자리 표(V1~V5·N1~N5 — 주석 줄을 뺀 코드 줄 수). 위젯을 더하거나 빼면 표(valuewidgets-table)와 ①~⑤를 다시 */
const SITES: Record<string, Record<string, number>> = {
  'src/app/app.ts': { range: 2, valuetext: 2 },
  'src/app/panel-info.ts': { number: 2 },
  'src/app/panel.ts': { separator: 1, valuetext: 1 },
  // 627차: 재생 막대 짓기와 크기 손잡이의 값을 옮김
  'src/app/panel-late.ts': { range: 1, valuenow: 1 },
  'src/app/unfold-ui.ts': { number: 2 },
  'src/app/feeds-ui.ts': { number: 1 },
  'src/app/finish-ui.ts': { number: 1 },
  // 639차: 걸 차례와 견적 상자의 수 칸을 만드는 한곳(638차 queue-ui.ts에서 옮김)
  'src/app/form-rows.ts': { number: 1 },
  'src/app/gauge-ui.ts': { number: 1 },
  'src/app/power-ui.ts': { number: 1 },
  // 576차: 자루·홀더 치수 칸(네 열을 한 줄이 만든다) 3 → 4
  // 619차: 날 수와 절삭 조건의 한계(한 줄이 만든다) 4 → 6
  // 634차: 선반의 척과 심압대(한 줄이 만든다) 6 → 7
  // 650차: 공구 표의 끝 지름 7 → 8
  'src/app/sim.ts': { range: 1, number: 8, valuetext: 1 },
  // 591차: 목표 모양을 옮길 값 셋(한 줄이 만든다)
  // 596차: 나눌 줄 번호와 몇 번째 지날 때(한 줄이 만든다) 1 → 2
  'src/app/target-ui.ts': { number: 2 },
  // 624차: 옮기는 양 · 각 · 벌 수 · 간격(한 줄이 만든다)
  'src/app/place-ui.ts': { number: 1 },
  // 625차: 더한 프로그램의 자리와 각(한 줄이 만든다)
  'src/app/join-ui.ts': { number: 1 },
  // 630차: 선반 합치기의 개수 · 거리 · 봉 · 여유 · 날의 폭(한 줄이 만든다)
  'src/app/join-turn-ui.ts': { number: 1 },
  // 626차: 구멍 점검의 값 · 처음 번호와 간격(저마다 한 줄이 만든다)
  'src/app/hole-ui.ts': { number: 1 },
  'src/app/number-ui.ts': { number: 1 },
  // 618차: 기계의 범위 · 원점 · 공구 길이(한 줄이 만든다)
  'src/app/reach-ui.ts': { number: 1 },
  // 645차: 자리마다의 원점(네이티브 수 칸)
  'src/app/seat-ui.ts': { number: 1 },
  // 623차: 공구 수명 · 만들 개수 · 공구 자리(한 줄이 만든다)
  'src/app/kit-ui.ts': { number: 1 },
};
const KINDS: Record<string, RegExp> = {
  range: /type: 'range'/,
  number: /type: 'number'/,
  separator: /role: 'separator', tabindex/,
  valuetext: /setAttribute\('aria-valuetext'/,
  valuenow: /setAttribute\('aria-valuenow'/,
};
/** 두지 않는 값 위젯 꼴(있으면 표에 더하고 값 글을 본다) */
const NONE = /role: '(?:slider|progressbar|spinbutton|meter|scrollbar)'|h\('(?:progress|meter)'|\.setNavigation\(/;

/** 시험이 직접 돌리는 rAF(재생 프레임 시각을 정한다 — 진짜 시계를 읽지 않음) */
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}
/** 재생을 켤 때 앱이 잡는 앞 시각(가짜 — 프레임은 여기서 100 ms씩) */
const T0 = 1_000_000;

/** 알림 칸(화면 낭독기가 바뀔 때 읽는 곳) */
const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"], [role="timer"], [role="marquee"]';
const inLive = (n: Node): Element | null => (n instanceof Element ? n : n.parentElement)?.closest(LIVE) ?? null;
/** 브라우저가 막대 키로 옮기는 값(화살표 step, PageUp/Down 범위의 1/10 — max(step, 범위/10), Home·End 끝) */
function browserStep(el: HTMLInputElement, key: string): number {
  const min = Number(el.min);
  const max = Number(el.max);
  const step = Number(el.step) || 1;
  const v = Number(el.value);
  const big = Math.max(step, (max - min) / 10);
  const up = key === 'ArrowRight' || key === 'ArrowUp';
  const n = key === 'Home' ? min : key === 'End' ? max : key === 'PageUp' ? v + big : key === 'PageDown' ? v - big : up ? v + step : v - step;
  return Math.max(min, Math.min(max, n));
}
const KEYS = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'End', 'Home'] as const;

/** 문서(bubble)까지 닿은 사건 — 앱이 capture에서 전파를 막으면 여기 오지 않는다 */
const reached = new Set<Event>();
const onReach = (e: Event): void => void reached.add(e);
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  document.addEventListener('keydown', onReach);
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 듣개를 떼고 걸린 프레임을 비운다(ci-guard 19번 — 시계는 setupFiles가 비운다)
  document.removeEventListener('keydown', onReach);
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  frames.clear();
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  localStorage.clear();
  uncaught.length = 0;
  reached.clear();
});
afterEach(() => {
  setNumberLanguage('ko');
  frames.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('331차 값 위젯 표(정적)', () => {
  it('값 위젯 자리가 표와 같고, 막대마다 aria-valuetext를 값과 함께 넣으며, slider·progressbar 등 다른 꼴·코어 걷기 탐색이 없다', () => {
    const files = (readdirSync(join(ROOT, 'src/app'), { recursive: true }) as string[])
      .map((r) => `src/app/${r.split('\\').join('/')}`)
      .filter((p) => p.endsWith('.ts'))
      .sort();
    const got: Record<string, Record<string, number>> = {};
    const bad: string[] = [];
    for (const p of files) {
      const lines = code(p);
      for (const [kind, re] of Object.entries(KINDS)) {
        const n = lines.filter((l) => re.test(l)).length;
        if (n) (got[p] ??= {})[kind] = n;
      }
      lines.forEach((l, i) => {
        if (NONE.test(l)) bad.push(`${p}: 표에 없는 값 위젯 꼴 — ${l.trim()}`);
        // ③ 막대 값을 넣는 자리 뒤 열 줄 안에 그 값의 글(값만 바뀌고 글이 낡지 않게)
        if (/\.range\.value = /.test(l) && !lines.slice(i, i + 10).some((m) => KINDS.valuetext!.test(m))) bad.push(`${p}: 막대 값만 넣고 aria-valuetext 없음 — ${l.trim()}`);
      });
    }
    expect(got, '값 위젯 자리 — 더하거나 빼면 표(valuewidgets-table)와 ①~⑤를 다시').toEqual(SITES);
    // 627차: 패널 재생 막대는 panel-late.ts가 짓고 값과 글은 panel.ts가 넣는다 — 둘을 한 파일로 셈
    const pair: Record<string, [number, number]> = {};
    for (const [p, k] of Object.entries(got)) {
      const n = (pair[p.replace('panel-late.ts', 'panel.ts')] ??= [0, 0]);
      n[0] += k.range ?? 0;
      n[1] += k.valuetext ?? 0;
    }
    for (const [p, [range, text]] of Object.entries(pair)) if (range !== text) bad.push(`${p}: 막대 ${range} · aria-valuetext 넣는 줄 ${text}`);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});

describe('331차 실제 앱(jsdom) — 재생 막대·단면 막대', () => {
  it('①~⑤: 값 글이 사람이 읽는 꼴·보이는 글과 같고, 재생 프레임마다 낡지 않으며, 알림 칸을 건드리지 않고, 키보드로 옮긴 값을 앱이 따른다', async () => {
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root);
    const api = window.opencadApp!;
    expect(await app.openBuffer(NC_SAMPLE_NAME, enc(ncSampleProgram()))).toBe(true);
    frame(T0);
    const total = totalTime(app.doc!.nc!.timeline);
    const at = (sec: number): string => `${formatDuration(sec)} / ${formatDuration(total)}`;
    const bad: string[] = [];
    const texts: string[] = [];
    /** 값 글 하나를 본다: 있음(날 수만 읽히지 않음)·보이는 글과 같음·지금 값의 글(낡지 않음)·한글 0 */
    const look = (where: string, el: HTMLInputElement, shown: string, want?: string): void => {
      const vt = el.getAttribute('aria-valuetext');
      if (vt === null) return void bad.push(`${where}: aria-valuetext 없음(값 ${el.value} — 날 수만 읽힘)`);
      texts.push(vt);
      if (vt !== shown) bad.push(`${where}: 값 글 「${vt}」 ≠ 보이는 글 「${shown}」`);
      if (want !== undefined && vt !== want) bad.push(`${where}: 값 글 「${vt}」 ≠ 지금 값 「${want}」(낡음)`);
      if (/[가-힣]/.test(vt)) bad.push(`${where}: 값 글에 한글 「${vt}」(번역층이 속성을 옮기지 않음)`);
    };
    const playValue = (where: string, el: HTMLInputElement): void => {
      const sec = api.state.playSec ?? total;
      const want = String(total > 0 ? Math.round((sec / total) * 1000) : 1000);
      if (el.value !== want) bad.push(`${where}: 막대 값 ${el.value} ≠ ${want}`);
    };

    // V1 패널 재생 막대
    api.togglePanel(true);
    const pr = root.querySelector<HTMLInputElement>('.panel input[aria-label="재생 위치"]')!;
    const ptime = (): string => root.querySelector('.panel .play-info > span')!.textContent ?? '';
    look('① V1 패널(전체 경로)', pr, ptime(), at(total));
    playValue('① V1 패널(전체 경로)', pr);
    api.seek(1);
    look('① V1 패널 1초', pr, ptime(), at(1));
    playValue('① V1 패널 1초', pr);
    // V2 재생 띠(패널을 닫으면)
    api.togglePanel(false);
    const strip = root.querySelector<HTMLElement>('.play-strip:not(.sim-steps)')!;
    const sr = strip.querySelector<HTMLInputElement>('input[aria-label="재생 위치"]')!;
    const stime = (): string => strip.querySelector('.ps-time')!.textContent ?? '';
    expect(strip.hidden).toBe(false);
    look('① V2 띠 1초', sr, stime(), at(1));
    playValue('① V2 띠 1초', sr);
    // W1 재생 속도(고르기 상자 — 접근 값은 고른 옵션 글)
    for (const sel of root.querySelectorAll<HTMLSelectElement>('select[aria-label="재생 속도"]'))
      if (sel.selectedOptions[0]?.textContent !== `×${app.speed}`) bad.push(`① W1 재생 속도: 고른 옵션 「${sel.selectedOptions[0]?.textContent}」 ≠ ×${app.speed}`);
    // ④ 막대·시간 글은 알림 칸 밖
    for (const [n, el] of [['V1', pr], ['V2', sr], ['V1 시간', pr.closest('.play')!.querySelector('.play-info')!], ['V2 시간', strip.querySelector('.ps-time')!]] as const)
      if (inLive(el)) bad.push(`④ ${n}: 알림 칸 안(${inLive(el)!.className})`);

    // ③④ 재생 — 띠(패널 닫힘): 프레임마다 값·글이 그 프레임 재생 시각, 알림 칸 바뀜 0
    const mo = new MutationObserver(() => {});
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true });
    /** 알림 칸 안의 바뀜(글·마디, 또는 값이 달라진 속성 — 같은 값을 다시 넣은 속성은 읽히지 않아 뺀다) */
    const liveChanges = (where: string): void => {
      for (const r of mo.takeRecords()) {
        const box = inLive(r.target);
        const same = r.type === 'attributes' && r.oldValue === (r.target as Element).getAttribute(r.attributeName!);
        if (box && !same) bad.push(`④ ${where}: 알림 칸 「${box.className || box.tagName}」 바뀜(${r.type}${r.attributeName ? ` ${r.attributeName}` : ''})`);
      }
    };
    const play = (where: string, el: HTMLInputElement, shown: () => string, start: number): number => {
      api.seek(0);
      // 재생 전에 걸려 있던 프레임(문서 맞춤·코드 목록 보이기 — 재생 밖)은 먼저 돌려 둔다(idle300 runFrames 꼴 — 열 번 한도)
      for (let k = 0; k < 10 && frames.size; k++) frame(start);
      mo.takeRecords();
      const clock = vi.spyOn(performance, 'now').mockReturnValue(start);
      api.togglePlay();
      clock.mockRestore();
      mo.takeRecords();
      const seen = new Set<string>();
      let k = 0;
      while (api.state.playing && k < 12) {
        k++;
        frame(start + k * 100);
        look(`③ ${where} 프레임 ${k}`, el, shown(), at(api.state.playSec ?? total));
        playValue(`③ ${where} 프레임 ${k}`, el);
        seen.add(el.getAttribute('aria-valuetext') ?? '');
        liveChanges(`${where} 프레임 ${k}`);
      }
      if (api.state.playing) api.togglePlay();
      return seen.size;
    };
    const stripFrames = play('V2 띠', sr, stime, T0);
    // 숨은 패널 막대(300차 — 프레임마다는 건너뜀)는 멈추면 맞춘다
    expect(pr.closest('[hidden]')).not.toBeNull();
    look('③ V1 숨은 패널 — 멈춘 뒤', pr, ptime(), at(api.state.playSec ?? total));
    // ③④ 재생 — 패널 열림
    api.togglePanel(true);
    const panelFrames = play('V1 패널', pr, ptime, T0 + 60_000);
    mo.disconnect();

    // ⑤ 키보드: 막대 키를 앱이 막거나 먹지 않고, 브라우저가 옮긴 값으로 앱이 옮긴다
    const walk = (where: string, el: HTMLInputElement, after: (v: number) => void): void => {
      el.focus();
      for (const key of KEYS) {
        const sec0 = api.state.playSec;
        const t0 = fake.FakeViewer.last!.sec?.t;
        const ev = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        if (ev.defaultPrevented) bad.push(`⑤ ${where} ${key}: preventDefault(막대가 옮지 못함)`);
        if (!reached.has(ev)) bad.push(`⑤ ${where} ${key}: 전파 막힘`);
        if (api.state.playSec !== sec0) bad.push(`⑤ ${where} ${key}: 앱이 키를 먹음(재생 자리 ${sec0} → ${api.state.playSec})`);
        if (fake.FakeViewer.last!.sec?.t !== t0) bad.push(`⑤ ${where} ${key}: 앱이 키를 먹음(단면 ${t0} → ${fake.FakeViewer.last!.sec?.t})`);
        if (document.activeElement !== el) bad.push(`⑤ ${where} ${key}: 초점이 옮김`);
        // 브라우저 기본 동작(값 옮기기)을 흉내 — input
        const v = browserStep(el, key);
        el.value = String(v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        if (el.value !== String(v)) bad.push(`⑤ ${where} ${key}: 막대 값 ${el.value} ≠ 옮긴 값 ${v}`);
        after(v);
      }
    };
    api.togglePanel(false);
    api.seek(total / 2);
    expect(strip.hidden).toBe(false);
    walk('V2 띠', sr, (v) => {
      if (Math.abs((api.state.playSec ?? -1) - (v / 1000) * total) > 1e-9) bad.push(`⑤ V2 띠 ${v}: 재생 자리 ${api.state.playSec} ≠ ${(v / 1000) * total}`);
      look(`⑤ V2 띠 ${v}`, sr, stime(), at(api.state.playSec ?? total));
    });
    api.togglePanel(true);
    walk('V1 패널', pr, (v) => {
      if (Math.abs((api.state.playSec ?? -1) - (v / 1000) * total) > 1e-9) bad.push(`⑤ V1 패널 ${v}: 재생 자리 ${api.state.playSec} ≠ ${(v / 1000) * total}`);
      look(`⑤ V1 패널 ${v}`, pr, ptime(), at(api.state.playSec ?? total));
    });

    // V3 단면 막대: 꺼져 있으면 막힘·값 글 없음, 켜면 「X = 위치 단위」(보이는 값 글과 같음)
    const pop = root.querySelector<HTMLElement>('.sec-pop')!;
    const cr = pop.querySelector<HTMLInputElement>('input[aria-label="단면 위치"]')!;
    const val = (): string => pop.querySelector('.sec-val')!.textContent ?? '';
    if (!cr.disabled || cr.hasAttribute('aria-valuetext')) bad.push(`① V3 꺼짐: 막힘 ${cr.disabled} · 값 글 「${cr.getAttribute('aria-valuetext')}」`);
    (pop.previousElementSibling as HTMLButtonElement).click();
    expect(pop.hidden).toBe(false);
    api.setSection('x', 0.5);
    look('① V3 X 0.5', cr, val(), 'X = 2,000 mm');
    // ② 수 꼴(221차 — 언어를 바꾸면 앱이 setNumberLanguage 뒤 다시 그림): en 천 단위 쉼표, de 천 단위 없음 — 값 글도 보이는 글과 같다
    setNumberLanguage('en');
    api.setSection('x', 0.5);
    look('② V3 en', cr, val(), 'X = 2,000 mm');
    setNumberLanguage('de');
    api.setSection('x', 0.5);
    look('② V3 de', cr, val(), 'X = 2000 mm');
    setNumberLanguage('ko');
    api.setSection('x', 0.5);
    walk('V3 단면', cr, (v) => {
      const s = fake.FakeViewer.last!.sec;
      if (!s || Math.abs(s.t - v / 1000) > 1e-9) bad.push(`⑤ V3 단면 ${v}: 단면 위치 ${s?.t} ≠ ${v / 1000}`);
      look(`⑤ V3 단면 ${v}`, cr, val());
      if (cr.value !== String(v)) bad.push(`⑤ V3 단면 ${v}: 막대 값 ${cr.value}`);
    });
    api.setSection(null);
    if (!cr.disabled || cr.hasAttribute('aria-valuetext')) bad.push(`① V3 끈 뒤: 막힘 ${cr.disabled} · 값 글 「${cr.getAttribute('aria-valuetext')}」`);

    // 늦게 오는 오류(앱 시계)를 한 번 받는다
    await new Promise((r) => setTimeout(r, 20));
    expect(bad, `값 위젯 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
    expect([stripFrames >= 5, panelFrames >= 5], `재생 프레임마다 바뀐 값 글 수(띠 ${stripFrames}·패널 ${panelFrames})`).toEqual([true, true]);
    expect(uncaught).toEqual([]);
    console.info(`331차: 본 값 글 ${texts.length} · 띠 프레임 글 ${stripFrames} · 패널 프레임 글 ${panelFrames} · 어긴 것 ${bad.length}`);
  });
});
