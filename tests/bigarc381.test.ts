/**
 * 381차: 원호의 중심·끝점은 해석기 좌표 한도(COORD_MAX 1e15 — 379차) 안인데 반지름이 커서 호가 지나는 바깥 점이 1e15 밖인 이동.
 * 해석기는 중심·끝점만 보아 그 호를 쌓았고, 코어가 |좌표| > 1e15(COORD_LIMIT) 정점을 빼며 3D 보기 경고만 냈다(해석 경고 없이 호가 잘려 보임).
 * 셈(.runtime 셈 도구 — 합성 입력 38, 방언 셋 × 긴 호·반원·사분원·온원·나선·G17/G18/G19 × 반지름 5e14·1e15·2e15): 경고 없이 코어가 정점을 뺀 입력 27.
 * 고침: emitArc가 호가 지나는 범위(끝점 + 각 범위 안의 사분점 — arcExtend)를 한도와 견주어, 넘으면 끝점·중심 검사와 같은 경고로 그 호만 그리지 않는다.
 * 출력 변환(Heidenhain 배율 등) 중이면 화면 좌표의 호(옮긴 중심·방향)로 견준다. 모두 직접 만든 작은 합성 입력.
 */
import { describe, expect, it } from 'vitest';
import { COORD_LIMIT } from 'opencad-viewer3d/bounds';
import { parseForView } from '../src/app/payload';

const BAD = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const SQUARE = [
  [0, 0, -1],
  [10, 0, -1],
  [10, 10, -1],
  [0, 10, -1],
];
const SQ = ['G1 Z-1 F100', 'G1 X10', 'G1 Y10', 'G1 X0', 'G1 Y0', 'G0 Z5'];
const fanuc = (v: string[]): string => ['G21 G90 G17', 'G0 X0 Y0 Z5', ...SQ, ...v, 'M30'].join('\n') + '\n';
const siemens = (v: string[]): string => ['G17 G90 G71', 'G0 X0 Y0 Z5', ...SQ, ...v, 'M30'].join('\n') + '\n';
const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', 'L X+0 Y+0 Z+5 FMAX', 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX', ...v, 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';

/** 평면 안 원호: 중심 (u, v)·반지름·시작·끝 각(도)·시계 방향 */
interface Geo {
  c: [number, number];
  r: number;
  a0: number;
  a1: number;
  cw: boolean;
}
const at = (g: Geo, deg: number): [number, number] => [g.c[0] + g.r * Math.cos((deg * Math.PI) / 180), g.c[1] + g.r * Math.sin((deg * Math.PI) / 180)];
const n = (v: number): string => Math.round(v).toString();
const f = (v: number): string => n(v) + '.';
const h = (v: number): string => (Math.round(v) >= 0 ? '+' : '') + n(v);

/** G-code(Fanuc·Siemens) 원호 — 평면 17·18·19, 나선이면 Z 끝 값 */
function gArc(g: Geo, plane: 17 | 18 | 19 = 17, helix: number | null = null): string[] {
  const s = at(g, g.a0);
  const e = at(g, g.a1);
  const G = g.cw ? 'G2' : 'G3';
  const d = [g.c[0] - s[0], g.c[1] - s[1]];
  if (plane === 17) return ['G17', `G0 X${f(s[0])} Y${f(s[1])}`, 'G1 Z-1 F100', `${G} X${f(e[0])} Y${f(e[1])}${helix !== null ? ` Z${f(helix)}` : ''} I${f(d[0]!)} J${f(d[1]!)}`, 'G0 Z5'];
  if (plane === 18) return ['G18', `G0 Z${f(s[0])} X${f(s[1])}`, 'G1 Y-1 F100', `${G} Z${f(e[0])} X${f(e[1])} K${f(d[0]!)} I${f(d[1]!)}`, 'G0 Y5', 'G17'];
  return ['G19', `G0 Y${f(s[0])} Z${f(s[1])}`, 'G1 X-1 F100', `${G} Y${f(e[0])} Z${f(e[1])} J${f(d[0]!)} K${f(d[1]!)}`, 'G0 X5', 'G17'];
}
/** Heidenhain 원호(CC + C), 나선이면 CP IPA */
function hArc(g: Geo, helix = false): string[] {
  const s = at(g, g.a0);
  const e = at(g, g.a1);
  const dr = g.cw ? 'DR-' : 'DR+';
  const head = [`L X${h(s[0])} Y${h(s[1])} FMAX`, 'L Z-1 F100', `CC X${h(g.c[0])} Y${h(g.c[1])}`];
  if (helix) return [...head, `CP IPA${g.cw ? '-' : '+'}360 IZ-10 ${dr}`, 'L Z+5 FMAX'];
  return [...head, `C X${h(e[0])} Y${h(e[1])} ${dr}`, 'L Z+5 FMAX'];
}

