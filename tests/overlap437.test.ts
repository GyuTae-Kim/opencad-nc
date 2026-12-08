/**
 * 437차 — Heidenhain 포켓·보스 사이클(251·252·256·257)의 겹침 계수 Q370이 1.414를 넘으면 그대로 써서
 * 고리 간격(공구 지름 × Q370)이 공구 지름보다 커져 고리 사이에 깎지 않은 줄이 남은 그림이 되던 것을,
 * 같은 줄이 이미 하던 「0 이하면 1」처럼 1로 읽고 알림(434차 SCL 범위 밖 꼴·436차 Q368 알림 꼴).
 * 근거: iTNC 530(340 49x-06) 사이클 프로그래밍 설명서 — 251 145쪽·252 149쪽·256 163쪽(5.6절)·257 167쪽
 * Q370 「Q370 x tool radius = stepover factor k」 입력 범위 0.1~1.414.
 * 그대로 두는 것: 범위 안 값(0.5·1.414)과 0.1 밑(이동 한도 시험이 쓰는 길) — 알림 없음. 253·254는 같은 판 설명서에
 * Q370이 없어(253 154쪽 5.4절) 근거가 서지 않으므로 그대로.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const NAMES: Record<number, string> = {
  251: 'RECTANGULAR POCKET',
  252: 'CIRCULAR POCKET',
  253: 'SLOT MILLING',
  254: 'CIRCULAR SLOT',
  256: 'RECTANGULAR STUD',
  257: 'CIRCULAR STUD',
};
// 여섯 사이클이 읽는 Q를 한 줄에(각 사이클은 제 것만 읽음): 사각 60 × 40·모서리 5·원 지름 50·블랭크 90 × 60·지름 90,
// 원호 홈 피치 원 지름 80·각 길이 90°·가운데 X20 Y10, 깊이 -4 한 층, 여유 0 — 공구 반지름 3이라 고리가 여럿
const QS =
  'Q215=0 Q218=60 Q219=40 Q220=5 Q223=50 Q222=90 Q424=90 Q425=60 Q224=0 Q374=0 Q367=0 Q216=+20 Q217=+10 Q375=80 Q376=0 Q248=90 Q377=1 Q378=0 Q368=0 Q207=500 Q351=+1 Q201=-4 Q202=4 Q206=150 Q200=2 Q203=+0 Q204=10';
const pgm = (n: number, q370: string): string => `0 BEGIN PGM OV MM
1 TOOL DEF 1 L+0 R+3
2 TOOL CALL 1 Z S3000 F500
3 L X+20 Y+10 Z+50 R0 FMAX
4 CYCL DEF ${n} ${NAMES[n]} ~
${[...QS.split(' '), `Q370=${q370}`].map((s) => `    ${s}`).join(' ~\n')}
5 CYCL CALL
6 L Z+50 FMAX
7 END PGM OV MM
`;
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (n: number, q370: string) => {
  const p = parseHeidenhain(pgm(n, q370));
  const path: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) path.push([p.moves.kind[i]!, ...Array.from(moveEnd(p.moves, i), r3)]);
  return { warns: (p.warningItems ?? []).map((w) => w.text), path };
};
const WARN = (n: number, v: string): string => `CYCL DEF ${n}: 겹침 계수 Q370이 1.414를 넘어(${v}) 1로 읽음`;
const isQ370 = (w: string): boolean => w.includes('Q370');

describe('437차 겹침 계수 Q370이 1.414를 넘음 — 1로 읽고 알림', () => {
  for (const n of [251, 252, 256, 257]) {
    it(`${n}: Q370=3은 Q370=1과 같은 길(전에는 고리 간격이 공구 지름의 세 배)`, () => {
      const big = run(n, '3');
      const one = run(n, '1');
      expect(one.path.length).toBeGreaterThan(4);
      expect(big.path).toEqual(one.path);
      expect(big.warns.filter(isQ370)).toEqual([WARN(n, '3')]);
      expect(big.warns.filter((w) => !isQ370(w))).toEqual(one.warns);
    });
  }

  it('252 그림: 가운데에서 가장 가까운 고리 점이 공구 지름(6) 안(전에는 가운데와 첫 고리 사이가 안 깎인 그림)', () => {
    const near = Math.min(
      ...run(252, '3')
        .path.map((m) => Math.hypot(m[1]! - 20, m[2]! - 10))
        .filter((d) => d > 1e-6),
    );
    expect(near).toBeLessThanOrEqual(6);
  });

  it('범위 안(0.5·1.414)과 0.1 밑(0.05)은 알림 없음, 1.414는 1과 다른 길(가드)', () => {
    for (const n of [251, 252, 256, 257])
      for (const v of ['0.5', '1.414', '0.05']) expect(run(n, v).warns.filter(isQ370), `${n} ${v}`).toEqual([]);
    expect(run(251, '1.414').path).not.toEqual(run(251, '1').path);
  });

  it('253·254는 같은 판 설명서에 Q370이 없어 그대로 — 알림 없음(가드)', () => {
    for (const n of [253, 254]) expect(run(n, '3').warns.filter(isQ370), String(n)).toEqual([]);
  });
});

describe('437차 새 알림 — 네 언어 한글 0', () => {
  it('알림을 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) expect(translate(WARN(251, '3'), l), l).not.toMatch(/[가-힣]/);
    expect(translate(WARN(251, '3'), 'en')).toBe('CYCL DEF 251: path overlap factor Q370 (3) above 1.414, read as 1');
  });
});
