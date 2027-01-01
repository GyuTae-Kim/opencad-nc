/**
 * 해석 워커(src/worker/parse.worker.ts)와 화면 사이의 메시지 꼴과 직렬화 도움(순수 함수, DOM 없음).
 *
 * 파일 바이트는 화면 → 워커로 이전(transfer)하고, 결과 장면·NC 자료의 형식 배열은 워커 → 화면으로 이전한다
 * (복사 없이 넘긴다). 한 메시지 안에서 같은 버퍼를 여러 곳이 가리킬 수 있으므로(예: scene.meta.moveLine = moves.line)
 * 이전 목록에는 버퍼마다 한 번만 넣는다.
 *
 * 이 파일은 화면 쪽에서도 불러오므로 해석기(무거운 코드)를 가져오지 않는다 — 워커 쪽 도움은 payload.ts에 있다.
 */
import type { Again } from '../again';
import type { SeatTable } from '../seat-note';
import type { NcSteps } from '../steps';
import type { ReachResult, ReachSetup } from '../reach';
import type { Scene3d } from 'opencad-viewer3d/types';
import type { PanelFileKind } from '../extensions';
import type { NcBentArcs, NcBreaks, NcCompRun, NcDirs, NcFaces, NcHoles, NcDialect, NcLatheSystem, NcMachineOptions, NcNotice, NcPace, NcSeat, NcSplines, NcStats, NcTool, NcTurning, NcWarningItem } from '../model';
import type { MprPart } from '../mpr';
import type { PanelSnapTable } from '../scene';
import type { PanelSimSource } from '../sim/panel';
import type { TurnLeft } from '../sim/turn-solid';
import type { NcSource } from '../text';
import { mix, type FileText, type Mixed } from './filetext';

/** 다시 해석할 때 고르는 것 */
export interface NcOpenOptions {
  /** G-code 방언(기본 'auto') */
  dialect?: NcDialect | 'auto';
  /** G20/G21이 없을 때의 단위(기본 mm) */
  units?: 'mm' | 'inch';
  /** 반경 보정 경로(공구 중심)를 따로 그릴지(G-code·Heidenhain) */
  comp?: boolean;
  /** 선반 모드로 읽기(G-code). 없으면 글로 판별(선반처럼 보이면 선반 모드 — 화면이 띠로 알린다) */
  lathe?: boolean;
  /** Fanuc 선반 G 코드 체계(A·B·C). 없으면 글로 판별(정할 수 없으면 A) */
  latheSystem?: NcLatheSystem;
  /** 622차: 선반의 X를 지름으로 읽는가(다른 컨트롤러로 옮겨 볼 때만 — 고르지 않으면 컨트롤러의 기본) */
  latheDiameter?: boolean;
  /** 소수점 없는 좌표 값을 최소 입력 단위로(G-code, Fanuc DPI = 0 꼴) */
  integerUnits?: boolean;
  /** 644차: Mach3/Mach4의 소수점 없는 휴지가 1/1000초인가(없으면 머리의 이름으로) */
  machMilli?: boolean;
  /** 645차: 자리마다의 원점 — 사용자가 고친 표(없으면 머리의 `(SEAT …)`), false = 겹쳐 읽기(지은 파일을 처음 것과 견줄 때) */
  seats?: SeatTable | false;
  /** 646차: 소재의 상자 — 가공 짓기가 지은 글을 열 때 넣은 소재를 함께 준다(G-code에는 소재가 없다) */
  stock?: { min: [number, number, number]; max: [number, number, number]; /** 647차: 선반의 관이면 안의 반지름 */ bore?: number; /** 652차: 돌려 물린 부품이면 앞 물림이 남긴 모양 */ left?: TurnLeft };
  /** 회전축 A·B·C 감기(G-code) */
  rotary?: boolean;
  /** 회전축 각을 이동마다 적기(견주기만 — 보통 열기에서는 메모리를 쓰지 않게 끔) */
  turns?: boolean;
  /** 627차: 돈 블록의 차례를 적기(프로그램 펼치기만 — 보통 열기에서는 메모리를 쓰지 않게 끔) */
  steps?: boolean;
  /** 630차: 끝난 프로그램을 이어 다시 돌려도 같은지 함께 보기(합친 파일만 — again.ts) */
  again?: boolean;
  /** 판재 가공의 모양까지 싣기(견주기만 — 보통 열기의 화면은 장면과 가공 요약만 쓴다) */
  part?: boolean;
  /** 꺼진 가공도 그리기(MPR·PGI·XML) */
  mprDisabled?: boolean;
  /** 기계·읽기 설정(앱 설정에서 덧붙인다): '/' 블록 건너뛰기, H·D 번호 확인, 기계 설정(mm) */
  blockDelete?: boolean;
  checkToolNumbers?: boolean;
  machine?: NcMachineOptions;
  /** 여러 파일을 한 작업으로 열 때 주 프로그램 파일 이름(없으면 해석기가 고른다) */
  jobMain?: string;
  /** 618차: 화면 대신 기계의 움직이는 범위를 본다(src/reach.ts) — 결과는 ParseResult.reach */
  reach?: ReachSetup;
  /** 638차: 읽을 이동의 한도(client.ts가 기기에 맞춰 넣는다 — 없으면 해석기의 한도 MAX_MOVES)와, 그 한도를 넘어 끝까지 읽기(띠의 단추) */
  maxMoves?: number;
  full?: boolean;
  /** 596차: 한 파일에 든 다음 프로그램이 시작하는 줄(NcBreaks.next) — 앞 프로그램이 끝난 상태에서 그 프로그램만 읽는다(G-code) */
  from?: number;
}

