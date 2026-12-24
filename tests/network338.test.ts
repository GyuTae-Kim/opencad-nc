/**
 * 338차 (B) CI: 시험 중 바깥 망 요청 감사 — 시험이 실제 바깥 망(fetch·XHR·스크립트·글꼴·그림·서비스 워커·방문 통계)을 부르면 CI에서 느리거나 망 탓으로 흔들린다.
 * 감사(.runtime/r338/progress.md 3절): tests/의 주소 글은 모두 시험 안 글(예약 이름 .test·.example·localhost — 또는 우리 공개 주소를 글로만 씀)이고,
 * 앱이 시험 중 망을 부를 수 있는 길은 주소로 열기(app.ts fetch — 같은 출처만, 290차) 하나뿐이며 그 길을 모는 시험 파일은 모두 fetch를 대역으로 막는다.
 * 방문 통계 스크립트(site-kit initAnalytics — googletagmanager)는 앱 입구(main.ts)만 부르고 시험은 그 입구를 가져오지 않으며, jsdom은 하위 자원을 받지 않는다
 * (resources·runScripts 0). 이 시험은 그 꼴을 글로 고정한다 — 새 바깥 주소·부르는 꼴·대역 없는 열기 시험이 생기면 실패(표를 다시 보게). 글만 읽는다(망·셸 0).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SELF = 'tests/network338.test.ts';
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
/** dir 아래 .ts·.mjs·.js 파일(저장소 뿌리 기준 경로) */
const under = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(?:ts|mjs|js)$/.test(e.name))
    .map((e) => `${e.parentPath}/${e.name}`.slice(ROOT.length + 1).split('\\').join('/'))
    .sort();
const TESTS = under('tests').filter((p) => p !== SELF);

