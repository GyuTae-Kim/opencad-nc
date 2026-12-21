/**
 * 334차 (B) 쓰지 않는 것 감사(정적 — 글만 읽는다, 새 도구 0). tsc noUnusedLocals는 파일 안만 보아 다른 파일이 부르지 않는 내보내기를 못 잡는다 —
 * 그런 내보내기·어느 파일도 가져오지 않는 src 파일·부르는 곳 없는 npm 스크립트·가져오는 곳 없는 의존이 typecheck·build·시험이 읽는 짐과
 * npm ci를 늘리지 않게 지킨다. 표는 .runtime/r334/unused-table.md.
 * - 내보내기: src 아래 .ts의 export 선언과 export { … } 목록(다시 내보내기·export * 빼고)마다 그 이름이 다른 파일(src·scripts·tools·.github·
 *   vite.config.ts·index.html·tests)에 낱말로 나오는지 — 흔한 이름·속성 이름·주석도 쓰임으로 센다(아무도 안 부름만 좁게 센다).
 *   시험만 부르는 것은 시험을 위해 둔 것(둠). 아무도 부르지 않는 것은 KEPT(까닭과 함께)뿐 — 새로 생기면 파일 안에서만 쓰는 것은 export만 떼고,
 *   파일 안에서도 안 쓰는 것은 지운다.
 * - 파일: src 파일마다 다른 파일의 import·import()·new URL(…, import.meta.url)·vi.mock·index.html script·package.json exports가 가리키는지.
 * - npm 스크립트·의존: 부르는 곳(워크플로·다른 스크립트·README·PR 틀)·가져오는 곳(import·bin·tsconfig types·vitest 환경)이 있는지
 *   (없는 것은 표 — package.json·잠금 파일은 이번 차수에 바꾸지 않음).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const cache = new Map<string, string>();
const read = (p: string): string => cache.get(p) ?? (cache.set(p, readFileSync(join(ROOT, p), 'utf8')), cache.get(p)!);
/** 한 폴더 아래 파일(빗금 경로) */
const under = (dir: string): string[] =>
  (readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[])
    .filter((e) => e.isFile())
    .map((e) => `${e.parentPath}/${e.name}`.slice(ROOT.length + 1).split('\\').join('/'))
    .sort();
const CODE = /\.(?:ts|mts|mjs|js)$/;
const SRC = under('src').filter((p) => /\.(?:ts|css)$/.test(p));
const SRC_TS = SRC.filter((p) => p.endsWith('.ts'));
/** src 쪽(앱·도구·설정·워크플로 도구) — 시험 밖에서 부르는 곳 */
// 도구 쪽 HTML 진입점(site/pages.mjs — G코드 사전 gcode-dictionary/index.html의 script가 src/dictionary/main.ts를 가리킨다)도 앱 뿌리 index.html처럼 센다
const SIDE = [...SRC_TS, ...[...under('scripts'), ...under('tools'), ...under('.github')].filter((p) => CODE.test(p)), 'vite.config.ts', 'index.html', 'gcode-dictionary/index.html'];
/** 시험 쪽(이 파일 빼고 — 이 파일의 낱말이 쓰임으로 잡히지 않게) */
const TESTS = under('tests').filter((p) => p.endsWith('.ts') && p !== 'tests/unused334.test.ts');
const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;
const tokens = new Map<string, Set<string>>([...SIDE, ...TESTS].map((p) => [p, new Set<string>(read(p).match(/[A-Za-z_$][\w$]*/g) ?? [])]));
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** export 선언·지역 목록(export { a, b }) — 다시 내보내기(from)·export *는 원래 파일에서 센다 */
const DECL = /^export\s+(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
const LIST = /^export\s+(?:type\s+)?\{([^}]*)\}\s*;?\s*$/gm;
function exportsOf(f: string): string[] {
  const t = read(f);
  const out = [...t.matchAll(DECL)].map((m) => m[1]!);
  for (const m of t.matchAll(LIST))
    for (const part of m[1]!.split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()!.trim();
      if (name) out.push(name);
    }
  return [...new Set(out)];
}
type Use = 'side' | 'tests' | 'local' | 'none';
/** side = 시험 밖 다른 파일, tests = 시험만, local = 그 파일 안에서만(export만 뗄 것), none = 아무도(지울 것) */
function useOf(f: string, name: string): Use {
  if (SIDE.some((g) => g !== f && tokens.get(g)!.has(name))) return 'side';
  if (TESTS.some((g) => tokens.get(g)!.has(name))) return 'tests';
  const code = read(f)
    .split('\n')
    .filter((l) => !COMMENT.test(l))
    .join('\n');
  return (code.match(new RegExp(`(?<![\\w$])${esc(name)}(?![\\w$])`, 'g'))?.length ?? 0) > 1 ? 'local' : 'none';
}

