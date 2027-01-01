// @vitest-environment jsdom
/**
 * 322차(WCAG 3.3.5 문맥 도움 — AAA라 판단 거리): 설정·입력 칸마다 무엇을 넣는지(단위·받는 범위·예시·기본값·바꾸면 무엇이)가 그 자리에서 닿는지
 * (.runtime/r322/help-table.md 표와 같은 번호 F1~F38).
 * - 고친 것(새 원문 2): 깎기 탭 공구 표 「모서리 R」(불 노즈 — F30)·「끝 각(도)」(드릴·V 날 — F31)은 받는 범위(공구 반지름까지·1~179)가 화면 어디에도 없고
 *   넘는 값은 오류 없이 끝 값으로 깎았다(src/sim/tool.ts simTool — 다시 그린 칸이 끝 값으로 바뀜). 모서리 R은 보이는 열 머리에 단위도 없었다 →
 *   두 칸 자신의 title(화면 읽기 설명·마우스 풍선 글 — 142차 꼴)과 표 밑 손가락 기기 안내 줄(127차 꼴 — 마우스 기기는 CSS가 감춤).
 * - 실제 앱(예제 프로그램 — T3 드릴, T1을 불 노즈로 바꿈): 정보 탭·깎기 탭의 칸마다 [이름, 단위 자리, 도움 글(aria-describedby 글 또는 칸 title)]을 모아
 *   도움이 닿지 않는 칸(이름·고르기 글로 뜻이 뚜렷하거나 둘레 글이 보이는 칸은 근거와 함께 SELF)·칸마다 있어야 할 도움 조각이 빠진 칸·단위 자리가 없는 숫자 칸을
 *   어긴 것 목록 전체로. 숫자 칸 표(이름·단위 자리·min·step)를 고정하고, 두 칸 도움이 다른 언어로 옮겨지는지.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(234차 꼴 — 깎기는 켜지 않아 계산 없음).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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
  // new로 부르면 돌려준 객체가 그 값이 된다(가짜 뷰어의 Proxy와 같은 길)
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

import { catalogs, translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 그린 앱이 기다리는 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts — ci-guard 18번)
useSimTimers();

/** 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

/** 고친 두 칸의 도움(원문 — src/app/sim.ts 공구 표, 사전 넷에 같은 열쇠) */
const CORNER = '모서리 반지름입니다. 지름과 같은 단위로, 공구 반지름까지 씁니다.';
const ANGLE = '끝 꼭지각(도)입니다. 1~179 사이로, 드릴은 보통 118입니다.';
// 650차: 드릴 · V 날의 끝 지름
const TIP = '평평한 끝의 지름입니다. 지름과 같은 단위로, 빈칸이나 0이면 뾰족한 날입니다.';

/**
 * 칸 도움이 칸 설명에 닿지 않아도 되는 칸(한국어 이름 꼴 → 근거 — 표의 판정). 이름·고르기 글로 뜻이 뚜렷하거나, 둘레 글(묶음 안내 줄·열 머리)이 화면에 보이는 칸
 */
