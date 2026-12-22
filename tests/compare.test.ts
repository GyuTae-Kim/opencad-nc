/**
 * 575차: 두 프로그램을 공구가 지나는 길로 견주기(src/compare.ts) — 손으로 답을 아는 짝. 해석은 앱 워커와 같은 길(parseForView).
 * 걸음 수는 손으로 센다: 한 직선으로 이어진 이동은 하나, 움직이지 않는 이동은 없음(첫 자리로 가는 이동도 — 떠나는 자리를 모른다)
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { CHANGED, DIFF_COMP, DIFF_COOLANT, DIFF_FEED, DIFF_LENGTH, DIFF_SPINDLE, MOVED, ONLY, PLACE_ROW, Points, align, comparePaths, runAll, stepLine, type PathCompare } from '../src/compare';

const read = (text: string, name = 'a.nc') => parseForView(name, new TextEncoder().encode(text), {}).nc!;
const cmp = (a: string, b: string, na = 'a.nc', nb = 'b.nc'): PathCompare => runAll(comparePaths(read(a, na), read(b, nb)));
/** 차이마다 [종류, A 걸음 수, B 걸음 수, 값 비트] */
const places = (r: PathCompare): number[][] => Array.from({ length: r.count }, (_, k) => [0, 5, 6, 7].map((c) => r.places[k * PLACE_ROW + c]!));
const sums = (r: PathCompare): number[] => [r.removed, r.added, r.moved, r.changed];
const line = (p: ReturnType<typeof read>, r: PathCompare, side: 'a' | 'b', k: number): number => {
  const at = r.places[k * PLACE_ROW + (side === 'a' ? 1 : 3)]!;
  return p.moves.line[r[side].first[at]!]! + 1;
};

const BASE = ['%', 'O1', 'G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X0 Y0 Z5.', 'G1 Z-1. F100', 'X20. F300', 'Y10.', 'X0', 'Y0', 'G0 Z5.', 'M30', '%'];
const text = (l: string[]): string => l.join('\n') + '\n';
const change = (at: number, ...by: string[]): string => text([...BASE.slice(0, at), ...by, ...BASE.slice(at + 1)]);

