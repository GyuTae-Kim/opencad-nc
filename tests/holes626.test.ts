/**
 * 626차: 구멍마다의 공정(src/holes.ts). 프로그램은 표(공구 · 사이클 · 깊이 · 자리)에서 짓고 답은 손으로 적었다: 실제로 구멍 공정을 잘못하는 일과, 일부러 그러는 일.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { holeTools, holesOf, threadOf, type HoleAsk, type HoleKind, type HoleReport } from '../src/holes';
import { simToolRows, usedTools } from '../src/sim/setup';
import { sourceLine } from '../src/text';

const read = (t: string, dialect = 'fanuc'): NcPayload => parseForView('a.nc', new TextEncoder().encode(t), { dialect } as never).nc!;
const end = <T>(g: Generator<void, T>): T => {
  let s = g.next();
  while (!s.done) s = g.next();
  return s.value;
};
function look(texts: string[], ask: Partial<HoleAsk> = {}, user: Record<number, HoleKind> = {}, dialect = 'fanuc'): HoleReport {
  const list = texts.map((t) => {
    const nc = read(t, dialect);
    const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
    return { nc, tools: holeTools(nc, rows, (r) => user[r.number]) };
  });
  return end(holesOf(list, { same: 0.02, spare: 0, limit: null, bottom: null, ...ask }));
}
/** 「코드 T공구/T견준 공구 -빠진 공구 값 @자리」 */
const says = (r: HoleReport): string[] =>
  r.findings.map((f) => [f.code, `T${f.tool}${f.mate < 0 ? '' : `/T${f.mate}`}`, ...(f.gone.length ? [`-${f.gone.map((g) => `T${g.tool}`).join('')}`] : []), ...f.values.map((v) => String(Number(v.toFixed(3)) + 0)), ...(f.open ? ['?'] : []), `@${f.sites.map((k) => r.sites[k]!.u).join(' ')}`].join(' '));

const NOTE: Record<number, string> = { 1: '(T1 D3. CENTER DRILL)', 2: '(T2 D6.8 TAP DRILL)', 3: '(T3 M8 TAP)', 4: '(T4 D14. COUNTERBORE)', 5: '(T5 D7.8 DRILL)', 6: '(T6 D8. REAMER)', 7: '(T7 D12. END MILL)', 8: '(T8 D10. DRILL)' };
type Op = [tool: number, cycle: number, z: number, at: number[], r?: number];
const prog = (...ops: Op[]): string =>
  `G21 G90 G17\n${[...new Set(ops.map((o) => o[0]))].map((t) => NOTE[t]).join('\n')}\n${ops.map(([t, c, z, at, r = 2]) => `T${t} M6\nG0 G54 X${at[0]} Y0 S900 M3\nG43 H${t} Z50.\nG98 G${c} X${at[0]} Y0 Z${z} R${r}${c === 83 ? ' Q3.' : ''} F${c === 84 ? 1125 : 100}\n${at.slice(1).map((x) => `X${x}\n`).join('')}G80\nG0 Z50.\nM5\n`).join('')}M30\n`;
const P = [10, 30, 50, 70, 90, 110];
const no = (x: number): number[] => P.filter((v) => v !== x);
const ALL = `@${P.join(' ')}`;

