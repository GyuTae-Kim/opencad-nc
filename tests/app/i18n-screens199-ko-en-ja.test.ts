// @vitest-environment jsdom
/**
 * 199차(WCAG 3.1.2): 다른 언어 화면에 한국어가 남는 자리 — 처음 화면·코드 목록·공구·가공·변수·정보·깎기 탭·해석 판단 띠·상태 막대·패널 아래 띠·재생 띠를
 * 예제 프로그램 다섯(앱 「예제 열기」와 같은 합성 G-code, Siemens·Heidenhain 짧은 프로그램, 판재 MPR·PGI)으로 그려 화면 글(글 마디)과
 * title·aria-label·aria-description·placeholder·alt에 한글이 없는지 본다(걸음·거르개·예제는 i18n-screens199-tour.ts).
 * 286차(CI): 옛 i18n-screens199.test.ts(시험 7 — CI 약 32초, 가장 늦은 시험 조각의 바닥)를 화면 묶음 단위로 나눈 앞 파일 — 한국어 화면(거르개가 비지 않음)과 en·ja 걸음.
 * zh-CN·de 걸음·200차 측정 걸음·아직 둔 것은 i18n-screens199-zh-de-measure.test.ts. 시험 이름·단언은 옛 파일 그대로.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(sim.test.ts 꼴).
 */
import { describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
    }
    getProjection(): string {
      return 'perspective';
    }
    getRenderMode(): string {
      return 'shadedEdges';
    }
    groups(): unknown[] {
      return [];
    }
  }
  /** 200차: real이면 실제 코어 뷰어(측정·가상 커서 걸음 — 가짜 WebGL), 아니면 가짜 뷰어(이 파일은 가짜만) */
  return { FakeViewer, mode: { real: false } };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  // new로 부르면 돌려준 객체가 그 값이 된다(가짜 뷰어의 Proxy와 같은 길)
  function Viewer3d(host: HTMLElement, opts?: ConstructorParameters<typeof core.Viewer3d>[1]): object {
    return fake.mode.real ? new core.Viewer3d(host, opts) : new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  // 큰 파일을 읽는 데 걸린 시간 흉내(ms — 「1분 2초」·「1.5초」 꼴)
  const slow: Record<string, number> = { 'opencad-sample.nc': 61_500, 'panel.mpr': 1_500 };
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      // 다시 읽는 동안 메모리가 모자란 것 흉내(「소수점 없는 값 = 최소 단위」로 다시 읽기 — 알림 「…: 다시 읽지 못했습니다 — 까닭」)
      if ((opts as { integerUnits?: boolean } | undefined)?.integerUnits) throw new RangeError('Array buffer allocation failed');
      const res = parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
      return { ...res, ms: slow[name] ?? res.ms };
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { useFastClosest } from './fast-closest';
import { STILL, tour, useScreenTour } from './i18n-screens199-tour';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

// 261차(CI 시간): 번역층·거르개가 마디마다 부르는 closest를 이 파일 동안 matches 오르기로(jsdom nwsapi가 부를 때마다 선택자를 다시 풂 — fast-closest.ts). 단언은 그대로
useFastClosest();

// 받을 조각 미리 받기·전역 가짜·시험 끝 거두기(옛 파일 차례 그대로 — 위 둘 뒤)
useScreenTour();

describe('다른 언어 화면에 한국어가 남지 않는다(199차)', () => {
  it('한국어 화면: 같은 거르개가 한글을 찾는다(거르개가 비지 않음)', async () => {
    const seen = await tour('ko');
    expect(seen.size).toBeGreaterThan(200);
    // 언어 메뉴의 「한국어」(lang="ko")는 빼고 센다
    expect([...seen.keys()].some((t) => t.includes('한국어'))).toBe(false);
  });

  it.each(['en', 'ja'])('%s: 처음 화면·코드·공구·가공·변수·정보·깎기 탭·판단 띠·상태 막대·아래 띠·재생 띠에 한글 0(아직 둔 것 빼고)', async (lang) => {
    const seen = await tour(lang);
    const all = [...seen.keys()];
    expect(all.filter((t) => !STILL.some(([re]) => re.test(t))).map((t) => `${seen.get(t)} · ${t}`)).toEqual([]);
  });
});
