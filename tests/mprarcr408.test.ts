/**
 * 408차 — MPR 윤곽 원호(KA)의 R이 두 점 거리(현)의 절반보다 작으면 그런 원호는 없다(컨트롤러는 알람).
 * 전에는 `arcFrom`이 R을 말없이 현의 반으로 키워 반원으로 그렸다 — Fanuc(gcode.ts arcGeom)·Heidenhain CR(407차)처럼
 * 같은 원문 「호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림」으로 알린다(그림은 옛 동작 그대로 반원).
 * R이 현의 반과 같거나 반올림 차이만큼 작은 것(맞는 반원)·맞는 R·R 0(이미 「호 중심을 정할 수 없어」로 알림)은 그대로.
 */
import { describe, expect, it } from 'vitest';
import { parseMpr } from '../src/mpr';

const head = `[H\nVERSION="4.0 Alpha"\nINCH="0"\n<100 \\WerkStck\\\nLA="200"\nBR="100"\nDI="19"\n`;
const SMALL = '호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림';
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** (0,0)에서 (10,0)으로 가는 KA 하나 — 현 10, 현의 반 5 */
const ka = (r: string, ds = 0) => parseMpr(`${head}]1\n$E0\nKP\nX=0\nY=0\nZ=19\n\n$E1\nKA\nX=10\nY=0\nDS=${ds}\nR=${r}\n!\n`);
const small = (p: ReturnType<typeof parseMpr>): number => p.warnings.filter((w) => w.includes(SMALL)).length;

describe('MPR KA의 R이 현의 반보다 작으면 알림(408차)', () => {
  it('R3(현의 반 5보다 작음)은 알리고, 그림은 옛 동작 그대로 중심 (5,0) 반원', () => {
    const p = ka('3');
    expect(small(p)).toBe(1);
    const a = p.contours[0]!.elements[1]!;
    expect([r3(a.arc!.cx), r3(a.arc!.cy), r3(Math.abs(a.arc!.sweep)), r3(a.radius!)]).toEqual([5, 0, r3(Math.PI), 5]);
  });

  it('음수 R(큰 호 고르기)·반시계도 작으면 알림', () => {
    expect(small(ka('-3'))).toBe(1);
    expect(small(ka('2', 1))).toBe(1);
  });

  it('R이 현의 반과 같거나(반원) 반올림 차이만큼만 작으면 알리지 않음', () => {
    expect(small(ka('5'))).toBe(0);
    expect(small(ka('4.9999'))).toBe(0);
  });

  it('맞는 R은 알리지 않고 그 반지름 그대로', () => {
    const p = ka('10');
    expect(small(p)).toBe(0);
    expect(r3(p.contours[0]!.elements[1]!.radius!)).toBe(10);
  });

  it('R 0은 이 글이 아니라 이미 있는 「호 중심을 정할 수 없어 직선으로 그림」', () => {
    const p = ka('0');
    expect(small(p)).toBe(0);
    expect(p.warnings.some((w) => w.includes('호 중심을 정할 수 없어 직선으로 그림'))).toBe(true);
  });
});
