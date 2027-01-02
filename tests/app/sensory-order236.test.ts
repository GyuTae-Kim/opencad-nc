/**
 * 236차(WCAG 1.3.3 감각 특성·1.3.2 의미 있는 순서): 감사 표는 .runtime/r236/progress.md 표 (가)·(나)와 같은 줄(실패 0 — 고친 것 없음, 이 파일은 셈만).
 * - (가) 안내 글이 자리·모양·색만으로 화면 칸을 부르면 안 된다(대상의 보이는 이름이 함께면 통과). 화면 글 원문은 사전 열쇠(번역층이 옮기는 글 모두)와
 *   그 원문을 쓰는 src 코드 줄(.ts — 주석 줄 뺌)로 센다. 자리·모양·색 낱말(리드 낱말 + 색 이름·「 아래에 」·「 위에 」)이 든 열쇠·줄이 표 밖에 새로 생기거나
 *   사라지면 판정과 함께 표를 고쳐야 통과한다. 셈 밖: 보기 이름·면 이름·가공 방향(G41/G42 쪽)·기하 뜻 경고·3D 장면 점.
 * - (나) CSS(src 아래 .css — 덧글 덩이 뺌)에서 화면 차례를 DOM과 다르게 할 수 있는 규칙(order·flex 뒤집기·grid 자리·position absolute/fixed)이 표 밖에
 *   새로 생기면 실패. 표의 판정이 기대는 DOM 차례 코드(작업 영역·3D 보기 칸·패널 손잡이·알림 ×·펼침 상자)가 바뀌어도 실패(판정을 다시 볼 것).
 *   keyboard-trap233·pointer-cancel232 소스 셈과 같은 꼴.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

/** 리드 낱말(236차 지시문 grep 꼴) */
const LEAD = /오른쪽|왼쪽|위쪽|아래쪽|위의|아래의|옆의|빨간|파란|초록|노란|동그란|네모|세모/;
/** 보탠 낱말: 색 이름(명사 꼴)·자리 「 아래에 」·「 위에 」(앞뒤 빈칸 — 범위에서·위에서는 셈 밖) */
const EXTRA = /빨강|파랑|노랑|분홍|주황|보라|회색| 아래에 | 위에 /;
const sensory = (s: string): boolean => LEAD.test(s) || EXTRA.test(s);

type Judge = '통과' | '실패' | '셈 밖';
interface Text {
  readonly row: string;
  /** 열쇠에 든 조각(exact면 열쇠 통째) */
  readonly text: string;
  readonly exact?: boolean;
  /** 이 조각에 걸리는 열쇠 수 */
  readonly keys: number;
  readonly what: string;
  readonly judge: Judge;
}

