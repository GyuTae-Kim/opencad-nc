// @vitest-environment jsdom
/**
 * 342차 (A) 숫자 표시 일관성 감사 — 번호는 .runtime/r342/numfmt-table.md와 같다.
 * 같은 값(줄 번호·셈 수·좌표·길이)이 상태 막대·패널(정보·공구 탭)·아래 띠·말풍선(title)·aria 글에서 같은 꼴로 보이는지(294차 numdisplay294는 측정·고른 점·주축·시간을 본다 —
 * 여기서는 줄 번호·셈 수와 화면 전체의 ②③④⑤).
 * S 소스 글(src/app, 주석 줄 뺌): ① toFixed( 자리, ② 도우미(fmt…·format…)를 거치지 않은 날 숫자 자리 — 셈 단위(개·번·곳·칸) 앞·「줄 」 뒤·「k / n」·수 기본값(?? 0),
 *   ③ 보이는 글로 넣는 String(…)(요소 자식·정보 줄 값·textContent)이 아래 표와 같음 — 새 자리는 판정(고침·둠과 까닭)과 함께 표에 더해야 통과.
 * A 실제 앱(jsdom·가짜 뷰어 — 해석은 워커와 같은 길 parseForView): 천 줄 넘는 mm 프로그램(공구 T1·같은 경고 1,200번·아주 작은 값 0.0000001·큰 값 123456.789·
 *   반올림 경계 0.0005·-0.0004·1.005 — 시험 안 글)과 인치 프로그램(G20)을 한국어·영어 화면으로 열어 상태 막대·패널·아래 띠·말풍선·aria 글을 모아
 *   ① 같은 값 같은 글(고른 줄 번호 ↔ 아래 띠 줄 이름 ↔ 경고 줄 이름 ↔ 공구 줄 풍선 글), ② 「-0」 0, ③ 지수 꼴 0,
 *   ④ 한 화면 안 셈 수 꼴 하나(천 단위 쉼표 꼴과 쉼표 없는 네 자리 넘는 정수가 섞이지 않음 — 파일 글(translate="no")·코드 줄 번호 칸(편집기 꼴)·
 *   낱말 수(S12000·T1·G777 — 프로그램 글 꼴)는 셈 밖), ⑤ 단위별 자릿수(mm 셋째·인치 넷째 — 끝점 글과 화면의 소수 자리)를 단언한다.
 * 어긴 것은 목록 전체를 메시지로. 전역 가짜는 시험마다 되돌리고, 기다림은 조건과 마감 시간(vi.waitUntil — ci-guard 13번), 깎기 탭은 켜지 않는다(18번).
 */
import { readFileSync, readdirSync } from 'node:fs';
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
    /** 정보 탭 묶음 칩 — 네 자리 넘는 항목 수(④) */
    groups(): unknown[] {
      return [{ name: '급속 이송', visible: true, count: 1234 }];
    }
  }
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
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
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { translate } from '../../site/i18n.mjs';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
/** src/app의 .ts — 파일 이름 → 주석 줄을 뺀 코드 줄 */
const APP = new Map(
  readdirSync(join(ROOT, 'src/app'))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => [f, read(`src/app/${f}`).split('\n').filter((l) => !COMMENT.test(l))] as const),
);

// ───────────────────────── S 소스 글 표 ─────────────────────────

