/**
 * 342차 (B) CI — 워크플로 토큰 권한 감사(.runtime/r342/permissions-table.md와 같은 셈, 정적 — 워크플로 글만 읽음, 망·셸 0).
 * 작업마다 받는 GITHUB_TOKEN 권한(작업 permissions가 있으면 그것 — 적지 않은 범위는 none, 없으면 맨 위 permissions)이 그 작업 단계가 실제로 쓰는 권한과
 * 같은지(넘침·모자람 0), 쓰기 권한은 표에 까닭이 있는 자리뿐인지, 권한이 커지는 이벤트(pull_request_target·workflow_run) 0, 토큰이 로그에 찍힐 꼴
 * (set -x·토큰 echo·env/printenv 덤프) 0, 토큰은 env GH_TOKEN·with github_token 줄로만 넘김을 고정한다.
 * 감사 결과 PR 작업(ci.yml·mobile-validation.yml)은 넘침·모자람 0이라 바꾼 워크플로는 없다. deploy.yml 맨 위 contents: write는 그대로 받는 deploy 작업
 * (gh-pages 밀기)만 쓰고 다른 작업은 모두 덮는다 — 맨 위를 read로 내리고 deploy 작업에 write를 두는 길은 PR에서 검증할 수 없어 사용자 결정 거리(README 342차).
 * 단계가 쓰는 권한 셈: actions/checkout·git fetch → contents: read, gh-pages 밀기(peaceiris)·git push → contents: write, gh api·gh run이 있는 작업의
 * actions/runs·gh run list/view → actions: read, …/pulls → pull-requests: read, …/check-runs → checks: read, …/git/commits/ → contents: read.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const FILES = ['ci.yml', 'mobile-validation.yml', 'deploy.yml'] as const;
type Wf = (typeof FILES)[number];
const read = (f: string): string => readFileSync(join(ROOT, '.github/workflows', f), 'utf8');
const isComment = (l: string): boolean => /^\s*#/.test(l);
/** 워크플로마다 주석 줄을 뺀 줄 */
const CODE = Object.fromEntries(FILES.map((f) => [f, read(f).split('\n').filter((l) => !isComment(l))])) as Record<Wf, string[]>;

type Level = 'none' | 'read' | 'write';
type Perms = Record<string, Level>;
const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 };

/** permissions 덩이(머리 줄 다음 들여쓴 「범위: 값」 줄들) — 한 줄 꼴(read-all·write-all)이면 '*' */
function permsAt(lines: string[], at: number, pad: number): Perms {
  const inline = new RegExp(`^ {${pad}}permissions:\\s*(\\S+)`).exec(lines[at]!);
  if (inline) return { '*': inline[1] as Level };
  const p: Perms = {};
  const row = new RegExp(`^ {${pad + 2}}([\\w-]+):\\s*(read|write|none)\\s*$`);
  for (const l of lines.slice(at + 1)) {
    const m = row.exec(l);
    if (!m) break;
    p[m[1]!] = m[2] as Level;
  }
  return p;
}
const topPerms = (lines: string[]): Perms | null => {
  const at = lines.findIndex((l) => /^permissions:/.test(l));
  return at < 0 ? null : permsAt(lines, at, 0);
};
interface Job {
  name: string;
  lines: string[];
  perms: Perms | null;
}
function jobsOf(lines: string[]): Job[] {
  const jobs: Job[] = [];
  let job: Job | null = null;
  for (const l of lines.slice(lines.findIndex((x) => /^jobs:\s*$/.test(x)) + 1)) {
    const h = /^ {2}([\w-]+):\s*$/.exec(l);
    if (h) jobs.push((job = { name: h[1]!, lines: [], perms: null }));
    else if (job && l.trim()) job.lines.push(l);
  }
  for (const j of jobs) {
    const at = j.lines.findIndex((l) => /^ {4}permissions:/.test(l));
    if (at >= 0) j.perms = permsAt(j.lines, at, 4);
  }
  return jobs;
}
/** `on:` 이벤트 */
function events(lines: string[]): string[] {
  const out: string[] = [];
  for (const l of lines.slice(lines.findIndex((x) => /^on:\s*$/.test(x)) + 1)) {
    if (/^\S/.test(l)) break;
    const e = /^ {2}([\w-]+):/.exec(l);
    if (e) out.push(e[1]!);
  }
  return out;
}
/** 작업 단계가 쓰는 권한 */
function needs(lines: string[]): Perms {
  const t = lines.join('\n');
  const n: Perms = {};
  const add = (k: string, v: Level): void => void (n[k] = RANK[v] > RANK[n[k] ?? 'none'] ? v : n[k]!);
  if (/uses: actions\/checkout@|\bgit fetch\b/.test(t)) add('contents', 'read');
  if (/uses: peaceiris\/actions-gh-pages@|\bgit push\b/.test(t)) add('contents', 'write');
  if (/\bgh (?:api|run)\b/.test(t)) {
    if (/actions\/runs\/|\bgh run (?:list|view)\b/.test(t)) add('actions', 'read');
    if (/\/pulls\b/.test(t)) add('pull-requests', 'read');
    if (/\/check-runs\b/.test(t)) add('checks', 'read');
    if (/\/git\/commits\//.test(t)) add('contents', 'read');
  }
  return n;
}
const show = (p: Perms): string =>
  Object.entries(p)
    // 범위 이름(소문자 ASCII) 차례 — 환경 기본 지역을 읽는 localeCompare는 쓰지 않는다(plain325 표)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');
/** 넘침·모자람(범위마다) */
function gaps(have: Perms, want: Perms): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(have), ...Object.keys(want)])) {
    const h = have[k] ?? 'none';
    const w = want[k] ?? 'none';
    if (RANK[h] < RANK[w]) out.push(`모자람 ${k}: ${h} < 쓰는 ${w}`);
    if (RANK[h] > RANK[w]) out.push(`넘침 ${k}: ${h} > 쓰는 ${w}`);
  }
  return out;
}

