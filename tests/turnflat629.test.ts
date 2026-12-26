/**
 * 629차: 선반 프로그램 펼치기(src/unfold.ts · src/unfold-lathe.ts) — 사이클을 이동으로, 나사는 주축과 맞물리는 G32 · G33으로. 답은 모두 손으로 적었다.
 * 표에서 지은 프로그램을 따로 짠 해석기로 읽어 견준 것은 README 629차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { makeFlat, sameUnfolded, type UnfoldAsk, type Unfolded } from '../src/unfold';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const enc = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
interface Way {
  dialect?: 'fanuc' | 'haas' | 'linuxcnc' | 'mach3';
  latheSystem?: 'A' | 'B' | 'C';
}
const read = (t: string | Uint8Array, way: Way = {}): NcPayload => parseForView('a.nc', typeof t === 'string' ? enc(t) : t.slice(), { dialect: 'fanuc', latheSystem: 'A', ...way, lathe: true, steps: true }).nc!;
const ASK: UnfoldAsk = { subs: true, macros: true, cycles: true, arcs: 0, frames: false };
function make(text: string, way?: Way, more: Partial<UnfoldAsk> = {}): { why: string } | { first: NcPayload; made: Unfolded; text: string; what: string } {
  const first = read(text, way);
  const r = run(makeFlat(first as never, enc(text), { ...ASK, ...more }));
  if (!r.ok) return { why: r.whys[0]!.text };
  const said = run(sameUnfolded(first as never, read(r.made.bytes, way) as never, r.made, { ...ASK, ...more }));
  return { first, made: r.made, text: new TextDecoder().decode(r.made.bytes), what: 'text' in said ? said.what : '' };
}
/** 펼친 글, 짓지 않으면 까닭, 다시 읽어 다르면 무엇이 */
function flat(text: string, way?: Way, more?: Partial<UnfoldAsk>): string {
  const r = make(text, way, more);
  return 'why' in r ? r.why : r.what ? `다름: ${r.what}` : r.text;
}
const HEAD = 'G21 G99\nT0101\nG97 S800 M3\n';
const nc = (body: string, tail = ''): string => `${HEAD}${body}\nM30\n${tail}`;
const BOX = 'G0 Z2.\n';