describe('구멍 공정을 잘못하는 일', () => {
  it('빠진 공정 · 뒤바뀐 차례 · 얕은 드릴 · 두 번 든 것 · 어긋난 자리를 그 자리와 함께 말한다', () => {
    // ø6.8 118°의 원뿔은 3.4 ÷ tan 59° = 2.043이다
    const wrong = ([
      ['맞는 것', prog([1, 81, -2, P], [2, 83, -25, P], [3, 84, -18, P]), []],
      ['드릴을 한 자리만 빼먹음', prog([1, 81, -2, P], [2, 83, -25, no(50)], [3, 84, -18, P]), ['nodrill T3 @50', 'missing T1 -T2 @50']],
      ['센터를 한 자리만', prog([1, 81, -2, no(10)], [2, 83, -25, P], [3, 84, -18, P]), ['missing T2 -T1 @10']],
      ['탭을 드릴보다 먼저', prog([1, 81, -2, P], [3, 84, -18, P], [2, 83, -25, P]), [`order T3/T2 ${ALL}`]],
      ['막힌 구멍에 드릴과 탭이 같은 깊이', prog([2, 83, -20, P], [3, 84, -20, P]), [`shallow T3/T2 -20 -17.957 2.043 ? ${ALL}`]],
      ['한 자리만 얕게 뚫음', prog([2, 83, -25, no(90)], [2, 83, -20, [90]], [3, 84, -18, P]), ['shallow T3/T2 -18 -17.957 0.043 ? @90', 'uneven T2 -20 -25 @90']],
      ['리머와 지름이 같은 드릴', prog([5, 83, -25, P], [6, 85, -18, P]).replace('D7.8', 'D8.'), [`narrow T6/T5 8 8 ${ALL}`]],
      ['첫 자리를 두 번', prog([1, 81, -2, P], [2, 83, -25, [10, ...P]], [3, 84, -18, P]), ['twice T2 @10']],
      ['G80을 빼먹어 다음 자리에서 한 번 더', prog([1, 81, -2, P], [2, 83, -25, [...P, 200]], [3, 84, -18, P]), ['missing T2 -T1T3 @200']],
      ['탭이 0.5 어긋남', prog([1, 81, -2, P], [2, 83, -25, P], [3, 84, -18, [...no(50), 50.5]]), ['offset T3 0.5 @50']],
      ['탭의 자리를 크게 잘못 적음', prog([1, 81, -2, P], [2, 83, -25, P], [3, 84, -18, [...no(50), 55]]), ['nodrill T3 @55', 'missing T1 -T3 @50', 'missing T3 -T1T2 @55']],
      ['한 자리만 다른 드릴로', prog([1, 81, -2, P], [2, 83, -25, no(90)], [5, 83, -25, [90]], [3, 84, -18, P]), ['other T5/T2 @90']],
      ['한 자리만 차례가 다름', prog([4, 82, -6, no(70)], [2, 83, -25, P], [4, 82, -6, [70]]), ['swapped T2 @70']],
    ] as [string, string, string[]][]).flatMap(([what, text, want]) => {
      const got = says(look([text]));
      return got.join('|') === want.join('|') ? [] : [`${what}: ${got.join(' | ')}`];
    });
    expect(wrong).toEqual([]);
  });

  it('소재의 아랫면을 넣으면 통하는 구멍의 탭은 말하지 않고, 끝만 나간 드릴을 말한다. 한계를 넣으면 탭 드릴의 지름을 견준다', () => {
    const text = prog([2, 83, -20, P], [3, 84, -20, P]);
    expect(says(look([text], { bottom: -15 }))).toEqual([]);
    expect(says(look([prog([2, 83, -16, P])], { bottom: -15 }))).toEqual([`cone T2 -13.957 1.043 ${ALL}`]);
    // M8의 거친 나사는 8 − 1.25 = 6.75
    // 이름에 피치가 없어도 M8 × 1을 내는 이송(S900에 F900)이면 가는 나사다. F100은 틀린 이송이라 이름을 따른다
    expect([900, 100].map((f) => says(look([text.replace(/F1125/g, `F${f}`)], { bottom: -15, limit: 0 }))[0])).toEqual([`size T3/T2 6.8 7 -0.2 ${ALL}`, `size T3/T2 6.8 6.75 0.05 ${ALL}`]);
    expect([0.1, 0.04].map((limit) => says(look([text], { bottom: -15, limit })))).toEqual([[], [`size T3/T2 6.8 6.75 0.05 ${ALL}`]]);
  });

  it('나눠 돌리는 두 파일은 이어서 본다. 좌표계가 다르면 다른 자리이고, 원점을 G10으로 정했으면 실제 자리로 본다', () => {
    const [drill, tap] = [prog([2, 83, -25, no(10)]), prog([3, 84, -18, P]).replace('G54', 'G55')];
    expect(says(look([tap]))).toEqual([`nodrill T3 ${ALL}`]);
    expect(says(look([drill, tap]))).toEqual(['nodrill T3 @10', 'missing T3 -T2 @10']);
    const two = (g10: string): string => `G21 G90\n${g10}${NOTE[2]}\nT2 M6\nG0 G54 X30. Y0 S900 M3\nG43 H2 Z50.\nG81 X30. Z-9. R2. F90\nX50.\nG80\nG0 G55 X10.\nG81 X10. Z-9. R2.\nX90.\nG80\nM30\n`;
    expect([two(''), two('G10 L2 P1 X100. Y0 Z0\nG10 L2 P2 X120. Y0 Z0\n')].map((t) => [look([t]).sites.length, ...says(look([t]))])).toEqual([[4], [3, 'twice T2 @30']]);
  });
});

