// @vitest-environment jsdom
/**
 * 228차(WCAG 2.5.3 이름 안의 보이는 글 — Label in Name): 글이 보이는 누를 칸의 접근 이름(aria-label·aria-labelledby·title이 이름이 되는 경우)이 보이는 글을 담는지
 * 다섯 언어 화면에서 본다(.runtime/r228/progress.md 표와 같은 번호). 말로 조작하는 사용자가 화면에 보이는 낱말로 그 칸을 부를 수 있어야 한다.
 * - 감사(.runtime/r228 — 222차 걸음 넓은 화면 17·휴대폰 6 × 다섯 언어)로 정한 표의 꼴마다 그 꼴이 보이는 상태 셋만 센다(리드 요청 — CI 시간: 처음 실행 21초):
 *   ① 처음 화면 + 단축키 창(#1·#3·#4), ② 예제 프로그램 코드 탭(#2·#4·#6), ③ 같은 문서 깎기 탭(#7·#8·#9). 앱은 한 번 붙이고 상태마다 언어 메뉴로 ko·en·ja·zh-CN·de를 돌며
 *   (다음 상태는 거꾸로 — 앱이 패널·띠를 다시 그리고 번역층이 글·속성을 다시 옮김) 같은 DOM을 넓은 화면(1280×800 마우스)·휴대폰(390×844 손가락) CSS 두 꼴로 센다
 *   (휴대폰 꼴은 CSS로 글이 숨는 칸 — 도구·제목 막대 글, 시작 화면 마우스·손가락 글 — 만 갈림).
 * - 셈 대상: 누를 칸(222차 SEMANTIC) 가운데 보이는 글(CSS로 숨은 마디·그림 빼고 aria-hidden 글은 넣음 — 입력 칸은 감싼 라벨·설정 줄 이름·열 머리·자리 글)이 있고
 *   이름이 그 글 그대로가 아닌 칸(aria-label·aria-labelledby·title, 또는 aria-hidden 글이 빠진 글 이름). 그린 칸은 모두 표(TABLE)의 한 꼴에 들어야 한다.
 * - 새 칸 막기는 소스 글로: src의 이름 다는 자리(aria-label·aria-labelledby 줄)는 모두 SITES 표(DOM 표 꼴 번호 또는 셈 밖 까닭)에 들어야 한다 — 새 자리면 판정과 함께 표에.
 * - 담는가: 대소문자·문장부호·기호를 빼고 빈칸을 모은 글(한자·가나·한글 옆 빈칸은 뺌)로 견준다. 184차 꼴 — 한 글자 낱말(R)로 끝나면 이름에서 뒤가 글자로 이어지지 않아야,
 *   한 줄 이름이 여러 칸을 부르면 칸 몫 조각(「 · 」·「・」·「 — 」·「 – 」로 가름, 끝 단위 괄호 뺀 낱말도) 하나. 다른 언어에서 한글이 남으면 어긋남.
 * - jsdom은 CSS를 그리지 않아 숨김(display: none)은 vlist·styles·shortcuts.css 규칙을 읽어 그 꼴의 @media만 켜고 특정도·차례로 겹쳐 셈한다(222차 꼴을 display 하나로 줄임).
 * 고친 것: 시작 화면 열기 칸 — 이름(「NC 파일 열기 — 눌러서 고르거나 끌어다 놓기」)이 보이는 제목을 다섯 언어 모두 품지 않았다 → 보이는 제목 둘을 감싼 칸을 aria-labelledby로.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(222차 꼴).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
import { RecentStore } from '../../src/app/recent';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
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

// 처음 화면 최근 문서(Siemens 짧은 프로그램 — 여는 것은 아니고 목록 줄만)
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');

const LANGS = ['ko', 'en', 'ja', 'zh-CN', 'de'] as const;

// ───────────────────────── 감사 표 ─────────────────────────

/** 담음 = 이름이 보이는 글을 담음(지킴) · 고침 = 228차에 고쳐 담음(지킴) · 셈 밖 = 보이는 글이 이름표가 아닌 칸(까닭) */
type How = '담음' | '고침' | '셈 밖';
/** whole = 보이는 글 통째 · front = 앞 조각(자리 글의 「찾기 — 보기…」) · piece = 칸 몫 조각 하나(끝 단위 괄호 뺀 낱말도) */
type Part = 'whole' | 'front' | 'piece';
interface Entry {
  readonly n: number;
  readonly sel: string;
  readonly what: string;
  readonly how: How;
  readonly part?: Part;
  /** 보이는 글을 정하는 칸(기본: 그 칸의 글 — 입력 칸은 감싼 라벨·줄 이름·열 머리·자리 글) */
  readonly label?: (el: Element, c: Ctx) => string;
}
/** 위에서 처음 맞는 꼴이 그 마디의 꼴(progress.md 표 번호 그대로) */
const TABLE: readonly Entry[] = [
  { n: 1, sel: '.sc-body', what: '단축키 창 본문(굴림 영역 — 이름은 보이는 창 제목을 aria-labelledby로, 본문 글은 이름표가 아님)', how: '셈 밖' },
  { n: 2, sel: '.vlist', what: '코드 목록 상자(보이는 글은 프로그램 줄 — 파일 글, 이름표가 아님)', how: '셈 밖' },
  {
    n: 3,
    sel: '.dropzone',
    what: '시작 화면 열기 칸(보이는 제목 — 마우스·손가락 가운데 보이는 하나)',
    how: '고침',
    part: 'whole',
    label: (el, c) => {
      const t = [...el.querySelectorAll('.dz-title')].find((p) => shown(p, c));
      return t ? textOf(t, c, false) : '';
    },
  },
  { n: 4, sel: '.tbtn', what: '제목·도구 막대 버튼·링크(그림 + 글 — 설정 ⊂ 앱 설정·원근 ⊂ 원근 투영(…)·멈춤 ⊂ 재생 멈춤)', how: '담음', part: 'whole' },
  { n: 5, sel: '.sim-steps .mb-btn', what: '가공 하나씩 따라가기 단추(깎기 탭 「끝까지」 ⊂ 「모든 가공 깎기(끝까지)」)', how: '담음', part: 'whole' },
  { n: 6, sel: '.code-search input', what: '코드 찾기 칸(자리 글 앞 조각 「찾기」 ⊂ 「코드에서 찾기」)', how: '담음', part: 'front' },
  { n: 7, sel: 'label.prop-row select, label.prop-row input', what: '설정 줄 고르기·숫자 칸(감싼 라벨 글)', how: '담음', part: 'whole' },
  { n: 8, sel: '.prop-row .xyz-input input, .prop-row .sim-pair input, .prop-row .sim-pair select', what: '설정 줄의 여러 칸(줄 이름의 칸 몫 조각 — 축·최소·최대·노즈 R·방향)', how: '담음', part: 'piece' },
  { n: 9, sel: 'table.sim-tools select, table.sim-tools input, table.sim-bodies input', what: '깎기 공구 표 칸(열 머리 — 종류·지름·모서리 R·끝 각 · 576차 자루·홀더 치수 넷)', how: '담음', part: 'piece' },
];

/**
 * 소스 글의 이름 다는 자리(주석 밖 줄 — aria-label·aria-labelledby 속성 글·setAttribute('aria-label')): [파일, 줄 조각, 줄 수, 판정].
 * 판정은 DOM 표 꼴 번호(#n — 보이는 글이 있는 칸) 또는 셈 밖 까닭(그림·기호만·누를 칸 아님·보이는 이름표 없음·번역층·읽기). 새 자리가 생기면 판정과 함께 여기에(보이는 글이 있으면 DOM 표에도)
 */
