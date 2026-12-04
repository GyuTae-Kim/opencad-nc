/**
 * 331차 (B) 대소문자·경로 차이 재발 막기 — 작업자·리드의 로컬은 macOS(APFS 대소문자 가리지 않음, git core.ignorecase=true)이고 CI 러너·Pages는 리눅스(대소문자 가림).
 * 소스·시험·빌드·워크플로가 파일을 이름 글로 부를 때 대소문자가 실제 이름과 다르면 로컬은 통과하고 CI·배포는 깨진다(git은 대소문자만 바꾼 이름 바꿈을 놓친다).
 * 표는 .runtime/r331/pathcase-table.md.
 * - (1) 추적 파일(git ls-files — git을 못 부르면 파일 훑기)과 디스크의 파일을 합쳐 대소문자만 다른 파일·폴더 이름 0(git 색인과 디스크가 대소문자로 어긋난 것도 여기 걸린다).
 * - (2) src·tests·scripts·tools·site(사전·내용 이력 빼고)·.github·index.html·vite.config.ts·package.json·tsconfig.json에서 이름으로 부르는 글
 *   (코드는 따옴표 글, 워크플로·셸은 줄)의 경로 꼴 낱말을 그 파일 자리·뿌리·public(웹 자산)에서 풀어(확장자 없는 import·vi.mock은 .ts·.mjs·.js·/index.ts),
 *   대소문자를 빼면 있는 파일·폴더와 같은데 대소문자가 다른 것 0. 확장자 있는 맨 이름은 있는 파일 이름과 견준다. 문서(.md)는 셈 밖.
 *   import는 tsc(forceConsistentCasingInFileNames)도 잡지만 vi.mock 글·?raw·?url·.mjs 안 import·readFileSync·워크플로 글·웹 자산 이름은 tsc 밖이다.
 * - (3) tsconfig가 forceConsistentCasingInFileNames를 끄지 않고 TypeScript 판이 5 이상(그 판부터 기본 참 — tsconfig에 줄을 더하지 않는다).
 * 고친 것 0(어긋남 0). 저부하: 파일 읽기 수백, git 한 번.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
/** 훑지 않는 폴더(받은 꾸러미·빌드·작업 기록·에이전트 설정·git) */
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.runtime', '.claude', 'coverage']);

function walk(dir = ''): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) ? [] : walk(p);
    return e.isFile() && e.name !== '.DS_Store' ? [p] : [];
  });
}
/** 추적 파일(git ls-files — git을 못 부르면 빈 목록) */
function tracked(): string[] {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0')
      .filter(Boolean);
  } catch {
    return [];
  }
}

const onDisk = walk();
const inGit = tracked();
const files = [...new Set([...inGit, ...onDisk])].sort();
/** 있는 이름(파일과 그 위 폴더 모두) */
const names = new Set<string>();
for (const f of files) {
  const parts = f.split('/');
  for (let i = 1; i <= parts.length; i++) names.add(parts.slice(0, i).join('/'));
}
const lower = new Map<string, string[]>();
for (const n of names) lower.set(n.toLowerCase(), [...(lower.get(n.toLowerCase()) ?? []), n]);
const bases = new Set(files.map((f) => posix.basename(f)));
const lowerBases = new Map<string, string>();
for (const b of bases) lowerBases.set(b.toLowerCase(), b);

