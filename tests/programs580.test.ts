/** 580차 폴더의 파일을 프로그램마다 가르기(src/programs.ts) — 누가 누구를 부르는지, 고리·함께 부르는 부프로그램·이름이 같은 정의. 답은 손셈과 따로 쓴 닿음 표 */
import { describe, expect, it } from 'vitest';
import { runAll } from '../src/compare';
import { readLinks, splitPrograms, type ProgramSplit } from '../src/programs';

const split = (files: Record<string, string>): ProgramSplit => splitPrograms(Object.entries(files).map(([name, text]) => runAll(readLinks(name, new TextEncoder().encode(text)))));
/** 주 프로그램마다 드는 파일의 이름 */
const units = (files: Record<string, string>): string[] => {
  const names = Object.keys(files);
  const s = split(files);
  return s.mains.map((i) => s.files(i).map((j) => names[j]).join('+'));
};
const main = (o: string, ...l: string[]): string => ['%', o, 'G21 G90', ...l, 'M30', '%'].join('\r\n');
const sub = (o: string, ...l: string[]): string => [o, ...l, 'G1 X1.', 'M99'].join('\n');

describe('G-code', () => {
  it('부르지 않는 파일마다 한 묶음, 부르는 것이 또 부르는 것까지. 함께 부르는 부프로그램은 묶음마다 들고, 아무도 부르지 않는 부프로그램은 제 묶음이다', () => {
    expect(
      units({
        'op10.nc': main('O10', 'M98 P1000'),
        'op20.nc': main('O20', 'N10 M98 L3 P2000', 'G65 P3000 A1.'),
        'O1000.nc': sub('O1000', 'M98P3000'),
        'O2000.nc': sub('O2000'),
        'O3000.nc': sub('O3000'),
        'op30.nc': main('O30', 'G1 X5.'),
        'O4000.nc': sub('O4000'),
      }),
    ).toEqual(['op10.nc+O1000.nc+O3000.nc', 'op20.nc+O2000.nc+O3000.nc', 'op30.nc', 'O4000.nc']);
  });

  it('되풀이 수·원점 번호는 부르기가 아니고(5.nc·2.nc는 제 프로그램), 주석 안의 부르기도 아니다. 앞자리가 되풀이인 P와 O 줄 없는 파일 이름은 찾는다', () => {
    expect(units({ 'a.nc': main('O1', 'G10 L2 P1 X0', 'M98 P7000 L5', '(M98 P2)', 'T5 M6 ; G65 P2'), '2.nc': main('O2'), '5.nc': 'G1 X5.\nM30' })).toEqual(['a.nc', '2.nc', '5.nc']);
    expect(units({ 'a.nc': main('O1', 'M98 P30010', 'G66 P9001 Z-5.', 'G4 P2.'), '0010.nc': 'G1 X1.\nM99', 'O9001.nc': 'G1 X2.\nM99', '2.nc': 'G1 X1.\nM30' })).toEqual(['a.nc+0010.nc+O9001.nc', '2.nc']);
    // 띄지 않고 이은 블록, 앞에 글자가 붙은 것(변수 이름)은 부르기가 아니다
    expect(units({ 'a.nc': main('O1', 'N5M98P7G65P8', '#<_LM98>=1 P9'), '7.nc': 'G1 X1.\nM99', '8.nc': 'G1 X1.\nM99', '9.nc': 'G1 X1.\nM30' })).toEqual(['a.nc+7.nc+8.nc', '9.nc']);
    // P30010이라는 프로그램이 있으면 그것이다
    expect(units({ 'a.nc': main('O1', 'M98 P30010'), 'b.nc': sub('O10'), 'c.nc': sub('O30010') })).toEqual(['a.nc+c.nc', 'b.nc']);
  });

  it('O 번호가 모두 같은 폴더도 가르고, 같은 이름은 자기 안의 것이 먼저, 다음은 앞 파일이다', () => {
    expect(units({ 'a.nc': main('O1000'), 'b.nc': main('O1000'), 'c.nc': main('O1000') })).toEqual(['a.nc', 'b.nc', 'c.nc']);
    const own = `${main('O1', 'M98 P5', 'M98 P6')}\nO5\nG1 X1.\nM99\nO6\nG1 X2.\nM99`;
    expect(units({ 'a.nc': own, 'b.nc': sub('O5'), 'c.nc': main('O2', 'M98 P5') })).toEqual(['a.nc', 'c.nc+b.nc']);
    // 딸린 부프로그램만 불린 파일은 여전히 제 프로그램이다
    expect(units({ 'a.nc': own, 'c.nc': main('O2', 'M98 P6') })).toEqual(['a.nc', 'c.nc+a.nc']);
  });

  it('서로 부르는 고리는 M30으로 끝나는 파일이(없으면 앞 파일이) 주 프로그램이다. 자기만 부르는 파일도 제 묶음', () => {
    expect(units({ 'a.nc': sub('O1', 'M98 P2'), 'b.nc': main('O2', 'M98 P3'), 'c.nc': sub('O3', 'M98 P1'), 'd.nc': sub('O4', 'M98 P4') })).toEqual(['b.nc+a.nc+c.nc', 'd.nc']);
    expect(units({ 'a.nc': sub('O1', 'M98 P2'), 'b.nc': sub('O2', 'M98 P1'), 'm.nc': main('O9', 'M98 P8') })).toEqual(['a.nc+b.nc', 'm.nc']);
  });

  it('583차 폴더째: 부프로그램은 부르는 파일과 같은 폴더, 그 아래, 한 폴더씩 위의 차례로 찾는다. 경로가 없으면 전과 같다', () => {
    const files: Record<string, string> = {
      'O5.nc': sub('O5'),
      'A/main.nc': main('O1', 'M98 P5'),
      'A/O5.nc': sub('O5'),
      'B/main.nc': main('O1', 'M98 P5', 'M98 P6'),
      'B/subs/O5.nc': sub('O5'),
      'C/D/main.nc': main('O1', 'M98 P5'),
      'lib/O6.nc': sub('O6'),
    };
    const names = Object.keys(files);
    const links = names.map((n) => runAll(readLinks(n.split('/').pop()!, new TextEncoder().encode(files[n]!))));
    const told = (s: ProgramSplit): string[] => s.mains.map((i) => s.files(i).map((j) => names[j]).join('+'));
    expect(told(splitPrograms(links, names))).toEqual(['A/main.nc+A/O5.nc', 'B/main.nc+B/subs/O5.nc+lib/O6.nc', 'C/D/main.nc+O5.nc']);
    expect(told(splitPrograms(links))).toEqual(['A/main.nc+O5.nc', 'A/O5.nc', 'B/main.nc+O5.nc+lib/O6.nc', 'B/subs/O5.nc', 'C/D/main.nc+O5.nc']);
  });

  it('LinuxCNC o<이름> call과 번호, Okuma CALL O이름·MODIN', () => {
    expect(units({ 'a.ngc': 'G21\no<pocket> call [1]\no100 call\nM2', 'pocket.ngc': 'o<pocket> sub\nG1 X1\no<pocket> endsub', '100.ngc': 'o100 sub\nG1 X1\no100 endsub', 'x.ngc': 'G1 X1\nM2' })).toEqual(['a.ngc+pocket.ngc+100.ngc', 'x.ngc']);
    expect(units({ 'A.MIN': '$A.MIN%\nG15 H1\nCALL O1234 Q2\nMODIN OPKT LA=1\nM02', 'B.SUB': 'O1234\nG1 X1\nRTS', 'C.SUB': 'OPKT\nG1 X2\nRTS' })).toEqual(['A.MIN+B.SUB+C.SUB']);
  });
});