const SELF: readonly (readonly [RegExp, string])[] = [
  [/^공구 경로도 보이기$/, 'F22 이름이 뜻(켜면 공구 경로를 함께 그림)'],
  [/^색$/, 'F27 고르기 글(깊이로·소재 색)'],
  [/^T\d+ 종류$/, 'F28 고르기 글(평·볼 엔드밀·불 노즈·드릴·V 날)'],
  [/^T\d+ 지름$/, 'F29 열 머리 지름(단위)·표 밑 안내 줄(기본 Ø6 mm) — 보임'],
  [/^T\d+ 날 수$/, '619차 열 머리 「날 수」·표 밑 안내 줄(어디에 쓰는지·모르면 비움) — 보임'],
  [/^T\d+ (?:날 길이|자루 지름|홀더까지|홀더 지름)$/, '576차 열 머리(단위)·표 밑 안내 줄(무엇을 적어야 보는지·빈칸이면 보지 않음) — 보임'],
  [/^[XYZ] 범위(?:\(바닥 ~ 윗면\))? — 최[소대]$/, 'F23~25 묶음 안내 줄(자동 뜻·바꾸면 처음부터 다시 계산)·단위 줄 — 보임(칸 설명엔 안 이어짐 — 판단 거리)'],
  [/^해상도\(긴 변 칸\)$/, 'F26 묶음 안내 줄(칸이 많을수록 또렷·계산과 메모리) — 보임(판단 거리)'],
];
/** 칸 도움(설명 글)에 있어야 할 조각(한국어 이름 꼴 → 조각) — 단위·범위·기본값·바꾸면 무엇이 */
const NEED: readonly (readonly [RegExp, string])[] = [
  [/^G-code 형식$/, '바꾸면 파일을 다시 읽습니다.'],
  [/^기본 단위$/, 'G20/G21이 없을 때 쓰는 단위'],
  [/^급속 속도\(mm\/분\)$/, '비우면 10000 mm/분'],
  [/^공구 교환 시간\(초\)$/, '예상 시간에 더합니다'],
  // 607차: 가속과 감속을 넣은 예상 시간
  [/^축 가속도\(mm\/s²\) — [XYZ]$/, 'Y와 Z를 비우면 X와 같습니다'],
  [/^모서리를 둥글리는 폭\(mm\)$/, '0이면 꺾인 자리마다 멈춥니다'],
  [/^G54 원점의 기계 좌표\(mm\) — [XYZ]$/, '세 축을 모두 넣으면'],
  [/^G28 기준점 기계 좌표\(mm\) — [XYZ]$/, '빈 칸은 0'],
  [/^허용 범위 최[소대]\(mm\) — [XYZ]$/, '빈 칸은 제한 없음'],
  // 322차 고침(F30·F31): 단위·받는 범위
  [/^T\d+ 모서리 R$/, '지름과 같은 단위로, 공구 반지름까지'],
  [/^T\d+ 끝 각\(도\)$/, '1~179'],
  [/^T\d+ 끝 지름$/, '지름과 같은 단위로, 빈칸이나 0이면 뾰족한 날'],
];
/** 숫자 칸 표: [이름, 단위 자리(이름 · 열 머리 · 단위 줄 · 설명 · 개수), min, step] — 예제 프로그램, T1 불 노즈 */
const NUMBERS: readonly (readonly [string, string, string | null, string | null])[] = [
  // 502차: 두 칸에 뜻 있는 범위 min(급속 1·공구 교환 0 — max 1000000·3600은 tests/app/evidence502)
  ['급속 속도(mm/분)', '이름', '1', 'any'],
  ['공구 교환 시간(초)', '이름', '0', 'any'],
  // 607차: 가속과 감속을 넣은 예상 시간
  ...['X', 'Y', 'Z'].map((a) => [`축 가속도(mm/s²) — ${a}`, '이름', '1', 'any'] as const),
  ['모서리를 둥글리는 폭(mm)', '이름', '0', 'any'],
  // 503차: 좌표 칸 열둘에 뜻 있는 범위 min -100000(max 100000은 tests/app/evidence503)
  ...['G54 원점의 기계 좌표(mm)', 'G28 기준점 기계 좌표(mm)', '허용 범위 최소(mm)', '허용 범위 최대(mm)'].flatMap((k) => ['X', 'Y', 'Z'].map((a) => [`${k} — ${a}`, '이름', '-100000', 'any'] as const)),
  ...['X 범위', 'Y 범위', 'Z 범위(바닥 ~ 윗면)'].flatMap((k) => ['최소', '최대'].map((m) => [`${k} — ${m}`, '단위 줄', null, 'any'] as const)),
  ['T1 지름', '열 머리', '0', 'any'],
  ['T1 모서리 R', '설명', '0', 'any'],
  ['T1 날 수', '개수', '1', '1'],
  ['T2 지름', '열 머리', '0', 'any'],
  ['T2 날 수', '개수', '1', '1'],
  ['T3 지름', '열 머리', '0', 'any'],
  ['T3 끝 각(도)', '이름', '0', 'any'],
  ['T3 끝 지름', '열 머리', '0', 'any'],
  ['T3 날 수', '개수', '1', '1'],
  // 576차: 자루·홀더 치수 표
  ...['T1', 'T2', 'T3'].flatMap((t) => ['날 길이', '자루 지름', '홀더까지', '홀더 지름'].map((k) => [`${t} ${k}`, '열 머리', '0', 'any'] as const)),
];
/** 단위가 이름에 든 꼴(괄호 안 단위) */
const UNIT_IN = /\((?:mm|inch|초|도|mm\/분|mm\/s²)\)/;

