// @vitest-environment jsdom
/**
 * 327차 (A) 겹친 비동기 일 견딤 감사(경쟁 상태 — WCAG 3.2.1·3.2.2 뜻밖의 맥락 바뀜과 맞물림): 사용자가 한 일이 끝나기 전에 다음 일을 하면
 * 늦게 끝난 앞 일이 뒤 일의 결과를 덮거나, 닫은 판·끈 기능이 다시 열리거나, 두 번 일하거나, 앞 문서의 결과·오류가 뒤 문서에 섞이지 않는지 실제 앱(jsdom)에서 차례를 뒤집어 본다.
 * 감사 표는 .runtime/r327/overlap-table.md와 같은 번호. NC에는 「문서 닫기」가 없어 시작 화면으로 돌아가는 길은 읽기 취소(Esc·덮개 「취소」 — cancelLoad)로 셈(②).
 * - ① 파일 A 열기(해석 중) → B 열기 → 끝나는 차례 둘(B 먼저·A 먼저): 화면·제목·최근 문서는 B(loadSeq·openTurn — 239·245차), 주소는 열기로 바뀌지 않음
 * - ② A 열기 → 취소 → 끝낸 워커의 늦은 결과·오류: 시작 화면 그대로(client.ts 요청 id·this.worker !== w — 240차)
 * - ③ 늦게 받는 판(깎기 탭 조각 — 처음 받기를 붙잡음): 탭 열기·「소재 깎기」 켜고 다시 눌러 끔·판 닫기 → 조각 옴: 판은 닫힌 채·깎기 꺼짐·초점 그대로
 * - ④ 언어를 둘 빠르게(앞 영어 사전이 늦게 옴): 마지막 일본어로 남음(<html lang>·글·메뉴 표시 — 245차 차례, 메뉴 단추는 고르는 동안 꺼짐)
 * - ⑤ 오래 걸리는 일 단추(PNG 저장 — 그림을 붙잡음) 빠르게 두 번: 그림·내려받기·알림 한 번(244·282차 pngBusy·oneShot)
 * - ⑥ 앞 문서 깎기 워커의 늦은 답(옛 차례 gen): 버림(239차) — 뒤 문서 계산은 그대로
 * - ⑦ 늦게 온 앞 일의 실패: 앞 열기의 해석 오류 답(버림 — 지킴), 끈 깎기 워커의 늦은 error·messageerror(고침 — sim.ts onerror가 새 워커가 있을 때만 버려
 *   끈 뒤·새 워커가 서지 않은 뒤에는 「시뮬레이션을 계산하지 못했습니다」 알림이 떴다 → client.ts 꼴 `if (this.worker !== w) return;`)
 * - (가) 정적 표: src/app의 기다림 줄(await import(·await this.·fetch(·postMessage(·onmessage·.then( — 주석 줄 뺌) 파일별 수와 막는 꼴 글의 수 — 새 기다림·막는 꼴이 표 밖으로 생기면 실패.
 * 뷰어 코어(WebGL)는 가짜, 해석·깎기 워커는 받은 요청을 적는 가짜 Worker(응답은 시험이 parseForView로 — worker-errors240 꼴). 기다림은 마감 시간 안 조건으로(ci-guard 13번).
 * 앱이 기다리지 않고 받는 조각은 beforeAll에서 미리 받는다(ci-guard 5번) — 깎기 조각만 ③이 처음 받기를 붙잡으려고 미리 받지 않는다(③이 그 조각을 끝까지 기다림).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => {
  const c = {
    /** 깎기 조각(sim.ts) 처음 받기를 붙잡는 문 — 그 받기가 붙잡혔으면 held */
    simGate: null as Promise<void> | null,
    simHeld: false,
    /** 언어 → 그 사전 조각 받기를 붙잡는 문, 끝난 차례 */
    hold: new Map<string, Promise<void>>(),
    ended: [] as string[],
    async locale(lang: string, orig: () => Promise<unknown>): Promise<unknown> {
      const g = c.hold.get(lang);
      if (g) await g;
      try {
        return await orig();
      } finally {
        c.ended.push(lang);
      }
    },
  };
  return c;
});

const fake = vi.hoisted(() => {
  /** PNG 그림 만들기(코어 toBlob)를 붙잡는 문과 부른 수 */
  const png = { blob: null as Promise<Blob> | null, calls: 0 };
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
    toBlob(): Promise<Blob> {
      png.calls++;
      return png.blob ?? Promise.resolve(new Blob(['png']));
    }
  }
  return { FakeViewer, png };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/sim', async (importOriginal) => {
  const g = ctl.simGate;
  ctl.simHeld = !!g;
  if (g) await g;
  return importOriginal();
});
vi.mock('../../site/locales/en.json', (importOriginal) => ctl.locale('en', importOriginal));
vi.mock('../../site/locales/ja.json', (importOriginal) => ctl.locale('ja', importOriginal));

