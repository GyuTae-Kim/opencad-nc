/**
 * 266차(CI — main 배포 #310 「Unhandled Errors」 둘): 앱을 세운 jsdom 시험 파일이 끝나 환경을 닫은 뒤에 앱이 걸어 둔 Node 시계가 울려 `document is not defined`를
 * 던지면 Vitest는 시험이 모두 통과해도 실행을 실패시킨다 — 알림 상자 떼기(dom.ts dropToast — sim.test)·코드 찾기 칸 250 ms 미룸(panel.ts findScan — key-repeat256).
 * 배포는 한 러너에서 전체 시험을 돌려 파일 끝과 시계의 차례가 PR 조각과 달라 드러났다(262차 sim-timers — 깎기 탭 시계만 — 와 같은 꼴, 공용 규칙 18번).
 * vite.config.ts test.setupFiles로 모든 시험 파일 앞에서 읽힌다. jsdom 파일이면 그 파일이 건 setTimeout·setInterval을 적어 두고, 파일 끝(afterAll — 파일 자신의
 * 끝 고리들 뒤)에 남은 것을 모두 비우며, 그 뒤에 울리는 것(파일 끝 뒤에 늦게 건 것 포함)은 부르지 않는다. 시험 안 시계 동작은 그대로(진짜 시계를 감쌀 뿐 —
 * 가짜 시계·stubGlobal은 이 위에 얹혔다가 이것으로 돌아온다). node 환경 파일은 건드리지 않는다. tests/app/file-end-timers266.test.ts가 이 꼴을 본다.
 */
import { afterAll } from 'vitest';

type SetTimer = (fn: unknown, ms?: number, ...args: unknown[]) => unknown;
type ClearTimer = (id?: unknown) => void;

/** 지금 시험 파일의 시계 기록(일꾼마다 하나 — 파일마다 다시 연다) */
export interface FileTimers {
  /** 이 파일이 아직 끝나지 않았는가(끝난 뒤에는 울려도 부르지 않는다) */
  open: boolean;
  /** 아직 울리지 않은(비우지 않은) 시계 */
  readonly pending: Set<unknown>;
  /** 진짜 시계 비우기 */
  readonly clear: ClearTimer;
}

const KEY = '__opencadFileTimers';
type Global = Record<string, unknown>;

/** 감싼 시계 기록(jsdom 파일에서만 있다) */
export function fileTimers(): FileTimers | undefined {
  return (globalThis as unknown as Global)[KEY] as FileTimers | undefined;
}

function install(): FileTimers {
  const g = globalThis as unknown as Global;
  const have = g[KEY] as FileTimers | undefined;
  if (have) return have;
  const setT = g.setTimeout as SetTimer;
  const setI = g.setInterval as SetTimer;
  const clearT = g.clearTimeout as ClearTimer;
  const clearI = g.clearInterval as ClearTimer;
  const s: FileTimers = { open: true, pending: new Set(), clear: (id) => clearT(id) };
  const wrap =
    (real: SetTimer, repeat: boolean): SetTimer =>
    (fn, ms, ...args) => {
      if (typeof fn !== 'function') return real(fn, ms, ...args);
      // 건 때 파일이 끝났으면(늦게 온 알림이 건 것) 울려도 부르지 않는다
      const live = s.open;
      const id = real(() => {
        if (!repeat) s.pending.delete(id);
        if (live && s.open) (fn as (...a: unknown[]) => unknown)(...args);
      }, ms);
      s.pending.add(id);
      return id;
    };
  const unwrap =
    (real: ClearTimer): ClearTimer =>
    (id) => {
      s.pending.delete(id);
      real(id);
    };
  g.setTimeout = wrap(setT, false);
  g.setInterval = wrap(setI, true);
  g.clearTimeout = unwrap(clearT);
  g.clearInterval = unwrap(clearI);
  g[KEY] = s;
  return s;
}

if (typeof document !== 'undefined') {
  const s = install();
  s.open = true;
  afterAll(() => {
    s.open = false;
    for (const id of s.pending) s.clear(id);
    s.pending.clear();
  });
}
