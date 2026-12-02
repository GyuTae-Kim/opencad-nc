// @vitest-environment jsdom
/**
 * 199차(WCAG 3.1.2): 다른 언어 화면에 한국어가 남는 자리 — 처음 화면·코드 목록·공구·가공·변수·정보·깎기 탭·해석 판단 띠·상태 막대·패널 아래 띠·재생 띠를
 * 예제 프로그램 다섯으로 그려 화면 글과 title·aria-label·aria-description·placeholder·alt에 한글이 없는지 본다(걸음·거르개·예제는 i18n-screens199-tour.ts).
 * 200차: 측정 띠(줄자 안내·방향 잠금·끌어온 점·결과 값 칸 — 아래 띠·상태 막대·툴팁·띠 위 알림 함께)와 가상 커서 알림(`.key-live`) — 측정·가상 커서는
 * 실제 코어(가짜 WebGL — keysnap-core.test.ts 꼴)로 연 앱 하나를 한국어 → 네 언어로 언어 메뉴로 바꿔 가며 돈다.
 * 286차(CI): 옛 i18n-screens199.test.ts(시험 7 — CI 약 32초, 가장 늦은 시험 조각의 바닥)를 화면 묶음 단위로 나눈 뒤 파일 — zh-CN·de 걸음, 200차 측정 걸음, 아직 둔 것.
 * 한국어·en·ja 걸음은 i18n-screens199-ko-en-ja.test.ts. 시험 이름·단언은 옛 파일 그대로(아직 둔 것은 측정 걸음이 네 언어를 모두 채운다 — 목록이 비어 있어 결과 같음).
 * 뷰어 코어(WebGL)는 가짜(측정 걸음만 실제 코어), 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(sim.test.ts 꼴).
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
  /** 200차: real이면 실제 코어 뷰어(측정·가상 커서 걸음 — 가짜 WebGL), 아니면 가짜 뷰어 */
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

import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { RecentStore } from '../../src/app/recent';
import { installCanvasFakes } from './fake-webgl';
import { useFastClosest } from './fast-closest';
import { STILL, measureTour, screenEnv, tour, until, useScreenTour } from './i18n-screens199-tour';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

// 261차(CI 시간): 번역층·거르개가 마디마다 부르는 closest를 이 파일 동안 matches 오르기로(jsdom nwsapi가 부를 때마다 선택자를 다시 풂 — fast-closest.ts). 단언은 그대로
useFastClosest();

// 받을 조각 미리 받기·전역 가짜·시험 끝 거두기(옛 파일 차례 그대로 — 위 둘 뒤)
useScreenTour();

/** 언어마다 남은 한글(STILL 목록과 견준다) */
const found = new Map<string, string[]>();

describe('다른 언어 화면에 한국어가 남지 않는다(199차)', () => {
  it.each(['zh-CN', 'de'])('%s: 처음 화면·코드·공구·가공·변수·정보·깎기 탭·판단 띠·상태 막대·아래 띠·재생 띠에 한글 0(아직 둔 것 빼고)', async (lang) => {
    const seen = await tour(lang);
    const all = [...seen.keys()];
    found.set(lang, all);
    expect(all.filter((t) => !STILL.some(([re]) => re.test(t))).map((t) => `${seen.get(t)} · ${t}`)).toEqual([]);
  });

  it('200차: 측정 띠·가상 커서 알림 — 한국어 화면은 거르개가 그 글을 찾고, 언어 메뉴로 바꾼 네 언어에는 한글 0(아직 둔 것 빼고)', async () => {
    const restore = installCanvasFakes(800, 600);
    const scroll = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    Element.prototype.scrollIntoView = () => {};
    fake.mode.real = true;
    try {
      history.replaceState(null, '', '/opencad-nc/');
      document.body.innerHTML = '<div id="app"></div>';
      const root = document.getElementById('app')!;
      const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
      screenEnv.dispose = await installLocalization(root);
      const left: Record<string, string[]> = {};
      for (const lang of ['ko', 'en', 'ja', 'zh-CN', 'de']) {
        if (lang !== 'ko') {
          document.querySelector<HTMLButtonElement>(`.language-list [data-language="${lang}"]`)!.click();
          await until(() => document.documentElement.lang === lang);
        }
        const seen = await measureTour(app, root);
        const all = [...seen.keys()];
        if (lang === 'ko') {
          // 걸음이 그 글을 냈다: 가상 커서 알림(켜기·고르기·첫 점·둘째 점), 측정 띠 안내·잠금 안내·스냅 짝, 띠 위 알림
          const heads = ['div.key-live: 가상 커서를 켰습니다', 'div.key-live: 골랐습니다', 'div.key-live: 첫 점을 찍었습니다', 'div.key-live: 둘째 점을 찍었습니다', 'span.mb-hint: 측정', 'span.mb-sub.mb-lock-hint: ', 'span.mb-sub.mb-snap: ', 'div.measure-flash: '];
          expect(heads.filter((head) => !all.some((t) => t.startsWith(head)))).toEqual([]);
          continue;
        }
        found.set(lang, [...(found.get(lang) ?? []), ...all]);
        left[lang] = all.filter((t) => !STILL.some(([re]) => re.test(t))).map((t) => `${seen.get(t)} · ${t}`);
      }
      expect(left).toEqual({ en: [], ja: [], 'zh-CN': [], de: [] });
    } finally {
      fake.mode.real = false;
      (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = scroll;
      restore();
    }
  });

  it('아직 둔 것: 목록마다 네 언어 가운데 한 곳에는 아직 한글이 남아 있다(이제 없으면 목록에서 지운다)', () => {
    expect(found.size).toBe(4);
    const all = [...found.values()].flat();
    expect(STILL.filter(([re]) => !all.some((t) => re.test(t))).map(([re, why]) => `${re} — ${why}`)).toEqual([]);
  });
});
