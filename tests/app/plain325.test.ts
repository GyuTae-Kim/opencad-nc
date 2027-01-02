// @vitest-environment jsdom
/**
 * 325차: 쉬운 말·날 오류 글 감사(WCAG 3.1.2 부분 언어(AA) · 3.1.5 읽기 수준(AAA — 판단 거리)). 감사 표는 .runtime/r325/plain-table.md.
 * 인지 장애·외국어 사용자는 「Failed to fetch」·「Uncaught TypeError: …」 같은 브라우저·엔진의 날 글을 읽지 못하고, 화면 읽기 프로그램은 lang 표시 없는 영어를
 * 화면 언어(한국어·일본어 …) 소리로 읽는다.
 * - (가) 글 자리 표(RAW_SITES): src/app에서 오류 값(errorText·errorParts·rawParts·workerFault·e.message·String(e)·HTTP status)을 잇는 줄 전체 — 새 자리는 판정과 함께 표에.
 * - (나)(마) 실제 앱(jsdom)에서 실패를 흉내 내(가짜 워커 error 사건·파일 읽기 거절·fetch 거절·코어 만들기 실패·그림 저장 거절·깎기 워커 error) 보이는 오류 칸
 *   (시작 화면 오류 칸·알림 상자·깎기 탭 상태 줄)마다: 원문(앱 글)이 있는지, 날 글이 lang="en" 마디 안인지, lang 밖에 영어 낱말이 남았는지 — 한국어 화면과 일본어 화면.
 *   고치기 전: 날 글이 화면 언어 글 마디 안에 lang 없이 섞였고(3.1.2), 열기·주소 받기는 「이름: 날 글」로 원문 없이 날 글만 보였다.
 *   고침(325차): protocol.ts rawParts·errorParts — 날 글(「: 」로 가른 조각 가운데 한글 없는 조각 묶음)을 lang="en" 파일 글 자리로(235차 FileText.lang 길),
 *   날 글만이면 있는 원문 「파일을 읽지 못했습니다(…).」로 감쌈(새 원문 0). 날 글은 지우지 않는다(진단).
 * - (다)(라) 오류 원문 표본의 기술 낱말·다음 할 일·한 문장 길이(60자 넘음) — 판단 거리 표만 고정.
 * - (B) 시험 환경 맞춤: 날짜·지역 글을 만드는 API(지역 시각·Intl 기본 시간대·기본 지역 정렬)를 쓰는 시험·소스 줄을 표로 고정 — 날짜 글을 단언하는 새 시험은
 *   TZ·지역을 스스로 고정하거나 같은 시간대로 지은 값과 견주고, 이 표에 판정을 적는다(로컬 Asia/Seoul·LANG 빔, CI 러너 UTC·C.UTF-8).
 * 뷰어 코어(WebGL)는 가짜, 해석·깎기 워커는 가짜 Worker(이름으로 가름 — memory-fail253 꼴), rAF는 손으로 돌리는 줄, 기다림은 마감 시간 안 조건(ci-guard 13번),
 * 앱이 받는 조각은 미리(5번), 가짜·번역층은 시험 끝에 되돌린다(18·19번).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    /** 글이 있으면 만들 때 던진다(코어 셰이더 컴파일 실패 흉내) */
    static ctorFail: string | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      if (FakeViewer.ctorFail) throw new Error(FakeViewer.ctorFail);
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    /** 그림 저장 거절(브라우저 캔버스 글 — 날 영어 글) */
    toBlob(): Promise<Blob> {
      return Promise.reject(new Error("Failed to execute 'toBlob' on 'HTMLCanvasElement': Tainted canvases may not be exported."));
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
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});

