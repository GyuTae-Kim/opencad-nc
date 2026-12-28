/**
 * 패널의 코드 탭 밖 탭 몸통(210차 — panel.ts에서 옮김): 공구 탭(G-code·Heidenhain), 가공·변수 탭(판재 MPR·PGI·XML), 정보 탭 — 문서·작업 파일·절삭 범위·가공 요약·
 * 묶음 켜고 끄기·해석 경고와 공구 경로 부분(해석 설정(방언·선반 G 코드 체계·기본 단위·최소 단위), 보기 선택(보정 경로·선반 공구 표·선반 모드·회전축),
 * 공구 경로 요약, 기계·읽기 설정), 3D 보기 경고(55차 — 코어 장면 알림). 문서를 열 때 3D 뷰어 코어와 함께 받는 조각이다(54차 — 첫 화면 JS에서 뺐다. 문서가 없으면 쓰지 않는다).
 * panel.ts의 NcPanel이 그 탭을 그릴 때 renderTab을 부른다(받기 전이면 받은 뒤 다시 그린다 — 문서는 app.ts ensureViewer가 이 조각을 기다린 뒤 열린다).
 * 210차: 이 탭들은 시작 화면(문서를 열기 전)에서 그리지 않아 첫 화면 JS에서 뺐다 — 남은 panel.ts는 틀·탭 줄·재생 막대·코드 탭·아래 띠
 * (tests/app/core-split.test.ts가 이 모듈이 첫 화면 그래프 밖이고 탭 몸통 함수가 panel.ts로 돌아오지 않는지 본다)
 */
import type { Scene3d, SceneIssue, SceneIssueCode } from 'opencad-viewer3d';
import { isPanelKind } from '../extensions';
import { fanucTip, NC_DIALECT_NAMES, usesFanucTip, type NcDialect, type NcLatheSystem, type NcNotice, type NcTurning } from '../model';
import { formatDuration } from '../view/playback';
import { docLate } from './core';
import { MPR_KIND, docLabel, jobLineOf, lineAtLabel, lineMoveList, mprOps, sceneCounts, sceneFeatures, unitLabel, type NcDoc } from './doc';
import { h, loadDone, loadFailed, mixSpan, undoToast } from './dom';
import { fileList, fileText, mix, type Mixed } from './filetext';
import { fileAccept, fmtInt, fmtNum, fmtPt, fmtX, formatBytes, formatMs, rgbCss } from './format';
import { mixText } from './i18n';
import { icon } from './icons';
import type { SetSide } from './compare-set';
import type { TableKind } from './export-data';
import { noPrograms, pickedFolder } from './folder';
import type { PanelHost } from './panel';
import type { NcJobInfo, NcPayload } from './protocol';
import { cleanLatheTool, defaultSettings, type NcSettings } from './settings';
import { kinDir, kinOf } from '../tooldir';

// 216차: 아래 여섯(절삭 범위 글·판재 변수·공구 줄 고르기·공구 묶음·공구 항목)은 이 탭 몸통만 써 doc.ts(첫 화면 조각)에서 옮겼다 — 시험은 이 모듈에서 가져온다

/** 절삭 범위 글 "X 0 ~ 50 · Y -10 ~ 10 · Z -5 ~ 2 mm"(선반은 X에 지름도 — fmtX) */
export function cutRangeText(min: readonly number[], max: readonly number[], unit: string, lathe?: boolean): string {
  return `X ${fmtX(min[0], lathe)} ~ ${fmtX(max[0], lathe)} · Y ${fmtNum(min[1])} ~ ${fmtNum(max[1])} · Z ${fmtNum(min[2])} ~ ${fmtNum(max[2])}${unit ? ` ${unit}` : ''}`;
}

/** 562차: 길이 합(이송·급속 길이) — mm 첫째, 인치는 한 자리 더(길이 글이 mm 셋째·인치 넷째인 것과 같은 차이). 전에는 인치도 첫째 자리라 0.16 in이 「0.2 in」 */
const sumText = (v: number, u: string): string => fmtNum(v, u === 'in' ? 2 : 1);

/** 판재 가공 변수(scene.meta.variables) */
export interface MprVarRow {
  name: string;
  value?: number;
  expr: string;
  comment?: string;
}

export function mprVars(scene: Scene3d): MprVarRow[] {
  const v = (scene.meta as { variables?: unknown } | undefined)?.variables;
  return Array.isArray(v) ? (v as MprVarRow[]) : [];
}

/** 공구가 만든 첫 이동의 줄(이동이 없으면 -1) */
export function toolFirstMoveLine(nc: Pick<NcPayload, 'moves'>, tool: number): number {
  const m = nc.moves;
  for (let i = 0; i < m.count; i++) if (m.tool[i] === tool) return m.line[i]!;
  return -1;
}

/**
 * 공구 줄을 눌렀을 때 고를 코드 줄: 공구가 처음 나온 줄이 그 공구의 이동을 만들면 그 줄,
 * 아니면(공구 교환 줄 등) 그 공구의 첫 이동 줄.
 */
export function toolSelectLine(nc: Pick<NcPayload, 'moves' | 'lineMoves'>, tool: number, firstLine: number): number {
  if (firstLine >= 0 && lineMoveList(nc, firstLine).some((i) => nc.moves.tool[i] === tool)) return firstLine;
  const l = toolFirstMoveLine(nc, tool);
  return l >= 0 ? l : firstLine;
}

/** 공구 번호 → 장면 묶음 이름(선분 묶음 nc-cut-·nc-drill-에서 찾는다) */
export function toolGroup(scene: Scene3d, tool: number): string | null {
  const key = tool < 0 ? 'none' : String(tool);
  const l = scene.lines.find((x) => x.id === `nc-cut-${key}` || x.id === `nc-drill-${key}`);
  return l?.group ?? null;
}

/** 공구 번호 → 장면 항목 id들 */
export function toolItems(scene: Scene3d, tool: number): string[] {
  const key = tool < 0 ? 'none' : String(tool);
  return scene.lines.filter((x) => x.id === `nc-cut-${key}` || x.id === `nc-drill-${key}`).map((x) => x.id);
}

const G_DIALECTS: NcDialect[] = ['iso', 'fanuc', 'haas', 'linuxcnc', 'grbl', 'mach3'];

/** 다시 읽는 켜고 끄기(선택 기능)의 열쇠 */
export type OptKey = 'comp' | 'lathe' | 'rotary' | 'mprDisabled' | 'integerUnits';

/** 코드 탭 밖 탭 몸통을 그리는 패널(panel.ts NcPanel) */
export interface InfoPanel {
  readonly host: PanelHost;
  readonly body: HTMLElement;
  /** 지금 문서(누른 때 읽는다) */
  readonly doc: NcDoc | null;
  /** 탭 줄·몸통을 다시 그린다(d.panelTab을 바꾼 뒤면 그 탭으로) */
  render(): void;
  /** 경고의 줄로(다시 누르면 같은 경고가 난 다음 줄로) — 코드 탭을 연다 */
  gotoWarning(it: { text: string; line: number; lines: number[] }): void;
}

/** 이름·값 줄(이름이 섞은 글이면 지금 언어로 옮겨 담고, file이면 값은 파일 글 — 번역하지 않는다). 306차: 이름 칸·값 칸을 짝으로(pair) */
export const row = (k: string | Mixed, v: string, file = false, ui = false): HTMLElement =>
  pair(h('div', { class: 'prop-row' }, typeof k === 'string' ? h('span', { class: 'k' }, k) : mixSpan(k, 'k', ui), h('span', { class: 'v', title: v, translate: file ? 'no' : null }, v)));
/** 591차: 긴 값을 「…」로 자르지 않고 줄을 바꾸는 줄(터치 기기에서는 풍선 글을 볼 길이 없다) */
export const wrapped = (r: HTMLElement): HTMLElement => {
  r.lastElementChild!.removeAttribute('title');
  return r;
};
/** 643차: data-group = 제목의 원문(돌리기 전 확인 check-ui.ts가 그 묶음으로 간다. 화면 언어와 상관없다) */
export const group = (title: string, ...children: (Node | null)[]): HTMLElement => h('section', { class: 'prop-group', 'data-group': title }, h('h3', {}, title), ...children);
/**
 * 385차: 0보다 클 때만 그리는 시간 행의 글 — formatDuration은 0.1초로 반올림해 0.05초 밑의 합(설정 공구 교환 시간 0.02초 × 1번)이 「0:00.0」이었다
 * (행은 있는데 0으로 보임). 그런 값만 첫 유효 자리까지 소수를 늘리고(0.02 → 「0:00.02」, 0.004 → 「0:00.004」), 아홉째 자리 밑은 그 자리 미만으로 적는다
 * (toFixed 자리 한도 100 안 — 1e-300 같은 설정 값도 던지지 않음). 0.05초부터는 formatDuration 그대로
 */
const nonZeroDuration = (sec: number): string => {
  if (!(sec > 0) || sec.toFixed(1) !== '0.0') return formatDuration(sec);
  const d = -Math.floor(Math.log10(sec));
  return d > 9 ? '< 0:00.000000001' : `0:${sec.toFixed(Math.max(2, d)).padStart(Math.max(2, d) + 3, '0')}`;
};

/** 306차(WCAG 1.3.1): el의 이름을 보이는 글 칸 by로 잇는다(by에 id가 없으면 붙임). 번역층이 옮긴 보이는 글이 그대로 이름이라 새 글이 없다 */
let byN = 0;
function nameBy(el: Element, by: Element): void {
  if (!by.id) by.id = `info-by-${++byN}`;
  el.setAttribute('aria-labelledby', by.id);
}

/**
 * 306차(WCAG 1.3.1 — 이름-값 짝): 이름·값 줄(눈에는 두 열 — 「크기 128 B」)은 span 둘을 격자로 놓았을 뿐이라 화면 읽기에는 이름과 값이 따로 놓인 글이었다 —
 * 이름 칸(첫 칸)에 term, 값 칸(둘째 칸)에 definition과 이름(= 이름 칸 — dt·dd와 같은 짝, HTML-AAM)만 더한다. 감쌀 칸·CSS가 들지 않아 모양 그대로(보정 구간 목록 항목 안 줄도 같다)
 */
function pair(r: HTMLElement): HTMLElement {
  const [k, v] = [r.children[0]!, r.children[1]!];
  k.setAttribute('role', 'term');
  v.setAttribute('role', 'definition');
  nameBy(v, k);
  return r;
}

/**
 * 306차(WCAG 1.3.1 — 칸 묶음): 한 제목 아래 칸 여럿(해석 설정·보기 선택·기계·읽기 설정)은 눈에는 한 묶음인데 이름 없는 section(역할 없음)뿐이라 화면 읽기로 칸에 가면
 * 묶음 이름을 듣지 못했다 — 묶음에 role=group, 이름은 보이는 묶음 제목(h3)을 잇는다(164차 묶음(켜고 끄기)과 같은 꼴 — 역할을 함께 둬 영역(region)이 되지 않는다)
 */
function fieldGroup(sec: HTMLElement): HTMLElement {
  sec.setAttribute('role', 'group');
  nameBy(sec, sec.firstElementChild!);
  return sec;
}

/** 563차: 경고를 눌러 코드 탭으로 떠날 때의 정보 탭 굴림 자리와, 누른 경고의 차례(하단 「경고 N개」가 그 칸에 초점을 되돌린다 — data-back) */
const warnTop = new WeakMap<NcDoc, number>();
const warnBack = new WeakMap<object, number>();

/**
 * 코드 탭 밖 탭 몸통(공구·가공·변수·정보 — 깎기 탭은 앱이 그린다). panel.ts render가 몸통을 비운 뒤 부른다.
 * 307차: 그 문서의 받지 않은 글(아래 typed)을 다시 그린 같은 이름 숫자 칸에 오류 글과 함께 되놓는다(걸지 않음 — 값 읽기를 부르지 않는다)
 */
export function renderTab(p: InfoPanel, d: NcDoc): void {
  typedOf.set(d, (typed = typedOf.get(d) ?? new Map()));
  if (d.panelTab === 'tools') renderTools(p, d);
  else if (d.panelTab === 'ops') renderOps(p, d);
  else if (d.panelTab === 'vars') renderVars(p, d);
  else if (d.panelTab === 'cmp') d.compare?.render(p.body);
  else {
    renderInfo(p, d);
    // 563차: 경고를 눌러 그 줄로 갔다 돌아오면 목록이 맨 위라 다음 경고까지 다시 굴려 내려가야 했다 — 떠날 때 보던 자리로(한 번만)
    const top = warnTop.get(d);
    if (top !== undefined) p.body.scrollTop = top;
    warnTop.delete(d);
  }
  for (const el of p.body.querySelectorAll('input')) {
    const t = typed.get(numName.get(el) ?? '');
    if (t) {
      el.value = t[0];
      fieldError(el, t[1]);
    }
  }
}

// ───────────────────────── 공구(G-code·Heidenhain) ─────────────────────────

/**
 * 269차: 표 줄 안 글을 끌어 골라 둔 누름인가(브라우저는 한 줄 안 한 칸·여러 칸을 끌어 골라도 끝에 그 줄로 click을 보낸다). 줄 누름(강조·고르기)은 표 몸통을 통째로
 * 다시 그려 고른 글을 지웠다 — 공구 하나의 이름·지름·시간·이송 길이, 가공 하나의 이름·값을 복사하지 못했다. 여러 줄에 걸친 끌기는 click이 줄에 오지 않는다
 */
function textPicked(el: Element): boolean {
  const s = getSelection();
  return !!s && !s.isCollapsed && el.contains(s.anchorNode);
}

/** 574차: 표 밑의 저장 단추 줄 — 그 표와, 구멍이 있으면 구멍 자리 표 */
function tableButtons(d: NcDoc, kind: TableKind): HTMLElement {
  const holes = d.nc ? d.nc.holes : d.scene.points?.some((x) => x.id === 'mpr-hole-centers');
  const save = (k: TableKind, label: string): HTMLElement => {
    const b = h('button', { class: 'btn small', type: 'button', 'data-key': 'csv-' + k }, label);
    b.addEventListener('click', () => docLate().withExport(label, (m) => m.saveTable(d, k)));
    return b;
  };
  return h('div', { class: 'share-actions' }, save(kind, kind === 'tools' ? '공구 표 CSV로 저장' : '가공 표 CSV로 저장'), holes && save('holes', '구멍 표 CSV로 저장'));
}

