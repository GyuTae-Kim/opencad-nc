/**
 * 329차 (B) CI — 워크플로 되풀이 단계 감사(.runtime/r329/steps-table.md와 같은 셈).
 * 같은 단계 글이 세 워크플로(ci·mobile-validation·deploy)의 여러 작업에 복사돼 있어 한 자리만 고치면 다른 자리가 빠지거나 맞물린 곳이 깨졌다 —
 * 최근 20커밋에서 여러 자리를 손으로 함께 고친 것: 327차 npm ci 깃발 8자리, 320차 setup-node .nvmrc 6자리, 307차 도구 설치 다시 하기 3자리,
 * 277차 캐시·산출물 액션 판 13자리, 273차 도구 기다림 끊기 2자리(NC는 가르기 판정 앞머리 식이 「Run npm ci」라 327차에 맞물리지 않았지만 SKP·STEP은 판정도 고쳤다).
 * 묶지 않는다(로컬 복합 액션은 단계 이름이 「Run ./.github/actions/…」로 바뀌어 326차 가르기 준비 판정·워크플로를 읽는 시험·node20 판 감시(storagefail277)가 함께 맞물리고,
 * 재사용 워크플로는 작업 단위라 검사 이름이 바뀐다) — 대신 되풀이 단계 묶음마다 정규화한 글(주석 줄·빈 줄·끝 빈칸 뺌, 일부러 다른 줄은 까닭과 함께 뺌)이
 * 모든 자리에서 같은지와 자리 수를 본다. 한 자리만 고치면 이 시험이 다른 자리 이름을 알린다. 워크플로 글은 줄 단위로 읽는다(YAML 꾸러미 없음 — npmci327·location320 꼴).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const FILES = ['ci.yml', 'mobile-validation.yml', 'deploy.yml'] as const;
type Texts = Readonly<Record<(typeof FILES)[number], string>>;
const real = (): Texts => Object.fromEntries(FILES.map((f) => [f, readFileSync(join(ROOT, '.github/workflows', f), 'utf8')])) as Texts;
const codeLines = (y: string): string[] => y.split('\n').filter((l) => !/^\s*#/.test(l));

/** 단계 하나: 자리(「파일 작업」)와 글 줄(단계 머리 「- 」 들여쓰기를 0으로 — 주석 줄·빈 줄·끝 빈칸 뺌) */
interface Step {
  readonly at: string;
  readonly lines: string[];
}
function stepsOf(file: string, y: string): Step[] {
  const out: Step[] = [];
  let job = '';
  let pad = -1;
  let cur: Step | null = null;
  for (const raw of y.slice(y.indexOf('\njobs:\n') + 7).split('\n')) {
    if (/^\s*#/.test(raw)) continue;
    const l = raw.replace(/\s+$/, '');
    if (!l) continue;
    const j = /^ {2}([\w-]+):$/.exec(l);
    if (j) {
      job = j[1]!;
      cur = null;
      continue;
    }
    const s = /^( {4,})- (?:name|uses|run):/.exec(l);
    if (s) {
      pad = s[1]!.length;
      out.push((cur = { at: `${file} ${job}`, lines: [l.slice(pad)] }));
    } else if (cur && l.search(/\S/) > pad) cur.lines.push(l.slice(pad));
    else cur = null;
  }
  return out;
}
/** 작업마다 글(주석 줄 뺌) */
function jobsOf(file: string, y: string): Record<string, string> {
  const out: Record<string, string> = {};
  let job = '';
  for (const l of codeLines(y.slice(y.indexOf('\njobs:\n') + 7))) {
    const j = /^ {2}([\w-]+):\s*$/.exec(l);
    if (j) job = `${file} ${j[1]}`;
    else if (job) out[job] = `${out[job] ?? ''}${l}\n`;
  }
  return out;
}

const VM = 'mobile-validation.yml validate-mobile';
const BC = 'mobile-validation.yml browser-check';
const BR = 'deploy.yml baseline-reports';
/** 301차: PR이 같은 트리에서 시험 조각을 모두 통과했으면 main 배포 조각이 받기·시험을 건너뛴다(deploy test 단계마다 붙음) */
const PROVEN: readonly [RegExp, string] = [/^ {2}if: steps\.proven\.outputs\.proven != 'true'$/, 'deploy test — 301차 같은 트리 조각 건너뜀 조건'];

/** 되풀이 단계 묶음: [무엇, 단계 머리 꼴, 자리, 빼고 견줄 줄([꼴, 까닭])] — .runtime/r329/steps-table.md (ㄱ) */
const GROUPS: readonly (readonly [what: string, head: RegExp, at: readonly string[], drop: readonly (readonly [RegExp, string])[]])[] = [
  ['checkout', /^- uses: actions\/checkout@/, ['ci.yml test', VM, BC, 'deploy.yml build', 'deploy.yml test', 'deploy.yml deploy', BR], [PROVEN]],
  ['setup-node(.nvmrc·npm 캐시)', /^- uses: actions\/setup-node@/, ['ci.yml test', VM, BC, 'deploy.yml build', 'deploy.yml test', BR], [PROVEN]],
  ['npm ci 단계', /^- run: npm ci\b/, ['ci.yml test', VM, BC, 'deploy.yml build', 'deploy.yml test', BR], [PROVEN]],
  ['Note the runner(272차)', /^- name: Note the runner$/, ['ci.yml test', VM, BC, 'deploy.yml test'], []],
  [
    '한글 글꼴 캐시 열쇠(270차)',
    /^- name: Pick the Korean glyph cache key$/,
    [VM, BC, 'deploy.yml deploy', BR],
    [[/^ {4}echo "prefix=/, '앞 이미지 판 캐시(restore-keys — 283차)를 받는 휴대폰 검사 두 작업만 머리 글을 낸다']],
  ],
  ['Chrome 데우기(CI 7차·302차)', /^- name: Start warming Chrome in the background$/, [VM, BC, BR], []],
  [
    '도구 기다림(273차 끊기 10분)',
    /^- name: Wait for /,
    [VM, BC, BR],
    [
      [/^- name: Wait for /, '이름이 기다리는 도구를 말함(lighthouse·playwright-cli)'],
      [/^ {2}id: audit-tools$/, 'validate-mobile만 — 아래 글꼴 남기기 단계가 출력을 읽음'],
      [/glyph-staged/, 'PR 실행에서 깐 글꼴 파일을 남기는 작업은 validate-mobile 하나(270차)'],
    ],
  ],
  ['시험 조각(vitest --shard)', /^- run: npx vitest run --shard=/, ['ci.yml test', 'deploy.yml test'], [PROVEN]],
];
/** 단계 안 되풀이 줄: [무엇, 줄 꼴, 정규화, 바랄 정규화 글 → 수] */
const LINES: readonly (readonly [what: string, has: RegExp, norm: (l: string) => string, want: Record<string, number>])[] = [
  [
    'npm ci 명령(조건부 포함)',
    /(?<!Run )\bnpm ci\b/,
    (l) => /(?<!Run )\bnpm ci\b[^;&|)\n]*/.exec(l)![0].trim(),
    { 'npm ci --no-audit --no-fund': 8 },
  ],
  [
    '한글 글꼴 스크립트(270차)',
    /korean-glyphs\.sh/,
    (l) => l.trim().replace(/^run: /, ''),
    // 배포 작업만 앞에서 깔아 캐시로 남긴다(다른 셋은 뒤에서 — 기다림 단계가 끝을 봄)
    { 'nohup sh .github/korean-glyphs.sh > "$RUNNER_TEMP/bg/fonts.log" 2>&1 &': 3, 'sh .github/korean-glyphs.sh': 1 },
  ],
  [
    '도구 설치 한 번 60초·한 번 다시(307차)',
    /timeout -k 5 60 npm install/,
    (l) => l.trim().replace(/(?:lighthouse|@playwright\/cli)@[\d.]+/, '<꾸러미>'),
    {
      'nohup sh -c \'for n in 1 2; do timeout -k 5 60 npm install --prefix "$RUNNER_TEMP/mobile-audit" --no-package-lock --no-audit --no-fund <꾸러미>; rc=$?; [ "$rc" = 0 ] && break; echo "install attempt $n: exit $rc (124 = timed out after 60 s)"; done; echo $rc > "$RUNNER_TEMP/bg/audit.rc"\' > "$RUNNER_TEMP/bg/audit.log" 2>&1 &': 3,
    },
  ],
  ['도구 꾸러미 판', /timeout -k 5 60 npm install/, (l) => /(?:lighthouse|@playwright\/cli)@[\d.]+/.exec(l)![0], { 'lighthouse@13.5.0': 2, '@playwright/cli@0.1.25': 1 }],
];

/** 다른 자리 하나를 짧게(첫 다른 줄) */
function firstDiff(a: string[], b: string[]): string {
  const i = a.findIndex((l, k) => l !== b[k]);
  const k = i < 0 ? a.length : i;
  return `줄 ${k + 1}: 「${(b[k] ?? '(없음)').slice(0, 80)}」 — 다른 자리는 「${(a[k] ?? '(없음)').slice(0, 80)}」`;
}

function audit(t: Texts): string[] {
  const bad: string[] = [];
  const all = FILES.flatMap((f) => stepsOf(f, t[f]));
  for (const [what, head, at, drop] of GROUPS) {
    const got = all.filter((s) => head.test(s.lines[0]!));
    const places = got.map((s) => s.at).sort();
    if (JSON.stringify(places) !== JSON.stringify([...at].sort())) bad.push(`${what}: 자리 ${places.join(' · ') || '없음'}(표 ${[...at].sort().join(' · ')}) — 늘거나 줄면 이 표와 steps-table을 함께`);
    const norm = (s: Step): string[] => s.lines.filter((l) => !drop.some(([re]) => re.test(l)));
    // 가장 많은 꼴을 기준으로 다른 자리를 모두 알린다(한 자리만 고친 것이 드러나게)
    const tally = new Map<string, number>();
    for (const s of got) tally.set(norm(s).join('\n'), (tally.get(norm(s).join('\n')) ?? 0) + 1);
    const major = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    for (const s of got) if (norm(s).join('\n') !== major) bad.push(`${what}: ${s.at}의 글이 다른 자리와 다름 — ${firstDiff(major.split('\n'), norm(s))}`);
  }
  for (const [what, has, norm, want] of LINES) {
    const got: Record<string, number> = {};
    for (const f of FILES) for (const l of codeLines(t[f]).filter((x) => has.test(x))) got[norm(l)] = (got[norm(l)] ?? 0) + 1;
    if (JSON.stringify(Object.entries(got).sort()) !== JSON.stringify(Object.entries(want).sort())) bad.push(`${what}: ${JSON.stringify(got)}(표 ${JSON.stringify(want)})`);
  }
  // 글꼴 캐시 열쇠의 머리 글(prefix)은 restore-keys를 쓰는 작업에만
  const jobs = Object.assign({}, ...FILES.map((f) => jobsOf(f, t[f]))) as Record<string, string>;
  for (const [job, body] of Object.entries(jobs)) {
    if (!body.includes('Pick the Korean glyph cache key')) continue;
    if (/echo "prefix=/.test(body) !== /restore-keys:/.test(body)) bad.push(`${job}: 글꼴 캐시 열쇠 머리 글(prefix)과 restore-keys가 함께 있어야(하나만 있음)`);
  }
  // 시험 조각: ci·deploy의 행렬·작업 이름·--shard 분모가 같다(조각 수를 바꾸면 두 파일 모두 — 가르기·배포 판정은 「test (」 앞머리)
  const lists: string[] = [];
  for (const f of ['ci.yml', 'deploy.yml'] as const) {
    const y = codeLines(t[f]).join('\n');
    const list = /^\s*shard: \[([\d, ]+)\]$/m.exec(y)?.[1] ?? '?';
    const n = list.split(',').length;
    const dens = [...y.matchAll(/matrix\.shard \}\}\/(\d+)/g)].map((m) => Number(m[1]));
    lists.push(list);
    if (dens.length < 2 || dens.some((d) => d !== n)) bad.push(`${f}: 행렬 [${list}]와 작업 이름·--shard 분모 ${dens.join(',')}가 맞지 않음`);
  }
  if (lists[0] !== lists[1]) bad.push(`시험 조각 행렬이 두 파일에서 다름: ci [${lists[0]}] · deploy [${lists[1]}]`);
  return bad;
}

describe('329차 (B) 워크플로 되풀이 단계는 모든 자리에서 같다', () => {
  it('되풀이 단계 묶음 여덟(자리 35)·단계 안 되풀이 줄 넷이 표와 같고, 일부러 다른 줄은 예외 목록뿐이다(어긴 것 전체를 자리와 함께)', () => {
    const bad = audit(real());
    expect(bad, `되풀이 단계 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('한 자리만 고치면 그 자리를 알린다 — ci.yml npm ci 깃발 하나를 뺀 글·deploy.yml 기준 보고서 데우기 줄 하나를 바꾼 글(꾸민 글)', () => {
    const t = real();
    const one = { ...t, 'ci.yml': t['ci.yml'].replace('- run: npm ci --no-audit --no-fund', '- run: npm ci --no-audit') };
    const warm = { ...t, 'deploy.yml': t['deploy.yml'].replace('timeout 60 "$(command -v google-chrome-stable', 'timeout 90 "$(command -v google-chrome-stable') };
    const a = audit(one);
    const b = audit(warm);
    expect([a.some((x) => x.startsWith('npm ci 단계: ci.yml test')), a.some((x) => x.startsWith('npm ci 명령')), b.some((x) => x.startsWith(`Chrome 데우기(CI 7차·302차): ${BR}`))]).toEqual([true, true, true]);
  });

  it('326차 가르기(ci.yml triage)의 준비 단계 앞머리 식이 시험 조각 작업의 준비 단계 표시 이름(checkout·setup-node·npm ci)에 모두 맞고 시험 단계는 「vitest」로 갈린다', () => {
    const y = real()['ci.yml'];
    const pat = new RegExp(/test\("(\^\([^"]*Run npm ci\))"\)/.exec(y)?.[1] ?? '$^');
    const shown = stepsOf('ci.yml', y)
      .filter((s) => s.at === 'ci.yml test')
      .map((s) => s.lines[0]!.replace(/^- name: /, '').replace(/^- (?:uses|run): /, 'Run '));
    // 준비 단계 = 위 묶음 checkout·setup-node·npm ci(표시 이름은 「Run <uses·run 첫 줄>」 — 이름을 붙이거나 묶으면 이 줄과 가르기 식을 함께)
    const setup = shown.filter((n) => /^Run (?:actions\/checkout@|actions\/setup-node@|npm ci\b)/.test(n));
    const others = shown.filter((n) => !setup.includes(n));
    expect([setup, setup.every((n) => pat.test(n)), others.filter((n) => pat.test(n)), others.filter((n) => /vitest/.test(n))]).toEqual([
      ['Run actions/checkout@v5', 'Run actions/setup-node@v5', 'Run npm ci --no-audit --no-fund'],
      true,
      [],
      ['Run npx vitest run --shard=${{ matrix.shard }}/5'],
    ]);
  });
});