/** 시험이 실제로 망을 부르는 꼴(대역 없이) — 하나도 없어야 한다 */
const CALLS: readonly (readonly [string, RegExp])[] = [
  ['바깥 주소 글을 곧바로 fetch', /\bfetch\(\s*['"`]https?:/],
  ['XMLHttpRequest', /\bnew XMLHttpRequest\(/],
  ['sendBeacon', /\.sendBeacon\(/],
  ['WebSocket·EventSource', /\bnew (?:WebSocket|EventSource)\(/],
  ['node http(s) 받기', /from 'node:https?'|require\('(?:node:)?https?'\)/],
  ['jsdom 하위 자원·스크립트 받기', /\bresources:\s*['"]usable|\brunScripts:/],
  ['주소에서 모듈 가져오기', /\bimport\(\s*['"`]https?:/],
  ['진짜 서비스 워커 등록', /\bnavigator\.serviceWorker\.register\(/],
];

/** 주소 글의 이름(사용자 정보·포트를 뺌) — 예약 이름(RFC 2606 .test·.example, example.com)·이 기계·한 글자 가짜 이름·깨진 주소 글 */
const RESERVED = /^(?:localhost|127\.0\.0\.1|x|\[|example\.com|(?:[\w-]+\.)*(?:test|example))$/;
/** 예약 이름이 아닌 바깥 이름 — 시험 안 글로만 쓰는 우리 공개 주소(부르지 않음) [이름, 까닭] */
const PUBLIC: Readonly<Record<string, string>> = {
  'gyutae-kim.github.io': '언어 주소·og 그림 주소 글과 JSDOM url 옵션(resources 없음 — 받지 않음) — i18n·format 시험',
  'github.com': '배포 실패 경고 글의 실행 주소 자료(readable319 — 글로 견줌)·공개 G코드 파일의 GitHub 파일 쪽 주소 글(openurl-share — 원본 주소로 바꾸는 규칙, fetch 대역)',
  // 유입 ④-1: GitHub 파일 쪽 주소를 바꾼 원본 파일 주소(site-kit githubRawUrl)는 이 이름이어야 해 예약 이름으로 바꿀 수 없다 — 받기는 fetch 대역(받지 않음)
  'raw.githubusercontent.com': '공개 G코드 파일의 원본 파일 주소 글(openurl-share — 다른 사이트 확인 창·받기 설정 견줌, fetch 대역)',  // 595차: 3MF의 이름공간 · 관계 형식의 이름(공개 명세가 정한 글)이라 예약 이름으로 바꿀 수 없다
  'schemas.microsoft.com': '3MF 모델의 이름공간 · 관계 형식 글(mesh-files · target595 — 글로 견줌, 받지 않음)',
  'schemas.openxmlformats.org': 'zip 꾸러미의 관계 파일 이름공간 글(mesh-files — 받지 않음)',
};
const host = (h: string): string => h.replace(/^.*@/, '').replace(/:\d+$/, '');

/** 앱의 주소로 열기 길(?open=·openUrl)을 모는 시험 파일(앱을 세우는 파일) — fetch 대역이 있어야. 글로만 든 파일 [파일, 까닭] */
const DRIVE_EXEMPT: Readonly<Record<string, string>> = {
  'tests/app/interrupt317.test.ts': '「?open=」은 알림 자리 표의 글(앱에 주소를 넘기지 않음)',
};

describe('338차 (B) 시험 중 바깥 망 요청 0 — 글로 고정', () => {
  it('tests/에 실제로 망을 부르는 꼴 0(fetch 바깥 주소 글·XHR·sendBeacon·WebSocket·node http·jsdom 자원·주소 모듈·진짜 서비스 워커 등록)', () => {
    const bad: string[] = [];
    for (const f of TESTS)
      read(f)
        .split('\n')
        .forEach((l, i) => {
          for (const [name, re] of CALLS) if (re.test(l)) bad.push(`${f}:${i + 1} ${name} — ${l.trim().slice(0, 100)}`);
        });
    expect(bad, `부르는 꼴 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('tests/의 주소 글 이름은 예약 이름이거나 표의 공개 주소(새 바깥 이름이면 — 시험 글이면 .test·.example로, 부르는 꼴이면 대역으로 막고 표에)', () => {
    const seen = new Map<string, Set<string>>();
    for (const f of TESTS) for (const m of read(f).matchAll(/https?:\/\/([^/\s`"')<>${}]+)/g)) seen.set(host(m[1]!), (seen.get(host(m[1]!)) ?? new Set()).add(f));
    const bad = [...seen].filter(([h]) => !RESERVED.test(h) && !(h in PUBLIC)).map(([h, fs]) => `${h} ← ${[...fs].join(', ')}`);
    const unused = Object.keys(PUBLIC).filter((h) => !seen.has(h));
    expect({ bad, unused }, `이름 ${seen.size}: ${[...seen.keys()].sort().join(' · ')}`).toEqual({ bad: [], unused: [] });
  });

  it('앱의 주소로 열기 길을 모는 시험 파일은 모두 fetch 대역(vi.stubGlobal fetch)을 둔다 — 대역 없이 앱이 fetch를 부르면 Node가 실제로 받으러 간다', () => {
    const drives = TESTS.filter((f) => {
      const t = read(f);
      return /\bnew NcViewerApp\(|\bmakeApp\(/.test(t) && /\?open=|\.openUrl\(/.test(t);
    });
    const bad = drives.filter((f) => !(f in DRIVE_EXEMPT) && !/\bstubGlobal\(\s*'fetch'/.test(read(f)));
    const stale = Object.keys(DRIVE_EXEMPT).filter((f) => !drives.includes(f));
    expect({ drives: drives.length >= 10, bad, stale }, drives.join('\n')).toEqual({ drives: true, bad: [], stale: [] });
  });

  it('앱 쪽 망 길: src의 fetch( 부름은 app.ts 주소로 열기 하나, 방문 통계 시작(initAnalytics)은 앱 입구 main.ts만 — 시험은 그 입구를 가져오지 않고 vitest jsdom 설정에 자원 받기 0', () => {
    const src = under('src');
    const fetches = src.flatMap((f) => read(f).split('\n').flatMap((l, i) => (/\bfetch\(/.test(l) && !/^\s*(?:\/\/|\*)/.test(l) ? [`${f}:${i + 1}`] : [])));
    const analytics = src.filter((f) => /\binitAnalytics\(/.test(read(f)));
    // 도구 쪽 입구(G코드 사전 src/dictionary/main.ts)도 방문 통계를 시작한다 — 시험은 그 입구도 가져오지 않는다(찾기 칸은 search.ts를 따로 본다)
    const entry = TESTS.filter((f) => /src\/(?:app|dictionary)\/main['"]/.test(read(f)));
    const cfg = read('vite.config.ts');
    expect({
      fetches: fetches.map((s) => s.replace(/:\d+$/, '')),
      analytics,
      entry,
      jsdomResources: /\benvironmentOptions\b|\bresources:/.test(cfg),
    }).toEqual({ fetches: ['src/app/app.ts'], analytics: ['src/app/main.ts', 'src/dictionary/main.ts'], entry: [], jsdomResources: false });
  });
});
