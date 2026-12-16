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
 * 아직 어긋나 뺀 것(README 남은 일 521차 줄): `/1 N99`처럼 번호 붙은 `/` 뒤의 GOTO 자리, Heidenhain 블록 앞 `/`, 인치 Heidenhain 프로그램의 F(1/10 inch/min)
 */
import { describe, expect, it } from 'vitest';
import { checkNcInput, parseForView } from '../src/app/payload';
import { detectNcFormat, parseNcFile, type NcFileKind, type NcProgram } from '../src/index';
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
  소문자: { on: nc, f: inCode((s) => s.toLowerCase()) },
  '앞자리 0(G1 → G01)': { on: nc, f: words((a, v) => (/[GMHDN]/.test(a) && /^\d$/.test(v) ? `0${v}` : v)) },
  '앞자리 0 빼기(M03 → M3)': { on: nc, f: words((a, v) => (/[GM]/.test(a) ? v.replace(/^0+(?=\d)/, '') : v)) },
  '소수 끝 0(10. → 10.00)': { on: nc, f: words((a, v) => (v.includes('.') && !/[GM]/.test(a) ? `${v}00` : v)) },
  '정수부 0 빼기(0.5 → .5)': { on: nc, f: words((a, v) => (/[GM]/.test(a) ? v : v.replace(/^([-+]?)0+(?=\.\d)/, '$1'))) },
  '+ 부호': { on: (l) => nc(l), f: words((a, v) => (/[XYZIJKRUW]/.test(a) && /^[\d.]/.test(v) ? `+${v}` : v)) },
  '좌표 낱말 거꾸로': { on: nc, f: reorder((gm, rest) => [...gm, ...rest.reverse()]) },
  'G·M을 뒤로': { on: nc, f: reorder((gm, rest) => [...rest, ...gm]) },
  '블록 앞 /(건너뛰기 끔)': { on: nc, f: inCode((s) => s.replace(/^\s*(?=[^\s/])/, '/'), plain) },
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
const lathe = (body: string): string => `O2\nG21 G18 G40 G99\nT0101\nG97 S800 M3\nG0 X50 Z2\n${body}\nG0 X100 Z100\nM30\n`;
const sie = (body: string, sub = ''): string => `DEF REAL TIEFE=-5\nG17 G90 G71 G40\nT1 D1\nM6\nS3000 M3\nG0 X0 Y0 Z5\n${body}\nG0 Z50\nM30\n${sub}`;
const emc = (body: string): string => `(LINUXCNC)\nG21 G17 G90 G40 G49 G80\nT1 M6\nS3000 M3\nG0 X0 Y0 Z5\n${body}\nG0 Z50\nM2\n`;
const tnc = (body: string[], sub: string[] = []): string =>
  ['BEGIN PGM A MM', 'BLK FORM 0.1 Z X+0 Y+0 Z-20', 'BLK FORM 0.2 X+100 Y+100 Z+0', 'TOOL CALL 1 Z S3000', 'L Z+50 R0 FMAX M3', 'L X+0 Y+0 R0 FMAX', 'L Z+5 FMAX', ...body, 'L Z+50 FMAX M30', ...sub, 'END PGM A MM'].map((s, i) => `${i} ${s}\n`).join('');
const din = (body: string[]): string => `%A G71 *\n${['T1 G17 S3000', 'G00 G40 G90 X+0 Y+0 Z+5 M3', ...body, 'G00 Z+50'].map((s, i) => `N${10 * i + 10} ${s} *\n`).join('')}N99999999 %A G71 *\n`;
const C200 = 'CYCL DEF 200 DRILLING Q200=+2 Q201=-5 Q206=+100 Q202=+5 Q210=+0 Q203=+0 Q204=+5 Q211=+0';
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
