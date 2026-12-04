/**
 * 328차 (B) 시간 의존 시험 재발 막기(12-04 #371 test (1/5) idle300 (다) — 시험이 togglePlay 뒤 performance.now()를 따로 잡아, 느린 러너에서 그 사이 일이
 * 20 ms를 넘자 앱의 앞 시각(lastT — 누를 때 잡음)과 어긋나 「재생한 초」 단언이 깨졌다. 리드 77b06a2가 누르는 동안 시계를 멈춰 고침).
 * 「시험 시계로 지은 시각」 — 시험이 진짜 시계를 따로 읽어(`이름 = performance.now()`·`Date.now()`) 그 이름에 수를 더하고 빼 앱에 넘기는(프레임 시각·기록 시각) 시험 파일 —
 * 을 tests/ 전체에서 찾아, 판정 표(.runtime/r328/clock-table.md)와 같은지 본다:
 * - 고정: 앱이 시각을 잡는 동안 시험이 시계를 멈춘다(`vi.spyOn(performance, 'now')`·`vi.spyOn(Date, 'now')` — 그 줄 수를 고정). 허용 오차를 넓혀 덮지 않는다.
 * - 여유: 판정한 까닭(어긋남이 단언에 닿지 않음 — 상한에 잘림·차례만·`> 0`·여유 큰 창).
 * 새 파일이 이 꼴을 쓰면 시계를 멈추거나 까닭과 함께 표에 넣는다. 셈은 주석 줄을 뺀 코드 줄.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SELF = 'tests/clock328.test.ts';
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
/** 순수 시계 읽기를 받는 이름(뒤에 셈이 붙지 않은 읽기 — 마감 시간 `end = now + ms` 꼴은 빠진다) */
const READ = /\b([A-Za-z_$][\w$]*)\s*=\s*(?:performance|Date)\.now\(\)(?!\s*[-+*/])/g;
/** 앱이 시각을 잡는 동안 시계를 멈춤 */
const FREEZE = /vi\.spyOn\((?:performance|Date), 'now'\)/g;

/** [파일, 판정, 멈춤 줄 수(고정만), 까닭] */
const JUDGED: readonly (readonly [string, '고정' | '여유', number, string])[] = [
  ['tests/app/idle300.test.ts', '고정', 1, '(다) X1 재생한 초 ±20 ms — 누르는 동안 시계를 t에 멈춤(326차 리드 77b06a2)'],
  ['tests/app/time-jump250.test.ts', '고정', 1, '(가) P1 — 328차: 누르는 동안 시계를 start에 멈춤(전에는 누른 뒤 따로 잡아 앞 시각과 40 ms 넘게 어긋나면 첫 프레임이 나아가 first 0이 깨짐)'],
  ['tests/app/motion308.test.ts', '고정', 1, 'M1 ×1 6초 — 328차: 누르는 동안 시계를 clock에 멈춤(전에는 syncClock 뒤 따로 — 여유 0.5초)'],
  ['tests/app/hiddentab271.test.ts', '여유', 0, 'P1 — 첫 프레임 어긋남은 한 프레임 상한(250 ms)에 잘리고 단언은 두 프레임 차(0.25·0.016 밑)·켜짐(프로그램 약 17초)'],
  ['tests/app/bfcache261.test.ts', '여유', 0, 'B5 — hiddentab271 P1과 같은 꼴, S3 기록 시각은 차례만'],
  ['tests/app/extreme-values251.test.ts', '여유', 0, '(나) 끝까지 재생 — 끝 값(전체 시간)·시간 글 꼴만'],
  ['tests/app/late-callback239.test.ts', '여유', 0, 'R5 — 앱 앞 시각이 t0보다 앞이라 첫 차이가 200 ms 넘음, 단언은 0보다 큼뿐'],
  ['tests/app/twotabs273.test.ts', '여유', 0, 'R1~R4 — 기록 시각을 시험이 정해 넘김(차례만)'],
  ['tests/app/storedvalues287.test.ts', '여유', 0, 'R — 기록 시각 차례만'],
  ['tests/app/multi-tab252.test.ts', '여유', 0, '(나) 기록 시각을 시험이 넘김(차례), I7 공유 자리 창 ±600초에 1.5초·1시간·하루(여유 598초)'],
  ['tests/app/storage-fail242.test.ts', '여유', 0, '기록 시각 차례만(NOW - 1~60초)'],
];

const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const code = (p: string): string[] => read(p).split('\n').filter((l) => !COMMENT.test(l));
const testFiles = (): string[] =>
  (readdirSync(join(ROOT, 'tests'), { recursive: true }) as string[])
    .map((r) => `tests/${r.split('\\').join('/')}`)
    .filter((p) => /\.ts$/.test(p) && p !== SELF)
    .sort();
/** 그 파일에서 시험 시계로 지은 이름들(순수 읽기를 받은 이름이 덧셈·뺄셈의 왼쪽에 쓰임) */
function built(p: string): string[] {
  const lines = code(p);
  const names = new Set<string>();
  for (const l of lines) for (const m of l.matchAll(READ)) names.add(m[1]!);
  return [...names].filter((n) => {
    const left = new RegExp(`(?<![.\\w$])${n.replace(/\$/g, '\\$')}\\s*[-+]=?\\s*[\\w(]`);
    return lines.some((l) => left.test(l));
  });
}

describe('328차 (B) 시간 의존 시험 — 정적 셈', () => {
  it('시험 시계로 지은 시각을 앱에 넘기는 시험 파일이 판정 표와 같고, 고정 파일은 앱이 시각을 잡는 동안 시계를 멈춘다(어긴 것 전체를 메시지로)', () => {
    const bad: string[] = [];
    const found = testFiles().filter((p) => built(p).length);
    const judged = new Map(JUDGED.map(([f, v, n]) => [f, [v, n] as const]));
    for (const f of found) if (!judged.has(f)) bad.push(`${f}: 표에 없음(시험 시계로 지은 이름 ${built(f).join('·')}) — 앱이 시각을 잡는 동안 시계를 멈추거나 까닭과 함께 표에`);
    for (const [f, [v, n]] of judged) {
      if (!found.includes(f)) bad.push(`${f}: 이 꼴이 없어짐 — 표에서 뺄 것`);
      const c = code(f).join('\n').match(FREEZE)?.length ?? 0;
      if (v === '고정' && c !== n) bad.push(`${f}: 시계 멈춤 ${c}줄(표 ${n}) — 누르는 동안 vi.spyOn(performance, 'now')로`);
    }
    expect(found.length, '찾은 파일 수').toBeGreaterThan(5);
    expect(bad, `시간 의존 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈 꼴: 마감 시간·예산·기록은 빠지고, 읽은 이름을 왼쪽에 둔 덧셈·뺄셈만 잡는다(꾸민 글)', () => {
    const lines = [
      'const end = performance.now() + ms;',
      'if (performance.now() > end) return false;',
      'const t0 = Date.now();',
      'expect(Date.now() - t0).toBeLessThan(4000);',
      'let start = performance.now();',
      'frame(start + 16);',
    ];
    const names = new Set<string>();
    for (const l of lines) for (const m of l.matchAll(READ)) names.add(m[1]!);
    const left = [...names].filter((n) => lines.some((l) => new RegExp(`(?<![.\\w$])${n}\\s*[-+]=?\\s*[\\w(]`).test(l)));
    expect([[...names].sort(), left]).toEqual([['start', 't0'], ['start']]);
  });
});