/** 맨 위 권한(342차 표) */
const TOP: Record<Wf, string> = { 'ci.yml': 'contents: read', 'mobile-validation.yml': 'contents: read', 'deploy.yml': 'contents: write' };
/** 작업마다 받는 권한 — 「덮음(작업 permissions) / 맨 위 그대로 · 범위들」 */
const PERMS: Record<string, string> = {
  'ci.yml test': '작업 · actions: read · contents: read',
  'ci.yml triage': '작업 · actions: read',
  'mobile-validation.yml validate-mobile': '맨 위 · contents: read',
  'mobile-validation.yml browser-check': '작업 · actions: read · contents: read',
  'deploy.yml build': '작업 · contents: read',
  'deploy.yml test': '작업 · checks: read · contents: read · pull-requests: read',
  'deploy.yml deploy': '맨 위 · contents: write',
  'deploy.yml baseline-reports': '작업 · contents: read',
};
/** 쓰기 권한 자리와 까닭 */
const WRITE: Record<string, string> = {
  'deploy.yml (맨 위)': 'deploy 작업이 그대로 받음 — 다른 작업은 모두 덮음(read로 내리는 길은 PR에서 검증할 수 없어 결정 거리)',
  'deploy.yml deploy': 'gh-pages 가지에 밀기(peaceiris/actions-gh-pages — contents: write)',
};
/** 이벤트 */
const EVENTS: Record<Wf, string> = { 'ci.yml': 'pull_request · workflow_dispatch', 'mobile-validation.yml': 'pull_request', 'deploy.yml': 'push · workflow_dispatch' };
/** 토큰을 넘기는 줄 수(env GH_TOKEN·with github_token 꼴뿐) */
const TOKENS: Record<Wf, number> = { 'ci.yml': 2, 'mobile-validation.yml': 1, 'deploy.yml': 2 };
const TOKEN = /\bsecrets\.|\bgithub\.token\b/;
const PASS = /^\s+(?:GH_TOKEN|github_token): \$\{\{ (?:github\.token|secrets\.GITHUB_TOKEN) \}\}$/;
/** 토큰·비밀이 로그에 찍힐 꼴 */
const LEAK: readonly (readonly [RegExp, string])[] = [
  [/\bset -[a-wyz]*x|\bset -o xtrace\b/, 'set -x(명령과 펼친 값을 로그에)'],
  [/\b(?:echo|printf)\b[^#]*\$\{?(?:GH_TOKEN|GITHUB_TOKEN)\b/, '토큰 변수를 찍음'],
  [/\b(?:echo|printf)\b[^#]*\$\{\{\s*(?:secrets\.|github\.token)/, '토큰 식을 찍음'],
  [/\bprintenv\b|(?:^|[\s;&|(])env(?:\s*$|\s+[|>;&)])/, 'env·printenv 덤프'],
];
/** 권한이 커지는 이벤트(PR 머리 코드에 쓰기 토큰·비밀이 닿음) */
const WIDE = ['pull_request_target', 'workflow_run'];

describe('342차 워크플로 토큰 권한(정적)', () => {
  it('작업마다 받는 권한이 표와 같고 단계가 쓰는 권한과 같다(넘침·모자람 0), 쓰기 권한은 표에 까닭이 있는 자리뿐(어긴 것 전체)', () => {
    const bad: string[] = [];
    const got: Record<string, string> = {};
    const writes: string[] = [];
    for (const f of FILES) {
      const top = topPerms(CODE[f]);
      if (!top) bad.push(`${f}: 맨 위 permissions 없음(저장소 기본값을 받음 — 표에 적어 고정)`);
      if (show(top ?? {}) !== TOP[f]) bad.push(`${f}: 맨 위 「${show(top ?? {})}」(표 「${TOP[f]}」)`);
      if (Object.values(top ?? {}).includes('write')) writes.push(`${f} (맨 위)`);
      for (const job of jobsOf(CODE[f])) {
        const have = job.perms ?? top ?? {};
        got[`${f} ${job.name}`] = `${job.perms ? '작업' : '맨 위'} · ${show(have)}`;
        if ('*' in have) bad.push(`${f} ${job.name}: 한 줄 꼴 permissions(${have['*']}) — 범위마다 적음`);
        for (const g of gaps(have, needs(job.lines))) bad.push(`${f} ${job.name}: ${g}`);
        if (Object.values(have).includes('write')) writes.push(`${f} ${job.name}`);
      }
    }
    expect(got, '작업마다 받는 권한 — 작업을 더하거나 권한을 바꾸면 표(.runtime/r342/permissions-table.md)와 함께').toEqual(PERMS);
    expect(writes.sort(), '쓰기 권한 자리 — 더하면 까닭과 함께 표에').toEqual(Object.keys(WRITE).sort());
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('권한이 커지는 이벤트 0, 토큰이 로그에 찍힐 꼴 0, 토큰은 env GH_TOKEN·with github_token 줄로만(어긴 것 전체)', () => {
    const bad: string[] = [];
    const ev: Record<string, string> = {};
    const tokens: Record<string, number> = {};
    for (const f of FILES) {
      const e = events(CODE[f]);
      ev[f] = e.join(' · ');
      for (const w of WIDE) if (e.includes(w) || CODE[f].some((l) => l.includes(w))) bad.push(`${f}: ${w} — PR 머리 코드에 쓰기 토큰·비밀이 닿는 이벤트`);
      CODE[f].forEach((l, i) => {
        for (const [re, why] of LEAK) if (re.test(l)) bad.push(`${f}:${i + 1}(주석 뺀 줄) ${why} — ${l.trim()}`);
        if (TOKEN.test(l)) {
          tokens[f] = (tokens[f] ?? 0) + 1;
          if (!PASS.test(l)) bad.push(`${f}:${i + 1}(주석 뺀 줄) 토큰을 env GH_TOKEN·with github_token 밖에서 씀 — ${l.trim()}`);
        }
      });
    }
    expect(ev, '이벤트 — 바뀌면 권한 표를 다시').toEqual(EVENTS);
    expect(tokens, '토큰을 넘기는 줄 수').toEqual(TOKENS);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈 꼴: 덮지 않은 작업은 맨 위를 받고, 쓰는 권한·넘침·모자람·새는 꼴·넓은 이벤트를 잡는다(꾸민 글)', () => {
    const y = [
      'on:',
      '  pull_request_target:',
      'permissions:',
      '  contents: write',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v5',
      '  b:',
      '    permissions:',
      '      contents: read',
      '      issues: write',
      '    steps:',
      '      - run: gh run list --limit 1',
      '      - run: set -x',
      '      - run: echo "$GH_TOKEN"',
      '      - run: printenv',
    ];
    const [a, b] = jobsOf(y);
    expect([a!.perms, show(topPerms(y)!), b!.perms]).toEqual([null, 'contents: write', { contents: 'read', issues: 'write' }]);
    expect(gaps(topPerms(y)!, needs(a!.lines))).toEqual(['넘침 contents: write > 쓰는 read']);
    expect(gaps(b!.perms!, needs(b!.lines))).toEqual(['넘침 contents: read > 쓰는 none', '넘침 issues: write > 쓰는 none', '모자람 actions: none < 쓰는 read']);
    expect(y.map((l) => LEAK.filter(([re]) => re.test(l)).map(([, w]) => w)).flat()).toEqual(['set -x(명령과 펼친 값을 로그에)', '토큰 변수를 찍음', 'env·printenv 덤프']);
    expect(events(y)).toEqual(['pull_request_target']);
    expect(['        env:', "          JOB_NAME: x", "  q: '.jobs[] | select(.name == env.JOB_NAME)'"].some((l) => LEAK.some(([re]) => re.test(l)))).toBe(false);
  });
});
