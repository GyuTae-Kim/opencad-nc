/**
 * 620차: 다른 컨트롤러로 옮기기 전 점검 — 프로그램의 줄마다, 지금 컨트롤러와 받는 컨트롤러가 다르게 읽는 코드를 찾는다(순수 셈 — DOM 없음). 바꾼 파일은 만들지 않는다.
 *
 * 해석기는 어느 방언의 코드든 되도록 그려 준다(LinuxCNC로 읽어도 `G54.1`을 그린다). 그래서 두 번 읽어 길을 견주는 것만으로는 「기계가 받지 않는 코드」와 「뜻은 다른데 이 앱이 같게 그리는 코드」가
 * 드러나지 않는다. 여기는 코드마다 컨트롤러 여섯의 뜻을 적은 표(G · M · RULES)로 글을 훑고, 길이 달라지는 줄은 부르는 쪽(app/port-ui.ts)이 두 번 읽어 견준다.
 *
 * 표의 칸은 글 하나다: 첫 글자가 근거(PROOFS), 나머지가 뜻. `-`로 시작하면 그 컨트롤러에 없는 코드이고 뒤는 대신 쓰는 것이다. 칸이 비었으면(undefined) 모른다. 두 칸의 뜻이 같은 글이면 달라지지 않는다.
 * 모르는 것은 같다고 하지 않는다: 한쪽이라도 모르면 「모름」으로 적는다. 표에 없는 코드도 그렇다(코드를 모두 적은 표를 읽은 LinuxCNC와 Grbl에서는 없는 코드다).
 *
 * 기계마다 설정으로 달라지는 것(소수점 없는 수 등)은 PortSet으로 받는다. 정하지 않았으면 그 줄은 모름이다.
 *
 * 일의 양: 글자 수에 비례(줄마다 낱말을 한 번 훑는다). 부르는 차례를 보는 O 번호는 처음에 한 번 모은다.
 */
import type { NcDialect } from './model';

export type PortCtl = 'fanuc' | 'haas' | 'linuxcnc' | 'mach3' | 'grbl' | 'siemens';
export const PORT_CTLS: readonly PortCtl[] = ['fanuc', 'haas', 'linuxcnc', 'mach3', 'grbl', 'siemens'];
/** 연 문서의 방언 → 표의 줄(표지 없는 ISO 글은 Fanuc으로 본다). 대화식은 다른 말이라 볼 것이 없다 */
export const portFrom = (d: NcDialect): PortCtl | null => (d === 'iso' ? 'fanuc' : d === 'heidenhain' ? null : d);

/** 받는 기계의 설정. null = 정하지 않음 */
export interface PortSet {
  /** 소수점 없는 좌표가 최소 입력 단위(0.001 mm)인가, 적힌 그대로인가(Fanuc · Haas) */
  coarse: boolean | null;
  /** 소수점 없는 F도 그런가(Haas 설정 77) */
  feed: boolean | null;
  /** G4 P가 1/1000초인가(Mach3) */
  milli: boolean | null;
  /** 622차 — 선반만: G 코드 체계, X를 반지름으로 읽는가(정하지 않으면 지름), 복합 사이클을 두 줄로 적는가 */
  sys?: 'A' | 'B' | 'C' | null;
  radius?: boolean | null;
  pair?: boolean | null;
  /** 623차: 쓰는 Haas가 `M98 P31001`의 앞자리를 되풀이로 읽는다고 골랐음(설정 haasCalls) */
  front?: boolean;
}
export type PortAsk = Exclude<keyof PortSet, 'front'>;
type MillAsk = 'coarse' | 'feed' | 'milli';
/** 그 컨트롤러에 물을 것 */
const PORT_ASKS: Partial<Record<PortCtl, readonly MillAsk[]>> = { fanuc: ['coarse'], haas: ['coarse', 'feed'], mach3: ['milli'] };

/** 근거: 표의 칸의 첫 글자 */
export const PROOFS: Record<string, string> = {
  L: 'LinuxCNC 설명서(읽음)',
  G: 'Grbl 1.1의 코드 표(읽음)',
  H: 'Haas의 소수점 안내(읽음)',
  F: '공개된 Fanuc 안내 글(읽음)',
  M: 'Mach3의 G 코드 설명(읽음)',
  S: 'SINUMERIK 설명서(읽음)',
  q: '검색 요지만 봄',
  d: '널리 쓰는 뜻으로 봄(글로 확인하지 않음)',
  T: 'Fanuc 선반 설명서의 G 코드 표(읽음)',
  W: 'Haas 선반 설명서의 낱말 표(읽음)',
  i: 'ISO 모드는 Fanuc의 코드를 읽음(검색 요지)',
};

export type Cell = string | undefined;
/** fanuc · haas · linuxcnc · mach3 · grbl · siemens의 차례 */
export type Cells = readonly Cell[];
export const at = (c: Cells, k: PortCtl): Cell => c[PORT_CTLS.indexOf(k)];
/** 여섯이 모두 같은 뜻 */
const ALL: Cells = ['d=', 'd=', 'd=', 'd=', 'd=', 'd='];
/** Haas에만 있는 것 */
const haas = (what: string, sie: Cell = 'd-'): Cells => [undefined, `d${what}`, 'L-', 'd-', 'G-', sie];

/** 고정 사이클: Fanuc 뜻과 같은 넷, Grbl에는 없고 Sinumerik은 CYCLE */
const cycle = (what: string, sie: string): Cells => [`d${what}`, `d${what}`, `L${what}`, `d${what}`, 'G-', `S-${sie}`];
const WCS_MORE = '더한 작업 좌표계를 고름';
const TILT = '기울인 작업 평면';
const TIP = '공구 끝점 제어';
const UNITS = 'G70 인치 · G71 mm';
const STOP = '블록마다 정확히 멈춤(모달)';
const ROUTE = '적힌 길 그대로 감(꺾인 데서만 멈춤)';
const MACRO: Cells = ['d매크로를 부름', 'd매크로를 부름', 'd-', 'd-', 'G-', 'd-'];
const TOUCH: Cells = ['d-G31', 'd-G31', 'L닿을 때까지 가는 이동', undefined, 'G닿을 때까지 가는 이동', 'd-MEAS'];
const PATTERN: Cells = ['d-', 'q볼트 구멍 패턴', 'L선반 사이클', 'd-', 'G-', 'd-HOLES2'];
const SIE = (what: string): Cells => ['d-', 'd-', 'L-', 'd-', 'G-', `S${what}`];