function renderTools(p: InfoPanel, d: NcDoc): void {
  const nc = d.nc;
  if (!nc) return;
  type ToolRow = (typeof nc.tools)[number] & { color?: number[] };
  const meta = d.scene.meta as { tools?: ToolRow[] } | undefined;
  const tools: ToolRow[] = meta?.tools ?? nc.tools;
  if (!tools.length) {
    p.body.append(h('p', { class: 'empty' }, '공구 정보가 없습니다.'));
    return;
  }
  const u = unitLabel(d.scene.units);
  const tbody = h('tbody');
  for (const t of tools) {
    const g = toolGroup(d.scene, t.number);
    const visible = g ? !d.hiddenGroups.has(g) : true;
    // 이름만 있는 공구(Heidenhain TOOL CALL "이름"·Siemens T="이름")는 번호 칸을 비우고 이름 칸에 보인다
    const label = t.number >= 100000 ? '—' : t.number >= 0 ? `T${t.number}` : '공구 없음';
    // 단추 이름: 이름만 있는 공구는 그 이름(파일 글 — 자리를 지켜 옮겨 넣고 번역층은 건너뛴다)
    const who = t.number >= 100000 && t.name !== undefined ? fileText(t.name) : label;
    // data-key(137차): 다시 그린 몸통의 같은 버튼을 공구 번호로 찾는다(render).
    // 302차(WCAG 4.1.2): 이름이 누를 때 「숨기기 ↔ 보이기」로 바뀌며 눌림(aria-pressed)도 주어 「T1 숨기기, 눌림」(보이는 중)처럼 엇갈려 읽혔다 —
    // 이름은 「… 보이기」 하나, 켜짐은 눌림이 알린다(풍선 글은 누르면 할 일 그대로)
    const eye = h('button', { class: `toggle${visible ? '' : ' off'}`, type: 'button', title: visible ? '숨기기' : '보이기', 'aria-label': mixText(mix`${who} 보이기`), 'data-i18n-keep': 'aria-label', 'data-key': `eye${t.number}`, 'aria-pressed': String(visible), html: icon(visible ? 'eye' : 'eyeOff') });
    eye.disabled = !g;
    eye.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!g) return;
      p.host.setGroupVisible(g, d.hiddenGroups.has(g));
      p.render();
    });
    const items = toolItems(d.scene, t.number);
    const cur = items.length > 0 && d.highlight.length === items.length && items.every((id) => d.highlight.includes(id));
    // 297차(빈 상태): 이동이 없는 공구(머리 주석·공구 정의에만 있는 공구 — 갈 줄이 없음)의 줄은 풍선 글이 없는 줄 「처음 나온 줄 0」이고 누르는 꼴이었으며
    // 누르면 고른 줄·강조를 말없이 지웠다(setHighlight([])·selectLine(-1)) — 「이동 없음」(있는 원문)·누르는 꼴 없이 두고 누름은 받지 않는다(아래 듣개)
    const selLine = toolSelectLine(nc, t.number, t.firstLine);
    // 312차(WCAG 1.1.1): 색 견본은 바탕색만 칠한 빈 칸이라 화면 읽기에 빈 칸이었다(3D 보기 공구 경로 색 — 열 머리 「색」) — 그림 역할과 그 색 값(rgb — 한글 없는 글이라
    // 번역층은 그대로, 새 원문 0)을 이름으로. 보이는 꼴 그대로
    const rgb = rgbCss(t.color ?? [0.5, 0.5, 0.5]);
    // 347차: 여러 파일 작업이면 풍선 글에 그 줄이 든 파일 이름도 — 그 파일 안 번호만이라 부프로그램 파일에서 처음 나온 공구(O1001.nc 2번 줄)가 주 프로그램의 같은 번호 줄로
    // 읽혔다(코드 줄 번호 칸·상태 막대·경고 줄은 「파일 · 줄」 — 62차). 있는 틀 「처음 나온 줄 {0}」에 보정 경로 경고(payload.ts jobLineText)와 같은 「파일 · N」(새 원문 0).
    // 파일 이름은 파일 글(mixText — 그 속성은 data-i18n-keep으로 번역층이 건너뛰고, 언어를 바꾸면 앱이 패널을 다시 그림). 파일 하나는 그대로(번역층이 옮김)
    const firstAt = selLine < 0 ? null : jobLineOf(d.job, t.firstLine);
    // 174차(WCAG 4.1.2): 강조한 공구 줄은 바탕으로만 보여 화면 읽기가 몰랐다 — 표 줄의 aria-selected는 격자 안에서만 뜻이 있어 클래스와 같은 자리에서 aria-current(한 표에 하나)
    const tr = h(
      'tr',
      // 342차: 풍선 글의 줄 번호(그 파일 안 줄)는 상태 막대 「줄 N」과 같은 셈 수 꼴(fmtInt — 전에는 「처음 나온 줄 1002」 ↔ 「줄 1,002」)
      { class: `${selLine < 0 ? '' : 'clickable'}${cur ? ' current' : ''}${visible ? '' : ' off'}`, 'aria-current': cur ? 'true' : null, title: selLine < 0 ? '이동 없음' : firstAt ? mixText(['처음 나온 줄 ', fileText(firstAt.file), ` · ${fmtInt(firstAt.local)}`]) : `처음 나온 줄 ${fmtInt(t.firstLine + 1)}`, 'data-i18n-keep': firstAt ? 'title' : null },
      // 302차: 공구를 부르는 칸(번호, 이름만 있는 공구는 이름 — 눈 단추 이름과 같은 who)에 id — Z 최저 단추 이름이 가리킨다(minZCell)
      h('td', {}, eye),
      h('td', {}, h('span', { class: 'swatch', role: 'img', 'aria-label': rgb, style: `background:${rgb}` })),
      h('td', { id: who === label ? `tw${t.number}` : null }, label),
      h('td', { class: 'wrap', translate: 'no', id: who === label ? null : `tw${t.number}` }, t.name ?? ''),
      h('td', { class: 'num' }, t.diameter ? `Ø${fmtNum(t.diameter)}` : ''),
      minZCell(p, t, `tw${t.number}`),
      h('td', { class: 'num' }, formatDuration(t.time)),
      h('td', { class: 'num' }, `${sumText(t.feedLength, u)}${u}`),
    );
    if (t.cutMin && t.cutMax) tr.title = `${tr.title} · ${cutRangeText(t.cutMin, t.cutMax, u, nc.lathe)}`;
    tr.addEventListener('click', (ev) => {
      // 269차: 줄 안 글을 골라 둔 한 번 누름은 줄 누름으로 치지 않는다(textPicked) — 두 번 누르기(브라우저가 낱말을 고른다)는 그대로 맞춰 보기.
      // 297차: 갈 줄이 없는 공구 줄(위)은 누름·두 번 누름 모두 받지 않는다
      if (selLine < 0 || (ev.detail < 2 && textPicked(tr))) return;
      if (ev.detail >= 2) {
        // 두 번 누르기: 강조를 켠 채 그 공구 경로에 맞춰 보기
        p.host.setHighlight(items);
        p.host.selectLine(selLine);
        p.host.fitItems(items);
        p.render();
        return;
      }
      p.host.setHighlight(cur ? [] : items);
      // 코드 보기는 그 공구의 첫 이동 줄로(공구가 처음 나온 줄이 이동을 만들지 않으면 첫 이동 줄)
      if (!cur) p.host.selectLine(selLine);
      p.render();
    });
    tbody.append(tr);
  }
  // 306차(WCAG 1.3.1): 표 이름 = 지금 탭 단추 글(몸통 이름과 같은 칸 — panel.ts render, 새 글 0). 가공·변수 탭 표도 같다
  p.body.append(
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'grid tools', 'aria-labelledby': `panel-tab-${d.panelTab}` },
        h('thead', {}, h('tr', {}, h('th', { 'aria-label': '보이기' }, ''), h('th', {}, '색'), h('th', {}, '번호'), h('th', {}, '이름'), h('th', { class: 'num' }, '지름'), h('th', { class: 'num', title: '이 공구의 절삭(이송·호·드릴) 가운데 가장 낮은 Z' }, 'Z 최저'), h('th', { class: 'num' }, '시간'), h('th', { class: 'num' }, '이송 길이'))),
        tbody,
      ),
    ),
    tableButtons(d, 'tools'),
    kitGroup(p, d),
    ...(nc.lathe ? [] : [holeGroup(p, d)]),
    h('p', { class: 'hint' }, '줄을 누르면 그 공구의 경로를 강조하고 첫 이동 줄로 갑니다. 두 번 누르면 그 경로에 맞춰 봅니다. 눈 버튼으로 켜고 끕니다. Z 최저를 누르면 가장 깊은 절삭 줄로 갑니다(줄에 마우스를 올리면 절삭 범위).'),
  );
}

/**
 * 공구 표의 "Z 최저" 칸: 누르면 그 줄로.
 * 302차(WCAG 2.4.6): 이름이 수뿐이라 같은 깊이 공구 둘(예제 T1·T2 모두 -6)이면 같은 이름 단추가 다른 줄로 갔다 — 이름 = 보이는 수 + 공구 칸 글(who — aria-labelledby, 수가 앞이라 2.5.3 그대로,
 * 칸 글이라 화면 언어를 따라감), 설명은 풍선 글 그대로
 */
function minZCell(p: InfoPanel, t: { cutMin?: number[]; minZLine?: number }, who: string): HTMLElement {
  if (!t.cutMin) return h('td', { class: 'num faint' }, '');
  const b = h('button', { class: 'linkish', type: 'button', title: '가장 깊은 절삭 줄로', id: `z${who}`, 'aria-labelledby': `z${who} ${who}` }, fmtNum(t.cutMin[2]!));
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (t.minZLine !== undefined && t.minZLine >= 0) {
      p.host.selectLine(t.minZLine);
      const d = p.doc;
      if (d) {
        d.panelTab = 'code';
        p.render();
      }
    }
  });
  return h('td', { class: 'num' }, b);
}

// ───────────────────────── 판재 가공(MPR·PGI·XML) ─────────────────────────

function renderOps(p: InfoPanel, d: NcDoc): void {
  const meta = (d.scene.meta ?? {}) as { workpiece?: { length: number; width: number; thickness: number } };
  const u = unitLabel(d.scene.units);
  const wp = meta.workpiece;
  if (wp) {
    const size = row('크기(L × W × T)', `${fmtNum(wp.length)} × ${fmtNum(wp.width)} × ${fmtNum(wp.thickness)} ${u}`);
    // 316차(WCAG 3.1.4 약어 — AAA): 「L × W × T」는 한국어·영어·독일어 화면 어디에도 풀이가 없었다(일본어·중국어 값은 풀어 씀) — 칸 이름 풍선 글·설명에
    // 있는 원문(깎기 탭 소재 「정한 곳」 값 — 새 원문 0). 보이는 꼴 그대로
    size.firstElementChild!.setAttribute('title', '판 정보(길이·폭·두께)');
    p.body.append(group('공작물', size));
  }
  const ops = mprOps(d.scene);
  if (!ops.length) {
    p.body.append(h('p', { class: 'empty' }, '가공이 없습니다.'));
    return;
  }
  const tbody = h('tbody');
  for (const o of ops) {
    const sel = d.selKey === String(o.index);
    const detail = [
      o.diameter ? `Ø${fmtNum(o.diameter)}` : '',
      o.depth !== undefined ? `깊이 ${fmtNum(o.depth)}` : '',
      o.through ? '관통' : '',
      o.side ?? '',
      o.kind === 'contour' && o.length ? `길이 ${fmtNum(o.length)}` : '',
      // 564차: MPR 홈은 폭, 포켓은 길이 × 폭(이름이 파일 글이라 크기가 없었다)
      // PGI·XML은 앱이 지은 이름에 이미 있다
      o.width && d.kind === 'mpr' ? (o.kind === 'groove' ? `폭 ${fmtNum(o.width)}` : o.length ? `${fmtNum(o.length)} × ${fmtNum(o.width)}` : '') : '',
      o.thickness !== undefined ? `두께 ${fmtNum(o.thickness)}` : '',
      o.holeCount ? `${fmtInt(o.holeCount)}개` : '',
      o.tool !== undefined ? `T${o.tool}` : '',
    ].filter(Boolean);
    // 값 조각("깊이 13")은 한 덩어리로 두고 " · "에서만 줄을 바꾼다(긴 가공 이름 옆에서 글자 하나 폭으로 접히지 않게)
    const detailCell = h('td', { class: 'wrap' }, ...detail.flatMap((t, i) => [i ? ' · ' : null, h('span', { class: 'nb' }, t)]));
    // 174차: 고른 가공 줄도 공구 표와 같은 규칙(aria-current — 한 표에 하나)
    const tr = h(
      'tr',
      { class: `clickable${sel ? ' current' : ''}${o.enabled ? '' : ' off'}`, 'aria-current': sel ? 'true' : null, title: o.line != null ? `줄 ${fmtInt(o.line + 1)}` : '' },
      h('td', { class: 'num faint' }, String(o.index + 1)),
      // MPR 가공 이름(MNM·주석·매크로 이름)은 파일 글, PGI·XML은 앱이 지은 이름(옮긴다)
      h('td', { class: 'wrap', translate: o.label && d.kind === 'mpr' ? 'no' : null }, o.label || MPR_KIND[o.kind] || o.kind),
      h('td', {}, MPR_KIND[o.kind] ?? o.kind),
      detailCell,
      h('td', {}, o.enabled ? h('span', { class: 'chip' }, '켜짐') : h('span', { class: 'chip warn' }, '꺼짐')),
    );
    // 269차: 줄 안 글을 골라 둔 누름은 가공을 고르지 않는다(textPicked — 고르면 표를 다시 그려 고른 글이 사라졌다)
    tr.addEventListener('click', () => void (textPicked(tr) || p.host.selectMprOp(o.index)));
    tbody.append(tr);
  }
  p.body.append(h('div', { class: 'table-wrap' }, h('table', { class: 'grid', 'aria-labelledby': `panel-tab-${d.panelTab}` }, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, '가공'), h('th', {}, '종류'), h('th', {}, '값'), h('th', {}, '상태'))), tbody)), tableButtons(d, 'operations'));
}

