/**
 * 441차 — Heidenhain 정면 밀링 사이클 232의 겹침 계수 Q370이 설명서 입력 상한 1.9999를 넘으면 그대로 써서
 * 줄 간격 상한(Q370 × 공구 반지름 — 439차)이 공구 지름보다 커져 줄 사이에 깎지 않은 띠가 남은 그림이 되던 것을,
 * 437차 251·252·256·257 꼴(1.414를 넘으면 1로 읽고 알림)대로 1로 읽고 알림.
 * 근거: iTNC 530(340 49x-06) 사이클 프로그래밍 설명서 266쪽 232 Q370 「Max. path overlap factor」 —
 * 「Input range 0.1 to 1.9999」.
 * 그대로 두는 것: 범위 안 값(1.5·1.9999)과 0.1 밑(0.05) — 알림 없음. 같은 쪽의 「공구 표 R2가 있으면 넘김 간격을 줄임」은
 * 이 앱이 공구 표 R2를 읽지 않아(공구 모형에 지름·반지름만) 그대로.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const pgm = (q370: string): string => `0 BEGIN PGM FS MM
1 TOOL DEF 1 L+0 R+5
2 TOOL CALL 1 Z S3000 F500
3 L Z+50 R0 FMAX
4 CYCL DEF 232 FACE MILLING ~
${[
  'Q389=0',
  'Q225=+0',
  'Q226=+0',
  'Q227=+0',
  'Q386=-1',
  'Q218=100',
  'Q219=30',
  'Q202=1',
  `Q370=${q370}`,
  'Q200=2',
  'Q204=50',
]
  .map((s) => `    ${s}`)
  .join(' ~\n')}
5 CYCL CALL
6 END PGM FS MM
`;
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (q370: string) => {
  const p = parseHeidenhain(pgm(q370));
  const path: number[][] = [];
  const ys = new Set<number>();
  for (let i = 0; i < p.moves.count; i++) {
    const e = Array.from(moveEnd(p.moves, i), r3);
    path.push([p.moves.kind[i]!, ...e]);
    // 바닥(Z-1)에서 지나는 줄의 Y
    if (Math.abs(e[2]! + 1) < 1e-6) ys.add(e[1]!);
  }
  return { warns: (p.warningItems ?? []).map((w) => w.text), path, rows: [...ys].sort((a, b) => a - b) };
};
const WARN = (v: string): string => `CYCL DEF 232: 겹침 계수 Q370이 1.9999를 넘어(${v}) 1로 읽음`;
const isQ370 = (w: string): boolean => w.includes('Q370');

describe('441차 232 겹침 계수 Q370이 1.9999를 넘음 — 1로 읽고 알림', () => {
  it('Q370 3의 줄 사이가 공구 지름(10) 안 — 범위 밖 값이 줄 간격 상한을 지름보다 크게 하지 않음', () => {
    const ys = run('3').rows;
    expect(Math.max(...ys.slice(1).map((y, i) => y - ys[i]!))).toBeLessThanOrEqual(10);
  });

  it('Q370 3·2.5는 Q370 1과 같은 길에 알림 한 번', () => {
    const one = run('1');
    expect(one.rows).toEqual([0, 5, 10, 15, 20, 25, 30]);
    for (const v of ['3', '2.5']) {
      const big = run(v);
      expect(big.path, v).toEqual(one.path);
      expect(big.warns.filter(isQ370), v).toEqual([WARN(v)]);
      expect(big.warns.filter((w) => !isQ370(w)), v).toEqual(one.warns);
    }
  });

  it('범위 안 1.5·1.9999와 0.1 밑 0.05는 알림 없음 — 437차 포켓 상한 1.414와 다름(가드)', () => {
    for (const v of ['1.5', '1.9999', '0.05']) expect(run(v).warns.filter(isQ370), v).toEqual([]);
    expect(run('1.9999').rows).toEqual([0, 7.5, 15, 22.5, 30]);
    expect(run('1.5').rows).toEqual([0, 7.5, 15, 22.5, 30]);
  });
});

describe('441차 새 알림 — 네 언어 한글 0', () => {
  it('알림을 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) expect(translate(WARN('3'), l), l).not.toMatch(/[가-힣]/);
    expect(translate(WARN('3'), 'en')).toBe('CYCL DEF 232: path overlap factor Q370 (3) above 1.9999, read as 1');
  });
});