// ───────────────────────── DOM 도우미 ─────────────────────────
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
const quiet = (quietMs = 30): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });
/** id 목록이 가리키는 칸들의 글 */
const idsText = (ids: string | null): string =>
  (ids ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
/** 칸 이름: aria-label → aria-labelledby → 감싼 label의 이름 칸(.name) */
function nameOf(el: Element): string {
  const a = el.getAttribute('aria-label');
  if (a) return a;
  const by = idsText(el.getAttribute('aria-labelledby'));
  if (by) return by;
  return el.closest('label')?.querySelector('.name')?.textContent?.trim() ?? '';
}
/** 칸 설명(HTML-AAM 차례): aria-describedby 글, 없으면 이름이 아닌 칸 자신의 title */
function descOf(el: Element): string {
  const d = idsText(el.getAttribute('aria-describedby'));
  if (d) return d;
  const t = el.getAttribute('title') ?? '';
  return t && t !== nameOf(el) ? t : '';
}
/** 숫자 칸 단위 자리: 이름 안 · 표 열 머리 · 묶음 「단위」 줄 · 설명 글 · 없음 */
function unitOf(el: Element): string {
  if (UNIT_IN.test(nameOf(el))) return '이름';
  // 619차: 세는 수에는 단위가 따로 없다
  if (nameOf(el).endsWith(' 날 수')) return '개수';
  const td = el.closest('td');
  if (td) {
    const th = td.closest('table')?.querySelectorAll('thead th')[(td as HTMLTableCellElement).cellIndex];
    if (th && UNIT_IN.test(th.textContent ?? '')) return '열 머리';
  }
  const sec = el.closest('section');
  if (sec && [...sec.querySelectorAll(':scope > .prop-row > .k')].some((k) => k.textContent === '단위')) return '단위 줄';
  if (descOf(el).includes('단위')) return '설명';
  return '없음';
}
const enc = new TextEncoder();

let dispose: (() => void) | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(깎기·정보 탭·3D 보기 위 UI·측정 도구·단축키 창)을 미리 받아 둔다(ci-guard 5번 — 234차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
});