/** 여러 파일 작업: 주 프로그램, 이은 차례(주 프로그램 먼저), 파일마다 이은 글에서 시작하는 줄(0부터 — 둘째부터는 표지 줄), 잇지 않은 파일(형식이 다르거나 NC가 아님) */
export interface NcJobInfo {
  main: string;
  files: string[];
  starts: number[];
  skipped: string[];
  /** 585차: 차례로 돌리는 프로그램들을 이은 글(chain.ts)이면 새 프로그램이 시작하는 파일의 차례. 주 프로그램이 나머지를 부르는 작업이면 없음 */
  chain?: number[];
}

export interface ParseRequest {
  id: number;
  type: 'open';
  /** 파일 이름(장면·프로그램 이름) */
  name: string;
  /** 파일 바이트(이전된다) */
  bytes: ArrayBuffer;
  nc?: NcOpenOptions;
  /** 함께 여는 파일(부프로그램·불리는 프로그램 — 이전된다) */
  extra?: { name: string; bytes: ArrayBuffer }[];
}

export type ParseResponse =
  | { id: number; type: 'progress'; fraction: number; stage: string }
  | { id: number; type: 'done'; result: ParseResult }
  | { id: number; type: 'error'; message: string };

/** 화면 패널이 쓰는 G-code·Heidenhain 자료. 모델 전체가 아니라 패널에 필요한 것만 */
/** 622차: written = 옮긴 길로 쟀으면 적힌 길로 잰 시간(초, 아니면 null), lost = 보정 값을 몰라 적힌 길로 잰 구간이 있음, by = 고른 것과 기계의 값 */
interface CompTime {
  written: number | null;
  lost: boolean;
  by: string;
}

