/**
 * 262차(CI — PR #307 시험 조각 1/3 「Unhandled Errors」): 깎기 탭(SimView)이 기다리는 장면 올리기 시계(refreshTimer — 0·16 ms, 측정·정밀 조준 중이면 400 ms마다 다시 걺)가
 * 시험 파일이 끝나 jsdom 환경이 닫힌 뒤에 울려 refreshScene → fail → showError → redrawTab이 `document`를 찾지 못했다(extreme-values251 — 무게표가 바뀌어 조각 자리가
 * 달라지며 드러남. 254차 sim.test 「window is not defined」(#299)와 같은 꼴 — vitest jsdom 환경의 window 시계는 Node 시계라 환경을 닫아도 남는다).
 * 깎기 탭을 켜는 시험 파일은 맨 위에서 useSimTimers()를 한 번 부른다: 그 파일에서 깎기 조각을 받은 앱(NcViewerApp ensureSim — SimView를 만드는 한 길)을 모아
 * 시험마다 끝(afterEach)에 그 SimView의 기다리는 장면 올리기 시계를 비우고, 파일 끝(afterAll)에는 비운 뒤 그 SimView가 다시 걸지 않게 한다(늦게 온 워커 알림 등).
 * src는 바꾸지 않는다(앱 동작은 시험 안에서 그대로). tests/app/sim-timers262.test.ts가 깎기 탭을 켜는 시험 파일이 모두 이것을 부르는지 본다.
 */
import { afterAll, afterEach } from 'vitest';
import { NcViewerApp } from '../../src/app/app';

/** SimView의 장면 올리기 시계 자리(sim.ts — private) */
interface SimTimer {
  refreshTimer: number;
  scheduleRefresh: (soon?: boolean) => void;
}
type Ensure = (this: NcViewerApp) => Promise<unknown>;

/**
 * 618차 검토: 「자동」 해상도의 깎기는 시험에서 긴 변 256칸으로 돌린다. 앱의 자동은 1,000칸 안팎이라, 화면의 말이나 단추만 보는 시험도 큰 격자를 깎고 그물을 지어
 * 시간의 절반 넘게를 썼다(sim.test 12.3초 가운데 그물 28% · 격자 10% · 부하 10% · 허공 9%). 고른 해상도(256 · 512 · …)는 그대로다.
 * 자동 칸 수나 잔 모양을 보는 시험 파일은 useSimTimers({ auto: true })로 앱의 값을 쓴다
 */
const CELLS = 256;
interface SimCells {
  prefs: { res: unknown };
  longCells: (...a: unknown[]) => number;
  wholeCells: (...a: unknown[]) => number;
}
const small = new WeakSet<object>();
function shrink(sim: SimCells | null): void {
  if (!sim || small.has(sim)) return;
  small.add(sim);
  for (const name of ['longCells', 'wholeCells'] as const) {
    const real = sim[name];
    if (typeof real !== 'function') throw new Error(`SimView.${name}이 없다 — 칸 수를 정하는 길의 이름이 바뀌면 tests/app/sim-timers.ts를 고친다`);
    sim[name] = function (this: SimCells, ...a: unknown[]): number {
      const n = real.apply(this, a);
      return ((name === 'wholeCells' ? a[2] : undefined) ?? this.prefs.res) === 'auto' ? Math.min(n, CELLS) : n;
    };
  }
}

/** 이 파일에서 깎기 조각을 받은 앱(이 모듈은 시험 파일마다 새로 읽힌다) */
const apps = new Set<NcViewerApp>();
let hooked = false;

const simOf = (app: NcViewerApp): SimTimer | null => (app as unknown as { sim: SimTimer | null }).sim;

/** 기다리는 장면 올리기 시계를 비운다(close면 그 SimView는 다시 걸지 않는다) — 비운 시계 수 */
function clear(close: boolean): number {
  let n = 0;
  for (const app of apps) {
    const s = simOf(app);
    if (!s) continue;
    if (s.refreshTimer) {
      window.clearTimeout(s.refreshTimer);
      n++;
    }
    s.refreshTimer = 0;
    if (close) s.scheduleRefresh = () => {};
  }
  return n;
}

export interface SimTimers {
  /** 지금 기다리는 장면 올리기 시계 수(이 파일에서 깎기 조각을 받은 앱 모두) */
  pending(): number;
  /** 시험 끝(afterEach)과 같은 비우기를 지금 — close면 파일 끝(afterAll)과 같이 다시 걸지 않게. 비운 시계 수 */
  clear(close?: boolean): number;
}

/** 깎기 탭을 켜는 시험 파일 맨 위에서 한 번 부른다 */
export function useSimTimers({ auto = false }: { auto?: boolean } = {}): SimTimers {
  if (!hooked) {
    hooked = true;
    const proto = NcViewerApp.prototype as unknown as { ensureSim?: Ensure };
    const ensure = proto.ensureSim;
    if (typeof ensure !== 'function') throw new Error('NcViewerApp.ensureSim이 없다 — 깎기 조각을 받는 길의 이름이 바뀌면 tests/app/sim-timers.ts를 고친다');
    proto.ensureSim = function (this: NcViewerApp) {
      apps.add(this);
      const made = ensure.call(this);
      // 받은 쪽이 켜기 전에: 먼저 건 then이 먼저 돈다. 조각을 받지 못한 것은 앱이 다룬다(여기서 처리하지 않은 거절을 하나 더 만들지 않는다)
      if (!auto)
        made.then(
          () => shrink(simOf(this) as unknown as SimCells | null),
          () => {},
        );
      return made;
    };
  }
  // 진단(SIM_TIMERS_LOG=1): 비운 시계 수 — 도우미가 없었다면 시험·파일이 끝난 뒤 남았을 시계
  const report = (when: string, n: number): void => {
    if (n && process.env.SIM_TIMERS_LOG) console.info(`[sim-timers] ${when}에 비운 장면 올리기 시계 ${n}`);
  };
  afterEach(() => report('시험 끝', clear(false)));
  afterAll(() => report('파일 끝', clear(true)));
  return {
    pending: () => [...apps].filter((a) => !!simOf(a)?.refreshTimer).length,
    clear: (close = false) => clear(close),
  };
}
