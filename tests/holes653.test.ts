/**
 * 653차: 도면의 구멍을 종류마다 한 묶음으로 — 글의 뜻(src/callout.ts), 동그라미를 묶고 글을 잇기(src/hole-sets.ts), 차례와 깊이(src/craft-holes.ts), 지은 글을 구멍마다 다시 재기(src/craft-holes-check.ts). 답은 손셈이다.
 * 표에서 지은 무작위 판의 DXF를 읽혀, 지은 글을 따로 짠 작은 해석기로 구멍마다 견준 것은 README 653차 문단에 있다. 화면은 tests/app/craft653.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { readCallout } from '../src/callout';
import { makeCraft, type CraftJob } from '../src/craft';
import { checkCraft } from '../src/craft-check';
import { planHoles, type HoleJob, type HoleSpec } from '../src/craft-holes';
import { seeHoles } from '../src/craft-holes-check';
import { tapFault, writeCraft, type CraftDialect, type CraftHead } from '../src/craft-write';
import { readDxf, runsOf } from '../src/dxf';
import { holeSets } from '../src/hole-sets';
import { outlinesOf } from '../src/outline';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number | null): number | null => (v === null ? null : Math.round(v * 1e3) / 1e3 + 0);

describe('구멍에 붙은 글의 뜻', () => {
  const say = (t: string): string => {
    const c = readCallout(t);
    if (!c) return '—';
    const d = (v: number | null): string => (v === null ? '' : ` 깊이 ${r3(v)}`);
    return [c.count && `${c.count}개`, c.dia !== null && `⌀${r3(c.dia)}${d(c.depth)}`, c.thru && '관통', c.thread && `나사 ${c.thread.name} ${r3(c.thread.pitch) ?? '?'}${d(c.thread.depth)}${c.thread.thru ? ' 관통' : ''}`, c.bore && `자리 ${r3(c.bore.dia) ?? '?'}${d(c.bore.depth)}`, c.sink && `접시 ${r3(c.sink.dia) ?? '?'}/${c.sink.angle ?? '?'}`, c.ream && `리머 ${r3(c.ream.dia)}${d(c.ream.depth)}`, c.side, ...c.stop, c.twice && '둘', c.odd.length && `모름 ${c.odd.join(' ')}`].filter(Boolean).join(', ');
  };
  it('관통 · 깊이 · 자리파기를 여러 나라의 낱말과 기호로 읽는다. 자리파기의 지름은 낱말의 뒤에 있든 앞에 있든 같다', () => {
    expect(['4-⌀9 THRU', 'Ø9 관통', '⌀12 DP 5', '⌀12 5 DEEP', "⌀9 THRU C'BORE ⌀15 DP 9", "⌀9 THRU, ⌀15 C'BORE DP 9", '⌀9 THRU\n⌴⌀15↧9', '4-9キリ 14座ぐり深さ8.6', '⌀9 キリ', '⌀.402 THROUGH C.B ⌀.823 DP.27', '3 HOLES ⌀7 THRU', '⌀.375 [9.53] THRU', '⌀12 +0.1/-0 THRU', '⌀17/64 THRU'].map(say)).toEqual(['4개, ⌀9, 관통', '⌀9, 관통', '⌀12 깊이 5', '⌀12 깊이 5', '⌀9, 관통, 자리 15 깊이 9', '⌀9, 관통, 자리 15 깊이 9', '⌀9, 관통, 자리 15 깊이 9', '4개, ⌀9, 자리 14 깊이 8.6', '⌀9', '⌀0.402, 관통, 자리 0.823 깊이 0.27', '3개, ⌀7, 관통', '⌀0.375, 관통', '⌀12, 관통', '⌀0.266, 관통']);
  });
  it('나사의 크기를 개수나 피치로 잘못 읽지 않는다: 1/4-20의 1, 10-32의 10, M8X20의 20', () => {
    expect(['2-M8X1.25 DP 15', 'M8', 'M8x1-6H THRU', 'M8X20', '1/4-20 UNC-2B', '4-1/4-20 UNC THRU', '1-1/4-7 UNC', '10-32 UNF DP .5', '#10-24', '6-⌀6.8 DP 20\nM8 DP 15', '⌀6.8 THRU, M8 DP 15', 'TAP 4-M8 DP16'].map(say)).toEqual(['2개, 나사 M8X1.25 1.25 깊이 15', '나사 M8 ?', '나사 M8X1 1 관통', '나사 M8 ?, 모름 20', '나사 1/4-20 UNC 0.05', '4개, 나사 1/4-20 UNC 0.05 관통', '나사 1-1/4-7 UNC 0.143', '나사 #10-32 UNF 0.031 깊이 0.5', '나사 #10-24 0.042', '6개, ⌀6.8 깊이 20, 나사 M8 ? 깊이 15', '⌀6.8, 관통, 나사 M8 ? 깊이 15', '4개, 나사 M8 ? 깊이 16']);
  });
  it('짓지 않는 것과 볼트 원과 뒷면을 가르고, 구멍의 글이 아니면 모른다고 한다', () => {
    expect(['PT1/4', '1/4-18 NPT', 'M8 DP 10 LH', '⌀10H7 THRU', '⌀5.5 THRU ⌵⌀11 X 90°', 'M10X1.5 HELICOIL', '8-⌀6 EQ SP ON ⌀60 PCD', '⌀9 THRU 뒷면 ⌀15 자리파기 깊이 9', '⌀9 THRU ⌀12 DP 5', 'SCALE 1:2', '모든 모서리 C1', 'R5', 'x'.repeat(500)].map(say)).toEqual(['pipe', 'pipe', '나사 M8 ? 깊이 10, left', '관통, 리머 10', '⌀5.5, 관통, 접시 11/90', '나사 M10X1.5 1.5, insert', '8개, ⌀6', '⌀9, 관통, 자리 15 깊이 9, far', '⌀9 깊이 5, 관통, 둘', '—', '—', '—', '—']);
  });
});

describe('654차: 리머와 접시와 아랫면', () => {
  const of = (t: string): unknown => ((c) => c && [c.count, r3(c.dia), r3(c.depth), c.thru, c.ream && [c.ream.dia, c.ream.depth], c.sink && [c.sink.dia, c.sink.angle], c.side, c.stop.join(), c.twice, c.odd.join(' ')])(readCallout(t));
  it('리머의 지름과 그 앞 드릴의 지름을 가른다. 어느 것이 리머인지 모르면 모른다고 한다. 접시의 각은 접시에 붙은 것만 읽는다', () => {
    expect(['2-⌀9.8 DRILL 25 DEEP, ⌀10H7 DP 20', '⌀10 REAM THRU', '10 REAM DP 15', 'REAM ⌀10H7', '⌀9.8 THRU REAM TO SUIT', '⌀10 REAM ⌀9.8 DRILL', '4-⌀9 THRU ⌀18 X 90° CSK', 'CSK 82° ⌀.5', '⌀9 THRU C1 X 45°'].map(of)).toEqual([
      [2, 9.8, 25, false, [10, 20], null, null, '', false, ''],
      [null, null, null, true, [10, null], null, null, '', false, ''],
      [null, null, null, false, [10, 15], null, null, '', false, ''],
      [null, null, null, false, [10, null], null, null, '', false, ''],
      [null, 9.8, null, true, null, null, null, 'ream', false, 'TO SUIT'],
      // 차례가 거꾸로면 굵은 것이 드릴로 읽힌다: 둘 적혔다고 하고 권하지 않는다
      [null, 10, null, false, [9.8, null], null, null, '', true, ''],
      [4, 9, null, true, null, [18, 90], null, '', false, ''],
      null,
      [null, 9, null, true, null, null, null, '', false, ''],
    ]);
  });
  it('아랫면에서 파라는 글을 여러 나라의 말로 읽는다. 윗면이라는 말은 읽지 못한 낱말이 아니다', () => {
    const side = (t: string): unknown => ((c) => [c?.side ?? null, c?.odd.join(' ')])(readCallout(`⌀10 DP 8 ${t}`));
    expect(['FROM BOTTOM', 'FROM THE BACK', 'BOTTOM SIDE', 'UNDERSIDE', '바닥에서', '뒷면에서', '아랫면', '裏から', '背面', 'VON UNTEN', 'RÜCKSEITE', 'BOTH SIDES'].map(side)).toEqual([...Array.from({ length: 11 }, () => ['far', '']), ['both', '']]);
    expect(['FROM TOP', 'NEAR SIDE', '윗면에서', '表面', 'VON OBEN'].map(side)).toEqual(Array.from({ length: 5 }, () => [null, '']));
    expect(of('6xFROM BACK ⌀8 DP 4')).toEqual([6, 8, 4, false, null, null, 'far', '', false, '']);
  });
});

type Pair = (string | number)[];
const ring = (x: number, y: number, d: number, type = ''): Pair => [0, 'CIRCLE', 8, 'CUT', ...(type ? [6, type] : []), 10, x, 20, y, 40, d / 2];
/** 나사의 바깥지름: 3/4 원호 */
const arc = (x: number, y: number, d: number): Pair => [0, 'ARC', 8, 'CUT', 10, x, 20, y, 40, d / 2, 50, 10, 51, 280];
const note = (x: number, y: number, t: string): Pair => [0, 'TEXT', 8, 'DIM', 10, x, 20, y, 40, 3, 1, t];
const line = (x: number, y: number, u: number, v: number): Pair => [0, 'LINE', 8, 'DIM', 10, x, 20, y, 11, u, 21, v];
const leader = (...p: number[]): Pair => [0, 'LEADER', 8, 'DIM', 76, p.length / 2, ...p.flatMap((v, k) => [k % 2 ? 20 : 10, v])];
const plate: Pair = [0, 'LWPOLYLINE', 8, 'CUT', 90, 4, 70, 1, 10, 0, 20, 0, 10, 200, 20, 0, 10, 200, 20, 120, 10, 0, 20, 120];
const sets = (ents: Pair, scale = 1, mm = 1): string[] => {
  const d = run(readDxf([0, 'SECTION', 2, 'ENTITIES', ...plate, ...ents, 0, 'ENDSEC', 0, 'EOF'].join('\n')));
  if (!d.ok) throw new Error(d.fault);
  const known = new Set(d.drawing.layers.map((l) => l.name));
  const runs = run(runsOf(d.drawing, known, scale, 0.005 / mm));
  return run(holeSets({ lines: run(outlinesOf(runs, 0.01 / mm)), runs, drawing: d.drawing, scale, mm, off: new Set(), known })).sets.map((s) =>
    [`${s.spots.length}곳`, `${s.kind} ${s.end}`, `⌀${r3(s.dia)}/${r3(s.depth)}`, s.ream && `리머 ${r3(s.ream.dia)}/${r3(s.ream.depth)}`, s.sink && `접시 ${r3(s.sink.dia)}/${s.sink.angle}`, s.rear && `뒤 ${s.rear.made ? '자리만' : s.rear.kind} ⌀${r3(s.rear.dia)}/${r3(s.rear.depth)}${s.rear.bore ? ` ${r3(s.rear.bore.dia)}/${r3(s.rear.bore.depth)}` : ''}`, s.thread && `${s.thread.name}/${r3(s.thread.pitch)}/${r3(s.thread.depth)}`, s.bore && `자리 ${r3(s.bore.dia)}/${r3(s.bore.depth)}${s.bore.far ? ' 뒤' : ''}`, s.by, ...s.why.map((w) => (w.text === 'stop' ? w.stop : `${w.text}${w.at.length ? ` ${w.at.map(r3).join(' ')}` : ''}`))].filter(Boolean).join(' | '),
  );
};
describe('도면의 동그라미를 묶고 글을 잇는다', () => {
  it('가운데가 같은 원은 한 구멍이고, 두 줄로 나눠 적은 글과 지시선을 잇는다. 나사는 3/4 원호를 바깥지름으로 본다', () => {
    expect(sets([...[20, 60].flatMap((x) => [...ring(x, 20, 15), ...ring(x, 20, 9)]), ...ring(100, 20, 6.8), ...arc(100, 20, 8), ...note(210, 60, '2-%%c9 THRU'), ...note(210, 55, "C'BORE %%c15 DP 9"), ...leader(66, 24.5, 200, 61.5, 208, 61.5), ...note(210, 30, 'M8X1.25 DP 15'), ...line(208, 31.5, 104, 20)])).toEqual(['2곳 | drill thru | ⌀9/null | 자리 15/9 | lead', '1곳 | tap blind | ⌀null/null | M8X1.25/1.25/15 | lead']);
  });
  it('지름이 같은데 글이 다르면 가리킨 것만 나누고, 나머지는 모른다고 한다. 지시선의 끝이 원호의 끝에 닿아도 나사를 놓치지 않는다', () => {
    expect(sets([...[20, 60, 100].flatMap((x) => ring(x, 20, 6.8)), ...note(210, 60, 'M8 DP 15'), ...line(208, 61.5, 23.4, 20), ...note(210, 40, '%%c6.8 THRU'), ...line(208, 41.5, 63.4, 20)])).toEqual(['1곳 | tap blind | ⌀null/null | M8/null/15 | lead', '1곳 | drill thru | ⌀6.8/null | lead', '1곳 | null null | ⌀6.8/null | lead | mixed']);
    const [c, s] = [Math.cos(Math.PI / 18), Math.sin(Math.PI / 18)];
    expect(sets([...ring(100, 20, 6.8), ...arc(100, 20, 8), ...note(210, 30, 'M8X1.25 THRU'), ...line(208, 31.5, 100 + 4 * c, 20 + 4 * s)])).toEqual(['1곳 | tap thru | ⌀null/null | M8X1.25/1.25/null | lead']);
  });
  it('지시선이 없으면 크기가 꼭 하나의 묶음에만 맞을 때만 잇고, 개수가 다르면 말한다. 부품표의 볼트 글은 잇지 않는다', () => {
    const many = [20, 60, 100].flatMap((x) => ring(x, 20, 9));
    expect([sets([...many, ...ring(20, 80, 12), ...note(210, 60, '3-%%c9 THRU'), ...note(210, 20, '%%c12 DP 10')]), sets([...many, ...note(210, 60, '4-%%c9 THRU')]), sets([...many, ...note(210, 60, 'BOLT M8X25 4EA')]), sets([...many, ...note(210, 60, '%%c12 THRU'), ...line(208, 61.5, 104.5, 20)])]).toEqual([
      ['1곳 | drill blind | ⌀12/10 | size', '3곳 | drill thru | ⌀9/null | size'],
      ['3곳 | drill thru | ⌀9/null | size | count 4 3'],
      ['3곳 | null null | ⌀9/null | none'],
      ['3곳 | null null | ⌀null/null | lead | spread 3 | differs 12'],
    ]);
  });
  it('숨은선의 자리파기는 뒷면의 것이고, 볼트 원과 중심선의 원은 구멍이 아니다. 관용 나사에는 종류를 권하지 않는다', () => {
    const six = [0, 60, 120, 180, 240, 300].map((a) => (a * Math.PI) / 180).flatMap((a) => ring(100 + 30 * Math.cos(a), 60 + 30 * Math.sin(a), 6));
    expect([sets([...ring(20, 20, 9), ...ring(20, 20, 15, 'HIDDEN'), ...note(210, 60, "%%c9 THRU C'BORE %%c15 DP 9")]), sets([...six, ...ring(100, 60, 60), ...ring(100, 60, 20), ...ring(100, 60, 40, 'CENTER'), ...note(210, 60, '6-%%c6 EQ SP ON %%c60 PCD')]), sets([...ring(20, 20, 9), ...ring(20, 20, 17), ...note(210, 60, '%%c9 THRU CSK %%c17 X 90%%d')]), sets([...ring(20, 20, 11.5), ...note(210, 60, 'PT1/4'), ...line(208, 61.5, 25.75, 20)])]).toEqual([['1곳 | drill thru | ⌀9/null | 뒤 자리만 ⌀9/null 15/9 | 자리 15/9 뒤 | size | far'], ['1곳 | null null | ⌀20/null | none', '6곳 | drill null | ⌀6/null | size'], ['1곳 | drill thru | ⌀9/null | 접시 17/90 | size'], ['1곳 | null null | ⌀null/null | Rc1/4/null/null | lead | pipe']]);
  });
  it('654차: 아랫면에서 판다는 막힌 구멍은 윗면에 권하지 않고 뒷면에서 할 것으로 준다. 양면의 자리는 두 쪽에 함께, 리머는 앞 드릴의 지름과 따로', () => {
    expect([sets([...ring(20, 20, 10), ...note(210, 60, '%%c10 DP 8 FROM BOTTOM')]), sets([...ring(20, 20, 9), ...ring(20, 20, 15), ...note(210, 60, "%%c9 THRU C'BORE %%c15 DP 4 BOTH SIDES")]), sets([...ring(20, 20, 10), ...note(210, 60, '%%c9.8 DP 24'), ...note(210, 55, '%%c10H7 DP 20')]), sets([...ring(20, 20, 8, 'HIDDEN'), ...note(210, 60, '%%c8 DP 6')])]).toEqual([
      ['1곳 | null null | ⌀null/null | 뒤 drill ⌀10/8 | size | far'],
      ['1곳 | drill thru | ⌀9/null | 뒤 자리만 ⌀9/null 15/4 | 자리 15/4 | size | both'],
      ['1곳 | ream blind | ⌀9.8/24 | 리머 10/20 | size'],
      ['1곳 | null null | ⌀null/null | 뒤 drill ⌀8/6 | size | far'],
    ]);
  });
  it('여러 줄 글의 기호 글꼴(⌴ ↧), 지름 치수, 딸린 지시선을 읽는다. 인치 도면의 M8은 8 mm다', () => {
    const mtext = [0, 'MTEXT', 8, 'DIM', 10, 30, 20, 60, 40, 3, 71, 1, 1, '{\\Fgdt;n}9 THRU\\P{\\Fgdt;v}%%c15{\\Fgdt;x}9'];
    const dim = [0, 'DIMENSION', 8, 'DIM', 70, 35, 1, '2-<> THRU', 42, 9, 10, 15.5, 20, 20, 15, 24.5, 25, 20, 11, 40, 21, 30];
    const multi = [0, 'MULTILEADER', 8, 'DIM', 300, 'CONTEXT_DATA{', 40, 1, 10, 50, 20, 60, 41, 3, 304, 'M8 DP 15', 12, 50, 22, 60, 13, 1, 23, 0, 302, 'LEADER{', 10, 48, 20, 58, 304, 'LEADER_LINE{', 10, 23.4, 20, 20, 305, '}', 303, '}', 301, '}'];
    expect([sets([...ring(20, 20, 9), ...ring(20, 20, 15), ...mtext]), sets([...ring(20, 20, 9), ...ring(60, 20, 9), ...dim]), sets([...ring(20, 20, 6.8), ...multi]), sets([...ring(1, 1, 0.2677), ...[0, 'TEXT', 8, 'DIM', 10, 3, 20, 3, 40, 0.1, 1, 'M8 DP .5']], 1, 25.4)]).toEqual([['1곳 | drill thru | ⌀9/null | 자리 15/9 | size'], ['2곳 | drill thru | ⌀9/null | dim'], ['1곳 | tap blind | ⌀null/null | M8/null/15 | lead'], ['1곳 | tap blind | ⌀null/null | M8/null/0.5 | size']]);
  });
});

