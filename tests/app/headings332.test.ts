// @vitest-environment jsdom
/**
 * 332차 (A): 보이는 머리글 감사(WCAG 1.3.1 정보와 관계 — 눈에 머리글로 보이는 글(굵고 큰 글·판 머리·묶음 이름)이 화면 낭독기에도 머리글(h1~h6·role=heading)로
 * 드러나 머리글 이동(H 키·로터)으로 그 묶음을 찾을 수 있는지, 반대로 단추 글·값 글이 머리글로 잘못 매겨지지 않았는지; 2.4.6·2.4.10과 맞물림). 감사 표는 .runtime/r332/headings-table.md.
 * - 정적: src/app의 머리글 요소 자리(h('h1')~h('h6') — 9자리)와 role=heading·aria-level·html 글 안 <hN> 0, 머리 꼴 class 자리(titlebar·brand·…)를 표로 고정한다 —
 *   더하거나 빼면 표와 아래 ①~⑤를 다시 본다.
 * - 실제 앱(jsdom): 상태 아홉(시작 화면(최근 문서 있음)·예제 문서(패널 닫힘)·패널 정보·공구·코드·깎기(끈 채) 탭·설정 메뉴·단면 상자·키보드 단축키 창)마다
 *   ① 닿는 머리글 목록(hidden·aria-hidden·inert 밖 — 단계·글, inert 안은 수만)과 ⑤ aria-labelledby가 머리글을 가리키는 것(가리켜도 좋음 — 표만)을 표(TABLE)와 견주고,
 *   ② 머리 꼴 class 칸(head·title·caption·legend·label·brand)이 머리글이거나 머리글을 품는지(아니면 KEEP 표와 까닭), 굵은 글(b·strong)만 든 칸(보이는 머리글 후보),
 *      글이 있는 section의 첫 자식이 머리글(또는 머리글을 품음)인지, ③ 누르는 칸(단추·링크·탭·메뉴 항목·label) 안 머리글·수와 기호만 든 머리글,
 *   ④ 빈 이름 머리글·같은 단계 잇단 같은 글을 단언한다(어긴 것 전체를 메시지로 — 상태·글·마크업). 스스로 확인으로 셈이 어김을 잡는지도 본다.
 * - 단계 뜀 h1 → h3(패널·깎기 탭 묶음)은 497차가 풂 — 문서 패널 맨 앞 화면 밖 자름 h2 「문서 패널」(WAI 자습서 Headings). 둔 것: 2.4.10 마디 머리(시작 화면 「지원 형식」 dl은 보이는 머리 없이 aria-label — 새 원문이라 판단 거리),
 *   판재 깎기 탭의 건너뛴 가공 h3·h4(sim.ts — 깎기를 켠 판재에서만; 정적 표로).
 * - 셈 밖: 코어(3D 보기 안 — 가짜 뷰어), site-kit(언어 메뉴·방문 통계 상자 — 이 파일은 번역층을 켜지 않는다).
 * 해석은 워커와 같은 길(parseForView), 깎기는 켜지 않는다(워커 대역은 조용히), 기다림은 마감 시간 안 조건(ci-guard 13번), 앱이 받는 조각은 미리(5번), 시계는 파일 끝에(18·19번).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
    handleKey(): boolean {
      return false;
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
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 그린 앱이 기다리는 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts — ci-guard 18번)
useSimTimers();

/** 깎기 워커 대역(깎기는 켜지 않는다 — 만들어지더라도 조용히) */
class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
}

// ───────────────────────── 판정 표 ─────────────────────────

const ROOT = resolve(__dirname, '../..');
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const code = (p: string): string[] => readFileSync(join(ROOT, p), 'utf8').split('\n').filter((l) => !COMMENT.test(l));
const appFiles = (): string[] =>
  (readdirSync(join(ROOT, 'src/app'), { recursive: true }) as string[])
    .map((r) => `src/app/${r.split('\\').join('/')}`)
    .filter((p) => p.endsWith('.ts'))
    .sort();

