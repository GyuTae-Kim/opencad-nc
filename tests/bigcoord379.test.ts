/**
 * 379차: 32비트 실수 안이지만 나올 수 없는 큰 유한 좌표(1e17·1e20·1e30·±1e37 — 깨진 파일·변수·배율·원점 이동·극좌표 반지름)가 경로에 들어가
 * 장면이 통째로 비던 것. 해석기 좌표 한도(emitter.ts COORD_MAX)가 float32 최댓값(3.4e38)이라 그런 이동을 그대로 쌓았고, 장면은 범위 가운데를
 * 원점으로 두는데(scene.ts farOrigin) 코어는 |좌표| > 1e15(COORD_LIMIT) 정점을 범위·맞춤·그리기에서 빼므로 멀쩡한 이동까지 모두 빠졌다(해석 경고 없이).
 * 셈(.runtime 셈 도구 — 합성 입력 99): 범위 > 1e19 75 · 멀쩡한 이동 안 보임 78. 한도를 코어와 같은 1e15로 — 넘는 이동은 있는 경고로 알리고 그리지 않는다.
 * 모두 직접 만든 작은 합성 입력.
 */
import { describe, expect, it } from 'vitest';
import { COORD_LIMIT } from 'opencad-viewer3d/bounds';
import { languages, translate } from '../site/i18n.mjs';
import { parseForView } from '../src/app/payload';
import { COORD_MAX } from '../src/emitter';

const BAD = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const big = (exp: number): string => '1' + '0'.repeat(exp);
const sg = (s: string): string => (s.startsWith('-') ? s : '+' + s);
const VALUES: [string, string][] = [
  ['1e17', big(17)],
  ['1e20', big(20)],
  ['1e30', big(30)],
  ['1e37', big(37)],
  ['-1e37', '-' + big(37)],
];
const SQUARE = [
  [0, 0, -1],
  [10, 0, -1],
  [10, 10, -1],
  [0, 10, -1],
];
const SQ = ['G1 Z-1 F100', 'G1 X10', 'G1 Y10', 'G1 X0', 'G1 Y0', 'G0 Z5'];
const fanuc = (v: string[]): string => ['G21 G90 G17', 'G0 X0 Y0 Z5', ...SQ, ...v, 'G1 X5 Y5', 'M30'].join('\n') + '\n';
const siemens = (v: string[]): string => ['G17 G90 G71', 'G0 X0 Y0 Z5', ...SQ, ...v, 'G1 X5 Y5', 'M30'].join('\n') + '\n';
const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', 'L X+0 Y+0 Z+5 FMAX', 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX', ...v, 'L X+5 Y+5', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';

type Field = [string, (v: string) => string[], boolean?];
/** [칸 이름, 끼울 줄, 배율 칸(음수 배율은 다른 뜻이라 양수만)] */
const DIALECTS: { name: string; file: string; text: (v: string[]) => string; dialect?: 'fanuc' | 'siemens'; fields: Field[] }[] = [
  {
    name: 'Fanuc',
    file: 'v.nc',
    text: fanuc,
    dialect: 'fanuc',
    fields: [
      ['좌표 X', (v) => [`G1 X${v}. Y5`]],
      ['원호 중심 I', (v) => [`G2 X10 Y0 I${v}. J0`]],
      ['원호 반지름 R', (v) => [`G2 X10 Y0 R${v}.`]],
      ['변수 #1', (v) => [`#1=${v}.`, 'G1 X#1 Y5']],
      ['배율 G51 P', (v) => [`G51 X0 Y0 P${v}.`, 'G1 X5 Y5', 'G50'], true],
      ['원점 G92', (v) => [`G92 X${v}.`, 'G1 X5 Y5']],
      ['극좌표 G16', (v) => ['G16', `G1 X${v}. Y45`, 'G15']],
    ],
  },
  {
    name: 'Heidenhain',
    file: 'v.h',
    text: heid,
    fields: [
      ['좌표 L X', (v) => [`L X${sg(v)} Y+5`]],
      ['원 중심 CC', (v) => [`CC X${sg(v)} Y+0`, 'C X+10 Y+0 DR+']],
      ['Q 변수', (v) => [`Q1 = ${v}`, 'L X+Q1 Y+5']],
      ['배율 CYCL DEF 11', (v) => ['CYCL DEF 11.0 SCALING', `CYCL DEF 11.1 SCL ${v}`, 'L X+5 Y+5'], true],
      ['원점 CYCL DEF 7', (v) => ['CYCL DEF 7.0 DATUM SHIFT', `CYCL DEF 7.1 X${sg(v)}`, 'L X+5 Y+5']],
      ['극좌표 LP PR', (v) => ['CC X+0 Y+0', `LP PR${sg(v)} PA+45`]],
    ],
  },
  {
    name: 'Siemens',
    file: 'v.mpf',
    text: siemens,
    dialect: 'siemens',
    fields: [
      ['좌표 X', (v) => [`G1 X${v}. Y5`]],
      ['원호 중심 I', (v) => [`G2 X10 Y0 I${v}. J0`]],
      ['R 변수', (v) => [`R1=${v}.`, 'G1 X=R1 Y5']],
      ['배율 SCALE', (v) => [`SCALE X${v}. Y${v}.`, 'G1 X5 Y5'], true],
      ['원점 TRANS', (v) => [`TRANS X${v}.`, 'G1 X5 Y5']],
      ['극좌표 RP', (v) => ['G111 X0 Y0', `G1 RP=${v}. AP=45`]],
    ],
  },
];

