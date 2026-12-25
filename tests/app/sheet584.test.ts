// @vitest-environment jsdom
/**
 * 584차: 작업 시트의 「면마다의 가공」(app/sheet.ts). 시간과 상자는 손으로 셈한 값과, 이동마다 넣을 면을 따로 찾는 느린 셈으로 견준다.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NcDoc } from '../../src/app/doc';
import { setLengthUnits } from '../../src/app/format';
import { parseForView } from '../../src/app/payload';
import { buildSheet, evenTenths, faceTimes } from '../../src/app/sheet';
import { FLAG_MACHINE_EST, MOVE_RAPID } from '../../src/model';

const doc = (name: string, text: string, opts = {}): NcDoc => ({ name, job: null, ...parseForView(name, new TextEncoder().encode(text), opts) }) as unknown as NcDoc;
/** 제목 아래의 표(없으면 null) */
function rowsOf(s: HTMLElement, title: string): string[][] | null {
  const at = [...s.querySelectorAll('h2')].find((e) => e.textContent === title);
  return at ? [...at.nextElementSibling!.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent!)) : null;
}
const faces = (d: NcDoc): string[][] | null => rowsOf(buildSheet(d, null), '면마다의 가공');
const sec = (t: string): number => t.split(':').reduce((s, v) => s * 60 + Number(v), 0);
const total = (d: NcDoc): number => {
  const s = buildSheet(d, null);
  return sec([...s.querySelectorAll('dt')].find((e) => e.textContent === '예상 시간(어림)')!.nextElementSibling!.textContent!);
};

beforeEach(() => setLengthUnits('mm'));
afterEach(() => localStorage.clear());

/** 길이가 정해진 홈: Z50에서 급속으로 Z10, F300으로 Z-5까지 15 mm(3초), X로 40 mm(8초), 급속으로 Z50(55 mm — 분당 10,000 mm에서 0.33초) */
const SLOT = 'G0 X0 Y0\nZ10\nG1 Z-5 F300\nX40\nG0 Z50\n';

