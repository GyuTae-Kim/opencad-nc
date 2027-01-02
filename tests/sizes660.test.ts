/**
 * 660차: 치수표와 일감 파일의 순수 셈(src/craft-sizes.ts · src/craft-job.ts), 더브테일(src/craft-slot.ts), 앱의 확인이 스스로 막던 둘(craft-draw.ts peak · craft-flank.ts dive).
 * 상자에서 표로 지은 글이 손으로 넣은 글과 같은지는 tests/app/sizes660.test.ts에 있다.
 */
import { describe, expect, it } from 'vitest';
import { makeCraft, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { peak } from '../src/craft-draw';
import { dive } from '../src/craft-flank';
import { jobIn, jobText, strangers } from '../src/craft-job';
import { cellIn, csvText, deepApart, gridIn, headOf, namesOf, numbered, oddOf, rowsIn, stampOf, tableIn, toolsApart } from '../src/craft-sizes';
import { doveAt, doveDia, pinsOf } from '../src/craft-slot';
import { writeCraft } from '../src/craft-write';
import { parseForView } from '../src/app/payload';
import { lineEdge } from '../src/rest-curve';
import { T_SLOT } from '../src/sim/cond';

const end = <T,>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3;

describe('치수표의 칸과 이름', () => {
  it('빈 칸과 뜻이 갈리는 쉼표, 다른 단위, 식은 값으로 읽지 않는다', () => {
    const mm = (t: string): string => ((q) => (q.ok ? q.text : q.fault))(cellIn(t, true, false));
    expect(['', '  ', '1,500', '12,125', '0,125', '12,5', '1,2,3', ' 12 ', '12.50', '\u221212', '１２', '12mm', '12 mm', '0.5in', '1/2"', '=10*2', 'abc', '.5', '-.5', '+3'].map(mm)).toEqual(['empty', 'empty', 'comma', 'comma', '0.125', '12.5', 'comma', '12', '12.5', '-12', '12', '12', '12', 'unit', 'unit', 'word', 'word', '0.5', '-0.5', '3']);
    expect([cellIn('0.5in', true, true), cellIn('12mm', true, true), cellIn(' P-100 ', false, false), cellIn(' ', false, false)]).toEqual([{ ok: true, text: '0.5' }, { ok: false, fault: 'unit' }, { ok: true, text: 'P-100' }, { ok: false, fault: 'empty' }]);
  });
  it('파일 이름과 글의 머리에 같은 글자로 적을 수 있는 이름만 받고, 대소문자만 다른 둘은 모두 물리친다', () => {
    const names = ['A100', 'a100', 'B-2.5', '', '대형', 'A 1', 'A/1', '-A', 'A.', 'x'.repeat(31), '12+1'];
    expect(namesOf(names.map((name) => ({ name, cells: [] })))).toEqual(['same', 'same', null, 'none', 'letters', 'letters', 'letters', 'letters', 'letters', 'letters', null]);
    expect(stampOf(' b-2.5 ')).toBe('B-2.5');
    // 영문으로 적을 수 없는 열의 이름은 차례의 번호로
    expect(headOf('a100', [{ name: 'Width', to: [] }, { name: '깊이', to: [] }, { name: 'Tiefe ü', to: [] }], ['50', '-12', '3'])).toEqual(['SIZE A100', 'WIDTH = 50', 'DIM 2 = -12', 'DIM 3 = 3']);
  });
  it('기준과 부호 · 25.4배 · 다섯 배가 다르면 알아본다', () => {
    expect([oddOf(-12, 12), oddOf(120, 12), oddOf(12, 120), oddOf(50.8, 2), oddOf(2, 50.8), oddOf(60, 12), oddOf(59, 12), oddOf(12, 12), oddOf(5, 0), oddOf(0, 5)]).toEqual(['sign', 'far', 'far', 'inch', 'inch', 'far', null, null, null, null]);
  });
  it('엑셀에서 옮긴 글과 CSV를 읽고, 열은 차례가 아니라 이름에 맞춘다. 파일에 없는 열은 비운다', () => {
    expect(gridIn('A\t1\t2\r\nB\t\t3\r\n')).toEqual([['A', '1', '2'], ['B', '', '3']]);
    expect(gridIn('\ufeff"a;1";"say ""x""";12,5\n"두\n줄";;')).toEqual([['a;1', 'say "x"', '12,5'], ['두\n줄', '', '']]);
    expect(gridIn('A,1/2",3')).toEqual([['A', '1/2"', '3']]);
    const cols = [{ name: '폭', to: ['#1/w'] }, { name: 'Depth', to: ['#1/floor'] }, { name: 'L', to: ['#1/l'] }];
    expect(rowsIn(gridIn('이름,depth, 폭 ,색\nA,-3,50,빨강\n,,,\nB,,60,\n'), cols)).toEqual({ ok: true, rows: [{ name: 'A', cells: ['50', '-3', ''] }, { name: 'B', cells: ['60', '', ''] }], lost: ['색'], none: ['L'] });
    expect([rowsIn(gridIn('A,50,-3\n'), cols), rowsIn(gridIn('x,폭,폭\n'), cols), rowsIn([], cols), rowsIn(gridIn('x,l\nA,1\n'), [...cols, { name: 'l', to: [] }])]).toEqual([{ ok: false, fault: 'head' }, { ok: false, fault: 'twice' }, { ok: false, fault: 'head' }, { ok: false, fault: 'twice' }]);
    const t = tableIn({ cols, rows: [{ name: 'a,b', cells: ['1', '2"'] }, 3] });
    expect(t.rows).toEqual([{ name: 'a,b', cells: ['1', '2"', ''] }]);
    expect(gridIn(csvText([['규격', '폭'], ['a,b', '2"']]))).toEqual([['규격', '폭'], ['a,b', '2"']]);
  });
  it('뺀 가공의 번호를 다시 쓰지 않고, 간직한 것에 번호가 없거나 겹치면 새로 단다', () => {
    const l = [{ id: 0 }, { id: 4 }, { id: 4 }, { id: -1 }, { id: 2.5 }];
    expect([numbered([l.slice(0, 2), l.slice(2)], 7), l.map((p) => p.id)]).toEqual([11, [8, 4, 9, 10, 11]]);
    expect(numbered([[]], undefined)).toBe(0);
  });
  it('규격마다의 공구와 관통을 견준다', () => {
    const t = (call: string, look: string) => ({ call, look });
    expect(toolsApart([{ name: 'A', tools: [t('T1', '⌀10'), t('T2', '⌀6')] }, { name: 'B', tools: [t('T1', '⌀10'), t('T2', '⌀8'), t('T5', '⌀3')] }])).toEqual({ clash: [{ call: 'T2', looks: [{ look: '⌀6', names: ['A'] }, { look: '⌀8', names: ['B'] }] }], only: [{ call: 'T5', names: ['B'] }] });
    const d = (key: string, past: number, out = 0) => ({ key, no: key, past, out });
    expect(deepApart([d('1', 2), d('2', -3), d('3', 0), d('4', 1), d('5', -1)], [d('1', -6), d('2', 1), d('3', 0), d('4', 3), d('5', -4, 2), d('6', 5)], 1e-3)).toEqual([{ what: 'shut', no: '1', was: 2, now: -6 }, { what: 'open', no: '2', was: -3, now: 1 }, { what: 'more', no: '4', was: 1, now: 3 }, { what: 'out', no: '5', was: 0, now: 2 }]);
  });
});

describe('일감 파일', () => {
  const job = { name: '브래킷', lathe: false, inch: true, head: { dialect: 'fanuc' }, values: { x: 1.5, parts: [{ id: 1, kind: 'pocket', w: 2 }] }, drawing: { name: 'a.dxf', bytes: Uint8Array.from({ length: 70_000 }, (_, k) => (k * 7) % 256) } };
  it('도면의 바이트까지 그대로 돌아온다', () => {
    const got = jobIn(`\ufeff${jobText(job)}`);
    expect(got).toEqual({ ok: true, job, odd: [] });
  });
  it('깨진 것 · 다른 파일 · 더 새 앱의 것은 열지 않고, 맨 위의 모르는 칸을 말한다', () => {
    const text = jobText(job);
    const as = (patch: object): string => JSON.stringify({ ...(JSON.parse(text) as object), ...patch });
    expect([text.slice(0, 900), '{}', '[]', as({ version: 2 }), as({ unit: 'cm' }), as({ drawing: { name: 'a', size: 5, base64: 'AAAA' } }), as({ drawing: { name: 'a', size: 3, base64: '*' } })].map((t) => ((q) => (q.ok ? 'ok' : q.fault))(jobIn(t)))).toEqual(['json', 'format', 'format', 'version', 'broken', 'broken', 'broken']);
    expect(jobIn(as({ mirror: true }))).toMatchObject({ ok: true, odd: ['mirror'] });
  });
  it('이 앱이 모르는 칸과 읽으며 달라진 값을 자리와 함께 모두 준다. 비어 있는 모르는 칸은 뜻이 없다', () => {
    const raw = { x: 1, y: '2', parts: [{ kind: 'wave', w: 3, teeth: 4, note: '', more: { a: null } }, { kind: 'face' }], list: ['a', 'b'] };
    const read = { x: 1, y: null, parts: [{ kind: 'face', w: 3 }], list: ['a', 'b'], extra: 1 };
    expect(strangers(raw, read)).toEqual([{ at: 'y', was: '2', now: 'null' }, { at: 'parts[1].kind', was: 'wave', now: 'face' }, { at: 'parts[1].teeth', was: '4', now: null }, { at: 'parts[2]', was: '{"kind":"face"}', now: null }]);
  });
});

describe('더브테일', () => {
  const tool = { h: null, spin: 2000, feed: 300, plunge: 100 };
  const zero = { leave: 0, under: 0, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill', angle: 3, enter: 'plunge', way: 'climb', top: 0 } as const;
  /** 바닥의 폭 30, 60도, 깊이 5. 재어 본 지름 16에 끝이 R0.4인 커터 */
  const sharp = doveDia(16, 0.4, 60);
  const jobOf = (head: object = {}, slot: object = {}, neck = 18, floor = -5): CraftJob => {
    const line = [lineEdge(0, 30, 80, 30)];
    const base = { line, open: [true, true], holes: [null, null], fit: null } as const;
    const parts: CraftPart[] = [
      { ...zero, kind: 'slot', tool: { ...tool, call: '1', dia: 12 }, floor, down: 3, side: 6, slot: { ...base, wide: neck, size: neck, skin: 0, flute: 20, head: null } },
      { ...zero, kind: 'tee', tool: { ...tool, call: '2', dia: sharp, shank: doveAt(sharp, -floor, 60), dove: { angle: 60, tip: 0.4, size: 16 } }, floor, down: 3, side: 2, slot: { ...base, wide: 30, size: 30, skin: 0.1, flute: 8, ...slot, head: { neck, high: 8, shank: 0, reach: 8, slant: 60, ...head } } },
    ];
    return { stock: { x: 80, y: 60, top: 0, bottom: -12 }, origin: 'corner', safe: 20, gap: 1, clear: 2, mm: 1, parts };
  };
  it('재어 본 지름을 뾰족한 귀의 지름으로 바꾸고, 윗면의 폭과 핀 사이를 낸다', () => {
    // 16 + 0.8 × (cot 30° − 1) · 30 − 10 ÷ tan 60° · 30 − 6 × (1 + cot 30°)
    expect([r3(sharp), r3(doveAt(30, 5, 60)), r3(pinsOf(30, 60, 6).gap), r3(pinsOf(30, 60, 6).high), doveDia(16, 0, 45)]).toEqual([16.586, 24.226, 13.608, 4.5, 16]);
  });
  it('커터의 가운데가 바닥의 폭에서 나온 데까지만 비키고, 다시 읽은 글의 폭이 넣은 것이다. 머리에 윗면의 폭을 적는다', () => {
    const job = jobOf();
    const got = end(makeCraft(job));
    if (!got.ok) throw new Error(JSON.stringify(got.whys));
    const head = { dialect: 'haas', inch: false, wcs: 'G54', cool: false } as const;
    const made = writeCraft(job, got.cuts, head);
    const { nc } = parseForView('a.nc', new TextEncoder().encode(made.text), { dialect: 'haas', lathe: false });
    const seen = end(checkCraft(job, got.cuts, made, head, nc as unknown as CraftDoc));
    expect(seen.ok && seen.facts[1]!.slot!.wide.map((v) => Math.abs(v - 30) < 0.01)).toEqual([true, true]);
    const ys = got.cuts[1]!.steps.filter((s) => s.how === 2).map((s) => r3(s.y - 30));
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([-6.707, 6.707]);
    expect(made.text).toContain('(T2 D16 DOVETAIL CUTTER A60 R0.4)');
    expect(made.text).toContain('(WIDTH IS AT THE BOTTOM, SHARP CORNERS - 24.226');
    // 소재(0 ~ 80)의 밖에서만 오르내린다
    const ups = got.cuts[1]!.steps.filter((s, k, l) => k && s.z !== l[k - 1]!.z).map((s) => s.x);
    expect(ups.every((x) => x < -10 || x > 90)).toBe(true);
  });
  it('커터와 홈이 맞지 않으면 까닭을 말한다', () => {
    const of = (job: CraftJob): string => ((g) => (g.ok ? 'ok' : g.whys.at(-1)!.text))(end(makeCraft(job)));
    const why = (...a: Parameters<typeof jobOf>): string => of(jobOf(...a));
    expect([why(), why({ slant: 90 }), why({}, { flute: 15 }), why({}, { flute: 4.9 }), why({}, {}, 24.3), of({ ...jobOf(), stock: { x: 80, y: 60, top: 0, bottom: -5 } }), why({}, { wide: 16.7 }, 10), why({}, { wide: 16 })]).toEqual(['ok', 'dove-angle', 'dove-cone', 'dove-tall', 'dove-neck', 'dove-through', 'slot-tight', 'tee-wide']);
  });
  it('깎기 탭은 더브테일 커터의 이름도 알아본다', () => {
    expect(['DOVETAIL CUTTER A60', 'dove-tail 60', 'Schwalbenschwanzfräser', '더브테일 커터', 'アリ溝カッター', '燕尾槽铣刀', 'END MILL'].map((t) => T_SLOT.test(t))).toEqual([true, true, true, true, true, true, false]);
  });
});

describe('앱의 확인이 스스로 막던 둘', () => {
  it('남는 살의 봉우리가 앞 토막의 끝에 있어도 찾는다(649차의 씨 565996)', () => {
    const [a, b] = [lineEdge(0, 0, 10, 0), lineEdge(10, 0, 10, 5)];
    // X9.93에서 가장 두껍다. 토막이 바뀌는 X10의 점은 뒤 토막에만 든다
    const at = (e: typeof a, s: number): number => ((x, y) => 10 - Math.abs(x - 9.93) - y)(e.ax + (e.bx - e.ax) * s, e.ay + (e.by - e.ay) * s);
    const run = [...[9.25, 9.5, 9.75].map((x) => ({ e: a, s: x / 10 })), ...[0, 0.25, 0.5].map((y) => ({ e: b, s: y / 5 }))].map((p) => ({ ...p, t: at(p.e, p.s) }));
    const top = peak(run, 0.25, at);
    expect([r3(top.t), r3(top.s * 10), top.e === a]).toEqual([10, 9.93, true]);
  });
  it('들어간 데를 층으로 깎을 때 급속은 앞 층이 깎은 비탈에서 떼어 둘 거리만큼 못 미쳐 그친다(651차의 씨 566008)', () => {
    const k = 3;
    const gap = 0.5;
    const road = [lineEdge(0, 10, -2, 4), lineEdge(-2, 4, -20, 4), lineEdge(-20, 4, -20, 10)];
    const { hops } = dive(road, 0, -20, { top: 10, by: 1.5, n: 4, k, gap, high: 10.5, needs: () => true });
    // 비탈: 높이 w에서 Z = (w − 10) ÷ 3. 급속이 그치는 자리마다 비탈까지의 Z 거리
    const near = hops.filter((h, i) => i && !h.how && h.w < 10.5 && hops[i - 1]!.w === h.w).map((h) => r3((h.w - 10) / k - h.z));
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((d) => d >= gap)).toBe(true);
    // 그 뒤의 이송이 비탈까지 마저 간다
    expect(hops.filter((h, i) => h.how && hops[i - 1]!.w === h.w && h.w < 10.5 && Math.abs((h.w - 10) / k - h.z) < 1e-9).length).toBe(near.length);
  });
});