export interface NcPayload {
  kind: 'gcode' | 'heidenhain';
  dialect: NcDialect;
  units: 'mm' | 'inch';
  /** Fanuc 계열 선반으로 읽었으면 그 G 코드 체계 */
  latheSystem?: NcLatheSystem;
  /** 선반 모드로 읽음(이동의 X가 반지름) */
  lathe?: boolean;
  /** 원본 글(줄 글은 sourceLine(source, i)) */
  source: NcSource;
  moves: {
    count: number;
    kind: Uint8Array;
    /** 점 xyz(길이 3*(count+1)) — 이동 i는 점 i → 점 i+1 */
    points: Float64Array;
    line: Uint32Array;
    tool: Int32Array;
    feed: Float32Array;
    /** 현재 블록 표시용: 주축(부호 = 방향)·FLAG_*·작업 좌표계·모달 상태·H·D 번호·호 표 번호 */
    spindle: Float32Array;
    flags: Uint16Array;
    wcs: Uint8Array;
    modal: Uint16Array;
    hNum: Int16Array;
    dNum: Int16Array;
    arc: Int32Array;
  };
  /** 프로그램이 값을 준 공구 길이 보정 — [이동 번호, H 번호, 길이]를 이어 적음(model.ts hLengths) */
  hLengths?: number[];
  /** 636차: 켜진 공구 보정이 바뀐 자리 — [그 뒤의 첫 이동, 번호]를 이어 적음(model.ts offs) */
  offs?: number[];
  /** 614차: 반경 보정 구간(621차부터 밀링도)과, 선반만 나사 · 탭을 깎는 이동(model.ts compRuns · threads). 깎기가 쓴다 */
  compRuns?: NcCompRun[];
  threads?: number[];
  /** 631차: 홈 날의 두 귀를 바꿔 쓰는 사이클의 구간(model.ts grooves) */
  grooves?: number[];
  /** 619차: 선반만 — 주속 일정의 값(model.ts css) */
  css?: number[];
  /** 619차: 탭을 내는 구멍마다의 회전수와 한 바퀴의 이송(model.ts taps) */
  taps?: number[];
  /** 회전축 낱말(model.ts NcProgram.turns — NcOpenOptions.turns로 읽을 때만) */
  turns?: Float64Array;
  /** 차례로 이은 프로그램이면 둘째부터의 첫 이동(model.ts NcProgram.seams) */
  seams?: number[];
  /** 두 물림을 나눌 만한 자리(model.ts NcProgram.breaks) */
  breaks?: NcBreaks;
  /** 공구 방향 벡터가 있을 때만(model.ts NcProgram.dirs) */
  dirs?: NcDirs;
  /** 똑바로 서지 않은 이동이 있을 때만(model.ts NcProgram.faces) */
  faces?: NcFaces;
  /** 돈 블록의 차례(model.ts NcProgram.steps — NcOpenOptions.steps로 읽을 때만) */
  steps?: NcSteps;
  /** 645차: 작업 좌표계가 둘 이상이면 저마다 원점을 그린 자리(model.ts seats) */
  seats?: NcSeat[];
  /** 646차: 첫 이동이 떠나는 자리로 급속으로 온 줄(model.ts entry) */
  entry?: number;
  /** 630차: 이어 다시 돌리면 처음과 달라지는 데(NcOpenOptions.again으로 읽을 때만, 같으면 null) */
  again?: Again | null;
  /** 호 표(중심·평면·중심각) */
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array };
  /** 이동마다 끝난 시각(초, 누적) */
  timeline: Float64Array;
  /**
   * 줄 → 이동(CSR). 549·550차: 둘 다 없으면 줄 번호가 이동 차례대로 늘기만 하는 글 — 자리 = 이동 번호, 줄의 자리는 moves.line 이분 탐색
   * (model.ts ncLineMoves, 읽기는 doc.ts lineMoveRange·lineMoveAt)
   */
  lineMoves: { offsets?: Uint32Array; moves?: Uint32Array };
  tools: NcTool[];
  stats: NcStats;
  /** 절삭(이송·호·드릴) 범위 — 급속·기계 좌표 쪽 추정 이동 빼고 */
  cutBounds?: { min: [number, number, number]; max: [number, number, number] };
  /** 프로그램이 정한 공작물(Heidenhain BLK FORM 등 — 깎기 시뮬레이션의 소재 기본값) */
  stock?: { min: [number, number, number]; max: [number, number, number]; bore?: number; left?: TurnLeft };
  /** 띠로 알릴 해석 판단(선반 자동·소수점 없는 좌표·판별한 방언) */
  notices: NcNotice[];
  /** 해석 경고(줄 번호와 따로 — 누르면 그 줄로, 코드 줄 앞 표시) */
  warnItems: NcWarningItem[];
  /** 반경 보정 경로(공구 중심)를 그렸으면 그 조각(측정 붙잡기 — 선분 묶음 'nc-comp'의 요소 가운데 점·호 중심) */
  comp?: NcCompSnap;
  /** 스플라인(G5·NURBS) 곡선 정의와 그것을 나눈 이동(있을 때만 — 측정 접선 잠금·붙잡기 다듬기) */
  splines?: NcSplines;
  /** 직선 조각으로 나눈 원호의 처음 모습(감긴 각·기울인 평면 — 574차: 이동 상태의 중심·반지름, 측정의 중심) */
  bentArcs?: NcBentArcs;
  /** 607차: 시간에 넣은 가속과 감속(기계의 가속도를 준 때만) */
  pace?: NcPace;
  /** 622차: 시간과 길이를 반경 보정으로 옮긴 길로 쟀는가(comp-time.ts — 밀링에서 보정을 켠 구간이 있을 때만) */
  compTime?: CompTime;
  /** 608차: 회전축이 도는 시간(NcProgram.turning) */
  turning?: NcTurning;
  /** 드릴 구멍(하나라도 있을 때만 — 574차: 구멍 표 CSV) */
  holes?: NcHoles;
}

