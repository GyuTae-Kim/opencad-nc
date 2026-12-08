/**
 * MPR 112 Tasche(사각 포켓)의 위치·깊이 값이 빠지거나 빈 글일 때(458차 — 457차 남은 일).
 * Tasche의 XA·YA(포켓 중심)·TI(깊이)가 없거나 `TI=""`처럼 비면 해석기는 0으로 본다 — 판 모서리(X 0·Y 0)가 중심인 포켓, 깊이 0의 포켓.
 * 457차 BohrVert·Nuten처럼 그림(0으로 봄)은 그대로 두고 「{0}에 {1} 값이 없어 0으로 봄」 알림을 붙인다(457차 원문 — 새 원문 0).
 * 값이 있으면(0 포함) 이 알림은 0이다. 크기(LA·BR)가 없을 때의 알림 「Tasche 크기(LA·BR)가 없음」은 그대로 두고, 목록의 깊이도 0이므로 TI 알림은 함께 붙는다.
 * 가드: 105 Konturfraesen·188 Easyedge에는 빠진 값을 0으로 보는 자리가 없다 — Konturfraesen은 ZA·TI가 없으면 윤곽 Z 그대로,
 * Easyedge는 DK가 없으면 두께를 두지 않는다. 그래서 「값이 없어 0으로 봄」 알림도 0이어야 한다.
 * 알림은 결과를 JSON 글로 펴서 그 원문이 나오는지(있음·0)로 센다 — 결과의 알림 목록 모양에 기대지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { parseMpr } from '../src/mpr';

type Params = Record<string, string | undefined>;
type Box = { origin: number[]; u: number[]; v: number[]; w: number[] };
type PathPoint = { x: number; y: number; z: number };
type Op = { kind: string; macro: string; depth?: number; box?: Box; path?: PathPoint[]; thickness?: number };

const HEAD = `[H\nVERSION="4.0 Alpha"\nINCH="0"\n_BSX=600\n_BSY=400\n_BSZ=18\n\n<100 \\WerkStck\\\nLA="600"\nBR="400"\nDI="18"\n`;
/** 판 외곽 윤곽 1(모든 점 Z 0) */
const OUTLINE = `]1\n$E0\nKP\nX=0\nY=400\nZ=0\n$E1\nKL\nX=600\nY=400\nZ=0\n$E2\nKL\nX=600\nY=0\nZ=0\n$E3\nKL\nX=0\nY=0\nZ=0\n$E4\nKL\nX=0\nY=400\nZ=0\n`;
/** 매크로 하나 — 값이 undefined인 낱말은 쓰지 않는다(빠진 낱말) */
const macro = (head: string, base: Params, over: Params): string => {
  const all: Params = { ...base, ...over };
  const lines = Object.entries(all)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}="${v}"\n`)
    .join('');
  return `${head}\n${lines}`;
};
const tasche = (o: Params = {}): string =>
  macro(
    '<112 \\Tasche\\',
    { XA: '100', YA: '100', LA: '60', BR: '40', WI: '0', TI: '10', ZT: '0', XY: '80', T_: '0', F_: 'STANDARD', DS: '1', KO: '00' },
    o,
  );
const kontur = (o: Params = {}): string => macro('<105 \\Konturfraesen\\', { EA: '1:0', EE: '1:4', RK: 'NOWRK', TI: '5', KO: '00' }, o);
const easyedge = (o: Params = {}): string => macro('<188 \\Easyedge\\', { MDA: 'TAN', MDE: 'TAN_AB', EA: '1:0', EE: '1:1', DK: '1', RI: '1' }, o);
const parse = (...macros: string[]) => parseMpr(HEAD + OUTLINE + macros.join('\n') + '!\n');

const msg = (name: string, key: string): string => `${name}에 ${key} 값이 없어 0으로 봄`;
const ANY_ZERO = '값이 없어 0으로 봄';
/** 결과에 그 알림 원문이 나오는 횟수(JSON 글로 폄) */
const seen = (part: unknown, text: string): number => JSON.stringify(part).split(text).length - 1;
/** 결과 안의 가공(글자 kind·macro를 가진 것)을 모은다 */
const opsOf = (part: unknown): Op[] => {
  const out: Op[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
    } else if (v !== null && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o['kind'] === 'string' && typeof o['macro'] === 'string') out.push(o as unknown as Op);
      else for (const x of Object.values(o)) walk(x);
    }
  };
  walk(part);
  return out;
};
const op = (part: unknown, name: string): Op => {
  const o = opsOf(part).find((x) => x.macro === name);
  expect(o, `${name} 가공`).toBeDefined();
  return o!;
};

describe('MPR 112 Tasche의 빠진·빈 위치·깊이 값(458차)', () => {
  it('Tasche에 TI가 없으면 깊이 0 포켓(그림 그대로 — TI="0"과 같음)이고 TI 알림이 붙는다', () => {
    const miss = parse(tasche({ TI: undefined }));
    const zero = parse(tasche({ TI: '0' }));
    expect(op(miss, 'Tasche').box).toEqual(op(zero, 'Tasche').box);
    expect(op(miss, 'Tasche').depth).toBe(0);
    expect(op(miss, 'Tasche').box!.w).toEqual([0, 0, 0]);
    expect(seen(miss, msg('Tasche', 'TI'))).toBeGreaterThan(0);
    expect(seen(zero, msg('Tasche', 'TI'))).toBe(0);
  });

  it('Tasche의 TI=""(빈 글)도 깊이 0 포켓에 같은 알림', () => {
    const r = parse(tasche({ TI: '' }));
    expect(op(r, 'Tasche').depth).toBe(0);
    expect(seen(r, msg('Tasche', 'TI'))).toBeGreaterThan(0);
  });

  it('Tasche에 XA가 없고 YA가 비면 판 모서리(0, 0)가 중심인 포켓을 그리고 낱말마다 알림 — 있는 TI는 알리지 않음', () => {
    const r = parse(tasche({ XA: undefined, YA: '' }));
    const zero = parse(tasche({ XA: '0', YA: '0' }));
    expect(op(r, 'Tasche').box).toEqual(op(zero, 'Tasche').box);
    expect(op(r, 'Tasche').box!.origin).toEqual([-30, -20, 8]);
    expect(seen(r, msg('Tasche', 'XA'))).toBeGreaterThan(0);
    expect(seen(r, msg('Tasche', 'YA'))).toBeGreaterThan(0);
    expect(seen(r, msg('Tasche', 'TI'))).toBe(0);
  });

  it('값이 모두 있으면(0 포함) Tasche 알림은 0이고 포켓 상자는 중심·깊이 그대로', () => {
    const r = parse(tasche());
    expect(op(r, 'Tasche').box!.origin).toEqual([70, 80, 8]);
    expect(op(r, 'Tasche').box!.w).toEqual([0, 0, 10]);
    expect(seen(r, ANY_ZERO)).toBe(0);
    const zero = parse(tasche({ XA: '0', YA: '0', TI: '0' }));
    expect(seen(zero, ANY_ZERO)).toBe(0);
  });

  it('크기(LA)가 없으면 이미 있는 크기 알림은 그대로이고, 목록 깊이도 0이므로 빠진 TI 알림이 함께 붙는다', () => {
    const r = parse(tasche({ LA: undefined, TI: undefined }));
    expect(op(r, 'Tasche').box).toBeUndefined();
    expect(seen(r, 'Tasche 크기(LA·BR)가 없음')).toBeGreaterThan(0);
    expect(seen(r, msg('Tasche', 'TI'))).toBeGreaterThan(0);
    expect(seen(r, msg('Tasche', 'XA'))).toBe(0);
  });

  it('가드: Konturfraesen은 ZA·TI가 없거나 비면 윤곽 Z 그대로(0으로 보지 않음)이고 「0으로 봄」 알림이 없다', () => {
    const withTi = parse(kontur());
    expect(op(withTi, 'Konturfraesen').path!.length).toBeGreaterThan(1);
    expect(op(withTi, 'Konturfraesen').path!.every((q) => q.z === 13)).toBe(true);
    for (const over of [{ TI: undefined }, { TI: '' }, { TI: undefined, ZA: '' }] as Params[]) {
      const r = parse(kontur(over));
      expect(op(r, 'Konturfraesen').path!.every((q) => q.z === 0)).toBe(true);
      expect(seen(r, ANY_ZERO)).toBe(0);
    }
  });

  it('가드: Easyedge는 DK가 없거나 비면 두께를 두지 않고(0이 아님) 「0으로 봄」 알림이 없다', () => {
    expect(op(parse(easyedge()), 'Easyedge').thickness).toBe(1);
    for (const over of [{ DK: undefined }, { DK: '' }] as Params[]) {
      const r = parse(easyedge(over));
      expect(op(r, 'Easyedge').thickness).toBeUndefined();
      expect(op(r, 'Easyedge').path!.length).toBeGreaterThan(1);
      expect(seen(r, ANY_ZERO)).toBe(0);
    }
  });
});