export const G: Record<string, Cells> = {
  0: ALL, 1: ALL, 2: ALL, 3: ALL, 17: ALL, 18: ALL, 19: ALL, 40: ALL, 54: ALL, 55: ALL, 56: ALL, 57: ALL, 90: ALL, 91: ALL, 94: ALL,
  5: ['d고속 가공 모드', undefined, 'L3차 스플라인', undefined, 'G-', undefined],
  5.1: ['dAI 윤곽 제어', 'd-G187', 'L2차 스플라인', undefined, 'G-', 'd-'],
  5.2: [undefined, undefined, 'LNURBS 곡선', undefined, 'G-', 'd-'],
  5.3: [undefined, undefined, 'LNURBS 곡선', undefined, 'G-', 'd-'],
  8: ['d앞을 미리 읽는 제어', undefined, 'L반지름으로 적음(선반)', undefined, 'G-', undefined],
  9: ['d그 블록의 끝에서 정확히 멈춤', 'd그 블록의 끝에서 정확히 멈춤', 'L-', undefined, 'G-', 'S그 블록의 끝에서 정확히 멈춤'],
  12: ['d-', 'q원형 포켓', 'd-', 'M원형 포켓', 'G-', 'd-'],
  13: ['d-', 'q원형 포켓', 'd-', 'M원형 포켓', 'G-', 'd-'],
  12.1: ['d극좌표 보간', undefined, 'L-', undefined, 'G-', 'd-TRANSMIT'],
  13.1: ['d극좌표 보간', undefined, 'L-', undefined, 'G-', 'd-TRAFOOF'],
  15: ['d극좌표를 끔', undefined, 'd-', 'M극좌표를 끔', 'G-', 'd-'],
  16: ['d극좌표(중심은 작업 원점)', undefined, 'd-', 'M극좌표(중심은 G16을 켠 자리)', 'G-', 'd-G110 ~ G112와 AP= RP='],
  20: ['d인치', 'd인치', 'L인치', 'M인치', 'G인치', 'S-G70'],
  21: ['dmm', 'dmm', 'Lmm', 'Mmm', 'Gmm', 'S-G71'],
  28: ['d중간점을 지나 기계 원점으로', 'd중간점을 지나 기계 원점으로', 'L중간점을 지나 기억해 둔 자리로(G28.1로 정함)', 'd중간점을 지나 기계 원점으로', 'd중간점을 지나 기억해 둔 자리로(G28.1로 정함)', 'S-G74'],
  28.1: ['d-', 'd-', 'L지금 자리를 G28의 자리로 기억함', 'd기준점을 찾아 움직임', 'd지금 자리를 G28의 자리로 기억함', 'd-'],
  30: ['d중간점을 지나 제2 기준점으로', 'd중간점을 지나 제2 기준점으로', 'L중간점을 지나 기억해 둔 자리로(G30.1로 정함)', 'd중간점을 지나 제2 기준점으로', 'd중간점을 지나 기억해 둔 자리로(G30.1로 정함)', 'S-G75'],
  30.1: ['d-', 'd-', 'L지금 자리를 G30의 자리로 기억함', undefined, 'd지금 자리를 G30의 자리로 기억함', 'd-'],
  31: ['d신호가 오면 멈추는 이동', 'd신호가 오면 멈추는 이동', 'L-G38.2', 'd신호가 오면 멈추는 이동', 'G-G38.2', 'd-MEAS'],
  33: ['d이송을 주축에 맞춘 직선(F가 리드)', undefined, 'L이송을 주축에 맞춘 직선(K가 리드)', undefined, 'G-', 'S이송을 주축에 맞춘 직선(K가 리드)'],
  33.1: ['d-', 'd-', 'L강성 탭', 'd-', 'G-', 'd-CYCLE84'],
  38.2: TOUCH, 38.3: TOUCH, 38.4: TOUCH, 38.5: TOUCH,
  41.1: [undefined, undefined, 'L블록에 적은 지름으로 보정', undefined, 'G-', 'd-'],
  42.1: [undefined, undefined, 'L블록에 적은 지름으로 보정', undefined, 'G-', 'd-'],
  43.1: ['d공구가 선 쪽으로 길이 보정', undefined, 'L블록에 적은 값으로 길이 보정', undefined, 'G블록에 적은 값으로 길이 보정', 'd-'],
  43.4: [`d${TIP}`, 'd-G234', 'L-', 'd-', 'G-', 'S-TRAORI'],
  43.5: [`d${TIP}`, 'd-G234', 'L-', 'd-', 'G-', 'S-TRAORI'],
  234: ['d-G43.4', `d${TIP}`, 'L-', 'd-', 'G-', 'S-TRAORI'],
  44: ['d길이를 빼는 보정', 'd길이를 빼는 보정', 'L-', 'd길이를 빼는 보정', 'G-', 'S-'],
  49: ['d길이 보정을 끔', 'd길이 보정을 끔', 'L길이 보정을 끔', 'd길이 보정을 끔', 'G길이 보정을 끔', 'S-D0'],
  50: ['d배율을 끔', 'd배율을 끔', 'd-', 'd배율을 끔', 'G-', 'S-SCALE'],
  51: ['d배율(X Y Z는 가운데, P는 배율)', 'q배율(X Y Z는 가운데, P는 배율)', 'd-', 'd축마다의 배율(X Y Z가 배율)', 'G-', 'S-SCALE'],
  50.1: ['d축 거울을 끔', 'd-G100', 'L-', undefined, 'G-', 'S-MIRROR'],
  51.1: ['d축 거울', 'd-G101', 'L-', undefined, 'G-', 'S-MIRROR'],
  100: ['d-G50.1', 'q축 거울을 끔', 'L-', undefined, 'G-', 'S-MIRROR'],
  101: ['d-G51.1', 'q축 거울', 'L-', undefined, 'G-', 'S-MIRROR'],
  52: ['d고른 좌표계를 옮김', 'q고른 좌표계를 옮김(설정 33에 따라 다름)', 'L고른 좌표계를 옮김', 'M고른 좌표계를 옮김', 'G-', 'S-TRANS'],
  53: ['d기계 좌표(공구 길이는 더하지 않음)', 'd기계 좌표(공구 길이는 더하지 않음)', 'd기계 좌표(공구 길이는 더하지 않음)', 'd기계 좌표(공구 길이는 더하지 않음)', 'd기계 좌표(공구 길이는 더하지 않음)', 'S기계 좌표(D를 켠 공구 길이는 남음)'],
  // Sinumerik의 G58 · G59는 고른 좌표계를 옮기는 것이다
  58: ['d다섯째 작업 좌표계', 'd다섯째 작업 좌표계', 'L다섯째 작업 좌표계', 'M다섯째 작업 좌표계', 'G다섯째 작업 좌표계', 'S고른 좌표계를 옮김'],
  59: ['d여섯째 작업 좌표계', 'd여섯째 작업 좌표계', 'L여섯째 작업 좌표계', 'M여섯째 작업 좌표계', 'G여섯째 작업 좌표계', 'S고른 좌표계를 옮김'],
  54.1: [`d${WCS_MORE}`, 'q-G154 P', 'L-G59.1 ~ G59.3', 'd-G59 P', 'G-', 'S-G505 ~ G599'],
  154: ['d-G54.1 P', `q${WCS_MORE}`, 'L-G59.1 ~ G59.3', 'd-G59 P', 'G-', 'S-G505 ~ G599'],
  59.1: ['d-G54.1 P1', 'd-G154 P1', `L${WCS_MORE}`, undefined, 'G-', 'S-G505'],
  59.2: ['d-G54.1 P2', 'd-G154 P2', `L${WCS_MORE}`, undefined, 'G-', 'S-G506'],
  59.3: ['d-G54.1 P3', 'd-G154 P3', `L${WCS_MORE}`, undefined, 'G-', 'S-G507'],
  60: ['d한쪽에서만 다가가는 위치 결정', 'd한쪽에서만 다가가는 위치 결정', 'L-', undefined, 'G-', `S${STOP}`],
  61: [`d${STOP}`, `q${STOP}`, `L${ROUTE}`, `M${STOP}`, `d${ROUTE}`, 'S-G60'],
  61.1: ['d-G61', 'd-G61', `L${STOP}`, undefined, 'G-', 'S-G60'],
  62: ['d안쪽 귀에서 이송을 줄임', undefined, 'L-', undefined, 'G-', 'd안쪽 귀에서 이송을 줄임'],
  63: ['d이송 조절을 막는 탭 모드', undefined, 'L-', undefined, 'G-', 'd그 블록에서 탭을 냄'],
  64: ['d멈추지 않고 이어 감', 'd멈추지 않고 이어 감', 'L이어 가며 귀를 벗어남(P가 벗어나도 되는 거리)', 'd멈추지 않고 이어 감', 'G-', 'S멈추지 않고 이어 감'],
  65: MACRO, 66: MACRO, 66.1: MACRO, 67: MACRO,
  68: ['d좌표 회전(X Y는 가운데, R은 각)', 'q좌표 회전(X Y는 가운데, R은 각)', 'd-G10 L2 R', 'M좌표 회전(A B는 가운데, R은 각)', 'G-', 'S-ROT'],
  69: ['d좌표 회전을 끔', 'd좌표 회전을 끔', 'd-G10 L2 R0', 'd좌표 회전을 끔', 'G-', 'S-ROT'],
  68.2: [`d${TILT}`, 'd-G268', 'L-', 'd-', 'G-', 'S-CYCLE800'],
  53.1: ['d공구를 기울인 평면에 세움', 'd-G253', 'L-', 'd-', 'G-', 'S-CYCLE800'],
  268: ['d-G68.2', `d${TILT}`, 'L-', 'd-', 'G-', 'S-CYCLE800'],
  269: ['d-G69', 'd기울인 작업 평면을 끔', 'L-', 'd-', 'G-', 'S-CYCLE800'],
  253: ['d-G53.1', 'd공구를 기울인 평면에 세움', 'L-', 'd-', 'G-', 'S-CYCLE800'],
  70: ['d-G20', PATTERN[1], PATTERN[2], `M${UNITS}`, 'G-', `S${UNITS}`],
  71: ['d-G21', PATTERN[1], PATTERN[2], `M${UNITS}`, 'G-', `S${UNITS}`],
  72: PATTERN,
  73: cycle('조금씩 물러나며 쪼는 드릴', 'CYCLE83'),
  74: ['d왼나사 탭', 'd왼나사 탭', 'L왼나사 탭(이송을 주축에 맞추지 않음)', undefined, 'G-', 'S적은 축을 기계 원점으로'],
  75: [undefined, undefined, 'L-', undefined, 'G-', 'd기계의 정한 점으로'],
  76: ['d정밀 보링(Q만큼 비켜서 나옴)', 'd정밀 보링(Q만큼 비켜서 나옴)', 'L나사 깎기', 'd나사 깎기', 'G-', 'S-CYCLE86'],
  77: haas('뒤 보링'),
  80: ['d고정 사이클을 끔', 'd고정 사이클을 끔', 'L고정 사이클을 끔', 'd고정 사이클을 끔', 'G고정 사이클을 끔', 'S-MCALL'],
  81: cycle('드릴', 'CYCLE81'),
  82: cycle('바닥에서 쉬는 드릴', 'CYCLE82'),
  83: cycle('밖까지 나오며 쪼는 드릴', 'CYCLE83'),
  84: ['d탭(M29나 설정에 따라 강성)', 'd강성 탭', 'L탭(이송을 주축에 맞추지 않아 늘어나는 홀더가 있어야 함)', 'd탭(이송을 주축에 맞추지 않아 늘어나는 홀더가 있어야 함)', 'G-', 'S-CYCLE84'],
  85: cycle('이송으로 나오는 보링', 'CYCLE85'),
  86: cycle('주축을 멈추고 급속으로 나오는 보링', 'CYCLE86'),
  87: ['d뒤 보링', 'd손으로 빼는 보링', 'L-', undefined, 'G-', 'S-CYCLE87'],
  88: ['d쉬고 손으로 빼는 보링', 'd쉬고 손으로 빼는 보링', 'L-', undefined, 'G-', 'S-CYCLE88'],
  89: cycle('쉬고 이송으로 나오는 보링', 'CYCLE89'),
  90.1: ['d-', 'd-', 'L원호의 중심을 절대로 적음', 'd원호의 중심을 절대로 적음', 'G-', 'S-I=AC( … )'],
  91.1: ['d-', 'd-', 'L원호의 중심을 증분으로 적음', 'd원호의 중심을 증분으로 적음', 'G원호의 중심을 증분으로 적음', 'd-'],
  92: ['d지금 자리를 적은 좌표로 봄', 'd지금 자리를 적은 좌표로 봄', 'L지금 자리를 적은 좌표로 봄(전원을 껐다 켜도 남음)', 'd지금 자리를 적은 좌표로 봄', 'G지금 자리를 적은 좌표로 봄', 'S-'],
  92.1: ['d기계 좌표계에 맞춤', undefined, 'LG92를 지움', 'dG92를 지움', 'dG92를 지움', 'd-'],
  93: ['d역시간 이송', 'd역시간 이송', 'L역시간 이송', 'd역시간 이송', 'G역시간 이송', 'S역시간 이송'],
  95: ['d회전당 이송', 'd회전당 이송', 'L회전당 이송', 'd회전당 이송', 'G-', 'S회전당 이송'],
  96: ['d주속 일정', 'd주속 일정', 'L주속 일정', undefined, 'G-', 'd주속 일정'],
  97: ['d회전수 일정', 'd회전수 일정', 'L회전수 일정', undefined, 'G-', 'd회전수 일정'],
  98: ['d구멍마다 처음 높이로 나옴', 'd구멍마다 처음 높이로 나옴', 'L구멍마다 처음 높이로 나옴', 'M구멍마다 처음 높이로 나옴', 'G-', 'S-RTP'],
  99: ['d구멍마다 R 높이로 나옴', 'd구멍마다 R 높이로 나옴', 'L구멍마다 R 높이로 나옴', 'M구멍마다 R 높이로 나옴', 'G-', 'S-SDIS'],
  47: haas('글자 새기기', undefined), 103: haas('미리 읽는 블록 수를 줄임'), 107: haas('원통에 감음', 'd-TRACYL'), 136: haas('작업 원점 재기'), 141: haas('3D 반경 보정', 'd-CUT3DC'), 143: haas('5축 길이 보정', 'd-TRAORI'),
  150: haas('범용 포켓', 'd-CYCLE63'), 174: haas('기운 왼나사 탭'), 184: haas('기운 탭'), 187: haas('매끄러움을 고름', 'd-CYCLE832'), 254: haas('회전 원점을 따라감', 'd-TRAORI'), 255: haas('회전 원점을 따라가는 것을 끔', 'd-TRAFOOF'),
  153: SIE('기계 좌표'), 500: SIE('설정한 원점을 끔'), 700: SIE('인치(이송까지)'), 710: SIE('mm(이송까지)'), 601: SIE('정확히 멈추는 정도'), 602: SIE('정확히 멈추는 정도'), 641: SIE('이어 가는 방법'), 642: SIE('이어 가는 방법'), 643: SIE('이어 가는 방법'), 644: SIE('이어 가는 방법'), 645: SIE('이어 가는 방법'),
};
for (let n = 110; n < 130; n++) G[n] = [undefined, `q${WCS_MORE}`, 'L-G59.1 ~ G59.3', undefined, 'G-', n < 113 ? 'S극점을 정함' : undefined];
for (let n = 505; n < 600; n++) G[n] = ['d-G54.1 P', 'd-G154 P', 'L-G59.1 ~ G59.3', 'd-G59 P', 'G-', `S${WCS_MORE}`];

