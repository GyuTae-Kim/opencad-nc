// @vitest-environment jsdom
/**
 * 56차 3D 보기 키보드 붙잡기·고르기(keysnap.ts — 코어 0.46.0 setKeyboardSnap·0.47.0 pickCycle·messages)를 앱과 실제 코어(가짜 WebGL)로 본다.
 * 해석 워커만 같은 스레드의 parseForView로 바꾼다. 가상 커서는 캔버스 가운데에서 켜지므로 겨냥할 점을 화면 가운데로 맞춘다(경계를 정확히 가리키지 않는다).
 * - 키: 커서가 꺼져 있으면 캔버스 화살표는 앱 것(재생 걸음·줄 이동 — 앱이 쓰지 않는 화살표도 커서를 켜지 않는다), Enter로 켜면 화살표·Shift+화살표는 커서,
 *   Esc는 커서만 끄고(고른 것은 그대로) 다음 Esc가 고른 것을 지운다. 측정 첫 점 뒤에도 화살표는 커서를 옮긴다(방향 잠금은 커서가 꺼졌을 때)
 * - 알림: 화면에 보이지 않는 aria-live 영역에 지금 언어 글(측정은 코어 글 + 앱 글 함수, 고르기는 앱 묶음 이름) — 58차: 네 언어 글이 56·57차와 같다
 * - 고르기 Tab: 촘촘한 공구 경로(원호를 나눈 선분)·판재 가공(구멍 점과 그물)을 코드 줄·가공 단위로 묶어 돌리고, Enter는 그 묶음을 고른다
 *   (58차 — 코어 0.53.0 pickCycle group: 코어가 묶음마다 한 후보로 세어 한도 16·차례·수가 묶음 단위. 한 줄의 원호 선분이 16개를 넘게 겹쳐도 뒤 줄이 든다)
 * - 111차: 첫 점에서 지나간 모서리에 수직인 방향 위 후보(코어 0.115.0 perpendicularDir)는 측정 알림도 툴팁처럼 「모서리에 수직」(코어 틀은 수직 발과 같은 「수직점」)
 * - 203차: 커서가 켜진 동안(화살표는 커서) 첫 점 뒤 X·Y·Z가 그 축으로 잠그고 같은 키로 푼다(measure-lock.ts axisKey — 화살표 잠금과 같은 arrow 길), 안내·알림
 * - 204차: 커서가 켜진 동안 첫 점 뒤 L이 지금 방향을 잠그고 같은 키로 푼다(커서가 꺼졌을 때의 ↓ — 같은 arrow(null) 길, Shift는 누르는 동안만), 잠글 것이 없으면 띠 위 알림만
 */
import type { Pick3d } from 'opencad-viewer3d';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { installCanvasFakes } from './fake-webgl';

vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts = {}) {
      return parseForView(name, new Uint8Array(data), opts);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { KEY_HELP, pickTarget } from '../../src/app/keysnap';

let restore: () => void;
const scroll = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
beforeAll(() => {
  restore = installCanvasFakes(800, 600);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  Element.prototype.scrollIntoView = () => {};
});
afterAll(() => {
  restore();
  (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = scroll;
});

const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
// 가운데 (20,15)를 지나는 줄 4(G1 X40 Y15)와 그 둘레
const LINES = ['G21 G90 G17', 'G0 X0 Y15 Z5', 'G1 Z0 F300', 'G1 X40 Y15', 'G1 X40 Y30', 'G1 X0 Y30', 'G0 Z5', 'M2'].join('\n');
// 촘촘한 공구 경로: 줄 4 위 (20,15) 둘레 반지름 0.3의 온 원(줄 8 — 원호를 선분 여럿으로 나눈다)
const DENSE = ['G21 G90 G17', 'G0 X0 Y15 Z5', 'G1 Z0 F300', 'G1 X40 Y15', 'G0 Z5', 'G0 X20.3 Y15', 'G1 Z0', 'G2 X20.3 Y15 I-0.3 J0', 'G0 Z5', 'M2'].join('\n');
// 아주 촘촘한 자리(58차): (20,15) 둘레 반지름 0.2 온 원(줄 8 — 72토막, 화면 3.2화소)이 커서에 가장 가깝고, 줄 4(Y15.3·Z-1 직선)는 화면 4.8화소·원 아래
const VDENSE = ['G21 G90 G17', 'G0 X0 Y15.3 Z5', 'G1 Z-1 F300', 'G1 X40 Y15.3', 'G0 Z5', 'G0 X20.2 Y15', 'G1 Z0', 'G2 X20.2 Y15 I-0.2 J0', 'G0 Z5', 'M2'].join('\n');
// 판재: 포켓(가공 1) 가운데에 구멍(가공 2), 떨어진 곳에 구멍 하나(가공 3)
const PANEL = `<?xml version="1.0" encoding="utf-8"?>
<pgi>
 <panel length="400" width="300" thickness="18" name="p" quantity="1">
  <pocket length="80" width="60" depth="6" direction="z-" cornerRadius="0" angle="0" centerX="100" centerY="150" centerZ="0" enable="1" order="1"/>
  <hole x="100" y="150" z="0" diameter="10" depth="12" direction="z-" enable="1" order="2"/>
  <hole x="300" y="60" z="0" diameter="8" depth="10" direction="z-" enable="1" order="3"/>
 </panel>
</pgi>`;

// 559차: 고정 사이클 구멍(줄 6 — 드릴 Z2→-10, 급속으로 Z20까지 되돌림)과 같은 자리로 되돌리는 이송(줄 9 → 줄 10 급속)
const OVERLAP = ['G21 G90 G17', 'T3 M6', 'G0 X0 Y0 Z20', 'G0 X20 Y15', 'S1000 M3', 'G98 G81 X20 Y15 Z-10 R2 F250', 'G80', 'G0 X60 Y15 Z5', 'G1 Z-4 F400', 'G0 Z30', 'M2'].join('\n');

/** 앱 하나를 시험 사이에 다시 쓴다(앱은 창 키 듣기를 떼지 않아, 앱을 새로 만들면 앞 앱도 같은 키를 받아 막는다) */
let shared: { app: NcViewerApp; root: HTMLElement } | null = null;

async function open(name: string, text: string) {
  if (!shared) {
    document.body.innerHTML = '<div id="app"></div>';
    const r = document.getElementById('app')!;
    shared = { app: new NcViewerApp(r), root: r };
  }
  const { app, root } = shared;
  if (app.state().measuring) app.toggleMeasure(false);
  // 앞 시험의 가상 커서는 캔버스가 초점을 잃으면 꺼진다(코어)
  app.viewer?.canvas.blur();
  expect(await app.openBuffer(name, enc(text))).toBe(true);
  const v = app.viewer!;
  v.setView('top', false);
  v.fit(false);
  v.renderNow();
  v.canvas.focus();
  /** 세계 점 p를 화면 가운데로(위에서 본 보기, 가로 반폭 w — 화면 800 × 600) */
  const center = (p: readonly number[], w: number): void => {
    v.setView('top', false);
    v.fit(false);
    const a = v.project([p[0]! - w, p[1]! - w * 0.75, p[2]!])!;
    const b = v.project([p[0]! + w, p[1]! + w * 0.75, p[2]!])!;
    v.zoomToRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), false);
    v.renderNow();
    const s = v.project(p)!;
    expect(Math.abs(s.x - 400)).toBeLessThan(1);
    expect(Math.abs(s.y - 300)).toBeLessThan(1);
  };
  /** 캔버스가 받은 키(창 캡처의 앱 키 → 캔버스의 코어 키) */
  const key = (k: string, o: KeyboardEventInit = {}): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o });
    v.canvas.dispatchEvent(e);
    return e;
  };
  const live = (): string => (root.querySelector('.key-live')?.textContent ?? '').replace(/ $/, '');
  return { app, root, v, center, key, live };
}

