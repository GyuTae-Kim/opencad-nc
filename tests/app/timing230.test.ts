// @vitest-environment jsdom
/**
 * 230차(WCAG 2.2.1 시간 조절): 앱이 띄우고 시간이 지나면 저절로 닫는 내용은 (가) 누를 것(동작 버튼)이 들었으면 시간으로 닫지 않거나 올림·초점 동안 멈추고
 * 떠난 뒤 처음 시간 이상을 다시 주고, (나) 읽기만 하는 글은 같은 글이 다른 자리에 남거나 올림·초점 동안 멈춰야 한다(둘 다 아닌 오류·경고는 고칠 거리).
 * (다) 시간을 쓰지 않고 닫는 길(✕)도 본다. 감사 표는 .runtime/r230/progress.md 표 1과 같은 줄.
 * - 소스 글: src의 타이머(setTimeout·setInterval)·알림 상자(toast)·멈춤 도우미(holdOpen)·측정 띠 위 알림(showFlash·host.flash) 자리는 모두 SITES에 —
 *   시간으로 닫는 새 자리가 표 밖에 생기면 판정과 함께 표에 더해야 통과한다(hover-focus226 사건 셈과 같은 꼴 — 주석 줄 뺌).
 * - 고친 것(230차): 측정 띠 위 알림(잠글 방향이 없다·기억할 점이 없다는 경고, 끌어온 점 기억 확인)은 포인터가 위에 있어도 3.2·2.4초에 사라졌고 같은 글이 남는
 *   다른 자리도 없었다. 알림 상자의 157차 멈춤을 dom.ts holdOpen으로 꺼내 함께 쓴다 — 올린 동안 남고, 떠나면 그때부터 처음 시간. 올리지 않으면 전과 같은 시간.
 * 시간은 가짜 시계로만 넘긴다(13번 — 횟수 기다림 없음).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFailed, toast } from '../../src/app/dom';
import { MeasureLock, NO_LOCK_MOUSE } from '../../src/app/measure-lock';
import { NO_TRACK_MOUSE, TRACKED } from '../../src/app/measure-track';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 소스 글: 시간으로 닫는 자리 ─────────────────────────

/** 타이머·알림 상자·멈춤 도우미·띠 위 알림 부름(선언 「function 이름(」은 뺌) */
const SITE = /(?<!function )\b(setTimeout|setInterval|toast|holdOpen|showFlash)\(|\bhost\.(flash)\(/g;
type Judge = '지킴' | '고침' | '셈 밖';
interface Site {
  /** progress.md 표 1의 줄 */
  readonly row: string;
  readonly file: string;
  readonly call: string;
  readonly n: number;
  readonly what: string;
  readonly judge: Judge;
}
const SITES: readonly Site[] = [
  { row: '공통', file: 'src/app/dom.ts', call: 'setTimeout', n: 1, what: 'holdOpen의 닫기 — 포인터가 위·초점이 안이면 닫지 않고, 떠나면 그때부터 다시 ms(157차 → 230차 꺼냄)', judge: '고침' },
  { row: '공통', file: 'src/app/dom.ts', call: 'holdOpen', n: 1, what: '알림 상자(toast)가 멈춤 도우미로 닫기를 건다 — 모든 알림에 ✕', judge: '지킴' },
  { row: '276', file: 'src/app/dom.ts', call: 'setTimeout', n: 1, what: '알림 칸 묶기(calm) — 1초 안에 다시 온 글을 1초가 찰 때 하나(읽는 중 단계 글·판재 따라가기 끌기의 고르기, 화면 낭독기 알림 홍수)', judge: '셈 밖' },
  { row: '1', file: 'src/app/dom.ts', call: 'toast', n: 1, what: 'loadFailed 알림 — 오류 8초, 다시 시도/새로 고침(가: 멈춤·같은 기능 다시 열기)', judge: '지킴' },
  // 303차: 되돌릴 수 있는 지움·초기화의 알림(undoToast — 최근 문서 ✕·모두 지우기·기계·읽기 설정 기본값으로·깎기 공구 기억 지우기) — 10초, 알림 상자라 멈춤 도우미로 닫는다
  // 512·513차: 그 시간은 24시간(dom.ts UNDO_MS — 2.2.1 20 Hour Exception, 되살릴 다른 길 없음) — 부름 수는 그대로
  { row: '303', file: 'src/app/dom.ts', call: 'toast', n: 1, what: '「되돌리기」 알림(undoToast — 24시간, 그냥 두면 지운 그대로 — 나: 멈춤)', judge: '지킴' },
  { row: '2~16', file: 'src/app/app.ts', call: 'toast', n: 17, what: '새 버전(60초 새로 고침 — 가)·읽지 않은 파일·최근 문서·다시 읽음·공유 오류·읽기 멈춤·열기 오류·해석/3D 보기 경고·측정 도구·PNG·그림 저장·시뮬레이션·이동 없는 줄(나: 멈춤)', judge: '지킴' },
  // 349차: Files 꼴인데 파일 목록이 빈 놓기(메일 첨부·사진 앱의 파일 약속)의 오류 알림 — 공유 오류와 같은 8초, 알림 상자라 멈춤 도우미로 닫는다
  { row: '349', file: 'src/app/app.ts', call: 'toast', n: 1, what: '빈 목록 놓기에서 파일을 받지 못했다는 오류(8초 — 나: 멈춤)', judge: '지킴' },
  // 유입 ④-1: 정보 탭 「링크 복사」 — 복사함 안내(기본 4초)·클립보드를 쓰지 못한 오류(직접 복사할 링크 글을 품어 15초), 알림 상자라 멈춤 도우미로 닫는다(단추를 다시 누르면 다시)
  { row: '④-1', file: 'src/app/app.ts', call: 'toast', n: 2, what: '링크 복사 안내·실패 오류(링크 글 — 15초, 나: 멈춤·같은 단추 다시)', judge: '지킴' },
  // 유입 ④-2: 공유용 HTML 저장 — 저장함 안내(2.5초 — 그림 저장 꼴)·만들지 못한 오류(기본 시간), 알림 상자라 멈춤 도우미로 닫는다(같은 단추를 다시 누르면 다시)
  { row: '④-2', file: 'src/app/share-file.ts', call: 'toast', n: 3, what: '공유용 HTML 저장 안내·실패 오류(나: 멈춤·같은 단추 다시), 561차: 해석 설정이 담기지 않음을 덧붙인 안내(10초 — 긴 글이라 길게, 같은 멈춤)', judge: '지킴' },
  { row: '④-2', file: 'src/app/share-file.ts', call: 'setTimeout', n: 1, what: '내려받기 주소 거두기(그림 저장과 같은 4초)', judge: '셈 밖' },
  // 574차: 표 CSV·깎은 모양 STL — 저장함 안내(4초)·iframe 안내(긴 글이라 10초)·만들지 못한 오류(기본 시간)·먼 소재를 옮겨 담음(10초), 알림 상자라 멈춤 도우미로 닫는다(같은 단추를 다시 누르면 다시)
  { row: '574', file: 'src/app/export-data.ts', call: 'toast', n: 6, what: '614차 선반에서 다 깎아 저장할 것이 없다는 안내(단면에도 보임) · 표·STL 저장 안내·실패 오류·먼 소재 안내·582차 고른 면 하나만 깎은 STL이라는 안내(깎기 탭 줄에도)(나: 멈춤·같은 단추 다시)', judge: '지킴' },
  { row: '574', file: 'src/app/export-data.ts', call: 'setTimeout', n: 1, what: '내려받기 주소 거두기(그림 저장과 같은 4초)', judge: '셈 밖' },
  // 575차: 견주기 — 다른 탭을 보는 동안 끝난 결과 안내(6초, 「견주기」 단추 — 같은 글이 견주기 탭에 남음)·읽지 못한 오류(8초 — 탭에도 남음), 알림 상자라 멈춤 도우미로 닫는다
  { row: '575', file: 'src/app/compare-ui.ts', call: 'toast', n: 2, what: '견주기 결과·읽지 못함(탭이 안 보일 때 — 탭에 같은 글, 나: 멈춤)', judge: '지킴' },
  { row: '575', file: 'src/app/compare-ui.ts', call: 'setTimeout', n: 1, what: '견주기를 12 ms씩 나눠 돌리는 쉼', judge: '셈 밖' },
  { row: '590', file: 'src/app/shape-ui.ts', call: 'setTimeout', n: 1, what: '깎은 모양을 견줄 준비 앞에서 탭을 먼저 그리는 쉼', judge: '셈 밖' },
  // 578차: 판 여러 장 — 다른 탭을 보는 동안 끝난 결과 안내(6초, 「견주기」 단추 — 같은 글이 견주기 탭에 남음)
  // 583차: 짝짓지 못한 오류(8초 — 탭에도 남음)
  // 586차: 고친 짝 되살리기 — 되살린 수와 얹지 않은 수(얹지 않은 이름은 탭에 남음)·고친 짝이 없는 표·표를 읽지 못함(모두 8초, 표를 다시 고르면 다시)
  // 588차: 여러 짝을 한꺼번에 인쇄·저장하지 못한 오류(8초 — 같은 단추를 다시 누르면 다시)
  { row: '578', file: 'src/app/compare-set.ts', call: 'toast', n: 6, what: '판·프로그램 여러 개 견주기 결과·짝짓지 못함(탭이 안 보일 때 — 탭에 같은 글, 나: 멈춤)·고친 짝 되살리기(나: 멈춤·다시 고르면 다시)·588차 한꺼번에 인쇄·저장 실패(나: 멈춤·같은 단추 다시)', judge: '지킴' },
  // 583차: 폴더 — 읽지 못한 것(8초)·NC 파일이 없음(8초)·읽지 않은 파일 수(6초)·열지 못함(8초)·가르는 중(4초)·한 프로그램만 열었음(8초), 알림 상자라 멈춤 도우미로 닫는다(폴더를 다시 놓으면 다시)
  { row: '583', file: 'src/app/folder.ts', call: 'toast', n: 6, what: '폴더 열기의 안내·오류(나: 멈춤·폴더를 다시 놓으면 다시)', judge: '지킴' },
  // 596차: 목표 모양은 하나씩 견준다(긴 글이라 8초)
  { row: '596', file: 'src/app/notices.ts', call: 'toast', n: 1, what: '목표 모양을 둘 넘게 놓았다는 안내(8초 — 나: 멈춤·하나만 다시 놓으면 견줌)', judge: '지킴' },
  { row: '613', file: 'src/app/fixture-ui.ts', call: 'toast', n: 1, what: '고정구 파일을 읽지 못한 오류(나: 멈춤·파일을 다시 고르면 다시)', judge: '지킴' },
  // 577차: 작업 시트 — 만들지 못한 오류·iframe이 인쇄 창을 막은 안내(긴 글이라 10초), 알림 상자라 멈춤 도우미로 닫는다. 정보 탭 숫자 칸을 나간 다음 차례에 값을 거는 한 차례
  { row: '577', file: 'src/app/sheet.ts', call: 'toast', n: 2, what: '작업 시트 실패 오류·막힌 인쇄 안내(나: 멈춤·같은 단추 다시)', judge: '지킴' },
  { row: '577', file: 'src/app/sheet.ts', call: 'setTimeout', n: 2, what: '번역층이 옮길 한 차례·막힌 인쇄인지 1초 뒤 한 번', judge: '셈 밖' },
  { row: '615', file: 'src/app/edit-ui.ts', call: 'toast', n: 5, what: '621차 찾아 바꾼 줄의 수와 되돌리는 법(6초 — 멈춤, 같은 수가 고치기 줄에 남음) · 남은 줄을 되살렸다는 말(6초 — 멈춤, 고친 줄의 표시가 남음) · 줄 고치기를 켜지 못한 까닭(8초 — 멈춤, 같은 단추를 다시 누르면 다시 나옴)', judge: '지킴' },
  { row: '618', file: 'src/app/book-ui.ts', call: 'toast', n: 2, what: '기계 · 기준 파일이 아니거나 읽지 못한 오류(8초 — 나: 멈춤·파일을 다시 고르면 다시)', judge: '지킴' },
  { row: '643', file: 'src/app/check-ui.ts', call: 'toast', n: 2, what: '깎아 보지 못함 · 더한 프로그램을 읽지 못함(8초 — 나: 멈춤, 다시 누르거나 더하면 다시)', judge: '지킴' },
  { row: '642', file: 'src/app/buy-ui.ts', call: 'toast', n: 3, what: '붙여 넣은 표에 소재가 없음 · 한 재질에 기억하는 줄의 한도 · 견적에 넣음(8초 — 나: 멈춤, 단추를 다시 누르면 다시)', judge: '지킴' },
  { row: '640', file: 'src/app/cost-ui.ts', call: 'toast', n: 3, what: '저장할 비중과 단가가 없음 · 이 앱의 파일이 아님 · 읽지 못한 오류(8초 — 나: 멈춤, 단추를 다시 누르면 다시)', judge: '지킴' },
  { row: '623', file: 'src/app/kit-ui.ts', call: 'toast', n: 2, what: '필요한 길이를 재지 못했거나 더한 프로그램을 읽지 못한 오류(멈춤 — 단추를 다시 누르면 다시)', judge: '지킴' },
  { row: '625', file: 'src/app/join-ui.ts', call: 'toast', n: 1, what: '더한 프로그램을 읽지 못한 오류(멈춤 도우미가 같은 알림 상자)', judge: '지킴' },
  { row: '630', file: 'src/app/join-turn-ui.ts', call: 'toast', n: 1, what: '연 파일이나 더한 프로그램을 읽지 못한 오류(멈춤 도우미가 같은 알림 상자)', judge: '지킴' },
  { row: '626', file: 'src/app/hole-ui.ts', call: 'toast', n: 2, what: '구멍을 모으지 못했거나 더한 프로그램을 읽지 못한 오류(멈춤 도우미가 같은 알림 상자)', judge: '지킴' },
  { row: '616', file: 'src/app/restart-ui.ts', call: 'toast', n: 1, what: '다시 시작할 줄을 먼저 누르라는 말(6초 — 멈춤, 같은 단추를 다시 누르면 다시 나옴)', judge: '지킴' },
  { row: '621', file: 'src/app/replace-ui.ts', call: 'setTimeout', n: 1, what: '치기를 멈춘 뒤 찾기', judge: '셈 밖' },
  { row: '616', file: 'src/app/restart-ui.ts', call: 'setTimeout', n: 1, what: '앞줄을 읽는 동안의 쉼', judge: '셈 밖' },
  { row: '615', file: 'src/app/edit-ui.ts', call: 'setTimeout', n: 3, what: '치기를 멈춘 뒤 다시 읽기 · 읽는 중이라고 말하기 · 남겨 두기', judge: '셈 밖' },
  { row: '577', file: 'src/app/panel-info.ts', call: 'setTimeout', n: 1, what: '숫자 칸을 나간 다음 차례에 친 값 걸기', judge: '셈 밖' },
  { row: '17·18', file: 'src/app/sim.ts', call: 'toast', n: 11, what: '621차 보정 값을 몰라 적힌 길로 깎았다는 말(8초 — 멈춤, 깎기 탭의 「반경 보정」에도) · 614차 선반의 STL · DXF를 아직 저장하지 못함(탭 상태 글에 계산 중) · 닿은 줄을 저장하려고 끝까지 보는 중(다 보면 저장 알림이 따로) · 그것을 저장하지 못한 까닭 · 610차 합친 모양에서 뺀 면(깎기 탭 줄에도)·합치면 남는 소재가 없어 저장할 것이 없다는 안내(상태 줄에도)·시뮬레이션하지 않음(깎기 탭 줄에도)·581차 깎지 않은 기운 이동 수(깎기 탭 줄에도)·탭이 안 보일 때 깎기 오류(탭 상태 글에도)·574차 깎는 중이라 STL을 아직 저장하지 못함(탭 상태 글에 계산 중) — 나: 멈춤·다른 자리', judge: '지킴' },
  { row: '19', file: 'src/app/measure-lock.ts', call: 'toast', n: 1, what: '측정 띠가 안 보일 때 잠글 방향이 없다는 경고 — 나: 멈춤', judge: '지킴' },
  // 277차: 사용자가 고친 값(기계·읽기 설정·깎기 공구 표·보기)을 저장소에 못 썼다는 알림(세션에 한 번) — 오류 8초, 알림 상자라 멈춤 도우미로 닫는다
  { row: '277', file: 'src/app/settings.ts', call: 'toast', n: 1, what: '바꾼 값을 이 브라우저에 기억하지 못했다는 오류(세션에 한 번 — 나: 멈춤)', judge: '지킴' },
  // 491차: 저장 공간이 차서 오래된 최근 문서를 지웠다는 안내(넣기 한 번에 한 번 — 5초, 알림 상자라 멈춤 도우미로 닫는다·목록도 다시 그려 같은 결과가 화면에 남음)
  { row: '491', file: 'src/app/app.ts', call: 'toast', n: 1, what: '저장 공간이 차서 오래된 최근 문서를 지웠다는 안내(5초 — 나: 멈춤)', judge: '지킴' },
  // 509차: 60 MB보다 큰 파일은 최근 문서에 두지 않는다는 안내(넣기마다 한 번 — 5초, 알림 상자라 멈춤 도우미로 닫는다)
  { row: '509', file: 'src/app/app.ts', call: 'toast', n: 1, what: '60 MB보다 큰 파일은 최근 문서에 두지 않는다는 안내(5초 — 나: 멈춤)', judge: '지킴' },
  // 547차: 원호 중심이 측정 붙잡기 늘 후보 한도(20만)를 넘었다는 안내(문서마다 한 번 — 6초, 알림 상자라 멈춤 도우미로 닫는다)
  { row: '547', file: 'src/app/snap-sync.ts', call: 'toast', n: 1, what: '원호 중심이 붙잡기 한도를 넘어 뒤 원호의 중심에 붙지 않을 수 있다는 안내(6초 — 나: 멈춤)', judge: '지킴' },
  { row: '20~22', file: 'src/app/measure-lock.ts', call: 'showFlash', n: 2, what: '띠 위 알림 띄우기(선언·잠글 방향 없음 noLock)', judge: '고침' },
  { row: '20~22', file: 'src/app/measure-lock.ts', call: 'holdOpen', n: 2, what: '띠 위 알림 거두기를 멈춤 도우미로 걸고(showFlash) 거둔다(dropFlash)', judge: '고침' },
  { row: '20~22', file: 'src/app/app.ts', call: 'showFlash', n: 1, what: '끌어온 점 버튼이 쓰는 띠 위 알림(measure-track host.flash)', judge: '고침' },
  { row: '21·22', file: 'src/app/measure-track.ts', call: 'host.flash', n: 2, what: '기억할 점이 없다는 경고(3.2초)·끌어온 점으로 기억했다는 확인(2.4초 — 버튼 수 배지에도)', judge: '고침' },
  { row: '23·24', file: 'src/app/shortcuts.ts', call: 'setTimeout', n: 2, what: '단축키 창을 닫은 뒤 숨은 알림 칸에 한 프레임 뒤 넣고 5초 뒤 비움 — 같은 글이 그 글이 나온 앱 알림 영역에 남음(나)', judge: '지킴' },
  { row: '25~27', file: 'src/app/app.ts', call: 'setTimeout', n: 3, what: '기다림 한도(race)·읽는 중 덮개 단계 글 늦춰 넣기(일이 끝나면 닫힘)·내려받기 주소 거두기', judge: '셈 밖' },
  // 498차: 그래픽 문맥을 잃은 뒤 10초 할 일 안내(SKP 480과 같은 꼴) — 안내 글을 바꿀 뿐 닫거나 사용자 시간을 재지 않음(2.2.1 시간 제한 아님)
  { row: '498', file: 'src/app/app.ts', call: 'setTimeout', n: 1, what: '문맥을 잃은 뒤 10초 할 일 안내(안내 글을 바꿀 뿐 — 사라지지 않고 되찾으면 거둠)', judge: '셈 밖' },
  { row: '28', file: 'src/app/panel-late.ts', call: 'setTimeout', n: 1, what: '코드 찾기 칸 친 글 늦춰 찾기(250ms)', judge: '셈 밖' },
  { row: '29', file: 'src/app/aim.ts', call: 'setTimeout', n: 1, what: '길게 누름 판정(정밀 조준 시작)', judge: '셈 밖' },
  { row: '30·31', file: 'src/app/sim.ts', call: 'setTimeout', n: 4, what: '다시 그린 칸 바꿈 사건 늦춤·장면 다시 올리기 예약(16·400ms)·576차 숫자 칸을 나간 다음 차례에 다시 그리기(0ms)', judge: '셈 밖' },
  { row: '32', file: 'src/sim/runner.ts', call: 'setTimeout', n: 1, what: '일 나누기(0)', judge: '셈 밖' },
];

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...tsFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}
/** 파일·부름마다 코드 줄(주석 줄 — //·*·/* 로 시작 — 뺌)의 수 */
function sites(): Map<string, number> {
  const seen = new Map<string, number>();
  for (const f of tsFiles('src'))
    for (const line of read(f).split('\n')) {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
      for (const m of line.matchAll(SITE)) {
        const k = `${f} ${m[1] ?? `host.${m[2]}`}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
    }
  return seen;
}

describe('230차 저절로 사라지는 알림의 시간 제한(WCAG 2.2.1) 감사 표', () => {
  it('소스 글: src의 타이머·알림 상자·멈춤 도우미·띠 위 알림 자리는 모두 SITES에(새 자리는 판정과 함께 표에), 표 줄의 자리는 모두 있다 — 두 알림은 멈춤 도우미로 닫는다', () => {
    const seen = sites();
    const want = new Map<string, number>();
    for (const s of SITES) want.set(`${s.file} ${s.call}`, (want.get(`${s.file} ${s.call}`) ?? 0) + s.n);
    const outside = [...seen].filter(([k, n]) => want.get(k) !== n).map(([k, n]) => `${k} ×${n}(표 ×${want.get(k) ?? 0})`);
    const stale = [...want].filter(([k]) => !seen.has(k)).map(([k]) => k);
    expect({ outside, stale }).toEqual({ outside: [], stale: [] });
    // 알림 상자는 멈춤 도우미로 지우고, 띠 위 알림은 멈춤 도우미로 거두기를 걸고 거둔다(측정 조각에 타이머 없음)
    expect(read('src/app/dom.ts')).toContain('holdOpen(el, ms, () => el.remove());');
    const lock = read('src/app/measure-lock.ts');
    expect([lock.includes('holdOpen(this.flash, ms, () => this.dropFlash(null));'), lock.includes('holdOpen(this.flash, 0, null);'), /setTimeout\(/.test(lock)]).toEqual([true, true, false]);
  });
});

describe('230차 시간으로 닫는 알림 — 가짜 시계', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 띠 위 알림은 두 프레임 뒤 자리를 맞춘다(measure-lock schedule) — 그 프레임도 가짜 시계로
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  /** 측정 띠와 그 위 알림 칸(뷰어 없음 — 알림 글만 본다) */
  function flashLock(): { lock: MeasureLock; el: HTMLDivElement } {
    const layer = document.createElement('div');
    const bar = document.createElement('div');
    document.body.append(layer, bar);
    const lock = new MeasureLock({ viewer: () => null, touch: () => false, layer, changed: () => {} });
    bar.append(lock.button, lock.flash);
    return { lock, el: lock.flash };
  }

  it('고친 것(표 20·21): 측정 띠 위 경고는 포인터가 위에 있는 동안 남고, 떠나면 그때부터 처음 시간(3.2초) 뒤 거둔다 — 올리지 않으면 전과 같은 시간', () => {
    const { lock, el } = flashLock();
    lock.showFlash(NO_LOCK_MOUSE, 3200, 'no-lock');
    vi.advanceTimersByTime(3000);
    el.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(60_000);
    expect(el.textContent).toBe(NO_LOCK_MOUSE);
    el.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(3199);
    expect(el.textContent).toBe(NO_LOCK_MOUSE);
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe('');
    // 올리지 않으면 제 시간에(117·192차 그대로)
    lock.showFlash(NO_TRACK_MOUSE, 3200, 'track');
    vi.advanceTimersByTime(3199);
    expect(el.textContent).toBe(NO_TRACK_MOUSE);
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe('');
  });

  it('고친 것(표 21·22): 올린 채 같은 칸에 새 글이 오면 올림이 이어져 남고, 다른 길이 거두면 바로 — 거둔 칸은 떠나도 다시 걸지 않고, 다시 띄우면 처음 시간', () => {
    const { lock, el } = flashLock();
    lock.showFlash(NO_TRACK_MOUSE, 3200, 'track');
    el.dispatchEvent(new Event('pointerenter'));
    lock.showFlash(TRACKED, 2400, 'track');
    vi.advanceTimersByTime(30_000);
    expect(el.textContent).toBe(TRACKED);
    // 잠금이 걸림·측정 끄기 같은 다른 길(dropFlash)은 올려 있어도 바로 거둔다
    lock.dropFlash(null);
    expect(el.textContent).toBe('');
    el.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(30_000);
    expect(el.textContent).toBe('');
    lock.showFlash(NO_LOCK_MOUSE, 3200, 'no-lock');
    vi.advanceTimersByTime(3199);
    expect(el.textContent).toBe(NO_LOCK_MOUSE);
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe('');
  });

  it('지킴(표 1 — 가·다): 동작 든 알림(받지 못한 조각의 「다시 시도」)은 포인터가 위·초점이 동작 버튼에 있는 동안 남고, 떠나면 그때부터 처음 시간(8초) — ✕는 시간을 쓰지 않고 닫는다', () => {
    let retried = 0;
    loadFailed('단축키', () => retried++);
    const el = document.querySelector<HTMLElement>('.toasts > .toast.error')!;
    const [act] = [...el.querySelectorAll<HTMLButtonElement>('button')];
    expect(act!.textContent).toBe('다시 시도');
    el.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(60_000);
    expect(el.isConnected).toBe(true);
    el.dispatchEvent(new Event('pointerleave'));
    act!.focus();
    vi.advanceTimersByTime(60_000);
    expect([el.isConnected, document.activeElement === act]).toEqual([true, true]);
    const out = document.body.appendChild(document.createElement('button'));
    out.focus();
    vi.advanceTimersByTime(7999);
    expect(el.isConnected).toBe(true);
    vi.advanceTimersByTime(1);
    expect([el.isConnected, retried]).toEqual([false, 0]);
    // (다) 읽기만 하는 알림도 ✕로 바로 닫는다
    toast('읽지 않은 파일: a.txt', 'info', 6000);
    const note = document.querySelector<HTMLElement>('.toasts > .toast')!;
    note.querySelector<HTMLElement>('.toast-x')!.click();
    expect(note.isConnected).toBe(false);
  });
});
