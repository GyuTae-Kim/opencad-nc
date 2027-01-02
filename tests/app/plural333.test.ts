/**
 * 333차 (A) 수에 따른 말 꼴 감사 — 사용자에게 보이는 글(해석 경고·알림·패널 글·상태 줄) 가운데 수가 들어가는 글이 그 수에서 말이 맞는지.
 * 번역층(site-kit translate)은 앱이 지은 한국어 글을 사전 틀({n})에 맞춰 옮기고 틀이 잡은 수는 그대로 끼운다. 그래서
 * (가) 한국어: 원문 수 자리 바로 뒤 받침 조사(은·는·이·가·을·를·와·과·으로·로)는 수의 끝 읽기에 따라 맞고 틀린다(받침 있음 0 영·1 일·3 삼·6 육·7 칠·8 팔·10 십,
 *     없음 2 이·4 사·5 오·9 구 — 고치기 전 시험 글이 보여 준 꼴 「윤곽 9이 없음」·「윤곽 5이 닫히지」·「O1001를」·「L2.5이」·「P0가」·「P-1가」).
 *     수 자리는 사전이 이미 쓰는 두 꼴(은(는)·을(를))과 같은 꼴(이(가)·와(과))로 옮겼다 — src 글과 네 사전 열쇠(번역 값은 그대로)를 함께.
 *     남는 것은 이름 자리(축 글자·낱말·함수·시스템 변수 — 그 이름의 끝 읽기가 받침을 정함, 수가 아님)뿐(NAME_KEYS·NAME_SITES).
 * (나) 영어·독일어: 수가 1이 될 수 있는 자리 바로 뒤 명사(「1 elements」·「1 Sekunden」)·앞 한정어(「the 1」·「die übrigen 1」)를 수와 상관없는 꼴
 *     (「…: {n}」·「{n} in all」·「insgesamt {n}」·단위 s·min)로 바꿨다(사전 값만 — 원문 열쇠·새 원문 0). 늘 2 이상(src 조건 — MIN2)·한도 값(LIMIT)·
 *     「(s)」 꼴·코어 글·지금 쓰지 않는 단위 줄임 열쇠는 표에 까닭과 함께.
 * (다) 일본어·중국어: 단·복수가 없어 조수사(個·本·か所·区間·周·个·条·段·圈)만 — 수와 상관없이 맞다(옮겨지는지만 본다).
 * Intl.PluralRules로 단·복수 열쇠를 나누는 길은 사전 짜임(새 원문)을 바꾸는 결정 거리(README 333차) — 지금 src에 0.
 * 정적(사전·src 글) + 순수 함수(formatMs)·번역층(translate)에 수를 넣어 봄 — jsdom 없음.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatMs } from '../../src/app/format';
import { translate } from '../../site/i18n.mjs';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
type Lang = 'en' | 'de' | 'ja' | 'zh-CN';
const LANGS: readonly Lang[] = ['en', 'de', 'ja', 'zh-CN'];
const DICT = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(read(`site/locales/${l}.json`)) as Record<string, string>])) as Record<Lang, Record<string, string>>;
const KEYS = Object.keys(DICT.en);
const HANGUL = /[가-힣]/;
/** 틀의 {n}을 채운다 */
const fillKey = (t: string, f: (n: number) => string): string => t.replace(/\{(\d+)\}/g, (_, n: string) => f(Number(n)));
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** src 아래 .ts 글(경로 → 글) */
const SRC = new Map<string, string>();
for (const rel of (readdirSync(join(ROOT, 'src'), { recursive: true }) as string[]).sort()) {
  const p = `src/${rel.split('\\').join('/')}`;
  if (p.endsWith('.ts')) SRC.set(p, read(p));
}

// ───────────────────────── (가) 한국어 받침 조사 ─────────────────────────

