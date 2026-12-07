import { describe, expect, it } from 'vitest';
import { parseMpr, type MprContourOp, type MprEdgeOp } from '../src/mpr';

// 396차: 윤곽 깎기(105 Konturfraesen)·엣지 밴딩(188 Easyedge)의 EA·EE 요소 번호가 그 윤곽에 없으면
// 말없이 윤곽 처음(EA)·끝(EE) 요소로, EE를 읽지 못하거나(1:abc) 다른 윤곽을 가리키면 말없이 윤곽 끝까지 그려
// 파일이 준 구간과 다른 구간이 경고 없이 나오던 것 — 그리는 구간은 그대로 두고 경고로 알린다.
const mpr = (macro: string, ea: string, ee: string | null): string =>
  [
    '[H',
    'VERSION="4.0"',
    'INCH="0"',
    '_BSX=600',
    '_BSY=400',
    '_BSZ=19',
    '',
    ']1',
    '$E0',
    'KP',
    'X=50',
    'Y=50',
    'Z=19',
    '',
    '$E1',
    'KL',
    'X=550',
    'Y=50',
    '',
    '$E2',
    'KL',
    'X=550',
    'Y=350',
    '',
    '$E3',
    'KL',
    'X=50',
    'Y=350',
    '',
    '<100 \\WerkStck\\',
    'LA="600"',
    'BR="400"',
    'DI="19"',
    '',
    macro,
    `EA="${ea}"`,
    ...(ee === null ? [] : [`EE="${ee}"`]),
    'TNO="101"',
    '!',
    '',
  ].join('\n');

const CONTOUR = '<105 \\Konturfraesen\\';
const EDGE = '<188 \\Easyedge\\';

const read = (macro: string, ea: string, ee: string | null): { ends: (number | undefined)[]; warn: string[] } => {
  const p = parseMpr(mpr(macro, ea, ee), { name: 'section396.mpr' });
  const op = p.operations.find((o) => o.kind === 'contour' || o.kind === 'edge') as MprContourOp | MprEdgeOp | undefined;
  return {
    ends: [op?.startElement, op?.endElement],
    warn: p.warnings.filter((w) => w.includes('요소') || w.includes('윤곽')),
  };
};

describe('MPR 윤곽 구간 EA·EE 요소 참조(396차)', () => {
  it('윤곽 깎기: EA 요소가 윤곽에 없으면 처음부터 그리고 경고 하나', () => {
    const r = read(CONTOUR, '1:7', '1:2');
    expect(r.ends).toEqual([0, 2]);
    expect(r.warn).toHaveLength(1);
    expect(r.warn[0]).toContain('Konturfraesen: 윤곽 1에 요소 7이(가) 없음 — 윤곽 처음부터 그림');
  });

  it('윤곽 깎기: EE 요소가 윤곽에 없으면 끝까지 그리고 경고 하나', () => {
    const r = read(CONTOUR, '1:1', '1:9');
    expect(r.ends).toEqual([1, 3]);
    expect(r.warn).toHaveLength(1);
    expect(r.warn[0]).toContain('Konturfraesen: 윤곽 1에 요소 9이(가) 없음 — 윤곽 끝까지 그림');
  });

  it('윤곽 깎기: EE를 읽지 못하거나 다른 윤곽을 가리키면 끝까지 그리고 경고 하나', () => {
    for (const ee of ['1:abc', '2:1', 'x']) {
      const r = read(CONTOUR, '1:1', ee);
      expect(r.ends, ee).toEqual([1, 3]);
      expect(r.warn, ee).toHaveLength(1);
      expect(r.warn[0], ee).toContain(`Konturfraesen: 끝 요소(EE) ${ee}을(를) 쓰지 못함 — 윤곽 끝까지 그림`);
    }
  });

  it('엣지 밴딩: 같은 경고(EA 요소 없음·EE 요소 없음·EE 쓰지 못함)', () => {
    const a = read(EDGE, '1:7', '1:2');
    expect(a.ends).toEqual([0, 2]);
    expect(a.warn).toHaveLength(1);
    expect(a.warn[0]).toContain('Easyedge: 윤곽 1에 요소 7이(가) 없음 — 윤곽 처음부터 그림');
    const b = read(EDGE, '1:1', '1:9');
    expect(b.ends).toEqual([1, 3]);
    expect(b.warn).toHaveLength(1);
    expect(b.warn[0]).toContain('Easyedge: 윤곽 1에 요소 9이(가) 없음 — 윤곽 끝까지 그림');
    const c = read(EDGE, '1:1', '3:0');
    expect(c.ends).toEqual([1, 3]);
    expect(c.warn).toHaveLength(1);
    expect(c.warn[0]).toContain('Easyedge: 끝 요소(EE) 3:0을(를) 쓰지 못함 — 윤곽 끝까지 그림');
  });

  it('가드: 윤곽에 있는 요소·EE 없음·빈 EE·거꾸로 구간은 앞과 같고 경고 0', () => {
    expect(read(CONTOUR, '1:0', '1:2')).toEqual({ ends: [0, 2], warn: [] });
    expect(read(CONTOUR, '1', null)).toEqual({ ends: [0, 3], warn: [] });
    expect(read(CONTOUR, '1:1', '')).toEqual({ ends: [1, 3], warn: [] });
    expect(read(CONTOUR, '1:3', '1:1')).toEqual({ ends: [3, 1], warn: [] });
    expect(read(CONTOUR, '1:2', '1')).toEqual({ ends: [2, 3], warn: [] });
    expect(read(EDGE, '1:3', '1:1')).toEqual({ ends: [1, 3], warn: [] });
    expect(read(EDGE, '1', null)).toEqual({ ends: [0, 3], warn: [] });
  });

  it('가드: EA를 읽지 못함·없는 윤곽 경고는 앞과 같고 새 경고 0', () => {
    const a = read(CONTOUR, 'abc', '1:2');
    expect(a.warn).toHaveLength(1);
    expect(a.warn[0]).toContain('Konturfraesen에 시작 요소(EA)가 없음');
    const b = read(CONTOUR, '2:0', '2:1');
    expect(b.warn).toHaveLength(1);
    expect(b.warn[0]).toContain('Konturfraesen: 윤곽 2이(가) 없음');
  });
});
