/**
 * 336차 (B) 시험 속 고정 대기 재발 막기(정적 — tests/ 전체를 글로 읽는다). 고정 대기 = 진짜 시계로 정한 시간을 그대로 기다림:
 *   ① 약속을 정한 시간 뒤에 푸는 setTimeout(이름 r·res·resolve·ok, 수), ② 시간 인자 대기 도우미(const 이름 = (ms) => new Promise((r) => setTimeout(r, ms)) 꼴)를 수로 부름.
 * 글만으로는 가짜 시계 안인지 알 수 없어 ①은 모두 센다(가짜 시계 안이면 실제 시간은 0 — 표에 그 까닭). 마이크로태스크 비우기(Promise.resolve — 13번 예외)는 셈 밖.
 * - (가) 큰 고정 대기(100 ms 이상)는 표의 자리뿐 — 새로 생기면 실패: 기다리는 것이 끝나면 오는 신호(마감 시간 안 조건 — until 꼴·vi.waitFor)로,
 *   앱(코어)이 정말 시간으로 동작하면(머무르기·움직임 끝·한가한 동안 없음) 까닭과 함께 표에.
 * - (나) 한 줄 횟수 고리 안 고정 대기(for·while 머리 뒤 await 고정 대기 — 머리에 마감 시각(Date.now()·performance.now())을 보는 고리는 조건 기다림이라 뺌)는 표의 수뿐(ci-guard 13번).
 * - (다) 고정 대기 정적 합(①의 수 + ②의 부른 수, ms)은 예산 밑 — 줄면 예산을 내린다.
 * 판정 표는 .runtime/r336/sleeps-table.md와 같은 번호. 셈은 주석 줄을 뺀 코드 줄, 이 파일은 뺀다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SELF = 'tests/sleeps336.test.ts';
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
/** ① 약속을 정한 시간 뒤에 푸는 setTimeout(수) */
const LIT = /setTimeout\(\s*(?:r|res|resolve|ok)\s*,\s*(\d+)\s*\)/g;
/** ② 시간 인자 대기 도우미 정의 — 이름·시간 인자·풂 이름 */
const HELPER = /\bconst (\w+) = (?:async )?\((\w+)(?::\s*number)?\)(?::\s*Promise<\w+>)?\s*=>\s*new Promise(?:<\w+>)?\(\(?(\w+)\)?\s*=>\s*setTimeout\(\3,\s*\2\)\)/;
/** 고정 시간 대기 도우미 정의(인자 없음 — tick·settle·frames 꼴) */
const FIXED = /\bconst (\w+) = (?:async )?\(\)(?::\s*Promise<\w+>)?\s*=>\s*new Promise(?:<\w+>)?\(\(?(\w+)\)?\s*=>\s*setTimeout\(\2,\s*\d+\)\)/;
/** 한 줄 고리 머리와 그 뒤 await 몸 */
const LOOP = /\b(?:for|while)\s*\((.*)\)\s*await\s+(.+)$/;
/** 마감 시각을 보는 머리(조건 기다림) */
const DEADLINE = /(?:Date|performance)\.now\(\)/;
const BIG_MS = 100;

/**
 * (가) 큰 고정 대기 표: 파일 → 시간들(작은 차례). 까닭: 코어 머무르기는 코어 setTimeout 0.5초(measure-*-core — 끌어온 점을 기억하지 않아야 하는 자리·한 번 머무름),
 * 카메라 움직임 0.32초 끝·없음(camera-tip), 한가한 동안 rAF 0(motion296·308 — 없음은 조건으로 못 기다림), 입력 막힘 재기(inp288 — INP288_MEASURE일 때만 돎).
 * 336차: measure-track-core(마우스·펜 머무르기 다섯 — 손가락 없음 하나만 고정)·measure-lock-track-core(머무르기 다섯)는 코어가 점을 기억할 때까지(조건)로 바꿈
 */
const BIG: Record<string, readonly number[]> = {
  'tests/app/inp288.test.ts': [400, 400],
  'tests/app/measure-axis-core.test.ts': [700],
  'tests/app/measure-camera-tip-core.test.ts': [600, 600],
  'tests/app/measure-open-core.test.ts': [700],
  'tests/app/measure-track-core.test.ts': [700],
  'tests/app/measure-track-pick-core.test.ts': [700],
  'tests/app/measure-track-tip-core.test.ts': [700],
  'tests/app/motion296.test.ts': [150],
  'tests/app/motion308.test.ts': [150],
};
/** (나) 한 줄 횟수 고리 안 고정 대기(모두 setTimeout 0 — 그리기 몇 번·조각 받기 몇 번을 횟수로 넘김; 새 시험은 조건으로) */
const LOOPS: Record<string, number> = {
  'tests/app/filenames.test.ts': 1,
  'tests/app/focus-audit208.test.ts': 1,
  'tests/app/i18n-live201.test.ts': 1,
  'tests/app/i18n-screens199-tour.ts': 1,
  'tests/app/keysnap-core.test.ts': 3,
  'tests/app/measure-camera-tip-core.test.ts': 1,
  'tests/app/measure-perp-tab-core.test.ts': 1,
  'tests/app/measure-scene-tip-core.test.ts': 1,
  'tests/app/measure-tangent-shifttab-core.test.ts': 1,
  'tests/app/measure-track-tip-core.test.ts': 1,
  'tests/i18n.test.ts': 1,
};
/** (다) 고정 대기 정적 합 예산(ms — 336차 고친 뒤 셈) */
const SUM_MAX = 7175;

