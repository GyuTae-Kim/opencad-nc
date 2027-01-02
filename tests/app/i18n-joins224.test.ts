// @vitest-environment jsdom
/**
 * 224차(WCAG 3.1.2 — 220차 묶음 다수 꼴): 화면 글을 코드로 이어 붙이는 문장부호(사전 밖)의 감사와 고침.
 * 번역층은 글 마디마다(조각 목록) 또는 섞은 글 통째(mixSpan — 사전 틀이 맞으면 사전 값이, 아니면 「 · 」·「 — 」로 나눈 조각마다) 옮기고, 문장부호만 든 조각·나눔 글자·
 * 코어 기본 틀(앱 글 함수가 한글 없는 틀이라 넘긴 것)은 옮기지 않는다. 사전 다수 꼴(220차 기준 — 묶음 다수가 3분의 2 이상이고 사전 전체 다수와 같을 때만):
 * 중국어 쌍점 「：」·한자 풀이 괄호 전각(괄호 앞 빈칸 없음), 「 · 」·「 — 」는 중국어·일본어 모두 반각, 일본어 쌍점은 반각, 일본어 괄호는 반반.
 * 그래서 갈리던 자리는 중국어의 넷 — 열기 오류 「이름: 까닭」(openUrl·openBuffer — 202차 남은 일), 그릴 것이 없는 프로그램 알림 「이름: 안내 (해석 경고: N번 줄: 경고 · 모두 N번)」,
 * 가상 커서 후보 알림(코어 기본 틀 「{0}: {1}」) — 이고, 이어 붙임을 틀 열쇠(「{0}: {1}」·「{0} (해석 경고: {1})」·「{0} · {1}번 줄: {2}」·「{0} · 모두 {1}번」, 네 언어)로 옮겼다.
 * 영어·일본어·독일어 값은 조각마다 옮긴 글과 같고(작업 파일 줄 이름만 바로잡힘 — 전에는 「 · N번 줄」 조각을 「{0}번 줄」 틀이 「Line · 2」로 옮김), 한국어 글은 그대로다.
 * 재발 막기: src의 두 grep 꼴(문장부호만 든 조각 글·두 보간 사이 문장부호)이 아래 표 밖에서 새로 생기면 실패한다 — 새 자리는 판정(사전 틀·둠·뺌·고침)과 함께 표에 적는다.
 * 고치기 전: 조각 표 밖 「': '」 조각 넷(app.ts 열기 오류 셋·doc.ts 빈 프로그램 알림)·새 열쇠 없음 — 중국어 「pick.nc: …」·「 (解析警告: 第 3 行: …)」, 가상 커서 「…Z 轴: X 0…」.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as core from 'opencad-viewer3d';
import { keySnapText, orderedText } from 'opencad-viewer3d';
import { catalogs, registerCatalog, translate } from '../../site/i18n.mjs';
import { installLocalization } from '../../src/app/i18n';
import { mixSpan } from '../../src/app/dom';
import { fileText, mix, plainText, type Mixed } from '../../src/app/filetext';
import { emptyProgramParts } from '../../src/app/doc';
import { dictLookup, keySnapMessageFn } from '../../src/app/keysnap';
import { errorText } from '../../src/app/protocol';

const ROOT = resolve(__dirname, '../..');
const LANGS = ['en', 'ja', 'zh-CN', 'de'] as const;
const HANGUL = /[가-힣]/;
const d = (l: string): Record<string, string> => catalogs[l] as Record<string, string>;
const saved = Object.fromEntries(LANGS.map((l) => [l, catalogs[l]]));
/** 224차 새 틀 열쇠 */
const NEW = ['{0}: {1}', '{0} (해석 경고: {1})', '{0} · {1}번 줄: {2}', '{0} · 모두 {1}번'];

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  for (const l of LANGS) registerCatalog(l, saved[l]!);
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

