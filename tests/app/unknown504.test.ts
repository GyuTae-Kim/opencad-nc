// @vitest-environment jsdom
/**
 * 504차 ② 저장의 모르는 칸 — 설정을 다시 쓸 때 이 판이 모르는 칸(새 판 탭이 더한 칸)을 읽을 때 지니고 다시 낸다
 * (근거: Protocol Buffers 「Unknown Fields」 — 모르는 칸은 읽을 때 지니고 다시 쓸 때 낸다; SKP 486·488과 같은 꼴).
 * - 꼭대기 모르는 칸은 287차부터 남는다(storedvalues287 — 진짜 앱). 여기서는 `"__proto__"` 열쇠(글에 다시 내지 않고 물려받는 꼴을 더럽히지 않음)와 함께 가드.
 * - 아는 묶음(선반 공구 표) 칸 안의 모르는 칸: 전에는 걸러 읽은 칸({ 노즈 R·방향 })으로 덮어, 이 탭이 설정 하나만 바꿔도 새 판이 공구마다 더한 칸을 지웠다.
 *   이제 그 칸도 지니고 낸다 — `__proto__`와 글로 다시 쓸 수 없는 깊은 칸은 뺀다(쓰기가 막히지 않게).
 * 진짜 설정 모듈(loadSettings·saveSettings·saveValue) — 앱·시계·spy 0.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { loadSettings, saveSettings, saveValue, SETTINGS_KEY, storedObject } from '../../src/app/settings';
import type { NcSettings } from '../../src/app/settings';

const TOOLS = 'opencad-nc.sim.tools';
const text = (key = SETTINGS_KEY): string => localStorage.getItem(key) ?? '';
const stored = (key = SETTINGS_KEY): Record<string, unknown> => JSON.parse(text(key)) as Record<string, unknown>;
const lathe = (n: string): unknown => (stored().latheTools as Record<string, unknown> | undefined)?.[n];
/** 배열 n겹(287차 (마) 꼴 — JSON.parse는 읽고 JSON.stringify는 RangeError) */
const deep = (n: number): string => `${'['.repeat(n)}${']'.repeat(n)}`;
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

describe('504차 ② 설정 저장의 모르는 칸', () => {
  it('U1 꼭대기 모르는 칸은 남고 `__proto__` 열쇠는 글에 내지 않는다(가드 — 287차)', () => {
    change('{"rapidFeedMm":5000,"spindleMaxRpm":12000,"probe":{"on":true},"__proto__":{"polluted":1}}', (s) => {
      s.toolChangeSec = 3;
    });
    const o = stored();
    expect([o.rapidFeedMm, o.toolChangeSec, o.spindleMaxRpm, o.probe]).toEqual([5000, 3, 12000, { on: true }]);
    expect([text().includes('__proto__'), polluted()]).toEqual([false, false]);
  });

  it('U2 선반 공구 칸 안 모르는 칸 — 다른 설정만 바꿔도 남는다', () => {
    change('{"latheTools":{"1":{"radiusMm":0.4,"orientation":3,"insert":"VNMG"}}}', (s) => {
      s.rapidFeedMm = 9000;
    });
    expect([stored().rapidFeedMm, lathe('1')]).toEqual([9000, { radiusMm: 0.4, orientation: 3, insert: 'VNMG' }]);
  });

  it('U3 선반 공구 칸 안 모르는 칸 — 그 공구의 노즈 R을 바꿔도 남는다', () => {
    change('{"latheTools":{"1":{"radiusMm":0.4,"orientation":3,"insert":"VNMG"}}}', (s) => {
      s.latheTools['1'] = { radiusMm: 0.8, orientation: 3 };
    });
    expect(lathe('1')).toEqual({ radiusMm: 0.8, orientation: 3, insert: 'VNMG' });
  });

  it('U4 선반 공구 칸 안 `__proto__` 열쇠는 내지 않고 물려받는 꼴을 더럽히지 않는다(가드)', () => {
    change('{"latheTools":{"1":{"radiusMm":0.4,"orientation":3,"__proto__":{"polluted":2}}}}', (s) => {
      s.rapidFeedMm = 9000;
    });
    expect([stored().rapidFeedMm, lathe('1'), text().includes('__proto__'), polluted()]).toEqual([9000, { radiusMm: 0.4, orientation: 3 }, false, false]);
  });

  it('U5 선반 공구 칸 안 깊은 모르는 칸(20만 겹)은 빼고 쓴다 — 쓰기가 막히지 않고 꼭대기 모르는 칸은 남음(가드)', () => {
    change(`{"keep":1,"latheTools":{"1":{"radiusMm":0.4,"orientation":3,"junk":${deep(200000)}}}}`, (s) => {
      s.rapidFeedMm = 9000;
    });
    const o = stored();
    expect([o.rapidFeedMm, o.keep, lathe('1')]).toEqual([9000, 1, { radiusMm: 0.4, orientation: 3 }]);
  });

  it('U6 공용 쓰기 길(깎기 공구 표 꼴 — 날 값을 읽어 바뀐 칸만): 모르는 공구는 남고 `__proto__`는 내지 않는다(가드)', () => {
    localStorage.setItem(TOOLS, '{"1":{"diameter":6},"9":{"diameter":3,"flute":2},"__proto__":{"polluted":3}}');
    saveValue(TOOLS, { 1: { diameter: 8 } }, { 1: { diameter: 6 } }, () => ({ ...storedObject(localStorage.getItem(TOOLS)) }));
    expect([stored(TOOLS), text(TOOLS).includes('__proto__'), polluted()]).toEqual([{ 1: { diameter: 8 }, 9: { diameter: 3, flute: 2 } }, false, false]);
  });
});
