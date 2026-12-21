/**
 * MPR 가공 매크로의 위치·깊이 값이 빠지거나 빈 글일 때(457차).
 * BohrVert·UfluBohr·BohrHoriz·Nuten의 XA·YA·TI가 없거나 `TI=""`처럼 비면 해석기는 0으로 본다 — 판 모서리(X 0·Y 0)의 구멍, 깊이 0의 구멍.
 * 빠졌을 때 기계가 무엇을 하는지 근거가 없으므로 그림(0으로 봄)은 그대로 두고, 말없이 그리지 않게 「{0}에 {1} 값이 없어 0으로 봄」 알림을 붙인다.
 * 값이 있으면(0·식 포함) 이 알림은 0이다. Nuten 깊이는 TI가 없으면 ZA를 쓰므로 ZA가 있으면 알림 0.
 * 알림은 결과를 JSON 글로 펴서 그 원문이 나오는지(있음·0)로 센다 — 결과의 알림 목록 모양에 기대지 않는다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMpr } from '../src/mpr';
import { mprToScene } from '../src/scene';
import { translate } from '../site/i18n.mjs';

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

/**
 * 554차: 지름(DU) 없이 공구 번호(TNO)로 뚫는 woodWOP 구멍. 실제 파일 훑기(17곳 · 9,646개)에서 BohrVert 6개(2개 파일 — `TNO="11"`·`"28"`, `BM="LS"`, DU 없음)가
 * 「BohrVert 지름(DU)이 0」 알림과 함께 3D 보기에서 통째로 빠졌다(장면이 지름 0 구멍을 그리지 않음 — 원기둥·중심 점·범위 모두 없음).
 * 같은 훑기의 나머지 BohrVert·UfluBohr·BohrHoriz 29,943개는 모두 DU가 있고 TNO가 없어, DU와 TNO는 「지름으로 고름」과 「공구 번호로 고름」의 두 꼴로 본다.
 * 결정(554차 — 541차 113 아래쪽 윤곽 「공구 지름은 파일에 없어(TNO만) 선으로」와 같은 원칙: 파일에 없는 크기는 지어내지 않음): 구멍 축(들어가는 점 → 깊이)을 선으로,
 * 들어가는 점을 구멍 중심 점으로 그리고 알림 글은 그 뜻대로. TNO가 없거나 기본값(STANDARD)이면 전과 같음. BohrHoriz는 DU가 0이어도 말없이 빠졌다 — 같은 두 알림.
 */