/** 머리 꼴 class 낱말(눈에 머리로 보일 수 있는 칸 이름) */
const HEAD_CLASS = /head|title|caption|legend|label|brand/;
/**
 * ① 머리글 요소 자리(파일 → 줄 차례의 단계): app.ts h1 앱 이름·h2 시작 카드·h2 문서 패널(497차 — 화면 밖 자름, 단계 뜀 h1 → h3을 풂)·h3 최근 문서, panel-info.ts h3 정보 탭 묶음(group),
 * shortcuts.ts h3 창 묶음·h2 창 제목, sim.ts h3 깎기 탭 묶음(group·fields)·h3 시뮬레이션하지 않은 가공·h4 까닭별 목록,
 * url-dialog.ts h2 주소로 열기 상자 제목(유입 ④-1 — 단축키 창 제목과 같은 단계, 열린 동안 다른 칸은 inert)
 */
const HEAD_SITES: Readonly<Record<string, readonly string[]>> = {
  'src/app/app.ts': ['h1', 'h2', 'h2', 'h3'],
  // 605차: 한꺼번에 깎는 양 묶음 안의 「보통보다 뚜렷이 많이 깎는 곳」(묶음 제목 h3 밑 h4). 607차: 작업 시트의 같은 목록 h2(아래 sheet.ts와 같이 인쇄 때만 보임)
  'src/app/load-ui.ts': ['h4', 'h2'],
  // 613차: 고정구에 닿은 줄 묶음의 제목 h3(깎기 탭의 다른 묶음과 같은 단계)과, 「고정구」 묶음 안의 바이스 · 클램프 · 파일마다 h4
  'src/app/fixture-ui.ts': ['h3', 'h4'],
  'src/app/panel-info.ts': ['h3'],
  // 577차: 작업 시트(인쇄 때만 보임 — 화면에서는 display: none이라 머리글 목록에 없음): 문서 이름 h1, 공구·가공 표 h2, 경고 h2. 584차: 면마다의 가공 h2(소스에서는 맨 앞)
  'src/app/sheet.ts': ['h2', 'h1', 'h2', 'h2'],
  // 588차: 여러 짝을 담은 종이(위와 같이 인쇄 때만 보임) — 첫 쪽의 제목 h1, 짝마다의 차이표 h1(그 뒤 작업 시트의 h1과 같은 단계)
  'src/app/set-sheet.ts': ['h1', 'h1'],
  'src/app/shortcuts.ts': ['h3', 'h2'],
  // 576차: 자루·홀더가 닿은 줄 묶음 제목 하나 더
  // 581차: 확실하지 않은 닿음 묶음 제목 하나 더(깎지 않은 이동이 있을 때만)
  // 607차: 작업 시트에 싣는 깎는 양의 제목 h2(인쇄 때만 보임 — 소스에서는 맨 앞)
  // 614차: 닿은 줄을 저장하는 묶음 제목 h3 하나 더
  'src/app/sim.ts': ['h3', 'h2', 'h3', 'h3', 'h3', 'h3', 'h4'],
  // 621차: 깎기 탭의 「반경 보정」 묶음(정보 탭의 조각을 부르지 않아 group 대신 바로 짓는다)
  'src/app/comp-ui.ts': ['h3'],
  // 614차: 작업 시트에 싣는 닿은 줄과 놓은 고정구의 제목(인쇄 때만 보임)
  'src/app/touch-ui.ts': ['h2', 'h2'],
  // 615차: 가공마다의 표 밑 「보통보다 뚜렷이 많이 깎는 곳」 h4(load-ui.ts와 같은 자리)와 작업 시트의 같은 목록 h2(인쇄 때만 보임)
  'src/app/turn-ui.ts': ['h4', 'h2'],
  // 615차: 「달라진 줄과 저장」 상자(제목 h2) 안의 「달라진 줄」
  'src/app/edit-ui.ts': ['h3'],
  // 616차: 「N번 줄부터 다시 시작」 상자(제목 h2) 안의 「조심할 것」 · 「더한 줄과 까닭」 · 「되살린 상태」. 617차: 「뜻을 모르는 M 코드」 · 「바꾸지 않는다고 표시한 M 코드」(소스의 차례)
  'src/app/restart-ui.ts': ['h3', 'h3', 'h3', 'h3', 'h3'],
  // 617차: 작업 시트에 싣는 「이송으로 허공을 지난 시간」(인쇄 때만 보임)
  'src/app/air-ui.ts': ['h2'],
  // 619차: 깎기 탭 묶음 「절삭 조건」(h3) 안의 목록 제목(한 줄이 만든다)과 「공구마다 쓰는 기준」 h4, 작업 시트의 제목들 h2(인쇄 때만 보임)
  'src/app/cond-ui.ts': ['h4', 'h4', 'h2', 'h2', 'h2', 'h2'],
  // 624차: 옮기고 돌리기 상자의 답(조심할 것 · 깎는 범위 · 넣은 코드 · 바뀐 줄)
  'src/app/place-ui.ts': ['h3', 'h3', 'h3', 'h3'],
  // 625차: 합치기 상자(같은 공구 고르기 · 급속이 지나는 줄 · 조심할 것 · 바뀐 좌표계 · 번호 · 차례 · 바뀐 줄)
  'src/app/join-ui.ts': ['h3', 'h3', 'h3', 'h3', 'h3', 'h3', 'h3', 'h3', 'h3'],
  // 630차: 선반 합치기 상자(날의 폭과 지름 · 같은 공구 고르기 · 기계에 넣을 좌표계 · 조심할 것 · 번호 · 차례 · 바뀐 줄)
  'src/app/join-turn-ui.ts': ['h3', 'h3', 'h3', 'h3', 'h3', 'h3', 'h3'],
  // 626차: 구멍 점검(확인할 것 · 묶음 · 갈래 · 값 · 나눠 돌리는 프로그램, 종이의 제목 둘) · 줄 번호 상자(조심할 것 · 가리키는 줄). 합치기 상자에 고정구에 닿는 줄
  'src/app/hole-ui.ts': ['h4', 'h4', 'h4', 'h4', 'h4', 'h2', 'h3'],
  'src/app/number-ui.ts': ['h3', 'h3'],
  // 627차: 뜻을 모르는 M 코드 · 조심할 것 · 나눈 파일과 돌리는 차례 · 새 파일의 글
  'src/app/unfold-ui.ts': ['h3', 'h3', 'h3', 'h3'],
  // 632차: 깎는 양에 맞춘 이송 상자 — 조심할 것 · 손대지 않은 것 · 바뀐 줄
  'src/app/feeds-ui.ts': ['h3', 'h3', 'h3'],
  // 634차: 깎는 힘과 동력 상자 — 셈하지 못한 것 · 한도를 가장 많이 쓰는 줄 · 앞 판과, 작업 시트의 제목
  'src/app/power-ui.ts': ['h3', 'h3', 'h3', 'h2'],
  // 635차: 빈 이동 줄이기 상자 — 묶지 않은 구멍 · 조심할 것 · 바뀐 줄과, 작업 시트의 제목. 636차: 한 줄로 여럿을 뚫는 줄
  'src/app/tour-ui.ts': ['h3', 'h3', 'h2', 'h3', 'h3'],
  // 636차: 첫 제품 상자 — 잰 치수, 펼치는 칸 안의 잇달아 고른 두 줄(637차) · 고른 줄 · 모두(h4), 작업 시트의 제목(h2)과 고칠 보정, 답의 고칠 보정 · 측정표 · 조심할 것 · 바꿀 수 없는 치수
  'src/app/gauge-ui.ts': ['h3', 'h4', 'h4', 'h4', 'h2', 'h3', 'h3', 'h3', 'h3', 'h3'],
  // 638차: 걸 차례 상자 — 답의 작은 제목(화면은 h3, 종이는 h2), 상자의 세 묶음, 종이의 제목(h1)
  'src/app/queue-ui.ts': ['h3', 'h1', 'h3', 'h2'],
  // 639차: 견적 상자 — 답의 작은 제목(화면은 h3, 종이는 h2), 종이의 제목(h1), 상자의 여섯 묶음, 고객에게 줄 종이의 제목(h1), 안에서 볼 종이의 근거 표(h2)
  'src/app/cost-ui.ts': ['h3', 'h1', 'h3', 'h2', 'h1', 'h2'],
  // 641차: 남은 살 깎기 상자 — 상자의 묶음, 종이의 묶음(h2)과 제목(h1) / 한 주문의 견적서의 제목(h1)
  'src/app/rest-ui.ts': ['h3', 'h2', 'h1'],
  // 646차: 가공 짓기 상자 — 상자의 묶음(h3)과 가공 하나의 제목(h4)
  // 647차: 선반의 가공 짓기 — 모양의 표(h4)와 가공 하나의 제목(h4)
  // 653차: 구멍 묶음의 칸 — 가공 하나의 제목(h4) 아래의 묶음마다의 제목과 「공구」(h5)
  // 656차: 숨은선을 모아 보이는 칸의 제목
  'src/app/craft-back-ui.ts': ['h4'],
  'src/app/craft-flip-ui.ts': ['h4'],
  'src/app/craft-hold-ui.ts': ['h4'],
  'src/app/craft-holes-ui.ts': ['h5', 'h5'],
  'src/app/craft-section-ui.ts': ['h4'],
  'src/app/craft-turn-ui.ts': ['h3', 'h4', 'h4', 'h4', 'h4'],
  'src/app/craft-two-ui.ts': ['h4'],
  'src/app/craft-ui.ts': ['h3', 'h4'],
  // 642차: 소재 고르기 상자 — 답의 묶음, 종이의 묶음(h2)과 제목(h1), 넣는 칸의 묶음
  'src/app/buy-ui.ts': ['h3', 'h2', 'h1', 'h3'],
  // 643차: 돌리기 전 확인 상자 — 프로그램마다 · 점검 항목마다 · 사람이 확인할 것(h3), 종이의 프로그램과 묶음, 고친 뒤 다시 보라는 말의 제목(h2). 공구마다의 묶음은 화면 h4 · 종이 h3(한 줄에서 고름). 섞어 자르기의 답
  'src/app/check-ui.ts': ['h3', 'h3', 'h3', 'h2', 'h2', 'h2'],
  'src/app/mix-ui.ts': ['h3', 'h2'],
  'src/app/cost-order.ts': ['h1'],
  // 640차: 공구 바꿔 보기 상자 — 상자의 묶음, 공구마다의 답(h4), 종이의 묶음(h2)과 제목(h1)
  'src/app/swap-ui.ts': ['h3', 'h4', 'h2', 'h1'],
  // 637차: 거칠기 상자 — 셈하지 못한 것 · 거친 줄 · 조심할 것, 작업 시트의 제목(h2), 지은 파일 · 손대지 않은 것
  'src/app/finish-ui.ts': ['h3', 'h3', 'h3', 'h2', 'h3', 'h3'],
  // 623차: 공구 준비표와 수명(탭의 묶음 안 h4, 작업 시트 h2)
  'src/app/kit-ui.ts': ['h4', 'h4', 'h4', 'h2', 'h2', 'h2'],
  // 618차: 정보 탭 묶음 「기계의 이동 범위」(h3) 안의 작은 제목 — 원점 · 공구 길이 · 다 들어가게 두는 범위 · 움직이는 범위(소스의 차례). 619차: 앞의 h2 둘은 작업 시트의 제목(인쇄 때만 보임)
  // 620차: 앞의 셋째에 「반경 보정 값」을 더함
  'src/app/reach-ui.ts': ['h2', 'h2', 'h4', 'h4', 'h4', 'h4', 'h4'],
  // 620차: 견주기 탭 묶음 「뜻이 달라지는 코드」(h3) 안의 코드마다 h4 하나와, 점검 묶음의 「받는 기계의 설정」 h4
  // 622차: 작업 시트에 싣는 점검(h2 제목, 코드마다와 견주지 않은 것 h3)
  'src/app/port-ui.ts': ['h4', 'h2', 'h3', 'h3', 'h4'],
  'src/app/url-dialog.ts': ['h2'],
};
/** ② 머리 꼴 class 자리(class: '…'의 낱말 — 줄 차례): 머리글이거나 머리글을 품는다, 아니면 KEEP(까닭) */
const CLASS_SITES: Readonly<Record<string, readonly string[]>> = {
  'src/app/app.ts': ['titlebar', 'brand', 'title-actions', 'dz-title', 'dz-title', 'recent-head'],
  'src/app/panel.ts': ['panel-head'],
  'src/app/shortcuts.ts': ['sc-head'],
  'src/app/load-ui.ts': ['sim-skip-head'],
  'src/app/cond-ui.ts': ['sim-skip-head'],
  'src/app/port-ui.ts': ['port-head'],
  'src/app/fixture-ui.ts': ['sim-skip-head'],
  'src/app/sim.ts': ['sim-skip-head'],
  'src/app/turn-ui.ts': ['sim-skip-head'],
  'src/app/edit-ui.ts': ['ce-head'],
  'src/app/place-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head'],
  'src/app/join-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head'],
  'src/app/join-turn-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head'],
  'src/app/number-ui.ts': ['ce-head', 'ce-head'],
  'src/app/unfold-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head'],
  'src/app/feeds-ui.ts': ['ce-head', 'ce-head', 'ce-head'],
  'src/app/power-ui.ts': ['ce-head', 'ce-head', 'ce-head'],
  'src/app/tour-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head'],
  'src/app/gauge-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head'],
  'src/app/queue-ui.ts': ['ce-head', 'ce-head'],
  'src/app/cost-ui.ts': ['ce-head', 'ce-head'],
  'src/app/swap-ui.ts': ['ce-head'],
  'src/app/rest-ui.ts': ['ce-head'],
  'src/app/craft-back-ui.ts': ['cr-title'],
  'src/app/craft-flip-ui.ts': ['cr-title'],
  'src/app/craft-hold-ui.ts': ['cr-title'],
  'src/app/craft-section-ui.ts': ['cr-title'],
  'src/app/craft-turn-ui.ts': ['ce-head', 'cr-title', 'cr-title'],
  'src/app/craft-two-ui.ts': ['cr-title'],
  'src/app/craft-ui.ts': ['ce-head', 'cr-title', 'cr-title'],
  'src/app/buy-ui.ts': ['ce-head', 'ce-head'],
  'src/app/check-ui.ts': ['ce-head', 'ce-head', 'ce-head'],
  'src/app/mix-ui.ts': ['ce-head'],
  'src/app/finish-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head'],
  'src/app/restart-ui.ts': ['ce-head', 'ce-head', 'ce-head', 'ce-head', 'ce-head'],
  // 유입 ④-1: 주소로 열기 상자 머리(단축키 창 꼴 — h2 제목을 품는다)
  'src/app/url-dialog.ts': ['sc-head'],
};
/** ② 머리 꼴 class지만 머리글이 아닌 것이 맞는 칸(낱말 → 까닭) — 실제 앱에서 모두 보여야 한다(표가 낡지 않게) */
const KEEP: Readonly<Record<string, string>> = {
  'title-actions': '제목 막대의 버튼 묶음 — 글 머리가 아님',
  'dz-title': '끌어 놓기 칸(role=button)의 보이는 이름 — 머리글로 하면 단추 안 머리글(③ — ARIA button 자식은 presentational)',
  'panel-head': '패널 탭 줄·닫기 — 보이는 머리 글이 없음(몸통 이름 = 지금 탭 — 141차)',
};
/** ③ 머리글이 들면 안 되는 누르는 칸 */
const PRESS = 'button, a[href], label, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"]';
const HEAD = 'h1, h2, h3, h4, h5, h6, [role="heading"]';