const PUBLIC = '공개 꼴 모듈(src 맨 위 해석기·view — package.json exports의 ./*·입구 src/index.ts) — 밖에서 쓸 수 있는 이름이라 둠';
const TYPE = '내보낸 함수·클래스의 매개·돌려줌·주인(host) 꼴 — 이름을 붙여 쓸 수 있게 둠(형이라 JS 바뀜 0)';
const LOCAL_FN = '앱 안 함수 — 파일 안에서만 씀(export만 떼면 됨). 떼도 빌드·typecheck 바뀜 0이고 글로 읽는 시험이 많은 파일이라 둠(판단 거리 — README 334차)';
/**
 * 아무도(src·도구·시험) 부르지 않는데 두는 내보내기 — [파일, 이름들, 까닭](334차 60 — .runtime/r334/unused-table.md). 이 밖의 새 것은 실패
 * (파일 안에서만 쓰면 export만 떼고, 파일 안에서도 안 쓰면 지운다 — 334차 src/affine.ts identityAffine·applyLinear 지움).
 */
const KEPT: readonly (readonly [string, readonly string[], string])[] = [
  ['src/corner.ts', ['CornerCut'], PUBLIC],
  ['src/emitter.ts', ['SplineRec', 'IDLE_BLOCK_MAX', 'BAD_BLOCK_MAX', 'VerMap'], PUBLIC],
  ['src/expr.ts', ['GExprEnv', 'MprExprEnv'], PUBLIC],
  ['src/gcode.ts', ['headText'], PUBLIC],
  ['src/index.ts', ['NcParsed'], PUBLIC],
  ['src/job.ts', ['JobKind'], PUBLIC],
  ['src/lathe-g7x.ts', ['G7xMove', 'C95Kind'], PUBLIC],
  // NcMoves는 544차부터 emitter.ts(stoppedCutLines — 주축이 멈춘 채 한 이송의 공중 접근 가리기)가 쓴다
  ['src/model.ts', ['NcMoveKindName', 'NcArcs', 'NcHoles'], PUBLIC],
  ['src/scene.ts', ['edgeBandSegments'], PUBLIC],
  // slLoopDist는 353차부터 gcode.ts G150 거친 깎기 길(윤곽 위 판정)이, slStartNear는 354차부터 G150 K 안쪽 거친 윤곽의 시작 자리가 쓴다
  ['src/view/vlist.ts', ['ListWindow', 'LIST_MAX_PX', 'scrollTopForTop', 'VirtualListOptions'], PUBLIC],
  ['src/xml.ts', ['XmlProblem', 'XmlParseOptions', 'decodeXmlEntities'], PUBLIC],
  ['src/app/aim.ts', ['AimOptions'], TYPE],
  ['src/app/app.ts', ['AppState', 'OpencadAppApi', 'NcViewerAppOptions'], TYPE],
  ['src/app/app.ts', ['matchesFocusVisible'], LOCAL_FN],
  ['src/app/doc.ts', ['MprOpRow'], TYPE],
  ['src/app/format.ts', ['StartRequest', 'OnceParams'], TYPE],
  ['src/app/keysnap.ts', ['DictLookup', 'PerpSpeechInput'], TYPE],
  ['src/app/measure-lock.ts', ['MeasureLockHost', 'TrackDirMeet'], TYPE],
  ['src/app/measure-track.ts', ['TrackPickHost'], TYPE],
  ['src/app/notices.ts', ['NoticeView', 'NoticeHost'], TYPE],
  ['src/app/panel-info.ts', ['MprVarRow', 'OptKey'], TYPE],
  ['src/app/panel-info.ts', ['ncInfo'], `${LOCAL_FN} · 나눠 받는 조각(import() 이름 공간)이라 떼면 그 조각 바이트가 바뀜`],
  ['src/app/panel.ts', ['sheetFraction'], LOCAL_FN],
  ['src/app/recent.ts', ['ShareRead'], TYPE],
  ['src/app/settings.ts', ['Xyz', 'LatheToolSetting'], TYPE],
  ['src/app/shortcuts.ts', ['ShortcutGroup'], TYPE],
  ['src/app/tangent.ts', ['ArcEnd', 'SplineHit'], TYPE],
  ['src/sim/engine.ts', ['SimEngineOptions'], TYPE],
  ['src/sim/grid.ts', ['StampResult'], TYPE],
  ['src/sim/panel.ts', ['PanelBox'], TYPE],
  ['src/sim/protocol.ts', ['SimInitRequest'], TYPE],
  ['src/sim/setup.ts', ['SimBlockCode', 'SimMoveData'], TYPE],
  ['src/sim/setup.ts', ['panelToolKey'], LOCAL_FN],
  ['src/sim/tool.ts', ['SimToolSource'], TYPE],
  ['src/sim/tool.ts', ['defaultDiameter'], LOCAL_FN],
];

