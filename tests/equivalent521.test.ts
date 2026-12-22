/**
 * 521차: 뜻이 같은 프로그램은 같은 공구 경로여야 한다.
 * ① 같은 글을 다르게 적은 꼴 — 씨앗 프로그램(nc-seeds.ts와 아래 셋)마다 컨트롤러가 같은 것으로 읽는 변형을 만들어 해석 결과 전부(이동 수·종류·좌표·이송·주축·공구·시간·
 *    모달·원호·구멍·경고와 그 줄)를 견준다.
 * ② 같은 길을 다른 명령으로 적은 꼴 — 절대·증분, 원호 I·J와 R, 인치·밀리, 부르기와 펼치기, 사이클 모달, 원점 이동·회전·대칭, 방언 넷의 같은 길.
 * ③ 그 틀로 찾아 고친 해석 셋.
 *
 * 뜻이 달라져 뺀 변형과 까닭:
 * - 소수점 떼기(X10. → X10): 소수점 없는 수는 최소 입력 단위(Fanuc — X10000 = 10 mm)라 값이 달라짐. 휴지 P·쪼기 Q도 같음
 * - 선반 T의 앞자리 0(T0101 → T101): 앞 두 자리가 공구, 뒤 두 자리가 보정 번호
 * - 낱말 차례: G65·G66(인수)·G10과 P·Q·L이 든 블록은 뺌. Heidenhain 평문은 낱말 차례가 정해진 글
 * - Sinumerik에서 식·이름이 든 줄의 빈칸 빼기: 이름과 다음 낱말이 붙어 다른 이름이 됨
 * - Heidenhain 이어 쓰기(`~`) 뒤의 빈 줄·주석 줄: 이어지는 것은 바로 다음 줄
 * - MPR 값 속 빈칸(따옴표 안은 글 그대로)
 *
 * 522차: ①에 Heidenhain의 건너뛰기 표시(번호 앞·뒤)·소문자와 스위치 번호 붙은 `/1`, ②에 보정·작업 좌표계·매크로·극좌표·나선·모서리 묶음 스물하나를 더하고, ④에 그 틀로 고친 것 —
 * 블록 머리(`/1 N99`·Heidenhain `/`·`n99999 %이름`), TOOL CALL F, 인치 Heidenhain의 F(1/10 inch/min), Fanuc·Haas 모서리 낱말 `,C`·`,R`(선반 R·C·I·K), Heidenhain 식 함수.
 * 아직 어긋나 뺀 것은 README 남은 일 522차 줄
 *
 * 523차: ②에 고르지 않은 작업 좌표계(전원을 켠 그대로의 G54)·Sinumerik 극 둘레 원호, ⑤에 같은 길의 가공 시간(이송 단위·역시간·FU·M136·휴지·나사·탭·주속 일정·급속 설정)과
 * 예상 시간 = 재생 시계 = 공구마다의 합, ⑥에 그 틀로 고친 것
 *
 * 524차: ⑤에 주속 일정의 최고 회전수(Fanuc G50 S·Sinumerik LIMS=·LinuxCNC G96 D), ⑦에 그 틀로 고친 것 — Sinumerik 선반(DIAMON·LIMS= 판별, LIMS=, G96의 회전당 이송),
 * 이동 가운데서 최고 회전수에 닿는 G96 이동의 시간, LinuxCNC 선반 모드의 G33.1
 *
 * 525차: ⑤에 G96·G97·G50·G18 없는 선반 프로그램(G99·T0101만)과 보링·리밍이 나오는 이송·G33.1 I의 같은 꼴, ⑧에 그 틀로 고친 것 — G98·G99로 선반 판별,
 * Sinumerik CYCLE85의 FFR·RFF와 Heidenhain 201의 Q208, LinuxCNC G33.1의 나올 때 회전수 배수 I
 *
 * 526차: ②에 Heidenhain CTP = CT·DIN/ISO G16 = G06, ⑤에 보링 202(Q214 = 0) = 리밍 201, ⑨에 그 틀로 고친 것 — Heidenhain 202 보링의 Q208·Q214, CTP·G16
 *
 * 527차: ②에 Sinumerik REPEAT 표지 하나·ENDLABEL = 끝 표지, ⑤에 Heidenhain 휴지 사이클 9 = DIN/ISO G04와 LIMS=·DIAMON 없는 G96 선반, ⑩에 그 틀로 고친 것 —
 * Heidenhain 사이클 9, Sinumerik REPEAT 표지 하나의 구간, G96 선반 판별과 밀링 모드 G96 알림
 *
 * 528차: ②에 Sinumerik 부르기 L0001·이름(인수) P = 펼치기, ⑤에 G961·G962 = G96과 G971 = G97, ⑪에 그 틀로 고친 것 — L 부르기의 앞자리 0,
 * 인수를 넘기는 부르기의 되풀이 P, G961·G962 선반 판별과 G962·G971
 *
 * 529차: ②에 Fanuc 모달 매크로 G66 = 자리마다 G65 = 펼치기, ⑤에 Sinumerik G972·G973 = G97, ⑫에 그 틀로 고친 것 — G66·G67, G972·G973
 *
 * 530차: ②에 Okuma CALL O… Q… = M98 P… L… = 펼치기, M198 = M98, G66.1 = 블록마다 G65 = 펼치기, ⑬에 그 틀로 고친 것 — Okuma CALL·RTS, M198, G66.1
 *
 * 531차: ②에 G66 뒤 고정 사이클 블록 = 구멍마다 G65 = 펼치기, ⑤에 Sinumerik G 무리 15(G97·G973·G952 = G95, G971·G942 = G94), ⑭에 그 틀로 고친 것 —
 * G66 뒤 고정 사이클 블록의 부르기, Sinumerik G97·G973·G942·G952의 이송 방식
 *
 * 532차: ②의 Okuma CALL을 Q = 더 부르는 수(Q2 = 세 번)로 고치고, Okuma 변수(VC·지역 이름·IF [조건] N…·GOTO N이름) = 수 그대로 = Fanuc 매크로,
 * CALL의 인수 = 지역 변수를 더하고, ⑮에 그 틀로 고친 것 — Okuma CALL Q, Okuma 변수·인수·블록 이름, 고정 사이클 되풀이 0(K0·L0)의 자리 옮김
 *
 * 533차: ②에 Okuma MODIN = G66 = 펼치기(Q·인수 = L·인수), Okuma 작업 원점 VZOFX·VZOFY·VZOFZ = G10 L2, Haas G101·G100 = G51.1 X0·G50.1을 더하고,
 * ⑯에 그 틀로 고친 것 — Okuma MODIN·MODOUT, Okuma 작업 원점 시스템 변수, Haas 거울 G101·G100
 *
 * 534차: ②에 Haas G12·G13 원형 포켓 = 풀어 쓴 G1·G2/G3(거울·회전·배율 아래)을 더하고, ⑰에 그 틀로 고친 것 — 좌표 변환 아래 G12·G13의 들어가는 직선·도는 방향·반지름,
 * Haas 한 축 거울 아래 반경 보정 쪽
 *
 * 535차: ②에 Haas G150 G41 D = 두 배로 적은 G150(G51 배율 아래), ⑤의 「예상 시간 = 재생 시계 = 공구마다의 합」에 공구를 부르기 전 휴지를 더하고(말뭉치 1,039개를
 * 옵션 아홉으로 연 것도 견줌 — 이동이 없어 재생 막대가 숨는 것 밖은 어긋남 0), ⑱에 그 틀로 고친 것 — G150 공구 중심 길의 공구 반지름과 배율,
 * Fanuc 계열 G51.1 한 축 거울 아래 반경 보정 쪽, 공구를 부르기 전 휴지의 공구 표 시간
 *
 * 536차: ⑲에 그 틀로 고친 것 — 표지 없는 Sinumerik 꼴(G70·G71·G4 F·L 부르기)의 .MPF·.SPF, Sinumerik 머리 %_N_…_MPF 바로 다음 줄의 G71(Heidenhain DIN 머리로 읽음),
 * 사이클 이름 뒤 빈칸 + 괄호(설명서 예 `LONGHOLE (…)` — 주석으로 떼어 ISO로 읽음), 「공구 없음」 휴지 줄의 자리(다른 공구 색 그대로 — 가드).
 * 말뭉치 1,039개를 이름 넷(a.txt·a.nc·a.mpf·a.SPF) × 옵션 셋으로 고치기 전·후 견줌 — 이름과 상관없이 셋(%_N_MAIN_MPF 머리 글·LONGHOLE·SLOT1 설명서 예),
 * .mpf·.SPF에서 그것과 Siemens 꼴이 든 표지 없는 글 아홉(여덟은 경고만, 하나는 RND=를 읽음) 밖은 같음
 *
 * 537차: ⑳에 그 틀로 고친 것 — Sinumerik 선반의 지름·반지름 지정(DIAMON·DIAMOF·X=DAC·DIC·RAC·RIC(…))으로 적은 같은 길(선반 판별·Siemens 표지),
 * ISO로 읽는 글의 홀로 선 `L10`(알림), 표지 없는 .MPF의 MSG("…")·MSG ("…")·SPOS=(Siemens 꼴)
 *
 * 538차: ㉑에 그 틀로 고친 것 — Sinumerik 주축 위치의 배열 꼴 SPOS[n]=·SPOSA[n]=(= SPOS= — 알림 없음), 다른 확장자의 MSG("…")(Siemens 표지)
 *
 * 539차: ㉒에 그 틀로 고친 것 — 같은 Siemens 낱말·사이클을 두 곳에 쓴 글의 「무시함」·「지원하지 않음」 알림이 난 줄마다(= ISO 「읽을 수 없는 블록」 꼴),
 * 다른 확장자의 SPOS=(Siemens 표지 — 같은 블록의 이동이 빠지지 않음)
 *
 * 542차: ㉓에 그 틀로 고친 것 — 줄 첫 시스템 변수 대입($A_OUT[1]=1 등 — $ + 접두 글자 한둘 + _)이 든 Sinumerik 글(GRBL로 읽힘 → Siemens 표지),
 * 배열 꼴 시스템 변수 대입의 알림(「Siemens 낱말」 → 「시스템 변수 … 대입은 무시함」)
 *
 * 543차: ㉔에 그 틀로 고친 것 — LinuxCNC 주축 고르기 낱말 $n(M3 $0 S1000 — ISO로 읽혀 그 블록이 「읽을 수 없는 블록」 → LinuxCNC 표지·낱말)
 *
 * 544차: ㉕에 그 틀로 고친 것 — 줄 첫 주축 고르기 낱말($0 M3 S1000 — GRBL로 읽혀 그 줄이 말없이 빠짐 → LinuxCNC 표지·낱말)
 *
 * 546차: ㉖에 그 틀로 고친 것 — O 번호 줄·o-코드가 든 글(Fanuc·LinuxCNC로 읽힘)의 줄 첫 시스템 변수 대입($A_OUT[1]=1 — 말없이 건너뜀 → 「시스템 변수 … 대입은 무시함」)
 */
import { describe, expect, it } from 'vitest';
import { checkNcInput, parseForView, parseOptions } from '../src/app/payload';
import type { NcOpenOptions } from '../src/app/protocol';
import { detectNcFormat, ncCompPath, parseNcFile, toolColors, type NcFileKind, type NcProgram } from '../src/index';
import { ncTimeline } from '../src/model';
import { languages, translate } from '../site/i18n.mjs';
import { NC_SEEDS } from './nc-seeds';

const enc = new TextEncoder();
const r = (v: number, q = 1e6): number => Math.round(v * q) / q + 0;
const list = (a: ArrayLike<number>, n: number, q = 1e6): number[] => Array.from({ length: n }, (_, i) => r(a[i]!, q));
/** 앱이 여는 것과 같은 설정(선반은 글로 판별 — payload.ts parseOptions) */
const read = (name: string, text: string | Uint8Array, kind?: NcFileKind) => parseNcFile(name, typeof text === 'string' ? enc.encode(text) : text, { ...(kind ? { kind } : {}), gcode: { lathe: 'auto' } });
const program = (text: string, name = 'a.nc'): NcProgram => {
  const p = read(name, text);
  if ('part' in p) throw new Error('판재 파일');
  return p.program;
};

const SEEDS: { name: string; text: string }[] = [
  ...NC_SEEDS,
  // 선반 표지가 T 네 자리·G71 P Q·U W뿐(G96·G18 없음)
  { name: 'lathe-plain.nc', text: 'O0012\nN10 G50 S2000\nN20 T0101\nN30 G97 S800 M03\nN40 G00 X52.0 Z2.0\nN50 G71 U1.5 R.5\nN60 G71 P70 Q110 U.4 W.1 F0.25\nN70 G00 X20.0\nN80 G01 Z-15.0 F0.1\nN90 X30.0 Z-25.0\nN100 Z-45.0\nN110 X52.0\nN120 G70 P70 Q110\nN130 G00 X100.0 Z100.0\nN140 M30\n' },
  { name: 'din-iso.i', text: '%SEED G71 *\nN10 G30 G17 X+0 Y+0 Z-20 *\nN20 G31 G90 X+100 Y+100 Z+0 *\nN30 G99 T1 L+0 R+5 *\nN40 T1 G17 S3000 *\nN50 G00 G40 G90 Z+50 M3 *\nN60 X+10 Y+10 *\nN70 G01 Z-5 F200 *\nN80 G41 X+20 F500 *\nN90 G03 X+30 Y+20 R+10 *\nN100 G91 G01 X+10 *\nN110 I+0 J+10 *\nN120 G02 X+10 Y+10 *\nN130 G90 G40 G00 Z+50 *\nN140 G83 P01 2 P02 -12 P03 5 P04 0 P05 150 *\nN150 G00 X+60 Y+60 M99 *\nN160 M30 *\nN99999999 %SEED G71 *\n' },
  { name: 'siemens2.mpf', text: 'N10 G17 G90 G70 G40\nN20 T2 D1 M6\nN30 S2000 M3 ; SPINDLE\nN40 G0 X0 Y0 Z2\nN50 G1 Z-0.1 F10\nN60 G2 X1 Y1 CR=1\nN70 G3 X2 Y2 I=AC(1) J=AC(2)\nN80 G91 G1 X0.5 Y=AC(0)\nN90 G90 G0 Z2\nN100 M30\n' },
];

// ───────────────────────── ① 다르게 적은 꼴 ─────────────────────────
type Lang = NcFileKind | 'siemens' | 'linuxcnc';
interface Variant {
  on: (l: Lang) => boolean;
  f: (text: string, l: Lang) => string;
  /** 원래 줄 → 변형의 줄(줄 수가 바뀔 때) */
  line?: (i: number) => number;
}
const WORD = /([A-Za-z])[ \t]*([-+]?(?:\d+\.?\d*|\.\d+))/g;
/** 글자 하나 + 수 낱말만 있는 블록(식·변수·이름·프로그램 번호 없음) */
const plain = (s: string): boolean => /^\s*\/?\s*(?:[A-Za-z][ \t]*[-+]?(?:\d+\.?\d*|\.\d+)\s*)+\*?\s*$/.test(s) && !/^\s*O/i.test(s);
/** 주석·따옴표 글 밖의 코드만 바꾼다(only면 그 줄의 코드가 plain일 때만) */
const inCode =
  (f: (s: string) => string, only: (s: string) => boolean = () => true) =>
  (text: string, l: Lang): string =>
    text
      .split('\n')
      .map((row) => {
        const bits = row.match(l === 'siemens' || l === 'heidenhain' ? /"[^"]*"?|;.*|[^";]+/g : /\([^)]*\)?|;.*|[^(;]+/g) ?? [];
        const code = (s: string): boolean => !/^[";(]/.test(s);
        return only(bits.filter(code).join(' ')) ? bits.map((s) => (code(s) ? f(s) : s)).join('') : row;
      })
      .join('\n');
const words = (f: (a: string, v: string) => string) => inCode((s) => s.replace(WORD, (_, a: string, v: string) => a + f(a.toUpperCase(), v)), plain);
/** 낱말 차례를 바꿔도 되는 블록 */
const free = (s: string): boolean => plain(s) && !/G\s*(?:65|66|10)(?!\d)|[PQL]\s*\d/i.test(s);
const reorder = (f: (gm: string[], rest: string[]) => string[]) =>
  inCode((s) => {
    const w = [...s.matchAll(WORD)].map((m) => m[0]);
    const is = (re: RegExp): string[] => w.filter((x) => re.test(x));
    return `${/^\s*\//.test(s) ? '/' : ''}${[...is(/^N/i), ...f(is(/^[GMT]/i), is(/^[^NGMT]/i))].join(' ')}${/\*\s*$/.test(s) ? ' *' : ''}`;
  }, free);

