/**
 * 598차: 폴더와 파일의 이름이 말하는 부품과 공정(src/part-name.ts). 두 쪽의 상대 경로를 주고 부품과 공정이 모두 맞는다고 하는 짝(mate)을 손으로 적은 답과 견준다.
 * README 「폴더째 견주기」의 이름 보기가 모두 여기에 있다. 끝의 셋은 검토에서 찾은 이름(Top · 101 · Ring-R10)
 */
import { describe, expect, it } from 'vitest';
import { namesOf, numbersOf } from '../src/part-name';

/** 이름이 맞는 짝: '앞 = 뒤' */
function mates(a: string[], b: string[]): string[] {
  const t = namesOf([a, b]);
  const back = namesOf([b, a]);
  const got = a.flatMap((p, i) => (t.mate(0, i) < 0 ? [] : [`${p} = ${b[t.mate(0, i)]}`]));
  const turned = b.flatMap((p, i) => (back.mate(0, i) < 0 ? [] : [`${a[back.mate(0, i)]} = ${p}`]));
  // 앞뒤를 바꿔도, 파일의 차례가 달라도 같은 짝이다
  const [x, y] = [[...a].reverse(), [...b].reverse()];
  const other = namesOf([x, y]);
  const mixed = x.flatMap((p, i) => (other.mate(0, i) < 0 ? [] : [`${p} = ${y[other.mate(0, i)]}`]));
  const same = (l: string[]): boolean => [...got].sort().join() === [...l].sort().join();
  return same(turned) && same(mixed) ? got : [...got, '앞뒤나 차례에 따라 다름', ...turned, ...mixed];
}

