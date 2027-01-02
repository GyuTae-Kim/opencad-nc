// @vitest-environment jsdom
/**
 * 234차(WCAG 3.3.2 이름표·안내 — Labels or Instructions): 사용자가 값을 넣는 칸마다 보이는 이름표나 안내가 있는지 본다(.runtime/r234/progress.md 표와 같은 번호).
 * - 기준(리드): (가) 칸 곁에 보이는 이름표(label·칸 앞 글·묶음 제목·표 머리) 또는 칸 안에 늘 보이는 단위·글 — 자리 글(placeholder)만이면 실패(치면 사라짐),
 *   aria-label만이고 화면에 글이 없으면 실패(돋보기 찾기 칸처럼 그림 뜻이 뚜렷한 흔한 꼴은 근거와 함께 통과), (나) 받는 꼴(숫자 범위·단위·형식)을 넣기 전에 알 수 있음
 *   (보이는 글·title·aria-describedby — 229차 오류 글은 넣은 뒤라 근거 아님), (다) 꼭 넣을 칸이면 그것이 보임(이 앱에는 없음 — required 0).
 * - 고친 것 둘(새 원문 0): 코드 찾기 칸 — `:줄 번호`·N 번호 꼴 안내가 자리 글뿐이라 치면 사라졌다 → 칸 title을 자리 글과 같은 글로(풍선 글·화면 읽기 설명 — 친 뒤에도 남음),
 *   깎기 탭 소재 범위 — 값이 문서 단위(mm·inch)인데 소재 묶음 어디에도 단위가 없었다 → 범위 줄 밑에 「단위」 줄(정보 탭 문서 묶음과 같은 원문).
 * - 새 칸 막기는 소스 글로: 지시문 grep 꼴(입력 칸 만드는 줄·contenteditable — 주석 줄까지, git grep과 같게)과 placeholder 줄은 모두 표(판정과 함께)에 들고 줄 수가 같아야 한다.
 *   label-in-name228 SITES와 겹치는 줄(aria-label을 다는 입력 칸 줄)은 같은 줄 조각을 쓴다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(229차 꼴 — 깎기는 켜지 않아 계산 없음).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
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

const ROOT = resolve(__dirname, '../..');
/** 코드 찾기 칸 자리 글(있는 원문 — 234차부터 칸 title도 같은 글) */
const FIND = '찾기 — T5 · G43 · N100 · :120(줄로 가기)';

// ───────────────────────── 소스 글: 입력 칸 자리·placeholder 자리 ─────────────────────────
/**
 * 지시문 grep 꼴 `h\('(input|select|textarea)'|createElement\('(input|select|textarea)'\)|contenteditable`(src 전체 .ts·.css, 주석 줄까지)의 줄:
 * [파일, 줄 조각, 줄 수, 판정(progress.md 표 1 #n — 통과: (가)(나)(다)를 지킴 · 고침: 234차에 고쳐 지킴 · 셈 밖: 값을 넣는 칸이 아님)].
 * 새 자리가 생기면 판정(보이는 이름표·받는 꼴 안내)과 함께 여기에
 */