function renderVars(p: InfoPanel, d: NcDoc): void {
  const vars = mprVars(d.scene);
  if (!vars.length) {
    p.body.append(h('p', { class: 'empty' }, '변수가 없습니다.'));
    return;
  }
  const tbody = h('tbody');
  for (const v of vars)
    tbody.append(
      h(
        'tr',
        {},
        // 260차(WCAG 1.4.10): 이름 칸도 공구 표 이름 칸처럼 감는다 — 긴 변수 이름이 열을 넓혀 값·식·설명이 굴림 상자 밖으로 밀렸다
        h('td', { class: 'mono wrap', translate: 'no' }, v.name),
        h('td', { class: 'num mono' }, v.value !== undefined ? fmtNum(v.value) : '—'),
        h('td', { class: 'mono dim wrap', translate: 'no' }, v.expr !== String(v.value) ? v.expr : ''),
        h('td', { class: 'dim wrap', translate: 'no' }, v.comment ?? ''),
      ),
    );
  p.body.append(h('div', { class: 'table-wrap' }, h('table', { class: 'grid', 'aria-labelledby': `panel-tab-${d.panelTab}` }, h('thead', {}, h('tr', {}, h('th', {}, '이름'), h('th', { class: 'num' }, '값'), h('th', {}, '식'), h('th', {}, '설명'))), tbody)));
}

// ───────────────────────── 정보 ─────────────────────────

function groupList(p: InfoPanel, d: NcDoc): HTMLElement {
  const groups = p.host.groups();
  if (!groups.length) return group('묶음', h('p', { class: 'hint' }, '묶음이 없습니다.'));
  // 164차: 상자 이름은 「급속 이송 120」뿐이라 Tab으로 상자에 가면 켜고 끄는(보이기) 상자인지 몰랐다 — 목록을 role=group으로 묶고 이름은 보이는 묶음 제목(h3)을 잇는다
  // (WCAG 1.3.1·4.1.2, 새 글 없음 — 제목 글을 번역층이 옮기면 이름도 따름). 패널은 앱에 하나이고 정보 탭은 몸통을 비운 뒤 한 번 그려 id도 하나
  const list = h('div', { class: 'groups', role: 'group', 'aria-labelledby': 'panel-groups-title' });
  // 묶음 이름은 앱 낱말(급속 이송·구멍·공구 없음 등 — 다른 언어로 옮긴다). 이름 붙은 공구(Siemens T="…")의 묶음은 파일 자료라 그대로 둔다
  const toolNames = new Set((d.nc?.tools ?? []).map((t) => t.name).filter((n): n is string => !!n));
  for (const g of groups) {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = !d.hiddenGroups.has(g.name);
    cb.addEventListener('change', () => p.host.setGroupVisible(g.name, cb.checked));
    list.append(h('label', { class: 'group-item' }, cb, h('span', { class: 'name', translate: toolNames.has(g.name) ? 'no' : null }, g.name), h('span', { class: 'chip' }, fmtInt(g.count))));
  }
  const sec = group('묶음(켜고 끄기)', list);
  sec.firstElementChild!.id = 'panel-groups-title';
  return sec;
}

/**
 * 유입 ④-1(공유하면 퍼지는 기능): 파일 주소로 연 문서(?open=·「주소로 열기」 — NcDoc.source)는 그 파일을 이 앱으로 바로 여는 링크를 복사한다(app.ts copyLink —
 * 포럼·메신저에 붙이는 「이 파일 보기」). 끌어 놓기·파일 고르기로 연 문서는 주소가 없어 두지 않는다
 */
function linkButton(p: InfoPanel): HTMLElement {
  const b = h('button', { class: 'btn small', type: 'button', title: '이 파일을 이 앱으로 바로 여는 링크를 복사합니다' }, '링크 복사');
  b.addEventListener('click', () => p.host.copyLink?.());
  return b;
}

/**
 * 유입 ④-2(공유하면 퍼지는 기능): 연 원본 파일(NcDoc.original — 예제·사전 예제·주소·고른·끌어 놓은 파일)을 품은 공유용 HTML로 저장(app.ts saveShareHtml)과
 * 주소로 연 문서의 「링크 복사」(④-1)를 한 줄에, 밑에 안내 한 줄(받는 사람이 설치 없이 보고 원본 파일도 꺼낼 수 있다 — 파일이 HTML 안에 그대로 든다).
 * 원본이 없는 문서(여러 파일을 처음 이은 작업)는 저장 단추를 두지 않는다
 */
function shareParts(p: InfoPanel, d: NcDoc): HTMLElement[] {
  const html = d.original ? h('button', { class: 'btn small', type: 'button' }, '공유용 HTML로 저장') : null;
  html?.addEventListener('click', () => p.host.saveShareHtml?.());
  const link = d.source ? linkButton(p) : null;
  if (!html && !link) return [];
  const out = [h('div', { class: 'share-actions' }, html, link)];
  if (html)
    out.push(
      h(
        'p',
        { class: 'hint' },
        '받는 사람이 설치 없이 브라우저에서 바로 보는 HTML 파일 하나로 저장합니다. 보기 화면은 인터넷에서 OpenCAD 앱을 불러옵니다. 파일이 그대로 들어 있어 받는 사람이 원본 파일도 꺼낼 수 있습니다.',
      ),
    );
  return out;
}

/** 575차: 견줄 파일을 고른다(글 파일 이름은 여러 가지라 연 파일 고르기와 같은 확장자 — 손가락 기기는 모두). 578차: 여럿을 함께 — 부프로그램이 있는 작업, 판재 여러 장 */
export function pickFiles(p: InfoPanel, run: (files: File[]) => void, folder = false, accept = fileAccept(), multiple = true): void {
  const input = h('input', { type: 'file', multiple, webkitdirectory: folder, hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: folder || p.host.touch ? null : accept });
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.remove();
    if (files.length) run(files);
  });
  // iOS는 문서에 붙지 않은 칸의 고르기 결과를 놓칠 수 있다
  p.body.append(input);
  input.click();
}

/**
 * 583차: 폴더를 고를 수 있는 기기인가. 휴대폰·태블릿의 옛 브라우저(iOS 18.3까지, 옛 안드로이드 크롬·삼성 인터넷)는 속성이 있어도 파일만 고르게 해 속성으로는 가릴 수 없다 —
 * 손가락 기기에는 단추를 두지 않는다
 */
export const canPickFolder = (p: InfoPanel): boolean => !p.host.touch && 'webkitdirectory' in HTMLInputElement.prototype;

/** 폴더 하나를 고른다(하위 폴더까지 — folder.ts). NC 파일이 없으면 알리고 끝낸다 */
export const pickFolder = (p: InfoPanel, run: (side: SetSide) => void): void =>
  pickFiles(
    p,
    (files) => {
      const side = pickedFolder(files);
      if (!noPrograms(side)) run(side);
    },
    true,
  );

/** 고르고 견주기 조각을 받아 켠다 */
export const pickCompareFile = (p: InfoPanel, d: NcDoc): void => pickFiles(p, (files) => startCompare(p, d, { files }));

const COMPARE = '다른 프로그램과 견주기';

function startCompare(p: InfoPanel, d: NcDoc, after: SetSide): void {
  void (d.nc ? import('./compare-ui') : import('./compare-panel')).then(
    (m) => {
      loadDone(COMPARE);
      m.startCompare(p, d, after);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(COMPARE, () => startCompare(p, d, after));
    },
  );
}

export const TARGET = '목표 모양(STL·3MF·OBJ)과 견주기';

/** 591차: 목표 모양 하나를 골라 깎은 모양과 견준다 */
export const pickTarget = (p: InfoPanel, d: NcDoc): void => pickFiles(p, (files) => startTarget(p, d, files[0]!), false, '.stl,.3mf,.obj', false);

export function startTarget(p: InfoPanel, d: NcDoc, file: File): void {
  void import('./target-ui').then(
    (m) => {
      loadDone(TARGET);
      m.startTarget(p, d, file);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(TARGET, () => startTarget(p, d, file));
    },
  );
}

/** 575차: 공구가 지나는 길을 견준다. 577차: 판재 가공은 이동이 아니라 가공 목록이라 가공을 하나하나 짝지어(compare-panel.ts) */
function compareGroup(p: InfoPanel, d: NcDoc): HTMLElement {
  const b = h('button', { class: 'btn small', type: 'button' }, `${COMPARE}…`);
  b.addEventListener('click', () => pickCompareFile(p, d));
  const f = canPickFolder(p) ? h('button', { class: 'btn small', type: 'button' }, '폴더와 견주기…') : null;
  f?.addEventListener('click', () => pickFolder(p, (side) => startCompare(p, d, side)));
  const more = f && h('p', { class: 'hint' }, '폴더를 고르면 하위 폴더까지 NC 파일을 모두 짝지어 견줍니다. 바꾸기 전 폴더와 바뀐 뒤 폴더를 창에 함께 끌어 놓아도 됩니다.');
  const stl = d.nc && h('button', { class: 'btn small', type: 'button' }, `${TARGET}…`);
  stl?.addEventListener('click', () => pickTarget(p, d));
  return group('견주기', h('div', { class: 'share-actions' }, b, f, stl), h('p', { class: 'hint' }, d.nc ? '고른 프로그램을 이 문서와 공구가 지나는 길로 견줍니다. 부프로그램이 있으면 주 프로그램과 함께 고르십시오. 프로그램을 여럿 고르면 이름이 같은 것끼리 견줘 다른 것만 추립니다. 줄 번호·빈칸·주석·소수점 꼴·절대/증분만 다른 글은 같은 길로 봅니다.' : '고른 파일을 이 문서와 가공마다 견줍니다. 여러 장을 고르면 이름이 같은 파일끼리 견줘 다른 판만 추립니다. 적힌 차례·구멍 줄과 낱개·변수와 값만 다른 글은 같은 가공으로 봅니다.'), more, stl && h('p', { class: 'hint' }, 'STL·3MF·OBJ 파일을 고르면 이 프로그램이 깎은 모양에서 남은 살과 파먹은 곳을 찾습니다. 파일은 이 기기에서만 읽습니다.', ...(p.host.touch ? [] : [' ', '이 문서를 연 채 창에 끌어 놓아도 됩니다.'])));
}

const KIT = '공구 준비표와 수명';
/** 623차: 누를 때 받는 조각(kit-ui.ts). 켠 문서에서는 탭을 다시 그릴 때마다 이어서 보인다 */
let kit: typeof import('./kit-ui') | null = null;
function kitGroup(p: InfoPanel, d: NcDoc): HTMLElement {
  const box = h('div', { class: 'reach-box' });
  const start = h('button', { class: 'btn small', type: 'button' }, '공구 준비표 만들기');
  // 638차: 준비표를 만들고 그 목록으로 걸 차례 상자를 연다
  const queue = h('button', { class: 'btn small', type: 'button' }, '기계에 걸 차례 짜기…');
  // 639차: 견적 상자도 같은 목록으로
  const cost = h('button', { class: 'btn small', type: 'button' }, '가공비 견적 내기…');
  // 642차: 어느 봉과 판을 살지
  const buy = h('button', { class: 'btn small', type: 'button' }, '소재 고르기…');
  // 640차: 공구를 다른 것으로 바꿔 보는 상자. 준비표의 조각에서 연다
  const swap = d.nc!.lathe || !p.host.simLoader ? null : h('button', { class: 'btn small', type: 'button' }, '공구 바꿔 보기…');
  // 641차: 큰 공구가 귀에 남긴 살을 마저 깎는 상자
  const rest = swap && h('button', { class: 'btn small', type: 'button' }, '남은 살 깎기…');
  const run = (then?: 'openQueue' | 'openCost' | 'openBuy' | 'openSwap' | 'openRest'): void =>
    void import('./kit-ui').then(
      (m) => {
        loadDone(KIT);
        kit = m;
        m.startKit(d);
        if (!box.isConnected) return;
        m.renderKit(p, d, box);
        // 상자를 닫으면 누른 단추로 돌아온다(준비표를 만들며 단추가 새것이 된다)
        box.querySelector<HTMLElement>(then ? { openQueue: '.kit-queue', openCost: '.kit-cost', openBuy: '.kit-buy', openSwap: '.kit-swap', openRest: '.kit-rest' }[then] : '.btn')?.focus({ preventScroll: true });
        if (then) m[then](p, d);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(KIT, () => run(then));
      },
    );
  start.addEventListener('click', () => run());
  queue.addEventListener('click', () => run('openQueue'));
  cost.addEventListener('click', () => run('openCost'));
  buy.addEventListener('click', () => run('openBuy'));
  swap?.addEventListener('click', () => run('openSwap'));
  rest?.addEventListener('click', () => run('openRest'));
  if (kit?.kitOn(d)) kit.renderKit(p, d, box);
  else box.append(h('div', { class: 'share-actions' }, start, queue, cost, buy, swap, rest), h('p', { class: 'hint' }, '공구마다 필요한 날 길이와 홀더 밖으로 나와야 하는 길이, 깎는 시간과 구멍 수를 한 표로 봅니다. 공구의 수명과 만들 개수를 넣으면 부품 몇 개째에 어느 줄 앞에서 갈지, 공구가 몇 개 드는지 셉니다.'), h('p', { class: 'hint' }, '프로그램이 여럿이면, 약속한 날을 지키면서 공구를 가장 적게 갈아 끼우는 차례를 찾아 줍니다. 시간당 값과 공구 · 소재의 값을 넣으면 개수마다 한 개의 값도 셈합니다.'));
  return group(KIT, box);
}

const HOLES = '구멍마다의 공정 점검';
/** 626차: 누를 때 받는 조각(hole-ui.ts). 켠 문서에서는 탭을 다시 그릴 때마다 이어서 보인다 */
let holes: typeof import('./hole-ui') | null = null;
function holeGroup(p: InfoPanel, d: NcDoc): HTMLElement {
  const box = h('div', { class: 'reach-box' });
  const start = h('button', { class: 'btn small', type: 'button' }, '구멍 공정 점검하기');
  const run = (): void =>
    void import('./hole-ui').then(
      (m) => {
        loadDone(HOLES);
        holes = m;
        m.startHoles(d);
        if (!box.isConnected) return;
        m.renderHoles(p, d, box);
        box.querySelector<HTMLElement>('select, input')?.focus({ preventScroll: true });
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(HOLES, run);
      },
    );
  start.addEventListener('click', run);
  if (holes?.holesOn(d)) holes.renderHoles(p, d, box);
  else box.append(h('div', { class: 'share-actions' }, start), h('p', { class: 'hint' }, '구멍 자리마다 들어간 공구를 차례대로 모아, 드릴이 빠졌거나 얕은 탭, 뒤바뀐 차례, 어긋난 자리를 찾습니다.'));
  return group(HOLES, box);
}

