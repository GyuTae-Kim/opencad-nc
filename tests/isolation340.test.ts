/**
 * 340차 (B) 시험 격리·차례 의존 재발 막기(정적 — tests/ 글만 읽는다). Vitest는 시험 파일마다 따로 돌지만(isolate — 파일마다 새 환경) 한 파일 안 시험 사이에는
 * 전역·가짜가 남는다: 시험이 바꾼 전역을 되돌리지 않으면 뒤 시험이 앞 시험에 기대어 통과(거짓 통과)하거나 `-t`로 하나만 돌리면 실패한다. 공용 설정(vite.config test)은
 * restoreMocks·unstubGlobals를 켜지 않았고(득실 표 — 사용자 결정 거리), setupFiles(file-end-timers.ts)는 파일 끝 시계만 비운다. 표는 .runtime/r340/isolation-table.md.
 * - vi.stubGlobal이 든 시험 파일엔 vi.unstubAllGlobals() — 없으면 STUB_KEEP(까닭)이고 그 파일의 stubGlobal은 모두 맨 위(들여쓰기 0)나 beforeAll 안(모든 시험이 같은 값).
 * - vi.useFakeTimers가 든 시험 파일엔 vi.useRealTimers().
 * - vi.spyOn이 든 시험 파일엔 되돌림(mockRestore()·vi.restoreAllMocks()) — 없으면 SPY_KEEP(까닭 — 340차 섞기·-t 단독 실행 기록).
 * - localStorage·sessionStorage.setItem이 든 시험 파일엔 clear()·removeItem().
 * - 위 꼴을 품은 도우미(.test.ts 아닌 tests/ 파일)는 스스로 되돌리거나, 그것을 가져오는 시험 파일이 모두 되돌린다.
 * 셈은 주석 줄을 뺀 코드 줄, 이 파일은 뺀다. 저부하: 파일 읽기 수백.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SELF = 'tests/isolation340.test.ts';
const COMMENT = /^\s*(\/\/|\*|\/\*)/;

/** 갈래: 바꾸는 꼴 → 되돌리는 꼴 */
const RULES: readonly { readonly name: string; readonly change: RegExp; readonly restore: RegExp }[] = [
  { name: 'stubGlobal', change: /vi\.stubGlobal\(/, restore: /vi\.unstubAllGlobals\(\)/ },
  { name: 'useFakeTimers', change: /vi\.useFakeTimers\(/, restore: /vi\.useRealTimers\(\)/ },
  { name: 'spyOn', change: /vi\.spyOn\(/, restore: /\.mockRestore\(\)|vi\.restoreAllMocks\(\)/ },
  { name: 'storage', change: /(?:localStorage|sessionStorage)\.setItem\(/, restore: /(?:localStorage|sessionStorage)\.(?:clear|removeItem)\(/ },
];

/** 되돌리지 않는 stubGlobal 파일과 까닭(340차 — 모두 맨 위·beforeAll에서만 건다: 모든 시험이 같은 값, 파일 끝은 isolate가 환경째 버린다) */
const STUB_KEEP: Readonly<Record<string, string>> = {
  'tests/app/keysnap-core.test.ts': '맨 위 matchMedia·ResizeObserver(실제 코어 시험 — 시험마다 같은 값)',
  'tests/app/measure-camera-tip-core.test.ts': '맨 위 matchMedia·ResizeObserver(같음)',
  'tests/app/measure-perp-tab-core.test.ts': '맨 위 matchMedia·ResizeObserver(같음)',
  'tests/app/measure-scene-tip-core.test.ts': '맨 위 matchMedia·ResizeObserver·rAF(같음)',
  'tests/app/measure-tangent-shifttab-core.test.ts': '맨 위 matchMedia·ResizeObserver(같음)',
  'tests/app/measure-track-tip-core.test.ts': '맨 위 matchMedia·ResizeObserver(같음)',
  'tests/app/pick-through-core.test.ts': '맨 위 matchMedia·ResizeObserver(같음)',
  'tests/app/pocket-lid-core.test.ts': '맨 위 matchMedia·ResizeObserver(같음)',
};
/** 되돌리지 않는 spyOn 파일과 까닭(340차 섞기 --sequence.shuffle.tests seed 340·-t 단독 실행에서 결과가 같았다 — .runtime/r340/isolation-table.md) */
const SPY_KEEP: Readonly<Record<string, string>> = {
  'tests/clock328.test.ts': '글 속 낱말(판정 메시지의 「vi.spyOn(performance, …)」) — spy 없음',
  'tests/app/job.test.ts': '그 시험이 만든 앱의 파일 칸 click(다음 시험은 새 앱·새 칸) — 섞기 통과',
  'tests/app/measure-track-pick-core.test.ts': '그 시험이 만든 뷰어의 setMeasureTrackPoints 감시(부르면 그대로 — 다음 시험은 새 뷰어)',
  'tests/app/sim.test.ts': '189차 시험의 3D 보기·body style.setProperty 감시(부르면 그대로, 이름으로 거른 마지막 값만 읽음) — 섞기·-t 단독 통과',
  'tests/app/view-tools.test.ts': '띠 시험(185·188·193차)의 style.setProperty 감시(부르면 그대로, 이름으로 거른 마지막 값만 읽음) — 섞기·-t 단독 통과',
};

const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const code = (p: string): string =>
  read(p)
    .split('\n')
    .filter((l) => !COMMENT.test(l))
    .join('\n');
const tsFiles = (): string[] =>
  (readdirSync(join(ROOT, 'tests'), { recursive: true }) as string[])
    .map((r) => `tests/${r.split('\\').join('/')}`)
    .filter((p) => /\.ts$/.test(p) && p !== SELF)
    .sort();

/** 고리 부름(beforeAll( 등)의 글 구간 — 괄호 짝 */
function blocks(text: string, hook: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(new RegExp(`\\b${hook}\\(`, 'g'))) {
    let depth = 0;
    let i = m.index + hook.length;
    for (; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')' && --depth === 0) break;
    }
    out.push([m.index, i]);
  }
  return out;
}
/** 그 꼴이 모두 맨 위(줄 들여쓰기 0)이거나 beforeAll 안인지 */
function onlyFileWide(text: string, change: RegExp): boolean {
  const all = blocks(text, 'beforeAll');
  return [...text.matchAll(new RegExp(change.source, 'g'))].every((m) => {
    const start = text.lastIndexOf('\n', m.index - 1) + 1;
    return !/^\s/.test(text.slice(start, m.index + 1)) || all.some(([a, b]) => m.index >= a && m.index <= b);
  });
}

describe('340차 (B) 시험 격리 — 정적 셈', () => {
  it('전역·가짜를 바꾸는 시험 파일은 같은 파일에서 되돌리고(stubGlobal·useFakeTimers·spyOn·저장소), 되돌리지 않는 파일은 표의 까닭뿐(어긴 것 전체를 메시지로)', () => {
    const files = tsFiles();
    const texts = new Map(files.map((f) => [f, code(f)]));
    const bad: string[] = [];
    const keptStub: string[] = [];
    const keptSpy: string[] = [];
    for (const [f, text] of texts) {
      const isTest = f.endsWith('.test.ts');
      for (const r of RULES) {
        if (!r.change.test(text) || r.restore.test(text)) continue;
        if (isTest) {
          if (r.name === 'stubGlobal' && STUB_KEEP[f]) {
            keptStub.push(f);
            if (!onlyFileWide(text, r.change)) bad.push(`${f}: stubGlobal이 시험 안·도우미에도 있음(표 STUB_KEEP 까닭 「맨 위·beforeAll만」이 깨짐) — afterEach에서 vi.unstubAllGlobals()`);
          } else if (r.name === 'spyOn' && SPY_KEEP[f]) keptSpy.push(f);
          else bad.push(`${f}: ${r.name}를 되돌리지 않음 — afterEach(또는 그 시험 끝)에서 되돌리거나 까닭과 함께 표에`);
          continue;
        }
        // 도우미: 그것을 가져오는 시험 파일이 모두 되돌린다
        const base = f.replace(/^.*\//, '').replace(/\.ts$/, '');
        const users = [...texts].filter(([g, t]) => g.endsWith('.test.ts') && new RegExp(`from '\\./${base}'|from '\\.\\./app/${base}'`).test(t));
        for (const [g, t] of users) if (!r.restore.test(t)) bad.push(`${g}: 도우미 ${f}의 ${r.name}를 되돌리지 않음`);
        if (!users.length) bad.push(`${f}: ${r.name}를 바꾸고 되돌리지 않는 도우미인데 가져오는 시험이 없음`);
      }
    }
    for (const f of Object.keys(STUB_KEEP)) if (!keptStub.includes(f)) bad.push(`${f}: STUB_KEEP에 있으나 이제 되돌림(또는 파일 없음) — 표에서 뺄 것`);
    for (const f of Object.keys(SPY_KEEP)) if (!keptSpy.includes(f)) bad.push(`${f}: SPY_KEEP에 있으나 이제 되돌림(또는 파일 없음) — 표에서 뺄 것`);
    expect(files.length, '본 시험 쪽 .ts 수').toBeGreaterThan(280);
    expect(bad, `시험 격리 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈 꼴: 맨 위·beforeAll의 stubGlobal은 파일 전체 몫, 시험 안은 아님 · 괄호 짝 구간(꾸민 글)', () => {
    const top = "vi.stubGlobal('a', 1);\nbeforeAll(() => {\n  vi.stubGlobal('b', 2);\n});\n";
    const inTest = `${top}it('x', () => {\n  vi.stubGlobal('c', 3);\n});\n`;
    expect([onlyFileWide(top, RULES[0]!.change), onlyFileWide(inTest, RULES[0]!.change), blocks('beforeAll(() => { f(g(1)); });', 'beforeAll')]).toEqual([true, false, [[0, 28]]]);
  });
});
