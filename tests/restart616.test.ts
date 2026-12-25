/**
 * 616차: 멈춘 줄부터 다시 돌리는 프로그램(src/restart.ts). 답은 프로그램을 손으로 따라가 적은 것이다.
 * 네 컨트롤러의 꼴로 지은 무작위 프로그램의 줄마다 만든 쪽의 표와 견준 것은 README 616차 문단에 있다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { makeRestart, moveMapped, sameAfter, type RestartResult } from '../src/restart';

const enc = new TextEncoder();
const read = (name: string, b: Uint8Array, o: object = {}): NcPayload => parseForView(name, b.slice(), o).nc!;
const made = (nc: NcPayload, b: Uint8Array, line: number): RestartResult => {
  const g = makeRestart(nc, b, line - 1);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
/** 되살리는 줄들과 다시 읽어 다른 데, 짓지 않았으면 까닭의 앞머리 */
function at(name: string, text: string, line: number, o: object = {}): string[] {
  const b = enc.encode(text);
  const nc = read(name, b, o);
  const r = made(nc, b, line);
  if (!r.ok) return [`${r.whys[0]!.text.slice(0, 12)} @${r.whys[0]!.line + 1}`, `권함 ${r.near.map((x) => x + 1).join()}`];
  const diff = sameAfter(nc, read(name, r.made.bytes, o), r.made);
  return [...r.made.head.map((x) => x.text), ...(diff ? [`다름: ${diff.what}`] : [])];
}

const ISO = `%
O0001 (BRACKET)
(T3 D10 ENDMILL)
G21 G17 G40 G49 G80 G90
T3 M6
G54
T4
S6000 M3
G0 X10. Y10.
G43 H3 Z50. M8
Z2.
G1 Z-3. F200.
X60. F900.
G3 X50. Y20. R10.
G1 X10.
G0 Z50.
X80. Y80.
Z2.
G1 Z-6. F200.
G41 D3 X90. F900.
Y100.
G40 X80.
G0 Z50.
M9
G91 G28 Z0.
G90
M6
G55
S2000 M3
G0 X20. Y20.
G43 H4 Z50.
G99 G81 Z-10. R2. F150.
X40.
G80
G0 Z50.
G91 G28 Z0.
M30
%
`;
const HEI = `0 BEGIN PGM PLATTE MM
1 BLK FORM 0.1 Z X+0 Y+0 Z-20
2 BLK FORM 0.2 X+100 Y+100 Z+0
3 TOOL CALL 5 Z S4000 F600
4 L Z+100 R0 FMAX M3
5 L X-10 Y+20 R0 FMAX M8
6 L Z+2 R0 FMAX
7 L Z-3 R0 F200
8 L X+50 F800
9 CC X+50 Y+40
10 C X+70 Y+40 DR+
11 L Z+100 R0 FMAX
12 TOOL CALL 7 Z S1500 F150
13 L Z+100 R0 FMAX M3
14 CYCL DEF 200 DRILLING ~
  Q200=2 ;SET-UP ~
  Q201=-10 ;DEPTH ~
  Q206=150 ;FEED ~
  Q202=5 ;PECK ~
  Q210=0 ;DWELL ~
  Q203=+0 ;SURFACE ~
  Q204=50 ;2ND ~
  Q211=0 ;DWELL
15 L X+20 Y+20 R0 FMAX M99
16 L X+80 Y+20 R0 FMAX M99
17 L Z+100 R0 FMAX M30
18 END PGM PLATTE MM
`;
const SIE = `%_N_TASCHE_MPF
G17 G90 G71 G40 G94
G54
FFWON
T="SF10"
M6
D1
S5000 M3
G0 X10 Y10
Z50 M8
Z2
G1 Z-3 F200
X60 F900
G0 Z50
G0 SUPA Z0 D0
T="BO8"
M6
D1
S2000 M3
G0 X20 Y20
Z50 M8
MCALL CYCLE81(50,0,2,-10)
X20 Y20
MCALL
G0 SUPA Z0 D0
M30
`;