import { translate } from '../../site/i18n-core.mjs';
import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기를 켠 앱의 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROG_A = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const PROG_B = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-2 F200\nG1 X40 Y0\nG1 X40 Y30\nG0 Z5\nM30\n';
const SAMPLE = ncSampleProgram();
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const file = (name: string, text: string): File => new NodeFile([text], name) as unknown as File;
/** 이미 있는 원문(sim.ts onerror의 글 — worker-errors240과 같음) */
const SIM_LOST = '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름, worker-errors240 꼴) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  gen?: number;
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
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const parseWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse');
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
const parsePosted = (): Posted[] => parseWorkers().flatMap((w) => w.posted);
/** 해석 워커처럼 그 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker, req: Posted): void {
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
const reqOf = (w: FakeWorker, name: string): Posted => w.posted.find((m) => m.name === name)!;
/** 파일을 열고 해석 워커가 바로 답한다 */
function openDoc(app: NcViewerApp, name: string, text = PROG_A): Promise<boolean> {
  const p = app.openBuffer(name, bytes(text));
  const w = parseWorkers().at(-1)!;
  reply(w, w.posted.at(-1)!);
  return p;
}
const crash = (message = ''): ErrorEvent => new ErrorEvent('error', { message, cancelable: true });
const lost = (): Event => new Event('messageerror', { cancelable: true });

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 시계 한 차례(처리 안 된 거부는 다음 시계 차례에 알려진다) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const errorToasts = (): Element[] => [...document.querySelectorAll('.toasts > .toast.error')];
const toastsWith = (text: string): number => [...document.querySelectorAll('.toasts > .toast')].filter((t) => t.textContent?.includes(text)).length;
const shows = (text: string): boolean => !!document.body.textContent?.includes(text);
const recentNames = (): (string | null)[] => [...document.querySelectorAll('.recent-list .recent-name')].map((e) => e.textContent);

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

const urlApi = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void };
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 깎기 조각은 ③이 처음 받기를 붙잡는다)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
  // PNG 저장의 임시 주소(jsdom에 없음)
  urlApi.createObjectURL = () => 'blob:race327';
  urlApi.revokeObjectURL = () => {};
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  delete urlApi.createObjectURL;
  delete urlApi.revokeObjectURL;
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
  // 프레임은 돌리지 않는다(이 시험이 보는 길은 프레임 없이 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  FakeWorker.made = [];
  fake.png.blob = null;
  fake.png.calls = 0;
  ctl.hold.clear();
  ctl.ended.length = 0;
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