/** 보정 경로 조각(comp.ts NcCompPath에서 측정 붙잡기에 쓰는 것만) */
export interface NcCompSnap {
  count: number;
  /** 0 직선, 1 호 */
  kind: Uint8Array;
  /** 원래 이동 번호(오름차순 — 'nc-comp' 선분의 segmentIds) */
  move: Uint32Array;
  /** 시작·끝 xyz(조각마다 6) */
  points: Float64Array;
  /** 호 중심 xyz */
  center: Float64Array;
  sweep: Float64Array;
  plane: Uint8Array;
}

/** 판재 가공(MPR·PGI·XML) 패널 자료(가공·변수는 scene.meta에 있다) */
export interface MprPayload {
  /** 원본 줄 */
  lines: string[];
  /** 경고마다 글·첫 줄·횟수·난 줄들(NcPayload.warnItems와 같은 꼴) */
  warnItems?: NcWarningItem[];
  /** 측정 붙잡기 표(원호 중심·윤곽 요소 — 장면과 같은 묶음 id) */
  snap?: PanelSnapTable;
  /** 깎기 시뮬레이션 재료(윗면 가공의 구멍·경로·영역, 시뮬레이션하지 않는 가공과 까닭 — src/sim/panel-source.ts) */
  sim?: PanelSimSource;
  /** 읽은 가공 모두(NcOpenOptions.part로 읽을 때만) */
  part?: MprPart;
}

export type NcKind = 'gcode' | 'heidenhain' | PanelFileKind;

export interface ParseResult {
  kind: NcKind;
  scene: Scene3d;
  nc?: NcPayload;
  mpr?: MprPayload;
  /** 여러 파일을 한 작업으로 열었을 때 */
  job?: NcJobInfo;
  /** 618차: NcOpenOptions.reach를 준 때만(장면은 비어 있다) */
  reach?: ReachResult;
  /** 해석 시간(ms) */
  ms: number;
}

/**
 * 값 안의 모든 ArrayBuffer(형식 배열의 버퍼 포함)를 한 번씩 모은다 — postMessage 이전 목록.
 * 일반 객체·배열·Map·Set을 따라 들어가고, 같은 객체는 한 번만 본다. SharedArrayBuffer와 빈 버퍼는 넣지 않는다.
 */
export function collectTransfers(value: unknown): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const seen = new Set<object>();
  const stack: unknown[] = [value];
  while (stack.length) {
    const v = stack.pop();
    if (v === null || typeof v !== 'object') continue;
    if (seen.has(v)) continue;
    seen.add(v);
    if (v instanceof ArrayBuffer) {
      if (v.byteLength > 0) out.add(v);
      continue;
    }
    if (ArrayBuffer.isView(v)) {
      const b = v.buffer;
      if (b instanceof ArrayBuffer && b.byteLength > 0) out.add(b);
      continue;
    }
    if (Array.isArray(v)) {
      for (const x of v) if (x !== null && typeof x === 'object') stack.push(x);
      continue;
    }
    if (v instanceof Map) {
      for (const [k, x] of v) {
        stack.push(k);
        stack.push(x);
      }
      continue;
    }
    if (v instanceof Set) {
      for (const x of v) stack.push(x);
      continue;
    }
    for (const x of Object.values(v)) if (x !== null && typeof x === 'object') stack.push(x);
  }
  return [...out];
}

/** 장면에 그릴 것이 있는지(그물·선분·점) */
export function sceneHasGeometry(s: Scene3d): boolean {
  return (
    s.meshes.some((m) => m.positions.length >= 9) ||
    s.lines.some((l) => l.positions.length >= 6) ||
    (s.points ?? []).some((p) => p.positions.length >= 3)
  );
}

