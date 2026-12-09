// @vitest-environment jsdom
/**
 * 유입 ⑤(위챗 안에서 열기): 위챗 안 브라우저(MicroMessenger)는 보기는 되지만 내려받기를 막는다 — 시작 화면 맨 위에 「오른쪽 위 ··· → 브라우저에서 열기」 알림 띠
 * (site-kit opencad-site-kit/wechat weChatNotice). 모듈은 위챗일 때만 받는다(첫 화면 JS 밖 — app.ts의 UA 정규식 한 줄 뒤 import()).
 * W1 위챗 밖 — 띠 없음, 모듈을 받지 않음(이 파일 첫 시험 — 모듈 받기는 한 번 받으면 캐시라 먼저 본다)
 * W2 위챗 — 시작 화면 카드 맨 위 띠(role=note·번역층 건너뜀·지금 화면 언어), 화면 언어를 바꾸면 그 언어로, 닫으면 언어를 바꿔도 다시 띄우지 않고 새로 연 앱(같은 탭)도 띄우지 않음
 * W3 다른 웹페이지에 넣은 화면(iframe) — 위챗이어도 띄우지 않음
 * S  정적 — 위챗 모듈을 값으로 가져오는 자리는 app.ts의 import() 하나이고 위챗 UA 정규식·iframe 견줌 줄 바로 뒤(그 밖은 import type뿐)
 * 3D 보기 코어는 가짜(시작 화면만 — 문서를 열지 않는다). 가짜(UA·전역)는 시험마다 되돌린다(ci-guard 18·19번), 기다림은 마감 시간 안 조건(13번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ framed: false, loaded: 0 }));

vi.mock('opencad-site-kit/embed/app', async (importOriginal) => {
  const real = await importOriginal<typeof import('opencad-site-kit/embed/app')>();
  return { ...real, isFramed: () => fake.framed };
});
vi.mock('opencad-site-kit/wechat', async (importOriginal) => {
  fake.loaded++;
  return importOriginal<typeof import('opencad-site-kit/wechat')>();
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const WECHAT_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 XWEB/1220099 MMWEBSDK/20240301 MicroMessenger/8.0.49.2600(0x28003133) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64';
const UA_START = navigator.userAgent;

function setUA(ua: string): void {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => ua });
}
function makeApp(): NcViewerApp {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await tick();
  }
  return true;
}
const bar = (): HTMLElement | null => document.querySelector<HTMLElement>('.start-card > .opencad-wechat-notice');
const langChange = (lang: string): void => {
  document.documentElement.lang = lang;
  document.getElementById('app')!.dispatchEvent(new CustomEvent('languagechange', { detail: lang }));
};

beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  fake.framed = false;
  sessionStorage.clear();
  document.documentElement.lang = 'ko';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setUA(UA_START);
  sessionStorage.clear();
  document.documentElement.lang = '';
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('유입 ⑤ 위챗 알림 띠', () => {
  it('W1 위챗 밖 — 띠 없음, 위챗 모듈을 받지 않음', async () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
    makeApp();
    // 위챗 밖이면 모듈 받기를 시작하지도 않는다(앱을 만드는 그때 정규식 한 줄로 가름 — 기다릴 것이 없다)
    await tick();
    expect([bar(), document.querySelector('.opencad-wechat-notice'), fake.loaded]).toEqual([null, null, 0]);
  });

  it('W2 위챗 — 시작 화면 카드 맨 위 띠, 화면 언어를 따라가고, 닫으면 다시 띄우지 않음', async () => {
    setUA(WECHAT_UA);
    makeApp();
    expect(await until(() => !!bar())).toBe(true);
    // 띠 글은 site-kit 원문과 견준다(이 시험 파일이 모듈을 먼저 받지 않게 W1 뒤에 늦게 가져온다)
    const { WECHAT_NOTICE_KEY, WECHAT_TEXT } = await import('opencad-site-kit/wechat');
    const b = bar()!;
    expect([fake.loaded, b.parentElement!.firstElementChild === b, b.getAttribute('role'), b.hasAttribute('data-i18n-skip'), b.lang, b.querySelector('p')!.textContent!.startsWith(WECHAT_TEXT.ko.message)]).toEqual([
      1,
      true,
      'note',
      true,
      'ko',
      true,
    ]);
    // 화면 언어를 바꾸면 그 언어 띠로(자리 그대로)
    langChange('zh-CN');
    const zh = bar()!;
    expect([zh !== b, zh.lang, zh.querySelector('p')!.textContent!.startsWith(WECHAT_TEXT['zh-CN'].message), zh.querySelector('button')!.getAttribute('aria-label'), zh.parentElement!.firstElementChild === zh]).toEqual([
      true,
      'zh-CN',
      true,
      WECHAT_TEXT['zh-CN'].close,
      true,
    ]);
    // 닫으면 지우고 그 탭에 적는다 — 언어를 바꿔도(저장소를 못 써도) 다시 띄우지 않는다
    zh.querySelector('button')!.click();
    sessionStorage.removeItem(WECHAT_NOTICE_KEY);
    langChange('en');
    expect(bar()).toBe(null);
    // 같은 탭에서 앱을 새로 세우면(새로 고침 꼴) 닫은 기록으로 띄우지 않는다
    sessionStorage.setItem(WECHAT_NOTICE_KEY, '1');
    const again = makeApp() as unknown as { weChat: unknown };
    expect(await until(() => again.weChat !== null)).toBe(true);
    await tick();
    expect(document.querySelector('.opencad-wechat-notice')).toBe(null);
  });

  it('W3 다른 웹페이지에 넣은 화면(iframe) — 위챗이어도 띄우지 않음', async () => {
    setUA(WECHAT_UA);
    fake.framed = true;
    const app = makeApp() as unknown as { weChat: unknown };
    // 넣은 화면이면 모듈 받기를 시작하지 않는다(받은 모듈이 없음 — 기다릴 것이 없다)
    await tick();
    expect([document.querySelector('.opencad-wechat-notice'), app.weChat]).toEqual([null, null]);
  });

  it('S 정적 — 위챗 모듈을 값으로 가져오는 자리는 app.ts의 import() 하나, 위챗 UA 정규식·iframe 견줌 바로 뒤(그 밖은 import type뿐)', () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : /\.ts$/.test(n) ? [join(dir, n)] : []));
    const sites = walk(join(ROOT, 'src')).flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((l, i, all) => ({ f: f.slice(ROOT.length + 1).split('\\').join('/'), l: l.trim(), prev: (all[i - 1] ?? '').trim() }))
        .filter(({ l }) => !/^(\/\/|\*|\/\*)/.test(l) && l.includes("'opencad-site-kit/wechat'")),
    );
    const values = sites.filter(({ l }) => !/^import type /.test(l) && !/typeof import\('opencad-site-kit\/wechat'\)/.test(l));
    expect(values.map(({ f, l }) => `${f}: ${l}`)).toEqual(["src/app/app.ts: void import('opencad-site-kit/wechat').then("]);
    expect(values[0]!.prev).toBe('if (/MicroMessenger/i.test(navigator.userAgent) && !isFramed())');
  });
});