describe('같은 길을 달리 적은 글은 같다', () => {
  it.each([
    ['줄 번호·빈칸', text(BASE.map((l, i) => (/^[GXYST]/.test(l) ? `N${i * 10} ${l.replace(/ /g, '')}` : l)))],
    ['주석', text(BASE.map((l) => (l === '%' ? l : `${l} (CUT ${l.length})`)))],
    ['소수점 꼴', text(BASE.map((l) => l.replace(/([XYZ]-?\d+)\.?/g, '$1.000')))],
    ['소문자', text(BASE.map((l) => l.toLowerCase()))],
    ['증분', change(8, 'G91 Y10.', 'X-20.', 'Y-10.', 'G0 Z6.', 'M30', '%')],
    ['한 직선을 나눠 적음', change(7, 'X7. F300', 'X12.5', 'X20.')],
    ['움직이지 않는 줄', change(7, 'G1 X0 F300', 'X20.', 'X20.', 'G4 P0')],
  ])('%s', (_, b) => {
    const r = cmp(text(BASE), b);
    expect([r.count, ...sums(r), r.tools.length]).toEqual([0, 0, 0, 0, 0, 0]);
    // 거른 것이 아니라 정말 견줬다: 내려가기 · 네 변 · 올리기
    expect([r.a.n, r.b.n]).toEqual([6, 6]);
  });

  it('다른 방언: Heidenhain 대화식과 G-code(호 포함), Siemens CR=, 사이클과 풀어 쓴 드릴', () => {
    const g = text(['G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X0 Y0 Z5.', 'G1 Z-1. F100', 'X20. F300', 'G3 X30. Y10. I0 J10.', 'G1 Y20.', 'G0 Z5.', 'M30']);
    const h = text(['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S3000', '2 L X+0 Y+0 Z+5 R0 FMAX M3', '3 L Z-1 F100', '4 L X+20 F300', '5 CC X+20 Y+10', '6 C X+30 Y+10 DR+', '7 L Y+20', '8 L Z+5 FMAX', '9 M30', '10 END PGM A MM']);
    expect(places(cmp(g, h, 'a.nc', 'a.h'))).toEqual([]);
    expect(places(cmp(h, g, 'a.h', 'a.nc'))).toEqual([]);
    const s = text(['G90 G71 G17', 'T1 D1 M6', 'S3000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', 'X20 F300', 'G3 X=30 Y=10 CR=10', 'G1 Y20', 'G0 Z5', 'M30']);
    expect(places(cmp(g, s, 'a.nc', 'a.mpf'))).toEqual([]);
    const cyc = text(['G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X0 Y0', 'G0 Z20.', 'G99 G81 X10. Y0 Z-5. R2. F100', 'X20.', 'G80', 'M30']);
    const hand = text(['G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X0 Y0', 'G0 Z20.', 'G0 X10.', 'Z2.', 'G1 Z-5. F100', 'G0 Z2.', 'X20.', 'G1 Z-5.', 'G0 Z2.', 'M30']);
    expect(places(cmp(cyc, hand))).toEqual([]);
  });

  it('원 하나 = 반원 둘, 세 바퀴 나선 한 블록 = 한 바퀴씩 셋', () => {
    const head = ['G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X10. Y0 Z0'];
    expect(places(cmp(text([...head, 'G2 I-10. J0 F200', 'M30']), text([...head, 'G2 X-10. I-10. J0 F200', 'X10. I10. J0', 'M30'])))).toEqual([]);
    const h = (l: string[]): string => text(['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S3000', '2 L X+10 Y+0 Z+0 R0 FMAX M3', '3 CC X+0 Y+0', ...l, '9 END PGM A MM']);
    const three = cmp(h(['4 CP IPA+1080 IZ-6 DR+ F200']), h(['4 CP IPA+360 IZ-2 DR+ F200', '5 CP IPA+360 IZ-2 DR+', '6 CP IPA+360 IZ-2 DR+']), 'a.h', 'b.h');
    expect([places(three), three.a.n, three.b.n]).toEqual([[], 3, 3]);
  });

  it('mm 글과 인치 글(넷째 자리 반올림)', () => {
    const inch = text(BASE.map((l) => l.replace('G21', 'G20').replace(/([XYZF])(-?\d+)\.?/g, (_, a, v) => `${a}${(v / 25.4).toFixed(a === 'F' ? 6 : 4)}`)));
    const r = cmp(text(BASE), inch);
    expect([places(r), r.a.n]).toEqual([[], 6]);
  });
});