describe('322차 문맥 도움(WCAG 3.3.5) — 칸마다 넣을 값의 단위·범위·기본값이 그 자리에서', () => {
  it('정보 탭·깎기 탭 칸마다 도움이 칸 설명에 닿고(근거 있는 SELF 빼고), 숫자 칸 표(이름·단위 자리·min·step)가 같으며, 공구 표 모서리 R·끝 각의 도움이 두 언어로 옮겨진다', async () => {
    const t0 = Date.now();
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root);
    dispose = await installLocalization(root);
    const api = window.opencadApp!;
    let lang = 'ko';
    const switchTo = async (next: string): Promise<void> => {
      if (next === lang) return;
      document.querySelector<HTMLButtonElement>(`.language-list [data-language="${next}"]`)!.click();
      await until(() => document.documentElement.lang === next);
      lang = next;
      await quiet();
    };
    const ctl = (name: string): HTMLElement | undefined => [...root.querySelectorAll<HTMLElement>('.panel-body input, .panel-body select')].find((c) => nameOf(c) === name);
    const bad: string[] = [];
    const numbers: (readonly [string, string, string | null, string | null])[] = [];
    /** 지금 탭 몸통의 칸마다(한국어 화면) 도움·조각·단위를 보고 어긴 것을 bad에 */
    const audit = (tab: string): void => {
      for (const c of root.querySelectorAll<HTMLElement>('.panel-body input, .panel-body select')) {
        const name = nameOf(c);
        const desc = descOf(c);
        if (!name) bad.push(`${tab}: 이름 없는 칸 ${c.outerHTML.slice(0, 80)}`);
        if (!desc && !SELF.some(([re]) => re.test(name))) bad.push(`${tab}: 「${name}」 도움 없음(설명·title 없음 — 넣을 값을 화면 어디에서도 알 수 없음)`);
        for (const [re, piece] of NEED) if (re.test(name) && !desc.includes(piece)) bad.push(`${tab}: 「${name}」 도움에 「${piece}」 없음(설명 「${desc}」)`);
        if (c instanceof HTMLInputElement && c.type === 'number') {
          const u = unitOf(c);
          numbers.push([name, u, c.getAttribute('min'), c.getAttribute('step')]);
          if (u === '없음') bad.push(`${tab}: 숫자 칸 「${name}」 단위 자리 없음`);
        }
      }
    };

    // ① 예제 프로그램 정보 탭(해석 설정·보기 선택·기계·읽기 설정)
    expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
    api.togglePanel(true);
    api.setPanelTab('info');
    await until(() => !!ctl('급속 속도(mm/분)'));
    await quiet();
    audit('정보 탭');

    // ② 같은 문서 깎기 탭(끔 — 계산 없이 소재·격자·공구 표를 그림): T3은 주석의 드릴(끝 각 칸), T1을 불 노즈로 바꿔 모서리 R 칸
    api.setPanelTab('sim');
    await until(() => !!ctl('T3 끝 각(도)'));
    const t1 = ctl('T1 종류') as HTMLSelectElement;
    t1.value = 'bull';
    t1.dispatchEvent(new Event('change'));
    await until(() => !!ctl('T1 모서리 R'));
    await quiet();
    audit('깎기 탭');
    expect.soft(bad, `도움이 닿지 않는 칸 ${bad.length}곳:\n${bad.join('\n')}`).toEqual([]);
    expect.soft(numbers, '숫자 칸 표(이름·단위 자리·min·step)').toEqual(NUMBERS);

    // ③ 고친 두 칸: 칸 title = 도움(설명), 표 밑 손가락 기기 안내 줄(같은 글 — 모서리 R 줄 다음 끝 각 줄) — 한국어·영어·중국어 화면
    const tools = (): HTMLTableElement => root.querySelector<HTMLTableElement>('.panel-body table.sim-tools')!;
    for (const l of ['ko', 'en', 'zh-CN']) {
      await switchTo(l);
      await until(() => tools()?.tBodies[0]?.rows.length === 3);
      await quiet();
      const rows = [...tools().tBodies[0]!.rows];
      const extra = (k: number): HTMLInputElement | null => rows[k]!.cells[3]!.querySelector('input');
      const coarse = [...tools().closest('section')!.querySelectorAll(':scope > .coarse-only')].map((p) => p.textContent);
      expect.soft([extra(0)?.title ?? null, extra(1), extra(2)?.title ?? null, coarse], `${l} 모서리 R·끝 각 도움`).toEqual([translate(CORNER, l), null, translate(ANGLE, l), [translate(CORNER, l), translate(ANGLE, l), translate(TIP, l)]]);
      if (l !== 'ko') expect.soft([translate(CORNER, l), translate(ANGLE, l), translate(TIP, l)].filter((v) => /[가-힣]/.test(v)), `${l} 옮겨지지 않은 도움`).toEqual([]);
    }
    console.info(`322차: 칸 ${numbers.length}숫자 · 어긴 것 ${bad.length} · 세 언어 · ${Date.now() - t0} ms`);
  });

  it('사전 넷: 고친 두 칸 도움의 값이 있고 한글이 없으며, 중국어는 한자 든 풀이 괄호 전각·반각 쌍점 0(220차 꼴)', () => {
    const bad: string[] = [];
    for (const l of ['en', 'de', 'ja', 'zh-CN']) {
      const d = catalogs[l] as Record<string, string>;
      for (const k of [CORNER, ANGLE]) {
        const v = d[k];
        if (!v) bad.push(`${l}: 「${k}」 값 없음`);
        else if (/[가-힣]/.test(v)) bad.push(`${l}: 「${k}」 값에 한글 「${v}」`);
        else if (l === 'zh-CN' && (/\([^()]*\p{Script=Han}[^()]*\)/u.test(v) || v.includes(':'))) bad.push(`zh-CN: 「${v}」 반각 한자 괄호·쌍점`);
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