// ───────── src 두 grep 꼴의 표 ─────────
const DIRS = ['src/app', 'src/view', 'src/sim'];
/** (가) 문장부호만 든 조각 글(조각 목록의 글 마디·나눔 글 — 앞이 ( [ , ? : = +, 뒤가 , ) ] + : ; 줄 끝. 객체 열쇠 「'a': 'b'」는 걸리지 않는다) */
const PIECE = /(?:^|[(\[,?:=+])\s*(['`])(?:: |, | \(|\)| · | — )\1\s*(?:[,)\]+:;]|$)/;
/** (나) 두 보간 사이 문장부호(또는 보간 앞 「 (」) — 템플릿 글 안 */
const BETWEEN = /\}(?:: |, | \(| · | — )\$\{| \(\$\{/;
/** [파일, 줄 조각, 줄 수, 판정] */
type Row = [string, string, number, string];
const PIECES: Row[] = [
  ['src/app/craft-job-ui.ts', "h('span', {}, '연 일감'), ': '", 1, '둠 — 660차 「연 일감: 브래킷」(앞은 통째 열쇠, 뒤는 사람이 지은 이름 — translate=no인 제 칸)'],
  ['src/app/craft-sizes-ui.ts', "'적을 수 있는 이름'", 1, '둠 — 662차 고르는 칸의 「적을 수 있는 이름: 한 번에 / 나눠서」(통째 열쇠와 쌍점, 뒤는 고르는 이름들)'],
  ['src/app/craft-sizes-ui.ts', 'const wordsFor = (f: Field)', 1, '둠 — 660차 칸의 이름 「2번 가공 · 네모 포켓 · 바닥 Z」(마디마다 통째 열쇠)'],
  ['src/app/craft-sizes-ui.ts', "'이 열이 가리키던 칸이 상자에 없습니다.", 1, '둠 — 660차 「W: 이 열이 …」(앞은 사람이 지은 열의 이름, 뒤는 통째 열쇠)'],
  ['src/app/craft-sizes-ui.ts', 'else if (base.length > 1) list.push(', 1, '둠 — 660차 「W: 이 열의 칸들은 …」(위와 같음)'],
  ['src/app/craft-sizes-ui.ts', 'if (same.length) list.push(', 1, '둠 — 660차 「W: 기준의 크기가 같은데 …: 칸, 칸」(조각마다 통째 열쇠)'],
  ['src/app/craft-sizes-ui.ts', 'if (odd) list.push(', 1, '둠 — 660차 「A100 · W: 450은(는) …」(앞 둘은 사람이 지은 이름, 뒤는 통째 열쇠)'],
  ['src/app/craft-sizes-ui.ts', 'if (twin) list.push(', 1, '둠 — 660차 「A100: 값이 모두 같은 규격이 또 있습니다: A120」(이름과 통째 열쇠)'],
  ['src/app/craft-sizes-ui.ts', 'const names = (l: readonly string[])', 1, '둠 — 660차 읽지 않은 열과 비워 둔 열의 이름들(사람이 지은 이름)'],
  ['src/app/craft-sizes-ui.ts', 'const odds = (x: Result)', 1, '둠 — 660차 「W: 450은(는) …」(열의 이름과 통째 열쇠)'],
  ['src/app/craft-sizes-ui.ts', 'const why = (x: Result)', 1, '둠 — 660차 「W: 빈 칸입니다. …」(열의 이름과 통째 열쇠)'],
  ['src/app/craft-sizes-ui.ts', 'x.built.tools.map((q) =>', 1, '둠 — 660차 규격이 쓰는 공구들 「T1 ⌀10, T3 ⌀6」(번호와 치수뿐)'],
  ['src/app/craft-sizes-ui.ts', '...clash.map((c) =>', 1, '둠 — 660차 규격마다 다른 공구 「…: T3 — ⌀6(A), ⌀8(B)」(앞은 통째 열쇠, 뒤는 번호와 치수와 이름)'],
  ['src/app/craft-sizes-ui.ts', '...(only.length ?', 1, '둠 — 660차 모든 규격이 쓰지는 않는 공구(위와 같음)'],
  ['src/app/craft-sizes-ui.ts', "return h('details', { class: 'cr-size-more' }", 1, '둠 — 660차 「A100 — 이 규격의 그림과 답 보기」(이름과 통째 열쇠)'],
  ['src/app/craft-holes-ui.ts', "row.setAttribute('data-title'", 1, '둠 — 660차 치수표가 공구의 줄을 부르는 이름 「드릴 · ⌀6」(화면에는 마디마다)'],
  ['src/app/filetext.ts', "sep = ' · '", 1, '둠 — joinMixed 기본 나눔(재생 상태 modal), 두 언어 「 · 」 다수'],
  // 517차: 파일 이름 목록(app.ts 「읽지 않은 파일」·이진 까닭 넷, panel-info.ts 잇지 않은 파일·찾지 못한 프로그램 둘, notices.ts 찾지 못한 프로그램 하나 —
  // 전에는 `fileText(x.join(', '))`로 한 칸)은 이름마다 칸·쉼표는 칸 밖 앱 글(fileList — 한 칸이면 첫 이름 방향으로 칸 전체가 정해져 차례가 뒤집힘, W3C Spillover)
  ['src/app/filetext.ts', "joinMixed(names.map((n) => [fileText(n)]), ', ')", 1, '뺌 — 파일 이름 목록 나눔(사전 틀 「… {0}」이 자리 글자와 함께 잡음 — 글 그대로)'],
  ['src/app/app.ts', "statusParts(d).join(' · ')", 1, '둠 — 상태 줄'],
  ['src/app/app.ts', "...(sp ? [' · ', h('span', {}, sp[0])", 1, '둠 — 상태 줄 스냅 짝'],
  ['src/app/app.ts', "...(lock ? [' · ', h('span', { class: 'st-lock' }, lock)]", 1, '둠 — 상태 줄 잠금'],
  ['src/app/app.ts', "t.append(h('span', { class: 'mb-sub mb-snap' }", 1, '둠 — 측정 띠 스냅 짝'],
  // 258차: 이동 상태(moveState)·패널 아래 띠 줄(renderFoot 몸통 → footLines)은 문서를 연 뒤에만 써 판단 띠 조각의 doc-late.ts로 옮겼다(글자 그대로)
  ['src/app/doc-late.ts', "motion: parts.join(' · ')", 1, '둠 — 재생 상태'],
  ['src/app/doc-late.ts', "if (sp) lines.push(h('div', { class: 'dim' }, h('span', {}, sp[0])", 1, '둠 — 패널 측정 스냅 짝'],
  ['src/app/panel-info.ts', "detail.flatMap((t, i) => [i ? ' · ' : null", 1, '둠 — 판재 가공 표 상세 칸'],
  ['src/app/panel-info.ts', 've.replaceChildren(`반지름', 1, '둠 — 보정 구간 「반지름 (출처)」 괄호, 정보·공구 탭 묶음 반반(220차 16 : 14)'],
  ['src/app/panel-info.ts', "tipLabel(r.orientation, nc.dialect), ' · '", 1, '둠 — 선반 공구 방향 「번호 · 쪽 · 출처」(566차: 번호와 쪽은 글자·기호뿐이라 옮길 것이 없다)'],
  ['src/app/measure-lock.ts', "this.tip.replaceChildren(h('span', {}, tip.name)", 1, '둠 — 측정 툴팁 「이름 · 잠금」'],
  ['src/app/notices.ts', "(n.hints ?? []).join(' · ')", 1, '뺌 — G 코드(사전 틀이 잡은 값)'],
  // 576차: 견주지 못한 부분 「연 문서 · 찾지 못한 프로그램: O1001」·「연 문서 · 까닭」, 닿은 줄 「T1 자루 · 깊이 1.2 mm」
  // 583차: 옮기거나 이름이 바뀐 파일의 까닭 — 이름 칸과 까닭 칸을 떼어 까닭만 통째 열쇠로
  ['src/app/compare-set.ts', "mixSpan(pairName(r.a, r.b)), ': ', h('span', {}, r.text)", 1, '둠 — 「파일: 까닭」(이름은 파일 글, 까닭은 통째 열쇠)'],
  ['src/app/compare-ui.ts', "h('span', {}, '찾지 못한 프로그램'), ': ', mixSpan(fileList(lost))", 1, '둠 — 「쪽 · 이름표: 프로그램」(이름은 파일 글, 조각마다 통째 열쇠)'],
  ['src/app/compare-ui.ts', "h('span', {}, side(k)), ' · ', h('span', {}, cut.text)", 1, '둠 — 「쪽 · 알림」'],
  // 590차: 깎은 모양 견주기의 공구 이름 목록(이름마다 파일 글, 틀은 통째 열쇠)
  ['src/app/shape-setup.ts', "text(joinMixed(l, ', ')) : null", 1, '둠 — 「…로 깎은 공구: 이름, 이름」'],
  ['src/app/shape-setup.ts', "mix`파일마다 공구가 달라 깎기 탭의 값을 연 문서에만 쓴 공구: ${joinMixed(names, ', ')}`", 1, '둠 — 연 문서에만 쓴 공구 이름 목록'],
  ['src/app/shape-setup.ts', "깎기 탭의 값을 쓰지 않은 공구: ${joinMixed(names, ', ')}`", 1, '둠 — 597차 더한 물림의 공구 이름 목록(위와 같은 꼴)'],
  ['src/app/sim.ts', "h('b', {}, PART_LABEL[r.part])]), ' · ', h('span', {}, `깊이", 1, '둠 — 「공구 자루 · 깊이」(581차: 확실하지 않은 닿음의 「급속 · 깊이」도)'],
  ['src/app/load-ui.ts', "says.flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x]))", 1, '둠 — 605차 많이 깎는 곳의 줄 「공구 · 보통의 N배 · 깊이 · 폭 · 자리」(조각마다 통째 열쇠)'],
  ['src/app/fixture-ui.ts', "[document.createTextNode(' · '), h('span', {}, seat.name!)]", 1, '둠 — 613차 어느 고정구인지 「바이스 · 면 이름」(조각마다 통째 열쇠)'],
  ['src/app/touch-ui.ts', "[' · ', h('span', {}, f.more)]", 1, '둠 — 614차 작업 시트의 놓은 고정구 「바이스 · 조 1」(조각마다 통째 열쇠)'],
  ['src/app/turn-ui.ts', "depth ? [' · ', h('span', {}, `깊이 ${fmtNum(r.depth)} ${u}`)] : []", 1, '둠 — 614차 선반에서 닿은 줄 「공구 · 깊이」(조각마다 통째 열쇠)'],
  ['src/app/turn-ui.ts', "' (', h('span', {}, this.from()), ')'", 1, '둠 — 614차 작업 시트의 깎은 소재 「크기 (정한 곳)」(607차 소재 상자와 같은 꼴)'],
  ['src/app/turn-ui.ts', "own.flatMap((r, i) => [i ? ' · ' : ' ', this.toolSpan(d, r.number)", 1, '둠 — 614차 작업 시트의 깎은 날 「공구 종류 향한 쪽 R」(607차 공구 목록과 같은 꼴)'],
  ['src/app/turn-ui.ts', "says.flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x]))", 1, '둠 — 615차 선반에서 많이 깎는 곳 「공구 · 몇 배 · 절입 · 자리」(605차 밀링의 목록과 같은 꼴 — 조각마다 통째 열쇠)'],
  ['src/app/turn-ui.ts', "h('li', {}, at(x.move), ' · ', ...this.spotSays(d, x))", 1, '둠 — 615차 작업 시트의 같은 목록 「줄 · 공구 …」(607차와 같은 꼴)'],
  ['src/app/edit-ui.ts', "document.createTextNode(' · '), h('span', {}, same", 1, '둠 — 615차 고치는 동안의 말 「달라진 줄 N개 · 예상 시간」(조각마다 통째 열쇠)'],
  ['src/app/restart-ui.ts', "h('span', { class: 'rapid' }, '점선은 더한 급속'), ' · '", 1, '둠 — 616차 그림 밑의 풀이 「점선 · 굵은 선 · 가는 선 · 옅은 선」(조각마다 통째 열쇠)'],
  ['src/app/place-ui.ts', "h('span', {}, `새 파일 ${fmtInt(x.at + 1)}번 줄`), ...(x.copy ? [' · '", 1, '둠 — 624차 바뀐 줄의 자리 「새 파일 N번 줄 · N벌째」(조각마다 통째 열쇠)'],
  ['src/app/place-ui.ts', "h('span', {}, '기계의 이동 범위'), ': '", 1, '둠 — 624차 「기계의 이동 범위: 기계 이름 · 드는지」(이름은 사용자 글, 나머지는 통째 열쇠)'],
  ['src/app/unfold-ui.ts', "[...(i ? [' · '] : []), h('span', {}, t)]", 1, '둠 — 627차 펼친 것의 수를 잇는 줄(조각마다 통째 열쇠)'],
  ['src/app/unfold-ui.ts', "`줄 수 ${fmtInt(nc.source.lineCount)} → ${fmtInt(count)}`), ' · '", 1, '둠 — 627차 「줄 수 a → b · 크기 a → b · 예상 시간 …」(조각마다 통째 열쇠)'],
  ['src/app/sim.ts', "h('span', {}, says), ' ', h('span', { translate: 'no' }, '0')", 1, '둠 — 632차 길에 칠한 색의 눈금(값과 허공, 조각마다 통째 열쇠. 637차: 뜻은 부르는 쪽이 넘김)'],
  ['src/app/feeds-ui.ts', "h('span', {}, keepText(k)), ' — '", 1, '둠 — 632차 「까닭 — n줄, 줄 이름」(조각마다 통째 열쇠)'],
  ['src/app/feeds-ui.ts', "`F를 바꾼 줄 ${fmtInt(made.changed)}개`), ' · '", 1, '둠 — 632차 「F를 바꾼 줄 · 나눈 이동 · 더한 줄」(조각마다 통째 열쇠)'],
  ['src/app/feeds-ui.ts', "h('li', {}, nameOf(t), ' — '", 1, '둠 — 632차 「공구 — 까닭」(조각마다 통째 열쇠)'],
  ['src/app/feeds-ui.ts', "개를 한도 안으로 줄였습니다.`), ' ('", 1, '둠 — 634차 「줄인 줄의 수 (재료 · 기계)」(이름은 사용자 글, 나머지는 통째 열쇠)'],
  ['src/app/turn-ui.ts', "h('span', {}, PART[r.part]), ' → '", 1, '둠 — 634차 선반의 척 · 심압대에 닿은 줄 「공구 · 날 → 척 · 이송 · 깊이」(조각마다 통째 열쇠)'],
  ['src/app/power-ui.ts', "say(u, x.what, x[x.what])), ' · '", 1, '둠 — 634차 「동력 5 kW · 한도 6 kW의 83%」(조각마다 통째 열쇠)'],
  ['src/app/power-ui.ts', "says.flatMap((n, i) => (i ? [document.createTextNode(' · '), n] : [n]))", 1, '둠 — 634차 한도를 많이 쓰는 줄 「공구 · 동력 · S F」(615차 선반의 목록과 같은 꼴)'],
  ['src/app/power-ui.ts', "h('span', {}, LACK[k]), ': '", 1, '둠 — 634차 「셈하지 못한 까닭: 공구 · 줄」(조각마다 통째 열쇠)'],
  ['src/app/power-ui.ts', 'const text = [s.kc ?', 1, '둠 — 634차 넣은 재료의 값(기호와 수뿐, translate=no)'],
  ['src/app/power-ui.ts', 'const has = [m.kw ?', 1, '둠 — 634차 넣은 기계의 값(기호와 수뿐, translate=no)'],
  ['src/app/power-ui.ts', "gap(' · '), h('span', {}, '기계')", 1, '둠 — 634차 「재료 이름 (값) · 기계 이름 (값)」(이름은 사용자 글, 나머지는 통째 열쇠)'],
  ['src/app/power-ui.ts', "h('li', {}, at(x.cut.move), ' · ', ...lineSays(d, u, s, x))", 1, '둠 — 634차 작업 시트의 같은 목록 「줄 · 공구 …」(607차와 같은 꼴)'],
  ['src/app/power-ui.ts', "'셈하지 못한 것'), ' — '", 1, '둠 — 634차 작업 시트의 「셈하지 못한 것 — 까닭」(조각마다 통째 열쇠)'],
  ['src/app/tour-ui.ts', 'const packs = plan.many.map', 1, '둠 — 636차 한 줄로 여럿을 뚫는 줄 「공구 · 줄 · 구멍 수 — 얼마나 짧아지나」(635차 묶음과 같은 꼴, 조각마다 통째 열쇠)'],
  ['src/app/tour-ui.ts', '...high.map((x)', 1, '둠 — 636차 「낮추지 않은 줄: 줄 — 까닭」(조각마다 통째 열쇠)'],
  ['src/app/queue-ui.ts', "nameOf(r.job), ...(jigs ?", 1, '둠 — 639차 걸 때마다의 고정구 「고정구 바꿈: 이름」(말은 통째 열쇠, 이름은 사용자의 글 칸)'],
  ['src/app/swap-ui.ts', "[h('b', { translate: 'no' }, o.name), ' · ']", 1, '둠 — 640차 가진 공구 「이름 · 갈래 치수」(이름은 사용자의 글 칸, 갈래는 통째 열쇠)'],
  ['src/app/swap-ui.ts', "document.createTextNode(' · ')", 3, '둠 — 640차 어긋난 데 「더 깎음 크기 · 높이 · 자리 · 줄」(조각마다 통째 열쇠)'],
  ['src/app/swap-ui.ts', "h('span', { translate: 'no' }, d.name), ' · '", 1, '둠 — 640차 종이의 한 줄 「문서 · 공구」(둘 다 이름)'],
  ['src/app/check-ui.ts', "h('summary', {}, h('span', { translate: 'no' }, x.doc.name), ' — '", 1, '둠 — 643차 더한 프로그램의 이름과 그 답의 수(조각마다 통째 열쇠)'],
  ['src/app/check-ui.ts', "(i ? [document.createTextNode(' · ')] : [])", 1, '둠 — 645차 사람이 확인할 것에 덧붙인, 아는 값들의 나눔(조각마다 통째 열쇠)'],
  ['src/app/check-ui.ts', "...(x === o.main && edited ? [' · '", 1, '둠 — 643차 글의 크기와, 고친 글이라는 말(조각마다 통째 열쇠)'],
  ['src/app/buy-ui.ts', "...(s.lathe ? [h('span', {}, '깎는 지름은 많아야')", 1, '둠 — 642차 프로그램마다의 깎는 범위(조각마다 통째 열쇠)'],
  ['src/app/buy-ui.ts', "...told.filter(([, v]) => v !== null).flatMap(", 1, '둠 — 655차 프로그램에서 읽은 값 「날의 폭 3 mm, 다 깎은 앞면에서 잘라 낸 뒷면까지 43 mm」(이름마다 통째 열쇠, 위의 「파일이 적은 소재」와 같은 꼴)'],
  ['src/app/buy-ui.ts', "...(s.stock ? [', ', h('span', {}, '파일이 적은 소재')", 1, '둠 — 642차 깎는 범위 뒤의 파일이 적은 소재'],
  ['src/app/buy-ui.ts', "h('li', {}, h('b', { translate: 'no' }, x.name), ': ', ...at(x)", 1, '둠 — 642차 프로그램의 이름과 깎는 범위'],
  ['src/app/buy-ui.ts', "told.replaceChildren(h('span', {}, '넣지 않은 값'), ': '", 1, '둠 — 642차 「넣지 않은 값: 부품의 지름, 톱날 폭」(이름마다 통째 열쇠)'],
  ['src/app/buy-ui.ts', "h('b', {}, '토막 하나'), ' ', file(", 1, '둠 — 642차 「토막 하나 60 × 40 mm — 들어가는 가장 작은 소재: 둥근 봉 ø72 · …」(조각마다 통째 열쇠)'],
  ['src/app/buy-ui.ts', "...(progs().length > 1 ? [file(y.name), ': '] : []), ...says[t.what](t)", 1, '둠 — 642차 프로그램의 이름과 작은 데'],
  ['src/app/buy-ui.ts', 'const waste = (s: Solved, x: Plan)', 1, '둠 — 642차 무게와 몫(수와 단위뿐)'],
  ['src/app/buy-ui.ts', "h('span', {}, '사는 값'), ' ', h('b', { translate: 'no' }, bench.money(best.price)), ' — '", 1, '둠 — 642차 「사는 값 ₩255,000 — 부품 하나에 ₩8,226」(조각마다 통째 열쇠)'],
  ['src/app/buy-ui.ts', "h('span', {}, '버리는 몫(톱밥 · 끝", 1, '둠 — 642차 버리는 몫과 남겨 둘 토막(조각마다 통째 열쇠)'],
  ['src/app/buy-ui.ts', "h('li', {}, ...stuffName(s, of, i), ': ', h('span', {}, whyNot(", 1, '둠 — 642차 소재와 토막이 나오지 않는 까닭'],
  ['src/app/buy-ui.ts', "h('b', {}, '넣지 않아 0으로 셈한 것'), ': '", 1, '둠 — 642차 「넣지 않아 0으로 셈한 것: 윗면에서 깎을 여유」(이름마다 통째 열쇠)'],
  ['src/app/buy-ui.ts', "h('b', {}, '값을 모르는 소재는 섞음에서 뺐습니다:')", 1, '둠 — 642차 값을 모르는 소재의 이름들'],
  ['src/app/buy-ui.ts', "h('span', {}, '재질'), ' ', file(kitStuff()), ' · '", 1, '둠 — 642차 종이의 한 줄 「재질 … · 만들 개수 31 · 톱날 폭 3 mm」(이름은 통째 열쇠)'],
  ['src/app/craft-turn-ui.ts', 'const words = (list: string[]): (Node | string)[]', 1, '둠 — 647차 선반의 빈 칸 「지름, 끝의 Z」(이름마다 통째 열쇠)'],
  ['src/app/craft-turn-ui.ts', 'const one = (name: Node | null, list: string[])', 1, '둠 — 647차 「바깥 모양 1번째 계단: 지름」(조각마다 통째 열쇠)'],
  ['src/app/craft-turn-ui.ts', 'const of = (k: number, w?: TurnWhy): (Node | string)[]', 1, '둠 — 647차 「1번 가공: 까닭」(번호와 까닭이 저마다 통째 열쇠)'],
  ['src/app/craft-section-ui.ts', "h('b', {}, SIDES[s]), ': '", 1, '둠 — 650차 「바깥 모양: 고른 선이 이 도면에 없습니다」(조각마다 통째 열쇠)'],
  ['src/app/craft-section-ui.ts', "h('b', {}, SIDES[got.side]), ': '", 1, '둠 — 650차 「바깥 모양: 까닭」(조각마다 통째 열쇠)'],
  ['src/app/craft-section-ui.ts', "h('span', {}, '읽은 단면'), ': '", 1, '둠 — 650차 「읽은 단면: 가장 굵은 지름 ⌀36, 길이 60(mm)」(조각마다 통째 열쇠)'],
  ['src/app/craft-section-ui.ts', 'const text = some.slice(0, 6)', 1, '둠 — 650차 들어갔다 나오는 자리들 「Z-22 ~ Z-25 (1), …」(좌표와 수뿐)'],
  ['src/app/craft-turn-ui.ts', 'const text = l.slice(0, 6)', 1, '둠 — 650차 귀에 남는 자리들 「Z-60 ⌀36 (0.166), …」(좌표와 수뿐)'],
  // 651차: 들어갔다 나오는 데에 남은 것
  ['src/app/craft-turn-ui.ts', 'p.trail > backOf(p.lead, p.nose) + 0.005', 1, '둠 — 「2번 가공: 뒷날의 각이 …보다 큽니다」(번호와 까닭이 저마다 통째 열쇠)'],
  ['src/app/craft-turn-ui.ts', 'const some = (q: readonly string[]): string', 1, '둠 — 자리들의 목록 「Z-10 ~ Z-12 (3), …」(좌표와 수뿐)'],
  ['src/app/craft-turn-ui.ts', 'const blindRows = (l: readonly Part[]', 1, '둠 — 「2번 가공: 메워 두고 깎았습니다. 빈 칸: 앞날의 각, …」(조각마다 통째 열쇠, 651차 · 652차에 두 물림에서도)'],
  // 652차: 두 번 물려 깎기
  ['src/app/craft-turn-ui.ts', "if ('over' in seen) return refuse(", 1, '둠 — 「둘째 물림: Z-30 ⌀20」(이름은 통째 열쇠, 자리는 좌표뿐)'],
  ['src/app/craft-two-ui.ts', "h('span', {}, '도면에 있는 곧은 원통'), ': '", 1, '둠 — 「도면에 있는 곧은 원통: ⌀20, Z0 ~ Z-20 · …」(이름은 통째 열쇠, 나머지는 좌표와 수뿐)'],
  ['src/app/craft-two-ui.ts', "h('b', {}, SETUP[w.setup]), ': '", 1, '둠 — 「둘째 물림: 까닭」(조각마다 통째 열쇠)'],
  ['src/app/craft-two-ui.ts', 'export const leftRows =', 1, '둠 — 「첫 물림: Z-8 ~ Z-12 (1) — 어떻게 깎을지」(조각마다 통째 열쇠, 자리는 좌표와 수뿐)'],
  ['src/app/craft-turn-ui.ts', 'const line = (t: string, q: readonly string[]): HTMLElement[]', 1, '둠 — 「깎을 수 있는 데: Z-10 ~ Z-12 (3)」(이름은 통째 열쇠, 자리는 좌표와 수뿐)'],
  ['src/app/craft-turn-ui.ts', "...(left.length ? [h('p', { class: 'ud-error' }", 1, '둠 — 「남는 데가 있습니다. 자리와 두께(반지름으로): …」(조각마다 통째 열쇠)'],
  ['src/app/craft-turn-ui.ts', "...(thin.length ? [h('p', { class: 'ud-error' }", 1, '둠 — 「황삭의 날만 들어간 데가 있습니다. 정삭으로 남긴 살이 그대로 있습니다: …」(조각마다 통째 열쇠)'],
  ['src/app/craft-ui.ts', "h('span', {}, '공구가 들어가지 못한 귀와 좁은 목이 남은 가공의 번호'), ': '", 1, '둠 — 650차 「… 남은 가공의 번호: 1 3-4. 새 문서를 열고 …」(글은 통째 열쇠, 사이는 번호뿐)'],
  ['src/app/craft-draw-ui.ts', "h('span', {}, '윤곽으로 읽지 않은 것'), ': '", 1, '둠 — 648차 「윤곽으로 읽지 않은 것: 글 2개, 해치와 채운 면 1개」(조각마다 통째 열쇠)'],
  ['src/app/craft-draw-ui.ts', "h('span', {}, NOTES[k]), ': '", 1, '둠 — 648차 이으며 본 것과 그 자리들(까닭은 통째 열쇠, 자리는 좌표뿐)'],
  ['src/app/craft-holes-ui.ts', "read?.lost.length ? h('p'", 1, '둠 — 653차 「잇지 않은 글: 4-M8 DP 15 | …」(앞은 통째 열쇠, 뒤는 도면의 글 — translate=no인 제 칸)'],
  ['src/app/craft-holes-ui.ts', 'const why = (w: HoleWhy): HTMLElement', 1, '둠 — 653차 「읽지 못한 낱말: …」(앞은 통째 열쇠, 뒤는 도면의 글)'],
  ['src/app/craft-holes-ui.ts', '`구멍 ${fmtInt(s.ids.length)}곳`', 1, '둠 — 653차 「1번 묶음 — 구멍 4곳, ⌀9 · ⌀15」(조각마다 통째 열쇠, 지름은 수뿐)'],
  ['src/app/craft-holes-ui.ts', "h('span', {}, of.by ? BY[of.by]", 1, '둠 — 653차 「지시선이 가리킨 글: 4-⌀9 THRU」(앞은 통째 열쇠, 뒤는 도면의 글)'],
  ['src/app/craft-holes-ui.ts', "if (l.length) out.push(h('span', {}, h('b', {}, name), ': '", 1, '둠 — 653차 「1번 묶음: 드릴의 지름, 종류」(이름마다 통째 열쇠)'],
  ['src/app/craft-holes-ui.ts', 'export const holeWhyRows =', 1, '둠 — 653차 「2번 묶음: 까닭」(번호와 까닭이 저마다 통째 열쇠)'],
  ['src/app/craft-holes-ui.ts', "l.map((k) => fmtInt(k + 1)).join(' · ')", 1, '틀 — 653차 「{0}번 묶음은 뚫지 않았습니다」의 {0}(번호들 「2 · 3」뿐)'],
  ['src/app/craft-turn-ui.ts', "if ('broke' in seen) return refuse(", 1, '둠 — 653차 「둘째 물림: Z-46.5 — 드릴의 끝은 …」(조각마다 통째 열쇠, 자리는 좌표뿐)'],
  ['src/app/craft-ui.ts', 'const name = (l: (Node | string)[][])', 1, '둠 — 653차 「1번 가공: 2번 묶음: 까닭」(조각마다 통째 열쇠. 654차 — 두 번 물리면 「둘째 물림 1번 가공: …」)'],
  // 654차: 밀링의 두 물림
  ['src/app/craft-hold-ui.ts', "const calls = (what: HoldGap['what'])", 1, '둠 — 659차 보지 않은 공구의 번호들 「T1, T3」(번호뿐)'],
  ['src/app/craft-flip-ui.ts', 'export const flipWhyRows =', 1, '둠 — 「둘째 물림: 까닭」 · 「둘째 물림 2번 가공: 까닭」(이름과 까닭이 저마다 통째 열쇠)'],
  ['src/app/craft-flip-ui.ts', "['X0', ': ', X[ask.zero[0]]", 1, '둠 — 「X0: 넘긴 뒤 소재의 왼쪽 옆 — 첫 물림에서 X100 자리」(조각마다 통째 열쇠)'],
  ['src/app/craft-flip-ui.ts', "['Y0', ': ', Y[ask.zero[1]]", 1, '둠 — 위와 같음'],
  ['src/app/craft-flip-ui.ts', "['Z0', ': ', ask.level", 1, '둠 — 「Z0: 받침의 윗면 — 받침의 윗면은 Z0, …」(조각마다 통째 열쇠)'],
  ['src/app/craft-back-ui.ts', '위에서 보아 앞면의', 1, '틀 — 656차 「위에서 보아 앞면의 {0}번과 겹칩니다. …」의 {0}(번호들 「2 · 5」뿐)'],
  ['src/app/craft-back-ui.ts', 'const off = kinds.map(([k, l])', 1, '둠 — 656차 「4 (→ 1), 7 (→ 1): 닫히지 않았습니다. …」(번호와 좌표뿐, 까닭은 통째 열쇠)'],
  ['src/app/craft-thread-ui.ts', '번에 나눠 깎습니다(골의 지름)', 1, '틀 — 655차 「{0}번 가공은 {1}번에 나눠 깎습니다(골의 지름): {2}」의 {2}(지름들뿐)'],
  ['src/app/craft-letter-ui.ts', "h('span', {}, '글꼴에 없는 글자'), ': '", 1, '둠 — 657차 「글꼴에 없는 글자: 가 나」(앞은 통째 열쇠, 뒤는 넣은 글 — translate=no인 제 칸)'],
  ['src/app/craft-letter-ui.ts', "h('span', {}, '거꾸로 보면 다른 번호로 읽힙니다'), ': '", 1, '둠 — 657차 「거꾸로 보면 다른 번호로 읽힙니다: 6900. …」(앞뒤는 통째 열쇠, 가운데는 번호 — translate=no인 제 칸)'],
  ['src/app/sim.ts', 'if (d.nc && tees.length)', 1, '둠 — 658차 「밑이 넓은 홈의 커터 T2: T홈의 머리와 더브테일의 옆면은 보이지 않습니다. …」(660차에 더브테일까지)(앞뒤는 통째 열쇠, 공구 이름은 translate=no인 제 칸)'],
  ['src/app/sim.ts', 'if (d.nc && mills.length)', 1, '둠 — 657차 「나사 밀 T8: 나사의 산은 보이지 않습니다. …」(앞뒤는 통째 열쇠, 공구 이름은 translate=no인 제 칸)'],
  ['src/app/craft-ui.ts', 'for (const { fault: q, card, no } of x.holes)', 1, '둠 — 653차 「1번 가공: 2번 묶음, X20 Y45 — 까닭」(조각마다 통째 열쇠, 자리는 좌표뿐)'],
  ['src/app/craft-ui.ts', 'const opName = (x: Done, k: number)', 1, '둠 — 653차 「3번 가공 (드릴 ⌀6.8)」(갈래는 통째 열쇠, 지름은 수뿐)'],
  ['src/app/craft-ui.ts', 'const [a, b] = [cardNo(x, part), [...new Set(after.map(', 1, '틀 — 648차 「{0}번 가공이 부품을 잘라 낸 뒤에 {1}번 가공이 더 깎습니다」의 {1}(번호들 「2 · 3」뿐)'],
  ['src/app/craft-ui.ts', 'const some = (l: readonly string[]): string', 1, '둠 — 648차 자리들의 목록 「X50 Y40 (2.071), …」(좌표와 수뿐)'],
  ['src/app/craft-ui.ts', "'넣지 않은 값이 있어 짓지 않았습니다.')", 1, '둠 — 646차 「1번 가공: 지름, 회전수」(이름마다 통째 열쇠)'],
  ['src/app/craft-ui.ts', 'const of = (k: number): (Node | string)[]', 1, '둠 — 646차 「1번 가공: 까닭」(번호와 까닭이 저마다 통째 열쇠)'],
  ['src/app/rest-ui.ts', '? [h(\'span\', {}, inch ? `절삭 속도', 1, '둠 — 641차 「절삭 속도 63 m/min · 날 하나의 이송 0.03 mm」(조각마다 통째 열쇠)'],
  ['src/app/rest-ui.ts', "h('span', {}, '넣지 않은 값'), ': '", 1, '둠 — 641차 「넣지 않은 값: 지름, 날 길이」(이름마다 통째 열쇠)'],
  ['src/app/rest-ui.ts', 'const f = (name: string, q: string)', 1, '둠 — 641차 종이의 한 줄 「공구 T7 ø4 · 회전수 S5000 · …」(이름은 통째 열쇠, 값은 translate=no)'],
  ['src/app/rest-ui.ts', 'file: blind.map(', 1, '둠 — 641차 지름을 모르는 공구들의 이름(파일 글 하나로)'],
  ['src/app/rest-ui.ts', 'file: [...dull].map(', 1, '둠 — 641차 날 끝의 꼴을 모르는 공구들의 이름(파일 글 하나로)'],
  ['src/app/cost-order.ts', "const names = (l: readonly number[])", 1, '둠 — 641차 담은 부품들의 이름(사용자의 글 하나로)'],
  ['src/app/cost-order.ts', "h('span', {}, '함께 쓰는 준비'), ' ', file(s.name), ': '", 1, '둠 — 641차 「함께 쓰는 준비 A: 30분을 …」(조각마다 통째 열쇠, 이름은 사용자의 글)'],
  ['src/app/cost-ui.ts', "h('span', {}, LACK[k][0]), ...(names.length", 1, '둠 — 639차 넣지 않은 것 「공구의 값: T1 …, T2 …」(말은 통째 열쇠, 이름은 파일 글 칸)'],
  ['src/app/cost-ui.ts', "return l.length ? li(h('b', {}, counted(x.count)), ': '", 1, '둠 — 639차 가장 드는 것 「10개: 소재 45% · 준비 20%」(조각마다 통째 열쇠)'],
  ['src/app/cost-ui.ts', '...(swaps.length ? [li(', 1, '둠 — 639차 공구 교환 시간이 없는 프로그램 「말: a.nc 5번, b.nc 3번」(조각마다 통째 열쇠)'],
  ['src/app/cost-ui.ts', "h('span', {}, '부품'), ': '", 1, '둠 — 639차 종이의 한 줄 「부품: 이름 · 받는 곳: 이름 · 날짜: …」(조각마다 통째 열쇠, 이름은 사용자의 글)'],
  ['src/app/finish-ui.ts', "t.h === Infinity ? h('b'", 1, '둠 — 637차 「Rz 6.27 µm (Ra 약 1.61)」(조각마다 통째 열쇠)'],
  ['src/app/finish-ui.ts', "list.flatMap((x, k) => (k ? [document.createTextNode(' · '), x] : [x]))", 1, '둠 — 637차 거친 줄 「공구 · 면 · 높이 · 이송」(634차의 목록과 같은 꼴)'],
  ['src/app/finish-ui.ts', "h('span', {}, LACK[k]), ...(lines.length ? [' — '", 1, '둠 — 637차 셈하지 못한 「까닭 — n줄, 줄 이름」(조각마다 통째 열쇠)'],
  ['src/app/finish-ui.ts', "...goal(), ' — ', h('b', {}, headline(rows))", 1, '둠 — 637차 작업 시트의 「넣은 값 — 거친 줄 n개」(조각마다 통째 열쇠)'],
  ['src/app/finish-ui.ts', "mixSpan(lineAtLabel(d, r.line)), ' · ', ...says(r)", 1, '둠 — 637차 작업 시트의 같은 목록 「줄 · 공구 …」(634차와 같은 꼴)'],
  ['src/app/queue-ui.ts', "...known.clash.map(", 1, '둠 — 638차 확인할 것 「T5 번호는 같고 …: 1 T5 …, 2 T5 …」(말은 통째 열쇠, 이름은 파일 글 칸)'],
  ['src/app/queue-ui.ts', "...known.apart.map(", 1, '둠 — 638차 확인할 것 「공구 번호가 다릅니다 …: 1 T3, 2 T7」(위와 같은 꼴)'],
  ['src/app/queue-ui.ts', "...(known.size.length ?", 1, '둠 — 638차 확인할 것(말은 통째 열쇠, 이름은 파일 글 칸)'],
  ['src/app/queue-ui.ts', "...(machines.some((m) => m.slots === null)", 1, '둠 — 638차 확인할 것(말은 통째 열쇠, 기계의 이름은 파일 글 칸)'],
  ['src/app/queue-ui.ts', "h('p', {}, h('span', {}, `꽂는 공구", 1, '둠 — 638차 기계마다의 한 줄 「꽂는 공구 · 시간 · 끝나는 날」(조각마다 통째 열쇠)'],
  ['src/app/queue-ui.ts', "...(own.length ? [note(", 1, '둠 — 638차 앱이 정한 값의 목록(조각마다 통째 열쇠)'],
  ['src/app/finish-ui.ts', "h('span', {}, keepText(k)), ' — '", 1, '둠 — 637차 「까닭 — n줄, 줄 이름」(632차와 같은 꼴)'],
  ['src/app/gauge-ui.ts', 'const regName =', 1, '둠 — 636차 「D12 반경 보정 · T2」(기계의 칸 이름과 공구는 옮기지 않음)'],
  ['src/app/gauge-ui.ts', "if (r.kind === 'rad' && !how)", 1, '둠 — 636차 넣는 법을 모를 때의 두 값(조각마다 통째 열쇠)'],
  ['src/app/gauge-ui.ts', "bad.map((b) => b + 1).join(', ')", 1, '둠 — 636차 읽지 못한 줄의 번호 나열(수)'],
  ['src/app/gauge-ui.ts', "own(rows[n]!, n), ': '", 1, '둠 — 636차 「치수 이름: 까닭」(이름은 사용자 글이거나 통째 열쇠)'],
  ['src/app/gauge-ui.ts', 'const names = (full', 1, '둠 — 636차 치수의 이름 나열(이름은 사용자 글이거나 통째 열쇠)'],
  ['src/app/gauge-ui.ts', "h('p', {}, regName(r), ' — '", 1, '둠 — 636차 「보정 — 더할 값 · 까닭」(조각마다 통째 열쇠)'],
  ['src/app/gauge-ui.ts', "own(f.row, f.n), ': '", 1, '둠 — 636차 「치수 이름: 공차를 벗어남」(조각마다 통째 열쇠)'],
  ['src/app/gauge-ui.ts', "own(f.row, f.n), ' — '", 1, '둠 — 636차 「치수 이름 — 까닭」(조각마다 통째 열쇠)'],
  ['src/app/gauge-ui.ts', "spot.terms.map((t) => t.reg).join(', ')", 1, '뺌 — 636차 기계의 칸 이름 나열(D12 · H2, translate=no)'],
  ['src/app/tour-ui.ts', 'const left = [...plan.kept]', 1, '둠 — 635차 「묶지 않은 까닭 — 몇 줄, 처음 줄」(632차 이송의 목록과 같은 꼴, 조각마다 통째 열쇠)'],
  ['src/app/tour-ui.ts', "h('ul', { class: 'tr-groups' }", 1, '둠 — 635차 묶음 「공구 · 사이클 · 구멍 수 · 줄 — 까닭」(조각마다 통째 열쇠, 사이클은 translate=no)'],
  ['src/app/join-ui.ts', "no2(i), h('span', {}, ' · '), no2(j)", 1, '둠 — 625차 겹치는 두 프로그램 「1 이름 · 2 이름」(이름은 파일 글)'],
  ['src/app/join-ui.ts', "`새 파일 ${fmtInt(x.at + 1)}번 줄`), ' · '", 1, '둠 — 625차 바뀐 줄의 자리 「새 파일 N번 줄 · 몇 번째 프로그램」(조각마다 통째 열쇠)'],
  ['src/app/join-ui.ts', "번 → ${fmtInt(made.swaps[1])}번`), ' · '", 1, '둠 — 625차 「공구 교환 a번 → b번 · 예상 시간 …」(조각마다 통째 열쇠)'],
  ['src/app/sheet.ts', "...(moved ? [' (', h('span', {}, '파일에 적힌 값')", 1, '둠 — 645차 「G55 X98 Y0 Z8 (파일에 적힌 값 X95 Y0 Z8)」(낱말은 제 열쇠, 나머지는 수와 G 코드)'],
  ['src/app/sim.ts', "(name ? ['옆 자리의 소재', name] : [])", 1, '둠 — 645차 「깊이 2 mm · 옆 자리의 소재 · G55」(번역층이 조각마다 옮김)'],
  ['src/app/join-ui.ts', "tell(h('b', {}, '넣지 않은 값'), ': '", 1, '둠 — 644차 「넣지 않은 값: X 간격, Y 간격」(이름마다 통째 열쇠)'],
  ['src/app/join-ui.ts', "h('span', {}, '기계의 이동 범위'), ': '", 1, '둠 — 644차 「기계의 이동 범위: 기계 · 모두 범위 안입니다.」(place-ui.ts와 같은 꼴)'],
  ['src/app/join-ui.ts', "h('span', {}, it.name), ' · '", 1, '둠 — 626차 고정구에 닿는 줄 「줄 · 공구 → 고정구 · 깊이」(조각마다 통째 열쇠)'],
  ['src/app/join-turn-ui.ts', "`새 파일 ${fmtInt(x.at + 1)}번 줄`), ' · '", 1, '둠 — 630차 바뀐 줄의 자리 「새 파일 N번 줄 · 몇 번째 프로그램」(조각마다 통째 열쇠)'],
  ['src/app/join-turn-ui.ts', "번 → ${fmtInt(made.swaps[1])}번`), ' · '", 1, '둠 — 630차 「공구 교환 a번 → b번 · 예상 시간 …」(조각마다 통째 열쇠)'],
  ['src/app/hole-ui.ts', "l.flatMap((x, i) => [...(i ? [document.createTextNode(' · ')] : [])", 1, '둠 — 626차 구멍 점검의 말 「공구 · 갈래 · 지름 · 끝 · …」(조각마다 통째 열쇠)'],
  ['src/app/hole-ui.ts', "f.gone.map((x) => toolText(g, x.prog, x.tool)).join(', ')", 1, '둠 — 626차 CSV의 빠진 공구 나열(파일 글)'],
  ['src/app/air-ui.ts', "list.flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x]))", 1, '둠 — 617차 이송으로 허공을 지난 길 「공구 · 시간 · 방향 · 거리 · 자리」(605차 많이 깎는 곳과 같은 꼴 — 조각마다 통째 열쇠)'],
  ['src/app/reach-ui.ts', "].flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x]))", 1, '둠 — 618차 범위를 넘는 줄 「(줄 ·) 축과 넘은 값 · 기계 좌표」(조각마다 통째 열쇠)'],
  ['src/app/reach-ui.ts', "r.comp.slice(0, 8).flatMap((c, i) => [i ? ' · ' : ' '", 1, '둠 — 619차 옮긴 길로 본 보정의 「반지름 (얻은 데)」 나열(조각마다 통째 열쇠)'],
  ['src/app/reach-ui.ts', "' (', h('span', { translate: 'no' }, shop.get().use), ')'", 1, '둠 — 619차 작업 시트의 「답 (기계의 이름)」(이름은 사용자 글)'],
  ['src/app/cond-ui.ts', "l.flatMap((x, i) => [...(i ? [document.createTextNode(' · ')] : [])", 1, '둠 — 619차 절삭 조건의 목록 「공구 · 벗어난 값 · 한계의 몇 배 · …」(조각마다 통째 열쇠)'],
  ['src/app/cond-ui.ts', "tools.flatMap((t, i) => [i ? ', ' : '', spanOf(o, t)]), '): '", 1, '둠 — 619차 작업 시트의 「넣은 한계 이름 (공구, 공구): 값」'],
  ['src/app/comp-ui.ts', "h('span', { translate: named !== undefined ? 'no' : null }, name), ': ', h('b'", 1, '둠 — 621차 「공구: 길 (까닭)」(조각마다 통째 열쇠, 이름은 파일 글)'],
  ['src/app/comp-ui.ts', "'반경 보정을 켠 이동:'), ' ', ...list.flatMap(({ text }, i) => [i ? ' · '", 1, '둠 — 621차 작업 시트의 공구 나열(조각마다 통째 열쇠)'],
  ['src/app/replace-ui.ts', "top.slice(0, NEAR).map(([w, n]) => `${w} × ${fmtInt(n)}`).join(' · ')", 1, '둠 — 621차 낱말이 달라 뺀 것 「X10 × 3 · X1.5 × 1」(프로그램의 글과 수라 옮기지 않음)'],
  ['src/app/port-ui.ts', "h('span', {}, '없는 코드'), ...(r.instead ? [' · ', h('span', {}, '대신'), ' '", 1, '둠 — 620차 「없는 코드 · 대신 G154 P」(조각마다 통째 열쇠, 코드는 옮기지 않음)'],
  ['src/app/port-ui.ts', "h('b', {}, k), ': ', ...says", 1, '둠 — 620차 「컨트롤러: 뜻 근거」(조각마다 통째 열쇠)'],
  ['src/app/port-ui.ts', "h('span', {}, label), document.createTextNode(': '), says]", 1, '둠 — 622차 작업 시트의 「설정: 고른 것」(조각마다 통째 열쇠)'],
  ['src/app/port-ui.ts', "h('span', {}, '줄:'), ' ', ...some.flatMap((l, k) => [k ? ', '", 1, '둠 — 622차 작업 시트의 줄 번호 나열(수와 파일 글)'],
  ['src/app/port-ui.ts', "h('span', {}, '받는 컨트롤러'), ': ', h('span', { translate: 'no' }, nameOf(to))", 1, '둠 — 622차 작업 시트의 「받는 컨트롤러: 이름」(이름은 옮기지 않음)'],
  ['src/app/port-ui.ts', "(this.count > 0 ? [document.createTextNode(' · '), mixSpan(this.summary())]", 1, '둠 — 622차 작업 시트의 판정과 이동이 달라지는 곳(조각마다 통째 열쇠)'],
  ['src/app/port-ui.ts', "[this.marks.get(near)!.join(' · ')]]", 1, '둠 — 620차 앞 줄의 코드 나열(코드라 옮기지 않음)'],
  ['src/app/port-ui.ts', "[[s.codes.join(' · ')]]", 1, '둠 — 620차 자리의 코드 나열(코드라 옮기지 않음)'],
  ['src/app/port-ui.ts', "document.createTextNode(' · '), h('span', {}, `모르는 줄", 1, '둠 — 620차 「달라지는 줄 N · 모르는 줄 N」(조각마다 통째 열쇠)'],
  ['src/app/kit-ui.ts', "l.flatMap((x, i) => [...(i ? [document.createTextNode(' · ')] : [])", 1, '둠 — 623차 공구 수명의 목록 「공구 · 드는 몫 · 몇 개마다 · …」(조각마다 통째 열쇠)'],
  ['src/app/kit-ui.ts', "(v.length ? v.join(', ') : '—')", 1, '뺌 — 623차 H·D 번호 목록(수)'],
  ['src/app/kit-ui.ts', "l.flatMap((t, i) => [i ? ', ' : '', numberOf(t)])", 1, '둠 — 623차 같은 공구의 번호 나열(T 번호)'],
  ['src/app/kit-ui.ts', "h('span', {}, file(p.name), ': ', file(t.name", 1, '둠 — 623차 「프로그램: 공구 이름」(둘 다 파일 글)'],
  ['src/app/kit-ui.ts', "[file(x.prog.name), ' · ']", 1, '둠 — 623차 「프로그램 · 번호」(둘 다 파일 글)'],
  ['src/app/kit-ui.ts', "numbers.flatMap((n, i) => [i ? ', ' : '', n])", 1, '둠 — 623차 수명 칸의 이름 「T1, T5 이름」(T 번호와 파일 글)'],
  ['src/app/kit-ui.ts', "...(left ? [' · ', h('span', {}, `수명이나 개수를", 1, '둠 — 623차 「드는 공구 N개 · 세지 않은 공구 N개」(조각마다 통째 열쇠)'],
  ['src/app/kit-ui.ts', "file(lives().use), ': '", 1, '둠 — 623차 작업 시트의 「넣은 수명 재질: 공구마다의 값」(재질은 사용자 글)'],
  ['src/app/cond-ui.ts', "map((b) => WHAT[b.what]).join(' · ')", 1, '둠 — 619차 CSV에서 한 조건이 벗어난 것의 나열(조각마다 통째 열쇠)'],
  ['src/app/reach-ui.ts', "x.without.join(' · ')", 1, '둠 — 618차 몰라서 뺀 원점 · 길이의 이름(기계의 낱말)'],
  ['src/app/reach-ui.ts', "map((a) => AXES[a]).join(' · ')", 1, '둠 — 618차 축 이름 나열'],
  ['src/app/reach-ui.ts', "blank.join(' · ')", 2, '둠 — 618차 넣지 않은 원점 · 길이의 이름(기계의 낱말), 619차 CSV의 같은 말'],
  ['src/app/air-ui.ts', "h('li', {}, at(closest(l).move), ' · ', ...says(o, closest(l), l))", 1, '둠 — 617차 작업 시트의 같은 목록 「줄 · 공구 …」(607차와 같은 꼴)'],
  ['src/app/edit-ui.ts', "k ? ', ' : ''", 1, '둠 — 615차 적을 수 없는 글자가 든 줄들 「N번 줄 é, M번 줄 漢」(줄 이름은 통째 열쇠, 글자는 파일 글)'],
  ['src/app/fixture-ui.ts', "says.flatMap((x, i) => (i ? [document.createTextNode(' · '), ...x] : x))", 1, '둠 — 613차 고정구에 닿은 줄 「공구 덩이 · 고정구 · 깊이」(조각마다 통째 열쇠)'],
  // 607차: 작업 시트에 싣는 깎는 양
  ['src/app/load-ui.ts', "h('li', {}, at(s!.move), ' · ', ...spotSays(o, s!, rest.length))", 1, '둠 — 「줄 · 공구 · 보통의 N배 · …」(조각마다 통째 열쇠)'],
  ['src/app/sim.ts', "`깎은 소재 상자: ${box.max.map(", 1, '둠 — 크기 「가로 × 세로 × 높이」(수뿐, 틀은 통째 열쇠)와 정한 곳'],
  ['src/app/sim.ts', "return [i ? ' · ' : ' ', h('span', { translate: named", 1, '둠 — 「공구 · 종류 · 지름 · 출처」의 나열(조각마다 통째 열쇠)'],
  // 581차: 견준 결과 CSV의 「함께 읽은 파일」 칸
  ['src/app/export-data.ts', "text(calledBy(r).join(', '))", 1, '뺌 — CSV 파일 이름 목록(파일 글)'],
  // 588차: 한꺼번에 인쇄·저장 — 고르는 상자의 「짝 · 결과」, 첫 쪽 칸의 조각 나눔, 시트 머리의 「번호 · 짝 · 어느 쪽 파일」(조각마다 통째 열쇠)
  ['src/app/compare-set.ts', "mixSpan(rowName(r)), ' · ', mixSpan(rowText(r)", 1, '둠 — 「짝 · 결과」'],
  // 589차: 그 상자의 상태 글 「담을 짝 N개 · 고른 것에서 뺀 짝 · 약 N쪽」(조각마다 통째 열쇠 — 사전이 「 · 」 조각을 하나씩 찾음)
  ['src/app/compare-set.ts', "[`인쇄하면 약 ${fmtInt(pagesOf(set))}쪽`] : [])].join(' · ')", 1, '둠 — 상태 글의 조각 나눔'],
  // 598차: 표와 인쇄의 짝이 없는 파일 줄 「저쪽 파일 — 정하지 못한 까닭」(이름은 파일 글, 까닭은 통째 열쇠)
  ['src/app/compare-set.ts', "whyText(d, name)], ' — ')", 1, '둠 — 「파일 — 까닭」'],
  ['src/app/set-sheet.ts', "el.append(i ? ' · ' : '', x)", 1, '둠 — 첫 쪽 칸의 조각 나눔'],
  ['src/app/set-sheet.ts', "mixSpan(title), ' · ', h('span', {}, SHEET_OF[s])", 1, '둠 — 「짝 · 어느 쪽 파일」'],
  // 576차: 까닭 줄의 줄 목록 「줄 3, 줄 4」와 바뀐 값 「G54 → G55, G90 → G91」(G 코드)
  ['src/app/compare-ui.ts', "[`${v} → ${q[n]}`])).join(', ')", 1, '뺌 — 바뀐 G 코드 목록(파일 글 칸 — 옮기지 않음)'],
  ['src/app/compare-ui.ts', "if (row) row[0] = [...row[0], ', ', ...lineLabel(this.d, la)];", 1, '둠 — 줄 이름 목록 나눔'],
  ['src/app/moved-ui.ts', "=> mix`${fileText(f)} · 줄 ${fmtInt(n)}`), ', ')}", 1, '둠 — 자리 목록 나눔(쉼표·화살표를 낀 조각은 틀 열쇠 셋으로 — app/moved587 시험이 네 언어로 본다)'],
  ['src/app/moved-ui.ts', "new Set(l.map((x) => x[0]))].join(', ')", 1, '뺌 — CSV 파일 이름 목록(파일 글)'],
  // 577차: 판재 견주지 못한 부분 「연 문서 · 까닭」, 고른 가공의 자리 목록(좌표 — 파일 글 칸), 작업 시트의 수·G 코드 목록과 경고 「줄 N · 까닭 · 모두 N번」(조각마다 통째 열쇠)
  ['src/app/compare-panel.ts', "k ? '견준 파일' : '연 문서'), ' · ', mixSpan(what)", 1, '둠 — 「쪽 · 알림」(compare-ui.ts와 같은 꼴)'],
  ['src/app/sheet.ts', "sort((a, b) => a - b).join(', ')", 1, '뺌 — H·D 번호 목록(수)'],
  ['src/app/sheet.ts', "k & FLAG_INVERSE_TIME ? 'G93'", 1, '뺌 — 이송 범위 목록(수·G 코드)'],
  ['src/app/sheet.ts', "k === 2 ? 'G96'", 1, '뺌 — 회전수 범위 목록(수·G 코드)'],
  ['src/app/sheet.ts', "wcsLabel(i, nc.dialect)).join(', ')", 1, '뺌 — 작업 좌표계 목록(G 코드)'],
  ['src/app/sheet.ts', "' (', h('span', { class: 'nb' }, fmtPt(b.min)), ' / '", 1, '둠 — 소재 상자 「길이 × 폭 × 높이 (최소 / 최대)」(수뿐)'],
  ['src/app/sheet.ts', "it.line >= 0 ? ' · ' : null, h('span', {}, it.text)", 1, '둠 — 경고 「줄 · 까닭 · 모두 N번」'],
  // 591차: 목표 모양과 소재의 범위(축 · 수 · 단위 — 옮길 글 없음)
  ['src/app/target-ui.ts', "${fmtNum(b.max[a]!)}`).join(' · ')} ${u}`", 1, '뺌 — 「X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 mm」(글자와 수뿐)'],
  // 595차: 3MF · OBJ의 부품 고르기
  ['src/app/target-ui.ts', "[i ? ' · ' : '', mixSpan(m)]", 1, '둠 — 596차 나눌 자리의 줄(줄 이름 · 그 줄의 글 · 공구 — 마디마다 따로 옮겨, 줄 이름의 틀이 프로그램 글까지 잡지 않게)'],
  ['src/app/target-ui.ts', "mixText([fileText(d.name), ' · ', '나눌 자리'])", 1, '둠 — 601차 더한 파일의 나눌 자리 목록의 이름 「파일 · 나눌 자리」'],
  ['src/app/target-ui.ts', "mixText([`부품 ${fmtInt(k + 1)}`, ' · ', fileText(q.name)])", 1, '둠 — 「부품 N · 이름」(「가공 N · 이름」 꼴)'],
  ['src/app/whole.ts', "h('span', {}, name(r)), ' · ', h('span', {}, `절삭 이동", 1, '둠 — 합친 면의 목록 「면 이름 · 절삭 이동 N개」(조각마다 통째 열쇠, 610차)'],
  ['src/app/sim.ts', "s.name.replaceChildren(h('span', {}, `가공", 1, '둠 — 깎기 따라가기 「가공 N · 이름」'],
];
const BETWEENS: Row[] = [
  ['src/app/craft-job-ui.ts', '`${s.at}: ${s.was}', 1, '둠 — 660차 모르는 칸의 자리와 파일의 값(파일의 글 — translate=no인 제 칸)'],
  ['src/app/craft-sizes-ui.ts', '`${out.title} · ${title}`', 1, '둠 — 660차 칸이 든 데의 이름을 잇는 것(화면에는 마디마다)'],
  ['src/app/craft-sizes-ui.ts', '...clash.map((c) =>', 1, '둠 — 660차 규격마다 다른 공구의 번호와 치수'],
  ['src/app/craft-turn-ui.ts', '`${title} · ${at}`', 1, '둠 — 660차 계단을 부르는 이름 「바깥 모양 · 1번째 계단」(화면에는 마디마다)'],
  ['src/app/craft-turn-ui.ts', 'const named = (name: string): string =>', 1, '틀 — 647차 「{0}번째 계단: {1}」(칸의 이름)'],
  ['src/app/craft-section-ui.ts', 'const text = some.slice(0, 6)', 1, '둠 — 650차 들어갔다 나오는 자리와 두께(좌표와 수뿐)'],
  ['src/app/craft-turn-ui.ts', 'const text = l.slice(0, 6)', 1, '둠 — 650차 귀에 남는 자리와 두께(좌표와 수뿐)'],
  ['src/app/craft-turn-ui.ts', 'const spot = (q: { from: number; to: number; t: number }): string', 1, '둠 — 651차 남은 데의 앞뒤와 두께(좌표와 수뿐)'],
  ['src/app/craft-back-ui.ts', 'const box = f.check(', 1, '둠 — 656차 숨은선 윤곽의 번호와 크기 「2: 30 × 20」(수뿐), 레이어의 이름(파일의 글)'],
  ['src/app/craft-draw-ui.ts', '`${l.name} (${fmtInt(l.count)})`', 1, '둠 — 648차 레이어의 이름과 든 것의 수(파일의 글과 수뿐)'],
  ['src/app/craft-sizes-ui.ts', 'const by = values[x.row]!.flatMap(', 1, '둠 — 661차 표 파일의 「W: 101 / 2 = 50.5」(사람이 지은 열의 이름과 적은 식과 값)'],
  ['src/app/craft-solid-ui.ts', "parts.length > 1 ? f.row('부품'", 1, '둠 — 661차 고르는 칸의 「2: body」(번호와 파일이 적은 부품의 이름)'],
  ['src/app/craft-ui.ts', '`${spot(q)} (${len(v)})`', 1, '둠 — 648차 자리와 잰 값의 목록 「X50 Y40 (2.071), …」(좌표와 수뿐. 649차에 한 줄로 모음)'],
  ['src/app/craft-ui.ts', '같은 번호의 공구인데 지름이 다릅니다: ${a}, ${b}', 1, '틀 — 646차 「같은 번호의 공구인데 지름이 다릅니다: {0}, {1}」(지름 둘)'],
  ['src/app/queue-ui.ts', 'const whenText =', 1, '둠 — 638차 걸 차례의 때 「12-28 · 6:31」(수뿐, translate=no)'],
  ['src/app/queue-ui.ts', "class: 'qu-bar', role: 'img'", 1, '둠 — 638차 막대의 이름 「기계: 프로그램 → 프로그램」(파일 글, 옮기지 않음)'],
  ['src/app/gauge-ui.ts', 'const spotText =', 1, '둠 — 636차 고르기의 글 「종류 값 · 공구 줄 – 공구 줄」(조각마다 옮긴 뒤 이음, 공구 이름은 파일 글)'],
  ['src/app/power-ui.ts', 'names: `${stuff} · ${spindle}`', 1, '둠 — 634차 재료와 기계의 이름(사용자 글, translate=no)'],
  ['src/app/power-ui.ts', 'file(`${name} (${text})`)', 1, '둠 — 634차 재료의 이름과 값(사용자 글과 수, translate=no)'],
  ['src/app/join-ui.ts', '`${fmtInt(k + 1)} · ${toolText(t)}`', 1, '둠 — 625차 고르기의 「몇 번째 프로그램 · 공구」(수와 파일 글)'],
  ['src/app/kit-ui.ts', '`${list(use.h)} · ${list(use.d)}`', 1, '둠 — 623차 표의 「H · D」 번호(수)'],
  ['src/app/kit-ui.ts', '` (${fmtNum(plan.share * 100', 1, '둠 — 623차 수명의 몫 「(38%)」(수뿐)'],
  ['src/app/reach-ui.ts', "'aria-label': `${label} — ${AXES[a]}`", 1, '둠 — 618차 칸의 이름 「최소 — X」(기계·읽기 설정의 좌표 칸과 같은 꼴)'],
  // 574차: 표 CSV의 줄 칸(파일 글 · 수 — 코드 탭과 같은 꼴)·STL 머리 80바이트(파일 속 영어 글 — 화면 글 아님)
  ['src/app/export-data.ts', '`${at.file} · ${at.local}`', 1, '둠 — CSV 줄 칸 「파일 · 줄」'],
  ['src/app/export-data.ts', '`OpenCAD NC viewer - ${what} (${unitLabel(', 1, '뺌 — STL 머리(영어, 화면 글 아님)'],
  // 575차: 견주기 탭의 오류(「파일: 까닭」 — 열기 오류와 같은 mix 틀)·형식 줄(정보 탭 「G-code 형식 · 단위」 칸과 같은 꼴 — 나눔 글 조각마다 통째 열쇠)
  ['src/app/compare-ui.ts', '${fileText(this.title)}: ${errorParts(', 1, '둠 — 「파일: 까닭」(열기 오류 꼴)'],
  // 592차: 아래에서 깎는 프로그램을 읽지 못함
  ['src/app/shape-setup.ts', '${lineAtLabel({ job: null }, w.line)}: ${w.text}', 1, '둠 — 596차 「N번 줄: 까닭」(해석 경고 꼴)'],
  ['src/app/target-ui.ts', '${fileText(s.title)}: ${errorParts(', 1, '둠 — 「파일: 까닭」(열기 오류 꼴)'],
  // 597차: 물림이 여럿일 때 칸과 단추의 이름(한곳 named — 「{0}번째 물림: 앞으로」처럼 통째 열쇠가 사전에 있다)
  ['src/app/target-ui.ts', '`${of}: ${text}`', 1, '둠 — 「N번째 물림: 단추 이름」(통째 열쇠)'],
  // 578차: 여러 장 견주기의 견주지 못한 파일
  ['src/app/compare-set.ts', 'mix`${rowName(r)}: ${r.text!}`', 1, '둠 — 「파일: 까닭」(열기 오류 꼴, 583차: 옮긴 파일은 「앞 → 뒤: 까닭」)'],
  // 583차: 폴더째 견줄 때 파일 수와 폴더 이름
  ['src/app/compare-set.ts', 'mix`${fmtCount(side.files.length)} · ${fileList(side.folder)}`', 1, '둠 — 「파일 수 · 폴더 이름」(수와 파일 글)'],
  // 598차: 정하지 못한 짝의 두 파일(통째 열쇠 「{0}, {1} 가운데 어느 것인지 알 수 없음」)
  ['src/app/compare-set.ts', 'mix`${name(to[0]!)}, ${name(to[1]!)} 가운데', 1, '둠 — 틀 열쇠 하나'],
  // 588차: 여러 짝을 담은 종이의 짝 제목
  ['src/app/set-sheet.ts', 'mix`${fmtInt(i + 1)} · ${rowName(r)}`', 1, '둠 — 「번호 · 짝」(수와 파일 글)'],
  ['src/app/compare-ui.ts', '`${NC_DIALECT_NAMES[nc.dialect]} · ${nc.units}`', 1, '둠 — 형식 · 단위(정보 탭 꼴)'],
  ['src/app/app.ts', '`${formatBytes(e.size)} · ${formatRecentTime', 1, '둠 — 최근 문서 크기·시각(translate="no" 칸)'],
  // 473차: 셋째 — 「읽지 않은 파일」 알림의 이진 까닭(unreadWhy — 같은 사전 틀)
  ['src/app/app.ts', '}: ${BINARY_MESSAGE}`', 3, '사전 틀 — 「{0}: 글 파일이 아닌 …」(값이 꼴을 정함)'],
  // 325차: 까닭을 errorParts로(날 글은 lang="en" 자리, 날 글만이면 원문 「파일을 읽지 못했습니다(…).」 — 틀 「{0}: {1}」·「{0}: 파일을 읽지 못했습니다({1}).」) — 줄 수 그대로
  ['src/app/app.ts', '}: ${errorParts(e, true, true)}`)', 3, '224차 틀 「{0}: {1}」 — 열기 오류 「이름: 까닭」(openUrl·openBuffer, 274차 addFiles 사본 실패)'],
  ['src/app/app.ts', '}: ${emptyProgramParts(res)}`)', 1, '224차 틀 「{0}: {1}」 — 그릴 것이 없는 프로그램 알림'],
  ['src/app/app.ts', 's.state.replaceChildren(...mixNodes(st ? mix`${st.motion}', 1, '둠 — 재생 띠 상태'],
  // 342차: 줄 번호는 fmtInt(셈 수 꼴 — lineLabel 「줄 N」과 같은 글)
  ['src/app/doc.ts', 'mix`${fileText(j.file)} · ${fmtInt(j.local)}번 줄`', 1, '사전 틀 — 「{0} · {1}번 줄」'],
  // 258차: 이동 상태(원호 글)·고른 것 요약(selectionSummary)은 doc.ts에서 판단 띠 조각의 doc-late.ts로 옮겼다(글자 그대로)
  ['src/app/doc-late.ts', '`중심 ${fmtPt(ownAt(nc, i, c), nc.lathe)} · R', 1, '둠 — 원호 「중심 · R · 방향」'],
  // 578차: 기운 각과 방향 벡터 — 사전 틀 「공구 기움 {0}° ({1}, {2}, {3})」이 줄 전체를 옮긴다
  ['src/app/doc-late.ts', '`공구 기움 ${fmtNum(tiltOf(v), 1)}° (${fmtPt(v)})`', 1, '사전 틀 — 「공구 기움 {0}° ({1}, {2}, {3})」'],
  ['src/app/doc-late.ts', 'return mix`${head} · ${moveSummary', 1, '둠 — 고른 것 요약'],
  // 608차: 프로그램이 적은 모서리 폭
  ['src/app/doc-late.ts', 'mix`${name} · ${lineAtLabel(d, line)}`', 1, '둠 — 608차 「폭 · 줄」(폭의 이름은 통째 열쇠)'],
  ['src/app/doc-late.ts', "mix`${lineAtLabel(d, d.nc!.pace!.unread[0]!)}: ${", 1, '사전 틀 — 608차 「{0}번 줄: {1}」'],
  // 609차: 회전축이 묶는 이송
  ['src/app/doc-late.ts', 'mix`${lineAtLabel(d, runs[0]![0])}: ${', 1, '사전 틀 — 609차 작업 시트 「{0}번 줄: {1}」'],
  ['src/app/doc-late.ts', 'mix`${lineAtLabel(d, low[3])}: ${', 1, '사전 틀 — 609차 작업 시트 「{0}번 줄: {1}」'],
  ['src/app/panel-info.ts', "mix`${'이송에 드는 가장 빠른 회전'} · ${lineAtLabel(d, nc.turning.peakLine)}`", 1, '둠 — 609차 「이름 · 줄」(이름은 통째 열쇠)'],
  // 573차: 옆면·아랫면 이름을 앞에(긴 이름은 뒤가 잘린다)
  ['src/app/doc-late.ts', 'mix`가공 ${op.index + 1} · ${op.side ? `${op.side} · ` : \'\'}${opLabel(d, op)}', 1, '둠 — 고른 가공 요약'],
  ['src/app/doc-late.ts', 'mix`${itemName(d, p.id, item?.name, item?.group)} · ${fmtPt', 1, '둠 — 고른 것 요약'],
  ['src/app/keysnap.ts', 'mix`${lineLabel(d, line)} · ${moveSummary', 1, '둠 — 가상 커서 고르기 이름'],
  ['src/app/keysnap.ts', 'mix`가공 ${op.index + 1} · ${op.side ? `${op.side} · ` : \'\'}${opLabel(d, op)}', 1, '둠 — 가상 커서 고르기 이름'],
  ['src/app/format.ts', '`${fmtX(p[0], lathe)}, ${fmtNum(p[1])}', 1, '뺌 — 좌표 수(숫자 단위)'],
  ['src/app/measure.ts', '`잠근 ${base} · ${t === ', 1, '둠 — 측정 잠금 이름'],
  ['src/app/measure.ts', 'return `${a} · ${tracked === ', 1, '둠 — 측정 끌어온 점 이름'],
  ['src/app/measure.ts', '`끌어온 점에서 ${a} · ${tracked === ', 1, '둠 — 측정 끌어온 점 이름'],
  ['src/app/panel.ts', 'p.state.replaceChildren(...mixNodes(mix`${st.motion}', 1, '둠 — 패널 재생 상태'],
  ['src/app/comp-ui.ts', '`${j.file} · ${j.local}`', 1, '뺌 — 작업 파일 이름 · 줄 수(payload.ts와 같은 꼴, 621차)'],
  ['src/app/payload.ts', '`${job.files[k]} · ${k ?', 1, '뺌 — 작업 파일 이름 · 줄 수'],
  ['src/app/measure-lock.ts', 'TRACK_PERPENDICULAR_LABEL} · ${MEET_AT[m]} 위`', 1, '둠 — 측정 만나는 점 이름'],
  ['src/app/measure-lock.ts', '`${head} · ${now}`', 1, '둠 — 잠금 글 · 코어 다시 구한 알림(가상 커서 알림 영역)'],
  ['src/app/panel-info.ts', 'tr.title = `${tr.title} · ${cutRangeText', 1, '둠 — 공구 줄 풍선'],
  ['src/app/panel-info.ts', '`${fmtInt(st.grooves ?? 0)} · ${fmtInt(st.pockets ?? 0)}`', 1, '둠 — 정보 탭 셈 줄(수 — 342차 fmtInt)'],
  ['src/app/panel-info.ts', '`자동 (${NC_DIALECT_NAMES[nc.dialect]})`', 1, '사전 틀 — 「자동 ({0})」'],
  ['src/app/panel-info.ts', 'r.source ? ` (${r.source})`', 1, '둠 — 보정 구간 반지름(그린 뒤 조각으로 바뀜 — 정보·공구 탭 괄호 반반)'],
  ['src/app/panel-info.ts', '`${no} · ${TIP_SIDE[n]}`', 1, '둠 — 선반 공구 방향 번호와 쪽 「3 · X− Z−」(566차 — 글자·기호뿐)'],
  ['src/app/panel-info.ts', "row('G-code 형식 · 단위'", 1, '둠 — 정보 탭 셈 줄'],
  ['src/app/panel-info.ts', "row('줄 · 실행 블록'", 1, '둠 — 정보 탭 셈 줄(수)'],
  ['src/app/panel-info.ts', "row('이송 · 급속 · 휴지'", 1, '둠 — 정보 탭 셈 줄(시간)'],
  ['src/app/panel-info.ts', "row('공구 교환 · 원호 · 구멍'", 1, '둠 — 정보 탭 셈 줄(수)'],
  ['src/app/panel-info.ts', '`${label} — ${axes[a]}`', 1, '둠 — 축마다의 칸 이름 「이름 — X」(두 언어 「 — 」 다수. 609차: 회전축 지름은 A · B · C)'],
  ['src/app/panel-info.ts', '`자동 (${read} 체계)`', 1, '사전 틀 — 「자동 (A 체계)」 등'],
  ['src/app/panel-info.ts', '`예: ${deg}에서 자루 쪽은 (${fmtPt(kinDir(kin, at))})`', 1, '사전 틀 — 「예: {0}에서 자루 쪽은 ({1}, {2}, {3})」(579차)'],
  ['src/app/sim.ts', '`자동 (${autoN})`', 1, '사전 틀 — 「자동 ({0})」'],
  ['src/app/load-ui.ts', '`${formatDuration((total * (k + 0.5)) / GRAPH)} / ${formatDuration(total)} · ${rate(g[k]!)}`', 1, '둠 — 605차 부피율 그림에서 짚은 때 「시각 / 모두 · 값」(수와 단위뿐)'],
  ['src/app/sim.ts', '`${name} · ${seat.name}`', 2, '둠 — 614차 닿은 줄의 고정구 「바이스 · 면 이름」과 645차 놓은 고정구의 표의 「클램프 1 · G55」(번역층이 「 · 」로 나눠 옮김 — 시험 touch614)'],
  ['src/app/sheet.ts', "`${s.n} · ${s.wcs ?? '→'}", 1, '둠 — 644차 자리마다의 원점 「2 · G55 X95 Y0 Z8」(수와 G 코드뿐)'],
  ['src/app/mix-ui.ts', '× 길이 ${w.len(y.h)}, ${fmtInt(y.n)}개`', 1, '사전 틀 — 644차 「폭 {0} × 길이 {1}, {2}개」'],
  ['src/app/turn-ui.ts', '`${at.file} · ${at.local}`', 1, '둠 — 614차 여러 파일 작업의 줄 「파일 · 그 파일의 줄」(62차 jobLineText와 같은 꼴)'],
  ['src/app/fixture-ui.ts', '`${name} — ${label} — 최소`', 1, '둠 — 613차 클램프의 칸 이름 「클램프 N — X 범위 — 최소」(축과 끝마다 틀 열쇠)'],
  // 582차: 깎을 면의 이름(584차: 작업 시트와 함께 쓰려고 faces.ts로) — 사전 틀이 「공구 기움 …」을 줄째 옮기고, 좌표계는 「 · G55」(G 코드)로 잇는다
  ['src/app/faces.ts', '`공구 기움 ${fmtNum(tiltOf(f.dir), 1)}° (${fmtPt(f.dir)})`', 1, '사전 틀 — 「공구 기움 {0}° ({1}, {2}, {3})」'],
  ['src/app/faces.ts', '`${name} · ${wcs}`', 1, '둠 — 면 이름 · 작업 좌표계(G 코드)'],
  ['src/app/craft-two-ui.ts', 'export const leftRows =', 1, '둠 — 652차 두 물림에서 남은 데 「Z-8 ~ Z-12 (1)」(좌표와 수뿐, translate=no인 제 칸)'],
];

/** 그 꼴에 걸리는 src 줄(주석 줄 뺌) */
function sites(re: RegExp): { file: string; line: string }[] {
  const out: { file: string; line: string }[] = [];
  for (const dir of DIRS)
    for (const n of readdirSync(join(ROOT, dir)).filter((x) => x.endsWith('.ts')).sort())
      for (const line of readFileSync(join(ROOT, dir, n), 'utf8').split('\n'))
        if (!/^\s*(?:\/\/|\*|\/\*)/.test(line) && re.test(line)) out.push({ file: `${dir}/${n}`, line: line.trim() });
  return out;
}
function checkTable(re: RegExp, table: Row[]): void {
  const found = sites(re);
  const stray = found.filter((s) => !table.some(([f, snip]) => f === s.file && s.line.includes(snip)));
  expect(stray.map((s) => `${s.file}: ${s.line}`)).toEqual([]);
  const off = table.map(([f, snip, n]) => [f, snip, found.filter((s) => s.file === f && s.line.includes(snip)).length, n] as const).filter(([, , got, n]) => got !== n);
  expect(off).toEqual([]);
}

/** 224차 앞 꼴(조각마다 글 마디 — 번역층이 따로 옮기고 사이 글은 그대로)로 지은 글. zh면 사이 글 「: 」·「 (」·「)」를 묶음 다수 꼴로 바꾼 기대 */
const ZH: Record<string, string> = { ': ': '：', ' (': '（', ')': '）' };
const pieced = (parts: string[], l: string, zh = false, ui = false): string => parts.map((p) => (zh && ZH[p] !== undefined ? ZH[p] : translate(p, l, ui))).join('');

const EMPTY = '그릴 공구 경로를 찾지 못했습니다. 이동 명령(G0·G1·L 등)이 없는 프로그램일 수 있습니다.';
/** 「 — 」가 든 경고(사전 틀 「CALL PGM {0}: …」)와 나눔 글자가 없는 경고(「단위 코드(G20/G21)가 없어 {0}로 봄」) */
const T1 = 'CALL PGM SUB: 프로그램을 찾지 못함 — 다른 파일이면 함께 열어야 읽음';
const T2 = '단위 코드(G20/G21)가 없어 mm로 봄';
type Res = Parameters<typeof emptyProgramParts>[0];
const item = (text: string, line: number, count: number): Res => ({ scene: {}, job: null, nc: { warnItems: [{ text, line, count, lines: [line] }] } }) as unknown as Res;

async function at(lang: string): Promise<void> {
  history.replaceState(null, '', lang === 'ko' ? '/opencad-nc/' : `/opencad-nc/${lang}/`);
  document.body.innerHTML = '<div id="app"></div>';
  dispose = await installLocalization(document.getElementById('app')!);
}
/** 시작 화면 오류 칸·알림 상자가 그리는 칸(app.ts errorNodes — 틀이 잡은 앱 글까지 그릴 때 언어로) */
const shown = (m: Mixed): string => mixSpan(m, undefined, true).textContent ?? '';

describe('224차: 화면 글을 코드로 이어 붙이는 문장부호 — 사전 다수 꼴', () => {
  it('src의 두 grep 꼴(문장부호만 든 조각 글 39줄·두 보간 사이 49줄)이 표와 같다 — 새 자리는 판정과 함께 표에(갈리면 틀 열쇠로)', () => {
    checkTable(PIECE, PIECES);
    checkTable(BETWEEN, BETWEENS);
    // 274차: 두 보간 사이 33 → 34(app.ts addFiles 사본 실패 「{0}: {1}」 한 줄)
    // 473차: 조각 글 19 → 20·두 보간 사이 34 → 35(app.ts unreadWhy 이진 까닭 한 줄 — 「bin.join(', ')」·「{0}: 글 파일이 아닌 …」)
    // 517차: 조각 글 20 → 14(이름 목록 일곱 줄이 filetext.ts fileList 한 줄로)
    // 574차: 두 보간 사이 36 → 38(export-data.ts CSV 줄 칸·STL 머리)
    // 575차: 두 보간 사이 38 → 40(compare-ui.ts 오류·형식 줄)
    // 576차: 조각 글 14 → 19(compare-ui.ts 견주지 못한 부분 둘·까닭 줄 둘, sim.ts 자루·홀더가 닿은 줄 하나)
    // 577차: 조각 글 19 → 25(compare-panel.ts 하나·sheet.ts 다섯)
    // 578차: 두 보간 사이 40 → 42(doc-late.ts 공구 기움·compare-panel.ts 견주지 못한 파일)
    // 579차: 42 → 43(panel-info.ts 기계 구조의 보기)
    // 581차: 조각 글 25 → 26(export-data.ts 견준 결과 CSV의 함께 읽은 파일)
    // 582차: 두 보간 사이 43 → 45(sim.ts 깎을 면의 이름 둘)
    // 583차: 조각 글 26 → 27(compare-set.ts 옮기거나 이름이 바뀐 파일)·두 보간 사이 45 → 46(compare-set.ts 파일 수와 폴더)
    // 584차: 조각 글 27 → 28(sheet.ts 면마다의 소재 상자)
    // 587차: 조각 글 28 → 30(moved-ui.ts 옮긴 가공의 자리 목록·CSV 이름 목록)
    // 588차: 조각 글 30 → 33(compare-set.ts 고르는 상자·set-sheet.ts 첫 쪽 칸의 나눔과 시트 머리)·두 보간 사이 46 → 47(set-sheet.ts 짝 제목)
    // 589차: 조각 글 33 → 34(compare-set.ts 고르는 상자의 상태 글)
    // 590차: 조각 글 34 → 36(shape-setup.ts 공구 이름 목록 둘)
    // 591차: 조각 글 36 → 37(target-ui.ts 두 범위)
    // 595차: 조각 글 37 → 38(target-ui.ts 부품 고르기)
    // 592차: 두 보간 사이 47 → 48(target-ui.ts 아래에서 깎는 프로그램을 읽지 못함)
    // 596차: 조각 글 38 → 39(target-ui.ts 나눌 자리의 줄), 두 보간 사이 48 → 49(shape-setup.ts 다음 프로그램의 경고)
    // 597차: 조각 글 39 → 40(shape-setup.ts 물림마다의 공구 이름 목록), 두 보간 사이 49 → 50(target-ui.ts 물림마다의 칸 이름)
    // 598차: 조각 글 40 → 41·두 보간 사이 50 → 51(compare-set.ts 정하지 못한 짝의 까닭)
    // 601차: 조각 글 41 → 42(target-ui.ts 더한 파일의 나눌 자리)
    // 605차: 조각 글 42 → 43·두 보간 사이 51 → 52(load-ui.ts 많이 깎는 곳의 줄 · 그림에서 짚은 때)
    // 607차: 조각 글 43 → 46(작업 시트의 깎는 양 셋)
    // 608차: 두 보간 사이 52 → 54(doc-late.ts 프로그램이 적은 폭의 줄 · 쓰지 않은 줄). 609차: 54 → 57(회전축이 묶는 첫 줄 · 가장 느린 줄 · 가장 빠른 회전의 줄)
    // 613차: 조각 글 47 → 49 · 두 보간 사이 57 → 58(fixture-ui.ts 고정구에 닿은 줄 · 클램프의 칸 이름)
    // 615차: 조각 글 53 → 57(선반에서 많이 깎는 곳 둘 · 줄 고치기 둘)
    // 616차: 조각 글 57 → 58(다시 시작 상자의 그림 풀이)
    // 618차: 조각 글 60 → 64 · 두 보간 60 → 61(기계의 이동 범위)
    // 624차: 조각 글 90 → 92(옮기고 돌리기 — 바뀐 줄의 자리 · 기계의 이동 범위)
    // 625차: 조각 글 92 → 95 · 두 보간 사이 64 → 65(합치기 — 겹치는 두 이름 · 바뀐 줄의 자리 · 교환과 시간, 고르기의 이름)
    // 626차: 95 → 98(구멍 점검의 말 · CSV의 빠진 공구 · 고정구에 닿는 줄)
    // 627차: 98 → 100(펼친 것의 수 · 줄 수와 크기와 시간)
    // 630차: 100 → 102(선반 합치기 — 바뀐 줄의 자리 · 교환과 시간)
    // 643차: 171 → 173(돌리기 전 확인 — 더한 프로그램의 이름과 답의 수, 글의 크기와 고친 글이라는 말)
    // 635차: 116 → 118(빈 이동 줄이기의 두 목록). 636차: 118 → 129(첫 제품 상자 아홉, 빈 이동 줄이기의 두 목록), 사이 67 → 68(첫 제품의 고르기 글). 637차: 129 → 135(거칠기 상자 여섯). 641차: 151 → 158(남은 살 깎기 다섯, 한 주문의 부품들 둘). 640차: 146 → 151(공구 바꿔 보기 다섯). 639차: 141 → 146(견적 상자 넷, 걸 차례의 고정구). 638차: 135 → 141(걸 차례 상자 여섯), 사이 68 → 70(때 「날짜 · 시간」, 막대의 이름)
    // 634차: 106 → 116 · 65 → 67(깎는 힘과 동력 상자와 시트, 척 · 심압대에 닿은 줄, 한도를 건 이송)
    // 632차: 102 → 106(이송 고치기 — 까닭과 줄 수 · 바꾼 것의 수 · 공구와 까닭, 길에 칠한 색의 눈금)
    // 650차: 187 → 193(도면의 단면의 까닭과 읽은 치수, 깎지 않는 자리와 귀에 남는 자리, 이어 깎을 가공), 사이 77 → 79(그 자리들의 목록)
    // 617차: 조각 글 58 → 60(이송으로 허공을 지난 길 둘)
    // 614차: 조각 글 49 → 53 · 두 보간 사이 58 → 60(닿은 줄과 선반)
    // 644차: 173 → 175(자리를 놓을 때 모자란 값, 기계의 이동 범위), 사이 70 → 72(판에 놓은 토막의 크기와 수, 시트의 자리마다의 원점)
    // 646차: 178 → 180(가공 짓기의 빈 칸과 까닭), 사이 73 → 74(지름이 다른 같은 공구). 647차: 180 → 183(선반의 빈 칸과 까닭), 74 → 75(계단의 칸 이름). 648차: 183 → 187(읽지 않은 것 · 이으며 본 것 · 자리들의 목록 · 더 깎는 가공의 번호), 75 → 78(레이어, 남는 데와 넓게 먹는 데). 649차: 78 → 77(자리와 잰 값을 적는 데를 하나로)
    // 645차: 175 → 178(옆 자리의 소재를 지나는 줄, 시트의 자리마다의 원점과 파일에 적힌 값, 확인할 것에 덧붙인 값들), 사이 72 → 73(놓은 고정구의 표의 자리 이름)
    // 652차: 두 번 물려 깎기의 까닭 · 남은 데 · 원통들(조각마다 통째 열쇠, 자리는 좌표뿐), 199 → 203 · 80 → 81
    // 653차: 구멍 묶음의 까닭 · 글 · 번호들(조각마다 통째 열쇠, 도면의 글은 translate=no인 제 칸), 203 → 214
    // 654차: 밀링의 두 물림의 까닭과 영점의 세 줄(조각마다 통째 열쇠), 214 → 218
    // 655차: 나사 밀링의 횟수마다의 지름들, 두 번 물릴 때의 까닭, 선반 프로그램에서 읽은 값들, 218 → 221
    // 658차: T홈 커터의 공구 이름, 225 → 226
    // 659차: 자루와 홀더를 보지 않은 공구들, 226 → 227
    // 661차: 표 파일의 식과 값, 모형의 부품의 번호와 이름, 86 → 88
    // 660차: 일감과 치수표(열과 규격의 이름 · 까닭 · 공구의 번호들 · 칸의 이름), 227 → 242 · 82 → 86
    // 657차: 글꼴에 없는 글자들, 거꾸로 읽히는 번호, 나사 밀의 공구 이름(앞뒤는 통째 열쇠), 222 → 225
    expect([PIECES.reduce((n, r) => n + r[2], 0), BETWEENS.reduce((n, r) => n + r[2], 0)]).toEqual([243, 88]);
  });

  it('둔 까닭과 고친 까닭의 사전 다수 꼴, 새 틀 열쇠 넷의 네 언어 값(중국어는 묶음 다수 꼴, 다른 언어는 조각마다 옮긴 글과 같은 꼴)', () => {
    // 「 · 」·「 — 」가 든 열쇠의 값: 두 언어 모두 3분의 2 넘게 반각 그대로 — 나눔 글자로 이은 자리는 둠
    const keep = (l: string, sep: string): number => {
      const v = Object.entries(d(l)).filter(([k]) => k.includes(sep)).map(([, x]) => x);
      return v.filter((x) => x.includes(sep)).length / v.length;
    };
    for (const l of ['ja', 'zh-CN']) for (const sep of [' · ', ' — ']) expect(keep(l, sep), `${l} ${sep}`).toBeGreaterThanOrEqual(2 / 3);
    // 쌍점: 중국어는 「：」 다수(갈림 — 고침), 일본어는 반각 다수(둠)
    const full = (l: string): number => {
      const v = Object.values(d(l));
      const f = v.filter((x) => x.includes('：')).length;
      return f / (f + v.filter((x) => x.includes(': ')).length);
    };
    expect(full('zh-CN')).toBeGreaterThanOrEqual(2 / 3);
    expect(full('ja')).toBeLessThanOrEqual(1 / 3);
    // 한자·가나가 든 풀이 괄호: 중국어는 전각 다수(괄호 앞 빈칸 0), 일본어는 반반(둠)
    const W = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]';
    const fullParen = (l: string): number => {
      const v = Object.values(d(l));
      const f = v.filter((x) => new RegExp(`（[^（）]*${W}[^（）]*）`, 'u').test(x)).length;
      return f / (f + v.filter((x) => new RegExp(`\\([^()]*${W}[^()]*\\)`, 'u').test(x)).length);
    };
    expect(fullParen('zh-CN')).toBeGreaterThanOrEqual(2 / 3);
    expect(fullParen('ja')).toBeGreaterThan(1 / 3);
    expect(fullParen('ja')).toBeLessThan(2 / 3);
    expect(Object.values(d('zh-CN')).filter((v) => v.includes(' （'))).toEqual([]);
    // 새 열쇠 넷
    expect(NEW.map((k) => d('zh-CN')[k])).toEqual(['{0}：{1}', '{0}（解析警告：{1}）', '{0} · 第 {1} 行：{2}', '{0} · 共 {1} 次']);
    for (const l of ['en', 'ja', 'de'])
      expect(NEW.map((k) => d(l)[k]), l).toEqual(['{0}: {1}', `{0} (${d(l)['해석 경고']}: {1})`, `${d(l)['{0} · {1}번 줄']}: {2}`, `{0} · ${d(l)['모두 {0}번']!.replace('{0}', '{1}')}`]);
  });

  it('새 틀 열쇠 넷이 다른 글(사전 열쇠·앱 소스 한글 글)의 번역을 바꾸지 않는다 — 사전 열쇠 0, 소스 글은 옮기지 못한 「A: B」 글의 빈칸 모음·중국어 쌍점과 고친 자리뿐(keysnap 56차 꼴)', () => {
    // 「{0}: {1}」은 한글 없는 틀이라 번역기가 「A: B」 글 모두의 마지막 틀이 된다(가장 짧은 틀이라 다른 틀 뒤에, 잡은 값에 나눔 글자와 한글이 들면 미룸).
    // 옮기지 못한 글(사전에 없는 「A: B」)은 전에는 그대로 돌려받았고 이제는 틀을 채운 글 — 잡은 값 그대로라 영어·일본어·독일어는 빈칸만 하나로 모이고(번역층은 앞뒤 빈칸을 되붙인다),
    // 중국어는 그 쌍점이 「：」. 그런 글은 화면 글이면 다른 언어에 한국어가 남은 것(i18n-screens199 등이 잡는다) — 아래는 소스의 따옴표 짝이 어긋난 코드 조각뿐이다(224차 첫 실행 영어 5)
    const keys = new Set<string>();
    for (const k of Object.keys(d('en'))) {
      if (NEW.includes(k)) continue;
      if (!/\{\d+\}/.test(k)) keys.add(k);
      for (const f of ['12', 'T1', '공구', '끝점', 'X']) keys.add(k.replace(/\{\d+\}/g, f));
    }
    const src = new Set<string>();
    for (const dir of ['src/app', 'src', 'src/view', 'src/sim'])
      for (const n of readdirSync(join(ROOT, dir)).filter((x) => x.endsWith('.ts'))) {
        for (const m of readFileSync(join(ROOT, dir, n), 'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
          const t = (m[1] ?? m[2] ?? '').replace(/\$\{[^}]*\}/g, '7');
          if (!HANGUL.test(t) || t.length > 300) continue;
          for (const piece of [t, ...t.split(/ · |\n/)]) if (HANGUL.test(piece) && !keys.has(piece)) src.add(piece);
        }
      }
    expect(keys.size + src.size).toBeGreaterThan(3000);
    const own = NEW.map((k) => new RegExp('^' + k.split(/\{\d+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)') + '$'));
    const hangul = (s: string): number => (s.match(/[가-힣]/g) ?? []).length;
    const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();
    const diff = (list: string[], l: string): (readonly [string, string, string])[] => {
      registerCatalog(l, Object.fromEntries(Object.entries(saved[l]!).filter(([k]) => !NEW.includes(k))));
      const before = list.map((t) => translate(t, l));
      registerCatalog(l, saved[l]!);
      return list.map((t, i) => [t, before[i]!, translate(t, l)] as const).filter(([, b, a]) => b !== a);
    };
    for (const l of LANGS) {
      expect(diff([...keys], l), `${l} 사전 열쇠`).toEqual([]);
      const changed = diff([...src], l);
      // 옮기지 못한 글(전과 같은 한글 수)의 빈칸 모음 — 중국어는 첫 쌍점 「：」도. 고친 자리(새 틀 꼴의 소스 글)는 다 옮겨진 쪽
      const ok = ([t, b, a]: readonly [string, string, string]): boolean =>
        own.some((re) => re.test(flat(t))) || (hangul(a) === hangul(b) && hangul(b) > 0 && a === (l === 'zh-CN' ? flat(b).replace(': ', '：') : flat(b)));
      expect(changed.filter((c) => !ok(c)), l).toEqual([]);
      // 영어·일본어·독일어는 빈칸이 고르지 않은 조각만(224차 영어 5). 중국어는 옮기지 못한 「A: B」 조각 모두의 첫 쌍점이라 수가 크다(224차 73 — 주석·코드 조각의 따옴표 짝) — 수 한도 없음
      if (l !== 'zh-CN') expect(changed.length, l).toBeLessThan(20);
    }
  });

  it('열기 오류 「이름: 까닭」과 그릴 것이 없는 프로그램 알림: 중국어는 「：」·「（…）」(괄호 앞 빈칸 없음), 영어·일본어·독일어는 조각마다 옮기던 글 그대로, 한국어 글 그대로 — 다섯 언어 화면', async () => {
    const CORE = '이 브라우저는 WebGL2를 지원하지 않아 3D 보기를 열 수 없습니다';
    const opens: [Mixed, string[], boolean][] = [
      [mix`${fileText('pick.nc')}: ${errorText(new Error('파일을 받지 못했습니다(HTTP 404).'))}`, ['pick.nc', ': ', '파일을 받지 못했습니다(HTTP 404).'], true],
      [mix`${fileText('pick.nc')}: ${errorText(new TypeError('Failed to fetch'))}`, ['pick.nc', ': ', '파일을 받지 못했습니다(네트워크 오류).'], true],
      [mix`${fileText('pick.MPF')}: ${errorText(new Error(`3D 보기를 만들지 못했습니다: ${CORE}`))}`, ['pick.MPF', ': ', `3D 보기를 만들지 못했습니다: ${CORE}`], true],
    ];
    const empties: [Res, string[]][] = [
      [item(T1, 2, 1), ['sub.h', ': ', EMPTY, ' (', '해석 경고', ': ', '3번 줄', ': ', T1, ')']],
      [item(T1, 2, 3), ['sub.h', ': ', EMPTY, ' (', '해석 경고', ': ', '3번 줄', ': ', T1, ' · ', '모두 3번', ')']],
      [item(T2, 0, 2), ['sub.h', ': ', EMPTY, ' (', '해석 경고', ': ', '1번 줄', ': ', T2, ' · ', '모두 2번', ')']],
      [item(T2, -1, 1), ['sub.h', ': ', EMPTY, ' (', '해석 경고', ': ', T2, ')']],
      [{ scene: { warnings: [T2] }, job: null } as unknown as Res, ['sub.h', ': ', EMPTY, ' (', '해석 경고', ': ', T2, ')']],
      [{ scene: {}, job: null } as unknown as Res, ['sub.h', ': ', EMPTY]],
    ];
    const msgs: [Mixed, string[], boolean][] = [...opens, ...empties.map(([res, parts]) => [mix`${fileText('sub.h')}: ${emptyProgramParts(res)}`, parts, false] as [Mixed, string[], boolean])];
    // 작업 파일 줄(여러 파일 — 둘째 파일 sub.h의 2번 줄): 전에는 「 · 2번 줄」 조각을 「{0}번 줄」 틀이 「第 · 2 行」·「Line · 2」로 옮겼다
    const job = { scene: {}, job: { main: 'main.h', files: ['main.h', 'sub.h'], starts: [0, 10], skipped: [] }, nc: { warnItems: [{ text: T1, line: 12, count: 2, lines: [12] }] } } as unknown as Res;
    const jobMsg = mix`${fileText('main.h')}: ${emptyProgramParts(job)}`;
    for (const lang of ['ko', ...LANGS]) {
      await at(lang);
      for (const [m, parts, ui] of msgs) {
        const got = shown(m);
        if (lang === 'ko') expect([got, plainText(m)]).toEqual([parts.join(''), parts.join('')]);
        else if (lang === 'zh-CN') expect(got, parts.join('')).toBe(pieced(parts, lang, true, ui));
        else expect(got, `${lang}: ${parts.join('')}`).toBe(pieced(parts, lang, false, ui));
        expect(HANGUL.test(got), `${lang}: ${got}`).toBe(lang === 'ko');
      }
      const line = lang === 'ko' ? 'sub.h · 2번 줄' : d(lang)['{0} · {1}번 줄']!.replace('{0}', 'sub.h').replace('{1}', '2');
      const sep = lang === 'zh-CN' ? '：' : ': ';
      const tail = lang === 'ko' ? '모두 2번' : d(lang)['모두 {0}번']!.replace('{0}', '2');
      const warn = `${line}${sep}${translate(T1, lang)} · ${tail}`;
      expect(shown(jobMsg), lang).toBe(
        lang === 'ko' ? `main.h: ${EMPTY} (해석 경고: ${warn})` : lang === 'zh-CN' ? `main.h：${translate(EMPTY, lang)}（${d(lang)['해석 경고']}：${warn}）` : `main.h: ${translate(EMPTY, lang)} (${d(lang)['해석 경고']}: ${warn})`,
      );
      dispose!();
      dispose = undefined;
    }
  });

  it('가상 커서 후보 알림(코어 기본 틀 「{0}: {1}」): 중국어는 같은 틀 열쇠로 「：」 — 같은 알림의 거리 있는 후보(사전 틀)와 같은 쌍점, 다른 언어는 지금처럼 코어 기본(같은 글)', () => {
    const M = (l: string) => keySnapMessageFn(core, dictLookup(l));
    expect(keySnapText(M('zh-CN'), 'candidate', ['锁定线上的Z 轴', 'X 0, Y 0, Z 1'])).toBe('锁定线上的Z 轴：X 0, Y 0, Z 1');
    expect([orderedText('端点', 0, 2, 'X 1, Y 2, Z 3', null, M('zh-CN')), orderedText('端点', 0, 2, 'X 1, Y 2, Z 3', '5 mm', M('zh-CN'))]).toEqual(['端点 1/2：X 1, Y 2, Z 3', '端点 1/2：X 1, Y 2, Z 3，距离 5 mm']);
    for (const l of ['ko', 'en', 'ja', 'de']) expect(M(l)('candidate', ['a', 'b']), l).toBeUndefined();
    // 한글 없는 다른 틀(차례·점·고르기·키 안내 나눔)은 사전에 없어 네 언어 모두 코어 기본
    for (const l of LANGS) for (const k of ['order', 'point', 'pickItem', 'hintJoin'] as const) expect(M(l)(k, ['a', 'b', 'c']), `${l}: ${k}`).toBeUndefined();
  });
});
