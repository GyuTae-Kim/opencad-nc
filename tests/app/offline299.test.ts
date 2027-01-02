// @vitest-environment jsdom
/**
 * 299차: 오프라인·끊긴 네트워크 견딤 — 한 번 연 뒤 네트워크 없이 다시 열거나 열린 채 끊겼을 때(공작 기계 옆·현장·지하철의 휴대폰). 표 번호는 .runtime/r299/progress.md 1A 표와 같다.
 * - 소스 글(빌드 없이 돈다): src의 늦게 받는 조각 자리(`import(`)·워커 자리가 표와 같고, 그 조각이 모두 서비스 워커의 처음 설치 때 담기(PRECACHE)에 든다 —
 *   tools/site.mjs offline에 담기를 거르는 규칙(precache·lazy·staticDirs)이 없어 dist 전부를 담는다(빌드한 꼴의 파일 목록으로 site-kit serviceWorkerValues를 돌려 본다).
 *   dist/sw.js가 있으면(로컬 빌드 — CI 시험 조각에는 없다) 그 PRECACHE와 dist 목록도 견준다.
 * - 실제 앱(jsdom): navigator.onLine 거짓(파일 끝에 되돌린다)·fetch 거절·늦은 조각 받기 실패(가짜 공장 — loadfail211 꼴)·받지 못한 워커 파일(글 없는 Event('error') — swupdate289 꼴).
 *   서비스 워커가 그 쪽을 맡기 전(첫 방문 설치 중 끊김)·맡을 수 없는 곳(다른 앱 안 브라우저·비공개 창)에서만 조각 받기가 실패한다 — 그때 보이는 글(영어 원문·빈 글·엉뚱한 까닭 0,
 *   「인터넷 연결이 끊겨 …연결되면 다시」 꼴)·처리 안 된 거절 0·끊긴 동안 「새로 고침」 0(다시 누르면 다시 받기)·로컬 파일·최근 문서는 끊긴 채 열림을 단언한다. 어긴 것은 목록으로 모아 한 번에 낸다.
 * - 고친 것: X1 끊겨 워커 파일을 못 받음이 「새 버전 … 새로 고친 뒤」였다(protocol.ts workerFault) · X2 조각 받기 실패 글에 연결 까닭이 없었다(dom.ts failText) ·
 *   X3 끊긴 채 누른 다시 시도의 또 실패가 「새로 고침」(서비스 워커가 맡지 않은 쪽은 브라우저의 연결 없음 쪽으로 — 연 문서를 잃음)이었다(dom.ts failAction) ·
 *   X3b 그 또 실패가 탭 몸통에서 다시 읽히지 않았다(실패 글 열쇠에 누른 수) · 끊긴 동안 띄운 실패 알림이 연결 뒤 받아도 남았다(dom.ts loadDone).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serviceWorkerValues } from 'opencad-site-kit/pwa/sw-plugin';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { offline } from '../../tools/site.mjs';

const ctl = vi.hoisted(() => ({
  fail: new Set<string>(),
  error: (): Error => new TypeError('Failed to fetch dynamically imported module: https://x.test/app/assets/chunk-x.js'),
}));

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
// 늦게 받는 조각: 이름이 ctl.fail에 있는 동안 받기 실패(던진 공장은 캐시되지 않아 다시 받기가 공장을 다시 부른다 — 조각마다 「실패 → 받기」를 한 시험 안에서 한 번)
vi.mock('../../src/app/shortcuts', async (importOriginal) => {
  if (ctl.fail.has('shortcuts')) throw ctl.error();
  return importOriginal();
});
vi.mock('../../src/app/sim', async (importOriginal) => {
  if (ctl.fail.has('sim')) throw ctl.error();
  return importOriginal();
});
vi.mock('../../src/view/sample', async (importOriginal) => {
  if (ctl.fail.has('sample')) throw ctl.error();
  return importOriginal();
});

import { NcViewerApp } from '../../src/app/app';
import { measureFailText } from '../../src/app/core';
import { parseForView } from '../../src/app/payload';
import { workerFault, type NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱의 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
function filesUnder(dir: string, ext: RegExp): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? filesUnder(`${dir}/${n}`, ext) : ext.test(n) ? [`${dir}/${n}`] : []));
}
/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));

/** 1A 표 N·G: 늦게 받는 조각 자리(파일 → 받는 모듈 → 빌드가 내는 조각 이름 머리) — 새 자리는 판정과 함께 표에 */
const LATE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  // G코드 사전 「재생」(?demo=): 사전 예제 조각(view/demos — site/gcode/demos.json)도 누를 때 받는다 — 빌드한 다른 조각처럼 처음 설치 때 담긴다
  // 유입 ④-1: 주소로 열기 상자 둘(url-dialog — 다른 사이트 확인 창·「주소로 열기」, 스타일은 단축키 창 CSS 조각을 같이 씀)도 열 때 받는다 — 처음 설치 때 담긴다
  // 유입 ④-2: 공유용 HTML 만들기(share-file — site-kit 공유 모듈과 요소 원문을 품어 크다)도 누를 때 받는다
  // 유입 ⑤: 위챗 알림 띠(site-kit wechat)는 위챗 안 브라우저일 때만 받는다(위챗 밖 첫 화면 JS 밖)
  'src/app/app.ts': {
    'opencad-site-kit/wechat': 'wechat',
    '../view/sample': 'sample',
    '../view/demos': 'demos',
    './url-dialog': 'url-dialog',
    './share-file': 'share-file',
    // 583차: 놓은 폴더 열기(folder)는 폴더를 놓을 때
    './folder': 'folder',
    './sim': 'sim',
    './shortcuts': 'shortcuts',
  },
  // 583차: 섞인 폴더의 판끼리 줄
  // 588차: 한꺼번에 인쇄·저장(set-sheet)은 단추를 누를 때
  // 642차: 소재 고르기의 인쇄
  'src/app/buy-ui.ts': { './sheet': 'sheet' },
  // 643차: 돌리기 전 확인과 그 인쇄
  'src/app/check-ui.ts': { './sheet': 'sheet' },
  'src/app/compare-set.ts': { './compare-panel': 'compare-panel', './set-sheet': 'set-sheet' },
  'src/app/core.ts': { './viewer-ui': 'viewer-ui', './notices': 'notices', 'opencad-viewer3d': 'index', 'opencad-viewer3d/viewcube': 'viewcube', './measure-tools': 'measure-tools' },
  // 639차: 견적 상자의 인쇄
  'src/app/cost-ui.ts': { './sheet': 'sheet' },
  // 650차: 지은 포켓의 귀를 남은 살 깎기로 이을 때(공구 탭과 같은 조각)
  'src/app/craft-ui.ts': { './kit-ui': 'kit-ui' },
  // 574차: 표 CSV·깎은 모양 STL 만들기(export-data)는 저장 단추를 누를 때 받는다
  // 615차: 줄 고치기를 처음 누를 때 받는 조각(처음 설치 때 담긴다)
  // 624차: 옮기고 돌리기 단추를 누를 때 받는 조각
  // 622차: 반경 보정을 켠 밀링 프로그램을 열 때 시간 재는 조각(comp-time)
  // 630차: 선반 프로그램을 합치는 단추를 누를 때 받는 조각
  'src/app/doc-late.ts': { './comp-time': 'comp-time', './edit-ui': 'edit-ui', './craft-ui': 'craft-ui', './place-ui': 'place-ui', './number-ui': 'number-ui', './join-turn-ui': 'join-turn-ui', './join-ui': 'join-ui', './unfold-ui': 'unfold-ui', './feeds-ui': 'feeds-ui', './power-ui': 'power-ui', './gauge-ui': 'gauge-ui', './finish-ui': 'finish-ui', './tour-ui': 'tour-ui', './restart-ui': 'restart-ui', './export-data': 'export-data' },
  // 639차: 견적을 엑셀로 저장할 때만
  'src/app/export-data.ts': { './xlsx': 'xlsx' },
  // 583차: 놓은 폴더 둘을 견줄 때(compare-set은 compare-ui 조각 안)
  'src/app/folder.ts': { './compare-ui': 'compare-ui', './compare-panel': 'compare-panel', './compare-set': 'compare-ui' },
  'src/app/i18n.ts': { '../../site/locales/en.json': 'en', '../../site/locales/ja.json': 'ja', '../../site/locales/zh-CN.json': 'zh-CN', '../../site/locales/de.json': 'de' },
  // 638차: 기계에 걸 차례 상자와 그 인쇄. 639차: 견적 상자. 640차: 공구 바꿔 보기 상자와 그 인쇄
  // 641차: 남은 살 깎기 상자와 그 인쇄
  // 642차: 소재 고르기 상자와 그 인쇄
  'src/app/kit-ui.ts': { './rest-ui': 'rest-ui', './swap-ui': 'swap-ui', './buy-ui': 'buy-ui', './cost-ui': 'cost-ui', './queue-ui': 'queue-ui' },
  // 575차: 견주기 탭(compare-ui)은 견줄 파일을 고를 때 받는다
  // 577차: 판재 견주기(compare-panel)는 판재에서 견줄 파일을 고를 때, 작업 시트(sheet)는 단추를 누를 때
  // 645차: 자리마다의 원점(seat-ui)은 작업 좌표계를 여럿 쓰는 문서의 정보 탭을 그릴 때
  // 618차: 기계의 이동 범위(reach-ui)는 점검 단추를 누를 때. 620차: 옮기기 점검(port-ui)도
  // 591차: 목표 모양과 견주기(target-ui)는 STL을 고를 때
  'src/app/panel-info.ts': { './compare-ui': 'compare-ui', './compare-panel': 'compare-panel', './target-ui': 'target-ui', './kit-ui': 'kit-ui', './hole-ui': 'hole-ui', './reach-ui': 'reach-ui', './seat-ui': 'seat-ui', './port-ui': 'port-ui', './check-ui': 'check-ui', './sheet': 'sheet' },
  'src/app/panel.ts': { './panel-info': 'panel-info' },
  'src/app/queue-ui.ts': { './sheet': 'sheet' },
  'src/app/rest-ui.ts': { './sheet': 'sheet' },
  // 634차: 작업 시트에 동력과 토크를 실을 때만
  'src/app/sim.ts': { './power-ui': 'power-ui' },
  'src/app/swap-ui.ts': { './sheet': 'sheet' },
  // 625차: 옮기고 돌리기 상자의 「여러 프로그램을 한 파일로 합치기」를 누를 때 받는 조각
};
/** 워커 자리(G5·N9·N10) */
const WORKERS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'src/app/client.ts': { '../worker/parse.worker.ts': 'parse.worker' },
  // 661차: 3D 모형에서 짓기(모형을 열 때)
  'src/app/craft-solid-ui.ts': { '../worker/solid.worker.ts': 'solid.worker' },
  // 641차: 남은 살 깎기(단추를 누를 때)
  'src/app/rest-ui.ts': { '../worker/rest.worker.ts': 'rest.worker' },
  // 590차: 깎은 모양 견주기(견주기를 켤 때)
  'src/app/shape-ui.ts': { '../worker/shape.worker.ts': 'shape.worker' },
  'src/app/sim.ts': { '../worker/sim.worker.ts': 'sim.worker' },
  // 640차: 공구를 바꿔 깎은 모양(단추를 누를 때)
  'src/app/swap-ui.ts': { '../worker/shape.worker.ts': 'shape.worker' },
};
/** 처음 설치 때 담지 않는 파일(site-kit defaultPrecacheable — 앱이 쓰지 않는 것) */
const SKIP = /\.map$|^(?:sw\.js|sitemap\.xml|robots\.txt|\.nojekyll|og-opencad\.jpg)$/;
const pageUrl = (f: string): string => (f === 'index.html' ? './' : f.endsWith('/index.html') ? f.slice(0, -'index.html'.length) : f);
const LANGS = ['en', 'ja', 'zh-CN', 'de'];