describe('키보드 붙잡기 키(56차 — 앱 화살표와 가상 커서)', () => {
  it('커서가 꺼져 있으면 화살표는 재생 걸음·줄 이동, Enter로 켜면 화살표는 커서를 옮기고 Esc로 끄면 다시 앱 화살표', async () => {
    const { app, root, v, center, key, live } = await open('a.nc', LINES);
    // 알림 영역(화면 밖·번역층 건너뜀)과 캔버스 설명
    const region = root.querySelector('.key-live')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.hasAttribute('data-i18n-skip')).toBe(true);
    expect(v.canvas.getAttribute('aria-description')).toBe(KEY_HELP);
    center([20, 15, 0], 25);
    // Enter: 커서를 캔버스 가운데에 켠다(고르기 모드 — 그 자리 공구 경로 줄)
    expect(key('Enter').defaultPrevented).toBe(true);
    expect(v.keyboardCursor).toMatchObject({ x: 400, y: 300, mode: 'pick' });
    expect(live()).toMatch(/^가상 커서를 켰습니다\. 줄 4 · 직선 이송 · F300: X 20, Y 15, Z 0\. 옮기기 ←→↑↓ · 후보 Tab · 고르기 Enter · 끄기 Esc$/);
    // 화살표·Shift+화살표는 커서(재생·줄은 그대로)
    key('ArrowRight');
    expect(v.keyboardCursor!.x).toBe(405);
    key('ArrowUp');
    expect(v.keyboardCursor!.y).toBe(295);
    key('ArrowLeft', { shiftKey: true });
    expect(v.keyboardCursor!.x).toBe(355);
    key('ArrowDown', { shiftKey: true });
    expect(v.keyboardCursor!).toMatchObject({ x: 355, y: 345 });
    expect(app.state().playSec).toBeNull();
    expect(app.state().selLine).toBe(-1);
    expect(live()).toMatch(/^(고를 것이 없습니다|.+: X .+, Y .+, Z .+)$/);
    // 후보가 없는 자리(화면 위 끝 — 공구 경로에서 60화소 넘게)의 Tab: 초점은 캔버스에 두고 '고를 것이 없습니다'만('후보 하나'가 아니다)
    for (let i = 0; i < 7; i++) key('ArrowUp', { shiftKey: true });
    expect(v.keyboardCursor!).toMatchObject({ y: 0, count: 0 });
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(live()).toBe('고를 것이 없습니다');
    // Esc: 커서만 끈다 → 화살표는 다시 앱 것(재생 걸음·줄 이동), 커서를 켜지 않는다
    key('Escape');
    expect(v.keyboardCursor).toBeNull();
    expect(live()).toBe('가상 커서를 껐습니다');
    expect(key('ArrowRight').defaultPrevented).toBe(true);
    expect(app.state().playSec).not.toBeNull();
    const line = app.state().selLine;
    expect(line).toBeGreaterThan(0);
    key('ArrowDown');
    expect(app.state().selLine).toBe(line + 1);
    expect(v.keyboardCursor).toBeNull();
  });

  it('Enter로 고르면 그 줄, Esc는 커서만 끄고 고른 것을 두며 다음 Esc가 지운다', async () => {
    const { app, v, center, key, live } = await open('a.nc', LINES);
    center([20, 15, 0], 25);
    key('Enter');
    key('Enter');
    expect(app.state().selLine).toBe(3);
    expect(live()).toBe('골랐습니다: 줄 4 · 직선 이송 · F300');
    expect(v.keyboardCursor).not.toBeNull();
    key('Escape');
    expect(v.keyboardCursor).toBeNull();
    expect(app.state().selLine).toBe(3);
    key('Escape');
    expect(app.state().selLine).toBe(-1);
  });

  it('563차: 선반 프로그램은 읽어 주는 X에 지름도(고치기 전 X50. 줄이 「X 25」)', async () => {
    const { center, key, live } = await open('l.nc', 'O1000\nG18 G21 G40 G99\nT0101\nG0 X50. Z2.\nG1 Z-40. F0.2\nX60.\nG0 X80. Z5.\nM30\n');
    center([25, 0, -20], 10);
    key('Enter');
    expect(live()).toMatch(/: X 25\(지름 50\), Y 0, Z -?\d/);
    key('Escape');
  });

  it('앱이 쓰지 않는 캔버스 화살표(재생할 수 없는 판재)도 커서를 켜지 않는다 — 켜는 키는 Enter뿐', async () => {
    const { v, key } = await open('p.pgi', PANEL);
    for (const k of ['ArrowLeft', 'ArrowRight']) {
      expect(key(k).defaultPrevented, k).toBe(true);
      expect(v.keyboardCursor, k).toBeNull();
    }
    key('Enter');
    expect(v.keyboardCursor).not.toBeNull();
    // 다른 칸(단추)의 Enter·화살표는 커서와 상관없다
    key('Escape');
    const btn = document.querySelector<HTMLButtonElement>('.tbtn')!;
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(v.keyboardCursor).toBeNull();
  });

  it('측정: Enter로 첫 점, 그 뒤에도 화살표는 커서(방향 잠금 아님), Enter로 둘째 점과 결과 — 알림은 코어 글', async () => {
    const { app, v, center, key, live } = await open('a.nc', LINES);
    app.toggleMeasure(true);
    await vi.waitFor(() => expect(app.state().measuring).toBe(true));
    center([20, 15, 0], 25);
    key('Enter');
    expect(v.keyboardCursor).toMatchObject({ mode: 'measure' });
    // 측정 글의 수 꼴은 코어(측정 거리 글상자와 같은 자릿수). 한국어 붙잡기 종류는 코어 기본 글(90차 — 코어 0.86.0부터 '중간점', 0.85.0까지 '가운데 점')
    expect(live()).toMatch(/^가상 커서를 켰습니다\. 중간점: X 20\.0+, Y 15\.0+, Z 0\.0+\. 옮기기 ←→↑↓ · 후보 Tab · 찍기 Enter · 끄기 Esc$/);
    key('Enter');
    expect(v.measurePoints).toHaveLength(1);
    expect(live()).toMatch(/^첫 점을 찍었습니다\. 중간점: X 20\.0+, Y 15\.0+, Z 0\.0+$/);
    expect(app.state().measureLock?.lock).toBeNull();
    // 둘째 점 방향을 잡는 동안에도 화살표는 커서(앱 방향 잠금이 아니다 — → 가 X축을 잠그지 않는다)
    for (let i = 0; i < 6; i++) key('ArrowRight', { shiftKey: true });
    expect(v.keyboardCursor!.x).toBe(700);
    expect(app.state().measureLock?.lock).toBeNull();
    expect(v.measurePoints).toHaveLength(1);
    expect(live()).toMatch(/, 거리 \d/);
    key('Enter');
    expect(live()).toMatch(/^둘째 점을 찍었습니다\. 거리 [\d.]+ mm, X 차 [-\d.]+, Y 차 [-\d.]+, Z 차 [-\d.]+$/);
    expect(app.doc!.measure).not.toBeNull();
    expect(document.querySelector('.st-sel')!.textContent).toMatch(/^거리 /);
    // Esc는 측정 지우기가 먼저(코어), 그다음 커서를 끈다
    key('Escape');
    expect(v.measurePoints).toHaveLength(0);
    expect(v.keyboardCursor).not.toBeNull();
    key('Escape');
    expect(v.keyboardCursor).toBeNull();
    expect(app.state().measuring).toBe(true);
  });

  it('57차: 가상 커서가 켜진 동안 방향 잠금 안내에 화살표가 없고(화살표는 커서), 커서를 끄면(초점이 떠남) 다시 화살표 안내 — 포인터 이동 없이 맞춘다', async () => {
    const { app, v, center, key } = await open('a.nc', LINES);
    app.toggleMeasure(true);
    await vi.waitFor(() => expect(app.state().measuring).toBe(true));
    center([20, 15, 0], 25);
    const hint = (): string => [...document.querySelectorAll('.st-sel .st-lock')].map((e) => e.textContent).join(' ');
    key('Enter');
    key('Enter');
    expect(v.measurePoints).toHaveLength(1);
    expect(v.keyboardCursor).not.toBeNull();
    // 첫 점 뒤 상태 줄이 다시 그려질 때까지(측정 잠금 상태는 다음 프레임에 맞춘다)
    await vi.waitFor(() => expect(app.state().measureLock?.button).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(hint()).not.toContain('화살표로 방향 잠금');
    key('ArrowUp', { shiftKey: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(hint()).not.toContain('화살표로 방향 잠금');
    // 초점이 떠나면 코어가 커서를 끈다('end' 알림) — 점은 그대로, 화살표가 다시 방향 잠금이라 그 안내
    v.canvas.blur();
    expect(v.keyboardCursor).toBeNull();
    expect(v.measurePoints).toHaveLength(1);
    await vi.waitFor(() => expect(hint()).toContain('화살표로 방향 잠금'));
    v.canvas.focus();
    app.viewer!.clearMeasure();
  });

  it('알림 글은 화면 언어로(앱 글 함수 — 언어를 바꾸면 다시 준다): 네 언어 측정 알림이 56·57차 글과 같다(58차)', async () => {
    const { app, root, center, key, live } = await open('a.nc', LINES);
    app.toggleMeasure(true);
    await vi.waitFor(() => expect(app.state().measuring).toBe(true));
    center([20, 15, 0], 25);
    const P = 'X 20\\.0+, Y 15\\.0+, Z 0\\.0+';
    const want: Record<string, [RegExp, RegExp, string]> = {
      en: [new RegExp(`^Virtual cursor on\\. Midpoint: ${P}\\. Move ←→↑↓ · Next candidate Tab · Pick point Enter · Turn off Esc$`), new RegExp(`^First point picked\\. Midpoint: ${P}$`), 'Virtual cursor off'],
      ja: [new RegExp(`^仮想カーソルをオンにしました。中点: ${P}。移動 ←→↑↓ · 次の候補 Tab · 点を打つ Enter · オフ Esc$`), new RegExp(`^1点目を打ちました。中点: ${P}$`), '仮想カーソルをオフにしました'],
      // 224차: 켤 때 후보 글(코어 기본 틀 「{0}: {1}」)도 같은 글 열쇠로 「：」 — 첫 점 글(사전 틀)과 같은 쌍점(전에는 「中点: …」·「中点：…」가 한 화면에 갈림)
      'zh-CN': [new RegExp(`^已打开虚拟光标。中点：${P}。移动 ←→↑↓ · 下一个候选 Tab · 选点 Enter · 关闭 Esc$`), new RegExp(`^已选第一个点。中点：${P}$`), '已关闭虚拟光标'],
      de: [new RegExp(`^Virtueller Cursor eingeschaltet\\. Mitte: ${P}\\. Bewegen ←→↑↓ · Nächster Kandidat Tab · Punkt setzen Enter · Ausschalten Esc$`), new RegExp(`^Erster Punkt gesetzt\\. Mitte: ${P}$`), 'Virtueller Cursor ausgeschaltet'],
    };
    try {
      for (const [l, [on, first, off]] of Object.entries(want)) {
        document.documentElement.lang = l;
        root.dispatchEvent(new CustomEvent('languagechange', { detail: l }));
        key('Enter');
        expect(live(), l).toMatch(on);
        expect(live(), l).not.toMatch(/[가-힣]/);
        key('Enter');
        expect(live(), l).toMatch(first);
        key('Escape');
        key('Escape');
        expect(live(), l).toBe(off);
      }
    } finally {
      document.documentElement.lang = 'ko';
      root.dispatchEvent(new CustomEvent('languagechange', { detail: 'ko' }));
    }
  });
});

describe('겹친 것 고르기(56차 pickCycle — 58차 코어 0.53.0 group으로 앱 묶음마다 한 후보)', () => {
  /** 커서 자리 후보의 앱 묶음 열쇠: group을 주면 keysnap.ts가 pickCycle에 주는 것과 같은 열쇠로 묶은 목록, 안 주면 코어 기본 도형 단위(56·57차가 받던 목록) */
  const keysAt = (app: NcViewerApp, x: number, y: number, through: boolean, group: boolean): string[] => {
    const key = (p: Pick3d): string => pickTarget(app.doc!, p).key;
    return app.viewer!.pickCandidates(x, y, { pointerType: 'keyboard', throughTranslucent: through, ...(group ? { group: key } : {}) }).map(key);
  };

  it('촘촘한 공구 경로: 원호를 나눈 선분은 코어가 한 줄로 묶어 Tab 한 번에 다음 줄로 가고, Enter는 그 줄을 고른다', async () => {
    const { app, v, center, key, live } = await open('d.nc', DENSE);
    center([20, 15, 0], 25);
    key('Enter');
    const c = v.keyboardCursor!;
    const raw = keysAt(app, c.x, c.y, false, false);
    const keys = keysAt(app, c.x, c.y, false, true);
    const G = keys.length;
    // 묶지 않은 목록에는 원호(줄 8)의 선분이 여럿, 코어 후보는 묶음마다 하나(가장 앞의 것 — 묶지 않은 목록에 처음 나온 차례 그대로, 그 뒤 묶음이 더 들 수 있다)
    expect(raw.filter((k) => k === 'line:7').length).toBeGreaterThan(1);
    const first = [...new Set(raw)];
    expect(keys.slice(0, first.length)).toEqual(first);
    expect(keys).toContain('line:7');
    expect(G).toBeGreaterThan(1);
    expect(c.count).toBe(G);
    expect(live()).toMatch(new RegExp(` 1/${G}: X `));
    // Tab 한 바퀴: 한 번에 한 묶음, 알림은 묶음 차례
    const seen: string[] = [];
    for (let i = 1; i <= G; i++) {
      const e = key('Tab');
      expect(e.defaultPrevented).toBe(true);
      expect(v.keyboardCursor!.index, `Tab ${i}`).toBe(i % G);
      expect(live(), `Tab ${i}`).toMatch(new RegExp(` ${(i % G) + 1}/${G}: X `));
      seen.push(live());
    }
    expect(seen.some((s) => s.startsWith('줄 8 · 원호 이송'))).toBe(true);
    // Shift+Tab: 앞 묶음(맨 앞에서는 마지막 묶음)
    key('Tab', { shiftKey: true });
    expect(v.keyboardCursor!.index).toBe(G - 1);
    // 원호 묶음까지 가서 Enter → 줄 8
    const arc = keys.indexOf('line:7');
    while (v.keyboardCursor!.index !== arc) key('Tab');
    key('Enter');
    expect(app.state().selLine).toBe(7);
    expect(live()).toMatch(/^골랐습니다: 줄 8 · 원호 이송 · F300$/);
  });

  it('아주 촘촘한 자리: 한 줄의 원호 선분이 후보 한도(16)를 넘게 겹쳐도 그 뒤의 줄이 목록에 들고 Tab·Enter로 고른다(58차)', async () => {
    const { app, v, center, key, live } = await open('v.nc', VDENSE);
    center([20, 15, 0], 25);
    key('Enter');
    const c = v.keyboardCursor!;
    // 묶지 않으면(56·57차) 코어 후보 16개를 원(줄 8) 토막이 채워 줄 4가 들지 못했다 — 앱이 묶어도 줄 4는 없었다
    const raw = keysAt(app, c.x, c.y, false, false);
    expect(raw).toHaveLength(16);
    expect(raw.filter((k) => k === 'line:7').length).toBeGreaterThan(8);
    expect(raw).not.toContain('line:3');
    // 묶음 열쇠로: 원은 한 후보, 줄 4가 든다(한도는 묶음 수)
    const keys = keysAt(app, c.x, c.y, false, true);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(['line:3', 'line:7']));
    expect(keys.length).toBeLessThan(16);
    expect(c.count).toBe(keys.length);
    const want = keys.indexOf('line:3');
    for (let i = 0; i < want; i++) key('Tab');
    expect(v.keyboardCursor!.index).toBe(want);
    expect(live()).toMatch(new RegExp(`^줄 4 · 직선 이송 · F300 ${want + 1}/${keys.length}: X `));
    key('Enter');
    expect(app.state().selLine).toBe(3);
    expect(live()).toBe('골랐습니다: 줄 4 · 직선 이송 · F300');
  });

  it('판재: 판 너머 후보(pickCycle throughTranslucent — 누르기와 같은 선택)를 가공 단위로 묶어 돌리고, Enter는 그 가공을 고른다', async () => {
    const { app, v, center, key, live } = await open('p.pgi', PANEL);
    expect(app.pickThrough).toBe(true);
    center([100.6, 150.4, 18], 12);
    key('Enter');
    const c = v.keyboardCursor!;
    const keys = keysAt(app, c.x, c.y, true, true);
    expect(c.count).toBe(keys.length);
    expect(new Set(keys).size).toBe(keys.length);
    // 포켓(가공 1)과 구멍(가공 2)이 겹친다
    expect(keys).toEqual(expect.arrayContaining(['op:0', 'op:1']));
    const G = keys.length;
    expect(live()).toMatch(new RegExp(`^가상 커서를 켰습니다\\. 가공 \\d · .+ 1/${G}: X `));
    const names = new Set<string>();
    for (let i = 0; i < G; i++) {
      key('Tab');
      expect(v.keyboardCursor!.index).toBe((i + 1) % G);
      names.add(live().replace(/ \d+\/\d+: .*$/, ''));
    }
    expect(names.size).toBe(G);
    while (keys[v.keyboardCursor!.index] !== 'op:1') key('Tab');
    key('Enter');
    expect(app.doc!.selKey).toBe('1');
    expect(document.querySelector('.st-sel')!.textContent).toMatch(/^가공 2 · /);
    expect(live()).toMatch(/^골랐습니다: 가공 2 · /);
  });

  it('후보가 한 묶음뿐이면 Tab은 그 후보 그대로 "후보 하나"로 알린다(초점은 캔버스에 둔다)', async () => {
    const { app, v, center, key, live } = await open('p.pgi', PANEL);
    // 가공이 없는 판 위(판 윗면·밑면 — 한 그물)
    center([200.3, 250.2, 18], 8);
    key('Enter');
    const c = v.keyboardCursor!;
    expect(keysAt(app, c.x, c.y, true, true)).toEqual(['mesh:mpr-board']);
    expect(c.count).toBe(1);
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(v.keyboardCursor!.index).toBe(0);
    expect(live()).toMatch(/^판 400×300×18: X 200\.3, Y 250\.2, Z 18 \(후보 하나\)$/);
    expect(document.activeElement).toBe(v.canvas);
  });
});

// 111차: 109차 장면(measure-perp-tab-core.test.ts) — 위에서 본 기운 직선 (0,0) → (40,20), 급속 → (100,100) → (60,50). 첫 점 (60,50)에서 기운 직선에 수직인 방향은 (1,-2)
const PERP_DIR = ['G21 G90 G17', 'G0 X0 Y0 Z0', 'G1 X40 Y20 F500', 'G0 X100 Y100', 'G0 X60 Y50', 'M2'].join('\n');

describe('111차: 가상 커서 측정 알림의 「모서리에 수직」(코어 0.115.0 perpendicularDir — 코어 틀은 수직 발과 같은 「수직점」)', () => {
  const frames = async (n = 8): Promise<void> => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  };

  it('첫 점 뒤 기운 직선을 지나간 다음 그 직선에 수직인 방향 위에 가상 커서를 켜면 알림의 이름이 「모서리에 수직」(영어 화면도)이고 「수직점」은 없다', async () => {
    const { app, root, v, center, key, live } = await open('perp.nc', PERP_DIR);
    app.toggleMeasure(true);
    await vi.waitFor(() => expect(app.state().measuring).toBe(true));
    // 문서를 연 뒤 두 프레임 늦게 오는 전체 보기(app.ts — 패널 배치가 정해진 뒤)를 먼저 지나 보낸다(그 뒤에 화면을 맞춘다)
    await frames();
    const u = Math.sqrt(5);
    // 첫 점에서 수직 방향으로 15 mm(선 위를 조금 비킨다 — 109차 시험과 같은 자리)를 화면 가운데(가상 커서가 켜지는 자리)로
    const at = [60 + 15 / u + 0.07, 50 - 30 / u + 0.05, 0];
    const slant = [40 / u + 0.07, 20 / u + 0.05, 0];
    center(at, 60);
    /** 마우스 포인터 사건(세계 점의 화면 자리에서 1화소 비킨다) */
    const ptr = async (type: string, p: readonly number[]): Promise<void> => {
      const s = v.project(p)!;
      expect(s.onScreen).toBe(true);
      const e = new MouseEvent(type, { clientX: s.x + 1, clientY: s.y + 1, bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0 });
      Object.defineProperty(e, 'pointerId', { value: 1 });
      Object.defineProperty(e, 'pointerType', { value: 'mouse' });
      v.canvas.dispatchEvent(e);
      v.renderNow();
      await frames();
    };
    // 마우스로 첫 점(급속 끝 (60,50))을 찍고 기운 직선을 지나간다(첫 점 나란함·수직 방향의 기준 선분)
    await ptr('pointermove', [60, 50, 0]);
    await ptr('pointerdown', [60, 50, 0]);
    await ptr('pointerup', [60, 50, 0]);
    expect(v.measurePoints).toHaveLength(1);
    await ptr('pointermove', slant);
    v.canvas.focus();
    key('Enter');
    expect(v.keyboardCursor).toMatchObject({ x: 400, y: 300, mode: 'measure' });
    expect(v.measureHoverSnap).toMatchObject({ snap: 'perpendicular', perpendicularDir: true });
    expect(live()).toMatch(/^가상 커서를 켰습니다\. 모서리에 수직( \d+\/\d+)?: X [-\d.]+, Y [-\d.]+, Z [-\d.]+, 거리 [\d.]+ mm\. 옮기기 /);
    expect(live()).not.toContain('수직점');
    // 영어 화면: 커서를 끄고(초점이 떠나면 코어가 끈다 — 찍은 첫 점은 그대로) 언어를 바꿔 기운 직선을 다시 지나간 뒤 다시 켠다
    v.canvas.blur();
    expect(v.keyboardCursor).toBeNull();
    expect(v.measurePoints).toHaveLength(1);
    try {
      document.documentElement.lang = 'en';
      root.dispatchEvent(new CustomEvent('languagechange', { detail: 'en' }));
      await ptr('pointermove', slant);
      v.canvas.focus();
      key('Enter');
      expect(v.measureHoverSnap).toMatchObject({ snap: 'perpendicular', perpendicularDir: true });
      expect(live()).toMatch(/^Virtual cursor on\. Perpendicular to edge( \d+\/\d+)?: X [-\d.]+, Y [-\d.]+, Z [-\d.]+, distance [\d.]+ mm\. Move /);
      expect(live()).not.toMatch(/[가-힣]/);
    } finally {
      v.canvas.blur();
      document.documentElement.lang = 'ko';
      root.dispatchEvent(new CustomEvent('languagechange', { detail: 'ko' }));
      v.clearMeasure();
    }
  });
});

