// @vitest-environment jsdom
/**
 * 505차 ① 저장에 다시 쓸 수 없는 아주 깊은 칸 — 리드 결정(12-11 — SKP 486·488·STEP 497과 맞춤): 그 칸만 빼고 쓴다(사용자가 바꾼 값은 저장).
 * 287차는 저장 글에 JSON.stringify가 던지는(RangeError) 깊은 칸이 있으면 쓰기 전체를 못 쓴 쓰기로 돌려(한 번 알림) 바꾼 값이 새로 고치면 사라졌다 —
 * 다시 쓸 수 없는 칸은 어차피 지닐 수 없다. 다른 모르는 칸·큰(깊지 않은) 칸은 그대로 지닌다.
 * 진짜 설정 모듈(loadSettings·saveSettings·saveValue) — 앱·시계·spy 0. 깊은 글은 단언에 넣지 않는다(열쇠·`in`으로만).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { loadSettings, saveSettings, saveValue, SETTINGS_KEY, storedObject } from '../../src/app/settings';
import type { NcSettings } from '../../src/app/settings';

const TOOLS = 'opencad-nc.sim.tools';
const text = (key = SETTINGS_KEY): string => localStorage.getItem(key) ?? '';
const stored = (key = SETTINGS_KEY): Record<string, unknown> => JSON.parse(text(key)) as Record<string, unknown>;
/** 배열 n겹(287차 (마) 꼴 — JSON.parse는 읽고 JSON.stringify는 RangeError) */
const deep = (n: number): string => `${'['.repeat(n)}${']'.repeat(n)}`;
const DEEP = deep(200000);
const polluted = (): boolean => 'polluted' in ({} as Record<string, unknown>);

/** 저장 글을 두고 이 탭이 읽은 설정에서 칸 하나를 바꿔 쓴다(앱 설정 칸과 같은 길 — saveSettings(지금, 바꾸기 전)) */
function change(seed: string, edit: (s: NcSettings) => void): void {
  localStorage.setItem(SETTINGS_KEY, seed);
  const was = loadSettings();
  const s = loadSettings();
  edit(s);
  saveSettings(s, was);
}

afterEach(() => {
  localStorage.clear();
});

describe('505차 ① 다시 쓸 수 없는 깊은 칸은 그 칸만 빼고 쓴다', () => {
  it('D1 설정 꼭대기 깊은 모르는 칸만 빠지고 바꾼 칸·다른 모르는 칸은 써진다', () => {
    change(`{"rapidFeedMm":5000,"keep":1,"x":${DEEP}}`, (s) => {
      s.toolChangeSec = 3;
    });
    const o = stored();
    expect([o.toolChangeSec, o.rapidFeedMm, o.keep, 'x' in o]).toEqual([3, 5000, 1, false]);
  });

  it('D2 깊은 칸 곁의 꼭대기 `__proto__` 열쇠는 글에 내지 않고 물려받는 꼴을 더럽히지 않는다', () => {
    change(`{"__proto__":{"polluted":5},"x":${DEEP},"keep":2}`, (s) => {
      s.rapidFeedMm = 9000;
    });
    const o = stored();
    expect([o.rapidFeedMm, o.keep, 'x' in o, text().includes('__proto__'), polluted()]).toEqual([9000, 2, false, false, false]);
  });

  it('D3 공구 표 꼴(날 값을 쥔 탭 — 바꾸기 전·뒤 값에도 깊은 공구): 깊은 공구만 빠지고 바꾼 공구·다른 공구는 써진다', () => {
    const seed = `{"1":{"diameter":6},"8":{"diameter":3,"flute":2},"9":${DEEP}}`;
    localStorage.setItem(TOOLS, seed);
    const was = { ...storedObject(seed) };
    saveValue(TOOLS, { ...was, 1: { diameter: 8 } }, was, () => ({ ...storedObject(localStorage.getItem(TOOLS)) }));
    const o = stored(TOOLS);
    expect([Object.keys(o), o['1'], o['8']]).toEqual([['1', '8'], { diameter: 8 }, { diameter: 3, flute: 2 }]);
  });

  it('D4 깊지 않은 큰 칸(2 MB 글)은 빼지 않는다(가드)', () => {
    change(JSON.stringify({ rapidFeedMm: 5000, note: 'x'.repeat(2_000_000) }), (s) => {
      s.toolChangeSec = 3;
    });
    const o = stored();
    expect([o.toolChangeSec, (o.note as string).length]).toEqual([3, 2_000_000]);
  });

  it('D5 깊은 칸 둘(꼭대기·선반 공구 칸 안) — 둘 다 그 칸만 빠지고 공구의 다른 모르는 칸은 남는다', () => {
    change(`{"x":${DEEP},"latheTools":{"1":{"radiusMm":0.4,"orientation":3,"insert":"VNMG","junk":${DEEP}}}}`, (s) => {
      s.rapidFeedMm = 9000;
    });
    const o = stored();
    const t1 = ((o.latheTools ?? {}) as Record<string, Record<string, unknown>>)['1'] ?? {};
    expect([o.rapidFeedMm, 'x' in o, Object.keys(t1), t1.radiusMm, t1.orientation, t1.insert]).toEqual([9000, false, ['radiusMm', 'orientation', 'insert'], 0.4, 3, 'VNMG']);
  });
});