const REACH = '기계의 이동 범위';
/** 618차: 누를 때 받는 조각(reach-ui.ts). 켠 문서에서는 탭을 다시 그릴 때마다 이어서 보인다 */
let reach: typeof import('./reach-ui') | null = null;
function reachGroup(p: InfoPanel, d: NcDoc): HTMLElement {
  const box = h('div', { class: 'reach-box' });
  const start = h('button', { class: 'btn small', type: 'button' }, '이동 범위 점검');
  const run = (): void =>
    void import('./reach-ui').then(
      (m) => {
        loadDone(REACH);
        reach = m;
        m.startReach(d);
        if (!box.isConnected) return;
        m.renderReach(p, d, box);
        box.querySelector('select')?.focus({ preventScroll: true });
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(REACH, run);
      },
    );
  start.addEventListener('click', run);
  if (reach?.reachOn(d)) reach.renderReach(p, d, box);
  else box.append(h('div', { class: 'share-actions' }, start), h('p', { class: 'hint' }, '기계의 축마다 움직이는 범위와 작업 원점, 공구 길이를 넣으면 프로그램이 범위를 넘는 줄과, 원점을 어디에 두면 다 들어가는지 찾습니다.'));
  return group(REACH, box);
}

const SEATS = '자리마다의 원점';
/** 645차: 작업 좌표계를 여럿 쓰는 문서에서 받는 조각(seat-ui.ts). 자리로 말할 것인지는 받은 뒤에 가리므로, 그때까지 묶음을 숨겨 두고 아니면 뺀다 */
let seats: typeof import('./seat-ui') | null = null;
function seatGroup(p: InfoPanel, d: NcDoc): HTMLElement | null {
  const box = h('div', { class: 'reach-box' });
  const out = group(SEATS, box);
  if (seats) return seats.renderSeats(p, d, box) ? out : null;
  out.hidden = true;
  const run = (): void =>
    void import('./seat-ui').then(
      (m) => {
        loadDone(SEATS);
        seats = m;
        if (!box.isConnected) return;
        if (m.renderSeats(p, d, box)) out.hidden = false;
        else out.remove();
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(SEATS, run);
      },
    );
  run();
  return out;
}

const PORT = '다른 컨트롤러로 옮기기 전 점검';
/** 620차: 누를 때 받는 조각(port-ui.ts). G-code만: 대화식은 다른 말이다. 622차부터 선반도(표가 따로 있다 — port-lathe.ts) */
function portGroup(p: InfoPanel, d: NcDoc): HTMLElement {
  const b = h('button', { class: 'btn small', type: 'button' }, '옮길 때 달라지는 줄 찾기');
  const run = (): void =>
    void import('./port-ui').then(
      (m) => {
        loadDone(PORT);
        m.startPort(p, d);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(PORT, run);
      },
    );
  b.addEventListener('click', run);
  return group(PORT, h('div', { class: 'share-actions' }, b), h('p', { class: 'hint' }, '받는 컨트롤러를 고르면 이 파일을 거기서 읽을 때 뜻이 달라지거나 받지 않는 줄과, 달라지는 이동을 찾습니다. 파일은 바꾸지 않습니다.'));
}

const CHECK = '돌리기 전 확인';
/** 643차: 누를 때 받는 조각(check-ui.ts) — 저마다 다른 화면의 점검을 한 장에 */
function checkGroup(p: InfoPanel, d: NcDoc): HTMLElement {
  const b = h('button', { class: 'btn small info-check', type: 'button' }, '돌리기 전 확인 열기…');
  const run = (): void =>
    void import('./check-ui').then(
      (m) => {
        loadDone(CHECK);
        if (p.doc === d) m.startCheck(p, d);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(CHECK, run);
      },
    );
  b.addEventListener('click', run);
  return group(CHECK, h('div', { class: 'share-actions' }, b), h('p', { class: 'hint' }, '이동 범위, 닿는 곳, 공구 길이, 구멍, 보정, 힘을 한 장에 모아 걸린 것과 보지 않은 것을 줄마다 적습니다. 원점과 보정 번호처럼 기계에서 확인할 것도 빈칸으로 뽑습니다.'));
}

const SHEET = '작업 시트 인쇄';
/** 607차: 시트에 깎는 양도 싣는지(이 창에서만 기억)와, 지금 재는 것(패널을 다시 그려도 이어서 보인다) */
let withCut = false;
let cutting: { d: NcDoc; percent: number; stop: AbortController } | null = null;
let paintCut = (): void => {};

/** 577차: 시트는 누를 때 받는 조각(sheet.ts) */
function sheetGroup(p: InfoPanel, d: NcDoc): HTMLElement {
  const b = h('button', { class: 'btn small', type: 'button' }, `${SHEET}…`);
  const load = d.nc && !!p.host.simLoader;
  const run = (): void => {
    void import('./sheet').then(
      (m) => {
        loadDone(SHEET);
        if (cutting) return;
        const job = load && withCut ? (cutting = { d, percent: 0, stop: new AbortController() }) : null;
        const say = (percent: number): void => {
          job!.percent = percent;
          paintCut();
        };
        paintCut();
        const more = [reach?.reachOn(d) && (() => reach!.printReach(d, p.host.settings)), kit?.kitPaper(d) && (() => kit!.printKit(d)), holes?.holesPaper(d) && (() => holes!.printHoles(d))].filter((x) => !!x);
        const far = more.length ? async () => (await Promise.all(more.map((f) => f()))).flat() : null;
        void m.printSheet(p, d, job && { say, stop: job.stop }, far).finally(() => {
          cutting = null;
          paintCut();
        });
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(SHEET, run);
      },
    );
  };
  b.addEventListener('click', run);
  const parts: HTMLElement[] = [];
  if (load) {
    const tip = '프로그램을 끝까지 한 번 깎아 공구마다 걷어 낸 부피, 절입, 부피율과 보통보다 많이 깎는 곳, 소재와 고정구에 닿은 줄을 공구 표 밑에 싣습니다. 소재와 공구, 고정구는 깎기 탭의 것을 씁니다.';
    const cb = h('input', { type: 'checkbox', title: tip });
    cb.checked = withCut;
    cb.addEventListener('change', () => (withCut = cb.checked));
    const stop = h('button', { class: 'btn small', type: 'button' }, '그만두기');
    stop.addEventListener('click', () => cutting?.stop.abort());
    const done = h('span', { 'aria-hidden': 'true' });
    const state = h('p', { class: 'hint', role: 'status' });
    paintCut = () => {
      const on = cutting?.d === d;
      // 재는 동안에도 누른 버튼에 초점이 남게 막지 않고 흐리게만
      b.setAttribute('aria-disabled', String(on));
      if (!on && document.activeElement === stop) b.focus({ preventScroll: true });
      stop.hidden = state.hidden = !on;
      done.textContent = on ? ` ${cutting!.percent}%` : '';
      if (on !== !!state.childNodes.length) state.replaceChildren(...(on ? [h('span', {}, '깎는 양을 재는 중입니다.'), done] : []));
    };
    paintCut();
    parts.push(h('label', { class: 'group-item opt', title: tip }, cb, h('span', { class: 'name' }, '깎는 양과 닿은 줄도 싣기')), h('p', { class: 'hint coarse-only' }, tip), h('div', { class: 'share-actions' }, b, stop), state);
  } else parts.push(h('div', { class: 'share-actions' }, b));
  return group('작업 시트', ...parts, h('p', { class: 'hint' }, d.nc ? '프로그램 정보, 공구 표, 경고, 지금 보는 3D 그림을 종이에 인쇄합니다. 파일에 없는 값은 빈칸으로 둡니다.' : '판 정보, 가공 표, 경고, 지금 보는 3D 그림을 종이에 인쇄합니다. 파일에 없는 값은 빈칸으로 둡니다.'));
}

function renderInfo(p: InfoPanel, d: NcDoc): void {
  const s = d.scene;
  const u = unitLabel(s.units);
  const c = sceneCounts(s);
  const b = s.bounds;
  const rows: HTMLElement[] = [row('파일', d.name, true), row('형식', docLabel(d)), row('크기', formatBytes(d.size)), row('단위', u || '모름'), row('읽은 시간', formatMs(d.ms))];
  if (b) {
    // 장면 범위 = 급속·공작물 포함(기계 좌표 쪽 추정 이동은 뺌). 절삭만의 범위는 아래 "절삭 범위"
    rows.push(row('범위 크기(급속 포함)', `${fmtNum(b.max[0] - b.min[0])} × ${fmtNum(b.max[1] - b.min[1])} × ${fmtNum(b.max[2] - b.min[2])} ${u}`));
    rows.push(row('최소', fmtPt(b.min, d.nc?.lathe)), row('최대', fmtPt(b.max, d.nc?.lathe)));
  }
  if (c.segments) rows.push(row('선분', fmtInt(c.segments)));
  if (c.triangles) rows.push(row('삼각형', fmtInt(c.triangles)));
  p.body.append(group('문서', ...rows, ...shareParts(p, d)));
  if (d.job) p.body.append(jobGroup(p, d, d.job));
  if (d.nc) p.body.append(checkGroup(p, d));
  p.body.append(sheetGroup(p, d), compareGroup(p, d));
  const spots = d.nc?.seats ? seatGroup(p, d) : null;
  if (spots) p.body.append(spots);
  if (d.nc) p.body.append(reachGroup(p, d));
  if (d.nc?.kind === 'gcode' && !(d.nc.lathe && d.nc.dialect === 'grbl') && !d.nc.notices.some((n) => n.dialect === 'okuma')) p.body.append(portGroup(p, d));

  const cb = d.nc?.cutBounds;
  if (cb)
    p.body.append(
      group(
        '절삭 범위(이송·호·드릴)',
        row('크기', `${fmtNum(cb.max[0] - cb.min[0])} × ${fmtNum(cb.max[1] - cb.min[1])} × ${fmtNum(cb.max[2] - cb.min[2])} ${u}`),
        row('최소', fmtPt(cb.min, d.nc!.lathe)),
        row('최대', fmtPt(cb.max, d.nc!.lathe)),
        row('가장 깊은 Z', `${fmtNum(cb.min[2])} ${u}`),
      ),
    );
  // 공구 경로 부분(아래 ncInfo — 54차부터 이 조각)
  if (d.nc) ncInfo(p, d);
  if (isPanelKind(d.kind)) {
    const st = (s.meta as { stats?: Record<string, number> } | undefined)?.stats;
    if (st)
      p.body.append(
        group(
          '가공 요약',
          // 342차: 셈 수는 fmtInt(같은 정보 탭 「선분」·「해석 경고 N개」와 같은 천 단위 꼴)
          row('구멍', `${fmtInt(st.holes ?? 0)}개 (드릴 가공 ${fmtInt(st.drillOps ?? 0)})`),
          row('윤곽 가공', fmtInt(st.contourOps ?? 0)),
          row('홈 · 포켓', `${fmtInt(st.grooves ?? 0)} · ${fmtInt(st.pockets ?? 0)}`),
          st.edges ? row('엣지 밴딩', fmtInt(st.edges)) : null,
          row('꺼진 가공', fmtInt(st.disabled ?? 0)),
        ),
      );
    if ((st?.disabled ?? 0) > 0 || d.ncOptions.mprDisabled) {
      // 145차: 풀이는 손가락 기기 안내 줄로도 상자 바로 밑에(127차 withTips와 같은 줄 — 이 묶음은 withTips를 거치지 않는다)
      const tip = d.kind === 'mpr' ? '조건(??)이 0이거나 EN=0인 가공을 묶음 "꺼진 가공"으로 그립니다.' : 'enable(Enable)이 0인 가공을 묶음 "꺼진 가공"으로 그립니다.';
      p.body.append(group('보기 선택', optToggle(p, d, 'mprDisabled', '꺼진 가공도 그리기', tip), h('p', { class: 'hint coarse-only' }, tip)));
    }
  }
  p.body.append(groupList(p, d));
  const warns = s.warnings ?? [];
  const items = d.nc?.warnItems ?? d.mpr?.warnItems ?? [];
  // NC·판재 파일(MPR·PGI·XML): 경고마다 단추(줄 번호·글·횟수 따로 — 조각마다 번역되고, 누르면 그 줄로, 다시 누르면 같은 경고가 난 다음 줄로). 그 밖(장면 경고)은 글
  const li = (i: number): HTMLElement => {
    const it = items[i];
    if (!it || it.line < 0) return h('li', {}, it?.text ?? warns[i]!);
    const btn = h(
      'button',
      { class: 'warn-item', type: 'button', title: it.lines.length > 1 ? '누르면 그 줄로(다시 누르면 같은 경고가 난 다음 줄로)' : '누르면 그 줄로' },
      mixSpan(lineAtLabel(d, it.line), 'ln'),
      h('span', { class: 'msg' }, it.text),
      it.count > 1 ? h('span', { class: 'cnt' }, `모두 ${fmtInt(it.count)}번`) : null,
    );
    if (warnBack.get(items) === i) btn.dataset.back = '';
    btn.addEventListener('click', () => {
      warnTop.set(d, p.body.scrollTop);
      warnBack.set(items, i);
      p.gotoWarning(it);
    });
    return h('li', {}, btn);
  };
  p.body.append(
    warns.length
      ? group(`해석 경고 ${fmtInt(warns.length)}개`, ...docLate().moreList(d, 'warn', h('ul', { class: 'warn-list' }), warns.length, 300, li))
      : group('해석 경고', h('p', { class: 'hint' }, '경고가 없습니다.')),
  );
  // 3D 보기 코어가 장면 입력에서 빼거나 고친 것(55차 — 코어 0.50.0). 있을 때만(아래 sceneIssueGroup)
  const issues = p.host.sceneIssues?.() ?? [];
  if (issues.length) p.body.append(sceneIssueGroup(issues, d));
}

/**
 * 작업 파일(여러 파일을 한 작업으로 열었을 때): 주 프로그램 고르기(바꾸면 다시 잇는다), 파일마다 코드 탭의 시작 줄로 가기,
 * 파일 더하기, 잇지 않은 파일과 찾지 못한 부르기
 */
