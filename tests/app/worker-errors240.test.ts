// @vitest-environment jsdom
/**
 * 240차: 워커 오류 길 — 워커에 보낸 요청은 반드시 끝난다. 감사 표는 .runtime/r240/progress.md와 같은 번호(P 해석 워커·C 해석 손님·S 깎기 워커·실행기·M 깎기 화면).
 * (가) 워커의 처리 길은 결과·오류 응답을 보내거나, 던지면 동기 예외(→ 워커 error → 메인 onerror)로 끝난다 — 처리기를 직접 부른다(가짜 self·SimRunner 가짜 post).
 * (나) 워커가 죽거나(onerror) 메시지를 풀지 못하면(messageerror — 메인·워커 양쪽) 메인이 그 요청을 오류로 끝내고 덮개·깎기 계산 표시를 닫으며, 멈춘 워커를 다시 쓰지 않는다.
 * (다) 끝낸 워커의 늦은 사건은 버린다.
 * - 고친 것: messageerror를 받는 자리가 없었다(P7·S7 워커 쪽은 응답 없이 끝남, C5·M5 메인 쪽은 결과를 잃어 요청이 끝나지 않음) —
 *   워커 쪽은 던져 메인 onerror로, 메인 쪽은 onerror와 같은 처리기로. 끝낸 워커의 늦은 error(C4·M4)는 지금 열기·새 계산을 실패로 만들었다 — 버린다.
 * - 지킴: 해석 워커 catch 안 복사 보내기가 또 막히면 처리기가 던짐(P6 — 리드 물음), 실행기의 목표·색 바꿈 try 밖 줄은 동기로 던짐(S4·S5),
 *   깎기 워커가 죽으면 fail → stop이 워커를 끝내고 비워 다음 계산은 새 워커(M4 — 리드가 본 「terminate·비움이 없다」와 다름).
 * 실제 앱(jsdom·가짜 뷰어)에 진짜 해석 손님(client.ts)과 가짜 Worker(받은 요청을 적고, 응답은 시험이 워커처럼 parseForView로 보냄). 기다림은 약속으로(횟수 기다림 없음 — ci-guard 13번).
 */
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

import { parseGcode } from '../../src/gcode';
import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { gridFor } from '../../src/sim/grid';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import type { SimTool } from '../../src/sim/tool';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const SAMPLE = ncSampleProgram();
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 이미 있는 원문(client.ts·sim.ts onerror의 글) */
const PARSE_LOST = '해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
const SIM_LOST = '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
const SIM_FAIL = `시뮬레이션을 계산하지 못했습니다: ${SIM_LOST}`;

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름) ─────────────────────────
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
/** 해석 워커처럼 받은 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker, req: Posted = w.posted.at(-1)!): void {
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
/** 파일을 열고 해석 워커가 바로 답한다(깎기 시험은 소재 상자가 서는 예제 프로그램 — 239차 X2 꼴) */
function openDoc(app: NcViewerApp, name: string, text = PROGRAM): Promise<boolean> {
  const p = app.openBuffer(name, bytes(text));
  reply(parseWorkers().at(-1)!);
  return p;
}
/** 마이크로태스크 안에 끝나는지(오류 길은 시계 없이 끝난다) — 다음 시계 차례까지 끝나지 않으면 '응답 없음' */
const settled = <T>(p: Promise<T>): Promise<T | '응답 없음'> => Promise.race([p, new Promise<'응답 없음'>((r) => setTimeout(() => r('응답 없음'), 0))]);
const crash = (message = ''): ErrorEvent => new ErrorEvent('error', { message, cancelable: true });
const lost = (): Event => new Event('messageerror', { cancelable: true });
const shows = (text: string): boolean => !!document.body.textContent?.includes(text);

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