const SITES: readonly (readonly [string, string, number, string])[] = [
  ['src/app/edit-ui.ts', "class: 'ce-input', type: 'text'", 1, '#20 통과 — 615차 프로그램의 줄을 고치는 칸(앞의 줄 번호가 보이는 이름표, 이름은 「N번 줄 고치기」. 하는 법은 칸 위의 줄에)'],
  ['src/app/panel-info.ts', "type: 'file', multiple, webkitdirectory: folder, hidden: true, 'aria-hidden': 'true'", 1, '#30 셈 밖 — 견줄 파일·폴더 고르기의 숨은 칸(575차, 여러 개 — 578차, 폴더 — 583차 — 「다른 프로그램과 견주기…」 단추가 이름, 쳐 넣는 칸이 아님. 목표 모양 STL은 하나 — 591차)'],
  ['src/app/app.ts', "type: 'file', multiple: true, hidden: true", 1, '#1 셈 밖 — 숨은 파일 고르기(열기 버튼·시작 화면 열기 칸이 이름)'],
  ['src/app/craft-draw-ui.ts', "type: 'file', hidden: true, 'aria-hidden': 'true'", 1, '#30 셈 밖 — 648차 도면을 고르는 숨은 칸(단추가 이름)'],
  ['src/app/craft-job-ui.ts', "type: 'file', hidden: true, 'aria-hidden': 'true'", 1, '#30 셈 밖 — 660차 일감과 치수표의 CSV를 고르는 숨은 칸(단추가 이름)'],
  ['src/app/craft-sizes-ui.ts', "h('select', { class: 'select', 'aria-label': '규격마다 달라질 칸' }", 1, '#13 통과 — 660차 앞에 보이는 글 「규격마다 달라질 칸」(formOf field)'],
  ['src/app/craft-sizes-ui.ts', "h('input', { type: 'text', class: 'num-input', 'aria-label': label", 1, '#13 통과 — 660차 치수표의 칸(보이는 이름은 열의 머리와 줄의 이름, 받는 꼴은 표 위의 글)'],
  ['src/app/craft-holes-ui.ts', "const nos = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 2000", 1, '#24 통과 — 653차 묶음의 구멍의 번호(칸 앞의 보이는 글 「번호」를 담음)'],
  ['src/app/craft-section-ui.ts', "const el = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 2000", 1, '#24 통과 — 650차 단면으로 읽을 선의 번호(칸 앞의 보이는 글과 같음)'],
  ['src/app/craft-ui.ts', "const el = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 2000", 1, '#24 통과 — 648차 윤곽 · 섬 · 구멍의 번호(칸 앞의 보이는 글과 같음)'],
  ['src/app/craft-slot-ui.ts', "maxlength: 2000, 'aria-label': label, value: this.host", 1, '#24 통과 — 658차 홈의 가운데 줄이 될 선의 번호, 659차부터 고리 홈의 닫힌 선도(칸 앞의 보이는 글과 같음)'],
  ['src/app/craft-ui.ts', "const tabs = h('input', { type: 'text'", 1, '#24 통과 — 648차 붙임살의 자리(칸 앞의 보이는 글에 단위까지)'],
  ['src/app/fixture-ui.ts', "type: 'file', hidden: true, 'aria-hidden': 'true'", 1, '#30 셈 밖 — 613차 고정구 파일을 고르는 숨은 칸(「파일에서 더하기…」 단추가 이름)'],
  ['src/app/app.ts', "'aria-label': '단면 위치'", 1, '#2 통과 — 단면 위치 밀대(곁 값 글 「X = 12.5 mm」·연 버튼 「단면」)'],
  ['src/app/app.ts', "'aria-label': '재생 속도'", 1, '#3 통과 — 재생 띠 속도(배속 글 「×1」 흔한 꼴·풍선 글)'],
  ['src/app/app.ts', "'aria-label': '재생 위치'", 1, '#4 통과 — 재생 띠 막대(곁 시간 글 「0:12 / 1:30」)'],
  ['src/app/i18n.ts', "const SKIP = '", 1, '#5 셈 밖 — 번역층 선택자 글'],
  ['src/app/i18n.ts', "const ATTR_SELF = '", 1, '#6 셈 밖 — 번역층 선택자 글'],
  ['src/app/keys.ts', '/** 글을 넣는 곳(input·textarea·select·contenteditable)에 초점 */', 1, '#7 셈 밖 — 주석'],
  ['src/app/panel-info.ts', "h('input', { type: 'checkbox' })", 3, '#8·#14 통과 — 묶음 눈·설정 상자·회전축 도는 쪽(579차)(감싼 label 이름)'],
  ['src/app/panel-info.ts', "'aria-label': '5축 기계 구조'", 1, '#31 통과 — 설정 줄 이름(label.prop-row, 579차)'],
  ['src/app/panel-info.ts', "'aria-label': '주 프로그램'", 1, '#9 통과 — 설정 줄 이름(label.prop-row)'],
  ['src/app/panel-info.ts', "type: 'checkbox', title: hint })", 1, '#10 통과 — 보기 선택 상자(감싼 label 이름)'],
  ['src/app/panel-info.ts', "type: 'checkbox', title: tip })", 1, '#10 통과 — 607차 작업 시트에 깎는 양과 닿은 줄도 싣기 상자(감싼 label 이름)'],
  ['src/app/panel-info.ts', "'aria-label': 'G-code 형식'", 1, '#11 통과 — 설정 줄 이름'],
  ['src/app/panel-info.ts', "'aria-label': '기본 단위'", 1, '#12 통과 — 설정 줄 이름'],
  ['src/app/panel-info.ts', "class: 'num-input', 'aria-label': label, placeholder", 1, '#13 통과 — 기계·읽기 설정 숫자 칸(줄 이름의 단위·풍선 글·손가락 줄)'],
  ['src/app/panel-info.ts', "노즈 R(mm)`, placeholder: 'R'", 1, '#15 통과 — 선반 노즈 R(줄 이름의 단위·묶음 안내 줄)'],
  ['src/app/panel-info.ts', '공구 방향`', 1, '#16 통과 — 선반 공구 방향(줄 이름·안내 줄 1~9)'],
  ['src/app/panel-info.ts', "'aria-label': '선반 G 코드 체계'", 1, '#17 통과 — 설정 줄 이름'],
  ['src/app/panel-late.ts', "'aria-label': '재생 속도'", 1, '#18 통과 — 패널 재생 속도(#3과 같은 꼴)'],
  ['src/app/panel-late.ts', "'aria-label': '재생 위치'", 1, '#19 통과 — 패널 재생 막대(곁 시간 글)'],
  ['src/app/panel-late.ts', "placeholder: '찾기 — T5", 1, '#20 고침 — 코드 찾기 칸(돋보기 꼴 이름표, `:줄 번호` 안내를 칸 title로)'],
  // 584차: 짝 고치기 — 바꾸기 전 파일·바뀐 뒤 파일·지은 짝(감싼 label의 보이는 이름, 고를 것은 파일 이름)
  ['src/app/compare-set.ts', "'aria-label': label });", 1, '#24 통과 — 584차 짝 고치기 고르기 셋(보이는 줄 이름)'],
  // 588차: 한꺼번에 인쇄·저장
  ['src/app/compare-set.ts', "'aria-label': label }, ...of.map(", 1, '#24 통과 — 588차 담을 짝·작업 시트 고르기 둘(보이는 줄 이름)'],
  ['src/app/compare-set.ts', "const cb = h('input', { type: 'checkbox' });", 1, '#10 통과 — 588차 담을 짝 고르기 상자(감싼 label 이름 = 짝 이름과 결과)'],
  ['src/app/compare-set.ts', "const withCut = h('input', { type: 'checkbox' });", 1, '#10 통과 — 633차 깎는 양도 싣는 상자(감싼 label 이름, 무엇을 하는지는 바로 밑의 안내)'],
  // 618차: 기계의 이동 범위
  ['src/app/book-ui.ts', "const pick = h('select', { class: 'select', 'aria-label': k.word }", 1, '#24 통과 — 618차 기계 · 619차 기준 고르기(보이는 줄 이름)'],
  ['src/app/book-ui.ts', "const name = h('input', { type: 'text'", 1, '#24 통과 — 618차 기계 · 619차 기준의 이름(보이는 줄 이름)'],
  ['src/app/book-ui.ts', "h('input', { type: 'file', hidden: true, 'aria-hidden': 'true'", 1, '#30 셈 밖 — 619차 기계 · 기준 파일 고르기의 숨은 칸'],
  ['src/app/port-ui.ts', "const pick = h('select', { class: 'select' }, ...this.others", 1, '#24 통과 — 620차 받는 컨트롤러(감싼 label 이름)'],
  ['src/app/port-ui.ts', "const s = h('select', { class: 'select' }, k === 'radius'", 1, '#24 통과 — 620차 받는 기계의 설정(감싼 label 이름, 고르기 전은 모름)'],
  ['src/app/place-ui.ts', "const el = h('input', { type: 'number', step: whole ? 1 : 'any'", 1, '#5 통과 — 624차 옮기는 양 · 각 · 벌 수 · 간격(보이는 줄 이름과 칸 앞의 글)'],
  ['src/app/join-ui.ts', "const el = h('input', { type: 'number', step: 'any', inputmode: 'decimal'", 1, '#5 통과 — 625차 더한 프로그램의 자리와 각(보이는 프로그램 이름과 칸 앞의 글)'],
  ['src/app/join-ui.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, '#24 통과 — 625차 작업 좌표계 · 같은 공구 · 깎는 차례(보이는 줄 이름)'],
  ['src/app/join-turn-ui.ts', "const el = h('input', { type: 'number', step: whole ? 1 : 'any'", 1, '#5 통과 — 630차 선반 합치기의 개수 · 거리 · 봉 · 여유 · 날의 폭(보이는 줄 이름과 칸 앞의 글)'],
  ['src/app/join-turn-ui.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, '#24 통과 — 630차 놓는 법 · 작업 좌표계 · 같은 공구 · 깎는 차례(보이는 줄 이름)'],
  ['src/app/hole-ui.ts', "const el = h('input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'num-input', 'aria-label': label, placeholder: holder }", 1, '#5 통과 — 626차 구멍 점검의 값(보이는 줄 이름에 단위까지)'],
  ['src/app/hole-ui.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, '#24 통과 — 626차 공구의 갈래(보이는 공구 이름)'],
  ['src/app/hole-ui.ts', "const when = h('select', { class: 'select', 'aria-label': x.name }", 1, '#24 통과 — 626차 더한 프로그램을 돌리는 차례(보이는 파일 이름)'],
  ['src/app/hole-ui.ts', "const paper = h('input', { type: 'checkbox' });", 1, '#10 통과 — 626차 점검을 작업 시트에도 싣는 상자(감싼 label 이름)'],
  ['src/app/unfold-ui.ts', "const el = h('input', { type: 'checkbox' });", 1, '#10 통과 — 627차 펼칠 것의 상자(감싼 label 이름)'],
  ['src/app/unfold-ui.ts', "const cb = h('input', { type: 'checkbox' });", 1, '#10 통과 — 627차 M 코드가 위치와 상태를 바꾸지 않는지 상자(감싼 label 이름)'],
  ['src/app/unfold-ui.ts', "const el = h('input', { type: 'number', step: whole ? 1 : 'any'", 1, '#5 통과 — 627차 원호의 폭과 나누는 한도(칸 앞의 보이는 글)'],
  ['src/app/unfold-ui.ts', "const by = h('select', { class: 'select', 'aria-label': '나누기' }", 1, '#24 통과 — 627차 나누기(보이는 줄 이름과 같은 글)'],
  ['src/app/unfold-ui.ts', "'aria-label': `날의 폭 ${name}`", 1, '#5 통과 — 632차 CYCLE93의 날의 폭(칸 앞의 보이는 글과 줄 이름)'],
  ['src/app/feeds-ui.ts', "const el = h('input', { type: 'number', step: 'any'", 1, '#5 통과 — 632차 F의 한도와 바꾸는 법(칸 앞의 보이는 글)'],
  ['src/app/feeds-ui.ts', "const el = h('input', { type: 'checkbox' });", 1, '#10 통과 — 632차 F를 올리는 법(감싼 label 이름)'],
  ['src/app/feeds-ui.ts', "const base = h('select', { class: 'select', 'aria-label': '견주는 기준' }", 1, '#24 통과 — 632차 기준(보이는 줄 이름과 같은 글)'],
  ['src/app/power-ui.ts', "const el = h('input', { type: 'number', step: 'any'", 1, '#5 통과 — 634차 재료 · 주축 · 공구가 견딜 힘(칸 앞의 보이는 글에 단위까지)'],
  ['src/app/power-ui.ts', "const table = h('textarea', { class: 'num-input pw-table'", 1, '#24 통과 — 634차 회전수마다의 토크(보이는 줄 이름과 밑의 안내 글의 보기)'],
  ['src/app/power-ui.ts', "const unit = h('select', { class: 'select', 'aria-label': '단위' }", 1, '#24 통과 — 634차 단위(보이는 줄 이름과 같은 글)'],
  ['src/app/power-ui.ts', "h('input', { type: 'file', hidden: true, 'aria-hidden': 'true'", 1, '#30 셈 밖 — 634차 앞 판의 파일 고르기의 숨은 칸'],
  ['src/app/form-rows.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, '#24 통과 — 638차 걸 차례의 고르기(앞의 보이는 줄 이름과 같은 이름)'],
  ['src/app/form-rows.ts', "const el = h('input', { type: 'text'", 1, '#24 통과 — 639차 이름을 적는 칸(앞의 보이는 글이 이름에 듦)'],
  ['src/app/cost-ui.ts', "const counts = h('input', { type: 'text'", 1, '#24 통과 — 639차 견적을 낼 개수들(앞의 보이는 줄 이름이 이름에 듦)'],
  ['src/app/form-rows.ts', "const el = h('input', { type: 'number', step: whole", 1, '#24 통과 — 638차 걸 차례의 수 칸(앞의 보이는 글, 이름은 몇 번째 것인지까지)'],
  ['src/app/form-rows.ts', "const el = h('input', { type: 'date'", 1, '#24 통과 — 638차 약속한 날 · 비는 날(앞의 보이는 글이 이름에 듦)'],
  ['src/app/form-rows.ts', "const el = h('input', { type: 'checkbox' })", 1, '#24 통과 — 638차 켜고 끄기(감싼 보이는 글이 이름)'],
  ['src/app/queue-ui.ts', "const name = h('input', { type: 'text'", 1, '#24 통과 — 638차 기계의 이름(앞의 보이는 「이름」이 이름에 듦)'],
  ['src/app/finish-ui.ts', "const what = h('select', { class: 'select', 'aria-label': '거칠기의 종류' }", 1, '#24 통과 — 637차 Rz · Ra 고르기(앞의 보이는 줄 이름 「도면의 거칠기」, 고른 글이 값)'],
  ['src/app/finish-ui.ts', "const value = h('input', { type: 'number', step: 'any'", 1, '#24 통과 — 637차 도면의 거칠기(앞의 보이는 글이 이름에 들고, 단위가 뒤에 보임)'],
  ['src/app/finish-ui.ts', "const paper = h('input', { type: 'checkbox' })", 1, '#24 통과 — 637차 시트에도 싣기(감싼 보이는 글이 이름)'],
  ['src/app/gauge-ui.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, '#24 통과 — 636차 넣는 법과 적힌 길(보이는 줄 이름과 같은 글이 이름)'],
  ['src/app/gauge-ui.ts', "const where = h('select', { class: 'select', 'aria-label': `잰 곳 ", 1, '#24 통과 — 636차 잰 곳(고르기 전의 글이 「잰 곳을 고르십시오」)'],
  ['src/app/gauge-ui.ts', "const input = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': label", 1, '#24 통과 — 636차 도면 치수 · 공차 · 잰 값(앞의 보이는 글이 이름에 듦)'],
  ['src/app/gauge-ui.ts', "const name = h('input', { type: 'text', class: 'num-input ga-name'", 1, '#24 통과 — 636차 치수의 이름(앞의 보이는 글 「이름」이 이름에 듦)'],
  ['src/app/check-ui.ts', "const paper = h('input', { type: 'checkbox' })", 1, '#24 통과 — 643차 확인을 작업 시트에도 싣기(보이는 글이 이름, 켜고 끄기뿐)'],
  ['src/app/check-ui.ts', "const cb = h('input', { type: 'checkbox' })", 1, '#24 통과 — 643차 사람이 확인한 것의 표시(물음이 이름, 켜고 끄기뿐)'],
  ['src/app/buy-ui.ts', "const paste = h('textarea', { class: 'num-input pw-table by-paste'", 1, '#24 통과 — 642차 붙여 넣는 소재 표(보이는 줄 이름 「붙여 넣을 표」, 적는 차례와 단위는 바로 위의 풀이와 이름에)'],
  ['src/app/gauge-ui.ts', "const text = h('textarea', { class: 'num-input pw-table'", 1, '#24 통과 — 636차 붙여 넣는 표(받는 꼴을 위의 풀이와 이름에)'],
  ['src/app/gauge-ui.ts', "const paper = h('input', { type: 'checkbox' })", 1, '#24 통과 — 636차 시트에도 싣기(감싼 보이는 글이 이름)'],
  ['src/app/tour-ui.ts', "const el = h('input', { type: 'checkbox', disabled })", 1, '#24 통과 — 635차 바꿀 것과 묶음(감싼 보이는 글이 이름)'],
  ['src/app/tour-ui.ts', "const paper = h('input', { type: 'checkbox' })", 1, '#24 통과 — 635차 시트에도 싣기(감싼 보이는 글이 이름)'],
  ['src/app/sim.ts', "const own = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': label, min", 1, '#22 통과 — 634차 선반의 척과 심압대(보이는 줄 이름)'],
  ['src/app/number-ui.ts', "const el = h('input', { type: 'number', step: 1, inputmode: 'numeric', class: 'num-input', 'aria-label': label }", 1, '#5 통과 — 626차 처음 번호와 간격(칸 앞의 보이는 글)'],
  ['src/app/place-ui.ts', "const el = h('select', { class: 'select', 'aria-label': label }", 1, '#24 통과 — 624차 뒤집기 · 깎는 차례 · 방법(보이는 줄 이름과 같은 글)'],
  ['src/app/place-ui.ts', "boxes = calls.map(() => h('input', { type: 'checkbox', checked: true }));", 1, '#10 통과 — 624차 옮길 공구(감싼 label 이름 「T1 4번 줄」)'],
  ['src/app/place-ui.ts', "const know = h('input', { type: 'checkbox' });", 1, '#10 통과 — 624차 하향 절삭이 바뀌는 것을 안다는 상자(감싼 label 이름)'],
  ['src/app/kit-ui.ts', "const el = h('input', { type: 'number', step: whole ? 1 : 'any'", 1, '#5 통과 — 623차 공구 수명 · 만들 개수 · 공구 자리(보이는 줄 이름, 단위는 옆의 고르기)'],
  ['src/app/kit-ui.ts', "const by = h('select', { class: 'select', 'aria-label': '수명의 단위' }", 1, '#24 통과 — 623차 수명의 단위(보이는 값이 단위, 이름은 aria-label)'],
  ['src/app/kit-ui.ts', "const paper = h('input', { type: 'checkbox' });", 1, '#10 통과 — 623차 준비표를 작업 시트에도 싣는 상자(감싼 label 이름)'],
  ['src/app/panel-info.ts', "const sel = h('select', { class: 'select', 'aria-label': 'Haas의 M98 P' });", 1, '#24 통과 — 623차 Haas의 다섯 자리 P를 읽는 뜻(보이는 줄 이름 「M98 P31001」)'],
  ['src/app/panel-info.ts', "const sel = h('select', { class: 'select' });", 1, '#24 통과 — 644차 Mach3과 Mach4의 휴지(감싼 보이는 글 「휴지 P2」가 이름)'],
  ['src/app/port-ui.ts', "const paper = h('input', { type: 'checkbox' });", 1, '#10 통과 — 622차 점검을 작업 시트에도 싣는 상자(감싼 label 이름)'],
  ['src/app/cond-ui.ts', "const pick = h('select', { class: 'select' }, h('option', { value: '' }, '위에서 고른 기준')", 1, '#24 통과 — 619차 공구마다 쓰는 기준(감싼 label 이름 = 공구)'],
  ['src/app/seat-ui.ts', "const el = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': `${r.name} 원점", 1, '#5 통과 — 645차 자리마다의 원점(보이는 줄 이름은 좌표계, 축은 칸 몫, 받는 꼴과 단위는 밑의 안내 글)'],
  ['src/app/sim.ts', "const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t, code])", 1, '#24 통과 — 645차 자리들의 소재 · 고칠 자리(감싼 label의 줄 이름과 같은 글)'],
  ['src/app/reach-ui.ts', "const el = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': `${label}", 1, '#5 통과 — 618차 기계의 범위 · 원점 · 공구 길이(보이는 줄 이름, 축은 placeholder와 이름)'],
  ['src/app/replace-ui.ts', "class: 'ud-input re-input', type: 'text'", 1, '#20 통과 — 621차 찾을 글 · 바꿀 글(감싼 label 이름, 하는 법은 밑의 줄에)'],
  ['src/app/replace-ui.ts', "type: 'checkbox', checked: on", 1, '#10 통과 — 621차 낱말로 · 주석도 · 짚은 줄만 · 모두 고르기(감싼 label 이름)'],
  ['src/app/replace-ui.ts', "type: 'checkbox', checked: !off.has(line)", 1, '#10 통과 — 621차 바꿀 줄 고르기(감싼 label 이름)'],
  ['src/app/comp-ui.ts', "'aria-label': '보정을 켠 줄에 적힌 길'", 1, '#24 통과 — 621차 보정을 켠 길을 무엇으로 볼지(감싼 label 이름, 고르기 전은 모름)'],
  ['src/app/restart-ui.ts', "const cb = h('input', { type: 'checkbox' });", 1, '#10 통과 — 617차 M 코드가 위치와 상태를 바꾸지 않는지 상자(감싼 label 이름)'],
  ['src/app/fixture-ui.ts', "const cb = h('input', { type: 'checkbox' });", 1, '#10 통과 — 613차 고정구가 다른 면에서도 물려 있는지 상자(감싼 label 이름)'],
  ['src/app/shape-ui.ts', "const cb = h('input', { type: 'checkbox', id: goal ? 'shape-paint-goal' : 'shape-paint' });", 1, '#10 통과 — 590차 깎은 소재에 칠하기 상자와 600차 목표 모양의 옆면에 칠하기 상자(감싼 label 이름)'],
  // 591차: 목표 모양을 놓는 자리
  ['src/app/target-ui.ts', "h('select', { class: 'select', id: 'stl-unit' }", 1, '#24 통과 — 591차 파일의 단위(감싼 label의 줄 이름)'],
  ['src/app/target-ui.ts', "h('select', { class: 'select', id: 'stl-part' }", 1, '#24 통과 — 595차 견줄 부품(감싼 label의 줄 이름, 고를 것마다 번호와 이름)'],
  ['src/app/target-ui.ts', "h('select', { class: 'select', id: 'stl-tol' }", 1, '#24 통과 — 591차 허용치(감싼 label의 줄 이름, 고를 것마다 단위)'],
  ['src/app/target-ui.ts', "h('select', { class: 'select', 'aria-label': named(nth, '깎는 쪽') }", 1, '#24 통과 — 597차 물림마다의 깎는 쪽(감싼 label의 줄 이름, 묶음 제목이 몇 번째 물림인지)'],
  ['src/app/target-ui.ts', "h('select', { class: 'select', id: `${id}-${key}`", 1, '#24 통과 — 592차 위로 올 면·돌림(감싼 label의 줄 이름, 고를 것마다 축·각도)'],
  ['src/app/target-ui.ts', "h('input', { type: 'number', min: '1', step: '1', class: 'num-input', id, value })", 1, '#24 통과 — 596차 나눌 줄 번호와 몇 번째 지날 때(감싼 label의 줄 이름 — 지나는 수는 이름에)'],
  ['src/app/target-ui.ts', "class: 'num-input stl-move', 'aria-label'", 1, '#22 통과 — 591차 옮길 값 셋(줄 이름의 단위, 칸마다 축)'],
  ['src/app/sim.ts', "type: 'checkbox', title: hint || null", 1, '#21 통과 — 깎기 탭 상자(감싼 label 이름)'],
  ['src/app/sim.ts', "class: 'num-input', 'aria-label': label })", 1, '#22 고침 — 소재 범위 최소·최대(줄 이름, 단위 줄)'],
  ['src/app/sim.ts', "class: 'num-input', 'aria-label': label, placeholder: hint })", 1, '#22 통과 — 619차 절삭 조건의 한계(줄 이름과 단위, 자리 글 최소 · 최대, 빈칸은 보지 않는다는 말)'],
  ['src/app/sim.ts', "...label('날 수')", 1, '#26 통과 — 619차 공구 표 머리 「날 수」'],
  ['src/app/sim.ts', "'aria-label': '해상도(긴 변 칸)'", 1, '#23 통과 — 설정 줄 이름'],
  ['src/app/sim.ts', "'aria-label': '색'", 2, '#24 통과 — 설정 줄 이름(614차: 선반의 탭에도)'],
  ['src/app/turn-ui.ts', "...label('종류'), disabled: r.thread }", 1, '#24 통과 — 614차 선반 공구 표의 종류(열 머리 · 공구마다 이름)'],
  ['src/app/turn-ui.ts', "...label('향한 쪽') }", 1, '#24 통과 — 614차 선반 공구 표의 향한 쪽(열 머리 · 공구마다 이름)'],
  ['src/app/sim.ts', "'aria-label': '깎을 면'", 1, '#24 통과 — 582차 줄 이름(고를 것마다 면 이름·이동 수·줄)'],
  ['src/app/fixture-ui.ts', "'aria-label': '바이스 — 무는 쪽'", 1, '#24 통과 — 613차 바이스가 무는 쪽(감싼 label의 줄 이름)'],
  ['src/app/fixture-ui.ts', "h('select', { class: 'select', ...label('단위') }", 1, '#24 통과 — 613차 고정구 파일의 단위(감싼 label의 줄 이름)'],
  ['src/app/sim.ts', "...label('종류')", 1, '#25 통과 — 공구 표 머리 「종류」'],
  ['src/app/sim.ts', "...label('지름')", 1, '#26 통과 — 공구 표 머리 「지름(mm)」'],
  ['src/app/sim.ts', "...label('끝 지름')", 1, '#27 통과 꼴 — 650차 공구 표 머리 「끝 지름(mm)」(단위는 열 머리, 받는 범위는 title과 표 밑의 안내)'],
  ['src/app/sim.ts', "label(isBull ? '모서리 R' : '끝 각(도)')", 1, '#27 통과 — 공구 표 머리 「모서리 R · 끝 각」(길이는 옆 열 단위, 각은 늘 도)'],
  ['src/app/sim.ts', '...label(BODY_LABEL[k])', 1, '#26 통과 — 576차 자루·홀더 치수 표 머리 「날 길이(mm)」 …'],
  ['src/app/sim.ts', "'aria-label': '깎은 가공 수'", 1, '#28 통과 — 따라가기 막대(묶음 제목·곁 셈 글 「3 / 12」)'],
  // 유입 ④-1: 시작 화면 「주소로 열기」 상자의 주소 칸(url-dialog.ts askAddress)
  ['src/app/url-dialog.ts', "const input = h('input', {", 1, '#29 통과 — 주소 칸(보이는 이름표 label for 「파일 주소」·안내 줄 「GitHub 파일 주소도 됩니다.」 aria-describedby·받지 않는 주소는 aria-invalid와 칸 밑 글)'],
];
const INPUT_SITE = /h\('(input|select|textarea)'|createElement\('(input|select|textarea)'\)|contenteditable/;
/** `git grep -n placeholder -- src`의 줄(표 2 — P9는 234차가 더한 줄, P10은 301차 대비 높이기 덩이의 CSS 줄) */
const PLACEHOLDERS: readonly (readonly [string, string, number, string])[] = [
  ['src/app/i18n.ts', "for (const name of ['title','aria-label','aria-description','placeholder','alt'])", 1, 'P1 셈 밖 — 번역층이 옮기는 속성'],
  ['src/app/i18n.ts', "attributeFilter:['title','aria-label','aria-description','placeholder','alt','href']", 1, 'P2 셈 밖 — 번역층 감시'],
  ['src/app/panel-info.ts', 'const numIn = (', 1, 'P3 #13 매개변수'],
  ['src/app/panel-info.ts', "class: 'num-input', 'aria-label': label, placeholder", 1, 'P4 #13 통과 — 자리 글은 기본값·칸 몫 축(이름표는 줄 이름)'],
  ['src/app/panel-info.ts', 'const one = (', 1, 'P5 #13 매개변수'],
  ['src/app/panel-info.ts', "h('span', { class: 'k' }, label), numIn(v, label, onSet, placeholder", 1, 'P6 #13 통과 — label.prop-row 이름'],
  ['src/app/panel-info.ts', "노즈 R(mm)`, placeholder: 'R'", 1, 'P7 #15 통과 — 이름표는 줄 이름'],
  ['src/app/sim.ts', 'placeholder: hint })', 1, 'P13 #22 통과 — 619차 칸 몫 최소 · 최대(이름표는 줄 이름)'],
  ['src/app/reach-ui.ts', 'el.placeholder = sign;', 1, 'P14 #13 통과 — 620차 반경 보정 값의 칸 몫 R(이름표는 줄 이름, 받는 꼴은 밑의 안내 글)'],
  ['src/app/form-rows.ts', 'placeholder: holder }', 2, 'P16 #13 통과 — 638차 비워 두면 쓰는 값이나 「모름」(이름표는 앞의 보이는 글)'],
  ['src/app/craft-ui.ts', "placeholder: '없음'", 1, 'P16 #13 통과 — 648차 비워 둘 때의 뜻(붙임살을 남기지 않음. 이름표는 앞의 보이는 글)'],
  ['src/app/kit-ui.ts', 'placeholder: holder }', 1, 'P15 #13 통과 — 623차 칸 몫 「수명」 · 「개수」(이름표는 줄 이름)'],
  ['src/app/hole-ui.ts', 'placeholder: holder }', 1, 'P15 #13 통과 — 626차 비워 둘 때의 뜻 「모름」 · 「보지 않음」(이름표는 줄 이름)'],
  ['src/app/join-turn-ui.ts', '...(hint ? { placeholder: hint } : {})', 1, 'P15 #13 통과 — 630차 비워 두면 쓰는 값(프로그램에서 읽은 거리와 봉의 지름 — 이름표는 줄 이름과 칸 앞의 글)'],
  ['src/app/seat-ui.ts', 'placeholder: axis', 1, 'P12 #13 통과 — 645차 칸 몫 축(이름표는 줄 이름)'],
  ['src/app/reach-ui.ts', 'placeholder: AXES[a]!', 1, 'P12 #13 통과 — 618차 칸 몫 축(이름표는 줄 이름)'],
  ['src/app/panel-late.ts', "placeholder: '찾기 — T5", 1, 'P8 #20 고침 — 돋보기 그림과 함께 유일한 보이는 글'],
  ['src/app/panel-late.ts', 'input.title = input.placeholder;', 1, 'P9 #20 고침(234차) — 자리 글 안내를 풍선 글·화면 읽기 설명으로'],
  // 615차: 찾을 글이 없으면 이전 · 다음 찾기를 숨김
  ['src/app/styles.css', '.code-search input:placeholder-shown ~', 2, 'P11 셈 밖 — 자리 글이 보이는 때를 가르는 선택자(자리 글이 잘리지 않게)'],
  // 503차: 맨 바깥 자리 글 규칙이 하나 더(보통 화면 1.4.3 — 흐린 글 색·불투명, tests/app/evidence503) — 1 → 2
  ['src/app/styles.css', '::placeholder {', 3, 'P10 셈 밖(301·503·558차) — 대비 높이기 덩이·맨 바깥의 자리 글 색·불투명, 손가락 기기 찾기 칸 자리 글 크기(CSS 꾸밈 — 입력 칸 아님, a11yprefs301 C10)'],
];
/** src 전체(하위 폴더 포함 .ts·.css)의 re에 걸리는 줄 — 주석 줄도(지시문 git grep과 같게) */
function grepSrc(re: RegExp): { file: string; line: string }[] {
  const out: { file: string; line: string }[] = [];
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|css)$/.test(n))
        for (const line of readFileSync(p, 'utf8').split('\n')) if (re.test(line)) out.push({ file: relative(ROOT, p).split('\\').join('/'), line: line.trim() });
    }
  };
  walk(join(ROOT, 'src'));
  return out;
}
/** 표와 grep 줄이 맞는가: 표 밖 줄 0, 조각마다 줄 수가 같고, 합이 같다 */
function same(table: readonly (readonly [string, string, number, string])[], found: { file: string; line: string }[]): void {
  const stray = found.filter((s) => !table.some(([f, snip]) => f === s.file && s.line.includes(snip)));
  expect(stray.map((s) => `${s.file}: ${s.line.slice(0, 120)}`)).toEqual([]);
  const off = table.map(([f, snip, n]) => [f, snip, found.filter((s) => s.file === f && s.line.includes(snip)).length, n] as const).filter(([, , got, n]) => got !== n);
  expect(off).toEqual([]);
  expect(found.length).toBe(table.reduce((a, [, , n]) => a + n, 0));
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
/** 보이는가(숨은 조상·aria-hidden·손가락 기기만의 줄이 아님 — jsdom은 CSS를 그리지 않아 앱이 쓰는 숨김 꼴만) */
const shown = (el: Element): boolean => !el.closest('[hidden], [aria-hidden="true"], .coarse-only');
const enc = new TextEncoder();

let dispose: (() => void) | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(깎기·정보 탭·3D 보기 위 UI·측정 도구·단축키 창)을 미리 받아 둔다(ci-guard 5번 — 222·228·229차 꼴)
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

describe('234차 입력 칸 이름표·안내(WCAG 3.3.2) — 보이는 이름표와 넣기 전 받는 꼴', () => {
  it('고친 둘(한국어·영어 화면): 코드 찾기 칸은 자리 글과 같은 글을 칸 title로 두어 친 뒤에도 `:줄 번호` 꼴이 남고, 깎기 탭 소재 묶음은 범위 줄 바로 밑에 문서 단위 줄을 보인다', async () => {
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
    const T = (k: string): string => translate(k, lang);

    // ① 예제 프로그램 코드 탭: 찾기 칸(돋보기 그림 + 자리 글) — 칸 title = 자리 글(그 언어), 값을 쳐도 title은 그대로(자리 글은 값이 있으면 보이지 않음)
    expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
    api.togglePanel(true);
    api.setPanelTab('code');
    for (const l of ['ko', 'en']) {
      await switchTo(l);
      await until(() => !!document.querySelector('.code-search input'));
      await quiet();
      const input = document.querySelector<HTMLInputElement>('.code-search input')!;
      expect([input.getAttribute('title'), input.getAttribute('placeholder'), shown(input)], `${l} 찾기 칸`).toEqual([T(FIND), T(FIND), true]);
      expect(T(FIND).includes(':120'), `${l} 줄 번호 꼴`).toBe(true);
      input.value = ':120';
      expect(input.getAttribute('title'), `${l} 친 뒤`).toBe(T(FIND));
      input.value = '';
    }

    // ② 같은 문서 깎기 탭(끔 — 계산 없이 소재 묶음을 그림): 범위 줄 셋 다음 「단위」 줄 — 값은 문서 단위(예제 mm), 숨지 않음
    api.setPanelTab('sim');
    for (const l of ['en', 'ko']) {
      await switchTo(l);
      const stock = (): Element | undefined => [...document.querySelectorAll('.panel-body section.prop-group')].find((s) => s.querySelector(':scope > h3')?.textContent === T('소재'));
      await until(() => !!stock()?.querySelector('input.num-input'));
      await quiet();
      const rows = [...stock()!.querySelectorAll(':scope > .prop-row')];
      expect(
        rows.map((r) => r.querySelector(':scope > .k')?.textContent),
        `${l} 소재 줄`,
      ).toEqual([T('X 범위'), T('Y 범위'), T('Z 범위(바닥 ~ 윗면)'), T('단위'), T('정한 곳')]);
      const unit = rows[3]!;
      expect([unit.querySelector(':scope > .v')?.textContent, shown(unit), unit.querySelectorAll('input, select').length], `${l} 단위 줄`).toEqual(['mm', true, 0]);
    }
    console.info(`234차: 찾기 칸 title · 소재 단위 줄 × 두 언어 · ${Date.now() - t0} ms`);
  });

  it('소스 글: 입력 칸 자리(지시문 grep 꼴)와 placeholder 줄은 모두 표에 들고 줄 수가 같으며, 판정에 실패가 남지 않는다(고친 것은 「고침」)', () => {
    same(SITES, grepSrc(INPUT_SITE));
    same(PLACEHOLDERS, grepSrc(/placeholder/));
    // 597차: 44 → 45(물림마다의 깎는 쪽) · 607차: 45 → 46(깎는 양과 닿은 줄도 싣기)
    // 614차: 50 → 53(선반 — 색 · 종류 · 향한 쪽)
    // 613차: 46 → 50(고정구 — 무는 쪽 · 파일의 단위 · 다른 면에서도 상자 · 숨은 파일 칸)
    // 624차: 73 → 77(옮기고 돌리기 — 수 칸 · 고르기 · 공구 상자 · 안다는 상자)
    // 625차: 77 → 79(합치기 — 수 칸 · 고르기)
    // 626차: 79 → 84(구멍 점검 넷 · 줄 번호)
    // 627차: 84 → 88(펼칠 것 · M 코드 · 폭과 한도 · 나누기)
    // 632차: 90 → 94(CYCLE93의 날의 폭 · F의 한도 · 올리는 법 · 기준)
    // 650차: 127 → 129(단면으로 읽을 선의 번호 · 공구의 끝 지름)
    // 658차: 130 → 131(홈의 가운데 줄이 될 선의 번호)
    // 660차: 131 → 134(일감과 CSV를 고르는 숨은 칸 · 치수표의 칸을 고르는 칸 · 이름과 값)
    expect(SITES.reduce((a, [, , n]) => a + n, 0)).toBe(134);
    expect([...SITES, ...PLACEHOLDERS].filter(([, , , v]) => !/^(#|P)\d+(·#\d+)? (통과|고침|셈 밖|#\d+)/.test(v)).map(([f, s]) => `${f}: ${s}`)).toEqual([]);
    expect(SITES.filter(([, , , v]) => v.includes(' 고침')).map(([, , , v]) => v.slice(0, 3))).toEqual(['#20', '#22']);
  });

  it('사전: 고친 둘의 글(찾기 자리 글·단위·모름)은 네 언어에 있고 한글이 없으며, 찾기 자리 글은 `:120` 꼴을 그대로 품는다', () => {
    for (const l of ['en', 'ja', 'zh-CN', 'de']) {
      const d = catalogs[l] as Record<string, string>;
      for (const k of [FIND, '단위', '모름']) {
        expect(d[k], `${l}: ${k}`).toBeTruthy();
        expect(/[가-힣]/.test(d[k]!), `${l}: ${k}`).toBe(false);
      }
      expect(d[FIND]!.includes(':120'), `${l}: ${d[FIND]}`).toBe(true);
    }
  });
});
