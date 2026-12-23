/**
 * 333차 (B) 건너뛰는 시험 감사 — CI가 초록인데 실제로는 돌지 않은 시험이 없게(정적 — 시험·설정 글만 읽는다).
 * 332차 PR 실행(#377 — 47284361293) 시험 조각 다섯의 끝 줄: 시험 파일 58·58·58·57·58 = 289(= 추적 시험 파일 289 — 조각에 안 든 파일 0),
 * 시험 2323 통과 · 2 skipped(inp288 재기 — describe.runIf(INP288_MEASURE)) · todo 0 · 「no tests」 0.
 * 조용히 건너뛰던 것 하나: offline299의 「dist/sw.js가 있으면」 갈래 — CI 시험 조각은 빌드 전이라 늘 넘어가고 skipped에도 잡히지 않았다 →
 * it.skipIf로 드러냄(빌드 산출물끼리 견주는 일이라 저장소 안 작은 픽스처로 바꿀 수 없다 — 로컬 끝 차례 빌드 뒤에 돈다).
 * vitest 4 기본 allowOnly = !isCI(CI에서 .only면 실행이 실패) — 설정에 두지 않는다(로컬 실행만 바뀜), 이 시험이 .only 0을 지킨다.
 * 단언 0 시험을 실행 중에 잡는 expect.requireAssertions는 전체 시험을 한 번 돌려 봐야 해 판단 거리(README 333차) — 여기서는 파일마다 expect가 있는지만.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SELF = 'tests/skips333.test.ts';
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
/** 한 폴더 아래 파일(빗금 경로) */
const under = (dir: string): string[] =>
  (readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[])
    .filter((e) => e.isFile())
    .map((e) => `${e.parentPath}/${e.name}`.slice(ROOT.length + 1).split('\\').join('/'))
    .sort();
const TEST_TS = under('tests').filter((p) => p.endsWith('.ts') && p !== SELF);
const TESTS = TEST_TS.filter((p) => p.endsWith('.test.ts'));
const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;

