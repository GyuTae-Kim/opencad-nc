// @vitest-environment jsdom
/**
 * 310차: 일관된 식별(WCAG 3.2.4) — 인지 장애·화면 낭독기·음성 조작 사용자는 「이 일은 이 이름」으로 익혀 쓴다. 같은 일이 자리마다 다른 이름·그림이거나
 * 같은 그림이 자리마다 다른 일을 하면 헤매고, 음성 조작(「○○ 누르기」)이 한 자리에서만 된다. 감사 표는 .runtime/r310/progress.md 1A.
 * - (가) 같은 일 무리(GROUPS — 자리·핵심 낱말·그림): 실제 앱(jsdom)의 시작 화면·단축키 창·문서(판단 띠·알림·패널 재생 칸)·재생 중(재생 띠)에서 자리마다
 *   접근 이름(aria-labelledby → aria-label → 글 → title)과 보이는 글이 핵심 낱말을 모두 품는지, 그림이 무리의 그림인지(다른 그림은 까닭 why와 함께만).
 *   판재 가공 하나씩 따라가기 띠(깎기 계산 — 이 시험의 시간 밖)는 sim.ts 소스 글의 btn 줄로, 단축키 창 줄은 SHORTCUTS 표로.
 * - (나) 같은 그림 · 다른 일(ICON_DOES): 다녀간 상태의 누를 칸마다 제 그림(메뉴 단추 ▾ 장식 밖)의 이름이 그 그림의 일 낱말인지 — 표에 없는 그림·맞지 않는 이름은 어김
 *   (최근 문서 ✕ 「… 지우기」는 302차 판정 그대로 — EXCEPT).
 * - (다) 단축키 안내 꼴: 풍선 글·시작 화면 키 줄·단축키 창의 수정 키 묶음이 빈칸 없는 「X+Y」이고 KEY_FORMS 표 안(「Ctrl+O」·「Ctrl/⌘+O」 — 295차 판정).
 * - (라) 네 언어: 같은 무리 자리의 사전 값이 그 언어의 핵심 낱말을 품는지(사전은 원문이 열쇠라 같은 원문 = 같은 값 — 원문이 다른 자리끼리. 194·195차 낱말 표의 넓힘).
 *   고친 것: 3D 보기 띠 ✕ 셋 「… 끝내기」의 영어 Finish·End·Stop → End, 일본어 終了·終える → 終える(사전 값 셋 — 새 원문·src 0).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 기다림은 마감 시간 조건(ci-guard 13번), 시계는 useSimTimers·setupFiles(18·19번).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    keyboardCursor = null;
    viewCubeRect = null;
    proj = 'perspective';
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
    handleKey(): boolean {
      return false;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
    }
    setProjection(p: string): void {
      this.proj = p;
    }
    getProjection(): string {
      return this.proj;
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
import { toast } from '../../src/app/dom';
import { ICONS } from '../../src/app/icons';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { SHORTCUTS } from '../../src/app/shortcuts';
import { catalogs } from '../../site/i18n.mjs';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 조각을 받은 앱의 장면 올리기 시계를 시험 끝에 비운다(ci-guard 18번 — 이 파일은 깎기를 켜지 않지만 앱을 세운다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = new TextEncoder();
const LANGS = ['en', 'ja', 'zh-CN', 'de'] as const;
type Lang = (typeof LANGS)[number];
const dict = (lang: string): Record<string, string> => catalogs[lang] as Record<string, string>;
/** 사전 낱말 하나를 네 언어로(그 언어 무리 핵심 낱말) */
const word = (ko: string): Record<Lang, string> => Object.fromEntries(LANGS.map((l) => [l, dict(l)[ko]!])) as Record<Lang, string>;
/** 판단 띠 둘(Siemens 판별·찾지 못한 프로그램 — 302차 표본) */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');

// ───────────────────────── 판정 표 ─────────────────────────