describe('손으로 답을 아는 차이', () => {
  it('한 줄만 바뀜: 그 이동과 거기서 이어지는 이동', () => {
    // X20 → X25: (0,0)-(20,0)-(20,10)-(0,10) 셋이 (0,0)-(25,0)-(25,10)-(0,10) 셋으로
    const b = change(7, 'X25. F300');
    const r = cmp(text(BASE), b);
    expect(places(r)).toEqual([[ONLY, 3, 3, 0]]);
    expect([r.removedLength, r.addedLength]).toEqual([50, 60]);
    expect([line(read(text(BASE)), r, 'a', 0), line(read(b), r, 'b', 0)]).toEqual([8, 8]);
  });

  it('한 블록이 끼어듦(맨 앞·가운데): 그 뒤는 모두 같다', () => {
    expect(places(cmp(text(BASE), change(5, 'G0 X50. Y50.', BASE[5]!)))).toEqual([[ONLY, 0, 1, 0]]);
    const b = change(8, 'Y-5.', 'Y10.');
    const r = cmp(text(BASE), b);
    expect(places(r)).toEqual([[ONLY, 1, 2, 0]]);
    expect(line(read(b), r, 'b', 0)).toBe(9);
  });

  it('공구 하나가 통째로 빠짐: 그 공구의 이동과, 다음 공구의 첫 급속(떠나는 자리가 다름)', () => {
    const tool = (t: number, x: number): string[] => [`T${t} M6`, 'S2000 M3', `G0 X${x}. Y0 Z5.`, 'G1 Z-2. F100', 'Y30. F200', 'G0 Z5.'];
    const all = text(['G90 G21 G17', ...tool(1, 0), ...tool(2, 40), ...tool(3, 80), 'M30']);
    const r = cmp(all, text(['G90 G21 G17', ...tool(1, 0), ...tool(3, 80), 'M30']));
    expect(places(r)).toEqual([
      [ONLY, 4, 0, 0],
      [ONLY, 1, 1, 0],
    ]);
    expect(r.tools.map((t) => [t.a?.number, t.b?.number])).toEqual([[2, undefined]]);
    // 마지막 공구가 빠지면 그것뿐
    expect(places(cmp(all, text(['G90 G21 G17', ...tool(1, 0), ...tool(2, 40), 'M30'])))).toEqual([[ONLY, 4, 0, 0]]);
  });

  it('원호를 직선 둘로 바꿈', () => {
    const f = (l: string[]): string => text(['G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X0 Y0 Z0', ...l, 'G1 Y20.', 'M30']);
    expect(places(cmp(f(['G3 X10. Y10. I0 J10. F200']), f(['G1 X7.071 Y2.929 F200', 'X10. Y10.'])))).toEqual([[ONLY, 1, 2, 0]]);
  });

  it('값만 바뀜: 이송·회전수·보정·길이 번호·냉각(길은 같다)', () => {
    const f = (b: string): PathCompare => cmp(text(BASE), b);
    // F300은 네 변에(내려가기는 F100)
    expect(places(f(change(7, 'X20. F350')))).toEqual([[CHANGED, 4, 4, DIFF_FEED]]);
    expect(places(f(change(4, 'S3500 M3')))).toEqual([[CHANGED, 5, 5, DIFF_SPINDLE]]);
    expect(places(f(change(4, 'S3000 M3 M8')))).toEqual([[CHANGED, 5, 5, DIFF_COOLANT]]);
    expect(places(f(change(7, 'G41 D1 X20. F300')))).toEqual([[CHANGED, 4, 4, DIFF_COMP]]);
    expect(places(cmp(change(5, 'G0 G43 H1 X0 Y0 Z5.'), change(5, 'G0 G43 H2 X0 Y0 Z5.')))).toEqual([[CHANGED, 5, 5, DIFF_LENGTH]]);
    // 한 직선의 뒤쪽만 이송이 바뀌어도(한쪽은 나눠 적음) 길은 같고 값만 다르다
    expect(places(f(change(7, 'X12. F300', 'X20. F500', 'Y10. F300')))).toEqual([[CHANGED, 1, 1, DIFF_FEED]]);
    // 내려가기와 옆 이송이 저마다 바뀌면 두 자리
    expect(places(f(text(BASE.map((l) => l.replace('F100', 'F80').replace('F300', 'F350')))))).toEqual([
      [CHANGED, 1, 1, DIFF_FEED],
      [CHANGED, 4, 4, DIFF_FEED],
    ]);
  });

  it('공구 차례를 바꿈: 길은 그대로라 빠진 것이 아니라 차례만 다르다', () => {
    const tool = (t: number, x: number): string[] => [`T${t} M6`, 'S2000 M3', `G0 X${x}. Y0`, 'G0 Z5.', 'G1 Z-2. F100', 'Y30. F200', 'X5.', 'G0 Z50.', 'G0 X0 Y0'];
    const f = (...l: string[][]): string => text(['G90 G21 G17', 'G0 X0 Y0 Z50.', ...l.flat(), 'M30']);
    const r = cmp(f(tool(1, 10), tool(2, 40)), f(tool(2, 40), tool(1, 10)));
    expect(sums(r)).toEqual([0, 0, 7, 0]);
    expect(places(r)).toEqual([[MOVED, 7, 7, 0]]);
  });
});