function jobGroup(p: InfoPanel, d: NcDoc, job: NcJobInfo): HTMLElement {
  // 142차: 풀이는 감싼 label과 고르기 자신에 함께(optToggle과 같은 까닭 — 고르기에 초점을 두면 설명으로 읽힘)
  const tip = '부르는 쪽(M98·G65 P, CALL PGM, Siemens 이름 부르기)을 처음부터 실행할 파일';
  const main = h('select', { class: 'select', 'aria-label': '주 프로그램', title: tip });
  for (const f of job.files) main.append(h('option', { value: f, translate: 'no' }, f));
  main.value = job.main;
  main.addEventListener('change', () => p.host.reparse({ ...d.ncOptions, jobMain: main.value }));
  // 306차(WCAG 1.3.1): 글머리표를 지운 목록(styles.css list-style: none)은 WebKit(Safari·VoiceOver)이 목록 뜻을 빼 몇 파일인지·몇째인지 듣지 못했다 — role=list를 밝힌다(모양 그대로)
  const list = h('ul', { class: 'warn-list job-files', role: 'list' });
  const heads = new Map(job.chain?.map((k, n) => [k, n + 1]));
  job.files.forEach((f, k) => {
    const line = job.starts[k] ?? -1;
    const b = h(
      'button',
      { class: 'warn-item', type: 'button', title: '누르면 코드 탭에서 이 파일이 시작하는 줄로', disabled: line < 0 },
      h('span', { class: 'ln' }, heads.has(k) ? `${fmtInt(heads.get(k)!)}번째 프로그램` : k === 0 ? '주 프로그램' : '함께 연 파일'),
      h('span', { class: 'msg', translate: 'no' }, f),
    );
    b.addEventListener('click', () => {
      d.panelTab = 'code';
      p.render();
      p.host.selectLine(line, undefined, true);
    });
    list.append(h('li', {}, b));
  });
  // 585차: 차례로 이은 프로그램은 주 프로그램을 바꾸거나 파일을 더하지 못한다(견주기에서 차례를 고쳐 다시 잇는다)
  if (job.chain) return group(`작업 파일 ${fmtInt(job.files.length)}개`, h('p', { class: 'hint' }, '프로그램을 돌리는 차례대로 이어 읽은 것입니다.'), list);
  const add = h('button', { class: 'btn small', type: 'button', title: '부프로그램 파일을 골라 이 작업에 더합니다(같은 이름은 바꿉니다)' }, '파일 더하기');
  add.addEventListener('click', () => p.host.chooseFile(true));
  const missing = d.nc?.notices?.find((n) => n.kind === 'missing-program')?.programs ?? [];
  // 305차(WCAG 3.2.2): 주 프로그램을 고르면 다시 잇고 3D 보기를 다시 맞추는데 눈으로도 화면 읽기로도 예고가 없었다 — 해석 설정과 같은 풀이 줄(있는 원문)을 두고 설명으로 잇는다
  const note = h('p', { class: 'hint' }, '바꾸면 파일을 다시 읽습니다.');
  const g = group(
    `작업 파일 ${fmtInt(job.files.length)}개`,
    h('label', { class: 'prop-row edit', title: tip }, h('span', { class: 'k' }, '주 프로그램'), main),
    // 145차: 손가락 기기 안내 줄(풍선 글은 휴대폰·태블릿에서 볼 수 없다 — 127차 withTips와 같은 줄)
    h('p', { class: 'hint coarse-only' }, tip),
    note,
    list,
    // 파일·프로그램 이름은 파일 글
    job.skipped.length ? h('p', { class: 'hint' }, mixSpan(mix`잇지 않은 파일(형식이 다르거나 NC 프로그램이 아님): ${fileList(job.skipped)}`)) : null,
    missing.length ? h('p', { class: 'hint' }, mixSpan(mix`찾지 못한 프로그램: ${fileList(missing)} — 해석 경고에서 그 줄로 갑니다.`)) : null,
    add,
  );
  rereadNote(note, main);
  return g;
}

/** 다시 읽는 켜고 끄기(선택 기능 — 판재 「꺼진 가공도 그리기」와 아래 공구 경로 부분) */
function optToggle(p: InfoPanel, d: NcDoc, key: OptKey, label: string, hint: string): HTMLElement {
  // 142차: 풀이는 감싼 label(마우스 풍선 글)과 상자 자신에 함께 — 화면 읽기의 설명은 상자 자신의 title 차례(HTML-AAM), 감싼 label의 title은 쓰지 않는다
  const cb = h('input', { type: 'checkbox', title: hint });
  // 선반 모드는 고르지 않았으면 글로 판별한다 — 실제로 읽은 모드를 보인다
  cb.checked = key === 'lathe' ? sceneFeatures(d.scene).lathe : !!d.ncOptions[key];
  cb.addEventListener('change', () => {
    flush();
    p.host.reparse({ ...d.ncOptions, [key]: cb.checked });
  });
  return h('label', { class: 'group-item opt', title: hint }, cb, h('span', { class: 'name' }, label), h('span', { class: 'hint inline' }, '다시 읽음'));
}

/**
 * 127차: 묶음 g의 바로 아래 칸 가운데 풀이(title)가 있는 칸마다 같은 글의 손가락 기기 안내 줄을 그 칸 바로 밑에 둔다.
 * 풀이는 마우스를 올려야 뜨는 풍선 글이라 휴대폰·태블릿에서는 볼 수 없었다(HTML 표준 title 절 — 풍선 글에 포인터 기기가 필요해 손가락만 쓰는 사용자가 빠진다).
 * 안내 줄은 styles.css coarse-only(마우스 기기는 감춘다 — 시작 화면 손가락 안내와 같은 길)라 마우스 기기의 보이는 것은 같고, 풍선 글도 그대로다.
 * 글은 풍선 글과 같아 같은 사전 항목으로 옮겨진다. 값 칸(.v — 잘린 값의 온 글)은 칸 안이라 닿지 않는다.
 * 142차: 그 칸 안의 상자·숫자 칸·고르기 자신에도 같은 title을 둔다 — 화면 읽기의 설명은 aria-describedby → 칸 자신의 title 차례이고(HTML-AAM 설명 계산)
 * 감싼 label·div의 title은 쓰이지 않아 칸에 초점을 두면 풀이를 듣지 못했다. 칸 이름은 aria-label·감싼 label 글이 따로 있어 title은 설명이 된다(풍선 글은 같은 글)
 */
function withTips(g: HTMLElement): HTMLElement {
  for (const el of g.querySelectorAll<HTMLElement>(':scope > [title]')) {
    el.after(h('p', { class: 'hint coarse-only' }, el.title));
    for (const c of el.querySelectorAll('input, select')) c.setAttribute('title', el.title);
  }
  return g;
}

/**
 * 305차(WCAG 3.2.2 입력): 바꾸면 파일을 다시 읽는 고르기·상자 — 다시 읽는 동안 덮개가 초점을 「취소」로 옮기고(182차) 단위·선반·주 프로그램이면 3D 보기를 다시 맞춘다.
 * 그 예고(「바꾸면 파일을 다시 읽습니다.」)가 묶음 끝 풀이 줄뿐이라 화면 읽기로 칸을 지나가면 듣지 못했고, 닫힌 고르기 상자는 브라우저에 따라 ↑↓ 한 번이 곧 바꿈이다 —
 * 칸 설명(aria-describedby)에 칸 풀이(withTips가 둔 바로 밑 손가락 안내 줄 — 있으면, title 설명을 잃지 않게) 다음 그 예고 줄을 잇는다(G13). 고름에 하는 일은 그대로
 */
let noteN = 0;
function rereadNote(note: HTMLElement, ...ctls: Element[]): void {
  if (!note.id) note.id = `info-note-${++noteN}`;
  for (const c of ctls) {
    const tip = c.closest('.prop-group > *')?.nextElementSibling;
    const ids = [note.id];
    if (tip?.classList.contains('coarse-only')) ids.unshift(tip.id || (tip.id = `info-note-${++noteN}`));
    c.setAttribute('aria-describedby', ids.join(' '));
  }
}

/** 607차: 예상 시간에 가속과 감속을 넣었는지, 넣었으면 무엇으로 셈했고 얼마나 늘었는지 */
function paceRows(d: NcDoc, nc: NcPayload): (HTMLElement | null)[] {
  const { pace } = nc;
  if (!pace)
    return [row('가속과 감속', '셈에 넣지 않음'), h('p', { class: 'hint' }, '예상 시간은 적힌 속도로만 셈한 것이라, 잘게 나뉜 곡면이나 모서리가 많은 길에서는 실제보다 짧습니다. 아래 「기계·읽기 설정」에 축 가속도와 모서리를 둥글리는 폭을 넣으면 가속과 감속까지 셈합니다.')];
  return [
    // 값은 줄보다 길어 줄 바꿈이 되는 풀이 줄에
    row('가속과 감속', '셈에 넣음'),
    h('p', { class: 'hint' }, docLate().paceText(nc)),
    row('가속과 감속으로 늘어난 시간', nonZeroDuration(pace.added)),
    ...(pace.widths.length
      ? [
          h('p', { class: 'hint' }, '모서리를 둥글리는 폭을 프로그램이 적어, 적은 폭으로 셈했습니다. 폭마다 처음 적은 줄과 그 폭으로 지난 시간입니다.'),
          ...docLate().moreList(d, 'width', h('div', { role: 'list' }), pace.widths.length, 20, (i) =>
            h('div', { role: 'listitem', 'aria-setsize': pace.widths.length, 'aria-posinset': i + 1 }, row(docLate().widthName(d, pace.widths[i]!), nonZeroDuration(pace.widths[i]!.time), false, true)),
          ),
        ]
      : []),
    ...(pace.unread.length
      ? [row('쓰지 않은 폭 · 정밀도의 줄 수', fmtInt(pace.unread.length)), h('p', { class: 'hint' }, mixSpan(docLate().unreadNote(d), undefined, true))]
      : []),
    ...(pace.left ? [h('p', { class: 'hint' }, `회전축과 함께 돌거나 어느 면인지 모르는 이동 ${fmtInt(pace.left)}개에는 가속을 넣지 않았습니다.`)] : []),
  ];
}

/** 609차: 회전축이 이송을 묶는 줄들 — 누르면 그 줄로(이어진 줄이면 다시 누를 때 가장 느린 줄로) */
function heldGroup(p: InfoPanel, d: NcDoc, turning: NcTurning): HTMLElement {
  const runs = docLate().heldRuns(d.nc!);
  const li = (i: number): HTMLElement => {
    const [line, count, part, low] = runs[i]!;
    const to = low === line ? [line] : [line, low];
    const btn = h(
      'button',
      { class: 'warn-item', type: 'button', title: to.length > 1 ? '누르면 그 줄로(다시 누르면 가장 느린 줄로)' : '누르면 그 줄로' },
      mixSpan(lineAtLabel(d, line), 'ln'),
      h('span', { class: 'msg' }, count > 1 ? `이어진 ${fmtInt(count)}줄, 가장 느린 곳은 적힌 이송의 ${docLate().heldPart(part)}%` : `적힌 이송의 ${docLate().heldPart(part)}%`),
    );
    btn.addEventListener('click', () => {
      warnTop.set(d, p.body.scrollTop);
      p.gotoWarning({ text: `held ${line}`, line, lines: to });
    });
    return h('li', {}, btn);
  };
  return group(
    `회전축이 이송을 묶는 블록 ${fmtInt(turning.held)}개`,
    h('p', { class: 'hint' }, `적힌 이송으로 가려면 회전축이 급속 ${fmtNum(turning.rapid)}도/분보다 빨리 돌아야 하는 곳입니다. 회전축에 맞춰 이송이 떨어집니다.`),
    ...docLate().moreList(d, 'held', h('ul', { class: 'warn-list' }), runs.length, 20, li),
  );
}

/** 608차: 회전축이 직선 축보다 오래 돌아 늘어난 시간과 넣지 못한 것 */
const turnRows = (d: NcDoc, nc: NcPayload): HTMLElement[] =>
  nc.turning
    ? [
        ...(nc.turning.time > 0 ? [row('회전축이 더 오래 도는 시간', nonZeroDuration(nc.turning.time))] : []),
        // 609차: 회전축의 급속을 몰라도 기계의 값과 견줄 수 있게
        ...(nc.turning.peak > 0 ? [row(mix`${'이송에 드는 가장 빠른 회전'} · ${lineAtLabel(d, nc.turning.peakLine)}`, `${fmtNum(Math.round(nc.turning.peak))}도/분`, false, true)] : []),
        ...docLate().turnNotes(nc).map((t) => h('p', { class: 'hint' }, t)),
      ]
    : [];

