/**
 * 440차 — Heidenhain 포켓·홈·보스 사이클(251·252·253·256·257)과 다듬질 사이클(212·213·214·215)에서 크기 Q218·Q219·지름 Q223이
 * 음수면 알림이 「크기(Q218·Q219)가 없음」·「지름(Q223)이 없음」(253은 「홈 크기(Q218·Q219)가 없거나 공구가 홈보다 큼」)이었다 —
 * 값은 있는데 음수라 그리지 않는 것이니 「없음」은 틀린 글. 같은 파일의 음수 알림 관례(435차 「피치원 지름이 음수(…)여서 …」·
 * 436차 「측면 여유 Q368이 음수(…)여서 0으로 읽음」)를 따라 「크기 Q218이 음수(…)여서 그리지 않음」 꼴로 알린다.
 * 그리는 동작은 바꾸지 않는다(음수는 지금처럼 그리지 않음 — 0과 같은 길). 0은 「없음」 그대로.
 * 근거: iTNC 530(340 49x-06) 사이클 프로그래밍 설명서 143쪽(251 Q218·Q219)·148쪽(252 Q223) 입력 범위 0~99999.9999.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const NAMES: Record<number, string> = {
  212: 'POCKET FINISHING',
  213: 'STUD FINISHING',
  214: 'CIRCULAR POCKET FINISHING',
  215: 'CIRCULAR STUD FINISHING',
  251: 'RECTANGULAR POCKET',
  252: 'CIRCULAR POCKET',
  253: 'SLOT MILLING',
  256: 'RECTANGULAR STUD',
  257: 'CIRCULAR STUD',
};
// 아홉 사이클이 읽는 Q를 한 줄에(각 사이클은 제 것만 읽음): 사각 60 × 20·모서리 5·원 지름 50·블랭크 70 × 30·지름 60·여유 Q221 1,
// 가운데 X20 Y10, 깊이 -4 한 층, 겹침 1
const QS =
  'Q215=0 Q218=60 Q219=20 Q220=5 Q221=1 Q223=50 Q222=60 Q424=70 Q425=30 Q224=0 Q374=0 Q367=0 Q216=+20 Q217=+10 Q368=0 Q207=500 Q351=+1 Q201=-4 Q202=4 Q206=150 Q200=2 Q203=+0 Q204=10 Q370=1';
const pgm = (n: number, over: Record<string, string>): string => {
  const qs = QS.split(' ').map((s) => {
    const k = s.split('=')[0]!;
    return k in over ? `${k}=${over[k]}` : s;
  });
  return `0 BEGIN PGM NS MM
1 TOOL DEF 1 L+0 R+3
2 TOOL CALL 1 Z S3000 F500
3 L X+20 Y+10 Z+50 R0 FMAX
4 CYCL DEF ${n} ${NAMES[n]} ~
${qs.map((s) => `    ${s}`).join(' ~\n')}
5 CYCL CALL
6 L Z+50 FMAX
7 END PGM NS MM
`;
};
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (n: number, over: Record<string, string> = {}) => {
  const p = parseHeidenhain(pgm(n, over));
  const path: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) path.push([p.moves.kind[i]!, ...Array.from(moveEnd(p.moves, i), r3)]);
  return { warns: (p.warningItems ?? []).map((w) => w.text), path };
};
type K = 'Q218' | 'Q219' | 'Q223';
const NEG = (n: number, k: K, v: string): string =>
  `CYCL DEF ${n}: ${k === 'Q223' ? '지름' : '크기'} ${k}${k === 'Q219' ? '가' : '이'} 음수(${v})여서 그리지 않음`;
const isSize = (w: string): boolean => /Q21[89]|Q223/.test(w);
const others = (ws: string[]): string[] => ws.filter((w) => !isSize(w));

const SQUARE = [251, 253, 256, 212, 213];
const ROUND = [252, 257, 214, 215];
const CASES: [number, K, string][] = [
  ...SQUARE.map((n): [number, K, string] => [n, 'Q218', '-40']),
  ...SQUARE.map((n): [number, K, string] => [n, 'Q219', '-20']),
  ...ROUND.map((n): [number, K, string] => [n, 'Q223', '-30']),
];

describe('440차 크기·지름 음수 — 「음수」 알림, 그림은 그대로', () => {
  for (const [n, k, v] of CASES) {
    it(`${n}: ${k}=${v}는 「음수」 알림 하나, 길은 ${k}=0과 같음(그리지 않음 — 전에는 「없음」 글)`, () => {
      const neg = run(n, { [k]: v });
      const zero = run(n, { [k]: '+0' });
      expect(neg.path).toEqual(zero.path);
      expect(neg.warns.filter(isSize)).toEqual([NEG(n, k, v)]);
      expect(neg.warns.some((w) => w.includes('없'))).toBe(false);
      expect(others(neg.warns)).toEqual(others(zero.warns));
    });
  }

  it('251: Q218·Q219가 둘 다 음수면 알림 둘(Q218 → Q219 차례)', () => {
    expect(run(251, { Q218: '-40', Q219: '-20' }).warns.filter(isSize)).toEqual([NEG(251, 'Q218', '-40'), NEG(251, 'Q219', '-20')]);
  });

  it('0은 「없음」 글 그대로(가드)', () => {
    for (const n of SQUARE) {
      const want = n === 253 ? 'CYCL DEF 253: 홈 크기(Q218·Q219)가 없거나 공구가 홈보다 큼' : `CYCL DEF ${n}: 크기(Q218·Q219)가 없음`;
      expect(run(n, { Q218: '+0' }).warns.filter(isSize), `${n}`).toEqual([want]);
    }
    for (const n of ROUND) expect(run(n, { Q223: '+0' }).warns.filter(isSize), `${n}`).toEqual([`CYCL DEF ${n}: 지름(Q223)이 없음`]);
  });

  it('양수는 「음수」 알림 없음, 포켓·홈·보스는 그림 있음(가드)', () => {
    for (const n of [...SQUARE, ...ROUND]) expect(run(n).warns.filter((w) => w.includes('음수')), `${n}`).toEqual([]);
    for (const n of [251, 252, 253, 256, 257]) expect(run(n).path.length, `${n}`).toBeGreaterThan(run(n, { Q218: '+0', Q223: '+0' }).path.length);
  });
});

// 사이클 275(트로코이드 홈)는 측면 여유 Q368·바닥 여유 Q369를 `Math.max(0, …)`로 읽어 음수면 경고 없이 0이었다 —
// 그림은 그대로(0으로 읽음) 두고 436차 포켓·홈·보스 사이클 꼴로 알린다(Q368은 436차 글 그대로).
const slot275 = (q368: string, q369: string): string => `0 BEGIN PGM T MM
1 BLK FORM 0.1 Z X+0 Y+0 Z-40
2 BLK FORM 0.2 X+100 Y+100 Z+0
3 TOOL DEF 1 L+0 R+3
4 TOOL CALL 1 Z S3000
5 L Z+100 R0 FMAX M3
6 CYCL DEF 14.0 CONTOUR
7 CYCL DEF 14.1 CONTOUR LABEL 10
8 CYCL DEF 275 TROCHOIDAL SLOT ~
${['Q215=+0', 'Q219=+10', `Q368=${q368}`, 'Q436=+2', 'Q207=+500', 'Q351=+1', 'Q201=-20', 'Q202=+5', 'Q206=+150', 'Q338=+0', 'Q385=+500', 'Q200=+2', 'Q203=+0', 'Q204=+50', 'Q366=+0', `Q369=${q369}`, 'Q439=+0'].map((s) => `  ${s}`).join(' ~\n')}
9 CYCL CALL
10 L Z+250 R0 FMAX M2
11 LBL 10
L X+20 Y+50
L X+80 Y+50
12 LBL 0
13 END PGM T MM
`;
const run275 = (q368: string, q369: string) => {
  const p = parseHeidenhain(slot275(q368, q369));
  const path: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) path.push([p.moves.kind[i]!, ...Array.from(moveEnd(p.moves, i), r3)]);
  return { warns: (p.warningItems ?? []).map((w) => w.text), path };
};
const W368 = 'CYCL DEF 275: 측면 여유 Q368이 음수(-0.5)여서 0으로 읽음';
const W369 = 'CYCL DEF 275: 바닥 여유 Q369가 음수(-0.5)여서 0으로 읽음';
const isAllow = (w: string): boolean => /Q36[89]/.test(w);

describe('440차 사이클 275 측면·바닥 여유 음수 — 0으로 읽고(그림 그대로) 알림', () => {
  for (const [q368, q369, want] of [
    ['-0.5', '+0', [W368]],
    ['+0', '-0.5', [W369]],
    ['-0.5', '-0.5', [W368, W369]],
  ] as [string, string, string[]][]) {
    it(`Q368=${q368} Q369=${q369}: 길은 둘 다 0과 같음, 알림 ${want.length}개(전에는 경고 없음)`, () => {
      const neg = run275(q368, q369);
      const zero = run275('+0', '+0');
      expect(zero.path.length).toBeGreaterThan(4);
      expect(neg.path).toEqual(zero.path);
      expect(neg.warns.filter(isAllow)).toEqual(want);
      expect(neg.warns.filter((w) => !isAllow(w))).toEqual(zero.warns);
    });
  }

  it('0과 양수는 여유 알림 없음, 양수면 다듬질 길이 더 있음(가드)', () => {
    for (const v of ['+0', '+0.5']) expect(run275(v, v).warns.filter(isAllow), v).toEqual([]);
    expect(run275('+0.5', '+0.5').path.length).toBeGreaterThan(run275('+0', '+0').path.length);
  });
});

describe('440차 새 알림 — 네 언어 한글 0', () => {
  it('알림을 옮기면 한글이 남지 않는다', () => {
    const ws = [NEG(251, 'Q218', '-40'), NEG(251, 'Q219', '-20'), NEG(252, 'Q223', '-30'), W368, W369];
    for (const l of LANGS) for (const w of ws) expect(translate(w, l), `${l} ${w}`).not.toMatch(/[가-힣]/);
    expect(ws.map((w) => translate(w, 'en'))).toEqual([
      'CYCL DEF 251: negative size Q218 (-40) — not drawn',
      'CYCL DEF 251: negative size Q219 (-20) — not drawn',
      'CYCL DEF 252: negative diameter Q223 (-30) — not drawn',
      'CYCL DEF 275: negative side allowance Q368 (-0.5) read as 0',
      'CYCL DEF 275: negative floor allowance Q369 (-0.5) read as 0',
    ]);
  });
});