const SITES: readonly (readonly [string, string, number, string])[] = [
  ['src/app/i18n.ts', "for (const name of ['title','aria-label'", 1, '번역층 — 이름 속성을 옮기는 자리'],
  ['src/app/i18n.ts', "el.setAttribute('aria-label', label)", 1, '언어 버튼·목록 이름(그림만 — 셈 밖)'],
  ['src/app/i18n.ts', "attributeFilter:['title','aria-label'", 1, '번역층 감시'],
  ['src/app/dom.ts', "class: 'toast-x'", 1, '알림 닫기(기호 ×만)'],
  ['src/app/panel.ts', "class: 'panel-tabs', role: 'tablist'", 1, '탭 줄 무리(누를 칸 아님)'],
  ['src/app/panel.ts', "class: 'icon-btn'", 1, '패널 닫기(그림만)'],
  ['src/app/panel.ts', "'aria-label': '문서 패널'", 1, '영역(누를 칸 아님)'],
  ['src/app/panel.ts', "this.body.setAttribute('aria-labelledby'", 1, '탭 몸통(이름 = 보이는 탭 글)'],
  ['src/app/panel.ts', "getAttribute('aria-label') ?? el.closest('label')", 1, '읽기 — 초점 열쇠'],
  ['src/app/panel-late.ts', "'aria-label': '재생 속도'", 1, '재생 속도 고르기(보이는 이름표 없음 — 고른 값만)'],
  ['src/app/panel-late.ts', "'aria-label': '재생 위치'", 1, '재생 막대(보이는 글 없음)'],
  ['src/app/panel-late.ts', "title, 'aria-label': label, html: icon(ic)", 1, '재생 막대 한 이동·여기까지(그림만)'],
  ['src/app/panel.ts', "this.code.el.setAttribute('aria-label', '프로그램 코드')", 1, '#2'],
  ['src/app/panel-late.ts', "placeholder: '찾기 — T5", 1, '#6'],
  ['src/app/panel-late.ts', "title: label, 'aria-label': label, html: icon(ic)", 1, '찾기 ↑↓(그림만)'],
  ['src/app/app.ts', "title, 'aria-label': label, html:", 1, '#4'],
  // 497차(G201 보기 1): 새 창일 때 이름 끝에 「(새 창)」 — 보이는 글이 앞머리라 2.5.3 그대로
  ['src/app/app.ts', "'aria-label': alone ? 'OpenCAD 도구(새 창)' : 'OpenCAD 도구'", 1, '#4'],
  ['src/app/app.ts', "'aria-label': 'GitHub(새 창)'", 1, '#4'],
  ['src/app/app.ts', "class: 'toolbar', role: 'toolbar'", 1, '도구 막대 무리(누를 칸 아님)'],
  ['src/app/app.ts', "'aria-label': '측정 끝내기'", 1, '측정 띠 ✕(그림만)'],
  ['src/app/app.ts', "class: 'measure-bar', role: 'group'", 1, '측정 띠 무리(누를 칸 아님)'],
  ['src/app/app.ts', "'aria-labelledby': 'dz-name'", 1, '#3'],
  ['src/app/app.ts', "'aria-label': '지원 형식'", 1, '형식 목록(누를 칸 아님)'],
  ['src/app/app.ts', "'aria-labelledby': 'recent-title'", 1, '최근 문서 영역(누를 칸 아님)'],
  ['src/app/app.ts', "class: 'recent-del'", 1, '최근 문서 지우기(그림만)'],
  ['src/app/app.ts', "'aria-label': '단면 위치'", 1, '단면 위치 막대(보이는 글 없음)'],
  ['src/app/app.ts', "'aria-label': '단면 보기'", 1, '단면 상자(대화 상자 — 누를 칸 아님)'],
  ['src/app/app.ts', "'aria-label': '자를 축'", 1, '단면 축 무리(누를 칸 아님 — 축 버튼은 글 이름)'],
  ['src/app/app.ts', "this.themeBtn.setAttribute('aria-label', '앱 설정')", 1, '#4'],
  ['src/app/app.ts', "this.projBtn.setAttribute('aria-label'", 1, '#4'],
  ['src/app/app.ts', "this.playBtn.setAttribute('aria-label'", 1, '#4'],
  ['src/app/app.ts', "class: 'mb-btn icon', type: 'button', title: label, 'aria-label': label", 1, '재생 띠 버튼(그림만)'],
  ['src/app/app.ts', "'aria-label': '재생 속도'", 1, '재생 띠 속도 고르기(보이는 이름표 없음)'],
  ['src/app/app.ts', "'aria-label': '재생 위치'", 1, '재생 띠 막대(보이는 글 없음)'],
  ['src/app/app.ts', "class: 'play-strip', role: 'group'", 1, '재생 띠 무리(누를 칸 아님)'],
  ['src/app/app.ts', "s.play.setAttribute('aria-label'", 1, '재생 띠 재생(그림만)'],
  // 575차 견주기 탭
  ['src/app/compare-ui.ts', "'aria-label': label, html: icon(ic)", 1, '이전·다음 차이 단추(그림만)'],
  ['src/app/compare-ui.ts', "class: 'cmp-nav', role: 'group'", 1, '차이 오가기 단추 무리(누를 칸 아님)'],
  ['src/app/compare-ui.ts', "class: 'cmp-lines', 'aria-label'", 1, '두 프로그램의 줄 목록(누를 칸 아님)'],
  ['src/app/target-ui.ts', "id: `${id}-spots`, 'aria-label': from ?", 1, '596차 나눌 자리의 목록(누를 칸 아님 — 줄마다의 단추는 보이는 글이 이름. 601차: 더한 파일이면 파일 이름을 앞에)'],
  ['src/app/target-ui.ts', "'aria-label': '물림이 바뀐 것으로 보이는 자리'", 1, '601차 나누라고 권하는 자리의 목록(누를 칸 아님)'],
  ['src/app/shape-ui.ts', "h('ul', { class: 'warn-list', 'aria-label': label })", 1, '590차 깎은 모양이 다른 곳의 목록(누를 칸 아님)'],
  ['src/app/panel-info.ts', "const eye = h('button'", 1, '공구 표 눈(그림만)'],
  ['src/app/panel-info.ts', "class: 'linkish', type: 'button', title: '가장 깊은 절삭 줄로'", 1, '공구 표 Z 최저(302차 — 이름 = 보이는 수 + 공구 칸 글, 수가 앞; 이 시험 걸음 밖 공구 탭 — names302가 셈)'],
  ['src/app/panel-info.ts', "h('th', { 'aria-label': '보이기' }", 1, '표 머리(누를 칸 아님)'],
  ['src/app/panel-info.ts', "'aria-labelledby': 'panel-groups-title'", 1, '켜고 끄는 줄 무리(이름 = 보이는 묶음 제목)'],
  ['src/app/panel-info.ts', "'aria-label': '주 프로그램'", 1, '#7'],
  ['src/app/panel-info.ts', "'aria-label': 'G-code 형식'", 1, '#7'],
  // 579차: 기계·읽기 설정의 고르기 — 이름이 줄 이름(보이는 글)과 같음(#7과 같은 꼴)
  ['src/app/panel-info.ts', "'aria-label': '5축 기계 구조'", 1, '#7'],
  ['src/app/panel-info.ts', "'aria-label': '기본 단위'", 1, '#7'],
  ['src/app/panel-info.ts', "class: 'num-input', 'aria-label': label, placeholder", 1, '#7'],
  ['src/app/panel-info.ts', "노즈 R(mm)`, placeholder: 'R'", 1, '#8'],
  ['src/app/panel-info.ts', '공구 방향`', 1, '#8'],
  ['src/app/panel-info.ts', "'aria-label': '선반 G 코드 체계'", 1, '#7'],
  // 306차(WCAG 1.3.1 — structure306): 표·칸 묶음·이름-값 짝의 값 칸 이름 = 보이는 글 칸(누를 칸 아님)
  ['src/app/panel-info.ts', "'aria-labelledby': `panel-tab-${d.panelTab}`", 3, '공구·가공·변수 탭 표(이름 = 보이는 탭 글 — 누를 칸 아님)'],
  ['src/app/panel-info.ts', "el.setAttribute('aria-labelledby', by.id)", 1, '이름-값 짝의 값 칸·칸 묶음(이름 = 보이는 이름 칸·묶음 제목 — 누를 칸 아님)'],
  ['src/app/sim.ts', "el.setAttribute('aria-labelledby', by.id)", 1, '깎기 탭 이름-값 짝의 값 칸·칸 묶음·공구 표(이름 = 보이는 글 — 누를 칸 아님)'],
  ['src/app/notices.ts', "'aria-label': '이 안내 닫기'", 1, '판단 띠 ✕(그림만)'],
  ['src/app/measure-track.ts', "'aria-label': TRACK_LABEL", 1, '끌어온 점(배지 수 — 사전 it)'],
  ['src/app/measure-track.ts', "this.button.setAttribute('aria-label', (this.label = label))", 1, '끌어온 점(배지 수 — 사전 it)'],
  ['src/app/shortcuts.ts', "class: 'sc-body', role: 'region'", 1, '#1'],
  ['src/app/shortcuts.ts', "class: 'sc-box', role: 'dialog'", 1, '단축키 창 상자(대화 상자 — 이름 = 보이는 제목)'],
  // 유입 ④-1: 다른 사이트 파일 묻기·「주소로 열기」 상자(url-dialog.ts openModal — 대화 상자, 누를 칸 아님)
  ['src/app/url-dialog.ts', "class: 'sc-box ud-box', role: 'dialog'", 1, '주소로 열기 상자 둘(대화 상자 — 이름 = 보이는 제목)'],
  ['src/app/sim.ts', "getAttribute('aria-label') ?? el.closest('label')", 1, '읽기 — 초점 열쇠'],
  ['src/app/sim.ts', "class: 'num-input', 'aria-label': label })", 1, '#8'],
  ['src/app/sim.ts', "class: 'num-input', 'aria-label': label, placeholder: hint })", 1, '#8 꼴 — 619차 절삭 조건의 한계 칸(보이는 줄 이름 다음에 최소 · 최대)'],
  // 591차: 옮길 값 셋 — 보이는 줄 이름 「X · Y · Z 옮길 거리(mm)」는 칸 셋에 함께라 칸마다 축을 이름에
  ['src/app/target-ui.ts', "class: 'num-input stl-move', 'aria-label'", 1, '#8'],
  // 592차: 위로 올 면·돌림 — 이름은 보이는 줄 이름 그대로, 아래에서 깎는 쪽은 앞에 묶음 제목을 더해 그 줄 이름을 품는다
  ['src/app/target-ui.ts', "h('select', { class: 'select', id: `${id}-${key}`", 1, '#7'],
  // 597차: 물림마다의 칸 — 묶음 제목 「N번째 물림」을 앞에 붙이고 보이는 글을 그대로 품는다(같은 이름의 단추가 물림마다 있다. 이 시험 걸음 밖 — target-ui597이 다섯 언어로)
  ['src/app/target-ui.ts', "h('select', { class: 'select', 'aria-label': named(nth, '깎는 쪽') }", 1, '#7'],
  ['src/app/target-ui.ts', "'aria-label': of ? named(of, text) : null }", 1, '597차 물림마다의 단추(이름 = 몇 번째 물림: 보이는 글 — target-ui597)'],
  ['src/app/target-ui.ts', "nth.setAttribute('aria-label', named(of, text))", 1, '#7'],
  // 613차: 고정구(보이는 줄 이름을 그대로 품고 앞에 바이스 · 파일 이름. 이 시험 걸음 밖 — tests/app/fixture613이 네 언어로)
  ['src/app/fixture-ui.ts', "'aria-label': '바이스 — 무는 쪽'", 1, '#7'],
  ['src/app/fixture-ui.ts', "'aria-label': mixText([fileText(f.name)", 1, '#7'],
  ['src/app/sim.ts', "'aria-label': '해상도(긴 변 칸)'", 1, '#7'],
  ['src/app/sim.ts', "'aria-label': '색'", 2, '#7'],
  // 614차: 선반 — 단면 그림과 가공마다의 표(보이는 글이 없는 이름), 공구 표의 칸(열 머리에 공구를 붙인 이름 — 밀링의 공구 표와 같은 꼴)
  ['src/app/turn-ui.ts', "role: 'img', 'aria-label': hold ? '깎은 모양과 척 · 심압대의 단면' : '깎은 모양의 단면'", 1, '#7'],
  // 615차: 줄 고치기
  ['src/app/doc-late.ts', "class: 'btn small icon-only edit-btn'", 1, '줄 고치기 단추(그림만)'],
  ['src/app/doc-late.ts', "class: 'btn small icon-only restart-btn'", 1, '이 줄부터 다시 시작 단추(그림만)'],
  ['src/app/restart-ui.ts', "'aria-label': '더한 줄과 까닭'", 1, '표(누를 칸 아님)'],
  ['src/app/restart-ui.ts', "'aria-label': '되살린 상태'", 1, '표(누를 칸 아님)'],
  ['src/app/restart-ui.ts', "role: 'img', 'aria-label': uiText(label)", 1, '그림(누를 칸 아님 — 밑의 이름과 같은 글)'],
  ['src/app/edit-ui.ts', "title, 'aria-label': label, html: ICON[key]", 1, '줄 더하기 · 지우기 · 되돌리기 · 다시 하기(그림만)'],
  ['src/app/edit-ui.ts', "class: 'code-edit', role: 'group', 'aria-label': '줄 고치기'", 1, '무리(누를 칸 아님)'],
  ['src/app/edit-ui.ts', "h('span', { role: 'img', 'aria-label': uiText(t), title: uiText(t) }", 1, '줄의 표시 ± + −(그림 — 누를 칸 아님)'],
  ['src/app/edit-ui.ts', "class: 'ce-input', type: 'text'", 1, '줄을 고치는 칸(보이는 줄 번호가 이름 「N번 줄 고치기」 안에)'],
  ['src/app/edit-ui.ts', "'aria-label': '고치기 전과 뒤'", 1, '표(누를 칸 아님)'],
  ['src/app/turn-ui.ts', "'aria-label': '가공마다 한꺼번에 깎는 양'", 1, '#7'],
  ['src/app/turn-ui.ts', "'aria-label': mixText([fileText(named)", 1, '#7'],
  ['src/app/sim.ts', "'aria-label': '깎을 면'", 1, '#7'],
  // 584차: 짝 고치기 고르기 셋(보이는 줄 이름과 같은 글)
  ['src/app/compare-set.ts', "h('select', { class: 'select', 'aria-label': label })", 1, '#7'],
  // 585차: 차례로 이을 프로그램의 목록과 줄마다의 「빼기」(이름에 보이는 글이 든다)
  // 588차: 「한꺼번에 인쇄·저장」의 고르기 둘(행의 라벨이 감쌈)과 고를 짝의 묶음
  ['src/app/compare-set.ts', "h('select', { class: 'select', 'aria-label': label }, ...of.map(", 1, '#7'],
  ['src/app/compare-set.ts', "role: 'group', 'aria-label': '담을 짝 고르기'", 1, '고를 짝의 묶음(누를 칸 아님)'],
  ['src/app/compare-set.ts', "h('ol', { class: 'warn-list job-files', role: 'list', 'aria-label'", 1, '돌리는 차례의 목록(누를 칸 아님)'],
  ['src/app/compare-set.ts', "off.setAttribute('aria-label', `${fmtInt(n + 1)}번째 빼기`)", 1, '「N번째 빼기」 — 보이는 글 「빼기」가 이름 끝에 그대로'],
  ['src/app/sim.ts', "{ 'aria-label': mixText([{ file: named }", 1, '#9'],
  ['src/app/sim.ts', "'aria-label': label, html: `${icon(ic)}${text", 1, '#5'],
  ['src/app/sim.ts', "'aria-label': '깎은 가공 수'", 1, '따라가기 막대(보이는 글 없음)'],
  ['src/app/sim.ts', "'aria-label': '가공 하나씩 따라가기'", 1, '따라가기 무리(누를 칸 아님)'],
  ['src/app/measure-lock.ts', "class: 'mb-btn icon mb-lock'", 1, '방향 잠금(그림만)'],
  // 312차(WCAG 1.1.1 — nontext312): 뜻 있는 그림의 대체 이름(누를 칸 아님 — 보이는 글 없음)
  ['src/app/panel-info.ts', "class: 'swatch', role: 'img', 'aria-label': rgb", 1, '공구 색 견본(그림 — 이름 = 그 색 값)'],
  // 605차: 한꺼번에 깎는 양 — 공구 표(누를 칸 아님)와 부피율 그림(그림 — 이름과 같은 글이 바로 밑에 보임)
  ['src/app/air-ui.ts', "class: look, 'aria-label': '공구마다 이송으로 허공을 지난 시간'", 1, '표의 이름(누를 칸 아님)'],
  // 618차: 기계의 이동 범위
  ['src/app/book-ui.ts', "'aria-label': k.word }", 1, '기계 · 기준 고르기(보이는 줄 이름과 같은 글)'],
  ['src/app/book-ui.ts', "'aria-label': say.name }", 1, '기계 · 기준의 이름 칸(보이는 줄 이름과 같은 글)'],
  ['src/app/cond-ui.ts', "class: look, 'aria-label': '공구마다의 절삭 조건'", 1, '표의 이름(누를 칸 아님)'],
  ['src/app/comp-ui.ts', "'aria-label': '보정을 켠 줄에 적힌 길'", 1, '#5 꼴 — 621차 보정을 켠 길을 무엇으로 볼지(보이는 줄 이름과 같은 글)'],
  ['src/app/port-ui.ts', "'aria-label': `이 줄들에서 찾아 바꾸기 — ", 1, '보이는 글 「이 줄들에서 찾아 바꾸기」로 시작하고 코드의 이름을 더함(621차)'],
  ['src/app/reach-ui.ts', "el.setAttribute('aria-label', `${label} 반경 보정 값`)", 1, '#5 꼴 — 620차 반경 보정 값의 칸(보이는 줄 이름 D1 다음에 무엇인지)'],
  ['src/app/seat-ui.ts', "role: 'group', 'aria-label': `${r.name} 원점`", 1, '셈 밖 — 645차 칸 묶음(누를 칸 아님)'],
  ['src/app/seat-ui.ts', "'aria-label': `${r.name} 원점 ${axis}(${u})`", 1, '#5 꼴 — 645차 좌표계마다의 수 칸(보이는 줄 이름 G55 다음에 축과 단위)'],
  ['src/app/sim.ts', "const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t, code])", 1, '#24 꼴 — 645차 자리들의 소재 · 고칠 자리(감싼 label의 보이는 글과 같음)'],
  ['src/app/reach-ui.ts', "'aria-label': `${label} — ${AXES[a]}`", 1, '#5 꼴 — 축마다의 수 칸(보이는 줄 이름 다음에 축)'],
  ['src/app/doc-late.ts', "class: 'btn small icon-only place-btn'", 1, '프로그램 옮기고 돌리기 단추(그림만, 624차)'],
  ['src/app/place-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 624차 옮기는 양 · 각 · 벌 수 · 간격의 칸(보이는 줄 이름과 칸 앞의 글을 이은 것)'],
  ['src/app/place-ui.ts', "role: 'group', 'aria-label': label", 1, '셈 밖 — 624차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/place-ui.ts', "h('select', { class: 'select', 'aria-label': label }", 1, '셈 밖 — 624차 고르기(보이는 줄 이름과 같은 글)'],
  ['src/app/place-ui.ts', "'aria-label': '깎는 범위'", 1, '표의 이름(누를 칸 아님, 624차)'],
  ['src/app/place-ui.ts', "'aria-label': '넣은 코드와 근거'", 1, '표의 이름(누를 칸 아님, 624차)'],
  ['src/app/place-ui.ts', "role: 'img', 'aria-label': uiText('위에서 본", 1, '그림(누를 칸 아님, 624차)'],
  ['src/app/join-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 625차 더한 프로그램의 자리와 각의 칸(몇 번째 프로그램인지와 칸 앞의 글)'],
  ['src/app/join-ui.ts', "h('select', { class: 'select', 'aria-label': label }", 1, '셈 밖 — 625차 고르기(보이는 줄 이름)'],
  ['src/app/join-ui.ts', "role: 'group', 'aria-label': says", 1, '셈 밖 — 625차 프로그램 하나의 칸 묶음(누를 칸 아님)'],
  ['src/app/join-ui.ts', "role: 'group', 'aria-label': '여러 자리에 놓기'", 1, '셈 밖 — 644차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/join-ui.ts', "role: 'group', 'aria-label': '건너가는 높이'", 1, '셈 밖 — 644차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/join-ui.ts', "'aria-label': '자리마다의 원점'", 1, '표의 이름(누를 칸 아님, 644차)'],
  ['src/app/join-ui.ts', "role: 'group', 'aria-label': '깎는 차례'", 1, '셈 밖 — 625차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/join-ui.ts', "el.dataset.i18nKeep = 'aria-label'", 1, '셈 밖 — 625차 공구 이름이 든 고르기의 이름은 옮기지 않음'],
  ['src/app/join-ui.ts', "'aria-label': '공구와 보정 번호'", 1, '표의 이름(누를 칸 아님, 625차)'],
  ['src/app/join-ui.ts', "role: 'img', 'aria-label': uiText('위에서 본", 1, '그림(누를 칸 아님, 625차)'],
  ['src/app/join-turn-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 630차 선반 합치기의 수 칸(몇 번째 프로그램인지와 칸 앞의 글)'],
  ['src/app/join-turn-ui.ts', "h('select', { class: 'select', 'aria-label': label }", 1, '셈 밖 — 630차 고르기(보이는 줄 이름)'],
  ['src/app/join-turn-ui.ts', "role: 'group', 'aria-label': says(i)", 1, '셈 밖 — 630차 프로그램 하나의 칸 묶음(누를 칸 아님)'],
  ['src/app/join-turn-ui.ts', "role: 'group', 'aria-label': label", 1, '셈 밖 — 630차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/join-turn-ui.ts', "el.dataset.i18nKeep = 'aria-label'", 1, '셈 밖 — 630차 공구 이름이 든 고르기의 이름은 옮기지 않음'],
  ['src/app/join-turn-ui.ts', "'aria-label': words ? '부르는 공구' : '공구대의 자리와 보정 번호'", 1, '표의 이름(누를 칸 아님, 630차 — 633차부터 Sinumerik은 부르는 공구)'],
  ['src/app/join-turn-ui.ts', "role: 'img', 'aria-label': uiText('옆에서 본", 1, '그림(누를 칸 아님, 630차)'],
  ['src/app/doc-late.ts', "b.setAttribute('aria-label', b.title);", 1, '프로그램 옮기고 돌리기 단추(그림만, 626차부터 선반에서는 줄 번호 다시 매기기, 629차 펼치기, 630차 합치기)'],
  ['src/app/hole-ui.ts', "h('select', { class: 'select', 'aria-label': label }", 1, '셈 밖 — 626차 고르기(보이는 줄 이름인 공구 이름)'],
  ['src/app/hole-ui.ts', "el.dataset.i18nKeep = 'aria-label';", 1, '위의 고르기 이름이 파일 글(공구 이름)이라 옮기지 않게'],
  ['src/app/hole-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 626차 구멍 점검의 값(보이는 줄 이름과 같은 글)'],
  ['src/app/hole-ui.ts', "h('select', { class: 'select', 'aria-label': x.name }", 1, '셈 밖 — 626차 더한 프로그램을 돌리는 차례(보이는 파일 이름)'],
  ['src/app/hole-ui.ts', "when.dataset.i18nKeep = 'aria-label';", 1, '위의 고르기 이름이 파일 이름이라 옮기지 않게'],
  ['src/app/hole-ui.ts', "s.getAttribute('aria-label') === x.name", 1, '이름을 읽어 초점을 돌려줌(626차 — 다는 자리 아님)'],
  ['src/app/hole-ui.ts', "document.activeElement!.getAttribute('aria-label')", 1, '이름을 읽어 초점을 돌려줌(626차 — 다는 자리 아님)'],
  ['src/app/hole-ui.ts', "x.getAttribute('aria-label') === had", 1, '이름을 읽어 초점을 돌려줌(626차 — 다는 자리 아님)'],
  ['src/app/unfold-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 627차 원호의 폭과 나누는 한도(칸 앞의 보이는 글이 이름에 듦)'],
  ['src/app/unfold-ui.ts', "role: 'group', 'aria-label': label", 1, '셈 밖 — 627차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/unfold-ui.ts', "h('select', { class: 'select', 'aria-label': '나누기' }", 1, '셈 밖 — 627차 고르기(보이는 줄 이름과 같은 글)'],
  ['src/app/unfold-ui.ts', "'aria-label': '나눈 파일과 돌리는 차례'", 1, '표의 이름(누를 칸 아님, 627차)'],
  ['src/app/unfold-ui.ts', "'aria-label': `날의 폭 ${name}`", 1, '#5 꼴 — 632차 CYCLE93의 날의 폭(보이는 글은 단위까지, 이름은 무엇의 폭인지까지)'],
  ['src/app/feeds-ui.ts', "'aria-label': '공구마다 가장 힘든 자리와 가장 적게 깎는 자리'", 1, '표의 이름(누를 칸 아님, 632차)'],
  ['src/app/feeds-ui.ts', "'aria-label': '공구마다 고치기 전과 뒤'", 1, '표의 이름(누를 칸 아님, 632차)'],
  ['src/app/feeds-ui.ts', "role: 'img', 'aria-label': text", 1, '그림의 이름(누를 칸 아님, 632차 — 밑의 보이는 글과 같음)'],
  ['src/app/feeds-ui.ts', "role: 'group', 'aria-label': typeof label", 1, '셈 밖 — 632차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/feeds-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 632차 F의 한도와 바꾸는 법(칸 앞의 보이는 글이 이름에 듦)'],
  ['src/app/feeds-ui.ts', "h('select', { class: 'select', 'aria-label': '견주는 기준' }", 1, '셈 밖 — 632차 고르기(보이는 줄 이름과 같은 글)'],
  ['src/app/power-ui.ts', "'aria-label': '공구마다 가장 큰 동력과 토크'", 1, '표의 이름(누를 칸 아님, 634차)'],
  ['src/app/power-ui.ts', "'aria-label': '앞 판과 이 프로그램의 가장 큰 동력과 토크'", 1, '표의 이름(누를 칸 아님, 634차)'],
  ['src/app/power-ui.ts', "role: 'img', 'aria-label': text", 1, '그림의 이름(누를 칸 아님, 634차 — 밑의 보이는 글과 같음)'],
  ['src/app/power-ui.ts', "role: 'group', 'aria-label': typeof label", 1, '셈 밖 — 634차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/power-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 634차 재료 · 주축 · 견딜 힘(칸 앞의 보이는 글이 이름에 듦)'],
  ['src/app/power-ui.ts', "class: 'num-input pw-table', rows: 3, 'aria-label'", 1, '#5 꼴 — 634차 회전수마다의 토크(보이는 줄 이름이 이름에 듦)'],
  ['src/app/power-ui.ts', "h('select', { class: 'select', 'aria-label': '단위' }", 1, '셈 밖 — 634차 고르기(보이는 줄 이름과 같은 글)'],
  ['src/app/form-rows.ts', "const el = h('input', { type: 'text'", 1, 'D1 — 639차 「1번째 프로그램 고정구」에 보이는 「고정구」가 듦'],
  ['src/app/cost-ui.ts', "const counts = h('input', { type: 'text'", 1, 'D1 — 639차 「견적을 낼 개수들」에 보이는 줄 이름 「견적을 낼 개수」가 듦'],
  ['src/app/swap-ui.ts', "'aria-label': '회전수와 이송'", 1, '표의 이름(누를 칸 아님, 640차)'],
  ['src/app/check-ui.ts', "'aria-label': '점검 항목마다의 답'", 1, '표의 이름(누를 칸 아님, 643차)'],
  ['src/app/check-ui.ts', "class: 'ck-gaps', 'aria-label': '보지 않은 것'", 1, '목록의 이름(누를 칸 아님, 643차)'],
  ['src/app/check-ui.ts', "'aria-label': '프로그램마다의 답'", 1, '표의 이름(누를 칸 아님, 643차)'],
  ['src/app/mix-ui.ts', "'aria-label': '섞어 자르는 차례'", 1, '표의 이름(누를 칸 아님, 643차)'],
  ['src/app/mix-ui.ts', "class: 'by-bar', 'aria-label': '섞어 자르는 그림'", 1, '그림의 이름(누를 칸 아님, 643차)'],
  ['src/app/mix-ui.ts', "class: 'by-sheet', 'aria-label': '섞어 자르는 그림'", 1, '그림의 이름(누를 칸 아님, 644차)'],
  ['src/app/buy-ui.ts', "const paste = h('textarea', { class: 'num-input pw-table by-paste'", 1, '셈 밖 — 642차 붙여 넣는 표(앞의 보이는 줄 이름과 위의 풀이가 받는 꼴)'],
  ['src/app/buy-ui.ts', "'aria-label': '자르는 차례'", 1, '표의 이름(누를 칸 아님, 642차)'],
  ['src/app/buy-ui.ts', "'aria-label': '한 가지만 살 때'", 1, '표의 이름(누를 칸 아님, 642차)'],
  ['src/app/buy-ui.ts', "class: 'by-bar', 'aria-label': '자르는 그림'", 1, '그림의 이름(누를 칸 아님, 642차)'],
  ['src/app/buy-ui.ts', "class: 'by-sheet', 'aria-label': '자르는 그림'", 1, '그림의 이름(누를 칸 아님, 642차)'],
  ['src/app/craft-turn-ui.ts', "class: 'btn small cr-drop', type: 'button', 'aria-label': `${at} 빼기`", 1, '「1번째 계단 빼기」 — 보이는 글 「빼기」를 담음(647차)'],
  ['src/app/craft-turn-ui.ts', "class: 'cr-card pl-form', role: 'group', 'aria-label': title", 1, '바깥 모양 · 안 모양의 칸들의 이름(보이는 제목과 같음, 647차)'],
  ['src/app/craft-turn-ui.ts', "class: 'cr-card pl-form', role: 'group', 'aria-label': `${fmtInt(k + 1)}번 가공", 1, '가공 하나의 칸들의 이름(누를 칸 아님, 647차)'],
  ['src/app/craft-turn-ui.ts', "class: 'cr-add', role: 'group'", 1, '더하는 단추들의 이름(보이는 글과 같음, 647차)'],
  ['src/app/craft-turn-ui.ts', "class: 'grid ce-table', 'aria-label': label", 1, '표의 이름(누를 칸 아님, 647차)'],
  ['src/app/craft-turn-ui.ts', "'aria-label': '반쪽 단면과 새 길'", 1, '그림의 이름(누를 칸 아님, 647차)'],
  ['src/app/craft-turn-ui.ts', "role: 'group', 'aria-label': '둘째 물림에서 깎을 것'", 1, '가공 칸들의 묶음의 이름(누를 칸 아님, 652차)'],
  ['src/app/craft-two-ui.ts', "role: 'group', 'aria-label': '둘째 물림'", 1, '칸들의 묶음의 이름(누를 칸 아님, 652차)'],
  ['src/app/craft-two-ui.ts', 'const named = (e: Element)', 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 652차)'],
  ['src/app/craft-turn-ui.ts', 'const turnTo = (key: ToolKey): void =>', 1, '셈 밖 — 다시 그린 칸에서 다음에 넣을 것을 찾는 이름(이름 다는 자리 아님, 651차)'],
  ['src/app/craft-back-ui.ts', "role: 'group', 'aria-label': '도면의 숨은선'", 1, '칸들의 묶음의 이름(누를 칸 아님, 보이는 제목과 같음, 656차)'],
  ['src/app/craft-sizes-ui.ts', "role: 'group', 'aria-label': '치수표'", 1, '칸들의 묶음의 이름(누를 칸 아님, 660차)'],
  ['src/app/craft-sizes-ui.ts', "document.activeElement!.getAttribute('aria-label')", 1, '셈 밖 — 다시 그린 표에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 660차)'],
  ['src/app/craft-sizes-ui.ts', "find((e) => e.getAttribute('aria-label') === kept)", 1, '셈 밖 — 위와 같음(660차)'],
  ['src/app/craft-sizes-ui.ts', "h('select', { class: 'select', 'aria-label': '규격마다 달라질 칸' }", 1, '칸 앞의 보이는 글과 같음(660차)'],
  ['src/app/craft-sizes-ui.ts', "h('input', { type: 'text', class: 'num-input', 'aria-label': label", 1, '「2번째 규격: W」 — 쳐 넣는 칸이라 안의 글은 값이고, 보이는 열의 이름을 품음(660차)'],
  ['src/app/craft-sizes-ui.ts', "h('button', { class: 'btn small', type: 'button', 'aria-label': label }, '빼기')", 1, '「1번째 열 빼기」가 보이는 「빼기」를 품음(660차)'],
  ['src/app/craft-sizes-ui.ts', "'aria-label': '규격마다의 값'", 1, '표의 이름(누를 칸 아님, 660차)'],
  ['src/app/craft-sizes-ui.ts', "?.setAttribute('aria-label', `${fmtInt(n + 1)}번째 규격: ${name}`)", 1, '열의 이름을 고친 뒤 그 열의 칸들의 이름도(660차)'],
  ['src/app/craft-sizes-ui.ts', "'aria-label': '규격마다 지은 것'", 1, '표의 이름(누를 칸 아님, 660차)'],
  ['src/app/craft-turn-ui.ts', "odd.map((e) => h('li', {}, e.getAttribute('aria-label')!))", 1, '셈 밖 — 잘못 적은 칸의 이름을 글로 적음(660차)'],
  ['src/app/craft-ui.ts', "odd.map((e) => h('li', {}, e.getAttribute('aria-label')!))", 1, '셈 밖 — 잘못 적은 칸의 이름을 글로 적음(660차)'],
  ['src/app/craft-hold-ui.ts', "role: 'group', 'aria-label': '고정구와 홀더'", 1, '칸들의 묶음의 이름(누를 칸 아님, 보이는 제목과 같음, 659차)'],
  ['src/app/craft-hold-ui.ts', 'const named = (e: Element)', 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 659차)'],
  ['src/app/craft-flip-ui.ts', "role: 'group', 'aria-label': '뒤집기와 둘째 물림'", 1, '칸들의 묶음의 이름(누를 칸 아님, 보이는 제목과 같음, 654차)'],
  ['src/app/craft-flip-ui.ts', 'const named = (e: Element)', 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 654차)'],
  ['src/app/craft-flip-ui.ts', "'aria-label': '뒤집기 앞과 뒤를 위에서 본 그림'", 1, '그림의 이름(누를 칸 아님, 654차)'],
  ['src/app/craft-ui.ts', "cards.setAttribute('aria-label', SETUP[1])", 1, '첫 물림의 가공들의 묶음의 이름(누를 칸 아님, 654차)'],
  ['src/app/craft-ui.ts', "cards.removeAttribute('aria-label')", 1, '셈 밖 — 한 번만 물리면 묶음의 이름을 뗌(654차)'],
  ['src/app/craft-ui.ts', "rear.setAttribute('aria-label', SETUP[2])", 1, '둘째 물림의 가공들의 묶음의 이름(누를 칸 아님, 654차)'],
  ['src/app/craft-letter-ui.ts', "document.activeElement!.getAttribute('aria-label')", 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 657차)'],
  ['src/app/craft-slot-ui.ts', "document.activeElement!.getAttribute('aria-label')", 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 658차)'],
  ['src/app/craft-slot-ui.ts', "maxlength: 2000, 'aria-label': label, value: this.host", 1, '칸 앞의 보이는 글과 같음(쳐 넣는 칸, 658차)'],
  ['src/app/craft-letter-ui.ts', "'aria-label': '다음 번호로'", 1, '보이는 글과 꼭 같음 — 누른 뒤 다시 그린 칸에서 초점을 찾는 이름(657차)'],
  ['src/app/craft-thread-ui.ts', "document.activeElement!.getAttribute('aria-label')", 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 655차)'],
  ['src/app/craft-holes-ui.ts', 'const named = (e: Element)', 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 653차)'],
  ['src/app/craft-holes-ui.ts', "maxlength: 2000, 'aria-label': '구멍의 번호'", 1, '묶음의 구멍의 번호 — 칸 앞의 보이는 글 「번호」를 담음(653차)'],
  ['src/app/craft-holes-ui.ts', "class: 'cr-set', role: 'group', 'aria-label'", 1, '묶음 하나의 칸들의 이름(누를 칸 아님, 보이는 제목과 같음, 653차)'],
  ['src/app/craft-holes-ui.ts', "'aria-label': '묶음마다 다시 읽어 잰 공구의 차례와 깊이'", 1, '표의 이름(누를 칸 아님, 653차)'],
  ['src/app/craft-draw-ui.ts', "const named = (e: Element)", 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 648차)'],
  ['src/app/craft-solid-ui.ts', "const named = (e: Element)", 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 661차)'],
  ['src/app/craft-solid-ui.ts', "'aria-label': '두껍게 남는 데'", 1, '표의 이름(누를 칸 아님, 661차)'],
  ['src/app/craft-scan-ui.ts', "'aria-label': '다듬은 줄'", 1, '표의 이름(누를 칸 아님, 662차)'],
  ['src/app/craft-scan-ui.ts', "'aria-label': '두껍게 남는 데'", 1, '표의 이름(누를 칸 아님, 662차)'],
  ['src/app/craft-solid-ui.ts', "'aria-label': '위에서 본 남은 살'", 1, '그림의 이름(누를 칸 아님, 661차)'],
  ['src/app/craft-draw-ui.ts', "'aria-label': '도면에서 이은 윤곽' }", 1, '표의 이름(누를 칸 아님, 648차)'],
  ['src/app/craft-draw-ui.ts', "'aria-label': '도면에서 이은 윤곽의 그림'", 1, '그림의 이름(누를 칸 아님, 648차)'],
  ['src/app/craft-section-ui.ts', "role: 'group', 'aria-label': '도면의 단면'", 1, '칸들의 묶음의 이름(누를 칸 아님, 650차)'],
  ['src/app/craft-section-ui.ts', 'const named = (e: Element)', 1, '셈 밖 — 다시 그린 칸에서 고르던 것을 찾는 이름(이름 다는 자리 아님, 650차)'],
  ['src/app/craft-section-ui.ts', "maxlength: 2000, 'aria-label': label", 1, '읽을 선의 번호 — 칸 앞의 보이는 글과 같음(650차)'],
  ['src/app/craft-section-ui.ts', "'모두 바깥으로' : '모두 안으로'", 1, '「모두」 — 이름이 보이는 글로 시작함(650차)'],
  ['src/app/craft-section-ui.ts', "'aria-label': '도면에서 읽은 단면'", 1, '그림의 이름(누를 칸 아님, 650차)'],
  ['src/app/craft-ui.ts', "maxlength: 2000, 'aria-label': label", 1, '윤곽 · 섬 · 구멍의 번호 — 칸 앞의 보이는 글과 같음(648차)'],
  ['src/app/craft-ui.ts', "'aria-label': '붙임살의 자리', value", 1, '「붙임살의 자리(둘레의 %)」 — 보이는 글의 앞과 같음(쳐 넣는 칸, 648차)'],
  ['src/app/craft-ui.ts', "class: 'cr-card pl-form', role: 'group'", 2, '가공 하나의 칸들의 이름(누를 칸 아님, 646차 · 구멍 묶음의 칸은 653차)'],
  ['src/app/craft-ui.ts', "class: 'cr-add', role: 'group'", 1, '더하는 단추들의 이름(보이는 글과 같음, 646차)'],
  ['src/app/craft-ui.ts', "'aria-label': '가공마다 넣은 치수와 다시 읽어 잰 치수'", 1, '표의 이름(누를 칸 아님, 646차)'],
  ['src/app/craft-ui.ts', "'aria-label': '위에서 본 소재와 새 길'", 1, '그림의 이름(누를 칸 아님, 646차)'],
  ['src/app/doc-late.ts', "class: 'btn small icon-only craft-btn'", 1, '가공 프로그램 짓기 단추(그림만, 646차)'],
  ['src/app/rest-ui.ts', "'aria-label': '살이 남은 자리'", 1, '표의 이름(누를 칸 아님, 641차)'],
  ['src/app/rest-ui.ts', "'aria-label': '위에서 본 벽과 새 길'", 1, '그림의 이름(누를 칸 아님, 641차)'],
  ['src/app/cost-order.ts', "'aria-label': '한 주문의 부품들'", 1, '표의 이름(누를 칸 아님, 641차)'],
  ['src/app/cost-ui.ts', "'aria-label': '개수마다 한 개의 값'", 1, '표의 이름(누를 칸 아님, 639차)'],
  ['src/app/cost-ui.ts', "'aria-label': '예상 시간이 실제와 다를 때'", 1, '표의 이름(누를 칸 아님, 639차)'],
  ['src/app/cost-ui.ts', "'aria-label': '견적서'", 1, '종이의 표 이름(누를 칸 아님, 639차)'],
  ['src/app/cost-ui.ts', "h('table', { 'aria-label': name }", 1, '종이의 표 이름(누를 칸 아님, 639차 — 위 제목과 같은 글)'],
  ['src/app/form-rows.ts', "const el = h('input', { type: 'number', step: whole", 1, 'D1 — 638차 「1번째 프로그램 만들 개수」에 보이는 「개수」가 듦'],
  ['src/app/form-rows.ts', "const el = h('input', { type: 'date'", 1, 'D1 — 638차 「1번째 프로그램 약속한 날」에 보이는 「약속한 날」이 듦'],
  ['src/app/form-rows.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, 'D1 — 638차 보이는 줄 이름과 같은 글'],
  ['src/app/form-rows.ts', "role: 'group', 'aria-label': label", 1, '셈 밖 — 638차 칸 묶음(누를 칸 아님)'],
  ['src/app/queue-ui.ts', "'aria-label': `${says} 이름`", 1, 'D1 — 638차 「1번째 기계 이름」에 보이는 「이름」이 듦'],
  ['src/app/queue-ui.ts', "'aria-label': machines[k]!.name", 1, '표의 이름(누를 칸 아님, 638차 — 기계의 이름은 사용자의 글)'],
  ['src/app/queue-ui.ts', "class: 'qu-bar', role: 'img', 'aria-label':", 1, '그림의 이름(누를 칸 아님, 638차 — 기계와 프로그램의 이름)'],
  ['src/app/queue-ui.ts', "svg.dataset.i18nKeep = 'aria-label';", 1, '위 그림의 이름은 사용자의 글이라 옮기지 않음(638차)'],
  ['src/app/finish-ui.ts', "'aria-label': '공구마다의 이론 거칠기'", 1, '표의 이름(누를 칸 아님, 637차)'],
  ['src/app/finish-ui.ts', "const what = h('select', { class: 'select', 'aria-label': '거칠기의 종류' }", 1, '셈 밖 — 637차 보이는 이름표가 없는 고르기(고른 글은 값)'],
  ['src/app/finish-ui.ts', "const value = h('input', { type: 'number', step: 'any'", 1, 'D1 — 637차 「도면의 거칠기(µm)」에 보이는 「도면의 거칠기」가 듦'],
  ['src/app/finish-ui.ts', "role: 'group', 'aria-label': '도면의 거칠기'", 1, '셈 밖 — 637차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/gauge-ui.ts', "const line = (label: string | Node", 1, '셈 밖 — 636차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/gauge-ui.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, 'D1 — 636차 넣는 법과 적힌 길(보이는 줄 이름과 같은 글)'],
  ['src/app/gauge-ui.ts', "class: 'ga-row', role: 'group', 'aria-label'", 1, '셈 밖 — 636차 치수 하나의 칸 묶음(누를 칸 아님)'],
  ['src/app/gauge-ui.ts', "const where = h('select', { class: 'select', 'aria-label': `잰 곳 ", 1, '셈 밖 — 636차 보이는 이름표가 없는 고르기(고른 글은 값)'],
  ['src/app/gauge-ui.ts', "const input = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': label", 1, 'D1 — 636차 「도면 치수 1」에 보이는 「도면 치수」가 듦'],
  ['src/app/gauge-ui.ts', "const name = h('input', { type: 'text', class: 'num-input ga-name'", 1, 'D1 — 636차 「치수 이름 1」에 보이는 「이름」이 듦'],
  ['src/app/gauge-ui.ts', "빼기` }, '빼기')", 1, 'D1 — 636차 「치수 1 빼기」에 보이는 「빼기」가 듦'],
  ['src/app/gauge-ui.ts', "const text = h('textarea', { class: 'num-input pw-table'", 1, '셈 밖 — 636차 보이는 이름표가 없는 칸(위의 풀이가 받는 꼴)'],
  ['src/app/gauge-ui.ts', "'aria-label': '측정표'", 1, '표의 이름(누를 칸 아님, 636차)'],
  ['src/app/gauge-ui.ts', "role: 'img', 'aria-label': text", 1, '그림의 이름(누를 칸 아님, 636차 — 옆의 보이는 글과 같음)'],
  ['src/app/tour-ui.ts', "role: 'group', 'aria-label': label", 1, '셈 밖 — 635차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/tour-ui.ts', "role: 'group', 'aria-label': '차례를 바꿀 묶음'", 1, '셈 밖 — 635차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/tour-ui.ts', "role: 'img', 'aria-label': text", 1, '그림의 이름(누를 칸 아님, 635차 — 밑의 보이는 글과 같음)'],
  ['src/app/tour-ui.ts', "'aria-label': '묶음마다 구멍 사이의 길'", 1, '표의 이름(누를 칸 아님, 635차)'],
  ['src/app/sim.ts', "const own = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': label, min", 1, '#7 — 634차 선반의 척과 심압대(보이는 줄 이름이 이름에 듦)'],
  ['src/app/number-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 626차 처음 번호와 간격(칸 앞의 보이는 글과 같은 글)'],
  ['src/app/number-ui.ts', "role: 'group', 'aria-label': '줄 번호'", 1, '셈 밖 — 626차 칸 묶음(누를 칸 아님, 보이는 줄 이름과 같은 글)'],
  ['src/app/kit-ui.ts', "class: look, 'aria-label': '공구 준비표'", 1, '표의 이름(누를 칸 아님, 623차)'],
  ['src/app/kit-ui.ts', "class: look, 'aria-label': '모든 프로그램의 공구'", 1, '표의 이름(누를 칸 아님, 623차)'],
  ['src/app/kit-ui.ts', "class: 'num-input', 'aria-label': label", 1, '#5 꼴 — 623차 공구 수명 · 만들 개수 · 공구 자리의 칸(보이는 줄 이름의 조각)'],
  ['src/app/kit-ui.ts', "'aria-label': '수명의 단위'", 1, '셈 밖 — 623차 고르기(보이는 글은 값 「분」 · 「m」 · 「구멍 수」)'],
  ['src/app/kit-ui.ts', "value.dataset.i18nKeep = 'aria-label';", 1, '위의 칸 이름이 파일 글(공구 이름)이라 옮기지 않게'],
  ['src/app/kit-ui.ts', "if (many) el.dataset.i18nKeep = 'aria-label';", 1, '위의 칸 이름이 파일 이름이라 옮기지 않게'],
  ['src/app/panel-info.ts', "'aria-label': 'Haas의 M98 P'", 1, '#9 꼴 — 623차 Haas의 다섯 자리 P(보이는 줄 이름 「M98 P31001」의 앞 조각)'],
  ['src/app/reach-ui.ts', "class: look, 'aria-label': label }", 1, '표 둘의 이름(축마다 가는 데와 여유 · 프로그램이 다 들어가게 두는 범위 — 누를 칸 아님)'],
  ['src/app/load-ui.ts', "class: look, 'aria-label': '공구마다 한꺼번에 깎는 양'", 1, '표의 이름(누를 칸 아님)'],
  ['src/app/load-ui.ts', "role: 'img', 'aria-label': text", 1, '부피율 그림(이름 = 바로 밑의 보이는 글)'],
  ['src/app/panel-late.ts', "class: 'wm', role: 'img', 'aria-label': '해석 경고'", 1, '코드 목록 경고 줄 ▲ 표시(그림 — 글리프는 CSS)'],
];
const NAME_SITE = /'aria-label(?:ledby)?'|setAttribute\('aria-label/;
/** src/app·src/view·src/sim의 주석 밖 이름 다는 줄 */
function nameSites(): { file: string; line: string }[] {
  const out: { file: string; line: string }[] = [];
  for (const dir of ['src/app', 'src/view', 'src/sim'])
    for (const n of readdirSync(join(ROOT, dir)).filter((x) => x.endsWith('.ts')))
      for (const line of readFileSync(join(ROOT, dir, n), 'utf8').split('\n'))
        if (!/^\s*(?:\/\/|\*|\/\*)/.test(line) && NAME_SITE.test(line)) out.push({ file: `${dir}/${n}`, line: line.trim() });
  return out;
}

// ───────────────────────── CSS 숨김 읽기(222차 꼴 — display 하나) ─────────────────────────

interface Form {
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly coarse: boolean;
}
const WIDE: Form = { name: '넓은 화면', w: 1280, h: 800, coarse: false };
const PHONE: Form = { name: '휴대폰', w: 390, h: 844, coarse: true };

/** @media 조건(앱 CSS·앱 matchMedia가 쓰는 꼴만 — 모르는 조건이면 던져 이 시험을 고치게) */
function media(q: string, f: Form): boolean {
  return q.split(',').some((part) => {
    let p = part.trim();
    const not = p.startsWith('not all and ');
    if (not) p = p.slice('not all and '.length);
    const ok = p.split(/\s+and\s+/).every((cond) => {
      // 262차: 인쇄 덩이(@media print — 덮개 숨김·글 색 변수)는 이 셈의 화면 밖(print262)
      if (cond.trim() === 'print') return false;
      const m = /^\(\s*([a-z-]+)\s*:\s*([^)]*?)\s*\)$/.exec(cond.trim());
      if (!m) throw new Error(`모르는 @media 조건: ${cond}`);
      const k = m[1]!;
      const v = m[2]!;
      if (k === 'max-width') return f.w <= parseFloat(v);
      // 564차: 760~999 폭 도구 막대의 글 접기
      if (k === 'min-width') return f.w >= parseFloat(v);
      if (k === 'max-height') return f.h <= parseFloat(v);
      if (k === 'pointer') return (v === 'coarse') === f.coarse;
      if (k === 'display-mode' || k === 'prefers-color-scheme') return false;
      throw new Error(`모르는 @media 조건: ${cond}`);
    });
    return not ? !ok : ok;
  });
}
/** 괄호 밖 쉼표로 나눈다 */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let d = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') d++;
    else if (ch === ')' || ch === ']') d--;
    if (ch === ',' && d === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
/** 맨 오른쪽 겹 선택자(결합자 밖) */
function lastCompound(s: string): string {
  let d = 0;
  let cur = '';
  let gap = false;
  for (const ch of s) {
    if (d === 0 && /[\s>+~]/.test(ch)) {
      gap = true;
      continue;
    }
    if (gap) {
      cur = '';
      gap = false;
    }
    if (ch === '(' || ch === '[') d++;
    else if (ch === ')' || ch === ']') d--;
    cur += ch;
  }
  return cur;
}
const FN = /:(not|is|has|where)\(((?:[^()]|\([^()]*\))*)\)/g;
/** 특정도(a·b·c를 한 수로 — :not·:is·:has는 안의 가장 큰 것, :where는 0) */
function spec(sel: string): number {
  let extra = 0;
  const rest = sel.replace(FN, (_m, fn: string, inner: string) => {
    if (fn !== 'where') extra += Math.max(0, ...splitTop(inner).map(spec));
    return '';
  });
  const a = (rest.match(/#[\w-]+/g) ?? []).length;
  const b = (rest.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+(?:\([^)]*\))?/g) ?? []).length;
  const c = (rest.replace(/\[[^\]]*\]/g, '').replace(/\([^)]*\)/g, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return a * 10000 + b * 100 + c + extra;
}
/** 빨리 거르는 열쇠: 맨 오른쪽 겹 선택자의 태그·class·id */
function keyOf(sel: string): { tag: string | null; cls: string[]; id: string | null } {
  const c = lastCompound(sel).replace(FN, '').replace(/\[[^\]]*\]/g, '').replace(/::?[\w-]+(?:\([^)]*\))?/g, '');
  return { tag: /^[a-z][\w-]*/i.exec(c)?.[0]?.toLowerCase() ?? null, cls: [...c.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!), id: /#([\w-]+)/.exec(c)?.[1] ?? null };
}
interface Rule {
  readonly media: string | null;
  readonly sel: string;
  readonly spec: number;
  readonly order: number;
  readonly key: ReturnType<typeof keyOf>;
  readonly decls: readonly (readonly [string, boolean])[];
}
let ORDER = 0;
/** display를 정하는 규칙만(덧붙은 그림 칸 ::before·::after 등은 글 마디가 아니라 뺀다) */
function rulesOf(text: string, file: string): Rule[] {
  const css = text.replace(/\/\*[\s\S]*?\*\/|@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const out: Rule[] = [];
  let blocks = 0;
  const add = (m: string | null, sels: string, body: string): void => {
    const decls = body
      .split(';')
      .map((d) => d.trim())
      .filter((d) => /^display\s*:/i.test(d))
      .map((d): [string, boolean] => {
        const v = d.slice(d.indexOf(':') + 1).trim();
        return [v.replace(/\s*!important$/, ''), /!important$/.test(v)];
      });
    if (!decls.length) return;
    for (const s of splitTop(sels)) if (!/::[\w-]+|:(?:before|after)\b/.test(s)) out.push({ media: m, sel: s, spec: spec(s), order: ORDER++, key: keyOf(s), decls });
  };
  for (const m of css.matchAll(/@([\w-]+)([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) {
      if (m[1] !== 'media') throw new Error(`${file}: 모르는 @규칙 @${m[1]}`);
      blocks++;
      for (const r of m[3]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) add(m[2]!.trim(), r[1]!, r[2]!);
    } else add(null, m[4]!, m[5]!);
  }
  if (blocks !== (css.match(/@media/g) ?? []).length) throw new Error(`${file}: @media 덩어리를 다 읽지 못함`);
  return out;
}
const ROOT = resolve(__dirname, '../..');
const RULES: readonly Rule[] = ['src/view/vlist.css', 'src/app/styles.css', 'src/app/shortcuts.css'].flatMap((p) => rulesOf(readFileSync(join(ROOT, p), 'utf8'), p));
const threw = new Set<string>();
const hit = (el: Element, sel: string): boolean => {
  if (threw.has(sel)) return false;
  try {
    return el.matches(sel);
  } catch {
    threw.add(sel);
    return false;
  }
};
interface Ctx {
  readonly memo: Map<Element, string>;
  readonly active: readonly Rule[];
}
/** 그 마디의 display(규칙·인라인 style을 겹친 값, 없으면 '') — [hidden]은 styles.css의 !important 규칙이 정한다 */
function displayOf(el: Element, c: Ctx): string {
  const got = c.memo.get(el);
  if (got !== undefined) return got;
  let best = -1;
  let v = '';
  for (const r of c.active) {
    const k = r.key;
    if ((k.tag && k.tag !== '*' && k.tag !== el.localName) || (k.id && el.id !== k.id) || !k.cls.every((x) => el.classList.contains(x))) continue;
    if (!hit(el, r.sel)) continue;
    for (const [val, imp] of r.decls) {
      const w = (imp ? 2e9 : 0) + r.spec * 1e4 + r.order;
      if (w > best) {
        best = w;
        v = val;
      }
    }
  }
  const inline = /(?:^|;)\s*display\s*:\s*([^;!]+?)\s*(!important)?\s*(?:;|$)/i.exec(el.getAttribute('style') ?? '');
  if (inline && (inline[2] ? 3e9 : 1e9) > best) v = inline[1]!;
  c.memo.set(el, v);
  return v;
}
function shown(el: Element, c: Ctx): boolean {
  for (let n: Element | null = el; n; n = n.parentElement) if (displayOf(n, c) === 'none') return false;
  return true;
}

// ───────────────────────── 보이는 글·이름 ─────────────────────────

const CONTROL = /^(input|select|textarea)$/;
/** 보이는 글(aria=false) 또는 이름 계산의 글(aria=true — aria-hidden 마디를 뺌). CSS로 숨은 마디·그림은 뺀다, skip이면 컨트롤(입력 칸·고르기) 마디도 뺀다 */
function textOf(node: Node, c: Ctx, aria: boolean, skip = false): string {
  let s = '';
  for (const k of node.childNodes) {
    if (k.nodeType === 3) s += k.nodeValue ?? '';
    else if (k.nodeType === 1) {
      const e = k as Element;
      if (/^(svg|script|style|template)$/.test(e.localName) || displayOf(e, c) === 'none') continue;
      if (aria && e.getAttribute('aria-hidden') === 'true') continue;
      if (skip && CONTROL.test(e.localName)) continue;
      s += textOf(e, c, aria, skip);
    }
  }
  return s;
}
/** 입력 칸·고르기의 보이는 이름표: 감싼 label 글(컨트롤 뺌) → 설정 줄 이름(.k) → 표 칸의 열 머리 → 자리 글(값이 비었을 때). 고른 값·친 값은 이름표가 아님 */
function controlLabel(el: Element, c: Ctx): string {
  const lab = el.closest('label');
  if (lab) return textOf(lab, c, false, true);
  const k = el.closest('.prop-row')?.querySelector(':scope > .k');
  if (k) return textOf(k, c, false);
  const td = el.closest('td');
  if (td?.parentElement) {
    const th = td.closest('table')?.querySelector('thead tr')?.children[[...td.parentElement.children].indexOf(td)];
    if (th) return textOf(th, c, false);
  }
  const ph = el.getAttribute('placeholder');
  return ph && !(el as HTMLInputElement).value ? ph : '';
}
const visible = (el: Element, c: Ctx, e?: Entry): string => (e?.label ? e.label(el, c) : CONTROL.test(el.localName) ? controlLabel(el, c) : textOf(el, c, false));
interface Name {
  readonly src: 'labelledby' | 'aria-label' | 'label' | 'content' | 'title' | 'placeholder' | 'none';
  readonly text: string;
}
/** 접근 이름(이름 계산을 줄인 꼴): aria-labelledby(가리킨 마디의 보이는 글 — 그 안 숨은 마디는 뺌) → aria-label → 감싼 label·글 → title → placeholder */
function nameOf(el: Element, c: Ctx): Name {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids)
    return {
      src: 'labelledby',
      text: ids
        .split(/\s+/)
        .map((id) => {
          const r = document.getElementById(id);
          return r ? textOf(r, c, true) : '';
        })
        .join(' '),
    };
  const al = el.getAttribute('aria-label')?.trim();
  if (al) return { src: 'aria-label', text: al };
  if (CONTROL.test(el.localName)) {
    const lab = el.closest('label');
    const t = lab ? textOf(lab, c, true, true) : '';
    if (norm(t)) return { src: 'label', text: t };
  } else {
    const t = textOf(el, c, true);
    if (norm(t)) return { src: 'content', text: t };
  }
  const title = el.getAttribute('title')?.trim();
  if (title) return { src: 'title', text: title };
  const ph = el.getAttribute('placeholder')?.trim();
  return ph ? { src: 'placeholder', text: ph } : { src: 'none', text: '' };
}

/** 견줄 글: 대소문자·문장부호·기호를 빼고(빈칸으로) 빈칸을 모으고, 한자·가나·한글 옆 빈칸은 뺀다 */
const norm = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ ?([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]) ?/gu, '$1');
/** 이름이 보이는 글을 품는가(184차 holds 꼴 — 한 글자 낱말로 끝나면 이름에서 뒤가 글자로 이어지지 않아야: 「Corner R」은 「corner radius」를 품지 않음) */
function holds(name: string, vis: string): boolean {
  const n = norm(name);
  const v = norm(vis);
  if (!v) return false;
  const short = /(?:^|[^a-z])[a-z]$/.test(v);
  for (let i = n.indexOf(v); i >= 0; i = n.indexOf(v, i + 1)) if (!short || !/[\p{L}\p{N}]/u.test(n[i + v.length] ?? '')) return true;
  return false;
}
const pieces = (t: string): string[] => t.split(/\s+[·—–]\s+|\s*・\s*/).filter((p) => norm(p));
const word = (t: string): string => t.replace(/\s*[(（][^()（）]*[)）]\s*$/, '');
function contains(name: string, vis: string, part: Part): boolean {
  if (part === 'front') return holds(name, pieces(vis)[0] ?? vis);
  if (part === 'piece') return pieces(vis).some((p) => holds(name, p) || holds(name, word(p)));
  return holds(name, vis);
}

// ───────────────────────── 걸음 ─────────────────────────

const SEMANTIC =
  'button, a[href], input, select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="slider"], [role="switch"], [role="checkbox"], [role="radio"], [role="link"], [tabindex]:not([tabindex="-1"])';
const entryOf = (el: Element): Entry | undefined => TABLE.find((e) => hit(el, e.sel));
const desc = (el: Element): string =>
  `${el.localName}${[...el.classList].map((k) => `.${k}`).join('')}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''}${el.getAttribute('type') ? `[type=${el.getAttribute('type')}]` : ''} (안: ${el.parentElement?.className || el.parentElement?.localName || '-'})`;
const clip = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 60 ? `${t.slice(0, 60)}…` : t;
};

const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
const quiet = (quietMs = 40): Promise<void> =>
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
const enc = new TextEncoder();

interface Report {
  readonly problems: Set<string>;
  /** CSS 꼴 이름마다 본 표 번호 */
  readonly seen: Map<string, Set<number>>;
  /** 넓은 화면 꼴의 언어별 짝(보이는 글 ⊂ 이름 — 셋까지, progress 표 근거) */
  readonly pairs: Map<number, Map<string, Set<string>>>;
  named: number;
  looks: number;
}

/** 지금 화면을 그 언어로 셈한다(모든 누를 칸 — 보이는 글이 있고 이름이 그 글 그대로가 아닌 칸) */
function scan(f: Form, lang: string, active: readonly Rule[], rep: Report, sink = rep.problems, record = true): void {
  const c: Ctx = { memo: new Map(), active };
  if (record) rep.looks++;
  for (const el of document.querySelectorAll(SEMANTIC)) {
    if (!shown(el, c)) continue;
    const e = entryOf(el);
    const vis = visible(el, c, e);
    if (!norm(vis)) continue;
    const nm = nameOf(el, c);
    if ((nm.src === 'content' || nm.src === 'label') && norm(nm.text) === norm(vis)) continue;
    if (record) rep.named++;
    if (!e) {
      sink.add(`${f.name} · ${lang} · 표에 없음 · 「${clip(vis)}」 / 「${clip(nm.text)}」(${nm.src}) · ${desc(el)}`);
      continue;
    }
    if (record) rep.seen.get(f.name)?.add(e.n);
    if (record && f === WIDE) {
      const by = rep.pairs.get(e.n) ?? new Map<string, Set<string>>();
      rep.pairs.set(e.n, by);
      const set = by.get(lang) ?? new Set<string>();
      by.set(lang, set);
      if (set.size < 3) set.add(`「${clip(vis)}」→「${clip(nm.text)}」`);
    }
    if (e.how === '셈 밖') continue;
    if (lang !== 'ko' && /[가-힣]/.test(vis + nm.text)) sink.add(`${f.name} · ${lang} · #${e.n} ${e.what} · 한국어 남음 · 「${clip(vis)}」 / 「${clip(nm.text)}」 · ${desc(el)}`);
    else if (!contains(nm.text, vis, e.part ?? 'whole')) sink.add(`${f.name} · ${lang} · #${e.n} ${e.what} · 담지 않음 · 「${clip(vis)}」 ⊄ 「${clip(nm.text)}」(${nm.src}) · ${desc(el)}`);
  }
  // 223차 패널 크기 손잡이: 보이는 글이 없어 셈 밖이지만 이름(title)이 그 언어로 옮겨지는지
  for (const g of document.querySelectorAll('.panel-grip')) {
    if (!shown(g, c)) continue;
    const t = g.getAttribute('title') ?? '';
    if (!t.trim() || (lang !== 'ko' && /[가-힣]/.test(t))) sink.add(`${f.name} · ${lang} · 패널 크기 손잡이 이름 「${t}」`);
  }
}

/**
 * 넓은 화면 앱 하나를 붙여 상태 셋(① 처음 화면 + 단축키 창 · ② 예제 코드 탭 · ③ 같은 문서 깎기 탭)마다 다섯 언어로 바꿔
 * 같은 DOM을 넓은 화면·휴대폰 CSS 두 꼴로 센다(휴대폰 꼴은 CSS로 글이 숨는 칸만 갈린다 — 앱을 꼴마다 새로 붙이지 않음)
 */
async function tour(): Promise<Report> {
  vi.stubGlobal('matchMedia', (q: string) => {
    let matches = false;
    try {
      matches = media(q, WIDE);
    } catch {
      /* 앱이 모르는 질의를 물으면 거짓 */
    }
    return { media: q, matches, addEventListener: () => {}, removeEventListener: () => {} };
  });
  vi.stubGlobal('innerWidth', WIDE.w);
  vi.stubGlobal('innerHeight', WIDE.h);
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const backend = memoryBackend();
  backend.entries.set('a', { entry: { id: 'a', name: 'part.nc', size: 2048, time: Date.now() - 3_600_000, files: 2 }, data: enc.encode(SIE).buffer as ArrayBuffer });
  const app = new NcViewerApp(root, { recent: new RecentStore(backend) });
  dispose = await installLocalization(root);
  const api = window.opencadApp!;
  const forms = [WIDE, PHONE].map((f) => [f, RULES.filter((r) => r.media === null || media(r.media, f))] as const);
  const rep: Report = { problems: new Set(), seen: new Map(forms.map(([f]) => [f.name, new Set<number>()])), pairs: new Map(), named: 0, looks: 0 };
  let lang = 'ko';
  let forward = true;
  const switchTo = async (next: string): Promise<void> => {
    if (next === lang) return;
    document.querySelector<HTMLButtonElement>(`.language-list [data-language="${next}"]`)!.click();
    await until(() => document.documentElement.lang === next);
    lang = next;
    await quiet(20);
  };
  /** 한 상태: 화면이 가라앉으면 다섯 언어를 돌며 두 CSS 꼴로 센다(다음 상태는 거꾸로 — 언어 바꿈 수를 줄임) */
  const look = async (): Promise<void> => {
    await quiet();
    for (const l of forward ? LANGS : [...LANGS].reverse()) {
      await switchTo(l);
      for (const [f, active] of forms) scan(f, l, active, rep);
    }
    forward = !forward;
  };
  await app.renderRecent();
  // ① 처음 화면 + 키보드 단축키 창(? 키 — 문서 없이도): 창 본문(#1)·열기 칸(#3 — 창 밖은 inert지만 보임)·제목·도구 막대(#4).
  // jsdom은 inert로 누름을 막지 않아 창을 연 채 언어 메뉴로 바꿀 수 있다(창 글은 번역층이 옮김)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
  await until(() => !!document.querySelector('[role="dialog"][aria-modal="true"]'));
  await look();
  // 언어 메뉴를 누르면 초점이 언어 버튼으로 가 창 밖이다 — Esc는 창 안 닫기 버튼에서(창 상자가 받음)
  document.querySelector('.sc-close')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !document.querySelector('[role="dialog"][aria-modal="true"]'));
  // ② 예제 프로그램 코드 탭: 코드 목록(#2)·찾기 칸(#6)·문서가 있는 도구 막대(#4 — 투영·재생)
  expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
  api.togglePanel(true);
  const tab = async (k: string): Promise<void> => {
    api.setPanelTab(k);
    await until(() => root.querySelector(`.panel-tab[data-tab="${k}"]`)?.getAttribute('aria-selected') === 'true');
  };
  await tab('code');
  await look();
  // ③ 같은 문서 깎기 탭: 해상도·색(#7)·소재 범위 최소·최대(#8)·공구 표(#9)
  await tab('sim');
  await until(() => !!root.querySelector('.panel-body table.sim-tools'));
  await look();
  // 스스로 확인(한국어 화면, 두 꼴): 이름을 따로 단 표에 없는 새 버튼은 「표에 없음」, 담음 꼴(설정 줄 고르기 — 두 꼴 모두 보임)에 보이는 글과 다른 이름을 주면 「담지 않음」으로 잡혀야 한다
  await switchTo('ko');
  const fresh = document.createElement('button');
  fresh.type = 'button';
  fresh.className = 'r228-new';
  fresh.setAttribute('aria-label', '다른 이름');
  fresh.textContent = '보이는 글';
  const bad = document.createElement('label');
  bad.className = 'prop-row edit';
  bad.innerHTML = '<span class="k">격자</span><select aria-label="엉뚱한 이름"></select>';
  document.body.append(fresh, bad);
  await quiet(20);
  for (const [f, active] of forms) {
    const self = new Set<string>();
    scan(f, 'ko', active, rep, self, false);
    expect([...self].filter((m) => m.includes('표에 없음') && m.includes('button.r228-new')), f.name).toHaveLength(1);
    expect([...self].filter((m) => m.includes('담지 않음') && m.includes('「격자」 ⊄ 「엉뚱한 이름」')), f.name).toHaveLength(1);
  }
  fresh.remove();
  bad.remove();
  return rep;
}

let dispose: (() => void) | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(깎기·정보 탭·3D 보기 위 UI·측정 도구·단축키 창)을 미리 받아 둔다(ci-guard 5번 — 222차 꼴)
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

describe('228차 이름 안의 보이는 글(WCAG 2.5.3) — 다섯 언어 화면', () => {
  it('다섯 언어 화면(앱 하나 — 넓은 화면·휴대폰 CSS 두 꼴): 그린 칸 가운데 보이는 글이 있고 이름을 따로 단 칸은 모두 표에 들고, 「담음」·「고침」 꼴은 다섯 언어 모두 이름이 보이는 글을 담는다', async () => {
    const t0 = Date.now();
    const rep = await tour();
    const must: Record<string, readonly number[]> = { [WIDE.name]: [1, 2, 3, 4, 6, 7, 8, 9], [PHONE.name]: [1, 2, 3, 6, 7, 8, 9] };
    for (const [form, seen] of rep.seen)
      console.info(`228차 ${form}: 표 ${seen.size}/${TABLE.length}꼴 · 못 본 꼴 ${TABLE.filter((e) => !seen.has(e.n)).map((e) => `#${e.n}`).join('·') || '없음'}`);
    console.info(`228차: 셈 ${rep.looks}번(상태 셋 × 다섯 언어 × 두 꼴) · 이름을 따로 단 칸 ${rep.named}개 · ${Date.now() - t0} ms`);
    for (const [n, by] of [...rep.pairs].sort((a, b) => a[0] - b[0])) console.info(`  #${n} ${[...by].map(([l, s]) => `${l} ${[...s].join(' ')}`).join(' | ')}`);
    expect([...rep.problems]).toEqual([]);
    expect(Object.entries(must).flatMap(([form, ns]) => ns.filter((n) => !rep.seen.get(form)?.has(n)).map((n) => `${form} #${n}`))).toEqual([]);
    // 표시 규칙(display)을 jsdom이 못 읽은 선택자는 글 칸을 숨기지 않는 것뿐(띠·알림 자리 :has — 판단 띠 글 펼침은 누를 칸이 아님)
    expect(RULES.filter((r) => threw.has(r.sel) && !/\.nt-text|\.notice-bar|\.toasts?\b/.test(r.sel)).map((r) => r.sel)).toEqual([]);
  });

  it('소스 글: 이름 다는 자리(aria-label·aria-labelledby 줄)는 모두 SITES 표에 들고 줄 수가 같다 — 새 자리는 판정(DOM 표 꼴 번호 또는 셈 밖 까닭)과 함께 표에', () => {
    const found = nameSites();
    const stray = found.filter((s) => !SITES.some(([f, snip]) => f === s.file && s.line.includes(snip)));
    expect(stray.map((s) => `${s.file}: ${s.line.slice(0, 120)}`)).toEqual([]);
    const off = SITES.map(([f, snip, n]) => [f, snip, found.filter((s) => s.file === f && s.line.includes(snip)).length, n] as const).filter(([, , got, n]) => got !== n);
    expect(off).toEqual([]);
    // 판정 #n은 DOM 표에 있는 꼴
    expect(SITES.filter(([, , , v]) => /^#\d+$/.test(v) && !TABLE.some((e) => `#${e.n}` === v)).map(([f, s]) => `${f}: ${s}`)).toEqual([]);
    expect(found.length).toBe(SITES.reduce((a, [, , n]) => a + n, 0));
  });

  it('사전: 측정 중에만 보이는 끌어온 점 버튼 — 보이는 수(배지)를 이름 틀이 네 언어 모두 품고, 열기 칸 보이는 제목 둘은 네 언어에 있다', () => {
    for (const lang of LANGS) {
      expect(holds(translate('끌어온 점 기억 · 기억한 점 2개', lang), '2'), lang).toBe(true);
      if (lang === 'ko') continue;
      const d = catalogs[lang] as Record<string, string>;
      expect(d['끌어온 점 기억 · 기억한 점 {0}개'], lang).toContain('{0}');
      for (const k of ['NC 파일을 여기에 끌어다 놓으십시오', 'NC 파일을 골라 여십시오']) expect(d[k], `${lang} ${k}`).toBeTruthy();
    }
  });
});