const H1 = 'h1 「OpenCAD NC 뷰어」';
/** 497차: 문서 패널이 보이면 맨 앞 화면 밖 자름 h2(WAI 자습서 Headings — 단계를 건너뛰지 않음) — 패널 묶음 h3은 그 밑 */
const PANEL = 'h2 「문서 패널」';
const GROUP = 'section.prop-group[role=group] → ';
/** 상태마다 ① 닿는 머리글 목록(→ 문서 차례, inert 안은 수)과 ⑤ aria-labelledby → 머리글 */
const TABLE: Readonly<Record<string, { readonly heads: string; readonly by: readonly string[] }>> = {
  'S1 시작 화면(최근 문서 있음)': { heads: `${H1} → h2 「NC 프로그램을 3D 공구 경로로 봅니다」 → h3 「최근 문서」`, by: ['section.recent → h3 「최근 문서」'] },
  'S2 예제 문서(패널 닫힘)': { heads: H1, by: [] },
  'S3 패널 · 정보 탭': {
    // 예제는 묶음이 없어 「묶음」(묶음이 있으면 「묶음(켜고 끄기)」 — 그 목록 div.groups[role=group]도 이 h3을 가리킨다, 164차)
    heads: `${H1} → ${PANEL} → h3 「문서」 → h3 「돌리기 전 확인」 → h3 「작업 시트」 → h3 「견주기」 → h3 「기계의 이동 범위」 → h3 「다른 컨트롤러로 옮기기 전 점검」 → h3 「절삭 범위(이송·호·드릴)」 → h3 「해석 설정」 → h3 「보기 선택」 → h3 「공구 경로」 → h3 「기계·읽기 설정」 → h3 「묶음」 → h3 「해석 경고」`,
    by: [`${GROUP}h3 「해석 설정」`, `${GROUP}h3 「보기 선택」`, `${GROUP}h3 「기계·읽기 설정」`],
  },
  'S4 패널 · 공구 탭': { heads: `${H1} → ${PANEL} → h3 「공구 준비표와 수명」 → h3 「구멍마다의 공정 점검」`, by: [] },
  'S5 패널 · 코드 탭': { heads: `${H1} → ${PANEL}`, by: [] },
  'S6 패널 · 깎기 탭(끈 채)': {
    heads: `${H1} → ${PANEL} → h3 「소재 깎기 시뮬레이션」 → h3 「소재」 → h3 「고정구」 → h3 「격자·색」 → h3 「공구」 → h3 「자루·홀더 치수」`,
    // 공구 표(table.grid.sim-tools)는 이름을 묶음 제목 h3 「공구」에서, 자루·홀더 치수 표(576차 table.grid.sim-bodies)는 h3 「자루·홀더 치수」에서 받는다
    by: [`${GROUP}h3 「소재 깎기 시뮬레이션」`, `${GROUP}h3 「소재」`, `${GROUP}h3 「고정구」`, `${GROUP}h3 「격자·색」`, 'table.grid → h3 「공구」', 'table.grid → h3 「자루·홀더 치수」'],
  },
  'S7 설정 메뉴(펼침)': { heads: H1, by: [] },
  'S8 단면 상자(비모달)': { heads: H1, by: [] },
  'S9 키보드 단축키 창(모달)': {
    heads: 'h2 「키보드 단축키」 → h3 「보기 도구」 → h3 「재생」 → h3 「코드」 → h3 「측정」 → h3 「가상 커서」 → h3 「기타」 · inert 1',
    by: ['div.sc-box[role=dialog] → h2 「키보드 단축키」', 'div.sc-body[role=region] → h2 「키보드 단축키」'],
  },
};