describe('203차: 가상 커서가 켜진 동안 X·Y·Z로 측정 방향을 축에 잠근다(화살표는 커서 옮기기 — README 남은 일 56차, WCAG 2.1.1)', () => {
  const frames = async (n = 8): Promise<void> => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const SHIFT: Record<string, string> = {
    x: 'Shift로 X축 방향 잠그기',
    y: 'Shift로 Y축 방향 잠그기',
    z: 'Shift로 Z축 방향 잠그기',
    parallel: 'Shift로 나란한 방향 잠그기',
    perpendicular: 'Shift로 수직 방향 잠그기',
    tangent: 'Shift로 접선 방향 잠그기',
  };

  it('첫 점 뒤 X·Y·Z는 그 축으로 잠그고 같은 키면 풀고 다른 축 키면 바꾼다(화살표 잠금과 같은 길) — 안내·알림, 첫 점 전·수정 키·커서가 꺼졌을 때는 잠그지 않는다', async () => {
    const { app, v, center, key, live } = await open('a.nc', LINES);
    app.toggleMeasure(true);
    await vi.waitFor(() => expect(app.state().measuring).toBe(true));
    // 문서를 연 뒤 늦게 오는 전체 보기를 먼저 지나 보낸다(111차 꼴)
    await frames();
    center([20, 15, 0], 25);
    const lock = (): string | null | undefined => app.state().measureLock?.lock;
    const hint = (): string => [...document.querySelectorAll('.st-sel .st-lock')].map((e) => e.textContent).join(' ');
    /** 잠그지 않은 동안의 안내: 커서 아래에 Shift로 잠글 방향이 있으면 그것, 없으면 X·Y·Z(57차는 안내 없음 — 205차: 204차 L도 함께 「X·Y·Z로 축 방향, L로 지금 방향 잠금」) */
    const free = (): string => {
      const h = app.state().measureLock?.hoverLock;
      return h ? SHIFT[h]! : 'X·Y·Z로 축 방향, L로 지금 방향 잠금';
    };
    // 3D 보기 설명(aria-description)에 X·Y·Z(204차: 같은 문장에 L — 「X·Y·Z로 축 방향을 잠급니다」 → 「X·Y·Z로 축 방향을, L로 지금 방향을 잠급니다」)
    expect(v.canvas.getAttribute('aria-description')).toContain('측정 첫 점 뒤에는 X·Y·Z로 축 방향을, L로 지금 방향을 잠급니다(다시 누르면 풀기).');
    key('Enter');
    expect(v.keyboardCursor).toMatchObject({ mode: 'measure' });
    // 첫 점 전: 잠글 것이 없다(막지 않는다)
    expect(key('x').defaultPrevented).toBe(false);
    expect(lock()).toBeNull();
    key('Enter');
    expect(v.measurePoints).toHaveLength(1);
    await vi.waitFor(() => expect(app.state().measureLock?.button).toBe(true));
    await frames();
    expect(hint()).toBe(free());
    expect(hint()).not.toContain('화살표로 방향 잠금');
    // X: X축으로 잠그고 기본 동작을 막는다 — 상태 줄 안내는 바로, 가상 커서 알림 영역은 그 그림 뒤 「X축 방향으로 잠금」(코어가 잠금 뒤 다시 구한 후보 알림이 있으면 그 앞)
    expect(key('x').defaultPrevented).toBe(true);
    expect(lock()).toBe('x');
    expect(v.measureInferenceLock).toMatchObject({ kind: 'axis', axis: 'x' });
    expect(hint()).toBe('X축 방향으로 잠금');
    await frames();
    expect(live()).toMatch(/^X축 방향으로 잠금( · .+)?$/);
    // 같은 키(대문자도): 풂
    key('X');
    expect(lock()).toBeNull();
    await frames();
    expect(live()).toMatch(/^방향 잠금을 풀었습니다( · .+)?$/);
    expect(hint()).toBe(free());
    // Y → Z: 바꿈. 누른 채 되풀이는 막기만(잠갔다 풀었다 하지 않는다)
    key('y');
    expect(lock()).toBe('y');
    key('z');
    expect(lock()).toBe('z');
    expect(key('z', { repeat: true }).defaultPrevented).toBe(true);
    expect(lock()).toBe('z');
    await frames();
    expect(live()).toMatch(/^Z축 방향으로 잠금( · .+)?$/);
    // 수정 키가 있으면 받지 않는다(Shift는 지금 방향 잠금, Ctrl·⌘·Alt는 브라우저·OS 몫)
    for (const o of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(key('x', o).defaultPrevented, JSON.stringify(o)).toBe(false);
      expect(lock()).toBe('z');
    }
    // 한글 입력기(X 자리의 ㅌ)·독일어 자판(Y 자리에 적힌 z)
    key('ㅌ', { code: 'KeyX' });
    expect(lock()).toBe('x');
    key('z', { code: 'KeyY' });
    expect(lock()).toBe('z');
    // 다른 글자는 그대로, 화살표는 그대로 커서(56차)
    expect(key('a').defaultPrevented).toBe(false);
    expect(lock()).toBe('z');
    const x0 = v.keyboardCursor!.x;
    key('ArrowRight');
    expect(v.keyboardCursor!.x).toBe(x0 + 5);
    expect(lock()).toBe('z');
    // 커서가 꺼지면(초점이 떠남) X·Y·Z는 잠그지 않는다(그때는 화살표 → X · ← Y · ↑ Z)
    key('z');
    expect(lock()).toBeNull();
    v.canvas.blur();
    expect(v.keyboardCursor).toBeNull();
    expect(key('x').defaultPrevented).toBe(false);
    expect(lock()).toBeNull();
    v.canvas.focus();
    v.clearMeasure();
  });
});

