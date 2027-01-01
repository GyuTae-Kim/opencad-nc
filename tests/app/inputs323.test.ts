// @vitest-environment jsdom
/**
 * 323차(WCAG 1.3.5 입력 목적 — AA, 나머지 꼴은 쓰기 편함·운동 장애 판단 거리): 앱의 입력 칸마다 받는 값 갈래에 맞는 휴대폰 자판·글 바꿈 속성이 있는지
 * (.runtime/r323/inputs-table.md 표와 같은 번호 K1~K25).
 * - (나) 사용자 자신에 관한 정보(이름·이메일·전화·주소·조직)를 받는 칸 0 — 지킴(autocomplete 값은 찾기 칸 off 하나).
 * - (다) 0 이상 소수 칸은 inputmode="decimal", 음수를 받는 칸은 inputmode 없음(iOS 소수·정수 자판에 「-」가 없어 type=number 기본 자판 — 119차), 정수만 받는 칸 0.
 * - (라) 고친 것: 코드 찾기 칸(K1)은 spellcheck=false·autocomplete=off만 있고 자동 대문자·자동 고침을 끄지 않아, 휴대폰(iOS)에서 낱말 꼴 코드
 *   (「cycl def」·「call lbl」)가 사전 낱말로 바뀌어 찾는 글이 달라졌다 → autocapitalize·autocorrect off(panel.ts 같은 줄 — type·보이는 꼴·동작 그대로).
 * - (마) 앱에 form 0·칸에 name·id 0 — 브라우저 자동 완성 목록이 칸을 덮을 기억이 없어 숫자 칸 autocomplete=off는 두지 않는다(표에 근거).
 * 실제 앱(예제 프로그램 — 코드 탭 찾기·정보 탭 기계·읽기 설정·깎기 탭 소재·공구 표, T1을 불 노즈로 바꿈)에서 input·textarea·contenteditable을 모두 모아
 * 갈래마다 맞는 속성인지(어긴 것 목록 전체)와 자판을 여는 칸 표를 고정한다. 뷰어 코어는 가짜, 해석은 워커와 같은 길(parseForView), 깎기는 켜지 않음(계산 없음).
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

import { NcViewerApp } from '../../src/app/app';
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

/** 받는 값 갈래: code = 코드 글(찾기), pos = 0 이상 소수, signed = 음수도 받는 소수, count = 1 이상 정수(619차 날 수 — 정수만 받는 칸은 이것뿐) */
type Kind = 'code' | 'pos' | 'signed' | 'count';
/** 칸 이름(한국어 원문) → 갈래 — 속성이 아니라 칸이 받는 값으로 정한다(표 K번호) */
const KIND: readonly (readonly [RegExp, Kind])[] = [
  [/^코드에서 찾기$/, 'code'], // K1 — T5 · G43 · N100 · :120 · CYCL DEF(대소문자 무시)
  [/^(?:급속 속도\(mm\/분\)|공구 교환 시간\(초\)|축 가속도\(mm\/s²\) — [XYZ]|모서리를 둥글리는 폭\(mm\))$/, 'pos'], // K2·K3 · 607차 가속도와 폭
  [/^T\d+ (?:지름|모서리 R|끝 각\(도\)|끝 지름|노즈 R\(mm\)|날 길이|자루 지름|홀더까지|홀더 지름)$/, 'pos'], // K16·K23~K25 · 576차 자루·홀더 치수 · 650차 끝 지름(0도 받음)
  [/^T\d+ 날 수$/, 'count'], // 619차 절삭 조건
  [/^(?:G54 원점의 기계 좌표|G28 기준점 기계 좌표|허용 범위 최[소대])\(mm\) — [XYZ]$/, 'signed'], // K4~K15
  [/^[XYZ] 범위(?:\(바닥 ~ 윗면\))? — 최[소대]$/, 'signed'], // K17~K22
];
/** 자판을 열지 않는 input 갈래(셈 밖 — 표 N1~N6) */
const NO_KEYBOARD = new Set(['checkbox', 'range', 'file', 'hidden']);
/** 사용자 자신에 관한 정보를 받는 칸 이름 꼴(1.3.5 — 있으면 알맞은 autocomplete 토큰이 있어야 함) */
const PERSONAL = /이름|성명|이메일|전화|주소|조직|회사|\bname\b|e-?mail|phone|address|organi[sz]ation/i;
/** 칸 한 줄: 이름 · type · inputmode · min · autocomplete · spellcheck · autocapitalize · autocorrect · enterkeyhint */
const ATTRS = ['inputmode', 'min', 'autocomplete', 'spellcheck', 'autocapitalize', 'autocorrect', 'enterkeyhint'] as const;
const NUM = (name: string, inputmode = '-', min = '-'): string => `${name} · number · ${inputmode} · ${min} · - · - · - · - · -`;
/** 자판을 여는 칸 표(예제 프로그램 — 코드 탭 → 정보 탭 → 깎기 탭, T1 불 노즈) */
const TABLE: readonly string[] = [
  '코드에서 찾기 · search · - · - · off · false · off · off · -',
  // 502차: 두 칸에 뜻 있는 범위 min(급속 1·공구 교환 0 — tests/app/evidence502)
  NUM('급속 속도(mm/분)', 'decimal', '1'),
  NUM('공구 교환 시간(초)', 'decimal', '0'),
  // 607차: 가속과 감속을 넣은 예상 시간
  ...['X', 'Y', 'Z'].map((a) => NUM(`축 가속도(mm/s²) — ${a}`, 'decimal', '1')),
  NUM('모서리를 둥글리는 폭(mm)', 'decimal', '0'),
  // 503차: 좌표 칸 열둘에 뜻 있는 범위 min(-100000 — max 100000은 tests/app/evidence503)
  ...['G54 원점의 기계 좌표(mm)', 'G28 기준점 기계 좌표(mm)', '허용 범위 최소(mm)', '허용 범위 최대(mm)'].flatMap((k) => ['X', 'Y', 'Z'].map((a) => NUM(`${k} — ${a}`, '-', '-100000'))),
  ...['X 범위', 'Y 범위', 'Z 범위(바닥 ~ 윗면)'].flatMap((k) => ['최소', '최대'].map((m) => NUM(`${k} — ${m}`))),
  NUM('T1 지름', 'decimal', '0'),
  NUM('T1 모서리 R', 'decimal', '0'),
  NUM('T1 날 수', 'numeric', '1'),
  NUM('T2 지름', 'decimal', '0'),
  NUM('T2 날 수', 'numeric', '1'),
  NUM('T3 지름', 'decimal', '0'),
  NUM('T3 끝 각(도)', 'decimal', '0'),
  NUM('T3 끝 지름', 'decimal', '0'),
  NUM('T3 날 수', 'numeric', '1'),
  // 576차: 자루·홀더 치수 표
  ...['T1', 'T2', 'T3'].flatMap((t) => ['날 길이', '자루 지름', '홀더까지', '홀더 지름'].map((k) => NUM(`${t} ${k}`, 'decimal', '0'))),
];

