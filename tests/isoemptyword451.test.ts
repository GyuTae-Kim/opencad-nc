/**
 * 451차: Heidenhain DIN/ISO 옮기기의 「값만 빈 낱말」 넷(448차 G99 꼴 — 449차 후보 표 2~5번).
 * 낱말 정규식은 값만 빈 낱말(`F`·`L`·`H`·`R`·`Z`·`F+`)을 값 ''로 읽어 `has` 검사를 지났다.
 * 옮긴 평문 글은 밖으로 나오지 않으므로 그림(이동 끝점)과 알림으로 센다.
 * - 빈 F(이동·G79)와 빈 G98 L은 평문이 ` F`·`LBL `을 말없이 버려 알림이 없었다 — 옮기지 않고 「…을 읽지 못해」 꼴로 알림(그림 그대로).
 * - 빈 G73 H·G72 F(424차 판단 — 앞 변환 그대로)와 빈 R·H·Z(원호·극좌표)는 평문 길에서 이미 알림 — 가드.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';

const EMPTY = (w: string): string => `DIN/ISO 낱말 '${w}'의 값을 읽지 못해 무시함`;
const BAD = /^읽을 수 없는 블록 — /;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const iso = (v: string[]): string =>
  [
    '%P G71 *',
    'N10 G00 G40 G90 X+0 Y+0 Z+5 *',
    ...v.map((s, i) => `N${20 + i} ${s} *`),
    'N80 G90 G01 X+10 F100 *',
    'N90 G90 *',
    'N99999999 %P G71 *',
  ].join('\n') + '\n';
const run = (v: string[]) => {
  const src = iso(v);
  const r = parseForView('v.h', new TextEncoder().encode(src), {});
  const p = parseHeidenhain(src);
  const ends: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) ends.push(Array.from(moveEnd(p.moves, i), (n) => Number(n.toFixed(6)) + 0));
  return { warns: texts(r.nc?.warnItems), ends };
};
type Run = ReturnType<typeof run>;
/** b에 없는 a의 알림 */
const extra = (a: Run, b: Run): string[] => a.warns.filter((w) => !b.warns.includes(w));
const finite = (a: Run): boolean => a.ends.every((e) => e.every(Number.isFinite));

describe('451차 DIN/ISO 값만 빈 F·G98 L — 옮기지 않고 알림(그림 그대로)', () => {
  it('G01의 값만 빈 F(`F`·`F+`)는 F 없는 블록과 같은 그림(앞 이송 그대로)에 알림 하나', () => {
    const b = run(['G01 X+1 F200', 'G01 X+5']);
    for (const f of ['F', 'F+']) {
      const a = run(['G01 X+1 F200', `G01 X+5 ${f}`]);
      expect(a.ends).toEqual(b.ends);
      expect(extra(a, b)).toEqual([EMPTY('F')]);
    }
  });

  it('G79(사이클 부르기)의 값만 빈 F도 같은 알림 하나', () => {
    const a = run(['G79 F']);
    const b = run(['G79']);
    expect(a.ends).toEqual(b.ends);
    expect(extra(a, b)).toEqual([EMPTY('F')]);
  });

  it('G04의 값만 빈 F는 428차 알림 하나만(빈 F 알림이 겹치지 않음 — 가드)', () => {
    expect(extra(run(['G04 F']), run(['G04 F0']))).toEqual(['G04(휴지)에 F가 없어 0초로 봄']);
  });

  it('G98의 값만 빈 L(`L`·`L+`)은 표지를 만들지 않고 알림 하나(그림 그대로)', () => {
    const b = run([]);
    for (const l of ['L', 'L+']) {
      const a = run([`G98 ${l}`]);
      expect(a.ends).toEqual(b.ends);
      expect(extra(a, b)).toEqual([EMPTY('L')]);
    }
  });

  it('다 적은 F·G98 L은 알림 0(가드)', () => {
    expect(extra(run(['G01 X+1 F200', 'G01 X+5 F150']), run(['G01 X+1 F200', 'G01 X+5']))).toEqual([]);
    expect(extra(run(['G98 L5']), run([]))).toEqual([]);
  });
});

describe('451차 DIN/ISO 값만 빈 G73 H·G72 F·R·H·Z — 평문 길에서 이미 알림(가드)', () => {
  it('G73의 값만 빈 H는 앞 회전 그대로에 「읽을 수 없는 블록」 하나(424차 판단 그대로)', () => {
    const a = run(['G73 H+90', 'G73 H']);
    const b = run(['G73 H+90']);
    expect(a.ends).toEqual(b.ends);
    const x = extra(a, b);
    expect(x).toHaveLength(1);
    expect(x[0]).toMatch(BAD);
  });

  it('G72의 값만 빈 F는 앞 배율 그대로에 CYCL DEF 11.1 알림 하나(424차 판단 그대로)', () => {
    const a = run(['G72 F+2', 'G72 F']);
    const b = run(['G72 F+2']);
    expect(a.ends).toEqual(b.ends);
    expect(extra(a, b)).toEqual(['CYCL DEF 11.1 SCL은(는) 지원하지 않음']);
  });

  it('G02·G03의 값만 빈 R(`R`·`R+`)은 G01과 같은 직선에 「CR에 반지름 R이 없음」 하나', () => {
    const b = run(['G01 X+5 Y+5 F100']);
    for (const s of ['G02 X+5 Y+5 R F100', 'G03 X+5 Y+5 R+ F100']) {
      const a = run([s]);
      expect(a.ends).toEqual(b.ends);
      expect(extra(a, b)).toEqual(['CR에 반지름 R이 없음 — 직선으로 그림']);
    }
  });

  it('G11의 값만 빈 R·H, G12의 값만 빈 H·Z는 그 블록을 빼고 「읽을 수 없는 블록」 하나', () => {
    const cases: [string[], string][] = [
      [['I+0 J+0'], 'G11 R H+30'],
      [['I+0 J+0'], 'G11 R+5 H'],
      [['G00 X+5 Y+0', 'I+0 J+0'], 'G12 H'],
      [['G00 X+5 Y+0', 'I+0 J+0'], 'G12 H+90 Z'],
    ];
    for (const [pre, s] of cases) {
      const a = run([...pre, s]);
      const b = run(pre);
      expect(finite(a)).toBe(true);
      expect(a.ends).toEqual(b.ends);
      const x = extra(a, b);
      expect(x).toHaveLength(1);
      expect(x[0]).toMatch(BAD);
    }
  });
});
