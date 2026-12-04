/**
 * 324차 (B) 빌드 재현성(CI 재발 막기): check:seo는 dist/index.html의 내용(main·검색 정보)과 dist/assets의 스크립트·스타일 바이트로 앱 지문을 셈해
 * site/content-history.json과 견주고(opencad-site-kit seo/app-fingerprint.mjs), 서비스 워커 판(dist/sw.js의 CACHE 이름)은 미리 담는 파일 이름·내용의
 * 지문이다(pwa/sw-plugin.mjs). 같은 커밋을 다시 빌드해 바이트가 달라지면 수정일 검사가 헛실패하거나(앱이 그대로인데 수정일을 바꾸라 함 — 바꿔도 다음
 * 빌드에서 또 다름), sw.js는 지문 밖이라 검사 없이 배포마다 새 워커 판이 뜬다. 감사 표는 .runtime/r324/repro-table.md(두 번 빌드 dist 해시 견주기·
 * CI 두 빌드 작업의 자산 이름 견주기 — 같음).
 * 이 시험은 빌드를 돌리지 않고, 빌드 때 도는 앱 쪽 설정 글에 시각·임의 값·빌드 기계 자리·환경 값이 들 자리가 없는지 본다(쓴 자리 전체를 메시지로):
 * vite.config.ts · tools/site.mjs · site/i18n.mjs · site/i18n-core.mjs · src/extensions.ts 전체(주석 뺌), tools/sw-source.mjs는 돌려주는 틀 글 밖과 틀 안 ${…} 끼움.
 * - 틀 글 안의 Date.now()·Math.random()은 워커가 공유 받기 때 부르는 코드 글(빌드마다 같은 글)이라 셈 밖.
 * - tools/site.mjs의 new URL('<상대 경로>', import.meta.url)은 읽을 원본 파일 자리(산출물에 들지 않음)라 허용.
 * - site-kit 안(seo·i18n·pwa 플러그인)은 셈 밖 — 표에만(324차에 읽음: 산출물에 시각·임의 값·절대 경로 0, 파일 목록은 정렬).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

/** 빌드마다 값이 달라질 수 있는 것(이름 → 꼴) */
const UNSTABLE: readonly (readonly [string, RegExp])[] = [
  ['시각(Date.now·new Date)', /\bDate\.now\s*\(|\bnew Date\s*\(/],
  ['임의 값(Math.random·randomUUID·randomBytes·getRandomValues)', /\bMath\.random\s*\(|\brandomUUID\s*\(|\brandomBytes\s*\(|\bgetRandomValues\s*\(/],
  ['잰 시간(performance.now·hrtime)', /\bperformance\.now\s*\(|\bhrtime\b/],
  ['빌드 기계 자리(process.cwd·__dirname·__filename·hostname·homedir·node:os)', /\bprocess\.cwd\s*\(|\b__dirname\b|\b__filename\b|\bhostname\s*\(|\bhomedir\s*\(|['"](?:node:)?os['"]/],
  ['환경 값(process.env)', /\bprocess\.env\b/],
  ['import.meta.url(상대 원본 자리 말고)', /\bimport\.meta\.url\b/],
];
/** 통째로 보는 빌드 설정 글 */
const WHOLE = ['vite.config.ts', 'tools/site.mjs', 'site/i18n.mjs', 'site/i18n-core.mjs', 'src/extensions.ts'];
/** sw-source.mjs 틀 안 끼움(차례대로 — 바뀌면 이 표도: 판 이름·미리 담을 목록·최근 문서 저장소 이름·한도) */
const HOLES = ['version', 'version', 'JSON.stringify(urls)', 'JSON.stringify(recent.db)', 'JSON.stringify(recent.store)', 'Number(recent.max)', 'Number(recent.maxSize)'];

/** 주석(덩이·줄 첫머리)과 허용한 원본 자리를 뺀 글 */
const code = (s: string): string =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/new URL\(\s*'\.{1,2}\/[^']*'\s*,\s*import\.meta\.url\s*\)/g, 'SOURCE_FILE');
/** 글에서 걸린 꼴(이름 · 줄) */
const hits = (what: string, s: string): string[] =>
  s.split('\n').flatMap((line, i) => UNSTABLE.filter(([, re]) => re.test(line)).map(([name]) => `${what}:${i + 1} ${name} — ${line.trim().slice(0, 90)}`));

describe('324차 (B) 빌드 재현성 — 빌드 때 도는 앱 쪽 설정에 시각·임의 값·기계 자리 0', () => {
  it('vite.config.ts·tools/site.mjs·site/i18n·src/extensions.ts 전체와 tools/sw-source.mjs 틀 밖·끼움에 빌드마다 달라질 값 0(걸린 자리 전체)', () => {
    const bad: string[] = [];
    for (const f of WHOLE) bad.push(...hits(f, code(read(f))));
    const sw = read('tools/sw-source.mjs');
    const ticks = [...sw.matchAll(/`/g)].map((m) => m.index!);
    expect(ticks.length, 'sw-source.mjs 틀 글 역따옴표 둘(짜임이 바뀌면 이 시험도)').toBe(2);
    const [a, b] = ticks as [number, number];
    bad.push(...hits('tools/sw-source.mjs(틀 밖)', code(sw.slice(0, a) + sw.slice(b + 1))));
    const holes = [...sw.slice(a, b).matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]!.trim());
    for (const hole of holes) bad.push(...hits('tools/sw-source.mjs(틀 안 끼움)', hole));
    expect.soft(holes, 'sw-source.mjs 틀 안 끼움 표').toEqual(HOLES);
    // 틀 안 실행 코드의 시각·임의 값은 셈 밖(워커가 부름) — 있는지만 적어 둔다(빼면 이 줄도)
    expect.soft(/Date\.now\(\)/.test(sw.slice(a, b)) && /Math\.random\(\)/.test(sw.slice(a, b)), '틀 안 워커 실행 코드(공유 받기 열쇠)').toBe(true);
    expect(bad, `빌드마다 달라질 수 있는 자리 ${bad.length}곳:\n${bad.join('\n')}`).toEqual([]);
  });

  it('스스로 확인: 셈이 vite define의 시각·임의 값·기계 자리를 잡는다', () => {
    const sample = ["  define: { __BUILT__: JSON.stringify(new Date().toISOString()) },", '  const id = Math.random();', '  root: process.cwd(),', "  const where = new URL('.', import.meta.url).href;", "  const at = new URL('../x.json', import.meta.url);"].join('\n');
    const got = hits('예', code(sample)).map((h) => h.replace(/ — .*$/, ''));
    expect(got).toEqual(['예:1 시각(Date.now·new Date)', '예:2 임의 값(Math.random·randomUUID·randomBytes·getRandomValues)', '예:3 빌드 기계 자리(process.cwd·__dirname·__filename·hostname·homedir·node:os)', '예:4 import.meta.url(상대 원본 자리 말고)']);
  });
});