describe('지름(DU) 대신 공구 번호(TNO)로 뚫는 구멍(554차)', () => {
  const HANGUL = /[가-힣]/;
  const LANGS = ['en', 'de', 'ja', 'zh-CN'] as const;
  const KEY = '{0}: 지름(DU) 대신 공구 T{1} — 공구 지름을 몰라 구멍 축만 선으로 그림';
  const byTool = (name: string, t: number): string => `${name}: 지름(DU) 대신 공구 T${t} — 공구 지름을 몰라 구멍 축만 선으로 그림`;
  type Line = { id: string; group?: string; positions: ArrayLike<number>; segmentIds?: ArrayLike<number> };
  const scene = (part: ReturnType<typeof parse>, o: { disabled?: boolean } = {}) => mprToScene(part, o);
  const segs = (l: Line | undefined): number[][] => {
    const out: number[][] = [];
    if (!l) return out;
    for (let i = 0; i < l.positions.length; i += 6) out.push(Array.from({ length: 6 }, (_, k) => Math.round(l.positions[i + k]! * 1000) / 1000 + 0));
    return out;
  };
  const lineOf = (s: ReturnType<typeof scene>, id: string): Line | undefined => s.lines.find((l) => l.id === id) as Line | undefined;
  /** 그 원문 알림이 난 횟수(경고 항목의 count 합 — 같은 글은 한 항목으로 모인다). 부분 글이면 포함하는 항목 모두 */
  const times = (part: ReturnType<typeof parse>, text: string): number =>
    (part.warningItems ?? []).filter((i) => i.text.includes(text)).reduce((n, i) => n + i.count, 0);
  const centers = (s: ReturnType<typeof scene>): number[][] => {
    const p = (s.points ?? []).find((x) => x.id === 'mpr-hole-centers');
    const out: number[][] = [];
    if (p) for (let i = 0; i < p.positions.length; i += 3) out.push([p.positions[i]! + 0, p.positions[i + 1]! + 0, p.positions[i + 2]! + 0]);
    return out;
  };

  it('U1 BohrVert TNO="11"·DU 없음·구멍 둘: 구멍 축 선 둘(윗면 18 → 깊이 10)·중심 점 둘, 알림은 공구 번호 글 하나(「지름(DU)이 0」 없음)', () => {
    const part = parse(bohrVert({ DU: undefined, TNO: '11', AN: '2', AB: '200' }));
    const s = scene(part);
    expect(s.meshes.some((m) => m.id === 'mpr-op-0')).toBe(false);
    const l = lineOf(s, 'mpr-op-0');
    expect(segs(l)).toEqual([
      [100, 50, 18, 100, 50, 8],
      [300, 50, 18, 300, 50, 8],
    ]);
    expect(l!.group).toBe('수직 구멍');
    expect(Array.from(l!.segmentIds!)).toEqual([0, 0]);
    expect(centers(s)).toEqual([
      [100, 50, 18],
      [300, 50, 18],
    ]);
    expect(times(part, byTool('BohrVert', 11))).toBe(1);
    expect(times(part, 'BohrVert 지름(DU)이 0')).toBe(0);
  });

  it('U2 UfluBohr(아랫면 0 → 위로 6)·BohrHoriz(XP — 옆면에서 X+로 30)도 공구 번호면 같은 선·알림, 묶음은 수직·수평 구멍', () => {
    const part = parse(uflu({ DU: undefined, TNO: '28' }), bohrHoriz({ DU: undefined, TNO: '5' }));
    const s = scene(part);
    expect(segs(lineOf(s, 'mpr-op-0'))).toEqual([[120, 60, 0, 120, 60, 6]]);
    expect(segs(lineOf(s, 'mpr-op-1'))).toEqual([[100, 200, 9, 130, 200, 9]]);
    expect(lineOf(s, 'mpr-op-1')!.group).toBe('수평 구멍');
    expect(centers(s)).toEqual([
      [120, 60, 0],
      [100, 200, 9],
    ]);
    expect(times(part, byTool('UfluBohr', 28))).toBe(1);
    expect(times(part, byTool('BohrHoriz', 5))).toBe(1);
  });

  it('U3 가드: DU가 있으면 TNO가 있어도 원기둥(알림 0), TNO가 없거나 STANDARD면 전처럼 그리지 않고 「지름(DU)이 0」 — BohrHoriz도 이제 그 알림, 꺼진 가공은 「꺼진 가공」 묶음에만', () => {
    const withDu = parse(bohrVert({ TNO: '11' }));
    const s1 = scene(withDu);
    expect(s1.meshes.some((m) => m.id === 'mpr-op-0')).toBe(true);
    expect(lineOf(s1, 'mpr-op-0')).toBeUndefined();
    expect(times(withDu, '지름(DU)')).toBe(0);
    const none = parse(bohrVert({ DU: undefined }), bohrVert({ DU: '0', TNO: 'STANDARD' }), bohrHoriz({ DU: undefined }));
    const s2 = scene(none);
    expect(s2.lines.filter((l) => l.id.startsWith('mpr-op-'))).toEqual([]);
    expect(s2.meshes.filter((m) => m.id.startsWith('mpr-op-'))).toEqual([]);
    expect(times(none, 'BohrVert 지름(DU)이 0')).toBe(2);
    expect(times(none, 'BohrHoriz 지름(DU)이 0')).toBe(1);
    expect(times(none, '대신 공구')).toBe(0);
    const off = parse(bohrVert({ DU: undefined, TNO: '11', EN: '0' }));
    expect(lineOf(scene(off), 'mpr-op-0')).toBeUndefined();
    expect(lineOf(scene(off, { disabled: true }), 'mpr-op-0')!.group).toBe('꺼진 가공');
  });

  it('U4 네 사전: 새 원문 둘(공구 번호 틀·BohrHoriz 지름 0)이 있고, 정보 탭이 보이는 경고 글(경고 항목의 글 — 줄 번호·횟수는 따로)을 옮기면 한글 0', () => {
    const part = parse(bohrVert({ DU: undefined, TNO: '11', AN: '2' }), uflu({ DU: undefined, TNO: '28' }), bohrHoriz({ DU: undefined, TNO: '5' }), bohrHoriz({ DU: undefined }));
    const warns = (part.warningItems ?? []).map((i) => i.text);
    expect(warns.length).toBe(4);
    const left: string[] = [];
    for (const l of LANGS) {
      const d = JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url), 'utf8')) as Record<string, string>;
      expect(d[KEY], `${l} 틀`).toMatch(/\{0\}[^]*T\{1\}/);
      expect(d['BohrHoriz 지름(DU)이 0'], `${l} BohrHoriz`).toBeTruthy();
      for (const w of warns) {
        const out = translate(w, l);
        if (HANGUL.test(out)) left.push(`${l} ${w} → ${out}`);
      }
    }
    expect(left).toEqual([]);
  });
});
