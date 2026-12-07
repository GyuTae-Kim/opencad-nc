/**
 * 407차: 원호 치수의 스키마 밖 값 — R 0, 현의 반보다 작은 R(컨트롤러는 알람), 중심 = 시작점(I·J 모두 0),
 * 끝점 = 시작점인 R 원호가 경고 없이 반원·직선·다른 원으로 바뀌는 자리.
 * 첫 셈: Fanuc 꼴(gcode.ts arcGeom — Fanuc·Haas·Okuma·ISO·Mach3·Siemens CR=)은 넷 모두 이미 알린다.
 * Heidenhain CR(heidenhain.ts circleR)은 R이 현의 반보다 작으면(R+0 포함) 반지름을 현의 반으로 올려
 * 경고 없이 반원으로 그렸다(셈 1) — Fanuc 꼴과 같은 원문으로 알린다(그림은 그대로 반원).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';

type D = 'fanuc' | 'haas' | 'okuma' | 'iso' | 'mach3' | 'siemens' | 'heidenhain';
const ISO: readonly D[] = ['fanuc', 'haas', 'okuma', 'iso', 'mach3'];
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);

const HALF = '호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림';
const ZERO = '원호 반지름이 0 — 직선으로 그림';
const FULL_R = 'R 방식으로는 완전한 원을 만들 수 없음 — 직선으로 그림';
const FULL_CR = 'CR로는 완전한 원을 만들 수 없음';

const prog = (d: D, arc: string[]): string => {
  if (d === 'heidenhain') {
    const head = ['BEGIN PGM A MM', 'TOOL CALL 1 Z S5000', 'L X+0 Y+0 Z+5 R0 FMAX', 'L Z-1 F100'];
    const all = [...head, ...arc, 'L Z+5 FMAX', 'END PGM A MM'];
    return all.map((b, i) => `${i === all.length - 1 ? 99 : i} ${b}`).join('\n') + '\n';
  }
  const head = d === 'siemens' ? ['G90 G17 G71'] : [...(d === 'okuma' ? ['(OKUMA OSP)'] : []), 'G90 G17 G21'];
  return [...head, 'G0 X0 Y0 Z5', 'G1 Z-1 F100', ...arc, 'G0 Z5', 'M30'].join('\n') + '\n';
};
const view = (d: D, arc: string[]) => {
  const name = d === 'heidenhain' ? 'v.h' : d === 'siemens' ? 'v.mpf' : 'v.nc';
  const opts = d === 'heidenhain' ? {} : { dialect: d === 'okuma' ? 'fanuc' : d };
  const r = parseForView(name, new TextEncoder().encode(prog(d, arc)), opts as never);
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};
/** 그 원문이 꼭 한 번 */
const once = (warns: string[], msg: string, tag: string): void => {
  expect(warns.filter((w) => w === msg), `${tag}\n${warns.join('\n')}`).toHaveLength(1);
};

describe('407차 — Heidenhain CR의 현의 반보다 작은 R(고침)', () => {
  it('CR R+0·R+5(현 20)는 반원으로 그리고 Fanuc 꼴과 같은 원문으로 알림', () => {
    for (const R of ['R+0', 'R+5', 'R-5']) {
      const a = view('heidenhain', [`CR X+20 Y+0 ${R} DR-`]);
      once(a.warns, HALF, R);
    }
  });
  it('그림은 그대로 — R+5는 R+10(현의 반, 알림 없음)과 같은 반원', () => {
    const small = view('heidenhain', ['CR X+20 Y+0 R+5 DR-']);
    const half = view('heidenhain', ['CR X+20 Y+0 R+10 DR-']);
    expect(small.box).toEqual(half.box);
    expect(half.warns).not.toContain(HALF);
  });
  it('허용 오차 안(현의 반보다 아주 조금 작음)은 알리지 않음', () => {
    const a = view('heidenhain', ['CR X+20 Y+0 R+9.99999 DR-']);
    expect(a.warns).not.toContain(HALF);
  });
});

describe('407차 — 이미 알리는 자리(가드)', () => {
  it('Fanuc·Haas·Okuma·ISO·Mach3: R 0·작은 R·I0 J0·끝점 = 시작점 R', () => {
    for (const d of ISO) {
      once(view(d, ['G2 X20 Y0 R0']).warns, HALF, `${d} R0`);
      once(view(d, ['G2 X20 Y0 R5']).warns, HALF, `${d} R5`);
      once(view(d, ['G2 X20 Y0 I0 J0']).warns, ZERO, `${d} I0 J0`);
      once(view(d, ['G2 X0 Y0 R10']).warns, FULL_R, `${d} 끝점 = 시작점`);
    }
  });
  it('Siemens CR=: 0·작은 값·끝점 = 시작점', () => {
    once(view('siemens', ['G2 X20 Y0 CR=0']).warns, HALF, 'CR=0');
    once(view('siemens', ['G2 X20 Y0 CR=5']).warns, HALF, 'CR=5');
    once(view('siemens', ['G2 X20 Y0 I0 J0']).warns, ZERO, 'I0 J0');
    once(view('siemens', ['G2 X0 Y0 CR=10']).warns, FULL_R, '끝점 = 시작점');
  });
  it('Heidenhain: CC = 시작점인 C·끝점 = 시작점인 CR', () => {
    once(view('heidenhain', ['CC X+0 Y+0', 'C X+20 Y+0 DR-']).warns, ZERO, 'CC = 시작점');
    once(view('heidenhain', ['CR X+0 Y+0 R+10 DR-']).warns, FULL_CR, 'CR 끝점 = 시작점');
  });
});