/** 가져오는 글(import·import()·new URL 워커·vi.mock·index.html script·package.json exports) */
const SPECS = [
  /\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  /new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g,
  /\bvi\.mock\(\s*['"]([^'"]+)['"]/g,
  /\bsrc=["']((?:\.?\/)?src\/[^"']+)["']/g,
];
function target(from: string, spec: string): string | null {
  const s = spec.replace(/[?#].*$/, '');
  const base = /^\.\.?\//.test(s) && from !== 'package.json' ? posix.join(posix.dirname(from), s) : /^(?:\.?\/)?src\//.test(s) ? s.replace(/^\.?\//, '') : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}/index.ts`].find((c) => SRC.includes(c)) ?? null;
}
/** src 파일 → 가리키는 다른 파일들 */
function referrers(): Map<string, Set<string>> {
  const by = new Map<string, Set<string>>();
  const add = (from: string, spec: string): void => {
    const t = target(from, spec);
    if (t && t !== from) by.set(t, (by.get(t) ?? new Set()).add(from));
  };
  for (const f of [...SIDE, ...TESTS]) for (const re of SPECS) for (const m of read(f).matchAll(re)) add(f, m[1]!);
  const pkg = JSON.parse(read('package.json')) as { exports: Record<string, string> };
  for (const v of Object.values(pkg.exports)) if (!v.includes('*')) add('package.json', v);
  return by;
}
/** 아무도 가져오지 않는데 두는 src 파일 — 파일 → 까닭 */
const KEPT_FILES: Record<string, string> = {};

/** 부르는 곳 없는 npm 스크립트 — 이름 → 까닭(package.json은 이번 차수에 바꾸지 않음) */
const KEPT_SCRIPTS: Record<string, string> = {
  'test:watch': '개발자가 손으로 띄우는 지켜보기(vitest 기본 꼴) — CI·README·다른 스크립트가 부르지 않음. 지우면 package.json이 바뀌어 판단 거리(README 334차)',
};
/** 의존 → 부르는 bin(스크립트 글) */
const BINS: Record<string, string> = { typescript: 'tsc', vite: 'vite', vitest: 'vitest', 'vite-node': 'vite-node', 'opencad-site-kit': 'opencad-site' };

describe('334차 (B) 쓰지 않는 것', () => {
  it('src 내보내기 — 아무도 부르지 않는 것은 KEPT 표뿐(어긴 것 전체 — local은 export만 떼고 none은 지움)', () => {
    const counts: Record<Use, number> = { side: 0, tests: 0, local: 0, none: 0 };
    const got: string[] = [];
    let total = 0;
    for (const f of SRC_TS)
      for (const name of exportsOf(f)) {
        total++;
        const u = useOf(f, name);
        counts[u]++;
        if (u === 'local' || u === 'none') got.push(`${f} ${name} ${u}`);
      }
    const want = KEPT.flatMap(([f, list]) => list.map((n) => `${f} ${n}`));
    const plain = got.map((g) => g.split(' ').slice(0, 2).join(' '));
    const fresh = got.filter((_, i) => !want.includes(plain[i]!));
    const stale = want.filter((w) => !plain.includes(w));
    expect(total, '센 내보내기 수').toBeGreaterThan(700);
    expect(
      [fresh, stale],
      `내보내기 ${total}(시험 밖 ${counts.side} · 시험만 ${counts.tests} · 파일 안만 ${counts.local} · 아무도 ${counts.none}) — 표 밖 ${fresh.length}:\n${fresh.join('\n')}\n표에 있는데 이제 쓰이거나 없음 ${stale.length}:\n${stale.join('\n')}`,
    ).toEqual([[], []]);
  });

  it('src 파일 — 어느 파일도 가져오지 않는 것은 KEPT_FILES뿐(진입점은 index.html·워커는 new URL·조각은 import()가 가리킴)', () => {
    const by = referrers();
    const none: string[] = [];
    const testsOnly: string[] = [];
    for (const f of SRC) {
      const from = [...(by.get(f) ?? [])];
      if (!from.length) none.push(f);
      else if (from.every((g) => g.startsWith('tests/'))) testsOnly.push(f);
    }
    expect(SRC.length, 'src 파일 수(334차 74 — .ts 71·.css 3)').toBeGreaterThan(70);
    expect(by.get('src/app/main.ts')?.has('index.html'), '진입점 main.ts ← index.html').toBe(true);
    expect([none.sort(), testsOnly.sort()], `가져오는 곳 없음 ${none.length}:\n${none.join('\n')}\n시험만 가져옴 ${testsOnly.length}:\n${testsOnly.join('\n')}`).toEqual([Object.keys(KEPT_FILES).sort(), []]);
  });

  it('npm 스크립트는 부르는 곳이 있고(KEPT_SCRIPTS 빼고) 의존은 가져오는 곳이 있다', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };
    const callers = [...readdirSync(join(ROOT, '.github/workflows')).map((n) => `.github/workflows/${n}`), '.github/pull_request_template.md', 'README.md'];
    const unusedScripts = Object.keys(pkg.scripts).filter((name) => {
      const re = new RegExp(`npm (?:run(?: -s)? ${esc(name)}(?![\\w:-])${name === 'test' ? '|test\\b' : ''})`);
      return !callers.some((f) => re.test(read(f))) && !Object.entries(pkg.scripts).some(([k, v]) => k !== name && re.test(v));
    });
    const deps = [...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)];
    const unusedDeps = deps.filter((name) => {
      const imp = new RegExp(`(?:\\bfrom\\s*|\\bimport\\(\\s*|\\bimport\\s+)['"]${esc(name)}(?:/[^'"]*)?['"]`);
      if ([...SIDE, ...TESTS].some((f) => imp.test(read(f)))) return false;
      const bin = BINS[name];
      if (bin && Object.values(pkg.scripts).some((v) => new RegExp(`(?:^|&&\\s*)${esc(bin)}(?:\\s|$)`).test(v))) return false;
      if (name.startsWith('@types/') && (JSON.parse(read('tsconfig.json')) as { compilerOptions: { types?: string[] } }).compilerOptions.types?.includes(name.slice(7))) return false;
      return !TESTS.some((f) => read(f).includes(`@vitest-environment ${name}`));
    });
    expect(deps.length, '의존 수').toBeGreaterThanOrEqual(8);
    expect([unusedScripts.sort(), unusedDeps], `부르는 곳 없는 스크립트 [${unusedScripts.join(' ')}] · 가져오는 곳 없는 의존 [${unusedDeps.join(' ')}]`).toEqual([Object.keys(KEPT_SCRIPTS).sort(), []]);
  });
});
