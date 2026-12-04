/**
 * 341차 (B) CI: 시험 안 무거운 준비 되풀이 감사 — 정적(글만 읽음, 망·셸 0).
 * 감사(.runtime/r341/setupcost-table.md): 무게표 상위 20 파일(무게 합 200,787 — 전체의 43%)을 읽고, 시험이 많거나 준비가 되풀이될 만한 셋(view-tools·app/sim·sweep)을
 * --reporter=verbose로 하나씩 쟀다. 상위 20의 시간은 시험 몸의 일 — 시험마다 새로 세워야 하는 바뀌는 상태(앱·DOM·가짜 전역 — 340차 격리)·셈 자체(이동 한도·고리 셈)·
 * 시험 대상인 자식 프로세스(sweep CLI 다섯 번 3.96초) — 이고, 읽기 전용 준비를 시험마다 되풀이하는 몫은 작았다: view-tools가 styles.css(59 KB)를 여덟 시험에서
 * 따로 읽고 주석을 지우는 합 10 ms 밑(파일 2.62초의 1% 밑), sweep 「요약과 비교」의 폴더 훑기·해석(recs) 세 번 3~4 ms씩. −10% 밑이라 고친 파일은 없고(표에만),
 * 이 시험은 그 꼴이 늘지 않게 고정한다:
 *  ① 한 시험 파일이 같은 소스 글(src·site·.github·index.html)을 readFileSync로 읽는 자리는 하나 — 여럿이면 파일 머리(모듈 상수)에서 한 번 읽어 쓴다. 지금 여럿인 셋은 표(까닭·셈)
 *  ② beforeEach 몸에는 소스 읽기·?raw·자식 프로세스가 없다(시험마다 되풀이 — 읽기 전용이면 beforeAll·모듈 상수로, 바뀌는 상태만 시험마다)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SELF = 'tests/setupcost341.test.ts';
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const testFiles = (): string[] =>
  (readdirSync(join(ROOT, 'tests'), { recursive: true }) as string[])
    .map((r) => `tests/${r.split('\\').join('/')}`)
    .filter((p) => /\.ts$/.test(p) && p !== SELF)
    .sort();

/** readFileSync 부름 안의 소스 글 경로(앞 ../ 뺌) */
const SOURCE_READ = /readFileSync\([^']*'(?:\.\.\/)*((?:src\/|site\/|\.github\/|index\.html)[^']*)'/g;
/** beforeEach 몸에 두지 않는 무거운 준비 */
const HEAVY = /readFileSync\(|\?raw['"]|spawnSync\(|execFileSync\(|execSync\(/;

/**
 * ① 같은 소스를 시험 몸마다 따로 읽는 파일(「파일\t경로」 → 자리 수) — 341차 셈: 59 KB 한 번 읽고 주석 지우기가 1 ms 안팎이라 합 10 ms 밑(view-tools 2.62초·app/sim 5.35초의 1% 밑)
 * — −10% 밑이라 두었다. 늘거나 새 파일이 생기면 파일 머리에서 한 번 읽어 모듈 상수로(읽기 전용 글이라 시험 사이에 나눠도 격리가 깨지지 않는다)
 */
const KEEP: Readonly<Record<string, number>> = {
  'tests/app/lathe-tools.test.ts\tsrc/app/styles.css': 2,
  'tests/app/sim.test.ts\tsrc/app/styles.css': 2,
  'tests/app/view-tools.test.ts\tsrc/app/styles.css': 8,
};

/** 한 파일 글에서 readFileSync로 읽는 소스 경로별 자리 수(주석 줄 뺌) */
function sourceReads(lines: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) if (!COMMENT.test(l)) for (const m of l.matchAll(SOURCE_READ)) out.set(m[1]!, (out.get(m[1]!) ?? 0) + 1);
  return out;
}

/** beforeEach( 부름마다 괄호 짝으로 자른 몸(주석 줄을 뺀 글에서) */
function beforeEachBodies(text: string): string[] {
  const code = text
    .split('\n')
    .filter((l) => !COMMENT.test(l))
    .join('\n');
  const out: string[] = [];
  for (let at = code.indexOf('beforeEach('); at >= 0; at = code.indexOf('beforeEach(', at + 1)) {
    let depth = 0;
    let end = at + 'beforeEach'.length;
    do {
      const c = code[end];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      end++;
    } while (depth > 0 && end < code.length);
    out.push(code.slice(at, end));
  }
  return out;
}

describe('341차 (B) 시험 안 무거운 준비 되풀이 — 정적 셈', () => {
  it('① 같은 소스 글을 readFileSync로 여러 자리에서 읽는 시험 파일은 표의 셋뿐(셈까지 같음 — 늘면 파일 머리에서 한 번)', () => {
    const seen: Record<string, number> = {};
    const files = testFiles();
    for (const f of files) for (const [p, n] of sourceReads(read(f).split('\n'))) if (n > 1) seen[`${f}\t${p}`] = n;
    const bad = [
      ...Object.entries(seen)
        .filter(([k, n]) => KEEP[k] !== n)
        .map(([k, n]) => `${k.replace('\t', ': ')} ${n}자리(표 ${KEEP[k] ?? '없음'}) — 파일 머리에서 한 번 읽어 모듈 상수로`),
      ...Object.keys(KEEP)
        .filter((k) => !(k in seen))
        .map((k) => `${k.replace('\t', ': ')}: 표에 있으나 이제 여럿이 아님 — 표에서 지운다`),
    ];
    expect(files.length, '본 시험 쪽 .ts 수').toBeGreaterThan(280);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('② beforeEach 몸에 소스 읽기·?raw·자식 프로세스가 없다(시험마다 되풀이 — 읽기 전용 준비는 beforeAll·모듈 상수로)', () => {
    const bad: string[] = [];
    let bodies = 0;
    for (const f of testFiles())
      for (const b of beforeEachBodies(read(f))) {
        bodies++;
        if (HEAVY.test(b)) bad.push(`${f}: 「${b.slice(0, 120).replace(/\s+/g, ' ')}…」`);
      }
    expect(bodies, '셈한 beforeEach 몸 수').toBeGreaterThan(100);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈 꼴: 경로마다 자리를 세고(앞 ../·주석 줄은 뺌), beforeEach 몸은 괄호 짝까지만 자른다(꾸민 글)', () => {
    const reads = sourceReads([
      "const a = readFileSync(join(ROOT, 'src/fake-a.css'), 'utf8');",
      "const b = readFileSync(join(__dirname, '../../src/fake-a.css'), 'utf8');",
      "// readFileSync(join(ROOT, 'src/fake-a.css'))",
      "const c = readFileSync(join(ROOT, 'site/fake-b.json'), 'utf8') + readFileSync(join(ROOT, 'index.html'), 'utf8');",
    ]);
    expect(Object.fromEntries(reads)).toEqual({ 'src/fake-a.css': 2, 'site/fake-b.json': 1, 'index.html': 1 });
    const bodies = beforeEachBodies(["beforeEach(() => {\n  f(g(1));\n});", "it('x', () => readFileSync(join(ROOT, 'src/fake-a.css')));", 'beforeEach(async () => {\n  // readFileSync(주석)\n  await h();\n});'].join('\n'));
    expect([bodies.length, bodies.some((b) => HEAVY.test(b)), bodies[0]]).toEqual([2, false, 'beforeEach(() => {\n  f(g(1));\n})']);
  });
});
