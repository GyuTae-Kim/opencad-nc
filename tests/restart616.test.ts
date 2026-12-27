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
const made = (nc: NcPayload, b: Uint8Array, line: number, known: string[] = []): RestartResult => {
  const g = makeRestart(nc, b, line - 1, new Set(known));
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
    const why = ['M198 P5', '#1=5', 'G10 L2 P1 Z1.', 'M98 P77', 'G68 X0 Y0 R9.', 'G0 A5.', '/M9', 'G93', 'M5'].map((x) => at('a.nc', lines(x), 9)[0]);
    expect(why).toEqual(['「M198」은(는) 컨 @7', '변수나 식, 조건이 있 @7', '원점이나 보정 값을 프 @7', '부프로그램 O77을(를 @7', '좌표를 돌리거나 옮기거 @7', '회전축을 쓰는 프로그램 @7', '건너뛰기 표시(/)가  @7', '이송을 이동마다의 시간 @7', '깎는 높이에 있는데 주 @7']);
    expect(at('a.nc', '(T0101 OD)\nG21 G99 G97 S1000 M3\nT0101\nG0 X50 Z2\nG1 Z-20 F0.2\nG0 X60\nM30\n', 6)[0]).toBe('선반 프로그램은 짓지  @0');
  });

  it('617차: 뜻을 모르는 M 코드는 모아 묻고, 모두 표시했을 때만 짓는다. 무엇을 그렇게 보았는지 파일의 주석에 적는다', () => {
    const text = 'G21 G90 G17\nT1 M6 M60\nG54\nS900 M3\nM31 (CONVEYOR)\nG0 X0 Y0 M83\nG43 H1 Z20.\n/M31\nM98 P9\nG1 Z-1. F100.\nX5.\nM30\nO9\nM33\nG0 Z20.\nM99\n';
    const b = enc.encode(text);
    const nc = read('a.nc', b);
    const ask = (line: number, known: string[] = []): string[] => {
      const r = made(nc, b, line, known);
      return r.ok ? ['지음', ...r.made.took.map((x) => x.code)] : [...r.whys.map((x) => x.text.slice(0, 6)), ...r.asks.map((x) => `${x.code} ${x.line + 1}번 줄 ${x.count}번`)];
    };
    expect([ask(11), ask(11, ['M31', 'M60', 'M83']), ask(11, ['M31', 'M33', 'M60', 'M83']), ask(8, ['M31', 'M60'])]).toEqual([['M60 2번 줄 1번', 'M31 5번 줄 2번', 'M83 6번 줄 1번', 'M33 14번 줄 1번'], ['M33 14번 줄 1번'], ['지음', 'M60', 'M31', 'M83', 'M33'], ['M83 6번 줄 1번']]);
    const r = made(nc, b, 11, ['M31', 'M33', 'M60', 'M83']);
    if (!r.ok) throw new Error();
    const file = new TextDecoder().decode(r.made.bytes);
    expect([file.split('\n').slice(0, 3), r.made.head.some((x) => /M(?:31|33|60|83)/.test(x.text)), sameAfter(nc, read('a.nc', r.made.bytes), r.made)]).toEqual([['(RESTART FROM LINE 11)', '(M CODES MARKED BY USER AS NO STATE CHANGE, NOT REPEATED:)', '(M60 M31 M83 M33)'], false, null]);
  });

  it('617차: 컨트롤러의 코드와 탭 준비(M29)는 표시로 지날 수 없다. Heidenhain의 CYCL CALL M3은 주축을 켠 것이다', () => {
    const one = (code: string, o: object, name = 'a.nc'): string => {
      const b = enc.encode(`G21 G90 G17\nT1 M6\nG54\nS900 M3\nG0 X0 Y0\nG43 H1 Z20.\n${code}\nG1 Z-1. F100.\nX5.\nM30\n`);
      const r = made(read(name, b, o), b, 9, [code.split(' ')[0]!]);
      return r.ok ? '지음' : (r.whys[0]?.text.slice(0, 5) ?? '물음');
    };
    expect([one('M61 Q2', { dialect: 'linuxcnc' }), one('M61 Q2', { dialect: 'fanuc' }), one('M70', { dialect: 'linuxcnc' }), one('M96 P5', { dialect: 'haas' }), one('M29 S500', { dialect: 'fanuc' })]).toEqual(['「M61」', '지음', '「M70」', '「M96」', '지음']);
    const tap = 'G21 G90 G17\nT1 M6\nG54\nS900 M3\nG0 X0 Y0\nG43 H1 Z20.\nM29 S500\nG84 Z-9. R3. F625.\nX5.\nG80\nG0 Z20.\nX9.\nM30\n';
    const b = enc.encode(tap);
    const nc = read('a.nc', b, { dialect: 'fanuc' });
    const say = (r: RestartResult): string => (r.ok ? '지음' : (r.whys[0]?.text.slice(0, 9) ?? '물음'));
    expect([8, 9, 12].map((l) => say(made(nc, b, l)))).toEqual(['고정 사이클을 켠', '고정 사이클을 켠', '지음']);
    // 다른 번호로 정한 기계: 묻고, 표시했어도 탭 사이클까지는 시작하지 않는다
    const own = enc.encode(tap.replace('M29', 'M135'));
    const its = read('a.nc', own, { dialect: 'fanuc' });
    expect([made(its, own, 12), made(its, own, 8, ['M135']), made(its, own, 12, ['M135'])].map(say)).toEqual(['물음', '고정 사이클을 켠', '지음']);
    const hei = '0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S900 F100\n2 L Z+100 R0 FMAX\n3 L X+5 Y+5 R0 FMAX\n4 CYCL DEF 200 DRILLING ~\n  Q200=2 ~\n  Q201=-10 ~\n  Q206=150 ~\n  Q202=5 ~\n  Q210=0 ~\n  Q203=+0 ~\n  Q204=50 ~\n  Q211=0\n5 CYCL CALL M3\n6 M25\n7 L X+20 R0 FMAX M99\n8 L Z+100 R0 FMAX M30\n9 END PGM A MM\n';
    const h = enc.encode(hei);
    const got = made(read('a.h', h), h, 16, ['M25']);
    expect(got.ok ? [got.made.head[1]!.text, got.made.took.map((x) => x.code)] : got.whys).toEqual(['L Z+100 R0 FMAX M3', ['M25']]);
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

  it('642차: CAM이 머리에 적는 G91.1과 G90.1은 켜 둔 것으로 보고 다시 적는다. 뜻이 다르거나 없는 컨트롤러에서는 지나지 않는다', () => {
    const text = (head: string, arc: string): string => `${head}\nG21\nT1 M6\nS5000 M3\nG54\nG0 X10. Y10.\nG43 Z15. H1\nG1 Z-2. F200.\nX50. F600.\n${arc}\nG1 X10.\nG0 Z15.\nM30\n`;
    const seen = (head: string, dialect: string, arc = 'G3 X40. Y20. I-10. J0.'): unknown => {
      const l = at('a.nc', text(head, arc), 9, { dialect });
      return l[0]!.startsWith('뜻을 모르는') ? '모름' : [l.filter((x) => /G9[01]\.1/.test(x)), l.at(-1)!.startsWith('다름')];
    };
    const own = 'G3 X40. Y20. I40. J10.';
    expect([seen('G90 G17 G91.1', 'linuxcnc'), seen('G90 G17 G91.1', 'mach3'), seen('G90 G17 G91.1', 'grbl'), seen('G90 G17 G91.1', 'iso'), seen('G90 G17 G90.1', 'linuxcnc', own), seen('G90 G17', 'linuxcnc')]).toEqual([...Array(4).fill([['G91.1'], false]), [['G90.1'], false], [[], false]]);
    expect([seen('G90 G17 G91.1', 'fanuc'), seen('G90 G17 G90.1', 'grbl', own), seen('G90 G17\nG91.1 X0. Y0.', 'iso')]).toEqual(['모름', '모름', '모름']);
  });
  it('624차: 다섯 자리 M98 P는 해석기처럼 읽는다. 그 번호의 O가 글에 있거나 P 전체가 번호인 컨트롤러면 앞자리를 되풀이로 나누지 않는다', () => {
    const text = (o: string): string => `G21 G90 G17\nT1 M6\nG54\nS900 M3\nG0 X0 Y0\nG43 H1 Z20.\nM98 P31001\nG0 X5.\nG1 Z-1. F100.\nM30\n${o}\nG0 X9.\nM99\n`;
    const say = (o: string, nc: object): string => at('a.nc', text(o), 8, nc)[0]!.replace(/^G21 .*/, '지음');
    expect([say('O31001', { dialect: 'fanuc' }), say('O1001', { dialect: 'fanuc' }), say('O1001', { dialect: 'linuxcnc' }), say('O31001', { dialect: 'linuxcnc' }), say('O1001', { dialect: 'haas', machine: { haasCalls: 'whole' } })]).toEqual(['지음', '지음', '부프로그램 O31001 @7', '지음', '부프로그램 O31001 @7']);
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
    // D를 적지 않는 프로그램: 첫 공구는 D0 뒤에 무엇이 켜지는지 모르고, 둘째 공구는 처음 프로그램도 D0 뒤에 바꾸므로 같다
    const bare = SIE.replace(/^D1\n/gm, '');
    expect([at('k.mpf', bare, 12), at('k.mpf', bare, 19).slice(-4)]).toEqual([['공구를 바꾼 뒤 D를  @5', '권함 15'], ['G0 X20. Y20.', 'M8', 'FFWON', 'G17 F900']]);
    // D0 없이 올리는 기계: 공구를 바꾸기 앞에 켜져 있던 D1부터 되풀이한다
    const kept = SIE.replace(/G0 SUPA Z0 D0/g, 'G75 Z0').replace(/M6\nD1\nS2000/, 'M6\nS2000');
    expect(at('k.mpf', kept, 20).slice(0, 6)).toEqual(['G71 G90 G40 G94', 'G75 Z0', 'D1', 'T="BO8"', 'M6', 'G54']);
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

  it('공구를 바꾸기 전에 기계 끝까지 올리지 않는 프로그램: 다음 공구가 내려올 높이나 시작점이 앞 공구의 것과 같아 처음 파일에 이동이 없어도 짝을 짓는다', () => {
    const two = (xy: string, z: string, one = false): string => `G21 G90 G17\nT1 M6\nG54\nS900 M3\nG0 X0 Y0\nG43 H1 Z50.\nZ2.\nG1 Z-3. F300.\nX60. F900.\nG0 Z50.\nT2 M6\nS1800 M3\n${one ? `G0 ${xy} G43 H2 ${z}` : `G0 ${xy}\nG43 H2 ${z}`}\nZ2.\nG1 Z-4. F150.\nX40.\nG0 Z50.\nM30\n`;
    const shapes = [two('X10. Y10.', 'Z50.'), two('X60. Y0.', 'Z80.'), two('X60. Y0.', 'Z50.'), two('X60. Y9.', 'Z50.'), two('X10. Y10.', 'Z50.', true), two('X60. Y0.', 'Z50.', true)];
    const up = ['G21 G90 G17 G40 G80 G49 G94', 'G91 G28 Z0.', 'G90', 'G54', 'G0 X60. Y0.', 'F900.'];
    expect(shapes.map((t) => at('a.nc', t, 11))).toEqual(shapes.map(() => up));
    // 공구를 바꾼 뒤 Z로 움직이기 전에는 H1이 켜져 있다: 새 공구를 앞 공구의 길이로 내리지 않고 올린 채로 둔다
    const after = ['G21 G90 G17 G40 G80 G49 G94', 'G91 G28 Z0.', 'G90', 'T2 M6', 'G54'];
    expect([12, 14].map((l) => at('a.nc', shapes[0]!, l))).toEqual([[...after, 'S900', 'G0 X60. Y0.', 'F900.'], [...after, 'S1800 M3', 'G0 X10. Y10.', 'F900.']]);
    // 느슨해진 것이 아니다: 그 자리로 데려오지 않거나 하나라도 더 움직이면 거절한다
    const [b, line] = [enc.encode(shapes[0]!), 11];
    const nc = read('a.nc', b);
    const r = made(nc, b, line);
    if (!r.ok) throw new Error();
    const text = new TextDecoder().decode(r.made.bytes);
    const broken = [['G43 H2 Z50.', 'G43 H2 Z51.'], ['G43 H2 Z50.', 'G43 H3 Z50.'], ['S1800 M3', 'S1800 M3 G0 Z40.'], ['S1800 M3', 'S1800 M3 G0 X61.'], ['G0 X10. Y10.', '(X)'], ['G0 X60. Y0. (POS', 'G0 X59. Y0. (POS']].map(([x, y]) => sameAfter(nc, read('a.nc', enc.encode(text.replace(x!, y!))), r.made)?.what);
    expect([sameAfter(nc, read('a.nc', r.made.bytes), r.made), broken]).toEqual([null, ['차례', '길이 보정', '차례', '차례', '차례', '출발점']]);
  });

  it('올리는 줄이 없는 Heidenhain 프로그램: 공구를 바꾼 뒤 축을 모두 적으면 짓고, 앞 공구의 자리에서 이어 가면 짓지 않는다. Sinumerik은 어느 줄도 권하지 않는다', () => {
    const two = (xy: string): string => `0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S4500 F900\n2 L Z+50 R0 FMAX M3\n3 L X-10 Y+5 R0 FMAX\n4 L Z-3 R0 F300\n5 L X+60 R0 F900\n6 L Z+50 R0 FMAX\n7 TOOL CALL 2 Z S1800 F500\n8 L Z+50 R0 FMAX M3\n9 L ${xy} R0 FMAX\n10 L Z-4 R0 F150\n11 L X+40 R0 F700\n12 L Z+50 R0 FMAX M30\n13 END PGM A MM\n`;
    expect([two('X+10 Y+10'), two('X+60 Y+5'), two('Y+9')].map((t) => at('p.h', t, 8))).toEqual([[], [], ['공구를 바꾼 뒤 X · @8', '권함 5,9']]);
    // 627차: 지은 파일에서 이동으로 세는 것이 하나도 남지 않아도(축마다 첫 급속뿐) 짝을 짓는다
    const last = two('X+10 Y+10').replace(/10 L Z-4[^]*?12 L Z\+50 R0 FMAX M30/, '10 M30');
    expect(at('p.h', last, 8)).toEqual([]);
    expect(at('k.mpf', SIE.replace(/G0 SUPA Z0 D0\n/g, ''), 22)).toEqual(['고정 사이클을 켠 동안 @21', '권함 ']);
  });

  it('짓지 않는 까닭과 더한 줄의 까닭이 모두 네 언어로 옮겨진다', () => {
    const texts = [...readFileSync('src/restart.ts', 'utf8').matchAll(/(['`])((?:(?!\1).)*[가-힣](?:(?!\1).)*)\1/g)].map((m) => m[2]!.replace(/\$\{[^}]*\}/g, 'O77')).filter((x) => /[가-힣]{2}.*\.$/.test(x));
    expect([texts.length > 50, texts.flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])))]).toEqual([true, []]);
  });
});
