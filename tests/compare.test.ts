/**
 * 575차: 두 프로그램을 공구가 지나는 길로 견주기(src/compare.ts) — 손으로 답을 아는 짝. 해석은 앱 워커와 같은 길(parseForView).
 * 걸음 수는 손으로 센다: 한 직선으로 이어진 이동은 하나, 움직이지 않는 이동은 없음(첫 자리로 가는 이동도 — 떠나는 자리를 모른다)
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { CHANGED, DIFF_COMP, DIFF_COOLANT, DIFF_FEED, DIFF_LENGTH, DIFF_SPINDLE, DIFF_TURN, MOVED, ONLY, PLACE_ROW, Points, WHY_CARRY, WHY_MODE, WHY_START, align, comparePaths, plainLine, runAll, stepLine, turnText, unreadLines, whyMoved, type PathCompare } from '../src/compare';
import { sourceLine } from '../src/text';

const read = (text: string, name = 'a.nc', rotary = false) => parseForView(name, new TextEncoder().encode(text), { turns: true, rotary }).nc!;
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
    expect(a.filter((i, k) => !(gap(r, i, b[k]!) < 0.0001))).toEqual([]);
    expect(pick(r.stateA, MOVED).length).toBe(pick(r.stateB, MOVED).length);
    const [x, y] = [pick(r.stateA, ONLY), pick(r.stateB, ONLY)];
    expect(x.flatMap((i) => y.filter((j) => !(gap(r, i, j) > 0.00005)).map((j) => [i, j]))).toEqual([]);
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

describe('576차: 길은 같고 회전축 각만 다른 프로그램은 같지 않다', () => {
  /** 구멍 하나: 앞에서 rot 블록들을 하고 (10, 5)에 내려간다 */
  const hole = (...rot: string[]): string => text(['G90 G21 G17', 'T1 M6', 'G0 X0 Y0 Z50.', ...rot, 'G0 X10. Y5.', 'G1 Z-5. F100', 'G0 Z50.', 'M30']);
  const hh = (...rot: string[]): string => text(['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+50 R0 FMAX', ...rot, '7 L X+10 Y+5 FMAX', '8 L Z-5 F100', '9 L Z+50 FMAX', '10 END PGM A MM']);
  const sie = (...rot: string[]): string => text(['G90 G71 G17', 'T1 D1 M6', 'G0 X0 Y0 Z50', ...rot, 'G0 X10 Y5', 'G1 Z-5 F100', 'G0 Z50', 'M30']);
  /** 다른 자리마다 「앞 → 뒤」 */
  const turns = (r: PathCompare): string[] => places(r).map((p, k) => (expect(p[3]! & DIFF_TURN, String(p)).toBe(DIFF_TURN), `${turnText(r, 0, r.places[k * PLACE_ROW + 1]!)} → ${turnText(r, 1, r.places[k * PLACE_ROW + 3]!)}`));

  it.each([
    ['A0 ↔ A90', hole('G0 A0.'), hole('G0 A90.'), 'a.nc', ['A0 → A90']],
    ['B 색인', hole('G0 B0.'), hole('G0 B180.'), 'a.nc', ['B0 → B180']],
    ['두 축 가운데 하나', hole('G0 A30. C0.'), hole('G0 A30. C90.'), 'a.nc', ['A30 C0 → A30 C90']],
    ['각만 도는 절삭', text(['G90 G21', 'T1 M6', 'G0 X0 Y0 Z5.', 'G1 Z-1. F100', 'G1 A360. F500', 'G0 Z5.', 'M30']), text(['G90 G21', 'T1 M6', 'G0 X0 Y0 Z5.', 'G1 Z-1. F100', 'G0 Z5.', 'M30']), 'a.nc', ['A360 → A0']],
    ['끝에서만 돎', hole().replace('M30', 'G0 A90.\nM30'), hole(), 'a.nc', ['A90 → A0']],
    ['돌고 되돌아옴', hole('G1 A90. F500', 'A0.'), hole('G0 A0.'), 'a.nc', ['A90, A0 → A0']],
    ['G92로 각을 바꿔 적음', hole('G0 A90.', 'G92 A0.', 'G0 A90.'), hole('G0 A90.'), 'a.nc', ['A90, G92 A0, A90 → A90']],
    ['G28 A0', hole('G0 A90.', 'G91 G28 A0.', 'G90'), hole('G0 A90.'), 'a.nc', ['A90, A0 → A90']],
    ['Heidenhain', hh('3 L A+0 FMAX'), hh('3 L A+90 FMAX'), 'a.h', ['A0 → A90']],
    ['Siemens DC()', sie('G0 A=DC(0)'), sie('G0 A=DC(90)'), 'a.mpf', ['A0 → A90']],
  ])('%s', (_, a, b, name, want) => {
    const [x, y] = [read(a, name), read(b, name)];
    // 직선 축이 지나는 길은 같다(전에는 그래서 「같음」이었다)
    expect([x.moves.count, [...x.moves.points]]).toEqual([y.moves.count, [...y.moves.points]]);
    const r = runAll(comparePaths(x, y));
    expect(turns(r).slice(0, 1)).toEqual(want);
    expect(sums(r).slice(0, 3)).toEqual([0, 0, 0]);
    // 제 자신과는 같다
    expect(places(runAll(comparePaths(x, read(a, name))))).toEqual([]);
  });

  it.each([
    ['절대·증분', hole('G0 A90.'), hole('G91 G0 A90.', 'G90'), 'a.nc'],
    ['소수 셋째 자리 반올림', hole('G0 A12.3456'), hole('G0 A12.346'), 'a.nc'],
    ['한 방향으로 나눠 돎', hole('G0 A45.', 'A90.'), hole('G0 A90.'), 'a.nc'],
    ['같은 각을 다시 적음', hole('G0 A90.', 'A90.'), hole('G0 A90.'), 'a.nc'],
    ['0도를 적음', hole('G0 A0.'), hole(), 'a.nc'],
    ['급속과 도는 차례', hole('G0 A90.'), hole().replace('G0 X10. Y5.', 'G0 X10. Y5.\nA90.'), 'a.nc'],
    ['Heidenhain 증분', hh('3 L IA+45 FMAX', '4 L IA+45 FMAX'), hh('3 L A+90 FMAX'), 'a.h'],
    ['Siemens IC()', sie('G0 A=IC(45)', 'A=IC(45)'), sie('G0 A90'), 'a.mpf'],
  ])('같은 각을 달리 적은 것은 같다: %s', (_, a, b, name) => {
    expect(places(runAll(comparePaths(read(a, name), read(b, name))))).toEqual([]);
  });

  it('마지막 이동이 절삭이고 그 뒤에 돌기만 하면 — 깎은 각과 끝 각을 모두 본다', () => {
    const p = (a: number, ...end: string[]): string => text(['G90 G21', 'T1 M6', 'G0 X0 Y0 Z5.', 'G1 Z-1. F100', `G0 A${a}.`, 'G1 X13. Y-1.', ...end, 'M30']);
    expect(turns(cmp(p(0, 'G0 A30.'), p(10, 'G0 A30.')))).toEqual(['A0, A30 → A10, A30']);
    expect(turns(cmp(p(10, 'G0 A30.'), p(10)))).toEqual(['A10, A30 → A10']);
    expect(turns(cmp(p(10, 'G0 A30.', 'A10.'), p(10)))).toEqual(['A10, A30, A10 → A10']);
    // 끝에서 한 방향으로 나눠 돈 것은 같다
    expect(places(cmp(p(10, 'G0 A20.', 'A30.'), p(10, 'G0 A30.')))).toEqual([]);
  });

  it('공구 끝점 제어(G43.4) 동안 기울기만 다른 동시 가공 — 감기를 켜도, 이어진 자리는 한 곳', () => {
    const p = (k: number): string => text(['G90 G21', 'T1 M6', 'G0 X0 Y0 Z5.', 'G43.4 H1', 'G1 Z0 F100', ...[1, 2, 3, 4, 5].map((i) => `X${i * 10}. A${i * 2 + k}. C${i}.`), 'G0 A0 C0', 'G49', 'G0 Z50.', 'M30']);
    const r = runAll(comparePaths(read(p(0), 'a.nc', true), read(p(1), 'a.nc', true)));
    expect([places(r), turns(r)]).toEqual([[[CHANGED, 5, 5, DIFF_TURN]], ['A2 C1 → A3 C1']]);
    // 이송도 함께 바뀌면 두 비트
    const f = runAll(comparePaths(read(p(0)), read(p(1).replace('F100', 'F200'))));
    expect(places(f).map((x) => x[3])).toEqual([DIFF_FEED, DIFF_FEED | DIFF_TURN]);
  });

  /** 577차: 5축 한 줄 — 벡터마다 X를 10씩(Sinumerik A3= B3= C3=, Heidenhain LN의 TX TY TZ) */
  const S3 = (...v: string[]): string => text(['G90 G71 G17', 'T1 D1 M6', 'TRAORI', 'G0 X0 Y0 Z50', 'G1 Z0 F500', ...v.map((w, i) => `G1 X${i * 10 + 10} Y${(i % 2) * 3} ${w}`), 'G0 Z50', 'M30']);
  const L3 = (...v: string[]): string => text(['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+50 R0 FMAX', '3 L Z+0 F500', ...v.map((w, i) => `${i + 4} LN X+${i * 10 + 10} Y+${(i % 2) * 3} Z+0 NX+0 NY+0 NZ+1 ${w}`), '9 L Z+50 FMAX', '10 END PGM A MM']);
  const V = [[0.099504, 0, 0.995037], [0.195, -0.3, 0.9338], [0.6, 0, 0.8]] as const;
  const s3 = (k = 1, f = 6, v: readonly (readonly number[])[] = V): string => S3(...v.map((d) => ['A3', 'B3', 'C3'].map((n, i) => `${n}=${(d[i]! * k).toFixed(f)}`).join(' ')));
  const l3 = (k = 1, f = 6, v: readonly (readonly number[])[] = V): string => L3(...v.map((d) => ['TX', 'TY', 'TZ'].map((n, i) => `${n}${d[i]! * k < 0 ? '' : '+'}${(d[i]! * k).toFixed(f)}`).join(' ')));

  it.each([
    ['Sinumerik A3= B3= C3=', s3, 'a.mpf'],
    ['Heidenhain LN의 TX TY TZ', l3, 'a.h'],
  ])('577차: 방향 벡터는 벡터끼리 — 길이·반올림만 다르면 같고, 방향이 다르면 그 자리: %s', (_, p, name) => {
    const at = (a: string, b: string): string[] => turns(runAll(comparePaths(read(a, name), read(b, name))));
    expect(read(p(), name).moves.count).toBeGreaterThanOrEqual(5);
    // 길이만 다름, 셋째·넷째·다섯째 자리 반올림
    for (const b of [p(10), p(0.5), p(1, 3), p(1, 4), p(1, 5), p(25, 3)]) expect(at(p(), b)).toEqual([]);
    // 0.1도 기운 것도 다르다(반올림 셋째 자리로는 0.05도까지 같다고 볼 수밖에 없다)
    const tilt = (deg: number): (readonly number[])[] => [V[0], [0.195 * Math.cos((deg * Math.PI) / 180) + 0.9338 * Math.sin((deg * Math.PI) / 180), -0.3, 0.9338 * Math.cos((deg * Math.PI) / 180) - 0.195 * Math.sin((deg * Math.PI) / 180)], V[2]];
    expect(at(p(), p(1, 6, tilt(0.02)))).toEqual([]);
    for (const d of [0.2, -0.2, 5]) expect(at(p(), p(1, 6, tilt(d))), String(d)).toHaveLength(1);
    // 거꾸로 된 방향, 성분의 자리가 바뀐 방향
    expect(at(p(), p(-1))[0]).toBe('(0.0995, 0, 0.995) → (-0.0995, 0, -0.995)');
    expect(at(p(), p(1, 6, [V[0], V[1], [0, 0.6, 0.8]]))[0]).toBe('(0.6, 0, 0.8) → (0, 0.6, 0.8)');
  });

  it('577차: 적지 않은 성분은 0, 똑바로 선 벡터는 각을 적지 않은 것과 같고, 각과 벡터는 다르다고 한다', () => {
    const at = (a: string, b: string): string[] => turns(runAll(comparePaths(read(a, 'a.mpf'), read(b, 'a.mpf'))));
    expect(at(S3('A3=0 B3=0 C3=1', 'X20'), S3('B3=0 C3=5', 'X20'))).toEqual([]);
    // 이동 없는 블록에 적은 벡터는 다음 이동부터
    const alone = (v: string): string => S3('', '').replace('G1 X20', `${v}\nG1 X20`);
    expect(read(alone('A3=1 C3=1'), 'a.mpf').moves.count).toBe(read(S3('', ''), 'a.mpf').moves.count);
    expect(at(alone('A3=1 C3=1'), S3('', 'A3=2 C3=2'))).toEqual([]);
    expect(at(S3('A3=0 B3=0 C3=1'), S3(''))).toEqual([]);
    expect(at(S3('A3=0 B3=0 C3=0'), S3(''))).toEqual([]);
    expect(at(S3('A3=1 C3=1'), S3(''))).toEqual(['(0.7071, 0, 0.7071) → (0, 0, 1)']);
    expect(at(S3('A3=1 C3=1'), S3('B=45'))).toEqual(['(0.7071, 0, 0.7071) → B45']);
    // 벡터가 있어도 각은 전처럼
    expect(at(S3('A3=1 C3=1', 'B=30'), S3('A3=1 C3=1', 'B=45'))).toEqual(['B30 → B45']);
  });

  it('각을 적지 않고 읽으면(보통 열기) 표가 없고, 견줄 때도 각은 보지 않는다', () => {
    const plain = (t: string) => parseForView('a.nc', new TextEncoder().encode(t), {}).nc!;
    expect([plain(hole('G0 A90.')).turns, [...read(hole('G0 A90. C5.')).turns!]]).toEqual([undefined, [0, 90, NaN, 5, 0]]);
    expect(runAll(comparePaths(plain(hole('G0 A0.')), plain(hole('G0 A90.')))).count).toBe(0);
  });
});

