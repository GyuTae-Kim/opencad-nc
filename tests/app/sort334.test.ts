/**
 * 334차 (A) 목록 정렬·이름 비교 감사 — 사람에게 보이는 이름 목록이 사람이 기대하는 차례로 서고 실행 환경에 따라 달라지지 않는지.
 * 표는 .runtime/r334/sort-table.md. src 정렬 자리 23줄 가운데 사람에게 보이는 이름 정렬은 최근 문서 하나(recent.ts sortRecent — 같은 시각이면 이름).
 * 전에는 지역 인자 없는 비교라 실행 환경 기본 지역(브라우저 UI 언어 — 화면 언어와 다를 수 있음, Node는 LANG)을 따랐고 숫자는 글자 차례
 * (「T10.nc」가 「T2.nc」 앞)였다 → 화면 언어의 Intl.Collator(numeric) 한곳(nameOrder — 언어마다 한 번 만들어 둠). 서비스 워커의 한도 지우기
 * 차례(tools/sw-source.mjs)도 같은 꼴(화면 언어를 모르는 쪽은 한국어 — 앱의 DOM 없는 기본과 같음).
 * 두 환경: 이 파일을 로컬 기본과 LANG=C.UTF-8 LC_ALL=C.UTF-8로 한 번씩 돌려 같은 결과(차례를 언어 인자로 정해 환경 기본 지역을 읽지 않는다).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecentStore, sortRecent, type RecentEntry } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const T = 1_700_000_000_000;
const entry = (name: string, time = T, size = 10): RecentEntry => ({ id: `${name}:${size}`, name, size, time });
const names = (list: readonly RecentEntry[]): string[] => list.map((e) => e.name);

/** 넣어 볼 이름 셋(넣는 차례는 일부러 섞음) */
const NUMBERED = ['T10.nc', 't3.nc', 'T2.nc'];
const PROGRAMS = ['O1001.nc', 'O99.nc', 'O100.nc'];
const SCRIPTS = ['나.nc', 'é.nc', 'B.nc', '가.nc', 'a.nc'];
/** 숫자는 수로, 대소문자는 같은 글자 뒤 차례로만 — 다섯 언어 같음 */
const NUMBERED_WANT = ['T2.nc', 't3.nc', 'T10.nc'];
const PROGRAMS_WANT = ['O99.nc', 'O100.nc', 'O1001.nc'];
const LATIN_FIRST = ['a.nc', 'B.nc', 'é.nc', '가.nc', '나.nc'];
/** [화면 언어, 글자 무리 차례] — 한국어 꼴은 한글 먼저(CLDR ko 글자 무리 차례), 다른 넷은 라틴 먼저(악센트 글자는 같은 글자 자리) */
const SCRIPTS_WANT: readonly (readonly [string, readonly string[]])[] = [
  ['ko', ['가.nc', '나.nc', 'a.nc', 'B.nc', 'é.nc']],
  ['en', LATIN_FIRST],
  ['de', LATIN_FIRST],
  ['ja', LATIN_FIRST],
  ['zh-CN', LATIN_FIRST],
];
const sets = (lang: string): (readonly [string, readonly string[], readonly string[]])[] => [
  ['숫자 든 이름', NUMBERED, NUMBERED_WANT],
  ['O 번호', PROGRAMS, PROGRAMS_WANT],
  ['글자 무리', SCRIPTS, SCRIPTS_WANT.find(([l]) => l === lang)![1]],
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('334차 (A) 최근 문서 이름 차례', () => {
  it('바라는 차례 표가 그 언어의 Intl.Collator(numeric) 차례와 같다(표를 실제 ICU 차례로 지킴 — 어긴 것 전체)', () => {
    const bad: string[] = [];
    for (const [lang] of SCRIPTS_WANT)
      for (const [what, input, want] of sets(lang)) {
        const got = [...input].sort(new Intl.Collator(lang, { numeric: true }).compare);
        if (got.join(' ') !== want.join(' ')) bad.push(`${lang} ${what}: ICU ${got.join(' < ')} · 표 ${want.join(' < ')}`);
      }
    expect(bad, `표와 ICU 차례가 다른 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('같은 시각이면 화면 언어 꼴의 자연 순서 — 「T2」 < 「t3」 < 「T10」·「O99」 < 「O100」 < 「O1001」·글자 무리(어긴 것 전체)', () => {
    const bad: string[] = [];
    for (const [lang] of SCRIPTS_WANT)
      for (const [what, input, want] of sets(lang)) {
        const got = names(sortRecent(input.map((n) => entry(n)), lang));
        if (got.join(' ') !== want.join(' ')) bad.push(`${lang} ${what}: ${got.join(' < ')}(바람 ${want.join(' < ')})`);
      }
    // 시각이 먼저(새것 먼저) — 이름은 같은 시각끼리만
    const mixed = sortRecent([entry('T2.nc', T - 2), entry('T10.nc', T), entry('a.nc', T - 1)], 'en');
    if (names(mixed).join(' ') !== 'T10.nc a.nc T2.nc') bad.push(`시각 차례 ${names(mixed).join(' < ')}(바람 T10.nc < a.nc < T2.nc)`);
    // 꼴이 틀린 언어 꼬리표는 한국어 꼴(던지지 않음)
    const odd = names(sortRecent(SCRIPTS.map((n) => entry(n)), 'x'));
    if (odd.join(' ') !== SCRIPTS_WANT[0]![1].join(' ')) bad.push(`꼬리표 x: ${odd.join(' < ')}(바람 한국어 꼴)`);
    expect(bad, `최근 문서 이름 차례 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('언어를 주지 않으면 화면 언어(<html lang>) — DOM이 없으면 한국어, 저장소 목록(RecentStore.list)도 같은 차례', async () => {
    const bad: string[] = [];
    const input = [...SCRIPTS, ...NUMBERED].map((n) => entry(n));
    const plain = names(sortRecent(input));
    if (plain.join(' ') !== [...SCRIPTS_WANT[0]![1], ...NUMBERED_WANT].join(' ')) bad.push(`DOM 없음: ${plain.join(' < ')}(바람 한국어 꼴)`);
    // 같은 시각 기록 다섯(공유 받기·다른 탭이 같은 ms에 둔 꼴 — add는 시각을 하나씩 앞당겨 겹치지 않게 하므로 바탕에 바로 둔다)
    const back = memoryBackend();
    for (const n of SCRIPTS) await back.put(entry(n), new Uint8Array(10).buffer as ArrayBuffer);
    const store = new RecentStore(back);
    for (const lang of ['de', 'ko']) {
      vi.stubGlobal('document', { documentElement: { lang } });
      const want = SCRIPTS_WANT.find(([l]) => l === lang)![1].join(' ');
      const shown = names(sortRecent(input.slice(0, SCRIPTS.length)));
      if (shown.join(' ') !== want) bad.push(`<html lang=${lang}> sortRecent: ${shown.join(' < ')}(바람 ${want})`);
      const listed = names(await store.list());
      if (listed.join(' ') !== want) bad.push(`<html lang=${lang}> RecentStore.list: ${listed.join(' < ')}(바람 ${want})`);
    }
    expect(bad, `화면 언어 차례 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── 정적 — 정렬 자리 표 ─────────────────────────
/** [파일, 정렬 줄 수(주석 뺌), 판정] — .runtime/r334/sort-table.md */
const SORTS: readonly (readonly [string, number, string])[] = [
  ['src/app/buy-doc.ts', 1, '소재 고르기 — 판의 두께 · 폭 · 길이를 작은 것부터(수, 642차)'],
  ['src/app/buy-ui.ts', 1, '소재 고르기 — 한 가지만 살 때를 싼 것부터(수, 642차)'],
  ['src/app/check-doc.ts', 1, '돌리기 전 확인 — 멈추는 줄을 글의 차례로(수, 643차)'],
  ['src/app/compare-panel.ts', 1, '판재 견주기 — 고른 가공의 줄 번호(수, 577차)'],
  ['src/app/compare-set.ts', 6, '폴더째 견주기 — 짝과 옮긴 파일을 앞 묶음의 차례로(수, 583차)·직접 고친 뒤의 같은 둘(수, 584차)·나눈 프로그램을 돌리는 차례의 짐작(이름 — 화면 언어를 따르지 않게 en numeric 하나로)과 하나와 여럿의 짝(수, 585차)'],
  ['src/app/cond-ui.ts', 4, '절삭 조건 — 한계를 벗어난 곳 · 갈리는 조건 · 탭을 많이 벗어난 것부터, 같으면 이동의 번호(모두 수, 619차). 돌리기 전 확인에 적을 가장 벗어난 탭(수, 643차)'],
  ['src/app/cost-ui.ts', 1, '가공비 견적 — 몫을 많이 드는 것부터(수, 639차)'],
  ['src/app/craft-draw-ui.ts', 2, '도면의 윤곽 — 번호의 글(수, 648차)'],
  ['src/app/craft-holes-ui.ts', 1, '구멍 묶음의 공구 — 단계 · 지름 · 피치의 차례(수, 653차)'],
  ['src/app/craft-section-ui.ts', 1, '도면의 단면 — 깎지 않는 데를 두꺼운 것부터(수, 650차)'],
  ['src/app/craft-turn-ui.ts', 1, '도면의 단면 — 귀에 남는 살을 두꺼운 것부터(수, 650차)'],
  ['src/app/doc-late.ts', 1, '이동 id(내부 — 수)'],
  ['src/app/edit-store.ts', 1, '남겨 둔 시각(내부 — 수, 615차)'],
  ['src/app/feeds-ui.ts', 1, '이송 고치기 — 아직 한도를 넘는 줄 가운데 첫 줄(수, 634차)'],
  ['src/app/finish-ui.ts', 3, '이론 거칠기 — 거친 줄부터 · 셈하지 못한 줄의 번호(수, 637차)'],
  ['src/app/folder.ts', 1, '폴더의 파일 — 상대 경로(nameOrder — 화면 언어 Intl.Collator numeric, 583차)'],
  ['src/app/intersect.ts', 1, '교차 후보 거리(내부 — 수)'],
  ['src/app/join-ui.ts', 1, '합친 길이 고정구에 닿는 줄을 가까운 줄보다 먼저(수, 626차)'],
  ['src/app/mix-ui.ts', 1, '섞어 자르는 그림 — 긴 토막부터(수, 643차)'],
  ['src/app/panel-info.ts', 1, '선반 공구 표 행 — T 번호 수 차례(「T2」 < 「T10」)'],
  ['src/app/port-ui.ts', 2, '옮기기 점검 — 뜻이 달라지는 코드가 있는 줄의 번호(수, 620차) · CSV의 줄 차례(수)'],
  ['src/app/power-ui.ts', 1, '깎는 힘과 동력 — 한도를 많이 쓰는 줄부터(수, 634차)'],
  ['src/app/queue-ui.ts', 1, '걸 차례 — 늘 꽂아 두는 공구를 번호의 차례로(수, 638차)'],
  ['src/app/recent.ts', 1, '최근 문서 — 새것 먼저·같은 시각은 이름(nameOrder — 화면 언어 Intl.Collator numeric)'],
  ['src/app/replace-ui.ts', 1, '찾아 바꾸기 — 낱말이 달라 뺀 것을 많은 것부터(수, 621차)'],
  ['src/app/setups.ts', 1, '파일마다 나눈 토막을 지나는 차례로(이동의 번호 — 수, 597차 · 601차)'],
  ['src/app/shape-setup.ts', 1, '깎은 모양 견주기 — 쓴 작업 좌표계의 번호(수, 590차)'],
  ['src/app/sheet.ts', 2, '작업 시트 — H·D 번호(수, 577차)·면마다의 줄에 담을 면을 고를 때 절삭 이동 수(보이는 차례는 나온 차례 그대로, 584차)'],
  ['src/app/sim.ts', 1, '깎을 면 — 목록에 담을 200개를 고를 때 절삭 이동 수(보이는 차례는 나온 차례 그대로, 582차)'],
  ['src/app/swap-ui.ts', 2, '공구 바꿔 보기 — 되는 답부터 · 어긋난 데를 큰 것부터(수, 640차)'],
  ['src/app/tour-ui.ts', 2, '빈 이동 줄이기 — 구멍을 돈 차례로(수, 635차)'],
  ['src/app/turn-hint.ts', 4, '뒤집은 부품이 놓였을 만한 자리(602차), 외곽만 반씩 깎은 뒤쪽의 자리 · 옆으로 세운 자리 · 그 자리들로 지은 길(604차) — 어긋남이 작은 것부터(내부 — 수)'],
  ['src/app/turn-ui.ts', 2, '작업 시트의 많이 깎는 곳을 큰 것부터(수, 615차) · 척과 심압대에 닿은 줄을 이동의 차례로(수, 634차)'],
  ['src/app/whole.ts', 1, '합친 면 — 이름을 적을 스물을 고를 때 절삭 이동 수(보이는 차례는 나온 차례 그대로, 610차)'],
  ['src/buy.ts', 3, '소재 고르기 — 판에서 자르는 자리를 앞에서부터 둘 · 부피가 작은 가진 토막부터(수, 642차)'],
  ['src/chain.ts', 2, '차례로 이은 프로그램 — 표지 줄의 번호(수)·공구 표는 해석기와 같게 처음 쓴 줄·번호(수, 585차)'],
  ['src/compare.ts', 3, '견주기 — 글이 같은지 볼 때 낱말 차례 맞춤(내부 — 보이지 않음)·알린 줄 번호(수, 576차)·선반의 지난 길을 낮은 쪽부터(수, 587차)'],
  ['src/cost.ts', 1, '가공비 견적 — 반올림하고 남은 것을 얹을 줄(끝수가 큰 것부터, 수, 639차)'],
  ['src/craft-check.ts', 3, '가공 짓기의 확인 — 옆으로 깎은 높이들을 위에서부터 · 한 줄에서 지난 구간을 앞에서부터(수, 646차) · 황삭의 층을 위에서부터(수, 661차)'],
  ['src/craft-draw-check.ts', 3, '도면의 윤곽을 따라 옆으로 깎은 높이들을 위에서부터(수, 648차 · 선은 649차 · 모따기의 층은 651차)'],
  ['src/craft-draw.ts', 3, '도면의 윤곽으로 짓기 — 두껍게 남는 데부터 · 벽에 들어갈 가까운 자리부터 · 붙임살을 둘레의 차례로(수, 648차)'],
  ['src/craft-edge.ts', 4, '모따기 — 윗면을 깎은 차례 · 많이 모자라는 귀부터 · 들어갈 가까운 자리부터 · 얇은 벽부터(수, 649차)'],
  ['src/craft-flank.ts', 1, '들어간 데 — 두 겉을 견줄 자리를 앞에서 척 쪽으로(수, 651차)'],
  ['src/craft-flip.ts', 1, '두 물림(밀링) — 무는 두 옆의 자리(수, 654차)'],
  ['src/craft-form.ts', 4, '도면의 단면 — 토막과 턱과 나눌 자리를 앞에서 척 쪽으로(수, 650차) · 원호를 나눌 각(수, 651차)'],
  ['src/craft-hold.ts', 1, '물린 것에 닿은 데 — 가공 · 날 자루 홀더 · 깊은 것부터(수, 659차)'],
  ['src/craft-holes-check.ts', 1, '구멍 묶음의 확인 — 자리를 찾을 때 X의 차례로(내부 — 수, 653차)'],
  ['src/craft-holes.ts', 2, '구멍 묶음 — 겹치는 구멍을 찾을 때 X의 차례로(내부) · 공구를 가는 것부터(수, 653차)'],
  ['src/craft-line.ts', 2, '선을 따라 깎기 — 두껍게 남는 데부터 · 얇은 살부터(수, 649차)'],
  ['src/craft-scan-check.ts', 9, '다듬은 글의 골 — 줄 하나의 토막을 작은 자리부터 · 높은 골부터 둘 · 두껍게 본 마디의 너머부터 · 둘레의 칸을 가까운 것부터 · 두꺼운 마디부터 · 한 칸의 이동을 낮은 것부터(내부) · 평평한 높이를 낮은 것부터 · 평평한 데를 넓은 것부터(수, 662차)'],
  ['src/craft-scan.ts', 1, '다듬는 길 — 다음 줄의 토막을 가까운 것부터(내부 — 수, 662차)'],
  ['src/craft-slot-check.ts', 1, '홈 깎기의 확인 — 옆으로 깎은 높이들을 위에서부터(수, 658차)'],
  ['src/craft-solid-check.ts', 2, '3D 모형의 황삭 — 이웃 마디를 가까운 것부터(내부) · 두껍게 남는 데부터(수, 661차)'],
  ['src/craft-solid-mesh.ts', 1, '3D 모형 — 아래를 보는 삼각형을 높은 것부터(수, 661차)'],
  ['src/craft-solid.ts', 2, '3D 모형의 황삭 — 평평한 높이를 위에서부터 · 내려갈 끝을 가까운 것부터(내부 — 수, 661차)'],
  ['src/craft-thread-check.ts', 1, '나사 밀링의 확인 — 골을 다 낸 나선의 구간을 낮은 것부터 잇기(내부 — 수, 655차)'],
  ['src/craft-turn-check.ts', 1, '도면의 단면 — 잰 토막을 앞에서 척 쪽으로(수, 651차)'],
  ['src/craft-turn.ts', 2, '선반의 가공 짓기 — 뚫은 구멍을 굵은 것부터(수, 650차), 귀에 남는 살을 앞에서 척 쪽으로(수, 651차)'],
  ['src/craft-two.ts', 1, '두 물림 — 도면보다 남은 점을 앞에서 척 쪽으로(수, 652차)'],
  ['src/craft.ts', 1, '도면의 구멍 — 가장 가까운 둘을 찾을 때 X의 차례로(내부 — 수, 648차)'],
  ['src/emitter.ts', 1, '정보 탭 공구 표 — 처음 쓴 줄·번호(수)'],
  ['src/feeds.ts', 2, '이송 고치기 — 기준이 될 단면의 가운뎃값(수) · 한 줄 안의 고칠 자리를 뒤에서부터(글자 자리 — 수, 632차)'],
  ['src/finish-mill.ts', 2, '이론 거칠기 — 덮인 각도를 처음 각의 차례로(수, 637차) · 가로지르는 길의 자리(수)'],
  ['src/finish.ts', 1, '이론 거칠기 — 한 이동의 면을 거친 것부터(수, 637차)'],
  ['src/gauge-mill.ts', 3, '첫 제품의 치수 — 벽을 자리로 · 같은 면의 것을 깎은 차례로(수, 636차)'],
  ['src/gauge-turn.ts', 1, '첫 제품의 치수 — 원기둥과 앞면을 자리로(수, 636차)'],
  ['src/gauge.ts', 1, '첫 제품의 치수 — 도면에 가까운 것부터, 같으면 정한 꼴의 차례(수, 636차)'],
  ['src/gcode.ts', 2, 'G150 거친 깎기 패스 — 변 차례·패스와 만나는 자리(내부 — 수, 353차)'],
  ['src/hole-sets.ts', 6, '도면의 구멍 — 원을 X의 차례로(내부) · 작은 원부터 · 번호의 차례로 · 글과 지시선을 X의 차례로(내부) · 자리파기로 볼 가장 굵은 원(모두 수, 653차)'],
  ['src/holes.ts', 8, '구멍 자리 — 큰 것부터 · 큰 묶음부터 · 들어간 차례 · 처음 뚫은 차례 · 깊이가 같은 자리의 수 · 급한 것부터(수)와, 두 묶음의 공구가 같은지 볼 때의 맞춤 둘(내부 글, 626차)'],
  ['src/join.ts', 1, '한 줄 안의 고칠 자리를 뒤에서부터(글자 자리 — 수, 625차)'],
  ['src/kit.ts', 1, '공구마다 쓰는 H · D 번호(수, 623차)'],
  ['src/lathe-g7x.ts', 4, '선반 사이클(내부 — 수)'],
  ['src/mix-sheet.ts', 3, '판에 섞어 놓기 — 넓이에 견줘 값진 부품부터 · 줄에 세울 기둥 · 톱질할 자리를 앞에서부터(수, 644차)'],
  ['src/mix.ts', 3, '섞어 자르기 — 값진 부품부터 · 큰 가진 토막부터 · 가진 것과 살 것의 표 차례로(수, 643차)'],
  ['src/outline.ts', 4, '도면의 윤곽 — 벌어진 끝을 X의 차례로(내부 — 수, 653차) · 큰 것부터 · 크기가 같으면 왼쪽부터(수, 648차) · 닫히지 않은 선은 레이어마다 긴 것부터(수, 649차)'],
  ['src/pairing.ts', 12, '파일 짝짓기 — 이름으로 지은 짝을 앞 묶음의 차례로(수, 578차 compare-ui.ts에서 옮김)·손자국 해시·후보의 같은 줄 수(내부, 583차)·나눈 프로그램이 합친 것에 있는 자리(수, 585차)·다르게 나눈 것끼리의 좌표 줄 해시 둘과 저쪽 한 파일 안의 자리(내부 — 수, 586차)·부품에만 있는 줄과 다시 센 줄의 해시(내부 — 수 배열, 589차)·다른 부품과 겹친 몫과 정하지 못한 짝의 가까운 차례(수, 598차)'],
  ['src/panel-compare.ts', 9, '판재 견주기(577차) — 옮김 후보의 수·거리, 줄 번호, 값 이름 맞춤(내부). 보이는 이름 차례는 한쪽에만 적은 값 이름 하나 — 파일의 영문 이름이라 글자 차례'],
  ['src/panel-moved.ts', 7, '다른 판으로 옮긴 가공 — 파일에 적힌 차례·줄 구멍의 자리·맞댈 양·무리의 크기·짝의 번호(모두 수, 593차)'],
  ['src/part-name.ts', 3, '이름이 말하는 부품 — 경로의 낱말을 모은 열쇠 둘(내부 글)과 여러 부품에 걸친 폴더의 차례(걸친 수, 같으면 내부 글 — 화면 언어를 따르지 않게, 598차)'],
  ['src/place.ts', 2, '한 줄 안의 고칠 자리를 뒤에서부터(글자 자리 — 수, 624차)'],
  ['src/port-lathe.ts', 1, '옮기기 점검의 선반 — port.ts와 같은 차례(수, 622차)'],
  ['src/port.ts', 1, '옮기기 점검 — 말없이 달라지는 것 · 받지 않는 것 · 모르는 것의 차례, 같으면 처음 나온 줄(수, 620차)'],
  ['src/programs.ts', 4, '폴더의 파일을 프로그램마다 가르기 — 파일의 차례 번호(수, 580차)'],
  ['src/queue.ts', 4, '걸 차례 — 뺄 공구(다시 쓸 때가 먼 것부터) · 약속한 날의 차례 · 가지의 차례(모두 수, 638차) · 나눠 볼 개수(수, 639차)'],
  ['src/renumber.ts', 1, '한 줄 안의 고칠 자리를 뒤에서부터(글자 자리 — 수, 626차)'],
  ['src/rest-curve.ts', 1, '남은 살 깎기 — 토막을 자를 자리를 앞에서부터(내부 — 수, 641차)'],
  ['src/rest.ts', 2, '남은 살 깎기 — 바닥을 얕은 것부터 · 겹을 위층부터, 바깥 것부터(수, 641차)'],
  ['src/section.ts', 2, '도면의 단면 — 축을 지나는 자리 · 두 쪽을 견줄 자리(수, 650차)'],
  ['src/siemens.ts', 1, '패턴 각(내부 — 수)'],
  ['src/sim/air-mill.ts', 2, '이송으로 허공을 지난 길 — 소재까지의 거리를 가까울 수 있는 덩어리부터(내부 — 수, 617차)·숨은 벽에 닿는 구간을 앞에서부터(내부 — 수, 618차)'],
  ['src/sim/air.ts', 1, '이송으로 허공을 지난 길 — 묶음을 시간이 큰 것부터, 같으면 이동의 번호(수, 617차)'],
  ['src/sim/cond.ts', 1, '절삭 조건 — 깎은 시간의 가운뎃값을 찾으려고(내부 — 수, 619차)'],
  ['src/sim/fixture.ts', 1, '고정구의 그물에서 네 갈래 가운데 가까운 덩어리부터(내부 — 수, 613차)'],
  ['src/sim/flip.ts', 1, '목표 모양과 두 쪽에서 견주기 — 다른 곳을 부피가 큰 것부터(수, 592차)'],
  ['src/sim/frame.ts', 2, '탭으로 붙은 틀 가르기 — 둘레를 따라간 날의 지름 · 홈 건너까지의 거리(내부 — 수, 594차)'],
  ['src/sim/grid.ts', 1, '깎기 격자(내부 — 수)'],
  ['src/sim/kinds.ts', 6, '공구 하나의 가공 가르기 — 길게 깎은 무리부터(같으면 무리 번호) · 부피율의 가운뎃값 · 줄이 많은 무리부터(같으면 무리 번호) · 보통 값이 큰 것부터 · 먼저 깎기 시작한 것부터 · 물린 폭이 좁은 길부터(내부 — 모두 수, 606차)'],
  ['src/sim/load.ts', 6, '보통보다 많이 깎는 곳 — 되풀이되는 묶음 안과 묶음끼리 배수가 큰 것부터, 같으면 이동의 번호(모두 수, 605차) · 허공의 시간을 나눈 가공을 표의 차례로(수, 617차) · 절삭 조건을 오래 깎은 것부터, 걷어 낸 이동을 차례로(수, 619차)'],
  ['src/sim/seat-fit.ts', 1, '날이 목표 모양에 닿으려면 내려야 하는 만큼 — 가장 많이 모인 값을 찾으려고(내부 — 수, 602차)'],
  ['src/sim/shape.ts', 1, '깎은 모양 견주기 — 다른 곳을 부피가 큰 것부터(수, 590차)'],
  ['src/sim/side-paint.ts', 1, '옆의 자리를 칠할 점 — 점의 번호 차례로(내부 — 수, 600차)'],
  ['src/sim/sides.ts', 3, '옆에서 깎는 물림이 든 부품 — 다른 곳을 부피가 큰 것부터 · 막을 두꺼운 것부터 · 세로줄의 면을 높이 차례로(내부 — 모두 수, 599차)'],
  ['src/sim/stitch.ts', 1, '합친 그물의 이음매 — 모서리 위의 마디를 가까운 차례로(내부 — 수, 610차)'],
  ['src/sim/target.ts', 3, '목표 모양 — 이 앱이 저장한 STL의 칸 너비(삼각형 변의 가운데값 — 내부, 수, 591차) · 칸마다 고른 점을 칸 번호 차례로 · 벽의 두 끝(내부 — 수, 595차)'],
  ['src/sim/turn-line.ts', 1, '선반 — 두 모양의 꺾인 자리를 축의 차례로(내부 — 수, 630차)'],
  ['src/sim/turn-shape.ts', 1, '선반 — 벽을 나눌 반지름을 안에서 바깥으로(내부 — 수, 614차)'],
  ['src/sim/turn-solid.ts', 2, '선반 — 선이 만나는 자리 · 아래쪽 볼록 사슬의 점을 축의 차례로(내부 — 수, 614차)'],
  // 616차: 절입의 가운뎃값을 한 함수로 모으고 이송이 빠른 길은 가장 비슷한 길에 견줘(정렬 없음) 4 → 3
  ['src/sim/turn-spots.ts', 3, '선반 — 절입의 가운뎃값(길 · 층 · 이송이 같은 길들) · 많이 깎는 곳을 이동의 차례로(내부 — 수, 615차)'],
  ['src/sim/turn.ts', 3, '선반 — 가공 하나의 부피율의 가운뎃값 · 앞면 홈의 아랫선을 Z 차례로(내부 — 수, 614차) · 절삭 조건을 오래 깎은 것부터(수, 619차)'],
  ['src/sim/whole.ts', 2, '모든 면에서 닿은 급속 · 자루 · 홀더 — 이동의 번호(수, 611차)'],
  ['src/sl.ts', 12, 'SL 사이클 윤곽(내부 — 수, Float64Array 수 차례 하나)'],
  ['src/swap-feeds.ts', 1, '값을 고친 새 글 — 한 줄에서 뒤의 낱말부터(자리, 640차)'],
  ['src/swap.ts', 3, '공구 바꿔 보기 — 다듬어 볼 자리를 먼 것부터 · 어긋난 데를 큰 것부터 · 회전수와 이송의 짝을 오래 깎은 것부터(수, 640차)'],
  ['src/tour.ts', 3, '빈 이동 줄이기 — 줄마다 적은 글자의 차례 · 한 줄 안의 고칠 자리를 뒤에서부터(내부 — 635차) · 바뀐 줄의 번호(수, 637차)'],
  ['src/unfold-lathe.ts', 1, 'CYCLE93 — 곧장 들어간 자리를 폭의 축으로(수, 632차)'],
  ['src/unfold-words.ts', 2, '한 줄 안의 고칠 자리를 앞에서부터(글자 자리 — 수, 628차) · 뒤에 붙이는 윤곽을 표지로 적은 것부터 줄의 차례로(수, 634차)'],
  ['tools/sw-source.mjs', 1, '서비스 워커 한도 지우기 차례 — 앱과 같은 꼴(Intl.Collator ko numeric)'],
];
const SORT = /\.(?:sort|toSorted)\(/;
const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;

describe('334차 (A) 정렬 자리 — 정적', () => {
  it('정렬 줄은 표와 같고, 지역 인자 없는 이름 비교·글자 크기 비교 0 — 이름 차례는 언어를 준 Intl.Collator뿐(어긴 것 전체)', () => {
    const files = [
      ...(readdirSync(join(ROOT, 'src'), { recursive: true }) as string[]).map((p) => `src/${p.split('\\').join('/')}`).filter((p) => p.endsWith('.ts')),
      'tools/sw-source.mjs',
    ].sort();
    const bad: string[] = [];
    const got: [string, number][] = [];
    for (const f of files) {
      const code = readFileSync(join(ROOT, f), 'utf8')
        .split('\n')
        .map((l, i) => [l, i + 1] as const)
        .filter(([l]) => !COMMENT.test(l));
      const n = code.filter(([l]) => SORT.test(l)).length;
      if (n) got.push([f, n]);
      for (const [l, i] of code) {
        if (/\blocaleCompare\b/.test(l)) bad.push(`${f}:${i} 지역 인자에 기대는 이름 비교(localeCompare — 화면 언어 Intl.Collator로) 「${l.trim().slice(0, 90)}」`);
        if (/Intl\.Collator\(\s*(?:\)|undefined\b|\[\s*\])/.test(l)) bad.push(`${f}:${i} 언어 없는 Intl.Collator 「${l.trim().slice(0, 90)}」`);
        if (SORT.test(l) && /\b\w+\.(\w+)\s*[<>]=?\s*\w+\.\1\b/.test(l)) bad.push(`${f}:${i} 정렬 비교에 글자 크기 견줌(코드 점 차례) 「${l.trim().slice(0, 90)}」`);
      }
    }
    if (JSON.stringify(got) !== JSON.stringify(SORTS.map(([f, n]) => [f, n]))) bad.push(`정렬 줄 ${JSON.stringify(got)} — 표 ${JSON.stringify(SORTS.map(([f, n]) => [f, n]))}(새 자리는 사람에게 보이는 이름 목록인지 보고 표에)`);
    const recent = readFileSync(join(ROOT, 'src/app/recent.ts'), 'utf8');
    if (!/new Intl\.Collator\([^)]*\{ numeric: true \}\)/.test(recent)) bad.push('recent.ts: 이름 차례 Intl.Collator(…, { numeric: true }) 없음');
    if (!recent.includes('screenLanguage()')) bad.push('recent.ts: 기본 언어가 화면 언어(screenLanguage) 아님');
    if (!/new Intl\.Collator\('ko', \{ numeric: true \}\)/.test(readFileSync(join(ROOT, 'tools/sw-source.mjs'), 'utf8'))) bad.push("tools/sw-source.mjs: 한도 지우기 차례가 Intl.Collator('ko', { numeric: true }) 아님");
    expect(bad, `정렬 자리 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