/**
 * 나눠 받는 조각을 받지 못한 오류 글(브라우저마다 다르다: Chrome·Edge 「Failed to fetch dynamically imported module」, Firefox 「error loading dynamically imported module」,
 * Safari 「Importing a module script failed」, vite 미리 받기 「Unable to preload CSS」). core.ts isChunkLoadError와 errorText가 함께 쓴다(212차 — 정규식 하나)
 */
export const CHUNK_FAIL = /dynamically imported module|Importing a module script failed|Unable to preload/i;

/**
 * 289차: 워커 error 사건의 까닭 글(해석 client.ts·깎기 sim.ts). 워커 파일을 받지 못하면(새 판 배포 뒤 옛 탭 — 옛 캐시가 지워졌거나 서비스 워커가 없어 서버에서 404)
 * 브라우저는 글 없는 Event를 보낸다(워커 안에서 던진 오류는 글이 든 ErrorEvent). 전에는 둘 다 「…멈췄습니다(메모리가 모자랄 수 있습니다)」라 다시 열어도 같은 실패였다 —
 * 측정 도구 조각(core.ts measureFailText)처럼 새로 고침 안내
 * 299차(오프라인): 연결이 끊겨 받지 못했으면(navigator.onLine 거짓 — 서비스 워커가 담기 전이거나 쓸 수 없는 곳) 새 판·새로 고침이 아니라 연결 까닭(measureFailText 꼴 —
 * 다음 열기·깎기 켜기가 워커를 새로 만들어 다시 받는다)
 * 516차: 출처 null 틀(sandbox에 allow-same-origin 없음)에서는 Firefox 45~가 만들기는 하고 곧 error 사건을 보낸다(Chrome은 만들 때 SecurityError — client.ts 291차 길).
 * 그 틀에서는 워커 글이 돌지 못해 어떤 error든 받기 실패 — 전에는 새로 고침 안내(같은 틀이라 안 풀림)나 날 글(「Failed to load script …」)이었다. 291차 글로
 */
export const workerFault = (ev: Event, crashed: string): string =>
  ev.type === 'error' && self.origin === 'null'
    ? SANDBOXED_OPEN
    : ev.type === 'error' && !('message' in ev)
      ? navigator.onLine === false
        ? '인터넷 연결이 끊겨 워커를 받지 못했습니다. 연결되면 다시 하십시오.'
        : '워커를 받지 못했습니다. 앱의 새 버전이 나왔을 수 있으니 새로 고친 뒤 다시 하십시오.'
      : (ev as ErrorEvent).message || crashed;

/** 291차: 출처 null 틀에서 워커를 쓰지 못할 때 — 새로 고침이 아니라 새 탭에서 직접 열어야 풀림(client.ts SecurityError·위 workerFault) */
export const SANDBOXED_OPEN = '이 페이지 안에서는 파일을 열 수 없습니다. 앱을 새 탭에서 직접 여십시오.';

/**
 * 253차: 메모리가 모자라 난 오류의 글 — 이름(RangeError)을 잃은 글도(워커 error의 「Uncaught RangeError: …」·깎기 실행기가 넘긴 글만): 배열 할당·길이, 글 길이,
 * 호출 쌓기 넘침(Firefox too much recursion), Firefox allocation size overflow, 복제 out of memory. 전에는 이름이 RangeError일 때만 알아봐 영어 원문이 알림에 남았다
 */
const NO_MEMORY = /allocation (failed|size overflow)|invalid (string|(typed )?array) length|maximum call stack|too much recursion|out of memory/i;

/**
 * 345차(날 원문 감사): 글이 내부 꼴뿐인 오류 값 — 오류가 아닌 값을 던진 것(객체·사건의 「[object Object]」·「[object Event]」, 워커 error 앞머리 「Uncaught 」·
 * Firefox 「uncaught exception: 」가 붙은 것), 「undefined」·「null」, 글 없는 오류의 이름만(「NotFoundError」 — e.message || e.name). 전에는 그 꼴이 오류 칸·알림 상자·
 * 깎기 탭에 그대로 났다(깎기 실행기·client.ts가 String(e)로 넘긴 글도)
 */
const JUNK = /^(?:uncaught (?:exception: )?)?(?:\[object \w*\]|undefined|null|[a-z]*error)$/i;