/** 고친 뒤 끊긴 때의 글(X1·X2)과 연결된 때의 글(211·289차 그대로) */
const WORKER_OFF = '인터넷 연결이 끊겨 워커를 받지 못했습니다. 연결되면 다시 하십시오.';
const WORKER_GONE = '워커를 받지 못했습니다. 앱의 새 버전이 나왔을 수 있으니 새로 고친 뒤 다시 하십시오.';
const offText = (name: string): string => `인터넷 연결이 끊겨 ${name}을(를) 불러오지 못했습니다. 연결되면 다시 시도하십시오.`;
const onText = (name: string): string => `${name}을(를) 불러오지 못했습니다.`;
/** 끊긴 때 화면 글에 섞이면 안 되는 것: 브라우저 영어 원문·엉뚱한 까닭(새 판·메모리)·빈 값 */
const WRONG = /Failed to fetch|dynamically imported|Importing a module|NetworkError|Load failed|메모리|새 버전|새로 고친|undefined|NaN/;

describe('299차 (A) 오프라인 — 소스 글(빌드 없이)', () => {
  it('늦게 받는 조각·워커 자리가 표와 같고 모두 처음 설치 때 담긴다(offline에 거르는 규칙 0 → 빌드한 꼴 목록이 빠짐없이 PRECACHE)', () => {
    const bad: string[] = [];
    const late: Record<string, Record<string, string>> = {};
    const workers: Record<string, Record<string, string>> = {};
    for (const f of filesUnder('src', /\.ts$/))
      for (const l of codeLines(f)) {
        for (const m of l.matchAll(/(typeof )?import\((['"])([^'"]+)\2\)/g)) if (!m[1]) (late[f] ??= {})[m[3]!] = LATE[f]?.[m[3]!] ?? '표 밖';
        for (const m of l.matchAll(/new Worker\(new URL\((['"])([^'"]+)\1/g)) (workers[f] ??= {})[m[2]!] = WORKERS[f]?.[m[2]!] ?? '표 밖';
      }
    if (JSON.stringify(late) !== JSON.stringify(LATE)) bad.push(`(나) import( 자리 ${JSON.stringify(late)} — 표 ${JSON.stringify(LATE)}(새 자리는 판정과 함께 표에)`);
    if (JSON.stringify(workers) !== JSON.stringify(WORKERS)) bad.push(`(가)(나) 워커 자리 ${JSON.stringify(workers)} — 표 ${JSON.stringify(WORKERS)}`);
    // 담기를 거르는 규칙이 없다(source·version만) — 있으면 그 규칙이 늦은 조각을 빼는지 이 표로 다시 판정한다
    if (JSON.stringify(Object.keys(offline).sort()) !== '["source","version"]') bad.push(`(나) tools/site.mjs offline 설정 ${Object.keys(offline).join(', ')} — 담기 규칙이 생김(늦은 조각이 빠지는지 판정)`);
    // 빌드한 꼴의 dist 목록(조각 이름 = 머리 + 지문): 첫 화면 쪽·JS·CSS·앱 정보·아이콘·늦은 조각·워커·사전 + 담지 않는 파일
    const chunks = [...Object.values(LATE), ...Object.values(WORKERS)].flatMap((o) => Object.values(o)).map((p) => `assets/${p}-AbC123.js`);
    const files = [
      ...chunks,
      'assets/index-First1.js',
      'assets/index-First1.css',
      'assets/shortcuts-AbC123.css',
      'assets/sample-AbC123.js.map',
      'index.html',
      ...LANGS.flatMap((l) => [`${l}/index.html`, `${l}/manifest.webmanifest`]),
      'manifest.webmanifest',
      'favicon.svg',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'sw.js',
      'sitemap.xml',
      'robots.txt',
      '.nojekyll',
      'og-opencad.jpg',
    ].sort();
    const pre = new Set(serviceWorkerValues(files, () => '', offline).precache);
    const missing = files.filter((f) => !SKIP.test(f) && !pre.has(pageUrl(f)));
    if (missing.length) bad.push(`(가)(나) 처음 설치 때 담지 않는 파일: ${missing.join(', ')}`);
    const extra = files.filter((f) => SKIP.test(f) && pre.has(pageUrl(f)));
    if (extra.length) bad.push(`쓰지 않는 파일을 담음: ${extra.join(', ')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  // 로컬 빌드가 있으면 그 산출물끼리(빌드가 늘 끝 차례에 한 번 — 이 시험은 빌드하지 않는다). 333차(B — 건너뛰는 시험 감사): CI 시험 조각은 빌드 전이라
  // 위 시험 안 `if (dist/sw.js 있음)` 갈래로 조용히 넘어가 CI 로그 skipped에도 잡히지 않았다 — 따로 떼어 skipIf로 드러낸다(빌드 산출물끼리 견줌이라 픽스처로 바꿀 수 없음)
  const HAS_DIST = existsSync(join(ROOT, 'dist/sw.js'));
  it.skipIf(!HAS_DIST)('로컬 빌드가 있으면 dist/sw.js PRECACHE = dist 목록이고 늦은 조각·워커 조각이 dist에 있다(빌드 전 CI 조각은 건너뜀)', () => {
    const bad: string[] = [];
    const m = /^const PRECACHE = (\[.*\]);$/m.exec(read('dist/sw.js'));
    const got = new Set<string>(m ? (JSON.parse(m[1]!) as string[]) : []);
    const dist = filesUnder('dist', /./).map((f) => f.slice('dist/'.length));
    const want = dist.filter((f) => !SKIP.test(f)).map(pageUrl);
    const lost = want.filter((u) => !got.has(u));
    const stray = [...got].filter((u) => !want.includes(u));
    if (!m || lost.length || stray.length) bad.push(`dist/sw.js PRECACHE ↔ dist: 빠짐 [${lost.join(', ')}] · 없는 것 [${stray.join(', ')}]`);
    for (const p of new Set([...Object.values(LATE), ...Object.values(WORKERS)].flatMap((o) => Object.values(o))))
      if (!dist.some((f) => f.startsWith(`assets/${p}-`) && f.endsWith('.js'))) bad.push(`dist에 조각 ${p}-*.js 없음`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('알림 자리와 글: 측정 도구는 연결 상태 글(N1), 세 워커는 workerFault(N9·N10·590차) — 끊긴 때·연결된 때 글과 네 언어(영어 원문·한국어 남음 0)', async () => {
    const bad: string[] = [];
    if (!read('src/app/app.ts').includes('measureFailText(navigator.onLine !== false)')) bad.push('N1 측정 도구 받기 실패 글이 연결 상태를 보지 않음');
    for (const f of ['src/app/client.ts', 'src/app/shape-ui.ts', 'src/app/sim.ts']) if (!read(f).includes('workerFault(ev, ')) bad.push(`${f}: 워커 받기 실패 글이 workerFault가 아님`);
    if (!/인터넷 연결이 끊겨/.test(measureFailText(false)) || !/연결되면/.test(measureFailText(false))) bad.push(`N1 끊긴 때 글 「${measureFailText(false)}」`);
    const { translate } = await import('../../site/i18n.mjs');
    const texts = [WORKER_OFF, ...['키보드 단축키', '깎기', '정보', '예제 열기', '3D 보기', '가상 커서', '소재 깎기'].map(offText)];
    for (const l of LANGS)
      for (const t of texts) {
        const v = translate(t, l, true);
        if (/[가-힣]/.test(v) || v === t) bad.push(`(마) ${l}: 「${t}」 → 「${v}」`);
      }
    expect(bad, bad.join('\n')).toEqual([]);
  });
});

// ───────────────────────── 실제 앱(navigator.onLine 거짓·가짜 Worker) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
/** 해석 워커는 받은 요청을 해석해 돌려준다(missing이면 브라우저처럼 워커 파일을 받지 못한 글 없는 error). 깎기 워커는 조용히 둔다 */
class FakeWorker {
  static missing = false;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: Posted): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    const missing = FakeWorker.missing;
    setTimeout(() => {
      if (this.terminated) return;
      if (missing) this.onerror?.(new Event('error', { cancelable: true }));
      else this.onmessage?.({ data: { id: msg.id, type: 'done', result: parseForView(msg.name!, new Uint8Array(msg.bytes!), msg.nc ?? {}, () => {}, []) } });
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const PROG = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 끊김 흉내(navigator.onLine — 브라우저가 확실히 아는 끊김만 거짓) */
const net = { offline: false };

/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 알림 상자 가운데 첫 마디 글이 text인 알림 */
const toastsWith = (text: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')].filter((t) => t.firstChild?.textContent === text);
const actOf = (t: HTMLElement | undefined): string | null | undefined => t?.querySelector('.toast-act')?.textContent;
const allToasts = (): string => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')].map((t) => t.textContent).join(' | ');

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 다시 읽기(location.reload) 셈 — jsdom 가상 콘솔의 「Not implemented: navigation」(swupdate289 꼴). 그 밖 글은 원래 듣개로 */
const reloads: string[] = [];
let forward: ((e: Error) => void)[] = [];
const onJsdom = (e: Error): void => {
  if (/navigation/.test(e.message)) reloads.push(e.message);
  else for (const f of forward) f(e);
};
type VirtualConsole = {
  on(t: string, f: (e: Error) => void): void;
  off(t: string, f: (e: Error) => void): void;
  listeners(t: string): ((e: Error) => void)[];
  removeAllListeners(t: string): void;
};
const vconsole = (globalThis as unknown as { jsdom?: { virtualConsole?: VirtualConsole } }).jsdom?.virtualConsole;

function makeApp(store = new RecentStore(memoryBackend())): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: store });
}

beforeAll(async () => {
  // 가짜 공장 뒤 원래 조각을 미리 평가해 둔다(ci-guard 5번 — 공장이 받기를 허락할 때 바로 준다), 앱이 기다리지 않고 받는 조각도
  await Promise.all(['../../src/app/shortcuts', '../../src/app/sim', '../../src/view/sample'].map((m) => vi.importActual(m)));
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  // 19번: 끊김 흉내는 이 문서의 navigator에만(파일 끝에 지워 원래 getter로)
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !net.offline });
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
  forward = vconsole?.listeners('jsdomError') ?? [];
  vconsole?.removeAllListeners('jsdomError');
  vconsole?.on('jsdomError', onJsdom);
});
afterAll(() => {
  net.offline = false;
  delete (navigator as unknown as Record<string, unknown>).onLine;
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  vconsole?.off('jsdomError', onJsdom);
  for (const f of forward) vconsole?.on('jsdomError', f);
  forward = [];
});

describe('299차 (A) 오프라인 — 실제 앱(끊긴 네트워크)', () => {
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
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
    vi.stubGlobal('Worker', FakeWorker);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    FakeWorker.missing = false;
    ctl.fail.clear();
    net.offline = false;
    uncaught.length = 0;
    reloads.length = 0;
    localStorage.clear();
    history.replaceState(null, '', '/');
  });
  afterEach(() => {
    net.offline = false;
    FakeWorker.missing = false;
    ctl.fail.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('X1·L1·L2·D1: 워커 파일을 끊겨 못 받으면 연결 까닭(새 판·메모리 아님)·다시 하면 다시 받음, 로컬 파일·최근 문서는 끊긴 채 열림, ?open= 링크는 네트워크 오류 글(290차)', async () => {
    const bad: string[] = [];
    const store = new RecentStore(memoryBackend());
    await store.add('recent.nc', bytes(PROG));
    const app = makeApp(store);
    const startError = document.querySelector<HTMLElement>('.start-error')!;
    net.offline = true;
    // X1(N9): 서비스 워커가 맡기 전 끊겨 해석 워커 파일을 받지 못함(글 없는 error) — 고치기 전에는 289차 「새 버전 … 새로 고친 뒤」
    FakeWorker.missing = true;
    if (await app.openBuffer('w.nc', bytes(PROG))) bad.push('X1 워커 없이 열림');
    if (app.state().error !== `w.nc: ${WORKER_OFF}`) bad.push(`X1 끊겨 워커 파일 못 받음 글 「${app.state().error}」`);
    if (startError.hidden || WRONG.test(startError.textContent ?? '') || startError.getAttribute('role') !== 'alert') bad.push(`X1 시작 화면 오류 칸 「${startError.textContent}」 hidden ${startError.hidden} role ${startError.getAttribute('role')}`);
    if (app.state().busy) bad.push('X1 덮개가 남음');
    // 함수 그대로(깎기 워커도 같은 함수 — N10): 끊긴 때·연결된 때, 던진 오류(글 든 ErrorEvent)는 그 글
    const gone = new Event('error');
    if (workerFault(gone, 'x') !== WORKER_OFF) bad.push(`X1 workerFault 끊김 「${workerFault(gone, 'x')}」`);
    net.offline = false;
    if (workerFault(gone, 'x') !== WORKER_GONE) bad.push(`(바) workerFault 연결됨 「${workerFault(gone, 'x')}」`);
    if (workerFault(new ErrorEvent('error', { message: 'boom' }), 'x') !== 'boom') bad.push('던진 오류 글이 바뀜');
    // 연결된 때 워커 파일을 못 받으면 289차 글 그대로(새 판 배포 뒤 옛 탭)
    if (await app.openBuffer('v.nc', bytes(PROG))) bad.push('(바) 워커 없이 열림');
    if (app.state().error !== `v.nc: ${WORKER_GONE}`) bad.push(`(바) 연결된 때 워커 글 「${app.state().error}」`);
    // 다시 하면 다시 받는다(워커를 새로 만든다) — L1 로컬 파일(끌어 놓기·고르기와 같은 openBuffer)은 끊긴 채 열린다(서비스 워커가 담은 조각 — 네트워크 0)
    FakeWorker.missing = false;
    net.offline = true;
    if (!(await app.openBuffer('local.nc', bytes(PROG)))) bad.push(`L1 끊긴 채 로컬 파일 열기 실패: ${app.state().error}`);
    if (!startError.hidden) bad.push('L1 연 뒤 오류 칸이 남음');
    // L2 최근 문서(IndexedDB — 네트워크 0)
    const id = (await store.list()).find((e) => e.name === 'recent.nc')?.id;
    if (!id || !(await app.openRecentId(id))) bad.push(`L2 끊긴 채 최근 문서 열기 실패: ${id} · ${app.state().error}`);
    if (app.state().docName !== 'recent.nc') bad.push(`L2 문서 ${app.state().docName}`);
    // D1 ?open= 링크(네트워크가 있어야 하는 일 — 290차 판정): 네트워크 오류 글, 영어 원문·처리 안 된 거절 0, 연 문서는 그대로
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    if (await app.openUrl('/files/link.nc')) bad.push('D1 끊긴 채 링크가 열림');
    const linkErr = toastsWith('link.nc: 파일을 받지 못했습니다(네트워크 오류).');
    if (linkErr.length !== 1 && app.state().error !== 'link.nc: 파일을 받지 못했습니다(네트워크 오류).') bad.push(`D1 링크 글 「${app.state().error}」 · 알림 ${allToasts()}`);
    if (app.state().docName !== 'recent.nc') bad.push(`D1 뒤 연 문서 ${app.state().docName}`);
    if (/Failed to fetch/.test(document.body.textContent ?? '')) bad.push('D1 브라우저 영어 원문이 화면에');
    if (reloads.length) bad.push(`다시 읽음 ${reloads.length}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('X2·X3: 단축키 창 조각(알림 상자) — 끊긴 동안 연결 까닭 글·「다시 시도」(새로 고침 0)·다시 누르면 다시 받음, 연결 뒤 또 실패면 「새로 고침」(214차), 받으면 끊긴 동안 알림도 닫힘', async () => {
    const bad: string[] = [];
    ctl.fail.add('shortcuts');
    const app = makeApp() as unknown as { openShortcuts(): void };
    const OFF = offText('키보드 단축키');
    const ON = onText('키보드 단축키');
    net.offline = true;
    app.openShortcuts();
    if (!(await until(() => toastsWith(OFF).length === 1))) bad.push(`X2 끊긴 동안 알림 글 — 있는 알림 「${allToasts()}」`);
    const t1 = toastsWith(OFF)[0];
    if (t1?.getAttribute('role') !== 'alert') bad.push(`M1 알림 role ${t1?.getAttribute('role')}`);
    if (actOf(t1) !== '다시 시도') bad.push(`X2 첫 버튼 「${actOf(t1)}」`);
    // 끊긴 채 누른 다시 시도(또 실패): 같은 글 하나·버튼은 「다시 시도」 그대로 — 고치기 전에는 「새로 고침」(맡지 않은 쪽은 브라우저의 연결 없음 쪽 — 연 문서를 잃음)
    t1?.querySelector<HTMLButtonElement>('.toast-act')?.click();
    expect(await until(() => toastsWith(OFF).length === 1 && toastsWith(OFF)[0] !== t1)).toBe(true);
    const t2 = toastsWith(OFF)[0];
    if (!t2 || t2 === t1 || toastsWith(OFF).length !== 1) bad.push(`X3 또 실패 알림 ${toastsWith(OFF).length}개(새 알림 하나여야) — 「${allToasts()}」`);
    if (actOf(t2) !== '다시 시도') bad.push(`X3 끊긴 채 누른 다시 시도의 또 실패 버튼 「${actOf(t2)}」(다시 시도여야)`);
    // 연결됨 — 같은 조각을 또 받지 못하면(브라우저가 실패를 기억할 수 있다 — 214차) 그때 「새로 고침」(연결된 때 길 그대로)
    net.offline = false;
    t2?.querySelector<HTMLButtonElement>('.toast-act')?.click();
    if (!(await until(() => toastsWith(ON).length === 1))) bad.push(`(바) 연결 뒤 또 실패 알림 — 「${allToasts()}」`);
    if (actOf(toastsWith(ON)[0]) !== '새로 고침') bad.push(`(바) 연결 뒤 누른 다시 시도의 또 실패 버튼 「${actOf(toastsWith(ON)[0])}」`);
    // 다시 끊겨 메뉴(? 키와 같은 열기)로 또 실패 — 끊긴 동안은 「새로 고침」을 주지 않는다(앞 누름이 셈에 있어도)
    net.offline = true;
    app.openShortcuts();
    if (!(await until(() => toastsWith(OFF).length === 1))) bad.push(`X2 다시 끊긴 뒤 알림 — 「${allToasts()}」`);
    if (actOf(toastsWith(OFF)[0]) !== '다시 시도') bad.push(`X3 다시 끊긴 뒤 버튼 「${actOf(toastsWith(OFF)[0])}」`);
    // 연결되고 받을 수 있게 되면 메뉴로 다시 열어 창이 열리고, 남은 실패 알림(끊긴 동안 글·연결된 때 글)은 모두 닫힌다(loadDone)
    net.offline = false;
    ctl.fail.delete('shortcuts');
    app.openShortcuts();
    if (!(await until(() => document.querySelectorAll('[role="dialog"][aria-modal="true"]').length === 1))) bad.push('받은 뒤 단축키 창이 열리지 않음');
    if (toastsWith(OFF).length || toastsWith(ON).length) bad.push(`받은 뒤 남은 실패 알림 「${allToasts()}」`);
    if (reloads.length) bad.push(`다시 읽음 ${reloads.length}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('X2·X3·X3b: 깎기 탭 몸통 — 끊긴 동안 연결 까닭 글·「다시 시도」, 누를 때마다 또 실패도 새 alert(누르지 않은 다시 그리기는 0), 연결되면 다시 시도로 탭을 그림', async () => {
    const bad: string[] = [];
    ctl.fail.add('sim');
    const app = makeApp();
    if (!(await app.openBuffer('part.nc', bytes(PROG)))) bad.push(`문서 열기 실패 ${app.state().error}`);
    net.offline = true;
    const api = window.opencadApp!;
    api.togglePanel(true);
    const body = document.querySelector<HTMLElement>('.panel-body')!;
    let alerts = 0;
    const add = (rs: MutationRecord[]): void => {
      for (const r of rs) for (const n of r.addedNodes) if (n instanceof Element) alerts += Number(n.matches('[role="alert"]')) + n.querySelectorAll('[role="alert"]').length;
    };
    const mo = new MutationObserver(add);
    mo.observe(body, { childList: true, subtree: true });
    const seen = (): number => (add(mo.takeRecords()), alerts);
    const OFF = offText('깎기');
    const failP = (): HTMLElement | undefined => [...body.querySelectorAll<HTMLElement>('p')].find((p) => p.firstChild?.textContent === OFF);
    try {
      api.setPanelTab('sim');
      if (!(await until(() => !!failP()))) bad.push(`X2 깎기 탭 끊긴 동안 글 — 몸통 「${body.textContent}」`);
      if (failP()?.textContent !== `${OFF} 다시 시도` || failP()?.getAttribute('role') !== 'alert' || seen() !== 1) bad.push(`X2 첫 실패 「${failP()?.textContent}」 role ${failP()?.getAttribute('role')} alert ${seen()}`);
      // 앱이 같은 탭을 다시 그림(누르지 않음 — 220차): 새 alert 0
      app.panel.refresh();
      if (seen() !== 1 || failP()?.getAttribute('role') !== null) bad.push(`220차 누르지 않은 다시 그리기 alert ${seen()} role ${failP()?.getAttribute('role')}`);
      // 끊긴 채 누른 다시 시도(또 실패) 두 번: 버튼은 「다시 시도」 그대로, 누를 때마다 새 alert(고치기 전: 「새로 고침」, 고친 꼴에서 열쇠가 같으면 다시 읽히지 않음)
      for (const n of [2, 3]) {
        const btn = failP()?.querySelector<HTMLButtonElement>('button');
        btn?.click();
        if (!(await until(() => seen() >= n || failP()?.querySelector('button') !== btn))) bad.push(`X3b ${n - 1}번째 누름 뒤 다시 그리지 않음`);
        expect(await until(() => seen() >= n, 300)).toBe(true);
        if (failP()?.textContent !== `${OFF} 다시 시도` || seen() !== n || failP()?.getAttribute('role') !== 'alert') bad.push(`X3·X3b ${n - 1}번째 누름의 또 실패 「${failP()?.textContent}」 alert ${seen()}(${n}이어야) role ${failP()?.getAttribute('role')}`);
      }
      // 연결되고 받을 수 있게 되면 다시 시도로 깎기 탭을 그린다(끊긴 동안 글이 남지 않음)
      net.offline = false;
      ctl.fail.delete('sim');
      failP()?.querySelector<HTMLButtonElement>('button')?.click();
      if (!(await until(() => !!body.querySelector('.prop-group')))) bad.push(`연결 뒤 다시 시도로 깎기 탭이 그려지지 않음 — 「${body.textContent?.slice(0, 120)}」`);
      if (failP()) bad.push('연결 뒤에도 끊긴 동안 글이 남음');
    } finally {
      mo.disconnect();
    }
    if (reloads.length) bad.push(`다시 읽음 ${reloads.length}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('X2·X3: 예제 열기(시작 화면 오류 칸) — 끊긴 동안 연결 까닭 글·「다시 시도」 그대로, 연결되면 그 다시 시도로 예제를 연다', async () => {
    const bad: string[] = [];
    ctl.fail.add('sample');
    const app = makeApp();
    const startError = document.querySelector<HTMLElement>('.start-error')!;
    const OFF = offText('예제 열기');
    net.offline = true;
    if (await app.openSample()) bad.push('예제 조각 없이 열림');
    if (startError.hidden || startError.textContent !== `${OFF} 다시 시도` || startError.getAttribute('role') !== 'alert') bad.push(`X2 시작 화면 오류 칸 「${startError.textContent}」 hidden ${startError.hidden}`);
    if (toastsWith(OFF).length) bad.push('시작 화면에 겹친 알림');
    // 끊긴 채 누른 다시 시도(또 실패): 같은 칸·같은 글·「다시 시도」 그대로
    const b1 = startError.querySelector<HTMLButtonElement>('button');
    b1?.click();
    if (!(await until(() => !!startError.querySelector('button') && startError.querySelector('button') !== b1))) bad.push('X3 다시 시도 뒤 오류 칸을 다시 그리지 않음');
    if (startError.textContent !== `${OFF} 다시 시도`) bad.push(`X3 끊긴 채 누른 다시 시도의 또 실패 「${startError.textContent}」`);
    // 연결되고 받을 수 있게 되면 그 다시 시도로 예제를 연다(오류 칸 감춤)
    net.offline = false;
    ctl.fail.delete('sample');
    startError.querySelector<HTMLButtonElement>('button')?.click();
    if (!(await until(() => !!app.state().docName && startError.hidden === true))) bad.push(`연결 뒤 예제가 열리지 않음 — 문서 ${app.state().docName} · 오류 칸 「${startError.textContent}」`);
    if (reloads.length) bad.push(`다시 읽음 ${reloads.length}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});

// ───────────────────────── (B) 워크플로 ─────────────────────────
/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — inp288 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses):)/).slice(1);

describe('299차 (B) main 배포 실패가 묻히지 않게 — 워크플로 소스 글', () => {
  it('휴대폰 검사 browser-check(임계 경로 밖)에 직전 main 배포 결론을 보는 단계 하나 — 실패면 경고·작업 요약 한 줄, PR 검사를 실패로 만들지 않음, 권한 actions: read는 그 작업만, 도구 기다림 앞', () => {
    const bad: string[] = [];
    const mv = jobsOf(read('.github/workflows/mobile-validation.yml'));
    const bc = mv['browser-check'] ?? '';
    const steps = stepsOf(bc);
    const watch = steps.filter((s) => /gh run list/.test(s));
    if (watch.length !== 1) bad.push(`browser-check의 main 배포 보기 단계 ${watch.length}개(하나여야)`);
    const s = watch[0] ?? '';
    for (const need of ['--workflow deploy.yml', '--branch main', '--status completed', '--limit 1', 'continue-on-error: true', 'GH_TOKEN: ${{ github.token }}', '::warning', '"$GITHUB_STEP_SUMMARY"', '|| true'])
      if (!s.includes(need)) bad.push(`그 단계에 「${need}」 없음`);
    // 알리기만: 끝내기·실패 때 단계·시간 제한·다른 동작(uses)·바깥 알림(이슈·메일) 0
    if (/\bexit 1\b|if: failure\(\)|timeout-minutes|uses:|gh issue|gh api|curl|mail/.test(s)) bad.push(`그 단계에 알리기 밖 일: ${s.trim().split('\n')[0]}`);
    if (!/^ {4}permissions:\n {6}contents: read\n {6}actions: read$/m.test(bc)) bad.push('browser-check 작업 권한이 contents: read · actions: read여야');
    // 뒤에서 까는 도구(글꼴·playwright-cli)를 기다리기 앞 — 확인 단계보다 먼저
    const at = steps.indexOf(s);
    const wait = steps.findIndex((x) => /- name: Wait for browser check tools/.test(x));
    if (at < 0 || wait < 0 || at > wait) bad.push(`단계 자리 ${at} · 도구 기다림 ${wait}(앞이어야)`);
    // 임계 경로 작업(시험 조각·validate-mobile)·배포·CI 워크플로에는 없다
    if (/gh run list|actions: read/.test(mv['validate-mobile'] ?? '')) bad.push('validate-mobile에 main 배포 보기(임계 경로)');
    // 321차: ci.yml 시험 조각은 끊긴 실행에서 제 작업 목록(gh api — 끝 단계 「Note where a cancelled shard stopped」)을 읽으려 actions: read를 쓴다 — main 배포 보기는 gh run 부름으로 가른다
    for (const f of ['ci.yml', 'deploy.yml']) {
      const y = read(`.github/workflows/${f}`);
      if (/gh run (?:list|view)/.test(y) || (f === 'deploy.yml' && /actions: read/.test(y))) bad.push(`${f}에 main 배포 보기`);
    }
    expect(bad, `main 배포 실패 알림 어김 ${bad.length}`).toEqual([]);
  });
});