it('일부러 그러는 일은 말하지 않는다', () => {
  const high = (t: number, c: number, z: number): Op[] => [[t, c, z, P], [t, c, z - 10, [210, 230], -8]];
  const wrong = ([
    ['스폿 없이 뚫는 드릴', prog([2, 83, -25, P])],
    ['카운터보어를 드릴보다 먼저', prog([4, 82, -6, P], [2, 83, -25, P])],
    ['큰 드릴로 얕게, 작은 드릴로 더 깊이', prog([8, 83, -10, P], [2, 83, -25, P])],
    ['같은 드릴로 얕게 잡고 더 깊이', prog([2, 81, -5, P], [2, 83, -25, P])],
    ['탭 뒤에 드릴로 칩 털기', prog([2, 83, -25, P], [3, 84, -18, P], [2, 81, -25, P])],
    ['높이가 다른 면의 같은 구멍', prog(...high(1, 81, -2), ...high(2, 83, -25), ...high(3, 84, -18))],
    ['깊이가 다른 구멍이 반반', prog([2, 83, -25, [10, 30, 50]], [2, 83, -10, [70, 90, 110]])],
    ['줄지어 겹쳐 뚫기', prog([2, 83, -25, [10, 12, 14, 16]])],
  ] as [string, string][]).flatMap(([what, text]) => says(look([text])).map((x) => `${what}: ${x}`));
  expect(wrong).toEqual([]);
  // 큰 자리 안의 치우친 작은 구멍은 다른 자리다
  const r = look([prog([4, 82, -6, [10]], [2, 83, -25, [15]])]);
  expect([r.sites.length, ...says(r)]).toEqual([2]);
});

