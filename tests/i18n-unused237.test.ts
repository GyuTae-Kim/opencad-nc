/**
 * 237차: 쓰는 곳이 없는 사전 열쇠 정리 — 네 사전에서 함께 뺀 열쇠(REMOVED)가 다시 생기지 않게 지킨다.
 *
 * 셈 방법(뺄 때 — README 개발 237차 문단): 네 사전(site/locales/en·ja·zh-CN·de.json — 열쇠 모음이 같다) 열쇠 1472개마다 원문 묶음 여섯
 * (src 모든 파일·index.html·site 정적 쪽(locales 밖 — metadata.json·manifest.webmanifest·content-history.json·i18n*.mjs)·public·
 * 코어 node_modules/opencad-viewer3d/src·site-kit node_modules/opencad-site-kit 코드)을 파일마다 한 줄로 펴서(줄바꿈 → 빈칸, 소스의 \n·\'·\" 이스케이프를
 * 글자로, 빈칸 모음 — 줄을 나눠 쓴 HTML 글도 찾게) 열쇠가 그대로 든 파일을 셌다. 그대로 0인 649와 주석에만 있는 37을 틀 자리 {n}·숫자·잇는 글( · | — | |)과
 * 코드가 붙이는 머리·꼬리(「CYCLE72: 」·「보정 경로: 」·면 꼬리 「 (아랫면)」·축 글자 등)로 나눠 원문에서 다시 찾고 git log -S로 쓰던 커밋을 짚어,
 * 쓰는 곳 0이 확실한 것만 뺐다. 남긴 갈래: ① 숫자만 다른 꼴 ② 이어 붙인 통째 열쇠·조각 ③ 코어·site-kit이 넘기는 글 ④ index.html·정적 쪽 글
 * ⑤ 틀({0}) ⑥ 사이트 정보 — 그리고 시험이 사전 열쇠로 세는 셋(「최근 문서 읽는 중…」 mobile·「깎인 소재 보이기」 sim·「연구」 filenames).
 *
 * 이 시험(사전·원문 읽기만 — 앱을 세우지 않는다):
 * - REMOVED가 네 사전 어디에도 없고, 네 사전 열쇠 모음이 같다.
 * - REMOVED가 위 원문 묶음 여섯에 그대로 없다 — 덩이 주석·HTML 덧글·줄 끝 // 주석(앞 글자가 쌍점·따옴표·역빗금이면 주소·글이라 둠)을 빼고 뺄 때와 같은 꼴로
 *   펴서 찾는다(주석의 낱말 「갱신」·「모형」·「화면 고르기」 등은 셈 밖). 다시 쓰면 실패 — 그 글을 화면에 다시 내면 네 사전에 다시 넣고 이 목록에서 뺀다.
 * - 셈이 묶음마다 원문을 읽는지: 묶음마다 쓰는 열쇠 하나가 주석을 뺀 그 묶음에서 찾아진다.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const LANGS = ['en', 'ja', 'zh-CN', 'de'] as const;
const DICTS = Object.fromEntries(
  LANGS.map((l) => [l, JSON.parse(readFileSync(join(ROOT, 'site/locales', `${l}.json`), 'utf8')) as Record<string, string>]),
);

/**
 * 237차에 네 사전에서 함께 뺀 열쇠 38 — 갈래마다(마지막으로 쓰던 커밋은 git log -S). 309차: 「본문으로 건너뛰기」는 건너뛰기 링크(app.ts)로 다시 써 네 사전에 옛 번역 그대로 다시 넣고 여기서 뺌 → 37.
 * G코드 사전 쪽: 「현재 위치」는 도구 쪽 머리 줄의 이동 경로 내비 이름(gcode-dictionary/index.html — DWG·SKP 도구 쪽과 같은 이름)으로 다시 써 네 사전에 넣고 여기서 뺌 → 36
 */
const REMOVED: readonly string[] = [
  // 사이트 글 25: 84846aa(#7) 처음 사전에 함께 들어와 이 앱 원문·index.html·site·public에 쓴 적 없음(소개 쪽·차례·이동 경로 이름·다른 앱 낱말)
  '3D 형상을 다룹니다', '가공 데이터까지,', '가구 설계부터', '개념 모델', '개발에 연결하는 방법', '다음 문제를', '도면·3D 모델·공구 경로를 엽니다',
  '무료 캐드 뷰어로', '실제 화면', '어떤 도구인가요?', '오픈캐드', '작성', '주요 메뉴', '준비 중', '지금 쓸 수 있는 뷰어',
  '지원 범위와 확인할 점', '처음 사용하는 순서', '캐드 뷰어 사용 안내', '함께 풀어 보고 싶습니다',
  '갱신', '도면층', '면 고르기', '면 선택', '모형', '비용',
  // 방문 통계 묶음 이름 5: f1ea6dc(#5) src 방문 통계 → 740239a(#17) site-kit으로 옮김, 지금 site-kit 묶음에도 없음(화면에 내지 않음)
  'OpenCAD 가이드', 'OpenCAD 소개', '개발 노트', '연락', '프로젝트',
  // 원문을 바꾼 뒤 남은 옛 열쇠 6
  '(꺼짐)', // 34fd886(#14): 판재 가공 꺼짐 표시를 「 · 꺼짐」 조각으로(조각 「꺼짐」은 열쇠로 남음)
  'CT(접선 원호)는 끝점까지 직선으로 그림', // eb2bd8c(#15): Siemens CT를 그리게 되며 경고를 지움
  'RND·CHF(모서리 둥글리기·모따기)는 모서리 그대로 그림', // eb2bd8c(#15): 모서리 다듬기를 그리게 됨
  '{0}(모서리 둥글리기·모따기)는 모서리 그대로 그림', // eb2bd8c(#15): 같은 자리(Heidenhain RND·CHF) — 틀 조각도 원문에 없음
  '밝게', '어둡게', // f1ea6dc(#5): 테마 버튼 글을 바꿈
];