describe('584차 면마다의 가공', () => {
  it('면의 차례·공구·시간·소재 상자. 면 사이의 이동은 다음 면에 들고, 시간을 더하면 예상 시간이다', () => {
    const d = doc('t.nc', `G21 G90 G94\nT1 M6 (D10)\nM3 S1000\nG0 Z50\n${SLOT}G0 B90\n${SLOT}T2 M6 (D6)\nM3\n${SLOT}G0 B180\nG0 X10\nG0 B270\n${SLOT}G4 P2000\nM30\n`);
    const got = faces(d)!;
    expect(got.map((r) => [r[0], r[1], r[2]])).toEqual([
      ['똑바로 선 면', 'T1', '0:11.0'],
      ['회전축 B90°', 'T1, T2', '0:22.0'],
      ['회전축 B270°', 'T2', '0:11.0'],
    ]);
    const all = got.map((r) => sec(r[3]!));
    expect(all.reduce((a, b) => a + b, 0)).toBeCloseTo(total(d), 6);
    // B180에서는 깎지 않는다: 그 자세의 급속(X40 → X10, 0.18초)은 다음에 깎는 B270에. 마지막 휴지 2초는 마지막 면에
    expect(all[2]! - all[1]! / 2).toBeCloseTo(2, 0);
    // 소재: X 0~40, Y 0, Z -5. 공구 반지름 5 + 여유 2(가로의 4%는 1.6) → X -7~47, Y -7~7, 바닥 -5 - 2
    expect(got.map((r) => r[4])).toEqual(Array.from({ length: 3 }, () => '54 × 14 × 7 (-7, -7, -7 / 47, 7, 0)'));
  });

  it('기울인 평면은 그 면의 좌표로, 작업 좌표계가 둘이면 이름에 적는다. 깎기 탭에서 고친 공구 지름을 쓴다', () => {
    const text = `G21 G90 G94\nT1 M6 (D10)\nM3 S1000\nG0 Z50\nG55 G0 B90\n${SLOT}G0 B0\nG54 G68.2 X100 Y0 Z0 I0 J30 K0\nG53.1\n${SLOT}G69\nM30\n`;
    const names = (r: string[][] | null): string[] => r!.map((x) => x[0]!);
    expect(names(faces(doc('t.nc', text)))).toEqual(['회전축 B90° · G55', '공구 기움 30° (0, -0.5, 0.866) · G54']);
    expect(faces(doc('t.nc', text))!.map((r) => r[4])).toEqual(Array.from({ length: 2 }, () => '54 × 14 × 7 (-7, -7, -7 / 47, 7, 0)'));
    localStorage.setItem('opencad-nc.sim.tools', JSON.stringify({ 1: { diameter: 20 } }));
    expect(faces(doc('t.nc', text))![0]![4]).toBe('64 × 24 × 7 (-12, -12, -7 / 52, 12, 0)');
  });

  it('Heidenhain: 똑바로 선 면은 BLK FORM 그대로, 이름으로 부른 공구는 이름', () => {
    const slot = 'L X+0 Y+0 FMAX\nL Z+10 FMAX\nL Z-5 F300\nL X+40\nL Z+50 FMAX\n';
    const d = doc('p.h', `BEGIN PGM P MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+100 Y+80 Z+0\nTOOL CALL "EM10" Z S3000\nL Z+50 R0 FMAX M3\n${slot}PLANE SPATIAL SPA+0 SPB+90 SPC+0 TURN MB MAX FMAX\n${slot}PLANE RESET STAY\nEND PGM P MM\n`);
    const got = faces(d)!;
    expect(got.map((r) => r[1])).toEqual(['EM10', 'EM10']);
    expect(got[0]![4]).toBe('100 × 80 × 20 (0, 0, -20 / 100, 80, 0)');
  });

  it('면이 하나면 표가 없고 시트는 전과 같다: 회전축이 없는 프로그램, 한 각에서만 깎는 프로그램, 선반, 깎지 않는 프로그램', () => {
    const heads = (d: NcDoc): string[] => [...buildSheet(d, null).querySelectorAll('h2, .sheet-note')].map((e) => e.textContent!.slice(0, 5));
    // 608차: 회전축이 돌면 넣지 못한 시간을 말하는 줄이 하나 붙는다
    for (const [text, opts, ...turn] of [
      [`G21 G90\nT1 M6\nG0 Z50\n${SLOT}M30\n`, {}],
      [`G21 G90\nT1 M6\nG0 Z50\nG0 B90\n${SLOT}M30\n`, {}, '급속으로 '],
      ['G21 G18\nT0101\nG0 X50. Z2.\nG1 X40. Z-10. F0.2\nC90.\nG1 Z-20.\nM30\n', { lathe: true }, '도는 각이'],
      ['G21 G90\nG0 X1\nG0 B90\nG0 X2\nM30\n', {}, '급속으로 '],
    ] as const) {
      const d = doc('a.nc', text, opts);
      expect([text, faces(d), heads(d)]).toEqual([text, null, ['공구', '해석 경고', '시간은 프', '시간에 가', ...turn]]);
    }
  });

  it('면이 40개를 넘으면 절삭이 많은 것부터 적고 나머지는 한 줄로 묶는다. 시간은 그래도 전체와 같다', () => {
    const d = doc('m.nc', `G21 G90 G94\nT1 M6 (D10)\nM3 S1000\nG0 Z50\n${Array.from({ length: 45 }, (_, i) => `G0 B${i * 8}\n${i === 36 ? 'T2 M6 (D10)\nM3\n' : i === 37 ? 'T1 M6\nM3\n' : ''}${SLOT}${i % 9 ? 'G1 X30 F300\nG0 Z50\n' : ''}`).join('')}M30\n`);
    const got = faces(d)!;
    expect([got.length, got.at(-1)![0], got.at(-1)![1], got.at(-1)![4], got[0]![0]]).toEqual([41, '그 밖의 면 5개', 'T1, T2', '', '회전축 B8°']);
    expect(got.reduce((s, r) => s + Math.round(sec(r[3]!) * 10), 0)).toBe(Math.round(total(d) * 10));
  });

  it('0.1초로 적은 값을 더해도 전체를 0.1초로 적은 값이다', () => {
    expect(evenTenths([0.05, 0.05, 0.05, 0.05])).toEqual([0.1, 0, 0.1, 0]);
    expect(evenTenths([1 / 3, 1 / 3, 1 / 3]).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  it('무작위: 이동마다 넣을 면을 따로 찾은 셈과 같고, 모두 더하면 전체 시간이다', () => {
    let s = 584;
    const r = (): number => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
    const seen = { many: 0, loose: 0, moved: 0, idle: 0, dwell: 0, tools: 0, cycle: 0, sub: 0, inc: 0 };
    for (let run = 0; run < 250; run++) {
      const l = ['%', 'O1', 'G21 G90 G17 G94', 'T1 M6', 'M3 S1000', 'G0 X0 Y0 Z50.'];
      for (let k = int(3, 14); k; k--) {
        const c = int(0, 12);
        const xy = `X${int(-50, 50)}. Y${int(-50, 50)}.`;
        if (c < 3) l.push(`G0 ${'AB'[int(0, 1)]}${int(0, 3) * 90}.`);
        else if (c < 6) l.push(`G0 ${xy}`, `G1 Z-${int(1, 9)}. F${int(1, 9) * 100}`, xy, 'G0 Z50.');
        else if (c === 6) l.push(`G1 ${xy} B${int(0, 360)}. F500`);
        else if (c === 7) l.push(`G4 P${int(1, 9) * 500}`), seen.dwell++;
        else if (c === 8) l.push(`T${int(1, 4)} M6`, 'M3 S900'), seen.tools++;
        else if (c === 9) l.push(`G81 ${xy} Z-${int(1, 9)}. R2. F${int(1, 9) * 100}`, 'B90.', 'G91 B45. K3', 'G90 G80'), seen.cycle++;
        else if (c === 10) l.push('M98 P2'), seen.sub++;
        // 깎지 않고 지나가는 각(다음 줄이 다시 돌리면 그 급속은 다음 면의 것)
        else if (c === 11) l.push(`G0 C${int(1, 40)}.`, `G0 ${xy}`, 'G0 C0');
        else l.push('G91', `G1 X${int(-9, 9)}. F300`, 'G90'), seen.inc++;
      }
      const text = [...l, 'M30', 'O2', 'G0 A90.', 'G1 X5. F200', 'G0 Z50.', 'M99', '%'].join('\n');
      const { nc } = doc('r.nc', text, { machine: run % 2 ? { toolChangeSec: 4 } : {} });
      if (!nc!.faces) continue;
      const { moves: m, timeline } = nc!;
      const f = nc!.faces!;
      const time = (i: number): number => timeline[i]! - (i ? timeline[i - 1]! : 0);
      const faceAt = (i: number): number => f.face[Array.from(f.move).findLastIndex((v) => v <= i)]!;
      const cut = (i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);
      const cuts = Array.from({ length: m.count }, (_, i) => i).filter(cut);
      const own = new Set(cuts.map(faceAt));
      const want = new Map<number, number>();
      for (let i = 0; i < m.count; i++) {
        const id = faceAt(i);
        const next = cuts.find((j) => j >= i && (faceAt(j) >= 0 || cut(j))) ?? cuts.at(-1);
        // 제 면이 있으면 그 면, 없으면 다음 절삭이나 다음에 제 면에 있는 이동의 면
        let g = cut(i) || (id >= 0 && own.has(id)) ? id : undefined;
        for (let j = i + 1; g === undefined && j < m.count; j++) if (cut(j) || (faceAt(j) >= 0 && own.has(faceAt(j)))) g = faceAt(j);
        if (g === undefined && next !== undefined) g = faceAt(cuts.at(-1)!);
        if (g !== id) seen.moved++;
        if (g !== undefined) want.set(g, (want.get(g) ?? 0) + time(i));
      }
      const got = faceTimes(nc!, f);
      if (!cuts.length) {
        expect(got).toEqual([]);
        seen.idle++;
        continue;
      }
      const lastId = faceAt(cuts.at(-1)!);
      const rest = nc!.stats.time - (timeline.at(-1) ?? 0);
      want.set(lastId, want.get(lastId)! + rest);
      expect([...got.map((g) => g.row?.id ?? -1)], text).toEqual([...own]);
      for (const g of got) expect([run, g.row?.id ?? -1, g.all.toFixed(3)]).toEqual([run, g.row?.id ?? -1, want.get(g.row?.id ?? -1)!.toFixed(3)]);
      expect(got.reduce((a, g) => a + g.all, 0)).toBeCloseTo(nc!.stats.time, 3);
      if (got.length > 1) seen.many++;
      if (got.some((g) => !g.row)) seen.loose++;
    }
    expect([seen.many > 100, seen.loose > 20, seen.moved > 100, seen.dwell > 40, seen.tools > 40, seen.cycle > 40, seen.sub > 40, seen.inc > 40]).toEqual(Array(8).fill(true));
  });
});