/** 원문 열쇠: 자리 바로 뒤 받침 조사(두 꼴 「(」가 따르지 않는 것) */
const KO_JOSA = /\{\d+\}(?:은|는|이|가|을|를|와|과|으로|로)(?!\()/;
/** 넣어 본 한국어 글: 수 바로 뒤 받침 조사(두 꼴·뒤 한글 낱말 아님) */
const NUM_JOSA = /\d(?:은|는|이|가|을|를|와|과|으로|로)(?![(가-힣])/;
/** 이름 자리 13 — 끼우는 것이 이름(그 이름의 끝 읽기가 받침을 정함): 열쇠 → 끼우는 것(src) */
const NAME_KEYS: Record<string, string> = {
  'CYCLE95: 언더컷이 있는데 축 방향 여유 {0}가 0이 아님 — 윤곽을 시작 쪽으로 옮겨 그려 언더컷의 내려가는 벽은 여유만큼 파고들 수 있음': '낱말 FALX·FALZ(siemens.ts — 받침 없음)',
  'o{0}: 짝이 되는 {1}이 없음 — 멈춤': '짝 낱말 endsub·endwhile 등(gcode.ts — 낱말마다 받침이 갈림: 판단 거리)',
  '{0}: II형 윤곽의 {1}가 한 방향으로만 바뀌지 않음(알람 {2}) — 그리지 않음': '축 글자 X·Z(gcode.ts)',
  '{0}: 윤곽 첫 블록에 X·Z가 있어 II형으로 그림 — 층 끝에서 윤곽을 따라 앞 층 높이까지 깎고 {1}로 물러나는 길은 설명서 그림으로 정함': '축 글자 X·Z(gcode.ts)',
  '{0}: 윤곽의 {1}가 한 방향으로만 바뀌지 않음 — LinuxCNC는 오류(사이클을 그리지 않음)': '축 글자 Z·X·X·Z(gcode.ts)',
  '{0}: 지름 모드(G7)에서 {1}는 반지름 거리로 봄(설명서에 정해지지 않음)': '낱말 D·E·D·I·R(gcode.ts — 그 자리 글은 src 날 글)',
  '{0}가 허용 범위 최댓값 {1}보다 큰 곳으로 이동': '축 글자(emitter.ts)',
  '{0}가 허용 범위 최솟값 {1}보다 작은 곳으로 이동': '축 글자(emitter.ts)',
  '{0}에 맞는 {1}이 없음 — 멈춤': '짝 낱말 ENDIF 등(siemens.ts)',
  '단위 코드(G20/G21)가 없어 {0}로 봄': 'inch·mm(gcode.ts)',
  '단위 코드(G70/G71)가 없어 {0}로 봄': 'inch·mm(gcode.ts)',
  '시스템 변수 {0}는 읽지 않음': '$로 시작하는 시스템 변수 이름(siemens.ts)',
  '함수 {0}은 읽지 않음': '함수 이름(siemens.ts)',
};
/** 수 자리 24 — 두 꼴로 옮긴 열쇠(끼우는 것: 사이클·FN·L·P·K·O 번호, LBL·윤곽 번호, 좌표계 G54 꼴·KO 번호, END 번호) */
const NUMERIC_KO: readonly string[] = [
  'CYCL CALL PAT: 사이클 {0}은(는) 가공 위치마다 부르지 않음 — 그리지 않음',
  'CYCL DEF {0}은(는) 드릴처럼(내려가서 올라옴) 그림',
  'CYCL DEF {0}은(는) 지원하지 않음',
  'CYCL DEF {0}은(는) 지원하지 않음(호출해도 그리지 않음)',
  'FN {0}: LBL {1}이(가) 없음',
  'FN {0}은(는) 지원하지 않음',
  'G10 L{0}은(는) 무시함',
  'G65 P{0}: O{1}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음',
  'G65 P{0}: O{1}을(를) 찾지 못해 건너뜀 — 기계에 든 매크로(O9000번대)로 보임, 파일이 있으면 함께 열어야 읽음',
  'Konturfraesen: 윤곽 {0}이(가) 없음',
  'M98 P{0}: O{1}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음',
  'WHILE … DO{0}에 맞는 END{1}이(가) 없음 — 멈춤',
  '{0} 오프셋 값을 몰라 {1}와(과) 같은 원점으로 그림',
  '{0}: 윤곽 N{1}~N{2}을(를) 찾지 못함',
  '{0}: 윤곽 {1}이(가) 닫히지 않음',
  '{0}: 윤곽 {1}이(가) 없음',
  '고정 사이클 반복 횟수 K{0}이(가) 정수가 아님 — 한 번으로 봄',
  '윤곽 {0}이(가) 시작점(KP) 없이 시작함',
  '좌표계 KO={0}은(는) 기본 좌표계(위 면)로 봄',
  'G5.2 NURBS: 계수 L{0}이(가) 2 이상의 정수가 아님 — 조정점을 직선으로 이음',
  'G5.2 NURBS: 가중치 P{0}이(가) 0보다 크지 않음 — 조정점을 직선으로 이음',
  'CYCL DEF 14: 윤곽 LBL {0}이(가) 없음',
  'CYCL DEF 14: 윤곽 LBL {0}을(를) 읽는 블록이 너무 많아 멈춤',
  'CYCL DEF 14: 윤곽 LBL {0}이(가) 넓이 없는 윤곽이라 빼고 그림',
];
/** src: 템플릿 자리 바로 뒤 받침 조사(두 꼴·뒤 한글 낱말 아님) */
const SITE = /\$\{[^}]+\}(?:은|는|이|가|을|를|와|과|으로|로)(?![(가-힣])/g;
/** 이름 자리 src 15곳 — [파일, 조각, 곳 수, 끼우는 것] */
const NAME_SITES: readonly (readonly [string, string, number, string])[] = [
  ['src/emitter.ts', '${ax}가', 2, '축 글자(허용 범위)'],
  ['src/emitter.ts', "${letter === 'H' ? '공구 길이 보정' : '반경 보정'}이", 1, '한국어 낱말(받침 ㅇ)'],
  ['src/gcode.ts', "${this.displayInch ? 'inch' : 'mm'}로", 2, 'inch·mm'],
  ['src/gcode.ts', "${finish ? 'Z·X' : facing ? 'X' : 'Z'}가", 1, '축 글자'],
  ['src/gcode.ts', "${code === 710 ? 'Z' : 'X'}가", 1, '축 글자'],
  ['src/gcode.ts', '${ax}로', 1, '축 글자 X·Z'],
  ['src/gcode.ts', "${kws.join('/').toLowerCase()}이", 2, '짝 낱말'],
  ['src/siemens.ts', '${id}는', 1, '시스템 변수 이름'],
  ['src/siemens.ts', '${name}은', 1, '함수 이름'],
  ['src/siemens.ts', '${close}이', 1, '짝 낱말'],
  ['src/siemens.ts', "${facing ? 'FALX' : 'FALZ'}가", 1, '낱말 FALX·FALZ'],
  ['src/app/measure.ts', '${a}과', 1, '「X축」 꼴 한국어 낱말(받침 ㄱ)'],
];

// ───────────────────────── (나) 영어·독일어 수 + 명사 ─────────────────────────

/** 원문 열쇠의 수 자리: 자리 바로 뒤 한국어 단위(「{n}번 줄」은 줄 번호 — 셈 밖, 「N{1}」처럼 글자 붙은 자리는 번호) */
const COUNTER = /(?<![A-Za-z])\{(\d+)\}(?:개|곳|번(?! 줄)|회|초|분|겹|칸|단|블록)/g;
/** 사전 값에서 그 자리가 명사 앞(단위 s·ms·min·of·von·in all·is·ist·more·× 뒤는 수와 상관없음)이거나 한정어 뒤인지 */
const NOUNY: Record<'en' | 'de', (n: string) => RegExp> = {
  en: (n) => new RegExp(`\\{${n}\\} (?!s\\b|ms\\b|min\\b|of\\b|in all\\b|is\\b|more\\b|×)[A-Za-z]|(?:^|\\s)(?:the|other|only) \\{${n}\\}`, 'i'),
  de: (n) => new RegExp(`\\{${n}\\} (?!s\\b|ms\\b|min\\b|von\\b|ist\\b|×)[A-Za-zÄÖÜäöü]|(?:^|\\s)(?:die|der|den|nur|übrigen) \\{${n}\\}`, 'i'),
};
/** 한도 값(「…개를 넘어」·「…단보다 깊게」·「…블록 넘게」·「…개가 한도」 — 끼우는 것은 상수·한도 이상, 늘 2 이상) */
const isLimit = (key: string, n: string): boolean => new RegExp(`\\{${n}\\}(?:개|번|겹|단|블록)(?:(?:를|을)? ?(?:넘|보다 깊게)|가 한도)`).test(key);
/** 늘 2 이상(src 조건) — 열쇠 → [파일, 조건 조각] */
const MIN2: Record<string, readonly [string, string]> = {
  '두꺼운 것부터 {0}곳만 보였습니다. 나머지는 이보다 얇습니다.': ['src/app/craft-solid-ui.ts', 'const SHOWN = 12;'],
  // 656차: 산이 둘 이상인 공구일 때만
  '곧게 놓인 산 {0}개로 테이퍼 나사를 내면 산마다 지름이 같아 계단이 집니다. 한 산짜리나 1/16 테이퍼로 놓인 나사 밀을 쓰십시오.': ['src/craft-thread.ts', 'if (t.rows > 1 && pipe.slant !== taper > 0)'],
  '테이퍼로 놓인 산 {0}개로 곧은 나사를 내면 위로 갈수록 굵게 팝니다. 한 산짜리나 곧은 나사 밀을 쓰십시오.': ['src/craft-thread.ts', 'if (t.rows > 1 && pipe.slant !== taper > 0)'],
  // 646차: 공구를 두 번 넘게 부를 때만
  '공구를 {0}번 부릅니다. 이어지는 가공의 공구가 같으면 갈지 않습니다.': ['src/app/craft-ui.ts', 'made!.changes > 1'],
  // 654차: 둘레가 둘 넘을 때만
  '첫 물림에서 바깥 둘레 {0}개를 끝까지 잘라 조각이 여럿입니다. 둘째 물림에서는 한 조각만 물 수 있습니다.': ['src/craft-flip.ts', "if (waist?.through && edges.length > 1) no(1, 'pieces', edges.length);"],
  // 654차: 마디는 긴 변 512칸이라 늘 수천 곳이다
  '두 글로 깎은 앞뒤의 높이를 부품을 돌려 놓은 자리에서 {0}곳 견줬고, 넣은 모양과 가장 크게 다른 것은 {1}입니다.': ['src/craft-check.ts', 'max: [s.x + s.hx, s.y + s.hy, job.stock.top] }, 512)'],
  // 610차: 합칠 면은 늘 둘 이상
  '모든 면을 합친 모양 · 면 {0}개': ['src/app/whole.ts', 'return rows.length < 2 ? null'],
  '면 {0}개에서 깎은 것을 한 소재에서 모두 걷어 낸 모양입니다.': ['src/app/whole.ts', 'return rows.length < 2 ? null'],
  '면 {0}개에서 깎은 모양을 합쳤습니다 · {1}초': ['src/app/whole.ts', 'return rows.length < 2 ? null'],
  // 342차: 수는 fmtInt(셈 수 꼴) — 조건 조각(count > 1)은 그대로
  '{0} · 모두 {1}번': ['src/app/doc.ts', "it.count > 1 ? ` · 모두 ${fmtInt(it.count)}번` : ''"],
  '{0}{1} (모두 {2}번)': ['src/model.ts', 'w.count > 1 ? `${at}${msg} (모두 ${w.count}번)` : at + msg'],
  '모두 {0}번': ['src/app/panel-info.ts', "it.count > 1 ? h('span', { class: 'cnt' }, `모두 ${fmtInt(it.count)}번`) : null"],
  '{0}: 판이 {1}개 — 첫 판만 읽음': ['src/wangs.ts', 'if (panels.length > 1) w.add(`PGI: 판이 ${panels.length}개 — 첫 판만 읽음`'],
  '보정 구간({0}번 줄)에 간섭 의심 {1}곳': ['src/comp.ts', 'if (gouges > 1) W(`보정 구간(${at(run.line)}번 줄)에 간섭 의심 ${gouges}곳`'],
  '보정 경로: {0}번 줄: 보정 구간({1}번 줄)에 간섭 의심 {2}곳': ['src/comp.ts', 'if (gouges > 1) W(`보정 구간(${at(run.line)}번 줄)에 간섭 의심 ${gouges}곳`'],
  '수직 드릴 Ø{0} × {1} ({2}개)': ['src/wangs.ts', "const row = positions.length > 1 ? ` (${positions.length}개)` : '';"],
  '수직 드릴 Ø{0} × {1} ({2}개) (아랫면)': ['src/wangs.ts', "const row = positions.length > 1 ? ` (${positions.length}개)` : '';"],
  '수평 드릴 Ø{0} × {1} ({2}개) (뒷면)': ['src/wangs.ts', "const row = positions.length > 1 ? ` (${positions.length}개)` : '';"],
  '수평 드릴 Ø{0} × {1} ({2}개) (앞면)': ['src/wangs.ts', "const row = positions.length > 1 ? ` (${positions.length}개)` : '';"],
  '수평 드릴 Ø{0} × {1} ({2}개) (오른쪽면)': ['src/wangs.ts', "const row = positions.length > 1 ? ` (${positions.length}개)` : '';"],
  '수평 드릴 Ø{0} × {1} ({2}개) (왼쪽면)': ['src/wangs.ts', "const row = positions.length > 1 ? ` (${positions.length}개)` : '';"],
  '이 줄의 이동 {0}개를 강조했습니다(첫 이동의 상태).': ['src/app/doc-late.ts', 'if (picked < 0 && d.selMoves.length > 1) lines.push('],
  '{0} × {1}칸 · 칸 {2}': ['src/sim/grid.ts', 'const n = Math.max(8, Math.round(longCells));'],
  // 547차: 마디 한도로 칸을 키웠을 때만(바란 칸 > 실제 긴 변 칸 — 마디가 220만을 넘는 바란 칸은 1,483 이상, 줄인 긴 변도 수백 칸 이상)
  '해상도 {0}칸은 격자 마디 한도({1}개 — 메모리)를 넘어 긴 변을 {2}칸으로 계산합니다.': ['src/app/sim.ts', 's && this.specCells > Math.max(s.nx, s.ny) - 1'],
  // 574차: 닫힌 입체의 삼각형 수라 1이 될 수 없다(모두 깎여 없으면 0)
  '깎은 모양을 STL로 저장했습니다(삼각형 {0}개 · 부피 {1} {2}³).': ['src/app/export-data.ts', 'each(() => triangles++);'],
  '파일 {0}개 작업': ['src/app/app.ts', "e.files! > 1 ? h('span', { class: 'recent-files' }, `파일 ${fmtInt(e.files!)}개 작업`)"],
  // 조정점 수는 지금 자리를 넣어 센다 — 2 밑은 앞 줄이 「조정점이 없음」으로 가름(nurbs 시험 「기본 L3에 조정점 둘」)
  'G5.2 NURBS: 조정점 {0}개가 계수 L{1}보다 적음 — 조정점을 직선으로 이음': ['src/gcode.ts', "if (!n.bad && cnt < 2) n.bad = '조정점이 없음';"],
};
/** 수와 상관없는 꼴이 이미 있거나 셈 밖: 열쇠 → 까닭 */
const OTHER: Record<string, string> = {
  '{0}번 가공은 모형의 벽에 {1}, 바닥에 {2}을(를) 남깁니다.': '가공의 번호(661차)',
  '{0}번 가공의 층 사이에는 계단으로 살이 남습니다. 표에 없는 데에서 가장 두꺼운 살은 다시 읽어 재니 {1}입니다. 뒤에 「3D 모형의 다듬기」를 더하면 볼이나 코너 R로 마저 깎습니다.': '가공의 번호(661차)',
  '{0}번 가공은 {1}층으로 깎습니다. 모형의 평평한 높이마다 층을 하나씩 더했습니다.': '가공의 번호(661차)',
  '{0}번 가공은 면에 {1}을(를) 남기고, 길은 거기서 {2}까지 떨어질 수 있습니다.': '가공의 번호(662차)',
  '{0}번 가공은 앞의 황삭이 모형에 남긴 살이 어디서나 {1} 안이라고 보고 지었습니다. 황삭이 들어가지 못해 더 두껍게 남은 데가 있으면 공구가 그 살을 한 번에 먹어 부러질 수 있습니다. 앱은 그런 데를 볼 수 없습니다.': '가공의 번호(662차)',
  '{0}번 가공은 살이 {1}보다 두껍게 남은 데를 비웠습니다. 더 가는 공구로 먼저 걷으십시오.': '가공의 번호(662차)',
  '{0}번 가공이 도중에 들어 올렸다가 다시 내려가는 수: {1}': '가공의 번호(662차)',
  '{0}번 가공의 공구는 귀가 둥글어 줄과 줄 사이에 높이 {1}의 골을 남깁니다. 다음 층이 넣은 깊이보다 깊이 먹지 않게 층을 그만큼 얕게 나눴습니다.': '가공의 번호(661차)',
  '{0}번 가공에서 소재의 안으로 처음 들어가는 줄과 벽 사이의 좁은 데에서는 공구의 온 폭을 먹습니다.': '가공의 번호(661차)',
  '{0}번 가공은 넣은 바닥 Z{1}까지 내려갈 자리가 없어 Z{2}까지만 깎습니다.': '가공의 번호(661차)',
  '{0}번 가공은 모형의 둘레를 소재의 바닥까지 걷어 냅니다. 물고 있는 데가 남는지 확인하십시오.': '가공의 번호(661차)',
  '위에서 보아 앞면의 {0}번과 겹칩니다. 두 깊이를 더한 것이 완성 두께보다 얕아야 합니다.': '윤곽의 번호(656차)',
  '{0}번 가공의 골의 지름은 다시 읽어 재니 기준면에서 {1}, 거기서 기준 길이 {2}만큼 내려간 데에서 {3}입니다(식의 것은 {4}). 넓은 쪽이 위입니다.': '가공의 번호(656차)',
  '{0}번 가공의 산의 높이는 기준면에서 {1}, 가장 깊은 산에서 {2}입니다.': '가공의 번호(656차)',
  '{0}번 가공의 나사는 테이퍼 게이지로 몇 바퀴 들어가는지 재십시오. 한 바퀴 덜 들어가면 지름이 {1} 모자란 것입니다. 그만큼 「골의 지름」을 키우거나 「공구의 지름」을 줄여 다시 지으십시오. 더 들어가면 반대로 하십시오.': '가공의 번호(656차)',
  '{0}번 가공의 나사는 게이지로 재십시오. 빡빡하면 그만큼 「공구의 지름」을 줄이거나 「골의 지름」을 키워 다시 지으십시오.': '가공의 번호(656차)',
  '{0}번 가공의 나사가 새지 않는지는 앱이 말하지 않습니다. 밀봉재와 조이는 힘은 규격과 부품의 설명서를 따르십시오.': '가공의 번호(656차)',
  '{0}번 가공의 나사 밀은 공구 가운데의 길이고 G41 · G42가 없습니다. 나선의 반지름은 가장 깊은 데에서 {1}, 기준면에서 {2}입니다. 이송도 그 반지름을 따라 {3}에서 시작해 90도마다 바뀝니다.': '가공의 번호(656차)',
  'NC 파일이 아니라 읽지 않은 파일: 바꾸기 전 {0}개, 바뀐 뒤 {1}개': '수 뒤가 명사가 아님(「1 before the change」·「1 vor der Änderung」 — 583차)',
  '그리지 않거나 어림한 줄이 모두 {0}개입니다.': '수 뒤가 명사가 아님(「Lines …: 1 in total」 — 596차. 한 줄에 경고가 여섯이면 1도 된다)',
  '첫 물림 {0}번과 둘째 물림 {1}번 가공이 깎은 데가 이어져 뚫립니다(첫 물림의 X{2} Y{3}). 도면이 그런지 확인하십시오.': '가공의 번호(654차)',
  '앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 {0}입니다. 첫 물림 {1}번 가공의 바닥에서 완성된 뒷면까지이고, 자리는 첫 물림의 X{2} Y{3}입니다.': '가공의 번호(654차)',
  '앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 {0}입니다. 둘째 물림 {1}번 가공의 바닥에서 첫 물림의 다 깎은 윗면까지이고, 자리는 첫 물림의 X{2} Y{3}입니다.': '가공의 번호(654차)',
  '앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 {0}입니다. 첫 물림 {1}번과 둘째 물림 {2}번 가공 사이의 벽이고, 자리는 첫 물림의 X{3} Y{4}입니다.': '가공의 번호(654차)',
  '앞뒤 사이의 바닥과 벽에서 가장 얇은 살은 {0}입니다. 첫 물림 {1}번과 둘째 물림 {2}번 가공의 바닥 사이이고, 자리는 첫 물림의 X{3} Y{4}입니다.': '가공의 번호(654차)',
  '첫 물림 {0}번 가공이 깎은 데는 뒷면을 걷고 나면 뚫립니다(첫 물림의 X{1} Y{2}). 도면이 그런지 확인하십시오.': '가공의 번호(654차)',
  '{0}번 가공의 공구는 ⌀{1}인데 도면의 지름이 다른 구멍이 있습니다: {2}': '가공의 번호(648차)',
  '{0}번 가공에서 공구가 들어가지 못해 살이 남는 데(두께): {1}': '가공의 번호(648차)',
  '{0}번 가공은 뾰족한 귀나 좁아지는 데에서 넣은 폭보다 넓게 먹습니다(폭): {1}': '가공의 번호(648차)',
  '{0}번 가공은 둘레를 따라 공구의 온 폭을 먹습니다.': '가공의 번호(648차)',
  '{0}번 가공은 층마다 {1}곳에서 따로 내려갑니다.': '가공의 번호(648차 — 수는 늘 둘 이상일 때만(craft-ui.ts d.dives > 1))',
  '{0}번 가공은 붙임살 {1}곳을 두께 {2}(Z{3} ~ Z{4})로 남깁니다. 떼어 낸 자리를 다듬으십시오.': '가공의 번호(648차)',
  '{0}번 가공이 부품을 잘라 낸 뒤에 {1}번 가공이 더 깎습니다. 떨어진 부품은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기거나 붙임살을 두십시오.': '가공의 번호(648차)',
  '{0}번 가공이 부품을 잘라 낸 뒤에 {1}번 가공이 더 깎습니다. 떨어진 부품은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기십시오.': '가공의 번호(648차)',
  '{0}번 가공은 가운데의 조각을 잘라 냅니다. 조각이 날에 걸려 튀지 않게 잡아 두었는지 확인하십시오.': '가공의 번호(648차)',
  '{0}번 가공의 윤곽이 소재 밖으로 {1} 나갑니다. 도면의 원점을 확인하십시오.': '가공의 번호(648차)',
  '{0}번 가공이 남긴 섬을 떼어 낸 뒤에 {1}번 가공이 그 섬에 닿습니다. 떨어진 섬은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기십시오.': '가공의 번호(649차)',
  '{0}번 가공이 가운데의 조각을 잘라 낸 뒤에 {1}번 가공이 그 조각에 닿습니다. 떨어진 조각은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기거나 붙임살을 두십시오.': '가공의 번호(649차)',
  '{0}번 가공이 소재를 갈라 조각을 떼어 낸 뒤에 {1}번 가공이 더 깎습니다. 어느 쪽이 떨어지는지 앱은 모릅니다. 떨어진 조각은 날에 걸려 튈 수 있습니다. 그 가공을 뒤로 옮기십시오.': '가공의 번호(649차)',
  '{0}번 가공에서 모따기의 폭에 견줘 벽이 얇아 윗면이 남지 않고 낮아지는 데가 있습니다(벽의 두께): {1}': '가공의 번호(649차)',
  '{0}번 가공은 남긴 섬을 소재에서 떼어 냅니다. 섬을 따로 잡아 두었는지 확인하십시오.': '가공의 번호(649차)',
  '{0}번 가공은 선을 따라 소재를 끝까지 가릅니다. 떨어지는 조각을 잡아 두었는지 확인하십시오.': '가공의 번호(649차)',
  '{0}번 가공은 선을 따라 공구의 온 폭을 먹습니다.': '가공의 번호(649차)',
  '{0}번 가공은 모따기를 {1}층으로 나눠 깎습니다. 층마다 날에 수직으로 먹는 두께(다시 읽어 잰 것): {2}': '가공의 번호(651차 — 층은 늘 둘 이상일 때만(craft-ui.ts c.layers > 1))',
  '{0}번 가공의 홈은 선의 끝에서 공구의 반지름까지 {1} 더 나갑니다.': '가공의 번호(649차)',
  '{0}번 가공의 홈은 선의 끝에서 공구의 반지름까지 {1} 못 미쳐 멈춥니다.': '가공의 번호(649차)',
  '{0}번 가공의 홈과 홈 사이나 소재의 옆에 얇게 남는 살(두께): {1}': '가공의 번호(649차)',
  '{0}번 가공의 모따기는 Z{1}의 윗면에서 폭 {2}, 깊이 {3}입니다. 공구의 끝은 Z{4}까지 내려갑니다.': '가공의 번호(649차)',
  '{0}번 가공의 모따기가 좁아지거나 끊기는 안쪽 귀와 좁은 목(모자란 폭): {1}': '가공의 번호(649차)',
  '{0}번 가공은 공구가 다니는 데가 Z{1}까지 비어 있고, 안쪽 귀가 지름 {2}의 공구로 깎여 있다고 보고 지었습니다. 살이 남아 있으면 공구의 끝이 박힙니다.': '가공의 번호(649차)',
  '{0}번 가공의 나사 밀은 공구 가운데의 길이고 G41 · G42가 없습니다. 나선의 반지름은 {1}, 공구 가운데의 이송은 {2}, 들어가고 나올 때는 {3}입니다.': '가공의 번호(655차)',
  '{0}번 가공에서 공구의 끝은 Z{1}까지 갑니다. 산은 깊이 {2}까지 모든 각에서 온전합니다.': '가공의 번호(655차)',
  '{0}번 가공은 {1}번에 나눠 깎습니다(골의 지름): {2}': '가공의 번호(655차 — 횟수는 늘 둘 이상일 때만(craft-thread-ui.ts m.passes.length > 1))',
  '{0}번 가공은 산 {1}개를 함께 내며 {2}씩 건너뛰어 {3}번 되풀이합니다.': '가공의 번호(655차 — 산과 되풀이는 늘 둘 이상일 때만(craft-thread-ui.ts t.rows > 1 && m.blocks > 1))',
  '{0}번 가공에서 날은 나선을 따라 기울지 않으므로 골의 옆면을 한쪽에서 {1} 더 팝니다. 유효지름({2})이 {3}쯤 커진 것과 같습니다. 가는 나사 밀일수록 작아집니다.': '가공의 번호(655차)',
  '{0}번 가공에서 날은 나선을 따라 기울지 않으므로 골의 옆면을 한쪽에서 {1} 더 팝니다. 유효지름({2})이 {3}쯤 작아진 것과 같습니다.': '가공의 번호(655차)',
  '{0}번 가공의 나사는 게이지로 재십시오. 빡빡하면 그만큼 「공구의 지름」을 줄이거나 「골의 지름」을 키워 다시 지으십시오. 앱은 나사의 등급에 맞는지 말하지 않습니다.': '가공의 번호(655차)',
  '{0}번 가공의 나사는 게이지로 재십시오. 빡빡하면 그만큼 「공구의 지름」이나 「골의 지름」을 줄여 다시 지으십시오. 앱은 나사의 등급에 맞는지 말하지 않습니다.': '가공의 번호(655차)',
  '{0}번째 줄에서 부품을 잘라 떨굽니다.': '줄의 번호(655차)',
  '{0}번째 글자가 글꼴에 없습니다.': '몇 번째 글자인가(657차)',
  '{0}번 가공이 새긴 글자를 나중에 깎습니다(X{1} Y{2}에서 Z{3}까지). 새기는 가공을 그 뒤로 옮기십시오.': '가공의 번호(657차)',
  '{0}번 가공의 T홈 커터는 트인 끝의 밖이나 넓은 구멍에서만 오르내립니다. 중간에 멈췄으면 그 자리에서 들어 올리지 마십시오. 머리가 살에 걸립니다. 왔던 길로 되돌아 나온 뒤 올리십시오.': '가공의 번호(658차)',
  '{0}번 가공의 더브테일 커터는 트인 끝의 밖이나 넓은 구멍에서만 오르내립니다. 중간에 멈췄으면 그 자리에서 들어 올리지 마십시오. 커터가 옆면에 걸립니다. 왔던 길로 되돌아 나온 뒤 올리십시오.': '가공의 번호(660차)',
  '{0}번 가공의 커터는 가운데를 지날 때 한쪽에서 {1}까지 먹습니다. 더브테일 커터의 끝은 약합니다. 많으면 곧은 홈을 넓히십시오.': '가공의 번호와 길이(660차)',
  '{0}번 가공의 커터는 뾰족한 귀의 지름을 {1}(으)로 셈했습니다(재어 본 지름 {2}, 끝의 둥근 반지름 {3}). 바닥의 두 귀에는 그 둥근 살이 남습니다.': '가공의 번호와 지름(660차)',
  '{0}번 가공은 기준에서는 바닥을 {1} 남겼는데 이 규격에서는 뚫습니다.': '가공의 번호와 길이(660차)',
  '{0}번 가공은 기준에서는 바닥을 뚫었는데 이 규격에서는 {1} 남습니다. 깊이나 소재의 두께를 함께 바꾸십시오.': '가공의 번호와 길이(660차)',
  '{0}번 가공이 바닥 아래로 내려가는 깊이가 기준({1})과 다릅니다: {2}': '가공의 번호와 길이(660차)',
  '{0}번 가공의 포켓은 기준에서는 소재 안이었는데 이 규격에서는 소재의 옆으로 {1} 나갑니다.': '가공의 번호와 길이(660차)',
  '{0}번째 열 빼기': '몇째 열인가(660차)',
  '{0}번째 규격 빼기': '몇째 규격인가(660차)',
  '{0}번 가공의 칩은 목의 홈으로만 나갑니다. 커터를 넣기 전에 목의 홈에 쌓인 칩을 비우십시오.': '가공의 번호(658차)',
  '{0}번 가공은 머리의 높이를 {1}번에 나눠 아래부터 깎습니다.': '가공의 번호(658차 — 나눈 수는 「passes: 2」처럼 이름 뒤에 적음)',
  '{0}번 가공은 공구의 폭({1}) 그대로 한 번에 깎습니다. 한 벽은 하향, 한 벽은 상향이라 두 벽이 다르게 나오고, 공구가 흔들리는 만큼 넓어집니다.': '가공의 번호(658차)',
  '{0}번 가공은 두 벽을 모두 하향으로 깎습니다. 깎는 폭은 {1}, 지은 글을 다시 읽어 잰 폭은 {2} ~ {3}입니다.': '가공의 번호(658차)',
  '{0}번 가공의 폭은 넣은 공구의 지름에서 나온 것입니다. 공구가 휘거나 흔들리면 달라집니다. 첫 홈을 재어 보고, 깎는 폭보다 좁으면 그만큼 「지름(재어 본 것)」을 줄이고 넓으면 늘려 다시 지으십시오.': '가공의 번호(658차)',
  '홈과 홈 사이에 남는 가장 얇은 살은 {0}입니다({1}번 가공과 {2}번 가공).': '가공의 번호(658차)',
  '{0}번 가공의 홈과 {1}번 가공의 홈이 나란히 붙어 그 사이에 살이 남지 않습니다.': '가공의 번호(658차)',
  '{0}번 가공은 두 벽을 모두 상향으로 깎습니다. 깎는 폭은 {1}, 지은 글을 다시 읽어 잰 폭은 {2} ~ {3}입니다.': '가공의 번호(658차)',
  '{0}번 가공은 글자 {1}개를 {2}번 내려가 새깁니다. 이어진 글자 사이는 새길 면에서 {3} 위로 건너갑니다. 그 사이에 클램프가 없어야 합니다.': '가공의 번호(657차 — 글자와 내려가는 수는 「characters engraved: 4」처럼 이름 뒤에 적음)',
  '{0}번 가공의 글자 밑에는 소재의 바닥까지 살이 {1} 남습니다.': '가공의 번호(657차)',
  '{0}번 가공은 글자 {1}개를 {2}번 내려가 새깁니다. 새길 면보다 높은 살이 있어 글자 사이도 안전 높이로 건너갑니다.': '가공의 번호(657차 — 글자와 내려가는 수는 이름 뒤에 적음)',
  '{0}번 가공의 번호는 프로그램에 적힌 {1}에서 {2}까지입니다. 이 프로그램을 다시 돌리면 같은 번호가 또 새겨집니다.': '가공의 번호(657차)',
  '{0}번 가공은 부품을 소재에서 잘라 냅니다. 부품을 따로 잡아 두었는지 확인하십시오.': '가공의 번호(646차)',
  '{0}번 가공은 소재의 바닥보다 {1} 아래로 내려갑니다. 밑에 버릴 판이나 빈 자리가 있는지 확인하십시오.': '가공의 번호(「Operation 1 goes …」 — 수가 아님, 646차)',
  '앞 {0}개 · 뒤 {1}개': '수 뒤가 명사가 아님(「1 before · 1 after」·「1 davor · 1 danach」 — 596차 나눈 이동)',
  '해석 경고 {0}개': '「Warning(s)」 꼴(en) — 수와 상관없음',
  '해석 경고 {0}개 — 패널의 "정보" 탭에서 볼 수 있습니다.': '「Warning(s)」 꼴(en) — 수와 상관없음',
  '선분 {0} · 그리기 {1}회 · 삼각형 {2} · CPU {3} ms · {4}×{5}@{6}{7}{8} {9} {10} {11} {12}': '코어 성능 띠 글(앱 src에 없음 — 셈 밖)',
  '{0} · 깊이 {1} · {2}개': '단위 줄임 pcs·Stück(수와 상관없음) — 지금 앱은 가공 표 조각을 따로 옮김(panel-info.ts 「{0}개」)',
  '{0} · 깊이 {1} · {2}개 · {3}': '단위 줄임 pcs·Stück(수와 상관없음) — 지금 앱은 가공 표 조각을 따로 옮김(panel-info.ts 「{0}개」)',
  'CNC 가공 프로그램의 G코드·M코드를 제어기별(ISO·Fanuc 계열, Heidenhain, Siemens)·갈래별로 정리했습니다. 무료 웹 NC 뷰어 OpenCAD가 읽는 코드 {0}개를 코드·이름·하는 일로 찾을 수 있고, 「재생」을 누르면 짧은 예제 프로그램을 브라우저 NC 뷰어에서 열어 공구 경로를 재생합니다. 설치나 회원가입은 필요 없습니다.':
    'G코드 사전 쪽 소개 — 빌드가 넣는 실린 코드 수(늘 150 넘음 — tests/dictionary/data.test.ts가 지킴, 앱 src 조건 없음)',
};
/** 수가 1(·0)이 될 수 있는 자리 — 넣어 볼 행: 열쇠·채움(N = 수)·가장 작은 수·[파일, 조건 조각(그 수가 보이는 길)] */
interface Row {
  key: string;
  fill: readonly string[];
  min: 0 | 1;
  guard: readonly [string, string];
}
const NONE = '좌표가 수가 아니거나 너무 커서';
const COUNT_ONE: readonly Row[] = [
  { key: '{0}: 가공 순서(order)가 문서 순서와 다른 요소 {1}개 — 문서 순서대로 그림', fill: ['PGI', 'N'], min: 1, guard: ['src/wangs.ts', 'if (late > 0) w.add(`PGI: 가공 순서(order)가 문서 순서와 다른 요소 ${late}개'] },
  { key: '{0}: 꼭짓점이 {1}개뿐이라 경로를 그리지 못함', fill: ['PGI', 'N'], min: 0, guard: ['src/wangs.ts', 'if (vertices.length < 2) throw new Problem(`${f.label}: 꼭짓점이 ${vertices.length}개뿐이라'] },
  { key: 'CYCL DEF 14: 윤곽 LBL {0}의 RND·CHF {1}개는 값이 앞뒤 요소보다 커서 모서리 그대로 그림', fill: ['7', 'N'], min: 1, guard: ['src/heidenhain.ts', 'if (done.failed) this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}의 RND·CHF ${done.failed}개는'] },
  { key: 'CYCL DEF {0}: 윤곽 경계 가운데 잇지 못한 조각 {1}개는 빼고 그림', fill: ['22', 'N'], min: 1, guard: ['src/heidenhain.ts', 'if (R.open) this.w.add(`${C}: 윤곽 경계 가운데 잇지 못한 조각 ${R.open}개는'] },
  { key: 'CYCL DEF {0}: 옆 간격 고리 셈이 한도를 넘어 바깥 고리 {1}겹까지만 그림', fill: ['22', 'N'], min: 1, guard: ['src/heidenhain.ts', "else if (L.capped === 'work') this.guardStop(`${C}: 옆 간격 고리 셈이 한도를 넘어 바깥 고리 ${L.levels.length}겹까지만"] },
  { key: 'CYCL DEF {0}: 옆 간격 고리를 잇지 못해 바깥 고리 {1}겹까지만 그림', fill: ['22', 'N'], min: 1, guard: ['src/heidenhain.ts', "else if (L.capped === 'open') this.w.add(`${C}: 옆 간격 고리를 잇지 못해 바깥 고리 ${L.levels.length}겹까지만"] },
  { key: '반경 보정({0}) 구간 {1}곳의 공구 중심 경로를 묶음 "보정 경로"(분홍 실선)로 그립니다. 프로그램 경로는 그대로입니다.', fill: ['G41/G42', 'N'], min: 0, guard: ['src/app/panel-info.ts', 'if (f.compRunCount > 0 || d.ncOptions.comp) {'] },
  { key: '선반 공구 끝 R 보정(G41/G42) 구간 {0}곳의 경로를 묶음 "보정 경로"(분홍 실선)로 그립니다. 공구 방향(1~8)이 있으면 가상 공구 끝, 없거나 9면 노즈 반지름 중심 경로입니다. 프로그램 경로는 그대로입니다.', fill: ['N'], min: 0, guard: ['src/app/panel-info.ts', 'if (f.compRunCount > 0 || d.ncOptions.comp) {'] },
  ...[
    `공구 경로 선분 {0}개는 ${NONE} 그리지 않았습니다.`,
    `점 {0}개는 ${NONE} 그리지 않았습니다.`,
    `면 꼭짓점 {0}개는 ${NONE} 그 꼭짓점이 든 면을 그리지 않았습니다.`,
    `윤곽선 {0}개는 ${NONE} 그리지 않았습니다.`,
    '없는 꼭짓점을 가리키는 삼각형 {0}개를 그리지 않았습니다.',
    '배열 길이가 맞지 않아 남는 값 {0}개를 쓰지 않았습니다.',
    '선분·점 번호가 {0}개 모자라 뒤쪽은 배열 안 번호로 고릅니다.',
  ].map((key): Row => ({ key, fill: ['N'], min: 1, guard: ['src/app/panel-info.ts', "return t.replace('{0}', fmtInt(i.count));"] })),
  { key: '파일 {0}개를 한 작업으로 읽었습니다 — 주 프로그램 {1} · 잇지 않은 파일 {2}개', fill: ['N', 'a.nc', 'N'], min: 1, guard: ['src/app/notices.ts', 'if (job && (job.files.length > 1 || job.skipped.length) &&'] },
  // 520차: 긴 목록의 「… n개 더 보기」(해석 경고·3D 보기 경고·보정 구간·급속·시뮬레이션하지 않은 가공 — 「그 밖 {0}곳은 목록에 넣지 않았습니다」·「그 밖 {0}개는 가공 탭에서」를 대신함)
  { key: '… {0}개 더 보기', fill: ['N'], min: 1, guard: ['src/app/doc-late.ts', 'if (at >= total) return [list, null];'] },
  { key: '해석 경고에 이미 있는 줄 {0}곳은 뺐습니다.', fill: ['N'], min: 1, guard: ['src/app/sim.ts', "skipped ? h('p', { class: 'hint' }, `해석 경고에 이미 있는 줄 ${fmtInt(skipped)}곳은"] },
  { key: '꺼진 가공 {0}개는 깎지 않습니다.', fill: ['N'], min: 1, guard: ['src/app/sim.ts', "if (src.disabled) sec.append(h('p', { class: 'hint' }, `꺼진 가공 ${fmtInt(src.disabled)}개는"] },
  { key: '가공 {0} / {1}개까지 깎았습니다', fill: ['N', 'N'], min: 1, guard: ['src/app/sim.ts', 'return this.on && !!this.panel && !this.block && this.opSteps().length > 0;'] },
  { key: '가공 {0} / {1}개까지 깎았습니다 · {2}초', fill: ['N', 'N', '0.5'], min: 1, guard: ['src/app/sim.ts', 'return this.on && !!this.panel && !this.block && this.opSteps().length > 0;'] },
];
/** 넣어 본 글에서 「1 + 명사」·「the/die 1」(수와 상관없는 단위·of·von·in all·is·ist·more 뒤는 넘김) */
const BAD: Record<'en' | 'de', readonly RegExp[]> = {
  en: [/(?<![\d.,])1 (?!s\b|ms\b|min\b|of\b|in all\b|is\b|more\b|×)[A-Za-z]/, /(?:^|\s)(?:the|other|only) [01]\b/i],
  de: [/(?<![\d.,])1 (?!s\b|ms\b|min\b|von\b|ist\b|×)[A-Za-zÄÖÜäöü]/, /(?:^|\s)(?:die|der|den|nur|übrigen) [01]\b/i],
};

describe('333차 (A) 수에 따른 말 꼴', () => {
  it('(가) 원문 열쇠: 자리 바로 뒤 받침 조사는 이름 자리 13뿐 — 수 자리는 두 꼴(은(는)·이(가)·을(를)·와(과)), 네 사전 열쇠가 같다', () => {
    const got = KEYS.filter((k) => KO_JOSA.test(k)).sort();
    const want = Object.keys(NAME_KEYS).sort();
    const bad = [
      ...got.filter((k) => !want.includes(k)).map((k) => `수 자리일 수 있는 받침 조사(두 꼴 아님): ${k}`),
      ...want.filter((k) => !got.includes(k)).map((k) => `표의 이름 자리가 사전에 없음: ${k}`),
    ];
    for (const l of LANGS) if (Object.keys(DICT[l]).sort().join('\n') !== [...KEYS].sort().join('\n')) bad.push(`${l} 사전 열쇠가 en과 다름`);
    expect(bad, `받침 조사 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(가) 수 자리 24 열쇠: 0·1·2·3·5·10·2.5·-1을 넣어도 받침 어긋남 0, 다섯 언어 모두 같은 열쇠로 옮김(어긴 것 전체)', () => {
    const bad: string[] = [];
    const VALUES = ['0', '1', '2', '3', '5', '10', '2.5', '-1'];
    for (const key of NUMERIC_KO) {
      const miss = LANGS.filter((l) => !(key in DICT[l]));
      if (miss.length) bad.push(`열쇠 없음(${miss.join('·')}): ${key}`);
      const ko = VALUES.filter((v) => NUM_JOSA.test(fillKey(key, () => v)));
      if (ko.length) bad.push(`ko 받침 어긋남 ${ko.join('·')}: ${key}`);
      for (const l of LANGS) {
        const off = VALUES.filter((v) => translate(fillKey(key, () => v), l) !== fillKey(DICT[l][key] ?? '(없음)', () => v));
        if (off.length) bad.push(`${l} 옮김 다름 ${off.join('·')}: ${key}`);
      }
    }
    expect(bad, `수 자리 열쇠 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(가) src: 템플릿 자리 바로 뒤 받침 조사는 이름 자리 15곳뿐, 수 자리 열쇠 24는 src 글과 글자까지 같다(어긴 것 전체)', () => {
    const got = new Map<string, number>();
    for (const [p, t] of SRC) for (const m of t.matchAll(SITE)) got.set(`${p} ${m[0]}`, (got.get(`${p} ${m[0]}`) ?? 0) + 1);
    const want = new Map<string, number>(NAME_SITES.map(([f, s, n]) => [`${f} ${s}`, n]));
    const bad = [...new Set([...got.keys(), ...want.keys()])]
      .sort()
      .filter((k) => got.get(k) !== want.get(k))
      .map((k) => `${k}: ${got.get(k) ?? 0}곳(표 ${want.get(k) ?? 0})`);
    const all = [...SRC.values()].join('\n');
    for (const key of NUMERIC_KO)
      for (const m of key.matchAll(/\{\d+\}(은\(는\)|이\(가\)|을\(를\)|와\(과\))/g)) {
        const before = key.slice(0, m.index).replace(/^[\s\S]*\}/, '');
        const prefix = before.includes(': ') ? before.slice(before.lastIndexOf(': ') + 2) : before;
        const rest = key.slice(m.index! + m[0].length).split('{')[0]!.split(' — ')[0]!;
        if (!new RegExp(`${esc(prefix)}\\$\\{[^}]*\\}${esc(m[1]! + rest)}`).test(all)) bad.push(`src 글 없음: 「${prefix}\${…}${m[1]}${rest}」 (${key})`);
      }
    if (all.includes('Intl.PluralRules')) bad.push('src에 Intl.PluralRules — 단·복수 열쇠를 나누면 이 표(MIN2·COUNT_ONE)를 함께 고친다');
    expect(bad, `src 자리 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(나) 사전: 수가 1이 될 수 있는 자리 뒤 영어·독일어 명사 0 — 남는 것은 한도 값·늘 2 이상(src 조건)·수와 상관없는 꼴·셈 밖뿐(어긴 것 전체)', () => {
    const bad: string[] = [];
    let limits = 0;
    for (const key of KEYS)
      for (const m of key.matchAll(COUNTER)) {
        const n = m[1]!;
        for (const l of ['en', 'de'] as const) {
          if (!NOUNY[l](n).test(DICT[l][key] ?? '')) continue;
          if (isLimit(key, n)) limits++;
          else if (!(key in MIN2) && !(key in OTHER)) bad.push(`${l} {${n}}: ${key} → 「${DICT[l][key]}」`);
        }
      }
    for (const [key, [f, frag]] of Object.entries(MIN2)) {
      if (!(key in DICT.en)) bad.push(`MIN2 표 열쇠가 사전에 없음: ${key}`);
      if (!SRC.get(f)?.includes(frag)) bad.push(`MIN2 ${key}: 조건 자리 ${f} 「${frag}」 없음(코드 길이 바뀜 — 1·0 판정 다시)`);
    }
    for (const key of Object.keys(OTHER)) if (!(key in DICT.en)) bad.push(`OTHER 표 열쇠가 사전에 없음: ${key}`);
    if ([...SRC.values()].some((t) => t.includes('회 · 삼각형'))) bad.push('「선분 … 그리기 {1}회」가 앱 src에 생김 — 코어 글 셈 밖 판정 다시');
    expect(limits, '한도 값 자리(en·de 합 — 상수·한도 이상)').toBeGreaterThan(30);
    expect(bad, `수 + 명사 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(나)(다) 수 1(·0)을 넣어 봄 — 영어·독일어에 「1 + 명사」·「the/die 1」 0, 다섯 언어 모두 옮겨짐(행 표 + formatMs)', () => {
    const bad: string[] = [];
    const check = (ko: string, tag: string): void => {
      for (const l of LANGS) {
        const out = translate(ko, l);
        if (HANGUL.test(out)) bad.push(`${tag} ${l}: 옮기지 못함 「${out}」`);
        if ((l === 'en' || l === 'de') && BAD[l].some((re) => re.test(out))) bad.push(`${tag} ${l}: 「${out}」`);
      }
    };
    for (const r of COUNT_ONE) {
      const [f, frag] = r.guard;
      if (!SRC.get(f)?.includes(frag)) bad.push(`${r.key}: 조건 자리 ${f} 「${frag}」 없음(코드 길이 바뀜 — 1·0 판정 다시)`);
      if (!(r.key in DICT.en)) bad.push(`행 열쇠가 사전에 없음: ${r.key}`);
      for (const n of r.min === 0 ? [0, 1] : [1]) check(fillKey(r.key, (i) => (r.fill[i] === 'N' ? String(n) : r.fill[i]!)), `${n}`);
    }
    // 시간 글(순수 함수 — 정보 탭·상태 줄의 「읽기 …」 doc.ts)
    if (!SRC.get('src/app/doc.ts')?.includes('parts.push(`읽기 ${formatMs(d.ms)}`);')) bad.push('doc.ts 「읽기 ${formatMs(d.ms)}」 자리 없음');
    const times = [1000, 1040, 61_000, 121_000].map(formatMs);
    expect(times, 'formatMs 글(1초·1분 1초 꼴)').toEqual(['1초', '1초', '1분 1초', '2분 1초']);
    for (const t of times) {
      check(t, `formatMs ${t}`);
      check(`읽기 ${t}`, `읽기 ${t}`);
    }
    expect(COUNT_ONE.length, '넣어 본 행').toBe(21);
    expect(bad, `수 1·0을 넣어 본 글 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