import { catalogs } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { measureFailText } from '../../src/app/core';
import { BINARY_MESSAGE, REDIRECT_REFUSED, shareErrorText } from '../../src/app/format';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { MPRX_MESSAGE, NOT_NC_MESSAGE, OTHER_XML_MESSAGE, parseForView } from '../../src/app/payload';
import { errorText, workerFault, type NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기를 켠다 — 새 시험 파일은 맨 위에 둔다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const SELF = 'tests/app/plain325.test.ts';
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;

// ───────────────────────── (가) 글 자리 표 ─────────────────────────

/** 오류 값을 잇는 줄(주석 줄 뺌): 날 글을 만드는 함수·부름, e.message·m.message·msg.message·ErrorEvent 글, String(e), HTTP status */
const RAW_SITE = /\b(?:errorText|errorParts|rawParts|workerFault)\(|\b(?:e|m|msg)\.message\b|ErrorEvent\)\.message|String\(e\b|\$\{r\.status\}/;
/** [파일, 줄 조각, 줄 수, 판정] — 보임: 사용자 화면(알림 상자·시작 화면 오류 칸·깎기 탭 상태 줄)에 닿는 자리 */
type Row = [string, string, number, string];
const RAW_SITES: Row[] = [
  ['src/app/protocol.ts', ': (ev as ErrorEvent).message || crashed', 1, '날 글 뿌리 — 워커 error 사건 글(「Uncaught TypeError: …」) → 해석·깎기 실패 글(보임 — 아래 부르는 자리)'],
  ['src/app/protocol.ts', 'export function errorText(', 1, '날 글 뿌리 — 메모리·네트워크·조각 받기만 원문으로, 나머지는 날 글 그대로'],
  ['src/app/protocol.ts', 'const raw = e instanceof Error ? e.message || e.name', 1, '날 글 뿌리(errorText 안)'],
  ['src/app/protocol.ts', 'export function rawParts(', 1, '325차 고침 — 날 글 조각 → lang="en" 파일 글 자리'],
  ['src/app/protocol.ts', 'export function errorParts(', 1, '325차 고침 — errorText + rawParts, 날 글만이면 원문 「파일을 읽지 못했습니다(…).」'],
  ['src/app/protocol.ts', 'rawParts(errorText(e, read))', 1, '325차 고침(errorParts 안)'],
  ['src/app/core.ts', 'CHUNK_FAIL.test(e.message)', 1, '셈 밖 — 조각 받기 실패 가름(보이지 않음)'],
  ['src/app/client.ts', 'new Error(String(e))', 2, '넘김 — 워커 만들기·보내기 실패(SecurityError는 원문) → openBuffer 열기 오류(보임 — errorParts)'],
  ['src/app/client.ts', 'new Error(m.message)', 1, '넘김 — 해석 워커가 보낸 글(워커 errorText) → 열기 오류(보임 — errorParts)'],
  ['src/app/client.ts', 'new Error(workerFault(ev', 1, '넘김 — 해석 워커 error 사건 → 열기 오류(보임 — errorParts)'],
  ['src/app/sim.ts', 'this.fail(e instanceof Error ? e.message : String(e))', 2, '넘김 — 깎기 워커 만들기·보내기 실패 → fail(보임 — 상태 줄·알림 상자)'],
  ['src/app/sim.ts', 'this.fail(workerFault(ev', 1, '넘김 — 깎기 워커 error 사건 → fail(보임)'],
  ['src/app/sim.ts', 'fault: (ev) => workerFault(ev', 2, '넘김 — 613차 고정구를 보는 워커 · 614차 선반을 깎는 워커의 error 사건 → fixture-ui.ts · turn-ui.ts fail(보임)'],
  ['src/app/sim.ts', '닿은 줄을 저장하지 못했습니다: ${errorParts(e, false)}', 1, '「닿은 줄을 저장하지 못했습니다: {0}」 원문 + 까닭(errorParts — 알림 상자, 614차)'],
  ['src/app/fixture-ui.ts', "if (m.type === 'error') end(() => fail(new Error(m.message)));", 1, '넘김 — 614차 작업 시트를 위해 한 번 따로 보는 셈의 글 → 시트 · CSV의 알림'],
  ['src/app/turn-ui.ts', "if (m.type === 'error') end(() => fail(new Error(m.message)));", 1, '넘김 — 614차 같음(선반)'],
  ['src/app/fixture-ui.ts', "if (m.type === 'error') return fail(m.message);", 2, '넘김 — 613차 고정구를 보거나 파일을 읽는 실행기의 글 → 아래 두 자리(보임)'],
  ['src/app/fixture-ui.ts', '고정구에 닿는지 셈하지 못했습니다: ${errorParts(this.error, false)}', 1, '「고정구에 닿는지 셈하지 못했습니다: {0}」 원문 + 까닭(errorParts — 깎기 탭의 줄)'],
  ['src/app/fixture-ui.ts', '파일을 읽지 못했습니다(${errorParts(why, false)}).', 1, '「{0}: 파일을 읽지 못했습니다({1}).」 원문 + 까닭(errorParts — 알림 상자)'],
  ['src/app/sim.ts', '${errorText(message, false)}', 1, '「시뮬레이션을 계산하지 못했습니다: {0}」 원문 + 까닭(this.error — 보임: 아래 두 자리)'],
  ['src/app/sim.ts', 'toast([mixSpan(rawParts(this.error)', 1, '325차 고침 — 깎기 알림 상자(탭이 보이지 않을 때)'],
  ['src/app/sim.ts', 'fail(new Error(m.message))', 1, '콘솔만 — 607차 깎는 양 재기(작업 시트): 알림은 「작업 시트를 만들지 못했습니다.」 원문(sheet.ts)'],
  ['src/app/sim.ts', 'fail(new Error(workerFault(ev', 1, '콘솔만 — 위와 같음'],
  ['src/app/sim.ts', 'this.fail(msg.message, true)', 1, '넘김 — 깎기 실행기가 보낸 글(src/sim/runner.ts e.message) → fail(보임)'],
  ['src/app/sim.ts', 'rawParts(this.error) : []', 1, '325차 고침 — 깎기 탭 상태 줄(statusNodes)'],
  // 473차: 둘째 — 「읽지 않은 파일」 알림의 읽기 실패 까닭(unreadWhy — 같은 원문)
  ['src/app/app.ts', '파일을 읽지 못했습니다(${errorParts(why[1])})', 2, '보임 — 여러 파일 열기 읽기 실패·「읽지 않은 파일」 알림 까닭(원문 있음)'],
  ['src/app/app.ts', '}: ${errorParts(e, true, true)}`', 3, '보임 — 열기·주소 받기·더하기 사본 「이름: 까닭」(날 글만이면 원문으로 감쌈)'],
  ['src/app/app.ts', '파일을 읽지 못했습니다(${errorParts(e)})', 1, '보임 — 파일 하나 읽기 실패(원문 있음)'],
  ['src/app/app.ts', 'errorText(r.e) !== errorText(r.e, false)', 1, '보임 — 최근 문서 읽기 실패: 메모리 부족 글일 때만(날 글 길 아님 — 아니면 원문 「잠시 뒤 다시 눌러 보십시오」)'],
  ['src/app/app.ts', '(HTTP ${r.status})', 1, '보임 — 원문 안 HTTP 상태 수(기술 낱말 — 판단 거리)'],
  ['src/app/app.ts', '3D 보기를 만들지 못했습니다: ${errorText(e, false)}', 2, '던짐 — 원문 + 까닭 → openBuffer 열기 오류(보임 — errorParts가 꼬리 날 글을 가름)'],
  ['src/app/app.ts', '다시 읽지 못했습니다 — ${errorParts(e)}', 1, '보임 — 다시 읽기 실패(원문 있음)'],
  ['src/app/app.ts', '3D 보기를 만들지 못했습니다: ${errorText(e)}`, { cause: e }', 1, '던짐 — 코어 받기 실패(받기 실패는 원문) → 열기 오류'],
  ['src/app/app.ts', '측정 도구를 열 수 없습니다: ${errorParts(error, false)}', 1, '보임 — 측정 도구 알림 상자(원문 있음)'],
  ['src/app/app.ts', '그림을 저장하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 그림 저장 알림 상자(원문 있음)'],
  ['src/app/app.ts', '시뮬레이션을 불러오지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 깎기 조각 만들기 실패 알림 상자(원문 있음)'],
  // 유입 ④-2: 공유용 HTML 저장 실패(빈 파일·200 MB 넘음은 원문만 — 그 밖 까닭은 그림 저장 꼴)
  ['src/app/share-file.ts', '공유용 HTML을 저장하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 공유용 HTML 저장 알림 상자(원문 있음)'],
  // 574차: 표 CSV·깎은 모양 STL 저장 실패(메모리 부족 등 — 그림 저장 꼴)
  ['src/app/export-data.ts', '파일을 저장하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 저장 알림 상자(원문 있음)'],
  // 575차: 견줄 파일을 읽지 못함(열기 오류와 같은 「파일: 까닭」)
  // 583차: 폴더의 파일을 짝짓지 못함(탭 상태 글·알림 상자)·놓은 폴더를 열지 못함(알림 상자)
  ['src/app/compare-set.ts', 'this.error = errorParts(e, true, true);', 1, '보임 — 견주기 탭 상태 글·알림 상자(원문 있음)'],
  // 586차: 고친 짝을 되살릴 표(사용자가 고른 CSV)를 읽지 못함
  ['src/app/compare-set.ts', 'toast([mixSpan(errorParts(e, true, true), undefined, true)]', 1, '보임 — 알림 상자(원문 있음)'],
  ['src/app/folder.ts', 'toast([mixSpan(errorParts(e, true, true))]', 1, '보임 — 알림 상자(원문 있음)'],
  ['src/app/edit-ui.ts', '고친 글을 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 615차 고치는 동안의 말(원문 있음)'],
  ['src/app/book-ui.ts', 'toast([mixSpan(errorParts(e))]', 1, '보임 — 618차 기계 파일 · 619차 기준 파일을 읽지 못한 알림 상자(원문 있음)'],
  ['src/app/place-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 624차 옮기고 돌리기 상자의 말(원문 있음)'],
  ['src/app/join-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 625차 합치기 상자의 말(원문 있음)'],
  ['src/app/join-ui.ts', '을(를) 더하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 625차 더한 프로그램을 읽지 못한 알림 상자'],
  ['src/app/join-turn-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 630차 선반 합치기 상자의 말(원문 있음)'],
  ['src/app/join-turn-ui.ts', '을(를) 더하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 630차 연 파일이나 더한 프로그램을 읽지 못한 알림 상자'],
  ['src/app/hole-ui.ts', '구멍을 모으지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 626차 구멍을 모으지 못한 알림 상자(원문 있음)'],
  ['src/app/hole-ui.ts', '을(를) 더하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 626차 더한 프로그램을 읽지 못한 알림 상자'],
  ['src/app/unfold-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 627차 펼치기 상자의 말(원문 있음)'],
  ['src/app/cost-ui.ts', 'toast([mixSpan(errorParts(e))]', 1, '보임 — 640차 비중과 단가 파일을 읽지 못한 알림 상자(원문 있음)'],
  ['src/app/swap-ui.ts', 'fail(new Error(workerFault(ev', 1, '넘김 — 640차 모양을 견주는 워커의 error 사건 → 거절 → 상자의 말(보임)'],
  ['src/app/swap-ui.ts', '공구를 바꿔 보지 못했습니다: ${errorParts(e)}', 1, '보임 — 640차 공구 바꿔 보기 상자의 말(원문 있음)'],
  ['src/app/swap-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 640차 공구 바꿔 보기 상자에서 지은 파일의 말(원문 있음)'],
  ['src/app/check-ui.ts', '셈하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 643차 돌리기 전 확인의 그 줄에 까닭(원문 있음)'],
  ['src/app/check-ui.ts', '깎아 보지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 643차 끝까지 깎아 보지 못한 알림 상자(원문 있음)'],
  ['src/app/check-ui.ts', '을(를) 더하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 643차 더한 프로그램을 읽지 못한 알림 상자(원문 있음)'],
  ['src/app/reach-ui.ts', 'gaps: [errorParts(error, false)] }', 1, '보임 — 643차 돌리기 전 확인의 이동 범위 줄에 까닭(원문 있음)'],
  ['src/app/rest-ui.ts', 'fail(new Error(workerFault(ev', 1, '넘김 — 641차 남은 살을 찾는 워커의 error 사건 → 거절 → 상자의 말(보임)'],
  ['src/app/craft-turn-ui.ts', '짓지 못했습니다: ${errorParts(e)}', 1, '보임 — 647차 선반의 가공 짓기 상자의 말(원문 있음)'],
  ['src/app/craft-draw-ui.ts', '파일을 읽지 못했습니다(${errorParts(e, false)})', 1, '보임 — 648차 도면을 읽지 못한 말(원문 있음)'],
  ['src/app/craft-draw-ui.ts', '선을 잇지 못했습니다: ${errorParts(e)}', 1, '보임 — 648차 도면의 선을 잇지 못한 말(원문 있음)'],
  ['src/app/craft-job-ui.ts', '파일을 읽지 못했습니다(${errorParts(e, false)})', 1, '보임 — 660차 일감을 읽지 못한 말(원문 있음)'],
  ['src/app/craft-sizes-ui.ts', '파일을 읽지 못했습니다(${errorParts(e, false)})', 1, '보임 — 660차 치수표의 CSV를 읽지 못한 말(원문 있음)'],
  ['src/app/craft-sizes-ui.ts', '짓지 못했습니다: ${errorParts(e)}', 1, '보임 — 660차 규격마다 짓다 난 오류(원문 있음)'],
  ['src/app/craft-solid-ui.ts', 'wait?.fail(new Error(e.message ||', 1, '넘김 — 661차 3D 모형 워커의 error 사건 → 거절 → 상자의 말(보임)'],
  ['src/app/craft-solid-ui.ts', '파일을 읽지 못했습니다(${errorParts(e, false)})', 1, '보임 — 661차 3D 모형을 읽지 못한 말(원문 있음)'],
  ['src/app/craft-ui.ts', '짓지 못했습니다: ${errorParts(e)}', 1, '보임 — 646차 가공 짓기 상자의 말(원문 있음)'],
  ['src/app/rest-ui.ts', '남은 살을 찾지 못했습니다: ${errorParts(e)}', 1, '보임 — 641차 남은 살 깎기 상자의 말(원문 있음)'],
  ['src/app/feeds-ui.ts', '무는 양을 재지 못했습니다: ${errorParts(e)}', 1, '보임 — 632차 이송 고치기 상자의 말(원문 있음)'],
  ['src/app/feeds-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 632차 이송 고치기 상자의 말(원문 있음)'],
  ['src/app/power-ui.ts', '무는 양을 재지 못했습니다: ${errorParts(e)}', 1, '보임 — 634차 깎는 힘과 동력 상자의 말(원문 있음)'],
  ['src/app/power-ui.ts', '앞 판을 재지 못했습니다: ${errorParts(e)}', 1, '보임 — 634차 깎는 힘과 동력 상자의 말(원문 있음)'],
  ['src/app/finish-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 637차 거칠기 상자에서 지은 파일의 말(원문 있음)'],
  ['src/app/finish-ui.ts', '거칠기를 셈하지 못했습니다: ${errorParts(e)}', 1, '보임 — 637차 거칠기 상자의 말(원문 있음)'],
  ['src/app/gauge-ui.ts', '잴 수 있는 면을 찾지 못했습니다: ${errorParts(e)}', 1, '보임 — 636차 첫 제품 상자의 말(원문 있음)'],
  ['src/app/tour-ui.ts', '파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 635차 빈 이동 줄이기 상자의 말(원문 있음)'],
  ['src/app/number-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 626차 줄 번호 상자의 말(원문 있음)'],
  ['src/app/kit-ui.ts', '필요한 길이를 재지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 623차 필요한 길이를 재지 못한 알림 상자(원문 있음)'],
  ['src/app/kit-ui.ts', '을(를) 더하지 못했습니다: ${errorParts(e, false)}', 1, '보임 — 623차 더한 프로그램을 읽지 못한 알림 상자(원문 있음)'],
  ['src/app/reach-ui.ts', 'mixSpan(errorParts(error, false))', 2, '보임 — 618차 기계의 이동 범위를 셈하지 못한 말, 619차 작업 시트의 같은 말(원문 있음)'],
  ['src/app/restart-ui.ts', '지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}', 1, '보임 — 616차 다시 시작 상자의 말(원문 있음)'],
  ['src/app/edit-ui.ts', '처음 파일과 견주지 못했습니다: ${errorParts(e)}', 1, '보임 — 615차 저장 상자의 말(원문 있음)'],
  ['src/app/compare-ui.ts', '${fileText(this.title)}: ${errorParts(e, true, true)}', 1, '보임 — 견주기 탭 상태 글·알림 상자(원문 있음)'],
  // 592차: 목표 모양과 견줄 때 아래에서 깎는 프로그램을 읽지 못함
  ['src/app/target-ui.ts', '${fileText(s.title)}: ${errorParts(e, true, true)}', 1, '보임 — 「아래에서 깎는 프로그램」 묶음의 줄(원문 있음)'],
  // 597차: 이 문서를 나눈 토막을 담을 메모리가 모자람
  ['src/app/target-ui.ts', '[s.doc, s.error] = [null, errorParts(e, true, true)]', 1, '보임 — 그 물림의 묶음의 줄(원문 있음)'],
  // 588차: 여러 짝을 한꺼번에 인쇄·저장하지 못함(알림 상자)·짝 하나를 싣지 못함(첫 쪽과 CSV의 결과 칸)
  ['src/app/compare-set.ts', 'const why = errorParts(e, true, true);', 1, '보임 — 알림 상자(원문 있음)'],
  ['src/app/set-sheet.ts', 'why ??= errorParts(e, true, true);', 1, '보임 — 첫 쪽·CSV의 결과 칸(원문 있음)'],
  ['src/app/set-sheet.ts', 'why = errorParts(e, true, true);', 1, '보임 — 첫 쪽·CSV의 결과 칸(원문 있음)'],
  // 589차: 짝이 없는 파일을 읽지 못함(1 → 2)
  ['src/app/compare-set.ts', 'r.text = errorParts(e, true, true)', 2, '보임 — 판·프로그램 여러 개 견주기의 「견주지 못한 파일」·「짝이 없는 파일」 줄(원문 있음)'],
  // 590차: 깎은 모양을 견주지 못함(묶음의 상태 글 — rawParts로 날 글은 lang="en")
  ['src/app/shape-ui.ts', 'this.fail(workerFault(ev', 1, '넘김 — 깎은 모양 워커 error 사건 → fail(보임)'],
  ['src/app/shape-ui.ts', '${errorText(e, false)}', 1, '보임 — 「깎은 모양을 견주지 못했습니다: {0}」 상태 글(원문 + 까닭)'],
];

function rawSites(): { file: string; line: string }[] {
  const out: { file: string; line: string }[] = [];
  for (const n of readdirSync(join(ROOT, 'src/app')).filter((x) => x.endsWith('.ts')).sort())
    for (const line of read(`src/app/${n}`).split('\n')) if (!COMMENT.test(line) && RAW_SITE.test(line)) out.push({ file: `src/app/${n}`, line: line.trim() });
  return out;
}

// ───────────────────────── (나)(마) 보이는 오류 칸 판정 ─────────────────────────

const OK = '원문 O · 날 글 lang=en · lang 밖 영어 0';
/** 앱 글(원문) 글자: 한글·한자·가나 */
const APP_LETTER = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function textNodes(el: Element): Text[] {
  const out: Text[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n as Text);
  return out;
}
/**
 * 오류 칸 하나: 원문(파일 이름·날 글 밖 앱 글에 앱 글자)이 있는지, 날 글(조각 raw가 든 글 마디)의 언어(가장 가까운 lang — 없으면 html lang),
 * lang 밖(파일 이름 translate="no"·lang 마디 밖) 앱 글에 남은 영어 낱말(라틴 글자 넷 넘게) 수
 */
function judge(el: Element | null | undefined, raw: string): { row: string; text: string } {
  if (!el) return { row: '(칸 없음)', text: '' };
  const nodes = textNodes(el);
  const rawNode = nodes.find((n) => n.nodeValue?.includes(raw));
  const rawLang = rawNode ? (rawNode.parentElement?.closest('[lang]')?.getAttribute('lang') ?? '-') : '(날 글 없음)';
  const app = nodes
    .filter((n) => !n.parentElement?.closest('[translate="no"]') && n.parentElement?.closest('[lang]') === document.documentElement)
    .map((n) => n.nodeValue ?? '')
    .join('');
  const english = app.match(/[A-Za-z]{4,}/g) ?? [];
  return { row: `원문 ${APP_LETTER.test(app) ? 'O' : 'X'} · 날 글 lang=${rawLang} · lang 밖 영어 ${english.length}`, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() };
}

/** 보이는 오류 칸 표(한국어는 글까지) — 고치기 전에는 날 글이 화면 언어 글 마디 안(lang=ko·ja)이고 E1·E3은 원문 없이 「이름: 날 글」 */
const TABLE: Record<string, string> = {
  'E1 시작 화면 오류 칸 · 해석 워커 error(날 글만)': `${OK} · 「e1.nc: 파일을 읽지 못했습니다(Uncaught TypeError: Cannot read properties of undefined (reading 'x')).」`,
  'E2 시작 화면 오류 칸 · 파일 읽기 거절(NotReadableError)': OK,
  // 345차: Chrome 몸 끊김 「network error」는 errorText가 망 끊김 원문으로(날 글 없음 — 전에는 「e3.nc: 파일을 읽지 못했습니다(network error).」 lang=en)
  'E3 시작 화면 오류 칸 · 주소 받기 거절(fetch)': '원문 O · 날 글 lang=(날 글 없음) · lang 밖 영어 0 · 「e3.nc: 파일을 받지 못했습니다(네트워크 오류).」',
  'E4 시작 화면 오류 칸 · 3D 보기 만들기 실패(코어 셰이더 기록)': `${OK} · 「e4.nc: 3D 보기를 만들지 못했습니다: 3D 셰이더 컴파일 실패: ERROR: 0:1: 'x' : syntax error」`,
  'E4 · ja': OK,
  'E5 알림 상자 · 그림 저장 거절': `${OK} · 「그림을 저장하지 못했습니다: Failed to execute 'toBlob' on 'HTMLCanvasElement': Tainted canvases may not be exported.」`,
  'E6 알림 상자 · 다시 읽기 해석 워커 error': `${OK} · 「ok.nc: 다시 읽지 못했습니다 — Uncaught TypeError: x is not iterable」`,
  'E7 알림 상자 · 워커 앞머리 + 앱 글': `${OK} · 「e7.nc: Uncaught Error: 해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)」`,
  'E8 알림 상자 · 깎기 워커 error(패널 닫힘)': `${OK} · 「시뮬레이션을 계산하지 못했습니다: Uncaught TypeError: m.at is not a function」`,
  'E9 깎기 탭 상태 줄 · 깎기 워커 error': `${OK} · 「시뮬레이션을 계산하지 못했습니다: Uncaught TypeError: m.at is not a function」`,
  'E5 · ja': OK,
  'E6 · ja': OK,
  'E7 · ja': OK,
  'E8 · ja': OK,
  'E9 · ja': OK,
};
/** E2 글 앞(날 글 꼴은 DOMException 구현마다 — 이름이 붙을 수 있음) */
const E2_HEAD = 'e2.nc: 파일을 읽지 못했습니다(';

// ───────────────────────── (다)(라) 오류 원문 표본 ─────────────────────────

/** 기술 낱말(풀이 없이 쓰면 무엇을 하라는지 알기 어려운 것) */
const TERMS = ['워커', '메모리', '이진', '네트워크', 'XML', 'MPRX', '주소 인자', 'WebGL', 'HTTP'];
/** 다음 할 일(무엇을 하라는 말) */
const NEXT = /십시오|새로 고/;
/** [표본 → 기술 낱말·다음 할 일] — 판단 거리(표만) */
const TERM_TABLE = [
  'BINARY_MESSAGE: 이진 — 다음 할 일 X',
  'NOT_NC_MESSAGE: XML — 다음 할 일 O',
  'MPRX_MESSAGE: XML·MPRX — 다음 할 일 O',
  'OTHER_XML_MESSAGE: XML — 다음 할 일 X',
  'workerFault(받지 못함): 워커 — 다음 할 일 O',
  'errorText(메모리·읽기): 메모리 — 다음 할 일 O',
  'errorText(메모리): 메모리 — 다음 할 일 X',
  'errorText(네트워크): 네트워크 — 다음 할 일 X',
];
/** 한 문장이 60자 넘는 표본(판단 거리 — 표만) */
const LONG_TABLE = ['NOT_NC_MESSAGE 2: 81자'];

function samples(): Record<string, string> {
  return {
    BINARY_MESSAGE,
    NOT_NC_MESSAGE,
    MPRX_MESSAGE,
    OTHER_XML_MESSAGE,
    // 유입 ④-1: 290차 OTHER_SITE(「다른 사이트의 파일은 열지 않습니다. 주소 인자 open에는 …」 — 주소 인자·다음 할 일 X)를 대신한 넘겨진 끝 주소 거절 글
    REDIRECT_REFUSED,
    'measureFailText(새 판)': measureFailText(true),
    'measureFailText(끊김)': measureFailText(false),
    'workerFault(받지 못함)': workerFault(new Event('error'), '-'),
    'errorText(메모리·읽기)': errorText(new RangeError('Array buffer allocation failed')),
    'errorText(메모리)': errorText(new RangeError('Array buffer allocation failed'), false),
    'errorText(네트워크)': errorText(new TypeError('Failed to fetch')),
    'errorText(모름)': errorText(''),
    'shareErrorText(큼)': shareErrorText('too-big'),
    shareErrorText: shareErrorText('x'),
  };
}

/** 쓰인 원문 틀(사전 넷에 한글 없는 값) */
const KEYS = [
  '{0}: {1}',
  '{0}: 파일을 읽지 못했습니다({1}).',
  '{0}: 다시 읽지 못했습니다 — {1}',
  '3D 보기를 만들지 못했습니다: {0}',
  '3D 셰이더 컴파일 실패: {0}',
  '그림을 저장하지 못했습니다: {0}',
  '측정 도구를 열 수 없습니다: {0}',
  '시뮬레이션을 불러오지 못했습니다: {0}',
  '시뮬레이션을 계산하지 못했습니다: {0}',
  '해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)',
];

// ───────────────────────── (B) 시험 환경 맞춤 표 ─────────────────────────

/** 날짜·지역 글이 TZ·LANG에 따라 바뀌는 API(지역 시각·Intl 기본 시간대·기본 지역 정렬) */
const ENV = /formatRecentTime\(|toLocale(?:Date|Time)String\(|toLocaleString\(\)|new Intl\.DateTimeFormat\(|\.localeCompare\(|\.get(?:Hours|Minutes|Seconds|Date|Day|Month|FullYear|TimezoneOffset)\(\)/;
/** [파일, 줄 수, 판정] — 새 자리는 판정과 함께(날짜 글을 단언하는 새 시험은 TZ·지역을 고정하거나 같은 시간대로 지은 값과 견준다) */
const ENV_TESTS: (readonly [string, number, string])[] = [
  ['tests/app/page-translate263.test.ts', 2, '지킴 — 같은 시각을 두 언어(en·vi)로 셈해 다름만 봄(시간대 같은 쪽)'],
  ['tests/app/recent.test.ts', 4, '지킴 — 견줄 시각을 지역 시각 만들기(new Date(연, 월, …))로 지어 같은 시간대로 셈'],
  ['tests/app/time-jump250.test.ts', 2, '지킴 — REAL을 지역 시각으로 짓고 기대도 formatRecentTime으로 셈'],
  ['tests/app/undo303.test.ts', 1, '지킴 — id(소문자 ASCII) 정렬을 견줄 두 쪽에 같이'],
];
const ENV_SRC: (readonly [string, number, string])[] = [
  ['src/app/app.ts', 1, '셈 밖(맞는 동작) — 최근 문서 줄 시각 글(사용자 시간대·화면 언어 꼴)'],
  ['src/app/check-ui.ts', 1, '셈 밖(맞는 동작) — 돌리기 전 확인의 종이에 적는 본 때(사용자의 시간대 · 화면 언어의 꼴, 643차)'],
  ['src/app/cost-ui.ts', 1, '셈 밖(맞는 동작) — 견적서의 날짜(사용자의 시간대 · 화면 언어의 꼴, 639차)'],
  ['src/app/queue-ui.ts', 1, '셈 밖(맞는 동작) — 「비는 날」의 처음 값인 오늘(사용자의 시간대. 날짜 글은 늘 연-월-일, 638차)'],
  // 334차: 같은 시각 이름 정렬(recent.ts sortRecent·서비스 워커 한도)은 언어를 준 Intl.Collator로 바꿔 환경 기본 지역을 읽지 않는다(셈에서 빠짐 — sort334)
  ['src/app/recent.ts', 5, '셈 밖(맞는 동작) — formatRecentTime(지역 시각·Intl 기본 시간대)'],
  ['src/zip.ts', 2, '셈 밖(맞는 동작) — zip에 적는 파일의 시각(zip은 지역 시각을 적는 꼴, 627차)'],
];

function envHits(dirs: string[]): [string, number][] {
  const out: [string, number][] = [];
  for (const dir of dirs)
    for (const rel of (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).sort()) {
      const p = `${dir}/${rel.split('\\').join('/')}`;
      if (!/\.(?:ts|mjs|js)$/.test(p) || p === SELF) continue;
      const n = read(p)
        .split('\n')
        .filter((l) => !COMMENT.test(l) && ENV.test(l)).length;
      if (n) out.push([p, n]);
    }
  return out;
}

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름) ─────────────────────────

interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const parseWorker = (): FakeWorker => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse').at(-1)!;
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
/** 해석 워커처럼 받은 마지막 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker): void {
  const req = w.posted.at(-1)!;
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
/** 워커 error 사건(워커 안에서 던진 글 — 브라우저가 「Uncaught …: 」 앞머리를 붙인다) */
const crash = (message: string): ErrorEvent => new ErrorEvent('error', { message, cancelable: true });

// ───────────────────────── DOM 도우미 ─────────────────────────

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
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번) */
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
const settle = async (): Promise<void> => {
  runFrames();
  await quiet();
  runFrames();
};
const bytes = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30', ''].join('\n');
/** 그 날 글 조각이 든 오류 알림 상자의 글 칸(알림의 첫 자식 — mixSpan) */
const toastWith = (raw: string): Element | null | undefined => [...document.querySelectorAll('.toast.error')].find((t) => t.textContent?.includes(raw))?.firstElementChild;

let dispose: (() => void) | undefined;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  fake.FakeViewer.ctorFail = null;
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  frames.clear();
  fake.FakeViewer.ctorFail = null;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  FakeWorker.made = [];
  vi.unstubAllGlobals();
});

describe('325차 (A) 날 오류 글 — 글 자리 표·보이는 오류 칸', () => {
  it('(가) src/app에서 오류 값을 잇는 줄이 표와 같다(새 자리는 판정과 함께 표에 — 보이는 자리는 errorParts·rawParts로)', () => {
    const found = rawSites();
    const stray = found.filter((s) => !RAW_SITES.some(([f, snip]) => f === s.file && s.line.includes(snip)));
    const off = RAW_SITES.map(([f, snip, n]) => [f, snip, found.filter((s) => s.file === f && s.line.includes(snip)).length, n] as const).filter(([, , got, n]) => got !== n);
    expect([stray.map((s) => `${s.file}: ${s.line}`), off]).toEqual([[], []]);
    // 473차: 32 → 33(app.ts unreadWhy — 「읽지 않은 파일」 알림의 읽기 실패 까닭 한 줄, 원문 있음)
    // 유입 ④-2: 33 → 34(share-file.ts 공유용 HTML 저장 실패 — 원문 있음)
    // 574차: 34 → 35(export-data.ts 표 CSV·STL 저장 실패 — 원문 있음)
    // 575차: 35 → 36(compare-ui.ts 견줄 파일을 읽지 못함 — 원문 있음)
    // 578차: 36 → 37(compare-panel.ts 여러 장 가운데 견주지 못한 파일 — 원문 있음)
    // 583차: 37 → 39(compare-set.ts 짝짓기 실패·folder.ts 놓은 폴더를 열지 못함 — 원문 있음)
    // 586차: 39 → 40(compare-set.ts 고친 짝을 되살릴 표를 읽지 못함 — 원문 있음)
    // 588차: 40 → 43(compare-set.ts 한꺼번에 인쇄·저장하지 못함·set-sheet.ts 짝 하나를 싣지 못함 둘 — 원문 있음)
    // 589차: 43 → 44(compare-set.ts 짝이 없는 파일을 읽지 못함 — 원문 있음)
    // 590차: 44 → 46(shape-ui.ts 깎은 모양을 견주지 못함 — 워커 사건과 상태 글, 원문 있음)
    // 592차: 46 → 47(target-ui.ts 아래에서 깎는 프로그램을 읽지 못함 — 원문 있음)
    // 597차: 47 → 48(target-ui.ts 문서를 나누지 못함 — 원문 있음) · 607차: 48 → 50(깎는 양 재기 — 콘솔만)
    // 627차: 73 → 74(펼치기 상자 — 지은 파일을 다시 읽지 못함, 원문 있음)
    // 614차: 55 → 59(닿은 줄 저장 · 한 번 따로 보는 셈 둘 · 선반 워커 — 원문 있음)
    // 613차: 50 → 55(fixture-ui.ts 고정구를 보지 못함 · 파일을 읽지 못함 넷, sim.ts 워커 사건 하나 — 원문 있음)
    // 640차: 84 → 88(공구 바꿔 보기 — 워커 사건 · 깎아 보지 못함 · 다시 읽지 못함, 비중과 단가 파일 — 원문 있음)
    // 637차: 82 → 84(거칠기 상자 — 셈하지 못함 · 다시 읽지 못함, 원문 있음)
    // 632차: 76 → 78(이송 고치기 상자 — 재지 못함 · 다시 읽지 못함, 원문 있음)
    // 646차: 94 → 95(가공 짓기 상자의 말). 647차: 95 → 96(선반의 상자). 648차: 96 → 98(도면을 읽지 못함 · 선을 잇지 못함). 660차: 98 → 101(일감과 CSV를 읽지 못함 · 규격을 짓지 못함)
    // 643차: 90 → 94(돌리기 전 확인 — 줄의 까닭 둘 · 깎아 보지 못함 · 더하지 못함, 원문 있음)
    // 661차: 101 → 103(3D 모형 — 워커 사건 · 읽지 못함, 원문 있음)
    // 641차: 88 → 90(남은 살 깎기 — 워커 사건 · 찾지 못함, 원문 있음)
    expect([found.length, RAW_SITES.reduce((n, r) => n + r[2], 0)]).toEqual([103, 103]);
  });

  it('(나)(마) 실제 앱: 실패마다 보이는 오류 칸에 원문이 있고 날 글은 lang="en" 마디 — 한국어·일본어 화면(어긴 것 전체를 메시지로)', async () => {
    const t0 = Date.now();
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    dispose = await installLocalization(root);
    const api = window.opencadApp!;
    const got: Record<string, string> = {};
    const texts: Record<string, string> = {};
    const startError = (): Element | null => root.querySelector('.start-error:not([hidden])');
    const note = (id: string, el: Element | null | undefined, raw: string, withText: boolean): void => {
      const j = judge(el, raw);
      got[id] = withText ? `${j.row} · 「${j.text}」` : j.row;
      texts[id] = j.text;
    };
    const switchTo = async (l: string): Promise<void> => {
      document.querySelector<HTMLButtonElement>(`.language-list [data-language="${l}"]`)!.click();
      await until(() => document.documentElement.lang === l);
      await settle();
    };
    await settle();

    // E1 해석 워커 error(워커 안 날 글 — 문서 없음 → 시작 화면 오류 칸)
    const p1 = app.openBuffer('e1.nc', bytes(PROG));
    parseWorker().onerror!(crash("Uncaught TypeError: Cannot read properties of undefined (reading 'x')"));
    expect(await p1).toBe(false);
    note('E1 시작 화면 오류 칸 · 해석 워커 error(날 글만)', startError(), 'Cannot read properties', true);
    // E2 파일 읽기 거절(고른 뒤 파일이 바뀜·권한)
    const gone = new DOMException('The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.', 'NotReadableError');
    const file = { name: 'e2.nc', size: 10, arrayBuffer: () => Promise.reject(gone), slice: () => ({ arrayBuffer: () => Promise.reject(gone) }) } as unknown as File;
    expect(await app.openFile(file)).toBe(false);
    note('E2 시작 화면 오류 칸 · 파일 읽기 거절(NotReadableError)', startError(), 'could not be read', false);
    // E3 주소 받기 거절(받는 중 연결 끊김 — Chrome 「network error」: 345차부터 errorText가 망 끊김 원문으로)
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network error')));
    expect(await app.openUrl('e3.nc')).toBe(false);
    note('E3 시작 화면 오류 칸 · 주소 받기 거절(fetch)', startError(), 'network error', true);
    // E4 3D 보기 만들기 실패(코어가 던진 한국어 글 + 셰이더 기록 날 글)
    fake.FakeViewer.ctorFail = "3D 셰이더 컴파일 실패: ERROR: 0:1: 'x' : syntax error";
    const p4 = app.openBuffer('e4.nc', bytes(PROG));
    reply(parseWorker());
    expect(await p4).toBe(false);
    fake.FakeViewer.ctorFail = null;
    note('E4 시작 화면 오류 칸 · 3D 보기 만들기 실패(코어 셰이더 기록)', startError(), 'syntax error', true);
    // 일본어 화면: 시작 화면 오류 칸을 새 언어로 다시 그려도 날 글은 lang="en"
    await switchTo('ja');
    note('E4 · ja', startError(), 'syntax error', false);
    await switchTo('ko');

    // 문서를 연다(이 뒤 오류는 알림 상자)
    const p0 = app.openBuffer('ok.nc', bytes(PROG));
    reply(parseWorker());
    expect(await p0).toBe(true);
    app.togglePanel(false);
    await settle();
    // E5 그림 저장 거절
    await app.savePng();
    note('E5 알림 상자 · 그림 저장 거절', toastWith('Tainted canvases'), 'Tainted canvases', true);
    // E6 다시 읽기 중 해석 워커 error
    const p6 = app.reparse({ units: 'inch' });
    parseWorker().onerror!(crash('Uncaught TypeError: x is not iterable'));
    await p6;
    note('E6 알림 상자 · 다시 읽기 해석 워커 error', toastWith('x is not iterable'), 'x is not iterable', true);
    // E7 워커가 던진 앱 글에 브라우저가 붙인 앞머리(241차 — 앱은 앞머리를 떼지 않는다)
    const p7 = app.openBuffer('e7.nc', bytes(PROG));
    parseWorker().onerror!(crash('Uncaught Error: 해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'));
    expect(await p7).toBe(false);
    note('E7 알림 상자 · 워커 앞머리 + 앱 글', toastWith('해석 워커가'), 'Uncaught Error', true);
    // E8 깎기 워커 error(패널 닫힘 — 상태 줄이 보이지 않아 알림 상자)
    await app.setSim(true);
    await until(() => simWorkers().length > 0);
    simWorkers().at(-1)!.onerror!(crash('Uncaught TypeError: m.at is not a function'));
    await settle();
    note('E8 알림 상자 · 깎기 워커 error(패널 닫힘)', toastWith('m.at is not'), 'm.at is not', true);
    // E9 깎기 탭 상태 줄
    app.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!document.getElementById('sim-status'));
    note('E9 깎기 탭 상태 줄 · 깎기 워커 error', document.getElementById('sim-status'), 'm.at is not', true);
    // 일본어 화면: 알림 상자는 원문에서 다시 옮기고(relangToasts) 깎기 탭은 다시 그린다 — 날 글은 lang="en" 그대로
    await switchTo('ja');
    note('E5 · ja', toastWith('Tainted canvases'), 'Tainted canvases', false);
    note('E6 · ja', toastWith('x is not iterable'), 'x is not iterable', false);
    note('E7 · ja', toastWith('Uncaught Error'), 'Uncaught Error', false);
    note('E8 · ja', toastWith('m.at is not'), 'm.at is not', false);
    note('E9 · ja', document.getElementById('sim-status'), 'm.at is not', false);

    const bad = Object.entries(TABLE)
      .filter(([id, want]) => got[id] !== want)
      .map(([id, want]) => `${id}: ${got[id] ?? '(없음)'} — 기대 ${want}`);
    if (!texts['E2 시작 화면 오류 칸 · 파일 읽기 거절(NotReadableError)']?.startsWith(E2_HEAD)) bad.push(`E2 글 「${texts['E2 시작 화면 오류 칸 · 파일 읽기 거절(NotReadableError)']}」 — 기대 앞 「${E2_HEAD}」`);
    for (const id of Object.keys(TABLE)) if (id.endsWith(' · ja') && /[가-힣]/.test(texts[id] ?? '')) bad.push(`${id}: 일본어 화면에 한글 「${texts[id]}」`);
    console.info(`325차 날 오류 글: 칸 ${Object.keys(got).length} · 어긴 것 ${bad.length} · ${Date.now() - t0} ms`);
    expect(bad, `날 오류 글 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(마) 오류 칸이 쓰는 원문 틀이 네 언어 사전에 있고 한글이 없다', () => {
    const bad: string[] = [];
    for (const l of ['en', 'ja', 'zh-CN', 'de']) {
      const d = catalogs[l] as Record<string, string>;
      for (const k of KEYS) if (!d[k] || /[가-힣]/.test(d[k]!)) bad.push(`${l}: 「${k}」 → ${d[k] ?? '(없음)'}`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('(다)(라) 오류 원문 표본의 기술 낱말·다음 할 일과 60자 넘는 문장 — 판단 거리 표', () => {
    const terms: string[] = [];
    const long: string[] = [];
    for (const [k, v] of Object.entries(samples())) {
      const has = TERMS.filter((t) => v.includes(t));
      if (has.length) terms.push(`${k}: ${has.join('·')} — 다음 할 일 ${NEXT.test(v) ? 'O' : 'X'}`);
      v.split(/(?<=[.?!])\s+/).forEach((s, i) => {
        if (s.length > 60) long.push(`${k} ${i + 1}: ${s.length}자`);
      });
    }
    expect([terms, long]).toEqual([TERM_TABLE, LONG_TABLE]);
  });
});

describe('325차 (B) 시험 환경 맞춤 — TZ·LANG에 따라 바뀌는 날짜·지역 글', () => {
  it('날짜·지역 API를 쓰는 시험·소스 줄이 표와 같다 — 새 자리는 판정과 함께(날짜 글을 단언하는 새 시험은 TZ·지역을 고정하거나 같은 시간대로 견준다)', () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const locale = new Intl.Collator().resolvedOptions().locale;
    console.info(`325차 (B) 이 실행 환경: TZ ${tz} · Intl 기본 지역 ${locale} · navigator.language ${navigator.language}`);
    expect([envHits(['tests']), envHits(['src', 'tools'])]).toEqual([ENV_TESTS.map(([f, n]) => [f, n]), ENV_SRC.map(([f, n]) => [f, n])]);
  });
});