// ───────────────────────── 셈 ─────────────────────────

const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const clip = (s: string | null | undefined): string => {
  const t = clean(s);
  return t.length > 40 ? `${t.slice(0, 40)}…` : t;
};
const isHead = (el: Element): boolean => el.matches(HEAD);
const levelOf = (el: Element): number => Number(el.getAttribute('aria-level') ?? /^h([1-6])$/.exec(el.localName)?.[1] ?? 2);
const headName = (el: Element): string => clean(el.getAttribute('aria-label')) || clean(el.textContent);
const desc = (el: Element): string => {
  const cls = el.classList[0];
  const role = el.getAttribute('role');
  return `${el.localName}${cls ? `.${cls}` : ''}${role ? `[role=${role}]` : ''}`;
};
/** 숨음(hidden·aria-hidden·display none 안)·inert 안·보임 */
function where(el: Element): 'hidden' | 'inert' | 'shown' {
  let inert = false;
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === 'true' || (e as HTMLElement).style?.display === 'none') return 'hidden';
    if (e.hasAttribute('inert')) inert = true;
  }
  return inert ? 'inert' : 'shown';
}

interface Scan {
  readonly heads: string;
  readonly by: string[];
  readonly bad: string[];
  readonly kept: Set<string>;
}
/** 지금 화면 하나를 센다 */
function scan(state: string): Scan {
  const bad: string[] = [];
  const kept = new Set<string>();
  const heads: Element[] = [];
  let inert = 0;
  for (const el of document.querySelectorAll(HEAD)) {
    const w = where(el);
    if (w === 'inert') inert++;
    else if (w === 'shown') heads.push(el);
  }
  const row = (el: Element): string => `h${levelOf(el)} 「${headName(el)}」`;
  // ③ 누르는 칸 안 머리글 · 수와 기호만 든 머리글, ④ 빈 이름 · 같은 단계 잇단 같은 글
  heads.forEach((el, i) => {
    const n = headName(el);
    const c = el.parentElement?.closest(PRESS);
    if (c) bad.push(`${state} · ③ 누르는 칸 안 머리글 ${row(el)} ⊂ ${desc(c)}`);
    if (n && /^[\d\s\p{P}\p{S}]+$/u.test(n)) bad.push(`${state} · ③ 수·기호만 든 머리글 ${row(el)}`);
    if (!n) bad.push(`${state} · ④ 빈 이름 머리글 h${levelOf(el)} · ${desc(el)}`);
    const before = heads[i - 1];
    if (n && before && levelOf(before) === levelOf(el) && headName(before) === n) bad.push(`${state} · ④ 같은 단계 잇단 같은 글 ${row(el)}`);
  });
  // ② 머리 꼴 class 칸 · 굵은 글만 든 칸 · 머리 없는 section, ⑤ aria-labelledby → 머리글
  const by: string[] = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (where(el) !== 'shown') continue;
    const words = [...el.classList].filter((c) => HEAD_CLASS.test(c));
    if (words.length && !isHead(el) && !el.querySelector(HEAD)) {
      const k = words.find((w) => KEEP[w]);
      if (k) kept.add(k);
      else bad.push(`${state} · ② 머리 꼴 칸이 머리글이 아님 · ${desc(el)} 「${clip(el.textContent)}」`);
    }
    if (/^(b|strong)$/.test(el.localName) && !el.closest(HEAD) && !el.closest(PRESS)) {
      const t = clean(el.textContent);
      const p = el.parentElement;
      if (t && p && p !== document.body && !isHead(p) && clean(p.textContent) === t) bad.push(`${state} · ② 굵은 글만 든 칸(보이는 머리글 후보) · ${desc(p)} 「${clip(t)}」`);
    }
    if (el.localName === 'section' && clean(el.textContent)) {
      const f = el.firstElementChild;
      if (!f || !(isHead(f) || f.querySelector(HEAD))) bad.push(`${state} · ② 글이 있는 section의 첫 자식이 머리글이 아님 · ${desc(el)} 「${clip(el.textContent)}」`);
    }
    const ids = el.getAttribute('aria-labelledby')?.trim();
    if (ids)
      for (const id of ids.split(/\s+/)) {
        const t = document.getElementById(id);
        if (t && isHead(t)) by.push(`${desc(el)} → ${row(t)}`);
      }
  }
  return { heads: heads.map(row).join(' → ') + (inert ? ` · inert ${inert}` : ''), by, bad, kept };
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
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(깎기·정보 탭·3D 보기 위 UI·측정 도구·알림·상태 줄·단축키 창)을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
  await import('../../src/app/shortcuts');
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
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', IdleWorker);
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 가짜를 비운다(시계는 setupFiles·useSimTimers가 비운다)
  vi.unstubAllGlobals();
});