const TEXTS: readonly Text[] = [
  { row: 'A1', text: '번 줄 오른쪽', keys: 2, what: '반경 보정 쪽 G42(정보 탭 보정 구간 줄 이름)', judge: '셈 밖' },
  { row: 'A2', text: '번 줄 왼쪽', keys: 2, what: '반경 보정 쪽 G41', judge: '셈 밖' },
  { row: 'A3', text: '오른쪽', exact: true, keys: 1, what: '보정 쪽 낱말(줄 이름 조각)', judge: '셈 밖' },
  { row: 'A3', text: '왼쪽', exact: true, keys: 1, what: '보정 쪽 낱말(줄 이름 조각)', judge: '셈 밖' },
  // 376차: 옆면 통째 열쇠 36(톱 홈 폭·톱 홈·직선 경로 둘·원형 포켓·포켓 경로·라우팅 둘·원형 경로 — 아홉 꼴 × 왼쪽·오른쪽면 18)을 더해 10 → 28
  // 377차: 깊이 0 통째 열쇠 23(직선 경로·직선 경로 Ø{0}·라우팅·라우팅 Ø{0} — 넷 꼴 × 왼쪽·오른쪽면 8)을 더해 28 → 36
  { row: 'A4', text: '쪽면)', keys: 36, what: '판재 가공 이름의 면 꼬리(수평 드릴 4·포켓 4·폭 2·376차 아홉 꼴 18·377차 깊이 0 넷 꼴 8) — 소재 면 이름', judge: '셈 밖' },
  // 573차: MPR 옆면 구멍의 면 이름(가공 표 값 칸·고른 가공 요약) — 앞면·뒷면·아랫면은 보는 낱말이 아니다
  { row: 'A17', text: '왼쪽면', exact: true, keys: 1, what: 'MPR 가공이 들어가는 소재 면 이름', judge: '셈 밖' },
  { row: 'A17', text: '오른쪽면', exact: true, keys: 1, what: 'MPR 가공이 들어가는 소재 면 이름', judge: '셈 밖' },
  // 592차: 목표 모양과 두 쪽에서 견주기 — 깎은 면이 부품의 위인지 아래인지(면 이름)
  // 646차: 가공 짓기의 가공 이름(도형)과 작업 원점의 자리(왼쪽 앞 귀 — 소재에서의 자리이고 화면의 칸을 가리키지 않는다)
  { row: 'A20', text: '네모 포켓', keys: 1, what: '가공 짓기의 가공 이름(646차)', judge: '셈 밖' },
  { row: 'A20', text: '네모 바깥 둘레', keys: 1, what: '가공 짓기의 가공 이름(646차)', judge: '셈 밖' },
  { row: 'A21', text: '모양의 왼쪽 앞 귀', keys: 1, what: '원점으로 둘 도면의 자리(648차 — 화면의 칸을 가리키지 않음)', judge: '셈 밖' },
  // 661차: 3D 모형을 놓을 자리와 소재 밖으로 나간 쪽(기계 앞에서 본 부품의 자리 — 화면의 칸을 가리키지 않는다)
  { row: 'A21', text: '모형의 왼쪽 앞 귀', keys: 2, what: '3D 모형을 놓을 자리(661차)', judge: '셈 밖' },
  // 662차: 다듬을 범위의 네모(기계 앞에서 본 부품의 자리 — 화면의 칸을 가리키지 않는다)
  { row: 'A21', text: '공구의 가운데가 다닐 네모', keys: 1, what: '다듬을 범위를 고르는 값(662차)', judge: '셈 밖' },
  { row: 'A21', text: '네모의 왼쪽 X', keys: 1, what: '넣지 않은 칸의 이름(662차)', judge: '셈 밖' },
  { row: 'A21', text: '네모의 오른쪽 X', keys: 1, what: '넣지 않은 칸의 이름(662차)', judge: '셈 밖' },
  { row: 'A21', text: '네모의 앞쪽 Y', keys: 1, what: '넣지 않은 칸의 이름(662차)', judge: '셈 밖' },
  { row: 'A21', text: '네모의 뒤쪽 Y', keys: 1, what: '넣지 않은 칸의 이름(662차)', judge: '셈 밖' },
  { row: 'A21', text: '다듬을 네모가 비어 있습니다', keys: 1, what: '짓지 않는 까닭(662차)', judge: '셈 밖' },
  { row: 'A21', text: '다듬을 네모의 밖', keys: 1, what: '그림의 풀이(662차)', judge: '셈 밖' },
  { row: 'A21', text: '돌린 모형을 담는 네모의 귀', keys: 1, what: '그 귀의 뜻(도형 — 661차)', judge: '셈 밖' },
  { row: 'A21', text: '모형이 소재의 왼쪽으로', keys: 1, what: '모형이 소재 밖으로 나간 쪽(661차)', judge: '셈 밖' },
  { row: 'A21', text: '모형이 소재의 오른쪽으로', keys: 1, what: '모형이 소재 밖으로 나간 쪽(661차)', judge: '셈 밖' },
  // 649차: 선을 따라 깎을 때 공구가 가는 쪽(선의 처음에서 끝을 볼 때 — 화면의 왼쪽이 아님. 처음은 그림의 ○이고 README와 번호의 표가 끝을 정하는 법을 적음)
  { row: 'A22', text: '선의 왼쪽으로(○에서 볼 때)', keys: 1, what: '공구가 도면의 선의 어느 쪽으로 가는가(649차)', judge: '셈 밖' },
  { row: 'A22', text: '선의 오른쪽으로(○에서 볼 때)', keys: 1, what: '공구가 도면의 선의 어느 쪽으로 가는가(649차)', judge: '셈 밖' },
  { row: 'A23', text: '도면의 왼쪽', keys: 1, what: '척이 도면의 어느 쪽에 있는가(고르는 값 — 도면의 좌표에서, 650차)', judge: '셈 밖' },
  { row: 'A23', text: '도면의 오른쪽', keys: 1, what: '척이 도면의 어느 쪽에 있는가(고르는 값 — 도면의 좌표에서, 650차)', judge: '셈 밖' },
  { row: 'A23', text: '고른 선의 왼쪽 끝', keys: 1, what: '축이 놓인 도면의 자리(고르는 값, 650차)', judge: '셈 밖' },
  { row: 'A23', text: '고른 선의 오른쪽 끝', keys: 1, what: '축이 놓인 도면의 자리(고르는 값, 650차)', judge: '셈 밖' },
  { row: 'A23', text: '왼쪽이 척, 오른쪽이 앞면입니다.', keys: 1, what: '단면 그림의 풀이(치수는 그림 밑의 글에, 점선과 굵은 선은 선의 꼴로 가름, 650차)', judge: '셈 밖' },
  { row: 'A20', text: '소재의 왼쪽 앞 귀', keys: 2, what: '작업 원점을 두는 소재의 귀(646차)', judge: '셈 밖' },
  // 654차: 뒤집어 물린 부품의 옆과 그 그림의 풀이
  { row: 'A30', text: '왼쪽 끝 X', exact: true, keys: 1, what: '바이스의 조와 클램프의 자리(기계 앞에서 본 좌표의 칸 이름) · 네모는 넣는 꼴 — 화면의 자리나 모양으로만 가르지 않음, 659차', judge: '셈 밖' },
  { row: 'A30', text: '오른쪽 끝 X', exact: true, keys: 1, what: '바이스의 조와 클램프의 자리(기계 앞에서 본 좌표의 칸 이름) · 네모는 넣는 꼴 — 화면의 자리나 모양으로만 가르지 않음, 659차', judge: '셈 밖' },
  { row: 'A30', text: '왼쪽 X', exact: true, keys: 1, what: '바이스의 조와 클램프의 자리(기계 앞에서 본 좌표의 칸 이름) · 네모는 넣는 꼴 — 화면의 자리나 모양으로만 가르지 않음, 659차', judge: '셈 밖' },
  { row: 'A30', text: '오른쪽 X', exact: true, keys: 1, what: '바이스의 조와 클램프의 자리(기계 앞에서 본 좌표의 칸 이름) · 네모는 넣는 꼴 — 화면의 자리나 모양으로만 가르지 않음, 659차', judge: '셈 밖' },
  { row: 'A30', text: '넣은 것만 봅니다. 비워도 짓지만, 보지 않은 것을 답과 글의 머리에 적습니다. 클램프는 네모로 넣고, 볼트가 더 높으면 볼트를 클램프 하나로 더 넣으십시오.', exact: true, keys: 1, what: '바이스의 조와 클램프의 자리(기계 앞에서 본 좌표의 칸 이름) · 네모는 넣는 꼴 — 화면의 자리나 모양으로만 가르지 않음, 659차', judge: '셈 밖' },
  { row: 'A30', text: '고정구는 넣은 네모의 윗면 아래가 모두 찬 것으로 봤습니다. 바이스의 몸통과 평행대, 테이블, 주축은 보지 않았습니다.', exact: true, keys: 1, what: '바이스의 조와 클램프의 자리(기계 앞에서 본 좌표의 칸 이름) · 네모는 넣는 꼴 — 화면의 자리나 모양으로만 가르지 않음, 659차', judge: '셈 밖' },
  { row: 'A30', text: '칠한 네모는 바이스의 조와 클램프입니다.', exact: true, keys: 1, what: '바이스의 조와 클램프의 자리(기계 앞에서 본 좌표의 칸 이름) · 네모는 넣는 꼴 — 화면의 자리나 모양으로만 가르지 않음, 659차', judge: '셈 밖' },
  { row: 'A29', text: '왼쪽과 오른쪽 옆', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '앞면을 깎은 부품을 넘겨 다 깎은 윗면을 받침에 붙이고 뒷면을 깎습니다. 왼쪽과 오른쪽, 앞과 뒤는 넘겨 물린 뒤에 본 것입니다.', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: 'X 둘레(앞뒤로 넘김: 왼쪽은 그대로)', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '왼쪽 옆', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '오른쪽 옆', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '조의 윗면까지({0})가 첫 물림에서 깎은 옆의 높이({1})보다 높아, 그 위에 남은 소재의 턱을 물게 됩니다. 조를 낮추거나 첫 물림에서 더 깊이 깎으십시오.', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '바이스로 왼쪽과 오른쪽 옆을 뭅니다.', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '넘긴 뒤 소재의 왼쪽 옆', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '넘긴 뒤 깎은 둘레의 왼쪽 옆', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '넘긴 뒤 소재의 오른쪽 옆', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '넘긴 뒤 깎은 둘레의 오른쪽 옆', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '부품을 X 둘레로 넘깁니다. 왼쪽은 그대로 왼쪽이고, 앞에 있던 옆이 뒤로 갑니다.', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '부품을 Y 둘레로 넘깁니다. 앞은 그대로 앞이고, 왼쪽에 있던 옆이 오른쪽으로 갑니다.', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A29', text: '왼쪽(1)은 첫 물림, 오른쪽(2)은 넘긴 뒤를 위에서 본 것입니다. 점선이 넘기는 축, ●가 같은 귀, +가 영점입니다.', exact: true, keys: 1, what: '바이스에 물린 부품의 어느 옆인가, 영점을 대는 옆, 무는 높이(기계 앞에서 본 부품의 자리 — 화면의 자리가 아님, 654차)', judge: '셈 밖' },
  { row: 'A19', text: '네모난 것', keys: 1, what: '소재 고르기의 부품의 꼴(네모 · 둥근 것 · 육각 — 고르는 값의 이름, 642차)', judge: '셈 밖' },
  { row: 'A19', text: '왼쪽 끝에서부터 {0}', keys: 1, what: '봉을 자르는 그림의 풀이(같은 길이와 수가 위의 표에 있음, 642차)', judge: '셈 밖' },
  { row: 'A18', text: '위쪽에 남은 살', keys: 1, what: '남은 살이 붙은 부품의 면 이름', judge: '셈 밖' },
  { row: 'A18', text: '아래쪽에 남은 살', keys: 2, what: '남은 살이 붙은 부품의 면 이름(줄과 그 좌표의 설명)', judge: '셈 밖' },
  // 599차: 옆에서 깎는 물림 — 견주지 못한 면이 공작물의 어디인지(부품의 면 이름)
  { row: 'A19', text: '물림을 더하지 않은 옆의 구멍', keys: 1, what: '견주지 못한 면이 있는 부품의 자리(좌표가 함께)', judge: '셈 밖' },
  { row: 'A5', text: '(원점 = 판 왼쪽 앞 아래 모서리)', keys: 1, what: '깎기 탭 소재 범위 안내 — 좌표 원점이 놓인 소재 모서리·칠하는 색', judge: '셈 밖' },
  { row: 'A6', text: '공구 보정(왼쪽·오른쪽)', keys: 1, what: '깎기 탭 판재 안내 — 가공 방향·보정 쪽', judge: '셈 밖' },
  { row: 'A7', text: '표준 뷰 (1 앞 · 2 뒤 · 3 왼쪽 · 4 오른쪽', keys: 1, what: '표준 뷰 버튼 풍선 글 — 보기 이름', judge: '셈 밖' },
  { row: 'A8', text: '아래의 반경 보정(G41/G42)', keys: 1, what: '해석 경고 — 대칭을 건 조건 아래(자리 낱말 아님)', judge: '셈 밖' },
  { row: 'A9', text: '패널을 닫으면 3D 보기 아래에 같은 버튼이 남습니다.', keys: 1, what: '따라가기 띠 — 같은 이름 묶음(가공 하나씩 따라가기)·같은 버튼 이름', judge: '통과' },
  { row: 'A10', text: '같은 점 위에 0.5초', keys: 1, what: '끌어온 점 — 3D 장면의 스냅 점(점 종류 이름이 함께)', judge: '셈 밖' },
  { row: 'A11', text: ': 끝점이 원 위에 있지 않음', keys: 1, what: '해석 경고 — 기하 뜻', judge: '셈 밖' },
  { row: 'A12', text: '가 면 위에 있지 않음', keys: 1, what: '해석 경고 — 기하 뜻', judge: '셈 밖' },
  { row: 'A13', text: '묶음 "보정 경로"(분홍 실선)', keys: 2, what: '반경 보정 안내 — 색과 함께 묶음 이름 보정 경로', judge: '통과' },
  // G코드 사전 쪽(site/gcode/codes.json — 도구 쪽 정적 글): ISO G41·G42와 Heidenhain RL·RR의 보정 쪽 — 이름 넷·하는 일 넷
  { row: 'A14', text: '반경 보정 — ', keys: 4, what: 'G코드 사전 G41·G42·RL·RR 이름 — 보정 쪽(가공 방향 G41/G42 쪽)', judge: '셈 밖' },
  { row: 'A15', text: '공구 진행 방향에서 보아', keys: 4, what: 'G코드 사전 G41·G42·RL·RR 하는 일 — 공구 진행 방향 기준 보정 쪽(가공 방향)', judge: '셈 밖' },
  // 510차: 「표준 뷰」 메뉴 화면 이동 항목 — 모형이 움직이는 쪽(동작 이름)이지 자리로 가리키는 안내가 아님(「위로」·「아래로」는 낱말에 안 걸림)
  { row: 'A16', text: '모형을 왼쪽으로', exact: true, keys: 1, what: '표준 뷰 메뉴 화면 이동 — 모형이 움직이는 쪽', judge: '셈 밖' },
  { row: 'A16', text: '모형을 오른쪽으로', exact: true, keys: 1, what: '표준 뷰 메뉴 화면 이동 — 모형이 움직이는 쪽', judge: '셈 밖' },
];

interface Code {
  readonly row: string;
  readonly file: string;
  /** 그 코드 줄에 든 조각(같은 파일 안에서 한 줄만) */
  readonly part: string;
  readonly judge: Judge;
}

const CODES: readonly Code[] = [
  { row: 'C1', file: 'src/app/app.ts', part: "'표준 뷰 (1 앞 · 2 뒤 · 3 왼쪽 · 4 오른쪽 · 5 위 · 6 아래 · 7 등각)'", judge: '셈 밖' },
  { row: 'C2', file: 'src/app/panel-info.ts', part: '선반 공구 끝 R 보정(G41/G42) 구간', judge: '통과' },
  { row: 'C3', file: 'src/app/panel-info.ts', part: '곳의 공구 중심 경로를 묶음 "보정 경로"(분홍 실선)', judge: '통과' },
  { row: 'C4', file: 'src/app/panel-info.ts', part: "r.side === 1 ? '왼쪽' : '오른쪽'", judge: '셈 밖' },
  { row: 'C5', file: 'src/app/sim.ts', part: "'판 윗면에서 위→아래로 하는 가공", judge: '셈 밖' },
  { row: 'C6', file: 'src/app/sim.ts', part: '패널을 닫으면 3D 보기 아래에 같은 버튼이 남습니다.', judge: '통과' },
  { row: 'C7', file: 'src/app/sim.ts', part: '(원점 = 판 왼쪽 앞 아래 모서리)', judge: '셈 밖' },
  { row: 'C8', file: 'src/app/measure-track.ts', part: 'export const NO_TRACK_MOUSE =', judge: '셈 밖' },
  { row: 'C9', file: 'src/gcode.ts', part: '아래의 반경 보정(G41/G42)', judge: '셈 밖' },
  { row: 'C10', file: 'src/heidenhain.ts', part: ': 끝점이 원 위에 있지 않음', judge: '셈 밖' },
  { row: 'C11', file: 'src/wangs.ts', part: 'const FACE_SUFFIX', judge: '셈 밖' },
  { row: 'C12', file: 'src/wangs.ts', part: '가 면 위에 있지 않음', judge: '셈 밖' },
  { row: 'C13', file: 'src/sim/mesh.ts', part: '(j) => H(0, j), true);', judge: '셈 밖' },
  { row: 'C14', file: 'src/sim/mesh.ts', part: '(j) => H(s.nx - 1, j), false);', judge: '셈 밖' },
  // 510차: 「표준 뷰」 메뉴 화면 이동 항목(A16 원문을 쓰는 줄)
  { row: 'C15', file: 'src/app/app.ts', part: "menuItem('모형을 왼쪽으로',", judge: '셈 밖' },
  { row: 'C16', file: 'src/app/app.ts', part: "menuItem('모형을 오른쪽으로',", judge: '셈 밖' },
  // 573차: MPR 옆면 구멍의 면 이름
  { row: 'C17', file: 'src/scene.ts', part: "'왼쪽면' : '오른쪽면'", judge: '셈 밖' },
  // 574차: 가공·구멍 표 CSV의 면 칸(PGI·XML — 파일이 적은 면의 이름)
  { row: 'C18', file: 'src/app/export-data.ts', part: "['left', '왼쪽면']", judge: '셈 밖' },
  // 577차: 판재 견주기 목록·작업 시트 가공 표의 면 이름(위와 같음)
  { row: 'C19', file: 'src/app/compare-panel.ts', part: "left: '왼쪽면'", judge: '셈 밖' },
  { row: 'C20', file: 'src/app/sheet.ts', part: "left: '왼쪽면'", judge: '셈 밖' },
  // 592차: 두 쪽에서 견준 자리의 줄과 그 좌표의 설명(부품의 면 이름)
  { row: 'C25', file: 'src/app/craft-ui.ts', part: "pocket: '네모 포켓'", judge: '셈 밖' },
  { row: 'C25', file: 'src/app/craft-ui.ts', part: "['corner', '소재의 왼쪽 앞 귀']", judge: '셈 밖' },
  // 648차: 도면의 어느 점을 원점으로 둘지(부품의 자리 — 화면의 왼쪽이 아님)
  // 650차: 척과 축이 도면의 어느 쪽에 있는가(고르는 값), 단면 그림의 풀이
  { row: 'C28', file: 'src/app/craft-section-ui.ts', part: "choose('chuck', '척이 있는 쪽'", judge: '셈 밖' },
  { row: 'C28', file: 'src/app/craft-section-ui.ts', part: "choose('at', '축의 자리'", judge: '셈 밖' },
  { row: 'C28', file: 'src/app/craft-section-ui.ts', part: '왼쪽이 척, 오른쪽이 앞면입니다.', judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-draw-ui.ts', part: "put('모양의 왼쪽 앞 귀'", judge: '셈 밖' },
  // 661차: 3D 모형을 놓을 자리와 소재 밖으로 나간 쪽
  { row: 'C26', file: 'src/app/craft-solid-ui.ts', part: "['모형의 왼쪽 앞 귀의 X'] : []", judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-solid-ui.ts', part: "f.num('모형의 왼쪽 앞 귀의 X'", judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-solid-ui.ts', part: "f.num('모형의 왼쪽 앞 귀의 Y'", judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-solid-ui.ts', part: '돌린 모형을 담는 네모의 귀입니다.', judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-solid-ui.ts', part: 'const OUT: readonly', judge: '셈 밖' },
  // 662차: 다듬을 범위의 네모
  { row: 'C26', file: 'src/app/craft-scan-ui.ts', part: "const LABEL: Partial", judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-scan-ui.ts', part: "f.row('다듬을 범위'", judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-scan-ui.ts', part: "'scan-box': () =>", judge: '셈 밖' },
  { row: 'C26', file: 'src/app/craft-scan-ui.ts', part: "const LOOKS = [", judge: '셈 밖' },
  { row: 'C27', file: 'src/app/craft-ui.ts', part: "['left', '선의 왼쪽으로(○에서 볼 때)']", judge: '셈 밖' },
  // 654차: 뒤집어 물린 부품의 옆(기계 앞에서 본 부품의 자리)과 그림의 풀이, 도면의 글에서 아랫면을 뜻하는 낱말
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "const WAYS: readonly", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "앞면을 깎은 부품을 넘겨 다 깎은 윗면을", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "'X 둘레(앞뒤로 넘김: 왼쪽은 그대로)'", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "pick('zx', 'X0의 자리'", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "그 위에 남은 소재의 턱을 물게 됩니다", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "'바이스로 왼쪽과 오른쪽 옆을 뭅니다.'", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "const X: Record<Side3, string>", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "'X0 Y0은 소재의 왼쪽 앞 귀입니다.'", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "부품을 X 둘레로 넘깁니다.", judge: '셈 밖' },
  { row: 'C30', file: 'src/app/craft-flip-ui.ts', part: "왼쪽(1)은 첫 물림, 오른쪽(2)은", judge: '셈 밖' },
  { row: 'C31', file: 'src/app/craft-hold-ui.ts', part: "const WAYS = [['', '고르지 않음(보지 않음)']", judge: '셈 밖' },
  { row: 'C31', file: 'src/app/craft-hold-ui.ts', part: "const names: Record<(typeof CLAMP)[number]", judge: '셈 밖' },
  { row: 'C31', file: 'src/app/craft-hold-ui.ts', part: "클램프는 네모로 넣고", judge: '셈 밖' },
  { row: 'C31', file: 'src/app/craft-hold-ui.ts', part: "고정구는 넣은 네모의 윗면 아래가", judge: '셈 밖' },
  { row: 'C31', file: 'src/app/craft-ui.ts', part: "'칠한 네모는 바이스의 조와 클램프입니다.'", judge: '셈 밖' },
  { row: 'C30', file: 'src/callout.ts', part: '하면\\s*에서', judge: '셈 밖' },
  { row: 'C24', file: 'src/app/buy-ui.ts', part: "[['box', '네모난 것']", judge: '셈 밖' },
  { row: 'C24', file: 'src/app/buy-ui.ts', part: "class: 'by-bar', 'aria-label': '자르는 그림'", judge: '셈 밖' },
  { row: 'C21', file: 'src/app/target-ui.ts', part: '`아래쪽에 남은 살 ${deep} ${u}`', judge: '셈 밖' },
  { row: 'C22', file: 'src/app/target-ui.ts', part: "'아래쪽에 남은 살과 아래에서 파먹은 곳의", judge: '셈 밖' },
  // 599차: 견주지 못한 면이 부품의 어디인지
  { row: 'C23', file: 'src/app/target-ui.ts', part: '물림을 더하지 않은 옆의 구멍', judge: '셈 밖' },
];

interface Rule {
  readonly row: string;
  readonly file: string;
  readonly sel: string;
  readonly decl: string;
  readonly judge: Judge;
}

const S = 'src/app/styles.css';
const RULES: readonly Rule[] = [
  { row: 'N1', file: S, sel: '#app > .titlebar', decl: 'grid-row: 1', judge: '통과' },
  { row: 'N2', file: S, sel: '#app > .toolbar', decl: 'grid-row: 2', judge: '통과' },
  { row: 'N3', file: S, sel: '#app > .workspace', decl: 'grid-row: 3', judge: '통과' },
  { row: 'N4', file: S, sel: '#app > .statusbar', decl: 'grid-row: 4', judge: '통과' },
  { row: 'N5', file: S, sel: '.menu', decl: 'position: absolute', judge: '통과' },
  { row: 'N6', file: S, sel: ".menu button[aria-checked='true']::before", decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N7', file: S, sel: '.aim-layer', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N8', file: S, sel: '.aim-reticle', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N9', file: S, sel: '.measure-bar', decl: 'position: absolute', judge: '통과' },
  { row: 'N10', file: S, sel: '.mb-badge', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N11', file: S, sel: '.measure-flash', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N12', file: S, sel: '.snap-tip', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N13', file: S, sel: '.play-strip', decl: 'position: absolute', judge: '통과' },
  { row: 'N14', file: S, sel: '.notice-bar', decl: 'position: absolute', judge: '통과' },
  { row: 'N15', file: S, sel: '.start', decl: 'position: absolute', judge: '통과' },
  { row: 'N16', file: S, sel: '.busy', decl: 'position: absolute', judge: '통과' },
  { row: 'N17', file: S, sel: '.dropmask', decl: 'position: fixed', judge: '셈 밖' },
  { row: 'N18', file: S, sel: '.toasts', decl: 'position: fixed', judge: '셈 밖' },
  { row: 'N19', file: S, sel: '.toast-x', decl: 'position: absolute', judge: '통과' },
  { row: 'N20', file: S, sel: '.panel-grip', decl: 'position: absolute', judge: '통과' },
  { row: 'N21', file: S, sel: '.panel-grip::after', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N22', file: S, sel: '.sec-pop', decl: 'position: absolute', judge: '통과' },
  { row: 'N23', file: S, sel: '.sec-handle', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N24', file: S, sel: '.sec-handle::after', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N25', file: S, sel: '.language-control-floating', decl: 'position: fixed', judge: '통과' },
  { row: 'N26', file: S, sel: '.language-list', decl: 'position: fixed', judge: '통과' },
  { row: 'N27', file: S, sel: '.gl-lost', decl: 'position: absolute', judge: '통과' },
  { row: 'N28', file: S, sel: '.sim-chip', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N29', file: 'src/app/shortcuts.css', sel: '.sc-back', decl: 'position: fixed', judge: '통과' },
  { row: 'N30', file: 'src/app/shortcuts.css', sel: '.sc-live', decl: 'position: absolute', judge: '셈 밖' },
  // 638차: 걸 차례의 막대에 얹은 프로그램의 번호(aria-hidden — 같은 차례가 밑의 표에 있음)
  { row: 'N33', file: 'src/app/edit.css', sel: '.qu-nos span', decl: 'position: absolute', judge: '셈 밖' },
  { row: 'N31', file: 'src/view/vlist.css', sel: '.vlist-rows', decl: 'position: absolute', judge: '통과' },
  // 309차: 건너뛰기 링크 — DOM 첫 칸(#app 맨 앞)이고 보일 때(초점) 화면 맨 위 왼쪽이라 읽는 차례·보이는 차례가 같다
  { row: 'N32', file: S, sel: '.skip-link', decl: 'position: absolute', judge: '통과' },
];

function srcFiles(dir: string, ext: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p, ext));
    else if (name.endsWith(ext)) out.push(p);
  }
  return out;
}

const rowsOf = (t: readonly { row: string; judge: Judge }[], j: Judge): string[] => [...new Set(t.filter((s) => s.judge === j).map((s) => s.row))];

/** 화면 차례를 DOM과 다르게 할 수 있는 선언 */
const MOVE = /^(?:order\s*:|(?:flex-direction|flex-flow)\s*:.*-reverse|grid-(?:area|row|column)(?:-start|-end)?\s*:|position\s*:\s*(?:absolute|fixed)\b)/;

describe('소스 글: 감각 특성·의미 있는 순서 감사 자리(236차)', () => {
  it('(가) 자리·모양·색 낱말이 든 사전 원문 열쇠 68(376차 면 꼬리 18·377차 깊이 0 면 꼬리 8·G코드 사전 보정 쪽 8·510차 화면 이동 2·573차 옆면 이름 2·592차 남은 살의 쪽 3·599차 보이지 않는 면 1 더함)는 표의 조각마다 한 번씩 — 실패 0, 이름이 함께인 통과 둘(따라가기 띠·보정 경로 색)', () => {
    const keys = Object.keys(JSON.parse(read('site/locales/en.json')) as Record<string, string>).filter(sensory);
    const outside: string[] = [];
    const used = new Map<Text, number>();
    for (const k of keys) {
      const hit = TEXTS.filter((t) => (t.exact ? k === t.text : k.includes(t.text)));
      if (hit.length !== 1) outside.push(`${k} ×${hit.length}`);
      else used.set(hit[0]!, (used.get(hit[0]!) ?? 0) + 1);
    }
    expect(outside).toEqual([]);
    expect(TEXTS.filter((t) => used.get(t) !== t.keys).map((t) => `${t.row} ${t.text}: ${used.get(t) ?? 0}/${t.keys}`)).toEqual([]);
    // 642차: 68 → 70(소재 고르기의 부품의 꼴 · 봉을 자르는 그림의 풀이)
    // 650차: 76 → 81(도면의 단면에서 척과 축의 자리 넷 · 그림의 풀이)
    // 654차: 81 → 97(뒤집어 물린 부품의 왼쪽 · 오른쪽 옆과 무는 높이)
    // 659차: 97 → 103(클램프의 네 옆과 풀이 셋을 더하고, 조의 바깥을 말하던 글을 뺌)
    // 661차: 103 → 108(3D 모형을 놓을 자리 셋과 나간 쪽 둘)
    // 662차: 108 → 115(다듬을 범위의 네모)
    expect(keys.length).toBe(115);
    // 리드 낱말만으로는 62열쇠(376차 면 꼬리 18·377차 깊이 0 면 꼬리 8·G코드 사전 보정 쪽 8·510차 화면 이동 2·573차 옆면 이름 2·592차 남은 살의 쪽 3·599차 보이지 않는 면 1 더함) — 모두 셈 밖(보기 이름·면 이름·가공 방향·조건 뜻·모형이 움직이는 쪽)
    expect(keys.filter((k) => LEAD.test(k)).length).toBe(109);
    expect(rowsOf(TEXTS, '통과')).toEqual(['A9', 'A13']);
    expect(rowsOf(TEXTS, '실패')).toEqual([]);
  });

  it('(가) 같은 낱말이 든 src 코드 줄(.ts — 주석 줄 뺌)은 23줄(510차 화면 이동 둘·573차 옆면 이름·574차 CSV 면 칸·577차 면 이름 둘·592차 남은 살의 쪽 둘·599차 보이지 않는 면 더함) 모두 표에 — 원문을 쓰는 자리가 표 밖에 새로 생기면 실패', () => {
    const outside: string[] = [];
    const used = new Map<Code, number>();
    for (const f of srcFiles('src', '.ts')) {
      for (const raw of read(f).split('\n')) {
        if (/^\s*(\/\/|\*|\/\*)/.test(raw) || !sensory(raw)) continue;
        const hit = CODES.filter((c) => c.file === f && raw.includes(c.part));
        if (hit.length !== 1) outside.push(`${f}: ${raw.trim().slice(0, 120)} ×${hit.length}`);
        else used.set(hit[0]!, (used.get(hit[0]!) ?? 0) + 1);
      }
    }
    expect(outside).toEqual([]);
    expect(CODES.filter((c) => used.get(c) !== 1).map((c) => `${c.row} ${c.file}: ${used.get(c) ?? 0}`)).toEqual([]);
    expect(rowsOf(CODES, '통과')).toEqual(['C2', 'C3', 'C6']);
    expect(rowsOf(CODES, '실패')).toEqual([]);
  });

  it('(나) CSS의 차례를 바꿀 수 있는 규칙 33(grid-row 4·absolute 24·fixed 5)은 모두 표에 — order·flex 뒤집기·grid-area·grid-column 0', () => {
    const seen: string[] = [];
    for (const f of srcFiles('src', '.css')) {
      const text = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1]!.replace(/\s+/g, ' ').trim();
        for (const d of m[2]!.split(';')) {
          const decl = d.replace(/\s+/g, ' ').trim();
          if (MOVE.test(decl)) seen.push(`${f}\t${sel}\t${decl}`);
        }
      }
    }
    expect(seen.sort()).toEqual(RULES.map((r) => `${r.file}\t${r.sel}\t${r.decl}`).sort());
    const kinds = RULES.map((r) => r.decl.replace(/: \d$/, ''));
    expect(['grid-row', 'position: absolute', 'position: fixed'].map((k) => kinds.filter((x) => x === k).length)).toEqual([4, 24, 5]);
    expect(rowsOf(RULES, '통과')).toEqual(['N1', 'N2', 'N3', 'N4', 'N5', 'N9', 'N13', 'N14', 'N15', 'N16', 'N19', 'N20', 'N22', 'N25', 'N26', 'N27', 'N29', 'N31', 'N32']);
    expect(rowsOf(RULES, '셈 밖').length).toBe(14);
    expect(rowsOf(RULES, '실패')).toEqual([]);
  });

  it('(나) 판정이 기대는 DOM 차례 코드가 그대로 — 격자 줄 = 붙이는 차례, 펼침 상자는 여는 버튼 뒤, 패널 손잡이는 첫 자식, 알림 ×는 끝', () => {
    const app = read('src/app/app.ts');
    expect(app).toContain('root.append(titlebar, toolbar, this.workspace, status, ');
    // 309차 N32: 건너뛰기 링크는 앱 뿌리 맨 앞
    expect(app).toContain('root.prepend(skip);');
    expect(app).toContain('this.workspace.append(this.viewEl, this.startEl);');
    // 318차: 3D 보기 띠는 보이는 차례(판단 띠가 측정·재생 띠보다 위 — navorder318)로 붙인다(N9·N14 판정 그대로)
    expect(app).toContain('this.viewEl.append(this.aimLayer, this.noticeBar, this.measureBar, this.playStrip.el);');
    expect(app).toContain("h('div', { class: `menu-wrap ${cls}`.trim() }, button, list)");
    expect(app).toContain("h('div', { class: 'menu-wrap' }, btn, panel)");
    // 512차: 같은 요소·자식 차례에 role region(main 안 complementary 0 — remain512)
    expect(read('src/app/panel.ts')).toContain("h('aside', { class: 'panel', role: 'region', hidden: true, 'aria-label': '문서 패널' }, grip, ");
    const dom = read('src/app/dom.ts');
    expect(dom.indexOf('el.append(act);')).toBeGreaterThan(0);
    expect(dom.indexOf('el.append(close);')).toBeGreaterThan(dom.indexOf('el.append(act);'));
    // 따라가기 띠는 깎기 탭 묶음 제목과 같은 이름의 group(A9 통과의 근거)
    const sim = read('src/app/sim.ts');
    expect(sim).toContain("role: 'group', 'aria-label': '가공 하나씩 따라가기'");
    expect(sim).toContain("group(\n          '가공 하나씩 따라가기',");
  });
});