it('G1로 쪼아 뚫은 것과 안쪽을 도는 원호도 구멍이다. 바깥을 도는 원호는 아니다. 갈래를 고르면 그대로 따른다', () => {
  const mill = (first: number, around: string): string => `G21 G90\n${NOTE[7]}\n(T3 M30 TAP)\nT7 M6\nG0 G54 X${first} Y0 S900 M3\nG43 H7 Z2.\nG1 Z-20. F90\n${around}\nG0 Z50.\nT3 M6\nG0 X10. Y0 S100 M3\nG43 H3 Z50.\nG84 X10. Y0 Z-18. R5. F350\nG80\nM30\n`;
  const inside = look([mill(10, 'X17.2\nG3 I-7.2\nG1 X10.')]);
  // 653차: 셋째 자리로 반올림한 끝점은 두 반지름이 0.0006 어긋난다(4와 2.828 × √2). 그래도 온 바퀴다
  const rough = look([mill(10, 'X14.\nG3 X7.172 Y2.828 I-4. J0.\nG3 X14. Y0. I2.828 J-2.828\nG1 X10.')]);
  expect(rough.sites.flatMap((s) => (s.u === 10 ? s.steps.map((q) => [q.kind, q.dia]) : []))).toContainEqual(['circle', 20]);
  // 중심의 길 7.2에 공구 반지름 6: ø26.4
  expect([...says(inside), ...inside.sites[0]!.steps.map((s) => `${s.kind} ${Number(s.dia.toFixed(3))} ${s.tip}`)]).toEqual(['circle 26.4 -20', 'tap 30 -18']);
  expect(says(look([mill(40, 'X30.\nG2 I-20.\nG1 X40.')]))).toEqual(['nodrill T3 @10']);
  const peck = `G21 G90\n${NOTE[2]}\nT2 M6\nG0 G54 X10. Y0 S900 M3\nG43 H2 Z50.\nZ2.\nG1 Z-10. F90\nG0 Z2.\nZ-9.\nG1 Z-15.\nG0 Z50.\nX30.\nZ2.\nG1 Z-9.\nG0 Z2.\nG1 Z-9.\nG0 Z50.\nM30\n`;
  expect(look([peck]).sites.map((s) => [s.u, s.steps[0]!.tip, s.steps[0]!.dives.length])).toEqual([[10, -15, 1], [30, -9, 2]]);
  const bare = prog([1, 81, -2, P], [3, 84, -18, P]).replace(/\(T.*\)\n/g, '');
  expect([says(look([bare])), says(look([bare], {}, { 1: 'center' }))]).toEqual([[`shallow T3/T1 -18 -2 16 ? ${ALL}`], [`nodrill T3 ${ALL}`]]);
});

it('나사의 바깥지름과 피치를 이름에서 읽는다', () => {
  const mm = (s: string): string => {
    const { dia, pitch, from } = threadOf(s);
    return `${Number(dia.toFixed(3))} ${Number(pitch.toFixed(3))} ${from}`;
  };
  expect(['M8 TAP', 'TAP M10X1.25', 'M6x1 GEWINDEBOHRER', '1/4-20 TAP', '#10-32 TAP', '1-1/8-7 UNC TAP', 'T5 M6 TAP', 'SPIRAL TAP'].map(mm)).toEqual(['8 1.25 coarse', '10 1.25 name', '6 1 name', '6.35 1.27 name', '4.826 0.794 name', '28.575 3.629 name', '0 0 null', '0 0 null']);
  // 656차: 관용 나사의 1/4은 관의 호칭이다. 전에는 6.35로 읽었다
  expect(['THREAD MILL NPT1/4-18', '1/4-18 NPT TAP', 'PT1/4-19 TAP'].map(mm)).toEqual(['0 1.411 name', '0 1.411 name', '0 1.337 name']);
});

it('앞에 Z를 적지 않은 프로그램도 첫 구멍부터 뚫는다', () => {
  // 전에는 첫 자리에서 내려가는 이동까지 「처음 다가가는 급속」으로 빠졌다
  const holes = (t: string, d: string): number[] => Array.from(read(t, d).holes!.bottom).filter((_, i) => i % 3 === 0);
  expect(holes('G21 G90\nT1 M6\nS900 M3\nG81 X5. Y7. Z-10. R2. F100\nX30.\nG80\nM30\n', 'fanuc')).toEqual([5, 30]);
  expect(holes('BEGIN PGM A MM\nTOOL CALL 1 Z S900\nCYCL DEF 200 DRILLING ~\nQ200=+2 ~\nQ201=-10 ~\nQ206=+100 ~\nQ202=+10 ~\nQ210=+0 ~\nQ203=+0 ~\nQ204=+50 ~\nQ211=+0\nL X5 Y7 R0 FMAX M99\nL X30 R0 FMAX M99\nEND PGM A MM\n', 'heidenhain')).toEqual([5, 30]);
});