describe('204차: 가상 커서가 켜진 동안 L로 지금 방향을 잠그고 같은 키로 푼다(커서가 꺼졌을 때의 ↓ — Shift는 누르는 동안만이고 그동안 화살표는 큰 걸음, WCAG 2.1.1)', () => {
  const frames = async (n = 8): Promise<void> => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  };
  /** 잠근 방향 → 상태 줄 잠금 안내·가상 커서 알림 글(measure-lock.ts LOCK_HINTS — 216차에 measure.ts에서 옮김) */
  const LOCKED: Record<string, string> = {
    x: 'X축 방향으로 잠금',
    y: 'Y축 방향으로 잠금',
    z: 'Z축 방향으로 잠금',
    parallel: '나란한 방향으로 잠금',
    perpendicular: '수직 방향으로 잠금',
    tangent: '접선 방향으로 잠금',
  };

  it('첫 점 뒤 L은 잠글 방향이 없으면 띠 위 알림만(풀었다고 알리지 않음), 커서 아래 방향이 있으면 그 방향으로 잠그고 같은 키로 푼다 — X·Y·Z 잠금도 풀고, 첫 점 전·수정 키·커서가 꺼졌을 때는 받지 않는다', async () => {
    const { app, v, center, key, live } = await open('a.nc', LINES);
    app.toggleMeasure(true);
    await vi.waitFor(() => expect(app.state().measuring).toBe(true));
    // 문서를 연 뒤 늦게 오는 전체 보기를 먼저 지나 보낸다(111차 꼴)
    await frames();
    center([20, 15, 0], 25);
    const lock = (): string | null | undefined => app.state().measureLock?.lock;
    const hint = (): string => [...document.querySelectorAll('.st-sel .st-lock')].map((e) => e.textContent).join(' ');
    // 3D 보기 설명(aria-description)에 L
    expect(v.canvas.getAttribute('aria-description')).toContain('L로 지금 방향을 잠급니다(다시 누르면 풀기).');
    key('Enter');
    expect(v.keyboardCursor).toMatchObject({ mode: 'measure' });
    // 첫 점 전: 받지 않는다(막지 않는다)
    expect(key('l').defaultPrevented).toBe(false);
    expect(lock()).toBeNull();
    key('Enter');
    expect(v.measurePoints).toHaveLength(1);
    await vi.waitFor(() => expect(app.state().measureLock?.button).toBe(true));
    await frames();
    // 커서가 첫 점 자리 그대로: 잠글 방향이 없다(코어는 첫 점을 찍으면 마지막으로 본 방향을 잊고, 그 자리 후보는 첫 점과 같은 점 붙잡기라 방향이 없다)
    expect(app.state().measureLock?.hoverLock).toBeNull();
    const said = live();
    expect(key('l').defaultPrevented).toBe(true);
    expect(lock()).toBeNull();
    expect(app.state().measureLock?.flash).toMatch(/^잠글 방향이 없습니다: /);
    await frames();
    expect(live()).toBe(said);
    // 커서를 줄 4(X축과 나란한 직선) 위로 오른쪽 30화소 옮기면 잠글 방향이 생긴다
    for (let i = 0; i < 6; i++) key('ArrowRight');
    await frames();
    const h0 = app.state().measureLock?.hoverLock;
    expect(h0).toBeTruthy();
    // L: 그 방향으로 잠근다(커서가 꺼졌을 때 ↓와 같은 길) — 상태 줄 안내는 바로, 가상 커서 알림 영역은 그 그림 뒤(코어가 다시 구한 후보 알림이 있으면 그 앞), 띠 위 알림은 거둔다
    expect(key('l').defaultPrevented).toBe(true);
    expect(lock()).toBe(h0);
    expect(hint()).toBe(LOCKED[h0!]);
    expect(app.state().measureLock?.flash).toBeNull();
    await frames();
    expect(live()).toMatch(new RegExp(`^${LOCKED[h0!]}( · .+)?$`));
    // 같은 키(대문자도): 풂
    key('L');
    expect(lock()).toBeNull();
    await frames();
    expect(live()).toMatch(/^방향 잠금을 풀었습니다( · .+)?$/);
    // X·Y·Z로 잠근 축도 L이 푼다(↓와 같다)
    key('y');
    expect(lock()).toBe('y');
    key('l');
    expect(lock()).toBeNull();
    await frames();
    expect(live()).toMatch(/^방향 잠금을 풀었습니다( · .+)?$/);
    // 다시 잠그고, 누른 채 되풀이(repeat)는 막기만 한다(잠갔다 풀었다 하지 않는다)
    key('l');
    expect(lock()).toBe(h0);
    expect(key('l', { repeat: true }).defaultPrevented).toBe(true);
    expect(lock()).toBe(h0);
    // 수정 키가 있으면 받지 않는다(Ctrl/⌘+L 주소창 등 브라우저·OS 몫, Shift는 누르는 동안 지금 방향 잠금)
    for (const o of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(key('l', o).defaultPrevented, JSON.stringify(o)).toBe(false);
      expect(lock()).toBe(h0);
    }
    // 한글 입력기(L 자리의 ㅣ): 풀고 다시 잠근다
    key('ㅣ', { code: 'KeyL' });
    expect(lock()).toBeNull();
    key('ㅣ', { code: 'KeyL' });
    expect(lock()).toBe(h0);
    // 다른 글자는 그대로
    expect(key('k').defaultPrevented).toBe(false);
    expect(lock()).toBe(h0);
    // 커서가 꺼지면(초점이 떠남) L은 받지 않는다(그때는 ↓)
    key('l');
    expect(lock()).toBeNull();
    v.canvas.blur();
    expect(v.keyboardCursor).toBeNull();
    expect(key('l').defaultPrevented).toBe(false);
    expect(lock()).toBeNull();
    v.canvas.focus();
    v.clearMeasure();
  });
});