/**
 * 오류 값 → 사람이 읽는 글(메모리 부족처럼 알기 어려운 것은 풀어 쓴다).
 * read(253차): 파일을 읽는 길인가 — 아니면(3D 보기 만들기·깎기·그림 저장·조각) 메모리 부족은 「메모리가 모자랍니다.」(읽기 글 「파일을 끝까지 읽지 못했습니다」를 섞지 않게)
 */
export function errorText(e: unknown, read = true): string {
  const raw = e instanceof Error ? e.message || e.name : String(e ?? '');
  const name = (e as Error | null)?.name;
  if ((name === 'RangeError' && /array buffer|allocation|memory/i.test(raw)) || NO_MEMORY.test(raw))
    return !read ? '메모리가 모자랍니다.' : name !== 'RangeError' && /out of memory/i.test(raw) ? '메모리가 모자라 파일을 끝까지 읽지 못했습니다.' : '메모리가 모자라 파일을 끝까지 읽지 못했습니다. 더 작은 파일로 나누거나 다른 브라우저에서 열어 보십시오.';
  // 212차: 조각 받기 실패도(Firefox·Safari 글이 영어 그대로 알림 — 예제 열기·3D 보기·시뮬레이션 — 에 섞였다; Chrome 글은 Failed to fetch로 이미 여기)
  // 345차: Chrome이 받는 중 몸이 끊기면(r.arrayBuffer) 「network error」 — 전에는 날 글 그대로 「파일을 읽지 못했습니다(network error).」였다
  if (/Failed to fetch|network ?error|Load failed/i.test(raw) || CHUNK_FAIL.test(raw)) return '파일을 받지 못했습니다(네트워크 오류).';
  // 345차: 내부 꼴뿐인 글(JUNK)은 있는 글로 — 값은 개발자 콘솔에만. 모르는 날 문장은 325차대로 그대로(rawParts가 lang="en" 진단 자리로)
  if (!raw || JUNK.test(raw)) {
    if (raw) console.warn(e);
    return '알 수 없는 오류가 났습니다.';
  }
  return raw;
}

/**
 * 325차(WCAG 3.1.2 부분 언어): 오류 글 → 섞은 글. 앱이 알아보지 못한 브라우저·엔진 글(errorText가 그대로 넘긴 영어 — 「The requested file could not be read…」·
 * 워커 앞머리 「Uncaught TypeError: …」·코어 셰이더 기록)은 진단에 필요해 지우지 않고 lang="en" 파일 글 자리로 둔다(235차 FileText.lang — mixNodes가 그 마디에 lang).
 * 전에는 화면 언어 글 마디 안에 lang 없이 섞여 화면 읽기 프로그램이 한국어·일본어 소리로 읽었다. 「: 」로 가른 조각 가운데 한글 없는 조각이 잇닿은 묶음(라틴 글자가 들면)이
 * 날 글이다 — 「…: 날 글」 꼬리·「Uncaught Error: 앱 글」 앞머리. 사이 글 「: 」은 앱 글로 남아 사전 틀(「{0}: {1}」 등)이 전처럼 맞는다
 */
export function rawParts(t: string): Mixed {
  const seg = t.split(/(: )/);
  const out: (string | FileText)[] = [];
  let i = 0;
  while (i < seg.length) {
    const ko = /[가-힣]/.test(seg[i]!);
    let j = i + 2;
    while (j < seg.length && /[가-힣]/.test(seg[j]!) === ko) j += 2;
    const s = seg.slice(i, j - 1).join('');
    out.push(ko || !/[a-z]/i.test(s) ? s : { file: s, lang: 'en' }, seg[j - 1] ?? '');
    i = j;
  }
  return out.filter((p) => p !== '');
}

/**
 * 325차: 오류 값 → 섞은 글(errorText + rawParts). alone — 「이름: 까닭」처럼 까닭 자리에 원문이 없는 칸(열기·주소 받기·더하기 사본): 까닭이 날 글뿐이면
 * 무엇이 안 됐는지 알 앱 글이 없었다 — 있는 원문 「파일을 읽지 못했습니다(…).」로 감싼다(사전 틀 「{0}: 파일을 읽지 못했습니다({1}).」 — 새 원문 0)
 */
export function errorParts(e: unknown, read = true, alone = false): Mixed {
  const m = rawParts(errorText(e, read));
  return alone && m.length === 1 && typeof m[0] !== 'string' ? mix`파일을 읽지 못했습니다(${m}).` : m;
}