describe('거르기가 진짜 차이를 가리지 않는다', () => {
  it.each([
    ['끝점 0.001 mm', '20.001', 3],
    ['끝점 0.0001 mm(IS-C의 한 눈금)', '20.0001', 3],
  ])('%s', (_, x, n) => {
    expect(places(cmp(text(BASE), change(7, `X${x} F300`)))).toEqual([[ONLY, n, n, 0]]);
  });

  it('원의 방향·반지름, 되풀이 한 번, 돌아가는 급속', () => {
    const f = (l: string[]): string => text(['G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X10. Y0 Z0', ...l, 'M30']);
    expect(places(cmp(f(['G2 I-10. J0 F200']), f(['G3 I-10. J0 F200'])))).toEqual([[ONLY, 1, 1, 0]]);
    expect(places(cmp(f(['G2 I-10. J0 F200']), f(['G2 I-10.01 J0 F200'])))).toEqual([[ONLY, 1, 1, 0]]);
    expect(places(cmp(f(['G2 X0 Y-10. R10. F200']), f(['G2 X0 Y-10. R10.01 F200'])))).toEqual([[ONLY, 1, 1, 0]]);
    // 큰 호 ↔ 작은 호(같은 끝점·반지름)
    expect(places(cmp(f(['G2 X0 Y-10. R10. F200']), f(['G2 X0 Y-10. R-10. F200'])))).toEqual([[ONLY, 1, 1, 0]]);
    expect(places(cmp(f(['G2 I-10. J0 F200', 'G2 I-10. J0', 'G2 I-10. J0']), f(['G2 I-10. J0 F200', 'G2 I-10. J0'])))).toEqual([[ONLY, 1, 0, 0]]);
    // 급속과 이송은 같은 자리를 지나도 다른 이동
    expect(places(cmp(f(['G0 Y5.']), f(['G1 Y5. F200'])))).toEqual([[ONLY, 1, 1, 0]]);
    // 다른 공구가 같은 자리를 지나면 다른 길
    expect(sums(cmp(text(BASE), change(3, 'T2 M6')))).toEqual([6, 6, 0, 0]);
  });
});

it('마구 고친 프로그램: 짝은 모두 같은 자리를 지나고, 남은 것끼리는 같은 길이 없다(허용치를 따로 재어)', () => {
  let seed = 41;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % n;
  const block = (): string => {
    const c = (): string => (rnd(200) / 10 - 10).toFixed(rnd(3) + 1);
    const k = rnd(10);
    return k < 2 ? `G0 X${c()} Y${c()}` : k < 3 ? `G2 I${rnd(5) + 1}. J0 F200` : k < 4 ? `G0 Z${rnd(5)}.` : `G1 X${c()} Y${c()} F${100 + rnd(3) * 50}`;
  };
  const gap = (r: PathCompare, i: number, j: number): number => {
    const d = Math.max(...[0, 1, 2, 3, 4, 5].map((k) => Math.abs(r.a.ends[i * 6 + k]! - r.b.ends[j * 6 + k]!)));
    if (r.a.cut[i] !== r.b.cut[j] || r.a.arc[i]! < 0 !== r.b.arc[j]! < 0) return Infinity;
    if (r.a.arc[i]! < 0) return d;
    return Math.max(d, ...[0, 1, 2, 3, 4, 5, 6].map((k) => Math.abs(r.a.arcs[r.a.arc[i]! * 7 + k]! - r.b.arcs[r.b.arc[j]! * 7 + k]!)));
  };
  let kept = 0;
  let only = 0;
  for (let t = 0; t < 60; t++) {
    const src = ['G90 G21 G17', 'T1 M6', 'S3000 M3', 'G0 X0 Y0 Z5.', ...Array.from({ length: 50 }, block)];
    const dst = src.flatMap((l, i) => (i < 4 ? [l] : [[l], [l], [l], [l], [l], [l], [], [block()], [l, block()], [l.replace('.', '.0')]][rnd(10)]!));
    const r = cmp(text([...src, 'M30']), text([...dst, 'M30']));
    const pick = (s: Uint8Array, ...want: number[]): number[] => [...s.keys()].filter((i) => want.includes(s[i]!));
    // 차례대로 맞은 것은 k째끼리 짝이다
    const [a, b] = [pick(r.stateA, 0, CHANGED), pick(r.stateB, 0, CHANGED)];
    expect(a.length).toBe(b.length);
    a.forEach((i, k) => expect(gap(r, i, b[k]!)).toBeLessThan(0.0001));
    expect(pick(r.stateA, MOVED).length).toBe(pick(r.stateB, MOVED).length);
    const [x, y] = [pick(r.stateA, ONLY), pick(r.stateB, ONLY)];
    for (const i of x) for (const j of y) expect(gap(r, i, j)).toBeGreaterThan(0.00005);
    // 차이 표의 셈 = 판정의 셈
    const sum = (k: number): number => places(r).filter((p) => p[0] === ONLY).reduce((n, p) => n + p[k]!, 0);
    expect([sum(1), sum(2)]).toEqual([x.length, y.length]);
    kept += a.length;
    only += x.length;
  }
  expect(kept).toBeGreaterThan(1000);
  expect(only).toBeGreaterThan(300);
});