describe('559차: 겹친 선 고르기와 이동 걷기 — 누른 선·상태 글·코드 줄이 같은 이동', () => {
  /** 세계 점 p를 옆에서 본 화면에서 마우스로 누른다 */
  const click = (v: NonNullable<NcViewerApp['viewer']>, p: readonly [number, number, number]): void => {
    v.setView('front', false);
    v.fit(false);
    v.renderNow();
    const s = v.project(p)!;
    for (const type of ['pointerdown', 'pointerup']) {
      const e = new MouseEvent(type, { clientX: s.x, clientY: s.y, bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0 });
      Object.assign(e, { pointerId: 1, pointerType: 'mouse', isPrimary: true });
      v.canvas.dispatchEvent(e);
    }
  };
  const status = (root: HTMLElement): string => root.querySelector('.st-sel')!.textContent!;

  it('드릴 선·내려가는 이송을 누르면 겹친 되돌림 급속이 아니라 그 선, 급속만 있는 자리는 급속', async () => {
    const { app, root, v } = await open('o.nc', OVERLAP);
    click(v, [20, 15, -5]);
    expect([app.state().selLine, status(root)]).toEqual([5, '줄 6 · 드릴 · T3 · F250 · 20, 15, -5']);
    click(v, [20, 15, 10]);
    expect([app.state().selLine, status(root)]).toEqual([5, '줄 6 · 급속 · T3 · 20, 15, 10']);
    click(v, [60, 15, 0]);
    expect([app.state().selLine, status(root)]).toEqual([8, '줄 9 · 직선 이송 · T3 · F400 · 60, 15, 0']);
    click(v, [60, 15, 20]);
    expect([app.state().selLine, status(root)]).toEqual([9, '줄 10 · 급속 · T3 · 60, 15, 20']);
  });

  it('가상 커서: 같은 줄의 드릴·급속은 드릴로 읽고 고르며, Tab으로 돌려 고른 다른 줄의 급속은 그대로', async () => {
    const { app, root, v, key, live } = await open('o.nc', OVERLAP);
    const at = (p: readonly number[]): void => {
      v.setView('front', false);
      const a = v.project([p[0]! - 8, p[1]!, p[2]! - 6])!;
      const b = v.project([p[0]! + 8, p[1]!, p[2]! + 6])!;
      v.zoomToRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), false);
      v.renderNow();
      v.canvas.focus();
    };
    at([20, 15, -5]);
    key('Enter');
    expect(live()).toContain('줄 6 · 드릴 · T3 · F250');
    key('Enter');
    expect(live()).toMatch(/^골랐습니다: 줄 6 · 드릴 · T3 · F250$/);
    expect(status(root)).toMatch(/^줄 6 · 드릴 · T3/);
    key('Escape');
    v.fit(false);
    at([60, 15, 0]);
    key('Enter');
    const seen = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const line = /줄 (\d+) · (급속|직선 이송)/.exec(live())!;
      seen.add(line[0]);
      key('Enter');
      expect(app.state().selLine).toBe(Number(line[1]) - 1);
      expect(status(root)).toContain(line[0]);
      key('Tab');
    }
    expect([...seen].sort()).toEqual(['줄 10 · 급속', '줄 9 · 직선 이송']);
  });

  it('3D에서 선을 누른 뒤 다음·이전 이동을 누르면 상태 막대·패널 아래 띠도 그 이동(앞에 누른 이동의 종류·좌표가 남지 않게)', async () => {
    const { app, root, v } = await open('o.nc', OVERLAP);
    click(v, [60, 15, 20]);
    expect(status(root)).toContain('줄 10 · 급속');
    app.seekMove(1);
    app.stepMove(1);
    const line = app.state().selLine;
    expect(line).not.toBe(9);
    expect(app.doc!.pick).toBeNull();
    expect(status(root)).toMatch(new RegExp(`^줄 ${line + 1} · 이동 \\d+개$`));
    expect(root.querySelector('.panel')!.textContent).not.toContain('고른 점');
    // 경로를 다 보이고 다시 누르면 고른 점도 보인다
    app.seek(null);
    click(v, [60, 15, 20]);
    expect(app.doc!.pick?.id).toBe('nc-rapid');
    expect(root.querySelector('.panel')!.textContent).toContain('고른 점');
  });
});