/** 상태: 시작 화면(문서 없음·최근 문서 하나) · 단축키 창 · 문서(판단 띠 둘·알림 하나·패널 열림) · 재생 중(패널 닫힘 — 재생 띠) */
type State = 'start' | 'dialog' | 'doc' | 'playing';
const STRIP = '.play-strip:not(.sim-steps) button';
/** 자리: sel(그 상태의 누를 칸 — icon이 문자열이면 그 그림인 칸만, null이면 그림 없는 칸 하나), src(소스 글의 btn 줄 — [그림, 이름]), row(단축키 창 줄의 키 글 — 기능 글) */
interface Place {
  readonly where: string;
  readonly at?: State;
  readonly sel?: string;
  readonly icon?: string | null;
  readonly src?: readonly [file: string, re: RegExp];
  readonly row?: string;
  /** 무리 그림과 다른 그림을 두는 까닭 */
  readonly why?: string;
}
interface Group {
  readonly id: string;
  /** 이름·보이는 글이 모두 품어야 할 낱말 */
  readonly core: readonly string[];
  /** 무리 그림(없으면 null) */
  readonly icon: string | null;
  readonly places: readonly Place[];
  /** (라) 언어마다 핵심 낱말 — 자리 이름의 사전 값이 품어야 한다(빠진 언어는 까닭과 함께 skip) */
  readonly tr?: Partial<Record<Lang, string>>;
  readonly skip?: string;
  /** (라)를 이름 대신 풍선 글로 보는 무리(194차 — 보이는 글이 짧은 꼴) */
  readonly trTitle?: boolean;
}
const GROUPS: readonly Group[] = [
  {
    id: '닫기(창·패널·안내·알림)',
    core: ['닫기'],
    icon: 'close',
    tr: word('닫기'),
    places: [
      { where: '패널 머리 ✕', at: 'doc', sel: '.panel-head button', icon: 'close' },
      { where: '판단 띠 ✕', at: 'doc', sel: '.notice-bar button', icon: 'close' },
      { where: '알림 ×', at: 'doc', sel: '.toast button', icon: '×', why: '글자 × — 그린 ✕와 같은 X 꼴' },
      { where: '단축키 창 「닫기」', at: 'dialog', sel: '.sc-close', icon: null, why: '창 머리의 글 단추 — 낱말 그대로' },
    ],
  },
  {
    id: '끝내기(3D 보기 띠 ✕ — 띠를 닫아 그 방식이 끝남)',
    core: ['끝내기'],
    icon: 'close',
    // 310차 고침: 영어 Finish measuring·Stop stepping → End …(194차 「재생 끝내기」 End playback 쪽), 일본어 測定を終了 → 測定を終える
    tr: { en: 'End', ja: '終える', 'zh-CN': '结束', de: 'beenden' },
    places: [
      { where: '측정 띠 ✕', at: 'start', sel: '.measure-bar button', icon: 'close' },
      { where: '재생 띠 ✕', at: 'start', sel: STRIP, icon: 'close' },
      { where: '판재 따라가기 띠 ✕(sim.ts 소스 글)', src: ['src/app/sim.ts', /strip \? btn\('(\w+)', '([^']+)'/] },
    ],
  },
  {
    id: '재생',
    core: ['재생'],
    icon: 'play',
    tr: word('재생'),
    places: [
      { where: '도구 막대', at: 'doc', sel: '.toolbar button', icon: 'play' },
      { where: '패널 재생 칸', at: 'doc', sel: '.play-row button', icon: 'play' },
      { where: '재생 띠', at: 'doc', sel: STRIP, icon: 'play' },
      { where: '단축키 창 Space 줄', row: 'Space' },
    ],
  },
  {
    id: '멈춤(재생 중)',
    core: ['멈춤'],
    icon: 'pause',
    tr: word('멈춤'),
    places: [
      { where: '도구 막대', at: 'playing', sel: '.toolbar button', icon: 'pause' },
      { where: '패널 재생 칸', at: 'playing', sel: '.play-row button', icon: 'pause' },
      { where: '재생 띠', at: 'playing', sel: STRIP, icon: 'pause' },
      { where: '단축키 창 Space 줄', row: 'Space' },
    ],
  },
  {
    id: '처음으로',
    core: ['처음'],
    icon: 'first',
    tr: word('처음'),
    places: [
      { where: '패널 재생 칸', at: 'doc', sel: '.play-row button', icon: 'first' },
      { where: '재생 띠', at: 'start', sel: STRIP, icon: 'first' },
      { where: '판재 따라가기(sim.ts 소스 글)', src: ['src/app/sim.ts', /btn\('(first)', '([^']+)'/] },
    ],
  },
  {
    id: '이전 이동',
    core: ['이전 이동'],
    icon: 'stepBack',
    places: [
      { where: '패널 재생 칸', at: 'doc', sel: '.play-row button', icon: 'stepBack' },
      { where: '재생 띠', at: 'start', sel: STRIP, icon: 'stepBack' },
    ],
  },
  {
    id: '다음 이동',
    core: ['다음 이동'],
    icon: 'stepFwd',
    places: [
      { where: '패널 재생 칸', at: 'doc', sel: '.play-row button', icon: 'stepFwd' },
      { where: '재생 띠', at: 'start', sel: STRIP, icon: 'stepFwd' },
    ],
  },
  {
    id: '전체 경로 보기(재생을 끝내고 전체)',
    core: ['전체'],
    icon: 'all',
    // 194차: 영어·독일어 보이는 글 「전체」 All·Alle는 짧은 꼴 — 낱말은 풍선 글(전체 경로 보기)과 띠 ✕ 이름이 함께 쓴다
    tr: word('전체 경로'),
    trTitle: true,
    places: [
      { where: '패널 재생 칸 「전체」', at: 'doc', sel: '.play-row button', icon: 'all' },
      { where: '재생 띠 ✕', at: 'start', sel: STRIP, icon: 'close', why: '띠에서는 이 일이 띠를 닫는다(177차) — 측정 띠·따라가기 띠 ✕와 같은 자리·같은 꼴(띠 셋 ✕ 일관)' },
    ],
  },
  {
    id: '열기',
    core: ['열기'],
    icon: 'open',
    tr: word('열기'),
    places: [
      { where: '제목 막대', at: 'start', sel: '.title-actions button', icon: 'open' },
      { where: '시작 화면', at: 'start', sel: '.dz-actions button', icon: 'open' },
      { where: '단축키 창 Ctrl/⌘+O 줄', row: 'Ctrl/⌘+O' },
    ],
  },
  {
    id: '예제 열기',
    core: ['예제', '열기'],
    icon: 'sample',
    places: [
      { where: '제목 막대', at: 'start', sel: '.title-actions button', icon: 'sample' },
      { where: '시작 화면', at: 'start', sel: '.dz-actions button', icon: 'sample' },
    ],
  },
  {
    id: '전체 보기(맞춰 보기)',
    core: ['전체 보기'],
    icon: 'fit',
    places: [
      { where: '도구 막대', at: 'doc', sel: '.toolbar button', icon: 'fit' },
      { where: '단축키 창 F 줄', row: 'F' },
    ],
  },
  {
    id: 'PNG 저장',
    core: ['PNG 저장'],
    icon: 'image',
    places: [
      { where: '도구 막대(넓은 화면)', at: 'doc', sel: '.toolbar button', icon: 'image' },
      { where: '보기 설정 메뉴(휴대폰)', at: 'doc', sel: '.menu-wrap.narrow-only [role="menu"] > button:last-child', icon: null, why: '메뉴 항목은 모두 그림 없음' },
    ],
  },
  ...(
    [
      ['격자', 'grid', 0],
      ['뷰 큐브', 'cube', 1],
      ['좌표축', 'axes', 2],
    ] as const
  ).map(
    ([ko, icon, k]): Group => ({
      id: ko,
      core: [ko],
      icon,
      places: [
        { where: '도구 막대(넓은 화면)', at: 'doc', sel: '.toolbar button', icon },
        // 318차(일관된 차례): 보기 설정 메뉴는 원근·평행·그리기 넷·소재 깎기(7) 다음이 격자·뷰 큐브·좌표축(8~10) — 넓은 화면 차례
        { where: '보기 설정 메뉴(휴대폰)', at: 'doc', sel: `.menu-wrap.narrow-only [role="menuitemcheckbox"]:nth-of-type(${k + 8})`, icon: null, why: '메뉴 항목은 모두 그림 없음' },
      ],
    }),
  ),
  {
    id: '원근 투영',
    core: ['원근'],
    icon: 'perspective',
    tr: { en: word('원근').en, ja: word('원근').ja, 'zh-CN': word('원근')['zh-CN'] },
    skip: '독일어: 도구 막대 Perspektive(195차가 보이는 글·이름·풍선 글을 맞춤) ↔ 메뉴 항목 Perspektivische Projektion — 같은 어간, 맞추려면 다른 열쇠 값과 겹침(되옮기기 갈림) — 사용자 결정 거리',
    places: [
      { where: '도구 막대(넓은 화면)', at: 'doc', sel: '.toolbar button', icon: 'perspective' },
      // 보기 설정 메뉴 첫 항목(원근 투영 — 다음이 평행 투영·그리기 모드 넷)
      { where: '보기 설정 메뉴(휴대폰)', at: 'doc', sel: '.menu-wrap.narrow-only [role="menu"] > button:first-child', icon: null, why: '메뉴 항목은 모두 그림 없음' },
    ],
  },
  {
    id: '패널 열고 닫기',
    core: ['패널'],
    icon: 'panel',
    tr: word('패널'),
    places: [
      { where: '도구 막대', at: 'doc', sel: '.toolbar button', icon: 'panel' },
      { where: '패널 머리 ✕', at: 'doc', sel: '.panel-head button', icon: 'close', why: '켜고 끄는 도구 막대 단추 ↔ 패널 안 닫기 ✕(닫기 무리)' },
    ],
  },
  {
    id: '측정 켜고 끄기',
    core: ['측정'],
    icon: 'measure',
    tr: { ja: '測定', 'zh-CN': '测量', de: 'Messen' },
    skip: '영어: Measure ↔ End measuring(같은 어간 — 동사 꼴)',
    places: [
      { where: '도구 막대', at: 'doc', sel: '.toolbar button', icon: 'measure' },
      { where: '측정 띠 ✕', at: 'start', sel: '.measure-bar button', icon: 'close', why: '켜고 끄는 도구 막대 단추 ↔ 띠 ✕(끝내기 무리)' },
    ],
  },
  {
    id: '소재 깎기',
    core: ['소재 깎기'],
    icon: null,
    places: [
      { where: '그리기 메뉴(넓은 화면)', at: 'doc', sel: '.menu-wrap.wide-only [role="menuitemcheckbox"]', icon: null },
      // 318차: 넓은 화면 그리기 메뉴 안 차례(그리기 넷 다음)를 따라 일곱째
      { where: '보기 설정 메뉴(휴대폰)', at: 'doc', sel: '.menu-wrap.narrow-only [role="menuitemcheckbox"]:nth-of-type(7)', icon: null },
    ],
  },
  {
    id: '키보드 단축키(도움말)',
    core: ['키보드 단축키'],
    icon: null,
    places: [
      // 설정 메뉴 셋째 항목(테마·한 글자 단축키 다음 — app.ts settings 차례, 끝에 ? kbd)
      { where: '설정 메뉴 항목', at: 'start', sel: '.title-actions [role="menu"] > button:nth-of-type(3)', icon: null },
      { where: '단축키 창 제목', at: 'dialog', sel: '.sc-head h2', icon: null },
    ],
  },
];

/**
 * (나) 그림마다 하는 일(이름 낱말). 누를 칸(button·링크·role=button·메뉴 항목)의 제 그림 — 메뉴 단추 이름 옆 ▾(span.caret)는 장식이라 셈 밖.
 * chevron·down은 같은 그림(icons.ts 같은 path) — 그림만 단추로는 「다음 찾기」뿐(찾기 칸 옆 ∧∨ 짝 — 브라우저 찾기 막대 관례)
 */
const ICON_DOES: Readonly<Record<string, RegExp>> = {
  close: /닫기|끝내기/, // 이 칸(패널·안내·3D 보기 띠)을 닫음 — 띠는 닫으면 그 방식이 끝남
  '×': /닫기/,
  play: /^재생$/,
  pause: /멈춤$/,
  first: /^처음/,
  stepBack: /^이전 (이동|가공)$/,
  stepFwd: /^다음 (이동|가공)$/,
  all: /^전체$|끝까지/,
  toHere: /까지 그리기$/,
  open: /열기$/,
  sample: /^예제 열기$/,
  // 유입 ④-1: 시작 화면 「주소로 열기」(파일 주소로 열기 상자를 연다)
  link: /^주소로 열기$/,
  drop: /^NC 파일을/,
  fit: /^전체 보기$/,
  views: /^표준 뷰$/,
  perspective: /^원근 투영/,
  ortho: /^평행 투영/,
  render: /^그리기$/,
  grid: /^격자$/,
  cube: /^뷰 큐브$/,
  axes: /^좌표축$/,
  section: /^단면$/,
  measure: /^측정$/,
  image: /^PNG 저장$/,
  panel: /^패널$/,
  sliders: /^보기 설정$/,
  moon: /^앱 설정$/,
  sun: /^앱 설정$/,
  // 497차(G201 보기 1): 새 창일 때 이름 끝에 「(새 창)」 — 도구 링크는 독립 창만, GitHub는 늘
  apps: /^OpenCAD 도구(?:\(새 창\))?$/,
  code: /^GitHub\(새 창\)$/,
  reset: /^다시 재기$/,
  eye: / 보이기$/,
  eyeOff: / 보이기$/,
  lock: /방향 잠금/,
  track: /^끌어온 점 기억/,
  up: /^이전 찾기/,
  'chevron|down': /^다음 찾기/,
};
/** (나) 그림의 일 낱말 밖이어도 두는 것(판정) */
const EXCEPT: readonly { readonly icon: string; readonly name: RegExp; readonly why: string }[] = [
  {
    icon: 'close',
    name: /^최근 문서에서 .+ 지우기$/,
    why: '302차 판정 그대로(그 차수가 이 ✕의 이름·설명을 고치고 ✕를 둠) — ✕ 공통 뜻 「이 칸을 화면·목록에서 치움」(원래 파일 그대로·되돌리기 10초 303차), 휴지통으로 바꿀지는 사용자 결정 거리',
  },
];

/** (다) 수정 키 묶음 꼴(빈칸 없는 X+Y) — 표 밖 꼴·빈칸 꼴은 어김 */
const KEY_FORMS: Readonly<Record<string, string>> = {
  'Ctrl+O': '295차 판정 — 풍선 글·시작 화면 키 줄의 짧은 꼴(앱은 Ctrl·⌘을 같게 받아 맥에서도 맞음)',
  'Ctrl/⌘+O': '단축키 창 — 두 기기 다 적은 꼴(같은 표기법: 「Ctrl」 낱말·「+」 붙임)',
  'Ctrl/⌘+F': '단축키 창',
  'Ctrl/⌘+G': '단축키 창',
  'Shift+←': '재생 칸 풍선 글·창',
  'Shift+→': '재생 칸 풍선 글·창',
  'Shift+↑': '창(가상 커서)',
  'Shift+↓': '창(가상 커서)',
  'Shift+Tab': '창',
  'Shift+Enter': '찾기 풍선 글',
};
const MOD = /(?:Ctrl\/⌘|Ctrl|Strg|Cmd|Command|Shift|Alt|Option)\s*\+\s*[^\s,)·]+|⌘\s*[A-Z]\b/g;

// ───────────────────────── 이름·그림 셈 ─────────────────────────

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** 보이는 글(그림·aria-hidden 빼고) */
function textOf(n: Node): string {
  let s = '';
  for (const k of n.childNodes) {
    if (k.nodeType === 3) s += k.nodeValue ?? '';
    else if (k.nodeType === 1) {
      const e = k as Element;
      if (e.localName === 'svg' || e.getAttribute('aria-hidden') === 'true') continue;
      s += ` ${textOf(e)} `;
    }
  }
  return s;
}
/** 접근 이름(aria-labelledby → aria-label → 글 → title — 228·302차 셈을 줄인 꼴) */
function nameOf(el: Element): string {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) return clean(ids.split(/\s+/).map((id) => textOf(document.getElementById(id) ?? document.createElement('i'))).join(' '));
  return clean(el.getAttribute('aria-label') ?? '') || clean(textOf(el)) || clean(el.getAttribute('title') ?? '');
}
/** 그림 이름(같은 그림이면 「a|b」) — icons.ts 글을 같은 파서로 읽은 속 글로 맞춘다 */
const SIG = new Map<string, string>();
const sigOf = (svg: Element): string => clean(svg.innerHTML);
const CONTROL = 'button, a[href], [role="button"], [role^="menuitem"]';
/** 칸의 제 그림(▾ 장식·안에 든 다른 누를 칸의 그림 빼고) — 그림이 없고 글이 「×」면 '×', 아니면 null */
function iconOf(el: Element): string | null {
  for (const svg of el.querySelectorAll('svg')) {
    if (svg.closest('.caret') || svg.closest(CONTROL) !== el) continue;
    return SIG.get(sigOf(svg)) ?? '?';
  }
  return clean(el.textContent ?? '') === '×' ? '×' : null;
}