/** 코드를 모두 적은 표를 읽은 둘: 표에 없으면 없는 코드다 */
export const LISTED: Partial<Record<PortCtl, Set<string>>> = {
  linuxcnc: new Set('0 1 2 3 4 5 5.1 5.2 5.3 7 8 10 17 17.1 18 18.1 19 19.1 20 21 28 28.1 30 30.1 33 33.1 38.2 38.3 38.4 38.5 40 41 41.1 42 42.1 43 43.1 43.2 49 52 53 54 55 56 57 58 59 59.1 59.2 59.3 61 61.1 64 70 71 71.1 71.2 72 72.1 72.2 73 74 76 80 81 82 83 84 85 86 89 90 90.1 91 91.1 92 92.1 92.2 92.3 93 94 95 96 97 98 99'.split(' ')),
  grbl: new Set('0 1 2 3 4 10 17 18 19 20 21 28 28.1 30 30.1 38.2 38.3 38.4 38.5 40 43.1 49 53 54 55 56 57 58 59 61 80 90 91 91.1 92 92.1 93 94'.split(' ')),
};
const PROVES: Partial<Record<PortCtl, string>> = { linuxcnc: 'L-', grbl: 'G-' };

const MANY_M = '한 블록에 여럿';
export const M: Record<string, Cells> = {
  0: ALL, 2: ALL, 3: ALL, 4: ALL, 5: ALL, 8: ALL, 9: ALL, 30: ALL,
  1: ['d스위치를 켜면 멈춤', 'd스위치를 켜면 멈춤', 'd스위치를 켜면 멈춤', 'd스위치를 켜면 멈춤', 'd멈추지 않고 지나감', 'd스위치를 켜면 멈춤'],
  6: ['d공구를 바꿈', 'd공구를 바꿈', 'd공구를 바꿈', 'd공구를 바꿈', 'G-', 'd공구를 바꿈'],
  7: ['d안개 절삭유', undefined, 'd안개 절삭유', 'd안개 절삭유', 'G안개 절삭유', 'd안개 절삭유'],
  17: [undefined, undefined, 'd-M99', 'd-M99', 'G-', 'S부프로그램의 끝'],
  19: ['d주축을 정한 각에 세움', 'd주축을 정한 각에 세움', 'd주축을 정한 각에 세움', undefined, 'G-', 'd주축을 정한 각에 세움'],
  29: ['d강성 탭을 켬', 'd기계에 단 장치를 움직임(M21 ~ M29)', 'd-G33.1', undefined, 'G-', 'd-CYCLE84'],
  97: [undefined, 'q같은 파일의 N 번호를 부름', 'd-', 'd-', 'G-', 'd-'],
  99: ['d부프로그램의 끝', 'd부프로그램의 끝', 'L부프로그램의 끝', 'd부프로그램의 끝', 'G-', 'S-M17 · RET'],
};