it('프로그램 수: 아무도 부르지 않는 부프로그램(M99)과 판재 파일은 세지 않고, 끝 표시가 없는 글은 센다', () => {
  const files = { 'a.nc': main('O1', 'M98 P2'), 'b.nc': sub('O2'), 'spare.nc': sub('O9'), 'note.mpr': '[H\nVERSION="4.0 Alpha"\n!\n' };
  expect([split(files).programs, split({ ...files, 'c.nc': 'G1 X1.' }).programs, split({ 'a.h': '0 BEGIN PGM A MM\n1 END PGM A MM', 'b.h': '0 BEGIN PGM B MM\n1 END PGM B MM' }).programs]).toEqual([1, 2, 2]);
});

describe('Siemens·Heidenhain', () => {
  it('Siemens: 이름·인수·되풀이·L번호·MCALL·EXTCALL·윤곽 이름. 공구 이름과 같은 파일은 부르는 것이 아니다', () => {
    const m = (...l: string[]): string => ['G17 G90 G71', 'T="DRILL10" M6', ...l, 'M30'].join('\n');
    expect(
      units({
        'MAIN.MPF': m('POCKET(10,5)', 'N20 HOLES P3', 'L123', 'MCALL CENTER', 'EXTCALL "SUBS/BIG.SPF"', 'CYCLE62("SHAPE",1,,)', '; OTHER'),
        'POCKET.SPF': 'PROC POCKET(REAL A,REAL B)\nG1 X=A\nDEEP\nRET',
        'HOLES.SPF': 'G1 X1\nM17',
        'L123.SPF': 'G1 X1\nM17',
        'CENTER.SPF': 'G1 X1\nM17',
        'BIG.SPF': 'G1 X1\nM17',
        'SHAPE.SPF': 'G1 X1\nM17',
        'DEEP.SPF': 'G1 Z-1\nM17',
        'DRILL10.MPF': m('G1 X1'),
        'OTHER.MPF': m('G1 X1'),
      }),
    ).toEqual(['MAIN.MPF+POCKET.SPF+HOLES.SPF+L123.SPF+CENTER.SPF+BIG.SPF+SHAPE.SPF+DEEP.SPF', 'DRILL10.MPF', 'OTHER.MPF']);
  });

  it('Heidenhain: CALL PGM(길·따옴표)·SEL PGM·사이클 12·DIN/ISO %이름. 형식이 다른 파일은 부르지 않는다', () => {
    const h = (n: string, ...l: string[]): string => [`0 BEGIN PGM ${n} MM`, ...l.map((t, i) => `${i + 1} ${t}`), `9 END PGM ${n} MM`].join('\n');
    expect(
      units({
        'A.H': h('A', 'CALL PGM TNC:\\SUB\\B.H', 'SEL PGM "C 1.h"', 'CYCL DEF 12.1 PGM D', '; CALL PGM E'),
        'B.H': h('B', 'L X+1'),
        'C 1.h': h('C', 'L X+1'),
        'D.H': h('D', 'L X+1'),
        'E.H': h('E', 'L X+1'),
        'B.nc': 'O7\nG1 X1.\nM30',
      }),
    ).toEqual(['A.H+B.H+C 1.h+D.H', 'E.H', 'B.nc']);
    expect(units({ 'X.I': '%X G71 *\nN10 G00 X+0*\nN20 %Y*\nN99 %X G71 *', 'Y.I': '%Y G71 *\nN10 G01 X+5*\nN99 %Y G71 *' })).toEqual(['X.I+Y.I']);
  });
});

