// @vitest-environment jsdom
/**
 * 241차: 망가진·이상한 NC 파일 견딤 — 해석기 상한(gcode.ts maxBlocks·MAX_CALL_DEPTH, emitter.ts COORD_MAX·idleStop·repeatStop, expr.ts 0으로 나눔 등)을 다시 세지 않고,
 * 실제 앱에서 열었을 때 (가) 정해진 시간 안에 끝나고(멈춘 약속 없음), (나) 처리 안 된 오류·약속 거부·워커 처리기 던짐이 없고, (다) 사용자가 알아볼 글
 * (시작 화면 오류 칸 role=alert·알림 상자, 또는 열린 뒤 해석 경고 — 알림 상자 「해석 경고 N개」·상태 막대 경고 버튼)을 보이며, (라) 그 뒤에도 쓸 수 있는지
 * (여는 중 덮개가 닫힘·초점이 쓸 수 있는 칸·「예제 열기」가 열림)를 경우 ①~⑧마다 본다. 감사 표는 .runtime/r241/progress.md와 같은 번호.
 * 실제 앱(jsdom·가짜 뷰어)에 진짜 해석 손님(client.ts)과 가짜 Worker — 받은 요청을 진짜 해석 워커 몸통(parse.worker.ts — 가짜 self)에 같은 스레드에서 넘긴다(240차 꼴).
 * 큰 파일은 만들지 않는다(예제를 바꾼 꼴과 메모리에서 만든 짧은 글, ⑦만 메모리의 1 MiB). ⑥ L99999999처럼 실행 블록 한도까지 도는 꼴은 parseGcode 기본 한도(500만)를
 * 이 파일에서만 20만으로 줄인다(fuzz.test 꼴 — 저부하). 경우마다 3초 경주(넘으면 '응답 없음'). R241_TABLE=1이면 끝에 관찰 표를 찍는다.
 * - 고친 것(⑧b): Siemens 식이 글 끝에서 끊기면(값 없는 R1= 등) 해석 경고 까닭이 빈 따옴표 「알 수 없는 글자 ''」였다 — siemens.ts primary가 G-code 식과 같은 「식이 끝났다」로.
 * - 지킴: 나머지 경우는 고치기 전에도 (가)~(라)를 지켰다(③ 50%·90% 잘림은 잘린 자리까지 바른 프로그램이라 경고 없이 일부를 보인다 — 잘림을 알 근거가 없음, 남은 일).
 * (ㄷ) 워커가 던진 글에 브라우저가 붙이는 앞머리(크롬 「Uncaught Error: 」·Firefox·Safari 「Error: 」)가 있어도 번역층(translate — 앱 글을 옮기는 ui 길)이
 * 틀 「{0}: {1}」로 앞머리와 원문을 갈라 원문을 사전에서 옮기는지 — 맞추므로 앱은 앞머리를 떼지 않는다(240차 남은 일).
 */
import { File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
  /** ⑥ L99999999: 실행 블록 한도(기본 max(줄 수 × 20, 500만))까지 도는 꼴 — 이 파일에서만 기본 한도를 20만으로 */
  return { FakeViewer, BLOCK_LIMIT: 200_000 };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});

// 앱은 maxBlocks를 넘기지 않는다(길은 그대로 — 해석 워커 → payload → index → parseGcode). 기본값만 바꾼다
vi.mock('../../src/gcode', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/gcode')>();
  const parseGcode: typeof m.parseGcode = (input, o = {}) => m.parseGcode(input, { maxBlocks: fake.BLOCK_LIMIT, ...o });
  return { ...m, parseGcode };
});

import { NcViewerApp } from '../../src/app/app';
import { looksBinary } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { rng } from '../nc-mutate';
import { memoryBackend } from './recent-memory';

const SAMPLE = ncSampleProgram();
const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
/** 이미 있는 원문(client.ts·sim.ts onerror의 글) */
const PARSE_LOST = '해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
const SIM_LOST = '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
const NO_PATH = /그릴 공구 경로를 찾지 못했습니다/;
/** 끝없는 고리 경고(같은 상태 고리 — 54차 repeatStop, 이동 없는 고리 — 53차 idleStop, 실행 블록 한도) 모두 「끝없는 반복」을 품는다 */
const LOOP = /끝없는 반복/;