/** 한 줄의 낱말 */
export interface Line {
  /** 주석을 뺀 글(대문자) */
  text: string;
  g: string[];
  m: string[];
  /** 글자마다 [값(식이면 NaN), 소수점이 있는가, 적힌 글] — 처음 것 */
  w: Map<string, [number, boolean, string]>;
  /** 읽지 못한 글이 남음 */
  odd: boolean;
  /** 622차: 같은 낱말을 두 번 적음(G · M 말고) */
  again?: boolean;
}
export interface State {
  from: PortCtl;
  to: PortCtl;
  set: PortSet;
  coarse: boolean;
  tool: number;
  /** 켜 둔 고정 사이클(없으면 '') */
  cycle: string;
  arc: boolean;
  /** 625차: 켜 둔 축 거울(X 1 · Y 2)과 좌표 회전 */
  flip: number;
  turn: boolean;
  /** O 번호 → 줄 */
  subs: Map<number, number>;
  line: number;
}
export interface Rule {
  code: string;
  on(l: Line, s: State): boolean;
  as: Cells | ((s: State, l: Line) => Cells);
}
export const val = (l: Line, c: string): number => l.w.get(c)?.[0] ?? NaN;
export const int = (l: Line, c: string): boolean => {
  const v = l.w.get(c);
  return !!v && !v[1] && Number.isFinite(v[0]) && v[0] !== 0;
};
export const PLAIN = '적힌 그대로';
export const TINY = '최소 입력 단위(0.001 mm · 0.0001 inch)';
export const SEC = '초';
export const MS = '소수점이 없으면 1/1000초';
export const size = (v: boolean | null, p: string): Cell => (v === null ? undefined : `${p}${v ? TINY : PLAIN}`);
/** 연 쪽이면 문서를 읽은 설정, 받는 쪽이면 넣은 설정 */
const coarseAs = (s: State): Cells => PORT_CTLS.map((k) => (k !== 'fanuc' && k !== 'haas' ? `d${PLAIN}` : size(k === s.from ? s.coarse : s.set.coarse, k === 'haas' ? 'H' : 'd')));
/** 제 낱말이 없는 G. 다른 G(G10 · G54.1 · G68.2 · Haas G70 …)가 있는 블록의 L · P · I J K는 켜 둔 고정 사이클의 것이 아니다 */
const BARE = new Set('17 18 19 20 21 40 54 55 56 57 58 73 74 76 77 81 82 83 84 85 86 87 88 89 90 91 94 95 98 99'.split(' '));
/** 켜 둔 고정 사이클이 구멍을 내는 블록 */
const holes = (l: Line, s: State): boolean => !!s.cycle && l.g.every((g) => BARE.has(g)) && !l.m.some((m) => m === '97' || m === '98' || m === '198');
const pecks = (s: State): boolean => s.cycle === '73' || s.cycle === '83';
const L10 = (n: string): Rule['on'] => (l) => l.g.includes('10') && (n ? val(l, 'L') === Number(n) : !l.w.has('L'));
const NO_CALL: Cells = [undefined, undefined, undefined, undefined, 'G-', 'S-'];
const calls = (a: string, b: string, c: string): Cells => [a, b, c, c.replace('L', 'd'), 'G-', NO_CALL[5]];
const [FRONT, WHOLE] = ['q앞자리는 되풀이, 끝 네 자리가 프로그램 번호', 'LP 전체가 프로그램 번호'];
const LONG_CALL = calls(FRONT, 'qP 전체가 프로그램 번호', WHOLE);
export const SIE_WORD = /[A-Z]{2,}[A-Z0-9_]*|\$[A-Z]|[A-Z]\d*\s*=/;
/** 매크로의 갈라지기와 되풀이가 시작하는 데 */
const FLOW = /(?:IF\s*\[|WHILE\s*\[|GOTO\s*[\d#[]|DO\s*\d|END\s*\d|THEN\b).*/;
/** 매크로를 부르는 블록의 낱말은 인수다 */
export const args = (l: Line): boolean => l.g.some((g) => g === '65' || g === '66' || g === '66.1');
/** 바닥에서 쉬는 시간인 P(G4와 고정 사이클) */
const pause = (l: Line, s: State): boolean => l.w.has('P') && (l.g.includes('4') || holes(l, s));
/** 받는 기계에 물을 것과 그 줄 */
const ASKED: Record<MillAsk, Rule['on']> = {
  // 고정 사이클의 K는 되풀이 횟수다(쪼기의 I J K는 길이)
  coarse: (l, s) => !args(l) && (['X', 'Y', 'Z', 'I', 'J', 'A', 'B', 'C', 'U', 'V', 'W'].some((c) => int(l, c)) || (int(l, 'K') && !(holes(l, s) && !(pecks(s) && (l.w.has('I') || l.w.has('J'))))) || (int(l, 'R') && !l.g.includes('10'))),
  feed: (l) => int(l, 'F') && !l.g.includes('4') && !args(l),
  milli: (l, s) => pause(l, s) && val(l, 'P') !== 0,
};

export const RULES: readonly Rule[] = [
  { code: 'X100', on: ASKED.coarse, as: coarseAs },
  { code: 'F100', on: ASKED.feed, as: (s) => PORT_CTLS.map((k) => (k === 'haas' ? size(k === s.from ? false : s.set.feed, 'H') : `d${PLAIN}`)) },
  { code: 'G83 Q3000', on: (l, s) => pecks(s) && int(l, 'Q') && !args(l), as: [`F${TINY}`, `d${TINY}`, `L${PLAIN}`, `d${PLAIN}`, 'G-', 'S-CYCLE83'] },
  { code: 'G4 P1000', on: (l, s) => pause(l, s) && int(l, 'P'), as: (s) => [`F${MS}`, `d${MS}`, `L${SEC}`, s.to === 'mach3' && s.set.milli !== null ? `d${s.set.milli ? MS : SEC}` : undefined, `d${SEC}`, 'S-G4 F'] },
  { code: 'G4 P1.', on: (l, s) => pause(l, s) && !!l.w.get('P')![1] && val(l, 'P') !== 0, as: (s) => [undefined, `d${SEC}`, `L${SEC}`, s.to === 'mach3' && s.set.milli === false ? `d${SEC}` : undefined, `d${SEC}`, 'S-G4 F'] },
  { code: 'G4 X', on: (l) => l.g.includes('4') && (l.w.has('X') || l.w.has('U')), as: [`d${SEC}`, 'd-G4 P', 'L-G4 P', 'd-G4 P', 'd-G4 P', 'S-G4 F'] },
  { code: 'G4 F', on: (l) => l.g.includes('4') && (l.w.has('F') || l.w.has('S')), as: ['d-G4 P', 'd-G4 P', 'L-G4 P', 'd-G4 P', 'd-G4 P', 'S초(S는 회전)'] },
  { code: 'G4', on: (l) => l.g.includes('4') && !['P', 'X', 'U', 'F', 'S'].some((c) => l.w.has(c)), as: [] },
  // 축 없이 적은 G28: Haas와 LinuxCNC와 Grbl은 모든 축을 보낸다. Fanuc은 축을 적은 것만이라 어떻게 되는지 글로 확인하지 못했다
  { code: 'G28 · G30', on: (l) => (l.g.includes('28') || l.g.includes('30')) && !args(l) && !['X', 'Y', 'Z', 'U', 'V', 'W', 'A', 'B', 'C'].some((c) => l.w.has(c)), as: [undefined, 'd축을 적지 않으면 모든 축이 감', 'L축을 적지 않으면 모든 축이 감', undefined, 'd축을 적지 않으면 모든 축이 감', 'd축을 적지 않으면 모든 축이 감'] },
  { code: 'G81 K', on: (l, s) => holes(l, s) && !pecks(s) && l.w.has('K'), as: ['d되풀이 횟수', 'd-L', 'L-L', 'd-L', 'G-', 'S-HOLES1'] },
  { code: 'G83 K', on: (l, s) => holes(l, s) && pecks(s) && l.w.has('K') && !l.w.has('I') && !l.w.has('J'), as: ['d되풀이 횟수', 'd쪼는 깊이의 최소', 'L-L', 'd-L', 'G-', 'S-CYCLE83'] },
  { code: 'G83 I J K', on: (l, s) => holes(l, s) && pecks(s) && (l.w.has('I') || l.w.has('J')), as: ['d-', 'd처음 깊이 · 줄이는 양 · 최소', 'L-', 'd-', 'G-', 'S-CYCLE83'] },
  { code: 'G81 L', on: (l, s) => holes(l, s) && l.w.has('L'), as: [undefined, 'q되풀이 횟수', 'L되풀이 횟수', 'd되풀이 횟수', 'G-', 'S-HOLES1'] },
  { code: 'G10 L2', on: L10('2'), as: ['d작업 원점을 적음', 'd작업 원점을 적음', 'L작업 원점을 적음', 'M작업 원점을 적음', 'G작업 원점을 적음', 'S-$P_UIFR'] },
  { code: 'G10 L20', on: L10('20'), as: ['F더한 작업 좌표계의 원점을 적음', 'q더한 작업 좌표계의 원점을 적음', 'L지금 자리가 적은 좌표가 되게 원점을 정함', 'd지금 자리가 적은 좌표가 되게 원점을 정함', 'd지금 자리가 적은 좌표가 되게 원점을 정함', 'S-$P_UIFR'] },
  { code: 'G10 L10', on: L10('10'), as: ['d공구 길이 보정 값을 적음', 'd공구 길이 보정 값을 적음', 'L지금 자리가 적은 좌표가 되게 공구 길이를 정함', undefined, 'G-', 'S-$TC_DP3'] },
  { code: 'G10 L11', on: L10('11'), as: ['d공구 길이의 마모 값을 적음', 'd공구 길이의 마모 값을 적음', 'L지금 자리가 적은 좌표가 되게 공구 길이를 정함', undefined, 'G-', 'S-$TC_DP12'] },
  { code: 'G10 L12', on: L10('12'), as: ['d반경 보정 값을 적음', 'd반경 보정 값을 적음', 'L-G10 L1 R', undefined, 'G-', 'S-$TC_DP6'] },
  { code: 'G10 L13', on: L10('13'), as: ['d반경 보정의 마모 값을 적음', 'd반경 보정의 마모 값을 적음', 'L-G10 L1 R', undefined, 'G-', 'S-$TC_DP15'] },
  { code: 'G10 L1', on: L10('1'), as: [undefined, undefined, 'L공구 표를 적음', 'M공구 표를 적음', 'G-', 'S-$TC_DP3'] },
  { code: 'G10', on: (l) => l.g.includes('10') && ![1, 2, 10, 11, 12, 13, 20].includes(val(l, 'L')), as: [undefined, undefined, undefined, undefined, 'G-', 'S-'] },
  { code: 'G43 H', on: (l, s) => l.g.includes('43') && l.w.has('H') && (s.tool < 0 || val(l, 'H') === s.tool || val(l, 'H') === 0), as: ['d길이 보정을 켬', 'd길이 보정을 켬', 'L길이 보정을 켬', 'M길이 보정을 켬', 'G-G43.1', 'S-D1'] },
  { code: 'G43 H ≠ T', on: (l, s) => l.g.includes('43') && l.w.has('H') && s.tool >= 0 && val(l, 'H') !== s.tool && val(l, 'H') !== 0, as: ['d보정 번호 H의 길이', 'd보정 번호 H의 길이', 'L공구 H의 길이', 'd공구 H의 길이', 'G-G43.1', 'S-D1'] },
  { code: 'G43', on: (l) => l.g.includes('43') && !l.w.has('H'), as: [undefined, undefined, 'L쥔 공구의 길이', undefined, 'G-G43.1', 'S-D1'] },
  { code: 'G41 · G42 D', on: (l, s) => comp(l) && l.w.has('D') && (s.tool < 0 || val(l, 'D') === s.tool || val(l, 'D') === 0), as: ['d반경 보정을 켬', 'd반경 보정을 켬', 'L반경 보정을 켬', 'd반경 보정을 켬', 'G-', 'SD는 쥔 공구의 날 번호'] },
  { code: 'G41 · G42 D ≠ T', on: (l, s) => comp(l) && l.w.has('D') && s.tool >= 0 && val(l, 'D') !== s.tool && val(l, 'D') !== 0, as: ['d보정 번호 D의 값', 'd보정 번호 D의 값', 'L공구 D의 지름', 'd공구 D의 지름', 'G-', 'SD는 쥔 공구의 날 번호'] },
  { code: 'G41 · G42', on: (l) => comp(l) && !l.w.has('D'), as: ['d앞에 적은 D의 값', 'd앞에 적은 D의 값', 'L쥔 공구의 지름', undefined, 'G-', 'S쥔 날의 반지름'] },
  { code: 'M98 P31001', on: (l) => l.m.includes('98') && val(l, 'P') > 9999 && !l.w.has('L'), as: (s) => (s.set.front ? calls(FRONT, FRONT, WHOLE) : LONG_CALL) },
  { code: 'M98 L', on: (l) => l.m.includes('98') && l.w.has('L'), as: [undefined, 'd부프로그램을 L번 부름', 'L부프로그램을 L번 부름', 'd부프로그램을 L번 부름', 'G-', 'S-'] },
  { code: 'M98', on: (l) => l.m.includes('98') && !(val(l, 'P') > 9999) && !l.w.has('L'), as: calls('d부프로그램을 부름', 'd부프로그램을 부름', 'L부프로그램을 부름') },
  { code: 'M98 ↑ O', on: (l, s) => l.m.includes('98') && (s.subs.get(val(l, 'P')) ?? Infinity) < s.line, as: ['d부르는 줄의 앞에 있어도 됨', 'd부르는 줄의 앞에 있어도 됨', 'L부르는 줄보다 뒤에 있어야 함', undefined, 'G-', 'S-'] },
  { code: '#100', on: (l) => /#\s*[\d[#]|\[/.test(l.text), as: ['d변수와 식', 'd변수와 식', 'L변수와 식', 'd변수와 식', 'G-', 'S-R1'] },
  { code: '#1000 ~', on: (l) => /#\s*[1-9]\d{3,}/.test(l.text), as: [undefined, undefined, undefined, undefined, 'G-', 'S-$'] },
  { code: '#<name>', on: (l) => /#\s*</.test(l.text), as: ['d-', 'd-', 'L이름을 붙인 변수', 'd-', 'G-', 'S-DEF'] },
  { code: 'IF · WHILE · GOTO', on: (l, s) => s.from !== 'siemens' && !owords(l) && FLOW.test(l.text), as: ['d갈라지기와 되풀이', 'd갈라지기와 되풀이', 'd-O … IF · WHILE', 'd-', 'G-', 'S-IF … GOTOF'] },
  { code: 'O … SUB · CALL', on: (l) => owords(l), as: ['d-M98', 'd-M98', 'LO 줄의 부프로그램 · 갈라지기 · 되풀이', 'd-M98', 'G-', 'S-'] },
  { code: 'O1000', on: (l, s) => s.from !== 'siemens' && !owords(l) && l.w.has('O'), as: ['d프로그램 번호', 'd프로그램 번호', 'L프로그램 번호', 'd프로그램 번호', 'G-', 'S-'] },
  // Grbl에는 축이 셋뿐이고, 블록 건너뛰기와 선택 정지의 스위치가 없다
  { code: 'A · B · C', on: (l) => !l.g.some((g) => ROUND.has(g)) && (l.w.has('A') || l.w.has('B') || (l.w.has('C') && !/,\s*C/.test(l.text))), as: ['d회전축', 'd회전축', 'd회전축', 'd회전축', 'G-', 'd회전축'] },
  { code: '/N10', on: (l) => /^\s*(?:N\s*\d+\s*)?\//.test(l.text), as: ['d스위치를 켜면 건너뜀', 'd스위치를 켜면 건너뜀', 'd스위치를 켜면 건너뜀', 'd스위치를 켜면 건너뜀', 'd건너뛰지 않고 늘 실행함', 'd스위치를 켜면 건너뜀'] },
  { code: ',R · ,C', on: (l) => /,\s*[RC]/.test(l.text), as: ['d귀를 둥글리거나 자름', 'd귀를 둥글리거나 자름', 'L-', 'd-', 'G-', 'S-RND · CHF'] },
  // 625차: 한 축만 거울인 채로 좌표를 돌리면 도는 쪽이 반대인 컨트롤러가 있다(어느 것이 그런지는 설명서로 확인하지 못함)
  { code: 'G51.1 + G68', on: (l, s) => s.turn && (s.flip === 1 || s.flip === 2) && ['68', '51.1', '101', '50.1', '100'].some((g) => l.g.includes(g)), as: ['q한 축만 거울이면 도는 방향이 반대', undefined, 'L-', undefined, 'G-', 'S-MIRROR · ROT'] },
  { code: 'G2 · G3 R', on: (l, s) => s.arc && !s.cycle && l.w.has('R') && !l.g.includes('10'), as: ['d원호의 반지름', 'd원호의 반지름', 'L원호의 반지름', 'd원호의 반지름', 'd원호의 반지름', 'S-CR='] },
  { code: 'M3 M8', on: (l) => l.m.length > 1, as: (s) => PORT_CTLS.map((k) => (k !== s.to ? `d${MANY_M}` : k === 'haas' ? 'd한 블록에 하나만' : k === 'fanuc' ? 'd설정에 따라 한 블록에 하나나 셋까지' : `d${MANY_M}`)) },
  // 622차: 같은 무리의 코드나 같은 낱말이 한 블록에 둘: Fanuc은 뒤의 것을 따르고, LinuxCNC와 Grbl은 오류로 멈춘다
  { code: 'G0 G1', on: (l) => twice(l.g), as: ['d뒤의 것을 따름', undefined, 'L-', undefined, 'G-', undefined] },
  { code: 'X1. X2.', on: (l) => !!l.again && !args(l), as: ['d뒤의 것을 따름', undefined, 'L-', undefined, 'G-', undefined] },
  // Grbl은 빈칸과 주석을 뺀 글이 버퍼(80자)를 넘으면 그 줄을 실행하지 않는다
  { code: '80', on: (l, s) => (s.from === 'grbl' || s.to === 'grbl') && l.text.replace(/\s/g, '').length > 79, as: (s) => PORT_CTLS.map((k) => (k === 'grbl' ? 'd빈칸을 빼고 79자가 넘으면 오류로 멈춤' : k === s.from || k === s.to ? 'd긴 줄도 읽음' : undefined)) },
  { code: 'O12345', on: (l, s) => s.from !== 'siemens' && !owords(l) && val(l, 'O') > 9999, as: ['d네 자리까지(여덟 자리는 설정)', 'd다섯 자리까지', 'L자리의 한도가 없음', undefined, 'G-', 'S-'] },
  { code: '@ · ^', on: (l) => /[@^]\s*[-\d.[#]/.test(l.text), as: ['d-', 'd-', 'd극좌표', 'd-', 'G-', 'd-AP= RP='] },
  { code: '$', on: (l, s) => s.from !== 'siemens' && /^\s*\$/.test(l.text), as: ['d-', 'd-', undefined, 'd-', 'd설정하는 명령', 'd-'] },
  { code: 'G59 P', on: (l, s) => (s.from === 'mach3' || s.to === 'mach3') && l.g.includes('59') && l.w.has('P'), as: ['d-G54.1 P', 'd-G154 P', 'L-G59.1 ~ G59.3', `d${WCS_MORE}`, 'G-', 'S-G505 ~ G599'] },
  { code: 'L100', on: (l, s) => s.from === 'siemens' && l.w.has('L'), as: ['d-M98 P', 'd-M98 P', 'L-M98 P', 'd-M98 P', 'G-', 'S부프로그램을 부름'] },
  { code: 'CYCLE · TRANS · R1=', on: (l, s) => s.from === 'siemens' && SIE_WORD.test(l.text), as: SIE('Sinumerik의 낱말') },
  { code: 'D1', on: (l, s) => s.from === 'siemens' && l.w.has('D') && !comp(l), as: ['d-G43 H', 'd-G43 H', 'L-G43', 'd-G43 H', 'G-G43.1', 'S쥔 공구의 날(길이와 반지름)을 켬'] },
];
/** 한 블록에 하나만 적을 수 있는 무리들: 이동, 평면, 절대 · 증분, 이송 방식, 단위, 반경 보정, 길이 보정, 좌표계 */
const GROUPS = ['0 1 2 3 33 38.2 38.3 38.4 38.5 73 76 80 81 82 83 84 85 86 87 88 89', '17 18 19', '90 91', '93 94 95', '20 21', '40 41 42', '43 49', '54 55 56 57 58 59'].map((t) => new Set(t.split(' ')));
const twice = (g: readonly string[]): boolean => g.length > 1 && GROUPS.some((s) => new Set(g.filter((x) => s.has(x))).size > 1);
/** A · B · C가 축이 아니라 인수인 코드: 매크로 부르기, 좌표 회전, 5축 평면 */
const ROUND = new Set(['65', '66', '66.1', '68', '68.2']);
const axesOf = (l: Line): number => (l.w.has('X') ? 1 : 0) | (l.w.has('Y') ? 2 : 0);
const comp = (l: Line): boolean => l.g.includes('41') || l.g.includes('42');
export const owords = (l: Line): boolean => /^\s*(?:N\d+\s*)?O\s*(?:\d+|<[^>]*>|\[[^\]]*\])\s*(?:SUB|ENDSUB|CALL|RETURN|IF|ELSEIF|ELSE|ENDIF|WHILE|ENDWHILE|DO|REPEAT|ENDREPEAT|BREAK|CONTINUE)\b/.test(l.text);
export const PAREN: Cells = ['d주석', 'd주석', 'L주석', 'd주석', 'd주석', 'S-;'];
/** 홀로 선 %: Grbl은 글자로 시작하지 않는 줄을 받지 않는다(보내는 프로그램이 빼 주기도 한다). Sinumerik은 같다고 보아 말하지 않는다 */
export const ENDS: Cells = ['d프로그램의 처음과 끝', 'd프로그램의 처음과 끝', 'd프로그램의 처음과 끝', 'd프로그램의 처음과 끝', 'd-', 'd프로그램의 처음과 끝'];
export const SEMI: Cells = ['d블록의 끝(뒤의 글도 읽음)', 'd블록의 끝(뒤의 글도 읽음)', 'L주석', undefined, 'd주석', 'S주석'];

/** 달라지거나 모르는 코드 하나 */
export interface PortRow {
  /** 화면에 적는 코드 */
  code: string;
  from: Cell;
  to: Cell;
  /** other = 받지만 다르게 읽음(말없이 다르게 움직인다), none = 받지 않음, maybe = 어느 쪽인지 모름 */
  kind: 'other' | 'none' | 'maybe';
  /** 줄(0부터, 오름차순) */
  lines: number[];
  /** 622차: 받는 기계의 이 설정을 고르면 정해진다(선반) */
  ask?: PortAsk;
}
export interface PortResult {
  /** 말없이 달라지는 것, 받지 않는 것, 모르는 것의 차례. 그 안에서는 처음 나온 차례 */
  rows: PortRow[];
  /** 받는 기계에 물어야 하는 것(그런 줄이 있을 때만) */
  asks: PortAsk[];
  /** 단위 코드가 없음, 회전축 낱말이 있음, 쪼기나 급속처럼 설정으로 달라지는 것이 있음 */
  unitless: boolean;
  rotary: boolean;
  peck: boolean;
}

/** 주석을 뺀 글과, 뺀 주석의 갈래(1 괄호, 2 쌍반점 뒤) */
export function strip(raw: string, sie: boolean): [string, number] {
  let out = '';
  let kind = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (c === '"' && sie) {
      // 따옴표 안의 글은 이름이나 글이다
      const e = raw.indexOf('"', i + 1);
      i = e < 0 ? raw.length : e;
      out += '""';
    } else if (c === ';') {
      if (raw.slice(i + 1).trim()) kind |= 2;
      break;
    } else if (c === '(' && !sie) {
      kind |= 1;
      let depth = 1;
      while (++i < raw.length && (depth += raw[i] === '(' ? 1 : raw[i] === ')' ? -1 : 0));
    } else out += c;
  }
  return [out.toUpperCase(), kind];
}

const WORD = /([A-Z])\s*(?:([-+]?\s*(?:\d+\.?\d*|\.\d+))|([-+]?\s*(?:#|\[)[^A-Z]*(?:[A-Z]+\s*\[[^A-Z]*)*))/g;
export function wordsOf(text: string, sie: boolean): Line {
  const l: Line = { text, g: [], m: [], w: new Map(), odd: false };
  // Sinumerik: 이름과 「글자 = 값」은 낱말로 세지 않는다(RULES의 SIE_WORD가 본다). X=10 같은 축은 그대로 값이다
  const plain = sie
    ? text
        .replace(/\b[A-Z]\s*=\s*(?![-+.\d\s])[^\s(]*(?:\([^)]*\))?|\b[A-Z]\d+\s*=\s*\S*/g, ' ')
        .replace(/[A-Z]{2,}[A-Z0-9_]*:?(?:\s*=\s*\S*|\s*\([^)]*\))?|\$\S*/g, ' ')
        .replace(/([A-Z])\s*=\s*(?=[-+.\d])/g, '$1')
    : owords({ text } as Line)
      ? ''
      : text.replace(/#\s*<[^>]*>/g, '#0').replace(/#\s*(?:\d+|\[[^\]]*\]|#\d+)\s*=.*/, ' ').replace(FLOW, ' ');
  let end = 0;
  WORD.lastIndex = 0;
  for (let w = WORD.exec(plain); w; w = WORD.exec(plain)) {
    if (/[^\s,/%]/.test(plain.slice(end, w.index))) l.odd = true;
    end = WORD.lastIndex;
    const num = w[2]?.replace(/\s/g, '');
    const v = num === undefined ? NaN : Number(num);
    if (w[1] === 'G' || w[1] === 'M') {
      if (Number.isNaN(v)) l.odd = true;
      else (w[1] === 'G' ? l.g : l.m).push(String(v));
    } else if (l.w.has(w[1]!)) l.again = true;
    else l.w.set(w[1]!, [v, !!num?.includes('.') || num === undefined, num ?? '']);
  }
  if (/[^\s,/%]/.test(plain.slice(end)) && !/^\s*[%$]/.test(plain)) l.odd = true;
  return l;
}

export const mean = (c: Cell): string => (c === undefined ? '?' : c[1] === '-' ? '-' : c.slice(1));
/** 두 칸이 달라지는가 */
export function judge(a: Cell, b: Cell): PortRow['kind'] | null {
  const [x, y] = [mean(a), mean(b)];
  if (y === '-') return x === '-' ? null : 'none';
  if (x === '?' || y === '?') return 'maybe';
  return x === y ? null : 'other';
}

/** 프로그램을 훑는다. line(i) = i번째 줄의 글, coarse = 연 문서를 소수점 없는 좌표를 최소 단위로 읽고 있는가 */
export function* portCheck(count: number, line: (i: number) => string, from: PortCtl, to: PortCtl, set: PortSet, coarse: boolean): Generator<void, PortResult> {
  const sie = from === 'siemens';
  const s: State = { from, to, set, coarse, tool: -1, cycle: '', arc: false, flip: 0, turn: false, subs: new Map(), line: 0 };
  const rows = new Map<string, PortRow>();
  const asks = new Set<PortAsk>();
  const put = (code: string, cells: Cells, i: number): void => {
    const [a, b] = [at(cells, from), at(cells, to)];
    const kind = judge(a, b);
    if (!kind) return;
    // 줄마다 뜻이 갈리는 코드도 있으므로(같은 이름의 규칙은 하나지만) 뜻까지를 열쇠로
    const key = `${code}|${a}|${b}`;
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { code, from: a, to: b, kind, lines: [] }));
    if (r.lines[r.lines.length - 1] !== i) r.lines.push(i);
  };
  for (let i = 0; i < count; i++) {
    if (!(i % 4096)) yield;
    const m = /^\s*(?:N\d+\s*)?[O:]\s*(\d+)/i.exec(line(i));
    if (m && !s.subs.has(Number(m[1]))) s.subs.set(Number(m[1]), i);
  }
  let units = false;
  let rotary = false;
  let peck = false;
  for (let i = 0; i < count; i++) {
    if (!(i % 1024)) yield;
    const raw = line(i);
    const [text, kind] = strip(raw, sie);
    if (kind & 1) put('( )', PAREN, i);
    if (kind & 2) put(';', SEMI, i);
    if (/^\s*%\s*$/.test(text)) put('%', ENDS, i);
    if (!text.trim() || /^\s*%/.test(text)) continue;
    const l = wordsOf(text.replace(/^(\s*\/?\s*):/, '$1O'), sie);
    s.line = i;
    const tool = l.w.get('T');
    if (tool) s.tool = tool[0];
    for (const g of l.g) {
      if (/^(?:73|74|76|77|8[1-9])$/.test(g)) [s.cycle, s.arc] = [g, false];
      else if (g === '80' || g === '0' || g === '1' || g === '2' || g === '3') [s.cycle, s.arc] = ['', g === '2' || g === '3'];
      if (g === '68' || g === '69') s.turn = g === '68';
      else if (g === '51.1' || g === '101') s.flip |= axesOf(l);
      else if (g === '50.1' || g === '100') s.flip &= axesOf(l) ? ~axesOf(l) : g === '100' ? 3 : 0;
      if (g === '20' || g === '21' || g === '70' || g === '71' || g === '700' || g === '710') units = true;
      // 뜻이 낱말에 달린 것은 RULES가 본다
      if (g === '4' || g === '10' || g === '43' || g === '41' || g === '42') continue;
      const known = G[g];
      const cells = known ?? PORT_CTLS.map((k) => (LISTED[k] && !LISTED[k]!.has(g) ? PROVES[k] : undefined));
      put(`G${g}`, cells, i);
    }
    for (const c of l.m) if (c !== '98') put(`M${c}`, M[c] ?? [undefined, undefined, undefined, undefined, 'G-', undefined], i);
    for (const r of RULES) if (r.on(l, s)) put(r.code, typeof r.as === 'function' ? r.as(s, l) : r.as, i);
    if (l.odd) put('?', [], i);
    rotary ||= l.w.has('A') || l.w.has('B') || l.w.has('C');
    peck ||= pecks(s);
    // 받는 기계에 물을 것
    for (const k of PORT_ASKS[to] ?? []) if (ASKED[k](l, s)) asks.add(k);
  }
  const rank = { other: 0, none: 1, maybe: 2 };
  return {
    rows: [...rows.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.lines[0]! - b.lines[0]!),
    asks: (PORT_ASKS[to] ?? []).filter((k) => asks.has(k)),
    unitless: !units,
    rotary,
    peck,
  };
}

/** 칸 → [근거, 뜻, 대신 쓰는 것(없는 코드일 때)]. 모르면 null */
export function readCell(c: Cell): { proof: string; mean: string; instead: string } | null {
  if (c === undefined) return null;
  const none = c[1] === '-';
  return { proof: PROOFS[c[0]!]!, mean: none ? '' : c.slice(1), instead: none ? c.slice(2) : '' };
}
/** 표에 적은 모든 뜻(사전을 보는 시험이 쓴다) */
export const portMeanings = (): string[] => {
  const fixed = [...Object.values(G), ...Object.values(M), PAREN, SEMI, ENDS, LONG_CALL, ...RULES.flatMap((r) => (typeof r.as === 'function' ? [] : [r.as]))].flat();
  return [...new Set([...fixed.flatMap((c) => (c && c[1] !== '-' && c !== 'd=' ? [c.slice(1)] : [])), PLAIN, TINY, SEC, MS, '빈칸을 빼고 79자가 넘으면 오류로 멈춤', '긴 줄도 읽음'])];
};