/** 하나만 돌리기 꼴 */
const ONLY = /\b(?:describe|it|test|bench|suite)(?:\.\w+)*\.only\b|(?:^|[\s;(])(?:fdescribe|fit)\(\s*['"`]/;
/** 건너뛰기 꼴(까닭 주석과 함께여야) */
const SKIP = /\b(?:describe|it|test|bench|suite)(?:\.(?:concurrent|sequential|each))?\.(skip|todo|skipIf|runIf|fails)\b|(?:^|[\s;(])(x)(?:describe|it|test)\(\s*['"`]/;
/**
 * [파일, 꼴] — 건너뛰는 까닭: inp288 재기는 INP288_MEASURE=1일 때만(큰 파일 — 저부하), offline299 dist 견줌은 로컬 빌드 뒤에만,
 * dictionary/data 둘은 G코드 사전 자료를 고칠 때 npm run check:gcode-dictionary(vitest --mode gcode-dictionary)에서만 — 해석기로 실린 코드·재생 예제를 엄격히 보는 시험이라
 * 평소 CI에서 돌리면 리드의 차수 PR이 해석기를 바꿀 때 사전 자료 때문에 막힌다(CI 로그 skipped 2)
 */
const SKIPS = ['tests/app/inp288.test.ts runIf', 'tests/app/offline299.test.ts skipIf', 'tests/dictionary/data.test.ts runIf', 'tests/dictionary/data.test.ts runIf'];
/** 파일이 있을 때만 하는 자리 — [파일, existsSync( 수, 까닭] */
const EXISTS: Record<string, readonly [number, string]> = {
  'tests/app/location320.test.ts': [2, '.nvmrc가 없으면 실패로 셈 · 훑을 폴더 다섯은 모두 저장소에 있음(없는 폴더만 넘김)'],
  'tests/app/core-split.test.ts': [1, '모듈 그래프 읽개 — 없는 파일은 null(건너뛰는 시험 아님)'],
  'tests/app/offline299.test.ts': [1, 'it.skipIf(!dist/sw.js) — CI 로그 skipped에 잡힘'],
};
/** 시험이 읽는 환경 변수(PATH 빼고) — 이름 → 하는 일(시험을 조용히 끄는 것 0) */
const ENV_FLAGS: Record<string, string> = {
  CI: '개발 컴퓨터에서만 vitest 일꾼을 하나로 — 시험을 끄지 않는다(585차 tests/local-workers.ts)',
  INP288_MEASURE: 'describe.runIf — 재기(CI skipped 2)',
  A301_TABLE: '표 찍기만',
  U315_TABLE: '표 찍기만',
  R241_TABLE: '표 찍기만',
  R242_TABLE: '표 찍기만',
  R243_TABLE: '표 찍기만',
  N302_TABLE: '표 찍기만',
  SIM_TIMERS_LOG: '비운 시계 수 찍기만(도우미)',
};

describe('333차 (B) 건너뛰는 시험', () => {
  it('.only·fit·fdescribe 0 — 건너뛰기 꼴(.skip·.todo·.skipIf·.runIf·.fails·x…)은 표의 둘뿐이고 같은 줄이나 위 세 줄 안에 까닭 주석(어긴 것 전체)', () => {
    const bad: string[] = [];
    const skips: string[] = [];
    for (const f of TEST_TS) {
      const lines = read(f).split('\n');
      lines.forEach((l, i) => {
        if (COMMENT.test(l)) return;
        if (ONLY.test(l)) bad.push(`${f}:${i + 1} 하나만 돌리기 「${l.trim().slice(0, 80)}」`);
        const m = SKIP.exec(l);
        if (!m) return;
        skips.push(`${f} ${m[1] ?? `${m[2]}…`}`);
        if (!/\/\/|\/\*|\*\//.test(l) && !lines.slice(Math.max(0, i - 3), i).some((p) => COMMENT.test(p))) bad.push(`${f}:${i + 1} 건너뛰기에 까닭 주석 없음`);
      });
    }
    if (skips.sort().join('\n') !== [...SKIPS].sort().join('\n')) bad.push(`건너뛰기 자리 [${skips.join(' · ')}] — 표 [${SKIPS.join(' · ')}](새 자리는 까닭과 함께 표에)`);
    expect(TEST_TS.length, '본 시험 쪽 .ts 수').toBeGreaterThan(280);
    expect(bad, `건너뛰기 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('조건부로 조용히 건너뛰는 꼴 0 — 시험 몸 첫머리 이른 return 0, existsSync 자리·환경 변수는 표와 같다(어긴 것 전체)', () => {
    const bad: string[] = [];
    const exists: Record<string, number> = {};
    const env = new Set<string>();
    for (const f of TEST_TS) {
      const text = read(f);
      const lines = text.split('\n');
      lines.forEach((l, i) => {
        if (!/^\s*(?:it|test)(?:\.\w+(?:\([^)]*\))?)*\(/.test(l)) return;
        // 값 없는 return(값을 돌려주는 안쪽 함수·약속은 셈 밖)
        const early = lines.slice(i + 1, i + 4).findIndex((n) => /^\s*(?:if\s*\(.*\)\s*(?:\{\s*)?)?return\s*;?\s*\}?\s*$/.test(n));
        if (early >= 0) bad.push(`${f}:${i + 2 + early} 시험 몸 첫머리 이른 return(조용히 건너뜀 — skipIf로)`);
      });
      const n = (text.match(/\bexistsSync\(/g) ?? []).length;
      if (n) exists[f] = n;
      for (const m of text.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) if (m[1] !== 'PATH') env.add(m[1]!);
    }
    for (const f of new Set([...Object.keys(exists), ...Object.keys(EXISTS)])) if (exists[f] !== EXISTS[f]?.[0]) bad.push(`${f}: existsSync ${exists[f] ?? 0}곳(표 ${EXISTS[f]?.[0] ?? 0} — 파일이 없을 때 조용히 넘기면 skipIf로)`);
    const names = [...env].sort();
    if (names.join(' ') !== Object.keys(ENV_FLAGS).sort().join(' ')) bad.push(`환경 변수 [${names.join(' ')}] — 표 [${Object.keys(ENV_FLAGS).sort().join(' ')}](시험을 끄는 데 쓰면 runIf·skipIf로 드러내고 표에)`);
    expect(bad, `조용히 건너뛰는 꼴 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('시험 파일마다 it·test와 expect가 있고 빈 describe 0, 도우미 .ts에 시험 정의 0(어긴 것 전체)', () => {
    const bad: string[] = [];
    for (const f of TEST_TS) {
      const t = read(f);
      if (f.endsWith('.test.ts')) {
        if (!/\b(?:it|test)(?:\.\w+(?:\([^)]*\))?)*\(/.test(t)) bad.push(`${f}: it·test 0(빈 시험 파일 — 「No test found」)`);
        if (!/\bexpect(?:\(|\.)/.test(t)) bad.push(`${f}: expect 0(단언 없는 시험 파일)`);
        if (/\bdescribe(?:\.\w+)*\(\s*(['"`])[^'"`]*\1\s*,\s*(?:async\s*)?\(\)\s*=>\s*\{\s*\}\s*\)/.test(t)) bad.push(`${f}: 빈 describe`);
      } else if (/^\s*(?:describe|it|test)(?:\.\w+)*\(\s*['"`]/m.test(t)) bad.push(`${f}: .test.ts가 아닌 도우미에 시험 정의(어느 조각도 모으지 않음)`);
    }
    expect(TESTS.length, '시험 파일 수').toBeGreaterThan(280);
    expect(bad, `시험 파일 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('include에서 빠지는 시험 파일 0 — test.include tests/**/*.test.ts·exclude 0, 시험 꼴 이름은 모두 tests/ 아래 .test.ts, allowOnly·passWithNoTests 0(어긴 것 전체)', () => {
    const bad: string[] = [];
    const vite = read('vite.config.ts');
    if (!vite.includes("include: ['tests/**/*.test.ts'],")) bad.push('vite test.include가 tests/**/*.test.ts가 아님');
    for (const w of ['exclude', 'allowOnly', 'passWithNoTests']) if (vite.includes(w)) bad.push(`vite.config.ts에 ${w}`);
    const runs = [
      ...readdirSync(join(ROOT, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n)).map((n) => `.github/workflows/${n}`),
      'package.json',
    ];
    for (const f of runs) for (const w of ['allowOnly', 'allow-only', 'passWithNoTests', 'pass-with-no-tests']) if (read(f).includes(w)) bad.push(`${f}: ${w}(.only를 CI에서 넘기거나 빈 조각을 통과시킴)`);
    for (const dir of ['src', 'tests', 'scripts', 'tools', 'site'])
      for (const p of under(dir)) if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(p) && !/^tests\/.+\.test\.ts$/.test(p)) bad.push(`${p}: 시험 꼴 이름인데 include 밖`);
    expect(bad, `include 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
