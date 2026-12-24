/**
 * 598차: 폴더와 파일의 이름이 말하는 부품과 공정(src/part-name.ts). 두 쪽의 상대 경로를 주고 부품과 공정이 모두 맞는다고 하는 짝(mate)을 손으로 적은 답과 견준다.
 * README 「폴더째 견주기」의 이름 보기가 모두 여기에 있다.
 */
import { describe, expect, it } from 'vitest';
import { namesOf, numbersOf } from '../src/part-name';

/** 이름이 맞는 짝: '앞 = 뒤' */
function mates(a: string[], b: string[]): string[] {
  const t = namesOf([a, b]);
  const back = namesOf([b, a]);
  const got = a.flatMap((p, i) => (t.mate(0, i) < 0 ? [] : [`${p} = ${b[t.mate(0, i)]}`]));
  const turned = b.flatMap((p, i) => (back.mate(0, i) < 0 ? [] : [`${a[back.mate(0, i)]} = ${p}`]));
  // 앞뒤를 바꿔도 같은 짝이다
  return [...got].sort().join() === turned.sort().join() ? got : [...got, '앞뒤가 다름', ...turned];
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