// ───────────────────────── (가) 정적 표 ─────────────────────────
/** src/app 파일별 기다림 줄 수(주석 줄 뺌) — .runtime/r327/overlap-table.md 1A */
// 364차: 탭 복귀 최근 문서 다시 읽기(app.ts reloadRecent 읽기·다시 그리기 둘 39 → 41, recent.ts list가 tryList를 부름 11 → 12 — tests/app/recenttabs364)
// G코드 사전 「재생」(?demo=): openDemo의 예제 조각 받기·시작 주소의 openDemo 기다림 둘 41 → 43(막는 꼴은 아래 GUARDS — openSample과 같은 꼴)
// 유입 ④-1(파일 주소로 열기): 다른 사이트 확인 창 조각 받기(openStartUrl — 받는 사이·묻는 사이 다른 열기면 버림 — GUARDS moved)·「주소로 열기」 조각 받기 then(addressOpen)·
// 링크 복사 클립보드 then 둘(결과는 알림뿐 — 문서를 바꾸지 않음) 43 → 47
// 유입 ④-2: 공유용 HTML 조각 받기 then(shareBusy — 만드는 사이 다른 파일을 열었으면 share-file.ts가 떠난 문서의 파일·알림을 버림) 47 → 48
// 유입 ⑤: 위챗 알림 띠 모듈 받기 then(띠는 시작 화면 카드 맨 위 — 문서·열기 차례와 상관없음, 닫았으면 다시 띄우지 않음 — weChatShown) 48 → 49
// 491차: 최근 문서 넣기가 저장 공간 부족으로 거절되면 가장 오래된 것을 지우고 다시 넣음(add 안 목록 읽기·지우기 둘 — 한 넣기 안 차례 일, 다른 탭과는 252차 꼴 그대로 넣은 뒤 다시 읽음) recent.ts 12 → 14 — tests/app/recentquota491
// 574차: 표 CSV·STL 내보내기 조각 받기 then(doc-late.ts withExport — 누를 때의 문서·그물을 잡아 그 파일로 저장할 뿐 화면·문서를 바꾸지 않음) doc-late.ts 0 → 1
// 575차: 견주기 조각 받기 then(panel-info.ts — 받는 사이 다른 문서를 열었으면 compare-ui.ts startCompare가 버림)·견줄 파일을 읽는 단계 이음(client.open 뒤 alive로 견줌 — GUARDS)
// 577차: 견주는 일을 갈래(경로·판재)로 나눠 부름(compare-ui.ts work — 갈래도 쉴 때마다 alive로 견줌) 1 → 2, 작업 시트 조각 받기 then(panel-info.ts — 그림을 뜨는 사이 다른 문서면 sheet.ts가 버림) 1 → 2
// 578차: 견줄 파일이 여럿이라 하나씩 읽음(compare-ui.ts — 「await this.」 꼴이 아니게 됨, 읽을 때마다 alive로 견줌) 2 → 1. 판 여러 장(compare-panel.ts)은 아래 막는 꼴로
// 580차: 판 여러 장의 화면을 compare-set.ts로 옮기고 폴더의 파일을 프로그램마다 가름(두 묶음을 차례로 — 파일마다 alive로 견줌) 0 → 2
// 583차: 놓은 폴더 열기 조각 받기 then(app.ts 49 → 50 — 놓은 때의 차례를 넘겨 folder.ts가 견줌)·부르는 관계를 읽을 조각(folder.ts 1 — 읽은 뒤 alive)
// 588차: 한꺼번에 인쇄·저장 조각 받기(compare-set.ts gather 2 → 3 — 받은 뒤와 짝마다 alive로 견줌)·견준 결과를 화면 없이도 매기는 judge를 나눔(compare-ui.ts 1 → 2 — start는 받은 뒤 alive, settle은 부른 쪽이 견줌)
// 589차: 짝이 없는 파일을 하나씩 읽음(compare-set.ts stray 3 → 4 — 파일마다, 읽고 난 뒤에도 alive로 견줌)
// 590차: 깎은 모양 견주기(shape-ui.ts begin과 준비 앞의 쉼 — 깨어난 뒤 run, 워커의 답은 지금 워커인지 견줌 — GUARDS)
// 591차: 목표 모양 조각 받기 then(panel-info.ts 2 → 3 — 받는 사이 다른 문서를 열었으면 compare-frame.ts begin이 버림). 목표 모양의 start(target-ui.ts)는 begin을 부르기만 해 깨어난 뒤 할 일이 없다
// 595차: 놓은 목표 모양 파일(app.ts 50 → 51 — 정보 탭 조각을 받은 뒤 startTarget. 받는 사이 다른 문서를 열었으면 패널도 열지 않음 — GUARDS 「this.doc !== d」 3 → 4)
// 596차: 595차의 조각 받기 then을 notices.ts로(app.ts 51 → 50, notices.ts 1 — 막는 꼴도 함께). 프로그램과 함께 놓은 목표 모양(app.ts openGoals 50 → 51 — openFiles가 참이면 그 프로그램을 막 연 때이고 그 뒤로는 쉼이 없어 this.doc이 그 문서다. 버린 열기는 거짓이라 끝냄). 이 파일을 나눠 읽는 일(target-ui.ts 1 → 2 — 읽은 뒤 open의 alive로 견줌)과 뒤집은 자리인지 더 깎아 보는 셈(2 → 3 — 답은 shape-ui.ts와 같은 워커 듣개라 떠난 셈의 답은 버림)
// 597차: 더한 물림들을 차례로 읽는 일(target-ui.ts load — 파일과 다음 프로그램의 기다림 줄 3 → 4. 읽는 사이 물림을 바꾸거나 떠나면 alive가 거짓이라 버림 — GUARDS)
// 601차: 물림이 바뀐 자리를 찾는 셈(target-ui.ts step 4 → 5 — 답은 shape-ui.ts와 같은 워커 듣개라 떠난 셈의 답은 버리고, 새로 셈하는 길은 모두 drop을 지나 찾던 것을 버린다)
// 604차: 목표 모양과 견주는 워커에 맡기는 길을 shape-ui.ts post로 모음(target-ui.ts 5 → 2, shape-ui.ts 3 → 4 — 그만두라는 말 하나가 늘었다). 답을 받은 뒤에도 워커를 두므로 떠난 셈의 답은 맡긴 수로 가려 흘려보낸다(GUARDS stale)
// 613차: 고정구에 닿는지 셈하기와 파일 읽기(fixture-ui.ts 6 — 저마다의 워커. 새로 셈하면 앞 워커를 끝내고 job을 견줘 버리고, 파일을 읽는 사이 다른 문서나 면으로 옮기면 읽은 것을 버림 — GUARDS)
// 614차: 한 번 따로 보는 셈(fixture-ui.ts report 6 → 9 · turn-ui.ts 7 — 저마다의 워커. 셈하는 사이 놓은 것 · 소재 · 공구를 고치면 견줘 다시 하고, 다른 문서면 버림),
// 시트와 CSV에 싣는 닿은 줄(sim.ts 6 → 13 — 저장은 하나씩, 문서가 바뀌면 신호로 그만둠) — GUARDS
// 615차: 줄 고치기 — 읽기는 번호(turn)로, 견주기는 상자의 신호와 문서로 늦은 답을 버린다. doc-late.ts 조각 받기(문서를 잡아 두고 startEdit이 다시 봄), sim.ts 닿은 줄을 세는 기다림 셋(신호)
// 616차: 다시 시작 — 지은 파일 읽기와 닿은 줄 세기는 상자의 신호와 문서로 늦은 답을 버린다. doc-late.ts 조각 받기(그때의 문서로 startRestart가 다시 봄)
// 618차: 기계의 이동 범위 — 조각 받기 then(panel-info.ts 3 → 4, 켠 문서의 묶음이 화면에서 떨어졌으면 그리지 않음), 해석을 기다림(reach-ui.ts — 값의 열쇠와 해석이 그대로일 때만 답을 쓴다)
// 620차: 옮기기 점검 — 조각 받기 then(panel-info.ts 4 → 5, 누른 문서가 바뀌었으면 compare-frame.ts begin이 켜지 않음), 글 훑기와 읽기를 기다림(port-ui.ts — 새로 부르면 앞의 것은 번호가 달라 답을 쓰지 않음)
// 619차: 기계 · 기준 파일 읽기(book-ui.ts 1 — 읽는 사이에 바뀐 묶음 위에 더하고, 묶음이 화면에서 떨어졌으면 그리지 않음)
// 621차: 찾아 바꾸기 — 줄을 나눠 훑고 나눠 얹음(replace-ui.ts 둘: 새로 치거나 상자를 닫으면 번호가 달라 답을 쓰지 않고, 그 사이 글이 바뀌었으면 얹지 않음). 옮기기 점검에서 고치기를 켜는 것을 기다림(edit-ui.ts — 문서가 바뀌었으면 열지 않음)
// 622차: 옮긴 길로 시간 재기 — doc-late.ts 셋(조각 받기 하나, 받은 뒤에는 그때 열린 문서일 때만 잼, 화면 밖의 것은 준 해석 결과만 고침), 견준 파일을 다시 재는 것(compare-ui.ts — 그 사이 다른 파일을 견주면 그리지 않음)
// 623차: 공구 준비표 — 조각 받기 then(panel-info.ts 5 → 6, 묶음이 화면에서 떨어졌으면 그리지 않음), 더한 프로그램을 하나씩 읽음과 길이 재기(kit-ui.ts 2 — 읽은 것은 그 문서의 목록에 더하고 지금 묶음을 그린다. 재는 사이 문서나 해석이 바뀌면 say가 그만두게 한다)
// 624차: 준비표의 더한 프로그램까지 재기 — kit-ui.ts 2 → 0(then 없이 차례로 기다림. 신호가 끊기면 앞에 잰 것만 남긴다), 옮기고 돌리기 — 조각 받기 then(doc-late.ts 6 → 7, 그때의 문서로 startPlace가 다시 봄),
// 공구를 부르는 줄 찾기(place-ui.ts 1 — 상자를 닫으면 버림. 짓고 다시 읽는 것은 신호와 문서로 늦은 답을 버린다)
// 625차: 합치기 조각 받기 then(place-ui.ts 1 → 2 — 받는 사이 다른 문서를 열었으면 열지 않음). 합치기의 짓기는 then 없이 차례로 기다리며 신호와 문서로 늦은 답을 버리고, 파일 더하기는 상자가 닫혔으면 버린다
// 626차: 구멍 점검 — 조각 받기 then(panel-info.ts 6 → 7, 묶음이 화면에서 떨어졌으면 그리지 않음), 구멍을 모으는 then(hole-ui.ts 1 — 값을 고치면 앞의 것을 끊고, 끊겼거나 다시 읽은 문서면 버림). 줄 번호 — 조각 받기 then(doc-late.ts 7 → 8, 그때의 문서로), 짓기는 신호와 문서로 늦은 답을 버림
// 628차: 합치기 조각 받기 then을 옮김(place-ui.ts 2 → 1 · doc-late.ts 9 → 10 — 펼치기 상자에서도 여는 길이라 하나로. 받은 뒤 그때의 문서로 연다)
// 632차: 이송 고치기 조각 받기 then(doc-late.ts 10 → 11, 누를 때의 문서로 열고 상자가 문서가 바뀌었는지 다시 봄)
// 634차: 깎는 힘과 동력 조각 받기 then(doc-late.ts 11 → 12, 누를 때의 문서로), 시트에 싣는 동력의 기다림 넷(sim.ts 16 → 20 — 신호로 그만두고, 그 사이 소재나 공구를 바꿨으면 known을 다시 봄)
// 635차: 빈 이동 줄이기 조각 받기 then(doc-late.ts 12 → 13, 누를 때의 문서로), 곁에서 깎아 닿은 데를 보는 기다림 둘(sim.ts 20 → 22 — 화면의 것이 아닌 곁의 것이고 신호로 그만둠), 여러 면의 무는 양은 면마다 차례로 기다림(sim.ts, 같은 신호)
// 636차: 첫 제품 상자 조각 받기 then(doc-late.ts 13 → 14, 누를 때의 문서로), 끝까지 깎은 옆 모습의 기다림(sim.ts 22 → 23 · turn-ui.ts 안은 신호로 그만두고 문서가 바뀌면 버림). gauge-ui.ts는 신호와 문서로 늦은 답을 버림
// 637차: 거칠기 상자 조각 받기 then(doc-late.ts 14 → 15, 누를 때의 문서로). finish-ui.ts는 신호와 문서로 늦은 답을 버림
// 638차: 부모가 넘긴 파일 열기를 기다려 답함(app.ts 51 → 52, openTurn으로 뒤 열기를 가림), 걸 차례 상자 조각 받기 then(kit-ui.ts, 누를 때의 문서로) · 인쇄 조각 받기 then(queue-ui.ts, 그 답이 그대로일 때만)
// 639차: 견적 상자 조각 받기 then(kit-ui.ts 1 → 2, 누를 때의 문서로) · 인쇄 조각 받기 then(cost-ui.ts, 그 답이 그대로일 때만) · 엑셀 쓰기 조각 받기 then(export-data.ts, 누를 때의 표로)
// 640차: 공구 바꿔 보기 조각 받기 then(kit-ui.ts 2 → 3, 누를 때의 문서로) · 그 상자의 기다림(swap-ui.ts 5 — 깎기 조각 둘 · 견주기 · 짓기 · 인쇄 조각. 신호와 문서로 늦은 답을 버리고, 값을 고치면 앞의 것을 끊음), 비중과 단가 파일 읽기 then(cost-ui.ts 1 → 2, 상자를 닫았으면 버리고 읽는 사이에 바뀐 값 위에 더함)
// 641차: 남은 살 깎기 조각 받기 then(kit-ui.ts 3 → 4, 누를 때의 문서로) · 그 상자의 기다림(rest-ui.ts 5 — 깎기 조각 둘 · 찾기와 확인 · 인쇄 조각. 신호와 문서로 늦은 답을 버리고, 값을 고치면 앞의 것을 끊음)
// 642차: 소재 고르기 조각 받기 then(kit-ui.ts 4 → 5) · 그 상자(buy-ui.ts 2 — 셈의 답은 차례가 마지막일 때만, 인쇄 조각은 그 답이 그대로일 때만) · 한 파일로 잇기(rest-ui.ts)
// 643차: 돌리기 전 확인 — 조각 받기 then(panel-info.ts 7 → 8, 받은 뒤 그 문서일 때만 연다) · 그 상자(check-ui.ts 2 — 깎기 조각과 인쇄 조각, 연 때의 문서일 때만). 갈래마다의 셈은 alive와 그 해석이 그대로일 때만 답을 둔다. sim.ts 23 → 26: 한 번에 보기(precheck)가 facts · contacts를 차례로 기다림(값이 바뀌면 facts가 다시 잼).
// 섞어 자르기의 셈(buy-ui.ts 2 → 3 — 차례가 마지막일 때만)
// 645차: 자리마다의 원점 — 조각 받기 then(panel-info.ts 8 → 9, 묶음이 화면에서 떨어졌으면 그리지 않음)
// 646차: 조각을 받아 여는 자리 하나로(dom.ts openLate) — 폴더 · 주소로 열기 · 공유용 HTML · 단축키 창이 거기로 옮기고, 예제 열기와 사전 예제를 한 길로(app.ts 52 → 46), 가공 짓기 상자의 기다림은 신호로 늦은 답을 버리고 값을 고치면 앞의 것을 끊음
// 650차: 지은 글을 새 문서로 연 뒤(craft-ui.ts 1 — 지금 문서에만 도면의 윤곽을 적음)
// 660차: 일감의 도면을 읽고 여는 기다림(craft-job-ui.ts 1 — 읽는 동안 상자를 닫거나 다른 일감을 고르면 차례의 번호로 버린다. 도면을 먼저 읽고, 상자의 값은 그 뒤에 한 번에 바꾼다)
// 661차: 3D 모형(craft-solid-ui.ts — 읽기 · 재기 · 길 · 견주기. 새 요청을 보내면 앞의 것은 null로 끝나고, 늦게 온 답은 요청의 번호가 달라 버린다. 읽고 재는 답은 그 파일이 아직 연 것일 때만 쓴다)
// 662차: 다듬는 길도 같은 워커에 차례로 묻는다(craft-solid-ui.ts 8 → 9 — 새 요청을 보내면 앞의 것은 null로 끝나고, 상자가 다시 지으면 그친다)
const SITES: Record<string, number> = { 'craft-job-ui.ts': 1, 'craft-solid-ui.ts': 9, 'craft-ui.ts': 1, 'dom.ts': 1, 'check-ui.ts': 2, 'buy-ui.ts': 3, 'rest-ui.ts': 5, 'kit-ui.ts': 5, 'swap-ui.ts': 5, 'queue-ui.ts': 1, 'cost-ui.ts': 2, 'export-data.ts': 1, 'hole-ui.ts': 1, 'place-ui.ts': 1, 'book-ui.ts': 1, 'edit-ui.ts': 2, 'replace-ui.ts': 2, 'turn-ui.ts': 7, 'fixture-ui.ts': 9, 'target-ui.ts': 2, 'folder.ts': 1, 'shape-ui.ts': 4, 'compare-set.ts': 4, 'doc-late.ts': 15, 'compare-ui.ts': 3, 'panel-info.ts': 9, 'app.ts': 46, 'notices.ts': 1, 'recent.ts': 14, 'panel.ts': 3, 'core.ts': 3, 'client.ts': 3, 'sim.ts': 26, 'i18n.ts': 1 };
const WAIT = /await import\(|await this\.|fetch\(|postMessage\(|onmessage|\.then\(/;
/** 막는 꼴 글과 그 수(파일 · 글 · 수) */
const GUARDS: [string, string, number][] = [
  // 472차: 버린 열기의 실패도 알리지 않는다 — openFile 이진 막음·읽기 실패, openSample 예제 조각 받기 실패 앞 견줌 셋 11 → 14, 9 → 12
  // G코드 사전 「재생」 openDemo: openSample과 같은 받기 실패 앞·받은 뒤 견줌 둘 14 → 16, 12 → 14(받는 사이 다른 열기·Esc면 예제를 열지 않고 실패도 알리지 않음)
  // 유입 ④-1: openStartUrl의 moved(확인 창 조각을 받는 사이·묻는 사이 다른 열기·Esc면 받지 않음) 16 → 17, 14 → 15
  // 646차: 예제 열기와 사전 예제를 한 길로(두 번씩 견주던 것을 late() 하나로) 17 → 14 · 15 → 12
  ['app.ts', 'seq !== this.loadSeq', 14],
  // 577차: 뒤에 온 다시 읽기에 밀려난 다시 읽기는 탭을 다시 그리지 않음 7 → 8
  ['app.ts', 'seq === this.loadSeq', 8],
  ['app.ts', 'turn !== this.openTurn', 12],
  // 364차: 탭 복귀 다시 읽기(reloadRecent)도 그사이 그린 목록이 있으면 버린다 1 → 2
  ['app.ts', 'seq !== this.recentSeq', 2],
  // 350차: PNG 저장도 그림을 기다린 뒤 떠난 문서면 버린다(성공·실패 길 둘 — 다시 읽기 하나와 셋)
  ['app.ts', 'this.doc !== d', 3],
  ['notices.ts', 'host.doc !== d', 1],
  // 335차: openBuffer도 앞 주소 받기를 끊는다(덮개 밖 다른 파일 열기 — cancelLoad와 둘)
  ['app.ts', 'this.fetchAbort?.abort()', 2],
  ['app.ts', 'this.pngBusy) return', 1],
  ['app.ts', 'if (this.keysHelp) return;', 1],
  // 유입 ④-1: 「주소로 열기」 상자를 받는 중·열린 동안 다시 열지 않음(단축키 창 keysHelp 꼴)
  ['app.ts', 'if (this.addressOpen) return;', 1],
  // 유입 ④-2: 공유용 HTML을 만드는 동안 다시 만들지 않음(PNG 저장 pngBusy 꼴)·만든 뒤 문서가 그대로인지(still)
  ['app.ts', '|| this.shareBusy) return;', 1],
  ['app.ts', '() => this.doc === d', 1],
  ['app.ts', 'this.simLoad === p', 1],
  ['i18n.ts', 'if (mine === turn) failed(next);', 1],
  ['i18n.ts', 'if (mine !== turn) return;', 1],
  ['core.ts', 'if (pending === p) pending = null;', 1],
  ['panel.ts', 'if (this.loads.get(load)) return;', 1],
  // 575차: 견줄 파일을 읽거나 견주는 사이 끄거나 다시 시작하거나 다른 문서를 열면 결과를 버린다
  // 577차: 갈래(work)로 옮긴 견줌은 같은 alive(run)를 받아 null로 끝냄 4 → 3
  ['compare-ui.ts', 'if (!this.alive(run)) return', 3],
  // 590차: 깎은 모양을 견주는 사이 끄거나 다시 시작하거나 다른 문서를 열면(drop이 run을 올리고 워커를 끝냄) 늦은 답과 실패를 버린다
  ['shape-ui.ts', 'if (run !== this.run) return;', 1],
  // 601차: 워커가 멈춘 것도 같은 꼴로 가른다(이미 견준 답을 붙들고 있으면 그것을 보인다) — 1 → 2
  ['shape-ui.ts', 'if (this.worker !== w) return;', 2],
  // 604차: 워커를 둔 채 새로 셈하면 앞에 맡긴 것의 답을 끝을 알리는 것까지 버린다
  ['shape-ui.ts', 'if (this.stale) {', 1],
  ['shape-ui.ts', 'if (run === this.run) this.fail(e);', 1],
  // 578차: 판 여러 장을 견주는 사이 그만두거나 다른 문서를 열면 남은 파일을 읽지 않고 워커를 끝냄
  // 580차: compare-set.ts로 옮김. 프로그램마다 가르는 동안도 파일마다
  ['compare-set.ts', 'if (!alive()) return client.dispose();', 1],
  ['compare-set.ts', 'const own = alive() ?', 1],
  // 583차: 파일을 읽는 일을 readSide로 옮김(그만두면 거짓). 짝짓기 실패·판 조각 받기 뒤에도 견줌. 놓은 폴더는 읽는 사이 다른 열기나 멈춤이 있으면 버림
  ['compare-set.ts', 'if (!alive()) return false;', 1],
  // 587차: 다 견준 뒤 옮긴 가공을 찾는 동안 그만두거나 다른 문서를 열면 버림(찾은 뒤와 메모리 실패 뒤) 2 → 4
  // 588차: 한꺼번에 인쇄·저장을 그만두면 실패도 알리지 않음 4 → 5. 만드는 중에는 다시 시작하지 않고, 조각을 받는 사이 그만뒀으면 워커를 띄우지 않음
  // 589차: 짝이 없는 파일을 읽는 사이와 그 뒤 5 → 7
  // 593차: 갈래(프로그램·판)마다 옮긴 가공을 이은 뒤 7 → 8
  ['compare-set.ts', 'if (!alive()) return;', 8],
  ['compare-set.ts', 'if (this.batch !== null || !alive()) return;', 1],
  ['compare-set.ts', 'if (!m || !alive()) return;', 1],
  ['set-sheet.ts', 'if (!alive()) return', 4],
  ['set-sheet.ts', 'if (alive()) save', 1],
  ['folder.ts', 'if (!alive()) return;', 1],
  ['folder.ts', '|| !alive()) return null;', 1],
  // 597차: 물림을 읽는 사이 목록을 바꾸거나 다른 문서를 열면 읽은 것을 버림(파일을 읽은 뒤 · 풀고 난 뒤 · 다음 프로그램 · 물림마다)
  ['target-ui.ts', 'if (!alive()) return;', 4],
  // 588차: 여러 짝도 쓰는 printNow로 옮김 — 그림을 푸는 사이 떠난 문서면 그림을 놓고 버림
  // 607차: 깎는 양을 재는 사이 다시 읽었어도(같은 문서, 다른 이동) 버림
  ['sheet.ts', '(): boolean => p.doc === d && d.nc === nc', 1],
  ['sheet.ts', 'if (!alive()) return free(next);', 1],
  ['compare-frame.ts', 'if (p.doc !== d) return;', 1],
  ['client.ts', 'if (this.worker !== w) return;', 1],
  ['sim.ts', 'if (msg.gen !== this.gen) return;', 1],
  ['fixture-ui.ts', 'if (this.job !== w) return;', 1],
  ['fixture-ui.ts', 'if (this.of === d.nc && now() === was) return', 1],
  ['fixture-ui.ts', "if (this.of !== d.nc) return 'stopped';", 1],
  ['turn-ui.ts', 'if (this.w !== w || data.gen !== this.gen) return;', 1],
  ['turn-ui.ts', 'this.known?.of === d.nc && this.known.sig === sig', 1],
  ['sim.ts', 'if (this.saving) return;', 1],
  ['sim.ts', 'if (this.host.doc !== d) job.abort();', 1],
  ['sim.ts', 'if (this.known === known) return', 1],
  ['fixture-ui.ts', 'if (this.job === w) fail(', 1],
  ['fixture-ui.ts', 'if (this.book === book && this.host.doc() === d && this.host.here() === key) run();', 1],
  // 327차 고침: 깎기 워커 onerror도 해석 손님과 같은 꼴(끝낸 워커의 늦은 사건은 새 워커가 있든 없든 버림)
  ['sim.ts', 'if (this.worker !== w) return;', 1],
  ['sim.ts', 'this.worker && this.worker !== w', 0],
];

describe('327차 (가) 겹치는 일 표 — 정적 셈', () => {
  it('src/app 기다림 줄(주석 줄 뺌)의 파일별 수와 막는 꼴 글의 수가 표와 같다', () => {
    const bad: string[] = [];
    const dir = join(ROOT, 'src/app');
    const got: Record<string, number> = {};
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts')).sort()) {
      const n = read(`src/app/${f}`)
        .split('\n')
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && WAIT.test(l)).length;
      if (n) got[f] = n;
    }
    for (const f of new Set([...Object.keys(SITES), ...Object.keys(got)])) if ((got[f] ?? 0) !== (SITES[f] ?? 0)) bad.push(`${f}: 기다림 줄 ${got[f] ?? 0}(표 ${SITES[f] ?? 0}) — 새 기다림이면 겹치는 일 표에 막는 꼴과 함께`);
    for (const [f, needle, n] of GUARDS) {
      const c = read(`src/app/${f}`).split(needle).length - 1;
      if (c !== n) bad.push(`${f}: 「${needle}」 ${c}(표 ${n})`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (나) 실제 앱에서 차례 뒤집기 ─────────────────────────
describe('327차 (나) 실제 앱 — 늦게 끝난 앞 일이 뒤 일을 덮지 않음', () => {
  it('③ 늦게 받는 판(깎기 탭 조각): 탭 열기·「소재 깎기」 켜고 다시 눌러 끔·판 닫기 → 조각 옴: 판은 닫힌 채·깎기 꺼짐·초점 그대로(처음 받기를 붙잡음 — 이 파일의 첫 깎기 받기)', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    let open!: () => void;
    ctl.simGate = new Promise<void>((r) => (open = r));
    app.togglePanel(true);
    document.querySelector<HTMLButtonElement>('#panel-tab-sim')!.click();
    const loading = !!document.getElementById('panel-body')?.textContent?.includes('불러오는 중');
    const on = app.setSim();
    const off = app.setSim();
    app.togglePanel(false);
    const had = document.activeElement;
    // 문은 받기가 끝난 뒤 거둔다(조각 공장은 import() 몇 차례 뒤에 불려 문을 읽는다 — 먼저 거두면 붙잡지 못함, 327차 첫 번)
    open();
    await on;
    await off;
    ctl.simGate = null;
    expect(await until(() => !!app.state().sim)).toBe(true);
    await tick();
    const bad: string[] = [];
    if (!ctl.simHeld) bad.push('깎기 조각 받기를 붙잡지 못함(이 파일에서 앞서 받았다 — ③을 깎기를 켜는 시험보다 앞에)');
    if (!loading) bad.push('조각 전 깎기 탭에 「불러오는 중…」이 없음');
    if (app.state().panelOpen) bad.push('닫은 판이 조각이 온 뒤 다시 열림');
    if (!document.getElementById('panel-body')?.closest('[hidden]')) bad.push('판 몸통이 보임(닫은 판)');
    if (app.state().sim?.on !== false) bad.push(`깎기 ${String(app.state().sim?.on)}(켜고 다시 눌러 껐다 — 꺼져 있어야)`);
    if (document.querySelector('.sim-chip')) bad.push('깎기 계산 표시가 남음');
    if (document.activeElement !== had) bad.push(`초점이 튐: ${(had as HTMLElement | null)?.className ?? 'null'} → ${(document.activeElement as HTMLElement | null)?.className ?? 'null'}`);
    if (errorToasts().length) bad.push(`오류 알림 ${errorToasts().length}`);
    if (uncaught.length) bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it.each([
    ['B가 먼저 끝남', ['b.nc', 'a.nc']],
    ['A가 먼저 끝남', ['a.nc', 'b.nc']],
  ])('① 파일 A 열기(해석 중) → B 열기 → %s: 화면·제목·최근 문서는 B, 주소는 그대로, 오류·덮개 없음', async (_, order) => {
    const app = makeApp();
    const where = location.pathname + location.search;
    const a = app.openFile(file('a.nc', PROG_A));
    expect(await until(() => parsePosted().length === 1)).toBe(true);
    const b = app.openFile(file('b.nc', PROG_B));
    expect(await until(() => parsePosted().length === 2)).toBe(true);
    // 335차: B를 열면 A의 해석 워커를 끝내고 B는 새 워커로 — 요청은 받은 워커에서 찾는다(끝낸 워커의 늦은 A 답도 버림)
    const at = (n: string): FakeWorker => parseWorkers().find((x) => x.posted.some((m) => m.name === n))!;
    reply(at(order[0]!), reqOf(at(order[0]!), order[0]!));
    reply(at(order[1]!), reqOf(at(order[1]!), order[1]!));
    const got = [await a, await b];
    expect(await until(() => recentNames().length > 0)).toBe(true);
    await tick();
    expect([got, app.state().docName, document.title.startsWith('b.nc - '), recentNames(), location.pathname + location.search === where, app.state().busy, app.state().error, errorToasts().length, uncaught]).toEqual([
      [false, true],
      'b.nc',
      true,
      ['b.nc'],
      true,
      false,
      null,
      0,
      [],
    ]);
  });

  it('② A 열기(해석 중) → 취소(Esc·덮개 「취소」) → 끝낸 워커의 늦은 결과·오류: 시작 화면 그대로(문서 없음·3D 보기 숨김·제목 그대로·오류 0)', async () => {
    const app = makeApp();
    const title = document.title;
    const a = app.openBuffer('a.nc', bytes(PROG_A));
    const w = parseWorkers().at(-1)!;
    const req = w.posted.at(-1)!;
    expect(app.cancelLoad()).toBe(true);
    const ok = await a;
    reply(w, req);
    w.onerror?.(crash('끝낸 해석 워커 오류'));
    await tick();
    expect([
      ok,
      w.terminated,
      app.state().docName,
      !!document.querySelector<HTMLElement>('.start')?.hidden,
      !!document.querySelector<HTMLElement>('.view')?.hidden,
      document.title === title,
      app.state().busy,
      app.state().error,
      errorToasts().length,
      shows('끝낸 해석 워커 오류'),
      uncaught,
    ]).toEqual([false, true, null, false, true, true, false, null, 0, false, []]);
  });

  it('④ 언어를 둘 빠르게 바꿈(앞 영어 사전이 늦게 옴): 마지막 일본어로 남음 — <html lang>·글·메뉴 표시, 영어는 화면에 오르지 않음(메뉴 단추는 고르는 동안 꺼짐)', async () => {
    makeApp();
    const root = document.getElementById('app')!;
    const dispose = await installLocalization(root);
    const events: string[] = [];
    root.addEventListener('languagechange', (e) => void events.push((e as CustomEvent<string>).detail));
    try {
      let open!: () => void;
      ctl.hold.set('en', new Promise<void>((r) => (open = r)));
      const pick = (l: string): void => document.querySelector<HTMLButtonElement>(`.language-list [data-language="${l}"]`)!.click();
      pick('en');
      const busy = !!document.querySelector<HTMLButtonElement>('.language-trigger')?.disabled;
      pick('ja');
      expect(await until(() => document.documentElement.lang === 'ja')).toBe(true);
      ctl.hold.delete('en');
      open();
      expect(await until(() => ctl.ended.includes('en'))).toBe(true);
      await tick();
      await tick();
      const stage = document.querySelector('.busy-stage')?.textContent;
      expect([busy, document.documentElement.lang, events, document.querySelector('.language-list [aria-checked="true"]')?.getAttribute('data-language'), stage === translate('여는 중…', 'ja'), errorToasts().length, uncaught]).toEqual([
        true,
        'ja',
        ['ja'],
        'ja',
        true,
        0,
        [],
      ]);
    } finally {
      dispose();
    }
  });

  it('⑤ 오래 걸리는 일 단추(PNG 저장 — 그림을 붙잡음)를 빠르게 두 번: 그림·내려받기·알림 한 번', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    let done!: (b: Blob) => void;
    fake.png.blob = new Promise<Blob>((r) => (done = r));
    const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const one = app.savePng();
    const two = app.savePng();
    done(new Blob(['png']));
    await one;
    await two;
    await tick();
    expect([fake.png.calls, clicks.mock.calls.length, toastsWith('PNG'), errorToasts().length, uncaught]).toEqual([1, 1, 1, 0, []]);
  });

  it('⑥ 앞 문서 깎기 워커의 늦은 답(문서를 바꾼 뒤 — 옛 차례 gen): 버림 — 뒤 문서 계산은 그대로', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    await app.setSim(true);
    const w1 = simWorkers().at(-1)!;
    const old = w1.posted[0]!.gen;
    expect(await openDoc(app, 'b.nc', SAMPLE)).toBe(true);
    const w2 = simWorkers().at(-1)!;
    w1.onmessage?.({ data: { type: 'error', gen: old, message: '앞 문서 깎기 결과' } });
    await tick();
    expect([w1 !== w2, w1.terminated, w2.terminated, app.state().docName, app.state().sim?.computing, shows('앞 문서 깎기 결과'), errorToasts().length, uncaught]).toEqual([
      true,
      true,
      false,
      'b.nc',
      true,
      false,
      0,
      [],
    ]);
  });

  it('⑦ 늦게 온 앞 열기의 실패(해석 오류 답): 뒤 문서 위에 오류 알림·오류 칸 없음(지킴 — loadSeq)', async () => {
    const app = makeApp();
    const a = app.openBuffer('a.nc', bytes(PROG_A));
    const b = app.openBuffer('b.nc', bytes(PROG_B));
    const w = parseWorkers().at(-1)!;
    reply(w, reqOf(w, 'b.nc'));
    const okB = await b;
    // 335차: B를 열 때 끝낸 A의 해석 워커가 늦게 오류를 보낸다(A 요청은 그 워커에)
    const wa = parseWorkers()[0]!;
    wa.onmessage?.({ data: { id: reqOf(wa, 'a.nc').id, type: 'error', message: '앞 파일 해석 오류' } });
    const okA = await a;
    await tick();
    expect([okA, okB, app.state().docName, app.state().busy, app.state().error, errorToasts().length, shows('앞 파일 해석 오류'), uncaught]).toEqual([false, true, 'b.nc', false, null, 0, false, []]);
  });

  it('⑦ 끈 깎기의 워커가 늦게 오류를 알림(error·messageerror): 알림·탭 오류 글 없음 — 고침(sim.ts onerror, client.ts 꼴)', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    await app.setSim(true);
    const w = simWorkers().at(-1)!;
    await app.setSim(false);
    w.onerror?.(crash('끈 깎기 워커 오류'));
    w.onmessageerror?.(lost());
    await tick();
    expect([w.terminated, app.state().sim?.on, app.state().sim?.computing, shows(SIM_LOST), shows('끈 깎기 워커 오류'), errorToasts().length, uncaught]).toEqual([true, false, false, false, false, 0, []]);
  });
});