const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const code = (p: string): string[] => read(p).split('\n').filter((l) => !COMMENT.test(l));
const testFiles = (): string[] =>
  (readdirSync(join(ROOT, 'tests'), { recursive: true }) as string[])
    .map((r) => `tests/${r.split('\\').join('/')}`)
    .filter((p) => /\.ts$/.test(p) && p !== SELF)
    .sort();

interface Found {
  big: number[];
  loops: string[];
  sum: number;
  sites: number;
}
/** 한 파일의 고정 대기: 큰 것·한 줄 횟수 고리 안·정적 합·자리 수 */
function scan(lines: readonly string[]): Found {
  const helpers = new Set<string>();
  const fixed = new Set<string>();
  for (const l of lines) {
    const h = HELPER.exec(l);
    if (h) helpers.add(h[1]!);
    const f = FIXED.exec(l);
    if (f) fixed.add(f[1]!);
  }
  const out: Found = { big: [], loops: [], sum: 0, sites: 0 };
  const take = (n: number): void => {
    out.sum += n;
    out.sites++;
    if (n >= BIG_MS) out.big.push(n);
  };
  for (const l of lines) {
    for (const m of l.matchAll(LIT)) take(Number(m[1]));
    for (const name of helpers) for (const m of l.matchAll(new RegExp(`\\b${name}\\((\\d+)\\)`, 'g'))) take(Number(m[1]));
    const loop = LOOP.exec(l);
    if (!loop || DEADLINE.test(loop[1]!)) continue;
    const body = loop[2]!;
    const call = /^(\w+)\(/.exec(body)?.[1];
    if (/^new Promise\b.*\bsetTimeout\(/.test(body) || (call && (helpers.has(call) || fixed.has(call)))) out.loops.push(l.trim());
  }
  out.big.sort((a, b) => a - b);
  return out;
}

describe('336차 (B) 시험 속 고정 대기 — 정적 셈', () => {
  it('큰 고정 대기(100 ms 이상)·한 줄 횟수 고리 안 고정 대기는 표의 자리뿐이고 정적 합은 예산 밑(어긴 것 전체를 메시지로)', () => {
    const bad: string[] = [];
    let sum = 0;
    let sites = 0;
    const files = testFiles();
    for (const f of files) {
      const r = scan(code(f));
      sum += r.sum;
      sites += r.sites;
      if (JSON.stringify(r.big) !== JSON.stringify(BIG[f] ?? [])) bad.push(`${f}: 큰 고정 대기 [${r.big.join(', ')}](표 [${(BIG[f] ?? []).join(', ')}]) — 끝나면 오는 신호(마감 시간 안 조건)로, 앱이 시간으로 동작하면 까닭과 함께 표에`);
      if (r.loops.length !== (LOOPS[f] ?? 0)) bad.push(`${f}: 횟수 고리 안 고정 대기 ${r.loops.length}(표 ${LOOPS[f] ?? 0}) — 「${r.loops.join(' / ').slice(0, 160)}」 — 조건(마감 시간 안)으로`);
    }
    for (const f of [...Object.keys(BIG), ...Object.keys(LOOPS)]) if (!files.includes(f)) bad.push(`${f}: 표에 있으나 파일 없음`);
    if (sum > SUM_MAX) bad.push(`고정 대기 정적 합 ${sum} ms(${sites}자리) — 예산 ${SUM_MAX} ms 넘음`);
    expect(files.length, '본 시험 쪽 .ts 수').toBeGreaterThan(280);
    expect(bad, `고정 대기 어긴 것 ${bad.length}(정적 합 ${sum} ms·${sites}자리):\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈 꼴: 수 setTimeout·시간 인자 도우미 부름은 세고, 마감 시각을 보는 고리는 횟수 고리에서 빠진다(꾸민 글)', () => {
    const lines = [
      'const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));',
      'const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));',
      'await new Promise((r) => setTimeout(r, 600));',
      'await wait(700);',
      'for (let i = 0; i < n; i++) await tick();',
      'for (let i=0;i<4;i++) await new Promise(resolve=>setTimeout(resolve,0));',
      'while (!ok() && Date.now() < end) await wait(5);',
      'for (const k of [1, 2]) await to(k);',
      'for (let i = 0; i < 20; i++) await Promise.resolve();',
    ];
    const r = scan(lines);
    expect([r.big, r.loops.length, r.sum, r.sites]).toEqual([[600, 700], 2, 1305, 5]);
  });
});