/** 갈래에 맞지 않는 속성(빈 목록 = 맞음) */
function misfit(kind: Kind, el: HTMLInputElement): string[] {
  const a = (n: string): string | null => el.getAttribute(n);
  const out: string[] = [];
  if (kind === 'code') {
    if (el.type !== 'search' && el.type !== 'text') out.push(`type ${el.type}`);
    if (a('spellcheck') !== 'false') out.push('spellcheck가 false 아님(빨간 밑줄)');
    if (a('autocapitalize') !== 'off' && a('autocapitalize') !== 'none') out.push('autocapitalize가 off 아님(첫 글자를 저절로 대문자로)');
    if (a('autocorrect') !== 'off') out.push('autocorrect가 off 아님(iOS 자동 고침이 낱말 꼴 코드를 사전 낱말로 바꿈)');
    if (a('autocomplete') !== 'off') out.push('autocomplete가 off 아님');
    return out;
  }
  if (el.type !== 'number') out.push(`type ${el.type}(숫자 칸)`);
  const im = a('inputmode');
  if (kind === 'pos' && im !== 'decimal') out.push(`inputmode ${im ?? '없음'} — 0 이상 소수 칸은 decimal(소수점 있는 숫자 자판)`);
  if (kind === 'count' && im !== 'numeric') out.push(`inputmode ${im ?? '없음'} — 정수 칸은 numeric(숫자만 있는 자판)`);
  if (kind === 'signed' && im !== null) out.push(`inputmode ${im} — 음수를 받는 칸은 두지 않음(decimal·numeric 자판에 「-」 없음 — 119차)`);
  return out;
}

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
/** 칸 이름: aria-label → 감싼 label의 이름 칸(.name) */
const nameOf = (el: Element): string => el.getAttribute('aria-label') ?? el.closest('label')?.querySelector('.name')?.textContent?.trim() ?? '';
const byName = (name: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('input, select')].find((c) => nameOf(c) === name);
const enc = new TextEncoder();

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
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
});