/** 가장 긴 공통 부분 차례의 길이(표) */
function lcs(a: Int32Array, b: Int32Array): number {
  let p = new Int32Array(b.length + 1);
  for (const x of a) {
    const q = new Int32Array(b.length + 1);
    for (let j = 1; j <= b.length; j++) q[j] = x === b[j - 1] ? p[j - 1]! + 1 : Math.max(p[j]!, q[j - 1]!);
    p = q;
  }
  return p[b.length]!;
}

describe('차례 맞춤', () => {
  let seed = 575;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % n;
  const check = (a: Int32Array, b: Int32Array, keys: number): number => {
    const out = new Int32Array(a.length).fill(-1);
    runAll(align(a, b, keys, out));
    let n = 0;
    let last = -1;
    out.forEach((j, i) => {
      if (j < 0) return;
      // 같은 열쇠끼리, 차례대로
      if (a[i] !== b[j] || j <= last) throw new Error(`${i} → ${j}`);
      last = j;
      n++;
    });
    return n;
  };

  it('작은 차례는 표로 센 가장 긴 공통 차례와 같다', () => {
    for (let t = 0; t < 300; t++) {
      const k = 1 + rnd(8);
      const a = Int32Array.from({ length: rnd(40) }, () => rnd(k));
      const b = Int32Array.from({ length: rnd(40) }, () => rnd(k));
      expect(check(a, b, k)).toBe(lcs(a, b));
    }
  });

  it('큰 자리: 드문드문 바뀐 차례는 바뀐 것만 짝이 없고, 되풀이뿐인 차례도 끝까지 맞춘다', () => {
    const a = Int32Array.from({ length: 4000 }, (_, i) => i);
    const b = a.map((v, i) => (i % 100 === 50 ? 4000 + i / 100 : v));
    expect(check(a, b, 4100)).toBe(3960);
    const c = Int32Array.from({ length: 3000 }, (_, i) => i % 3);
    const d = Int32Array.from({ length: 2000 }, (_, i) => (i * 7) % 5 % 3);
    // 나눌 열쇠가 없고 차이가 CAP를 넘으면 가장 멀리 간 길을 받고 이어 가 최소는 아니다(짝은 늘 옳다)
    expect(check(c, d, 3)).toBeGreaterThan(0.85 * lcs(c, d));
  });

  it('점 번호: 허용치 안이면 칸 경계를 넘어도 같은 번호, 밖이면 다른 번호', () => {
    const p = new Points(0.00005);
    for (let i = 0; i < 2000; i++) {
      const v = [rnd(1e6) / 1000 - 500, rnd(1e6) / 1000 - 500, rnd(1e5) / 10000] as const;
      const id = p.id(...v);
      expect(p.id(v[0] + 0.00004, v[1] - 0.00004, v[2] + 0.00004)).toBe(id);
      expect(p.id(v[0] + 0.0002, v[1], v[2])).not.toBe(id);
    }
  });
});

it('그릴 선분: 호는 끝점이 딱 맞고 원에서 0.02 mm 안', () => {
  const r = cmp(text(['G90 G21 G17', 'G0 X100. Y0 Z0', 'G3 X0 Y100. I-100. J0 F200', 'M30']), text(BASE));
  const out: number[] = [];
  stepLine(r.a, 0, out, 1, [1, 2, 3]);
  expect(out.slice(0, 3)).toEqual([99, -2, -3]);
  expect(out.slice(-3)).toEqual([-1, 98, -3]);
  let off = 0;
  for (let k = 0; k < out.length; k += 6) {
    off = Math.max(off, Math.abs(100 - Math.hypot((out[k]! + out[k + 3]!) / 2 + 1, (out[k + 1]! + out[k + 4]!) / 2 + 2)));
    if (k) expect(out.slice(k, k + 3)).toEqual(out.slice(k - 3, k));
  }
  expect(off).toBeLessThan(0.0201);
  expect(off).toBeGreaterThan(0);
});