function files(dir: string, keep: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p, keep));
    else if (keep(name)) out.push(p);
  }
  return out;
}
const CODE = /\.(?:ts|mts|mjs|js|css|json|webmanifest)$/;
const MARKUP = /\.(?:html|svg)$/;
/** 원문 묶음 여섯(뺄 때 센 것과 같은 파일들) */
const GROUPS: Record<string, string[]> = {
  src: files('src', () => true),
  'index.html': ['index.html'],
  site: files('site', (n) => CODE.test(n)).filter((p) => !p.startsWith('site/locales/')),
  public: files('public', (n) => MARKUP.test(n) || CODE.test(n)),
  core: files('node_modules/opencad-viewer3d/src', (n) => CODE.test(n)),
  'site-kit': files('node_modules/opencad-site-kit', (n) => CODE.test(n)),
};
/** 주석을 뺀다: 덩이 주석·HTML 덧글, 줄 끝 // 주석(앞 글자가 쌍점·따옴표·역빗금이면 주소·글이라 둠) */
const uncomment = (t: string): string =>
  t.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
/** 소스 이스케이프(\n·\'·\")를 글자로, 빈칸을 하나로(줄을 나눠 쓴 HTML 글도 — ci-guard 2번 꼴) */
const flat = (t: string): string => t.replace(/\\n/g, ' ').replace(/\\(['"])/g, '$1').replace(/\s+/g, ' ');
const TEXT: Record<string, (readonly [string, string])[]> = Object.fromEntries(
  Object.entries(GROUPS).map(([g, list]) => [g, list.map((p) => [p, flat(uncomment(readFileSync(join(ROOT, p), 'utf8')))] as const)]),
);

describe('쓰는 곳이 없는 사전 열쇠 정리(237차)', () => {
  it('뺀 열쇠 36(309차·G코드 사전이 다시 쓴 둘 뺌)은 네 사전 어디에도 없고, 네 사전 열쇠 모음이 같다', () => {
    expect(REMOVED).toHaveLength(36);
    expect(new Set(REMOVED).size).toBe(REMOVED.length);
    const keys = Object.keys(DICTS.en!).sort();
    for (const l of LANGS) {
      const d = DICTS[l]!;
      expect(Object.keys(d).sort(), l).toEqual(keys);
      expect(REMOVED.filter((k) => k in d), l).toEqual([]);
    }
  });

  it('뺀 열쇠가 원문(src·index.html·site 정적 쪽·public)과 코어·site-kit 코드에 그대로 없다(주석 뺌) — 다시 쓰면 사전에 다시 넣는다', () => {
    const hits = REMOVED.flatMap((k) => Object.entries(TEXT).flatMap(([g, list]) => list.filter(([, t]) => t.includes(k)).map(([p]) => `${k} @ ${g} ${p}`)));
    // site-kit #40 공유용 HTML(share/share-html.ts — 유입 ④-2 「공유용 HTML로 저장」이 쓴다)의 받는 사람 쪽 안내 문장 안 낱말 「모형」 — 만든 HTML 안의 글(site-kit이
    // 다섯 언어 글을 품는다)이라 이 앱 화면·번역층에 열쇠 「모형」으로 나오지 않는다(네 사전에 다시 넣지 않음)
    // 510차: 「표준 뷰」 메뉴 화면 이동 원문 넷(「모형을 왼쪽으로」 등 — app.ts) 안 낱말 「모형」 — 통째 열쇠 넷이 네 사전에 있고 번역층은 통째 글로 옮겨,
    // 열쇠 「모형」 혼자는 화면에 나오지 않는다(네 사전에 다시 넣지 않음)
    // 661차: 가공 짓기 상자의 「3D 모형」과 그 글들 안의 낱말 「모형」 — 통째 열쇠들이 네 사전에 있고, 열쇠 「모형」 혼자는 화면에 나오지 않는다(「부품의 모형」 같은 말도 통째 글로만)
    const ELSEWHERE = ['모형 @ site-kit node_modules/opencad-site-kit/share/share-html.ts', '모형 @ src src/app/app.ts', ...['app/craft-job-ui', 'app/craft-scan-ui', 'app/craft-solid-ui', 'app/craft-ui', 'craft-solid-job'].map((f) => `모형 @ src src/${f}.ts`)];
    expect(hits.filter((h) => !ELSEWHERE.includes(h))).toEqual([]);
  });

  it('셈이 묶음마다 원문을 읽는다 — 쓰는 열쇠 하나가 주석을 뺀 그 묶음에서 찾아진다', () => {
    const CONTROL: Record<string, string> = {
      src: '여는 중…', // app.ts 시작 덮개 단계 글
      'index.html': 'OpenCAD NC 뷰어 사용법·지원 범위', // 정적 소개 고리 글
      site: 'JavaScript와 WebGL2 지원 브라우저', // metadata.json browserRequirements
      core: '3D 보기 문맥이 없어 그림을 만들 수 없습니다', // 코어 viewer.ts 그림 저장 오류
      'site-kit': '거절 (기본 방문만)', // site-kit 방문 통계 동의 글
    };
    for (const [g, k] of Object.entries(CONTROL)) {
      expect(k in DICTS.en!, k).toBe(true);
      expect(TEXT[g]!.some(([, t]) => t.includes(k)), `${g}: ${k}`).toBe(true);
    }
    expect(Object.values(GROUPS).map((list) => list.length > 0)).toEqual([true, true, true, true, true, true]);
  });
});