describe('멈춘 줄부터 다시 돌리는 프로그램', () => {
  it('깎던 가운데: 올리고, 공구 · 좌표계 · 주축, 시작점의 위, 길이 보정, 깎는 높이까지만 급속, 이송으로 내려간다. 그 뒤는 처음 바이트 그대로다', () => {
    expect(at('a.nc', ISO, 14)).toEqual(['G21 G90 G17 G40 G80 G49 G94', 'G91 G28 Z0.', 'G90', 'T3 M6', 'T4', 'G54', 'S6000 M3', 'G0 X60. Y10.', 'G0 G43 H3 Z50.', 'M8', 'G0 Z2.', 'G1 Z-3. F200.', 'F900.']);
    const b = enc.encode(ISO.replace(/\n/g, '\r\n'));
    const r = made(read('a.nc', b), b, 14);
    const text = new TextDecoder().decode(r.ok ? r.made.bytes : new Uint8Array());
    expect([text.startsWith('%\r\nO0001 (BRACKET)\r\n(T3 D10 ENDMILL)\r\n(RESTART FROM LINE 14)\r\nG21 G90 G17 G40 G80 G49 G94 (SAFE START)\r\n'), text.split('(ORIGINAL PROGRAM)\r\n')[1], /[^\x00-\x7f]/.test(text)]).toEqual([true, ISO.split('\n').slice(13).join('\r\n'), false]);
  });

  it('공구를 바꾸는 줄: 앞 공구를 다시 꽂지 않고, 미리 불러 둔 공구만 되살린다. 좌표계는 시작점의 것과 고른 줄의 것을 가른다', () => {
    expect(at('a.nc', ISO, 27)).toEqual(['G21 G90 G17 G40 G80 G49 G94', 'G91 G28 Z0.', 'G90', 'T4', 'G54', 'G0 X80. Y100.', 'F900.']);
    expect(at('a.nc', ISO, 29)).toEqual(['G21 G90 G17 G40 G80 G49 G94', 'G91 G28 Z0.', 'G90', 'T4 M6', 'G54', 'S6000', 'G0 X80. Y100.', 'G55', 'F900.']);
  });

  it('나쁜 자리는 짓지 않고 까닭과 가까운 좋은 줄을 돌려준다', () => {
    const say = [8, 21, 33, 37, 38].map((l) => at('a.nc', ISO, l).join(' | '));
    expect(say).toEqual(['첫 이동보다 앞입니다. @8 | 권함 11', '반경 보정을 켠 동안입 @20 | 권함 19,27', '고정 사이클을 켠 동안 @32 | 권함 32,35', '이 줄 뒤에는 이동이  @37 | 권함 35', '부프로그램 안이거나 주 @38 | 권함 35']);
    const lines = (add: string): string => `G21 G90 G17\nT1 M6\nG54\nS900 M3\nG0 X0 Y0\nG43 H1 Z20.\n${add}\nG1 Z-1. F100.\nX5.\nM30\n`;
    const why = ['M142', '#1=5', 'G10 L2 P1 Z1.', 'M98 P77', 'G68 X0 Y0 R9.', 'G0 A5.', '/M9', 'G93', 'M5'].map((x) => at('a.nc', lines(x), 9)[0]);
    expect(why).toEqual(['뜻을 모르는 「M142 @7', '변수나 식, 조건이 있 @7', '원점이나 보정 값을 프 @7', '부프로그램 O77을(를 @7', '좌표를 돌리거나 옮기거 @7', '회전축을 쓰는 프로그램 @7', '건너뛰기 표시(/)가  @7', '이송을 이동마다의 시간 @7', '깎는 높이에 있는데 주 @7']);
    expect(at('a.nc', '(T0101 OD)\nG21 G99 G97 S1000 M3\nT0101\nG0 X50 Z2\nG1 Z-20 F0.2\nG0 X60\nM30\n', 6)[0]).toBe('선반 프로그램은 짓지  @0');
  });

  it('증분 · 고속 가공 · 부프로그램 뒤 · 정면 가공의 상태를 되살린다', () => {
    const one = (body: string, line: number): string[] => at('a.nc', `G20 G90 G17\nT2 M6\nG55\nS4000 M3\nG0 X1.5 Y.5\nG43 H2 Z2.\n${body}\nM30\nO1000\nG0 Z.1\nG1 Z-.2 F5.\nG91 X1. F30.\nG90 G0 Z2.\nM99\n`, line).slice(7);
    expect(one('Z.1\nG1 Z-.125 F10.\nG91\nX1. F30.\nY.75', 11)).toEqual(['G0 G43 H2 Z2.', 'G0 Z0.1', 'G1 Z-0.125 F10.', 'G91 F30.']);
    // 처음 내려와 선 Z2는 어느 이동의 끝점도 아니다: 깎던 자리(Z-0.1)로 급속이 가면 안 된다
    expect(one('G5.1 Q1\nG1 Z-.1 F10.\nX2.', 9)).toEqual(['G0 G43 H2 Z2.', 'G1 Z-0.1 F10.', 'G5.1 Q1']);
    expect(one('M98 P1000\nX3.\nM98 P1000', 8)).toEqual(['G0 G43 H2 Z2.', 'F30.']);
    // 모든 이송이 Z-1에만 있다: 깎던 자리까지 급속으로 가지 않는다
    expect(at('a.nc', 'G21 G90 G17\nT2 M6\nG54\nS900 M3\nG0 X-9. Y0\nG43 H2 Z50.\nZ-1.\nG1 X80. F500.\nY8.\nX-9.\nG0 Z50.\nM30\n', 9).slice(-3)).toEqual(['G0 G43 H2 Z50.', 'G0 Z4.', 'G1 Z-1. F500.']);
  });

  it('Heidenhain: 사이클의 값과 원 중심까지. 이어 적은 블록의 가운데는 짓지 않는다', () => {
    expect(at('p.h', HEI, 11)).toEqual(['TOOL CALL 5 Z S4000 F800', 'L Z+100 R0 FMAX M3', 'L X+50 Y+20 R0 FMAX', 'L M8', 'L Z+2 R0 FMAX', 'L Z-3 R0 F200', 'L F800', 'CC X+50 Y+40']);
    expect(at('p.h', HEI, 25)).toEqual(['TOOL CALL 7 Z S1500 F150', 'L Z+100 R0 FMAX M3', 'L X+20 Y+20 R0 FMAX', 'L M8', 'L Z+50 R0 FMAX', 'CYCL DEF 200 DRILLING ~\nQ200=2 ~\nQ201=-10 ~\nQ206=150 ~\nQ202=5 ~\nQ210=0 ~\nQ203=+0 ~\nQ204=50 ~\nQ211=0', 'CC X+50 Y+40']);
    expect(at('p.h', HEI, 18)[0]).toBe('여러 줄로 이어 적은  @15');
  });

  it('Sinumerik: 프로그램이 쓰는 줄로 올리고, 이름으로 부른 공구는 이름으로 견준다', () => {
    expect(at('k.mpf', SIE, 13)).toEqual(['G71 G90 G40 G94', 'G0 SUPA Z0 D0', 'T="SF10"', 'M6', 'G54', 'S5000 M3', 'G0 X10. Y10.', 'G0 Z50. D1', 'M8', 'G0 Z2.', 'G1 Z-3. F200', 'FFWON', 'G17']);
    expect(at('k.mpf', SIE, 16)).toEqual(['G71 G90 G40 G94', 'G0 SUPA Z0 D0', 'G54', 'G0 X60. Y10.', 'M8', 'FFWON', 'G17 F900']);
    expect(at('k.mpf', SIE, 23)).toEqual(['고정 사이클을 켠 동안 @22', '권함 22']);
    expect(at('k.mpf', SIE.replace(/G0 SUPA Z0 D0\n/g, ''), 13)[0]).toBe('프로그램에 공구를 기계 @0');
  });

  it('되살리는 줄이 하나라도 모자라면 다시 읽은 견줌이 무엇이 다른지 안다. 이은 이동은 처음 파일의 앞줄과 이어진다', () => {
    const b = enc.encode(ISO);
    const nc = read('a.nc', b);
    const r = made(nc, b, 14);
    if (!r.ok) throw new Error();
    const text = new TextDecoder().decode(r.made.bytes);
    const without = (row: string): string | undefined => sameAfter(nc, read('a.nc', enc.encode(text.replace(new RegExp(`^${row}.*\n`, 'm'), ''))), { ...r.made, at: r.made.at - 1 })?.what;
    expect(['T3 M6', 'S6000 M3', 'G0 G43 H3', 'M8', 'F900', 'G0 X60', 'G1 Z-3'].map(without)).toEqual(['공구', '주축', '상태', '상태', '이송', '출발점', '끝점']);
    const now = read('a.nc', r.made.bytes);
    const all = moveMapped(nc, now, r.made).moves;
    const tail = nc.moves.count - r.made.move;
    expect([all.count, [...all.points.slice(-tail * 3)], [...all.line.slice(-tail)], all.line[r.made.move]! >= nc.source.lineCount]).toEqual([r.made.move + now.moves.count, [...nc.moves.points.slice(-tail * 3)], [...nc.moves.line.slice(-tail)], true]);
  });

  it('짓지 않는 까닭과 더한 줄의 까닭이 모두 네 언어로 옮겨진다', () => {
    const texts = [...readFileSync('src/restart.ts', 'utf8').matchAll(/(['`])((?:(?!\1).)*[가-힣](?:(?!\1).)*)\1/g)].map((m) => m[2]!.replace(/\$\{[^}]*\}/g, 'O77')).filter((x) => /[가-힣]{2}.*\.$/.test(x));
    expect([texts.length > 50, texts.flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(l, x)) ? [`${l}: ${x}`] : [])))]).toEqual([true, []]);
  });
});