describe('598차 이름이 말하는 부품과 공정', () => {
  it('판 번호를 앞·가운데·뒤 어디에 적었든 같은 부품이고, 기계의 폴더는 어디에 있든 부품이 아니다', () => {
    const old = ['P1/OP10.nc', 'P1/OP20.nc', 'P2/OP10.nc', 'P2/OP20.nc'];
    const table: [string, string, string][] = [
      ['P1_RevB', 'P2_RevC', ''],
      ['P1-REV-B', 'P2 Rev. C', ''],
      ['P1 (2)', 'P2 (3)', ''],
      ['P1_v2', 'P2v3', 'P2v3은 붙여 써서 다른 이름이다'],
      ['P1_최종', 'P2최종2', ''],
      ['P1-20261215', 'P2_2026-12-15', ''],
      ['P1-R2', 'P2-Index C', ''],
      ['P1B', 'P2C', ''],
      ['B_P1', 'C_P2', ''],
      ['Weeke/P1', 'Homag/P2', ''],
      ['1호기/P1_RevB', '2호기/P2_RevB', ''],
      ['P1/VMC1', 'P2/VMC 2', ''],
      ['HOMAG BOF211/P1B', 'HOMAG BOF211/P2B', ''],
    ];
    const wrong: string[] = [];
    for (const [p, q, why] of table) {
      const now = [p, p, q, q].map((d, i) => `${d}/OP${i % 2 ? 20 : 10}.nc`);
      const want = old.map((o, i) => `${o} = ${now[i]}`).slice(0, why ? 2 : 4);
      const got = mates(old, now);
      if (String(got) !== String(want)) wrong.push(`${p} · ${q}: ${got.join(' | ')}`);
    }
    expect(wrong).toEqual([]);
  });

  it('이름이 서로를 품은 부품(P1 · P11 · P1A)을 섞지 않는다', () => {
    expect(mates(['P1/OP10.nc', 'P11/OP10.nc', 'P1A/OP10.nc'], ['P1_RevB/OP10.nc', 'P11_RevB/OP10.nc', 'P1A_RevB/OP10.nc'])).toEqual(['P1/OP10.nc = P1_RevB/OP10.nc', 'P11/OP10.nc = P11_RevB/OP10.nc', 'P1A/OP10.nc = P1A_RevB/OP10.nc']);
    // P1과 P1A가 다 부품이면 P1B가 어느 것의 새 판인지 모른다. P1A뿐이면 P1B는 그 다음 판이다
    expect(mates(['P1/OP10.nc', 'P1A/OP10.nc'], ['P1B/OP10.nc'])).toEqual([]);
    expect(mates(['P1A/OP10.nc', 'P2/OP10.nc'], ['P1B/OP10.nc', 'P2/OP10.nc'])).toEqual(['P1A/OP10.nc = P1B/OP10.nc', 'P2/OP10.nc = P2/OP10.nc']);
    // 왼쪽과 오른쪽은 판 번호가 아니다
    expect(mates(['DOOR-L.nc', 'DOOR-R.nc'], ['DOOR-L_v2.nc', 'DOOR-R_v2.nc'])).toEqual(['DOOR-L.nc = DOOR-L_v2.nc', 'DOOR-R.nc = DOOR-R_v2.nc']);
    expect(mates(['DOOR-L.nc'], ['DOOR-R.nc'])).toEqual([]);
  });

  it('부품을 파일 이름에 적은 것과 폴더에 적은 것, 공정을 폴더에 적은 것이 서로 맞는다', () => {
    expect(mates(['P1/OP10.nc', 'P1/OP20.nc', 'P2/OP10.nc'], ['P1-OP10.nc', 'P1-OP20.nc', 'P2-OP10.nc'])).toEqual(['P1/OP10.nc = P1-OP10.nc', 'P1/OP20.nc = P1-OP20.nc', 'P2/OP10.nc = P2-OP10.nc']);
    expect(mates(['P1/P1-1차.nc', 'P2/P2-1차.nc', 'P2/P2-2차.nc'], ['1차/P1.nc', '1차/P2.nc', '2차/P2.nc'])).toEqual(['P1/P1-1차.nc = 1차/P1.nc', 'P2/P2-1차.nc = 1차/P2.nc', 'P2/P2-2차.nc = 2차/P2.nc']);
    expect(mates(['P1/SIDE A/main.nc', 'P1/SIDE B/main.nc'], ['Weeke/P1B/SIDE A/main.nc', 'Weeke/P1B/SIDE B/main.nc'])).toEqual(['P1/SIDE A/main.nc = Weeke/P1B/SIDE A/main.nc', 'P1/SIDE B/main.nc = Weeke/P1B/SIDE B/main.nc']);
  });

  it('목록에 없는 기계나 사람의 폴더도 여러 부품에 걸쳐 있으면 부품이 아니다. 걸친 것이 하나뿐이면 모른다', () => {
    const now = ['북쪽/P1/OP10.nc', '북쪽/P2/OP10.nc', '남쪽/P3/OP10.nc', '남쪽/P4/OP10.nc'];
    expect(mates(['P1/OP10.nc', 'P2/OP10.nc', 'P3/OP10.nc', 'P4/OP10.nc'], now)).toEqual(now.map((p) => `${p.slice(3)} = ${p}`));
    // 폴더를 빼면 파일이 겹치는 것은 부품의 갈래다(의자/다리 · 책상/다리)
    expect(mates(['의자/다리/OP10.nc', '책상/다리/OP10.nc'], ['의자_v2/다리/OP10.nc', '책상_v2/다리/OP10.nc'])).toEqual(['의자/다리/OP10.nc = 의자_v2/다리/OP10.nc', '책상/다리/OP10.nc = 책상_v2/다리/OP10.nc']);
  });

  it('부품을 가릴 말이 없는 이름은 어느 것과도 맞는다고 하지 않는다', () => {
    const t = namesOf([['A/main.nc', 'B/main.nc'], ['C/main.nc', 'D/main.nc']]);
    expect([t.mate(0, 0), t.mate(0, 1), t.plain(0, 0), t.plain(1, 1)]).toEqual([-1, -1, true, true]);
    // 이름이 있는 파일은 가린다
    const u = namesOf([['jobs/브라켓.nc', 'jobs/덮개.nc'], ['new/브라켓.nc']]);
    expect([u.mate(0, 0), u.mate(0, 1), u.plain(0, 0)]).toEqual([0, -1, false]);
  });

  it('머리글의 부품 번호도 판 번호를 떼고 맞춘다', () => {
    const n = numbersOf([['A-1001 REV B', 'A-1002'], ['A-1001 REV C', 'A-1003']]);
    expect([n(0, 'A-1001 REV B') === n(1, 'A-1001 REV C'), n(0, 'A-1002') === n(1, 'A-1003')]).toEqual([true, false]);
  });
});

