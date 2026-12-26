/**
 * 620차: 다른 컨트롤러로 옮기기 전 점검의 표(src/port.ts). 답은 옮기다 사고가 나는 자리마다 손으로 적었다: 「줄 코드 갈래」, ≠ 받지만 다르게 읽음, × 받지 않음, ? 모름.
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { runAll } from '../src/compare';
import { PROOFS, portCheck, portFrom, portMeanings, type PortCtl, type PortSet } from '../src/port';
import de from '../site/locales/de.json';
import en from '../site/locales/en.json';
import ja from '../site/locales/ja.json';
import zh from '../site/locales/zh-CN.json';

const check = (text: string, way: string, set: Partial<PortSet> = {}, coarse = false) => {
  const l = text.split('\n');
  const [from, to] = way.split('>') as [PortCtl, PortCtl];
  return runAll(portCheck(l.length, (i) => l[i]!, from, to, { coarse: false, feed: false, milli: false, ...set }, coarse));
};
const MARK = { other: '≠', none: '×', maybe: '?' };
const says = (...a: Parameters<typeof check>): string => check(...a).rows.map((r) => `${r.lines.map((l) => l + 1).join(',')} ${r.code} ${MARK[r.kind]}`).sort().join(' / ');
type Case = [name: string, way: string, text: string, want: string, set?: Partial<PortSet>, coarse?: boolean];
const wrong = (list: readonly Case[]): string[] =>
  list.flatMap(([name, way, text, want, ...more]) => {
    const got = says(text, way, ...more);
    return got === want.split(' / ').sort().join(' / ') ? [] : [`${name} (${way}): ${got}`];
  });

const PLAIN = '%\nO1000 (PART)\nG21 G17 G90 G40 G49 G80\nT1 M6\nG54 G0 X10. Y5. S1000 M3\nG43 H1 Z50. M8\nG1 Z-2. F300\nG2 X20. Y5. I5. J0.\nG0 Z50.\nG91 G28 Z0.\nM30\n%';

describe('컨트롤러마다 다르게 읽는 코드', () => {
  it('흔한 글은 Fanuc · Haas · Mach3 사이에서 달라지지 않고, 나머지에서는 정말 다른 줄만 나온다', () => {
    expect(
      wrong([
        ['흔한 글', 'fanuc>haas', PLAIN, ''],
        ['흔한 글', 'haas>fanuc', PLAIN, ''],
        ['흔한 글', 'fanuc>mach3', PLAIN, ''],
        ['흔한 글', 'fanuc>linuxcnc', PLAIN, '10 G28 ≠'],
        ['흔한 글', 'fanuc>grbl', PLAIN, '1,12 % × / 10 G28 ≠ / 2 O1000 × / 4 M6 × / 6 G43 H ×'],
        ['흔한 글', 'fanuc>siemens', PLAIN, '10 G28 × / 2 ( ) × / 2 O1000 × / 3 G21 × / 3 G49 × / 3 G80 × / 6 G43 H ×'],
      ]),
    ).toEqual([]);
  });

  it('기계의 설정에 달린 수는 정하지 않으면 모름이고, 정하면 연 문서를 읽은 것과 견준다', () => {
    expect(
      wrong([
        ['소수점 없는 좌표', 'fanuc>linuxcnc', 'X100 Y0 F500', '1 X100 ≠', {}, true],
        ['같게 읽음', 'fanuc>linuxcnc', 'X100 Y0 F500', ''],
        ['정하지 않음', 'fanuc>haas', 'X100', '1 X100 ?', { coarse: null }],
        ['Haas의 F', 'fanuc>haas', 'X1. F800\nF800.', '1 F100 ≠', { feed: true }],
        ['쉬는 시간', 'fanuc>linuxcnc', 'G4 P1000\nG82 X1. Z-1. R1. P500 F50.\nX2.', '1,2 G4 P1000 ≠'],
        ['Mach3의 P', 'fanuc>mach3', 'G4 P500', '1 G4 P1000 ?', { milli: null }],
        ['Mach3의 P', 'fanuc>mach3', 'G4 P500', '', { milli: true }],
      ]),
    ).toEqual([]);
    expect([check('G0 X1.', 'fanuc>haas').asks, check('G0 X1\nF5', 'fanuc>haas').asks, check('X1 F5', 'haas>linuxcnc').asks]).toEqual([[], ['coarse', 'feed'], []]);
  });

  it('625차: 한 축만 거울인 채 좌표를 돌리는 줄은 두 컨트롤러가 같은 쪽으로 도는지 모름으로 적는다', () => {
    const flip = (a: string, b: string, off: string): string => `${a}\n${b}\nX1.\nG69\n${off}`;
    expect(
      wrong([
        ['거울 뒤 회전', 'fanuc>haas', flip('G51.1 X0', 'G68 X0 Y0 R30.', 'G50.1 X0'), '1 G51.1 × / 2 G51.1 + G68 ? / 5 G50.1 ×'],
        ['두 축 거울', 'fanuc>haas', flip('G51.1 X0 Y0', 'G68 X0 Y0 R30.', 'G50.1 X0 Y0'), '1 G51.1 × / 5 G50.1 ×'],
        ['거울을 끈 뒤', 'haas>fanuc', 'G101 Y0\nG100 Y0\nG68 X0 Y0 R30.', '1 G101 × / 2 G100 ×'],
        ['회전 뒤 거울', 'haas>fanuc', 'G68 X0 Y0 R30.\nG101 Y0', '2 G101 × / 2 G51.1 + G68 ?'],
      ]),
    ).toEqual([]);
  });

  it('말없이 다르게 움직이는 것과 받지 않는 것을 가른다', () => {
    expect(
      wrong([
        ['되풀이 K', 'fanuc>haas', 'G81 Z-1. R1. F50.\nG91 X10. K5\nG83 Z-9. R1. Q2. K3', '2 G81 K × / 3 G83 K ≠'],
        ['사이클을 켠 채 다른 코드의 L · P · I', 'fanuc>haas', 'G81 Z-1. R1. F50.\nG10 L2 P1 X0.\nG54.1 P1\nG68.2 X0. Y0. Z0. I0. J30. K0.', '3 G54.1 × / 4 G68.2 ×'],
        ['더한 좌표계', 'haas>siemens', 'G154 P1\nG110\nG58', '1 G154 × / 2 G110 ≠ / 3 G58 ≠'],
        ['G10', 'fanuc>linuxcnc', 'G10 L2 P1 X0.\nG10 L20 P1 X0.\nG10 L12 P1 R5.', '2 G10 L20 ≠ / 3 G10 L12 ×'],
        ['H와 D가 공구 번호와 다름', 'fanuc>linuxcnc', 'T1 M6\nG43 H1\nG43 H51\nG41 D1 X1.\nG42 D51 X1.', '3 G43 H ≠ T ≠ / 5 G41 · G42 D ≠ T ≠'],
        ['회전과 배율', 'fanuc>mach3', 'G68 X0. Y0. R30.\nG69\nG51 X0. Y0. P2.', '1 G68 ≠ / 3 G51 ≠'],
        ['부르기', 'fanuc>haas', 'M98 P31001\nM98 P1001', '1 M98 P31001 ≠'],
        ['부르는 차례', 'fanuc>linuxcnc', 'O1001\nM99\nO1000\nM98 P1001', '4 M98 ↑ O ≠'],
        ['같은 번호 다른 뜻', 'fanuc>linuxcnc', 'G76 Z-5. R1. Q.2 F50.\nG80\nG64\nG05.1 Q1', '1 G76 ≠ / 3 G64 ≠ / 4 G5.1 ≠'],
        ['탭과 M29', 'fanuc>haas', 'M29 S500\nG84 Z-5. R1. F500.', '1 M29 ≠ / 2 G84 ≠'],
        ['매크로', 'fanuc>linuxcnc', '#100=5.\nIF[#100GT3]GOTO10\nX#100\n#5021=1', '2 IF · WHILE · GOTO × / 4 #1000 ~ ?'],
        ['이름과 O 줄', 'linuxcnc>fanuc', '#<a>=1\no100 call [1]\nG0 X#<a>', '1,3 #<name> × / 2 O … SUB · CALL ×'],
        ['주석', 'linuxcnc>haas', 'G0 X1. ; go\nG0 X2. ;\n(G68 X100)', '1 ; ≠'],
        ['원호의 반지름', 'fanuc>siemens', 'G2 X1. Y1. R5.\nG1 X1. ,R2.', '1 G2 · G3 R × / 2 ,R · ,C ×'],
        ['Grbl에 없는 축과 스위치', 'fanuc>grbl', '%\nG0 X1. A90.\n/G0 X2.\nN5 /M8\nM01\nM00\nG1 X5.\n%', '1,8 % × / 2 A · B · C × / 3,4 /N10 ≠ / 5 M1 ≠'],
        ['축 없는 G28', 'haas>fanuc', 'G28\nG28 Z0.\nG91 G30\nG53 G0 Z0.', '1,3 G28 · G30 ?'],
        ['축 없는 G28은 같게 감', 'haas>grbl', 'G28', '1 G28 ≠'],
        ['스위치가 있는 것끼리', 'fanuc>haas', '%\nG0 X1. A90. B0. C0.\n/G0 X2.\nM01\nG1 X5. ,C2.\nG65 P9010 A1.', ''],
        ['한 블록의 M', 'linuxcnc>haas', 'S1000 M3 M8', '1 M3 M8 ≠'],
        ['붙여 쓴 소문자', 'fanuc>haas', 'n10g90g54.1p1x5.', '1 G54.1 ×'],
        ['622차: 같은 무리의 코드 · 같은 낱말이 한 블록에 둘', 'fanuc>linuxcnc', 'G0 G80 X1.\nG1 X1. X2.\nG17 G90 G21 G40 G0 X1.\nG65 P1 A1. A2.', '1 G0 G1 × / 2 X1. X2. × / 4 G65 ×'],
        ['622차: 다섯 자리 번호와 긴 줄', 'haas>fanuc', 'O12345\nO1234', '1 O12345 ≠'],
        ['622차: Grbl의 80자', 'fanuc>grbl', `G1 X1.${'0'.repeat(75)}\nG1 X1.${'0'.repeat(74)}`, '1 80 ≠'],
        ['622차: G33', 'linuxcnc>siemens', 'G33 Z-5 K1.5', ''],
        ['Sinumerik', 'siemens>fanuc', 'N10 G71 G90 G54\nT="END10" M6\nD1\nG0 X100 Y=IC(5)\nMCALL CYCLE83(10,0,2,-20)\nG2 X10 Y10 CR=5\nL100 P2\nM30', '1 G71 × / 2,4,5,6 CYCLE · TRANS · R1= × / 3 D1 × / 7 L100 ×'],
      ]),
    ).toEqual([]);
  });

  it('뜻을 모르는 코드는 같다고 하지 않는다', () => {
    expect(wrong([['제작사의 M', 'fanuc>haas', 'M88\nM10', '1 M88 ? / 2 M10 ?'], ['표를 읽은 Grbl', 'fanuc>grbl', 'M88\nG37', '1 M88 × / 2 G37 ×'], ['모르는 G', 'fanuc>haas', 'G37 Z1.', '1 G37 ?'], ['읽지 못한 글', 'fanuc>haas', 'G0 X1. {', '1 ? ?']])).toEqual([]);
    expect([portFrom('iso'), portFrom('heidenhain')]).toEqual(['fanuc', null]);
  });

  it('표의 뜻과 근거는 네 언어 사전에 모두 있다', () => {
    const all = [...portMeanings(), ...Object.values(PROOFS)];
    expect(all.length).toBeGreaterThan(100);
    expect(Object.entries({ de, en, ja, 'zh-CN': zh }).flatMap(([lang, dict]) => all.filter((t) => /[가-힣]/.test(t) && (!(t in dict) || /[가-힣]/.test(translate(t, lang)))).map((t) => `${lang} ${t}`))).toEqual([]);
  });
});
