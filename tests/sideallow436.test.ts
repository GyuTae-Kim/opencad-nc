/**
 * 436차 — Heidenhain 포켓·홈·보스 사이클(251·252·253·254·256·257)의 측면 다듬질 여유 Q368이 음수면 부호 그대로 써서
 * 포켓·홈은 벽 밖까지 깎은 그림(다듬질 고리는 빠짐), 보스는 완성 크기보다 안쪽까지 깎은 그림이 되던 것을,
 * 같은 파일 사이클 275(Q368·Q369를 `Math.max(0, …)`로 읽음)처럼 0으로 읽고 알림(435차 Q244 꼴).
 * 근거: iTNC 530(340 49x-06) 사이클 프로그래밍 설명서 5.2절 RECTANGULAR POCKET(Cycle 251) 「Cycle parameters」 143쪽 —
 * Q368 「Finishing allowance in the working plane」 입력 범위 0~99999.9999(같은 쪽 Q218·Q219·Q220도 0~99999.9999).
 * 그대로 두는 것: Q368=0·양수는 바뀜 없음·경고 없음(양수면 251은 다듬질 고리가 더 있음).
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
// 여섯 사이클이 읽는 Q를 한 줄에(각 사이클은 제 것만 읽음): 사각 60 × 20·모서리 5·원 지름 50·블랭크 70 × 30·지름 60,
// 원호 홈 피치 원 지름 80·각 길이 90°·가운데 X20 Y10, 깊이 -4 한 층, 겹침 1
const QS =
  'Q215=0 Q218=60 Q219=20 Q220=5 Q223=50 Q222=60 Q424=70 Q425=30 Q224=0 Q374=0 Q367=0 Q216=+20 Q217=+10 Q375=80 Q376=0 Q248=90 Q377=1 Q378=0 Q207=500 Q351=+1 Q201=-4 Q202=4 Q206=150 Q200=2 Q203=+0 Q204=10 Q370=1';
const pgm = (n: number, q368: string): string => `0 BEGIN PGM SA MM
1 TOOL DEF 1 L+0 R+3
2 TOOL CALL 1 Z S3000 F500
3 L X+20 Y+10 Z+50 R0 FMAX
4 CYCL DEF ${n} ${NAMES[n]} ~
${[...QS.split(' '), `Q368=${q368}`].map((s) => `    ${s}`).join(' ~\n')}
5 CYCL CALL
6 L Z+50 FMAX
7 END PGM SA MM
`;
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (n: number, q368: string) => {
  const p = parseHeidenhain(pgm(n, q368));
  const path: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) path.push([p.moves.kind[i]!, ...Array.from(moveEnd(p.moves, i), r3)]);
  return { warns: (p.warningItems ?? []).map((w) => w.text), path };
};
const WARN = (n: number): string => `CYCL DEF ${n}: 측면 여유 Q368이 음수(-0.5)여서 0으로 읽음`;
const isQ368 = (w: string): boolean => w.includes('Q368');

describe('436차 측면 여유 Q368 음수 — 0으로 읽고 알림', () => {
  for (const n of [251, 252, 253, 254, 256, 257]) {
    it(`${n}: Q368=-0.5는 Q368=0과 같은 길(전에는 포켓·홈 벽 밖·보스 안쪽까지)`, () => {
      const neg = run(n, '-0.5');
      const zero = run(n, '+0');
      expect(zero.path.length).toBeGreaterThan(4);
      expect(neg.path).toEqual(zero.path);
      expect(neg.warns.filter(isQ368)).toEqual([WARN(n)]);
      expect(neg.warns.filter((w) => !isQ368(w))).toEqual(zero.warns);
    });
  }

  it('251 그림: 가장 바깥 공구 중심이 벽 안(X20 + 30 − 반지름 3 = 47 — 전에는 47.5)', () => {
    const xs = run(251, '-0.5').path.map((m) => m[1]!);
    expect(Math.max(...xs)).toBe(47);
  });

  it('0과 양수는 경고 없음, 양수면 251은 다듬질 고리가 더 있음(가드)', () => {
    for (const n of [251, 252, 253, 254, 256, 257])
      for (const v of ['+0', '+0.5']) expect(run(n, v).warns.filter(isQ368), `${n} ${v}`).toEqual([]);
    expect(run(251, '+0.5').path.length).toBeGreaterThan(run(251, '+0').path.length);
  });
});

describe('436차 새 알림 — 네 언어 한글 0', () => {
  it('알림을 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) expect(translate(WARN(251), l), l).not.toMatch(/[가-힣]/);
    expect(translate(WARN(251), 'en')).toBe('CYCL DEF 251: negative side allowance Q368 (-0.5) read as 0');
  });
});