/** 정보 탭의 공구 경로 부분(d.nc가 있을 때) */
export function ncInfo(p: InfoPanel, d: NcDoc): void {
  const nc = d.nc!;
  const u = unitLabel(d.scene.units);
  const f = sceneFeatures(d.scene);
  if (nc.kind === 'gcode') {
    const dialect = h('select', { class: 'select', 'aria-label': 'G-code 형식' });
    dialect.append(h('option', { value: 'auto' }, `자동 (${NC_DIALECT_NAMES[nc.dialect]})`));
    for (const k of G_DIALECTS) dialect.append(h('option', { value: k }, NC_DIALECT_NAMES[k]));
    dialect.value = d.ncOptions.dialect ?? 'auto';
    const units = h('select', { class: 'select', 'aria-label': '기본 단위' });
    units.append(h('option', { value: 'mm' }, 'mm'), h('option', { value: 'inch' }, 'inch'));
    units.value = d.ncOptions.units ?? 'mm';
    const apply = () => p.host.reparse({ ...d.ncOptions, dialect: dialect.value as NcDialect | 'auto', units: units.value as 'mm' | 'inch' });
    dialect.addEventListener('change', apply);
    units.addEventListener('change', apply);
    const note = h('p', { class: 'hint' }, '바꾸면 파일을 다시 읽습니다.');
    const sets = withTips(
      group(
        '해석 설정',
        h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, 'G-code 형식'), dialect),
        f.lathe && nc.latheSystem ? latheSystemRow(p.host, d, nc.latheSystem) : null,
        h('label', { class: 'prop-row edit', title: 'G20/G21이 없을 때 쓰는 단위' }, h('span', { class: 'k' }, '기본 단위'), units),
        nc.notices.some((n) => n.kind === 'haas-calls') ? haasCallsRow(p.host, nc.notices.find((n) => n.kind === 'haas-calls')!) : null,
        nc.notices.some((n) => n.kind === 'mach-dwell') ? machDwellRow(p.host, d, nc.notices.find((n) => n.kind === 'mach-dwell')!) : null,
        optToggle(p, d, 'integerUnits', '소수점 없는 값 = 최소 단위', 'Fanuc 매개변수 DPI = 0 꼴: X12500을 12.5 mm(inch는 X12500 = 1.25)로 읽습니다. A·B·C는 0.001도.'),
        note,
      ),
    );
    // 306차: 칸 묶음(이름 = 묶음 제목)
    fieldGroup(sets);
    // 305차: 고르기 셋(G-code 형식·선반 G 코드 체계·기본 단위)의 설명에 예고 줄(상자는 이름에 「다시 읽음」)
    rereadNote(note, ...sets.querySelectorAll('select'));
    p.body.append(sets);
  }
  // 선택 기능: 반경 보정 경로·선반·회전축
  const opts: HTMLElement[] = [];
  if (f.compRunCount > 0 || d.ncOptions.comp) {
    opts.push(
      optToggle(
        p,
        d,
        'comp',
        '보정 경로 보기',
        f.lathe
          ? `선반 공구 끝 R 보정(G41/G42) 구간 ${fmtInt(f.compRunCount)}곳의 경로를 묶음 "보정 경로"(분홍 실선)로 그립니다. 공구 방향(1~8)이 있으면 가상 공구 끝, 없거나 9면 노즈 반지름 중심 경로입니다. 프로그램 경로는 그대로입니다.`
          : `반경 보정(${nc.kind === 'heidenhain' ? 'RL/RR' : 'G41/G42'}) 구간 ${fmtInt(f.compRunCount)}곳의 공구 중심 경로를 묶음 "보정 경로"(분홍 실선)로 그립니다. 프로그램 경로는 그대로입니다.`,
      ),
    );
    // 148차: 구간마다 그 줄(선반이면 바로 밑 공구 방향 줄과 함께)을 role=listitem 칸에 담아 role=list로 묶는다 — 화면 읽기 프로그램이 몇 구간인지·몇째인지 듣게(135차 감사 표 3).
    // div에 WAI-ARIA list·listitem을 두어 ul·li의 들여쓰기·글머리표를 지울 스타일시트가 들지 않는다(SKP 156차와 같은 길). 묶음에 상자·안내 줄·선반 공구 표가 섞여 묶음 자신을
    // 목록으로 할 수 없어 감싼다. 감싼 칸은 블록 div이고 묶음(section)·정보 탭 몸통은 블록, 묶음·줄을 자식·형제 결합자로 꾸미는 규칙이 없고 줄은 바깥 여백이 없어 모양은 그대로다
    const runs = f.compRuns;
    if (runs?.length) {
      const run = (i: number): HTMLElement => {
        const r = runs[i]!;
        const v = r.computed ? `반지름 ${fmtNum(r.radius)} ${u}${r.source ? ` (${r.source})` : ''}` : Number.isFinite(r.radius) ? '이동 없음' : '반지름 모름 — 그리지 않음';
        // 줄 이름(작업 파일 이름은 파일 글)
        const el = row(mix`${lineAtLabel(d, r.line)} ${r.side === 1 ? '왼쪽' : '오른쪽'}`, v);
        // 출처(G10 T1 반지름·선반 공구 표 T1 등)는 따로 옮겨지게 조각으로 — 보이는 글은 같다. 풍선 글(title)은 통째로 옮겨져 출처가 한국어로 남으므로 뺀다(30차)
        if (r.computed && r.source) {
          const ve = el.querySelector('.v')!;
          ve.replaceChildren(`반지름 ${fmtNum(r.radius)} ${u}`, ' (', h('span', {}, r.source), ')');
          ve.removeAttribute('title');
        }
        // 338차: 20개까지만 그려 화면 낭독기는 「목록 20개」로 들었다(전체 구간 수는 상자 풀이뿐) — 항목마다 전체 구간 수·자리
        const item = h('div', { role: 'listitem', 'aria-setsize': runs.length, 'aria-posinset': i + 1 }, el);
        // 선반: 공구 방향(값과 출처를 따로 — 출처 글이 따로 옮겨지게). 306차: 이름·값 짝(pair)
        if (r.tool !== undefined)
          item.append(
            pair(h(
              'div',
              { class: 'prop-row' },
              h('span', { class: 'k' }, '공구 방향'),
              r.orientation !== undefined && r.orientation > 0
                ? h('span', { class: 'v' }, tipLabel(r.orientation, nc.dialect), ' · ', h('span', {}, r.orientationSource ?? ''))
                : h('span', { class: 'v' }, '모름 — 노즈 중심'),
            )),
          );
        return item;
      };
      for (const el of docLate().moreList(d, 'comp', h('div', { role: 'list' }), runs.length, 20, run)) if (el) opts.push(el);
    }
    if (f.lathe && runs) for (const el of latheToolRows(p.host, runs, nc.dialect)) opts.push(el);
  }
  if (nc.kind === 'gcode') {
    opts.push(optToggle(p, d, 'lathe', '선반 모드', 'G18 평면, X를 지름으로(LinuxCNC는 G7부터), U·W 증분, G90/G94·G70~G76 선반 사이클로 읽고 XZ 단면(회전축 Z)으로 그립니다.'));
    if (f.rotaryAxes || d.ncOptions.rotary) opts.push(optToggle(p, d, 'rotary', '회전축 감기', 'A·B·C 각을 X·Y·Z축 둘레로 감아 공작물 기준 공구 끝 경로를 그립니다(회전 중심 = 원점, G43.4 동안은 감지 않음).'));
  }
  // 306차: 칸 묶음(이름 = 묶음 제목 — 상자·선반 공구 표 칸이 하나뿐이어도 같은 묶음)
  if (opts.length) p.body.append(fieldGroup(withTips(group('보기 선택', ...opts))));
  const path = (st = nc.stats): HTMLElement =>
    group(
      '공구 경로',
      row('G-code 형식 · 단위', `${nc.kind === 'heidenhain' ? 'Heidenhain 대화식' : NC_DIALECT_NAMES[nc.dialect]}${f.lathe ? ' · 선반' : ''} · ${nc.units}`),
      row('줄 · 실행 블록', `${fmtInt(nc.source.lineCount)} · ${fmtInt(st.blocks)}`),
      row('이동', fmtInt(st.moveCount)),
      row('이송 길이', `${sumText(st.feedLength, u)} ${u}`),
      row('급속 길이', `${sumText(st.rapidLength, u)} ${u}`),
      row('예상 시간', formatDuration(st.time)),
      ...docLate().timeNotes(nc).map((t) => h('p', { class: 'hint' }, t)),
      ...turnRows(d, nc),
      ...paceRows(d, nc),
      row('이송 · 급속 · 휴지', `${formatDuration(st.feedTime)} · ${formatDuration(st.rapidTime)} · ${formatDuration(st.dwellTime)}`),
      // 384차: 시간 셈에 쓰는 값 그대로 길이 자리(mm 3·인치 4)까지 — 전에는 정수 글이라 설정 12000.5 mm/분이 「12,001」, 인치 프로그램의 393.7007874가 「394」
      row('급속 속도(계산용)', `${fmtNum(st.rapidFeed)} ${u}/분`),
      row('공구 교환 · 원호 · 구멍', `${fmtInt(st.toolChanges)} · ${fmtInt(st.arcCount)} · ${fmtInt(st.holeCount)}`),
      // 385차: 0보다 클 때만 그리는 행이라 0.1초 반올림이 0이 되는 합도 0이 아닌 글로(nonZeroDuration) — 전에는 0.02초가 「0:00.0」
      st.toolChangeTime > 0 ? row('공구 교환 시간', nonZeroDuration(st.toolChangeTime)) : null,
    );
  // 622차: 시간만 다시 쟀으면(반경 보정) 이 묶음만 새로
  const times = path();
  times.dataset.times = '';
  times.addEventListener('retime', () => times.replaceChildren(...path().childNodes));
  p.body.append(times);
  if (nc.turning?.held) p.body.append(heldGroup(p, d, nc.turning));
  // 305차: 선반 공구 표 방향 고르기(보기 선택 묶음 — 기계·읽기 설정에 기억하고 다시 읽음)의 예고는 기계·읽기 설정 풀이 줄
  p.body.append(settingsGroup(p.host, p.body.querySelectorAll('.sim-pair select'), f.lathe, f.rotaryAxes, nc.dialect === 'haas'));
}

/**
 * 숫자 칸 값: 빈 칸 null, 받는 수(유한하고 ok)면 그 수, 읽지 못한 글(validity.badInput — 쉼표 소수 등, 브라우저가 빈 값으로 돌림)·받지 않는 수는 undefined(걸지 않음).
 * 168차: 전에는 그런 값을 빈 칸처럼 null로 걸어 기억한 값을 말없이 지우고 다시 읽었다(WCAG 3.3.1) — 이제 칸에 aria-invalid="true"(받는 값·빈 칸이면 거둠)를 두고
 * 칸 글은 친 그대로 둔다.
 * 229차(WCAG 3.3.1·3.3.3): 칸 title 풀이(142차)는 받는 꼴을 말하지 않아(「비우면 10000 mm/분」 등) 무엇이 틀렸는지 글이 없었다(눈에는 색·굵기, 화면 읽기에는 「틀림」뿐) —
 * 받지 않는 값이면 받는 꼴 글(msg — ok와 같은 말)을 그 칸이 든 설정 줄 바로 밑 풀이 줄에 두고 칸의 aria-describedby로 잇는다(fieldError)
 */
export function readNum(el: HTMLInputElement, msg: string, ok: (n: number) => boolean = () => true, range?: NumRange): number | null | undefined {
  const t = el.value.trim();
  const n = t === '' ? null : Number(t);
  const bad = el.validity.badInput || (n !== null && !(Number.isFinite(n) && ok(n)));
  // 502차: ok는 받아도 칸의 뜻 있는 범위 밖이면 범위 글(그 글로는 맞지 않는 값만 — 0 이하·음수는 msg 그대로)
  const why = bad ? msg : n !== null && range && (n < range[0] || n > range[1]) ? range[2] : null;
  fieldError(el, why);
  const k = numName.get(el);
  if (k && why && !el.validity.badInput) typed.set(k, [el.value, why]);
  else if (k) typed.delete(k);
  return why ? undefined : n;
}

/** 229차: 받는 꼴 글(readNum ok와 같은 말 — 깎기 조각 sim.ts에 같은 원문) */
const NUM_POS = '0보다 큰 수를 넣으십시오.';
const NUM_NONNEG = '0 이상의 수를 넣으십시오.';
export const NUM_ANY = '-12.5처럼 수를 넣으십시오.';
/**
 * 502차: 칸의 뜻 있는 범위(최소·최대·범위 글) — HTML number의 min·max(밖이면 rangeUnderflow·rangeOverflow)를 칸에 두고, 밖이면 틀림 표시와 받는 범위 글
 * (WCAG 3.3.1 이해 문서: 앱이 범위에 묶어도 오류는 알린다 · 3.3.3). 280차는 급속 속도 1e-39·공구 교환 1e39를 받아 시간표를 float32 끝값으로 묶었다.
 * 값은 원칙 — 물리적으로 뜻 있는 넉넉한 끝(급속 1 km/분·공구 교환 1시간).
 */
type NumRange = readonly [min: number, max: number, msg: string];
const NUM_RAPID = '1~1,000,000 사이의 수를 넣으십시오.';
const NUM_CHANGE = '0~3,600 사이의 수를 넣으십시오.';
/** 607차: 귀를 둥글리는 폭 */
const NUM_ROUND = '0~10 사이의 수를 넣으십시오.';
const NUM_DIA = '0.01~100,000 사이의 수를 넣으십시오.';
/**
 * 503차: 같은 꼴로 좌표 칸(G54 원점·G28 기준점·허용 범위 — 기계 좌표 mm) ±100,000(100 m — 가장 큰 공작 기계 축 이동 수십 m보다 넉넉)과
 * 선반 노즈 R 0~100 mm(인서트 노즈 반지름 수 mm보다 넉넉 — 0 이하는 받는 꼴 글 그대로). 전에는 Number.MAX_VALUE 같은 값도 받았다
 */
const NUM_COORD = '-100,000~100,000 사이의 수를 넣으십시오.';
const NUM_NOSE = '0~100 사이의 수를 넣으십시오.';
export const COORD_RANGE: NumRange = [-1e5, 1e5, NUM_COORD];
const NOSE_RANGE: NumRange = [0, 100, NUM_NOSE];
let errN = 0;
/** 563차: 칸의 늘 있는 설명(aria-describedby — 선반 X의 지름 줄). 오류 글이 붙어 있는 동안만 그 글로 바꾸고, 거두면 되돌린다 */
const baseDesc = new WeakMap<Element, string>();
/** 502차: 풀이 줄(num-err)이 지금 보이는 원문 */
const errMsg = new WeakMap<Element, string>();

/**
 * 307차(WCAG 3.3.7 — 받지 않은 글): 숫자 칸 → 칸 원문 이름(만들 때 — 번역층이 옮기기 전), 문서 → 원문 이름 → [받지 않은 친 글, 받는 꼴 글].
 * 위 값 읽기가 적고(받는 값·읽지 못한 글이면 지움) renderTab이 다시 그린 같은 이름 칸에 오류 글과 함께 되놓는다(걸지 않음) — 전에는 다른 칸을 바꿔 다시 읽거나
 * 탭을 바꿨다 오거나 언어를 바꿔 다시 그리면 기억한 값으로 돌아가고 오류 글도 사라져(넣으려던 값이 들어간 것처럼 보임) 다시 쳐야 했다.
 * 같은 문서를 보는 동안만(문서마다 — 문서를 쥐지 않게 WeakMap), 「기본값으로」면 비운다
 */
const numName = new WeakMap<Element, string>();
const typedOf = new WeakMap<NcDoc, Map<string, [string, string]>>();
let typed = new Map<string, [string, string]>();

/**
 * 577차(576차 깎기 탭 — sim.ts leaving과 같은 꼴): 숫자 칸에 값을 치고 Tab·다른 칸 누름으로 나가면 브라우저가 초점을 옮기기 전에 change를 낸다. 그 자리에서 값을 걸면
 * 다시 읽어 탭을 새로 그려, 옮겨 가려던 칸이 떼어져 초점이 문서로 빠지고 누른 상자·버튼의 click은 오지 않았다. 나가는 중이면 초점이 옮겨 간 다음 차례에,
 * 누르고 있으면 뗀(click까지) 다음 차례에 건다 — 그 사이 누른 설정 상자와 한 번에(다시 읽기가 둘이 되지 않게). Enter처럼 칸에 머무는 change는 전처럼 바로
 */