it('조각 경계에 걸친 줄도 한 줄로 읽는다(글을 자르지 않는다)', () => {
  const line = 'G1 X10. Y20. F500\n';
  const pad = line.repeat(Math.floor(((1 << 18) - 6) / line.length));
  expect(units({ 'a.nc': `O1\n${pad}M98 P2222\n${pad}M98 P3333\nM30`, 'b.nc': sub('O2222'), 'c.nc': sub('O3333') })).toEqual(['a.nc+b.nc+c.nc']);
});

it('무작위 부르기 그림: 모든 파일이 어느 묶음에 들고, 묶음은 따로 센 닿음과 같고, 불린 파일은 고리일 때만 주 프로그램이다', () => {
  let seed = 580;
  const rnd = (n: number): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 12) % n;
  let shared = 0;
  let loops = 0;
  for (let run = 0; run < 60; run++) {
    const n = 3 + rnd(6);
    const reach = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => i === j));
    const edge = reach.map((r) => r.map(() => false));
    const files: Record<string, string> = {};
    for (let i = 0; i < n; i++) {
      const to = [rnd(n), rnd(n), rnd(n)].slice(0, rnd(3));
      for (const j of to) reach[i]![j] = edge[i]![j] = true;
      files[`p${i}.nc`] = (rnd(2) ? main : sub)(`O${i + 1}`, ...to.map((j) => `M98 P${j + 1}`));
    }
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (reach[i]![k] && reach[k]![j]) reach[i]![j] = true;
    const s = split(files);
    const cover = new Set(s.mains.flatMap((i) => s.files(i)));
    expect(cover.size, JSON.stringify(files)).toBe(n);
    for (let i = 0; i < n; i++) {
      expect([...s.files(i)].sort((x, y) => x - y)).toEqual(reach[i]!.flatMap((v, j) => (v ? [j] : [])));
      const callers = edge.flatMap((e, j) => (j !== i && e[i] ? [j] : []));
      if (!callers.length) expect(s.mains).toContain(i);
      else if (s.mains.includes(i)) {
        loops++;
        // 부르는 쪽은 모두 자기가 부르는 것들이다(고리)
        expect(callers.every((j) => reach[i]![j])).toBe(true);
      }
      if (s.mains.filter((m) => s.files(m).includes(i)).length > 1) shared++;
    }
  }
  expect([shared > 20, loops > 5]).toEqual([true, true]);
});