// ───────────────────────── 망가진·이상한 입력(모두 메모리에서) ─────────────────────────
/** PNG 머리(서명·IHDR·IEND — NUL 16개) */
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0x10, 0, 0, 0, 0x10, 0x08, 0x06, 0, 0, 0, 0x1f, 0xf3, 0xff, 0x61, 0, 0, 0, 0,
  0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
const STEP = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('part'),'2;1');
FILE_NAME('part.stp','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));
ENDSEC;
DATA;
#1=CARTESIAN_POINT('',(0.,0.,0.));
#2=DIRECTION('',(0.,0.,1.));
ENDSEC;
END-ISO-10303-21;
`;
const DXF = '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0.0\n20\n0.0\n30\n0.0\n11\n10.0\n21\n10.0\n31\n0.0\n0\nENDSEC\n0\nEOF\n';
/** 예제를 앞 r에서 자른다 — 줄 가운데에서 끊기게(줄 끝이면 한 글자씩 뒤로) */
function cut(r: number): Uint8Array {
  let k = Math.floor(SAMPLE.length * r);
  while (SAMPLE[k - 1] === '\n' || SAMPLE[k] === '\n') k++;
  return enc(SAMPLE.slice(0, k));
}
/** 예제 가운데 1 KB를 fill로 덮는다 */
function middle(fill: (i: number) => number): Uint8Array {
  const b = enc(SAMPLE);
  const s = Math.floor(b.length / 2) - 512;
  for (let i = 0; i < 1024; i++) b[s + i] = fill(i);
  return b;
}
const ZEROS = middle(() => 0);
const NOISE = (() => {
  const r = rng(241);
  return middle(() => Math.floor(r() * 256));
})();
/** ⑦ 줄바꿈 없는 1 MiB 한 줄 */
const ONE_LINE = enc('G1 X1 Y1 '.repeat(Math.ceil((1 << 20) / 9)).slice(0, 1 << 20));
const HEAD = '%\nO0001\nG21 G90 G17\nG0 X0 Y0 Z5\nG91\n';

type Want = 'reject' | 'warn' | 'partial' | 'reject|warn' | 'open|warn';
interface Case {
  id: string;
  label: string;
  name: string;
  bytes: Uint8Array;
  want: Want;
  re?: RegExp;
  /** 보인 글(거절 글·해석 경고)에 없어야 할 꼴 */
  not?: RegExp;
}
const CASES: Case[] = [
  { id: '①', label: '빈 파일', name: 'empty.nc', bytes: new Uint8Array(0), want: 'reject', re: /빈 파일입니다/ },
  { id: '②a', label: 'PNG 머리를 .nc 이름으로', name: 'picture.nc', bytes: PNG, want: 'reject', re: /이진 자료/ },
  { id: '②b', label: 'STEP 글을 .nc 이름으로', name: 'model.nc', bytes: enc(STEP), want: 'reject', re: NO_PATH },
  { id: '②c', label: 'DXF 글을 .nc 이름으로', name: 'drawing.nc', bytes: enc(DXF), want: 'reject', re: NO_PATH },
  { id: '②d', label: '글자 hello를 .nc 이름으로', name: 'hello.nc', bytes: enc('hello'), want: 'reject', re: NO_PATH },
  { id: '③a', label: '예제 앞 10%에서 자름(줄 가운데)', name: 'cut10.nc', bytes: cut(0.1), want: 'reject', re: NO_PATH },
  { id: '③b', label: '예제 앞 50%에서 자름(줄 가운데)', name: 'cut50.nc', bytes: cut(0.5), want: 'partial' },
  { id: '③c', label: '예제 앞 90%에서 자름(줄 가운데)', name: 'cut90.nc', bytes: cut(0.9), want: 'partial' },
  { id: '④a', label: '예제 가운데 1 KB를 0바이트로', name: 'zeros.nc', bytes: ZEROS, want: 'reject', re: /이진 자료/ },
  { id: '④b', label: '예제 가운데 1 KB를 임의 바이트로(씨앗 241)', name: 'noise.nc', bytes: NOISE, want: 'reject|warn' },
  { id: '⑤a', label: 'Fanuc WHILE[1]DO1 … END1', name: 'while.nc', bytes: enc(`${HEAD}WHILE[1]DO1\nG1 X1 F100\nEND1\nM30\n%\n`), want: 'warn', re: LOOP },
  { id: '⑤b', label: 'GOTO 고리', name: 'goto.nc', bytes: enc(`${HEAD}N10 G1 X1 F100\nGOTO10\nM30\n%\n`), want: 'warn', re: LOOP },
  { id: '⑤c', label: 'LinuxCNC o-코드 while', name: 'owhile.ngc', bytes: enc('G21 G90 G17\nG0 X0 Y0 Z5\nG91\no100 while [1]\nG1 X1 F100\no100 endwhile\nM2\n'), want: 'warn', re: LOOP },
  { id: '⑤d', label: '제 자신을 부르는 M98', name: 'selfcall.nc', bytes: enc(`${HEAD}M98 P1000\nM30\nO1000\nG1 X1 F100\nM98 P1000\nM99\n%\n`), want: 'warn', re: /부프로그램 호출이 너무 깊음/ },
  {
    id: '⑥a',
    label: '터무니없이 큰 되풀이 수 L99999999',
    name: 'repeat.nc',
    bytes: enc(`${HEAD}M98 P1000 L99999999\nM30\nO1000\nG1 X0.01 F100\nM99\n%\n`),
    want: 'warn',
    re: new RegExp(`실행 블록이 ${fake.BLOCK_LIMIT}개를 넘어 멈춤`),
  },
  { id: '⑥b', label: '터무니없이 큰 수 X1e308·X 400자리', name: 'huge.nc', bytes: enc(`G21 G90\nG0 X0 Y0 Z5\nG1 X1e308 Y0 F100\nG1 X${'9'.repeat(400)} Y1\nG1 X10 Y10\nM30\n`), want: 'warn', re: /너무 커서/ },
  { id: '⑥c', label: '이송 F0', name: 'feed0.nc', bytes: enc('G21 G90\nG1 X10 Y0 F0\nG1 X10 Y10\nM30\n'), want: 'warn', re: /이송 속도\(F\) 없이/ },
  { id: '⑥d', label: '0으로 나눔 식', name: 'div0.nc', bytes: enc('G21 G90\nG0 X0 Y0 Z5\n#1=1/0\nG1 X#1 Y5 F100\nG1 X10 Y10\nM30\n'), want: 'warn', re: /0으로 나눔/ },
  // 한 줄이 한 블록 — 낱말이 겹쳐 마지막 값만 남는 이동 하나이고, 첫 이동은 시작 자리를 모르는 채라 그리지 않아 「그릴 공구 경로를 찾지 못했습니다」(1회 관찰 — 91ms)
  { id: '⑦', label: '줄바꿈 없는 1 MiB 한 줄', name: 'oneline.nc', bytes: ONE_LINE, want: 'reject', re: NO_PATH },
  {
    id: '⑧a',
    label: 'Heidenhain 머리에 깨진 몸',
    name: 'broken.h',
    bytes: enc('0 BEGIN PGM BROKEN MM\n1 BLK FORM 0.1 Z X+0 Y+0 Z-20\n2 BLK FORM 0.2 X+100 Y+100 Z+0\n3 TOOL CALL 1 Z S3000 F500\n4 L X+10 Y+10 Z+5 R0 FMAX\n5 L Z-2 F200\n6 L X+90 ?? junk ##\n7 CC X+50 Y+\n8 C X+ DR\n9 G01 X10 #[\n@@@@\n'),
    want: 'warn',
  },
  {
    id: '⑧b',
    label: 'Siemens 머리에 깨진 몸',
    name: 'broken.mpf',
    bytes: enc('%_N_BROKEN_MPF\n;$PATH=/_N_MPF_DIR\nG90 G0 X0 Y0 Z5\nG1 X10 F100\nR1=\nCYCLE81(\nG1 X=AC( Y=IC(5\nIF R1== GOTOF\n@@@@\nM30\n'),
    want: 'warn',
    // 241차(고침): 식이 글 끝에서 끊기면(R1=) 까닭이 빈 따옴표 「알 수 없는 글자 ''」였다(1회 관찰 — 모두 2번) — G-code 식과 같은 「식이 끝났다」로
    re: /5번 줄: 읽을 수 없는 블록 — 식이 끝났다/,
    not: /알 수 없는 글자 ''/,
  },
];

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로 ─────────────────────────
/** 해석 워커 전역(self) 흉내: 보내기는 그 요청을 받은 가짜 Worker의 onmessage로(끝낸 워커면 버림) */
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown): void {
    const w = this.to;
    if (w && !w.terminated) w.onmessage?.({ data: msg });
  },
};
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  /** 처리기가 던진 것(워커 안 처리 안 된 오류 — 브라우저는 앞머리를 붙여 메인 error로 넘긴다) */
  readonly threw: unknown[] = [];
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: unknown): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    // 워커 스레드가 받는 것처럼 다음 시계 차례에
    setTimeout(() => {
      if (this.terminated) return;
      parseScope.to = this;
      try {
        parseScope.onmessage!({ data: msg });
      } catch (e) {
        this.threw.push(e);
        this.onerror?.(new ErrorEvent('error', { message: `Uncaught ${(e as Error).name}: ${(e as Error).message}`, cancelable: true }));
      } finally {
        parseScope.to = null;
      }
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

/** 처리 안 된 오류·약속 거부(경우마다 셈) */
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 경우마다 관찰(R241_TABLE=1이면 끝에 찍는다) */
const rows: string[] = [];

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** p가 ms 안에 끝나는지(멈춘 약속이면 '응답 없음') */
function within<T>(p: Promise<T>, ms: number): Promise<T | '응답 없음'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<'응답 없음'>((r) => (timer = setTimeout(() => r('응답 없음'), ms)))]).finally(() => clearTimeout(timer));
}
/** 초점이 쓸 수 있는 칸에 있는지(문서·숨은 칸·inert 칸이 아님) */
const usable = (el: Element | null): boolean => !!el && el !== document.body && el.isConnected && !el.closest('[hidden],[inert]');
const shown = (sel: string): HTMLElement | null => {
  const el = document.querySelector<HTMLElement>(sel);
  return el && !el.hidden ? el : null;
};
const toastText = (): string => [...document.querySelectorAll('.toast')].map((t) => t.textContent ?? '').join(' | ');
const docWarnings = (app: NcViewerApp): string[] => (app as unknown as { doc: { scene: { warnings?: string[] } } | null }).doc?.scene.warnings ?? [];

interface Seen {
  result: boolean | '응답 없음';
  ms: number;
  uncaught: string[];
  threw: number;
  kind: 'reject' | 'warn' | 'open' | 'none';
  /** 보인 글(거절이면 오류 칸·알림 상자, 경고면 알림 상자 글과 앞 경고 둘) */
  text: string;
  /** 거절 글을 담은 칸의 role(시작 화면 오류 칸·알림 상자) */
  role: string | null;
  /** 상태 막대 경고 버튼이 보였는가 */
  stWarn: boolean;
  error: string | null;
  busy: boolean;
  overlay: boolean;
  focus: string;
  usable: boolean;
  moves: number;
  warnings: string[];
  sample: boolean;
}

/** 파일을 고른 것처럼 열고(열기 칸에 초점을 둔 채) 관찰한 뒤, 같은 앱에서 예제를 연다 */
async function openCase(app: NcViewerApp, c: Case): Promise<Seen> {
  const before = uncaught.length;
  document.querySelector<HTMLElement>('.start:not([hidden]) .dropzone')?.focus();
  const t0 = performance.now();
  const result = await within(app.openFile(new NodeFile([c.bytes as Uint8Array<ArrayBuffer>], c.name) as unknown as File), 3000);
  const ms = performance.now() - t0;
  // 처리 안 된 약속 거부는 다음 시계 차례에 알려진다(한 번 — 조건 기다림이 아니라 알림 차례)
  await new Promise((r) => setTimeout(r, 0));
  const st = app.state();
  const err = shown('.start-error');
  const errorToast = document.querySelector('.toast.error');
  const kind: Seen['kind'] = result === true ? (st.warnings > 0 ? 'warn' : 'open') : result === false && (err || errorToast) ? 'reject' : 'none';
  const holder = kind === 'reject' ? (err ?? errorToast) : null;
  const a = document.activeElement;
  const seen: Seen = {
    result,
    ms,
    uncaught: uncaught.slice(before),
    threw: FakeWorker.made.reduce((n, w) => n + w.threw.length, 0),
    kind,
    text: holder ? (holder.textContent ?? '') : kind === 'warn' ? `${toastText()} || ${docWarnings(app).slice(0, 2).join(' / ')}` : '',
    role: holder?.getAttribute('role') ?? null,
    stWarn: !!shown('.st-warn'),
    error: st.error,
    busy: st.busy,
    overlay: !document.querySelector<HTMLElement>('.busy')!.hidden,
    focus: a ? `${a.tagName.toLowerCase()}${a.className ? `.${String(a.className).split(' ')[0]}` : ''}` : '-',
    usable: usable(a),
    moves: st.moves,
    warnings: docWarnings(app),
    sample: false,
  };
  const s = await within(app.openSample(), 3000);
  seen.sample = s === true && app.state().docName === NC_SAMPLE_NAME && !app.state().busy;
  rows.push(
    `${c.id}\t${Math.round(ms)}ms\t미처리 ${seen.uncaught.length}·던짐 ${seen.threw}\t${kind}\t${seen.text.replace(/\s+/g, ' ').slice(0, 170)}\t덮개 ${seen.overlay ? '남음' : '닫힘'}·초점 ${seen.focus}${seen.usable ? '' : '(못 씀)'}·이동 ${seen.moves}·경고 ${seen.warnings.length}·예제 ${seen.sample ? '열림' : '안 열림'}`,
  );
  return seen;
}

let fullMoves = 0;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 238~240차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  // 해석 워커 몸통: 모듈이 처음 읽힐 때의 self에 처리기를 단다(240차 꼴)
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  if (process.env.R241_TABLE) console.info(`241차 관찰 표\n${rows.join('\n')}`);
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
  FakeWorker.made = [];
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('입력 꼴(미리 확인)', () => {
  it('잘린 셋은 줄 가운데에서 끊기고, 0바이트 덮개는 이진으로·임의 바이트 덮개는 글로 보인다(앞 4 KB NUL 셈 — looksBinary)', () => {
    for (const r of [0.1, 0.5, 0.9]) {
      const t = new TextDecoder().decode(cut(r));
      expect([t.endsWith('\n'), t.length > 0, t.length < SAMPLE.length]).toEqual([false, true, true]);
    }
    expect(SAMPLE.length).toBeGreaterThan(1024 + 64);
    expect([looksBinary(ZEROS), looksBinary(NOISE), looksBinary(PNG), ONE_LINE.length, ONE_LINE.includes(10)]).toEqual([true, false, true, 1 << 20, false]);
  });
});

describe('실제 앱: 망가진·이상한 파일을 열어도 (가) 끝나고 (나) 처리 안 된 오류가 없고 (다) 글을 보이고 (라) 그 뒤에도 쓸 수 있다', () => {
  it('기준: 온전한 예제는 열리고 경고가 없다(③ 잘린 셋의 이동 수를 견줄 값)', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    fullMoves = app.state().moves;
    expect([fullMoves > 20, app.state().warnings, app.state().busy]).toEqual([true, 0, false]);
  });

  for (const c of CASES)
    it(`${c.id} ${c.label}`, async () => {
      const app = makeApp();
      const s = await openCase(app, c);
      // (가) 정해진 시간 안에 끝남(멈춘 약속 없음)
      expect([s.result === '응답 없음', s.ms < 3000]).toEqual([false, true]);
      // (나) 처리 안 된 오류·약속 거부 0, 워커 처리기 던짐 0(해석 오류는 오류 응답으로)
      expect([s.uncaught, s.threw]).toEqual([[], 0]);
      // (다) 사용자가 알아볼 글
      const kinds = c.want === 'partial' ? ['open', 'warn'] : c.want.split('|');
      expect(kinds).toContain(s.kind);
      if (s.kind === 'reject') {
        // 시작 화면 오류 칸(role=alert)에 「이름: 까닭」 — 마지막 오류(state().error)도 있음
        expect([s.role, s.text.startsWith(`${c.name}: `), /[가-힣]/.test(s.text.slice(c.name.length)), s.error === null]).toEqual(['alert', true, true, false]);
        if (c.re) expect(s.text).toMatch(c.re);
      }
      if (s.kind === 'warn') {
        // 열린 뒤 해석 경고: 알림 상자 「해석 경고 N개 — …」와 상태 막대 경고 버튼, 그 경고 글
        expect([s.text.includes('해석 경고'), s.stWarn]).toEqual([true, true]);
        if (c.re) expect(s.warnings.join('\n')).toMatch(c.re);
      }
      if (c.not) expect(`${s.text}\n${s.warnings.join('\n')}`).not.toMatch(c.not);
      if (c.want === 'partial') expect([s.moves > 0, s.moves < fullMoves]).toEqual([true, true]);
      if (s.kind !== 'reject') expect(s.moves).toBeGreaterThan(0);
      // (라) 덮개 닫힘·초점이 쓸 수 있는 칸·그 뒤 예제가 열림
      expect([s.busy, s.overlay, s.usable, s.sample]).toEqual([false, false, true, true]);
    });

  it('①′ 문서가 열린 채 빈 파일을 열면 알림 상자(role=alert)에 글 — 열린 문서·덮개·초점은 그대로 쓸 수 있다', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    const s = await openCase(app, { ...CASES[0]!, id: '①′' });
    expect([s.result, s.kind, s.role, s.text.includes('empty.nc'), /빈 파일입니다/.test(s.text), s.moves]).toEqual([false, 'reject', 'alert', true, true, fullMoves]);
    expect([s.uncaught, s.threw, s.busy, s.overlay, s.usable, s.sample]).toEqual([[], 0, false, false, true, true]);
  });
});

describe('(ㄷ) 워커가 던진 글의 앞머리와 번역층', () => {
  it('「Uncaught Error: 」·「Error: 」가 붙은 워커 멈춤 글도 틀 「{0}: {1}」로 원문을 갈라 다섯 언어 사전 값으로 옮긴다 — 앱은 앞머리를 떼지 않는다', async () => {
    const { translate } = await import('../../site/i18n.mjs');
    const catalogs: Record<string, Record<string, string>> = {
      en: (await import('../../site/locales/en.json')).default,
      ja: (await import('../../site/locales/ja.json')).default,
      'zh-CN': (await import('../../site/locales/zh-CN.json')).default,
      de: (await import('../../site/locales/de.json')).default,
    };
    // 오류 칸·알림 상자의 글: mix`${파일}: ${까닭}`(파일 자리는 사용 영역 글자 U+E000 — i18n.ts mixed)을 ui 길(잡은 앱 글도 옮김)로
    const FILE = String.fromCharCode(0xe000);
    for (const [lang, cat] of Object.entries(catalogs))
      for (const head of ['Uncaught Error: ', 'Error: ']) {
        const parse = translate(`${FILE}: ${head}${PARSE_LOST}`, lang, true);
        expect([/[가-힣]/.test(parse), parse.includes(cat[PARSE_LOST]!), parse.startsWith(FILE)]).toEqual([false, true, true]);
        // 깎기: sim.ts fail 「시뮬레이션을 계산하지 못했습니다: {0}」 + 까닭(statusText uiText·알림 상자 mixSpan ui)
        const sim = translate(`시뮬레이션을 계산하지 못했습니다: ${head}${SIM_LOST}`, lang, true);
        expect([/[가-힣]/.test(sim), sim.includes(cat[SIM_LOST]!)]).toEqual([false, true]);
      }
  });
});
