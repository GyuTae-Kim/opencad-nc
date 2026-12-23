/**
 * 585차: Fanuc 선반의 H = C축 증분(src/gcode.ts latheH). 같은 뜻의 두 글로 본다 — C를 절대 각으로 적은 프로그램과, 그 가운데 몇을 앞 각에서의 차(H)로 적은 프로그램.
 */
import { describe, expect, it } from 'vitest';
import { parseGcode, type GcodeOptions } from '../src/gcode';
import type { NcProgram } from '../src/model';
import { makeSource } from '../src/text';

const read = (lines: readonly string[], opts: GcodeOptions = {}): NcProgram => parseGcode(makeSource(new TextEncoder().encode(lines.join('\n') + '\n')), { lathe: true, turns: true, ...opts });
const HEAD = ['%', 'O1', 'G21 G18 G40 G98', 'G54', 'T0505', 'G97 S1200 M3', 'G0 X60. Z5. C0'];
const holes = (p: NcProgram): number[][] => Array.from({ length: p.holes.count }, (_, i) => [0, 1, 2].map((a) => Math.round(p.holes.bottom[i * 3 + a]! * 1e3) / 1e3 + 0));
/** 이동과 구멍마다의 모든 값 + 적힌 각 */
const all = (p: NcProgram): unknown => ({ n: p.moves.count, points: [...p.moves.points].map((v) => Math.round(v * 1e6) + 0), kind: p.moves.kind, time: p.moves.time, holes: holes(p), at: p.holes.move, line: p.holes.line, turns: p.turns && Array.from(p.turns, (v, i) => (i % 5 === 4 ? 0 : v)), faces: p.faces });

let seed = 5851;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const of = <T>(l: readonly T[]): T => l[int(0, l.length - 1)]!;

