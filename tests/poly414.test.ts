/**
 * 414차 — Siemens 다항식 보간 `PO[축]=(끝점, a2, a3, …)`(POLY)이 같은 블록의 뒤 낱말을 말없이 잃던 것.
 * 고치기 전(시험으로 봄): `PO[X]=(10,2) Y20`은 그 블록 점 0(Y20도 잃음), `X10 PO[Y]=(20,1)`은 (10,0)만 —
 * 값 `(10,2)`를 식으로 읽다 쉼표에서 실패하면 줄 끝까지 건너뛰었다. 경고는 「Siemens 낱말 'PO'은(는) 무시함」 하나.
 * 고친 뒤: 같은 파일의 다른 무시 낱말(BSPLINE·INVCW·PL·PW·SD — 경고 + 같은 블록 좌표 그림)과 같은 동작.
 * 첫 값은 계수가 아니라 그 축의 끝점이므로 그 축 좌표로 읽고(곧은 선), 계수 a2~만 뺀다. 경고는 그대로(곡선 모양은 그리지 않음).
 * 축이 아닌 `PO[PL]=(…)`는 값만 빼고 뒤 낱말은 읽는다. 괄호가 닫히지 않으면 「읽을 수 없는 블록」.
 * 함께: 괄호 꼴 변환 `TRACYL(d)`이 「부프로그램 TRACYL을(를) 찾지 못함」으로 알리던 것(고치기 전 시험으로 봄) →
 * 괄호 없는 형제 `TRANSMIT`과 같은 「Siemens 낱말 '…'은(는) 무시함」(변환 없이 그림 — 「사이클 … 지원하지 않음(그리지 않음)」 틀은
 * 뒤 블록을 그리므로 맞지 않음).
 * 셈만: Fanuc 선반 `G112`·`G113`(극좌표 보간)은 그림이 G112 없는 같은 프로그램과 같다(엉뚱한 좌표계 알림은 README 남은 일).
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

type P = { moves: { points: ArrayLike<number>; count: number }; warnings?: string[]; warnItems?: { text: string }[] };
const strip = (w: string): string => w.replace(/^\d+번 줄: /, '');
const look = (p: P) => ({
  pts: Array.from(p.moves.points, (v) => Math.round(v * 1e4) / 1e4 + 0).slice(0, p.moves.count * 3 + 3),
  n: p.moves.count,
  warns: (p.warnings ?? (p.warnItems ?? []).map((w) => w.text)).map(strip),
});
const siemens = (head: string, body: string[]) => look(parseSiemens(makeSource([head, ...body, 'M30'].join('\n') + '\n')) as unknown as P);
const fanuc = (body: string[]) => look(parseGcode(makeSource([...body, 'M30'].join('\n') + '\n')) as unknown as P);
const MILL = 'G17 G90 G71';
const TURN = 'G18 G90 G71';
const IGNORED = (w: string): string => `Siemens 낱말 '${w}'은(는) 무시함`;
const mid = (lines: string[]) => siemens(MILL, ['G0 X0 Y0 Z5', 'G1 Z0 F100', ...lines, 'G1 X40 Y10']);

describe('414차 — PO[축]=(끝점, 계수…)는 끝점을 그리고 같은 블록의 뒤 낱말도 읽는다', () => {
  /** [이름, PO 꼴 본문, 같은 끝점을 낱말로 준 본문] — 점이 같고 경고는 'PO' 하나 */
  const CASES: [string, string[], string[]][] = [
    ['PO[X] 뒤 Y20', ['PO[X]=(10,2) Y20'], ['X10 Y20']],
    ['POLY 앞 블록', ['POLY', 'PO[X]=(10,2) Y20'], ['X10 Y20']],
    ['POLY 같은 블록', ['POLY PO[X]=(10,2) Y20'], ['X10 Y20']],
    ['PO[X]만', ['PO[X]=(10,2)'], ['X10']],
    ['PO 둘', ['PO[X]=(10,2) PO[Y]=(20,1)'], ['X10 Y20']],
    ['X10 뒤 PO[Y]', ['X10 PO[Y]=(20,1)'], ['X10 Y20']],
    ['식 계수 셋', ['PO[Y]=(20, 1+1, -0.5, 0.25) X10'], ['X10 Y20']],
    ['G91 증분', ['G91 PO[X]=(10,2) Y20', 'G90'], ['G91 X10 Y20', 'G90']],
    ['축 아닌 PO[PL]', ['PO[PL]=(3,1) X10 Y20'], ['X10 Y20']],
  ];
  it.each(CASES)('%s', (_name, withPo, plain) => {
    const a = mid(withPo);
    const b = mid(plain);
    expect(b.warns).toEqual([]);
    expect(a.pts).toEqual(b.pts);
    expect(a.n).toBe(3);
    // 539차: 알림은 난 PO 낱말마다 셈(한 블록에 둘이면 모두 2번 — 전에는 처음 한 번만)
    const k = withPo.join('\n').split('PO[').length - 1;
    expect(a.warns).toEqual([k > 1 ? `${IGNORED('PO')} (모두 ${k}번)` : IGNORED('PO')]);
  });

  it('괄호가 닫히지 않으면 「읽을 수 없는 블록」(그 블록은 그리지 않음)', () => {
    const a = mid(['PO[X]=(10,2 Y20']);
    expect(a.pts).toEqual(mid([]).pts);
    expect(a.warns).toHaveLength(1);
    expect(a.warns[0]).toMatch(/^읽을 수 없는 블록 — /);
  });
});

describe('414차 — 같은 파일 다른 무시 낱말과 같은 동작(경고 하나 + 같은 블록 좌표 그림)', () => {
  it.each(['BSPLINE', 'INVCW', 'PL=2', 'PW=1', 'SD=3', 'PO[Z]=(0,1)'])('%s X10 Y20', (w) => {
    const a = mid([`${w} X10 Y20`]);
    expect(a.pts).toEqual(mid(['X10 Y20']).pts);
    expect(a.warns).toHaveLength(1);
  });
});

describe('414차 — 괄호 꼴 변환은 「부프로그램 … 찾지 못함」이 아니라 「낱말 무시함」(변환 없이 그림)', () => {
  const turn = (w: string[]) => siemens(TURN, ['G0 X40 Z5', ...w, 'G1 X30 Z-5 F100', 'TRAFOOF', 'G0 X50 Z10']);
  it.each([
    ['TRACYL(40)', 'TRACYL'],
    ['TRANSMIT(1)', 'TRANSMIT'],
    ['TRAANG(45)', 'TRAANG'],
    ['TRANSMIT', 'TRANSMIT'],
  ])('%s', (line, name) => {
    const a = turn([line]);
    expect(a.pts).toEqual(turn([]).pts);
    expect(a.warns).toEqual([IGNORED(name)]);
  });
});

describe('414차 셈만 — Fanuc 선반 G112·G113(극좌표 보간)', () => {
  it('그림은 G112·G113 없는 같은 프로그램과 같다', () => {
    const body = ['G18 G21 G99', 'T0101', 'G0 X40 Z2', 'G1 X20 C0 F0.1', 'C10', 'X0 C10', 'G0 X50 Z50'];
    const a = fanuc([...body.slice(0, 3), 'G112', ...body.slice(3, 6), 'G113', body[6]!]);
    expect(a.pts).toEqual(fanuc(body).pts);
  });
});
