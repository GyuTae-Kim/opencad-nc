/**
 * Siemens Sinumerik(840D sl·828D 꼴) 프로그램 해석기.
 *
 * 이동·원호·좌표 변환·반경 보정·기계 좌표 규칙은 gcode.ts의 Runner를 그대로 쓰고, 블록 읽기·식·흐름·사이클·프레임만 Siemens 꼴로 읽는다.
 *
 * 지원: `;` 주석, N 번호·표지(LABEL:), 주소 = 식(X=R1*2), 축별 AC(…)/IC(…), 원호 CR=(음수 = 180도 넘음)·I/J/K(I=AC(…) 절대 중심)·
 * AR=(여는 각)·CIP(중간점 I1/J1/K1)·TURN=(나선 바퀴), 극좌표 G110/G111/G112 + AP=·RP=, 공구 T="이름"·T번호·D·M6,
 * R 매개변수(R1·R[식])·DEF REAL/INT/BOOL 변수·PROC 매개변수, 식(+ - * / DIV MOD, 비교, AND/OR/NOT, SIN·COS·TAN·ASIN·ACOS·ATAN2·SQRT·
 * POT·ABS·TRUNC·ROUND·ROUNDUP·MIN·MAX·LN·EXP), 흐름(IF … GOTOF/GOTOB/GOTO/GOTOC, IF/ELSE/ENDIF, WHILE/ENDWHILE, FOR/ENDFOR,
 * REPEAT/UNTIL, LOOP/ENDLOOP, REPEAT 표지 [표지] P=n), 부프로그램(L123 P3, 이름, 이름(인수), CALL "이름", MCALL 이름 — 같은 글의
 * PROC·%_N_이름_SPF 머리나 함께 연 파일), RET·M17, 드릴 사이클 CYCLE81~89·CYCLE840(모달 MCALL 포함)과 HOLES1·HOLES2 점 패턴,
 * 프레임 TRANS·ATRANS·ROT·AROT(RPL·X·Y·Z)·SCALE·ASCALE·MIRROR·AMIRROR·G58·G59, 작업 좌표계 G54~G57·G505~G599,
 * 기계 좌표 쪽 이동 SUPA·G53·G153·G74·G75(위치를 모르면 안전 높이 규칙), 단위 G70/G71/G700/G710, G4 F(초)·S(회전).
 * CT(접선 원호, 모달)는 앞 요소에 접하는 원호로, RND·RNDM·CHF·CHR은 앞뒤가 직선인 모서리를 다듬는다(원호와 만나면 그대로, 경고).
 * 포켓 사이클 POCKET3(사각)·POCKET4(원)는 층마다 중심에서 바깥으로 고리 경로(38차 — pocket 참고)와 사이클 설정 _ZSD[1]·[2]·[9] 대입,
 * POCKET1(사각)·POCKET2(원)도 같은 길로 황삭·MIDF 층 윤곽 정삭(41차). 사이클 깊이 DP·DPR은 cycleDepth(DPR이 앞섬, 41차),
 * 후퇴 면·기준면이 맞지 않는 사이클(알람 61101)은 그리지 않음(planeAlarm, 43차). 후퇴 면이 기준면 아래인 드릴 사이클(위로 뚫음)은
 * 그 이동을 급속 안전 검사에서 뺀다(markFromBelow — emitter.ts, 43차).
 * 홈 사이클 LONGHOLE(원 위 긴 구멍)·SLOT1(원 위 홈)·SLOT2(원주 홈)는 층마다 왕복·홈 둘레 고리(40차 — slot 참고).
 * 선반 윤곽 거친 깎기 CYCLE95는 윤곽 부프로그램(이름·표지 구간)을 읽어 구간마다 층·언더컷·다듬질(44차 — cycle95 참고),
 * 평면 밀링 CYCLE71은 층마다 한 방향·오가는 길(44차 — cycle71 참고). DEF STRING 변수는 CYCLE95 윤곽 이름에만 읽는다.
 * 선반 모드의 지름·반지름 지정(45차 — Fundamentals 설명서 8.3.6~8.3.7절): DIAMON·DIAM90·DIAMOF·DIAMCYCOF와 X·I의 DAC·DIC·RAC·RIC(setDiam·xs·cMul 참고).
 * 나사 깎기 CYCLE97은 깊이를 나눈 패스마다 시작 자리 → 깊이 → 나사 이송 → 물러남(45차 — cycle97 참고).
 * 나사 잇기 CYCLE98은 네 점 사슬(마디마다 피치)을 CYCLE97과 같은 패스로 따라 깎음(375차 — cycle98 참고).
 * 윤곽 밀링 CYCLE72는 CYCLE95와 같은 윤곽 찾기로 층마다 접근 → 윤곽 → 물러남을 그리고, 반경 보정은 사이클이 낸 G41·G42·G40 블록으로 보정 구간에 적는다(46차 — cycle72 참고).
 * 기둥 밀링 CYCLE76(사각)·CYCLE77(원)은 층마다 반원 접근 → 기둥 둘레 한 바퀴 → 반원 물러남(356차 — spigot 참고).
 * 나사 밀링 CYCLE90은 사분원으로 들어가 나선 → 사분원으로 나옴(358차 — thread90 참고).
 * 선반 자르기 CYCLE92는 선반 모드에서만 — 줄인 이송 깊이까지, 이어 줄인 이송·회전수로 끝 깊이까지(567차 — cutOff92 참고).
 * 선반 홈 깎기 CYCLE93은 자리마다 축과 나란한 절입(칩 끊기) → 옆면 → 두 가장자리에서 가운데로 다듬질(359차 — groove93 참고).
 * 선반 언더컷 CYCLE94(DIN 509 E·F)는 시작점 → 언더컷 윤곽 → 시작점(360차 — undercut94 참고).
 * 나사 언더컷 CYCLE96(DIN 76)은 꼴 A(바깥나사·보통 꼴)·C(안나사·보통 꼴)를 CYCLE94와 같은 길로(495·496차 — undercut96 참고), 짧은 꼴 B·D는 알림만.
 * 기울인 평면 CYCLE800의 축별 각·입체 각(G17)은 기준점 이동 → 회전 → 원점 이동을 프로그램 프레임 바깥 스윙 프레임으로, CYCLE800()은 지움(361차 — cycle800 참고).
 * 그리지 않는 것(경고): CYCLE800의 투영 각·회전축 직접·공구 세우기, 그 밖의 밀링·선반 사이클(CYCLE950 등), 시스템 변수($… — 이동만 적은 설정 원점 $P_UIFR는 556차부터 읽음), 배열 변수, 축별 지름 지정(DIAMONA 등).
 */
import { applyAffine, rotAxis, translateAffine } from './affine';
import { maxOf, minOf, pushAll } from './arrays';
import type { NcEnd } from './emitter';
import { EXPR_DEPTH_MAX, EXPR_TOO_DEEP, ExprError } from './expr';
import { Block, Runner, THREAD_PASS_MAX, WCS_OFF, ZERO3, affine, composeAffine, diagAbout, registerDialectParser, rotAbout, type Affine, type GcodeOptions } from './gcode';
import { G7X_MAX_LEVELS, cycle95Rough, g7xCorners, g7xLine, g7xOffset, g7xPolyline, g7xSide, polyMonotonic, type G7xCorner, type G7xEl } from './lathe-g7x';
import { FLAG_CYCLE, JOB_FILE_MARK, jobMarkName, MOVE_ARC, MOVE_FEED, MOVE_RAPID, PLANE_AXES, type NcProgram } from './model';
import { CODE_M, CODE_T, ENDLESS, BAD_BLOCK, STEP_BACK, STEP_CALL, STEP_CTRL, STEP_CYCLE, STEP_INC, STEP_LOOP, STEP_SET, SYSTEM, TURN_DWELL, TURN_THREAD } from './steps';
import { sourceLine, type NcSource } from './text';

const DEG = Math.PI / 180;
const LET = (c: string): number => c.charCodeAt(0) - 65;
const AX = ['X', 'Y', 'Z'];
const CENTER = ['I', 'J', 'K'];

/**
 * 무시해도 되는 낱말(가공 모양에 영향 없는 모드·제어).
 * 스플라인 보간 BSPLINE·ASPLINE·CSPLINE은 모양을 바꾸므로 여기 두지 않는다 — 읽지 못해 뒤 점을 앞 이동 꼴의 직선으로 잇되
 * 「Siemens 낱말 '…'은(는) 무시함」으로 알린다(412차 — 전에는 말없이 버려 꺾은선·빨리 감기로 그림)
 */
const IGNORE_WORDS = new Set([
  'SOFT', 'BRISK', 'DRIVE', 'CFC', 'CFTCP', 'CFIN', 'FFWON', 'FFWOF', 'COMPON', 'COMPOF', 'COMPCURV', 'COMPCAD', 'UPATH', 'SPATH',
  'BTAN', 'POLY', 'G642', 'TRAORI', 'TRAFOOF', 'ORIWKS', 'ORIMKS', 'ORIAXES', 'ORIVECT', 'ORIEULER', 'ORIRPY', 'CUT2D', 'CUT3DC',
  'CUT2DF', 'CDON', 'CDOF', 'CDOF2', 'DISKUL', 'DISKUM', 'DITS', 'DITE', 'STOPRE', 'SPCON', 'SPCOF', 'SETMS', 'ACN', 'ACP', 'DC', 'FGROUP',
  'FNORM', 'FLIN', 'FCUB', 'OFFN', 'KONT', 'KONTC', 'KONTT', 'NORM', 'DIAMOF', 'DIAMON', 'DIAM90', 'DIAMCYCOF', 'PTP', 'CP', 'TCARR', 'TCOABS',
  'TCOFR', 'PAROT', 'PAROTOF', 'TOROT', 'TOROTOF', 'TOFRAME', 'TOROTZ', 'WALIMON', 'WALIMOF', 'SBLOF', 'SBLON', 'DISPLOF', 'DISPLON',
  'SUPD', 'ORIC', 'ORID', 'ORIS', 'FENDNORM', 'CTOL', 'OTOL', 'ATOL', 'SPOF', 'SPON', 'GWPSON', 'GWPSOF', 'DRFOF', 'SETPIECE',
]);
/** 무시하는 주소(값을 읽고 버린다) */
const IGNORE_ADDR = new Set(['SPOS', 'SPOSA', 'OFFN', 'ACC', 'FA', 'FL', 'SF', 'H', 'E', 'Q', 'U', 'V', 'W', 'O', 'SPI', 'OVR', 'SCC', 'CTOL', 'OTOL', 'ATOL', 'ADIS', 'ADISPOS', 'FFWON', 'FFWOF', 'DITS', 'DITE', 'DISCL', 'DISR', 'DISRP', 'FAD', 'PM', 'PR', 'LF', 'DIAMCYCOF']);
/** 631차: 펼치기가 이동으로 풀어 적을 수 있는 선반 사이클(길을 steps.ts에 적는다)과, 그대로 두는 것 */
const SIE_TURNS: ReadonlySet<string> = new Set(['CYCLE92', 'CYCLE93', 'CYCLE94', 'CYCLE95', 'CYCLE96', 'CYCLE97', 'CYCLE98']);
/** 642차: CYCLE832가 받는 가공 갈래의 이름(CYCLE832(0.01,_FINISH,1)). 정밀도만 고르고 길은 그대로인데, 모르는 변수로 보고 그 블록을 읽지 못한 것으로 쳐 합치기와 다시 시작까지 막았다 */
const MODE_NAMES: ReadonlyMap<string, number> = new Map(['_OFF', '_FINISH', '_SEMIFIN', '_ROUGH', '_ORI_FINISH', '_ORI_SEMIFIN', '_ORI_ROUGH'].map((n, i) => [n, i]));
/** CYCLE95 윤곽 안에서 읽지 않는 블록(흐름·호출·프레임 — 윤곽 모양을 바꿀 수 있어 그리지 않음) */
const CONTOUR_SKIP = new Set(['IF', 'ELSE', 'ENDIF', 'WHILE', 'ENDWHILE', 'FOR', 'ENDFOR', 'REPEAT', 'REPEATB', 'UNTIL', 'LOOP', 'ENDLOOP', 'GOTOF', 'GOTOB', 'GOTO', 'GOTOC', 'CALL', 'PCALL', 'MCALL', 'TRANS', 'ATRANS', 'ROT', 'AROT', 'SCALE', 'ASCALE', 'MIRROR', 'AMIRROR', 'ROTS', 'AROTS', 'CROTS']);
/** 블록 머리: 건너뛰기 표시(`/`·`/0`~`/9`)와 블록 번호 N — 색인·실행·윤곽 읽기가 함께 쓴다 */
const HEAD = /^(\/\d?)?\s*(?:N(\d+)\s*)?/;
/**
 * 579차: 각으로 적은 공구 방향(공구 끝 → 자루) — SINUMERIK 840D 프로그래밍 설명서 7-224·7-225쪽.
 * ORIEULER: Z 방향 벡터를 Z축 둘레로 A2, 새 X축 둘레로 B2(C2는 뜻이 없다). ORIRPY: Z축 둘레로 C2, 새 Y축 둘레로 B2, 새 X축 둘레로 A2(셋 모두).
 * 필요한 값이 빠졌거나 다른 규약(ORIRPY2·ORIVIRT1/2·적지 않음)이면 null
 */
function orientOf(mode: string, a: number | undefined, b: number | undefined, c: number | undefined): number[] | null {
  const [sin, cos] = [(d: number): number => Math.sin((d * Math.PI) / 180), (d: number): number => Math.cos((d * Math.PI) / 180)];
  if (a === undefined || b === undefined) return null;
  if (mode === 'ORIEULER') return [sin(a) * sin(b), -cos(a) * sin(b), cos(b)];
  if (mode !== 'ORIRPY' || c === undefined) return null;
  return [cos(c) * cos(a) * sin(b) + sin(c) * sin(a), sin(c) * cos(a) * sin(b) - cos(c) * sin(a), cos(a) * cos(b)];
}

/** 다항식 보간 계수 머리 `PO[축]=(`(414차 — 축 이름을 잡는다. 이 꼴이 아니면 다른 `이름[…]=` 꼴처럼 값을 버린다) */
const PO_HEAD = /^\[\s*([A-Z][A-Z0-9]*)\s*\]\s*=\s*\(/;

/** 지원하지 않는 사이클(그리지 않음) */
const UNSUPPORTED_CYCLE = /^(?:POCKET\d|SLOT\d|LONGHOLE|CYCLE7\d|CYCLE9\d|CYCLE6\d+|CYCLE899|CYCLE952|CYCLE930|CYCLE940|CYCLE951|CYCLE99|CYCLE98|CYCLE97|CYCLE96|CYCLE95|CYCLE92|CYCLE90|CYCLE802|CYCLE90\d?|E_\w+|F_\w+)$/;

/** 낱말: mode = 축별 절대·증분(AC·IC), dia = 낱말이 정한 지름(true)·반지름(false — 선반 모드 X·I의 DAC·DIC·RAC·RIC, 45차), way = 축 값 함수 이름(회전축의 DC·ACP·ACN — 571차) */
type Word = { name: string; value?: number; str?: string; mode?: 'AC' | 'IC'; dia?: boolean; way?: string };
/** 29군 지름·반지름 지정(Fundamentals 설명서 6FC5398-1BP40-3BA1, 2013-03 — 8.3.6절 168~170쪽, 표 16-28 500쪽) */
type Diam = 'DIAMON' | 'DIAM90' | 'DIAMOF' | 'DIAMCYCOF';
const DIAM_WORDS: ReadonlySet<string> = new Set(['DIAMON', 'DIAM90', 'DIAMOF', 'DIAMCYCOF']);
/** 축 값 함수: 축별 절대·증분과 지름·반지름(DAC·DIC·RAC·RIC는 선반 모드만 — 밀링은 읽지 않는 함수 그대로) */
const AXFN = /^(AC|IC|DC|ACP|ACN|CAC|CIC|CDC|CACP|CACN)\s*\(/;
const AXFN_LATHE = /^(AC|IC|DC|ACP|ACN|CAC|CIC|CDC|CACP|CACN|DAC|DIC|RAC|RIC)\s*\(/;
/**
 * CYCLE97 MPIT(미터 나사 크기 M3~M60)·CYCLE96 DIATH(M3~M68 — 495차)의 피치(mm): 사이클 설명서에 표가 없어 ISO 261 미터 보통 나사(1·2 선택 크기)의
 * 피치로 정함(M64·M68은 CYCLE96만 — CYCLE97은 60 넘는 MPIT를 먼저 거름)
 */
const MPIT_COARSE: ReadonlyMap<number, number> = new Map([
  [3, 0.5], [3.5, 0.6], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [14, 2], [16, 2], [18, 2.5], [20, 2.5], [22, 2.5],
  [24, 3], [27, 3], [30, 3.5], [33, 3.5], [36, 4], [39, 4], [42, 4.5], [45, 4.5], [48, 5], [52, 5], [56, 5.5], [60, 5.5], [64, 6], [68, 6],
]);
/**
 * CYCLE96 DIN 76 바깥나사 언더컷 치수(mm): 피치 → [깊이 I(지름 차 — 반지름 깊이는 I/2), 폭 K, 반지름 R] — 경사 30도. 사이클 설명서에 표가 없어
 * 공개된 DIN 76 표(HEIDENHAIN CNC PILOT 640 사용 설명서 9.2절 615쪽 External thread)로 정함(M3~M68 보통 나사 피치의 줄만 — 495차)
 */
const DIN76A: ReadonlyMap<number, readonly [number, number, number]> = new Map<number, readonly [number, number, number]>([
  [0.5, [0.8, 1.75, 0.2]], [0.6, [1, 2.1, 0.4]], [0.7, [1.1, 2.45, 0.4]], [0.8, [1.3, 2.8, 0.4]], [1, [1.6, 3.5, 0.6]], [1.25, [2, 4.4, 0.6]],
  [1.5, [2.3, 5.2, 0.8]], [1.75, [2.6, 6.1, 1]], [2, [3, 7, 1]], [2.5, [3.6, 8.7, 1.2]], [3, [4.4, 10.5, 1.6]], [3.5, [5, 12, 1.6]],
  [4, [5.7, 14, 2]], [4.5, [6.4, 16, 2]], [5, [7, 17.5, 2.5]], [5.5, [7.7, 19, 3.2]], [6, [8.3, 21, 3.2]],
]);
/**
 * CYCLE96 DIN 76 안나사 언더컷 치수(mm): 피치 → [I(호칭 지름에 더하는 지름 몫 — 바닥 지름 N + I), 폭 K, 반지름 R] — 경사 30도. 같은 설명서
 * 615쪽 다음 쪽 「Internal thread」 표(M3~M68 보통 나사 피치의 줄만)와 그 쪽 식 「깊이 = (N + I − 골지름)/2」로 정함(496차)
 */
const DIN76C: ReadonlyMap<number, readonly [number, number, number]> = new Map<number, readonly [number, number, number]>([
  [0.5, [0.3, 2.7, 0.2]], [0.6, [0.3, 3.3, 0.4]], [0.7, [0.3, 3.8, 0.4]], [0.8, [0.3, 4.2, 0.4]], [1, [0.5, 5.2, 0.6]], [1.25, [0.5, 6.7, 0.6]],
  [1.5, [0.5, 7.8, 0.8]], [1.75, [0.5, 9.1, 1]], [2, [0.5, 10.3, 1]], [2.5, [0.5, 13, 1.2]], [3, [0.5, 15.2, 1.6]], [3.5, [0.5, 17.7, 1.6]],
  [4, [0.5, 20, 2]], [4.5, [0.5, 23, 2]], [5, [0.5, 26, 2.5]], [5.5, [0.5, 28, 3.2]], [6, [0.5, 30, 3.2]],
]);
/**
 * CYCLE94 DIN 509 E·F 언더컷 치수(mm): [완성 지름 이하, 깊이 I, 폭 K, 반지름 R, F의 면 깊이 P] — 경사 15도·F 면 각 8도. 사이클 설명서는 「DIN 509 고정」뿐이라
 * 공개된 DIN 509 표(HEIDENHAIN MANUALplus 620 사용 설명서 9.2절 581쪽)로 정함(지름 3 mm 밑은 알람 61601이라 그 밑 줄은 뺌)
 */
const DIN509: readonly (readonly [number, number, number, number, number])[] = [
  [3, 0.1, 1, 0.2, 0.1], [10, 0.2, 2, 0.2, 0.1], [18, 0.2, 2, 0.6, 0.1], [80, 0.3, 2.5, 0.6, 0.2], [Infinity, 0.4, 4, 1, 0.3],
];
/** 평면 두 축의 프로그램 좌표 */
type P2 = readonly [number, number];
/** 밀링 사이클 이동 도구(cycleMover): 반복 문지기·G0~G3 블록 이동(comp = 같은 블록의 G40·G41·G42 — 46차 CYCLE72)·멈췄는지 */
interface CycleMover {
  go(): boolean;
  move(g: 0 | 1 | 2 | 3, p: P2 | null, w: number | null, f: number, c?: P2, comp?: 40 | 41 | 42): void;
  stopped(): boolean;
}

/**
 * 570차: 입체 각 둘로 준 평면(ROTS·AROTS X Y·Z X·Y Z). 입체 각은 「the angles formed by the intersections of the plane rotated in space with the main planes of the not yet
 * rotated WCS」이고, 첫 축은 처음의 첫 축과 셋째 축의 평면에 있다(「X' is in the original X/Z plane」 — SINUMERIK 840D sl 프로그래밍 설명서 323쪽, 짝마다의 축은 840Di sl 11/2006판 251쪽).
 * 그래서 X Y면 새 X축은 Y 둘레로 Y각만큼, YZ 평면과 만나는 선은 X 둘레로 X각만큼 기운다. 각 하나면 ROT와 같다
 */
function solidRot(vals: readonly (number | undefined)[]): Affine {
  const p = vals[2] === undefined ? 0 : vals[1] === undefined ? 2 : 1;
  const q = (p + 1) % 3;
  const r = (p + 2) % 3;
  const turned = (axis: number, deg: number, of: number): number[] => {
    const v = [0, 0, 0];
    applyAffine(rotAxis(axis, deg), [0, 1, 2].map((a) => +(a === of)), v);
    return v;
  };
  const cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const e = [[0], [0], [0]] as number[][];
  e[p] = turned(q, vals[q]!, p);
  const n = cross(e[p]!, turned(p, vals[p]!, q));
  const len = Math.hypot(n[0]!, n[1]!, n[2]!);
  if (!(len > 1e-9)) throw new ExprError('두 입체 각이 평면을 정하지 못함');
  e[r] = n.map((v) => v / len);
  e[q] = cross(e[r]!, e[p]!);
  return affine([0, 1, 2].flatMap((i) => [e[0]![i]!, e[1]![i]!, e[2]![i]!]), [0, 0, 0]);
}

/** 줄 글을 주석과 코드로(따옴표 밖 ;부터 주석, 코드는 따옴표 밖만 대문자) */
function splitLine(raw: string): { code: string; comment: string } {
  let q = false;
  let code = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (c === '"') q = !q;
    if (c === ';' && !q) return { code, comment: raw.slice(i + 1).trim() };
    code += q ? c : c.toUpperCase();
  }
  return { code, comment: '' };
}

/** $P_UIFR의 축 이름 → 0~2(X·Y·Z), 그 밖의 축은 3(556차) */
const uifrAxis = (name: string): number => (/^[XYZ]$/.test(name) ? AX.indexOf(name) : 3);

/** 식·낱말 읽기 */
class Scan {
  i = 0;
  /** 53차: 식 겹침(unary에 들어갈 때 하나씩 — EXPR_DEPTH_MAX) */
  depth = 0;
  constructor(readonly s: string) {}
  ws(): void {
    while (this.i < this.s.length && (this.s[this.i] === ' ' || this.s[this.i] === '\t' || this.s[this.i] === '\r')) this.i++;
  }
  end(): boolean {
    this.ws();
    return this.i >= this.s.length;
  }
  peek(): string {
    this.ws();
    return this.s[this.i] ?? '';
  }
  eat(t: string): boolean {
    this.ws();
    if (this.s.startsWith(t, this.i)) {
      this.i += t.length;
      return true;
    }
    return false;
  }
  /** 낱말(뒤에 글자·숫자가 이어지지 않을 때만) */
  eatWord(w: string): boolean {
    this.ws();
    if (this.s.startsWith(w, this.i) && !/[A-Z0-9_]/.test(this.s[this.i + w.length] ?? '')) {
      this.i += w.length;
      return true;
    }
    return false;
  }
  ident(): string {
    this.ws();
    // 542차: 본 실행 때 읽는 기계·설정 자료는 $ 둘($$SA_… — 840D sl 프로그래밍 설명서 03/2013 1.1절 18쪽)이라 한 이름으로(전에는 '$'와 $SA_…로 갈려 「Siemens 낱말 '$'」이 더 났다)
    const m = /^\$?[A-Z_$][A-Z0-9_]*/.exec(this.s.slice(this.i));
    if (!m) return '';
    this.i += m[0].length;
    return m[0];
  }
  number(): number | undefined {
    this.ws();
    const m = /^[-+]?\s*(?:\d+\.?\d*|\.\d+)/.exec(this.s.slice(this.i));
    if (!m) return undefined;
    this.i += m[0].length;
    const mant = m[0].replace(/\s+/g, '');
    // 429차: Sinumerik 지수 꼴 EX(설명서 R1=1.874EX8·R0=-0.1EX-5)는 앞 수만 읽고 남은 EX3을 따로 낱말로 갈라 X=1EX3이 X=1로 그려졌다 —
    // 수에 바로 붙은 EX[+-]n을 값으로 받고, 넘치거나(무한) 0이 아닌 가수가 0으로 사라지면(설명서 값 범위 밖) 아래 E 꼴과 같은 원문으로 알린다
    const sx = /^[Ee][Xx]([+-]?\d+)/.exec(this.s.slice(this.i));
    if (sx) {
      this.i += sx[0].length;
      const v = parseFloat(`${mant}e${sx[1]}`);
      if (!Number.isFinite(v) || (v === 0 && parseFloat(mant) !== 0)) throw new ExprError(`지수 글 '${mant}${sx[0]}'은(는) 읽지 않음`);
      return v;
    }
    // 392차: 수에 바로 붙은 지수 글(1E400·1.5E-3)은 남은 E400이 한 글자 주소 E로 갈려 경고 없이 앞 수만 값이 되었다(X=1E400 → X=1).
    // Sinumerik 지수 꼴은 EX(위에서 받음 — 429차)라 E 하나 꼴을 값으로 받을지는 결정 거리 — 받지 않고 읽을 수 없는 블록으로 알린다
    const ex = /^[Ee][+-]?\d+/.exec(this.s.slice(this.i));
    if (ex) throw new ExprError(`지수 글 '${mant}${ex[0]}'은(는) 읽지 않음`);
    return parseFloat(mant);
  }
  str(): string | undefined {
    this.ws();
    if (this.s[this.i] !== '"') return undefined;
    const e = this.s.indexOf('"', this.i + 1);
    if (e < 0) throw new ExprError('" 없음');
    const v = this.s.slice(this.i + 1, e);
    this.i = e + 1;
    return v;
  }
  rest(): string {
    return this.s.slice(this.i).trim();
  }
}

interface SFrame {
  kind: 'sub' | 'rep';
  ret: number;
  start: number;
  /** 구간 반복의 끝 줄 */
  end?: number;
  reps: number;
  locals: Map<string, number> | null;
  /** 모달 호출(MCALL)로 들어왔으면 true(안에서 다시 부르지 않는다) */
  modal?: boolean;
  /** 569차: 이 부르기가 끝나 돌아온 뒤 할 일(점 패턴의 다음 자리 — pattern) */
  after?: () => void;
}

interface Section {
  name: string;
  /** 머리 줄(본문은 다음 줄부터) */
  line: number;
  params: string[];
  /** 569차: PROC 머리에 VAR 매개변수가 있음 */
  byRef?: boolean;
}

/** 설정 원점(556차): X·Y·Z의 굵은 이동·미세 이동, 굵은 값을 적은 축(비트 — 프레임째 적으면 모두) */
interface Uifr {
  tr: number[];
  fi: number[];
  known: number;
}

/** 585차: 다음 프로그램이 이어 받는 것 */
interface SiemensEnd {
  stays: Map<unknown, unknown>[];
}

type ModalCall = { kind: 'cycle'; name: string; args: (number | undefined)[] } | { kind: 'sub'; name: string } | null;

/** 609차: FGREF의 처음 값 — 둘레에서 1도가 1 mm인 반지름(360 mm ÷ 2π) */
const DEG_MM = 180 / Math.PI;

class SiemensRunner extends Runner {
  private sBlk = new Block();
  // 54차: 변수 저장소는 바꿀 때마다 고리 상태 판을 올린다(emitter.ts repeatStop)
  private r = this.vmap<number, number>();
  private vars = this.vmap<string, number>();
  private sStack: SFrame[] = [];
  protected override callLine(): number {
    const f = this.sStack.find((x) => x.kind === 'sub');
    return f ? f.ret - 1 : -1;
  }
  private sections = new Map<string, Section>();
  private sectionLines = new Map<number, Section>();
  private mainHeader = -1;
  /** 앞 머리에 이어진 머리 줄(같은 프로그램의 시작 — 지나가도 프로그램 끝이 아니다) */
  private chainedHeads = new Set<number>();
  private labels = new Map<string, number[]>();
  private nLines = new Map<number, number[]>();
  private kwAt: (string | undefined)[] = [];
  private forActive = new Set<number>();
  private modalCall: ModalCall = null;
  private sMotion = 0;
  private sCip = false;
  /** CT(접선 원호) — G 그룹 1처럼 모달(G0~G3·CIP가 끔) */
  private sCt = false;
  /** RNDM(모달 둥글리기 반지름, 0 = 끔) */
  private sRndm = 0;
  /** 579차: 각으로 적은 공구 방향의 규약(ORIEULER·ORIRPY … — 적지 않았으면 빈 글) */
  private oriAngle = '';
  /** 569차: 모서리(RND·CHF·CHR)의 모달 이송 FRCM(0 = 없음 — 그 이동의 F) */
  private sFrcm = 0;
  /** 608차: ADIS · ADISPOS(표시 단위), G641이 켜졌는가, 이 블록이 폭을 바꿨는가 */
  private readonly sAdis: [number, number] = [0, 0];
  private sNear = false;
  private sWide = false;
  /** 609차: FGROUP으로 고른 경로 축(null = 처음 값)과 FGREF로 적은 A · B · C의 기준 반지름(mm, 처음은 1도 = 1 mm) */
  private sPath: Set<string> | null = null;
  private readonly sRef = [DEG_MM, DEG_MM, DEG_MM];
  /** 이 블록에서 도는 축 가운데 경로 축의 비트 */
  private pathTurns(axes: number): number {
    return [0, 1, 2].reduce((b, k) => (axes & (1 << k) && this.sPath?.has('ABC'[k]!) ? b | (1 << k) : b), 0);
  }
  /**
   * 609차: SINUMERIK 840D sl Fundamentals 01/2015 101 ~ 104쪽 — F는 블록에 적은 경로 축에만 듣고 동기축은 같은 시간에 끝난다. FGROUP의 처음 값은 「Geometry axes」(기계 자료 — 바꾸지 않은 것으로 본다).
   * 「All axes involved must be included in the FGROUP command to be taken into account in the calculation of the path feedrate」, 함께 가면 직선 축의 단위이고 회전축의 길이는 FGREF 반지름의 둘레다(처음은 1도 = 1 mm, 인치여도).
   * 회전축만이면 반지름이 처음 값일 때 도/분, 아니면 그 둘레의 길이
   */
  protected override turnWay(way: number, sum: number, axes: number, by: readonly number[]): number {
    const alone = !(way > 1e-9);
    const plain = this.sRef.every((r, k) => !(axes & (1 << k)) || r === DEG_MM);
    if (!this.sPath) return !alone ? way / this.scale : plain ? super.turnWay(way, sum, axes, by) : NaN;
    // 경로 축이 아닌 직선 축도 가면 이 길이로는 모른다
    const off = ['X', 'Y', 'Z'].reduce((b, x, k) => (this.sPath!.has(x) ? b : b | (1 << k)), 0);
    if (!alone && off && (this.xf || this.motion !== 10 || this.spinMoved() & off)) return NaN;
    const on = this.pathTurns(axes);
    if (alone && on !== axes) return NaN;
    if (alone && plain) return sum;
    let far = (way / this.scale) ** 2;
    for (let k = 0; k < 3; k++) if (on & (1 << k)) far += this.rim(by[k]!, this.sRef[k]!) ** 2;
    return Math.sqrt(far);
  }
  /** TRAORI의 F는 공구 끝의 것이지만(828D 설명서 「the programmed feedrate always refers to the movement of the tool tip relative to the workpiece」), 도는 축까지 경로 축으로 고르면 어떻게 합치는지 읽지 못했다 */
  protected override tipFeed(axes: number): boolean {
    return this.tcp && !this.pathTurns(axes);
  }
  private pole = [0, 0];
  private ap = 0;
  private rp = 0;
  private frame: Affine | null = null;
  /** 361차: CYCLE800 스윙 프레임(프로그램 프레임 바깥 — 작업 좌표 = 스윙 · 프로그램 프레임 · 프로그램 좌표, 없으면 null) */
  private swivel: Affine | null = null;
  private toolByName = new Map<string, number>();
  private warnedWord = new Set<string>();
  /** 사이클 설정 _ZSD[n](38차 — 프로그램이 대입한 것만, 없으면 0) */
  private zsd = this.vmap<number, number>();
  /** 47차: 공구 데이터 $TC_DP6(r)·$TC_DP15(w) — 열쇠 "공구,날", 프로그램이 대입한 것만(표시 단위) */
  private tcdp = this.vmap<string, { r?: number; w?: number }>();
  /** 556차: 프로그램이 $P_UIFR로 적은 설정 원점(좌표계 번호 → 굵은 값 TR·미세 값 FI, 표시 단위) — 그 좌표계를 다음에 고를 때 든다(selectWcs) */
  private uifr = this.vmap<number, Uifr>();
  /** DEF STRING 변수의 글 값(44차 — CYCLE95 윤곽 이름 NPP에만 쓴다) */
  private strVars = this.vmap<string, string>();
  /** 포켓 사이클이 만드는 이동인지(고정 사이클 표시 FLAG_CYCLE) */
  private inCycle = false;
  /** 45차: 29군 지름·반지름 지정(선반 모드에서만 읽음). 처음은 옵션 latheDiameter(없으면 지름 — 44차까지와 같음)대로 DIAMON·DIAMOF */
  private diam: Diam = 'DIAMON';
  /** 29군 명령을 읽었거나 옵션으로 정했는지 — 아니면 첫 X에서 기본값을 알린다(noteDiamDefault) */
  private diamSet = false;

  constructor(src: NcSource, opts: GcodeOptions, head: () => string) {
    super(src, opts, 'siemens', head);
    this.diam = this.xMul === 0.5 ? 'DIAMON' : 'DIAMOF';
    this.diamSet = opts.latheDiameter !== undefined;
    // 47차: 작업 평면이 진입 방향(공구 축)을 정한다 — Fundamentals(6FC5398-1BP40-3BA1) 8.2절 154쪽 G17 Z·G18 Y·G19 X,
    // 155쪽 공구 길이 보정은 프레임으로 돌리지 않은 평면 기준(급속 안전 검사 — emitter.ts)
    this.toolAxisByPlane = true;
    // 585차: 이어 돌리는 프로그램 — R 변수·공구 데이터·설정 원점과 이름 공구의 번호가 남는다(밑 생성자가 부르는 resume 때는 아직 이 필드들이 없다)
    const was = opts.carry?.end?.more as SiemensEnd | undefined;
    if (was) this.stays().forEach((to, k) => was.stays[k]!.forEach((v, key) => to.set(key, v)));
  }

  private stays(): Map<unknown, unknown>[] {
    return [this.r, this.tcdp, this.uifr, this.toolByName];
  }

  protected override leave(): NcEnd {
    const e = super.leave();
    return { ...e, more: { ...(e.more as object), stays: this.stays() } };
  }

  // ───────────────────── 지름·반지름 지정(45차) ─────────────────────
  // Fundamentals 설명서(6FC5398-1BP40-3BA1, 2013-03) 8.3.6절 168~170쪽: DIAMON은 G90·G91 모두 지름, DIAM90은 G90 지름·G91 반지름, DIAMOF는 둘 다 반지름,
  // DIAMCYCOF는 사이클 안 셈을 반지름으로(위치 표시만 앞 명령). 지름 값은 끝 자리와 AC로 준 원호 중심 I·J·K에만 — IC(기본) 중심은 늘 반지름(170쪽).
  // 1.1.5절 20쪽: DIAMOF·DIAM90의 G91 거리는 반지름. 8.3.7절 172~174쪽: X=DAC·DIC·RAC·RIC(…)는 그 블록만 지름·반지름 절대·증분.
  // 공장 기본은 DIAMOF(표 16-28 500쪽 — 기계 데이터 MD20150로 바꿈)이지만 선반 모드의 기본은 44차까지처럼 지름으로 두고 첫 X에서 알린다.
  // 밀링 모드는 읽지 않는다(44차까지와 같음 — 가로 축 X는 선반 모드에서만).

  /** 29군 명령(선반 모드만): X의 절대 값 배율(xMul)을 바꾼다 */
  private setDiam(d: Diam): void {
    if (!this.lathe) return;
    this.diam = d;
    this.diamSet = true;
    this.xMul = d === 'DIAMON' || d === 'DIAM90' ? 0.5 : 1;
    this.updateScale();
  }

  /** 567차: 주축 최고 회전수 LIMS=(G96에서만)와 G26 S(모든 이송 방식 — 0 = 적지 않음), G25 S 최저 회전수 */
  private lims = 0;
  private g26 = 0;
  private g25 = 0;
  private capRpm(): void {
    this.maxRpm = this.lims > 0 && this.g26 > 0 ? Math.min(this.lims, this.g26) : this.lims || this.g26;
  }

  /** X(가로 축) 값의 배율: 낱말이 정한 지름·반지름(dia), 아니면 29군 — DIAM90의 증분만 반지름. 밀링 모드는 그대로 */
  private xs(dia: boolean | undefined, inc: boolean): number {
    if (!this.lathe) return this.axScale[0]!;
    if (dia !== undefined) return dia ? this.scale * 0.5 : this.scale;
    return this.diam === 'DIAM90' && inc ? this.scale : this.axScale[0]!;
  }

  /** 원호 중심 낱말(축 a — I는 X)의 값에 더 곱할 것: 선반 모드 X 중심은 AC일 때만 29군 지름(170쪽), DAC 등은 그대로 */
  private cMul(w: { mode?: 'AC' | 'IC'; dia?: boolean }, a: number): number {
    if (!this.lathe || a !== 0) return 1;
    if (w.dia !== undefined) return w.dia ? 0.5 : 1;
    return w.mode === 'AC' ? this.xMul : 1;
  }

  /** 29군 명령 없이 X를 처음 읽을 때 한 번 알린다(선반 모드, 옵션으로 정하지 않았을 때) */
  private noteDiamDefault(line: number): void {
    if (!this.lathe || this.diamSet) return;
    this.warnOnce('DIAM-default', '지름·반지름 지정(DIAMON·DIAMOF) 전의 X를 지름으로 봄 — 컨트롤러 기본값(기계 데이터 MD20150)에 따라 반지름일 수 있음', line);
  }

  protected override flags(): number {
    return super.flags() | (this.inCycle ? FLAG_CYCLE : 0);
  }

  // ───────────────────────── 색인 ─────────────────────────

  private index(): void {
    const n = this.src.lineCount;
    this.kwAt = new Array(n);
    let firstCode = -1;
    // 본문이 아직 없는 머리(함께 연 파일 표지 → %_N_…_SPF → PROC처럼 이어지면 마지막 머리가 본문 시작)
    let pending: Section | null = null;
    for (let i = 0; i < n; i++) {
      const raw = sourceLine(this.src, i);
      const { code, comment } = splitLine(raw);
      let sec: Section | null = null;
      const t = code.trim();
      let m: RegExpExecArray | null;
      if ((m = /^%_N_(\w+?)_(?:MPF|SPF)\b/.exec(t))) sec = { name: m[1]!, line: i, params: [] };
      else if ((m = /^(?:N\d+\s+)?PROC\s+([A-Z_][A-Z0-9_]*)\s*(?:\(([^)]*)\))?/.exec(t)))
        sec = { name: m[1]!, line: i, params: (m[2] ?? '').split(',').map((p) => (/([A-Z_][A-Z0-9_]*)\s*(?:\[[^\]]*\])?\s*$/.exec(p.trim().replace(/^VAR\s+/, ''))?.[1] ?? '')).filter(Boolean), byRef: /(?:^|,)\s*VAR\s/.test(m[2] ?? '') };
      else if (!t && comment.startsWith(JOB_FILE_MARK)) {
        const name = jobMarkName(comment.slice(JOB_FILE_MARK.length).trim()).replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toUpperCase();
        sec = { name, line: i, params: [] };
      }
      if (sec) {
        this.sectionLines.set(i, sec);
        // 머리 바로 뒤의 머리(파일 표지 뒤 %_N_…_SPF, 그 뒤 PROC): 앞 머리 이름으로 불러도 뒤 머리(인수 포함) 다음부터
        if (pending) {
          for (const [k, v] of this.sections) if (v === pending) this.sections.set(k, sec);
          this.chainedHeads.add(i);
        }
        if (!this.sections.has(sec.name)) this.sections.set(sec.name, sec);
        pending = sec;
        if (firstCode < 0) {
          firstCode = i;
          this.mainHeader = i;
        }
        continue;
      }
      if (!t) continue;
      if (t !== '%') pending = null;
      if (firstCode < 0 && t !== '%') firstCode = i;
      const hd = HEAD.exec(t)!;
      if (hd[2]) {
        const list = this.nLines.get(+hd[2]);
        if (list) list.push(i);
        else this.nLines.set(+hd[2], [i]);
      }
      let s = t.slice(hd[0].length);
      if ((m = /^([A-Z_][A-Z0-9_]*)\s*:(?!=)\s*/.exec(s))) {
        const list = this.labels.get(m[1]!);
        if (list) list.push(i);
        else this.labels.set(m[1]!, [i]);
        s = s.slice(m[0].length);
      }
      const kw = /^[A-Z_]+/.exec(s)?.[0];
      if (kw === 'IF') {
        if (!/\bGOTO[FBC]?\b/.test(s)) this.kwAt[i] = 'IF';
      } else if (kw === 'REPEAT') {
        // "REPEAT 표지 …"는 구간 반복, 홀로 쓴 REPEAT는 UNTIL까지의 반복
        if (!/^REPEAT\s+[A-Z_]/.test(s)) this.kwAt[i] = 'REPEAT';
      } else if (kw && ['ELSE', 'ENDIF', 'WHILE', 'ENDWHILE', 'FOR', 'ENDFOR', 'UNTIL', 'LOOP', 'ENDLOOP'].includes(kw)) this.kwAt[i] = kw;
    }
  }

  /** open/close 짝: line 뒤에서 같은 깊이의 close(또는 mid) 줄 */
  private matchForward(line: number, open: string, close: string[], mid: string[] = []): number {
    let depth = 0;
    for (let i = line + 1; i < this.src.lineCount; i++) {
      const k = this.kwAt[i];
      if (!k) continue;
      if (k === open) depth++;
      else if (close.includes(k) || mid.includes(k)) {
        if (depth === 0) return i;
        if (close.includes(k)) depth--;
      }
    }
    return -1;
  }
  private matchBackward(line: number, open: string, close: string): number {
    let depth = 0;
    for (let i = line - 1; i >= 0; i--) {
      const k = this.kwAt[i];
      if (k === close) depth++;
      else if (k === open) {
        if (depth === 0) return i;
        depth--;
      }
    }
    return -1;
  }

  private findTarget(name: string, line: number, dir: 'F' | 'B' | 'FB'): number {
    const nm = /^N(\d+)$/.exec(name);
    const list = (nm ? this.nLines.get(+nm[1]!) : this.labels.get(name)) ?? [];
    if (dir !== 'B') {
      const f = list.find((l) => l > line);
      if (f !== undefined) return f;
    }
    if (dir !== 'F') {
      for (let k = list.length - 1; k >= 0; k--) if (list[k]! < line || (dir === 'FB' && list[k]! <= line)) return list[k]!;
    }
    return -1;
  }

  // ───────────────────────── 실행 ─────────────────────────

  // ── 628차: 돈 블록의 차례(steps.ts) ──
  /** 지금 줄에서 해석하는 글이 시작하는 자리, 식의 겹침, 지금 읽는 낱말의 처음 */
  private logAt = 0;
  private logDeep = 0;
  private logTok = 0;
  private logCode = '';
  /** 극좌표로 적은 블록이다(끝난 자리를 적는다) */
  private logPolar = false;

  /** 630차 */
  override again(): void {
    this.sStack = [];
    this.forActive.clear();
    super.again();
  }

  override run(): void {
    if (!this.kwAt.length) this.index();
    this.pc = 0;
    const { log } = this;
    while (!this.ended) {
      // 글 끝: 마지막 파일의 부프로그램이 RET·M17 없이 끝에 닿았으면 돌아간다
      if (this.pc >= this.src.lineCount) {
        if (!this.sStack.some((f) => f.kind === 'sub')) break;
        this.subReturn(-1);
        continue;
      }
      const line = this.pc++;
      if (++this.blocks > this.maxBlocks) {
        this.w.add(`실행 블록이 ${this.maxBlocks}개를 넘어 멈춤(끝없는 반복일 수 있음)`, line);
        this.hitLimit = true;
        break;
      }
      // 53차: 이동 없이 도는 끝없는 고리
      if (this.idleStop(line)) {
        this.hitLimit = true;
        break;
      }
      // 다른 프로그램(부프로그램 머리·PROC·함께 연 파일)이 시작하는 줄
      if (this.sectionLines.has(line) && line !== this.mainHeader) {
        if (this.chainedHeads.has(line)) continue;
        if (this.sStack.some((f) => f.kind === 'sub')) this.subReturn(line);
        else break;
        continue;
      }
      const tools = this.toolChanges;
      log?.begin(line, this.sStack.reduce((n, f) => n + +(f.kind === 'sub'), 0), (this.modalCall ? STEP_CYCLE : 0) | (this.absolute ? 0 : STEP_INC), this.sCip || this.sCt ? 4 : this.sMotion / 10, this.mb.count);
      try {
        this.logDeep = 0;
        this.logPolar = false;
        this.step(line);
        this.blockDone();
      } catch (err) {
        if (!(err instanceof ExprError)) throw err;
        this.w.add(`읽을 수 없는 블록 — ${err.message}`, line);
        log?.bad(BAD_BLOCK, line);
        // 53차: 깨진 블록이 든 끝없는 고리
        if (this.badBlockStop(line)) {
          this.hitLimit = true;
          break;
        }
      }
      if (log) {
        if (this.toolChanges !== tools) log.code(line, CODE_T + this.tool);
        log.hole = null;
        log.frame(this.xf, this.off, ZERO3, this.scale);
        this.logEnd();
      }
      this.afterLine(line);
      if (this.limitReached(line)) break;
      // 54차: 같은 상태로 되돌아오는 끝없는 고리(증분 이동을 되풀이하는 GOTOB·WHILE·LOOP·REPEAT … UNTIL)
      if (this.pc <= line && this.repeatStop(line, this.pc, this.blocks, () => this.sLoopSig())) {
        this.hitLimit = true;
        break;
      }
    }
    if (this.hitLimit) log?.bad(ENDLESS, this.pc - 1);
  }

  /** 갈래 · 부르기 · 돌아오기를 적는다 */
  private logKind(kw: string, line: number): void {
    const { log } = this;
    if (!log) return;
    if (kw === 'REPEATB' || (kw === 'REPEAT' && this.kwAt[line] !== 'REPEAT')) log.flag(STEP_LOOP);
    else if (/^(?:IF|ELSE|ENDIF|LOOP|ENDLOOP|WHILE|ENDWHILE|FOR|ENDFOR|UNTIL|REPEAT|GOTO[FBC]?)$/.test(kw)) log.flag(STEP_CTRL);
    else if (kw === 'DEF') log.flag(STEP_SET);
    else if (kw === 'CALL' || kw === 'PCALL') log.flag(STEP_CALL);
    else if (kw === 'RET' || kw === 'PROC') log.flag(STEP_BACK);
  }
  private logEnd(): void {
    if (this.log && (this.xf || this.logPolar)) this.log.end([0, 1, 2].map((a) => this.pos[a]! - this.off[a]!));
  }
  /** 식의 값을 글의 자리에 적는다(수로 적은 것은 빼고) */
  private logExpr(sc: Scan, from: number, v: number): void {
    // 다음 블록이나 윤곽을 미리 읽는 식은 이 줄의 것이 아니다
    if (sc.s !== this.logCode) return;
    const t = sc.s.slice(from, sc.i);
    const head = t.length - t.trimStart().length;
    if (!/^[-+]?\s*(?:\d+\.?\d*|\.\d+)$/.test(t.trim())) this.log!.cut(this.logAt + from + head, this.logAt + from + t.trimEnd().length, v);
  }

  /** 54차: 고리 상태 서명 — 부르기·구간 반복 틀(번호·남은 횟수), 도는 FOR, 모달 부르기(MCALL)(repeatStop) */
  private sLoopSig(): string {
    return `${this.sStack.map((f) => `${this.frameId(f)}.${f.reps}`).join(',')}|${[...this.forActive].join(',')}|${JSON.stringify(this.modalCall)}|${this.loopSig()}`;
  }

  /** 구간 반복(REPEAT 표지)의 끝 줄을 지났으면 다시 */
  private afterLine(line: number): void {
    const f = this.sStack[this.sStack.length - 1];
    if (!f || f.kind !== 'rep' || f.end !== line || this.pc !== line + 1) return;
    if (f.reps > 1) {
      f.reps--;
      this.pc = f.start;
    } else {
      this.sStack.pop();
      this.pc = f.ret;
      // 628차: 바깥 구간이 이 REPEAT 줄에서 끝나면 그것도 한 번 돈 것이다
      this.afterLine(f.ret - 1);
    }
  }

  private step(line: number): void {
    const { code: rawCode, comment } = splitLine(sourceLine(this.src, line));
    let code = rawCode.trim();
    if (!code) {
      if (comment) this.passComment(comment, line);
      return;
    }
    if (code.startsWith('%')) return;
    const hd = HEAD.exec(code)!;
    if (hd[1] && this.o.blockDelete) return;
    code = code.slice(hd[0].length);
    code = code.replace(/^[A-Z_][A-Z0-9_]*\s*:(?!=)\s*/, '');
    if (!code) {
      if (comment) this.passComment(comment, line);
      return;
    }
    const kw = /^[A-Z_]+/.exec(code)?.[0] ?? '';
    const sc = new Scan(code);
    this.logAt = rawCode.trimEnd().length - code.length;
    this.logCode = code;
    this.logKind(kw, line);
    switch (kw) {
      case 'IF':
        sc.eatWord('IF');
        return this.sIf(sc, line);
      case 'ELSE': {
        // 참 갈래를 끝내고 들어왔다 — 짝 ENDIF 뒤로
        const e = this.matchForward(line, 'IF', ['ENDIF']);
        if (e >= 0) this.pc = e + 1;
        return;
      }
      case 'ENDIF':
      case 'LOOP':
        return;
      case 'WHILE': {
        sc.eatWord('WHILE');
        if (!this.expr(sc)) this.jumpPast(line, 'WHILE', 'ENDWHILE');
        return;
      }
      case 'ENDWHILE': {
        const w = this.matchBackward(line, 'WHILE', 'ENDWHILE');
        if (w >= 0) this.pc = w;
        return;
      }
      case 'FOR':
        sc.eatWord('FOR');
        return this.sFor(sc, line);
      case 'ENDFOR': {
        const f = this.matchBackward(line, 'FOR', 'ENDFOR');
        if (f < 0) return;
        const m = /FOR\s+(R\d+|[A-Z_][A-Z0-9_]*)\s*=/.exec(splitLine(sourceLine(this.src, f)).code);
        if (m) this.sSet(m[1]!, (this.sGet(m[1]!) ?? 0) + 1);
        this.pc = f;
        return;
      }
      case 'UNTIL': {
        sc.eatWord('UNTIL');
        if (!this.expr(sc)) {
          const r = this.matchBackward(line, 'REPEAT', 'UNTIL');
          if (r >= 0) this.pc = r + 1;
        }
        return;
      }
      case 'ENDLOOP': {
        const l = this.matchBackward(line, 'LOOP', 'ENDLOOP');
        if (l >= 0) this.pc = l + 1;
        return;
      }
      case 'REPEAT':
      case 'REPEATB':
        if (this.kwAt[line] === 'REPEAT') return;
        return this.sRepeat(sc, kw, line);
      case 'GOTOF':
      case 'GOTOB':
      case 'GOTO':
      case 'GOTOC':
        sc.eatWord(kw);
        return this.sGoto(kw, sc.ident() || sc.rest(), line);
      case 'DEF':
        sc.eatWord('DEF');
        return this.sDef(sc);
      case 'PROC':
        return;
      case 'RET':
        return this.subReturn(line);
      case 'MSG':
      case 'EXTERN':
      case 'SAVE':
      case 'STOPRE':
      case 'SETAL':
      case 'WAITM':
      case 'WAITMC':
      case 'WAITE':
      case 'STOPFIFO':
      case 'STARTFIFO':
      case 'SBLOF':
      case 'SBLON':
      case 'DISPLOF':
      case 'DISPLON':
      case 'GETD':
      case 'RELEASE':
        return;
      case 'TRAFOOF':
      case 'TRAORI':
        // 571차: TRAORI 동안의 좌표는 공구 끝이라 회전축으로 감지 않는다(G43.4와 같은 길 — 전에는 그대로 감았다)
        if (this.rotAxis) this.holdRot(1, kw === 'TRAORI');
        this.setTcp(kw === 'TRAORI');
        return;
      case 'TRANS':
      case 'ATRANS':
      case 'ROT':
      case 'AROT':
      case 'SCALE':
      case 'ASCALE':
      case 'MIRROR':
      case 'AMIRROR':
        sc.eatWord(kw);
        return this.sFrame(kw, sc);
      // 569차: 입체 각 회전 — 각 하나면 ROT·AROT와 같다(기능 설명서 01/2015판 K2절 — 검색 요지). 570차: 둘이면 solidRot. 셋은 쓸 수 없고(「A maximum of two solid angles
      // may be specified」) CROTS는 자료 관리의 프레임을 바꾸는 것이라 알리기만 한다. 전에는 낱말만 무시하고 `ROTS X45 Y30`의 각을 좌표로 읽어 (45, 30)으로 가는 이동을 그렸다
      case 'ROTS':
      case 'AROTS':
      case 'CROTS': {
        sc.eatWord(kw);
        const axes = sc.s.slice(sc.i).match(/[XYZ](?=\s*[-+.\d=])/g)?.length ?? 0;
        if (axes < 3 && kw !== 'CROTS') return this.sFrame(axes < 2 ? kw.slice(0, -1) : kw, sc);
        this.w.add(`${kw} 입체 각 회전은 지원하지 않음(앞 프레임 그대로 그림)`, line);
        return;
      }
      case 'MCALL':
        sc.eatWord('MCALL');
        return this.sMcall(sc, line);
      case 'CALL':
      case 'PCALL': {
        sc.eatWord(kw);
        const name = sc.str() ?? sc.ident();
        return this.callSub(name.replace(/^.*\//, '').replace(/_SPF$|\.SPF$/i, '').toUpperCase(), 1, [], line, false);
      }
    }
    this.sBlock(sc, line, comment);
  }

  /** 주석만 있는 줄: 프로그램 이름·공구 목록 주석을 Runner 규칙으로 읽힌다 */
  private passComment(text: string, line: number): void {
    if (text.startsWith(JOB_FILE_MARK)) return;
    const b = this.sBlk;
    b.reset();
    b.comments.push(text);
    this.exec(b, line);
  }

  // ── 변수 ──
  private sGet(name: string): number | undefined {
    const m = /^R(\d+)$/.exec(name);
    this.log?.use(m ? `R${+m[1]!}` : name, false, this.pc - 1, !m || this.r.has(+m[1]!));
    if (m) return this.r.get(+m[1]!) ?? 0;
    for (let k = this.sStack.length - 1; k >= 0; k--) {
      const l = this.sStack[k]!.locals;
      if (l?.has(name)) return l.get(name);
      if (this.sStack[k]!.kind === 'sub') break;
    }
    return this.vars.get(name);
  }
  private sSet(name: string, v: number): void {
    const m = /^R(\d+)$/.exec(name);
    this.log?.use(m ? `R${+m[1]!}` : name, true, this.pc - 1);
    if (m) {
      this.r.set(+m[1]!, v);
      return;
    }
    for (let k = this.sStack.length - 1; k >= 0; k--) {
      const l = this.sStack[k]!.locals;
      if (l?.has(name)) {
        l.set(name, v);
        return;
      }
      if (this.sStack[k]!.kind === 'sub') break;
    }
    this.vars.set(name, v);
  }
  private isVar(name: string): boolean {
    if (/^R\d+$/.test(name)) return true;
    for (let k = this.sStack.length - 1; k >= 0; k--) {
      if (this.sStack[k]!.locals?.has(name)) return true;
      if (this.sStack[k]!.kind === 'sub') break;
    }
    return this.vars.has(name);
  }

  // ── 식 ──
  private expr(sc: Scan): number {
    const from = sc.i;
    this.logDeep++;
    let v = this.andExpr(sc);
    for (;;) {
      if (sc.eatWord('OR')) {
        const b = this.andExpr(sc);
        v = v !== 0 || b !== 0 ? 1 : 0;
      } else if (sc.eatWord('XOR')) {
        const b = this.andExpr(sc);
        v = (v !== 0) !== (b !== 0) ? 1 : 0;
      } else {
        if (!--this.logDeep && this.log) this.logExpr(sc, from, v);
        return v;
      }
    }
  }
  private andExpr(sc: Scan): number {
    let v = this.notExpr(sc);
    while (sc.eatWord('AND')) {
      const b = this.notExpr(sc);
      v = v !== 0 && b !== 0 ? 1 : 0;
    }
    return v;
  }
  private notExpr(sc: Scan): number {
    // NOT NOT … x: 뒤집기 수만큼(53차 — 되부르지 않고, 같은 값)
    let n = 0;
    while (sc.eatWord('NOT')) n++;
    let v = this.cmpExpr(sc);
    for (let k = 0; k < n; k++) v = v === 0 ? 1 : 0;
    return v;
  }
  private cmpExpr(sc: Scan): number {
    const a = this.bitExpr(sc, 2);
    for (const op of ['==', '<>', '>=', '<=', '>', '<']) {
      if (sc.eat(op)) {
        const b = this.bitExpr(sc, 2);
        const eq = Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
        const r = op === '==' ? eq : op === '<>' ? !eq : op === '>=' ? a >= b || eq : op === '<=' ? a <= b || eq : op === '>' ? a > b && !eq : a < b && !eq;
        return r ? 1 : 0;
      }
    }
    return a;
  }
  /** 569차: 비트 연산 B_AND·B_XOR·B_OR(840D sl 프로그래밍 설명서의 연산자 표 — 검색 요지). 사칙보다 늦고 비교보다 먼저이며 B_AND·B_XOR·B_OR 차례(결정) */
  private bitExpr(sc: Scan, k: number): number {
    const next = (): number => (k > 0 ? this.bitExpr(sc, k - 1) : this.addExpr(sc));
    let v = next();
    while (sc.eatWord(['B_AND', 'B_XOR', 'B_OR'][k]!)) {
      const b = next();
      v = k === 0 ? v & b : k === 1 ? v ^ b : v | b;
    }
    return v;
  }
  private addExpr(sc: Scan): number {
    let v = this.mulExpr(sc);
    for (;;) {
      if (sc.eat('+')) v += this.mulExpr(sc);
      else if (sc.peek() === '-') {
        sc.i++;
        v -= this.mulExpr(sc);
      } else return v;
    }
  }
  private mulExpr(sc: Scan): number {
    let v = this.unary(sc);
    for (;;) {
      if (sc.eat('*')) v *= this.unary(sc);
      else if (sc.eat('/')) {
        const b = this.unary(sc);
        if (b === 0) throw new ExprError('0으로 나눔');
        v /= b;
      } else if (sc.eatWord('DIV')) {
        const b = this.unary(sc);
        if (b === 0) throw new ExprError('0으로 나눔');
        v = Math.trunc(v / b);
      } else if (sc.eatWord('MOD')) {
        const b = this.unary(sc);
        if (b === 0) throw new ExprError('0으로 나눔');
        v = v % b;
      } else return v;
    }
  }
  private unary(sc: Scan): number {
    // 53차: 겹침 한도(괄호·함수 인수·R[…]은 primary → expr → … → unary로 다시 들어온다)
    if (++sc.depth > EXPR_DEPTH_MAX) throw new ExprError(EXPR_TOO_DEEP);
    try {
      if (sc.eat('-')) return -this.unary(sc);
      if (sc.eat('+')) return this.unary(sc);
      if (sc.eatWord('B_NOT')) return ~this.unary(sc);
      return this.primary(sc);
    } finally {
      sc.depth--;
    }
  }
  private primary(sc: Scan): number {
    sc.ws();
    const c = sc.peek();
    // 241차: 식이 글 끝에서 끊기면(값 없는 R1= 등 — 잘리거나 깨진 파일) 빈 글자를 「알 수 없는 글자」로 알려 경고 까닭이 빈 따옴표였다 — G-code 식(expr.ts)과 같은 원문으로
    if (!c) throw new ExprError('식이 끝났다');
    if (c === '(') {
      sc.i++;
      const v = this.expr(sc);
      if (!sc.eat(')')) throw new ExprError(') 없음');
      return v;
    }
    if (/[0-9.]/.test(c)) {
      const v = sc.number();
      if (v === undefined) throw new ExprError('수 없음');
      return v;
    }
    if (c === '"') throw new ExprError('글 값은 식에 쓸 수 없음');
    const id = sc.ident();
    if (!id) throw new ExprError(`알 수 없는 글자 '${c}'`);
    // 556차: 프로그램이 적은 설정 원점의 굵은 값은 읽는다($P_UIFR[2,X,TR]=$P_UIFR[1,X,TR]+100) — 적은 적이 없으면 전처럼 읽지 않음
    const u = id === '$P_UIFR' ? this.uifrRef(sc) : null;
    const f = u?.of === 'TR' ? this.uifr.get(u.idx) : undefined;
    if (id.startsWith('$')) this.log?.bad(SYSTEM(id), this.pc - 1);
    if (f && u!.a < 3 && f.known & (1 << u!.a)) return f.tr[u!.a]! / this.scale;
    if (id.startsWith('$')) throw new ExprError(`시스템 변수 ${id}는 읽지 않음`);
    if (id === 'TRUE') return 1;
    if (id === 'FALSE') return 0;
    if (id === 'R' && sc.peek() === '[') {
      sc.i++;
      const k = Math.round(this.expr(sc));
      if (!sc.eat(']')) throw new ExprError('] 없음');
      this.log?.use(`R${k}`, false, this.pc - 1, this.r.has(k));
      return this.r.get(k) ?? 0;
    }
    if (sc.peek() === '(') {
      sc.i++;
      const args: number[] = [];
      if (!sc.eat(')')) {
        for (;;) {
          args.push(this.expr(sc));
          if (sc.eat(')')) break;
          if (!sc.eat(',')) throw new ExprError(', 없음');
        }
      }
      return this.func(id, args);
    }
    if (sc.peek() === '[') throw new ExprError(`배열 변수 ${id}[…]는 읽지 않음`);
    // 같은 이름을 프로그램이 스스로 만들었으면(DEF REAL _FINISH) 그 값이다
    const v = MODE_NAMES.has(id) && !this.vars.has(id) && !this.sStack.some((x) => x.locals?.has(id)) ? MODE_NAMES.get(id) : this.sGet(id);
    if (v === undefined) throw new ExprError(`모르는 변수 ${id}`);
    return v;
  }
  private func(name: string, a: number[]): number {
    const x = a[0] ?? 0;
    switch (name) {
      case 'SIN':
        return Math.sin(x * DEG);
      case 'COS':
        return Math.cos(x * DEG);
      case 'TAN':
        return Math.tan(x * DEG);
      case 'ASIN':
        return Math.asin(x) / DEG;
      case 'ACOS':
        return Math.acos(x) / DEG;
      case 'ATAN2':
        return Math.atan2(x, a[1] ?? 1) / DEG;
      case 'SQRT':
        return Math.sqrt(x);
      case 'POT':
        return x * x;
      case 'ABS':
        return Math.abs(x);
      case 'TRUNC':
        return Math.trunc(x);
      case 'ROUND':
        return Math.sign(x) * Math.round(Math.abs(x));
      case 'ROUNDUP':
        return Math.ceil(x);
      // 390차: 인자 수는 프로그램 글이 정한다 — 펼침 인자(Safari 65,536개 한도)로 넘기지 않음
      case 'MIN':
      case 'MINVAL': // 569차: 840D sl의 이름(MINVAL·MAXVAL — BOUND와 한 묶음)
        return minOf(a);
      case 'MAX':
      case 'MAXVAL':
        return maxOf(a);
      case 'LN':
        return Math.log(x);
      case 'EXP':
        return Math.exp(x);
      case 'BOUND':
        return Math.min(Math.max(a[2] ?? 0, a[0] ?? 0), a[1] ?? 0);
    }
    throw new ExprError(`함수 ${name}은 읽지 않음`);
  }

  // ── 흐름 ──
  private jumpPast(line: number, open: string, close: string): void {
    const e = this.matchForward(line, open, [close]);
    if (e < 0) {
      this.w.add(`${open}에 맞는 ${close}이 없음 — 멈춤`, line);
      this.ended = true;
    } else this.pc = e + 1;
  }

  private sIf(sc: Scan, line: number): void {
    const cond = this.expr(sc);
    for (const g of ['GOTOF', 'GOTOB', 'GOTOC', 'GOTO']) {
      if (sc.eatWord(g)) {
        const target = sc.ident() || sc.rest();
        if (cond) this.sGoto(g, target, line);
        return;
      }
    }
    if (cond) return;
    // 거짓: 짝 ELSE 다음(또는 ENDIF 다음)으로
    const e = this.matchForward(line, 'IF', ['ENDIF'], ['ELSE']);
    if (e < 0) {
      this.w.add('IF에 맞는 ENDIF가 없음 — 멈춤', line);
      this.ended = true;
    } else this.pc = e + 1;
  }

  private sFor(sc: Scan, line: number): void {
    const name = sc.ident();
    if (!name || !sc.eat('=')) throw new ExprError('FOR 변수 없음');
    const from = this.expr(sc);
    if (!sc.eatWord('TO')) throw new ExprError('FOR … TO 없음');
    const to = this.expr(sc);
    if (!this.forActive.has(line)) {
      this.forActive.add(line);
      this.sSet(name, from);
    }
    if ((this.sGet(name) ?? 0) > to + 1e-9) {
      this.forActive.delete(line);
      this.jumpPast(line, 'FOR', 'ENDFOR');
    }
  }

  private sGoto(kind: string, target: string, line: number): void {
    const t = this.findTarget(target.trim(), line, kind === 'GOTOF' ? 'F' : kind === 'GOTOB' ? 'B' : 'FB');
    if (t < 0) {
      if (kind === 'GOTOC') return;
      this.w.add(`${kind} ${target}: 표지가 없음 — 멈춤`, line);
      this.ended = true;
      return;
    }
    this.pc = t;
  }

  /** REPEAT 표지 [끝 표지] P=n — 구간을 n번 하고 REPEAT 다음 줄로 */
  private sRepeat(sc: Scan, kw: string, line: number): void {
    sc.eatWord(kw);
    const a = sc.ident();
    let b = '';
    let p = 1;
    for (;;) {
      if (sc.end()) break;
      if (sc.eatWord('P')) {
        sc.eat('=');
        p = Math.round(this.expr(sc));
      } else {
        const id = sc.ident();
        if (!id) break;
        b = id;
      }
    }
    const start = kw === 'REPEATB' ? this.findTarget(a, line, 'B') : (this.findTarget(a, line, 'B') >= 0 ? this.findTarget(a, line, 'B') : this.findTarget(a, line, 'F'));
    if (start < 0) {
      this.w.add(`REPEAT ${a}: 표지가 없음`, line);
      return;
    }
    let end = start;
    if (b) {
      end = this.findTarget(b, start, b === 'ENDLABEL' ? 'F' : 'F');
      if (end < 0) end = start;
    } else if (kw === 'REPEAT') {
      // 527차: 표지 하나 = 표지에서 다음 ENDLABEL까지, REPEAT 줄 앞에 ENDLABEL이 없으면 REPEAT 앞 줄까지(840Di sl 프로그래밍 설명서 기초 11/2006
      // 11.1절 427쪽 「If no ENDLABEL is found between the start label and the block with the REPEAT call, the loop ends before the REPEAT line」).
      // 전에는 표지 줄 하나만 되풀이해 구간의 이동이 한 번만 그려졌다
      const e = this.findTarget('ENDLABEL', start, 'F');
      if (start < line) end = e >= 0 && e < line ? e : line - 1;
      else if (e >= 0) end = e;
    }
    if (p <= 0) return;
    if (this.sStack.length >= 64) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    this.sStack.push({ kind: 'rep', ret: line + 1, start, end, reps: p, locals: null });
    this.pc = start;
  }

  private sDef(sc: Scan): void {
    const type = sc.ident();
    if (sc.peek() === '[') {
      // STRING[20] 꼴
      const e = sc.s.indexOf(']', sc.i);
      sc.i = e < 0 ? sc.s.length : e + 1;
    }
    if (!['REAL', 'INT', 'BOOL', 'CHAR', 'AXIS', 'STRING', 'FRAME'].includes(type)) throw new ExprError(`DEF ${type}`);
    const numeric = type === 'REAL' || type === 'INT' || type === 'BOOL' || type === 'CHAR';
    for (;;) {
      const name = sc.ident();
      if (!name) break;
      if (sc.peek() === '[') {
        const e = sc.s.indexOf(']', sc.i);
        sc.i = e < 0 ? sc.s.length : e + 1;
        this.w.add(`배열 변수 ${name}[…]는 읽지 않음`);
      }
      let v = 0;
      let text = '';
      if (sc.eat('=')) {
        if (numeric) v = this.expr(sc);
        else text = sc.str() ?? '';
      }
      if (type === 'STRING') this.strVars.set(name, text);
      if (numeric) {
        const top = this.sStack[this.sStack.length - 1];
        if (top && top.kind === 'sub' && top.locals) top.locals.set(name, type === 'INT' ? Math.trunc(v) : v);
        else this.vars.set(name, type === 'INT' ? Math.trunc(v) : v);
      }
      if (!sc.eat(',')) break;
    }
  }

  // ── 부프로그램 ──
  /** name 부프로그램을 reps번 부른다. 못 찾으면 경고 */
  private callSub(name: string, reps: number, args: (number | undefined)[], line: number, modal: boolean): void {
    const sec = this.sections.get(name) ?? this.sections.get(name.replace(/^L0*(\d+)$/, 'L$1'));
    if (!sec) {
      this.missingProgram(name, `부프로그램 ${name}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
      return;
    }
    if (reps <= 0) return;
    if (this.sStack.length >= 64) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    // 569차: 전에는 부른 쪽 변수가 그대로인 것을 말하지 않았다
    if (sec.byRef) this.w.add(`${name}의 VAR 매개변수는 값만 넘김 — 부른 쪽 변수는 바뀌지 않음`, line);
    const locals = this.vmap<string, number>();
    sec.params.forEach((p, k) => locals.set(p, args[k] ?? 0));
    this.sStack.push({ kind: 'sub', ret: this.pc, start: sec.line + 1, reps, locals, modal });
    this.pc = sec.line + 1;
  }

  /** RET·M17·부프로그램 끝 */
  private subReturn(line: number): void {
    // 구간 반복 안에서 돌아가면 그 반복도 끝
    while (this.sStack.length && this.sStack[this.sStack.length - 1]!.kind === 'rep') this.sStack.pop();
    const f = this.sStack[this.sStack.length - 1];
    if (!f) {
      // 주 프로그램의 RET·M17 = 끝
      if (line >= 0) this.ended = true;
      return;
    }
    if (f.reps > 1) {
      f.reps--;
      this.pc = f.start;
      return;
    }
    this.sStack.pop();
    this.pc = f.ret;
    f.after?.();
    // 628차: 되풀이하는 구간이 부르는 줄에서 끝나면 돌아온 뒤가 구간의 끝이다. 전에는 구간을 지나쳐 REPEAT를 다시 만나, 적은 것보다 여러 번 돌았다
    this.afterLine(f.ret - 1);
  }

  private inModalCall(): boolean {
    return this.sStack.some((f) => f.modal);
  }

  private sMcall(sc: Scan, line: number): void {
    if (sc.end()) {
      this.modalCall = null;
      return;
    }
    const name = sc.ident();
    if (sc.peek() === '(') {
      // 468차: 새 MCALL 줄은 앞 모달을 대신하려던 것 — 전에는 인자를 읽다 던지면(블록 잡기가 「읽을 수 없는 블록」으로 알림) 앞 모달 사이클이
      // 그대로 남아 뒤 자리마다 앞 사이클로 구멍을 그렸다. 인자를 읽기 전에 끄고, 읽히면 아래 갈래가 새로 정한다(모르는 이름 갈래와 같은 뜻)
      this.modalCall = null;
      const args = this.args(sc);
      // 443차: 모달로 받는 이름은 sCycle의 G 번호 표(CYCLE81~89·CYCLE840)와 같게 — 전에는 세 자리 CYCLE8xx(801·802·899 등)도 받아 자리마다 드릴을 알림 없이 그렸다
      if (/^CYCLE8[1-9]$|^CYCLE840$/.test(name)) this.modalCall = { kind: 'cycle', name, args };
      else if (this.sections.has(name)) this.modalCall = { kind: 'sub', name };
      else {
        this.w.add(`MCALL ${name}(…)은 지원하지 않음`, line);
        this.modalCall = null;
      }
      return;
    }
    this.modalCall = { kind: 'sub', name };
  }

  /**
   * ( 식, 빈칸, … ) — 빈 자리는 undefined. strs를 주면 글 값 자리("…" 또는 DEF STRING 변수 이름)의 글을 같은 차례에 적는다(44차 CYCLE95 NPP).
   * 주지 않으면 글 변수는 예전처럼 식으로 읽는다
   */
  private args(sc: Scan, strs?: (string | undefined)[]): (number | undefined)[] {
    const out: (number | undefined)[] = [];
    if (!sc.eat('(')) return out;
    if (sc.eat(')')) return out;
    for (;;) {
      sc.ws();
      const sv = strs ? /^([A-Z_][A-Z0-9_]*)\s*(?=[,)])/.exec(sc.s.slice(sc.i)) : null;
      if (sc.peek() === ',' || sc.peek() === ')') out.push(undefined);
      else if (sc.peek() === '"') {
        const s = sc.str();
        if (strs) strs[out.length] = s;
        out.push(undefined);
      } else if (sv && this.strVars.has(sv[1]!)) {
        sc.i += sv[0].length;
        strs![out.length] = this.strVars.get(sv[1]!);
        out.push(undefined);
      } else out.push(this.expr(sc));
      if (sc.eat(')')) break;
      if (!sc.eat(',')) throw new ExprError(', 없음');
    }
    return out;
  }

  // ── 프레임 ──
  private setFrame(m: Affine | null): void {
    this.frame = m;
    // 571차: CYCLE800 동안의 좌표는 기운 면 위라 회전축으로 또 감지 않는다(gcode.ts g682와 같음)
    this.holdRot(2, !!this.swivel);
    // 361차: CYCLE800 스윙 프레임은 시스템 프레임이라 프로그램 프레임 바깥(사이클 설명서 04/2006판 3-110쪽 — 회전 앞 기준점 = TRANS 꼴)
    const t = this.swivel ? (m ? composeAffine(this.swivel, m) : this.swivel) : m;
    this.progXf = t && !isIdentity(t) ? t : null;
    this.rebuildXf();
  }

  // ── 기울인 평면 CYCLE800(361차) ──
  // 근거: SINUMERIK 840D sl/840D/840Di sl 사이클 프로그래밍 설명서 04/2006판(6FC5398-3BP10-0BA0) 3.16절. 3-110쪽: 스윙은 회전 앞 기준점 이동(TRANS 꼴) →
  // 회전(AROT 꼴) → 회전 뒤 원점 이동(ATRANS 꼴), 작업물 X·Y·Z 기준, 이동·회전은 시스템 프레임(스윙 프레임)에 두고 프로그램 프레임은 쓰지 않음, 새 평면은
  // 프로그램 프레임을 지움. 3-114쪽: _ST 새 = 앞 스윙 프레임·프로그램 프레임을 지우고 새로, 더하기 = 앞 스윙 프레임에 더함(그 사이 프로그램 프레임도 스윙 프레임에).
  // 3-115쪽: 축별 = 차례대로 앞 회전에서 이어, 입체 각 = Z 둘레 뒤 Y 둘레(둘째는 첫째에서). 3-117쪽: CYCLE800()은 스윙 프레임을 지움, TCARR=0(자료 끄기)만으로는
  // WPFRAME이 남음. 3-120~3-121쪽: CYCLE800(_FR, _TC, _ST, _MODE, _X0, _Y0, _Z0, _A, _B, _C, _X1, _Y1, _Z1, _DIR, _FR_I) — _MODE 비트 7·6 00 축별·01 입체 각·
  // 10 투영 각, 비트 1·0·3·2·5·4 = 회전 1·2·3의 축(01 X·10 Y·11 Z — 보기 27 = zyx), _ST 일의 자리 0 새·1 더하기·백의 자리 1 공구 세우기, 입체 각 _A = Z 둘레·_B = Y 둘레.
  // 840D sl 프로그래밍 설명서 02/2011판(6FC5398-2BP40-1BA0) 820쪽: 회전 1 = _A·2 = _B·3 = _C, 비트 7·6 11 = 회전축 직접.
  // 정한 것(README 361차): 기계 꼴(_TC 스윙 자료)을 몰라 작업 좌표만 돌리고 후퇴(_FR)·회전축 움직임은 그리지 않음(_DIR·셈만도 같은 프레임), 더하기는 넣은 프로그램
  // 프레임을 지움(두 번 쓰지 않게), 입체 각은 G17만(설명서 글·그림이 G17), 투영 각·직접·공구 세우기·_TC "0"은 경고만(앞 평면 그대로)

  /** CYCLE800: 스윙 프레임을 바꾼다 — 인수 없으면 지움 */
  private cycle800(a: (number | undefined)[], tc: string | undefined, line: number): void {
    if (a.length === 0) {
      this.swivel = null;
      this.setPlane(null, false);
      this.setFrame(this.frame);
      return;
    }
    const v = (k: number): number => a[k] ?? 0;
    const st = Math.round(v(2));
    const mode = Math.round(v(3));
    const kind = (mode >> 6) & 3;
    let r: Affine | null = null;
    if (tc !== '0' && Math.floor(st / 100) % 10 !== 1) {
      if (kind === 0) {
        r = affine([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]);
        for (let k = 0; k < 3 && r; k++) {
          const ax = (mode >> (2 * k)) & 3;
          if (ax) r = composeAffine(r, rotAxis(ax - 1, v(7 + k)));
          else if (v(7 + k) !== 0) r = null;
        }
      } else if (kind === 1 && this.plane === 0) r = composeAffine(rotAxis(2, v(7)), rotAxis(1, v(8)));
    }
    // 580차: _DIR이 0이 아니면 회전축을 돌려 공구가 새 평면의 Z로 선다(0 = 셈만 — 3-112·3-113쪽). 적지 않았거나 _ST 만의 자리(돌리지 않음)를 쓴 꼴은 모른다고 본다(정한 것)
    const turn = a[13] === 0 ? false : a[13] === undefined || Math.floor(st / 10000) % 10 ? null : true;
    if (!r) {
      this.w.add('CYCLE800 기울인 평면은 지원하지 않음(변환 없이 그림)', line);
      if (tc !== '0') this.setPlane(undefined, turn && null);
      return;
    }
    const s = this.scale;
    const m = composeAffine(composeAffine(translateAffine([v(4) * s, v(5) * s, v(6) * s]), r), translateAffine([v(10) * s, v(11) * s, v(12) * s]));
    // 더하기 = 앞 스윙 프레임 · 그 사이 프로그램 프레임 · 새 몫, 새 = 새 몫만. 프로그램 프레임은 어느 쪽이든 지운다
    const prev = st % 10 === 1 ? (this.swivel && this.frame ? composeAffine(this.swivel, this.frame) : (this.swivel ?? this.frame)) : null;
    this.swivel = prev ? composeAffine(prev, m) : m;
    // G18·G19의 공구 축은 Z가 아니라 법선을 읽지 않는다
    if (this.plane) this.setPlane(undefined, turn && null);
    else this.setPlane(this.swivel, turn);
    this.setFrame(null);
    this.w.add('CYCLE800: 기계 꼴(스윙 자료 _TC)을 몰라 기울인 평면은 작업 좌표만 돌려 그림 — 후퇴(_FR)·회전축 움직임은 그리지 않음', line);
  }

  private sFrame(kw: string, sc: Scan): void {
    const vals: (number | undefined)[] = [undefined, undefined, undefined];
    let rpl: number | undefined;
    while (!sc.end()) {
      const c = sc.peek();
      if (c === 'X' || c === 'Y' || c === 'Z') {
        sc.i++;
        const a = AX.indexOf(c);
        if (sc.eat('=')) vals[a] = this.expr(sc);
        else {
          // 403차: 축 낱말 뒤 수가 없으면(`TRANS X Y10`·= 없는 `XR1`) `?? 0`으로 경고 없이 0을 넣어 이동·회전이 빠지고
          // SCALE은 「배율 0」으로 잘못 알렸다 — 알 수 없는 글자처럼 읽을 수 없는 블록으로 알리고 프레임을 바꾸지 않는다
          // 403차(리드): MIRROR·AMIRROR는 값을 쓰지 않고 적힌 축만 뒤집으므로(설명서 꼴 `MIRROR X0`의 0은 무시) 값 없는 `MIRROR X`도
          // 옛 동작 그대로 그 축 대칭 — 값이 그림을 바꾸는 이동·회전·배율만 알린다
          const n = sc.number();
          if (n === undefined && kw !== 'MIRROR' && kw !== 'AMIRROR') throw new ExprError('수가 아님');
          vals[a] = n ?? 0;
        }
        continue;
      }
      const id = sc.ident();
      if (id === 'RPL' && sc.eat('=')) {
        rpl = this.expr(sc);
        continue;
      }
      if (!id) throw new ExprError(`알 수 없는 글자 '${c}'`);
      if (sc.eat('=')) this.expr(sc);
    }
    const sc3 = this.scale;
    const none = vals.every((v) => v === undefined) && rpl === undefined;
    let m: Affine;
    switch (kw) {
      case 'TRANS':
      case 'ATRANS':
        m = affine([1, 0, 0, 0, 1, 0, 0, 0, 1], vals.map((v) => (v ?? 0) * sc3));
        break;
      case 'ROT':
      case 'AROT': {
        if (rpl !== undefined) m = rotAbout(ZERO3, rpl, this.plane);
        else {
          // RPY: Z → Y → X 차례(프로그램 좌표 → 작업 좌표 R = Rz·Ry·Rx)
          m = affine([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]);
          if (vals[0]) m = composeAffine(rotAbout(ZERO3, vals[0], 2), m);
          if (vals[1]) m = composeAffine(rotAbout(ZERO3, vals[1], 1), m);
          if (vals[2]) m = composeAffine(rotAbout(ZERO3, vals[2], 0), m);
        }
        break;
      }
      case 'ROTS':
      case 'AROTS':
        m = solidRot(vals);
        break;
      case 'SCALE':
      case 'ASCALE':
        m = diagAbout(ZERO3, vals.map((v) => v ?? 1));
        break;
      default:
        m = diagAbout(ZERO3, vals.map((v) => (v !== undefined ? -1 : 1)));
    }
    if (kw.startsWith('A')) this.setFrame(this.frame ? composeAffine(this.frame, m) : m);
    else this.setFrame(none ? null : m);
  }

  // ── 블록 ──
  /** 633차: 마지막 T를 적은 뒤(그 블록까지) D를 적었는가 */
  private sEdge = false;
  /** 636차: 이 줄이 돌기 앞까지 공구를 바꾼 수 */
  private sFrom = 0;
  /** 636차: 이 줄에서 공구를 바꾸고 D를 적지 않았으면 벌써 첫 날이다(dNum은 줄이 끝난 뒤에 되돌린다) */
  protected override edgeNow(): number {
    return this.toolChanges !== this.sFrom && !this.sEdge ? 1 : super.edgeNow();
  }
  /** 631차: 주도 주축(SETMS)의 번호. 아직 모르면 null */
  private master: number | null = null;
  /** 주도 주축이 아닌 주축마다의 회전수와 도는 쪽(M3 · M4, 섰으면 0), 최고 회전수(633차 — LIMS는 그때의 주도 주축의 것이다) */
  private spindles = new Map<number, { speed: number; dir: number; lims: number }>();
  /** SETMS(n): S · M3 · 회전당 이송은 이제 n번 주축의 것이다. 전에는 「부프로그램 SETMS를 찾지 못함」이라 하고, S1=1500 M1=3을 버려 회전당 이송의 시간이 빠졌다 */
  private setMaster(n: number): void {
    const was = this.master ?? 1;
    this.master = n;
    if (n === was) return;
    this.spindles.set(was, { speed: this.speed, dir: this.spindleDir, lims: this.lims });
    const to = this.spindles.get(n) ?? { speed: 0, dir: 0, lims: 0 };
    this.speed = to.speed;
    this.spindleDir = to.dir;
    if (this.lims !== to.lims) {
      this.lims = to.lims;
      this.capRpm();
    }
  }

  private toolNumber(name: string): number {
    if (/^\d+$/.test(name)) return +name;
    let n = this.toolByName.get(name);
    if (n === undefined) {
      n = 100000 + this.toolByName.size;
      this.toolByName.set(name, n);
      this.addToolInfo(n, name);
      this.setToolInfo(n, { name });
    }
    return n;
  }

  /**
   * 한 번만 알림 — 539차부터 29군 기본값(noteDiamDefault — 자리가 아니라 프로그램 전체의 가정)만. 낱말·사이클·시스템 변수 무시함, G500, CYCLE800, 부드러운 접근·이탈 등은
   * 난 줄마다 w.add(ISO 「읽을 수 없는 블록」·「회전축(A·B·C)은 무시함」과 같은 꼴 — 경고 모음이 같은 글을 묶어 「모두 N번」과 난 줄들을 남긴다). 전에는 낱말마다 처음 줄만 남아
   * 둘째 BSPLINE·둘째 그리지 않은 사이클로 갈 길(경고 다시 누르기·코드 줄 앞 표시)이 없었다
   */
  private warnOnce(key: string, msg: string, line: number): void {
    if (this.warnedWord.has(key)) return;
    this.warnedWord.add(key);
    this.w.add(msg, line);
  }

  private sBlock(sc: Scan, line: number, comment: string): void {
    const words: Word[] = [];
    const gs: number[] = [];
    const ms: number[] = [];
    const idents: string[] = [];
    const calls: { name: string; args: (number | undefined)[]; strs: (string | undefined)[] }[] = [];
    let lCall: string | undefined;
    let pRep: number | undefined;
    while (!sc.end()) {
      const c = sc.peek();
      this.logTok = sc.i;
      if (/[A-Z_$]/.test(c)) {
        const nx = sc.s[sc.i + 1] ?? '';
        // 한 글자 주소 + 수(G01·X10·L100·T1), 또는 R1= 꼴 변수·X1= 꼴 주소
        if (/[A-Z]/.test(c) && /[0-9.+\-]/.test(nx)) {
          const ext = /^([A-Z])(\d+)\s*=(?!=)/.exec(sc.s.slice(sc.i));
          if (ext) {
            sc.i += ext[0].length;
            this.assignOrAddr(ext[1]! + ext[2]!, sc, words, line);
            continue;
          }
          const at = ++sc.i;
          const v = sc.number();
          if (v === undefined) throw new ExprError(`${c} 뒤에 수 없음`);
          if (c === 'G') gs.push(v);
          else if (c === 'M') ms.push(v);
          // 528차: L 부르기는 적은 숫자 그대로의 이름(L0001 — 같은 글의 %_N_L0001_SPF·함께 연 L0001.SPF). 전에는 수로 읽어 L1만 찾아 「찾지 못함」으로 이동이 빠졌다
          else if (c === 'L') {
            const t = sc.s.slice(at, sc.i).trim();
            lCall = /^\d+$/.test(t) ? t : String(Math.round(v));
          }
          else if (c === 'P') pRep = v;
          else if (c === 'N') {
            /* 가운데 N은 무시 */
          } else words.push({ name: c, value: v });
          continue;
        }
        const id = sc.ident();
        sc.ws();
        if (sc.s[sc.i] === '=' && sc.s[sc.i + 1] !== '=') {
          sc.i++;
          this.assignOrAddr(id, sc, words, line);
          continue;
        }
        if (id === 'R' && sc.peek() === '[') {
          sc.i++;
          const k = Math.round(this.expr(sc));
          if (!sc.eat(']') || !sc.eat('=')) throw new ExprError('R[…] = 없음');
          const v = this.expr(sc);
          this.r.set(k, v);
          this.logSet(sc, `R${k}`);
          continue;
        }
        if (sc.peek() === '(') {
          const strs: (string | undefined)[] = [];
          if (id === 'FGROUP') {
            const names = sc.s.slice(sc.i + 1).split(')')[0]!.split(',').map((x) => x.trim()).filter(Boolean);
            this.sPath = names.length ? new Set(names) : null;
          }
          calls.push({ name: id, args: this.args(sc, id === 'CYCLE95' || id === 'CYCLE72' || id === 'CYCLE94' || id === 'CYCLE96' || id === 'CYCLE800' || id === 'CYCLE801' ? strs : undefined), strs });
          continue;
        }
        if (id === '_ZSD' && sc.peek() === '[') {
          // 사이클 설정 _ZSD[n] = 값(38차 — 포켓 사이클의 깊이 셈·기준점)
          sc.i++;
          const k = Math.round(this.expr(sc));
          if (!sc.eat(']') || !sc.eat('=')) throw new ExprError('_ZSD[…] = 없음');
          this.zsd.set(k, this.expr(sc));
          continue;
        }
        if (sc.peek() === '[' && (id === '$TC_DP6' || id === '$TC_DP15')) {
          this.tcdpAssign(id, sc, line);
          continue;
        }
        if (id === '$P_UIFR' && this.uifrAssign(sc)) continue;
        const po = id === 'PO' ? PO_HEAD.exec(sc.s.slice(sc.i)) : null;
        if (po) {
          // 다항식 보간 PO[축]=(끝점, a2, a3, …)(414차): 첫 값은 그 축의 끝점이라 축 좌표로 읽고(곧은 선), 계수 a2~는 읽고 버린다.
          // 축이 아닌 PO[PL]=(…)는 값만 버린다. 전에는 값 (…)을 식으로 읽다 쉼표에서 실패해 줄 끝까지 건너뛰어 같은 블록의 뒤 낱말을 잃었다
          sc.i += po[0].length;
          const ax = po[1]!;
          const v = this.expr(sc);
          while (sc.eat(',')) this.expr(sc);
          if (!sc.eat(')')) throw new ExprError(') 없음');
          if (/^[XYZABC]$/.test(ax)) words.push({ name: ax, value: v });
          this.w.add(`Siemens 낱말 '${id}'은(는) 무시함`, line);
          continue;
        }
        if (sc.peek() === '[') {
          // FA[X]=… 꼴: 값을 읽고 버린다.
          // 538차: 주축 위치 SPOS[n]=·SPOSA[n]=(n = 주축 번호)는 SPOS=·SPOSA=처럼 말없이 — 주축 정위치는 길을 바꾸지 않는다(M19와 같음). 전에는 이 꼴만 「무시함」
          // 542차: 배열 꼴 시스템 변수 대입($A_DBB[1]=1·$AC_MARKER[2]=…)은 $A_OUT=1처럼 「시스템 변수 … 대입은 무시함」(assignOrAddr — 전에는 「Siemens 낱말」)
          const e = sc.s.indexOf(']', sc.i);
          sc.i = e < 0 ? sc.s.length : e + 1;
          const ax = 'ABC'.indexOf(sc.s.slice(sc.s.lastIndexOf('[', sc.i) + 1, sc.i - 1).trim() || '?');
          const set = sc.eat('=');
          // 631차: 주축 번호를 적은 최고 회전수 LIMS[1]=2500 — 주도 주축의 것만 듣는다. 전에는 버려 10000rpm으로 셌다
          const spin = Number(/\[\s*(\d+)\s*\]\s*=\s*$/.exec(sc.s.slice(0, sc.i))?.[1] ?? 0);
          if (set && id === 'LIMS' && spin) {
            const v = Math.abs(this.expr(sc));
            if (spin === (this.master ??= spin)) {
              this.lims = v;
              this.capRpm();
            } else this.spindles.set(spin, { ...(this.spindles.get(spin) ?? { speed: 0, dir: 0 }), lims: v });
            continue;
          }
          if (set && id === 'FGREF' && ax >= 0) {
            const r = this.expr(sc);
            if (r > 0) this.sRef[ax] = r * (this.blockInch ? 25.4 : 1);
          } else if (set) this.skipValue(sc);
          if (set && id.startsWith('$')) this.w.add(`시스템 변수 ${id} 대입은 무시함`, line);
          else if (id !== 'SPOS' && id !== 'SPOSA') this.w.add(`Siemens 낱말 '${id}'은(는) 무시함`, line);
          continue;
        }
        idents.push(id);
        continue;
      }
      if (c === '"') {
        sc.str();
        continue;
      }
      throw new ExprError(`알 수 없는 글자 '${c}'`);
    }

    for (const c of calls) if (c.name === 'SETMS') {
      this.setMaster(Math.round(c.args[0] ?? 1));
      this.log?.main(Math.round(c.args[0] ?? 0));
    }
    if (idents.includes('SETMS')) {
      this.setMaster(1);
      this.log?.main(0);
    }
    // 631차: 주축을 번호로 적은 S1= · M1= — 주도 주축의 것은 S · M과 같고, 다른 주축의 것은 그 주축에 적어 둔다
    for (const { name, value: v } of words.slice()) {
      const w = /^([SM])(\d+)$/.exec(name);
      if (!w || v === undefined) continue;
      const n = Number(w[2]);
      // SETMS도 번호 없는 S · M도 아직 없으면 처음 부른 주축이 주도 주축이다(기계 데이터가 정하는 번호를 모른다)
      this.master ??= n;
      const mine = n === this.master;
      const kept = this.spindles.get(n) ?? { speed: 0, dir: 0, lims: 0 };
      if (w[1] === 'S') {
        if (mine) words.push({ name: 'S', value: v });
        else kept.speed = Math.abs(v);
      } else if (mine) ms.push(v);
      else if (v >= 3 && v <= 5) kept.dir = v === 5 ? 0 : v;
      if (!mine) this.spindles.set(n, kept);
    }
    if (this.master === null && (words.some((w) => w.name === 'S') || ms.some((m) => m === 3 || m === 4))) this.master = 1;
    const word = (n: string): Word | undefined => {
      for (let k = words.length - 1; k >= 0; k--) if (words[k]!.name === n) return words[k];
      return undefined;
    };
    // 29군 지름·반지름 지정(G 기능 — 같은 블록의 X부터, 설명서 173쪽 예 N10 G0 X0 Z0 DIAMON)
    for (const id of idents) if (DIAM_WORDS.has(id)) this.setDiam(id as Diam);
    // ── G 코드 고르기·바꾸기 ──
    const pass: number[] = [];
    let dwell = false;
    let refApproach = '';
    let poleMode = -1;
    let noMove = false;
    let spinLimit = false;
    let frameShift = -1;
    /** 475차: 이 블록의 부드러운 접근·이탈 G(없으면 -1) — 알림은 목표점을 셈한 뒤 */
    let smoothG = -1;
    this.rigidTap = false;
    for (const g of gs) {
      const gi = Math.round(g * 10);
      if (gi === 0 || gi === 10 || gi === 20 || gi === 30) {
        this.sMotion = gi;
        this.sCip = false;
        this.sCt = false;
        pass.push(g);
      } else if (gi === 40) dwell = true;
      else if (gi === 700 || gi === 7000) pass.push(20);
      else if (gi === 710 || gi === 7100) pass.push(21);
      else if (gi === 740 || gi === 750) refApproach = `G${g}`;
      else if (gi === 1100 || gi === 1110 || gi === 1120) poleMode = gi;
      else if (gi === 250 || gi === 260) {
        // 567차: G25·G26의 S는 주축 회전수가 아니라 최저·최고 회전수다(840D sl 설명서 「Programmable spindle speed limits」 — G26 S1400, 작업 영역 G25 X…의 X처럼 움직이지 않음).
        // 전에는 `G26 S3000`이 S1000을 3000으로(주속 일정이면 S200 m/분을 3000으로) 바꿔 그 뒤 회전당 이송의 시간이 셋으로 나뉘었다
        noMove = true;
        const s = words.find((w) => w.name === 'S')?.value;
        if (s !== undefined) {
          if (gi === 260) this.g26 = Math.abs(s);
          else this.g25 = Math.abs(s);
          this.capRpm();
          spinLimit = true;
        }
      }
      else if (gi === 580 || gi === 590) frameShift = gi;
      else if (gi === 1530) pass.push(53);
      else if (gi >= 5050 && gi <= 5990 && gi % 10 === 0) this.selectWcs(6 + (gi / 10 - 505), line);
      else if (gi === 5000 && this.reach) this.selectWcs(WCS_OFF, line);
      else if (gi === 5000) this.w.add('G500(설정 원점 끄기)은 첫 작업 좌표계와 같은 원점으로 그림', line);
      else if (gi === 3310 || gi === 3320 || gi === 630) {
        this.sMotion = 10;
        pass.push(1);
        // 523차: G331·G332(강성 탭)의 이송은 리드 I·J·K × 회전수 — G63은 F
        if (gi !== 630) this.rigidTap = true;
      } else if (gi === 340 || gi === 350) pass.push(33);
      else if (this.lathe && (gi === 960 || gi === 9610 || gi === 9620)) {
        // 524차: 이송 방식 — G96은 주속 일정 + 회전당(G95처럼), G961은 주속 일정 + 분당(G94처럼 — 검색 요지). 전에는 G94 뒤의 G96이 F를 분당으로 셌고 G961은 지원하지 않는 G
        // 528차: G962는 주속 일정 + 이송 방식은 그대로(Fundamentals 7.3절 89쪽 「feedrate type G94 or G95」). 전에는 지원하지 않는 G라 S200을 200rpm으로 셌다
        if (gi !== 9620) this.feedMode = gi === 960 ? 95 : 94;
        pass.push(96);
      } else if (this.lathe && (gi === 970 || gi === 9710 || gi === 9720 || gi === 9730)) {
        // 528차: G971은 G97처럼 주속 일정을 끄고 S를 다시 회전수로(Fundamentals 7.3절 89쪽 「After G97 (or G971)」) + 분당 이송(G94처럼 — 검색 요지).
        // 전에는 지원하지 않는 G라 뒤의 S1000을 주속(m/분)으로 셌다
        // 529차: G972(같은 쪽 「Deactivate constant cutting rate with feedrate type G94 or G95」 — 이송 방식 그대로)·G973(「… without activating spindle speed limitation」)도.
        // G973의 이송 방식은 글에 없어 G97처럼 그대로(531차에 고침 — 아래). 전에는 「지원하지 않는 G972」라 G96 뒤 `G972 S1000`의 S1000을 주속으로 세어 최고 회전수로 돌렸다
        // 531차: G97·G973은 회전당 이송(G95처럼) — G97은 G94·G95와 같은 G 무리 15(이송 방식)다. 840D sl NC programming(12/2019) 4.3.15절 1252쪽 표
        // 「G97 Revolutional feedrate and constant spindle speed (constant cutting rate OFF)」·「G973 Revolutional feedrate without spindle speed limitation …」,
        // 「G971 Linear feedrate and constant spindle speed」·「G972 Linear feedrate or revolutional feedrate and constant spindle speed」(그대로).
        // 전에는 G97이 이송 방식을 바꾸지 않아 G96 없이 `G94 … G97 S800` 뒤 F0.2를 분당으로 세었다(22 mm에 6,600초 — 8.25초여야). 같은 블록의 G94·G95가 이긴다
        if (gi !== 9720) this.feedMode = gi === 9710 ? 94 : 95;
        pass.push(97);
      } else if (this.lathe && (gi === 9420 || gi === 9520)) {
        // 531차: G942·G952는 주속 일정·회전수를 그대로 두고 이송 방식만 분당·회전당(같은 표 「Linear feedrate and constant cutting rate or constant spindle speed」·
        // 「Revolutional feedrate and constant cutting rate or constant spindle speed」). 전에는 「지원하지 않는 G942」
        this.feedMode = gi === 9420 ? 94 : 95;
      }
      else if ([1400, 1410, 1420, 1430, 1470, 1480, 2470, 2480, 3470, 3480].includes(gi)) {
        smoothG = g;
        this.sMotion = 10;
        pass.push(1);
      } else if (gi === 600 || gi === 90 || (gi >= 6410 && gi <= 6450) || (gi >= 6010 && gi <= 6030) || gi === 4500 || gi === 4510 || (gi >= 4600 && gi <= 4620) || gi === 3400 || gi === 3410 || gi === 2900 || gi === 2910 || gi === 50 || gi === 70 || gi === 40) {
        // 정확 정지·연속 경로·모서리·이송 모드: 모양은 그대로(607차: 가속을 넣은 시간은 G60 · G9에서 멈춘다)
        if (gi === 90) this.exactOnce = true;
        else if (gi === 600 || (gi >= 6410 && gi <= 6450)) {
          this.setExact(gi === 600, line);
          if (gi !== 600) this.sNear = gi === 6410;
          this.sWide = true;
        }
      } else {
        if (gi === 640) {
          this.sNear = false;
          this.sWide = true;
        }
        pass.push(g);
      }
    }
    // 608차: G641은 블록의 끝에서 ADIS(급속은 ADISPOS) 안에서만 둥글린다. 적지 않았으면(0) G64와 같다(840D sl 프로그래밍 설명서 01/2015, 297쪽
    // 「If ADIS/ADISPOS is not programmed, a value of "zero" applies」). G642 ~ G645의 폭은 기계 자료(MD33100)라 넣은 폭을 쓴다
    if (this.sWide) this.setWidth(line, -1, ...(this.sNear ? this.sAdis : ([0, 0] as const)));
    this.sWide = false;

    // 같은 블록의 모드(G90/G91·평면·단위)는 목표점을 셈하기 전에(Runner.exec도 다시 건다)
    for (const g of pass) {
      const gi = Math.round(g * 10);
      if (gi === 900) this.absolute = true;
      else if (gi === 910) this.absolute = false;
      else if (gi === 170 || gi === 180 || gi === 190) this.plane = ((gi - 170) / 10) as 0 | 1 | 2;
      else if (gi === 200 || gi === 210) {
        this.blockInch = gi === 200;
        this.updateScale();
      }
    }
    if (pRep === undefined && word('P')?.value !== undefined) pRep = word('P')!.value;
    const [a0, a1] = PLANE_AXES[this.plane]!;

    if (dwell) {
      // G4 F = 초, G4 S = 주축 회전 수
      const f = word('F');
      const s = word('S');
      if (f?.value !== undefined) this.dwell(f.value);
      else if (s?.value !== undefined && this.speed > 0) this.dwell((s.value / this.speed) * 60);
      return;
    }

    // 572차: 기계 회전축 주소 A1·B1·C1은 감는 동안의 G74에서만 읽는다
    // 577차: 공구 방향 벡터 A3·B3·C3(적지 않은 성분은 0 — 840D sl 프로그래밍 설명서의 검색 요지). 578차: 재생하는 공구를 그 방향으로 기울인다.
    // 하나만 적었으면 셋째 C축(C3=90)처럼 축 이름일 수도 있어 벡터로 보지 않고 알린다(정한 것)
    let vec = 0;
    // 579차: 각으로 적은 공구 방향 A2·B2·C2 — 오일러 각인지 RPY 각인지는 프로그램의 ORIEULER·ORIRPY(G군 50)를 따른다. 적지 않으면 기계 데이터가 정해 모른다
    for (const id of idents) if (/^ORI(?:EULER|RPY2?|VIRT[12])$/.test(id)) this.oriAngle = id;
    let ang2 = 0;
    for (const { name } of words) {
      if (/^[ABC]2$/.test(name)) ang2++;
      else if (/^[ABC]3$/.test(name)) vec++;
      else if (/^[ABC]1$/.test(name) && (refApproach !== 'G74' || !this.rotAxis)) this.w.add(`Siemens 낱말 '${name}'은(는) 무시함`, line);
    }
    if (vec && !(vec > 1 && this.logDir(['A3', 'B3', 'C3'].map((n) => word(n)?.value), line, this.xf)))
      for (const { name, value } of words) {
        if (!/^[ABC]3$/.test(name)) continue;
        this.w.add(`Siemens 낱말 '${name}'은(는) 무시함`, line);
        // 581차: 벡터라면 기울었다(C3 하나는 똑바로 선 벡터이거나 축 이름이다)
        if (name !== 'C3' && value) this.losePose(line);
      }
    if (ang2 && !vec) {
      const v = orientOf(this.oriAngle, word('A2')?.value, word('B2')?.value, word('C2')?.value);
      if (v) this.logDir(v, line, this.xf);
      else {
        for (const { name } of words) if (/^[ABC]2$/.test(name)) this.w.add(`Siemens 낱말 '${name}'은(는) 무시함`, line);
        if (/^ORI(?:EULER|RPY)$/.test(this.oriAngle)) this.loseDir(line);
        else this.losePose(line);
      }
    }
    // 기계 원점·고정점 접근(G74·G75): 기계 좌표 쪽 이동 규칙
    if (refApproach) {
      let mask = 0;
      for (let a = 0; a < 3; a++) if (word(`${AX[a]}1`) || word(AX[a]!)) mask |= 1 << a;
      // 572차: 회전축 기준점(828D 프로그래밍 설명서 G74 — 「A1, B1, C1 … Search for reference for rotary axes」, `G74 X1=0 … A1=0`)은 0도로 돈다.
      // 전에는 A1=0만 적은 줄이 축 낱말 없는 줄처럼 공구 축을 안전 높이로 올리고 각은 그대로였다
      const turn = [0, 1, 2].map((k) => !!(word(`${'ABC'[k]}1`) || word('ABC'[k]!)));
      if (!mask && !turn.includes(true)) mask = 7;
      if (mask && this.reach && refApproach === 'G74') {
        const home = [0, 1, 2].map((a) => (mask & (1 << a) ? this.reach!.home(a) : this.pos[a]!));
        this.emit(MOVE_RAPID, home[0]!, home[1]!, home[2]!, line);
      } else if (mask) this.machineEstimate(mask, line, refApproach);
      if (refApproach === 'G74' && this.rotAxis && turn.includes(true)) {
        this.angTo = this.ang.map((v, k) => (turn[k] ? 0 : v));
        this.emit(MOVE_RAPID, this.pos[0]!, this.pos[1]!, this.pos[2]!, line);
        this.finishAng();
      }
      // 633차: 같은 블록의 M · S · T는 듣는다. 전에는 여기서 끝내 `G75 X1=0 Z1=0 M30`의 M30을 버리고, 그 뒤에 둔 윤곽의 줄까지 이동으로 그렸다
      noMove = true;
    }

    // 극(G110·G111·G112): 이 블록의 평면 좌표는 극 위치
    if (poleMode >= 0) {
      const cur = this.progPos();
      const sc0 = this.axScale;
      const wu = word(AX[a0]!);
      const wv = word(AX[a1]!);
      const base = poleMode === 1100 ? [cur[a0]!, cur[a1]!] : poleMode === 1120 ? [this.pole[0]!, this.pole[1]!] : [0, 0];
      // G110·G112는 앞 자리·앞 극에서 증분(DIAM90이면 X 반지름), G111은 절대
      const ps = (w: Word | undefined, a: number): number => (a === 0 ? this.xs(w?.dia, poleMode !== 1110) : sc0[a]!);
      this.pole = [base[0]! + (wu?.value ?? 0) * ps(wu, a0), base[1]! + (wv?.value ?? 0) * ps(wv, a1)];
      if (poleMode === 1110 && !wu && !wv) this.pole = [0, 0];
      // 390차: 한 블록 낱말 수는 파일이 정한다 — splice 펼침 인자(Safari 65,536개 한도) 대신 비우고 다시 채움
      const kept = words.filter((w) => w.name !== AX[a0] && w.name !== AX[a1]);
      words.length = 0;
      pushAll(words, kept);
    }

    // G58·G59: 축별 프로그램 원점 이동(대체·더하기)
    if (frameShift >= 0) {
      const t = [0, 0, 0];
      let any = false;
      for (let a = 0; a < 3; a++) {
        const w0 = word(AX[a]!);
        if (w0?.value !== undefined) {
          t[a] = w0.value * this.scale;
          any = true;
        }
      }
      if (any) {
        const m = affine([1, 0, 0, 0, 1, 0, 0, 0, 1], t);
        if (frameShift === 590 || !this.frame) this.setFrame(this.frame ? composeAffine(this.frame, m) : m);
        else {
          // G58: 이동 성분만 바꾼다
          const f = new Float64Array(this.frame);
          for (let a = 0; a < 3; a++) if (word(AX[a]!)) f[9 + a] = t[a]!;
          this.setFrame(f);
        }
      }
      noMove = true;
    }

    this.logPolar = !!(word('AP') || word('RP'));
    const cutter = word('D')?.value;
    // 날 번호가 길이 보정을 정한다: 보정을 켜지 않은 이동에서도 견줄 수 있게
    if (cutter !== undefined) this.log?.word(line, `D${cutter}`);
    if (this.log) this.logWords(line, gs, ms, idents, calls.map((c) => c.name), lCall !== undefined);

    // ── 목표점(프로그램 좌표) ──
    const cur = Array.from(this.progPos());
    const incMode = (w: Word): boolean => (w.mode === 'IC' ? true : w.mode === 'AC' ? false : !this.absolute);
    const end = cur.slice();
    let moveAxes = 0;
    if (!noMove)
      for (let a = 0; a < 3; a++) {
        const w0 = word(AX[a]!);
        if (w0?.value === undefined) continue;
        if (a === 0 && w0.dia === undefined) this.noteDiamDefault(line);
        const v = w0.value * (a === 0 ? this.xs(w0.dia, incMode(w0)) : this.axScale[a]!);
        end[a] = incMode(w0) ? cur[a]! + v : v;
        moveAxes |= 1 << a;
      }
    // 극좌표 AP·RP
    const wAp = word('AP');
    const wRp = word('RP');
    if (!noMove && (wAp || wRp)) {
      if (wAp?.value !== undefined) this.ap = wAp.mode === 'IC' ? this.ap + wAp.value : wAp.value;
      if (wRp?.value !== undefined) this.rp = wRp.mode === 'IC' ? this.rp + wRp.value * this.scale : wRp.value * this.scale;
      end[a0] = this.pole[0]! + this.rp * Math.cos(this.ap * DEG);
      end[a1] = this.pole[1]! + this.rp * Math.sin(this.ap * DEG);
      moveAxes |= (1 << a0) | (1 << a1);
    }
    // 569차: 각으로 준 직선 — 「The end point is defined through specification of the angle ANG and one of the two coordinates X2 or Z2」(840Di sl 프로그래밍 설명서 11/2006판 159쪽).
    // 각은 평면 첫 축에서 잰다(CYCLE72·95 윤곽의 ANG와 같게). 전에는 ANG을 모르는 변수로 보고 말없이 버려 적은 축만 움직였다
    const wAng = word('ANG') ?? word('ANG1') ?? word('ANG2');
    if (wAng?.value !== undefined) {
      const cs = Math.cos(wAng.value * DEG);
      const sn = Math.sin(wAng.value * DEG);
      const has = (moveAxes >> a0) & 1;
      const has1 = (moveAxes >> a1) & 1;
      const line1 = (this.sMotion === 0 || this.sMotion === 10) && !this.sCip && !this.sCt && !idents.includes('CIP') && !idents.includes('CT');
      let ok = line1 && !wAp && !wRp;
      if (ok && has !== has1) {
        if ((ok = Math.abs(has ? cs : sn) > 1e-9)) {
          if (has) end[a1] = cur[a1]! + ((end[a0]! - cur[a0]!) * sn) / cs;
          else end[a0] = cur[a0]! + ((end[a1]! - cur[a1]!) * cs) / sn;
        }
      } else if (ok && has) {
        // 두 직선의 둘째 블록(X Z ANG): 앞 블록이 만나는 점까지 갔으면 각은 이미 맞다
        const du = end[a0]! - cur[a0]!;
        const dv = end[a1]! - cur[a1]!;
        ok = Math.abs(du * sn - dv * cs) <= 1e-3 * Math.hypot(du, dv) && du * cs + dv * sn > 0;
      } else if (ok) {
        // 570차: 두 직선 — 첫 블록은 각만, 끝점은 다음 블록에 각과 함께(840Di sl 프로그래밍 설명서 11/2006판 160·161쪽 「N20 ANG1=148.65 CHR=5.5 / N30 X85 Z40 ANG2=100」 — 이름은 ANG=이거나 이 예처럼 ANG1=·ANG2=).
        // 첫 직선의 끝은 두 직선이 만나는 점이다. 전에는 알리고 첫 블록을 버려 모서리 없이 끝점으로 곧게 갔다
        const nx = this.angNext(line, a0, a1);
        const c2 = nx ? Math.cos(nx[2] * DEG) : 0;
        const s2 = nx ? Math.sin(nx[2] * DEG) : 0;
        const det = cs * s2 - c2 * sn;
        const du = nx ? nx[0] - cur[a0]! : 0;
        const dv = nx ? nx[1] - cur[a1]! : 0;
        const s = (du * s2 - c2 * dv) / det;
        ok = Math.abs(det) > 1e-9 && s > 0 && (cs * dv - sn * du) / det > 0;
        if (ok) {
          end[a0] = cur[a0]! + s * cs;
          end[a1] = cur[a1]! + s * sn;
        }
      }
      if (ok) moveAxes |= (1 << a0) | (1 << a1);
      // ANG1·ANG2는 다른 파일에서 정의한 변수일 수도 있다 — 두 직선이 아니고 축도 없으면 전처럼 대입
      else if (wAng.name !== 'ANG' && !has && !has1) this.vars.set(wAng.name, wAng.value);
      else this.w.add('ANG은 한 축만 적은 직선이나, 다음 블록에 끝점과 각이 있는 두 직선에서만 읽음 — 무시함', line);
    }
    // 475차: 부드러운 접근·이탈(G140~G143·G147·G148·G247·G248·G347·G348) 알림은 목표점을 안 뒤 그 직선이 한도 안일 때만
    // (421차 CIP 꼴 — 화면 끝점으로 lineFits, emit과 같은 문턱) — 넘쳐 그리지 않으면 BAD_COORD 하나만.
    // (539차부터 줄마다 — 넘친 블록은 알리지 않고 한도 안 블록마다)
    if (smoothG >= 0) {
      const g = smoothG;
      const d = [0, 0, 0];
      this.toDisplay(end, d);
      if (this.lineFits(d[0]!, d[1]!, d[2]!)) this.w.add(`G${g}(부드러운 접근·이탈)은 끝점까지 이송 직선으로 그림`, line);
    }

    // ── 원호 꼴 바꾸기 ──
    let motionOut = -1;
    let center: number[] | null = null;
    let radiusR: number | undefined;
    if (idents.includes('CIP')) {
      this.sCip = true;
      this.sCt = false;
      this.sMotion = 25;
    } else if (idents.includes('CT')) {
      // 앞 요소에 접하는 원호(끝점만 줌) — Runner에는 이송 직선으로 넘기고 그리는 자리에서 원호로 바꾼다(tangentArc)
      this.sCt = true;
      this.sMotion = 10;
      this.sCip = false;
    }
    if (this.sCt) motionOut = 10;
    const isArc = this.sMotion === 20 || this.sMotion === 30;
    if (this.sCip && moveAxes) {
      const mid = cur.slice();
      let gotMid = false;
      for (let a = 0; a < 3; a++) {
        const w0 = word(`${CENTER[a]}1`);
        if (w0?.value === undefined) continue;
        // 중간점은 자리(X와 같은 지름·반지름 규칙)
        const v = w0.value * (a === 0 ? this.xs(w0.dia, incMode(w0)) : this.axScale[a]!);
        mid[a] = incMode(w0) ? cur[a]! + v : v;
        gotMid = true;
      }
      const c = gotMid ? circle3(cur, mid, end, a0, a1) : null;
      if (!c) {
        // 421차: 「직선으로 그림」은 그 직선이 한도 안일 때만(화면 끝점으로 lineFits — emit과 같은 문턱) — 넘쳐 그리지 않으면 BAD_COORD 하나만
        const d = [0, 0, 0];
        this.toDisplay(end, d);
        if (this.lineFits(d[0]!, d[1]!, d[2]!))
          this.w.add(gotMid ? 'CIP 세 점이 한 직선 위 — 직선으로 그림' : 'CIP에 중간점(I1·J1·K1)이 없음 — 직선으로 그림', line);
        motionOut = 10;
      } else {
        motionOut = c.ccw ? 30 : 20;
        center = [0, 0, 0];
        center[a0] = c.cu;
        center[a1] = c.cv;
      }
    } else if (isArc) {
      const ar = word('AR');
      const cr = word('CR');
      if (ar?.value !== undefined) {
        const hasC = !!(word(CENTER[a0]!) || word(CENTER[a1]!));
        const ccw = this.sMotion === 30;
        if (hasC && !(moveAxes & ((1 << a0) | (1 << a1)))) {
          // 중심 + 여는 각 → 끝점
          const cu = this.centerValue(word(CENTER[a0]!), cur[a0]!, a0);
          const cv = this.centerValue(word(CENTER[a1]!), cur[a1]!, a1);
          const t = Math.atan2(cur[a1]! - cv, cur[a0]! - cu) + (ccw ? 1 : -1) * ar.value * DEG;
          const r = Math.hypot(cur[a0]! - cu, cur[a1]! - cv);
          end[a0] = cu + r * Math.cos(t);
          end[a1] = cv + r * Math.sin(t);
          moveAxes |= (1 << a0) | (1 << a1);
          center = [0, 0, 0];
          center[a0] = cu;
          center[a1] = cv;
        } else if (moveAxes) {
          // 끝점 + 여는 각 → 반지름(180도 넘으면 음수)
          const d = Math.hypot(end[a0]! - cur[a0]!, end[a1]! - cur[a1]!);
          const s = Math.sin((ar.value * DEG) / 2);
          if (d > 0 && Math.abs(s) > 1e-12) radiusR = ((d / 2 / Math.abs(s)) * (ar.value > 180 ? -1 : 1)) / this.scale;
        }
      } else if (cr?.value !== undefined) radiusR = cr.value;
      else if ((wAp || wRp) && !CENTER.some((c) => word(c))) {
        // 523차: 극좌표 원호 G2·G3 AP= RP= — 「The pole lies at the circle center. The polar radius corresponds to the circle radius.」
        // (SINUMERIK 840D sl Fundamentals 「Circular interpolation with polar coordinates (G2/G3, AP, RP)」)
        center = [0, 0, 0];
        center[a0] = this.pole[0]!;
        center[a1] = this.pole[1]!;
      }
    }

    // ── Runner 블록 ──
    const b = this.sBlk;
    b.reset();
    if (comment) b.comments.push(comment);
    for (const g of pass) b.set(6, g, true);
    if (motionOut >= 0 && !pass.some((g) => [0, 1, 2, 3].includes(g))) b.set(6, motionOut / 10, true);
    else if (this.sCip && motionOut < 0 && moveAxes) b.set(6, 1, true);
    let ret = false;
    let endProg = false;
    const inSub = this.sStack.some((f) => f.kind === 'sub');
    for (const m of ms) {
      if (m === 17) ret = true;
      else if ((m === 2 || m === 30) && inSub) ret = true;
      else if (m === 2 || m === 30) endProg = true;
      else b.set(12, m, true);
    }
    if (!noMove) {
      if (center) {
        for (let a = 0; a < 3; a++) {
          if (moveAxes & (1 << a)) {
            b.set(LET(AX[a]!), end[a]! / this.axScale[a]!, true);
            b.axAbs |= 1 << a;
          }
        }
        b.set(LET(CENTER[a0]!), center[a0]! / this.scale, true);
        b.set(LET(CENTER[a1]!), center[a1]! / this.scale, true);
        b.cAbs |= (1 << a0) | (1 << a1);
      } else {
        for (let a = 0; a < 3; a++) {
          if (!(moveAxes & (1 << a))) continue;
          b.set(LET(AX[a]!), end[a]! / this.axScale[a]!, true);
          b.axAbs |= 1 << a;
        }
        if (isArc && radiusR === undefined)
          for (let a = 0; a < 3; a++) {
            const w0 = word(CENTER[a]!);
            if (w0?.value === undefined) continue;
            b.set(LET(CENTER[a]!), w0.value * this.cMul(w0, a), true);
            if (w0.mode === 'AC') b.cAbs |= 1 << a;
          }
        if (radiusR !== undefined) b.set(LET('R'), radiusR, true);
        // 523차: 나사 이동(G33~G35·G331·G332)의 리드 — 깎는 축의 K·I·J(부호는 왼 나사)
        const lead = isArc ? undefined : (word('K') ?? word('I') ?? word('J'))?.value;
        if (lead !== undefined) b.set(LET('K'), lead, true);
      }
      for (const n of ['A', 'B', 'C']) {
        const w0 = word(n);
        if (w0?.value === undefined) continue;
        let v = w0.value;
        if (w0.mode) {
          // 571차: 회전축의 IC는 지금 각에서, 나머지는 G90·G91과 상관없이 절대 각 — DC 가까운 쪽·ACP + 쪽·ACN - 쪽으로 돌아 그 각에 선다. 전에는 함수를 버려
          // `A=IC(-45)`가 -45도로, `A=DC(350)`이 350도를 다 돌아 갔다
          const k = LET(n);
          const now = (this.rotAxis ? this.ang : this.turnAt)[k]!;
          const d = (((v - now) % 360) + 360) % 360;
          if (w0.mode === 'IC') {
            v += now;
            this.turnRel |= 1 << k;
          }
          else if (/^C?DC$/.test(w0.way!)) v = now + (d > 180 ? d - 360 : d);
          else if (/P$/.test(w0.way!)) v = now + d;
          else if (/N$/.test(w0.way!)) v = now + (d ? d - 360 : 0);
          b.axAbs |= 8 << k;
        }
        b.set(LET(n), v, true);
      }
      const turn = word('TURN');
      if (turn?.value !== undefined && isArc) b.set(LET('P'), turn.value + 1, true);
    }
    for (const n of ['F', 'S', 'D']) {
      let v = word(n)?.value;
      if (n === 'S') {
        if (spinLimit) continue;
        // 회전수로 읽는 S는 G25·G26 사이로(주속 일정의 S는 m/분)
        const css = pass.includes(96) || (this.css && !pass.includes(97));
        if (v !== undefined && !css && v !== 0) {
          if (this.g26 > 0) v = Math.min(v, this.g26);
          v = Math.max(v, this.g25);
        }
      }
      if (v !== undefined) b.set(LET(n), v, true);
    }
    const t = word('T');
    if (t) b.set(LET('T'), t.str !== undefined ? this.toolNumber(t.str) : (t.value ?? 0), true);
    const changes = (this.sFrom = this.toolChanges);
    if (cutter !== undefined) this.sEdge = true;
    else if (t) this.sEdge = false;
    const wRndm = word('RNDM');
    if (wRndm?.value !== undefined) this.sRndm = Math.max(0, wRndm.value);
    if (idents.includes('SUPA')) b.set(6, 53, true);
    this.reachSupd = idents.includes('SUPD');
    for (const id of idents) {
      // 581차: 좌표계를 공구에 맞춰 돌리는 낱말은 그리지 않는다 — 기운 공구에서 켜면 그 좌표가 어디인지 모른다
      if (/^(?:TOROT|TOFRAME|PAROT)/.test(id)) this.toolFrame(!id.endsWith('OF'));
      if (id === 'CIP' || id === 'CT' || id === 'SUPA' || IGNORE_WORDS.has(id)) continue;
      if (/^G\d/.test(id)) continue;
      if (this.sections.has(id)) continue;
      this.w.add(`Siemens 낱말 '${id}'은(는) 무시함`, line);
    }
    if (endProg) b.set(12, 30, true);
    this.tangentArc = this.sCt && moveAxes !== 0;
    if (b.words > 0 || b.comments.length) this.exec(b, line);
    // 633차: 공구를 바꾸고 D를 적지 않으면 첫 날(D1)이다(기계 데이터 MD20270의 공장 값). 전에는 앞 공구를 물리며 적은 D0이 남아, 다음 공구의 홈 사이클을 「D0이라 알람」으로 보고 그리지 않았다
    if (this.toolChanges !== changes && !this.sEdge) [this.dNum, this.dReg] = [-1, undefined];
    if (moveAxes) this.logEnd();
    // 608차: 회전축은 이 블록의 이동과 함께 다 돈다(뒤의 MCALL 사이클 앞에)
    this.spun();
    this.tangentArc = false;
    if (this.ended) return;
    // 569차: 모서리의 이송 — FRC는 그 모서리만, FRCM은 모달(0이면 끔). 둘 다 없으면 그 이동의 F(840D sl 설명서의 「Feedrate for radius and chamfer (modal)」 — 검색 요지).
    // 전에는 모르는 변수로 보고 말없이 버려 모서리를 F로 셌다
    const wFrcm = word('FRCM')?.value;
    if (wFrcm !== undefined) this.sFrcm = Math.max(0, wFrcm);
    const cornerF = (word('FRC')?.value || this.sFrcm) * (this.feedMode === 93 ? 1 : this.scale);
    // 이 블록 끝 모서리 다듬기(다음 직선·원호 이송과, 어느 조합이든): RND = 둥글리기 반지름, CHF = 모따기 선 길이,
    // CHR = 모서리에서 자르는 길이(원호 위는 현 길이), RNDM = 모달 둥글리기(직선·원호·CIP·CT 블록 모두)
    if (moveAxes !== 0) {
      const wRnd = word('RND');
      const wChf = word('CHF');
      const wChr = word('CHR');
      if (wRnd?.value !== undefined) this.requestCorner('round', wRnd.value * this.scale, line, this.plane, 'RND', cornerF);
      else if (wChf?.value !== undefined) this.requestCorner('chamferHyp', wChf.value * this.scale, line, this.plane, 'CHF', cornerF);
      else if (wChr?.value !== undefined) this.requestCorner('chamferLeg', wChr.value * this.scale, line, this.plane, 'CHR', cornerF);
      else if (
        this.sRndm > 0 &&
        (this.sMotion === 10 || this.sMotion === 20 || this.sMotion === 30 || this.sMotion === 25) &&
        this.lastSeg?.i === this.mb.count - 1 &&
        (this.lastSeg.kind === MOVE_FEED || this.lastSeg.kind === MOVE_ARC)
      )
        this.requestCorner('round', this.sRndm * this.scale, line, this.plane, 'RNDM', cornerF);
    }

    // ── 움직인 뒤: 사이클·패턴·부프로그램 ──
    // 571차: 회전축만 돌아도 이동 블록이다(MCALL 뒤 `A90`마다 구멍). 584차: 회전축을 감지 않아도
    const moved = moveAxes !== 0 || (!refApproach && ['A', 'B', 'C'].some((n) => word(n)?.value !== undefined));
    // 528차: 부프로그램 되풀이 P(1~9999 — 검색 요지)는 인수를 넘기는 꼴(PROC_A(5) P3)에도 — 전에는 인수 없는 이름·L 꼴만 P를 읽고 괄호 꼴은 한 번만 했다
    const reps = Math.max(1, Math.round(pRep ?? 1));
    for (const c of calls) {
      if (this.log && this.lathe && SIE_TURNS.has(c.name)) {
        const at = this.told([this.pos[0]!, this.pos[1]!, this.pos[2]!]);
        this.log.lathe(c.name, (this.known & 5) === 5 ? [at[0], at[2]] : null, this.axScale[0]! / this.scale, this.feed / this.feedDiv / (this.feedMode === 93 ? 1 : this.scale));
      }
      // 445차: 바로 부름도 sCycle의 G 번호 표(CYCLE81~89·CYCLE840)와 같게 — 전에는 `8\d`가 표에 없는 CYCLE80도 받아 알림 없이 CYCLE81 드릴로 그렸다(이제 아래 「지원하지 않음」 알림 길)
      if (/^CYCLE8[1-9]$|^CYCLE840$/.test(c.name)) this.sCycle(c.name, c.args, line);
      else if (c.name === 'HOLES1' || c.name === 'HOLES2' || c.name === 'CYCLE801') this.holes(c.name, c.args, line, c.strs[11]);
      else if (c.name === 'CYCLE832' || c.name === 'MSG' || c.name === 'SETAL') {
        /* 고속 가공 설정·글: 모양 없음 */
        if (c.name === 'CYCLE832') this.skipWidth(line);
      } else if (c.name === 'SETMS') {
        /* 블록의 처음에 바꿨다 */
      } else if (c.name === 'WORKPIECE') this.w.add('소재를 적은 WORKPIECE의 값은 읽지 않음 — 소재는 깎는 길에서 어림함', line);
      else if (c.name === 'CYCLE800') this.cycle800(c.args, c.strs[1], line);
      else if (this.sections.has(c.name)) this.callSub(c.name, reps, c.args, line, false);
      else if (c.name === 'POCKET1' || c.name === 'POCKET2' || c.name === 'POCKET3' || c.name === 'POCKET4') this.pocket(c.name, c.args, line);
      else if (c.name === 'SLOT1' || c.name === 'SLOT2' || c.name === 'LONGHOLE') this.slot(c.name, c.args, line);
      else if (c.name === 'CYCLE95') this.cycle95(c.args, c.strs[0], line);
      else if (c.name === 'CYCLE71') this.cycle71(c.args, line);
      else if (c.name === 'CYCLE72') this.cycle72(c.args, c.strs[0], line);
      else if (c.name === 'CYCLE97') this.cycle97(c.args, line);
      else if (c.name === 'CYCLE98') this.cycle98(c.args, line);
      else if (c.name === 'CYCLE76' || c.name === 'CYCLE77') this.spigot(c.name, c.args, line);
      else if (c.name === 'CYCLE90') this.thread90(c.args, line);
      else if (c.name === 'CYCLE93') this.groove93(c.args, line);
      else if (c.name === 'CYCLE92' && this.lathe) this.cutOff92(c.args, line);
      else if (c.name === 'CYCLE94') this.undercut94(c.args, c.strs[2], line);
      else if (c.name === 'CYCLE96') this.undercut96(c.args, c.strs[2], line);
      else if (UNSUPPORTED_CYCLE.test(c.name) || /^CYCLE/.test(c.name)) this.w.add(`Siemens 사이클 ${c.name}은(는) 지원하지 않음(그리지 않음)`, line);
      else if (c.name === 'TRACYL' || c.name === 'TRANSMIT' || c.name === 'TRAANG')
        // 괄호 꼴 변환(414차): 괄호 없는 TRANSMIT처럼 변환 없이 그리고 「낱말 무시함」 — 전에는 부프로그램으로 찾아 「찾지 못함」이라 알렸다
        this.w.add(`Siemens 낱말 '${c.name}'은(는) 무시함`, line);
      else this.callSub(c.name, reps, c.args, line, false);
    }
    if (moved && this.modalCall && !this.inModalCall()) {
      const mc = this.modalCall;
      if (mc.kind === 'cycle') this.sCycle(mc.name, mc.args, line);
      else this.callSub(mc.name, 1, [], line, true);
    }
    if (lCall !== undefined) this.callSub(`L${lCall}`, reps, [], line, false);
    for (const id of idents) if (this.sections.has(id)) this.callSub(id, reps, [], line, false);
    if (ret) this.subReturn(line);
  }

  /** 628차: 이 블록의 코드와 말, 부르기 */
  private logWords(line: number, gs: readonly number[], ms: readonly number[], idents: readonly string[], calls: readonly string[], sub: boolean): void {
    const log = this.log!;
    for (const g of gs) log.code(line, Math.round(g * 10));
    const inSub = this.sStack.some((f) => f.kind === 'sub');
    // 부프로그램의 M17 · M2 · M30은 돌아가기다. CIP와 CT는 이동에 나타난다
    for (const m of ms) if (m !== 17 && !(inSub && (m === 2 || m === 30))) log.code(line, CODE_M + m);
    for (const id of idents) if (!this.sections.has(id) && id !== 'CIP' && id !== 'CT') log.word(line, id);
    if (sub || calls.some((n) => this.sections.has(n)) || idents.some((n) => this.sections.has(n))) log.flag(STEP_CALL);
    if (ms.includes(17) || (inSub && (ms.includes(2) || ms.includes(30)))) log.flag(STEP_BACK);
  }
  private centerValue(w: Word | undefined, cur: number, a: number): number {
    if (w?.value === undefined) return cur;
    const v = w.value * this.scale * this.cMul(w, a);
    return w.mode === 'AC' ? v : cur + v;
  }

  private skipValue(sc: Scan): void {
    if (sc.str() !== undefined) return;
    const start = sc.i;
    try {
      this.expr(sc);
    } catch {
      // 415차: 읽지 못한 값(`(1,2)`·`CTRANS(X,10)` 등)만 건너뛰고 같은 블록의 뒤 낱말은 읽는다 — 전에는 줄 끝까지 건너뛰어
      // 뒤 낱말을 말없이 잃었다(경고는 「낱말/대입 무시함」 하나). 값 = 빈칸 앞까지(괄호 안 빈칸은 값), 닫히지 않은 괄호는 읽을 수 없는 블록
      sc.i = start;
      sc.ws();
      let depth = 0;
      for (; sc.i < sc.s.length; sc.i++) {
        const c = sc.s[sc.i]!;
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (depth <= 0 && /\s/.test(c)) break;
      }
      if (depth > 0) throw new ExprError(') 없음');
    }
  }

  // ───────────────────── 공구 데이터 $TC_DP(47차) ─────────────────────
  // Fundamentals(6FC5398-1BP40-3BA1, 03/2013) 90쪽: 공구 반지름 = $TC_DP6(기하) + $TC_DP15(마모). 268·281·285·287쪽 예처럼 프로그램이
  // $TC_DPn[공구 번호, 날 번호] = 값으로 대입한 것만 공구 표처럼 쓴다(기계에 둔 공구 데이터는 모름). 73쪽: D가 없으면 날은 기계 데이터가 정하므로 쓰지 않는다.
  // 값은 지금 프로그램 단위로 본다(기본 체계 — 기계 데이터 — 를 모름). 길이 $TC_DP3 등 다른 번호는 전처럼 무시하고 알린다

  /** $TC_DP6·$TC_DP15[t, d] = 값. 첨자가 [공구 번호, 날 번호](양의 정수 둘) 꼴이 아니면 무시하고 알린다 */
  private tcdpAssign(id: string, sc: Scan, line: number): void {
    const start = sc.i;
    let t = NaN;
    let d = NaN;
    try {
      sc.i++;
      t = this.expr(sc);
      if (!sc.eat(',')) throw new ExprError(', 없음');
      d = this.expr(sc);
      if (!sc.eat(']') || !sc.eat('=')) throw new ExprError('] = 없음');
    } catch {
      t = NaN;
    }
    if (!(Number.isInteger(t) && Number.isInteger(d) && t >= 0 && d >= 1)) {
      sc.i = start;
      const e = sc.s.indexOf(']', sc.i);
      sc.i = e < 0 ? sc.s.length : e + 1;
      if (sc.eat('=')) this.skipValue(sc);
      this.w.add(`${id}: 첨자가 [공구 번호, 날 번호] 꼴이 아님 — 무시함`, line);
      return;
    }
    const v = this.expr(sc) * this.scale;
    const k = `${t},${d}`;
    const e = this.tcdp.get(k) ?? {};
    if (id === '$TC_DP6') e.r = v;
    else e.w = v;
    this.tcdp.set(k, e);
  }

  // ───────────────────── 설정 원점 $P_UIFR(556차) ─────────────────────
  // $P_UIFR[1]~[4] = G54~G57, [5]~[99] = G505~G599(840D sl G 기능 8군 표 — G54는 $P_UIFR[1], G505는 $P_UIFR[5]; CTRANS의 굵은 값과 CFINE의 미세 값은 더함 — 검색 요지).
  // $P_UIFR[1,Z,TR]=223은 G54의 Z 굵은 값, FI는 미세 값이고, 적은 값은 뒤에 G54를 프로그램해야 든다(industrialmonitordirect 「Configuring Sinumerik 840D sl Programmed Work
  // Offset」 — 읽음). 값은 $TC_DP처럼 지금 프로그램 단위로, 선반 X는 TRANS처럼 반지름으로 본다. 그리는 원점은 G10 L2와 같은 길(gcode.ts putWcs — 처음 고른 좌표계가 기준).
  // 회전·배율·대칭(CROT·RT 등)이 바꾸지 않는 값(0·배율 1)이 아니거나, 회전축 값·DEF FRAME 변수·G500([0])이면 통째로 읽지 않고 전처럼 「대입은 무시함」

  /** `[n]`(a = -1) 또는 `[n,축,성분]`(a = 0~2, X·Y·Z가 아니면 3) → 좌표계 번호·축·성분. 그 꼴이 아니면 null */
  private uifrRef(sc: Scan): { idx: number; a: number; of: string } | null {
    if (!sc.eat('[')) return null;
    const n = this.expr(sc);
    let a = -1;
    let of = '';
    if (sc.eat(',')) {
      a = uifrAxis(sc.ident());
      if (!sc.eat(',')) return null;
      of = sc.ident();
    }
    return sc.eat(']') && Number.isInteger(n) && n >= 1 && n <= 99 ? { idx: n <= 4 ? n - 1 : n + 1, a, of } : null;
  }

  /** 프레임 값 CTRANS(X,10,…):CFINE(…)·$P_UIFR[n](적은 것만) — 이동만. 이동이 아닌 것이 있으면 null */
  private uifrFrame(sc: Scan): Uifr | null {
    const f: Uifr = { tr: [0, 0, 0], fi: [0, 0, 0], known: 7 };
    do {
      const fn = sc.ident();
      if (fn === '$P_UIFR') {
        const r = this.uifrRef(sc);
        const g = r && r.a < 0 ? this.uifr.get(r.idx) : undefined;
        if (!g) return null;
        for (let a = 0; a < 3; a++) (f.tr[a]! += g.tr[a]!), (f.fi[a]! += g.fi[a]!);
        f.known &= g.known;
        continue;
      }
      const to = fn === 'CTRANS' ? f.tr : fn === 'CFINE' ? f.fi : null;
      if ((!to && fn !== 'CROT' && fn !== 'CSCALE') || !sc.eat('(')) return null;
      if (sc.eat(')')) continue;
      do {
        const a = uifrAxis(sc.ident());
        if (!sc.eat(',')) return null;
        const v = this.expr(sc);
        if (to && a < 3) to[a]! += v * this.scale;
        else if (v !== (fn === 'CSCALE' ? 1 : 0)) return null;
      } while (sc.eat(','));
      if (!sc.eat(')')) return null;
    } while (sc.eat(':'));
    return f;
  }

  /** $P_UIFR[…] = 값을 적어 둔다. 읽지 못하는 꼴이면 제자리로 돌리고 false(부른 쪽이 전처럼 값을 건너뛰고 알린다) */
  private uifrAssign(sc: Scan): boolean {
    const start = sc.i;
    try {
      const r = this.uifrRef(sc);
      if (r && sc.eat('=')) {
        const old = this.uifr.get(r.idx);
        let f: Uifr | null = { tr: [...(old?.tr ?? ZERO3)], fi: [...(old?.fi ?? ZERO3)], known: old?.known ?? 0 };
        if (r.a < 0) f = this.uifrFrame(sc);
        else {
          const v = this.expr(sc);
          const to = r.a > 2 ? null : r.of === 'TR' ? f.tr : r.of === 'FI' ? f.fi : null;
          if (to) {
            to[r.a] = v * this.scale;
            if (to === f.tr) f.known |= 1 << r.a;
          } else if (!/^(?:TR|FI|RT|SC|MI)$/.test(r.of) || v !== (r.of === 'SC' ? 1 : 0)) f = null;
        }
        if (f) {
          this.uifr.set(r.idx, f);
          return true;
        }
      }
    } catch (e) {
      if (!(e instanceof ExprError)) throw e;
    }
    sc.i = start;
    return false;
  }

  /**
   * 556차: 고르는 좌표계에 프로그램이 적은 설정 원점을 먼저 든다(처음 고르는 것이면 그 값이 기준 — 바뀐 것이 아니라 알리지 않음).
   * 축마다 적어 값을 모르는 축은 NaN — 그 축의 원점·알림·SUPA는 G10 L2와 같은 길(gcode.ts updateOff·noteWcs·machineBase — 557차에 합침)
   */
  protected override selectWcs(idx: number, line: number): void {
    const f = this.uifr.get(idx);
    if (f?.known) {
      const own = this.wcsCopy(idx);
      const cur = own.map((v, a) => (f.known & (1 << a) ? f.tr[a]! + f.fi[a]! : v)) as [number, number, number];
      if (this.baseWcs < 0) this.wcsOff.set(idx, cur);
      else if (cur.some((v, a) => !Object.is(v, own[a]))) this.putWcs(idx, cur, line, f.known);
    }
    super.selectWcs(idx, line);
  }

  /** 프로그램이 $TC_DP6(+ $TC_DP15)로 준 지금 공구·날 d의 반지름(표시 단위)과 출처. 날을 모르거나(D 없음) 대입이 없으면 undefined */
  private tcRadius(d: number | undefined): { r: number; src: string } | undefined {
    if (d === undefined || d < 1 || this.tool < 0) return undefined;
    const e = this.tcdp.get(`${this.tool},${d}`);
    if (e?.r === undefined) return undefined;
    return { r: e.r + (e.w ?? 0), src: `$TC_DP6${e.w !== undefined ? ' + $TC_DP15' : ''} T${this.tool} D${d}` };
  }

  /** 반경 보정 반지름: 옵션 공구 표 다음에 $TC_DP(gcode.ts compChange) */
  protected override programRadius(d: number | undefined): { r: number; src: string } | undefined {
    // 566차: D0은 보정이 없는 것(반지름 0)이다 — 전에는 날을 모르는 것으로 보아 「공구 반지름을 몰라」 그 뒤 보정 경로가 끊겼다
    return d === 0 ? { r: 0, src: 'D0' } : this.tcRadius(d);
  }

  /** 사이클의 공구 반지름: 옵션 공구 표가 없으면 $TC_DP, 그다음 공구 주석 지름(gcode.ts) */
  protected override toolRadiusFor(d: number | undefined): number | undefined {
    const has = (t?: { radius?: number; diameter?: number }): boolean => !!t && (t.radius !== undefined || t.diameter !== undefined);
    if (!has(d !== undefined && d >= 0 ? this.o.toolTable?.[d] : undefined) && !has(this.o.toolTable?.[this.tool])) {
      const p = this.tcRadius(d);
      if (p) return p.r;
    }
    return super.toolRadiusFor(d);
  }

  /** 변수에 넣는 글의 자리: 펼치면 그 안의 식까지 함께 뺀다 */
  private logSet(sc: Scan, name: string): void {
    this.log?.use(name, true, this.pc - 1);
    this.log?.cut(this.logAt + this.logTok, this.logAt + sc.i, NaN);
  }
  /** NAME = 값: 변수면 대입, 주소면 낱말로 */
  private assignOrAddr(name: string, sc: Scan, words: Word[], line: number): void {
    sc.ws();
    if (name.startsWith('$')) {
      this.skipValue(sc);
      this.w.add(`시스템 변수 ${name} 대입은 무시함`, line);
      return;
    }
    if (sc.peek() === '"') {
      const s = sc.str()!;
      if (name === 'T') words.push({ name, str: s });
      else if (this.strVars.has(name)) this.strVars.set(name, s);
      else if (this.isVar(name)) {
        /* 글 변수: 무시 */
      } else this.w.add(`Siemens 낱말 '${name}'은(는) 무시함`, line);
      return;
    }
    let mode: 'AC' | 'IC' | undefined;
    let dia: boolean | undefined;
    let way: string | undefined;
    const m = (this.lathe ? AXFN_LATHE : AXFN).exec(sc.s.slice(sc.i));
    let v: number;
    if (m) {
      sc.i += m[0].length;
      v = this.expr(sc);
      if (!sc.eat(')')) throw new ExprError(') 없음');
      const fn = m[1]!;
      way = fn;
      mode = fn === 'IC' || fn === 'CIC' || fn === 'DIC' || fn === 'RIC' ? 'IC' : 'AC';
      if (fn === 'DAC' || fn === 'DIC' || fn === 'RAC' || fn === 'RIC') {
        // 블록만의 지름·반지름(174쪽: 축 자리·원호 중심 I·J·K) — 가로 축 X와 그 중심 I·중간점 I1만, 다른 축은 절대·증분으로만
        if (name === 'X' || name === 'I' || name === 'I1') dia = fn[0] === 'D';
        else this.w.add(`DAC·DIC·RAC·RIC는 가로 축 X와 I·I1에만 지름·반지름으로 읽음 — ${name}은(는) 절대·증분으로만 봄`, line);
      }
    } else v = this.expr(sc);
    if (this.isVar(name)) {
      this.sSet(name, v);
      this.logSet(sc, name);
      return;
    }
    if (name === 'LIMS') {
      // 524차: G96·G961의 최고 회전수(rpm — Fundamentals 7.3절 예 「G96 S100 LIMS=2500」). 전에는 버려 10000rpm으로 잘랐다
      this.lims = Math.abs(v);
      this.capRpm();
      return;
    }
    if (IGNORE_ADDR.has(name)) {
      // 608차: 모서리를 둥글리는 거리(G641)는 읽는다. CTOL은 설명서의 본문을 읽지 못해 적은 줄만 센다
      if (name === 'ADIS' || name === 'ADISPOS') {
        this.sAdis[name === 'ADIS' ? 0 : 1] = Math.abs(v) * this.scale;
        this.sWide = true;
      } else if (name === 'CTOL') this.skipWidth(line);
      return;
    }
    if (/^(?:[XYZABCIJKFSTDP]|[SM]\d{1,2}|CR|AR|AP|RP|TURN|I1|J1|K1|X1|Y1|Z1|FP|RND|RNDM|CHF|CHR|ANG[12]?|FRC|FRCM|[ABC][123])$/.test(name)) {
      words.push({ name, value: v, mode, dia, way });
      return;
    }
    // 처음 보는 이름 = 대입(정의 없이 쓰는 변수로 본다)
    if (/^_?[A-Z][A-Z0-9_]{2,}$/.test(name)) {
      this.vars.set(name, v);
      this.logSet(sc, name);
      return;
    }
    this.w.add(`Siemens 낱말 '${name}'은(는) 무시함`, line);
  }

  /**
   * 570차: 다음 블록이 두 직선의 둘째(평면 두 축의 절대 좌표 + ANG)면 [첫 축, 둘째 축(프로그램 좌표), 각], 아니면 null. 낱말만 읽고 아무것도 바꾸지 않는다 —
   * 모르는 낱말·부르기·증분이 있으면 첫 직선의 끝을 정할 수 없어 null
   */
  private angNext(line: number, a0: number, a1: number): [number, number, number] | null {
    for (let i = line + 1; i < this.src.lineCount && !this.sectionLines.has(i); i++) {
      let t = splitLine(sourceLine(this.src, i)).code.trim();
      const hd = HEAD.exec(t)!;
      if (hd[1] && this.o.blockDelete) continue;
      t = t.slice(hd[0].length);
      if (!t) continue;
      const got = new Map<string, number>();
      let abs = this.absolute;
      const sc = new Scan(t);
      try {
        while (!sc.end()) {
          const m = /^(?:([A-Z])(?=[-+.\d])(?!\d+\s*=)|(ANG2|[A-Z]+)\s*=\s*(?:(AC|DAC|RAC)(?=\())?)/.exec(sc.s.slice(sc.i));
          if (!m) return null;
          sc.i += m[0].length;
          const name = m[1] ?? m[2]!;
          const v = m[1] ? sc.number() : this.expr(sc);
          if (v === undefined) return null;
          if (name === 'G') {
            if (v === 91 || v === 2 || v === 3) return null;
            if (v === 90) abs = true;
          }
          const a = AX.indexOf(name);
          if (a >= 0 && !m[3] && !abs) return null;
          got.set(name, a < 0 ? v : v * (a ? this.axScale[a]! : this.xs(m[3] === 'DAC' ? true : m[3] === 'RAC' ? false : undefined, false)));
        }
      } catch (err) {
        if (err instanceof ExprError) return null;
        throw err;
      }
      const u = got.get(AX[a0]!);
      const v = got.get(AX[a1]!);
      const w = got.get('ANG') ?? got.get('ANG2');
      return u === undefined || v === undefined || w === undefined ? null : [u, v, w];
    }
    return null;
  }

  // ── 드릴 사이클·점 패턴 ──
  /** 프로그램 좌표의 공구 축 높이 h → 표시 좌표(지금 평면 자리에서) */
  private level(h: number, da: number): number {
    const q = Array.from(this.progPos());
    q[da] = h;
    const out = [0, 0, 0];
    this.toDisplay(q, out);
    return out[da]!;
  }

  /**
   * 사이클 깊이 DP·DPR(a[k]·a[k + 1]) — 설명서(6FC5398-3BP20-0BA0, 2006-11) 2.1.3절 CYCLE81 44쪽: 상대 깊이 DPR은 후퇴 면·기준면의 자리로
   * 방향을 셈(기준면에서 후퇴 면 반대쪽으로 — 후퇴 면 = 기준면이면 알람 61101, planeAlarm), DP와 DPR이 둘 다 있으면 DPR이고 DP와 다르면
   * differ(그릴 때 depthDiffers로 알린다 — 컨트롤러도 대화 줄에 "Depth: Corresponding to value for relative depth"). 빠진 매개변수는 0(1.2절 17쪽)이라
   * DPR = 0은 적지 않은 것과 같다. 둘 다 없으면 undefined. rtp·rfp는 배율 s를 곱한 값이고 돌려주는 깊이도 그렇다(DP와 같은 깊이면 DP 값 그대로).
   * rel = 상대 깊이 DPR로 셈
   */
  private cycleDepth(a: (number | undefined)[], k: number, rtp: number, rfp: number, s: number): { d: number; differ: boolean; rel: boolean } | undefined {
    const dp = a[k];
    const dpr = a[k + 1];
    if (dpr !== undefined && dpr !== 0) {
      const d = rfp - (rtp >= rfp ? 1 : -1) * Math.abs(dpr) * s;
      if (dp === undefined) return { d, differ: false, rel: true };
      if (Math.abs(dp * s - d) <= 1e-9 * Math.max(1, Math.abs(d))) return { d: dp * s, differ: false, rel: true };
      return { d, differ: true, rel: true };
    }
    if (dp !== undefined) return { d: dp * s, differ: false, rel: false };
    return dpr !== undefined ? { d: rfp, differ: false, rel: false } : undefined;
  }

  /**
   * 알람 61101 "Reference plane defined incorrectly"(43차 — 설명서 2.1.3절 CYCLE81 44쪽 주): 사이클은 후퇴 면이 기준면 앞(최종 깊이까지 거리가 더 김)이라고 본다.
   * 후퇴 면 = 기준면인데 상대 깊이(DPR ≠ 0)를 주었거나, 후퇴 면이 기준면 뒤(최종 깊이까지 거리가 더 짧음)이면 알람을 내고 사이클을 하지 않는다.
   * RTP·RFP의 설명이 CYCLE81을 가리키는 사이클(CYCLE82~89·840, LONGHOLE·SLOT1·SLOT2·POCKET1~4 — 2.1.1절 40쪽: 기하 매개변수는 드릴·패턴·밀링 사이클에 같음)에 쓴다.
   * 걸리면 그 줄에 알리고 true(그리지 않음). 같은 값끼리 견주므로(배율도 같음) 수치 오차만 넘긴다
   */
  private planeAlarm(name: string, rtp: number, rfp: number, depth: { d: number; rel: boolean }, line: number): boolean {
    const tol = 1e-9 * Math.max(1, Math.abs(rtp), Math.abs(rfp), Math.abs(depth.d));
    if (depth.rel && Math.abs(rtp - rfp) <= tol) {
      this.w.add(`${name}: 후퇴 면과 기준면이 같은데 상대 깊이(DPR)를 줌(알람 61101) — 그리지 않음`, line);
      return true;
    }
    if (Math.abs(rtp - depth.d) < Math.abs(rfp - depth.d) - tol) {
      this.w.add(`${name}: 후퇴 면이 기준면보다 최종 깊이에 가까움(알람 61101) — 그리지 않음`, line);
      return true;
    }
    return false;
  }

  /**
   * 43차: 사이클이 기준면 rfp에서 최종 깊이 d로 가는 공구 축(da) 방향이 표시 좌표에서 위(+Z)로 가면(후퇴 면이 기준면 아래 — 위로 뚫음, 프레임으로
   * 뒤집힌 것 포함) 이동 first부터를 아래에서 위로 가공한 몫으로 적는다(markFromBelow). 설명서 2.1.3절 44쪽은 후퇴 면이 기준면 앞(최종 깊이에서 더 멂)
   * 이라고 보고 아니면 알람 61101이므로, 그린 사이클의 후퇴 면·안전 거리 쪽은 늘 공구가 들어오는 쪽이다. rfp·d는 progPos와 같은 단위
   */
  private markIfFromBelow(first: number, rfp: number, d: number, da: number): void {
    const q = Array.from(this.progPos());
    const p = [0, 0, 0];
    const b = [0, 0, 0];
    q[da] = rfp;
    this.toDisplay(q, p);
    q[da] = d;
    this.toDisplay(q, b);
    if (b[2]! - p[2]! > 1e-9 * Math.max(1, Math.abs(p[2]!), Math.abs(b[2]!))) this.markFromBelow(first);
  }

  /** DP와 DPR이 달라 DPR로 그린다고 알림(cycleDepth의 differ — 사이클을 그릴 때만) */
  private depthDiffers(name: string, depth: { differ: boolean }, line: number): void {
    if (depth.differ) this.w.add(`${name}: DP와 DPR이 달라 DPR 깊이로 그림`, line);
  }

  /**
   * CYCLE81~89·CYCLE840(RTP, RFP, SDIS, DP, DPR, …)을 지금 자리에서. from = 이 사이클의 몫이 시작하는 이동 번호(HOLES1·HOLES2가 자리 잡기 급속을
   * 넣어 준다 — 설명서 2.3절 92쪽: 패턴 사이클이 구멍 자리를 차례로 급속으로 찾아감. 없으면 지금부터)
   */
  private sCycle(name: string, a: (number | undefined)[], line: number, from?: number): void {
    const [p0, p1, da] = PLANE_AXES[this.plane]!;
    const s = this.scale;
    const rtp = (a[0] ?? 0) * s;
    const rfp = (a[1] ?? 0) * s;
    const sdis = Math.abs(a[2] ?? 0) * s;
    const depth = this.cycleDepth(a, 3, rtp, rfp, s);
    if (!depth) {
      this.w.add(`${name}에 깊이(DP·DPR)가 없음`, line);
      return;
    }
    if (this.planeAlarm(name, rtp, rfp, depth, line)) return;
    this.depthDiffers(name, depth, line);
    const dp = depth.d;
    const up = rfp >= dp ? 1 : -1;
    const code: Record<string, number> = { CYCLE81: 810, CYCLE82: 820, CYCLE83: 830, CYCLE84: 840, CYCLE840: 840, CYCLE85: 850, CYCLE86: 860, CYCLE87: 860, CYCLE88: 880, CYCLE89: 890 };
    let c = code[name] ?? 810;
    const dtb = (k: number): number => Math.max(0, a[k] ?? 0);
    const saveQ = [this.cq, this.cp, this.cqI, this.cqJ, this.cqK, this.retractR ? 1 : 0, this.initLevel] as const;
    this.cq = 0;
    this.cp = 0;
    this.cqI = this.cqJ = this.cqK = 0;
    if (name === 'CYCLE82' || name === 'CYCLE84' || name === 'CYCLE840' || name === 'CYCLE85' || name === 'CYCLE86' || name === 'CYCLE88' || name === 'CYCLE89') this.cp = dtb(5);
    if (name === 'CYCLE83') {
      // FDEP(5) 첫 깊이 절대 · FDPR(6) 첫 깊이(기준면에서) · DAM(7) 줄이는 양 · DTB(8) · VARI(11) 0 = 칩 끊기, 1 = 칩 빼기.
      // 42차: 둘 다 있으면 상대 값 FDPR — 설명서 2.1.5절 52쪽("FDPR은 사이클에서 DPR과 같은 구실")과 5.3절 364쪽(CYCLE83 알림
      // "1. drilling depth: according to the value for the relative depth" — DP·DPR과 같은 규칙). FDEP와 다르면 알린다.
      // 빠진 매개변수는 0(1.2절 17쪽)이라 FDPR = 0은 적지 않은 것과 같다(FDEP). 같으면 FDEP 값 그대로(전과 같은 경로)
      const fdep = a[5] !== undefined ? Math.abs(rfp - a[5] * s) : undefined;
      const fdpr = a[6] !== undefined && a[6] !== 0 ? Math.abs(a[6]) * s : undefined;
      let first = fdep ?? fdpr ?? 0;
      if (fdep !== undefined && fdpr !== undefined && Math.abs(fdep - fdpr) > 1e-9 * Math.max(1, fdpr)) {
        first = fdpr;
        this.w.add(`${name}: FDEP와 FDPR이 달라 FDPR 첫 깊이로 그림`, line);
      }
      // 565차: 840D/840Di/810D 사이클 설명서(04.00판 — manualslib 1286281) 2.1.4절 57~63쪽. DTB는 깊이마다의 휴지, DTS는 칩 빼기(VARI = 1)에서 물러난 자리의 휴지,
      // _DTD(15)는 마지막 깊이의 휴지(0이면 DTB) — 셋 다 음수면 주축 회전수. FRF(10)는 첫 깊이에만 드는 이송 계수, _VRT(14)는 칩 끊기 물러남(0이면 1 mm), _DIS1(16)은
      // 다시 들어갈 때의 틈(0이면 사이클이 셈 — 그 셈은 읽지 못해 전처럼 0.5 mm). DAM이 -0.001~-1이면 감소량이 아니라 앞 절입에 곱하는 계수이고 _MDEP(13)보다 작아지지 않는다.
      // 전에는 휴지가 모두 시간에서 빠지고 FRF·_VRT를 읽지 않았으며, 음수 DAM을 감소량으로 읽었다
      const damV = a[7] ?? 0;
      const factor = damV < 0 && damV >= -1 ? -damV : 0;
      const dam = factor ? 0 : Math.abs(damV) * s;
      const wait = (v = 0): number => (v >= 0 ? v : this.speed > 0 ? (-v / this.speed) * 60 : 0);
      const frf = a[10] ?? 0;
      this.peckSie = {
        every: wait(a[8]),
        top: wait(a[9]),
        last: wait(a[15] || a[8]),
        frf: frf > 0 && frf < 1 ? frf : 1,
        dam,
        factor,
        // 결정(565차 — 원칙: 끝나지 않는 절입을 만들지 않음): _MDEP가 없으면 첫 절입의 10분의 1
        min: Math.abs(a[13] ?? 0) * s || first / 10,
        back: Math.abs(a[14] ?? 0) * s || (this.displayInch ? 1 / 25.4 : 1),
        gap: Math.abs(a[16] ?? 0) * s || this.peck,
      };
      if (first > 0) {
        this.cqI = first;
        this.cqJ = dam;
        this.cqK = dam > 0 ? dam : first;
        this.peckFirstExtra = sdis;
      }
      c = Math.round(a[11] ?? 1) === 0 ? 730 : 830;
    }
    this.retractR = false;
    this.peckName = name;
    const first = from ?? this.mb.count;
    // 523차: 탭 사이클의 이송 = 피치(PIT, 없으면 MPIT 미터 나사 크기) × 회전수 — CYCLE84는 SST로 내려가 SST1로 올라온다(0이면 같음). 피치가 없으면 F 그대로
    const rigid = name === 'CYCLE84';
    const kp = rigid ? 8 : name === 'CYCLE840' ? 10 : 0;
    const pit = kp ? Math.abs(a[kp] ?? 0) || (MPIT_COARSE.get(Math.abs(a[kp - 1] ?? 0)) ?? 0) / (this.blockInch ? 25.4 : 1) : 0;
    this.tapOut = rigid ? Math.abs(a[11] ?? 0) : 0;
    // 525차: CYCLE85(…, DTB, FFR, RFF) 리밍은 FFR로 들어가 바닥 휴지 뒤 RFF로 나온다(SINUMERIK 840D sl 조작 설명서 05/2017 10.1.4절 296쪽 「inserted … with the feedrate
    // programmed at F」·「retracted at the programmed retraction feedrate」). 0·빈 값이면 지금 F(전과 같음), 사이클 뒤 F는 앞 F 그대로(slot 주석의 판단을 따름).
    // 전에는 둘 다 읽지 않아 앞 F로 들어갔다 나왔고 앞 F가 없으면 「이송 속도(F) 없이」로 시간 0
    const feed0 = this.feed;
    if (name === 'CYCLE85') {
      const f = (v: number | undefined): number => (v ? Math.abs(v) * (this.feedMode === 93 ? 1 : s) : 0);
      if (f(a[6]) > 0) this.feed = f(a[6]);
      this.outFeed = f(a[7]);
    }
    // 566차: CYCLE86은 바닥 휴지·주축 정위치 뒤 RPA(평면 첫 축)·RPO(둘째 축)·RPAP(공구 축)만큼 급속으로 비켜 벽에서 떨어진 채 올라간 뒤 구멍 자리로 돌아간다
    // (840D/840Di/810D 사이클 설명서 04.00판 2.1.7절 — 전에는 세 값을 읽지 않고 구멍 가운데로 곧게 올라갔다)
    if (name === 'CYCLE86' && (a[7] || a[8] || a[9])) {
      const v = [0, 0, 0];
      v[p0] = (a[7] ?? 0) * s;
      v[p1] = (a[8] ?? 0) * s;
      v[da] = (a[9] ?? 0) * s;
      this.boreOut = { p: v, d: this.shownShift(v) };
    }
    const draw = (): void => {
      if (!this.xfPlane(this.plane).keeps) {
        // 기울인 프레임(ROT X/Y): 프로그램 좌표에서 구멍 길을 만들고 점마다 옮긴다(공구 축도 기운다)
        const q = this.progPos();
        const saveInit = this.initLevelProg;
        this.initLevelProg = rtp;
        this.drillAt(c, p0, p1, da, q[p0]!, q[p1]!, rfp + up * sdis, dp, line, (v) => this.toDisplay(v, v));
        this.initLevelProg = saveInit;
      } else {
        this.initLevel = this.level(rtp, da);
        const rD = this.level(rfp + up * sdis, da);
        const zD = this.level(dp, da);
        this.drillAt(c, p0, p1, da, this.pos[p0]!, this.pos[p1]!, rD, zD, line);
      }
    };
    // 631차: 탭 사이클만 나사다. 전에는 CYCLE81 ~ 89가 모두 나사로 남아, 선반에서 드릴로 낸 구멍을 깎지 않았다
    if (kp) this.atLead(pit * s, draw, rigid ? Math.abs(a[10] ?? 0) : 0);
    else draw();
    this.tapOut = 0;
    this.outFeed = 0;
    this.boreOut = null;
    this.feed = feed0;
    this.markIfFromBelow(first, rfp, dp, da);
    this.peckFirstExtra = 0;
    this.peckName = undefined;
    this.peckSie = undefined;
    [this.cq, this.cp, this.cqI, this.cqJ, this.cqK] = [saveQ[0], saveQ[1], saveQ[2], saveQ[3], saveQ[4]];
    this.retractR = !!saveQ[5];
    this.initLevel = saveQ[6];
    this.known = 7;
  }

  /**
   * HOLES1(SPCA, SPCO, STA1, FDIS, DBH, NUM)·HOLES2(CPA, CPO, RAD, STA1, INDA, NUM): 자리마다 모달 사이클·부프로그램.
   * 569차: CYCLE801(_SPCA, _SPCO, _STA, _DIS1, _DIS2, _NUM1, _NUM2, _VARI, _UMODE, _ANG1, _ANG2, _HIDE, _NSP, _DMODE) 격자·틀 — 기준점, 바탕 각(시계 방향이 음수),
   * 열·행 간격(부호 없음), 열·행 수, _VARI 일의 자리 0 격자·1 틀(840D sl 프로그래밍 설명서 「Grid or frame - CYCLE801」 761쪽 — 쪽은 열리지 않아 검색 요지).
   * 열은 평면 첫 축, 행은 둘째 축 쪽이고, 격자는 행마다 방향을 바꿔 가며, 틀은 둘레를 따라 돈다(결정 — 차례를 적은 글을 읽지 못함. 구멍 자리는 같다).
   * 기울임 각 _ANG1·_ANG2는 뜻을 읽지 못해 그리지 않고, 숨긴 자리 _HIDE는 빼지 않고 알린다
   */
  private holes(name: string, a: (number | undefined)[], line: number, hide?: string): void {
    const s = this.scale;
    const p0 = (a[0] ?? 0) * s;
    const p1 = (a[1] ?? 0) * s;
    if (name === 'CYCLE801') {
      const rot = (a[2] ?? 0) * DEG;
      const d1 = Math.abs(a[3] ?? 0) * s;
      const d2 = Math.abs(a[4] ?? 0) * s;
      const n1 = Math.max(0, Math.round(a[5] ?? 0));
      const n2 = Math.max(0, Math.round(a[6] ?? 0));
      const frame = Math.abs(Math.round(a[7] ?? 0)) % 10 === 1 && n1 > 2 && n2 > 2;
      if (a[9] || a[10]) {
        this.w.add('CYCLE801: 기울임 각(_ANG1·_ANG2)은 읽지 않음 — 그리지 않음', line);
        return;
      }
      if (hide) this.w.add('CYCLE801: 숨긴 자리(_HIDE)도 그림', line);
      const cell = (k: number): [number, number] => {
        if (!frame) {
          const row = Math.floor(k / n1);
          return [row % 2 ? n1 - 1 - (k % n1) : k % n1, row];
        }
        if (k < n1) return [k, 0];
        if ((k -= n1 - 1) < n2) return [n1 - 1, k];
        if ((k -= n2 - 1) < n1) return [n1 - 1 - k, n2 - 1];
        return [0, n2 - 1 - (k - n1 + 1)];
      };
      this.pattern(name, frame ? 2 * (n1 + n2) - 4 : n1 * n2, (k) => {
        const [i, j] = cell(k);
        return [p0 + i * d1 * Math.cos(rot) - j * d2 * Math.sin(rot), p1 + i * d1 * Math.sin(rot) + j * d2 * Math.cos(rot)];
      }, line);
      return;
    }
    const num = Math.max(0, Math.round(a[5] ?? 0));
    const ang = (a[2] ?? 0) * DEG;
    const fdis = (a[3] ?? 0) * s;
    const dbh = (a[4] ?? 0) * s;
    const r = (a[2] ?? 0) * s;
    const sta = a[3] ?? 0;
    const inda = a[4] ? a[4] : num > 0 ? 360 / num : 0;
    this.pattern(
      name,
      num,
      (k) =>
        name === 'HOLES1'
          ? [p0 + (fdis + k * dbh) * Math.cos(ang), p1 + (fdis + k * dbh) * Math.sin(ang)]
          : [p0 + r * Math.cos((sta + k * inda) * DEG), p1 + r * Math.sin((sta + k * inda) * DEG)],
      line,
    );
  }

  /**
   * 자리 num개(at — 평면 두 축의 프로그램 좌표)를 지금 높이에서 급속으로 찾아가 모달 부르기를 한다. 569차: MCALL 부프로그램도 자리마다 부른다 —
   * 돌아온 뒤(subReturn) 다음 자리로 간다. 전에는 「앞에 MCALL 드릴 사이클이 없음 — 자리만 지나감」이라 부프로그램의 가공이 모두 빠졌다
   */
  private pattern(name: string, num: number, at: (k: number) => [number, number], line: number): void {
    const mc = this.modalCall?.kind === 'sub' && this.inModalCall() ? null : this.modalCall;
    if (!mc) this.w.add(`${name} 앞에 MCALL 드릴 사이클이 없음 — 자리만 지나감`, line);
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const b = new Block();
    const from = (k0: number): void => {
      // NUM이 아주 크면 이동 한도에서 멈추도록 자리를 모아 두지 않는다
      const more = this.blockLoop();
      for (let k = k0; k < num && more(); k++) {
        const [u, v] = at(k);
        // 지금 높이에서 급속으로 자리 잡고 사이클
        b.reset();
        b.set(6, 0, true);
        b.set(LET(AX[a0]!), u / this.axScale[a0]!, true);
        b.set(LET(AX[a1]!), v / this.axScale[a1]!, true);
        b.axAbs = (1 << a0) | (1 << a1);
        const first = this.mb.count;
        this.exec(b, line);
        this.sMotion = 0;
        // 자리 잡기 급속도 패턴 사이클의 몫(위로 뚫는 사이클이면 급속 안전 검사에서 함께 뺀다 — markIfFromBelow)
        if (mc?.kind === 'cycle') this.sCycle(mc.name, mc.args, line, first);
        else if (mc) {
          const n = this.sStack.length;
          this.callSub(mc.name, 1, [], line, true);
          const f = this.sStack[n];
          if (f) {
            f.after = () => from(k + 1);
            return;
          }
        }
      }
    };
    from(0);
  }

  // ── 포켓 사이클 ──
  /**
   * POCKET3(사각 포켓)·POCKET4(원 포켓)(38차): SINUMERIK 840D sl/840D/840Di sl/840Di/810D 사이클 프로그래밍 설명서
   * (6FC5398-3BP20-0BA0, 2006-11 — 3.2절 사이클 설정, 3.9 POCKET3, 3.10 POCKET4. 2006-04판 6FC5398-3BP10-0BA0도 같음)의 매개변수 차례·뜻대로.
   * POCKET3(_RTP, _RFP, _SDIS, _DP, _LENG, _WID, _CRAD, _PA, _PO, _STA, _MID, _FAL, _FALD, _FFP1, _FFD, _CDIR, _VARI, _MIDA, _AP1, _AP2, _AD, _RAD1, _DP1)
   * POCKET4(_RTP, _RFP, _SDIS, _DP, _PRAD, _PA, _PO, _MID, _FAL, _FALD, _FFP1, _FFD, _CDIR, _VARI, _MIDA, _AP1, _AD, _RAD1, _DP1)
   * - 기준점: POCKET3은 _ZSD[2] = 0이면 (_PA, _PO)가 포켓 중심, 1이면 모서리(_LENG·_WID 부호가 놓이는 쪽). _STA는 첫 축에서 긴 축까지의 각으로
   *   기준점 둘레로 돌린다(_ZSD[9] = 1이면 모서리 기준이어도 중심 둘레). POCKET4는 늘 중심. _ZSD는 프로그램이 대입한 것만 쓰고 없으면 0
   * - 순서(설명서): 급속으로 후퇴 면(_RTP)에서 포켓 중심 위로 → 기준면 + 안전 거리(_RFP + _SDIS)로 → 진입 → 층마다 평면 가공 → 끝나면 후퇴 면
   *   (설명서는 POCKET1에서 "포켓 중심 위 후퇴 면"으로 끝난다고 적는다 — 같은 꼴로)
   * - 깊이: _ZSD[1] = 0이면 기준면 + 안전 거리, 1이면 기준면부터 _DP까지(황삭은 바닥 여유 _FALD만큼 위까지)를 _MID 이하의 같은 절입으로 가장 적은 층(_MID = 0이면 한 번)
   * - 진입(_VARI 십의 자리): 0 = 중심에서 수직 G0, 1 = 수직 G1(_FFD), 2 = 반지름 _RAD1·한 바퀴 깊이 _DP1의 나선(긴 축 + 쪽 자리에서 G1로 들어가 정수 바퀴,
   *   그 깊이에서 한 바퀴 더 — _FFD), 3(POCKET3) = 긴 축 왕복(왕복 길이는 사이클이 셈한다고만 적어 수직 G1로 그리고 경고)
   * - 평면 가공: 중심에서 바깥으로 고리(사각은 둥근 모서리 사각, 원은 원) — 옆 간격은 _MIDA 이하(없거나 0이면 공구 지름 × 0.8)로 고르게 나누고 가장자리 여유 _FAL까지.
   *   설명서는 고리 꼴을 적지 않아 Heidenhain 251·252와 같은 꼴(정한 것). 모서리 반지름은 공구 반지름보다 작으면 공구 반지름(공구 중심 모서리 0)
   * - 정삭(_VARI 일의 자리 2): 가장자리(_FAL > 0)는 윤곽을 한 번만 돈다(설명서 — 중심에서 바닥 여유 높이까지 급속으로 내려가 곧게 들어감, 접근 사분원은 그리지 않음),
   *   바닥(_FALD > 0)은 중심에서 _DP + _FALD + _SDIS까지 급속, _DP까지 _FFD로 내려가 바닥을 한 번(고리)
   * - 가공 방향(_CDIR): 2 = G2, 3 = G3, 0 = 하향(M3 → G3, M4 → G2), 1 = 상향(M3 → G2, M4 → G3) — 영어판 매개변수 표는 1도 "Down-cut"으로
   *   적지만 같은 절의 설명(하향·상향을 고른다)과 같은 판의 스페인어판(6FC5398-3BP10-0EA0, "1: Fresado en oposición")대로 상향
   * - 경고하고 그리는 것: 블랭크 치수(_AP1·_AP2·_AD — 온 포켓으로), POCKET4 나선 가공(_VARI 1xxx — 층마다 평면으로), 공구 반지름 모름(0으로)
   * - 그리지 않는 것: 깊이·크기 없음, 공구가 포켓보다 큼(알람 61105), _VARI가 맞지 않음(알람 61002)
   * - 이동 한도(maxMoves)는 층·고리·나선 바퀴를 돌 때마다 본다(아주 작은 _MID·_MIDA·_DP1이나 아주 큰 깊이·크기 한 줄이 한 블록에서
   *   한도를 넘게 만들지 않게). 넘으면 그 자리에서 멈추고, 그 줄에서 "이동이 …개를 넘어 나머지는 읽지 않음"으로 읽기를 멈춘다
   * 이동은 블록으로 Runner에 넘겨 프레임(TRANS·ROT·MIRROR·SCALE)·평면(G17~G19)을 그대로 따르고, 고정 사이클 이동(FLAG_CYCLE)으로 표시한다.
   * 앞의 G 모드(이동 꼴)·이송은 사이클 뒤 그대로다(설명서 3.2절)
   *
   * POCKET1(사각 포켓)·POCKET2(원 포켓)(41차): 같은 설명서 3.7절(130~135쪽)·3.8절(136~140쪽), FFD·FFP1·MID·CDIR·FAL·VARI·MIDF·FFP2·SSF는
   * 두 절이 가리키는 3.5절 SLOT1 설명(120~121쪽)대로. 고리 꼴·끝난 뒤 자리·중심에서 진입은 POCKET3·4와 같은 길을 쓴다.
   * POCKET1(RTP, RFP, SDIS, DP, DPR, LENG, WID, CRAD, CPA, CPO, STA1, FFD, FFP1, MID, CDIR, FAL, VARI, MIDF, FFP2, SSF)
   * POCKET2(RTP, RFP, SDIS, DP, DPR, PRAD, CPA, CPO, FFD, FFP1, MID, CDIR, FAL, VARI, MIDF, FFP2, SSF)
   * - 깊이: DP·DPR(cycleDepth — DPR이 앞섬), _ZSD[1]을 따름. 중심 (CPA, CPO)는 늘 중심 기준, STA1은 긴 축 각
   * - 순서(133·139쪽): 후퇴 면에서 중심 위 → 기준면 + 안전 거리 → 황삭(VARI 0·1): MID 층마다 중심에서 G1(FFD) 진입하고 가장자리 여유 FAL까지
   *   평면 가공(FFP1, 바닥 여유 없음 — 옆 간격은 공구 지름 × 0.8 이하) → 정삭(VARI 0·2): 온 가공은 안전 높이로 올라가, MIDF 이하 층마다(0이면 바닥 한 번 —
   *   "MIDF=0이면 끝 깊이까지 한 번") 중심에서 G1(FFD)으로 진입해 윤곽 한 바퀴(FFP2, 없으면 FFP1) → 중심 위 후퇴 면
   * - FAL이 너비와 공구로 허용되는 것보다 크면 그 최대로(121쪽). 모서리 CRAD가 공구 반지름보다 작으면 공구 반지름(134쪽)
   * - 가공 방향 CDIR은 매개변수 표대로 2(G2)·3(G3)만 — 그 밖은 경고하고 하향(SLOT2와 같음). SSF는 반영하지 않음(경고)
   * - 그리지 않는 것: 깊이·크기 없음, 공구가 포켓보다 큼(알람 61105 — POCKET1은 길이·너비의 반, POCKET2는 PRAD), VARI가 0·1·2가 아님(알람 61102)
   */
  private pocket(name: 'POCKET1' | 'POCKET2' | 'POCKET3' | 'POCKET4', a: (number | undefined)[], line: number): void {
    // old = POCKET1·POCKET2(41차 — 위 설명 끝), p3 = 사각(POCKET1·POCKET3)
    const old = name === 'POCKET1' || name === 'POCKET2';
    const p3 = name === 'POCKET1' || name === 'POCKET3';
    const at = (k: number): number => a[k] ?? 0;
    const rtp = at(0);
    const rfp = at(1);
    const sdis = Math.abs(at(2));
    const depth = old ? this.cycleDepth(a, 3, rtp, rfp, 1) : a[3] === undefined ? undefined : { d: a[3], differ: false, rel: false };
    if (!depth) {
      this.w.add(old ? `${name}: 깊이(DP·DPR)가 없음 — 그리지 않음` : `${name}: 깊이(_DP)가 없음 — 그리지 않음`, line);
      return;
    }
    if (this.planeAlarm(name, rtp, rfp, depth, line)) return;
    const dp = depth.d;
    // POCKET3·4: _MID부터는 두 사이클이 같은 차례(POCKET3은 10번째, POCKET4는 7번째 자리부터 — POCKET4에는 _AP2가 없다)
    // POCKET1·2: FFD, FFP1, MID, CDIR, FAL, VARI, MIDF, FFP2, SSF(POCKET1은 11번째, POCKET2는 8번째 자리부터)
    const k0 = old ? (p3 ? 11 : 8) : p3 ? 10 : 7;
    const mid = Math.abs(at(old ? k0 + 2 : k0));
    const fal = Math.abs(at(old ? k0 + 4 : k0 + 1));
    const fald = old ? 0 : Math.abs(at(k0 + 2));
    const ffp1 = at(old ? k0 + 1 : k0 + 3);
    const ffd = at(old ? k0 : k0 + 4);
    const cdir = Math.round(at(old ? k0 + 3 : k0 + 5));
    const vari = Math.round(at(k0 + (old ? 5 : 6)));
    const mida = old ? 0 : Math.abs(at(k0 + 7));
    const midf = old ? Math.abs(at(k0 + 6)) : 0;
    const ffp2 = (old ? at(k0 + 7) : 0) || ffp1;
    const ssf = old ? at(k0 + 8) : 0;
    const blank = old ? [] : p3 ? [at(18), at(19), at(20)] : [at(15), at(16)];
    const rad1 = old ? 0 : Math.abs(at(p3 ? 21 : 17));
    const dp1 = old ? 0 : Math.abs(at(p3 ? 22 : 18));
    // POCKET1·2의 VARI는 0 온 가공·1 황삭·2 정삭(매개변수 표 — 그 밖은 알람 61102), 진입은 늘 수직 G1(FFD — 설명서 순서)
    const units = old ? vari : vari % 10;
    const tens = old ? 1 : Math.floor(vari / 10) % 10;
    const hundreds = Math.floor(vari / 100) % 10;
    const thousands = Math.floor(vari / 1000);
    if (old ? !(vari >= 0 && vari <= 2) : !(vari > 0 && (units === 1 || units === 2) && hundreds === 0 && (p3 ? tens <= 3 && thousands === 0 : tens <= 2 && thousands <= 1))) {
      this.w.add(old ? `${name}: 가공 종류(VARI = ${vari})가 맞지 않음 — 그리지 않음` : `${name}: 가공 종류(_VARI = ${vari})가 맞지 않음 — 그리지 않음`, line);
      return;
    }
    const rd = this.toolRadiusFor(this.dNum >= 0 ? this.dNum : undefined);
    if (rd === undefined) this.w.add(`${name}: 공구 반지름을 몰라 반지름 0으로 그림`, line);
    // 프로그램 단위 공구 반지름(toolRadiusFor는 표시 단위)
    const r = (rd ?? 0) / this.scale;

    // 포켓 중심(프로그램 좌표)·긴 축 각·공구 중심의 완성 윤곽(반너비·모서리)
    let cu: number;
    let cv: number;
    let ang = 0;
    let hx: number;
    let hy: number;
    let rc: number;
    if (p3) {
      // POCKET1: LENG·WID·CRAD는 5~7번째, 중심 CPA·CPO·각 STA1은 8~10번째(늘 중심 기준 — _ZSD[2]는 POCKET3만)
      const j = old ? 1 : 0;
      const leng = at(4 + j);
      const wid = at(5 + j);
      const L = Math.abs(leng);
      const W = Math.abs(wid);
      if (!(L > 0 && W > 0)) {
        this.w.add(old ? 'POCKET1: 길이·너비(LENG·WID)가 없음 — 그리지 않음' : 'POCKET3: 길이·너비(_LENG·_WID)가 없음 — 그리지 않음', line);
        return;
      }
      if (r > Math.min(L, W) / 2 + 1e-9) {
        this.w.add(`${name}: 공구 반지름이 포켓보다 큼 — 그리지 않음`, line);
        return;
      }
      ang = at(9 + j) * DEG;
      if (old) {
        cu = at(8);
        cv = at(9);
      } else if ((this.zsd.get(2) ?? 0) === 1) {
        // 모서리 기준: 부호 있는 _LENG·_WID의 반만큼(_ZSD[9] = 0이면 모서리 둘레로 돈 긴 축을 따라)
        const t = (this.zsd.get(9) ?? 0) === 1 ? 0 : ang;
        cu = at(7) + (leng / 2) * Math.cos(t) - (wid / 2) * Math.sin(t);
        cv = at(8) + (leng / 2) * Math.sin(t) + (wid / 2) * Math.cos(t);
      } else {
        cu = at(7);
        cv = at(8);
      }
      hx = L / 2 - r;
      hy = W / 2 - r;
      rc = Math.max(0, Math.abs(at(6 + j)) - r);
    } else {
      // POCKET2: PRAD·CPA·CPO는 6~8번째(POCKET4는 5~7번째)
      const j = old ? 1 : 0;
      const prad = Math.abs(at(4 + j));
      if (!(prad > 0)) {
        this.w.add(old ? 'POCKET2: 포켓 반지름(PRAD)이 없음 — 그리지 않음' : 'POCKET4: 포켓 반지름(_PRAD)이 없음 — 그리지 않음', line);
        return;
      }
      if (r > prad + 1e-9) {
        this.w.add(`${name}: 공구 반지름이 포켓보다 큼 — 그리지 않음`, line);
        return;
      }
      cu = at(5 + j);
      cv = at(6 + j);
      hx = hy = rc = prad - r;
    }
    this.depthDiffers(name, depth, line);
    if (blank.some((v) => v !== 0)) this.w.add(`${name}: 블랭크 치수(_AP·_AD)는 반영하지 않고 온 포켓으로 그림`, line);
    if (!old && !p3 && thousands === 1) this.w.add('POCKET4: 나선 가공(_VARI 1xxx)은 층마다 평면 가공으로 그림', line);
    // 가공 방향: 2 = G2(시계), 3 = G3(반시계), 1 = 상향(M3 → G2, M4 → G3), 0·그 밖은 하향(M3 → G3, M4 → G2).
    // POCKET1·2의 매개변수 표는 2·3만 적어(SLOT2와 같음) 그 밖은 경고하고 하향
    let dirc = cdir;
    if (old ? cdir !== 2 && cdir !== 3 : cdir < 0 || cdir > 3) {
      this.w.add(old ? `${name}: 가공 방향(CDIR = ${cdir})이 맞지 않아 하향으로 그림` : `${name}: 가공 방향(_CDIR = ${cdir})이 맞지 않아 하향으로 그림`, line);
      if (old) dirc = 0;
    }
    const ccw = dirc === 2 ? false : dirc === 3 ? true : dirc === 1 ? this.spindleDir === 4 : this.spindleDir !== 4;
    const finishing = old && (units === 0 || units === 2);
    if (ssf && finishing) this.w.add(`${name}: 정삭 회전수(SSF)는 반영하지 않음`, line);
    // POCKET1·2: 너비와 공구로 허용되는 것보다 큰 FAL은 그 최대로(설명서 121쪽 — SLOT1 설명을 따름)
    const falE = old ? Math.min(fal, Math.max(0, Math.min(hx, hy))) : fal;

    const up = rfp >= dp ? 1 : -1;
    const safe = rfp + up * sdis;
    const top = (this.zsd.get(1) ?? 0) === 1 ? rfp : safe;
    // 이동 한도: 층·고리·나선 바퀴는 한 블록 안에서 돌아 run의 블록 사이 검사가 닿지 않으므로 여기서도 본다.
    // 반복(층·고리·바퀴) 한 번은 보통 이동을 하나 넘게 만들므로 반복 수도 남은 이동 수까지만 — 길이 0 이동만 만드는
    // 아주 작은 절입·간격도 멈춘다. 멈추면 run이 그 줄에서 "이동이 …개를 넘어 나머지는 읽지 않음"으로 읽기를 멈춘다
    const { go, move, stopped } = this.cycleMover(line);
    /** from에서 to까지 _MID(정삭 MIDF) 이하 같은 절입의 층 수(가장 적은 수 — 배열로 만들지 않는다: 아주 작은 _MID면 매우 크다) */
    const levelCount = (from: number, to: number, st = mid): number => {
      const total = up * (from - to);
      return total > 1e-9 && st > 0 ? Math.max(1, Math.ceil(total / st - 1e-9)) : 1;
    };
    /** n층 가운데 k번째(0부터) 깊이 */
    const levelAt = (from: number, to: number, n: number, k: number): number => (k >= n - 1 ? to : from - ((from - to) * (k + 1)) / n);
    /** 0에서 m까지 _MIDA 이하(없으면 공구 지름 × 0.8) 같은 간격의 칸 수 */
    const maxW = mida > 0 ? mida : 1.6 * r;
    const widthCount = (m: number): number => (maxW > 0 ? Math.max(1, Math.ceil(m / maxW - 1e-9)) : 1);

    // ── 블록으로 그리기(프로그램 좌표, 중심 (cu, cv)·긴 축 각 ang의 지역 좌표) ──
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const P = (lu: number, lv: number): [number, number] => [cu + lu * ca - lv * sa, cv + lu * sa + lv * ca];
    const lin =(lu: number, lv: number, f = ffp1): void => move(1, P(lu, lv), null, f);
    const arc = (lcu: number, lcv: number, lu: number, lv: number, w: number | null, f: number): void => move(ccw ? 3 : 2, P(lu, lv), w, f, P(lcu, lcv));
    const s = ccw ? 1 : -1;
    /** 공구 중심 고리 하나(반너비 ex·ey, 모서리 er, 이송 f) — 오른쪽 가운데에서 시작해 가공 방향으로 */
    const loop = (ex: number, ey: number, er: number, f = ffp1): void => {
      if (!p3) {
        lin(ex, 0, f);
        if (ex > 1e-9) {
          arc(0, 0, -ex, 0, null, f);
          arc(0, 0, ex, 0, null, f);
        }
        return;
      }
      er = Math.max(0, Math.min(er, ex, ey));
      lin(ex, 0, f);
      if (ex < 1e-9 || ey < 1e-9) {
        // 폭 0인 고리: 긴 쪽으로 왕복
        lin(-ex, -s * ey, f);
        lin(ex, s * ey, f);
        lin(ex, 0, f);
        return;
      }
      lin(ex, s * (ey - er), f);
      if (er > 0) arc(ex - er, s * (ey - er), ex - er, s * ey, null, f);
      lin(-ex + er, s * ey, f);
      if (er > 0) arc(-ex + er, s * (ey - er), -ex, s * (ey - er), null, f);
      lin(-ex, -s * (ey - er), f);
      if (er > 0) arc(-ex + er, -s * (ey - er), -ex + er, -s * ey, null, f);
      lin(ex - er, -s * ey, f);
      if (er > 0) arc(ex - er, -s * (ey - er), ex, -s * (ey - er), null, f);
      lin(ex, 0, f);
    };
    /** 평면 가공: 가장자리 여유 al까지 중심에서 바깥으로 고리(마지막 고리만 모서리) */
    const solid = (al: number): void => {
      const ex = hx - al;
      const ey = hy - al;
      if (ex < -1e-9 || ey < -1e-9) return;
      const m = Math.min(ex, ey);
      // 폭이 0이면 고리 하나(모서리 있는 마지막 고리), 아니면 0·m/n·…·m의 n + 1개
      const flat = !(m > 1e-9);
      const n = flat ? 0 : widthCount(m);
      for (let k = 0; k <= n && go(); k++) {
        const e = flat ? Math.max(0, m) : (m * k) / n;
        if (!p3 && e <= 1e-9) continue;
        loop(ex - m + e, ey - m + e, k === n ? rc - al : 0);
      }
      lin(0, 0);
    };
    /** 지금 높이(cur)에서 깊이 d까지 진입 */
    let cur = safe;
    const plunge = (d: number): void => {
      if (tens === 2 && rad1 > 0 && dp1 > 0) {
        // 나선: 긴 축 + 쪽 자리에서 정수 바퀴로 d까지, 그 깊이에서 한 바퀴 더
        lin(rad1, 0, ffd);
        const turns = Math.max(1, Math.ceil((up * (cur - d)) / dp1 - 1e-9));
        for (let k = 1; k <= turns && go(); k++) {
          const w1 = cur - (up * (cur - d) * (k - 0.5)) / turns;
          const w2 = cur - (up * (cur - d) * k) / turns;
          arc(0, 0, -rad1, 0, w1, ffd);
          arc(0, 0, rad1, 0, w2, ffd);
        }
        arc(0, 0, -rad1, 0, null, ffd);
        arc(0, 0, rad1, 0, null, ffd);
        lin(0, 0);
      } else move(tens === 0 ? 0 : 1, null, d, ffd);
      cur = d;
    };
    if (tens === 2 && !(rad1 > 0 && dp1 > 0)) this.w.add(`${name}: 나선 진입 반지름·깊이(_RAD1·_DP1)가 없어 수직 이송으로 그림`, line);
    if (p3 && tens === 3) this.w.add('POCKET3: 긴 축 왕복 진입(_VARI 3X)은 수직 이송으로 그림', line);

    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    const first = this.mb.count;
    this.inCycle = true;
    try {
      // 후퇴 면으로 올라가 포켓 중심 위 → 기준면 + 안전 거리
      move(0, null, rtp, 0);
      move(0, P(0, 0), null, 0);
      move(0, null, safe, 0);
      if (old) {
        // POCKET1·2(설명서 133·139쪽): 황삭(VARI 0·1)은 MID 층마다 중심에서 G1(FFD) 진입해 가장자리 여유까지 평면 가공(FFP1),
        // 정삭(VARI 0·2)은 MIDF 층마다(0이면 바닥 한 번 — 121쪽) 중심에서 진입해 윤곽 한 바퀴(FFP2, 없으면 FFP1). 온 가공은 황삭 뒤 안전 높이로 올라간다
        if (units !== 2) {
          const n = levelCount(top, dp);
          for (let k = 0; k < n && go(); k++) {
            plunge(levelAt(top, dp, n, k));
            solid(falE);
          }
        }
        if (finishing) {
          if (units === 0) move(0, null, safe, 0);
          const n = levelCount(top, dp, midf);
          for (let k = 0; k < n && go(); k++) {
            move(1, null, levelAt(top, dp, n, k), ffd);
            loop(hx, hy, rc, ffp2);
            lin(0, 0, ffp2);
          }
        }
      } else if (units === 1) {
        const to = dp + up * fald;
        const n = levelCount(top, to);
        for (let k = 0; k < n && go(); k++) {
          plunge(levelAt(top, to, n, k));
          solid(fal);
        }
      } else {
        // 정삭: 가장자리는 바닥 여유 높이까지 급속으로 내려가 윤곽 한 바퀴만, 그다음 바닥 한 번
        if (fal > 0) {
          move(0, null, dp + up * fald, 0);
          loop(hx, hy, rc);
          lin(0, 0);
        }
        if (fald > 0) {
          move(0, null, dp + up * (fald + sdis), 0);
          move(1, null, dp, ffd);
          solid(0);
        }
      }
      move(0, null, rtp, 0);
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    this.markIfFromBelow(first, rfp * this.scale, dp * this.scale, PLANE_AXES[this.plane]![2]!);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 기둥(돌출부) 사이클 ──
  /**
   * CYCLE77(원 기둥 밀링, 356차): SINUMERIK 840D/840Di/810D 프로그래밍 설명서 사이클(04.00판 — 3.14절 3-177~3-180쪽)의 매개변수 차례·뜻대로.
   * CYCLE77(_RTP, _RFP, _SDIS, _DP, _DPR, _PRAD, _PA, _PO, _MID, _FAL, _FALD, _FFP1, _FFD, _CDIR, _VARI, _AP1)
   * - _PRAD는 기둥 지름, _AP1은 블랭크 기둥 지름(둘 다 부호 없이 — 3-177), (_PA, _PO)는 늘 기둥 중심(3-179)
   * - 깊이 _DP·_DPR은 CYCLE81 뜻(cycleDepth — DPR이 앞섬, 알람 61101은 planeAlarm). _MID·_FAL·_FALD·_FFP1·_FFD는 POCKET3 뜻(3-179가 3.9절을 가리킴) —
   *   _ZSD[1]을 따라 기준면(+ 안전 거리)에서 거친 깎기는 _DP + _FALD까지, 다듬질은 _DP까지 _MID 이하 같은 절입의 가장 적은 층(포켓과 같은 셈)
   * - 순서(3-178): 후퇴 면에서 시작 자리(가로축 0도 쪽) 위 → 안전 거리 → 층 깊이로 _FFD → 반원으로 윤곽에 다가감 → 기둥 둘레 한 바퀴(_FFP1) →
   *   반원으로 평면에서 떠나 시작 자리로(깊이 절입은 늘 반원 앞 자리에서) → 다음 층 → 끝나면 후퇴 면
   * - _VARI 1 = 거친 깎기(공구 중심 원 = _PRAD / 2 + _FAL + 공구 반지름), 2 = 다듬질(여유 0 — 같은 층·같은 평면 길로 _PRAD / 2 + 공구 반지름).
   *   3-179의 「_FAL·_FALD에 따라 둘레·바닥·둘 다」는 그 길이 깎는 몫(남은 여유)으로 보고 길은 같게 그린다(정한 것 — README 356차)
   * - 가공 방향 _CDIR: 3-179 표대로 포켓과 같이 0 = 하향(M3 → G3, M4 → G2), 1 = 상향(M3 → G2, M4 → G3), 2 = G2, 3 = G3. 반원은 둘레와 반대 회전
   *   (접선으로 들어가고 나옴 — 두 반원이 기둥 밖에 닿는 원 하나)
   * - 정한 것(3-180은 「_AP1으로 접근 반원 반지름을 사이클이 셈」이라고만 적음): 시작 자리(공구 중심) = max(_AP1 / 2, _PRAD / 2 + _FAL) + 공구 반지름 + _SDIS —
   *   블랭크(없거나 작으면 여유를 둔 기둥)에서 안전 거리만큼 띄운 자리. 반원 지름 = 시작 자리 − 공구 중심 원(0이면 반원 없이 그 자리에서)
   * - 경고하고 그리는 것: 공구 반지름 모름(0으로), _CDIR이 0~3이 아님(하향으로), DP·DPR 다름(DPR로). 그리지 않는 것: 깊이·지름 없음, _VARI가 1·2가 아님, 알람 61101
   * - 이동 한도는 층마다 본다(cycleMover — 포켓과 같음). 프레임·평면은 Runner가 따른다
   *
   * CYCLE76(사각 기둥 밀링, 356차): 같은 설명서 3.13절 3-172~3-176쪽 — 순서·층·반원·_VARI·_CDIR·블랭크(3-175: 블랭크 길이·너비는 기둥 중심 둘레 대칭,
   * 접근 반원 반지름이 그 치수에 따름)는 CYCLE77과 같다.
   * CYCLE76(_RTP, _RFP, _SDIS, _DP, _DPR, _LENG, _WID, _CRAD, _PA, _PO, _STA, _MID, _FAL, _FALD, _FFP1, _FFD, _CDIR, _VARI, _AP1, _AP2)
   * - 기준점(3-174): _ZSD[2] = 0이면 (_PA, _PO)가 기둥 중심, 1이면 모서리(부호 있는 _LENG·_WID가 놓이는 쪽), _STA는 첫 축에서 긴 축까지의 각 —
   *   POCKET3과 같은 셈(_ZSD[9] 포함). 모서리 _CRAD는 반너비까지
   * - 공구 중심 윤곽은 기둥을 여유 + 공구 반지름만큼 밖으로 띄운 둥근 모서리 사각(모서리 반지름 _CRAD + 여유 + 공구 반지름)
   * - 정한 것: 시작 자리는 긴 축 + 쪽(가로축 0도 쪽을 긴 축으로 돌린 쪽) 변 가운데 밖 — max(_AP1 / 2, _LENG / 2 + _FAL) + 공구 반지름 + _SDIS.
   *   _AP2(블랭크 너비)는 시작 자리가 긴 축 쪽이라 쓰지 않는다
   */
  private spigot(name: 'CYCLE76' | 'CYCLE77', a: (number | undefined)[], line: number): void {
    const p76 = name === 'CYCLE76';
    const at = (k: number): number => a[k] ?? 0;
    const rtp = at(0);
    const rfp = at(1);
    const sdis = Math.abs(at(2));
    const depth = this.cycleDepth(a, 3, rtp, rfp, 1);
    if (!depth) {
      this.w.add(`${name}: 깊이(DP·DPR)가 없음 — 그리지 않음`, line);
      return;
    }
    if (this.planeAlarm(name, rtp, rfp, depth, line)) return;
    // 기둥 중심(프로그램 좌표)·긴 축 각·반길이·반너비·모서리 반지름(원 기둥은 모두 반지름)
    let cu: number;
    let cv: number;
    let ang = 0;
    let hx: number;
    let hy: number;
    let cr: number;
    if (p76) {
      const leng = at(5);
      const wid = at(6);
      if (!(Math.abs(leng) > 0 && Math.abs(wid) > 0)) {
        this.w.add('CYCLE76: 길이·너비(_LENG·_WID)가 없음 — 그리지 않음', line);
        return;
      }
      ang = at(10) * DEG;
      if ((this.zsd.get(2) ?? 0) === 1) {
        // 모서리 기준(3-174 — POCKET3과 같은 셈): 부호 있는 _LENG·_WID의 반만큼(_ZSD[9] = 0이면 모서리 둘레로 돈 긴 축을 따라)
        const t = (this.zsd.get(9) ?? 0) === 1 ? 0 : ang;
        cu = at(8) + (leng / 2) * Math.cos(t) - (wid / 2) * Math.sin(t);
        cv = at(9) + (leng / 2) * Math.sin(t) + (wid / 2) * Math.cos(t);
      } else {
        cu = at(8);
        cv = at(9);
      }
      hx = Math.abs(leng) / 2;
      hy = Math.abs(wid) / 2;
      cr = Math.min(Math.abs(at(7)), hx, hy);
    } else {
      const prad = Math.abs(at(5)) / 2;
      if (!(prad > 0)) {
        this.w.add('CYCLE77: 기둥 지름(_PRAD)이 없음 — 그리지 않음', line);
        return;
      }
      cu = at(6);
      cv = at(7);
      hx = hy = cr = prad;
    }
    // _MID부터는 두 사이클이 같은 차례(CYCLE76은 12번째, CYCLE77은 9번째 자리부터). _AP1 = 블랭크 길이(CYCLE76)·지름(CYCLE77),
    // CYCLE76의 _AP2(블랭크 너비)는 시작 자리가 긴 축 쪽이라 쓰지 않는다
    const k0 = p76 ? 11 : 8;
    const mid = Math.abs(at(k0));
    const fal = Math.abs(at(k0 + 1));
    const fald = Math.abs(at(k0 + 2));
    const ffp1 = at(k0 + 3);
    const ffd = at(k0 + 4);
    const cdir = Math.round(at(k0 + 5));
    const vari = Math.round(at(k0 + 6));
    const blank = Math.abs(at(k0 + 7)) / 2;
    if (vari !== 1 && vari !== 2) {
      this.w.add(`${name}: 가공 종류(_VARI = ${vari})가 맞지 않음 — 그리지 않음`, line);
      return;
    }
    const rd = this.toolRadiusFor(this.dNum >= 0 ? this.dNum : undefined);
    if (rd === undefined) this.w.add(`${name}: 공구 반지름을 몰라 반지름 0으로 그림`, line);
    // 프로그램 단위 공구 반지름(toolRadiusFor는 표시 단위)
    const r = (rd ?? 0) / this.scale;
    this.depthDiffers(name, depth, line);
    let dirc = cdir;
    if (cdir < 0 || cdir > 3) {
      this.w.add(`${name}: 가공 방향(_CDIR = ${cdir})이 맞지 않아 하향으로 그림`, line);
      dirc = 0;
    }
    const ccw = dirc === 2 ? false : dirc === 3 ? true : dirc === 1 ? this.spindleDir === 4 : this.spindleDir !== 4;
    const dp = depth.d;
    const finish = vari === 2;
    const up = rfp >= dp ? 1 : -1;
    const safe = rfp + up * sdis;
    const top = (this.zsd.get(1) ?? 0) === 1 ? rfp : safe;
    const to = finish ? dp : dp + up * fald;
    // 층 수(포켓 levelCount와 같음 — 배열로 만들지 않는다: 아주 작은 _MID면 매우 크다)
    const total = up * (top - to);
    const n = total > 1e-9 && mid > 0 ? Math.max(1, Math.ceil(total / mid - 1e-9)) : 1;
    // 공구 중심 윤곽(기둥에서 여유 + 공구 반지름만큼 밖 — 반길이 ex·반너비 ey·모서리 er)·시작 자리(기둥 중심에서 긴 축 + 쪽 거리 rs)·반원 반지름
    const al = (finish ? 0 : fal) + r;
    const ex = hx + al;
    const ey = hy + al;
    const er = cr + al;
    const rs = Math.max(blank, hx + fal) + r + sdis;
    const half = (rs - ex) / 2;
    const g = ccw ? 3 : 2;
    const gs = ccw ? 2 : 3;
    const s = ccw ? 1 : -1;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    /** 기둥 지역 좌표(긴 축 u, 수직 축 v) → 프로그램 좌표 */
    const P = (lu: number, lv: number): [number, number] => [cu + lu * ca - lv * sa, cv + lu * sa + lv * ca];
    const { go, move, stopped } = this.cycleMover(line);
    const lin = (lu: number, lv: number): void => move(1, P(lu, lv), null, ffp1);
    const arc = (lu: number, lv: number, lcu: number, lcv: number): void => move(g, P(lu, lv), null, ffp1, P(lcu, lcv));
    /** 기둥 둘레 한 바퀴: 긴 축 + 쪽 가운데 (ex, 0)에서 가공 방향으로(원은 두 반원, 사각은 변·모서리 사분원 — 길이 0인 변·모서리는 뺀다) */
    const around = (): void => {
      if (!p76) {
        arc(-ex, 0, 0, 0);
        arc(ex, 0, 0, 0);
        return;
      }
      const sv = ey - er > 1e-9;
      const su = ex - er > 1e-9;
      const round = er > 1e-9;
      if (sv) lin(ex, s * (ey - er));
      if (round) arc(ex - er, s * ey, ex - er, s * (ey - er));
      if (su) lin(-ex + er, s * ey);
      if (round) arc(-ex, s * (ey - er), -ex + er, s * (ey - er));
      if (sv) lin(-ex, -s * (ey - er));
      if (round) arc(-ex + er, -s * ey, -ex + er, -s * (ey - er));
      if (su) lin(ex - er, -s * ey);
      if (round) arc(ex, -s * (ey - er), ex - er, -s * (ey - er));
      if (sv) lin(ex, 0);
    };
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    const first = this.mb.count;
    this.inCycle = true;
    try {
      move(0, null, rtp, 0);
      move(0, P(rs, 0), null, 0);
      move(0, null, safe, 0);
      for (let k = 0; k < n && go(); k++) {
        move(1, null, k >= n - 1 ? to : top - ((top - to) * (k + 1)) / n, ffd);
        if (half > 1e-9) move(gs, P(ex, 0), null, ffp1, P(ex + half, 0));
        around();
        if (half > 1e-9) move(gs, P(rs, 0), null, ffp1, P(ex + half, 0));
      }
      move(0, null, rtp, 0);
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    this.markIfFromBelow(first, rfp * this.scale, dp * this.scale, PLANE_AXES[this.plane]![2]!);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 나사 밀링 CYCLE90(358차) ──
  /**
   * CYCLE90(RTP, RFP, SDIS, DP, DPR, DIATH, KDIAM, PIT, FFR, CDIR, TYPTH, CPA, CPO) — 안·밖 나사를 나선 보간으로 밀링. SINUMERIK 840D/840Di/810D
   * 프로그래밍 설명서 사이클(04.00판) 3.3절 3-107~3-112쪽의 매개변수 차례·뜻대로.
   * - RTP·RFP·SDIS·DP·DPR은 CYCLE81 뜻(3-111 — cycleDepth·planeAlarm), DIATH = 바깥지름(호칭), KDIAM = 안지름(골), PIT = 피치(0.001~2000),
   *   FFR = 나선 이송, CDIR = 2(G2)·3(G3), TYPTH = 0 안 나사·1 밖 나사, (CPA, CPO) = 구멍·기둥 중심(3-107·3-111)
   * - 밖 나사(3-108): 후퇴 면에서 시작 자리 → 기준면 + 안전 거리(G0) → CDIR과 반대 회전 원으로 나사에 → 나선(CDIR, FFR) → 반대 회전 원으로 나옴 → 후퇴 면(G0).
   *   시작 자리는 G2면 1사분면, G3면 4사분면
   * - 안 나사(3-109): 중심 위 후퇴 면 → 기준면 + 안전 거리(G0) → 사이클이 셈한 접근 원 시작으로 G1 → CDIR 회전 원으로 나사에 → 나선 → 같은 회전 원으로
   *   나옴 → 중심(G0) → 후퇴 면(G0). 후퇴 면이 나사 아래면 아래에서 위로 깎는다(자리 그대로 따름 — 위로 가공한 몫으로 적음)
   * - 나선은 기준면에서 깊이까지 피치마다 한 바퀴(반 바퀴 이하의 같은 원호 조각). 들어가기·나오기는 세 축(3-110): 나오기는 깊이 너머
   *   Δz = PIT/4 · (2·WR + RDIFF)/DIATH(RDIFF = 안 DIATH/2 − WR·밖 DIATH/2 + WR, WR = 공구 반지름)까지 — 들어가기도 기준면 앞 Δz에서 기준면까지
   * - 정한 것(README 358차): 공구 중심 원 = 안 DIATH/2 − WR·밖 KDIAM/2 + WR(날 끝이 골에 닿음), 나사에 닿는 자리는 가로축 0도 쪽,
   *   들어가기·나오기는 나사 원에 접하는 반지름 RDIFF/2의 사분원(시작 자리 사분면이 3-108과 같고, 날 끝이 가는 길이를 DIATH 둘레당 PIT로 셈한
   *   넘침이 3-110의 Δz와 같음), 들어가기의 Δz는 나오기와 같음, 밖 나사는 안전 거리에서 Δz 자리까지 G1(설명서 순서에 없는 짧은 이동),
   *   줄인 이송은 셈이 없어 FFR 그대로, 알람 61105는 공구 지름 ≥ KDIAM(안 나사만), 공구 표 반지름이 0 이하면 0으로(설명서는 알람 61000)
   * - 경고하고 그리는 것: 공구 반지름 모름(0으로), CDIR이 2·3이 아님(G3 — 3-111), DP·DPR 다름(DPR로). 그리지 않는 것: 깊이 없음, 알람 61101,
   *   나사 치수(DIATH > KDIAM > 0, PIT 0.001~2000)가 맞지 않음, TYPTH가 0·1이 아님, D0(알람 61000 — 3-112), 안 나사 공구가 큼(알람 61105)
   * - 이동 한도는 나선 조각마다 본다(cycleMover). 프레임·평면은 Runner가 따른다
   */
  private thread90(a: (number | undefined)[], line: number): void {
    const C = 'CYCLE90';
    const at = (k: number): number => a[k] ?? 0;
    const rtp = at(0);
    const rfp = at(1);
    const sdis = Math.abs(at(2));
    const depth = this.cycleDepth(a, 3, rtp, rfp, 1);
    if (!depth) {
      this.w.add(`${C}: 깊이(DP·DPR)가 없음 — 그리지 않음`, line);
      return;
    }
    if (this.planeAlarm(C, rtp, rfp, depth, line)) return;
    const diath = at(5);
    const kdiam = at(6);
    const pit = at(7);
    if (!(kdiam > 0 && diath > kdiam && pit >= 0.001 && pit <= 2000)) {
      this.w.add(`${C}: 나사 치수가 맞지 않음(DIATH = ${diath}, KDIAM = ${kdiam}, PIT = ${pit}) — 그리지 않음`, line);
      return;
    }
    const typth = Math.round(at(10));
    if (typth !== 0 && typth !== 1) {
      this.w.add(`${C}: 나사 종류(TYPTH = ${typth})가 0·1이 아님 — 그리지 않음`, line);
      return;
    }
    if (this.dNum === 0) {
      this.w.add(`${C}: 공구 보정이 없음(D0 — 알람 61000) — 그리지 않음`, line);
      return;
    }
    const rd = this.toolRadiusFor(this.dNum >= 0 ? this.dNum : undefined);
    if (rd === undefined) this.w.add(`${C}: 공구 반지름을 몰라 반지름 0으로 그림`, line);
    // 프로그램 단위 공구 반지름(toolRadiusFor는 표시 단위)
    const wr = Math.max(0, (rd ?? 0) / this.scale);
    const inner = typth === 0;
    if (inner && 2 * wr >= kdiam) {
      this.w.add(`${C}: 공구 지름이 나사 안지름(KDIAM)보다 작지 않음(알람 61105) — 그리지 않음`, line);
      return;
    }
    this.depthDiffers(C, depth, line);
    const cdirIn = Math.round(at(9));
    if (cdirIn !== 2 && cdirIn !== 3) this.w.add(`${C}: 가공 방향(CDIR = ${cdirIn})이 2·3이 아니어서 G3으로 그림`, line);
    const cdir: 2 | 3 = cdirIn === 2 ? 2 : 3;
    // 나선 회전(반시계 1)·들어가기·나오기 원의 G(안 나사는 같은 회전, 밖 나사는 반대 회전)
    const s = cdir === 3 ? 1 : -1;
    const ga: 2 | 3 = inner ? cdir : cdir === 2 ? 3 : 2;
    const ffr = at(8);
    const dp = depth.d;
    const up = rfp >= dp ? 1 : -1;
    const safe = rfp + up * sdis;
    const len = Math.abs(rfp - dp);
    const rc = inner ? diath / 2 - wr : kdiam / 2 + wr;
    const rdiff = inner ? diath / 2 - wr : diath / 2 + wr;
    const rho = rdiff / 2;
    // 사분원 중심이 놓이는 원(나사 원 안쪽·바깥쪽으로 rho)
    const rm = inner ? rc - rho : rc + rho;
    const dz = ((pit / 4) * (2 * wr + rdiff)) / diath;
    const zIn = rfp + up * dz;
    const zOut = dp - up * dz;
    const cu = at(11);
    const cv = at(12);
    /** 중심에서 각 t 쪽으로 반지름 방향 rad, 그와 수직(반시계 쪽) tan만큼 간 프로그램 좌표 */
    const Q = (rad: number, tan: number, t: number): [number, number] => {
      const c = Math.cos(t);
      const n = Math.sin(t);
      return [cu + rad * c - tan * n, cv + rad * n + tan * c];
    };
    // 나선: 반 바퀴 수 half를 같은 조각 n개로(반 바퀴 이하 — 온 원 한 블록의 시작 = 끝을 피함)
    const half = (2 * len) / pit;
    const n = half > 1e-9 ? Math.max(1, Math.ceil(half - 1e-9)) : 0;
    const th = (k: number): number => (s * Math.PI * half * k) / n;
    const { go, move, stopped } = this.cycleMover(line);
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    const first = this.mb.count;
    this.inCycle = true;
    try {
      move(0, null, rtp, 0);
      if (inner) {
        move(0, Q(0, 0, 0), null, 0);
        move(0, null, safe, 0);
        move(1, Q(rm, -s * rho, 0), zIn, ffr);
      } else {
        move(0, Q(rm, -s * rho, 0), null, 0);
        move(0, null, safe, 0);
        if (Math.abs(safe - zIn) > 1e-9 * Math.max(1, Math.abs(safe))) move(1, null, zIn, ffr);
      }
      move(ga, Q(rc, 0, 0), rfp, ffr, Q(rm, 0, 0));
      for (let k = 1; k <= n && go(); k++) move(cdir, Q(rc, 0, th(k)), k === n ? dp : rfp - (up * len * k) / n, ffr, [cu, cv]);
      const te = n > 0 ? th(n) : 0;
      move(ga, Q(rm, s * rho, te), zOut, ffr, Q(rm, 0, te));
      if (inner) move(0, Q(0, 0, 0), null, 0);
      move(0, null, rtp, 0);
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    this.markIfFromBelow(first, rfp * this.scale, dp * this.scale, PLANE_AXES[this.plane]![2]!);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  /**
   * 밀링 사이클(POCKET1~4, SLOT1·2, LONGHOLE, CYCLE77)의 이동 도구:프로그램 좌표(평면 두 축 p·공구 축 w·원호 중심 c — 모두 절대)로 G0~G3 블록을 만들어
   * Runner에 넘기므로 프레임(TRANS·ROT·MIRROR·SCALE)·평면(G17~G19)을 그대로 따른다. 층·고리·홈·바퀴를 돌 때마다 go()로 이동 한도를 본다 —
   * 반복 한 번은 보통 이동을 하나 넘게 만들므로 반복 수도 남은 이동 수까지만(길이 0 이동만 만드는 아주 작은 절입·간격도 멈춘다).
   * 멈췄으면(stopped) 부른 쪽이 mb.overflow를 켜 run이 그 줄에서 "이동이 …개를 넘어 나머지는 읽지 않음"으로 읽기를 멈춘다
   */
  /** 631차: 나사 사이클이 산을 깎는 동안의 시작 각(아니면 null)과, 리드를 재는 축이 X인가 */
  private threadSf: number | null = null;
  private threadFace = false;
  private cycleMover(line: number): CycleMover {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const budget = Math.max(0, this.maxMoves - this.mb.count);
    let steps = 0;
    let stop = false;
    const b = new Block();
    return {
      go: (): boolean => {
        if (!stop && (this.mb.count >= this.maxMoves || ++steps > budget)) stop = true;
        return !stop;
      },
      move: (g, p, w, f, c, comp): void => {
        if (stop) return;
        b.reset();
        b.set(6, g, true);
        if (comp) b.set(6, comp, true);
        if (p) {
          b.set(LET(AX[a0]!), p[0], true);
          b.set(LET(AX[a1]!), p[1], true);
          b.axAbs |= (1 << a0) | (1 << a1);
        }
        if (w !== null) {
          b.set(LET(AX[a2]!), w, true);
          b.axAbs |= 1 << a2;
        }
        if (c) {
          b.set(LET(CENTER[a0]!), c[0], true);
          b.set(LET(CENTER[a1]!), c[1], true);
          b.cAbs = (1 << a0) | (1 << a1);
        }
        if (g !== 0 && f > 0) b.set(LET('F'), f, true);
        // 631차: 선반 사이클이 가는 길(펼치기가 적을 것). 원호의 가운데는 시작점에서
        if (this.log && this.lathe && p) {
          const at = this.told([this.pos[0]!, this.pos[1]!, this.pos[2]!]);
          const wide = this.axScale[0]! / this.scale;
          const lead = this.threadSf !== null && g === 1;
          this.log.step(line, lead ? TURN_THREAD : g, p[1], p[0], lead ? f : c ? c[1] - at[0] * wide : 0, lead ? +this.threadFace : c ? c[0] - at[2] : 0, lead ? 0 : f, comp ?? 0, this.threadSf ?? 0);
        }
        this.exec(b, line);
        if (this.mb.count >= this.maxMoves) stop = true;
      },
      stopped: () => stop,
    };
  }

  // ── 홈·긴 구멍 사이클 ──
  /**
   * LONGHOLE(원 위 긴 구멍)·SLOT1(원 위 홈)·SLOT2(원주 홈)(40차): SINUMERIK 840D sl/840D/840Di sl/840Di/810D 사이클 프로그래밍 설명서
   * (6FC5398-3BP20-0BA0, 2006-11 — 3.2절 사이클 설정, 3.4 LONGHOLE, 3.5 SLOT1, 3.6 SLOT2, 2.1 CYCLE81의 DP·DPR. 2008-01 독일어판 6FC5398-3BP20-1AA0도 같음)의 매개변수 차례·뜻대로.
   * LONGHOLE(RTP, RFP, SDIS, DP, DPR, NUM, LENG, CPA, CPO, RAD, STA1, INDA, FFD, FFP1, MID)
   * SLOT1(RTP, RFP, SDIS, DP, DPR, NUM, LENG, WID, CPA, CPO, RAD, STA1, INDA, FFD, FFP1, MID, CDIR, FAL, VARI, MIDF, FFP2, SSF, _FALD, _STA2)
   * SLOT2(RTP, RFP, SDIS, DP, DPR, NUM, AFSL, WID, CPA, CPO, RAD, STA1, INDA, FFD, FFP1, MID, CDIR, FAL, VARI, MIDF, FFP2, SSF, _FFCP)
   * - 자리: 원 중심 (CPA, CPO)·반지름 RAD, k번째는 STA1 + k × INDA(INDA = 0이면 360 / NUM). LONGHOLE·SLOT1은 긴 축이 반지름 방향이고 안쪽 끝이 원에 닿아
   *   바깥으로 LENG(끝에서 끝)만큼(설명서 그림), 너비는 LONGHOLE = 공구 지름, SLOT1 = WID. SLOT2는 원 위를 따라 STA1에서 반시계로 AFSL(양 끝 반원 중심 사이 각),
   *   너비 WID. AFSL이 360 이상이면 고리 홈(설명서: NUM = 1, AFSL = 369)
   * - 깊이: DPR이 0이 아니면 DPR(둘 다 있으면 DPR, DP와 다르면 알림 — CYCLE81 설명, cycleDepth), 아니면 DP. _ZSD[1] = 0이면 기준면 + 안전 거리부터, 1이면 기준면부터 MID 이하의 같은 절입으로
   *   가장 적은 층(MID = 0이면 한 번)
   * - LONGHOLE(설명서 순서): 후퇴 면에서 가까운 끝 위로 → 기준면 + 안전 거리 → 끝마다 다음 깊이로 G1(FFD) 진입하며 FFP1로 왕복 → 후퇴 면 →
   *   다음 구멍의 가까운 끝(가장 짧은 길). 마지막 구멍 뒤 그 자리에서 후퇴 면으로(독일어판 — 영어판은 그림을 가리키는데 그림이 없다)
   * - SLOT1·SLOT2 황삭: 공구 지름이 너비의 반보다 작으면 가운데가 남는다(설명서 — 보지 않음)는 설명에 맞춰 층마다 홈 둘레 고리 하나
   *   (반너비 = 너비/2 − FAL − 공구 반지름, FAL이 너무 크면 줄임)로 깎는다(정한 것). 진입은 층마다 같은 자리(설명서)인데 어디인지 적지 않아 가까운 끝 반원의 중심으로
   *   정했다. 너비 − 2 × FAL = 공구 지름이면 설명서대로 LONGHOLE처럼 양 끝에서 번갈아 진입하며 왕복. SLOT1의 바닥 여유 _FALD만큼 위까지
   * - 정삭(VARI 일의 자리 0·2): 후퇴 없이 안전 높이로 올라가 MIDF 이하 층마다(0이면 바닥 한 번) 홈 윤곽 한 바퀴(FFP2, 없으면 FFP1). 공구 지름 = 너비면 바닥만(중심선 한 번)
   * - 진입(SLOT1 VARI 십의 자리): 0 수직 G0, 1 수직 G1(FFD), 3 = 홈 가운데 축 위 왕복(LENG − WID 길이, _STA2 이하 각, FFD — 진입 자리에서 끝나게 시작 끝을 고름).
   *   LONGHOLE·SLOT2는 G1(FFD)
   * - SLOT2: 홈 사이 옮김은 VARI 십의 자리 0 = 후퇴 면에서 G0 직선, 1 = 후퇴 면 높이에서 원을 따라(_FFCP). 일의 자리 3 = 가장자리만 정삭(MID 층마다 윤곽 한 바퀴,
   *   설명서의 부드러운 접근은 그리지 않고 곧게 들어감). 가공 방향 CDIR은 2(G2)·3(G3)
   * - 그리지 않는 것(경고): 깊이·개수·크기가 없거나 맞지 않음, 공구가 홈보다 큼(알람 61105), 홈끼리 겹침(알람 61104), VARI가 맞지 않음(알람 61102)
   * - 반영하지 않는 것(경고): SSF(정삭 회전수)
   * 이동은 cycleMover로 프레임·평면을 따르고, 홈·층·왕복 행정마다 이동 한도를 본다. 앞의 G 모드·이송은 사이클 뒤 그대로다(설명서 3.2절)
   */
  private slot(name: 'LONGHOLE' | 'SLOT1' | 'SLOT2', a: (number | undefined)[], line: number): void {
    const long = name === 'LONGHOLE';
    const s1 = name === 'SLOT1';
    const s2 = name === 'SLOT2';
    const at = (k: number): number => a[k] ?? 0;
    const rtp = at(0);
    const rfp = at(1);
    const sdis = Math.abs(at(2));
    // 깊이: 상대 깊이 DPR은 기준면에서 후퇴 면 반대쪽으로(둘 다 있으면 DPR — cycleDepth)
    const depth = this.cycleDepth(a, 3, rtp, rfp, 1);
    if (!depth) {
      this.w.add(`${name}: 깊이(DP·DPR)가 없음 — 그리지 않음`, line);
      return;
    }
    if (this.planeAlarm(name, rtp, rfp, depth, line)) return;
    const dp = depth.d;
    const num = Math.round(at(5));
    // LONGHOLE·SLOT1은 LENG(길이), SLOT2는 AFSL(각)
    const size = Math.abs(at(6));
    // CPA 자리(SLOT은 앞에 WID가 있다)
    const k0 = long ? 7 : 8;
    const wid = long ? 0 : Math.abs(at(7));
    const cpa = at(k0);
    const cpo = at(k0 + 1);
    const rad = Math.abs(at(k0 + 2));
    const sta1 = at(k0 + 3);
    const inda = at(k0 + 4) || (num > 0 ? 360 / num : 0);
    const ffd = at(k0 + 5);
    const ffp1 = at(k0 + 6);
    const mid = Math.abs(at(k0 + 7));
    const cdir = Math.round(at(16));
    const fal = long ? 0 : Math.abs(at(17));
    const vari = long ? 1 : Math.round(at(18));
    const midf = long ? 0 : Math.abs(at(19));
    const ffp2 = (long ? 0 : at(20)) || ffp1;
    const ssf = long ? 0 : at(21);
    const fald = s1 ? Math.abs(at(22)) : 0;
    const sta2 = s1 ? Math.abs(at(23)) : 0;
    const ffcp = s2 ? at(22) : 0;
    const units = vari % 10;
    const tens = Math.floor(vari / 10) % 10;
    if (!long && !(vari >= 0 && vari < 100 && (s1 ? units <= 2 && (tens === 0 || tens === 1 || tens === 3) : units <= 3 && tens <= 1))) {
      this.w.add(`${name}: 가공 종류(VARI = ${vari})가 맞지 않음 — 그리지 않음`, line);
      return;
    }
    if (!(num > 0)) {
      this.w.add(`${name}: 개수(NUM)가 없음 — 그리지 않음`, line);
      return;
    }
    const rd = this.toolRadiusFor(this.dNum >= 0 ? this.dNum : undefined);
    if (rd === undefined) this.w.add(`${name}: 공구 반지름을 몰라 반지름 0으로 그림`, line);
    // 프로그램 단위 공구 반지름(toolRadiusFor는 표시 단위)
    const r = (rd ?? 0) / this.scale;
    // 홈 반너비(LONGHOLE = 공구 반지름)와 반지름 방향 양 끝 반원 중심의 거리(LONGHOLE·SLOT1)
    const hw = long ? r : wid / 2;
    const e1 = rad + hw;
    const e2 = rad + size - hw;
    const ring = s2 && size >= 360;
    if (!(size > 0) || (!long && !(wid > 0)) || (s1 && size < wid - 1e-9) || (s2 && !(rad > hw + 1e-9))) {
      this.w.add(`${name}: 홈 크기(${long ? 'LENG' : s1 ? 'LENG·WID' : 'AFSL·WID·RAD'})가 맞지 않음 — 그리지 않음`, line);
      return;
    }
    if (long ? size < 2 * r - 1e-9 : 2 * r > wid + 1e-9) {
      this.w.add(`${name}: 공구가 홈보다 큼(알람 61105) — 그리지 않음`, line);
      return;
    }
    const angOf = (k: number): number => sta1 + k * inda;
    if (num > 1) {
      // 홈끼리 겹침(알람 61104): 시작 각을 0~360으로 접어 이웃끼리 본다(반지름 방향 홈은 안쪽 끝끼리 가장 가깝다)
      const st = Array.from({ length: num }, (_, k) => ((angOf(k) % 360) + 360) % 360).sort((x, y) => x - y);
      let clash = ring;
      for (let k = 0; k < num && !clash; k++) {
        const gap = (k + 1 < num ? st[k + 1]! : st[0]! + 360) - st[k]!;
        if (s2) {
          const free = gap - size;
          clash = free < -1e-9 || 2 * rad * Math.sin((free * DEG) / 2) < wid - 1e-9;
        } else clash = e1 * Math.sin((Math.min(gap, 360 - gap) * DEG) / 2) < hw - 1e-9;
      }
      if (clash) {
        this.w.add(`${name}: 홈끼리 겹침(알람 61104) — 그리지 않음`, line);
        return;
      }
    }
    this.depthDiffers(name, depth, line);
    // 가공 방향: SLOT1 = POCKET3와 같음(0 하향·1 상향 — 주축 방향으로 셈, 2 G2, 3 G3), SLOT2는 2·3만
    let dirc = cdir;
    if (!long && (s2 ? dirc !== 2 && dirc !== 3 : dirc < 0 || dirc > 3)) {
      this.w.add(`${name}: 가공 방향(CDIR = ${cdir})이 맞지 않아 하향으로 그림`, line);
      dirc = 0;
    }
    const ccw = dirc === 2 ? false : dirc === 3 ? true : dirc === 1 ? this.spindleDir === 4 : this.spindleDir !== 4;
    const finishing = units === 0 || units === 2;
    if (ssf && finishing) this.w.add(`${name}: 정삭 회전수(SSF)는 반영하지 않음`, line);
    const oscillate = s1 && tens === 3;
    if (oscillate && !(sta2 > 0)) this.w.add('SLOT1: 왕복 진입 각(_STA2)이 없어 수직 이송으로 그림', line);
    // 마무리 여유(너비와 공구로 허용되는 것보다 크면 그 최대로 — 설명서)와 황삭 고리·정삭 윤곽의 반너비
    const falE = Math.min(fal, Math.max(0, hw - r));
    const hr = hw - falE - r;
    const hf = hw - r;
    const up = rfp >= dp ? 1 : -1;
    const safe = rfp + up * sdis;
    const top = (this.zsd.get(1) ?? 0) === 1 ? rfp : safe;
    /** from에서 to까지 step 이하 같은 절입의 층 수(가장 적은 수, step = 0이면 한 번) */
    const levelCount = (from: number, to: number, step: number): number => {
      const total = up * (from - to);
      return total > 1e-9 && step > 0 ? Math.max(1, Math.ceil(total / step - 1e-9)) : 1;
    };
    const levelAt = (from: number, to: number, n: number, k: number): number => (k >= n - 1 ? to : from - ((from - to) * (k + 1)) / n);
    const C: P2 = [cpa, cpo];
    const onRay = (deg: number, rr: number): P2 => [cpa + rr * Math.cos(deg * DEG), cpo + rr * Math.sin(deg * DEG)];
    const dist = (p: P2, q: P2): number => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const [a0, a1] = PLANE_AXES[this.plane]!;

    const { go, move, stopped } = this.cycleMover(line);
    /** 홈 k 하나: 가까운 끝 E에서 들어가 층마다 깎고, 끝난 평면 자리를 돌려준다 */
    const cutSlot = (k: number, last: P2): P2 => {
      const al = angOf(k);
      // 축 위 양 끝(반원 중심): LONGHOLE·SLOT1은 반지름 방향 안쪽·바깥쪽, SLOT2는 원 위 시작·끝 각
      const A = s2 ? onRay(al, rad) : onRay(al, e1);
      const B = s2 ? (ring ? A : onRay(al + size, rad)) : onRay(al, e2);
      const eA = dist(last, A) <= dist(last, B);
      const E = eA ? A : B;
      const O = eA ? B : A;
      /** 중심선을 따라 지금 끝(atE)에서 다른 끝으로(SLOT2는 원호, 고리면 한 바퀴) */
      const traverse = (atE: boolean, f: number): void => {
        const to = atE ? O : E;
        if (!s2) return move(1, to, null, f);
        if (ring) {
          const half = onRay(al + 180, rad);
          move(ccw ? 3 : 2, half, null, f, C);
          return move(ccw ? 3 : 2, A, null, f, C);
        }
        // 시작 끝(A)에서 끝(B)으로는 반시계
        move((atE ? eA : !eA) ? 3 : 2, to, null, f, C);
      };
      /** 진입 끝(E)에서 반너비 hh의 홈 둘레 한 바퀴(가공 방향 ccw)를 돌고 E로 돌아온다 */
      const loop = (hh: number, f: number): void => {
        if (s2) return arcLoop(hh, f);
        const L = dist(E, O);
        const d: P2 = L > 1e-9 ? [(O[0] - E[0]) / L, (O[1] - E[1]) / L] : [Math.cos(al * DEG), Math.sin(al * DEG)];
        const n: P2 = [-d[1], d[0]];
        const pt = (p: P2, sd: number, sn: number): P2 => [p[0] + sd * d[0] + sn * n[0], p[1] + sd * d[1] + sn * n[1]];
        const S = pt(E, -hh, 0);
        move(1, S, null, f);
        if (L <= 1e-9) {
          move(ccw ? 3 : 2, pt(E, hh, 0), null, f, E);
          move(ccw ? 3 : 2, S, null, f, E);
        } else {
          const g = ccw ? 3 : 2;
          const sn = ccw ? -1 : 1;
          move(g, pt(E, 0, sn * hh), null, f, E);
          move(1, pt(O, 0, sn * hh), null, f);
          move(g, pt(O, 0, -sn * hh), null, f, O);
          move(1, pt(E, 0, -sn * hh), null, f);
          move(g, S, null, f, E);
        }
        move(1, E, null, f);
      };
      /** SLOT2: 원 위 홈 둘레(바깥 원호·끝 반원·안쪽 원호·끝 반원). 고리 홈이면 바깥 원과 안쪽 원 */
      const arcLoop = (hh: number, f: number): void => {
        if (ring) {
          const o = onRay(al, rad + hh);
          const i = onRay(al, rad - hh);
          move(1, o, null, f);
          move(ccw ? 3 : 2, onRay(al + 180, rad + hh), null, f, C);
          move(ccw ? 3 : 2, o, null, f, C);
          move(1, i, null, f);
          move(ccw ? 2 : 3, onRay(al + 180, rad - hh), null, f, C);
          move(ccw ? 2 : 3, i, null, f, C);
          move(1, E, null, f);
          return;
        }
        const a2 = al + size;
        // 끝 반원 꼭대기(홈 몸통에서 먼 쪽) — A는 각이 작아지는 쪽, B는 커지는 쪽
        const SA: P2 = [A[0] + hh * Math.sin(al * DEG), A[1] - hh * Math.cos(al * DEG)];
        const SB: P2 = [B[0] - hh * Math.sin(a2 * DEG), B[1] + hh * Math.cos(a2 * DEG)];
        const Ao = onRay(al, rad + hh);
        const Ai = onRay(al, rad - hh);
        const Bo = onRay(a2, rad + hh);
        const Bi = onRay(a2, rad - hh);
        // 반시계 한 바퀴(홈이 왼쪽): A 반원 꼭대기 → A 바깥 → (바깥 원호) → B 바깥 → (B 반원) → B 안쪽 → (안쪽 원호, 시계) → A 안쪽 → A 반원 꼭대기
        type Seg = { to: P2; c: P2; g: 2 | 3 };
        const fromA: Seg[] = [
          { to: Ao, c: A, g: 3 },
          { to: Bo, c: C, g: 3 },
          { to: SB, c: B, g: 3 },
          { to: Bi, c: B, g: 3 },
          { to: Ai, c: C, g: 2 },
          { to: SA, c: A, g: 3 },
        ];
        // 진입 끝에서 시작하도록 돌리고(B면 B 반원 꼭대기부터), 시계 방향이면 거꾸로 돈다
        const start = eA ? SA : SB;
        let segs = eA ? fromA : [...fromA.slice(3), ...fromA.slice(0, 3)];
        let pts: P2[] = [start, ...segs.map((s) => s.to)];
        if (!ccw) {
          segs = segs.slice().reverse().map((s) => ({ ...s, g: s.g === 3 ? 2 : 3 }) as Seg);
          pts = pts.slice().reverse();
        }
        move(1, start, null, f);
        segs.forEach((s, i) => move(s.g, pts[i + 1]!, null, f, s.c));
        move(1, E, null, f);
      };
      /** 지금 높이(cur)에서 깊이 d까지 진입(끝 end에서) — SLOT1 왕복 진입은 다른 끝 other와 사이를 오가며 */
      let cur = safe;
      const infeed = (d: number, end: P2, other: P2): void => {
        if (oscillate && sta2 > 0) {
          const L = dist(end, other);
          const drop = Math.abs(cur - d);
          if (L > 1e-9 && drop > 1e-12) {
            const strokes = Math.max(1, Math.ceil(drop / (L * Math.tan(Math.min(sta2, 89.9) * DEG)) - 1e-9));
            // 마지막 행정이 end에서 끝나게: 홀수면 다른 끝에서 시작
            if (strokes % 2 === 1) move(1, other, null, ffd);
            for (let i = 1; i <= strokes && go(); i++) move(1, (strokes - i) % 2 === 0 ? end : other, cur - ((cur - d) * i) / strokes, ffd);
            cur = d;
            return;
          }
        }
        move(s1 && tens === 0 ? 0 : 1, null, d, ffd);
        cur = d;
      };
      let atE = true;
      const narrow = hr <= 1e-9;
      if (units !== 2 && units !== 3) {
        // 황삭: 바닥 여유(_FALD)만큼 위까지 MID 층
        const to = dp + up * fald;
        const n = levelCount(top, to, mid);
        for (let i = 0; i < n && go(); i++) {
          const lev = levelAt(top, to, n, i);
          if (narrow) {
            // 공구 지름 = 홈 너비(LONGHOLE·SLOT): 양 끝에서 번갈아 진입하며 중심선 왕복
            infeed(lev, atE ? E : O, atE ? O : E);
            traverse(atE, ffp1);
            if (!ring) atE = !atE;
          } else {
            infeed(lev, E, O);
            loop(hr, ffp1);
          }
        }
      }
      if (finishing || units === 3) {
        // 정삭: 안전 높이로 올라가 진입 끝에서 층마다 윤곽 한 바퀴(가장자리만 정삭은 MID, 그 밖은 MIDF 층 — 0이면 바닥 한 번)
        if (units === 0) {
          move(0, null, safe, 0);
          cur = safe;
        }
        const here = atE ? E : O;
        if (hf <= 1e-9) {
          // 공구 지름 = 홈 너비: 바닥만(중심선 한 번)
          move(1, null, dp, ffd);
          cur = dp;
          traverse(atE, ffp2);
          if (!ring) atE = !atE;
        } else {
          // 왕복 황삭이 다른 끝에서 끝났으면 안전 높이에서 진입 끝으로
          if (here !== E) move(0, E, null, 0);
          atE = true;
          const step = units === 3 ? mid : midf;
          const n = levelCount(top, dp, step);
          for (let i = 0; i < n && go(); i++) {
            move(1, null, levelAt(top, dp, n, i), ffd);
            loop(hf, ffp2);
          }
        }
      }
      return atE ? E : O;
    };

    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    const first = this.mb.count;
    this.inCycle = true;
    try {
      let last: P2 = [this.progCoord(a0), this.progCoord(a1)];
      // 후퇴 면으로 올라가(공구 축) 홈마다: 후퇴 면에서 진입 끝 위로 → 기준면 + 안전 거리 → 깎기 → 후퇴 면
      move(0, null, rtp, 0);
      for (let k = 0; k < num && go(); k++) {
        const al = angOf(k);
        const A = s2 ? onRay(al, rad) : onRay(al, e1);
        const B = s2 ? (ring ? A : onRay(al + size, rad)) : onRay(al, e2);
        const E = dist(last, A) <= dist(last, B) ? A : B;
        // SLOT2 VARI 1x: 홈 사이는 후퇴 면 높이에서 원을 따라 _FFCP로(INDA 방향)
        if (k > 0 && s2 && tens === 1) move(inda >= 0 ? 3 : 2, E, null, ffcp, C);
        else move(0, E, null, 0);
        move(0, null, safe, 0);
        last = cutSlot(k, last);
        move(0, null, rtp, 0);
      }
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    this.markIfFromBelow(first, rfp * this.scale, dp * this.scale, PLANE_AXES[this.plane]![2]!);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 평면 밀링 CYCLE71(44차) ──
  /**
   * CYCLE71(_RTP, _RFP, _SDIS, _DP, _PA, _PO, _LENG, _WID, _STA, _MID, _MIDA, _FDP, _FALD, _FFP1, _VARI, _FDP1) — 사각 면 밀링. 설명서(6FC5398-3BP20-0BA0, 2006-11)
   * 3.11절 156~162쪽. _RTP·_RFP·_SDIS는 CYCLE81 설명(알람 61101 — planeAlarm), _STA·_MID·_FFP1은 POCKET3 설명, _ZSD[1]은 밀링 사이클 설정을 따른다(162쪽).
   * - 면: (_PA, _PO)에서 첫 축과 _STA만큼 돈 긴 축으로 _LENG, 그와 수직으로 _WID(부호가 놓이는 쪽 — 157·161쪽)
   * - 순서(159쪽): 지금 높이에서 G0으로 진입 자리 → 기준면 + 안전 거리 → 가공 높이까지 G0(진입은 면 밖에서 — 156쪽). 거친 깎기(_VARI 일의 자리 1)는 _DP + _FALD까지
   *   _MID 이하의 같은 절입으로 위에서부터 층마다(_ZSD[1] = 0이면 기준면 + 안전 거리부터, 1이면 기준면부터 — 포켓과 같음), 다듬질(2)은 _DP에서 한 번.
   *   끝나면 지금 자리에서 후퇴 면으로(160쪽)
   * - 길(_VARI 십의 자리): 1·3 = 긴 축과 나란히, 2·4 = 수직 축과 나란히 깎고, 1·2는 한 방향(길 끝에서 들어 올려 급속으로 다음 길 시작 — 거친 깎기는 그 층 + 안전 거리,
   *   다듬질은 _DP + _FALD + 안전 거리까지 — 160쪽), 3·4는 오가며(길 끝에서 면 밖으로 다음 길로 옮김)
   * - 폭 절입(159·161쪽): 첫 길은 가장자리에서 꼭 _MIDA만큼 물리도록(공구 중심 = _MIDA − 공구 반지름), 마지막 길의 공구 중심은 너비 + _FDP1 − 공구 반지름,
   *   그 사이는 _MIDA 이하의 같은 간격. _MIDA가 0이면 공구 지름의 80 %
   * 여기서 정한 것: 길의 양 끝은 면 가장자리에서 공구 반지름 + _FDP만큼 밖(진입이 면 밖에서 되게 — 설명서 그림은 _FDP만 보임), 오가는 길 사이 옮김은 FFP1 이송,
   * 층 사이는 그 층 + 안전 거리로 올라 첫 길 시작에서 다시 들어감(설명서: "깊이 진입은 거친 깎기와 같은 자리").
   * 그리지 않는 것(경고): 깊이 없음, _LENG·_WID 없음, _VARI가 맞지 않음(알람 61002), 공구 반지름·_MIDA를 몰라 폭 절입을 정할 수 없음
   */
  private cycle71(a: (number | undefined)[], line: number): void {
    const at = (k: number): number => a[k] ?? 0;
    const rtp = at(0);
    const rfp = at(1);
    const sdis = Math.abs(at(2));
    if (a[3] === undefined) {
      this.w.add('CYCLE71: 깊이(_DP)가 없음 — 그리지 않음', line);
      return;
    }
    const dp = at(3);
    if (this.planeAlarm('CYCLE71', rtp, rfp, { d: dp, rel: false }, line)) return;
    const leng = at(6);
    const wid = at(7);
    const mid = Math.abs(at(9));
    const fdp = Math.abs(at(11));
    const fald = Math.abs(at(12));
    const ffp1 = at(13);
    const vari = Math.round(at(14));
    const fdp1 = Math.abs(at(15));
    const units = vari % 10;
    const tens = Math.floor(vari / 10);
    if (!(vari > 0 && (units === 1 || units === 2) && tens >= 1 && tens <= 4)) {
      this.w.add(`CYCLE71: 가공 종류(_VARI = ${vari})가 맞지 않음(알람 61002) — 그리지 않음`, line);
      return;
    }
    if (!(Math.abs(leng) > 0 && Math.abs(wid) > 0)) {
      this.w.add('CYCLE71: 면 크기(_LENG·_WID)가 없음 — 그리지 않음', line);
      return;
    }
    const rd = this.toolRadiusFor(this.dNum >= 0 ? this.dNum : undefined);
    const r = (rd ?? 0) / this.scale;
    const mida = Math.abs(at(10)) > 0 ? Math.abs(at(10)) : 1.6 * r;
    if (!(mida > 0)) {
      this.w.add('CYCLE71: 공구 반지름을 몰라 폭 절입(_MIDA)을 정할 수 없음 — 그리지 않음', line);
      return;
    }
    if (rd === undefined) this.w.add('CYCLE71: 공구 반지름을 몰라 반지름 0으로 그림', line);
    if (!(fdp > 0)) this.w.add('CYCLE71: 물러남(_FDP)이 0 — 설명서는 0보다 커야 한다고 함(0으로 그림)', line);
    // 지역 좌표: u = 긴 축(_STA), v = 수직 축. 깎는 축 c와 폭을 옮기는 축 t(십의 자리 1·3 = u를 따라 깎음)
    const ang = at(8) * DEG;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const pa = at(4);
    const po = at(5);
    const alongU = tens === 1 || tens === 3;
    const alt = tens === 3 || tens === 4;
    const sgU = Math.sign(leng) || 1;
    const sgV = Math.sign(wid) || 1;
    const P = (c: number, t: number): P2 => {
      const lu = alongU ? c * sgU : t * sgU;
      const lv = alongU ? t * sgV : c * sgV;
      return [pa + lu * ca - lv * sa, po + lu * sa + lv * ca];
    };
    const cLen = alongU ? Math.abs(leng) : Math.abs(wid);
    const tLen = alongU ? Math.abs(wid) : Math.abs(leng);
    const c0 = -(r + fdp);
    const c1 = cLen + r + fdp;
    const t0 = mida - r;
    const t1 = tLen + fdp1 - r;
    const nT = t1 > t0 + 1e-9 ? Math.max(1, Math.ceil((t1 - t0) / mida - 1e-9)) : 0;
    const tAt = (k: number): number => (nT === 0 ? t0 : k >= nT ? t1 : t0 + ((t1 - t0) * k) / nT);
    const up = rfp >= dp ? 1 : -1;
    const safe = rfp + up * sdis;
    const top = (this.zsd.get(1) ?? 0) === 1 ? rfp : safe;
    const to = units === 1 ? dp + up * fald : dp;
    const total = up * (top - to);
    // 거친 깎기의 끝(_DP + _FALD)이 시작 높이보다 위면 깎을 것이 없다(층 없이 후퇴 면으로)
    const nL = units === 2 ? 1 : total < -1e-9 ? 0 : total > 1e-9 && mid > 0 ? Math.max(1, Math.ceil(total / mid - 1e-9)) : 1;
    const levelAt = (k: number): number => (units === 2 || k >= nL - 1 ? to : top - ((top - to) * (k + 1)) / nL);
    const { go, move, stopped } = this.cycleMover(line);
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    const first = this.mb.count;
    this.inCycle = true;
    try {
      // 지금 높이에서 진입 자리 위 → 기준면 + 안전 거리
      move(0, P(c0, tAt(0)), null, 0);
      move(0, null, safe, 0);
      for (let k = 0; k < nL && go(); k++) {
        const L = levelAt(k);
        const lift = units === 2 ? dp + up * (fald + sdis) : L + up * sdis;
        for (let i = 0; i <= nT && go(); i++) {
          const back = alt && i % 2 === 1;
          const s0 = back ? c1 : c0;
          const s1 = back ? c0 : c1;
          const t = tAt(i);
          if (i === 0) {
            move(0, P(s0, t), null, 0);
            move(0, null, L, 0);
          } else if (alt) move(1, P(s0, t), null, ffp1);
          else {
            move(0, null, lift, 0);
            move(0, P(s0, t), null, 0);
            move(0, null, L, 0);
          }
          move(1, P(s1, t), null, ffp1);
        }
        // 다음 층은 그 층 + 안전 거리로 올라 첫 길 시작에서
        if (k + 1 < nL) {
          move(0, null, lift, 0);
          move(0, P(c0, tAt(0)), null, 0);
        }
      }
      move(0, null, rtp, 0);
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    this.markIfFromBelow(first, rfp * this.scale, dp * this.scale, PLANE_AXES[this.plane]![2]!);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 윤곽 밀링 CYCLE72(46차) ──
  /**
   * CYCLE72(_KNAME, _RTP, _RFP, _SDIS, _DP, _MID, _FAL, _FALD, _FFP1, _FFD, _VARI, _RL, _AS1, _LP1, _FF3, _AS2, _LP2) — 설명서(6FC5398-3BP20-0BA0, 2006-11)
   * 3.12절 163~170쪽. 윤곽 _KNAME(이름·"표지1:표지2"·"이름:표지1:표지2" — CYCLE95와 같은 찾기, contourRange·readContour)을 지금 평면에서 층마다 돈다.
   * _RTP·_RFP·_SDIS는 CYCLE81(planeAlarm), _MID·_FAL·_FALD·_FFP1은 POCKET3, _DP는 CYCLE71, _ZSD[1]은 밀링 사이클 설정을 따른다(170쪽).
   * - 층(163·167쪽): 거친 깎기(_VARI 일의 자리 1)는 _DP + _FALD까지, 다듬질(2)은 _DP까지 _MID 이하의 같은 절입(_ZSD[1] = 0이면 기준면 + 안전 거리부터,
   *   1이면 기준면부터 — CYCLE71과 같음). 거친 깎기는 윤곽을 공구 쪽으로 _FAL만큼 옮긴 길(g7xOffset — 보정 반지름에 더하는 Siemens OFFN과 같은 뜻)을 돈다
   * - 반경 보정(_RL, 164·169쪽): 41·42면 사이클이 접근 시작으로 가는 블록에서 G41·G42를 켠다(167쪽). 이동은 프로그램 경로(윤곽)로 쌓고 보정 구간(compRuns)에
   *   적으므로 보정 경로(comp.ts)가 사용자가 G41·G42로 쓴 윤곽과 같은 길로 공구 중심을 그린다. 40이면 보정 없이 윤곽이 곧 공구 중심이고 _FAL은 0이어야 한다(169쪽)
   * - 접근·물러남(_AS1·_AS2·_LP1·_LP2, 164·169~170쪽): 일의 자리 1 접선 직선·2 사분원·3 반원, 십의 자리 0 평면·1 3D(층 + 안전 거리와 층 사이를 오르내림).
   *   _AS2를 주지 않으면 접근과 같은 꼴(_LP2가 없으면 _LP1). 길이는 사이클이 쓰는 부드러운 접근·물러남(SAR)의 DISR 뜻을 따른다(840D sl 프로그래밍 설명서
   *   6FC5398-1BP40-5BA2, 11.4절 269쪽): 직선은 공구 날 끝에서 윤곽 시작까지(공구 중심은 _LP1 + 공구 반지름, G40이면 공구 중심에서 — 170쪽),
   *   원은 공구 중심 길의 반지름. 그래서 프로그램 경로의 원호는 보정 쪽에 중심을 둔 반지름 _LP1 + 공구 반지름이다(보정하면 _LP1). G40은 직선만(170쪽)
   * - 차례(167쪽): 지금 높이에서 접근 시작으로(G0·G1 — _VARI 십의 자리, G1 이송은 _FF3, 없으면 _FFP1 — 170쪽) → 층 + 안전 거리 → _FFD로 층 → 접근(_FFP1,
   *   3D면 _FFD) → 윤곽(_FFP1) → 물러남(_FFP1) → 층 사이 들어 올림(_VARI 백의 자리: 0 _RTP, 1 _RFP + _SDIS, 2 층 + _SDIS, 3 그대로) → 다음 층.
   *   끝나면 물러남 끝 위 _RTP(167쪽)
   * 여기서 정한 것(경고): 층마다 들어 올린 뒤 보정을 끄고(G40) 공구 중심 자리로 옮긴 다음 접근 시작으로 가며 다시 켠다(보정 경로의 나오기·들어가기가 실제 공구 중심
   * 길과 같게 — 프로그램 경로에는 공구 반지름만큼 옮기는 짧은 이동이 보임), 3D 물러남은 안전 거리만큼 오른다.
   * 그리지 않는 것(경고): _KNAME·_DP 없음, 알람 61101·61002(_VARI)·61116(_LP1·_LP2 = 0)·61000(D0), _RL·_AS1·_AS2가 맞지 않음, 윤곽 블록이 둘보다 적음(163쪽)
   */
  private cycle72(a: (number | undefined)[], kname: string | undefined, line: number): void {
    const C = 'CYCLE72';
    if (!kname || !kname.trim()) {
      this.w.add(`${C}: 윤곽 이름(_KNAME)이 없음 — 그리지 않음`, line);
      return;
    }
    const at = (k: number): number => a[k] ?? 0;
    const rtp = at(1);
    const rfp = at(2);
    const sdis = Math.abs(at(3));
    if (a[4] === undefined) {
      this.w.add(`${C}: 깊이(_DP)가 없음 — 그리지 않음`, line);
      return;
    }
    const dp = at(4);
    if (this.planeAlarm(C, rtp, rfp, { d: dp, rel: false }, line)) return;
    const mid = Math.abs(at(5));
    let fal = Math.abs(at(6));
    const fald = Math.abs(at(7));
    const ffp1 = at(8);
    const ffd = at(9);
    const vari = Math.round(at(10));
    const v1 = vari % 10;
    const v10 = Math.floor(vari / 10) % 10;
    const v100 = Math.floor(vari / 100);
    if (!(vari > 0 && (v1 === 1 || v1 === 2) && v10 <= 1 && v100 <= 3)) {
      this.w.add(`${C}: 가공 종류(_VARI = ${vari})가 맞지 않음(알람 61002) — 그리지 않음`, line);
      return;
    }
    const rl = Math.round(at(11));
    if (rl !== 40 && rl !== 41 && rl !== 42) {
      this.w.add(`${C}: 윤곽 쪽(_RL = ${rl})이 40·41·42가 아님 — 그리지 않음`, line);
      return;
    }
    const asOk = (v: number): boolean => v >= 1 && v < 20 && v % 10 >= 1 && v % 10 <= 3;
    const as1 = Math.round(at(12));
    if (!asOk(as1)) {
      this.w.add(`${C}: 접근 방식(_AS1 = ${as1})이 맞지 않음 — 그리지 않음`, line);
      return;
    }
    const as2Given = Math.round(at(15)) !== 0;
    const as2 = as2Given ? Math.round(at(15)) : as1;
    if (!asOk(as2)) {
      this.w.add(`${C}: 물러남 방식(_AS2 = ${as2})이 맞지 않음 — 그리지 않음`, line);
      return;
    }
    const lp1 = Math.abs(at(13));
    if (!(lp1 > 0)) {
      this.w.add(`${C}: 접근 길이·반지름(_LP1)이 0(알람 61116) — 그리지 않음`, line);
      return;
    }
    let lp2 = Math.abs(at(16));
    if (!(lp2 > 0)) {
      if (as2Given) {
        this.w.add(`${C}: 물러남 길이·반지름(_LP2)이 0(알람 61116) — 그리지 않음`, line);
        return;
      }
      lp2 = lp1;
    }
    if (this.dNum === 0) {
      this.w.add(`${C}: 공구 보정이 없음(D0 — 알람 61000) — 그리지 않음`, line);
      return;
    }
    const range = this.contourRange(kname, line, C);
    if (!range) return;
    const prof = this.readContour(range[0], range[1], line, C);
    if (!prof) return;
    if (prof.blocks < 2) {
      this.w.add(`${C}: 윤곽 블록이 2개보다 적음(설명서 163쪽 — 시작점과 끝점) — 그리지 않음`, line);
      return;
    }
    const cut = g7xCorners(prof.els, prof.corners);
    if (cut.failed) this.w.add(`${C}: 모서리 둥글리기·모따기(RND·CHF·CHR)를 넣을 수 없음 — 모서리 그대로 그림`, line);
    let els = cut.els;
    if (!els.length) {
      this.w.add(`${C}: 윤곽 점이 모자람 — 그리지 않음`, line);
      return;
    }
    const s = this.scale;
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    // 보정 쪽: 41 = 왼쪽(+1), 42 = 오른쪽(-1), 40 = 가운데(0)
    const sigma = rl === 41 ? 1 : rl === 42 ? -1 : 0;
    if (this.comp) this.w.add(`${C}: 반경 보정(G41·G42)이 켜진 채 부름 — 사이클이 보정을 다시 고르고 끝에서 끔(G40)`, line);
    if (!sigma && fal > 0) {
      this.w.add(`${C}: 가운데(_RL = 40)로 돌면 _FAL은 0이어야 함(설명서 169쪽) — 여유 없이 그림`, line);
      fal = 0;
    }
    let k1 = as1 % 10;
    let k2 = as2 % 10;
    if (!sigma && (k1 !== 1 || k2 !== 1)) {
      this.w.add(`${C}: 가운데(_RL = 40)는 직선으로만 접근·물러남(설명서 170쪽) — 직선으로 그림`, line);
      k1 = 1;
      k2 = 1;
    }
    const rd = sigma ? this.toolRadiusFor(this.dNum >= 0 ? this.dNum : undefined) : 0;
    if (rd === undefined) this.w.add(`${C}: 공구 반지름을 몰라 접근·물러남 길을 반지름 0으로 셈 — 보정 경로는 공구 반지름을 알아야 그림`, line);
    const r = Math.abs(rd ?? 0);
    const rough = v1 === 1;
    if (rough && fal > 0) {
      els = g7xOffset(els, fal * s, sigma);
      if (!els.length) {
        this.w.add(`${C}: 다듬질 여유(_FAL)를 둔 윤곽이 남지 않음 — 그리지 않음`, line);
        return;
      }
    }
    // 층(공구 축, 프로그램 단위)
    const up = rfp >= dp ? 1 : -1;
    const safe = rfp + up * sdis;
    const top = (this.zsd.get(1) ?? 0) === 1 ? rfp : safe;
    const to = rough ? dp + up * fald : dp;
    const total = up * (top - to);
    const nL = total < -1e-9 ? 0 : total > 1e-9 && mid > 0 ? Math.max(1, Math.ceil(total / mid - 1e-9)) : 1;
    if (!nL) {
      this.w.add(`${C}: 거친 깎기 끝(_DP + _FALD)이 시작 높이보다 위 — 깎을 층이 없음`, line);
      return;
    }
    const levelAt = (k: number): number => (k >= nL - 1 ? to : top - ((top - to) * (k + 1)) / nL);
    // 접근·물러남(평면 두 축, 표시 단위 — 프로그램 경로). tn = 단위 접선, 보정 쪽 법선 = σ × 왼쪽 법선
    const tn = (e: G7xEl, atEnd: boolean): P2 => {
      if (!e.arc) {
        const l = Math.hypot(e.eu - e.su, e.ev - e.sv) || 1;
        return [(e.eu - e.su) / l, (e.ev - e.sv) / l];
      }
      const pu = (atEnd ? e.eu : e.su) - e.cu;
      const pv = (atEnd ? e.ev : e.sv) - e.cv;
      const rr = Math.hypot(pu, pv) || 1;
      const sg = Math.sign(e.sweep);
      return [(-pv / rr) * sg, (pu / rr) * sg];
    };
    const e0 = els[0]!;
    const eN = els[els.length - 1]!;
    const S: P2 = [e0.su, e0.sv];
    const E: P2 = [eN.eu, eN.ev];
    const t0 = tn(e0, false);
    const t1 = tn(eN, true);
    const n0: P2 = [-t0[1] * sigma, t0[0] * sigma];
    const n1: P2 = [-t1[1] * sigma, t1[0] * sigma];
    type Lead = { p: P2; c: P2 | null; sweep: number; len: number };
    const lead = (kind: number, lp: number, P: P2, t: P2, n: P2, dir: 1 | -1): Lead => {
      // dir = -1: 접근(p에서 P로), 1: 물러남(P에서 p로). 프로그램 경로의 길이·반지름 = LP + 공구 반지름
      const L = lp * s + r;
      if (kind === 1) return { p: [P[0] + dir * L * t[0], P[1] + dir * L * t[1]], c: null, sweep: 0, len: L };
      const c: P2 = [P[0] + L * n[0], P[1] + L * n[1]];
      if (kind === 2) return { p: [c[0] + dir * L * t[0], c[1] + dir * L * t[1]], c, sweep: (sigma * Math.PI) / 2, len: L };
      return { p: [P[0] + 2 * L * n[0], P[1] + 2 * L * n[1]], c, sweep: sigma * Math.PI, len: L };
    };
    const ap = lead(k1, lp1, S, t0, n0, -1);
    const rt = lead(k2, lp2, E, t1, n1, 1);
    // 물러남 끝의 공구 중심(보정 경로의 끝 — 직선은 보정 쪽으로 반지름, 원호는 중심 쪽으로 반지름)
    const cR: P2 = rt.c
      ? [rt.c[0] + (rt.p[0] - rt.c[0]) * (1 - r / rt.len), rt.c[1] + (rt.p[1] - rt.c[1]) * (1 - r / rt.len)]
      : [rt.p[0] + r * n1[0], rt.p[1] + r * n1[1]];
    let ext = 1;
    for (const e of els) ext = Math.max(ext, Math.abs(e.su), Math.abs(e.sv), Math.abs(e.eu), Math.abs(e.ev));
    const tol = 1e-9 * ext;
    const gInt: 0 | 1 = v10 === 1 ? 1 : 0;
    const fInt = (a[14] ?? 0) > 0 ? a[14]! : ffp1;
    const compOn: 40 | 41 | 42 = sigma > 0 ? 41 : sigma < 0 ? 42 : 40;
    const ap3d = Math.floor(as1 / 10) === 1;
    const rt3d = Math.floor(as2 / 10) === 1;

    const { go, move, stopped } = this.cycleMover(line);
    const put = (g: 0 | 1 | 2 | 3, p: P2 | null, w: number | null, f: number, c?: P2 | null, comp?: 40 | 41 | 42): void =>
      move(g, p ? [p[0] / this.axScale[a0]!, p[1] / this.axScale[a1]!] : null, w, f, c ? [c[0] / s, c[1] / s] : undefined, comp);
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    const first = this.mb.count;
    let h = NaN;
    const toW = (g: 0 | 1, w: number, f: number): void => {
      if (Math.abs(w - h) <= 1e-12 * Math.max(1, Math.abs(w))) return;
      put(g, null, w, f);
      h = w;
    };
    this.inCycle = true;
    try {
      for (let k = 0; k < nL && go(); k++) {
        const L = levelAt(k);
        const above = L + up * sdis;
        // 접근 시작으로(보정을 켜는 블록 — 167쪽) → 층 + 안전 거리
        put(gInt, ap.p, null, fInt, null, compOn);
        toW(gInt, above, fInt);
        // 접근: 평면이면 _FFD로 층에 내려가 _FFP1, 3D면 내려가며 _FFD
        if (!ap3d) toW(1, L, ffd);
        put(ap.c ? (ap.sweep > 0 ? 3 : 2) : 1, S, L, ap3d ? ffd : ffp1, ap.c);
        h = L;
        for (const e of els) {
          if (!go()) break;
          put(e.arc ? (e.sweep > 0 ? 3 : 2) : 1, [e.eu, e.ev], L, ffp1, e.arc ? [e.cu, e.cv] : null);
        }
        // 물러남(3D면 안전 거리만큼 오름 — 정한 것)
        put(rt.c ? (rt.sweep > 0 ? 3 : 2) : 1, rt.p, rt3d ? above : L, ffp1, rt.c);
        h = rt3d ? above : L;
        // 들어 올림: 마지막 층은 _RTP, 층 사이는 _VARI 백의 자리
        const last = k === nL - 1;
        if (last || v100 === 0) toW(gInt, rtp, fInt);
        else if (v100 === 1) toW(gInt, safe, fInt);
        else if (v100 === 2) toW(gInt, above, fInt);
        // 보정을 끄고 공구 중심 자리로(정한 것 — 보정 경로의 나오기가 그 자리에서 끝남)
        if (sigma) {
          put(0, null, null, 0, null, 40);
          if (Math.hypot(cR[0] - rt.p[0], cR[1] - rt.p[1]) > tol) put(gInt, cR, null, fInt);
        }
        if (stopped()) break;
      }
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    this.w.add(`${C}: 층 사이 길(물러남 끝에서 들어 올리고 보정을 끈 공구 중심 자리로, 다음 층 접근 시작으로)과 3D 물러남 높이(_SDIS)는 정해 그림`, line);
    this.markIfFromBelow(first, rfp * s, dp * s, a2);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 선반 윤곽 거친 깎기 CYCLE95(44차) ──
  /**
   * CYCLE95(NPP, MID, FALZ, FALX, FAL, FF1, FF2, FF3, VARI, DT, DAM, _VRT) — 설명서(6FC5398-3BP20-0BA0, 2006-11) 4.5절 309~322쪽, 사이클 설정 _ZSD[0]은 4.2절 293쪽.
   * 지금 평면(G18이면 긴 축 Z·가로 축 X — 292쪽)에서 윤곽 부프로그램 NPP를 읽어 축과 나란히 거친 깎기(cycle95Rough — lathe-g7x.ts)·다듬질을 그린다.
   * - NPP(314~315쪽): 프로그램 이름(%_N_이름_SPF·PROC·함께 연 파일 — 부프로그램 규칙), "표지1:표지2"(부른 프로그램 안 구간 — 표지나 N 번호),
   *   "이름:표지1:표지2"(그 프로그램 안 구간). 경로·_N_·_SPF는 떼고 찾는다. 못 찾으면 경고(함께 열 파일 띠)
   * - 윤곽(320쪽): G0~G3 직선·원호와 RND·CHF·CHR, 한 좌표와 ANG(윤곽 정의 — 한 블록 꼴만). 평면에서 움직이는 블록이 3개보다 적으면 알람 10933,
   *   첫 이동 블록에 G0~G3이 없거나 반경 보정 중이면 알람 15800(그리지 않음). 윤곽 시작 = 첫 블록의 자리(두 좌표를 다 적어야 함 — 321쪽)
   * - VARI(317~319쪽): 1~12·201~212(그 밖은 알람 61002). 1~4 거친 깎기, 5~8 다듬질, 9~12 온 가공 × 길이·가로 × 바깥·안. 바깥은 음의 쪽으로, 안은 양의 쪽으로
   *   절입. 길이 가공은 가로 축으로, 가로 가공은 긴 축으로 절입(319쪽). 백의 자리(0 = 겹쳐 둥글리기, 2 = 앞 교점까지 둥글리기)는 같은 길로 그린다
   * - 깎는 방향(321쪽): 거친 깎기·온 가공은 첫 점과 끝 점 가운데 더 깊은 쪽에서 시작(윤곽을 뒤집어도 같은 길), 다듬질만은 프로그램 차례.
   *   최대 지름(가장 얕은 점)이 시작·끝에 없으면 끝에서 축과 나란한 직선을 그 깊이까지 더해 언더컷으로 깎는다(320쪽 — 거친 깎기만)
   * - 다듬질 여유(316쪽): FALZ·FALX(축별)와 FAL(윤곽 따라)을 모두 더한다 — 축별 여유는 윤곽을 시작 쪽·바깥으로 옮김(정한 것), FAL은 떨어진 곡선.
   *   MID는 _ZSD[0] = 1이면 반지름, 2이면 지름, 0이면 절입 축이 가로 축 X일 때 29군을 따라 DIAMOF면 반지름·아니면 지름(45차 — 같은 설명서 4.10절 356쪽
   *   CYCLE950의 _ZSD[0] 표, 316쪽 보기도 지름 차로 셈. 밀링 모드는 44차처럼 프로그램 단위). FALX·FAL은 반지름 값으로 본다(정한 것)
   * - _VRT(319쪽): 물러남, 0이면 1 mm. 시작 자리(322쪽) = 절입 축은 가장 얕은 윤곽 + 여유 + _VRT, 다른 축은 윤곽 시작 + 여유 + _VRT 앞 — 두 축 함께 G0
   * - 다듬질(314쪽): 시작 자리로 G0, 윤곽 시작보다 여유 + 공구 끝 반지름 + 1 mm 앞으로 G0, G1(FF3)로 윤곽 시작, 윤곽을 FF3, 시작 자리로 G0
   * 그리지 않는 것(경고): 걸친 윤곽(321쪽 — 설명서도 깎을 수 없다고 함, 거친 깎기만 뺌), MID 없음(거친 깎기만 뺌), DT·DAM 칩 끊기, 공구 끝 반지름 보정
   */
  private cycle95(a: (number | undefined)[], npp: string | undefined, line: number): void {
    if (!npp || !npp.trim()) {
      this.w.add('CYCLE95: 윤곽 이름(NPP)이 없음 — 그리지 않음', line);
      return;
    }
    const vari = Math.round(a[8] ?? 0);
    const lo = vari % 100;
    const hi = Math.floor(vari / 100);
    if (!((hi === 0 || hi === 2) && lo >= 1 && lo <= 12)) {
      this.w.add(`CYCLE95: 가공 종류(VARI = ${vari})가 맞지 않음(알람 61002) — 그리지 않음`, line);
      return;
    }
    if (this.comp) {
      this.w.add('CYCLE95: 반경 보정(G41·G42)이 켜져 있음(알람 15800) — 그리지 않음', line);
      return;
    }
    const range = this.contourRange(npp, line);
    if (!range) return;
    const prof = this.readContour(range[0], range[1], line);
    if (!prof) return;
    if (prof.blocks < 3) {
      this.w.add('CYCLE95: 윤곽 이동 블록이 3개보다 적음(알람 10933) — 그리지 않음', line);
      return;
    }
    const cut = g7xCorners(prof.els, prof.corners);
    if (cut.failed) this.w.add('CYCLE95: 모서리 둥글리기·모따기(RND·CHF·CHR)를 넣을 수 없음 — 모서리 그대로 그림', line);
    const raw = cut.els;
    if (!raw.length) {
      this.w.add('CYCLE95: 윤곽 점이 모자람 — 그리지 않음', line);
      return;
    }
    const s = this.scale;
    const [a0, a1] = PLANE_AXES[this.plane]!;
    // 가공 꼴: mode 0 거친 깎기·1 다듬질·2 온 가공, kind 0 길이 바깥·1 가로 바깥·2 길이 안·3 가로 안
    const mode = Math.floor((lo - 1) / 4);
    const kind = (lo - 1) % 4;
    const facing = kind === 1 || kind === 3;
    const sI = kind >= 2 ? 1 : -1;
    // (u, v) = 평면 두 축(표시 단위, 프로그램 좌표 — X는 반지름). 깎는 축 ci, 절입 축은 다른 하나
    const ci = facing ? 1 : 0;
    const cutAx = ci === 0 ? a0 : a1;
    const infAx = ci === 0 ? a1 : a0;
    const zsd0 = Math.round(this.zsd.get(0) ?? 0);
    const mid = Math.abs(a[1] ?? 0) * (zsd0 === 1 ? s : zsd0 === 2 && infAx === 0 ? s / 2 : this.lathe && infAx === 0 ? (this.diam === 'DIAMOF' ? s : s / 2) : this.axScale[infAx]!);
    const falz = Math.abs(a[2] ?? 0) * s;
    const falx = Math.abs(a[3] ?? 0) * s;
    const fal = Math.abs(a[4] ?? 0) * s;
    const ff1 = a[5] ?? 0;
    const ff2 = a[6] ?? 0;
    const ff3 = a[7] ?? 0;
    const vrt = (a[11] ?? 0) !== 0 ? Math.abs(a[11]!) * s : this.displayInch ? 1 / 25.4 : 1;
    // 축별 여유: 깎는 축은 시작 쪽, 절입 축은 바깥(G18 길이 가공 = FALZ·FALX, 가로 가공 = FALX·FALZ)
    const allowCut = facing ? falx : falz;
    const allowInf = facing ? falz : falx;
    let ext = 1;
    for (const e of raw) ext = Math.max(ext, Math.abs(e.su), Math.abs(e.sv), Math.abs(e.eu), Math.abs(e.ev));
    const tol = 1e-7 * ext;
    const iOf = (u: number, v: number): number => (ci === 0 ? v : u);
    const cOf = (u: number, v: number): number => (ci === 0 ? u : v);
    const lastRaw = raw[raw.length - 1]!;
    const reverse = mode !== 1 && sI * iOf(lastRaw.eu, lastRaw.ev) > sI * iOf(raw[0]!.su, raw[0]!.sv) + tol;
    const els = reverse ? raw.map((e) => ({ ...e, su: e.eu, sv: e.ev, eu: e.su, ev: e.sv, sweep: -e.sweep })).reverse() : raw;
    const cdir = Math.sign(cOf(els[els.length - 1]!.eu, els[els.length - 1]!.ev) - cOf(els[0]!.su, els[0]!.sv));
    if (!cdir || Math.abs(cOf(els[els.length - 1]!.eu, els[els.length - 1]!.ev) - cOf(els[0]!.su, els[0]!.sv)) <= tol) {
      this.w.add(`CYCLE95: 윤곽이 깎는 축(${AX[cutAx]})으로 움직이지 않음 — 그리지 않음`, line);
      return;
    }
    // 방향 잡은 좌표(p = 깎아 나가는 쪽, q = 절입 깊이)와 되돌림
    const det = ci === 0 ? cdir * sI : -cdir * sI;
    const toPQ = (u: number, v: number): [number, number] => (ci === 0 ? [cdir * u, sI * v] : [cdir * v, sI * u]);
    const fromPQ = (p: number, q: number): [number, number] => (ci === 0 ? [cdir * p, sI * q] : [sI * q, cdir * p]);
    const elsO: G7xEl[] = els.map((e) => {
      const [su, sv] = toPQ(e.su, e.sv);
      const [eu, ev] = toPQ(e.eu, e.ev);
      const [cu, cv] = e.arc ? toPQ(e.cu, e.cv) : [0, 0];
      return { arc: e.arc, su, sv, eu, ev, cu, cv, sweep: e.arc ? e.sweep * det : 0 };
    });
    const polyRaw = g7xPolyline(elsO, Math.PI / 90).pts;
    let roughOk = mode !== 1;
    if (roughOk && !(mid > 0)) {
      this.w.add('CYCLE95: 절입 깊이(MID)가 없어 거친 깎기를 그리지 않음', line);
      roughOk = false;
    }
    if (roughOk && polyMonotonic(polyRaw, 0, tol) !== 1) {
      this.w.add(`CYCLE95: 윤곽이 깎는 축(${AX[cutAx]})으로 되돌아감(걸친 윤곽 — 설명서: CYCLE95로 깎을 수 없음) — 거친 깎기를 그리지 않음`, line);
      roughOk = false;
    }
    // 가장 얕은 점이 시작·끝이 아니면 끝에서 축과 나란한 직선을 더한다(320쪽)
    let qMin = Infinity;
    for (let i = 1; i < polyRaw.length; i += 2) qMin = Math.min(qMin, polyRaw[i]!);
    const pEnd = polyRaw[polyRaw.length - 2]!;
    const qEnd = polyRaw[polyRaw.length - 1]!;
    const roughEls = elsO.slice();
    if (polyRaw[1]! > qMin + tol && qEnd > qMin + tol) roughEls.push(g7xLine(pEnd, qEnd, pEnd, qMin));
    // 다듬질 여유: FAL은 바깥으로 떨어진 곡선, 축별 여유는 옮김
    let off = roughEls;
    if (fal > 0) off = g7xOffset(roughEls, fal, g7xSide(roughEls, [(polyRaw[0]! + pEnd) / 2, qMin - 10 * ext], 0).k);
    off = off.map((e) => ({ ...e, su: e.su - allowCut, eu: e.eu - allowCut, cu: e.cu - allowCut, sv: e.sv - allowInf, ev: e.ev - allowInf, cv: e.cv - allowInf }));
    const poly = g7xPolyline(off, Math.PI / 90).pts;
    let top = Infinity;
    for (let i = 1; i < poly.length; i += 2) top = Math.min(top, poly[i]!);
    const p0 = poly[0]! - vrt;
    const S: [number, number] = [p0, top - vrt];

    const { go, move, stopped } = this.cycleMover(line);
    const putUV = (g: 0 | 1 | 2 | 3, u: number, v: number, f: number, c?: [number, number]): void =>
      move(g, [u / this.axScale[a0]!, v / this.axScale[a1]!], null, f, c ? [c[0] / s, c[1] / s] : undefined, side);
    const put = (g: 0 | 1, p: number, q: number, f = 0): void => {
      const [u, v] = fromPQ(p, q);
      putUV(g, u, v, f);
    };
    // 631차: 다듬질의 노즈 보정은 사이클이 스스로 켜고 끈다(808D ADVANCED 선반 설명서 — 검색 요지). 공구는 얕은 쪽에 있다. 밀링으로 읽은 글은 전과 같다
    const nose = !this.lathe ? undefined : det > 0 ? 42 : 41;
    let side: 40 | 41 | 42 | undefined;
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    this.inCycle = true;
    try {
      // 계산한 시작 자리로 두 축 함께 G0(313쪽)
      put(0, S[0], S[1]);
      if (roughOk) {
        const plan = cycle95Rough(poly, top, p0, mid, vrt, (k, p, q) => {
          if (!go()) return false;
          put(k === 0 ? 0 : 1, p, q, k === 2 ? ff2 : ff1);
          return !stopped();
        });
        if (plan.levelCap) this.guardStop(`CYCLE95: 층이 ${G7X_MAX_LEVELS}개를 넘어 그 뒤 층은 건너뜀`, line);
        if (plan.levels) this.w.add('CYCLE95: 물러나는 길과 언더컷으로 옮겨 가는 길은 설명서 그림으로 정해 그림', line);
        if (plan.sections > 1 && allowCut > 0)
          this.w.add(`CYCLE95: 언더컷이 있는데 축 방향 여유 ${facing ? 'FALX' : 'FALZ'}가 0이 아님 — 윤곽을 시작 쪽으로 옮겨 그려 언더컷의 내려가는 벽은 여유만큼 파고들 수 있음`, line);
      }
      if (mode !== 0 && !stopped()) {
        // 다듬질(314쪽): 시작 자리 → 윤곽 시작보다 여유 + 공구 끝 반지름 + 1 mm 앞 → G1(FF3) 윤곽 시작 → 윤곽 → 시작 자리
        const rn = this.toolRadiusFor(this.dNum >= 0 ? this.dNum : undefined) ?? 0;
        const [ps, qs] = toPQ(els[0]!.su, els[0]!.sv);
        put(0, S[0], S[1]);
        put(0, ps - (allowCut + rn + (this.displayInch ? 1 / 25.4 : 1)), qs);
        side = nose;
        put(1, ps, qs, ff3);
        side = undefined;
        for (const e of els) {
          if (!go()) break;
          if (e.arc) putUV(e.sweep > 0 ? 3 : 2, e.eu, e.ev, ff3, [e.cu, e.cv]);
          else putUV(1, e.eu, e.ev, ff3);
        }
        side = nose && 40;
        put(0, S[0], S[1]);
        side = undefined;
      }
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    if (mode !== 1 && Math.abs(a[10] ?? 0) > 0) this.w.add('CYCLE95: 칩 끊기(DT·DAM)는 그리지 않음', line);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  /**
   * CYCLE95 윤곽 NPP의 줄 범위(설명서 315쪽): "이름"(그 프로그램 몸통 — 다음 머리 줄 앞까지), "표지1:표지2"(부른 프로그램 안 — 표지1 줄부터 표지2 줄까지),
   * "이름:표지1:표지2"(그 프로그램 안). 표지는 이름표(LABEL:)나 N 번호. 경로·_N_·_SPF는 뗀다. 못 찾으면 경고하고 null.
   * CYCLE72의 _KNAME도 같은 꼴이다(설명서 3.12절 168쪽 — 46차, cyc = 경고에 붙일 사이클 이름)
   */
  private contourRange(npp: string, line: number, cyc = 'CYCLE95'): [number, number] | null {
    const parts = npp.split(':').map((p) => p.trim().toUpperCase());
    const prog = (p: string): string => p.replace(/^.*\//, '').replace(/^_N_/, '').replace(/(?:_SPF|_MPF|\.SPF|\.MPF)$/, '');
    let lo = 0;
    let hi = this.src.lineCount - 1;
    if (parts.length === 1 || parts.length === 3) {
      const name = prog(parts[0]!);
      const sec = this.sections.get(name);
      if (!sec) {
        this.missingProgram(name, `${cyc}: 윤곽 ${name}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
        return null;
      }
      lo = sec.line + 1;
      for (const h of this.sectionLines.keys()) if (h >= lo && h - 1 < hi) hi = h - 1;
      this.log?.contour(lo, hi, name, cyc);
      if (parts.length === 1) return [lo, hi];
    } else if (parts.length !== 2) {
      this.w.add(`${cyc}: 윤곽 구간 ${npp}을(를) 찾지 못함 — 그리지 않음`, line);
      return null;
    }
    const find = (name: string, from: number, to: number): number => {
      const nm = /^N(\d+)$/.exec(name);
      const list = (nm ? this.nLines.get(+nm[1]!) : this.labels.get(name)) ?? [];
      return list.find((l) => l >= from && l <= to) ?? -1;
    };
    const k = parts.length - 2;
    const s = k === 0 ? this.findTarget(parts[0]!, line, 'FB') : find(parts[1]!, lo, hi);
    const e = s < 0 ? -1 : find(parts[k + 1]!, s, hi);
    if (s < 0 || e < 0) {
      this.w.add(`${cyc}: 윤곽 구간 ${npp}을(를) 찾지 못함 — 그리지 않음`, line);
      return null;
    }
    if (!k) this.log?.contour(s, e, '', cyc);
    return [s, e];
  }

  /**
   * CYCLE95 윤곽 블록(줄 s~e)을 상태를 건드리지 않고 평면 두 축(a0, a1)의 요소로(표시 단위, 프로그램 좌표 — 지름 지정 X는 반지름). 첫 이동 블록의 자리가 윤곽 시작.
   * G0~G3(G0은 직선), G90·G91, 축별 AC·IC, 원호 CR·I·J·K(I=AC 절대 중심), RND·CHF·CHR, 한 좌표 + ANG를 읽고, M17·M2·M30·RET에서 끝난다.
   * 선반 모드의 29군(DIAMON 등)·DAC 등은 sBlock과 같은 규칙이고, 윤곽 안의 29군은 윤곽에만 걸린다(사이클이 윤곽을 따로 읽음 — 45차, 정한 것).
   * 읽지 않는 꼴(흐름·호출·프레임·CIP·CT·AR·극좌표·두 블록 윤곽 정의)과 읽을 수 없는 식은 경고하고 null(그리지 않음).
   * 46차 CYCLE72(cyc): 첫 블록은 G0·G1 직선(설명서 167쪽 — 아니면 알리고 시작 자리로만), 공구 축 좌표는 읽지 않고 알림(윤곽은 한 평면 — 163쪽),
   * 시작과 끝이 같은 원호 블록(중심 I·J·K)은 온 원으로 읽는다
   */
  private readContour(s: number, e: number, line: number, cyc = 'CYCLE95'): { els: G7xEl[]; corners: G7xCorner[]; blocks: number } | null {
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const cur = this.progPos();
    const u = cur[a0]!;
    const v = cur[a1]!;
    const abs = this.absolute;
    // 29군은 윤곽 안에서만 바꾼다(끝나면 되돌림)
    const keep = { diam: this.diam, diamSet: this.diamSet, xMul: this.xMul };
    try {
      return this.readContourBody(s, e, line, a0, a1, u, v, abs, cyc);
    } finally {
      this.diam = keep.diam;
      this.diamSet = keep.diamSet;
      if (this.xMul !== keep.xMul) {
        this.xMul = keep.xMul;
        this.updateScale();
      }
    }
  }

  private readContourBody(s: number, e: number, line: number, a0: number, a1: number, u: number, v: number, abs: boolean, cyc: string): { els: G7xEl[]; corners: G7xCorner[]; blocks: number } | null {
    let mot = -1;
    let blocks = 0;
    let first = true;
    const els: G7xEl[] = [];
    const corners: G7xCorner[] = [];
    const bad = (what: string): null => {
      this.w.add(`${cyc}: 윤곽의 ${what}은(는) 읽지 않음 — 그리지 않음`, line);
      return null;
    };
    const mill = cyc === 'CYCLE72';
    const L0 = AX[a0]!;
    const L1 = AX[a1]!;
    // CYCLE72: 공구 축 낱말(윤곽은 한 평면 — 읽지 않고 한 번 알림)
    const L2 = AX[3 - a0 - a1]!;
    let axisWarned = false;
    for (let i = s; i <= e; i++) {
      if (i > s && this.sectionLines.has(i)) break;
      let t = splitLine(sourceLine(this.src, i)).code.trim();
      if (!t || t.startsWith('%')) continue;
      const hd = HEAD.exec(t)!;
      if (hd[1] && this.o.blockDelete) continue;
      t = t.slice(hd[0].length).replace(/^[A-Z_][A-Z0-9_]*\s*:(?!=)\s*/, '');
      if (!t) continue;
      const kw = /^[A-Z_]+/.exec(t)?.[0] ?? '';
      if (kw === 'RET') break;
      if (kw === 'PROC' || kw === 'DEF') continue;
      if (CONTOUR_SKIP.has(kw)) return bad(kw);
      const sc = new Scan(t);
      const words = new Map<string, { v: number; mode?: 'AC' | 'IC'; dia?: boolean }>();
      let gMot = -1;
      let end = false;
      try {
        while (!sc.end()) {
          const c = sc.peek();
          if (c === '"') {
            sc.str();
            continue;
          }
          if (!/[A-Z_$]/.test(c)) throw new ExprError(`알 수 없는 글자 '${c}'`);
          if (/[A-Z]/.test(c) && /[0-9.+\-]/.test(sc.s[sc.i + 1] ?? '') && !/^[A-Z]\d+\s*=(?!=)/.test(sc.s.slice(sc.i))) {
            sc.i++;
            const val = sc.number();
            if (val === undefined) throw new ExprError(`${c} 뒤에 수 없음`);
            if (c === 'G') {
              const gi = Math.round(val * 10);
              if (gi === 0 || gi === 10 || gi === 20 || gi === 30) gMot = gi;
              else if (gi === 900 || gi === 910) abs = gi === 900;
              else if (gi === 410 || gi === 420 || (gi >= 1100 && gi <= 1120) || ((gi === 170 || gi === 180 || gi === 190) && (gi - 170) / 10 !== this.plane)) return bad(`G${val}`);
            } else if (c === 'M') {
              if (val === 17 || val === 2 || val === 30) end = true;
            } else words.set(c, { v: val });
            continue;
          }
          const id = sc.ident();
          sc.ws();
          if (sc.s[sc.i] === '=' && sc.s[sc.i + 1] !== '=') {
            sc.i++;
            sc.ws();
            const m = (this.lathe ? /^(AC|IC|DAC|DIC|RAC|RIC)\s*\(/ : /^(AC|IC)\s*\(/).exec(sc.s.slice(sc.i));
            if (m) {
              sc.i += m[0].length;
              const val = this.expr(sc);
              if (!sc.eat(')')) throw new ExprError(') 없음');
              const fn = m[1]!;
              const dr = fn.length === 3 && (id === 'X' || id === 'I') ? fn[0] === 'D' : undefined;
              words.set(id, { v: val, mode: fn.endsWith('IC') ? 'IC' : 'AC', dia: dr });
            } else words.set(id, { v: this.expr(sc) });
            continue;
          }
          if (id === 'CIP' || id === 'CT' || /^A?(?:TRANS|ROT|SCALE|MIRROR)$/.test(id)) return bad(id);
          // 29군(선반 모드)은 이 블록의 X부터 윤곽에만 건다. 그 밖의 낱말(SOFT 등)은 윤곽 모양과 상관없어 건너뛴다
          if (DIAM_WORDS.has(id)) this.setDiam(id as Diam);
        }
      } catch (err) {
        if (!(err instanceof ExprError)) throw err;
        this.w.add(`${cyc}: 윤곽 블록을 읽을 수 없음 — ${err.message}`, line);
        return null;
      }
      for (const k of ['AR', 'AP', 'RP', 'TURN', 'I1', 'J1', 'K1', 'ANG1', 'ANG2']) if (words.has(k)) return bad(k);
      if (gMot >= 0) mot = gMot;
      const w0 = words.get(L0);
      const w1 = words.get(L1);
      const ang = words.get('ANG');
      if (mill && !axisWarned && words.has(L2)) {
        axisWarned = true;
        this.w.add(`CYCLE72: 윤곽의 공구 축 좌표(${L2})는 읽지 않음 — 윤곽은 한 평면(설명서 163쪽)`, line);
      }
      if (w0 || w1 || ang) {
        blocks++;
        if (first && mill && gMot !== 0 && gMot !== 10) this.w.add('CYCLE72: 윤곽 첫 블록이 G0·G1 직선 블록이 아님(설명서 167쪽) — 첫 블록은 시작 자리로만 봄', line);
        else if (first && gMot < 0) {
          this.w.add('CYCLE95: 윤곽 첫 이동 블록에 G0~G3이 없음(알람 15800) — 그리지 않음', line);
          return null;
        }
        const val = (w: { v: number; mode?: 'AC' | 'IC'; dia?: boolean }, ax: number, c0: number): number => {
          const inc = w.mode === 'IC' || (w.mode !== 'AC' && !abs);
          if (ax === 0 && w.dia === undefined) this.noteDiamDefault(line);
          const k = ax === 0 ? this.xs(w.dia, inc) : this.axScale[ax]!;
          return inc ? c0 + w.v * k : w.v * k;
        };
        let nu = w0 ? val(w0, a0, u) : u;
        let nv = w1 ? val(w1, a1, v) : v;
        if (ang) {
          // 윤곽 정의(한 블록): 한 좌표와 첫 축에서 잰 각(Programming Guide) — 두 좌표·좌표 없음은 두 블록 꼴이라 읽지 않음
          if (first || !w0 === !w1) return bad('ANG');
          const cs = Math.cos(ang.v * DEG);
          const sn = Math.sin(ang.v * DEG);
          if (w0) {
            if (Math.abs(cs) < 1e-9) return bad('ANG');
            nv = v + ((nu - u) * sn) / cs;
          } else {
            if (Math.abs(sn) < 1e-9) return bad('ANG');
            nu = u + ((nv - v) * cs) / sn;
          }
        }
        // CYCLE72: 시작과 끝이 같은 원호 블록에 중심(I·J·K)을 주면 온 원(46차)
        const full = mill && !first && (mot === 20 || mot === 30) && !words.has('CR') && Math.hypot(nu - u, nv - v) <= 1e-9 && !!(words.get(CENTER[a0]!) || words.get(CENTER[a1]!));
        if (first) {
          if (!(w0 && w1)) this.w.add(`${cyc}: 윤곽 첫 블록에 두 축 좌표가 다 있어야 함 — 없는 축은 지금 자리로 봄`, line);
          first = false;
        } else if (Math.hypot(nu - u, nv - v) > 1e-9 || full) {
          if (mot === 20 || mot === 30) {
            const ccw = mot === 30;
            const cr = words.get('CR');
            let cu: number;
            let cv: number;
            if (cr) {
              const R = cr.v * this.scale;
              const du = nu - u;
              const dv = nv - v;
              const d = Math.hypot(du, dv);
              const rr = Math.max(Math.abs(R), d / 2);
              const h = Math.sqrt(Math.max(0, rr * rr - (d * d) / 4));
              const side = (ccw ? 1 : -1) * (R < 0 ? -1 : 1);
              cu = u + du / 2 - (side * h * dv) / d;
              cv = v + dv / 2 + (side * h * du) / d;
            } else {
              const k0 = words.get(CENTER[a0]!);
              const k1 = words.get(CENTER[a1]!);
              if (!k0 && !k1) {
                this.w.add(`${cyc}: 윤곽 원호에 중심(I·J·K)·반지름(CR)이 없음 — 그리지 않음`, line);
                return null;
              }
              cu = k0 ? (k0.mode === 'AC' ? k0.v * this.scale * this.cMul(k0, a0) : u + k0.v * this.scale * this.cMul(k0, a0)) : u;
              cv = k1 ? (k1.mode === 'AC' ? k1.v * this.scale * this.cMul(k1, a1) : v + k1.v * this.scale * this.cMul(k1, a1)) : v;
            }
            let sw = Math.atan2(nv - cv, nu - cu) - Math.atan2(v - cv, u - cu);
            if (ccw) while (sw <= 0) sw += Math.PI * 2;
            else while (sw >= 0) sw -= Math.PI * 2;
            // 온 원: 반지름이 0이면 읽지 않음
            if (full && Math.hypot(u - cu, v - cv) <= 1e-9) {
              u = nu;
              v = nv;
              if (end) break;
              continue;
            }
            els.push({ arc: true, su: u, sv: v, eu: nu, ev: nv, cu, cv, sweep: sw });
          } else els.push(g7xLine(u, v, nu, nv));
          const rnd = words.get('RND');
          const cn = rnd ?? words.get('CHF') ?? words.get('CHR');
          if (cn && cn.v > 0) corners.push({ at: els.length - 1, kind: rnd ? 'round' : words.has('CHF') ? 'chamferHyp' : 'chamferLeg', size: cn.v * this.scale });
        }
        u = nu;
        v = nv;
      }
      if (end) break;
    }
    return { els, corners, blocks };
  }

  // ── 홈 깎기 CYCLE93(359차) ──
  /**
   * CYCLE93(SPD, SPL, WIDG, DIAG, STA1, ANG1, ANG2, RCO1, RCO2, RCI1, RCI2, FAL1, FAL2, IDEP, DTB, VARI, _VRT) — 직선 윤곽 위의 대칭·비대칭 홈(길이·가로, 바깥·안).
   * SINUMERIK 840D/840Di/810D 프로그래밍 설명서 사이클(04.00판) 4.3절 4-214~4-222쪽(2006-11판 6FC5398-3BP20-0BA0은 _VRT를 더함 — CYCLE95·97과 같은 뜻).
   * - 자리(4-218·4-219): 시작점 (SPL, SPD)는 윤곽 위 홈 가장자리, 윤곽은 그 점을 지나 긴 축과 STA1(0~180)도. 홈은 윤곽을 따라 폭 WIDG, 윤곽에 수직으로 깊이 DIAG,
   *   시작 쪽 옆면은 깊이 방향에서 ANG1·다른 쪽은 ANG2만큼 벌어짐(바닥 폭 = WIDG − DIAG·(tan ANG1 + tan ANG2)). RCO1·RCO2는 홈 가장자리, RCI1·RCI2는 바닥 모서리 —
   *   양수 반지름·음수 모따기, VARI 십의 자리 0이면 CHF(모따기 선 길이)·1이면 CHR(모서리에서 자르는 길이)
   * - 순서(4-216·4-217·4-220): ① 바닥(FAL1)·옆면(FAL2) 여유까지 축과 나란히 IDEP 이하 같은 절입(절입마다 칩 끊기로 1 mm 물러남, 바닥에서 DTB초) —
   *   시작 쪽 옆에서 다른 쪽 옆까지 같은 몫의 자리마다(둘째 자리부터 물러나기 전에 1 mm 비킴), 자리 사이는 윤곽과 나란히 ② ANG1·ANG2가 있으면 옆면을 한 번에
   *   ③ 다듬질은 윤곽과 나란히 두 가장자리에서 홈 가운데로. 접근(4-218): 바깥 홈은 긴 축 먼저·안 홈은 가로 축 먼저. 첫 자리 뒤 물러남은 _ZSD[4] = 1이면 G0·아니면 G1(4-221)
   * - 정한 것(README 359차): VARI 일의 자리(설명서는 그림만) — 1·5 길이 바깥, 2·6 가로 바깥, 3·7 길이 안, 4·8 가로 안, 1~4 시작 왼쪽(홈이 시작점의 긴 축 + 쪽)·
   *   5~8 오른쪽, 바깥 = 홈이 시작점의 가로 축 − 쪽(설명서 예 VARI 5가 Z60에서 Z30 쪽). 공구 폭(이어진 두 D의 보정 — 기계 공구 표)을 몰라 폭 절입은 IDEP 이하의 같은 몫,
   *   그린 길은 두 날 바꿈·반경 보정 없이 윤곽 자리. 가로 축으로 재는 값(SPD, 길이 홈의 DIAG·IDEP, 가로 홈의 WIDG)은 X처럼 29군을 따르고(지름이면 반 —
   *   설명서 예가 X50에서 SPD 35·DIAG 25), FAL·RCO·RCI는 반지름 값. 칩 끊기 물러남·비킴은 G0, 물러남은 축과 나란히 윤곽에서 _VRT(0이면 1 mm) 밖까지,
   *   거친 깎기는 바닥 모서리(RCI)를 여유 윤곽에도 넣어 그 위에서 멈춤
   * - 그리지 않는 것: VARI(알람 61002), D0(알람 61000), 폭·깊이 없음, 홈 모양(알람 61603 — 바닥 폭 0 이하, 모서리가 넘침, 옆면 각 90도 이상, 절입 축과 나란한 윤곽)
   */
  private groove93(a: (number | undefined)[], line: number): void {
    const C = 'CYCLE93';
    const at = (k: number): number => a[k] ?? 0;
    const vari = Math.round(at(15));
    const lo = vari % 10;
    const hi = Math.floor(vari / 10);
    if (!(vari > 0 && lo >= 1 && lo <= 8 && hi <= 1)) {
      this.w.add(`${C}: 가공 종류(VARI = ${vari})가 맞지 않음 — 그리지 않음`, line);
      return;
    }
    if (this.dNum === 0) {
      this.w.add(`${C}: 공구 보정이 없음(D0 — 알람 61000) — 그리지 않음`, line);
      return;
    }
    const face = lo % 2 === 0;
    const inner = lo === 3 || lo === 4 || lo === 7 || lo === 8;
    const zSide = lo >= 5 ? -1 : 1;
    const xSide = inner ? 1 : -1;
    const s = this.scale;
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const xl = this.axScale[a1]!;
    // (u, v) = 평면 두 축(표시 단위, 프로그램 좌표 — 가로 축은 반지름). 가로 축으로 재는 값은 29군을 따름
    const dg = Math.abs(at(3)) * (face ? s : xl);
    const wg = Math.abs(at(2)) * (face ? xl : s);
    const idep = Math.abs(at(13)) * (face ? s : xl);
    if (!(wg > 0 && dg > 0)) {
      this.w.add(`${C}: 홈 크기(WIDG = ${at(2)}, DIAG = ${at(3)})가 맞지 않음 — 그리지 않음`, line);
      return;
    }
    const shapeBad = (): void => this.w.add(`${C}: 홈 모양이 맞지 않음(알람 61603) — 그리지 않음`, line);
    const ang1 = Math.abs(at(5));
    const ang2 = Math.abs(at(6));
    const cs = Math.cos(at(4) * DEG);
    const sn = Math.sin(at(4) * DEG);
    const ext = Math.max(1, wg, dg);
    const tol = 1e-9 * ext;
    // 윤곽이 절입 축과 나란하면(길이 홈은 가로 축, 가로 홈은 긴 축) 홈을 낼 수 없다
    if (ang1 >= 90 || ang2 >= 90 || (face ? Math.abs(sn) : Math.abs(cs)) <= 1e-9) {
      shapeBad();
      return;
    }
    // t = 폭 방향(윤곽을 따라 홈 쪽), n = 깊이 방향(윤곽에 수직, 재료 쪽), e = 절입 방향(축과 나란히 재료 쪽)
    const tsg = Math.sign(face ? sn * xSide : cs * zSide);
    const t: P2 = [tsg * cs, tsg * sn];
    let n: P2 = [-t[1], t[0]];
    if ((face ? n[0] * zSide : n[1] * xSide) < 0) n = [-n[0], -n[1]];
    const e: P2 = face ? [zSide, 0] : [0, xSide];
    const ne = n[0] * e[0] + n[1] * e[1];
    const tan1 = Math.tan(ang1 * DEG);
    const tan2 = Math.tan(ang2 * DEG);
    if (wg - dg * (tan1 + tan2) <= tol) {
      shapeBad();
      return;
    }
    const u0 = at(1) * this.axScale[a0]!;
    const v0 = at(0) * xl;
    const G = (tt: number, nn: number): P2 => [u0 + tt * t[0] + nn * n[0], v0 + tt * t[1] + nn * n[1]];
    const nnOf = (p: P2): number => (p[0] - u0) * n[0] + (p[1] - v0) * n[1];
    const ttOf = (p: P2): number => (p[0] - u0) * t[0] + (p[1] - v0) * t[1];
    const L = (p: P2, q: P2): G7xEl => g7xLine(p[0], p[1], q[0], q[1]);
    const chamfer = hi === 0 ? 'chamferHyp' : 'chamferLeg';
    const corner = (k: number, v: number | undefined): G7xCorner[] => {
      const x = (v ?? 0) * s;
      return x > 0 ? [{ at: k, kind: 'round', size: x }] : x < 0 ? [{ at: k, kind: chamfer, size: -x }] : [];
    };
    // 다듬질 윤곽: 시작 쪽 윤곽 → 옆면 → 바닥 → 옆면 → 다른 쪽 윤곽(모서리를 넣지 못하면 알람 61603)
    const lp = 10 * (wg + dg + Math.abs(at(7) * s) + Math.abs(at(8) * s)) + 1;
    const fin = g7xCorners(
      [L(G(-lp, 0), G(0, 0)), L(G(0, 0), G(dg * tan1, dg)), L(G(dg * tan1, dg), G(wg - dg * tan2, dg)), L(G(wg - dg * tan2, dg), G(wg, 0)), L(G(wg, 0), G(wg + lp, 0))],
      [...corner(0, a[7]), ...corner(1, a[9]), ...corner(2, a[10]), ...corner(3, a[8])],
    );
    const onBase = (el: G7xEl, depth: number): boolean =>
      !el.arc && Math.abs(nnOf([el.su, el.sv]) - depth) <= 1e-7 * ext && Math.abs(nnOf([el.eu, el.ev]) - depth) <= 1e-7 * ext;
    const els = fin.els;
    const bi = els.findIndex((el) => onBase(el, dg));
    if (fin.failed > 0 || bi < 0) {
      shapeBad();
      return;
    }
    // 홈 가운데(바닥 모서리 둘의 가운데 — 모서리가 넘으면 남은 바닥의 가운데)
    const be = els[bi]!;
    let tm = (dg * tan1 + wg - dg * tan2) / 2;
    if (tm < ttOf([be.su, be.sv]) || tm > ttOf([be.eu, be.ev])) tm = (ttOf([be.su, be.sv]) + ttOf([be.eu, be.ev])) / 2;
    const mid = G(tm, dg);
    // 거친 깎기 윤곽: 여유만큼 안쪽(바닥 FAL1·옆면 FAL2), 바닥 모서리도 넣는다
    const fal1 = Math.abs(at(11)) * s;
    const fal2 = Math.abs(at(12)) * s;
    const nb = dg - fal1;
    const f1 = fal2 / Math.cos(ang1 * DEG);
    const f2 = fal2 / Math.cos(ang2 * DEG);
    const tB = nb * tan1 + f1;
    const tC = wg - nb * tan2 - f2;
    const roughOk = nb > tol && tC - tB > -tol;
    const R1 = G(f1, 0);
    const R2 = G(wg - f2, 0);
    const rough = g7xCorners([L(R1, G(tB, nb)), L(G(tB, nb), G(tC, nb)), L(G(tC, nb), R2)], [...corner(0, a[9]), ...corner(1, a[10])]).els;
    const poly = g7xPolyline(rough, Math.PI / 90).pts;
    /** 점 m에서 절입 방향으로 거친 깎기 윤곽에 닿는 가장 깊은 거리(없으면 fb) */
    const deepest = (m: P2, fb: number): number => {
      let best = -Infinity;
      for (let i = 0; i + 3 < poly.length; i += 2) {
        const du = poly[i + 2]! - poly[i]!;
        const dv = poly[i + 3]! - poly[i + 1]!;
        const den = e[0] * dv - e[1] * du;
        if (Math.abs(den) <= 1e-12 * Math.max(1, Math.hypot(du, dv))) continue;
        const wu = poly[i]! - m[0];
        const wv = poly[i + 1]! - m[1];
        const mu = (wu * e[1] - wv * e[0]) / den;
        if (mu >= -1e-9 && mu <= 1 + 1e-9) best = Math.max(best, (wu * dv - wv * du) / den);
      }
      return best > 0 ? best : fb;
    };
    const vrt = (a[16] ?? 0) !== 0 ? Math.abs(a[16]!) * s : this.displayInch ? 1 / 25.4 : 1;
    const mm1 = this.displayInch ? 1 / 25.4 : 1;
    const dtb = Math.max(0, at(14));
    const lamB = nb / ne;
    const add = (p: P2, k: number): P2 => [p[0] + k * e[0], p[1] + k * e[1]];
    /** 축과 나란히 윤곽에서 _VRT 밖까지 */
    const up = (p: P2): P2 => add(p, -(nnOf(p) / ne + vrt));

    const { go, move, stopped } = this.cycleMover(line);
    const cur = this.progPos();
    let lu = cur[a0]!;
    let lv = cur[a1]!;
    const put = (g: 0 | 1 | 2 | 3, p: P2, c?: P2): void => {
      if (g <= 1 && Math.abs(p[0] - lu) <= tol && Math.abs(p[1] - lv) <= tol) return;
      lu = p[0];
      lv = p[1];
      move(g, [p[0] / this.axScale[a0]!, p[1] / this.axScale[a1]!], null, 0, c ? [c[0] / s, c[1] / s] : undefined);
    };
    const emit = (el: G7xEl): void => (el.arc ? put(el.sweep > 0 ? 3 : 2, [el.eu, el.ev], [el.cu, el.cv]) : put(1, [el.eu, el.ev]));
    const rev = (el: G7xEl): G7xEl => ({ ...el, su: el.eu, sv: el.ev, eu: el.su, ev: el.sv, sweep: -el.sweep });
    // 바깥 홈은 긴 축 먼저, 안 홈은 가로 축 먼저(4-218)
    const approach = (p: P2): void => {
      put(0, inner ? [lu, p[1]] : [p[0], lv]);
      put(0, p);
    };
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    // 631차: 시작 쪽 벽과 다른 쪽 벽을 날의 두 귀로 깎는다 — 어느 이동이 어느 귀의 것인지와 바닥의 두 끝(폭을 재는 축에서)
    const wide = face ? a1 : a0;
    // 633차: 옮기기만 하는 틀(TRANS) 안에서도. 전에는 틀이 있으면 적지 않아 한 귀가 두 벽을 다 깎는 것으로 보고 홈이 날의 폭만큼 넓어졌다
    const slid = this.xf ? [1, 0, 0, 0, 1, 0, 0, 0, 1].every((v, i) => Math.abs(this.xf![i]! - v) < 1e-12) : true;
    const ends = [G(dg * tan1, dg), G(wg - dg * tan2, dg)].map((p) => p[face ? 1 : 0] + this.off[wide]! + (this.xf?.[9 + wide] ?? 0));
    let start = this.mb.count;
    const edge = (first: boolean): void => {
      if (this.lathe && slid && this.mb.count > start) this.grooves.push(start, this.mb.count, wide, Math.min(ends[0]!, ends[1]!), Math.max(ends[0]!, ends[1]!), ends[0]! > ends[1]! === first ? 1 : 0);
      start = this.mb.count;
    };
    const zsdG0 = Math.round(this.zsd.get(4) ?? 0) === 1;
    let first = true;
    this.inCycle = true;
    try {
      // ① 자리마다 절입(첫 자리는 시작 쪽 옆, 끝 자리는 다른 쪽 옆 — 그 사이 같은 몫)
      const span = tC - tB;
      const nseg = span > tol ? (idep > 0 ? Math.min(Math.ceil(span / idep - 1e-9), 1e9) : 1) : 0;
      const plunges = roughOk ? nseg + 1 : 0;
      for (let k = 0; k < plunges; k++) {
        if (!go()) break;
        const tt = nseg > 0 ? tB + (span * k) / nseg : (tB + tC) / 2;
        const M = add(G(tt, nb), -lamB);
        if (first) approach(add(M, -vrt));
        else put(0, add(M, -vrt));
        const lam = deepest(M, lamB);
        const m = idep > 0 ? Math.max(1, Math.min(Math.ceil(lam / idep - 1e-9), 1e9)) : 1;
        for (let j = 1; j <= m; j++) {
          if (j > 1 && !go()) break;
          put(1, add(M, (lam * j) / m));
          if (j < m) put(0, add(M, (lam * j) / m - mm1));
        }
        if (stopped()) break;
        this.dwell(dtb);
        if (dtb > 0 && this.lathe) this.log?.step(line, TURN_DWELL, dtb, 0, 0, 0, 0, 0, 0);
        let out = add(M, lam);
        if (!first) {
          // 632차: 시작 쪽 벽을 넘어 비키지 않는다(자리 사이가 1 mm보다 좁은 첫 자리들)
          const aside = Math.min(mm1, tt - tB);
          out = [out[0] - aside * t[0], out[1] - aside * t[1]];
          put(0, out);
        }
        put(first && !zsdG0 ? 1 : 0, up(out));
        first = false;
        edge(2 * k <= nseg);
      }
      // ② 옆면 각이 있으면 옆면을 한 번에(위에서 바닥 모서리까지)
      const rb = rough.findIndex((el) => onBase(el, nb));
      if (roughOk && rb >= 0 && !stopped()) {
        if (ang1 > 0 && go()) {
          put(0, up(R1));
          put(1, R1);
          for (let i = 0; i < rb; i++) emit(rough[i]!);
          put(0, up([lu, lv]));
          edge(true);
        }
        if (ang2 > 0 && go()) {
          put(0, up(R2));
          put(1, R2);
          for (let i = rough.length - 1; i > rb; i--) emit(rev(rough[i]!));
          put(0, up([lu, lv]));
          edge(false);
        }
      }
      // ③ 다듬질: 시작 쪽 가장자리 → 가운데, 다른 쪽 가장자리 → 가운데
      if (!stopped()) {
        const t1: P2 = [els[0]!.eu, els[0]!.ev];
        if (first) approach(add(t1, -vrt));
        else put(0, add(t1, -vrt));
        put(1, t1);
        for (let i = 1; i < bi; i++) emit(els[i]!);
        put(1, mid);
        put(0, up(mid));
        edge(true);
        const last = els[els.length - 1]!;
        const t2: P2 = [last.su, last.sv];
        put(0, add(t2, -vrt));
        put(1, t2);
        for (let i = els.length - 2; i > bi; i--) emit(rev(els[i]!));
        put(1, mid);
        put(0, up(mid));
        edge(false);
      }
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    this.w.add(`${C}: 공구 폭을 몰라 폭 절입은 IDEP 이하의 같은 몫으로, 가공 꼴(VARI 일의 자리)·물러나는 길은 설명서 그림으로 정해 그림`, line);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 자르기 CYCLE92(567차) ──
  /**
   * CYCLE92(_SPD, _SPL, _DIAG1, _DIAG2, _RC, _SDIS, _SV1, _SV2, _SDAC, _FF1, _FF2, _SS2, _DIAGM, _VARI, _DN, _DMODE, _AMODE) — SINUMERIK 840D sl 설명서
   * 「Programming cycles externally」의 표(manualslib 1804200 705~706쪽): 기준점 (_SPL, _SPD — 늘 지름), _DIAG1 = 이송을 줄이기 시작하는 깊이, _DIAG2 = 끝 깊이
   * (_AMODE 일·십의 자리 0이면 절대 지름, 1이면 기준점에서 증분 반지름), _SDIS = 기준점에 더하는 안전 거리, _FF1·_FF2 = 그 두 깊이까지의 이송, _SS2 = 끝 깊이까지 줄인 회전수,
   * _SDAC = 3·4(M3·M4), _AMODE 만의 자리 0이면 _SV1 회전수·1이면 _SV2 주속(_SV1은 최고 회전수), _VARI 일의 자리 1이면 끝나고 물러나지 않음.
   * 정한 것: 긴 축을 먼저 맞추고 안전 거리로 급속, 끝나면 안전 거리로 급속. 모서리 둥글리기·모따기(_RC)는 공구 폭과 쪽을 몰라 그리지 않음(알림)
   */
  private cutOff92(a: (number | undefined)[], line: number): void {
    const C = 'CYCLE92';
    const at = (k: number): number => a[k] ?? 0;
    const digit = (v: number, n: number): number => Math.floor(Math.abs(Math.round(v)) / 10 ** n) % 10;
    const [a0, a1] = PLANE_AXES[1]!;
    const s = this.scale;
    const z = at(1) * this.axScale[a0]!;
    const x0 = (at(0) * s) / 2;
    const am = at(16);
    const x2 = digit(am, 1) ? x0 - Math.abs(at(3)) * s : (at(3) * s) / 2;
    if (a[3] === undefined || Math.abs(x2 - x0) < 1e-9) {
      this.w.add(`${C}: 끝 깊이(_DIAG2)가 없거나 기준점과 같음 — 그리지 않음`, line);
      return;
    }
    const dir = Math.sign(x2 - x0);
    const x1 = a[2] === undefined ? x2 : digit(am, 0) ? x0 + dir * Math.abs(at(2)) * s : (at(2) * s) / 2;
    const safe = x0 - dir * Math.abs(at(5)) * s;
    const save = { plane: this.plane, motion: this.motion, sMotion: this.sMotion, feed: this.feed, speed: this.speed, css: this.css, cssV: this.cssV, cssRpm: this.cssRpm, maxRpm: this.maxRpm, dir: this.spindleDir };
    this.plane = 1;
    const { move, stopped } = this.cycleMover(line);
    const put = (g: 0 | 1, x: number, f = 0): void => move(g, [z / this.axScale[a0]!, x / this.axScale[a1]!], null, f);
    this.inCycle = true;
    try {
      put(0, this.progPos()[a1]!);
      put(0, safe);
      this.css = digit(am, 4) === 1;
      if (this.css) {
        if (at(7) > 0) this.cssV = at(7);
        if (at(6) > 0) this.maxRpm = this.maxRpm > 0 ? Math.min(this.maxRpm, at(6)) : at(6);
      } else if (at(6) > 0) {
        this.speed = at(6);
        this.cssRpm = false;
      }
      const m = Math.round(at(8));
      if (m === 3 || m === 4) this.spindleDir = m;
      if (dir * (x1 - x0) > 1e-9 && dir * (x2 - x1) > 1e-9) put(1, x1, at(9));
      if (at(11) > 0) {
        this.css = false;
        this.speed = at(11);
        this.cssRpm = false;
      }
      put(1, x2, at(10) || at(9));
      if (digit(at(13), 0) !== 1) put(0, safe);
    } finally {
      this.inCycle = false;
      this.plane = save.plane;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
      this.speed = save.speed;
      this.css = save.css;
      this.cssV = save.cssV;
      this.cssRpm = save.cssRpm;
      this.maxRpm = save.maxRpm;
      this.spindleDir = save.dir;
    }
    this.w.add(at(4) ? `${C}: 모서리 둥글리기·모따기(_RC)는 그리지 않고, 들어가고 나오는 길은 정해 그림` : `${C}: 들어가고 나오는 길은 정해 그림`, line);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 언더컷 CYCLE94(360차) ──
  /**
   * CYCLE94(SPD, SPL, FORM) — DIN 509 E·F 언더컷(보통 하중, 완성 지름 3 mm 넘음). SINUMERIK 840D/840Di/810D 프로그래밍 설명서 사이클(04.00판) 4.4절 4-223~4-226쪽.
   * - 차례(4-224): 사이클이 셈한 시작점으로 G0 → 날 끝 방향에 따른 반경 보정 → 사이클 앞 이송으로 언더컷 윤곽 → G0으로 시작점 → G40
   * - 시작점(4-225): 완성 지름에서 2 mm·긴 축 완성 치수(SPL)에서 10 mm — 어느 쪽인지는 날 끝 방향(1~4)으로
   * - 그리지 않는 것: FORM이 E·F가 아님(알람 61609 — 4-225), 완성 지름 3 mm 밑(알람 61601 — 4-224), D0(알람 61000 — 4-226)
   * - 치수(설명서에 표가 없음 — 「DIN 509 고정」): 완성 지름으로 DIN509 표에서 깊이 I·폭 K·반지름 R(경사 15도), F는 어깨 면 깊이 P(면 각 8도)
   * - 정한 것(README 360차): 날 끝 방향(기계 공구 표)을 몰라 언더컷 자리는 사이클 앞 공구가 (SPL, SPD)에서 있는 쪽(긴 축·가로 축 따로 — 같으면 +쪽·바깥).
   *   모양 = 어깨 면(SPL) → 반지름 R → 깊이 I 바닥 → 15도 경사 → 완성 지름 위 어깨 면에서 K인 자리, F는 어깨 면을 P만큼 8도로 판다(K는 어깨 면에서 잼).
   *   길 = 시작점(긴 축 10 mm·가로 축 반지름 2 mm 밖) G0 → 경사 끝으로 이송 → 경사 → 바닥 → R → 어깨 면을 따라 시작점 높이까지 → G0 시작점,
   *   반경 보정은 그리지 않음(윤곽 자리 — 44·45·359차 꼴). SPD는 X처럼 29군을 따름(CYCLE93과 같음). 뒤 판의 넷째 값 VARI(위치 — 그림만)는 읽지 않음
   */
  private undercut94(a: (number | undefined)[], form: string | undefined, line: number): void {
    const C = 'CYCLE94';
    if (form !== 'E' && form !== 'F') {
      this.w.add(`${C}: 언더컷 꼴(FORM)이 E·F가 아님(알람 61609) — 그리지 않음`, line);
      return;
    }
    if (this.dNum === 0) {
      this.w.add(`${C}: 공구 보정이 없음(D0 — 알람 61000) — 그리지 않음`, line);
      return;
    }
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const mm = this.displayInch ? 1 / 25.4 : 1;
    // (u, v) = 평면 두 축(표시 단위, 프로그램 좌표 — 가로 축은 반지름)
    const z0 = (a[1] ?? 0) * this.axScale[a0]!;
    const x0 = Math.abs(a[0] ?? 0) * this.axScale[a1]!;
    const dia = (2 * x0) / mm;
    if (!(dia >= 3 - 1e-9)) {
      this.w.add(`${C}: 완성 지름이 3 mm보다 작음(알람 61601) — 그리지 않음`, line);
      return;
    }
    const row = DIN509.find((r) => dia <= r[0] * (1 + 1e-9))!;
    const stopped = this.undercutPath(line, z0, x0, row[1] * mm, row[2] * mm, row[3] * mm, 15, form === 'F' ? row[4] * mm : 0, 0);
    this.w.add(`${C}: 날 끝 방향을 몰라 언더컷 자리는 사이클 앞 공구가 있는 쪽으로, 치수는 DIN 509 표(완성 지름)로, 들어가고 나오는 길은 정해 그림`, line);
    if (stopped) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 나사 언더컷 CYCLE96(495차) ──
  /**
   * CYCLE96(DIATH, SPL, FORM) — DIN 76 나사 언더컷(미터 ISO 나사 M3~M68). 04.00판 4.6절 4-239~4-242쪽: FORM A·B 바깥나사(보통·짧은 꼴), C·D 안나사(보통·짧은 꼴).
   * - 치수(설명서에 표가 없음 — 「DIN 76」): DIATH(늘 지름 — CYCLE97 DM1 꼴, 29군과 상관없이 반으로)가 ISO 261 보통 나사 크기면 그 피치(MPIT_COARSE)로
   *   DIN76A 표의 깊이 I·폭 K·반지름 R(경사 30도). 표 I는 지름 차라 반지름 깊이는 I/2(README 495차 — HEIDENHAIN 예 I1.15 FP1.5)
   * - 꼴 C(496차): DIN76C 안나사 표 — 골지름 D1 = N − (5√3/8)P(ISO 68-1 기본 산형)에서 바닥 지름 N + I까지, 반지름 깊이 (N + I − D1)/2
   *   (같은 설명서 안나사 식 「(N + I − 골지름)/2」), 가로 축 쪽은 안(side −1)
   * - 그리지 않는 것: FORM이 A·C가 아님(B·D 짧은 꼴은 글로 읽히는 공개 표가 없음 — README 496차 결정), DIATH가 보통 나사 표에 없음
   * - 정한 것(README 495차): 시작점·들어가고 나오는 길·긴 축 쪽은 같은 언더컷 무리 CYCLE94와 같게, 가로 축 쪽은 꼴 A 바깥·꼴 C 안
   */
  private undercut96(a: (number | undefined)[], form: string | undefined, line: number): void {
    const C = 'CYCLE96';
    if (form !== 'A' && form !== 'C') {
      this.w.add(`${C}: 언더컷 꼴(FORM)이 A·C(보통 꼴)가 아님 — 그리지 않음`, line);
      return;
    }
    const [a0] = PLANE_AXES[this.plane]!;
    const mm = this.displayInch ? 1 / 25.4 : 1;
    const z0 = (a[1] ?? 0) * this.axScale[a0]!;
    const x0 = (Math.abs(a[0] ?? 0) * this.scale) / 2;
    const dia = (2 * x0) / mm;
    let pitch: number | undefined;
    for (const [m, p] of MPIT_COARSE) if (Math.abs(m - dia) <= 1e-9 * m) pitch = p;
    const row = pitch === undefined ? undefined : (form === 'A' ? DIN76A : DIN76C).get(pitch);
    if (pitch === undefined || !row) {
      this.w.add(`${C}: 나사 지름(DIATH)이 보통 나사 표(M3~M68)에 없음 — 그리지 않음`, line);
      return;
    }
    let stopped: boolean;
    if (form === 'A') {
      stopped = this.undercutPath(line, z0, x0, (row[0] / 2) * mm, row[1] * mm, row[2] * mm, 30, 0, 1);
      this.w.add(`${C}: 언더컷 자리(긴 축)는 사이클 앞 공구가 있는 쪽으로, 치수는 DIN 76 표(나사 지름의 보통 나사 피치)로, 깊이는 표 I의 절반(반지름)으로, 들어가고 나오는 길은 정해 그림`, line);
    } else {
      // 안나사: 골지름 반지름 r1에서 바닥 반지름 (N + I)/2까지 바깥으로
      const r1 = x0 - (((5 * Math.sqrt(3)) / 8) * pitch * mm) / 2;
      stopped = this.undercutPath(line, z0, r1, x0 + (row[0] / 2) * mm - r1, row[1] * mm, row[2] * mm, 30, 0, -1);
      this.w.add(`${C}: 안나사 언더컷 자리(긴 축)는 사이클 앞 공구가 있는 쪽으로, 치수는 DIN 76 안나사 표(나사 지름의 보통 나사 피치)로, 깊이는 나사 골지름에서 호칭 지름 + I까지(반지름)로, 들어가고 나오는 길은 정해 그림`, line);
    }
    if (stopped) this.mb.overflow = true;
    this.known = 7;
  }

  /**
   * 언더컷 윤곽 길(CYCLE94·CYCLE96 함께 — 360·495차). (z0, x0) = 어깨 면의 긴 축 자리·완성 반지름(표시 단위, 프로그램 좌표), dI 깊이(반지름)·
   * dK 어깨 면에서 경사 끝까지 폭·dR 바닥과 어깨 면 사이 반지름·slope 경사 각(도 — 축과), dP > 0이면 어깨 면을 dP만큼 8도로 판다(DIN 509 F).
   * 긴 축 쪽은 사이클 앞 공구가 (z0, x0)에서 있는 쪽, 가로 축 쪽은 side(1 바깥·−1 안)가 0이면 공구가 있는 쪽(같으면 +쪽·바깥).
   * 길 = 시작점(긴 축 10 mm·가로 축 반지름 2 mm 밖) G0 → 경사 끝으로 이송 → 경사 → 바닥 → R → 어깨 면을 따라 시작점 높이까지 → G0 시작점. 이동 한도에 멈췄으면 true
   */
  private undercutPath(line: number, z0: number, x0: number, dI: number, dK: number, dR: number, slope: number, dP: number, side: number): boolean {
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const s = this.scale;
    const mm = this.displayInch ? 1 / 25.4 : 1;
    const cur = this.progPos();
    const tol = 1e-9 * Math.max(1, Math.abs(x0), Math.abs(z0));
    const zs = cur[a0]! < z0 - tol ? -1 : 1;
    const xs = side !== 0 ? side : cur[a1]! < x0 - tol ? -1 : 1;
    /** 지역 좌표(어깨 면에서 긴 축으로 au, 완성 지름에서 공구 쪽으로 ar) → 평면 좌표 */
    const G = (au: number, ar: number): P2 => [z0 + zs * au, x0 + xs * ar];
    const L = (p: P2, q: P2): G7xEl => g7xLine(p[0], p[1], q[0], q[1]);
    const start = G(10 * mm, 2 * mm);
    const top = G(0, 2 * mm);
    const slopeEnd = G(dK - dI / Math.tan(slope * DEG), -dI);
    const face = dP > 0 ? G(-dP, -dI) : G(0, -dI);
    const pts: P2[] = dP > 0 ? [G(dK, 0), slopeEnd, face, G(0, -dI + dP / Math.tan(8 * DEG)), top] : [G(dK, 0), slopeEnd, face, top];
    const els = g7xCorners(
      pts.slice(1).map((p, k) => L(pts[k]!, p)),
      [{ at: 1, kind: 'round', size: dR }],
    ).els;

    const { go, move, stopped } = this.cycleMover(line);
    let lu = cur[a0]!;
    let lv = cur[a1]!;
    const put = (g: 0 | 1 | 2 | 3, p: P2, c?: P2, comp?: 40 | 41 | 42): void => {
      if (g <= 1 && Math.abs(p[0] - lu) <= tol && Math.abs(p[1] - lv) <= tol) return;
      lu = p[0];
      lv = p[1];
      move(g, [p[0] / this.axScale[a0]!, p[1] / this.axScale[a1]!], null, 0, c ? [c[0] / s, c[1] / s] : undefined, comp);
    };
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed };
    // 631차: 04.00판 4-224쪽의 차례대로 시작점 뒤에 노즈 보정을 켜고, 돌아온 뒤에 끈다. 어깨로 가면서(−zs) 공구는 xs 쪽에 있다
    const nose = !this.lathe || this.comp ? undefined : zs === xs ? 42 : 41;
    this.inCycle = true;
    try {
      if (go()) {
        put(0, start);
        put(1, pts[0]!, undefined, nose);
        for (const el of els) {
          if (el.arc) put(el.sweep > 0 ? 3 : 2, [el.eu, el.ev], [el.cu, el.cv]);
          else put(1, [el.eu, el.ev]);
        }
        put(0, start, undefined, nose && 40);
      }
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
    }
    return stopped();
  }

  // ── 나사 깎기 CYCLE97(45차) ──
  /**
   * CYCLE97(PIT, MPIT, SPL, FPL, DM1, DM2, APP, ROP, TDEP, FAL, IANG, NSP, NRC, NID, VARI, NUMT, _VRT) — 설명서(6FC5398-3BP20-0BA0, 2006-11) 4.7절 327~334쪽.
   * 지금 평면(G18이면 긴 축 Z·가로 축 X)에서 원통·테이퍼 나사를 깊이를 나눠 여러 번 깎는 길을 그린다(나사 이송 G33은 피치를 회전당 이송으로 한 이송 직선).
   * - 자리(331쪽): 나사 시작 SPL·끝 FPL(긴 축), 지름 DM1·DM2(매개변수 이름대로 늘 지름 — 반으로, 29군과 상관없이). 사이클 시작은 SPL에서 APP만큼 앞,
   *   끝은 FPL에서 ROP만큼 뒤(테이퍼는 같은 직선을 늘임). 가로 축 시작 자리는 나사 지름에서 _VRT(0이면 1 mm — 334쪽)만큼 바깥나사는 바깥·안나사는 안
   * - 깊이(331쪽): 다듬질 여유 FAL을 뺀 TDEP를 NRC번 — VARI 1·2는 같은 절입, 3·4는 같은 절삭 단면(V 꼴 단면은 깊이²에 비례하므로 누적 깊이 ∝ √k로 셈).
   *   FAL이 있으면 한 번에 TDEP까지 다듬질, 그 뒤 NID번 같은 깊이로 빈 패스(330쪽 차례). NUMT(0이면 1)줄이면 온 차례를 줄마다 되풀이(333쪽 — 단면 길은 같음)
   * - VARI(333쪽): 1 바깥·같은 절입, 2 안·같은 절입, 3 바깥·같은 단면, 4 안·같은 단면, 그 밖은 알람 61002(그리지 않음)
   * - 길이·가로 나사(334쪽): 테이퍼 각 45도 이하면 길이 나사(긴 축으로 깎고 가로 축으로 절입), 넘으면 가로 나사(가로 축으로 깎고 긴 축으로 절입 — 바깥은
   *   음의 쪽으로, CYCLE95와 같게 정함)
   * - IANG(331~332쪽): 0이면 깎는 방향에 수직 절입, 양수면 한쪽 측면을 따라, 음수면 양 측면 번갈아(원통 나사만 — 테이퍼면 한쪽). 측면 절입은 패스마다
   *   깊이 × tan IANG만큼 깎는 방향으로 옮긴다(정한 것 — 설명서는 그림만). 번갈아면 거친 깎기만 번갈고 다듬질·빈 패스는 가운데
   * - 피치(330쪽): PIT, 없으면 MPIT(M3~M60 — 설명서에 표가 없어 ISO 261 미터 보통 나사 피치, MPIT_COARSE). 둘이 다르거나 MPIT가 범위 밖이면 알람 61001,
   *   둘 다 없으면 그리지 않음
   * - 길(정한 것 — 설명서는 차례만): 사이클 시작 자리로 G0(두 축 함께), 패스마다 시작 자리 → 깊이로 G0 → 끝까지 이송(피치, 회전당) → _VRT 밖으로 G0 →
   *   다음 패스 시작 자리, 끝나면 사이클 시작 자리. NSP(시작 각)·NUMT의 각 어긋남은 단면에 보이지 않는다
   */
  private cycle97(a: (number | undefined)[], line: number): void {
    const vari = Math.round(a[14] ?? 0);
    if (vari < 1 || vari > 4) {
      this.w.add(`CYCLE97: 가공 종류(VARI = ${vari})가 맞지 않음(알람 61002) — 그리지 않음`, line);
      return;
    }
    // 피치(프로그램 단위)
    const pit = Math.abs(a[0] ?? 0);
    const mpit = Math.abs(a[1] ?? 0);
    let pitch = pit;
    if (mpit > 0) {
      const mm = MPIT_COARSE.get(mpit);
      const fromM = mm === undefined ? undefined : this.blockInch ? mm / 25.4 : mm;
      if (mpit < 3 || mpit > 60 || (pit > 0 && fromM !== undefined && Math.abs(fromM - pit) > 1e-9 * Math.max(1, pit))) {
        this.w.add(`CYCLE97: 나사 피치가 맞지 않음(PIT = ${a[0] ?? 0}, MPIT = ${a[1]})(알람 61001) — 그리지 않음`, line);
        return;
      }
      if (!(pit > 0)) {
        if (fromM === undefined) this.w.add(`CYCLE97: 나사 크기 MPIT = ${a[1]}의 피치를 몰라 나사 이송 없이 그림`, line);
        else pitch = fromM;
      }
    } else if (!(pit > 0)) {
      this.w.add('CYCLE97: 나사 피치(PIT·MPIT)가 없음 — 그리지 않음', line);
      return;
    }
    const s = this.scale;
    const tdep = Math.abs(a[8] ?? 0) * s;
    if (!(tdep > 0)) {
      this.w.add('CYCLE97: 나사 깊이(TDEP)가 없음 — 그리지 않음', line);
      return;
    }
    const [a0, a1] = PLANE_AXES[this.plane]!;
    // (u, v) = 평면 두 축(표시 단위, 프로그램 좌표 — 가로 축은 반지름)
    const u1 = (a[2] ?? 0) * s;
    const u2 = (a[3] ?? 0) * s;
    const v1 = ((a[4] ?? 0) * s) / 2;
    const v2 = ((a[5] ?? 0) * s) / 2;
    const ext = Math.max(1, Math.abs(u1), Math.abs(u2), Math.abs(v1), Math.abs(v2));
    const tol = 1e-9 * ext;
    if (Math.hypot(u2 - u1, v2 - v1) <= tol) {
      this.w.add('CYCLE97: 나사 시작과 끝(SPL·FPL·DM1·DM2)이 같음 — 그리지 않음', line);
      return;
    }
    // 테이퍼 각 45도 넘으면 가로 나사: (c, q) = 깎는 축·절입 축
    const face = Math.abs(v2 - v1) > Math.abs(u2 - u1) + tol;
    const [c1, c2, q1, q2] = face ? [v1, v2, u1, u2] : [u1, u2, v1, v2];
    const dirC = Math.sign(c2 - c1);
    const slope = (q2 - q1) / (c2 - c1);
    const cs = c1 - dirC * Math.abs(a[6] ?? 0) * s;
    const ce = c2 + dirC * Math.abs(a[7] ?? 0) * s;
    const qs = q1 + slope * (cs - c1);
    const qe = q1 + slope * (ce - c1);
    const sI = vari === 2 || vari === 4 ? 1 : -1;
    const vrt = (a[16] ?? 0) !== 0 ? Math.abs(a[16]!) * s : this.displayInch ? 1 / 25.4 : 1;
    // 깊이: 거친 깎기 NRC번(같은 절입·같은 단면) → 다듬질(FAL) → 빈 패스 NID번
    let fal = Math.abs(a[9] ?? 0) * s;
    if (fal > tdep) {
      this.w.add('CYCLE97: 다듬질 여유(FAL)가 나사 깊이(TDEP)보다 큼 — 거친 깎기 없이 다듬질만 그림', line);
      fal = tdep;
    }
    const rough = tdep - fal;
    const nrc0 = Math.round(Math.abs(a[12] ?? 0));
    if (nrc0 < 1 && rough > 0) this.w.add('CYCLE97: 거친 깎기 횟수(NRC)가 없어 한 번으로 봄', line);
    const nrc = Math.max(1, nrc0);
    const depths: number[] = [];
    if (rough > 0) for (let k = 1; k <= Math.min(nrc, THREAD_PASS_MAX + 1); k++) depths.push(vari <= 2 ? (rough * k) / nrc : rough * Math.sqrt(k / nrc));
    const nRough = depths.length;
    if (fal > 0) depths.push(tdep);
    for (let k = Math.min(Math.round(Math.abs(a[13] ?? 0)), THREAD_PASS_MAX + 1); k > 0; k--) depths.push(tdep);
    const numt = Math.max(1, Math.min(Math.round(Math.abs(a[15] ?? 0)), THREAD_PASS_MAX + 1));
    // 측면 절입: 패스마다 깊이 × tan IANG만큼 깎는 방향으로(번갈아면 거친 깎기만 양쪽)
    const iang = a[10] ?? 0;
    const alt = iang < 0 && Math.abs(slope) <= 1e-12;
    const tn = Math.tan(Math.min(Math.abs(iang), 89) * DEG);
    const shift = (k: number, d: number): number => (!iang ? 0 : alt ? (k < nRough ? (k % 2 === 0 ? 1 : -1) * dirC * d * tn : 0) : dirC * d * tn);

    const { go, move, stopped } = this.cycleMover(line);
    let pc = NaN;
    let pq = NaN;
    const put = (g: 0 | 1, c: number, q: number, f = 0): void => {
      if (Math.abs(c - pc) <= tol && Math.abs(q - pq) <= tol) return;
      pc = c;
      pq = q;
      const [u, v] = face ? [q, c] : [c, q];
      move(g, [u / this.axScale[a0]!, v / this.axScale[a1]!], null, f);
    };
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed, feedMode: this.feedMode };
    const liftS = qs - sI * vrt;
    const liftE = qe - sI * vrt;
    let passes = 0;
    let cap = false;
    this.inCycle = true;
    try {
      put(0, cs, liftS);
      turns: for (let t = 0; t < numt; t++)
        for (let k = 0; k < depths.length; k++) {
          if (++passes > THREAD_PASS_MAX) {
            cap = true;
            break turns;
          }
          if (!go()) break turns;
          const d = depths[k]!;
          const e = shift(k, d);
          put(0, cs + e, liftS);
          put(0, cs + e, qs + sI * d);
          // 나사 이송(G33): 피치를 회전당 이송으로
          if (pitch > 0) this.feedMode = 95;
          const from = this.mb.count;
          [this.threadSf, this.threadFace] = [(Math.abs(a[11] ?? 0) + (360 * t) / numt) % 360, face];
          put(1, ce + e, qe + sI * d, pitch);
          this.threadSf = null;
          this.threaded(from);
          this.feedMode = save.feedMode;
          put(0, ce + e, liftE);
          if (stopped()) break turns;
        }
      put(0, cs, liftS);
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
      this.feedMode = save.feedMode;
    }
    if (cap) this.guardStop(`CYCLE97: 패스가 ${THREAD_PASS_MAX}번을 넘어 그 뒤 패스는 건너뜀`, line);
    this.w.add('CYCLE97: 물러나는 길(나사 끝에서 _VRT 밖으로 G0, 다음 패스 시작으로 G0)은 정해 그림', line);
    if (iang) this.w.add('CYCLE97: 측면 절입(IANG)은 패스마다 깊이 × tan IANG만큼 깎는 방향으로 옮겨 그림 — 설명서는 그림만 있어 정한 것', line);
    if (face) this.w.add('CYCLE97: 가로 나사(테이퍼 각 45도 넘음)는 바깥 나사를 긴 축 음의 쪽으로 절입하는 것으로 정해 그림', line);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  // ── 나사 잇기 CYCLE98(375차) ──
  /**
   * CYCLE98(PO1, DM1, PO2, DM2, PO3, DM3, PO4, DM4, APP, ROP, TDEP, FAL, IANG, NSP, NRC, NID, PP1, PP2, PP3, VARI, NUMT) — 설명서(SINUMERIK
   * 840D/840Di/810D/FM-NC 사이클 프로그래밍 설명서 04.00판) 4.8절 4-251~4-257쪽. 원통·테이퍼 나사 셋까지를 이어 깊이를 나눠 여러 번 깎는다(4-252쪽).
   * - 자리(4-253쪽): 사슬 PO1·DM1 → PO2·DM2 → PO3·DM3 → PO4·DM4(DM은 늘 지름 — 반으로, 안나사는 밑구멍 지름). 시작은 PO1에서 APP만큼 앞,
   *   끝은 PO4에서 ROP만큼 뒤(첫·끝 마디 직선을 늘임), 가로 축 시작 자리는 나사 지름 바깥 1 mm(22번째 값이 있으면 CYCLE97 _VRT처럼 그만큼 — 정한 것)
   * - 차례(4-252쪽): 시작 자리로 G0 → 거친 깎기 NRC번 → 다듬질 여유 FAL 한 번 → 빈 패스 NID번, 나사 줄(NUMT — 4-256쪽, 0이면 한 줄)마다 되풀이
   * - VARI(4-255쪽): 1 바깥·2 안(같은 절입), 3 바깥·4 안(같은 단면 — 4-257쪽 예), 그 밖은 알람 61002(4-256쪽 — 그리지 않음). 깊이 나누기는 CYCLE97과 같다
   * - IANG(4-254쪽): 0 수직, + 한 측면, − 양 측면 번갈아(원통 사슬만 — 테이퍼 마디가 있으면 한 측면). NSP(4-255쪽)·NUMT 각 어긋남은 단면에 보이지 않는다
   * - 정한 것(설명서는 차례·그림만): 마디 n(점 n → n+1)의 피치 PP n(4-255쪽 「사슬 세 마디의 피치」), 들어가는 길은 첫 마디·나가는 길은 끝 마디 피치,
   *   길이 0인 마디는 건너뜀(그 피치는 읽지 않음), 길이·가로 나사는 PO1 → PO4 기울기 45도로 가름, 측면 옮김·물러나는 길·끝 자리는 CYCLE97(cycle97)과 같다
   */
  private cycle98(a: (number | undefined)[], line: number): void {
    const C = 'CYCLE98';
    const vari = Math.round(a[19] ?? 0);
    if (vari < 1 || vari > 4) {
      this.w.add(`${C}: 가공 종류(VARI = ${vari})가 맞지 않음 — 그리지 않음`, line);
      return;
    }
    const s = this.scale;
    const tdep = Math.abs(a[10] ?? 0) * s;
    if (!(tdep > 0)) {
      this.w.add(`${C}: TDEP 값이 없어 해석하지 못함`, line);
      return;
    }
    const [a0, a1] = PLANE_AXES[this.plane]!;
    // 사슬 점 (u, v) = 평면 두 축(표시 단위, 프로그램 좌표 — 가로 축은 반지름), 마디마다 피치(프로그램 단위 — CYCLE97 꼴)
    const raw = [0, 1, 2, 3].map((k): [number, number] => [(a[2 * k] ?? 0) * s, ((a[2 * k + 1] ?? 0) * s) / 2]);
    const ext = Math.max(1, ...raw.map(([u, v]) => Math.max(Math.abs(u), Math.abs(v))));
    const tol = 1e-9 * ext;
    const pts: [number, number][] = [raw[0]!];
    const pitch: number[] = [];
    for (let k = 1; k < 4; k++) {
      const [u, v] = raw[k]!;
      const [pu, pv] = pts[pts.length - 1]!;
      if (Math.hypot(u - pu, v - pv) <= tol) continue;
      const pp = Math.abs(a[15 + k] ?? 0);
      if (!(pp > 0)) {
        this.w.add(`${C}: PP${k} 값이 없어 해석하지 못함`, line);
        return;
      }
      pts.push([u, v]);
      pitch.push(pp);
    }
    if (pts.length < 2) {
      this.w.add(`${C}: 꼭짓점이 1개뿐이라 경로를 그리지 못함`, line);
      return;
    }
    // 처음 → 끝 기울기 45도 넘으면 가로 나사: (c, q) = 깎는 축·절입 축
    const face = Math.abs(pts[pts.length - 1]![1] - pts[0]![1]) > Math.abs(pts[pts.length - 1]![0] - pts[0]![0]) + tol;
    const cq = pts.map(([u, v]): [number, number] => (face ? [v, u] : [u, v]));
    const n = cq.length;
    const [c0, q0] = cq[0]!;
    const [c1, q1] = cq[1]!;
    const [cP, qP] = cq[n - 2]!;
    const [cN, qN] = cq[n - 1]!;
    const dirC = Math.sign(cN - c0) || Math.sign(c1 - c0) || 1;
    const slopeOf = (ca: number, qa: number, cb: number, qb: number): number => (Math.abs(cb - ca) > tol ? (qb - qa) / (cb - ca) : 0);
    const cs = c0 - dirC * Math.abs(a[8] ?? 0) * s;
    const ce = cN + dirC * Math.abs(a[9] ?? 0) * s;
    const qs = q0 + slopeOf(c0, q0, c1, q1) * (cs - c0);
    const qe = qN + slopeOf(cP, qP, cN, qN) * (ce - cN);
    const sI = vari === 2 || vari === 4 ? 1 : -1;
    const vrt = (a[21] ?? 0) !== 0 ? Math.abs(a[21]!) * s : this.displayInch ? 1 / 25.4 : 1;
    // 깊이: 거친 깎기 NRC번(같은 절입·같은 단면) → 다듬질(FAL) → 빈 패스 NID번(CYCLE97과 같다 — FAL이 TDEP보다 크면 다듬질만, NRC가 없으면 한 번)
    const fal = Math.min(Math.abs(a[11] ?? 0) * s, tdep);
    const rough = tdep - fal;
    const nrc = Math.max(1, Math.round(Math.abs(a[14] ?? 0)));
    const depths: number[] = [];
    if (rough > 0) for (let k = 1; k <= Math.min(nrc, THREAD_PASS_MAX + 1); k++) depths.push(vari <= 2 ? (rough * k) / nrc : rough * Math.sqrt(k / nrc));
    const nRough = depths.length;
    if (fal > 0) depths.push(tdep);
    for (let k = Math.min(Math.round(Math.abs(a[15] ?? 0)), THREAD_PASS_MAX + 1); k > 0; k--) depths.push(tdep);
    const numt = Math.max(1, Math.min(Math.round(Math.abs(a[20] ?? 0)), THREAD_PASS_MAX + 1));
    // 측면 절입: 패스마다 깊이 × tan IANG만큼 깎는 방향으로(번갈아는 모든 마디가 원통일 때 거친 깎기만 양쪽)
    const iang = a[12] ?? 0;
    const alt = iang < 0 && cq.every(([, q]) => Math.abs(q - q0) <= tol);
    const tn = Math.tan(Math.min(Math.abs(iang), 89) * DEG);
    const shift = (k: number, d: number): number => (!iang ? 0 : alt ? (k < nRough ? (k % 2 === 0 ? 1 : -1) * dirC * d * tn : 0) : dirC * d * tn);

    const { go, move, stopped } = this.cycleMover(line);
    let pc = NaN;
    let pq = NaN;
    const put = (g: 0 | 1, c: number, q: number, f = 0): void => {
      if (Math.abs(c - pc) <= tol && Math.abs(q - pq) <= tol) return;
      pc = c;
      pq = q;
      const [u, v] = face ? [q, c] : [c, q];
      move(g, [u / this.axScale[a0]!, v / this.axScale[a1]!], null, f);
    };
    const save = { motion: this.motion, sMotion: this.sMotion, feed: this.feed, feedMode: this.feedMode };
    const liftS = qs - sI * vrt;
    const liftE = qe - sI * vrt;
    let passes = 0;
    let cap = false;
    this.inCycle = true;
    try {
      put(0, cs, liftS);
      turns: for (let t = 0; t < numt; t++)
        for (let k = 0; k < depths.length; k++) {
          if (++passes > THREAD_PASS_MAX) {
            cap = true;
            break turns;
          }
          if (!go()) break turns;
          const d = depths[k]!;
          const e = shift(k, d);
          put(0, cs + e, liftS);
          put(0, cs + e, qs + sI * d);
          // 나사 이송(G33): 마디마다 피치를 회전당 이송으로 — 들어가는 길은 첫 마디, 나가는 길은 끝 마디 피치
          this.feedMode = 95;
          const from = this.mb.count;
          for (let j = 0; j < n; j++) {
            const [cj, qj] = cq[j]!;
            put(1, cj + e, qj + sI * d, pitch[Math.max(0, j - 1)]!);
          }
          put(1, ce + e, qe + sI * d, pitch[n - 2]!);
          this.threaded(from);
          this.feedMode = save.feedMode;
          put(0, ce + e, liftE);
          if (stopped()) break turns;
        }
      put(0, cs, liftS);
    } finally {
      this.inCycle = false;
      this.motion = save.motion;
      this.sMotion = save.sMotion;
      this.feed = save.feed;
      this.feedMode = save.feedMode;
    }
    if (cap) this.guardStop(`${C}: 패스가 ${THREAD_PASS_MAX}번을 넘어 그 뒤 패스는 건너뜀`, line);
    this.w.add(`${C}: 물러나는 길·측면 절입(IANG)·가로 나사 절입 쪽은 CYCLE97과 같게 정해 그림`, line);
    if (stopped()) this.mb.overflow = true;
    this.known = 7;
  }

  /** 작업 좌표계 이름(G505~G599) */
  protected override wcsLabel(idx: number): string {
    return idx === WCS_OFF ? 'G500' : idx >= 6 ? `G${505 + idx - 6}` : super.wcsLabel(idx);
  }
}

/** 평면 축 a0·a1에서 세 점을 지나는 원: 중심과 방향(시작 → 중간 → 끝이 반시계면 ccw) */
function circle3(s: number[], m: number[], e: number[], a0: number, a1: number): { cu: number; cv: number; ccw: boolean } | null {
  const ax = s[a0]!;
  const ay = s[a1]!;
  const bx = m[a0]!;
  const by = m[a1]!;
  const cx = e[a0]!;
  const cy = e[a1]!;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  const scale = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - ax, cy - ay), 1e-9);
  if (Math.abs(d) < 1e-12 * scale * scale) return null;
  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const cu = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const cv = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const cross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return { cu, cv, ccw: cross > 0 };
}

function isIdentity(m: Affine): boolean {
  const id = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  for (let k = 0; k < 12; k++) if (Math.abs(m[k]! - id[k]!) > 1e-12) return false;
  return true;
}

/** Siemens Sinumerik 프로그램을 해석한다 */
export function parseSiemens(src: NcSource, opts: GcodeOptions = {}, head: () => string = () => ''): NcProgram {
  const r = new SiemensRunner(src, opts, head);
  r.run();
  if (opts.again) r.again();
  return r.finish(opts);
}

registerDialectParser('siemens', parseSiemens);