const any = (): boolean => true;
const nc = (l: Lang): boolean => l === 'gcode' || l === 'linuxcnc' || l === 'siemens';
/** 괄호 주석을 쓰는 방언 */
const paren = (l: Lang): boolean => l === 'gcode' || l === 'linuxcnc';
const notPanel = (l: Lang): boolean => nc(l) || l === 'heidenhain';
const VARIANTS: Record<string, Variant> = {
  'CRLF 줄 끝': { on: any, f: (t) => t.replace(/\n/g, '\r\n') },
  'CR 줄 끝': { on: any, f: (t) => t.replace(/\n/g, '\r') },
  '끝 줄 바꿈 없음': { on: any, f: (t) => t.replace(/\n+$/, '') },
  'UTF-8 BOM': { on: any, f: (t) => `\ufeff${t}` },
  '앞 빈 줄 둘': { on: any, f: (t) => `\n\n${t}`, line: (i) => i + 2 },
  '뒤 빈 줄 둘': { on: any, f: (t) => `${t}\n\n` },
  '줄 끝 빈칸': { on: notPanel, f: (t) => t.replace(/[^~\n]$/gm, '$&  ') },
  '탭 들여쓰기': { on: any, f: (t) => t.replace(/^(?=.)/gm, '\t') },
  '빈칸 셋': { on: notPanel, f: inCode((s) => s.replace(/ /g, '   ')) },
  '빈칸 대신 탭': { on: notPanel, f: inCode((s) => s.replace(/ /g, '\t')) },
  '빈칸 없이 붙여 씀': { on: (l) => nc(l), f: inCode((s) => s.replace(/[ \t]+/g, ''), plain) },
  '식까지 붙여 씀': { on: paren, f: inCode((s) => s.replace(/[ \t]+/g, '')) },
  '낱말 글자 뒤 빈칸': { on: paren, f: words((_, v) => ` ${v}`) },
  소문자: { on: notPanel, f: inCode((s) => s.toLowerCase()) },
  '앞자리 0(G1 → G01)': { on: nc, f: words((a, v) => (/[GMHDN]/.test(a) && /^\d$/.test(v) ? `0${v}` : v)) },
  '앞자리 0 빼기(M03 → M3)': { on: nc, f: words((a, v) => (/[GM]/.test(a) ? v.replace(/^0+(?=\d)/, '') : v)) },
  '소수 끝 0(10. → 10.00)': { on: nc, f: words((a, v) => (v.includes('.') && !/[GM]/.test(a) ? `${v}00` : v)) },
  '정수부 0 빼기(0.5 → .5)': { on: nc, f: words((a, v) => (/[GM]/.test(a) ? v : v.replace(/^([-+]?)0+(?=\.\d)/, '$1'))) },
  '+ 부호': { on: (l) => nc(l), f: words((a, v) => (/[XYZIJKRUW]/.test(a) && /^[\d.]/.test(v) ? `+${v}` : v)) },
  '좌표 낱말 거꾸로': { on: nc, f: reorder((gm, rest) => [...gm, ...rest.reverse()]) },
  'G·M을 뒤로': { on: nc, f: reorder((gm, rest) => [...rest, ...gm]) },
  '블록 앞 /(건너뛰기 끔)': { on: nc, f: inCode((s) => s.replace(/^\s*(?=[^\s/])/, '/'), plain) },
  '블록 앞 /1(스위치 번호)': { on: nc, f: inCode((s) => s.replace(/^\s*(?=[^\s/])/, '/1 '), plain) },
  'Heidenhain 번호 앞 /': { on: (l) => l === 'heidenhain', f: (t) => t.replace(/^(?=N?\d+ (?!BEGIN))/gm, '/') },
  'Heidenhain 번호 뒤 /': { on: (l) => l === 'heidenhain', f: (t) => t.replace(/^(N?\d+) (?!BEGIN)/gm, '$1 / ') },
  '줄마다 주석 줄': { on: paren, f: (t) => t.replace(/^/gm, '(-)\n'), line: (i) => 2 * i + 1 },
  '줄마다 ; 주석 줄': { on: (l) => l === 'siemens', f: (t) => t.replace(/^/gm, ';-\n'), line: (i) => 2 * i + 1 },
  '낱말 사이 주석': { on: paren, f: inCode((s) => s.replace(/([XYZ][-+]?[\d.]+)/gi, '$1(-)'), plain) },
  '빈 줄 끼우기': { on: (l) => l !== 'heidenhain', f: (t) => t.replace(/\n/g, '\n\n'), line: (i) => 2 * i },
  '블록 번호 없음': { on: (l) => l === 'heidenhain', f: (t) => (/BEGIN PGM/.test(t) ? t.replace(/^\d+ /gm, '') : t) },
  '+ 없는 좌표': { on: (l) => l === 'heidenhain', f: inCode((s) => s.replace(/(\s(?:I?[XYZ]|P[RA]|R|Q\d+=))\+(?=\d)/g, '$1')) },
  'XML 한 줄·작은따옴표': { on: (l) => l === 'pgi' || l === 'xml', f: (t) => t.replace(/="([^"'<]*)"/g, "='$1'").replace(/<(\w+)([^<>]*)\/>/g, '<$1$2></$1>') },
  'MPR 빈칸과 빈 줄': { on: (l) => l === 'mpr', f: (t) => t.replace(/^(\w+)=/gm, '  $1 = ') },
};
const lang = (kind: NcFileKind, p: ReturnType<typeof read>): Lang => (kind !== 'gcode' || 'part' in p ? kind : p.program.dialect === 'siemens' || p.program.dialect === 'linuxcnc' ? p.program.dialect : 'gcode');

/** 해석 결과 전부(원본 글과, 끝의 빈 줄까지 세는 판재 매크로 끝 줄 빼고). line = 원래 결과의 줄을 변형의 줄로 */
function whole(p: ReturnType<typeof read>, line: (i: number) => number = (i) => i): Record<string, unknown> {
  if ('part' in p) {
    const { source: _s, lines: _l, ...part } = p.part as typeof p.part & { source?: unknown; lines?: unknown };
    return JSON.parse(JSON.stringify({ kind: p.kind, part }, (k, v: unknown) => (typeof v !== 'number' ? (k === 'warnings' ? undefined : v) : k === 'endLine' ? undefined : /[lL]ine$/.test(k) && v >= 0 ? line(v) : r(v)))) as Record<string, unknown>;
  }
  const g = p.program;
  const m = g.moves;
  const n = m.count;
  return {
    kind: p.kind,
    read: [g.dialect, g.units, g.lathe, g.latheSystem, (g.notices ?? []).map((x) => x.kind)],
    count: n,
    ...Object.fromEntries((['kind', 'tool', 'feed', 'spindle', 'flags', 'wcs', 'modal', 'hNum', 'dNum', 'time'] as const).map((k) => [`moves.${k}`, list(m[k], n)])),
    points: list(m.points, 3 * (n + 1)),
    line: Array.from(m.line.subarray(0, n), line),
    arcs: [list(g.arcs.center, 3 * g.arcs.count), list(g.arcs.sweep, g.arcs.count)],
    holes: [list(g.holes.top, 3 * g.holes.count), list(g.holes.bottom, 3 * g.holes.count)],
    tools: g.tools.map((t) => [t.number, t.diameter, t.name]),
    stock: g.stock,
    comp: (g.compRuns ?? []).map((c) => [c.first, c.end, c.side, r(c.radius)]),
    warnings: (g.warningItems ?? []).map((w) => [w.text, w.count, w.lines.map(line)]),
  };
}

describe('① 같은 프로그램을 다르게 적어도 해석 결과가 같다', () => {
  it.each(SEEDS.map((s) => [s.name, s.text] as const))('%s', (name, text) => {
    const kind = checkNcInput(name, enc.encode(text));
    if (!kind.ok || !kind.kind) throw new Error(name);
    const base = read(name, text);
    const l = lang(kind.kind, base);
    let ran = 0;
    for (const [title, v] of Object.entries(VARIANTS)) {
      if (!v.on(l)) continue;
      const t = v.f(text, l);
      if (t === text) continue;
      ran++;
      // 형식 판별은 확장자 도움 없이도 같아야 한다
      expect([title, detectNcFormat('a.txt', enc.encode(t))]).toEqual([title, kind.kind]);
      const a = whole(base, v.line);
      const b = whole(read(name, t));
      for (const k of Object.keys(a)) expect({ [`${title} · ${k}`]: b[k] }).toEqual({ [`${title} · ${k}`]: a[k] });
    }
    expect(ran).toBeGreaterThan(5);
  });
});

// ───────────────────────── ② 다른 명령으로 적은 같은 길 ─────────────────────────
/** 길만(줄·모달·방언 빼고): 종류·좌표·이송·주축·공구·시간·원호·구멍 */
const path = (text: string): Record<string, unknown> => {
  const g = program(text);
  const m = g.moves;
  const n = m.count;
  return {
    kind: Array.from(m.kind.subarray(0, n)),
    points: list(m.points, 3 * (n + 1), 1e5),
    ...Object.fromEntries((['feed', 'spindle', 'tool'] as const).map((k) => [k, list(m[k], n, 1e3)])),
    time: list(m.time, n, 1e3),
    sweep: list(g.arcs.sweep, g.arcs.count, 1e5),
    holes: [list(g.holes.top, 3 * g.holes.count, 1e5), list(g.holes.bottom, 3 * g.holes.count, 1e5)],
    warnings: (g.warningItems ?? []).map((w) => w.text),
  };
};
const mill = (body: string, sub = ''): string => `O1\nG21 G17 G90 G40 G49 G80\nT1 M6\nS3000 M3\nG0 X0 Y0 Z5\n${body}\nG0 Z50\nM30\n${sub}`;
/** 530차: Okuma OSP 표지(머리 주석)를 단 mill — 꼴마다 같은 Okuma 알림 */
const oku = (body: string, sub = ''): string => mill(body, sub).replace('O1\n', 'O1 (OKUMA OSP)\n');
/** 533차: Haas 표지(머리 주석)를 단 mill */
const haas = (body: string, sub = ''): string => mill(body, sub).replace('O1\n', 'O1 (HAAS)\n');
const lathe = (body: string): string => `O2\nG21 G18 G40 G99\nT0101\nG97 S800 M3\nG0 X50 Z2\n${body}\nG0 X100 Z100\nM30\n`;
const sie = (body: string, sub = ''): string => `DEF REAL TIEFE=-5\nG17 G90 G71 G40\nT1 D1\nM6\nS3000 M3\nG0 X0 Y0 Z5\n${body}\nG0 Z50\nM30\n${sub}`;
const emc = (body: string): string => `(LINUXCNC)\nG21 G17 G90 G40 G49 G80\nT1 M6\nS3000 M3\nG0 X0 Y0 Z5\n${body}\nG0 Z50\nM2\n`;
const tnc = (body: string[], sub: string[] = []): string =>
  ['BEGIN PGM A MM', 'BLK FORM 0.1 Z X+0 Y+0 Z-20', 'BLK FORM 0.2 X+100 Y+100 Z+0', 'TOOL CALL 1 Z S3000', 'L Z+50 R0 FMAX M3', 'L X+0 Y+0 R0 FMAX', 'L Z+5 FMAX', ...body, 'L Z+50 FMAX M30', ...sub, 'END PGM A MM'].map((s, i) => `${i} ${s}\n`).join('');
const din = (body: string[]): string => `%A G71 *\n${['T1 G17 S3000', 'G00 G40 G90 X+0 Y+0 Z+5 M3', ...body, 'G00 Z+50'].map((s, i) => `N${10 * i + 10} ${s} *\n`).join('')}N99999999 %A G71 *\n`;
const C200 = 'CYCL DEF 200 DRILLING Q200=+2 Q201=-5 Q206=+100 Q202=+5 Q210=+0 Q203=+0 Q204=+5 Q211=+0';
const SQUARE = 'G1 Z-1 F100\nX10\nY10\nX0\nY0\nG0 Z5';
const HOLE_SUB = 'O100\nG91 G1 Z-6 F100\nX10\nY10\nX-10\nY-10\nG90 G0 Z5\nM99\n';

const SAME: Record<string, string[]> = {
  '원호 I·J = R = 증분 끝점 = G90.1 절대 중심': [
    mill('G1 Z-1 F100\nG2 X10 Y10 I10 J0 F200\nG3 X20 Y20 I0 J10'),
    mill('G1 Z-1 F100\nG2 X10 Y10 R10 F200\nG3 X20 Y20 R10'),
    mill('G1 Z-1 F100\nG2 X10 Y10 I10 F200\nG91 G3 X10 Y10 R10\nG90'),
    mill('G1 Z-1 F100\nG90.1 G2 X10 Y10 I10 J0 F200\nG3 X20 Y20 I10 J20\nG91.1'),
  ],
  '절대·증분': [mill('G1 Z-1 F100\nX10 Y5\nX20 Y-3\nG0 Z5\nX0 Y0'), mill('G1 Z-1 F100\nG91 X10 Y5\nX10 Y-8\nG0 Z6\nX-20 Y3\nG90')],
  '모달을 줄마다 다시 적기': [mill('G1 Z-1 F100\nX10\nY10\nX0'), mill('G1 Z-1 F100\nG1 G90 X10 F100\nG1 X10 Y10 Z-1 F100\nG17 G21 G1 X0 Y10 F100')],
  '인치·밀리': [mill('G1 Z-1.27 F254\nX25.4 Y12.7\nG2 X50.8 Y12.7 R12.7'), mill('G20 G1 Z-0.05 F10\nX1 Y0.5\nG2 X2 Y0.5 R0.5\nG21')],
  '고정 사이클 모달·전부·증분 자리·반복(521차)': [
    mill('G98 G81 X10 Y10 Z-5 R2 F100\nX20\nX30\nX40\nG80'),
    mill(['X10', 'X20', 'X30', 'X40'].map((x) => `G98 G81 ${x} Y10 Z-5 R2 F100`).join('\n') + '\nG80'),
    mill('G91 G98 G81 X10 Y10 Z-7 R-3 F100\nX10\nX10\nX10\nG80 G90'),
    mill('G98 G81 X10 Y10 Z-5 R2 F100\nG91 X10\nX10\nX10\nG90 G80'),
    mill('G98 G81 X10 Y10 Z-5 R2 F100\nG91 X10 K3\nG90 G80'),
    mill('G98 G81 X10 Y10 Z-5 R2 F100\nG91 X10 L3\nG90 G80'),
    mill('G91 G98 G81 X10 Y10 Z-7 R-3 F100\nG90 X20\nX30\nX40\nG80'),
  ],
  '부르기 M98·M97·G65·WHILE = 펼치기': [
    mill('G1 Z-1 F100\nX10\nY10\nX0\nY0\nG0 Z5\nG0 X50\nG1 Z-1\nX60\nY10\nX50\nY0\nG0 Z5'),
    mill('M98 P100\nG0 X50\nM98 P0100 L1', HOLE_SUB),
    mill('M97 P100\nG0 X50\nM97 P100', HOLE_SUB.replace('O100\n', 'N100 ')),
    mill('G65 P100\nG0 X50\nG65 P100 L1', HOLE_SUB),
    mill('#1=0\nWHILE[#1LE50]DO1\nIF[#1EQ0]GOTO5\nG0 X#1\nN5 G1 Z-1 F100\nX[#1+10]\nY10\nX#1\nY0\nG0 Z5\n#1=#1+50\nEND1'),
  ],
  '반복 횟수 L3 = P30100 = 세 번': [mill('M98 P100\nM98 P100\nM98 P100', 'O100\nG91 G1 X5 F100\nG90\nM99\n'), mill('M98 P100 L3', 'O100\nG91 G1 X5 F100\nG90\nM99\n'), mill('M98 P30100', 'O0100\nG91 G1 X5 F100\nG90\nM99\n'), mill('G91 G1 X5 F100\nX5\nX5\nG90')],
  '원점 G52·G92': [mill('G0 X10 Y10\nG1 X20 F100\nY30'), mill('G52 X10 Y10\nG0 X0 Y0\nG1 X10 F100\nY20\nG52 X0 Y0'), mill('G0 X10 Y10\nG92 X0 Y0\nG1 X10 F100\nY20\nG92.1')],
  '회전 G68·극좌표 G16': [mill('G0 X0 Y20\nG1 X-20 Y0 F100'), mill('G68 X0 Y0 R90\nG0 X20 Y0\nG1 X0 Y20 F100\nG69'), mill('G16\nG0 X20 Y90\nG1 X20 Y180 F100\nG15')],
  '대칭 G51.1(원호 방향도)': [mill('G0 X-10 Y0\nG1 X-20 Y10 F100\nG3 X-30 Y10 R5'), mill('G51.1 X0\nG0 X10 Y0\nG1 X20 Y10 F100\nG2 X30 Y10 R5\nG50.1 X0')],
  '선반 U·W = X·Z': [lathe('G1 X40 F0.2\nZ-20\nG3 X44 Z-22 R2\nG0 X50\nZ2'), lathe('G1 U-10 F0.2\nW-22\nG3 U4 W-2 K-2\nG0 U6\nW24')],
  '선반 단순 사이클 모달·U W': [lathe('G90 X45 Z-20 F0.2\nX40\nX35'), lathe('G90 X45 Z-20 F0.2\nG90 X40 Z-20 F0.2\nG90 X35 Z-20 F0.2'), lathe('G90 U-5 W-22 F0.2\nU-10\nU-15')],
  '선반 G71 윤곽 X·Z = U·W': [
    lathe('G71 U2 R1\nG71 P10 Q20 U0.4 W0.1 F0.25\nN10 G0 X20\nG1 Z-15 F0.1\nX30 Z-25\nN20 X50\nG70 P10 Q20'),
    lathe('G71 U2. R1.\nG71 P0010 Q0020 U.4 W.1 F.25\nN0010 G0 X20.\nG1 W-17. F.1\nU10. W-10.\nN0020 U20.\nG70 P10 Q20'),
  ],
  'Sinumerik 원호 I·J = CR= = AC() = AR=': [
    sie('G1 Z-1 F100\nG2 X10 Y10 I10 J0 F200\nG3 X20 Y20 I0 J10'),
    sie('G1 Z-1 F100\nG2 X10 Y10 CR=10 F200\nG3 X20 Y20 CR=10'),
    sie('G1 Z-1 F100\nG2 X10 Y10 I=AC(10) J=AC(0) F200\nG3 X20 Y20 I=AC(10) J=AC(20)'),
    sie('G1 Z-1 F100\nG2 X10 Y10 AR=90 F200\nG3 X20 Y20 AR=90'),
  ],
  'Sinumerik G91 = IC() = R 변수': [sie('G1 Z-1 F100\nX10 Y5\nX20 Y-3'), sie('G1 Z-1 F100\nG91 X10 Y5\nX10 Y-8\nG90'), sie('G1 Z-1 F100\nX=IC(10) Y=IC(5)\nX=IC(10) Y=IC(-8)'), sie('R1=10 R2=5\nG1 Z-1 F100\nX=R1 Y=R2\nX=R1*2 Y=-R2+2')],
  'Sinumerik 부르기·FOR·WHILE·GOTOB = 펼치기': [
    sie('G91 G1 X5 F100\nX5\nX5\nG90'),
    sie('L10 P3', '%_N_L10_SPF\nG91 G1 X5 F100\nG90\nM17\n'),
    sie('FOR R1=1 TO 3\nG91 G1 X5 F100\nG90\nENDFOR'),
    sie('R1=0\nWHILE R1<3\nR1=R1+1\nG91 G1 X5 F100\nG90\nENDWHILE'),
    sie('R1=0\nAA: R1=R1+1\nG91 G1 X5 F100\nG90\nIF R1<3 GOTOB AA'),
  ],
  'Sinumerik MCALL = 자리마다 = HOLES1, TRANS': [
    sie('F100\nMCALL CYCLE81(5,0,2,-5)\nX10 Y10\nX20\nMCALL'),
    sie('F100\nG0 X10 Y10\nCYCLE81(5,0,2,-5)\nG0 X20\nCYCLE81(5, 0, 2, , 5)'),
    sie('F100\nMCALL CYCLE81(5,0,2,-5)\nHOLES1(10,10,0,0,10,2)\nMCALL'),
    sie('F100\nTRANS X10 Y10\nMCALL CYCLE81(5,0,2,TIEFE)\nX0 Y0\nX10\nMCALL\nTRANS'),
  ],
  'Heidenhain 원호 CC+C = CR = CP': [
    tnc(['L Z-1 F100', 'CC X+10 Y+0', 'C X+10 Y+10 DR- F200', 'CR X+20 Y+20 R+10 DR+']),
    tnc(['L Z-1 F100', 'CR X+10 Y+10 R+10 DR- F200', 'CC X+10 Y+20', 'C X+20 Y+20 DR+']),
    tnc(['L Z-1 F100', 'CC X+10 Y+0', 'CP PA+90 DR- F200', 'CC IX+0 IY+10', 'CP IPA+90 DR+']),
  ],
  'Heidenhain 절대·증분·Q': [tnc(['L Z-1 F100', 'L X+10 Y+5', 'L X+20 Y-3']), tnc(['L IZ-6 F100', 'L IX+10 IY+5', 'L IX+10 IY-8']), tnc(['Q1 = 10', 'FN 4: Q2 = +Q1 DIV +2', 'L Z-1 F100', 'L X+Q1 Y+Q2', 'L IX+Q1 Y-3'])],
  'Heidenhain LBL·REP·FN 뛰기 = 펼치기': [
    tnc(['L IX+5 F100', 'L IX+5 F100', 'L IX+5 F100']),
    tnc(['LBL 1', 'L IX+5 F100', 'CALL LBL 1 REP 2']),
    tnc(['CALL LBL "AB"', 'CALL LBL "AB"', 'CALL LBL "AB"'], ['LBL "AB"', 'L IX+5 F100', 'LBL 0']),
    tnc(['Q1 = 3', 'LBL 1', 'L IX+5 F100', 'Q1 = Q1 - 1', 'FN 11: IF +Q1 GT +0 GOTO LBL 1']),
  ],
  'Heidenhain M99 = CYCL CALL = CYCL CALL POS(521차)': [
    tnc([C200, 'L X+10 Y+10 R0 FMAX M99', 'L X+20 R0 FMAX M99']),
    tnc([C200, 'L X+10 Y+10 R0 FMAX', 'CYCL CALL', 'L X+20 R0 FMAX', 'CYCL CALL M3']),
    tnc([C200, 'CYCL CALL POS X+10 Y+10 Z+0 FMAX', 'CYCL CALL POS IX+10 Y+10 Z+0 FMAX M3']),
  ],
  'Heidenhain 원점 이동 7 = TRANS DATUM, 회전 10': [
    tnc(['L X+10 Y+10 FMAX', 'L X+20 F100', 'L Y+30']),
    tnc(['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+10', 'CYCL DEF 7.2 Y+10', 'L X+0 Y+0 FMAX', 'L X+10 F100', 'L Y+20', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+0', 'CYCL DEF 7.2 Y+0']),
    tnc(['TRANS DATUM AXIS X+10 Y+10', 'L X+0 Y+0 FMAX', 'L X+10 F100', 'L Y+20', 'TRANS DATUM RESET']),
    tnc(['CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+90', 'L X+10 Y-10 FMAX', 'L X+10 Y-20 F100', 'L X+30', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+0']),
  ],
  'LinuxCNC o-부르기·repeat·while = 펼치기': [
    emc('G91 G1 X5 F100\nX5\nX5\nG90'),
    emc('o1 repeat [3]\nG91 G1 X5 F100\nG90\no1 endrepeat'),
    emc('o<a> sub\nG91 G1 X#1 F100\nG90\no<a> endsub\no<a> call [5]\no<a> call [2+3]\nO<A> CALL [10/2]'),
    emc('#1=0\no2 while [#1 lt 3]\n#1=[#1+1]\nG91 G1 X5 F100\nG90\no2 endwhile'),
  ],
  // ── 522차 ──
  '공구 길이 보정 G43·G43.1 = 없이(522차)': [
    mill('G1 Z-1 F100\nX10'),
    mill('G43 H1 Z5\nG1 Z-1 F100\nX10\nG49'),
    mill('G43 H1\nG0 Z5\nG1 Z-1 F100\nX10\nG49 G0 Z50'),
    mill('G91 G43 Z0 H01\nG90 G1 Z-1 F100\nX10\nH0'),
    mill('G10 L10 P1 R100.\nG43 H1 Z5\nG1 Z-1 F100\nX10\nG49'),
    emc('G43 H1\nG1 Z-1 F100\nX10\nG49'),
    emc('G43\nG1 Z-1 F100\nX10\nG49'),
  ],
  '반지름 보정 G41·G42: 프로그램 길은 보정 없는 길(522차)': [
    mill('G1 Z-1 F100\nX10 Y0\nX10 Y10\nX0 Y0'),
    mill('G1 Z-1 F100\nG41 D1 X10 Y0\nX10 Y10\nG40 X0 Y0'),
    mill('G1 Z-1 F100\nG42 G1 X10 Y0 D01\nX10 Y10\nG40\nX0 Y0'),
    sie('G1 Z-1 F100\nG41 X10 Y0\nX10 Y10\nG40 X0 Y0'),
    sie('TRAORI\nG1 Z-1 F100\nG42 D2 X10 Y0\nX10 Y10\nG40 X0 Y0\nTRAFOOF'),
    din(['G01 Z-1 F100', 'G41 X+10 Y+0', 'X+10 Y+10', 'G40 X+0 Y+0']),
  ],
  'Heidenhain RL·RR·M128 = 없이(522차)': [
    tnc(['L Z-1 F100', 'L X+10 Y+0', 'L X+10 Y+10', 'L X+0 Y+0']),
    tnc(['L Z-1 R0 F100', 'L X+10 Y+0 RL', 'L X+10 Y+10', 'L X+0 Y+0 R0']),
    tnc(['L Z-1 R0 F100', 'L X+10 Y+0 RR F100 M8', 'L X+10 Y+10 RR', 'L X+0 Y+0 R0 M9']),
    tnc(['M128', 'L Z-1 F100', 'L X+10 Y+0', 'L X+10 Y+10', 'L X+0 Y+0 M129']),
  ],
  '작업 좌표계 G10 L2 + G55 = G52 = G92 = 좌표를 더한 길(522차)': [
    mill('G54 G0 X10 Y10\nG1 X20 F100\nY30'),
    mill('G54\nG10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X10 Y10 Z0\nG55 G0 X0 Y0\nG1 X10 F100\nY20\nG54'),
    mill('G54\nG10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X4 Y4 Z0\nG91 G10 L2 P2 X6 Y6\nG90 G55 G0 X0 Y0\nG1 X10 F100\nY20\nG54'),
    mill('G54\nG52 X5 Y5\nG52 X10 Y10\nG0 X0 Y0\nG1 X10 F100\nY20\nG52 X0 Y0'),
    mill('G54 G0 X10 Y10\nG92 X0 Y0 Z5\nG1 X10 F100\nY20\nG92 X20 Y30'),
    emc('G54\nG10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X10 Y10 Z0\nG55 G0 X0 Y0\nG1 X10 F100\nY20\nG54'),
    emc('G54 G0 X10 Y10\nG10 L2 P1 X0 Y0 Z0\nG10 L20 P2 X0 Y0 Z5\nG55\nG1 X10 F100\nY20\nG54'),
  ],
  '원점 이동과 회전·극좌표를 함께(522차)': [
    mill('G0 X10 Y20\nG1 X0 Y20 F100\nX0 Y0'),
    mill('G52 X10 Y10\nG68 X0 Y0 R90\nG0 X10 Y0\nG1 X10 Y10 F100\nG69\nG52 X0 Y0\nX0 Y0'),
    mill('G68 X10 Y10 R90\nG0 X20 Y10\nG1 X20 Y20 F100\nG69\nX0 Y0'),
    mill('G16\nG52 X10 Y10\nG0 X10 Y90\nG15\nG1 X-10 Y10 F100\nG52 X0 Y0\nX0 Y0'),
  ],
  '배율 G51(원호 반지름도, 522차)': [mill('G0 X20 Y0\nG1 X40 Y20 F100\nG3 X20 Y40 R20'), mill('G51 X0 Y0 Z5 P2000\nG0 X10 Y0\nG1 X20 Y10 F100\nG3 X10 Y20 R10\nG50'), mill('G51 X0 Y0 Z5 P2.\nG0 X10 Y0\nG1 X20 Y10 F100\nG3 X10 Y20 I-10\nG50')],
  'Heidenhain 원점 이동·대칭·회전·배율 사이클(522차)': [
    tnc(['L X+10 Y+20 FMAX', 'L X+10 Y+40 F100', 'L X-10 Y+40']),
    tnc(['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+10 Y+20', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+90', 'L X+0 Y+0 FMAX', 'L X+20 Y+0 F100', 'L X+20 Y+20', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+0', 'TRANS DATUM RESET']),
    tnc(['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 IX+5', 'CYCL DEF 7.2 IX+5', 'CYCL DEF 7.3 IY+20', 'L X+0 Y+0 FMAX', 'L X+0 Y+20 F100', 'L X-20 Y+20', 'TRANS DATUM RESET']),
    tnc(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL2', 'L X+5 Y+10 Z+2.5 FMAX', 'L X+5 Y+20 F100', 'L X-5 Y+20', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL1']),
    tnc(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X2 Y2 CCX+0 CCY+0', 'L X+5 Y+10 FMAX', 'L X+5 Y+20 F100', 'L X-5 Y+20', 'CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X1 Y1']),
    tnc(['CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1 X', 'L X-10 Y+20 FMAX', 'L X-10 Y+40 F100', 'L X+10 Y+40', 'CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1']),
  ],
  'DIN/ISO G54·G73·G28 = 좌표를 더한 길(522차)': [
    din(['G00 X+10 Y+20', 'G01 Y+40 F100', 'X-10']),
    din(['G54 X+10 Y+20', 'G00 X+0 Y+0', 'G01 Y+20 F100', 'X-20', 'G54 X+0 Y+0']),
    din(['G54 G91 X+10 Y+20', 'G90 G00 X+0 Y+0', 'G01 Y+20 F100', 'X-20', 'G54 X+0 Y+0']),
    din(['G73 G90 H+90', 'G00 X+20 Y-10', 'G01 X+40 F100', 'Y+10', 'G73 G90 H+0']),
    din(['G28 X', 'G00 X-10 Y+20', 'G01 Y+40 F100', 'X+10', 'G28']),
  ],
  'Sinumerik TRANS·AROT·SCALE·MIRROR·G58(522차)': [
    sie('G0 X10 Y20\nG1 Y40 F100\nX-10'),
    sie('TRANS X10\nATRANS Y20\nG0 X0 Y0\nG1 Y20 F100\nX-20\nTRANS'),
    sie('TRANS X10 Y20\nAROT RPL=90\nG0 X0 Y0\nG1 X20 F100\nY20\nTRANS'),
    sie('SCALE X2 Y2\nG0 X5 Y10\nG1 Y20 F100\nX-5\nSCALE'),
    sie('MIRROR X0\nG0 X-10 Y20\nG1 Y40 F100\nX10\nMIRROR'),
    sie('G58 X10 Y20\nG0 X0 Y0\nG1 Y20 F100\nX-20\nG58 X0 Y0'),
  ],
  '매크로 인수·변수·식·조건 = 펼친 길(522차)': [
    mill(SQUARE),
    mill('G65 P100 A10 B10.', 'O100\nG1 Z-1 F100\nX#1\nY#2\nX0\nY0\nG0 Z5\nM99\n'),
    mill('G65 P100 X10 Y10 F100 Z-1 K0', 'O100\nG1 Z#26 F#9\nX#24\nY#25\nX#6\nY0\nG0 Z5\nM99\n'),
    mill('#500=SQRT[100]\n#501=ABS[-10]\nG1 Z-ROUND[1.2] F100\nX#500\nY[#501*SIN[90]]\nX[10*COS[90]]\nY[FIX[.9]]\nG0 Z5'),
    mill('#1=[12MOD 13]\nG1 Z-1 F100\nIF[#1EQ12]THEN#2=10\nX#2\nIF[#1 NE 12]GOTO 9\nY[ATAN[1]/[1]-35]\nN9 X[FUP[0.2]-1]\nY0\nG0 Z5'),
    emc('o<s> sub\nG1 Z-1 F100\nX#1\nY#2\nX[#1 GT 10]\nY0\nG0 Z5\no<s> endsub\no<s> call [10] [5*2]'),
    emc('o10 if [1 eq 1]\nG1 Z-1 F100\nX10\no10 else\nX99\no10 endif\nY10\nX0\no11 do\nY0\no11 while [0]\nG0 Z5'),
    sie('QUADRAT(10,10)', 'PROC QUADRAT(REAL A, REAL B)\nG1 Z-1 F100\nX=A\nY=B\nX0\nY0\nG0 Z5\nRET\n'),
    sie('G1 Z-1 F100\nX=SQRT(POT(10))\nY=10*SIN(90)\nX=ABS(0)\nY=TRUNC(0.9)\nG0 Z5'),
  ],
  'Heidenhain Q 식·FN·부프로그램 = 펼친 길(522차)': [
    tnc(['L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX']),
    tnc(['Q1 = SQRT 100', 'QL2 = Q1 * SIN 90', 'L Z-1 F100', 'L X+Q1', 'L Y+QL2', 'L X+0', 'L Y+0', 'L Z+5 FMAX']),
    tnc(['Q2 = ABS NEG 10', 'Q3 = INT 0.9 + COS 90', 'L Z-1 F100', 'L X+Q2', 'L Y+Q2', 'L X+Q3', 'L Y+Q3', 'L Z+5 FMAX']),
    tnc(['Q2 = SQRT(60 + 40)', 'L Z-1 F100', 'L X+Q2', 'L Y+Q2', 'L X+Q9', 'L Y+Q9', 'L Z+5 FMAX']),
    tnc(['FN 0: Q3 = +100', 'FN 0: Q1 = +10', 'FN 1: Q2 = +Q1 + +0', 'L Z-1 FQ3', 'L X+Q1', 'L Y+Q2', 'L X+0', 'L Y+0', 'L Z+5 FMAX']),
    tnc(['FN 9: IF +1 EQU +1 GOTO LBL 7', 'L X+99', 'LBL 7', 'CALL LBL 5', 'L Z+5 FMAX'], ['LBL 5', 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+Q5', 'LBL 0']),
  ],
  '극좌표 G16·G111 = 직교 좌표(522차)': [
    mill('G0 X10 Y0\nG1 Z-1 F100\nX0 Y10\nX0 Y20'),
    mill('G16\nG0 X10 Y0\nG1 Z-1 F100\nX10 Y90\nX20\nG15'),
    mill('G16\nG0 X10 Y0\nG1 Z-1 F100\nG91 Y90\nG90 X20\nG15'),
    sie('G111 X0 Y0\nG0 RP=10 AP=0\nG1 Z-1 F100\nRP=10 AP=90\nRP=20'),
    sie('G0 X10 Y0\nG1 Z-1 F100\nG110 X-10 Y0\nAP=90 RP=10\nRP=IC(10)'),
  ],
  '극좌표 원호 G16 G3·CP·G13(522차)': [
    mill('G0 X10 Y0\nG1 Z-1 F100\nG3 X0 Y10 R10\nG1 X0 Y20'),
    mill('G16\nG0 X10 Y0\nG1 Z-1 F100\nG3 Y90 R10\nG1 X20 Y90\nG15'),
    din(['I+0 J+0', 'G10 R+10 H+0', 'G01 Z-1 F100', 'G13 H+90', 'G11 R+20 H+90']),
  ],
  // 526차: TNC 410 사용 설명서 6.5절 88쪽 예(CC X+40 Y+35 · LP PR+25 PA+120 · CTP PR+30 PA+30) — 끝점 (40 + 30 cos 30°, 50)
  'Heidenhain CTP(극좌표 접선 원호) = CT(526차)': [
    tnc(['CC X+40 Y+35', 'L X+0 Y+35 F250', 'LP PR+25 PA+120', `CT X+${40 + 15 * Math.sqrt(3)} Y+50`, 'L Y+0']),
    tnc(['CC X+40 Y+35', 'L X+0 Y+35 F250', 'LP PR+25 PA+120', 'CTP PR+30 PA+30', 'L Y+0']),
    tnc(['CC X+40 Y+35', 'L X+0 Y+35 F250', 'LP PR+25 PA+120', 'CTP IPR+5 IPA-90', 'L Y+0']),
  ],
  'DIN/ISO G16(극좌표 접선 원호) = G06(526차)': [
    din(['I+40 J+35', 'G01 X+0 Y+35 F250', 'G11 R+25 H+120', `G06 X+${40 + 15 * Math.sqrt(3)} Y+50`, 'G01 Y+0']),
    din(['I+40 J+35', 'G01 X+0 Y+35 F250', 'G11 R+25 H+120', 'G16 R+30 H+30', 'G01 Y+0']),
    din(['I+40 J+35', 'G01 X+0 Y+35 F250', 'G11 R+25 H+120', 'G91 G16 R+5 H-90', 'G90 G01 Y+0']),
  ],
  'Heidenhain 극좌표 LP·CP = L·CR(522차)': [
    tnc(['L X+10 Y+0 FMAX', 'L Z-1 F100', 'CR X+0 Y+10 R+10 DR+', 'L X+0 Y+20']),
    tnc(['CC X+0 Y+0', 'LP PR+10 PA+0 FMAX', 'L Z-1 F100', 'CP PA+90 DR+', 'LP PR+20 PA+90']),
    tnc(['CC X+0 Y+0', 'LP PR+10 PA+0 FMAX', 'L Z-1 F100', 'CP IPA+90', 'LP IPR+10']),
  ],
  '나선: 한 바퀴와 반 바퀴(522차)': [
    mill('G0 X10 Y0 Z0\nG3 X10 Y0 Z-2 I-10 J0 F100\nG3 X-10 Y0 Z-3 I-10 J0'),
    mill('G0 X10 Y0 Z0\nG3 I-10 Z-2 F100\nG3 X-10 Z-3 R10'),
    mill('G0 X10 Y0 Z0\nG91 G3 I-10 Z-2 F100\nG3 X-20 Z-1 I-10\nG90'),
    sie('G0 X10 Y0 Z0\nG3 X10 Y0 Z-2 I-10 J0 TURN=0 F100\nG3 X-10 Y0 Z-3 CR=10'),
    emc('G0 X10 Y0 Z0\nG3 X10 Y0 Z-2 I-10 J0 P1 F100\nG3 X-10 Y0 Z-3 I-10 J0'),
  ],
  '나선 세 바퀴: P3 = TURN=2(522차)': [emc('G0 X10 Y0 Z0\nG3 X10 Y0 Z-6 I-10 J0 P3 F100'), sie('G0 X10 Y0 Z0\nG3 X10 Y0 Z-6 I-10 J0 TURN=2 F100')],
  'Heidenhain 나선 CP IPA = C·CR(522차)': [tnc(['L X+10 Y+0 Z+0 FMAX', 'CC X+0 Y+0', 'CP IPA+360 IZ-2 DR+ F100', 'CP IPA+180 IZ-1 DR+']), tnc(['L X+10 Y+0 Z+0 FMAX', 'CC X+0 Y+0', 'C X+10 Y+0 Z-2 DR+ F100', 'CR X-10 Y+0 Z-3 R+10 DR+'])],
  '평면 G18 원호(522차)': [mill('G0 X10 Y0 Z0\nG18 G2 X0 Z-10 I-10 K0 F100'), sie('G0 X10 Y0 Z0\nG18 G2 X0 Z-10 I-10 K0 F100'), emc('G0 X10 Y0 Z0\nG18 G2 X0 Z-10 I-10 K0 F100')],
  '모서리 ,R·,C = RND·CHR = RND·CHF = 풀어 쓴 길(522차)': [
    mill('G1 Z-1 F100\nX18\nG3 X20 Y2 R2\nG1 Y17\nX17 Y20\nX0'),
    mill('G1 Z-1 F100\nX20 ,R2\nY20 ,C3\nX0'),
    mill('#1=2\nG1 Z-1 F100\nX20,R#1\nY20,C[#1+1]\nX0'),
    mill('G1 Z-1 F100\nG91 X20 ,R2.\nY20 ,C3.\nX-20\nG90'),
    mill('G1 Z-1 F100\nX20 ,R2\nY20 ,C3\nX0').replace('O1\n', 'O1 (HAAS)\n'),
    sie('G1 Z-1 F100\nX20 RND=2\nY20 CHR=3\nX0'),
    sie('G1 Z-1 F100\nRNDM=2\nX20\nY20 CHF=SQRT(18) RNDM=0\nX0'),
    din(['G01 Z-1 F100', 'X+20', 'G25 R2', 'Y+20', 'G24 R3', 'X+0']),
  ],
  '원호가 낀 모서리 ,R·,C(522차)': [sie('G1 Z-1 F100\nX20 RND=2\nG3 X10 Y10 CR=10 CHR=1\nG1 X0'), mill('G1 Z-1 F100\nX20 ,R2\nG3 X10 Y10 R10 ,C1\nG1 X0')],
  '선반 모서리 R·C·I·K = ,R·,C = 풀어 쓴 길(522차)': [
    lathe('G0 X20\nG1 Z-18 F0.2\nG2 X24 Z-20 R2\nG1 X34\nX40 Z-23\nZ-30'),
    lathe('G0 X20\nG1 Z-20 ,R2 F0.2\nX40 ,C3\nZ-30'),
    lathe('G0 X20\nG1 Z-20 R2. F0.2\nX40 K-3.\nZ-30'),
    lathe('G0 X20\nG1 Z-20 R2. F0.2\nX40 C-3.\nZ-30'),
    lathe('G0 X20\nG1 W-22 R2. F0.2\nU20 C3.\nW-10'),
  ],
  // ── 523차 ──
  '작업 좌표계를 고르지 않고 움직이면 G54의 자리 — 그 뒤 처음 고른 G55는 두 값의 차이만큼(523차)': [
    mill('G54 G0 X10 Y10\nG1 X20 F100\nY30'),
    mill('G10 L2 P1 X1 Y0 Z0\nG10 L2 P2 X11 Y10 Z0\nG55 G0 X0 Y0\nG1 X10 F100\nY20\nG54'),
    mill('G10 L2 P2 X10 Y10 Z0\nG10 L2 P1 X0 Y0 Z0\nG55\nG0 X0 Y0\nG1 X10 F100\nY20\nG54'),
    mill('G10 L2 P1 X1 Y0 Z0\nG10 L2 P7 X11 Y10 Z0\nG110 G0 X0 Y0\nG1 X10 F100\nY20\nG54').replace('O1\n', 'O1 (HAAS)\n'),
    emc('G10 L2 P1 X1 Y0 Z0\nG10 L2 P2 X11 Y10 Z0\nG55 G0 X0 Y0\nG1 X10 F100\nY20\nG54'),
  ],
  'Sinumerik 극 둘레 원호 G3 AP= RP= = CR= = I J(523차)': [
    sie('G0 X10 Y0\nG1 Z-1 F100\nG3 X0 Y10 CR=10\nX-10 Y0 CR=10\nG2 X0 Y10 CR=10'),
    sie('G0 X10 Y0\nG1 Z-1 F100\nG3 X0 Y10 I=AC(0) J=AC(0)\nX-10 Y0 I0 J-10\nG2 X0 Y10 I10 J0'),
    sie('G111 X0 Y0\nG0 RP=10 AP=0\nG1 Z-1 F100\nG3 AP=90 RP=10\nAP=180\nG2 AP=90'),
    sie('G0 X10 Y0\nG1 Z-1 F100\nG110 X-10 Y0\nG3 AP=90 RP=10\nAP=IC(90)\nG2 AP=IC(-90)'),
    sie('TRANS X-5 Y5\nG0 X15 Y-5\nG1 Z-1 F100\nG111 X5 Y-5\nG3 AP=90 RP=10\nAP=180\nG2 AP=90\nTRANS'),
  ],
  // 527차: 840Di sl 프로그래밍 설명서 기초(11/2006) 11.1절 427쪽 — 표지 하나면 다음 ENDLABEL까지, REPEAT 앞에 ENDLABEL이 없으면 REPEAT 앞 줄까지
  'Sinumerik REPEAT 표지 하나 = ENDLABEL = 끝 표지 = 펼치기(527차)': [
    sie('G91 G1 X5 F100\nX5\nX5\nG90'),
    sie('AA:\nG91 G1 X5 F100\nG90\nBB:\nREPEAT AA BB P=2'),
    sie('AA:\nG91 G1 X5 F100\nG90\nREPEAT AA P=2'),
    sie('AA:\nG91 G1 X5 F100\nG90\nENDLABEL:\nREPEAT AA P=2'),
    sie('AA: G91 G1 X5 F100\nENDLABEL: G90\nREPEAT AA P=2'),
  ],
  // 528차: L 부르기의 이름은 적은 숫자 그대로(L0001 = %_N_L0001_SPF), 되풀이 P(부르는 블록의 P — 검색 요지)는 인수를 넘기는 꼴에도
  'Sinumerik 부르기 L0001·이름(인수) P = 펼치기(528차)': [
    sie('G91 G1 X5 F100\nX5\nX5\nG90'),
    sie('L0001 P3', '%_N_L0001_SPF\nG91 G1 X5 F100\nG90\nM17\n'),
    sie('CALL "L0001"\nCALL "L0001"\nCALL "L0001"', '%_N_L0001_SPF\nG91 G1 X5 F100\nG90\nM17\n'),
    sie('PROC_A(5) P3', 'PROC PROC_A(REAL D)\nG91 G1 X=D F100\nG90\nRET\n'),
    sie('PROC_A(5)\nPROC_A(5)\nPROC_A(5)', 'PROC PROC_A(REAL D)\nG91 G1 X=D F100\nG90\nRET\n'),
    sie('PROC_B P3', 'PROC PROC_B\nG91 G1 X5 F100\nG90\nRET\n'),
  ],
  // 529차: G66 블록은 인수만 두고, 그 뒤 이동 블록마다 이동한 뒤 P를 부른다(G67까지 — 검색 요지와 mfgrobots 글). 부른 매크로 안의 이동은 다시 부르지 않는다
  '모달 매크로 G66 = 자리마다 G65 = 펼치기(529차)': [
    mill('G0 X10 Y0\nG1 Z-5 F100\nG0 Z5\nX20\nG1 Z-5\nG0 Z5\nY10\nG1 Z-5\nG0 Z5\nX30'),
    mill('G65 P9100 X10 Y0 Z-5 F100\nG65 P9100 X20 Y0 Z-5 F100\nG65 P9100 X20 Y10 Z-5 F100\nG0 X30', 'O9100\nG0 X#24 Y#25\nG1 Z#26 F#9\nG0 Z5\nM99\n'),
    mill('G66 P9100 Z-5 F100\nG0 X10 Y0\nX20\nM8\nY10\nG67\nX30', 'O9100\nG1 Z#26 F#9\nG0 Z5\nM99\n'),
  ],
  // 530차: Okuma OSP 부프로그램 — CALL O이름 Q되풀이, 끝 RTS(CALL 다음 줄로). 이름은 O 번호나 글자(OCUT1).
  // 532차: Q는 더 부르는 수 — Q2 = 세 번(ICAM 「Okuma Pre-Processor Syntax」 「Q1 means 1 repeat (2 execution)」 — 530차는 Q3 = 세 번)
  'Okuma CALL O… Q… = M98 P… L… = 펼치기(530차, Q는 532차)': [
    oku('G91 G1 X5 F100\nG90\nG91 G1 X5\nG90\nG91 G1 X5\nG90'),
    oku('M98 P1000 L3', 'O1000\nG91 G1 X5 F100\nG90\nM99\n'),
    oku('CALL O1000 Q2', 'O1000\nG91 G1 X5 F100\nG90\nRTS\n'),
    oku('CALLO1000Q2', 'O1000\nG91 G1 X5 F100\nG90\nRTS\n'),
    oku('N10 CALL OCUT1 Q2 (ROUGH)', 'OCUT1 (SUB)\nG91 G1 X5 F100\nG90\nN99 RTS\n'),
    oku('CALL O1000\nCALL O1000 Q1', 'O1000\nG91 G1 X5 F100\nG90\nRTS\n'),
  ],
  // 532차: Okuma 변수 — 공통 VC1·지역 이름(LA)·`X=식`·`IF [조건] N10`·`GOTO N이름`(hartwiginc 글·ICAM 글의 꼴). Okuma 표지 글의 Fanuc 매크로도 그대로
  'Okuma 변수·IF N·GOTO N이름 = 수 그대로 = Fanuc 매크로(532차)': [
    oku('G1 X10 Y5 F100\nX20 Y10\nX30 Y15'),
    oku('VC1=10 VC2=5\nG1 X=VC1 Y=VC2 F100\nX=VC1*2 Y=VC2*2\nX=VC1*3 Y=VC2*3'),
    oku('LA=0\nN10 LA=LA+1\nG1 X=LA*10 Y=LA*5 F100\nIF [LA LT 3] N10'),
    oku('VC1=0\nNLOOP VC1=VC1+1\nG1 X=VC1*10 Y=VC1*5 F100\nIF [VC1 EQ 3] NEND\nGOTO NLOOP\nNEND G90'),
    oku('#1=0\nN10 #1=#1+1\nG1 X[#1*10] Y[#1*5] F100\nIF [#1 LT 3] GOTO 10'),
  ],
  // 532차: CALL의 인수는 부프로그램의 지역 변수(부르는 쪽에서 셈 — `LB=LB-2`), 부프로그램의 대입은 부르는 쪽 지역 변수를 바꾸지 않는다
  'Okuma CALL 인수 = 지역 변수(532차)': [
    oku('G1 X10 Y5 F100\nX20\nY7\nX5'),
    oku('LA=5 LB=7\nCALL O200 LA=10 LB=5\nCALL O200 LA=20 LB=LB-2\nG1 Y=LB\nX=LA', 'O200\nG1 X=LA Y=LB F100\nLA=99\nRTS\n'),
  ],
  // 530차: M198(외부 기억 장치의 부프로그램 부르기)도 같은 글·함께 연 파일의 O 번호면 M98처럼(L 되풀이)
  'M198 P… L… = M98 P… L…(530차)': [mill('M98 P1000 L3', 'O1000\nG91 G1 X5 F100\nG90\nM99\n'), mill('M198 P1000 L3', 'O1000\nG91 G1 X5 F100\nG90\nM99\n')],
  // 530차: G66.1은 그 블록에서 부르고, 뒤 블록마다 그 블록의 낱말만 인수로 다시 부른다(빈 인수는 빈 값 — mfgrobots 글의 N055 X10.0)
  'G66.1 = 블록마다 G65 = 펼치기(530차)': [
    mill('G0 X10 Y0\nG1 Z-5 F100\nG0 Z5\nX20\nG1 Z-5\nG0 Z5\nY10\nG1 Z-5\nG0 Z5\nX30'),
    mill('G65 P9100 X10 Y0\nG65 P9100 X20\nG65 P9100 Y10\nG0 X30', 'O9100\nG0 X#24 Y#25\nG1 Z-5 F100\nG0 Z5\nM99\n'),
    mill('G66.1 P9100 X10 Y0\nX20\nY10\nG67\nX30', 'O9100\nG0 X#24 Y#25\nG1 Z-5 F100\nG0 Z5\nM99\n'),
  ],
  // 531차: G66 뒤 고정 사이클 블록도 구멍을 뚫은 뒤 P를 부른다(mfgrobots 글 「a macro is called after a block specifying movement along axes is executed」 — 고정 사이클 블록을 빼는 말이 없음).
  // 매크로 안의 G1이 고정 사이클을 끄는 것도 G65로 부른 것과 같다
  'G66 뒤 고정 사이클 블록 = 구멍마다 G65 = 펼치기(531차)': [
    mill('G81 X10 Y0 Z-5 R2 F100\nG1 Z-3 F50\nG0 Z5\nX20\nG1 Z-3\nG0 Z5'),
    mill('G81 X10 Y0 Z-5 R2 F100\nG65 P9100 Z-3 F50\nX20\nG65 P9100 Z-3 F50', 'O9100\nG1 Z#26 F#9\nG0 Z5\nM99\n'),
    mill('G66 P9100 Z-3 F50\nG81 X10 Y0 Z-5 R2 F100\nX20\nG80\nG67', 'O9100\nG1 Z#26 F#9\nG0 Z5\nM99\n'),
    mill('G66 P9100 Z-3 F50\nG81 Z-5 R2 F100 K0\nX10 Y0\nX20\nG80\nG67', 'O9100\nG1 Z#26 F#9\nG0 Z5\nM99\n'),
  ],
  // 532차: 되풀이 0(K0·Haas L0)은 구멍 없이 그 자리로 옮겨 가기만(G91이면 한 번만큼) — 다음 구멍 자리까지 G0으로 간 것과 같다
  '고정 사이클 K0·L0 = 구멍 없이 G0(532차)': [
    mill('G0 X10 Y0 F100\nG81 X20 Y0 Z-5 R2 F100\nG80'),
    mill('G81 X10 Y0 Z-5 R2 F100 K0\nX20\nG80'),
    mill('G91 G81 X10 Y0 Z-7 R-3 F100 K0\nX10\nG90 G80'),
  ],
  // 533차: Okuma MODIN — MODOUT까지 이동 블록마다 이동 뒤 부른다(ICAM 「will repeat on every motion block until a MODOUT is encountered」), 이동 없는 블록(M8)은 부르지 않음
  'Okuma MODIN = G66 = 펼치기(533차)': [
    oku('G0 X10 Y0\nG1 Z-1 F100\nG0 Z5\nX20\nG1 Z-1\nG0 Z5\nY10\nG1 Z-1\nG0 Z5\nX30'),
    oku('G66 P100\nG0 X10 Y0\nX20\nM8\nY10\nG67\nX30', 'O100\nG91 G1 Z-6 F100\nG90 G0 Z5\nM99\n'),
    oku('MODIN O100\nG0 X10 Y0\nX20\nM8\nY10\nMODOUT\nX30', 'O100\nG91 G1 Z-6 F100\nG90 G0 Z5\nRTS\n'),
    oku('MODINO100\nG0 X10 Y0\nX20\nM8\nY10\nMODOUT\nX30', 'O100\nG91 G1 Z-6 F100\nG90 G0 Z5\nRTS\n'),
    oku('N10 MODIN OHOLE (DRILL)\nG0 X10 Y0\nX20\nM8\nY10\nN20 MODOUT\nX30', 'OHOLE\nG91 G1 Z-6 F100\nG90 G0 Z5\nRTS\n'),
  ],
  // 533차: MODIN의 Q는 CALL처럼 더 부르는 수(Q1 = 두 번), 인수는 부를 때마다 MODIN 블록의 값 = G66 L·인수
  'Okuma MODIN Q·인수 = G66 L·인수(533차)': [
    oku('G66 P200 L2 Z-3\nG0 X10 Y0\nX20\nG67', 'O200\nG1 Z#26 F100\nG0 Z5\nM99\n'),
    oku('MODIN O200 Q1 LA=-3\nG0 X10 Y0\nX20\nMODOUT', 'O200\nG1 Z=LA F100\nG0 Z5\nRTS\n'),
    oku('LA=-3\nMODIN O200 Q1 LA=LA\nLA=7\nG0 X10 Y0\nX20\nMODOUT', 'O200\nG1 Z=LA F100\nG0 Z5\nRTS\n'),
  ],
  // 533차: Okuma 작업 원점 시스템 변수 — 값은 그 좌표계 원점의 기계 좌표(hartwiginc 「the Z zero offset from the zero set mode」), 번호 없으면 지금 좌표계, [n]이면 n번(G15 Hn)
  'Okuma 작업 원점 VZOFX·VZOFY·VZOFZ = G10 L2 = 옮긴 길(533차)': [
    oku('G15 H1 G0 X10 Y10\nG1 X20 F100\nY30'),
    oku('G15 H1\nG10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X10 Y10 Z0\nG15 H2\nG0 X0 Y0\nG1 X10 F100\nY20\nG15 H1'),
    oku('G15 H1\nVZOFX=0 VZOFY=0 VZOFZ=0\nVZOFX[2]=10 VZOFY[2]=10 VZOFZ[2]=0\nG15 H2\nG0 X0 Y0\nG1 X10 F100\nY20\nG15 H1'),
    oku('G15 H1\nVZOFX[1]=0 VZOFY[1]=0 VZOFZ[1]=0\nVZOFX[2]=4 VZOFY[2]=4 VZOFZ[2]=0\nG15 H2\nVZOFX=VZOFX+6 VZOFY=VZOFY*2.5\nG0 X0 Y0\nG1 X10 F100\nY20\nG15 H1'),
  ],
  // 533차: Haas 거울 G101(켜기)·G100(끄기) — 적은 축을 작업 원점에서 뒤집고 축 값은 뜻이 없다(Haas G 코드 설명 — 검색 요지). 축 없는 G101·G100은 아무것도 하지 않음
  'Haas G101·G100 = G51.1 X0·G50.1 = 뒤집어 쓴 길(533차)': [
    haas('G0 X-10 Y0\nG1 X-20 Y10 F100\nG3 X-30 Y10 R5\nG0 X10'),
    haas('G51.1 X0\nG0 X10 Y0\nG1 X20 Y10 F100\nG2 X30 Y10 R5\nG50.1 X0\nG0 X10'),
    haas('G101 X0.\nG0 X10 Y0\nG1 X20 Y10 F100\nG2 X30 Y10 R5\nG100 X0.\nG0 X10'),
    haas('G101 X5.\nG0 X10 Y0\nG1 X20 Y10 F100\nG2 X30 Y10 R5\nG100 X7.\nG0 X10'),
    haas('G101 X0. Y0.\nG100 Y0.\nG0 X10 Y0\nG1 X20 Y10 F100\nG2 X30 Y10 R5\nG100 X0.\nG101\nG0 X10'),
    haas('G101\nG100\nG0 X-10 Y0\nG1 X-20 Y10 F100\nG3 X-30 Y10 R5\nG0 X10'),
  ],
  // 534차: Haas G12·G13 원형 포켓은 중심에서 +X로 나가 한 바퀴 돌고 중심으로 돌아오는 G1·G2/G3과 같은 길 — 좌표 변환도 그 길에 건다(공구 반지름 D1 = 0)
  'Haas G12 원형 포켓 = 풀어 쓴 길, 거울 G101·G51.1 아래(534차)': [
    haas('G10 L12 P1 R0\nG0 X-20 Y10\nG1 Z-1 F100\nX-25\nG3 X-25 Y10 I5 J0\nG1 X-20'),
    haas('G10 L12 P1 R0\nG101 X0.\nG0 X20 Y10\nG1 Z-1 F100\nX25\nG2 X25 Y10 I-5 J0\nG1 X20\nG100 X0.'),
    haas('G10 L12 P1 R0\nG101 X0.\nG0 X20 Y10\nG12 I5 D1 Z-1 F100\nG100 X0.'),
    haas('G10 L12 P1 R0\nG51.1 X0\nG0 X20 Y10\nG12 I5 D1 Z-1 F100\nG50.1 X0'),
  ],
  'Haas G13 원형 포켓 = 풀어 쓴 길, 회전 G68 아래(534차)': [
    haas('G10 L12 P1 R0\nG0 X-10 Y20\nG1 Z-1 F100\nY25\nG3 X-10 Y25 I0 J-5\nG1 Y20'),
    haas('G10 L12 P1 R0\nG68 X0 Y0 R90\nG0 X20 Y10\nG1 Z-1 F100\nX25\nG3 X25 Y10 I-5 J0\nG1 X20\nG69'),
    haas('G10 L12 P1 R0\nG68 X0 Y0 R90\nG0 X20 Y10\nG13 I5 D1 Z-1 F100\nG69'),
  ],
  'Haas G12 원형 포켓 = 풀어 쓴 길, 배율 G51 아래(534차)': [
    haas('G10 L12 P1 R0\nG0 X40 Y20\nG1 Z-7 F100\nX50\nG2 X50 Y20 I-10 J0\nG1 X40'),
    haas('G10 L12 P1 R0\nG51 X0 Y0 P2\nG0 X20 Y10\nG1 Z-1 F100\nX25\nG2 X25 Y10 I-5 J0\nG1 X20\nG50'),
    haas('G10 L12 P1 R0\nG51 X0 Y0 P2\nG0 X20 Y10\nG12 I5 D1 Z-1 F100\nG50'),
  ],
  // 535차: G150 G41 D의 공구 중심 길도 G41/G42·G12·G13처럼 공구 반지름(D1 = 1)은 배율을 받지 않는다 — 포켓·층·K는 배율을 받아 두 배로 적은 G150과 같은 길
  'Haas G150 G41 D = 두 배로 적은 G150, 배율 G51 아래(535차)': [
    haas('G10 L12 P1 R1\nG0 X20 Y20\nG150 X20 Y20 P100 Z-2 Q2 R2 J10 K1 G41 D1 F100\nG40', 'N100 G1 Y40\nX0\nY0\nX40\nY40\nX20\nM99\n'),
    haas('G10 L12 P1 R1\nG51 X0 Y0 Z0 P2\nG0 X10 Y10\nG150 X10 Y10 P100 Z-1 Q1 R1 J5 K0.5 G41 D1 F100\nG40\nG50', 'N100 G1 Y20\nX0\nY0\nX20\nY20\nX10\nM99\n'),
  ],
  '방언 넷의 같은 길': [
    mill('G1 Z-1 F100\nX10\nG2 X20 Y10 I10 J0'),
    emc('G1 Z-1 F100\nX10\nG2 X20 Y10 R10'),
    sie('G1 Z-1 F100\nX10\nG2 X20 Y10 CR=10'),
    din(['G01 Z-1 F100', 'X+10', 'G02 X+20 Y+10 R+10']),
    din(['G1 Z-1 F100', 'G91 X10', 'G90 G2 X20 Y10 I+20 J+0']),
  ],
};

describe('② 같은 길을 다른 명령으로 적어도 공구 경로가 같다', () => {
  it.each(Object.entries(SAME))('%s', (_, [first, ...rest]) => {
    const want = path(first!);
    expect((want.kind as number[]).length).toBeGreaterThan(2);
    rest.forEach((t, i) => expect({ '몇째 꼴': i + 2, ...path(t) }).toEqual({ '몇째 꼴': i + 2, ...want }));
  });
});

// ───────────────────────── ③ 찾아 고친 해석 ─────────────────────────
const holes = (p: NcProgram): number[][] => Array.from({ length: p.holes.count }, (_, i) => [...list(p.holes.bottom.subarray(3 * i, 3 * i + 3), 3), r(p.holes.top[3 * i + 2]!)]);
const ends = (p: NcProgram): string[] => Array.from({ length: p.moves.count }, (_, i) => `${['G0', 'G1', 'G2', '드릴'][p.moves.kind[i]!]} ${list(p.moves.points.subarray(3 * i + 3, 3 * i + 6), 3).join(' ')}`);

describe('③-1 판별: 같은 프로그램은 적는 꼴과 상관없이 같은 형식·방식으로', () => {
  it('붙여 쓴 Fanuc 선반 프로그램을 선반으로 읽는다(전에는 밀링 — X 지름이 두 배로 그려지고 G71이 없었음)', () => {
    const text = SEEDS.find((s) => s.name === 'lathe-plain.nc')!.text.replace(/ /g, '');
    const p = program(text);
    expect([p.lathe, p.latheSystem, r(p.moves.points[0]!), p.warnings]).toEqual([true, 'A', 26, program(SEEDS.find((s) => s.name === 'lathe-plain.nc')!.text).warnings]);
  });
  it('BOM이 있는 KDT XML을 앱이 연다(전에는 「WangShi PGI·KDT XML이 아닌 XML 파일입니다」)', () => {
    const { text } = NC_SEEDS.find((s) => s.name === 'seed.xml')!;
    const bytes = enc.encode(`\ufeff${text}`);
    expect(checkNcInput('a.xml', bytes)).toEqual({ ok: true, kind: 'xml' });
    expect(parseForView('a.xml', bytes).scene.lines.length).toBe(parseForView('a.xml', enc.encode(text)).scene.lines.length);
  });
  it('확장자 없는 이름(O0012)의 붙여 쓴 프로그램도 연다(전에는 「NC 프로그램으로 보이지 않습니다」) — 부품 목록은 전과 같이 열지 않는다', () => {
    const tight = SEEDS.find((s) => s.name === 'lathe-plain.nc')!.text.replace(/ /g, '');
    expect(checkNcInput('O0012', enc.encode(tight))).toEqual({ ok: true, kind: 'gcode' });
    expect(checkNcInput('list.csv', enc.encode('BOLT M8X20 4\nBOLT M10X30 2\nM12X40Y1 1\nM16X50Z2 1\n')).ok).toBe(false);
  });
  it('밀링 프로그램은 붙여 써도 밀링 그대로, Sinumerik 이름 속 G70은 단위가 아니다', () => {
    expect(program(NC_SEEDS[0]!.text.replace(/ /g, '')).lathe).toBeFalsy();
    expect(program('DEF REAL XG70=1\nN10G71G90\nX10Y0\nG1X=XG70F100\nM30\n').units).toBe('mm');
    expect(program('DEF REAL A1=1\nN10G90G70\nG0X1Y0\nG1X2F10\nM30\n').units).toBe('inch');
  });
});

describe('③-2 고정 사이클의 남은 Z·R은 적은 때의 높이 그대로', () => {
  it('첫 구멍은 G90, 나머지는 G91 X… K·L로 잇는 꼴: 모든 구멍이 같은 바닥·R 높이(전에는 2번째부터 처음 높이 위 공중)', () => {
    for (const rep of ['K3', 'L3']) expect(holes(program(mill(`G99 G81 X0 Y0 R2. Z-5. F100\nG91 X10. ${rep}\nG90 G80`)))).toEqual([0, 10, 20, 30].map((x) => [x, 0, -5, 2]));
    // Haas(반복 L)·인치도
    expect(holes(program('O1 (HAAS)\nG20 G90\nG0 X0 Y0\nG43 H1 Z0.1\nG81 R0.1 Z-0.15 F3.0 G99\nG91 X0.5 L2\nG80\nG90 G0 Z1.\nM30\n'))).toEqual([0, 0.5, 1].map((x) => [x, 0, -0.15, 0.1]));
  });
  it('좌표 회전 아래·좌표계가 바뀐 뒤·한 값만 다시 적은 블록', () => {
    expect(holes(program(mill('G68 X0 Y0 R90\nG99 G83 X10 Y0 R2 Z-5 Q3 F100\nG91 X10\nG90 G80 G69')))).toEqual([[0, 10, -5, 2], [0, 20, -5, 2]]);
    // G91에서 Z만 다시 적으면 R 점에서 잰 깊이, G90으로 돌아와 R만 적으면 그 R과 앞 깊이
    expect(holes(program(mill('G99 G81 X0 Y0 R2 Z-5 F100\nG91 X10 Z-9\nG90 X20 R1\nX30 Z-4\nG80')))).toEqual([[0, 0, -5, 2], [10, 0, -7, 2], [20, 0, -8, 1], [30, 0, -4, 1]]);
  });
  it('LinuxCNC·Mach3은 남은 수를 블록의 거리 방식으로 읽는 그대로', () => {
    expect(holes(program(emc('G99 G81 X0 Y0 R2 Z-5 F100\nG91 X10\nG90 G80')))).toEqual([[0, 0, -5, 2], [10, 0, 2, 7]]);
  });
});

describe('③-3 Heidenhain CYCL CALL POS는 적은 자리에서 사이클을 부른다', () => {
  it('윗면 위면 작업 평면 먼저, 공구 축 좌표는 덧붙는 원점 이동, 블록의 F는 시작점까지만', () => {
    const p = program(tnc([C200, 'L Z+5 F700', 'CYCL CALL POS X+10 Y+20 Z+0 F300', 'CYCL CALL POS X+30 Y+20 Z-3 FMAX', 'L X+40']));
    expect(holes(p)).toEqual([[10, 20, -5, 2], [30, 20, -8, -1]]);
    expect(ends(p)).toEqual(['G0 0 0 5', 'G1 10 20 5', 'G0 10 20 2', '드릴 10 20 -5', 'G0 10 20 5', 'G0 30 20 5', 'G0 30 20 -1', '드릴 30 20 -8', 'G0 30 20 2', 'G1 40 20 2', 'G0 40 20 50']);
    expect([1, 3, 9].map((i) => p.moves.feed[i])).toEqual([300, 100, 700]);
  });
  it('윗면보다 아래면 안전 거리까지 올린 뒤 평면으로, 시작점을 받는 사이클은 그 자리에 더하고, 예전 사이클은 시작점 Z까지 간다', () => {
    expect(ends(program(tnc([C200, 'L Z-1 F700', 'CYCL CALL POS X+10 Y+20 Z+0 FMAX']))).slice(2, 5)).toEqual(['G0 0 0 2', 'G0 10 20 2', '드릴 10 20 -5']);
    const C230 = 'CYCL DEF 230 MULTIPASS MILLNG Q225=+0 Q226=+0 Q227=+0 Q218=+20 Q219=+10 Q240=2 Q206=150 Q207=500 Q209=150 Q200=2';
    const at = (call: string[]): number[][] => {
      const p = program(tnc([C230, ...call]));
      return [p.feedBounds!.min, p.feedBounds!.max].map((b) => list([b[0], b[1]], 2));
    };
    const [a0, a1] = at(['CYCL CALL']) as [number[], number[]];
    expect(at(['CYCL CALL POS X+30 Y+40 Z+0 FMAX'])).toEqual([[a0[0]! + 30, a0[1]! + 40], [a1[0]! + 30, a1[1]! + 40]]);
    const C1 = ['CYCL DEF 1.0 PECKING', 'CYCL DEF 1.1 SET UP 2', 'CYCL DEF 1.2 DEPTH -5', 'CYCL DEF 1.3 PECKG 5', 'CYCL DEF 1.4 DWELL 0', 'CYCL DEF 1.5 F100'];
    expect(holes(program(tnc([...C1, 'CYCL CALL POS X+10 Y+20 Z+2 FMAX'])))).toEqual([[10, 20, -5, 2]]);
  });
  it('DIN/ISO G79:G01 X Y Z도 같은 자리, 좌표 없는 G79는 전과 같이 지금 자리', () => {
    const D = 'G200 Q200=+2 Q201=-5 Q206=+100 Q202=+5 Q210=+0 Q203=+0 Q204=+5 Q211=+0';
    expect(holes(program(din([D, 'G79:G01 G90 X+10 Y+20 Z+0 F300', 'G00 X+30 Y+20', 'G79'])))).toEqual([[10, 20, -5, 2], [30, 20, -5, 2]]);
  });
  it('정의된 사이클이 없으면 전과 같이 알리고 그리지 않는다', () => {
    const p = program(tnc(['CYCL CALL POS X+10 Y+20 Z+0 FMAX']));
    expect([p.holes.count, p.warnings.some((w) => w.includes('정의된 드릴 사이클 없이 CYCL CALL'))]).toEqual([0, true]);
  });
});

// ───────────────────────── ④ 522차에 찾아 고친 해석 ─────────────────────────
const CORNERED = 'G71 U2. R1.\nG71 P10 Q20 U0.4 W0.1 F0.25\nN10 G0 X20.\nG1 Z-20. ,R2. F0.1\nX40. ,C3.\nN20 Z-30.\nG70 P10 Q20';
const UNROLLED = 'G71 U2. R1.\nG71 P10 Q20 U0.4 W0.1 F0.25\nN10 G0 X20.\nG1 Z-18. F0.1\nG2 X24. Z-20. R2.\nG1 X34.\nX40. Z-23.\nN20 Z-30.\nG70 P10 Q20';
const warns = (p: NcProgram): string[] => (p.warningItems ?? []).map((w) => w.text);

describe('④-1 블록 머리: 건너뛰기 표시와 블록 번호를 실행과 찾기가 같게 읽는다', () => {
  it('`/1 N99`로 가는 GOTO·M97·G71 P Q, `/O100` 부르기, `N5 o1 repeat`(전에는 「블록이 없음」으로 멈추거나 되풀이를 말없이 한 번만)', () => {
    const go = mill('N10 G1 Z-1 F100\nGOTO 99\nX50\nN99 X10');
    for (const head of ['/1 N99 ', '/1N99', ' /9\tN\t99 ', '/ N99 ']) expect(path(go.replace('N99 ', head))).toEqual(path(go));
    const sub = mill('M97 P99\nM98 P100', 'N99 G1 Z-1 F100\nM99\nO100\nG1 X10 F100\nM99\n');
    expect(path(sub.replace('N99', '/3 N99').replace('O100', '/O100'))).toEqual(path(sub));
    const rep = emc('G1 Z-1 F100\no1 repeat [3]\nG91 X5\nG90\no1 endrepeat');
    expect(path(rep.replace(/^o1/gm, 'N5 o1'))).toEqual(path(rep));
    expect(path(rep.replace(/^o1/gm, '/o1'))).toEqual(path(rep));
  });
  it('건너뛰기 스위치를 켜면 `/` 블록이 빠진다 — Heidenhain도 앱 설정 그대로(TOOL DEF만은 실행), PATTERN DEF의 숨긴 자리 /POS는 그대로', () => {
    const on = (text: string): NcProgram => {
      const p = parseNcFile('a.nc', enc.encode(text), parseOptions(null, { blockDelete: true }));
      if ('part' in p) throw new Error('판재 파일');
      return p.program;
    };
    const same = (a: NcProgram, b: NcProgram): void => expect([ends(a), warns(a)]).toEqual([ends(b), warns(b)]);
    const base = ['L Z-1 F100', 'L X+10', 'L Y+10'];
    const slashed = tnc(['L Z-1 F100', '/ L X+77', 'L X+10', '/CYCL DEF 7.0 DATUM SHIFT', '/CYCL DEF 7.1 Y+50', 'L Y+10']);
    same(on(slashed), program(tnc(base)));
    expect(ends(program(slashed))).toContain('G1 10 60 -1');
    same(on(din(['G01 Z-1 F100', 'X+10']).replace('*\nN50', '*\n/N45 X+77 *\nN50')), program(din(['G01 Z-1 F100', 'X+10'])));
    expect(on(tnc(['L Z-1 F100']).replace('3 TOOL CALL', '/3 TOOL DEF 1 L+0 R+4\n3 TOOL CALL')).tools[0]!.diameter).toBe(8);
    const pat = tnc([C200, 'PATTERN DEF ~', 'POS1(X+10 Y+10 Z+0) ~', '/POS2(X+20 Y+10 Z+0) ~', 'POS3(X+30 Y+10 Z+0)', 'CYCL CALL PAT FMAX']).replace(/^\d+ (?=\/?POS)/gm, '');
    for (const p of [program(pat), on(pat)]) expect(holes(p).map((h) => h[0])).toEqual([10, 30]);
  });
  it('소문자 DIN/ISO의 끝 블록 n99999 %이름이 끝이다(전에는 자기 자신을 부르는 CALL PGM으로 읽어 알림)', () => {
    const text = din(['G01 Z-1 F100', 'X+10']);
    expect([path(text.toLowerCase()), program(text.toLowerCase()).warnings]).toEqual([path(text), program(text).warnings]);
    // 뒤에 다른 글이 있어도 거기서 끝난다
    expect(ends(program(`${text.toLowerCase()}n10 g00 x+99 *\n`))).toEqual(ends(program(text)));
  });
});

describe('④-2 Heidenhain 이송', () => {
  const feeds = (body: string[], head = 'TOOL CALL 1 Z S3000 F500'): number[] => {
    const p = program(tnc([head, ...body]));
    return Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.kind[i] !== 0).map((i) => r(p.moves.feed[i]!, 1e3));
  };
  it('TOOL CALL의 F는 다음 F까지 쓰는 이송(전에는 이동에 F가 없으면 이송 0 — 「시간 계산에서 뺌」), F AUTO는 그 값으로 돌아간다', () => {
    expect(feeds(['L Z-1', 'L X+10', 'L X+20 F200', 'L X+30', 'L X+40 F AUTO', 'L X+50 FAUTO'])).toEqual([500, 500, 200, 200, 500, 500]);
    const p = program(tnc(['TOOL CALL 1 Z S3000 F500', 'L Z-1', 'L X+10']));
    expect([r(p.moves.time[2]!, 1e3), warns(p)]).toEqual([1.2, []]);
    // 새 TOOL CALL의 F가 앞 이동의 F를 대신하고, F 없는 TOOL CALL은 이송을 그대로 둔다
    expect(feeds(['L Z-1 F200', 'TOOL CALL 2 Z S1000 F700', 'L X+10', 'TOOL CALL 3 Z', 'L X+20'])).toEqual([200, 700, 700]);
    expect(Array.from(program(din(['T2 G17 S1000 F300', 'G01 Z-1', 'X+10'])).moves.feed.subarray(0, 2))).toEqual([300, 300]);
  });
  it('인치 프로그램의 F는 1/10 inch/min — 이동·TOOL CALL·RND·사이클 Q가 같은 단위, 밀리 프로그램은 그대로', () => {
    const inch = (t: string): NcProgram => program(t.replace('PGM A MM', 'PGM A INCH').replace('G71', 'G70'));
    const body = ['TOOL CALL 1 Z S3000 F400', 'L Z-1', 'L X+10 F500', 'RND R1 F100', 'L Y+10', 'L Z+5 FMAX', C200, 'CYCL CALL'];
    const p = inch(tnc(body));
    const q = program(tnc(body));
    expect(p.units).toBe('inch');
    const at = (g: NcProgram, k: number): number[] => Array.from({ length: g.moves.count }, (_, i) => i).filter((i) => g.moves.kind[i] !== 0).map((i) => r(g.moves.feed[i]!, 1e3) * k);
    expect(at(p, 10)).toEqual(at(q, 1));
    expect(at(p, 1)).toEqual([40, 50, 10, 50, 10]);
    // 1 inch를 50 inch/min으로 = 1.2초
    expect(r(program(tnc(['L Z-1 F100', 'L X+1 F500']).replace('PGM A MM', 'PGM A INCH')).moves.time[2]!, 1e3)).toBe(1.2);
    expect(r(inch(din(['G01 Z-1 F100', 'X+1 F500'])).moves.feed[1]!, 1e3)).toBe(50);
  });
});

describe('④-3 Fanuc·Haas 모서리 낱말 `,C`·`,R`과 선반 R·C·I·K', () => {
  it('선반 G71·G70 윤곽 안의 모서리도 풀어 쓴 윤곽과 같다(전에는 그 블록이 거친 깎기에서 말없이 빠짐)', () => {
    expect(path(lathe(CORNERED))).toEqual(path(lathe(UNROLLED)));
    expect(path(lathe(CORNERED.replace(',R2.', 'R2.').replace(',C3.', 'K-3.')))).toEqual(path(lathe(UNROLLED)));
  });
  it('C축을 쓰는 선반 프로그램의 C는 축, 두 축 이동·G0의 R은 모서리가 아니다', () => {
    const straight = lathe('G0 X20\nG1 Z-20 F0.2\nX40\nZ-30');
    const p = program(lathe('G0 C0\nG0 X20\nG1 Z-20 F0.2\nX40 C3.\nZ-30'));
    expect([ends(p), warns(p)]).toEqual([ends(program(straight)), ['회전축(A·B·C)은 무시함']]);
    expect(path(lathe('G0 X20 R5.\nG1 Z-20 F0.2\nX40\nZ-30'))).toEqual(path(straight));
  });
  it('쓸 수 없는 자리는 모서리 그대로 그리고 알린다, LinuxCNC에서는 전과 같이 읽을 수 없는 블록', () => {
    const w = (body: string): string[] => warns(program(mill(`G1 Z-1 F100\n${body}`)));
    expect(w('X20 ,R2\nG0 Y20')).toEqual([',R: 뒤 요소가 직선·원호 이송이 아닌 모서리는 그대로 그림']);
    expect(w('X20 ,C30\nY20')).toEqual([',C: 값이 앞뒤 요소보다 커서 모서리 그대로 그림']);
    expect(w('G0 X20 ,R2\nG1 Y20')).toEqual([',R: 급속·구멍 이동 뒤 모서리는 그대로 그림']);
    expect(warns(program(lathe(CORNERED.replace('N20 Z-30.', 'N20 Z-30. ,R1.')))).filter((t) => t.startsWith(',R'))).toEqual([',R: 뒤 요소가 직선·원호 이송이 아닌 모서리는 그대로 그림']);
    expect(warns(program(emc('G1 Z-1 F100\nX20 ,R2')))).toEqual(["읽을 수 없는 블록 — 알 수 없는 글자 ','"]);
  });
  it('소수점 없는 값 = 최소 입력 단위를 켜면 `,R2000`은 2 mm', () => {
    const at = (body: string, o: NcOpenOptions): string[] => {
      const p = parseNcFile('a.nc', enc.encode(mill(body)), parseOptions(null, o));
      return 'part' in p ? [] : ends(p.program).slice(0, -1);
    };
    expect(at('G1 Z-1. F100\nX20. ,R2000\nY20. ,C3000\nX0', { integerUnits: true })).toEqual(at('G1 Z-1. F100\nX20. ,R2.\nY20. ,C3.\nX0', {}));
  });
});

describe('④-4 Heidenhain 식 함수는 괄호 없이 바로 뒤 값에 쓴다', () => {
  it('설명서의 예(TNC 410 사용 설명서 232~233쪽)와 차례 — 함수·거듭제곱이 먼저, 곱셈, 덧셈', () => {
    const x = (expr: string): number => {
      const p = program(tnc([`Q1 = ${expr}`, 'L Z-1 F100', 'L X+Q1']));
      return p.warnings.length ? NaN : r(p.moves.points[3 * p.moves.count - 3]!);
    };
    const cases: [string, number][] = [['SQ 5', 25], ['SQRT 25', 5], ['10 * SIN 30', 5], ['COS 60', 0.5], ['TAN 45', 1], ['ASIN 0.5', 30], ['ACOS 0.5', 60], ['ATAN 1', 45], ['LN EXP 2', 2], ['LOG 1000', 3], ['NEG 4', -4], ['INT 42.9', 42], ['INT -1.5', -1], ['ABS -22', 22], ['FRAC 23.25', 0.25], ['SGN 0', 1], ['SGN -3', -1], ['5 * 3 + 2 * 10', 35], ['SQ 10 - 3^3', 73], ['SQRT (9 + 16) * 2', 10], ['SIN(30) + 1', 1.5]];
    expect(cases.map(([e]) => [e, x(e)])).toEqual(cases);
  });
  it('깊게 이어 쓴 함수는 읽을 수 없는 블록으로 알린다(호출 넘침 없이)', () => {
    expect(warns(program(tnc([`Q1 = ${'ABS '.repeat(50_000)}1`, 'L Z-1 F100'])))).toEqual([expect.stringMatching(/^읽을 수 없는 블록 — /)]);
  });
});

// ───────────────────────── ⑤ 같은 길의 가공 시간 ─────────────────────────
/** 자리·종류·시간만(이송 값은 단위가 달라 뺌). 인치는 mm로 */
const timed = (p: NcProgram): Record<string, unknown> => {
  const m = p.moves;
  const k = p.units === 'inch' ? 25.4 : 1;
  return { kind: Array.from(m.kind.subarray(0, m.count)), points: Array.from({ length: 3 * (m.count + 1) }, (_, i) => r(m.points[i]! * k, 1e3)), time: list(m.time, m.count, 1e3), warnings: warns(p) };
};
const opened = (text: string, o: NcOpenOptions): NcProgram => {
  const p = parseNcFile('a.nc', enc.encode(text), parseOptions(null, o));
  if ('part' in p) throw new Error('판재 파일');
  return p.program;
};
const emcL = (body: string): string => `(LINUXCNC)\nG21 G18 G90 G7 G40\nG97 S800 M3\nG0 X50 Z2\n${body}\nG0 X100 Z100\nM2\n`;
/** 524차: Sinumerik 선반(다른 Sinumerik 표지 없이 DIAMON만) */
const sieL = (body: string): string => `G18 G90 G71 G40 DIAMON\nT1 D1\nG97 S800 M3\nG0 X50 Z2\n${body}\nG0 X100 Z100\nM30\n`;
const CUT = (f: string): string => `G1 Z-1 ${f}\nX100\nG2 X120 Y0 `;
const TAP = (def: string): string[] => ['L X+10 R0 FMAX', def, 'CYCL CALL'];
const THREAD76 = 'G76 P020060 Q100 R0.05\nG76 X47 Z-20 P1000 Q500 F1.5';
/** 525차: Heidenhain 201 리밍(Q206 들어가는 이송, Q208 나오는 이송) */
const C201 = (q206: string, q208: string): string => `CYCL DEF 201 REAMING Q200=+2 Q201=-10 Q206=${q206} Q211=0 Q208=${q208} Q203=+0 Q204=+5`;
/** 527차: din과 같은 머리·끝의 Heidenhain 평문 */
const tncDin = (body: string[]): string => ['BEGIN PGM A MM', 'TOOL CALL 1 Z S3000', 'L X+0 Y+0 Z+5 R0 FMAX M3', ...body, 'L Z+50 FMAX', 'END PGM A MM'].map((s, i) => `${i} ${s}\n`).join('');
const DWELL9 = (v: string): string[] => ['CYCL DEF 9.0 DWELL TIME', `CYCL DEF 9.1 DWELL ${v}`];
/** 535차: TOOL CALL 앞의 휴지 사이클 9 */
const PRE_DWELL_TNC = ['BEGIN PGM A MM', ...DWELL9('2'), 'TOOL CALL 1 Z S3000', 'L X+10 Y+0 Z+5 R0 FMAX M3', 'L Z-1 F100', 'END PGM A MM'].map((s, i) => `${i} ${s}\n`).join('');
/** 526차: Heidenhain 202 보링(Q214 비키는 방향, Q336 주축 각) */
const C202 = (q206: string, q208: string, q214: string, q336 = '+0'): string =>
  `CYCL DEF 202 BORING Q200=+2 Q201=-10 Q206=${q206} Q211=0 Q208=${q208} Q203=+0 Q204=+5 Q214=${q214} Q336=${q336}`;

const TIMES: Record<string, string[]> = {
  '분당 = 회전당 = 역시간 이송': [
    mill(`${CUT('F600')}R10`),
    mill(`G94 ${CUT('F600')}I10`),
    mill(`G95 ${CUT('F0.2')}R10\nG94`),
    mill(`G93 ${CUT('F100').replace('X100', 'X100 F6')}R10 F19.0985932\nG94`),
    emc(`G95 ${CUT('F0.2')}R10\nG94`),
    sie(`${CUT('F600')}CR=10`),
    sie(`G95 ${CUT('F0.2')}CR=10\nG94`),
    sie(`G93 ${CUT('F100').replace('X100', 'X100 F6')}CR=10 F19.0985932\nG94`),
  ],
  'Heidenhain F = FU(회전당) = M136 = TOOL CALL·FAUTO': [
    tnc(['L Z-1 F600', 'L X+100', 'L Y+10']),
    tnc(['L Z-1 FU0.2', 'L X+100', 'L Y+10']),
    tnc(['Q1 = 0.2', 'L Z-1 F0.2 M136', 'L X+100 FUQ1', 'L Y+10 M137']),
    tnc(['L Z-1 F0.2 M136', 'L X+100', 'L Y+10 F600 M137']),
    tnc(['TOOL CALL 1 Z S3000 FU0.2', 'L Z-1', 'L X+100 F600', 'L Y+10 FAUTO']),
    tnc(['TOOL CALL 1 Z S3000 F600', 'L Z-1 FU0.2', 'L X+100 F AUTO', 'L Y+10']),
    tnc(['TOOL CALL 1 Z S1500 FU0.2', 'TOOL CALL 1 Z S3000', 'L Z-1', 'L X+100', 'L Y+10']),
  ],
  'Heidenhain 드릴 이송 Q206 = FU = FAUTO, 앞의 FU와 상관없이 분당': [
    tnc([...TAP(C200.replace('+100', '600')), 'L X+20 F600']),
    tnc([...TAP(C200.replace('+100', 'FU0.2')), 'L X+20 F600']),
    tnc(['TOOL CALL 1 Z S3000 FU0.2', ...TAP(C200.replace('+100', 'FAUTO')), 'L X+20 FAUTO']),
    tnc([C200.replace('+100', '600'), 'L X+10 R0 FMAX FU0.2 M99', 'L X+20']),
    tnc([C200.replace('+100', '600'), 'CYCL CALL POS X+10 Y+0 Z+0 FMAX FU0.1', 'L X+20 FU0.2']),
  ],
  '휴지 G4 X·P·U(소수점 없는 P는 ms)': [
    mill('G1 Z-1 F600\nG4 X1.5\nX10'),
    mill('G1 Z-1 F600\nG4 P1500\nX10'),
    mill('G1 Z-1 F600\nG4 P1.5\nX10'),
    mill('G1 Z-1 F600\nG4 U1.5\nX10'),
    emc('G1 Z-1 F600\nG4 P1.5\nX10'),
    sie('G1 Z-1 F600\nG4 F1.5\nX10'),
    sie('G1 Z-1 F600\nG4 S75\nX10'),
  ],
  // 527차: TNC 410 사용 설명서 8.9절 190쪽 「DWELL TIME (Cycle 9)」·ISO 설명서 8.10절 311쪽 「DWELL TIME (Cycle G04)」 — 예 `CYCL DEF 9.1 DWELL 1.5`·`G04 F1.5`
  'Heidenhain 휴지 사이클 9 = DIN/ISO G04(527차)': [
    din(['G01 Z-1 F100', 'G04 F1.5', 'X+10']),
    tncDin(['L Z-1 F100', ...DWELL9('1.5'), 'L X+10']),
    tncDin(['Q1 = 1.5', 'L Z-1 F100', ...DWELL9('Q1'), 'L X+10']),
    tncDin(['L Z-1 F100', ...DWELL9('+1'), ...DWELL9('0.5'), 'L X+10']),
  ],
  '선반 회전당 G99 = 분당 G98': [lathe('G1 X40 F0.2\nZ-20\nG90 X30 Z-20\nX25'), lathe('G98 G1 X40 F160\nZ-20\nG90 X30 Z-20\nX25'), lathe('G1 X40 F0.2\nG98 Z-20 F160\nG99 G90 X30 Z-20 F0.2\nG98 X25 F160')],
  // 525차: G96·G97·G50도 G18도 없이 G99(또는 G98)·T0101만 있는 선반 프로그램도 같은 선반(전에는 밀링 — F0.2가 mm/분)
  '선반 판별은 G97·G18이 없어도(525차)': [
    lathe('G1 X40 F0.2\nZ-20\nG90 X30 Z-20\nX25'),
    lathe('G1 X40 F0.2\nZ-20\nG90 X30 Z-20\nX25').replace('G97 S800', 'S800'),
    lathe('G1 X40 F0.2\nZ-20\nG90 X30 Z-20\nX25').replace('G97 S800', 'S800').replace(' G18', ''),
    lathe('G98 G1 X40 F160\nZ-20\nG90 X30 Z-20\nX25').replace('G97 S800', 'S800').replace(' G18 G40 G99', ' G40'),
  ],
  '나사 이송은 분당·회전당과 상관없이 리드(523차)': [
    lathe('G32 Z-20 F1.5\nZ-25\nG0 X50'),
    lathe('G98 G32 Z-20 F1.5\nZ-25\nG0 X50'),
    lathe('G98 G33 Z-20 F1.5\nW-5\nG0 X50'),
    lathe('G98 G1 X50 F200\nG32 Z-20 F1.5\nZ-25\nG0 X50'),
    lathe('G1 Z-20 F1.5\nZ-25\nG0 X50'),
    emcL('F100\nG33 Z-20 K1.5\nZ-25\nG0 X50'),
    emcL('G95 G1 Z-20 F1.5\nZ-25\nG0 X50'),
  ],
  '나사 사이클 G92·G76, 분당에서도 리드(523차)': [lathe(`G92 X48 Z-20 F1.5\nX47\n${THREAD76}`), lathe(`G98 G92 X48 Z-20 F1.5\nX47\n${THREAD76}`)],
  'LinuxCNC G76은 P가 리드(523차)': ['F1.5 G95', 'F100', 'F100 G95'].map((f) => emcL(`${f}\nG76 P1.5 Z-20 I-1 J0.2 K1 R1 H0 L2 E1`)),
  'Fanuc 밀링·Siemens G33과 G331·G332 = 피치 × 회전수(523차)': [
    sie('G1 Z-10 F3000\nG1 Z5'),
    sie('F100\nG331 Z-10 K1 S3000\nG332 Z5 K1'),
    sie('G331 Z-10 K-1\nG332 Z5'),
    mill('G95 G1 Z-10 F1\nZ5\nG94'),
  ],
  '탭 사이클 = 피치 × 회전수(523차)': [
    mill('G84 X10 Y0 Z-10 R2 F3000\nG80'),
    mill('G95 G84 X10 Y0 Z-10 R2 F1\nG94 G80'),
    emc('G84 X10 Y0 Z-10 R2 F3000\nG80'),
    sie('F100\nG0 X10\nCYCLE84(5,0,2,-10,,0,3,,1,0,3000,3000)'),
    sie('G0 X10\nCYCLE84(5,0,2,-10,,0,3,6,,0,3000)'),
    sie('F100\nG0 X10\nCYCLE840(5,0,2,-10,,0,4,3,0,,1)'),
    sie('F3000\nG0 X10\nCYCLE840(5,0,2,-10,,0,4,3,0)'),
  ],
  'Heidenhain 탭 207·209·17 = 206·2(523차)': [
    tnc(TAP('CYCL DEF 206 TAPPING NEW Q200=+2 Q201=-10 Q206=3000 Q211=0 Q203=+0 Q204=+5')),
    tnc(TAP('CYCL DEF 207 RIGID TAPPING NEW Q200=+2 Q201=-10 Q239=+1 Q203=+0 Q204=+5')),
    tnc(['L X+10 R0 FMAX F100', 'CYCL DEF 209 TAPPING W/ CHIP BRKG Q200=+2 Q201=-10 Q239=-1 Q203=+0 Q204=+5 Q257=0 Q256=0 Q336=0', 'CYCL CALL']),
  ],
  '주속 일정 G96 = 그 지름의 회전수 G97': [
    lathe('G97 S1273.2395447\nG1 X50 Z-20 F0.2\nG97 S800\nG0 X50'),
    lathe('G50 S2000\nG96 S200\nG1 X50 Z-20 F0.2\nG97 S800\nG0 X50'),
    lathe('G50 S1273.2395447\nG96 S900\nG1 X50 Z-20 F0.2\nG97 S800\nG0 X50'),
    emcL('G96 D2000 S200\nG95 G1 X50 Z-20 F0.2\nG97 S800\nG0 X50'),
    sieL('G96 S200 LIMS=2000\nG1 X50 Z-20 F0.2\nG97 S800\nG0 X50'),
    // 527차: LIMS=·DIAMON이 없어도 G96이면 선반(전에는 밀링 — F0.2가 mm/분이라 22 mm에 6,600초)
    sieL('G96 S200\nG1 X50 Z-20 F0.2\nG97 S800\nG0 X50').replace(' G71', '').replace(' DIAMON', ''),
    sieL('G96 S200\nG1 X50 Z-20 F0.2\nG97 S800\nG0 X50').replace(' DIAMON', '').replace('T1 D1', 'T="ROUGH" D1'),
  ],
  // 528차: SINUMERIK 840D sl Fundamentals 7.3절 89쪽 — G962는 주속 일정 + 이송 방식 그대로(「feedrate type G94 or G95」), G971 뒤 S는 다시 회전수(분당 이송은 검색 요지).
  // 지름 50에서 S200 = 1273.24rpm이라 F0.2 mm/회전 = F254.648 mm/분, S800에서 F0.1 mm/회전 = F80 mm/분
  'G961·G962 = G96, G971 = G97(528차)': [
    sieL('G96 S200 LIMS=2000\nG1 X50 Z-20 F0.2\nG97 S800\nG1 X40 F0.1'),
    sieL('G95 G962 S200 LIMS=2000\nG1 X50 Z-20 F0.2\nG97 S800\nG1 X40 F0.1'),
    sieL('G961 S200 LIMS=2000\nG1 X50 Z-20 F254.6479089\nG971 S800\nG1 X40 F80'),
    sieL('G94 G962 S200 LIMS=2000\nG1 X50 Z-20 F254.6479089\nG971 S800\nG1 X40 F80'),
    // DIAMON·LIMS= 없이 G961만 있어도 선반
    sieL('G961 S200\nG1 X50 Z-20 F254.6479089\nG971 S800\nG1 X40 F80').replace(' DIAMON', '').replace('T1 D1', 'T="ROUGH" D1'),
  ],
  // 529차: Fundamentals 7.3절 89쪽 — G972는 주속 일정 끄기 + 이송 방식 그대로(「feedrate type G94 or G95」), G973은 회전수 한도를 켜지 않고 끄기(이송 방식은 글에 없어 G97처럼 그대로)
  'G972·G973 = G97(529차)': [
    sieL('G96 S200 LIMS=2000\nG1 X50 Z-20 F0.2\nG97 S800\nG1 X40 F0.1'),
    sieL('G96 S200 LIMS=2000\nG1 X50 Z-20 F0.2\nG972 S800\nG1 X40 F0.1'),
    sieL('G96 S200 LIMS=2000\nG1 X50 Z-20 F0.2\nG973 S800\nG1 X40 F0.1'),
    sieL('G961 S200 LIMS=2000\nG1 X50 Z-20 F254.6479089\nG972 S800\nG1 X40 F80'),
  ],
  // 531차: 840D sl NC programming(12/2019) 4.3.15절 1252쪽 G 무리 15(이송 방식) 표 — G97·G973은 회전당, G971은 분당, G942·G952는 주속 일정·회전수를 그대로 두고 분당·회전당.
  // S800에서 F0.2 mm/회전 = F160 mm/분
  'G94 … G97·G973·G952 = G95, G971·G942 = G94(531차)': [
    sieL('G95\nG1 X50 Z-20 F0.2'),
    sieL('G94 F100\nG97 S800\nG1 X50 Z-20 F0.2'),
    sieL('G961 S200 LIMS=2000\nG97 S800\nG1 X50 Z-20 F0.2'),
    sieL('G94 F100\nG973 S800\nG1 X50 Z-20 F0.2'),
    sieL('G94 F100\nG952\nG1 X50 Z-20 F0.2'),
    sieL('G94\nG1 X50 Z-20 F160'),
    sieL('G971 S800\nG1 X50 Z-20 F160'),
    sieL('G95\nG942\nG1 X50 Z-20 F160'),
  ],
  'CYCLE85의 RFF·Heidenhain 201의 Q208이 0·없음 = 들어가는 이송 그대로, 사이클 뒤 F는 앞 F(525차)': [
    sie('G0 X10 Y0\nCYCLE85(5,0,2,-10,,0,300,300)\nG1 X20 F600'),
    sie('F300\nG0 X10 Y0\nCYCLE85(5,0,2,-10,,0)\nG1 X20 F600'),
    sie('F600\nG0 X10 Y0\nCYCLE85(5,0,2,-10,,0,300)\nG1 X20'),
    sie('F600\nG0 X10 Y0\nCYCLE85(5,0,2,-10,,0,300,0)\nG1 X20'),
  ],
  'Heidenhain 201 Q208 = 0 → Q206(525차)': [
    tnc([...TAP(C201('+300', '+300')), 'L X+20 F600']),
    tnc([...TAP(C201('+300', '0')), 'L X+20 F600']),
    tnc([...TAP(C201('+300', '+0')), 'L X+20 F600']),
  ],
  'Heidenhain 보링 202(Q214 = 0 — 비키지 않음) = 리밍 201, Q336은 길을 바꾸지 않음(526차)': [
    tnc([...TAP(C201('+300', '+1200')), 'L X+20 F600']),
    tnc([...TAP(C202('+300', '+1200', '0')), 'L X+20 F600']),
    tnc([...TAP(C202('+300', '+1200', '0', '+90')), 'L X+20 F600']),
  ],
  'Heidenhain 202 Q208 = 0 → Q206(526차)': [tnc([...TAP(C202('+300', '+300', '0')), 'L X+20 F600']), tnc([...TAP(C202('+300', '0', '0')), 'L X+20 F600'])],
  'LinuxCNC G33.1 I1 = I 없음(525차)': [emc('G33.1 Z-10 K1.5\nG1 X10 F600'), emc('G33.1 Z-10 K1.5 I1\nG1 X10 F600'), emc('G33.1 Z-10 K1.5 I0\nG1 X10 F600')],
  '최고 회전수 G50 S = Sinumerik LIMS= = LinuxCNC G96 D, 끝면 깎기 가운데서 닿아도(524차)': [
    lathe('G0 X50 Z0\nG50 S2000\nG96 S200\nG1 X0 F0.2\nG97 S800\nG0 X50'),
    sieL('G0 X50 Z0\nG96 S200 LIMS=2000\nG1 X0 F0.2\nG97 S800\nG0 X50'),
    sieL('LIMS=2000\nG94 G0 X50 Z0\nG96 S200\nG1 X0 F0.2\nG97 S800\nG0 X50'),
    emcL('G0 X50 Z0\nG96 D2000 S200\nG95 G1 X0 F0.2\nG97 S800\nG0 X50'),
  ],
};

describe('⑤ 같은 길은 적는 꼴과 상관없이 같은 시간이 걸린다', () => {
  it.each(Object.entries(TIMES))('%s', (_, [first, ...rest]) => {
    const want = timed(program(first!));
    expect((want.time as number[]).some((t) => t > 0)).toBe(true);
    rest.forEach((t, i) => expect({ '몇째 꼴': i + 2, ...timed(program(t)), warnings: 0 }).toEqual({ '몇째 꼴': i + 2, ...want, warnings: 0 }));
  });
  it('인치 프로그램도 같은 시간(급속 속도를 정하면 급속까지), 공구 교환 시간은 그만큼 더', () => {
    const n = (v: number): string => (v / 25.4).toFixed(8);
    const inch = (f: string, f2 = '', f3 = ''): string => mill(`${f.startsWith('G') ? f : `G94 ${f}`} G1 Z${n(-1)}\nX${n(100)}${f2}\nG2 X${n(120)} Y0 R${n(10)}${f3}\nG94`).replace('G21', 'G20').replace('Z5\n', `Z${n(5)}\n`).replace('Z50', `Z${n(50)}`);
    const at = { machine: { rapidFeedMm: 5000, toolChangeSec: 7 } };
    const want = timed(opened(mill(`${CUT('F600')}R10`), at));
    for (const t of [inch(`F${n(600)}`), inch(`G95 F${n(0.2)}`), inch('G93 F100', ' F6', ' F19.0985932')]) expect(timed(opened(t, at))).toEqual(want);
    expect(opened(mill(`${CUT('F600')}R10`), at).stats.time - opened(mill(`${CUT('F600')}R10`), { machine: { rapidFeedMm: 5000 } }).stats.time).toBeCloseTo(7, 6);
  });
  it('예상 시간 = 재생 시계의 끝 = 이송·급속·휴지·공구 교환의 합 = 공구마다의 시간 + 공구 교환', () => {
    const seeds = SEEDS.filter((s) => !('part' in read(s.name, s.text))).map((s) => s.text);
    // 535차: 공구를 부르기 전 휴지(G4·사이클 9 — 「공구 없음」 줄)
    const texts = [
      ...seeds,
      ...Object.values(SAME).flat(),
      ...Object.values(TIMES).flat(),
      'O1\nG21 G90\nT1 M6\nS1000 M3\nG4 X3.\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG4 P500\nM30\n',
      'O1\nG21 G90\nG4 X2.\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nM30\n',
      PRE_DWELL_TNC,
    ];
    for (const o of [{}, { machine: { toolChangeSec: 7, dogleg: true, rapidFeedMm: 3000 } }, { rotary: true }]) {
      for (const text of texts) {
        const p = opened(text, o);
        const line = ncTimeline(p);
        const s = p.stats;
        const feed = Array.from(p.moves.time.subarray(0, p.moves.count)).reduce((a, t, i) => a + (p.moves.kind[i] !== 0 ? t : 0), 0);
        const got = [line[line.length - 1] ?? 0, s.feedTime + s.rapidTime + s.dwellTime + s.toolChangeTime, p.tools.reduce((a, t) => a + t.time, s.toolChangeTime)];
        got.forEach((v) => expect([text, r(v / Math.max(1, s.time), 1e5)]).toEqual([text, r(s.time / Math.max(1, s.time), 1e5)]));
        if (!s.dwellTime && !s.toolChangeTime) expect([text, r(feed / Math.max(1, s.feedTime), 1e5)]).toEqual([text, r(s.feedTime / Math.max(1, s.feedTime), 1e5)]);
      }
    }
  });
});

// ───────────────────────── ⑥ 523차에 찾아 고친 해석 ─────────────────────────
describe('⑥-1 작업 좌표계를 고르기 전의 자리는 G54', () => {
  const X = (text: string, o: NcOpenOptions = {}): [number[], string[]] => {
    const p = opened(text, o);
    return [Array.from({ length: p.moves.count + 1 }, (_, i) => r(p.moves.points[3 * i]!, 1e3)), warns(p)];
  };
  const go = (pre: string, g10: string, post = ''): string => `O1\nG21 G17 G90\nS1000 M3\n${pre}G0 X1 Y0 Z5\nG1 X2 F100\n${g10}G55 X3\n${post}M30\n`;
  const SAME_AS = 'G55 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림';
  const ZERO = 'G54 오프셋 값을 몰라 0으로 보고 G55 값만큼 옮겨 그림';
  const SAME_YZ = 'G55 Y·Z 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림';
  it('값이 하나도 없으면 같은 원점으로 그리고 알린다 — `G54`를 적은 것과 같게(전에는 알림 없이 겹침)', () => {
    for (const pre of ['', 'G54\n']) expect(X(go(pre, ''))).toEqual([[1, 2, 3], [SAME_AS]]);
  });
  it('둘 다 있으면 차이만큼(알림 0), 하나만 있으면 모르는 쪽을 알린다', () => {
    for (const pre of ['', 'G54\n']) {
      expect(X(go(`G10 L2 P1 X10 Y0 Z0\nG10 L2 P2 X110 Y0 Z0\n${pre}`, ''))).toEqual([[1, 2, 103], []]);
      expect(X(go(pre, 'G10 L2 P2 X100 Y0 Z0\n'))).toEqual([[1, 2, 103], [ZERO]]);
      // 557차: 적지 않은 축은 그 축 이름과 함께 알린다(전에는 0으로 보고 말없이)
      expect(X(go(`G10 L2 P1 X10\nG10 L2 P2 X110\n${pre}`, ''))).toEqual([[1, 2, 103], [SAME_YZ]]);
      expect(X(go(pre, 'G10 L2 P2 X100\n'))).toEqual([[1, 2, 103], [SAME_YZ, ZERO]]);
      // 기준(G54) 값만 있으면 알림 글대로 같은 원점 — 전에는 그 값만큼 거꾸로 옮겨졌다(3 → -7)
      expect(X(go(`G10 L2 P1 X10\n${pre}`, ''))).toEqual([[1, 2, 3], [SAME_AS]]);
    }
    // 지금 자리에서 잰 값(L20)은 G54를 몰라도 차이를 안다
    expect(X(go('', 'G10 L20 P2 X0 Y0 Z5\n'))).toEqual([[1, 2, 5], []]);
    // 고른 뒤에 적어도, 앱 설정의 G54 원점도
    expect(X(go('', '', 'G10 L2 P2 X100 Y0 Z0\nX3\n'))).toEqual([[1, 2, 3, 103], [SAME_AS, ZERO]]);
    expect(X(go('', 'G10 L2 P2 X100 Y0 Z0\n'), { machine: { offsetMm: [40, 0, 0] } })).toEqual([[1, 2, 63], []]);
  });
  it('고르기 전에 기계 좌표·증분·G28만 있으면 처음 고른 좌표계가 기준 그대로, Sinumerik도', () => {
    const first = (pre: string): [number[], string[]] => X(`O1\nG21 G17 G90\nS1000 M3\n${pre}G90 G55 G0 X1 Y0 Z5\nG1 X2 F100\nM30\n`, { machine: { offsetMm: [0, 0, -100] } });
    for (const pre of ['G53 G0 Z0\n', 'G91 G28 Z0\n', 'G28 G91 Z0\n']) expect([pre, first(pre)[1]]).toEqual([pre, []]);
    expect(X(sie('G55 G0 X1\nG1 X2 F100'))[1]).toEqual([]);
  });
});

describe('⑥-2 Heidenhain FU·FZ·M136', () => {
  const t = (body: string[]): [number[], string[]] => {
    const p = program(tnc(body));
    return [Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.kind[i] !== 0).map((i) => r(p.moves.time[i]!, 1e3)), warns(p)];
  };
  it('FZ는 날 수를 몰라 시간에서 빼고 알린다(전에는 앞 F 그대로, 말없이), 다음 F부터 다시 센다', () => {
    const FZ = '날당 이송 FZ는 날 수를 몰라 시간 계산에서 뺌';
    expect(t(['L Z-1 F600', 'L X+100 FZ0.05', 'L Y+10', 'L X+0 F600'])).toEqual([[0.6, 0, 0, 10], [FZ]]);
    expect(t(['TOOL CALL 1 Z S3000 FZ0.05', 'L Z-1', 'L X+100 F600', 'L Y+10 FAUTO'])).toEqual([[0, 10, 0], [FZ]]);
  });
  it('FU는 회전수가 바뀌면 이송도 바뀐다, RND의 F도 F·FU', () => {
    expect(t(['L Z-1 FU0.2', 'TOOL CALL 1 Z S1500', 'L X+100'])).toEqual([[0.6, 20], []]);
    const round = (f: string): number[] => t(['L Z-1 F600', 'L X+50', `RND R10 ${f}`, 'L Y+50'])[0];
    expect(round('FU0.1')).toEqual(round('F300'));
  });
  it('인치 프로그램의 FU는 inch/회전 — F(1/10 inch/min)와 같은 시간', () => {
    const inch = (f: string): number[] => list(program(tnc([`L Z-1 ${f}`, 'L X+2']).replace('PGM A MM', 'PGM A INCH')).moves.time, 3, 1e3);
    expect(inch('FU0.01')).toEqual(inch('F300'));
    expect(inch('FU0.01')).toEqual([expect.any(Number), 12, 4]);
  });
  it('사이클 이송 자리의 FMAX·FAUTO·FU(전에는 「읽을 수 없는 블록」으로 구멍이 없었다)', () => {
    for (const f of ['FMAX', 'FAUTO', 'FU0.2', '600']) expect([f, holes(program(tnc(['TOOL CALL 1 Z S3000 F600', ...TAP(C200.replace('+100', f))]))), t(['TOOL CALL 1 Z S3000 F600', ...TAP(C200.replace('+100', f))])[1]]).toEqual([f, [[10, 0, -5, 2]], []]);
  });
});

describe('⑥-3 나사·탭의 이송은 리드 × 회전수', () => {
  const at = (text: string, line: string): number[] => {
    const p = program(text);
    const n = text.split('\n').findIndex((l) => l.includes(line));
    return Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.line[i] === n && p.moves.kind[i] !== 0).map((i) => r(p.moves.time[i]!, 1e3));
  };
  it('분당 이송이던 Fanuc G32·G92와 밀링 G33: 22 mm를 피치 1.5, 800 rpm으로 = 1.1초(전에는 880초)', () => {
    for (const c of ['G32 Z-20', 'G92 X48 Z-20']) expect(at(lathe(`G98 ${c} F1.5`), c)).toEqual([1.1]);
    expect(at(mill('G94\nG33 Z-10 F1.5'), 'G33')).toEqual([0.2]);
    // 나사 뒤의 이송은 분당 그대로
    expect(at(lathe('G98 G32 Z-20 F1.5\nG1 X40 F300'), 'X40')).toEqual([1]);
  });
  it('LinuxCNC G33.1은 K, CYCLE84는 SST로 내려가 SST1로 올라온다, 207은 앞 사이클의 Q206을 쓰지 않는다', () => {
    expect(at(emc('F100\nG33.1 Z-10 K1.5'), 'G33.1')).toEqual([0.2, 0.2]);
    expect(at(sie('CYCLE84(5,0,2,-10,,0,3,,1,0,600,1200)\nG1 X10 F600'), 'CYCLE84')).toEqual([1.2, 0.6]);
    const tap = ['L X+10 R0 FMAX', C200, 'CYCL CALL', 'CYCL DEF 207 RIGID TAPPING NEW Q200=+2 Q201=-10 Q239=+1 Q203=+0 Q204=+5', 'CYCL CALL ', 'L X+30 F600'];
    expect(at(tnc(tap), '11 CYCL CALL')).toEqual([0.24, 0.24]);
    expect(at(tnc(tap), 'L X+30')).toEqual([2]);
    expect(at(tnc(['L X+10 R0 FMAX F100', 'CYCL DEF 17.0 RIGID TAPPING', 'CYCL DEF 17.1 SET UP 2', 'CYCL DEF 17.2 DEPTH -10', 'CYCL DEF 17.3 PITCH 1', 'CYCL CALL']), 'CYCL CALL')).toEqual([0.24, 0.24]);
  });
});

describe('⑥-4 첫 이동 전의 휴지도 재생 시계에 든다', () => {
  it('M3 뒤 G4 X3.은 첫 이동에 붙는다(전에는 예상 시간 6.6초, 재생 3.6초)', () => {
    const p = program('O1\nG21 G90\nT1 M6\nS1000 M3\nG4 X3.\nG0 X0 Y0 Z5\nG1 Z-1 F100\nM30\n');
    expect([r(p.stats.time, 1e3), r(ncTimeline(p)[0]!, 1e3)]).toEqual([6.6, 6.6]);
  });
});

describe('⑥-5 Sinumerik 극좌표', () => {
  it('다른 표지 없이 G111·AP=·RP=만 있는 글도 Sinumerik으로 읽는다(전에는 Haas — G111이 좌표계, AP=·RP= 블록은 「읽을 수 없는 블록」)', () => {
    const p = program('N10 G17 G90 G71 G54\nN20 T1 D1 M6\nN30 S3000 M3\nN40 G111 X5 Y5\nN50 G0 RP=10 AP=0\nN60 G1 Z-1 F100\nN70 G3 AP=90 RP=10\nN80 G0 Z50\nN90 M30\n');
    expect([p.dialect, ends(p).filter((e) => e.startsWith('G2')), r(p.arcs.sweep[0]!), list(p.arcs.center, 2), warns(p)]).toEqual(['siemens', ['G2 5 15 -1'], r(Math.PI / 2), [5, 5], []]);
    expect(program('O1 (HAAS)\nG110 G0 X0 Y0\nG1 Z-1 F100\nM30\n').dialect).toBe('haas');
  });
  it('CR=·AR=·중심이 있으면 전과 같고, 극이 원점이 아니어도·G18 평면도 극이 중심', () => {
    const a = program(sie('G111 X0 Y0\nG0 X10 Y0\nG3 AP=90 RP=10 CR=20 F100'));
    expect(r(a.arcs.sweep[0]!, 1e3)).toBe(0.723);
    // G18의 각은 Z축에서 X축 쪽으로
    const z = program(sie('G18\nG111 X0 Z0\nG0 RP=10 AP=0\nG3 AP=90 F100'));
    expect([r(z.arcs.sweep[0]!), list(z.arcs.center, 3), ends(z).filter((e) => e.startsWith('G2'))]).toEqual([r(Math.PI / 2), [0, 0, 0], ['G2 10 0 0']]);
  });
});

// ───────────────────────── ⑦ 524차에 찾아 고친 해석 ─────────────────────────
/** G96 S200(m/min)의 회전수 × 반지름(mm·rpm), F0.2 mm/회전·최고 2000rpm으로 반지름 a → b(둘 다 0 이상)를 깎는 시간(초) */
const K200 = 200_000 / (2 * Math.PI);
const cssSec = (a: number, b: number, cap = 2000, f = 0.2): number => {
  const rc = K200 / cap;
  const part = (lo: number, hi: number): number => (hi * hi - lo * lo) / 2 / (f * K200);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return 60 * (lo >= rc ? part(lo, hi) : hi <= rc ? (hi - lo) / (f * cap) : (rc - lo) / (f * cap) + part(rc, hi));
};
const feedOf = (p: NcProgram, line: number): number[] =>
  Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.line[i] === line && p.moves.kind[i] !== 0).map((i) => r(p.moves.time[i]!, 1e3));

describe('⑦-1 Sinumerik 선반의 주속 일정(G96 S … LIMS=)', () => {
  it('DIAMON·LIMS=만 있는 선반 프로그램도 Sinumerik 선반으로 읽는다(전에는 ISO 밀링 — 두 블록이 「읽을 수 없는 블록」, X 지름을 반지름으로)', () => {
    const p = program('N10 G18 G90 DIAMON\nN20 T1 D1\nN30 G96 S200 LIMS=2000 M3\nN40 G0 X60 Z2\nN50 G0 X50 Z0\nN60 G1 X0 F0.2\nN70 M30\n');
    expect([p.dialect, p.lathe, ends(p), feedOf(p, 5), warns(p)]).toEqual(['siemens', true, ['G0 25 0 0', 'G1 0 0 0'], [r(cssSec(25, 0), 1e3)], ['단위 코드(G70/G71)가 없어 mm로 봄']]);
    // LIMS=만 있어도(DIAMON 없이)
    expect(program('N10 G18 G90\nN20 T1 D1\nN30 G96 S200 LIMS=2000 M3\nN40 G0 X50 Z0\nN50 G1 X0 F0.2\nN60 M30\n').dialect).toBe('siemens');
  });
  it('LIMS=는 최고 회전수(전에는 버려 10000rpm으로 자름), G96은 G94 뒤에도 회전당·G961은 분당 이송(전에는 「지원하지 않는 G961」)', () => {
    const p = program(sieL('G94 G0 X50 Z0\nG96 S200 LIMS=2000\nG1 X0 F0.2\nG97 S800\nG0 X50'));
    expect([feedOf(p, 6), warns(p)]).toEqual([[r(cssSec(25, 0), 1e3)], []]);
    const q = program(sieL('G0 X50 Z0\nG961 S200 LIMS=2000\nG1 X0 F400\nG97 S800\nG0 X50'));
    expect([feedOf(q, 6), warns(q)]).toEqual([[3.75], []]);
  });
});

describe('⑦-2 G96 이동 가운데서 최고 회전수에 닿으면 닿는 지름부터 그 회전수로 센다', () => {
  const feed = (body: string): number => r(program(lathe(`G50 S2000\nG96 S200\n${body}\nG97 S800`)).stats.feedTime, 1e3);
  it('한 이동 = 그 지름에서 나눈 두 이동 = 셈한 값(전에는 평균 지름 하나로 3.75초 — 4.138초보다 9% 짧음)', () => {
    const rc = K200 / 2000;
    expect([feed('G0 X50 Z0\nG1 X0 F0.2'), feed(`G0 X50 Z0\nG1 X${2 * rc} F0.2\nX0`)]).toEqual([r(cssSec(25, 0), 1e3), r(cssSec(25, 0), 1e3)]);
    // 가운데를 지나 반대쪽까지(X50 → X-10), 테이퍼(X·Z 함께)도 나눈 것과 같다
    expect(feed('G0 X50 Z0\nG1 X-10 F0.2')).toBe(feed('G0 X50 Z0\nG1 X0 F0.2\nX-10'));
    expect(feed('G0 X50 Z0\nG1 X0 Z-10 F0.2')).toBe(feed(`G0 X50 Z0\nG1 X${2 * rc} Z${-10 * (1 - rc / 25)} F0.2\nX0 Z-10`));
    // 닿지 않는 이동은 전과 같다(평균 지름 = 셈)
    expect(feed('G0 X50 Z0\nG1 X40 F0.2')).toBe(r(cssSec(25, 20), 1e3));
  });
  it('최고 회전수를 적지 않았으면 이동 가운데서 10000rpm에 닿아도 알린다(전에는 평균 지름의 회전수만 봐 알림 없음)', () => {
    expect(warns(program(lathe('G0 X50 Z0\nG96 S200\nG1 X0 F0.2\nG97 S800')))).toEqual(['G96 주속 일정에 최고 회전수(G50 S·G96 D·LIMS)가 없어 10000rpm으로 자름']);
    expect(warns(program(lathe('G0 X50 Z0\nG96 S200\nG1 X20 F0.2\nG97 S800')))).toEqual([]);
  });
});

describe('⑦-3 LinuxCNC 선반 모드의 G33.1 탭도 들어갔다 나온다', () => {
  it('밀링 모드와 같은 길(전에는 들어가기만 — 공구가 구멍 바닥에 남음)', () => {
    const p = program(emcL('G0 X0 Z5\nG33.1 Z-10 K1.5'));
    const i = p.moves.count - 3;
    expect([ends(p).slice(i, i + 2), feedOf(p, 5)]).toEqual([['드릴 0 0 -10', 'G1 0 0 5'], [0.75, 0.75]]);
  });
});

// ───────────────────────── ⑧ 525차에 찾아 고친 해석 ─────────────────────────
describe('⑧-1 G98·G99로 선반 판별', () => {
  it('G96·G97·G50 없이 G99·T0101만 있는 Fanuc 선반 프로그램도 선반으로 읽는다(전에는 밀링 — F0.2가 mm/분이라 22 mm에 6,600초, 알림 없음)', () => {
    for (const head of ['G21 G18 G99', 'G21 G99', 'G21 G18 G98']) {
      const p = program(`O1\n${head}\nT0101\nS800 M3\nG0 X50 Z2\nG1 Z-20 F${head.endsWith('98') ? 160 : 0.2}\nG0 X100 Z100\nM30\n`);
      expect([head, p.lathe, ends(p)[0], feedOf(p, 5), warns(p)]).toEqual([head, true, 'G1 25 0 -20', [8.25], []]);
    }
  });
  it('밀링 드릴 사이클의 G98·G99(복귀 높이)는 표지가 아니다 — 밀링 그대로', () => {
    expect(program(mill('G99 G81 X10 Y0 Z-5 R2 F100\nG80')).lathe).toBeFalsy();
    expect(program('O1\nG21 G90\nT0101\nS1000 M3\nG0 X0 Z5\nG98 G81 X10 Z-5 R2 F100\nG80\nM30\n').lathe).toBeFalsy();
    expect(program(NC_SEEDS[0]!.text.replace('G90', 'G90 G99')).lathe).toBeFalsy();
  });
});

describe('⑧-2 보링·리밍이 나오는 이송', () => {
  it('Sinumerik CYCLE85는 FFR로 들어가 RFF로 나온다, 사이클 뒤 F는 앞 F(전에는 앞 F로 들어갔다 나옴 — 앞 F가 없으면 시간 0)', () => {
    const at = (body: string): [number[], number[], string[]] => {
      const p = program(sie(body));
      const i = Array.from({ length: p.moves.count }, (_, k) => k).filter((k) => p.moves.kind[k] !== 0);
      return [i.map((k) => r(p.moves.time[k]!, 1e3)), i.map((k) => r(p.moves.feed[k]!)), warns(p)];
    };
    expect(at('G0 X10 Y0\nCYCLE85(5,0,2,-10,,0,300,1200)\nG1 X20 F600')).toEqual([[2.4, 0.6, 1], [300, 1200, 600], []]);
    expect(at('F100\nG0 X10 Y0\nCYCLE85(5,0,2,-10,,0,300,1200)\nG1 X20')).toEqual([[2.4, 0.6, 6], [300, 1200, 100], []]);
    // MCALL 모달 부르기도 자리마다
    expect(at('F100\nMCALL CYCLE85(5,0,2,-10,,0,300,1200)\nX10 Y0\nX20\nMCALL\nG1 X30')).toEqual([[2.4, 0.6, 2.4, 0.6, 6], [300, 1200, 300, 1200, 100], []]);
  });
  it('Heidenhain 201은 Q208로 나온다 — 0이면 Q206, FMAX면 급속(전에는 Q206으로 나옴)', () => {
    const at = (q208: string): [string[], number[]] => {
      const p = program(tnc(TAP(C201('+300', q208))));
      const n = 9;
      const i = Array.from({ length: p.moves.count }, (_, k) => k).filter((k) => p.moves.line[k] === n);
      return [i.map((k) => ends(p)[k]!), i.map((k) => r(p.moves.time[k]!, 1e3))];
    };
    expect(at('+1200')).toEqual([['G0 10 0 2', '드릴 10 0 -10', 'G1 10 0 2', 'G0 10 0 5'], [0.018, 2.4, 0.6, 0.018]]);
    expect(at('0')[1]).toEqual([0.018, 2.4, 2.4, 0.018]);
    expect(at('FMAX')[0]).toEqual(['G0 10 0 2', '드릴 10 0 -10', 'G0 10 0 2', 'G0 10 0 5']);
  });
});

describe('⑧-3 LinuxCNC G33.1의 I는 나올 때의 회전수 배수', () => {
  it('I2면 두 배 빨리 나온다, 선반 모드도(전에는 I를 읽지 않아 들어가는 시간과 같았다)', () => {
    const p = program(emc('G33.1 Z-10 K1.5 I2\nG1 X10 F600'));
    expect([feedOf(p, 5), [p.moves.spindle[0], p.moves.spindle[1], p.moves.spindle[2]], warns(p)]).toEqual([[0.2, 0.1], [3000, 6000, 3000], []]);
    expect(feedOf(program(emcL('G0 X0 Z5\nG33.1 Z-10 K1.5 I2')), 5)).toEqual([0.75, 0.375]);
  });
});

// ───────────────────────── ⑨ 526차에 찾아 고친 해석 ─────────────────────────
describe('⑨-1 Heidenhain 202 보링은 바닥에서 Q214 방향으로 0.2 mm 비켜 Q208로 나온다', () => {
  const at = (q208: string, q214: string, inch = false): [string[], number[], number[][]] => {
    const t = tnc(TAP(C202('+300', q208, q214)));
    const p = program(inch ? t.replace(/ MM\n/g, ' INCH\n') : t);
    const i = Array.from({ length: p.moves.count }, (_, k) => k).filter((k) => p.moves.line[k] === 9);
    return [i.map((k) => ends(p)[k]!), i.map((k) => r(p.moves.time[k]!, 1e3)), holes(p)];
  };
  it('TNC 410 사용 설명서 128쪽 차례 — 비키고(급속) Q208로 안전 거리, 급속으로 2차 안전 거리, 구멍 표는 가운데(전에는 바닥에서 2차 안전 거리까지 급속)', () => {
    expect(at('+1200', '+1')).toEqual([['G0 10 0 2', '드릴 10 0 -10', 'G0 9.8 0 -10', 'G1 9.8 0 2', 'G0 9.8 0 5'], [0.018, 2.4, 0.001, 0.6, 0.018], [[10, 0, -10, 2]]]);
    // 2·3·4 = 둘째 축 -·첫 축 +·둘째 축 +, 0 = 비키지 않음
    expect(['+2', '+3', '+4', '0'].map((d) => at('+1200', d)[0][2])).toEqual(['G0 10 -0.2 -10', 'G0 10.2 0 -10', 'G0 10 0.2 -10', 'G1 10 0 2']);
  });
  it('Q208 = 0이면 Q206, FMAX면 급속, 인치 프로그램도 0.2 mm', () => {
    expect(at('0', '+1')[1]).toEqual([0.018, 2.4, 0.001, 2.4, 0.018]);
    expect(at('FMAX', '+1')[0]).toEqual(['G0 10 0 2', '드릴 10 0 -10', 'G0 9.8 0 -10', 'G0 9.8 0 2', 'G0 9.8 0 5']);
    expect(at('+1200', '+4', true)[0][2]).toBe(`G0 10 ${r(0.2 / 25.4)} -10`);
  });
});

describe('⑨-2 Heidenhain CTP·DIN/ISO G16(극좌표 접선 원호)', () => {
  /** 설명서 예의 끝점 X = 40 + 30 cos 30° */
  const E526 = r(40 + 15 * Math.sqrt(3));
  it('TNC 410 사용 설명서 88쪽 예 — 끝점은 극에서 PR·PA, 원호는 앞 요소에 접하고 극은 중심이 아니다(전에는 「알 수 없는 블록」으로 건너뛰어 뒤 L Y+0이 X27.5에서)', () => {
    const p = program(tnc(['CC X+40 Y+35', 'L X+0 Y+35 F250', 'LP PR+25 PA+120', 'CTP PR+30 PA+30', 'L Y+0']));
    expect([ends(p).slice(-3, -1), warns(p)]).toEqual([[`G2 ${E526} 50 5`, `G1 ${E526} 0 5`], []]);
    expect(list(p.arcs.center, 2, 1e3)).not.toEqual([40, 35]);
  });
  it('극이 없으면 알리고 건너뛴다, DIN/ISO G16은 R(극 반지름)을 읽는다(전에는 CP로 옮겨 R을 버리고 극 둘레로 — 끝점 61.651, 47.5)', () => {
    const p = program(tnc(['L X+10 Y+0 F100', 'CTP PR+30 PA+30', 'L Y+10']));
    expect([ends(p).slice(-3, -1), warns(p)]).toEqual([['G1 10 0 5', 'G1 10 10 5'], ['CTP에 극(CC)이 없음']]);
    const q = program(din(['I+40 J+35', 'G01 X+0 Y+35 F250', 'G11 R+25 H+120', 'G16 R+30 H+30', 'G01 Y+0']));
    expect(ends(q).slice(-3, -1)).toEqual([`G2 ${E526} 50 5`, `G1 ${E526} 0 5`]);
  });
});

// ───────────────────────── ⑩ 527차에 찾아 고친 해석 ─────────────────────────
describe('⑩-1 Heidenhain 휴지 사이클 9', () => {
  it('TNC 410 사용 설명서 190쪽 예 — 정의하면 바로 다음 블록을 1.5초 늦춘다(전에는 「CYCL DEF 9은(는) 지원하지 않음」, 예상 시간·재생 시계에 없음)', () => {
    const p = program(tncDin(['L Z-1 F100', ...DWELL9('1.5'), 'L X+10']));
    const line = ncTimeline(p);
    expect([r(p.stats.dwellTime, 1e3), r(p.stats.time, 1e3), r(line[line.length - 1]!, 1e3), warns(p)]).toEqual([1.5, r(program(tncDin(['L Z-1 F100', 'L X+10'])).stats.time + 1.5, 1e3), r(p.stats.time, 1e3), []]);
  });
  it('값이 없으면 알리고 0초, 머리 줄 9.0만으로는 늦추지 않는다', () => {
    const p = program(tncDin(['L Z-1 F100', 'CYCL DEF 9.0 DWELL TIME', 'CYCL DEF 9.1 DWELL', 'L X+10']));
    expect([p.stats.dwellTime, warns(p)]).toEqual([0, ['CYCL DEF 9.1 DWELL은(는) 지원하지 않음']]);
    expect(program(tncDin(['L Z-1 F100', 'CYCL DEF 9.0 DWELL TIME', 'L X+10'])).stats.dwellTime).toBe(0);
  });
});

describe('⑩-2 Sinumerik REPEAT 표지 하나', () => {
  it('REPEAT 앞의 ENDLABEL까지만 되풀이한다 — ENDLABEL 뒤 줄은 한 번(전에는 표지 줄 하나만 되풀이)', () => {
    const p = program(sie('AA:\nG91 G1 X5 F100\nG90\nENDLABEL:\nG1 Y10\nREPEAT AA P=2'));
    expect(ends(p).slice(0, -1)).toEqual(['G1 5 0 5', 'G1 5 10 5', 'G1 10 10 5', 'G1 15 10 5']);
  });
  it('표지 줄·ENDLABEL 줄의 다른 낱말도 되풀이마다 한다, 끝 표지를 적은 꼴과 표지가 REPEAT 뒤인 꼴은 전과 같다', () => {
    // 표지 줄의 G91이 되풀이 뒤에도 남아 끝의 G0 Z50은 증분
    expect(ends(program(sie('AA: G91 G1 X5 F100\nENDLABEL: Y5\nG90\nREPEAT AA P=1')))).toEqual(['G1 5 0 5', 'G1 5 5 5', 'G1 10 5 5', 'G1 10 10 5', 'G0 10 10 55']);
    expect(ends(program(sie('REPEAT BB P=2\nM30\nBB: G91 G1 X5 F100\nG90')))).toEqual(['G1 5 0 5', 'G1 10 0 5']);
  });
});

describe('⑩-3 G96 주속 일정', () => {
  /** 지름 50(반지름 25)에서 G96 S200 = 1273.2rpm, F0.2 mm/회전으로 22 mm */
  const SEC = r((60 * 22 * 25) / (0.2 * K200), 1e3);
  it('LIMS=·DIAMON·T 네 자리 없는 Sinumerik 선반도 선반으로 읽는다(전에는 밀링 — X 지름 50을 반지름으로, G96 S200을 200rpm으로 22 mm에 33초)', () => {
    for (const head of ['N10 G18 G90 G95', '%_N_TURN_MPF\nN10 G90 G95']) {
      const p = program(`${head}\nN20 T1 D1\nN30 G96 S200 M4\nN40 G0 X50 Z2\nN50 G1 Z-20 F0.2\nN60 G0 X100 Z100\nN70 M30\n`);
      const n = Array.from(p.moves.kind.subarray(0, p.moves.count)).indexOf(1);
      expect([head, p.lathe, ends(p)[n], r(p.moves.time[n]!, 1e3), r(Math.abs(p.moves.spindle[n]!), 10)]).toEqual([head, true, 'G1 25 0 -20', SEC, 1273.2]);
    }
  });
  it('밀링(Y·G17)은 그대로 밀링 — G96 S는 회전수로 보고 알린다(전에는 말없이), 선반 모드를 끄고 연 선반 프로그램도', () => {
    const MSG = 'G96 주속 일정은 선반 모드에서만 셈 — S를 회전수로 봄';
    for (const t of [sie('G96 S200\nG1 X50 F100\nG97 S1000\nG1 X60'), mill('G96 S200\nG1 X50 F100\nG97 S1000\nG1 X60')]) {
      const p = program(t);
      expect([p.lathe, ends(p)[0], p.moves.spindle[0], warns(p)]).toEqual([undefined, 'G1 50 0 5', 200, [MSG]]);
    }
    const turn = lathe('G96 S200\nG1 X40 Z-20 F0.2\nG97 S800');
    expect(warns(opened(turn, { lathe: false }))).toContain(MSG);
    expect(warns(opened(turn, {}))).not.toContain(MSG);
  });
});

// ───────────────────────── ⑪ 528차에 찾아 고친 해석 ─────────────────────────
const L0001 = '%_N_L0001_SPF\nG91 G1 X5 F100\nG90\nM17\n';

describe('⑪-1 Sinumerik L 부르기의 이름은 적은 숫자 그대로', () => {
  it('`L0001 P3`은 같은 글의 %_N_L0001_SPF를 세 번 한다(전에는 L1로 읽어 「부프로그램 L1을(를) 찾지 못함」 — 이동이 빠짐)', () => {
    const p = program(sie('L0001 P3', L0001));
    expect([ends(p).slice(0, -1), warns(p)]).toEqual([['G1 5 0 5', 'G1 10 0 5', 'G1 15 0 5'], []]);
  });
  it('못 찾으면 적은 이름으로 알린다, 앞자리 0이 없는 L1은 L0001이 아니다(전과 같음)', () => {
    expect(warns(program(sie('L0002 P3', L0001)))).toEqual(['부프로그램 L0002을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음']);
    expect(warns(program(sie('L1 P3', L0001)))).toEqual(['부프로그램 L1을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음']);
  });
});

describe('⑪-2 Sinumerik 인수를 넘기는 부르기의 되풀이 P', () => {
  it('`PROC_A(5) P3`은 세 번 한다(전에는 P를 읽지 않아 한 번), 인수는 되풀이마다 그대로', () => {
    const p = program(sie('PROC_A(5) P3', 'PROC PROC_A(REAL D)\nG91 G1 X=D F100\nG90\nRET\n'));
    expect([ends(p).slice(0, -1), warns(p)]).toEqual([['G1 5 0 5', 'G1 10 0 5', 'G1 15 0 5'], []]);
  });
});

describe('⑪-3 Sinumerik G961·G962·G971', () => {
  /** 지름 50(반지름 25)에서 S200 = 1273.2rpm으로 22 mm — F0.2 mm/회전 = F254.648 mm/분 */
  const SEC = r((60 * 22 * 25) / (0.2 * K200), 1e3);
  const turn = (head: string, g: string, f: string): NcProgram =>
    program(`%_N_TURN_MPF\nN10 G18 G90 ${head}\nN20 T1 D1\nN30 ${g} S200 M4\nN40 G0 X50 Z2\nN50 G1 Z-20 ${f}\nN60 G0 X100 Z100\nN70 M30\n`);
  it('G961·G962만 있는 선반도 선반으로 읽는다(전에는 밀링 — X 지름 50을 반지름으로, 「지원하지 않는 G961」·G962는 S200을 200rpm으로 33초)', () => {
    for (const [head, g, f] of [['G94', 'G961', 'F254.6479089'], ['G95', 'G962', 'F0.2'], ['G94', 'G962', 'F254.6479089']] as const) {
      const p = turn(head, g, f);
      const n = Array.from(p.moves.kind.subarray(0, p.moves.count)).indexOf(1);
      expect([g, f, p.lathe, ends(p)[n], r(p.moves.time[n]!, 1e3), r(Math.abs(p.moves.spindle[n]!), 10), warns(p).filter((w) => /지원하지 않는/.test(w))]).toEqual([g, f, true, 'G1 25 0 -20', SEC, 1273.2, []]);
    }
  });
  it('G971은 G97처럼 S를 회전수로 보고 분당 이송(전에는 「지원하지 않는 G971」 — S1000을 주속으로 세어 3000rpm에 F200을 회전당으로 — 20 mm에 0.002초)', () => {
    const p = program(sieL('G96 S200 LIMS=3000\nG1 X50 Z-20 F0.2\nG971 S1000\nG1 Z-40 F200'));
    const n = p.moves.count - 2;
    expect([ends(p)[n], r(Math.abs(p.moves.spindle[n]!), 10), r(p.moves.time[n]!, 1e3), warns(p)]).toEqual(['G1 25 0 -40', 1000, 6, []]);
  });
});

// ───────────────────────── ⑫ 529차에 찾아 고친 해석 ─────────────────────────
describe('⑫-1 Sinumerik G972·G973', () => {
  it('G96 뒤 G972·G973도 G97처럼 S를 회전수로(전에는 「지원하지 않는 G972」 — S1000을 주속으로 세어 최고 회전수 3000rpm으로 20 mm에 2초), G972의 이송 방식은 그대로(531차: G973은 회전당)', () => {
    for (const [head, g, f, sec] of [['G96', 'G972', 'F0.2', 6], ['G96', 'G973', 'F0.2', 6], ['G961', 'G972', 'F200', 6], ['G961', 'G973', 'F0.2', 6]] as const) {
      const p = program(sieL(`${head} S200 LIMS=3000\nG1 X50 Z-20 ${head === 'G96' ? 'F0.2' : 'F254.6479089'}\n${g} S1000\nG1 Z-40 ${f}`));
      const n = p.moves.count - 2;
      expect([head, g, ends(p)[n], r(Math.abs(p.moves.spindle[n]!), 10), r(p.moves.time[n]!, 1e3), warns(p)]).toEqual([head, g, 'G1 25 0 -40', 1000, sec, []]);
    }
  });
});

describe('⑫-2 Fanuc 모달 매크로 G66·G67', () => {
  const DRILL = 'O9100\nG1 Z#26 F#9\nG0 Z5\nM99\n';
  it('G66 블록은 인수만 — 이동 블록마다 그 자리에서 P를 부르고, 이동 없는 블록·G67 뒤는 부르지 않는다(전에는 「지원하지 않는 G66」·「G66 블록의 좌표는 이동으로 그리지 않음」으로 자리만 그림)', () => {
    const p = program(mill('G66 P9100 Z-5 F100\nG0 X10 Y0\nM8\nS2000\nX20\nG67\nX30', DRILL));
    expect([ends(p).slice(0, -1), warns(p)]).toEqual([['G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 5', 'G0 20 0 5', 'G1 20 0 -5', 'G0 20 0 5', 'G0 30 0 5'], []]);
  });
  it('L은 부를 때마다의 되풀이 수, 못 찾은 P는 알리고 자리만 그린다(O9000번대는 기계에 든 매크로로)', () => {
    const twice = program(mill('G66 P9100 Z-5 F100 L2\nG0 X10 Y0\nG67', DRILL));
    expect(ends(twice).slice(0, -1)).toEqual(['G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 5']);
    const miss = program(mill('G66 P1234 Z-5\nG0 X10 Y0\nG67'));
    expect([ends(miss).slice(0, -1), warns(miss)]).toEqual([['G0 10 0 5'], ['G66 P1234: O1234을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음']]);
    expect(warns(program(mill('G66 P9100 Z-5\nG0 X10 Y0\nG67')))).toEqual(['G66 P9100: O9100을(를) 찾지 못해 건너뜀 — 기계에 든 매크로(O9000번대)로 보임, 파일이 있으면 함께 열어야 읽음']);
  });
});

// ───────────────────────── ⑬ 530차에 찾아 고친 해석 ─────────────────────────
describe('⑬-1 Okuma OSP CALL·RTS', () => {
  const SUB = 'O1000\nG91 G1 X5 F100\nG90\nRTS\n';
  it('CALL O1000 Q2는 O1000 줄 다음부터 RTS까지를 세 번 부르고 CALL 다음 줄로 돌아온다(전에는 「알 수 없는 식 \'ALLO1000\'」이라 부프로그램 경로가 모두 빠짐 — Q는 532차)', () => {
    const p = program(oku('CALL O1000 Q2', SUB));
    expect([ends(p), warns(p)]).toEqual([['G1 5 0 5', 'G1 10 0 5', 'G1 15 0 5', 'G0 15 0 50'], ['Okuma OSP 프로그램으로 보임 — 작업 원점(VZOF…) 밖의 시스템 변수·NLAP은 읽지 않아 경로가 모자랄 수 있음']]);
  });
  it('못 찾은 이름은 알리고 건너뛴다', () => {
    const miss = program(oku('CALL O2000 Q2', SUB));
    expect([ends(miss), warns(miss).slice(1), miss.notices?.map((n) => n.kind)]).toEqual([['G0 0 0 50'], ['CALL O2000: O2000을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음'], ['dialect', 'missing-program']]);
  });
});

describe('⑬-2 Fanuc M198', () => {
  it('같은 글의 O 번호를 M98처럼 L번 부르고(P 앞자리는 나누지 않음), 못 찾으면 알린다(전에는 알림 없이 건너뜀)', () => {
    const SUB = 'O1000\nG91 G1 X5 F100\nG90\nM99\n';
    expect(ends(program(mill('M198 P1000 L2', SUB)))).toEqual(['G1 5 0 5', 'G1 10 0 5', 'G0 10 0 50']);
    const split = program(mill('M198 P21000', SUB));
    expect([ends(split), warns(split)]).toEqual([['G0 0 0 50'], ['M198 P21000: O21000을(를) 찾지 못함 — 외부 기억 장치(메모리 카드)의 프로그램이면 함께 열어야 읽음']]);
    expect(warns(program(mill('M198')))).toEqual(['M198에 P가 없음']);
  });
});

describe('⑬-3 Fanuc G66.1', () => {
  const DR = 'O9100\nG0 X#24 Y#25\nG1 Z-5 F100\nG0 Z5\nM99\n';
  it('G66.1 블록에서 부르고 G67까지 블록마다 그 블록의 낱말을 인수로 다시 부른다(전에는 「지원하지 않는 G66.1」·「G66.1 블록의 좌표는 이동으로 그리지 않음」으로 자리만 그림)', () => {
    const p = program(mill('G66.1 P9100 X10 Y0\nX20\nM8\nG67\nX30', DR));
    expect([ends(p).slice(0, -1), warns(p)]).toEqual([['G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 5', 'G0 20 0 5', 'G1 20 0 -5', 'G0 20 0 5', 'G1 20 0 -5', 'G0 20 0 5', 'G0 30 0 5'], []]);
  });
  it('L은 부를 때마다의 되풀이 수, 못 찾은 P는 G66처럼 알리고, G67 없이 M30이면 끝낸다', () => {
    expect(ends(program(mill('G66.1 P9100 X10 Y0 L2\nG67', DR))).slice(0, -1)).toEqual(['G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 5']);
    expect(warns(program(mill('G66.1 P1234 X10\nG67')))).toEqual(['G66.1 P1234: O1234을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음']);
    expect(warns(program(mill('G66.1 X10\nG67')))).toEqual(['G66.1에 P가 없음']);
    const end = program(`O1\nG21 G17 G90\nG0 X0 Y0 Z5\nG66.1 P9100 X10 Y0\nM30\n${DR}`);
    expect(ends(end)).toEqual(['G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 5']);
  });
});

// ───────────────────────── ⑭ 531차에 찾아 고친 해석 ─────────────────────────
describe('⑭-1 Fanuc G66 뒤 고정 사이클 블록', () => {
  const DRILL = 'O9100\nG1 Z#26 F#9\nG0 Z5\nM99\n';
  const KEEP = 'O9200\nM8\nM99\n';
  it('구멍을 뚫은 뒤 그 자리에서 P를 부른다(전에는 구멍만 — 매크로가 말없이 빠짐), 되풀이 0(K0)으로 구멍을 뚫지 않은 블록은 부르지 않는다(532차부터 자리만 옮김)', () => {
    const p = program(mill('G66 P9100 Z-3 F50\nG81 X10 Y0 Z-5 R2 F100\nG67\nG80', DRILL));
    expect([ends(p).slice(0, -1), holes(p), warns(p)]).toEqual([['G0 10 0 5', 'G0 10 0 2', '드릴 10 0 -5', 'G0 10 0 5', 'G1 10 0 -3', 'G0 10 0 5'], [[10, 0, -5, 2]], []]);
    const k0 = program(mill('G66 P9100 Z-3 F50\nG81 X10 Y0 Z-5 R2 F100 K0\nG80\nG67', DRILL));
    expect([ends(k0), holes(k0)]).toEqual([['G0 10 0 5', 'G0 10 0 50'], []]);
  });
  it('매크로가 고정 사이클을 끄지 않으면 다음 자리도 구멍을 뚫고 부른다, G67 뒤는 구멍만', () => {
    const p = program(mill('G66 P9200\nG81 X10 Y0 Z-5 R2 F100\nX20\nG67\nX30\nG80', KEEP));
    expect([holes(p).map((h) => h[0]), warns(p)]).toEqual([[10, 20, 30], []]);
  });
});

describe('⑭-2 Sinumerik G97·G973·G942·G952의 이송 방식', () => {
  it('G96 없이 G94 뒤 `G97 S800`이면 F0.2는 회전당 — 22 mm에 8.25초(전에는 분당으로 6,600초), G961 뒤 G97·G973·G952도, 같은 블록의 G94는 분당 그대로', () => {
    for (const [head, sec] of [['G94 F100\nG97 S800', 8.25], ['G961 S200 LIMS=3000\nG97 S800', 8.25], ['G94 F100\nG973 S800', 8.25], ['G94\nG952', 8.25], ['G94 G97 S800', 6600]] as const) {
      const p = program(sieL(`${head}\nG1 Z-20 F0.2`));
      const n = p.moves.count - 2;
      expect([head, ends(p)[n], r(p.moves.time[n]!, 1e3), warns(p)]).toEqual([head, 'G1 25 0 -20', sec, []]);
    }
  });
  it('G942·G952는 이송 방식만 바꾸고 주속 일정은 그대로(전에는 「지원하지 않는 G942」·「지원하지 않는 G952」)', () => {
    const p = program(sieL('G96 S200 LIMS=3000\nG942\nG1 Z-20 F160'));
    const n = p.moves.count - 2;
    expect([r(Math.abs(p.moves.spindle[n]!), 10), r(p.moves.time[n]!, 1e3), warns(p)]).toEqual([1273.2, 8.25, []]);
    const q = program(sieL('G961 S200 LIMS=3000\nG952\nG1 Z-20 F0.2'));
    expect([r(Math.abs(q.moves.spindle[n]!), 10), r(q.moves.time[n]!, 1e3), warns(q)]).toEqual([1273.2, r((22 / (0.2 * 1273.2395447)) * 60, 1e3), []]);
  });
});

// ───────────────────────── ⑮ 532차에 찾아 고친 해석 ─────────────────────────
describe('⑮-1 Okuma CALL의 Q는 더 부르는 수', () => {
  const SUB = 'O1000\nG91 G1 X5 F100\nG90\nRTS\n';
  it('Q1은 두 번, Q 없으면 한 번, Q0도 한 번 실행한다(ICAM 「Q1 means 1 repeat (2 execution)」 — 전에는 Q번 실행이라 Q1이 한 번, Q0은 부르지 않음)', () => {
    const at = (body: string): string[] => ends(program(oku(body, SUB))).slice(0, -1);
    expect([at('CALL O1000 Q1'), at('CALL O1000'), at('CALL O1000 Q0')]).toEqual([['G1 5 0 5', 'G1 10 0 5'], ['G1 5 0 5'], ['G1 5 0 5']]);
  });
});

describe('⑮-2 Okuma 변수·CALL 인수·블록 이름', () => {
  it('VC 대입·X=식·IF [조건] N…로 고리를 돈다(전에는 VC가 든 네 줄이 모두 「읽을 수 없는 블록」이라 고리 없이 X10만)', () => {
    const p = program(oku('VC1=0\nN10 G91 G1 X10 F100\nG90\nVC1=VC1+1\nIF [VC1 LT 3] N10\nG1 Y=VC1*2'));
    expect([ends(p), warns(p)]).toEqual([['G1 10 0 5', 'G1 20 0 5', 'G1 30 0 5', 'G1 30 6 5', 'G0 30 6 50'], ['Okuma OSP 프로그램으로 보임 — 작업 원점(VZOF…) 밖의 시스템 변수·NLAP은 읽지 않아 경로가 모자랄 수 있음']]);
  });
  it('지역 변수는 부르기마다 따로 — 인수가 채우고, 부르는 쪽 이름은 보이지 않으며, 공통 VC·선반 꼴 V는 함께 쓴다(전에는 인수를 버리고 X=LA가 「읽을 수 없는 블록」)', () => {
    const p = program(oku('LA=9 LB=4 VC1=3 V2=1\nCALL O200 LB=LB\nG1 X=LA Y=VC1+V2', 'O200\nG1 X=LA Y=LB F100\nLA=1 VC1=VC1*2\nRTS\n'));
    expect(ends(p)).toEqual(['G1 0 4 5', 'G1 9 7 5', 'G0 9 7 50']);
  });
  it('글자 블록 이름(GOTO NEND·IF … NAL1 — 줄 머리 이름은 빼고 읽음), 없는 이름은 GOTO 번호처럼 알리고 멈춘다(전에는 이름이 든 줄이 「읽을 수 없는 블록」)', () => {
    const p = program(oku('GOTO NSKIP\nG1 X50 F100\nNSKIP G1 Y7 F100\nVC1=2\nIF [VC1 EQ 2] NAL1\nG1 X60\nNAL1 G1 X3'));
    expect([ends(p), warns(p).slice(1)]).toEqual([['G1 0 7 5', 'G1 3 7 5', 'G0 3 7 50'], []]);
    const miss = program(oku('GOTO NZZ\nG1 X5 F100'));
    expect([ends(miss), warns(miss).slice(1)]).toEqual([[], ['GOTO NZZ: NZZ 블록이 없음 — 멈춤']]);
  });
  it('작업 원점 밖의 시스템 변수와 LAP 윤곽 줄(G80~G83 앞 이름)은 전과 같이 읽을 수 없는 블록으로 알린다(533차부터 VZOFZ=…는 작업 원점 — ⑯-2)', () => {
    const p = program(oku('VZOFZ=652.9658\nVORD[00023]=1\nG85 NLAP1 D2 F0.3\nNLAP1 G81\nG1 X5 F100\nG80'));
    expect([ends(p), warns(p).slice(1)]).toEqual([['G1 5 0 5', 'G0 5 0 50'], ["읽을 수 없는 블록 — 알 수 없는 식 'ORD[0002'", "읽을 수 없는 블록 — 알 수 없는 식 'LAP1D2F0'", "읽을 수 없는 블록 — 알 수 없는 식 'LAP1G81'"]]);
  });
});

describe('⑮-3 고정 사이클 되풀이 0(K0·L0)은 구멍 없이 자리만 옮긴다', () => {
  it('G90은 그 자리로, G91은 한 번만큼 G0으로 옮기고 구멍은 다음 블록부터(전에는 옮기지도 않음 — 증분 구멍이 모두 한 칸씩 앞에)', () => {
    const a = program(mill('G81 X10 Y0 Z-5 R2 F100 K0\nX20\nG80'));
    expect([ends(a)[0], holes(a)]).toEqual(['G0 10 0 5', [[20, 0, -5, 2]]]);
    const b = program(mill('G91 G81 X10 Y0 Z-7 R-3 F100 K0\nX10\nX10\nG90 G80'));
    expect([ends(b)[0], holes(b)]).toEqual(['G0 10 0 5', [[20, 0, -5, 2], [30, 0, -5, 2]]]);
  });
  it('자리 낱말이 없으면 움직이지 않고(Haas L0 사이클 정의), LinuxCNC L0은 전과 같다', () => {
    expect(ends(program(mill('G81 Z-5 R2 F100 K0\nG80')))).toEqual(['G0 0 0 50']);
    const emcL0 = program(emc('G81 X10 Y0 Z-5 R2 F100 L0\nG80'));
    expect([ends(emcL0), holes(emcL0)]).toEqual([['G0 0 0 50'], []]);
  });
});

// ───────────────────────── ⑯ 533차에 찾아 고친 해석 ─────────────────────────
describe('⑯-1 Okuma MODIN·MODOUT(모달 부르기)', () => {
  const SUB = 'O100\nG91 G1 Z-6 F100\nG90 G0 Z5\nRTS\n';
  it('MODIN 블록은 부르지 않고, MODOUT까지 축을 움직인 블록마다 이동 뒤 부른다(전에는 MODIN·MODOUT이 「읽을 수 없는 블록」이라 구멍 경로가 모두 빠짐)', () => {
    const p = program(oku('MODIN O100\nG0 X10 Y0\nM8\nX20\nMODOUT\nX30', SUB));
    expect([ends(p), warns(p).slice(1)]).toEqual([['G0 10 0 5', 'G1 10 0 -1', 'G0 10 0 5', 'G0 20 0 5', 'G1 20 0 -1', 'G0 20 0 5', 'G0 30 0 5', 'G0 30 0 50'], []]);
  });
  it('Q는 더 부르는 수, 인수 LA는 부를 때마다 새 지역 변수, 공통 VC 인수는 대입(CALL과 같은 꼴 — ICAM `MODIN O1 Q2 LA=1 LB=LB`)', () => {
    const p = program(oku('MODIN O200 Q1 LA=-3 VC5=-2\nG0 X10 Y0\nMODOUT\nG1 X=VC5', 'O200\nG1 Z=LA F100\nG0 Z=VC5+7\nRTS\n'));
    expect(ends(p)).toEqual(['G0 10 0 5', 'G1 10 0 -3', 'G0 10 0 5', 'G1 10 0 -3', 'G0 10 0 5', 'G1 -2 0 5', 'G0 -2 0 50']);
  });
  it('못 찾은 O는 CALL처럼 알린다, MODIN만 있는 글도 Okuma로 읽는다(전에는 Fanuc — 「읽을 수 없는 블록」)', () => {
    const p = program(mill('MODIN O777\nG0 X10\nMODOUT'));
    expect([ends(p), warns(p)]).toEqual([
      ['G0 10 0 5', 'G0 10 0 50'],
      ['Okuma OSP 프로그램으로 보임 — 작업 원점(VZOF…) 밖의 시스템 변수·NLAP은 읽지 않아 경로가 모자랄 수 있음', 'MODIN O777: O777을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음'],
    ]);
  });
});

describe('⑯-2 Okuma 작업 원점 시스템 변수 VZOFX·VZOFY·VZOFZ', () => {
  it('다른 좌표계 값을 적고 G15 H로 고르면 그 차이만큼 옮겨 그린다(전에는 「읽을 수 없는 블록 — 알 수 없는 식 \'ZOFX[2]=\'」이라 옮기지 않음)', () => {
    const p = program(oku('G15 H1\nVZOFX=100 VZOFY=50 VZOFZ=-300\nVZOFX[2]=110 VZOFY[2]=50 VZOFZ[2]=-305\nG15 H2\nG0 X0 Y0\nG1 Z0 F100'));
    expect([ends(p), warns(p).slice(1)]).toEqual([['G0 10 0 5', 'G1 10 0 -5', 'G0 10 0 45'], []]);
  });
  it('첫 이동 뒤 지금 좌표계 값을 바꾸면 G10 L2와 같이 옮기지 않고 알린다, 값은 식에서 읽는다, 번호가 식이면 전과 같이 읽을 수 없는 블록', () => {
    const p = program(oku('VZOFZ=-300\nG1 X5 F100\nVZOFZ=VZOFZ-5\nVC1=VZOFZ+315\nG1 X=VC1\nVZOFZ[VC1]=0'));
    expect([ends(p), warns(p).slice(1)]).toEqual([
      ['G1 5 0 5', 'G1 10 0 5', 'G0 10 0 50'],
      ['G54 오프셋 값이 첫 이동 뒤에 바뀜 — 바뀐 몫만큼 옮기지 않고 그림', "읽을 수 없는 블록 — 알 수 없는 식 'ZOFZ[#<_'"],
    ]);
  });
});

describe('⑯-3 Haas 거울 G101·G100', () => {
  it('G101 X0.은 X를 작업 원점에서 뒤집고(원호 방향도) G100 X0.이 끈다(전에는 「지원하지 않는 G101」·「G101 블록의 좌표는 이동으로 그리지 않음」으로 뒤집지 않음)', () => {
    const p = program(haas('G101 X0.\nG1 X10 Y5 F100\nG2 X20 Y15 R10\nG100 X0.\nG0 X30'));
    expect([ends(p), r(p.arcs.sweep[0]!, 1e4), warns(p)]).toEqual([['G1 -10 5 5', 'G2 -20 15 5', 'G0 30 15 5', 'G0 30 15 50'], r(Math.PI / 2, 1e4), []]);
  });
  it('Haas가 아닌 글의 G101은 전과 같이 모르는 G', () => {
    expect(warns(program(mill('G101 X0.\nG1 X10 F100')))).toEqual(['지원하지 않는 G101', 'G101 블록의 좌표는 이동으로 그리지 않음']);
  });
});

// ───────────────────────── ⑰ 534차에 찾아 고친 해석 ─────────────────────────
describe('⑰-1 Haas G12·G13 원형 포켓의 좌표 변환', () => {
  const sweeps = (p: NcProgram): number[] => list(p.arcs.sweep, p.arcs.count, 1e4);
  it('거울 G101 X0.: 들어가는 직선이 -X, 도는 방향이 반대(전에는 중심 자리만 뒤집고 +X로 나가 시계 그대로 — 풀어 쓴 G1·G2와 어긋남)', () => {
    const p = program(haas('G10 L12 P1 R0\nG101 X0.\nG0 X20 Y10\nG12 I5 D1 Z-1 F100\nG100 X0.'));
    expect([ends(p), sweeps(p), warns(p)]).toEqual([['G0 -20 10 5', 'G1 -20 10 -1', 'G1 -25 10 -1', 'G2 -25 10 -1', 'G1 -20 10 -1', 'G0 -20 10 50'], [r(2 * Math.PI, 1e4)], []]);
  });
  it('회전 G68 R90: 들어가는 직선도 돈다, 배율 G51 P2: 포켓 반지름·깊이는 배율을 받고 공구 반지름(D1 = 1)은 G41/G42처럼 받지 않는다(전에는 +X로 나가고 반지름·깊이 그대로)', () => {
    const rot = program(haas('G10 L12 P1 R1\nG68 X0 Y0 R90\nG0 X20 Y10\nG13 I5 D1 Z-1 F100\nG69'));
    expect([ends(rot), sweeps(rot)]).toEqual([['G0 -10 20 5', 'G1 -10 20 -1', 'G1 -10 24 -1', 'G2 -10 24 -1', 'G1 -10 20 -1', 'G0 -10 20 50'], [r(2 * Math.PI, 1e4)]]);
    const scl = program(haas('G10 L12 P1 R1\nG51 X0 Y0 P2\nG0 X20 Y10\nG12 I5 D1 Z-1 F100\nG50'));
    expect([ends(scl), sweeps(scl)]).toEqual([['G0 40 20 5', 'G1 40 20 -7', 'G1 49 20 -7', 'G2 49 20 -7', 'G1 40 20 -7', 'G0 40 20 50'], [r(-2 * Math.PI, 1e4)]]);
  });
  it('변환 없는 G12·G13(K·Q 고리, G91 Z + L 되풀이)은 전과 같다', () => {
    const p = program(haas('G10 L12 P1 R1\nG0 X20 Y10\nG12 I4 K7 Q3 D1 Z-1 F100\nG91 G13 I3 D1 Z-1 L2\nG90'));
    expect([ends(p), sweeps(p), warns(p)]).toEqual([
      [
        'G0 20 10 5', 'G1 20 10 -1', 'G1 23 10 -1', 'G2 23 10 -1', 'G1 26 10 -1', 'G2 26 10 -1', 'G1 20 10 -1',
        'G1 20 10 -2', 'G1 22 10 -2', 'G2 22 10 -2', 'G1 20 10 -2', 'G1 20 10 -3', 'G1 22 10 -3', 'G2 22 10 -3', 'G1 20 10 -3', 'G0 20 10 50',
      ],
      [r(-2 * Math.PI, 1e4), r(-2 * Math.PI, 1e4), r(2 * Math.PI, 1e4), r(2 * Math.PI, 1e4)],
      [],
    ]);
  });
});

describe('⑰-2 Haas 한 축 거울 아래 반경 보정 쪽', () => {
  const pieces = (p: NcProgram): number[][] => {
    const c = ncCompPath(p);
    return Array.from({ length: c.count }, (_, k) => [...list(c.points.subarray(k * 6, k * 6 + 6), 6, 1e4), r(c.sweep[k]!, 1e4)]);
  };
  const cut = (pre: string, x: number, g41: string, g3: string): string =>
    haas(`G10 L12 P1 R5\n${pre}G0 X${10 * x} Y10\nG1 Z-2 F500\n${g41} D1 G1 X${20 * x} Y10\nX${60 * x}\n${g3} X${70 * x} Y20 R10.\nG1 Y50\nX${20 * x}\nY10\nG40 G1 X${10 * x} Y5`);
  it('G101 X0. 아래 G41은 Haas가 G42로 바꿔 깎는 것처럼 — 손으로 뒤집어 쓴 G42·G2와 같은 공구 중심 경로, 알림 없음(전에는 프로그램 쪽 그대로 셈하고 알림)', () => {
    const p = program(cut('G101 X0.\n', 1, 'G41', 'G3'));
    expect([p.compRuns![0]!.mirror, warns(p)]).toEqual([true, []]);
    expect(pieces(p)).toEqual(pieces(program(cut('', -1, 'G42', 'G2'))));
    expect(program(cut('G51.1 Y0\n', 1, 'G41', 'G3')).compRuns![0]!.mirror).toBe(true);
  });
  it('두 축 거울은 그대로, 거울 없는 음수 배율은 전과 같이 프로그램 쪽 그대로 알린다(Haas가 아닌 글의 G51.1은 535차부터 뒤집음 — ⑱-2)', () => {
    const W = '한 축 대칭(G51.1·음수 배율) 아래의 반경 보정(G41/G42) — 보정 쪽은 프로그램 그대로 셈(뒤집는 근거를 찾지 못함)';
    const two = program(cut('G101 X0. Y0.\n', 1, 'G41', 'G3'));
    expect([two.compRuns![0]!.mirror, warns(two)]).toEqual([undefined, []]);
    const neg = program(cut('G51 X0 Y0 I-1. J1.\n', 1, 'G41', 'G3'));
    expect([neg.compRuns![0]!.mirror, warns(neg)]).toEqual([undefined, [W]]);
  });
});

// ───────────────────────── ⑱ 535차에 찾아 고친 해석 ─────────────────────────
describe('⑱-1 Haas G150 반경 보정의 공구 중심 길과 G51 배율', () => {
  const SUB20 = 'N100 G1 Y20\nX0\nY0\nX20\nY20\nX10\nM99\n';
  const at = (pre: string, post: string, g150 = 'G150 X10 Y10 P100 Z-1 Q1 R1 G41 D1 F100'): NcProgram => program(haas(`G10 L12 P1 R1\n${pre}G0 X10 Y10\n${g150}\nG40${post}`, SUB20));
  it('G51 P2 아래 G41 D1(반지름 1)의 층 고리는 키운 포켓(0~40) 벽에서 1 안쪽 — G41/G42·G12·G13처럼 공구 반지름은 배율을 받지 않는다(전에는 2 안쪽)', () => {
    expect(ends(at('G51 X0 Y0 Z0 P2\n', '\nG50')).slice(3, 9)).toEqual(['G1 20 39 0', 'G1 1 39 0', 'G1 1 1 0', 'G1 39 1 0', 'G1 39 39 0', 'G1 20 39 0']);
  });
  it('K0.5는 포켓 치수처럼 배율을 받아 거친 층은 벽에서 1 + 1, 다듬질 고리는 1(전에는 3과 2)', () => {
    const e = ends(at('G51 X0 Y0 Z0 P2\n', '\nG50', 'G150 X10 Y10 P100 Z-1 Q1 R1 J5 K0.5 G41 D1 F100'));
    expect([e.slice(3, 9), e.slice(-9, -3)]).toEqual([
      ['G1 20 38 0', 'G1 2 38 0', 'G1 2 2 0', 'G1 38 2 0', 'G1 38 38 0', 'G1 20 38 0'],
      ['G1 20 39 -2', 'G1 1 39 -2', 'G1 1 1 -2', 'G1 39 1 -2', 'G1 39 39 -2', 'G1 20 39 -2'],
    ]);
  });
  it('회전 G68과 변환 없는 G150은 전과 같다(벽에서 1)', () => {
    expect(ends(at('', '')).slice(3, 9)).toEqual(['G1 10 19 0', 'G1 1 19 0', 'G1 1 1 0', 'G1 19 1 0', 'G1 19 19 0', 'G1 10 19 0']);
    expect(ends(at('G68 X0 Y0 R90\n', '\nG69')).slice(3, 9)).toEqual(['G1 -19 10 0', 'G1 -19 1 0', 'G1 -1 1 0', 'G1 -1 19 0', 'G1 -19 19 0', 'G1 -19 10 0']);
  });
});

describe('⑱-2 Fanuc 계열 G51.1 한 축 거울 아래 반경 보정 쪽', () => {
  const pieces = (p: NcProgram): number[][] => {
    const c = ncCompPath(p);
    return Array.from({ length: c.count }, (_, k) => [...list(c.points.subarray(k * 6, k * 6 + 6), 6, 1e4), r(c.sweep[k]!, 1e4)]);
  };
  const cut = (pre: string, x: number, g41: string, g3: string, head = 'O1'): string =>
    mill(`G10 L12 P1 R5\n${pre}G0 X${10 * x} Y10\nG1 Z-2 F500\n${g41} D1 G1 X${20 * x} Y10\nX${60 * x}\n${g3} X${70 * x} Y20 R10.\nG1 Y50\nX${20 * x}\nY10\nG40 G1 X${10 * x} Y5`).replace('O1\n', `${head}\n`);
  it('G51.1 X0 아래 G41은 G42로 바꿔 깎는 것처럼 — 손으로 뒤집어 쓴 G42·G2와 같은 공구 중심 경로, 알림 없음(전에는 프로그램 쪽 그대로 셈하고 알림)', () => {
    const p = program(cut('G51.1 X0\n', 1, 'G41', 'G3'));
    expect([p.dialect, p.compRuns![0]!.mirror, warns(p)]).toEqual(['fanuc', true, []]);
    expect(pieces(p)).toEqual(pieces(program(cut('', -1, 'G42', 'G2'))));
  });
  it('표지 없는 일반 ISO 글과 G51.1 Y0도 같다, G50.1로 끈 뒤는 프로그램 쪽 그대로', () => {
    const iso = program(cut('G51.1 Y0\n', 1, 'G41', 'G3', '%'));
    expect([iso.dialect, iso.compRuns![0]!.mirror, warns(iso)]).toEqual(['iso', true, []]);
    const off = program(cut('G51.1 X0\nG50.1 X0\n', 1, 'G41', 'G3'));
    expect([off.compRuns![0]!.mirror, pieces(off)]).toEqual([undefined, pieces(program(cut('', 1, 'G41', 'G3')))]);
  });
});

describe('⑱-3 공구를 부르기 전의 휴지도 공구 표 시간에 든다', () => {
  const rows = (p: NcProgram): (number | string)[][] => p.tools.map((t) => [t.number, r(t.time, 1e3), t.moveCount]);
  const total = (p: NcProgram): number[] => [r(p.tools.reduce((a, t) => a + t.time, p.stats.toolChangeTime), 1e3), r(p.stats.time, 1e3)];
  it('T1 M6 앞 G4 X2.는 공구 표의 「공구 없음」 2초 — 공구마다의 시간 + 공구 교환 = 예상 시간(전에는 그 줄을 빼 공구 표 합이 2초 짧음)', () => {
    for (const o of [{}, { machine: { toolChangeSec: 7 } }]) {
      const p = opened('O1\nG21 G90 G17\nG4 X2.\nT1 M6\nS1000 M3\nG0 X10 Y0 Z5\nG1 Z-1 F100\nM30\n', o);
      expect([rows(p), total(p)]).toEqual([[[1, 3.6, 1], [-1, 2, 0]], [r(p.stats.time, 1e3), r(p.stats.time, 1e3)]]);
    }
    const h = opened(PRE_DWELL_TNC, {});
    expect([rows(h), total(h)]).toEqual([[[1, 3.6, 1], [-1, 2, 0]], [5.6, 5.6]]);
  });
  it('이동 없이 휴지만인 프로그램도 공구 표에 그 시간, 공구를 부른 뒤의 휴지만 있으면 「공구 없음」 줄은 전과 같이 없다', () => {
    const warm = opened('O1\nG21 G90\nS1000 M3\nG4 X60.\nM5\nM30\n', {});
    expect([warm.moves.count, rows(warm), total(warm)]).toEqual([0, [[-1, 60, 0]], [60, 60]]);
    expect(rows(opened('O1\nG21 G90 G17\nT1 M6\nS1000 M3\nG4 X2.\nG0 X10 Y0 Z5\nG1 Z-1 F100\nM30\n', {}))).toEqual([[1, 5.6, 1]]);
  });
});

// ───────────────────────── ⑲ 536차에 찾아 고친 해석 ─────────────────────────
describe('⑲-1 표지 없는 Sinumerik 꼴의 .MPF·.SPF', () => {
  const PLAIN = 'G71 G17 G90\nT1 D1\nM6\nS1000 M3\nG4 F2\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n';
  const seen = (p: NcProgram): unknown[] => [p.dialect, p.units, r(p.stats.time, 1e3), warns(p), (p.notices ?? []).map((x) => x.kind)];
  it('G71·T1 D1·G4 F2만 쓴 PART.MPF·.SPF는 Siemens — 「지원하지 않는 G71」 없이 휴지 2초가 시간에 들고 R 변수 표지를 단 글과 같은 길(전에는 ISO로 읽혀 G71 경고·휴지 0)', () => {
    for (const n of ['PART.MPF', 'part.mpf', 'SUB.SPF']) {
      const p = program(PLAIN, n);
      expect([n, ...seen(p)]).toEqual([n, 'siemens', 'mm', 11.6, [], ['dialect']]);
      expect(timed(p)).toEqual(timed(program(`R1=0\n${PLAIN}`)));
    }
  });
  it('G70 .MPF는 인치 — mm로 25.4배 적은 G71 .MPF와 같은 길·시간(전에는 「지원하지 않는 G70」으로 mm — 25.4분의 1)', () => {
    const inch = program('G70 G17 G90\nT1 D1\nM6\nS1000 M3\nG0 X1 Y0 Z0.2\nG1 Z-0.04 F4\nX2\nM30\n', 'PART.MPF');
    expect([inch.dialect, inch.units, warns(inch)]).toEqual(['siemens', 'inch', []]);
    expect(timed(inch)).toEqual(timed(program('G71 G17 G90\nT1 D1\nM6\nS1000 M3\nG0 X25.4 Y0 Z5.08\nG1 Z-1.016 F101.6\nX50.8\nM30\n', 'PART.MPF')));
  });
  it('함께 연 PART.MPF + L10.SPF는 L10으로 부프로그램을 부른다 — 표지를 단 작업과 같은 길(전에는 경고 없이 부르지 않아 G0 하나)', () => {
    const job = (pre: string): Record<string, unknown> => {
      const nc = parseForView('PART.MPF', enc.encode(`${pre}G17 G90\nT1 D1\nM6\nS1000 M3\nG0 X0 Y0 Z5\nL10\nG0 Z50\nM30\n`), {}, () => {}, [{ name: 'L10.SPF', bytes: enc.encode('G1 Z-1 F100\nX10\nY10\nM17\n') }]).nc!;
      return { dialect: nc.dialect, count: nc.moves.count, points: list(nc.moves.points, 3 * (nc.moves.count + 1)), warnings: nc.warnItems.map((w) => w.text) };
    };
    const got = job('');
    expect([got.dialect, got.count, got.warnings]).toEqual(['siemens', 4, ['단위 코드(G70/G71)가 없어 mm로 봄']]);
    expect(got).toEqual(job('R1=0\n'));
  });
  it('ISO 방언 꼴(괄호 주석·G81 R·G71 P Q·M98 P·# 변수)이 든 .MPF, Siemens 꼴이 없는 .MPF, 같은 글의 .nc는 전과 같이 ISO — 이름과 상관없이 같은 결과', () => {
    const texts = [
      `(PART)\n${PLAIN}`,
      'G71 G17 G90\nT1 D1\nM6\nG0 X0 Y0 Z5\nG81 X10 Y10 Z-5 R2 F100\nG80\nM30\n',
      'G71\nG0 X50 Z2\nG71 U1 R0.5\nG71 P10 Q20 U0.2 W0.1 F0.2\nN10 G0 X20\nG1 Z-20\nN20 X50\nM30\n',
      `M98 P100\n${PLAIN}`,
      `#1=5\n${PLAIN}`,
      'G17 G90\nT1 D1\nM6\nS1000 M3\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n',
    ];
    for (const t of texts) {
      const p = program(t, 'PART.MPF');
      expect([t, p.dialect]).toEqual([t, 'iso']);
      expect(whole(read('PART.MPF', t))).toEqual(whole(read('a.nc', t)));
    }
    expect(seen(program(PLAIN))).toEqual(['iso', 'mm', 9.6, ['단위 코드(G20/G21)가 없어 mm로 봄', '지원하지 않는 G71'], []]);
  });
});

describe('⑲-2 Sinumerik 머리 %_N_…_MPF 바로 다음 줄의 G71', () => {
  const body = 'G71 G17 G90\nT1 D1\nM6\nS1000 M3\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n';
  it('Heidenhain DIN 머리(%이름 G71 *)로 읽지 않는다 — 머리와 G71 사이에 ;$PATH 줄이 든 글과 같은 길(전에는 Heidenhain으로 읽혀 블록마다 「알 수 없는 블록」·이동 0)', () => {
    const a = `%_N_PART_MPF\n${body}`;
    for (const n of ['PART.MPF', 'a.nc', 'a.txt']) expect([n, detectNcFormat(n, enc.encode(a)), program(a, n).dialect]).toEqual([n, 'gcode', 'siemens']);
    const p = program(a, 'a.nc');
    expect([p.moves.count, warns(p)]).toEqual([2, []]);
    expect(timed(p)).toEqual(timed(program(`%_N_PART_MPF\n;$PATH=/_N_MPF_DIR\n${body}`, 'a.nc')));
  });
  it('한 줄 DIN 머리는 전과 같이 Heidenhain', () => {
    for (const t of [din(['G01 Z-1 F100', 'X+10']), '%PART G70 *\nN10 G00 X+1 *\n']) expect(detectNcFormat('a.nc', enc.encode(t))).toBe('heidenhain');
  });
});

describe('⑲-3 사이클 이름 뒤 빈칸 + 괄호', () => {
  // siemens-slot.test.ts의 설명서 3.4절 예(LONGHOLE_EX)와 같은 글
  const EX = (call: string): string => `N10 G71 G19 G90 S600 M3\nT10 D1\nM6\nN20 G0 Y50 Z25 X5\nN30 ${call}(5, 0, 1, , 23, 4, 30, 40, 45, 20, 45, 90, 100, 320, 6)\nN40 M30`;
  it('설명서 예 `LONGHOLE (5, 0, 1, …)`는 Siemens 표지 — 확장자와 상관없이 빈칸 없는 `LONGHOLE(…)`와 같은 길(전에는 괄호를 주석으로 떼어 ISO로 읽혀 「읽을 수 없는 블록」·이동 0)', () => {
    for (const n of ['a.nc', 'PART.MPF']) {
      const p = program(EX('LONGHOLE '), n);
      expect([n, p.dialect, p.moves.count > 20]).toEqual([n, 'siemens', true]);
      expect(timed(p)).toEqual(timed(program(EX('LONGHOLE'), n)));
    }
    expect(program('N10 G17 G90 T1 D1\nN20 G0 X10 Y10 Z5\nN30 CYCLE81 (10, 0, 2, -5)\nN40 M30\n').holes.count).toBe(1);
  });
  it('낱말 뒤 괄호 주석과 주석 안의 사이클 이름은 전과 같이 주석', () => {
    for (const t of ['O1\nG21 G17 G90\nT1 M6 (CYCLE81 DRILL)\nG0 X0 Y0 Z5\nG1 Z-1 F100\nM30\n', '%\nG21 G17 G90 (SLOT1 (ROUGH))\nG0 X0 Y0 Z5\nG1 Z-1 F100\nM30\n'])
      expect(program(t).dialect).not.toBe('siemens');
  });
});

describe('⑲-4 공구를 부르기 전 휴지의 「공구 없음」 줄은 공구 표 맨 아래(가드)', () => {
  it('이동이 없는 줄(쓰이지 않은 공구와 같이)이라 이동이 있는 공구는 처음 나온 차례 그대로 — 휴지가 없는 같은 프로그램과 공구 색이 같다', () => {
    const body = 'T1 M6\nS1000 M3\nG0 X10 Y0 Z5\nG1 Z-1 F100\nT2 M6\nG0 X20 Y0 Z5\nG1 Z-1 F100\nM30\n';
    const a = program(`O1\nG21 G90 G17\nG4 X2.\n${body}`);
    const b = program(`O1\nG21 G90 G17\n${body}`);
    expect(a.tools.map((t) => [t.number, t.firstLine])).toEqual([[1, 3], [2, 7], [-1, -1]]);
    const ca = toolColors(a.tools);
    const cb = toolColors(b.tools);
    expect([ca.get(1), ca.get(2)]).toEqual([cb.get(1), cb.get(2)]);
  });
});

// ───────────────────────── ⑳ 537차에 찾아 고친 해석 ─────────────────────────
/** 길만(경고 빼고) — timed에서 경고를 뗀 것 */
const geo = (p: NcProgram): Record<string, unknown> => {
  const { warnings: _w, ...g } = timed(p);
  return g;
};

describe('⑳-1 Sinumerik 선반의 지름·반지름 지정(DIAMON·DIAMOF·X=DAC·DIC·RAC·RIC(…))', () => {
  // Siemens 설명서 9.3.6절(DIAMON·DIAMOF — 선반 가로 축의 지름·반지름)·9.3.7절(블록만의 DAC 지름 절대·RAC 반지름 절대)로 적은 같은 끝 자리
  const lat = (head: string, x0: string, x1: string, x2: string): string => `G18 G90 G95 G71${head}\nT1 D1\nS400 M3\nG0 X${x0} Z10\nG1 X${x1} F0.2\nZ-20\nX${x2}\nG0 Z10\nM30\n`;
  it('DIAMON·DIAMOF·RAC·DAC로 적은 같은 선반 길은 모두 Siemens 선반 — 같은 길·시간(전에는 밀링으로 읽혀 DIAMON을 버려 X 지름이 두 배, RAC·DAC 블록은 「함수 RAC은 읽지 않음」)', () => {
    const base = program(lat(' DIAMON', '100', '60', '80'));
    expect([base.dialect, !!base.lathe, warns(base), list(base.moves.points, 3 * (base.moves.count + 1), 1e3).filter((_, i) => i % 3 === 0)]).toEqual(['siemens', true, [], [50, 30, 30, 40, 40]]);
    for (const t of [lat(' DIAMOF', '50', '30', '40'), lat(' DIAMON', '100', '=RAC(30)', '=DAC(80)'), lat(' DIAMOF', '50', '=DAC(60)', '=RAC(40)'), lat(' DIAM90', '100', '=RIC(-20)', '=DIC(20)')]) {
      const p = program(t);
      expect([t, p.dialect, !!p.lathe, warns(p)]).toEqual([t, 'siemens', true, []]);
      expect(timed(p)).toEqual(timed(base));
    }
  });
  it('다른 표지 없이 X=RAC(…)만 있는 글도 Siemens 선반 — 처음 지름 알림 하나 밖은 DIAMON 글과 같은 길(전에는 ISO로 읽혀 「지원하지 않는 G71」·「읽을 수 없는 블록」)', () => {
    const base = geo(program(lat(' DIAMON', '100', '60', '80')));
    for (const n of ['a.nc', 'a.txt', 'PART.MPF']) {
      const p = program(lat('', '100', '=RAC(30)', '80'), n);
      expect([n, p.dialect, !!p.lathe, warns(p)]).toEqual([n, 'siemens', true, ['지름·반지름 지정(DIAMON·DIAMOF) 전의 X를 지름으로 봄 — 컨트롤러 기본값(기계 데이터 MD20150)에 따라 반지름일 수 있음']]);
      expect(geo(p)).toEqual(base);
    }
  });
  it('Y 낱말·G17이 있는 밀링 글의 DIAMON은 전과 같이 밀링(가드)', () => {
    const m = program('G17 G90 DIAMON\nT1 D1\nS1000 M3\nG0 X10 Y10 Z5\nG1 Z-1 F100\nX20\nM30\n');
    expect([m.dialect, !!m.lathe]).toEqual(['siemens', false]);
  });
});

describe('⑳-2 ISO로 읽는 글의 홀로 선 L 번호', () => {
  const W = (n: string): string => `L${n}만 있는 블록은 읽지 않음 — Siemens 부프로그램 부르기 꼴(Siemens 글이면 G-code 형식을 Siemens로 바꿔 읽음)`;
  const mil = (l: string, o = 'O1\n'): string => `${o}G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\n${l}G1 Z-1 F100\nX10\nM30\n`;
  it('`L10`·`N20 L10 P3`은 부르지 않고 그 줄에 알린다 — 길은 그 줄이 없는 글과 같다(전에는 경고 없이 건너뛰어 부프로그램 경로가 말없이 빠졌다)', () => {
    for (const o of ['O1\n', '']) {
      const plain = program(mil('', o));
      for (const l of ['L10\n', 'N20 L10 P3\n']) {
        const p = program(mil(l, o));
        expect([l, o, p.warningItems!.map((w) => [w.text, w.lines])]).toEqual([l, o, [[W('10'), [o ? 5 : 4]]]]);
        expect(geo(p)).toEqual(geo(plain));
      }
    }
    for (const t of [W('10')]) for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(t, code), `${code}: ${t}`).not.toMatch(/[가-힣]/);
  });
  it('M98 P… L…·G65 P… L…의 L은 되풀이 — 알리지 않는다(가드)', () => {
    const sub = 'O100\nG91 G1 X1 F100\nG90\nM99\n';
    for (const l of ['M98 P100 L3\n', 'G65 P100 L2\n']) expect(warns(program(`${mil(l)}${sub}`)).filter((w) => w.startsWith('L'))).toEqual([]);
  });
});

describe('⑳-3 표지 없는 .MPF·.SPF의 MSG("…")·SPOS=', () => {
  const body = (pre: string, post = ''): string => `G17 G90\n${pre}T1 D1\nM6\nS1000 M3\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\n${post}M30\n`;
  it('MSG("…")·MSG ("…")·MSG ()·SPOS=·SPOSA=가 든 PART.MPF는 Siemens — R 변수 표지를 단 글과 같은 길(전에는 ISO로 읽혀 그 줄마다 「읽을 수 없는 블록」)', () => {
    for (const t of [body('MSG("ROUGH")\n'), body('N5 MSG ("ROUGH" << R1)\n', 'MSG ()\n'), body('SPOS=0\n'), body('SPOSA=90\n')])
      for (const n of ['PART.MPF', 'SUB.SPF']) {
        const p = program(t, n);
        expect([t, n, p.dialect, warns(p)]).toEqual([t, n, 'siemens', ['단위 코드(G70/G71)가 없어 mm로 봄']]);
        expect(timed(p)).toEqual(timed(program(`R1=0\n${t}`, n)));
        // 확장자가 다르면 전과 같이 ISO(536차 결정) — 538차: MSG("…")는 표지라 확장자와 상관없이 Siemens(㉑-2), 539차: SPOS=도(㉒-2)
        expect(program(t, 'a.nc').dialect).toBe('siemens');
      }
  });
  it('따옴표 없는 MSG (글)(Okuma)·괄호 주석 안의 (MSG "…")(Fagor)는 전과 같이 주석 — .MPF여도 ISO, .nc와 같은 결과(가드)', () => {
    for (const t of [body('MSG (CHECK TOOL)\n'), body('(MSG "ROUGH")\n')]) {
      expect([t, program(t, 'PART.MPF').dialect]).toEqual([t, 'iso']);
      expect(whole(read('PART.MPF', t))).toEqual(whole(read('a.nc', t)));
    }
  });
});

describe('㉑-1 Sinumerik 주축 위치 SPOS[n]=·SPOSA[n]=', () => {
  const body = (pre: string): string => `G17 G90 G71\nT1 D1\nM6\nS1000 M3\n${pre}G0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n`;
  it('배열 꼴 SPOS[1]=90·SPOSA[2]=ACN(0)도 SPOS=0처럼 알리지 않고 같은 길·시간 — 주축 정위치는 길을 바꾸지 않는다(전에는 이 꼴만 「Siemens 낱말 \'SPOS\'은(는) 무시함」)', () => {
    const base = program(body('SPOS=0\n'), 'PART.MPF');
    expect([base.dialect, warns(base)]).toEqual(['siemens', []]);
    for (const pre of ['SPOS[1]=90\n', 'SPOSA[1]=90\n', 'SPOS[2]=ACN(0)\n', 'N5 SPOS[1]=DC(180) SPOS[2]=IC(90)\n', '']) {
      const p = program(`R1=0\n${body(pre)}`);
      expect([pre, p.dialect, warns(p)]).toEqual([pre, 'siemens', []]);
      expect(timed(p)).toEqual(timed(base));
    }
  });
  it('다른 배열 꼴 FA[X]=·ACC[X]=는 전과 같이 「무시함」(위치 축 이송·가속은 시간을 바꿀 수 있음 — 가드)', () => {
    const p = program(`R1=0\n${body('FA[X]=1000\nACC[X]=50\n')}`);
    expect(warns(p)).toEqual(["Siemens 낱말 'FA'은(는) 무시함", "Siemens 낱말 'ACC'은(는) 무시함"]);
  });
});

describe('㉑-2 다른 확장자의 Sinumerik 알림 MSG("…")', () => {
  const body = (pre: string, post = ''): string => `G17 G90\n${pre}T1 D1\nM6\nS1000 M3\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\n${post}M30\n`;
  it('MSG("…")·MSG ("…")가 든 .nc·.txt도 Siemens — R 변수 표지를 단 글·.MPF와 같은 길과 경고(전에는 ISO로 읽혀 그 줄마다 「읽을 수 없는 블록 — 알 수 없는 식 \'SG\'」)', () => {
    for (const t of [body('MSG("ROUGH")\n'), body('N5 MSG ("ROUGH" << R1)\n', 'MSG ()\n'), body('', 'MSG("DONE")\n')])
      for (const n of ['a.nc', 'a.txt', 'PART.MPF']) {
        const p = program(t, n);
        expect([t, n, p.dialect, warns(p)]).toEqual([t, n, 'siemens', ['단위 코드(G70/G71)가 없어 mm로 봄']]);
        expect(timed(p)).toEqual(timed(program(`R1=0\n${t}`, n)));
      }
  });
  it('O 번호 줄·# 변수·M98 P(Fanuc 표지)가 든 글의 MSG("…")는 표지 하나라 전과 같이 그 줄이 없는 글의 방언, 따옴표 없는 MSG (글)·괄호 주석 안 (MSG "…")는 주석 그대로(가드)', () => {
    const got = [`O1\n${body('MSG("ROUGH")\n')}`, `#1=5\n${body('MSG("ROUGH")\n')}`, `M98 P100\n${body('MSG("ROUGH")\n')}`, body('MSG (CHECK TOOL)\n'), body('(MSG "ROUGH")\n')].map((t) => [
      program(t, 'a.nc').dialect,
      program(t.replace(/^.*MSG.*\n/m, ''), 'a.nc').dialect,
    ]);
    expect(got).toEqual([
      ['fanuc', 'fanuc'],
      ['iso', 'iso'],
      ['iso', 'iso'],
      ['iso', 'iso'],
      ['iso', 'iso'],
    ]);
  });
});

// ───────────────────────── ㉒ 539차에 찾아 고친 해석 ─────────────────────────
describe('㉒-1 같은 Siemens 낱말·사이클을 두 곳에 쓴 글의 알림은 난 줄마다', () => {
  // 낱말 줄을 0부터 6·9번 줄에 둔다(R1=0은 Siemens 표지). 같은 길을 그 줄 없이 쓴 글과 견준다
  const two = (w: string): string => `R1=0\nG17 G90 G71\nT1 D1\nM6\nS1000 M3\nG0 X0 Y0 Z5\n${w}\nG1 Z-1 F100\nX10\n${w}\nX20\nM30\n`;
  const once = (w: string): string => two(w).replace(`X10\n${w}\n`, 'X10\n');
  const CASES: [string, string][] = [
    ['BSPLINE', "Siemens 낱말 'BSPLINE'은(는) 무시함"],
    ['TRANSMIT', "Siemens 낱말 'TRANSMIT'은(는) 무시함"],
    ['TRANSMIT(1)', "Siemens 낱말 'TRANSMIT'은(는) 무시함"],
    ['FA[X]=100', "Siemens 낱말 'FA'은(는) 무시함"],
    ['PO[PL]=(1,2)', "Siemens 낱말 'PO'은(는) 무시함"],
    ['KX=5', "Siemens 낱말 'KX'은(는) 무시함"],
    ['KX="A"', "Siemens 낱말 'KX'은(는) 무시함"],
    ['CYCLE999(1)', 'Siemens 사이클 CYCLE999은(는) 지원하지 않음(그리지 않음)'],
    ['$A_OUT=1', '시스템 변수 $A_OUT 대입은 무시함'],
    ['$TC_DP6[1]=5', '$TC_DP6: 첨자가 [공구 번호, 날 번호] 꼴이 아님 — 무시함'],
    ['G500', 'G500(설정 원점 끄기)은 첫 작업 좌표계와 같은 원점으로 그림'],
    ['G147 X10 Y0 F100', 'G147(부드러운 접근·이탈)은 끝점까지 이송 직선으로 그림'],
    ['CYCLE800(1,"TC1",200000,57,0,0,0,0,30,0,0,0,0,-1,100,1)', 'CYCLE800: 기계 꼴(스윙 자료 _TC)을 몰라 기울인 평면은 작업 좌표만 돌려 그림 — 후퇴(_FR)·회전축 움직임은 그리지 않음'],
  ];
  it.each(CASES)('%s: 알림 하나에 난 줄 둘·모두 2번(경고를 다시 누르면 둘째 곳으로) — 한 곳에 쓴 글은 줄 하나, 길·시간은 같은 글을 한 곳에 쓴 것과 견줘 경고 밖은 그대로(전에는 낱말마다 처음 줄만 남아 둘째 곳으로 갈 길이 없었다)', (w, text) => {
    const p = program(two(w));
    expect([p.dialect, p.warningItems!.filter((x) => x.text === text).map((x) => [x.lines, x.count])]).toEqual(['siemens', [[[6, 9], 2]]]);
    expect(p.warnings.filter((x) => x.includes(text))).toEqual([`7번 줄: ${text} (모두 2번)`]);
    const q = program(once(w));
    expect(q.warningItems!.filter((x) => x.text === text).map((x) => [x.lines, x.count])).toEqual([[[6], 1]]);
  });
  it('ISO 「읽을 수 없는 블록」과 같은 꼴 — 같은 글을 Siemens 표지 없이 ISO로 읽으면 그 줄들(대조)', () => {
    const iso = program(two('BSPLINE').replace('R1=0\n', '').replace(' G71', ' G21'));
    expect([iso.dialect, iso.warningItems!.filter((x) => x.text.startsWith('읽을 수 없는 블록')).map((x) => [x.lines, x.count])]).toEqual(['iso', [[[5, 8], 2]]]);
  });
  it('되풀이(GOTOB)·부르기로 같은 줄을 여러 번 실행하면 줄 하나·모두 N번(ISO 「회전축(A·B·C)은 무시함」과 같은 셈)', () => {
    const p = program('R1=0\nG17 G90 G71\nT1 D1\nM6\nG0 X0 Y0 Z5\nLAB:\nASPLINE\nG1 X=R1*10 F100\nR1=R1+1\nIF R1<3 GOTOB LAB\nM30\n');
    expect(p.warningItems!.filter((x) => x.text.includes('ASPLINE')).map((x) => [x.lines, x.count])).toEqual([[[6], 3]]);
  });
  it('29군 기본값 알림(DIAMON·DIAMOF 전의 X)은 전과 같이 프로그램에 하나 — 자리가 아니라 프로그램 전체의 가정(가드)', () => {
    const p = program('R1=0\nG18 G90 G95 G71\nT1 D1\nS400 M3\nG0 X=RAC(50) Z10\nG1 X60 F0.2\nZ-20\nX80\nZ=DAC(-30)\nG0 Z10\nZ=DAC(-40)\nM30\n');
    expect(p.warningItems!.map((x) => [x.text.split(' ')[0], x.lines, x.count])).toEqual([
      ['지름·반지름', [5], 1],
      ['DAC·DIC·RAC·RIC는', [8, 10], 2],
    ]);
  });
  it('주축 정위치·알림처럼 길·시간을 바꾸지 않는 낱말(SPOS=·SPOS[n]=·MSG("…")·SOFT·G642)은 전과 같이 말없이(가드)', () => {
    for (const w of ['SPOS=0', 'SPOS[1]=90', 'MSG("A")', 'SOFT G642']) expect([w, warns(program(two(w)))]).toEqual([w, []]);
  });
});

describe('㉒-2 다른 확장자의 Sinumerik 주축 위치 SPOS=', () => {
  const body = (pre: string, z = 'G0 Z100'): string => `G17 G90\nT1 D1\nM6\nS1000 M3\nG0 X10 Y0 Z5\n${pre}${z}\nG1 Z-1 F100\nX20\nM30\n`;
  it('SPOS=·SPOSA=·SPOS[n]=가 든 .nc·.txt도 Siemens — 같은 블록의 이동까지 R 변수 표지를 단 글·.MPF와 같은 길과 경고(전에는 ISO로 읽혀 그 블록이 「읽을 수 없는 블록 — 알 수 없는 식 \'POS=0\'」, `G0 Z100 SPOS=0`은 Z100 이동이 빠졌다)', () => {
    for (const t of [body('', 'G0 Z100 SPOS=0'), body('SPOS=0\n'), body('N5 SPOSA=DC(90)\n'), body('SPOS[1]=180\n'), body('', 'G0 Z100 SPOS[2]=ACN(0)')])
      for (const n of ['a.nc', 'a.txt', 'PART.MPF']) {
        const p = program(t, n);
        expect([t, n, p.dialect, warns(p)]).toEqual([t, n, 'siemens', ['단위 코드(G70/G71)가 없어 mm로 봄']]);
        expect(timed(p)).toEqual(timed(program(`R1=0\n${body('')}`, n)));
      }
  });
  it('O 번호 줄·# 변수·M98 P(Fanuc 표지)가 든 글의 SPOS=는 표지 하나라 전과 같이 그 줄이 없는 글의 방언, Beckhoff `M19 S.POS=180`·괄호 주석 안 (SPOS=0)은 Siemens 표지가 아님(가드)', () => {
    const got = [`O1\n${body('SPOS=0\n')}`, `#1=5\n${body('SPOS=0\n')}`, `M98 P100\n${body('SPOS=0\n')}`, body('M19 S.POS=180\n'), body('(SPOS=0)\n')].map((t) => [
      program(t, 'a.nc').dialect,
      program(t.replace(/^.*POS.*\n/m, ''), 'a.nc').dialect,
    ]);
    expect(got).toEqual([
      ['fanuc', 'fanuc'],
      ['iso', 'iso'],
      ['iso', 'iso'],
      ['iso', 'iso'],
      ['iso', 'iso'],
    ]);
  });
});

// ───────────────────────── ㉓ 542차에 찾아 고친 해석 ─────────────────────────
describe('㉓-1 Sinumerik 시스템 변수 줄($A_OUT[1]=1·$AC_TIMER[1]=0 — $ + 접두 글자 + _)', () => {
  const body = (pre: string, units = 'G71'): string => `G17 G90 ${units}\nT1 D1\nM6\nS1000 M3\n${pre}G0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nG4 F2\nM30\n`;
  const CASES: [string, string][] = [
    ['$A_OUT[1]=1', '$A_OUT'],
    ['N5 $A_OUT[1]=1', '$A_OUT'],
    ['$AC_TIMER[1]=0', '$AC_TIMER'],
    ['$A_DBB[1]=1', '$A_DBB'],
    ['$A_OUT=1', '$A_OUT'],
    ['$$SA_OSCILL_REVERSE_POS2[Z]=10', '$$SA_OSCILL_REVERSE_POS2'],
  ];
  it.each(CASES)('%s가 든 .nc·.txt·PART.MPF는 Siemens — G71·G70 단위, G4 F2 휴지가 R 변수 표지를 단 글과 같고 알림은 「시스템 변수 … 대입은 무시함」 하나(전에는 줄 첫 $를 GRBL 명령으로 보아 GRBL — 「지원하지 않는 G71」, G70 인치를 mm로, 휴지 0초)', (w, v) => {
    for (const units of ['G71', 'G70'])
      for (const n of ['a.nc', 'a.txt', 'PART.MPF']) {
        const p = program(body(`${w}\n`, units), n);
        expect([w, units, n, p.dialect, p.units, warns(p)]).toEqual([w, units, n, 'siemens', units === 'G70' ? 'inch' : 'mm', [`시스템 변수 ${v} 대입은 무시함`]]);
        expect({ ...timed(p), warnings: [] }).toEqual({ ...timed(program(`R1=0\n${body('', units)}`, n)), warnings: [] });
      }
  });
  it('GRBL 명령($H·$X·$J=…·$32=1·$$·$#·$G·$I·$N0=…·$C·$RST=$·$SLP — 밑줄 없음)이 든 글은 전과 같이 GRBL, O 번호 줄(Fanuc 표지)이 든 글의 $A_OUT[1]=1은 표지 하나라 GRBL이 아닌 Fanuc(가드)', () => {
    const g = 'G21 G90\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n';
    for (const c of ['$H', '$X', '$J=G91 X10 F100', '$32=1', '$$', '$#', '$G', '$I', '$N0=G21', '$C', '$RST=$', '$SLP']) expect([c, program(`${c}\n${g}`).dialect]).toEqual([c, 'grbl']);
    expect(program(`O1\n$A_OUT[1]=1\n${g}`).dialect).toBe('fanuc');
  });
});

describe('㉓-2 배열 꼴 시스템 변수 대입의 알림', () => {
  const two = (w: string): string => `R1=0\nG17 G90 G71\nT1 D1\nM6\nS1000 M3\nG0 X0 Y0 Z5\n${w}\nG1 Z-1 F100\nX10\n${w}\nX20\nM30\n`;
  it.each([
    ['$A_DBB[1]=1', '$A_DBB'],
    ['$AC_MARKER[2]=$AC_MARKER[2]+1', '$AC_MARKER'],
    ['$A_OUT[R1+1]=0', '$A_OUT'],
  ])('%s: 배열 꼴이 아닌 $A_OUT=1과 같은 「시스템 변수 … 대입은 무시함」(난 줄 둘·모두 2번 — 전에는 「Siemens 낱말 \'…\'은(는) 무시함」), 길·시간은 그 줄 없는 글과 같음', (w, v) => {
    const p = program(two(w));
    expect([p.dialect, p.warningItems!.map((x) => [x.text, x.lines, x.count])]).toEqual(['siemens', [[`시스템 변수 ${v} 대입은 무시함`, [6, 9], 2]]]);
    expect({ ...timed(p), warnings: [] }).toEqual({ ...timed(program(two(w).split(`${w}\n`).join(''))), warnings: [] });
  });
  it('$가 아닌 배열 꼴 FA[X]=100은 전과 같이 「Siemens 낱말 \'FA\'은(는) 무시함」, SPOS[1]=90은 말없이(가드)', () => {
    expect(warns(program(two('FA[X]=100')))).toEqual(["Siemens 낱말 'FA'은(는) 무시함"]);
    expect(warns(program(two('SPOS[1]=90')))).toEqual([]);
  });
});

// ───────────────────────── ㉔ 543차에 찾아 고친 해석 ─────────────────────────
describe('㉔-1 LinuxCNC 주축 고르기 낱말 $n(M3 $0 S1000)', () => {
  // LinuxCNC 설명서 M-code 「M3, M4, M5 Spindle Control」: $로 주축을 고르고, $가 없으면 주축 0, $-1은 켜진 주축 모두. 전에는 ISO로 읽혀 그 블록이
  // 「읽을 수 없는 블록 — 알 수 없는 글자 '$'」라 같은 블록의 M3·S가 빠졌다(이동의 회전수 0)
  const emc = (spin: string, stop: string): string => `G21 G90 G17\nT1 M6\n${spin}\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\n${stop}\nG0 Z5\nM2\n`;
  const pathOf = (p: NcProgram): Record<string, unknown> => {
    const m = p.moves;
    const n = m.count;
    return { kind: Array.from(m.kind.subarray(0, n)), points: list(m.points, 3 * (n + 1), 1e5), ...Object.fromEntries((['feed', 'spindle', 'tool', 'time'] as const).map((k) => [k, list(m[k], n, 1e3)])), warnings: warns(p) };
  };
  const CASES: [string, string][] = [
    ['M3 $0 S1000', 'M5 $0'],
    ['S1000 M3 $0', 'M5'],
    ['M3 $-1 S1000', 'M5 $-1'],
    ['M3$0S1000', 'M5$0'],
    ['M4 $0 S1000', 'M5 $0'],
  ];
  it.each(CASES)('%s … %s가 든 .ngc·.nc·.txt는 LinuxCNC — $ 없이 (LINUXCNC) 표지를 단 글과 같은 길·회전수·시간이고 알림 없음', (spin, stop) => {
    const plainOf = (s: string): string => s.replace(/\s*\$-?\d+/g, '');
    for (const n of ['a.ngc', 'a.nc', 'a.txt']) {
      const p = program(emc(spin, stop), n);
      const base = program(`(LINUXCNC)\n${emc(plainOf(spin), plainOf(stop))}`, n);
      expect([spin, n, p.dialect, pathOf(p)]).toEqual([spin, n, 'linuxcnc', pathOf(base)]);
      expect(Math.abs(p.moves.spindle[1]!)).toBe(1000);
    }
  });
  it('주축 0·켜진 주축 모두($-1)가 아닌 $1은 한 주축으로 세고 「주축 고르기 $1은(는) 무시함」(난 줄마다 — 길·시간은 $ 없는 글과 같음), 네 사전에 글이 있음', () => {
    const p = program(emc('M3 $1 S1000', 'M5 $1'));
    const base = program(`(LINUXCNC)\n${emc('M3 S1000', 'M5')}`);
    const W = '주축 고르기 $1은(는) 무시함 — S·M3·M4·M5를 한 주축으로 셈';
    expect([p.dialect, p.warningItems!.map((x) => [x.text, x.lines])]).toEqual(['linuxcnc', [[W, [2, 6]]]]);
    expect({ ...pathOf(p), warnings: [] }).toEqual({ ...pathOf(base), warnings: [] });
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(W, code), `${code}: ${W}`).not.toMatch(/[가-힣]/);
  });
  it('GRBL 설정·명령($0=10·$100=250·$H — 줄 첫 $), 주석 안 (M3 $0), Siemens 시스템 변수 읽기(R1=$AA_IM[X])·알림 글 안 $는 LinuxCNC 표지가 아님(가드)', () => {
    const g = 'G21 G90\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n';
    for (const c of ['$0=10', '$100=250', '$H']) expect([c, program(`${c}\n${g}`).dialect]).toEqual([c, 'grbl']);
    expect(program(`(M3 $0 S1000)\n${g}`).dialect).toBe('iso');
    expect(program(`G17 G90 G71\nR1=$AA_IM[X]\n${g}`).dialect).toBe('siemens');
    expect(program(`G17 G90 G71\nMSG("PART $1")\n${g}`).dialect).toBe('siemens');
  });
});

// ───────────────────────── ㉕ 544차에 찾아 고친 해석 ─────────────────────────
describe('㉕-1 LinuxCNC 줄 첫 주축 고르기 낱말 $n($0 M3 S1000)', () => {
  // LinuxCNC 설명서 G-code 개요 10절 — 줄의 낱말은 순서를 바꿔도 뜻이 같다. 전에는 줄 첫 $라 GRBL로 읽히거나(LinuxCNC로 읽혀도) 그 줄이 말없이 빠져
  // 같은 줄의 M3·S가 없어졌다(뒤 이동의 회전수 0, 알림 없음)
  const emc = (spin: string, stop: string): string => `G21 G90 G17\nT1 M6\n${spin}\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\n${stop}\nG0 Z5\nM2\n`;
  const pathOf = (p: NcProgram): Record<string, unknown> => {
    const m = p.moves;
    const n = m.count;
    return { kind: Array.from(m.kind.subarray(0, n)), points: list(m.points, 3 * (n + 1), 1e5), ...Object.fromEntries((['feed', 'spindle', 'tool', 'time'] as const).map((k) => [k, list(m[k], n, 1e3)])), warnings: warns(p) };
  };
  const CASES: [string, string][] = [
    ['$0 M3 S1000', 'M5'],
    ['$0 M3 S1000', 'M5 $0'],
    ['$-1 M3 S1000', '$-1 M5'],
    ['$0M3S1000', '$0M5'],
    ['$0 S1000 M4', '$0 M5'],
  ];
  it.each(CASES)('%s … %s가 든 .ngc·.nc·.txt는 LinuxCNC — $ 없이 (LINUXCNC) 표지를 단 글과 같은 길·회전수·시간이고 알림 없음', (spin, stop) => {
    const plainOf = (s: string): string => s.replace(/\s*\$-?\d+\s*/g, ' ').trim();
    for (const n of ['a.ngc', 'a.nc', 'a.txt']) {
      const p = program(emc(spin, stop), n);
      const base = program(`(LINUXCNC)\n${emc(plainOf(spin), plainOf(stop))}`, n);
      expect([spin, n, p.dialect, pathOf(p)]).toEqual([spin, n, 'linuxcnc', pathOf(base)]);
      expect(Math.abs(p.moves.spindle[1]!)).toBe(1000);
    }
  });
  it('줄 첫 $1은 한 주축으로 세고 「주축 고르기 $1은(는) 무시함」(543차 글 — 길·시간은 $ 없는 글과 같음)', () => {
    const p = program(emc('$1 M3 S1000', '$1 M5'));
    const base = program(`(LINUXCNC)\n${emc('M3 S1000', 'M5')}`);
    expect([p.dialect, p.warningItems!.map((x) => [x.text, x.lines])]).toEqual(['linuxcnc', [['주축 고르기 $1은(는) 무시함 — S·M3·M4·M5를 한 주축으로 셈', [2, 6]]]]);
    expect({ ...pathOf(p), warnings: [] }).toEqual({ ...pathOf(base), warnings: [] });
  });
  it('GRBL 설정·명령($0=10·$100=250·$N0=…·$J=…·$H·$$ — 줄 첫 $ 뒤 = 또는 글자)은 그대로 GRBL이고 그 줄은 건너뜀(가드)', () => {
    const g = 'G21 G90\nM3 S1000\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n';
    const ref = pathOf(program(`(GRBL)\n${g}`));
    for (const c of ['$0=10', '$100=250', '$N0=G20 G90', '$J=G91 X10 F100', '$H', '$$']) {
      const p = program(`${c}\n${g}`);
      expect([c, p.dialect, pathOf(p)]).toEqual([c, 'grbl', ref]);
    }
  });
});

// ───────────────────────── ㉖ 546차에 찾아 고친 해석 ─────────────────────────
describe('㉖-1 Siemens로 읽지 않는 글의 줄 첫 시스템 변수 대입($A_OUT[1]=1 — O 번호 줄·o-코드가 든 글)', () => {
  // 542차는 그런 줄이 든 표지 없는 글을 Siemens로 읽었다. O 번호 줄(Fanuc)·o-코드(LinuxCNC) 표지가 함께 있으면 표지 하나라 그 방언으로 읽고(542차 가드),
  // 그 줄은 GRBL 명령처럼 말없이 건너뛰었다 — 출력·타이머 대입이 빠진 줄 몰랐다. 이제 Siemens 해석기와 같은 「시스템 변수 … 대입은 무시함」(그 줄마다)
  const g = 'G21 G90\nT1 M6\nS1000 M3\nG0 X10 Y0 Z5\nG1 Z-1 F100\nX20\nM30\n';
  const O = 'O1000\n';
  const CASES: [string, string, string, string][] = [
    ['O 번호 줄', '$A_OUT[1]=1', '$A_OUT', O],
    ['O 번호 줄', 'N5 $A_OUT[1]=1', '$A_OUT', O],
    ['O 번호 줄', '$AC_TIMER[1]=0', '$AC_TIMER', O],
    ['O 번호 줄', '$a_out[1] = 1', '$A_OUT', O],
    ['O 번호 줄', '$A_OUT=1', '$A_OUT', O],
    ['O 번호 줄', '$$SA_OSCILL_REVERSE_POS2[Z]=10', '$$SA_OSCILL_REVERSE_POS2', O],
    ['o-코드 부프로그램', '$A_OUT[1]=1', '$A_OUT', 'o100 sub\no100 endsub\n'],
  ];
  it.each(CASES)('%s가 든 글의 %s: 그 줄에 「시스템 변수 %s 대입은 무시함」 하나, 길·시간은 그 줄 없는 글과 같음(전에는 알림 0 — 블록 번호가 앞이면 「읽을 수 없는 블록 — 알 수 없는 글자 \'$\'」)', (_label, w, v, head) => {
    const p = program(`${head}${w}\n${g}`);
    const line = head.split('\n').length - 1;
    expect([w, p.dialect === 'fanuc' || p.dialect === 'linuxcnc', p.warningItems!.map((x) => [x.text, x.lines])]).toEqual([w, true, [[`시스템 변수 ${v} 대입은 무시함`, [line]]]]);
    expect({ ...timed(p), warnings: [] }).toEqual({ ...timed(program(`${head}${g}`)), warnings: [] });
  });
  it('되풀이 안의 줄은 난 줄 하나로 모아 「모두 N번」, 네 사전에 글이 있음', () => {
    const p = program(`O1000\n#1=0\nWHILE [#1 LT 3] DO1\n$A_OUT[1]=#1\n#1=#1+1\nEND1\n${g}`);
    expect([p.dialect, p.warningItems!.map((x) => [x.text, x.lines, x.count])]).toEqual(['fanuc', [['시스템 변수 $A_OUT 대입은 무시함', [3], 3]]]);
    const W = '시스템 변수 $A_OUT 대입은 무시함';
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(W, code), `${code}: ${W}`).not.toMatch(/[가-힣]/);
  });
  it('GRBL 설정·명령($H·$J=…·$N0=…·$RST=$ — 밑줄 꼴 아님)과 LinuxCNC $0 M3은 전과 같이 알림 없음(가드)', () => {
    for (const c of ['$H', '$X', '$J=G91 X10 F100', '$32=1', '$$', '$N0=G21', '$RST=$', '$SLP']) {
      const p = program(`(GRBL)\n${c}\n${g}`);
      expect([c, p.dialect, warns(p)]).toEqual([c, 'grbl', []]);
    }
    expect(warns(program(`O1000\n$0 M3 S1000\n${g}`)).filter((w) => w.includes('시스템 변수'))).toEqual([]);
  });
});