describe('332차 보이는 머리글 — 정적 자리 표', () => {
  it('머리글 요소 자리 22·role=heading·aria-level·html 글 안 <hN> 0, 머리 꼴 class 자리가 표와 같다(더하거나 빼면 표와 ①~⑤를 다시)', () => {
    const heads: Record<string, string[]> = {};
    const classes: Record<string, string[]> = {};
    const aria: string[] = [];
    for (const p of appFiles())
      for (const l of code(p)) {
        for (const m of l.matchAll(/\bh\('(h[1-6])'/g)) (heads[p] ??= []).push(m[1]!);
        for (const m of l.matchAll(/\bclass: '([^']*)'/g)) for (const c of m[1]!.split(/\s+/)) if (HEAD_CLASS.test(c)) (classes[p] ??= []).push(c);
        if (/role: ['"]heading['"]|aria-level|<h[1-6][\s>]|role=["']?heading/.test(l)) aria.push(`${p}: ${l.trim()}`);
      }
    expect({ heads, classes, aria }).toEqual({ heads: HEAD_SITES, classes: CLASS_SITES, aria: [] });
    // KEEP 낱말은 표에 있는 머리 꼴 class여야(없는 이름을 두지 않음)
    const all = new Set(Object.values(CLASS_SITES).flat());
    expect(Object.keys(KEEP).filter((k) => !all.has(k))).toEqual([]);
  });
});

describe('332차 보이는 머리글 — 실제 앱 상태 아홉', () => {
  it('①⑤ 머리글 목록·이름 → 머리글이 표와 같고, ② 보이는 머리글 칸이 머리글, ③ 누르는 칸 안·수만 든 머리글 0, ④ 빈 이름·잇단 같은 글 0(어긴 것 전체를 메시지로)', async () => {
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const store = new RecentStore(memoryBackend());
    expect(await store.add('h332.nc', enc(ncSampleProgram()))).toBe(true);
    const app = new NcViewerApp(root, { recent: store });
    const api = window.opencadApp!;
    const bad: string[] = [];
    const kept = new Set<string>();
    const seen: string[] = [];
    const look = async (state: string): Promise<void> => {
      await quiet();
      const s = scan(state);
      seen.push(state);
      bad.push(...s.bad);
      for (const k of s.kept) kept.add(k);
      const want = TABLE[state];
      if (want?.heads !== s.heads) bad.push(`${state} · ① 머리글 목록 「${s.heads}」(표 「${want?.heads}」)`);
      if (JSON.stringify(want?.by) !== JSON.stringify(s.by)) bad.push(`${state} · ⑤ 이름 → 머리글 ${JSON.stringify(s.by)}(표 ${JSON.stringify(want?.by)})`);
    };
    const tab = async (k: string, ready: string): Promise<void> => {
      api.togglePanel(true);
      api.setPanelTab(k as never);
      await until(() => !!root.querySelector(`.panel-body ${ready}`));
    };

    // S1 시작 화면(최근 문서 카드가 보일 때까지)
    await until(() => root.querySelectorAll('.recent-list > li').length === 1 && root.querySelector<HTMLElement>('section.recent')?.hidden === false);
    await look('S1 시작 화면(최근 문서 있음)');
    // S2 예제 문서(패널 닫힘)
    expect(await app.openBuffer('opencad-sample.nc', enc(ncSampleProgram()))).toBe(true);
    api.togglePanel(false);
    await look('S2 예제 문서(패널 닫힘)');
    // S3~S6 패널 탭
    await tab('info', 'select[aria-label="G-code 형식"]');
    await look('S3 패널 · 정보 탭');
    await tab('tools', 'table.tools');
    await look('S4 패널 · 공구 탭');
    await tab('code', '.code-search');
    await look('S5 패널 · 코드 탭');
    await tab('sim', 'select[aria-label="색"]');
    await look('S6 패널 · 깎기 탭(끈 채)');
    api.togglePanel(false);
    // S7 설정 메뉴(제목 막대의 펼침 메뉴)
    const settings = root.querySelector<HTMLButtonElement>('.titlebar button[aria-haspopup="menu"]')!;
    settings.click();
    await until(() => settings.getAttribute('aria-expanded') === 'true');
    await look('S7 설정 메뉴(펼침)');
    settings.click();
    // S8 단면 상자(비모달 role=dialog — 도구 막대 안)
    const sec = root.querySelector<HTMLButtonElement>('.toolbar button[aria-haspopup="dialog"]')!;
    sec.click();
    await until(() => root.querySelector<HTMLElement>('.sec-pop')?.hidden === false);
    await look('S8 단면 상자(비모달)');
    sec.click();
    // S9 키보드 단축키 창(? 키 — 모달, 앱 뿌리의 다른 자식은 inert)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
    await until(() => !!document.querySelector('[role="dialog"][aria-modal="true"]'));
    await look('S9 키보드 단축키 창(모달)');
    document.querySelector<HTMLButtonElement>('.sc-close')!.click();
    await until(() => !document.querySelector('[role="dialog"][aria-modal="true"]'));

    // 스스로 확인(셈이 어김을 잡는지): 머리 꼴 칸·굵은 글만 든 칸·단추 안 머리글·수만 든 머리글·빈 머리글·잇단 같은 글·머리 없는 section
    const probe = document.createElement('div');
    probe.innerHTML =
      '<div class="p332-head"><span>묶음 이름</span></div><div><b>굵은 묶음</b></div><button type="button"><h3>단추 안</h3></button><h3>12</h3><h4></h4><h4>같은 글</h4><h4>같은 글</h4><section><p>머리 없는 묶음</p></section>';
    document.body.append(probe);
    const self = scan('스스로 확인');
    probe.remove();
    const want = ['② 머리 꼴 칸이 머리글이 아님', '② 굵은 글만 든 칸', '③ 누르는 칸 안 머리글', '③ 수·기호만', '④ 빈 이름', '④ 같은 단계 잇단 같은 글', '② 글이 있는 section'];
    const missed = want.filter((k) => !self.bad.some((m) => m.includes(k)));
    if (missed.length) bad.push(`스스로 확인 — 잡지 못함: ${missed.join(' · ')}`);
    const stale = Object.keys(KEEP).filter((k) => !kept.has(k));
    if (stale.length) bad.push(`KEEP 표에 있지만 어느 상태에도 보이지 않음: ${stale.join(' · ')}`);
    if (JSON.stringify(seen) !== JSON.stringify(Object.keys(TABLE))) bad.push(`돈 상태 ${JSON.stringify(seen)}`);

    expect(bad, `머리글 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);
});
