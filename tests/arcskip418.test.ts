// 끝점이 넘쳐 그리지 않는 원호에 「호 반지름 R이 … 반원으로 그림」이 먼저 나오던 틀린 경고(418차 — 리드 첫 후보, 417차 곁 셈).
// 그리지 않는 이동에는 417차 원문 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」 하나만 남아야 한다.
// 멀쩡한 짧은 R 원호의 「반원으로 그림」은 그대로(대조).
// 고치기 전 코드로 9개 가운데 6 실패(Fanuc 5·Heidenhain 1 — 「반원으로 그림」과 그리지 않음이 한 줄에 함께), MPR KA는 판재 값 한도가 먼저 막아 0.
// 그리지 않음의 문턱은 비유한만이 아니라 화면 좌표 한도 COORD_MAX(1e15)·호가 지나는 범위라, 알림은 emitter `arcFits`(같은 문턱)가 참일 때만 낸다.
// NC 낱말에는 지수 꼴이 없어 1e308은 309자리 수로 쓴다(날 값은 유한 — 읽기의 Number.isFinite를 지난다).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import { parseMpr } from '../src/mpr';
import { makeSource } from '../src/text';

/** 1e308 */
const BIG = '1' + '0'.repeat(308);
/** MPR 머리(408차 mprarcr408 꼴) */
const MPR_HEAD = `[H\nVERSION="4.0 Alpha"\nINCH="0"\n<100 \\WerkStck\\\nLA="200"\nBR="100"\nDI="19"\n`;
const HALF = '호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림';
const SKIP = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';

const count = (warnings: string[], text: string): number => warnings.filter((w) => w.includes(text)).length;
const badText = (warnings: string[]): string[] => warnings.filter((w) => /NaN|Infinity/.test(w));

describe('넘쳐 그리지 않는 원호에는 「반원으로 그림」을 내지 않음(418차)', () => {
  it('Fanuc G91 R 원호 — 끝점이 2e308로 넘침', () => {
    const p = parseGcode(makeSource(['G90 G0 X' + BIG + ' Y0', 'G91 G2 X' + BIG + ' Y0 R1', 'G90 G1 X0 Y0 F100'].join('\n')));
    expect(count(p.warnings, HALF)).toBe(0);
    expect(count(p.warnings, SKIP)).toBe(1);
    expect(badText(p.warnings)).toEqual([]);
  });

  it('Fanuc G90 R 원호 — 두 끝점은 유한한데 거리가 넘침', () => {
    const p = parseGcode(makeSource(['G90 G0 X-' + BIG + ' Y0', 'G2 X' + BIG + ' Y0 R1', 'G1 X0 Y0 F100'].join('\n')));
    expect(count(p.warnings, HALF)).toBe(0);
    expect(count(p.warnings, SKIP)).toBe(1);
    expect(badText(p.warnings)).toEqual([]);
  });

  it('Fanuc 나선 R 원호 — 평면 두 점은 멀쩡하고 나선 축 Z만 넘침', () => {
    const p = parseGcode(makeSource(['G90 G0 X0 Y0 Z' + BIG, 'G91 G2 X10 Y0 Z' + BIG + ' R1', 'G90 G1 X0 Y0 Z0 F100'].join('\n')));
    expect({ half: count(p.warnings, HALF), skip: count(p.warnings, SKIP), bad: badText(p.warnings) }).toEqual({ half: 0, skip: 1, bad: [] });
  });

  it('MPR KA 원호 — 두 끝점은 유한한데 거리가 넘침', () => {
    const p = parseMpr(`${MPR_HEAD}]1\n$E0\nKP\nX=-${BIG}\nY=0\nZ=19\n\n$E1\nKA\nX=${BIG}\nY=0\nDS=0\nR=1\n!\n`);
    const a = p.contours[0]?.elements[1];
    const bad = [a?.arc?.cx, a?.arc?.cy, a?.arc?.sweep, a?.radius].filter((v) => v !== undefined && !Number.isFinite(v)).length;
    // 시험으로 보니 MPR은 판재 값 한도가 먼저 그 값을 막아(「값이 너무 큼」) 이 꼴이 나오지 않는다 — 가드로 둔다
    expect({ half: count(p.warnings, HALF), bad }).toEqual({ half: 0, bad: 0 });
    expect(p.warnings.some((w) => w.includes('값이 너무 큼(판재 값 한도 넘음)'))).toBe(true);
  });

  it('Fanuc R 원호 — 수는 유한하지만 끝점·중심이 화면 좌표 한도(1e15)를 넘음', () => {
    const p = parseGcode(makeSource(['G90 G0 X0 Y0', 'G2 X1' + '0'.repeat(16) + ' Y0 R1', 'G1 X0 Y0 F100'].join('\n')));
    expect({ half: count(p.warnings, HALF), skip: count(p.warnings, SKIP), bad: badText(p.warnings) }).toEqual({ half: 0, skip: 1, bad: [] });
  });

  it('Fanuc G68 회전 원호 — 프로그램 좌표는 한도 안이고 돌린 끝점만 한도를 넘음', () => {
    const p = parseGcode(makeSource(['G90 G0 X0 Y0', 'G68 X0 Y0 R45', 'G2 X9' + '0'.repeat(14) + ' Y9' + '0'.repeat(14) + ' R1', 'G69', 'G1 X0 Y0 F100'].join('\n')));
    expect({ half: count(p.warnings, HALF), skip: count(p.warnings, SKIP), bad: badText(p.warnings) }).toEqual({ half: 0, skip: 1, bad: [] });
  });

  it('Heidenhain CR 원호 — 증분 끝점이 2e308로 넘침', () => {
    const p = parseHeidenhain(
      makeSource(['0 BEGIN PGM T MM', '1 L X+' + BIG + ' Y+0 R0 FMAX', '2 CR IX+' + BIG + ' Y+0 R+1 DR+', '3 L X+0 Y+0 F100', '4 END PGM T MM'].join('\n')),
    );
    expect(count(p.warnings, HALF)).toBe(0);
    expect(count(p.warnings, SKIP)).toBe(1);
    expect(badText(p.warnings)).toEqual([]);
  });
});

describe('멀쩡한 짧은 R 원호는 그대로 「반원으로 그림」(대조)', () => {
  it('Fanuc', () => {
    const p = parseGcode(makeSource(['G90 G0 X0 Y0', 'G2 X10 Y0 R1 F100'].join('\n')));
    expect(count(p.warnings, HALF)).toBe(1);
    expect(count(p.warnings, SKIP)).toBe(0);
  });

  it('Heidenhain', () => {
    const p = parseHeidenhain(makeSource(['0 BEGIN PGM T MM', '1 L X+0 Y+0 R0 FMAX', '2 CR X+10 Y+0 R+1 DR+ F100', '3 END PGM T MM'].join('\n')));
    expect(count(p.warnings, HALF)).toBe(1);
    expect(count(p.warnings, SKIP)).toBe(0);
  });
});