/** 훑는 파일: 코드·설정·워크플로(문서·사전·잠금 파일·자료 빼고) */
const SCAN_EXT = /\.(?:ts|mts|mjs|js|json|webmanifest|html|css|ya?ml|sh)$/;
const SCAN_SKIP = /^(?:site\/locales\/|site\/content-history\.json$|package-lock\.json$)/;
const inScope = (f: string): boolean =>
  SCAN_EXT.test(f) && !SCAN_SKIP.test(f) && (/^(?:src|tests|scripts|tools|site|\.github)\//.test(f) || /^(?:index\.html|vite\.config\.ts|package\.json|tsconfig\.json)$/.test(f));
const JS_COMMENT = /^\s*(\/\/|\*|\/\*)/;
const SH_COMMENT = /^\s*#/;
/** 따옴표 글(작은·큰따옴표·백틱 — 한 줄 안) */
const QUOTED = /'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g;
/** 경로 꼴 낱말: 빗금이 든 것, 또는 확장자가 있는 맨 이름 */
const WORD = /[\w.@~+-]*(?:\/[\w.@~+-]+)+\/?|[\w@~+-][\w.@~+-]*\.[A-Za-z0-9]{1,12}\b/g;

type Hit = { ok: number; bad: string[] };
/** 한 파일의 줄에서 이름으로 부르는 낱말을 풀어 본다 */
function refs(file: string, lines: readonly string[], hit: Hit): void {
  const shell = /\.(?:ya?ml|sh)$/.test(file);
  const dir = posix.dirname(file);
  lines.forEach((line, i) => {
    if ((shell ? SH_COMMENT : JS_COMMENT).test(line)) return;
    const texts = shell ? [line] : [...line.matchAll(QUOTED)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
    for (const text of texts)
      for (const [raw] of text.matchAll(WORD)) {
        const w = raw.replace(/[?#].*$/, '').replace(/\/+$/, '');
        if (!w || /[*$]/.test(w)) continue;
        const where = `${file}:${i + 1} 「${raw}」`;
        if (!w.includes('/')) {
          if (bases.has(w)) hit.ok++;
          else if (lowerBases.has(w.toLowerCase())) hit.bad.push(`${where} → 실제 이름 ${lowerBases.get(w.toLowerCase())}`);
          continue;
        }
        const bare = w.replace(/^\.?\/+/, '');
        const cands = [/^\.\.?\//.test(w) ? posix.join(dir, w) : '', bare, `public/${bare}`, posix.join(dir, w)].filter((c) => c && !c.startsWith('..'));
        const tries = cands.flatMap((c) => [c, `${c}.ts`, `${c}.mjs`, `${c}.js`, `${c}/index.ts`].map((x) => posix.normalize(x)));
        if (tries.some((c) => names.has(c))) {
          hit.ok++;
          continue;
        }
        const near = tries.map((c) => lower.get(c.toLowerCase())).find(Boolean);
        if (near) hit.bad.push(`${where} → 실제 이름 ${near.join(' · ')}`);
      }
  });
}

describe('331차 (B) 대소문자·경로 차이', () => {
  it('(1) 추적 파일·디스크 파일에 대소문자만 다른 파일·폴더 이름이 없다', () => {
    const twins = [...lower.values()].filter((v) => v.length > 1).map((v) => v.join(' · '));
    expect(inGit.length, 'git ls-files(못 부르면 0 — 디스크 훑기만)').toBeGreaterThanOrEqual(0);
    expect(files.length, '본 파일 수').toBeGreaterThan(300);
    expect(twins, `대소문자만 다른 이름 ${twins.length}(리눅스에선 둘, macOS에선 하나 — 또는 git 색인과 디스크가 어긋남):\n${twins.join('\n')}`).toEqual([]);
  });

  it('(2) 소스·시험·도구·워크플로가 이름으로 부르는 파일이 실제 이름과 대소문자까지 같다(어긴 것 전체를 메시지로)', () => {
    const hit: Hit = { ok: 0, bad: [] };
    const scanned = files.filter(inScope);
    for (const f of scanned) refs(f, readFileSync(join(ROOT, f), 'utf8').split('\n'), hit);
    expect(scanned.length, '훑은 파일 수').toBeGreaterThan(300);
    expect(hit.ok, '실제 이름으로 푼 자리 수').toBeGreaterThan(500);
    expect(hit.bad, `대소문자가 실제 이름과 다른 자리 ${hit.bad.length}:\n${hit.bad.join('\n')}`).toEqual([]);
    console.info(`331차: 훑은 파일 ${scanned.length} · 이름으로 부른 자리 ${hit.ok} · 대소문자 어긋남 ${hit.bad.length} · git 추적 ${inGit.length} · 디스크 ${onDisk.length}`);
  });

  it('(2) 셈 꼴: 대소문자만 틀린 경로·확장자 없는 시험 가짜 경로·맨 이름은 잡고, 맞는 이름·없는 이름은 넘긴다(꾸민 줄)', () => {
    // 틀린 글을 날 글로 두지 않는다(이 파일도 (2)가 훑는다) — 셈 때 대문자로 바꾼다
    const up = (s: string): string => s.toUpperCase();
    const hit: Hit = { ok: 0, bad: [] };
    refs('tests/app/self.test.ts', [`readFileSync(join(ROOT, 'src/app/${up('app')}.ts'), 'utf8');`, `vi.mock('../../src/app/${up('client')}');`, `const n = '${up('contributing')}.MD';`], hit);
    refs('tests/app/self.test.ts', ["readFileSync(join(ROOT, 'src/app/app.ts'));", "vi.mock('../../src/app/client');", "const x = 'src/app/nothing-here.ts';"], hit);
    refs('.github/workflows/self.yml', [`        run: sh .github/${up('korean')}-glyphs.sh`, '        run: node tools/check-browser-result.mjs'], hit);
    expect([hit.ok, hit.bad.length]).toEqual([3, 4]);
  });

  it('(3) tsconfig가 forceConsistentCasingInFileNames를 끄지 않고, TypeScript 판이 5 이상이다(기본 참)', () => {
    const ts = JSON.parse(readFileSync(join(ROOT, 'tsconfig.json'), 'utf8')) as { compilerOptions?: Record<string, unknown> };
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies?: Record<string, string>; dependencies?: Record<string, string> };
    const range = pkg.devDependencies?.typescript ?? pkg.dependencies?.typescript ?? '';
    expect([ts.compilerOptions?.forceConsistentCasingInFileNames !== false, Number(/\d+/.exec(range)?.[0] ?? 0) >= 5]).toEqual([true, true]);
  });
});
