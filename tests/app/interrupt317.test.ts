// @vitest-environment jsdom
/**
 * 317차: 끼어듦(WCAG 2.2.4 — AAA, 어김이 아닌 판단 거리) — 화면 낭독기·주의력·인지 장애 사용자는 하던 일 가운데 앱이 스스로 내는 말하기·알림·초점 이동이 끼어들면
 * 하던 자리를 잃는다. 231·276차(4.1.3 — 알림이 닿는지)와 갈래가 다르다: 너무 자주·너무 급하게 끼어드는지와 끄거나 미룰 수 있는지. 감사 표는 .runtime/r317/interrupt-table.md.
 * - (가)(다) 소스 글 표(LIVE_SITES): src/app 코드 줄의 알림 칸(aria-live·role=status·alert)마다 급함·띄우는 것·끄는 길·판정 — 표 밖 새 줄·사라진 줄 전체를 메시지로,
 *   assertive 0, alert는 하던 일이 실패한 칸(열기·받기·기억·깎기 계산 실패)만. 실제 앱(문서 연 화면)의 알림 칸 aria-live·role도 표 급함과 같다.
 * - (나) 재생 중 말하기: 재생(▶ 1초 — rAF 60번)·멈춤·한 걸음·되감기 동안 바깥 알림 칸에 들린 바뀜 수를 센다(276차 꼴 — 숨은·aria-live=off 조각 밖 글).
 *   재생 동안 0(재생 칸·재생 띠 상태는 aria-live=off — 231차), 멈춘 뒤 0, 한 걸음·되감기는 누른 한 번에 칸마다 한 번까지.
 * - (라) 스스로 옮기는 초점: 파일 읽기(뒤 — 워커)가 끝나 새 문서를 넣을 때, 읽는 동안 사용자가 덮개 밖 다른 칸(설정 메뉴 등)으로 옮겼으면 3D 보기로 빼앗지 않는다(고침 —
 *   전에는 늘 3D 보기로 옮겨 연 메뉴가 닫히고 하던 자리를 잃었다). 옮기지 않았으면(열기 단추·초점 없음) 전처럼 3D 보기. 새 판 알림(안내 — status)도 초점을 옮기지 않는다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView — 읽기를 붙잡았다 놓는 흉내), rAF는 손으로 돌리는 줄, 시간은 가짜 시계(재생 셈만 — ci-guard 13번),
 * 깎기 탭 시계는 useSimTimers(18번), 관찰자·가짜 시계·스텁은 파일 끝에 되돌린다(19번).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** hold = 해석을 이 약속이 풀릴 때까지 붙잡는다(읽는 동안 사용자가 다른 일을 하는 흉내) */
  const state: { hold: Promise<void> | null } = { hold: null };
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePts = 0;
    measurePoints: number[][] = [];
    measureTrackPoints: number[][] = [];
    measureHoverSnap: unknown = null;
    measureHoverLock: unknown = null;
    measureInferenceLock: unknown = null;
    measureLabelRect = null;
    keyboardCursor: unknown = null;
    viewCubeRect = null;
    viewCubeSize = 112;
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
    section = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('aria-label', '3D 보기');
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      // 앱이 부르는 나머지(setScene·highlight·setMarker…)는 아무 일도 하지 않는다
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return this.measurePts;
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      return false;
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
  return { FakeViewer, state };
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
      const bytes = new Uint8Array(data.slice(0));
      if (fake.state.hold) await fake.state.hold;
      return parseForView(name, bytes, (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { toast } from '../../src/app/dom';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 앱이 깎기 조각을 받을 수 있어 시험 끝에 그 시계를 비운다(ci-guard 18번 — 깎기는 켜지 않는다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG1 X40 Y0\nG1 X60 Y10\nG1 X80 Y0\nG1 X100 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

// ───────────────────────── (가)(다) 소스 글 표 ─────────────────────────

/** [번호, 파일, 코드 줄 조각, 급함(polite·off·status·alert — 견줌·선택자 줄은 「-」), 띄우는 것 · 끄는 길, 판정] */
type Site = readonly [id: string, file: string, snip: string, urgency: string, what: string, verdict: string];
const LIVE_SITES: readonly Site[] = [
  ['I31', 'src/app/edit-ui.ts', "say.setAttribute('role', 'alert')", 'alert', '줄 고치기 실패(고친 글을 읽지 못함 — 앞서 읽은 것을 보이는 동안만) · 글을 고쳐 읽히면 거둠', '지킴 — 치던 칸의 초점은 그대로'],
  ['I1', 'src/app/app.ts', "class: 'start-error', role: 'alert'", 'alert', '문서가 없을 때 열기 실패(사용자 열기·?open= 주소) · 다음 열기·문서가 열리면 숨음', '지킴 — 하던 일 실패(긴급)'],
  ['I2', 'src/app/app.ts', "class: 'busy-stage', role: 'status', 'aria-live': 'polite'", 'polite', '읽는 중 단계(뒤 — 워커, 276차 1초에 한 번) · 취소·Esc', '지킴'],
  ['I3', 'src/app/app.ts', "class: 'mb-text', 'aria-live': 'polite'", 'polite', '측정 띠 글(사용자 측정) · 측정 끝내기', '지킴'],
  ['I4', 'src/app/app.ts', "class: 'statusbar', 'aria-live': 'polite'", 'polite', '상태 막대(열기·고르기·측정 — 사용자 동작, 재생 중 0)', '지킴'],
  ['I5', 'src/app/app.ts', "class: 'app-live', role: 'status', 'aria-live': 'polite'", 'polite', '판단 띠 새 줄(열기 뒤 한 번)·그래픽 문맥 잃음(뒤 — 기기) · 띠 ✕', '지킴'],
  ['I6', 'src/app/dom.ts', "class: 'toasts', 'aria-live': 'polite'", 'polite', '알림 상자(빈 채로 붙여 둠 — 156차)', '지킴'],
  ['I7', 'src/app/dom.ts', "role: kind === 'error' ? 'alert' : 'status'", 'alert', '알림 하나 — 오류(열기·받기·저장·기억·지우기 실패)만 alert, 안내(새 판·해석 경고·다시 읽음·저장함)는 status · ✕·시간(holdOpen — 올리거나 초점이면 멈춤)·넷 한도', '지킴'],
  ['I8', 'src/app/dom.ts', "role: fail === was ? null : 'alert'", 'alert', '탭 몸통 조각 받기 실패(220차 — 같은 글 다시 그림은 role 없이) · 다시 시도', '지킴 — 하던 일 실패'],
  ['I9', 'src/app/panel.ts', "class: 'panel-foot', hidden: true, 'aria-live': 'polite'", 'polite', '패널 아래 띠(고르기·측정 — 재생 중 0) · 고른 것 지우기', '지킴'],
  ['I10', 'src/app/panel-late.ts', "class: 'play-state', 'aria-live': 'off'", 'off', '패널 재생 칸 상태(프레임마다 — 231차 알리지 않음)', '지킴'],
  ['I11', 'src/app/panel-late.ts', "class: 'mono-dim find-count', 'aria-live': 'polite'", 'polite', '찾기 셈(치기를 멈춘 뒤)', '지킴'],
  ['I12', 'src/app/keysnap.ts', "class: 'key-live', role: 'status', 'aria-live': 'polite'", 'polite', '가상 커서(키 누름마다 — 사용자 동작)', '지킴'],
  ['I13', 'src/app/shortcuts.ts', "const LIVE = '[aria-live]", '-', '알림 칸 선택자(두는 줄 아님)', '셈 밖'],
  ['I14', 'src/app/shortcuts.ts', "class: 'sc-live', role: 'status', 'aria-live': 'polite'", 'polite', '단축키 창 안 알림(창을 연 사용자) · Esc', '지킴'],
  ['I15', 'src/app/sim.ts', "el.setAttribute('role', 'alert')", 'alert', '깎기 계산 실패(statusLive — 오류일 때만)', '지킴 — 하던 일 실패'],
  ['I16', 'src/app/sim.ts', "el.removeAttribute('aria-live')", '-', 'I15 짝(alert 꼴)', '셈 밖'],
  ['I17', 'src/app/sim.ts', "el.setAttribute('aria-live', 'off')", 'off', '깎기 탭 진행·끝 글(231차 — 알림은 I19 한 번)', '지킴'],
  ['I18', 'src/app/sim.ts', "(el.getAttribute('role') === 'alert')", '-', 'I15 꼴을 바꿀지 견줌', '셈 밖'],
  ['I19', 'src/app/sim.ts', "class: 'sim-live', role: 'status', 'aria-live': 'polite'", 'polite', '깎기 계산 시작·끝 한 번(뒤 — 워커, 재생 따라가기는 0 — 197차) · 깎기 끄기', '지킴'],
  ['I20', 'src/app/measure-lock.ts', "class: 'measure-flash', role: 'status'", 'status', '측정 띠 위 경고(사용자 측정) · 시간(holdOpen)', '지킴'],
  ['I21', 'src/app/measure-lock.ts', "h('span', { 'aria-live': 'off' }, t)", 'off', '가상 커서가 켜진 동안 잠금 글 조각(두 번 읽지 않게)', '지킴'],
  // 유입 ④-1: 「주소로 열기」 상자의 받지 않는 주소 글(사용자가 「열기」를 누른 그때만)
  ['I22', 'src/app/url-dialog.ts', "class: 'ud-error', role: 'alert'", 'alert', '주소로 열기 실패(넣은 주소를 받지 않음 — 빈 값·깨진 주소·http 다른 사이트) · 주소를 고쳐 다시 열기·취소', '지킴 — 하던 일 실패(사용자가 누른 그때)'],
  // 575차: 견주기 탭 — 사용자가 고른 파일을 읽고 견주는 단계·결과(탭을 그릴 때 한 번)와 오가는 차이의 차례
  ['I23', 'src/app/compare-ui.ts', "role: this.error ? 'alert' : 'status'", 'alert', '견줄 파일 읽기 실패(사용자가 고른 그때)만 alert, 단계·결과는 status · 그만두기·견주기 끄기·다른 파일', '지킴 — 하던 일 실패'],
  ['I24', 'src/app/compare-ui.ts', "id: 'cmp-at', class: 'mono-dim', role: 'status'", 'status', '몇째 차이인지(이전·다음·목록을 누른 그때)', '지킴'],
  ['I25', 'src/app/compare-set.ts', "id: 'cmp-status', role: 'status'", 'status', '판·프로그램 여러 개 견주기의 몇째 짝·결과(578차 — 사용자가 파일을 고른 그때) · 그만두기·견주기 끄기', '지킴'],
  ['I26', 'src/app/compare-set.ts', "id: 'cmp-batch', role: 'status'", 'status', '짝마다 인쇄·CSV로 저장의 몇째 짝과 담을 짝의 수(588차 — 사용자가 누르거나 고른 그때) · 그만두기', '지킴'],
  ['I34', 'src/app/port-ui.ts', "class: 'reach-state', role: 'status'", 'status', '옮기기 점검의 답 한 줄(620차 — 사용자가 단추를 누르거나 컨트롤러 · 설정을 고른 그때: 훑는 중 · 달라지는 줄의 수)', '지킴'],
  ['I35', 'src/app/replace-ui.ts', "class: 're-say', role: 'status'", 'status', '찾아 바꾸기 상자의 답(621차 — 사용자가 글을 치고 멈춘 그때: 바뀔 줄의 수 · 뺀 것)', '지킴'],
  ['I36', 'src/app/kit-ui.ts', "class: 'reach-state', role: 'status'", 'status', '공구 수명의 답 한 줄(623차 — 사용자가 값을 고친 그때: 드는 공구 수)', '지킴'],
  ['I37', 'src/app/kit-ui.ts', "class: 'hint', role: 'status'", 'status', '필요한 길이를 재기 시작함(623차 — 사용자가 단추를 누른 그때 한 번, 몇 %인지는 aria-hidden) · 그만두기', '지킴'],
  ['I38', 'src/app/hole-ui.ts', "class: 'reach-state', role: 'status'", 'status', '구멍 점검의 답 한 줄(626차 — 사용자가 단추를 누르거나 값을 고친 그때: 자리와 확인할 것의 수)', '지킴'],
  ['I39', 'src/app/power-ui.ts', "class: 'hint', role: 'status'", 'status', '깎는 힘과 동력의 답 한 줄(634차 — 사용자가 상자를 열거나 값을 고치거나 앞 판을 고른 그때: 재는 중 · 한도를 넘는 줄의 수) · 닫기', '지킴'],
  ['I41', 'src/app/gauge-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '첫 제품의 치수를 찾는 중(636차 — 사용자가 상자를 열거나 적힌 길을 고른 그때 한 번) · 찾으면 비움', '지킴'],
  ['I43', 'src/app/finish-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '거칠기를 셈하는 중 · 넣은 값보다 거친 줄의 수(637차 — 사용자가 상자를 열거나 값을 넣은 그때 한 번)', '지킴'],
  ['I44', 'src/app/swap-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '두 공구로 깎아 보는 중(몇 %인지는 aria-hidden) · 쓸 수 있는 공구의 수(640차 — 사용자가 단추를 누른 그때 한 번씩) · 값을 고치면 비움', '지킴'],
  ['I47', 'src/app/check-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '끝까지 깎아 보는 중(몇 %인지는 aria-hidden) · 그만둠(643차 — 사용자가 단추를 누른 그때 한 번씩)', '지킴'],
  ['I48', 'src/app/join-ui.ts', "const el = h('p', { class: 'ce-note', role: 'status' })", 'status', '자리를 놓거나 건너가는 높이를 잴 때 모자란 것(644차 — 사용자가 단추를 누른 그때 한 번씩)', '지킴'],
  ['I46', 'src/app/buy-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '넣지 않은 값 · 셈하는 중(642차 — 값을 고친 뒤 한 번씩, 답이 나오면 비움)', '지킴'],
  ['I49', 'src/app/craft-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '깎을 것을 더하라는 말 · 짓는 중 · 넣은 치수대로 깎이는 것을 확인함(646차 — 사용자가 값을 고친 그때 한 번씩)', '지킴'],
  ['I51', 'src/app/craft-draw-ui.ts', "private readonly told = h('p', { class: 'hint', 'aria-live': 'polite' })", 'polite', '도면을 읽는 중 · 선을 잇는 중(648차 — 사용자가 도면을 고르거나 값을 고친 그때 한 번씩)', '지킴'],
  ['I52', 'src/app/craft-job-ui.ts', "private readonly told = h('div', { class: 'cr-job-told', 'aria-live': 'polite' })", 'polite', '일감을 저장하거나 열지 못한 까닭 · 연 일감의 이름(660차 — 사용자가 단추를 누른 그때 한 번씩)', '지킴'],
  ['I53', 'src/app/craft-sizes-ui.ts', "private readonly told = h('p', { class: 'hint', role: 'status' })", 'status', '규격마다 짓는 차례와 끝남 · 값이 바뀌어 지움 · 붙여 넣은 수(660차 — 사용자가 누르거나 값을 고친 그때)', '지킴'],
  ['I54', 'src/app/craft-solid-ui.ts', "private readonly told = h('p', { class: 'hint', 'aria-live': 'polite' })", 'polite', '모형을 읽는 중 · 재는 중(661차 — 사용자가 모형이나 위로 올 면을 고른 그때 한 번씩)', '지킴'],
  ['I50', 'src/app/craft-turn-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '깎을 것을 더하라는 말 · 짓는 중 · 단면이 넣은 치수와 같은 것을 확인함(647차 선반 — 사용자가 값을 고친 그때 한 번씩)', '지킴'],
  ['I45', 'src/app/rest-ui.ts', "const told = h('p', { class: 'hint', role: 'status' })", 'status', '남은 살을 찾는 중 · 지은 글을 확인하는 중(몇 %인지는 aria-hidden) · 살이 남은 자리의 수나 넣지 않은 값(641차 — 사용자가 단추를 누른 그때 한 번씩) · 값을 고치면 비움', '지킴'],
  ['I42', 'src/app/gauge-ui.ts', "const says = h('p', { class: 'hint', role: 'status' })", 'status', '붙여 넣은 표에서 읽은 줄의 수와 읽지 못한 줄(636차 — 사용자가 단추를 누른 그때)', '지킴'],
  ['I40', 'src/app/tour-ui.ts', "class: 'hint', role: 'status'", 'status', '빈 이동 줄이기의 진행 한 줄(635차 — 사용자가 짓기를 누른 그때: 짓는 중 · 닿는 데를 보는 중) · 답이 나오면 비움', '지킴'],
  ['I32', 'src/app/reach-ui.ts', "class: 'reach-state', role: 'status'", 'status', '기계의 이동 범위의 답 한 줄(618차 — 사용자가 단추를 누르거나 값을 고친 그때: 셈하는 중 · 넘는 줄의 수)', '지킴'],
  ['I28', 'src/app/panel-info.ts', "class: 'hint', role: 'status'", 'status', '작업 시트에 실을 깎는 양을 재기 시작함(607차 — 사용자가 인쇄를 누른 그때 한 번, 몇 %인지는 aria-hidden) · 그만두기', '지킴'],
  ['I27', 'src/app/shape-ui.ts', "role: alert ? 'alert' : 'status'", 'alert', '깎은 모양 견주기 실패(워커 오류·메모리)만 alert, 몇 %인지·판정은 status · 그만두기·다시 시도(590차 — 견주기를 시작한 그때)', '지킴 — 하던 일 실패'],
];
/** 알림 칸 꼴이 든 코드 줄 */
const LIVE_LINE = /aria-live|'alert'|role: 'status'/;
/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
const appFiles = (): string[] => readdirSync(join(ROOT, 'src/app')).filter((n) => n.endsWith('.ts')).sort().map((n) => `src/app/${n}`);

// ───────────────────────── 알림 칸 듣기(276차 꼴) ─────────────────────────
const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]';
const HIDDEN = '[hidden], [aria-hidden="true"], [inert]';
const quiet = (el: Element, region: Element): boolean => el.matches(HIDDEN) || (el !== region && el.getAttribute('aria-live') === 'off');
function heardText(n: Node, region: Element): string {
  if (!region.isConnected || !region.contains(n) || region.closest(HIDDEN)) return '';
  for (let el = n.parentElement; el && el !== region; el = el.parentElement) if (quiet(el, region)) return '';
  const walk = (m: Node): string => (m instanceof Element ? (quiet(m, region) ? '' : [...m.childNodes].map(walk).join('')) : m.nodeType === Node.TEXT_NODE ? (m.nodeValue ?? '') : '');
  return walk(n).trim();
}
interface Ear {
  name: string;
  region: Element;
  mo: MutationObserver;
  buf: MutationRecord[];
  heard: string[];
}
const ears: Ear[] = [];
function listen(): void {
  stopListening();
  for (const region of document.querySelectorAll(LIVE)) {
    if (region.parentElement?.closest(LIVE)) continue;
    const buf: MutationRecord[] = [];
    const mo = new MutationObserver((rs) => void buf.push(...rs));
    mo.observe(region, { childList: true, subtree: true, characterData: true });
    ears.push({ name: region.className || region.tagName.toLowerCase(), region, mo, buf, heard: [] });
  }
}
function stopListening(): void {
  for (const e of ears) e.mo.disconnect();
  ears.length = 0;
}
/** 한 걸음 뒤 칸마다 들린 글(있으면 하나) */
function hear(): void {
  for (const e of ears) {
    e.buf.push(...e.mo.takeRecords());
    const texts = e.buf
      .flatMap((r) => (r.type === 'characterData' ? [r.target] : [...r.addedNodes]))
      .map((n) => heardText(n, e.region))
      .filter(Boolean);
    e.buf.length = 0;
    if (texts.length) e.heard.push(texts.join(' | '));
  }
}
/** 들린 바뀜 수(칸마다 한 걸음에 하나까지)와 들린 칸·글 — 셈 뒤 비운다 */
function takeHeard(): { n: number; where: string[] } {
  const where = ears.filter((e) => e.heard.length).map((e) => `${e.name} ${e.heard.length}번(${e.heard.slice(0, 2).join(' / ')})`);
  const n = ears.reduce((s, e) => s + e.heard.length, 0);
  for (const e of ears) e.heard.length = 0;
  return { n, where };
}

// ───────────────────────── 손으로 돌리는 rAF·걸음 ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function frame(): void {
  const now = [...frames.values()];
  frames.clear();
  for (const cb of now) cb(performance.now());
}
async function step(ms = 16): Promise<void> {
  frame();
  await vi.advanceTimersByTimeAsync(ms);
  hear();
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 진짜 시계에서만) */
async function until(ok: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다린 조건이 마감 안에 맞지 않음');
    frame();
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ───────────────────────── 앱 ─────────────────────────
function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}
const canvas = (): HTMLCanvasElement | undefined => fake.FakeViewer.last?.canvas;
const named = (el: Element | null): string => (el ? `${el.localName}.${[...el.classList].join('.')}「${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}」` : 'null');
/** 해석을 붙잡고 연다 — 덮개가 뜬 동안 during(사용자가 하는 일)을 부르고 놓는다 */
async function slowOpen(app: NcViewerApp, name: string, during: () => void): Promise<boolean> {
  let release!: () => void;
  fake.state.hold = new Promise<void>((ok) => (release = ok));
  const opening = app.openBuffer(name, bytes(PROGRAM));
  await new Promise((r) => setTimeout(r, 0));
  during();
  fake.state.hold = null;
  release();
  const ok = await opening;
  await until(() => !document.querySelector('.busy:not([hidden])'));
  return ok;
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await loadPanelInfo();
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  frames.clear();
  localStorage.clear();
  fake.state.hold = null;
});
afterEach(() => {
  stopListening();
  vi.useRealTimers();
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  fake.state.hold = null;
});
afterAll(() => {
  // 파일 끝: 관찰자·가짜 시계·스텁을 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  stopListening();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  frames.clear();
  fake.state.hold = null;
});

describe('317차 끼어듦(WCAG 2.2.4 — AAA 판단 거리)', () => {
  it('(가)(다) 알림 자리 표: src/app 알림 칸 코드 줄이 모두 표에(급함·판정), assertive 0, alert는 실패 칸만 — 실제 앱의 알림 칸 aria-live·role도 표 급함과 같다(어긴 것 전체)', async () => {
    const bad: string[] = [];
    const found: string[] = [];
    for (const f of appFiles()) for (const l of codeLines(f)) if (LIVE_LINE.test(l)) found.push(`${f}: ${l.trim()}`);
    for (const s of found) {
      const rows = LIVE_SITES.filter(([, f, snip]) => s.startsWith(`${f}: `) && s.includes(snip));
      if (rows.length !== 1) bad.push(`표 밖(또는 겹친) 알림 줄 ${rows.length}: ${s}`);
      if (/assertive/.test(s)) bad.push(`assertive: ${s}`);
    }
    for (const [id, f, snip] of LIVE_SITES) if (!found.some((s) => s.startsWith(`${f}: `) && s.includes(snip))) bad.push(`${id} 사라진 줄: ${f}: ${snip}`);
    // alert는 하던 일이 실패한 칸만(판정 「지킴」 · 띄우는 것에 「실패」)
    for (const [id, , , u, what, verdict] of LIVE_SITES) if (u === 'alert' && !(/실패/.test(what) && verdict.startsWith('지킴'))) bad.push(`${id} alert인데 실패 칸이 아님: ${what}`);

    // 실제 앱: 문서를 열고 패널 코드 탭(찾기 셈·아래 띠·재생 칸)까지 — 붙은 알림 칸마다 표 급함과 같은지
    const { app, root } = makeApp();
    expect(await app.openBuffer('i317.nc', bytes(PROGRAM))).toBe(true);
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('code');
    window.opencadApp!.selectLine(3);
    toast('새 버전이 있습니다.', 'info', 60_000, { label: '새로 고침', run: () => {} });
    await until(() => !!root.querySelector('.find-count') && !!root.querySelector('.panel-foot:not([hidden])'));
    const WANT: Record<string, string> = {
      'start-error': '-/alert',
      'busy-stage': 'polite/status',
      'mb-text': 'polite/-',
      statusbar: 'polite/-',
      'app-live': 'polite/status',
      toasts: 'polite/-',
      'toast info': '-/status',
      'toast error': '-/alert',
      'panel-foot': 'polite/-',
      'play-state': 'off/-',
      'find-count': 'polite/-',
      'key-live': 'polite/status',
      'measure-flash': '-/status',
    };
    const seen: string[] = [];
    for (const el of document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"]')) {
      const live = el.getAttribute('aria-live') ?? '-';
      const role = el.getAttribute('role') ?? '-';
      // I21 잠금 글 조각(이름 없는 aria-live=off span)
      if (el.localName === 'span' && !el.className && live === 'off') continue;
      const key = Object.keys(WANT).find((k) => k.split(' ').every((c) => el.classList.contains(c)) && !(k === 'toasts' && el.classList.contains('toast')));
      if (!key) bad.push(`실제 앱: 표 밖 알림 칸 ${named(el)} ${live}/${role}`);
      else if (WANT[key] !== `${live}/${role}`) bad.push(`실제 앱: ${key} ${live}/${role}(표 ${WANT[key]})`);
      else seen.push(key);
    }
    for (const need of ['statusbar', 'app-live', 'toasts', 'toast info', 'panel-foot', 'play-state', 'find-count', 'start-error', 'busy-stage']) if (!seen.includes(need)) bad.push(`실제 앱: ${need} 칸을 보지 못함`);
    expect([found.length, bad], `알림 줄 ${found.length} · 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([LIVE_SITES.length, []]);
  });

  it('(나) 재생 중 말하기: ▶ 1초(패널 닫힘·코드 탭) 동안 들린 바뀜 0, 멈춘 뒤 0, 한 걸음·되감기는 누른 한 번에 칸마다 한 번까지(어긴 것 전체)', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('p317.nc', bytes(PROGRAM))).toBe(true);
    await until(() => !!(app as unknown as { mlock: unknown }).mlock);
    const api = window.opencadApp!;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const bad: string[] = [];
    const table: string[] = [];
    const note = (what: string, h: { n: number; where: string[] }, most: number): void => {
      table.push(`${what} ${h.n}`);
      if (h.n > most) bad.push(`${what}: 들린 바뀜 ${h.n}(기준 ${most}) — ${h.where.join(' · ')}`);
    };
    for (const panel of [false, true]) {
      const where = panel ? '패널 코드 탭' : '패널 닫힘(재생 띠)';
      app.togglePanel(panel);
      if (panel) api.setPanelTab('code');
      app.seek(null);
      await step();
      await step();
      listen();
      app.setSpeed(1);
      app.togglePlay();
      for (let i = 0; i < 60; i++) await step();
      note(`▶ 1초(${where})`, takeHeard(), 0);
      app.togglePlay();
      for (let i = 0; i < 3; i++) await step();
      note(`멈춤(${where})`, takeHeard(), 1);
      for (let i = 0; i < 30; i++) await step();
      note(`멈춘 뒤 0.5초(${where})`, takeHeard(), 0);
      // 한 걸음 다섯 번(누른 한 번마다 — 사용자 동작): 칸마다 한 번까지
      for (let k = 0; k < 5; k++) {
        app.stepMove(1);
        for (let i = 0; i < 3; i++) await step();
        const h = takeHeard();
        if (k === 0) table.push(`한 걸음(${where}) ${h.n}`);
        if (h.n > ears.length || h.where.some((w) => !/ 1번\(/.test(w))) bad.push(`한 걸음 ${k + 1}(${where}): ${h.where.join(' · ')}`);
      }
      // 되감기(처음으로)
      app.seek(0);
      for (let i = 0; i < 3; i++) await step();
      const back = takeHeard();
      table.push(`되감기(${where}) ${back.n}`);
      if (back.where.some((w) => !/ 1번\(/.test(w))) bad.push(`되감기(${where}): ${back.where.join(' · ')}`);
      app.seek(null);
      await step();
    }
    console.info(`317차: 재생 중 말하기 — ${table.join(' · ')}`);
    expect(bad, `재생 중 말하기 어긴 것 ${bad.length}건(${table.join(' · ')}):\n${bad.join('\n')}`).toEqual([]);
  });

  it('(라) 뒤에서 끝난 파일 읽기는 읽는 동안 사용자가 옮긴 초점(설정 메뉴)을 빼앗지 않고, 옮기지 않았으면 전처럼 3D 보기 — 새 판 알림도 초점을 옮기지 않는다(어긴 것 전체)', async () => {
    const { app, root } = makeApp();
    const openBtn = root.querySelector<HTMLButtonElement>('.title-actions > button')!;
    const theme = root.querySelector<HTMLButtonElement>('.theme-btn')!;
    const bad: string[] = [];
    // ① 열기 단추에 둔 채(옮기지 않음) → 읽기가 끝나면 3D 보기(전과 같음)
    openBtn.focus();
    expect(await slowOpen(app, 'a317.nc', () => {})).toBe(true);
    if (document.activeElement !== canvas()) bad.push(`① 열기 단추에 둔 채: 끝난 뒤 초점 ${named(document.activeElement)}(3D 보기여야)`);
    // ② 읽는 동안 설정 메뉴를 열어 항목에 → 읽기가 끝나도 그 항목·메뉴 그대로
    openBtn.focus();
    let doing: Element | null = null;
    expect(
      await slowOpen(app, 'b317.nc', () => {
        theme.click();
        doing = document.activeElement;
      }),
    ).toBe(true);
    if (!(doing as Element | null)?.matches('[role^="menuitem"]')) bad.push(`② 읽는 동안 메뉴 항목에 초점이 가지 않음(${named(doing)}) — 시험 가정`);
    else if (document.activeElement !== doing || theme.getAttribute('aria-expanded') !== 'true') bad.push(`② 읽는 동안 연 설정 메뉴: 끝난 뒤 초점 ${named(document.activeElement)} · 메뉴 ${theme.getAttribute('aria-expanded') === 'true' ? '열림' : '닫힘'}(그 항목·열림이어야 — 파일 읽기 끝이 빼앗음)`);
    // ③ 새 판 알림(뒤 — 서비스 워커): 메뉴 항목 초점·메뉴 그대로, 알림은 안내(status)
    const before = document.activeElement;
    toast('새 버전이 있습니다.', 'info', 60_000, { label: '새로 고침', run: () => {} });
    const fresh = [...document.querySelectorAll('.toasts > .toast')].pop();
    if (document.activeElement !== before) bad.push(`③ 새 판 알림: 초점이 ${named(document.activeElement)}로 옮김`);
    if (fresh?.getAttribute('role') !== 'status') bad.push(`③ 새 판 알림 role ${fresh?.getAttribute('role')}(status여야 — 급하지 않은 안내)`);
    // ④ 초점이 없는 채(쪽을 연 주소·연결 프로그램 꼴) → 3D 보기
    theme.click();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(await slowOpen(app, 'c317.nc', () => {})).toBe(true);
    if (document.activeElement !== canvas()) bad.push(`④ 초점 없이 연 파일: 끝난 뒤 초점 ${named(document.activeElement)}(3D 보기여야)`);
    expect(bad, `스스로 옮기는 초점 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (B) 산출물 올리기 ─────────────────────────
/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — standalone298 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses):)/).slice(1);

describe('317차 (B) 산출물 올리기 — 워크플로 글', () => {
  it('upload-artifact 단계마다 [워크플로·작업·이름·조건·보관 일수]가 표와 같고 받아 쓰는 곳(download-artifact) 0 — 받아 쓰는 곳이 없으니 성공 때도 올리는 것은 보관 7일(저장소 기본 90일 대신)', () => {
    const UPLOADS = [
      ['mobile-validation.yml', 'validate-mobile', 'mobile-validation', 'always()', 7],
      ['mobile-validation.yml', 'browser-check', 'content-history', '성공', 7],
      ['mobile-validation.yml', 'browser-check', 'browser-check-failure', 'failure()', 7],
    ];
    const got: (string | number | null)[][] = [];
    const bad: string[] = [];
    for (const f of readdirSync(join(ROOT, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n)).sort()) {
      const y = read(`.github/workflows/${f}`);
      if (/download-artifact/.test(y.replace(/^\s*#.*$/gm, ''))) bad.push(`${f}: download-artifact — 받아 쓰는 곳이 생겼다(표의 보관 기간 판단을 다시)`);
      for (const [job, body] of Object.entries(jobsOf(y)))
        for (const s of stepsOf(body).filter((x) => /uses: actions\/upload-artifact@/.test(x))) {
          const days = /^\s+retention-days: (\d+)\s*$/m.exec(s)?.[1];
          got.push([f, job, /^\s+name: ([\w-]+)\s*$/m.exec(s)?.[1] ?? '?', /^\s+if: (.+?)\s*$/m.exec(s)?.[1] ?? '성공', days ? Number(days) : null]);
        }
    }
    for (const g of got) if (g[3] !== 'failure()' && (g[4] === null || (g[4] as number) > 7)) bad.push(`${g.slice(0, 3).join(' ')}: 성공 때도 올리는데 보관 ${g[4] ?? '저장소 기본(90일)'}`);
    expect([got, bad], `산출물 올리기 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([UPLOADS, []]);
  });
});