let leaving = false;
let press = false;
let later: ((s: NcSettings) => NcSettings)[] = [];
let laterHost: PanelHost | null = null;
/** 기다리던 값을 지금 건다(「기본값으로」·다시 읽는 상자처럼 값보다 뒤에 걸려야 하는 누름이 먼저 부른다) */
function flush(): void {
  const runs = later;
  later = [];
  leaving = false;
  if (runs.length) laterHost!.setSettings(runs.reduce((s, f) => f(s), laterHost!.settings));
  laterHost = null;
}
function settle(): void {
  if (!press && later.length)
    window.setTimeout(() => {
      if (!press) flush();
    });
}
function commit(host: PanelHost, change: (s: NcSettings) => NcSettings): void {
  if (!leaving) return host.setSettings(change(host.settings));
  later.push(change);
  laterHost = host;
  settle();
}
const leave = (e: Event): void => {
  const key = e.type === 'keydown';
  press = e.type === 'pointerdown' && !(e as PointerEvent).button;
  if (key || e.type === 'pointerdown') {
    const el = document.activeElement;
    leaving = (key ? (e as KeyboardEvent).key === 'Tab' : e.target !== el) && !!el && numName.has(el);
  }
  settle();
};
/** 숫자 칸을 만들 때마다 — 같은 듣개라 문서에는 하나만 남는다 */
const watchLeave = (): void => ['keydown', 'pointerdown', 'pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, leave, true));

/**
 * 229차: 칸의 오류 글 줄 — msg면 aria-invalid와 함께 그 칸이 든 설정 줄(.prop-row) 바로 밑에 보이는 풀이 줄(원문 — 화면 번역층이 옮긴다)을 두고 aria-describedby로 잇는다.
 * 한 줄의 여러 칸(G54 원점 X·Y·Z)은 한 줄을 함께 쓴다. 받는 값이면 그 칸의 aria-invalid·aria-describedby를 거두고, 줄의 칸이 모두 받는 값이면 줄도 거둔다.
 * 알림 역할은 두지 않는다 — 원문을 넣은 뒤 번역층이 옮기면 한국어가 먼저 읽힌다(칸으로 돌아오면 이름·틀림·받는 꼴이 읽힘)
 */
export function fieldError(el: HTMLInputElement, msg: string | null): void {
  const row = el.closest('.prop-row')!;
  const next = row.nextElementSibling;
  let p = next?.classList.contains('num-err') ? next : null;
  if (msg) {
    el.setAttribute('aria-invalid', 'true');
    if (!p) row.after((p = h('p', { class: 'hint num-err', id: `info-err-${++errN}` }, msg)));
    // 502차: 한 칸에 글이 둘(받는 꼴·범위)이 되어 남은 풀이 줄의 글도 바꾼다(번역층은 원문으로 다시 옮김)
    else if (errMsg.get(p) !== msg) p.textContent = msg;
    errMsg.set(p, msg);
    el.setAttribute('aria-describedby', p.id);
    return;
  }
  el.removeAttribute('aria-invalid');
  const base = baseDesc.get(el);
  if (base) el.setAttribute('aria-describedby', base);
  else el.removeAttribute('aria-describedby');
  if (p && !row.querySelector('[aria-invalid]')) p.remove();
}

/** 579차: 5축 기계 구조(NcMachineOptions.axes5와 고르기 글) — 흔한 꼴부터 */
const AXES5: readonly (readonly [string, string])[] = [
  ['', '정하지 않음'],
  ['table-AC', '테이블 둘 — A가 C를 실음'],
  ['table-BC', '테이블 둘 — B가 C를 실음'],
  ['head-CA', '머리 둘 — C가 A를 실음'],
  ['head-CB', '머리 둘 — C가 B를 실음'],
  ['mixed-BC', '머리 B · 테이블 C'],
  ['mixed-AC', '머리 A · 테이블 C'],
  ['mixed-AB', '머리 A · 테이블 B'],
  ['mixed-BA', '머리 B · 테이블 A'],
  ['table-AB', '테이블 둘 — A가 B를 실음'],
  ['table-BA', '테이블 둘 — B가 A를 실음'],
  ['head-AB', '머리 둘 — A가 B를 실음'],
  ['head-BA', '머리 둘 — B가 A를 실음'],
];

/** 579차: 5축 기계 구조 고르기와(골랐으면) 두 축의 도는 쪽·그 구조에서 A30 C90 같은 각의 공구 방향 */
function axes5Rows(value: string, onSet: (v: string) => void): { rows: HTMLElement[]; ctls: Element[] } {
  const kin = kinOf(value);
  const [base, flips] = kin ? [value.replace(/^(\w+-\w+).*/, '$1'), value.split('-')[2] ?? ''] : ['', ''];
  const sel = h('select', { class: 'select', 'aria-label': '5축 기계 구조' }, ...AXES5.map(([v, t]) => h('option', { value: v }, t)));
  sel.value = base;
  sel.addEventListener('change', () => onSet(sel.value));
  const tip = '공구 끝점 제어(G43.4·G234·TRAORI·M128·TCPM) 동안 적힌 회전축 각을 이 기계의 공구 방향으로 바꿔 3D의 공구를 기울입니다. 경로는 바뀌지 않습니다. 정하지 않으면 똑바로 세워 그립니다.';
  const rows: HTMLElement[] = [h('label', { class: 'prop-row edit', title: tip }, h('span', { class: 'k' }, '5축 기계 구조'), sel)];
  const ctls: Element[] = [sel];
  if (!kin) return { rows, ctls };
  const two = [...'ABC'].filter((_, k) => k === kin.outer || k === kin.inner);
  for (const c of two) {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = flips.includes(c);
    cb.addEventListener('change', () => {
      const next = two.filter((x) => (x === c ? cb.checked : flips.includes(x))).join('');
      onSet(next ? `${base}-${next}` : base);
    });
    rows.push(h('label', { class: 'group-item opt', title: '+ 각은 공작물에서 본 공구가 그 축 둘레로 오른손 방향으로 도는 쪽입니다(테이블은 그 반대로 돎). 기계가 거꾸로 돌면 켜십시오.' }, cb, h('span', { class: 'name' }, `${c}축 도는 쪽 반대로`)));
    ctls.push(cb);
  }
  // 부호를 눈으로 맞춰 볼 보기 하나: 안쪽 축 30도, 바깥 축 90도
  const at = [0, 0, 0];
  at[kin.outer] = 90;
  at[kin.inner] = 30;
  const deg = two.map((c) => c + at['ABC'.indexOf(c)]).join(' ');
  rows.push(h('p', { class: 'hint' }, `예: ${deg}에서 자루 쪽은 (${fmtPt(kinDir(kin, at))})`));
  return { rows, ctls };
}

/** 기계·읽기 설정(앱 전체, 이 브라우저에 기억): 바꾸면 지금 프로그램을 다시 읽는다. 305차: also = 이 설정에 기억하고 다시 읽는 다른 묶음의 칸(선반 공구 방향) */
function settingsGroup(host: PanelHost, also: Iterable<Element> = [], lathe = false, rotary = false, haas = false): HTMLElement {
  const s = host.settings;
  // 563차: 562차부터 기계 좌표·허용 범위의 X를 선반에서 지름으로 읽는데 칸 어디에도 그 말이 없었다 — 선반 문서면 네 줄 바로 위에 늘 보이는 줄로(풍선 글은 손가락 기기에서 볼 수 없다).
  // X를 넣어 둔 사람(562차 전에는 반지름이었다)에게는 고칠 길도 한 줄 안에
  const diaNote = lathe
    ? h('p', { class: 'hint' }, [s.offsetMm, s.referenceMm, s.limitMin, s.limitMax].some((v) => v[0]) ? '선반에서는 아래 네 줄의 X를 지름으로 읽습니다. 반지름으로 넣어 둔 값이면 두 배로 고치십시오.' : '선반에서는 아래 네 줄의 X를 지름으로 읽습니다.')
    : null;
  // 305차: 다시 읽는 상자(공구 크기 표시는 해석 옵션이 아니라 다시 읽지 않음 — settings.ts settingsOpenOptions)
  const rereads: Element[] = [...also];
  const set = (patch: Partial<NcSettings> | ((s: NcSettings) => Partial<NcSettings>)): void => commit(host, (was) => ({ ...was, ...(typeof patch === 'function' ? patch(was) : patch) }));
  // signed(119차 — 기계 좌표·허용 범위): 음수를 쳐 넣으므로 소수 자판(inputmode="decimal" — 음수 기호를 약속하지 않음)을 두지 않고
  // type="number"에 맞춰 브라우저가 자판을 고르게 한다. 0보다 큰 값만 쓰는 칸은 소수 자판 그대로. ok = 받는 수(168차 readNum)
  const numIn = (v: number | null, label: string, onSet: (n: number | null) => void, placeholder = '', signed = false, ok?: (n: number) => boolean, msg = NUM_ANY, range?: NumRange): HTMLInputElement => {
    const el = h('input', { type: 'number', step: 'any', inputmode: signed ? null : 'decimal', class: 'num-input', 'aria-label': label, placeholder, min: range ? String(range[0]) : null, max: range ? String(range[1]) : null });
    numName.set(el, label);
    watchLeave();
    el.value = v === null ? '' : String(v);
    el.addEventListener('change', () => {
      const n = readNum(el, msg, ok, range);
      if (n !== undefined) onSet(n);
    });
    return el;
  };
  const one = (label: string, hint: string, v: number | null, onSet: (n: number | null) => void, placeholder: string, ok: (n: number) => boolean, msg: string, range?: NumRange): HTMLElement =>
    h('label', { class: 'prop-row edit', title: hint }, h('span', { class: 'k' }, label), numIn(v, label, onSet, placeholder, false, ok, msg, range));
  // range가 없으면 좌표(음수도)
  const tri = (label: string, hint: string, key: 'offsetMm' | 'referenceMm' | 'limitMin' | 'limitMax' | 'accelMm' | 'rotaryDiaMm', range?: NumRange, axes = 'XYZ'): HTMLElement =>
    h(
      'div',
      { class: 'prop-row edit', title: hint },
      h('span', { class: 'k' }, label),
      h(
        'span',
        { class: 'xyz-input' },
        ...[0, 1, 2].map((a) =>
          numIn(
            s[key][a]!,
            `${label} — ${axes[a]}`,
            (n) =>
              set((was) => {
                const v = [...was[key]] as NcSettings[typeof key];
                v[a] = n;
                return { [key]: v };
              }),
            axes[a]!,
            !range,
            range && ((n) => n > 0),
            range ? NUM_POS : NUM_ANY,
            range ?? COORD_RANGE,
          ),
        ),
      ),
    );
  const check = (label: string, hint: string, key: 'blockDelete' | 'checkToolNumbers' | 'dogleg' | 'toolSize'): HTMLElement => {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = s[key];
    cb.addEventListener('change', () => set({ [key]: cb.checked }));
    if (key !== 'toolSize') rereads.push(cb);
    return h('label', { class: 'group-item opt', title: hint }, cb, h('span', { class: 'name' }, label));
  };
  const reset = h('button', { type: 'button', class: 'btn small' }, '기본값으로');
  // 252차: 모두 기본값이 뜻이라 통째로(다른 탭이 바꾼 칸도) — 칸 하나 바꾸기는 그 칸만 기억(setSettings)
  // 303차(실수 회복): 잘못 누른 한 번이 넣어 둔 원점·기준점·허용 범위·선반 공구 표를 말없이 지웠다 — 「되돌리기」(dom.ts undoToast)는 기본값과 달랐던 칸만
  // 지금 설정 위에 되돌린다(그 사이 다른 탭이 바꾼 다른 칸은 둠 — 252차 바꾼 칸만 기억). 이미 기본값이면 잃은 것이 없어 알리지 않는다
  reset.addEventListener('click', () => {
    flush();
    typed.clear();
    const d = defaultSettings();
    const back = Object.entries(host.settings).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(d[k as keyof NcSettings]));
    host.setSettings(d, true);
    if (back.length) undoToast('기계·읽기 설정을 기본값으로 돌렸습니다.', () => host.setSettings({ ...host.settings, ...Object.fromEntries(back) }));
  });
  // 579차: 회전축 낱말이 있는 밀링 프로그램에만(그 밖의 프로그램 화면은 그대로)
  const five = rotary && !lathe ? axes5Rows(s.axes5, (axes5) => set({ axes5 })) : { rows: [], ctls: [] };
  for (const c of five.ctls) rereads.push(c);
  const accel = tri('축 가속도(mm/s²)', '기계의 축마다 낼 수 있는 가속도. 모서리를 둥글리는 폭과 함께 넣으면 예상 시간에 가속과 감속을 넣습니다. Y와 Z를 비우면 X와 같습니다. 기계의 설정 값을 넣으십시오(GRBL이면 $120 ~ $122).', 'accelMm', [1, 1e6, NUM_RAPID]);
  const round = one('모서리를 둥글리는 폭(mm)', '꺾인 자리를 멈추지 않고 지날 때 길에서 벗어나도 되는 거리입니다(GRBL이면 $11). 0이면 꺾인 자리마다 멈춥니다.', s.cornerMm, (n) => set({ cornerMm: n }), '', (n) => n >= 0, NUM_NONNEG, [0, 10, NUM_ROUND]);
  // 하나만 넣었으면 시간이 그대로인 까닭을 말한다(모자란 값을 짐작해 셈하지 않는다)
  const partly = h('p', { class: 'hint' });
  const need = (): void => {
    const [x, , , w] = [accel, round].flatMap((el) => [...el.querySelectorAll('input')].map((i) => i.value !== ''));
    partly.hidden = x === w;
    partly.textContent = x === w ? '' : x ? '모서리를 둥글리는 폭도 넣어야 예상 시간에 가속과 감속을 넣습니다.' : 'X의 가속도도 넣어야 예상 시간에 가속과 감속을 넣습니다.';
  };
  for (const el of [accel, round]) el.addEventListener('change', need);
  need();
  const note = h('p', { class: 'hint' }, '바꾸면 파일을 다시 읽습니다. 이 브라우저에 기억합니다.');
  const g = withTips(
    group(
      '기계·읽기 설정',
      one('급속 속도(mm/분)', '시간 계산에 쓰는 급속 속도. 비우면 10000 mm/분(inch 프로그램은 400 inch/분). 비스듬한 급속은 움직인 거리를 이 속도로 나눕니다(축마다 따로 가는 기계면 도그레그 급속을 켬).', s.rapidFeedMm, (n) => set({ rapidFeedMm: n && n > 0 ? n : null }), '10000', (n) => n > 0, NUM_POS, [1, 1e6, NUM_RAPID]),
      rotary
        ? one('회전축 급속(도/분)', '테이블이나 머리를 급속으로 돌리는 속도. 넣으면 회전축만 도는 블록(색인)과 직선 축보다 오래 도는 블록의 시간을 셈합니다. 공구가 함께 가는 이송에서는 회전축이 이송을 묶는 줄도 말합니다. 비우면 그 시간을 빼고 몇 블록인지 말합니다. 기계에 분당 회전수로 적혀 있으면 360을 곱한 값입니다.', s.rotaryRapid, (n) => set({ rotaryRapid: n }), '', (n) => n > 0, NUM_POS, [1, 1e6, NUM_RAPID])
        : null,
      rotary && haas && !lathe
        ? tri('회전축 지름(mm)', 'Haas의 이송은 늘 길이/분이라, 회전축만 도는 블록은 깎는 자리의 지름을 알아야 시간을 셈합니다. 기계의 설정 34(4축)와 79(5축)에 넣은 지름을 그 축의 칸에 넣으십시오.', 'rotaryDiaMm', [0.01, 1e5, NUM_DIA], 'ABC')
        : null,
      one('공구 교환 시간(초)', '공구를 한 번 바꿀 때마다 예상 시간에 더합니다.', s.toolChangeSec, (n) => set({ toolChangeSec: n && n > 0 ? n : null }), '0', (n) => n >= 0, NUM_NONNEG, [0, 3600, NUM_CHANGE]),
      accel,
      round,
      partly,
      check('블록 건너뛰기(/) 켬', '"/"로 시작하는 블록을 실행하지 않습니다(기계의 블록 건너뛰기 스위치를 켠 것과 같음).', 'blockDelete'),
      check('H·D 번호 확인', '공구 길이 보정 H·반경 보정 D 번호가 공구 번호와 다르면 경고합니다.', 'checkToolNumbers'),
      check('도그레그 급속', '여러 축 급속을 축마다 같은 속도로 함께 가다 짧은 축부터 멈추는 꺾인 길로 그리고, 가장 긴 축 이동으로 시간을 셉니다.', 'dogleg'),
      ...five.rows,
      diaNote,
      tri('G54 원점의 기계 좌표(mm)', '세 축을 모두 넣으면 G53·M91 값과 G28·G30 기준점을 실제 위치로 그립니다(없으면 공구 축만 안전 높이로 추정).', 'offsetMm'),
      tri('G28 기준점 기계 좌표(mm)', 'G54 원점의 기계 좌표와 함께 씁니다. 빈 칸은 0.', 'referenceMm'),
      tri('허용 범위 최소(mm)', '작업 좌표(G54) 기준. 벗어나는 이동을 경고합니다. 빈 칸은 제한 없음.', 'limitMin'),
      tri('허용 범위 최대(mm)', '작업 좌표(G54) 기준. 벗어나는 이동을 경고합니다. 빈 칸은 제한 없음.', 'limitMax'),
      check('공구를 실제 크기로 표시', '재생 중 공구 표시를 주석·공구 정의에서 읽은 지름 크기로 그립니다(모양은 공구 이름: 볼·드릴·엔드밀).', 'toolSize'),
      note,
      reset,
    ),
  );
  // 305차: 다시 읽는 상자·고르기의 설명에 예고 줄(숫자 칸은 쳐 넣고 Enter·떠남에 걸고, 설명 칸은 229차 오류 글이 쓴다 — 둠)
  rereadNote(note, ...rereads);
  if (diaNote) {
    const xs = [...g.querySelectorAll('.xyz-input > :first-child')].filter((el) => !accel.contains(el));
    rereadNote(diaNote, ...xs);
    for (const el of xs) baseDesc.set(el, el.getAttribute('aria-describedby')!);
  }
  // 306차: 칸 묶음(이름 = 묶음 제목)
  return fieldGroup(g);
}