const K = -9e14;
const LONG = (r: number): Geo => ({ c: [K, K], r, a0: 30, a1: 60, cw: true }); // 330° 긴 길 — 바깥 점 x·y = K − r
const FULL = (r: number): Geo => ({ c: [K, K], r, a0: 45, a1: 45, cw: true }); // 온원
const HALF: Geo = { c: [0, 1e14], r: 1e15, a0: 0, a1: 180, cw: false }; // 끝점 (±1e15, 1e14) — 꼭대기 y 1.1e15
const QUARTER: Geo = { c: [6e14, 0], r: 5e14, a0: -45, a1: 45, cw: false }; // 바깥 점 x 1.1e15
const SMALL: Geo = { c: [-3.5e14, 0], r: 2e14, a0: 0, a1: 0, cw: true }; // 프로그램 좌표는 안(−5.5e14), 배율 2면 −1.1e15
const NORMAL: Geo = { c: [0, 0], r: 1e5, a0: 0, a1: 0, cw: true };

type Case = { tag: string; name: string; text: string; dialect?: 'fanuc' | 'siemens' };
const F = (tag: string, v: string[]): Case => ({ tag: `Fanuc ${tag}`, name: 'a.nc', text: fanuc(v), dialect: 'fanuc' });
const S = (tag: string, v: string[]): Case => ({ tag: `Siemens ${tag}`, name: 'a.mpf', text: siemens(v), dialect: 'siemens' });
const H = (tag: string, v: string[]): Case => ({ tag: `Heidenhain ${tag}`, name: 'a.h', text: heid(v) });

function run(c: Case) {
  const r = parseForView(c.name, enc(c.text), c.dialect ? { dialect: c.dialect } : {});
  const L = COORD_LIMIT;
  const pts: number[][] = [];
  let over = 0;
  for (const it of [...r.scene.meshes, ...r.scene.lines, ...(r.scene.points ?? [])]) {
    const p = it.positions;
    const o = it.origin ?? [0, 0, 0];
    for (let i = 0; i + 2 < p.length; i += 3) {
      const w = [0, 1, 2].map((k) => o[k]! + p[i + k]!);
      if ([0, 1, 2].some((k) => !(Math.abs(p[i + k]!) <= L) || !(Math.abs(w[k]!) <= L))) over++;
      else pts.push(w);
    }
  }
  const b = r.scene.bounds;
  const bmax = b ? Math.max(...[...b.min, ...b.max].map((v) => Math.abs(v))) : 0;
  const warnings = (r.nc?.warnItems ?? []).map((w) => (typeof w === 'string' ? w : (w as { text: string }).text));
  return { pts, over, bmax, warnings, moves: r.nc?.moves.count ?? 0 };
}
const hasSquare = (pts: number[][]): boolean => SQUARE.every((e) => pts.some((d) => [0, 1, 2].every((k) => Math.abs(d[k]! - e[k]!) <= 0.01)));

