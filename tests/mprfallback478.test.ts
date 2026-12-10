/**
 * 478차 — MPR 윤곽 호(KA)의 대신 그리기 알림과 넘친 좌표(가드).
 * G-code는 끝점이 1e15를 넘어 그리지 않는 이동에서 「~로 그림」 대신 그리기 알림을 내지 않는다(420·421·423·474·475·477차 —
 * 「그리지 않음」과 함께 뜨던 모순). MPR도 같은지 셌다: MPR에는 「그리지 않음」 길이 없다 — 윤곽 요소 값은 판재 값 한도
 * (`PANEL_VALUE_MAX` 1e7 — 53차)를 넘으면 「값이 너무 큼」으로 알리고 앞 값으로 바꿔 그 바뀐 끝점으로 그린다. 그래서 대신 그리기 알림은
 * 실제로 그린 요소를 따른다(길이 0이 되면 「호 중심을 정할 수 없어」, 아니면 R 판정 그대로) — 모순 알림이 아니므로 그대로 굳힌다.
 * 490차(사용자 결정 12-10 — 같은 까닭 둘 0): 넘친 X·Y가 앞 값으로 바뀌어 길이 0이 된 호는 「값이 너무 큼」 하나만 — 「호 중심」을 겹쳐 내지 않는다
 * (아래 ㉠ 길이 0·㉡ 요소 1의 기대를 바꿈; 진짜 앱 꼴은 tests/app/decisions490.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { PANEL_TOO_BIG } from '../src/expr';
import { parseMpr } from '../src/mpr';
import { mprToScene } from '../src/scene';

const head = `[H\nVERSION="4.0 Alpha"\nINCH="0"\n<100 \\WerkStck\\\nLA="200"\nBR="100"\nDI="19"\n`;
const SMALL = '호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림';
const NOCENTER = '호 중심을 정할 수 없어 직선으로 그림';
/** 1e16 — G-code가 그리지 않는 한도(1e15)도, 판재 값 한도(1e7)도 넘는 값 */
const BIG = '10000000000000000';
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** 꼴: ㉠ R이 현의 반보다 작음(R3) ㉡ 호 중심을 정할 수 없음(R0) */
const KINDS: { name: string; r: string; note: string }[] = [
  { name: '㉠ R이 절반보다 작음', r: '3', note: SMALL },
  { name: '㉡ 호 중심을 정할 수 없음', r: '0', note: NOCENTER },
];
/** (0,0)에서 (x,y)로 가는 KA 하나 */
const one = (x: string, r: string, y = '0') => parseMpr(`${head}]1\n$E0\nKP\nX=0\nY=0\nZ=19\n\n$E1\nKA\nX=${x}\nY=${y}\nDS=0\nR=${r}\n!\n`);
/** 넘친 KA 뒤 KL로 (0,0)에 돌아와 한도 안 같은 꼴 KA(10,0) — 요소 3 */
const after = (r: string) =>
  parseMpr(`${head}]1\n$E0\nKP\nX=0\nY=0\nZ=19\n\n$E1\nKA\nX=${BIG}\nY=0\nDS=0\nR=${r}\n\n$E2\nKL\nX=0\nY=0\n\n$E3\nKA\nX=10\nY=0\nDS=0\nR=${r}\n!\n`);
type Part = ReturnType<typeof parseMpr>;
/** 그 알림이 난 횟수(같은 글은 한 항목의 count — 윤곽·요소 번호가 든 글은 항목마다) */
const times = (p: Part, note: string): number => (p.warningItems ?? []).filter((w) => w.text.includes(note)).reduce((n, w) => n + w.count, 0);
const notDrawn = (ws: readonly string[]): number => ws.filter((w) => w.includes('그리지 않음')).length;
const tooBig = (ws: readonly string[]): number => ws.filter((w) => w.includes(` X 식 "${BIG}"`) && w.includes(PANEL_TOO_BIG)).length;

describe('MPR 윤곽 호의 대신 그리기 알림과 넘친 좌표(478차 — 가드)', () => {
  it.each(KINDS)('$name — 한도 안(10)은 알림 한 번', ({ r, note }) => {
    const p = one('10', r);
    expect(times(p, note)).toBe(1);
    expect(notDrawn(p.warnings)).toBe(0);
  });

  it.each(KINDS)('$name — 넘친 X는 「값이 너무 큼」으로 알리고 앞 값 0으로 그림(「그리지 않음」 길 없음 — 해석·그리기 모두 0)', ({ r }) => {
    const p = one(BIG, r);
    expect(p.contours[0]!.elements[1]!.x).toBe(0);
    expect(tooBig(p.warnings)).toBe(1);
    expect(notDrawn(p.warnings)).toBe(0);
    const s = mprToScene(p).warnings ?? [];
    expect(tooBig(s)).toBe(1);
    expect(notDrawn(s)).toBe(0);
  });

  it('㉠ 넘친 X·Y 0 — 바뀐 끝점이 시작점과 같아(길이 0) 「반원」도 「호 중심」도 아니고 「값이 너무 큼」 하나(490차)', () => {
    const p = one(BIG, '3');
    expect(times(p, SMALL)).toBe(0);
    expect(times(p, NOCENTER)).toBe(0);
    expect(tooBig(p.warnings)).toBe(1);
    expect(p.contours[0]!.elements[1]!.arc).toBeUndefined();
  });

  it('㉠ 넘친 X·Y 10 — 바뀐 끝점 (0,10)으로 반원(중심 (0,5))을 그리고 「반원」 알림 한 번', () => {
    const p = one(BIG, '3', '10');
    const a = p.contours[0]!.elements[1]!;
    expect([r3(a.x), r3(a.y)]).toEqual([0, 10]);
    expect([r3(a.arc!.cx), r3(a.arc!.cy), r3(a.radius!)]).toEqual([0, 5, 5]);
    expect(times(p, SMALL)).toBe(1);
    expect(tooBig(p.warnings)).toBe(1);
    expect(notDrawn(p.warnings)).toBe(0);
  });

  it('㉠ 넘친 요소 뒤 한도 안 같은 꼴 요소 3도 반원(중심 (5,0))·「반원」 알림 그대로', () => {
    const p = after('3');
    const a = p.contours[0]!.elements[3]!;
    expect([r3(a.arc!.cx), r3(a.arc!.cy)]).toEqual([5, 0]);
    expect(times(p, SMALL)).toBe(1);
    expect(notDrawn(p.warnings)).toBe(0);
  });

  it('㉡ 넘친 요소 뒤 한도 안 같은 꼴 요소 3은 「호 중심을 정할 수 없어」 그대로(490차부터 길이 0이 된 요소 1은 「값이 너무 큼」 하나 — 한 번)', () => {
    const p = after('0');
    expect(times(p, NOCENTER)).toBe(1);
    expect(p.warnings.some((w) => w.includes(`요소 3: ${NOCENTER}`))).toBe(true);
    expect(notDrawn(p.warnings)).toBe(0);
  });
});
