import { siteLocalization } from 'opencad-site-kit/i18n/localization-plugin';
import { siteInputs, siteMetadata } from 'opencad-site-kit/seo/site-plugin';
import { serviceWorker } from 'opencad-site-kit/pwa/sw-plugin';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { localWorkers } from './tests/local-workers';
import { WeightedSequencer } from './tests/weighted-sequencer';
import { offline, site } from './tools/site.mjs';
import { gcodePage } from './tools/gcode-page.mjs';
import gcodes from './site/gcode/codes.json';

// 앱(루트 index.html → src/app)과 앱 안 도구 쪽(gcode-dictionary/index.html → src/dictionary), 시험을 함께 설정한다.
// GitHub Pages 프로젝트 사이트(https://gyutae-kim.github.io/opencad-nc/)에서도 돌게 상대 경로로 낸다.
// 언어 페이지·검색 정보·앱 정보와 빌드 끝의 오프라인 서비스 워커(dist/sw.js)는 공용 도구(opencad-site-kit)가 tools/site.mjs 설정으로 만든다.
// G코드 사전 쪽의 표(gcode-dictionary/index.html의 자리 — site/gcode/codes.json)는 번역기·검색 정보보다 먼저 채운다(tools/gcode-page.mjs)
/** 시작 페이지 안내(site/start-guide.html)를 index.html의 <!-- start-guide --> 자리에 넣는다 — 번역(post)보다 먼저라 언어 쪽도 사전으로 옮긴다 */
const startGuide = (): Plugin => {
  let root = '.';
  return {
    name: 'opencad-nc-start-guide',
    configResolved: (config) => {
      root = config.root;
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace('<!-- start-guide -->', () => readFileSync(join(root, 'site/start-guide.html'), 'utf8').trim()),
    },
  };
};

export default defineConfig({
  base: './',
  plugins: [startGuide(), gcodePage(gcodes), siteLocalization(site), siteMetadata(site), serviceWorker(offline)],
  build: {
    target: 'es2022',
    sourcemap: true,
    // 입구: 앱 뿌리(index)와 도구 쪽(tools/site.mjs의 pages — G코드 사전 gcode-dictionary/index.html). 검색 정보·언어 쪽은 공용 사이트 도구가 쪽마다 만든다
    rollupOptions: { input: siteInputs(site) },
  },
  worker: {
    format: 'es',
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    // 658차: 앱을 띄우는 준비(beforeAll)의 기본 10초도 바쁜 CI 기계에서 모자란다
    hookTimeout: 120_000,
    // 585차: CI가 아니면 일꾼 하나만(tests/local-workers.ts)
    ...localWorkers,
    // 266차: jsdom 시험 파일 끝에 앱이 남긴 시계를 비운다(환경을 닫은 뒤 울려 「document is not defined」로 실행이 실패 — main 배포 #310)
    // 587차: 아무 일 없이 오래 기다리는 시험을 알리고 막는다(tests/idle-wait.ts)
    setupFiles: ['./tests/compile-cache.ts', './tests/file-end-timers.ts', './tests/idle-wait.ts', './tests/app/fast-closest.ts', './tests/fast-dom.ts'],
    // CI 8차: --shard 조각을 파일 무게(tests/shard-weights.json)로 고르게 나눈다(tests/weighted-sequencer.ts)
    sequence: { sequencer: WeightedSequencer },
  },
});