// ───────────────────────── 기다림·손으로 돌리는 rAF ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r, 5));
  }
};

// ───────────────────────── 걸음 ─────────────────────────

/** 자리 하나의 그때 모습(이름·보이는 글·풍선 글·그림 — 상태가 바뀌기 전에 적는다) */
interface Row {
  readonly name: string;
  readonly text: string;
  readonly title: string;
  readonly icon: string | null;
}
const rowOf = (el: Element): Row => ({ name: nameOf(el), text: clean(textOf(el)), title: el.getAttribute('title') ?? '', icon: iconOf(el) });
/** 상태마다 본 것: 자리 셈(무리 자리)·누를 칸(그림·이름)·풍선 글·키 글 */
interface Seen {
  readonly at: Partial<Record<State, Map<string, Row[]>>>;
  readonly controls: { state: State; icon: string; name: string; what: string }[];
  readonly keyTexts: string[];
}

function snap(state: State, seen: Seen): void {
  const m = new Map<string, Row[]>();
  for (const g of GROUPS)
    for (const p of g.places) {
      if (p.at !== state || !p.sel) continue;
      const all = [...document.querySelectorAll(p.sel)];
      m.set(`${g.id}|${p.where}`, (p.icon === undefined ? all : all.filter((el) => iconOf(el) === p.icon)).map(rowOf));
    }
  seen.at[state] = m;
  for (const el of document.querySelectorAll(CONTROL)) {
    const icon = iconOf(el);
    if (icon) seen.controls.push({ state, icon, name: nameOf(el), what: `${el.localName}.${[...el.classList].join('.')}` });
  }
  for (const el of document.querySelectorAll('[title]')) seen.keyTexts.push(el.getAttribute('title')!);
  for (const el of document.querySelectorAll('.start .keys, .sc-body kbd')) seen.keyTexts.push(clean(el.textContent ?? ''));
}