// ───────────────────────── 가짜 워커 전역(self) ─────────────────────────
/** 보낸 응답을 [종류, 옮긴 버퍼 수]로 적고, refuse가 참이면 그 보내기에서 DataCloneError를 던진다 */
class Scope {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  out: [string, number][] = [];
  refuse: (msg: { type: string }, transfer: Transferable[]) => boolean = () => false;
  postMessage(msg: { type: string }, transfer: Transferable[] = []): void {
    if (this.refuse(msg, transfer)) throw new DOMException('could not be cloned', 'DataCloneError');
    this.out.push([msg.type, transfer.length]);
  }
}
const parseScope = new Scope();
const simScope = new Scope();

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 238·239차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  // 워커 두 몸통: 모듈이 처음 읽힐 때의 self에 처리기를 단다
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.stubGlobal('self', simScope);
  await import('../../src/worker/sim.worker');
  vi.unstubAllGlobals();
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
  // 프레임은 돌리지 않는다(이 시험이 보는 길은 시계·프레임 없이 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('워커 쪽(가): 처리기를 직접 부른다 — 응답을 보내거나 동기로 던진다', () => {
  const open = (id: number): { data: unknown } => ({ data: { id, type: 'open', name: 'a.nc', bytes: bytes(PROGRAM), nc: {} } });

  it('P1·P2·P3·P5(지킴) 해석 워커: 결과는 이전으로, 이전이 막히면 복사로, 진행 알림을 보내지 못하면 오류 응답(try 안) — open이 아니면 응답 없이 버림', () => {
    parseScope.out = [];
    parseScope.onmessage!({ data: null });
    parseScope.onmessage!({ data: { id: 9, type: 'close' } });
    expect(parseScope.out).toEqual([]);
    parseScope.onmessage!(open(1));
    const [type, moved] = parseScope.out.at(-1)!;
    expect([type, moved > 0]).toEqual(['done', true]);
    parseScope.out = [];
    parseScope.refuse = (m, t) => m.type === 'done' && t.length > 0;
    parseScope.onmessage!(open(2));
    expect(parseScope.out.at(-1)).toEqual(['done', 0]);
    parseScope.out = [];
    parseScope.refuse = (m) => m.type === 'progress';
    parseScope.onmessage!(open(3));
    expect(parseScope.out).toEqual([['error', 0]]);
  });

  it('P6(지킴 — 리드 물음) 복사로 다시 보내기도 막히면(DataCloneError) 처리기가 동기로 던진다 — 워커 error로 메인 onerror(C4)에 닿는다', () => {
    parseScope.out = [];
    parseScope.refuse = (m) => m.type === 'done';
    expect(() => parseScope.onmessage!(open(4))).toThrow('could not be cloned');
    expect(parseScope.out.filter(([t]) => t !== 'progress')).toEqual([]);
    parseScope.refuse = () => false;
  });

  it('P7·S7(고침) 두 워커 모두 요청을 풀지 못하면(messageerror — id·gen도 없음) 응답 없이 끝내지 않고 던져 메인 onerror로', () => {
    expect(() => parseScope.onmessageerror?.(lost())).toThrow(PARSE_LOST);
    expect(() => simScope.onmessageerror?.(lost())).toThrow(SIM_LOST);
  });

  it('S2·S3·S4·S5·S6(지킴) 실행기: 처음 요청·시계 뒤 계산은 오류 응답(try 안), 목표·색 바꿈의 try 밖 줄은 동기로 던진다', () => {
    const p = parseGcode('G21 G17 G90 G54\nT1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\n', { initialPosition: [0, 0, 50] });
    const m = p.moves;
    const tool: SimTool = { kind: 'flat', diameter: 6, corner: 0, angle: 118 };
    const grid = gridFor({ min: [-5, -5, -3], max: [25, 15, 0] }, 60);
    const init = (gen: number): SimRequest => ({
      type: 'init',
      gen,
      moves: { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: p.arcs.center, arcPlane: p.arcs.plane, arcSweep: p.arcs.sweep },
      grid,
      tools: [{ number: 1, tool }],
      defaultTool: tool,
      mode: 'depth',
      rapidTol: 0.01,
      checkpointBytes: 1 << 22,
      target: { move: m.count, frac: 0 },
    });
    /** later(n번째 시계 걸기)·refuse(응답 종류)가 참이면 그 자리에서 던진다 */
    const make = (o: { later?: (n: number) => boolean; refuse?: (type: string) => boolean } = {}) => {
      const out: [string, number][] = [];
      const runs: (() => void)[] = [];
      let n = 0;
      const r = new SimRunner(
        (msg: SimResponse) => {
          if (o.refuse?.(msg.type)) throw new DOMException('could not be cloned', 'DataCloneError');
          out.push([msg.type, msg.gen]);
        },
        (run) => {
          if (o.later?.(n++)) throw new Error('시계를 걸지 못함');
          runs.push(run);
        },
        1e9,
      );
      const drain = (): void => {
        while (runs.length) runs.shift()!();
      };
      return { r, out, drain };
    };
    // S2: 처음 요청 안의 시계 걸기가 던져도 오류 응답 — S3: 그 뒤 목표는 응답 없이 버림(메인은 이미 그 오류로 끝냄)
    const a = make({ later: () => true });
    a.r.handle(init(1));
    a.r.handle({ type: 'target', gen: 1, target: { move: 1, frac: 0 } });
    expect(a.out).toEqual([['error', 1]]);
    // S6: 시계 뒤 계산의 보내기가 막혀도(DataCloneError) 오류 응답
    const b = make({ refuse: (t) => t === 'update' });
    b.r.handle(init(2));
    b.drain();
    expect(b.out).toEqual([['error', 2]]);
    // S4·S5: 닿은 뒤 목표·색을 바꿀 때 try 밖 시계 걸기가 던지면 처리기가 동기로 던진다(워커 error → 메인 onerror — M4)
    const c = make({ later: (k) => k > 0 });
    c.r.handle(init(3));
    c.drain();
    expect(c.out).toEqual([['update', 3]]);
    expect(() => c.r.handle({ type: 'target', gen: 3, target: { move: 1, frac: 0 } })).toThrow('시계를 걸지 못함');
    const d = make({ later: (k) => k > 0 });
    d.r.handle(init(4));
    d.drain();
    expect(() => d.r.handle({ type: 'mode', gen: 4, mode: 'stock' })).toThrow('시계를 걸지 못함');
  });
});