describe('323차 입력 칸 꼴(WCAG 1.3.5 입력 목적) — 칸마다 받는 값에 맞는 자판·글 바꿈 속성', () => {
  it('코드 탭·정보 탭·깎기 탭의 input·textarea·contenteditable을 모아 갈래마다 맞는 속성인지, 사용자 정보 칸 0·form 0, 자판을 여는 칸 표가 같다', async () => {
    const t0 = Date.now();
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const app = new NcViewerApp(document.getElementById('app')!);
    const api = window.opencadApp!;
    const seen = new Set<Element>();
    const rows: string[] = [];
    const bad: string[] = [];
    const others = new Map<string, number>();
    const autocomplete: string[] = [];
    /** 지금 화면의 칸 가운데 처음 보는 것마다 갈래·속성을 보고 어긴 것을 bad에 */
    const collect = (where: string): void => {
      for (const el of document.querySelectorAll<HTMLElement>('input, textarea, [contenteditable]')) {
        if (seen.has(el)) continue;
        seen.add(el);
        const name = nameOf(el);
        const ac = el.getAttribute('autocomplete');
        if (ac !== null) autocomplete.push(`${name}: ${ac}`);
        if (PERSONAL.test(name)) bad.push(`${where}: 「${name}」 사용자 정보 칸(1.3.5 — autocomplete 토큰 ${ac ?? '없음'})`);
        if (!(el instanceof HTMLInputElement)) {
          bad.push(`${where}: 표 밖 글 칸 ${el.tagName.toLowerCase()} 「${name}」(textarea·contenteditable 0이어야)`);
          continue;
        }
        if (NO_KEYBOARD.has(el.type)) {
          others.set(el.type, (others.get(el.type) ?? 0) + 1);
          continue;
        }
        rows.push([name, el.type, ...ATTRS.map((n) => el.getAttribute(n) ?? '-')].join(' · '));
        const kind = KIND.find(([re]) => re.test(name))?.[1];
        if (!kind) bad.push(`${where}: 「${name}」(${el.type}) 받는 값 갈래 모름 — 표에 더해야`);
        else for (const m of misfit(kind, el)) bad.push(`${where}: 「${name}」 ${m}`);
      }
    };

    // ① 예제 프로그램 코드 탭: 찾기 칸
    expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
    api.togglePanel(true);
    api.setPanelTab('code');
    await until(() => !!document.querySelector('.code-search input'));
    await quiet();
    collect('코드 탭');

    // ② 정보 탭: 해석 설정·보기 선택·기계·읽기 설정
    api.setPanelTab('info');
    await until(() => !!byName('급속 속도(mm/분)'));
    await quiet();
    collect('정보 탭');

    // ③ 깎기 탭(끔 — 계산 없이 소재·공구 표): T3은 주석의 드릴(끝 각 칸), T1을 불 노즈로 바꿔 모서리 R 칸
    api.setPanelTab('sim');
    await until(() => !!byName('T3 끝 각(도)'));
    const t1 = byName('T1 종류') as HTMLSelectElement;
    t1.value = 'bull';
    t1.dispatchEvent(new Event('change'));
    await until(() => !!byName('T1 모서리 R'));
    await quiet();
    collect('깎기 탭');

    // (마) 앱에 form이 없다(브라우저 자동 완성이 기억할 제출 없음 — 숫자 칸 autocomplete=off 둘 까닭 없음), 자판을 열지 않는 칸은 셈만
    if (document.querySelectorAll('form').length) bad.push(`form ${document.querySelectorAll('form').length}개 — 자동 완성 목록이 칸을 덮을 수 있음(표 (마)를 다시)`);
    for (const t of others.keys()) if (!NO_KEYBOARD.has(t)) bad.push(`자판 없는 칸 갈래 ${t}`);
    expect.soft(bad, `받는 값에 맞지 않는 칸 ${bad.length}곳:\n${bad.join('\n')}`).toEqual([]);
    expect.soft(autocomplete, 'autocomplete 값(사용자 정보 칸 0 — 찾기 칸 off 하나)').toEqual(['코드에서 찾기: off']);
    expect.soft(rows, '자판을 여는 칸(이름 · type · inputmode · min · autocomplete · spellcheck · autocapitalize · autocorrect · enterkeyhint)').toEqual(TABLE);
    console.info(`323차: 자판 칸 ${rows.length} · 자판 없는 칸 ${[...others].map(([t, n]) => `${t} ${n}`).join(' · ')} · 어긴 것 ${bad.length} · ${Date.now() - t0} ms`);
  });
});