/** 코어가 그리는 꼭짓점(세계 = 원점 + 위치): 원점이 항목을 한도 밖으로 옮기면 항목째, 한도 밖 정점은 하나씩 뺀다(코어 sceneissues 'placement'·'positions') */
function drawn(name: string, text: string, dialect?: 'fanuc' | 'siemens') {
  const r = parseForView(name, enc(text), dialect ? { dialect } : {});
  const L = COORD_LIMIT;
  const pts: number[][] = [];
  for (const it of [...r.scene.meshes, ...r.scene.lines, ...(r.scene.points ?? [])]) {
    const p = it.positions;
    const o = it.origin ?? [0, 0, 0];
    const ok = (i: number): boolean => [0, 1, 2].every((k) => p[i + k]! >= -L && p[i + k]! <= L);
    let inside = o.every((v) => Number.isFinite(v));
    for (let i = 0; i + 2 < p.length; i += 3) if (ok(i) && ![0, 1, 2].every((k) => Math.abs(o[k]! + p[i + k]!) <= L)) inside = false;
    if (!inside) continue;
    for (let i = 0; i + 2 < p.length; i += 3) if (ok(i)) pts.push([o[0]! + p[i]!, o[1]! + p[i + 1]!, o[2]! + p[i + 2]!]);
  }
  const b = r.scene.bounds;
  const bmax = b ? Math.max(...[...b.min, ...b.max].map((v) => Math.abs(v))) : 0;
  const warnings = (r.nc?.warnItems ?? []).map((w) => (typeof w === 'string' ? w : (w as { text: string }).text));
  return { pts, bmax, warnings, moves: r.nc?.moves.count ?? 0 };
}
const hasAll = (pts: number[][], want: number[][], s = 1): boolean =>
  want.every((e) => pts.some((d) => [0, 1, 2].every((k) => Math.abs(d[k]! - e[k]! * s) <= 0.01)));

describe('379차 나올 수 없는 큰 유한 좌표', () => {
  it('해석기 좌표 한도는 코어 좌표 한도(COORD_LIMIT 1e15)와 같다', () => {
    expect(COORD_MAX).toBe(COORD_LIMIT);
  });

  for (const d of DIALECTS)
    it(`${d.name}: 좌표·원호 중심·변수·배율·원점 이동·극좌표 반지름이 1e17~±1e37이면 그 이동만 알리고 빼며, 앞의 멀쩡한 이동은 그대로 보인다`, () => {
      const bad: string[] = [];
      for (const [field, f, scale] of d.fields)
        for (const [vn, v] of VALUES) {
          if (scale && v.startsWith('-')) continue;
          const r = drawn(d.file, d.text(f(v)), d.dialect);
          const tag = `${field} ${vn}`;
          if (!(r.bmax <= COORD_LIMIT)) bad.push(`${tag}: 장면 범위 ${r.bmax}`);
          if (!hasAll(r.pts, SQUARE)) bad.push(`${tag}: 앞 10 mm 사각이 안 보임`);
          // 434차: Heidenhain 배율 1e17~1e37은 설명서 입력 범위(0~99.999999) 밖이라 이동을 빼는 대신 그 배율만 무시하고 「지원하지 않음」으로 알림
          const want = d.name === 'Heidenhain' && scale ? '은(는) 지원하지 않음' : BAD;
          if (!r.warnings.some((w) => w.includes(want))) bad.push(`${tag}: 경고 없음`);
        }
      expect(bad).toEqual([]);
    });

  it('한도 끝: |좌표| 1e15는 그리고 1e15 + 1은 알린다 — 경고 글은 다른 언어로 옮겨진다', () => {
    const at = drawn('e.nc', fanuc([`G1 X${big(15)}. Y5`]), 'fanuc');
    expect(at.warnings.some((w) => w.includes(BAD))).toBe(false);
    expect(at.bmax).toBe(1e15);
    const over = drawn('e.nc', fanuc([`G1 X${big(15).slice(0, -1)}1. Y5`]), 'fanuc');
    expect(over.moves).toBe(at.moves - 1);
    const w = over.warnings.find((x) => x.includes(BAD))!;
    expect(w).toBeTruthy();
    const codes = languages.filter((l: { code: string }) => l.code !== 'ko').map((l: { code: string }) => l.code);
    for (const code of codes) expect(translate(w.replace(/^\d+번 줄: /, ''), code), code).not.toMatch(/[가-힣]/);
  });

  it('정상 큰 값(라우터 1e5 mm·인치 X4000·긴 선반 Z-5e4)은 바뀌지 않는다 — 경고 0, 멀쩡한 이동 보임', () => {
    const cases: [string, string, number, number[][], number][] = [
      ['k.nc', fanuc(['G0 X100000. Y60000.']), 1e5, SQUARE, 1],
      ['k.nc', ['G20 G90 G17', 'G0 X0 Y0 Z5', ...SQ, 'G0 X4000. Y2000.', 'M30'].join('\n') + '\n', 4000, SQUARE, 1],
      ['k.nc', 'G18 G21 G90 G95\nT0101\nG0 X100. Z5.\nG1 X80. Z0 F0.2\nG1 Z-50000.\nG0 X100.\nG0 Z5.\nM30\n', 5e4, [], 1],
      ['k.h', heid(['L X+100000 Y+60000 FMAX']), 1e5, SQUARE, 1],
      ['k.mpf', siemens(['G0 X100000. Y60000.']), 1e5, SQUARE, 1],
    ];
    for (const [name, text, bmax, want, s] of cases) {
      const r = drawn(name, text, name.endsWith('.mpf') ? 'siemens' : name.endsWith('.nc') ? 'fanuc' : undefined);
      expect(r.warnings.filter((w) => w.includes(BAD)), name).toEqual([]);
      expect(r.bmax, name).toBe(bmax);
      expect(hasAll(r.pts, want, s), name).toBe(true);
    }
  });
});