/** 566차: 공구 끝 방향(LinuxCNC 번호 1~9) → 그 컨트롤러의 번호와 공구 끝이 향한 쪽(「3 · X− Z−」 — 컨트롤러마다 번호가 달라 쪽을 함께 적는다. 9는 노즈 중심이라 번호만) */
const TIP_SIDE = ['', 'X+ Z−', 'X+ Z+', 'X− Z+', 'X− Z−', 'Z−', 'X+', 'Z+', 'X−'];
function tipLabel(n: number, dialect: NcDialect): string {
  const no = usesFanucTip(dialect) ? fanucTip(n) : n;
  return TIP_SIDE[n] ? `${no} · ${TIP_SIDE[n]}` : String(no);
}

/**
 * 선반 공구 표(보정 구간이 쓰는 공구마다 노즈 반지름 mm·LinuxCNC 공구 방향) — 파일에 값이 없을 때 쓴다.
 * 기계·읽기 설정에 기억하고, 바꾸면 다시 읽는다. 520차: 공구 12개 한도를 거뒀다(13번째 공구부터 값을 넣을 칸이 없었다)
 */
function latheToolRows(host: PanelHost, runs: readonly { tool?: number }[], dialect: NcDialect): HTMLElement[] {
  const keys = [...new Set(runs.map((r) => r.tool).filter((t): t is number => t !== undefined && t >= 0))].sort((a, b) => a - b);
  if (!keys.length) return [];
  const save = (key: number, radiusMm: number | undefined | null, orientation: number | null): void =>
    commit(host, (s) => {
      const all = { ...s.latheTools };
      const c = cleanLatheTool({ radiusMm: radiusMm === undefined ? (all[key]?.radiusMm ?? null) : radiusMm, orientation });
      if (c) all[key] = c;
      else delete all[key];
      return { ...s, latheTools: all };
    });
  const rows = keys.map((key) => {
    const cur = host.settings.latheTools[key];
    // 183차(WCAG 2.5.3): 이름은 보이는 줄 이름의 앞 조각 그대로(「노즈 반지름」이면 보이는 「R」을 품지 않아 음성 입력으로 부를 수 없었다)
    const r = h('input', { type: 'number', step: 'any', min: '0', max: String(NOSE_RANGE[1]), inputmode: 'decimal', class: 'num-input', 'aria-label': `T${key} 노즈 R(mm)`, placeholder: 'R' });
    numName.set(r, `T${key} 노즈 R(mm)`);
    watchLeave();
    r.value = cur?.radiusMm != null ? String(cur.radiusMm) : '';
    const q = h('select', { class: 'select', 'aria-label': `T${key} 공구 방향` });
    q.append(h('option', { value: '' }, '—'), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => (usesFanucTip(dialect) ? fanucTip(k) : k)).map((n) => h('option', { value: String(n) }, tipLabel(n, dialect))));
    q.value = cur?.orientation != null ? String(cur.orientation) : '';
    // 168차: 노즈 R의 0·음수·읽지 못한 글은 기억한 반지름을 지우지 않고 칸에 aria-invalid(readNum). 그런 칸인 채 방향을 고르면 반지름은 기억한 값으로
    const apply = (fromRadius: boolean): void => {
      const n = readNum(r, NUM_POS, (x) => x > 0, NOSE_RANGE);
      if (n === undefined && fromRadius) return;
      save(key, n, q.value ? Number(q.value) : null);
    };
    r.addEventListener('change', () => apply(true));
    q.addEventListener('change', () => apply(false));
    return h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, `T${key} 노즈 R(mm) · 방향`), h('span', { class: 'sim-pair' }, r, q));
  });
  return [
    ...rows,
    h('p', { class: 'hint' }, '선반 공구 표: 파일에 노즈 반지름(G10 R·G41.1 D)이나 공구 방향(G10 Q·G41.1 L)이 없을 때 씁니다. 방향은 공구 끝이 향한 쪽으로 고릅니다(번호는 Fanuc·Haas·ISO 파일이면 Fanuc 번호, 그 밖은 LinuxCNC 번호, 9는 노즈 중심). 이 브라우저에 기억합니다.'),
  ];
}

/** Fanuc 선반 G 코드 체계 고르기(자동 = 글로 판별, 정할 수 없으면 A) — 바꾸면 다시 읽는다 */
function latheSystemRow(host: PanelHost, d: NcDoc, read: NcLatheSystem): HTMLElement {
  const sel = h('select', { class: 'select', 'aria-label': '선반 G 코드 체계' });
  sel.append(h('option', { value: 'auto' }, `자동 (${read} 체계)`));
  for (const k of ['A', 'B', 'C'] as const) sel.append(h('option', { value: k }, `${k} 체계`));
  sel.value = d.ncOptions.latheSystem ?? 'auto';
  sel.addEventListener('change', () => {
    const { latheSystem: _, ...rest } = d.ncOptions;
    void host.reparse(sel.value === 'auto' ? rest : { ...rest, latheSystem: sel.value as NcLatheSystem });
  });
  return h(
    'label',
    { class: 'prop-row edit', title: 'Fanuc 선반 G 코드 체계 — A: G90·G92·G94 단순 사이클·U/W 증분, B: G77·G78·G79 단순 사이클·G90/G91 절대/증분, C: G20·G21·G24 단순 사이클·G70/G71 inch/mm' },
    h('span', { class: 'k' }, '선반 G 코드'),
    sel,
  );
}

/** 623차: Haas의 다섯 자리 P를 읽는 뜻(그런 줄이 있을 때만). 문서가 아니라 기계의 것이라 기계·읽기 설정에 기억한다 */
function haasCallsRow(host: PanelHost, n: NcNotice): HTMLElement {
  const sel = h('select', { class: 'select', 'aria-label': 'Haas의 M98 P' });
  sel.append(h('option', { value: 'front' }, '앞자리는 되풀이'), h('option', { value: 'whole' }, 'P 전체가 프로그램 번호'));
  sel.value = n.whole ? 'whole' : 'front';
  sel.addEventListener('change', () => commit(host, (s) => ({ ...s, haasCalls: sel.value })));
  return h('label', { class: 'prop-row edit', title: 'M98 P31001을 O1001 세 번으로 읽을지 O31001 한 번으로 읽을지. 이 브라우저에 기억합니다.' }, h('span', { class: 'k' }, `M98 P${n.call}`), sel);
}

/** 644차: Mach3/Mach4의 소수점 없는 휴지를 읽는 뜻(그런 줄이 있을 때만). 파일마다 다르므로 문서의 것이다 */
function machDwellRow(host: PanelHost, d: NcDoc, n: NcNotice): HTMLElement {
  const sel = h('select', { class: 'select' });
  sel.append(h('option', { value: '' }, 'Mach3(초)'), h('option', { value: '1' }, 'Mach4(1/1000초)'));
  sel.value = n.whole ? '1' : '';
  sel.addEventListener('change', () => void host.reparse({ ...d.ncOptions, machMilli: !!sel.value }));
  return h('label', { class: 'prop-row edit', title: '소수점 없는 휴지(G4 P2 · 사이클의 P)를 Mach3은 초로, Mach4는 1/1000초로 읽습니다. 머리에 하나만 적혀 있으면 그것을 따릅니다.' }, h('span', { class: 'k' }, `휴지 P${n.call}`), sel);
}

/**
 * 3D 보기 코어 장면 알림의 앱 글(55차 — 코어 0.50.0 SceneIssue.code마다, {0} = 개수). 코어 기본 글(sceneIssueText)은 한국어 하나이고 항목 id·필드 이름을 쓰므로
 * 앱 말로 옮겨 쓴다(화면 번역층이 사전 열쇠로 옮긴다). 좌표는 항목 종류로 나눈다(공구 경로 선분·구멍 점·그물 꼭짓점·그물 윤곽선)
 */
const ISSUE_TEXT: Record<Exclude<SceneIssueCode, 'positions'>, string> = {
  bounds: '장면 범위가 맞지 않아 그린 것에서 다시 셌습니다.',
  placement: '놓을 자리를 알 수 없는 묶음을 그리지 않았습니다.',
  billboard: '마주 보는 그림의 기준점이 수가 아니어서 놓인 그대로 그렸습니다.',
  indices: '없는 꼭짓점을 가리키는 삼각형 {0}개를 그리지 않았습니다.',
  length: '배열 길이가 맞지 않아 남는 값 {0}개를 쓰지 않았습니다.',
  normals: '법선 수가 꼭짓점 수와 맞지 않아 평면 음영으로 그렸습니다.',
  colors: '꼭짓점 색이 모자라거나 수가 아니어서 한 색으로 칠했습니다.',
  uvs: '무늬 좌표 수가 맞지 않아 무늬 없이 칠했습니다.',
  color: '색이 수가 아니어서 기본색으로 칠했습니다.',
  material: '재질 값이 수가 아니어서 기본값을 썼습니다.',
  width: '선 굵기가 수가 아니어서 1로 그렸습니다.',
  size: '점 크기가 수가 아니어서 4로 그렸습니다.',
  ids: '선분·점 번호가 {0}개 모자라 뒤쪽은 배열 안 번호로 고릅니다.',
  'duplicate-id': '같은 이름의 묶음이 또 있어 이름으로 찾는 기능은 하나만 봅니다.',
};
const POSITIONS_TEXT = {
  line: '공구 경로 선분 {0}개는 좌표가 수가 아니거나 너무 커서 그리지 않았습니다.',
  point: '점 {0}개는 좌표가 수가 아니거나 너무 커서 그리지 않았습니다.',
  mesh: '면 꼭짓점 {0}개는 좌표가 수가 아니거나 너무 커서 그 꼭짓점이 든 면을 그리지 않았습니다.',
  edges: '윤곽선 {0}개는 좌표가 수가 아니거나 너무 커서 그리지 않았습니다.',
} as const;

/** 장면 알림 하나의 앱 글(개수는 다른 경고 글과 같은 꼴 — 221차: 천 단위는 화면 언어, fmtInt) */
export function sceneIssueText(i: SceneIssue): string {
  const t = i.code === 'positions' ? (i.kind === 'mesh' ? (i.field === 'edges' ? POSITIONS_TEXT.edges : POSITIONS_TEXT.mesh) : i.kind === 'point' ? POSITIONS_TEXT.point : POSITIONS_TEXT.line) : ISSUE_TEXT[i.code];
  return t.replace('{0}', fmtInt(i.count));
}

/** 정보 탭 "3D 보기 경고" 묶음(해석 경고 다음 — 알림이 있을 때만 부른다) */
export function sceneIssueGroup(list: readonly SceneIssue[], d: Pick<NcDoc, 'shown'> = {}): HTMLElement {
  return group(
    `3D 보기 경고 ${fmtInt(list.length)}개`,
    ...docLate().moreList(d, 'issue', h('ul', { class: 'warn-list' }), list.length, 300, (i) => h('li', {}, sceneIssueText(list[i]!))),
    h('p', { class: 'hint' }, '그릴 수 없는 값은 3D 보기가 빼거나 기본값으로 바꿔 그렸습니다. 해석한 이동과 코드는 그대로입니다.'),
  );
}