async function tour(): Promise<Seen> {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const backend = memoryBackend();
  backend.entries.set('a', { entry: { id: 'a', name: 'part.MPF', size: 2048, time: Date.now() - 3_600_000 }, data: enc.encode(SIE).buffer as ArrayBuffer });
  const app = new NcViewerApp(root, { recent: new RecentStore(backend) });
  const api = window.opencadApp!;
  const seen: Seen = { at: {}, controls: [], keyTexts: [] };

  await app.renderRecent();
  await until(() => !!root.querySelector('.recent-del'));
  snap('start', seen);

  // 단축키 창(? 키 — 조각은 위에서 이미 받음)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
  await until(() => !!document.querySelector('[role="dialog"][aria-modal="true"]'));
  snap('dialog', seen);
  document.querySelector<HTMLButtonElement>('.sc-close')!.click();
  await until(() => !document.querySelector('[role="dialog"][aria-modal="true"]'));

  // 문서: 판단 띠 둘·알림 하나·패널(재생 칸)
  expect(await app.openBuffer('part.MPF', enc.encode(SIE).buffer as ArrayBuffer)).toBe(true);
  api.togglePanel(true);
  api.setPanelTab('tools');
  await until(() => root.querySelectorAll('.notice-bar [data-notice]').length === 2 && !!root.querySelector('.play-row') && !!root.querySelector('.panel-body table.tools'));
  toast('새 버전이 있습니다.', 'info', 60_000);
  runFrames();
  snap('doc', seen);

  // 재생 중(패널 닫힘 — 재생 띠, 패널 재생 칸도 끝값으로 맞춰 둠)
  api.togglePanel(false);
  app.togglePlay();
  await until(() => !root.querySelector<HTMLElement>('.play-strip:not(.sim-steps)')!.hidden);
  snap('playing', seen);
  app.togglePlay();
  return seen;
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await loadPanelInfo();
  // 그림 표: icons.ts 모두 + 측정 도구 조각의 끌어온 점 단추 그림(measure-track.ts 모듈 안 ICON — 소스 글에서)
  const track = /const ICON =\s*'([^']+)' \+\s*'([^']+)';/.exec(read('src/app/measure-track.ts'));
  for (const [k, v] of [...Object.entries(ICONS), ...(track ? [['track', track[1]! + track[2]!] as const] : [])]) {
    const t = document.createElement('template');
    t.innerHTML = v;
    const s = sigOf(t.content.firstElementChild!);
    SIG.set(s, SIG.has(s) ? `${SIG.get(s)}|${k}` : k);
  }
});
beforeEach(() => {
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
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  vi.unstubAllGlobals();
});

