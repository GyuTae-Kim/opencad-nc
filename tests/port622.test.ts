/**
 * 622차: 옮기기 전 점검의 선반 표(src/port-lathe.ts). 답은 줄마다 손으로 적었다: 「줄 코드 갈래」, ≠ 받지만 다르게 읽음, × 받지 않음, ? 모름.
 * 보내는 쪽은 「컨트롤러-체계」(Fanuc A · B · C)다. 무작위 견줌은 저장소에 넣지 않았다(README 622차).
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { runAll } from '../src/compare';
import { latheCheck, latheMeanings, type LatheCtl } from '../src/port-lathe';
import type { PortSet } from '../src/port';

const A: Partial<PortSet> = { sys: 'A' };
const B: Partial<PortSet> = { sys: 'B' };
const C: Partial<PortSet> = { sys: 'C' };
const check = (text: string, way: string, set: Partial<PortSet> = {}) => {
  const l = text.split('\n');
  const [from, to] = way.split('>') as [string, LatheCtl];
  const [ctl, sys] = from.split('-');
  return runAll(latheCheck(l.length, (i) => l[i]!, { ctl: ctl as LatheCtl, sys: (sys ?? 'A') as 'A' }, to, { coarse: false, feed: false, milli: false, ...set }, false));
};
const MARK = { other: '≠', none: '×', maybe: '?' };
const says = (...a: Parameters<typeof check>): string => check(...a).rows.map((r) => `${r.lines.map((l) => l + 1).join(',')} ${r.code} ${MARK[r.kind]}`).sort().join(' / ');
type Case = [way: string, text: string, want: string, set?: Partial<PortSet>];
const wrong = (list: readonly Case[]): string[] =>
  list.flatMap(([way, text, want, set]) => {
    const got = says(text, way, set);
    return got === want.split(' / ').sort().join(' / ') ? [] : [`${way} ${text}: ${got}`];
  });

describe('선반: 컨트롤러와 체계마다 다르게 읽는 코드', () => {
  it('흔한 글은 같은 꼴의 기계 사이에서 달라지지 않는다', () => {
    const plain = '%\nO1001 (SHAFT)\nG21 G40 G97 G99\nT0101\nG50 S2500\nG96 S180 M3\nG0 X62. Z2.\nG90 X50. Z-30. F0.2\nX48.\nG1 Z-20. R2.\nG92 X29.2 Z-18. F1.5\nX28.6\nG0 U2. W1.\nG70 P90 Q150\nM30\n%';
    expect(wrong([['fanuc-A>haas', plain, ''], ['fanuc-A>sieiso', plain, '', A], ['haas>fanuc', plain, '', A]])).toEqual([]);
  });

  it('단순 사이클은 뒤에 X · Z만 적은 줄까지 달라진다. 다른 이동이 오면 거기서 끝난다', () => {
    const box = 'G0 X60. Z2.\nG90 X50. Z-30. F0.2\nX48.\nG40 X46.\nG4 X1.\nG71 U2. R1.\nX44.\nG0 X60.\nX42.';
    expect(
      wrong([
        ['fanuc-A>fanuc', box, '2,3,4,7 G90 X Z ≠', { ...B, pair: true }],
        ['fanuc-B>fanuc', 'G77 X50. Z-30. F0.2\nX48.\nG92 S2000\nX47.', '1,2,4 G77 X Z × / 3 G92 S ?', A],
        ['fanuc-B>fanuc', 'G90 G0 X50.\nG90\nX48.\nG91 X-1.', '2,3,4 G90 ≠ / 4 G91 ×', A],
        ['fanuc-A>fanuc', 'G92 X29. Z-20. F1.5\nX28.5\nG94 X0. Z-1. F0.1', '1,2 G92 X Z ≠ / 3 G94 X Z ≠', C],
        ['fanuc-A>fanuc', 'G21\nG99\nG32 Z-20. F1.5\nZ-30.', '1 G21 ≠ / 2 G99 ≠ / 3,4 G32 ×', C],
        ['fanuc-B>siemens', 'G95 G33 Z-20. F1.5\nZ-30.\nG1 Z-40.', '1,2 G33 ≠'],
      ]),
    ).toEqual([]);
  });

  it('여러 번에 깎는 사이클은 한 줄로 적는 기계와 두 줄로 적는 기계를 가른다', () => {
    const two = 'G71 U2. R1.\nG71 P10 Q20 U0.4 W0.1 F0.25\nG76 P021060 Q100 R0.05\nG76 X26. Z-20. P1200 Q300 F1.5';
    const one = 'G71 P10 Q20 U0.4 W0.1 D2. F0.25\nG76 X26. Z-20. K1.2 D0.3 A60 F1.5\nG74 Z-30. K5. F0.1';
    const all = '1 G71 U R × / 2 G71 P Q U W × / 3 G76 P Q R × / 4 G76 X Z P Q ×';
    expect(
      wrong([
        ['fanuc-A>haas', two, all],
        ['fanuc-A>fanuc', two, '', { ...B, pair: true }],
        ['fanuc-A>fanuc', two, all, { ...B, pair: false }],
        ['fanuc-A>fanuc', two, all.replace(/×/g, '≠'), { ...C, pair: true }],
        ['fanuc-A>siemens', two, '1 G71 U R ≠ / 2 F0.2 ? / 2 G71 P Q U W ≠ / 3 G76 P Q R × / 4 G76 X Z P Q ×'],
        ['haas>fanuc', one, '', { ...A, pair: false }],
        ['haas>fanuc', one, '1 G71 P Q U W D × / 2 G76 X Z K D A × / 3 G74 Z K ×', { ...A, pair: true }],
        ['haas>fanuc', one, '1 G71 P Q U W D ? / 2 G76 X Z K D A ? / 3 G74 Z K ?', A],
        ['linuxcnc>haas', 'G7\nG71 Q100 D0.2 I2. R1.\nG76 P1.5 Z-18. I-1. J0.3 K0.9 H2', '1 G7 × / 2 G71 Q D I R × / 3 G76 P Z I J K H ×'],
      ]),
    ).toEqual([]);
    expect([check(two, 'fanuc-A>haas').asks, check(one, 'haas>fanuc').asks]).toEqual([[], ['sys', 'radius', 'pair']]);
  });

  it('지름과 반지름, 켤 때의 상태, 공구 네 자리, 낱말', () => {
    expect(
      wrong([
        ['fanuc-A>linuxcnc', 'G0 X50.\nG4 X1.\nG0 Z5.\nG7\nX40.', '1 X ≠ / 2 G4 X × / 4 G7 ?'],
        ['fanuc-A>fanuc', 'G0 X50.\nG71 U2. R1.\nG0 Z5.', '1 X ≠', { ...A, radius: true, pair: true }],
        ['siemens>haas', 'DIAMOF\nX50\nDIAMON\nX50', '1,3 CYCLE · TRANS · R1= × / 2 X ≠'],
        ['fanuc-A>linuxcnc', 'G1 Z-5. F0.2\nG99\nG1 Z-6. F0.2\nG2 Z-9. K3.\nG18\nG3 Z-9. K3.', '1 F0.2 ≠ / 2 G99 ≠ / 4 G2 · G3 K ≠'],
        ['fanuc-A>siemens', 'T0101\nG0 U2. W1.\nG98\nG96 S180', '1 T0101 ≠ / 2 U · W × / 3 G98 × / 4 G96 ≠'],
        ['fanuc-A>haas', 'S900 P2\nG83 Z-20. R5. Q5000 F0.1\nM23\nM98 P31001', '1 S P ? / 2 G83 R ≠ / 3 M23 ? / 4 M98 P31001 ≠'],
        ['haas>fanuc', 'G92 X29. Z-20. E0.0625\nG112\nG71 P1 Q2 U0.4 W0.1 D2000 F0.2', '1 E ? / 3 G71 D2000 ≠', { ...A, pair: false }],
      ]),
    ).toEqual([]);
  });

  it('체계를 고르지 않으면 세 체계가 갈리는 코드만 모름이고, 그것을 묻는다', () => {
    expect(wrong([['fanuc-A>fanuc', 'G90 X50. Z-30.\nX48.\nG40\nG4 X1.\nG50 S2000', '1,2 G90 X Z ? / 5 G50 S ?']])).toEqual([]);
    const r = check('G90 X50. Z-30.', 'fanuc-A>fanuc');
    expect([r.asks, r.rows[0]!.ask]).toEqual([['sys', 'radius'], 'sys']);
    expect(check('G40', 'fanuc-A>fanuc').asks).toEqual([]);
  });

  it('선반 표의 뜻은 네 언어 사전에 모두 있다', () => {
    const all = latheMeanings();
    expect(all.length).toBeGreaterThan(70);
    expect(['de', 'en', 'ja', 'zh-CN'].flatMap((lang) => all.filter((t) => /[가-힣]/.test(translate(t, lang))).map((t) => `${lang} ${t}`))).toEqual([]);
  });
});