describe('576차: 길에 들지 않는 줄과 까닭', () => {
  const unread = (a: string, b: string, na = 'a.nc'): number[][] => {
    const n = [read(a, na), read(b, na)];
    return runAll(unreadLines([n[0]!.warnItems, n[1]!.warnItems], (side, l) => sourceLine(n[side]!.source, l))).map((x) => x.map((l) => l + 1));
  };

  it('그리지 않는 줄·없는 하위 프로그램이 한쪽에만 있으면 그 줄, 글이 같으면(줄 번호·빈칸·차례·주석) 없음', () => {
    const p = (...l: string[]): string => text(['G90 G21', 'T1 M6', 'G0 X0 Y0 Z5.', 'G1 Z-1. F100', ...l, 'M30']);
    expect(cmp(p('M98 P1001'), p('M98 P1002')).count).toBe(0);
    expect(unread(p('M98 P1001'), p('M98 P1002'))).toEqual([[5], [5]]);
    expect(unread(p('M98 P1001'), p('N7 M98P1001 (SUB)'))).toEqual([[], []]);
    expect(unread(p('G12.3 X5.'), p())).toEqual([[5], []]);
    expect(unread(p('G12.3 X5.', 'G12.3 X5.'), p('X5.0 G12.3'))).toEqual([[6], []]);
    // 회전축을 무시한다는 알림은 각으로 따로 견준다
    expect(unread(p('G0 A90.'), p('G0 A0.'))).toEqual([[], []]);
    // 577차: Siemens 공구 방향 벡터도 따로 견준다. Euler 각 A2=는 뜻이 기계 설정에 달려 전처럼 글로
    const q = (l: string): string => text(['G90 G71 G17', 'T1 D1 M6', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', l, 'M30']);
    expect(unread(q('G1 A3=0 B3=0 C3=1'), q('G1 A3=0 B3=1 C3=0'), 'a.mpf')).toEqual([[], []]);
    // 하나뿐이면 셋째 C축 이름일 수도 있다 — 글로
    expect(unread(q('G1 C3=90'), q('G1 C3=0'), 'a.mpf')).toEqual([[5], [5]]);
    expect(runAll(comparePaths(read(q('G1 C3=90'), 'a.mpf'), read(q('G1 C3=0'), 'a.mpf'))).count).toBe(0);
    expect(unread(q('G1 A2=0 B2=0 C2=1'), q('G1 A2=0 B2=1 C2=0'), 'a.mpf')).toEqual([[5], [5]]);
    // Heidenhain LN: 끝점과 공구 방향은 걸음으로 견주고, 견주지 않는 법선만 글로
    const ln = (n: string, t: string, x = 10): string => text(['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+5 R0 FMAX', `3 LN X+${x} Y+0 Z+0 ${n} ${t} F500 M128`, '4 END PGM A MM']);
    const [n1, t1] = ['NX+0 NY+0 NZ+1', 'TX+0 TY+0 TZ+1'];
    expect(unread(ln(n1, t1), ln('NZ+1.0 NX+0.0 NY-0', 'TX+0.1 TY+0 TZ+0.995', 12), 'a.h')).toEqual([[], []]);
    expect(unread(ln(n1, t1), ln('NX+0.1 NY+0 NZ+0.995', t1), 'a.h')).toEqual([[4], [4]]);
  });

  it('plainLine: 줄 번호·주석·빈칸·소수점 꼴·낱말 차례는 지우고, 부르기의 괄호와 값·부호는 남긴다', () => {
    const same = ['N10 G28 G91 Z0.', 'G91 G28 Z0 (HOME)', '/N5 G28G91Z0.000', '/ N5 G91 G28 Z+0'];
    expect(new Set(same.map(plainLine)).size).toBe(1);
    expect(plainLine('12 L X-.50 Y+1 FMAX ; A')).toBe(plainLine('L X-0.5 Y1.0 FMAX'));
    // 577차: −0은 0이다
    expect(plainLine('G0 X-0.000 Y-1.')).toBe(plainLine('G0 X0 Y-1'));
    for (const [a, b] of [['CYCLE800(0,"X",5)', 'CYCLE800(0,"X",6)'], ['X1', 'X-1'], ['X10', 'X1'], ['CALL "SUB1"', 'CALL "SUB2"'], ['A=IC(45)', 'A=IC(30)']]) expect(plainLine(a!), a).not.toBe(plainLine(b!));
  });

  it('글이 같은 두 줄의 끝점이 다른 까닭', () => {
    const why = (a: number[], b: number[], t: string, inc = false): number => whyMoved(a, b, 0.00005, t, inc);
    // X20 → X25로 바뀐 뒤의 Y10.: 적지 않은 X가 따라 옮겨짐, 그다음 X0: 시작점만 다름
    expect(why([20, 0, 0, 20, 10, 0], [25, 0, 0, 25, 10, 0], 'Y10.')).toBe(WHY_CARRY);
    expect(why([20, 10, 0, 0, 10, 0], [25, 10, 0, 0, 10, 0], 'X0')).toBe(WHY_START);
    // 증분: 적은 축도 같은 만큼
    expect(why([20, 0, 0, 25, 0, 0], [21, 0, 0, 26, 0, 0], 'X5.', true)).toBe(WHY_CARRY);
    expect(why([20, 0, 0, 25, 0, 0], [21, 0, 0, 26, 0, 0], 'L IX+5 FMAX')).toBe(WHY_CARRY);
    expect(why([20, 0, 0, 25, 0, 0], [21, 0, 0, 26, 0, 0], 'G1 X=IC(5)')).toBe(WHY_CARRY);
    // 절대 좌표로 적은 축이 시작점만큼 옮겨졌으면 앞 줄이 아니라 좌표계가 다르다(G54 → G55)
    expect(why([20, 0, 0, 25, 0, 0], [21, 0, 0, 26, 0, 0], 'X25.')).toBe(WHY_MODE);
    // 적지 않은 X만 이어지고 Y는 새로 적음(시작의 X·Y가 다름)
    expect(why([20, 3, 0, 20, 10, 0], [25, 4, 0, 25, 10, 0], 'G1 Y10.')).toBe(WHY_CARRY);
    // 시작이 같은데 끝이 다름(G90 ↔ G91), 적은 축이 다른 만큼 옮겨짐
    expect(why([20, 0, 0, 5, 0, 0], [20, 0, 0, 25, 0, 0], 'X5.')).toBe(WHY_MODE);
    expect(why([20, 0, 0, 5, 0, 0], [21, 0, 0, 9, 0, 0], 'X5.')).toBe(WHY_MODE);
    expect(why([20, 0, 0, 5, 0, 0], [20, 0, 0, 5, 0, 0], 'X5.')).toBe(0);
  });
});