describe('310차 일관된 식별(WCAG 3.2.4) — 실제 앱 상태마다', () => {
  it('(가) 같은 일 무리는 자리마다 같은 핵심 낱말·같은 그림, (나) 같은 그림은 같은 일, (다) 단축키 꼴, (라) 네 언어 핵심 낱말 — 어긴 것 목록 전체', async () => {
    const t0 = Date.now();
    const seen = await tour();
    const bad: string[] = [];
    /** 무리 자리마다 [이름, 보이는 글, 풍선 글, 그림] */
    const found = new Map<string, { name: string; text: string; title: string; icon: string | null }[]>();
    for (const g of GROUPS) {
      for (const p of g.places) {
        const key = `${g.id}|${p.where}`;
        let rows: { name: string; text: string; title: string; icon: string | null }[] = [];
        if (p.src) {
          const m = p.src[1].exec(read(p.src[0]));
          if (m) rows = [{ name: m[2]!, text: '', title: m[2]!, icon: m[1]! }];
        } else if (p.row !== undefined) {
          rows = SHORTCUTS.flatMap((s) => s.rows)
            .filter((r) => r.keys.join(' ') === p.row)
            .map((r) => ({ name: r.label, text: r.label, title: '', icon: null }));
        } else {
          rows = [...(seen.at[p.at!]?.get(key) ?? [])];
        }
        found.set(key, rows);
        if (!rows.length) {
          bad.push(`(가) ${g.id} · ${p.where}: 자리를 찾지 못함(${p.sel ?? p.row ?? String(p.src?.[1])}${p.icon !== undefined ? ` · 그림 ${p.icon}` : ''})`);
          continue;
        }
        const want = p.icon !== undefined ? p.icon : g.icon;
        if (p.sel && want !== g.icon && !p.why) bad.push(`(가) ${g.id} · ${p.where}: 그림 ${want}가 무리 그림 ${g.icon}와 다른데 까닭 없음`);
        for (const r of rows) {
          for (const c of g.core) {
            if (!r.name.includes(c)) bad.push(`(가) ${g.id} · ${p.where}: 이름 「${r.name}」에 「${c}」 없음`);
            if (r.text && r.text !== '×' && !r.text.includes(c)) bad.push(`(가) ${g.id} · ${p.where}: 보이는 글 「${r.text}」에 「${c}」 없음`);
          }
          if (p.src && r.icon !== g.icon && !p.why) bad.push(`(가) ${g.id} · ${p.where}: 그림 ${r.icon}(무리 그림 ${g.icon})`);
        }
      }
      // (라) 네 언어: 자리 이름(trTitle이면 풍선 글)의 사전 값이 그 언어 핵심 낱말을 품는다
      if (g.tr)
        for (const lang of LANGS) {
          const w = g.tr[lang];
          if (!w) continue;
          for (const p of g.places)
            for (const r of found.get(`${g.id}|${p.where}`) ?? []) {
              const ko = g.trTitle ? r.title : r.name;
              if (!ko) continue;
              const v = dict(lang)[ko];
              if (v === undefined) bad.push(`(라) ${lang} ${g.id} · ${p.where}: 사전에 「${ko}」 없음`);
              else if (!v.toLowerCase().includes(w.toLowerCase())) bad.push(`(라) ${lang} ${g.id} · ${p.where}: 「${ko}」 ${v} ⊅ ${w}`);
            }
        }
      if (g.tr && LANGS.some((l) => !g.tr![l]) && !g.skip) bad.push(`(라) ${g.id}: 빠진 언어의 까닭 없음`);
    }
    // (나) 같은 그림 · 다른 일
    const uses = new Map<string, Set<string>>();
    for (const c of seen.controls) {
      const re = ICON_DOES[c.icon];
      if (!uses.has(c.icon)) uses.set(c.icon, new Set());
      uses.get(c.icon)!.add(c.name);
      if (!re) bad.push(`(나) 표에 없는 그림 ${c.icon}: 「${c.name}」 ${c.what}(${c.state})`);
      else if (!re.test(c.name) && !EXCEPT.some((x) => x.icon === c.icon && x.name.test(c.name))) bad.push(`(나) 그림 ${c.icon}이 다른 일: 「${c.name}」 ${c.what}(${c.state}) — 그 그림의 일 ${re}`);
    }
    // (다) 단축키 꼴
    const forms = new Set<string>();
    for (const t of seen.keyTexts) for (const m of t.matchAll(MOD)) forms.add(m[0]);
    for (const r of SHORTCUTS.flatMap((s) => s.rows)) for (const k of r.keys) for (const m of k.matchAll(MOD)) forms.add(m[0]);
    for (const f of forms) if (!(f in KEY_FORMS)) bad.push(`(다) 표 밖 단축키 꼴 「${f}」`);
    console.info(
      `310차: 무리 ${GROUPS.length} · 자리 ${[...found.values()].reduce((a, r) => a + r.length, 0)} · 그림 단추 ${seen.controls.length}(그림 ${uses.size}) · 키 꼴 ${[...forms].join(' ')} · 어김 ${bad.length} · ${Date.now() - t0} ms`,
    );
    expect(bad).toEqual([]);
    // 표가 본 것만 남게: 다녀간 상태에서 쓰이지 않은 예외는 지운다
    expect(EXCEPT.filter((x) => !seen.controls.some((c) => c.icon === x.icon && x.name.test(c.name))).map((x) => String(x.name))).toEqual([]);
  });

  it('셈이 어김을 잡는다(스스로 확인): 그림 ✕ 「지우기」·표에 없는 그림·빈칸 단축키 꼴', () => {
    document.body.innerHTML = `<button type="button" aria-label="고른 것 지우기">${ICONS.close}</button><button type="button" aria-label="무엇">${ICONS.search}</button><span title="파일 열기 (Ctrl + O) · ⌘O"></span>`;
    const icons = [...document.querySelectorAll('button')].map((b) => [iconOf(b), nameOf(b)] as const);
    expect(icons).toEqual([
      ['close', '고른 것 지우기'],
      ['search', '무엇'],
    ]);
    expect(ICON_DOES.close!.test('고른 것 지우기')).toBe(false);
    expect('search' in ICON_DOES).toBe(false);
    const forms = [...(document.querySelector('span')!.getAttribute('title') ?? '').matchAll(MOD)].map((m) => m[0]);
    expect(forms).toEqual(['Ctrl + O', '⌘O']);
    expect(forms.filter((f) => f in KEY_FORMS)).toEqual([]);
  });
});