describe('선반의 H', () => {
  it('고정 사이클 가운데 H만 적은 블록과 되풀이도 구멍이다', () => {
    const four = [...HEAD, 'G83 X30. Z-12. C0 R2. Q3000 F100', 'H90.', 'H90.', 'H90.', 'G80', 'M30'];
    const once = [...HEAD, 'G83 X30. Z-12. C0 R2. Q3000 F100', 'H90. K3', 'G80', 'M30'];
    const abs = [...HEAD, 'G83 X30. Z-12. C0 R2. Q3000 F100', 'C90.', 'C180.', 'C270.', 'G80', 'M30'];
    expect(holes(read(abs))).toHaveLength(4);
    for (const rotary of [false, true]) {
      expect(all(read(four, { rotary }))).toEqual(all(read(abs, { rotary })));
      expect(holes(read(once, { rotary }))).toEqual(holes(read(abs, { rotary })));
    }
    // 감으면 네 구멍이 네 방향에 있다
    expect(new Set(holes(read(four, { rotary: true })).map((q) => q.join())).size).toBe(4);
    expect(read(four).warnings.filter((w) => w.includes('H'))).toEqual([]);
  });

  it('C로 적은 것과 앞 각에서의 차를 H로 적은 것은 이동·구멍·시간·각·면이 모두 같다', () => {
    const seen = { h: 0, holes: 0, moves: 0, uw: 0, sub: 0 };
    for (let run = 0; run < 40; run++) {
      const rotary = run % 2 === 1;
      const integerUnits = run % 5 === 4;
      const [abs, inc] = [[...HEAD], [...HEAD]];
      const both = (l: string): void => void (abs.push(l), inc.push(l));
      let c = 0;
      const deg = (v: number): string => (integerUnits ? String(v * 1000) : `${v}.`);
      /** 각을 옮기는 낱말: 절대 글에는 C, 증분 글에는 가끔 H */
      const turn = (head: string, tail = ''): void => {
        const to = c + of([15, 30, 45, 90, 120, -30, -90]);
        const useH = roll() < 0.7;
        abs.push(`${head}C${deg(to)}${tail}`.trim());
        inc.push(`${head}${useH ? `H${deg(to - c)}` : `C${deg(to)}`}${tail}`.trim());
        if (useH) seen.h++;
        c = to;
      };
      for (let k = int(3, 8); k; k--) {
        const t = int(0, 7);
        if (t < 3) {
          const face = roll() < 0.6;
          turn(`${of(face ? ['G83', 'G84', 'G85'] : ['G87', 'G88', 'G89'])} ${face ? `X${int(10, 40)}. Z-${int(5, 20)}.` : `Z-${int(5, 40)}. X${int(10, 40)}.`} `, ` R2. ${roll() < 0.5 ? 'Q2000 ' : ''}F100${of(['', ' M89'])}`);
          for (let n = int(1, 3); n; n--) {
            if (roll() < 0.3) {
              // 증분 이동과 함께
              turn(face ? `U-${int(1, 3)}. ` : `W-${int(1, 3)}. `);
              seen.uw++;
            } else turn('', of(['', ' M89', ' F120']));
          }
          both('G80');
        } else if (t === 3) turn('G0 ');
        else if (t === 4) turn(`G1 X${int(20, 50)}. Z-${int(1, 9)}. `, ' F200');
        else if (t === 5) {
          turn(`G1 U${int(1, 4)}. W-${int(1, 4)}. `, ' F200');
          seen.uw++;
        } else if (t === 6) {
          both('G0 X60. Z5.');
          both('G28 U0 W0');
          both('G0 X60. Z5.');
        } else {
          both(`#1=${int(1, 3)}`);
          abs.push(`G0 C[${c}+#1*10]`);
          inc.push('G0 H[#1*10]');
          c += Number(abs[abs.length - 2]!.slice(3)) * 10;
          seen.sub++;
        }
      }
      both('M30');
      const [p, q] = [read(abs, { rotary, integerUnits }), read(inc, { rotary, integerUnits })];
      expect(all(q), inc.map((l, i) => (l === abs[i] ? l : `${l}   = ${abs[i]}`)).join('\n')).toEqual(all(p));
      seen.holes += p.holes.count;
      seen.moves += p.moves.count;
    }
    expect([seen.h > 80, seen.holes > 80, seen.moves > 400, seen.uw > 15, seen.sub > 10]).toEqual([true, true, true, true, true]);
  });

  it('원점으로: G28 H0은 지금 각에서 C축을 0도로 보낸다', () => {
    const p = (w: string): NcProgram => read([...HEAD, 'G0 C90.', `G28 ${w}`, 'G0 X50.', 'M30'], { rotary: true });
    expect(all(p('H0'))).toEqual(all(p('C90.')));
  });

  const WARN = '선반의 H를 C축 증분으로 읽지 않음';
  const said = (p: NcProgram): boolean => p.warnings.some((w) => w.includes(WARN));

  it('뜻을 정하지 못하는 H는 읽지 않고 알린다', () => {
    const drill = (...l: string[]): string[] => [...HEAD, 'G83 X30. Z-12. C0 R2. F100', ...l, 'G80', 'M30'];
    const one = (l: string[], o: GcodeOptions = {}): [number, boolean] => [read(l, o).holes.count, said(read(l, o))];
    // B·C 체계에서 증분은 G91이다
    for (const latheSystem of ['B', 'C'] as const) expect(one(drill('H90.'), { latheSystem })).toEqual([1, true]);
    for (const dialect of ['haas', 'mach3'] as const) expect(one(drill('H90.'), { dialect })).toEqual([1, true]);
    // Okuma OSP
    expect(said(read(['(OKUMA)', ...HEAD.slice(2), 'G0 H90.', 'M30']))).toBe(true);
    // C와 함께면 C를 따른다
    expect(one(drill('C90. H45.'))).toEqual([2, true]);
    // 극좌표 보간 안의 H는 각이 아니라 길이다. 끝나면 다시 각
    const polar = read([...HEAD, 'G112', 'G1 X20. H5. F100', 'G113', 'M30']);
    expect(said(polar)).toBe(true);
    expect(said(read([...HEAD, 'G112', 'G1 X20. C5. F100', 'G113', 'G0 H90.', 'M30']))).toBe(false);
    // 사이클이 아닐 때 M 코드와만 적은 H는 그 M 코드의 값일 수 있다
    expect([said(read([...HEAD, 'M58 H90', 'M30'])), said(read([...HEAD, 'G0 H90. M58', 'M30']))]).toEqual([true, false]);
  });

  it('다른 뜻이 분명한 H는 전과 같다: 매크로 인수, 부프로그램, 길이 보정, 밀링', () => {
    const c = (l: string[], o: GcodeOptions = {}): number[] => [...(read(l, o).turns ?? [])].filter((_, i) => i % 5 === 3);
    const macro = ['%', 'O1', ...HEAD.slice(2), 'G65 P9001 H4.', 'M30', 'O9001', 'G0 X[#11*10] Z-5.', 'M99', '%'];
    const m = read(macro);
    expect(m.moves.points[m.moves.count * 3]).toBeCloseTo(20, 9);
    expect([said(m), c(macro)]).toEqual([false, c([...HEAD, 'M30'])]);
    for (const l of ['G43 Z5. H5', 'G10 P1 X0 Z0 H5']) expect([l, said(read([...HEAD, l, 'M30'])), c([...HEAD, l, 'M30'])]).toEqual([l, false, c([...HEAD, 'M30'])]);
    const mill = ['%', 'O1', 'G21 G90 G17 G54', 'T1 M6', 'S900 M3', 'G43 H1 Z50.', 'G0 X0 Y0', 'G81 Z-5. R2. F100', 'H2', 'G80', 'M30', '%'];
    const p = parseGcode(makeSource(new TextEncoder().encode(mill.join('\n'))), { turns: true });
    expect([p.lathe, p.holes.count, p.turns, said(p)]).toEqual([undefined, 1, undefined, false]);
  });
});