/** 위 폴더 · 파일을 모두 곱한 경로 */
const cross = (dirs: string[], ...files: string[]): string[] => dirs.flatMap((d) => files.map((f) => `${d}${f}`));

describe('598차 검토: 공정·판 번호·기계처럼 생긴 이름의 부품', () => {
  // 두 부품의 이름. 앞의 하나와 끝의 셋 말고는 낱말만 보면 부품의 말이 없거나 두 이름이 같아진다
  const names: [string, string][] = [
    ['P1', 'P2'],
    ['A-101', 'A-102'],
    ['A-101', 'B-201'],
    ['A-101', 'B-101'],
    ['M-205', 'M-206'],
    ['DOOR-1', 'DOOR-2'],
    ['문 1', '문 2'],
    ['101', '102'],
    ['1', '2'],
    ['V100', 'V101'],
    ['Ring-R10', 'Ring-R12'],
    ['Top', 'Bottom'],
    ['Left', 'Right'],
    ['상판', '하판'],
    ['Back Panel', 'Front Panel'],
    ['JOB7-Left', 'JOB7-Right'],
    ['Pocket Plate', 'Slot Plate'],
    ['Bore 20', 'Bore 25'],
    ['A', 'B'],
    ['NEW-01', 'NEW-02'],
    ['10-1234', '10-1235'],
    ['20261215-1', '20261215-2'],
    ['MC-100', 'MC-101'],
    ['O1001', 'O1002'],
    ['두산-1234', '두산-1235'],
    ['두산-1234', '화천-1234'],
  ];

  it('폴더 · 기계의 폴더 · 파일 이름 · 낱개 파일의 네 꼴에서 저마다 제 새 판과 짝이다', () => {
    const wrong: string[] = [];
    for (const [p, q] of names) {
      const dirs = cross([p, q], '/OP10.nc', '/OP20.nc');
      const flat = cross([p, q], '-OP10.nc', '-OP20.nc');
      const forms: [string, string[], string[]][] = [
        ['새 판의 폴더', dirs, dirs.map((f) => f.replace('/', '_RevB/'))],
        ['기계의 폴더', dirs, dirs.map((f) => `Weeke/${f}`)],
        ['파일 이름', flat, flat.map((f) => f.replace('.nc', '_RevB.nc'))],
        ['낱개', [`${p}.nc`, `${q}.nc`], [`${p}_RevB.nc`, `${q}_RevB.nc`]],
      ];
      for (const [form, a, b] of forms) {
        const got = mates(a, b);
        if (got.join() !== a.map((f, i) => `${f} = ${b[i]}`).join()) wrong.push(`${p} · ${q} ${form}: ${got.join(' | ')}`);
        const t = namesOf([a, b]);
        // 되풀이가 있는 꼴에서는 두 이름이 다른 부품이다
        if (form !== '낱개' && (!t.part(0, 0) || t.part(0, 0) === t.part(0, 2) || t.part(0, 0) !== t.part(0, 1) || t.part(0, 0) !== t.part(1, 1))) wrong.push(`${p} · ${q} ${form}의 부품: ${t.part(0, 0)} · ${t.part(0, 2)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('손으로 답을 적은 폴더', () => {
    // [앞, 뒤, 앞의 파일마다 맞는 뒤의 차례 번호(-1 = 말하지 않음)]
    const table: [string, string[], string[], number[]][] = [
      ['진짜 판 번호는 뗀다', cross(['Ring-R10_RevA', 'Ring-R12_RevA'], '.nc'), cross(['Ring-R10_RevB', 'Ring-R12_RevB'], '.nc'), [0, 1]],
      ['반지름 뒤의 R1 · R2는 판', cross(['Ring-R10-R1', 'Ring-R12-R1'], '.nc'), cross(['Ring-R10-R2', 'Ring-R12-R2'], '.nc'), [0, 1]],
      ['판 번호뿐인 이름의 폴더', cross(['V10', 'V11'], '/OP10.nc', '/OP20.nc'), cross(['V10_RevB', 'V11_RevB'], '/OP10.nc', '/OP20.nc'), [0, 1, 2, 3]],
      ['저쪽에 하나만 남음', cross(['Ring-R10', 'Ring-R12'], '/OP10.nc'), ['Ring-R12_RevB/OP10.nc'], [-1, 0]],
      ['저쪽에 하나만 남은 수', cross(['jobs/101', 'jobs/102'], '/OP10.nc'), ['jobs/101_RevB/OP10.nc'], [0, -1]],
      ['면은 부품 안에 있어도 제자리', cross(['P1/Top', 'P1/Bottom', 'P2/Top'], '/OP10.nc'), cross(['P1_B/Top', 'P1_B/Bottom', 'P2_B/Top'], '/OP10.nc'), [0, 1, 2]],
      ['폴더에서 파일 이름으로', cross(['101', '102'], '/OP10.nc', '/OP20.nc'), cross(['101', '102'], '-OP10.nc', '-OP20.nc'), [0, 1, 2, 3]],
      ['공정의 폴더 아래', ['1차/Top.nc', '1차/Bottom.nc', '2차/Top.nc'], ['1차/Top_B.nc', '1차/Bottom_B.nc', '2차/Top_B.nc'], [0, 1, 2]],
      ['수의 폴더와 수의 파일', cross(['101', '102'], '/010.nc', '/020.nc'), cross(['101_B', '102_B'], '/010.nc', '/020.nc'), [0, 1, 2, 3]],
      ['공정이 서로 다른 두 면', ['Top/OP10.nc', 'Top/OP20.nc', 'Bottom/OP30.nc'], ['Top_B/OP10.nc', 'Top_B/OP20.nc', 'Bottom_B/OP30.nc'], [0, 1, 2]],
      ['앞의 글자가 부품이면 뒤의 글자가 판', cross(['A-102A', 'B-102A'], '/OP10.nc'), cross(['A-102B', 'B-102B'], '/OP10.nc'), [0, 1]],
      ['부품 폴더 아래의 기계는 부품이 아님', cross(['A-101', 'B-101'], '/1차.nc', '/2차.nc'), ['A-101_최종/HOMAG BOF211/1차.nc', 'A-101_최종/BIESSE Rover/2차.nc', 'B-101_최종/BIESSE Rover/1차.nc', 'B-101_최종/HOMAG BOF211/2차.nc'], [0, 1, 2, 3]],
      ['글자뿐인 부품 폴더 아래의 기계', cross(['A', 'E'], '/1차.nc', '/2차.nc'), ['A_최종/HOMAG BOF211/1차.nc', 'A_최종/BIESSE Rover/2차.nc', 'E_최종/BIESSE Rover/1차.nc', 'E_최종/HOMAG BOF211/2차.nc'], [0, 1, 2, 3]],
      ['고객 이름의 부품 폴더 아래의 기계', ['두산-1234/WEEKE BHX050/OP10.nc', '두산-1300/HOMAG BOF211/OP10.nc'], ['두산-1234_B/OP10.nc', '두산-1300_B/OP10.nc', '두산-1235/OP10.nc'], [0, 1]],
      ['차례 번호가 이어진 날짜의 폴더 아래의 기계', cross(['20261216-2', '20261215-2', '20261215-1'], '/OP10.nc'), ['20261216-2_B/HOMAG BOF211/OP10.nc', '20261215-2_B/WEEKE BHX050/OP10.nc', '20261215-1_B/BIESSE Rover/OP10.nc'], [0, 1, 2]],
      ['앞의 글자와 판이 함께 다름', cross(['A-101-R1', 'B-101-R1', 'B-102-R1'], '/OP10.nc'), cross(['A-101-R2', 'B-101-R2', 'B-102-R2', 'A-102-R1'], '/OP10.nc'), [0, 1, 2]],
      ['한 글자 부품과 R 판 번호', cross(['A-R1', 'E-R1', 'C-R1'], '-OP10.nc'), cross(['A-R2', 'E-R2', 'C-R2'], '-OP10.nc'), [0, 1, 2]],
      ['한 글자 부품과 v 판 번호의 폴더', cross(['A_v1', 'B_v1'], '/OP10.nc'), cross(['A_v2', 'B_v2', 'C_v1'], '/OP10.nc'), [0, 1]],
      ['판 번호처럼 생긴 부품과 한 글자 판', cross(['V10_A', 'V12_A'], '/OP10.nc'), cross(['V10_B', 'V12_B'], '/OP10.nc'), [0, 1]],
      ['일감 번호와 고객 이름과 O 번호', ['JOB7_B_두산-1300/JOB7_B_O1001.nc', 'JOB7_B_두산-1236/JOB7_B_O1001.nc'], ['JOB7_C_두산-1300/JOB7_C_O1001.nc', 'JOB7_C_두산-1236/JOB7_C_O1001.nc'], [0, 1]],
      ['기계 폴더 안의 고객 이름', cross(['Haas VF2/두산-1234', 'Haas VF2/두산-1235'], '/OP10.nc'), cross(['두산-1234', '두산-1235'], '/OP10.nc'), [0, 1]],
      ['기계 폴더 안의 부품', ['Haas VF2/P1/OP10.nc', 'Haas VF3/P2/OP10.nc'], ['P1/OP10.nc', 'P2/OP10.nc'], [0, 1]],
      ['이름이 바뀜', cross(['101', '102'], '/OP10.nc'), cross(['201', '102'], '/OP10.nc'), [-1, 1]],
      ['한쪽에만 옛 판이 하나 더 있음', ['107_v1.nc', '103_v1.nc', '104_v1.nc'], ['107_v2.nc', '103_v2.nc', '104_v2.nc', '102_v1.nc'], [0, 1, 2]],
      ['글자나 수가 붙은 날짜의 차례 번호', cross(['A_20261215-1', 'A_20261215-2', 'A_20261216-1'], '/OP10.nc'), cross(['B_20261215-1', 'B_20261215-2', 'B_20261216-1'], '/OP10.nc'), [0, 1, 2]],
      ['공정의 차례 번호는 부품이 아님', ['P1-10-ROUGH.nc', 'P1-20-FINISH.nc'], ['P1_B-10-ROUGH.nc', 'P1_B-20-FINISH.nc'], [0, 1]],
    ];
    const wrong: string[] = [];
    for (const [title, a, b, want] of table) {
      const got = mates(a, b);
      if (got.join() !== want.flatMap((j, i) => (j < 0 ? [] : [`${a[i]} = ${b[j]}`])).join()) wrong.push(`${title}: ${got.join(' | ')}`);
    }
    expect(wrong).toEqual([]);
  });

  it('가릴 수 없는 이름은 부품이라고도 다른 부품이라고도 하지 않는다', () => {
    // 한 폴더에 판이 둘이면 어느 것의 다음 판인지 모른다
    expect(mates(['P1_v1.nc', 'P1_v2.nc'], ['P1_v3.nc'])).toEqual([]);
    expect(mates(['v1/P1.nc', 'v2/P1.nc'], ['v3/P1.nc'])).toEqual([]);
    // 앞뒤의 글자가 함께 다르면(A_B-110 · C_A-110) 어느 글자가 판인지 모른다
    expect(mates(['A_B-110.nc', 'C_A-110.nc'], ['B_B-110.nc', 'D_A-110.nc'])).toEqual([]);
    // 붙여 쓴 글자는 앞이 수로 끝날 때만 판 번호로 본다
    expect(mates(['TopA/OP10.nc', 'LeftA/OP10.nc'], ['TopB/OP10.nc', 'LeftB/OP10.nc'])).toEqual([]);
    // 낱개뿐인 수와 면은 공정일 수도 있다. 판 번호만 뗀 이름이 같다는 것까지만 말한다
    const t = namesOf([['1.nc', 'Top.nc'], ['1_RevB.nc', 'Top_RevB.nc', 'Left.nc']]);
    expect([t.part(0, 0), t.part(0, 1), t.part(1, 2), t.mate(0, 0), t.mate(0, 1), t.mate(1, 2)]).toEqual(['', '', '', 0, 1, -1]);
    // 공정뿐인 이름과 판 번호뿐인 이름은 그것도 말하지 않는다
    expect([...mates(['OP10.nc'], ['OP10_RevB.nc']), ...mates(['V10.nc', 'V11.nc'], ['V10_RevB.nc', 'V11_RevB.nc'])]).toEqual([]);
  });
});