describe('381차 호의 바깥 점이 좌표 한도 밖인 원호', () => {
  const BIG: Case[] = [
    F('긴 호 5e14', gArc(LONG(5e14))),
    F('긴 호 2e15', gArc(LONG(2e15))),
    F('반원 1e15', gArc(HALF)),
    F('사분원 5e14', gArc(QUARTER)),
    F('온원 1e15', gArc(FULL(1e15))),
    F('나선 1e15', gArc(FULL(1e15), 17, -11)),
    F('G18 온원 1e15', gArc(FULL(1e15), 18)),
    F('G19 온원 1e15', gArc(FULL(1e15), 19)),
    F('G51 배율 2 온원', ['G51 X0 Y0 P2.', ...gArc(SMALL), 'G50']),
    S('긴 호 1e15', gArc(LONG(1e15))),
    S('온원 2e15', gArc(FULL(2e15))),
    S('나선 1e15', gArc(FULL(1e15), 17, -11)),
    H('긴 호 2e15', hArc(LONG(2e15))),
    H('나선 1e15', hArc(FULL(1e15), true)),
    H('배율 2(CYCL DEF 11 — 출력 변환) 온원', ['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 2', ...hArc(SMALL), 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 1']),
  ];

  it('방언 셋 · 긴 호·반원·사분원·온원·나선·G18·G19·배율: 그 호만 있는 경고로 빼고, 코어가 빼는 정점 0 · 나머지 장면은 호 줄을 뺀 프로그램과 같다', () => {
    const bad: string[] = [];
    for (const c of BIG) {
      const r = run(c);
      // 호 줄(G2·G3 / Heidenhain C·CP)만 뺀 같은 프로그램
      const base = run({ ...c, text: c.text.replace(/^(?:G[23] |\d+ CP? ).*$/m, '') });
      if (!r.warnings.some((w) => w.includes(BAD))) bad.push(`${c.tag}: 경고 없음`);
      if (r.over !== 0) bad.push(`${c.tag}: 코어가 뺀 정점 ${r.over}`);
      if (!(r.bmax <= COORD_LIMIT)) bad.push(`${c.tag}: 장면 범위 ${r.bmax}`);
      // 시작점까지의 급속(1e14~1e15)이 남아 범위가 크므로 앞 10 mm 사각은 float32 정밀도로 뭉개진다(380차 셈) — 호 줄을 뺀 프로그램과 같은지로 본다
      if (r.bmax !== base.bmax || r.pts.length !== base.pts.length) bad.push(`${c.tag}: 장면이 호 줄을 뺀 프로그램과 다름(범위 ${r.bmax}/${base.bmax} · 정점 ${r.pts.length}/${base.pts.length})`);
      if (r.moves !== base.moves) bad.push(`${c.tag}: 이동 ${r.moves}(호 줄을 뺀 프로그램 ${base.moves})`);
    }
    expect(bad).toEqual([]);
  });

  it('한도 끝: 바깥 점이 꼭 1e15인 온원·반원(중심 0, 반지름 1e15)은 그대로 그린다 — 경고 0, 코어가 빼는 정점 0', () => {
    for (const c of [F('경계 온원', gArc({ c: [0, 0], r: 1e15, a0: 0, a1: 0, cw: true })), F('경계 반원', gArc({ c: [0, 0], r: 1e15, a0: 0, a1: 180, cw: false })), H('경계 온원', hArc({ c: [0, 0], r: 1e15, a0: 0, a1: 0, cw: true }))]) {
      const r = run(c);
      expect(r.warnings, c.tag).toEqual([]);
      expect(r.over, c.tag).toBe(0);
      expect(r.bmax, c.tag).toBe(1e15);
    }
  });

  it('정상 큰 호(반지름 1e5 mm 온원)는 바뀌지 않는다 — 경고 0, 범위 1e5', () => {
    for (const c of [F('정상', gArc(NORMAL)), S('정상', gArc(NORMAL)), H('정상', hArc(NORMAL))]) {
      const r = run(c);
      expect(r.warnings, c.tag).toEqual([]);
      expect(r.bmax, c.tag).toBe(1e5);
      expect(hasSquare(r.pts), c.tag).toBe(true);
    }
  });
});