describe('선반 사이클을 이동으로', () => {
  it('단순 사이클은 네 이동이다: 지름 그대로, 다음 줄에 빠진 값과 테이퍼, M8은 앞에 M9는 뒤에', () => {
    expect(flat(nc('G0 X42. Z2.\nN50 G90 X38. Z-20. F0.2 M8 (ROUGH)\nU-6. M9\nG0 X100.'))).toBe(nc(`G0 X42. Z2.\nN50 M8 (ROUGH)\nG0 X38.\nG1 Z-20. F0.2\nX42.\n${BOX}G0 X36.\nG1 Z-20.\nX42.\n${BOX}M9\nG0 X100.`));
    expect(flat(nc('G0 X42. Z0.\nG90 X40. Z-20. R-2. F0.2\nG94 X0. Z-1. R-1. F0.1\nG0 X100.'))).toBe(nc('G0 X42. Z0.\nG0 X36.\nG1 X40. Z-20. F0.2\nX42.\nG0 Z0.\nG0 Z-2.\nG1 X0. Z-1. F0.1\nZ0.\nG0 X42.\nG0 X100.'));
  });
  it('나사는 G32로(B · C 체계는 G33), LinuxCNC는 G33 K로. G1로 바꾸면 이동이 같아도 다르다고 한다', () => {
    const text = nc('G0 X22. Z4.\nG92 X19.4 Z-8. F1.5\nX19.\nG0 X50.');
    const r = make(text);
    if ('why' in r) throw new Error(r.why);
    expect(r.text).toBe(nc('G0 X22. Z4.\nG0 X19.4\nG32 Z-8. F1.5\nG0 X22.\nZ4.\nG0 X19.\nG32 Z-8.\nG0 X22.\nZ4.\nG0 X50.'));
    const said = run(sameUnfolded(r.first as never, read(r.text.replaceAll('G32', 'G1')) as never, r.made, ASK));
    expect('what' in said && said.what).toBe('나사');
    expect(flat('G21 G90 G95\nG92 S2000\nG97 S800 M3\nG0 X22. Z4.\nG78 X19.4 Z-8. F1.5\nM30\n', { latheSystem: 'B' })).toBe('G21 G90 G95\nG92 S2000\nG97 S800 M3\nG0 X22. Z4.\nG0 X19.4\nG33 Z-8. F1.5\nG0 X22.\nZ4.\nM30\n');
    expect(flat('G21 G18 G7 G90 G95\nT1 M6\nS800 M3\nG0 X34. Z5.\nG76 P1.5 Z-20. I-4. J1. K1.\nG0 X50.\nM2\n', { dialect: 'linuxcnc' })).toContain('G0 X29.\nG33 Z-20. K1.5\nG0 X34.\nG0 X50.\nM2');
  });
  it('G76은 절입마다 빠지는 데까지 적고, G74 · G75는 쪼는 만큼 물러난다', () => {
    expect(flat(nc('G0 X34. Z5.\nG76 P011000 Q50 R0\nG76 X28. Z-20. P1000 Q1000 F1.5'))).toBe(nc('G0 X34. Z5.\nG0 X28.\nG32 Z-18.5 F1.5\nX31. Z-20.\nG0 X34.\nZ5.'));
    expect(flat(nc('G0 X0. Z3.\nG74 R1.\nG74 Z-10. Q5000 F0.1\nG0 X42.\nG75 R0.5\nG75 X38. Z0. P2000 Q3000 F0.08'))).toBe(nc('G0 X0. Z3.\nG1 Z-2. F0.1\nG0 Z-1.\nG1 Z-7.\nG0 Z-6.\nG1 Z-10.\nG0 Z3.\nG0 X42.\nG1 X38. F0.08\nG0 X42.\nZ0.\nG1 X38.\nG0 X42.\nZ3.'));
  });
  it('G71은 층마다, 원호는 여유만큼 옮긴 원호로 적는다. 윤곽 줄과 그 보정 · 이송은 G70 자리에만 온다', () => {
    const shape = 'N10 G0 G42 X20.\nG1 Z-10. F0.05\nG2 X30. Z-15. R5.\nN20 G1 G40 X42.';
    expect(flat(nc(`G0 X42. Z2.\nG71 U6. R0.5\nG71 P10 Q20 U0.4 W0.1 F0.2 S900\n${shape}\nT0202\nG70 P10 Q20 F0.1\nX50. Z5.`))).toBe(
      nc(`G0 X42. Z2.\nS900\nG0 X42.4 Z2.1\nX30.4\nG1 Z-14.9 F0.2\nX31.4 Z-14.4\nG0 Z2.1\nX20.4\nG1 Z-9.9\nG2 X30.4 Z-14.9 I5.\nG1 X42.4\nG0 X42.\nZ2.\nT0202\nF0.1\n${shape}\nG0 X42. Z-15.\nZ2.\nG1 X50. Z5.`),
    );
    // C 체계에서는 G71이 mm이고 G73이 바깥지름 거친 깎기다. 안지름은 여유가 음수다
    expect(flat('G71 G90 G95\nG97 S800 M3\nG0 X20. Z2.\nG73 U2. R0.5\nG73 P10 Q20 U-0.4 W0. F0.2\nN10 G0 X26.\nG1 Z-5.\nN20 X20.\nM30\n', { latheSystem: 'C' })).toBe('G71 G90 G95\nG97 S800 M3\nG0 X20. Z2.\nG0 X19.6\nX23.6\nG1 Z-5. F0.2\nX22.6 Z-4.5\nG0 Z2.\nX25.6\nG1 Z-5.\nX19.6\nG0 X20.\nZ2.\nM30\n');
  });
  it('반올림한 원호는 시작과 끝의 반지름이 가장 가까운 가운데로 적는다(전에는 다시 읽을 때 나선이라는 경고가 나 짓지 못했다)', () => {
    // 여유 X0.0157(지름)만큼 옮긴 끝점은 0.3425 → 0.42125로 반올림된다: I0.0787이면 두 반지름이 0.0787과 0.0788
    expect(flat('G20 G99\nG97 S800 M3\nG0 X1.2992 Z0.1969\nG71 U0.5 R0.02\nG71 P10 Q20 U0.0157 W0.002 F0.01\nN10 G0 X0.6693\nG1 Z-0.3543\nG2 X0.8268 Z-0.4331 I0.0787\nN20 G1 X1.2992\nM30\n')).toContain('G1 Z-0.3523 F0.01\nG2 X0.8425 Z-0.4311 I0.0788\nG1 X1.3149\n');
  });
  it('부프로그램 안의 사이클은 부를 때마다의 자리에서, 변수는 그때의 값으로. 뒤의 G 없는 줄은 처음에 켜져 있던 이동으로 움직인다', () => {
    expect(flat(nc('G0 X42. Z2.\nM98 P100\n#1=32.\nG0 X#1\nM98 P100', 'O100\nG90 U-4. W-22. F0.2\nM99\n'))).toBe(nc(`G0 X42. Z2.\n(M98 O100)\nG0 X38.\nG1 Z-20. F0.2\nX42.\n${BOX}G0 X32.\n(M98 O100)\nG0 X28.\nG1 Z-20. F0.2\nX32.\nG0 Z2.`));
    expect(flat(nc('G0 X42. Z5.\nG1 Z2. F0.5\nG74 R1.\nG74 Z-3. Q9000\nX50. Z5.'))).toBe(nc('G0 X42. Z5.\nG1 Z2. F0.5\nG1 Z-3.\nG0 Z2.\nG1 X50. Z5.'));
  });
  it('어떻게 깎는지 글로 정해지지 않는 것은 까닭을 말하고 짓지 않는다', () => {
    const rough = '\nN10 G0 X30.\nG1 Z-5.\nN20 X42.';
    const got = [
      flat(nc('G0 G42 X42. Z2.\nG90 X38. Z-20. F0.2')),
      flat(nc('G90 X38. Z-20. F0.2')),
      flat(nc(`G0 X42. Z2.\nG71 P10 Q20 U0. W0. F0.2${rough}`)),
      flat(nc(`G0 X42. Z2.\nG73 P10 Q20 U0. W0. F0.2${rough}`)),
      flat(nc('G0 X42. Z2.\n/G90 X38. Z-20. F0.2')),
      flat(nc(`G0 X42. Z2.\nM98 P100\nG71 U2. R1.\nG71 P10 Q20 U0. W0. F0.2${rough}`, 'O100\nG4 X1.\nM99\n'), {}, { cycles: false }),
      flat(nc('G0 X42. Z2.\nG90 X38. Z-20. F0.2'), { dialect: 'mach3' }),
    ];
    const want = [/^노즈 보정/, /^사이클을 부르기 앞에 X와 Z/, /^G71: 절입 깊이.*없어/, /^절입과 횟수를 적은 첫 블록/, /^건너뛰기 표시/, /「선반 사이클」/, /Fanuc · Haas · LinuxCNC · Sinumerik만/];
    expect(got.filter((t, i) => !want[i]!.test(t))).toEqual([]);
  });
});