/** S① toFixed( 자리: 파일 → 수 */
const TOFIXED: Record<string, number> = {
  // 639차: 파일이 적은 소재의 크기를 칸에(넷째 자리, Number로 끝 0 뺌) · 반올림 자리 10^-n · 막대의 폭(꼴) / 엑셀의 수(그 칸의 자리로, 보이는 꼴은 엑셀이 정함)
  'cost-ui.ts': 3,
  'xlsx.ts': 1,
  // 642차: 자르는 그림의 점(SVG의 좌표)과 기억하는 소재 크기의 끝수 — 보이는 수가 아님
  // 655차: 프로그램에서 읽은 길이를 칸에 넣을 때의 반올림
  'buy-ui.ts': 5,
  // 644차: 판에 섞어 자르는 그림의 점과 번호의 자리(SVG의 좌표 — 보이는 수가 아님)
  'mix-ui.ts': 5,
  // 641차: 위에서 본 그림의 점(SVG의 좌표 — 보이는 수가 아님)
  'rest-ui.ts': 3,
  // 646차: 가공 짓기 — 위에서 본 그림의 점(SVG의 좌표 — 보이는 수가 아님)
  // 647차: 선반의 단면 그림(SVG의 좌표)
  'craft-turn-ui.ts': 4,
  // 653차: 도면에서 읽은 값을 칸에 넣을 때의 반올림, 거친 나사의 피치(mm — 나사의 이름에 적을 수)
  // 654차: 뒤집기 앞뒤의 그림의 좌표(SVG — 화면 글 아님)
  'craft-flip-ui.ts': 15,
  'craft-holes-ui.ts': 3,
  // 655차: 거친 나사의 피치(mm — 나사의 이름에 적을 수와 그 말)
  // 661차: 모형을 소재의 가운데에 놓을 때 칸에 적을 반올림, 남은 살의 그림에 적는 번호의 자리(SVG의 좌표)
  'craft-solid-ui.ts': 4,
  'craft-thread-ui.ts': 2,
  // 656차: 규격의 표의 값을 칸에 넣을 때의 반올림
  'craft-pipe-ui.ts': 1,
  'craft-two-ui.ts': 2,
  // 648차: 붙임살의 자리(%)와 원점의 칸에 다시 적는 값, 도면의 그림(SVG의 좌표), 윤곽의 이름(보이지 않는 열쇠)
  // 649차: 닫히지 않은 선의 번호를 그림에 적는 자리(SVG의 좌표)
  'craft-draw-ui.ts': 6,
  // 650차: 읽은 치수에 묶은 보이지 않는 열쇠, 단면 그림의 좌표(SVG)
  'craft-section-ui.ts': 4,
  'craft-ui.ts': 9,
  // formatBytes·formatMs(자리를 정한 뒤 Number로 끝 0 뺌)·fmtNum 둘(길이·좌표·이송 글의 뿌리 — 0으로 뭉개지면 길이 자리로, 251차)
  'format.ts': 4,
  // keySnapNumber(61차 화면 낭독기 측정 알림 — 고정 소수 셋째·인치 넷째, 294차 -0·1e21 갈래). 끝 0 꼴(「12.300」 ↔ 화면 「12.3」)은 결정 거리
  'keysnap.ts': 2,
  // 시트 높이 저장 값(localStorage — 보이지 않음)
  'panel-late.ts': 1,
  // 385차 nonZeroDuration: 0.1초 반올림 판정(formatDuration과 같은 toFixed(1))·0.05초 밑 합의 첫 유효 자리 글(0보다 클 때만 그리는 공구 교환 시간 행 — 「0:00.0」 막기)
  'panel-info.ts': 2,
  // 584차 evenTenths: 면마다의 전체 시간을 더한 값이 적힌 예상 시간과 같게 나누는 셈(formatDuration과 같은 toFixed(1) — 보이는 글은 formatDuration)
  'sheet.ts': 2,
  // 630차: 앞 부품과의 거리를 기계의 가장 작은 자리로(셈)와, 수 칸의 자리 글에 넣을 값(Number로 끝 0 뺌. 보이는 글은 fmtNum)
  'join-turn-ui.ts': 2,
  // 618차: 수 칸에 넣을 값(mm로 기억한 것을 인치 문서에 보일 때 끝자리의 반올림 — Number로 끝 0 뺌. 보이는 글은 fmtNum)
  'reach-ui.ts': 1,
  // 619차: 0.05초가 안 되는 깎은 시간(「0:00.015」 — nonZeroDuration과 같은 까닭, 그 밖은 formatDuration)
  'cond-ui.ts': 1,
  // 636차: 잰 치수와 고칠 값 — 자의 자리(mm 셋째 · 인치 넷째)를 끝 0까지 그대로 적는다(50.010과 50.01은 잰 자리가 다르다)
  'gauge-ui.ts': 1,
  // 623차: 같은 꼴(공구마다의 깎는 시간)
  'kit-ui.ts': 1,
};
/** S② 도우미를 거치지 않은 날 숫자 자리 */
const RAW = /\$\{(?!fmt|format)[^{}`]*\}(?:개|번|곳|칸)|줄 \$\{(?!fmt|format)[^{}`]*\}|\$\{(?!fmt|format)[^{}`]*\} ?\/ ?\$\{(?!fmt|format)[^{}`]*\}|\$\{(?!fmt|format)[^{}`]*\?\? 0\}/g;
/** S② 둠 — 「파일: 조각」(342차 고친 열여섯 자리는 fmtInt로 — 표 A1~A13) */
const RAW_KEEP: readonly string[] = [
  // 겹친 후보 차례 「2/5」(한 자리에 겹친 몇 개 — 측정 툴팁)
  'measure-lock.ts: ${c.index + 1}/${c.count}',
  // 기억한 점 수(손으로 기억한 몇 개 — 수 칩과 같은 날 숫자)
  'measure-track.ts: ${n}개',
  // 같은 좌표 줄의 몫(583차 — 앞에서 fmtInt로 지은 글)
  'compare-set.ts: 줄 ${share}',
  // 몇째 구멍인가(646차 — 까닭의 수들은 앞에서 fmtInt · fmtNum으로 지은 글이다)
  'craft-ui.ts: ${a}번',
  // 살이 남는 데의 수(648차 — 앞에서 fmtInt로 지은 글이다)
  'craft-ui.ts: ${a}곳',
  // 글의 개수와 찾은 수(653차 — 부르는 쪽이 fmtInt로 지은 글을 준다), 묶음의 번호들(list가 fmtInt로 짓는다)
  'craft-holes-ui.ts: ${a}곳',
  'craft-holes-ui.ts: ${b}곳',
  'craft-holes-ui.ts: ${list(far)}번',
  'craft-holes-ui.ts: ${list(skip)}번',
  'craft-holes-ui.ts: ${list(bare)}번',
  // 화면의 몇째 칸인가(653차 — cardNo가 fmtInt로 짓는다)
  'craft-ui.ts: ${cardNo(x, k)}번',
  'craft-ui.ts: ${cardNo(x, c.part)}번',
  // 둘레의 수와 몇 번 가공인가(654차 — 부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-flip-ui.ts: ${a}개',
  'craft-flip-ui.ts: ${no(1, q.one)}번',
  'craft-flip-ui.ts: ${no(2, q.two)}번',
  // 몇 번 가공인가(648차 — 앞에서 fmtInt로 지은 글이다)
  'craft-ui.ts: ${n}번',
  // 655차: 나사 밀링의 가공 번호(부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-thread-ui.ts: ${n}번',
  // 657차: 글자 새기기의 가공 번호와 몇 번째 글자(부르는 쪽이 fmtInt로 지은 글을 준다)
  // 659차: 고정구에 가장 가까운 가공의 번호(부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-hold-ui.ts: ${n}번',
  // 660차: 규격마다 관통이 달라진 가공의 번호(부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-sizes-ui.ts: ${n}번',
  // 661차: 황삭의 가공 번호(부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-solid-ui.ts: ${n}번',
  // 662차: 다듬기의 가공 번호(부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-scan-ui.ts: ${n}번',
  // 658차: 홈 깎기의 가공 번호(부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-slot-ui.ts: ${n}번',
  'craft-slot-ui.ts: ${a}번',
  'craft-slot-ui.ts: ${b}번',
  'craft-letter-ui.ts: ${n}번',
  'craft-letter-ui.ts: ${a}번',
  // 656차: 관용 나사의 가공 번호와 산의 수(부르는 쪽이 fmtInt · fmtNum으로 지은 글을 준다), 겹치는 윤곽의 번호들
  'craft-pipe-ui.ts: ${n}번',
  'craft-thread-ui.ts: ${a}개',
  'craft-back-ui.ts: ${r.over.map(fmtInt).join(\' · \')}번',
  // 부품을 잘라 낸 뒤에 더 깎는 가공들(648차 — 앞에서 fmtInt로 지은 글이다)
  'craft-ui.ts: ${b}번',
  // 윤곽으로 읽지 않은 것의 수(648차 — 부르는 쪽이 fmtInt로 지은 글을 준다)
  'craft-draw-ui.ts: ${n}개',
  // 몇 번 가공에서 잘라 냈나(647차 — 앞에서 fmtInt로 지은 글이다)
  'craft-turn-ui.ts: ${a}번',
  // 폴더 경로(583차 — 글 둘, 수 아님)
  'folder.ts: ${path}/${x.name}',
  // 줄 번호(여러 파일 작업이면 「파일 · 그 파일의 줄」이 되는 글 — 614차 선반에서 절단한 줄. 보정 경로 경고의 줄과 같은 꼴)
  'turn-ui.ts: ${lineText(d, d.nc!.moves.line[parted.move]!)}번',
  // 식별자 열쇠(보이지 않음)
  'tangent.ts: ${s.index}/${s.raw}',
];
/** S③ 보이는 글로 넣는 String(…) */
const STR = /(?:\}, |row\('[^']*', |textContent = (?:[\w.]+ \? )?)String\(([^()]*(?:\([^()]*\))?[^()]*)\)/g;
/** S③ 둠 — 「파일: String(…)」 */
const STR_KEEP: readonly string[] = [
  // h 도우미의 text 속성(받은 값 그대로 — 셈 밖)
  'dom.ts: String(v)',
  // 기억한 점 수 칩(aria-hidden — 이름은 trackLabel)
  'measure-track.ts: String(n)',
  // 판재 가공 번호 「#」 칸 — 「가공 N」 다섯 자리(상태 막대·가상 커서·깎기 띠·안 깎은 가공)와 같은 날 번호(번호 꼴 — T 번호처럼)
  'panel-info.ts: String(o.index + 1)',
  // 선반 공구 방향 1~9(칸 값·고르기 항목)는 566차부터 tipLabel이 「번호 · 쪽」으로 짓는다(셈 밖)
];

// ───────────────────────── A 실제 앱 ─────────────────────────

const PAD = 1000;
const REPEAT = 1200;
/** mm: 0 머리, 1~1000 주석, 1001 T1(공구 첫 줄 — 1,002번째), 1005 반올림 경계 이동, 1006 아주 작은·큰 값, 1007~ 같은 경고 1,200번(첫 줄 1,008번째) */
const MM = [
  'G21 G90 G17',
  ...Array.from({ length: PAD }, (_, i) => `(PAD ${i + 1})`),
  'T1 M6',
  'S12000 M3',
  'G0 X0 Y0 Z5',
  'G1 Z-1 F1200',
  'G1 X0.0005 Y-0.0004 Z1.005',
  'G1 X0.0000001 Y123456.789',
  ...Array.from({ length: REPEAT }, () => 'G777'),
  'M30',
  '',
].join('\n');
/** 인치: 4번째 줄(0부터)이 끝점 X 1.23456 · Y -0.00004 · Z 0.0005 */
const INCH = ['G20 G90 G17', 'T1 M6', 'G0 X0 Y0 Z0.1', 'G1 Z0 F10', 'G1 X1.23456 Y-0.00004 Z0.0005', 'M30', ''].join('\n');

const HANGUL = /[가-힣]/;
const enc = new TextEncoder();
const bytes = (t: string): ArrayBuffer => enc.encode(t).buffer as ArrayBuffer;
const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';
/** 글의 첫 수 글(쉼표·점 그대로 — 꼴을 견준다) */
const first = (s: string): string => /\d[\d,.]*\d|\d/.exec(s)?.[0] ?? '(수 없음)';
/** ② 음의 영 */
const NEG0 = /(?<![\w.,])-0(?:[.,]0+)?(?![\d.,])/;
/** ③ 지수 꼴(String(1e21) 「1e+21」·String(1e-7) 「1e-7」) */
const EXP = /\de[+-]\d/;
/** ④ 쉼표 없는 네 자리 넘는 정수(낱말에 붙은 수 S12000·T1·G777·소수·쉼표 꼴의 조각·재생 배속 항목 「×1000」(만들 때 한 번 그리는 고르기 항목 — 둠, 표 K4)은 뺌) */
const RAW_INT = /(?<![\w.,×])\d{4,}(?![\d.,])/g;
/** ④ 둠 — 입력 칸에 적는 꼴(쉼표 없음 — 칸 placeholder 「10000」)을 말하는 원문 풀이(표 K5): 원문과 그 언어 번역은 셈 밖 */
const INPUT_HINTS = ['시간 계산에 쓰는 급속 속도. 비우면 10000 mm/분(inch 프로그램은 400 inch/분). 비스듬한 급속은 움직인 거리를 이 속도로 나눕니다(축마다 따로 가는 기계면 도그레그 급속을 켬).'];
/** ⑤ 소수 자리 */
const FRAC = /\d[.](\d+)/g;
/** 데이터 화면(상태 막대·패널·판단 띠·알림 상자·알림 칸) */
const SCOPE = '.statusbar, .panel, .notice-bar, .toasts, .app-live, .key-live, .play-strip';
const ATTRS = ['title', 'aria-label', 'aria-valuetext', 'aria-description'];
const skipped = (el: Element): boolean => !!el.closest('[hidden], [translate="no"], .code-list, template, script, style');

/** 지금 보이는 데이터 화면의 글·풍선 글·aria 글 */
function screenTexts(): string[] {
  const out = new Set<string>();
  for (const root of document.querySelectorAll(SCOPE)) {
    if (skipped(root)) continue;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = n.textContent?.trim();
      if (t && n.parentElement && !skipped(n.parentElement)) out.add(t);
    }
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (skipped(el)) continue;
      for (const a of ATTRS) {
        const v = el.getAttribute(a);
        if (v) out.add(`[${a}] ${v}`);
      }
    }
  }
  return [...out];
}

/** ②③④⑤ 한 화면 */
function audit(where: string, digits: number, bad: string[]): void {
  const texts = screenTexts();
  const lang = document.documentElement.lang || 'ko';
  const hints = new Set(INPUT_HINTS.flatMap((k) => [k, translate(k, lang)]));
  if (!texts.some((t) => /\d,\d{3}/.test(t))) bad.push(`${where}: ④ 견줄 쉼표 꼴 수가 화면에 없음(시험 자료를 다시 볼 것)`);
  for (const t of texts) {
    const s = t.slice(0, 140);
    if (NEG0.test(t)) bad.push(`${where}: ② 「-0」 — 「${s}」`);
    if (EXP.test(t)) bad.push(`${where}: ③ 지수 꼴 — 「${s}」`);
    if (!hints.has(t.replace(/^\[[\w-]+\] /, ''))) for (const m of t.matchAll(RAW_INT)) bad.push(`${where}: ④ 쉼표 없는 ${m[0]} — 「${s}」`);
    for (const m of t.matchAll(FRAC)) if (m[1]!.length > digits) bad.push(`${where}: ⑤ 소수 ${m[1]!.length}자리(단위 자리 ${digits}) — 「${s}」`);
  }
}

/** 조건이 설 때까지(영어 화면은 그 칸들이 옮겨질 때까지) */
async function settled(lang: string, ok: () => boolean, sels: readonly string[]): Promise<void> {
  await vi.waitUntil(() => ok() && (lang === 'ko' || sels.every((s) => !!text(s) && !HANGUL.test(text(s)))), { timeout: 3000, interval: 5 });
}

let dispose: (() => void) | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('342차 숫자 표시 일관성', () => {
  it('S 소스 글: toFixed( 자리·도우미를 거치지 않은 날 숫자 자리·보이는 String(…)이 표와 같다(어긴 것 전체)', () => {
    const bad: string[] = [];
    const fixed: Record<string, number> = {};
    const raw: string[] = [];
    const str: string[] = [];
    for (const [f, lines] of APP) {
      for (const l of lines) {
        const n = (l.match(/\.toFixed\(/g) ?? []).length;
        if (n) fixed[f] = (fixed[f] ?? 0) + n;
        for (const m of l.matchAll(RAW)) raw.push(`${f}: ${m[0]}`);
        for (const m of l.matchAll(STR)) str.push(`${f}: String(${m[1]})`);
      }
    }
    for (const f of new Set([...Object.keys(fixed), ...Object.keys(TOFIXED)])) if (fixed[f] !== TOFIXED[f]) bad.push(`S① ${f}: toFixed( ${fixed[f] ?? 0}곳(표 ${TOFIXED[f] ?? 0}) — 자리·반올림을 fmtNum과 맞추고 표에`);
    for (const r of raw) if (!RAW_KEEP.includes(r)) bad.push(`S② 날 숫자 ${r} — fmtInt·fmtNum으로(둠이면 까닭과 함께 표에)`);
    for (const r of RAW_KEEP) if (!raw.includes(r)) bad.push(`S② 표의 자리가 없음: ${r}`);
    for (const s of str) if (!STR_KEEP.includes(s)) bad.push(`S③ 보이는 ${s} — fmtInt로(둠이면 까닭과 함께 표에)`);
    for (const s of STR_KEEP) if (!str.includes(s)) bad.push(`S③ 표의 자리가 없음: ${s}`);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('A 실제 앱(한국어·영어): ① 같은 줄 번호 같은 글 ② -0 0 ③ 지수 꼴 0 ④ 한 화면 셈 수 꼴 하나 ⑤ 단위별 자릿수', async () => {
    const bad: string[] = [];
    for (const lang of ['ko', 'en']) {
      history.replaceState(null, '', lang === 'ko' ? '/opencad-nc/' : `/opencad-nc/${lang}/`);
      document.body.innerHTML = '<div id="app"></div>';
      const root = document.getElementById('app')!;
      const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
      dispose = await installLocalization(root);
      await vi.waitUntil(() => document.documentElement.lang === lang, { timeout: 3000, interval: 5 });
      const api = window.opencadApp!;

      // mm 프로그램
      expect(await app.openBuffer('big.nc', bytes(MM))).toBe(true);
      api.togglePanel(true);
      api.setPanelTab('info');
      // ⑤ 반올림 경계 이동의 끝점(mm 셋째 자리, -0.0004 → 0)
      api.selectLine(1005);
      await settled(lang, () => text('.panel-foot').includes('1.005'), ['.st-sel']);
      if (!text('.panel-foot').includes('X 0.001 · Y 0 · Z 1.005')) bad.push(`${lang} mm ⑤ 끝점 「${text('.panel-foot')}」(「X 0.001 · Y 0 · Z 1.005」이어야)`);
      // ① 같은 경고 첫 줄(1,008번째): 상태 막대 ↔ 아래 띠 줄 이름 ↔ 경고 줄 이름
      api.selectLine(PAD + 7);
      const warn = (): Element | undefined => [...document.querySelectorAll('.warn-list .warn-item')].find((b) => b.querySelector('.msg')?.textContent?.includes('G777'));
      await settled(lang, () => !!warn() && first(text('.st-sel')).startsWith('1'), ['.st-sel', '.panel-foot b', '.warn-list .ln']);
      const one = { '상태 막대': first(text('.st-sel')), '아래 띠 줄 이름': first(text('.panel-foot b')), '경고 줄 이름': first(warn()?.querySelector('.ln')?.textContent ?? '') };
      if (new Set(Object.values(one)).size !== 1) bad.push(`${lang} ① 같은 줄(1,008번째)이 자리마다 다름: ${JSON.stringify(one)}`);
      audit(`${lang} mm 정보 탭`, 3, bad);
      // ① 공구 T1 첫 줄(1,002번째): 상태 막대 ↔ 공구 줄 풍선 글
      api.setPanelTab('tools');
      api.selectLine(PAD + 1);
      const t1 = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.panel-body table.tools tbody tr')].find((r) => r.children[2]?.textContent === 'T1');
      await settled(lang, () => !!t1()?.title && first(text('.st-sel')) !== first(one['상태 막대']!), ['.st-sel']);
      const two = { '상태 막대': first(text('.st-sel')), '공구 줄 풍선 글': first(t1()?.title ?? '') };
      if (new Set(Object.values(two)).size !== 1) bad.push(`${lang} ① 공구 첫 줄(1,002번째)이 자리마다 다름: ${JSON.stringify(two)}`);
      audit(`${lang} mm 공구 탭`, 3, bad);

      // 인치 프로그램: ⑤ 넷째 자리
      expect(await app.openBuffer('inch.nc', bytes(INCH))).toBe(true);
      api.setPanelTab('info');
      api.selectLine(4);
      await settled(lang, () => text('.panel-foot').includes('1.2346'), ['.st-sel']);
      if (!text('.panel-foot').includes('X 1.2346 · Y 0 · Z 0.0005')) bad.push(`${lang} 인치 ⑤ 끝점 「${text('.panel-foot')}」(「X 1.2346 · Y 0 · Z 0.0005」이어야)`);
      audit(`${lang} 인치 정보 탭`, 4, bad);

      dispose?.();
      dispose = undefined;
    }
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