describe('메인 쪽(나·다): 실제 앱 — 해석 손님(client.ts)', () => {
  it('C5(고침) 해석 결과를 풀지 못하면(messageerror) 그 열기를 오류로 끝내고 덮개를 닫는다 — 워커를 끝내고 다음 열기는 새 워커', async () => {
    const app = makeApp();
    const a = app.openBuffer('a.nc', bytes(PROGRAM));
    const [w] = parseWorkers();
    expect([app.state().busy, w?.posted.length]).toEqual([true, 1]);
    w!.onmessageerror?.(lost());
    expect([await settled(a), app.state().busy, app.state().error, w!.terminated]).toEqual([false, false, `a.nc: ${PARSE_LOST}`, true]);
    expect(await openDoc(app, 'b.nc')).toBe(true);
    expect([parseWorkers().length, w!.posted.length, app.state().docName]).toEqual([2, 1, 'b.nc']);
  });

  it('C4(지킴) 해석 워커가 죽으면(onerror) 같은 길 — 오류로 끝내고 덮개를 닫고, 다음 열기는 새 워커', async () => {
    const app = makeApp();
    const a = app.openBuffer('a.nc', bytes(PROGRAM));
    const [w] = parseWorkers();
    w!.onerror?.(crash());
    expect([await settled(a), app.state().busy, app.state().error, w!.terminated]).toEqual([false, false, `a.nc: ${PARSE_LOST}`, true]);
    expect(await openDoc(app, 'b.nc')).toBe(true);
    expect([parseWorkers().length, w!.posted.length, app.state().docName]).toEqual([2, 1, 'b.nc']);
  });

  it('C4(고침) 취소(Esc)로 끝낸 옛 해석 워커의 늦은 error·옛 결과는 버린다 — 그 뒤 연 파일을 실패로 만들지 않는다', async () => {
    const app = makeApp();
    const a = app.openBuffer('a.nc', bytes(PROGRAM));
    const [w1] = parseWorkers();
    const old = w1!.posted[0]!;
    expect(app.cancelLoad()).toBe(true);
    expect([await settled(a), w1!.terminated]).toEqual([false, true]);
    const b = app.openBuffer('b.nc', bytes(PROGRAM));
    const w2 = parseWorkers()[1]!;
    w1!.onerror?.(crash('옛 해석 워커 오류'));
    reply(w1!, old);
    expect([await settled(b), app.state().busy, w2.terminated]).toEqual(['응답 없음', true, false]);
    reply(w2);
    expect([await b, app.state().docName, app.state().error, shows('옛 해석 워커 오류')]).toEqual([true, 'b.nc', null, false]);
  });
});

describe('메인 쪽(나·다): 실제 앱 — 깎기(sim.ts)', () => {
  it('M5(고침) 깎기 결과를 풀지 못하면(messageerror) 계산 오류로 끝내고 계산 중 표시를 닫는다 — 워커를 끝내고 다음 계산은 새 워커', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    await app.setSim(true);
    const [w] = simWorkers();
    expect([app.state().sim?.computing, !!document.querySelector('.sim-chip'), w?.posted.map((m) => m.type)]).toEqual([true, true, ['init']]);
    w!.onmessageerror?.(lost());
    expect([app.state().sim?.computing, !!document.querySelector('.sim-chip'), w!.terminated, shows(SIM_FAIL)]).toEqual([false, false, true, true]);
    await app.setSim(false);
    await app.setSim(true);
    expect([simWorkers().length, w!.posted.length, simWorkers()[1]?.posted.map((m) => m.type)]).toEqual([2, 1, ['init']]);
  });

  it('M4(지킴 — 리드 물음) 깎기 워커가 죽으면(onerror) fail → stop이 워커를 끝내고 비운다 — 계산 중 표시를 닫고 다음 계산은 새 워커', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    await app.setSim(true);
    const [w] = simWorkers();
    w!.onerror?.(crash());
    expect([app.state().sim?.computing, !!document.querySelector('.sim-chip'), w!.terminated, shows(SIM_FAIL)]).toEqual([false, false, true, true]);
    await app.setSim(false);
    await app.setSim(true);
    expect([simWorkers().length, w!.posted.length, simWorkers()[1]?.posted.map((m) => m.type)]).toEqual([2, 1, ['init']]);
  });

  it('M4(고침) 새 파일을 연 뒤 끝낸 옛 깎기 워커의 늦은 error·messageerror는 새 계산을 멈추지 않는다', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    await app.setSim(true);
    const [w1] = simWorkers();
    expect(await openDoc(app, 'b.nc', SAMPLE)).toBe(true);
    const w2 = simWorkers()[1];
    expect([w1!.terminated, w2?.terminated, app.state().sim?.computing]).toEqual([true, false, true]);
    w1!.onerror?.(crash('옛 깎기 워커 오류'));
    w1!.onmessageerror?.(lost());
    expect([w2!.terminated, app.state().sim?.computing, shows('옛 깎기 워커 오류'), shows(SIM_FAIL)]).toEqual([false, true, false, false]);
  });
});