/** 두께 20의 판에 셋: 자리파기가 있는 ⌀9 관통 둘, 깊이 10의 M8 둘, 관통 M8 하나 */
const job = (k = 1, over: Partial<HoleJob> = {}, patch: Partial<HoleSpec>[] = []): HoleJob => {
  const all: HoleSpec[] = [
    { spots: [[10 / k, 10 / k], [30 / k, 10 / k]], kind: 'drill', end: 'thru', dia: 9 / k, depth: null, thread: null, bore: { dia: 15 / k, depth: 9 / k }, mark: 3 / k },
    { spots: [[50 / k, 10 / k], [70 / k, 10 / k]], kind: 'tap', end: 'blind', dia: 6.8 / k, depth: null, thread: { dia: 8 / k, pitch: 1.25 / k, depth: 10 / k }, bore: null, mark: 9 / k },
    { spots: [[90 / k, 10 / k]], kind: 'tap', end: 'thru', dia: 6.8 / k, depth: null, thread: { dia: 8 / k, pitch: 1.25 / k, depth: null }, bore: null, mark: 9 / k },
  ];
  const bit = (call: string, dia: number, spin: number) => ({ call, h: null, dia: dia / k, spin, plunge: 100 / k });
  return { top: 0, bottom: -20 / k, over: 1 / k, spare: 1 / k, under: 10 / k, mm: k, sets: all.map((s, i) => ({ ...s, ...patch[i] })), tools: { center: { ...bit('1', 10, 2000), cone: { point: 90, tip: 0 } }, drills: [{ ...bit('2', 9, 1000), point: 118, q: null }, { ...bit('3', 6.8, 1200), point: 118, q: 5 / k }], mills: [{ ...bit('4', 15, 800), bore: 15 / k, feed: 0, side: 0, down: 0, angle: 0 }], taps: [{ call: '5', h: null, dia: 8 / k, spin: 500, pitch: 1.25 / k, lead: 3, name: 'M8X1.25' }] }, ...over };
};
const plan = (j: HoleJob): Extract<ReturnType<typeof planHoles>, { ok: true }> => ((p) => {
  if (!p.ok) throw new Error(JSON.stringify(p.whys));
  return p;
})(planHoles(j));
const whys = (j: HoleJob): unknown => ((p) => (p.ok ? 'ok' : p.whys.map((w) => [w.set, w.text, ...w.at.map(r3)])))(planHoles(j));
const TAN = Math.tan((59 * Math.PI) / 180);
const build = (dialect: CraftDialect, j: HoleJob, edit: (t: string) => string = (t) => t) => {
  const { ops } = plan(j);
  const k = j.mm;
  const spec: CraftJob = { stock: { x: 120 / k, y: 60 / k, top: 0, bottom: j.bottom }, origin: 'corner', safe: 50 / k, gap: 2 / k, clear: 5 / k, mm: k, parts: ops.map((o) => o.part) };
  const cuts = run(makeCraft(spec));
  if (!cuts.ok) throw new Error(JSON.stringify(cuts.whys));
  const head: CraftHead = { dialect, inch: k > 1, wcs: 'G54', cool: false, rigid: 'm29' };
  const made = writeCraft(spec, cuts.cuts, head);
  const nc = parseForView(dialect === 'heidenhain' ? 'a.h' : dialect === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(edit(made.text)), dialect === 'heidenhain' ? undefined : { dialect, lathe: false }).nc as never;
  return { text: made.text, craft: run(checkCraft(spec, cuts.cuts, made, head, nc)), seen: run(seeHoles(j, ops, made.blocks.map((b) => [b.from, b.to] as const), spec.safe, nc)) };
};
describe('차례와 깊이', () => {
  it('공구마다 한 번에 돌며 센터 · 드릴 · 카운터보어 · 탭의 차례를 지킨다. 깊이는 드릴의 뾰족한 몫과 탭의 앞 끝과 여유를 더한 것이다', () => {
    const { ops } = plan(job());
    // 센터 90도: 자국 3이면 1.5, 9면 4.5. 막힌 M8: 탭의 끝 10 + 3 × 1.25, 드릴의 온 지름은 1 더. 관통: 바닥을 1 지나고, 탭은 산 셋만큼 더
    expect(ops.map((o) => [o.role, o.part.tool.call, o.part.cycle, r3(o.part.floor), o.sets, o.part.draw!.spots.length])).toEqual([
      ['center', '1', 'spot', -1.5, [0], 2],
      ['center', '1', 'spot', -4.5, [1, 2], 3],
      ['drill', '3', 'peck', r3(-14.75 - 3.4 / TAN), [1], 2],
      ['drill', '3', 'peck', r3(-21 - 3.4 / TAN), [2], 1],
      ['drill', '2', 'drill', r3(-21 - 4.5 / TAN), [0], 2],
      ['bore', '4', 'flat', -9, [0], 2],
      ['tap', '5', 'tap', -13.75, [1], 2],
      ['tap', '5', 'tap', -24.75, [2], 1],
    ]);
    expect(plan(job()).ops.filter((o) => o.role === 'tap').map((o) => o.part.tool.plunge)).toEqual([625, 625]);
  });
  it('탭이 바닥을 치거나, 밑구멍이 너무 가늘거나 굵거나, 판을 뚫거나, 받침을 치면 짓지 않는다', () => {
    const second = (p: Partial<HoleSpec>): Partial<HoleSpec>[] => [{}, p];
    const t = { dia: 8, pitch: 1.25, depth: 10 };
    expect([
      whys(job(1, {}, second({ depth: 12 }))),
      whys(job(1, { tools: { ...job().tools, drills: [{ ...job().tools.drills[0]!, dia: 6.5 }, job().tools.drills[1]!, job().tools.drills[0]!] } }, second({ dia: 6.5 }))),
      whys(job(1, {}, [{}, { dia: 8 }])),
      whys(job(1, {}, second({ thread: { ...t, depth: 14 } }))),
      whys(job(1, { under: 4 })),
      whys(job(1, { under: null }, [{}, {}, { end: 'blind', thread: t }])),
      whys(job(1, {}, [{ bore: { dia: 15, depth: 21 } }])),
      whys(job(1, {}, [{ mark: 16 }])),
      whys(job(1, {}, [{}, { spots: [[36, 10]] }])),
    ]).toEqual([
      [[1, 'pilot-short', 12, 14.75]],
      [[1, 'pilot-thin', 6.5, r3(8 - 1.082532 * 1.25)]],
      [[1, 'pilot-big', 8, 8]],
      [[1, 'break', r3(-18.75 - 3.4 / TAN), -20]],
      [[2, 'rest', 4.75, 4]],
      [[0, 'under', r3(1 + 4.5 / TAN)]],
      [[0, 'bore-deep', 21, 20]],
      [[0, 'mark', 16, 0, 10], [0, 'mark-bore', 16, 15]],
      [[1, 'lap', 30, 10, 36, 10]],
    ]);
  });
  it('컨트롤러마다의 탭 사이클로 적고, 다시 읽으면 구멍마다의 차례와 깊이와 피치가 넣은 대로다', () => {
    const tap = (d: CraftDialect, k = 1): unknown => {
      const { text, craft, seen } = build(d, job(k));
      return [craft.ok && seen.ok && seen.sets.map((s) => [s.steps.map((q) => q.kind).join(), s.spare === null ? null : Math.round(s.spare * k * 100) / 100]), text.split('\r\n').filter((l) => /M29|G84|CYCLE84|G33|Q239|RIGID/.test(l)).map((l) => l.trim())];
    };
    const seen = [['center,drill,cbore', null], ['center,drill,tap', 1], ['center,drill,tap', null]];
    expect([tap('fanuc'), tap('siemens'), tap('linuxcnc'), tap('fanuc', 25.4)]).toEqual([
      [seen, ['M29 S500', 'G98 G84 X50. Y10. Z-13.75 R2. F625.', 'M29 S500', 'G98 G84 X90. Y10. Z-24.75 R2. F625.']],
      [seen, ['MCALL CYCLE84(50,0,2,-13.75,,,3,,1.25,0,500,500)', 'MCALL CYCLE84(50,0,2,-24.75,,,3,,1.25,0,500,500)']],
      [seen, ['G33.1 Z-13.75 K1.25', 'G33.1 Z-13.75 K1.25', 'G33.1 Z-24.75 K1.25']],
      [seen, ['M29 S500', 'G98 G84 X1.9685 Y0.3937 Z-0.5413 R0.0787 F24.6063', 'M29 S500', 'G98 G84 X3.5433 Y0.3937 Z-0.9744 R0.0787 F24.6063']],
    ]);
    const hei = build('heidenhain', job());
    expect([hei.craft.ok, hei.seen.ok, hei.text.includes('CYCL DEF 207 RIGID TAPPING NEW ~\r\n  Q200=+2 ;SET-UP CLEARANCE ~\r\n  Q201=-13.75 ;DEPTH ~\r\n  Q239=+1.25 ;PITCH ~\r\n  Q203=+0 ;SURFACE COORDINATE ~\r\n  Q204=+50 ;2ND SET-UP CLEARANCE')]).toEqual([true, true, true]);
  });
  it('이송이 주축과 맞물리지 않거나 설명서를 읽지 못한 컨트롤러, 피치를 적을 자리가 모자란 글에는 탭을 짓지 않는다', () => {
    const f = (dialect: CraftDialect, inch = false, pitch = 1.25, rigid: CraftHead['rigid'] = null): unknown => tapFault({ dialect, inch, rigid }, inch ? pitch / 25.4 : pitch, inch ? 20 / 25.4 : 20);
    expect([f('haas'), f('mach3'), f('grbl'), f('siemens', true), f('fanuc'), f('fanuc', false, 1.25, 'set'), f('linuxcnc', true), f('heidenhain'), f('heidenhain', true, 25.4 / 32), f('heidenhain', true, 25.4 / 20)]).toEqual(['unread', 'loose', 'none', 'inch', 'rigid', null, null, null, 'digits', null]);
  });
  it('글의 한 줄만 달라져도 구멍의 확인이 막는다: 탭이 깊음 · 이송이 피치와 다름 · 드릴이 빠짐 · 드릴이 얕음 · 낮게 건너감', () => {
    const f = (from: string, to: string): unknown => ((s) => (s.ok ? 'ok' : [s.fault, s.set]))(build('fanuc', job(), (t) => {
      expect(t).toContain(from);
      return t.replace(from, to);
    }).seen);
    expect([f('Z-13.75 R2.', 'Z-16. R2.'), f('Z-13.75 R2. F625.', 'Z-13.75 R2. F600.'), f('G98 G83 X90. Y10. Z-23.043 R2. Q5. F100.', ''), f('G98 G81 X10. Y10. Z-23.704', 'G98 G81 X10. Y10. Z-21.'), f('G98 G81 X10. Y10. Z-9.', 'G99 G81 X10. Y10. Z-9.')]).toEqual([['deep', 1], ['lead', 1], ['order', 2], ['deep', 0], ['hop', 0]]);
  });
  it('654차: 접시는 넣은 지름이 되는 깊이까지, 리머는 앞 끝만큼 더 내려가 이송으로 나온다. 사이클은 설명서에서 읽은 컨트롤러만 쓴다', () => {
    // 끝 지름 2의 90도: ⌀18까지 (18 − 2) ÷ 2 = 8. 리머: 깊이 12 + 앞 끝 0.5, 드릴의 온 지름은 1 더
    const bit = (call: string, dia: number) => ({ call, h: null, dia, spin: 300, plunge: 80 });
    const spec = (p: Partial<HoleSpec>[] = []): HoleJob => {
      const j = job();
      const sets: HoleSpec[] = [
        { spots: [[10, 10]], kind: 'drill', end: 'thru', dia: 9, depth: null, thread: null, bore: null, mark: null, sink: { dia: 18, angle: 90 } },
        { spots: [[50, 10]], kind: 'ream', end: 'blind', dia: 6.8, depth: null, thread: null, bore: null, mark: null, ream: { dia: 7, depth: 12 } },
      ];
      return { ...j, sets: sets.map((s, k) => ({ ...s, ...p[k] })), tools: { ...j.tools, sinks: [{ ...bit('6', 25), cone: { point: 90, tip: 2 } }], reams: [{ ...bit('7', 7), lead: 0.5, leave: 0.2 }] } };
    };
    expect(plan(spec()).ops.map((o) => [o.role, r3(o.part.floor)])).toEqual([['drill', r3(-13.5 - 3.4 / TAN)], ['drill', r3(-21 - 4.5 / TAN)], ['sink', -8], ['ream', -12.5]]);
    const ream = (d: CraftDialect): unknown => {
      const { text, craft, seen } = build(d, spec());
      const l = text.split('\r\n').map((t) => t.replace(/^\d+ /, '').trim());
      const from = l.findIndex((t) => t.includes('REAMER'));
      return [craft.ok && seen.ok && seen.sets.map((q) => [q.steps.map((v) => `${v.kind} ${r3(v.dia)}`).join(), q.spare === null ? null : Math.round(q.spare * 100) / 100]), l.slice(from).filter((t) => /G85|CYCLE85|CYCL DEF|Q208|^G1 /.test(t))];
    };
    const ok = [['drill 9,csink 18', null], ['drill 6.8,ream 7', 1]];
    expect([ream('linuxcnc'), ream('siemens'), ream('heidenhain'), ream('fanuc')]).toEqual([
      [ok, ['G98 G85 X50. Y10. Z-12.5 R2. F80.']],
      [ok, ['MCALL CYCLE85(50,0,2,-12.5,,,80,80)']],
      [ok, ['CYCL DEF 201 REAMING ~', 'Q208=+0 ;RETRACTION FEED RATE ~']],
      [ok, ['G1 Z-12.5 F80.', 'G1 Z2. F80.']],
    ]);
    // 나오는 이동을 급속으로 바꾸면 확인이 막는다
    expect(((q) => q.ok || q.fault)(build('fanuc', spec(), (t) => t.replace('G1 Z2. F80.', 'G0 Z2.')).seen)).toBe('lead');
    expect([whys(spec([{ sink: { dia: 18, angle: 82 } }])), whys(spec([{ sink: { dia: 8.5, angle: 90 } }])), whys(spec([{ bore: { dia: 15, depth: 5 } }])), whys(spec([{ mark: 9.5 }])), whys(spec([{}, { dia: 6.5 }])), whys(spec([{}, { depth: 13 }])), whys(spec([{}, { dia: 7 }]))]).toEqual([
      [[0, 'sink-angle', 82, 90]],
      [[0, 'sink-small', 8.5, 9]],
      [[0, 'sink-bore']],
      'ok',
      [[1, 'ream-leave', 6.5, 0.5, 0.2]],
      [[1, 'ream-short', 13, 13.5]],
      [[1, 'ream-thin', 7, 7]],
    ]);
  });
});
