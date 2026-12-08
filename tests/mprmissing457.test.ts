/**
 * MPR 가공 매크로의 위치·깊이 값이 빠지거나 빈 글일 때(457차).
 * BohrVert·UfluBohr·BohrHoriz·Nuten의 XA·YA·TI가 없거나 `TI=""`처럼 비면 해석기는 0으로 본다 — 판 모서리(X 0·Y 0)의 구멍, 깊이 0의 구멍.
 * 빠졌을 때 기계가 무엇을 하는지 근거가 없으므로 그림(0으로 봄)은 그대로 두고, 말없이 그리지 않게 「{0}에 {1} 값이 없어 0으로 봄」 알림을 붙인다.
 * 값이 있으면(0·식 포함) 이 알림은 0이다. Nuten 깊이는 TI가 없으면 ZA를 쓰므로 ZA가 있으면 알림 0.
 * 알림은 결과를 JSON 글로 펴서 그 원문이 나오는지(있음·0)로 센다 — 결과의 알림 목록 모양에 기대지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { parseMpr } from '../src/mpr';

type Params = Record<string, string | undefined>;
type Hole = { start: number[]; dir: number[]; depth: number };
type Op = { kind: string; macro: string; depth?: number; holes?: Hole[]; box?: { origin: number[]; w: number[] } };

const HEAD = `[H\nVERSION="4.0 Alpha"\nINCH="0"\n_BSX=600\n_BSY=400\n_BSZ=18\n\n<100 \\WerkStck\\\nLA="600"\nBR="400"\nDI="18"\n`;
/** 매크로 하나 — 값이 undefined인 낱말은 쓰지 않는다(빠진 낱말) */
const macro = (head: string, base: Params, over: Params): string => {
  const all: Params = { ...base, ...over };
  const lines = Object.entries(all)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}="${v}"\n`)
    .join('');
  return `${head}\n${lines}`;
};
const bohrVert = (o: Params = {}): string => macro('<102 \\BohrVert\\', { XA: '100', YA: '50', BM: 'LS', TI: '10', DU: '8', AN: '1', KO: '00' }, o);
const uflu = (o: Params = {}): string => macro('<104 \\UfluBohr\\', { XA: '120', YA: '60', BM: 'LS', TI: '6', DU: '5', AN: '1', KO: '00' }, o);
const bohrHoriz = (o: Params = {}): string =>
  macro('<103 \\BohrHoriz\\', { XA: '100', YA: '200', ZA: '9', BM: 'XP', TI: '30', DU: '8', AN: '1', KO: '00' }, o);
const nuten = (o: Params = {}): string => macro('<109 \\Nuten\\', { XA: '50', YA: '100', XE: '550', YE: '100', NB: '4', TI: '8', RK: 'NOWRK', KO: '00' }, o);
const parse = (...macros: string[]) => parseMpr(HEAD + macros.join('\n') + '!\n');

const msg = (name: string, key: string): string => `${name}에 ${key} 값이 없어 0으로 봄`;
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

describe('MPR 가공 매크로의 빠진·빈 위치·깊이 값(457차)', () => {
  it('BohrVert에 TI가 없으면 깊이 0 구멍(그림 그대로 — TI="0"과 같음)이고 TI 알림이 붙는다', () => {
    const miss = parse(bohrVert({ TI: undefined }));
    const zero = parse(bohrVert({ TI: '0' }));
    expect(op(miss, 'BohrVert').holes).toEqual(op(zero, 'BohrVert').holes);
    expect(op(miss, 'BohrVert').holes![0]!.depth).toBe(0);
    expect(seen(miss, msg('BohrVert', 'TI'))).toBeGreaterThan(0);
    expect(seen(zero, msg('BohrVert', 'TI'))).toBe(0);
  });

  it('BohrVert의 TI=""(빈 글)도 깊이 0 구멍에 같은 알림', () => {
    const r = parse(bohrVert({ TI: '' }));
    expect(op(r, 'BohrVert').holes![0]!.depth).toBe(0);
    expect(seen(r, msg('BohrVert', 'TI'))).toBeGreaterThan(0);
  });

  it('BohrVert에 XA가 없고 YA가 비면 판 모서리(0, 0)에 구멍을 그리고 낱말마다 알림 — 있는 TI는 알리지 않음', () => {
    const r = parse(bohrVert({ XA: undefined, YA: '' }));
    expect(op(r, 'BohrVert').holes![0]!.start).toEqual([0, 0, 18]);
    expect(seen(r, msg('BohrVert', 'XA'))).toBeGreaterThan(0);
    expect(seen(r, msg('BohrVert', 'YA'))).toBeGreaterThan(0);
    expect(seen(r, msg('BohrVert', 'TI'))).toBe(0);
  });

  it('UfluBohr도 TI가 없으면 깊이 0 구멍에 알림(매크로 이름은 파일 그대로)', () => {
    const r = parse(uflu({ TI: undefined }));
    expect(op(r, 'UfluBohr').holes![0]!.depth).toBe(0);
    expect(seen(r, msg('UfluBohr', 'TI'))).toBeGreaterThan(0);
  });

  it('BohrHoriz에 XA가 없고 TI가 비면 X 0·깊이 0으로 그리고 낱말마다 알림 — 있는 YA는 알리지 않음', () => {
    const r = parse(bohrHoriz({ XA: undefined, TI: '' }));
    const h = op(r, 'BohrHoriz').holes![0]!;
    expect(h.start[0]).toBe(0);
    expect(h.depth).toBe(0);
    expect(seen(r, msg('BohrHoriz', 'XA'))).toBeGreaterThan(0);
    expect(seen(r, msg('BohrHoriz', 'TI'))).toBeGreaterThan(0);
    expect(seen(r, msg('BohrHoriz', 'YA'))).toBe(0);
  });

  it('Nuten에 XA가 없으면 X 0에서 시작하는 홈에 알림, TI·ZA가 다 없으면 깊이 0에 TI 알림, ZA만 있으면 ZA 깊이로 알림 0', () => {
    const noXa = parse(nuten({ XA: undefined }));
    expect(op(noXa, 'Nuten').box!.origin[0]).toBe(0);
    expect(seen(noXa, msg('Nuten', 'XA'))).toBeGreaterThan(0);
    const noDepth = parse(nuten({ TI: undefined }));
    expect(op(noDepth, 'Nuten').depth).toBe(0);
    expect(seen(noDepth, msg('Nuten', 'TI'))).toBeGreaterThan(0);
    const za = parse(nuten({ TI: undefined, ZA: '5' }));
    expect(op(za, 'Nuten').depth).toBe(5);
    expect(seen(za, msg('Nuten', 'TI'))).toBe(0);
  });

  it('값이 다 있으면(0·식 포함) 이 알림은 0 — 가드', () => {
    const r = parse(bohrVert({ XA: '0', YA: '600/4' }), uflu(), bohrHoriz(), nuten({ TI: '0' }));
    expect(seen(r, '값이 없어 0으로 봄')).toBe(0);
    expect(op(r, 'BohrVert').holes![0]!.start).toEqual([0, 150, 18]);
  });
});
